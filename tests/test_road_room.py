"""pipeline/build/road_room.py: a small old road goes into its lane where outlines on both sides show one, and only there."""
import math
import unittest
from unittest import mock

import numpy as np

from pipeline.build.game_streets import Lines
from pipeline.build import road_room
from pipeline.build.road_room import HALF, _free, settle, widths


def lines(items):
    L = Lines()
    for pts, attr in items:
        L.add(pts, attr)
    return L.freeze()


def box(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


class Room(unittest.TestCase):
    def run_one(self, houses, seen=None, highway="residential", fresh=(), refs=(1, 2, 3), scenes=(), ms=()):
        ways = [([(0, 0), (50, 0), (100, 0)], (7, {"highway": highway}, list(refs))), ([(100, 0), (100, 50)], (8, {"highway": highway}, [3, 4]))]
        G = dict(hw=lines(ways), bld=lines([(h, {}) for h in houses]), ms=lines([(h, {}) for h in ms]), gob=Lines().freeze())
        for k in ("hw", "bld", "ms", "gob"):
            G[k + "_x"], G[k + "_y"] = G[k].lon, G[k].lat
            G[k + "_ras"], G[k + "_gone"] = np.full(len(G[k].off) - 1, 3.0), np.zeros(len(G[k].off) - 1, bool)
        out, n, moved = settle(G, lambda t: t["highway"] != "primary", set(), np.array(sorted(fresh), np.int64), 1.0, seen or (lambda x, y: abs(y) < .6), scenes)
        self.G = G
        a, b = G["hw"].off[:2]
        P = list(zip(G["hw_x"][a:b].tolist(), G["hw_y"][a:b].tolist()))
        self.assertEqual(len(P), len(G["hw"].attr[0][2]))
        E = np.array([[*p, *q, i] for i, h in enumerate(houses) for p, q in zip(h, h[1:] + h[:1])], float)
        return P, G["hw"].attr[0][2], n, E

    def test_one_lane(self):
        lane = [box(35, -.5, 65, 2.5), box(35, 3, 65, 12), box(35, -12, 65, -2.5)]  # (over the middle point; houses on both sides of a strip 2 m wide below)
        P, refs, n, E = self.run_one(lane)
        self.assertEqual(n, {"lane": 1})
        self.assertTrue(_free(P, E, HALF - .1))
        self.assertEqual((P[0], P[-1], refs[0], refs[-1]), ((0, 0), (100, 0), 1, 3))
        self.assertAlmostEqual(min(p[1] for p in P), -1.5, delta=.6)
        turns = [abs((math.atan2(c[1] - b[1], c[0] - b[0]) - math.atan2(b[1] - a[1], b[0] - a[0]))) for a, b, c in zip(P, P[1:], P[2:])]
        self.assertLess(max(turns), math.radians(15))  # (it glides into its lane, no kink round the house's corner)

        # (a long road's far houses are not looked at for this stretch: that took over 16 GB in one square)
        far = [box(65 + 20 * k, 20, 80 + 20 * k, 30) for k in range(3, 6)]
        with mock.patch.object(road_room, "_clear", wraps=road_room._clear) as clear:
            self.assertEqual(self.run_one(lane + far)[0], P)
        self.assertEqual({len(c.args[2]) for c in clear.call_args_list}, {4 * len(lane)})

        for seen, want in ((lambda x, y: (y > -1) & (x > 35) & (x < 65), "lane"), (lambda x, y: y > -9, "no one lane"), (lambda x, y: y > 9, "no one lane"), (lambda x, y: y > 1e9, "no one lane")):  # (the raster has the last word; the last: no picture on file)
            self.assertEqual(self.run_one(lane, seen)[2], {want: 1})

    def test_still_at_a_scenes_edge(self):
        lane = [box(35, -.5, 65, 2.5), box(35, 3, 65, 12), box(35, -12, 65, -2.5)]
        for edge, want in ((80, "scene edge"), (5, "scene edge"), (200, "lane")):  # (a scene square's side at x = edge)
            P, _, n, _ = self.run_one(lane, scenes=[(edge + 1000, 0, 1000)])
            self.assertEqual(n, {want: 1}, edge)
            self.assertEqual(P == [(0, 0), (50, 0), (100, 0)], want == "scene edge", edge)

    def test_weak_evidence_and_the_limit(self):
        same = [(0, 0), (50, 0), (100, 0)]
        sides = [box(35, 3, 65, 12), box(35, -12, 65, -2.5)]
        hut = box(45, -.5, 55, 2.5)  # (30 m2)
        P, _, n, _ = self.run_one([hut, *sides])
        self.assertEqual((P, n), (same, {"weak evidence": 1}))  # (one source, small: the house gives way)
        P, _, n, _ = self.run_one([hut, *sides], ms=[hut])
        self.assertEqual(n, {"lane": 2})  # (two sources show it: each outline is counted)
        self.assertNotEqual(P, same)
        far = [box(35, -5.5, 65, 5.5), box(35, 5.7, 65, 12), box(35, -16, 65, -7.7)]  # (the free strip is 6.6 m away: over MOST)
        self.assertEqual(self.run_one(far)[2], {"no one lane": 1})

    def test_who_is_right(self):
        same = [(0, 0), (50, 0), (100, 0)]
        for want, kw in (("main road", dict(highway="primary")), ("newer road", dict(fresh=[2])),
                         ("no one lane", dict(houses=[box(20, -1, 40, 2.5), box(20, -9, 40, -1.5), box(20, 3, 40, 12)])), ("no one lane", dict(houses=[box(80, -2, 99, 2)])), ("no one lane", dict(houses=[box(35, -1, 65, 2.5)])), ("no one lane", dict(houses=[box(35, -1, 65, 2.5), box(35, -12, 65, -5), box(35, 6, 65, 12)])), (None, dict(houses=[box(20, -1, 40, 6)]))):
            P, _, n, _ = self.run_one(**{"houses": [box(20, -1, 40, 2.5)], **kw})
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
