// The player's & active NPCs' skeletal runtime layer over animation clips (acceptance 2026-12-08, the reference's posture,
// plus living-world GTA melee, hit-react, knockdown/getup, motorbike/bicycle stopped foot-down, handlebar steer, and carjacking).
import { bend, giveWay, joints, LIMITS, SPREAD, within } from "./people/limits.js";
import { Euler, Matrix4, Quaternion, Vector3 } from "../../vendor/three/three.module.js";
import { endRise, poseRise, riseReady, stance } from "./rise.js";
import { poseClimb } from "./climb.js";

/** Pure: piecewise-linear table [[x, y], …] at x (clamped at its ends). */
export function lerpT(tab, x) {
  if (x <= tab[0][0]) return tab[0][1];
  for (let i = 1; i < tab.length; i++) if (x <= tab[i][0]) { const [a, p] = tab[i - 1], [b, q] = tab[i]; return p + ((q - p) * (x - a)) / (b - a); }
  return tab[tab.length - 1][1];
}
/** Spine lean added (rad) by the speed (m/s): ours lean 6.6° / 4.6° / 5.7° (hips → head) at 4.7 / 9.3 / 12 m/s. */
export const LEAN = [[0.5, 0], [2, 0.03], [4.7, 0.06], [9.3, 0.15], [12, 0.13]];
/** How much of the gap to the standing hips height is lifted, by speed (m/s): none standing, all once running. */
export const LIFT = [[0.5, 0], [3, 1]];
/** The foot lock: released past `reach` (m, reference size) from the clip's ankle or when coming to rest; after, the offset fades in tau (s). */
export const LOCK = { reach: 0.3, tau: 0.08 };
/** s: how fast each part of the layer follows its target. */
export const LAYER_TAU = 0.12;

/**
 * Pure 3-phase martial easing curve over normalized swing progress `t` in (0, 1):
 * - `windup`: anticipation coil over [0, 0.25]
 * - `impact`: explosive snap over (0.15, 0.28], held crisp through 0.56, then smooth damped retract
 * - `active`: smooth envelope tapering in/out at swing boundaries
 */
export function meleeCurve(t) {
  const u = Math.max(0, Math.min(1, t || 0));
  if (u <= 0 || u >= 1) return { windup: 0, impact: 0, active: 0 };
  const windup = u < 0.21 ? Math.pow(Math.sin((u / 0.21) * Math.PI), 1.15) : 0;
  let impact = 0;
  if (u > 0.14 && u <= 0.28) {
    const p = (u - 0.14) / 0.14;
    impact = 1 - Math.pow(1 - p, 3);
  } else if (u > 0.28 && u <= 0.48) {
    impact = 1 - 0.05 * ((u - 0.28) / 0.20);
  } else if (u > 0.48) {
    const p = (u - 0.48) / 0.52;
    const sm = p * p * (3 - 2 * p);
    impact = 0.95 * (1 - sm);
  }
  const active = u < 0.08 ? u / 0.08 : u > 0.82 ? (1 - u) / 0.18 : 1;
  return { windup, impact, active: Math.max(0, Math.min(1, active)) };
}

export const FINGERS = ["index", "middle", "ring", "pinky"];
const BASE_BONES = ["hips", "spine", "head", "thigh_L", "shin_L", "foot_L", "thigh_R", "shin_R", "foot_R", "upperarm_L", "forearm_L", "hand_L", "upperarm_R", "forearm_R", "hand_R"];
export const HAND_BONES = [];
for (const sd of ["L", "R"]) {
  for (const f of FINGERS) HAND_BONES.push(`${f}_1_${sd}`, `${f}_2_${sd}`);
  HAND_BONES.push(`thumb_1_${sd}`, `thumb_2_${sd}`);
}
const TWO_WHEELERS = new Set(["scooter", "underbone", "bicycle"]);

const _q = new Quaternion(), _q2 = new Quaternion(), _q3 = new Quaternion(), _qt = new Quaternion();
const _qTh0 = new Quaternion(), _qSh0 = new Quaternion(), _qFt0 = new Quaternion();
const _qTh1 = new Quaternion(), _qSh1 = new Quaternion(), _qFt1 = new Quaternion(), _qFtLevel = new Quaternion();
const _e = new Euler(0, 0, 0, "YXZ"), _eXyz = new Euler(0, 0, 0, "XYZ"), _m4 = new Matrix4();
const _p = new Vector3(), _k = new Vector3(), _a = new Vector3(), _v = new Vector3(), _w = new Vector3(), _tgt = new Vector3();
const _vX = new Vector3(), _vY = new Vector3(), _vZ = new Vector3(), _vPole = new Vector3(), _front = new Vector3();
const _pL = new Vector3(), _pR = new Vector3();
const _ikOut = {
  knee: { x: 0, y: 0, z: 0 },
  target: { x: 0, y: 0, z: 0 },
  upDir: { x: 0, y: 0, z: 0 },
  loDir: { x: 0, y: 0, z: 0 },
  poleNorm: { x: 0, y: 0, z: 0 },
  dn: { x: 0, y: 0, z: 0 },
  dist: 0,
};
const AX = new Vector3(1, 0, 0), UP_AXIS = new Vector3(0, 1, 0), AZ = new Vector3(0, 0, 1);

/** Pure analytical 2-bone IK vector solver with explicit sagittal knee pole (matches chars.py limb()). */
export function solveTwoBoneVectors(hipPos, targetPos, upperLen = 0.42, lowerLen = 0.42, poleDir = { x: 0, y: 0, z: 1 }, out = null) {
  const dx = targetPos.x - hipPos.x, dy = targetPos.y - hipPos.y, dz = targetPos.z - hipPos.z;
  const rawD = Math.hypot(dx, dy, dz) || 1e-6;
  const minL = Math.abs(upperLen - lowerLen) + 1e-4;
  const maxL = Math.max(minL + 1e-4, upperLen + lowerLen - 2e-4);
  const L = Math.max(minL, Math.min(maxL, rawD));
  const ux = dx / rawD, uy = dy / rawD, uz = dz / rawD;
  let px = poleDir?.x ?? 0, py = poleDir?.y ?? 0, pz = poleDir?.z ?? 1;
  const pDot = px * ux + py * uy + pz * uz;
  px -= ux * pDot; py -= uy * pDot; pz -= uz * pDot;
  let pLen = Math.hypot(px, py, pz);
  if (pLen < 1e-5) {
    px = Math.abs(uy) < 0.9 ? 0 : 1; py = 0; pz = Math.abs(uy) < 0.9 ? 1 : 0;
    const fDot = px * ux + py * uy + pz * uz;
    px -= ux * fDot; py -= uy * fDot; pz -= uz * fDot;
    pLen = Math.hypot(px, py, pz) || 1;
  }
  px /= pLen; py /= pLen; pz /= pLen;
  const cosA = Math.max(-1, Math.min(1, (upperLen * upperLen + L * L - lowerLen * lowerLen) / (2 * upperLen * L)));
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const upX = ux * cosA + px * sinA, upY = uy * cosA + py * sinA, upZ = uz * cosA + pz * sinA;
  const kx = hipPos.x + upX * upperLen, ky = hipPos.y + upY * upperLen, kz = hipPos.z + upZ * upperLen;
  const tx = hipPos.x + ux * L, ty = hipPos.y + uy * L, tz = hipPos.z + uz * L;
  const loDx = tx - kx, loDy = ty - ky, loDz = tz - kz;
  const loLen = Math.hypot(loDx, loDy, loDz) || 1;
  const res = out || {
    knee: { x: 0, y: 0, z: 0 },
    target: { x: 0, y: 0, z: 0 },
    upDir: { x: 0, y: 0, z: 0 },
    loDir: { x: 0, y: 0, z: 0 },
    poleNorm: { x: 0, y: 0, z: 0 },
    dn: { x: 0, y: 0, z: 0 },
    dist: 0,
  };
  res.knee.x = kx; res.knee.y = ky; res.knee.z = kz;
  res.target.x = tx; res.target.y = ty; res.target.z = tz;
  res.upDir.x = upX; res.upDir.y = upY; res.upDir.z = upZ;
  res.loDir.x = loDx / loLen; res.loDir.y = loDy / loLen; res.loDir.z = loDz / loLen;
  res.poleNorm.x = px; res.poleNorm.y = py; res.poleNorm.z = pz;
  res.dn.x = ux; res.dn.y = uy; res.dn.z = uz;
  res.dist = L;
  return res;
}

function orientLimbFrame(bone, dirVec, sideX) {
  _vY.set(-dirVec.x, -dirVec.y, -dirVec.z).normalize();
  _front.crossVectors(sideX, _vY);
  if (_front.lengthSq() < 1e-10) return false;
  _front.normalize();
  _vZ.copy(_front).addScaledVector(_vY, -_front.dot(_vY));
  if (_vZ.lengthSq() < 1e-10) return false;
  _vZ.normalize();
  _vX.crossVectors(_vY, _vZ).normalize();
  _m4.makeBasis(_vX, _vY, _vZ);
  _qt.setFromRotationMatrix(_m4);
  bone.parent.getWorldQuaternion(_q2);
  bone.quaternion.copy(_q2.invert().multiply(_qt));
  return true;
}

const _qL0 = new Vector3(), _qR0 = new Vector3(), _qHandL0 = new Quaternion(), _qHandR0 = new Quaternion();
const _qInvChar = new Quaternion(), _qDelta = new Quaternion(), _qSteerW = new Quaternion(), _qCharW = new Quaternion(), _pivW = new Vector3();

function solveLimbIKWithPole(o, upBone, loBone, endBone, targetWorld, poleWorld, endWorldQ = null, weight = 1, crossArm = false) {
  if (!upBone || !loBone || !endBone || weight <= 1e-4) return false;
  o.updateMatrixWorld(true);
  const partial = weight < 0.9999;
  if (partial) { _qTh0.copy(upBone.quaternion); _qSh0.copy(loBone.quaternion); _qFt0.copy(endBone.quaternion); }
  const P = upBone.getWorldPosition(_p), K = loBone.getWorldPosition(_k), A = endBone.getWorldPosition(_a);
  const aLen = K.distanceTo(P), bLen = A.distanceTo(K);
  if (aLen < 1e-4 || bLen < 1e-4) return false;
  const res = solveTwoBoneVectors(P, targetWorld, aLen, bLen, poleWorld, _ikOut);
  const pn = res.poleNorm, dn = res.dn;
  if (crossArm) _w.set(dn.y * pn.z - dn.z * pn.y, dn.z * pn.x - dn.x * pn.z, dn.x * pn.y - dn.y * pn.x);
  else _w.set(pn.y * dn.z - pn.z * dn.y, pn.z * dn.x - pn.x * dn.z, pn.x * dn.y - pn.y * dn.x);
  if (_w.lengthSq() < 1e-10) return false;
  _w.normalize();
  orientLimbFrame(upBone, res.upDir, _w);
  o.updateMatrixWorld(true);
  orientLimbFrame(loBone, res.loDir, _w);
  o.updateMatrixWorld(true);
  if (endWorldQ) {
    loBone.getWorldQuaternion(_q2);
    endBone.quaternion.copy(_q2.invert().multiply(endWorldQ));
  }
  if (partial) {
    _qTh1.copy(upBone.quaternion); _qSh1.copy(loBone.quaternion); _qFt1.copy(endBone.quaternion);
    upBone.quaternion.copy(_qTh0).slerp(_qTh1, weight);
    loBone.quaternion.copy(_qSh0).slerp(_qSh1, weight);
    if (endWorldQ) endBone.quaternion.copy(_qFt0).slerp(_qFt1, weight);
  }
  o.updateMatrixWorld(true);
  return true;
}

export function solveLegIKWithPole(o, thBone, shBone, ftBone, targetWorld, poleWorld, footWorldQ = null, weight = 1) {
  return solveLimbIKWithPole(o, thBone, shBone, ftBone, targetWorld, poleWorld, footWorldQ, weight, false);
}

export function solveArmIKWithPole(o, uaBone, faBone, handBone, wristTargetW, poleWorld, handWorldQ = null, weight = 1) {
  return solveLimbIKWithPole(o, uaBone, faBone, handBone, wristTargetW, poleWorld, handWorldQ, weight, true);
}

/** The joints of the left arm and of the right one under o. */
export const armJoints = (o) => (o.userData.arms ??= ["L", "R"].map((d) => joints(o).filter(([, n]) => /arm|hand/.test(n) && n.endsWith(d))));
/** The same within the joints' ends (J: joints() of this arm): the hand turns only as far as a wrist and a forearm go, and the arm moves until the palm lies where it was to lie. */
export function solveArmWithin(o, J, ua, fa, hd, p, pole, handQ) {
  const T = p.clone(), palm = (q, at, out) => out.set(0, -HOLD[1] * fa.getWorldScale(_w).y, 0).applyQuaternion(q).add(at), want = palm(handQ, p, new Vector3()), got = new Vector3(), at = new Vector3(), Q = new Quaternion(), best = p.clone(); let ok = false, least = Infinity;
  const go = (T) => { ok = solveArmIKWithPole(o, ua, fa, hd, T, pole, handQ, 1); const undo = []; within(J, undo, undefined, SPREAD - 3); if (undo.length) o.updateMatrixWorld(true); return undo.length ? palm(hd.getWorldQuaternion(Q), hd.getWorldPosition(at), got).distanceTo(want) : 0; };
  const off = new Vector3(); let k = 0.8; for (let i = 0; i < 12; i++) { const d = go(T); if (d < 0.002) return ok; if (d < least) { least = d; best.copy(T); off.copy(want).sub(got); } else k *= 0.5; T.copy(best).addScaledVector(off, k); } // (what no arm can do stays the best that came)
  go(best);
  return ok;
}

function solveZeroTwistPedalIK(o, thBone, shBone, ftBone, targetWorld, charQ, sx, footWorldPitch = 0.04, weight = 1) {
  if (!thBone || !shBone || !ftBone || weight <= 1e-4) return false;
  o.updateMatrixWorld(true);
  const partial = weight < 0.9999;
  if (partial) { _qTh0.copy(thBone.quaternion); _qSh0.copy(shBone.quaternion); _qFt0.copy(ftBone.quaternion); }
  _vPole.set(sx * 0.02, 0, 1).applyQuaternion(charQ).normalize();
  if (!solveLegIKWithPole(o, thBone, shBone, ftBone, targetWorld, _vPole, null, 1)) return false;
  _qInvChar.copy(charQ).invert();
  _v.set(_ikOut.loDir.x, _ikOut.loDir.y, _ikOut.loDir.z).applyQuaternion(_qInvChar);
  const shinPitch = Math.atan2(-_v.z, -_v.y);
  const footLocalPitch = footWorldPitch - shinPitch;
  ftBone.quaternion.setFromEuler(_e.set(footLocalPitch, 0, -sx * 0.06, "YXZ"));
  if (partial) {
    _qTh1.copy(thBone.quaternion); _qSh1.copy(shBone.quaternion); _qFt1.copy(ftBone.quaternion);
    thBone.quaternion.copy(_qTh0).slerp(_qTh1, weight);
    shBone.quaternion.copy(_qSh0).slerp(_qSh1, weight);
    ftBone.quaternion.copy(_qFt0).slerp(_qFt1, weight);
  }
  o.updateMatrixWorld(true);
  return true;
}

function smooth01(t) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

