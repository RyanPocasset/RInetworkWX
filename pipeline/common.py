"""Shared paths, settings and helpers for the Rhode Island station-network pipeline."""
import datetime as dt
import json
import math
import os
import re
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache"            # downloads (not committed)
STATIC = ROOT / "static"           # boundary, terrain and grid layers (committed; see build_static.py)
SITE = ROOT / "_site"              # the built website (not committed; deployed by the workflow)
DATA_OUT = SITE / "data"
HISTORY = ROOT / "history" / "network_history.csv"
DEM_LIST = ROOT / "dem_stations.json"
NAMES = ROOT / "station_names.json"   # display names (NCEI's current names where GHCN-D's station list lags)
STATUS = ROOT / "station_status.json"  # stations temporarily out of service, kept on the map and in the lists

GHCND = "https://www.ncei.noaa.gov/pub/data/ghcn/daily"
ACTIVE_DAYS = 60        # a station is "active" with any precipitation or temperature report in this many days
BORDER_KM = 30          # stations in CT, MA and NY within this distance of RI land count toward coverage
CORE_NETS = ("Airport", "COOP", "USCRN")   # networks that count toward station coverage
NCLIMDIV = "https://www.ncei.noaa.gov/monitoring-content/data/us/climdiv/monthly/current"
NORMALS = "https://www.ncei.noaa.gov/data/normals-monthly/1991-2020/access"
BOX = (40.9, 42.4, -72.4, -70.7)   # lat_min, lat_max, lon_min, lon_max: candidate area around RI
FT = 3.28084
UA = "ri-station-network/1.0 (+https://github.com)"


def download(url, dest, tries=4, timeout=180):
    """Download url to dest, retrying with backoff. Returns dest."""
    dest = Path(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=timeout) as r, open(str(dest) + ".part", "wb") as f:
                while True:
                    chunk = r.read(1 << 20)
                    if not chunk:
                        break
                    f.write(chunk)
            os.replace(str(dest) + ".part", dest)
            return dest
        except Exception as err:  # noqa: BLE001 - retry any network error
            if attempt == tries - 1:
                raise RuntimeError(f"download failed: {url}: {err}") from err
            time.sleep(2 ** attempt * 3)


def download_many(pairs, workers=8):
    """pairs: iterable of (url, dest). Downloads in parallel; raises if any fail."""
    with ThreadPoolExecutor(max_workers=workers) as ex:
        list(ex.map(lambda p: download(*p), pairs))


def read_version(text):
    m = re.search(r"(\d+\.\d+-upd-\d+)", text)
    return m.group(1) if m else text.strip().splitlines()[0][:60]


def last_logged_version():
    """GHCN-Daily version of the newest row in the history log, or None."""
    if not HISTORY.exists():
        return None
    lines = [l for l in HISTORY.read_text(encoding="utf-8").splitlines() if l.strip()]
    if len(lines) < 2:
        return None
    head = lines[0].split(",")
    last = lines[-1].split(",")
    return last[head.index("ghcnd_version")] if "ghcnd_version" in head else None


def js_round(x):
    """Round half up, as JavaScript's Math.round does (Python's round() rounds half to even)."""
    return math.floor(x + 0.5)


def haversine_km(lat1, lon1, lat2, lon2):
    r = math.radians
    a = math.sin(r(lat2 - lat1) / 2) ** 2 + math.cos(r(lat1)) * math.cos(r(lat2)) * math.sin(r(lon2 - lon1) / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(a))


def network(sid, hcncrn):
    c = sid[2]
    if c == "1":
        return "CoCoRaHS"
    if c == "C":
        return "COOP"
    if c == "R":
        return "RAWS"
    if c == "W":
        return "USCRN" if hcncrn == "CRN" else "Airport"
    return "Other"


_KEEP = {"N", "S", "E", "W", "NE", "NW", "SE", "SW", "NNE", "NNW", "ENE", "ESE", "SSE", "SSW", "WNW", "WSW",
         "AP", "NAS", "NAAS", "COOP", "WB", "NWS", "CT", "MA", "RI", "NY", "II", "III"}


def nice_name(name):
    return " ".join(t if (t in _KEEP or any(ch.isdigit() for ch in t)) else t.capitalize() for t in name.split())


def load_names():
    """GHCN ID -> display name overrides from station_names.json."""
    return json.load(open(NAMES, encoding="utf-8"))["names"] if NAMES.exists() else {}


def load_out_of_service():
    """GHCN IDs listed as temporarily out of service in station_status.json."""
    return set(json.load(open(STATUS, encoding="utf-8")).get("out_of_service", [])) if STATUS.exists() else set()


def display_name(sid, ghcn_name, names):
    return names.get(sid) or nice_name(ghcn_name)


def write_json(path, obj):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def run_meta(script, extra=()):
    """Provenance entries for a {rows, meta} file."""
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    sha = os.environ.get("GITHUB_SHA", "")
    where = f"https://github.com/{repo}/blob/{sha}/pipeline/{script}" if repo and sha else f"pipeline/{script}"
    return [{"label": "Script", "value": where},
            {"label": "Built", "value": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}] + list(extra)
