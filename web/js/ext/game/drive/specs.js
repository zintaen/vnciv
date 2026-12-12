// Pure vehicle physics specs & dynamics for 10 Vietnamese vehicles (phase: living-world-core).
// Zero DOM / three.js dependencies; designed to compose cleanly with drive/vehicle.js in the 3D wiring phase.
// Coordinate convention: local metres, +x east, +y north, heading h = atan2 (0 = east, CCW).

/**
 * Distinct physical & feel profiles for all 10 drivable Vietnamese vehicle classes.
 * - pedal (bicycle, xichlo): human stamina, cadence sync (pedalPhase), standing sprint on tap/boost, gravity & coasting on slopes.
 * - paddle (xuong): rhythmic oar strokes (rowPhase), water drag & wake.
 * - geared (underbone): 4-speed simulated gearbox & RPM curve for nimble city acceleration.
 * - cvt (scooter): smooth linear urban pull.
 * - heavy (bagac, bus): bagac tilts & lifts inner rear wheel in sharp turns; bus is 12t unstoppable juggernaut.
 * - car (sedan, suv): enclosed cabin (protects from low-speed bumps), highway top speed.
 * - motorboat (boat_motor): stern drift & water drag.
 */
export const VEHICLE_SPECS = {
  bicycle: {
    group: "bike", propulsion: "pedal", mass: 85, vmax: 12.7, pace: 9.5, rev: 1.0,
    accel: 1.65, brake: 6.2, drag: 0.35, wb: 1.16, steer: 0.62, alat: 5.0, grip: 9.0, r: 0.6,
    seats: 1, openCabin: true, bailSpeed: 7.5, tipFactor: 0.15, bike: true, free: true,
    staminaDrain: 3.5, staminaSprintDrain: 14.0,
  },
  xichlo: {
    group: "bike", propulsion: "pedal", mass: 180, vmax: 7.5, pace: 5.8, rev: 1.2,
    accel: 1.2, brake: 5.0, drag: 0.48, wb: 1.5, steer: 0.68, alat: 4.2, grip: 8.0, r: 1.0,
    seats: 2, openCabin: true, bailSpeed: 8.5, tipFactor: 0.65, bike: false, free: true,
    staminaDrain: 5.5, staminaSprintDrain: 18.0,
  },
  underbone: {
    group: "bike", propulsion: "geared", mass: 170, vmax: 24.0, pace: null, rev: 2.0,
    accel: 3.8, brake: 7.4, drag: 0.42, wb: 1.25, steer: 0.6, alat: 6.2, grip: 9.2, r: 0.9,
    seats: 2, openCabin: true, bailSpeed: 8.5, tipFactor: 0.25, bike: true, free: false,
    gears: [
      { maxV: 7, mult: 1.35 },
      { maxV: 13, mult: 1.08 },
      { maxV: 19, mult: 0.85 },
      { maxV: 25, mult: 0.65 },
    ],
  },
  scooter: {
    group: "bike", propulsion: "cvt", mass: 190, vmax: 22.0, pace: null, rev: 2.0,
    accel: 3.3, brake: 7.2, drag: 0.42, wb: 1.3, steer: 0.6, alat: 6.0, grip: 9.0, r: 0.9,
    seats: 2, openCabin: true, bailSpeed: 8.5, tipFactor: 0.22, bike: true, free: false,
  },
  bagac: {
    group: "bike", propulsion: "heavy", mass: 550, vmax: 16.0, pace: 13.5, rev: 2.5,
    accel: 2.1, brake: 5.8, drag: 0.55, wb: 1.62, steer: 0.62, alat: 4.5, grip: 6.8, r: 1.15,
    seats: 2, openCabin: true, bailSpeed: 10.5, tipFactor: 1.25, tipThreshold: 3.6, bike: false, free: false,
  },
  sedan: {
    group: "car", propulsion: "car", mass: 1450, vmax: 42.0, pace: null, rev: 5.0,
    accel: 3.6, brake: 8.5, drag: 0.36, wb: 2.7, steer: 0.55, alat: 7.2, grip: 6.2, r: 2.2,
    seats: 4, openCabin: false, bailSpeed: 22.0, tipFactor: 0.2, bike: false, free: false,
  },
  suv: {
    group: "car", propulsion: "car", mass: 2200, vmax: 40.0, pace: null, rev: 5.0,
    accel: 3.2, brake: 8.2, drag: 0.4, wb: 2.8, steer: 0.52, alat: 6.6, grip: 5.6, r: 2.3,
    seats: 5, openCabin: false, bailSpeed: 24.0, tipFactor: 0.28, bike: false, free: true,
  },
  bus: {
    group: "big", propulsion: "heavy", mass: 12000, vmax: 27.0, pace: null, rev: 3.0,
    accel: 1.35, brake: 4.8, drag: 0.46, wb: 6.0, steer: 0.58, alat: 3.4, grip: 4.2, r: 4.5,
    seats: 20, openCabin: false, bailSpeed: 28.0, tipFactor: 0.3, bike: false, free: false,
  },
  xuong: {
    group: "boat", propulsion: "paddle", mass: 140, vmax: 11.0, pace: 8.5, rev: 2.5,
    accel: 2.1, brake: 3.2, drag: 0.65, wb: 2.4, steer: 0.58, alat: 3.0, grip: 3.2, r: 1.4,
    seats: 3, openCabin: true, bailSpeed: 12.0, tipFactor: 0.45, watercraft: true, bike: false, free: true,
    staminaDrain: 4.8, staminaSprintDrain: 15.0,
  },
  boat_motor: {
    group: "boat", propulsion: "motorboat", mass: 420, vmax: 18.0, pace: 14.0, rev: 3.5,
    accel: 3.2, brake: 4.4, drag: 0.52, wb: 3.0, steer: 0.52, alat: 4.2, grip: 3.8, r: 1.8,
    seats: 4, openCabin: true, bailSpeed: 14.0, tipFactor: 0.35, watercraft: true, bike: false, free: true,
  },
};

