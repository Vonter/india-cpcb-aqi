#!/usr/bin/env python3
"""Export air quality datasets."""

import argparse
from datetime import datetime, timedelta
import csv
import io
import json
import logging
from pathlib import Path
import zipfile

import openpyxl
import polars as pl
import pyarrow as pa
import pyarrow.parquet as pq

from common import (
    DATA,
    DATASETS,
    FIRST_HOURLY_AQI_YEAR,
    HOURS,
    MANIFESTS,
    META,
    MONTHS,
    STATION_FIELDS,
    checksum,
    file_checksum,
    find_daily_aqi_header,
    load_manifest,
    read_json,
    source_records,
    write_json,
)

log = logging.getLogger(__name__)


def parse_aqi(content, entry, station):
    workbook = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    try:
        if len(workbook.worksheets) != 1:
            raise ValueError("Expected one AQI worksheet")
        values = iter(workbook.active.values)
        header = [str(value).strip() for value in next(values)]
        header = [value + ":00" if len(value) == 5 else value for value in header]
        if header != ["Date"] + HOURS:
            raise ValueError(f"Unexpected AQI columns: {header}")
        year, month = int(entry["year"]), MONTHS.index(entry["month"]) + 1
        rows = []
        for row in values:
            if all(value is None for value in row):
                continue
            day = row[0]
            if isinstance(day, str) and day.strip().isdigit():
                day = int(day)
            if not isinstance(day, (int, float)) or int(day) != day:
                raise ValueError(f"Invalid source day: {day}")
            measurements = [aqi_value(value) for value in row[1:]]
            try:
                stamp = datetime(year, month, int(day))
            except ValueError:
                if any(value is not None for value in measurements):
                    raise ValueError(f"Readings on an invalid date: {year}/{month}/{day}")
                continue
            rows.append([stamp, *measurements])
        frame = pl.DataFrame(
            rows,
            schema={"Date": pl.Datetime("ns"), **dict.fromkeys(HOURS, pl.Float64)},
            orient="row",
        )
        return add_metadata(frame, station)
    finally:
        workbook.close()


def aqi_value(value):
    if value is None or str(value).strip().casefold() in ("", "na", "nan", "n/a", "-"):
        return None
    return float(value)


def parse_daily_aqi(content, entry, station):
    workbook = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    year = int(entry["year"])
    try:
        if len(workbook.worksheets) != 1 and workbook.sheetnames != ["AQI", "Prominent Parameters"]:
            raise ValueError(f"Unexpected daily AQI worksheets: {workbook.sheetnames}")
        frame = parse_daily_sheet(
            workbook.worksheets[0], year, "16:00:00", pl.Float64, aqi_value
        )
        if len(workbook.worksheets) == 2:
            parameters = parse_daily_sheet(
                workbook.worksheets[1], year, "Prominent Parameters", pl.String, str
            )
            frame = frame.join(parameters, on="Date", how="full", coalesce=True)
        else:
            frame = frame.with_columns(pl.lit(None, dtype=pl.String).alias("Prominent Parameters"))
        return add_metadata(frame.sort("Date"), station)
    finally:
        workbook.close()


def parse_daily_sheet(sheet, year, column, dtype, convert):
    values = iter(sheet.values)
    find_daily_aqi_header(values)
    rows = []
    in_summary = False
    for row in values:
        day, *months = row[:13]
        if isinstance(day, str) and day.strip().casefold() == "good":
            in_summary = True
        if isinstance(day, str) and day.strip().isdigit():
            day = int(day)
        if in_summary and not isinstance(day, (int, float)):
            continue
        if (day is None or str(day).strip() == "") and all(
            value is None or str(value).strip() == "" for value in months
        ):
            continue
        if in_summary or not isinstance(day, (int, float)) or int(day) != day:
            raise ValueError(f"Invalid daily AQI source day: {day}")
        for month, value in enumerate(months, 1):
            if value is None or str(value).strip().casefold() in ("", "na", "nan", "n/a", "-"):
                continue
            rows.append((datetime(year, month, int(day)), convert(value)))
    frame = pl.DataFrame(rows, schema={"Date": pl.Datetime("ns"), column: dtype}, orient="row")
    if frame["Date"].n_unique() != frame.height:
        raise ValueError(f"Duplicate daily AQI dates in {sheet.title} for {year}")
    return frame


def add_metadata(frame, station):
    return frame.with_columns(
        [pl.lit(station[key]).alias(column) for key, column in zip(STATION_FIELDS, META)]
    ).select(META + frame.columns)


