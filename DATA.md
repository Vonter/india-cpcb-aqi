# india-cpcb-aqi

The source data is fetched from the [Central Pollution Control Board (CPCB) Data Repository](https://airquality.cpcb.gov.in/ccr/repository/data) and [Central Pollution Control Board (CPCB) AQI Repository](https://airquality.cpcb.gov.in/ccr/repository/aqi)

## Downloads

### Dataset inventory

The dataset consists of 25 Parquet files and 25 compressed CSV files. Each compressed CSV contains a single CSV with a matching filename pattern. The observation dates below indicate the first and last observations in the file. Coverage varies by station, city and parameter.

| Dataset | Parquet | Compressed CSV | Observation dates |
|---|---|---|---|
| Annual 15-minute station measurements, one pair per year for 2009–2026 | `cpcb-air-quality-YYYY.parquet` | `cpcb-air-quality-YYYY.csv.zip` | 2009-01-01 to 2026-12-16 |
| Hourly station measurements | `cpcb-hourly-air-quality.parquet` | `cpcb-hourly-air-quality.csv.zip` | 2009-01-01 to 2026-12-16 |
| 8-hour station measurements | `cpcb-8hour-air-quality.parquet` | `cpcb-8hour-air-quality.csv.zip` | 2009-01-01 to 2026-12-16 |
| 24-hour station measurements | `cpcb-daily-air-quality.parquet` | `cpcb-daily-air-quality.csv.zip` | 2009-01-01 to 2026-12-16 |
| Hourly station AQI | `cpcb-aqi.parquet` | `cpcb-aqi.csv.zip` | 2017-01-01 to 2026-11-30 |
| Daily 4 p.m. station AQI | `cpcb-daily-station-aqi.parquet` | `cpcb-daily-station-aqi.csv.zip` | 2016-01-01 to 2026-11-30 |
| Hourly city AQI | `cpcb-hourly-city-aqi.parquet` | `cpcb-hourly-city-aqi.csv.zip` | 2018-01-01 to 2026-11-30 |
| Daily 4 p.m. city AQI | `cpcb-daily-city-aqi.parquet` | `cpcb-daily-city-aqi.csv.zip` | 2017-01-01 to 2026-11-30 |

### Annual 15-minute air quality data

Pollutant concentrations and weather measurements at 15-minute intervals from CPCB monitoring stations across India. The dataset contains one Parquet and one comrpessed CSV for every year from 2009 through 2026.

### Hourly air quality data

Pollutant concentrations and weather measurements at hourly intervals from CPCB monitoring stations across India, combined into a single dataset covering 2009–2026. The files are `cpcb-hourly-air-quality.parquet` and `cpcb-hourly-air-quality.csv.zip`.

### Hourly AQI data

CPCB reports hourly Air Quality Index (AQI) values in separate station and city datasets. Each has one row per location per day and a separate column for each hour.

### Daily AQI data

The station and city datasets each contain CPCB's daily 4 p.m. AQI by location. They contain prominent pollutant labels where available from CPCB.

## Data Dictionary

### Annual 15-minute air quality data

| Variable | Type | Description |
|----------|------|-------------|
| Station ID | string | Unique identifier for each monitoring station (e.g., site_1406) |
| State | string | Name of the state or union territory where the station is located |
| City | string | Name of the city where the monitoring station is located |
| Station Name | string | Full name of the monitoring station |
| Timestamp | datetime | Timestamp of the air quality measurements in UTC (15-minute interval data, YYYY-MM-DD HH:MM:SS format) |
| PM2.5 (µg/m³) | float | Concentration of fine particulate matter (diameter ≤ 2.5 µm) in micrograms per cubic meter |
| PM10 (µg/m³) | float | Concentration of coarse particulate matter (diameter ≤ 10 µm) in micrograms per cubic meter |
| NO (µg/m³) | float | Concentration of nitric oxide in micrograms per cubic meter |
| NO2 (µg/m³) | float | Concentration of nitrogen dioxide in micrograms per cubic meter |
| NOx (ppb) | float | Concentration of nitrogen oxides (NO + NO2) in parts per billion |
| NH3 (µg/m³) | float | Concentration of ammonia in micrograms per cubic meter |
| SO2 (µg/m³) | float | Concentration of sulfur dioxide in micrograms per cubic meter |
| CO (mg/m³) | float | Concentration of carbon monoxide in milligrams per cubic meter |
| Ozone (µg/m³) | float | Concentration of ground-level ozone in micrograms per cubic meter |
| Benzene (µg/m³) | float | Concentration of benzene (volatile organic compound) in micrograms per cubic meter |
| Toluene (µg/m³) | float | Concentration of toluene (volatile organic compound) in micrograms per cubic meter |
| Xylene (µg/m³) | float | Concentration of xylene (volatile organic compound) in micrograms per cubic meter |
| O Xylene (µg/m³) | float | Concentration of ortho-xylene (volatile organic compound) in micrograms per cubic meter (typically null/not measured) |
| Eth-Benzene (µg/m³) | float | Concentration of ethylbenzene (volatile organic compound) in micrograms per cubic meter |
| MP-Xylene (µg/m³) | float | Concentration of meta/para-xylene (volatile organic compound) in micrograms per cubic meter |
| AT (°C) | float | Ambient air temperature in degrees Celsius |
| RH (%) | float | Relative humidity as a percentage |
| WS (m/s) | float | Wind speed in meters per second |
| WD (deg) | float | Wind direction in degrees (0-360) |
| RF (mm) | float | Rainfall in millimeters |
| TOT-RF (mm) | float | Total rainfall in millimeters |
| SR (W/mt2) | float | Solar radiation in watts per square meter |
| BP (mmHg) | float | Barometric pressure in millimeters of mercury |
| VWS (m/s) | float | Vertical wind speed in meters per second |

### Hourly air quality data

| Variable | Type | Description |
|----------|------|-------------|
| Station ID | string | Unique identifier for each monitoring station (e.g., site_1406) |
| State | string | Name of the state or union territory where the station is located |
| City | string | Name of the city where the monitoring station is located |
| Station Name | string | Full name of the monitoring station |
| Timestamp | datetime | Timestamp of the air quality measurements in UTC (hourly interval data, YYYY-MM-DD HH:MM:SS format) |
| PM2.5 (µg/m³) | float | Concentration of fine particulate matter (diameter ≤ 2.5 µm) in micrograms per cubic meter |
| PM10 (µg/m³) | float | Concentration of coarse particulate matter (diameter ≤ 10 µm) in micrograms per cubic meter |
| NO (µg/m³) | float | Concentration of nitric oxide in micrograms per cubic meter |
| NO2 (µg/m³) | float | Concentration of nitrogen dioxide in micrograms per cubic meter |
| NOx (ppb) | float | Concentration of nitrogen oxides (NO + NO2) in parts per billion |
| NH3 (µg/m³) | float | Concentration of ammonia in micrograms per cubic meter |
| SO2 (µg/m³) | float | Concentration of sulfur dioxide in micrograms per cubic meter |
| CO (mg/m³) | float | Concentration of carbon monoxide in milligrams per cubic meter |
| Ozone (µg/m³) | float | Concentration of ground-level ozone in micrograms per cubic meter |
| Benzene (µg/m³) | float | Concentration of benzene (volatile organic compound) in micrograms per cubic meter |
| Toluene (µg/m³) | float | Concentration of toluene (volatile organic compound) in micrograms per cubic meter |
| Xylene (µg/m³) | float | Concentration of xylene (volatile organic compound) in micrograms per cubic meter |
| O Xylene (µg/m³) | float | Concentration of ortho-xylene (volatile organic compound) in micrograms per cubic meter (typically null/not measured) |
| Eth-Benzene (µg/m³) | float | Concentration of ethylbenzene (volatile organic compound) in micrograms per cubic meter |
| MP-Xylene (µg/m³) | float | Concentration of meta/para-xylene (volatile organic compound) in micrograms per cubic meter |
| AT (°C) | float | Ambient air temperature in degrees Celsius |
| RH (%) | float | Relative humidity as a percentage |
| WS (m/s) | float | Wind speed in meters per second |
| WD (deg) | float | Wind direction in degrees (0-360) |
| RF (mm) | float | Rainfall in millimeters |
| TOT-RF (mm) | float | Total rainfall in millimeters |
| SR (W/mt2) | float | Solar radiation in watts per square meter |
| BP (mmHg) | float | Barometric pressure in millimeters of mercury |
| VWS (m/s) | float | Vertical wind speed in meters per second |

### 8-hour air quality data

Each row contains CPCB's published measurements for one station and one 8-hour interval.

| Variable | Type | Description |
|----------|------|-------------|
| Station ID | string | Unique identifier for each monitoring station (e.g., site_1406) |
| State | string | Name of the state or union territory where the station is located |
| City | string | Name of the city where the monitoring station is located |
| Station Name | string | Full name of the monitoring station |
| Timestamp | datetime | UTC timestamp of the 8-hour measurement record (YYYY-MM-DD HH:MM:SS format) |
| PM2.5 (µg/m³) | float | Concentration of fine particulate matter (diameter ≤ 2.5 µm) in micrograms per cubic meter |
| PM10 (µg/m³) | float | Concentration of coarse particulate matter (diameter ≤ 10 µm) in micrograms per cubic meter |
| NO (µg/m³) | float | Concentration of nitric oxide in micrograms per cubic meter |
| NO2 (µg/m³) | float | Concentration of nitrogen dioxide in micrograms per cubic meter |
| NOx (ppb) | float | Concentration of nitrogen oxides (NO + NO2) in parts per billion |
| NH3 (µg/m³) | float | Concentration of ammonia in micrograms per cubic meter |
| SO2 (µg/m³) | float | Concentration of sulfur dioxide in micrograms per cubic meter |
| CO (mg/m³) | float | Concentration of carbon monoxide in milligrams per cubic meter |
| Ozone (µg/m³) | float | Concentration of ground-level ozone in micrograms per cubic meter |
| Benzene (µg/m³) | float | Concentration of benzene (volatile organic compound) in micrograms per cubic meter |
| Toluene (µg/m³) | float | Concentration of toluene (volatile organic compound) in micrograms per cubic meter |
| Xylene (µg/m³) | float | Concentration of xylene (volatile organic compound) in micrograms per cubic meter |
| O Xylene (µg/m³) | float | Concentration of ortho-xylene (volatile organic compound) in micrograms per cubic meter (typically null/not measured) |
| Eth-Benzene (µg/m³) | float | Concentration of ethylbenzene (volatile organic compound) in micrograms per cubic meter |
| MP-Xylene (µg/m³) | float | Concentration of meta/para-xylene (volatile organic compound) in micrograms per cubic meter |
| AT (°C) | float | Ambient air temperature in degrees Celsius |
| RH (%) | float | Relative humidity as a percentage |
| WS (m/s) | float | Wind speed in meters per second |
| WD (deg) | float | Wind direction in degrees (0-360) |
| RF (mm) | float | Rainfall in millimeters |
| TOT-RF (mm) | float | Total rainfall in millimeters |
| SR (W/mt2) | float | Solar radiation in watts per square meter |
| BP (mmHg) | float | Barometric pressure in millimeters of mercury |
| VWS (m/s) | float | Vertical wind speed in meters per second |

### 24-hour air quality data

Each row contains CPCB's published measurements for one station and one 24-hour interval.

| Variable | Type | Description |
|----------|------|-------------|
| Station ID | string | Unique identifier for each monitoring station (e.g., site_1406) |
| State | string | Name of the state or union territory where the station is located |
| City | string | Name of the city where the monitoring station is located |
| Station Name | string | Full name of the monitoring station |
| Timestamp | datetime | UTC timestamp of the 24-hour measurement record (YYYY-MM-DD HH:MM:SS format) |
| PM2.5 (µg/m³) | float | Concentration of fine particulate matter (diameter ≤ 2.5 µm) in micrograms per cubic meter |
| PM10 (µg/m³) | float | Concentration of coarse particulate matter (diameter ≤ 10 µm) in micrograms per cubic meter |
| NO (µg/m³) | float | Concentration of nitric oxide in micrograms per cubic meter |
| NO2 (µg/m³) | float | Concentration of nitrogen dioxide in micrograms per cubic meter |
| NOx (ppb) | float | Concentration of nitrogen oxides (NO + NO2) in parts per billion |
| NH3 (µg/m³) | float | Concentration of ammonia in micrograms per cubic meter |
| SO2 (µg/m³) | float | Concentration of sulfur dioxide in micrograms per cubic meter |
| CO (mg/m³) | float | Concentration of carbon monoxide in milligrams per cubic meter |
| Ozone (µg/m³) | float | Concentration of ground-level ozone in micrograms per cubic meter |
| Benzene (µg/m³) | float | Concentration of benzene (volatile organic compound) in micrograms per cubic meter |
| Toluene (µg/m³) | float | Concentration of toluene (volatile organic compound) in micrograms per cubic meter |
| Xylene (µg/m³) | float | Concentration of xylene (volatile organic compound) in micrograms per cubic meter |
| O Xylene (µg/m³) | float | Concentration of ortho-xylene (volatile organic compound) in micrograms per cubic meter (typically null/not measured) |
| Eth-Benzene (µg/m³) | float | Concentration of ethylbenzene (volatile organic compound) in micrograms per cubic meter |
| MP-Xylene (µg/m³) | float | Concentration of meta/para-xylene (volatile organic compound) in micrograms per cubic meter |
| AT (°C) | float | Ambient air temperature in degrees Celsius |
| RH (%) | float | Relative humidity as a percentage |
| WS (m/s) | float | Wind speed in meters per second |
| WD (deg) | float | Wind direction in degrees (0-360) |
| RF (mm) | float | Rainfall in millimeters |
| TOT-RF (mm) | float | Total rainfall in millimeters |
| SR (W/mt2) | float | Solar radiation in watts per square meter |
| BP (mmHg) | float | Barometric pressure in millimeters of mercury |
| VWS (m/s) | float | Vertical wind speed in meters per second |

### Hourly station AQI data

Each row represents one station on one date.

| Variable | Type | Description |
|----------|------|-------------|
| Station ID | string | Unique identifier for each monitoring station (e.g., site_1406) |
| State | string | Name of the state or union territory where the station is located |
| City | string | Name of the city where the monitoring station is located |
| Station Name | string | Full name of the monitoring station |
| Date | datetime | Date of the AQI measurements (YYYY-MM-DD format) |
| 00:00:00 | float | AQI value measured at midnight (00:00 hours) |
| 01:00:00 | float | AQI value measured at 1:00 AM |
| 02:00:00 | float | AQI value measured at 2:00 AM |
| 03:00:00 | float | AQI value measured at 3:00 AM |
| 04:00:00 | float | AQI value measured at 4:00 AM |
| 05:00:00 | float | AQI value measured at 5:00 AM |
| 06:00:00 | float | AQI value measured at 6:00 AM |
| 07:00:00 | float | AQI value measured at 7:00 AM |
| 08:00:00 | float | AQI value measured at 8:00 AM |
| 09:00:00 | float | AQI value measured at 9:00 AM |
| 10:00:00 | float | AQI value measured at 10:00 AM |
| 11:00:00 | float | AQI value measured at 11:00 AM |
| 12:00:00 | float | AQI value measured at 12:00 PM (noon) |
| 13:00:00 | float | AQI value measured at 1:00 PM |
| 14:00:00 | float | AQI value measured at 2:00 PM |
| 15:00:00 | float | AQI value measured at 3:00 PM |
| 16:00:00 | float | AQI value measured at 4:00 PM |
| 17:00:00 | float | AQI value measured at 5:00 PM |
| 18:00:00 | float | AQI value measured at 6:00 PM |
| 19:00:00 | float | AQI value measured at 7:00 PM |
| 20:00:00 | float | AQI value measured at 8:00 PM |
| 21:00:00 | float | AQI value measured at 9:00 PM |
| 22:00:00 | float | AQI value measured at 10:00 PM |
| 23:00:00 | float | AQI value measured at 11:00 PM |

### Hourly city AQI data

Each row represents one city on one date.

| Variable | Type | Description |
|----------|------|-------------|
| State | string | Name of the state or union territory where the city is located |
| City | string | Name of the city for which CPCB reports AQI |
| Date | datetime | Date of the AQI measurements (YYYY-MM-DD format) |
| 00:00:00 | float | AQI value measured at midnight (00:00 hours) |
| 01:00:00 | float | AQI value measured at 1:00 AM |
| 02:00:00 | float | AQI value measured at 2:00 AM |
| 03:00:00 | float | AQI value measured at 3:00 AM |
| 04:00:00 | float | AQI value measured at 4:00 AM |
| 05:00:00 | float | AQI value measured at 5:00 AM |
| 06:00:00 | float | AQI value measured at 6:00 AM |
| 07:00:00 | float | AQI value measured at 7:00 AM |
| 08:00:00 | float | AQI value measured at 8:00 AM |
| 09:00:00 | float | AQI value measured at 9:00 AM |
| 10:00:00 | float | AQI value measured at 10:00 AM |
| 11:00:00 | float | AQI value measured at 11:00 AM |
| 12:00:00 | float | AQI value measured at 12:00 PM (noon) |
| 13:00:00 | float | AQI value measured at 1:00 PM |
| 14:00:00 | float | AQI value measured at 2:00 PM |
| 15:00:00 | float | AQI value measured at 3:00 PM |
| 16:00:00 | float | AQI value measured at 4:00 PM |
| 17:00:00 | float | AQI value measured at 5:00 PM |
| 18:00:00 | float | AQI value measured at 6:00 PM |
| 19:00:00 | float | AQI value measured at 7:00 PM |
| 20:00:00 | float | AQI value measured at 8:00 PM |
| 21:00:00 | float | AQI value measured at 9:00 PM |
| 22:00:00 | float | AQI value measured at 10:00 PM |
| 23:00:00 | float | AQI value measured at 11:00 PM |

### Daily 4 p.m. station AQI data

Each row represents one station on one report date.

| Variable | Type | Description |
|----------|------|-------------|
| Station ID | string | Unique identifier for each monitoring station (e.g., site_1406) |
| State | string | Name of the state or union territory where the station is located |
| City | string | Name of the city where the monitoring station is located |
| Station Name | string | Full name of the monitoring station |
| Date | datetime | Date of the CPCB report (YYYY-MM-DD format) |
| 16:00:00 | float | CPCB's reported daily AQI at 4 p.m. |
| Prominent Parameters | string | Pollutant labels from the source workbook. All values are null in this station snapshot. |

### Daily 4 p.m. city AQI data

Each row represents one city on one report date.

| Variable | Type | Description |
|----------|------|-------------|
| State | string | Name of the state or union territory where the city is located |
| City | string | Name of the city for which CPCB reports AQI |
| Date | datetime | Date of the CPCB report (YYYY-MM-DD format) |
| 16:00:00 | float | CPCB's reported daily AQI at 4 p.m. |
| Prominent Parameters | string | Pollutant labels as published in the source workbook, when supplied |
