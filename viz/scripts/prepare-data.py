"""Build lossless hourly tiles and daily summaries from the two hourly sources."""
import hashlib
import fcntl
import io
import json
from pathlib import Path
import polars as pl

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'viz/static/data'
OUT.mkdir(parents=True, exist_ok=True)
# Serialize preparation across dev/build commands in the same workspace.
_build_lock = (OUT / '.prepare.lock').open('w')
fcntl.flock(_build_lock, fcntl.LOCK_EX)
SOURCES = [ROOT / 'data/cpcb-aqi.parquet', ROOT / 'data/cpcb-hourly-air-quality.parquet']
VERSION = 6
fingerprint = {p.name: [p.stat().st_size, p.stat().st_mtime_ns] for p in SOURCES}
manifest_path = OUT / 'manifest.json'
if manifest_path.exists():
    old = json.loads(manifest_path.read_text())
    if old.get('version') == VERSION and old.get('sources') == fingerprint and all((OUT / p).exists() for p in old['files']):
        print('Air quality tiles are up to date.')
        raise SystemExit
columns = ['PM2.5 (µg/m³)', 'PM10 (µg/m³)', 'NO2 (µg/m³)', 'SO2 (µg/m³)', 'CO (mg/m³)', 'Ozone (µg/m³)', 'NH3 (µg/m³)']
metrics = [dict(id='AQI', label='Air Quality Index', unit='AQI')]
metrics += [dict(id=c.split(' (')[0], label=c.split(' (')[0], unit=c.split('(')[1][:-1]) for c in columns]
metadata = pl.concat([pl.scan_parquet(p).select('Station ID', 'State', 'City', 'Station Name') for p in SOURCES]).unique().collect()
stations = {r['Station ID']: dict(id=r['Station ID'], state=r['State'], city=r['City'], name=r['Station Name']) for r in metadata.to_dicts()}
manifest = dict(version=VERSION, sources=fingerprint, files={}, tiles=[], metrics=metrics, stations=sorted(stations.values(), key=lambda s: (s['state'], s['city'], s['name'])), coverage={}, years=[], timezone='Asia/Kolkata', timestamps='UTC epoch seconds; AQI source calendar hours interpreted as IST')
years = set()

def publish(frame, kind, metric, period):
    # Stable sort + content addresses: unchanged partitions are neither rewritten nor uploaded.
    frame = frame.sort(['Station', 'Time'] if kind == 'hourly' else ['Time'] if kind == 'national' else ['Date', 'Station'])
    buf = io.BytesIO()
    frame.write_parquet(buf, compression='zstd', statistics=True, row_group_size=32768)
    content = buf.getvalue()
    digest = hashlib.sha256(content).hexdigest()[:16]
    key = f'{kind}/{metric}/{period}.{digest}.parquet'
    path = OUT / key
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        temporary = path.with_suffix('.tmp')
        temporary.write_bytes(content)
        temporary.replace(path)
    manifest['files'][key] = len(content)
    manifest['tiles'].append(dict(path=key, kind=kind, metric=metric, period=period))

