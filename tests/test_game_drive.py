"""Role-play G5c driving (web/js/ext/game/drive/): no page or chance in its files, and the
sourced speed limits."""
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
DRIVE = ROOT / "web/js/ext/game/drive"


class DriveNode(unittest.TestCase):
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
