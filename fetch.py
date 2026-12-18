#!/usr/bin/env python3
"""Fetch CPCB measurement CSVs and station and city AQI workbooks."""

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import io
import logging
import os
import time
from urllib.parse import quote
import zipfile

import openpyxl
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from common import (
    DATASETS,
    FIRST_HOURLY_AQI_YEAR,
    HOURS,
    MANIFESTS,
    STATIONS,
    archive_member,
    checksum,
    city_locations,
    find_daily_aqi_header,
    load_stations,
    read_json,
    update_archive,
    write_json,
)

BASE_URL = "https://airquality.cpcb.gov.in"
REPOSITORY = BASE_URL + "/caaqms-common/dataRepository/"
STATION_URL = (
    BASE_URL + "/projectworkflow/client/custom/query/get-site-station-master-data-list/data"
)
LIVE_STATIONS_URL = BASE_URL + "/caaqms/iit_rss_feed_with_coordinates"
log = logging.getLogger(__name__)


class CPCBClient:
    def __init__(self):
        self.session = requests.Session()
        retry = Retry(
            total=3,
            backoff_factor=1,
            status_forcelist=[429, 500, 502, 503, 504],
            allowed_methods=["GET", "POST"],
        )
        self.session.mount("https://", HTTPAdapter(max_retries=retry))

    def close(self):
        self.session.close()

    def stations(self):
        token = os.environ.get("CPCB_TOKEN")
        if not token:
            log.warning("Using %s and the public live feed; set CPCB_TOKEN for the station master", STATIONS)
            return self.stations_from_cache_and_feed()
        response = self.session.get(
            STATION_URL,
            params={"page": -1, "perPage": -1},
            headers={"Authorization": token},
            timeout=60,
        )
        response.raise_for_status()
        current = response.json()
        if not isinstance(current, list) or not current:
            raise ValueError("Invalid station inventory")
        # Keep retired station IDs from the local catalog.
        merged = {s["station_id"]: s for s in read_json(STATIONS, [])}
        for row in current:
            station = {key: row[key] for key in ["station_id", "station_name", "state", "city"]}
            merged[station["station_id"]] = station
        if any(
            not all(row.get(key) for key in ["station_id", "station_name", "state", "city"])
            for row in merged.values()
        ):
            raise ValueError("Incomplete station metadata")
        write_json(STATIONS, list(merged.values()))
        return load_stations(STATIONS)

    def stations_from_cache_and_feed(self):
        stations = load_stations(STATIONS)
        known = {station["station_id"] for station in stations}
        try:
            response = self.session.get(LIVE_STATIONS_URL, timeout=30)
            response.raise_for_status()
            public = [
                {
                    "station_id": site["siteId"],
                    "station_name": site["stationName"],
                    "state": state["stateId"],
                    "city": city.get("cityName") or city["cityId"],
                }
                for state in response.json()["country"]
                for city in state["citiesInState"]
                for site in city["stationsInCity"]
            ]
        except (requests.RequestException, KeyError, TypeError, ValueError) as error:
            log.warning("Could not refresh the public live station feed: %s", error)
            return stations
        for station in public:
            if all(station.values()) and station["station_id"] not in known:
                stations.append(station)
                known.add(station["station_id"])
        return stations

    def files(self, station, kind, year=None):
        dataset = DATASETS[kind]
        payload = {key: station[key] for key in ["station_id", "station_name"]}
        payload.update(state="", city="", frequency=dataset.frequency, dataType=dataset.api_type)
        if dataset.is_city:
            payload.update(station_id="", station_name="", state=station["state"], city=station["city"])
        if year is not None:
            payload["year"] = str(year)
        time.sleep(0.1)
        response = self.session.post(REPOSITORY + "file-path", json=payload, timeout=60)
        response.raise_for_status()
        result = response.json()
        if result.get("status") != "success" or not isinstance(result.get("data"), list):
            raise ValueError(f'Invalid file listing for {station["station_id"]}: {result}')
        return result["data"]

    def download(self, filepath, layout="monthly-aqi"):
        for attempt in range(3):
            try:
                response = self.session.get(
                    REPOSITORY + "get-download-link?file_name=" + quote(filepath, safe="/"),
                    timeout=60,
                )
                response.raise_for_status()
                token = response.text.strip()
                if not token or token.startswith(("<", "{", '"')):
                    raise ValueError("Invalid download token")
                # The portal returns a URL-encoded token; do not encode it twice.
                with self.session.get(
                    REPOSITORY + "download-excel-fileEnc?file_name=" + token, timeout=120
                ) as response:
                    response.raise_for_status()
                    content = response.content
                if not content:
                    raise ValueError("Empty download")
                if filepath.lower().endswith(".csv"):
                    if not content.removeprefix(b"\xef\xbb\xbf").startswith(b"Timestamp,"):
                        raise ValueError("Expected a measurement CSV")
                else:
                    workbook = openpyxl.load_workbook(
                        io.BytesIO(content), read_only=True, data_only=True
                    )
                    try:
                        if layout == "daily-aqi":
                            find_daily_aqi_header(iter(workbook.worksheets[0].values))
                            valid = len(workbook.worksheets) == 1 or workbook.sheetnames == [
                                "AQI", "Prominent Parameters",
                            ]
                        else:
                            header = [
                                str(value).strip()
                                for value in next(workbook.worksheets[0].values, ())
                            ]
                            header = [value + ":00" if len(value) == 5 else value for value in header]
                            valid = len(workbook.worksheets) == 1 and header == ["Date"] + HOURS
                        if not valid:
                            raise ValueError(f"Unexpected AQI workbook layout: {filepath}")
                    finally:
                        workbook.close()
                return content
            except (requests.RequestException, ValueError, zipfile.BadZipFile):
                if attempt == 2:
                    raise
                time.sleep(2**attempt)
        raise RuntimeError("Download retries exhausted")


