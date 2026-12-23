// 115 Ambulance Responder state machine (pure JS, zero DOM / Three.js): dispatches 1 active ambulance to
// KO'd civilian NPCs (`en_route` -> `treating` 4.5s -> `departing` -> despawn) with spatial siren telemetry.

export const EMS_SPEC = Object.freeze({
  role: "ambulance",
  kind: "ambulance",
  variant: "ambulance",
  group: "car",
  paint: "#f7f8fa",
  maxSpeed: 16.5,
  accel: 5.8,
  brake: 9.5,
  r: 2.9,
  stopRadius: 5, // m from the patient to its middle: 2 m to the bumper
  treatMs: 4500,
  departMs: 5000,
  sirenRange: 85,
});

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Create mutable 115 EMS responder state (capped at 1 active ambulance). */
export function createEmsState() {
  return {
    unit: null,
    nextSeq: 1,
    cooldownUntil: 0,
    siren: {
      active: false,
      audible: false,
      closestDist: Infinity,
      closestUnitId: null,
      closestPos: null,
      gain: 0,
      emitters: [],
    },
  };
}

/** Dispatch 115 ambulance toward a KO'd target if no ambulance is already active. */
export function dispatchAmbulance(state, { targetId = null, x = 0, y = 0, hospitalPos = null, graph = null, now = 0 } = {}) {
  if (!state || state.unit || now < (state.cooldownUntil || 0)) return state?.unit || null;
  const hPos = hospitalPos || { x: x + 65, y: y + 25 };
  const angToHosp = Math.atan2(hPos.y - y, hPos.x - x);
  const spawnDist = 42;
  let sx = x + Math.cos(angToHosp) * spawnDist;
  let sy = y + Math.sin(angToHosp) * spawnDist;
  let sh = wrapAngle(angToHosp + Math.PI);
  if (graph?.edges?.length) {
    let bestD = Infinity;
    for (const e of graph.edges) {
      if (!e?.pts?.length) continue;
      const mx = (e.pts[0] + e.pts[e.pts.length - 2]) * 0.5;
      const my = (e.pts[1] + e.pts[e.pts.length - 1]) * 0.5;
      const dTarget = Math.hypot(mx - x, my - y);
      if (dTarget >= 26 && dTarget <= 62 && dTarget < bestD) {
        bestD = dTarget;
        sx = mx;
        sy = my;
        sh = Math.atan2(y - my, x - mx);
      }
    }
  }
  state.unit = {
    id: `ems_${state.nextSeq++}`,
    role: EMS_SPEC.role,
    kind: EMS_SPEC.kind,
    variant: EMS_SPEC.variant,
    paint: EMS_SPEC.paint,
    targetId,
    targetPos: { x, y },
    hospitalPos: { x: hPos.x, y: hPos.y },
    x: sx,
    y: sy,
    h: sh,
    v: 0,
    steer: 0,
    phase: "en_route",
    treatMsLeft: EMS_SPEC.treatMs,
    departMsLeft: EMS_SPEC.departMs,
    createdAt: now,
  };
  return state.unit;
}

/** The player took the ambulance (now, ms) → its state, or null (none out). A patient still lying there gets help: the
 *  crew, put out beside the road, walk to them and treat them there; the next ambulance comes after that. */
export function takeAmbulance(state, now = 0) {
  const u = state?.unit;
  if (!u) return null;
  if (u.phase === "departing") { state.unit = null; state.cooldownUntil = now + 4000; resetSiren(state.siren); return u; }
  const walk = Math.max(0, Math.hypot(u.targetPos.x - u.x, u.targetPos.y - u.y) - 1.5) / 1.8;
  u.treatMsLeft = (u.phase === "treating" ? u.treatMsLeft : EMS_SPEC.treatMs) + Math.min(30, walk) * 1000;
  u.phase = "treating"; u.taken = true;
  return u;
}

function resetSiren(s) {
  s.active = false;
  s.audible = false;
  s.closestDist = Infinity;
  s.closestUnitId = null;
  s.closestPos = null;
  s.gain = 0;
  s.emitters = [];
}

// (the speed it can still brake from within the way left: it used to come too fast and stopped on the patient)
function steerDrive(u, destX, destY, stopR, maxSpeed, dt) {
  const dx = destX - u.x, dy = destY - u.y, d = Math.hypot(dx, dy);
  const tgtH = d > 0.2 ? Math.atan2(dy, dx) : u.h;
  const dh = wrapAngle(tgtH - u.h);
  u.steer = clamp(dh * 1.4, -0.55, 0.55);
  u.h = wrapAngle(u.h + clamp(dh, -2.4 * dt, 2.4 * dt));
  const wantV = d <= stopR ? 0 : clamp(Math.sqrt(2 * 0.7 * EMS_SPEC.brake * Math.max(0, d - stopR)), 2.5, maxSpeed) * Math.max(0.35, Math.cos(dh));
  if (u.v < wantV) u.v = Math.min(wantV, u.v + EMS_SPEC.accel * dt);
  else u.v = Math.max(wantV, u.v - EMS_SPEC.brake * dt);
  u.x += Math.cos(u.h) * u.v * dt;
  u.y += Math.sin(u.h) * u.v * dt;
  return d;
}

