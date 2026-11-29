// Pure helpers of the living land (no DOM; tested by field.test.mjs and tests/test_land.py).

export { gridAt } from "../../core/clock.js";

/** Surf foam for a significant wave height h (m): alpha of the crest, its period (s) and width (css px). Calm water
 *  (< 0.25 m) has none; the foam grows up to 4 m. The pace is illustrative; the height is the model's. */
export function foam(h) {
  if (!(h >= 0.25)) return null;
  const k = Math.min(1, (h - 0.25) / 3.75);
  return { a: 0.22 + 0.5 * k, T: 5 + 5 * k, w: 0.9 + 2.4 * k, reach: 0.12 + 0.5 * k };
}

/** Morning mist on high ground, 0…1: humid air (GFS 2 m relative humidity from 80 %, full at 95 %) between 21:00 and
 *  the morning, lifting as the sun climbs to 18° (vnHour: Vietnam clock, elev: the sun's elevation in degrees). */
export function mistAmount(vnHour, elev, rh) {
  if (!(rh >= 80)) return 0;
  const wet = Math.min(1, (rh - 80) / 15);
  let tm;
  if (vnHour >= 21) tm = Math.min(1, (vnHour - 21) / 2);
  else if (vnHour < 12) tm = Math.max(0, Math.min(1, (18 - elev) / 18));
  else tm = 0;
  return wet * tm;
}

/** A wind turbine's rotor speed (radians per second, illustrative pace) at wind speed ws (m/s): still below 3 m/s
 *  (a typical cut-in speed), faster up to 12 m/s, then steady. */
export function rotorOmega(ws) {
  if (!(ws >= 3)) return 0;
  return 1.2 + 2.2 * (Math.min(ws, 12) - 3) / 9;
}

/** Points [[x, y], ...] grouped by a key function (the hex they fall in) → flat Float32Array [x, y, count, ...]: the
 *  mean position and the number of points of each group (wind turbines drawn as one rotor per hex when far out). */
export function cluster(points, key) {
  const m = new Map();
  for (const p of points) {
    const k = key(p[0], p[1]);
    const g = m.get(k);
    if (g) { g[0] += p[0]; g[1] += p[1]; g[2]++; } else m.set(k, [p[0], p[1], 1]);
  }
  const out = new Float32Array(m.size * 3);
  let o = 0;
  for (const g of m.values()) { out[o++] = g[0] / g[2]; out[o++] = g[1] / g[2]; out[o++] = g[2]; }
  return out;
}