/** Turn bone b by the world-space rotation q (its parent's world matrix current). */
function turnW(b, q) {
  b.parent.getWorldQuaternion(_q2);
  b.quaternion.premultiply(_q2.clone().invert().multiply(q).multiply(_q2)).normalize();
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

/** Curl fingers + thumb into a clenched fist (matches chars.py Pose.curl axes). */
/** What a hand holds, from its wrist: m to the palm's side, m along the fingers. */
export const HOLD = [0.045, 0.085];
export function curlFist(bone, side, weight = 1) {
  const w = Math.max(0, Math.min(1, weight));
  if (w <= 1e-3) return;
  const sx = side === "L" ? 1 : -1;
  for (let k = 0; k < FINGERS.length; k++) {
    const f = FINGERS[k];
    const b1 = bone(`${f}_1_${side}`), b2 = bone(`${f}_2_${side}`);
    if (b1) {
      _qt.setFromEuler(_eXyz.set(0, 0, -sx * 1.38));
      b1.quaternion.slerp(_qt, w);
    }
    if (b2) {
      _qt.setFromEuler(_eXyz.set(0, 0, -sx * 1.62));
      b2.quaternion.slerp(_qt, w);
    }
  }
  const t1 = bone(`thumb_1_${side}`), t2 = bone(`thumb_2_${side}`);
  if (t1) {
    _qt.setFromEuler(_eXyz.set(0, -sx * 0.72, -sx * 0.38));
    t1.quaternion.slerp(_qt, w);
  }
  if (t2) {
    _qt.setFromEuler(_eXyz.set(0, 0, -sx * 0.85));
    t2.quaternion.slerp(_qt, w);
  }
}

/** Compute shared living-world animation weights into `s`. Returns true if any living bone overlay is active. */
function updateLivingState(s, liv, st, stepDt) {
  const punching = !!((liv?.punchT || 0) > 0 && (liv?.punchT || 0) < 1);
  const blocking = !!(liv?.block && !punching);
  const falling = !!(liv?.knockdown || liv?.ko || liv?.climb);
  const getup = !!((liv?.getupT || 0) > 0 && (liv?.getupT || 0) < 1 && !falling);
  const hitting = !!((liv?.hitT || 0) > 0 && (liv?.hitT || 0) < 1 && !falling && !punching);
  const hijacking = !!((liv?.hijackT || 0) > 0 && (liv?.hijackT || 0) < 1 && liv?.hijackPhase);
  const isTwoWheelSeat = st.pose === "seat" && (!liv?.vehKind || TWO_WHEELERS.has(liv.vehKind));
  const isSteerSeat = st.pose === "seat" && (!liv?.vehKind || liv.vehKind !== "xuong");
  const footDown = !!(isTwoWheelSeat && liv?.footDown);
  const pedaling = !footDown && liv?.pedalPhase != null;
  const motoSeated = !!(st.pose === "seat" && !pedaling && (liv?.vehKind === "scooter" || liv?.vehKind === "underbone"));
  if (punching || blocking) s.combatHold = 0.28;
  else s.combatHold = Math.max(0, s.combatHold - stepDt);

  const kFast = 1 - Math.exp(-stepDt / 0.045);
  const kHold = 1 - Math.exp(-stepDt / 0.085);
  const kFoot = 1 - Math.exp(-stepDt / 0.085);
  const kStand = 1 - Math.exp(-stepDt / 0.035);
  s.stance += ((punching || blocking || s.combatHold > 0 ? 1 : 0) - s.stance) * kHold;
  s.blockW += ((blocking ? 1 : 0) - s.blockW) * kFast;

  const isStoolAction = liv?.npcAction === "sit_stool" || liv?.npcAction === "eat_meal" || liv?.npcAction === "sip_tea";
  const allowSeatedAction = isStoolAction && (!liv?.vehKind || liv.vehKind === "stool_plastic");
  const act = (!pedaling && !footDown && (st.pose !== "seat" || allowSeatedAction) && liv?.npcAction) ? liv.npcAction : null;
  if (act) s.lastAct = act;
  s.actW += ((act ? 1 : 0) - s.actW) * (1 - Math.exp(-stepDt / 0.095));
  if (s.actW <= 1e-3 && !act) s.lastAct = null;

  // Continuous 4-phase knockdown -> settled supine/prone -> push-up-with-hands getup -> smooth stand blend
  if (falling) {
    if (liv.climb) Object.assign(s, { fallW: 1, fallPitchDir: 1, fallRoll: 0 }); // (out of the water: at its end he lies on his front, climb.js)
    if (s.fallW < 0.15) s.fallPitchDir = liv?.hitDir === "back" ? 1 : -1;
    s.fallW += (1 - s.fallW) * (1 - Math.exp(-stepDt / 0.085));
    if (Number.isFinite(liv?.ragdollRoll)) {
      const rNorm = _wrapA(liv.ragdollRoll);
      s.fallRoll = _wrapA(s.fallRoll + _wrapA(rNorm - s.fallRoll) * (1 - Math.exp(-stepDt / 0.065)));
    }
    if (s.getupW > 0) { s.fallW = Math.max(s.fallW, 1 - s.getupU); s.doll = null; } // (struck again on the way up: down from there, not from standing)
    s.getupW = 0;
    s.getupU = 0;
  } else if (getup) {
    if (s.getupW <= 1e-3) {
      s.fallAnchorW = s.fallW > 0.1 ? s.fallW : 1;
      s.fallRoll = _wrapA(s.fallW <= 0.01 && Number.isFinite(liv?.ragdollRoll) ? liv.ragdollRoll : (s.fallRoll || 0));
      s.getupU = 0; s.plan = (riseReady() && liv.rise) || null; s.feet = null; if (!(s.fallW > 0.01)) s.lay = null;
    }
    s.getupW = 1;
    s.getupU = Math.max(s.getupU, Math.max(0, Math.min(1, liv.getupT)));
    s.fallW = 0;
  } else {
    s.doll = null; const interrupted = !!((!s.plan && (act || punching || blocking || hitting)) || hijacking || footDown || pedaling); // (out of a plan they go over into whatever comes next)
    if (s.getupW > 1e-3 && s.getupU >= 0.75 && !interrupted) {
      s.getupW *= Math.exp(-stepDt / 0.11);
      if (s.getupW <= 1e-3) {
        s.getupW = 0;
        s.getupU = 0;
        s.fallRoll = 0;
        s.fallAnchorW = 1;
      }
    } else if (s.getupW > 1e-3) {
      s.getupW = 0;
      s.getupU = 0;
      s.fallRoll = 0;
      s.fallAnchorW = 1;
    } else if (s.fallW > 1e-3) {
      s.fallW *= Math.exp(-stepDt / 0.14);
      if (s.fallW <= 1e-3) {
        s.fallW = 0;
        s.fallRoll = 0;
      }
    }
  }

  if (hijacking && (liv.hijackPhase === "enter_car" || liv.hijackPhase === "mount_bike")) {
    s.hijackTailPhase = liv.hijackPhase;
    s.hijackTailW = 1;
  } else if (s.hijackTailW > 1e-3) {
    s.hijackTailW *= Math.exp(-stepDt / 0.055);
    if (s.hijackTailW <= 1e-3) { s.hijackTailW = 0; s.hijackTailPhase = null; }
  }

  if (punching && (liv.punchStep | 0) === 2) s.kickTailW = 0.45;
  else if (s.kickTailW > 1e-3) s.kickTailW *= Math.exp(-stepDt / 0.05);

  s.pedalW += ((pedaling ? 1 : 0) - s.pedalW) * (1 - Math.exp(-stepDt / 0.035));
  s.standW += ((pedaling && liv?.standPedal ? 1 : 0) - s.standW) * kStand;
  s.footDownW += ((footDown ? 1 : 0) - s.footDownW) * kFoot;

  const rowing = liv?.rowPhase != null;
  if (rowing) s.lastRowPhase = liv.rowPhase;
  s.rowW += ((rowing ? 1 : 0) - s.rowW) * (1 - Math.exp(-stepDt / 0.065));

  const targetSteer = isSteerSeat ? Math.max(-0.65, Math.min(0.65, liv?.vehSteer || 0)) : 0;
  s.steerA += (targetSteer - s.steerA) * (1 - Math.exp(-stepDt / 0.055));

  s.pushW += ((liv?.push && !falling && !getup && !st.pose ? 1 : 0) - s.pushW) * (1 - Math.exp(-stepDt / 0.12));
  s.dizzyW += ((liv?.dizzy ? 1 : 0) - s.dizzyW) * (1 - Math.exp(-stepDt / 0.12));
  s.limpW = (s.limpW || 0) + ((liv?.limp && !falling && !getup && !st.pose ? 1 : 0) - (s.limpW || 0)) * (1 - Math.exp(-stepDt / 0.3));
  const wantUmb = !!(liv?.umbrella && !falling && !getup && st.pose !== "seat");
  s.umbrellaW = (s.umbrellaW || 0) + ((wantUmb ? 1 : 0) - (s.umbrellaW || 0)) * (1 - Math.exp(-stepDt / 0.14));

  const hasSteer = Math.abs(s.steerA) > 1e-3;
  const hasLiv = !!(
    punching || blocking || falling || getup || hitting || hijacking || pedaling || footDown || motoSeated ||
    hasSteer || rowing || act || liv?.dizzy || wantUmb ||
    s.stance > 1e-3 || s.blockW > 1e-3 || s.fallW > 1e-3 || s.getupW > 1e-3 || s.pedalW > 1e-3 ||
    s.standW > 1e-3 || s.footDownW > 1e-3 || s.rowW > 1e-3 || s.actW > 1e-3 || s.dizzyW > 1e-3 || liv?.limp || s.limpW > 1e-3 ||
    s.umbrellaW > 1e-3 || s.pushW > 1e-3 || s.hijackTailW > 1e-3 || s.kickTailW > 1e-3
  );
  const needsFingers = !!(
    punching || blocking || wantUmb || s.umbrellaW > 0.05 ||
    (hijacking && (liv.hijackPhase.startsWith("pull") || liv.hijackPhase === "enter_car" || liv.hijackPhase === "exit_car")) ||
    s.stance > 0.05
  );
  return { hasLiv, needsFingers, punching, blocking, falling, getup: !!(getup || s.getupW > 1e-3), getupActive: getup, hitting, hijacking, footDown, pedaling, hasSteer, allowSeatedAction };
}

/** Shared knockdown rest limb pose for roll-aware supine/side/prone ground clearance. */
function fallRestLimbs(pDir, roll, sx, recoil = 0, fallMid = 0) {
  const lat = -pDir * Math.sin(roll), sup = -pDir * Math.cos(roll);
  const supW = Math.max(0, sup), prW = Math.max(0, -sup);
  const lowB = sx > 0 ? Math.max(0, lat) : Math.max(0, -lat);
  const highB = sx > 0 ? Math.max(0, -lat) : Math.max(0, lat);
  return {
    ax: 0.16 * supW + 0.28 * prW - 0.52 * lowB * (1 - 0.65 * prW) - 0.18 * highB - 0.08 * recoil,
    ay: sx * (0.12 * supW + 0.18 * prW - 0.08 * lowB + 0.18 * highB),
    az: sx * (0.50 * supW + 0.56 * prW * (1 - 0.65 * lowB) - 0.06 * lowB - 0.28 * highB),
    fa: -0.24 * supW - 0.92 * prW - 0.86 * lowB - 0.96 * highB,
    thX: -0.14 * supW - 0.04 * prW - 0.28 * lowB - 0.38 * highB - 0.78 * fallMid,
    thZ: sx * (0.10 * supW + 0.09 * prW - 0.06 * lowB + 0.02 * highB),
    shX: 0.26 * supW + 0.16 * prW + 0.58 * lowB + 0.68 * highB + 0.06 + 1.28 * fallMid,
  };
}

function resolveVehicleFootLocal(vehObj, side, out) {
  if (!vehObj) return null;
  const key = side === "L" ? "foot_l" : "foot_r";
  const ua = vehObj.userData?.anchors?.[key];
  if (ua && (Array.isArray(ua) || typeof ua.y === "number")) {
    return Array.isArray(ua) ? out.set(ua[0], ua[1], ua[2]) : out.copy(ua);
  }
  const cache = (vehObj.userData._footAnchors ??= {});
  if (cache[key] === undefined) {
    let found = null;
    const sfx = `_${key}`;
    vehObj.traverse((n) => {
      if (!found && (n.userData?.anchor === key || n.name === key || n.name?.endsWith(sfx))) found = n;
    });
    cache[key] = found || null;
  }
  const node = cache[key];
  if (!node) return null;
  if (node.parent === vehObj) return out.copy(node.position);
  vehObj.updateMatrixWorld(true);
  node.getWorldPosition(out);
  return vehObj.worldToLocal(out);
}

/**
 * Shared procedural overlay used by both `playerLayer` and `npcLayer` for combat, hit-react,
 * skeletal knockdown + getup, 2-wheeler foot-down (`chống chân`), handlebar steering, carjacking, and NPC gestures.
 */
function applyLivingOverlay(o, bone, s, rig, scale, hipsParentY, st, liv, flags, livClock) {
  const { punching, getup, hitting, hijacking, pedaling, hasSteer } = flags;
  const hips = bone("hips"), spine = bone("spine"), head = bone("head");
  const uaL = bone("upperarm_L"), faL = bone("forearm_L"), handL = bone("hand_L");
  const uaR = bone("upperarm_R"), faR = bone("forearm_R"), handR = bone("hand_R");
  const thL = bone("thigh_L"), shL = bone("shin_L"), ftL = bone("foot_L");
  const thR = bone("thigh_R"), shR = bone("shin_R"), ftR = bone("foot_R");

  const rising = s.getupW > 1e-3 && !!s.plan, up = rising && !flags.getupActive; if (s.fallW > 0.01) { const w = o.getWorldPosition(_w); s.lay = { x: w.x, y: w.y, z: w.z, yaw: o.rotation.y }; }
  if (up) endRise(o, bone, s.plan, scale, s.getupW); else if (rising) s.feet ||= stance(o, bone, scale);
  if (liv?.climb) { poseClimb(o, bone, liv.climb.plan, liv.climb.t); return; }
  if (s.fallW > 0.01 || (rising && !up)) {
    const fw = rising ? 1 : s.fallW;
    const pDir = s.fallPitchDir || -1;
    const recoil = Math.sin(Math.min(1, fw) * Math.PI) * 0.22;
    const effRoll = (s.fallRoll || 0) * fw;
    const rollSide = Math.abs(Math.sin(effRoll));
    const restClear = 0.16 + rollSide * 0.048;
    const fallMid = Math.sin(Math.min(1, fw) * Math.PI);
    hips.position.y -= (Math.max(0.25, rig.hip - restClear) * scale * fw) / hipsParentY;
    hips.quaternion.premultiply(_q.setFromAxisAngle(AX, pDir * Math.PI * 0.46 * fw));
    if (Math.abs(effRoll) > 1e-4) hips.quaternion.multiply(_q.setFromAxisAngle(UP_AXIS, effRoll));
    const breath = fw > 0.78 ? Math.sin(livClock * 2.4) * 0.03 : 0;
    const dizzyHead = (fw > 0.65 && liv?.dizzy) ? Math.sin(livClock * 3.3) * 0.13 : 0;
    slerpMulYXZ(spine, -pDir * recoil + breath, 0, 0, fw);
    if (head) slerpMulYXZ(head, pDir * recoil * 0.55, dizzyHead, dizzyHead * 0.4, fw);
    for (const [ua, fa, th, sh, sx] of [
      [uaL, faL, thL, shL, 1],
      [uaR, faR, thR, shR, -1],
    ]) {
      const rp = fallRestLimbs(pDir, effRoll, sx, recoil, fallMid);
      slerpYXZ(ua, rp.ax, rp.ay, rp.az, fw);
      slerpYXZ(fa, rp.fa, 0, 0, fw);
      slerpYXZ(th, rp.thX, 0, rp.thZ, fw);
      slerpYXZ(sh, rp.shX, 0, 0, fw);
    }
    o.updateMatrixWorld(true);
    for (const sd of ["L", "R"]) for (const [i, e, h] of [["upperarm", "hand", 0.045], ["thigh", "foot", 0.05]]) { // (no hand or foot in the ground: the limb is lifted about its joint)
      const b = bone(`${i}_${sd}`), at = bone(`${e}_${sd}`).getWorldPosition(_tgt).sub(b.getWorldPosition(_p)), low = o.position.y + h * scale - _p.y, L = at.length(); if (at.y >= low) continue;
      turnW(b, _q.setFromAxisAngle(_vPole.set(-at.z, 0, at.x).normalize(), Math.asin(Math.min(1, low / L)) - Math.asin(at.y / L))); o.updateMatrixWorld(true);
    }
    if (rising && (s.plan.climb || s.doll) && poseRise.open(s.plan, s.getupU)) { if (s.plan.climb) poseClimb(o, bone, s.plan.climb, s.plan.climb.T); /* (out of the water: on hands and knees, climb.js) */ else s.doll(); const w = o.getWorldPosition(_w); s.lay = { x: w.x, y: w.y, z: w.z, yaw: o.rotation.y }; o.updateMatrixWorld(true); } // (from how the fall left every limb (physics/doll.js), where it lies in the world: the fading doll and the turning rise pulled the head up and down again)
    if (rising) poseRise(o, bone, s.plan, s.getupU, s.lay, scale, s.feet);
    return;
  }

  if (s.getupW > 1e-3 && !up) { // (while the clips are not here)
    const gw = s.getupW;
    const u = Math.max(0, Math.min(1, s.getupU));
    const anchor = s.fallAnchorW || 1;
    const pDir = s.fallPitchDir || -1;
    const rollFrom = _wrapA(s.fallRoll || 0);
    const rollSign = rollFrom >= 0 ? 1 : -1;
    const absRoll = Math.abs(rollFrom);
    // Split longitudinal roll recovery evenly (<20 deg/50ms across all 15 bones)
    const r1 = absRoll > 1.2 ? rollSign * (absRoll * 0.67) : rollSign * 0.92;
    const r2 = absRoll > 1.2 ? rollSign * (absRoll * 0.33) : rollSign * 0.46;
    const dRoll1 = _wrapA(r1 - rollFrom);
    const dRoll2 = _wrapA(r2 - r1);
    const dRoll3 = _wrapA(0 - r2);
    const rollSide = Math.abs(Math.sin(rollFrom));
    const dropRest = Math.max(0.25, rig.hip - (0.16 + rollSide * 0.048)) * anchor;
    const poseAt = (r, stage) => {
      const lat = -pDir * Math.sin(r), sup = -pDir * Math.cos(r);
      const supW = Math.max(0, sup), prW = Math.max(0, -sup);
      const out = { L: null, R: null };
      for (const sx of [1, -1]) {
        const low = sx > 0 ? Math.max(0, lat) : Math.max(0, -lat);
        const high = sx > 0 ? Math.max(0, -lat) : Math.max(0, lat);
        const key = sx > 0 ? "L" : "R";
        if (stage === 1) {
          out[key] = {
            ax: 0.34 * prW - 0.56 * low * supW - 0.72 * high * supW,
            ay: sx * (0.12 * (low + prW * 0.6) + 0.28 * high * supW),
            az: sx * (0.46 * prW + 0.20 * low * supW - 0.16 * high * supW),
            fa: -1.30 * prW - 1.15 * low * supW - 1.20 * high * supW,
            thX: (-0.96 * (sx < 0 ? 1 : 0.85)) * supW + (-0.42) * prW,
            shX: (sx < 0 ? 1.24 : 1.14) * supW + (0.94) * prW,
          };
        } else {
          out[key] = {
            ax: -0.15 * prW - 0.82 * low - 0.84 * high,
            ay: sx * (0.08 * low + 0.20 * high),
            az: sx * (0.38 * prW + 0.24 * low - 0.08 * high),
            fa: -0.75 * prW - 0.58 * low - 0.85 * high,
            thX: (sx < 0 ? -1.24 : -1.08),
            shX: (sx < 0 ? 1.50 : 1.24),
          };
        }
      }
      return out;
    };
    const p1Limbs = poseAt(r1, 1);
    const p2Limbs = poseAt(r2, 2);
    let drop = 0, pitchX = 0, rollY = 0;

    if (u < 0.26) {
      // Stage 1: tuck knees clear of ground & brace hands near chest (roll-aware for supine/side/prone)
      const p = smooth01(u / 0.26);
      drop = dropRest * (1 - 0.16 * p);
      pitchX = pDir * Math.PI * 0.46 * anchor * (1 - 0.15 * p);
      rollY = _wrapA(rollFrom + dRoll1 * p);
      hips.position.y -= (drop * scale * gw) / hipsParentY;
      hips.quaternion.premultiply(_q.setFromAxisAngle(AX, pitchX * gw));
      if (Math.abs(rollY) > 1e-4) hips.quaternion.multiply(_q.setFromAxisAngle(UP_AXIS, rollY * gw));
      slerpMulYXZ(spine, 0.22 * p, 0.10 * p, -0.05 * p, gw);
      if (head) slerpMulYXZ(head, -0.14 * p, -0.08 * p, 0, gw);
      for (const [ua, fa, th, sh, sx, key] of [
        [uaL, faL, thL, shL, 1, "L"],
        [uaR, faR, thR, shR, -1, "R"],
      ]) {
        const rp0 = fallRestLimbs(pDir, rollFrom, sx);
        const tgt = p1Limbs[key];
        slerpYXZ(ua, rp0.ax * (1 - p) + tgt.ax * p, rp0.ay * (1 - p) + tgt.ay * p, rp0.az * (1 - p) + tgt.az * p, gw);
        slerpYXZ(fa, rp0.fa * (1 - p) + tgt.fa * p, 0, 0, gw);
        const thZ1 = sx * -0.04;
        slerpYXZ(th, rp0.thX * (1 - p) + tgt.thX * p, 0, rp0.thZ * (1 - p) + thZ1 * p, gw);
        slerpYXZ(sh, rp0.shX * (1 - p) + tgt.shX * p, 0, 0, gw);
      }
    } else if (u < 0.54) {
      // Stage 2: push-up press raising torso & bringing legs toward half-kneel with knees high above pavement
      const p = smooth01((u - 0.26) / 0.28);
      drop = dropRest * (0.84 - 0.50 * p);
      pitchX = pDir * Math.PI * 0.46 * anchor * (0.85 - 0.47 * p);
      rollY = _wrapA(r1 + dRoll2 * p);
      hips.position.y -= (drop * scale * gw) / hipsParentY;
      hips.quaternion.premultiply(_q.setFromAxisAngle(AX, pitchX * gw));
      if (Math.abs(rollY) > 1e-4) hips.quaternion.multiply(_q.setFromAxisAngle(UP_AXIS, rollY * gw));
      slerpMulYXZ(spine, 0.22 + 0.28 * p, 0.10 * (1 - p), -0.05 * (1 - p), gw);
      if (head) slerpMulYXZ(head, -0.14 - 0.16 * p, -0.08 * (1 - p), 0, gw);
      for (const [ua, fa, th, sh, sx, key] of [
        [uaL, faL, thL, shL, 1, "L"],
        [uaR, faR, thR, shR, -1, "R"],
      ]) {
        const a1 = p1Limbs[key], a2 = p2Limbs[key];
        slerpYXZ(ua, a1.ax * (1 - p) + a2.ax * p, a1.ay * (1 - p) + a2.ay * p, a1.az * (1 - p) + a2.az * p, gw);
        slerpYXZ(fa, a1.fa * (1 - p) + a2.fa * p, 0, 0, gw);
        slerpYXZ(th, a1.thX * (1 - p) + a2.thX * p, 0, sx < 0 ? -0.08 * p : (-0.04 + 0.10 * p), gw);
        slerpYXZ(sh, a1.shX * (1 - p) + a2.shX * p, 0, 0, gw);
      }
    } else if (u < 0.80) {
      // Stage 3: plant front foot in half-kneel with rear shin clear of ground & level roll
      const p = smooth01((u - 0.54) / 0.26);
      drop = dropRest * (0.34 - 0.20 * p);
      pitchX = pDir * Math.PI * 0.46 * anchor * (0.38 - 0.26 * p);
      rollY = _wrapA(r2 + dRoll3 * p);
      hips.position.y -= (drop * scale * gw) / hipsParentY;
      hips.quaternion.premultiply(_q.setFromAxisAngle(AX, pitchX * gw));
      if (Math.abs(rollY) > 1e-4) hips.quaternion.multiply(_q.setFromAxisAngle(UP_AXIS, rollY * gw));
      slerpMulYXZ(spine, 0.50 * (1 - 0.54 * p), 0, 0, gw);
      if (head) slerpMulYXZ(head, -0.30 * (1 - 0.6 * p), 0, 0, gw);
      for (const [ua, fa, sx, key, endX, endZ, endFa] of [
        [uaL, faL, 1, "L", -0.468, 0.168, -0.56],
        [uaR, faR, -1, "R", -0.455, -0.168, -0.58],
      ]) {
        const a2 = p2Limbs[key];
        slerpYXZ(ua, a2.ax * (1 - p) + endX * p, a2.ay * (1 - p), a2.az * (1 - p) + endZ * p, gw);
        slerpYXZ(fa, a2.fa * (1 - p) + endFa * p, 0, 0, gw);
      }
      slerpYXZ(thR, -1.24 + 0.70 * p, 0, -0.08 * (1 - p), gw);
      slerpYXZ(shR, 1.50 - 0.74 * p, 0, 0, gw);
      slerpYXZ(thL, -1.08 + 0.82 * p, 0, 0.06 * (1 - p), gw);
      slerpYXZ(shL, 1.24 - 0.80 * p, 0, 0, gw);
    } else {
      // Stage 4: rise smoothly from half-kneel to balanced stand
      const p = smooth01((u - 0.80) / 0.20);
      const wRem = (1 - p) * gw;
      drop = dropRest * 0.14 * (1 - p);
      pitchX = pDir * Math.PI * 0.46 * anchor * 0.12 * (1 - p);
      hips.position.y -= (drop * scale * gw) / hipsParentY;
      if (Math.abs(pitchX * gw) > 1e-4) hips.quaternion.premultiply(_q.setFromAxisAngle(AX, pitchX * gw));
      if (wRem > 1e-3) {
        slerpMulYXZ(spine, 0.23 * wRem, 0, 0, wRem);
        if (head) slerpMulYXZ(head, -0.12 * wRem, 0, 0, wRem);
        slerpYXZ(uaL, -0.468, 0, 0.168, wRem);
        slerpYXZ(faL, -0.56, 0, 0, wRem);
        slerpYXZ(uaR, -0.455, 0, -0.168, wRem);
        slerpYXZ(faR, -0.58, 0, 0, wRem);
        slerpYXZ(thR, -0.54 * wRem, 0, 0, wRem);
        slerpYXZ(shR, 0.76 * wRem, 0, 0, wRem);
        slerpYXZ(thL, -0.26 * wRem, 0, 0, wRem);
        slerpYXZ(shL, 0.44 * wRem, 0, 0, wRem);
      }
    }
    if (flags.getupActive) {
      o.updateMatrixWorld(true);
      return;
    }
  }

  // Motorbike / bicycle idle foot-down ("chống chân") + scooter/underbone floorboard & bicycle pedal resting
  const vehKind = liv?.vehKind;
  const isMoto = vehKind === "scooter" || vehKind === "underbone";
  const isBicycle = vehKind === "bicycle";
  const vehObj = o.parent?.parent;
  if (st.pose === "seat" && ((s.footDownW > 0.01 && thL && shL && ftL) || (isMoto && thL && shL && ftL && thR && shR && ftR))) {
    const fw = s.footDownW;
    if (fw > 0.01) {
      // Slight hip saddle-shift & upper torso counter-tilt against the bike's -6° (-0.105 rad) left lean
      hips.position.y -= (0.032 * scale * fw) / hipsParentY;
      spine.quaternion.multiply(_q.setFromAxisAngle(AZ, 0.095 * fw));
      head?.quaternion.multiply(_q.setFromAxisAngle(AZ, -0.05 * fw));
      o.updateMatrixWorld(true);
    }

    const seatWorldY = o.getWorldPosition(_w).y;
    const groundY = vehObj ? vehObj.getWorldPosition(_v).y : (seatWorldY - 0.779);
    const charQ = o.getWorldQuaternion(_q3);
    const fallbackDeckY = (vehKind === "scooter" ? 0.388 : 0.380) + (rig.ankle + 0.008) * scale;
    const fallbackX = 0.165, fallbackZ = 0.177;
    const footAnchorR = isMoto ? resolveVehicleFootLocal(vehObj, "R", _pR) : null;
    const footAnchorL = isMoto ? resolveVehicleFootLocal(vehObj, "L", _pL) : null;
    const anklePad = (rig.ankle + 0.004) * scale;
    const deckRx = footAnchorR ? footAnchorR.x : -fallbackX;
    const deckRy = footAnchorR ? footAnchorR.y + anklePad : fallbackDeckY;
    const deckRz = footAnchorR ? footAnchorR.z : fallbackZ;
    const deckLx = footAnchorL ? footAnchorL.x : fallbackX;
    const deckLy = footAnchorL ? footAnchorL.y + anklePad : fallbackDeckY;
    const deckLz = footAnchorL ? footAnchorL.z : fallbackZ;

    if (isMoto) {
      // Right foot always remains cleanly on top of the scooter floorboard / underbone footpeg
      if (vehObj) {
        _pR.set(deckRx, deckRy, deckRz);
        vehObj.localToWorld(_pR);
      } else {
        _pR.set(o.position.x + deckRx, groundY + deckRy, o.position.z + deckRz - fallbackZ);
      }
      _vPole.set(-0.14, 0, 0.99).applyQuaternion(charQ).normalize();
      _qFtLevel.copy(charQ).multiply(_qt.setFromEuler(_e.set(-0.04, 0, 0, "YXZ")));
      solveLegIKWithPole(o, thR, shR, ftR, _pR, _vPole, _qFtLevel, 1);
    } else if (isBicycle && fw > 0.01 && thR && shR && ftR) {
      // Stopped bicycle keeps right foot planted cleanly on the right crank pedal instead of floating
      const pedals = vehObj?.userData?.pedals;
      const ankleYOff = (rig.ankle + 0.022) * scale;
      if (pedals?.R) {
        vehObj.updateMatrixWorld(true);
        pedals.R.getWorldPosition(_pR);
        _pR.y += ankleYOff;
      } else if (vehObj) {
        _pR.set(-0.189, 0.28 + ankleYOff, -0.08);
        vehObj.localToWorld(_pR);
      } else {
        _pR.set(o.position.x - 0.189, groundY + 0.28 + ankleYOff, o.position.z + 0.09);
      }
      solveZeroTwistPedalIK(o, thR, shR, ftR, _pR, charQ, -1, 0.02, fw);
    }

    if (fw > 0.01) {
      // Compute left ground foot anchor outside the floorboard/pedal edge with level road sole clearance
      const roadOutX = Math.max(0.275, Math.abs(deckLx) + 0.09);
      if (o.parent) {
        _tgt.set(roadOutX, (groundY - seatWorldY) + (rig.ankle + 0.016) * scale, 0.02);
        o.localToWorld(_tgt);
        _tgt.y = groundY + (rig.ankle + 0.016) * scale;
      } else {
        _tgt.set(o.position.x + roadOutX, groundY + (rig.ankle + 0.016) * scale, o.position.z + 0.02);
      }
      if (isMoto && fw < 0.999) {
        if (vehObj) {
          _pL.set(deckLx, deckLy, deckLz);
          vehObj.localToWorld(_pL);
        } else {
          _pL.set(o.position.x + deckLx, groundY + deckLy, o.position.z + deckLz - fallbackZ);
        }
        _tgt.lerpVectors(_pL, _tgt, fw);
      } else if (isBicycle && fw < 0.999) {
        const pedals = vehObj?.userData?.pedals;
        const ankleYOff = (rig.ankle + 0.022) * scale;
        if (pedals?.L) {
          vehObj.updateMatrixWorld(true);
          pedals.L.getWorldPosition(_pL);
          _pL.y += ankleYOff;
        } else {
          _pL.set(o.position.x + 0.189, groundY + 0.35 + ankleYOff, o.position.z + 0.35);
        }
        _tgt.lerpVectors(_pL, _tgt, fw);
      }
      if (vehObj) vehObj.getWorldQuaternion(_qt);
      else _qt.copy(charQ);
      _vZ.set(0, 0, 1).applyQuaternion(_qt);
      const worldYaw = Math.atan2(_vZ.x, _vZ.z);
      _vPole.set(0.18, 0, 0.98).applyQuaternion(charQ).normalize();
      _qFtLevel.setFromEuler(_e.set(-0.02, worldYaw + 0.08 * fw, 0, "YXZ"));
      solveLegIKWithPole(o, thL, shL, ftL, _tgt, _vPole, _qFtLevel, (isMoto || isBicycle) ? 1 : fw);
    } else if (isMoto) {
      if (vehObj) {
        _pL.set(deckLx, deckLy, deckLz);
        vehObj.localToWorld(_pL);
      } else {
        _pL.set(o.position.x + deckLx, groundY + deckLy, o.position.z + deckLz - fallbackZ);
      }
      _vPole.set(0.14, 0, 0.99).applyQuaternion(charQ).normalize();
      _qFtLevel.copy(charQ).multiply(_qt.setFromEuler(_e.set(-0.04, 0, 0, "YXZ")));
      solveLegIKWithPole(o, thL, shL, ftL, _pL, _vPole, _qFtLevel, 1);
    }
  }

  // The clip's hands were posed for one bar: they take the grips of the bike under them (straight ahead; steering turns them below)
  const grips = st.pose === "seat" && !punching && !hitting && !hijacking ? vehObj?.userData?.anchors : null;
  if (grips?.grip_l && grips.grip_r && uaL && faL && handL && uaR && faR && handR) {
    const wrist = (g, hd, out) => vehObj.localToWorld(out.set(g[0], g[1] + 0.012, g[2])).sub(_w.set(0, -(rig.grip ?? 0.075) * scale, 0).applyQuaternion(hd.getWorldQuaternion(_qFtLevel)));
    // a low or far bar: the back leans until the arms reach it
    for (let i = 0; i < 3; i++) {
      o.updateMatrixWorld(true);
      const reach = 0.97 * (faL.getWorldPosition(_pL).distanceTo(uaL.getWorldPosition(_pR)) + handL.getWorldPosition(_v).distanceTo(_pL));
      const over = wrist(grips.grip_l, handL, _tgt).distanceTo(_pR) - reach;
      if (over <= 0.002) break;
      slerpMulYXZ(spine, Math.min(0.4, over / (0.42 * scale)), 0, 0, 1);
      if (head) slerpMulYXZ(head, -0.7 * Math.min(0.4, over / (0.42 * scale)), 0, 0, 1);
    }
    o.updateMatrixWorld(true);
    o.getWorldQuaternion(_qCharW);
    for (const [g, ua, fa, hd, sx] of [[grips.grip_l, uaL, faL, handL, 1], [grips.grip_r, uaR, faR, handR, -1]]) {
      wrist(g, hd, _tgt);
      _vPole.set(sx * 0.42, -0.52, -0.74).applyQuaternion(_qCharW).normalize();
      solveArmWithin(o, armJoints(o)[sx > 0 ? 0 : 1], ua, fa, hd, _tgt, _vPole.clone(), _qFtLevel.clone());
    }
  }

  if (hasSteer) {
    const sa = s.steerA;
    const ctrl = vehObj?.userData?.controls;
    const steerNode = ctrl?.steering || ctrl?.steer || null;
    const restQ = ctrl?.steering ? ctrl.steeringRestQ : ctrl?.steerRestQ;
    const isWheel = !!ctrl?.steering;
    const hasHands = !!(uaL && faL && handL && uaR && faR && handR);
    let capturedHands = false;
    const gripLocal = rig.grip ?? 0.075;
    if (steerNode && restQ && hasHands && Math.abs(sa) > 0.015) {
      o.updateMatrixWorld(true);
      vehObj.updateMatrixWorld(true);
      handL.localToWorld(_qL0.set(0, -gripLocal, 0));
      handR.localToWorld(_qR0.set(0, -gripLocal, 0));
      handL.getWorldQuaternion(_qHandL0);
      handR.getWorldQuaternion(_qHandR0);
      capturedHands = true;
    }
    slerpMulYXZ(spine, 0, sa * (isWheel ? 0.12 : 0.16), isWheel ? -sa * 0.05 : 0, 1);
    if (head) slerpMulYXZ(head, 0, sa * 0.28, 0, 1);
    if (capturedHands) {
      o.updateMatrixWorld(true);
      steerNode.getWorldPosition(_pivW);
      _qDelta.copy(steerNode.quaternion).multiply(_q2.copy(restQ).invert());
      const ang = 2 * Math.acos(Math.max(-1, Math.min(1, Math.abs(_qDelta.w))));
      if (isWheel && ang > 1.25) {
        const sRatio = Math.sin(1.25 * 0.5) / Math.max(1e-5, Math.sin(ang * 0.5));
        const sgn = _qDelta.w < 0 ? -1 : 1;
        _qDelta.set(_qDelta.x * sRatio * sgn, _qDelta.y * sRatio * sgn, _qDelta.z * sRatio * sgn, Math.cos(1.25 * 0.5)).normalize();
      }
      steerNode.parent.getWorldQuaternion(_q3);
      _qSteerW.copy(_q3).multiply(_qDelta).multiply(_q2.copy(_q3).invert());
      o.getWorldQuaternion(_qCharW);
      const blendW = Math.min(1, Math.abs(sa) / 0.05);
      const gripWorld = gripLocal * scale;
      if (!isWheel) { // the far grip goes forward out of the arm's reach: the shoulders turn with the bar and the back leans to it
        const [ua, fa, hd, p0, hq0] = sa > 0 ? [uaR, faR, handR, _qR0, _qHandR0] : [uaL, faL, handL, _qL0, _qHandL0];
        for (let i = 0; i < 8; i++) {
          const reach = 0.97 * (fa.getWorldPosition(_pL).distanceTo(ua.getWorldPosition(_pR)) + hd.getWorldPosition(_v).distanceTo(_pL));
          _tgt.copy(p0).sub(_pivW).applyQuaternion(_qSteerW).add(_pivW).sub(_w.set(0, -gripWorld, 0).applyQuaternion(_qFtLevel.copy(_qSteerW).multiply(hq0)));
          const over = _tgt.distanceTo(_pR) - reach;
          if (over <= 0.002) break;
          if (i === 7) { ua.position.add(ua.parent.worldToLocal(_v.copy(_pR).addScaledVector(_w.copy(_tgt).sub(_pR).normalize(), Math.min(0.08 * scale, over))).sub(ua.parent.worldToLocal(_pR))); o.updateMatrixWorld(true); break; } // (what is left the shoulder itself gives)
          _pR.sub(spine.getWorldPosition(_v)); _tgt.sub(_v).sub(_pR); // (the shortest way round the hips that brings the shoulder to the grip: turning and leaning in one)
          _w.crossVectors(_pR, _tgt); const k = _w.length() / (_pR.length() * _tgt.length() || 1); const far = Math.atan2(k, _pR.dot(_tgt) / (_pR.length() * _tgt.length() || 1)); if (k < 0.02) { i = 6; continue; }
          spine.parent.getWorldQuaternion(_q2); _q3.setFromAxisAngle(_w.normalize(), Math.min(0.25, 0.7 * far, over / (_pR.length() * k)));
          spine.quaternion.premultiply(_q3.premultiply(_q.copy(_q2).invert()).multiply(_q2));
          if (head) slerpMulYXZ(head, -0.5 * Math.min(0.25, over / _pR.length()), 0, 0, 1);
          o.updateMatrixWorld(true);
        }
      }
      for (const [sd, ua, fa, hd, p0, hq0, sx] of [
        ["L", uaL, faL, handL, _qL0, _qHandL0, 1],
        ["R", uaR, faR, handR, _qR0, _qHandR0, -1],
      ]) {
        if (sd === "L" && !flags.hijacking && s.hijackTailW > 0.35 && s.hijackTailPhase === "enter_car") continue;
        _tgt.copy(p0).sub(_pivW).applyQuaternion(_qSteerW).add(_pivW);
        _qFtLevel.copy(_qSteerW).multiply(hq0);
        _w.set(0, -gripWorld, 0).applyQuaternion(_qFtLevel);
        _tgt.sub(_w);
        _vPole.set(sx * 0.42, -0.52, -0.74).applyQuaternion(_qCharW).normalize();
        if (blendW > 0.999) solveArmWithin(o, armJoints(o)[sx > 0 ? 0 : 1], ua, fa, hd, _tgt, _vPole.clone(), _qFtLevel.clone()); else solveArmIKWithPole(o, ua, fa, hd, _tgt, _vPole, _qFtLevel, blendW);
      }
    } else {
      if (uaL) slerpMulYXZ(uaL, sa * 0.28, -sa * 0.12, 0, 1);
      if (faL) slerpMulYXZ(faL, -sa * 0.14, 0, 0, 1);
      if (uaR) slerpMulYXZ(uaR, -sa * 0.28, -sa * 0.12, 0, 1);
      if (faR) slerpMulYXZ(faR, sa * 0.14, 0, 0, 1);
    }
  }

  if (s.pedalW > 0.01 && liv?.pedalPhase != null) {
    const ph = liv.pedalPhase, pw = s.pedalW;
    if (s.standW > 1e-3) {
      const sw = pw * s.standW;
      hips.position.y += (0.11 * scale * sw) / hipsParentY;
      hips.quaternion.multiply(_q.setFromAxisAngle(AZ, Math.cos(ph) * 0.08 * sw));
      spine.quaternion.multiply(_q.setFromAxisAngle(AX, 0.22 * sw));
      o.updateMatrixWorld(true);
    }
    const pedals = vehObj?.userData?.pedals;
    const ankleYOff = (rig.ankle + 0.025) * scale;
    if (pedals?.L && pedals?.R) {
      vehObj.updateMatrixWorld(true);
      pedals.L.getWorldPosition(_pL); _pL.y += ankleYOff;
      pedals.R.getWorldPosition(_pR); _pR.y += ankleYOff;
    } else {
      const armR = 0.165 * scale;
      _pL.set(0.11 * scale, -0.39 * scale + Math.sin(ph) * armR, 0.26 * scale + Math.cos(ph) * armR);
      _pR.set(-0.11 * scale, -0.39 * scale - Math.sin(ph) * armR, 0.26 * scale - Math.cos(ph) * armR);
      o.localToWorld(_pL);
      o.localToWorld(_pR);
    }
    const charQ = o.getWorldQuaternion(_q3);
    const pitchL = 0.02 - 0.05 * Math.cos(ph) + 0.02 * Math.sin(ph);
    const pitchR = 0.02 + 0.05 * Math.cos(ph) - 0.02 * Math.sin(ph);
    solveZeroTwistPedalIK(o, thL, shL, ftL, _pL, charQ, 1, pitchL, pw);
    solveZeroTwistPedalIK(o, thR, shR, ftR, _pR, charQ, -1, pitchR, pw);
  }
  if (s.rowW > 1e-3) {
    const rp = s.lastRowPhase, rw = s.rowW, pull = Math.sin(rp);
    spine.quaternion.multiply(_q.setFromAxisAngle(AX, pull * 0.25 * rw));
    slerpMulYXZ(uaL, -0.75 + pull * 0.45, 0, 0.08, rw);
    slerpMulYXZ(faL, -0.55 - pull * 0.35, 0, 0, rw);
    slerpMulYXZ(uaR, -0.75 + pull * 0.45, 0, -0.08, rw);
    slerpMulYXZ(faR, -0.55 - pull * 0.35, 0, 0, rw);
  }

  // Both hands against a thing that is pushed (physics/street.js), the back behind them
  if (s.pushW > 1e-3) {
    const w = s.pushW;
    slerpMulYXZ(spine, 0.3, 0, 0, w);
    if (head) slerpMulYXZ(head, -0.2, 0, 0, w);
    slerpYXZ(uaL, -1.15, -0.1, 0.08, w); slerpYXZ(faL, -0.35, 0, 0, w);
    slerpYXZ(uaR, -1.15, 0.1, -0.08, w); slerpYXZ(faR, -0.35, 0, 0, w);
  }

  // Carjacking pull-out & distinct 2-wheeler vs 4-wheeler/bus vehicle entry/exit sequences
  if (hijacking) {
    const u = Math.max(0, Math.min(1, liv.hijackT));
    const phase = liv.hijackPhase;
    if (phase === "pull_bike") {
      // 2-wheeler grab: step beside saddle, grab rider shoulder/collar, yank off bike
      const reach = Math.sin(Math.min(1, u / 0.45) * Math.PI * 0.5);
      const yank = u > 0.38 ? smooth01((u - 0.38) / 0.36) * (1 - 0.35 * smooth01((u - 0.74) / 0.26)) : 0;
      const a = Math.sin(u * Math.PI);
      const spX = 0.24 * reach - 0.14 * yank;
      const spY = 0.18 * reach - 0.54 * yank;
      slerpMulYXZ(spine, spX, spY, 0, a);
      if (head) slerpMulYXZ(head, -spX * 0.4, -spY * 0.6, 0, a);
      slerpYXZ(uaL, -1.22 * reach + 0.72 * yank, -0.22 + 0.4 * yank, -0.18, a);
      slerpYXZ(faL, -0.35 - 1.12 * yank, 0, 0, a);
      slerpYXZ(uaR, -1.28 * reach + 0.78 * yank, 0.22 - 0.4 * yank, 0.18, a);
      slerpYXZ(faR, -0.32 - 1.08 * yank, 0, 0, a);
      curlFist(bone, "L", a);
      curlFist(bone, "R", a);
    } else if (phase === "pull_car") {
      // 4-wheeler/bus: reach to ~0.95m door handle & swing door open, then lean in & yank driver out
      const a = Math.sin(u * Math.PI);
      if (u < 0.28) {
        const pDoor = smooth01(u / 0.28);
        slerpMulYXZ(spine, 0.14 * pDoor, 0.22 * pDoor, 0, 1);
        slerpYXZ(uaL, -1.04 * pDoor, -0.14 * pDoor, 0.46 * pDoor, 1);
        slerpYXZ(faL, -0.38 - 0.55 * pDoor, 0, 0, 1);
        slerpYXZ(uaR, -0.45 * pDoor, 0.1, -0.18, 1);
        slerpYXZ(faR, -0.65 * pDoor, 0, 0, 1);
        curlFist(bone, "L", pDoor);
      } else {
        const pYank = (u - 0.28) / 0.72;
        const reach = Math.sin(Math.min(1, pYank / 0.4) * Math.PI * 0.5);
        const yank = pYank > 0.35 ? smooth01((pYank - 0.35) / 0.38) * (1 - 0.3 * smooth01((pYank - 0.73) / 0.27)) : 0;
        const spX = 0.28 * reach - 0.16 * yank;
        const spY = -0.32 * reach + 0.64 * yank;
        slerpMulYXZ(spine, spX, spY, 0, a);
        if (head) slerpMulYXZ(head, -spX * 0.4, -spY * 0.55, 0, a);
        slerpYXZ(uaL, -1.28 * reach + 0.75 * yank, -0.22 + 0.42 * yank, 0.28 * (1 - yank), a);
        slerpYXZ(faL, -0.35 - 1.15 * yank, 0, 0, a);
        slerpYXZ(uaR, -1.32 * reach + 0.80 * yank, 0.22 - 0.42 * yank, -0.18, a);
        slerpYXZ(faR, -0.32 - 1.10 * yank, 0, 0, a);
        curlFist(bone, "L", a);
        curlFist(bone, "R", a);
      }
    } else if (phase === "mount_bike" || phase === "dismount_bike") {
      // 2-wheeler: handlebar reach + high outward right-leg swing over saddle
      const dirU = phase === "dismount_bike" ? (1 - u) : u;
      const arc = Math.sin(dirU * Math.PI);
      const legSwing = smooth01(Math.sin(Math.max(0, Math.min(1, (dirU - 0.15) / 0.72)) * Math.PI));
      const barReach = Math.sin(dirU * Math.PI * 0.85);
      hips.position.y += (0.045 * scale * legSwing) / hipsParentY;
      slerpMulYXZ(spine, 0.24 * arc, -0.16 * legSwing, 0.08 * legSwing, Math.max(arc, 0.25));
      if (head) slerpMulYXZ(head, -0.12 * arc, 0.10 * legSwing, 0, arc);
      slerpYXZ(thR, -1.16 * legSwing, -0.22 * legSwing, -0.92 * legSwing, Math.max(arc, legSwing));
      slerpYXZ(shR, 1.38 * legSwing, 0, 0, Math.max(arc, legSwing));
      slerpYXZ(thL, -0.18 * arc, 0, 0.08 * arc, arc);
      slerpYXZ(shL, 0.28 * arc, 0, 0, arc);
      slerpYXZ(uaL, -0.78 * barReach, -0.14, 0.12, Math.max(arc, barReach));
      slerpYXZ(faL, -0.74 * barReach, 0, 0, Math.max(arc, barReach));
      slerpYXZ(uaR, -0.78 * barReach, 0.14, -0.12, Math.max(arc, barReach));
      slerpYXZ(faR, -0.74 * barReach, 0, 0, Math.max(arc, barReach));
    } else if (phase === "enter_car") {
      // 4-wheeler/bus: (1) side step & arm reach to ~0.95m door handle, (2) door-swing wait & torso twist, (3) duck-in & sit
      if (u < 0.30) {
        const p = smooth01(u / 0.30);
        const pullDoor = u > 0.16 ? smooth01((u - 0.16) / 0.14) : 0;
        slerpMulYXZ(spine, 0.08 * p, 0.24 * p - 0.12 * pullDoor, 0, 1);
        if (head) slerpMulYXZ(head, 0.04 * p, -0.14 * p, 0, 1);
        // Left arm reaches forward/out to ~0.95m door handle then pulls door open
        slerpYXZ(uaL, -1.02 * p + 0.16 * pullDoor, -0.12 * p, 0.46 * pullDoor, 1);
        slerpYXZ(faL, -0.32 * p - 0.54 * pullDoor, 0, 0, 1);
        slerpYXZ(uaR, -0.24 * p, -0.06, -0.16, 1);
        slerpYXZ(faR, -0.38 * p, 0, 0, 1);
        // Side step beside door
        slerpYXZ(thL, -0.22 * Math.sin(p * Math.PI), 0, 0.18 * p, 1);
        slerpYXZ(shL, 0.36 * Math.sin(p * Math.PI), 0, 0, 1);
        curlFist(bone, "L", p * 0.85);
      } else if (u < 0.56) {
        const p = smooth01((u - 0.30) / 0.26);
        hips.position.y -= (0.08 * scale * p) / hipsParentY;
        slerpMulYXZ(spine, 0.12 + 0.14 * p, 0.12 + 0.44 * p, 0, 1);
        if (head) slerpMulYXZ(head, 0.08 * p, -0.28 * p, 0, 1);
        // Hold swinging door clear while right leg steps into cabin
        slerpYXZ(uaL, -0.86 + 0.12 * p, -0.10, 0.48, 1);
        slerpYXZ(faL, -0.84, 0, 0, 1);
        slerpYXZ(uaR, -0.42 * p, 0.1, -0.24, 1);
        slerpYXZ(faR, -0.62 * p, 0, 0, 1);
        slerpYXZ(thR, -0.88 * p, -0.12 * p, -0.22 * p, 1);
        slerpYXZ(shR, 1.04 * p, 0, 0, 1);
        slerpYXZ(thL, -0.18 * (1 - p), 0, 0.14, 1);
        slerpYXZ(shL, 0.26, 0, 0, 1);
        curlFist(bone, "L", 0.75);
      } else {
        const p = smooth01((u - 0.56) / 0.44);
        const duckArch = Math.sin(p * Math.PI);
        hips.position.y -= ((0.08 + 0.22 * p) * scale) / hipsParentY;
        slerpMulYXZ(spine, 0.26 + 0.34 * duckArch, 0.56 * (1 - p), 0, 1);
        if (head) slerpMulYXZ(head, 0.28 * duckArch, -0.28 * (1 - p), 0, 1);
        slerpYXZ(uaL, -0.74 + 0.18 * p, -0.08, 0.48 * (1 - p * 0.7), 1);
        slerpYXZ(faL, -0.84 + 0.15 * p, 0, 0, 1);
        slerpYXZ(uaR, -0.58, -0.08, -0.22, 1);
        slerpYXZ(faR, -0.74, 0, 0, 1);
        slerpYXZ(thR, -0.88 - 0.16 * p, 0, -0.10 * (1 - p), 1);
        slerpYXZ(shR, 1.04 + 0.14 * p, 0, 0, 1);
        slerpYXZ(thL, -0.96 * p, 0, 0.08, 1);
        slerpYXZ(shL, 1.14 * p, 0, 0, 1);
      }
    } else if (phase === "exit_car") {
      // 4-wheeler/bus exit: push door open, duck out of cabin, stand beside door, close door
      if (u < 0.38) {
        const p = smooth01(u / 0.38);
        hips.position.y -= (0.24 * scale * (1 - 0.25 * p)) / hipsParentY;
        slerpMulYXZ(spine, 0.34 * Math.sin(p * Math.PI * 0.8), -0.52 * p, 0, 1);
        if (head) slerpMulYXZ(head, 0.24 * p, 0.24 * p, 0, 1);
        slerpYXZ(uaL, -0.86 * p, -0.1, 0.44 * p, 1);
        slerpYXZ(faL, -0.78 * p, 0, 0, 1);
        slerpYXZ(thL, -0.62 * p, 0, 0.18 * p, 1);
        slerpYXZ(shL, 0.80 * p, 0, 0, 1);
        slerpYXZ(thR, -0.92 * (1 - 0.3 * p), 0, 0, 1);
        slerpYXZ(shR, 1.08 * (1 - 0.3 * p), 0, 0, 1);
      } else if (u < 0.74) {
        const p = smooth01((u - 0.38) / 0.36);
        hips.position.y -= (0.18 * scale * (1 - p)) / hipsParentY;
        slerpMulYXZ(spine, 0.24 * (1 - p), -0.52 * (1 - 0.5 * p), 0, 1);
        if (head) slerpMulYXZ(head, 0.16 * (1 - p), 0.24 * (1 - p), 0, 1);
        slerpYXZ(uaL, -0.86 * (1 - 0.4 * p), -0.1, 0.44 * (1 - 0.4 * p), 1);
        slerpYXZ(faL, -0.78 * (1 - 0.3 * p), 0, 0, 1);
        slerpYXZ(thL, -0.62 * (1 - p), 0, 0.18 * (1 - p), 1);
        slerpYXZ(shL, 0.80 * (1 - p), 0, 0, 1);
        slerpYXZ(thR, -0.64 * (1 - p), 0, -0.12 * Math.sin(p * Math.PI), 1);
        slerpYXZ(shR, 0.76 * (1 - p), 0, 0, 1);
      } else {
        const p = smooth01((u - 0.74) / 0.26);
        slerpMulYXZ(spine, 0, -0.26 * (1 - p), 0, 1);
        slerpYXZ(uaL, -0.52 * (1 - p), 0, 0.26 * (1 - p), 1);
        slerpYXZ(faL, -0.54 * (1 - p), 0, 0, 1);
      }
    } else if (s.kickTailW > 1e-3) {
      const kw = s.kickTailW;
      slerpYXZ(thR, -0.18 * kw, 0, 0, kw);
      slerpYXZ(shR, 0.28 * kw, 0, 0, kw);
    }
  } else {
    // Combat guard stance base (+X is character left -> positive rz lifts left arm outward, negative rz lifts right arm outward)
    if (s.stance > 0.01 || punching) {
      const gw = punching ? 1 : s.stance;
      if (!pedaling && !s.footDownW && liv?.rowPhase == null) {
        hips.position.y -= (0.05 * scale * gw) / hipsParentY;
        if (!punching) {
          slerpMulYXZ(hips, 0, 0.24 * gw, 0, gw);
          slerpMulYXZ(spine, 0.10 * gw, -0.16 * gw, 0, gw);
          slerpYXZ(thL, -0.26, 0.08, 0.10, gw * 0.65);
          slerpYXZ(shL, 0.40, 0, 0, gw * 0.65);
          slerpYXZ(thR, 0.16, -0.08, -0.10, gw * 0.65);
          slerpYXZ(shR, 0.26, 0, 0, gw * 0.65);
        }
        slerpYXZ(uaL, -0.82, 0.18, 0.24, gw * 0.94);
        slerpYXZ(faL, -1.36, 0, 0, gw * 0.94);
        slerpYXZ(uaR, -0.66, -0.22, -0.34, gw * 0.94);
        slerpYXZ(faR, -1.54, 0, 0, gw * 0.94);
        curlFist(bone, "L", gw);
        curlFist(bone, "R", gw);
      }
    }

    if (punching) {
      const u = Math.max(0, Math.min(1, liv.punchT));
      const { windup, impact, active } = meleeCurve(u);
      const step = liv.punchStep | 0;

      if (step === 0 || step === 4) {
        const isCross = step === 4;
        const hipY = (isCross ? -0.24 : -0.22) * windup + (isCross ? 0.38 : 0.34) * impact;
        const spX = 0.06 * windup + (isCross ? 0.24 : 0.22) * impact;
        const spY = (isCross ? -0.38 : -0.34) * windup + (isCross ? 0.58 : 0.54) * impact;
        hips.position.y -= (0.04 * scale * impact) / hipsParentY;
        slerpMulYXZ(hips, 0, hipY, 0, active);
        slerpMulYXZ(spine, spX, spY, 0.08 * impact, active);
        if (head) slerpMulYXZ(head, -spX * 0.65, -spY * 0.95, 0, active);
        slerpYXZ(thL, -0.34 - 0.12 * impact, 0.06, 0.10, active * 0.88);
        slerpYXZ(shL, 0.46 + 0.16 * impact, 0, 0, active * 0.88);
        slerpYXZ(thR, 0.24 * impact - 0.08 * windup, -0.06, -0.09, active * 0.88);
        slerpYXZ(shR, 0.30 + 0.14 * impact, 0, 0, active * 0.88);
        const rX = -0.45 + 0.36 * windup - 1.18 * impact;
        const rY = -0.20 + 0.28 * windup - 0.16 * impact;
        const rZ = -0.34 - 0.14 * windup + 0.20 * impact;
        const rEl = -1.60 - 0.14 * windup + 1.48 * impact;
        slerpYXZ(uaR, rX, rY, rZ, active);
        slerpYXZ(faR, Math.min(-0.10, rEl), 0, 0, active);
        slerpYXZ(uaL, -0.88 - 0.08 * impact, 0.20, 0.26, active);
        slerpYXZ(faL, -1.48, 0, 0, active);
        curlFist(bone, "L", active);
        curlFist(bone, "R", active);
      } else if (step === 1) {
        const hipY = 0.22 * windup - 0.38 * impact;
        const spX = 0.06 * windup + 0.20 * impact;
        const spY = 0.38 * windup - 0.74 * impact;
        hips.position.y -= (0.045 * scale * impact) / hipsParentY;
        slerpMulYXZ(hips, 0, hipY, 0, active);
        slerpMulYXZ(spine, spX, spY, -0.10 * impact, active);
        if (head) slerpMulYXZ(head, -spX * 0.6, -spY * 0.92, 0, active);
        slerpYXZ(thL, -0.34 * (windup * 0.45 + impact), 0.14 * impact, 0.11, active * 0.88);
        slerpYXZ(shL, 0.50 * (windup * 0.45 + impact), 0, 0, active * 0.88);
        slerpYXZ(thR, 0.16 * impact, -0.09, -0.10, active * 0.88);
        slerpYXZ(shR, 0.28 * (windup + impact), 0, 0, active * 0.88);
        if (uaL) {
          const abd = 0.96 * windup + 1.12 * impact + 0.26 * Math.max(0, 1 - windup - impact);
          const yaw = 0.44 * windup - 0.62 * impact;
          _q2.setFromAxisAngle(UP_AXIS, yaw).multiply(_q3.setFromAxisAngle(AZ, abd));
          uaL.quaternion.slerp(_q2, Math.min(1, active));
        }
        slerpYXZ(faL, -1.24, 0, 0, active);
        slerpYXZ(uaR, -0.78 - 0.08 * impact, -0.22, -0.34, active);
        slerpYXZ(faR, -1.56, 0, 0, active);
        curlFist(bone, "L", active);
        curlFist(bone, "R", active);
      } else if (step === 3) {
        // Police overhead-to-diagonal outward baton swing + outside left guard (keeps baton clear of head/neck)
        const hipY = -0.20 * windup + 0.32 * impact;
        const spX = -0.06 * windup + 0.20 * impact;
        const spY = -0.28 * windup + 0.48 * impact;
        hips.position.y -= (0.04 * scale * impact) / hipsParentY;
        slerpMulYXZ(hips, 0, hipY, 0, active);
        slerpMulYXZ(spine, spX, spY, 0, active);
        if (head) slerpMulYXZ(head, -spX * 0.6, -spY * 0.85, 0, active);
        slerpYXZ(thL, -0.28 * impact, 0.05, 0.10, active * 0.82);
        slerpYXZ(shL, 0.42 * impact, 0, 0, active * 0.82);
        const rX = -0.65 - 0.96 * windup - 0.20 * impact;
        const rY = 0.26 * windup - 0.14 * impact;
        const rZ = -0.44 * windup - 0.28 * (1 - windup);
        const rEl = -0.72 - 0.24 * windup + 0.44 * impact;
        slerpYXZ(uaR, rX, rY, rZ, active);
        slerpYXZ(faR, Math.min(-0.22, rEl), 0, 0, active);
        slerpYXZ(uaL, -0.68, 0.18, 0.28, active);
        slerpYXZ(faL, -1.26, 0, 0, active);
        curlFist(bone, "L", active);
        curlFist(bone, "R", active);
      } else {
        // Front push-kick
        const reChamber = u > 0.50 ? 0.62 * Math.sin(((u - 0.50) / 0.50) * Math.PI) : 0;
        const chamber = Math.min(1, windup + reChamber);
        hips.position.y -= (0.045 * scale * active) / hipsParentY;
        slerpMulYXZ(hips, 0, 0.24 * impact, 0, active);
        const spX = -0.18 * windup - 0.36 * impact;
        const spY = -0.14 * windup + 0.30 * impact;
        slerpMulYXZ(spine, spX, spY, 0, active);
        if (head) slerpMulYXZ(head, -spX * 0.85, -spY * 0.75, 0, active);
        const legW = Math.min(1, active);
        slerpYXZ(thL, -0.26 * (chamber + impact * 0.85), 0.04, 0.09, legW);
        slerpYXZ(shL, 0.44 * (chamber + impact * 0.85), 0, 0, legW);
        const thPitch = -Math.min(1.64, 1.58 * windup + 1.52 * impact + 0.62 * reChamber);
        const shBend = Math.max(0.08, 1.88 * chamber * (1 - 0.90 * impact) + 0.10 * impact);
        slerpYXZ(thR, thPitch, -0.05 * impact, -0.05, legW);
        slerpYXZ(shR, shBend, 0, 0, legW);
        slerpYXZ(ftR, 0.28 * windup - 0.26 * impact, 0, 0, legW);
        slerpYXZ(uaR, -0.35 * windup + 0.46 * impact, -0.12, -0.36, active);
        slerpYXZ(faR, -1.14, 0, 0, active);
        slerpYXZ(uaL, -0.88, 0.20, 0.26, active);
        slerpYXZ(faL, -1.46, 0, 0, active);
        curlFist(bone, "L", active);
        curlFist(bone, "R", active);
      }
    } else if (s.blockW > 0.01) {
      const bw = s.blockW;
      const recoil = hitting ? Math.sin(Math.PI * Math.max(0, Math.min(1, liv.hitT))) * 0.16 : 0;
      hips.position.y -= ((0.075 + 0.03 * recoil) * scale * bw) / hipsParentY;
      slerpMulYXZ(hips, 0, 0.20 * bw, 0, bw);
      slerpMulYXZ(spine, 0.18 - 0.24 * recoil, -0.14 * bw, 0, bw);
      if (head) slerpMulYXZ(head, 0.12 - 0.16 * recoil, 0.10 * bw, 0, bw);
      slerpYXZ(thL, -0.26, 0.08, 0.10, bw * 0.72);
      slerpYXZ(shL, 0.42, 0, 0, bw * 0.72);
      slerpYXZ(thR, 0.16, -0.08, -0.10, bw * 0.72);
      slerpYXZ(shR, 0.28, 0, 0, bw * 0.72);
      slerpYXZ(uaL, -1.12, 0.24, 0.20, bw);
      slerpYXZ(faL, -1.52, 0, 0, bw);
      slerpYXZ(uaR, -1.08, -0.24, -0.22, bw);
      slerpYXZ(faR, -1.56, 0, 0, bw);
      curlFist(bone, "L", bw);
      curlFist(bone, "R", bw);
    } else if (hitting) {
      const ht = Math.max(0, Math.min(1, liv.hitT));
      const hw = ht < 0.22 ? smooth01(ht / 0.22) : 1 - smooth01((ht - 0.22) / 0.78);
      const dSign = liv.hitDir === "back" ? 1 : -1;
      const lat = liv.hitDir === "left" ? 0.22 : liv.hitDir === "right" ? -0.22 : 0;
      hips.position.y -= (0.075 * scale * hw) / hipsParentY;
      slerpMulYXZ(hips, 0, lat * 0.9 * hw, 0, hw);
      slerpMulYXZ(spine, 0.36 * dSign * hw, lat * 1.1 * hw, -lat * 0.55 * hw, hw);
      if (head) slerpMulYXZ(head, 0.32 * dSign * hw, -lat * 0.8 * hw, 0, hw);
      slerpYXZ(thL, -0.34 * hw, 0.04, 0.10, hw * 0.85);
      slerpYXZ(shL, 0.54 * hw, 0, 0, hw * 0.85);
      slerpYXZ(thR, 0.18 * hw, -0.04, -0.10, hw * 0.85);
      slerpYXZ(shR, 0.34 * hw, 0, 0, hw * 0.85);
      slerpMulYXZ(uaL, -0.58 * hw, 0, 0.44 * hw, hw);
      slerpMulYXZ(faL, -0.72 * hw, 0, 0, hw);
      slerpMulYXZ(uaR, -0.58 * hw, 0, -0.44 * hw, hw);
      slerpMulYXZ(faR, -0.72 * hw, 0, 0, hw);
    } else if (s.lastAct && s.actW > 1e-3 && !pedaling && !s.footDownW && (st.pose !== "seat" || flags.allowSeatedAction)) {
      const act = s.lastAct, aw = s.actW;
      if (act === "flee") {
        const w = Math.sin(livClock * 11) * 0.18;
        slerpMulYXZ(spine, 0.18, 0, 0, 0.85 * aw);
        slerpMulYXZ(uaL, -0.75 + w, 0, 0.25, 0.72 * aw);
        slerpMulYXZ(faL, -1.35, 0, 0, 0.72 * aw);
        slerpMulYXZ(uaR, -0.75 - w, 0, -0.25, 0.72 * aw);
        slerpMulYXZ(faR, -1.35, 0, 0, 0.72 * aw);
      } else if (act === "call_police") {
        slerpYXZ(uaR, -1.08, -0.18, -0.22, 0.9 * aw);
        slerpYXZ(faR, -1.92, 0, 0, 0.9 * aw);
        if (head) slerpMulYXZ(head, -0.05, -0.12, -0.10, 0.85 * aw);
        slerpYXZ(uaL, -0.28 + 0.08 * Math.sin(livClock * 4.5), 0.08, 0.18, 0.75 * aw);
        slerpYXZ(faL, -0.55, 0, 0, 0.75 * aw);
      } else if (act === "dust") { // brushes the dust off the thighs and the seat, one side after the other, bent over a little
        const T = liv.dustT ?? 0.4, w = Math.max(0, Math.min(1, (0.72 - T) / 0.14)), p = livClock * 7.5, L = 0.5 + 0.5 * Math.sin(livClock * 1.9), R = 1 - L; if (head && w < 1) slerpMulYXZ(head, 0, 0.75 * Math.sin(((T - 0.62) / 0.38) * Math.PI * 2), 0, aw * (1 - w)); const in_ = Math.max(0, Math.min(1, T / 0.2)), ak = aw * w * in_ * in_ * (3 - 2 * in_); /* (the hands go to the thighs in half a second) */ // (then they look round to both sides, upright)
        slerpMulYXZ(spine, 0.34, 0.16 * (L - R), 0, ak); if (head) slerpMulYXZ(head, 0.22, 0.14 * (L - R), 0, ak);
        for (const [ua, fa, sx, on] of [[uaL, faL, 1, L], [uaR, faR, -1, R]]) { const k = Math.sin(p + sx) * on; slerpYXZ(ua, -0.42 + 0.2 * k, 0, sx * 0.1, ak); slerpYXZ(fa, -0.52 - 0.3 * k, sx * -0.3, 0, ak); }
      } else if (act === "pick") { // squats down on both feet, takes the hat off the ground, straightens up and puts it on (social/hats.js: at what part of the way the hand has it)
        const T = liv.pickT ?? 1, as = { pole: 0.7, hand: 0 }[liv.pickAs] ?? 1 /* (a pole: the hand goes with it to the shoulder; a stick: it stays in the hand) */, dn = smooth01(T / 0.36) * (1 - smooth01((T - 0.44) / 0.32)), over = as === 1 ? smooth01((T - 0.56) / 0.13) * (1 - smooth01((T - 0.74) / 0.07)) : 0 /* (with the hat up over the head, then down on it) */, hd = as * smooth01((T - 0.46) / (as === 1 ? 0.24 : 0.32)) * (1 - smooth01((T - 0.82) / 0.18)), a = 1.3 * dn;
        hips.position.y -= ((rig.leg[0] + rig.leg[1]) * (1 - Math.cos(a)) * scale * aw) / hipsParentY;
        for (const [th, sh, ft, sx] of [[thL, shL, ftL, 1], [thR, shR, ftR, -1]]) { slerpYXZ(th, -a - 0.08 * dn, 0, sx * 0.1 * dn, aw); slerpYXZ(sh, 2 * a, 0, 0, aw); slerpYXZ(ft, -a + 0.08 * dn, 0, 0, aw); }
        slerpMulYXZ(spine, (liv.pickAs === "pole" ? 1.35 : 1.2) * dn, -0.12 * dn, 0, aw); if (head) slerpMulYXZ(head, -0.4 * dn - 0.1 * hd, 0, 0, aw);
        const lo = dn * (1 - hd); slerpYXZ(uaR, (liv.pickAs === "pole" ? -1.2 : -1.45) * lo - 1.2 * hd - 0.9 * over, -0.1 * hd, (liv.pickAs === "pole" ? -0.2 : 0.12) * lo - 0.1 * hd, aw); /* (a pole lies by their right foot) */ slerpYXZ(faR, -0.12 * lo - 2.3 * hd + 0.8 * over, 0, 0, aw); /* (at the rim in front, not over the crown) */ slerpYXZ(uaL, -0.75 * lo, 0, 0.1 * lo, aw); slerpYXZ(faL, -0.95 * lo, 0, 0, aw); // (the other forearm on the knee)
      } else if (act === "gawk_crowd") {
        slerpMulYXZ(spine, 0.08, 0, 0, 0.7 * aw);
        slerpYXZ(uaL, -0.82, 0.16, 0.22, 0.8 * aw);
        slerpYXZ(faL, -1.38, 0, 0, 0.8 * aw);
        slerpYXZ(uaR, -0.82, -0.16, -0.22, 0.8 * aw);
        slerpYXZ(faR, -1.38, 0, 0, 0.8 * aw);
      } else if (act === "traffic_go") { // (QCVN 41:2024 art. 7: both arms out to the sides)
        slerpYXZ(uaL, 0, 0, 1.5, aw); slerpYXZ(faL, 0, 0, 0, aw);
        slerpYXZ(uaR, 0, 0, -1.5, aw); slerpYXZ(faR, 0, 0, 0, aw);
      } else if (act === "traffic_stop") { // (one arm straight up)
        slerpYXZ(uaR, -3.0, 0, -0.1, aw); slerpYXZ(faR, 0, 0, 0, aw);
      } else if (act === "police_halt") {
        slerpYXZ(uaL, -1.30, 0.06, 0.16, 0.82 * aw);
        slerpYXZ(faL, -0.18, 0, 0, 0.82 * aw);
        slerpYXZ(uaR, -0.36, -0.10, -0.26, 0.78 * aw);
        slerpYXZ(faR, -0.72, 0, 0, 0.78 * aw);
      } else if (act === "police_chase") {
        const swingR = Math.sin(livClock * 10) * 0.14;
        slerpYXZ(uaR, -0.24 + swingR, -0.06, -0.24, 0.82 * aw);
        slerpYXZ(faR, -0.62, 0, 0, 0.82 * aw);
      } else if (act === "pull_door") {
        const pull = Math.sin(livClock * 9.5) * 0.5 + 0.5;
        slerpMulYXZ(spine, 0.14 - 0.12 * pull, -0.24 + 0.42 * pull, 0, 0.9 * aw);
        if (head) slerpMulYXZ(head, 0.06, 0.12 - 0.18 * pull, 0, 0.85 * aw);
        slerpYXZ(uaL, -1.16 + 0.48 * pull, -0.18 + 0.24 * pull, 0.28, 0.92 * aw);
        slerpYXZ(faL, -0.34 - 0.85 * pull, 0, 0, 0.92 * aw);
        slerpYXZ(uaR, -1.12 + 0.44 * pull, 0.18 - 0.22 * pull, -0.22, 0.92 * aw);
        slerpYXZ(faR, -0.32 - 0.82 * pull, 0, 0, 0.92 * aw);
        curlFist(bone, "L", 0.9 * aw);
        curlFist(bone, "R", 0.9 * aw);
      } else if (act === "morning_exercise") {
        const lift = 0.5 - 0.5 * Math.cos(livClock * 2.8);
        slerpYXZ(uaL, -0.25 - 1.55 * lift, 0.12, 0.26 + 0.42 * lift, 0.85 * aw);
        slerpYXZ(faL, -0.28 - 0.22 * lift, 0, 0, 0.85 * aw);
        slerpYXZ(uaR, -0.25 - 1.55 * lift, -0.12, -0.26 - 0.42 * lift, 0.85 * aw);
        slerpYXZ(faR, -0.28 - 0.22 * lift, 0, 0, 0.85 * aw);
      } else if (act === "eat_meal") {
        const bite = Math.max(0, Math.sin(livClock * 3.2));
        slerpYXZ(uaR, -0.65 - 0.35 * bite, -0.12, -0.18, 0.85 * aw);
        slerpYXZ(faR, -1.45 - 0.32 * bite, 0, 0, 0.85 * aw);
        slerpYXZ(uaL, -0.68, 0.14, 0.16, 0.78 * aw);
        slerpYXZ(faL, -1.25, 0, 0, 0.78 * aw);
      } else if (act === "sip_tea") {
        const sip = Math.max(0, Math.sin(livClock * 2.1));
        slerpYXZ(uaR, -0.88 - 0.30 * sip, -0.10, -0.16, 0.85 * aw);
        slerpYXZ(faR, -1.52 - 0.34 * sip, 0, 0, 0.85 * aw);
        if (head) slerpMulYXZ(head, -0.08 * sip, 0, 0, 0.8 * aw);
        slerpYXZ(uaL, -0.46, 0.10, 0.12, 0.75 * aw);
        slerpYXZ(faL, -0.82, 0, 0, 0.75 * aw);
      } else if (act === "sit_stool") {
        // Seated knees ~95 deg on 0.30 m plastic sidewalk stool + forward lean + chopsticks/cup gesture
        if (st.pose !== "seat") {
          const stoolDrop = Math.max(0.28, rig.hip - 0.34);
          hips.position.y -= (stoolDrop * scale * aw) / hipsParentY;
          slerpYXZ(thL, -1.48, 0, 0.14, aw);
          slerpYXZ(shL, 1.66, 0, 0, aw);
          slerpYXZ(ftL, -0.16, 0, 0, aw);
          slerpYXZ(thR, -1.48, 0, -0.14, aw);
          slerpYXZ(shR, 1.66, 0, 0, aw);
          slerpYXZ(ftR, -0.16, 0, 0, aw);
        }
        slerpMulYXZ(spine, 0.18 + 0.04 * Math.sin(livClock * 1.4), 0, 0, 0.88 * aw);
        const sub = liv?.stoolGesture || (Math.floor(livClock / 4.2) % 2 === 0 ? "eat_meal" : "sip_tea");
        if (sub === "sip_tea") {
          const sip = Math.max(0, Math.sin(livClock * 2.2));
          slerpYXZ(uaR, -0.92 - 0.30 * sip, -0.10, -0.16, 0.86 * aw);
          slerpYXZ(faR, -1.58 - 0.32 * sip, 0, 0, 0.86 * aw);
          if (head) slerpMulYXZ(head, -0.08 * sip, 0, 0, 0.8 * aw);
          slerpYXZ(uaL, -0.48, 0.10, 0.12, 0.78 * aw);
          slerpYXZ(faL, -0.84, 0, 0, 0.78 * aw);
        } else if (sub === "rest") { // (hands on the knees, waiting)
          for (const [u, f, k] of [[uaR, faR, -1], [uaL, faL, 1]]) { slerpYXZ(u, -0.62, 0, 0.1 * k, 0.86 * aw); slerpYXZ(f, -0.72, 0, 0, 0.86 * aw); }
        } else {
          const bite = Math.max(0, Math.sin(livClock * 3.1));
          slerpYXZ(uaR, -0.78 - 0.34 * bite, -0.12, -0.18, 0.86 * aw);
          slerpYXZ(faR, -1.50 - 0.34 * bite, 0, 0, 0.86 * aw);
          slerpYXZ(uaL, -0.68, 0.14, 0.16, 0.80 * aw);
          slerpYXZ(faL, -1.25, 0, 0, 0.80 * aw);
        }
        const H = liv?.hold; // the right hand round something upright (a glass): {p: [x, y, z] its middle (scene), tilt: rad towards the mouth, w: 0..1} (features/cafe.js)
        if (H && H.w > 0.01 && uaR && faR && handR) {
          o.getWorldQuaternion(_qCharW); _qFtLevel.copy(_qCharW).multiply(_q3.setFromAxisAngle(_w.set(1, 0, 0), -Math.PI / 2 - (H.tilt || 0))); // (the palm to the left, the fingers forward, the thumb's side up)
          _tgt.set(-HOLD[0], HOLD[1], 0).applyQuaternion(_qFtLevel).add(_w.fromArray(H.p)); _vPole.set(-0.95, -0.55, 0.25).applyQuaternion(_qCharW).normalize();
          solveArmIKWithPole(o, uaR, faR, handR, _tgt, _vPole, _qFtLevel, H.w * aw); curlFist(bone, "R", 0.5 * H.w * aw);
        }
      } else if (act === "hail_ride") {
        // Raised right arm wave (~1.9 m reach) facing nearest carriageway
        const wave = Math.sin(livClock * 7.5);
        const waveCos = Math.cos(livClock * 7.5);
        slerpMulYXZ(spine, -0.04, -0.08, 0, 0.78 * aw);
        if (head) slerpMulYXZ(head, -0.06, -0.10, 0, 0.78 * aw);
        slerpYXZ(uaR, -2.72, -0.08, -0.26 + 0.20 * wave, 0.92 * aw);
        slerpYXZ(faR, -0.34 + 0.18 * waveCos, 0, 0, 0.92 * aw);
        slerpYXZ(uaL, -0.16, 0.06, 0.14, 0.72 * aw);
        slerpYXZ(faL, -0.24, 0, 0, 0.72 * aw);
      } else if (act === "carry") { // something held before the body in both hands (features/cafe.js)
        for (const [u, f, k] of [[uaR, faR, -1], [uaL, faL, 1]]) { slerpYXZ(u, -0.42, 0, 0.06 * k, 0.92 * aw); slerpYXZ(f, -1.12, 0, 0, 0.92 * aw); }
      } else if (act === "npc_chat") {
        // Natural conversational upper-body yaw + alternating hand gestures for standing groups
        const tChat = livClock + (liv?.chatPhase || 0);
        const turn = Math.sin(tChat * 1.3);
        const gR = smooth01(Math.max(0, turn));
        const gL = smooth01(Math.max(0, -turn));
        slerpMulYXZ(spine, 0.04 + 0.03 * Math.sin(tChat * 0.9), Math.sin(tChat * 1.45) * 0.16, 0, 0.84 * aw);
        if (head) slerpMulYXZ(head, Math.sin(tChat * 2.6) * 0.07, Math.sin(tChat * 1.15 + 0.6) * 0.18, 0, 0.84 * aw);
        slerpYXZ(uaR, -0.32 - 0.42 * gR - 0.10 * Math.sin(tChat * 4.2) * gR, -0.10 - 0.12 * gR, -0.16 - 0.14 * gR, 0.85 * aw);
        slerpYXZ(faR, -0.58 - 0.68 * gR - 0.15 * Math.cos(tChat * 4.2) * gR, 0, 0, 0.85 * aw);
        slerpYXZ(uaL, -0.30 - 0.42 * gL - 0.10 * Math.sin(tChat * 4.2 + 1.2) * gL, 0.10 + 0.12 * gL, 0.16 + 0.14 * gL, 0.85 * aw);
        slerpYXZ(faL, -0.56 - 0.68 * gL - 0.15 * Math.cos(tChat * 4.2 + 1.2) * gL, 0, 0, 0.85 * aw);
      }
    } else if (s.kickTailW > 1e-3) {
      const kw = s.kickTailW;
      slerpYXZ(thR, -0.18 * kw, 0, 0, kw);
      slerpYXZ(shR, 0.28 * kw, 0, 0, kw);
    }
  }
  if (!hijacking && s.hijackTailW > 1e-3 && st.pose === "seat") {
    const tw = s.hijackTailW;
    if (s.hijackTailPhase === "enter_car") {
      slerpMulYXZ(spine, 0.12 * tw, 0, 0, tw);
      slerpYXZ(uaL, -0.56, 0, 0.14, tw);
      slerpYXZ(faL, -0.68, 0, 0, tw);
    }
  }

  if (s.umbrellaW > 1e-3 && !s.lastAct && !punching && !s.blockW && !hitting) {
    const uw = s.umbrellaW;
    slerpYXZ(uaR, -0.96, -0.10, -0.14, 0.9 * uw);
    slerpYXZ(faR, -1.24, 0, 0, 0.9 * uw);
    curlFist(bone, "R", 0.72 * uw);
  }
  if (s.limpW > 1e-3 && thR && thL) { // a sore right leg: it hardly bends and is spared, the body dips over it at every step (standing: nothing)
    const a = 2 * Math.atan2(thR.quaternion.x, thR.quaternion.w) - 2 * Math.atan2(thL.quaternion.x, thL.quaternion.w), k = Math.max(-1, Math.min(1, Math.atan2(Math.sin(a), Math.cos(a)) / 0.5)) * s.limpW;
    thR.quaternion.multiply(_q.setFromAxisAngle(AX, -k * 0.24)); spine.quaternion.multiply(_q.setFromAxisAngle(AZ, 0.08 * s.limpW + k * 0.2)); spine.quaternion.multiply(_q.setFromAxisAngle(AX, 0.1 * s.limpW));
  }
  if (s.dizzyW > 1e-3) {
    const wob = Math.sin(livClock * 6.0) * 0.14 * s.dizzyW;
    spine.quaternion.multiply(_q.setFromAxisAngle(AZ, wob));
    head?.quaternion.multiply(_q.setFromAxisAngle(AZ, -wob * 1.3));
  }
  o.updateMatrixWorld(true);
}

const _ikClamp = (v, a, b) => Math.max(a, Math.min(b, v));
const _wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Analytical two-bone vertical leg IK helper returning hip flexion, knee bend (rad), and ankle pitch compensation. */
export function solveTwoBoneLegIK(hipY, targetFootY, thighLen = 0.42, shinLen = 0.42) {
  const l1 = Math.max(0.05, +thighLen || 0.42);
  const l2 = Math.max(0.05, +shinLen || 0.42);
  const minD = Math.max(0.05, Math.abs(l1 - l2) + 1e-4);
  const maxD = l1 + l2 - 1e-4;
  const d = _ikClamp(hipY - targetFootY, minD, maxD);
  const cosKnee = _ikClamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1);
  const kneeBend = Math.max(0, Math.PI - Math.acos(cosKnee));
  const cosHip = _ikClamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const hipFlex = Math.acos(cosHip);
  return { hipFlex, kneeBend, ankleComp: hipFlex - kneeBend, clampedDist: d };
}

