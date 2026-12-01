"""The intermediate 2.5D atlas (ext/atlas25d): band and camera self-test (node), and it stays off the startup path."""
import json
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXT = ROOT / "web/js/ext/atlas25d"


class Atlas25d(unittest.TestCase):
    def test_node(self):
        out = subprocess.run(["node", str(EXT / "run.test.mjs")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr + out.stdout)

    def test_late_and_light(self):
        self.assertIn("late", json.loads((EXT / "manifest.json").read_text()))  # (never in the startup payload)
        src = (EXT / "index.js").read_text()
        self.assertNotIn("three", src)  # (the startup-light part imports nothing heavy)
        self.assertEqual(src.count("import("), 1)


if __name__ == "__main__":
    unittest.main()
