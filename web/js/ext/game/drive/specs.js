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
    group: "bike", propulsion: "pedal", mass: 85, curbKg: 15, vmax: 12.7, pace: 9.5, rev: 1.0,
    accel: 3.2, brake: 6.2, drag: 0.35, wb: 1.16, steer: 0.62, alat: 5.0, grip: 9.0, r: 0.6,
    seats: 1, openCabin: true, bailSpeed: 7.5, bike: true, free: true,
    staminaDrain: 0.5, staminaSprintDrain: 15.6,
  },
  xichlo: {
    group: "bike", propulsion: "pedal", mass: 165, curbKg: 92, vmax: 7.2, pace: 5.5, rev: 1.2,
    accel: 1.2, brake: 5.0, drag: 0.48, wb: 1.5, steer: 0.68, alat: 4.2, grip: 8.0, r: 1.0,
    seats: 2, openCabin: true, bailSpeed: 8.5, tipFactor: 0.08, bike: false, free: true,
    staminaDrain: 5.5, staminaSprintDrain: 18.0,
  },
  underbone: {
    group: "bike", propulsion: "geared", mass: 100, curbKg: 100, vmax: 30.6, pace: null, rev: 2.0,
    accel: 4.1, brake: 7.6, drag: 0.40, wb: 1.25, steer: 0.6, alat: 6.2, grip: 9.2, r: 0.9,
    seats: 2, openCabin: true, bailSpeed: 8.5, bike: true, free: false,
    gears: [
      { maxV: 7.5, mult: 1.40 },
      { maxV: 14.5, mult: 1.10 },
      { maxV: 22.0, mult: 0.88 },
      { maxV: 30.6, mult: 0.72 },
    ],
  },
  scooter: {
    group: "bike", propulsion: "cvt", mass: 115, curbKg: 115, vmax: 29.2, pace: null, rev: 2.0,
    accel: 3.7, brake: 7.4, drag: 0.40, wb: 1.3, steer: 0.6, alat: 6.0, grip: 9.0, r: 0.9,
    seats: 2, openCabin: true, bailSpeed: 8.5, bike: true, free: false,
  },
  bagac: {
    group: "bike", propulsion: "heavy", mass: 420, curbKg: 380, vmax: 16.7, pace: 13.5, rev: 2.5,
    accel: 2.2, brake: 5.8, drag: 0.55, wb: 1.62, steer: 0.62, alat: 4.5, grip: 6.8, r: 1.15,
    seats: 2, openCabin: true, bailSpeed: 10.5, tipFactor: 0.24, tipThreshold: 3.6, bike: false, free: false,
  },
  sedan: {
    group: "car", propulsion: "car", mass: 1320, curbKg: 1320, vmax: 48.6, pace: null, rev: 5.2,
    accel: 3.8, brake: 8.8, drag: 0.34, wb: 2.7, steer: 0.55, alat: 7.3, grip: 6.4, r: 2.2,
    seats: 4, openCabin: false, bailSpeed: 22.0, bike: false, free: false,
  },
  suv: {
    group: "car", propulsion: "car", mass: 2100, curbKg: 2100, vmax: 51.4, pace: null, rev: 5.2,
    accel: 3.5, brake: 8.4, drag: 0.38, wb: 2.8, steer: 0.52, alat: 6.7, grip: 5.8, r: 2.3,
    seats: 5, openCabin: false, bailSpeed: 24.0, bike: false, free: true,
  },
  ambulance: { // a Ford Transit high roof fitted out (stretcher, oxygen, crew of two): ~2.9 t, 5.98 m, high up: it corners slower
    group: "car", propulsion: "car", mass: 2900, curbKg: 2900, vmax: 43.0, pace: null, rev: 4.5,
    accel: 2.6, brake: 7.8, drag: 0.42, wb: 3.75, steer: 0.6, alat: 5.6, grip: 5.2, r: 2.9,
    seats: 4, openCabin: false, bailSpeed: 24.0, bike: false, free: false,
  },
  bus: {
    group: "big", propulsion: "heavy", mass: 12000, curbKg: 8900, vmax: 25.0, pace: null, rev: 3.0,
    accel: 1.45, brake: 5.0, drag: 0.45, wb: 6.0, steer: 0.58, alat: 3.4, grip: 4.2, r: 4.5,
    seats: 20, openCabin: false, bailSpeed: 28.0, bike: false, free: false,
  },
  xuong: {
    group: "boat", propulsion: "paddle", mass: 140, curbKg: 75, vmax: 10.5, pace: 8.2, rev: 2.5,
    accel: 2.1, brake: 3.2, drag: 0.65, wb: 2.4, steer: 0.58, alat: 3.0, grip: 3.2, r: 1.4,
    seats: 3, openCabin: true, bailSpeed: 12.0, watercraft: true, bike: false, free: true,
    staminaDrain: 4.8, staminaSprintDrain: 15.0,
  },
  boat_motor: {
    group: "boat", propulsion: "motorboat", mass: 420, curbKg: 350, vmax: 19.4, pace: 14.5, rev: 3.5,
    accel: 3.4, brake: 4.5, drag: 0.50, wb: 3.0, steer: 0.52, alat: 4.2, grip: 3.8, r: 1.8,
    seats: 4, openCabin: true, bailSpeed: 14.0, watercraft: true, bike: false, free: true,
  },
};

