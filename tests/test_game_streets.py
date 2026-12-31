"""C14 street detail (pipeline/build/game_streets.py, web/data/game/streets.json, web/js/ext/game/detail/): the
manifest, the tile set and, where the local archive exists, a sample of its tiles; the client's node test."""
import gzip
import json
import shutil
import subprocess
import unittest
from pathlib import Path

from pipeline.build import game_streets as gs

ROOT = Path(__file__).resolve().parent.parent
MAN = ROOT / "web" / "data" / "game" / "streets.json"


def sources():
    import importlib
    import pkgutil
    import pipeline
    ids = set()
    for m in pkgutil.iter_modules(pipeline.__path__):
        if m.name.startswith("sources"):
            ids |= {s["id"] for s in getattr(importlib.import_module(f"pipeline.{m.name}"), "SOURCES", [])}
    return ids


class Manifest(unittest.TestCase):
    @unittest.skipUnless(MAN.exists(), "streets.json not built")
    def test_manifest(self):
        m = json.loads(MAN.read_text())
        self.assertTrue(m["archive"]["file"].startswith("vnciv_streets_") and m["archive"]["file"].endswith(".pmtiles"))
        self.assertEqual(m["archive"]["url"], f"https://tiles.atlasvn.online/{m['archive']['file']}")
        self.assertEqual(m["archive"]["file"][14:24], m["archive"]["sha256"][:10])
        self.assertEqual((m["tiling"]["z"], m["tiling"]["half_m"]), (gs.Z, gs.H))
        self.assertGreater(m["totals"]["km_streets"], 100_000)
        self.assertTrue(set(m["sources"]) <= sources(), set(m["sources"]) - sources())
        self.assertIn("OpenStreetMap", m["attribution"])
        self.assertEqual(m["heights"]["of"], m["archive"]["file"])  # (else the page works out every slope itself, and says nothing but an error in its console)


