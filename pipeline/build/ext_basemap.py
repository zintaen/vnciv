"""admin_geo.json: the real outlines of the 34 provinces and the 63 former provinces, for the seamless 2D map (phase K):
province borders, theme (lens) fills and the selection outline drawn on real boundaries instead of hex edges.

Sources are the map's own outline sources (pipeline/build/world.py): OCHA COD-AB admin 1 of 2025 for the 34 and the
COD-AB admin 1 of 27 October 2020 for the 63. Borders are stored once per shared stretch (TopoJSON-style arcs, as
communes.json), simplified and quantised; rings east of world.OFFSHORE_LON (reefs and banks round Hoàng Sa and
Trường Sa) are left out, as on the map.
"""
from __future__ import annotations

import numpy as np

from ..store import load_web, write_web
from .common import World
from .ext_communes import build_topology, dp
from .world import HDX20, HDX25, OFFSHORE_LON, _key, official_rings

QV = 100_000  # ext_communes.build_topology snaps to 1e-5°
TOL = 1.5     # Douglas–Peucker tolerance, map units (0.3 km)
Q = 2         # stored coordinates: integers of map units × Q

RULES = {
    "source": "Provinces (34): OCHA COD-AB admin 1 valid from 25 September 2025. Former provinces (63): COD-AB admin 1 "
              "of 27 October 2020. The same outlines the map's provinces are built from (world.json).",
    "geometry": f"Vertices snapped to 1e-5°, borders split where the neighbours change and kept once (arcs), each arc "
                f"simplified (Douglas–Peucker, {TOL * 0.2:.2f} km) with its ends fixed; coordinates in map units × {Q}, "
                f"delta-encoded. Rings east of {OFFSHORE_LON}° E (submerged reefs and banks) are not included.",
    "use": "Drawing only (borders, theme fills, the selected province's outline). The province of a place on the map "
           "is still the hex grid's (world.json owner / county), so numbers never depend on the drawing.",
}


def topo(units, W):
    arcs, refs = build_topology(units)
    enc = []
    for arc in arcs:
        pts = np.array([W.proj(v // 10_000_000 / QV, v % 10_000_000 / QV) for v in arc])
        keep = dp(pts, TOL)
        if arc[0] == arc[-1] and len(keep) < 4:
            far = int(np.argmax(np.hypot(*(pts - pts[0]).T)))
            keep = sorted({0, max(1, far // 2), far, len(pts) - 1}) if far > 1 else list(range(len(pts)))
        q = [(round(pts[i][0] * Q), round(pts[i][1] * Q)) for i in keep]
        q = [p for k, p in enumerate(q) if k == 0 or p != q[k - 1]] or q[:1]
        if len(q) == 1:
            q = q * 2
        flat = [q[0][0], q[0][1]]
        for (x0, y0), (x1, y1) in zip(q, q[1:]):
            flat += [x1 - x0, y1 - y0]
        enc.append(flat)
    return enc, refs


def units_of(src, index_of):
    out = []
    for name, rings in official_rings(src):
        rings = [r for r in rings if len(r) >= 4 and sum(p[0] for p in r) / len(r) <= OFFSHORE_LON]
        k = index_of.get(_key(name))
        assert k is not None, f"admin_geo: no map unit for {name!r}"
        if rings:
            out.append({"i": k, "name": name, "polys": [[r] for r in rings]})
    return out


def build():
    W = World()
    wj = load_web("world.json")
    states = {_key(s["name"]): k for k, s in enumerate(wj["states"])}
    counties = {_key(c["name"]): k for k, c in enumerate(wj["counties"])}
    doc = {"version": 1, "q": Q, "rules": RULES, "sources": ["hdx_cod_ab_vnm", "hdx_cod_ab_vnm_2020"]}
    for level, src, idx in (("34", HDX25, states), ("63", HDX20, counties)):
        units = units_of(src, idx)
        arcs, refs = topo(units, W)
        doc[level] = {"arcs": arcs, "units": [{"i": u["i"], "r": r} for u, r in zip(units, refs)]}
        assert len({u["i"] for u in units}) == int(level), f"admin_geo: {level} level has {len({u['i'] for u in units})} units"
        print(f"    {level}: {len(units)} units, {len(arcs)} arcs, {sum(len(a) // 2 for a in arcs):,} vertices")
    write_web("admin_geo.json", doc)
