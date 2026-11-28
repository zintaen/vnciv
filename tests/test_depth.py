"""Depth stream: exports / budget-revenue lenses, travel.json, and the node self-tests of ext/travel and ext/npc."""
import csv
import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web" / "data"
STATS = ROOT / "data" / "stats"


class Lenses(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        L = json.loads((WEB / "lenses.json").read_text())
        cls.by = {l["id"]: l for l in L["lenses"]}
        cls.groups = {g["id"] for g in L["groups"]}
        cls.sources = {s["id"] for s in json.loads((WEB / "sources.json").read_text())}
        w = json.loads((WEB / "world.json").read_text())
        cls.owner = w["owner"]

    def test_shape(self):
        for lid in ("exports_customs", "budget_revenue"):
            l = self.by[lid]
            for k in ("id", "group", "name", "icon", "emoji", "unit", "format", "scale", "domain", "ramp", "higher_is",
                      "source", "year", "description", "values", "note"):
                self.assertIn(k, l, f"{lid}.{k}")
            self.assertIn(l["group"], self.groups)
            self.assertIn(l["source"], self.sources)
            self.assertEqual(len(l["ramp"]), 6)
            self.assertTrue(all(c.startswith("#") for c in l["ramp"]))
            self.assertEqual(len(l["values"]), len(self.owner))
            self.assertEqual(l["level"], "34")

    def test_values_follow_provinces(self):
        for lid in ("exports_customs", "budget_revenue"):
            vals, by_state = self.by[lid]["values"], {}
            for i, o in enumerate(self.owner):
                v = vals[i]
                if o < 0:
                    self.assertIsNone(v, f"{lid}: value off land at {i}")
                    continue
                self.assertIsNotNone(v, f"{lid}: land hex {i} has no value")
                self.assertGreater(v, 0)
                self.assertEqual(by_state.setdefault(o, v), v, f"{lid}: two values in province {o}")
            self.assertEqual(len(by_state), 34)

    def test_totals_match_published(self):
        rows = list(csv.DictReader(open(STATS / "depth" / "exports_customs.csv", encoding="utf-8")))
        s25 = sum(float(r["value"]) for r in rows if r["year"] == "2025")
        self.assertAlmostEqual(s25 / 1e6, 475059, delta=1)  # NSO Yearbook 2025: exports (FOB), million USD
        self.assertEqual(sum(r["year"] == "2024" and r["level"] == "63" for r in rows), 63)
        b = list(csv.DictReader(open(STATS / "depth" / "budget_revenue_estimate.csv", encoding="utf-8")))
        self.assertEqual(len(b), 34)
        # printed total of Biểu 21/CK-NSNN (2,693,966,300 million VND) minus footnote (1): 12,500,000 not by province
        self.assertEqual(sum(int(r["value"]) for r in b), 2_693_966_300 - 12_500_000)


class Travel(unittest.TestCase):
    def test_travel_json(self):
        d = json.loads((WEB / "travel.json").read_text())
        self.assertEqual(d["bands"], [30, 60, 120, 240])
        self.assertEqual(d["speeds"]["motorbike"]["expressway"], None)
        for m in ("car", "motorbike"):
            for k in ("national", "local"):
                self.assertTrue(30 <= d["speeds"][m][k] <= 120)
        for k, q in d["quotes"].items():
            self.assertTrue(q, k)
        sources = {s["id"] for s in json.loads((WEB / "sources.json").read_text())}
        for s in d["sources"]:
            self.assertIn(s, sources)


@unittest.skipUnless(shutil.which("node"), "node not installed")
class NodeSelfTests(unittest.TestCase):
    def run_node(self, *args):
        out = subprocess.run(["node", *args], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)

    def test_isochrone(self):  # Hà Nội → Hải Phòng by car 40–80 min (expressway), motorbike 80–150 min
        self.run_node("web/js/ext/travel/iso.test.mjs")

    def test_npc_templates(self):  # every line of every guide filled from data, with a source, both languages
        self.run_node("web/js/ext/npc/npc.test.mjs", "vi")
        self.run_node("web/js/ext/npc/npc.test.mjs", "en")


if __name__ == "__main__":
    unittest.main()
