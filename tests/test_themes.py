"""Invariants of the themes stream's lenses (pipeline/build/ext_themes.py) in web/data/lenses.json."""
import csv
import json
import re
import unittest
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web" / "data"
load = lambda n: json.loads((WEB / f"{n}.json").read_text(encoding="utf-8"))

# id: (group, value range, province lens?)
LENSES = {
    "life_expectancy": ("people", (60, 85), True),
    "ageing_index": ("people", (5, 200), True),
    "crude_birth_rate": ("people", (5, 35), True),
    "total_fertility_rate": ("people", (1, 4), True),
    "net_migration_rate": ("people", (-80, 80), True),
    "fishery_production": ("agriculture", (0, 5e6), True),
    "tourism_travel_turnover": ("culture", (0, 1e10), True),
    "disaster_deaths": ("environment", (0, 5000), True),
    "elevation": ("land", (0, 3200), False),
    "slope": ("land", (0, 45), False),
    "pm25": ("environment", (1, 100), False),
}
ALLOWED_MISSING = {"tourism_travel_turnover": 0.03, "slope": 0.01, "pm25": 0.01}  # Bắc Kạn blank; coastal/island hexes


class TestThemes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        L = load("lenses")
        cls.groups = {g["id"] for g in L["groups"]}
        cls.ids = [l["id"] for l in L["lenses"]]
        cls.by = {l["id"]: l for l in L["lenses"] if l["id"] in LENSES}
        cls.w = load("world")
        cls.land = [i for i, o in enumerate(cls.w["owner"]) if o >= 0]
        cls.sources = {s["id"] for s in load("sources")}

    def test_present_once(self):
        self.assertEqual(set(self.by), set(LENSES))
        self.assertEqual(len(self.ids), len(set(self.ids)), "duplicate lens ids")

    def test_shape(self):
        n = len(self.w["owner"])
        for lid, l in self.by.items():
            grp, _, prov = LENSES[lid]
            self.assertEqual(l["group"], grp)
            self.assertIn(grp, self.groups)
            self.assertEqual(len(l["values"]), n, lid)
            self.assertEqual(len(l["ramp"]), 6)
            self.assertTrue(all(re.fullmatch(r"#[0-9a-f]{6}", c) for c in l["ramp"]), lid)
            self.assertLess(l["domain"][0], l["domain"][1], lid)
            self.assertIn(l["source"], self.sources, lid)
            # (a lens repainted on the 34 provinces lost its only note, "each hex shows its former province")
            self.assertTrue(l["unit"] and l["description"] and (l.get("note") or l.get("level") == "34"), lid)
            if prov:
                self.assertTrue(l.get("year"), lid)
            if l["scale"] == "log":
                self.assertGreater(l["domain"][0], 0, lid)
            # no values on water or foreign hexes
            self.assertTrue(all(v is None for i, v in enumerate(l["values"]) if self.w["owner"][i] < 0), lid)

    def test_ranges_and_coverage(self):
        for lid, l in self.by.items():
            lo, hi = LENSES[lid][1]
            vals = [l["values"][i] for i in self.land]
            have = [v for v in vals if v is not None]
            self.assertTrue(all(lo <= v <= hi for v in have), (lid, min(have), max(have)))
            missing = 1 - len(have) / len(vals)
            self.assertLessEqual(missing, ALLOWED_MISSING.get(lid, 0), (lid, missing))

    def test_one_value_per_former_province(self):
        for lid, l in self.by.items():
            if not LENSES[lid][2]:
                continue
            seen = defaultdict(set)
            for i in self.land:
                seen[self.w["county"][i]].add(l["values"][i])
            self.assertTrue(all(len(s) == 1 for s in seen.values()), lid)
            self.assertGreaterEqual(len(seen), 63, lid)

    def test_matches_csv(self):
        """A hex's value is its province's published figure: NSO's 34-province table where it has one (the province
        frame, pipeline/agg.json), else its former province's."""
        from pipeline.nso.names import std
        iso_std = {c["geoid"]: std(c["name"]) for c in self.w["counties"]}
        abbr_of = {name: abbr for name, (abbr, _) in __import__("pipeline.admin", fromlist=["NEW"]).NEW.items()}
        for lid, path, frame in (("life_expectancy", "p34/life_expectancy.csv", "34"), ("ageing_index", "midcensus2024/ageing_index.csv", "63"),
                                 ("total_fertility_rate", "p34/total_fertility_rate.csv", "34")):
            self.assertEqual(self.by[lid]["level"], frame, lid)
            src = {r["province_std"]: float(r["value"]) for r in csv.DictReader(open(ROOT / "data/stats" / path, encoding="utf-8"))}
            if frame == "34":
                src = {abbr_of[k]: v for k, v in src.items()}
            for i in self.land[::97]:
                p = iso_std[self.w["counties"][self.w["county"][i]]["geoid"]] if frame == "63" else self.w["states"][self.w["owner"][i]]["abbr"]
                self.assertEqual(self.by[lid]["values"][i], src[p], (lid, p))

    def test_ageing_csv(self):
        rows = list(csv.DictReader(open(ROOT / "data/stats/midcensus2024/ageing_index.csv", encoding="utf-8")))
        self.assertEqual(len({r["province_std"] for r in rows}), 63)
        self.assertEqual(max(rows, key=lambda r: float(r["value"]))["province_std"], "Bến Tre")  # 100.1, Table 5

    def test_parser(self):
        from pipeline.build.ext_themes import parse_rows
        self.assertEqual(parse_rows("Hà Giang 102,9 97,0 104,1 62,3 33,3 61,6 5,0 24,9\nTrung du 1,0 2,0"),
                         [("Hà Giang", [102.9, 97.0, 104.1, 62.3, 33.3, 61.6, 5.0, 24.9])])

    def test_translated(self):
        vi = {**json.loads((ROOT / "tools/i18n/vi-data-themes.json").read_text(encoding="utf-8")),
              **json.loads((ROOT / "tools/i18n/vi-data-presentdata.json").read_text(encoding="utf-8")),  # (texts the 34 frame rewrote)
              **json.loads((ROOT / "tools/i18n/vi-data-mapia.json").read_text(encoding="utf-8"))}  # (groups and names set in indicators.py)
        for l in self.by.values():
            for k in ("name", "unit", "description", "note"):
                if k in l:
                    self.assertTrue(vi.get(l[k]), (l["id"], k))



