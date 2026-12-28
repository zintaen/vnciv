"""Tests for OpenGeoWorld-derived GHSL de-biasing, Copernicus DEM relief, and WorldPop 2025 crowd data."""
import json
import subprocess
import unittest
from pathlib import Path

from pipeline import licences, sources
from pipeline.build import game_ghsl, game_relief

ROOT = Path(__file__).resolve().parent.parent


def _rect(h_dm, src, x0, y0, w, h):
    return [h_dm, src, x0, y0, x0 + w, y0, x0 + w, y0 + h, x0, y0 + h]


class RasterHeightTests(unittest.TestCase):
    def test_median_over_the_footprint(self):
        try:
            import numpy as np
            from rasterio.transform import from_origin
        except ImportError:
            self.skipTest("rasterio is in the h3 group")
        from pipeline.build.game_heights import medians
        g = np.zeros((40, 40), "uint16")
        g[:20, :20] = 90    # a house of 9 m …
        g[:4, :20] = 600    # … with a tower's edge over it
        g[30:32, 30:32] = 50
        sq = lambda x, y, w: [(x, -y), (x + w, -y), (x + w, -y - w), (x, -y - w)]
        self.assertEqual(medians([sq(0, 0, 20), sq(20, 0, 10), sq(28, 28, 6)], g, from_origin(0, 0, 1, 1)), [90.0, None, None])
        g[4:20, 4:16] = 900  # a tower on most of it: whichever comes first, each is measured on its own ground
        for k in (1, -1):
            self.assertEqual(medians([sq(0, 4, 20), sq(4, 4, 12)][::k], g[:, :], from_origin(0, 0, 1, 1)), [90.0, 900.0][::k])
        g = np.zeros((80, 80), "uint16")
        g[:60, :60], g[14:46, 14:46], g[20:40, 20:40] = 150, 500, 900  # (the tower's height runs out over the base round it)
        self.assertEqual(medians([sq(0, 0, 60), sq(20, 20, 20)], g, from_origin(0, 0, 1, 1)), [150.0, 900.0])


class GhslDebiasTests(unittest.TestCase):
    def test_unmapped_share_and_footprint_caps(self):
        rows = [
            _rect(480, 1, 5, 5, 40, 40),    # tall mapped tower
            _rect(160, 3, 60, 10, 20, 20),  # large detached GHSL (400 m2 >= 220)
            _rect(160, 3, 10, 60, 4, 5),    # tiny detached GHSL (20 m2 < 25 -> 1 floor = 32 dm)
            _rect(192, 3, 60, 60, 10, 15),  # mid detached GHSL (150 m2 < 220 -> max 2 floors = 64 dm)
            _rect(70, 4, 200, 10, 10, 10),  # MS height preserved
        ]
        snap = [list(r) for r in rows]
        out = game_ghsl.debias_ghsl_buildings(rows)
        self.assertEqual(rows, snap)  # non-mutating
        self.assertEqual(out[0][0], 480)
        self.assertEqual(out[4][0], 70)
        self.assertEqual(out[2][0], 32)
        self.assertLessEqual(out[3][0], 64)
        self.assertGreaterEqual(out[3][0], 32)
        self.assertLess(out[1][0], 160)
        self.assertEqual(out[1][0] % 32, 0)

    def test_attached_vs_detached_and_tags(self):
        rows = [
            _rect(160, 3, 10, 10, 10, 15),
            _rect(160, 3, 20.4, 10, 10, 15),  # within 0.8 m -> attached
            _rect(160, 3, 60, 60, 10, 15),    # detached
        ]
        self.assertEqual(game_ghsl.touching_buildings(rows), [True, True, False])
        deb = game_ghsl.debias_ghsl_buildings(rows)
        self.assertLessEqual(deb[2][0], 64)
        self.assertGreaterEqual(deb[0][0], 96)
        self.assertEqual(game_ghsl.touching_buildings(rows, tags=[{"min_height": "0"}, {"min_height": "12"}, None]), [False, False, False])

        tagged = game_ghsl.debias_ghsl_buildings(
            [_rect(192, 3, 5, 5, 25, 25), _rect(192, 3, 50, 50, 8, 8)],
            tags=[{"building": "temple"}, {"building": "shed"}],
        )
        self.assertEqual([r[0] for r in tagged], [64, 32])

    def test_python_js_parity_on_hcm(self):
        hcm = json.loads((ROOT / "web/data/game/hcm.json").read_text())
        sample = hcm["buildings"][:400]
        py_h = [r[0] for r in game_ghsl.debias_ghsl_buildings(sample)]
        js_cmd = (
            "import { readFileSync } from 'node:fs'; "
            "import { debiasGhslRows } from './web/js/ext/game/heights.js'; "
            "const d = JSON.parse(readFileSync('web/data/game/hcm.json', 'utf8')); "
            "console.log(JSON.stringify(debiasGhslRows(d.buildings.slice(0, 400)).map(r => r[0])));"
        )
        res = subprocess.run(
            ["node", "--input-type=module", "-e", js_cmd],
            cwd=ROOT,
            check=True,
            capture_output=True,
            text=True,
        )
        js_h = json.loads(res.stdout)
        self.assertEqual(py_h, js_h)


