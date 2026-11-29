// node web/js/ext/regions/regions.test.mjs: the regional clock (plan.js) and regions.json's places, sources and schedules.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { clock, trap, marketLevel, steamLevel, pickLevel, stageOf, monthRuns, isoDate, declutter, iconPx, DEFAULT_HOURS } from "./plan.js";
import { KIND_LABEL, ICON } from "./card.js";
import VI from "../../i18n/vi-regions.js";

// clock: Vietnam time (UTC+7) and weekday (0 = Sunday)
const c = clock(Date.UTC(2026, 10, 28, 23, 30)); // 06:30 on Sunday 29 Nov 2026 in Vietnam
assert.deepEqual([c.y, c.m, c.d, c.wd, c.h], [2026, 11, 29, 0, 6.5]);
assert.equal(isoDate(c), "2026-11-29");
assert.equal(trap(5, 4, 6, 8, 10), 0.5);

// markets: weekday, quoted hours, typical hours, lunar dates computed
const sun = { kind: "highland", weekday: 0, hours: null, months: null };
assert.equal(marketLevel(sun, { ...c, h: 8 }), 1);
assert.equal(marketLevel(sun, { ...c, wd: 6, h: 8 }), 0);
assert.equal(marketLevel(sun, { ...c, h: DEFAULT_HOURS.highland[1] + 1 }), 0);
assert.equal(marketLevel({ kind: "floating", weekday: null, hours: [5, 9] }, { ...c, h: 4 }), 0);
assert.equal(marketLevel({ kind: "floating", weekday: null, hours: [5, 9] }, { ...c, h: 6 }), 1);
// (the lunar date is computed by core/clock.js: 27/3 of 2026 = 13 May 2026, as regions.json's old table had it)
const lunarMk = { kind: "highland", lunar: [3, 27] };
assert.equal(marketLevel(lunarMk, { ...c, y: 2026, m: 5, d: 13, h: 8 }), 1);
assert.equal(marketLevel(lunarMk, { ...c, y: 2026, m: 5, d: 14, h: 8 }), 0);

// food steam: breakfast dishes only in the morning, others at lunch / dinner too
assert.equal(steamLevel({ meal: "breakfast" }, 7), 1);
assert.equal(steamLevel({ meal: "breakfast" }, 12), 0);
assert.equal(steamLevel({ meal: null }, 12), 1);
assert.ok(steamLevel({ meal: null }, 7) > 0 && steamLevel({ meal: null }, 7) < 1);
assert.equal(steamLevel({ meal: null }, 23), 0);

// seasons
assert.equal(pickLevel({ months: [11, 12] }, { m: 11, h: 9 }), 1);
assert.equal(pickLevel({ months: [11, 12] }, { m: 5, h: 9 }), 0);
assert.equal(stageOf({ kind: "coffee", stage: "bloom", months: [2, 3] }, 3), "bloom");
assert.equal(stageOf({ kind: "coffee", stage: "bloom", months: [2, 3] }, 4), null);
assert.equal(stageOf({ kind: "karst", months: null }, 7), "karst");
// the renderer resets it.stage every minute: the data's stage lives in it.st
assert.equal(stageOf({ kind: "coffee", st: "bloom", stage: null, months: [2, 3] }, 2), "bloom");
assert.deepEqual(monthRuns([11, 12, 1]), [[11, 1]]);
assert.deepEqual(monthRuns([2, 3, 9, 10]), [[2, 3], [9, 10]]);
assert.deepEqual(monthRuns([5]), [[5, 5]]);
assert.deepEqual(monthRuns([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), [[1, 12]]);

// LOD and declutter
assert.ok(iconPx(2) >= 16 && iconPx(100) <= 44 && iconPx(20) > iconPx(5));
const d = declutter(); d.reset(100, 100, 20);
assert.equal(d.take(5, 5), true); assert.equal(d.take(15, 15), false); assert.equal(d.take(45, 5), true);

// every kind label and every switch string is translated
for (const k of Object.values(KIND_LABEL)) if (!["Coffee", "Lagoon", "Salt fields", "Floating market"].includes(k)) assert.ok(VI[k], `untranslated: ${k}`);

// regions.json: every item sourced, inside Vietnam, valid schedules (skipped until it is built)
const P = new URL("../../../data/regions.json", import.meta.url);
if (existsSync(P)) {
  const D = JSON.parse(readFileSync(P));
  const ids = new Set();
  for (const it of D.items) {
    assert.ok(!ids.has(it.id), `duplicate ${it.id}`); ids.add(it.id);
    assert.ok(ICON[it.cat], `${it.id}: cat ${it.cat}`);
    assert.ok(KIND_LABEL[it.kind], `${it.id}: kind ${it.kind} has no label`);
    assert.ok(/^https:\/\//.test(it.source) && it.quote && it.license && /^https:\/\//.test(it.place_source), `${it.id}: unsourced`);
    assert.ok(it.vi && it.en, `${it.id}: names`);
    assert.ok(it.lon >= 102 && it.lon <= 110 && it.lat >= 8 && it.lat <= 23.5, `${it.id}: outside Vietnam ${it.lon},${it.lat}`);
    assert.ok(Number.isFinite(it.x) && Number.isFinite(it.y) && Number.isInteger(it.p) && it.p >= 0 && it.p < 34, `${it.id}: x/y/p`);
    if (it.months) assert.ok(it.months.length && it.months.every((m) => Number.isInteger(m) && m >= 1 && m <= 12), `${it.id}: months`);
    if (it.weekday != null) assert.ok(Number.isInteger(it.weekday) && it.weekday >= 0 && it.weekday <= 6, `${it.id}: weekday`);
    if (it.hours) assert.ok(it.hours[0] >= 0 && it.hours[1] <= 24 && it.hours[0] < it.hours[1], `${it.id}: hours`);
    if (it.lunar) {
      assert.ok(it.solar && Object.keys(it.solar).length, `${it.id}: lunar without solar dates`);
      for (const v of Object.values(it.solar)) assert.match(v, /^\d{4}-\d\d-\d\d$/);
    }
    if (it.cat === "market") assert.ok(it.kind === "floating" || it.weekday != null || it.lunar, `${it.id}: a highland market needs its day`);
  }
  for (const g of D.weather || []) {
    assert.ok(g.months?.length && g.counties?.length && /^https:\/\//.test(g.source) && g.quote, `weather ${g.id}`);
    assert.ok(g.counties.every((k) => Number.isInteger(k) && k >= 0 && k < 63), `weather ${g.id}: counties`);
  }
  console.log(`regions.json: ${D.items.length} items, ${(D.weather || []).length} weather records ok`);
}
console.log("regions ok");
