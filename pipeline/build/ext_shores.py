"""web/data/shores/<x>_<y>.json: the true shorelines of OpenStreetMap's water areas (rivers, canals, lakes, ponds) and the
streams' own courses, for the 2D map close up (ext/world/built.js), where the country tiles' 100 m water cells and the
100–200 m lines of ext_sacred showed as steps and zig-zags. One file a square of SIDE map units, read when it comes in view.

  {"q": Q, "water": [[ring, …], …], "streams": [line, …]}: integers of 1/Q map unit from the square's corner, delta-encoded.
  "afloat": the middles of the buildings OpenStreetMap maps on those areas (floating villages), one delta-encoded line.
  A water area is clipped to its squares (its islands are its other rings, even-odd).
Rules: natural=water / waterway=riverbank areas of MIN_M2 or more, simplified at TOL_M; waterway=stream lines, joined end to end
where only two meet, at the same tolerance, shorter than MIN_STREAM_M left out.
"""
from __future__ import annotations

import json
from collections import defaultdict

import numpy as np

from ..fetch import ROOT
from .common import World
from .ext_communes import dp
from .game_country import read_osm as country_osm
from .ext_water2d import PBF_DIR, ring_area

SIDE, Q = 256, 40  # map units a square (z6 of the country tiles, 51 km); 5 m a step
TOL_M, MIN_M2, MIN_STREAM_M = 7.0, 4000, 300
OUT = ROOT / "web" / "data" / "shores"


def clip(ring, x0, y0, x1, y1):
    """The ring (n, 2) cut to the box, Sutherland–Hodgman (a filled shape: edges along the box are harmless)."""
    pts = [tuple(p) for p in ring]
    for axis, lim, keep_more in ((0, x0, True), (0, x1, False), (1, y0, True), (1, y1, False)):
        inside = (lambda p: p[axis] >= lim) if keep_more else (lambda p: p[axis] <= lim)
        out = []
        for a, b in zip(pts[-1:] + pts[:-1], pts):
            if inside(a) != inside(b):
                t = (lim - a[axis]) / (b[axis] - a[axis])
                out.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
            if inside(b):
                out.append(b)
        pts = out
        if not pts:
            return None
    return np.array(pts)


def enc(xy, x0, y0):
    q = np.round((xy - (x0, y0)) * Q).astype(np.int64)
    d = np.diff(q, axis=0, prepend=np.zeros((1, 2), np.int64))
    d = d[np.r_[True, (d[1:] != 0).any(axis=1)]]
    return d.ravel().tolist()


def join(lines):
    """Lines [(first node, last node, (n, 2))] chained where exactly two ends meet."""
    ends = defaultdict(list)
    for i, (a, b, _) in enumerate(lines):
        ends[a].append(i)
        ends[b].append(i)
    used, out = set(), []

    def follow(i, node, parts, front):
        while len(ends[node]) == 2:
            j = next((k for k in ends[node] if k != i), None)
            if j is None or j in used:
                return
            used.add(j)
            a, b, xy = lines[j]
            far = b if a == node else a
            piece = xy if (a == node) != front else xy[::-1]
            parts.insert(0, piece[:-1]) if front else parts.append(piece[1:])
            i, node = j, far

    for i, (a, b, xy) in enumerate(lines):
        if i in used:
            continue
        used.add(i)
        parts = [xy]
        if a != b:
            follow(i, b, parts, False)
            follow(i, a, parts, True)
        out.append(np.concatenate(parts))
    return out


def on_water(polys, b):
    """The points b (n, 2) inside an area of polys ([outer, *islands] each): a mask."""
    order = np.argsort(b[:, 0])
    xs, hit = b[order, 0], np.zeros(len(b), bool)
    for rings in polys:
        (x0, y0), (x1, y1) = rings[0].min(axis=0), rings[0].max(axis=0)
        i = order[np.searchsorted(xs, x0):np.searchsorted(xs, x1)]
        i = i[(b[i, 1] >= y0) & (b[i, 1] <= y1)]
        if not len(i):
            continue
        odd = np.zeros(len(i), bool)
        for r in rings:
            p, q = r, np.roll(r, -1, axis=0)
            for k in range(0, len(i), 512):  # (points × edges, in pieces)
                px, py = b[i[k:k + 512], 0][:, None], b[i[k:k + 512], 1][:, None]
                up = (p[:, 1] > py) != (q[:, 1] > py)
                with np.errstate(divide="ignore", invalid="ignore"):
                    cx = p[:, 0] + (py - p[:, 1]) * (q[:, 0] - p[:, 0]) / (q[:, 1] - p[:, 1])
                odd[k:k + 512] ^= (up & (px < cx)).sum(axis=1) % 2 == 1
        hit[i[odd]] = True
    return hit


