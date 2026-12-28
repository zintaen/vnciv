// Shoes and sandals: level by level a tape round the foot (as cloth.js has it round the body), a toe box over the toes, a sole under all. They ride the foot's and the toes' own bones.
import { BufferAttribute, Vector3 } from "../../../vendor/three/three.module.js";
import { bent, geo, normals } from "./body.js";

const K = 40, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), ss = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
/** Sole under the bare foot, m on a person of 1.6 m: a figure in shoes stands that much higher. */
export const SOLE = { shoes: 0.02, sandals: 0.014 };
const HIGH = 0.078; // how high a shoe reaches at the ankle

export function shoes(D, B, kind) {
  const S = B.H / 1.6, sole = SOLE[kind] * S, open = kind === "sandals", V = B.V, P = [], I = [], ji = [], jw = [], uv = [], fold = [];
  for (const [s, sg] of [["L", 1], ["R", -1]]) {
    const an = D.bone[`foot_${s}`], to = D.bone[`toes_${s}`], A = B.J[`foot_${s}`], q = B.rig.rot[an], inv = q.clone().invert(), pts = [], v = new Vector3(), c0 = P.length;
    for (let i = 0; i < D.nb; i++) if ((D.ji[i * 4] === an || D.ji[i * 4] === to || V[i * 3 + 1] < A.y) && V[i * 3] * sg > 0 && V[i * 3 + 1] < 0.12 * S) { v.fromArray(V, i * 3).sub(A).applyQuaternion(inv); pts.push([v.x, V[i * 3 + 1], v.z]); }
    let z0 = 9, z1 = -9; for (const [, y, z] of pts) if (y < 0.04 * S) { z0 = Math.min(z0, z); z1 = Math.max(z1, z); } const zm = z0 + (z1 - z0) * 0.42, L = z1 - z0, dir = Array.from({ length: K }, (_, k) => [Math.sin((k / K) * 2 * Math.PI), Math.cos((k / K) * 2 * Math.PI)]);
    const hull = (y, d) => dir.map(([a, b]) => { let h = -9; for (const p of pts) if (Math.abs(p[1] - y) < d) h = Math.max(h, p[0] * a + (p[2] - zm) * b); return h; }), whole = dir.map(([a, b]) => { let h = -9; for (const p of pts) if (p[1] < 0.03 * S) h = Math.max(h, p[0] * a + (p[2] - zm) * b); return h; });
    const line = (h) => dir.map(([a, b], k) => { const d = ((h[(k + 1) % K] - h[(k + K - 1) % K]) * K) / (4 * Math.PI); return [h[k] * a + d * b, h[k] * b - d * a]; }), calm = (h, n) => { for (; n--; ) h = h.map((x, k) => (2 * x + h[(k + 1) % K] + h[(k + K - 1) % K]) / 4); return h; }, base = calm(whole.map((x) => x + 0.003 * S), 2);
    const rows = [[-sole, base.map((x) => x - 0.001 * S)], [-sole + 0.002, base.map((x) => x + 0.003 * S)], [0.002 * S, base.map((x) => x + 0.003 * S)], [0.0025 * S, base]], n = 11; let was = base; const slope = (k) => 0.35 + 1.9 * ss(dir[k][1] * 1.3); // (the instep comes back quickly, heel and sides stand up)
    for (let r = 1; r <= n; r++) { const u = r / n, y = 0.003 * S + (HIGH - 0.003) * S * u, dy = (HIGH * S) / n, t = y / (0.036 * S), box = t < 1 ? base.map((x) => x - 0.011 * S * (1 - Math.sqrt(1 - t * t)) - 0.001 * S) : was.map((x, k) => x - slope(k) * dy), own = hull(y, 0.006 * S); const h = calm(box.map((x, k) => Math.min(was[k], Math.max(own[k] + 0.004 * S, x))), 1); rows.push([y, (was = h)]); }
    rows.push([HIGH * S - 0.004 * S, was.map((x) => x - 0.005 * S)]); // (the turned-in rim)
    rows.forEach(([y, h], r) => line(h).forEach(([x, z], k) => { let Y = y; if (r > 3) { const f = (z + zm - z0) / L; Y = y * (1 + 0.12 * ss((0.2 - f) / 0.25)) - 0.012 * S * ss((r - 6) / 6) * ss(1 - Math.abs(f - 0.3) / 0.16); } /* (cut lower under the ankle bone, higher at the heel) */ v.set(x, 0, z + zm).applyQuaternion(q); P.push(v.x + A.x, Y, v.z + A.z); const w = Math.round(255 * ss((z + zm - (B.rig.off[to].clone().applyQuaternion(q).applyQuaternion(inv).z - 0.006 * S)) / (0.03 * S) + 0.5)); ji.push(an, to, 0, 0); jw.push(255 - w, w, 0, 0); uv.push((k / K) * 0.12, y / 2.2); fold.push(open ? -clamp((z + zm - z0) / L, 0.001, 1) : 0, 0); }));
    const i0 = c0 / 3;
    for (let r = 0; r + 1 < rows.length; r++) for (let k = 0; k < K; k++) { const a = i0 + r * K + k, b = i0 + r * K + ((k + 1) % K), c = b + K, d = a + K; I.push(a, b, c, a, c, d); }
    const cap = (r, up) => { for (let k = 1; k + 1 < K; k++) up ? I.push(i0 + r * K, i0 + r * K + k, i0 + r * K + k + 1) : I.push(i0 + r * K, i0 + r * K + k + 1, i0 + r * K + k); }; cap(0, false); if (open) cap(3, true);
  }
  const X = Float32Array.from(P), n = X.length / 3, idx = new Uint16Array(I), g = bent(geo(X, normals(X, idx), idx, new Uint8Array(ji), new Uint8Array(jw), Float32Array.from(uv)), new Int16Array(n * 12), new Uint8Array(n), new Uint8Array(n));
  g.setAttribute("fold", new BufferAttribute(Float32Array.from(fold), 2)); // (sandals: how far along the foot, below nought; figure.js cuts the strap out of it)
  return { name: kind, geo: g, sole, depth: (i) => (!open && V[i * 3 + 1] < HIGH * S * 1.2 && /foot|toes|shin/.test(D.bones[D.ji[i * 4]][0]) ? (HIGH * S - 0.006 * S - V[i * 3 + 1]) / S + 0.012 : -1) };
}
