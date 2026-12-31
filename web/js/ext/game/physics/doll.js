// A person who falls: eleven limbs with their joints and some muscle, from the pose the figure has now; the figure's
// bones follow them until it lies still, then the game's own getting-up takes over (pose.js). No blood, no broken limbs.
// The rig's bones have no turn of their own at rest (chars.json), so a limb's frame is its bone's.
import { Quaternion, Vector3 } from "../../../vendor/three/three.module.js";

// bone: [of, its joint in the parent's frame, kg, shape (m, from the bone, hanging down −y, front +z), joint]
const X = (s) => ({
  thigh: ["hips", [0.095 * s, 0, 0], 8, [{ rod: [0.12, 0.07], at: [0, -0.187, 0] }], { cone: [1, 0.45], out: [0, -Math.cos(0.5), Math.sin(0.5)], twist: 0.35, tone: 4 }],
  shin: ["thigh", [0, -0.3733, 0], 3.5, [{ rod: [0.14, 0.05], at: [0, -0.19, 0] }], { hinge: [0.05, 2.3], tone: 2 }],
  foot: ["shin", [0, -0.373, 0], 1, [{ box: [0.045, 0.03, 0.11], at: [0, -0.035, 0.06] }], { hinge: [-0.3, 1], tone: 0.3 }], // (the whole shoe: with its heel alone the toes stood 12 cm deep in a wheel)
  upperarm: ["spine", [0.16 * s, 0.2806, 0.029], 2, [{ rod: [0.07, 0.045], at: [0, -0.114, 0] }], { cone: [1.1, 0.75], out: [0.45 * s, -0.8, 0.5], twist: 0.7, tone: 2 }],
  forearm: ["upperarm", [0, -0.2285, 0], 1.6, [{ rod: [0.13, 0.04], at: [0, -0.16, 0] }], { hinge: [-2.4, -0.1], tone: 0.6 }],
});
const LIMBS = { hips: [null, null, 11, [{ box: [0.15, 0.08, 0.1], at: [0, 0.03, 0] }]], spine: ["hips", [0, 0.146, -0.0148], 25, [{ box: [0.15, 0.17, 0.1], at: [0, 0.18, 0] }], { cone: [0.35, 0.5], out: [0, 1, 0.1], up: true, twist: 0.4, tone: 14 }], head: ["spine", [0, 0.3702, 0.0154], 5, [{ ball: 0.115, at: [0, 0.14, 0.03] }], { cone: [0.5, 0.6], out: [0, 1, 0], up: true, twist: 0.8, tone: 4 }] };
for (const [side, s] of [["_L", 1], ["_R", -1]]) for (const [k, [of, ...r]] of Object.entries(X(s))) LIMBS[k + side] = [of === "hips" || of === "spine" ? of : of + side, ...r];
export const limbs = LIMBS;
let count = 0; // (each person's limbs are one group: engine.js)
const NAMES = Object.keys(LIMBS), q = new Quaternion(), q2 = new Quaternion(), p = new Vector3(), n = new Vector3();

