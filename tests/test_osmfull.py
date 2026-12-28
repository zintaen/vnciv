"""Stream osmfull: the OSM tag → family/archetype map (web/data/catalog/osm_map.json), the inference rules
(catalog/infer.json) and the street tiles' conflation helpers. Pure: no raw data needed."""
import json
import unittest

from pipeline.build import osm_full as OF
from pipeline.build import game_streets as GS
from pipeline.fetch import ROOT

INFER = json.loads((ROOT / "web/data/catalog/infer.json").read_text())


class TestMap(unittest.TestCase):
    M = OF.load_map()

    def test_families_and_archetypes(self):
        c = lambda t: OF.classify(t, self.M)  # noqa: E731
        self.assertEqual(c({"natural": "tree", "species": "Delonix regia"}), ("tree", "flora.tree.tree_phuong"))
        self.assertEqual(c({"natural": "tree", "genus": "Dracontomelon"}), ("tree", "flora.tree.tree_sau"))
        self.assertEqual(c({"natural": "tree", "species": "Ficus racemosa"}), ("tree", "flora.tree.cay_da"))  # (its genus)
        self.assertEqual(c({"natural": "tree", "name": "Cây Sấu"}), ("tree", "flora.tree.tree_sau"))
        self.assertEqual(c({"natural": "tree"}), ("tree", None))  # (no species: the fill rule picks it)
        self.assertEqual(c({"building": "yes", "religion": "buddhist"}), ("building", "building.worship.pagoda_small"))
        self.assertEqual(c({"building": "no", "highway": "residential"}), ("road", None))
        self.assertEqual(c({"traffic_sign": "VN:P.102"}), ("sign", "prop.sign.noentry"))  # (the longest prefix)
        self.assertEqual(c({"traffic_sign": "VN:P.127"}), ("sign", "prop.sign.prohibit"))
        self.assertEqual(c({"amenity": "restaurant", "cuisine": "vietnamese;noodle"}), ("food", "prop.stall.pho_stall"))
        self.assertEqual(c({"power": "pole", "transformer": "distribution"}), ("power_pole", "prop.street.pole_transformer"))
        self.assertEqual(c({"landuse": "aquaculture", "produce": "shrimp"}), ("landuse", "structure.aquaculture.shrimp_pond"))
        self.assertIsNone(c({"foo": "bar"}))

    def test_every_id_is_catalog_shaped_and_pending_listed(self):
        m = json.loads(OF.MAP.read_text())
        ids = {a for f in m["families"] for a in [f.get("arch")] + [v for b in f.get("by", []) for v in b.get("map", {}).values()] if a}
        ids |= {v for t in m["tables"].values() for v in t.values()}
        for i in ids:
            self.assertRegex(i, r"^(person|vehicle|vessel|aircraft|rail|animal|flora|building|structure|prop|fx)(\.[a-z0-9_]+){2,3}$")
        for i in m["pending"]["ids"]:
            self.assertIn(i, ids)
        for f in m["families"]:  # every family a stand-in can draw is reachable
            self.assertTrue(f["when"])


class TestInfer(unittest.TestCase):
    def test_heights(self):
        H, T = INFER["height"], INFER["height_by_tag"]
        self.assertEqual(GS.infer_height(H, T, {"building": "hut"}, 50, "city", 0), (round(3.2 * 10), "h.by_tag"))
        dm, rid = GS.infer_height(H, T, None, 60, "city", 7)
        self.assertEqual(rid, "h.tube_city")
        self.assertTrue(3 * 33 <= dm <= 5 * 33)
        self.assertEqual(GS.infer_height(H, T, None, 60, "rural", 0)[1], "h.house_rural")
        self.assertEqual(GS.infer_height(H, T, None, 5000, "rural", 0)[1], "h.hall")
        self.assertTrue(all(r["nature"] == "illustrative" for r in H))
        self.assertEqual(H[-1]["when"], {})  # (a default: every building gets a rule)

    def test_roof_shares_sum_below_one(self):
        for reg, styles in INFER["roof"].items():
            if isinstance(styles, dict):
                for st, sh in styles.items():
                    if isinstance(sh, dict):
                        self.assertLessEqual(sum(sh.values()), 1.0, (reg, st))


class TestConflation(unittest.TestCase):
    def test_google_only_where_nothing_is(self):
        sq = lambda x, y, s: [(x, y), (x + s, y), (x + s, y + s), (x, y + s)]  # noqa: E731
        have = [sq(0, 0, 10)]
        cand = [sq(8, 8, 6), sq(30, 0, 5), sq(1, 1, 3), sq(5, 0, 10)]  # (a corner in it: another house; free; inside; half in it)
        self.assertEqual(GS.overlap_new(have, cand), [0, 1])
        self.assertEqual(GS.bbox_iou_new(have, [sq(0.5, 0.5, 10), sq(20, 0, 3)]), [1])

    def test_mapillary_osm_wins_by_distance_and_kind(self):
        M = OF.mly_map()
        local = lambda lo, la: (lo, la)  # noqa: E731  (the test's "lon/lat" are already metres)
        osm = [[0, 0.0, 0.0], [1, 100.0, 0.0]]
        arch = ["prop.sign.warn", "prop.street.street_lamp"]
        rows = [["warning--curve-left--g1", 4.0, 0.0, 0],     # a sign 4 m from a mapped sign: dropped
                ["regulatory--no-entry--g1", 30.0, 0.0, 0],   # far: kept, the no-entry sign
                ["object--street-light", 3.0, 0.0, 0],        # a lamp 3 m from a sign (another kind): kept
                ["object--street-light", 104.0, 0.0, 0],      # 4 m from a mapped lamp: dropped
                ["object--sign--advertisement", 50.0, 0.0, 0],  # not a thing we draw
                ["warning--x", 500.0, 0.0, 0]]                # outside the tile
        got = OF.mly_things(rows, local, 400, osm, lambda i: arch[i], M)
        self.assertEqual([g[0] for g in got], ["prop.sign.noentry", "prop.street.street_lamp"])

    def test_mapillary_token_never_required(self):
        import os
        from unittest import mock
        with mock.patch.dict(os.environ, {"MAPILLARY_TOKEN": ""}), mock.patch.object(OF, "MLY_TOKEN_FILE", "/nonexistent/x"):
            self.assertIsNone(OF.mly_token())
            OF.fetch_mapillary()  # (no token: a message, no request)

    def test_tile_bbox_inverts_the_tiling(self):
        import numpy as np
        from pipeline.build.h3grid import to_map
        tx, ty = 1141, 400
        b = OF.tile_bbox(tx, ty)
        mx, my = to_map(np.array([(b[0] + b[2]) / 2]), np.array([(b[1] + b[3]) / 2]))
        self.assertEqual((int(mx[0] // OF.SIDE), int(my[0] // OF.SIDE)), (tx, ty))


if __name__ == "__main__":
    unittest.main()