/** Pure slope/kerb guard: strictly returns `active: false` with zero hip/leg adjustments when ground height delta < 1.5 cm. */
export function footSlopeOffset(hL, hR, rootY, scale = 1, thighLen = 0.42, shinLen = 0.42) {
  if (!Number.isFinite(hL) || !Number.isFinite(hR) || !Number.isFinite(rootY)) {
    return { active: false, hipDrop: 0, ikL: null, ikR: null };
  }
  const dL = Math.abs(hL - rootY), dR = Math.abs(hR - rootY);
  if (Math.max(dL, dR) < 0.015) {
    return { active: false, hipDrop: 0, ikL: null, ikR: null };
  }
  const minH = Math.min(hL, hR);
  const hipDrop = Math.min(0.24 * scale, Math.max(0, rootY - minH));
  const hipY = rootY - hipDrop + (thighLen + shinLen) * scale * 0.96;
  return {
    active: true,
    hipDrop,
    ikL: solveTwoBoneLegIK(hipY, hL, thighLen * scale, shinLen * scale),
    ikR: solveTwoBoneLegIK(hipY, hR, thighLen * scale, shinLen * scale),
  };
}

/** Compute clamped local head look-at yaw/pitch angles toward a world delta (zeroed cleanly if behind character). */
export function computeLookAtAngles(dx, dy, dz, bodyYaw, maxYaw = 0.62, maxPitch = 0.32) {
  const horiz = Math.hypot(dx, dz);
  if (!Number.isFinite(horiz) || horiz < 1e-4) return { yaw: 0, pitch: 0 };
  const relYaw = _wrapA(Math.atan2(dx, dz) - bodyYaw);
  if (Math.abs(relYaw) > 1.75) return { yaw: 0, pitch: 0 };
  return {
    yaw: _ikClamp(relYaw, -maxYaw, maxYaw),
    pitch: _ikClamp(-Math.atan2(dy, Math.max(0.25, horiz)), -maxPitch, maxPitch),
  };
}

