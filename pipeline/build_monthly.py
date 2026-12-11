"""Monthly climate summaries for every Rhode Island station, from its GHCN-Daily file (run after build_data.py).

Writes _site/data/monthly/<GHCN ID>.json for each station and _site/data/monthly_index.json.

Rules
  A daily value counts only if its GHCN-D quality flag is blank.
  Temperature: the monthly maximum and minimum are means of the days with that value, as in NOAA's Global
    Summary of the Month. The monthly average, heating and cooling degree days (base 65 °F) use the days
    with both, from each day's (max + min) / 2; degree days are the sum over those days.
  Precipitation and snowfall: monthly totals of the daily values plus multi-day totals (MDPR/DAPR, MDSF/DASF),
    which count toward the month in which they end; days inside a multi-day total count as reported.
  A month is shown when at most MAX_MISSING days are missing for that value and is flagged with the number
    missing (1-5, shown as a-e); otherwise it is left blank. Months that end after the data date are left out.
    Missing-day counts are kept per value: x = maximum, n = minimum, t = average and degree days,
    p = precipitation, s = snowfall.
  Normals: NOAA's official 1991-2020 normals where the station has them (static/normals_1991_2020.json);
    otherwise the 1991-2020 average of the station's own months, when at least MIN_NORMAL_YEARS of the
    30 years have a value for every month.
"""
import calendar
import csv
import datetime as dt
import gzip
import json
import os
import sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(__file__))
from common import CACHE, DATA_OUT, STATIC, run_meta, write_json  # noqa: E402

MAX_MISSING = 5
MIN_NORMAL_YEARS = 20
WANT = {"TMAX", "TMIN", "PRCP", "SNOW", "MDPR", "DAPR", "MDSF", "DASF"}
D = dt.date.fromordinal
ELEMENTS = ("tmax", "tmin", "tavg", "hdd", "cdd", "prcp", "snow")
DIGITS = {"tmax": 1, "tmin": 1, "tavg": 1, "hdd": 0, "cdd": 0, "prcp": 2, "snow": 1}


def load(path):
    d = {k: {} for k in WANT}
    with gzip.open(path, "rt") as f:
        for r in csv.reader(f):
            el = r[2]
            if el not in WANT or r[5].strip():
                continue
            v = int(r[3])
            if v == -9999:
                continue
            s = r[1]
            d[el][dt.date(int(s[:4]), int(s[4:6]), int(s[6:])).toordinal()] = v
    return d


def rnd(v, k):
    if v is None:
        return None
    r = round(v, DIGITS[k])
    return int(r) if DIGITS[k] == 0 else r


def summarize(d, end):
    """{(year, month): {element: value}} and {(year, month): {"x"|"n"|"t"|"p"|"s": missing days}}."""
    acc = defaultdict(lambda: {"nx": 0, "tx": 0.0, "nn": 0, "tn": 0.0, "nt": 0, "tm": 0.0, "hdd": 0.0, "cdd": 0.0,
                               "np": 0, "p": 0, "ns": 0, "s": 0, "has_p": False, "has_s": False})
    ym = lambda o: (D(o).year, D(o).month)  # noqa: E731
    f = lambda v: v / 10 * 1.8 + 32  # noqa: E731 - tenths of °C -> °F
    for o, v in d["TMAX"].items():
        a = acc[ym(o)]
        a["nx"] += 1
        a["tx"] += f(v)
    for o, v in d["TMIN"].items():
        a = acc[ym(o)]
        a["nn"] += 1
        a["tn"] += f(v)
    for o in set(d["TMAX"]) & set(d["TMIN"]):
        a = acc[ym(o)]
        mean = (f(d["TMAX"][o]) + f(d["TMIN"][o])) / 2
        a["nt"] += 1
        a["tm"] += mean
        a["hdd"] += max(0.0, 65 - mean)
        a["cdd"] += max(0.0, mean - 65)
    for amt, total, days, key in (("PRCP", "MDPR", "DAPR", "p"), ("SNOW", "MDSF", "DASF", "s")):
        covered = set(d[amt])
        for o, v in d[amt].items():
            acc[ym(o)][key] += v
            acc[ym(o)]["has_" + key] = True
        for o, v in d[total].items():
            n = d[days].get(o)
            if n and n > 0:
                covered.update(range(o - n + 1, o + 1))
                acc[ym(o)][key] += v
                acc[ym(o)]["has_" + key] = True
        for o in covered:
            acc[ym(o)]["n" + key] += 1
    vals, miss = {}, {}
    for (y, m), a in acc.items():
        nd = calendar.monthrange(y, m)[1]
        if dt.date(y, m, nd).toordinal() > end:
            continue
        v, ms = {}, {}
        if a["nx"] and nd - a["nx"] <= MAX_MISSING:
            v["tmax"], ms["x"] = a["tx"] / a["nx"], nd - a["nx"]
        if a["nn"] and nd - a["nn"] <= MAX_MISSING:
            v["tmin"], ms["n"] = a["tn"] / a["nn"], nd - a["nn"]
        if a["nt"] and nd - a["nt"] <= MAX_MISSING:
            v.update(tavg=a["tm"] / a["nt"], hdd=a["hdd"], cdd=a["cdd"])
            ms["t"] = nd - a["nt"]
        mp = nd - min(a["np"], nd)
        if a["has_p"] and mp <= MAX_MISSING:
            v["prcp"] = a["p"] / 254  # tenths of mm -> inches
            ms["p"] = mp
        mss = nd - min(a["ns"], nd)
        if a["has_s"] and mss <= MAX_MISSING:
            v["snow"] = a["s"] / 25.4  # mm -> inches
            ms["s"] = mss
        if v:
            vals[(y, m)] = v
            miss[(y, m)] = ms
    return vals, miss


