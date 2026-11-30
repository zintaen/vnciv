// node web/js/ext/livelihood/livelihood.test.mjs: the livelihood plan's clock, market, fishing and craft rules (plan.js)
// and the invariants of livelihood.json + livelihood_fishing.json (sources and licence on every part, days from quotes,
// cells inside the map, conflicts structured, the CC BY-NC fishing grid kept out of livelihood.json).
import assert from "node:assert/strict";
import { MODELS } from "../twofive/models.js";
import { readFileSync } from "node:fs";
import { clock, marketState, marketCrowd, monthWeight, heatClass, HEAT_RAMP, isNight, boatsIn, craftState, neededAssets,
  MARKET_HOURS, MID_RPX, NEAR_RPX } from "./plan.js";
import { isConflict } from "../../app/provenance.js";

const J = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));

// --- plan.js ---------------------------------------------------------------------------------------------------------
const sun8 = clock(Date.UTC(2026, 10, 29, 1)); // Sunday 29 Nov 2026, 08:00 in Vietnam
assert.deepEqual(sun8, { m: 11, dow: 7, h: 8, date: "2026-11-29" });
assert.equal(clock(Date.UTC(2026, 10, 29, 17, 30)).dow, 1); // 00:30 Monday in Vietnam
const bacHa = { kind: "weekly", days: [7], hours: [7, 14] };
assert.equal(marketState(bacHa, sun8), "open");
assert.equal(marketState(bacHa, { ...sun8, h: 15 }), "day");
assert.equal(marketState(bacHa, { dow: 6, h: 16, date: "2026-11-28" }), "eve");
assert.equal(marketState(bacHa, { dow: 6, h: 10, date: "2026-11-28" }), null);
assert.equal(marketState({ kind: "weekly", days: [2] }, { dow: 2, h: MARKET_HOURS[0], date: "x" }), "open"); // default hours
assert.equal(marketState({ kind: "weekly", days: [3], osm_days: [2] }, { dow: 2, h: 9, date: "x" }), "open"); // conflict: both
assert.equal(marketState({ kind: "weekly", days: [1] }, { dow: 7, h: 20, date: "x" }), "eve"); // Sunday eve of Monday
const kv = { kind: "annual", solar: { 2026: "2026-05-13" } };
assert.equal(marketState(kv, { dow: 3, h: 9, date: "2026-05-13" }), "open");
assert.equal(marketState(kv, { dow: 2, h: 19, date: "2026-05-12" }), "eve");
assert.equal(marketState(kv, { dow: 2, h: 9, date: "2026-05-14" }), null);
assert.equal(marketState({ kind: "weekly_night", days: [6], hours: [18, 24] }, { dow: 5, h: 20, date: "x" }), null);
assert.deepEqual([marketCrowd("open", 1), marketCrowd("open", MID_RPX), marketCrowd("open", NEAR_RPX), marketCrowd("eve", NEAR_RPX), marketCrowd(null, 99)], [0, 4, 12, 3, 0]);
assert.equal(monthWeight([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 13], 12), 6.5);
assert.deepEqual([heatClass(3, 1e5), heatClass(5e4, 1e5), heatClass(1e5, 1e5)], [0, 4, 4]);
assert.ok(heatClass(50, 1e5) < heatClass(5000, 1e5));
assert.equal(HEAT_RAMP.length, 5);
assert.ok(isNight(23) && isNight(4) && !isNight(12));
assert.deepEqual([boatsIn([800], 1, 1), boatsIn([800], 1, MID_RPX), boatsIn([1e6], 1, NEAR_RPX)], [0, 2, 8]);
const kiln = { fx: "smoke", out: true }, loom = { fx: "none", out: false }, rack = { fx: "drying", out: true };
assert.equal(craftState(loom, { dow: 2, h: 9 }), "work");
assert.equal(craftState(loom, { dow: 2, h: 12 }), "rest");
assert.equal(craftState(loom, { dow: 7, h: 14 }), "rest");
assert.equal(craftState(kiln, { dow: 2, h: 9 }, true), "rest");
assert.equal(craftState(kiln, { dow: 2, h: 18 }), "glow");
assert.equal(craftState(rack, { dow: 2, h: 12 }), "dry");
assert.equal(craftState(rack, { dow: 2, h: 12 }, true), "rest");