export const VEHICLE_KINDS = Object.freeze(Object.keys(VEHICLE_SPECS));

/** Authentic Vietnamese real-world vehicle trims & performance catalog by chassis class. */
export const VN_VEHICLE_MODELS = Object.freeze({
  underbone: Object.freeze([
    { id: "wave_alpha_110", brand: "Honda", model: "Wave Alpha 110", displayName: "Honda Wave Alpha 110", curbKg: 97, vmaxKmh: 98, vmax: 27.2, accel: 3.9, weight: 62 },
    { id: "yamaha_sirius", brand: "Yamaha", model: "Sirius", displayName: "Yamaha Sirius", curbKg: 100, vmaxKmh: 110, vmax: 30.6, accel: 4.3, weight: 38 },
  ]),
  scooter: Object.freeze([
    { id: "honda_vision", brand: "Honda", model: "Vision", displayName: "Honda Vision", curbKg: 97, vmaxKmh: 95, vmax: 26.4, accel: 3.5, weight: 58 },
    { id: "honda_sh160i", brand: "Honda", model: "SH 160i", displayName: "Honda SH 160i", curbKg: 133, vmaxKmh: 120, vmax: 33.3, accel: 4.4, weight: 28 },
    { id: "vinfast_klara", brand: "VinFast", model: "Klara S", displayName: "VinFast Klara S", curbKg: 112, vmaxKmh: 78, vmax: 21.7, accel: 3.6, ev: true, weight: 14 },
  ]),
  sedan: Object.freeze([
    { id: "toyota_vios", brand: "Toyota", model: "Vios", displayName: "Toyota Vios", curbKg: 1110, vmaxKmh: 175, vmax: 48.6, accel: 3.6, weight: 50 },
    { id: "vinfast_vfe34", brand: "VinFast", model: "VF e34", displayName: "VinFast VF e34", curbKg: 1490, vmaxKmh: 150, vmax: 41.7, accel: 4.3, ev: true, weight: 30 },
    { id: "vinfast_vf5", brand: "VinFast", model: "VF 5", displayName: "VinFast VF 5", curbKg: 1360, vmaxKmh: 140, vmax: 38.9, accel: 4.0, ev: true, weight: 20 },
  ]),
  suv: Object.freeze([
    { id: "toyota_fortuner", brand: "Toyota", model: "Fortuner", displayName: "Toyota Fortuner", curbKg: 2100, vmaxKmh: 185, vmax: 51.4, accel: 3.4, weight: 65 },
    { id: "vinfast_vf8", brand: "VinFast", model: "VF 8", displayName: "VinFast VF 8", curbKg: 2280, vmaxKmh: 200, vmax: 55.6, accel: 4.8, ev: true, weight: 35 },
  ]),
  ambulance: Object.freeze([
    { id: "ford_transit_ambulance", brand: "Ford", model: "Transit 115", displayName: "Ford Transit 115", curbKg: 2900, vmaxKmh: 155, vmax: 43.0, accel: 2.6, weight: 100 },
  ]),
  bus: Object.freeze([
    { id: "thaco_city_bus", brand: "Thaco", model: "City Bus", displayName: "Thaco City Bus", curbKg: 8900, vmaxKmh: 90, vmax: 25.0, accel: 1.45, weight: 60 },
    { id: "samco_city_bus", brand: "Samco", model: "City Bus", displayName: "Samco City Bus", curbKg: 8700, vmaxKmh: 90, vmax: 25.0, accel: 1.45, weight: 40 },
  ]),
  bagac: Object.freeze([
    { id: "xe_ba_gac", brand: "VN", model: "Xe ba gác", displayName: "Xe ba gác", curbKg: 380, vmaxKmh: 60, vmax: 16.7, accel: 2.2, weight: 100 },
  ]),
  xichlo: Object.freeze([
    { id: "xich_lo", brand: "VN", model: "Xích lô", displayName: "Xích lô", curbKg: 92, vmaxKmh: 26, vmax: 7.2, accel: 1.2, weight: 100 },
  ]),
  bicycle: Object.freeze([
    { id: "thong_nhat", brand: "Thống Nhất", model: "Xe đạp Thống Nhất", displayName: "Xe đạp Thống Nhất", curbKg: 15, vmaxKmh: 45, vmax: 12.7, accel: 3.2, weight: 100 },
  ]),
  xuong: Object.freeze([
    { id: "xuong_ba_la", brand: "VN", model: "Xuồng ba lá", displayName: "Xuồng ba lá", curbKg: 75, vmaxKmh: 38, vmax: 10.5, accel: 2.1, weight: 100 },
  ]),
  boat_motor: Object.freeze([
    { id: "cano_may", brand: "VN", model: "Ca nô máy", displayName: "Ca nô máy", curbKg: 350, vmaxKmh: 70, vmax: 19.4, accel: 3.4, weight: 100 },
  ]),
});

