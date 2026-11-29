// node web/js/ext/people/people.test.mjs: the tiny people's clock (plan.js) and its dates against web/data.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { trap, marketLevel, floatingLevel, fieldLevel, rush, festivalsOn, eraOf, vnDate, WORK, nightMarketLevel, streetFoodLevel, eveningWalkLevel,
  smooth, fadeRank, fadeCount, ramp, grazeState, grazeWalk, pingPong, workFrame, flock } from "./plan.js";
import { lunarDay } from "../sky/moon.js";
import { riceStage } from "../living/calendar.js";

const load = (n) => JSON.parse(readFileSync(new URL(`../../../data/${n}.json`, import.meta.url)));
assert.equal(trap(5, 4, 6, 8, 10), 0.5);
assert.equal(trap(12, 4, 6, 8, 10), 0);
assert.equal(marketLevel(7), 1);
assert.equal(marketLevel(23), 0);
assert.equal(marketLevel(2), 0);
assert.ok(floatingLevel(6) === 1 && floatingLevel(14) === 0);
assert.ok(fieldLevel(8) === 1 && fieldLevel(12.5) === 0 && fieldLevel(21) === 0);
assert.deepEqual(rush(6.75), { level: 1, dir: 1 });
assert.equal(rush(17).dir, -1);
assert.equal(rush(17).level, 1);
assert.equal(rush(12).level, 0);
assert.equal(eraOf(1995), "bicycle");
assert.equal(eraOf(2010), "motorbike");
assert.equal(eraOf(2024), "car");
// evening and night windows: night markets 18:30–22 full, street food 17:30–22:30, walkers taper after 21
assert.ok(nightMarketLevel(20.5) === 1 && nightMarketLevel(12) === 0 && nightMarketLevel(23.5) === 0 && nightMarketLevel(18) > 0 && nightMarketLevel(18) < 1);
assert.ok(streetFoodLevel(17.5) === 1 && streetFoodLevel(22.5) === 1 && streetFoodLevel(23.5) === 0 && streetFoodLevel(10) === 0);
assert.ok(eveningWalkLevel(20) === 1 && eveningWalkLevel(22) > 0 && eveningWalkLevel(22) < 0.5 && eveningWalkLevel(23) === 0);
assert.equal(marketLevel(20.5), 0); // ordinary markets shut: the night is the night markets'
// fades: smooth, hash-ordered rank fade, fractional counts, zoom ramps
assert.ok(smooth(0, 1, -1) === 0 && smooth(0, 1, 2) === 1 && smooth(0, 1, 0.5) === 0.5);
assert.ok(smooth(2, -5, -6) === 1 && smooth(2, -5, 3) === 0); // (decreasing edges: darkness by sun elevation)
assert.ok(fadeRank(0.5, 0.7) === 1 && Math.abs(fadeRank(0.5, 0.55) - 0.5) < 1e-9 && fadeRank(0.5, 0.4) === 0);
assert.ok(fadeCount(2, 2.4) > 0.39 && fadeCount(2, 2.4) < 0.41 && fadeCount(1, 2.4) === 1 && fadeCount(3, 2.4) === 0);
assert.ok(ramp(5, 6, 18, 0.3, 1) === 0.3 && Math.abs(ramp(12, 6, 18, 0.3, 1) - 0.65) < 1e-9 && ramp(30, 6, 18, 0.3, 1) === 1);
// buffalo: head down most of the time, up to chew, a few walking seconds; it only moves while walking
const st = Array.from({ length: 16 }, (_, i) => grazeState(i + 0.5));
assert.ok(st.filter((v) => v === 0).length >= 8 && st.includes(1) && st.filter((v) => v === 2).length === 4);
assert.equal(grazeWalk(5), grazeWalk(11.9)); // standing while grazing
assert.ok(grazeWalk(14) > grazeWalk(12.5) && grazeWalk(16) === 4 && grazeWalk(32) === 8);
assert.deepEqual(pingPong(0.25, 1), { p: 0.25, d: 1 });
assert.deepEqual(pingPong(1.25, 1), { p: 0.75, d: -1 });
assert.deepEqual(pingPong(2.25, 1), { p: 0.25, d: 1 }); // routes loop back and forth, no jump
assert.ok([0, 1].includes(workFrame(3.3, 0.2)) && workFrame(0, 0) !== workFrame(1 / 1.3, 0));
// egret flock: stands, flies (arc up and down), lands; the next leg flies back
const f0 = flock(0.1), f1 = flock(0.6), f2 = flock(0.99), f3 = flock(1.6);
assert.ok(!f0.fly && f0.p === 0 && f1.fly && f1.alt > 0.5 && !f2.fly && f2.p === 1 && f3.leg === 1 && f3.fly);
assert.ok(flock(0.31, 6).p < flock(0.31, 0).p); // take-offs in turn
const o = {}; assert.equal(flock(0.5, 0, o), o); // (written in place)
assert.equal(vnDate(Date.parse("2026-02-20T18:00:00Z")), "2026-02-21"); // 01:00 in Vietnam

// every festival is on its own lunar day in every year it lists, and festivalsOn finds it that day only
const S = load("seasons");
let n = 0;
for (const f of S.festivals) {
  for (const [y, d] of Object.entries(f.solar || {})) {
    const noon = Date.parse(`${d}T12:00:00+07:00`);
    assert.equal(lunarDay(noon), f.day, `${f.n} ${y}: ${d} is lunar day ${lunarDay(noon)}, not ${f.day}`);
    assert.ok(festivalsOn(S.festivals, noon).includes(f), `${f.n} on ${d}`);
    assert.ok(!festivalsOn(S.festivals, noon + 864e5).includes(f) || S.festivals.some((g) => g !== f && g.n === f.n));
    n++;
  }
}
// every rice region has a work for every month
const L = load("living");
for (const reg of Object.values(L.crop_calendar.regions)) for (let m = 1; m <= 12; m++) assert.ok(WORK[riceStage(reg.seasons, m)], `${reg.name} ${m}`);
console.log(`people ok: ${n} festival dates on their lunar day`);
