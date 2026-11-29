"""Role-play G5c driving (web/js/ext/game/drive/): the node tests (road graph, traffic, vehicle, cruise) and the
sourced speed limits."""
import pathlib
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
DRIVE = ROOT / "web/js/ext/game/drive"


class DriveNode(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_node(self):
        out = subprocess.run(["node", str(DRIVE / "drive.test.mjs")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)

    def test_pure(self):
        for p in DRIVE.glob("*.js"):
            s = p.read_text()
            self.assertNotIn("vendor/three", s, p.name)
            self.assertNotIn("document.", s, p.name)
            self.assertNotIn("Math.random", s, p.name)

    def test_limits_cited(self):
        s = (ROOT / "web/js/core/graph.js").read_text()  # (the drive graph moved to the world core)
        self.assertIn("38/2024/TT-BGTVT", s)
        self.assertIn("expressway: 120", s)
