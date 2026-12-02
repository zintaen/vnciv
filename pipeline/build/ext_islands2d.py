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
# the big islands (Phú Quốc, Cát Bà, Cái Bầu, Quan Lạn): their own lazy file, islands2d_big.json, fetched where one is in
# view; the map draws their real outline over the grid's smoothed hex lobes (loop 2D: Phú Quốc read as an oval). The
# mainland is far above BIG_MAX_KM2; a ring whose middle is not on Vietnam's land is left out (the neighbours' islands).
BIG_MAX_KM2 = 5000.0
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


def chains_of(ways):
    """Join ways sharing end points into the longest chains, starting from the ways nothing leads into; closed rings are
    left to rings_of. Pure: tests/test_islands2d.py."""
    key = lambda p: (round(p[0], 7), round(p[1], 7))
    starts, ends = {}, {key(w[-1]) for w in ways}
    for k, w in enumerate(ways):
        starts.setdefault(key(w[0]), []).append(k)
    order = [k for k, w in enumerate(ways) if key(w[0]) not in ends] + list(range(len(ways)))
    used, out = set(), []
    for k in order:
        if k in used:
            continue
        used.add(k)
        c = list(ways[k])
        while (nxt := next((j for j in starts.get(key(c[-1]), []) if j not in used), None)) is not None:
            used.add(nxt)
            c += ways[nxt][1:]
        if key(c[0]) != key(c[-1]):
            out.append(c)
    return out