/** Authentic Vietnamese fleet / service / emergency liveries. */
export const VN_COMPANY_LIVERIES = Object.freeze({
  ev_cyan: Object.freeze({ key: "ev_cyan", label: "Xanh SM", paint: "#00a89c", stripe: "#f4f1e8", stripe2: "#0a4c4b", roofSign: "#72f2e4", scheme: "yellow", preferredModelId: "vinfast_vfe34" }),
  classic_taxi: Object.freeze({ key: "classic_taxi", label: "Vinasun", paint: "#f4f1e8", stripe: "#1d7f46", stripe2: "#b92b27", roofSign: "#ffd85a", scheme: "yellow", preferredModelId: "toyota_vios" }),
  emerald_taxi: Object.freeze({ key: "emerald_taxi", label: "Mai Linh", paint: "#1d7f46", stripe: "#f4f1e8", stripe2: "#ffd85a", roofSign: "#ffd85a", scheme: "yellow", preferredModelId: "toyota_vios" }),
  city_bus_teal: Object.freeze({ key: "city_bus_teal", label: "Xe buýt", paint: "#2f7f8f", stripe: "#f4f1e8", stripe2: "#ffd85a", scheme: "yellow", preferredModelId: "thaco_city_bus" }),
  city_bus_red: Object.freeze({ key: "city_bus_red", label: "Xe buýt", paint: "#b92b27", stripe: "#f5f4ef", stripe2: "#ffd85a", scheme: "yellow", preferredModelId: "thaco_city_bus" }),
  city_bus_blue: Object.freeze({ key: "city_bus_blue", label: "Xe buýt", paint: "#1b4f8a", stripe: "#f5f4ef", stripe2: "#7ec4e8", scheme: "yellow", preferredModelId: "samco_city_bus" }),
  police: Object.freeze({ key: "police", label: "CSGT / 113", paint: "#f2f3ee", stripe: "#1e50a2", stripe2: "#d62e2e", scheme: "blue" }),
  police_moto: Object.freeze({ key: "police_moto", label: "CSGT", paint: "#f2f3ee", stripe: "#1e50a2", stripe2: "#d62e2e", scheme: "blue" }),
  ambulance: Object.freeze({ key: "ambulance", label: "Cấp cứu 115", paint: "#f4f1e8", stripe: "#d62e2e", stripe2: "#1e50a2", scheme: "blue" }),
  courier_green: Object.freeze({ key: "courier_green", label: "Giao hàng", paint: "#2c7858", stripe: "#f4f1e8", stripe2: "#1e5e3a", scheme: "yellow" }),
  courier_orange: Object.freeze({ key: "courier_orange", label: "Giao hàng", paint: "#d4691c", stripe: "#f4f1e8", stripe2: "#8f3d0b", scheme: "yellow" }),
});

