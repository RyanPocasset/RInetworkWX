"""Decide whether this run rebuilds the site. Prints key=value lines for $GITHUB_OUTPUT:
  version          GHCN-Daily release NOAA has published (from ghcnd-version.txt)
  changed          true when that release isn't the newest one in history/network_history.csv
  climdiv_version  nClimDiv release NOAA has published (the date in its file names)
  climdiv_changed  true when that release isn't the one in static/climdiv_ri.json
  go               true when the site should be rebuilt: either source is new, or any run not started by the schedule
"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from build_climdiv import current_version as climdiv_current, logged_version as climdiv_logged  # noqa: E402
from common import CACHE, GHCND, download, last_logged_version, read_version  # noqa: E402


def main():
    dest = download(f"{GHCND}/ghcnd-version.txt", CACHE / "ghcnd" / "ghcnd-version.txt")
    version = read_version(dest.read_text(encoding="utf-8", errors="replace"))
    logged = last_logged_version()
    changed = version != logged
    try:
        cd_version = climdiv_current()
        cd_changed = cd_version != climdiv_logged()
    except Exception as err:  # noqa: BLE001 - nClimDiv being unreachable shouldn't stop the GHCN-Daily refresh
        print(f"nClimDiv check failed: {err}", file=sys.stderr)
        cd_version, cd_changed = climdiv_logged() or "", False
    event = os.environ.get("GITHUB_EVENT_NAME", "manual")
    go = changed or cd_changed or event != "schedule"
    print(f"version={version}")
    print(f"changed={'true' if changed else 'false'}")
    print(f"climdiv_version={cd_version}")
    print(f"climdiv_changed={'true' if cd_changed else 'false'}")
    print(f"go={'true' if go else 'false'}")
    print(f"GHCN-Daily {version} (last logged {logged}); nClimDiv {cd_version} (new: {cd_changed}); event {event}; "
          f"rebuild: {go}", file=sys.stderr)


if __name__ == "__main__":
    main()
