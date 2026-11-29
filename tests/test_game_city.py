"""City dioramas (web/data/game/<id>.json, pipeline/build/game_city.py): file invariants and the geometry helpers."""
import gzip
import json
import unittest
from pathlib import Path

from pipeline import sources
from pipeline.build import game_city as G

ROOT = Path(__file__).resolve().parent.parent
KEYS = ["id", "name", "name_en", "province", "state_abbr", "origin", "half_m", "map", "osm_date", "sources", "rules",
        "buildings", "roads", "water", "rivers", "parks", "rail", "stations", "markets", "landmarks", "terrain", "stats"]


class Files(unittest.TestCase):
    def setUp(self):
        self.states = {s["abbr"]: s["name"] for s in json.loads((ROOT / "web/data/states.json").read_text())}

    def test_each_city(self):
        for c in G.CITIES:
            with self.subTest(c["id"]):
                p = ROOT / "web/data/game" / f"{c['id']}.json"
                txt = p.read_text()
                d = json.loads(txt)
                self.assertEqual(list(d), KEYS)
                self.assertEqual(d["id"], c["id"])
                self.assertEqual(d["province"], self.states[d["state_abbr"]])
                self.assertLessEqual(len(gzip.compress(txt.encode(), 9)), G.MAX_GZ + 5000)
                self.assertLessEqual(len(d["buildings"]), G.MAX_BUILDINGS)
                for s in d["sources"]:
                    self.assertIn(s, sources.BY_ID)
                self.assertTrue(any("ODbL" in r for r in d["rules"]))
                self.assertTrue(d["origin"]["from"])
                self.assertEqual(set(d["map"]), {"x", "y", "m_per_unit"})
                H = d["half_m"]

                def coords(row, skip):
                    v = row[skip:]
                    self.assertEqual(len(v) % 2, 0)
                    for a in v:
                        self.assertIsInstance(a, int)
                        self.assertLessEqual(abs(a), H)
                    return list(zip(v[::2], v[1::2]))

                srcs = [0, 0, 0, 0]
                for b in d["buildings"]:
                    self.assertGreaterEqual(b[0], 0)
                    self.assertIn(b[1], (0, 1, 2, 3))
                    self.assertEqual(b[0] == 0, b[1] == 0)
                    srcs[b[1]] += 1
                    pts = coords(b, 2)
                    self.assertGreaterEqual(len(pts), 3)
                    self.assertNotEqual(pts[0], pts[-1])
                st = d["stats"]
                self.assertEqual([st["no_height"], st["with_height"], st["with_levels"], st["with_ghsl"]], srcs)
                self.assertEqual(st["buildings_kept"], len(d["buildings"]))
                self.assertGreaterEqual(st["buildings_osm"], st["buildings_kept"])
                for r in d["roads"]:
                    self.assertIn(r[0], range(6))
                    self.assertGreaterEqual(len(coords(r, 1)), 2)
                for r in d["rivers"]:
                    self.assertGreaterEqual(r[0], 0)
                    coords(r, 1)
                for r in d["rail"]:
                    self.assertIn(r[0], (0, 1))
                    coords(r, 1)
                for r in d["water"] + d["parks"]:
                    self.assertGreaterEqual(len(coords(r, 0)), 3)
                for k in ("stations", "markets", "landmarks"):
                    for f in d[k]:
                        self.assertTrue(f["name"])
                        self.assertLessEqual(max(abs(f["x"]), abs(f["y"])), H)
                self.assertTrue(all(s["kind"] in ("rail", "metro") for s in d["stations"]))
                self.assertLessEqual(len(d["landmarks"]), G.MAX_LANDMARKS)
                self.assertTrue(all(l["from"] in ("wonders", "osm") for l in d["landmarks"]))
                t = d["terrain"]
                self.assertEqual(len(t["z"]), t["n"] ** 2)
                self.assertTrue(all(isinstance(z, int) and z >= 0 for z in t["z"]))


class Helpers(unittest.TestCase):
    def test_height(self):
        self.assertEqual(G.height_dm({"height": "12.5 m", "building:levels": "3"}), (125, 1))
        self.assertEqual(G.height_dm({"height": "40ft", "building:levels": "5"}), (160, 2))
        self.assertEqual(G.height_dm({}), (0, 0))

    def test_clip_line_keeps_pieces_joined(self):
        self.assertEqual(G.clip_line([(0, 0), (5, 0), (20, 0), (8, 3)], 10),
                         [[(0, 0), (5, 0), (10, 0)], [(10, 2.5), (8, 3)]])

    def test_clip_ring_and_simplify(self):
        r = G.clip_ring([(-20, -5), (20, -5), (20, 5), (-20, 5)], 10)
        self.assertEqual(sorted(G.simplify_ring(r, 1)), [(-10, -5), (-10, 5), (10, -5), (10, 5)])
        self.assertIsNone(G.simplify_ring([(0, 0), (5, 0), (10, 0)], 1))

    def test_sea_on_the_right_of_the_coastline(self):
        # a coastline running north through x = 5 (land west, sea east) → the eastern strip
        rings = G.sea_rings([[(5, -10), (5, 10)]], 10)
        self.assertEqual(len(rings), 1)
        self.assertAlmostEqual(abs(G.area(rings[0])), 5 * 20)
        self.assertTrue(all(x >= 5 for x, _ in rings[0]))


if __name__ == "__main__":
    unittest.main()
