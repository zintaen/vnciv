"""The role-play country layer (pipeline/build/game_country.py, web/data/game/country.json, web/js/ext/game/country.js)."""
import importlib.util
import gzip
import json
import math
import subprocess
import unittest
from pathlib import Path

import numpy as np

from pipeline.build import game_country as gc

ROOT = Path(__file__).resolve().parent.parent
MAN = ROOT / "web" / "data" / "game" / "country.json"


class Helpers(unittest.TestCase):
    @unittest.skipUnless((ROOT / "web" / "data" / "places.json").exists(), "places.json not built")
    def test_occupied_hoang_sa(self):
        # J9 on the country layer: structures on Hoàng Sa kept (tiles flagged occupier_built), places there unnamed
        areas = gc.occupied_areas()
        self.assertEqual([a[4] for a in areas], [1974])
        osm = {"buildings": np.array([[111.6, 16.53, 100, 0]]), "areas": {}, "lines": [(1, 0, 0, [(111.6, 16.53), (111.61, 16.54)])],
               "points": [("hamlet", "x", 111.6, 16.53), ("village", "y", 108.2, 16.05)]}
        o, n = gc.drop_occupied(osm, areas)
        self.assertEqual((len(o["buildings"]), len(o["lines"]), [p[1] for p in o["points"]], n), (1, 1, ["y"], 1))
        from pipeline.build.h3grid import to_map
        for lon, lat, since in ((111.6, 16.53, 1974), (108.2, 16.05, None), (109.12, 15.38, None)):  # Pattle, Đà Nẵng, Lý Sơn
            x, y = to_map(np.array([lon]), np.array([lat]))
            s = gc.side(9)
            self.assertEqual(gc.tile_occupied(9, int(x[0] // s), int(y[0] // s), areas), since)
        self.assertIn("built by a foreign force during the occupation since 1974", gc.RULES["occupied"])
        if list((gc.BIG / "game_osm_islands").glob("hoang-sa.osm")):  # the structures come from the islands' extract
            b = gc.island_structures({"lines": [], "buildings": np.zeros((0, 4))})["buildings"]
            self.assertGreater(((abs(b[:, 0] - 111.6) < 0.1) & (abs(b[:, 1] - 16.53) < 0.1)).sum(), 10)

    def test_rdp(self):
        xy = np.array([[0, 0], [1, 0.01], [2, 0], [3, 5], [4, 0]], float)
        self.assertEqual(gc.rdp(xy, 0.1).tolist(), [[0, 0], [2, 0], [3, 5], [4, 0]])
        self.assertEqual(len(gc.rdp(xy[:2], 1)), 2)

    def test_cut(self):
        xy = np.array([[0.5, 0.5], [2.5, 0.5], [2.5, 3.5]])
        parts = gc.cut(xy, 1.0)
        self.assertEqual([(a, b) for a, b, _ in parts], [(0, 0), (1, 0), (2, 0), (2, 1), (2, 2), (2, 3)])
        for tx, ty, pts in parts:  # each piece inside its tile
            for x, y in pts:
                self.assertTrue(tx - 1e-9 <= x <= tx + 1 + 1e-9 and ty - 1e-9 <= y <= ty + 1 + 1e-9)
        length = sum(math.dist(p, q) for _, _, pts in parts for p, q in zip(pts, pts[1:]))
        self.assertAlmostEqual(length, 5.0)

    def test_block_mode(self):
        a = np.array([[1, 1, 2, 3], [1, 2, 2, 3], [0, 0, 5, 5], [7, 7, 5, 6]], np.uint8)
        self.assertEqual(gc.block_mode(a, 2).tolist(), [[1, 2], [0, 5]])  # a 2–2 tie goes to the lower id (0)

    def test_shore_cells(self):  # the coast runs down the tile's middle, land to its west: the hexagons' cells follow it
        cls = np.full((64, 64), 6, np.uint8)
        cls[:, 40:] = 0  # (800 m of grass out at sea)
        cls[:8, 28:] = 0  # (and a bite out of the land)
        d = dict(z=9, x=150, y=100, hx=np.zeros(0), hy=np.zeros(0), cls=cls, kind=np.array([5]), end=np.array([2]), xy=np.array([[32768, 0], [32768, 65535]]))
        for xy in (d["xy"], d["xy"][::-1]):
            c = gc.shore_cells({**d, "xy": xy})
            west = xy[0][1] > xy[1][1]  # (land on the left of the way: up the tile, it is the west)
            self.assertTrue((c[:, :32] == 0).all() != west and (c[:, 32:] == 0).all() == west)

    def test_cell_rule(self):
        maj = np.array([3, 3, 3, 1, 4, 9, 4], np.uint8)
        built = np.array([0, 0, 0.3, 0.9, 0.3, 0.5, 0.1])
        elev = np.array([10, 80, 10, 0, 500, 0, 0])
        self.assertEqual(gc.cell_rule(maj, built, elev).tolist(), [2, 3, 7, 1, 7, 9, 4])

    def test_footprint(self):
        # 20 m × 10 m rectangle, long side pointing east (90° from north)
        ky = 111_194.9
        kx = ky * math.cos(math.radians(16))
        ring = [(106, 16), (106 + 20 / kx, 16), (106 + 20 / kx, 16 + 10 / ky), (106, 16 + 10 / ky)]
        lon, lat, a, ang = gc.footprint(ring)
        self.assertAlmostEqual(a, 200, delta=0.5)
        self.assertAlmostEqual(ang, 90, delta=0.1)

    def test_tile_roundtrip(self):
        G = gc.G
        h = (np.arange((G + 1) ** 2) % 3000 - 100).reshape(G + 1, G + 1)
        cls = (np.arange(G * G) % 16).reshape(G, G).astype(np.uint8)
        s = gc.side(9)
        lines = [(2, 0, 2, np.array([[0, 0], [65535, 65535]], np.uint16)),
                 (3, 40, 0, np.array([[5, 6], [7, 8], [9, 10]], np.uint16))]
        hs = (np.array([100 * s + 1.0]), np.array([50 * s + 2.0]), np.array([144.0]), np.array([45.0]))
        b = gc.encode_tile(9, 100, 50, h, cls, lines, hs, {"points": [["village", "Thôn", 1.5, 2.5]]})
        d = gc.decode_tile(b)
        self.assertEqual((d["z"], d["x"], d["y"], d["G"]), (9, 100, 50, G))
        self.assertTrue((d["h"] == h).all() and (d["cls"] == cls).all())
        self.assertEqual(d["end"].tolist(), [2, 5])
        self.assertEqual(d["xy"].tolist(), [[0, 0], [65535, 65535], [5, 6], [7, 8], [9, 10]])
        self.assertEqual((d["kind"].tolist(), d["attr"].tolist(), d["flags"].tolist()), ([2, 3], [0, 40], [2, 0]))
        self.assertEqual(d["hsize"].tolist(), [12])
        self.assertEqual(d["hangle"].tolist(), [64])
        self.assertEqual(d["hx"].tolist(), [round(65535 / s)])
        self.assertEqual(d["meta"]["points"][0][1], "Thôn")

    def test_houses_dedupe_and_cap(self):
        s = gc.side(9)
        # three footprints in one 25 m square (OSM first wins) and one apart, all in one z9 tile
        from pipeline.build.h3grid import to_map
        lon0, lat0 = 106.0, 16.0
        x0, y0 = to_map(np.array([lon0]), np.array([lat0]))
        osm = np.array([[lon0, lat0, 100.0, 10.0]])
        ms = np.array([[lon0 + 1e-6, lat0, 400.0, 20.0], [lon0 + 2e-6, lat0, 400.0, 20.0], [lon0 + 0.01, lat0, 50.0, 0.0]])
        key = (int(x0[0] // s), int(y0[0] // s))
        if (int(to_map(np.array([lon0 + 0.01]), np.array([lat0]))[0][0] // s), key[1]) != key:
            self.skipTest("test points straddle a tile")
        out, n = gc.houses(osm, ms, {key})
        self.assertEqual(n, 2)
        x, y, area, ang, total = out[key]
        self.assertEqual(total, 2)
        self.assertIn(100.0, area.tolist())  # the OSM building, not the Microsoft one on top of it
        self.assertNotIn(400.0, area.tolist())
        old = gc.MAX_HOUSES
        try:
            gc.MAX_HOUSES = 1
            out, _ = gc.houses(osm, ms, {key})
            self.assertEqual((len(out[key][0]), out[key][4]), (1, 2))
        finally:
            gc.MAX_HOUSES = old

    def test_to_lonlat_inverts_to_map(self):
        from pipeline.build.h3grid import to_map
        lon, lat = np.array([102.2, 106.0, 109.5, 111.6]), np.array([22.8, 10.8, 12.2, 16.5])
        x, y = to_map(lon, lat)
        lo, la = gc.to_lonlat(x, y)
        self.assertTrue(np.allclose(lo, lon, atol=1e-9) and np.allclose(la, lat, atol=1e-9))

    def test_bilinear(self):
        a = np.array([[0, 10], [20, 30]], np.float32)
        self.assertAlmostEqual(float(gc.bilinear(a, np.array([0.5]), np.array([0.5]))[0]), 15)
        self.assertAlmostEqual(float(gc.bilinear(a, np.array([5.0]), np.array([-3.0]))[0]), 10, places=3)  # clamped


@unittest.skipUnless(MAN.exists(), "country layer manifest not built")
class Manifest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.m = json.loads(MAN.read_text())

    def test_shape_and_sizes(self):
        m = self.m
        self.assertEqual([l["z"] for l in m["tiling"]["levels"]], gc.LEVELS)
        for lv in m["tiling"]["levels"]:
            self.assertGreater(lv["tiles"], 0)
        self.assertEqual(m["totals"]["tiles"], sum(l["tiles"] for l in m["tiling"]["levels"]))
        self.assertEqual([c["id"] for c in m["classes"]], list(range(16)))
        self.assertTrue(all(c["color"].startswith("#") and len(c["color"]) == 7 for c in m["classes"]))
        self.assertIn("Copernicus WorldDEM-90", m["attribution"])
        from pipeline import sources
        for s in m["sources"]:
            self.assertIn(s, sources.BY_ID)

    def test_every_province(self):
        p = self.m["provinces"]
        self.assertEqual(len(p), 34)
        self.assertEqual(len({x["abbr"] for x in p}), 34)
        for x in p:
            self.assertEqual(x["in_tiles"], 1.0, x["name"])
            self.assertGreater(x["tiles_z9"], 0, x["name"])
            self.assertGreaterEqual(x["classified"], 0.98, x["name"])
            self.assertAlmostEqual(sum(x["classes"].values()), 1.0, delta=0.02)

    def test_land_use_totals(self):
        t = self.m["totals"]
        self.assertEqual(sum(t["cells_by_class"].values()), t["cells"])
        # every class the rules can give from WorldCover is present somewhere in Vietnam
        for k in ("water", "rice", "crop", "forest", "urban", "industry", "aqua", "salt", "mangrove"):
            self.assertGreater(t["cells_by_class"].get(k, 0), 0, k)

    def test_travel_legs_are_drivable(self):
        tr = self.m["travel"]
        self.assertEqual(tr["rail"]["in_tiles_min"], 1.0)
        self.assertEqual(tr["road"]["in_tiles_min"], 1.0)
        self.assertGreaterEqual(tr["rail"]["on_line_mean"], 0.95)
        self.assertGreaterEqual(tr["road"]["on_line_mean"], 0.9)
        legs = json.loads((ROOT / "web/data/game/travel.json").read_text())["legs"]
        self.assertEqual(tr["rail"]["legs"], sum(l["basis"] == "osm_track" for l in legs))  # (train legs chain those)
        self.assertEqual(tr["road"]["legs"], sum(l["mode"] == "road" for l in legs))


@unittest.skipUnless(MAN.exists() and (ROOT / "web" / json.loads(MAN.read_text())["archive"]["dev_url"]).exists()
                     if MAN.exists() else False, "country layer archive not built (fresh clone)")
class Archive(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from pmtiles.reader import MmapSource, Reader
        cls.m = json.loads(MAN.read_text())
        cls.f = open(ROOT / "web" / cls.m["archive"]["dev_url"], "rb")
        cls.r = Reader(MmapSource(cls.f))

    @classmethod
    def tearDownClass(cls):
        cls.f.close()

    def tile(self, z, x, y):
        g = self.r.get(z, x, y)
        return gc.decode_tile(gzip.decompress(g)) if g else None

    def test_hash(self):
        import hashlib
        data = (ROOT / "web" / self.m["archive"]["dev_url"]).read_bytes()
        self.assertEqual(hashlib.sha256(data).hexdigest(), self.m["archive"]["sha256"])
        self.assertEqual(len(data), self.m["archive"]["bytes"])

    def test_lakes(self):
        """Mapped lakes younger than the satellite's classes and heights are water, and level: five of them, round a point well inside (3 × 3 cells)."""
        from pipeline.build.h3grid import to_map
        for name, lon, lat in (("Sông Cái", 108.774, 11.8968), ("Kẻ Gỗ", 105.9193, 18.1911), ("Hoà Bình", 105.1476, 20.7656), ("Cửa Đạt", 105.2685, 19.8969), ("Trị An", 107.1344, 11.1393)):
            x, y = (float(v[0]) / gc.side(9) for v in to_map(np.array([lon]), np.array([lat])))
            t, i, j = self.tile(9, int(x), int(y)), int(x % 1 * gc.G), int(y % 1 * gc.G)
            self.assertTrue((t["cls"][j - 1:j + 2, i - 1:i + 2] == 1).all(), name)
            self.assertEqual(int(np.ptp(t["h"][j - 1:j + 3, i - 1:i + 3])), 0, name)

    def test_scenes_and_aggregation(self):
        """Each scene's z9 tile exists; a z7 tile's classes are the 4 × 4 modes of its 16 children's samples."""
        scenes = json.loads((ROOT / "web/data/game/manifest.json").read_text())["cities"]
        s9, s7 = gc.side(9), gc.side(7)
        checked = 0
        for c in scenes:
            t = self.tile(9, int(c["map"]["x"] // s9), int(c["map"]["y"] // s9))
            self.assertIsNotNone(t, c["id"])
            self.assertEqual(t["h"].shape, (gc.G + 1, gc.G + 1))
            x7, y7 = int(c["map"]["x"] // s7), int(c["map"]["y"] // s7)
            kids = [[self.tile(9, x7 * 4 + i, y7 * 4 + j) for i in range(4)] for j in range(4)]
            if checked < 8 and all(k for row in kids for k in row):
                full = np.block([[k["cls"] for k in row] for row in kids])
                self.assertTrue((gc.block_mode(full, 4) == self.tile(7, x7, y7)["cls"]).all(), c["id"])
                checked += 1
        self.assertGreater(checked, 0)

    def test_node_loader(self):
        out = subprocess.run(["node", str(ROOT / "web/js/ext/game/country.test.mjs")], cwd=ROOT, capture_output=True,
                             text=True, timeout=600)
        self.assertEqual(out.returncode, 0, out.stderr + out.stdout)
        self.assertIn("archive ok", out.stdout)


class NodeSynthetic(unittest.TestCase):
    @unittest.skipIf(MAN.exists() and (ROOT / "web" / json.loads(MAN.read_text())["archive"]["dev_url"]).exists(),
                     "covered by Archive.test_node_loader")
    def test_node_loader_synthetic(self):
        out = subprocess.run(["node", str(ROOT / "web/js/ext/game/country.test.mjs")], cwd=ROOT, capture_output=True,
                             text=True, timeout=120)
        self.assertEqual(out.returncode, 0, out.stderr + out.stdout)


class Shore(unittest.TestCase):
    """shore_cells: open water off the coast is the sea, an islet's rim is land, a house on dry ground keeps its cell, Lý Sơn has no paddy."""

    def tile(self, x, y, cls, ring=None, houses=()):
        p = np.array(ring if ring is not None else [], float).reshape(-1, 2) / 64 * 65535
        h = np.array(houses, float).reshape(-1, 2) / 64 * 65535
        return dict(z=9, x=x, y=y, cls=np.array(cls, np.uint8), xy=p.astype(np.uint16), end=np.array([len(p)] if len(p) else [], int),
                    kind=np.array([5] if len(p) else [], int), hx=h[:, 0].astype(np.uint16), hy=h[:, 1].astype(np.uint16))

    def test_reef_without_coast_is_sea(self):
        c = np.zeros((64, 64)); c[10:20, 10:20] = 1; c[30, 30] = 4  # noqa: E702
        s = gc.shore_cells(self.tile(274, 211, c))
        self.assertEqual((int((s == 1).sum()), int(s[30, 30])), (0, 4))
        self.assertTrue((gc.shore_cells(self.tile(120, 100, np.ones((64, 64)))) == 1).all())  # a lake inland stays

    @unittest.skipUnless(importlib.util.find_spec("scipy"), "needs scipy")
    def test_banks(self):  # a lake's shore is a line with the land on its left (y down), an island's too; none at the sea, none for a pond of 1 ha; and it goes into a tile's bytes and out again
        S, m = gc.side(9), gc.UNIT / 1000
        x, y = 120 * S + 10, 100 * S + 10
        def box(u, v, w, h, *holes):
            r = lambda u, v, w, h: [(x + u * m, -(y + v * m)), (x + (u + w) * m, -(y + v * m)), (x + (u + w) * m, -(y + (v + h) * m)), (x + u * m, -(y + (v + h) * m)), (x + u * m, -(y + v * m))]  # noqa: E731
            return {"type": "Polygon", "coordinates": [r(u, v, w, h), *(r(*q) for q in holes)]}
        far = lambda p: np.zeros(len(p), bool)  # noqa: E731
        got = gc.banks([box(0, 0, 500, 500, (200, 200, 100, 100)), box(500, 0, 400, 500), box(2000, 0, 100, 100), box(0, 1000, 2000, 50)], far, {(120, 100)})[120, 100]
        P = [q.astype(float) / 65535 * S + (120 * S, 100 * S) - (x, y) for q in got]
        area = sorted(round(float(((p[:-1, 0] * p[1:, 1]) - (p[1:, 0] * p[:-1, 1])).sum() / 2 / m / m / 10000)) for p in P)
        self.assertEqual(area, [-1, 45])  # (clockwise round the water: > 0 with y down; the island the other way)
        half = gc.banks([box(0, 0, 500, 500)], lambda p: p[:, 0] > x + 500 * m, {(120, 100)})[120, 100]
        self.assertAlmostEqual(sum(float(np.hypot(*np.diff(q.astype(float) / 65535 * S / m, axis=0).T).sum()) for q in half), 1435, delta=25)  # (three sides of 500 m, two corners rounded)
        cls, line = np.zeros((gc.G, gc.G), np.uint8), (1, 2, 0, np.array([[1, 2], [3, 4]], np.uint16))
        raw = gc.encode_tile(9, 120, 100, np.zeros((gc.G + 1, gc.G + 1), np.int16), cls, [line], None, {})
        at = 32 + 2 * (gc.G + 1) ** 2
        for k in range(2):  # (twice: the old banks go)
            head, rest = gc.with_banks(raw[:32], raw[at:], got[:1])
            raw = head + raw[32:at] + rest
            d = gc.decode_tile(raw)
            self.assertEqual((d["kind"].tolist(), d["attr"].tolist(), d["xy"][:2].tolist(), d["xy"][2:].tolist(), d["meta"] is not None), ([1, 6], [2, 0], [[1, 2], [3, 4]], got[0].tolist(), True))

    @unittest.skipUnless(importlib.util.find_spec("scipy"), "needs scipy")
    def test_shrimp(self):  # fields amid ponds are ponds; a few ponds in rice country leave it as it is
        G = gc.G; c = np.full((G, G), 9, np.uint8); c[20:40, 20:40] = 2; r = np.full((G, G), 2, np.uint8); r[30:34, 30:34] = 9  # noqa: E702
        for m, want in ((c, 9), (r, 2)):
            self.assertEqual(int(gc.shrimp({(5, 5): m})({"x": 5, "y": 5, "cls": m})[25, 25]), want)

    def test_ponds(self):  # water on low ground is ponds: not a mapped river or lake, not at the sea, not a reservoir up a valley
        c = np.full((64, 64), 1); c[:, 60:] = 0; c[50:, :10] = 2  # noqa: E702
        S, h = gc.side(9), np.full((65, 65), 20); h[:9, :9] = 900  # noqa: E702
        x0, x1, y0, y1 = 120 * S + S * 20 / 64, 120 * S + S * 30 / 64, -100 * S, -101 * S
        lake = {"type": "Polygon", "coordinates": [[(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)]]}
        d = {**self.tile(120, 100, c, [(40.5, 0), (40.5, 63.9)]), "h": h}
        d["kind"][:] = 3
        c[30:40, 44:56] = 2; c[35, 50] = 1  # noqa: E702  (a flooded field)
        d["cls"] = np.array(c, np.uint8)
        s = gc.ponds({(120, 100): [lake]})(d)
        self.assertEqual(int(s[35, 50]), 2)
        self.assertEqual([int(s[j, i]) for j, i in ((30, 15), (30, 25), (30, 40), (10, 50), (30, 59), (30, 61), (4, 4), (55, 5))], [9, 1, 1, 9, 1, 0, 1, 2])
        c = np.full((64, 64), 1); c[20:23, 20:23] = 2; c[21, 21] = 1  # noqa: E702  (houses on water: land by its land; over a mapped river and a canal's line it stays; amid ponds a pond's bank)
        d = {**self.tile(120, 100, c, [(40.5, 0), (40.5, 63.9)], [(21.5, 21.5), (25.5, 21.5), (40.5, 21.5), (50.5, 21.5)]), "h": h}
        d["kind"][:] = 4
        x0, x1 = 120 * S + S * 25.4 / 64, 120 * S + S * 30 / 64
        s = gc.ponds({(120, 100): [{"type": "Polygon", "coordinates": [[(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)]]}]})(d)
        self.assertEqual([int(s[21, i]) for i in (21, 25, 40, 50)], [2, 1, 9, 9])

    def test_islet(self):
        c = np.zeros((64, 64)); c[20:30, 20:30] = 1  # noqa: E702
        ring = [(20, 20), (20, 30), (30, 30), (30, 20), (20, 20)]  # (land on the left, y down)
        s = gc.shore_cells(self.tile(272, 212, c, ring))
        self.assertEqual(set(np.unique(s).tolist()), {0, 13})
        self.assertEqual(int((s == 13).sum()), 100)
        ring = [(20, 20), (20, 30), (30.3, 30), (30.3, 20), (20, 20)]
        a, b = (gc.shore_cells(self.tile(272, 212, c, ring, h)) for h in ((), [(30.1, 25.5)]))
        self.assertEqual((int(a[25, 30]), int(b[25, 30])), (0, 13))

    def test_no_cell_of_ours_is_abroad(self):
        c = np.zeros((64, 64)); c[10:40, 10:40] = 14  # noqa: E702
        for mend in (gc.shore_cells, gc.ours_only):
            self.assertFalse((mend(self.tile(210, 271, c)) == 14).any())  # a bank of Trường Sa, 8.1 N 110.6 E: sea
            self.assertFalse(mend(self.tile(210, 271, c)).any())
            c2 = np.where(c == 14, 14, 2)  # a wide piece behind the land border stays
            self.assertEqual(int((mend(self.tile(115, 225, c2)) == 14).sum()), 900)
            c3 = np.full((64, 64), 4); c3[:, 32:] = 0; c3[5:7, 31] = 14  # noqa: E702 (a spot on our coast)
            self.assertFalse((mend(self.tile(149, 60, c3, [(32, 64), (32, 0)])) == 14).any())
        s = gc.ours_only(self.tile(226, 125, np.full((64, 64), 14)))  # (Hoàng Sa: three islands there)
        self.assertTrue((s > 0).any() and not (s == 14).any())
        n = np.full((64, 64), 1); n[3, 3] = 0  # noqa: E702
        self.assertTrue((gc.ours_only(self.tile(210, 271, n)) == n).all())  # nothing else is touched

    def test_a_false_bank_goes_under_the_sea(self):
        h, bank = np.full((65, 65), 740), np.zeros((66, 66), bool)
        land = bank.copy(); bank[10:20, 10:20] = True; land[10:20, 20] = True  # noqa: E702
        got = gc.sink(h, bank, land)
        self.assertEqual((got == -20).sum(), 11 * 10)  # (its corners, but for those of the land beside it)
        self.assertTrue((got[9:20, 19:21] == 740).all())

    def test_other_false_banks_are_drowned_too(self):
        d = self.tile(210, 271, np.zeros((64, 64))); d["h"] = np.full((65, 65), -90); d["h"][30:34, 30:34] = 12  # noqa: E702
        self.assertEqual(int(gc.drowned(d, d["cls"]).sum()), 25)
        for x, y, line in ((210, 271, [(32, 0), (32, 64)]), (149, 60, None)):  # (a mapped coastline; not that sea)
            e = self.tile(x, y, np.zeros((64, 64)), *([line] if line else [])); e["h"] = d["h"]  # noqa: E702
            self.assertFalse(gc.drowned(e, e["cls"]).any())

    def test_the_live_archive_has_none(self):
        """No cell "abroad" in Hoàng Sa and Trường Sa, in any zoom; at the finest nor on an island of the 2D map or in a spot on our coast."""
        f = gc.OUT_DIR / json.loads(gc.MANIFEST.read_text())["archive"]["file"]
        if not f.exists():
            self.skipTest("the country archive is not here")
        from pmtiles.reader import MmapSource, all_tiles
        bad = []
        for (z, x, y), b in all_tiles(MmapSource(open(f, "rb"))):
            d = gc.decode_tile(gzip.decompress(b))
            cls = d["cls"] == 14
            if cls.any() and (cls & gc.our_sea(*(v.ravel() for v in gc.grid_points(z, x, y, 64))).reshape(64, 64)).any() or z == 9 and any(m.any() for m in gc.not_abroad(d)):
                bad.append((z, x, y))
        self.assertEqual(bad, [])

    def test_ly_son_has_no_paddy(self):
        self.assertTrue((gc.shore_cells(self.tile(183, 145, np.full((64, 64), 2))) == 3).all())
        self.assertTrue((gc.shore_cells(self.tile(120, 200, np.full((64, 64), 2))) == 2).all())


if __name__ == "__main__":
    unittest.main()
