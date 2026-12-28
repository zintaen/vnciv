"""pipeline/build/road_room.py: a small old road goes into its lane where outlines on both sides show one, and only there."""
import math
import unittest

import numpy as np

from pipeline.build.game_streets import Lines
from pipeline.build.road_room import HALF, _free, settle, widths


def lines(items):
    L = Lines()
    for pts, attr in items:
        L.add(pts, attr)
    return L.freeze()


def box(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


class Room(unittest.TestCase):
    def run_one(self, houses, seen=None, highway="residential", fresh=(), refs=(1, 2, 3)):
        ways = [([(0, 0), (50, 0), (100, 0)], (7, {"highway": highway}, list(refs))), ([(100, 0), (100, 50)], (8, {"highway": highway}, [3, 4]))]
        G = dict(hw=lines(ways), bld=lines([(h, {}) for h in houses]), ms=Lines().freeze(), gob=Lines().freeze())
        for k in ("hw", "bld", "ms", "gob"):
            G[k + "_x"], G[k + "_y"] = G[k].lon, G[k].lat
            G[k + "_ras"], G[k + "_gone"] = np.full(len(G[k].off) - 1, 3.0), np.zeros(len(G[k].off) - 1, bool)
        out, n, moved = settle(G, lambda t: t["highway"] != "primary", set(), np.array(sorted(fresh), np.int64), 1.0, seen)
        self.G = G
        a, b = G["hw"].off[:2]
        P = list(zip(G["hw_x"][a:b].tolist(), G["hw_y"][a:b].tolist()))
        self.assertEqual(len(P), len(G["hw"].attr[0][2]))
        E = np.array([[*p, *q, i] for i, h in enumerate(houses) for p, q in zip(h, h[1:] + h[:1])], float)
        return P, G["hw"].attr[0][2], n, E

    def test_one_lane(self):
        lane = [box(35, -1, 65, 2.5), box(35, 3, 65, 12), box(35, -12, 65, -5)]  # (over the middle point; houses on both sides of a strip 4 m wide below)
        P, refs, n, E = self.run_one(lane)
        self.assertEqual(n, {"lane": 1})
        self.assertTrue(_free(P, E, HALF - .1))
        self.assertEqual((P[0], P[-1], refs[0], refs[-1]), ((0, 0), (100, 0), 1, 3))
        self.assertAlmostEqual(min(p[1] for p in P), -3, delta=.6)
        turns = [abs((math.atan2(c[1] - b[1], c[0] - b[0]) - math.atan2(b[1] - a[1], b[0] - a[0]))) for a, b, c in zip(P, P[1:], P[2:])]
        self.assertLess(max(turns), math.radians(15))  # (it glides into its lane, no kink round the house's corner)

        for seen, want in ((lambda x, y: (y > -1) & (x > 35) & (x < 65), "lane"), (lambda x, y: y > -9, "no one lane"), (lambda x, y: y > 9, "no one lane")):  # (the raster has the last word)
            self.assertEqual(self.run_one(lane, seen)[2], {want: 1})

    def test_who_is_right(self):
        same = [(0, 0), (50, 0), (100, 0)]
        for want, kw in (("main road", dict(highway="primary")), ("newer road", dict(fresh=[2])),
                         ("no one lane", dict(houses=[box(20, -1, 30, 2.5), box(20, -9, 30, -1.5), box(20, 3, 30, 12)])), ("no one lane", dict(houses=[box(94, -1, 99, 1)])), ("no one lane", dict(houses=[box(35, -1, 65, 2.5)])), ("no one lane", dict(houses=[box(35, -1, 65, 2.5), box(35, -12, 65, -5), box(35, 6, 65, 12)])), (None, dict(houses=[box(20, -1, 30, 6)]))):
            P, _, n, _ = self.run_one(**{"houses": [box(20, -1, 30, 2.5)], **kw})
            self.assertEqual((P, n), (same, {want: 1} if want else {}), want)

    def test_one_width_for_the_whole_road(self):
        rows = [box(x, y, x + 9, y + 8) for x in range(0, 100, 10) for y in (2, -10)]  # (a hẻm 4 m wide between two rows)
        for dense, want in ((1, 0 | 0 << 1 | 30 << 3), (1e9, 1 | 1 << 1 | 30 << 3)):
            self.G = None
            self.run_one(rows)
            self.assertEqual(widths(self.G, 1.0, lambda t: 4, dense, dense)[0], want)


if __name__ == "__main__":
    unittest.main()


def test_a_lane_is_its_share_of_the_road_as_drawn():
    from pipeline.build.game_streets import way_width
    assert way_width(1 | 1 << 1 | 25 << 3, 4) == 2.5 and way_width(1, 4) == 5.5 and way_width(0, 2) == 0
