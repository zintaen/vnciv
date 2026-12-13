// The player's own figure: a runtime layer over the clips (acceptance 2026-12-08, the reference's posture; others' figures
// and the crowd play the clips as they are). After the mixer, each frame (chars.js Character.layer):
// - running, the hips at their standing height (the clips' knees bend lower: up to 7 % low) as far as the planted feet
//   reach, and the trunk leaning forward with the speed (the reference's hips → head: ~9° walking, ~11° at 9.3 and 12 m/s);
// - charging a jump (fun mode's C), a crouch that deepens with the charge;
// - running along a wall, the body rolled with the feet toward the wall (as the reference's), not the upright ground gait.
// - over the gait, a planted foot stays where it was set down (a foot lock): a turn or a stop slid the stance foot with
//   the body (a 180° turn 77–88 cm, the reference's 53); lifted, it eases back to the clip's place (LOCK.tau).
// The legs are re-solved after the hips move (two bones, the knee a hinge), so the feet stay where the clip put them.
import { Euler, Quaternion, Vector3 } from "../../vendor/three/three.module.js";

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

/**
 * Pure 3-phase martial easing curve over normalized swing progress `t` in (0, 1):
 * - `windup`: anticipation coil over [0, 0.28]
 * - `impact`: explosive snap over (0.16, 0.32], held crisp through 0.52, then smooth damped retract
 * - `active`: smooth envelope tapering in/out at swing boundaries
 */
export function meleeCurve(t) {
  const u = Math.max(0, Math.min(1, t || 0));
  if (u <= 0 || u >= 1) return { windup: 0, impact: 0, active: 0 };
  const windup = u < 0.25 ? Math.pow(Math.sin((u / 0.25) * Math.PI), 1.2) : 0;
  let impact = 0;
  if (u > 0.15 && u <= 0.28) {
    const p = (u - 0.15) / 0.13;
    impact = 1 - Math.pow(1 - p, 3);
  } else if (u > 0.28 && u <= 0.56) {
    impact = 1 - 0.08 * ((u - 0.28) / 0.28);
  } else if (u > 0.56) {
    const p = (u - 0.56) / 0.44;
    const sm = p * p * (3 - 2 * p);
    impact = 0.92 * (1 - sm);
  }
  const active = u < 0.10 ? u / 0.10 : u > 0.84 ? (1 - u) / 0.16 : 1;
  return { windup, impact, active: Math.max(0, Math.min(1, active)) };
}

const _q = new Quaternion(), _q2 = new Quaternion(), _q3 = new Quaternion(), _qt = new Quaternion();
const _e = new Euler(0, 0, 0, "YXZ");
const _p = new Vector3(), _k = new Vector3(), _a = new Vector3(), _v = new Vector3(), _w = new Vector3();
const AX = new Vector3(1, 0, 0), UP_AXIS = new Vector3(0, 1, 0), AZ = new Vector3(0, 0, 1);

/** Turn bone b by the world-space rotation q (its parent's world matrix current). */
function turnW(b, q) {
  b.parent.getWorldQuaternion(_q2);
  b.quaternion.premultiply(_q2.clone().invert().multiply(q).multiply(_q2)); // (parent⁻¹ · q · parent, then the bone's own)
}

function slerpYXZ(b, rx, ry, rz, w) {
  if (!b || w <= 1e-4) return;
  _qt.setFromEuler(_e.set(rx, ry, rz, "YXZ"));
  b.quaternion.slerp(_qt, Math.min(1, w));
}

function slerpMulYXZ(b, rx, ry, rz, w) {
  if (!b || w <= 1e-4) return;
  _q2.copy(b.quaternion).multiply(_qt.setFromEuler(_e.set(rx, ry, rz, "YXZ")));
  b.quaternion.slerp(_q2, Math.min(1, w));
}

