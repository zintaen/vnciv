"""filled_land.lifted: old sea bed under a road rises to the dry land's height; without a road, in a pit or at the sea it does not (python3 -m unittest tests.test_filled_land)"""
import unittest

try:
    from pipeline.build.filled_land import lifted
except ImportError:
    lifted = None


@unittest.skipUnless(lifted, "needs the h3 group")
class Lifted(unittest.TestCase):
    def land(self, deep=-30):  # 12 x 12 cells: columns 0-3 dry at +1.5 m, 4-9 old sea bed, 10-11 sea
        H = {(i, j): 15 if i <= 4 else deep for i in range(13) for j in range(13)}
        return H, {(i, j): 0 if i >= 10 else 8 for i in range(12) for j in range(12)}

    def test_rises_with_a_road(self):
        out, low = lifted(*self.land(), {(6, 6): 120})
        self.assertEqual((min(i for i, _ in low), max(i for i, _ in low), len(low)), (5, 9, 60))
        self.assertEqual((out[6, 6], out[10, 6]), (15, 8))  # (the dry land's height; at the sea LOW)

    def test_stays(self):
        self.assertEqual(lifted(*self.land(), {})[0], {})
        self.assertEqual(lifted(*self.land(-200), {(6, 6): 120})[0], {})  # a mine
        H, C = self.land()
        self.assertEqual(lifted(H, {k: 12 if v else 0 for k, v in C.items()}, {(6, 6): 40})[0], {})  # mangrove


if __name__ == "__main__":
    unittest.main()
