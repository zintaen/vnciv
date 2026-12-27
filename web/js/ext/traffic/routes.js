// Moving traffic geometry, pure (no DOM; flows/onroad.test.mjs checks it in node against the map as drawn).
//   seaLane    a port's sea lane, smoothed, with where it reaches the sea (inland ports sit up a river: the ship is
//              hidden on the land stretch and fades in at the water) and how far a ship may keep to each side
//   shipAt     a ship's position at time tm (out to sea, a turn, back, a rest in port), its alpha
import { polyline, atLen, P, sideRoom, clampSide, pastLastBad, ramp } from "../street/geom.js";

export const SPEED_SHIP = 14, SPEED_TRAIN = 60; // map units (0.2 km) per second, illustrative

/** Chaikin corner cutting on [[x, y], ...] → flat [x, y, ...] (keeps both ends). */
export function chaikinPairs(pts, n = 2) {
  let p = pts;
  for (let it = 0; it < n; it++) {
    const q = [p[0]];
    for (let k = 0; k < p.length - 1; k++) {
      const [x0, y0] = p[k], [x1, y1] = p[k + 1];
      q.push([0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1], [0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1]);
    }
    q.push(p[p.length - 1]);
    p = q;
  }
  return p.flat();
}

/** A port's sea lane ([[x, y], ...] from motion_routes.json) → {pl, seaFrom, room}; sea(x, y): a sea hex there. */
export function seaLane(pts, sea, R) {
  const pl = polyline(chaikinPairs(pts));
  return { pl, seaFrom: pastLastBad(pl, sea, R / 8), room: sideRoom(pl, sea, 0.8 * R, 0.3 * R) };
}

/** A stable 0..1 hash of a string and a number (load time only). */
export function hash(str, k) {
  let h = 2166136261 ^ k;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** The n ships of sea lane s (motion_routes.json; lane = seaLane(s.pts, …)): lanes of one port area share their
 *  seaward stretch, so each ship gets its own speed, phase and sideways offset (not one single file). */
export function seaShips(s, lane, n, R) {
  const out = [];
  for (let j = 0; j < n; j++) {
    const T = lane.pl.len / (SPEED_SHIP * (0.75 + 0.5 * hash(s.port, j)));
    out.push({ ...lane, T, phase: (j / n + hash(s.port, j + 9)) * 2.3, side: (hash(s.port, j + 5) - 0.5) * 1.6 * R });
  }
  return out;
}

/**
 * Ship o ({pl, seaFrom, room, T, phase, side}) at time tm (s): out to sea (0..1), a turn at sea, back (1.1..2.1), a rest
 * in port (2.1..2.3, not drawn). Position and heading of the lane into P (the side offset applied), out (true: heading
 * seaward) into S.out; returns the alpha (0: not drawn): fading at both ends of the trip and in at the water's edge.
 */
export function shipAt(o, tm, R, S) {
  const c = (((tm / o.T + o.phase) % 2.3) + 2.3) % 2.3;
  if (c > 2.1) return 0;
  const out = c <= 1.05, u = out ? Math.min(1, c) : Math.max(0, 2.1 - c), dist = u * o.pl.len;
  atLen(o.pl, dist);
  // leave the berth in line, spread out at sea (never closer to land than the lane's room allows)
  const side = clampSide(o.room, o.side * Math.max(0, Math.min(1, (dist - o.seaFrom) / (3 * R))));
  P.x -= P.dy * side; P.y += P.dx * side;
  S.out = out;
  return Math.min(1, c / 0.05, (2.1 - c) / 0.05) * (o.seaFrom > 0 ? ramp(dist, o.seaFrom, o.seaFrom + 0.6 * R) : 1);
}
