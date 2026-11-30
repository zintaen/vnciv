"""indicators.json: the latest published figure of every province indicator, on the 34 provinces (after 1 July 2025);
and the province frame and data year of every lens in lenses.json.

* Series (data/stats/series/*.csv, long format: province_std, level 63|34, year, value, unit, source_url, status; plus
  PCI, Customs exports and the 34 provinces' average population 2025): only the latest year is kept. A value the
  source publishes for the 34 provinces is used as published; else the 63 former provinces' values are combined by the
  series' rule in pipeline/agg.json (sum | weighted:<weight> | none); a rule of none keeps the 63 former provinces.
* Map themes without a series (lenses): each province's value as the map shows it (a 34-province lens: the province's
  figure; a per-hex lens: the mean of its hexes; a 63-province lens: the former province's figure).
* Every indicator carries Vietnam's figure (NSO, same year and unit) and each region's mean (region_weight: a rate or
  per-person figure is weighted by its agg rule's weight, else by population; a per-hex theme by area; a count or total
  is the plain mean of the region's provinces).
* Lenses (lenses.json, rewritten in place: this runs after every ext_* builder): a lens painted by the 63 former
  provinces is repainted on the 34 by its rule in pipeline/agg.json (`published`: NSO's 34-province table; else the
  former provinces combined by `agg`, marked modelled; `none`: kept on the 63). Every lens gets `data_year` and, for
  terrain and climate normals, `timeless` (pipeline/freshness.json); lenses.json gets `freshness`, and its groups,
  group of each lens and a few names from GROUPS / GROUP_OF / RENAME below (osm_schools is dropped: see DROP).
* coverage: how much of a layer OpenStreetMap maps per province (schools), shown in the data hub's Sources tab.
"""
from __future__ import annotations

import csv
import json
import re
from collections import Counter, defaultdict

from ..admin import NEW, fold, old_units
from ..fetch import ROOT
from ..nso.names import std
from ..store import load_interim, load_web, write_web
from .common import World

STATS = ROOT / "data" / "stats"
AGG = json.loads((ROOT / "pipeline" / "agg.json").read_text(encoding="utf-8"))
FRESH = json.loads((ROOT / "pipeline" / "freshness.json").read_text(encoding="utf-8"))
NAME_FIX = {"Bà Rịa - Vũng Tàu": "Bà Rịa–Vũng Tàu"}
# The 34 provinces' average population 2025 (NSO yearbook appendix), not in data/stats/series/population.csv
EXTRA34 = {"population": STATS / "p34" / "population_2025.csv"}
# series → the map lens that draws it (same measure; the lens converts units)
LENS_OF = {"income_per_capita_monthly": "income", "grdp_per_capita": "gdp_pc", "labour_productivity": "productivity",
           "poverty_rate_multidimensional": "poverty", "gini": "gini", "unemployment_rate": "unemployment",
           "internet_users": "internet", "hygienic_water_share": "clean_water", "trained_labour_share": "trained",
           "it_skills_share": "it_skills", "hdi": "hdi", "pci": "pci", "life_expectancy": "life_expectancy",
           "crude_birth_rate": "crude_birth_rate", "total_fertility_rate": "total_fertility_rate",
           "net_migration_rate": "net_migration_rate", "fishery_production": "fishery_production",
           "tourism_travel_turnover": "tourism_travel_turnover", "exports_customs": "exports_customs"}
# NSO's six regions of the 34 provinces (Statistical Yearbook 2025 appendix) → ids
REGIONS = {"Red River Delta": "red_river", "Northern Midlands and Mountains": "north_mountains", "North Central": "north_central",
           "South Central Coast and Central Highlands": "south_central", "South East": "south_east", "Mekong River Delta": "mekong"}
HEXES_NOTE = "Each hex shows the figure of its former province (before 1 July 2025)."
RULES = {
    "frame": AGG["rule"],
    "latest": "Each indicator keeps its latest year only: the latest year any frame has, on the 34 provinces where the "
              "source publishes them that year. Missing provinces stay missing (no interpolation).",
    "regions": "Region: one of the six regions the NSO Statistical Yearbook 2025 groups the 34 provinces in (appendix, "
               "p.1147-1148); a former province counts in its 2025 province's region. A region's value is the mean of its "
               "provinces' values: weighted by population for a rate, share or per-person figure (by employed workers, "
               "labour force or area where the indicator's 63 → 34 rule names that weight; a per-hex theme by area), the "
               "plain mean for a count or total (region_weight in each indicator). A province whose weight is unknown "
               "leaves its region without a value (never guessed).",
    "nation": "Vietnam: NSO's national figure of the same year and unit, when published.",
    "lenses": "A map theme without a yearly series: the 34 provinces' figure (each hex of a province holds it), the mean "
              "of the province's 5 km hexes for a per-hex theme, or the former province's figure on the 63.",
}

