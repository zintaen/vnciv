"""Tests for Mapillary traffic-sign fetch scoping, rate-limit handling, and ODbL GeoJSON builder."""
import io
import json
import sqlite3
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

from pipeline.build import game_streets as GS
from pipeline.build import mapillary_signs as MS
from pipeline.build import osm_full as OF

ROOT = Path(__file__).resolve().parent.parent


class MapillaryMappingTest(unittest.TestCase):
    def test_traffic_signs_mapped_to_qcvn_and_catalog(self):
        cases = [
            ("regulatory--no-entry--g1", ("P.102", "prop.sign.noentry")),
            ("regulatory--stop--g1", ("R.122", "prop.sign.prohibit")),
            ("regulatory--yield--g1", ("W.208", "prop.sign.warn")),
            ("warning--yield--g1", ("W.208", "prop.sign.warn")),
            ("regulatory--maximum-speed-limit-50--g1", ("P.127:50", "prop.sign.prohibit")),
            ("regulatory--no-left-turn--g1", ("P.123a", "prop.sign.prohibit")),
            ("regulatory--no-right-turn--g1", ("P.123b", "prop.sign.prohibit")),
            ("regulatory--no-u-turn--g1", ("P.124a", "prop.sign.prohibit")),
            ("regulatory--no-parking--g1", ("P.130", "prop.sign.prohibit")),
            ("regulatory--no-stopping--g1", ("P.130", "prop.sign.prohibit")),
            ("regulatory--roundabout--g1", ("R.303", "prop.sign.mandatory")),
            ("regulatory--keep-right--g1", ("R.301", "prop.sign.mandatory")),
            ("regulatory--turn-left--g1", ("R.301", "prop.sign.mandatory")),
            ("regulatory--go-straight--g1", ("R.301", "prop.sign.mandatory")),
            ("regulatory--no-overtaking--g1", ("P.101", "prop.sign.prohibit")),
            ("warning--curve-left--g1", ("W.201", "prop.sign.warn")),
            ("information--pedestrians-crossing--g1", ("I.401", "prop.sign.indicate")),
            ("complementary--distance--g1", ("S.501", "prop.sign.post_plate")),
        ]
        for val, expected in cases:
            with self.subTest(value=val):
                self.assertEqual(MS.mapillary_to_qcvn(val), expected)

    def test_non_signs_excluded(self):
        for val in ("object--street-light", "object--sign--advertisement", "object--bench",
                    "object--support--utility-pole", "object--traffic-light", "", None):
            with self.subTest(value=val):
                self.assertIsNone(MS.mapillary_to_qcvn(val))


