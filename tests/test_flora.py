"""Invariants of web/data/flora.json (pipeline/build/ext_flora.py, phase N1)."""
import gzip
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web" / "data"


class FloraTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw = (WEB / "flora.json").read_bytes()
        cls.F = json.loads(cls.raw)
        cls.W = json.loads((WEB / "world.json").read_text())

    def test_size_budget(self):
        self.assertLess(len(gzip.compress(self.raw)), 1_500_000)

    def test_sources_registered(self):
        from pipeline import sources
        for ids in self.F["sources"].values():
            for i in ids:
                self.assertIn(i, sources.BY_ID, i)
        for k in self.F["sources"]:
            self.assertGreater(len(self.F["rules"][k]), 40, k)

    def test_forest_official(self):
        P = self.F["provinces"]
        self.assertEqual([p["abbr"] for p in P], [s["abbr"] for s in self.W["states"]])
        for p in P:
            f = p["forest"]
            self.assertAlmostEqual(f["natural"] + f["planted"], f["total"], delta=0.2)
            self.assertTrue(0 <= f["cover"] <= 100)
        nat = self.F["national"]["forest_kha"]
        self.assertAlmostEqual(sum(p["forest"]["total"] for p in P), nat["total"], delta=2)

    def test_cells_valid(self):
        owner = self.W["owner"]
        for k in ("ndvi", "crops", "mangroves", "trees"):
            cells = self.F[k]["cells"]
            self.assertEqual(cells, sorted(set(cells)), k)
            self.assertTrue(all(0 <= c < len(owner) for c in cells), k)
        self.assertTrue(all(owner[c] >= 0 for c in self.F["ndvi"]["cells"]))
        for r in self.F["ndvi"]["m"]:
            self.assertEqual(len(r), 12)
            self.assertTrue(all(v is None or 0 <= v <= 100 for v in r))
        m = self.F["mangroves"]
        self.assertEqual(len(m["ha_1996"]), len(m["cells"]))
        self.assertEqual(len(m["ha_2020"]), len(m["cells"]))

    def test_mangroves_match_gmw_stats(self):
        n = self.F["national"]
        ref = n["mangrove_ha_gmw_country_stats"].get("2020")
        if ref:  # outline clipping drops offshore pixels: within 15 % of GMW's own country total
            self.assertLess(abs(n["mangrove_ha"]["2020"] - ref) / ref, 0.15)

    def test_sights_quoted(self):
        raw = ROOT / "data" / "raw" / "wikipedia_vi_flora"
        for s in self.F["sights"]:
            self.assertTrue(s["months"] and all(1 <= m <= 12 for m in s["months"]), s["id"])
            self.assertTrue(s["quote"], s["id"])
            if raw.exists():  # data/raw is not in a fresh clone
                from pipeline import sources  # noqa: F401  (loads sources_flora; importing it first is circular)
                from pipeline.sources_flora import wp_file
                page = next(iter(json.loads((raw / wp_file(s["article"])).read_text())["query"]["pages"].values()))
                self.assertIn(s["quote"], " ".join(page["extract"].split()), s["id"])

    def test_plants(self):
        for p in self.F["provinces"]:
            pl = p["plants"]
            self.assertLessEqual(pl["endemic"], pl["species"])
            self.assertLessEqual(len(pl["endemic_top"]), 8)


if __name__ == "__main__":
    unittest.main()
