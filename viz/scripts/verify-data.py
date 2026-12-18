"""Independent hourly-source oracle; verify generated summaries conserve the data."""
import json
import math
from datetime import date
from pathlib import Path
import polars as pl
ROOT = Path(__file__).resolve().parents[2]
manifest = json.loads((ROOT / 'viz/static/data/manifest.json').read_text())
cases = [
    dict(metric='AQI', start='2026-11-01', end='2026-11-30', states=[]),
    dict(metric='AQI', start='2026-10-01', end='2026-11-30', states=['Delhi'], statistic='max'),
    dict(metric='AQI', start='2024-12-28', end='2025-01-03', states=['Maharashtra'], interval='month'),
    dict(metric='PM2.5', start='2026-12-01', end='2026-12-10', states=['Delhi']),
    dict(metric='CO', start='2009-01-01', end='2009-01-03', states=[]),
]
delhi = next(s for s in manifest['stations'] if s['state']=='Delhi')
cases += [
 dict(metric='AQI',start='2026-11-01',end='2026-11-07',cities=[delhi['state']+'|'+delhi['city']],compare='station'),
 dict(metric='PM10',start='2026-12-01',end='2026-12-10',stations=[delhi['id']],compare='station'),
]
output=[]
for case in cases:
    f=dict(states=[],cities=[],stations=[],statistic='mean',interval='day',compare='city')
    f.update(case)
    selected_ids=[s['id'] for s in manifest['stations'] if (not f['states'] or s['state'] in f['states']) and (not f['cities'] or s['state']+'|'+s['city'] in f['cities']) and (not f['stations'] or s['id'] in f['stations'])]
    if f['metric']=='AQI':
        scan=pl.scan_parquet(ROOT/'data/cpcb-aqi.parquet').filter(pl.col('Date').is_between(pl.lit(f['start']).str.to_datetime(),pl.lit(f['end']).str.to_datetime()))
        raw_all=scan.collect().unpivot(on=[f'{i:02}:00:00' for i in range(24)],index=['Station ID','Date','State','City'],value_name='Value').filter(pl.col('Value').is_finite() & pl.col('Value').is_between(0,500))
        raw=raw_all.filter(pl.col('Station ID').is_in(selected_ids))
        bins=[raw.filter((pl.col('Value')>=lo if i==0 else pl.col('Value')>lo)&(pl.col('Value')<=hi)).height for i,(lo,hi) in enumerate([(0,50),(50,100),(100,200),(200,300),(300,400),(400,500)])]
    else:
        col=next(m for m in manifest['metrics'] if m['id']==f['metric'])
        source_col=f"{col['id']} ({col['unit']})"
        scan=pl.scan_parquet(ROOT/'data/cpcb-hourly-air-quality.parquet').with_columns(pl.col('Timestamp').dt.convert_time_zone('Asia/Kolkata').dt.strftime('%Y-%m-%d').alias('Date'))
        scan=scan.filter(pl.col('Date').is_between(pl.lit(f['start']),pl.lit(f['end'])))
        raw_all=scan.select('Station ID','Date','State','City',pl.col(source_col).alias('Value')).filter(pl.col('Value').is_finite() & (pl.col('Value')>=0)).collect()
        raw=raw_all.filter(pl.col('Station ID').is_in(selected_ids))
        limits={'PM2.5':[30,60,90,120,250],'PM10':[50,100,250,350,430],'NO2':[40,80,180,280,400],'SO2':[40,80,380,800,1600],'CO':[1,2,10,17,34],'Ozone':[50,100,168,208,748],'NH3':[200,400,800,1200,1800]}[f['metric']]
        bins=[raw.filter((pl.col('Value')<=limits[i]) if i==0 else (pl.col('Value')>limits[i-1]) if i==5 else ((pl.col('Value')>limits[i-1]) & (pl.col('Value')<=limits[i]))).height for i in range(6)]
    expected=dict(count=raw.height,mean=raw['Value'].mean(),max=raw['Value'].max(),stations=raw['Station ID'].n_unique(),days=raw['Date'].n_unique(),bins=bins)
    if f['metric']!='AQI':
        expressions=[]
        for i in range(6):
            predicate=(pl.col('Value')<=limits[i]) if i==0 else (pl.col('Value')>limits[i-1]) if i==5 else ((pl.col('Value')>limits[i-1]) & (pl.col('Value')<=limits[i]))
            expressions.append(predicate.sum().alias(f'B{i}'))
        expected['measurementStateBins']={r['State']:dict(count=r['count'],bins=[r[f'B{i}'] for i in range(6)]) for r in raw.group_by('State').agg(pl.len().alias('count'),*expressions).to_dicts()}
    date_expr=pl.col('Date').dt.strftime('%Y-%m-%d') if f['metric']=='AQI' else pl.col('Date')
    period_expr=date_expr.str.slice(0,7) if f['interval']=='month' else date_expr
    expected['nationalTrend']={row['Period']:dict(value=row['Value'],count=row['Count']) for row in raw_all.group_by(period_expr.alias('Period')).agg(pl.col('Value').mean(),pl.len().alias('Count')).to_dicts()}

    expected['timeline']={}
    expected['reportedDays']={}
    period_days=(date.fromisoformat(f['end'])-date.fromisoformat(f['start'])).days+1
    for kind, keys in [('state',['State']),('city',['State','City']),('station',['Station ID'])]:
        locations=raw.group_by(keys).agg(date_expr.n_unique().alias('Days'),(pl.col('Value').max() if f['statistic']=='max' else pl.col('Value').mean()).alias('Value')).to_dicts()
        eligible=[]
        for row in locations:
            key=row['State'] if kind=='state' else row['State']+'|'+row['City'] if kind=='city' else row['Station ID']
            label=row['State'] if kind=='state' else row['City'] if kind=='city' else next(s['name'] for s in manifest['stations'] if s['id']==row['Station ID'])
            if kind==f['compare']: expected['reportedDays'][key]=row['Days']
            if row['Days']*5>=period_days*4: eligible.append(dict(key=key,label=label,value=row['Value'],days=row['Days']))
        expected['timeline'][kind]=sorted(eligible,key=lambda row:(-row['value'],row['label']))

    station_values=raw.group_by('Station ID').agg((pl.col('Value').max() if f['statistic']=='max' else pl.col('Value').mean()).alias('Value'))
    expected['stationSpread']=station_values.select(pl.col('Value').min().alias('min'),pl.col('Value').max().alias('max'),pl.col('Value').quantile(.25,interpolation='linear').alias('q1'),pl.col('Value').median().alias('median'),pl.col('Value').quantile(.75,interpolation='linear').alias('q3'),pl.len().alias('count')).to_dicts()[0]
    if f['metric']=='AQI':
        category_expressions=[]
        for i,(lo,hi) in enumerate([(0,50),(50,100),(100,200),(200,300),(300,400),(400,500)]):
            category_expressions.append(((pl.col('Value')>=lo if i==0 else pl.col('Value')>lo)&(pl.col('Value')<=hi)).sum().alias(f'B{i}'))
        expected['stateBins']={row['State']:dict(count=row['count'],bins=[row[f'B{i}'] for i in range(6)]) for row in raw.group_by('State').agg(pl.len().alias('count'),*category_expressions).to_dicts()}
        expected['cityBins']={row['State']+'|'+row['City']:dict(count=row['count'],bins=[row[f'B{i}'] for i in range(6)]) for row in raw.group_by('State','City').agg(pl.len().alias('count'),*category_expressions).to_dicts()}
        expected['stationHourlyBins']={row['Station ID']:dict(count=row['count'],bins=[row[f'B{i}'] for i in range(6)]) for row in raw.group_by('Station ID').agg(pl.len().alias('count'),*category_expressions).to_dicts()}

        station_values=raw.group_by('Station ID').agg((pl.col('Value').max() if f['statistic']=='max' else pl.col('Value').mean()).alias('Value'))
        expected['stationBins']=[station_values.filter((pl.col('Value')>=lo if i==0 else pl.col('Value')>lo)&(pl.col('Value')<=hi)).height for i,(lo,hi) in enumerate([(0,50),(50,100),(100,200),(200,300),(300,400),(400,500)])]
        for label,keys in [('stateDistributionBins',['State']),('cityDistributionBins',['State','City'])]:
            location_values=raw.group_by(keys).agg((pl.col('Value').max() if f['statistic']=='max' else pl.col('Value').mean()).alias('Value'))
            expected[label]=[location_values.filter((pl.col('Value')>=lo if i==0 else pl.col('Value')>lo)&(pl.col('Value')<=hi)).height for i,(lo,hi) in enumerate([(0,50),(50,100),(100,200),(200,300),(300,400),(400,500)])]


    paths=[ROOT/'viz/static/data'/key for key in manifest['files'] if key.startswith('daily/'+f['metric']+'/') and f['start'][:4]<=Path(key).stem[:4]<=f['end'][:4]]
    tile=pl.scan_parquet(paths).filter(pl.col('Date').is_between(pl.lit(f['start']),pl.lit(f['end'])))
    tile=tile.filter(pl.col('Station').is_in(selected_ids))
    totals=tile.select(pl.col('Sum').sum(),pl.col('Count').sum(),pl.col('Max').max()).collect().row(0)
    assert totals[1]==expected['count'],(f,totals,expected)
    assert math.isclose(totals[0]/totals[1],expected['mean'],rel_tol=1e-10)
    assert totals[2]==expected['max']
    category_totals=tile.select([pl.col(f'B{i}').sum() for i in range(6)]).collect().row(0)
    assert list(category_totals)==expected['bins'], (f, category_totals, expected['bins'])
    output.append(dict(filters=f,expected=expected))
print(json.dumps(output))
