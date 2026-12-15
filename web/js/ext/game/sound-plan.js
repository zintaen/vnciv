// Role-play spatial ambient sound, the pure planner: "what should play" from the place (scene data), the hour,
// the weather, shelter, player vehicle/speed, and nearby moving vehicles/trains. Zero Web Audio or DOM here
// (sound.js synthesises the audio); node-tested (sound-plan.test.mjs). Units: scene metres.
// Beds are loops with a level 0..1; emitters are up to 6 nearest 3D moving sources with Doppler pitch; events are
// stochastic one-shots with a rate (per minute).
const TEMPLE = /chùa|đền|miếu|đình|thiền viện|pagoda|temple|shrine|monastery/i;
const CHURCH = /nhà thờ|church|cathedral|basilica/i;
const PHO = /phở|bún|hủ tiếu|cơm tấm|quán ăn|trà đá|noodle|pho/i;
export const REGIONS = Object.freeze(["north", "central", "south"]);
export const REACH = { market: 160, temple: 140, church: 220, road: 70, main: 110, water: 160, rail: 260, pho: 18 }; // m: silent beyond
export const MAX_EMIT_DIST = 85;
export const MAX_EMITTERS = 6;
export const SPEED_OF_SOUND = 343; // m/s
const CAP = 20000; // points kept per feature list: the nearest-point scan stays tiny

/** Convert UTC hour (0–24) to Vietnam wall-clock hour (UTC+7, 0–24). */
export const vnHourFromUtc = (utcHours) => (((Number.isFinite(utcHours) ? utcHours : 5) + 7) % 24 + 24) % 24;

const thin = (pts) => { if (pts.length <= CAP) return pts; const k = Math.ceil(pts.length / CAP); return pts.filter((_, i) => i % k === 0); };
const STEP = 40; // m between points along a line, so "nearest point" is within ~20 m of the line
const vertices = (rows, from) => {
  const o = [];
  for (const r of rows || []) for (let i = from; i + 1 < r.length; i += 2) {
    o.push([r[i], r[i + 1]]);
    if (i + 3 < r.length) {
      const dx = r[i + 2] - r[i], dy = r[i + 3] - r[i + 1], n = Math.floor(Math.hypot(dx, dy) / STEP);
      for (let k = 1; k <= n; k++) o.push([r[i] + (dx * k) / (n + 1), r[i + 1] + (dy * k) / (n + 1)]);
    }
  }
  return o;
};

/** A scene (game/<id>.json) → the static feature lists the planner measures against. Roads: class 0-1 main, 2-3 streets. */
export function features(C) {
  const lm = C?.landmarks || [], nm = (l) => `${l.name || ""} ${l.name_en || ""}`;
  const roads = C?.roads || [];
  const reg = C?.region === "north" || C?.region === "central" || C?.region === "south" ? C.region : null;
  return {
    market: (C?.markets || []).map((m) => [m.x, m.y]),
    temple: lm.filter((l) => TEMPLE.test(nm(l))).map((l) => [l.x, l.y]),
    church: lm.filter((l) => CHURCH.test(nm(l))).map((l) => [l.x, l.y]),
    pho: lm.concat(C?.markets || []).filter((l) => PHO.test(nm(l))).map((l) => [l.x, l.y]),
    main: thin(vertices(roads.filter((r) => r[0] <= 1), 1)),
    road: thin(vertices(roads.filter((r) => r[0] <= 3), 1)),
    water: thin(vertices(C?.rivers, 1).concat(vertices(C?.water, 0))),
    rail: thin(vertices(C?.rail, 1)),
    sea: C?.base === "sea",
    region: reg,
  };
}

/** Distance (m) from (x, y) to the nearest point; Infinity for none. */
export const nearest = (pts, x, y) => {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return Infinity;
  let b = Infinity;
  for (const p of pts) {
    if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    const d = (p[0] - x) ** 2 + (p[1] - y) ** 2;
    if (d < b) b = d;
  }
  return Math.sqrt(b);
};

/** Distance attenuation: 1 at the source, 0 at the reach, smooth between. */
export const att = (d, reach) => (!Number.isFinite(d) || !Number.isFinite(reach) || reach <= 0 || d >= reach ? 0 : d <= 0 ? 1 : (1 - d / reach) ** 2);
const fin = (v, d = 0) => (Number.isFinite(v) ? v : d);
const clamp = (v, lo = 0, hi = 1) => {
  const n = fin(v, lo);
  return Math.max(lo, Math.min(hi, n));
};
const ramp = (h, a, b) => clamp((fin(h, a) - a) / (b - a));

/** hour 0-24 → {day, night, dawn} weights (0..1). */
export function daylight(hour) {
  const h = ((fin(hour, 12) % 24) + 24) % 24;
  const day = ramp(h, 5.5, 7) * (1 - ramp(h, 17.5, 19));
  const night = 1 - ramp(h, 4.5, 6) * (1 - ramp(h, 18.5, 20));
  const dawn = Math.max(0, 1 - Math.abs(h - 5.5) / 1.5);
  return { day, night, dawn };
}

