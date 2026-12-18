# india-cpcb-aqi

Dataset of air quality in India, including 15-minute, hourly, 8-hour and 24-hour station measurements and hourly and daily 4 p.m. AQI reports for stations and cities, from 2009 onwards. Sourced from [Central Pollution Control Board (CPCB) Data Repository](https://airquality.cpcb.gov.in/ccr/repository/data) and [CPCB AQI Repository](https://airquality.cpcb.gov.in/ccr/repository/aqi).

Visualize and filter the data [here](https://india-cpcb-aqi.pages.dev/)

View a raw sample of the 15-minute interval, station-level air quality measurements dataset [here](https://hyparam.github.io/demos/hyparquet/?key=https%3A%2F%2Fraw.githubusercontent.com%2FVonter%2Findia-cpcb-aqi%2Fmain%2Fdata%2Flatest-air-quality.parquet).

View a raw sample of the hourly, station-level AQI measurements dataset [here](https://hyparam.github.io/demos/hyparquet/?key=https%3A%2F%2Fraw.githubusercontent.com%2FVonter%2Findia-cpcb-aqi%2Fmain%2Fdata%2Fcpcb-aqi.parquet).

*Note: The CPCB portal was revamped in 2026. The data reported on the portal changed as part of the revamp. To view the last snapshot of the dataset fetched from the old portal, view the repository state at the [a58f47](https://github.com/Vonter/india-cpcb-aqi/tree/a58f47848e678c7cea58a69758343d08d0b49915) commit.*

## Data

Download the dataset files from the [latest GitHub release](https://github.com/Vonter/india-cpcb-aqi/releases/latest).

See [DATA.md](DATA.md) for the dataset download details, data dictionary and further information.

## Visualizations

The source code for the [data explorer and dataset visualization tool](https://india-cpcb-aqi.pages.dev/) is in the [viz/](viz/) directory.

## Scripts

- [fetch.py](fetch.py): Download station measurements and station and city AQI workbooks.
- [parse.py](parse.py): Export Parquet and compressed CSV datasets.
- [common.py](common.py): Shared metadata, configuration and cache helpers.

## License

This india-cpcb-aqi dataset is made available under the Open Database License: http://opendatacommons.org/licenses/odbl/1.0/. 
Some individual contents of the database are under copyright by CPCB.

You are free:

* **To share**: To copy, distribute and use the database.
* **To create**: To produce works from the database.
* **To adapt**: To modify, transform and build upon the database.

As long as you:

* **Attribute**: You must attribute any public use of the database, or works produced from the database, in the manner specified in the ODbL. For any use or redistribution of the database, or works produced from it, you must make clear to others the license of the database and keep intact any notices on the original database.
* **Share-Alike**: If you publicly use any adapted version of this database, or works produced from an adapted database, you must also offer that adapted database under the ODbL.
* **Keep open**: If you redistribute the database, or an adapted version of it, then you may use technological measures that restrict the work (such as DRM) as long as you also redistribute a version without such measures.

## Generating

Install Python 3.11+ and the dependencies in `requirements.txt` (or run with `uv run`).

```sh
# Fetch the data files
python fetch.py --data-type all

# Parse the data files
python parse.py --data-type all
```

## Credits

- [CPCB](https://airquality.cpcb.gov.in/ccr/repository/aqi)

## AI Declaration

Components of this repository, including code and documentation, were written with assistance from AI.
