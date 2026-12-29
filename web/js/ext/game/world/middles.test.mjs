// node web/js/ext/game/world/middles.test.mjs — two roads of two carriageways each that cross: the square between the four is asphalt, on the plane they lie in; 30 m from the crossing the strip is not.
import assert from "node:assert/strict";
import { PAVE, segGrid, widthOf } from "../../../core/space.js";
import { duck, middles } from "./middles.js";

const run = (g) => { for (;;) { const q = g.next(); if (q.done) return q.value; } }, row = (...a) => Object.assign(a, { w: 7, ln: [1, 0, 1] }), v = [-90, 0, 14, 90];
const R = [row(2, ...v.flatMap((x) => [x, 0])), row(2, ...v.toReversed().flatMap((x) => [x, 14])), row(2, ...v.toReversed().flatMap((y) => [0, y])), row(2, ...v.flatMap((y) => [14, y]))];
const road = segGrid(R, (r) => widthOf(r) / 2), g = (x, y) => 0.05 * x + 0.02 * y, o = { one: (r) => r.ln?.[2] || 0, road, ground: g, c: [0, 0, 0] }, M = run(middles(R, o)), at = [];
for (let i = 0; i < M.position.length; i += 3) at.push([M.position[i], -M.position[i + 2], M.position[i + 1]]);
assert.ok(at.some(([x, y]) => Math.abs(x - 7) < 1 && Math.abs(y - 7) < 1), "the middle of the crossing");
const top = new Map(); for (const [x, y, z] of at) top.set(`${x},${y}`, Math.max(z, top.get(`${x},${y}`) ?? -9));
assert.ok(at.every(([x, y, z]) => { const d = top.get(`${x},${y}`) - z; return d < 1e-4 || Math.abs(d - 0.083) < 1e-4; }), "what is not the top is the layer under it");
assert.ok(at.every(([x, y]) => Math.abs(top.get(`${x},${y}`) - g(x, y) - 0.155) < 0.13), "on the roads' plane, to the few centimetres by which it leans to the nearer road");
assert.ok(at.filter(([x, y]) => Math.abs(x) < 2 && Math.abs(y - 7) < 8).every(([x, y, z]) => z < g(x, y) + PAVE.road(0) - 0.05) && at.some(([x, y]) => !x && y === 7), "in the middle of a carriageway a layer under the road, never over it");
assert.ok(at.some(([x, y]) => Math.abs(x + 6) < 1 && Math.abs(y - 7) < 1) && !at.some(([x]) => x < -20), "its mouth, and no further");
assert.equal(run(middles(R.slice(0, 2), o)).index.length, 0, "no crossing: nothing");
assert.equal(run(middles(R.map((r) => Object.assign([...r], { w: 7 })), o)).index.length, 0, "roads for both ways have no strip");
assert.deepEqual([...duck({ position: [50, 1, 0, 50, 1, -3.4, 50, 1, -5] }, road).position].filter((_, i) => i % 3 === 1), [0.5, 1, 1], "a corner in a carriageway goes down, one at its edge or beside it stays");
assert.deepEqual([...duck({ position: [7, 1, -7, -40, 1, -7] }, road, M.filled).position].filter((_, i) => i % 3 === 1), [0.5, 1], "and so does one in the square between the four, not one in the strip further on");
console.log("middles tests passed");