class PopAndReliefTests(unittest.TestCase):
    def test_pop_json_contract(self):
        p = ROOT / "web/data/game/pop.json"
        self.assertTrue(p.exists())
        raw = p.read_bytes()
        self.assertLess(len(raw), 40_000)
        d = json.loads(raw)
        self.assertEqual(d["sources"], ["h3_worldpop_100m"])
        for s in d["sources"]:
            self.assertIn(s, sources.BY_ID)
        lic = licences.file_licence("game/pop.json", d, licences.registry())
        self.assertEqual(lic["conflicts"], [])

        man = json.loads((ROOT / "web/data/game/manifest.json").read_text())
        self.assertEqual(set(d["cities"]), {c["id"] for c in man["cities"]})
        for cid, rec in d["cities"].items():
            self.assertEqual(rec["n"], 8)
            self.assertEqual(len(rec["g"]), 64)
            self.assertGreaterEqual(rec["busiest"], rec["around"])
            self.assertGreaterEqual(rec["around"], 0)
        self.assertGreater(d["cities"]["hcm"]["around"], d["cities"]["lai-chau"]["around"])
        self.assertEqual(d["cities"]["hoang-sa"]["busiest"], 0)

    def test_services_json_contract(self):
        raw = (ROOT / "web/data/game/services.json").read_bytes()
        self.assertLess(len(raw), 40_000)
        d = json.loads(raw)
        for s in d["sources"]:
            self.assertIn(s, sources.BY_ID)
        self.assertEqual(licences.file_licence("game/services.json", d, licences.registry())["conflicts"], [])
        self.assertTrue(d["rules"])
        man = json.loads((ROOT / "web/data/game/manifest.json").read_text())
        self.assertLessEqual(set(d["scenes"]), {c["id"] for c in man["cities"]})
        for rec in d["scenes"].values():
            self.assertLessEqual(set(rec), {"clinic", "police", "pho", "repair", "tailor"})
            for rows in rec.values():
                self.assertTrue(0 < len(rows) <= 6)
                self.assertTrue(all(isinstance(x, int) and isinstance(y, int) and n for x, y, n in rows))
        self.assertTrue(any("Việt Nam" in n for _, _, n in d["scenes"]["hn"]["clinic"]))

    def test_crossings_json_contract(self):
        raw = (ROOT / "web/data/game/crossings.json").read_bytes()
        self.assertLess(len(raw), 250_000)
        d = json.loads(raw)
        self.assertIn(d["source"], sources.BY_ID)
        self.assertEqual(licences.file_licence("game/crossings.json", d, licences.registry())["licence"], ["odbl"])
        self.assertEqual(len(d["rows"]), d["totals"]["rows"])
        for x, y, b, lamps, bell in d["rows"]:
            self.assertTrue(102 < x < 110 and 8 < y < 23.5 and b in range(5) and lamps in range(3) and bell in range(3))

    def test_relief_json_contract(self):
        p = ROOT / "web/data/game/relief.json"
        self.assertTrue(p.exists())
        raw = p.read_bytes()
        self.assertLess(len(raw), 150_000)
        d = json.loads(raw)
        self.assertTrue(d["sources"])
        for s in d["sources"]:
            self.assertIn(s, sources.BY_ID)
        lic = licences.file_licence("game/relief.json", d, licences.registry())
        self.assertEqual(lic["conflicts"], [])
        self.assertTrue(d["rules"])
        self.assertTrue(d["built"])
        for cid, rec in d["scenes"].items():
            self.assertEqual(rec["n"], 31)
            self.assertEqual(len(rec["z"]), 961)
            self.assertIn(rec["src"], sources.BY_ID)
            self.assertTrue(all(isinstance(v, int) and v >= 0 for v in rec["z"]))
            self.assertGreater(max(rec["z"]) - min(rec["z"]), 4)
        self.assertNotIn("hoang-sa", d["scenes"])
        self.assertNotIn("truong-sa", d["scenes"])
        self.assertIn("da-lat", d["scenes"])
        self.assertIn("ha-long", d["scenes"])

    def test_game_city_terrain_helper_priority(self):
        from pipeline.build import game_city

        if not (game_relief.COP_30_DIR.is_dir() and game_relief.COP_90_DIR.is_dir()):
            self.skipTest("local Copernicus DEM directories absent")
        man = json.loads((ROOT / "web/data/game/manifest.json").read_text())["cities"]
        by_id = {c["id"]: c for c in man}
        sample = [
            dict(by_id["lao-cai"]),  # covered by local 30m tile N22_E103
            dict(by_id["da-lat"]),   # covered by local 90m tile N11_E108
            dict(id="open-sea", lon=117.5, lat=12.5, half_m=1500),  # outside Copernicus -> ETOPO1 fallback
            dict(id="reef-edge", lon=116.0, lat=12.0, half_m=1500), # straddles 90m tile edge -> mixed fallback
        ]
        game_city.terrain(sample)
        self.assertIn("game_cop_dem_30", sample[0]["terrain_sources"])
        self.assertEqual(sample[0]["terrain"]["n"], 31)
        self.assertTrue({"game_cop_dem_30", "game_cop_dem_90"} & set(sample[1]["terrain_sources"]))  # (30 m where that file has been fetched)
        self.assertEqual(sample[1]["terrain"]["n"], 31)
        self.assertEqual(sample[2]["terrain_sources"], ["etopo"])
        self.assertIn(sample[3]["terrain_sources"], (["game_cop_dem_30", "etopo"], ["game_cop_dem_90", "etopo"]))
        self.assertEqual(len(sample[0]["terrain"]["z"]), 961)


if __name__ == "__main__":
    unittest.main()
