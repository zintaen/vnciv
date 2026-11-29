"""ext/guide (phase F): palette matching (node), wiring, and a Vietnamese line for every string it shows."""
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GUIDE = ROOT / "web/js/ext/guide"


class GuideTest(unittest.TestCase):
    def test_palette_matching(self):
        r = subprocess.run(["node", str(GUIDE / "guide.test.mjs")], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_wired(self):
        self.assertIn('"./guide/index.js"', (ROOT / "web/js/ext/index.js").read_text())
        self.assertIn('"vi-guide": guideDict', "".join((ROOT / "web/js/i18n" / f).read_text() for f in ("vi-core.js", "vi-more.js")))
        # photos only for Vietnam's land and sea (audit round 15)
        self.assertIn("=== FOREIGN", (ROOT / "web/js/ext/explore/photos.js").read_text())

    def test_strings_translated(self):
        vi = (ROOT / "web/js/i18n/vi-guide.js").read_text()
        src = "".join(p.read_text() for p in GUIDE.glob("*.js"))
        keys = set(re.findall(r'\bt\("((?:[^"\\]|\\.)+)"', src)) | set(re.findall(r'\btext: "([^"]+)"', src))
        for g in re.findall(r'\["\w+", "([^"]+)", \[([^\]]+)\]\]', src):  # GROUPS: the label and its categories
            keys |= {g[0], *g[1].replace('"', "").split(", ")}
        shared = {"Terrain", "Season calendar", "{n} province-level units", "Year", "Two lenses or two years side by side, with a divider",
                  "Key figures of two provinces side by side", "Play the years", "Map layers", "History",
                  "Rankings / table", "Province charts", "Two themes", "Close",
                  "Data", "Role-play", "Journeys", "Sources", "National", "Download"}  # translated in other vi-*.js files
        missing = [k for k in keys - shared if f'"{k}":' not in vi]
        self.assertEqual(missing, [])


if __name__ == "__main__":
    unittest.main()
