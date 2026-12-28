// A wet street at night: every lamp and lit sign stands in it as a long soft streak that comes towards the eye.
import { AdditiveBlending, BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial } from "../../../vendor/three/three.module.js";
import { nearer } from "../world/veh_lights.js";

const N = 32, REACH = 70; // streaks at once; m from the eye
/** Where a light H m over the ground, D m away, stands in the ground for an eye h m up: near end, middle, far end (m from the eye; rough water draws it out). */
export const span = (D, h, H) => [2.4, 1, 0.35].map((k) => (D * h) / (h + H * k));
/** → {mesh, update(camera, k (0–1: how wet and dark), rows [[x, y, H, width, [r, g, b]]], ground(x, y))}. */
export function streaks() {
  const g = new BufferGeometry(), P = new Float32Array(N * 27), C = new Float32Array(N * 27), I = [];
  for (let n = 0; n < N; n++) for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const a = n * 9 + j * 3 + i; I.push(a, a + 1, a + 4, a, a + 4, a + 3); }
  g.setAttribute("position", new BufferAttribute(P, 3)); g.setAttribute("color", new BufferAttribute(C, 3)); g.setIndex(I);
  const mesh = new Mesh(g, new MeshBasicMaterial({ vertexColors: true, blending: AdditiveBlending, transparent: true, depthWrite: false, fog: false, side: 2, onBeforeCompile: nearer })); mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.visible = false; mesh.name = "street-streaks";
  return { mesh, update({ position: c }, k, rows, ground) {
    if (!(mesh.visible = k > 0.02 && rows.length > 0)) return;
    const near = rows.map((r) => [Math.hypot(r[0] - c.x, -r[1] - c.z), r]).filter(([D]) => D > 2 && D < REACH).sort((a, b) => a[0] - b[0]).slice(0, N), z0 = ground(c.x, -c.z), h = Math.max(0.4, c.y - z0); C.fill(0);
    near.forEach(([D, [x, y, H, w, col]], n) => {
      const ux = (x - c.x) / D, uy = (y + c.z) / D;
      span(D, h, H).forEach((t, j) => { const cos = h / Math.hypot(h, t), f = j === 1 ? k * (0.03 + 0.36 * (1 - cos) ** 3) * (1 - D / REACH) : 0;
        for (let i = 0; i < 3; i++) { const e = ((i - 1) * Math.min(w, 1.6)) / 2, X = c.x + ux * t - uy * e, Y = -c.z + uy * t + ux * e, q = (n * 9 + j * 3 + i) * 3; P[q] = X; P[q + 1] = ground(X, Y) + 0.03; P[q + 2] = -Y; if (i === 1) for (let v = 0; v < 3; v++) C[q + v] = col[v] * f; } });
    });
    g.setDrawRange(0, near.length * 24); g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true;
  } };
}
