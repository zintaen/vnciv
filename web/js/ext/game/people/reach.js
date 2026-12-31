// A hand sent to a place (Mover, move.js): shoulder blade, shoulder, elbow and wrist go as far as limits.js lets them, the trunk helps only for what is left, and where that ends the hand stays short.
// How stout somebody is comes in by the body itself: its own trunk, sliced, is what the arm cannot enter. ponytail: solved by trial (about 1 ms a frame): for single poses and clips made ready, not for a crowd's every frame.
import { Quaternion, Vector3 } from "../../../vendor/three/three.module.js";
import { least, within } from "./limits.js";

const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z), Q = () => new Quaternion(), D = Math.PI / 180, X = V(1), Y = V(0, 1), Z = V(0, 0, 1), A = 48, ROW = 0.02, a = V(), b = V(), q = Q();
const ARM = /arm|elbow|hand|thumb|index|middle|ring|pinky|clavicle/, SOFT = 0.012; // (m flesh gives way under an arm that is pressed on: our estimate)
// how far each may go (degrees), and what a degree costs beside a centimetre missed: the trunk is asked last. The first five: trunk turned, bent sideways; shoulder blade up, forward [E]; then the arm's own, held by limits.js
const FREE = [[25, 0.04], [12, 0.05], [22, 0.02], [20, 0.02], [180, 0.0006], [180, 0.0006], [180, 0.0015], [180, 0.0008], [180, 0.002], [180, 0.004], [180, 0.004]];

/** The trunk of a mover's body as slices: radius by height over the hips' joint and by angle; r: how thick the upper arm, forearm and hand are. */
export function trunk(m) {
  const { D: B0, B } = m, I = B0.bone, J = B.J, h = J.hips, n = Math.ceil((J.neck.y - h.y + 0.2) / ROW), R = new Float32Array(n * A), name = (i) => B0.bones[B0.ji[i * 4]][0], thick = (o, e, re) => { const d = b.copy(e).sub(o), l = d.length(), l_ = []; d.divideScalar(l); for (let i = 0; i < B0.nb; i++) if (re.test(name(i)) && B.V[i * 3] > 0) { a.fromArray(B.V, i * 3).sub(o); const t = a.dot(d); if (t > 0.3 * l && t < 0.7 * l) l_.push(Math.sqrt(a.lengthSq() - t * t)); } return l_.sort((x, y) => x - y)[l_.length >> 1]; };
  for (let i = 0; i < B0.nb; i++) if (!ARM.test(name(i)) && !/head|jaw|shin|foot|toes/.test(name(i))) { const x = B.V[i * 3], z = B.V[i * 3 + 2] - h.z, k = Math.round((B.V[i * 3 + 1] - h.y + 0.2) / ROW), t = Math.round((Math.atan2(x, z) / (2 * Math.PI)) * A + A) % A; if (k >= 0 && k < n) for (let u = -1; u < 2; u++) { const e = k * A + ((t + u + A) % A); R[e] = Math.max(R[e], Math.hypot(x, z)); } }
  for (let it = 0; it < 12; it++) { const o = R.slice(); for (let e = 0; e < R.length; e++) if (!o[e]) { const k = (e / A) | 0, t = e % A, l = [o[k * A + ((t + 1) % A)], o[k * A + ((t + A - 1) % A)], o[e - A], o[e + A]].filter(Boolean); if (l.length > 1) R[e] = l.reduce((x, y) => x + y) / l.length; } } // (no holes where the mesh has no point)
  return { R, n, r: [thick(J.upperarm_L.clone(), J.forearm_L.clone(), /upperarm/), thick(J.forearm_L.clone(), J.hand_L.clone(), /forearm/), 0.014 * (B.H / 1.6)] };
}

// where a search begins when nobody says: hanging, before the chest, up at the face, out to the side, behind the back low and high
const STARTS = [[0, 0, 0, 0, 0, 12, 0, 12, 0, 0, 0], [0, 0, 0, 0, 40, 0, -30, 80, 0, 0, 0], [0, 0, 8, 0, 70, 20, -20, 130, 0, 0, 0], [0, 0, 8, 0, 20, 90, 0, 10, 0, 0, 0], [0, 0, 0, 5, -38, -5, -65, 50, -40, 0, 0], [0, 0, 10, 5, -40, -12, -78, 100, -50, 0, 0]];
/** Sends the hand of a side ("L" | "R") to `to` (V, in the hips' frame from the hips' joint: x left, y up, z ahead), the pose of m as it stands being the rest. g: trunk(m); p: the last answer, to go on from; more: how supple beyond an average person (degrees); wrist: how dear a bent wrist is.
 *  → { p, miss (m the hand stays short), deep (m the arm is pressed into the body), at (the hand's middle) }. Sets m.L and m.W. */
