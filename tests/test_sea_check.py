"""Sea or land, square by square (pipeline/build/sea_check.py): a square wholly sea well inside the 2D map's land is a fault."""
import gzip
import json
import unittest

import numpy as np

from pipeline.build.sea_check import FAULT, square

SEA = dict(water=[[-440, -440, 440, -440, 440, 440, -440, 440]])


def tile(T):
    return gzip.compress(json.dumps(T).encode())


class SeaCheck(unittest.TestCase):
    def test_sea_on_the_maps_land_is_a_fault_and_at_sea_is_not(self):
        r = np.array([(0, 0), (40, 0), (40, 40), (0, 40)], float)
        land = [(r, r.min(0), r.max(0), 1600)]
        ashore = square(5, 5, tile({}), tile(SEA), land)
        self.assertEqual((ashore["why"], ashore["flipped"], ashore["listed"]), (FAULT, True, True))
        out = square(20, 5, None, tile(SEA), land)
        self.assertEqual((out["why"], out["listed"]), ("water, as on the 2D map", False))
        lake = square(5, 5, tile(SEA), tile(SEA), land)  # (a lake that was water before is no fault)
        self.assertTrue(lake["why"].startswith("water OpenStreetMap maps"))
        for T in (dict(water=[[-353, 440, -392, 231, -440, 49, -440, 440]]), SEA | dict(land=[[-440, 440, 440, 440, 440, -15, -440, -15]])):
            self.assertNotEqual(square(5, 5, None, tile(T), land)["why"], FAULT)  # (a river's end in a corner; an island in a wide river)


if __name__ == "__main__":
    unittest.main()
