"""City dioramas (web/data/game/<id>.json, pipeline/build/game_city.py): file invariants and the geometry helpers."""
import gzip
import json
import re
import unittest
from pathlib import Path

from pipeline import sources
from pipeline.build import game_city as G

ROOT = Path(__file__).resolve().parent.parent
KEYS = ["id", "name", "name_en", "province", "state_abbr", "origin", "half_m", "map", "osm_date", "sources", "rules",
        "buildings", "roads", "water", "rivers", "parks", "rail", "stations", "markets", "landmarks", "terrain", "stats",
        "kind", "former", "base", "land", "reefs", "buildings_ms"]
MANIFEST = ROOT / "web/data/game/manifest.json"


class Files(unittest.TestCase):
    def setUp(self):
        self.states = {s["abbr"]: s["name"] for s in json.loads((ROOT / "web/data/states.json").read_text())}

    def scenes(self):
        """(id, text) of the fallback files and, when built locally, every scene of the archive."""
        man = json.loads(MANIFEST.read_text())
        out = [(i, (ROOT / "web/data/game" / f"{i}.json").read_text()) for i in G.FALLBACK]
        arc = ROOT / "web" / man["archive"]["dev_url"]
        if arc.exists():
            out += [(i, txt) for i, txt in read_archive(arc, man) if i not in G.FALLBACK]
        return out

    def test_each_city(self):
        for cid, txt in self.scenes():
            with self.subTest(cid):
                c = {"id": cid}
                d = json.loads(txt)
                self.assertEqual(list(d), KEYS + (["occupied_since", "occupier_built"] if cid in G.OCCUPIED else []))
                if cid in G.OCCUPIED:  # J9: structures kept and flagged; names in Vietnamese only
                    self.assertEqual(d["occupied_since"], G.OCCUPIED[cid])
                    self.assertIs(d["occupier_built"], True)
                    self.assertTrue(d["buildings"] or d["buildings_ms"], "the structures are drawn")
                    self.assertTrue(any("occupier_built" in r and G.OCCUPIER_RULE in r for r in d["rules"]))
                    names = [x["name"] for k in ("landmarks", "stations", "markets") for x in d[k]]
                    self.assertFalse([n for n in names if re.search(r"[\u2e80-\u9fff\uac00-\ud7af]", n)], names)
                    self.assertTrue(all(l.get("name_en") is None for l in d["landmarks"]))
                self.assertEqual(d["id"], c["id"])
                self.assertEqual(d["province"], self.states[d["state_abbr"]])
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

                srcs, ms = [0, 0, 0, 0], {0: 0, 3: 0, 4: 0}
                for key, allowed, tally in (("buildings", (0, 1, 2, 3), srcs), ("buildings_ms", (0, 3, 4), ms)):
                    for b in d[key]:
                        self.assertGreaterEqual(b[0], 0)
                        self.assertIn(b[1], allowed)
                        self.assertEqual(b[0] == 0, b[1] == 0)
                        tally[b[1]] += 1
                        pts = coords(b, 2)
                        self.assertGreaterEqual(len(pts), 3)
                        self.assertNotEqual(pts[0], pts[-1])
                st = d["stats"]
                self.assertEqual([st["no_height"], st["with_height"], st["with_levels"], st["with_ghsl"]], srcs)
                self.assertEqual([st["ms_no_height"], st["ms_with_ghsl"], st["ms_with_height"]], [ms[0], ms[3], ms[4]])
                self.assertEqual(st["ms_kept"], len(d["buildings_ms"]))
                self.assertLessEqual(st["ms_kept"], st["ms_in_square"] - st["ms_overlap_osm"])
                self.assertLessEqual(len(d["buildings"]) + len(d["buildings_ms"]), G.MAX_BUILDINGS)
                self.assertEqual(bool(d["buildings_ms"]), "h3_ms_buildings" in d["sources"])
                self.assertIn(d["kind"], ("centre", "seat", "island"))
                self.assertIn(d["base"], ("land", "sea"))
                for r in d["land"] + d["reefs"]:
                    self.assertGreaterEqual(len(coords(r, 0)), 3)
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
                self.assertTrue(all(l["from"] in ("wonders", "osm", "places") for l in d["landmarks"]))
                t = d["terrain"]
                self.assertEqual(len(t["z"]), t["n"] ** 2)
                self.assertTrue(all(isinstance(z, int) and z >= 0 for z in t["z"]))


def read_archive(path, man):
    """Every scene of the local PMTiles archive, read with the pmtiles library by the manifest's tile addresses."""
    from pmtiles.reader import MmapSource, Reader
    with open(path, "rb") as f:
        r = Reader(MmapSource(f))
        return [(c["id"], gzip.decompress(r.get(*c["tile"])).decode()) for c in man["cities"]]


