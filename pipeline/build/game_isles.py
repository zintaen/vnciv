"""The islands in the lakes and rivers of the role-play's town squares → web/data/game/isles.json {scene id: [ring, …]} (metres in the
scene, [x, y, x, y, …], not closed). The squares' `water` holds outer rings only (game_city.py read), so an island was open water with a
road laid over it. The street tiles have their islands from the same outlines (game_streets.py read_water).

    uv run --group h3 python -m pipeline.build.game_isles   # after a build of the squares; prints the counts
"""
from __future__ import annotations

import json
import math

import numpy as np

from . import game_city as G
from . import game_streets as S

OUT = G.ROOT / "web" / "data" / "game" / "isles.json"
MIN_M2, MIN_W = 30, 3.0  # (a smaller one is a rock or a fountain's foot, a narrower one a jetty: the shore's own cut is 4 m)


def isles(c, inner, past=0):
    """One scene (lon, lat, half_m, id) and every inner ring of the country's water → its islands' rings (past, m: those of the strip so wide round the square, cut into its four sides as game_city.py water_past)."""
    kx, ky = G.scene_scale(c["id"], c["lat"])
    x, y, H, out = (inner.lon - c["lon"]) * kx, (inner.lat - c["lat"]) * ky, c["half_m"], []
    B = H + past
    boxes = [(-B, H, B, B), (-B, -B, B, -H), (H, -H, B, H), (-B, -H, -H, H)] if past else [(-H, -H, H, H)]
    near = (np.abs(x) < B) & (np.abs(y) < B)
    for i in sorted(set((np.searchsorted(inner.off, np.flatnonzero(near), "right") - 1).tolist())):
        a, b = inner.off[i], inner.off[i + 1]
        ring = list(zip(x[a:b].tolist(), y[a:b].tolist()))
        for r in (G.clip_box(ring, *q) for q in boxes) if past else [G.clip_ring(ring, H)]:
            r = G.simplify_ring(r, 1.0) if len(r) >= 3 else None
            if r and abs(G.area(r)) >= max(MIN_M2, MIN_W / 2 * sum(math.dist(p, q) for p, q in zip(r, r[1:] + r[:1]))):
                out.append(G.flat(r))
    return out


def build(inner=None):
    man = json.loads((G.ROOT / "web" / "data" / "game" / "manifest.json").read_text())
    if inner is None:
        if not (S.INTERIM / "water.pkl").exists():  # (never made here: with the squares' cells alone it would leave the streets' build without its water)
            raise SystemExit("game_isles: the street tiles' cache of water outlines is absent (game_streets.py read_water makes it)")
        inner = S.read_water(())[1]
    got = {c["id"]: r for c in man["cities"] if c["kind"] != "island" and (r := isles(c, inner))}
    past = {c["id"]: r for c in man["cities"] if c["kind"] != "island" and (r := isles(c, inner, G.EDGE_M))}
    OUT.write_text(json.dumps(dict(version=1, rule="islands (inner rings of water areas) of at least 30 m2 and 3 m wide, clipped to the square (past: to the four sides of the 600 m round it), simplified at 1 m; an islet the map calls a wetland or a sandbank (Lào Cai's in the Red River, way 548984685) is shown as land all year, though high water may cover it: our own choice, no source gives its height",
                                   source="© OpenStreetMap contributors, ODbL 1.0", sources=["h3_osm_vietnam"], scenes=got, past=past), ensure_ascii=False, separators=(",", ":")) + "\n")
    for k, v in got.items():
        print(f"  {k}: {len(v)} islands, {round(sum(abs(G.area(list(zip(r[::2], r[1::2])))) for r in v))} m2")


if __name__ == "__main__":
    build()
