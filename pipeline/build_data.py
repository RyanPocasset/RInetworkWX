"""Build the dashboard's data files from the GHCN-Daily downloads (run fetch.py first).

Writes _site/data/stations.json, annual.json, grid.json and dem_list.json ({rows, meta}) plus CSV copies,
and appends one row to history/network_history.csv when NOAA has published a release not yet logged.

Rules
  A value counts only if its GHCN-D quality flag is blank (values that failed a QC check are dropped).
  Precipitation coverage counts single-day PRCP plus the days spanned by multi-day totals (MDPR/DAPR).
  A temperature day has both TMAX and TMIN.
  Window end (END) = latest date on which at least 80% of the recent peak number of RI stations reported.
  Active = any precipitation or temperature report in the ACTIVE_DAYS days ending END.
"""
import csv
import datetime as dt
import gzip
import json
import os
import sys
from collections import defaultdict

import numpy as np
import shapely
from shapely.geometry import Point, shape

sys.path.insert(0, os.path.dirname(__file__))
from common import (ACTIVE_DAYS, CACHE, CORE_NETS, DATA_OUT, DEM_LIST, FT, HISTORY, STATIC,  # noqa: E402
                    display_name, js_round, last_logged_version, load_names, load_out_of_service, network, read_version,
                    run_meta, write_json)

WANT = {"PRCP", "SNOW", "SNWD", "TMAX", "TMIN", "MDPR", "DAPR"}
D = dt.date.fromordinal


def load(path):
    """element -> {day ordinal: value} for values that passed GHCN-D QC."""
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


def spans(d):
    """Multi-day precipitation totals as (first day, last day, tenths of mm)."""
    out = []
    for o, v in d["MDPR"].items():
        n = d["DAPR"].get(o)
        if n and n > 0:
            out.append((o - n + 1, o, v))
    return out


def longest_gap(days, end):
    """Longest run of days with no report in the 730 days ending `end`."""
    lo = end - 729
    ds = sorted(o for o in days if lo <= o <= end)
    if not ds:
        return {"gap_days": 730, "gap_from": str(D(lo)), "gap_to": str(D(end))}
    best = (ds[0] - lo, lo, ds[0] - 1)
    for a, b in zip(ds, ds[1:]):
        if b - a - 1 > best[0]:
            best = (b - a - 1, a + 1, b - 1)
    if end - ds[-1] > best[0]:
        best = (end - ds[-1], ds[-1] + 1, end)
    return {"gap_days": best[0], "gap_from": str(D(best[1])) if best[0] else None,
            "gap_to": str(D(best[2])) if best[0] else None}


def fmt_date(iso):
    d = dt.date.fromisoformat(iso)
    return f"{d.strftime('%b')} {d.day}, {d.year}"


