// The hero's own poses over the figure's clips: hovering, gliding, flying with a fist ahead, winding up and striking, the dive and the
// landing on one knee. A pose is a turn for each bone it moves (Euler, rad, in the parent's frame: the rig's limbs hang along -y at rest,
// +z is ahead, + about x swings a limb back, a foot's + x points the toes); each bone eases to it, so one flows into the next. In the air the
// pose is a blend by speed and direction (inAir), the feet softly pointed: never locked straight, never bent up. Walking while he charges, the
// legs are his gait's and only what is above the hips is the pose's (legs: false). Played where a fall is (chars.js `doll`).
import { Euler, Quaternion } from "../../../vendor/three/three.module.js";

/** Both sides from one row: about x the same, about y and z mirrored. */
const both = (k, x, y = 0, z = 0) => ({ [`${k}_L`]: [x, y, z], [`${k}_R`]: [x, -y, -z] });
/** Feet apart, knees bent. */
const STANCE = { thigh_L: [-0.55, 0, 0.08], shin_L: [0.65, 0, 0], foot_L: [-0.1, 0, 0], thigh_R: [0.3, 0, -0.08], shin_R: [0.4, 0, 0], foot_R: [-0.35, 0, 0] };
export const POSES = {
  hover: { spine: [-0.06, 0, 0], head: [0.06, 0, 0], ...both("upperarm", 0.08, 0, 0.34), ...both("forearm", -0.42), thigh_L: [-0.44, 0, 0.05], shin_L: [0.8, 0, 0], foot_L: [0.6, 0, 0], thigh_R: [-0.02, 0, -0.05], shin_R: [0.24, 0, 0], foot_R: [0.55, 0, 0] },
  rise: { spine: [-0.14, 0, 0], head: [-0.2, 0, 0], ...both("upperarm", 0.22, 0, 0.2), ...both("forearm", -0.22), thigh_L: [-0.2, 0, 0.03], shin_L: [0.45, 0, 0], foot_L: [0.55, 0, 0], thigh_R: [0.04, 0, -0.03], shin_R: [0.14, 0, 0], foot_R: [0.55, 0, 0] },
  sink: { spine: [0.08, 0, 0], head: [0.24, 0, 0], ...both("upperarm", -0.05, 0, 0.62), ...both("forearm", -0.55), thigh_L: [-0.5, 0, 0.07], shin_L: [0.78, 0, 0], foot_L: [0.3, 0, 0], thigh_R: [-0.16, 0, -0.07], shin_R: [0.4, 0, 0], foot_R: [0.3, 0, 0] },
  glide: { spine: [-0.26, 0, 0], head: [-0.62, 0, 0], ...both("upperarm", 0.2, 0, 0.36), ...both("forearm", -0.3), thigh_L: [0.04, 0, 0.03], shin_L: [0.18, 0, 0], foot_L: [0.78, 0, 0], thigh_R: [-0.2, 0, -0.03], shin_R: [0.5, 0, 0], foot_R: [0.7, 0, 0] },
  brake: { spine: [0.04, 0, 0], head: [-0.02, 0, 0], ...both("upperarm", -0.6, 0, 0.62), ...both("forearm", -0.75), thigh_L: [-0.85, 0, 0.08], shin_L: [0.95, 0, 0], foot_L: [0.18, 0, 0], thigh_R: [-0.42, 0, -0.08], shin_R: [0.7, 0, 0], foot_R: [0.24, 0, 0] },
  boost: { spine: [-0.2, 0.1, 0], head: [-0.78, 0, 0], upperarm_R: [-2.85, 0, -0.06], forearm_R: [-0.12, 0, 0], upperarm_L: [0.18, 0, 0.2], forearm_L: [-0.3, 0, 0], thigh_L: [-0.28, 0, 0.02], shin_L: [0.62, 0, 0], foot_L: [0.72, 0, 0], thigh_R: [0.06, 0, -0.02], shin_R: [0.1, 0, 0], foot_R: [0.8, 0, 0] },
  punchUp: { spine: [0.05, -0.65, 0], head: [0, 0.5, 0], upperarm_R: [0.95, 0, -0.35], forearm_R: [-2, 0, 0], upperarm_L: [-1.1, 0, 0.15], forearm_L: [-1.3, 0, 0], ...STANCE },
  punch: { spine: [0.18, 0.6, 0], head: [-0.1, -0.5, 0], upperarm_R: [-1.55, -0.45, -0.05], forearm_R: [-0.05, 0, 0], upperarm_L: [0.7, 0, 0.35], forearm_L: [-1.5, 0, 0], thigh_L: [-0.95, 0, 0.06], shin_L: [0.95, 0, 0], foot_L: [0, 0, 0], thigh_R: [0.42, 0, -0.06], shin_R: [0.25, 0, 0], foot_R: [-0.3, 0, 0] },
  kickUp: { spine: [0.1, 0.3, 0], thigh_R: [-1.35, 0, -0.05], shin_R: [1.9, 0, 0], foot_R: [0.2, 0, 0], ...both("upperarm", -0.35, 0, 0.6), ...both("forearm", -1.2) },
  kick: { spine: [-0.38, -0.25, 0], head: [0.3, 0.2, 0], thigh_R: [-1.72, 0, -0.03], shin_R: [0.08, 0, 0], foot_R: [-0.25, 0, 0], ...both("upperarm", 0.45, 0, 0.75), ...both("forearm", -0.8) },
  dive: { spine: [0.15, 0, 0], head: [0.3, 0, 0], ...both("upperarm", 0.3, 0, 1.15), ...both("forearm", -0.5), thigh_R: [-1.45, 0, -0.05], shin_R: [1.8, 0, 0], thigh_L: [0.05, 0, 0.04], shin_L: [0.15, 0, 0], ...both("foot", 0.3) },
  land: { spine: [0.75, 0.15, 0], head: [-0.6, 0, 0], thigh_L: [-1.5, 0, 0.18], shin_L: [1.72, 0, 0], foot_L: [-0.22, 0, 0], thigh_R: [-0.08, 0, -0.12], shin_R: [1.42, 0, 0], foot_R: [0.2, 0, 0], upperarm_R: [-0.85, 0, -0.05], forearm_R: [-0.12, 0, 0], upperarm_L: [0.75, 0, 0.85], forearm_L: [-0.35, 0, 0] },
};
const THIGH = 0.3733, SHIN = 0.41; // m (chars.json's rig)
/** m the hips come down in a pose so that the lower foot stands (0: legs straight). */
export const drop = (P) => { const h = (s) => { const a = P[`thigh_${s}`]?.[0] || 0, b = P[`shin_${s}`]?.[0] || 0; return THIGH * Math.cos(a) + SHIN * Math.cos(a + b); }; return THIGH + SHIN - Math.max(h("L"), h("R")); };
const UPPER = (n) => !/^(thigh|shin|foot)/.test(n), AIR = [...new Set(["hover", "rise", "sink", "glide", "brake", "boost"].flatMap((n) => Object.keys(POSES[n])))];
/** The pose of who flies as b does (fly.js: vx, vy, vz, fast 0..1, brake 0..1, bank, sway, t); glide: his level speed (m/s). What is fast and level lies in the glide or the boost, straight up or down he stands in the air, slow he hovers; in a turn the
 *  body bows along it, the legs a moment later than the chest. */
