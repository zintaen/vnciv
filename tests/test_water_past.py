"""The ground drawn past each square's edge (game_city.EDGE_M, the scenes' water_out / land_out): no real water lies
there drawn as land. Read from the OSM extract itself, on a 20 m grid; left out: spots within 5 m of a mapped outline
(the drawing is simplified at 1 m and rounded), so what is smaller than a grid cell (400 m²) can slip through. Waterways
mapped as a line only (no water area) are not counted."""
import unittest

import numpy as np

from pipeline.build import game_city as G

STEP, NEAR = 20, 5


def ringed(P, ring, near=0):
    """For the points P: (inside the ring, within `near` m of its outline)."""
    R = np.asarray(ring, float)
    inside, close = np.zeros(len(P), bool), np.zeros(len(P), bool)
    for a, b in zip(R, np.roll(R, -1, 0)):
        lo, hi = np.minimum(a, b) - near, np.maximum(a, b) + near
        cross = (a[1] > P[:, 1]) != (b[1] > P[:, 1])
        if cross.any():
            i = np.flatnonzero(cross)
            inside[i] ^= P[i, 0] < a[0] + (P[i, 1] - a[1]) * (b[0] - a[0]) / (b[1] - a[1])
        if near:
            i = np.flatnonzero((P[:, 0] >= lo[0]) & (P[:, 0] <= hi[0]) & (P[:, 1] >= lo[1]) & (P[:, 1] <= hi[1]))
            if len(i):
                d = b - a
                t = np.clip((P[i] - a) @ d / (d @ d or 1), 0, 1)
                close[i] |= np.hypot(*(P[i] - a - t[:, None] * d).T) <= near
    return inside, close


@unittest.skipUnless(G.PBF.exists() and list((G.ROOT / "web/dev/game").glob("*.pmtiles")), "needs the OSM extract and the local archive")
class PastEdge(unittest.TestCase):
    def test_no_water_drawn_as_land(self):
        scenes = G.present_scenes()
        cl = [c for c in G.city_list() if c["kind"] != "island" and c["id"] in scenes]
        G.centres(cl)
        for c in cl:
            c["kx"], c["ky"] = G.scene_scale(c["id"], c["lat"])
        G.read(cl)
        dry = {}
        for c in cl:
            d, H = scenes[c["id"]], c["half_m"]
            if d["base"] == "sea":
                continue
            B, raw = H + G.EDGE_M, c["raw"]
            P = lambda ll: [((lon - c["lon"]) * c["kx"], (lat - c["lat"]) * c["ky"]) for lon, lat in ll]  # noqa: E731
            areas = [P(ll) for t, ll in raw["areas"] if not (t.get("natural") == "reef" or t.get("leisure") or t.get("landuse"))]
            sea, isles = G.sea_and_isles([p for line in G.chain(raw["coast"]) for p in G.clip_line(P(line), B)], B)
            axis = np.arange(-B + STEP / 2, B, STEP)
            grid = np.array([(x, y) for x in axis for y in axis if H + NEAR < max(abs(x), abs(y))])
            wet, edge = np.zeros(len(grid), bool), np.zeros(len(grid), bool)
            for ring in [r for r in areas + sea if len(r) >= 3]:
                inside, close = ringed(grid, ring, NEAR)
                wet |= inside
                edge |= close
            for ring in isles:
                inside, close = ringed(grid, ring, NEAR)
                wet &= ~inside
                edge |= close
            left = grid[wet & ~edge]
            drawn = np.zeros(len(left), bool)
            for w in d.get("water_out", []):
                drawn |= ringed(left, np.reshape(w, (-1, 2)))[0]
            if (~drawn).any():
                dry[c["id"]] = int((~drawn).sum()) * STEP * STEP
        self.assertEqual(dry, {}, "m² of real water drawn as land past the edge, per square")


if __name__ == "__main__":
    unittest.main()