/** Doppler pitch ratio from signed radial velocity (m/s, negative when approaching listener), clamped to [0.8, 1.25]. */
export function doppler(radialV = 0) {
  const rv = Number.isFinite(radialV) ? radialV : 0;
  if (rv <= -68.6) return 1.25;
  return clamp(SPEED_OF_SOUND / (SPEED_OF_SOUND + rv), 0.8, 1.25);
}

/**
 * Collect up to MAX_EMITTERS nearest active emitters from nearVehicles / nearTrains into `out` (zero alloc when `out`
 * is pre-populated or reused). Each candidate: { id, dx, dz, dist, cls, speed, radialV }.
 */
export function selectEmitters(nearVehicles, nearTrains, out = []) {
  // Insertion-sort up to MAX_EMITTERS nearest candidates with zero intermediate arrays
  let len = 0;
  const consider = (src) => {
    if (!src) return;
    for (let i = 0; i < src.length; i++) {
      const v = src[i];
      if (!v) continue;
      const dx = fin(v.dx, 0), dz = fin(v.dz, 0);
      const dist = v.dist !== undefined ? v.dist : Math.hypot(dx, dz);
      const speed = Math.abs(fin(v.speed, 0));
      if (!Number.isFinite(dist) || dist < 0 || dist > MAX_EMIT_DIST || speed < 0.25) continue;
      // Find insertion slot in top MAX_EMITTERS
      let pos = len;
      while (pos > 0 && out[pos - 1].dist > dist) pos--;
      if (pos >= MAX_EMITTERS) continue;
      const nextLen = Math.min(MAX_EMITTERS, len + 1);
      // Ensure slot objects exist
      for (let k = out.length; k < nextLen; k++) out.push({ id: "", dx: 0, dz: 0, dist: 0, cls: "car", speed: 0, radialV: 0, pitch: 1, gain: 0 });
      // Shift down
      for (let k = nextLen - 1; k > pos; k--) {
        const dst = out[k], prv = out[k - 1];
        dst.id = prv.id; dst.dx = prv.dx; dst.dz = prv.dz; dst.dist = prv.dist;
        dst.cls = prv.cls; dst.speed = prv.speed; dst.radialV = prv.radialV;
        dst.pitch = prv.pitch; dst.gain = prv.gain;
      }
      const slot = out[pos];
      slot.id = v.id ?? i;
      slot.dx = dx;
      slot.dz = dz;
      slot.dist = dist;
      slot.cls = v.cls || "car";
      slot.speed = speed;
      slot.radialV = fin(v.radialV, 0);
      slot.pitch = doppler(slot.radialV);
      slot.gain = clamp(att(dist, MAX_EMIT_DIST) * (0.35 + Math.min(0.65, speed / 15)));
      len = nextLen;
    }
  };
  consider(nearVehicles);
  consider(nearTrains);
  out.length = len;
  return out;
}

/**
 * plan({f: features(C), x, y, hour, utcHours, region, rain 0..1, wind 0..1, thunder bool,
 *       vehicle: "walk"|"bike"|"car"|"rail"|"ferry"|"air", speed m/s, shelter 0..1,
 *       nearVehicles, nearTrains, waterDist, jam, nearPho, pursuitSiren, emsSiren}, scratchEmitters?)
 * → {beds: {traffic, market, motor, rain, tin_rain, wind, waves, river, insects, boat, rail, siren},
 *    shelter, region, emitters, events}
 */
