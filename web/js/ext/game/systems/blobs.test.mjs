// The contact shades (blobs.js): a footprint is what reaches the ground, turned and scaled with its thing; none in the air.
import test from "node:test";
import assert from "node:assert/strict";
import { BoxGeometry, Matrix4, Quaternion, Vector3, Euler } from "../../../vendor/three/three.module.js";
import { darkness, fades, footOf, footprint } from "./blobs.js";

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-3, `${a} is not ${b}`), m = (x, y, z, e = [0, 0, 0], s = 1) => new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(...e)), new Vector3(s, s, s)).elements;
test("a sign's shade is its post's, not its plate's", () => {
  const f = footOf([[new BoxGeometry(0.1, 3, 0.1).translate(0, 1.5, 0), null], [new BoxGeometry(2, 0.5, 0.05), new Matrix4().makeTranslation(0, 2.7, 0)]]);
  near(f.low[2], 0.05); near(f.low[3], 0.05); near(f.foot, 0); near(f.half[0], 1);
});
test("it turns, grows and stands with its thing, and a fallen one has its length on the ground", () => {
  const f = footOf([[new BoxGeometry(1.8, 1.4, 4.4).translate(0, 0.7, 0), null]]), p = footprint(f, m(10, 2, -5, [0, Math.PI / 2, 0], 2), 0, []);
  near(p[0], 10); near(p[1], -5); near(p[2], 2); near(Math.abs(p[4]), 1); near(p[5], 1.8); near(p[6], 4.4);
  const post = footOf([[new BoxGeometry(0.2, 6, 0.2).translate(0, 3, 0), null]]), q = footprint(post, m(0, 0.1, 0, [0, 0, -Math.PI / 2]), 0, []);
  near(q[0], 3); near(q[2], 0); near(q[5], 3); near(q[6], 0.1);
  assert.equal(footprint(f, new Array(16).fill(0), 0, []), null); // (taken out of its row: scaled to nothing)
});
test("dark on the ground, darker under a car than under a stool, nothing in the air", () => {
  assert.ok(darkness(0.9, 2.2, 0) > darkness(0.2, 0.2, 0)); assert.equal(darkness(0.9, 2.2, 0.6), 0); assert.ok(darkness(0.9, 2.2, 0.4) < darkness(0.9, 2.2, 0.1) );
});
test("a post that fades between the camera and the player takes its shade along, one beside or behind them keeps it", async () => {
  const { seeGone, seeOf, SEE_R, SEE_SLIM, SEE_TREE } = await import("../world/materials.js"), eye = new Vector3(0, 3, 0), me = new Vector3(0, 1, -7), at = (x, z, r = SEE_R, y = 0) => seeGone(x, y, z, r, eye, me);
  assert.equal(at(0.3, -3), 1); assert.equal(at(3, -3), 0); assert.equal(at(0, -8), 0); assert.equal(at(0, -3, SEE_R, -20), 0, "seen from the air it stays"); assert.ok(at(1.2, -3, SEE_SLIM) === 0 && at(1.2, -3) === 1);
  assert.equal(fades({ name: "sign_p102", see: 2 }), SEE_SLIM); assert.equal(fades({ name: "parasol", see: 1 }), SEE_R); assert.equal(fades({ name: "stool", see: false }), null); assert.equal(fades({ cls: "trunk", name: "tree" }), SEE_TREE);
  assert.equal(seeOf({ userData: {} }), null); assert.equal(seeOf([{ userData: { gm: { see: {}, slim: true } } }]), SEE_SLIM);
});