function applyHeadLookAt(head, spine, target, o, bodyYaw, stepDt, s) {
  let tgtYaw = 0, tgtPitch = 0;
  if (target && head) {
    head.getWorldPosition(_p);
    const a = computeLookAtAngles(target.x - _p.x, target.y - _p.y, target.z - _p.z, bodyYaw);
    tgtYaw = a.yaw; tgtPitch = a.pitch;
  }
  const k = stepDt > 0 ? 1 - Math.exp(-stepDt / 0.14) : 1;
  s.lookYaw += (tgtYaw - s.lookYaw) * k;
  s.lookPitch += (tgtPitch - s.lookPitch) * k;
  if (Math.abs(s.lookYaw) < 1e-4) s.lookYaw = 0;
  if (Math.abs(s.lookPitch) < 1e-4) s.lookPitch = 0;
  if (s.lookYaw || s.lookPitch) {
    if (spine) slerpMulYXZ(spine, s.lookPitch * 0.25, s.lookYaw * 0.25, 0, 1);
    if (head) slerpMulYXZ(head, s.lookPitch * 0.70, s.lookYaw * 0.70, 0, 1);
  }
}

/** PUBG/GTA-tier procedural locomotion polish (pelvis sway, counter-rotated thorax, turn banking, relaxed elbow swing, idle breath). */
function applyLocomotionFluidity(c, bone, s, st, stepDt, rawTurnVel, livClock) {
  const speedMag = Math.abs(st.v || 0);
  const gait = !st.pose;
  const activeLoco = gait && !s.fallW && !s.getupW && s.stance < 0.05 && s.blockW < 0.05 && s.actW < 0.05;
  const targetLoco = activeLoco ? Math.min(1, Math.max(0, (speedMag - 0.12) / 0.55)) : 0;
  s.locoW += (targetLoco - s.locoW) * (1 - Math.exp(-stepDt / 0.10));

  const targetBank = activeLoco ? Math.max(-1, Math.min(1, rawTurnVel / 4.5)) * Math.min(1, speedMag / 2.2) : 0;
  s.turnBank += (targetBank - s.turnBank) * (1 - Math.exp(-stepDt / 0.09));

  const dv = stepDt > 1e-4 ? (speedMag - (s.prevSpeed ?? speedMag)) / stepDt : 0;
  s.prevSpeed = speedMag;
  const wantStopAbsorb = activeLoco && dv < -4.0 && speedMag < 3.5 ? Math.min(1, (-dv - 4.0) / 8.0) : 0;
  s.stopAbsorb = Math.max(wantStopAbsorb, (s.stopAbsorb || 0) * Math.exp(-stepDt / 0.14));

  let ph = s.gaitPh || 0;
  let foundMix = false;
  if (c?.mix) {
    let bestW = 0.08;
    for (const a of c.mix) {
      if (!a.isRunning() || a.weight <= bestW) continue;
      const clip = a.getClip();
      if (clip?.duration > 0 && /walk|run|sprint/i.test(clip.name)) {
        ph = ((a.time / clip.duration) % 1 + 1) % 1;
        bestW = a.weight;
        foundMix = true;
      }
    }
  }
  if (!foundMix && activeLoco && speedMag > 0.1) {
    ph = (ph + stepDt * Math.min(3.5, Math.max(0.8, speedMag * 0.45))) % 1;
  }
  s.gaitPh = ph;

  const hips = bone("hips"), spine = bone("spine"), head = bone("head");
  const uaL = bone("upperarm_L"), faL = bone("forearm_L"), uaR = bone("upperarm_R"), faR = bone("forearm_R");

  if (s.locoW > 1e-3 && hips && spine) {
    const lw = s.locoW;
    const walkBand = 1 - Math.max(0, Math.min(1, (speedMag - 4.8) / 3.2));
    const armBand = lw * (1 - Math.max(0, Math.min(1, (speedMag - 3.6) / 2.2)));
    const sway = Math.sin(ph * Math.PI * 2);
    const strideTwist = Math.cos(ph * Math.PI * 2);

    const hipRoll = (-0.032 * sway * walkBand + 0.052 * s.turnBank) * lw;
    const hipYaw = (0.042 * strideTwist * walkBand) * lw;
    const spineYaw = (-0.062 * strideTwist * walkBand + 0.10 * s.turnBank) * lw;
    const spineRoll = (0.036 * sway * walkBand + 0.062 * s.turnBank) * lw;
    const stopPitch = 0.042 * (s.stopAbsorb || 0) * (1 - Math.min(1, speedMag / 2.5));

    slerpMulYXZ(hips, 0, hipYaw, hipRoll, 1);
    slerpMulYXZ(spine, stopPitch, spineYaw, spineRoll, 1);
    if (head) {
      slerpMulYXZ(head, -stopPitch * 0.65, (-0.036 * strideTwist * walkBand + 0.14 * s.turnBank) * lw, (-0.02 * sway * walkBand - 0.07 * s.turnBank) * lw, 1);
    }
    if (armBand > 1e-3 && uaL && faL && uaR && faR) {
      const fwdL = Math.max(0, -strideTwist);
      const fwdR = Math.max(0, strideTwist);
      slerpMulYXZ(uaL, 0, 0, (0.03 * sway + 0.06 * s.turnBank) * armBand, 1);
      slerpMulYXZ(faL, -0.22 * fwdL * armBand, 0, -0.04 * armBand, 1);
      slerpMulYXZ(uaR, 0, 0, (0.03 * sway + 0.06 * s.turnBank) * armBand, 1);
      slerpMulYXZ(faR, -0.22 * fwdR * armBand, 0, 0.04 * armBand, 1);
    }
  } else if (gait && speedMag < 0.05 && !s.fallW && !s.getupW && s.stance < 0.05 && s.blockW < 0.05 && s.actW < 0.05) {
    const idleW = Math.min(1, Math.max(0, ((s.idleTime || 0) - 0.25) / 0.4));
    if (idleW > 1e-3 && spine) {
      const br = Math.sin(livClock * 1.8);
      slerpMulYXZ(spine, 0.011 * br * idleW, 0, 0.008 * Math.sin(livClock * 0.7) * idleW, 1);
      if (faL) slerpMulYXZ(faL, -0.04 * (0.5 + 0.5 * br) * idleW, 0, 0, 1);
      if (faR) slerpMulYXZ(faR, -0.04 * (0.5 + 0.5 * br) * idleW, 0, 0, 1);
    }
  }
}

