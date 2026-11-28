// node web/js/ext/sky/moon.test.mjs — lunar days against Hồ Ngọc Đức's tables (living.json Tết dates, seasons.json
// festival dates), and the illuminated fraction at new and full moon.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lunarDay, moonState } from "./moon.js";

const data = (f) => JSON.parse(readFileSync(new URL(`../../../data/${f}`, import.meta.url)));
const vn = (date, hm = "12:00") => Date.parse(`${date}T${hm}:00+07:00`);

const tet = data("living.json").tet.dates;
assert.ok(Object.keys(tet).length >= 50);
for (const [y, d] of Object.entries(tet)) assert.equal(lunarDay(vn(d)), 1, `Tết ${y} ${d}`);

let n = 0;
for (const f of data("seasons.json").festivals) {
  for (const [y, d] of Object.entries(f.solar || {})) { assert.equal(lunarDay(vn(d)), f.day, `${f.n} ${y} ${d}`); n++; }
}
assert.ok(n > 100);

// the day before Tết is the 29th or 30th
for (const d of Object.values(tet)) assert.ok([29, 30].includes(lunarDay(vn(d) - 864e5)), d);

const st = {};
for (const d of Object.values(tet)) {
  assert.ok(moonState(vn(d), 21, 105.8, st).fraction < 0.03, `new ${d}`);
  // the full moon falls on lunar day 14–17: the brightest evening of those is nearly full
  let best = 0;
  for (let k = 13; k <= 16; k++) best = Math.max(best, moonState(vn(d, "20:00") + k * 864e5, 21, 105.8, st).fraction);
  assert.ok(best > 0.97, `full after ${d}: ${best}`);
  assert.equal(moonState(vn(d) + 5 * 864e5, 21, 105.8, st).waxing, true);
  assert.equal(moonState(vn(d) + 22 * 864e5, 21, 105.8, st).waxing, false);
}
// position: the full moon of Trung thu 2026 rises in the east in the evening and is high around midnight
const tt = moonState(vn("2026-09-25", "19:00"), 21, 105.8, {});
assert.ok(tt.alt > 0 && tt.alt < 30 && tt.az > 60 && tt.az < 120, JSON.stringify(tt));
const mid = moonState(vn("2026-09-26", "00:00"), 21, 105.8, {});
assert.ok(mid.alt > 50, JSON.stringify(mid));
assert.ok(moonState(vn("2026-09-25", "12:00"), 21, 105.8, {}).alt < 0); // a full moon is down at noon
console.log("moon ok");
