"""P1 "Hôm nay ở quê bạn" (ext/home): home.json is current with flora.json / livelihood.json, and today.js (node)."""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

from pipeline.build import ext_home

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "web" / "data"


class Home(unittest.TestCase):
    def test_home_json(self):
        d = json.loads((DATA / "home.json").read_text())
        ext_home.check(d)
        flora = json.loads((DATA / "flora.json").read_text())
        self.assertEqual([s["id"] for s in d["sights"]], [s["id"] for s in flora["sights"]], "stale: build ext_home")

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_node(self):
        out = subprocess.run(["node", str(ROOT / "web/js/ext/home/home.test.mjs")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)


if __name__ == "__main__":
    unittest.main()