/** A layer for the player's Character c: returns c.layer's function. st: {v (m/s), pose (clip or null), living}. */
export function playerLayer(c, rig) {
  const o = c.object, B = {}, bone = (n) => (B[n] ??= o.getObjectByName(n));
  const s = { lean: 0, lift: 0, stance: 0, blockW: 0, fallW: 0, fallPitchDir: -1, fallRoll: 0, getupW: 0, getupU: 0, fallAnchorW: 1, hijackTailW: 0, hijackTailPhase: null, kickTailW: 0, pedalW: 0, standW: 0, footDownW: 0, rowW: 0, steerA: 0, actW: 0, lastAct: null, lastRowPhase: 0, dizzyW: 0, limpW: 0, combatHold: 0, umbrellaW: 0, ikDrop: 0, pushW: 0, lookYaw: 0, lookPitch: 0, locoW: 0, turnBank: 0, stopAbsorb: 0, prevSpeed: 0, gaitPh: 0, idleTime: 0 };
  const st = { v: 0, pose: null, dt: 0, living: null, footGround: null, lookTarget: null };
  const idleHip = (rig.hip - 0.008);
  const lock = { L: { p: null, off: new Vector3(), release: false }, R: { p: null, off: new Vector3(), release: false } };
  const lastRoot = new Vector3(NaN, NaN, NaN);
  let idleT = 0, livClock = 0, lastYaw = NaN;
  const held = () => lock.L.p || lock.R.p || lock.L.off.lengthSq() + lock.R.off.lengthSq() > 1e-8;
  const own = (ch, dt) => {
    const fg = st.footGround, lt = st.lookTarget;
    st.footGround = null;
    st.lookTarget = null;
    const stepDt = Math.max(0, dt || 0);
    livClock += stepDt;
    const liv = st.living;
    const flags = updateLivingState(s, liv, st, stepDt);
    const { hasLiv, needsFingers, punching, pedaling } = flags;

    const gait = !st.pose;
    idleT = gait && st.v < 0.05 ? idleT + stepDt : 0;
    s.idleTime = idleT;
    const rawTurnVel = stepDt > 1e-4 && Number.isFinite(lastYaw) ? Math.max(-6, Math.min(6, _wrapA(o.rotation.y - lastYaw) / stepDt)) : 0;
    const kSlow = 1 - Math.exp(-stepDt / LAYER_TAU);
    // (into the hill, back on the way down: the rise over the next step, a kerb or a stair counts too)
    const yaw = o.rotation.y, hill = gait && fg && Math.abs(st.v) > 0.05 ? Math.max(-0.5, Math.min(0.5, (fg(o.position.x + Math.sin(yaw) * 0.5, o.position.z + Math.cos(yaw) * 0.5) - fg(o.position.x, o.position.z)) / 0.5)) : 0;
    s.lean += ((gait ? lerpT(LEAN, st.v) + hill * 0.35 : 0) - s.lean) * kSlow;
    s.lift += ((gait ? lerpT(LIFT, st.v) : 0) - s.lift) * kSlow;
    const kickActive = punching && ((liv.punchStep | 0) === 2);
    const stoolActive = s.actW > 0.05 && (s.lastAct === "sit_stool" || s.lastAct === "pick"); // (these place their feet themselves)
    const hijackLegs = flags.hijacking && (
      liv.hijackPhase === "mount_bike" || liv.hijackPhase === "dismount_bike" ||
      liv.hijackPhase === "enter_car" || liv.hijackPhase === "exit_car" ||
      liv.hijackPhase === "pull_bike" || liv.hijackPhase === "pull_car"
    );
    const skipLegIk = pedaling || punching || kickActive || stoolActive || s.fallW > 0.05 || s.pedalW > 0.05 || s.footDownW > 0.05 || flags.getup || hijackLegs;
    const wantSlopeIk = !!(gait && fg && !skipLegIk && !flags.falling && Math.abs(st.v) < 0.35);
    const wantLook = !!(lt || liv?.lookTarget || Math.abs(s.lookYaw) > 1e-4 || Math.abs(s.lookPitch) > 1e-4);
    const wantLoco = !!(gait && !flags.falling && !flags.getup && (Math.abs(st.v) > 0.05 || s.locoW > 1e-3 || Math.abs(s.turnBank) > 1e-3 || (idleT > 0.25 && !hasLiv)));
    const runBase = !!(hasLiv || wantLoco || Math.abs(s.lean) + s.lift >= 1e-3 || (gait && st.v > 0.05) || held());
    if (!runBase && !wantSlopeIk && !wantLook) {
      s.ikDrop = 0;
      o.updateMatrixWorld(true);
      o.getWorldPosition(lastRoot);
      lastYaw = o.rotation.y;
      lock.L.release = lock.R.release = false;
      return;
    }
    const hips = bone("hips"), spine = bone("spine"), head = bone("head");
    if (!hips || !spine) return;
    o.updateMatrixWorld(true);
    const scale = o.getWorldScale(_v).y, legs = ["L", "R"].map((sd) => ({ sx: sd === "L" ? 0.08 : -0.08, t: bone("thigh_" + sd), s: bone("shin_" + sd), f: bone("foot_" + sd), m: lock[sd] })).filter((l) => l.t && l.s && l.f);
    const root = o.getWorldPosition(_w), rootX = root.x, rootY = root.y, rootZ = root.z;
    const probeSlope = () => {
      if (!wantSlopeIk || legs.length < 2) { s.ikDrop = 0; return null; }
      const fL0 = bone("foot_L")?.getWorldPosition(_p), hL = fL0 ? fg(fL0.x, fL0.z) : rootY;
      const fR0 = bone("foot_R")?.getWorldPosition(_k), hR = fR0 ? fg(fR0.x, fR0.z) : rootY;
      const res = footSlopeOffset(hL, hR, rootY, scale, rig.leg[0], rig.leg[1]);
      if (res.active) {
        const kIk = stepDt > 0 ? 1 - Math.exp(-stepDt / 0.09) : 1;
        s.ikDrop += (res.hipDrop - s.ikDrop) * kIk;
        res.hL = hL; res.hR = hR;
      } else {
        s.ikDrop = 0;
      }
      return res;
    };
    let slopeIk = !runBase ? probeSlope() : null;
    if (!runBase && !slopeIk?.active && !wantLook) {
      lastRoot.set(rootX, rootY, rootZ);
      lastYaw = o.rotation.y;
      lock.L.release = lock.R.release = false;
      return;
    }
    const undo = (ch.undo = []), keep = (b) => undo.push([b, b.quaternion.clone(), b === hips ? b.position.y : null, (b === hips && (s.plan || liv?.climb)) || b.name.startsWith("upperarm") ? b.position.clone() : null]);
    const boneList = (hasLiv || wantLoco) ? BASE_BONES : BASE_BONES.slice(0, 9);
    for (const n of boneList) if (bone(n)) keep(bone(n));
    if (needsFingers) for (const n of HAND_BONES) if (bone(n)) keep(bone(n));
    const hipsParentY = hips.parent.getWorldScale(_v).y;
    if (runBase) {
      const jumpCap = Math.max(1.5, st.v * Math.max(stepDt, 0.05) * 2.5 + 1.0) * scale;
      const jumped = Number.isFinite(lastRoot.x) && (Math.hypot(rootX - lastRoot.x, rootZ - lastRoot.z) > jumpCap || Math.abs(rootY - lastRoot.y) > 1.5 * scale);
      const turnedHard = Number.isFinite(lastYaw) && Math.abs(_wrapA(o.rotation.y - lastYaw)) > 1.1;
      lastRoot.set(rootX, rootY, rootZ);
      lastYaw = o.rotation.y;
      const ground = rootY + (rig.ankle + 0.04) * scale, fade = Math.exp(-stepDt / LOCK.tau), locking = gait && !flags.falling && !flags.getup;
      const maxStretch = 1.5 * scale, idleReach = LOCK.reach * scale, settleSq = (0.02 * scale) ** 2, idleStop = st.v < 0.05 && idleT > 0.45;
      for (const l of legs) {
        l.A = l.f.getWorldPosition(new Vector3()); l.Q = l.f.getWorldQuaternion(new Quaternion());
        const m = l.m, down = locking && !idleStop && l.A.y <= ground;
        if (jumped || turnedHard || flags.falling || flags.getup || !locking) {
          m.p = null;
          if (jumped || flags.falling || flags.getup) m.off.set(0, 0, 0);
          else m.off.clampLength(0, 0.12 * scale).multiplyScalar(fade);
          m.release = false;
        } else if (m.p) {
          const dx = m.p.x - l.A.x, dz = m.p.z - l.A.z, d = Math.hypot(dx, dz);
          if (d > maxStretch || (idleT > 0.3 && d > idleReach) || idleStop) {
            const releaseReach = idleStop ? 0.12 * scale : idleReach;
            const cl = d > releaseReach ? releaseReach / d : 1;
            m.off.set(dx * cl, 0, dz * cl);
            m.p = null;
            m.release = true;
          } else if (!down) {
            m.off.set(dx, 0, dz);
            m.p = null;
          }
        } else if (!m.p) m.off.multiplyScalar(fade);
        if (down && !m.p && (!m.release || m.off.lengthSq() <= settleSq)) {
          m.p = l.A.clone().add(m.off);
          m.off.set(0, 0, 0);
          m.release = false;
        }
        l.T = m.p ? new Vector3(m.p.x, l.A.y, m.p.z) : l.A.clone().add(m.off);
      }
      let dy = 0;
      if (s.lift > 1e-3 && gait && s.fallW < 0.1 && !flags.getup) {
        const hy = (hips.getWorldPosition(_p).y - o.getWorldPosition(_w).y) / scale;
        dy = Math.max(0, idleHip - hy) * s.lift * scale;
        const R = (rig.leg[0] + rig.leg[1]) * scale * 0.98;
        for (const l of legs) {
          if (l.A.y > ground) continue;
          const P = l.t.getWorldPosition(_p), dxz = Math.hypot(P.x - l.T.x, P.z - l.T.z);
          dy = Math.min(dy, Math.max(0, Math.sqrt(Math.max(0, R * R - dxz * dxz)) - (P.y - l.T.y)));
        }
      }
      if (dy && !flags.falling && !flags.getup) { hips.position.y += dy / hipsParentY; o.updateMatrixWorld(true); }
      const lean = s.lean;
      if (lean && s.fallW < 0.2 && !flags.getup) { spine.quaternion.multiply(_q.setFromAxisAngle(AX, lean)); head?.quaternion.multiply(_q.setFromAxisAngle(AX, -lean * 0.5)); }
      if (!skipLegIk && !st.pose) {
        const charQ = o.getWorldQuaternion(_q3);
        for (const l of legs) {
          if (!dy && l.T.distanceToSquared(l.A) < 1e-8) continue;
          _vPole.set(l.sx, 0, 1).applyQuaternion(charQ).normalize();
          solveLegIKWithPole(o, l.t, l.s, l.f, l.T, _vPole, l.Q, 1);
        }
      }
      if (wantLoco) {
        applyLocomotionFluidity(c, bone, s, st, stepDt, rawTurnVel, livClock);
      }
      slopeIk = probeSlope();
    } else {
      lastRoot.set(rootX, rootY, rootZ);
      lastYaw = o.rotation.y;
      lock.L.release = lock.R.release = false;
    }
    if (!skipLegIk && slopeIk?.active && legs.length >= 2) {
      if (s.ikDrop > 1e-4 && !flags.falling && !flags.getup) {
        hips.position.y -= s.ikDrop / hipsParentY;
        o.updateMatrixWorld(true);
      }
      const hs = [slopeIk.hL, slopeIk.hR], charQ = o.getWorldQuaternion(_q3);
      for (let i = 0; i < 2 && i < legs.length; i++) {
        const l = legs[i], dh = Math.max(-0.22 * scale, Math.min(0.22 * scale, hs[i] - rootY));
        const A = l.f.getWorldPosition(_a);
        const origX = A.x, origY = A.y, origZ = A.z;
        if (Math.abs(dh) < 0.015 * scale || origY > rootY + (rig.ankle + 0.08) * scale) continue;
        const footQ = l.f.getWorldQuaternion(_qFtLevel);
        _vPole.set(l.sx, 0, 1).applyQuaternion(charQ).normalize();
        _tgt.set(origX, origY + dh, origZ);
        solveLegIKWithPole(o, l.t, l.s, l.f, _tgt, _vPole, footQ, 1);
      }
    }
    if (hasLiv) {
      applyLivingOverlay(o, bone, s, rig, scale, hipsParentY, st, liv, flags, livClock);
    }
    if (wantLook && !flags.falling && !flags.getup) {
      applyHeadLookAt(head, spine, lt || liv?.lookTarget || null, o, o.rotation.y, stepDt, s);
    }
  };
  const fn = (ch, dt = st.dt) => { const m = st.living?.mount; if (m && s.mountW >= 1) { st.footGround = st.lookTarget = null; for (const l of [lock.L, lock.R]) { l.p = null; l.off.set(0, 0, 0); } lastRoot.set(NaN, NaN, NaN); } else own(ch, dt); /* (from the walk's own pose, a foot still where it stands) */ poseMount(ch, bone, s, m, Math.max(0, dt || 0), rig); };
  fn.st = st; fn.s = s;
  return fn;
}