export function reach(m, side, to, g, p, more = 0, wrist = 1) {
  if (!p) { let o; for (const q of STARTS) { const e = reach(m, side, to, g, q, more, wrist); if (!o || e.cost < o.cost) o = e; } return reach(m, side, to, g, o.p, more, wrist); }
  const I = m.D.bone, off = m.B.rig.off, s = side === "L" ? 1 : -1, ids = ["spine", "spine1", "spine2", "spine3"].map((n) => I[n]), [cl, ua, fa, hd] = ["clavicle", "upperarm", "forearm", "hand"].map((n) => I[`${n}_${side}`]), mid = V(0, -0.055 * (m.B.H / 1.6), 0);
  const K = ["upperarm", "forearm", "hand"].map((k) => [{ quaternion: Q() }, k, k, s]), C = { quaternion: Q() }, S = Q(), P = [V(), V(), V(), V(), V()], W = [Q(), Q(), Q()];
  const pose = (p) => { // the arm from the hips on; every trial is a pose within the limits
    const c = p.map((x, i) => Math.max(-FREE[i][0], Math.min(FREE[i][0], x))); S.setFromAxisAngle(Y, (c[0] * D) / 4).multiply(q.setFromAxisAngle(Z, (c[1] * D) / 4)); const T = V(), w = Q();
    for (const i of ids) { T.add(a.copy(off[i]).applyQuaternion(w)); w.multiply(S); } T.add(a.copy(off[cl]).applyQuaternion(w)); C.quaternion.setFromAxisAngle(Z, s * c[2] * D).multiply(q.setFromAxisAngle(Y, -s * c[3] * D)); w.multiply(C.quaternion);
    const set = (o, f, u, t) => { const l = Math.hypot(f, u) * D, k = l > 1e-9 ? Math.sin(l / 2) / l : 0; o.set(-f * D * k, 0, u * D * k * s, Math.cos(l / 2)).multiply(q.setFromAxisAngle(Y, t * D * s)); }; set(K[0][0].quaternion, c[4], c[5], c[6]); set(K[1][0].quaternion, c[7], 0, c[8]); set(K[2][0].quaternion, c[9], c[10], 0); within(K, [], undefined, more);
    [ua, fa, hd].forEach((i, k) => { T.add(a.copy(off[i]).applyQuaternion(w)); P[k].copy(T); w.multiply(K[k][0].quaternion); W[k].copy(w); }); P[3].copy(mid).applyQuaternion(w).add(T); P[4].copy(mid).multiplyScalar(2.6).applyQuaternion(w).add(T); return c; };
  const into = (v, r) => { const y = (v.y + 0.2) / ROW, k = Math.floor(y); if (k < 0 || k >= g.n - 1) return 0; const t = ((Math.atan2(v.x, v.z) / (2 * Math.PI) + 1) % 1) * A, i = Math.floor(t), f = t - i, u = y - k, at = (k, i) => g.R[k * A + (i % A)], R = (at(k, i) * (1 - f) + at(k, i + 1) * f) * (1 - u) + (at(k + 1, i) * (1 - f) + at(k + 1, i + 1) * f) * u; return R ? R + r - Math.hypot(v.x, v.z) : 0; };
  const deep = () => { const d = []; for (let i = 0; i < 9; i++) { const k = i < 3 ? 0 : i < 6 ? 1 : 2, f = k === 0 ? 0.55 + 0.2 * i : k === 1 ? (i - 2) / 4 + 0.05 : (i - 5) / 3; a.copy(P[k]).lerp(k === 2 ? P[4] : P[k + 1], f); d.push(Math.max(0, into(a, g.r[k]))); } return d; };
  const cost = (p) => { const c = pose(p), e = P[3].clone().sub(to).multiplyScalar(100); return [e.x, e.y, e.z, ...deep().map((x) => 100 * Math.max(0, x - SOFT) * 4), ...c.map((x, i) => x * FREE[i][1] * (i > 8 ? wrist : 1)), ...p.map((x, i) => (x - c[i]) * 0.05)]; };
  let F; [p, F] = least(cost, p, 40, 12);
  pose(p); const h = m.L; for (const i of ids) h[i].copy(S); h[cl].copy(C.quaternion); [ua, fa, hd].forEach((i, k) => h[i].copy(K[k][0].quaternion)); return { p, cost: F, miss: P[3].distanceTo(to), deep: Math.max(...deep()), at: P[3].clone(), elbow: P[1].clone(), tip: P[4].clone() };
}
/** Puts what reach set into the figure (after m.update). */
export function show(m) { const i = m.D.bone.spine; m.W[i].copy(m.W[m.D.parent[i]]).multiply(m.L[i]); m.chain(i); m.helpers(); m.write(); }
const FLAT = 30; // (a hand at rest lies along the back: the wrist bends only for what is left)
/** A hand led behind the back and up it as high as it gets: → (u 0..1) sets the pose, the answer of reach. s: "L" | "R". */
export function behind(m, side, g) {
  const s = side === "L" ? 1 : -1, N = m.B.J.neck.y - m.B.J.hips.y, o = new Vector3(), way = (u) => { const w = Math.min(1, u * 2), y = u < 0.5 ? -0.1 + 0.16 * w : 0.06 + (0.95 * N - 0.06) * (u * 2 - 1), k = Math.max(0, Math.min(g.n - 1, Math.round((y + 0.2) / ROW))), t = Math.PI * (0.5 + 0.49 * w), r = g.R[k * A + (Math.round((t / (2 * Math.PI)) * A) % A)] + 0.02 + 0.09 * (1 - w); return o.set(s * r * Math.sin(t), y, r * Math.cos(t)); };
  const top = reach(m, side, way(1), g, STARTS[5], 0, FLAT), high = top.at.y, K = [[0, STARTS[0]], [0.5, reach(m, side, way(0.5), g, STARTS[4], 0, FLAT).p], [1, top.p]]; // (as high as it gets, and there it stops)
  return (u) => { const i = u < 0.5 ? 0 : 1, f = (u - K[i][0]) * 2, to = way(u); if (u > 0.5) { to.copy(way(1)); to.y = 0.06 + (high - 0.06) * (u * 2 - 1); const k = Math.max(0, Math.min(g.n - 1, Math.round((to.y + 0.2) / ROW))); to.z = -(g.R[k * A + A / 2] + 0.02); } return reach(m, side, to, g, K[i][1].map((x, j) => x + (K[i + 1][1][j] - x) * f), 0, FLAT); };
}
