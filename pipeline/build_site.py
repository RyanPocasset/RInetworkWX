"""Assemble the website in _site/: the dashboard page (page/), the standalone shell (site/), the static
layers (static/) and the data files build_data.py wrote. Produces index.html and map.html (map only, for embedding).
"""
import csv
import json
import os
import re
import shutil
import sys

sys.path.insert(0, os.path.dirname(__file__))
from common import DATA_OUT, HISTORY, ROOT, SITE, STATIC, run_meta, write_json  # noqa: E402

DATASETS = {
    "stations": "data/stations.json", "annual": "data/annual.json", "grid": "data/grid.json",
    "elev_hist": "data/elev_hist.json", "dem_list": "data/dem_list.json", "basemap": "data/basemap.json",
    "history": "data/history.json",
}
NUMERIC = {"ri_total", "ri_active", "ri_active_prcp", "ri_active_temp", "cocorahs_active", "temp_ge200",
           "pct_land_gt10_temp", "max_gap_km", "dem_land_in_ghcnd", "unlisted_n"}

EXTRA = """  <section class='ri-sec' id='history-log'>
    <h2 class='ri-h2'>Network health, update by update</h2>
    <p class='ri-sub'>Each time NOAA publishes new GHCN-Daily data, the automatic refresh logs these figures, so the lines grow one point per update.</p>
    <div class='ri-chart' id='history-chart' data-draw='history' data-source='history'></div>
  </section>

  <section class='ri-sec' id='downloads'>
    <h2 class='ri-h2'>Data files</h2>
    <p class='ri-sub'>Rebuilt with every GHCN-Daily update.</p>
    <ul class='site-downloads'>
      <li><a href='data/stations.csv'>stations.csv</a>: every Rhode Island station, plus active stations near the state line, with record and reporting statistics</li>
      <li><a href='data/dem_list.csv'>dem_list.csv</a>: DEM’s official list matched to GHCN-Daily and NOAA CO-OPS, with notes</li>
      <li><a href='data/annual.csv'>annual.csv</a>: days with data and annual values for each Rhode Island station and year</li>
      <li><a href='data/network_history.csv'>network_history.csv</a>: the headline figures at each logged update</li>
    </ul>
  </section>

"""


def main():
    if not (DATA_OUT / "stations.json").exists():
        sys.exit("run build_data.py first")
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    repo_url = f"{os.environ.get('GITHUB_SERVER_URL', 'https://github.com')}/{repo}" if repo else ""

    page = (ROOT / "page" / "index.html").read_text(encoding="utf-8")
    page = re.sub(r"<meta name='dash-one-writer'>\s*", "", page)
    page = re.sub(r"<link rel='stylesheet' href='style.css'>\s*", "", page)
    old = "Every number on this page links to its source and code under Sources."
    new = "The code behind every number is in the project repository, and the data files are linked above."
    if old not in page or "<details class='ri-notes'" not in page:
        sys.exit("page/index.html changed: update build_site.py's text hooks")
    page = page.replace(old, new).replace("  <details class='ri-notes'", EXTRA + "  <details class='ri-notes'", 1)

    code = f"<a href='{repo_url}'>{repo_url.replace('https://', '')}</a>" if repo_url else "the project repository"
    footer = (f"<footer class='site-footer'>Data: NOAA NCEI GHCN-Daily, NOAA CO-OPS, USGS 3D Elevation Program, "
              f"U.S. Census Bureau. Refreshed automatically when NOAA publishes new GHCN-Daily data. Code and methods: {code}. "
              f"Prepared by Ryan Healey, Pocasset Pokanoket Land Trust.</footer>")
    shell = (ROOT / "site" / "shell.html").read_text(encoding="utf-8")
    for name, body in (("index.html", ""), ("map.html", "embed-map")):
        html = (shell.replace("{{DATASETS}}", json.dumps(DATASETS)).replace("{{BODY_CLASS}}", body)
                .replace("{{PAGE}}", page).replace("{{FOOTER}}", footer))
        (SITE / name).write_text(html, encoding="utf-8")

    for f in ("style.css", "core.js", "map.js", "charts.js", "tables.js"):
        shutil.copy(ROOT / "page" / f, SITE / f)
    for f in ("theme.css", "site.css", "dash-shim.js", "history.js"):
        shutil.copy(ROOT / "site" / f, SITE / f)
    shutil.copytree(ROOT / "site" / "vendor", SITE / "vendor", dirs_exist_ok=True)
    for f in ("basemap.json", "elev_hist.json", "relief.webp"):
        shutil.copy(STATIC / f, DATA_OUT / f)

    rows = []
    if HISTORY.exists():
        with open(HISTORY, newline="", encoding="utf-8") as fh:
            for r in csv.DictReader(fh):
                rows.append({k: (float(v) if k in NUMERIC and "." in v else int(v) if k in NUMERIC else v) for k, v in r.items()})
        shutil.copy(HISTORY, DATA_OUT / "network_history.csv")
    write_json(DATA_OUT / "history.json", {"rows": rows, "meta": run_meta("build_site.py", [
        {"label": "Input", "value": "history/network_history.csv"}])})
    (SITE / ".nojekyll").write_text("")
    print(f"site built in {SITE} ({len(rows)} history rows)")


if __name__ == "__main__":
    main()