export function plan({
  f, x = 0, y = 0, hour, utcHours, region = null, rain = 0, wind = 0, thunder = false,
  vehicle = "walk", speed = 0, shelter = 0, nearVehicles = null, nearTrains = null, waterDist = null,
  jam = false, nearPho = false, pursuitSiren = false, emsSiren = false,
}, scratchEmitters = null) {
  const sf = f || {};
  const px = fin(x, 0), py = fin(y, 0);
  const rawHr = hour !== undefined && hour !== null ? fin(hour, 12) : utcHours !== undefined && utcHours !== null ? vnHourFromUtc(utcHours) : 12;
  const hr = ((rawHr % 24) + 24) % 24;
  const reg = region === "central" || region === "south" || region === "north" ? region : (sf.region || "north");
  const rn = clamp(rain), wn = clamp(wind), spd = Math.max(0, fin(speed, 0));
  const D = (k) => att(nearest(sf[k] || [], px, py), REACH[k]);
  const { day, night, dawn } = daylight(hr);
  const dry = 1 - rn * 0.9;
  const sh = clamp(shelter);
  const road = D("road"), main = D("main"), market = D("market") * (1 - night * 0.8);
  const temple = D("temple"), church = D("church"), rail = D("rail");
  const wdStatic = nearest(sf.water || [], px, py);
  const wd = waterDist != null && Number.isFinite(waterDist) && waterDist >= 0 ? Math.min(wdStatic, waterDist) : wdStatic;
  const water = att(wd, REACH.water);
  const afloat = vehicle === "ferry", riding = vehicle === "rail" || vehicle === "ferry" || vehicle === "air";
  const rush = 1 - Math.abs(hr - 8) / 3 > 0 || 1 - Math.abs(hr - 17.5) / 3 > 0 ? 1.25 : 1;
  const traffic = riding ? 0 : clamp((0.25 * road + 0.75 * main) * rush * (1 - 0.6 * night));
  const motor = vehicle === "bike" || vehicle === "car" ? clamp(0.35 + spd / 14) : 0;
  const dusk = Math.max(0, 1 - Math.abs(hr - 17.75) / 1.25);
  const bell = temple * (dawn + dusk > 0 ? 3 : 1);
  const mod6 = ((hr % 6) + 6) % 6;
  const toll = church * (mod6 < 0.04 || mod6 > 5.96 ? 1 : 0);
  const tin_rain = sh > 0.15 && rn > 0 && !(riding && vehicle === "air")
    ? clamp(rn * clamp(((sh - 0.15) / 0.85) * 0.75 + 0.25))
    : 0;
  const cryWin = Math.max(hr >= 5.5 && hr <= 9.5 ? 1 : 0, hr >= 19.5 && hr <= 22.5 ? 0.85 : 0);
  const vendor_cry = riding ? 0 : cryWin * (0.65 + 1.35 * Math.max(road, market)) * (1 - 0.65 * rn);
  const horn_jam = !riding && jam ? (4.5 + 3.5 * Math.max(traffic, road)) * (1 - 0.35 * rn) : 0;
  const phoProx = nearPho ? 1 : att(nearest(sf.pho || [], px, py), REACH.pho);
  const pho_clink = !riding && phoProx > 0 ? (3.5 + 4.5 * phoProx) * clamp(0.45 + day * 0.45 + (hr >= 6 && hr <= 10 ? 0.5 : 0) + (hr >= 18 && hr <= 22.5 ? 0.4 : 0)) : 0;
  const sirenOn = !!(pursuitSiren || emsSiren);
  const emitters = selectEmitters(nearVehicles, nearTrains, scratchEmitters || []);

  return {
    beds: {
      traffic,
      market,
      motor,
      rain: clamp(rn * (riding && vehicle === "air" ? 0.3 : 1 - 0.55 * sh)),
      tin_rain,
      wind: clamp((0.12 + wn * 0.8 + (vehicle === "air" ? 0.5 : 0) + spd / 120) * (1 - 0.3 * sh)),
      waves: clamp((sf.sea ? 0.6 : 0) + water * 0.5) * (sf.sea || afloat ? 1 : 0.5),
      river: sf.sea ? 0 : clamp(water * 0.9),
      insects: clamp(night * (0.3 + 0.5 * water + 0.2) * dry * (1 - 0.25 * sh)) * (riding ? 0 : 1),
      boat: afloat ? 0.8 : 0,
      rail: vehicle === "rail" ? 0.8 : 0,
      siren: sirenOn ? 0.65 : 0,
    },
    shelter: sh,
    region: reg,
    emitters,
    events: {
      horn: riding ? (vehicle === "rail" ? 1 : 0) : (traffic * 14 + (vehicle === "bike" || vehicle === "car" ? 2 : 0)) * (1 - 0.5 * rn),
      horn_jam,
      bell: bell * 4,
      gong: temple * (dawn > 0 || dusk > 0 ? 1.5 : 0.4),
      church: toll * 6,
      thunder: thunder ? 3 : 0,
      birds: day * dry * (riding ? 0 : 1) * (6 + 6 * water) * (1 - 0.5 * road),
      frogs: night * dry * clamp(water + 0.2) * (riding ? 0 : 8),
      rooster: dawn * (1 - road) * (riding ? 0 : 3),
      train: !riding ? rail * 3 : 0,
      moto_pass: riding ? 0 : traffic * 10 * (1 - 0.5 * rn),
      bike_chime: riding ? 0 : (market * 4 + road * 2) * day * dry,
      cafe_clink: riding ? 0 : (market * 5 + road * 1.5) * clamp(dawn + (hr >= 6.5 && hr <= 9.5 ? 1 : 0) + (hr >= 18.5 && hr <= 22 ? 0.9 : 0)) * dry,
      pho_clink,
      vendor_cry,
      cicada: riding ? 0 : day * dry * (hr >= 10 && hr <= 16.5 ? 1 : 0) * (1 - 0.55 * main) * 5,
      siren: sirenOn ? 12 : 0,
    },
  };
}
