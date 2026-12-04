"""Rhode Island's five counties, dissolved from the town boundaries in static/basemap.json.

Writes static/counties.json: rows of {name, fips, geometry} (GeoJSON geometry as text, wound for d3-geo),
for the statewide climate map. Runs with build_static.py.
"""
import json
import os
import sys

from shapely.geometry import MultiPolygon, Polygon, shape
from shapely.ops import unary_union

sys.path.insert(0, os.path.dirname(__file__))
from common import STATIC, run_meta  # noqa: E402

COUNTIES = {  # county: (FIPS, towns)
    "Bristol": ("44001", ["Barrington", "Bristol", "Warren"]),
    "Kent": ("44003", ["Coventry", "East Greenwich", "Warwick", "West Greenwich", "West Warwick"]),
    "Newport": ("44005", ["Jamestown", "Little Compton", "Middletown", "Newport", "Portsmouth", "Tiverton"]),
    "Providence": ("44007", ["Burrillville", "Central Falls", "Cranston", "Cumberland", "East Providence", "Foster",
                             "Glocester", "Johnston", "Lincoln", "North Providence", "North Smithfield", "Pawtucket",
                             "Providence", "Scituate", "Smithfield", "Woonsocket"]),
    "Washington": ("44009", ["Charlestown", "Exeter", "Hopkinton", "Narragansett", "New Shoreham", "North Kingstown",
                             "Richmond", "South Kingstown", "Westerly"]),
}


def fill_holes(geom):
    """Drop interior rings: the 1:500k town outlines leave slivers between neighbors, and no county has a real hole."""
    polys = geom.geoms if isinstance(geom, MultiPolygon) else [geom]
    out = [Polygon(p.exterior) for p in polys]
    return out[0] if len(out) == 1 else MultiPolygon(out)


def main():
    from build_static import geo_text  # same rounding and ring winding as the other boundaries
    rows = json.load(open(STATIC / "basemap.json", encoding="utf-8"))["rows"]
    towns = {r["name"]: shape(json.loads(r["geometry"])) for r in rows if r["kind"] == "ri_town"}
    listed = {t for _, ts in COUNTIES.values() for t in ts}
    missing = sorted(set(towns) - listed)
    if missing:
        sys.exit(f"towns not assigned to a county: {missing}")
    out = []
    for name, (fips, ts) in COUNTIES.items():
        geom = fill_holes(unary_union([towns[t].buffer(0) for t in ts]).buffer(0))
        out.append({"name": name, "fips": fips, "towns": ", ".join(ts), "geometry": geo_text(geom)})
    with open(STATIC / "counties.json", "w", encoding="utf-8") as f:
        json.dump({"rows": out, "meta": run_meta("build_counties.py", [
            {"label": "Source", "value": "RI towns in static/basemap.json (U.S. Census Bureau 2023, 1:500k), dissolved by county"}])},
            f, ensure_ascii=False, separators=(",", ":"))
    print(f"counties: {len(out)} written from {len(towns)} towns")


if __name__ == "__main__":
    main()
