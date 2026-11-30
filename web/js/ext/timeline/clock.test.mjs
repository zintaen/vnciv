import assert from "node:assert/strict";
import { span, setField, stepBy, label, full } from "./clock.js";
import { vnParts } from "../../core/clock.js";
const ms = Date.parse("2026-01-31T14:30:00+07:00");
assert.deepEqual(span("month", ms), { min: 1, max: 12, value: 1 });
assert.deepEqual(span("day", ms), { min: 1, max: 31, value: 31 });
assert.deepEqual(span("hour", ms), { min: 0, max: 23, value: 14 });
// month 2 keeps the day where it can (31 → 28) and the time of day
let p = vnParts(setField("month", ms, 2)); assert.deepEqual([p.y, p.m, p.d, p.h], [2026, 2, 28, 14.5]);
p = vnParts(setField("hour", ms, 3)); assert.deepEqual([p.d, p.h], [31, 3.5]);
p = vnParts(setField("day", ms, 5)); assert.deepEqual([p.m, p.d], [1, 5]);
p = vnParts(stepBy("month", ms, -1)); assert.deepEqual([p.y, p.m, p.d], [2025, 12, 31]);
p = vnParts(stepBy("month", ms, 13)); assert.deepEqual([p.y, p.m, p.d], [2027, 2, 28]);
p = vnParts(stepBy("hour", ms, 10)); assert.deepEqual([p.m, p.d, p.h], [2, 1, 0.5]);
assert.equal(label("hour", ms), "14:30"); assert.equal(label("day", ms), "31/1"); assert.equal(label("month", ms), "Th 1");
assert.equal(label("month", ms, "en"), "Jan"); assert.equal(full(ms), "14:30 31/1/2026");
console.log("timeline/clock ok");