export function inAir(b, glide = 15) {
  const v = Math.hypot(b.vx, b.vy, b.vz), hv = Math.hypot(b.vx, b.vy), x = Math.min(1, v / (0.75 * glide)), s = x * x * (3 - 2 * x), F = b.fast || 0, K = b.brake || 0, along = s * Math.max(hv / (v || 1), F), rest = 1 - along, up = (s * b.vz) / (v || 1);
  const W = { glide: along * (1 - F), boost: along * F, rise: rest * Math.max(0, up), sink: rest * Math.max(0, -up) }; W.hover = 1 - W.glide - W.boost - W.rise - W.sink; for (const k in W) W[k] *= 1 - K; W.brake = K;
  const P = {}; for (const n of AIR) { const o = (P[n] = [0, 0, 0]); for (const k in W) { const p = POSES[k][n]; if (p) for (let i = 0; i < 3; i++) o[i] += W[k] * p[i]; } }
  const bank = b.bank || 0, sway = b.sway || 0, t = b.t || 0, calm = 0.045 * (1 - along) + 0.015; P.spine[2] += 0.12 * bank; P.head[1] -= 0.3 * bank;
  for (const [q, k] of [["L", 0], ["R", 1.9]]) { P[`thigh_${q}`][2] -= 0.22 * sway; P[`foot_${q}`][2] -= 0.12 * sway; P[`thigh_${q}`][0] += calm * Math.sin(t * 1.7 + k); P[`shin_${q}`][0] += calm * Math.sin(t * 1.7 + k - 0.9); P[`foot_${q}`][0] += calm * Math.sin(t * 1.7 + k - 1.8); } // (the air under him: the wave runs down the leg)
  return P;
}
/** A blow (its name) by one who lies in the air by so much (rad): the fist goes where he flies, not down past his feet, and his eyes too. */
export function lying(name, lean) {
  const P = { ...POSES[name] }, l = Math.max(0, lean), more = (n, k) => { const p = P[n] || [0, 0, 0]; P[n] = [p[0] - k * l, p[1], p[2]]; };
  more("spine", 0.15); more("head", 0.55); more("upperarm_L", name === "punchUp" ? 0.75 : 0); more("upperarm_R", 0.95); return P;
}
const FAST = 22, lim = (x, m) => Math.max(-m, Math.min(m, x)); // rad/s: the fastest a joint goes, a fist thrown (by its share of the way alone it went 40 degrees in the first picture)
const BONES = [...new Set(Object.values(POSES).flatMap(Object.keys))], e = new Euler(), q = new Quaternion(), r = new Quaternion();

