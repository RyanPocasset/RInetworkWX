"""Rebuild the layers that don't change with the weather data (run rarely; outputs are committed in static/).

  static/ri_land.wkt       RI land: the 39 municipalities unioned (Census 2023 cartographic boundaries, 1:500k)
  static/basemap.json      RI towns, nearby CT/MA towns and state outlines as rows (GeoJSON geometry as text),
                           plus a row with the shaded-relief image bounds
  static/relief.webp       hillshade overlay from the USGS 3DEP bare-earth DEM (shadows dark, highlights light)
  static/elev_hist.json    share of RI land in each 50-ft elevation band
  static/grid_cells.json   ~1 km cells touching RI land: land area, mean elevation, town, land centroid
  static/coops.json        coordinates of the NOAA CO-OPS stations in dem_stations.json
  static/counties.json     RI's five counties, dissolved from the towns (build_counties.py)
  static/normals_1991_2020.json  NOAA's 1991-2020 monthly normals for RI stations (build_normals.py)
"""
import json
import math
import os
import sys
import zipfile

import numpy as np
import shapefile
import shapely
import tifffile
from PIL import Image
from pyproj import Transformer
from shapely.geometry import MultiPolygon, Point, Polygon, box, mapping, shape
from shapely.geometry.polygon import orient
from shapely.ops import unary_union

sys.path.insert(0, os.path.dirname(__file__))
from common import CACHE, DEM_LIST, FT, STATIC, download, run_meta  # noqa: E402

C = CACHE / "static"
CENSUS = "https://www2.census.gov/geo/tiger/GENZ2023/shp"
DEM_URL = ("https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage"
           "?bbox=-71.98,41.10,-71.02,42.08&bboxSR=4326&imageSR=3857&size=1400,1872&format=tiff&pixelType=F32"
           "&noDataInterpretation=esriNoDataMatchAny&interpolation=RSP_BilinearInterpolation&f=json")
VIEW = box(-72.4, 40.95, -70.6, 42.35)
R = 6378137.0
DLON, DLAT = 0.012, 0.009


def read_shp(name):
    z = download(f"{CENSUS}/{name}.zip", C / f"{name}.zip")
    out = C / name
    with zipfile.ZipFile(z) as zf:
        zf.extractall(out)
    r = shapefile.Reader(str(out / f"{name}.shp"))
    flds = [f[0] for f in r.fields[1:]]
    return [(dict(zip(flds, sr.record)), shape(sr.shape.__geo_interface__)) for sr in r.iterShapeRecords()]


def d3_orient(geom):
    """d3-geo wants exterior rings clockwise (holes counter-clockwise) in lon/lat."""
    polys = []
    for g in getattr(geom, "geoms", [geom]):
        if isinstance(g, (Polygon, MultiPolygon)):
            polys.extend(getattr(g, "geoms", [g]))
    polys = [orient(p, sign=-1.0) for p in polys if not p.is_empty]
    return polys[0] if len(polys) == 1 else MultiPolygon(polys)


def geo_text(geom, nd=4):
    def rnd(c):
        if isinstance(c[0], (list, tuple)):
            return [rnd(x) for x in c]
        return [round(c[0], nd), round(c[1], nd)]
    m = mapping(d3_orient(geom))
    return json.dumps({"type": m["type"], "coordinates": rnd(m["coordinates"])}, separators=(",", ":"))


