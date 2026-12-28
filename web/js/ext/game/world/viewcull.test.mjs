// node web/js/ext/game/world/viewcull.test.mjs: each picture gets the members that stand in it, and no other.
import assert from "node:assert/strict";
import { Matrix4, OrthographicCamera, Quaternion, Frustum, Sphere, Vector3 } from "../../../vendor/three/three.module.js";
import { ball, seen } from "./viewcull.js";

const cam = new OrthographicCamera(-10, 10, 10, -10, 1, 100); cam.updateMatrixWorld(true);
const f = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)), balls = new Float32Array(16), g = new Sphere(new Vector3(0, 1, 0), 1);
[[0, 0, -20], [30, 0, -20], [11, 0, -20], [0, 0, 20]].forEach((p, i) => ball(g, new Matrix4().compose(new Vector3(...p), new Quaternion(), new Vector3(2, 1, 1)).elements, 0, balls, 4 * i));
assert.deepEqual([...balls.slice(0, 3)], [0, 1, -20]); assert.ok(balls[3] >= 2);
const out = new Uint32Array(4), n = seen(balls, 4, f, out);
assert.deepEqual([...out.slice(0, n)], [0, 2]);
console.log("ok viewcull");
{ // (what is switched off is drawn in no picture, the camera's or a shadow's, though its ball stands in the view)
  const { BatchedMesh, BoxGeometry, MeshBasicMaterial } = await import("../../../vendor/three/three.module.js"), { byView } = await import("./viewcull.js"), m = new BatchedMesh(4, 24, 36, new MeshBasicMaterial()), id = m.addGeometry(new BoxGeometry());
  for (let i = 0; i < 4; i++) m.addInstance(id); byView(m); m.userData.balls = new Float32Array([0, 0, -20, 1, 1, 0, -20, 1, 2, 0, -20, 1, 90, 0, -20, 1]); m.userData.n = 4;
  const drawn = (how) => { m[how](null, null, ...(how === "onBeforeShadow" ? [null] : []), cam, m.geometry); return [...m._indirectTexture.image.data.slice(0, m._multiDrawCount)]; };
  for (const how of ["onBeforeRender", "onBeforeShadow"]) { m.setVisibleAt(1, true); assert.deepEqual(drawn(how), [0, 1, 2]); m.setVisibleAt(1, false); assert.deepEqual(drawn(how), [0, 2], how); }
  console.log("ok viewcull: switched off");
}
