// A skinned figure 122 km and 300 km from the origin keeps its shape: what the graphics card is given, worked out in 32-bit floats as it does.
import test from "node:test"; import assert from "node:assert/strict";
import { Bone, BufferAttribute, BufferGeometry, Matrix4, MeshBasicMaterial, Object3D, Skeleton, SkinnedMesh, Vector3 } from "../../../vendor/three/three.module.js";
import "./afar.js";
const f = Math.fround;
/** m·v (v: 4 numbers) in 32-bit floats */
const mul = (m, v) => [0, 1, 2, 3].map((r) => f(f(f(f(m[r]) * v[0]) + f(f(m[r + 4]) * v[1])) + f(f(f(m[r + 8]) * v[2]) + f(f(m[r + 12]) * v[3]))));
function scene(x, z) {
  const root = new Object3D(); root.position.set(x, 3, z); root.rotation.y = 0.7;
  const a = new Bone(), b = new Bone(); b.position.y = 0.5; a.add(b); const raw = new Bone(); raw.raw = true; raw.matrixAutoUpdate = raw.matrixWorldAutoUpdate = false; raw.matrixWorld.set(...Array.from({ length: 16 }, (_, i) => i));
  const g = new BufferGeometry(); g.setAttribute("position", new BufferAttribute(new Float32Array([0.123, 0.777, 0.031]), 3)); g.setAttribute("skinIndex", new BufferAttribute(new Uint16Array([0, 1, 0, 0]), 4)); g.setAttribute("skinWeight", new BufferAttribute(new Float32Array([0.25, 0.75, 0, 0]), 4));
  const m = new SkinnedMesh(g, new MeshBasicMaterial()), hair = new SkinnedMesh(g, m.material); root.add(m, hair); m.add(a); root.updateMatrixWorld(true);
  const sk = new Skeleton([a, b, raw], [new Matrix4(), new Matrix4().makeTranslation(0, -0.5, 0), new Matrix4()]); m.bind(sk, new Matrix4()); hair.bind(sk, new Matrix4()); b.rotation.z = 0.4;
  const draw = (o) => { root.updateMatrixWorld(true); sk.update(); const view = new Matrix4().makeTranslation(-root.position.x, -3, -root.position.z), mv = new Matrix4().multiplyMatrices(view, o.matrixWorld).elements, v = [...g.attributes.position.array, 1], B = sk.boneMatrices, p = [0, 0, 0, 0];
    [[0, 0.25], [1, 0.75]].forEach(([i, w]) => mul(B.subarray(i * 16, i * 16 + 16), v).forEach((q, k) => { p[k] = f(p[k] + f(q * w)); })); return mul(mv, mul(o.bindMatrixInverse.elements, p)).slice(0, 3); };
  return { root, m, hair, sk, draw };
}
const gap = (p, q) => Math.max(...p.map((v, i) => Math.abs(v - q[i])));
test("the same shape at the origin, 122 km and 300 km out, for every mesh of the figure", () => {
  const home = scene(0, 0), want = home.draw(home.m); assert.equal(home.sk.near.length(), 0);
  for (const [x, z] of [[122000.37, -9000.11], [-210000.7, 215000.9]]) { const s = scene(x, z); for (const o of [s.m, s.hair]) assert.ok(gap(s.draw(o), want) < 2e-4, `${x}: ${gap(s.draw(o), want)}`); assert.deepEqual([...s.sk.boneMatrices.subarray(32, 48)], [0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15], "a bone that carries numbers keeps them"); }
});
test("it stays whole on its way, and comes home", () => {
  const s = scene(1990, 0), want = s.draw(s.m); for (const x of [2010, 3900, 4100, 60000, 900, 0]) { s.root.position.x = x; for (const o of [s.m, s.hair]) assert.ok(gap(s.draw(o), want) < 3e-4, String(x)); } assert.equal(s.sk.near.length(), 0);
});
test("the processor finds the same point as the graphics card", () => {
  const at = (x, z) => { const s = scene(x, z); s.draw(s.m); return s.m.applyBoneTransform(0, new Vector3(0.123, 0.777, 0.031)); }; assert.ok(at(122000.37, -9000.11).distanceTo(at(0, 0)) < 1e-6);
});
