// Role-play driving (G5c): the player's vehicle (arcade handling), its controls, parked vehicles to borrow, enter/exit
// and bumps. Pure, no DOM, no three.js. Frame: local metres, x east, y north; heading h = atan2 (0 = east, counter-
// clockwise), as roads.js. Handling numbers are game tuning (illustrative), not vehicle data; fuel-free; a collision
// is a bump (the vehicle bounces and slows, nothing breaks, nobody is hurt).
import { pointAt, laneOffset, limitOf, LANE_W } from "./roads.js";
import { WHO, parkBan } from "../../../core/law.js";
import { now as clockNow, vnHour } from "../../../core/clock.js";
import { bodyDiscs as bodyAt } from "../world/place.js";
import { VEHICLE_SPECS, createDriveState, stepDriveDynamics, syncDriveVelocity, resolveWallImpact, integrateVelocityAndYaw } from "./specs.js";
import { createVehicleHealth, speedScaleOf, resolveVehicleImpact, stepVehicleHealth, MAX_HP_BY_KIND } from "./damage.js";
import { handling, lostEnergy, shareBlow } from "./blow.js";
import { BODY, TWO_WHEELS, RIDER_KG, boxContact, collide, offBumper, riderThrow } from "./crash.js";

/** Drivable kinds (G5a draws scooter, underbone, sedan, SUV, bus with wheels as separate nodes + 4 extended VN classes). */
export const KINDS = {
  scooter: { alat: 6, group: "bike", vmax: 22, rev: 2, accel: 3.2, brake: 7, wb: 1.3, steer: 0.6, grip: 9, r: 0.9, bike: true },
  underbone: { alat: 6, group: "bike", vmax: 24, rev: 2, accel: 3, brake: 7, wb: 1.25, steer: 0.6, grip: 9, r: 0.9, bike: true },
  sedan: { alat: 7, group: "car", vmax: 42, rev: 5, accel: 3.4, brake: 8, wb: 2.7, steer: 0.55, grip: 6, r: 2.2 },
  suv: { alat: 6.5, group: "car", vmax: 40, rev: 5, accel: 3.1, brake: 8, wb: 2.8, steer: 0.52, grip: 5.5, r: 2.3 },
  // the player's own xe đạp (B, owner 2026-12-06: 9.5 m/s pedalling, 12.7 with Shift): pace = the pedalling cap; free =
  // no off-road slowdown (the player rides on grass and sidewalks as they walk there)
  bicycle: { alat: 5, group: "bike", vmax: 12.7, pace: 9.5, rev: 1, accel: 4.5, brake: 6, wb: 1.16, steer: 0.6, grip: 9, r: 0.6, bike: true, free: true },
  ambulance: { alat: 5.6, group: "car", vmax: 42, rev: 4.5, accel: 2.6, brake: 7.6, wb: 3.75, steer: 0.6, grip: 5.2, r: 2.9 },
  bus: { alat: 3.5, group: "big", vmax: 27, rev: 3, accel: 1.4, brake: 5, wb: 6, steer: 0.6, grip: 4, r: 4.5 },
  xichlo: { alat: 4.5, group: "bike", vmax: 7.5, pace: 5.8, rev: 1.2, accel: 2.6, brake: 5, wb: 1.5, steer: 0.65, grip: 8, r: 1.0, free: true },
  bagac: { alat: 4.8, group: "bike", vmax: 16, pace: 13.5, rev: 2.5, accel: 2.8, brake: 6, wb: 1.62, steer: 0.6, grip: 7, r: 1.15 },
  xuong: { alat: 3.0, group: "boat", vmax: 11, pace: 8.5, rev: 2.5, accel: 2.2, brake: 3.5, wb: 2.4, steer: 0.55, grip: 3.2, r: 1.4, watercraft: true, free: true },
  boat_motor: { alat: 4.2, group: "boat", vmax: 18, pace: 14, rev: 3.5, accel: 3.2, brake: 4.5, wb: 3.0, steer: 0.52, grip: 3.8, r: 1.8, watercraft: true, free: true },
};
const OFFROAD = 0.45; // top speed share away from any road (pavements, grass): arcade
const BIKE_PACE = 0.85; // a motorbike's pace on the gas: this share of the limit (city 50 / 60 → 43 / 51 km/h; game tuning)
const ROAD_D = 9; // m from a centre line still "on the road"

/** The steering of the drawn model and its rider's hands (chars.js vehicle(), pose.js): + left there, st.steer + right. */
export const modelSteer = (st) => -(st?.steer || 0);

