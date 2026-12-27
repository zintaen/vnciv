"""What lies on the road surface, from Mapillary's detected map features: manhole covers, catch basins, painted markings.
Derived positions and classes only, no pictures: a layer of its own under ODbL 1.0, like mapillary_signs.py.

    uv run --group h3 python -m pipeline.build.mapillary_surface fetch   → data/raw/big/mapillary_surface/z14_<x>_<y>.json
    uv run --group h3 python -m pipeline.build.mapillary_surface         → web/data/game/road-surface/<cell>.json.gz + index.json
    node tools/surface_measure.mjs                                       → counts per town, ages, places on the carriageway

fetch asks for one z14 vector tile at a time (the tiles where the sign layer found photos), the game's towns first, and stops for
good at 401, 403 or 429. The token is read by osm_full.mly_token and never printed.
"""
from __future__ import annotations

import datetime as dt
import gzip
import json
import sys
import time
import urllib.error
import urllib.request
from collections import Counter

from ..fetch import ROOT
from .osm_full import MLY, _ll_to_merc, _mly_fetch_bytes, _mvt_points_ll, mly_token

RAW = ROOT / "data" / "raw" / "big" / "mapillary_surface"
API = "https://tiles.mapillary.com/maps/vtp/mly_map_feature_point/2/14"
MANIFEST = ROOT / "web" / "data" / "game" / "manifest.json"
KEEP = ("object--manhole", "object--catch-basin", "marking--", "construction--flat--crosswalk-plain", "construction--flat--driveway")


def cities():
    return json.loads(MANIFEST.read_text(encoding="utf-8"))["cities"]


def town_tiles():
    out = {}
    for c in cities():
        w, s, e, n = c["bounds"]
        (x0, y0), (x1, y1) = _ll_to_merc(w, n, 14), _ll_to_merc(e, s, 14)
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                out.setdefault((x, y), c["id"])
    return out


def _open(url, timeout=30):
    """urlopen that ends the run at a refusal (SystemExit passes the retries of _mly_fetch_bytes)."""
    try:
        return urllib.request.urlopen(url, timeout=timeout)
    except urllib.error.HTTPError as e:
        if e.code in (401, 403, 429):
            raise SystemExit(f"Mapillary answered HTTP {e.code}: stopped") from None
        raise


def fetch(scope="towns", rps=4.0):
    token = mly_token()
    if not token:
        raise SystemExit("no Mapillary token: nothing fetched")
    RAW.mkdir(parents=True, exist_ok=True)
    towns = town_tiles()
    covered = {tuple(map(int, p.stem.split("_")[1:])) for p in MLY.glob("z14_*.json")}
    tiles = sorted(towns) + (sorted(covered - set(towns)) if scope == "all" else [])
    got, asked = Counter(), 0
    for i, (x, y) in enumerate(tiles):
        out = RAW / f"z14_{x}_{y}.json"
        if out.exists():
            continue
        t = time.monotonic()
        raw = _mly_fetch_bytes(f"{API}/{x}/{y}", token, f"points z14 {x}/{y}", opener=_open)
        asked += 1
        rows = [[p.get("value"), round(lon, 7), round(lat, 7), p.get("first_seen_at"), p.get("last_seen_at")]
                for lon, lat, p in (_mvt_points_ll(raw, 14, x, y, layer="point") if raw else [])
                if str(p.get("value", "")).startswith(KEEP) and not (111.0 <= lon <= 113.0 and 15.5 <= lat <= 17.3)]
        got.update(r[0] for r in rows)
        part = out.with_suffix(".part")
        part.write_text(json.dumps(rows))
        part.replace(out)
        if asked % 200 == 0:
            print(f"    {i + 1:,} / {len(tiles):,} tiles, {sum(got.values()):,} features", flush=True)
        time.sleep(max(0.0, 1 / rps - (time.monotonic() - t)))
    (RAW / "manifest.json").write_text(json.dumps({"mapillary_surface": {"url": API, "retrieved": dt.date.today().isoformat(), "tiles": len(tiles),
                                               "scope": scope, "fields": "value, geometry, first_seen_at, last_seen_at"}}, indent=1) + "\n")
    print(f"    asked {asked:,} tiles; {got.most_common(40)}", flush=True)


