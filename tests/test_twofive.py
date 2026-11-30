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

    def test_sprites_cover_the_models(self):
        idx = json.loads((WEB / "assets/twofive/sprites.json").read_text())
        kinds = re.findall(r'\{ id: "([a-z]+)"', (WEB / "js/ext/street/mix.js").read_text().split("export const VEH = [", 1)[1].split("];", 1)[0])
        self.assertEqual(len(kinds), 18)
        w, h = idx["size"]
        for k in kinds:
            e = idx["vehicles"].get(f"veh_{k}")
            self.assertIsNotNone(e, k)
            self.assertEqual(len(e["cells"]), len(e["paints"]) * idx["headings"], k)
            for c in e["cells"]:
                self.assertTrue(c[0] >= 0 and c[1] >= 0 and c[0] + c[2] <= w and c[1] + c[3] <= h, (k, c))
        kit = json.loads((WEB / "assets/game/kit.json").read_text())
        scene_models = {n for ps in kit["scenes"].values() for p in ps if p.startswith("lma-") for n in kit["packs"][p]["assets"]}
        self.assertTrue(scene_models)
        self.assertEqual(scene_models - set(idx["landmarks"]), set(), "rerun tools/twofive_bake.py")
        self.assertLess((WEB / "assets/twofive/sprites.webp").stat().st_size, 300 * 1024)


if __name__ == "__main__":
    unittest.main()