# The theme groups, in order, and the lenses that move or change name: applied to lenses.json after every ext_* builder
# (the builders' own group ids and names agree with this, so a full rebuild gives the same file).
GROUPS = [{"id": "people", "name": "People"}, {"id": "economy", "name": "Economy"},
          {"id": "living", "name": "Daily life"}, {"id": "education", "name": "Education & health"},
          {"id": "land", "name": "Land & terrain"}, {"id": "environment", "name": "Environment & hazards"},
          {"id": "agriculture", "name": "Agriculture & fisheries"}, {"id": "culture", "name": "Culture & tourism"}]
GROUP_OF = {"doctors": "education", "fishery_production": "agriculture", "tourism_travel_turnover": "culture",
            "disasters": "environment", "disaster_deaths": "environment", "forest_loss": "environment"}
RENAME = {"growth": "Population growth", "growth_2026": "GRDP growth, 9 months 2026 (est.)",
          "forest": "Forest (WorldCover satellite)", "forest_loss": "Forest lost since 2001",
          # the yearly statistics, named apart from the live feeds of the "Lúc này" chip (owner, 2026-11-30)
          "pm25": "PM2.5, annual average", "temperature": "Average annual temperature", "rainfall": "Average annual rainfall"}
# OpenStreetMap's school count measures how well schools are mapped, not how many there are: shown as data coverage
# in the data hub's Sources tab (indicators.json `coverage`), not as a theme.
DROP = {"osm_schools"}


def regroup(L):
    L["groups"] = GROUPS
    L["lenses"] = [l for l in L["lenses"] if l["id"] not in DROP]
    order = {g["id"]: k for k, g in enumerate(GROUPS)}
    for l in L["lenses"]:
        l["group"] = GROUP_OF.get(l["id"], l["group"])
        l["name"] = RENAME.get(l["id"], l["name"])
        assert l["group"] in order, (l["id"], l["group"])
    L["lenses"].sort(key=lambda l: order[l["group"]])  # stable: each group keeps its own order


def osm_coverage():
    """{osm_schools: {source, year, rule, values: {abbr: schools mapped}}}: the communes' OpenStreetMap school counts
    (web/data/communes.json) summed by province."""
    C = load_web("communes.json")
    by = Counter()
    for c in C["communes"]:
        by[c["p"]] += c.get("osm_schools") or 0
    meta = C["osm"]["layers"]["schools"]
    return {"osm_schools": {"source": C["osm"]["source"], "year": meta["retrieved"][:4], "rule": C["osm"]["rule"],
                            "total": meta["mapped_in_vietnam"], "values": dict(sorted(by.items()))}}


# Definition breaks inside a series, from the footnotes of the cited tables (shown with the series).
LABOUR_BREAK = ("From 2021 NSO computes labour figures under ICLS19: people working only to produce goods for their own "
                "use in agriculture, forestry and fishery no longer count as employed (ICLS13 before 2021; Statistical "
                "Yearbook 2025, p.151 footnote). Years before 2021 and 2021 onward are not strictly comparable.")
BREAKS = {k: LABOUR_BREAK for k in ("labour_force", "employed_workers", "unemployment_rate", "underemployment_rate",
                                     "informal_employment_rate", "trained_labour_share", "labour_productivity")}
BREAKS["hdi"] = ("HDI from 2020 uses the World Bank's 2017 PPPs (Statistical Yearbook 2025, p.1485 footnote); 2018 and "
                 "2019 come from the 2022 yearbook, the first to print HDI by province.")
BREAKS["poverty_rate_multidimensional"] = (
    "Multidimensional poverty from 2016: 2016-2021 under the 2016-2020 standard (income and deprivation in basic social "
    "services; Statistical Yearbook 2018, p.853 footnote), from 2022 under the 2022-2025 standard (Statistical Yearbook "
    "2025, p.934 footnote), so the 2021-2022 step is a definition change. Before 2016 the yearbooks print income poverty: "
    "those rates (2010-2015) are a separate series, not drawn on this lens.")
