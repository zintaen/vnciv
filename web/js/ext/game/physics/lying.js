// What was thrown about and lies in the picture: boxes for the camera's arm (logic.js armShare), which comes in front of
// it as of a wall. A long thing (a tree, a lamp) is a row of them along its longest side.
import { Box3, Matrix4, Quaternion, Vector3 } from "../../../vendor/three/three.module.js";

const boxes = new WeakMap(), M = new Matrix4(), T = new Matrix4(), B = new Box3(), C = new Vector3(), H = new Vector3(), Q = new Quaternion(), P = new Vector3();
/** The box of a mesh and what hangs on it, in its own frame, metres. */
export function boxOf(o) {
  let b = boxes.get(o); if (b) return b; b = new Box3(); o.updateWorldMatrix(true, true); const inv = new Matrix4().makeScale(...o.scale.toArray()).multiply(o.matrixWorld.clone().invert()); // (in metres: a packed shape's numbers are not, a hat was 65 km wide)
  o.traverse((m) => { const g = m.isMesh && m.geometry; if (!g?.attributes?.position) return; if (!g.boundingBox) g.computeBoundingBox(); T.multiplyMatrices(inv, m.matrixWorld); if (m.isInstancedMesh) { m.getMatrixAt(0, M); T.multiply(M); } b.union(B.copy(g.boundingBox).applyMatrix4(T)); });
  if (!b.isEmpty()) boxes.set(o, b); return b;
}
/** The boxes [{x, y, h, L, W, z0, z1, wall}] a box takes on the ground (its frame's place p and turn q; heights over g): parts of it along its longest side. Pure. */
export function lieOf(b, p, q, g) {
  b.getSize(H).multiplyScalar(0.5); b.getCenter(C); const h = H.toArray(), k = h.indexOf(Math.max(...h)), side = Math.max(0.1, ...h.filter((_, i) => i !== k)), n = Math.max(1, Math.min(8, Math.ceil(h[k] / side))), part = h.map((v, i) => (i === k ? v / n : v));
  const e = M.makeRotationFromQuaternion(q).elements, flat = (i) => part[i] * Math.hypot(e[i * 4], e[i * 4 + 2]), a = [0, 1, 2].reduce((x, i) => (flat(i) > flat(x) ? i : x), 0), way = Math.atan2(-e[a * 4 + 2], e[a * 4]), ux = Math.cos(way), uz = -Math.sin(way), c = C.toArray();
  const reach = (x, y, z) => part.reduce((s, v, i) => s + v * Math.abs(e[i * 4] * x + e[i * 4 + 1] * y + e[i * 4 + 2] * z), 0), L = 2 * reach(ux, 0, uz), W = 2 * reach(-uz, 0, ux), up = reach(0, 1, 0);
  return Array.from({ length: n }, (_, i) => { const at = [...c]; at[k] += h[k] * ((2 * i + 1) / n - 1); P.fromArray(at).applyQuaternion(q).add(p); return { x: P.x, y: -P.z, h: way, L, W, z0: P.y - up - g, z1: P.y + up - g, wall: true }; });
}
/** Those within R of (x, y), over the ground g there. What flies past is let by: the camera would jump at each; a car fills the picture, so it counts sooner. */
export function lying(phys, x, y, g, R) {
  const out = []; if (!phys?.bikes) return out; const airy = (b) => { const s = boxOf(b.mesh).getSize(H); return !b.K?.tall && b.h.kg < 5 * s.x * s.y * s.z; }, /* (a parasol, a cloth on poles: its box is nearly all air: with one tipped over beside him the camera went to his head. ponytail: left out, so for a moment the camera may look from inside its cloth; its true shape if that is ever seen) */ add = (o, p, q, moves = false) => { if (Math.hypot(p.x - x, p.z + y) > R + 9) return; for (const d of lieOf(boxOf(o), p, q, g)) if (Math.max(d.L, d.W) > 0.5 && d.z1 > 0.4 && Math.hypot(d.x - x, d.y - y) < R + d.L + d.W) { d.moves = moves; out.push(d); } };
  for (const b of phys.bikes.values()) if (b.moved && b.mesh && !airy(b) && !(b.awake && !b.heap && Math.hypot(...phys.E.velocity(b.h)) > (b.h.kg > 300 ? 8 : 2.5))) add(b.mesh, b.mesh.position, b.mesh.quaternion, b.awake || !!b.heap); // (moves: the arm swings away from it, but is not cut short at once)
  for (const [o, c] of phys.loose) if (o.mesh?.isObject3D && c.still()) add(o.mesh, o.p, o.q);
  return out;
}
/** The pieces of broken walls (breach.js) within R of (x, y), as such boxes. */
export function rubble(phys, x, y, g, R) {
  const out = []; for (const b of phys?.bikes?.values() || []) if (b.half && Math.hypot(b.h.p[0] - x, b.h.p[2] + y) < R) { const h = new Vector3(...b.half); out.push(...lieOf(new Box3(h.clone().negate(), h), new Vector3(...b.h.p), new Quaternion(...b.h.q), g)); }
  return out;
}
