// Where a building of the data stands in a lane (a corner past the kerb, a road drawn beside its true place): the traffic is
// told of it as of a thing left in the road and goes round it where another lane is free (core/pass.js). Pure.
import { laneOff, laneW, lanesOf, openLane, pointAt } from "../../../core/graph.js";

const STEP = 2, R = 1, SIDE = 0.25, CLEAR = 1.51, NEED = 2.65, END = 24, TAKE = 40; // m: along the road; of a disc; its edge behind the wall's (pass.js keeps 0.35 more); from the middle of a lane that stays open, so that a bus in it meets none (not more: a wall may stand 1.2 m from there, and who goes round something there comes 0.25 m near the disc); the free width below which nobody is sent round; from a wall to the junction, at least: out (0.45 m a metre), a lorry's length, the turn's curve; what a coach needs to change its lane

/** The walls in the lanes of the roads of `graph` within `far` m of (x0, y0) → obstacles [{x, y, v: 0, r, pass: true, wall: true}]; built(x, y, r): a building within r.
 *  A lane with a wall in it is shut on its whole road (e.shut, core/graph.js openLane) while another of its direction is free: the traffic takes that one in time
 *  and stays in it through the junction. Where there is none it goes round the wall, and only a lane with a wall near a junction is shut. A road where somebody would have to stop for good is left as it is, whole: less than NEED m free beside a wall, or a wall
 *  so near a junction (END m) that there is no room to steer out and back in (`left` counts those roads). */