class MapillaryFetchTest(unittest.TestCase):
    def test_city_scoped_tile_selection_excludes_hoang_sa(self):
        with tempfile.TemporaryDirectory() as td:
            db_path = Path(td) / "osm.sqlite"
            db = sqlite3.connect(db_path)
            db.execute("CREATE TABLE meta (k TEXT, v TEXT)")
            db.execute("CREATE TABLE feat (tx INT, ty INT, prov INT)")
            provs = [["VN01", "Hà Nội", 3353.4], ["VN48", "Đà Nẵng", 12268.6], ["VN79", "TP. Hồ Chí Minh", 6689.0],
                     ["VN99", "Other", 1000.0]]
            db.execute("INSERT INTO meta VALUES ('provinces', ?)", (json.dumps(provs),))
            # Insert a fake tile for "Other" province and a real tile inside Hanoi scene
            man = json.loads((ROOT / "web/data/game/manifest.json").read_text())
            hn = next(c for c in man["cities"] if c["id"] == "hn")
            hn_tx, hn_ty = int(hn["map"]["x"] // OF.SIDE), int(hn["map"]["y"] // OF.SIDE)
            hs = next(c for c in man["cities"] if c["id"] == "hoang-sa")
            hs_tx, hs_ty = int(hs["map"]["x"] // OF.SIDE), int(hs["map"]["y"] // OF.SIDE)
            db.executemany("INSERT INTO feat VALUES (?, ?, ?)", [
                (hn_tx, hn_ty, 1),
                (999, 999, 4),
                (hs_tx, hs_ty, 2),
            ])
            db.commit()
            db.close()

            scene_tiles = OF.mly_tiles(cities=("hn", "dn", "hcm"), scope="scene", store_path=db_path)
            self.assertEqual(scene_tiles, [(hn_tx, hn_ty)])
            urban_tiles = OF.mly_tiles(cities=("hn", "dn", "hcm"), scope="urban", store_path=db_path)
            self.assertIn((hn_tx, hn_ty), urban_tiles)
            self.assertNotIn((999, 999), urban_tiles)
            self.assertNotIn((hs_tx, hs_ty), urban_tiles)
            for k in scene_tiles + urban_tiles:
                self.assertFalse(GS.occupied(k))

    def test_mly_tile_429_retry_after_and_atomic_write(self):
        calls = 0

        def fake_open(url, timeout=60):
            nonlocal calls
            calls += 1
            if calls == 1:
                raise urllib.error.HTTPError(url, 429, "Too Many Requests", {"Retry-After": "1"}, None)
            payload = {"data": [{"object_value": "regulatory--no-entry--g1",
                                 "geometry": {"coordinates": [105.8524, 21.0291]},
                                 "last_seen_at": 1700000000000}]}
            return io.BytesIO(json.dumps(payload).encode())

        with tempfile.TemporaryDirectory() as td, mock.patch("pipeline.build.osm_full.time.sleep") as slp, \
                mock.patch("pipeline.build.osm_full.tile_bbox", return_value=(105.8, 21.0, 105.9, 21.1)):
            tx, ty, count = OF._mly_tile(1141, 400, "MLY|SECRET_TOKEN_123", out_dir=Path(td), opener=fake_open)
            self.assertEqual((tx, ty, count), (1141, 400, 1))
            self.assertEqual(calls, 2)
            self.assertTrue(slp.called)
            out_file = Path(td) / "1141_400.json"
            self.assertTrue(out_file.exists())
            self.assertFalse((Path(td) / "1141_400.part").exists())

    def test_mly_tile_401_fails_fast_without_leaking_token(self):
        secret = "MLY|SUPER_SECRET_TEST_TOKEN_999"

        def fail_401(url, timeout=60):
            raise urllib.error.HTTPError(url, 401, "Unauthorized", {}, None)

        with tempfile.TemporaryDirectory() as td, \
                mock.patch("pipeline.build.osm_full.tile_bbox", return_value=(105.8, 21.0, 105.9, 21.1)):
            with self.assertRaises(RuntimeError) as ctx:
                OF._mly_tile(1141, 400, secret, out_dir=Path(td), opener=fail_401)
            msg = str(ctx.exception)
            self.assertIn("401", msg)
            self.assertNotIn(secret, msg)
            self.assertNotIn("access_token", msg)


class MapillarySignsBuilderTest(unittest.TestCase):
    def test_build_dedupes_osm_self_hoang_sa_and_non_signs(self):
        cities_meta = [
            {"id": "hn", "lon": 105.85246, "lat": 21.02912, "bounds": [105.838, 21.015, 105.867, 21.043]},
        ]
        raw_rows = [
            # Within 10 m of OSM sign -> dropped (OSM wins)
            ["regulatory--no-entry--g1", 105.85246, 21.02912, 1700000000000],
            # Duplicate Mapillary detections of same sign within 4 m -> newest kept
            ["regulatory--maximum-speed-limit-50--g1", 105.85400, 21.03000, 1600000000000],
            ["regulatory--maximum-speed-limit-50--g1", 105.85401, 21.03001, 1710000000000],
            # Inside occupied Hoàng Sa -> dropped
            ["regulatory--stop--g1", 112.33, 16.83, 1700000000000],
            # Non-sign -> dropped
            ["object--street-light", 105.85500, 21.03100, 1700000000000],
        ]
        osm_signs = [(105.85248, 21.02913)]
        feats = MS.build_features(raw_rows, osm_signs=osm_signs, cities_meta=cities_meta)
        self.assertEqual(len(feats), 1)
        f = feats[0]
        self.assertEqual(f["type"], "Feature")
        self.assertEqual(f["geometry"]["type"], "Point")
        self.assertEqual(f["geometry"]["coordinates"], [105.85401, 21.03001])
        self.assertEqual(f["properties"]["qcvn"], "P.127:50")
        self.assertEqual(f["properties"]["arch"], "prop.sign.prohibit")
        self.assertEqual(f["properties"]["city"], "hn")
        self.assertEqual(f["properties"]["seen"], "2024-03-09")

    def test_build_writes_valid_odbl_geojson(self):
        with tempfile.TemporaryDirectory() as td:
            td = Path(td)
            raw_dir = td / "raw"
            raw_dir.mkdir()
            (raw_dir / "1141_400.json").write_text(json.dumps([
                ["regulatory--stop--g1", 105.85390, 21.02959, 1700000000000],
                ["object--bench", 105.85395, 21.02960, 1700000000000],
            ]))
            out_path = td / "mapillary-signs.json"
            doc = MS.build(raw_dir=raw_dir, out_path=out_path, store_path=td / "none.sqlite")
            self.assertTrue(out_path.exists())
            parsed = json.loads(out_path.read_text())
            self.assertEqual(parsed, doc)
            self.assertEqual(parsed["type"], "FeatureCollection")
            self.assertEqual(parsed["license"], "ODbL 1.0")
            self.assertEqual(parsed["attribution"], "Traffic sign data: Mapillary")
            self.assertEqual(parsed["sources"], ["mapillary_points"])
            self.assertEqual(parsed["count"], 1)

    def test_committed_layer_and_licence_catalog(self):
        out = ROOT / "web/data/game/mapillary-signs.json"
        self.assertTrue(out.exists())
        doc = json.loads(out.read_text(encoding="utf-8"))
        self.assertEqual(doc["type"], "FeatureCollection")
        self.assertEqual(doc["license"], "ODbL 1.0")
        self.assertEqual(doc["attribution"], "Traffic sign data: Mapillary")
        self.assertEqual(doc["sources"], ["mapillary_points"])

        dl = json.loads((ROOT / "web/data/data-licences.json").read_text(encoding="utf-8"))
        self.assertEqual(dl["sources"].get("mapillary_points"), "odbl")
        entry = dl["files"].get("game/mapillary-signs.json")
        self.assertIsNotNone(entry)
        self.assertEqual(entry["licence"], ["odbl"])
        self.assertEqual(entry["conflicts"], [])


if __name__ == "__main__":
    unittest.main()
