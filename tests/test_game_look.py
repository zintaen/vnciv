"""Building tags sidecar (web/data/game/look/, pipeline/build/game_look.py): files, tables and the join on the
scene rows' rounded centroids."""
import json
import math
import unittest
from pathlib import Path

from pipeline.build import game_look as L

ROOT = Path(__file__).resolve().parent.parent
DIR = ROOT / "web/data/game/look"
INDEX = DIR / "index.json"


def centroids(scene):
    """{(cx, cy)} of the scene's OSM building rows, as the client computes them (Math.round of the vertex mean)."""
    out = set()
    for r in scene["buildings"]:
        xs, ys = r[2::2], r[3::2]
        out.add((math.floor(sum(xs) / len(xs) + 0.5), math.floor(sum(ys) / len(ys) + 0.5)))
    return out


@unittest.skipUnless(INDEX.exists(), "web/data/game/look/index.json not built")
class Look(unittest.TestCase):
    def setUp(self):
        self.index = json.loads(INDEX.read_text())

    def files(self):
        for sid in self.index["scenes"]:
            yield sid, (DIR / f"{sid}.json").read_text()

    def test_index(self):
        self.assertEqual(set(self.index["scenes"]), {p.stem for p in DIR.glob("*.json")} - {"index"})
        t = self.index["totals"]
        self.assertEqual(t["rows"], sum(s["n"] for s in self.index["scenes"].values()))
        for v in self.index["coverage"].values():
            self.assertTrue(0 <= v <= 1)

    def test_files(self):
        for sid, txt in self.files():
            with self.subTest(sid):
                d = json.loads(txt)
                meta = self.index["scenes"][sid]
                self.assertEqual(d["source"], "h3_osm_vietnam")
                self.assertIn("OpenStreetMap contributors", d["rules"][0])
                self.assertEqual(len(d["b"]), meta["n"])
                self.assertGreater(meta["n"], 0)
                self.assertEqual(len(txt.encode()), meta["bytes"])
                self.assertEqual(d["tables"]["type"], L.TYPES)
                self.assertEqual(d["tables"]["roof"], L.ROOFS)
                for tab in d["tables"].values():
                    self.assertEqual(tab[0], "")
                    self.assertEqual(len(set(tab)), len(tab))
                self.assertEqual(d["b"], sorted(d["b"]))
                self.assertEqual(len({(r[0], r[1]) for r in d["b"]}), len(d["b"]))
                T = d["tables"]
                for r in d["b"]:
                    cx, cy, ty, roof, yr, mat, rmat, col, arch, *more = r
                    roof_col, low = more or (0, 0)  # (rows built before roof:colour and min_height have nine values)
                    self.assertTrue(roof_col == 0 or (isinstance(roof_col, str) and L.HEX.match(roof_col) and len(roof_col) == 7))
                    self.assertTrue(isinstance(low, int) and low >= 0)
                    self.assertLessEqual(max(abs(cx), abs(cy)), 2500)
                    self.assertTrue(0 <= ty < len(T["type"]) and 0 <= roof < len(T["roof"]))
                    self.assertTrue(0 <= mat < len(T["material"]) and 0 <= rmat < len(T["roof_material"]))
                    self.assertTrue(0 <= arch < len(T["architecture"]))
                    self.assertTrue(yr == 0 or 1600 <= yr <= 2026)
                    self.assertTrue(col == 0 or (isinstance(col, str) and L.HEX.match(col) and len(col) == 7))
                    self.assertTrue(any([ty, roof, yr, mat, rmat, col, arch, roof_col, low]))

    def test_join(self):
        for sid in ("hcm", "hn", "dn"):
            if sid not in self.index["scenes"]:
                continue
            with self.subTest(sid):
                keys = centroids(json.loads((ROOT / "web/data/game" / f"{sid}.json").read_text()))
                b = json.loads((DIR / f"{sid}.json").read_text())["b"]
                share = sum((r[0], r[1]) in keys for r in b) / len(b)
                print(f"\n    {sid}: {share:.2%} of {len(b)} sidecar rows match a building row")
                self.assertGreaterEqual(share, 0.98)

    def test_rules(self):
        self.assertEqual(L.look({"building": "apartments", "roof:shape": "Gabled", "building:start_date": "1890s",
                                 "building:material": "Brick", "building:colour": "#ff0000",
                                 "building:architecture": "french_colonial"}),
                         dict(type="apt", roof="", year=1890, material="brick", roof_material="", colour="#ff0000",
                              architecture="french_colonial", roof_colour=0, min=0))
        self.assertEqual(L.look({"building": "villa"})["type"], "villa")
        # osmfull: roof colour (OSM names → hex) and a part's base (min_height, else building:min_level × 3.2 m), dm
        lk = L.look({"building:part": "yes", "roof:colour": "Red", "min_height": "12 m"})
        self.assertEqual((lk["roof_colour"], lk["min"]), (L.NAMED["red"], 120))
        self.assertEqual(L.look({"building:min_level": "2"})["min"], 64)
        self.assertEqual(L.look({"building": "yes", "start_date": "1599"})["year"], 0)
        self.assertEqual(L.jsround(-0.5), 0)


if __name__ == "__main__":
    unittest.main()
