"""2D map stream: the true island outlines (web/data/islands2d.json, pipeline/build/ext_islands2d.py)."""
import gzip
import json
import unittest
from pathlib import Path

from pipeline.build.ext_islands2d import BIG_MAX_KM2, MAX_KM2, MIN_KM2, rings_of
from pipeline.sources import SOURCES

ROOT = Path(__file__).resolve().parent.parent
DOC = ROOT / "web/data/islands2d.json"


class Rings(unittest.TestCase):
    def test_ways_join_into_closed_rings(self):
        a, b = [(0, 0), (1, 0), (1, 1)], [(1, 1), (0, 1), (0, 0)]
        open_way = [(5, 5), (6, 6)]
        rings = rings_of([a, b, open_way, list(reversed(b))[::-1]])
        self.assertEqual(len(rings), 1, "the duplicate of the same island is dropped, the open chain too")
        self.assertEqual(rings[0][0], rings[0][-1])


class Data(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.doc = json.loads(DOC.read_text())

    def test_sources_registered_and_rules(self):
        ids = {s["id"] for s in SOURCES}
        for s in self.doc["sources"]:
            self.assertIn(s, ids)
        for k in ("source", "selection", "geometry", "use"):
            self.assertTrue(self.doc["rules"][k])

    def test_islands_small_and_closed(self):
        q = self.doc["q"]
        self.assertGreater(len(self.doc["islands"]), 1000)
        for o in self.doc["islands"]:
            self.assertTrue(MIN_KM2 <= o["a"] <= MAX_KM2)
            p = o["p"]
            self.assertEqual(len(p) % 2, 0)
            self.assertGreaterEqual(len(p) // 2, 4)
            x = sum(p[0::2]) - p[0]  # the deltas after the first vertex return to it
            self.assertLessEqual(abs(x) / q, 0.06)

    def test_archipelagos_present(self):
        q = self.doc["q"]
        xs = [o["p"][0] / q for o in self.doc["islands"]]
        self.assertGreater(sum(1 for x in xs if x > 7000), 100, "Hoàng Sa and Trường Sa islets")

    def test_size(self):
        self.assertLess(len(gzip.compress(DOC.read_bytes())), 1_500_000)


class Big(unittest.TestCase):
    """islands2d_big.json: the big islands drawn from their real outline (loop 2D: Phú Quốc read as an oval)."""
    def test_big_islands(self):
        doc = json.loads((ROOT / "web/data/islands2d_big.json").read_text())
        q = doc["q"]
        self.assertTrue(all(MAX_KM2 < o["a"] <= BIG_MAX_KM2 for o in doc["islands"]))
        mids = [(sum(o["p"][0::2][:1]) / q, o["a"]) for o in doc["islands"]]
        self.assertTrue(any(3000 < x < 3200 and a > 400 for x, a in mids), "Phú Quốc's outline is in")
        self.assertLess(len(gzip.compress((ROOT / "web/data/islands2d_big.json").read_bytes())), 60_000, "a small lazy file")


if __name__ == "__main__":
    unittest.main()