function hashKey(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function pickWeightedModel(list, roll) {
  let total = 0;
  for (const m of list) total += m.weight || 1;
  let r = roll % Math.max(1, total);
  for (const m of list) {
    r -= m.weight || 1;
    if (r < 0) return m;
  }
  return list[0];
}

/** Deterministically resolve real VN brand/model trim, performance spec, and optional fleet livery label. */
export function resolveVehicleModel({
  kind = "scooter",
  variant = "",
  paint = "",
  livery = null,
  seed = 0,
  id = "",
} = {}) {
  const k = VEHICLE_SPECS[kind] ? kind : "scooter";
  const v = String(variant || "").toLowerCase();
  const p = String(paint || "").toLowerCase();
  const list = VN_VEHICLE_MODELS[k] || VN_VEHICLE_MODELS.scooter;
  const livKey = typeof livery === "string" ? livery : livery?.key || "";

  let resolvedLivery = null;
  if (livKey && VN_COMPANY_LIVERIES[livKey]) resolvedLivery = VN_COMPANY_LIVERIES[livKey];
  else if (v === "police" || v === "police_moto" || v === "ambulance") resolvedLivery = VN_COMPANY_LIVERIES[v];
  else if (v === "delivery" || v === "ridehail") resolvedLivery = p === "#d4691c" ? VN_COMPANY_LIVERIES.courier_orange : VN_COMPANY_LIVERIES.courier_green;
  else if (v === "taxi") {
    if (p === "#00a89c") resolvedLivery = VN_COMPANY_LIVERIES.ev_cyan;
    else if (p === "#1d7f46") resolvedLivery = VN_COMPANY_LIVERIES.emerald_taxi;
    else if (p === "#f4f1e8") resolvedLivery = VN_COMPANY_LIVERIES.classic_taxi;
    else {
      const taxies = [VN_COMPANY_LIVERIES.ev_cyan, VN_COMPANY_LIVERIES.classic_taxi, VN_COMPANY_LIVERIES.emerald_taxi];
      resolvedLivery = taxies[hashKey(`${k}|${v}|${seed}|${id}`) % taxies.length];
    }
  } else if (k === "bus") {
    if (p === "#b92b27") resolvedLivery = VN_COMPANY_LIVERIES.city_bus_red;
    else if (p === "#1b4f8a") resolvedLivery = VN_COMPANY_LIVERIES.city_bus_blue;
    else resolvedLivery = VN_COMPANY_LIVERIES.city_bus_teal;
  }

  let entry = null;
  if (v === "escooter" && k === "scooter") {
    entry = list.find((m) => m.id === "vinfast_klara") || list[0];
  } else if (v === "hatch" && k === "sedan") {
    entry = list.find((m) => m.id === "vinfast_vf5") || list[0];
  } else if (resolvedLivery?.preferredModelId) {
    entry = list.find((m) => m.id === resolvedLivery.preferredModelId) || null;
  }
  if (!entry) {
    entry = pickWeightedModel(list, hashKey(`${k}|${v}|${p}|${seed}|${id}`));
  }

  const base = VEHICLE_SPECS[k];
  const liveryLabel = resolvedLivery?.label || "";
  const upperModel = entry.displayName.toUpperCase();
  const hudLabel = liveryLabel ? `${upperModel} · ${liveryLabel.toUpperCase()}` : upperModel;

  return {
    kind: k,
    modelId: entry.id,
    brand: entry.brand,
    model: entry.model,
    displayName: entry.displayName,
    curbKg: entry.curbKg ?? base.curbKg ?? base.mass,
    vmaxKmh: entry.vmaxKmh ?? Math.round(base.vmax * 3.6),
    vmax: entry.vmax ?? base.vmax,
    accel: entry.accel ?? base.accel,
    ev: !!entry.ev,
    livery: resolvedLivery ? resolvedLivery.key : null,
    liverySpec: resolvedLivery,
    liveryLabel,
    hudLabel,
  };
}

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
export function createDriveState(kind = "scooter", { x = 0, y = 0, h = 0, stamina = 100, modelSpec = null } = {}) {
  specOf(kind);
  return {
    kind, x, y, h, mh: h, v: 0, vx: 0, vy: 0, latV: 0, yawRate: 0, prevV: 0, decel: 0,
    steer: 0, lean: 0, pitch: 0, tipRoll: 0, spin: 0,
    gear: 1, rpm: 0.15,
    pedalPhase: 0, rowPhase: 0, cadence: 0, standPedal: false, coasting: false, exhausted: false,
    stamina: clamp(stamina, 0, 100), pedalBurst: 0,
    bob: 0, roll: 0, wake: 0, speedScale: 1, stalledUntil: 0,
    modelSpec: modelSpec || null,
    _syncV: 0, _syncMh: h,
  };
}

/** Sync 2D world velocity `(vx, vy)` if caller directly mutated scalar `v` or `mh`. */
export function syncDriveVelocity(st) {
  if (st._syncV !== st.v || st._syncMh !== st.mh || !Number.isFinite(st.vx) || !Number.isFinite(st.vy)) {
    const dir = st.mh ?? st.h ?? 0;
    const v = st.v || 0;
    st.vx = Math.cos(dir) * v;
    st.vy = Math.sin(dir) * v;
    st._syncV = st.v;
    st._syncMh = st.mh;
  }
}

/**
 * Resolve 2D motion against a boolean obstacle/shore probe with normal estimation, tangent sliding,
 * restitution bounce, scrub, and yaw kick.
 */
export function resolveWallImpact(st, hitFn, r, dt, { restitution = 0.25, scrub = 0.20, isWater = false } = {}) {
  syncDriveVelocity(st);
  const vx0 = st.vx, vy0 = st.vy;
  const blocked = isWater ? (x, y) => !hitFn(x, y) : (x, y) => !!hitFn(x, y, r);
  // (fast: in steps no longer than its own radius, so nothing thin is jumped over; what is met ends the way there)
  const sub = Math.min(24, Math.ceil((Math.hypot(vx0, vy0) * dt) / Math.max(0.2, r)));
  if (sub > 1) { dt /= sub; for (let i = 1; i < sub && !blocked(st.x + vx0 * dt, st.y + vy0 * dt); i++) { st.x += vx0 * dt; st.y += vy0 * dt; } }
  const nxPos = st.x + vx0 * dt;
  const nyPos = st.y + vy0 * dt;
  if (!blocked(nxPos, nyPos)) {
    st.x = nxPos;
    st.y = nyPos;
    return null;
  }
  const hitX = blocked(nxPos, st.y);
  const hitY = blocked(st.x, nyPos);
  let wnx = 0, wny = 0;
  if (hitX && !hitY) {
    wnx = -Math.sign(vx0 || Math.cos(st.h) || 1);
    st.y = nyPos;
  } else if (!hitX && hitY) {
    wny = -Math.sign(vy0 || Math.sin(st.h) || 1);
    st.x = nxPos;
  } else {
    const eps = Math.max(0.2, r * 0.35);
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const cx = Math.cos(a), cy = Math.sin(a);
      if (!blocked(nxPos + cx * eps, nyPos + cy * eps)) {
        wnx += cx;
        wny += cy;
      }
    }
    const nl = Math.hypot(wnx, wny);
    if (nl > 1e-4) {
      wnx /= nl; wny /= nl;
    } else {
      const sp = Math.hypot(vx0, vy0) || 1;
      wnx = -vx0 / sp; wny = -vy0 / sp;
    }
  }
  const tx = -wny, ty = wnx;
  const vn = vx0 * wnx + vy0 * wny;
  const vt = vx0 * tx + vy0 * ty;
  const vnOut = vn < 0 ? -restitution * vn : vn;
  const vtOut = vt * (1 - clamp(scrub * (0.4 + Math.min(1, Math.abs(vn) / 6)), 0, 0.72));
  st.vx = vnOut * wnx + vtOut * tx;
  st.vy = vnOut * wny + vtOut * ty;
  const ch = Math.cos(st.h), sh = Math.sin(st.h);
  st.v = st.vx * ch + st.vy * sh;
  const spd = Math.hypot(st.vx, st.vy);
  st.mh = spd > 0.15 ? Math.atan2(st.vy, st.vx) : st.h;
  if (Math.abs(vt) > 0.5 && vn < -0.5) {
    const tangYaw = Math.atan2(ty * Math.sign(vt), tx * Math.sign(vt));
    const dh = wrap(tangYaw - st.h);
    const kick = clamp(dh * 0.18 * Math.min(1, Math.abs(vn) / 8), -0.4, 0.4);
    st.h = wrap(st.h + kick * 0.35);
    st.yawRate = (st.yawRate || 0) + kick * 2.2;
  }
  st._syncV = st.v;
  st._syncMh = st.mh;
  return {
    speed: Math.max(Math.abs(vn), Math.hypot(vx0, vy0)),
    normalSpeed: Math.abs(vn),
    tangentialSpeed: Math.abs(vt),
    wnx, wny,
  };
}