/** Advance the 115 EMS responder unit; automatically dispatches for KO'd civilians, treats for 4.5 s, revives, and departs. */
export function stepEms(state, { graph = null, hospitalPos = null, npcs = [], playerPos = null, dt = 0.016, now = 0 } = {}) {
  const ev = [];
  if (!state) return ev;
  const safeDt = clamp(dt || 0.016, 0.001, 0.1);

  if (!state.unit) {
    let koNpc = null;
    for (const n of npcs) {
      if (n?.vitals?.state === "ko" && !n.profile?.isOfficer) {
        koNpc = n;
        break;
      }
    }
    if (koNpc) {
      const u = dispatchAmbulance(state, {
        targetId: koNpc.id,
        x: koNpc.x,
        y: koNpc.y,
        hospitalPos,
        graph,
        now,
      });
      if (u) ev.push({ type: "ems_dispatched", id: u.id, targetId: koNpc.id, x: u.x, y: u.y });
    }
  }

  const u = state.unit;
  if (!u) {
    resetSiren(state.siren);
    return ev;
  }

  const target = u.targetId ? npcs.find((n) => n && n.id === u.targetId) : null;
  if (u.phase === "en_route") {
    if (target) {
      u.targetPos.x = target.x;
      u.targetPos.y = target.y;
    }
    if (target && target.vitals?.state === "ok") {
      u.phase = "departing";
      u.departMsLeft = EMS_SPEC.departMs;
    } else {
      const d = steerDrive(u, u.targetPos.x, u.targetPos.y, EMS_SPEC.stopRadius, EMS_SPEC.maxSpeed, safeDt);
      const arrived = d <= EMS_SPEC.stopRadius + 1.0 && Math.abs(u.v) <= 1.4;
      const timedOut = now - u.createdAt >= 18000;
      if (arrived || timedOut) {
        u.phase = "treating";
        u.v = 0;
        u.steer = 0;
        u.treatMsLeft = EMS_SPEC.treatMs;
        ev.push({ type: "ems_treating", id: u.id, targetId: u.targetId, x: u.x, y: u.y });
      }
    }
  } else if (u.phase === "treating") {
    u.v = 0;
    u.steer = 0;
    u.treatMsLeft = Math.max(0, u.treatMsLeft - safeDt * 1000);
    if (u.treatMsLeft <= 0) {
      if (target && target.vitals) {
        target.vitals.hp = Math.max(60, Math.round((target.vitals.maxHp || 100) * 0.65));
        target.vitals.state = "ok";
        target.vitals.stateMs = 0;
        target.vitals.dizzyMs = 0;
        target.vitals.safeUntil = now + 4000;
      }
      u.phase = "departing";
      u.departMsLeft = EMS_SPEC.departMs;
      ev.push({ type: "ems_revived", id: u.id, targetId: u.targetId, x: u.targetPos.x, y: u.targetPos.y });
    }
    if (u.taken && u.phase === "departing") { // (they have nothing to drive off in)
      ev.push({ type: "ems_departed", id: u.id, targetId: u.targetId });
      state.unit = null;
      state.cooldownUntil = now + 4000;
      resetSiren(state.siren);
      return ev;
    }
  } else if (u.phase === "departing") {
    const dAway = steerDrive(u, u.hospitalPos.x, u.hospitalPos.y, 1.0, EMS_SPEC.maxSpeed, safeDt);
    u.departMsLeft -= safeDt * 1000;
    const distP = playerPos ? Math.hypot(u.x - playerPos.x, u.y - playerPos.y) : dAway;
    if (u.departMsLeft <= 0 || dAway <= 3.0 || distP > 80) {
      ev.push({ type: "ems_departed", id: u.id, targetId: u.targetId });
      state.unit = null;
      state.cooldownUntil = now + 4000;
      resetSiren(state.siren);
      return ev;
    }
  }

  const sirenOn = u.phase === "en_route" || u.phase === "departing";
  const distP = playerPos ? Math.hypot(u.x - playerPos.x, u.y - playerPos.y) : 12;
  const gain = sirenOn && distP < EMS_SPEC.sirenRange ? Math.max(0, Math.pow(1 - distP / EMS_SPEC.sirenRange, 1.5)) : 0;
  state.siren = {
    active: sirenOn,
    audible: gain > 0.02,
    closestDist: distP,
    closestUnitId: u.id,
    closestPos: { x: u.x, y: u.y },
    gain,
    emitters: sirenOn ? [{ id: u.id, x: u.x, y: u.y, v: u.v, h: u.h, gain }] : [],
  };
  return ev;
}

/** Return active 115 EMS ambulance descriptor array (0 or 1 item) for 3D vehicle rendering. */
export function getEmsVehicles(world, nowMs = 0) {
  const u = world?.ems?.unit;
  if (!u || u.taken) return [];
  const halfPeriod = 220;
  const phase = ((Math.max(0, nowMs) % (halfPeriod * 2)) / (halfPeriod * 2));
  return [{
    id: u.id,
    role: EMS_SPEC.role,
    kind: EMS_SPEC.kind,
    variant: EMS_SPEC.variant,
    paint: EMS_SPEC.paint,
    x: u.x,
    y: u.y,
    h: u.h,
    v: u.v,
    steer: u.steer,
    lean: 0,
    phase: u.phase,
    beacon: { active: true, phase },
  }];
}

/** Return active 115 ambulance siren state (`active`, `audible`, `gain`, `emitters`) for sound synthesis. */
export function getEmsSirenState(world) {
  return world?.ems?.siren || { active: false, audible: false, closestDist: Infinity, gain: 0, emitters: [] };
}