/** @param o the figure's Object3D; v, w: the speed (m/s) and spin (rad/s) it is thrown with (scene); floor: y no limb starts under; seat: y of its hips when it goes down off a seat (then it starts as it sat; true: just as it is drawn, it sits there still); tip: [x, z, rad]: leaning that much about that way of travel, + to the right, and going over on that side; flail: m/s the arms fly out and the shins forward with (who only drops keeps the pose they sat in all the way down). → {apply(weight), lie(), still, step(dt), hips, drop()}. */
export function createDoll(E, o, v = [0, 0, 0], w = [0, 0, 0], floor = -Infinity, seat = null, tip = null, flail = 0) {
  const B = {}; for (const k of NAMES) if (!(B[k] = o.getObjectByName(k))) return null;
  const sat = []; if (seat != null && seat !== true) for (const [k, a] of [["thigh", -1.25], ["shin", 1.4], ["upperarm", -0.8], ["forearm", -0.5]]) for (const s of ["_L", "_R"]) { const b = B[k + s]; sat.push([b, b.quaternion.clone()]); b.quaternion.setFromAxisAngle(n.set(1, 0, 0), a); }
  o.updateMatrixWorld(true); const scale = B.head.getWorldPosition(p).distanceTo(B.spine.getWorldPosition(n)) / 0.3705, light = scale < 0.9 ? scale ** 3 : 1, /* (a child: its own size and weight) */ L = {}, mul = (a, k) => a.map((x) => x * k), c = B.hips.getWorldPosition(new Vector3());
  let low = Infinity; const at = NAMES.map((k) => { const P = B[k].getWorldPosition(new Vector3()), Q = B[k].getWorldQuaternion(new Quaternion()); low = Math.min(low, P.y + (/^foot/.test(k) ? 0.05 : 0)); return [P, Q]; }), lift = seat === true ? 0 : seat != null ? seat - c.y : Math.max(0, floor + 0.12 - low), foot = p.set(c.x, floor - lift, c.z).clone(); if (tip) { // (he goes over with it: about the line on the ground under him)
    const k = new Vector3(tip[0], 0, tip[1]), T = new Quaternion().setFromAxisAngle(k, tip[2]); w = k.multiplyScalar(Math.sign(tip[2]) * 2).toArray(); for (const [P, Q] of at) { P.sub(foot).applyQuaternion(T).add(foot); Q.premultiply(T); } c.copy(foot);
  }
  for (const [b, k] of sat) b.quaternion.copy(k);
  const who = (count = (count % 1e6) + 1);
  NAMES.forEach((k, i) => {
    const [of, joint, kg, parts, J] = LIMBS[k], [P, Q] = at[i], S = E.shape(`limb ${k} ${scale.toFixed(2)}`, parts.map((s) => ({ ...(s.rod && { rod: mul(s.rod, scale) }), ...(s.box && { box: mul(s.box, scale) }), ...(s.ball && { ball: s.ball * scale }), at: mul(s.at, scale) })));
    const h = L[k] = E.make({ shape: S, kg: kg * light, p: [P.x, P.y + lift, P.z], q: Q.toArray(), limb: who, own: k === "spine" ? 2 : /^forearm/.test(k) ? 1 : 0, friction: 0.7, restitution: 0.02, drag: 0.15, spin: 0.8, solid: true, awake: true }); if (!h) return;
    n.set(...w).cross(p.copy(P).sub(c)); const V = [v[0] + n.x, v[1] + n.y, v[2] + n.z]; if (flail && /arm|shin/.test(k)) { n.set(...(/arm/.test(k) ? [k.endsWith("_L") ? 1 : -1, 0.5, 0.3] : [0, 0.2, 1])).applyQuaternion(at[0][1]).multiplyScalar(flail * (/upper/.test(k) ? 0.5 : 1)); V[0] += n.x; V[1] += n.y; V[2] += n.z; } E.setVelocity(h, V);
    if (of) E.joint(L[of], h, { ...J, steps: [14, 3], pa: mul(joint, scale), pb: [0, 0, 0] });
  });
  const all = Object.values(L), d = {
    L, t: 0, calm: 0, sag: 0, roll: 0, get still() { return d.calm > 0.35 || d.t > 3.5; }, get hips() { return L.hips.p; },
    step(dt) { d.t += dt; for (const h of all) E.read(h); d.calm = Math.hypot(...E.velocity(L.hips)) < 0.25 && Math.hypot(...E.velocity(L.spine)) < 0.3 && all.every((h) => Math.hypot(...E.velocity(h)) < 0.4) /* (no leg on its way down still) */ ? d.calm + dt : 0;
      if (d.t < 1.5 && L.spine && !d.calm) { // whoever goes down forwards or on a side throws his hands out before him: both, or the one on that side; what they push the body pushes back
        q.fromArray(L.spine.q); const up = n.set(0, 1, 0).applyQuaternion(q).toArray(), lean = Math.hypot(up[0], up[2]), high = L.spine.p[1] - floor > 0.3 * scale; if (high && lean > 0.2) for (const [e, s] of [["_L", 1], ["_R", -1]]) {
          const F = p.set(0, 0, 1).applyQuaternion(q), fore = (F.x * up[0] + F.z * up[2]) / lean, S = p.set(s, 0, 0).applyQuaternion(q), side = (S.x * up[0] + S.z * up[2]) / lean, x = Math.min(1, Math.max(0, Math.max(fore, side) - 0.2) * 2) * Math.min(1, (lean - 0.2) * 4); if (!x) continue;
          const u = L["upperarm" + e], h = L["forearm" + e], hand = p.set(0, -0.26 * scale, 0).applyQuaternion(q2.fromArray(h.q)).add(n.fromArray(h.p)).toArray(); if (hand[1] - floor < 0.1 * scale) continue; const V = E.velocity(h), V0 = E.velocity(L.spine), J = [0, 1, 2].map((i) => x * light * dt * (280 * (u.p[i] + scale * (i === 1 ? -0.3 : (0.55 * up[i]) / lean) - hand[i]) - 18.5 * (V[i] - V0[i])));
          E.hit(h, J, hand); E.hit(L.spine, J.map((j) => -j), u.p); } }
      if (!d.tips && d.sag < 0.5 && L.hips.p[1] - floor < 0.25 * scale) { // (thrown down, nobody holds himself up: the trunk goes on over, back or to a side and not down over his own legs; it stood on the seat of its trousers for 1 to 2 s, balanced, and sank)
        const U = n.set(0, 1, 0).applyQuaternion(q.fromArray(L.spine.q)).toArray(); if (U[1] > 0.35) { d.sag += dt;
          const [a, b] = [L.foot_L.p, L.foot_R.p], g = p.set((a[0] + b[0]) / 2 - L.hips.p[0], 0, (a[2] + b[2]) / 2 - L.hips.p[2]).normalize(), k = Math.max(0, U[0] * g.x + U[2] * g.z), x = U[0] - k * g.x, z = U[2] - k * g.z, l = Math.hypot(x, z), W = (l > 0.05 ? [x / l, 0, z / l] : [g.z, 0, -g.x]).map((c) => c * light * dt * 260); // (25 kg at 8 m/s²)
          E.wake(L.spine); E.hit(L.spine, W, n.set(0, 0.3 * scale, 0).applyQuaternion(q).add(p.fromArray(L.spine.p)).toArray()); } }
      if (d.calm && d.roll < 0.8 && L.hips.p[1] - floor < 0.25 * scale && n.set(0, 1, 0).applyQuaternion(q.fromArray(L.spine.q)).y > 0.2) { // (nor does he lie there propped on an elbow, his chest off the road: he rolls off it, on to his back, or his front if he is over that way; where something stands in the way, the other way)
        const up = n.toArray(), F = p.set(0, 0, 1).applyQuaternion(q), w = [F.x, 0, F.z].map((c) => c * (F.y < -0.2 ? 1 : -1) * (d.roll < 0.4 ? 1 : -1) * 350 * light * dt); d.roll += dt; d.calm = 1e-3; E.wake(L.spine);
        E.hit(L.spine, w, L.spine.p.map((c, i) => c + up[i] * 0.3 * scale)); }
      if (d.calm) d.tips = true; if (d.tips && d.t < 3) for (const [k, l, up, a] of [["shin", 0.37, 0.13, 9], ["forearm", 0.25, 0.1, 4]]) for (const e of ["_L", "_R"]) { const h = L[k + e]; if (p.set(0, -l * scale, 0).applyQuaternion(q.fromArray(h.q)).y < up * scale) continue; const end = p.add(n.fromArray(h.p)).toArray(); const of = L[LIMBS[k + e][0]], way = n.fromArray(h.p).sub(p.fromArray((k === "forearm" ? L.spine : of).p)).setY(0); if (way.lengthSq() < 1e-3) way.set(1, 0, 0); E.wake(h); E.hit(h, way.setLength(a * light * dt * 6).toArray(), end); d.calm = 0; } // (nobody lies there with a shin or a forearm straight up, balanced on a knee or an elbow: it tips over)
    },
    /** No limb goes into a house as it is drawn (block: world.js): the walls its bodies meet are cells of 0.5 m and stand up to 0.35 m off, and whoever was thrown at one lay in it and got up there. Before the frame's step of dt s: how fast each may still go at the wall. */
    off(block, dt) {
      for (const [k, h] of Object.entries(L)) { const [x, y, z] = h.p, r = k === "hips" ? 0.27 : 0.12, V = E.velocity(h), w = block?.house?.(x, -z, r + 0.05 + Math.hypot(V[0], V[2]) * dt); if (!w || block.roof(x, -z, w.d + 0.15) < y) continue;
        const most = Math.min(3, (r - (block.built(x, -z, 0.02) ? -w.d : w.d)) / dt), v = V[0] * w.nx - V[2] * w.ny; if (v < most && block.built(x - w.nx * (w.d + 0.1), -z - w.ny * (w.d + 0.1), 0.02)) E.setVelocity(h, [V[0] + w.nx * (most - v), V[1], V[2] - w.ny * (most - v)]); } // (an open hole is no wall: physics/breach.js)
    },
    /** The figure's bones as its limbs lie (weight 0–1 over the pose it has). keep(bone): called before each is changed. */
    apply(k, keep) {
      B.hips.parent.getWorldQuaternion(q2); p.fromArray(L.hips.p); B.hips.parent.worldToLocal(p); for (const b of NAMES) keep(B[b]); B.hips.position.lerp(p, k);
      for (const b of NAMES) { const of = LIMBS[b][0]; if (of) q2.fromArray(L[of].q); q.fromArray(L[b].q).premultiply(q2.invert()); B[b].quaternion.slerp(q.normalize(), k); if (!of) B[b].parent.getWorldQuaternion(q2); }
    },
    /** How it lies: {yaw: the scene heading (about y, 0 = +z) from the head to the feet, roll: about that line, 0 on its back, ±π on its face}. */
    lie() {
      const f = p.fromArray(L.hips.p).sub(n.fromArray(L.head.p)), yaw = Math.atan2(f.x, f.z), F = n.set(0, 0, 1).applyQuaternion(q.fromArray(L.spine.q)); // (F: where its chest looks)
      return { yaw, roll: Math.atan2(F.x * Math.cos(yaw) - F.z * Math.sin(yaw), F.y) };
    },
    /** It lies over something and not on the ground: where its feet are, [[x, y], …] on the map (those that are down; none: it hangs over it whole); else null. ground(x, y): the height there. */
    over(ground) {
      if (L.hips.p[1] - ground(L.hips.p[0], -L.hips.p[2]) < 0.27 * scale) return null; const f = ["_L", "_R"].map((s) => p.set(0, -0.4 * scale, 0).applyQuaternion(q.fromArray(L["shin" + s].q)).add(n.fromArray(L["shin" + s].p)).toArray()); return f.filter(([x, y, z]) => y - ground(x, -z) < 0.25 * scale).map(([x, , z]) => [x, -z]);
    },
    /** It lies still: from now on as it is, and others who fall lie beside or across it, not in it. */
    rest() { for (const h of all) E.set(h); },
    drop() { for (const h of all) E.drop(h); },
  };
  return d;
}
