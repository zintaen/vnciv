// node web/js/ext/game/physics/lying.test.mjs: what lies between the camera and the player shortens the arm, as a wall does
import assert from "node:assert/strict";
import { Box3, BufferAttribute, BufferGeometry, Mesh, Object3D, Quaternion, Vector3 } from "../../../vendor/three/three.module.js";
import { armShare } from "../logic.js";
import { boxOf, lieOf, lying, rubble } from "./lying.js";
const tree = new Box3(new Vector3(-0.3, 0, -0.3), new Vector3(0.3, 9, 0.3)), lies = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2), D = lieOf(tree, new Vector3(0, 1.2, -7), lies, 0); // (along z, across the arm below)
assert(D.length > 4 && D.every((d) => Math.abs(d.x) < 0.01 && d.z0 > 0.5 && d.z1 < 2), JSON.stringify(D)); assert(Math.min(...D.map((d) => d.y)) < -1 && Math.max(...D.map((d) => d.y)) > 6);
const arm = (B, o = [3, 2, 1.4], e = [-6, 0, 0.3]) => armShare(o, e, 1, B, 0.12, 1); assert(arm(D) < 0.46, `in front of it: ${arm(D)}`); assert.equal(arm(D.map((d) => ({ ...d, wall: false }))), 1, "a slim post is let stand between"); assert.equal(arm(D, [3, 2, 3]), 1, "over it");
const car = lieOf(new Box3(new Vector3(-0.9, 0, -2.2), new Vector3(0.9, 1.4, 2.2)), new Vector3(0, 0, 0), new Quaternion(), 0); // (he stands 0.1 m from its side, the camera beyond it)
assert(arm(car, [1, 0, 1.2], [-6, 0, 0.2]) < 0.05, "right beside a car: before it"); assert.equal(arm(car, [1, 0, 1.2], [6, 0, 0.2]), 1);
console.log("lying: ok");
{ const b = { half: [0.5, 0.4, 0.1], h: { p: [2, 0.4, -3], q: [0, 0, 0, 1] } }, phys = { bikes: new Map([[1, b], [2, { h: b.h }]]) }, L = rubble(phys, 2, 3.5, 0, 1); assert(L.length && L.every((q) => Math.abs(q.z1 - 0.8) < 1e-6 && Math.abs(q.y - 3) < 1e-6), "a piece of a wall as boxes"); assert.equal(rubble(phys, 9, 9, 0, 1).length + rubble(null, 0, 0, 0, 1).length, 0); }
// a packed shape (whole numbers, shrunk by the mesh's scale) is as big as it is drawn
{ const g = new BufferGeometry().setAttribute("position", new BufferAttribute(new Int16Array([-32767, 0, -32767, 32767, 32767, 32767]), 3)), hat = new Mesh(g), all = new Object3D(); hat.scale.setScalar(0.2 / 32767); hat.position.set(5, 1, 2);
  const size = (o) => boxOf(o).getSize(new Vector3()).toArray().map((v) => +v.toFixed(3)); assert.deepEqual(size(hat), [0.4, 0.2, 0.4]); const in_ = hat.clone(); all.add(in_); all.rotation.y = 1; assert.deepEqual(size(all), [0.4, 0.2, 0.4]); }
// a motorbike lying 0.8 m beside him, clear of the arm: with a wide margin too it does not call the camera to his head; across the arm it does
{ const b = { x: 1.1, y: -0.9, h: 0, L: 1, W: 1, z0: 0, z1: 1.2, wall: true }, o = [0, 0, 1], e = [5, 0, 0.4]; assert(armShare(o, e, 1, [b], 0.6, 1) > 0.9, `beside it: ${armShare(o, e, 1, [b], 0.6, 1)}`); assert(armShare(o, e, 1, [{ ...b, x: 3, y: 0 }], 0.6, 1) < 0.5); assert.equal(armShare(o, e, 1, [{ ...b, y: -0.58, x: 0.62 }], 0.12, 1), 1, "a hand from him, along the arm: beside it too"); assert(armShare(o, e, 1, [{ ...b, x: 5, y: -1 }], 0.6, 1) < 0.95, "far out the margin is whole"); }
// a parasol tipped over right beside him is no wall, a motorbike as big is one
{ const put = (kg) => { const mesh = new Object3D(); mesh.add(new Mesh(new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array([-1.1, 0, -1.1, 1.1, 1.2, 1.1, -1.1, 0, 1.1]), 3)))); mesh.position.set(1.4, 1, 0); return { mesh, moved: true, K: {}, h: { kg } }; }, sees = (kg) => armShare([0, 0, 1.4], [6, 0, 0.3], 1, lying({ bikes: new Map([[1, put(kg)]]), loose: new Map() }, 0, 0, 0, 8), 0.12, 1); assert.equal(sees(12), 1); assert(sees(120) < 0.2); }
