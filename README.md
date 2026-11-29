# Rhode Island weather station network

A self-updating dashboard of every Rhode Island station in NOAA's **Global Historical Climatology
Network – Daily (GHCN-Daily)**: where the stations are, where temperature isn't measured, how
RIDEM's official station list compares with what actually reaches GHCN-Daily, and each station's
record back to 1893.

Built as a prototype for RIDEM's climatology program by Ryan Healey, Pocasset Pokanoket Land Trust.

- **Full dashboard:** `https://<your-account>.github.io/<this-repo>/`
- **Map only, for embedding:** `https://<your-account>.github.io/<this-repo>/map.html`

## How it refreshes

A GitHub Actions workflow ([`refresh.yml`](.github/workflows/refresh.yml)) runs on a schedule:

1. It reads NOAA's `ghcnd-version.txt`. If that release is already in
   [`history/network_history.csv`](history/network_history.csv), it stops there.
2. Otherwise it downloads the daily files for all ~250 Rhode Island stations and the active stations
   within 30 km in CT, MA and NY (about 70 MB, a minute or two).
3. It rebuilds the data files, adds one row of headline figures to the network history (committed
   to the repo, so the dashboard's history charts grow one point per NOAA update), and publishes
   the site to GitHub Pages.

The schedule is the `cron:` line in `refresh.yml` (UTC). It checks twice a day by default, and runs
that find nothing new cost about 30 seconds. To change how often it checks:

| Check | `cron:` |
|---|---|
| twice a day (default) | `"41 7,19 * * *"` |
| once a day | `"41 19 * * *"` |
| weekly, Mondays | `"41 19 * * 1"` |
| monthly, on the 1st | `"41 19 1 * *"` |

Pushing changes to the page, pipeline or DEM list also rebuilds and republishes. You can start a
run any time from **Actions → Refresh station data → Run workflow**.

## Setting it up

1. Create an empty **public** repository on GitHub (Pages on a private repository needs a paid plan).
2. In the new repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Push this folder:
   ```bash
   cd ri-station-network
   git remote add origin https://github.com/<your-account>/<this-repo>.git
   git push -u origin main
   ```
4. The push starts the first run (**Actions** tab). When it finishes, the site is live at the
   address above.

If the run fails at **Commit the network-history row**, allow the workflow to write:
**Settings → Actions → General → Workflow permissions → Read and write permissions**. If `main`
is protected, let `github-actions[bot]` push to it, or log history on another branch.

GitHub pauses scheduled workflows in public repositories after 60 days without repository
activity. The history commits on each NOAA update normally keep it active. If it ever pauses,
re-enable it from the Actions tab.

## Putting it on DEM's site

The map page is built to sit in an iframe:

```html
<iframe src="https://<your-account>.github.io/<this-repo>/map.html"
        title="Rhode Island weather stations" width="100%" height="1000"
        style="border:0" loading="lazy"></iframe>
```

It follows the reader's light or dark setting and links to the full dashboard.

## Repository layout

| Path | What it is |
|---|---|
| `page/` | The dashboard page: HTML, CSS and scripts. Same code as the Claude prototype. |
| `site/` | The standalone shell for GitHub Pages: `shell.html`, design tokens (`theme.css`), `dash-shim.js` (the small dashboard runtime the page expects), the history chart and a vendored copy of d3 v7. |
| `pipeline/check_version.py` | Asks NOAA for the current GHCN-Daily release and decides whether to rebuild. |
| `pipeline/fetch.py` | Downloads station metadata and daily files into `.cache/`. |
| `pipeline/build_data.py` | Computes everything the page shows and writes `_site/data/` (JSON plus CSV copies). |
| `pipeline/build_site.py` | Assembles `_site/` (`index.html`, `map.html`, data, scripts). |
| `pipeline/build_static.py` | Rebuilds the layers that don't change with the weather (see below). |
| `static/` | Town and state boundaries, shaded relief, RI land elevation, the ~1 km coverage grid, CO-OPS coordinates. |
| `dem_stations.json` | The stations on DEM's Weather Stations page, matched to GHCN-Daily or NOAA CO-OPS IDs. **Edit this when DEM's page changes.** |
| `history/network_history.csv` | One row of headline figures per GHCN-Daily release (written by the workflow). |

### Static layers

`static/` comes from U.S. Census 2023 cartographic boundaries (1:500k) and the USGS 3D Elevation
Program. It rarely needs rebuilding. When it does, run **Actions → Rebuild static layers**, which
commits any changes and republishes the site.

### Running it locally

```bash
pip install -r requirements.txt
python pipeline/fetch.py
python pipeline/build_data.py
python pipeline/build_site.py
python -m http.server 8000 --directory _site   # then open http://localhost:8000
```

`build_data.py` adds a history row whenever it sees a GHCN-Daily release that isn't logged yet, so
commit `history/network_history.csv` afterward or reset it.

## Definitions

- **Active**: any precipitation or temperature value in the 60 days ending on the data date (the
  latest day most Rhode Island stations have reported). COOP stations that send data monthly can
  trail by several weeks.
- **Days with data, last 365**: share of the last 365 days with a precipitation value (counting
  days inside multi-day totals) or with both a daily maximum and minimum temperature.
- **Precipitation, last 30 days**: shown only where at least 28 of the 30 days are covered.
- **Distance shading and land closest to each station**: a ~1 km grid over Rhode Island land, with
  the straight-line distance from each cell to the nearest active station, counting stations in
  CT, MA and NY within 30 km of the state. Distance ignores elevation, the coast and land cover,
  which often matter more for temperature.
- **Annual values**: totals and means only for calendar years with at least 95% of days reported.
  They are raw station data, not adjusted for station moves or instrument changes. Use NOAA's
  adjusted products (nClimGrid, nClimDiv, USHCN) for trends.
- Values that failed a GHCN-Daily quality check are left out throughout.

## Data sources

- NOAA NCEI, GHCN-Daily: <https://www.ncei.noaa.gov/products/land-based-station/global-historical-climatology-network-daily>
- RIDEM Weather Stations page: <https://dem.ri.gov/environmental-protection-bureau/air-resources/climatology/weather-stations>
- NOAA CO-OPS station metadata: <https://api.tidesandcurrents.noaa.gov/mdapi/prod/>
- USGS 3D Elevation Program; U.S. Census Bureau cartographic boundary files

NOAA, USGS and Census data are U.S. government works in the public domain. d3 is © Mike Bostock,
ISC license. Add a license file for this repository's own code before inviting others to reuse it.
