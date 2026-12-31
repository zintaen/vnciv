// The stop lines and lane arrows that street photos show (world/road_surface.js), put on the drawn street they belong to: on the side
// that drives there, an arrow in the middle of its lane. Pure: node-tested by lane_marks.test.mjs.
import { crossHalf } from "../../../core/space.js";
import { roadAt } from "./heads.js";

/** The arrow of marking 9.3 behind each kind number of the road-surface files, from 4 on. */
export const ARROWS = ["straight", "left", "right", "straight_left", "straight_right", "left_right", "uturn"];

/** seen [[kind, x, y]], grid (core/space.js segGrid of fitted rows), lanes(row) → [along it, against it, one-way ±1 | 0], crossings
 *  (heads.js crossingSpots) → {arrows: [{x, y, ux, uy (travel), kind, cls, lane (0 = by the road's middle), of}],
 *  stops: [{x, y (the road's middle), ux, uy, w, full, line: true}] for geom.js zebraBands: those no crossing's own stop line stands for}. */
export function seenMarks(seen, grid, lanes, crossings = []) {
  const { across } = roadAt(grid);
  const arrows = [], stops = [], had = new Map();
  for (const [k, x, y] of seen) {
    if (k < 3) continue;
    const n = grid.nearest(x, y, 4), r = n?.row; if (!r || r[0] > 4 || r.soft || n.d > n.hw) continue;
    const dx = r[n.i + 2] - r[n.i], dy = r[n.i + 3] - r[n.i + 1], L = Math.hypot(dx, dy); if (!L) continue;
    const ux = dx / L, uy = dy / L, px = r[n.i] + dx * n.t, py = r[n.i + 1] + dy * n.t, o = (y - py) * ux - (x - px) * uy; // (o: m to the row's left)
    const [f, b, one] = lanes(r), W = 2 * n.hw, way = one || (o < 0 ? 1 : -1), of = one ? f + b : way > 0 ? f : b; if (!of || across(px, py, ux, uy) < 1) continue; // (not out in a junction)
    if (k === 3) {
      if (one ? Math.abs(o) > n.hw * 0.8 : W < 5) continue;
      if (crossings.concat(stops).some((z) => Math.abs((z.x - px) * ux + (z.y - py) * uy) < 9 && Math.abs((z.x - px) * uy - (z.y - py) * ux) < n.hw && Math.abs(z.ux * ux + z.uy * uy) > 0.8 && (z.line ? z.ux * ux * way + z.uy * uy * way > 0 : true))) continue;
      stops.push({ x: px, y: py, ux: ux * way, uy: uy * way, w: W, stops: [1], full: !!one, cls: r[0], line: true, src: "seen" }); continue;
    }
    // lanes from the row's left edge: those against it (b), then those along it (f); on a one-way street all of them
    const j = Math.max(0, Math.min(f + b - 1, Math.floor((n.hw - o) / (W / (f + b))))), lane = one ? (way > 0 ? j : of - 1 - j) : Math.max(0, Math.min(of - 1, way > 0 ? j - b : b - 1 - j));
    const at = one ? j : way > 0 ? b + lane : b - 1 - lane, c = n.hw - (at + 0.5) * (W / (f + b)), len = r[0] < 2 ? 6 : 3;
    // (a photo's place is a few metres off: an arrow on a crossing's stripes or its stop line goes along its lane to the nearer clear side, not out into the junction)
    const z = crossings.find((q) => !q.line && Math.abs(q.ux * ux + q.uy * uy) > 0.8 && Math.abs((q.x - px) * uy - (q.y - py) * ux) < n.hw && Math.abs((px - q.x) * ux + (py - q.y) * uy) < crossHalf(q) + len / 2 + 2.2), s0 = z && (px - z.x) * ux + (py - z.y) * uy;
    const to = !z ? 0 : [-way, way].map((d) => d * (crossHalf(z) + len / 2 + (d === -way ? 2.2 : 0.5)) - s0).filter((m) => across(px + ux * m, py + uy * m, ux, uy) >= 1).sort((i, k) => Math.abs(i) - Math.abs(k))[0]; if (to == null) continue;
    const go = z && Math.sign(s0) === way && Math.abs(s0) >= crossHalf(z) + len / 2 + 0.5 ? 0 : to, X = px - uy * c + ux * go, Y = py + ux * c + uy * go, key = `${Math.floor(X / 8)},${Math.floor(Y / 8)}`;
    let twice = false; for (let i = -1; i <= 1; i++) for (let m = -1; m <= 1; m++) for (const q of had.get(`${Math.floor(X / 8) + i},${Math.floor(Y / 8) + m}`) || []) if (Math.hypot(q.x - X, q.y - Y) < (q.lane === lane ? 8 : 1.6)) twice = true;
    if (twice) continue; // (one arrow seen twice, or two in one lane's width: the newest, which comes first)
    const a = { x: X, y: Y, ux: ux * way, uy: uy * way, kind: ARROWS[k - 4], cls: r[0], lane, of }; arrows.push(a); (had.get(key) || had.set(key, []).get(key)).push(a);
  }
  return { arrows, stops };
}
