"""Sprite atlas (web/js/ext/street/atlas.js, data/sprites*): atlas.test.mjs in node; the build scripts are in the repo,
the .blend they save is in the artifact store (data/MANIFEST.json), and the layers keep their vector fallback."""
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class SpritesTest(unittest.TestCase):
    def test_atlas(self):
        out = subprocess.run(["node", "web/js/ext/street/atlas.test.mjs"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr + out.stdout)

    def test_sources_and_fallback(self):
        d = ROOT / "tools/blender/atlas"
        for f in ("build_sprites.py", "pack.py"):
            self.assertTrue((d / f).exists(), f)
        self.assertIn('"tools/blender/atlas/sprites.blend"', (ROOT / "data/MANIFEST.json").read_text())
        self.assertIn("no downloaded asset", (d / "build_sprites.py").read_text())
        for ext in ("people", "street", "flows"):
            src = (ROOT / f"web/js/ext/{ext}/index.js").read_text()
            self.assertIn("atlasReady(app)", src, ext)
        street = (ROOT / "web/js/ext/street/index.js").read_text()
        self.assertIn("qhead.fill(-1)", street)  # the vector shapes are still there for before the atlas loads


if __name__ == "__main__":
    unittest.main()
