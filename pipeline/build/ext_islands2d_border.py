"""border2d_100.json, border2d_10.json: the national land border and the 34 provinces' borders at the zooms where the
2D map draws the OSM coast (ext/islands2d: from COAST_RPX the 100 m level, from FINE_RPX the 10 m one), so the line the
map draws and the land it clips to it are one geometry (owner 2026-12-03, Trảng Bàng: the 0.3 km border of
admin_geo.json read as a zig-zag up close, and the land's fill followed the 5 km hexes, not the line).

Source: OCHA COD-AB admin 1 of 2025 (the 34), the same rings as admin_geo.json (ext_basemap), not simplified past each
level's tolerance. The mainland's outer ring is joined from the arcs only one province uses; a stretch of it is land
border where it lies more than COAST_KM from the OSM coast (coast2d_10.json, ext_islands2d: built first) and within
FOREIGN_HEXES hexes of a hex the grid gives to a neighbour. The rest of the ring (the coast) is kept coarse: it only closes the polygon
(the map clips the land to it near the land border, never at the coast).
"""
from __future__ import annotations

import json

import numpy as np

from ..store import WEB, load_web, write_web
from .common import World
from .ext_basemap import HDX25, units_of
from .ext_communes import build_topology, dp
from .world import _key

COAST_KM = 1.0
# file suffix → Douglas–Peucker tolerance (map units) of the land border, the provinces' borders and the closing coast
LEVELS = {"100": (0.5, 0.5, 5.0), "10": (0.05, 0.15, 5.0)}
Q = 20      # stored coordinates: integers of map units × Q
MIN_RUN = 12  # a land-border stretch of fewer points is coast (an estuary mouth the OSM coast goes up)
FOREIGN = -2
FOREIGN_HEXES = 3

RULES = {
    "source": "OCHA COD-AB admin 1 valid from 25 September 2025 (the 34 provinces); the OSM coast (coast2d_10.json) "
              "only to tell the land border from the coast.",
    "geometry": "ring: the mainland's outer ring (the arcs one province uses, joined), delta-encoded integers of map "
                f"units × {Q}; land: [first, last] point index ranges of the ring that are land border (more than "
                f"{COAST_KM} km from the OSM coast, within {FOREIGN_HEXES} hexes of a neighbour's hex; the longest such run only: the land border is one line), simplified (Douglas–Peucker) at the "
                "level's land tolerance, the rest at its coast tolerance; inner: the provinces' shared borders at the "
                "level's inner tolerance.",
    "use": "Drawing only: the border lines from the coast zoom in, and the land fill clipped to the land border. The "
           "province of a place is still the hex grid's.",
}


def _mainland_ring(units, arcs, refs):
    """The arcs one unit uses, oriented as that unit's ring runs and joined end to end; the longest cycle."""
    use = {}
    for r in refs:
        for ring in r:
            for a in ring:
                k = a if a >= 0 else ~a
                use[k] = use.get(k, 0) + 1
    nxt = {}
    for r in refs:
        for ring in r:
            for a in ring:
                k = a if a >= 0 else ~a
                if use[k] != 1:
                    continue
                seq = arcs[k] if a >= 0 else arcs[k][::-1]
                if seq[0] != seq[-1]:
                    nxt[seq[0]] = seq
    best, seen = [], set()
    for v0 in list(nxt):
        if v0 in seen:
            continue
        cyc, v = [], v0
        while v in nxt and v not in seen:
            seen.add(v)
            seq = nxt[v]
            cyc += seq[:-1]
            v = seq[-1]
        if v == v0 and len(cyc) > len(best):
            best = cyc
    inner = [arcs[k] for k, n in use.items() if n > 1]
    return best, inner


def _coast_cells(scale=5.0):
    d = json.loads((WEB / "coast2d_10.json").read_text())
    q = d.get("q", 20)
    out = set()
    for ch in d["chains"]:
        p = np.cumsum(np.array(ch["p"], dtype=np.float64).reshape(-1, 2), 0) / q
        out.update(map(tuple, np.floor(p / scale).astype(np.int64).tolist()))
    return out


