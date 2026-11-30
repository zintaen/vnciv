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

    def test_models_cover_the_data(self):  # every species and migration figure has a kit model (pack "wild")
        kit = json.loads((WEB / "assets/game/kit.json").read_text())["assets"]
        stickers = {tuple(a["life"]["sticker"][1:]) for a in kit.values() if ((a.get("life") or {}).get("sticker") or [""])[0] == "w"}
        d = json.loads((WEB / "data/wildlife.json").read_text())
        for sp in d["species"]:
            self.assertEqual(kit[f"wild_{sp['id']}"]["life"]["species"], sp["id"])
        for it in d["species"] + d["migrations"]:
            self.assertIn(tuple(it["sprite"]), stickers, it["id"])


if __name__ == "__main__":
    unittest.main()
