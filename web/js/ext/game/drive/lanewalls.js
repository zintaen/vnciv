// Where a building of the data stands in a lane (a corner past the kerb, a road drawn beside its true place): the traffic is
// told of it as of a thing left in the road and goes round it where another lane is free (core/pass.js). Pure.
import { laneOff, laneW, lanesOf, openLane, pointAt } from "../../../core/graph.js";

const STEP = 2, R = 1, SIDE = 0.25, CLEAR = 1.7, NEED = 2.65, END = 24; // m: along the road; of a disc; its edge behind the wall's (pass.js keeps 0.35 more); from the middle of a lane that stays open, so that a bus in it meets none; the free width below which nobody is sent round; from a wall to the junction, at least: out (0.45 m a metre), a lorry's length, the turn's curve

/** The walls in the lanes of the roads of `graph` within `far` m of (x0, y0) → obstacles [{x, y, v: 0, r, pass: true, wall: true}]; built(x, y, r): a building within r.
 *  A lane with a wall in it is shut on its whole road (e.shut, core/graph.js openLane) while another of its direction is free: the traffic takes that one in time
 *  and stays in it through the junction. Where there is none it goes round the wall. A road where somebody would have to stop for good is left as it is, whole: less than NEED m free beside a wall, or a wall
 *  so near a junction (END m) that there is no room to steer out and back in (`left` counts those roads). */
export function laneWalls(graph, x0, y0, far, built) {
  const out = []; out.left = 0;
  for (const e of graph.edges) {
    const p = e.pts; let d = Infinity; for (let i = 0; i + 1 < p.length; i += 2) d = Math.min(d, Math.hypot(p[i] - x0, p[i + 1] - y0)); if (d > far + e.len / 2 || e.shared) continue; // (a strip shared by both ways is as wide as the houses leave: core/graph.js fitLanes)
    const w = laneW(e), half = e.oneway ? (lanesOf(e, e.oneway) * w) / 2 : 0, lo = half ? -half : -lanesOf(e, -1) * w, hi = half || lanesOf(e, 1) * w, mine = []; let shut = false;
    const no = { 1: [], "-1": [] }, dirs = e.oneway ? [e.oneway] : [1, -1], lanes = dirs.flatMap((dir) => Array.from({ length: lanesOf(e, dir) }, (_, l) => dir * laneOff(e, dir, l))); delete e.shut;
    for (let s = STEP / 2; s < e.len; s += STEP) { const [x, y, h] = pointAt(e, s, 1, 0), c = Math.cos(h), n = Math.sin(h); for (const dir of dirs) for (let l = 0; l < lanesOf(e, dir); l++) { if (no[dir].includes(l)) continue; const o = dir * laneOff(e, dir, l); if (built(x + n * o, y - c * o, 1.2)) no[dir].push(l); } }
    if (!no[1].length && !no[-1].length) continue;
    const closes = dirs.every((dir) => no[dir].length < lanesOf(e, dir)); if (closes) e.shut = no;
    const open = closes ? dirs.flatMap((dir) => Array.from({ length: lanesOf(e, dir) }, (_, l) => l).filter((l) => !no[dir].includes(l)).map((l) => dir * laneOff(e, dir, l))) : [];
    for (let s = STEP / 2; s < e.len && !shut; s += STEP) { // (the whole road, however far off its end is: the same answer from wherever one looks)
      const [x, y, h] = pointAt(e, s, 1, 0), c = Math.cos(h), n = Math.sin(h), at = (o) => [x + n * o, y - c * o]; if (!lanes.some((o) => built(...at(o), 1.2))) continue;
      let a = null, best = [0, 0]; for (let o = lo; o <= hi + 0.01; o += 0.05) { if (built(...at(o), 0.05)) a = null; else { a ??= o; if (o - a > best[1] - best[0]) best = [a, o]; } } // (the widest free part of the carriageway)
      const L = best[0] > lo + 0.2, R1 = best[1] < hi - 0.2; if (!L && !R1) continue;
      if (!closes && (best[1] - best[0] < NEED || s < END || s > e.len - END)) { shut = true; break; }
      for (const o of [L && Math.min(best[0] - SIDE, ...open.filter((q) => q > best[0]).map((q) => q - CLEAR)) - R, R1 && Math.max(best[1] + SIDE, ...open.filter((q) => q < best[1]).map((q) => q + CLEAR)) + R]) if (o !== false) { const [X, Y] = at(o); mine.push({ x: X, y: Y, v: 0, r: R, pass: true, wall: true }); }
    }
    if (shut) out.left++; else out.push(...mine);
  }
  return out;
}
