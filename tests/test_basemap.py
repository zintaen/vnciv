"""Phase K seamless 2D map: the blended base field, smooth regions, surf crests along the smoothed shore and the real
province outlines (admin_geo.json), node self-test web/js/render/art/base.test.mjs."""
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


@unittest.skipUnless(shutil.which("node"), "node not installed")
class BasemapTest(unittest.TestCase):
    def test_base(self):
        out = subprocess.run(["node", "web/js/render/art/base.test.mjs"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)


if __name__ == "__main__":
    unittest.main()
