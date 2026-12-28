import assert from "node:assert/strict";
import { depth } from "../../../core/rules/solid.js";
import { asides, shoved, stepBeast, strikeBeast } from "./beast.js";
const run = (f, can = () => true) => { const q = [0, 0]; let t = 0, top = 0; while (stepBeast(f, q, 0.02, can) && t < 30) { t += 0.02; top = Math.max(top, f.roll); } return { q, t, top }; };
assert.equal(strikeBeast({ four: true }, 2, 0).fall, null, "four legs stand 2 m/s …"); assert.ok(strikeBeast({ four: false }, 2, 0).fall, "… a hen does not");
const far = run(strikeBeast({}, 9, 0, 2).fall), near = run(strikeBeast({}, 4, 0, 1).fall), wall = run(strikeBeast({}, 9, 0, 2).fall, (x) => x < 1);
assert.ok(far.q[0] > near.q[0] && far.t > near.t && far.top === 1, "the harder, the farther and the longer"); assert.ok(far.t < 9, "it gets up"); assert.ok(wall.q[0] < 1, "a wall stops it");
assert.deepEqual(run(strikeBeast({}, 9, 1, 2).fall), run(strikeBeast({}, 9, 1, 2).fall), "no chance in it");
// a motorbike and its rider at 50 km/h into a buffalo: momentum kept, about 4 m/s along the road, no flight
const top = (s) => { const f = strikeBeast({}, s.vx, s.vy, s.vz).fall, q = [0, 0]; let z = 0; if (f) while (stepBeast(f, q, 0.02, () => true, 0.6)) z = Math.max(z, f.z); return z; };
{ const s = shoved(13.9, 0, 180, 450); assert.ok(s.vx < 4.3 && s.vx > 3.7, `${s.vx}`); assert.ok(Math.abs(180 * 13.9 * s.k + 450 * s.vx - 180 * 13.9) < 1, "momentum kept"); assert.ok(s.vx >= 13.9 * s.k, "they part"); }
for (const [M, kg] of [[180, 450], [180, 300], [180, 181], [85, 90], [1390, 1390]]) for (const v of [5, 14, 25]) assert.ok(top(shoved(v, 0, M, kg)) <= 0.3, "what weighs more than the striker keeps to the ground");
assert.ok(top(shoved(13.9, 0, 1390, 15)) > 0.1, "a dog before a car is lifted"); assert.ok(top(shoved(25, 0, 1390, 15)) < 0.5);
// out of a vehicle's way to its nearer side, then the other: clear of it either way, whatever way both face
for (const h of [0, 1.1, -2.7]) for (const th of [0, 0.8, 2]) for (const [f, l] of [[2, 0.6], [-1.5, -0.8], [0, 0.1]]) {
  const b = { x: 5, y: -3, h, L: 4.8, W: 1.9 }, c = Math.cos(h), s = Math.sin(h), a = { x: 5 + f * c - l * s, y: -3 + f * s + l * c, h: th, L: 0.9, W: 0.3 }, [p, q] = asides(b, a);
  for (const [dx, dy] of [p, q]) assert.equal(depth(b, { ...a, x: a.x + dx, y: a.y + dy }), 0); assert.ok(Math.hypot(...p) <= Math.hypot(...q));
}
console.log("ok beast");
