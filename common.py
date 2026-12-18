"""Shared configuration, metadata and cache helpers for the CPCB pipeline."""

import calendar
import hashlib
import json
import tempfile
import zipfile
from dataclasses import dataclass
from pathlib import Path

RAW = Path("raw")
DATA = Path("data")
MANIFESTS = RAW / "manifests"
STATIONS = RAW / "stations.json"
FIRST_HOURLY_AQI_YEAR = 2017
HOURS = [f"{hour:02d}:00:00" for hour in range(24)]
MONTHS = list(calendar.month_name)[1:]
META = ["Station ID", "State", "City", "Station Name"]
STATION_FIELDS = ["station_id", "state", "city", "station_name"]


@dataclass(frozen=True)
class Dataset:
    frequency: str
    api_type: str
    directory: Path
    prefix: str
    layout: str = "measurements"

    @property
    def is_city(self):
        return self.api_type == "cityLevel"


DATASETS = {
    "raw": Dataset("15M", "raw", RAW, "cpcb-air-quality"),
    "hourly": Dataset("1H", "raw", RAW / "hourly", "cpcb-hourly-air-quality"),
    "aqi": Dataset("1H", "stationLevel", RAW / "aqi-hourly", "cpcb-aqi", "monthly-aqi"),
    "8hour": Dataset("8H", "raw", RAW / "8hour", "cpcb-8hour-air-quality"),
    "daily": Dataset("1D", "raw", RAW / "daily", "cpcb-daily-air-quality"),
    "daily-aqi": Dataset("1D", "stationLevel", RAW / "aqi-daily", "cpcb-daily-station-aqi", "daily-aqi"),
    "city-aqi": Dataset("1H", "cityLevel", RAW / "city-aqi-hourly", "cpcb-hourly-city-aqi", "monthly-aqi"),
    "city-daily-aqi": Dataset("1D", "cityLevel", RAW / "city-aqi-daily", "cpcb-daily-city-aqi", "daily-aqi"),
}


def read_json(path, default=None):
    path = Path(path)
    return json.loads(path.read_text()) if path.exists() else default


def write_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    try:
        temporary.write_text(json.dumps(value, indent=2) + "\n")
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def checksum(content):
    return hashlib.sha256(content).hexdigest()


def file_checksum(path):
    with Path(path).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def load_stations(path=STATIONS):
    stations = read_json(path)
    if not isinstance(stations, list) or not stations:
        raise ValueError(f"No station catalog at {path}; run fetch.py with CPCB_TOKEN")
    if any(not all(s.get(key) for key in STATION_FIELDS) for s in stations):
        raise ValueError(f"Incomplete station metadata in {path}")
    if len({s["station_id"] for s in stations}) != len(stations):
        raise ValueError(f"Duplicate station IDs in {path}")
    return stations


def station_key(station):
    return tuple(station[key] for key in ["state", "city", "station_name", "station_id"])


def city_locations(stations):
    return [
        {
            "station_id": "city_" + checksum(f"{state}\n{city}".encode())[:16],
            "station_name": city,
            "state": state,
            "city": city,
        }
        for state, city in sorted({(s["state"], s["city"]) for s in stations})
    ]


def archive_member(kind, entry):
    layout = DATASETS[kind].layout
    if layout == "measurements":
        return f"{int(entry['year'])}.csv"
    if layout == "daily-aqi":
        return f"{int(entry['year'])}.xlsx"
    month = MONTHS.index(entry["month"]) + 1
    return f"{int(entry['year'])}/{month:02d}.xlsx"


def find_daily_aqi_header(rows):
    """Advance past the optional title rows in CPCB calendar workbooks."""
    for row in rows:
        header = [str(value).strip().casefold() for value in row[:13]]
        if header[:1] in (["day"], ["date"]) and [
            value[:3] for value in header[1:]
        ] == [month[:3].casefold() for month in MONTHS]:
            return
    raise ValueError("Missing daily AQI calendar header")


def update_archive(path, updates):
    """Commit a station's downloads together, preserving other members."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, suffix=".zip.tmp", delete=False) as stream:
        temporary = Path(stream.name)
    try:
        with zipfile.ZipFile(temporary, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as target:
            if path.exists():
                with zipfile.ZipFile(path) as source:
                    for item in source.infolist():
                        if item.filename not in updates:
                            target.writestr(item, source.read(item))
            for member, content in updates.items():
                target.writestr(member, content)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def load_manifest(kind):
    path = MANIFESTS / f"{kind}.json"
    manifest = read_json(path)
    if not manifest or manifest.get("kind") != kind:
        raise ValueError(f"Run fetch.py --data-type {kind} first")
    stations = manifest["stations"]
    ids = [s["station"]["station_id"] for s in stations]
    if manifest["failures"] or len(ids) != manifest["station_count"] or len(set(ids)) != len(ids):
        raise ValueError(f"Incomplete fetch: {path}")
    for station in stations:
        files = station["files"]
        if len(files) != station["listed_files"] or len({f["member"] for f in files}) != len(files):
            raise ValueError(f'Incomplete or duplicate file list: {station["station"]}')
        if DATASETS[kind].layout == "monthly-aqi":
            first, last = manifest["aqi_years"]
            years = manifest["scope"]["years"] or list(range(first, last + 1))
            if station["years_queried"] != years:
                raise ValueError("Incomplete AQI year queries")
    return manifest


def source_records(manifest, years=None, station_ids=None):
    for item in sorted(manifest["stations"], key=lambda s: station_key(s["station"])):
        station = item["station"]
        if station_ids and station["station_id"] not in station_ids:
            continue
        for entry in sorted(item["files"], key=lambda e: e["member"]):
            if not years or int(entry["year"]) in years:
                yield station, entry