/** A vehicle state. */
export function createVehicle(kind = "scooter", x = 0, y = 0, h = 0) {
  if (!KINDS[kind]) throw new Error(`unknown vehicle ${kind}`);
  return {
    kind, x, y, h, mh: h, v: 0, vx: 0, vy: 0, latV: 0, yawRate: 0, steer: 0, lean: 0, spin: 0, honk: 0, limit: null, onRoad: false, hint: null, bob: 0, roll: 0, wake: 0,
    suspPitch: 0, suspPitchV: 0, suspRoll: 0, suspRollV: 0, suspHeave: 0, suspHeaveV: 0, braking: false, turnSignal: 0, _prevV: 0, _prevH: h,
    _syncV: 0, _syncMh: h,
  };
}

function springStep(pos, vel, target, omega, zeta, dt) {
  const steps = dt > 0.03 ? 2 : 1, h = dt / steps;
  for (let i = 0; i < steps; i++) {
    const a = omega * omega * (target - pos) - 2 * zeta * omega * vel;
    vel += a * h;
    pos += vel * h;
  }
  return [pos, vel];
}

/** Update critically-damped 2nd-order suspension pitch/roll/heave and brake/signal flags on a vehicle state. */
export function stepSuspension(st, dt, prevV = st._prevV ?? st.v, prevH = st._prevH ?? st.h, input = null) {
  const K = KINDS[st.kind] || {};
  const safeDt = Math.max(0.004, Math.min(0.1, dt || 0.016));
  const accel = clamp((st.v - prevV) / safeDt, -18, 18);
  const yawRate = wrap(st.h - prevH) / safeDt;
  const latA = clamp(st.v * yawRate, -16, 16);
  const noRoadSusp = !!K.watercraft || st.kind === "bicycle";
  const tPitch = noRoadSusp ? 0 : clamp(accel * (K.bike ? 0.0055 : 0.0085), -0.14, 0.14);
  const tRoll = (K.watercraft || K.bike || st.kind === "xichlo") ? 0 : clamp(latA * 0.0095 + (st.latV || 0) * 0.012, -0.16, 0.16);
  const tHeave = noRoadSusp ? 0 : clamp(-Math.abs(accel) * 0.0012 - Math.abs(latA) * 0.0008, -0.12, 0.12);
  const omega = K.bike ? 11.0 : 8.5, zeta = 0.78;
  [st.suspPitch, st.suspPitchV] = springStep(st.suspPitch || 0, st.suspPitchV || 0, tPitch, omega, zeta, safeDt);
  [st.suspRoll, st.suspRollV] = springStep(st.suspRoll || 0, st.suspRollV || 0, tRoll, omega, zeta, safeDt);
  [st.suspHeave, st.suspHeaveV] = springStep(st.suspHeave || 0, st.suspHeaveV || 0, tHeave, omega * 1.15, zeta, safeDt);
  st.suspPitch = clamp(st.suspPitch, -0.14, 0.14);
  st.suspRoll = clamp(st.suspRoll, -0.16, 0.16);
  st.suspHeave = clamp(st.suspHeave, -0.12, 0.12);
  st.braking = !!(input?.handbrake || ((input?.brake || 0) > 0.1 && st.v >= -0.25) || accel < -2.2);
  st.turnSignal = Math.abs(st.steer || 0) > 0.12 ? (st.steer < 0 ? 1 : -1) : 0;
  st._prevV = st.v;
  st._prevH = st.h;
  return st;
}

function applyCrashJolt(st, impactSpeed, sideSign = 0) {
  const j = clamp(impactSpeed * 0.06, 0, 0.85);
  st.suspPitchV = clamp((st.suspPitchV || 0) - j, -1.6, 1.6);
  st.suspHeaveV = clamp((st.suspHeaveV || 0) - j * 0.25, -0.6, 0.6);
  if (sideSign) st.suspRollV = clamp((st.suspRollV || 0) + sideSign * j * 0.65, -1.4, 1.4);
}

/** The bodies this one runs into ({id, kind, x, y, h, v or vx, vy, mass, r; L, W (m): its box, else a disc of r; movable:
 *  it can be knocked away, from minHit m/s on; down: a two-wheeler lying on its side}): each contact is one impulse between the two masses (crash.js), so a car keeps its speed
 *  against a motorbike and stops against a bus. A movable one gets its share: o.x, o.y pushed out, event {type: "struck",
 *  with, other: o, vx, vy, w: its velocity after, dv, speed: the closing speed}. */