def parse_measurements(content, entry, station):
    frame = pl.read_csv(io.BytesIO(content), infer_schema=False, null_values=["NA", "NaN"])
    if not frame.columns or frame.columns[0] != "Timestamp":
        raise ValueError("Expected a Timestamp column")
    frame = frame.with_columns(
        pl.coalesce(
            pl.col("Timestamp").str.to_datetime(format="%Y-%m-%d %H:%M:%S", strict=False),
            pl.col("Timestamp").str.to_datetime(format="%Y-%m-%d", strict=False),
        ).dt.replace_time_zone("UTC"),
        *[pl.col(column).cast(pl.Float64, strict=True) for column in frame.columns[1:]],
    )
    if frame["Timestamp"].null_count():
        raise ValueError(f"Missing or invalid source timestamp: {entry.get('filepath', entry)}")
    return add_metadata(frame, station)


def align_measurements(frame, columns):
    missing = [pl.lit(None, dtype=pl.Float64).alias(c) for c in columns if c not in frame.columns]
    return frame.with_columns(missing).select(META + ["Timestamp"] + columns)


def measurement_columns(records):
    columns = []
    for _, entry in records:
        with zipfile.ZipFile(entry["archive"]) as archive, archive.open(entry["member"]) as stream:
            header = next(csv.reader([stream.readline().decode("utf-8-sig")]))
        if header[0] != "Timestamp":
            raise ValueError(f"Unexpected header: {entry}")
        columns.extend(name for name in header[1:] if name not in columns)
    return columns


def export_dataset(kind, records, output_dir, year=None, force=False):
    """Stage both formats; keep previous outputs if any source fails."""
    prefix = DATASETS[kind].prefix + (f"-{year}" if year is not None else "")
    parquet = output_dir / f"{prefix}.parquet"
    csv_path = output_dir / f"{prefix}.csv.zip"
    target = checksum(str(parquet.resolve()).encode())[:12]
    report_path = MANIFESTS / "builds" / f"{prefix}-{target}.json"
    dataset = DATASETS[kind]
    version = b"export-v2" if kind in ("hourly", "aqi") else b"export-v1"
    fingerprint = checksum(json.dumps(records, sort_keys=True).encode() + version)
    previous = read_json(report_path, {})
    outputs = [parquet, csv_path]
    if not force and previous.get("input_sha256") == fingerprint:
        if all(
            p.exists()
            and previous.get("outputs", {}).get(str(p)) == [p.stat().st_size, p.stat().st_mtime_ns]
            for p in outputs
        ):
            log.info("Unchanged: %s", prefix)
            return previous
    if dataset.layout == "monthly-aqi":
        columns = HOURS
        parse_source = parse_aqi
    elif dataset.layout == "daily-aqi":
        columns = ["16:00:00"]
        parse_source = parse_daily_aqi
    else:
        columns = measurement_columns(records)
        parse_source = parse_measurements
    output_dir.mkdir(parents=True, exist_ok=True)
    ptemp, ctemp = [path.with_suffix(path.suffix + ".tmp") for path in outputs]
    writer = None
    pending, pending_rows = [], 0
    rows = points = 0
    stations, years, sources = set(), set(), []
    try:
        with zipfile.ZipFile(ctemp, "w", zipfile.ZIP_DEFLATED, compresslevel=1) as container:
            stream = container.open(f"{prefix}.csv", "w", force_zip64=True)
            try:
                for station, entry in records:
                    with zipfile.ZipFile(entry["archive"]) as archive:
                        content = archive.read(entry["member"])
                    if checksum(content) != entry["sha256"]:
                        raise ValueError(
                            f'Source checksum mismatch: {entry["archive"]}:{entry["member"]}'
                        )
                    try:
                        frame = parse_source(content, entry, station)
                    except (ValueError, pl.exceptions.PolarsError) as error:
                        raise ValueError(f'Could not parse {entry["filepath"]}: {error}') from error
                    if dataset.layout == "measurements":
                        frame = align_measurements(frame, columns)
                    if kind in ("raw", "8hour", "daily"):
                        frame = frame.filter(
                            pl.any_horizontal(pl.col(c).is_not_null() for c in columns)
                        ).sort("Timestamp")
                    if dataset.is_city:
                        frame = frame.drop("Station ID", "Station Name")
                    count = sum(frame[c].len() - frame[c].null_count() for c in columns)
                    sources.append(
                        {
                            "station_id": station["station_id"],
                            "member": entry["member"],
                            "rows": frame.height,
                            "non_null_measurements": count,
                        }
                    )
                    if not frame.height:
                        continue
                    table = frame.to_arrow()
                    if writer is None:
                        writer = pq.ParquetWriter(ptemp, table.schema, compression="zstd")
                    pending.append(table)
                    pending_rows += frame.height
                    if pending_rows >= 65536:
                        writer.write_table(pa.concat_tables(pending))
                        pending.clear()
                        pending_rows = 0
                    frame.write_csv(stream, include_header=rows == 0)
                    rows += frame.height
                    points += count
                    stations.add(station["station_id"])
                    years.add(int(entry["year"]))
                if writer is None:
                    log.info("No measurements: %s", prefix)
                    return {"rows": 0, "exported": False}
                if pending:
                    writer.write_table(pa.concat_tables(pending))
            finally:
                stream.close()
        writer.close()
        writer = None
        ptemp.replace(parquet)
        ctemp.replace(csv_path)
    finally:
        if writer:
            writer.close()
        ptemp.unlink(missing_ok=True)
        ctemp.unlink(missing_ok=True)
    result = {
        "kind": kind,
        "rows": rows,
        "non_null_measurements": points,
        "stations": len(stations),
        "years": sorted(years),
        "input_sha256": fingerprint,
        "source_files": sources,
        "outputs": {str(p): [p.stat().st_size, p.stat().st_mtime_ns] for p in outputs},
        "sha256": {str(p): file_checksum(p) for p in outputs},
    }
    write_json(report_path, result)
    if kind in ("hourly", "aqi"):
        csv_path.with_suffix(".gz").unlink(missing_ok=True)
    log.info("%s: %d rows, %d measurements, %d stations", prefix, rows, points, len(stations))
    return result


