// Role-play ambient sound, the pure part: "what should play" from the place (scene data), the hour, the weather and the
// vehicle. No WebAudio here (sound.js makes the noise); node-tested (sound-plan.test.mjs). Units: scene metres.
// Beds are loops with a level 0..1; events are one-shots with a rate (per minute) that sound.js draws at random.
const TEMPLE = /chùa|đền|miếu|đình|thiền viện|pagoda|temple|shrine|monastery/i;
const CHURCH = /nhà thờ|church|cathedral|basilica/i;
export const REACH = { market: 160, temple: 140, church: 220, road: 70, main: 110, water: 160, rail: 260 }; // m: silent beyond
const CAP = 20000; // points kept per feature list: the nearest-point scan stays tiny

const thin = (pts) => { if (pts.length <= CAP) return pts; const k = Math.ceil(pts.length / CAP); return pts.filter((_, i) => i % k === 0); };
const STEP = 40; // m between points along a line, so "nearest point" is within ~20 m of the line
const vertices = (rows, from) => {
  const o = [];
  for (const r of rows || []) for (let i = from; i + 1 < r.length; i += 2) {
    o.push([r[i], r[i + 1]]);
    if (i + 3 < r.length) { const dx = r[i + 2] - r[i], dy = r[i + 3] - r[i + 1], n = Math.floor(Math.hypot(dx, dy) / STEP); for (let k = 1; k <= n; k++) o.push([r[i] + dx * k / (n + 1), r[i + 1] + dy * k / (n + 1)]); }
  }
  return o;
};
/** A scene (game/<id>.json) → the point lists the planner measures against. Roads: class 0-1 main, 2-3 streets. */
export function features(C) {
  const lm = C?.landmarks || [], nm = (l) => `${l.name || ""} ${l.name_en || ""}`;
  const roads = C?.roads || [];
  return {
    market: (C?.markets || []).map((m) => [m.x, m.y]),
    temple: lm.filter((l) => TEMPLE.test(nm(l))).map((l) => [l.x, l.y]),
    church: lm.filter((l) => CHURCH.test(nm(l))).map((l) => [l.x, l.y]),
    main: thin(vertices(roads.filter((r) => r[0] <= 1), 1)),
    road: thin(vertices(roads.filter((r) => r[0] <= 3), 1)),
    water: thin(vertices(C?.rivers, 1).concat(vertices(C?.water, 0))),
    rail: thin(vertices(C?.rail, 1)),
    sea: C?.base === "sea",
  };
}
/** Distance (m) from (x, y) to the nearest point; Infinity for none. */
export const nearest = (pts, x, y) => { let b = Infinity; for (const p of pts) { const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < b) b = d; } return Math.sqrt(b); };
/** Distance attenuation: 1 at the source, 0 at the reach, smooth between. */
export const att = (d, reach) => (d >= reach ? 0 : (1 - d / reach) ** 2);
const clamp = (v) => Math.max(0, Math.min(1, v));
const ramp = (h, a, b) => clamp((h - a) / (b - a)); // 0 before a, 1 after b

/** hour 0-24 → {day, night, dawn} weights (0..1). */
export function daylight(hour) {
  const day = ramp(hour, 5.5, 7) * (1 - ramp(hour, 17.5, 19)), night = 1 - ramp(hour, 4.5, 6) * (1 - ramp(hour, 18.5, 20));
  const dawn = Math.max(0, 1 - Math.abs(hour - 5.5) / 1.5);
  return { day, night, dawn };
}
/**
 * plan({f: features(C), x, y, hour, rain 0..1, wind 0..1, thunder bool, vehicle: "walk"|"bike"|"car"|"rail"|"ferry"|"air", speed m/s})
 * → {beds: {traffic, market, motor, rain, wind, waves, river, insects, boat, rail}, events: {horn, bell, gong, church, thunder, birds, frogs, rooster, train}}
 */
export function plan({ f, x = 0, y = 0, hour = 12, rain = 0, wind = 0, thunder = false, vehicle = "walk", speed = 0 }) {
  const D = (k) => att(nearest(f[k] || [], x, y), REACH[k]);
  const { day, night, dawn } = daylight(hour), dry = 1 - rain * 0.9;
  const road = D("road"), main = D("main"), market = D("market") * (1 - night * 0.8), temple = D("temple"), church = D("church"), water = D("water"), rail = D("rail");
  const afloat = vehicle === "ferry", riding = vehicle === "rail" || vehicle === "ferry" || vehicle === "air";
  const rush = 1 - Math.abs(hour - 8) / 3 > 0 || 1 - Math.abs(hour - 17.5) / 3 > 0 ? 1.25 : 1; // peak hours are busier
  const traffic = riding ? 0 : clamp((0.25 * road + 0.75 * main) * rush * (1 - 0.6 * night));
  const motor = vehicle === "bike" || vehicle === "car" ? clamp(0.35 + speed / 14) : 0;
  const bell = temple * (dawn + ramp(hour, 16.5, 17.5) * (1 - ramp(hour, 18.5, 19.5)) > 0 ? 3 : 1);
  const toll = church * ((hour % 6 < 1 / 60 * 2 && hour >= 5.99 && Math.round(hour) % 6 === 0) || Math.abs(hour % 6) < 0.03 ? 1 : 0);
  return {
    beds: {
      traffic, market, motor,
      rain: clamp(rain) * (riding && vehicle === "air" ? 0.3 : 1),
      wind: clamp(0.12 + wind * 0.8 + (vehicle === "air" ? 0.5 : 0) + speed / 120),
      waves: clamp((f.sea ? 0.6 : 0) + water * 0.5) * (f.sea || afloat ? 1 : 0.5),
      river: f.sea ? 0 : clamp(water * 0.9),
      insects: clamp(night * (0.3 + 0.5 * D("water") + 0.2) * dry) * (riding ? 0 : 1),
      boat: afloat ? 0.8 : 0,
      rail: vehicle === "rail" ? 0.8 : 0,
    },
    events: {
      horn: riding ? (vehicle === "rail" ? 1 : 0) : (traffic * 14 + (vehicle === "bike" || vehicle === "car" ? 2 : 0)) * (1 - 0.5 * rain),
      bell: bell * 4, gong: temple * (dawn > 0 || hour > 17 && hour < 19 ? 1.5 : 0.4), church: toll * 6,
      thunder: thunder ? 3 : 0,
      birds: day * dry * (riding ? 0 : 1) * (6 + 6 * D("water")) * (1 - 0.5 * road),
      frogs: night * dry * clamp(water + 0.2) * (riding ? 0 : 8),
      rooster: dawn * (1 - road) * (riding ? 0 : 3),
      train: !riding ? rail * 3 : 0,
    },
  };
}
