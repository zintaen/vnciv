"""No icon or name of a land thing stands on the drawn water (pipeline/build/ext_z_on_land.py), over the published files."""
import unittest

import numpy as np

from pipeline.build import ext_z_on_land as L
from pipeline.store import load_web


class TestOnLand(unittest.TestCase):
    def test_land_things_stand_on_land(self):
        water = L.Water()
        for f, what in L.WHAT.items():
            doc = load_web(f)
            for path, _, _ in what:
                self.assertEqual([r[3] for r in L.off_land(water, doc, path)], [], f"{f} {path}")

    def test_water_and_the_way_to_land(self):
        water = L.Water()
        sea, inland = (4556.0, 8381.2), (4125.0, 1506.7)  # off Côn Đảo, where its park stood; the citadel of Hà Nội
        self.assertEqual(water.wet(np.array([sea, inland])).tolist(), [True, False])
        q = water.land_at(*sea, 100, True)
        self.assertFalse(water.wet(q[None], True)[0])
        self.assertLess(np.hypot(*(q - sea)) / L.M, 1000)


if __name__ == "__main__":
    unittest.main()
