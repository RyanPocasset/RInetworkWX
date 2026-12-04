"""Assemble the website in _site/ from the page (page/), the standalone shell (site/), the static layers
(static/) and the data files that build_data.py and build_monthly.py wrote. Produces three pages:

  index.html   Rhode Island Climate Data, the public page
  map.html     the station map and its panel only, for embedding in another site
  review.html  internal tables: DEM's station list checked against GHCN-Daily, and the update log
"""
import csv
import json
import os
import shutil
import sys

sys.path.insert(0, os.path.dirname(__file__))
from common import DATA_OUT, HISTORY, ROOT, SITE, STATIC, run_meta, write_json  # noqa: E402

PUBLIC = {
    "stations": "data/stations.json", "annual": "data/annual.json", "grid": "data/grid.json",
    "elev_hist": "data/elev_hist.json", "basemap": "data/basemap.json", "monthly_index": "data/monthly_index.json",
    "climdiv": "data/climdiv.json", "counties": "data/counties.json",
}
EMBED = {k: PUBLIC[k] for k in ("stations", "annual", "grid", "elev_hist", "basemap", "monthly_index")}
REVIEW = {
    "stations": "data/stations.json", "grid": "data/grid.json", "elev_hist": "data/elev_hist.json",
    "dem_list": "data/dem_list.json", "history": "data/history.json",
}
DESCRIPTION = ("Monthly temperature, precipitation, snowfall and degree days for Rhode Island, its counties and "
               "every station in NOAA's GHCN-Daily archive, with a map of the station network. Refreshed "
               "automatically from NOAA.")
PAGES = (
    # file, page source, datasets, body class, title, description, extra head
    ("index.html", "index.html", PUBLIC, "", "Rhode Island Climate Data | PPLT AGIKS", DESCRIPTION, ""),
    ("map.html", "index.html", EMBED, "embed-map", "Rhode Island weather stations | PPLT AGIKS", DESCRIPTION, ""),
    ("review.html", "review.html", REVIEW, "", "Station list review | PPLT AGIKS",
     "Internal review: DEM's station list checked against GHCN-Daily.", '<meta name="robots" content="noindex">\n'),
)
NUMERIC = {"ri_total", "ri_active", "ri_active_prcp", "ri_active_temp", "cocorahs_active", "temp_ge200",
           "pct_land_gt10_temp", "max_gap_km", "dem_land_in_ghcnd", "unlisted_n"}


def main():
    if not (DATA_OUT / "stations.json").exists():
        sys.exit("run build_data.py first (stations.json is missing)")
    if not (DATA_OUT / "monthly_index.json").exists():
        # a workflow from before the monthly viewers doesn't run build_monthly.py; do it here
        import build_monthly
        build_monthly.main()
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    repo_url = f"{os.environ.get('GITHUB_SERVER_URL', 'https://github.com')}/{repo}" if repo else ""
    code = f"<a href='{repo_url}'>{repo_url.replace('https://', '')}</a>" if repo_url else "the project repository"
    footer = (f"<footer class='site-footer'>Data: NOAA NCEI GHCN-Daily, U.S. Climate Divisional Dataset (nClimDiv) and "
              f"1991–2020 U.S. Climate Normals; USGS 3D Elevation Program; U.S. Census Bureau. Refreshed automatically "
              f"when NOAA publishes new data. Code and methods: {code}. Produced by PPLT AGIKS, Pocasset Pokanoket Land Trust "
              f"(Ryan Healey).</footer>")
    shell = (ROOT / "site" / "shell.html").read_text(encoding="utf-8")
    for name, src, datasets, body, title, desc, head in PAGES:
        page = (ROOT / "page" / src).read_text(encoding="utf-8")
        html = (shell.replace("{{DATASETS}}", json.dumps(datasets)).replace("{{BODY_CLASS}}", body)
                .replace("{{TITLE}}", title).replace("{{DESCRIPTION}}", desc).replace("{{HEAD_EXTRA}}", head)
                .replace("{{PAGE}}", page).replace("{{FOOTER}}", footer))
        (SITE / name).write_text(html, encoding="utf-8")

    for f in ("style.css", "core.js", "map.js", "charts.js", "tables.js", "climate.js"):
        shutil.copy(ROOT / "page" / f, SITE / f)
    for f in ("theme.css", "site.css", "dash-shim.js", "history.js"):
        shutil.copy(ROOT / "site" / f, SITE / f)
    shutil.copytree(ROOT / "site" / "vendor", SITE / "vendor", dirs_exist_ok=True)
    for f in ("basemap.json", "elev_hist.json", "relief.webp", "counties.json", "normals_1991_2020.json"):
        shutil.copy(STATIC / f, DATA_OUT / f)
    shutil.copy(STATIC / "climdiv_ri.json", DATA_OUT / "climdiv.json")

    rows = []
    if HISTORY.exists():
        with open(HISTORY, newline="", encoding="utf-8") as fh:
            for r in csv.DictReader(fh):
                rows.append({k: (float(v) if k in NUMERIC and "." in v else int(v) if k in NUMERIC else v) for k, v in r.items()})
        shutil.copy(HISTORY, DATA_OUT / "network_history.csv")
    write_json(DATA_OUT / "history.json", {"rows": rows, "meta": run_meta("build_site.py", [
        {"label": "Input", "value": "history/network_history.csv"}])})
    (SITE / ".nojekyll").write_text("")
    print(f"site built in {SITE}: {', '.join(p[0] for p in PAGES)} ({len(rows)} history rows)")


if __name__ == "__main__":
    main()
