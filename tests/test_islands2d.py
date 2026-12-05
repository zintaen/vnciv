"""2D map stream: the true island outlines (web/data/islands2d.json, pipeline/build/ext_islands2d.py)."""
import gzip
import json
import unittest
from pathlib import Path

import numpy as np

from pipeline.build.ext_islands2d import BIG_MAX_KM2, MAX_KM2, MIN_KM2, chains_of, inland, pier_owners, piers, rings_of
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


class Coast(unittest.TestCase):
    """coast2d_*.json: the OSM mainland coast (ext/islands2d/coast.js), one open chain, a pier to a port off it."""
    def test_ways_join_into_one_open_chain(self):
        a, b, ring = [(0, 0), (1, 0)], [(1, 0), (2, 1), (3, 1)], [(5, 5), (6, 5), (5, 6), (5, 5)]
        self.assertEqual(chains_of([b, ring, a]), [[(0, 0), (1, 0), (2, 1), (3, 1)]])

    def test_pier_keeps_a_port_on_land(self):
        xy = np.array([[0.0, 10], [10, 10], [20, 10]])  # land north (y down: above the chain), sea south
        self.assertTrue(inland(xy, (5, 9)))
        self.assertFalse(inland(xy, (5, 11)))
        out = piers(xy, [(5, 11), (5, 9), (5, 40)])
        self.assertEqual(len(out), len(xy) + 4, "one pier: the port inland and the one 30 units out get none")
        self.assertTrue(inland(out, (5, 11)))
        self.assertFalse(inland(out, (8, 11)), "the pier is narrow")

    def test_pier_goes_to_the_nearest_land(self):
        coast = np.array([[0.0, 10], [10, 10], [20, 10]])
        isle = np.array([[4.0, 14], [6, 14], [6, 16], [4, 16], [4, 14]])
        own = pier_owners([(5, 13.5), (5, 11), (5, 15), (5, 9)], [(coast, False), (isle, True)])
        self.assertEqual(own, {1: [(5.0, 13.5)], 0: [(5.0, 11.0)]}, "the island's port to the island, none for points on land")

    def test_files(self):
        for suf, kb in (("100", 30_000), ("10", 80_000)):
            doc = json.loads((ROOT / f"web/data/coast2d_{suf}.json").read_text())
            self.assertEqual(len(doc["chains"]), 1, "Hà Tiên to Móng Cái")
            xy = np.cumsum(np.array(doc["chains"][0]["p"]).reshape(-1, 2), 0) / doc["q"]
            self.assertLess(xy[0, 0], xy[-1, 0], "from the west (Hà Tiên) to the north-east (Móng Cái)")
            self.assertLess(len(gzip.compress((ROOT / f"web/data/coast2d_{suf}.json").read_bytes())), kb, "a small lazy file")


    def test_every_port_on_land(self):
        """Every seaport's point (flows.json) is on the coast's land side (a pier counts: it is part of the chain) or in
        an island's outline (Cát Hải, Phú Quốc, Côn Đảo): the map never stands a port on the sea (owner 2026-12-02)."""
        ports = json.loads((ROOT / "web/data/flows.json").read_text())["ports"]
        rings = []
        for f in ("islands2d.json", "islands2d_big.json"):
            d = json.loads((ROOT / "web/data" / f).read_text())
            rings += [np.cumsum(np.array(o["p"]).reshape(-1, 2), 0) / d["q"] for o in d["islands"]]
        for suf in ("100", "10"):
            doc = json.loads((ROOT / f"web/data/coast2d_{suf}.json").read_text())
            xy = np.cumsum(np.array(doc["chains"][0]["p"]).reshape(-1, 2), 0) / doc["q"]
            for p in ports:
                pt = (p["x"], p["y"])
                near = [r for r in rings if r[:, 0].min() <= pt[0] <= r[:, 0].max() and r[:, 1].min() <= pt[1] <= r[:, 1].max()]
                on_isle = any(_in_ring(r, pt) for r in near)
                self.assertTrue(inland(xy, pt) or on_isle, f"{p['name']} ({pt}) on the sea at coast2d_{suf}")


def _in_ring(r, p):
    a, b = r, np.roll(r, -1, axis=0)
    cross = (a[:, 1] > p[1]) != (b[:, 1] > p[1])
    x = a[:, 0] + (p[1] - a[:, 1]) * (b[:, 0] - a[:, 0]) / np.where(b[:, 1] == a[:, 1], 1, b[:, 1] - a[:, 1])
    return bool(np.count_nonzero(cross & (x > p[0])) % 2)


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


class Border(unittest.TestCase):
    """border2d_*.json: the land border and the provinces' borders up close (ext/islands2d/border.js), one geometry with
    the land's fill (pipeline/build/ext_islands2d_border.py)."""

    def test_files(self):
        for suf, kb in (("100", 60_000), ("10", 130_000)):
            path = ROOT / f"web/data/border2d_{suf}.json"
            doc = json.loads(path.read_text())
            xy = np.cumsum(np.array(doc["ring"]).reshape(-1, 2), 0) / doc["q"]
            km = sorted((np.hypot(*np.diff(xy[a:b + 1], axis=0).T).sum() * 0.2 for a, b in doc["land"]), reverse=True)
            self.assertTrue(4500 < km[0] < 5200, f"one land border, China to Cambodia (~4,800 km): {km[0]:.0f} km at {suf}")
            self.assertEqual(len(km), 1, "one land border: no coast taken for it (Móng Cái's estuary drew four, on Vietnamese land)")
            self.assertTrue(all(0 <= a < b < len(xy) for a, b in doc["land"]))
            self.assertGreater(len(doc["inner"]), 60, "the 34 provinces' shared borders")
            self.assertLess(len(gzip.compress(path.read_bytes())), kb, "a lazy file, loaded with the coast's zooms")


if __name__ == "__main__":
    unittest.main()