def main():
    STATIC.mkdir(exist_ok=True)
    utm = Transformer.from_crs("EPSG:4326", "EPSG:26919", always_xy=True)
    to3857 = Transformer.from_crs("EPSG:4326", "EPSG:3857", always_xy=True)

    def to_utm(geom):
        return shapely.transform(geom, lambda c: np.column_stack(utm.transform(c[:, 0], c[:, 1])))

    ri = [(r, g) for r, g in read_shp("cb_2023_44_cousub_500k") if g.area > 0]
    ct, ma = read_shp("cb_2023_09_cousub_500k"), read_shp("cb_2023_25_cousub_500k")
    states = read_shp("cb_2023_us_state_500k")
    ri_land = unary_union([g for _, g in ri])
    (STATIC / "ri_land.wkt").write_text(ri_land.wkt)
    buf_utm = to_utm(ri_land).buffer(30000)

    rows = []
    for rec, g in ri:
        rows.append({"kind": "ri_town", "name": rec["NAME"], "state": "RI", "geoid": rec["GEOID"],
                     "geometry": geo_text(g.simplify(0.0003, preserve_topology=True))})
    for st, layer in (("CT", ct), ("MA", ma)):
        for rec, g in layer:
            if g.area == 0 or not g.intersects(VIEW) or not to_utm(g).intersects(buf_utm):
                continue
            gc = g.intersection(VIEW).simplify(0.0006, preserve_topology=True)
            if not gc.is_empty:
                rows.append({"kind": "nb_town", "name": rec["NAME"], "state": st, "geoid": rec["GEOID"], "geometry": geo_text(gc)})
    for rec, g in states:
        if rec["STUSPS"] in ("CT", "MA", "NY", "RI") and g.intersects(VIEW):
            gc = g.intersection(VIEW).simplify(0.0006, preserve_topology=True)
            rows.append({"kind": "state", "name": rec["NAME"], "state": rec["STUSPS"], "geoid": rec["GEOID"], "geometry": geo_text(gc)})

    # ---- elevation: USGS 3DEP in Web Mercator, so the relief image lines up with a d3 Mercator map
    ext = json.loads(download(DEM_URL, C / "dem_export.json").read_text())
    tif = download(ext["href"], C / "ri_dem_3857.tif")
    ext = ext["extent"]
    z = tifffile.imread(tif).astype("float64")
    h, w = z.shape
    px, py = (ext["xmax"] - ext["xmin"]) / w, (ext["ymax"] - ext["ymin"]) / h
    xs = ext["xmin"] + (np.arange(w) + 0.5) * px
    ys = ext["ymax"] - (np.arange(h) + 0.5) * py
    coslat = np.cos(2 * np.arctan(np.exp(ys / R)) - math.pi / 2)[:, None]

    def tr(geom):
        return shapely.transform(geom, lambda c: np.column_stack(to3857.transform(c[:, 0], c[:, 1])))

    land_all = unary_union([g.intersection(VIEW) for r, g in states if r["STUSPS"] in ("CT", "MA", "NY", "RI")])
    ri3857, land3857 = tr(ri_land), tr(land_all)
    shapely.prepare(ri3857)
    shapely.prepare(land3857)
    X, Y = np.meshgrid(xs, ys)
    ri_mask, land_mask = shapely.contains_xy(ri3857, X, Y), shapely.contains_xy(land3857, X, Y)

    zz = np.where(np.isfinite(z), z, 0.0)
    g_row, g_col = np.gradient(zz)
    dzdx, dzdy = g_col / (px * coslat), g_row / (py * coslat)
    slope = np.arctan(3.0 * np.hypot(dzdx, dzdy))               # 3x vertical exaggeration
    aspect = np.arctan2(dzdy, -dzdx)
    zen, az = math.radians(45), math.radians(360 - 315 + 90)    # sun from the northwest, 45 degrees up
    hs = math.cos(zen) * np.cos(slope) + math.sin(zen) * np.sin(slope) * np.cos(az - aspect)
    dev = hs - math.cos(zen)
    alpha = np.clip(np.abs(dev) * 1.6, 0, 0.55) * land_mask
    lum = np.where(dev < 0, 0, 255).astype(np.uint8)
    img = Image.fromarray(np.dstack([lum, lum, lum, (alpha * 255).astype(np.uint8)]), "RGBA")
    img.resize((1000, round(1000 * h / w)), Image.LANCZOS).save(STATIC / "relief.webp", "WEBP", quality=75, alpha_quality=50, method=6)
    lon = lambda x: math.degrees(x / R)  # noqa: E731
    lat = lambda y: math.degrees(2 * math.atan(math.exp(y / R)) - math.pi / 2)  # noqa: E731
    rows.append({"kind": "relief", "name": "Shaded relief (USGS 3DEP)", "state": "", "geoid": "", "geometry": "",
                 "west": round(lon(ext["xmin"]), 6), "east": round(lon(ext["xmax"]), 6),
                 "north": round(lat(ext["ymax"]), 6), "south": round(lat(ext["ymin"]), 6), "url": "data/relief.webp"})
    with open(STATIC / "basemap.json", "w", encoding="utf-8") as f:
        json.dump({"rows": rows, "meta": run_meta("build_static.py", [
            {"label": "Boundaries", "value": "U.S. Census Bureau 2023 cartographic boundary files 1:500k (RI, CT, MA county subdivisions; states), simplified"},
            {"label": "Relief", "value": "USGS 3DEP bare-earth DEM, ~78 m Web Mercator pixels; hillshade azimuth 315, altitude 45, 3x vertical exaggeration"}])},
            f, ensure_ascii=False, separators=(",", ":"))

    elev_ft = z * FT
    area_km2 = (px * coslat) * (py * coslat) / 1e6 * np.ones_like(z)    # Mercator pixel ground area
    valid = ri_mask & np.isfinite(z)
    e, a = np.clip(elev_ft[valid], 0, None), area_km2[valid]
    hist = []
    for lo in range(0, 850, 50):
        sel = (e >= lo) & (e < lo + 50)
        hist.append({"lo_ft": lo, "hi_ft": lo + 50, "band": f"{lo}–{lo + 50} ft",
                     "area_km2": round(float(a[sel].sum()), 2), "share": round(float(a[sel].sum() / a.sum()), 5)})
    with open(STATIC / "elev_hist.json", "w", encoding="utf-8") as f:
        json.dump({"rows": hist, "meta": run_meta("build_static.py", [
            {"label": "Input", "value": "USGS 3DEP bare-earth DEM over RI land (Census 2023 1:500k municipalities); pixels weighted by ground area"}])},
            f, ensure_ascii=False, separators=(",", ":"))

    # ---- ~1 km grid over RI land
    for _, g in ri:
        shapely.prepare(g)

    def town_of(x, y):
        for rec, g in ri:
            if shapely.contains_xy(g, x, y):
                return rec["NAME"]
        p = Point(x, y)
        return min(ri, key=lambda t: t[1].distance(p))[0]["NAME"]

    shapely.prepare(ri_land)
    minx, miny, maxx, maxy = ri_land.bounds
    cands = [box(x, y, x + DLON, y + DLAT)
             for y in np.arange(math.floor(miny / DLAT) * DLAT, maxy, DLAT)
             for x in np.arange(math.floor(minx / DLON) * DLON, maxx, DLON)]
    hit = shapely.intersects(np.array(cands, dtype=object), ri_land)
    cells = [c for c, k in zip(cands, hit) if k]
    parts = shapely.intersection(np.array(cells, dtype=object), ri_land)
    cen = shapely.centroid(parts)
    cx, cy = shapely.get_x(cen), shapely.get_y(cen)
    land_km2 = shapely.area(parts) * 111.320 * np.cos(np.radians(cy)) * 110.95
    ef = np.where(valid, elev_ft, np.nan)

    def mx(v):
        return R * math.radians(v)

    def my(v):
        return R * math.log(math.tan(math.pi / 4 + math.radians(v) / 2))

    grid = []
    for i, c in enumerate(cells):
        x0, y0, x1, y1 = c.bounds
        j0, j1 = int((mx(x0) - ext["xmin"]) // px), int(math.ceil((mx(x1) - ext["xmin"]) / px))
        i0, i1 = int((ext["ymax"] - my(y1)) // py), int(math.ceil((ext["ymax"] - my(y0)) / py))
        blk = ef[max(i0, 0):i1, max(j0, 0):j1]
        el = None if blk.size == 0 or np.all(np.isnan(blk)) else int(round(float(np.nanmean(blk))))
        grid.append({"x0": round(x0, 4), "y0": round(y0, 4), "land_km2": round(float(land_km2[i]), 3), "elev_ft": el,
                     "town": town_of(cx[i], cy[i]), "cx": round(float(cx[i]), 5), "cy": round(float(cy[i]), 5)})
    with open(STATIC / "grid_cells.json", "w", encoding="utf-8") as f:
        json.dump({"rows": grid, "meta": run_meta("build_static.py", [
            {"label": "Grid", "value": f"Cells of {DLON} deg lon x {DLAT} deg lat (~1 km) touching RI land; land centroid, land area, mean 3DEP elevation"}])},
            f, ensure_ascii=False, separators=(",", ":"))

    # ---- NOAA CO-OPS coordinates for the marine stations on DEM's list
    coops = {}
    for x in json.load(open(DEM_LIST, encoding="utf-8"))["stations"]:
        if x.get("coops_id"):
            p = download(f"https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/{x['coops_id']}.json",
                         C / f"coops_{x['coops_id']}.json")
            st = json.loads(p.read_text())["stations"][0]
            coops[x["coops_id"]] = [st["lat"], st["lng"]]
    (STATIC / "coops.json").write_text(json.dumps(coops, indent=1))
    print(f"static layers: {len(rows) - 1} boundary features, {len(grid)} grid cells, {len(coops)} CO-OPS stations, "
          f"RI land {a.sum():.0f} km2")

    # ---- counties (from the towns just written) and NOAA's station normals
    import build_counties
    import build_normals
    build_counties.main()
    build_normals.main()


if __name__ == "__main__":
    main()