BREAKS["poverty_rate_income"] = (
    "Income poverty, not multidimensional: households below the Government's poverty line for 2011-2015 (updated by "
    "CPI; Statistical Yearbook 2018, p.853 footnote), 2010-2015 only. Not comparable with the multidimensional rates "
    "from 2016.")
BREAKS["income_per_capita_monthly"] = ("From the Household Living Standards Survey: by province every two years until "
                                       "2018 (2010, 2012, 2014, 2016, 2018), every year from 2019.")
BREAKS["pci"] = ("Method break in 2025: PCI 2022 and 2024 are VCCI's published composite scores for the 63 former "
                 "provinces (2024: the top 30 only); 2025 covers the 34 new provinces with new sub-indices and weights, and "
                 "its composite is computed by the atlas from the 9 sub-indices and the weights VCCI published (PCI 2025 "
                 "report, Figure A1.1 p.138): VCCI does not publish a PCI 2025 composite score.")
BREAKS["population"] = ("Average population adjusted to the Population and Housing Census of 1 April 2019 "
                        "(Statistical Yearbook 2019 footnote); 2010-2018 are NSO's revised figures in PX-Web V02.03-07, "
                        "which differ from the estimates the 2010-2018 yearbooks printed (e.g. Hà Nội 2018: 7,914.5 "
                        "thousand against 7,520.7).")
BREAKS["urban_population"] = (
    "Urban population is the population of the units the State designates as urban, wards and townships "
    "(Statistical Yearbook 2025, p.69). Communes and wards were rearranged from 1 July 2025 and the yearbook warns "
    "that 2025 is not directly comparable with 2020-2024 (p.12): the 2025 figures follow the new list of wards, so "
    "many former provinces step down or up that year (former An Giang 706.5 → 477.4 thousand, Hải Phòng 970.3 → "
    "1,422.6). A change of classification, not of where people live.")


# --- the yearly source tables ---------------------------------------------------------------------------------------

def read_series():
    """{id: {unit, source, tables, levels: {"63"|"34": {key: {year: value}}}, table_of: {lvl: {year: [i]}},
    status_levels: {lvl: {year: status}}, derived: {lvl: {year}}}}: every year as published (63: ISO code, 34: abbr).
    `derived` marks the years whose rows say DERIVED (a sum of the former provinces made by pipeline/nso)."""
    out = {}
    olds = {u["name"]: u["iso"] for u in old_units()}
    news = {name: abbr for name, (abbr, _) in NEW.items()}
    news.update({fold(n): a for n, a in list(news.items())})
    files = [(f.stem, f, None) for f in sorted((STATS / "series").glob("*.csv"))]
    files += [("pci", STATS / "pci_series.csv", None), ("exports_customs", STATS / "depth" / "exports_customs.csv", None)]
    files += [(k, f, "34") for k, f in EXTRA34.items()]
    for stem, f, level in files:
        if not f.exists():
            continue
        rows = list(csv.DictReader((f).read_text(encoding="utf-8").splitlines()))
        if not rows:
            continue
        s = out.setdefault(stem, {"unit": rows[0].get("unit", ""), "source": rows[0].get("source_url", ""), "tables": [],
                                  "levels": {}, "table_of": {}, "status_levels": {}, "derived": {}})
        for r in rows:
            lvl = level or r["level"]
            name = NAME_FIX.get(r["province_std"], r["province_std"])
            key = olds.get(name) if lvl == "63" else news.get(name) or news.get(fold(name))
            year = str(r["year"])[:4]
            if not key or r["value"] in ("", None) or not year.isdigit():
                continue
            s["levels"].setdefault(lvl, {}).setdefault(key, {})[year] = float(r["value"])
            if r.get("source_url"):
                if r["source_url"] not in s["tables"]:
                    s["tables"].append(r["source_url"])
                ix = s["table_of"].setdefault(lvl, {}).setdefault(year, [])
                if s["tables"].index(r["source_url"]) not in ix:
                    ix.append(s["tables"].index(r["source_url"]))
            st = r.get("status") or ("prel" if "prel" in r["year"] else "est" if "est" in r["year"] else "")
            if st:
                s["status_levels"].setdefault(lvl, {})[year] = st
            if "DERIVED" in (r.get("unit") or ""):
                s["derived"].setdefault(lvl, set()).add(year)
    return out


