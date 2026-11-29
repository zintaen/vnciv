"""Role-play locals (phase G5b): npc.json invariants and the node tests (personas, schedules, dialogue) in vi and en."""
import json
import pathlib
import re
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
NPC = ROOT / "web" / "data" / "game" / "npc.json"
FORBIDDEN = re.compile(r"ethnic|religio|politic|health|gender|disab", re.I)


class NpcData(unittest.TestCase):
    def setUp(self):
        self.d = json.loads(NPC.read_text())

    def test_shape(self):
        d = self.d
        self.assertEqual(len(d["provinces"]), 34)
        self.assertEqual(len(d["names"]["surnames"]), 16)
        for k in ("persona", "names", "age", "jobs", "hometown", "schedule"):
            self.assertIn(k, d["rules"])
        for sid in d["sources"]:
            self.assertTrue(d["source_info"][sid]["url"].startswith("http"), sid)
        states = {s["abbr"]: s for s in json.loads((ROOT / "web/data/states.json").read_text())}
        for ab, p in d["provinces"].items():
            self.assertAlmostEqual(sum(p["jobs"].values()), 1, places=3)
            self.assertTrue(all(v >= 0 for v in p["jobs"].values()), ab)
            self.assertAlmostEqual(sum(p["age"].values()), 1, places=3)
            self.assertAlmostEqual(p["jobs"]["pupil"], p["age"]["child"], places=3)
            self.assertAlmostEqual(sum(w for _, w in p["formers"]), 1, places=2)
            self.assertEqual([f for f, _ in p["formers"]], states[ab]["former"])
            self.assertIn(p["region"], ("north", "south"))

    def test_no_sensitive_fields(self):
        def walk(x):
            if isinstance(x, dict):
                for k, v in x.items():
                    self.assertFalse(FORBIDDEN.search(k), k)
                    walk(v)
            elif isinstance(x, list):
                for v in x:
                    walk(v)
        walk({k: v for k, v in self.d.items() if k not in ("rules", "source_info")})

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_node(self):
        for lang in ("vi", "en"):
            out = subprocess.run(["node", "web/js/ext/game/npc/npc.test.mjs", lang], cwd=ROOT, capture_output=True, text=True)
            self.assertEqual(out.returncode, 0, out.stdout + out.stderr)


if __name__ == "__main__":
    unittest.main()
