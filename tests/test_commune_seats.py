"""The communes' labels stand on their settlement (pipeline/build/ext_commune_seats.py)."""
import unittest

import numpy as np

from pipeline.build.ext_commune_seats import around, seat


class Seat(unittest.TestCase):
    def test_moves_off_the_lake_only(self):
        g = np.zeros((100, 100), int)
        g[20:23, 30:33] = 9      # a village; the first commune's middle (25, 45) is a lake
        g[70:80, 40:50] = 3      # the second's middle stands in its town
        W = around(g)
        self.assertEqual(W[21, 31], 81)
        arcs = [[10, 5, 70, 0, 0, 40, -70, 0, 0, -40], [10, 55, 70, 0, 0, 40, -70, 0, 0, -40]]
        c = [{"x": 45, "y": 25, "r": [[0]]}, {"x": 45, "y": 75, "r": [[1]]}]
        self.assertEqual(seat(c, arcs, 1, W), 1)
        self.assertLess(abs(c[0]["x"] - 31.5) + abs(c[0]["y"] - 21.5), 2.1)
        self.assertEqual((c[1]["x"], c[1]["y"]), (45, 75))
        self.assertEqual(seat(c[:1], arcs, 1, W * 0, np.array([[70, 20], [50, 22], [45, 60]])), 1)  # no house known: the nearest village inside
        self.assertEqual((c[0]["x"], c[0]["y"]), (50, 22))


if __name__ == "__main__":
    unittest.main()
