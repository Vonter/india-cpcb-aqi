# india-cpcb-aqi

The source data is fetched from the [CPCB AQI Repository](https://airquality.cpcb.gov.in/ccr/#/caaqm-dashboard-all/caaqm-landing/aqi-repository)

## Data Dictionary

| Variable | Type | Description |
|----------|------|-------------|
| Station ID | string | Unique identifier for each monitoring station (e.g., site_1406) |
| State | string | Name of the state or union territory where the station is located |
| City | string | Name of the city where the monitoring station is located |
| Station Name | string | Full name of the monitoring station |
| Date | datetime | Date of the AQI measurements (YYYY-MM-DD format) |
| 00:00:00 | integer | AQI value measured at midnight (00:00 hours) |
| 01:00:00 | integer | AQI value measured at 1:00 AM |
| 02:00:00 | integer | AQI value measured at 2:00 AM |
| 03:00:00 | integer | AQI value measured at 3:00 AM |
| 04:00:00 | integer | AQI value measured at 4:00 AM |
| 05:00:00 | integer | AQI value measured at 5:00 AM |
| 06:00:00 | integer | AQI value measured at 6:00 AM |
| 07:00:00 | integer | AQI value measured at 7:00 AM |
| 08:00:00 | integer | AQI value measured at 8:00 AM |
| 09:00:00 | integer | AQI value measured at 9:00 AM |
| 10:00:00 | integer | AQI value measured at 10:00 AM |
| 11:00:00 | integer | AQI value measured at 11:00 AM |
| 12:00:00 | integer | AQI value measured at 12:00 PM (noon) |
| 13:00:00 | integer | AQI value measured at 1:00 PM |
| 14:00:00 | integer | AQI value measured at 2:00 PM |
| 15:00:00 | integer | AQI value measured at 3:00 PM |
| 16:00:00 | integer | AQI value measured at 4:00 PM |
| 17:00:00 | integer | AQI value measured at 5:00 PM |
| 18:00:00 | integer | AQI value measured at 6:00 PM |
| 19:00:00 | integer | AQI value measured at 7:00 PM |
| 20:00:00 | integer | AQI value measured at 8:00 PM |
| 21:00:00 | integer | AQI value measured at 9:00 PM |
| 22:00:00 | integer | AQI value measured at 10:00 PM |
| 23:00:00 | integer | AQI value measured at 11:00 PM |