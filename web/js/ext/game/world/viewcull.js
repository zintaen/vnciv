// A BatchedMesh draws all its members in every picture: the camera's, and each of the sun's shadow cascades. Here each picture draws only the ones that stand in it.
// Their places are kept as balls (x, y, z, r: scene metres), put in when the members are laid; nothing is uploaded but the short list of numbers three.js uploads anyway.
import { Frustum, Matrix4, Sphere } from "../../../vendor/three/three.module.js";
import { frustumOf } from "./cascades.js";

const M = new Matrix4(), F = new Frustum(), S = new Sphere(), from = (c) => F.setFromProjectionMatrix(M.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse), c.coordinateSystem, c.reversedDepth);
/** The members of balls [x, y, z, r, …] (n of them) that f sees, into out → how many. */
export function seen(balls, n, f, out) {
  let k = 0;
  for (let i = 0, o = 0; i < n; i++, o += 4) { S.center.set(balls[o], balls[o + 1], balls[o + 2]); S.radius = balls[o + 3]; if (f.intersectsSphere(S)) out[k++] = i; }
  return k;
}
/** The ball of a member: its shape's own ball g under the matrix at m[o]. */
export function ball(g, m, o, to, at) {
  const { x, y, z } = g.center, s = Math.sqrt(Math.max(m[o] ** 2 + m[o + 1] ** 2 + m[o + 2] ** 2, m[o + 4] ** 2 + m[o + 5] ** 2 + m[o + 6] ** 2, m[o + 8] ** 2 + m[o + 9] ** 2 + m[o + 10] ** 2));
  for (let k = 0; k < 3; k++) to[at + k] = m[o + k] * x + m[o + 4 + k] * y + m[o + 8 + k] * z + m[o + 12 + k];
  to[at + 3] = g.radius * s * 1.05; // (plants sway)
}
/** Makes mesh (a BatchedMesh whose members 0 … userData.n - 1 are the ones shown, each with its ball in userData.balls) draw only what each camera sees. */
export function byView(mesh) {
  const pick = (cam, geo) => {
    const { balls, n } = mesh.userData; if (!balls) return;
    const ids = mesh._indirectTexture.image.data, k = seen(balls, n, frustumOf.get(cam) || from(cam), ids), B = geo.index ? geo.index.array.BYTES_PER_ELEMENT : 1;
    let d = 0;
    for (let j = 0; j < k; j++) { const o = mesh._instanceInfo[ids[j]]; if (!o.visible) continue; const g = mesh._geometryInfo[o.geometryIndex]; mesh._multiDrawStarts[d] = g.start * B; mesh._multiDrawCounts[d] = g.count; ids[d++] = ids[j]; }
    mesh._multiDrawCount = d; mesh._indirectTexture.needsUpdate = true;
  };
  mesh.onBeforeRender = (_r, _s, cam, geo) => pick(cam, geo);
  mesh.onBeforeShadow = (_r, _o, _c, cam, geo) => pick(cam, geo);
}
