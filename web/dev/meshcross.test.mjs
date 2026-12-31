// node web/dev/meshcross.test.mjs
import assert from "node:assert/strict";
import { cross, depthOf, limbsOf } from "./meshcross.js";
import { Bone, BufferAttribute, BufferGeometry, Skeleton, SkinnedMesh, Vector3 } from "../js/vendor/three/three.module.js";
const cube = (x, y, z, h = 0.5) => { const P = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map((p) => [x + p[0] * h, y + p[1] * h, z + p[2] * h]); return Float64Array.from([0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 5, 1, 0, 4, 5, 3, 2, 6, 3, 6, 7, 1, 5, 6, 1, 6, 2, 0, 3, 7, 0, 7, 4].flatMap((i) => P[i])); };
assert.equal(cross(cube(0, 0, 0), cube(1.01, 0, 0)).n, 0, "beside one another");
assert.equal(cross(cube(0, 0, 0), cube(0.1, 1.001, 0.2)).n, 0, "one on the other");
const q = cross(cube(0, 0, 0), cube(0.3, 0.4, 0.2)); assert.ok(q.n > 4 && q.span > 0.8, "through one another");
const d = depthOf(cube(0, 0, 0), cube(0.95, 0.1, 0.07)); assert.ok(d >= 0.05 && d < 0.07, `5 cm deep, measured ${d}`);
// a figure of two limbs, one of them in the thing: that one is as deep as it is by itself, the other not at all
{ const A = cube(0, 0, 0, 0.1), B = cube(2, 0, 0, 0.1), P = Float32Array.from([...A, ...B]), n = P.length / 3, g = new BufferGeometry().setAttribute("position", new BufferAttribute(P, 3)), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4); for (let i = 0; i < n; i++) { si[i * 4] = i < n / 2 ? 0 : 1; sw[i * 4] = 1; }
  g.setAttribute("skinIndex", new BufferAttribute(si, 4)).setAttribute("skinWeight", new BufferAttribute(sw, 4)); const bones = ["thumb_2_R", "shin_L"].map((k) => Object.assign(new Bone(), { name: k })), m = new SkinnedMesh(g); m.add(...bones); m.bind(new Skeleton(bones));
  const L = limbsOf(m, Vector3), wheel = cube(0.17, 0.02, 0.01, 0.1); assert.deepEqual([...L.keys()], ["hand_R", "shin_L"]); const deep = depthOf(L.get("hand_R"), wheel); assert.ok(deep >= 0.03 && deep < 0.045, `3 cm deep, measured ${deep}`); assert.equal(depthOf(L.get("shin_L"), wheel), 0); }
console.log("meshcross: ok");
