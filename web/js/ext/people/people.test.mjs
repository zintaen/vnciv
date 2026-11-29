// node web/js/ext/people/people.test.mjs: the tiny people's clock (plan.js) and its dates against web/data.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { trap, marketLevel, floatingLevel, fieldLevel, rush, festivalsOn, eraOf, vnDate, WORK } from "./plan.js";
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
