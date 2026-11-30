"""N1–N4 on the map (ext/flora, ext/sacred, ext/livelihood, ext/nature): their plan tests, every shown string translated,
switches only at startup (the drawing code and the data load when a switch is on), all switches off by default."""
import re
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXT = ROOT / "web/js/ext"
MODS = ("flora", "sacred", "livelihood", "nature")


@unittest.skipUnless(shutil.which("node"), "node not installed")
class NLayersTest(unittest.TestCase):
    def node(self, *args):
        out = subprocess.run(["node", *map(str, args)], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)

    def test_plans(self):
        for m in MODS:
            with self.subTest(m=m):
                self.node(EXT / m / f"{m}.test.mjs")

    def test_strings_translated(self):
        self.node(ROOT / "tests/n_strings.mjs")

    def test_lazy_and_off(self):
        idx = (EXT / "list.js").read_text()  # (generated from the manifests: tools/regen.py)
        for m in MODS:
            with self.subTest(m=m):
                self.assertIn(f'"./{m}/index.js"', idx)
                src = (EXT / m / "index.js").read_text()
                self.assertNotRegex(src, r'^\s*import[^;]*from\s*"\./layer\.js"', "layer.js must be a dynamic import")
                self.assertNotRegex(src, r"loadData\(", "no data at install")
                self.assertNotRegex(src, r"default:\s*true", "every switch off by default")


if __name__ == "__main__":
    unittest.main()
