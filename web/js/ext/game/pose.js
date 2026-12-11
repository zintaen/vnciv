// The player's own figure: a runtime layer over the clips (acceptance 2026-12-08, the reference's posture; others' figures
// and the crowd play the clips as they are). After the mixer, each frame (chars.js Character.layer):
// - running, the hips at their standing height (the clips' knees bend lower: up to 7 % low) as far as the planted feet
//   reach, and the trunk leaning forward with the speed (the reference's hips → head: ~9° walking, ~11° at 9.3 and 12 m/s);
// - charging a jump (fun mode's C), a crouch that deepens with the charge;
// - running along a wall, the body rolled with the feet toward the wall (as the reference's), not the upright ground gait.
// - over the gait, a planted foot stays where it was set down (a foot lock): a turn or a stop slid the stance foot with
//   the body (a 180° turn 77–88 cm, the reference's 53); lifted, it eases back to the clip's place (LOCK.tau).
// The legs are re-solved after the hips move (two bones, the knee a hinge), so the feet stay where the clip put them.
import { Quaternion, Vector3 } from "../../vendor/three/three.module.js";

/** Pure: piecewise-linear table [[x, y], …] at x (clamped at its ends). */
export function lerpT(tab, x) {
  if (x <= tab[0][0]) return tab[0][1];
  for (let i = 1; i < tab.length; i++) if (x <= tab[i][0]) { const [a, p] = tab[i - 1], [b, q] = tab[i]; return p + ((q - p) * (x - a)) / (b - a); }
  return tab[tab.length - 1][1];
}
/** Spine lean added (rad) by the speed (m/s): ours lean 6.6° / 4.6° / 5.7° (hips → head) at 4.7 / 9.3 / 12 m/s, the
 * reference's 9.1° / 10.7° / 11.2°. (The spine turns about its own root, so the hips → head line turns less than it.) */
export const LEAN = [[0.5, 0], [2, 0.03], [4.7, 0.06], [9.3, 0.15], [12, 0.13]];
/** How much of the gap to the standing hips height is lifted, by speed (m/s): none standing, all once running. */
export const LIFT = [[0.5, 0], [3, 1]];
/** Crouch at a full charge: the hips down (m, reference size), the trunk forward (rad). */
export const CROUCH = { drop: 0.26, lean: 0.45 };
/** Wall run: the body's roll (rad) with the feet toward the wall. */
export const WALL_ROLL = 0.5;
/** The foot lock: released past `reach` (m, reference size) from the clip's ankle; after, the offset fades in tau (s). */
export const LOCK = { reach: 0.3, tau: 0.08 };
/** s: how fast each part of the layer follows its target. */
export const LAYER_TAU = 0.12;

const _q = new Quaternion(), _q2 = new Quaternion(), _p = new Vector3(), _k = new Vector3(), _a = new Vector3(), _v = new Vector3(), _w = new Vector3();
const AX = new Vector3(1, 0, 0), AZ = new Vector3(0, 0, 1);

/** Turn bone b by the world-space rotation q (its parent's world matrix current). */
function turnW(b, q) {
  b.parent.getWorldQuaternion(_q2);
  b.quaternion.premultiply(_q2.clone().invert().multiply(q).multiply(_q2)); // (parent⁻¹ · q · parent, then the bone's own)
}