def process(rows, metric):
    if rows.is_empty():
        return
    if rows.select(pl.struct('Station', 'Time').is_duplicated().any()).item():
        raise ValueError(f'Duplicate station/timestamp in {metric}')
    local = pl.col('Time').cast(pl.Datetime('ms', 'UTC')).dt.convert_time_zone('Asia/Kolkata')
    rows = rows.with_columns((pl.col('Time') * 1000).alias('Time')).with_columns(local.dt.strftime('%Y-%m-%d').alias('Date'))
    lo, hi = rows['Date'].min(), rows['Date'].max()
    prev = manifest['coverage'].get(metric)
    manifest['coverage'][metric] = dict(start=min(lo, prev['start']) if prev else lo, end=max(hi, prev['end']) if prev else hi)
    year = lo[:4]
    years.add(int(year))
    expressions = [pl.col('Value').sum().alias('Sum'), pl.len().alias('Count'), pl.col('Value').max().alias('Max')]
    if metric == 'AQI':
        for i, (low, high) in enumerate([(0, 50), (50, 100), (100, 200), (200, 300), (300, 400), (400, 500)]):
            expressions.append(((pl.col('Value') >= low if i == 0 else pl.col('Value') > low) & (pl.col('Value') <= high)).sum().alias(f'B{i}'))
    else:
        limits={'PM2.5':[30,60,90,120,250],'PM10':[50,100,250,350,430],'NO2':[40,80,180,280,400],'SO2':[40,80,380,800,1600],'CO':[1,2,10,17,34],'Ozone':[50,100,168,208,748],'NH3':[200,400,800,1200,1800]}[metric]
        value=pl.col('Value')
        for i in range(6):
            predicate=(value<=limits[i]) if i==0 else (value>limits[i-1]) if i==5 else ((value>limits[i-1]) & (value<=limits[i]))
            expressions.append(predicate.sum().alias(f'B{i}'))
    daily = rows.group_by('Station', 'Date').agg(expressions)
    publish(daily, 'daily', metric, year)
    # Both resolutions derive from exactly the same cleaned observations.
    assert daily['Count'].sum() == len(rows)
    rows = rows.with_columns((pl.col('Time') // 1000).alias('Time'))
    national = rows.group_by('Time').agg(expressions)
    publish(national, 'national', metric, year)
    for (month,), part in rows.with_columns(pl.col('Date').str.slice(0, 7).alias('Month')).partition_by('Month', as_dict=True).items():
        publish(part.select('Station', 'Time', 'Value'), 'hourly', metric, month)
    print(f'{metric} {year}: {len(rows):,} readings, {len(daily):,} station days', flush=True)

aqi = pl.scan_parquet(SOURCES[0])
hours = [f'{h:02}:00:00' for h in range(24)]
for year in aqi.select(pl.col('Date').dt.year().unique()).collect().to_series().sort():
    rows = aqi.filter(pl.col('Date').dt.year() == year).select('Station ID', 'Date', *hours).collect().unpivot(on=hours, index=['Station ID', 'Date'], variable_name='Hour', value_name='Value')
    rows = rows.filter(pl.col('Value').is_finite() & pl.col('Value').is_between(0, 500))
    rows = rows.select(pl.col('Station ID').alias('Station'), (pl.col('Date') + pl.duration(hours=pl.col('Hour').str.slice(0, 2).cast(pl.Int64))).dt.replace_time_zone('Asia/Kolkata').dt.epoch('s').alias('Time'), 'Value')
    process(rows, 'AQI')
scan = pl.scan_parquet(SOURCES[1]).select('Station ID', 'Timestamp', *columns).with_columns(pl.col('Timestamp').dt.convert_time_zone('Asia/Kolkata').alias('Local'))
for year in scan.select(pl.col('Local').dt.year().unique()).collect().to_series().sort():
    frame = scan.filter(pl.col('Local').dt.year() == year).collect(engine='streaming')
    for col in columns:
        rows = frame.filter(pl.col(col).is_finite() & (pl.col(col) >= 0)).select(pl.col('Station ID').alias('Station'), pl.col('Timestamp').dt.epoch('s').alias('Time'), pl.col(col).alias('Value'))
        process(rows, col.split(' (')[0])
manifest['years'] = sorted(years, reverse=True)
manifest_path.with_suffix('.tmp').write_text(json.dumps(manifest, separators=(',', ':')))
manifest_path.with_suffix('.tmp').replace(manifest_path)
# Only remove generated Parquet files after a successful publication. Source data is untouched.
for path in OUT.rglob('*.parquet'):
    if path.relative_to(OUT).as_posix() not in manifest['files']:
        path.unlink()
print(f"Published {len(manifest['files'])} tiles, {sum(manifest['files'].values()) / 1e6:.1f} MB.")
