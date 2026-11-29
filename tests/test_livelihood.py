"""Livelihoods (phase N3: pipeline/build/ext_livelihood.py, web/js/ext/livelihood): plan.js and livelihood.json's
invariants run in node; here the parsers, the quotes against the downloaded articles, the licence and the size."""
import gzip
import json
import shutil
import subprocess
import unittest
from pathlib import Path

from pipeline.build.ext_livelihood import MARKETS, osm_hours, quote_days
from pipeline.fetch import RAW
from pipeline.sources_livelihood import SOURCES, wiki_file

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "web/data/livelihood.json"
FISH = ROOT / "web/data/livelihood_fishing.json"


class LivelihoodTest(unittest.TestCase):
    def test_parsers(self):
        self.assertEqual(quote_days("họp vào mỗi thứ 3 hàng tuần"), [2])
        self.assertEqual(quote_days("thứ Bảy hàng tuần"), [6])
        self.assertEqual(quote_days("(tức ngày thứ bảy) … phiên chợ ngày chủ nhật"), [6, 7])
        self.assertEqual(quote_days("thứ 30"), [])
        self.assertEqual(osm_hours("Su 7:00-14:00"), ([7], [7.0, 14.0]))
        self.assertEqual(osm_hours("Fr-Su 18:00-00:00"), ([5, 6, 7], [18.0, 24.0]))
        self.assertEqual(osm_hours("Sa-Mo 05:30-10:00"), ([6, 7, 1], [5.5, 10.0]))
        self.assertIsNone(osm_hours("Mo-Su 05:00-21:00; PH off"))
        self.assertIsNone(osm_hours(None))

    def test_sources(self):
        by = {s["id"]: s for s in SOURCES}
        self.assertIn("NC", by["gfw_fishing_effort"]["license"])
        for s in SOURCES:
            for k in ("title", "publisher", "homepage", "license", "description", "used_for", "files"):
                self.assertTrue(s.get(k), (s["id"], k))

    @unittest.skipUnless((RAW / "wikipedia_livelihood").exists(), "raw articles not downloaded (fresh clone)")
    def test_quotes_in_articles(self):
        for m in MARKETS:
            p = json.loads((RAW / "wikipedia_livelihood" / wiki_file(m["wiki"])).read_text())["query"]["pages"][0]
            self.assertIn(m["q"], p["extract"], m["id"])

    def test_data_and_size(self):
        d, f = json.loads(DATA.read_text()), json.loads(FISH.read_text())
        self.assertTrue(f["non_commercial"])
        self.assertEqual(f["sources"], ["gfw_fishing_effort"])
        self.assertNotIn("fishing", d)
        self.assertNotIn("gfw_fishing_effort", json.dumps(d))
        for p in (DATA, FISH):
            self.assertLess(len(gzip.compress(p.read_bytes())), 1_500_000)

    def test_licences(self):
        """The fishing grid alone is non-commercial; livelihood.json is not."""
        from pipeline import licences as L
        reg = L.registry()
        self.assertEqual(L.file_licence("livelihood_fishing.json", json.loads(FISH.read_text()), reg)["licence"], ["nc"])
        self.assertNotIn("nc", L.file_licence("livelihood.json", json.loads(DATA.read_text()), reg)["licence"])

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_plan_and_data(self):
        out = subprocess.run(["node", str(ROOT / "web/js/ext/livelihood/livelihood.test.mjs")], cwd=ROOT,
                             capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)


if __name__ == "__main__":
    unittest.main()
