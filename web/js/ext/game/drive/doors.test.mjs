// node web/js/ext/game/drive/doors.test.mjs : a car's doors keep clear of what stands beside it.
import assert from "node:assert/strict";
import { doorFor, leaf, onFolk, opens, spot } from "./doors.js";

const L = { key: "door_fl", x: 0.97, z: 0.91, len: 1, a: -0.92 }, R = { ...L, key: "door_fr", x: -0.97, a: 0.92 }, near = (a, b) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9, `${a} ${b}`);
const wall = (side, d) => (v) => (x, y, r) => { const l = -(x - v.x) * Math.sin(v.h) + (y - v.y) * Math.cos(v.h); return side * l + r > 0.97 + d; }; // a long wall d metres beside the car

for (const h of [0, 0.7, 2.9, -2]) {
  const v = { x: 12, y: -5, h }, free = () => false;
  near(spot(v, 1, 0), [12 - Math.sin(h), -5 + Math.cos(h)]); // its left
  assert.equal(opens(v, L, free), 1); assert.equal(opens(v, R, free), 1);
  assert.ok(leaf(L, 1, 1)[0] > 1.7 && leaf(R, 1, 1)[0] < -1.7, "both swing outwards");
  const a = doorFor(v, [L, R], free); assert.equal(a.key, "door_fl"); assert.equal(a.side, 1);
  // beside the car, and clear of the leaf wherever it is on its way
  for (let s = 0; s <= 1; s += 0.05) for (let q = 0; q <= 1; q += 0.1) { const p = spot(v, ...leaf(L, s, q)); assert.ok(Math.hypot(p[0] - a.stand[0], p[1] - a.stand[1]) > 0.24, "the leaf never meets who opens it"); }
  for (let q = 0; q <= 1; q += 0.05) { const p = spot(v, ...leaf(L, a.share, q)); assert.ok(Math.hypot(p[0] - a.step[0], p[1] - a.step[1]) > 0.18, "nor who steps in"); }
  // a wall on its left: near, the other door; a little farther off, the same door, opened less, and its edge short of the wall
  assert.equal(doorFor(v, [L, R], wall(1, 0.3)(v)).key, "door_fr");
  const b = opens(v, L, wall(1, 0.7)(v)); assert.ok(b > 0.5 && b < 1, `${b}`); assert.ok(leaf(L, b, 1)[0] <= 0.97 + 0.7);
  assert.equal(doorFor(v, [L, R], () => true), null); // shut in on every side: no door
  const van = { key: "door_rl", x: 0.9, z: 0, len: 0.9, slide: [0, -1], way: 0.8 }; assert.equal(doorFor(v, [van], wall(1, 0.75)(v)).key, "door_rl"); near(leaf(van, 1, 0), [0.9, -0.8]); // a sliding one needs no room to swing
  // somebody walks by where the driver's door would swing: not onto them; the other door, or none with people on both sides; once they are past, his own again
  const by = (...at) => onFolk(at.map(([x, z]) => { const [X, Y] = spot(v, x, z); return { x: X, y: Y, r: 0.25 }; }));
  assert.equal(doorFor(v, [L, R], by([1.5, 0.3])).key, "door_fr"); assert.equal(doorFor(v, [L, R], by([1.5, 0.3], [-1.5, 0.3])), null); assert.equal(doorFor(v, [L, R], by([1.5, 4])).key, "door_fl");
}
console.log("doors ok");
