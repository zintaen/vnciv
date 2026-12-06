"""water2d.json (pipeline/build/ext_water2d.py): coast kinds, lagoons, river widths; and the builder's pure rules."""
import gzip
import json
import unittest
from pathlib import Path

from pipeline.build.ext_water2d import KINDS, LAKE_MIN_KM2, LAKES_FILE, areas, fallback_kind, is_lake, kind_of, width_along

import numpy as np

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

    def test_lake_rule(self):
        """Owner, 2026-12-04: lakes, reservoirs and ponds of 0.1 km² and more; no rivers, canals, lagoons or untagged water."""
        self.assertTrue(all(is_lake({"natural": "water", "water": w}) for w in ("lake", "reservoir", "pond")))
        for t in ({"natural": "water"}, {"natural": "water", "water": "river"}, {"natural": "water", "water": "canal"},
                  {"natural": "water", "water": "lagoon"}, {"waterway": "riverbank"}, {"landuse": "reservoir"}):
            self.assertFalse(is_lake(t), t)
        sq = lambda side: np.array([[0, 0], [side, 0], [side, side], [0, side], [0, 0]], float)  # (map units: 200 m)
        big, small = sq(1.6), sq(1.5)  # 0.1024 km², 0.09 km²
        hole = sq(0.5) + 0.5
        got = areas([("a", [[big, hole]]), ("b", [[small]])], LAKE_MIN_KM2)
        self.assertEqual([o["n"] for o in got], ["a"])
        self.assertEqual(len(got[0]["r"]), 2)  # the island stays (a hole)
        # an islet the 20 m tolerance collapses stays too (loop 2D r8: Hoàn Kiếm's Đảo Rùa, ~25 m across); a ring of
        # 18 points on a 25 x 20 m ellipse kept 3 points at 20 m and was dropped
        t = np.linspace(0, 2 * np.pi, 18)
        islet = np.c_[0.8 + 0.0625 * np.cos(t), 0.8 + 0.05 * np.sin(t)]
        self.assertEqual(len(areas([("a", [[big, islet]])], LAKE_MIN_KM2)[0]["r"]), 2)

    def test_width_along(self):
        wet = lambda x, y: 3.0 <= x < 5.0  # a 2-unit (400 m) river crossing the x axis
        self.assertAlmostEqual(width_along(wet, 0.0, 0.0, 1.0, 0.0, 0.25, 5.0, 15.0), 2.0)
        self.assertIsNone(width_along(wet, 0.0, 0.0, 0.0, 1.0, 0.25, 5.0, 15.0))
        # a tributary's normal along a wider river's channel (Nậm Thi at Lào Cai read the Hồng lengthwise, 450 m): the
        # narrowest crossing is the channel's width, not the normal's 15-unit run
        self.assertAlmostEqual(width_along(wet, 4.0, 0.0, 0.0, 1.0, 0.25, 5.0, 15.0), 2.0)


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
        # no vertex reads a width 2.5x the widest within two vertices of it: such a spike was the water the river
        # joins or runs along, measured lengthwise (Nậm Thi 450 m at Lào Cai drew a filled triangle; 14 such, now 0)
        spikes = [(rv["name"], k, v) for rv, ws in zip(world["rivers"], d["rivers"]) for k, v in enumerate(ws)
                  if v > 0 and (nb := [x for x in ws[max(0, k - 2):k] + ws[k + 1:k + 3] if x > 0]) and v > 2.5 * max(nb)]
        self.assertEqual(spikes, [])


@unittest.skipUnless(LAKES_FILE.exists(), "web/assets/map/lakes2d.json.gz not built nor pulled (tools/store.py pull --web)")
class Lakes(unittest.TestCase):
    def test_lakes(self):
        d = json.loads(gzip.decompress(LAKES_FILE.read_bytes()))
        self.assertIn("water=lake/reservoir/pond", d["rule"])
        self.assertTrue(all(o["a"] >= LAKE_MIN_KM2 for o in d["lakes"]))
        names = {o["n"] for o in d["lakes"]}
        self.assertTrue({"Hồ Tây", "Hồ Hoàn Kiếm", "Hồ Trị An", "Hồ Dầu Tiếng", "Hồ Thác Bà"} <= names)
        self.assertGreater(len(d["lakes"]), 1000)


if __name__ == "__main__":
    unittest.main()