// --- livelihood.json -------------------------------------------------------------------------------------------------
const D = J("../../../data/livelihood.json"), W = J("../../../data/world.json"), F = J("../../../data/livelihood_fishing.json");
for (const k of ["markets", "crafts", "reuse"]) assert.ok(D.rules[k], k);
assert.ok(!D.fishing && !D.rules.fishing && !JSON.stringify(D).includes("gfw_fishing_effort")); // NC data lives apart
assert.deepEqual(F.sources, ["gfw_fishing_effort"]);
assert.ok(F.rules.fishing && F.license_label.includes("non-commercial"));
assert.equal(F.license, "CC BY-NC 4.0");
assert.ok(F.non_commercial && F.attribution.includes("Global Fishing Watch") && F.caveats.length >= 3);
assert.equal(F.months.length, 12);
assert.ok(Math.abs(F.months.reduce((s, v) => s + v, 0) - F.total_hours) <= 12);
assert.ok(Math.abs(Object.values(F.gear_share).reduce((s, v) => s + v, 0) - 1) < 1e-3);
assert.ok(F.cells.length > 1000);
for (const [x, y, h] of F.cells) assert.ok(x >= 0 && x <= W.width && y >= 0 && y <= W.height && h >= 5);
for (const [, , ms] of F.coarse) assert.equal(ms.length, 12);
assert.ok(!JSON.stringify(F).match(/mmsi|"flag"/i)); // aggregated grid only
const DOW = { "thứ hai": 1, "thứ 2": 1, "thứ ba": 2, "thứ 3": 2, "thứ tư": 3, "thứ 4": 3, "thứ năm": 4, "thứ 5": 4, "thứ sáu": 5, "thứ 6": 5, "thứ bảy": 6, "thứ 7": 6, "chủ nhật": 7 };
const ids = new Set();
for (const mk of D.markets) {
  assert.ok(!ids.has(mk.id), mk.id); ids.add(mk.id);
  assert.ok(mk.src.length && mk.vi, mk.id);
  if (mk.kind === "annual") { assert.ok(mk.lunar && Object.keys(mk.solar).length >= 3, mk.id); continue; }
  assert.ok(mk.days.length >= 1 && mk.days.length <= 3 && mk.days.every((d) => d >= 1 && d <= 7), mk.id);
  if (mk.quote) { // days are the weekdays the quote names
    const q = mk.quote.toLowerCase(), named = [...new Set(Object.entries(DOW).filter(([w]) => new RegExp(`(?<!\\p{L})${w}(?!\\p{L})`, "u").test(q)).map(([, d]) => d))].sort();
    assert.deepEqual(mk.days, named, mk.id);
  } else assert.ok(mk.src.includes("osm_poi") && mk.osm, mk.id);
  if (mk.at) assert.ok(mk.at.x > 0 && mk.at.y > 0, mk.id);
  if (mk.conflict) { // structured: Wikipedia's days (quoted) vs OpenStreetMap's (its opening_hours)
    assert.ok(isConflict(mk.conflict), mk.id);
    assert.deepEqual(mk.conflict.map((c) => c.source), ["wikipedia_livelihood", "osm_poi"], mk.id);
    assert.deepEqual([mk.conflict[0].value, mk.conflict[1].value], [mk.days, mk.osm_days], mk.id);
    assert.equal(mk.conflict[0].quote, mk.quote, mk.id);
  }
}
assert.ok(D.markets.some((m) => m.conflict)); // Sín Chéng: Wikipedia Wednesday, OpenStreetMap Tuesday
assert.ok(D.markets.filter((m) => m.quote).length >= 5);
const placed = D.crafts.placed;
assert.ok(D.crafts.total > 1000 && placed.length > 20);
for (const [, kind, x, y] of placed) assert.ok(D.crafts.acts[kind] && x > 0 && y > 0);
for (const a of Object.values(D.crafts.acts)) assert.ok(a.act && a.vi && a.en && a.sprite && a.kit && ["smoke", "glow", "drying", "none"].includes(a.fx));
for (const r of Object.values(D.reuse)) assert.ok(r.file && r.sources.length);
const sprites = new Set(Object.values(MODELS).flatMap((k) => Object.keys(k))); // (the map's figure kinds: each drawn by its kit model)
const kit = new Set(Object.keys(J("../../../assets/game/kit.json").assets));
const need = neededAssets(D, sprites, kit);
assert.ok(need.sprites.have.includes("vendor") && need.kit.have.includes("pot_plant") && need.kit.have.includes("kiln"));
console.log("livelihood: ok", JSON.stringify(need));
