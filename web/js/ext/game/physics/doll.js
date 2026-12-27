// A person who falls: eleven limbs with their joints and some muscle, from the pose the figure has now; the figure's
// bones follow them until it lies still, then the game's own getting-up takes over (pose.js). No blood, no broken limbs.
// The rig's bones have no turn of their own at rest (chars.json), so a limb's frame is its bone's.
import { Quaternion, Vector3 } from "../../../vendor/three/three.module.js";

// bone: [of, its joint in the parent's frame, kg, shape (m, from the bone, hanging down −y, front +z), joint]
const X = (s) => ({
  thigh: ["hips", [0.095 * s, 0, 0], 8, [{ rod: [0.12, 0.07], at: [0, -0.187, 0] }], { cone: [0.45, 1], out: [0, -Math.cos(0.5), Math.sin(0.5)], twist: 0.35, tone: 6 }],
  shin: ["thigh", [0, -0.3733, 0], 4.5, [{ rod: [0.14, 0.05], at: [0, -0.19, 0] }, { box: [0.045, 0.03, 0.11], at: [0, -0.4, 0.05] }], { hinge: [0.05, 2.3], tone: 5 }],
  upperarm: ["spine", [0.16 * s, 0.2806, 0.029], 2, [{ rod: [0.07, 0.045], at: [0, -0.114, 0] }], { cone: [1, 1.3], out: [0.45 * s, -0.8, 0.4], twist: 0.7, tone: 3 }],
  forearm: ["upperarm", [0, -0.2285, 0], 1.6, [{ rod: [0.12, 0.04], at: [0, -0.15, 0] }], { hinge: [-2.4, -0.1], tone: 2 }],
});
const LIMBS = { hips: [null, null, 11, [{ box: [0.15, 0.08, 0.1], at: [0, 0.03, 0] }]], spine: ["hips", [0, 0.146, -0.0148], 25, [{ box: [0.15, 0.17, 0.1], at: [0, 0.18, 0] }], { cone: [0.35, 0.5], out: [0, 1, 0.1], up: true, twist: 0.4, tone: 14 }], head: ["spine", [0, 0.3702, 0.0154], 5, [{ ball: 0.115, at: [0, 0.14, 0.03] }], { cone: [0.5, 0.6], out: [0, 1, 0], up: true, twist: 0.8, tone: 4 }] };
for (const [side, s] of [["_L", 1], ["_R", -1]]) for (const [k, [of, ...r]] of Object.entries(X(s))) LIMBS[k + side] = [of === "hips" || of === "spine" ? of : of + side, ...r];
export const limbs = LIMBS;
const NAMES = Object.keys(LIMBS), q = new Quaternion(), q2 = new Quaternion(), p = new Vector3(), n = new Vector3();

/** @param o the figure's Object3D; v, w: the speed (m/s) and spin (rad/s) it is thrown with (scene); floor: y no limb starts under; seat: y of its hips when it goes down off a seat (then it starts as it sat); tip: [x, z, rad]: leaning that much about that way of travel, + to the right, and going over on that side. → {apply(weight), lie(), still, step(dt), hips, drop()}. */
export function createDoll(E, o, v = [0, 0, 0], w = [0, 0, 0], floor = -Infinity, seat = null, tip = null) {
  const B = {}; for (const k of NAMES) if (!(B[k] = o.getObjectByName(k))) return null;
  const sat = []; if (seat != null) for (const [k, a] of [["thigh", -1.25], ["shin", 1.4], ["upperarm", -0.8], ["forearm", -0.5]]) for (const s of ["_L", "_R"]) { const b = B[k + s]; sat.push([b, b.quaternion.clone()]); b.quaternion.setFromAxisAngle(n.set(1, 0, 0), a); }
  o.updateMatrixWorld(true); const scale = B.head.getWorldPosition(p).distanceTo(B.spine.getWorldPosition(n)) / 0.3705, light = scale < 0.9 ? scale ** 3 : 1, /* (a child: its own size and weight) */ L = {}, mul = (a, k) => a.map((x) => x * k), c = B.hips.getWorldPosition(new Vector3());
  let low = Infinity; const at = NAMES.map((k) => { const P = B[k].getWorldPosition(new Vector3()), Q = B[k].getWorldQuaternion(new Quaternion()); low = Math.min(low, P.y); return [P, Q]; }), lift = seat != null ? seat - c.y : Math.max(0, floor + 0.12 - low), foot = p.set(c.x, floor - lift, c.z).clone(); if (tip) { // (he goes over with it: about the line on the ground under him)
    const k = new Vector3(tip[0], 0, tip[1]), T = new Quaternion().setFromAxisAngle(k, tip[2]); w = k.multiplyScalar(Math.sign(tip[2]) * 2).toArray(); for (const [P, Q] of at) { P.sub(foot).applyQuaternion(T).add(foot); Q.premultiply(T); } c.copy(foot);
  }
  for (const [b, k] of sat) b.quaternion.copy(k);
  NAMES.forEach((k, i) => {
    const [of, joint, kg, parts, J] = LIMBS[k], [P, Q] = at[i], S = E.shape(`limb ${k} ${scale.toFixed(2)}`, parts.map((s) => ({ ...(s.rod && { rod: mul(s.rod, scale) }), ...(s.box && { box: mul(s.box, scale) }), ...(s.ball && { ball: s.ball * scale }), at: mul(s.at, scale) })));
    const h = L[k] = E.make({ shape: S, kg: kg * light, p: [P.x, P.y + lift, P.z], q: Q.toArray(), limb: true, friction: 0.7, restitution: 0.02, drag: 0.15, spin: 0.8, solid: true, awake: true }); if (!h) return;
    n.set(...w).cross(p.copy(P).sub(c)); E.setVelocity(h, [v[0] + n.x, v[1] + n.y, v[2] + n.z]);
    if (of) E.joint(L[of], h, { ...J, pa: mul(joint, scale), pb: [0, 0, 0] });
  });
  const all = Object.values(L), d = {
    L, t: 0, calm: 0, get still() { return d.calm > 0.35 || d.t > 6; }, get hips() { return L.hips.p; },
    step(dt) { d.t += dt; for (const h of all) E.read(h); d.calm = Math.hypot(...E.velocity(L.hips)) < 0.25 && Math.hypot(...E.velocity(L.spine)) < 0.3 ? d.calm + dt : 0; },
    /** The figure's bones as its limbs lie (weight 0–1 over the pose it has). keep(bone): called before each is changed. */
    apply(k, keep) {
      B.hips.parent.getWorldQuaternion(q2); p.fromArray(L.hips.p); B.hips.parent.worldToLocal(p); for (const b of NAMES) keep(B[b]); B.hips.position.lerp(p, k);
      for (const b of NAMES) { const of = LIMBS[b][0]; if (of) q2.fromArray(L[of].q); q.fromArray(L[b].q).premultiply(q2.invert()); B[b].quaternion.slerp(q, k); if (!of) B[b].parent.getWorldQuaternion(q2); }
    },
    /** How it lies: {yaw: the scene heading (about y, 0 = +z) from the head to the feet, roll: about that line, 0 on its back, ±π on its face}. */
    lie() {
      const f = p.fromArray(L.hips.p).sub(n.fromArray(L.head.p)), yaw = Math.atan2(f.x, f.z), F = n.set(0, 0, 1).applyQuaternion(q.fromArray(L.spine.q)); // (F: where its chest looks)
      return { yaw, roll: Math.atan2(F.x * Math.cos(yaw) - F.z * Math.sin(yaw), F.y) };
    },
    drop() { for (const h of all) E.drop(h); },
  };
  return d;
}
