"""water2d.json (pipeline/build/ext_water2d.py): coast kinds, lagoons, river widths; and the builder's pure rules."""
import gzip
import json
import unittest
from pathlib import Path

from pipeline.build.ext_water2d import KINDS, fallback_kind, kind_of, width_along

ROOT = Path(__file__).resolve().parent.parent
F = ROOT / "web" / "data" / "water2d.json"


class Rules(unittest.TestCase):
    def test_kind_of(self):
        k = lambda **t: KINDS[kind_of(t)] if kind_of(t) is not None else None
        self.assertEqual(k(natural="beach"), "sand")
        self.assertEqual(k(natural="beach", surface="pebblestone"), "pebble")
        self.assertEqual(k(natural="sand"), "dune")
        self.assertEqual(k(natural="cliff"), "rock")
        self.assertEqual(k(natural="wetland", wetland="mangrove"), "mangrove")
        self.assertEqual(k(natural="wetland", wetland="tidalflat"), "mud")
        self.assertEqual(k(man_made="breakwater"), "built")
        self.assertIsNone(k(man_made="pier"))  # piers stand out from the shore
        self.assertIsNone(k(natural="wood"))

    def test_fallback(self):
        wd = {"relief": [0, 1, 0, 0, 0], "elev": [2, 300, 5, 1, 3], "cover": [7, 1, 4, 8, 9],
              "pct": {"wetland": [0, 0, 0, 40, 0], "developed": [0, 0, 0, 0, 80]}}
        got = [KINDS[fallback_kind(i, wd, {0: 500})] for i in range(5)]
        self.assertEqual(got, ["mangrove", "rock", "dune", "mud", "built"])
        self.assertEqual(KINDS[fallback_kind(0, wd, {})], "sand")

    def test_width_along(self):
        wet = lambda x, y: 3.0 <= x < 5.0  # a 2-unit (400 m) river crossing the x axis
        self.assertAlmostEqual(width_along(wet, 0.0, 0.0, 1.0, 0.0, 0.25, 5.0, 15.0), 2.0)
        self.assertIsNone(width_along(wet, 0.0, 0.0, 0.0, 1.0, 0.25, 5.0, 15.0))


@unittest.skipUnless(F.exists(), "web/data/water2d.json not built")
class Data(unittest.TestCase):
    def setUp(self):
        self.d = json.loads(F.read_text())

    def test_shape_and_sources(self):
        d = self.d
        self.assertEqual(d["kinds"], KINDS)
        self.assertEqual(len(d["coast"]["cells"]), len(d["coast"]["kind"]))
        self.assertTrue(all(0 <= k < len(KINDS) for k in d["coast"]["kind"]))
        self.assertGreater(d["counts"]["coast_osm"], d["counts"]["coast_cells"] // 2)  # mostly from OpenStreetMap
        self.assertGreaterEqual(len({*d["coast"]["kind"]}), 6)  # varied coasts
        for key in ("coast", "lagoons", "rivers", "use"):
            self.assertIn(key, d["rules"])
        self.assertLess(len(gzip.compress(F.read_bytes())), 60 * 1024)

    def test_lagoons_and_rivers(self):
        d = self.d
        names = {o["n"] for o in d["lagoons"]}
        self.assertTrue({"Phá Tam Giang", "Đầm Cầu Hai", "Đầm Thị Nại", "Đầm Ô Loan"} <= names, names)
        world = json.loads((ROOT / "web" / "data" / "world.json").read_text())
        self.assertEqual(len(d["rivers"]), len(world["rivers"]))
        for rv, ws in zip(world["rivers"], d["rivers"]):
            self.assertEqual(len(ws), len(rv["pts"]) // 2)
        widths = {}
        for rv, ws in zip(world["rivers"], d["rivers"]):
            widths.setdefault(rv["name"], []).extend(v for v in ws if v > 0)
        med = lambda n: sorted(widths[n])[len(widths[n]) // 2]
        # the Mekong's branches are wider than the Red River, which is wider than the Thạch Hãn
        self.assertGreater(med("Sông Hậu"), med("Sông Hồng"))
        self.assertGreater(med("Sông Hồng"), med("Sông Thạch Hãn"))


if __name__ == "__main__":
    unittest.main()