class Manifest(unittest.TestCase):
    def setUp(self):
        self.man = json.loads(MANIFEST.read_text())

    def test_cities(self):
        m = self.man
        cs = m["cities"]
        self.assertEqual(len(cs), 65)
        self.assertEqual(m["totals"]["by_kind"], {"centre": 34, "island": 2, "seat": 29})
        self.assertEqual(len({c["id"] for c in cs}), 65)
        states = {s["abbr"] for s in json.loads((ROOT / "web/data/states.json").read_text())}
        self.assertEqual({c["state_abbr"] for c in cs if c["kind"] == "centre"}, states)  # one centre per province
        self.assertEqual({c["id"] for c in cs if c["fallback"]}, set(G.FALLBACK))
        self.assertEqual(len({tuple(c["tile"]) for c in cs}), 65)
        for s in m["sources"]:
            self.assertIn(s, sources.BY_ID)
        self.assertEqual(m["totals"]["gz"], sum(c["gz"] for c in cs))
        self.assertEqual(m["totals"]["bytes"], sum(c["bytes"] for c in cs))
        for c in cs:
            w, s, e, n = c["bounds"]
            self.assertTrue(w < c["lon"] < e and s < c["lat"] < n)
            self.assertEqual(G.tile_of(c["map"]["x"], c["map"]["y"], m["tiling"]["world"]), tuple(c["tile"]))
            self.assertLessEqual(c["gz"], G.SIZE[c["kind"]]["max_gz"] + 5000 if c["id"] not in G.FALLBACK
                                 else G.MAX_GZ + 5000)
        a = m["archive"]
        self.assertRegex(a["file"], r"^vnciv_game_[0-9a-f]{10}\.pmtiles$")
        self.assertEqual(a["url"], f"{G.TILES_ORIGIN}/{a['file']}")
        self.assertTrue(a["sha256"].startswith(a["file"][11:21]))

    def test_archive_matches_manifest(self):
        import hashlib
        a = self.man["archive"]
        path = ROOT / "web" / a["dev_url"]
        if not path.exists():
            self.skipTest("no local archive (web/dev/game): build it with pipeline.build.game_city")
        data = path.read_bytes()
        self.assertEqual(len(data), a["bytes"])
        self.assertEqual(hashlib.sha256(data).hexdigest(), a["sha256"])
        got = dict(read_archive(path, self.man))
        for c in self.man["cities"]:
            self.assertEqual(len(got[c["id"]].encode()), c["bytes"])
            self.assertEqual(json.loads(got[c["id"]])["id"], c["id"])
        for i in G.FALLBACK:  # the archive copy is the file served with the site
            self.assertEqual(got[i], (ROOT / "web/data/game" / f"{i}.json").read_text())


class Helpers(unittest.TestCase):
    def test_ms_new_skips_overlaps(self):
        sq = lambda x, y, s=10: [(x, y), (x + s, y), (x + s, y + s), (x, y + s)]
        osm = [sq(0, 0), sq(100, 100, 30)]
        ms = [sq(2, 2, 6), sq(105, 105, 5), sq(50, 50), sq(95, 95, 50)]  # inside, inside, free, holds an OSM centre
        self.assertEqual(G.ms_new(osm, ms), [2])

    def test_quadkey(self):
        self.assertEqual(G.quadkey(105.85, 21.03), "132210112")  # a partition file name of the Hà Nội footprints
        self.assertEqual(len(G.quadkey(0, 0, 3)), 3)

    @unittest.skipUnless((Path(__file__).resolve().parent.parent / "data/raw/sapnhap_bando_official").is_dir(), "needs data/raw/sapnhap_bando_official (gitignored)")
    def test_city_list(self):
        cl = G.city_list()
        self.assertEqual(len(cl), 65)
        by = {c["id"]: c for c in cl}
        # the merger map's centres: Bắc Ninh → the former Bắc Giang seat, Gia Lai → Quy Nhơn, Lào Cai → Yên Bái
        self.assertEqual(by["bac-giang"]["kind"], "centre")
        self.assertEqual(by["bac-ninh"]["kind"], "seat")
        self.assertEqual((by["quy-nhon"]["kind"], by["pleiku"]["kind"]), ("centre", "seat"))
        self.assertEqual((by["yen-bai"]["kind"], by["lao-cai"]["kind"]), ("centre", "seat"))
        self.assertEqual(by["hcm"]["centre_way"], 39514795)
        self.assertEqual({c["id"] for c in cl if c["kind"] == "island"}, {"hoang-sa", "truong-sa"})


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

    def test_rail_kind_skips_underground_and_service(self):
        self.assertEqual(G.rail_kind({"railway": "rail"}), 0)
        self.assertEqual(G.rail_kind({"railway": "subway", "layer": "1"}), 1)
        self.assertIsNone(G.rail_kind({"railway": "subway", "tunnel": "yes"}))
        self.assertIsNone(G.rail_kind({"railway": "subway", "layer": "-1"}))
        self.assertIsNone(G.rail_kind({"railway": "rail", "service": "siding"}))


if __name__ == "__main__":
    unittest.main()
