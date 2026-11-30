"""2.5D entity layer (ext/twofive): the camera's node test, and the baked fallback sprites cover every shared-sim vehicle
kind (each body paint × heading) and every scene landmark model the layer draws."""
import json
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"


class TwoFive(unittest.TestCase):
    def test_proj(self):
        r = subprocess.run(["node", str(WEB / "js/ext/twofive/proj.test.mjs")], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr or r.stdout)

    def test_models(self):
        r = subprocess.run(["node", str(WEB / "js/ext/twofive/models.test.mjs")], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr or r.stdout)

    def test_sprites_cover_the_models(self):
        idx = json.loads((WEB / "assets/twofive/sprites.json").read_text())
        w, h = idx["size"]
        kinds = re.findall(r'\{ id: "([a-z]+)"', (WEB / "js/ext/street/mix.js").read_text().split("export const VEH = [", 1)[1].split("];", 1)[0])
        self.assertEqual(len(kinds), 18)
        mapped = set(re.findall(r'"((?:veh|walker|boat|cable|horse)_[a-z0-9_]+|buffalo|egret|duck)"', (WEB / "js/ext/twofive/models.js").read_text()))
        kit = json.loads((WEB / "assets/game/kit.json").read_text())
        scene_models = {n for ps in kit["scenes"].values() for p in ps if p.startswith("lma-") for n in kit["packs"][p]["assets"]}
        for name in {f"veh_{k}" for k in kinds} | mapped | scene_models:
            e = idx["models"].get(name)
            self.assertIsNotNone(e, f"{name}: rerun tools/twofive_bake.py")
            self.assertEqual(len(e["cells"]), len(e["paints"]) * e["headings"], name)
            for c in e["cells"]:
                self.assertTrue(c[0] >= 0 and c[1] >= 0 and c[0] + c[2] <= w and c[1] + c[3] <= h, (name, c))
        # 665 kB with every map figure (200 models; it replaced the five hand-made sheets, 1.9 MB): fetched on first need only
        self.assertLess((WEB / "assets/twofive/sprites.webp").stat().st_size, 800 * 1024)


if __name__ == "__main__":
    unittest.main()
