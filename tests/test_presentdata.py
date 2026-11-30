"""The present-day data (pipeline/build/indicators.py): the 63 → 34 province frame (pipeline/agg.json), indicators.json,
each lens's data year and the freshness rule (pipeline/freshness.json, docs/DATA_REFRESH.md "Stale sources")."""
import datetime as dt
import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
DATA = ROOT / "web/data"
AGG = json.loads((ROOT / "pipeline/agg.json").read_text(encoding="utf-8"))
FRESH = json.loads((ROOT / "pipeline/freshness.json").read_text(encoding="utf-8"))
I = json.loads((DATA / "indicators.json").read_text(encoding="utf-8"))
L = json.loads((DATA / "lenses_index.json").read_text(encoding="utf-8")) if (DATA / "lenses_index.json").exists() else None
INTERIM = (ROOT / "data/interim/_stats.json").exists()


def lenses():
    if L is None:
        from pipeline.build.pack import ensure
        ensure()
        return json.loads((DATA / "lenses_index.json").read_text(encoding="utf-8"))
    return L


def vn_year():
    return (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=7)).year


def stale(x, year=None):
    return (not x.get("timeless") and isinstance(x.get("data_year"), int)
            and (year or vn_year()) - x["data_year"] > FRESH["max_age_years"])


class AggregateRule(unittest.TestCase):
    def test_sum_and_weighted(self):
        from pipeline.build.indicators import aggregate
        mem = {"X": ["a", "b"], "Y": ["c"], "Z": ["d", "e"]}
        v = {"a": 10.0, "b": 30.0, "c": 5.0, "d": 1.0}
        self.assertEqual(aggregate(v, mem, "sum"), {"X": 40.0, "Y": 5.0, "Z": None})  # a missing member: none, not a guess
        w = {"a": 1.0, "b": 3.0, "c": 2.0, "d": 1.0, "e": 1.0}
        got = aggregate({"a": 1.0, "b": 3.0, "c": 7.0, "d": 2.0, "e": 4.0}, mem, "weighted:w", w)
        self.assertEqual(got["X"], (1 * 1 + 3 * 3) / (1 + 3))  # sum(w·x) / sum(w)
        self.assertEqual(got["Y"], 7.0)
        self.assertEqual(got["Z"], 3.0)
        self.assertIsNone(aggregate({"a": 1.0, "b": 2.0}, {"X": ["a", "b"]}, "weighted:w", {"a": 1.0})["X"])  # no weight
        with self.assertRaises(ValueError):
            aggregate(v, mem, "none")

    def test_members_are_the_merger(self):
        from pipeline.build.indicators import members
        m = members()
        self.assertEqual(len(m), 34)
        self.assertEqual(sum(len(x) for x in m.values()), 63)
        self.assertEqual(sorted(m["AGI"]), sorted(["44", "47"]))  # An Giang + Kiên Giang

    def test_merged_population_is_the_sum_of_its_former_provinces(self):
        from pipeline.build.indicators import aggregate, members, read_series
        s = read_series()["population"]["levels"]
        p63 = {k: v["2025"] for k, v in s["63"].items()}
        got = aggregate(p63, members(), "sum")
        for abbr, ys in s["34"].items():  # NSO's published 34-province figure, thousand persons, one decimal
            self.assertAlmostEqual(got[abbr], ys["2025"], delta=0.1 * len(members()[abbr]) + 1e-9, msg=abbr)

    def test_rules_are_data(self):
        rules = {"sum", "none"} | {f"weighted:{w}" for w in AGG["weights"]}
        self.assertTrue(set(AGG["series"].values()) <= rules)
        self.assertTrue({c["agg"] for c in AGG["lenses"].values()} <= rules)
        # every published series has a rule, and the file says which one it used
        for sid, e in I["indicators"].items():
            if e["kind"] == "series":
                self.assertEqual(e["agg"], AGG["series"][sid], sid)


