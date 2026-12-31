// Out of the water over an edge (a quay, a bank of concrete or earth, a pool), as people do it without a ladder: both hands on the edge, the toes against the wall; a dip, and from it the legs and the
// arms press the body up in front of the wall until the arms are straight; one knee comes up beside the body on to the edge, then the other; on hands and knees away from the edge, and up from there by
// the recorded getting-up (rise.js, taken from its picture on all fours on). An edge higher over the water than REACH nobody gets hold of: they swim to where there is a lower one, steps, a slope or a ladder (social/swim.js).
import { Matrix4, Quaternion, Vector3 } from "../../vendor/three/three.module.js";
import { curlFist, FINGERS, solveArmIKWithPole } from "./pose.js";
import { ALL_FOURS, planRise } from "./rise.js";

// Up an iron ladder on a wall higher than REACH: hands and feet on the rungs, the left hand with the right foot, the hips even up the wall; from ON s of the climb on (both hands on the edge, his feet still on the ladder) over it as everywhere.
export const RUNG = 0.3, OFF = 0.15; // m from rung to rung, the uppermost so far under the edge; m the rungs stand before the wall
export const FROM = 0.95; // m: the hips before the wall as he comes swimming to an edge or a ladder, his hands before him short of it (at 0.75 they were 9 cm in it)
const ON = 0.8, SPEED = 0.42, WAIT = 0.45, OUT = 0.65, LEAN = 0.12, TOP = 0.45; // TOP: the hips under the edge as both hands lie on it: lower down his arms were too short, the fingers hung before the stone // s; m a second; s for the last hand to come up on the edge; m: the hips before the wall on the ladder
const clamp = (x, l, h) => Math.max(l, Math.min(h, x)), ss = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }, mix = (a, b, k) => a + (b - a) * k;
export const HANG = 0.45, HIP = 0.85, IN = 0.5, REACH = 0.6; // m, for a grown-up: the hips before the wall as he takes hold; the hips over the feet (as he swims); the hips inland at the end; the highest edge over the water the hands get hold of
const ARM = 0.4499, THIGH = 0.3733, SHIN = 0.3747, ROOT = 0.095, KNEE = 0.066, WRIST = 0.038, SIDE = 0.2; // m, on the older rig: its legs, the thigh's joint beside the middle, how high a knee and a wrist lie over the ground, the hands beside the middle
export const T = 4.4; // s, till he is on hands and knees; then the getting-up
// [s, hips inland of the edge, hips over it (null: as high as he swims), the pelvis' pitch (0 upright, pi/2 level), the back's own]
const BODY = [[0, -FROM, null, 0.12, 0.05], [0.45, -HANG, -0.58, 0.12, 0.12], [0.8, -HANG, -0.66, 0.2, 0.15], [1.15, -0.4, -0.3, 0.32, 0.2], [1.6, -0.27, 0.08, 0.4, 0.22], [1.95, -0.23, 0.245, 0.8, 0.2], [2.3, -0.13, 0.35, 1.05, 0.15], [2.65, 0, 0.36, 1.2, 0.12], [3.05, 0.1, 0.39, 1.3, 0.1], [3.6, 0.31, 0.39, 1.36, 0.08], [T, IN, 0.39, 1.4, 0.06]];
// a foot stays on the ladder till its own knee goes up on the edge: the right one on the last rung but one while the left steps up to the uppermost, the left one there till the right knee is down
const STAND = 0.4, LEAVE = { R: [1.76, 2.15], L: [2.14, 2.6] };
const HEEL = 0.11, SOLE = 0.085, APART = 0.05; // m: the ankle before the rung the ball of the foot stands on, and over it
// the hands: [s from, s to, inland, beside]; where they go, one at a time
const HANDS = { L: [[0, 0, -0.03, SIDE], [1.25, 1.6, 0.18, SIDE], [2.0, 2.25, 0.38, 0.21], [2.8, 3.05, 0.62, 0.2], [3.5, 3.75, IN + 0.447, 0.2]], R: [[0, 0, -0.03, SIDE], [1.25, 1.6, 0.18, SIDE], [2.32, 2.6, 0.5, 0.21], [3.17, 3.45, 0.78, 0.22], [3.95, 4.2, IN + 0.437, 0.22]] };
// a knee's way: [s, inland, beside (outwards), over the edge, the ankle from the knee: inland, outwards, up]; while it is down (1) the hips stand on it
const LEGS = {
  R: [[1.45, -0.2, 0.12, -0.33, -0.12, 0, -0.35, 0], [1.75, -0.23, 0.24, -0.06, -0.3, -0.02, -0.22, 0], [1.98, -0.18, 0.2, 0.175, -0.36, -0.04, -0.08, 0], [2.15, -0.05, 0.22, 0.195, -0.36, -0.05, -0.04, 0], [2.3, 0.08, 0.26, KNEE, -0.36, -0.04, 0.03, 1], [3.15, 0.08, 0.26, KNEE, -0.36, -0.04, 0.03, 1], [3.4, 0.3, 0.27, KNEE + 0.05, -0.36, -0.06, 0.04, 0], [3.65, IN - 0.013, 0.227, KNEE + 0.01, -0.35, -0.1, 0.09, 1], [9, IN - 0.013, 0.227, KNEE + 0.01, -0.35, -0.1, 0.09, 1]],
  L: [[1.6, -0.25, 0.1, -0.28, -0.13, 0, -0.35, 0], [2.3, -0.2, 0.12, -0.07, -0.26, 0, -0.26, 0], [2.6, -0.17, 0.24, 0.15, -0.36, 0, -0.08, 0], [2.85, 0, 0.2, 0.185, -0.36, 0, 0, 0], [3.05, 0.1, 0.12, KNEE, -0.36, 0, 0.03, 1], [3.7, 0.1, 0.12, KNEE, -0.36, 0, 0.03, 1], [3.95, 0.2, 0.08, KNEE + 0.04, -0.36, 0, 0.05, 0], [4.2, IN - 0.233, 0.043, KNEE, -0.36, 0, 0.09, 1], [9, IN - 0.233, 0.043, KNEE, -0.36, 0, 0.09, 1]],
};
const ease = (K, t, i) => { let k = 0; while (k < K.length - 2 && t > K[k + 1][0]) k++; const A = K[k], B = K[k + 1]; return mix(A[i], B[i], ss((t - A[0]) / (B[0] - A[0]))); };
const flow = (K, t, i) => { let k = 0; while (k < K.length - 2 && t > K[k + 1][0]) k++; const n = K.length - 1, h = K[k + 1][0] - K[k][0], u = clamp((t - K[k][0]) / h, 0, 1), slope = (j) => { if (j <= 0 || j >= n) return 0; const a = (K[j][i] - K[j - 1][i]) / (K[j][0] - K[j - 1][0]), b = (K[j + 1][i] - K[j][i]) / (K[j + 1][0] - K[j][0]); return a * b > 0 ? (2 * a * b) / (a + b) : 0; }, u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * K[k][i] + (u3 - 2 * u2 + u) * h * slope(k) + (3 * u2 - 2 * u3) * K[k + 1][i] + (u3 - u2) * h * slope(k + 1); }; // (through every row without a stop, never past one)

