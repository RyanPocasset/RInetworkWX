"""Decide whether this run rebuilds the site. Prints key=value lines for $GITHUB_OUTPUT:
  version  GHCN-Daily release NOAA has published (from ghcnd-version.txt)
  changed  true when that release isn't the newest one in history/network_history.csv
  go       true when the site should be rebuilt: a new release, or any run not started by the schedule
"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from common import CACHE, GHCND, download, last_logged_version, read_version  # noqa: E402


def main():
    dest = download(f"{GHCND}/ghcnd-version.txt", CACHE / "ghcnd" / "ghcnd-version.txt")
    version = read_version(dest.read_text(encoding="utf-8", errors="replace"))
    logged = last_logged_version()
    changed = version != logged
    event = os.environ.get("GITHUB_EVENT_NAME", "manual")
    go = changed or event != "schedule"
    print(f"version={version}")
    print(f"changed={'true' if changed else 'false'}")
    print(f"go={'true' if go else 'false'}")
    print(f"GHCN-Daily {version}; last logged {logged}; event {event}; rebuild: {go}", file=sys.stderr)


if __name__ == "__main__":
    main()
