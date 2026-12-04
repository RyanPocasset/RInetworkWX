"""NOAA's official 1991-2020 U.S. Climate Normals (monthly) for every Rhode Island station that has them.

Writes static/normals_1991_2020.json: {stations: {ghcn_id: {name, tmax:[12], tmin, tavg, prcp, snow, hdd, cdd}}}.
Normals change once a decade, so this runs with build_static.py (the "Rebuild static layers" workflow), not daily.
Stations without official normals get a 1991-2020 average of their own data instead (build_monthly.py).
"""
import csv
import os
import sys
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(__file__))
from common import CACHE, GHCND, NORMALS, STATIC, UA, download, write_json  # noqa: E402

COLS = {"tmax": "MLY-TMAX-NORMAL", "tmin": "MLY-TMIN-NORMAL", "tavg": "MLY-TAVG-NORMAL", "prcp": "MLY-PRCP-NORMAL",
        "snow": "MLY-SNOW-NORMAL", "hdd": "MLY-HTDD-NORMAL", "cdd": "MLY-CLDD-NORMAL"}


def fetch(sid):
    """The station's normals CSV text, or None if NOAA has no normals for it (HTTP 404)."""
    url = f"{NORMALS}/{sid}.csv"
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=60) as r:
                return r.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as err:
            if err.code == 404:
                return None
            if attempt == 2:
                raise
        except OSError:
            if attempt == 2:
                raise
    return None


def main():
    st = CACHE / "ghcnd" / "ghcnd-stations.txt"
    if not st.exists():
        download(f"{GHCND}/ghcnd-stations.txt", st)
    ids = [line[:11] for line in open(st, encoding="latin-1") if line[38:40] == "RI"]
    out = {}
    for sid in ids:
        text = fetch(sid)
        if not text:
            continue
        rows = sorted(csv.DictReader(text.splitlines()), key=lambda r: int(r["DATE"]))
        if len(rows) != 12:
            continue
        rec = {"name": rows[0]["NAME"].replace(", RI US", "").strip()}
        for key, col in COLS.items():
            vals = [(r.get(col) or "").strip() for r in rows]
            if all(vals):
                rec[key] = [float(v) for v in vals]
        if len(rec) > 1:
            out[sid] = rec
    write_json(STATIC / "normals_1991_2020.json", {
        "source": "NOAA NCEI U.S. Climate Normals, 1991-2020, monthly station normals", "url": NORMALS,
        "units": "°F; inches; degree days (base 65 °F)", "stations": out})
    print(f"normals: {len(out)} of {len(ids)} Rhode Island stations have 1991-2020 monthly normals")


if __name__ == "__main__":
    main()
