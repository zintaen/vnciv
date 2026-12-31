// node web/js/ext/game/world/culvert_parts.test.mjs
import assert from "node:assert/strict";
import { Vector3 } from "../../../vendor/three/three.module.js";
import { culvertOf, headBoxes, headParts, insideGeometry, lidAt, mouthsOf } from "./culvert_parts.js";

const on = (p, x = 0, y = 0, z = 0) => { const v = new Vector3(x, y, z).applyMatrix4(p.m); return [v.x, -v.z, v.y]; }, near = (a, b, e = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) < e);
for (const w of [0.5, 0.8, 1.2, 1.6, 2.4, 3.7, 6, 9, 14]) for (const rise of [0.7, 1, 1.4, 1.9, 2.6, 4]) for (const stone of [false, true]) {
  const C = culvertOf({ w, rise, stone }); assert.ok(C.high - C.sunk <= Math.max(rise, 0.6) + 1e-9, `no higher than the road: ${w} ${rise}`); assert.ok(C.clear[1] - C.sunk > 0.29, `open over the bed: ${w} ${rise} ${C.n}`);
}
assert.equal(culvertOf({ w: 4, rise: 2.4 }).cells * culvertOf({ w: 4, rise: 2.4 }).clear[0], 4); assert.equal(culvertOf({ w: 1, rise: 1.6 }).n, "cv_pipe_10");
for (const h of [0, 1, -2.5]) for (const skew of [0, 0.5]) {
  const m = { x: 10, y: -4, z: 2, h, w: 3, top: 4, skew, guard: true, screen: true }, P = headParts(m), out = [Math.cos(h + skew), Math.sin(h + skew)], side = [-out[1], out[0]];
  const cell = P.find((p) => p.n === "cv_box_30" || p.n.startsWith("cv_slab")), z = on(cell, 0, 0, 1), o = on(cell); assert.ok(near([z[0] - o[0], z[1] - o[1]], out), "its face looks out along the water");
  const W = P.filter((p) => p.n.startsWith("cv_wing")); assert.equal(W.length, 2);
  for (const [p, s] of [[W[0], 1], [W[1], -1]]) { const a = on(p, 0, 1.5), b = on(p, 1, 0), v = [b[0] - a[0], b[1] - a[1]]; assert.ok((v[0] * side[0] + v[1] * side[1]) * s > 0 && v[0] * out[0] + v[1] * out[1] > 0, "the wings open outward"); assert.ok(a[2] >= 4 && a[2] < 4.1, "as high as the wall"); }
  assert.ok(P.filter((p) => p.n === "cv_guard").every((p) => Math.abs(on(p)[2] - 4) < 1e-6)); assert.equal(headBoxes(m).length, 3);
}
for (const road of [0.3, 1.9, -1.2]) { // along a road, whichever way it is written, the wall runs with it
  const [m] = mouthsOf([{ x: 5, y: 5, ux: Math.cos(road + 1.3), uy: Math.sin(road + 1.3), w: 2, z: 0 }], () => 2, () => ({ h: road, busy: true })), a = m.h + m.skew; assert.ok(Math.abs(Math.cos(a - road)) < 1e-9 && Math.abs(m.skew) < 0.5 && m.guard && m.top === 2);
}
{ // the road stands 0.8 m over the ground beside it: the wall goes up to the road, the barrel stays under the ground
  const [m] = mouthsOf([{ x: 0, y: 0, ux: 1, uy: 0, w: 3, z: 0 }], () => 2, () => null, () => 1.2), P = headParts(m), C = culvertOf({ w: 3, rise: 1.15 }), o = on(P.find((p) => p.n === C.n)); assert.equal(m.top, 2); assert.ok(o[2] + C.high <= 1.2, `${o[2]} + ${C.high}`); assert.ok(!P.some((p) => p.n === C.run), "no barrel under a hand of earth");
  const s = P.find((p) => p.n === "inside"); assert.ok(s && on(s, 0, 1, -1)[2] <= 1.15 - 0.5 + 0.06 && on(s, 0, 0, -1)[0] < on(s)[0] - 1.5, "an inside that goes back under the ground"); assert.ok(insideGeometry().index.count === 3 * (2 + 4 * 2 * 6), "open in front");
  const [d] = mouthsOf([{ x: 0, y: 0, ux: 1, uy: 0, w: 1, z: 0 }], () => 3, () => null, () => 3); assert.ok(headParts(d).some((p) => p.n.endsWith("_run")), "a barrel deep in the ground");
}
for (const h of [0, 1, -2.5]) { // the strip from the wall to the road's edge is closed by a slab as high as the road, along its slope, and one stands on it
  const c = Math.cos(h), s = Math.sin(h), road = (x, y) => 2 + 0.05 * (-s * (x - 5) + c * (y - 3)), [m] = mouthsOf([{ x: 5, y: 3, ux: c, uy: s, w: 6, z: 0 }], road, () => ({ h: h + Math.PI / 2, busy: true, off: 0.9 })), P = headParts(m), at = (o, a) => [5 + c * o - s * a, 3 + s * o + c * a];
  assert.ok(Math.abs(m.back - 1.65) < 1e-6); for (const a of [-2.5, 0, 2.5]) for (const o of [-0.1, -1.6]) assert.ok(Math.abs(lidAt(m, ...at(o, a)) - road(...at(o, a)) + 0.03) < 1e-6);
  assert.equal(lidAt(m, ...at(0.2, 0)), -Infinity); assert.equal(lidAt(m, ...at(-1.8, 0)), -Infinity);
  const lid = P.filter((p) => p.n === "cv_wall" && Math.abs(on(p, 0, 0, 1)[2] - on(p)[2] - 1) < 1e-6); assert.ok(lid.length >= 6 * 3); for (const p of lid) { const q = on(p, 0.5, 0.25); assert.ok(Math.abs(q[2] - lidAt(m, q[0], q[1])) < 1e-6, "drawn where one stands"); }
}
console.log("culvert_parts: ok");