/** A climb: x, y the edge on the map, z its height, yaw: his heading, inland; from: how high his feet are when he takes hold; ladder: up its rungs first; scale: his size; slow: the old take longer; ground(x, y): what lies behind the edge. T: s till he is on hands and knees. */
export function planClimb({ x, y, z, yaw, from, scale = 1, slow = 1, ground = null, ladder = false }) {
  const c = Math.sin(yaw), s = -Math.cos(yaw), low = (from - z) / scale + HIP, at = (m, o = 0) => (m <= 0 ? 0 : clamp((ground(x + (c * m - s * o) * scale, y + (s * m + c * o) * scale) - z) / scale, -0.5, 0.4)), G = (m) => { if (!ground || m <= 0) return 0; const a = [-0.24, -0.16, -0.08, 0, 0.08, 0.16, 0.24].map((d) => at(Math.max(0.08, m + d))); let sum = 0; for (let i = 0; i < 3; i++) sum += Math.max(...a.slice(i, i + 5)); return sum / 3; };
  // a hand comes down where the palm and the fingers lie level, not across a step: a little nearer or farther, as high as it is there
  const palm = (m, o) => [-0.05, 0, 0.05, 0.1, 0.15, 0.19].map((d) => at(m + d, o)), step = (m, o) => { const a = palm(m, o); return Math.max(...a.map((h, i) => (i ? Math.abs(h - a[i - 1]) : 0))); }, put = (g) => ([a, e, X, b], i) => { /* (g: 1 the left hand, -1 the right one: the ground under it, not under his middle) */ if (!ground || i < 1) return [a, e, X, b, 0, 0]; X += 0.4 * Math.min(0, G(X) - G(X - 0.45)); /* (down a step he does not reach as far) */ for (const d of [0, 0.04, -0.04, 0.08, -0.08, 0.12, -0.12, 0.16, -0.16, 0.2, -0.2]) if (X + d > 0.07 && step(X + d, g * b) < 0.03) { X += d; break; } const h = palm(X, g * b), k = (h[5] - h[0]) / 0.24; return Math.abs(k) < 0.4 ? [a, e, X, b, h[1], k] : [a, e, X, b, Math.max(...h), 0]; };
  const R = RUNG / scale, rise = ladder && low < -0.66 ? (-TOP - low) / SPEED + WAIT : 0;
  return { x, y, z, yaw, scale, slow, G, low, rise, R, off: OFF / scale, step: 0.42 + 0.1 * (RUNG - R), /* (a rung is a rung for a child too: in his own size; step: how far under his hips a foot comes down on its rung) */ hands: { L: HANDS.L.map(put(1)), R: HANDS.R.map(put(-1)) }, ground, T: (rise ? rise + STAND + T - ON : T) * slow, body: BODY.map((r) => (r[2] === null ? r.with(2, low) : rise ? (r[0] < 1 ? r.with(2, -TOP) : r) : r[0] < 1 ? r.with(2, Math.max(r[2], Math.min(low, r[2] + 0.12))) : r)) };
}
/** Where the hips are t s after he took hold, in his own size from the edge → {x, z, pitch, back, roll}: as high as the knees that carry them. */
export function climbAt(p, t) {
  t /= p.slow; if (p.rise) { if (t < p.rise) { const a = ss(t / 0.6), b = ss((p.rise - t) / 0.45), z = Math.min(-TOP, p.low + SPEED * t); return { t: 0, rung: t, x: -(t < 1 ? mix(FROM, OUT, a) : mix(HANG + 0.2, OUT, b)), z, pitch: mix(0.2 + 0.3, LEAN, b), back: mix(0.15, 0.05, b), roll: 0.05 * Math.sin((Math.PI * z) / p.R) * Math.min(a, b) }; } t = ON + Math.max(0.75 * (t - p.rise), t - p.rise - STAND); } // (from the ladder over the edge he goes slower: both feet step up two rungs more)
  const x = flow(p.body, t, 1) - (p.rise ? 0.2 * (1 - ss((t - 1.6) / 1)) : 0) /* (his knees before the rungs) */, free = flow(p.body, t, 2) + p.G(x) * ss(x / 0.3), up = {}; let sum = 0, n = 0;
  for (const s of ["L", "R"]) { const on = ease(LEGS[s], t, 7), kx = ease(LEGS[s], t, 1), dy = ease(LEGS[s], t, 2) - ROOT, d2 = THIGH ** 2 - (x - kx) ** 2 - dy * dy; up[s] = [on, ease(LEGS[s], t, 3) + p.G(kx) + Math.sqrt(Math.max(0.01, d2))]; sum += on * up[s][1]; n += on; }
  const z = n ? mix(free, sum / n, Math.min(1, n)) : free, back = flow(p.body, t, 4), bow = flow(p.body, t, 3) + (p.rise ? 0.3 * (1 - ss((t - ON) / 0.6)) : 0), drop = (p.G(x + 0.42) - p.G(x - 0.08)) * ss((t - 2) / 0.6), pitch = drop ? Math.acos(clamp(Math.cos(bow + back) + drop / 0.4266, -0.75, 1)) - back : bow; /* (lower ground behind the edge, a coping: the shoulders go down with the hands) */
  return { t, x, z, pitch, back, roll: clamp((up.L[1] - up.R[1]) * Math.min(up.L[0], up.R[0]) / (2 * ROOT), -0.35, 0.35) };
}
/** His place on the map and the height of his feet (as the game keeps them) t s after he took hold: under his hips, on the ground at the end. */
export const placeAt = (p, t) => { const w = climbAt(p, t), k = ss((w.t - 1.6) / 1.4), X = w.x * p.scale; return { x: p.x + Math.sin(p.yaw) * X, y: p.y - Math.cos(p.yaw) * X, f: mix(p.z + (w.z - HIP) * p.scale, p.z + p.G(w.x) * p.scale, k) }; };
/** How high the ground lies under (x, z) of the world for whoever climbs p: none before the edge. */
export const floorAt = (p) => (x, z) => { const m = ((x - p.x) * Math.sin(p.yaw) - (-z - p.y) * Math.cos(p.yaw)) / p.scale; return m < 0.03 ? -Infinity : p.z + p.G(m) * p.scale; };
/** The getting-up that goes on from the climb's last picture (combat.js: vitals.rise). */
export function riseFrom(p) {
  const e = placeAt(p, p.T), c = Math.sin(p.yaw), s = -Math.cos(p.yaw), land = p.ground && ((x, y) => p.z + p.G(((x - p.x) * c + (y - p.y) * s) / p.scale) * p.scale); // (a foot still hangs out over the water: as if the ground went on there)
  const r = planRise({ x: e.x, y: e.y, yaw: p.yaw, fore: true, fours: true, hard: p.slow > 1 ? 0.6 : 0.2, scale: p.scale, ground: land }); if (r) r.climb = p; return r;
}