def population_series(series=None):
    """The 63 former provinces' average population by year, people: NSO PX-Web V02.03-07 as the cities carry it
    (_stats pop_series, 2019-2025), earlier years from data/stats/series/population.csv (thousand persons)."""
    series = series or read_series()
    pop = {iso: dict((r.get("pop_series") or {}).items()) for iso, r in load_interim("_stats")["rows"].items()}
    for iso, ys in series["population"]["levels"]["63"].items():
        for y, v in ys.items():
            if iso in pop and y not in pop[iso]:
                pop[iso][y] = round(v * 1000)
    return {"unit": "people", "levels": {"63": {iso: dict(sorted(v.items())) for iso, v in pop.items()}}, "tables": [],
            "table_of": {}}


def national():
    """{(indicator, year): (value, unit, status)} from data/stats/series_national.csv."""
    return {(r["indicator"], r["year"][:4]): (float(r["value"]), r["unit"], r.get("status") or "")
            for r in csv.DictReader((STATS / "series_national.csv").read_text(encoding="utf-8").splitlines()) if r["value"] not in ("", None)}


def read_p34(name):
    """{abbr: (value, year label, unit)} from data/stats/p34/<name>.csv."""
    news = {n: a for n, (a, _) in NEW.items()}
    return {news[NAME_FIX.get(r["province_std"], r["province_std"])]: (float(r["value"]), r["year"], r["unit"])
            for r in csv.DictReader((STATS / "p34" / f"{name}.csv").read_text(encoding="utf-8").splitlines()) if r["value"] not in ("", None)}


# --- the frame: 63 former provinces → 34 -----------------------------------------------------------------------------

def members():
    """{abbr: [ISO code of each former province]} (Resolution 202/2025/QH15, pipeline/admin.py)."""
    out = defaultdict(list)
    for u in old_units():
        out[NEW[u["new"]][0]].append(u["iso"])
    return dict(out)


def aggregate(vals, mem, rule, weights=None):
    """{abbr: value} combined over each province's former provinces by `rule` ("sum" | "weighted:<w>"; weights:
    {iso: w}); a province gets None when a member has no value or no weight (nothing is guessed)."""
    out = {}
    for abbr, isos in mem.items():
        xs = [vals.get(i) for i in isos]
        if any(x is None for x in xs):
            out[abbr] = None
        elif rule == "sum":
            out[abbr] = sum(xs)
        elif rule.startswith("weighted:"):
            ws = [(weights or {}).get(i) for i in isos]
            out[abbr] = None if any(w is None for w in ws) or not sum(ws) else sum(w * x for w, x in zip(ws, xs)) / sum(ws)
        else:
            raise ValueError(rule)
    return out


def weights():
    """{weight id: ({iso: weight}, year)} for the rules of pipeline/agg.json."""
    st = load_interim("_stats")["rows"]
    yrs = load_interim("_stats")["years"]
    area = {r["province_std"]: float(r["value"]) for r in csv.DictReader((STATS / "2024" / "area_km2.csv").read_text(encoding="utf-8").splitlines())}
    iso_std = {u["iso"]: std(u["name"]) for u in old_units()}
    out = {"population": ({i: r["population"] for i, r in st.items()}, yrs["population"]),
           "population_2019": ({i: (r.get("pop_series") or {}).get("2019") for i, r in st.items()}, "2019"),
           "employed": ({i: r["employed"] for i, r in st.items()}, yrs["employed"]),
           "labour_force": ({i: r["labour_force"] for i, r in st.items()}, yrs["labour_force"]),
           "area": ({i: area.get(s) for i, s in iso_std.items()}, "2023")}
    assert set(out) == set(AGG["weights"]), set(out) ^ set(AGG["weights"])
    return out


