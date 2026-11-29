// Flows: pure helpers (no DOM; model.test.mjs checks them in node).

/** Vietnam local hour (UTC+7, 0..24) of a UTC time in ms. */
export const vnHour = (ms) => (((ms / 3.6e6 + 7) % 24) + 24) % 24;

const bump = (h, c, w) => Math.exp(-(((h - c) / w) ** 2));
/** Illustrative road traffic by local hour, 0.3 (small hours) … 1 (the 7:00 and 17:30 rush hours). Not traffic data. */
export function rhythm(h) {
  const day = Math.min(1, Math.max(0, (h - 5) / 1.5)) * Math.min(1, Math.max(0, (23 - h) / 2)); // 5:00–6:30 up, 21–23 down
  return 0.3 + 0.7 * Math.max(bump(h, 7.25, 1.1), bump(h, 17.5, 1.4), 0.62 * day);
}

/** Road chain tier 0 (sparse) … 2 (dense) from the mean population-density brightness along it (0..1). */
export const tierOf = (dens) => (dens >= 0.62 ? 2 : dens >= 0.45 ? 1 : 0);

/**
 * Where a fishing boat is, from the sun at its harbour (illustrative schedule: out as the sun sets, fishing through
 * the night, home at dawn). elev: solar elevation (degrees); rising: the sun is climbing (after solar midnight);
 * j: the boat's jitter in degrees (−3 … 3) so a fleet does not move as one.
 * Returns u (0 = in the harbour … 1 = on the fishing ground) into out.u and the lamp (0..1) into out.lamp.
 */
export function fishPhase(elev, rising, j, out = { u: 0, lamp: 0 }) {
  const e = elev + j;
  let u;
  if (!rising) u = e > 8 ? 0 : e <= -6 ? 1 : (8 - e) / 14; // evening: out between +8° and −6°
  else u = e < -10 ? 1 : e >= 4 ? 0 : (4 - e) / 14; // morning: home between −10° and +4°
  out.u = u;
  out.lamp = u > 0 ? Math.min(1, Math.max(0, -e / 6)) : 0; // squid lamps once the sun is down
  return out;
}

/** Chaikin corner cutting on a flat [x, y, ...] polyline (keeps both ends). */
export function chaikin(flat, n = 2) {
  let p = flat;
  for (let it = 0; it < n; it++) {
    if (p.length < 6) return p;
    const q = [p[0], p[1]];
    for (let k = 0; k + 3 < p.length; k += 2) {
      const x0 = p[k], y0 = p[k + 1], x1 = p[k + 2], y1 = p[k + 3];
      q.push(0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1, 0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1);
    }
    q.push(p[p.length - 2], p[p.length - 1]);
    p = q;
  }
  return p;
}