def _side(W, xy):
    """+1 when the land is on the left of the chain's direction in map units (x right, y as W.proj gives it), -1 on the
    right: the majority of points a quarter hex either side."""
    R, votes = W.grid.radius, 0
    for k in range(1, len(xy) - 1, max(1, len(xy) // 400)):
        t = xy[k + 1] - xy[k - 1]
        n = np.array([-t[1], t[0]]) / (np.hypot(*t) or 1) * 0.25 * R
        for sgn in (1, -1):
            c = W.grid.cell_at(float(xy[k][0] + sgn * n[0]), float(xy[k][1] + sgn * n[1]))
            votes += sgn if c >= 0 and W.land(c) else 0
    return 1 if votes >= 0 else -1


# the mainland coast, OSM, for the 2D map from the zoom where the grid's smoothed coast reads off (loop 2D, owner
# 2026-12-02: the full mainland coast): two levels of simplification, both lazy (ext/islands2d)
COAST_TOLS = {"100": 0.5, "10": 0.05}  # file suffix (m) → Douglas–Peucker tolerance, map units


# a pier's half width, how far it runs past its point, and the farthest point off the coast that gets one, map units
PIER_HW, PIER_OUT, PIER_REACH = 0.6, 0.75, 5.0  # (120 m, 150 m, 1 km)


def inland(xy, p, closed=False):
    """Is p on the land side of the open chain? The chain closed over the top of the map, as the 2D map closes it
    (ext/islands2d/coast.js winding: the land is north and west of the mainland coast); even-odd, a ray to +x. closed:
    xy is an island's ring, p inside it."""
    ring = xy if closed else np.vstack([xy, [[xy[-1, 0], xy[:, 1].min() - 1], [xy[0, 0], xy[:, 1].min() - 1]]])
    a, b = ring, np.roll(ring, -1, axis=0)
    cross = (a[:, 1] > p[1]) != (b[:, 1] > p[1])
    x = a[:, 0] + (p[1] - a[:, 1]) * (b[:, 0] - a[:, 0]) / np.where(b[:, 1] == a[:, 1], 1, b[:, 1] - a[:, 1])
    return bool(np.count_nonzero(cross & (x > p[0])) % 2)


def piers(xy, pts, reach=PIER_REACH, closed=False):
    """The chain with a pier out to each point that falls on its sea side within reach (a seaport area's point off the
    drawn coast: the map never stands a port on the sea, and never moves one, main 2026-12-02): from the nearest point
    of the chain, straight out past the point, as land. Pure: tests/test_islands2d.py."""
    xy = np.asarray(xy, dtype=np.float64)
    for p in np.asarray(pts, dtype=np.float64).reshape(-1, 2):
        if inland(xy, p, closed):
            continue
        a, ab = xy[:-1], np.diff(xy, axis=0)
        t = np.clip(((p - a) * ab).sum(1) / np.maximum((ab * ab).sum(1), 1e-12), 0, 1)
        near = a + ab * t[:, None]
        k = int(np.argmin(((near - p) ** 2).sum(1)))
        P, d = near[k], float(np.hypot(*(p - near[k])))
        if d > reach:
            continue
        u, n = ab[k] / (np.hypot(*ab[k]) or 1), (p - P) / (d or 1)
        L = d + PIER_OUT
        ins = np.array([P - u * PIER_HW, P - u * PIER_HW + n * L, P + u * PIER_HW + n * L, P + u * PIER_HW])
        xy = np.concatenate([xy[: k + 1], ins, xy[k + 1:]])
    return xy


def _seg_dist(xy, p):
    a, ab = xy[:-1], np.diff(xy, axis=0)
    t = np.clip(((p - a) * ab).sum(1) / np.maximum((ab * ab).sum(1), 1e-12), 0, 1)
    return float(np.hypot(*(a + ab * t[:, None] - p).T).min())


def pier_owners(points, pieces, reach=PIER_REACH):
    """{piece index: [points]}: each seaport point that is on no piece's land (pieces: (xy, closed), the mainland chain
    open, the islands closed) goes to the nearest piece, within reach; so a port on an island never gets a pier from the
    mainland nor from an islet beside it. Pure: tests/test_islands2d.py."""
    out = {}
    for p in np.asarray(points, dtype=np.float64).reshape(-1, 2):
        if any(inland(xy, p, closed) for xy, closed in pieces if not closed or (xy.min(0) <= p).all() and (p <= xy.max(0)).all()):
            continue
        d = [_seg_dist(xy, p) for xy, _ in pieces]
        k = int(np.argmin(d))
        if d[k] <= reach:
            out.setdefault(k, []).append((float(p[0]), float(p[1])))
    return out


def _keep_points():
    """The seaports' points (web/data/flows.json, ext_flows: built first): the map's coast must keep them on land."""
    import json
    from ..store import WEB
    f = WEB / "flows.json"
    return [(p["x"], p["y"]) for p in json.loads(f.read_text()).get("ports", [])] if f.exists() else []


def _on_vietnam(W, xy):
    """Does the ring touch Vietnam's land as the grid has it (one of its vertices, or its middle, on a hex the grid gives
    to Vietnam)? (Cát Bà's middle falls on a sea hex; the neighbours' islands touch none.)"""
    pts = list(xy[:: max(1, len(xy) // 64)]) + [xy.mean(0)]
    return any(W.land(W.grid.cell_at(float(x), float(y))) for x, y in pts)


def area(xy):
    x, y = xy[:, 0], xy[:, 1]
    return 0.5 * abs(float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))))


def build():
    W = World()
    ways, srcs = coast_ways()
    rings = rings_of(ways)
    small, bigs = [], []
    for r in rings:
        xy = np.array([W.proj(lon, lat) for lon, lat in r], dtype=np.float64)
        km2 = area(xy) * 0.04  # (map unit = 0.2 km)
        if MIN_KM2 <= km2 <= MAX_KM2:
            small.append((xy, km2))
        elif MAX_KM2 < km2 <= BIG_MAX_KM2 and _on_vietnam(W, xy):
            bigs.append((xy, km2))
    main = [np.array([W.proj(lon, lat) for lon, lat in c], dtype=np.float64) for c in chains_of(ways)]
    main = [xy for xy in main if _on_vietnam(W, xy)]
    pieces = [(xy, False) for xy in main] + [(xy, True) for xy, _ in small + bigs]
    owners = pier_owners(_keep_points(), pieces)
    at = lambda k: owners.get(k, [])  # (the seaport points a piece's pier reaches)
    out = []
    for k, (xy, km2) in enumerate(small, len(main)):
        ix = dp(xy, TOL)
        if len(ix) < 4:
            ix = list(range(0, len(xy), max(1, len(xy) // 4)))[:4] + [len(xy) - 1]
        q = np.round(piers(xy[ix], at(k), closed=True) * Q).astype(np.int64)
        d = np.diff(q, axis=0, prepend=np.zeros((1, 2), np.int64))
        out.append({"a": round(km2, 4), "p": d.ravel().tolist()})
    kept = len(out)
    out.sort(key=lambda o: -o["a"])
    doc = {"version": 1, "q": Q, "rules": RULES, "sources": srcs, "islands": out}
    write_web("islands2d.json", doc)
    big = []
    for k, (xy, km2) in enumerate(bigs, len(main) + len(small)):
        q = np.round(piers(xy[dp(xy, TOL)], at(k), closed=True) * Q).astype(np.int64)
        d = np.diff(q, axis=0, prepend=np.zeros((1, 2), np.int64))
        big.append({"a": round(km2, 2), "p": d.ravel().tolist()})
    big.sort(key=lambda o: -o["a"])
    write_web("islands2d_big.json", {"version": 1, "q": Q, "rules": {**RULES, "selection": f"Coastline rings of {MAX_KM2} to {BIG_MAX_KM2} km² whose middle is on Vietnam's land (the big islands; the small ones are islands2d.json)."}, "sources": srcs, "islands": big})
    for suf, tol in COAST_TOLS.items():
        ch = []
        for k, xy in enumerate(main):
            side = _side(W, xy)
            q = np.round(piers(xy[dp(xy, tol)], at(k)) * Q).astype(np.int64)
            d = np.diff(q, axis=0, prepend=np.zeros((1, 2), np.int64))
            ch.append({"side": side, "p": d.ravel().tolist()})
        write_web(f"coast2d_{suf}.json", {"version": 1, "q": Q, "rules": {**RULES, "selection": "The open coastline chains that touch Vietnam's land: the mainland coast, Hà Tiên to Móng Cái (owner 2026-12-02).", "geometry": f"Projected to map units, simplified (Douglas–Peucker, {tol * 200:.0f} m), integers of map units × {Q}, delta-encoded; side: +1 land on the left of the chain in map units, -1 on the right.", "piers": f"A seaport's point (flows.json) on the sea side of the coast gets a pier out to it, {PIER_HW * 400:.0f} m wide, running {PIER_OUT * 200:.0f} m past it (the map never stands a port on the sea, nor moves one)."}, "sources": srcs, "chains": ch})
        print(f"    coast2d_{suf}: {len(ch)} chains, {sum(len(o['p']) // 2 for o in ch):,} vertices")
    print(f"    islands2d_big: {len(big)} big islands, {sum(len(o['p']) // 2 for o in big):,} vertices")
    print(f"    islands2d: {len(rings):,} closed coastline rings, {kept:,} kept, {sum(len(o['p']) // 2 for o in out):,} vertices")


if __name__ == "__main__":
    build()
