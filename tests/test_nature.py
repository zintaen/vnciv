"""Phase N2 "nature now": live parsers (tools/live_nature.py), the reef grid (ext_nature), sources, and the node self-test
web/js/ext/nature/nature.test.mjs (plan.js rules + nature_*.json invariants)."""
import gzip
import json
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

import sys  # noqa: E402
sys.path.insert(0, str(ROOT / "tools"))
import live_nature as L  # noqa: E402
from pipeline import sources  # noqa: E402
from pipeline.build.ext_nature import reef_grid, sea_place  # noqa: E402

CSV = """latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,confidence,version,bright_ti5,frp,daynight
21.1,105.2,330.1,0.4,0.5,2026-11-28,0612,N20,nominal,2.0NRT,290.1,3.456,D
21.1,105.2,330.1,0.4,0.5,2026-11-28,1805,N21,high,2.0NRT,290.1,,N
21.1,105.2,330.1,0.4,0.5,2026-11-28,0612,N20,low,2.0NRT,290.1,1.0,D
30.8,121.4,325.3,0.4,0.6,2026-11-28,0416,N20,nominal,2.0NRT,289.3,1.3,D
"""


class Nature(unittest.TestCase):
    def test_parse_firms(self):
        rows = L.parse_firms(CSV)
        self.assertEqual(rows, [[21.1, 105.2, "2026-11-28T06:12Z", "N20", 3.5, "n", 0],
                                [21.1, 105.2, "2026-11-28T18:05Z", "N21", None, "h", 1]])  # low and out-of-frame dropped

    def test_trim(self):
        rows = [[21.0, 105.0, f"2026-11-{d:02d}T06:00Z", "N20", 1.0, "n", 0] for d in range(1, 29) for _ in range(20)]
        doc = L.trim(dict(rule="r", fires=rows, trimmed_before=None), limit=8000)
        self.assertLessEqual(len(json.dumps(doc, separators=(",", ":"))), 8000)
        self.assertEqual(doc["fires"][-1][2], "2026-11-28T06:00Z")  # the newest stay
        self.assertEqual(doc["trimmed_before"], doc["fires"][0][2])
        self.assertIsNone(L.trim(dict(fires=rows[:3], trimmed_before=None))["trimmed_before"])

    def test_monthofyear(self):
        res = [dict(value=30.26, period=dict(label="1"), coverage=dict(observedCount=25)),
               dict(value=12.0, period=dict(label="July"), coverage=dict(observedCount=12)),
               dict(value=99.0, period=dict(label="x", datetimeFrom=dict(utc="2020-03-01T00:00:00Z")), coverage=dict(observedCount=5)),
               dict(value=50.0, period=dict(label="", datetimeFrom=dict(utc="2020-04-01T00:00:00Z")), coverage=dict(observedCount=30))]
        out = L.parse_monthofyear(res)
        self.assertEqual(out[0], 30.3)
        self.assertEqual(out[6], 12.0)
        self.assertIsNone(out[2])  # under 10 days observed
        self.assertEqual(out[3], 50.0)

    def test_reef_grid(self):
        sq = lambda x, y: dict(type="Polygon", coordinates=[[[x, y], [x + .001, y], [x + .001, y + .001], [x, y]]])  # noqa: E731
        f = [dict(id="a", properties=dict(class_name="Coral/Algae", area_sqkm=0.2), geometry=sq(109.21, 12.21)),
             dict(id="a", properties=dict(class_name="Coral/Algae", area_sqkm=0.2), geometry=sq(109.21, 12.21)),  # dup
             dict(id="b", properties=dict(class_name="Seagrass", area_sqkm=0.1), geometry=sq(109.22, 12.22)),
             dict(id="c", properties=dict(class_name="Sand", area_sqkm=5), geometry=sq(109.22, 12.22))]
        g = reef_grid(f)
        self.assertEqual(list(g), [(109.2, 12.2)])
        self.assertAlmostEqual(g[(109.2, 12.2)]["coral"], 0.2)
        self.assertAlmostEqual(g[(109.2, 12.2)]["seagrass"], 0.1)

    def test_sources(self):
        for sid in ("nasa_firms_viirs", "allen_coral_atlas", "vnl_v2_zenodo", "satpm_v6gl03_monthly", "usgs_comcat_history"):
            s = sources.BY_ID[sid]
            for k in ("title", "publisher", "homepage", "license", "description", "used_for"):
                self.assertTrue(s[k], (sid, k))
        for p in (ROOT / "web/data").glob("nature_*.json"):
            d, name = json.loads(p.read_text()), p.name
            self.assertTrue(d.get("rule") or d.get("rules"), name)
            for sid in d.get("sources", [d.get("source_id")]):
                self.assertIn(sid, sources.BY_ID)

    def test_sizes(self):
        for p in (ROOT / "web/data").glob("nature_*.json"):
            self.assertLess(len(gzip.compress(p.read_bytes())), 1_500_000, p.name)

    def test_node(self):
        out = subprocess.run(["node", "web/js/ext/nature/nature.test.mjs"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr)

    def test_sea_place(self):
        self.assertEqual(sea_place("South China Sea"), ("East Sea (Biển Đông)", "Biển Đông"))
        self.assertEqual(sea_place("120 km NNE of South China Sea"),
                         ("120 km NNE of East Sea (Biển Đông)", "120 km về phía Bắc Đông Bắc của Biển Đông"))
        self.assertEqual(sea_place("7 km S of Huanggang, China"), ("7 km S of Huanggang, China", None))
        for p in (ROOT / "web/data").glob("nature_*.json"):
            self.assertNotIn("South China Sea", p.read_text(), p.name)

    def test_i18n(self):
        tr = json.loads((ROOT / "tools/i18n/vi-data-nature.json").read_text())
        strings = []
        for s in sources.SOURCES:
            if s["id"] in ("nasa_firms_viirs", "allen_coral_atlas", "vnl_v2_zenodo", "satpm_v6gl03_monthly", "usgs_comcat_history"):
                strings += [s["title"], s["publisher"], s["license"], s["description"], *s["used_for"]]
        for name in ("nature_lights", "nature_air", "nature_quakes", "nature_reefs"):
            p = ROOT / "web/data" / f"{name}.json"
            if p.exists():
                strings += json.loads(p.read_text())["rules"].values()
        fires = json.loads((ROOT / "web/data/nature_fires.json").read_text())
        strings += [fires["rule"], fires["credit"]]
        for x in strings:
            self.assertTrue(tr.get(x), x[:80])


if __name__ == "__main__":
    unittest.main()
