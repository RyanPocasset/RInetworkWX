# Rhode Island Climate Data

A self-updating climate data page for Rhode Island: monthly temperature, precipitation, snowfall and
heating and cooling degree days for the state, its five counties and every station in NOAA's
**Global Historical Climatology Network – Daily (GHCN-Daily)**, with a map of the station network,
its coverage and each station's record back to 1893.

Produced by **PPLT AGIKS** (Pocasset Pokanoket Land Trust; Ryan Healey) for RIDEM's climatology
program, as the replacement for DEM's Weather Stations page.

| Page | What it is |
|---|---|
| `https://<your-account>.github.io/<this-repo>/` | **Rhode Island Climate Data**, the public page |
| `…/map.html` | The station map and its panel only, for embedding |
| `…/review.html` | Internal: DEM's station list checked against GHCN-Daily, active stations missing from it, and the network figures logged at each update. Not linked from the public page and marked `noindex`, but public like the rest of the site. |
| `…/?station=USC00374266#station-data` | Deep link: opens the page with a station selected |

## What's on the public page

- **Weather stations**: every Rhode Island station in GHCN-Daily by network, shaded by distance to the
  nearest active airport, COOP or USCRN station. Click one for its details, its latest month and a
  record of the days it reported.
- **Monthly station data**: one station at a time, computed from its daily GHCN-Daily record. Pick an
  element (average, maximum or minimum temperature, precipitation, snowfall, heating or cooling degree
  days) and a month or the year. Tiles, a chart across all years with a straight-line trend, and a
  year-by-month table colored by departure from the 1991–2020 normal. Download any station as CSV.
- **Statewide and county climate**: the same viewer for NOAA's nClimDiv (Rhode Island and each county,
  1895 to present, adjusted), with a county map of one month's departures and a summary of that month's
  values, departures and ranks.
- **Station coverage**: land closest to each active airport, COOP and USCRN station (including stations
  in CT, MA and NY within 30 km), and the elevation of the land against the stations.
- **The network over time**: each COOP, airport, USCRN and RAWS station's record, year by year.
- **All Rhode Island stations**: a sortable, searchable table.

