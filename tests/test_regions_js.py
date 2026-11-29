"""Phase R (ext/regions): the browser clock and regions.json's places / schedules (node regions.test.mjs)."""
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


@unittest.skipUnless(shutil.which("node"), "node not installed")
class RegionsJs(unittest.TestCase):
    def test_node(self):
        out = subprocess.run(["node", str(ROOT / "web/js/ext/regions/regions.test.mjs")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)


if __name__ == "__main__":
    unittest.main()
