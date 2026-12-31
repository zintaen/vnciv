// node web/js/ext/game/people/offroad.test.mjs: who sets off from the footway, the straight way shut by parked bikes, goes along the house front, not into it (live.js shutFor asks the same offRoad)
import assert from "node:assert/strict";
import { joins, offRoad } from "./mount.js";
import { boxContact } from "../drive/crash.js";
// the road along +x: its lane at y = -2, the kerb at y = 0, the footway above it, a house front from y = front on
const L = 1.92, W = 0.6, rows = () => [-3, -2, -1, 0, 1, 2, 3, 4].map((x) => ({ x: x * 1.1 + 3, y: 0.6, h: 1.57, L: 1.9, W: 0.7 }));
function ride(front, h0, y0, worst = false, shut = true) {
  const built = (x, y, r) => y + r > front, over = (x, y) => y, P = shut ? rows() : [], q = { x: 0, y: y0, h: h0 }; let deep = 0, k = 0;
  const hit = (x, y, h) => { const p = Math.max(0, ...P.map((o) => boxContact({ x, y, h, L, W }, o)?.depth || 0)); return worst ? Math.max(p, [-0.45, 0, 0.45].some((f) => built(x + f * L * Math.cos(h), y + f * L * Math.sin(h), 0.2)) ? 0.3 : 0, Math.max(0, Math.min(0.3, y - 0.1))) : p + offRoad(x, y, h, L, W, built, over); };
  const wall = () => { const c = Math.cos(q.h), s = Math.sin(q.h); return Math.max(0, ...[-1, 1].flatMap((a) => [-1, 1].map((b) => q.y + (a * L * s) / 2 + (b * W * c) / 2 - front))); }, w0 = wall();
  for (; k < 60 * 25; k++) { const a = { x: Math.min(40, k * 0.06), y: -2, h: 0, v: 3 }; if (!joins(q, a, 1 / 60, false, hit)) break; deep = Math.max(deep, wall()); }
  return { deep: deep - w0, at: [q.x, q.y], s: k / 60 };
}
let old = 0; for (const front of [2.6, 3, 3.6]) for (const h of [0, 0.6, 1.2, -0.6, 2.4]) { const y = front - 0.35 - 0.96 * Math.abs(Math.sin(h)), R = ride(front, h, y); old = Math.max(old, ride(front, h, y, true).deep); assert.ok(R.deep < 0.12, `front at ${front}, heading ${h}: ${R.deep.toFixed(2)} m into the wall at ${R.at.map((v) => v.toFixed(1))}`); }
for (const front of [1.2, 2, 3.6]) for (const h of [0, 0.6, 3.1, -1.2]) { const R = ride(front, h, front - 0.4 - 0.96 * Math.abs(Math.sin(h)), false, false); assert.ok(R.at[1] < -1.5 && R.deep < 0.12, `nothing in the way, front at ${front}, heading ${h}: it gets into the lane, ${R.at.map((v) => v.toFixed(1))} after ${R.s.toFixed(0)} s`); }
assert.ok(old > 0.3, `by the deepest alone they do ride in: ${old.toFixed(2)} m`); console.log(`offroad ok (by the deepest alone: ${old.toFixed(2)} m into the wall)`);
{ // between a parked car (two rounds, 0.9 m) and the kerb, 0.3 m apart: twice to and fro, then walked out, a wheel over the kerb, and never into the car (HCM City 542, 124: 17 turns; live.js shutFor gives those 0.4 m more, and as much again after each vain try)
  const cars = [[0.65, 1.18], [2.04, 1.07], [3.4, 1.07]], q = { x: 0, y: 0.07, h: 0.05 }, near = (x, y, h, [X, Y]) => { const c = Math.cos(h), s = Math.sin(h), f = (X - x) * c + (Y - y) * s, l = (Y - y) * c - (X - x) * s; return Math.max(0, 0.9 - Math.hypot(Math.max(0, Math.abs(f) - 0.99), Math.max(0, Math.abs(l) - 0.3))); };
  const hit = (x, y, h) => Math.max(...cars.map((o) => near(x, y, h, o))) + offRoad(x, y, h, 1.98, 0.6, () => false, (X, Y) => -Y - 0.4 * Math.max(0, (q.turns || 0) - 1)), d0 = Math.max(...cars.map((o) => near(q.x, q.y, q.h, o)));
  let t = 0, turns = 0, deep = 0, over = 0; for (; t < 60 && q.x < 8; t += 1 / 30) { joins(q, { x: 10 + 3 * t, y: 3, h: 0, v: 3 }, 1 / 30, false, hit); turns = Math.max(turns, q.turns || 0); deep = Math.max(deep, ...cars.map((o) => near(q.x, q.y, q.h, o))); over = Math.max(over, -q.y); }
  if (process.argv.includes("-v")) console.log("parked car and kerb", t.toFixed(1), "s,", turns, "turns, in the car", deep.toFixed(3), "over the kerb", over.toFixed(2)); assert.ok(q.x >= 8 && turns < 6 && deep < d0 + 0.02 && over < 0.7, `between a parked car and the kerb: at ${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${turns} turns, ${deep.toFixed(3)} m in the car, ${over.toFixed(2)} m over the kerb`);
}
