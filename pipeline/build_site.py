"""Assemble the website in _site/ from the page (page/), the standalone shell (site/), the static layers
(static/) and the data files that build_data.py and build_monthly.py wrote. Produces:

  index.html             Rhode Island Climate Data, the public page with every section
  weather-stations.html  for DEM's Weather Stations page: Monthly Station Data, Station Map, Current and
                         Historical Station Coverage, Data Files, and Definitions, Methods, and Caveats
  climate-maps.html      for DEM's Climate Maps page: Monthly State and County Maps
  map.html               the station map and its panel only
  review.html            internal: DEM's station list checked against GHCN-Daily, the station table, the update log

The embed pages have no page header and tell a parent page their height (see the README), so an iframe can
grow to fit them.
"""
import csv
import json
import os
import re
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
CLIMATE_MAPS = {k: PUBLIC[k] for k in ("climdiv", "counties", "basemap")}
REVIEW = {
    "stations": "data/stations.json", "grid": "data/grid.json", "elev_hist": "data/elev_hist.json",
    "dem_list": "data/dem_list.json", "history": "data/history.json",
}
DESCRIPTION = ("Monthly temperature, precipitation, snowfall and degree days for Rhode Island, its counties and "
               "every station in NOAA's GHCN-Daily archive, with a map of the station network. Refreshed "
               "automatically from NOAA.")
PAGES = (
    # file, page source, datasets, body class, title, description, extra head, sections (None = the whole page)
    ("index.html", "index.html", PUBLIC, "", "Rhode Island Climate Data | PPLT AGIKS", DESCRIPTION, "", None),
    ("weather-stations.html", "index.html", EMBED, "embed-page", "Rhode Island weather stations | PPLT AGIKS",
     DESCRIPTION, "", ["station-data", "map", "coverage", "history", "downloads", "notes"]),
    ("climate-maps.html", "index.html", CLIMATE_MAPS, "embed-page", "Rhode Island monthly state and county maps | PPLT AGIKS",
     DESCRIPTION, "", ["statewide"]),
    ("map.html", "index.html", EMBED, "embed-map", "Rhode Island weather stations | PPLT AGIKS", DESCRIPTION, "", None),
    ("review.html", "review.html", REVIEW, "", "Station list review | PPLT AGIKS",
     "Internal review: DEM's station list checked against GHCN-Daily.", '<meta name="robots" content="noindex">\n', None),
)
# Posts the page's height to the page that embeds it, as {type: "rinetworkwx-height", page, height}.
HEIGHT_SCRIPT = """<script>
(function () {
  if (window.parent === window) return;
  var page = '%s', last = 0;
  function send() {
    var h = Math.ceil(document.documentElement.scrollHeight);
    if (Math.abs(h - last) < 2) return;
    last = h;
    window.parent.postMessage({ type: 'rinetworkwx-height', page: page, height: h }, '*');
  }
  window.addEventListener('load', function () {
    send();
    if (window.ResizeObserver) new ResizeObserver(send).observe(document.body);
  });
})();
</script>
"""


def only_sections(page, ids):
    """The page cut down to the named sections, in the given order, without its header."""
    blocks = {m.group(2): m.group(1) for m in re.finditer(r"(  <section class='ri-sec' id='([^']+)'>.*?\n  </section>\n)", page, re.S)}
    notes = re.search(r"(  <details class='ri-notes' id='notes'>.*?\n  </details>\n)", page, re.S)
    if notes:
        blocks["notes"] = notes.group(1)
    missing = [i for i in ids if i not in blocks]
    if missing:
        sys.exit(f"page has no section {missing}")
    scripts = page[page.index("<script src='core.js'>"):]
    return "<div class='ri'>\n" + "\n".join(blocks[i] for i in ids) + "</div>\n" + scripts
NUMERIC = {"ri_total", "ri_active", "ri_active_prcp", "ri_active_temp", "cocorahs_active", "temp_ge200",
           "pct_land_gt10_temp", "max_gap_km", "dem_land_in_ghcnd", "unlisted_n"}


def main():
    if not (DATA_OUT / "stations.json").exists():
        sys.exit("run build_data.py first (stations.json is missing)")
    if not (DATA_OUT / "monthly_index.json").exists():
        # a workflow from before the monthly viewers doesn't run build_monthly.py; do it here
        import build_monthly
        build_monthly.main()
    footer = ("<footer class='site-footer'>Data: NOAA NCEI GHCN-Daily, U.S. Climate Divisional Dataset (nClimDiv) and "
              "1991–2020 U.S. Climate Normals; USGS 3D Elevation Program; U.S. Census Bureau. Refreshed automatically "
              "when NOAA publishes new data. Produced by PPLT AGIKS, Pocasset Pokanoket Land Trust "
              "(Ryan Healey).</footer>")
    shell = (ROOT / "site" / "shell.html").read_text(encoding="utf-8")
    for name, src, datasets, body, title, desc, head, sections in PAGES:
        page = (ROOT / "page" / src).read_text(encoding="utf-8")
        if sections:
            page = only_sections(page, sections)
            head += HEIGHT_SCRIPT % name.rsplit(".", 1)[0]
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