/**
 * Step 2D vehicle velocity vector, yaw inertia, lateral grip/drift, and rolling drag for one step.
 * Used by `stepDriveDynamics`.
 */
export function integrateVelocityAndYaw(st, K, { steerCmd = 0, handbrake = false, waterSteerBoost = false, accelDelta = 0, noThrottleCoast = false, cap = Infinity, slope = 0, grip = 1, dt = 0.016 } = {}) {
  syncDriveVelocity(st);
  const ch0 = Math.cos(st.h), sh0 = Math.sin(st.h);
  let vFwd = st.vx * ch0 + st.vy * sh0;
  let vLat = -st.vx * sh0 + st.vy * ch0;

  vFwd += accelDelta;
  if (noThrottleCoast) {
    const rollDrag = K.watercraft
      ? K.drag * 1.45
      : clamp((K.drag || 0.4) * (0.38 - Math.min(0.14, Math.log10(Math.max(100, K.mass || 200)) * 0.03)), 0.10, 0.28);
    const held = K.watercraft ? 0 : (vFwd < 0 && K.group !== "bike" ? 1.5 : 0) + (1 - Math.min(1, grip)) * 1.5; // (thrown back against its gears; rolling on burst tyres)
    const aeroDrag = (K.watercraft ? 0.005 : 0.52 / Math.max(85, K.mass || 200)) * vFwd * vFwd;
    vFwd -= Math.sign(vFwd) * Math.min(Math.abs(vFwd), (rollDrag + held + aeroDrag) * dt);
  }
  if (vFwd > cap && slope >= -0.02) {
    vFwd = Math.max(cap, vFwd - K.brake * 0.45 * dt);
  }
  if (handbrake) {
    vFwd -= Math.sign(vFwd) * Math.min(Math.abs(vFwd), Math.max(4.5, K.brake * 0.85) * dt);
  }

  const lock = Math.min(K.steer, Math.atan((K.alat * K.wb) / Math.max(1, vFwd * vFwd)));
  const targetSteer = clamp(steerCmd, -1, 1) * lock;
  const steerRate = (K.mass || 200) > 4000 ? 4.2 : (K.mass || 200) > 1000 ? 5.6 : 7.5;
  st.steer += (targetSteer - st.steer) * Math.min(1, steerRate * dt);

  const steerV = waterSteerBoost && Math.abs(vFwd) < 0.8 ? (vFwd <= 0 ? -0.8 : 0.8) : vFwd;
  const yawTarget = (-steerV * Math.tan(st.steer)) / K.wb;
  const yawTau = clamp(0.03 + Math.sqrt((K.mass || 200) / 1450) * 0.085, 0.03, 0.26);
  st.yawRate = (st.yawRate || 0) + (yawTarget - (st.yawRate || 0)) * Math.min(1, dt / yawTau);
  const dH = st.yawRate * dt;
  st.h = wrap(st.h + dH);

  // Rotate existing momentum vector into new heading frame -> induce true centripetal slip & drift
  const cD = Math.cos(dH), sD = Math.sin(dH);
  const vFwdRot = vFwd * cD + vLat * sD;
  const vLatRot = -vFwd * sD + vLat * cD;

  const speedGripScale = 1 / (1 + Math.abs(vFwdRot) * 0.018);
  const massGripScale = clamp(Math.pow(200 / Math.max(85, K.mass || 200), 0.14), 0.65, 1.15);
  const latGrip = K.grip * grip * speedGripScale * massGripScale * (handbrake ? 0.20 : 1);
  vLat = vLatRot * Math.exp(-latGrip * dt);
  const totalSpd = Math.hypot(vFwdRot, vLatRot);
  const slipFrac = totalSpd > 0.3 ? Math.abs(vLatRot) / totalSpd : 0;
  vFwd = vFwdRot * (1 - Math.min(0.45, slipFrac * (handbrake ? 0.55 : 0.75) * dt));

  const ch = Math.cos(st.h), sh = Math.sin(st.h);
  st.vx = vFwd * ch - vLat * sh;
  st.vy = vFwd * sh + vLat * ch;
  st.v = vFwd;
  st.latV = vLat;
  st.mh = Math.hypot(st.vx, st.vy) > 0.15 ? Math.atan2(st.vy, st.vx) : st.h;
  st._syncV = st.v;
  st._syncMh = st.mh;
  return { yaw: st.yawRate, latAccel: Math.abs(vFwd * st.yawRate) + Math.abs(vLat * latGrip * 0.35) };
}