const _mq = [0, 1, 2, 3].map(() => new Quaternion()), _mv = [0, 1, 2].map(() => new Vector3());
/** Whoever lifts a bike or gets on it (people/mount.js Mount m): hips, back, hands and feet are where it says, whatever clip plays; from the clip's pose into it, and out of it into whatever they do next (posed before this), in a fifth of a second. */
function poseMount(c, bone, s, m, dt, rig) {
  s.mountW = m?.from?.q ? 1 : Math.max(0, Math.min(1, (s.mountW || 0) + (m ? dt : -dt) / 0.2)); if (m) s.mount = m; if (!s.mountW || !(m = s.mount)) return;
  const o = c.object, P = m.P, F = P.dir /* (knees and elbows point where the frame says, not from the body) */, tilt = (P.tilt || 0) * m.side, w = smooth01(s.mountW), hips = bone("hips"), from = [], undo = (c.undo ||= []), th = m.th, sg = m.side, turn = (yaw, pitch, roll, out) => out.setFromEuler(_e.set(pitch, th + yaw * sg, roll, "YXZ"));
  for (const n of [...BASE_BONES, ...HAND_BONES]) { const b = bone(n); if (!b) continue; const q = b.quaternion.clone(), p = b === hips ? b.position.clone() : null, u = undo.find((x) => x[0] === b); from.push([b, q, p]); if (!u) undo.push([b, q, p && p.y, p]); else if (p && !u[3]) u[3] = p.clone().setY(u[2] ?? p.y); }
  const set = (b, q) => { b.parent.getWorldQuaternion(_q2); b.quaternion.copy(_q2.invert().multiply(q)); b.updateMatrixWorld(true); }; o.updateMatrixWorld(true); const scale = o.getWorldScale(_v).y;
  const D = Math.PI / 180, legJ = (c.legJ ??= joints(o).filter(([, , k]) => /^(spine|thigh|shin|foot)$/.test(k)));
  /* the leg over the saddle is not the hip's alone: the pelvis tilts and turns with it, the trunk leans to the other side, the knee swings out (x, degrees: pelvis turned, forward, sideways; trunk sideways; the knees; trunk turned, forward; cm: the pelvis higher than a squat no knee and ankle could go down to), and the hands still reach what they hold */
  let short = null; const low = m.phase !== "board" && m.phase !== "rolls" && !F && !P.toes; c.gave = giveWay(legJ, [0.12, 0.12, 0.1, 0.12, 0.06, 0.06, 0.12, 0.08, 0.12], (x) => {
    m.at(P.hips, _mv[0]).y += low ? Math.max(0, x[8]) / 100 : 0; hips.position.copy(hips.parent.worldToLocal(_mv[0]));
    set(hips, turn(P.yaw + x[0] * D * sg, (P.bow ?? P.lean * 0.55) + x[1] * D, x[2] * D - tilt * 0.25, _mq[0])); set(bone("spine"), turn(P.yaw + P.twist + x[6] * D * sg, P.lean * 1.2 + x[7] * D, x[3] * D - tilt, _mq[0]));
    for (const [i, sd] of [[4, "L"], [5, "R"]]) { const l = (sd === "L") === sg > 0, f = l ? P.fl : P.fr, kn = (l ? P.kl : P.kr) || [0.2, 0, 1] /* (which way the knee goes: out, up, ahead) */, sx = i === 4 ? 1 : -1, T = bone(`thigh_${sd}`); turn(f[3], P.toes ? P.toes[l ? 0 : 1] : (1 - (P.flat?.[l ? 0 : 1] || 0)) * Math.min(0.75, Math.max(0, (f[1] - m.road(f[0], f[2]) - rig.ankle * scale) * 3.4)), 0, _mq[1]); m.at(f, _mv[1]); _vPole.set((F ? sg : sx) * kn[0], kn[1], kn[2]).applyQuaternion(turn(F ? 0 : (P.yaw + f[3]) / 2, 0, 0, _mq[2])).applyQuaternion(_mq[2].setFromAxisAngle(T.getWorldPosition(_w).sub(_mv[1]).normalize(), x[i] * D * sx)); solveLegIKWithPole(o, T, bone(`shin_${sd}`), bone(`foot_${sd}`), _mv[1], _vPole, _mq[1], 1); const J = legJ.find((j) => j[1] === `foot_${sd}`); if (P.toes?.[l ? 0 : 1] > 0.3 || f[1] - m.road(f[0], f[2]) - rig.ankle * scale > 0.03) within([J], [], undefined, 6); /* (a foot in the air goes with its ankle) */
      else { const e = Math.min(14, bend(J[0].quaternion, false, sx)[0] - LIMITS.foot.fore - 4); if (e > 0) { _mv[1].y += 0.12 * scale * Math.sin(e * D); _mq[1].multiply(_qt.setFromAxisAngle(_w.set(1, 0, 0), e * D)); solveLegIKWithPole(o, T, bone(`shin_${sd}`), bone(`foot_${sd}`), _mv[1], _vPole, _mq[1], 1); } } /* (low down on it the heel comes up, the ball stays) */ }
    const lacks = ["L", "R"].map((sd) => { const l = (sd === "L") === sg > 0; return Math.max(0, bone(`upperarm_${sd}`).getWorldPosition(_w).distanceTo(m.at(l ? P.hl : P.hr, _mv[2])) - ((c.armL ??= bone("forearm_L").position.length() + bone("hand_L").position.length() + rig.grip) * scale * 0.975)); }); short ||= lacks; return lacks.map((d, i) => { const g = (i === 0) === sg > 0 ? P.gl : P.gr; return g > 0.3 ? 400 * Math.max(0, d - (1 - smooth01((g - 0.3) / 0.45)) * short[i]) : 0; }); // (drawn to its hold as the hand closes on it: all at once, the head went down at 15 m/s)
  }, low ? 9 : 5, low ? c.gave : null); // low: at a two-wheeler that lies (9: the last step of a pose, within(), eases a joint from 93 % of its way on)
  set(bone("head"), turn(P.yaw + P.twist * 0.6 + P.look, P.nod, -tilt * 0.5, _mq[0]));
  for (const sd of ["L", "R"]) {
    const l = (sd === "L") === sg > 0, sx = sd === "L" ? 1 : -1, h = l ? P.hl : P.hr, g = l ? P.gl : P.gr, hd = bone(`hand_${sd}`), pole = (l ? P.pl : P.pr) || [0.5, -0.5, -0.7]; // (where the elbow points: out, up, ahead)
    hd.quaternion.identity(); for (let i = 0; i < 4; i++) { hd.getWorldQuaternion(_mq[3]); m.at(h, _mv[2]).sub(_w.set(0, -rig.grip * scale, 0).applyQuaternion(_mq[3])); _vPole.set((F ? sg : sx) * pole[0], pole[1], pole[2]).applyQuaternion(turn(F ? 0 : P.yaw + P.twist, 0, 0, _mq[2])); solveArmIKWithPole(o, bone(`upperarm_${sd}`), bone(`forearm_${sd}`), hd, _mv[2], _vPole, null, 1); }
    { const J = armJoints(o)[sx > 0 ? 0 : 1], T = _mv[2].clone(), goal = m.at(h, new Vector3()), palm = new Vector3(); let least = Infinity, best = null; const out = new Vector3(sx, 0, 0).applyQuaternion(turn(P.yaw + P.twist, 0, 0, _mq[2])); for (let i = 0; i < 9; i++) { if (i > 1) _vPole.addScaledVector(out, 0.15); /* (the elbow goes out where a shoulder reaches no further back) */ within(J, [], undefined, SPREAD - 3); o.updateMatrixWorld(true); palm.set(0, -rig.grip * scale, 0).applyQuaternion(hd.getWorldQuaternion(_mq[3])).add(hd.getWorldPosition(_w)); const e = palm.distanceTo(goal); if (e < least) { least = e; best = J.map(([b]) => b.quaternion.clone()); } if (e < 0.004) break; T.add(goal).sub(palm); solveArmIKWithPole(o, bone(`upperarm_${sd}`), bone(`forearm_${sd}`), hd, T, _vPole, null, 1); } J.forEach(([b], i) => b.quaternion.copy(best[i])); o.updateMatrixWorld(true); } /* (within the arm's ends, the palm where it was to be) */
    curlFist(bone, sd, g);
  }
  if (m.from?.q && m.left < 1) { // (off a seat that may lie on its side or upside down: out of the very pose they sat in, bone by bone in the scene: people/crawl.js)
    const k = m.left, to = BASE_BONES.map((n) => [n, bone(n)?.getWorldQuaternion(new Quaternion())]), at = hips.getWorldPosition(new Vector3()).lerp(m.from.hips, 1 - k); hips.position.copy(hips.parent.worldToLocal(at)); hips.updateMatrixWorld(true);
    for (const [n, q1] of to) if (q1 && m.from.q[n]) set(bone(n), q1.slerp(m.from.q[n], 1 - k));
  }
  if (w < 1) { for (const [b, q0, p0] of from) { b.quaternion.copy(_qt.copy(q0).slerp(b.quaternion, w)); if (p0) b.position.lerpVectors(p0, b.position.clone(), w); } o.updateMatrixWorld(true); }
}

