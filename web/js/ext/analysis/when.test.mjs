// node web/js/ext/analysis/when.test.mjs: the "Mùa nào đi đâu" items from the real data files.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { monthItems, regionOf } from "./when.js";
import { lunarDateIn } from "../../core/clock.js";

const D = new URL("../../../data/", import.meta.url);
const j = (f) => JSON.parse(readFileSync(new URL(f, D), "utf8"));
const docs = { regions: j("regions.json"), seasons: j("seasons.json"), flora: j("flora.json"), livelihood: j("livelihood.json"), wildlife: j("wildlife.json"), culture: j("game/culture.json") };
const Y = 2026, items = monthItems(docs, Y);
assert.ok(items.length > 50, `items: ${items.length}`);
for (const it of items) {
  assert.match(it.cite.url, /^https?:\/\//, it.id);
  assert.ok(it.months.length && it.months.every((m) => Number.isInteger(m) && m >= 1 && m <= 12), it.id);
}
assert.equal(new Set(items.map((i) => i.id)).size, items.length);
// a festival's month is the solar month of its lunar date in that year
const f = docs.culture.festivals.find((x) => x.cal === "lunar" && x.month && x.day);
const it = items.find((x) => x.id === `f:${f.id}`);
assert.equal(it.months[0], +lunarDateIn(Y, f.month, f.day).slice(5, 7));
assert.equal(it.date, f.solar?.[Y] ?? it.date); // agrees with the file's own table where it has one
// no generalised (region-only) species placed at a site
const gen = new Set(docs.wildlife.species.filter((s) => s.generalise === "region").map((s) => s.id));
assert.ok(!items.some((x) => x.interest === "wildlife" && gen.has(x.id.slice(2).split("@")[0])));
assert.equal(regionOf(105.85, 21.03), "bac"); assert.equal(regionOf(108.0, 12.67), "tn"); assert.equal(regionOf(106.7, 10.8), "nam"); assert.equal(regionOf(108.2, 16.05), "trung");
const by = {}; for (const x of items) by[x.interest] = (by[x.interest] || 0) + 1;
console.log("ok:", items.length, "items", JSON.stringify(by));
