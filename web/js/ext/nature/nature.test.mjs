// node web/js/ext/nature/nature.test.mjs: the "nature now" rules (plan.js) and the nature_*.json invariants.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { clock, ramp, fireAgeH, fireStyle, fireCells, FIRE_AGES, lightLevel, nightWeight, lightChange, pmBand, pmAt, haze,
  worstMonths, quakeR, quakeColor, quakeShown, reefDot, LAYERS } from "./plan.js";

const HEX = /^#[0-9a-f]{6}$/;
// --- plan.js ---------------------------------------------------------------------------------------------------------
assert.deepEqual(clock(Date.UTC(2026, 11, 31, 18, 30)), { m: 1, h: 1.5 });
assert.equal(ramp(["#000000", "#ffffff"], 0.5), "#808080");
assert.equal(ramp(["#000000", "#ffffff"], 2), "#ffffff");
const now = Date.parse("2026-11-29T12:00Z");
const row = (t, frp) => [21, 105, t, "N20", frp, "n", 0];
assert.equal(fireAgeH(row("2026-11-29T09:00Z", 1), now), 3);
const fresh = fireStyle(row("2026-11-29T09:00Z", 20), now, true), old = fireStyle(row("2026-11-23T09:00Z", 0.5), now);
assert.equal(fresh.color, FIRE_AGES[0][1]);
assert.equal(old.color, FIRE_AGES[3][1]);
assert.ok(fresh.r > old.r && fresh.alpha > old.alpha && fresh.sprite === "fire" && fresh.smoke && old.sprite === null);
assert.ok(fireStyle(row("2026-11-29T09:00Z", null), now).r >= 2);
const fc = fireCells([row("2026-11-29T09:00Z", 2), row("2026-11-29T10:00Z", 3), [9, 120, "x", "", 1, "n", 0]], (la) => (la > 10 ? 7 : -1));
assert.deepEqual(fc.get(7), { n: 2, frp: 5, newest: "2026-11-29T10:00Z" });
assert.equal(fc.size, 1);
assert.equal(lightLevel(0.3, 100), 0);
assert.equal(lightLevel(100, 100), 1);
assert.ok(lightLevel(10, 100) > 0 && lightLevel(10, 100) < 1);
assert.deepEqual([12, 18, 22, 3, 6].map(nightWeight), [0, 0.5, 1, 1, 0.5]);
assert.deepEqual([[0, 5], [4, 10], [10, 4], [5, 6], [null, 3]].map(([a, b]) => lightChange(a, b)), ["new", "brighter", "dimmer", "same", null]);
assert.equal(pmBand(8)[2], "Good");
assert.equal(pmBand(40)[2], "Unhealthy for sensitive groups");
assert.equal(pmBand(null), null);
assert.equal(pmAt([105, 21, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 3), 3);
assert.equal(pmAt([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 12, false), 12);
assert.ok(haze(5) === 0 && haze(55.4) === 1 && haze(20) > 0 && haze(20) < 1);
assert.deepEqual(worstMonths([1, 5, null, 3, 0, 0, 0, 0, 0, 0, 0, 0]).slice(0, 3), [2, 4, 1]);
assert.ok(quakeR(4.5) === 3 && quakeR(6.8) > quakeR(5.5));
assert.match(quakeColor(5), HEX);
assert.ok(quakeShown(["1935-11-01"], 1935) && !quakeShown(["1935-11-01"], 1934));
assert.equal(reefDot([109, 12, 0.2, 0.05]).kind, "coral");
assert.equal(reefDot([109, 12, 0, 1]).kind, "seagrass");
for (const L of LAYERS) assert.ok(L.id && L.file && L.default === false && L.country && L.time, L.id);

// --- data files --------------------------------------------------------------------------------------------------------
const load = (n) => JSON.parse(readFileSync(new URL(`../../../data/${n}`, import.meta.url)));
const world = load("world.json");
const fires = load("nature_fires.json");
assert.deepEqual(fires.fields, ["lat", "lon", "time", "sat", "frp", "conf", "night"]);
assert.ok(fires.rule && fires.credit && fires.source_id === "nasa_firms_viirs");
for (const r of fires.fires) {
  assert.ok(r[0] >= 7.5 && r[0] <= 24 && r[1] >= 101.5 && r[1] <= 118, r);
  assert.ok(["n", "h"].includes(r[5]) && /^\d{4}-\d\d-\d\dT\d\d:\d\dZ$/.test(r[2]), r);
}
const lights = load("nature_lights.json");
assert.equal(lights.v2024.length, world.owner.length);
assert.equal(lights.v2014.length, world.owner.length);
lights.v2024.forEach((v, i) => assert.ok(v === null ? true : world.owner[i] >= 0 && v >= 0, i));
assert.ok(lights.rules.values && lights.rules.caveat);
const air = load("nature_air.json");
assert.equal(air.national.length, 12);
assert.equal(Object.keys(air.provinces).length, world.states.length);
for (const c of air.cells) assert.equal(c.length, 14);
assert.ok(air.national.every((v) => v > 0 && v < 200));
const q = load("nature_quakes.json");
for (const e of q.events) assert.ok(e[4] >= 4.5 && /^\d{4}-\d\d-\d\d$/.test(e[0]) && e[7], e);
assert.ok(q.events.some((e) => e[8]), "some epicentres inside Vietnam");
assert.ok(!JSON.stringify(q).includes("South China Sea") && q.fields[9] === "place_vi");
for (const e of q.events) assert.equal(e[9] != null, e[6].includes("East Sea (Biển Đông)"), e);
if (existsSync(new URL("../../../data/nature_reefs.json", import.meta.url))) {
  const reefs = load("nature_reefs.json");
  for (const c of reefs.cells) assert.ok(c.length === 4 && c[2] + c[3] > 0, c);
}
console.log("nature ok");
