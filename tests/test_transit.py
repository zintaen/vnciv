"""Phase V (vehicles v2): transit.json, vehmix.json, the sprites-v atlas, the vehicles2 kit pack, and the node test."""
import gzip
import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"


def load(p):
    return json.loads((WEB / p).read_text())


class Transit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.t = load("data/transit.json")

    def test_every_schedule_is_sourced(self):
        from pipeline import sources
        rows = [self.t["rail"], *self.t["metro"], *self.t["cable"], *self.t["ferry"], *self.t["air"]["frequency"]]
        for r in rows:
            self.assertTrue(r["sources"], r.get("id"))
            for s in r["sources"]:
                self.assertIn(s, sources.BY_ID, s)
        for s in self.t["sources"]:
            self.assertIn(s, sources.BY_ID, s)
            src = sources.BY_ID[s]
            for k in ("title", "publisher", "homepage", "license", "description", "used_for", "files"):
                self.assertTrue(src.get(k), (s, k))

    def test_train_times_increase_along_the_line(self):
        rail = self.t["rail"]
        kms = [s["km"] for s in rail["stations"]]
        self.assertEqual(kms, sorted(kms))
        self.assertEqual(kms[-1], 1726)
        for tr in rail["trains"]:
            times = [v for st in tr["stops"] for v in st[1:] if v is not None]
            self.assertEqual(times, sorted(times), tr["id"])
            idx = [st[0] for st in tr["stops"]]
            self.assertEqual(idx, sorted(idx, reverse=tr["dir"] == "N"), tr["id"])
            for s, arr, dep in tr["stops"]:
                if arr is not None and dep is not None:
                    self.assertTrue(0 <= dep - arr <= 60, (tr["id"], s, arr, dep))  # dwell under an hour

    def test_every_station_from_the_official_timetable(self):
        # dsvn: intermediate stations with their km (Vietnam Railways), SE17–SE24 too, TN trains at Tết
        rail = self.t["rail"]
        st = {s["name"]: s for s in rail["stations"]}
        self.assertIn("transit_dsvn", rail["sources"])
        self.assertGreaterEqual(len(st), 35)
        self.assertEqual((st["Vinh"]["km"], st["Đà Nẵng"]["km"], st["Nha Trang"]["km"]), (319, 791, 1315))
        self.assertGreaterEqual(sum("x" in s for s in rail["stations"]), len(st) - 3)
        ids = {tr["id"] for tr in rail["trains"]}
        self.assertLessEqual({f"SE{i}" for i in (*range(1, 13), 17, 18, 19, 20, 21, 22, 23, 24)}, ids)
        se1 = next(tr for tr in rail["trains"] if tr["id"] == "SE1")
        names = [rail["stations"][i]["name"] for i, _a, _d in se1["stops"]]
        self.assertEqual(names[:4], ["Hà Nội", "Phủ Lý", "Nam Định", "Ninh Bình"])
        self.assertEqual(se1["stops"][0][2], 21 * 60 + 45)
        tet = rail["tet_2027"]
        self.assertEqual({tr["id"] for tr in tet["trains"]}, {"TN3", "TN4", "TN5", "TN6"})
        for tr in tet["trains"]:
            times = [v for s in tr["stops"] for v in s[1:] if v is not None]
            self.assertEqual(times, sorted(times), tr["id"])

    def test_metro_headways_sane(self):
        for line in self.t["metro"]:
            for s in line["service"]:
                self.assertLess(s["open"], s["close"])
                for a, b, h in s.get("windows", []):
                    self.assertLess(a, b)
                    self.assertTrue(2 <= h <= 30, (line["id"], h))
                for h in s.get("peak_min") or []:
                    self.assertTrue(2 <= h <= 30)
            self.assertGreaterEqual(len(line["stations"]), 8, line["id"])

    def test_expired_rows_marked(self):
        # review fix: a timetable whose validity ended before the build date is marked expired (the page skips it)
        from pipeline.build.ext_transit import mark_expired
        doc = {"rail": {"valid": {"from": "2026-08-17", "to": "2026-12-30"}}, "metro": [{"id": "m", "valid_from": "2026-01-02"}],
               "cable": [{"id": "c", "valid": {"from": "2026-04-10", "to": "2026-08-31"}}, {"id": "f", "valid": "2026"}],
               "ferry": [{"id": "x", "valid": {"from": "2026-11-01", "to": "2026-11-30"}}]}
        self.assertEqual(mark_expired(doc, "2026-12-01"), ["c", "x"])
        self.assertTrue(doc["cable"][0]["expired"] and "expired" not in doc["rail"])
        built = {c["id"]: c for c in self.t["cable"]}
        self.assertTrue(built["bana"].get("expired"), "Bà Nà's 2026 festival schedule ended 2026-08-31")

    def test_ferries_and_air(self):
        for f in self.t["ferry"]:
            self.assertTrue(f["valid"], f["id"])
        self.assertTrue(all(r["carriers"] >= 1 for r in self.t["air"]["routes"]))
        self.assertNotIn("airline", json.dumps(self.t["air"]["routes"]))  # routes and counts only

    def test_size(self):
        for n in ("transit.json", "vehmix.json", "sprites-v.json"):
            self.assertLess(len(gzip.compress((WEB / "data" / n).read_bytes())), 300_000, n)


class VehMix(unittest.TestCase):
    def test_regions(self):
        m = load("data/vehmix.json")
        self.assertEqual(len(m["former_provinces"]), 63)
        self.assertEqual(len(m["states"]), 34)
        self.assertEqual(set(m["regions"]), {"red_river", "north_mountains", "central_coast", "highlands", "south_east", "mekong"})
        self.assertEqual(m["vhlss_2022_per_100_households"]["rural"], {"cars": 3.5, "motorbikes": 158.4})
        self.assertTrue(any("ILLUSTRATIVE" in r for r in m["rules"]))
        self.assertEqual(m["states"]["HCM"], "south_east")
        self.assertEqual(m["states"]["LDO"], "highlands")


class Assets(unittest.TestCase):
    def test_atlas_and_kit(self):
        idx = load("data/sprites-v.json")
        for s in ("2", "3"):
            self.assertTrue((WEB / f"data/sprites-v@{s}x.webp").exists())
        self.assertIn("no brand", idx["note"])
        kit = load("assets/game/kit.json")
        p = kit["packs"]["vehicles2"]
        self.assertEqual(p["bytes"], (WEB / "assets/game" / p["file"]).stat().st_size)
        self.assertLess(p["bytes"], 600_000)  # culture3d: detailed PBR models (was 400 kB); kit rule: pack ≤ 1 MB, kit ≤ 3 MB
        self.assertNotIn("vehicles2", kit["core"])
        for a in p["assets"]:
            self.assertIn("lights", kit["assets"][a])

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_node(self):
        r = subprocess.run(["node", "web/js/ext/street/atlas-v.test.mjs"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)


@unittest.skipUnless((ROOT / "data/raw/transit_rail_timetable/vietnamtourism_hn_hcm.txt").exists(), "raw sources not downloaded")
class Builder(unittest.TestCase):
    def test_sources_still_say_so(self):
        from pipeline.build import ext_transit as t
        travel = json.loads((WEB / "data/game/travel.json").read_text())
        self.assertEqual(t.rail(travel)["trains"], load("data/transit.json")["rail"]["trains"])
        t.metro_service(); t.cable_facts(); t.ferries(travel); t.air(travel)
        self.assertEqual(t.vehmix()["states"], load("data/vehmix.json")["states"])


if __name__ == "__main__":
    unittest.main()
