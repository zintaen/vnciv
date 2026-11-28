"""Intro stream: the intro's simulated clock, the sun maths it drives, and its registration."""
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class TestIntro(unittest.TestCase):
    def node(self, rel):
        out = subprocess.run(["node", str(ROOT / rel)], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr + out.stdout)

    def test_clock(self):
        self.node("web/js/ext/intro/clock.test.mjs")

    def test_sun(self):
        self.node("web/js/ext/daynight/sun.test.mjs")

    def test_registered(self):
        self.assertIn('"./intro/index.js"', (ROOT / "web/js/ext/index.js").read_text())
        self.assertIn('"vi-intro"', "".join((ROOT / "web/js/i18n" / f).read_text() for f in ("vi-core.js", "vi-more.js")))


if __name__ == "__main__":
    unittest.main()