def fetch_station(station, kind, years=None, refresh=False, refresh_years=()):
    client = CPCBClient()
    sid = station["station_id"]
    archive = DATASETS[kind].directory / f"{sid}.zip"
    layout = DATASETS[kind].layout
    aqi_years = []
    if layout == "monthly-aqi":
        aqi_years = list(years or range(FIRST_HOURLY_AQI_YEAR, datetime.now().year + 1))
    try:
        entries = []
        for year in aqi_years or [None]:
            entries.extend(
                dict(entry, year=str(year)) if year else entry
                for entry in client.files(station, kind, year)
            )
        if years:
            entries = [e for e in entries if int(e["year"]) in years]
        members = [archive_member(kind, e) for e in entries]
        if len(set(members)) != len(members):
            raise ValueError(f"Duplicate file listing for {sid}")
        files, updates = [], {}
        cached = zipfile.ZipFile(archive) if archive.exists() else None
        try:
            existing = set(cached.namelist()) if cached else set()
            for entry, member in zip(entries, members):
                if member in existing and not refresh and int(entry["year"]) not in refresh_years:
                    content = cached.read(member)
                else:
                    content = (
                        client.download(entry["filepath"], layout)
                        if layout == "daily-aqi"
                        else client.download(entry["filepath"])
                    )
                    updates[member] = content
                files.append(
                    {
                        **entry,
                        "member": member,
                        "archive": str(archive),
                        "sha256": checksum(content),
                        "bytes": len(content),
                    }
                )
        finally:
            if cached:
                cached.close()
        if updates:
            update_archive(archive, updates)
        result = {
            "station": station,
            "files": files,
            "listed_files": len(entries),
            "years_queried": aqi_years,
        }
        write_json(MANIFESTS / kind / f"{sid}.json", result)
        return result
    finally:
        client.close()


def fetch_dataset(
    stations, kind, years=None, station_ids=None, workers=4, refresh=False, refresh_years=()
):
    selected = [s for s in stations if not station_ids or s["station_id"] in station_ids]
    if station_ids and set(station_ids) - {s["station_id"] for s in selected}:
        raise ValueError("Unknown station ID")
    results, failures = [], []
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {
            pool.submit(fetch_station, s, kind, years, refresh, refresh_years): s["station_id"]
            for s in selected
        }
        for future in as_completed(futures):
            sid = futures[future]
            try:
                result = future.result()
                results.append(result)
                log.info(
                    "%s: %s, %d files (%d/%d stations)",
                    kind,
                    sid,
                    len(result["files"]),
                    len(results),
                    len(selected),
                )
            except Exception as error:
                failures.append({"station_id": sid, "error": str(error)})
                log.error("%s: %s failed: %s", kind, sid, error)
    manifest = {
        "kind": kind,
        "fetched_at": datetime.now(timezone.utc).isoformat(),
        "station_count": len(selected),
        "stations": results,
        "failures": failures,
        "scope": {"years": years, "station_ids": station_ids},
        "aqi_years": [FIRST_HOURLY_AQI_YEAR, datetime.now().year],
    }
    manifest_path = MANIFESTS / f"{kind}.json"
    if not failures or not manifest_path.exists():
        write_json(manifest_path, manifest)
    if failures:
        raise RuntimeError(f"{len(failures)} stations failed; rerun fetch.py before parsing")
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-type", choices=[*DATASETS, "all"], default="raw")
    parser.add_argument(
        "--year", type=int, action="append", help="Repeat to select years; default: all available"
    )
    parser.add_argument("--station", action="append", help="Repeat to select station IDs")
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--refresh", action="store_true", help="Redownload all selected files")
    parser.add_argument("--refresh-year", type=int, action="append", default=[])
    args = parser.parse_args()
    if args.workers < 1:
        parser.error("Workers must be positive")
    if args.data_type != "all" and DATASETS[args.data_type].layout == "monthly-aqi":
        if args.year and min(args.year) < FIRST_HOURLY_AQI_YEAR:
            parser.error(f"Hourly AQI starts at {FIRST_HOURLY_AQI_YEAR}")
    logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
    client = CPCBClient()
    try:
        stations = client.stations()
    finally:
        client.close()
    for kind in DATASETS if args.data_type == "all" else [args.data_type]:
        years = sorted(set(args.year)) if args.year else None
        dataset = DATASETS[kind]
        if dataset.layout == "monthly-aqi" and years:
            years = [year for year in years if year >= FIRST_HOURLY_AQI_YEAR]
            if not years:
                continue
        fetch_dataset(
            city_locations(stations) if dataset.is_city else stations,
            kind, years, args.station, args.workers, args.refresh, args.refresh_year
        )


if __name__ == "__main__":
    main()
