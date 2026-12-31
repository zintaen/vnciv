"""The fall of a street out of the altitudes the cameras noted (pipeline/street/measure/altitude.py)."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline/street/measure"))
from altitude import fall  # noqa: E402


def drive(seq, day, slope, n=20):
    return [(seq, day, i * 14.0, 3 + slope * i * 14) for i in range(n)]


class Slope(unittest.TestCase):
    def test_two_days_that_agree_carry_it(self):
        rows = drive("a", "1", 0.003) + drive("b", "1", 0.003) + drive("c", "2", 0.001) + drive("d", "3", 0.014) + [("e", "4", i * 14.0, 1.0) for i in range(20)]
        self.assertAlmostEqual(fall(rows, 270), 0.002, places=6)

    def test_silent_when_nothing_can_be_said(self):
        self.assertIsNone(fall(drive("a", "1", 0.003) + drive("b", "1", 0.003), 270), "three cameras of one car are one witness")
        self.assertIsNone(fall(drive("a", "1", 0.0) + drive("b", "2", 0.02), 270))
        self.assertIsNone(fall([("a", str(d), i * 14.0, None) for d in "12" for i in range(20)], 270))


if __name__ == "__main__":
    unittest.main()
