// Into a car by one of its doors, and out of it again: where the hips, hands and feet of whoever does it are from moment to moment, and how far the
// door stands open, which follows the hand. Driver or passenger, left or right: the frame is mirrored to the side of the door (people/mount.js: x towards
// them, y up from the road, z forward, m). The way out is the way in backwards. Order and bearing are what people do at a front door: beside its rear
// edge, pull, round the edge into the gap, bend down, the near leg and the head in, sit, the other leg in, pull it shut. The times are ours, by eye.
// Nothing of them may go through the leaf, the wheel or the door's frame: what the keys bring too near is turned or moved away from it (`clear`).
// pose.js (poseMount) sets the bones, drive/doors.js says which door and how far it opens, features/living.js who and when.
import { Matrix4, Quaternion, Vector3 } from "../../../vendor/three/three.module.js";
import { Mount, track } from "./mount.js";
import { way } from "../drive/doors.js";
import { WAYS } from "./ways.js";

const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), ss = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }, mix = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k);
const v = new Vector3(), q = new Matrix4(), HIP = 0.8, ANKLE = 0.0647, LEG = [0.3733, 0.3747], ARM = [0.2284, 0.2965]; // (people/mount.js; ARM: to the palm)
const THIGH = 0.085, KNEE = 0.07, SHIN = 0.06, ELBOW = 0.065, HEAD = 0.115; // half as thick as they are, dressed, at scale 1
/** Where the hips go through the door and how the back bends meanwhile, for a model that has no row of its own in people/ways.js. */
export const WAY = [0.3, 0.3, 0.6, 1.1, 0.6, 1, 0.07, 1.8, 0.35, 0.14, 0.08, 0.5, -0.14, 0.12, 0, 0.07, 0.15, 0.3, 0.21, 0];
const LAST = 3.95; // s, the last key; a long door or a step up takes longer (Board.clock)

/** In a car's seat the elbows hang beside the ribs and the hands lie before the body, not out in the door: the clip's arms bent anew, key by key; the hands keep their turn. [l1, l2]: upper arm, forearm. */
export function elbowsIn(clip, [l1, l2], most = 0.172) {
  const of = (n) => clip.tracks.find((k) => k.name === `${n}.quaternion`), at = (k, i, o) => o.fromArray(k.values, (k.values.length > 8 ? i : 0) * 4), Q = [0, 1, 2, 3, 4].map(() => new Quaternion()), [u, f, h, w, B] = Q, S = new Vector3(), E = new Vector3(), H = new Vector3(), pole = new Vector3(), X = new Vector3(), Z = new Vector3(), M = new Matrix4();
  for (const [sd, x0] of [["L", 0.16], ["R", -0.16]]) {
    const U = of(`upperarm_${sd}`), F = of(`forearm_${sd}`), A = of(`hand_${sd}`), s = Math.sign(x0), n = U.times.length, hands = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      at(U, i, u); at(F, i, f); at(A, i, h); w.copy(u).multiply(f).multiply(h); H.set(0, -l2, 0).applyQuaternion(f).add(S.set(0, -l1, 0)).applyQuaternion(u); H.x = s * Math.min(s * H.x, most - s * x0); // (from the shoulder to the wrist)
      const d = Math.min(H.length(), (l1 + l2) * 0.999), a = (l1 * l1 + d * d - l2 * l2) / (2 * d); Z.copy(H).normalize(); pole.set(s * 0.12, -1, -0.2).addScaledVector(Z, -Z.dot(pole)).normalize(); E.copy(Z).multiplyScalar(a).addScaledVector(pole, Math.sqrt(Math.max(0, l1 * l1 - a * a)));
      S.copy(E).normalize().negate(); H.setLength(d).sub(E).normalize(); Z.copy(H).addScaledVector(S, -H.dot(S)).normalize(); X.crossVectors(S, Z); B.setFromRotationMatrix(M.makeBasis(X, S, Z)); const bend = Math.acos(clamp(-H.dot(S), -1, 1));
      B.toArray(U.values, i * 4); f.setFromAxisAngle(X.set(1, 0, 0), -bend).toArray(F.values, i * 4); B.multiply(f).invert().multiply(w).toArray(hands, i * 4);
    }
    A.times = U.times; A.values = hands;
  }
  return clip;
}