class TileSet(unittest.TestCase):
    @unittest.skipUnless((ROOT / "web/data/game/manifest.json").exists() and (ROOT / "web/data/places.json").exists(), "scene manifest not built")
    def test_scenes_and_legs_covered_occupied_left_out(self):
        want = set(gs.tileset())
        for c in json.loads((ROOT / "web/data/game/manifest.json").read_text())["cities"]:
            k = (int(c["map"]["x"] // gs.SIDE), int(c["map"]["y"] // gs.SIDE))
            self.assertEqual(k in want, c["id"] != "hoang-sa", c["id"])


    @unittest.skipUnless(shutil.which("node"), "node missing")
    def test_city_hexes_covered(self):
        """Every z12 tile under a built 2D city hex is selected (the map's city art steps aside for footprints there)."""
        city = gs.city_tiles()
        self.assertGreater(len(city), 10_000)
        self.assertFalse(city - set(gs.tileset()) - {k for k in city if gs.occupied(k)})


def built_entries():
    """The manifest's archives present locally: the live one and a pending build (not uploaded yet)."""
    if not MAN.exists():
        return []
    m = json.loads(MAN.read_text())
    return [e for e in (m, m.get("pending")) if e and (ROOT / "web" / e["archive"]["dev_url"]).exists()]


class RoofsBack(unittest.TestCase):
    def test_a_named_roof(self):
        """It is its square's own, a neighbour's near the edge only; what lies over a quarter in it gives way, what it only touches stays."""
        roof = {(5, 7): [[5, 7, 60, 5, "", [370, 0, 399, 0, 399, 40, 370, 40], [380, 10, 386, 10, 386, 20, 380, 20]]]}
        (own, head, ring), = gs.roofs_back(5, 7, roof)
        self.assertEqual((own, head, min(ring), max(ring)), (True, [60, 5], (370, 0), (399, 40)))
        (own, _, ring), = gs.roofs_back(6, 7, roof)
        self.assertEqual((own, min(ring), max(ring)), (False, (-430, 0), (-401, 40)))
        (_, _, ring), = gs.roofs_back(5, 8, {(5, 7): [[5, 7, 60, 5, "", [0, -399, 30, -399, 30, -360, 0, -360]]]})  # (the square to the south sees it past its north edge)
        self.assertEqual((min(ring), max(ring)), ((0, 401), (30, 440)))
        self.assertEqual(gs.roofs_back(4, 7, roof), [])
        box = lambda x: [(x, 0), (x + 10, 0), (x + 10, 10), (x, 10)]  # noqa: E731
        self.assertEqual(gs.give_way([box(0), box(26), None, box(60)], [box(-4) + [], [(20, 0), (50, 0), (50, 30), (20, 30)]]), [None, None, None, box(60)])
        self.assertEqual(gs.give_way([box(12), box(13)], [[(20, 0), (50, 0), (50, 30), (20, 30)]]), [box(12), None])

    def test_the_list(self):
        """Each roof lies in its own square, none in another, and none is a speck."""
        from shapely.geometry import Polygon
        P = {}
        for (x, y), rows in gs._roofs().items():
            for r in rows:
                P.setdefault((x, y), []).append(Polygon(list(zip(r[5][::2], r[5][1::2])), [list(zip(h[::2], h[1::2])) for h in r[6:]]))
        for k, L in P.items():
            for i, p in enumerate(L):
                self.assertTrue(p.is_valid and p.area > 30 and max(map(abs, (p.centroid.x, p.centroid.y))) <= gs.H + 60, (k, i, p.area))
                self.assertFalse(any(p.intersection(q).area > 1 for q in L[:i]), (k, i))


class NoNullCityTile(unittest.TestCase):
    @unittest.skipUnless(built_entries() and shutil.which("node"), "no local street archive")
    def test_no_null_tile_under_a_city_hex(self):
        """Under a built city hex an archive tile is never null: it is in the archive or, empty in the source (no street,
        no building), listed in totals.city_empty by the build."""
        from pmtiles.reader import MmapSource, all_tiles
        city = gs.city_tiles()
        for e in built_entries():
            with open(ROOT / "web" / e["archive"]["dev_url"], "rb") as f:
                have = {(x, y) for (z, x, y), _ in all_tiles(MmapSource(f))}
            empty = {tuple(k) for k in e["totals"].get("city_empty", [])}
            self.assertFalse(empty & have, "a tile listed empty holds data")
            null = sorted(k for k in city - have - empty if not gs.occupied(k))
            self.assertEqual(len(null), 0, f"{e['archive']['file']}: {len(null)} null tiles under city hexes, e.g. {null[:5]}")


class Beside(unittest.TestCase):
    def test_a_square_knows_its_neighbours_finished_houses(self):
        """The houses a square gets from beyond its edge are the rows its neighbours finished with: one it lacked comes in, one they do not have goes."""
        tile = lambda own, ctx, **k: gzip.compress(json.dumps(dict(buildings=[], buildings_ms=own + ctx, ctx=[0, len(own)], gob=[0, 0], infer=[], **k)).encode())  # noqa: E731
        hall = [60, 10, 360, 0, 470, 0, 470, 40, 360, 40]  # (70 m over the east edge)
        ghost, far = [30, 3, -410, 200, -402, 200, -402, 210, -410, 210], [30, 3, 0, 0, 9, 0, 9, 9, 0, 9]
        T = {(5, 5): tile([hall, far], []), (6, 5): tile([far], [ghost]), (5, 4): tile([[30, 3, 0, -395, 9, -395, 9, -385, 0, -385]], []), (9, 9): tile([far], [])}
        west = json.loads(gzip.decompress(T[5, 5])); west["infer"] = ["h.base"]; T[5, 5] = gzip.compress(json.dumps(west).encode())
        got = {k: json.loads(gzip.decompress(b)) for k, b in gs.beside(T).items()}
        self.assertEqual(got[6, 5]["buildings_ms"], [far, [60, 10, -440, 0, -330, 0, -330, 40, -440, 40]])
        self.assertEqual((got[6, 5]["infer"], got[6, 5]["ctx"]), (["h.base"], [0, 1]))
        self.assertEqual(got[5, 5]["buildings_ms"], [hall, far, [30, 3, 0, 405, 9, 405, 9, 415, 0, 415]])  # (the square to the north: y goes down in the archive, up in a square)
        self.assertEqual(gs.beside(T)[9, 9], T[9, 9])


class Replaced(unittest.TestCase):
    def test_removed_outlines(self):
        from pipeline.build.game_streets import replaced
        sq = lambda x, y, w: [(x, y), (x + w, y), (x + w, y + w), (x, y + w)]  # noqa: E731
        got = replaced([(sq(0, 0, 40), {"@": 7, "@d": "2026-05"})], [("ms", sq(5, 5, 8)), ("google", sq(1, 0, 40)), ("ms", sq(90, 0, 8))])
        self.assertEqual(got, [("ms", 9, 9, 64, 7, "2026-05", 1600)])  # (not the same house drawn twice, not a neighbour)


@unittest.skipUnless(MAN.exists() and (ROOT / "web" / json.loads(MAN.read_text())["archive"]["dev_url"]).exists() if MAN.exists() else False,
                     "local street archive missing")
class Archive(unittest.TestCase):
    def test_sample_tiles(self):
        from pmtiles.reader import Reader, MmapSource
        m = json.loads(MAN.read_text())
        with open(ROOT / "web" / m["archive"]["dev_url"], "rb") as f:
            r = Reader(MmapSource(f))
            n = 0
            for c in json.loads((ROOT / "web/data/game/manifest.json").read_text())["cities"][::6]:
                x, y = int(c["map"]["x"] // gs.SIDE) + 2, int(c["map"]["y"] // gs.SIDE)
                g = r.get(gs.Z, x, y)
                if not g:
                    continue
                self.assertLessEqual(len(g), gs.MAX_GZ)
                t = json.loads(gzip.decompress(g))
                n += 1
                self.assertEqual((t["z"], t["x"], t["y"], t["half_m"]), (gs.Z, x, y, gs.H))
                nb, nm = t["ctx"]
                self.assertTrue(nb <= len(t["buildings"]) and nm <= len(t["buildings_ms"]))
                for row in t["roads"]:
                    self.assertIn(row[0], range(7))
                    self.assertTrue(len(row) % 2 == 1 and len(row) >= 5 and all(round(v, 1) == v for v in row))
                inf = range(10, 10 + len(t.get("infer", [])))  # (osmfull: an inferred height, rule infer[src - 10])
                for row in t["buildings"]:
                    self.assertTrue(row[1] in (0, 1, 2, 3, 5) or row[1] in inf); self.assertTrue(len(row) >= 8 and len(row) % 2 == 0)
                for row in t["buildings_ms"]:
                    self.assertTrue(row[1] in (0, 3, 4, 5) or row[1] in inf)
                for a, x, y, *_ in t.get("things", {}).get("pts", []):  # (osmfull: things inside the tile, catalog ids)
                    self.assertTrue(-1 <= a < len(t["things"]["arch"]) and max(abs(x), abs(y)) <= gs.H + 0.1)
                # own: the builder files a house by the mean of its source corners, which the tile does not keep (of 2.46 million
                # rows, 108 have a simplified outline whose mean lies over 1 m past the edge, up to 42 m): every outline reaches
                # its square, and none is in the next square too
                own = lambda T: {tuple((round(a + T["x"] * 2 * gs.H, 1), round(b - T["y"] * 2 * gs.H, 1)) for a, b in zip(r[2::2], r[3::2]))  # noqa: E731
                                       for r in T["buildings"][:T["ctx"][0]] + T["buildings_ms"][:T["ctx"][1]]}
                mine = own(t)
                for row in t["buildings"][:nb] + t["buildings_ms"][:nm]:
                    xs, ys = row[2::2], row[3::2]
                    self.assertTrue(min(xs) <= gs.H + 1 and max(xs) >= -gs.H - 1 and min(ys) <= gs.H + 1 and max(ys) >= -gs.H - 1, row)
                for u, v in ((t["x"] + 1, t["y"]), (t["x"], t["y"] + 1), (t["x"] + 1, t["y"] + 1), (t["x"] - 1, t["y"] + 1)):
                    b = r.get(gs.Z, u, v)
                    if b:
                        self.assertEqual(mine & own(json.loads(gzip.decompress(b))), set(), (t["x"], t["y"], u, v))
                if "core" in t:
                    self.assertEqual(set(t["core"]), {"strings", "nodes", "ways", "edges", "ctrl", "restrictions", "signs", "plates"})
            self.assertGreater(n, 3)

    def test_west_hcm_tiles_populated(self):
        """R5(b): West TP.HCM tiles 1135–1138 / 1804–1807 exist in the streets archive with non-empty roads & buildings."""
        from pmtiles.reader import Reader, MmapSource
        m = json.loads(MAN.read_text())
        with open(ROOT / "web" / m["archive"]["dev_url"], "rb") as f:
            r = Reader(MmapSource(f))
            for x in range(1135, 1139):
                for y in range(1804, 1808):
                    g = r.get(gs.Z, x, y)
                    self.assertIsNotNone(g, f"missing West TP.HCM tile {gs.Z}/{x}/{y}")
                    self.assertLessEqual(len(g), gs.MAX_GZ, f"{gs.Z}/{x}/{y} exceeds MAX_GZ")
                    t = json.loads(gzip.decompress(g))
                    self.assertEqual((t["z"], t["x"], t["y"], t["half_m"]), (gs.Z, x, y, gs.H))
                    self.assertGreater(len(t["roads"]), 0, f"{gs.Z}/{x}/{y} has no roads")
                    self.assertGreater(sum(t["ctx"]), 0, f"{gs.Z}/{x}/{y} has no buildings")
                    nb, nm = t["ctx"]
                    self.assertTrue(nb <= len(t["buildings"]) and nm <= len(t["buildings_ms"]))


@unittest.skipUnless(shutil.which("node"), "node missing")
class Client(unittest.TestCase):
    def test_node(self):
        r = subprocess.run(["node", "web/js/ext/game/detail/detail.test.mjs"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr + r.stdout)


if __name__ == "__main__":
    unittest.main()
