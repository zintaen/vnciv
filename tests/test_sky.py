"""sky: the moon's phase and the lunar day (web/js/ext/sky/moon.js) against Hồ Ngọc Đức's tables (living.json Tết
dates, seasons.json festival dates), and every string translated."""
import re
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXT = ROOT / "web/js/ext/sky"


@unittest.skipUnless(shutil.which("node"), "node not installed")
class SkyNode(unittest.TestCase):
    def test_moon_selftest(self):
        out = subprocess.run(["node", str(EXT / "moon.test.mjs")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr + out.stdout)


class SkyStrings(unittest.TestCase):
    def test_strings_translated(self):
        src = (EXT / "index.js").read_text()
        vi = (ROOT / "web/js/i18n/vi-sky.js").read_text()
        keys = set(re.findall(r'\bt\("((?:[^"\\]|\\.)*)"', src))
        self.assertTrue(keys)
        for k in keys:
            self.assertIn(f'"{k}":', vi, k)


if __name__ == "__main__":
    unittest.main()
