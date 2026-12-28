// node web/js/ext/game/world/cascades.test.mjs: the sun's cascades by turns.
import assert from "node:assert/strict";
import { BoxGeometry, DoubleSide, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera, Sphere, Vector3 } from "../../../vendor/three/three.module.js";
import { SunLight } from "../../../vendor/three/addons/lights/SunLight.js";
import { byMember, byTurns, joinParts, lift, slice, trim } from "./cascades.js";

const sun = new SunLight(), sh = sun.shadow, cam = new PerspectiveCamera(60, 1.6, 0.1, 1000); sun.position.set(0.3, 0.8, 0.2); sun.updateMatrixWorld(); sh.camera.far = 170; sh.mapSize.set(1024, 1024);
const turn = byTurns(sh), pass = (all) => { turn(all); const n = sh.getViewportCount(); cam.updateMatrixWorld(); sh.updateMatrices(sun, cam); assert.equal(sh.getViewportCount(), 3, "the lights always get all three"); return n; };
assert.equal(pass(true), 3); sh.map = { scissor: { set(...v) { this.v = v; } }, width: 3072, height: 1024 };
const far = sh.getMatrix(2).clone(), near = sh.getMatrix(0).clone(); cam.position.x = 0.4;
assert.equal(pass(), 2); assert.ok(sh.map.scissorTest); assert.equal(sh.map.scissor.v[2], 2048);
assert.ok(sh.getMatrix(2).equals(far), "the far one keeps its place until it is drawn"); assert.ok(!sh.getMatrix(0).equals(near));
assert.equal(pass(), 3); assert.ok(!sh.map.scissorTest && !sh.getMatrix(2).equals(far)); assert.equal(pass(), 2); assert.equal(pass(true), 3, "a cut draws them all");
const at = (i, r) => sh.getFrustum(i).intersectsSphere(new Sphere(new Vector3(0, 0, [-5, -45, -110][i]), r)); assert.ok(at(0, 0.1)); assert.ok(!at(2, 0.3) && at(2, 1.2) && at(2, 6) && at(1, 1));
{ // (a cascade takes every caster whose shade falls in its part of the view, and leaves out the rest)
  const cam = new PerspectiveCamera(55, 16 / 9, 0.5, 500); cam.position.set(0, 3, 0); cam.lookAt(0, 0, -15); cam.updateMatrixWorld(true);
  const dir = new Vector3(1, -1, 0.3).normalize(), sun = new OrthographicCamera(); sun.position.copy(dir).multiplyScalar(-300); sun.lookAt(0, 0, 0); sun.updateMatrixWorld(true);
  const sees = slice(cam, 20, 80, sun, -5), v = new Vector3(), q = new Vector3(); let kept = 0, all = 0;
  for (let i = 0; i < 4000; i++) {
    const r = (k) => ((Math.sin(i * k) * 43758.5453) % 1 + 1) % 1, c = new Vector3(r(1.1) * 400 - 200, r(2.3) * 40, r(3.7) * 400 - 200), R = 0.3 + r(5.9) * 3;
    let shade = false; // (its shade, followed down to the ground: is a point of it in the view, 20 to 80 m off?)
    for (let t = 0; t < 80 && !shade; t += 0.5) { v.copy(c).addScaledVector(dir, t); if (v.y < -5) break; const d = -q.copy(v).applyMatrix4(cam.matrixWorldInverse).z; q.copy(v).project(cam); shade = d > 20 && d < 80 && Math.abs(q.x) < 1 && Math.abs(q.y) < 1; }
    const k = sees(c, R); if (shade) assert.ok(k, `caster ${i} lost its shade`); kept += +k; all++;
  }
  assert.ok(kept < all * 0.45, `${kept} of ${all} kept`);
}
{ // (copies: the last ones that no one sees are left off, and are back before the camera's picture)
  const m = byMember(new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 4)); [1, 2, 9, 30].forEach((x, i) => m.setMatrixAt(i, new Matrix4().makeTranslation(x, 0, 0)));
  const f = (R) => ({ intersectsSphere: (s) => s.center.x - s.radius < R }); assert.ok(trim(m, f(5))); assert.equal(m.count, 2); assert.ok(trim(m, f(12))); assert.equal(m.count, 3, "each cascade starts from all of them"); assert.ok(!trim(m, f(-5))); lift();
  const kept = m.instanceMatrix.array; m.instanceMatrix.array = null; assert.ok(trim(m, f(5))); assert.equal(m.count, 4, "places let go once on the GPU: all of them, no error"); lift(); m.instanceMatrix.array = kept; assert.equal(m.count, 4); assert.ok(m.intersectsFrustum(f(5)) && !m.intersectsFrustum(f(-5)));
}
{ // (parts that show the same side are one draw; a leaf with holes keeps its own)
  const g = new BoxGeometry(), M = [0, 0, 0, 0, 0, 0].map((_, i) => new MeshBasicMaterial(i === 3 ? { side: DoubleSide } : i === 5 ? { alphaTest: 0.5 } : {})), o = new Mesh(g, M), was = g.groups;
  joinParts(o); joinParts(o); assert.deepEqual(g.groups.map((q) => [q.start, q.count]), [[0, 18], [18, 6], [24, 6], [30, 6]]); assert.equal(o.material[g.groups[3].materialIndex], M[5]); assert.equal(o.material[g.groups[1].materialIndex].side, DoubleSide); lift(); assert.ok(o.material === M && g.groups === was);
}
{ // (what is switched off throws no shade: a copy made nothing, a part whose material is hidden, a mesh of none)
  const m = byMember(new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 2)), f = { intersectsSphere: () => true }; m.setMatrixAt(0, new Matrix4()); m.setMatrixAt(1, new Matrix4().makeScale(0, 0, 0)); assert.ok(trim(m, f)); assert.equal(m.count, 1); lift();
  m.setMatrixAt(0, new Matrix4().makeScale(0, 0, 0)); assert.ok(!m.intersectsFrustum(f) && !trim(m, f)); lift(); m.count = 0; assert.ok(!m.intersectsFrustum(f) && !trim(m, f)); lift(); assert.equal(m.count, 0);
  const g = new BoxGeometry(), M = [0, 1, 2, 3, 4, 5].map((i) => new MeshBasicMaterial({ visible: i !== 2 })), o = new Mesh(g, M); joinParts(o); assert.deepEqual(g.groups.map((q) => [q.start, q.count]), [[0, 12], [18, 18]]); M[2].visible = true; lift(); joinParts(o); assert.deepEqual(g.groups.map((q) => [q.start, q.count]), [[0, 36]], "shown again, it is back"); lift();
}
sh.map = null; sh.dispose(); assert(!sh._frustums.some((f) => Object.hasOwn(f, "intersectsObject") || Object.hasOwn(f, "intersectsSphere")), "a sun that is gone leaves nothing of its world in them");
console.log("ok cascades");
