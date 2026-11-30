"""Map figures (web/js/ext/street/atlas.js and the other sticker modules): every kind the layers draw has a kit model
(atlas.test.mjs in node), the hand-made sheets and their scripts are gone, and people and flows keep their vector fallback."""
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class SpritesTest(unittest.TestCase):
    def test_atlas(self):
        out = subprocess.run(["node", "web/js/ext/street/atlas.test.mjs"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr + out.stdout)

    def test_models_and_fallback(self):
        self.assertFalse((ROOT / "tools/blender/atlas").exists())
        self.assertFalse(list((ROOT / "web/data").glob("sprites*")))
        self.assertTrue((ROOT / "tools/blender/vnkit_d.py").exists())
        for ext in ("people", "flows"):
            src = (ROOT / f"web/js/ext/{ext}/index.js").read_text()
            self.assertIn("atlasReady(app)", src, ext)
        # street life draws the entity catalog's road vehicles through the 2.5D seam (street/atlas.js drawArchetype: the
        # models, or their baked sprites while they load); its hand-made vector shapes went with the old kind list
        street = (ROOT / "web/js/ext/street/index.js").read_text()
        self.assertIn("spriteQueue(", street)
        self.assertNotIn("VEH[", street)


if __name__ == "__main__":
    unittest.main()
