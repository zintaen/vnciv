// node web/js/core/rules/driver.test.mjs: drivers differ by chance alone; how much of the time they look away.
import assert from "node:assert/strict";
import { DRIVER, driverOf, looksAway, warned } from "./driver.js";
const N = 40000, D = Array.from({ length: N }, (_, i) => driverOf(i, 7)), mean = (l) => l.reduce((s, x) => s + x, 0) / l.length;
const K = D.map((d) => d.keeps).sort((a, b) => a - b); assert.ok(Math.abs(K[N / 2] - 1) < 0.02 && K[N / 10] < 0.75 && K[(9 * N) / 10] > 1.35 && K[0] >= DRIVER.gap[0] && K[N - 1] <= DRIVER.gap[1]);
for (const m of [2, 3, 7, 10]) { const a = mean(D.filter((_, i) => i % m === 0).map((d) => d.keeps)); assert.ok(Math.abs(a - mean(K)) < 0.02, "neighbouring numbers, no pattern"); }
let s = 0; for (let i = 0; i < 400; i++) for (let k = 0; k < 2000; k++) { const w = looksAway(i, 7, k * 0.5, 0.5, 0); assert.ok(!w || (w >= 1 && w <= 3)); s += w; }
assert.ok(Math.abs(s / (400 * 1000) - DRIVER.away) < 0.01, `${s / 4e5} of the time`);
{ let n = 0; for (let i = 0; i < 2000; i++) n += warned([{ x: i * 7, y: i * 3, t: 0 }], i * 7 + 50, i * 3, DRIVER.warned * Math.LN2); assert.ok(Math.abs(n / 2000 - 0.5) < 0.05, `half of them still careful after the median: ${n / 2000}`); assert.ok(!warned([{ x: 0, y: 0, t: 0 }], DRIVER.seen + 1, 0, 0) && !warned([], 0, 0, 0)); }
console.log("core/rules/driver ok");
