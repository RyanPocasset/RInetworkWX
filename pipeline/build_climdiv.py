"""Statewide and county climate data for Rhode Island from NOAA's U.S. Climate Divisional Dataset (nClimDiv).

nClimDiv is monthly, 1895 to present, built from the nClimGrid 5 km grid. NOAA republishes it early each month
under file names that end in the release date (e.g. climdiv-tmpcst-v1.0.0-20261105). This script finds the
current release, and only if it differs from the one in static/climdiv_ri.json, downloads the statewide and
county files, keeps Rhode Island (statewide = state code 037; counties 37001-37009) and rewrites the file.

  python pipeline/build_climdiv.py           update if NOAA has a newer release
  python pipeline/build_climdiv.py --check   print climdiv_version=... and climdiv_changed=true|false only
"""
import json
import os
import re
import sys
import urllib.request

sys.path.insert(0, os.path.dirname(__file__))
from common import CACHE, NCLIMDIV, STATIC, UA, download, write_json  # noqa: E402

OUT = STATIC / "climdiv_ri.json"
ELEMENTS = {"tmpc": "tavg", "tmax": "tmax", "tmin": "tmin", "pcpn": "prcp", "hddc": "hdd", "cddc": "cdd"}
COUNTY = {"37001": "Bristol", "37003": "Kent", "37005": "Newport", "37007": "Providence", "37009": "Washington"}
MISSING = ("-99.90", "-9.99", "-9999.")


def current_version():
    req = urllib.request.Request(NCLIMDIV + "/", headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        listing = r.read().decode("utf-8", "replace")
    dates = re.findall(r"climdiv-tmpcst-v1\.0\.0-(\d{8})", listing)
    if not dates:
        raise RuntimeError("could not find the nClimDiv release in the directory listing")
    return max(dates)


def logged_version():
    try:
        return json.load(open(OUT, encoding="utf-8"))["version"]
    except (OSError, ValueError, KeyError):
        return None


def parse(path, state_file):
    """{region: {year: [12 values or None]}} for Rhode Island rows of one nClimDiv file."""
    out = {}
    with open(path, encoding="latin-1") as fh:
        for line in fh:
            if state_file:
                if not line.startswith("0370"):
                    continue
                region, year, vals = "Rhode Island", int(line[6:10]), line[10:].split()
            else:
                if not line.startswith("37"):
                    continue
                region, year, vals = COUNTY.get(line[0:5]), int(line[7:11]), line[11:].split()
                if not region:
                    continue
            out.setdefault(region, {})[year] = [None if v in MISSING else float(v) for v in vals[:12]]
    return out


def main():
    version = current_version()
    if "--check" in sys.argv:
        print(f"climdiv_version={version}")
        print(f"climdiv_changed={'true' if version != logged_version() else 'false'}")
        return
    if version == logged_version():
        print(f"nClimDiv {version} already in {OUT.name}")
        return
    regions = {}
    for code, key in ELEMENTS.items():
        for scope in ("st", "cy"):
            name = f"climdiv-{code}{scope}-v1.0.0-{version}"
            path = download(f"{NCLIMDIV}/{name}", CACHE / "climdiv" / name)
            for region, years in parse(path, scope == "st").items():
                regions.setdefault(region, {})[key] = years
    order = ["Rhode Island"] + list(COUNTY.values())
    out = []
    for region in order:
        els = regions[region]
        years = sorted(set().union(*[set(v) for v in els.values()]))
        out.append({"name": region, "kind": "state" if region == "Rhode Island" else "county",
                    "first": years[0], "last": years[-1], "years": years,
                    "el": {k: [els[k].get(y, [None] * 12) for y in years] for k in ELEMENTS.values() if k in els}})
    write_json(OUT, {
        "version": version, "source": "NOAA NCEI U.S. Climate Divisional Dataset (nClimDiv), monthly",
        "url": NCLIMDIV, "units": "°F; inches; degree days (base 65 °F)",
        "notes": "Area-averaged from the nClimGrid 5 km grid. Statewide degree days are population-weighted (2010 Census).",
        "regions": out})
    print(f"nClimDiv {version}: {len(out)} regions, {out[0]['first']}-{out[0]['last']}")


if __name__ == "__main__":
    main()
