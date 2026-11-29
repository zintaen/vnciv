"""islands2d.json: the true outlines of the small islands, for the 2D map (stream map2d). At the atlas's grid (hexes of
~5 km) an island of a few hundred metres is drawn as one or two hex lobes, a 5 km pill; from the country zoom in the
map draws these outlines over its own small island groups instead (web/js/ext/islands2d).

Source: OpenStreetMap natural=coastline (land on the left of the way): an Overpass extract of every coastline way of
Hoàng Sa and Trường Sa ("map2d_osm_islands", pipeline/sources_map2d.py), plus the Geofabrik Vietnam extract
("h3_osm_vietnam") as the role-play country layer cached it (data/interim/country/osm.pkl, when present). Coastline
ways are joined end to end into rings; a ring is kept when it closes and its area is between MIN_KM2 and MAX_KM2 (the
mainland and the big islands, Phú Quốc, Cát Bà, are drawn well by the grid).
"""
from __future__ import annotations

import math
import pickle

import numpy as np

from ..store import write_web
from ..fetch import ROOT
from .common import World
from .ext_communes import dp

MIN_KM2, MAX_KM2 = 0.0005, 60.0
TOL = 0.05  # Douglas–Peucker tolerance, map units (10 m)
Q = 20      # stored coordinates: integers of map units × Q (1 cm of map unit = 10 m)

RULES = {
    "source": "OpenStreetMap natural=coastline (an Overpass extract of the whole of Hoàng Sa and Trường Sa, and the "
              "Geofabrik Vietnam extract), © OpenStreetMap contributors, ODbL.",
    "selection": f"Coastline ways joined end to end into closed rings; rings of {MIN_KM2} to {MAX_KM2} km² kept (the "
                 "mainland and the big islands are drawn by the map's grid).",
    "geometry": f"Projected to map units, simplified (Douglas–Peucker, {TOL * 200:.0f} m), stored as integers of map "
                f"units × {Q}, delta-encoded.",
    "use": "Drawing only: the island groups the map draws as one to four hexes get their real outlines from the country "
           "zoom in. Numbers (province, area) never come from this drawing.",
}


def _osm_coast(files):
    import osmium
    out = []
    for f in files:
        for o in osmium.FileProcessor(str(f)).with_locations():
            if o.is_way() and o.tags.get("natural") == "coastline":
                ll = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
                if len(ll) >= 2:
                    out.append(ll)
    return out


def coast_ways():
    """Coastline ways (lists of lon/lat): the archipelagos' Overpass extract (map2d_osm_islands), plus the role-play
    country layer's cached read of the Geofabrik extract when it is there. Ways repeated in both join as duplicates
    and are dropped by rings_of (each way is used once; a duplicate ring is removed by its key)."""
    ways = _osm_coast(sorted((ROOT / "data" / "raw" / "map2d_osm_islands").glob("*.osm")))
    srcs = ["map2d_osm_islands"]
    cache = ROOT / "data" / "interim" / "country" / "osm.pkl"
    if cache.exists():
        d = pickle.loads(cache.read_bytes())
        ways += [l[3] for l in d["lines"] if l[0] == 5]
        srcs.append("h3_osm_vietnam")
    return ways, srcs


def rings_of(ways):
    """Join ways sharing end points into closed rings (open chains are dropped). Pure: tests/test_islands2d.py."""
    key = lambda p: (round(p[0], 7), round(p[1], 7))
    starts = {}
    for k, w in enumerate(ways):
        starts.setdefault(key(w[0]), []).append(k)
    used, rings = set(), []
    for k, w in enumerate(ways):
        if k in used:
            continue
        used.add(k)
        ring = list(w)
        while key(ring[-1]) != key(ring[0]):
            nxt = next((j for j in starts.get(key(ring[-1]), []) if j not in used), None)
            if nxt is None:
                break
            used.add(nxt)
            ring += ways[nxt][1:]
        if key(ring[-1]) == key(ring[0]) and len(ring) >= 4:
            rings.append(ring)
    # the same island read from two extracts: keep one (same vertex set)
    seen, out = set(), []
    for r in rings:
        k = frozenset(key(p) for p in r)
        if k not in seen:
            seen.add(k)
            out.append(r)
    return out


def area(xy):
    x, y = xy[:, 0], xy[:, 1]
    return 0.5 * abs(float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))))


def build():
    W = World()
    ways, srcs = coast_ways()
    rings = rings_of(ways)
    out, kept = [], 0
    for r in rings:
        xy = np.array([W.proj(lon, lat) for lon, lat in r], dtype=np.float64)
        km2 = area(xy) * 0.04  # (map unit = 0.2 km)
        if not (MIN_KM2 <= km2 <= MAX_KM2):
            continue
        keep = dp(xy, TOL)
        if len(keep) < 4:
            keep = list(range(0, len(xy), max(1, len(xy) // 4)))[:4] + [len(xy) - 1]
        q = np.round(xy[keep] * Q).astype(np.int64)
        d = np.diff(q, axis=0, prepend=np.zeros((1, 2), np.int64))
        out.append({"a": round(km2, 4), "p": d.ravel().tolist()})
        kept += 1
    out.sort(key=lambda o: -o["a"])
    doc = {"version": 1, "q": Q, "rules": RULES, "sources": srcs, "islands": out}
    write_web("islands2d.json", doc)
    print(f"    islands2d: {len(rings):,} closed coastline rings, {kept:,} kept, {sum(len(o['p']) // 2 for o in out):,} vertices")


if __name__ == "__main__":
    build()
