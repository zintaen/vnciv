// Flows: pure helpers (no DOM; model.test.mjs checks them in node, onroad.test.mjs checks the craft against the map).
import { atLen, P, sideRoom, clampSide, pastLastBad, ramp, hash2 } from "../street/geom.js";

/** Vietnam local hour (UTC+7, 0..24) of a UTC time in ms. */
import { vnHour } from "../../core/clock.js";
export { vnHour };

const bump = (h, c, w) => Math.exp(-(((h - c) / w) ** 2));
/** Illustrative road traffic by local hour, 0.35 (small hours: thinner, never empty) … 1 (the 7:00 and 17:30 rush
 *  hours), busy through the evening (18–21 h: going out, eating out) and thinning after 22 h. Not traffic data. */
export function rhythm(h) {
  const day = Math.min(1, Math.max(0, (h - 5) / 1.5)) * Math.min(1, Math.max(0, (24.5 - h) / 3)); // 5:00–6:30 up, 21:30–0:30 down
  return 0.35 + 0.65 * Math.max(bump(h, 7.25, 1.1), bump(h, 17.5, 1.4), 0.9 * bump(h, 19.5, 1.7), 0.62 * day);
}

/** The road traffic level at hour h on day `day` (core/life.js dayOf): the rhythm, quieter over Tết (the first three lunar
 *  days: cities empty out, illustrative) and busier on the run-up to it (lunar 12/20 on: shopping, going home). */
export const roadLevel = (h, day) => rhythm(h) * (day?.tet ? 0.55 : day?.tetRun ? 1.15 : 1);

/** Road chain tier 0 (sparse) … 2 (dense) from the mean population-density brightness along it (0..1). */
export const tierOf = (dens) => (dens >= 0.62 ? 2 : dens >= 0.45 ? 1 : 0);

/**
 * Where a fishing boat is, from the sun at its harbour (illustrative schedule: out as the sun sets, fishing through
 * the night, home at dawn). elev: solar elevation (degrees); rising: the sun is climbing (after solar midnight);
 * j: the boat's jitter in degrees (−3 … 3) so a fleet does not move as one.
 * Returns u (0 = in the harbour … 1 = on the fishing ground) into out.u, the lamp (0..1) into out.lamp and how far the
 * boat drifts round its ground (0..1: grows from its arrival, so it does not jump off the path's end) into out.drift.
 */
export function fishPhase(elev, rising, j, out = { u: 0, lamp: 0, drift: 0 }) {
  const e = elev + j;
  let u;
  if (!rising) u = e > 8 ? 0 : e <= -6 ? 1 : (8 - e) / 14; // evening: out between +8° and −6°
  else u = e < -10 ? 1 : e >= 4 ? 0 : (4 - e) / 14; // morning: home between −10° and +4°
  out.u = u;
  out.drift = Math.min(1, Math.max(0, ((rising ? -10 : -6) - e) / 6));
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

// --- craft on the water (sea(x, y): a sea hex there; R: the hex radius) ----------------------------------------------

/** How far the coastal ships may keep to each side of the lane (sideRoom: off the coast by a hull's margin). */
export const laneRoom = (lane, sea, R) => sideRoom(lane, sea, 0.7 * R, 0.3 * R);

/** The coastal ships: spread along the lane, half each way, each its own speed and side (illustrative). */
export function coastalShips(lane, R) {
  const n = Math.max(4, Math.round(lane.len / 450)), out = [];
  for (let j = 0; j < n; j++) {
    out.push({ dir: j % 2 ? -1 : 1, phase: (j + hash2(j, 3)) / n, speed: 0.8 + 0.4 * hash2(j, 5), side: (hash2(j, 7) - 0.5) * 1.4 * R });
  }
  return out;
}

/** Coastal ship o ({phase, speed, dir, side}) at time tm on the lane: position into P (heading o.dir·P.dx/dy), alpha
 *  (fades over the lane's first and last 2%, where a ship hands over to the next one). */
export function shipAt(lane, room, o, tm, speed) {
  let u = (o.phase + (tm * speed * o.speed) / lane.len) % 1;
  const a = Math.min(1, u / 0.02, (1 - u) / 0.02);
  if (o.dir < 0) u = 1 - u;
  atLen(lane, u * lane.len);
  const side = clampSide(room, o.side);
  P.x -= P.dy * side; P.y += P.dx * side;
  return a;
}

/** Barge o ({pl, T, phase}) at time tm: up and down its stretch of the drawn river (turning at the ends), heading into
 *  P (already reversed on the way back); returns the alpha (dimmer as it turns). */
export function bargeAt(o, tm, R) {
  const pl = o.pl, c = (tm / o.T + o.phase) % 2, fwd = c < 1, u = fwd ? c : 2 - c;
  atLen(pl, u * pl.len);
  if (!fwd) { P.dx = -P.dx; P.dy = -P.dy; }
  return Math.min(1, (Math.min(u, 1 - u) * pl.len) / (4 * R) + 0.15);
}

/** A fishing path (polyline from the harbour): s0 where it reaches the sea for good, moor where its boats moor (the
 *  first water when the harbour's hex is land and the sea is close, else at the harbour). */
export function fishPath(pl, sea, R) {
  const s0 = pastLastBad(pl, sea, R / 8);
  return { pl, s0, moor: s0 <= 1.5 * R ? s0 : 0 };
}

/**
 * Fishing boat b ({k, j, ph}) of path fp (fishPath) at time tm, the sun at elev (degrees, rising or not): moored in a row
 * off the quay, out along the path, drifting round its ground with the lamps on, home again. Position and heading into
 * P, its state (0 moored, 1 out, 2 fishing, 3 home) into b.state, FP as fishPhase; returns the alpha (a harbour more
 * than a hex and a half from the sea: the boat fades out on leaving the quay and back in where the path meets the sea).
 */
export function fishAt(fp, b, elev, rising, tm, R, FP) {
  fishPhase(elev, rising, b.j, FP);
  const { pl, s0, moor } = fp, u = FP.u, m0 = Math.min(pl.len, moor + (0.25 + 0.18 * b.k) * R);
  if (u <= 0) {
    atLen(pl, m0);
    P.dx = -P.dx; P.dy = -P.dy; // (bow to the sea, riding at its mooring: it bobs on the spot, models.js cueOf; no slide sideways)
    b.state = 0;
    return 1;
  }
  const s = m0 + u * (pl.len - m0);
  atLen(pl, s);
  if (u >= 1 || FP.drift > 0) { // on the ground: a slow circle, its radius growing from the path's end
    const ang = tm * 0.05 + b.ph, r = 0.5 * R * FP.drift;
    P.x += (Math.cos(ang) - 1) * r; P.y += Math.sin(ang) * r;
    // (bow along its round: turned from the path's way onto the circle's as the circle opens, no snap)
    const k = Math.min(1, r / (0.05 * R)), hx = P.dx + (-Math.sin(ang) - P.dx) * k, hy = P.dy + (Math.cos(ang) - P.dy) * k, hl = Math.hypot(hx, hy) || 1;
    P.dx = hx / hl; P.dy = hy / hl;
    b.state = 2;
  } else {
    if (rising) { P.dx = -P.dx; P.dy = -P.dy; }
    b.state = rising ? 3 : 1;
  }
  // (the path's length so far is at least the distance from the harbour: gone before it is a hex away)
  return s0 > m0 ? Math.max(1 - ramp(s, m0, Math.max(R, m0 + 0.2 * R)), ramp(s, s0, s0 + 0.6 * R)) : 1;
}
