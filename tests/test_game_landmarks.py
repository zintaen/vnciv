"""Landmark registry of the role-play mode (web/data/game/landmarks.json, pipeline/build/game_landmarks.py)."""
import gzip
import json
import math
import subprocess
import unittest
from pathlib import Path

from pipeline.build import game_landmarks as G

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web/data/game/landmarks.json"


def pairs(f):
    return [(f[i], f[i + 1]) for i in range(0, len(f) - 1, 2)]


class Geometry(unittest.TestCase):
    def test_centroid_sign(self):  # (a sign slip once mirrored every place through the scene origin)
        sq = [(10, 20), (14, 20), (14, 24), (10, 24)]
        self.assertGreater(G.ring_area(sq), 0)
        self.assertEqual(G.centroid(sq), (12, 22))
        self.assertEqual(G.centroid(sq[::-1]), (12, 22))

    def test_main_axis(self):
        a, L, W = G.main_axis([(0, 0), (40, 0), (40, 10), (0, 10)])
        self.assertAlmostEqual(math.degrees(a), 90, 3)
        self.assertEqual((round(L), round(W)), (40, 10))

    def test_structural(self):
        self.assertTrue(G.structural({"name": "Chùa X", "amenity": "place_of_worship"}))
        self.assertTrue(G.structural({"name": "X", "building": "yes", "wikidata": "Q1"}))
        self.assertFalse(G.structural({"name": "Hà Nội", "wikidata": "Q1858", "place": "city"}))
        self.assertFalse(G.structural({"name": "Lê Đức Thọ", "highway": "primary", "bridge": "yes"}))
        self.assertTrue(G.structural({"name": "Cầu Rồng", "highway": "primary", "bridge": "yes"}))

    def test_template(self):
        self.assertEqual(G.template("Chùa Quán Sứ", {}), "pagoda")
        self.assertEqual(G.template("Tháp Tài chính Bitexco", {"height": "262"}), "tower_modern")
        self.assertEqual(G.template("Tháp Bánh Ít", {}, "GLA"), "cham_tower")
        self.assertEqual(G.template("Nhà thờ Lớn", {}), "church")

    def test_merge_same_item(self):
        a = dict(wd="Q5", ring=None, parts=[], line=[(0, 0), (100, 0)])
        b = dict(wd="Q5", ring=None, parts=[], line=[(0, 0), (300, 0)])
        c = dict(wd=None, ring=None, parts=[], line=None)
        out = G.merge_same_item([a, b, c])
        self.assertEqual(len(out), 2)
        self.assertEqual(out[0]["line"], [(0, 0), (300, 0)])
        self.assertEqual(len(out[0]["lines"]), 2)


    def test_placement_issues(self):
        row = dict(template="pagoda", x=5.0, y=5.0, ring=[0, 0, 10, 0, 10, 10, 0, 10],
                   parts=[[6, 0, "", 0, "", "", 0, 0, 10, 0, 10, 10, 0, 10]])
        self.assertEqual(G.placement_issues(row, [], [], []), [])
        self.assertIn("on a main road", G.placement_issues(row, [(2, [(-5, 5), (15, 5)])], [], []))
        self.assertEqual(G.placement_issues(row, [(4, [(-5, 5), (15, 5)])], [], []), [])  # (a lane: not checked)
        self.assertIn("on a railway", G.placement_issues(row, [], [[(5, -5), (5, 15)]], []))
        self.assertIn("across a shore", G.placement_issues(row, [], [], [[(-5, 5), (5, 5)]]))
        self.assertEqual(G.placement_issues(row, [], [], [[(-50, -50), (50, -50), (50, 50), (-50, 50), (-50, -50)]]), [])  # islet
        self.assertEqual(G.placement_issues(row, [], [], [[(-5, 0), (0, 0), (0, 5), (-5, 5), (-5, 0)]]), [])  # a pond beside it
        self.assertTrue(G.placement_issues(dict(row, x=12.0), [], [], []))  # 7 m off its centroid
        model = dict(min=[-5, 0, -5], size=[10, 9, 10])
        self.assertEqual(G.placement_issues(row, [], [], [], model), [])
        self.assertTrue(G.placement_issues(row, [], [], [], dict(min=[-2, 0, -5], size=[30, 9, 10])))
        self.assertEqual(G.placement_issues(dict(row, template="bridge"), [(1, [(-5, 5), (15, 5)])], [], []), [])

    def test_bridge_models_at_their_towers(self):
        """A cable-stayed bridge's model stands at the middle between its two towers on the map (Cần Thơ's stood 355 m off, at the middle of the whole bridge)."""
        spans = json.loads((ROOT / "web/data/game/portals.json").read_text())["spans"]
        n = 0
        for r in json.loads(OUT.read_text())["landmarks"]:
            for m in (r.get("models") or []) if r["template"] == "bridge" else []:
                k = 111195 * math.cos(math.radians(m["lat"]))
                d = [math.hypot(((a + c) / 2 - m["lon"]) * k, ((b + e) / 2 - m["lat"]) * 111195) for a, b, c, e, _ in spans]
                if min(d) < 1500:
                    n += 1
                    self.assertLess(min(d), 5, r["name"])
        self.assertGreater(n, 0)

    def test_clip_runs(self):
        line = [(-100, 0), (-50, 0), (0, 0), (50, 0), (100, 0), (100, 100)]
        self.assertEqual(G.clip_runs(line, (-10, -10, 10, 10)), [[(-50, 0), (0, 0), (50, 0)]])
        self.assertEqual(G.clip_runs([(-100, 0), (100, 0)], (-10, -10, 10, 10)), [[(-100, 0), (100, 0)]])  # (no vertex inside)