function resolveOtherVehicles(st, others, selfRadius, selfMass, ev, { isLiving = false, vh = null, input = null, now = 0, joltTarget = st } = {}) {
  if (!others?.length) return;
  syncDriveVelocity(st);
  const [L, W] = BODY[st.kind] || [selfRadius * 2, selfRadius * 2], m = selfMass + (TWO_WHEELS.has(st.kind) && st.kind !== "bicycle" ? RIDER_KG : 0);
  for (const o of others) {
    const oMass = o.mass ?? (VEHICLE_SPECS[o.kind]?.mass || ((o.r || 1) >= 3.5 ? 8000 : 1200));
    let c;
    if (o.L) c = boxContact({ x: st.x, y: st.y, h: st.h, L, W }, { x: o.x, y: o.y, h: o.h || 0, L: o.L, W: o.W });
    else {
      const dx = st.x - o.x, dy = st.y - o.y, d = Math.hypot(dx, dy), depth = selfRadius + (o.r || 1) - d;
      const nx = d > 1e-6 ? dx / d : -Math.cos(st.h), ny = d > 1e-6 ? dy / d : -Math.sin(st.h);
      c = depth > 0 ? { nx, ny, depth, px: o.x + nx * (o.r || 1), py: o.y + ny * (o.r || 1) } : null;
    }
    if (!c) continue;
    const light = !!o.movable && TWO_WHEELS.has(o.kind) && !TWO_WHEELS.has(st.kind);
    if (light) c = offBumper(c, st, W, o);
    const meets = -((st.vx - (o.vx ?? Math.cos(o.h || 0) * (o.v || 0))) * c.nx + (st.vy - (o.vy ?? Math.sin(o.h || 0) * (o.v || 0))) * c.ny);
    const movable = !!o.movable && meets >= (o.minHit || 0), share = !movable ? 1 : oMass === Infinity ? 1 : oMass / (m + oMass);
    st.x += c.nx * c.depth * share; st.y += c.ny * c.depth * share;
    if (share < 1) { o.x -= c.nx * c.depth * (1 - share); o.y -= c.ny * c.depth * (1 - share); }

    const v0x = st.vx, v0y = st.vy, speed = Math.hypot(v0x, v0y);
    const me = { x: st.x, y: st.y, vx: v0x, vy: v0y, w: 0, m, L, W }; // (the yaw rate it steers with is no spin to hit with)
    const it = {
      x: o.x, y: o.y, vx: o.vx ?? Math.cos(o.h || 0) * (o.v || 0), vy: o.vy ?? Math.sin(o.h || 0) * (o.v || 0), w: o.w || 0,
      m: oMass, L: o.L || (o.r || 1) * 2, W: o.W || (o.r || 1) * 2,
    };
    const ox = it.vx, oy = it.vy, closing = light ? collide(me, it, c, 0.05, 0.1) : collide(me, it, c); // (it crumples, its paint slides on the bumper)
    const [own, its] = closing > 0 ? shareBlow(lostEnergy(c.mu, closing), { kind: st.kind, m }, { kind: o.kind, m: oMass }) : [0, 0]; // (one energy: each one's share of it)
    if (closing > 0) {
      st.vx = me.vx; st.vy = me.vy;
      const spin = clamp(me.w, -2.5, 2.5);
      st.h = wrap(st.h + spin * 0.03);
      st.yawRate = (st.yawRate || 0) + spin;
      applyCrashJolt(joltTarget, Math.hypot(me.vx - v0x, me.vy - v0y), Math.sign(spin));
      o.vx = it.vx; o.vy = it.vy; o.w = it.w;
      if (movable) ev.push({ type: "struck", with: o.id, other: o, vx: it.vx, vy: it.vy, w: it.w, dv: Math.hypot(it.vx - ox, it.vy - oy), speed: closing, at: c, its, m, mo: oMass });
    }
    if (closing > 0.5 || (!o.down && speed > 0.5)) { // (pushing a fallen bike along is no new blow each frame)
      ev.push({ type: "bump", with: o.id, speed: Math.max(speed, closing) });
      if (isLiving && closing >= 2.5) {
        const imp = resolveVehicleImpact({
          selfKind: st.kind, selfHealth: vh, selfSpeed: closing, selfHeading: st.h,
          otherMass: oMass, own, otherSpeed: 0, riderHelmet: !!input?.helmet, riderSeated: input?.riderSeated !== false, now,
          thrown: riderThrow(v0x, v0y, st.vx - v0x, st.vy - v0y),
        });
        ev.push({ type: "impact", with: o.id, speed: closing, other: o, at: c, own, m, mo: oMass, ...imp });
        for (const he of imp.healthEvents) ev.push(he);
      }
    }
    const ch1 = Math.cos(st.h), sh1 = Math.sin(st.h);
    st.v = st.vx * ch1 + st.vy * sh1;
    st.mh = Math.hypot(st.vx, st.vy) > 0.15 ? Math.atan2(st.vy, st.vx) : st.h;
    st._syncV = st.v;
    st._syncMh = st.mh;
  }
  for (let k = 0; k < 3; k++) { // (a round bumper turns the push, one pushed out may stand in the next: until all are apart)
    let on = false; for (const o of others) { const c = o.L && boxContact({ x: st.x, y: st.y, h: st.h, L, W }, { x: o.x, y: o.y, h: o.h || 0, L: o.L, W: o.W }); if (!(c?.depth > 0.02)) continue; on = true; if (o.movable && !o.a) { /* (one of the traffic is where its sim has it) */ o.x -= c.nx * c.depth; o.y -= c.ny * c.depth; } else { st.x += c.nx * c.depth; st.y += c.ny * c.depth; } }
    if (!on) break;
  }
}

