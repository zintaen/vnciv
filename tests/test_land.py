"""land: web/data/land.json (pipeline/build/ext_land.py), the wave pipeline (pipeline/live/waves.py, no network: a real
file it made is the fixture) and the browser helpers (web/js/ext/land/field.test.mjs)."""
import datetime
import json
import subprocess
import unittest
from pathlib import Path

from pipeline import sources
from pipeline.live import waves

ROOT = Path(__file__).resolve().parent.parent
LAND = ROOT / "web/data/land.json"


class Land(unittest.TestCase):
    def test_land_json(self):
        d = json.loads(LAND.read_text())
        world = json.loads((ROOT / "web/data/world.json").read_text())
        for k in ("plumes", "dams", "turbines", "windfarms", "solar", "salt", "ponds"):
            self.assertIn(k, d["rules"])
            self.assertEqual(d["counts"][k], len(d[k]))
            for row in d[k]:
                self.assertTrue(0 <= row[0] <= world["width"] and 0 <= row[1] <= world["height"], (k, row))
        for k in ("plumes", "dams", "turbines", "solar", "salt", "ponds"):
            self.assertGreater(len(d[k]), 20, k)
        self.assertTrue(all(r[3] in (0, 1, 2) for r in d["plumes"]))
        for ids in d["sources"].values():
            for i in ids:
                self.assertIn(i, sources.BY_ID)
        self.assertLess(len(LAND.read_bytes()), 200_000)

    def test_waves_fixture(self):
        doc = waves.validate(json.loads((ROOT / "tests/fixtures/waves_now.json").read_text()))
        with self.assertRaises(ValueError):
            waves.validate({**doc, "h": doc["h"][:-1]})
        with self.assertRaises(ValueError):
            waves.validate({**doc, "h": [99.0] * len(doc["h"])})
        self.assertIn("filter_gfswave.pl", waves.filter_url(*waves.gfs.pick_cycle(datetime.datetime(2026, 11, 29, 3))[0]))

    def test_field_js(self):
        out = subprocess.run(["node", str(ROOT / "web/js/ext/land/field.test.mjs")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr)


if __name__ == "__main__":
    unittest.main()
