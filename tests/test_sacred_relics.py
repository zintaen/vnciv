"""Checks on sacred_relics.json (stream N4 "sacred"): national relics by province, placed rows on the map, the special
relics and festivals that relics.json / geo.json leave unplaced, rules and sources."""
import gzip
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "web" / "data"


def load(name):
    p = DATA / f"{name}.json"
    return json.loads(p.read_text()) if p.exists() else None


class TestSacredRelics(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d, cls.world = load("sacred_relics"), load("world")
        if cls.d is None:
            raise unittest.SkipTest("sacred_relics.json not built")

    def test_rows(self):
        d, w = self.d, self.world
        cols = d["cols"]
        self.assertEqual(cols[:4], ["x", "y", "name", "state"])
        self.assertEqual(d["states"], [s["abbr"] for s in w["states"]])
        self.assertGreater(len(d["rows"]), 1500)
        by = {}
        for r in d["rows"]:
            self.assertEqual(len(r), len(cols), r)
            self.assertTrue(r[2], r)
            self.assertTrue(0 <= r[3] < len(d["states"]), r)
            placed_by = r[cols.index("placed_by")]
            if placed_by is None:
                self.assertIsNone(r[0], r)
            else:
                self.assertTrue(0 <= r[0] <= w["width"] and 0 <= r[1] <= w["height"], r)
                by[placed_by] = by.get(placed_by, 0) + 1
            self.assertIn(r[cols.index("special")], (0, 1))
            if r[cols.index("special")]:
                self.assertIn("đặc biệt", r[cols.index("category")].lower(), r)
        c = d["counts"]
        self.assertEqual(c["listed"], len(d["rows"]))
        self.assertEqual(c["placed"] + c["unplaced"], c["listed"])
        self.assertEqual(c["by_placed_by"], by)
        self.assertTrue(set(by) <= {"list", "article", "wikidata", "osm"})
        self.assertEqual(len({r[3] for r in d["rows"]}), len(d["states"]))  # every province has relics

    def test_extra_lists(self):
        d, w = self.d, self.world
        for k in ("special_placed", "festivals_placed"):
            for r in d[k]:
                self.assertEqual(set(r), {"name", "x", "y", "state", "via", "article"})
                self.assertTrue(0 <= r["x"] <= w["width"] and 0 <= r["y"] <= w["height"], r)
                self.assertTrue(0 <= r["state"] < len(d["states"]), r)
        for r in d["special_unplaced"] + d["festivals_unplaced"] + d["festivals_nationwide"]:
            self.assertTrue(r["reason"], r)
        rel, geo = load("relics"), load("geo")
        if rel:  # the special list here covers exactly what relics.json leaves unplaced
            self.assertEqual(sorted(r["name"] for r in d["special_placed"] + d["special_unplaced"]),
                             sorted(r["name"] for r in rel["unplaced"]))
        if geo:
            self.assertEqual(sorted(r["name"] for r in d["festivals_placed"] + d["festivals_unplaced"] +
                                    d["festivals_nationwide"]), sorted(geo["festivals_unplaced"]))
        self.assertIn("Tết Trung Thu", {r["name"] for r in d["festivals_nationwide"]})

    def test_rules_sources_size(self):
        d = self.d
        for k in ("relic", "special_placed", "festivals_placed"):
            self.assertGreater(len(d["rules"][k]), 100)
        self.assertIn("wikipedia_vi_national_relics", d["sources"])
        self.assertTrue(d["vintage"])
        self.assertLess(len(gzip.compress((DATA / "sacred_relics.json").read_bytes())), 1_500_000)


if __name__ == "__main__":
    unittest.main()
