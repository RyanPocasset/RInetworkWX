# Rhode Island Climate Data

A self-updating climate data page for Rhode Island: monthly temperature, precipitation, snowfall and
heating and cooling degree days for the state, its five counties and every station in NOAA's
**Global Historical Climatology Network – Daily (GHCN-Daily)**, with a map of the station network,
its coverage and each station's record back to 1893.

Produced by **PPLT AGIKS** (Pocasset Pokanoket Land Trust; Ryan Healey) for RIDEM's climatology
program, as the replacement for DEM's Weather Stations page.

| Page | What it is |
|---|---|
| `https://<your-account>.github.io/<this-repo>/` | **Rhode Island Climate Data**, the public page with every section |
| `…/station-data.html`, `…/station-map.html`, `…/current-coverage.html`, `…/historical-coverage.html`, `…/state-county-maps.html`, `…/data-files.html`, `…/definitions.html` | One section each, for an iframe with a fixed height on DEM's pages (see [Putting it on DEM's site](#putting-it-on-dems-site)) |
| `…/weather-stations.html`, `…/climate-maps.html` | The same sections on two pages, for a site that can run the height script below |
| `…/map.html` | The station map and its panel only |
| `…/review.html` | Internal: DEM's station list checked against GHCN-Daily, active stations missing from it, the table of all Rhode Island stations, and the network figures logged at each update. Not linked from the public page and marked `noindex`, but public like the rest of the site. |
| `…/?station=USC00374266#station-data` | Deep link: opens the page with a station selected |

## What's on the public page

In this order (the two embed pages carry the same sections):

- **Monthly Station Data**: one active station at a time, computed from its daily GHCN-Daily record.
  Pick an element (average, maximum or minimum temperature, precipitation, snowfall, heating or cooling
  degree days) and a month or the year. Tiles, a chart across all years with a straight-line trend, and
  a year-by-month table colored by departure from the 1991–2020 normal. Download any station as CSV.
- **Station Map**: every active Rhode Island station in GHCN-Daily by network, shaded by distance to the
  nearest active airport, COOP or USCRN station, with terrain shown for Rhode Island only. Click one for
  its details, its latest month and a record of the days it reported. Discontinued stations are left
  off; a station that is only out of service stays on, hollow (see `station_status.json`).
- **Current Station Coverage**: land closest to each active airport, COOP and USCRN station, in square
  miles (stations across the state line count), and the elevation of the land against the stations.
- **Historical Station Coverage**: each COOP, airport, USCRN and RAWS station's record, year by year;
  stations still reporting are in bold.
- **Monthly State and County Maps**: NOAA's nClimDiv for Rhode Island and each county, 1895 to present,
  with a county map of one month's departures, a summary of that month's values, departures and ranks,
  and the same chart and table as the station data.
- **Data Files** and **Definitions, Methods, and Caveats**.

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

DEM's pages don't run scripts, so each section is its own page in its own fixed-height iframe, and DEM's
own text can sit between them:

```html
<!-- Weather Stations page -->
<iframe src="https://<your-account>.github.io/<this-repo>/station-data.html" title="Monthly Station Data" width="100%" height="1300"></iframe>
<iframe src="https://<your-account>.github.io/<this-repo>/station-map.html" title="Station Map" width="100%" height="800"></iframe>
<iframe src="https://<your-account>.github.io/<this-repo>/current-coverage.html" title="Current Station Coverage" width="100%" height="1140"></iframe>
<iframe src="https://<your-account>.github.io/<this-repo>/historical-coverage.html" title="Historical Station Coverage" width="100%" height="760"></iframe>
<iframe src="https://<your-account>.github.io/<this-repo>/data-files.html" title="Data Files" width="100%" height="230"></iframe>
<iframe src="https://<your-account>.github.io/<this-repo>/definitions.html" title="Definitions, Methods, and Caveats" width="100%" height="600"></iframe>

<!-- Climate Maps page -->
<iframe src="https://<your-account>.github.io/<this-repo>/state-county-maps.html" title="Monthly State and County Maps" width="100%" height="1850"></iframe>
```

- **Heights.** The numbers fit frames 660–860 px wide (DEM's main column sits beside its section menu)
  with nothing cut off. From 640 px wide each section fills whatever height its frame has: the map, the station
  table, the record chart or the definitions take the space the title, caption and controls leave, and anything
  that still doesn't fit scrolls inside the frame. A taller frame gives a bigger map or more table rows. Below
  640 px (phones) the section flows normally and scrolls inside its frame.
- **Linked frames.** Frames from this site on the same page find each other and keep the selected station in
  step, as on the full page: a station picked on the map shows in Monthly Station Data. The panel's Monthly
  Station Data button and clicks on stations in the coverage charts scroll the page to the right frame
  (Chrome, Edge and Firefox); Safari won't let a frame scroll the page around it, so there the frame shows a
  short note pointing up or down instead. A section without its partner on the page opens the full page in a
  new tab. No `loading="lazy"`: a lazy frame that hasn't loaded can't answer.
- **Credit.** Each frame ends with a one-line credit and a link to the full page.

`weather-stations.html` and `climate-maps.html` hold the same sections on two pages and report their height,
for a site that can run a script, so one iframe per page can grow to fit:

```html
<iframe src="https://<your-account>.github.io/<this-repo>/weather-stations.html"
        title="Rhode Island weather stations" style="width:100%;height:4200px;border:0"></iframe>
<script>
window.addEventListener('message', function (e) {
  if (e.origin !== 'https://<your-account>.github.io' || !e.data || e.data.type !== 'rinetworkwx-height') return;
  var f = document.querySelector('iframe[src*="/' + e.data.page + '.html"]');
  if (f) f.style.height = e.data.height + 'px';
});
</script>
```

Every page follows the reader's light or dark setting.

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
| `pipeline/build_site.py` | Assembles `_site/`: `index.html`, the one-section embed pages, `weather-stations.html`, `climate-maps.html`, `map.html`, `review.html`, data and scripts. |
| `pipeline/build_static.py` | Rebuilds the layers that don't change with the weather, including counties (`build_counties.py`) and NOAA's 1991–2020 station normals (`build_normals.py`). |
| `static/` | Boundaries, shaded relief, elevation, the ~1 km coverage grid, counties, station normals and the nClimDiv extract. |
| `dem_stations.json` | The stations on DEM's Weather Stations page, matched to GHCN-Daily or NOAA CO-OPS IDs (used on the review page). |
| `station_names.json` | Display names: NCEI's current names where GHCN-Daily's station list lags (it still calls T.F. Green "Providence"). |
| `station_status.json` | Stations that have stopped reporting but are expected back (now Newport State Airport). They stay on the map and in the Monthly Station Data list, marked out of service. Remove an ID once it reports again or is retired. |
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
- **Active**: any precipitation or temperature value in the 60 days ending on the data date. Stations
  listed in `station_status.json` stay on the map and in the lists as out of service.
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
