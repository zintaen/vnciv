"""Street life (web/js/ext/street): the bike chains follow every national-road link once and no expressway link
(geom.test.mjs in node); the switch and tooltips say it is illustrative."""
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXT = ROOT / "web/js/ext/street"


class StreetTest(unittest.TestCase):
    def test_geometry(self):
        out = subprocess.run(["node", str(EXT / "geom.test.mjs")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr + out.stdout)

    def test_labelled_illustrative(self):
        src = (EXT / "index.js").read_text()
        self.assertIn("Illustrative, not traffic data", src)
        self.assertIn("not traffic data", (ROOT / "web/js/i18n/vi-street.js").read_text().replace("không phải dữ liệu giao thông", "not traffic data"))
        self.assertNotIn("Math.random", src)


if __name__ == "__main__":
    unittest.main()