/** Lightweight skeletal living overlay for Crowd NPCs and near-traffic 2-wheeler riders (reuses full GTA melee/hit/knockdown/foot-down). */
export function npcLayer(c, rig) {
  const o = c.object, B = {}, bone = (n) => (B[n] ??= o.getObjectByName(n));
  const s = { stance: 0, blockW: 0, fallW: 0, fallPitchDir: -1, fallRoll: 0, getupW: 0, getupU: 0, fallAnchorW: 1, hijackTailW: 0, hijackTailPhase: null, kickTailW: 0, pedalW: 0, standW: 0, footDownW: 0, rowW: 0, steerA: 0, actW: 0, lastAct: null, lastRowPhase: 0, dizzyW: 0, limpW: 0, combatHold: 0, umbrellaW: 0, ikDrop: 0, pushW: 0, lookYaw: 0, lookPitch: 0 };
  const st = { pose: null, dt: 0, living: null, lookTarget: null };
  let livClock = 0;
  const own = (ch, dt) => {
    const lt = st.lookTarget;
    st.lookTarget = null;
    const stepDt = Math.max(0, dt || 0);
    livClock += stepDt;
    const liv = st.living;
    const flags = updateLivingState(s, liv, st, stepDt);
    const wantLook = !!(lt || liv?.lookTarget || Math.abs(s.lookYaw) > 1e-4 || Math.abs(s.lookPitch) > 1e-4);
    if (!flags.hasLiv && !wantLook) return;
    const hips = bone("hips"), spine = bone("spine"), head = bone("head");
    if (!hips || !spine) return;
    const undo = (ch.undo = []), keep = (b) => undo.push([b, b.quaternion.clone(), b === hips ? b.position.y : null, (b === hips && (s.plan || liv?.climb)) || b.name.startsWith("upperarm") ? b.position.clone() : null]);
    for (const n of BASE_BONES) if (bone(n)) keep(bone(n));
    if (flags.needsFingers) for (const n of HAND_BONES) if (bone(n)) keep(bone(n));
    o.updateMatrixWorld(true);
    const scale = o.getWorldScale(_v).y;
    const hipsParentY = hips.parent.getWorldScale(_w).y;
    if (flags.hasLiv) applyLivingOverlay(o, bone, s, rig, scale, hipsParentY, st, liv, flags, livClock);
    if (wantLook && !flags.falling && !flags.getup) {
      applyHeadLookAt(head, spine, lt || liv?.lookTarget || null, o, o.rotation.y, stepDt, s);
    }
  };
  const fn = (ch, dt = st.dt) => { const m = st.living?.mount; if (m && s.mountW >= 1) st.lookTarget = null; else own(ch, dt); poseMount(ch, bone, s, m, Math.max(0, dt || 0), rig); };
  fn.st = st; fn.s = s;
  return fn;
}
