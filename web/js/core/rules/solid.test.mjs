import assert from "node:assert/strict";
import fs from "node:fs";
import * as R from "./solid.js";
// every archetype of the catalog has a class: a new kind without one fails here
const dir = new URL("../../../data/catalog/", import.meta.url); let n = 0;
for (const f of ["animal", "building", "flora", "fx", "person", "prop", "rail", "structure", "vehicle", "vessel"]) { const j = JSON.parse(fs.readFileSync(new URL(`${f}.json`, dir))), A = j.archetypes || j; for (const a of Array.isArray(A) ? A : Object.values(A)) if (a?.id) { n++; assert(R.CLASSES[R.classOf(a.id)], `${a.id} has no class in core/rules/solid.js`); } }
assert(n > 400, `${n} archetypes`); assert.equal(R.classOf("gadget.new.thing"), null); assert.equal(R.solidShape({ id: "gadget.new.thing" }).rule, "solidShape"); assert.equal(R.classOf("vehicle.cable.car"), "flier");
// the table: whole, the same both ways
const K = Object.keys(R.CLASSES); for (const a of K) for (const b of K) { assert(["free", "bends", "pushes", "blocks"].includes(R.between(a, b))); assert.equal(R.between(a, b), R.between(b, a), `${a} ${b}`); }
for (const [a, b, w] of [["person", "building", "blocks"], ["vehicle", "person", "pushes"], ["player", "thing", "pushes"], ["hero", "building", "blocks"], ["person", "plant", "bends"], ["vessel", "fluid", "free"], ["camera", "building", "blocks"], ["vehicle", "crown", "bends"]]) assert.equal(R.between(a, b), w);
// how deep: discs, boxes, a turned box, heights
const car = { x: 0, y: 0, h: 0, L: 4, W: 2 }; assert(Math.abs(R.depth({ x: 2.1, y: 0, r: 0.25 }, car) - 0.15) < 1e-9); assert.equal(R.depth({ x: 2.3, y: 0, r: 0.25 }, car), 0); assert(R.depth({ x: 0.2, y: 0, r: 0.25 }, car) > 1);
assert(Math.abs(R.depth(car, { ...car, x: 3.9 }) - 0.1) < 1e-9); assert.equal(R.depth(car, { ...car, x: 3.9, y: 2.9, h: Math.PI / 4 }), 0); assert.equal(R.depth({ ...car, z0: 5, z1: 7 }, { ...car, z0: 0, z1: 2 }), 0);
const train = { x: 0, y: 0, h: 0, L: 18, W: 3, z0: 0.6, z1: 4.1, alt: 12.4 }; assert(R.depth(train, { ...car, x: 7, lvl: 11.8 }) > 1); assert.equal(R.depth({ ...car, x: 7, z0: 0, z1: 1.5, lvl: 16.5 }, train), 0); // (on the road bridge over it)
assert.equal(R.depth({ ...car, z0: 0, z1: 1.5, alt: 16.5, lvl: 16.5 }, { ...car, z0: 0, z1: 1.5, alt: 12, lvl: 12 }), 0); assert(R.depth({ ...car, z0: 0, z1: 1.5, alt: 12, lvl: 12 }, { ...car, x: 1, z0: 0, z1: 1.5, alt: 12, lvl: 12 }) > 1);
const under = { cls: "person", id: "u", x: 0.5, y: 0, r: 0.25, z0: 0, z1: 1.7, alt: 12, lvl: 12 }; assert.equal(R.depth(under, { ...car, z0: 0, z1: 1.5, alt: 16.5, lvl: 16.5 }), 0); assert.equal(R.depth(under, { ...under, id: "v", alt: 16.5, lvl: 16.5 }), 0); assert(R.depth(under, { ...under, id: "v" }) > 0.4); // (a walker under a bridge; the car and the walker on it)
const r = R.noPassThrough([{ cls: "vehicle", id: "a", ...car }, { cls: "person", id: "rider", on: "a", x: 0, y: 0, r: 0.25 }, { cls: "person", id: "p", x: 0.5, y: 0.5, r: 0.25 }, { cls: "plant", id: "g", x: 0, y: 0, r: 3 }, { cls: null, id: "new", x: 90, y: 0, r: 1 }]);
assert.deepEqual(r.by, { "no shape: new": 1, "person+vehicle": 1 }); console.log(`rules/solid ok (${n} archetypes, ${K.length} classes)`);
// a trunk drawn as long faces from the ground to the crown has its disc, a leaf card none
{ const V = [], I = [], leaf = new Set();
const prism = (x, z, r) => { const n = V.length; for (const y of [-0.5, 9]) for (const [a, b] of [[-r, -r], [r, -r], [r, r], [-r, r]]) V.push([x + a, y, z + b]); for (let k = 0; k < 4; k++) { const l = (k + 1) % 4; I.push(n + k, n + l, n + 4 + k, n + l, n + 4 + l, n + 4 + k); } };
prism(0, 0, 0.6); prism(3, -2, 0.1);
for (const v of [[-4, 0, 1], [4, 0, 1], [0, 5, 1]]) { leaf.add(V.length); I.push(V.length); V.push(v); }
const pos = { count: V.length, getX: (i) => V[i][0], getY: (i) => V[i][1], getZ: (i) => V[i][2] }, got = R.trunksOf(pos, { count: I.length, getX: (i) => I[i] }, (i) => !leaf.has(i));
assert.deepEqual(got.map((d) => d.map((v) => +v.toFixed(3))), [[0, 0, 0.6], [3, -2, 0.1]]); }
// a vehicle moved aside from a post: all the way, part of it, or not at all, by who stands beside it; out of one it is in already it may go
{ const b = { x: 2, y: 1, h: 0.66, L: 4.47, W: 2 }, by = (l, W = 0.7) => ({ x: 2 - Math.sin(0.66) * l, y: 1 + Math.cos(0.66) * l, h: 0.66, L: 1.8, W });
  assert.equal(R.slideRoom(b, -0.4, []), -0.4); assert.equal(R.slideRoom(b, -0.4, [by(1.5)]), -0.4, "who is on the other side is in nobody's way"); assert.equal(R.slideRoom(b, -0.4, [by(-1.6)]), -0.2); assert.equal(R.slideRoom(b, -0.4, [by(-1.4)]), 0); assert.equal(R.slideRoom(b, -0.4, [by(1.2)]), -0.4); }
