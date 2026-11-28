// node web/js/ext/analysis/analysis.test.mjs: builds the analysis tables from web/data and prints them as JSON for
// tests/test_analysis.py, which checks every CSV value against timeline.json and r against Python's own Pearson.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as C from "./core.js";

const load = (n) => JSON.parse(readFileSync(new URL(`../../../data/${n}.json`, import.meta.url)));
const T = load("timeline"), N = load("nation"), raw = load("world"), cities = load("cities"), sources = load("sources");
const lenses = load("lenses_index").lenses;
const geo = C.makeGeo(raw);
const themes = C.buildThemes({ T, N, lenses });

// every series is a theme; each former province maps to one 2025 province
assert.equal([...themes.values()].filter((t) => t.kind === "series").length, Object.keys(T.series).length);
assert.equal(Object.keys(geo.parent).length, raw.counties.length);
assert.equal(Object.values(geo.members).flat().length, raw.counties.length);
// a hand-checked r: perfect lines and a known small sample (r = 0.8 exactly for these)
assert.equal(C.pearson([1, 2, 3], [2, 4, 6]), 1);
assert.equal(C.pearson([1, 2, 3], [3, 2, 1]), -1);
assert.ok(Math.abs(C.pearson([1, 2, 3, 4, 5], [2, 1, 4, 3, 5]) - 0.8) < 1e-12);
assert.equal(C.pearson([1, 1, 1], [1, 2, 3]), null);
// totals are recognised (paddy), rates are not (life expectancy)
assert.equal(themes.get("paddy_production").total, true);
assert.equal(themes.get("life_expectancy").total, false);

// the "Table" line names the table of the year shown, not the series' first row's (exports: 2024 and 2025 PDFs)
assert.match(C.rankTable(themes.get("exports_customs"), geo, "2024", "63", sources).meta.table, /2024-t12-4/);
assert.match(C.rankTable(themes.get("urban_population"), geo, "2025", "63", sources).meta.table, /NG-TOAN-QUOC-2025/);

const out = { csv: [], scatter: [] };
for (const [id, year, lvl] of [["life_expectancy", "2023", "63"], ["life_expectancy", "2025", "34"], ["paddy_production", "2012", "63"],
  ["fdi_registered_capital", "2024", "34"], ["population", "2015", "63"], ["pci", "2025", "34"]]) {
  const th = themes.get(id);
  out.csv.push({ kind: "rank", id, year, lvl, text: C.toCsv(C.rankTable(th, geo, year, lvl, sources)) });
}
for (const [id, lvl] of [["unemployment_rate", "63"], ["income_per_capita_monthly", "63"], ["grdp_per_capita", "34"]]) {
  out.csv.push({ kind: "series", id, lvl, text: C.toCsv(C.seriesTable(themes.get(id), geo, lvl, sources)) });
}
for (const [x, y, year] of [["grdp_per_capita", "trained_labour_share", "2024"], ["income_per_capita_monthly", "poverty_rate_multidimensional", "2022"],
  ["internet_users", "life_expectancy", "2025"]]) {
  const sc = C.scatter(themes.get(x), themes.get(y), geo, year);
  const tab = C.scatterTable(themes.get(x), themes.get(y), geo, sc, sources);
  out.scatter.push({ x, y, year, lvl: sc.lvl, r: sc.r, n: sc.n, csv: C.toCsv(tab) });
}
// a lens-only theme (34 provinces) from its per-hex values, and one of the 63 from cities.json
const fdi = C.fillLens(themes.get("fdi"), { values: JSON.parse(readFileSync(new URL("../../../data/lens/fdi.json", import.meta.url))), raw, cities });
assert.equal(Object.keys(fdi.levels["34"]).length, 34);
const urban = C.fillLens(themes.get("urban"), { values: null, raw, cities });
assert.equal(Object.keys(urban.levels["63"]).length, 63);
// a per-hex lens: each of the 34 provinces gets the mean of its hexes; a category lens is not a theme
const elev = themes.get("elevation"), ev = JSON.parse(readFileSync(new URL("../../../data/lens/elevation.json", import.meta.url)));
C.fillLens(elev, { values: ev, raw, cities });
assert.equal(Object.keys(elev.levels["34"]).length, 34);
const k0 = raw.states[0].abbr, hx = ev.filter((v, i) => raw.owner[i] === 0 && Number.isFinite(v));
assert.ok(Math.abs(elev.levels["34"][k0][elev.year] - hx.reduce((a, b) => a + b, 0) / hx.length) < 1e-9);
assert.equal(themes.has("ethnic_largest"), false);
process.stdout.write(JSON.stringify(out));