GROUPS = ["people", "economy", "living", "education", "land", "environment", "agriculture", "culture"]
CULTURE = {"relics_special", "festivals", "craft_villages", "worship_places", "world_heritage", "tourism_travel_turnover"}


class TestGroups(unittest.TestCase):
    """The 8 theme groups (pipeline/build/indicators.py GROUPS, applied after every ext_* builder)."""

    @classmethod
    def setUpClass(cls):
        cls.L = load("lenses")
        cls.by = {l["id"]: l for l in cls.L["lenses"]}
        cls.I = load("indicators")
        cls.w = load("world")
        cls.sources = {s["id"] for s in load("sources")}

    def test_groups_in_order(self):
        self.assertEqual([g["id"] for g in self.L["groups"]], GROUPS)
        self.assertNotIn("hazards", {l["group"] for l in self.L["lenses"]})

    def test_every_lens_in_a_group_listed_in_group_order(self):
        order = [GROUPS.index(l["group"]) for l in self.L["lenses"]]
        self.assertEqual(order, sorted(order))
        self.assertEqual({l["id"] for l in self.L["lenses"] if l["group"] == "culture"}, CULTURE)
        for lid, g in (("doctors", "education"), ("fishery_production", "agriculture"), ("disasters", "environment"),
                       ("forest_cover", "land"), ("forest", "land"), ("forest_loss", "environment")):
            self.assertEqual(self.by[lid]["group"], g, lid)

    def test_names_say_what(self):
        self.assertEqual(self.by["growth"]["name"], "Population growth")
        self.assertEqual(self.by["growth_2026"]["name"], "GRDP growth, 9 months 2026 (est.)")
        self.assertEqual(self.by["forest"]["name"], "Forest (WorldCover satellite)")
        self.assertEqual(self.by["forest_loss"]["name"], "Forest lost since 2001")
        self.assertEqual(len({l["name"] for l in self.L["lenses"]}), len(self.L["lenses"]), "two themes share a name")

    def test_coverage_not_themes(self):
        self.assertNotIn("osm_schools", self.by)
        self.assertNotIn("osm_schools", self.I["indicators"])
        # forest_loss: one current-state share, no year series anywhere
        e = self.I["indicators"]["forest_loss"]
        self.assertEqual((e["kind"], e["data_year"]), ("lens", 2025))
        self.assertTrue(all(isinstance(v, (int, float)) for v in e["values"].values()))

    def test_culture_lenses(self):
        abbrs = [s["abbr"] for s in self.w["states"]]
        L = {lid: self.by[lid] for lid in CULTURE - {"tourism_travel_turnover"}}
        self.assertEqual(len(L), 5)
        for lid, l in L.items():
            self.assertEqual((l["level"], l["nature"], l["higher_is"]), ("34", "measured", "neutral"), lid)
            self.assertIn(l["source"], self.sources, lid)
            self.assertTrue(l["year"] and l["description"] and l["unit"] and l["note"], lid)
            self.assertGreaterEqual(l["data_year"], 2025, lid)
            self.assertLess(l["domain"][0], l["domain"][1], lid)
            vals = {}
            for i, o in enumerate(self.w["owner"]):
                v = l["values"][i]
                self.assertEqual(v is None, o < 0, lid)
                if o >= 0:
                    self.assertGreaterEqual(v, 0, lid)
                    self.assertEqual(vals.setdefault(abbrs[o], v), v, lid)  # one value per province
            self.assertEqual(len(vals), 34, lid)
            self.assertEqual(self.I["indicators"][lid]["values"], dict(sorted(vals.items())), lid)
        self.assertEqual(sum(self.I["indicators"]["world_heritage"]["values"].values()), 9)
        self.assertGreaterEqual(sum(self.I["indicators"]["relics_special"]["values"].values()), load("relics")["listed"])

    def test_location_parser(self):
        from pipeline.build.ext_themes_culture import provinces_named
        self.assertEqual(provinces_named("Thành phố Hải Phòng, tỉnh Đăk Lăk, thành phố Hồ Chí Minh, tỉnh Cà Mau"),
                         ["HPH", "DLA", "HCM", "CMA"])
        self.assertEqual(provinces_named("Phường Kon Tum, tỉnh Quảng Ngãi"), ["QNG"])  # a former province's name as a ward
        self.assertEqual(provinces_named("thành phố Gò Công, huyện Tân Phú Đông, tỉnh Tiền Giang."), ["DTH"])
        self.assertEqual(provinces_named("Phường Tam Chúc, Ninh Bình"), ["NBI"])


if __name__ == "__main__":
    unittest.main()
