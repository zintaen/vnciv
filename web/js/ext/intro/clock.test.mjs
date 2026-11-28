// node web/js/ext/intro/clock.test.mjs: the intro's dusk-to-now sweep.
import assert from "node:assert/strict";
import { sweep, simAt } from "./clock.js";

const H = 36e5, vnHour = (ms) => ((ms + 7 * H) % (24 * H)) / H;
for (const iso of ["2026-11-28T03:00:00Z", "2026-11-28T11:00:00Z", "2026-11-28T12:30:00Z", "2026-11-28T15:00:00Z", "2026-06-21T22:00:00Z"]) {
  const now = Date.parse(iso), k = sweep(now);
  assert.equal(k[3], now);
  assert.ok(k[0] < k[1] && k[1] < k[2] && k[2] <= k[3], iso);
  assert.ok(now - k[0] >= 3 * H - 1 && now - k[0] <= 24 * H, iso);
  // starts at 17:30 Vietnam time, or 3 h back in the early evening
  assert.ok(Math.abs(vnHour(k[0]) - 17.5) < 1e-9 || now - k[0] === 3 * H, iso);
  assert.equal(simAt(0, k), k[0]);
  assert.equal(simAt(1, k), now);
  let last = -Infinity;
  for (let p = 0; p <= 1.0001; p += 0.01) { const v = simAt(Math.min(1, p), k); assert.ok(v >= last); last = v; }
}
console.log("intro clock ok");
