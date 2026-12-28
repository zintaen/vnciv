// core/util: the one home of the small deterministic helpers both views share (2D atlas and 3D role-play): integer and
// string hashes, the seeded generator, and the map projection. Pure (no DOM); tested by util.test.mjs.
// Same inputs ⇒ same outputs everywhere, so a place + a time seeds the same things in either view.

/** Cheap deterministic per-cell pseudo-random in [0, 1) from an integer and a salt. */
export function hash01(i, salt = 0) {
  let h = (i * 374761393 + salt * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Distance from (x, y) to the segment (ax, ay)–(bx, by). */
export function segDist(x, y, ax, ay, bx, by) { // (hot: Math.sqrt, not Math.hypot, which allocates per call in V8)
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
  const ex = ax + dx * t - x, ey = ay + dy * t - y;
  return Math.sqrt(ex * ex + ey * ey);
}

/** A stable [0, 1) hash of two 32-bit integers. */
export function hash2(a, b) {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/** FNV-1a of a string's UTF-16 units → uint32. */
export function hashStr(s) {
  s = String(s);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** mulberry32 seeded by an integer: rng(seed)() → [0, 1). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** mulberry32 seeded by a string key (FNV-1a): rngStr("key")() → [0, 1). */
export const rngStr = (key) => rng(hashStr(key));

// --- projection ----------------------------------------------------------------------------------------------------
// pipeline/geo.py MapProjection (Albers equal-area, lat1 11°, lat2 21°, lat0 16°, lon0 106°, R 6371.0088 km) with
// pipeline/build/world.py FRAME min_x / max_y and MARGIN, 5 map units per km. Keep in sync with those two files.
export const EARTH_KM = 6371.0088;
/** Metres per degree [longitude, latitude] of a scene's local frame about its origin {lon, lat, m_deg?}: the file's own
 *  (true metres, pipeline/geo.py m_per_deg), else the sphere's the atlas map uses. */
export function mPerDeg(o) {
  if (o.m_deg) return o.m_deg;
  const ky = (EARTH_KM * 1000 * Math.PI) / 180;
  return [ky * Math.cos((o.lat * Math.PI) / 180), ky];
}
export const PROJ = { R: EARTH_KM, unit: 5, margin: 200, min_x: -801.2961167935589, max_y: 822.7997851038526, lon0: 106 };
const RAD = Math.PI / 180, { R, unit: UNIT, margin: MARGIN, min_x: MIN_X, max_y: MAX_Y } = PROJ;
const P1 = 11 * RAD, P2 = 21 * RAD, P0 = 16 * RAD, LON0 = 106 * RAD;
export const ALBERS_N = (Math.sin(P1) + Math.sin(P2)) / 2;
export const ALBERS_C = Math.cos(P1) ** 2 + 2 * ALBERS_N * Math.sin(P1);
const N = ALBERS_N, C = ALBERS_C, RHO0 = (R * Math.sqrt(C - 2 * N * Math.sin(P0))) / N;

/** lon/lat (degrees) → map units [x, y down]. */
export function lonLatToMap(lon, lat) {
  const rho = (R * Math.sqrt(C - 2 * N * Math.sin(lat * RAD))) / N, th = N * (lon * RAD - LON0);
  const x = rho * Math.sin(th), y = RHO0 - rho * Math.cos(th);
  return [(x - MIN_X) * UNIT + MARGIN, (MAX_Y - y) * UNIT + MARGIN];
}

/** Map units (x, y down) → [lon, lat] in degrees. */
export function mapToLonLat(x, y) {
  const ax = (x - MARGIN) / UNIT + MIN_X, ay = MAX_Y - (y - MARGIN) / UNIT;
  const dy = RHO0 - ay, rho = Math.hypot(ax, dy), theta = Math.atan2(ax, dy);
  const s = (C - ((rho * N) / R) ** 2) / (2 * N);
  return [(LON0 + theta / N) / RAD, Math.asin(Math.max(-1, Math.min(1, s))) / RAD];
}

/** Great-circle distance in km (haversine). */
export function haversineKm(lon1, lat1, lon2, lat2) {
  const dLat = (lat2 - lat1) * RAD, dLon = (lon2 - lon1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}


/** Let typed arrays' memory go now, not at the next major GC (ArrayBuffer.prototype.transfer(0) detaches the buffer;
 *  every view of it reads empty after): for buffers nothing reads again. A phone's heap peaks on such garbage. No-op
 *  where unsupported or already detached. */
export function free(...arrays) {
  for (const t of arrays) { const b = t instanceof ArrayBuffer ? t : t?.buffer; if (b?.detached === false && b.transfer) b.transfer(0); }
}

// --- motion: what a moving figure shows, in either view (util.test.mjs; tools/regress.py motion checks) -------------
// A figure faces where it goes (its velocity, never its back), and its gait advances with the ground it covers: the
// walk frames of a sticker sheet, the 2.5D layer's step cue and the role-play's clip timeScale all run off distance,
// so feet never slide and nothing moonwalks. A figure that does not move stands (idle / grazing), it does not walk.
/** m/s: a walk's nominal pace (the humans' walk clip covers 1.4 m in its 1 s cycle). */
export const WALK_V = 1.4;
/** Gait clock (s of walking at WALK_V) of a figure that has covered distM of its own metres: a sheet's `t`. */
export const gaitT = (distM) => distM / WALK_V;
/** Ground covered, in amplitudes, by a sway x = sin θ by phase θ (monotone: a swaying figure's gait distance). */
export const swayDist = (th) => { const n = Math.round(th / Math.PI); return 2 * n + (n & 1 ? -1 : 1) * Math.sin(th); };
/** Signed smallest turn from angle a to b (rad, −π…π). */
export const angDiff = (a, b) => ((((b - a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
/** Angle a turned toward b by at most max rad (a smooth turn: no snap round on the spot). */
export const turnTo = (a, b, max) => { const d = angDiff(a, b); return Math.abs(d) <= max ? b : a + Math.sign(d) * max; };
/** An animal's stroll: of every P s it stands (grazes, pecks, looks round) P − W s, then walks W s. → seconds walked by
 *  t (grows only while walking: it stops, then moves on, never back). */
export function stroll(t, P = 16, W = 4) {
  const c = Math.floor(t / P), r = t - c * P;
  return W * c + Math.max(0, Math.min(W, r - (P - W)));
}
/** Is the stroll walking at t? */
export const strolling = (t, P = 16, W = 4) => t - Math.floor(t / P) * P > P - W;

const LIN = Float64Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
/** "#rrggbb", a colour as a screen shows it → [r, g, b], the share of the light such a surface throws back: what a shader multiplies the light by. The one
 *  way from a colour code to a vertex colour or a uniform in 3D (docs/STREET_COLOURS.md; three's own Color does the same). */
export const reflectance = (h) => [LIN[parseInt(h.slice(1, 3), 16)], LIN[parseInt(h.slice(3, 5), 16)], LIN[parseInt(h.slice(5, 7), 16)]];
/** Its way back: a measured reflectance [r, g, b] → the code of the colour a screen shows. */
export const screenCode = (c) => "#" + c.map((v) => Math.round(255 * (v <= 0.0031308 ? 12.92 * Math.max(0, v) : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055)).toString(16).padStart(2, "0")).join("");