/** The speed the gas holds on a road: its limit (a motorbike BIKE_PACE of it), never over the kind's top speed; with
 * boost (Shift) or off any road graph, the top speed (the speed chip then warns when over the limit). */
export function cruiseCap(st, boost = false, vmax = KINDS[st.kind].vmax) {
  const K = KINDS[st.kind];
  if (K.pace) return boost ? vmax : Math.min(vmax, K.pace); // (a bicycle: the rider's own pace, any road)
  return boost || !st.limit ? vmax : Math.min(vmax, st.limit * (K.bike ? BIKE_PACE : 1));
}

/**
 * One step. input {throttle 0..1, brake 0..1, steer −1 (left)..1 (right), handbrake bool, honk bool, boost bool}; env {graph
 * (roads.buildGraph), hit(x, y, r) (logic.blocker's), others [{x, y, r, id}] (traffic agents, parked vehicles)}.
 * → events [{type: "bump", with: "building"|id, speed}, {type: "honk"}]. Updates st: x, y, h (nose), mh (motion
 * heading: drift-lite lag), v (m/s, < 0 reversing), steer (rad), lean (rad, bikes; + leans right), spin (wheel angle,
 * rad), limit (m/s or null), onRoad, hint {dx, dy, dh} (lane-keeping: the right-lane centre and its heading error).
 */