def regions(mem):
    """{id: {name, name_vi, members34, members63}}: NSO's six regions of the 34 provinces as the Statistical Yearbook
    2025 lists them (data/stats/p34/regions_2025.csv); a former province is in the region of its 2025 province."""
    news = {n: a for n, (a, _) in NEW.items()}
    out = {}
    for r in csv.DictReader((STATS / "p34" / "regions_2025.csv").read_text(encoding="utf-8").splitlines()):
        rid = REGIONS[r["region_en"]]
        e = out.setdefault(rid, {"name": r["region_en"], "name_vi": r["region_vi"], "members34": [], "members63": []})
        abbr = news[NAME_FIX.get(r["province_std"], r["province_std"])]
        e["members34"].append(abbr)
        e["members63"] += mem[abbr]
    assert sum(len(e["members34"]) for e in out.values()) == 34
    for e in out.values():
        e["members34"].sort(); e["members63"].sort()
    return out


def region_weight(agg, how=None):
    """The weight of a region's mean: None (plain mean) for a count or total (agg sum), the agg rule's own weight, area for
    a per-hex theme, else population (a rate, share, index or per-person figure)."""
    if agg == "sum":
        return None
    if agg and agg.startswith("weighted:"):
        return agg.split(":", 1)[1]
    return "area" if how == "hex_mean" else "population"


def region_means(values, regs, frame, wid=None, W8=None, mem=None):
    """{region id: mean}: plain, or weighted by W8[wid] (former provinces; a 2025 province weighs the sum of its former
    ones). A province with a value and no weight leaves its region None."""
    w63 = W8[wid][0] if wid else None
    wt = (lambda k: w63.get(k)) if frame == "63" else (lambda k: sum(w63[i] for i in mem[k]) if all(w63.get(i) for i in mem.get(k, [None])) else None)
    out = {}
    for rid, r in regs.items():
        ks = [k for k in r[f"members{frame}"] if values.get(k) is not None]
        if not ks:
            out[rid] = None
        elif not wid:
            out[rid] = round(sum(values[k] for k in ks) / len(ks), 6)
        else:
            ws = [wt(k) for k in ks]
            out[rid] = round(sum(values[k] * w for k, w in zip(ks, ws)) / sum(ws), 6) if all(ws) else None
    return out


# --- series ----------------------------------------------------------------------------------------------------------

def series_entries(series, mem, regs, W8, nat):
    out = {}
    for sid, s in series.items():
        rule = AGG["series"].get(sid)
        assert rule, f"pipeline/agg.json has no rule for series {sid}"
        lv = s["levels"]
        years = {l: {y for p in lv[l].values() for y in p} for l in lv}
        y = max(y for ys in years.values() for y in ys)
        agg_info, frame = None, "34"
        if y in years.get("34", ()):
            values = {k: p[y] for k, p in lv["34"].items() if y in p}
            lvl = "34"
            if y in s["derived"].get("34", ()):
                agg_info = {"from": "63", "rule": "sum", "nature": "modelled"}
        elif rule != "none" and (rule == "sum" or W8[rule.split(":", 1)[1]][1][:4] == y):
            v63 = {k: p[y] for k, p in lv["63"].items() if y in p}
            w = W8[rule.split(":", 1)[1]][0] if rule != "sum" else None
            values = {k: round(v, 6) for k, v in aggregate(v63, mem, rule, w).items() if v is not None}
            lvl, agg_info = "63", {"from": "63", "rule": rule, "nature": "modelled"}
        else:
            values = {k: p[y] for k, p in lv["63"].items() if y in p}
            lvl = frame = "63"
        n = nat.get((sid, y))
        status = s["status_levels"].get(lvl, {}).get(y, "")
        out[sid] = {"kind": "series", "unit": s["unit"], "lens": LENS_OF.get(sid), "source": s["source"],
                    "tables": [s["tables"][i] for i in sorted(s["table_of"].get(lvl, {}).get(y, []))],
                    "year": y, "data_year": int(y), "status": status, "frame": frame, "agg": rule,
                    "aggregated": agg_info, "note": BREAKS.get(sid), "values": dict(sorted(values.items())),
                    "nation": n[0] if n and n[1] == s["unit"] else None,
                    "nation_status": n[2] if n and n[1] == s["unit"] else None,
                    "region_weight": region_weight(rule), "regions": region_means(values, regs, frame, region_weight(rule), W8, mem)}
    return out


# --- lenses ----------------------------------------------------------------------------------------------------------

