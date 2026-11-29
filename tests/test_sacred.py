"""Checks on sacred.json / sacred_rivers.json (stream N4): sources registered, rules for every list, sizes within budget,
and the node tests of web/js/ext/sacred/plan.js."""
import gzip
import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "web" / "data"


class TestSacred(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        p = DATA / "sacred.json"
        if not p.exists():
            raise unittest.SkipTest("sacred.json not built")
        cls.d = json.loads(p.read_text())
        cls.r = json.loads((DATA / "sacred_rivers.json").read_text())

    def test_sources_registered(self):
        from pipeline.sources import BY_ID
        for s in self.d["sources"] + self.r["sources"]:
            self.assertIn(s, BY_ID)

    def test_rules_and_counts(self):
        d = self.d
        for k, n in d["counts"].items():
            if isinstance(n, int) and k in d:
                self.assertEqual(n, len(d[k]), k)
                self.assertIn(k, d["rules"])
        self.assertEqual(d["states"], [s["abbr"] for s in json.loads((DATA / "world.json").read_text())["states"]])
        for k in ("lights", "waterfalls", "cemeteries", "tombs", "islands"):
            for r in d[k]:
                self.assertTrue(0 <= r[3] < len(d["states"]), k)

    def test_lights(self):
        chars = {"F", "Fl", "LFl", "Oc", "Iso", "Q", "VQ", "Mo", "Al.Fl", "Al.Oc", "Al.LFl", "Al.Iso"}
        for r in self.d["lights"]:
            if r[4]:
                self.assertIn(r[4], chars, r)
                self.assertIn(r[11], ("osm", "wikidata"))

    def test_worship_alignment(self):
        poi = json.loads((DATA / "poi.json").read_text())
        self.assertEqual(len(self.d["worship"]["type"]), len(poi["points"]["worship"]))

    def test_size_budget(self):
        for f in ("sacred.json", "sacred_rivers.json", "sacred_quotes.json"):
            self.assertLess(len(gzip.compress((DATA / f).read_bytes())), 1_500_000, f)
        # the waterway network is split so each file stays within the 200 kB gz payload budget
        self.assertEqual(set(self.r["lines"]), {"river"})
        for c, f in self.r["parts"].items():
            part = json.loads((DATA / f).read_text())
            self.assertEqual((part["class"], part["count"], part["sources"]), (c, len(part["lines"]), self.r["sources"]))
        for f in ("sacred_rivers.json", *self.r["parts"].values()):
            self.assertLess(len(gzip.compress((DATA / f).read_bytes())), 200_000, f)

    def test_quotes(self):
        p = DATA / "sacred_quotes.json"
        if not p.exists():
            self.skipTest("sacred_quotes.json not built")
        q = json.loads(p.read_text())
        from pipeline.sources import BY_ID
        for s in q["sources"]:
            self.assertIn(s, BY_ID)
        for k in ("crowd", "place_crowd", "clouds", "snow", "beaches"):
            self.assertEqual(q["counts"][k], len(q[k]))
            self.assertIn(k, q["rules"])
        raw = ROOT / "data" / "raw" / "wikipedia_sacred_quotes"
        if raw.exists():  # every quote is word for word in its downloaded article
            text = "\n".join(json.loads(f.read_text())["query"]["pages"][0].get("extract", "") for f in raw.glob("*_*.json"))
            quotes = [r["quote"] for k in ("crowd", "clouds", "beaches") for r in q[k]]
            quotes += [e["quote"] for r in q["snow"] for e in r["events"]]
            for qt in quotes:
                self.assertIn(qt, text)

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_plan_node(self):
        out = subprocess.run(["node", str(ROOT / "web/js/ext/sacred/sacred.test.mjs")], cwd=ROOT, capture_output=True,
                             text=True)
        self.assertEqual(out.returncode, 0, out.stderr[-2000:])


if __name__ == "__main__":
    unittest.main()