The layout of the two monthly viewers follows the Rutgers NJ State Climate Office's
[monthly station data](https://climate.rutgers.edu/monthly-data) and
[monthly climate tables](https://climate.rutgers.edu/monthly-climate).

## How it refreshes

A GitHub Actions workflow ([`refresh.yml`](.github/workflows/refresh.yml)) runs on a schedule:

1. It reads NOAA's `ghcnd-version.txt` and the nClimDiv file listing. If neither has a new release, it
   stops there.
2. Otherwise it downloads the daily files for all ~250 Rhode Island stations and the active stations
   within 30 km in CT, MA and NY (about 70 MB), and the Rhode Island rows of the new nClimDiv release.
3. It rebuilds the data files, including each station's monthly summary, adds a row of network figures
   to the history log, commits the log and any new nClimDiv data, and publishes the site to GitHub Pages.

GHCN-Daily updates daily; nClimDiv updates early each month. The schedule is the `cron:` line in
`refresh.yml` (UTC). It checks twice a day by default, and runs that find nothing new cost about 30
seconds:

| Check | `cron:` |
|---|---|
| twice a day (default) | `"41 7,19 * * *"` |
| once a day | `"41 19 * * *"` |
| weekly, Mondays | `"41 19 * * 1"` |
| monthly, on the 1st | `"41 19 1 * *"` |

Pushing changes to the page, pipeline, DEM list or station notes also rebuilds and republishes. You
can start a run any time from **Actions → Refresh climate data → Run workflow**.

## Setting it up

1. Create an empty **public** repository on GitHub (Pages on a private repository needs a paid plan).
2. In the new repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Push this folder:
   ```bash
   git remote add origin https://github.com/<your-account>/<this-repo>.git
   git push -u origin main
   ```
4. The push starts the first run (**Actions** tab). When it finishes, the site is live.

If the run fails at **Commit the network-history row**, allow the workflow to write:
**Settings → Actions → General → Workflow permissions → Read and write permissions**.

Uploading files through GitHub's web page skips folders whose names start with a dot, so
`.github/workflows/` has to be created or edited with **Add file → Create new file** (or pushed with git).

GitHub pauses scheduled workflows in public repositories after 60 days without repository activity.
The history commits on each NOAA update normally keep it active. If it ever pauses, re-enable it from
the Actions tab.

## Putting it on DEM's site

Either link to the full page, or put the map in an iframe:

```html
<iframe src="https://<your-account>.github.io/<this-repo>/map.html"
        title="Rhode Island weather stations" width="100%" height="1000"
        style="border:0" loading="lazy"></iframe>
```

Both follow the reader's light or dark setting. The embedded map links to the full page for each
station's monthly data.

## Repository layout

| Path | What it is |
|---|---|
| `page/` | The pages: `index.html` (public), `review.html` (internal), styles and scripts. `climate.js` is the monthly viewers and county map. |
| `site/` | The standalone shell: `shell.html`, design tokens (`theme.css`), `dash-shim.js` (the small runtime the page scripts run on), the update-log chart and a vendored copy of d3 v7. |
| `pipeline/check_version.py` | Asks NOAA for the current GHCN-Daily and nClimDiv releases and decides whether to rebuild. |
| `pipeline/fetch.py` | Downloads station metadata and daily files into `.cache/`. |
| `pipeline/build_climdiv.py` | Downloads a new nClimDiv release and keeps Rhode Island's rows in `static/climdiv_ri.json`. |
| `pipeline/build_data.py` | Station list, coverage, annual record and DEM-list check: writes `_site/data/`. |
| `pipeline/build_monthly.py` | Monthly summaries for every station: `_site/data/monthly/<GHCN ID>.json` and `monthly_index.json`. |
| `pipeline/build_site.py` | Assembles `_site/` (`index.html`, `map.html`, `review.html`, data, scripts). |
| `pipeline/build_static.py` | Rebuilds the layers that don't change with the weather, including counties (`build_counties.py`) and NOAA's 1991–2020 station normals (`build_normals.py`). |
| `static/` | Boundaries, shaded relief, elevation, the ~1 km coverage grid, counties, station normals and the nClimDiv extract. |
| `dem_stations.json` | The stations on DEM's Weather Stations page, matched to GHCN-Daily or NOAA CO-OPS IDs (used on the review page). |
| `station_names.json` | Display names: NCEI's current names where GHCN-Daily's station list lags (it still calls T.F. Green "Providence"). |
| `station_notes.json` | Short public notes shown in a station's panel and viewer: moves, outages, record gaps. **Edit freely.** |
| `history/network_history.csv` | One row of network figures per GHCN-Daily release (written by the workflow). |

### Static layers

`static/` comes from U.S. Census 2023 cartographic boundaries (1:500k), the USGS 3D Elevation Program
and NOAA's 1991–2020 normals. It rarely needs rebuilding. When it does, run **Actions → Rebuild static
layers**, which commits any changes and republishes the site.

### Running it locally

```bash
pip install -r requirements.txt
python pipeline/fetch.py
python pipeline/build_climdiv.py
python pipeline/build_data.py
python pipeline/build_monthly.py
python pipeline/build_site.py
python -m http.server 8000 --directory _site   # then open http://localhost:8000
```

`build_data.py` adds a history row whenever it sees a GHCN-Daily release that isn't logged yet, so
commit `history/network_history.csv` afterward or reset it.

## Definitions

- **Monthly station values**: computed from each station's daily values (those that passed GHCN-Daily's
  quality checks). Maximum and minimum temperature are means of the days with that value; average
  temperature and degree days (base 65 °F) use the days with both. Precipitation and snowfall are
  totals, with multi-day totals counted in the month they end. A month needs at least 26 days (no more
  than 5 missing); letters a–e mark 1–5 missing days. Checked against NOAA's Global Summary of the Month,
  which these match to rounding (it allows more missing days for temperature).
- **Annual values**: calendar-year means (temperature) or totals, only when all 12 months have values.
  Snowfall's annual figure is the calendar year, not the July–June season.
- **Normals**: NOAA's 1991–2020 Climate Normals for the 23 Rhode Island stations that have them; for
  nClimDiv, the 1991–2020 average of the same series. Table colors are departures from the normal (or the
  record's average where there's none) in standard deviations.
- **nClimDiv**: NOAA's area averages over the state and each county from the 5 km nClimGrid, adjusted for
  station moves and instrument changes; statewide degree days are population-weighted. No snowfall.
- **Active**: any precipitation or temperature value in the 60 days ending on the data date.
- **Station coverage**: active airport, COOP and USCRN stations, counting those in CT, MA and NY within
  30 km. CoCoRaHS and RAWS stations are on the map but don't count. Distance is straight-line over a ~1 km
  grid and ignores elevation, the coast and land cover.
- Station records are raw observations, not adjusted for station moves or instrument changes; nClimDiv is
  the better guide to statewide trends.

## Data sources

- NOAA NCEI, GHCN-Daily: <https://www.ncei.noaa.gov/products/land-based-station/global-historical-climatology-network-daily>
- NOAA NCEI, U.S. Climate Divisional Dataset (nClimDiv): <https://www.ncei.noaa.gov/access/monitoring/climate-divisions/>
- NOAA NCEI, U.S. Climate Normals 1991–2020: <https://www.ncei.noaa.gov/products/land-based-station/us-climate-normals>
- RIDEM Weather Stations page: <https://dem.ri.gov/environmental-protection-bureau/air-resources/climatology/weather-stations>
- NOAA CO-OPS station metadata: <https://api.tidesandcurrents.noaa.gov/mdapi/prod/>
- USGS 3D Elevation Program; U.S. Census Bureau cartographic boundary files

NOAA, USGS and Census data are U.S. government works in the public domain. d3 is © Mike Bostock,
ISC license.

## License

© 2026 Pocasset Pokanoket Land Trust. All rights reserved. You're welcome to use the site, link to it and embed it unchanged with its credit; the code, text and data aren't licensed for reuse without permission. Third-party data and libraries keep their own terms. See [`LICENSE`](LICENSE).
