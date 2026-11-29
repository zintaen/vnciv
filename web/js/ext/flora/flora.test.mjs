// node web/js/ext/flora/flora.test.mjs: the flora plan rules (plan.js) and flora.json's invariants.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { monthFrac, cellIndex, ndviAt, greenColor, greenPhase, bloomLevel, activeSights, mainCrop, scatterCount, HEX_HA,
  mangroveTrend, visible, SPRITES_2D, GREEN_RAMP } from "./plan.js";

// --- plan.js ---------------------------------------------------------------------------------------------------------
assert.equal(monthFrac(Date.UTC(2025, 11, 31, 17, 0)), 0); // 00:00 on 1 January in Vietnam
assert.ok(Math.abs(monthFrac(Date.UTC(2026, 5, 16, 5, 0)) - (5 + 15.5 / 30)) < 1e-9);
assert.equal(cellIndex({ cells: [2, 5, 9] }, 9), 2);
assert.equal(cellIndex({ cells: [2, 5, 9] }, 4), -1);
const row = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120];
assert.equal(ndviAt(row, 0.5), 10);          // mid-January = January's mean
assert.equal(ndviAt(row, 1.0), 15);          // halfway to February
assert.equal(ndviAt(row, 0), 65);            // 1 January: between December and January
assert.equal(ndviAt([null, 40, ...Array(10).fill(null)], 7), 40); // a lone month fills the year
assert.equal(ndviAt(Array(12).fill(null), 3), null);
assert.equal(greenColor(0), GREEN_RAMP[0]);
assert.equal(greenColor(99), GREEN_RAMP.at(-1));
assert.match(greenColor(47), /^#[0-9a-f]{6}$/);
assert.equal(greenPhase(row, 11.5), 1);
assert.equal(greenPhase(row, 0.5), 0);
assert.equal(bloomLevel([4], 3.5), 1);       // mid-April
assert.equal(bloomLevel([4], 2.75), 0.5);    // a quarter month before April: half faded in
assert.equal(bloomLevel([4], 2.4), 0);
assert.equal(bloomLevel([11, 12, 1], 0.2), 1);  // over the new year
assert.equal(bloomLevel([1], 11.75), 0.5);
assert.equal(bloomLevel([], 4), 0);
assert.deepEqual(activeSights([{ months: [5] }, { months: [6] }], 5.6).map((o) => [o.s.months[0], o.level]), [[6, 1]]);
assert.deepEqual(mainCrop(["rice", "tea"], [10, 30]), { crop: "tea", ha: 30, share: 0.75 });
assert.equal(mainCrop(["rice"], [0]), null);
assert.equal(scatterCount(0.5), 0);
assert.equal(scatterCount(HEX_HA), 12);
assert.ok(scatterCount(50) >= 1 && scatterCount(50) < scatterCount(2000));
assert.equal(mangroveTrend(100, 50), -0.5);
assert.equal(mangroveTrend(0, 0), 0);
assert.ok(visible("greenTint", 1) && !visible("trees", 10) && visible("trees", 30));

// --- flora.json --------------------------------------------------------------------------------------------------------
const F = JSON.parse(readFileSync(new URL("../../../data/flora.json", import.meta.url)));
for (const k of ["forest", "mangroves", "ndvi", "crops", "sights", "trees", "plants"]) {
  assert.ok(F.rules[k]?.length > 40, `rule ${k}`);
  assert.ok(F.sources[k]?.length, `sources ${k}`);
}
assert.equal(F.provinces.length, 34);
const sorted = (a) => a.every((v, i) => !i || a[i - 1] < v);
for (const b of [F.ndvi, F.crops, F.mangroves, F.trees]) assert.ok(sorted(b.cells));
assert.equal(F.ndvi.m.length, F.ndvi.cells.length);
for (const r of F.ndvi.m) { assert.equal(r.length, 12); for (const v of r) assert.ok(v == null || (v >= 0 && v <= 100)); }
assert.equal(F.crops.ha.length, F.crops.cells.length);
for (const r of F.crops.ha) assert.equal(r.length, F.crops.names.length);
for (const s of F.sights) {
  assert.ok(s.months.length && s.months.every((m) => m >= 1 && m <= 12), s.id);
  assert.ok(s.quote && s.source.startsWith("https://vi.wikipedia.org/"), s.id);
  assert.ok(s.sprite in SPRITES_2D, s.id);
}
for (const t of F.trees.landmarks) assert.ok(t.osm && Number.isFinite(t.x) && Number.isFinite(t.y));
console.log("flora ok:", F.ndvi.cells.length, "hexes,", F.sights.length, "sights");
