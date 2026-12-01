"""Checks on web/data/communes_land.json (pipeline/build/ext_communes_land.py): the map's hex statistics carried onto
each commune, ward and special zone by area-weighted overlap, and each unit's pole of inaccessibility."""
import json
import random
import unittest
from pathlib import Path

from pipeline.build.ext_communes_land import area, clip, decode, polylabel, rings_of, signed_dist

DATA = Path(__file__).resolve().parent.parent / "web" / "data"
P, C = DATA / "communes_land.json", DATA / "communes.json"


class Geometry(unittest.TestCase):
    def test_clip_and_pole(self):
        sq = [(0, 0), (4, 0), (4, 4), (0, 4)]
        self.assertAlmostEqual(area(clip(sq, [(2, -1), (9, -1), (9, 9), (2, 9)])), 8)   # the right half
        self.assertEqual(clip(sq, [(5, 0), (9, 0), (9, 9), (5, 9)]), [])                # no overlap
        x, y = polylabel([[(0, 0), (10, 0), (10, 1), (1, 1), (1, 10), (0, 10)]], 0.05)  # an L: pole in the corner
        self.assertTrue(signed_dist([[(0, 0), (10, 0), (10, 1), (1, 1), (1, 10), (0, 10)]], x, y) > 0.4)


@unittest.skipUnless(P.exists() and C.exists(), "communes_land.json not built")
class File(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d, cls.c = json.loads(P.read_text()), json.loads(C.read_text())

    def test_aligned_with_communes(self):
        self.assertEqual(self.d["ids"], [x["id"] for x in self.c["communes"]])
        self.assertEqual(len(self.d["provinces"]), 34)
        self.assertEqual(self.d["groups"], ["built", "farm", "forest", "open"])

    def test_values(self):
        for px, py, wp, land, wet in self.d["units"]:
            self.assertTrue(land is None or abs(sum(land) - 100) <= 3)
            self.assertTrue(wet is None or 0 <= wet <= 1)
            self.assertTrue(wp is None or wp >= 0)

    def test_poles_inside(self):
        arcs = decode(self.c["arcs"], self.c["q"])
        rows = dict(zip(self.d["ids"], self.d["units"]))
        for x in random.Random(7).sample(self.c["communes"], 300):
            px, py = rows[x["id"]][:2]
            self.assertGreater(signed_dist(rings_of(x["r"], arcs), px, py), -0.06, x["n"])  # (rounded to 0.1 unit)

    def test_hcm_sums(self):
        p = self.d["provinces"]["HCM"]
        self.assertEqual(p["units"], 168)
        self.assertEqual(p["pop"], sum(x["population"] for x in self.c["communes"] if x["p"] == "HCM" and x.get("population") is not None))


if __name__ == "__main__":
    unittest.main()
