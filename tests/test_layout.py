"""The layout manager's placement rules (web/js/app/layout.js), checked by web/js/app/layout.test.mjs."""
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


@unittest.skipUnless(shutil.which("node"), "node not installed")
class Layout(unittest.TestCase):
    def test_solve(self):
        out = subprocess.run(["node", str(ROOT / "web/js/app/layout.test.mjs")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr)