def land_flags(W, xy, owner):
    """Per point of the ring: land border (True) or coast. Pure but for W.grid and owner."""
    cells, R = _coast_cells(), W.grid.radius
    near = lambda x, y: any((int(x // 5) + i, int(y // 5) + j) in cells for i in (-1, 0, 1) for j in (-1, 0, 1))
    ring8 = [(np.cos(a), np.sin(a)) for a in np.arange(8) * np.pi / 4]
    def foreign(x, y):  # (a neighbour's hex within FOREIGN_HEXES hexes: the grid's Natural Earth border can be a hex off)
        for dx, dy in [(0, 0)] + [(u * r * R, v * r * R) for r in (1, 2, FOREIGN_HEXES) for u, v in ring8]:
            c = W.grid.cell_at(float(x + dx), float(y + dy))
            if c >= 0 and owner[c] == FOREIGN:
                return True
        return False
    f = np.array([not near(x, y) and foreign(x, y) for x, y in xy])
    # runs shorter than MIN_RUN points go to the coast, gaps shorter than MIN_RUN in a land run stay land
    for want in (True, False):
        k = 0
        while k < len(f):
            if f[k] != want:
                k += 1
                continue
            e = k
            while e + 1 < len(f) and f[e + 1] == want:
                e += 1
            if e - k + 1 < MIN_RUN and k > 0 and e < len(f) - 1:
                f[k:e + 1] = not want
            k = e + 1
    # the mainland's land border is one line, Hà Tiên to Móng Cái: every other run is coast (the estuary south of Móng
    # Cái: four runs of the admin ring 1-2 km from the OSM coast and near China's hexes were drawn as the national
    # border on Vietnamese land, with China's ground painted beyond them)
    runs, k = [], 0
    while k < len(f):
        e = k
        while e + 1 < len(f) and f[e + 1] == f[k]:
            e += 1
        if f[k]:
            runs.append((e - k + 1, k, e))
        k = e + 1
    for _, k, e in sorted(runs)[:-1]:
        f[k:e + 1] = False
    return f


def encode(xy):
    q = np.round(np.asarray(xy) * Q).astype(np.int64)
    return np.diff(q, axis=0, prepend=np.zeros((1, 2), np.int64)).ravel().tolist()


def build():
    W = World()
    wj = load_web("world.json")
    states = {_key(s["name"]): k for k, s in enumerate(wj["states"])}
    units = units_of(HDX25, states)
    arcs, refs = build_topology(units)
    ring, inner = _mainland_ring(units, arcs, refs)
    pt = lambda v: W.proj(v // 10_000_000 / 100_000, v % 10_000_000 / 100_000)
    xy = np.array([pt(v) for v in ring])
    flags = land_flags(W, xy, wj["owner"])
    # start the ring at a coast point so no land run wraps round its end
    s0 = int(np.argmin(flags)) if not flags.all() else 0
    xy, flags = np.roll(xy, -s0, axis=0), np.roll(flags, -s0)
    xy, flags = np.vstack([xy, xy[:1]]), np.append(flags, flags[0])
    runs, k = [], 0
    while k < len(xy) - 1:
        e = k
        while e + 1 < len(xy) and flags[e + 1] == flags[k]:
            e += 1
        runs.append((k, min(e + 1, len(xy) - 1), bool(flags[k])))  # (a run ends on the next run's first point)
        k = e + 1
    inner_xy = [np.array([pt(v) for v in a]) for a in inner]
    for suf, (tol_land, tol_inner, tol_coast) in LEVELS.items():
        pts, land = [], []
        for a, b, is_land in runs:
            seg = xy[a:b + 1]
            keep = dp(seg, tol_land if is_land else tol_coast)
            first = len(pts)
            pts += [seg[i] for i in keep[(1 if pts else 0):]]
            if is_land:
                land.append([max(0, first - (1 if first else 0)), len(pts) - 1])
        inn = [encode(a[dp(a, tol_inner)]) for a in inner_xy]
        doc = {"version": 1, "q": Q, "rules": {**RULES, "tolerance": f"land {tol_land * 200:.0f} m, provinces {tol_inner * 200:.0f} m, coast {tol_coast * 200:.0f} m"},
               "sources": ["hdx_cod_ab_vnm", "map2d_osm_islands"], "ring": encode(pts), "land": land, "inner": inn}
        write_web(f"border2d_{suf}.json", doc)
        nl = sum(b - a + 1 for a, b in land)
        print(f"    border2d_{suf}: ring {len(pts):,} points ({len(land)} land-border stretches, {nl:,} points), "
              f"{len(inn)} province borders, {sum(len(a) // 2 for a in inn):,} points")