export function stepVehicle(st, input, dt, env = {}) {
  const K = KINDS[st.kind], S = VEHICLE_SPECS[st.kind] || K, ev = [];
  dt = Math.min(dt, 0.1);
  const prevV = st.v, prevH = st.h;
  const thr = clamp(input.throttle || 0, 0, 1), brk = clamp(input.brake || 0, 0, 1);
  const nr = K.watercraft ? null : (env.graph?.near(st.x, st.y, ROAD_D) || null);
  st.onRoad = !!nr; roadOf(st, nr);
  const vmax = K.vmax * (K.watercraft || nr || !env.graph || K.free ? 1 : OFFROAD);
  const cap = cruiseCap(st, input.boost, vmax);

  syncDriveVelocity(st);
  const vCur = st.vx * Math.cos(st.h) + st.vy * Math.sin(st.h);
  let accelDelta = 0;
  if (thr > 0 && vCur >= -0.2) accelDelta += K.accel * thr * Math.max(0, 1 - (Math.max(0, vCur) / cap) ** 3) * dt;
  if (thr > 0 && vCur > cap) accelDelta -= Math.min(vCur - cap, K.brake * 0.3 * dt);
  if (brk > 0) {
    if (vCur > 0.3) accelDelta -= Math.min(vCur, K.brake * brk * dt);
    else accelDelta += Math.max(-K.rev - vCur, -K.accel * 0.6 * brk * dt);
  }
  if (thr > 0 && vCur < -0.2) accelDelta += Math.min(-vCur, K.brake * thr * dt);

  const { yaw } = integrateVelocityAndYaw(st, S, {
    steerCmd: input.steer || 0,
    handbrake: !!input.handbrake,
    waterSteerBoost: K.watercraft && (thr > 0 || brk > 0),
    accelDelta,
    noThrottleCoast: !thr && !brk,
    cap: vmax,
    dt,
  });

  if (K.bike) st.lean += (clamp(Math.atan((st.v * -yaw) / 9.81), -0.6, 0.6) - st.lean) * Math.min(1, 5 * dt);
  if (K.watercraft) {
    st.wake = clamp(Math.abs(st.v) / K.vmax, 0, 1);
    st.roll += (clamp(-yaw * 0.35, -0.25, 0.25) - st.roll) * Math.min(1, 4 * dt);
    st.bob = Math.sin(st.spin * 1.4) * 0.035 + st.wake * 0.03;
  }
  st.spin = (st.spin + (st.v * dt) / 0.3) % (2 * Math.PI);

  if (K.watercraft && env.water) {
    const shore = resolveWallImpact(st, env.water, K.r * 0.6, dt, { restitution: 0.20, scrub: 0.25, isWater: true });
    if (shore) ev.push({ type: "bump", with: "shore", ...shore });
  } else if (env.hit) {
    const wall = resolveWallImpact(st, env.hit, K.r * 0.6, dt, { restitution: 0.25, scrub: 0.20 });
    if (wall) {
      ev.push({ type: "bump", with: "building", ...wall });
      applyCrashJolt(st, wall.normalSpeed, 0);
    }
  } else {
    st.x += st.vx * dt;
    st.y += st.vy * dt;
  }

  resolveOtherVehicles(st, env.others, K.r * 0.6, S.mass || 500, ev, { isLiving: false, joltTarget: st });

  st.honk = Math.max(0, st.honk - dt);
  if (input.honk && st.honk <= 0) { st.honk = 1.2; ev.push({ type: "honk" }); }
  stepSuspension(st, dt, prevV, prevH, input);
  return ev;
}

/** The limit where st drives (the sign standing there first, as the traffic reads it: core/law.js) and the lane-keeping hint. */
function roadOf(st, nr) {
  st.road = nr; st.hint = nr ? laneHint(nr, st) : null;
  st.limit = nr ? limitOf(nr.e, KINDS[st.kind].group, st.hint.dir, st.hint.dir > 0 ? nr.s : nr.e.len - nr.s, WHO[st.kind] ? st.kind : KINDS[st.kind].group, vnHour(clockNow())) : null;
}
/** Lane keeping: the centre of the outer lane for the direction the vehicle faces, and the heading error. */
function laneHint(nr, st) {
  const e = nr.e, out = [0, 0, 0], fw = pointAt(e, nr.s, 1, 0, out)[2];
  const dir = Math.cos(st.h - fw) >= 0 ? 1 : -1, s = dir > 0 ? nr.s : e.len - nr.s;
  pointAt(e, s, dir, laneOffset(KINDS[st.kind].bike ? e.lanes - 1 : 0), out);
  return { dx: out[0] - st.x, dy: out[1] - st.y, dh: wrap(out[2] - st.h), dir };
}

/** Over the limit? → km/h over (0 when within it or off the road). */
export const overLimit = (st) => (st.limit ? Math.max(0, Math.round((st.v - st.limit) * 3.6)) : 0);

// --- controls -------------------------------------------------------------------------------------------------------
/** Keyboard (KeyboardEvent.code values held) → input. W/↑ throttle, S/↓ brake then reverse, A/← D/→ steer, Space
 * handbrake, H honk. E (enter/exit), F (fast-forward), C (camera) are edge-triggered actions the mode handles. */
export function keyInput(held) {
  const k = (c) => held.has(c);
  return {
    throttle: k("KeyW") || k("ArrowUp") ? 1 : 0,
    brake: k("KeyS") || k("ArrowDown") ? 1 : 0,
    steer: (k("KeyD") || k("ArrowRight") ? 1 : 0) - (k("KeyA") || k("ArrowLeft") ? 1 : 0),
    handbrake: k("Space"), honk: k("KeyH"), boost: k("ShiftLeft") || k("ShiftRight"),
  };
}
/** Axes → input: stickX (−1..1, the mode's A / D) steers; gas and brake 0..1 each (W / S). (Named for the touch stick
 *  it once served: the 3D is desktop-only since 2026-12-08.) */
export function touchInput({ stickX = 0, gas = 0, brake = 0, handbrake = false, honk = false, boost = false } = {}) {
  return { throttle: clamp(gas, 0, 1), brake: clamp(brake, 0, 1), steer: clamp(stickX, -1, 1), handbrake, honk, boost };
}