/** A layer for one Character c: returns c.layer's function. st: {v (m/s), pose (a clip or null), crouch 0..1, wall -1..1, living?}. */
export function playerLayer(c, rig) {
  const o = c.object, B = {}, bone = (n) => (B[n] ??= o.getObjectByName(n));
  const s = { lean: 0, lift: 0, crouch: 0, roll: 0, stance: 0, blockW: 0, fallW: 0, pedalW: 0, combatHold: 0 };
  const st = { v: 0, pose: null, crouch: 0, wall: 0, dt: 0, living: null };
  const idleHip = (rig.hip - 0.008); // (the idle clip's hips, reference size)
  const lock = { L: { p: null, off: new Vector3(), release: false }, R: { p: null, off: new Vector3(), release: false } }; // (per foot: the locked ankle, world; the offset easing out)
  const lastRoot = new Vector3(NaN, NaN, NaN);
  let idleT = 0, livClock = 0;
  const held = () => lock.L.p || lock.R.p || lock.L.off.lengthSq() + lock.R.off.lengthSq() > 1e-8;
  const fn = (ch, dt = st.dt) => { // (dt: the mixer's step, so a figure driven without the mode's frame still eases)
    const stepDt = Math.max(0, dt || 0);
    livClock += stepDt;
    const liv = st.living;
    const punching = !!((liv?.punchT || 0) > 0 && (liv?.punchT || 0) < 1);
    const blocking = !!(liv?.block && !punching);
    const falling = !!(liv?.knockdown || liv?.ko);
    const pedaling = liv?.pedalPhase != null;
    if (punching || blocking) s.combatHold = 0.22; else s.combatHold = Math.max(0, s.combatHold - stepDt);

    const kSlow = 1 - Math.exp(-stepDt / LAYER_TAU);
    const kFast = 1 - Math.exp(-stepDt / 0.045);
    const kHold = 1 - Math.exp(-stepDt / 0.09);
    s.stance += ((punching || blocking || s.combatHold > 0 ? 1 : 0) - s.stance) * kHold;
    s.blockW += ((blocking ? 1 : 0) - s.blockW) * kFast;
    s.fallW += ((falling ? 1 : 0) - s.fallW) * (1 - Math.exp(-stepDt / 0.035));
    s.pedalW += ((pedaling ? 1 : 0) - s.pedalW) * (1 - Math.exp(-stepDt / 0.035));

    const hasLiv = !!(
      punching || blocking || falling || pedaling || liv?.rowPhase != null || liv?.dizzy ||
      s.stance > 1e-3 || s.blockW > 1e-3 || s.fallW > 1e-3 || s.pedalW > 1e-3
    );
    const gait = !st.pose;
    idleT = gait && st.v < 0.05 ? idleT + stepDt : 0;
    s.lean += ((gait ? lerpT(LEAN, st.v) : 0) - s.lean) * kSlow;
    s.lift += ((gait && !st.wall ? lerpT(LIFT, st.v) : 0) - s.lift) * kSlow;
    s.crouch += ((gait ? st.crouch : 0) - s.crouch) * kSlow;
    s.roll += (st.wall * WALL_ROLL - s.roll) * kSlow;
    if (!hasLiv && Math.abs(s.lean) + s.lift + s.crouch + Math.abs(s.roll) < 1e-3 && !(gait && !st.wall && st.v > 0.05) && !held()) {
      o.updateMatrixWorld(true);
      o.getWorldPosition(lastRoot);
      lock.L.release = lock.R.release = false;
      return;
    }
    const hips = bone("hips"), spine = bone("spine"), head = bone("head");
    if (!hips || !spine) return;
    const undo = (ch.undo = []), keep = (b) => undo.push([b, b.quaternion.clone(), b === hips ? b.position.y : null]);
    const boneList = ["hips", "spine", "head", "thigh_L", "shin_L", "foot_L", "thigh_R", "shin_R", "foot_R"];
    if (hasLiv) boneList.push("upperarm_L", "forearm_L", "hand_L", "upperarm_R", "forearm_R", "hand_R");
    for (const n of boneList) if (bone(n)) keep(bone(n));
    o.updateMatrixWorld(true);
    const scale = o.getWorldScale(_v).y, legs = ["L", "R"].map((sd) => ({ t: bone("thigh_" + sd), s: bone("shin_" + sd), f: bone("foot_" + sd), m: lock[sd] })).filter((l) => l.t && l.s && l.f);
    const root = o.getWorldPosition(_w), rootX = root.x, rootY = root.y, rootZ = root.z;
    const jumpCap = Math.max(1.5, st.v * Math.max(stepDt, 0.05) * 2.5 + 1.0) * scale;
    const jumped = Number.isFinite(lastRoot.x) && (Math.hypot(rootX - lastRoot.x, rootZ - lastRoot.z) > jumpCap || Math.abs(rootY - lastRoot.y) > 1.5 * scale);
    lastRoot.set(rootX, rootY, rootZ);
    const ground = rootY + (rig.ankle + 0.04) * scale, fade = Math.exp(-stepDt / LOCK.tau), locking = gait && !st.wall;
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
    if (s.lift > 1e-3 && gait && s.fallW < 0.1) { // (only over the gait: a clip's own low hips, the roll's tuck, are no knees to straighten)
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
    const hipsParentY = hips.parent.getWorldScale(_v).y;
    if (dy) { hips.position.y += dy / hipsParentY; o.updateMatrixWorld(true); }
    if (s.roll) { hips.quaternion.premultiply(_q.setFromAxisAngle(AZ, s.roll)); o.updateMatrixWorld(true); }
    const lean = s.lean + s.crouch * CROUCH.lean;
    if (lean && s.fallW < 0.2) { spine.quaternion.multiply(_q.setFromAxisAngle(AX, lean)); head?.quaternion.multiply(_q.setFromAxisAngle(AX, -lean * 0.5)); }
    // the legs: the ankles back where the clip put them (skip when living pedaling, kick, or knockdown drives legs explicitly)
    const kickActive = punching && ((liv.punchStep | 0) === 2);
    const skipLegIk = pedaling || kickActive || s.fallW > 0.05 || s.pedalW > 0.05;
    if (!skipLegIk) for (const l of legs) {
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

    // Living-world procedural overlays (real pedaling, boat paddling, 3-phase fluent punches/kick, guard, grounded knockdown, dizzy)
    if (hasLiv) {
      const uaL = bone("upperarm_L"), faL = bone("forearm_L"), uaR = bone("upperarm_R"), faR = bone("forearm_R");
      const thL = bone("thigh_L"), shL = bone("shin_L"), thR = bone("thigh_R"), shR = bone("shin_R"), ftR = bone("foot_R");

      if (s.fallW > 0.01) {
        const fw = s.fallW;
        hips.position.y -= (Math.max(0.25, rig.hip - 0.16) * scale * fw) / hipsParentY;
        hips.quaternion.premultiply(_q.setFromAxisAngle(AX, -Math.PI * 0.46 * fw));
        if (liv?.ragdollRoll) hips.quaternion.multiply(_q.setFromAxisAngle(AZ, liv.ragdollRoll * fw));
        slerpYXZ(uaL, -0.25, 0.15, 0.72, fw);
        slerpYXZ(faL, -0.45, 0, 0, fw);
        slerpYXZ(uaR, -0.25, -0.15, -0.72, fw);
        slerpYXZ(faR, -0.45, 0, 0, fw);
        slerpYXZ(thL, -0.22, 0, 0.14, fw);
        slerpYXZ(shL, 0.42, 0, 0, fw);
        slerpYXZ(thR, -0.22, 0, -0.14, fw);
        slerpYXZ(shR, 0.42, 0, 0, fw);
      } else {
        if (s.pedalW > 0.01 && liv?.pedalPhase != null) {
          const ph = liv.pedalPhase, pw = s.pedalW;
          slerpMulYXZ(thL, Math.sin(ph) * 0.55 - 0.55, 0, 0, pw);
          slerpMulYXZ(shL, Math.max(0.15, (1 - Math.sin(ph)) * 0.65), 0, 0, pw);
          slerpMulYXZ(thR, Math.sin(ph + Math.PI) * 0.55 - 0.55, 0, 0, pw);
          slerpMulYXZ(shR, Math.max(0.15, (1 - Math.sin(ph + Math.PI)) * 0.65), 0, 0, pw);
          if (liv.standPedal) {
            hips.position.y += (0.11 * scale * pw) / hipsParentY;
            hips.quaternion.multiply(_q.setFromAxisAngle(AZ, Math.cos(ph) * 0.08 * pw));
            spine.quaternion.multiply(_q.setFromAxisAngle(AX, 0.22 * pw));
          }
        }
        if (liv?.rowPhase != null) {
          const rp = liv.rowPhase, pull = Math.sin(rp);
          spine.quaternion.multiply(_q.setFromAxisAngle(AX, pull * 0.25));
          slerpMulYXZ(uaL, -0.75 + pull * 0.45, 0, 0.08, 1);
          slerpMulYXZ(faL, -0.55 - pull * 0.35, 0, 0, 1);
          slerpMulYXZ(uaR, -0.75 + pull * 0.45, 0, -0.08, 1);
          slerpMulYXZ(faR, -0.55 - pull * 0.35, 0, 0, 1);
        }

        // Smooth combat guard stance base while punching or recovering
        if (s.stance > 0.01 || punching) {
          const gw = punching ? 1 : s.stance;
          if (!pedaling && liv?.rowPhase == null) {
            hips.position.y -= (0.04 * scale * gw) / hipsParentY;
            slerpYXZ(uaL, -0.82, -0.22, -0.18, gw * 0.9);
            slerpYXZ(faL, -1.82, 0, 0, gw * 0.9);
            slerpYXZ(uaR, -0.76, 0.22, 0.18, gw * 0.9);
            slerpYXZ(faR, -1.85, 0, 0, gw * 0.9);
          }
        }

        if (punching) {
          const u = Math.max(0, Math.min(1, liv.punchT));
          const { windup, impact, active } = meleeCurve(u);
          const step = liv.punchStep | 0;

          if (step === 0) {
            // Right straight jab: coil right on windup, whip hip & spine left on extension, left fist guards chin
            const hipY = -0.14 * windup + 0.22 * impact;
            const spX = 0.06 * windup + 0.16 * impact;
            const spY = -0.24 * windup + 0.44 * impact;
            slerpMulYXZ(hips, 0, hipY, 0, active);
            slerpMulYXZ(spine, spX, spY, 0, active);
            if (head) slerpMulYXZ(head, -spX * 0.65, -spY * 0.95, 0, active);

            // Punching right arm aims horizontally at shoulder height along +Z (compensates spine +0.16 lean and +0.44 turn)
            const rX = -0.76 + 0.34 * windup - 1.02 * impact;
            const rY = 0.22 - 0.32 * windup - 0.54 * impact;
            const rZ = 0.18 - 0.30 * windup - 0.10 * impact;
            const rEl = -1.85 - 0.12 * windup + 1.77 * impact;
            slerpYXZ(uaR, rX, rY, rZ, active);
            slerpYXZ(faR, Math.min(-0.08, rEl), 0, 0, active);
            // Off-hand tight chin guard
            slerpYXZ(uaL, -0.88 - 0.08 * impact, -0.24, -0.20, active);
            slerpYXZ(faL, -1.96, 0, 0, active);
          } else if (step === 1) {
            // Sweeping left hook: abduct shoulder horizontally + whip torso right
            const hipY = 0.14 * windup - 0.28 * impact;
            const spX = 0.05 * windup + 0.16 * impact;
            const spY = 0.30 * windup - 0.64 * impact;
            slerpMulYXZ(hips, 0, hipY, 0, active);
            slerpMulYXZ(spine, spX, spY, 0, active);
            if (head) slerpMulYXZ(head, -spX * 0.6, -spY * 0.92, 0, active);

            // Explicit Ry(yawY) * Rz(abductZ) swings elbow out & horizontally whips fist forward-across
            if (uaL) {
              const abd = 1.32 * windup + 1.46 * impact + 0.20 * Math.max(0, 1 - windup - impact);
              const yaw = 0.36 * windup - 0.68 * impact;
              _q2.setFromAxisAngle(UP_AXIS, yaw).multiply(_q3.setFromAxisAngle(AZ, abd));
              uaL.quaternion.slerp(_q2, Math.min(1, active));
            }
            slerpYXZ(faL, -1.32, 0, 0, active);
            // Off-hand tight chin guard
            slerpYXZ(uaR, -0.88 - 0.08 * impact, 0.24, 0.22, active);
            slerpYXZ(faR, -1.98, 0, 0, active);
          } else {
            // Front push-kick: chamber knee high -> snap shin forward -> counterbalance torso back
            const reChamber = u > 0.55 ? 0.55 * Math.sin(((u - 0.55) / 0.45) * Math.PI) : 0;
            const chamber = Math.min(1, windup + reChamber);
            hips.position.y -= (0.04 * scale * active) / hipsParentY;
            slerpMulYXZ(hips, 0, 0.18 * impact, 0, active);
            const spX = -0.14 * windup - 0.30 * impact;
            const spY = -0.12 * windup + 0.26 * impact;
            slerpMulYXZ(spine, spX, spY, 0, active);
            if (head) slerpMulYXZ(head, -spX * 0.85, -spY * 0.75, 0, active);

            // Planted left leg brace
            const legW = Math.min(1, active);
            slerpYXZ(thL, -0.22 * (chamber + impact * 0.8), 0, 0.08, legW);
            slerpYXZ(shL, 0.38 * (chamber + impact * 0.8), 0, 0, legW);

            // Kicking right leg: high thigh lift + knee chamber snapping into push-kick
            const thPitch = -Math.min(1.62, 1.56 * windup + 1.48 * impact + 0.55 * reChamber);
            const shBend = Math.max(0.08, 1.78 * chamber * (1 - 0.90 * impact) + 0.10 * impact);
            slerpYXZ(thR, thPitch, -0.05 * impact, -0.05, legW);
            slerpYXZ(shR, shBend, 0, 0, legW);
            slerpYXZ(ftR, 0.28 * windup - 0.26 * impact, 0, 0, legW);

            // Dynamic arm counterbalance
            slerpYXZ(uaR, -0.45 * windup + 0.48 * impact, -0.10, -0.35 * impact, active);
            slerpYXZ(faR, -1.15, 0, 0, active);
            slerpYXZ(uaL, -0.92, -0.16, 0.24, active);
            slerpYXZ(faL, -1.85, 0, 0, active);
          }
        } else if (s.blockW > 0.01) {
          const bw = s.blockW;
          hips.position.y -= (0.065 * scale * bw) / hipsParentY;
          slerpMulYXZ(spine, 0.18, 0, 0, bw);
          if (head) slerpMulYXZ(head, 0.10, 0, 0, bw);
          slerpYXZ(uaL, -1.06, -0.24, -0.20, bw);
          slerpYXZ(faL, -2.05, 0, 0, bw);
          slerpYXZ(uaR, -1.06, 0.24, 0.20, bw);
          slerpYXZ(faR, -2.05, 0, 0, bw);
        }

        if (liv?.dizzy) {
          const wob = Math.sin(livClock * 6.0) * 0.14;
          spine.quaternion.multiply(_q.setFromAxisAngle(AZ, wob));
          head?.quaternion.multiply(_q.setFromAxisAngle(AZ, -wob * 1.3));
        }
      }
      o.updateMatrixWorld(true);
    }
  };
  fn.st = st; fn.s = s;
  return fn;
}