export class Board extends Mount {
  /** D: the door {x, z, len, a, y0, y1, thick, low} (chars.js doors, drive/doors.js); share: how far it opens there; S: the hips in the seat [x, y, z], the car's frame; wheel: they drive; out: from the seat to beside the door; the rest: people/mount.js */
  constructor({ D, S, share = 1, wheel = true, out = false, car = null, ...o }) {
    const side = Math.sign(D.x) || 1; super({ ...o, side, B: { stand: null }, from: o.from || { x: o.p.x, y: o.p.y } });
    const k = this.k, W = way(D, S, share, k), S1 = [S[0] * side, S[1], S[2]], floor = S1[1] - 0.145, up = S1[1] + 0.12 > 0.88 * k ? 0.45 * floor : 0; // (floor: the foot's joint in the seat; up: the step under a high cab's sill, no lower seat needs it)
    Object.assign(this, { tune: WAYS[car]?.split(" ").map((n) => n / 100) || WAY, D, S: S1, share, wheel, out, s: 0, W, floor, up, hx: Math.abs(D.x), belt: D.y0 + 0.62 * (D.y1 - D.y0), sill: D.y0 + 0.02 /* (so in 256 models: the leaf's lower edge) */, phase: out ? "out" : "in", el: 0 });
    const long = Math.max(1, (W.gap[1] - this.start[2]) / 0.55), climb = up ? 0.45 : 0.05; this.hops = long > 1.35 ? 2 : 1;
    this.clock = [[0, 0], [0.95, 0.95], [0.95 + 0.5 * long, 1.45], [0.95 + 0.5 * long + climb, 1.5], [0.95 + 0.5 * long + climb + LAST - 1.5, LAST]]; this.end = this.clock[4][0]; // (s → the keys' time)
    this.was = out ? null : this.P; if (out) this.P = this.pose(this.end); // (out of it they end as they stood before it)
  }
  /** A place of the frame → the scene: the car's own matrix M, so that it goes with a car that stands on a slope. */
  at([x, y, z], o = new Vector3()) { return this.M ? o.set(x * this.side, y, z).applyMatrix4(this.M) : super.at([x, y, z], o); }
  local(x, y) { if (!this.M) return super.local(x, y); v.set(x, this.base, -y).applyMatrix4(q.copy(this.M).invert()); return [v.x * this.side, 0, v.z]; }
  road(x, z) { this.at([x, 0, z], v); return this.ground(v.x, -v.z) - v.y; }
  /** As people/mount.js, with the back bent sideways as well (P.tilt: rad, out of the car). */
  joint(P, a, up) { const r = P.tilt || 0, roll = ([x, y, z], g) => [x * Math.cos(g) + y * Math.sin(g), y * Math.cos(g) - x * Math.sin(g), z]; return r ? super.joint(P, roll(a, r * 0.25), up && roll(up, r)) : super.joint(P, a, up); }
  /** Beside the door's rear edge, out of the way of the leaf as it swings. */
  get start() { const { D, k } = this, r = Math.hypot(D.len, D.thick) + 0.3 * k; return [Math.abs(D.x) + 0.42, 0, D.z - Math.sqrt(r * r - 0.42 ** 2)]; }
  /** A place on the leaf as it stands open by s: the share q of its reach, y over the road, off m outside of its skin (below 0: inside). */
  leaf(s, q, y, off = 0) { const { D } = this, a = Math.abs(D.a) * s, c = Math.cos(a), n = Math.sin(a); return [Math.abs(D.x) + D.len * q * n + off * c, y, D.z - D.len * q * c + off * n]; }
  /** The forearm folded before the body: nothing of the arm beside it. */
  fold(s, P) { return this.joint(P, [0, 0.147, -0.015], [-0.02 * s, 0.08, 0.23]); }
  step(dt) {
    if (this.done) return this.P; this.el += dt * this.rate; const t = Math.min(this.el, this.end); if (t >= this.end) this.done = true;
    return (this.P = this.pose(this.out ? this.end - t : t));
  }