def generate_latest_parquet(output_dir):
    files = [
        p
        for p in output_dir.glob("cpcb-air-quality-*.parquet")
        if p.stem.removeprefix("cpcb-air-quality-").isdigit()
    ]
    if not files:
        return
    source = pl.scan_parquet(max(files))
    maximum = source.select(pl.col("Timestamp").max()).collect().item()
    if maximum is not None:
        path = output_dir / "latest-air-quality.parquet"
        temporary = path.with_suffix(".parquet.tmp")
        try:
            source.filter(pl.col("Timestamp") >= maximum - timedelta(days=7)).sink_parquet(
                temporary, compression="snappy"
            )
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)


def parse_dataset(
    kind, years=None, station_ids=None, output_dir=DATA, force=False, *, skip_empty=False
):
    manifest = load_manifest(kind)
    scope = manifest["scope"]
    partial_stations = station_ids or scope["station_ids"]
    if partial_stations and output_dir.resolve() == DATA.resolve():
        raise ValueError("Station subsets require a separate --out-dir")
    known = {item["station"]["station_id"] for item in manifest["stations"]}
    if station_ids and set(station_ids) - known:
        raise ValueError("Unknown or unfetched station ID")
    selected_years = years or scope["years"]
    records = list(source_records(manifest, selected_years, station_ids))
    if not records:
        if skip_empty and (selected_years or partial_stations):
            log.info("No %s sources in the selected scope", kind)
            return []
        raise ValueError(f"No cached sources for {kind} and the selected scope")
    if kind == "raw" or selected_years:
        results = [
            export_dataset(
                kind,
                [(s, e) for s, e in records if int(e["year"]) == year],
                output_dir,
                year,
                force,
            )
            for year in sorted({int(e["year"]) for _, e in records})
        ]
    else:
        results = [export_dataset(kind, records, output_dir, force=force)]
    if kind == "raw":
        generate_latest_parquet(output_dir)
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--data-type", choices=[*DATASETS, "all"], default="raw",
        help="Select a dataset, or all station and city datasets",
    )
    parser.add_argument("--year", type=int, action="append")
    parser.add_argument(
        "--station", action="append",
        help="Filter by station ID. With --data-type all, process station datasets only",
    )
    parser.add_argument("--out-dir", type=Path, default=DATA)
    parser.add_argument(
        "--force", action="store_true", help="Rebuild even if the input fingerprint is unchanged"
    )
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
    all_datasets = args.data_type == "all"
    kinds = DATASETS if all_datasets else [args.data_type]
    results = []
    for kind in kinds:
        dataset = DATASETS[kind]
        if all_datasets:
            if args.station and dataset.is_city:
                continue
            if (
                args.year and max(args.year) < FIRST_HOURLY_AQI_YEAR
                and dataset.layout == "monthly-aqi"
            ):
                log.info("No %s sources before %d", kind, FIRST_HOURLY_AQI_YEAR)
                continue
        results.extend(
            parse_dataset(
                kind, args.year, args.station, args.out_dir, args.force, skip_empty=all_datasets
            )
        )
    if not results:
        parser.error("No cached sources match the selected scope")


if __name__ == "__main__":
    main()
