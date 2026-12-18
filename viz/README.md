# India Air Quality

A responsive SvelteKit explorer for the CPCB data in this repository. Preserves the original vehicle dashboard’s dark terminal layout, searchable filters, a chart-first canvas with an always-visible, scrollable data table, and self-hosted Public Sans / IBM Plex Mono typography. The theme uses mineral green with six distinct AQI category colours.

## Run

Python 3.11+ and `polars` are required for data preparation. From the repository root, run `uv sync --locked` or install `requirements.txt` with pip. The launcher prefers `../.venv/bin/python` and falls back to `python3`. Override with `PYTHON` if needed.

From `viz/`, install the frontend dependencies and start the explorer.

```sh
pnpm install
pnpm dev
```

`predev` and `prebuild` prepare the data automatically, skipping unchanged sources.

```sh
pnpm data:prepare
pnpm check
pnpm build
pnpm test:data
```

## Explore

- **State → City → Station:** click a ranking bar or table location to drill down. Searchable multi-select location filters support comparisons across regions. City keys include the state to distinguish namesakes.
- **Period:** choose inclusive start/end dates or the latest day, week, month or year. The default is the most recent calendar year ending at the selected measurement’s latest available date, clamped to shorter source coverage. Changing measurement resets to its latest year. Leap days are preserved. Resolution supports Auto, Hour, Day and Month. Auto uses hourly points for up to seven days, daily points for up to two years and monthly points for longer ranges. Explicit hourly detail is limited to 31 days. Opening Hour from a longer range selects its final seven days. Latest day and 7 days presets open hourly detail; longer presets retain the selected resolution. Previous/next controls move by the selected period. Daily trend points open that day’s hours.
- **Measurement:** AQI, PM2.5, PM10, NO₂, SO₂, CO, ozone and NH₃. Units stay attached to each measurement. Choose a reading-weighted mean or the highest hourly measurement.
- **Trends:** State, City and Station show only the national reading-weighted mean for the selected measurement, dates and resolution. Geographic selections do not alter this baseline, and Maximum mode does not turn it into a maximum. Inline labels and tooltips identify the national mean. AQI uses a fixed 0–500 scale; pollutant lines use their concentration reference ranges. Missing observations remain gaps.
- **Compare:** opening the tab or a bare `/compare` link selects Mumbai, Delhi, Kolkata, Chennai, Bengaluru, Hyderabad, Ahmedabad, Pune, Surat and Jaipur. This preset uses the top ten urban agglomerations/cities in [Census 2011 (official MoHUA report, Table 20)](https://www.mohua.gov.in/upload/uploadfiles/files/6Annual_Reprot_English_2011-12.pdf#page=83), mapped to CPCB city names; it does not combine surrounding metropolitan stations into each city. Existing comparison permalinks with a mode or location selection keep their selections. Opening the tab preserves the measurement and period, and replaces previous location filters with the ten cities. Compare shows a shared-scale ranking and station category distribution side by side on desktop, followed by a full-width national-mean “[measurement] over time” chart as its third chart. This baseline ignores geographic selections, using the same dates, measurement and resolution. The fourth chart shows each location’s unconnected daily/monthly/hourly points, ordered highest to lowest, followed by the final table. One shared resolution control updates both time charts; automatic resolution displays its resolved Hour/Day/Month value. The top panels have equal heights and fixed-height search bars. Rankings and the table show aggregate values; station distributions and location trends omit duplicate value columns. Each section supports location search, with complete scrollable lists. AQI and pollutant station distributions share the same stacked category design, using the selected statistic and measurement’s own cutoffs. All source values retain their units.
- **Distribution:** State counts each reporting state or union territory once, City counts each reporting city once, and Station counts each reporting station once. Each location’s category uses the reading-weighted mean for the selected measurement and period, or the hourly peak in Maximum mode. Bars show region counts and tooltips show the matching percentage. Compare’s category shares remain station-based within each location. The table shows hourly reading shares for all six categories. Pollutant distributions use each measurement’s CPCB concentration reference categories.

- **Temporal patterns:** a searchable, scrollable heatmap containing every matching location. Each cell is the selected mean or hourly maximum for a location and period. Longer ranges automatically use months; means remain weighted by reading count. Missing cells have a separate colour. AQI uses CPCB category colours; the seven pollutant measurements use six CPCB concentration reference categories, from Good through Severe, with the same green/yellow/orange/red/purple palette as AQI. Thresholds are fixed across dates, locations and searches. Severe is open ended; only its plotting extent grows to cover outliers. The pollutant heatmap legend lists category cutoffs and units. The footer links to the CPCB reference. Unknown measurements or mismatched units retain numeric data ranges without health labels. The same ranges color the summary, ranking, table, time-series lines/points, distribution and heatmap. Trend lines change color exactly at range crossings. Compare points and values use the same ranges, with box plots colored by their station median. Concentration colors are reference comparisons, not calculated AQI sub-indices or exposure classifications. CPCB uses 24-hour means for PM2.5/PM10/NO₂/SO₂/NH₃ and 8-hour means for CO/ozone; ozone’s highest bands use 1-hour values. Period/geographic means and hourly maxima do not establish compliance or safety.
- **Table:** always visible below the charts. All measurement tables, including City, Station and Compare, use the same layout and split valid hourly readings into all six configured categories (Good, Satisfactory, Moderate, Poor, Very Poor and Severe); pollutant columns use that measurement’s CPCB concentration cutoffs, with sortable percentages in category colours; its CSV export includes each category percentage. Search and sort by name, value or any AQI category percentage. State, City and Station use the same four chart sections, search controls, typography, category colours and scrolling behavior. Compare keeps its point chart and distribution comparison, followed by the same table design. Every matching row is available by scrolling; CSV exports every matching row with full numeric precision.
- **Discovery:** each location section has its own search. Searches match station IDs/names, cities and states. An exact state search shows its stations or cities; an exact city search shows its stations. Multi-select filters show the selected name or a compact selection count in the input. Open the dropdown to review or toggle selections; selected options appear first. The input’s hover title lists all selections. Option lists have no fixed truncation. Section searches are saved in the URL.
- **Tooltips:** chart values appear on hover, keyboard focus or tap. Escape dismisses tooltips. Hover highlights use short transitions and respect reduced-motion preferences.
- **Share:** copy a permalink containing the view, filters, dates, statistic, search and sort. Browser history restores selections. Reset clears the selection.

## Data and methodology

The pipeline reads `cpcb-aqi.parquet` for reported hourly station AQI and `cpcb-hourly-air-quality.parquet` for hourly pollutant concentrations. Place both files in the repository's `data/` directory before preparing the explorer. The explorer builds its city AQI views from station readings. The separate CPCB city AQI reports, other intervals and published download links are listed in [DATA.md](../DATA.md).

Pollutant timestamps are converted from UTC to Asia/Kolkata before daily grouping. AQI dates and hourly labels retain their source calendar days. Source coverage is displayed per measurement. The app is a historical snapshot, not a live feed.

Daily station summaries retain **sum, count and maximum**. Wider means divide total sum by valid reading count, rather than averaging daily or station averages. AQI summaries additionally retain six hourly category counts. Missing, non-finite and negative values are excluded, as are AQI values outside 0–500. Valid zeroes are retained. Missing measurements are never converted to zero. No daily completeness threshold is applied; station coverage varies and comparisons are not population weighted.

AQI category boundaries follow [CPCB’s National Air Quality Index](https://airquality.cpcb.gov.in/ccr_docs/About_AQI.pdf). Aggregate station AQI is descriptive and is not an official city or national AQI. Pollutant concentrations are not converted to AQI or classified using AQI thresholds. The maximum statistic is an hourly peak, not a maximum daily mean.

## Architecture and deployment

`scripts/prepare-data.py` builds Zstandard-compressed Parquet tiles and an atomic `manifest.json` under ignored `static/data/`. The two source fingerprints skip unchanged builds. Tiles have content-addressed filenames, so unchanged partitions are reused, and only changed content needs uploading. A filesystem lock serializes preparation. Each file is written through a temporary file before the manifest is published; obsolete generated Parquet files (including unused vehicle-dashboard tiles) are removed after publication. Source datasets are untouched.

The current dataset produces **1,836 tiles, approximately 570 MB**: 133 daily station-summary tiles (71.2 MB, including exact concentration-category counts), 1,570 measurement/month hourly tiles (486.2 MB), and 133 measurement/year national hourly-summary tiles (12.8 MB). Individual hourly tiles are at most 1.19 MB. Hourly tiles contain only station ID, UTC epoch seconds and the unrounded Float64 value. AQI source calendar hours are interpreted as IST; pollutant source UTC timestamps retain their actual minute after conversion (:30 in IST). Duplicate valid station/timestamp pairs fail preparation.

A module Web Worker chooses daily summaries for ordinary daily/monthly queries. Hourly resolution or time filters use only overlapping measurement/month tiles. Compact national summaries preserve the national baseline without decoding other stations’ raw observations. The worker downloads whole bounded tiles, so HTTP Range support is unnecessary; Parquet station/time filters prune decoding using row-group statistics. Compressed tile caching is limited to 32 MiB. Up to three compact query results are cached, excluding results with 100,000 or more location/period entries. Downloads are aborted and CPU processing yields between row groups when filters change.

Detailed hourly series are bounded to the ten highest locations, up to ten explicitly selected locations and eligible best/worst locations. Rankings, totals, hourly patterns and exports include all matching observations. Narrow the location selection to inspect additional series. Hourly eligibility uses readings in at least 80% of matching hours; explicitly selected locations remain visible even when coverage is sparse. Daily eligibility retains the existing 80%-of-days rule.

Build tools can copy data into both `.svelte-kit/` and `build/`; allow roughly 1.2 GB additional free space beyond source files and prepared tiles on filesystems without shared-copy support.

`pnpm build` creates a static SPA in `build/`, including the generated data. Serve `/data/*` as real files and use `index.html` as the SPA fallback for paths such as `/station` and `/compare`. Cloudflare Pages handles this fallback automatically. Other hosts need an equivalent rule. Cache settings are supplied in `static/_headers`. Content-addressed tiles use immutable caching; the manifest revalidates when updated.

## Hourly exploration

Use Hour or a short Auto range for detailed timelines, a date × hour heatmap and an hour-of-day profile across the selected locations. Missing and filtered hours remain empty. Select a date or a daily timeline point to inspect its hours. Tooltips show the reading time in IST, valid reading count and number of reporting stations. Shared axes preserve location comparisons; all hourly chart windows are limited to 31 days.

The From/Until hour controls select recurring local-hour buckets, independent of chart resolution. Until is exclusive; 22:00–06:00 selects hours 22, 23 and 00–05 on each selected calendar date. Equal hours select the whole day. Weekdays/weekends use the IST calendar. These filters affect every aggregate, category share, ranking, national baseline and export, including when charts display days or months. Reset to 00:00–24:00 and All days to return to daily-summary queries. Longer filtered ranges are processed month by month; the hour-of-day profile remains available, while the date × hour calendar is limited to 31 days.

Summary CSV exports the displayed location aggregates. Hourly CSV separately exports all matching station observations with station metadata, measurement, unit, full numeric precision, IST timestamp and UTC timestamp. Raw exports require a range of at most 31 days and run in a separate cancellable worker. CSV and filter selections are independent of browser timezone; URL history and share links preserve time filters.

## Validation

`pnpm test:data` runs the **built production worker** in a Node worker with file-backed Range responses and checks it against independently computed raw hourly-source results. It covers AQI and pollutant means/maxima, national/state selections, an IST date conversion, cross-year/month ranges, category totals, trends, comparison series, cache reuse and empty periods. Build first.

`pnpm test:hourly` checks the production worker against independent original-source expectations for all eight measurements: hourly and time-filtered daily/monthly means and maxima, overnight windows, weekends, year/month boundaries, source minutes, national baselines, category counts, profiles, missing data, cache reuse, cancellation, and raw CSV. `pnpm test:hourly:browser` checks hourly controls, charts, exports, history, timezone independence, mobile overflow and the range guard against the production preview at port 4173 (`VIZ_URL` overrides it).

For browser checks, start `pnpm dev` or `pnpm preview`, then:

```sh
pnpm exec playwright install chromium
pnpm test:e2e
# Or use installed Chrome:
PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e
```

`VIZ_URL` overrides the default `http://127.0.0.1:5173`. Browser checks cover source totals, location drill-down, table search/sorting, comparison, CSV, dates, history and mobile overflow. `PLAYWRIGHT_CHANNEL=chrome pnpm test:discovery` additionally checks one-year defaults, full lists, state/city metadata searches, station distribution totals, compact selection summaries, wrapped state-name alignment and tooltip interactions.

## Visual references

The latest [discovery-view screenshots](screenshots/2026-12-12-discovery/after/index.json) capture the one-year default, complete scrollable lists and larger text. Earlier before and after screenshots of all five views, a pollutant selection and mobile layouts are saved under [`screenshots/2026-12-12/`](screenshots/README.md), with page URLs, viewport dimensions, capture timestamps and the source commit in each `index.json`. These are full-page Chrome captures, taken before editing the site and after the chart-focused redesign.

With the dev server running, capture another set using:

```sh
SCREENSHOT_RUN=reference-name node scripts/capture-screenshots.mjs before
SCREENSHOT_RUN=reference-name node scripts/capture-screenshots.mjs after
```

`PLAYWRIGHT_CHANNEL` defaults to `chrome` for screenshots; `VIZ_URL` selects the server. Existing `before` captures are protected from overwriting. On-page explanatory prose is kept in this README so charts remain the focus.

Source: [CPCB](https://airquality.cpcb.gov.in/ccr/repository/aqi). Database licensed under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/); see `../LICENSE` and `../DATA.md`.
