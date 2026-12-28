// The hero's own poses over the figure's clips: hovering, gliding, flying with a fist ahead, winding up and striking, the dive and the
// landing on one knee. A pose is a turn for each bone it moves (Euler, rad, in the parent's frame: the rig's limbs hang along -y at rest,
// +z is ahead, + about x swings a limb back); each bone eases to it, so one flows into the next. Played where a fall is (chars.js `doll`).
import { Euler, Quaternion } from "../../../vendor/three/three.module.js";

/** Both sides from one row: about x the same, about y and z mirrored. */
const both = (k, x, y = 0, z = 0) => ({ [`${k}_L`]: [x, y, z], [`${k}_R`]: [x, -y, -z] });
/** Feet apart, knees bent. */
const STANCE = { thigh_L: [-0.55, 0, 0.08], shin_L: [0.65, 0, 0], foot_L: [-0.1, 0, 0], thigh_R: [0.3, 0, -0.08], shin_R: [0.4, 0, 0], foot_R: [-0.35, 0, 0] };
export const POSES = {
  hover: { spine: [0.02, 0, 0], head: [0.05, 0, 0], ...both("upperarm", 0.12, 0, 0.42), ...both("forearm", -0.4), thigh_L: [-0.42, 0, 0.05], shin_L: [0.85, 0, 0], thigh_R: [0.02, 0, -0.05], shin_R: [0.22, 0, 0], ...both("foot", 0.95) },
  glide: { spine: [-0.12, 0, 0], head: [-0.75, 0, 0], ...both("upperarm", 0.42, 0, 0.4), ...both("forearm", -0.18), thigh_L: [0.02, 0, 0.03], shin_L: [0.3, 0, 0], thigh_R: [0.1, 0, -0.03], shin_R: [0.08, 0, 0], ...both("foot", 1.3) },
  boost: { spine: [-0.1, 0.12, 0], head: [-0.95, 0, 0], upperarm_R: [-2.95, 0, -0.06], forearm_R: [-0.1, 0, 0], upperarm_L: [0.3, 0, 0.16], forearm_L: [-0.15, 0, 0], thigh_L: [-0.3, 0, 0.02], shin_L: [0.75, 0, 0], thigh_R: [0.08, 0, -0.02], shin_R: [0.04, 0, 0], ...both("foot", 1.35) },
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
const BONES = [...new Set(Object.values(POSES).flatMap(Object.keys))], e = new Euler(), q = new Quaternion();

/** The poses of one figure o (its Object3D). → {to(name | null, tau s), step(dt), apply(keep), w: how much of them shows}. */
export function createPose(o) {
  const B = new Map(), at = new Map(); for (const k of BONES) { const b = o.getObjectByName(k); if (b) B.set(k, b); }
  let want = null, base = null, tau = 0.12, low = 0; const hips = o.getObjectByName("hips");
  return {
    get name() { return want; }, get shown() { return [...at.values()].some((a) => a.w > 0.01) || low > 0.001; },
    /** under: the pose of the bones `name` leaves alone. */
    to(name, t = 0.12, under = null) { want = name; tau = t; base = under; },
    step(dt) {
      const P = { ...POSES[base], ...POSES[want] }, k = 1 - Math.exp(-dt / tau);
      for (const n of BONES) { const p = P[n]; let a = at.get(n); if (!a) { if (!p) continue; at.set(n, (a = { w: 0, r: [...p] })); } a.w += ((p ? 1 : 0) - a.w) * k; if (p) for (let i = 0; i < 3; i++) a.r[i] += (p[i] - a.r[i]) * k; }
      low += ((want && !base ? drop(P) : 0) - low) * k;
    },
    apply(keep) {
      if (hips && low > 0.001) { keep(hips); hips.position.y -= low; }
      for (const [n, a] of at) { const b = B.get(n); if (!b || a.w < 0.01) continue; keep(b); b.quaternion.slerp(q.setFromEuler(e.set(a.r[0], a.r[1], a.r[2], "YXZ")), a.w); }
    },
  };
}
