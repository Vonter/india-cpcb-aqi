"""Independent raw-source expectations for hourly queries, not generated tile results."""
import json
from pathlib import Path
import polars as pl
ROOT=Path(__file__).resolve().parents[2]
m=json.loads((ROOT/'viz/static/data/manifest.json').read_text())
station=next(s['id'] for s in m['stations'] if s['state']=='Delhi' and s['id']=='site_105') if any(s['id']=='site_105' for s in m['stations']) else next(s['id'] for s in m['stations'] if s['state']=='Delhi')
cases=[
 dict(metric='AQI',start='2026-11-01',end='2026-11-07',states=['Delhi'],compare='station'),
 dict(metric='AQI',start='2024-12-30',end='2025-01-03',states=['Maharashtra'],hourStart=22,hourEnd=6),
 dict(metric='AQI',start='2026-10-30',end='2026-11-03',stations=[station],weekdays='weekend',statistic='max'),
 dict(metric='AQI',start='2026-11-01',end='2026-11-07',stations=[station],interval='day',hourStart=8,hourEnd=12),
 dict(metric='PM2.5',start='2026-12-01',end='2026-12-03',states=['Delhi']),
 dict(metric='PM10',start='2024-12-31',end='2025-01-02',states=['Delhi'],hourStart=20,hourEnd=4),
 dict(metric='CO',start='2009-01-01',end='2009-01-07',weekdays='weekday',statistic='max'),
 dict(metric='SO2',start='2026-12-01',end='2026-12-03',states=['Delhi']),
 dict(metric='Ozone',start='2026-12-01',end='2026-12-03',states=['Delhi']),
 dict(metric='NH3',start='2026-12-01',end='2026-12-03',states=['Delhi']),
 dict(metric='CO',start='2026-12-01',end='2026-12-03',states=['Delhi']),
 dict(metric='NO2',start='2026-12-01',end='2026-12-03',states=['Delhi'],interval='month',hourStart=10,hourEnd=16),
]
limits={'SO2':[40,80,380,800,1600],'Ozone':[50,100,168,208,748],'NH3':[200,400,800,1200,1800],'AQI':[50,100,200,300,400],'PM2.5':[30,60,90,120,250],'PM10':[50,100,250,350,430],'NO2':[40,80,180,280,400],'CO':[1,2,10,17,34]}
output=[]
for case in cases:
 f=dict(states=[],cities=[],stations=[],interval='hour',compare='city',statistic='mean',hourStart=0,hourEnd=24,weekdays='all');f.update(case)
 if f['metric']=='AQI':
  raw=pl.scan_parquet(ROOT/'data/cpcb-aqi.parquet').filter(pl.col('Date').is_between(pl.lit(f['start']).str.to_datetime(),pl.lit(f['end']).str.to_datetime())).collect().unpivot(on=[f'{h:02}:00:00' for h in range(24)],index=['Station ID','Date','State','City'],variable_name='Hour',value_name='Value')
  raw=raw.with_columns((pl.col('Date')+pl.duration(hours=pl.col('Hour').str.slice(0,2).cast(pl.Int64))).dt.replace_time_zone('Asia/Kolkata').alias('Local'))
 else:
  unit=next(x['unit'] for x in m['metrics'] if x['id']==f['metric'])
  raw=pl.scan_parquet(ROOT/'data/cpcb-hourly-air-quality.parquet').select('Station ID','State','City',pl.col('Timestamp').dt.convert_time_zone('Asia/Kolkata').alias('Local'),pl.col(f"{f['metric']} ({unit})").alias('Value')).filter(pl.col('Local').dt.strftime('%Y-%m-%d').is_between(pl.lit(f['start']),pl.lit(f['end']))).collect()
 raw=raw.filter(pl.col('Value').is_finite()&(pl.col('Value')>=0))
 if f['metric']=='AQI':raw=raw.filter(pl.col('Value')<=500)
 hour=pl.col('Local').dt.hour()
 pred=pl.lit(True) if f['hourStart']==f['hourEnd'] else ((hour>=f['hourStart'])&(hour<f['hourEnd'])) if f['hourStart']<f['hourEnd'] else ((hour>=f['hourStart'])|(hour<f['hourEnd']))
 if f['weekdays']!='all':pred=pred & (pl.col('Local').dt.weekday()<=5 if f['weekdays']=='weekday' else pl.col('Local').dt.weekday()>5)
 raw=raw.filter(pred).with_columns(pl.col('Local').dt.strftime('%Y-%m-%dT%H:%M%:z').alias('Key'))
 period=pl.col('Key').str.slice(0,7 if f['interval']=='month' else 10) if f['interval']!='hour' else pl.col('Key')
 def trend(frame,maximum=False):
  return {r['Period']:dict(value=r['Value'],count=r['Count']) for r in frame.group_by(period.alias('Period')).agg((pl.col('Value').max() if maximum else pl.col('Value').mean()).alias('Value'),pl.len().alias('Count')).to_dicts()}
 national=trend(raw)
 for field,col in [('states','State'),('stations','Station ID')]:
  if f[field]:raw=raw.filter(pl.col(col).is_in(f[field]))
 if f['cities']:raw=raw.filter((pl.col('State')+'|'+pl.col('City')).is_in(f['cities']))
 bins=[raw.filter(pl.col('Value')<=limits[f['metric']][0]).height]
 for i in range(1,6):bins.append(raw.filter((pl.col('Value')>limits[f['metric']][i-1]) & (pl.col('Value')<=limits[f['metric']][i] if i<5 else pl.lit(True))).height)
 output.append(dict(filters=f,expected=dict(count=len(raw),mean=raw['Value'].mean(),max=raw['Value'].max(),bins=bins,nationalTrend=national,trend=trend(raw,f['statistic']=='max'),minutes=sorted(raw['Local'].dt.minute().unique().to_list()),days=raw['Local'].dt.date().n_unique())))
print(json.dumps(output))
