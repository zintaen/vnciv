// A motorbike at 11.6 m/s and who stands in its way: the traffic drives it on for 0.4 s more, and it is never drawn into him.
import assert from "node:assert/strict";
import { holdBack } from "./hold.js";
const dt = 1 / 30, half = 1.045 + 0.25, wide = 0.37 + 0.25, q = {}; let f = 3, last = 0, deep = -9;
for (let i = 0; i < 60; i++) { const v = i < 20 ? 11.56 : 0; f -= v * dt; const k = holdBack(q, f, 0.3, half, wide, v, dt); if (f + k < half) deep = Math.max(deep, half - (f + k)); last = k; }
assert.ok(deep <= 0.06, `${deep.toFixed(2)} m into him`); assert.ok(last > 1);
let was = last; for (let i = 0; i < 90; i++) { const k = holdBack(q, f, 2, half, wide, 0, dt); assert.ok(was - k <= 3 * dt + 1e-9); was = k; } assert.equal(was, 0); assert.equal(q.s, 0); // (he is gone: it comes on without a leap)
assert.equal(holdBack({}, 0.2, 0.5, half, wide, 2, dt), 0); // (he walks into its side: it is not moved along)
assert.ok(holdBack({}, -half + 0.1, 0, half, wide, 0, dt) < 0); // (backing onto him: set forward)
console.log("hold: ok");
