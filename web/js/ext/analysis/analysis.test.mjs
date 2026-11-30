// node web/js/ext/analysis/analysis.test.mjs: builds the analysis tables from web/data and prints them as JSON for
// tests/test_analysis.py, which checks every CSV value against indicators.json and r against Python's own Pearson.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as C from "./core.js";
import { stale } from "../../app/provenance.js";

const load = (n) => JSON.parse(readFileSync(new URL(`../../../data/${n}.json`, import.meta.url)));
const I = load("indicators"), raw = load("world"), sources = load("sources");
const LI = load("lenses_index");
const at = Date.parse("2026-11-30T00:00:00Z");
const lenses = LI.lenses.filter((l) => !stale(l, LI.freshness, at)); // as main.js offers them
const geo = C.makeGeo(raw);
const themes = C.buildThemes({ I, lenses, keep: (e) => !stale(e, LI.freshness, at) });

// every fresh series is a theme; a stale one (income poverty 2015) and a hidden lens's theme (ethnic minorities 2019) are not
const series = Object.entries(I.indicators).filter(([, e]) => e.kind === "series");
assert.equal([...themes.values()].filter((t) => t.kind === "series").length, series.filter(([, e]) => !stale(e, LI.freshness, at)).length);
assert.equal(themes.has("poverty_rate_income"), false);
assert.equal(themes.has("ethnic_minority"), false);
assert.equal(themes.has("ethnic_largest"), false);
assert.ok(themes.has("density") && themes.get("density").group === "hex");
// each former province maps to one 2025 province
assert.equal(Object.keys(geo.parent).length, raw.counties.length);
assert.equal(Object.values(geo.members).flat().length, raw.counties.length);
// a hand-checked r: perfect lines and a known small sample (r = 0.8 exactly for these)
assert.equal(C.pearson([1, 2, 3], [2, 4, 6]), 1);
assert.equal(C.pearson([1, 2, 3], [3, 2, 1]), -1);
assert.ok(Math.abs(C.pearson([1, 2, 3, 4, 5], [2, 1, 4, 3, 5]) - 0.8) < 1e-12);
assert.equal(C.pearson([1, 1, 1], [1, 2, 3]), null);
// totals (agg sum) mark the provinces' mean, rates Vietnam's NSO figure
assert.equal(themes.get("paddy_production").total, true);
assert.equal(themes.get("life_expectancy").total, false);
assert.equal(C.ranking(themes.get("life_expectancy"), geo).mark.kind, "national");
assert.equal(C.ranking(themes.get("paddy_production"), geo).mark.kind, "mean");
// one frame: the 34 provinces, except what cannot be combined (literacy, published for the 63 former provinces)
assert.equal(themes.get("population").frame, "34");
assert.equal(Object.keys(themes.get("population").values).length, 34);
assert.equal(themes.get("literacy_rate_15plus").frame, "63");
assert.match(C.frameNote(themes.get("literacy_rate_15plus")), /63/);
assert.ok(themes.get("paddy_production").aggregated, "a DERIVED sum is marked aggregated");
// the "Table" line names the table of the year shown (exports: the 2025 December issue)
assert.match(C.rankTable(themes.get("exports_customs"), geo, sources).meta.table, /2025-t12-4/);

// the profile: one row per theme; a 63-frame theme lists the province's former provinces; ranks are 1..n
const prof = C.profile(themes, geo, I.regions, "AGI");
assert.equal(prof.length, themes.size);
const lit = prof.find((r) => r.th.id === "literacy_rate_15plus");
assert.deepEqual(lit.parts.map((p) => p.code).sort(), [...geo.members.AGI].sort());
const pop = prof.find((r) => r.th.id === "population");
assert.equal(pop.v, I.indicators.population.values.AGI);
assert.ok(pop.rank >= 1 && pop.rank <= 34 && pop.n === 34);
assert.equal(pop.region.id, "mekong");
const mk = I.regions.mekong.members34.map((a) => I.indicators.population.values[a]);
assert.ok(Math.abs(pop.region.v - mk.reduce((a, b) => a + b, 0) / mk.length) < 1e-3, "region = unweighted mean of its provinces");
// an old link's former province opens the province it joined
assert.equal(geo.parent["44"], "AGI");

const out = { csv: [], scatter: [], profile: null };
for (const id of ["life_expectancy", "paddy_production", "fdi_registered_capital", "population", "pci", "literacy_rate_15plus"]) {
  out.csv.push({ kind: "rank", id, text: C.toCsv(C.rankTable(themes.get(id), geo, sources)) });
}
for (const [x, y] of [["grdp_per_capita", "trained_labour_share"], ["income_per_capita_monthly", "poverty_rate_multidimensional"], ["internet_users", "life_expectancy"]]) {
  const sc = C.scatter(themes.get(x), themes.get(y), geo);
  out.scatter.push({ x, y, lvl: sc.lvl, r: sc.r, n: sc.n, csv: C.toCsv(C.scatterTable(themes.get(x), themes.get(y), geo, sc, sources)) });
}
// two themes on different frames do not pair
assert.equal(C.scatter(themes.get("literacy_rate_15plus"), themes.get("population"), geo).n, 0);
out.profile = { code: "HN", text: C.toCsv(C.profileTable(C.profile(themes, geo, I.regions, "HN"), { code: "HN", name: geo.name34.HN }, sources)) };
process.stdout.write(JSON.stringify(out));