// --- parked vehicles, enter / exit ----------------------------------------------------------------------------------
/**
 * Parked vehicles along secondary, tertiary and residential scene roads (an illustrative rule): one every `every` m on
 * the right of each direction, not within 15 m of a junction nor in any road's lanes. Kinds: motorbikes 3 in 4, else
 * sedan / SUV. Deterministic for a seed. → [{id, kind, x, y, h}]
 * With `space` (core/space.js createSpace + world/place.js occupancy as space.occ) each motorbike stands just off the drawn
 * carriageway, each car on it along the kerb (0.3 m behind the kerb, its whole body: `size(kind)` → [width, length], the catalog's true_m), and only
 * where its body takes no ground another thing holds (a trunk, a post, a shop's bikes, a stall, another parked one):
 * the ones placed take theirs ("parked"). Without it: 0.9 lane outside the outer lane (the 2D's and the tests' plan).
 */
export function planParked(g, seed = 1, { every = 45, cap = 400, near = null, radius = Infinity, ok = null, space = null, size = null } = {}) {
  let a = seed >>> 0;
  const r = () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
  const out = [], tmp = [0, 0, 0], occ = space?.occ, taken = [];
  for (const e of g.edges) {
    if (!e.urban || e.cls < 2 || e.len < 40) continue;
    for (const dir of e.oneway ? [e.oneway] : [1, -1]) { // (right of its travel, never left of a one-way street)
      for (let s = 15 + r() * every; s < e.len - 15 && out.length < cap; s += every * (0.6 + 0.8 * r())) {
        const u = r(), kind = u < 0.4 ? "scooter" : u < 0.75 ? "underbone" : u < 0.9 ? "sedan" : "suv";
        const off0 = laneOffset(e.lanes - 1);
        pointAt(e, s, dir, off0 + LANE_W * 0.9, tmp);
        if (near && Math.hypot(tmp[0] - near.x, tmp[1] - near.y) > radius) continue;
        let discs = null, body = null;
        if (space) { // the body's inner side 0.3 m behind the drawn kerb (the graph's lanes and the drawn width may differ)
          const [W, L] = body = size?.(kind) || [KINDS[kind].bike ? 0.7 : 1.9, KINDS[kind].bike ? 2 : 4.6];
          pointAt(e, s, dir, off0, tmp);
          const c0 = space.clear(tmp[0], tmp[1], 12);
          if (!(c0 > -12 && c0 < 12)) continue; // (no drawn carriageway there: the graph's road is not drawn)
          // (a car stands on the road against the kerb, never on the pavement, and only where a lane's traffic still passes it)
          const car = !KINDS[kind].bike; if (car && -c0 < W + 1.3) continue;
          pointAt(e, s, dir, off0 - c0 + (car ? -W / 2 - 0.2 : W / 2 + 0.3), tmp);
          if (car ? space.clear(tmp[0], tmp[1]) > -W / 2 : space.clear(tmp[0], tmp[1]) < W / 2 + 0.2) continue; // (another carriageway close by)
          discs = bodyAt(tmp[0], tmp[1], tmp[2], W, L);
          if (discs.some(([x, y, rr]) => space.hit(x, y, rr) || space.wet(x, y) || space.rail?.(x, y) < 0.8) || occ?.hits(discs, (k) => k !== "parked") || taken.some((d) => discs.some((q) => Math.hypot(d[0] - q[0], d[1] - q[1]) < d[2] + q[2]))) continue;
        } else {
          const nr = g.near(tmp[0], tmp[1], 10);
          if (nr && nr.d < laneOffset(nr.e.lanes - 1) + LANE_W * 0.6) continue; // in some road's lanes (another road close by)
        }
        const on = g.near(tmp[0], tmp[1], 16); if (on?.e !== e || on.side * dir < 0 || parkBan(g, tmp[0], tmp[1], kind, { bay: true })) continue; // (they stand in painted bays off the carriageway: core/law.js)
        if (ok && !ok(tmp[0], tmp[1])) continue; // (ok(x, y): the caller's ground check — not in a building)
        if (discs) taken.push(...discs);
        out.push({ id: `p${out.length}`, kind, x: tmp[0], y: tmp[1], h: tmp[2], body });
      }
    }
  }
  occ?.set("parked", taken);
  return out;
}
/** The parked vehicle within `maxD` m of a player on foot, or null. */
export function nearestParked(list, x, y, maxD = 3) {
  let best = null, bd = maxD;
  for (const p of list) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } }
  return best;
}
/** E on foot next to a parked vehicle: it leaves the list and becomes the player's vehicle. */
export function enter(list, p) {
  const i = list.indexOf(p);
  if (i < 0) return null;
  list.splice(i, 1);
  return createVehicle(p.kind, p.x, p.y, p.h);
}
export const BOARD_V = 5; // m/s: the way to the saddle or the door is run
/** The way of someone on foot at (x0, y0) to (sx, sy) at the left side of the vehicle v {kind, x, y, h}: straight, or from
 *  its right side round its nearer end, never through it. → {pts, len}; at(u 0..1) → [x, y, dx, dy (the way it goes)]. */