const SOUND = { steer: 0, wobble: 0, cap: Infinity, power: 1, grip: 1, brake: 1 };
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

/** On a road the gas alone holds a vehicle at what is allowed there, a motorbike at this share of it (city 50 / 60 → 43 / 51 km/h; game tuning); faster only on purpose, with boost (Shift). */
export const BIKE_PACE = 0.85;
/**
 * Advance vehicle dynamics by dt (seconds).
 * input: { throttle, brake, steer, handbrake, boost, pedalTap, slope, offroad, limit (m/s allowed where it drives, or null), speedScale, hurt (blow.js handling) }
 * env: { hit(x,y,r), water(x,y), now, mu (the ground's friction: who rides on two wheels asks no more of the tyres than they give, in bends and braking together;
 *   the handbrake locks the wheel whatever the ground: physics/ride.js) }
 * Returns events: [{ type: "wheel_lift"|"bump"|"stall"|"gear_shift", ... }]
 */
export function stepDriveDynamics(st, input = {}, dt = 0.016, env = {}) {
  const baseK = specOf(st.kind);
  let K = st.modelSpec ? { ...baseK, vmax: st.modelSpec.vmax ?? baseK.vmax, accel: st.modelSpec.accel ?? baseK.accel } : baseK;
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
  const hurt = input.hurt || SOUND; // (blow.js handling: what its broken parts leave)
  let cap = hurt.power > 0 ? Math.min(baseCap * terrainMult * scale * hurt.power, hurt.cap) : 0;

  const held = !K.pace && !boost && input.limit > 0 ? Math.min(cap, input.limit * (K.bike ? BIKE_PACE : 1)) : cap; // (the gas goes no further; who was faster is slowed gently, and only while on the gas)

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

  const hold = K.bike && env.mu ? 0.9 * env.mu * 9.81 : Infinity, ease = Math.sqrt(Math.max(0.1, 1 - Math.min(1, Math.abs((st.v || 0) * (st.yawRate || 0)) / hold) ** 2)); // (m/s² the tyres hold; the share of it a bend leaves for brake and throttle)
  if (K.alat > hold * 0.9) K = { ...K, alat: hold * 0.9 };
  // Acceleration / braking / slope deltas along current heading
  syncDriveVelocity(st);
  const vCur = st.vx * Math.cos(st.h) + st.vy * Math.sin(st.h);
  let accelDelta = 0;
  if (stalled) {
    ev.push({ type: "stall" });
  } else if ((thr > 0 || st.pedalBurst > 0) && vCur >= -0.2 && cap > 0) {
    const driveInput = Math.max(thr, st.pedalBurst > 0.05 ? 1 : 0);
    let accelGain = K.accel;
    if (K.propulsion === "geared" && K.gears) {
      const prevGear = st.gear;
      const g = gearCurve(K, vCur);
      st.gear = g.gear;
      st.rpm = g.rpm;
      accelGain *= g.mult;
      if (st.gear !== prevGear) ev.push({ type: "gear_shift", gear: st.gear });
    } else {
      st.rpm = clamp(0.15 + 0.85 * (Math.abs(vCur) / Math.max(1, K.vmax)), 0.15, 1.0);
    }

    if (K.propulsion === "pedal") {
      const sprintBoost = st.standPedal ? 1.55 : st.exhausted ? 0.6 : 1.0;
      const slopeResist = Math.max(0.35, 1 - Math.sin(slope) * 1.4);
      accelGain *= sprintBoost * slopeResist;
    } else if (K.propulsion === "paddle") {
      const pulse = 0.65 + 0.7 * Math.max(0, Math.sin(st.rowPhase));
      accelGain *= (st.exhausted ? 0.58 : boost ? 1.32 : 1.0) * pulse;
    }

    const headroom = Math.max(0, 1 - (Math.max(0, vCur) / Math.max(0.5, Math.min(held, cap))) ** 3);
    accelDelta += accelGain * driveInput * headroom * dt;
    if (held < cap && vCur > held) accelDelta -= Math.min(vCur - held, K.brake * 0.3 * dt);
  } else if (K.propulsion === "geared" && K.gears) {
    const g = gearCurve(K, vCur);
    st.gear = g.gear;
    st.rpm = Math.max(0.12, g.rpm * 0.7);
  } else {
    st.rpm = clamp(0.12 + 0.7 * (Math.abs(vCur) / Math.max(1, K.vmax)), 0.12, 1.0);
  }

  // Gravity on slope (downhill coasting accelerates bikes even with throttle 0!)
  if (Math.abs(slope) > 0.005 && !K.watercraft) {
    accelDelta -= 9.81 * Math.sin(slope) * 0.65 * dt;
  }

  // Braking & reversing
  if (brk > 0) {
    if (vCur > 0.3) accelDelta -= Math.min(vCur, K.brake * hurt.brake * brk * dt);
    else if (cap > 0) accelDelta += Math.max(-K.rev - vCur, -K.accel * 0.65 * brk * dt);
  }
  if (thr > 0 && vCur < -0.2) accelDelta += Math.min(-vCur, K.brake * thr * dt);

  accelDelta = clamp(accelDelta, -hold * ease * dt, hold * ease * dt);

  const { yaw, latAccel } = integrateVelocityAndYaw(st, K, {
    steerCmd: (input.steer || 0) + hurt.steer + hurt.wobble * Math.min(1.5, Math.abs(vCur) / 10) * Math.sin(st.spin),
    grip: hurt.grip,
    handbrake: !!input.handbrake,
    waterSteerBoost: K.watercraft && (thr > 0 || brk > 0),
    accelDelta,
    noThrottleCoast: !thr && !brk && st.pedalBurst <= 0.05,
    cap,
    slope,
    dt,
  });

  // Lean, pitch & three-wheeler (bagac/xichlo) inside wheel lift
  if (K.bike) {
    st.lean += (clamp(Math.atan((st.v * -yaw) / 9.81), -0.6, 0.6) - st.lean) * Math.min(1, 5 * dt);
  }
  // the roll of a three-wheeler, out of the turn, its inner wheel lifting (rad, + right): the only one with this term. A
  // bike balances (st.lean), a car rolls on its springs (vehicle.js suspRoll), a hull banks (st.roll): one roll each
  const targetTip = K.tipFactor ? clamp((latAccel / Math.max(1, K.alat)) * K.tipFactor, 0, 0.26) * Math.sign(yaw) : 0;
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

  // Integrate 2D position with normal/tangent obstacle & shoreline collision resolution
  if (K.watercraft && env.water) {
    const shore = resolveWallImpact(st, env.water, K.r * 0.6, dt, { restitution: 0.20, scrub: 0.25, isWater: true });
    if (shore) ev.push({ type: "bump", with: "shore", ...shore });
  } else if (env.hit) {
    const wall = resolveWallImpact(st, env.hit, K.r * 0.6, dt, { restitution: 0.25, scrub: 0.20 });
    if (wall) ev.push({ type: "bump", with: "building", ...wall });
  } else {
    st.x += st.vx * dt;
    st.y += st.vy * dt;
  }

  return ev;
}
