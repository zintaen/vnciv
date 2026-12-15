// Role-play driving (G5c): the player's vehicle (arcade handling), its controls, parked vehicles to borrow, enter/exit
// and bumps. Pure, no DOM, no three.js. Frame: local metres, x east, y north; heading h = atan2 (0 = east, counter-
// clockwise), as roads.js. Handling numbers are game tuning (illustrative), not vehicle data; fuel-free; a collision
// is a bump (the vehicle bounces and slows, nothing breaks, nobody is hurt).
import { pointAt, laneOffset, limitOf, LANE_W } from "./roads.js";
import { bodyDiscs as bodyAt } from "../world/place.js";
import { VEHICLE_SPECS, createDriveState, stepDriveDynamics } from "./specs.js";
import { createVehicleHealth, speedScaleOf, resolveVehicleImpact, stepVehicleHealth, MAX_HP_BY_KIND } from "./damage.js";

/** Drivable kinds (G5a draws scooter, underbone, sedan, SUV, bus with wheels as separate nodes + 4 extended VN classes). */
export const KINDS = {
  scooter: { alat: 6, group: "bike", vmax: 22, rev: 2, accel: 3.2, brake: 7, wb: 1.3, steer: 0.6, grip: 9, r: 0.9, bike: true },
  underbone: { alat: 6, group: "bike", vmax: 24, rev: 2, accel: 3, brake: 7, wb: 1.25, steer: 0.6, grip: 9, r: 0.9, bike: true },
  sedan: { alat: 7, group: "car", vmax: 42, rev: 5, accel: 3.4, brake: 8, wb: 2.7, steer: 0.55, grip: 6, r: 2.2 },
  suv: { alat: 6.5, group: "car", vmax: 40, rev: 5, accel: 3.1, brake: 8, wb: 2.8, steer: 0.52, grip: 5.5, r: 2.3 },
  // the player's own xe đạp (B, owner 2026-12-06: 9.5 m/s pedalling, 12.7 with Shift): pace = the pedalling cap; free =
  // no off-road slowdown (the player rides on grass and sidewalks as they walk there)
  bicycle: { alat: 5, group: "bike", vmax: 12.7, pace: 9.5, rev: 1, accel: 4.5, brake: 6, wb: 1.16, steer: 0.6, grip: 9, r: 0.6, bike: true, free: true },
  bus: { alat: 3.5, group: "big", vmax: 27, rev: 3, accel: 1.4, brake: 5, wb: 6, steer: 0.6, grip: 4, r: 4.5 },
  xichlo: { alat: 4.5, group: "bike", vmax: 7.5, pace: 5.8, rev: 1.2, accel: 2.6, brake: 5, wb: 1.5, steer: 0.65, grip: 8, r: 1.0, free: true },
  bagac: { alat: 4.8, group: "bike", vmax: 16, pace: 13.5, rev: 2.5, accel: 2.8, brake: 6, wb: 1.62, steer: 0.6, grip: 7, r: 1.15 },
  xuong: { alat: 3.0, group: "boat", vmax: 11, pace: 8.5, rev: 2.5, accel: 2.2, brake: 3.5, wb: 2.4, steer: 0.55, grip: 3.2, r: 1.4, watercraft: true, free: true },
  boat_motor: { alat: 4.2, group: "boat", vmax: 18, pace: 14, rev: 3.5, accel: 3.2, brake: 4.5, wb: 3.0, steer: 0.52, grip: 3.8, r: 1.8, watercraft: true, free: true },
};
const OFFROAD = 0.45; // top speed share away from any road (pavements, grass): arcade
const BIKE_PACE = 0.85; // a motorbike's pace on the gas: this share of the limit (city 50 / 60 → 43 / 51 km/h; game tuning)
const ROAD_D = 9; // m from a centre line still "on the road"

