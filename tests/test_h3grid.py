"""The detailed grid (pipeline/build/h3grid.py): aggregation, projection, tile encoding and the committed manifest."""
import json
import re
import subprocess
import unittest
from pathlib import Path

import numpy as np

from pipeline.build import h3grid as G
from pipeline.build.world import FRAME, MARGIN
from pipeline.geo import MapProjection

ROOT = Path(__file__).resolve().parent.parent


def sample_cells(n=4000, seed=1):
    rng = np.random.default_rng(seed)
    lat, lng = rng.uniform(20.9, 21.1, n), rng.uniform(105.7, 105.95, n)  # around Hà Nội
    return G.latlng_cells(lat, lng), rng


class Aggregation(unittest.TestCase):
    def test_aggregate_sums(self):
        u, s = G.aggregate([5, 3, 5, 3, 9], np.array([[1, 2], [3, 4], [5, 6], [7, 8], [0, 1]]))
        self.assertEqual(u.tolist(), [3, 5, 9])
        self.assertEqual(s.tolist(), [[10, 12], [6, 8], [0, 1]])

    def test_every_level_adds_up_to_the_same_totals(self):
        cells, rng = sample_cells()
        vals = rng.uniform(0, 100, (len(cells), len(G.ATTRS)))
        c, v = G.aggregate(cells, vals)
        total = vals.sum(0)
        for r in (8, 7, 6):
            c, v = G.parents(c, v, r)
            np.testing.assert_allclose(v.sum(0), total, rtol=1e-12)
            # quantised (stored) sums stay within half a unit per cell of the true sums
            q = G.quantise(v).astype(float) / [a[1] for a in G.ATTRS]
            self.assertTrue(np.all(np.abs(q.sum(0) - total) <= 0.5 * len(c) / np.array([a[1] for a in G.ATTRS]) + 1e-9))

    def test_projection_matches_mapprojection(self):
        p = MapProjection(FRAME["min_x"], FRAME["max_y"], MARGIN)
        for lon, lat in [(105.85, 21.03), (106.7, 10.78), (103.0, 22.5), (109.3, 12.2)]:
            x, y = G.to_map(np.array([lon]), np.array([lat]))
            ex, ey = p(lon, lat)
            self.assertAlmostEqual(float(x[0]), ex, 6)
            self.assertAlmostEqual(float(y[0]), ey, 6)

    def test_tile_roundtrip(self):
        cells, rng = sample_cells(600)
        cells = np.unique(cells)
        cen, ver = G.geometry(cells)
        z = G.ZOOM[9]
        s = G.WORLD / 2 ** z
        tx, ty = np.floor(cen[:, 0] / s).astype(int), np.floor(cen[:, 1] / s).astype(int)
        m = (tx == tx[0]) & (ty == ty[0])
        q = G.quantise(rng.uniform(0, 500, (int(m.sum()), len(G.ATTRS))))
        buf = G.encode_tile(9, z, int(tx[0]), int(ty[0]), cells[m], cen[m], ver[m], q)
        d = G.decode_tile(buf, z, int(tx[0]), int(ty[0]))
        o = np.argsort(cells[m])
        self.assertEqual(d["res"], 9)
        self.assertEqual(d["cells"].tolist(), cells[m][o].tolist())
        tol = s / 65535 * 1.01
        np.testing.assert_allclose(d["centers"], cen[m][o], atol=tol)
        np.testing.assert_allclose(d["verts"], ver[m][o], atol=tol)
        self.assertEqual(d["q"].tolist(), q[o].tolist())

    def test_poi_kinds(self):
        self.assertEqual(G.poi_kinds({"amenity": "school"}), ["school"])
        self.assertEqual(G.poi_kinds({"power": "plant", "plant:source": "solar"}), ["solar"])
        self.assertEqual(G.poi_kinds({"power": "plant", "plant:source": "wind"}), [])
        self.assertEqual(G.poi_kinds({"power": "plant", "plant:source": "coal"}), ["power"])
        self.assertEqual(G.poi_kinds({"power": "generator", "generator:source": "wind"}), ["wind"])
        self.assertEqual(G.poi_kinds({"landuse": "aquaculture"}), ["aqua"])
        self.assertEqual(G.poi_kinds({"highway": "residential"}), [])


class Reader(unittest.TestCase):
    def test_js_reader_and_decoder(self):  # every tile of a local build, else the reader's own checks
        out = subprocess.run(["node", str(ROOT / "web/js/ext/h3/h3.test.mjs")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr[-2000:])


@unittest.skipUnless(G.MANIFEST.exists(), "h3grid not built")
class Manifest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.m = json.loads(G.MANIFEST.read_text())

    def test_web_copy_is_the_same(self):
        self.assertEqual(json.loads((ROOT / "web" / "data" / "h3.json").read_text()), self.m)

    def test_levels_and_totals(self):
        lv = self.m["totals"]["levels"]
        self.assertEqual([int(r) for r in lv], G.LEVELS)
        for a in G.ATTRS:
            vals = [lv[str(r)][a[0]] for r in G.LEVELS]
            self.assertTrue(max(vals) - min(vals) <= 1e-6 * max(1, max(vals)), a[0])
        src = self.m["totals"]["sources"]
        self.assertAlmostEqual(lv["9"]["pop"], src["worldpop_in_cells"], delta=1e-6 * src["worldpop_total"])
        self.assertLess(src["worldpop_left_out"], 0.01 * src["worldpop_total"])  # the outline keeps (nearly) everyone
        self.assertAlmostEqual(lv["9"]["built"], src["ghsl_m2_in_cells"], delta=1e-6 * src["ghsl_m2_in_cells"])
        self.assertAlmostEqual(lv["9"]["road"], src["osm_in_cells"]["road"], delta=1e-6 * src["osm_in_cells"]["road"])
        for k in G.POI_KINDS + ["bldg"]:
            self.assertEqual(round(lv["9"][k]), src["osm_in_cells"][k], k)
        self.assertEqual(round(lv["9"]["msb"]), src["ms_in_cells"])
        # national population: WorldPop's own figure for Vietnam 2025 is about 100 million (a sanity bound only)
        self.assertTrue(9e7 < src["worldpop_total"] < 1.1e8)

    def test_tile_budget_and_themes(self):
        for lv in self.m["levels"]:
            self.assertLessEqual(lv["tile_bytes"]["max"], 160 * 1024, lv["res"])
        for th in self.m["themes"]:
            self.assertEqual(len(th["breaks"]), 5)
            self.assertEqual(th["breaks"], sorted(th["breaks"]))
            self.assertTrue(all(re.fullmatch(r"#[0-9a-f]{6}", c) for c in th["ramp"]) and len(th["ramp"]) == 6)
        self.assertTrue(self.m["archive"]["url"].startswith("https://tiles.atlasvn.online/"))
        self.assertTrue(set(self.m["sources"]) <= {"h3_worldpop_100m", "h3_ghsl_built_100m", "h3_osm_vietnam", "h3_ms_buildings"})


if __name__ == "__main__":
    unittest.main()