def main():
    st = json.load(open(DATA_OUT / "stations.json", encoding="utf-8"))
    stations = [s for s in st["rows"] if s["in_ri"]]
    end_iso = stations[0]["window_end"]
    end = dt.date.fromisoformat(end_iso).toordinal()
    official = json.load(open(STATIC / "normals_1991_2020.json", encoding="utf-8"))["stations"]
    out_dir = DATA_OUT / "monthly"
    out_dir.mkdir(parents=True, exist_ok=True)
    index = []
    for s in stations:
        sid = s["id"]
        vals, miss = summarize(load(CACHE / "ghcnd" / "by_station" / f"{sid}.csv.gz"), end)
        if not vals:
            continue
        years = sorted({y for y, _ in vals})
        els = [k for k in ELEMENTS if any(k in v for v in vals.values())]
        grid = {k: [[rnd(vals.get((y, m), {}).get(k), k) for m in range(1, 13)] for y in years] for k in els}
        mgrid = {key: [[miss.get((y, m), {}).get(key) for m in range(1, 13)] for y in years]
                 for key in ("x", "n", "t", "p", "s") if any(key in ms for ms in miss.values())}
        normals = {}
        off = official.get(sid, {})
        for k in els:
            if k in off:
                normals[k] = {"src": "noaa", "v": off[k]}
                continue
            mv = []
            for m in range(12):
                xs = [grid[k][i][m] for i, y in enumerate(years) if 1991 <= y <= 2020 and grid[k][i][m] is not None]
                mv.append(sum(xs) / len(xs) if len(xs) >= MIN_NORMAL_YEARS else None)
            if all(x is not None for x in mv):
                normals[k] = {"src": "station", "v": [rnd(x, k) for x in mv]}
        write_json(out_dir / f"{sid}.json", {
            "id": sid, "name": s["name"], "network": s["network"], "status": s["status"], "town": s["town"],
            "end": end_iso, "years": years, "el": grid, "miss": mgrid, "normals": normals})
        n_years = {k: sum(1 for i in range(len(years)) if any(v is not None for v in grid[k][i])) for k in els}
        index.append({
            "id": sid, "name": s["name"], "network": s["network"], "status": s["status"], "town": s["town"],
            "out_of_service": bool(s.get("out_of_service")), "first": years[0], "last": years[-1], "elements": ",".join(els),
            "temp_years": n_years.get("tavg", 0), "prcp_years": n_years.get("prcp", 0), "snow_years": n_years.get("snow", 0),
            "normals": "noaa" if any(v["src"] == "noaa" for v in normals.values()) else ("station" if normals else ""),
        })
    index.sort(key=lambda r: r["name"])
    write_json(DATA_OUT / "monthly_index.json", {"rows": index, "meta": run_meta("build_monthly.py", [
        {"label": "Data through", "value": end_iso},
        {"label": "Months", "value": f"Shown with at most {MAX_MISSING} days missing; flagged a-e for 1-5 missing days"},
        {"label": "Normals", "value": "NOAA 1991-2020 Climate Normals where available, else the station's own 1991-2020 average "
                                       f"(at least {MIN_NORMAL_YEARS} years in every month)"}])})
    print(f"monthly: {len(index)} stations with monthly values, data through {end_iso}; "
          f"{sum(1 for r in index if r['normals'] == 'noaa')} with NOAA normals, "
          f"{sum(1 for r in index if r['normals'] == 'station')} with station averages")


if __name__ == "__main__":
    main()
