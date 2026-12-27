// Sun position and map coordinates, pure functions (no DOM; tested by sun.test.mjs in node).

// Map units ↔ lon/lat: core/util.js (the one copy of pipeline/geo.py MapProjection).
import { mapToLonLat } from "../../core/util.js";
export { mapToLonLat };
const RAD = Math.PI / 180;


/** The sun's declination (radians) and the equation of time (minutes) for a UTC time: NOAA's solar calculator
 *  (Meeus, "Astronomical Algorithms", low-precision sun; ~0.01° over 1950–2050). */
export function sunState(ms) {
  const T = (ms / 864e5 + 2440587.5 - 2451545) / 36525; // Julian centuries since J2000
  const L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) * RAD;
  const M = (357.52911 + T * (35999.05029 - 0.0001537 * T)) * RAD;
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const Cq = Math.sin(M) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * M) * (0.019993 - 0.000101 * T) + Math.sin(3 * M) * 0.000289;
  const om = (125.04 - 1934.136 * T) * RAD;
  const lambda = L0 + (Cq - 0.00569 - 0.00478 * Math.sin(om)) * RAD; // apparent longitude
  const eps = (23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(om)) * RAD;
  const decl = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const y = Math.tan(eps / 2) ** 2;
  const eqt = (4 / RAD) * (y * Math.sin(2 * L0) - 2 * e * Math.sin(M) + 4 * e * y * Math.sin(M) * Math.cos(2 * L0)
    - 0.5 * y * y * Math.sin(4 * L0) - 1.25 * e * e * Math.sin(2 * M));
  const utcMin = (((ms % 864e5) + 864e5) % 864e5) / 6e4;
  return { decl, eqt, utcMin };
}

/** Geometric solar elevation (degrees, no refraction) at lat / lon (degrees) for state = sunState(ms). */
export function elevationAt(lat, lon, st) {
  const ha = ((st.utcMin + st.eqt + 4 * lon) / 4 - 180) * RAD; // hour angle from true solar time
  const p = lat * RAD;
  const cz = Math.sin(p) * Math.sin(st.decl) + Math.cos(p) * Math.cos(st.decl) * Math.cos(ha);
  return 90 - Math.acos(Math.max(-1, Math.min(1, cz))) / RAD;
}

export const sunElevation = (lat, lon, ms) => elevationAt(lat, lon, sunState(ms));

// NIGHT_A: how dark the deepest night gets (0 = no shade, 1 = the night colour). 0.6 hid the lens colours and labels;
// at 0.38 the map stays readable and the city lights still glow. (The 2.5D models light themselves to it: twofive/layer.js.)
export const NIGHT_A = 0.38;
/** 0 = full day, 1 = full night: civil twilight to past nautical (sun +3° … −10°), smoothstep. */
export function nightness(elev) {
  const u = Math.max(0, Math.min(1, (3 - elev) / 13));
  return u * u * (3 - 2 * u);
}

const DAWN_RGB = [255, 196, 92], DUSK_RGB = [255, 124, 48], WARM_A = 0.2; // (its strongest alpha)
/** The low sun's tint over the map → [rgb, alpha]: 0 below −6° and above +14°, most at +1°; dawn before local solar noon, dusk after. */
export function warmth(e, lon, st) {
  const up = Math.min(1, Math.max(0, (e + 6) / 7)), down = Math.min(1, Math.max(0, (14 - e) / 13));
  return [((((st.utcMin + st.eqt + 4 * lon) % 1440) + 1440) % 1440) < 720 ? DAWN_RGB : DUSK_RGB, WARM_A * up * up * (3 - 2 * up) * down * down * (3 - 2 * down)];
}

/** The share of a town's windows lit at hour h (0..24): most in the evening, a few through the night. Illustrative. */
export const litShare = (h) => {
  const K = [[0, 0.22], [2, 0.12], [4.5, 0.12], [5.5, 0.35], [6.5, 0.3], [17, 0.35], [18.5, 0.8], [21, 0.85], [23, 0.4], [24, 0.22]];
  const i = K.findIndex(([t]) => t > h), a = K[i - 1] || K[K.length - 2], b = K[i] || K[K.length - 1];
  return a[1] + ((b[1] - a[1]) * (h - a[0])) / (b[0] - a[0]);
};
