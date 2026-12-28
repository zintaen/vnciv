// Street-life geometry, pure (no DOM; geom.test.mjs checks it in node against the real infrastructure.json).
//
// loadRoads(app) → infrastructure.json with its mapped lines (road_lines.json), the one geometry of the roads and rails:
// the road and rail layers draw it (render/art/improvements.js prepareNetwork) and everything that moves along a road
// or a rail follows it (roadLines, infra.lines.trains).
import { hash2 } from "../../core/util.js";
import { ROAD_MIN_RPX, MAJOR_MIN_RPX } from "../../render/art/improvements.js";
export { hash2 };

/** Is the road of class cls drawn at hex radius Rpx (the Roads switch `on`)? No vehicle where its road is not. */
export const roadDrawn = (on, cls, Rpx) => on !== false && Rpx >= (cls ? MAJOR_MIN_RPX : ROAD_MIN_RPX);
/** Polyline from flat [x, y, ...]: {xy, cum, len, n, x0, y0, x1, y1}. */
export function polyline(flat) {
  const n = flat.length >> 1, xy = Float32Array.from(flat), cum = new Float32Array(n);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < n; k++) {
    const x = xy[2 * k], y = xy[2 * k + 1];
    if (k) cum[k] = cum[k - 1] + Math.hypot(x - xy[2 * k - 2], y - xy[2 * k - 1]);
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return { xy, cum, len: cum[n - 1] || 0, n, x0, y0, x1, y1 };
}

/** infra (infrastructure.json) with doc's (road_lines.json) lines decoded once: infra.lines = {roads: [polyline with cls
 *  0 expressway | 1 national road, ql1], rail: [polyline with cls 0 main | 1 branch], trains: {route id: polyline}}. */
export function withLines(infra, doc) {
  if (!infra || infra.lines || !doc) return infra;
  const line = (a, from) => { // (steps of 1/q map unit from the point before)
    const f = new Float32Array(a.length - from);
    for (let k = from, x = 0, y = 0; k < a.length; k += 2) { x += a[k]; y += a[k + 1]; f[k - from] = x / doc.q; f[k - from + 1] = y / doc.q; }
    return polyline(f);
  };
  infra.lines = {
    roads: doc.roads.map((a) => Object.assign(line(a, 2), { cls: a[0], ql1: a[1] === 1 })),
    rail: doc.rail.map((a) => Object.assign(line(a, 1), { cls: a[0] })),
    trains: Object.fromEntries(Object.entries(doc.trains).map(([id, a]) => [id, line(a, 0)])),
  };
  // the mapped bridges and tunnels of those lines: with infrastructure.json's, where a road or a rail runs over water
  infra.bridges = (infra.bridges || []).concat((doc.bridges || []).flatMap((a) => {
    const { xy, n } = line(a, 0);
    return Array.from({ length: n - 1 }, (_, k) => [...xy.subarray(2 * k, 2 * k + 4)]);
  }));
  return infra;
}
export const loadRoads = (app) => Promise.all(["infrastructure", "road_lines"].map((n) => app.loadData(n))).then(([i, d]) => withLines(i, d));
/** The road lines of one class (none before the lines are in). */
export const roadLines = (infra, cls) => (infra?.lines?.roads || []).filter((l) => l.cls === cls);

// Scratch output of atLen (no arrays per call): position and unit heading.
export const P = { x: 0, y: 0, dx: 1, dy: 0, i: 0, f: 0 };
/** Point at arc length s along polyline pl (clamped), into P (i: the segment's first vertex, f: 0..1 along it). */
export function atLen(pl, s) {
  const { xy, cum, n } = pl;
  if (s < 0) s = 0; else if (s > pl.len) s = pl.len;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
  const L = cum[hi] - cum[lo] || 1, u = (s - cum[lo]) / L;
  const x0 = xy[2 * lo], y0 = xy[2 * lo + 1], x1 = xy[2 * hi], y1 = xy[2 * hi + 1];
  P.x = x0 + (x1 - x0) * u; P.y = y0 + (y1 - y0) * u; P.dx = (x1 - x0) / L; P.dy = (y1 - y0) / L; P.i = lo; P.f = u;
  return P;
}


// --- staying on the drawn water (flows, traffic, street: checked by flows/onroad.test.mjs) ---------------------------