  /** How deep a ball of r about a place is in the open leaf, taken as a wall without an end (they are in the gap, so it is before them), in the wheel's rim, in the door's frame or in the road (m; below 0: clear). */
  wall([x, y, z], r) { const { D, hx } = this, a = Math.abs(D.a) * this.s; return ((x - hx) * Math.cos(a) + (z - D.z) * Math.sin(a) + D.low + (D.thick - D.low) * ss((y + r - this.belt) / 0.12) + r) * clamp((D.y1 + r - y) / 0.12, 0, 1); }
  hit(p, r) {
    const { D, S, hx } = this, [x, y, z] = p; let d = Math.max(this.gapped ? this.wall(p, r) : -1, r - y);
    if (this.wheel) { const c = 0.42, s = 0.91, Y = y - S[1] - 0.27, Z = z - S[2] - 0.33, u = Y * s + Z * c, w = Z * s - Y * c; d = Math.max(d, r + 0.015 - Math.hypot(Math.hypot(x - S[0], u) - 0.185, w)); } // (leaning back 25°; where it is in nearly every model: tools/blender/vehicles/fit.py)
    const dx = Math.abs(x - hx + 0.06) - 0.09, free = Math.min(y - this.sill, D.y1 - 0.04 - y, z - D.z + D.len - 0.06, D.z - 0.1 - z); return Math.max(d, r - (free > 0 ? Math.hypot(Math.max(0, dx), free) : dx));
  }
  /** Where a knee or an elbow is → the way it points from the limb's line (the frame): as near to the wish w as what stands there lets it. a, b: the limb's ends, l: its two bones, r: how thick it is at its ends and in the middle. */
  bend(a, b, l, w, [ra, rj, rb]) {
    const { k } = this, l1 = l[0] * k, l2 = l[1] * k, e = a.map((c, i) => b[i] - c), n = Math.hypot(...e) || 1e-6, d = Math.min(n, (l1 + l2) * 0.999), m = clamp((l1 * l1 - l2 * l2 + d * d) / (2 * d), -l1, l1), R = Math.sqrt(l1 * l1 - m * m); for (let i = 0; i < 3; i++) e[i] /= n;
    const dot = w[0] * e[0] + w[1] * e[1] + w[2] * e[2], u = w.map((c, i) => c - dot * e[i]), un = Math.hypot(...u) || 1e-6; for (let i = 0; i < 3; i++) u[i] /= un; const f = [e[1] * u[2] - e[2] * u[1], e[2] * u[0] - e[0] * u[2], e[0] * u[1] - e[1] * u[0]];
    const way = (g) => u.map((c, i) => c * Math.cos(g) + f[i] * Math.sin(g)), deep = (g) => { const y = way(g), J = a.map((c, i) => c + e[i] * m + y[i] * R); let o = this.hit(J, rj * k); for (const t of [0.4, 0.7]) o = Math.max(o, this.hit(mix(a, J, t), (ra + (rj - ra) * t) * k), this.hit(mix(J, b, 1 - t), (rb + (rj - rb) * t) * k)); return o; };
    let best = [deep(0), 0]; if (best[0] <= 0) return way(0);
    for (let i = 1; i <= 24; i++) for (const s of [1, -1]) { const g = (s * i * Math.PI) / 24, o = deep(g); if (o < best[0]) best = [o, g]; if (o > 0) continue; let a0 = (s * (i - 1) * Math.PI) / 24, a1 = g; for (let j = 0; j < 6; j++) { const c = (a0 + a1) / 2; if (deep(c) > 0) a0 = c; else a1 = c; } return way(a1); } // (the nearest place that is clear, not the next of 24: it must not jump)
    return way(best[1]);
  }
  /** What the keys bring too near to the leaf goes away from it: the hips with all of them, then each foot, then knees and elbows about their limbs. */
  clear(P, knees, elbows) {
    const { D, k } = this, a = Math.abs(D.a) * this.s, c = Math.cos(a), n = Math.sin(a), chest = this.joint(P, [0, 0.147, -0.015], [0, 0.16, 0.02]), head = this.joint(P, [0, 0.147, -0.015], [0, 0.46, 0.05]);
    if (this.gapped) {
      const wide = (yaw, w, f, b) => { const s = Math.sin(yaw) * c + Math.cos(yaw) * n; return k * Math.hypot(w * (Math.cos(yaw) * c - Math.sin(yaw) * n), (s > 0 ? f : b) * s); }; let d = 0; // (as wide as a body turned like that is towards the leaf)
      for (const [p, r] of [[P.hips, wide(P.yaw, 0.195, 0.165, 0.125)], [chest, wide(P.yaw + P.twist, 0.22, 0.165, 0.12)], [head, HEAD * k]]) d = Math.max(d, this.wall(p, r)); P.hips = [P.hips[0] - c * d, P.hips[1], P.hips[2] - n * d];
      for (const f of ["fl", "fr"]) { const [x, y, z, yaw] = P[f], toe = this.wall([x + 0.15 * k * Math.sin(yaw), y, z + 0.15 * k * Math.cos(yaw)], 0.045 * k) * clamp((y + 0.05 - D.y0) / 0.08, 0, 1), e = Math.max(0, toe, this.wall([x, y, z], SHIN * k)); P[f] = [x - c * e, y, z - n * e, yaw]; } // (a shoe on the road is under the leaf's edge)
      P = this.fit(P);
    }
    P.dir = true; const turned = ([x, y, z], yaw) => [x * Math.cos(yaw) + z * Math.sin(yaw), y, z * Math.cos(yaw) - x * Math.sin(yaw)];
    for (const [i, s, f, n] of [[0, 1, "fl", "kl"], [1, -1, "fr", "kr"]]) P[n] = this.bend(this.joint(P, [s * 0.1, -0.003, -0.003]), P[f], LEG, knees[i] || turned([s * 0.2, 0, 1], (P.yaw + P[f][3]) / 2), [THIGH, KNEE, SHIN]);
    for (const [s, h, n] of [[1, "hl", "pl"], [-1, "hr", "pr"]]) P[n] = this.bend(this.shoulder(s, P), P[h], ARM, turned([s * elbows[0], elbows[1], elbows[2]], P.yaw + P.twist), [ELBOW, ELBOW, 0.045]);
    return P;
  }
  /** The back bent by a rad from upright towards the bearing b (0: ahead, 90°: out of the car), whichever way they face. */
  back(P, a, b) { const y = P.yaw + P.twist, X = Math.sin(a) * Math.sin(b), Z = Math.sin(a) * Math.cos(b); P.tilt = Math.asin(clamp(X * Math.cos(y) - Z * Math.sin(y), -1, 1)); P.lean = Math.atan2(Z * Math.cos(y) + X * Math.sin(y), Math.cos(a)) / 1.2; return P; }
  /** How far it must be bent for the head to be no higher than y. */
  low(P, y) { return Math.acos(clamp((y - P.hips[1] - 0.147 * this.k) / (0.6 * this.k), 0.35, 1)); }
  /** The keys' time at t s. */
  keyed(t) { const K = this.clock; let i = 0; while (i < 3 && K[i + 1][0] < t) i++; const [a, x] = K[i], [b, y] = K[i + 1]; return x + ((y - x) * clamp(t - a, 0, b - a)) / (b - a); }
  pose(time) {
    const { D, S, k, hx, floor, up, was: w0, tune: WAY } = this, t = this.keyed(time), [gx, gz] = this.W.gap, zc = this.W.cross, [x0, , z0] = this.start, G = this.stands(x0, z0, -1.2), w = w0 || G, T = (...K) => track(K, t);
    const s = (this.s = this.share * T([0.4, 0], [1.15, 1], [3.25, 1], [3.7, 0])), high = Math.min(D.y0 + 0.66 * (D.y1 - D.y0), 1.12 * k), handle = this.leaf(s, 0.88, high, 0.05), edge = this.leaf(s, 1 + 0.035 / D.len, high, -D.low / 2), pull = this.leaf(s, 0.42, S[1] + 0.2, -D.low - 0.06); // (by its handle, on by its rear edge: at 25° the handle is on the far side)
    this.gapped = t > 1; // (open, and they are behind it or in the gap)
    const half = (a, b, h) => [(a[0] + b[0]) / 2, Math.max(a[1], b[1]) + h, (a[2] + b[2]) / 2, (a[3] + b[3]) / 2], hop = (a, b, t0, t1, h = 0.06) => { const m = this.hops, K = []; for (let i = 0; i < m; i++) { const p = i ? mix(a, b, i / m) : a, r = i < m - 1 ? mix(a, b, (i + 1) / m) : b, u = t0 + (i * 0.5) / m, d = (t1 - t0) / m; K.push([u, p], [u + d / 2, half(p, r, h)], [u + d, r]); } return K; };
    const l0 = this.foot(hx + WAY[18], gz + 0.1 * k, -0.3), l1 = up ? [hx + 0.05, up + ANKLE * k, zc - 0.02, -0.5] : l0, r1 = this.foot(hx + 0.15, gz - 0.1 * k, -0.5), li = [S[0] + 0.12, floor, S[2] + 0.65 * k, 0], ri = [S[0] - 0.12, floor, S[2] + 0.65 * k, 0], over = Math.max(this.sill + 0.1 * k, floor);
    const H = HIP * k + this.road(gx, gz), low = Math.max(0.45 * k, Math.min(S[1] + 0.17, up + 0.82 * k)), yaw = T([0, w.yaw], [0.4, -1.2], [0.95, -1.15], [1.45, -0.45], [1.8, -0.3], [2.3, 0], [2.6, 0.22], [2.95, 0.22], [3.35, 0]), chest = T([1.3, -0.6], [1.8, -0.3], [2.3, -0.05], [3.2, 0]); // (they turn ahead as they go in)
    let P = {
      hips: T([0, w.hips], [0.4, [x0, H * 0.985, z0]], [0.95, [x0, H * 0.98, z0 + 0.03]], [1.45, [gx, H * 0.97, gz]], [1.5, [gx, H * 0.965, gz]], [1.85, [hx + WAY[9], low + WAY[10], gz + (zc - gz) * WAY[11] + WAY[14]]], [2.1, [hx + WAY[12], S[1] + WAY[13], zc + WAY[14]]], [2.32, [S[0] + WAY[15], S[1] + 0.03, (zc + S[2]) / 2]], [2.55, S]),
      yaw, twist: t < 1.3 ? 0 : chest - yaw, look: 0, lean: T([0, w.lean], [0.4, 0.12], [1.1, 0.08], [1.35, 0.12]), nod: T([0, 0], [0.4, 0.25], [0.95, 0.2], [1.5, 0.3], [2.1, 0.3], [2.6, 0]),
      fl: T([0, w.fl], [0.08, w.fl], [0.2, half(w.fl, G.fl, 0.04)], [0.32, G.fl], ...hop(G.fl, l0, 0.95, 1.22), ...(up ? [[1.452, l0], [1.475, half(l0, l1, 0.05)], [1.495, l1]] : []), [2.6 + WAY[19], l1], [2.76 + WAY[19], [hx + 0.14, (l1[1] + over) / 2 + 0.05, zc + 0.06, -0.5]], [2.92 + WAY[19] / 2, [hx - 0.04, over + 0.04, S[2] + 0.12, -0.6]], [3.1, [S[0] + 0.22, over + 0.02, S[2] + 0.34, -0.4]], [3.35, li]),
      fr: T([0, w.fr], [0.24, w.fr], [0.34, half(w.fr, G.fr, 0.04)], [0.44, G.fr], ...hop(G.fr, r1, 1.2, 1.46), [1.52, r1], [1.66, [hx + 0.08, over + 0.04, (gz + S[2]) / 2, -0.6]], [1.8, [hx - 0.18, over + 0.04, S[2] + 0.16, -0.6]], [1.98, [S[0] + 0.06, floor + 0.01, S[2] + 0.42, -0.4]], [2.3, [S[0] - 0.02, floor, S[2] + 0.56, -0.2]], [2.7, ri]),
      flat: [ss((t - 2.75) / 0.25), ss((t - 1.6) / 0.3)],
      gl: T([0, 0.15], [0.36, 0.9], [0.78, 0.9], [0.92, 0.15], [2.65, 0.2], [3, 0.75], [3.71, 0.75], [3.92, 0.6]), gr: T([1.5, 0.15], [1.95, this.wheel ? 0.6 : 0.15]),
    };
    if (t > 1.35) { const edge = D.y1 - WAY[6], free = Math.max(edge, S[1] + 0.71 * k); this.back(P, Math.max(T([1.35, 0.14], [1.6, WAY[16]], [1.85, WAY[0]], [2.1, WAY[2]], [2.32, WAY[4]], [2.6, 0.2], [2.75, 0]), this.low(P, edge + (free - edge) * ss((t - 2.42) / 0.16)) * ss((t - WAY[7]) / WAY[8]) * ss((2.75 - t) / 0.2)), T([1.35, -0.4], [1.6, WAY[17]], [1.85, WAY[3]], [2.3, WAY[5]], [2.55, 0.2], [2.75, 0])); P.lean -= 0.17 * ss((t - 2.6) / 0.25); } // (the hips go in first, the head last and under the roof's edge: lower than that no neck bends)
    if (t > 1.3 && t < 2.6) { const l = 0.737 * k, d = Math.hypot(Math.abs(P.fl[0] - P.hips[0]) - 0.1 * k, P.fl[2] - P.hips[2]); P.fl = [P.fl[0], Math.max(P.fl[1], Math.min(P.fl[1] + 0.13, P.hips[1] - Math.sqrt(Math.max(0, l * l - d * d)))), P.fl[2], P.fl[3]]; } // (on its toes)
    if (t > 1.6) for (const [n, s] of [["fl", 1], ["fr", -1]]) { const j = this.joint(P, [s * 0.1, -0.003, -0.003]), f = P[n], d = Math.hypot(f[0] - j[0], f[1] - j[1], f[2] - j[2]), l = 0.742 * k; if (d > l) P[n] = [...j.map((c, i) => c + ((f[i] - c) * l) / d), f[3]]; } // (off the road, or not yet at the pedals: a leg is no longer than it is)
    const on = (x) => (this.wheel ? [S[0] + x * 0.17, S[1] + 0.26, S[2] + 0.27] : [S[0] + x * 0.12, S[1] + 0.13, S[2] + 0.3]), at = (K) => { let i = K.length - 1; while (i && K[i][0] > t) i--; const [a, p] = K[i], [b, r] = K[i + 1] || [a + 1, p]; return mix(p, r, ss((t - a) / (b - a))); }; // (the wheel's rim; else on the thighs. at: from hold to hold)
    const hands = () => { P.hl = at([[0, w.hl], [0.36, handle], [0.5, handle], [0.57, this.leaf(s, 1 + 0.06 / D.len, high, 0.03)], [0.64, edge], [0.8, edge], [1.05, this.fold(1, P)], [2.6, this.fold(1, P)], [3, pull], [3.72, pull], [LAST, on(1)]]);
      P.hr = this.wheel ? at([[0, w.hr], [0.4, this.hang(-1, P)], [1.5, this.hang(-1, P)], [1.95, on(-1)]]) : at([[0, w.hr], [0.4, this.hang(-1, P)], [1.1, this.hang(-1, P)], [1.5, this.fold(-1, P)], [2.6, this.fold(-1, P)], [3.1, on(-1)]]); };
    hands(); P = this.fit(P); const up3 = (a, b, x) => mix(a, b, ss(x)); // (which way the knees go, a wish)
    return this.clear(P, [t < 2.6 ? null : up3([0.3, 1, 0.2], [0.08, 1, 1], (t - 3) / 0.35), t < 1.55 ? null : [0, 1, 0.5]], T([0.9, [0.5, -0.5, -0.7]], [1.2, [0.1, -0.9, -0.4]], [3, [0.1, -0.9, -0.4]], [3.6, [-0.15, -1, -0.25]]));
  }
}
