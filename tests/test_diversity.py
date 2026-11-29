"""Diversity (web/js/ext/street/mix.js, pipeline/build/ext_diversity.py): the mixes in node, diversity.json's invariants."""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"


class DiversityTest(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_mix_node(self):
        out = subprocess.run(["node", str(WEB / "js/ext/street/mix.test.mjs")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr)

    def test_diversity_json(self):
        from pipeline import sources
        d = json.loads((WEB / "data/diversity.json").read_text())
        for s in d["sources"]:
            self.assertIn(s, sources.BY_ID)
        m = d["mix"]
        self.assertTrue(0.05 < m["car_share"] < 0.12)
        years = [y for y, _ in m["car_share_by_year"]]
        self.assertEqual(years, sorted(years))
        shares = [v for _, v in m["car_share_by_year"]]
        self.assertEqual(shares, sorted(shares), "cars only grow over the years")
        self.assertLess(dict(map(tuple, m["car_share_by_year"]))[2010], 0.02)
        self.assertEqual(m["ebike_from"], m["ebike_by_year"][0][0])
        self.assertAlmostEqual(sum(m["car_bodies"].values()), 1, places=2)
        for k in ("mix", "school", "parks", "people"):
            self.assertTrue(d["rules"][k])
        W = json.loads((WEB / "data/world.json").read_text())
        for x, y, name in d["parks"]:
            self.assertTrue(0 <= x <= W["width"] and 0 <= y <= W["height"] and name)
        self.assertLess(len((WEB / "data/diversity.json").read_bytes()), 200_000)


if __name__ == "__main__":
    unittest.main()