export const VEHICLE_KINDS = Object.freeze(Object.keys(VEHICLE_SPECS));

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Return normalized spec for a vehicle kind (throws on unknown kind). */
export function specOf(kind) {
  const s = VEHICLE_SPECS[kind];
  if (!s) throw new Error(`unknown vehicle ${kind}`);
  return s;
}

/** True when vehicle relies on player muscle power (bicycle, xichlo, xuong). */
export function isHumanPowered(kind) {
  const p = specOf(kind).propulsion;
  return p === "pedal" || p === "paddle";
}

/** Create mutable dynamics state for one vehicle instance. */
export function createDriveState(kind = "scooter", { x = 0, y = 0, h = 0, stamina = 100 } = {}) {
  specOf(kind);
  return {
    kind, x, y, h, mh: h, v: 0, prevV: 0, decel: 0,
    steer: 0, lean: 0, pitch: 0, tipRoll: 0, spin: 0,
    gear: 1, rpm: 0.15,
    pedalPhase: 0, rowPhase: 0, cadence: 0, standPedal: false, coasting: false, exhausted: false,
    stamina: clamp(stamina, 0, 100), pedalBurst: 0,
    bob: 0, roll: 0, wake: 0, steerBias: 0, speedScale: 1, stalledUntil: 0,
  };
}

/** Effective gear index (1..4) and torque multiplier for geared bikes (underbone). */
function gearCurve(spec, v) {
  const av = Math.abs(v);
  for (let i = 0; i < spec.gears.length; i++) {
    if (av <= spec.gears[i].maxV || i === spec.gears.length - 1) {
      const prevMax = i === 0 ? 0 : spec.gears[i - 1].maxV;
      const span = Math.max(0.5, spec.gears[i].maxV - prevMax);
      const rpm = clamp(0.2 + 0.8 * ((av - prevMax) / span), 0.15, 1.0);
      return { gear: i + 1, mult: spec.gears[i].mult, rpm };
    }
  }
  return { gear: 1, mult: 1, rpm: 0.2 };
}

/**
 * Advance vehicle dynamics by dt (seconds).
 * input: { throttle, brake, steer, handbrake, boost, pedalTap, slope, offroad, speedScale }
 * env: { hit(x,y,r), water(x,y), now }
 * Returns events: [{ type: "wheel_lift"|"bump"|"stall"|"gear_shift", ... }]
 */