OUT = ROOT / "web" / "data" / "game" / "road-surface"
CELL = 0.04  # degrees
KIND = {"object--manhole": 0, "object--catch-basin": 1, "marking--discrete--crosswalk-zebra": 2, "marking--discrete--stop-line": 3,
        **{f"marking--discrete--arrow--{v}": 4 + i for i, v in enumerate(("straight", "left", "right", "split-left-or-straight", "split-right-or-straight", "split-left-or-right", "u-turn"))}}  # (4 on: world/lane_marks.js ARROWS)
OLD, NEW = 2019, 2021  # a thing seen last before OLD goes when photos from NEW on show something else within 15 m of it


def build(raw=RAW, out=OUT):
    """One small file a cell: {"at": [lon, lat], "points": [[kind, east, north, year seen last], …]}, places in 1e-6 degrees from `at`."""
    year = lambda ms: dt.datetime.fromtimestamp(ms / 1000, dt.timezone.utc).year if ms else 0  # noqa: E731
    rows, new, gone = [], {}, 0
    for p in sorted(raw.glob("z14_*.json")):
        for v, lon, lat, first, last in json.loads(p.read_text()):
            if year(last or first) >= NEW:
                new.setdefault((round(lon / 15e-5), round(lat / 15e-5)), []).append((lon, lat))
            if v in KIND:
                rows.append((KIND[v], lon, lat, last or first or 0))
    rows.sort(key=lambda r: (-r[3], r[1], r[2]))
    seen, cells = {}, {}
    for k, lon, lat, last in rows:  # (one thing found twice: the newest sighting)
        if year(last) < OLD and any((lon - x) ** 2 + (lat - y) ** 2 < 13.5e-5 ** 2 for i in (-1, 0, 1) for j in (-1, 0, 1) for x, y in new.get((round(lon / 15e-5) + i, round(lat / 15e-5) + j), ())):
            gone += 1
            continue
        a, b = round(lon * 1e5 / 2), round(lat * 1e5 / 2)
        if any((lon - x) ** 2 + (lat - y) ** 2 < (1.5 / 111_000) ** 2 for i in (-1, 0, 1) for j in (-1, 0, 1) for x, y in seen.get((k, a + i, b + j), ())):
            continue
        seen.setdefault((k, a, b), []).append((lon, lat))
        c = int(lon / CELL), int(lat / CELL)
        cells.setdefault(c, []).append([k, round((lon - c[0] * CELL) * 1e6), round((lat - c[1] * CELL) * 1e6), year(last)])
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.json.gz"):
        old.unlink()
    size = 0
    for (a, b), pts in sorted(cells.items()):
        blob = gzip.compress(json.dumps({"at": [a * CELL, b * CELL], "points": sorted(pts)}, separators=(",", ":")).encode(), 9, mtime=0)
        size = max(size, len(blob))
        (out / f"{a}_{b}.json.gz").write_bytes(blob)
    count = Counter(p[0] for pts in cells.values() for p in pts)
    (out / "index.json").write_text(json.dumps({
        "built": dt.date.today().isoformat(), "sources": ["mapillary_surface"], "cell_deg": CELL, "kinds": ["cover", "inlet", "crossing", "stop line", "arrow straight", "arrow left", "arrow right", "arrow straight or left", "arrow straight or right", "arrow left or right", "arrow u-turn"], "count": [count[k] for k in range(11)], "older_than_newer_photos": gone,
        "license": "ODbL 1.0", "license_url": "https://opendatacommons.org/licenses/odbl/1-0/", "attribution": "Traffic signs and road surface: Mapillary", "mapillary_url": "https://www.mapillary.com",
        "note": "Positions of manhole covers, catch basins, pedestrian crossings, stop lines and lane arrows from Mapillary's map features (no pictures), with the year each was seen last.",
        "cells": [f"{a}_{b}" for a, b in sorted(cells)]}, indent=1) + "\n")
    print(f"    road surface: {dict(count)} in {len(cells)} files, {gone} dropped as gone, the largest {size:,} bytes")


if __name__ == "__main__":
    what = sys.argv[1] if len(sys.argv) > 1 else "build"
    if what == "fetch":
        fetch(*(sys.argv[2:3] or ["towns"]))
    else:
        build()