/** A vehicle state. */
export function createVehicle(kind = "scooter", x = 0, y = 0, h = 0) {
  if (!KINDS[kind]) throw new Error(`unknown vehicle ${kind}`);
  return {
    kind, x, y, h, mh: h, v: 0, steer: 0, lean: 0, spin: 0, honk: 0, limit: null, onRoad: false, hint: null, bob: 0, roll: 0, wake: 0,
    suspPitch: 0, suspPitchV: 0, suspRoll: 0, suspRollV: 0, suspHeave: 0, suspHeaveV: 0, braking: false, turnSignal: 0, _prevV: 0, _prevH: h,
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
  const tRoll = (K.watercraft || K.bike || st.kind === "xichlo") ? 0 : clamp(latA * 0.0095, -0.16, 0.16);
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
  const K = KINDS[st.kind], ev = [];
  dt = Math.min(dt, 0.1);
  const prevV = st.v, prevH = st.h;
  const thr = clamp(input.throttle || 0, 0, 1), brk = clamp(input.brake || 0, 0, 1);
  // the road under the vehicle: limit and lane hint (watercraft stay on water and ignore road lanes)
  const nr = K.watercraft ? null : (env.graph?.near(st.x, st.y, ROAD_D) || null);
  st.onRoad = !!nr; st.limit = nr ? limitOf(nr.e, K.group) : null; st.hint = nr ? laneHint(nr, st) : null;
  const vmax = K.vmax * (K.watercraft || nr || !env.graph || K.free ? 1 : OFFROAD);
  // speed: near-full pull up to the cap, then it holds there (3D-4: was a taper to the top speed, sluggish to 40 km/h)
  const cap = cruiseCap(st, input.boost, vmax);
  if (thr > 0 && st.v >= -0.2) st.v += K.accel * thr * Math.max(0, 1 - (Math.max(0, st.v) / cap) ** 3) * dt;
  if (thr > 0 && st.v > cap) st.v = Math.max(cap, st.v - K.brake * 0.3 * dt); // onto a slower road: eases down to it
  if (brk > 0) {
    if (st.v > 0.3) st.v = Math.max(0, st.v - K.brake * brk * dt);
    else st.v = Math.max(-K.rev, st.v - K.accel * 0.6 * brk * dt); // stopped: reverse
  }
  if (thr > 0 && st.v < -0.2) st.v = Math.min(0, st.v + K.brake * thr * dt);
  if (!thr && !brk) st.v -= Math.sign(st.v) * Math.min(Math.abs(st.v), (0.4 + 0.004 * st.v * st.v) * dt * (K.watercraft ? 2.2 : 3)); // rolling / water drag
  if (st.v > vmax) st.v = Math.max(vmax, st.v - K.brake * 0.5 * dt); // off the road: slows to the cap
  if (input.handbrake) st.v -= Math.sign(st.v) * Math.min(Math.abs(st.v), 4 * dt);
  // steering: the lock shrinks with speed so v²·tan(steer)/wb stays within the kind's lateral grip; eased
  const lock = Math.min(K.steer, Math.atan((K.alat * K.wb) / Math.max(1, st.v * st.v)));
  const target = clamp(input.steer || 0, -1, 1) * lock;
  st.steer += (target - st.steer) * Math.min(1, 6 * dt);
  const steerV = K.watercraft && Math.abs(st.v) < 0.8 && (thr || brk) ? (brk && st.v <= 0 ? -0.8 : 0.8) : st.v;
  const yaw = (-steerV * Math.tan(st.steer)) / K.wb; // steer right (+) turns clockwise (h decreases)
  st.h = wrap(st.h + yaw * dt);
  // drift-lite: the motion heading follows the nose at `grip` (the handbrake loosens it)
  const grip = K.grip * (input.handbrake ? 0.25 : 1);
  const slip = wrap(st.h - st.mh);
  st.mh = wrap(st.mh + slip * Math.min(1, grip * dt));
  st.v *= 1 - Math.min(0.5, Math.abs(Math.sin(slip)) * 0.8 * dt); // sliding scrubs speed
  if (K.bike) st.lean += (clamp(Math.atan((st.v * -yaw) / 9.81), -0.6, 0.6) - st.lean) * Math.min(1, 5 * dt);
  if (K.watercraft) {
    st.wake = clamp(Math.abs(st.v) / K.vmax, 0, 1);
    st.roll += (clamp(-yaw * 0.35, -0.25, 0.25) - st.roll) * Math.min(1, 4 * dt);
    st.bob = Math.sin(st.spin * 1.4) * 0.035 + st.wake * 0.03;
  }
  st.spin = (st.spin + (st.v * dt) / 0.3) % (2 * Math.PI);
  // move, bumping off buildings, dry shore (for watercraft), and other vehicles
  const mdir = st.v >= 0 ? st.mh : st.h;
  const nx = st.x + Math.cos(mdir) * st.v * dt, ny = st.y + Math.sin(mdir) * st.v * dt;
  if (K.watercraft && env.water && !env.water(nx, ny)) {
    ev.push({ type: "bump", with: "shore", speed: Math.abs(st.v) });
    st.v = -0.2 * st.v;
  } else if (env.hit && env.hit(nx, ny, K.r * 0.6)) {
    ev.push({ type: "bump", with: "building", speed: Math.abs(st.v) });
    st.v = -0.25 * st.v;
  } else { st.x = nx; st.y = ny; }
  for (const o of env.others || []) {
    const dx = st.x - o.x, dy = st.y - o.y, d = Math.hypot(dx, dy), m = K.r * 0.6 + (o.r || 1);
    if (d >= m || d === 0) continue;
    st.x = o.x + (dx / d) * m; st.y = o.y + (dy / d) * m; // pushed out
    if (Math.abs(st.v) > 0.5) ev.push({ type: "bump", with: o.id, speed: Math.abs(st.v) });
    st.v *= 0.4;
  }
  st.honk = Math.max(0, st.honk - dt);
  if (input.honk && st.honk <= 0) { st.honk = 1.2; ev.push({ type: "honk" }); } // ≤ one honk per 1.2 s
  stepSuspension(st, dt, prevV, prevH, input);
  return ev;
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
 * With `space` (core/space.js createSpace + world/place.js occupancy as space.occ) each stands just off the drawn
 * carriageway (0.3 m behind the kerb, its whole body: `size(kind)` → [width, length], the catalog's true_m), and only
 * where its body takes no ground another thing holds (a trunk, a post, a shop's bikes, a stall, another parked one):
 * the ones placed take theirs ("parked"). Without it: 0.9 lane outside the outer lane (the 2D's and the tests' plan).
 */
export function planParked(g, seed = 1, { every = 45, cap = 400, near = null, radius = Infinity, ok = null, space = null, size = null } = {}) {
  let a = seed >>> 0;
  const r = () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
  const out = [], tmp = [0, 0, 0], occ = space?.occ, taken = [];
  for (const e of g.edges) {
    if (!e.urban || e.cls < 2 || e.len < 40) continue;
    for (const dir of [1, -1]) {
      for (let s = 15 + r() * every; s < e.len - 15 && out.length < cap; s += every * (0.6 + 0.8 * r())) {
        const u = r(), kind = u < 0.4 ? "scooter" : u < 0.75 ? "underbone" : u < 0.9 ? "sedan" : "suv";
        const off0 = laneOffset(e.lanes - 1);
        pointAt(e, s, dir, off0 + LANE_W * 0.9, tmp);
        if (near && Math.hypot(tmp[0] - near.x, tmp[1] - near.y) > radius) continue;
        let discs = null;
        if (space) { // the body's inner side 0.3 m behind the drawn kerb (the graph's lanes and the drawn width may differ)
          const [W, L] = size?.(kind) || [KINDS[kind].bike ? 0.7 : 1.9, KINDS[kind].bike ? 2 : 4.6];
          pointAt(e, s, dir, off0, tmp);
          const c0 = space.clear(tmp[0], tmp[1], 12);
          if (!(c0 > -12 && c0 < 12)) continue; // (no drawn carriageway there: the graph's road is not drawn)
          pointAt(e, s, dir, off0 - c0 + W / 2 + 0.3, tmp);
          if (space.clear(tmp[0], tmp[1]) < W / 2 + 0.2) continue; // (another carriageway close by)
          discs = bodyAt(tmp[0], tmp[1], tmp[2], W, L);
          if (discs.some(([x, y, rr]) => space.hit(x, y, rr) || space.wet(x, y)) || occ?.hits(discs, (k) => k !== "parked") || taken.some((d) => discs.some((q) => Math.hypot(d[0] - q[0], d[1] - q[1]) < d[2] + q[2]))) continue;
        } else {
          const nr = g.near(tmp[0], tmp[1], 10);
          if (nr && nr.d < laneOffset(nr.e.lanes - 1) + LANE_W * 0.6) continue; // in some road's lanes (another road close by)
        }
        if (ok && !ok(tmp[0], tmp[1])) continue; // (ok(x, y): the caller's ground check — not in a building)
        if (discs) taken.push(...discs);
        out.push({ id: `p${out.length}`, kind, x: tmp[0], y: tmp[1], h: tmp[2] });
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
let exits = 0;
/** Heading h (atan2, from east) → the walking code's yaw (logic.step: from north, clockwise). */
export const toYaw = (h) => Math.PI / 2 - h;
/** E in a vehicle (only when |v| < 1 m/s): it stays parked where it is; → the player's spot beside it (left side, else
 * right, else behind, the first not in a building) or null when still moving. */
export function exit(list, st, hit = null) {
  if (Math.abs(st.v) >= 1) return null;
  list.push({ id: `x${++exits}`, kind: st.kind, x: st.x, y: st.y, h: st.h, ...(st.health ? { health: st.health } : {}) });
  const w = KINDS[st.kind].r * 0.6 + 0.8;
  for (const [ox, oy] of [[0, w], [0, -w], [-w - 1, 0]]) { // in the vehicle frame: +y left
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
  dyn.steerBias = vh.steerBias || 0;

  const nr = K.watercraft ? null : (env.graph?.near(st.x, st.y, ROAD_D) || null);
  st.onRoad = !!nr;
  st.limit = nr ? limitOf(nr.e, K.group) : null;
  st.hint = nr ? laneHint(nr, st) : null;

  const dynEv = stepDriveDynamics(dyn, {
    ...input,
    offroad: !nr && !!env.graph && !K.free,
    speedScale: speedScaleOf(vh),
  }, clamp(dt, 0.001, 0.1), { now, water: env.water });
  ev.push(...dynEv);

  // Hard braking inertial flip on bikes/open vehicles
  if (S.openCabin && dyn.decel > 12.5 && Math.abs(st.v) > 10.5 && input.riderSeated !== false) {
    const imp = resolveVehicleImpact({
      selfKind: st.kind, selfHealth: vh, selfSpeed: st.v, selfHeading: st.h,
      otherMass: Infinity, hardBrakeDecel: dyn.decel, riderHelmet: !!input.helmet, riderSeated: true, now,
    });
    if (imp.bailOut) ev.push({ type: "impact", cause: "hard_brake", ...imp });
  }

  // World obstacle collision
  if (K.watercraft && env.water && !env.water(dyn.x, dyn.y)) {
    ev.push({ type: "bump", with: "shore", speed: Math.abs(dyn.v) });
    dyn.v = -0.2 * dyn.v; dyn.x = st.x; dyn.y = st.y;
  } else if (env.hit && env.hit(dyn.x, dyn.y, K.r * 0.6)) {
    const speed = Math.abs(dyn.v);
    ev.push({ type: "bump", with: "building", speed });
    if (speed >= 2.5) {
      const imp = resolveVehicleImpact({
        selfKind: st.kind, selfHealth: vh, selfSpeed: dyn.v, selfHeading: dyn.h,
        otherMass: Infinity, isWall: true, riderHelmet: !!input.helmet, riderSeated: input.riderSeated !== false, now,
      });
      ev.push({ type: "impact", with: "building", speed, ...imp });
      for (const he of imp.healthEvents) ev.push(he);
    }
    dyn.v = -0.25 * dyn.v; dyn.x = st.x; dyn.y = st.y;
  }

  // Other vehicle collisions (with mass-ratio knockback & structural damage)
  for (const o of env.others || []) {
    const dx = dyn.x - o.x, dy = dyn.y - o.y, d = Math.hypot(dx, dy), m = K.r * 0.6 + (o.r || 1);
    if (d >= m || d === 0) continue;
    const nx = (o.x - dyn.x) / d, ny = (o.y - dyn.y) / d;
    const selfVx = Math.cos(dyn.h) * dyn.v, selfVy = Math.sin(dyn.h) * dyn.v;
    const otherVx = o.h !== undefined ? Math.cos(o.h) * (o.v || 0) : 0;
    const otherVy = o.h !== undefined ? Math.sin(o.h) * (o.v || 0) : 0;
    const closing = Math.max(0, (selfVx - otherVx) * nx + (selfVy - otherVy) * ny);
    dyn.x = o.x + (dx / d) * m;
    dyn.y = o.y + (dy / d) * m;
    const speed = Math.abs(dyn.v);
    if (speed > 0.5) {
      ev.push({ type: "bump", with: o.id, speed });
      if (closing >= 2.5) {
        const oMass = o.mass ?? ((MAX_HP_BY_KIND[o.kind] || 140) * 10);
        const imp = resolveVehicleImpact({
          selfKind: st.kind, selfHealth: vh, selfSpeed: closing, selfHeading: dyn.h,
          otherMass: oMass, otherSpeed: 0, riderHelmet: !!input.helmet, riderSeated: input.riderSeated !== false, now,
        });
        ev.push({ type: "impact", with: o.id, speed: closing, other: o, ...imp });
        for (const he of imp.healthEvents) ev.push(he);
      }
    }
    dyn.v *= closing >= 2.5 ? Math.max(0.2, 1 - 0.6 * ((o.mass || 1200) / ((S.mass || 200) + (o.mass || 1200)))) : 0.92;
  }

  // Advance health timers (black-smoke stall, 4s burn countdown, explosion)
  for (const he of stepVehicleHealth(vh, dt, now)) {
    if (he.type === "stall") dyn.stalledUntil = now + (he.durationS || 0.6) * 1000;
    ev.push(he);
  }

  st.x = dyn.x; st.y = dyn.y; st.h = dyn.h; st.mh = dyn.mh; st.v = dyn.v;
  st.steer = dyn.steer; st.lean = dyn.lean; st.spin = dyn.spin;
  st.bob = dyn.bob; st.roll = dyn.roll; st.wake = dyn.wake;
  st.honk = Math.max(0, (st.honk || 0) - dt);
  if (input.honk && st.honk <= 0) { st.honk = 1.2; ev.push({ type: "honk" }); }
  stepSuspension(st, dt, prevV, prevH, input);
  return ev;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