class File(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = json.loads(OUT.read_text())
        cls.rows = cls.d["landmarks"]

    def test_shape(self):
        d = self.d
        for k in ("version", "built", "osm_date", "sources", "rules", "stats", "landmarks"):
            self.assertIn(k, d)
        for k in ("candidates", "merge", "wikidata", "fame", "tiers", "status", "geometry", "template", "copyright"):
            self.assertTrue(d["rules"][k])
        from pipeline import sources
        ids = {s["id"] for s in sources.SOURCES}
        self.assertTrue(set(d["sources"]) <= ids, set(d["sources"]) - ids)

    def test_rows(self):
        ids = [r["id"] for r in self.rows]
        self.assertEqual(len(ids), len(set(ids)))
        fames = [r["fame"] for r in self.rows]
        self.assertEqual(fames, sorted(fames, reverse=True))
        for r in self.rows:
            with self.subTest(r["id"]):
                self.assertIn(r["tier"], "ABC")
                self.assertIn(r["template"], {t for t, _ in G.TYPE_NAMES} | {"tower", "tower_modern", "civic"})
                self.assertEqual(r["fame"], G.fame(r["sitelinks"], r["flags"]))
                if r["scene"]:
                    self.assertLessEqual(max(abs(r["x"]), abs(r["y"])), 2500)
                else:
                    self.assertTrue(-90 < r["lat"] < 90 and 100 < r["lon"] < 120)

    def test_no_generic_items(self):
        """No place takes the Wikidata item of a city, a person, a date or a concept (the OSM tag or a plain name)."""
        bad = {"Q1858", "Q25282", "Q3947", "Q16970", "Q330284", "Q345", "Q2395", "Q489815"}
        self.assertFalse([r["name"] for r in self.rows if r["wd"] in bad])
        top = [r["name"] for r in self.rows if r["rank"] and r["rank"] <= 12]
        for name in ("Hoàng thành Thăng Long", "Dinh Độc Lập", "Văn Miếu – Quốc Tử Giám"):
            self.assertIn(name, top)

    def test_scene_landmarks(self):
        """Inside a scene: known landmarks are tier A at their OSM place (within 40 m of the scene's own point for the
        same Wikidata item), one row per item, and no drawn part overlaps a main road."""
        must = {"hcm": ["Dinh Độc Lập", "Nhà thờ Đức Bà Sài Gòn", "Chợ Bến Thành", "Nhà hát Thành phố",
                        "Bưu điện Trung tâm Sài Gòn"],
                "hn": ["Nhà hát Lớn", "Cột cờ Hà Nội", "Cầu Long Biên", "Đền Ngọc Sơn", "Tháp Rùa", "Cầu Thê Húc"],
                "dn": ["Cầu Rồng"]}
        for sid, names in must.items():
            C = json.loads((ROOT / f"web/data/game/{sid}.json").read_text())
            pt = {l["wiki"]: l for l in C["landmarks"] if l.get("wiki")}
            roads = [pairs(r[1:]) for r in C["roads"] if r[0] <= 3]
            rows = [r for r in self.rows if r["scene"] == sid]
            wds = [r["wd"] for r in rows if r["wd"]]
            self.assertEqual(len(wds), len(set(wds)), sid)
            for n in names:
                r = next((r for r in rows if r["name"] == n), None)
                self.assertIsNotNone(r, n)
                self.assertEqual(r["tier"], "A", n)
                self.assertTrue(r.get("parts") or r.get("lines"), n)
            for r in rows:
                if r["tier"] not in "AB":
                    continue
                if r["template"] != "bridge" and r["wd"] in pt:
                    q = pt[r["wd"]]
                    self.assertLess(math.hypot(q["x"] - r["x"], q["y"] - r["y"]), 40, r["name"])
                if r["template"] == "bridge":
                    continue
                for p in r.get("parts") or []:
                    ring = pairs(p[6:])
                    self.assertFalse(any(G.ring_hits_line(ring, rd, 2.0) for rd in roads), r["name"])

    def test_models(self):
        """Every tier-A kit model (kit.json assets with a landmark key) is its row's asset, in that scene's packs, and
        no wider than its OSM outline by more than 12 m (it stands where OSM puts the place)."""
        kit = json.loads((ROOT / "web/assets/game/kit.json").read_text())
        by = {r["id"]: r for r in self.rows}
        lm = {n: a for n, a in kit["assets"].items() if a.get("landmark")}
        self.assertTrue(lm)
        for n, a in lm.items():
            r = by[a["landmark"]["id"]]
            if r["scene"] is None:  # outside the scenes: placed by the country layer from the row's models
                m = next(m for m in r["models"] if m["asset"] == n)
                self.assertEqual((r["status"], r["tier"], r["asset"]), ("modelled", "A", r["models"][0]["asset"]), n)
                self.assertTrue(a["pack"].startswith("lma-vn-") and not any(a["pack"] in v for v in kit["scenes"].values()))
                self.assertLess(math.hypot((m["lon"] - r["lon"]) * 104e3, (m["lat"] - r["lat"]) * 111e3), 6000, n)
                continue
            self.assertEqual((r["asset"], r["status"], r["tier"]), (n, "modelled", "A"))
            self.assertIn(a["pack"], kit["scenes"][r["scene"]])
            ring = (pairs(r["ring"]) if r.get("ring") else []) + [q for ln in r.get("lines") or [] for q in pairs(ln)]  # (a bridge: its ways too)
            w = max(max(p[0] for p in ring) - min(p[0] for p in ring), max(p[1] for p in ring) - min(p[1] for p in ring))
            w = max(w, a["landmark"].get("site", [None, 0])[1])  # (the islet it brings, measured from OSM)
            self.assertLess(max(a["size"][0], a["size"][2]), w + 12, n)
        self.assertEqual(sum(len(r.get("models") or [1]) for r in self.rows if r["status"] == "modelled"), len(lm))

    # checked by eye (lm-int): the model crosses the OSM water line by design
    SHORE_OK = {"vn:q1186292": "Chùa Một Cột's stair rises from the bank over the pond's edge",
                "hcm:q638512": "OSM maps Bitexco's podium water feature along its curved base"}

    def test_placement(self):
        """Every tier A/B row with a place stands within 5 m of its OSM outline's centroid, and no part (nor a kit
        model's footprint, a site's models at their own anchors) is on a main road or railway or across a shore (the OSM
        ones kept with the row: near). Rows outside the squares carry map (atlas map units) and x = y = 0."""
        kit = json.loads((ROOT / "web/assets/game/kit.json").read_text())["assets"]
        bad, n = [], 0
        for r in self.rows:
            if r["tier"] not in "AB" or "x" not in r:
                continue
            if not r["scene"]:
                self.assertEqual((r["x"], r["y"]), (0, 0), r["name"])
                self.assertEqual(len(r["map"]), 2, r["name"])
            self.assertIn("near", r, r["name"])
            nr = r["near"]
            roads = [(rd[0], pairs(rd[1:])) for rd in nr.get("roads", [])]
            rail, water = [pairs(t) for t in nr.get("rail", [])], [pairs(w) for w in nr.get("water", [])]
            n += 1
            ms = [m for m in r.get("models") or [] if m.get("map") and m["asset"] in kit]
            issues = G.placement_issues(r, roads, rail, water, kit.get(r["asset"]) if r["asset"] and not ms else None)
            for m in ms:  # (a site's models at their own anchors, in the row's frame)
                at = dict(template=r["template"], tags=r.get("tags"), grounds=r.get("ring"), x=(m["map"][0] - r["map"][0]) * 200, y=(r["map"][1] - m["map"][1]) * 200)
                issues += [f"{m['asset']}: {i}" for i in G.placement_issues(at, roads, rail, water, kit[m["asset"]])]
            if r["id"] in self.SHORE_OK:
                issues = [i for i in issues if not i.endswith("across a shore")]
            if issues:
                bad.append((r["id"], r["name"], issues))
        self.assertGreater(n, 80)
        self.assertEqual(bad, [])


class Client(unittest.TestCase):
    def test_node(self):
        """landmarks.js (parametric forms, sites, night anchors) and lmdraw.js (night lighting) node self-tests."""
        for t in ("landmarks.test.mjs", "lmdraw.test.mjs"):
            out = subprocess.run(["node", f"web/js/ext/game/{t}"], cwd=ROOT, capture_output=True, text=True)
            self.assertEqual(out.returncode, 0, out.stdout + out.stderr)


if __name__ == "__main__":
    unittest.main()
