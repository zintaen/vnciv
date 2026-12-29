"""Which large roofs of Đà Lạt's plateau are greenhouses (pipeline/build/greenhouses.py)."""
import unittest

import numpy as np

from pipeline.build import greenhouses as G


class Greenhouses(unittest.TestCase):
    def test_large_low_roofs_that_stand_together(self):
        box = lambda x, y, w, h=45, src=G.SRC: [h, src, x, y, x + w, y, x + w, y + 80, x, y + 80]  # noqa: E731
        T = dict(ctx=[0, 6], buildings_ms=[box(-300, 0, 70), box(-200, 0, 70), box(0, 0, 70, 90), box(100, 0, 8), box(200, 0, 70, 45, 3), box(-300, 200, 70), box(300, 0, 70)])
        self.assertEqual(G.rows(T, 1387, 1640, []), [0, 1, 5])  # (not the high one, the small one, the one of a 100 m average, the next square's)
        c = lambda u, v: (1387.5 * G.SIDE + u / G.M, 1640.5 * G.SIDE - v / G.M)  # noqa: E731
        school = np.array([c(-310, 190), c(-200, 190), c(-200, 300), c(-310, 300)])
        self.assertEqual(G.rows(T, 1387, 1640, [school]), [0, 1])
        self.assertEqual(G.rows({**T, "ctx": [0, 1]}, 1387, 1640, []), [])  # (one alone is a hall)
        by_rule = [box(200, 200, 70, 32, 11)]
        self.assertEqual(G.rows(dict(buildings_ms=T["buildings_ms"][:2] + by_rule), 1387, 1640, []), [0, 1, 2])
        self.assertEqual(G.rows(dict(buildings_ms=by_rule * 2), 1387, 1640, []), [])
        self.assertTrue(G.on_plateau(1388, 1639))
        self.assertFalse(G.on_plateau(1378, 1300))