class IndicatorsFile(unittest.TestCase):
    def test_shape(self):
        self.assertEqual(I["frame"], "34")
        self.assertEqual(sum(len(r["members34"]) for r in I["regions"].values()), 34)
        self.assertEqual(sum(len(r["members63"]) for r in I["regions"].values()), 63)
        for k, e in I["indicators"].items():
            self.assertIn(e["frame"], ("34", "63"), k)
            self.assertIsInstance(e["data_year"], (int, type(None)), k)
            if e["frame"] == "34":
                self.assertTrue(set(e["values"]) <= set(I["regions"]["red_river"]["members34"]) | {a for r in I["regions"].values() for a in r["members34"]})
            if e["frame"] == "63":
                self.assertEqual(e["agg"] in ("none", None), True, k)  # only what cannot be combined stays on the 63
            if e["aggregated"]:
                self.assertEqual(e["aggregated"]["nature"], "modelled")
        # a DERIVED sum of the former provinces is flagged; a published 34 figure is not
        self.assertEqual(I["indicators"]["paddy_production"]["aggregated"]["rule"], "sum")
        self.assertIsNone(I["indicators"]["population"]["aggregated"])

    def test_paddy_sum_of_former_provinces(self):
        from pipeline.build.indicators import members, read_series
        lv = read_series()["paddy_production"]["levels"]
        y = I["indicators"]["paddy_production"]["year"]
        for abbr, isos in members().items():
            if all(y in lv["63"].get(i, {}) for i in isos):
                self.assertAlmostEqual(I["indicators"]["paddy_production"]["values"][abbr], sum(lv["63"][i][y] for i in isos), places=6)

    def test_region_mean(self):
        e = I["indicators"]["population"]
        for rid, r in I["regions"].items():
            xs = [e["values"][a] for a in r["members34"]]
            self.assertAlmostEqual(e["regions"][rid], sum(xs) / len(xs), places=4)

    def test_region_mean_of_a_rate_is_weighted(self):
        from pipeline.build.indicators import region_means, region_weight
        self.assertEqual([region_weight("sum"), region_weight("weighted:employed"), region_weight("none"), region_weight(None, "hex_mean"),
                          region_weight(None)], [None, "employed", "population", "area", "population"])
        regs = {"r": {"members34": ["X", "Y"], "members63": ["a", "b", "c"]}}
        mem = {"X": ["a", "b"], "Y": ["c"]}
        W8 = {"population": ({"a": 1.0, "b": 3.0, "c": 12.0}, "2025")}  # X weighs 1 + 3 = 4, Y weighs 12
        self.assertAlmostEqual(region_means({"X": 10.0, "Y": 20.0}, regs, "34", "population", W8, mem)["r"], (4 * 10 + 12 * 20) / 16, places=5)
        self.assertAlmostEqual(region_means({"a": 1.0, "c": 3.0}, regs, "63", "population", W8, mem)["r"], (1 * 1 + 12 * 3) / 13, places=5)
        self.assertEqual(region_means({"X": 10.0, "Y": 20.0}, regs, "34")["r"], 15.0)  # a count: the plain mean
        self.assertIsNone(region_means({"X": 10.0}, regs, "34", "population", {"population": ({"a": 1.0}, "2025")}, mem)["r"])  # no weight
        e = I["indicators"]["income_per_capita_monthly"]
        self.assertEqual(e["region_weight"], "population")
        for rid, r in I["regions"].items():  # a weighted mean lies within its provinces' range
            xs = [e["values"][a] for a in r["members34"] if a in e["values"]]
            self.assertTrue(min(xs) <= e["regions"][rid] <= max(xs), rid)

    def test_no_years(self):
        for e in I["indicators"].values():
            self.assertNotIsInstance(next(iter(e["values"].values()), 0), dict)  # one value per province, no series


class LensFrame(unittest.TestCase):
    def test_every_former_province_lens_has_a_rule(self):
        for l in lenses()["lenses"]:
            if l.get("level") == "63" or l.get("agg"):
                self.assertIn(l["id"], AGG["lenses"], l["id"])
            if l["id"] in AGG["lenses"]:
                self.assertIn(l.get("level"), ("34", "63"), l["id"])
                self.assertEqual(l.get("level") == "63", l["agg"] == "none" and not AGG["lenses"][l["id"]].get("published"), l["id"])
            if l.get("aggregated"):
                self.assertEqual((l["level"], l["nature"], l["aggregated"]["from"]), ("34", "modelled", "63"), l["id"])
            self.assertNotIn("Each hex shows the figure of its former province", l.get("note", "") if l.get("level") == "34" else "")

    @unittest.skipUnless(INTERIM, "needs data/interim")
    def test_growth_is_population_weighted(self):
        from pipeline.build.indicators import members
        from pipeline.store import load_interim
        from pipeline.build.pack import ensure
        ensure()
        st = load_interim("_stats")["rows"]
        vals = json.loads((DATA / "lens/growth.json").read_text())
        W = json.loads((DATA / "world.json").read_text())
        got = {}
        for i, o in enumerate(W["owner"]):
            if o >= 0 and vals[i] is not None:
                got.setdefault(W["states"][o]["abbr"], vals[i])
        for abbr, isos in members().items():
            p25 = sum(st[i]["pop_series"]["2025"] for i in isos)
            p19 = sum(st[i]["pop_series"]["2019"] for i in isos)
            self.assertAlmostEqual(got[abbr], p25 / p19 - 1, places=4, msg=abbr)


class Freshness(unittest.TestCase):
    def test_every_lens_has_a_year_or_is_timeless(self):
        for l in lenses()["lenses"]:
            self.assertTrue(isinstance(l.get("data_year"), int) or l.get("timeless"), l["id"])
        self.assertEqual(lenses()["freshness"]["max_age_years"], FRESH["max_age_years"])

    def test_config_years_are_in_the_descriptions(self):
        by = {l["id"]: l for l in lenses()["lenses"]}
        for lid, y in FRESH["years"].items():
            if isinstance(y, int):
                self.assertIn(str(y), by[lid]["description"], lid)
        for lid in FRESH["timeless"]:
            self.assertIn(lid, by)

    def test_stale_rule(self):
        self.assertFalse(stale({"data_year": 2021}, 2026))
        self.assertTrue(stale({"data_year": 2020}, 2026))
        self.assertFalse(stale({"data_year": 2010, "timeless": "x"}, 2026))

    def test_stale_table_in_data_refresh(self):
        """docs/DATA_REFRESH.md "Stale sources" lists exactly the lenses hidden this (Vietnam) year."""
        text = (ROOT / "docs/DATA_REFRESH.md").read_text(encoding="utf-8")
        sec = text.split("## Stale sources", 1)[1].split("\n## ", 1)[0]
        rows = [[c.strip() for c in ln.strip().strip("|").split("|")] for ln in sec.splitlines()
                if ln.startswith("| `")]
        got = {r[0].strip("`"): (r[1], int(r[2]), r[3]) for r in rows}
        want = {l["id"]: (l["name"], l["data_year"], l["source"]) for l in lenses()["lenses"] if stale(l)}
        self.assertEqual(got, want, "regenerate the table: python -m tests.test_presentdata table")


if __name__ == "__main__":
    import sys
    if sys.argv[1:] == ["table"]:
        print("| Lens | Name | Data year | Source |\n|---|---|---|---|")
        for l in lenses()["lenses"]:
            if stale(l):
                print(f"| `{l['id']}` | {l['name']} | {l['data_year']} | {l['source']} |")
    else:
        unittest.main()
