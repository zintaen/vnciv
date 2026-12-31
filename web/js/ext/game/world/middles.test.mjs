// node web/js/ext/game/world/middles.test.mjs — two roads of two carriageways each that cross: the square between the four is asphalt, on the plane they lie in; 30 m from the crossing the strip is not.
import assert from "node:assert/strict";
import { PAVE, segGrid, widthOf } from "../../../core/space.js";
import { floorPieces, trimmed } from "../geom.js";
import { duck, fitBeside, middles } from "./middles.js";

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
{ const L = R.concat([Object.assign([4, 0, 0, -40, -40], { w: 3 })]), M2 = run(middles(L, { ...o, road: segGrid(L, (r) => widthOf(r) / 2) })); assert.ok(!M2.filled(-9.5, -9.5) && !M2.filled(-10.5, -10.5) && M2.filled(6.5, 6.5), "a narrow lane that leaves the crossing keeps its own surface"); }
assert.equal(run(middles(R.slice(0, 2), o)).index.length, 0, "no crossing: nothing");
assert.equal(run(middles(R.map((r) => Object.assign([...r], { w: 7 })), o)).index.length, 0, "roads for both ways have no strip");
assert.deepEqual([...duck({ position: [50, 1, 0, 50, 1, -3.4, 50, 1, -5] }, road).position].filter((_, i) => i % 3 === 1), [0.5, 1, 1], "a corner in a carriageway goes down, one at its edge or beside it stays");
assert.deepEqual([...duck({ position: [7, 1, -7, -40, 1, -7] }, road, M.filled).position].filter((_, i) => i % 3 === 1), [0.5, 1], "and so does one in the square between the four, not one in the strip further on");
{ // a shoulder 1.5 m wide of a road 3 m higher, the lower road's lane beginning 0.5 m from it: it comes down inside that half metre; the same beside a road at its own height stays as it is
  const low = [row(2, 0, 0, 40, 0)], G = segGrid(low, () => 3.5), quad = () => ({ position: Float32Array.of(5, 3, -4, 15, 3, -4, 5, 3, -2.5, 15, 3, -2.5), index: Uint16Array.of(0, 1, 2, 1, 3, 2) }), q = fitBeside(quad(), G, () => 0).position;
  for (const v of [2, 3]) assert.ok(Math.abs(-q[3 * v + 2] - 3.5) < 0.02 && q[3 * v + 1] < 0.1, `${-q[3 * v + 2]} ${q[3 * v + 1]}`); assert.deepEqual([q[1], q[4], q[0], q[9]], [3, 3, 5, 15]); assert.deepEqual(fitBeside(quad(), G, () => 2.9).position, quad().position); 
  const bank = () => ({ position: Float32Array.of(5, 3, -5, 15, 3, -5, 5, -0.2, 5, 15, -0.2, 5), index: Uint16Array.of(0, 1, 2, 1, 3, 2) }), b = fitBeside(bank(), G, () => 0).position; for (const v of [2, 3]) assert.ok(Math.abs(-b[3 * v + 2] - 3.5) < 0.05 && b[3 * v + 1] <= 0.05, "a bank whose foot lies on the far side of the lane ends at the near one"); }
{ const I = floorPieces(M.index, M), w = trimmed({ ...M, index: I }), area = (q) => { let a = 0; for (let i = 0; i < q.index.length; i += 3) { const [A, B, C] = [0, 1, 2].map((k) => [q.position[3 * q.index[i + k]], -q.position[3 * q.index[i + k] + 2]]); a += (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]); } return a / 2; };
  assert.ok(Math.abs(area(M) - area(w)) < 1e-3 && I.length < 0.5 * M.index.length && w.position.length < M.position.length, `the same place in ${I.length / 3} of ${M.index.length / 3} triangles`); }
console.log("middles tests passed");
