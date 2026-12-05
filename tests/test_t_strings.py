"""Every literal key the app passes to t() (tooltips included) has a Vietnamese translation (tests/t_strings.mjs)."""
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


@unittest.skipUnless(shutil.which("node"), "node not installed")
class TStringsTest(unittest.TestCase):
    def test_t_keys_translated(self):
        out = subprocess.run(["node", "tests/t_strings.mjs"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)


if __name__ == "__main__":
    unittest.main()