export function laneWalls(graph, x0, y0, far, built) {
  const out = [], told = []; out.left = 0; for (const e of graph.edges) delete e.shut;
  for (const e of graph.edges) {
    const p = e.pts; let d = Infinity; for (let i = 0; i + 1 < p.length; i += 2) d = Math.min(d, Math.hypot(p[i] - x0, p[i + 1] - y0)); if (d > far + e.len / 2 || e.shared) continue; // (a strip shared by both ways is as wide as the houses leave: core/graph.js fitLanes)
    const w = laneW(e), half = e.oneway ? (lanesOf(e, e.oneway) * w) / 2 : 0, lo = half ? -half : -lanesOf(e, -1) * w, hi = half || lanesOf(e, 1) * w, mine = []; let shut = false;
    const no = { 1: [], "-1": [] }, ends = { 1: [], "-1": [] }, dirs = e.oneway ? [e.oneway] : [1, -1], lanes = dirs.flatMap((dir) => Array.from({ length: lanesOf(e, dir) }, (_, l) => dir * laneOff(e, dir, l)));
    for (let s = STEP / 2; s < e.len; s += STEP) { const [x, y, h] = pointAt(e, s, 1, 0), c = Math.cos(h), n = Math.sin(h); for (const dir of dirs) for (let l = 0; l < lanesOf(e, dir); l++) { const by = s < END || s > e.len - END ? ends : no; if (by[dir].includes(l)) continue; const o = dir * laneOff(e, dir, l); if (built(x + n * o, y - c * o, 1.2)) { by[dir].push(l); if (!no[dir].includes(l)) no[dir].push(l); } } }
    // a corner on the carriageway beside the lanes, not in one: it shuts nothing, but who goes round something there uses the whole width
    const mid = (lo + hi) / 2, wide = (hi - lo) / 2;
    for (let s = 0.5; s < e.len; s += 1) { const [x, y, h] = pointAt(e, s, 1, 0), c = Math.cos(h), n = Math.sin(h), at = (o) => [x + n * o, y - c * o]; if (!built(...at(mid), wide + 0.5) || lanes.some((o) => built(...at(o), 1.2))) continue;
      for (const [k, from, to] of [[-1, Math.min(...lanes), lo], [1, Math.max(...lanes), hi]]) for (let d = 0.7; d <= (to - from) * k - 0.5; d += 0.1) if (built(...at(from + k * d), 0.5)) { const [X, Y] = at(from + k * (Math.max(d + 0.5, CLEAR) + R)); out.push({ x: X, y: Y, v: 0, r: R, pass: true, wall: true }); break; } }
    if (!no[1].length && !no[-1].length) continue;
    const closes = dirs.every((dir) => no[dir].length < lanesOf(e, dir)); const some = !closes && (ends[1].length || ends[-1].length) && dirs.every((dir) => ends[dir].length < lanesOf(e, dir)); // (each lane has a wall, but not all of them near a junction: those that have it there are shut, the others are gone round as they come)
    if (closes) e.shut = no; else if (some) e.shut = ends;
    const free = (no) => dirs.flatMap((dir) => Array.from({ length: lanesOf(e, dir) }, (_, l) => l).filter((l) => !no[dir].includes(l)).map((l) => dir * laneOff(e, dir, l))), opened = closes ? free(no) : [], atEnds = some ? free(ends) : [];
    for (let s = STEP / 2; s < e.len && !shut; s += STEP) { // (the whole road, however far off its end is: the same answer from wherever one looks)
      const near = s < END || s > e.len - END, open = some && near ? atEnds : opened, [x, y, h] = pointAt(e, s, 1, 0), c = Math.cos(h), n = Math.sin(h), at = (o) => [x + n * o, y - c * o]; if (!lanes.some((o) => built(...at(o), 1.2))) continue;
      let a = null, best = [0, 0]; for (let o = lo; o <= hi + 0.01; o += 0.05) { if (built(...at(o), 0.05)) a = null; else { a ??= o; if (o - a > best[1] - best[0]) best = [a, o]; } } // (the widest free part of the carriageway)
      const L = best[0] > lo + 0.2, R1 = best[1] < hi - 0.2; if (!L && !R1) continue;
      if (!closes && !(some && near) && (best[1] - best[0] < NEED || near)) { shut = true; break; }
      for (const o of [L && Math.min(best[0] - SIDE, ...open.filter((q) => q > best[0]).map((q) => q - CLEAR)) - R, R1 && Math.max(best[1] + SIDE, ...open.filter((q) => q < best[1]).map((q) => q + CLEAR)) + R]) if (o !== false) { const [X, Y] = at(o); mine.push({ x: X, y: Y, v: 0, r: R, pass: true, wall: true }); }
    }
    if (shut) { out.left++; if (some) delete e.shut; } else { if (e.shut && mine.length) told.push([e, mine[0]]); out.push(...mine); } // (the traffic runs in a worker, on a road graph of its own: it learns of the shut lanes with the marks, core/traffic.js)
  }
  // who comes straight on into a road with a lane shut is in the open one before the junction: a coach that changed lanes over it had its tail across both and its corner in the signs beside it
  const say = (e) => ({ id: e.id, len: e.len, x: e.pts[0], y: e.pts[1], no: e.shut });
  for (const [e, mark] of told.slice()) {
    mark.shut = [say(e)];
    for (const dir of e.oneway ? [e.oneway] : [1, -1]) {
      let q = e, d = dir; for (let k = 0; k < 6 && q.shut?.[d]?.length; k++) {
        const node = d > 0 ? q.a : q.b, h = pointAt(q, 0, d, 0)[2], was = (graph.nodes?.[node]?.e || []).map((i) => graph.edges[i]).filter((r) => r !== q && !r.shared).flatMap((r) => [[r, 1, r.b], [r, -1, r.a]]).find(([r, u, to]) => to === node && r.oneway !== -u && lanesOf(r, u) === lanesOf(q, d) && Math.abs(Math.atan2(Math.sin(pointAt(r, r.len, u, 0)[2] - h), Math.cos(pointAt(r, r.len, u, 0)[2] - h))) < 0.35);
        if (!was || told.some(([r]) => r === was[0])) break; const [r, u] = was; r.shut = { 1: [], "-1": [], [u]: q.shut[d].slice() }; told.push([r]); mark.shut.push(say(r)); if (r.len >= TAKE) break; q = r; d = u;
      }
    }
  }
  return out;
}