def lens_values63():
    """{lens id: {iso: value in lens units}} for the lenses whose 34-province value is combined from the 63 (no
    published table): the same figures their own builders paint."""
    st = load_interim("_stats")["rows"]
    out = {"growth": {i: (r["pop_series"]["2025"] / r["pop_series"]["2019"] - 1) if (r.get("pop_series") or {}).get("2019") else None
                      for i, r in st.items()}}
    from .ext_society import CROPS, area, read_csv
    A = area()
    iso_std = {u["iso"]: std(u["name"]) for u in old_units()}
    for lid, name_csv, *_ in CROPS:
        v = read_csv(name_csv)
        out[lid] = {i: v[s] * 1000 / A[s] if s in v else None for i, s in iso_std.items()}
    try:
        from .ext_themes import disaster_deaths
        deaths, _ = disaster_deaths()
        out["disaster_deaths"] = {i: deaths.get(s, 0) for i, s in iso_std.items()}
    except FileNotFoundError:  # (no data/raw: the lens keeps its frame)
        pass
    return out


def published34(spec, fx):
    """{abbr: value in lens units} from data/stats/p34 (spec: file, scale, usd, per), its year label, derived?"""
    rows = read_p34(spec["file"])
    per = read_p34(spec["per"]) if spec.get("per") else None
    out, years, derived = {}, set(), False
    for abbr, (v, y, unit) in rows.items():
        v *= spec.get("scale", 1)
        if spec.get("usd"):
            v /= fx(int(y[:4]))
        if per is not None:
            v = v / per[abbr][0] if per.get(abbr) and per[abbr][0] else None
        out[abbr] = v
        years.add(y[:4])
        derived = derived or "DERIVED" in unit
    assert len(years) == 1, (spec, years)
    return out, years.pop(), derived


def round_for(fmt, x):
    if x is None:
        return None
    return round(x, 4) if fmt == "pct" else round(x, 3) if fmt in ("float", "years") else round(x)


def pctl(vals, log):
    v = sorted(x for x in vals if x is not None and (not log or x > 0))
    if not v:
        return [0, 1]
    a, b = v[int(len(v) * 0.02)], v[min(len(v) - 1, int(len(v) * 0.98))]
    return [a, b] if b > a else [v[0], v[-1] or 1]


def data_year(l, storms_last):
    """The calendar year a lens's data ends in: its year label's last year, else pipeline/freshness.json."""
    ys = [int(y) for y in re.findall(r"(?<!\d)(\d{4})(?!\d)", str(l.get("year") or ""))]
    if ys:
        return max(ys)
    y = FRESH["years"].get(l["id"])
    return storms_last if y == "storms" else y


def frame_lenses(L, W, mem, W8, fx, storms_last):
    """Repaint the lenses painted by the 63 former provinces on the 34 (pipeline/agg.json); data_year and timeless."""
    abbr_of_owner = list(W.states)
    v63 = None
    report = {}
    for l in L["lenses"]:
        cfg = AGG["lenses"].get(l["id"])
        if cfg and l.get("level") != "34":
            vals, how, derived = None, None, False
            if cfg.get("published"):
                vals, y, derived = published34(cfg["published"], fx)
                if y != str(l.get("year", ""))[:4]:
                    print(f"    {l['id']}: the 34-province table is {y}, the lens {l.get('year')}: not used")
                    vals = None
                how = "published" if vals is not None else None
            if vals is None and cfg["agg"] != "none":
                v63 = v63 if v63 is not None else lens_values63()
                if l["id"] in v63:
                    rule = cfg["agg"]
                    w = W8[rule.split(":", 1)[1]][0] if rule != "sum" else None
                    vals, how = aggregate(v63[l["id"]], mem, rule, w), "aggregated"
            if vals is not None:
                vals = {a: round_for(l["format"], v) for a, v in vals.items()}
                l["values"] = [vals.get(abbr_of_owner[W.owner[i]]) if W.owner[i] >= 0 else None for i in range(len(W.owner))]
                l["domain"] = pctl(l["values"], l.get("scale") == "log")
                l["level"] = "34"
                if l.get("note"):
                    l["note"] = l["note"].replace(HEXES_NOTE, "").strip() or None
                    if not l["note"]:
                        del l["note"]
                l["description"] = (l["description"].replace("by the 63 former provinces", "by the 34 provinces")
                                    .replace("by former province", "by province"))
                if l.get("note"):
                    l["note"] = l["note"].replace("within a former province", "within a province")
                if how == "aggregated" or derived:
                    rule = cfg["agg"] if how == "aggregated" else "sum"
                    l["aggregated"] = {"from": "63", "rule": rule, "nature": "modelled"}
                    l["nature"] = "modelled"
                    l["nature_note"] = "Aggregated from the 63 former provinces"
            else:
                l["level"] = "63"
                how = "none"
            l["agg"] = cfg["agg"]
            report[l["id"]] = how
        dy = data_year(l, storms_last)
        if dy is not None:
            l["data_year"] = dy
        if l["id"] in FRESH["timeless"]:
            l["timeless"] = FRESH["timeless"][l["id"]]
    unknown = set(AGG["lenses"]) - {l["id"] for l in L["lenses"]}
    if unknown:
        print(f"    agg.json lenses not in lenses.json: {sorted(unknown)}")
    L["freshness"] = {"max_age_years": FRESH["max_age_years"], "rule": FRESH["rule"]}
    return report