def read_osm(W):
    import osmium
    pbf = sorted(PBF_DIR.glob("*.osm.pbf"))[-1]
    P = lambda nodes: np.array([W.proj(n.lon, n.lat) for n in nodes if n.location.valid()], dtype=np.float64)
    polys, streams = [], []
    fp = osmium.FileProcessor(str(pbf)).with_locations().with_areas(osmium.filter.KeyFilter("natural", "waterway"))
    for o in fp.with_filter(osmium.filter.KeyFilter("natural", "waterway")):
        t = o.tags
        if o.is_area():
            if t.get("natural") == "water" or t.get("waterway") == "riverbank":
                for outer in o.outer_rings():
                    polys.append([P(outer)] + [P(i) for i in o.inner_rings(outer)])
        elif o.is_way() and t.get("waterway") == "stream" and t.get("tunnel") in (None, "no"):
            xy = P(o.nodes)
            if len(xy) >= 2:
                streams.append((o.nodes[0].ref, o.nodes[-1].ref, xy))
    return polys, streams, pbf.name


def once(water):
    """The areas of a square (enc) without the lakes mapped twice, whole and with their islands: the one with the islands stays."""
    pts = [np.array(w[0]).reshape(-1, 2).cumsum(axis=0) for w in water]
    size = [(*p.min(axis=0), *p.max(axis=0), ring_area(p) ** 0.5) for p in pts]
    isles = np.array([z for z, w in zip(size, water) if len(w) > 1]).reshape(-1, 5)
    return [w for z, w in zip(size, water) if len(w) > 1 or not len(isles) or (np.abs(isles - z).max(axis=1) > 3).all()]


def build():
    if not PBF_DIR.exists():
        print("    shores: no OpenStreetMap extract (data/raw/big/h3_osm_vietnam): skipped")
        return
    W = World()
    polys, streams, pbf = read_osm(W)
    tol, unit2 = TOL_M / 200, 40000.0
    T = defaultdict(lambda: {"water": [], "streams": [], "afloat": []})
    for poly in polys:
        if len(poly[0]) < 4 or ring_area(poly[0]) * unit2 < MIN_M2:
            continue
        rings = [r[dp(r, tol)] for k, r in enumerate(poly) if not k or ring_area(r) * unit2 >= 600]
        rings = [r for r in rings if len(r) >= 4]
        if not rings:
            continue
        (ax, ay), (bx, by) = rings[0].min(axis=0), rings[0].max(axis=0)
        for tx in range(int(ax // SIDE), int(bx // SIDE) + 1):
            for ty in range(int(ay // SIDE), int(by // SIDE) + 1):
                box = (tx * SIDE, ty * SIDE, (tx + 1) * SIDE, (ty + 1) * SIDE)
                cut = [c for c in (clip(r, *box) for r in rings) if c is not None and len(c) >= 3]
                if cut:
                    T[tx, ty]["water"].append([enc(c, box[0], box[1]) for c in cut])
    osm = country_osm()["buildings"]
    rafts = np.array([W.proj(lon, lat) for lon, lat in osm[:, :2]])
    rafts = rafts[on_water([p for p in polys if ring_area(p[0]) * unit2 >= MIN_M2], rafts)]
    sq = np.floor(rafts / SIDE).astype(int)
    for t in {tuple(v) for v in sq.tolist()}:
        T[t]["afloat"] = enc(rafts[(sq == t).all(axis=1)], t[0] * SIDE, t[1] * SIDE)
    n = 0
    for xy in join(streams):
        if np.hypot(*np.diff(xy, axis=0).T).sum() * 200 < MIN_STREAM_M:
            continue
        xy = xy[dp(xy, tol)]
        n += 1
        run, at = [xy[0]], None  # (cut where it passes into another square, the crossing segment in both)
        for a, b in zip(xy, xy[1:]):
            at = at or (int(a[0] // SIDE), int(a[1] // SIDE))
            to = (int(b[0] // SIDE), int(b[1] // SIDE))
            run.append(b)
            if to != at:
                T[at]["streams"].append(enc(np.array(run), at[0] * SIDE, at[1] * SIDE))
                run, at = [a, b], to
        T[at]["streams"].append(enc(np.array(run), at[0] * SIDE, at[1] * SIDE))
    OUT.mkdir(parents=True, exist_ok=True)
    for f in OUT.glob("*.json"):
        f.unlink()
    for (x, y), d in sorted(T.items()):
        d["water"] = once(d["water"])
        (OUT / f"{x}_{y}.json").write_text(json.dumps({"q": Q, **d}, separators=(",", ":")))
    (OUT / "index.json").write_text(json.dumps({"version": 1, "side": SIDE, "q": Q, "sources": ["h3_osm_vietnam"], "osm_file": pbf, "rule": " ".join(__doc__.split("Rules: ")[1].split()), "tiles": [f"{x}_{y}" for x, y in sorted(T)]}, separators=(",", ":")))
    size = sum(f.stat().st_size for f in OUT.glob("*.json"))
    print(f"    shores: {len(rafts):,} OpenStreetMap buildings on the water")
    print(f"    shores: {sum(len(d['water']) for d in T.values()):,} water pieces, {n:,} streams in {len(T)} squares ({size // 1024:,} kB)")


if __name__ == "__main__":
    build()