export function boardPath(x0, y0, sx, sy, v) {
  const c = Math.cos(v.h), s = Math.sin(v.h), [L, W] = BODY[v.kind] || BODY.sedan, f = (x0 - v.x) * c + (y0 - v.y) * s, l = -(x0 - v.x) * s + (y0 - v.y) * c;
  const pts = [[x0, y0]], end = (Math.sign(f) || -1) * (L / 2 + 0.4), put = (a, b) => pts.push([v.x + a * c - b * s, v.y + a * s + b * c]);
  if (l < 0 && Math.abs(f) < L / 2) put(end, Math.min(l, -W / 2 - 0.2));
  if (l < 0 || (Math.abs(f) > L / 2 && l < W / 2 + 0.2)) put(end, W / 2 + 0.2);
  pts.push([sx, sy]);
  const seg = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1])), len = seg.reduce((a, b) => a + b, 0);
  return { pts, len, at(u) {
    let d = Math.max(0, Math.min(1, u)) * len, i = 0;
    while (i < seg.length - 1 && d > seg[i]) d -= seg[i++];
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1], k = seg[i] > 1e-6 ? Math.min(1, d / seg[i]) : 1;
    return [ax + (bx - ax) * k, ay + (by - ay) * k, bx - ax, by - ay];
  } };
}
let exits = 0;
/** Heading h (atan2, from east) → the walking code's yaw (logic.step: from north, clockwise). */
export const toYaw = (h) => Math.PI / 2 - h;
/** E in a vehicle (only when |v| < 1 m/s): it stays parked where it is; → the player's spot beside it (left side, else
 * right, else behind, the first not in a building; hits: asked one after another, a boat's first for dry land, then for free water
 * beside the hull) or null when still moving. */
export function exit(list, st, ...hits) {
  if (Math.abs(st.v) >= 1) return null;
  list.push({ id: `x${++exits}`, kind: st.kind, x: st.x, y: st.y, h: st.h, ...(st.health ? { health: st.health } : {}) });
  const w = KINDS[st.kind].r * 0.6 + 0.8;
  for (const hit of hits.length ? hits : [null]) for (const [ox, oy] of [[0, w], [0, -w], [-(BODY[st.kind]?.[0] || 4) / 2 - 0.6, 0]]) { // in the vehicle frame: +y left; behind it, past its tail
    const x = st.x + Math.cos(st.h) * ox - Math.sin(st.h) * oy, y = st.y + Math.sin(st.h) * ox + Math.cos(st.h) * oy;
    if (!hit || !hit(x, y, 0.4)) return { x, y, yaw: toYaw(st.h) };
  }
  return { x: st.x, y: st.y, yaw: toYaw(st.h) };
}

/** Ensure living-world dynamics (`dyn`) and durability (`health`) objects exist on vehicle state `st`. */
export function attachLivingState(st) {
  if (!st.dyn) st.dyn = createDriveState(st.kind, { x: st.x, y: st.y, h: st.h });
  if (!st.health) st.health = createVehicleHealth(st.kind);
  return st;
}

/**
 * Living-world driving step combining distinct propulsion physics (specs.js), true mass-ratio crashes,
 * hard-braking inertial bail-outs, and 4-stage vehicle burn/explosion (damage.js).
 */