/**
 * How far a craft may sit to each side of polyline pl at each vertex and still be where ok(x, y) holds (sea, say),
 * with `margin` more beyond it for the hull: {pos, neg} Float32Arrays (map units, ≤ max), pos for the side offset
 * (−dy, dx)·side > 0 as the movers use it. The room changes by at most `slope` per unit of length along the line, so
 * a craft squeezed by a headland eases in and out instead of jumping sideways.
 */
export function sideRoom(pl, ok, max, margin, slope = 0.5, steps = 8) {
  const { n, xy, cum } = pl, pos = new Float32Array(n), neg = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1);
    let dx = xy[2 * b] - xy[2 * a], dy = xy[2 * b + 1] - xy[2 * a + 1];
    const L = Math.hypot(dx, dy) || 1, x = xy[2 * k], y = xy[2 * k + 1];
    dx /= L; dy /= L;
    for (let sg = 1; sg >= -1; sg -= 2) {
      let m = 0;
      for (let q = 1; q <= steps; q++) {
        const d = (max * q) / steps, e = sg * (d + margin);
        if (!ok(x - dy * sg * d, y + dx * sg * d) || !ok(x - dy * e, y + dx * e)) break;
        m = d;
      }
      (sg > 0 ? pos : neg)[k] = m;
    }
  }
  for (const r of [pos, neg]) { // limit the slope both ways
    for (let k = 1; k < n; k++) r[k] = Math.min(r[k], r[k - 1] + slope * (cum[k] - cum[k - 1]));
    for (let k = n - 2; k >= 0; k--) r[k] = Math.min(r[k], r[k + 1] + slope * (cum[k + 1] - cum[k]));
  }
  return { pos, neg };
}

/** A side offset clamped to the room at the last atLen() point (P.i): sign kept, size ≤ the room there. */
export function clampSide(room, side) {
  const r = side >= 0 ? room.pos : room.neg, k = P.i, m = Math.min(r[k], r[Math.min(k + 1, r.length - 1)]);
  return side >= 0 ? Math.min(side, m) : Math.max(side, -m);
}

/** Arc length just past the last place along pl where ok(x, y) fails (0 if it never does), sampled every `step`. */
export function pastLastBad(pl, ok, step) {
  let last = -1;
  for (let s = 0; s <= pl.len; s += step) { atLen(pl, s); if (!ok(P.x, P.y)) last = s; }
  return last < 0 ? 0 : Math.min(pl.len, last + step);
}

/** smoothstep: 0 below a, 1 above b. */
export const ramp = (v, a, b) => { const u = Math.max(0, Math.min(1, (v - a) / (b - a))); return u * u * (3 - 2 * u); };

/**
 * A mover going up and down polyline pl, turning at the ends (a chain ends at a junction or a dead end: it never jumps
 * back to the start): c0 its start (0..2, past 1 = on the way back), v its speed (units/s), side its offset to the right
 * of its heading, easing to the centre line near the ends where it turns. Position and heading into P.
 */
export function moverAt(pl, c0, v, tm, side, R) {
  let c = (c0 + (v * tm) / pl.len) % 2;
  if (c < 0) c += 2;
  const fwd = c < 1, s = (fwd ? c : 2 - c) * pl.len;
  atLen(pl, s);
  if (!fwd) { P.dx = -P.dx; P.dy = -P.dy; }
  const sd = side * Math.min(1, Math.min(s, pl.len - s) / (0.4 * R));
  P.x -= P.dy * sd; P.y += P.dx * sd;
}

/** River drawing (render/art/water.js drawRivers): the width at the mouth in css px of a river of `rank` at scale s. */
export const mouthPx = (rank, s, Rpx) => Math.min(Math.max(0.8, (10 - rank) * 0.24 * Math.sqrt(s / 0.25)), Rpx * 0.3);
/** Per vertex of river polyline pl, its drawn width as a fraction of the mouth's (tapering towards the source; the
 *  source is the higher end, height(x, y) → m or null, as drawRivers orients world.json's rivers). */
export function riverFrac(pl, height) {
  const { n, xy, cum, len } = pl, fr = new Float32Array(n);
  const h0 = height(xy[0], xy[1]), h1 = height(xy[2 * n - 2], xy[2 * n - 1]);
  const rev = h0 != null && h1 != null && h0 < h1, taper = Math.min(1, len / 450);
  for (let k = 0; k < n; k++) {
    const fromSrc = rev ? len - cum[k] : cum[k];
    fr[k] = 1 - taper * (1 - (0.32 + 0.68 * Math.sqrt(len ? fromSrc / len : 1)));
  }
  return fr;
}