/** How high a hand or a foot (reach: m over the hips, at most) is on the ladder with the hips at z, and whether it is on its way (off, 0 to 1): on a rung, till the hips are far enough up for the next but one; one foot after the other. turn: 0 or 0.5 of a stride. */
function rung(p, z, reach, turn) {
  const foot = reach < 0, c = (z + (foot ? 2 * p.R + reach : reach)) / (2 * p.R) + turn, k = Math.floor(c), m = ss((c - k - 0.5) / 0.5), from = (foot ? -2 * p.R : 0) + (k - turn) * 2 * p.R; // (counted from the edge: the left hand comes up on it first; the right foot goes from the last rung but one, the left from the uppermost)
  const last = foot ? -p.R : 0; if (from > last - 0.5 * p.R) return { z: last, off: 0 }; const to = Math.min(last, from + 2 * p.R); return { z: mix(from, to, m), off: Math.sin(Math.PI * m) };
}
/** One foot at t of a climb up a ladder: its rung, off: on its way to the next, push: 1 on the ladder to 0 gone up to the edge. */
const foothold = (p, n, w, t) => ({ ...rung(p, w.z, -p.step, n === "L" ? 0.5 : 0), push: 1 - ss((t - LEAVE[n][0]) / (LEAVE[n][1] - LEAVE[n][0])) });
/** The feet that stand on a rung t s after he took hold (for the check: people/climb_body.test.mjs) → ["L", "R"] */
export const standsOn = (p, time) => { const w = climbAt(p, time); return p.rise && !(w.rung < 0.6) ? ["L", "R"].filter((n) => { const f = foothold(p, n, w, w.rung == null ? w.t : ON); return f.off < 1e-3 && f.push === 1; }) : []; };
/** One hand: its wrist, inland and over the edge, beside; flat: 0 it holds the edge from below, 1 it lies on the ground. */
function hold(p, t, s, w) {
  if (w.rung != null || (p.rise && t < ON + 0.28)) {
    const r = rung(p, w.rung == null ? -TOP : w.z, 0.54, s === "L" ? 0 : 0.5), k = w.rung == null ? 1 : clamp((w.rung - p.rise) / WAIT + 1, 0, 1), i = w.rung == null ? clamp((t - ON) / 0.28, 0, 1) : 0, h = Math.min(0, r.z) * (1 - ss(k / 0.8)), off = r.z < -0.02 ? Math.max(r.off * (1 - ss(k / 0.3)), Math.sin(Math.PI * k)) : r.off * (1 - k);
    const top = ss(1 + h / p.R), over = ss((top - 0.75) / 0.25); // (round a rung with the fingers; from the uppermost up over the edge, open, and flat on to it; then farther in)
    return { x: mix(mix(-p.off - 0.07 - 0.04 * off, -0.03, over), -0.03, ss(i)), b: SIDE - 0.04 * (1 - over), z: mix(h - 0.058, WRIST, ss(top / 0.7)) + 0.09 * off * top, tilt: 1.2 * (1 - top), grip: 0.85 * (1 - 0.6 * off) * (1 - ss(top * 3)) };
  }
  const H = p.hands[s]; let [, , x, b, z, tilt] = H[0]; for (let i = 1; i < H.length; i++) { const [a, e, X, B, h, d] = H[i], u = (t - a) / (e - a), k = ss(u); x = mix(x, X, k); b = mix(b, B, k); tilt = mix(tilt, d, k); z = mix(z, h, ss(h < z ? 2 * u - 1 : 2 * u)) + (i > 1 && u > 0 && u < 1 ? 0.05 * Math.sin(Math.PI * u) ** 2 : 0); }
  const up = ss(t / 0.5), over = ss((t - 0.4) / 0.3); return { x: mix(-0.24, x, over), b, z: mix(mix(p.body[0][2] + 0.22, 0.09, up), WRIST + z, over), tilt }; // (out of the water in front of the wall, then over the edge)
}
const V = () => new Vector3(), Q = () => new Quaternion(), UP = new Vector3(0, 1, 0), X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1), M = new Matrix4(), a = Q(), b = Q(), v = V();
// A leg beside a ladder: from (x, z) along (dx, dz), turned outward until it passes the uppermost rung, and all under it, on the water's side.
function past(p, x, z, dx, dz) {
  const px = -p.off - 0.17, pz = 0.08 - p.R, len = Math.hypot(dx, dz), out = z > pz && x > px, need = out ? Math.atan2(x - px, z - pz) : Math.asin(Math.max(-1, Math.min(1, (x - px) / len))), is = Math.atan2(-dx, -dz);
  const to = is + Math.max(0, need - is) * (1 - ss((z + dz - pz) / 0.3)); return [-Math.sin(to) * len, -Math.cos(to) * len]; // (free again once its end is well over the rung)
}
/** The bones (bone(name)) of the figure o at t s of the climb p; what they have now is left over the first 0.35 s. */
export function poseClimb(o, bone, p, time) {
  const w = climbAt(p, time), t = w.rung == null ? w.t : ON, k = ss((w.rung ?? (p.rise ? 1 : t)) / 0.35), H = bone("hips"), K = p.scale, c = Math.sin(p.yaw), s = -Math.cos(p.yaw), world = (x, z, side = 0) => V().set(p.x + (c * x - s * side) * K, p.z + z * K, -(p.y + (s * x + c * side) * K)), dir = (x, z, side) => V().set(c * x - s * side, z, -(s * x + c * side)); // (side: to his left)
  const own = (B, q, x) => { B.parent.getWorldQuaternion(b).invert(); B.quaternion.slerp(b.multiply(q), x); B.updateMatrixWorld(true); }, frame = (x, y, z) => Q().setFromRotationMatrix(M.makeBasis(x, y, z));
  o.updateMatrixWorld(true); own(H, Q().setFromAxisAngle(UP, p.yaw).multiply(b.setFromAxisAngle(Z, w.roll)).multiply(a.setFromAxisAngle(X, w.pitch)), k);
  H.position.copy(H.parent.worldToLocal(H.getWorldPosition(v).lerp(world(w.x, w.z), k)));
  bone("spine").quaternion.slerp(a.setFromAxisAngle(X, w.back), k); bone("head")?.quaternion.slerp(a.setFromAxisAngle(X, -0.55 * Math.min(1, w.pitch)), k); o.updateMatrixWorld(true);
  for (const [n, g] of [["L", 1], ["R", -1]]) {
    const L = LEGS[n], th = bone(`thigh_${n}`), sh = bone(`shin_${n}`), ft = bone(`foot_${n}`), r = [w.x, w.z, g * ROOT]; let kx, kz, kb, ax, az, ab;
    // the toes stand against the wall and push; then the knee goes its own way
    const F = p.rise ? foothold(p, n, w, t) : null, push = F ? F.push : 1 - ss((t - 1.05) / (L[0][0] - 1.05));
    { const to = ss(t / 0.45), fx = F ? -p.off - HEEL - 0.13 * F.off : mix(w.x - 0.12, -0.245, to), fz = F ? F.z + SOLE + 0.02 * F.off : mix(w.z - 0.62, mix(-1.04, -0.75, ss((t - 0.8) / 0.6)), to), d = Math.min(THIGH + SHIN - 0.004, Math.hypot(fx - r[0], fz - r[1])), ux = (fx - r[0]) / d, uz = (fz - r[1]) / d, m = (d * d + THIGH ** 2 - SHIN ** 2) / (2 * d), h = Math.sqrt(Math.max(0, THIGH ** 2 - m * m));
      let wide = 0; if (F) { const lim = -p.off - 0.186 * p.R + 0.17 * ss((r[1] + uz * m + p.R + 0.05) / 0.25); wide = Math.acos(clamp((lim - r[0] - ux * m) / Math.max(1e-3, -uz * h), 0.5, 0.97)); } // (the knees go out beside the rungs, not in between them)
      kx = ux * m - uz * h * Math.cos(wide); kz = uz * m + ux * h * Math.cos(wide); ax = fx - r[0] - kx; az = fz - r[1] - kz; kb = g * ((F ? APART : 0.03) + h * Math.sin(wide)); ab = -g * h * Math.sin(wide); }
    const q = (i) => ease(L, t, i), way = 1 - push; kx = mix(kx, q(1) - r[0], way); kz = mix(kz, q(3) + p.G(q(1)) - r[1], way); if (F && n === "L") kz += 0.12 * 4 * push * way; kb = mix(kb, g * q(2) - r[2], way); ax = mix(ax, q(4), way); ab = mix(ab, g * q(5), way); az = mix(az, q(6), way);
    if (p.rise) { const free = way, k1 = past(p, r[0], r[1], kx, kz).map((v, i) => mix([kx, kz][i], v, free)), a1 = past(p, r[0] + k1[0], r[1] + k1[1], ax, az).map((v, i) => mix([ax, az][i], v, free)); [kx, kz, ax, az] = [...k1, ...a1]; }
    const T_ = dir(kx, kz, kb).normalize(), S_ = dir(ax, az, ab).normalize(), hinge = V().crossVectors(T_, S_); if (hinge.lengthSq() < 1e-3) hinge.copy(dir(0, 0, 1)).addScaledVector(T_, -T_.dot(dir(0, 0, 1))); hinge.normalize(); // (the knee's axis: to his left)
    const y = T_.clone().negate(); own(th, frame(hinge, y, V().crossVectors(hinge, y)), k); const y2 = S_.clone().addScaledVector(hinge, -S_.dot(hinge)).normalize().negate(); own(sh, frame(hinge, y2, V().crossVectors(hinge, y2)), k);
    ft.quaternion.slerp(a.setFromAxisAngle(X, mix(0.75, 0.1, push)), k); if (F) { const f = dir(1, -0.08, g * 0.3).normalize(), x = V().crossVectors(UP, f).normalize(); own(ft, frame(x, V().crossVectors(f, x), f), k * push); } // (on a rung the foot lies level, whatever the shin does)
  }
  o.updateMatrixWorld(true);
  for (const [n, g] of [["L", 1], ["R", -1]]) {
    const h = hold(p, t, n, w), up = dir(0, 1, 0), fwd = dir(1, h.tilt, g * (4 * (h.b - 0.2) - 0.08)).normalize(), x = up.clone().addScaledVector(fwd, -up.dot(fwd)).normalize().multiplyScalar(g), flat = frame(x, fwd.clone().negate(), V().crossVectors(x, fwd.clone().negate()));
    const arm = ["upperarm", "forearm", "hand"].map((x) => bone(`${x}_${n}`)), was = arm.map((x) => x.quaternion.clone()); const S_ = arm[0].getWorldPosition(V()), to = world(h.x, h.z, g * h.b).sub(S_), long = ARM * K, far = to.length() / long - 0.96; if (far > 0) { const l = long * (0.96 + 0.03 * (1 - Math.exp(-far / 0.03))); if (p.rise && t < 1.2) { const k = Math.min(1, Math.sqrt(Math.max(0, l * l - to.y * to.y) / (to.x * to.x + to.z * to.z))); to.x *= k; to.z *= k; } to.setLength(l); } /* (on a ladder it stays as high as it should and comes less far: lower down it was in the stone's edge) */ /* (never quite straight: an elbow springs out of its end) */ solveArmIKWithPole(o, ...arm, to.add(S_), dir(-1, mix(-0.9, 0, ss((t - 0.7) / 0.7)), g * mix(0.6, 0.3, ss((t - 0.7) / 0.7))).lerp(dir(-0.6, -1, (w.rung == null ? 1.0 : 0.6) * g), p.rise ? (w.rung == null ? 1 - ss(((t - ON) / 0.28 - 0.8) / 0.20) : 1) : 0).normalize(), null, 1); o.updateMatrixWorld(true);
    { const y = arm[1].getWorldPosition(V()).sub(arm[2].getWorldPosition(v)).normalize(), z = V().set(0, 0, 1).applyQuaternion(flat); z.addScaledVector(y, -z.dot(y)).normalize(); own(arm[1], frame(V().crossVectors(y, z), y, z), 1); own(arm[2], flat, 1); } // (the forearm turns with the palm: the wrist only bends)
    if (h.grip != null) { p.open ??= {}; for (const x of FINGERS) for (const j of [1, 2, 3]) { const B = bone(`${x}_${j}_${n}`); if (B) B.quaternion.copy(p.open[B.name] ??= B.quaternion.clone()); } curlFist(bone, n, h.grip * k); (p.grip ??= [0, 0])[g > 0 ? 0 : 1] = h.grip; } else if (p.grip) p.grip.fill(0); // (from how they were when he came: nobody else opens them again)
    if (k < 1) arm.forEach((x, i) => x.quaternion.copy(was[i].slerp(x.quaternion, k)));
  }
  o.updateMatrixWorld(true);
}