export function stepLivingVehicle(st, input, dt, env = {}) {
  attachLivingState(st);
  const K = KINDS[st.kind], S = VEHICLE_SPECS[st.kind] || K, ev = [];
  const now = env.now ?? Date.now();
  const prevV = st.v, prevH = st.h;
  const dyn = st.dyn, vh = st.health;

  dyn.x = st.x; dyn.y = st.y; dyn.h = st.h; dyn.mh = st.mh; dyn.v = st.v;
  dyn.vx = st.vx; dyn.vy = st.vy; dyn.yawRate = st.yawRate || 0; dyn._syncV = st._syncV; dyn._syncMh = st._syncMh;

  const nr = K.watercraft ? null : (env.graph?.near(st.x, st.y, ROAD_D) || null);
  st.onRoad = !!nr;
  roadOf(st, nr);

  syncDriveVelocity(st);
  const v0x = st.vx, v0y = st.vy; // (a rider thrown by a wall flies on with it)
  const dynEv = stepDriveDynamics(dyn, {
    ...input,
    offroad: !nr && !!env.graph && !K.free,
    speedScale: speedScaleOf(vh), hurt: handling(vh, st.kind),
  }, clamp(dt, 0.001, 0.1), { now, water: env.water, hit: env.hit, mu: env.mu });
  for (const de of dynEv) {
    ev.push(de);
    if (de.type === "bump" && de.with === "building") {
      const impSpd = de.normalSpeed ?? de.speed ?? 0, post = env.give?.(dyn, de) || null; // (a post, a trunk: {own, keeps}: the force ends at what it holds, blow.js meetRooted)
      if (post) {
        de.own = post.own; de.narrow = true;
        if (post.keeps) { // (it gave way: on it goes with what is left)
          const g = impSpd * (post.keeps + 0.25);
          dyn.vx -= de.wnx * g; dyn.vy -= de.wny * g; dyn.v = dyn.vx * Math.cos(dyn.h) + dyn.vy * Math.sin(dyn.h); dyn.mh = Math.atan2(dyn.vy, dyn.vx); dyn._syncV = dyn.v; dyn._syncMh = dyn.mh;
        }
      }
      if (impSpd >= 2.5) {
        const imp = resolveVehicleImpact({
          selfKind: st.kind, selfHealth: vh, selfSpeed: impSpd * (1 - (post?.keeps || 0)), selfHeading: dyn.h, own: post?.own,
          otherMass: Infinity, isWall: true, riderHelmet: !!input.helmet, riderSeated: input.riderSeated !== false, now,
          thrown: post?.keeps ? null : riderThrow(v0x, v0y, 0, 0),
        });
        ev.push({ type: "impact", with: "building", speed: impSpd, ...imp });
        for (const he of imp.healthEvents) ev.push(he);
      }
      applyCrashJolt(st, de.normalSpeed ?? de.speed ?? 0, 0);
    }
  }

  // Hard braking inertial flip on bikes/open vehicles
  if (S.openCabin && dyn.decel > 12.5 && Math.abs(st.v) > 10.5 && input.riderSeated !== false) {
    const imp = resolveVehicleImpact({
      selfKind: st.kind, selfHealth: vh, selfSpeed: st.v, selfHeading: st.h,
      otherMass: Infinity, hardBrakeDecel: dyn.decel, riderHelmet: !!input.helmet, riderSeated: true, now,
    });
    if (imp.bailOut) ev.push({ type: "impact", cause: "hard_brake", ...imp });
  }

  // Other vehicle collisions (with mass-ratio momentum transfer, oblique bounce & structural damage)
  resolveOtherVehicles(dyn, env.others, K.r * 0.6, S.mass || 200, ev, {
    isLiving: true, vh, input, now, joltTarget: st,
  });

  // Advance health timers (black-smoke stall, burn countdown, explosion)
  for (const he of stepVehicleHealth(vh, dt, now)) {
    if (he.type === "stall") dyn.stalledUntil = now + (he.durationS || 0.6) * 1000;
    ev.push(he);
  }

  st.x = dyn.x; st.y = dyn.y; st.h = dyn.h; st.mh = dyn.mh; st.v = dyn.v;
  st.vx = dyn.vx; st.vy = dyn.vy; st.latV = dyn.latV; st.yawRate = dyn.yawRate;
  st._syncV = dyn._syncV; st._syncMh = dyn._syncMh;
  st.steer = dyn.steer; st.lean = dyn.lean; st.spin = dyn.spin;
  st.bob = dyn.bob; st.roll = dyn.roll; st.wake = dyn.wake;
  st.honk = Math.max(0, (st.honk || 0) - dt);
  if (input.honk && st.honk <= 0) { st.honk = 1.2; ev.push({ type: "honk" }); }
  stepSuspension(st, dt, prevV, prevH, input);
  return ev;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
