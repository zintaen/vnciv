// Street-life geometry, pure (no DOM; geom.test.mjs checks it in node against the real infrastructure.json).
//
// chainRoads(grid, links, cls) turns infrastructure.json road links of one class into continuous polylines that follow
// the road layer's own drawing (render/art/improvements.js buildPieces): inside a hex with exactly two links of that
// class the road is a quadratic curve from one edge midpoint through the centre to the other; anywhere else (a
// junction, a dead end) straight spokes from the centre to the edge midpoints. A chain runs from a junction or end
// cell through two-link cells to the next junction or end (closed loops become one chain too), so a bike rides across
// many hexes without popping at every hex edge.
import { hash2 } from "../../core/util.js";
import { ROAD_MIN_RPX, MAJOR_MIN_RPX, bridgeSnap } from "../../render/art/improvements.js";
export { hash2 };

/** Is the road of class cls drawn at hex radius Rpx (the Roads switch `on`)? No vehicle where its road is not. */
export const roadDrawn = (on, cls, Rpx) => on !== false && Rpx >= (cls ? MAJOR_MIN_RPX : ROAD_MIN_RPX);
const H = Math.sqrt(3) / 2; // edge-midpoint distance in hex radii
const DC = [0, 1, 2, 3, 4, 5].map((d) => Math.cos((d * Math.PI) / 3));
const DS = [0, 1, 2, 3, 4, 5].map((d) => Math.sin((d * Math.PI) / 3));

function dirTo(grid, a, b) {
  for (let d = 0; d < 6; d++) if (grid.neighbour(a, d) === b) return d;
  return -1;
}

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

const chainMemo = new WeakMap();
export function chainRoads(grid, links, cls, bridges = null) {
  let m = chainMemo.get(links);
  if (!m) chainMemo.set(links, (m = new Map()));
  const k = `${cls}${bridges ? "b" : ""}`;
  if (!m.has(k)) m.set(k, chainRoads1(grid, links, cls, bridgeSnap(grid.R, bridges)));
  return m.get(k);
}
// (bridges: infrastructure.json's; a chain is moved onto a mapped bridge it runs along as the road layer draws it,
// render/art/improvements.js bridgeSnap: each piece of the hex road snapped along its own chord, finely sampled there)
function chainRoads1(grid, links, cls, snap) {
  const R = grid.R;
  const dirs = new Map(); // cell → [directions of its links of this class]
  for (const [a, b, c] of links) {
    if (c !== cls) continue;
    const d = dirTo(grid, a, b);
    if (d < 0) continue;
    (dirs.get(a) || dirs.set(a, []).get(a)).push(d);
    (dirs.get(b) || dirs.set(b, []).get(b)).push((d + 3) % 6);
  }
  const used = new Set(); // "cell,d" for both ends of a walked link
  const mark = (i, d) => { used.add(`${i},${d}`); used.add(`${grid.neighbour(i, d)},${(d + 3) % 6}`); };
  const out = [];
  // Walk from cell i out along direction d until a non-through cell (or back to the start of a loop).
  function walk(i, d, startCentre) {
    const pts = [];
    const put = (x, y, dx, dy) => { const q = snap?.(x, y, dx, dy); if (q) pts.push(q[0], q[1]); else pts.push(x, y); };
    const fine = (c) => !!snap?.near(grid.cx(c), grid.cy(c));
    // a spoke between a centre and an edge midpoint (from → to), its own end excluded
    const spoke = (c, dd, outward) => {
      const cx = grid.cx(c), cy = grid.cy(c), ex = cx + R * H * DC[dd], ey = cy + R * H * DS[dd], dx = outward ? ex - cx : cx - ex, dy = outward ? ey - cy : cy - ey;
      const [x0, y0] = outward ? [cx, cy] : [ex, ey], m = fine(c) ? 12 : 1;
      for (let k = 0; k < m; k++) put(x0 + (dx * k) / m, y0 + (dy * k) / m, dx, dy);
    };
    if (startCentre) spoke(i, d, true);
    const first = `${i},${d}`;
    for (;;) {
      mark(i, d);
      const j = grid.neighbour(i, d), din = (d + 3) % 6, list = dirs.get(j);
      if (!list || list.length !== 2) { spoke(j, din, false); const cx = grid.cx(j), cy = grid.cy(j); put(cx, cy, -R * H * DC[din], -R * H * DS[din]); break; } // a junction or an end: its centre
      const dout = list[0] === din ? list[1] : list[0];
      // the through curve: e_in → (control: centre) → e_out, sampled at u = .25 .5 .75 (finely near a mapped bridge)
      const ax = grid.cx(j) + R * H * DC[din], ay = grid.cy(j) + R * H * DS[din];
      const bx = grid.cx(j) + R * H * DC[dout], by = grid.cy(j) + R * H * DS[dout], cx = grid.cx(j), cy = grid.cy(j);
      if (used.has(`${j},${dout}`) && `${j},${dout}` !== first) { put(ax, ay, bx - ax, by - ay); put(bx, by, bx - ax, by - ay); break; }
      const us = fine(j) ? Array.from({ length: 12 }, (_, k) => k / 12) : [0, 0.25, 0.5, 0.75];
      for (const u of us) {
        const a = 1 - u;
        put(a * a * ax + 2 * a * u * cx + u * u * bx, a * a * ay + 2 * a * u * cy + u * u * by, bx - ax, by - ay);
      }
      i = j; d = dout;
      if (`${i},${d}` === first || used.has(`${i},${d}`)) { put(bx, by, bx - ax, by - ay); break; }
    }
    return pts;
  }
  for (const [i, list] of dirs) {
    if (list.length === 2) continue;
    for (const d of list) if (!used.has(`${i},${d}`)) out.push(polyline(walk(i, d, true)));
  }
  for (const [i, list] of dirs) { // loops made only of through cells
    for (const d of list) if (!used.has(`${i},${d}`)) out.push(polyline(walk(i, d, false)));
  }
  return out;
}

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