/** The poses of one figure o (its Object3D). → {to(name | pose | null, tau s), step(dt), apply(keep), upper(L, I)}. */
export function createPose(o) {
  const B = new Map(), at = new Map(); for (const k of BONES) { const b = o.getObjectByName(k); if (b) B.set(k, b); }
  let want = null, base = null, tau = 0.12, low = 0, legs = true; const hips = o.getObjectByName("hips");
  return {
    get name() { return want; }, get shown() { return [...at.values()].some((a) => a.w > 0.01) || low > 0.001; },
    /** under: the pose (or its name) of the bones `name` leaves alone; l: false: the legs are not its own (they are what is under it, or his gait). */
    to(name, t = 0.12, under = null, l = true) { want = name; tau = t; base = under; legs = l; },
    step(dt) {
      const of = (x) => (typeof x === "string" ? POSES[x] : x), own = of(want) || {}, P = { ...of(base), ...(legs ? own : Object.fromEntries(Object.entries(own).filter(([n]) => UPPER(n)))) }, k = 1 - Math.exp(-dt / tau);
      for (const n of BONES) { const p = P[n]; let a = at.get(n); if (!a) { if (!p) continue; at.set(n, (a = { w: 0, r: [...p] })); } a.w += lim(((p ? 1 : 0) - a.w) * k, 9 * dt); if (p) for (let i = 0; i < 3; i++) a.r[i] += lim((p[i] - a.r[i]) * k, FAST * dt); }
      low += ((typeof want === "string" && !base && legs ? drop(P) : 0) - low) * k;
    },
    /** What is above the hips, onto the new body's own gait (people/follow.js): its turns L by the bone numbers I. Its back is four joints for the one here. */
    upper(L, I) {
      const put = (i, n, share) => { const a = at.get(n); if (a && a.w > 0.01) L[i].slerp(r.identity().slerp(q.setFromEuler(e.set(a.r[0], a.r[1], a.r[2], "YXZ")), share), a.w); };
      for (const [n, s] of [["spine", 0.35], ["spine1", 0.35], ["spine2", 0.2], ["spine3", 0.1]]) put(I[n], "spine", s); put(I.neck, "head", 0.5); put(I.head, "head", 0.5);
      for (const s of ["L", "R"]) { const w = at.get(`upperarm_${s}`)?.w || 0; put(I[`upperarm_${s}`], `upperarm_${s}`, 1); put(I[`forearm_${s}`], `forearm_${s}`, 1); for (const n of ["clavicle", "hand"]) L[I[`${n}_${s}`]].slerp(r.identity(), w); }
    },
    apply(keep) {
      if (hips && low > 0.001) { keep(hips); hips.position.y -= low; }
      for (const [n, a] of at) { const b = B.get(n); if (!b || a.w < 0.01) continue; keep(b); b.quaternion.slerp(q.setFromEuler(e.set(a.r[0], a.r[1], a.r[2], "YXZ")), a.w); }
    },
  };
}
