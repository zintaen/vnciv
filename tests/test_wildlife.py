"""Wildlife & migration (web/js/ext/wildlife, pipeline/build/ext_wildlife.py): plan.js and wildlife.json's invariants
(sources on every item, sensitive species generalised, timings against their sources) run in node; the sprite sheet here."""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"


class WildlifeTest(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_plan_and_data(self):
        out = subprocess.run(["node", str(WEB / "js/ext/wildlife/wildlife.test.mjs")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)

    def test_sprites_cover_the_data(self):
        kinds = json.loads((WEB / "data/sprites-w.json").read_text())["kinds"]
        d = json.loads((WEB / "data/wildlife.json").read_text())
        for it in d["species"] + d["migrations"]:
            self.assertIn(it["sprite"][0], kinds, it["id"])
        for s in (2, 3):
            self.assertTrue((WEB / f"data/sprites-w@{s}x.webp").stat().st_size > 1000)


if __name__ == "__main__":
    unittest.main()