export function stepDriveDynamics(st, input = {}, dt = 0.016, env = {}) {
  const K = specOf(st.kind);
  const ev = [];
  dt = clamp(dt, 0.001, 0.1);
  const now = env.now ?? 0;

  const thr = clamp(input.throttle || 0, 0, 1);
  const brk = clamp(input.brake || 0, 0, 1);
  const boost = !!input.boost;
  const slope = clamp(input.slope || 0, -0.45, 0.45);
  const scale = clamp(input.speedScale ?? st.speedScale ?? 1, 0, 1);
  const stalled = now < (st.stalledUntil || 0);

  st.prevV = st.v;
  if (input.pedalTap) st.pedalBurst = Math.min(0.65, st.pedalBurst + 0.35);
  st.pedalBurst = Math.max(0, st.pedalBurst - dt);

  const terrainMult = K.watercraft || K.free || !input.offroad ? 1 : 0.45;
  const baseCap = K.pace && !boost ? Math.min(K.vmax, K.pace) : K.vmax;
  let cap = baseCap * terrainMult * scale;

  // Human-powered fatigue and recovery (bicycle, xichlo, xuong)
  if (isHumanPowered(st.kind)) {
    const sprinting = (boost || st.pedalBurst > 0.05) && (thr > 0 || st.pedalBurst > 0.05);
    st.standPedal = sprinting && !st.exhausted && K.propulsion === "pedal";
    if (st.stamina <= 0) st.exhausted = true;
    else if (st.exhausted && st.stamina >= 28) st.exhausted = false;

    if (st.exhausted) {
      cap *= 0.55;
      st.standPedal = false;
    }

    if (sprinting && !st.exhausted) {
      st.stamina = clamp(st.stamina - K.staminaSprintDrain * dt, 0, 100);
    } else if (thr > 0 && st.v >= -0.1) {
      st.stamina = clamp(st.stamina - K.staminaDrain * thr * dt, 0, 100);
    } else {
      st.stamina = clamp(st.stamina + 11.0 * dt, 0, 100);
    }
  } else {
    st.standPedal = false;
    st.exhausted = false;
  }

  // Acceleration curve per propulsion type
  if (stalled) {
    ev.push({ type: "stall" });
  } else if ((thr > 0 || st.pedalBurst > 0) && st.v >= -0.2 && cap > 0) {
    const driveInput = Math.max(thr, st.pedalBurst > 0.05 ? 1 : 0);
    let accelGain = K.accel;
    if (K.propulsion === "geared" && K.gears) {
      const prevGear = st.gear;
      const g = gearCurve(K, st.v);
      st.gear = g.gear;
      st.rpm = g.rpm;
      accelGain *= g.mult;
      if (st.gear !== prevGear) ev.push({ type: "gear_shift", gear: st.gear });
    } else {
      st.rpm = clamp(0.15 + 0.85 * (Math.abs(st.v) / Math.max(1, K.vmax)), 0.15, 1.0);
    }

    if (K.propulsion === "pedal") {
      const sprintBoost = st.standPedal ? 1.55 : st.exhausted ? 0.6 : 1.0;
      const slopeResist = Math.max(0.35, 1 - Math.sin(slope) * 1.4);
      accelGain *= sprintBoost * slopeResist;
    } else if (K.propulsion === "paddle") {
      const pulse = 0.65 + 0.7 * Math.max(0, Math.sin(st.rowPhase));
      accelGain *= (st.exhausted ? 0.58 : boost ? 1.32 : 1.0) * pulse;
    }

    const headroom = Math.max(0, 1 - (Math.max(0, st.v) / Math.max(0.5, cap)) ** 3);
    st.v += accelGain * driveInput * headroom * dt;
  } else if (K.propulsion === "geared" && K.gears) {
    const g = gearCurve(K, st.v);
    st.gear = g.gear;
    st.rpm = Math.max(0.12, g.rpm * 0.7);
  } else {
    st.rpm = clamp(0.12 + 0.7 * (Math.abs(st.v) / Math.max(1, K.vmax)), 0.12, 1.0);
  }

  // Gravity on slope (downhill coasting accelerates bikes even with throttle 0!)
  if (Math.abs(slope) > 0.005 && !K.watercraft) {
    st.v -= 9.81 * Math.sin(slope) * 0.65 * dt;
  }

  // Braking & reversing
  if (brk > 0) {
    if (st.v > 0.3) st.v = Math.max(0, st.v - K.brake * brk * dt);
    else st.v = Math.max(-K.rev, st.v - K.accel * 0.65 * brk * dt);
  }
  if (thr > 0 && st.v < -0.2) st.v = Math.min(0, st.v + K.brake * thr * dt);

  // Rolling / water drag & excess cap settle
  if (!thr && !brk && st.pedalBurst <= 0.05) {
    const dragFactor = K.watercraft ? 2.2 : 2.6;
    st.v -= Math.sign(st.v) * Math.min(Math.abs(st.v), (K.drag + 0.004 * st.v * st.v) * dt * dragFactor);
  }
  if (st.v > cap && slope >= -0.02) {
    st.v = Math.max(cap, st.v - K.brake * 0.45 * dt);
  }
  if (input.handbrake) {
    st.v -= Math.sign(st.v) * Math.min(Math.abs(st.v), Math.max(4.5, K.brake * 0.85) * dt);
  }

  // Steering & drift-lite
  const lock = Math.min(K.steer, Math.atan((K.alat * K.wb) / Math.max(1, st.v * st.v)));
  const steerCmd = clamp((input.steer || 0) + (st.steerBias || 0), -1, 1);
  const targetSteer = steerCmd * lock;
  st.steer += (targetSteer - st.steer) * Math.min(1, 6 * dt);

  const steerV = K.watercraft && Math.abs(st.v) < 0.8 && (thr || brk) ? (brk && st.v <= 0 ? -0.8 : 0.8) : st.v;
  const yaw = (-steerV * Math.tan(st.steer)) / K.wb;
  st.h = wrap(st.h + yaw * dt);

  const grip = K.grip * (input.handbrake ? 0.25 : 1);
  const slip = wrap(st.h - st.mh);
  st.mh = wrap(st.mh + slip * Math.min(1, grip * dt));
  st.v *= 1 - Math.min(0.5, Math.abs(Math.sin(slip)) * 0.8 * dt);

  // Lean, pitch & three-wheeler (bagac/xichlo) inside wheel lift
  if (K.bike) {
    st.lean += (clamp(Math.atan((st.v * -yaw) / 9.81), -0.6, 0.6) - st.lean) * Math.min(1, 5 * dt);
  }
  const latAccel = Math.abs(st.v * yaw);
  const targetTip = clamp((latAccel / Math.max(1, K.alat)) * (K.tipFactor || 0.2) * Math.sign(-yaw), -0.65, 0.65);
  st.tipRoll += (targetTip - st.tipRoll) * Math.min(1, 6 * dt);
  if (K.tipThreshold && latAccel > K.tipThreshold) {
    ev.push({ type: "wheel_lift", roll: st.tipRoll, latAccel });
  }

  // Deceleration & nose dive pitch
  st.decel = (st.prevV - st.v) / dt;
  const targetPitch = clamp(-st.decel * 0.015, -0.18, 0.14);
  st.pitch += (targetPitch - st.pitch) * Math.min(1, 8 * dt);

  // Pedal / paddle phases
  if (K.propulsion === "pedal") {
    const activelyPedaling = (thr > 0 || st.pedalBurst > 0.05) && st.v >= -0.1 && brk <= 0.1;
    st.coasting = !activelyPedaling && Math.abs(st.v) > 0.4;
    if (activelyPedaling) {
      st.cadence = clamp(0.9 + Math.abs(st.v) * (st.standPedal ? 0.22 : 0.16), 0.8, 3.2);
      st.pedalPhase = (st.pedalPhase + st.cadence * Math.PI * 2 * dt) % (Math.PI * 2);
    } else {
      st.cadence = 0;
    }
  } else if (K.propulsion === "paddle") {
    const rowing = thr > 0 || brk > 0 || st.pedalBurst > 0.05;
    st.cadence = rowing ? clamp(0.75 + Math.abs(st.v) * 0.12, 0.7, 1.8) : 0;
    if (rowing) st.rowPhase = (st.rowPhase + st.cadence * Math.PI * 2 * dt) % (Math.PI * 2);
  }

  if (K.watercraft) {
    st.wake = clamp(Math.abs(st.v) / K.vmax, 0, 1);
    st.roll += (clamp(-yaw * 0.35, -0.25, 0.25) - st.roll) * Math.min(1, 4 * dt);
    st.bob = Math.sin(st.spin * 1.4) * 0.035 + st.wake * 0.03;
  }

  st.spin = (st.spin + (st.v * dt) / 0.3) % (Math.PI * 2);

  // Integrate position with optional obstacle/shore collision checks
  const mdir = st.v >= 0 ? st.mh : st.h;
  const nx = st.x + Math.cos(mdir) * st.v * dt;
  const ny = st.y + Math.sin(mdir) * st.v * dt;

  if (K.watercraft && env.water && !env.water(nx, ny)) {
    ev.push({ type: "bump", with: "shore", speed: Math.abs(st.v) });
    st.v = -0.2 * st.v;
  } else if (env.hit && env.hit(nx, ny, K.r * 0.6)) {
    ev.push({ type: "bump", with: "building", speed: Math.abs(st.v) });
    st.v = -0.25 * st.v;
  } else {
    st.x = nx;
    st.y = ny;
  }

  return ev;
}
