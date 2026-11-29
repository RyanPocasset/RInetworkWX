"""Download GHCN-Daily metadata and the daily files for every Rhode Island station, plus stations in
CT, MA and NY within BORDER_KM of Rhode Island land that reported precipitation or temperature recently.
Writes .cache/box_stations.json and .cache/ids.json for build_data.py.
"""
import datetime as dt
import json
import os
import sys

import numpy as np
import shapely
from pyproj import Transformer
from shapely import wkt
from shapely.geometry import Point

sys.path.insert(0, os.path.dirname(__file__))
from common import BORDER_KM, BOX, CACHE, GHCND, STATIC, download, download_many, read_version  # noqa: E402

G = CACHE / "ghcnd"


def main():
    for f in ("ghcnd-stations.txt", "ghcnd-inventory.txt", "ghcnd-version.txt"):
        download(f"{GHCND}/{f}", G / f)
    version = read_version((G / "ghcnd-version.txt").read_text(encoding="utf-8", errors="replace"))

    lat0, lat1, lon0, lon1 = BOX
    box = {}
    with open(G / "ghcnd-stations.txt", encoding="latin-1") as fh:
        for line in fh:
            try:
                lat, lon, elev = float(line[12:20]), float(line[21:30]), float(line[31:37])
            except ValueError:
                continue
            if lat0 <= lat <= lat1 and lon0 <= lon <= lon1:
                sid = line[0:11]
                box[sid] = dict(id=sid, lat=lat, lon=lon, elev_m=elev, state=line[38:40].strip(),
                                name=line[41:71].strip(), gsn=line[72:75].strip(), hcncrn=line[76:79].strip(),
                                wmo=line[80:85].strip(), elements={})
    with open(G / "ghcnd-inventory.txt", encoding="latin-1") as fh:
        for line in fh:
            sid = line[0:11]
            if sid in box:
                box[sid]["elements"][line[31:35]] = [int(line[36:40]), int(line[41:45])]

    utm = Transformer.from_crs("EPSG:4326", "EPSG:26919", always_xy=True)
    ri_utm = shapely.transform(wkt.loads((STATIC / "ri_land.wkt").read_text()),
                               lambda c: np.column_stack(utm.transform(c[:, 0], c[:, 1])))
    shapely.prepare(ri_utm)
    year = dt.datetime.now(dt.timezone.utc).year
    ri_ids, nb_ids = [], []
    for s in box.values():
        if s["state"] == "RI":
            ri_ids.append(s["id"])
            continue
        d_km = ri_utm.distance(Point(*utm.transform(s["lon"], s["lat"]))) / 1000
        s["dist_ri_km"] = round(d_km, 2)
        recent = any(v[1] >= year - 1 for k, v in s["elements"].items() if k in ("PRCP", "TMAX"))
        if d_km <= BORDER_KM and recent:
            nb_ids.append(s["id"])

    with open(CACHE / "box_stations.json", "w") as f:
        json.dump(list(box.values()), f)
    with open(CACHE / "ids.json", "w") as f:
        json.dump({"version": version, "ri": sorted(ri_ids), "border": sorted(nb_ids)}, f)
    by = G / "by_station"
    download_many([(f"{GHCND}/by_station/{sid}.csv.gz", by / f"{sid}.csv.gz") for sid in ri_ids + nb_ids])
    print(f"GHCN-Daily {version}: {len(ri_ids)} RI stations, {len(nb_ids)} border stations downloaded")


if __name__ == "__main__":
    main()