def lens_entries(L, W, regs, series_lenses, W8, mem):
    """{lens id: indicator} for the province themes that have no series (see RULES["lenses"])."""
    out = {}
    abbr_of_owner = list(W.states)
    iso_of_county = list(W.counties)
    for l in L["lenses"]:
        if l["id"] in series_lenses or l["id"].startswith("crop_") or l.get("format") == "category":
            continue
        level = str(l.get("level") or "")
        if level == "34":
            vals = {}
            for i, o in enumerate(W.owner):
                if o >= 0 and l["values"][i] is not None:
                    vals.setdefault(abbr_of_owner[o], l["values"][i])
            how, frame = None, "34"
        elif level == "63":  # each former province's own figure: the most common value of its hexes
            by = defaultdict(Counter)
            for i, k in enumerate(W.county):
                if k is not None and k >= 0 and W.owner[i] >= 0 and l["values"][i] is not None:
                    by[iso_of_county[k]][l["values"][i]] += 1
            vals = {k: c.most_common(1)[0][0] for k, c in by.items()}
            how, frame = None, "63"
        else:  # per hex: each province's mean of its hexes
            acc = defaultdict(list)
            for i, o in enumerate(W.owner):
                if o >= 0 and l["values"][i] is not None:
                    acc[abbr_of_owner[o]].append(l["values"][i])
            vals = {a: round(sum(x) / len(x), 6) for a, x in acc.items()}
            how, frame = "hex_mean", "34"
        out[l["id"]] = {"kind": "lens", "unit": l["unit"], "lens": l["id"], "source": l.get("source"), "tables": [],
                        "year": str(l.get("year") or ""), "data_year": l.get("data_year"), "status": "",
                        "frame": frame, "agg": l.get("agg"), "aggregated": l.get("aggregated"), "how": how,
                        "values": dict(sorted(vals.items())), "nation": None, "nation_status": None,
                        "region_weight": region_weight(l.get("agg"), how),
                        "regions": region_means(vals, regs, frame, region_weight(l.get("agg"), how), W8, mem)}
        if l.get("timeless"):
            out[l["id"]]["timeless"] = l["timeless"]
    return out


def build():
    W = World()
    mem = members()
    W8 = weights()
    regs = regions(mem)
    rates = {int(r["date"]): r["value"] for r in json.loads((STATS / "wb_fx.json").read_text())[1] if r["value"]}
    fx = lambda y: rates[max(k for k in rates if k <= y)]  # that year's World Bank rate, else the latest earlier one
    storms = load_interim("_storms")["storms"]
    storms_last = max(s["season"] for s in storms.values())

    L = load_web("lenses.json")
    regroup(L)
    report = frame_lenses(L, W, mem, W8, fx, storms_last)
    write_web("lenses.json", L)

    series = series_entries(read_series(), mem, regs, W8, national())
    lenses = lens_entries(L, W, regs, {s["lens"] for s in series.values() if s["lens"]}, W8, mem)
    assert not set(series) & set(lenses), set(series) & set(lenses)
    write_web("indicators.json", {
        "version": 1, "sources": ["nso_yearbook", "pci", "customs_province_trade"], "frame": "34", "rules": RULES,
        "regions": regs, "indicators": {**series, **lenses}, "coverage": osm_coverage(),
    })
    agg = Counter(v["frame"] if not v["aggregated"] else "aggregated" for v in series.values())
    print(f"    {len(series)} series ({dict(agg)}), {len(lenses)} lens themes; lenses framed: "
          f"{ {k: v for k, v in sorted(report.items())} }")
