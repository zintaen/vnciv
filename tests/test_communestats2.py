"""Checks on communes.json "dtts" (ethnic-minority and mountain areas 2026–2030) and "osm" (schools and hospitals
mapped in OpenStreetMap), and each unit's kv, dtts, mn, osm_schools, osm_hospitals."""
import csv
import json
import unittest
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
P = ROOT / "web" / "data" / "communes.json"
CSV = ROOT / "data" / "stats" / "communes" / "dtts_2026.csv"


@unittest.skipUnless(P.exists(), "communes.json not built")
class TestCommuneStats2(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = json.loads(P.read_text())
        cls.s = cls.d["dtts"]
        cls.c = cls.d["communes"]

    def test_meta(self):
        s = self.s
        self.assertEqual(s["source"], "bdttg_dtts_2026")
        self.assertIn("bdttg_dtts_2026", self.d["sources"])
        self.assertEqual([x["id"] for x in s["decisions"]], ["60/QĐ-BDTTG", "104/QĐ-BDTTG", "255/QĐ-BDTTG"])
        for k in ("dtts", "fields", "match", "check"):
            self.assertTrue(s["rules"][k], k)
        self.assertEqual(s["amended_255"], [{"province": "KHO", "name": "Xã Đông Khánh Sơn", "from_kv": 1, "to_kv": 3}])

    def test_values(self):
        self.assertEqual(len(self.c), 3321)
        for x in self.c:
            self.assertIn(x["kv"], (None, 0, 1, 2, 3), x["n"])
            self.assertIn(x["dtts"], (0, 1))
            self.assertIn(x["mn"], (0, 1))
            if x["kv"] == 0:  # not listed: no flags
                self.assertEqual((x["dtts"], x["mn"]), (0, 0), x["n"])
            else:  # listed: in at least one of the two areas
                self.assertTrue(x["dtts"] or x["mn"], x["n"])
        # no region stated only for the 25 Hồ Chí Minh City wards (104/QĐ-BDTTG leaves the column empty)
        none = [x for x in self.c if x["kv"] is None]
        self.assertEqual(len(none), 25)
        self.assertEqual({x["p"] for x in none}, {"HCM"})
        self.assertIn("104/HCM", self.s["summary_errata"])

    def test_counts(self):
        n = self.s["count"]
        cnt = Counter(x["kv"] for x in self.c)
        self.assertEqual((n["kv1"], n["kv2"], n["kv3"], n["kv_not_stated"]), (cnt[1], cnt[2], cnt[3], cnt[None]))
        self.assertEqual(n["listed"], 3321 - cnt[0])
        self.assertEqual(n["provinces"], 32)
        listed_provs = {x["p"] for x in self.c if x["kv"] != 0}
        self.assertEqual(len(listed_provs), 32)
        self.assertNotIn("HYE", listed_provs)
        self.assertNotIn("DTH", listed_provs)
        self.assertEqual(sum(v["listed"] for v in self.s["by_province"].values()), n["listed"])
        # whole provinces listed in the source: every unit of Cao Bằng, Điện Biên, Lai Châu, Lạng Sơn, Sơn La
        for p in ("CBA", "DBI", "LCH", "LSO", "SLA"):
            v = self.s["by_province"][p]
            self.assertEqual(v["listed"], v["units"], p)

    @unittest.skipUnless(CSV.exists(), "dtts_2026.csv not parsed")
    def test_against_csv(self):
        rows = list(csv.DictReader(CSV.read_text(encoding="utf-8").splitlines()))
        lists = [r for r in rows if r["kind"] == "list"]
        # the in-force list: 60/104 per province, Nghệ An's replaced by 255
        in_force = [r for r in lists if not (r["province"] == "NAN" and r["decision"] == "60")]
        self.assertEqual(len(in_force), self.s["count"]["listed"])
        for p in self.s["by_province"]:
            want = Counter(r["kv"] for r in in_force if r["province"] == p)
            v = self.s["by_province"][p]
            got = {"1": v["kv1"], "2": v["kv2"], "3": v["kv3"], "": v["kv_not_stated"]}
            if p == "KHO":  # 255 moved one commune from I to III
                want["1"] -= 1
                want["3"] += 1
            self.assertEqual({k: got[k] for k in got if got[k]}, {k: c for k, c in want.items() if c}, p)

    def test_osm(self):
        o = self.d["osm"]
        self.assertEqual(o["source"], "osm_poi")
        self.assertIn("not an official count", o["rule"])
        for layer, f in (("schools", "osm_schools"), ("hospitals", "osm_hospitals")):
            total = sum(x[f] for x in self.c)
            self.assertTrue(all(isinstance(x[f], int) and x[f] >= 0 for x in self.c))
            self.assertEqual(total, o["layers"][layer]["in_a_unit"])
            self.assertLessEqual(total, o["layers"][layer]["mapped_in_vietnam"])
            self.assertGreater(total, 0.99 * o["layers"][layer]["mapped_in_vietnam"])


if __name__ == "__main__":
    unittest.main()
