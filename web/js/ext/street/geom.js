// Street-life geometry, pure (no DOM; geom.test.mjs checks it in node against the real infrastructure.json).
//
// chainRoads(grid, links, cls) turns infrastructure.json road links of one class into continuous polylines that follow
// the road layer's own drawing (render/art/improvements.js buildPieces): inside a hex with exactly two links of that
// class the road is a quadratic curve from one edge midpoint through the centre to the other; anywhere else (a
// junction, a dead end) straight spokes from the centre to the edge midpoints. A chain runs from a junction or end
// cell through two-link cells to the next junction or end (closed loops become one chain too), so a bike rides across
// many hexes without popping at every hex edge.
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

export function chainRoads(grid, links, cls) {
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
  const edge = (i, d, out) => out.push(grid.cx(i) + R * H * DC[d], grid.cy(i) + R * H * DS[d]);
  const out = [];
  // Walk from cell i out along direction d until a non-through cell (or back to the start of a loop).
  function walk(i, d, startCentre) {
    const pts = [];
    if (startCentre) pts.push(grid.cx(i), grid.cy(i));
    const first = `${i},${d}`;
    for (;;) {
      mark(i, d);
      edge(i, d, pts);
      const j = grid.neighbour(i, d), din = (d + 3) % 6, list = dirs.get(j);
      if (!list || list.length !== 2) { pts.push(grid.cx(j), grid.cy(j)); break; } // a junction or an end: its centre
      const dout = list[0] === din ? list[1] : list[0];
      if (used.has(`${j},${dout}`) && `${j},${dout}` !== first) { edge(j, dout, pts); break; }
      // the through curve: e_in → (control: centre) → e_out, sampled at u = .25 .5 .75
      const ax = grid.cx(j) + R * H * DC[din], ay = grid.cy(j) + R * H * DS[din];
      const bx = grid.cx(j) + R * H * DC[dout], by = grid.cy(j) + R * H * DS[dout], cx = grid.cx(j), cy = grid.cy(j);
      for (const u of [0.25, 0.5, 0.75]) {
        const a = 1 - u;
        pts.push(a * a * ax + 2 * a * u * cx + u * u * bx, a * a * ay + 2 * a * u * cy + u * u * by);
      }
      i = j; d = dout;
      if (`${i},${d}` === first || used.has(`${i},${d}`)) { edge(i, d, pts); break; }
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
export const P = { x: 0, y: 0, dx: 1, dy: 0 };
/** Point at arc length s along polyline pl (clamped), into P. */
export function atLen(pl, s) {
  const { xy, cum, n } = pl;
  if (s < 0) s = 0; else if (s > pl.len) s = pl.len;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
  const L = cum[hi] - cum[lo] || 1, u = (s - cum[lo]) / L;
  const x0 = xy[2 * lo], y0 = xy[2 * lo + 1], x1 = xy[2 * hi], y1 = xy[2 * hi + 1];
  P.x = x0 + (x1 - x0) * u; P.y = y0 + (y1 - y0) * u; P.dx = (x1 - x0) / L; P.dy = (y1 - y0) / L;
  return P;
}

/** A stable 0..1 hash of two integers. */
export function hash2(a, b) {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}
