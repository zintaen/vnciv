"""Travel network of the role-play mode (web/data/game/travel.json, pipeline/build/game_travel.py): file invariants."""
import json
import unittest
from pathlib import Path

from pipeline import sources
from pipeline.build import game_travel as T

ROOT = Path(__file__).resolve().parent.parent
P = ROOT / "web/data/game/travel.json"
MODES = {"rail": "osm_track", "air": "great_circle", "road": "osm_road", "ferry": "osm_ferry"}


@unittest.skipUnless(P.exists(), "travel.json not built")
class Travel(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = json.loads(P.read_text())
        cls.ids = {n["id"] for n in cls.d["nodes"]}
        w = json.loads((ROOT / "web/data/world.json").read_text())
        cls.W, cls.H = w["width"], w["height"]

    def test_shape(self):
        d = self.d
        self.assertEqual(d["version"], 1)
        self.assertEqual(set(d["rules"]), {"rail", "air", "road", "ferry", "nodes", "distances"})
        for s in d["sources"]:
            self.assertIn(s, sources.BY_ID)
        self.assertEqual(len(self.ids), len(d["nodes"]))

    @unittest.skipUnless((Path(__file__).resolve().parent.parent / "data/raw/sapnhap_bando_official").is_dir(), "needs data/raw/sapnhap_bando_official (gitignored)")
    def test_nodes_cover_game_cities(self):
        from pipeline.build.game_city import city_list
        self.assertLessEqual({c["id"] for c in city_list()}, self.ids)

    def test_legs(self):
        seen = set()
        for L in self.d["legs"]:
            with self.subTest(L["id"]):
                self.assertNotIn(L["id"], seen)
                seen.add(L["id"])
                self.assertIn(L["a"], self.ids)
                self.assertIn(L["b"], self.ids)
                self.assertNotEqual(L["a"], L["b"])
                self.assertIn(L["mode"], MODES)
                train = L["basis"] == "dsvn_timetable"  # a direct train: the timetable's km, not estimated
                self.assertEqual(L["basis"], "dsvn_timetable" if train else MODES[L["mode"]])
                self.assertIsInstance(L["km"], int)
                self.assertGreater(L["km"], 0)
                self.assertIs(type(L["estimated"]), bool)
                self.assertIs(L["estimated"], not train)
                if L["mode"] == "air":
                    self.assertEqual(L["km"] % 10, 0)
                p = L["path"]
                self.assertEqual(len(p) % 2, 0)
                self.assertGreaterEqual(len(p), 4)
                for i in range(0, len(p), 2):
                    self.assertTrue(0 <= p[i] <= self.W and 0 <= p[i + 1] <= self.H, (p[i], p[i + 1]))
                for s in L["sources"]:
                    self.assertIn(s, sources.BY_ID)

    def test_hn_hcm_rail(self):
        adj = {}
        for L in self.d["legs"]:
            if L["basis"] == "osm_track":  # (the OSM network's length; the direct train legs carry the timetable's km)
                adj.setdefault(L["a"], []).append((L["b"], L["km"], None))
                adj.setdefault(L["b"], []).append((L["a"], L["km"], None))
        dist, _ = T.dijkstra(adj, "hn", {"hcm"})
        self.assertIn("hcm", dist)
        self.assertTrue(1650 <= dist["hcm"] <= 1800, dist["hcm"])
        self.assertEqual(self.d["stats"]["hn_hcm_rail_km"], dist["hcm"])

    def test_train_legs(self):
        # dsvn: the timetable's through trains as direct legs, e.g. Hà Nội – Đà Nẵng (SE17–SE20, 791 km), along track legs
        legs = {L["id"]: L for L in self.d["legs"]}
        trains = [L for L in legs.values() if L["basis"] == "dsvn_timetable"]
        self.assertEqual(len(trains), self.d["stats"]["train_legs"])
        dn = legs["train-dn-hn"]
        self.assertEqual((dn["mode"], dn["km"]), ("rail", 791))
        self.assertLessEqual({"SE19", "SE20"}, set(dn["via"]))
        self.assertEqual(legs["train-hcm-hn"]["km"], 1726)
        track = {frozenset((L["a"], L["b"])) for L in legs.values() if L["basis"] == "osm_track"}
        for L in trains:
            self.assertNotIn(frozenset((L["a"], L["b"])), track, L["id"])  # only where no track leg joins them
            self.assertIn("transit_dsvn", L["sources"])
            parts = [legs[i] for i in L["legs"]]
            self.assertTrue(all(p["basis"] == "osm_track" for p in parts))
            self.assertAlmostEqual(sum(p["km"] for p in parts), L["km"], delta=0.08 * L["km"])

    def test_centres_connected(self):
        touched = {x for L in self.d["legs"] for x in (L["a"], L["b"])}
        for n in self.d["nodes"]:
            if n["kind"] == "centre":
                self.assertIn(n["id"], touched, n["id"])

    def test_air_only_listed_routes(self):
        r = json.loads((ROOT / "web/data/air_routes.json").read_text())
        listed = {frozenset((x["a"], x["b"])) for x in r["domestic"]}
        for L in self.d["legs"]:
            if L["mode"] == "air":
                self.assertIn(frozenset((L["ends"]["a"]["iata"], L["ends"]["b"]["iata"])), listed)


class Helpers(unittest.TestCase):
    def test_dijkstra_walk(self):
        adj = {"a": [("b", 1, "x"), ("c", 5, "y")], "b": [("a", 1, "x"), ("c", 1, "z")], "c": [("b", 1, "z")]}
        dist, par = T.dijkstra(adj, "a")
        self.assertEqual(dist["c"], 2)
        self.assertEqual([t for _, _, t in T.walk(par, "a", "c")], ["x", "z"])

    def test_mst_connects(self):
        pts = [(105, 21), (106, 21), (108, 16), (106.7, 10.8)]
        e = T.mst(pts)
        self.assertEqual(len(e), 3)
        self.assertEqual({i for p in e for i in p}, {0, 1, 2, 3})

    def test_hav(self):
        self.assertAlmostEqual(T.hav(0, 0, 1, 0), 111.19, places=1)


if __name__ == "__main__":
    unittest.main()
