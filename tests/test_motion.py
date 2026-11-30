"""Checks on the motion data: motion_routes.json, night_lights.json."""
import gzip
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "web" / "data"

FILES = ("motion_routes", "night_lights")


def load(name):
    return json.loads((DATA / f"{name}.json").read_text())


@unittest.skipUnless(all((DATA / f"{f}.json").exists() for f in FILES), "motion data not built")
class TestMotion(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.world = load("world")
        cls.W, cls.H = cls.world["width"], cls.world["height"]

    def inside(self, pts, what):
        for x, y in pts:
            self.assertTrue(0 <= x <= self.W and 0 <= y <= self.H, f"{what}: ({x}, {y}) outside the map")

    def test_sizes(self):
        for f in FILES:
            self.assertLess(len(gzip.compress((DATA / f"{f}.json").read_bytes())), 1_500_000, f)



    def test_routes(self):
        r = load("motion_routes")
        self.assertTrue(set(r["rules"]) >= {"rail", "sea", "air"})
        self.assertIn("llustrative", r["rules"]["sea"])
        self.assertIn("Wikipedia", r["rules"]["air"])
        self.assertEqual(r["rail"][0]["id"], "north_south")
        for line in r["rail"]:
            self.assertGreater(len(line["pts"]), 2)
            self.inside(line["pts"], line["id"])
        infra = load("infrastructure")
        self.assertEqual({s["port"] for s in r["sea"]}, {p["id"] for p in infra["ports"]})
        for s in r["sea"]:
            self.inside(s["pts"], s["port"])
            self.assertGreaterEqual(len(s["pts"]), 2)
        self.assertEqual(len([a for a in r["air"] if not a.get("international")]), len(load("trade")["routes"]))
        for a in r["air"]:
            self.inside([a["p0"], a["c"], a["p1"]], f"{a['a']}-{a['b']}")  # a Bézier stays in its control hull

    def test_night_lights(self):
        n = load("night_lights")
        self.assertIn("population", n["rules"]["brightness"])
        self.assertEqual(len(n["values"]), len(self.world["owner"]))
        for v, o in zip(n["values"], self.world["owner"]):
            self.assertEqual(v is None, o < 0)
            self.assertTrue(v is None or 0 <= v <= 1)
        self.assertEqual(len(n["seats"]), 63)


if __name__ == "__main__":
    unittest.main()