def main():
    g_dir = CACHE / "ghcnd"
    version = read_version((g_dir / "ghcnd-version.txt").read_text(encoding="utf-8", errors="replace"))
    box = {s["id"]: s for s in json.load(open(CACHE / "box_stations.json"))}
    ids = json.load(open(CACHE / "ids.json"))
    ri_ids, nb_ids = ids["ri"], ids["border"]
    data = {sid: load(g_dir / "by_station" / f"{sid}.csv.gz") for sid in ri_ids + nb_ids}

    last_any = max(max(d["PRCP"]) for d in data.values() if d["PRCP"])
    cnt = {o: sum(1 for sid in ri_ids if o in data[sid]["PRCP"] or o in data[sid]["TMAX"])
           for o in range(last_any - 9, last_any + 1)}
    end = max(o for o, c in cnt.items() if c >= 0.8 * max(cnt.values()))
    active_from, w30, w365 = end - (ACTIVE_DAYS - 1), (end - 29, end), (end - 364, end)
    end_year = D(end).year

    basemap = json.load(open(STATIC / "basemap.json", encoding="utf-8"))["rows"]
    towns = [(r["name"], shape(json.loads(r["geometry"]))) for r in basemap if r["kind"] == "ri_town"]
    for _, g in towns:
        shapely.prepare(g)

    def town_of(lon, lat):
        for name, g in towns:
            if shapely.contains_xy(g, lon, lat):
                return name
        p = Point(lon, lat)
        return min(towns, key=lambda t: t[1].distance(p))[0]

    dem = json.load(open(DEM_LIST, encoding="utf-8"))["stations"]
    dem_by_id = {d["ghcn_id"]: d["dem_name"] for d in dem if d["ghcn_id"]}
    names, out_of_service = load_names(), load_out_of_service()

    stations, annual = [], []
    for sid in ri_ids + nb_ids:
        s, d = box[sid], data[sid]
        in_ri = s["state"] == "RI"
        sp = spans(d)
        cov = set(d["PRCP"])
        for a, b, _ in sp:
            cov.update(range(a, b + 1))
        temp = set(d["TMAX"]) & set(d["TMIN"])
        core = cov | temp | set(d["SNOW"]) | set(d["SNWD"]) | set(d["TMAX"]) | set(d["TMIN"])
        if not core:
            continue
        first, last = min(core), max(core)
        lp, lt = (max(cov) if cov else None), (max(temp) if temp else None)
        act_p, act_t = bool(lp and lp >= active_from), bool(lt and lt >= active_from)
        if not in_ri and not (act_p or act_t):
            continue  # border stations only count toward current coverage

        def yr(days):
            return (D(min(days)).year, D(max(days)).year) if days else (None, None)

        pf, pl = yr(cov)
        tf, tl = yr(temp)
        sf, sl = yr(set(d["SNOW"]))
        d30 = {o for o in d["PRCP"] if w30[0] <= o <= w30[1]}
        tot30 = sum(v for o, v in d["PRCP"].items() if w30[0] <= o <= w30[1])
        for a, b, v in sp:
            if a >= w30[0] and b <= w30[1]:
                d30.update(range(a, b + 1))
                tot30 += v
        elev = None if s["elev_m"] < -900 else js_round(s["elev_m"] * FT)
        els = [n for n, ok in (("Precip", cov), ("Temp", temp), ("Snow", d["SNOW"])) if ok]
        row = {
            "id": sid, "name": display_name(sid, s["name"], names), "ghcn_name": s["name"], "state": s["state"], "in_ri": in_ri,
            "town": town_of(s["lon"], s["lat"]) if in_ri else "", "network": network(sid, s["hcncrn"]),
            "ushcn": s["hcncrn"] == "HCN", "wmo": s["wmo"], "lat": s["lat"], "lon": s["lon"], "elev_ft": elev,
            "status": "Active" if (act_p or act_t) else "Inactive", "active_prcp": act_p, "active_temp": act_t,
            "first_year": D(first).year, "last_year": D(last).year, "record_years": D(last).year - D(first).year + 1,
            "first_date": str(D(first)), "last_date": str(D(last)), "days_since_report": end - last,
            "last_prcp_date": str(D(lp)) if lp else None, "last_temp_date": str(D(lt)) if lt else None,
            "prcp_first_year": pf, "prcp_last_year": pl, "temp_first_year": tf, "temp_last_year": tl,
            "snow_first_year": sf, "snow_last_year": sl, "elements": " · ".join(els),
            "prcp_cov_365": js_round(100 * len([o for o in cov if w365[0] <= o <= w365[1]]) / 365),
            "temp_cov_365": js_round(100 * len([o for o in temp if w365[0] <= o <= w365[1]]) / 365),
            **longest_gap(core, end),
            "prcp_30d_days": len(d30), "prcp_30d_in": round(tot30 / 254, 2) if len(d30) >= 28 else None,
            "dem_listed": dem_by_id.get(sid, ""), "on_dem_list": sid in dem_by_id,
            "dem_flag": "Listed" if sid in dem_by_id else "",
            "window_end": str(D(end)), "ghcnd_version": version,
            "dist_ri_km": None if in_ri else s.get("dist_ri_km"),
            "cdo_url": f"https://www.ncei.noaa.gov/cdo-web/datasets/GHCND/stations/GHCND:{sid}/detail",
            "csv_url": f"https://www.ncei.noaa.gov/data/global-historical-climatology-network-daily/access/{sid}.csv",
        }
        row["cov_365"] = max(row["prcp_cov_365"], row["temp_cov_365"])
        row["core"] = row["network"] in CORE_NETS
        row["active_core"] = row["core"] and row["status"] == "Active"
        # a station that has stopped reporting but is expected back stays on the map and in the lists
        row["out_of_service"] = row["status"] != "Active" and sid in out_of_service
        stations.append(row)
        if not in_ri:
            continue
        years = defaultdict(lambda: [0, 0, 0, 0.0])  # precip days, precip tenths-mm, temp days, sum of daily means
        for o in cov:
            years[D(o).year][0] += 1
        for o, v in d["PRCP"].items():
            years[D(o).year][1] += v
        for a, b, v in sp:
            years[D(b).year][1] += v
        for o in temp:
            years[D(o).year][2] += 1
            years[D(o).year][3] += (d["TMAX"][o] + d["TMIN"][o]) / 2
        for y in sorted(years):
            p_days, p_sum, t_days, t_sum = years[y]
            full = y < end_year
            leap = y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)
            ndays = (366 if leap else 365) if full else end - dt.date(y, 1, 1).toordinal() + 1
            pp, tp = p_days / ndays, t_days / ndays
            annual.append({
                "id": sid, "year": y, "days": ndays, "prcp_days": p_days, "prcp_pct": round(min(pp, 1), 3),
                "temp_days": t_days, "temp_pct": round(min(tp, 1), 3),
                "prcp_in": round(p_sum / 254, 2) if (full and pp >= 0.95) else None,
                "tavg_f": round(t_sum / t_days / 10 * 9 / 5 + 32, 2) if (full and tp >= 0.95) else None,
            })
    by_id = {s["id"]: s for s in stations}

    # coverage grid: distance from each ~1 km cell of RI land to the nearest active station
    cells = json.load(open(STATIC / "grid_cells.json"))["rows"]
    cy = np.radians(np.array([c["cy"] for c in cells]))[:, None]
    cx = np.radians(np.array([c["cx"] for c in cells]))[:, None]

    def nearest(pick):
        pts = [s for s in stations if pick(s)]
        la = np.radians(np.array([s["lat"] for s in pts]))
        lo = np.radians(np.array([s["lon"] for s in pts]))
        h = np.sin((la - cy) / 2) ** 2 + np.cos(cy) * np.cos(la) * np.sin((lo - cx) / 2) ** 2
        dist = 2 * 6371.0 * np.arcsin(np.sqrt(h))
        k = dist.argmin(axis=1)
        return dist[np.arange(len(k)), k], [pts[i]["id"] for i in k], len(pts)

    d_c, id_c, n_c = nearest(lambda s: s["active_core"])   # station coverage: airports, COOP and USCRN
    d_t, id_t, n_t = nearest(lambda s: s["active_temp"])   # kept for the network log
    grid = [{"x0": c["x0"], "y0": c["y0"], "land_km2": c["land_km2"], "elev_ft": c["elev_ft"], "town": c["town"],
             "d_core_km": round(float(d_c[i]), 1), "core_id": id_c[i],
             "d_temp_km": round(float(d_t[i]), 1), "temp_id": id_t[i]} for i, c in enumerate(cells)]

    # DEM's official list, with remarks worked out from the data
    coops = json.load(open(STATIC / "coops.json"))
    dem_rows = []
    for i, x in enumerate(dem):
        s = by_id.get(x["ghcn_id"])
        lat, lon = (s["lat"], s["lon"]) if s else tuple(coops.get(x["coops_id"], (None, None)))
        if x["kind"] == "Marine":
            status = "Not in GHCN-D (NOAA CO-OPS)"
        elif not s:
            status = "No current GHCN-D station"
        else:
            status = "In GHCN-D"
        notes = [x.get("note", "")]
        if s:
            if s["network"] == "USCRN" and "COOP" in x["dem_name"]:
                notes.append("In GHCN-D as a U.S. Climate Reference Network (USCRN) station, not COOP")
            if s["ushcn"]:
                notes.append("U.S. Historical Climatology Network station")
            if x["dem_est"] and s["first_year"] - int(x["dem_est"]) > 2:
                notes.append(f"GHCN-D record under this ID begins {s['first_year']}; page lists est. {x['dem_est']}")
            if "Temperature" in x["parameters"] and s["temp_first_year"] and s["prcp_first_year"] \
                    and s["temp_first_year"] - s["prcp_first_year"] > 2:
                notes.append(f"GHCN-D temperature here begins {s['temp_first_year']}")
            if s["temp_last_year"] and s["temp_last_year"] < end_year - 1:
                notes.append(f"GHCN-D temperature here ended in {s['temp_last_year']}")
            if s["network"] == "COOP" and 7 < s["days_since_report"] <= ACTIVE_DAYS:
                notes.append("COOP data arrive in monthly batches, so the latest weeks can be missing")
            if s["status"] != "Active":
                notes.append(f"no reports in GHCN-D since {fmt_date(s['last_date'])}")
            if s["last_temp_date"] and not s["active_temp"] and s["temp_last_year"] >= end_year - 1:
                notes.append(f"no temperature in GHCN-D after {fmt_date(s['last_temp_date'])}"
                             + ("; precipitation still reporting" if s["active_prcp"] else ""))
            if s["active_prcp"] and s["prcp_cov_365"] < 80:
                notes.append(f"precipitation on {s['prcp_cov_365']}% of days in the last 365")
            if s["active_temp"] and s["temp_cov_365"] < 80:
                notes.append(f"temperature on {s['temp_cov_365']}% of days in the last 365")
        note = "; ".join(n for n in notes if n)
        dem_rows.append({
            "order": i + 1, "dem_name": x["dem_name"],
            "id_display": x["ghcn_id"] or (f"CO-OPS {x['coops_id']}" if x["coops_id"] else "—"),
            "location": x["location"], "dem_elev_ft": x["dem_elev_ft"], "dem_est": x["dem_est"],
            "frequency": x["frequency"], "parameters": x["parameters"], "realtime_id": x["realtime_id"],
            "kind": x["kind"], "ghcn_id": x["ghcn_id"], "coops_id": x["coops_id"], "lat": lat, "lon": lon,
            "ghcn_status": status, "ghcn_network": s["network"] if s else "",
            "ghcn_from": s["first_year"] if s else None,
            "ghcn_temp_from": s["temp_first_year"] if s else None, "ghcn_temp_to": s["temp_last_year"] if s else None,
            "ghcn_last_report": s["last_date"] if s else None,
            "prcp_cov_365": s["prcp_cov_365"] if s and s["prcp_first_year"] else None,
            "temp_cov_365": s["temp_cov_365"] if s and s["temp_first_year"] and (s["temp_last_year"] or 0) >= end_year - 1 else None,
            "url": s["cdo_url"] if s else (f"https://tidesandcurrents.noaa.gov/stationhome.html?id={x['coops_id']}" if x["coops_id"] else ""),
            "note": note[:1].upper() + note[1:],
        })

    base_meta = run_meta("build_data.py", [
        {"label": "GHCN-Daily version", "value": version},
        {"label": "Window end", "value": str(D(end))},
        {"label": "Active", "value": f"Any precipitation or temperature report {D(active_from)} to {D(end)} ({ACTIVE_DAYS} days)"},
    ])
    write_json(DATA_OUT / "stations.json", {"rows": stations, "meta": base_meta + [
        {"label": "Last 30 days", "value": f"{D(w30[0])} to {D(w30[1])}; total only with at least 28 of 30 days covered"},
        {"label": "Last 365 days", "value": f"{D(w365[0])} to {D(w365[1])}"}]})
    write_json(DATA_OUT / "annual.json", {"rows": annual, "meta": base_meta + [
        {"label": "Annual values", "value": "Totals and means only for complete calendar years with at least 95% of days covered"}]})
    write_json(DATA_OUT / "grid.json", {"rows": grid, "meta": base_meta + [
        {"label": "Grid", "value": "Cells of 0.012 deg lon x 0.009 deg lat (~1 km) touching RI land; great-circle distance from the land part's centroid to the nearest active station"},
        {"label": "Station coverage", "value": f"{n_c} active airport, COOP and USCRN stations, including CT, MA and NY within 30 km"},
        {"label": "Active temperature stations", "value": str(n_t)}]})
    write_json(DATA_OUT / "dem_list.json", {"rows": dem_rows, "meta": base_meta + [
        {"label": "Official list", "value": json.load(open(DEM_LIST, encoding="utf-8"))["source"]}]})
    for name, rows in (("stations", stations), ("annual", annual), ("dem_list", dem_rows)):
        with open(DATA_OUT / f"{name}.csv", "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
            w.writeheader()
            w.writerows(rows)

    # one history row per GHCN-Daily release, with the same definitions as the page's headline figures
    ri = [s for s in stations if s["in_ri"]]
    act = [s for s in ri if s["status"] == "Active"]
    t_act = [s for s in ri if s["active_temp"]]
    land = sum(g["land_km2"] for g in grid)
    far = None
    for g in grid:
        if far is None or g["d_temp_km"] > far["d_temp_km"]:
            far = g
    hist = {
        "run_date": dt.datetime.now(dt.timezone.utc).date().isoformat(), "window_end": str(D(end)),
        "ghcnd_version": version, "ri_total": len(ri), "ri_active": len(act),
        "ri_active_prcp": sum(1 for s in ri if s["active_prcp"]), "ri_active_temp": len(t_act),
        "cocorahs_active": sum(1 for s in act if s["network"] == "CoCoRaHS"),
        "temp_ge200": sum(1 for s in t_act if (s["elev_ft"] or 0) >= 200),
        "pct_land_gt10_temp": js_round(100 * sum(g["land_km2"] for g in grid if g["d_temp_km"] > 10) / land),
        "max_gap_km": far["d_temp_km"], "max_gap_town": far["town"],
        "dem_land_in_ghcnd": sum(1 for x in dem if x["kind"] == "Land" and x["ghcn_id"]),
        "unlisted_n": sum(1 for s in act if s["network"] != "CoCoRaHS" and s["id"] not in dem_by_id),
    }
    if version != last_logged_version():
        new = not HISTORY.exists() or not HISTORY.read_text(encoding="utf-8").strip()
        HISTORY.parent.mkdir(parents=True, exist_ok=True)
        with open(HISTORY, "a", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(hist.keys()))
            if new:
                w.writeheader()
            w.writerow(hist)
        print("history: logged", version)
    print(f"GHCN-Daily {version}, data through {D(end)}: {len(ri)} RI stations, {len(act)} active, "
          f"{len(t_act)} measuring temperature, {hist['pct_land_gt10_temp']}% of land >10 km from one")


if __name__ == "__main__":
    main()