/** A layer for one Character c: returns c.layer's function. st: {v (m/s), pose (a clip or null), crouch 0..1, wall -1..1}. */
export function playerLayer(c, rig) {
  const o = c.object, B = {}, bone = (n) => (B[n] ??= o.getObjectByName(n));
  const s = { lean: 0, lift: 0, crouch: 0, roll: 0 }, st = { v: 0, pose: null, crouch: 0, wall: 0, dt: 0 };
  const idleHip = (rig.hip - 0.008); // (the idle clip's hips, reference size)
  const lock = { L: { p: null, off: new Vector3(), release: false }, R: { p: null, off: new Vector3(), release: false } }; // (per foot: the locked ankle, world; the offset easing out)
  const lastRoot = new Vector3(NaN, NaN, NaN);
  let idleT = 0;
  const held = () => lock.L.p || lock.R.p || lock.L.off.lengthSq() + lock.R.off.lengthSq() > 1e-8;
  const fn = (ch, dt = st.dt) => { // (dt: the mixer's step, so a figure driven without the mode's frame still eases)
    const k = 1 - Math.exp(-dt / LAYER_TAU), gait = !st.pose;
    idleT = gait && st.v < 0.05 ? idleT + dt : 0;
    s.lean += ((gait ? lerpT(LEAN, st.v) : 0) - s.lean) * k;
    s.lift += ((gait && !st.wall ? lerpT(LIFT, st.v) : 0) - s.lift) * k;
    s.crouch += ((gait ? st.crouch : 0) - s.crouch) * k;
    s.roll += (st.wall * WALL_ROLL - s.roll) * k;
    if (Math.abs(s.lean) + s.lift + s.crouch + Math.abs(s.roll) < 1e-3 && !(gait && !st.wall && st.v > 0.05) && !held()) {
      o.updateMatrixWorld(true);
      o.getWorldPosition(lastRoot);
      lock.L.release = lock.R.release = false;
      return;
    }
    const hips = bone("hips"), spine = bone("spine"), head = bone("head");
    if (!hips || !spine) return;
    const undo = (ch.undo = []), keep = (b) => undo.push([b, b.quaternion.clone(), b === hips ? b.position.y : null]);
    for (const n of ["hips", "spine", "head", "thigh_L", "shin_L", "foot_L", "thigh_R", "shin_R", "foot_R"]) if (bone(n)) keep(bone(n));
    o.updateMatrixWorld(true);
    const scale = o.getWorldScale(_v).y, legs = ["L", "R"].map((sd) => ({ t: bone("thigh_" + sd), s: bone("shin_" + sd), f: bone("foot_" + sd), m: lock[sd] })).filter((l) => l.t && l.s && l.f);
    const root = o.getWorldPosition(_w), rootX = root.x, rootY = root.y, rootZ = root.z;
    const jumpCap = Math.max(1.5, st.v * Math.max(dt, 0.05) * 2.5 + 1.0) * scale;
    const jumped = Number.isFinite(lastRoot.x) && (Math.hypot(rootX - lastRoot.x, rootZ - lastRoot.z) > jumpCap || Math.abs(rootY - lastRoot.y) > 1.5 * scale);
    lastRoot.set(rootX, rootY, rootZ);
    const ground = rootY + (rig.ankle + 0.04) * scale, fade = Math.exp(-dt / LOCK.tau), locking = gait && !st.wall;
    const maxStretch = 1.5 * scale, idleReach = LOCK.reach * scale, settleSq = (0.02 * scale) ** 2;
    for (const l of legs) {
      l.A = l.f.getWorldPosition(new Vector3()); l.Q = l.f.getWorldQuaternion(new Quaternion());
      const m = l.m, down = locking && l.A.y <= ground;
      if (jumped) {
        m.p = null; m.off.set(0, 0, 0); m.release = false;
      } else if (m.p) {
        const dx = m.p.x - l.A.x, dz = m.p.z - l.A.z, d = Math.hypot(dx, dz);
        if (d > maxStretch || (idleT > 0.3 && d > idleReach)) {
          const cl = d > idleReach ? idleReach / d : 1;
          m.off.set(dx * cl, 0, dz * cl);
          m.p = null;
          m.release = true;
        } else if (!down) {
          m.off.set(dx, 0, dz);
          m.p = null;
        }
      }
      else if (!m.p) m.off.multiplyScalar(fade);
      if (down && !m.p && (!m.release || m.off.lengthSq() <= settleSq)) {
        m.p = l.A.clone().add(m.off);
        m.off.set(0, 0, 0);
        m.release = false;
      }
      l.T = m.p ? new Vector3(m.p.x, l.A.y, m.p.z) : l.A.clone().add(m.off);
    }
    // the hips' move (m, world): up toward the standing height as far as the planted feet reach, down for the crouch
    let dy = 0;
    if (s.lift > 1e-3 && gait) { // (only over the gait: a clip's own low hips, the roll's tuck, are no knees to straighten)
      const hy = (hips.getWorldPosition(_p).y - o.getWorldPosition(_w).y) / scale;
      dy = Math.max(0, idleHip - hy) * s.lift * scale;
      const R = (rig.leg[0] + rig.leg[1]) * scale * 0.98;
      for (const l of legs) {
        if (l.A.y > ground) continue; // (a foot in the air lets the hips up; a planted one holds them within its reach)
        const P = l.t.getWorldPosition(_p), dxz = Math.hypot(P.x - l.T.x, P.z - l.T.z);
        dy = Math.min(dy, Math.max(0, Math.sqrt(Math.max(0, R * R - dxz * dxz)) - (P.y - l.T.y)));
      }
    }
    dy -= s.crouch * CROUCH.drop * scale;
    if (dy) { hips.position.y += dy / hips.parent.getWorldScale(_v).y; o.updateMatrixWorld(true); }
    if (s.roll) { hips.quaternion.premultiply(_q.setFromAxisAngle(AZ, s.roll)); o.updateMatrixWorld(true); }
    const lean = s.lean + s.crouch * CROUCH.lean;
    if (lean) { spine.quaternion.multiply(_q.setFromAxisAngle(AX, lean)); head?.quaternion.multiply(_q.setFromAxisAngle(AX, -lean * 0.5)); }
    // the legs: the ankles back where the clip put them (the roll swings the feet with the body: a wall run's feet are off the ground)
    for (const l of legs) {
      if (!dy && l.T.distanceToSquared(l.A) < 1e-8) continue;
      o.updateMatrixWorld(true);
      const P = l.t.getWorldPosition(_p), K = l.s.getWorldPosition(_k), A = l.f.getWorldPosition(_a);
      const a = K.distanceTo(P), b = A.distanceTo(K), L = Math.min(a + b - 1e-4, Math.max(Math.abs(a - b) + 1e-4, l.T.distanceTo(P)));
      const now = _v.subVectors(P, K).angleTo(_w.subVectors(A, K)), want = Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - L * L) / (2 * a * b))));
      const hinge = _w.copy(AX).applyQuaternion(l.t.getWorldQuaternion(_q)); // (the knee turns about the thigh's x: more bend = the shin back)
      turnW(l.s, _q2.setFromAxisAngle(hinge, now - want).clone());
      o.updateMatrixWorld(true);
      l.f.getWorldPosition(A);
      turnW(l.t, _q.setFromUnitVectors(_v.subVectors(A, P).normalize(), _w.subVectors(l.T, P).normalize()).clone());
      o.updateMatrixWorld(true);
      l.f.quaternion.copy(l.s.getWorldQuaternion(_q).invert().multiply(l.Q)); // (the sole as the clip had it)
    }
  };
  fn.st = st; fn.s = s;
  return fn;
}
