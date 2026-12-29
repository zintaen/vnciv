// Where a street leaves a junction (core/streetplan.js), for what is painted on it: no line, crossing, stop line or arrow out on the
// shared carriageway. Pure: node-tested by mouths.test.mjs.
const rank = (z) => (z.src === "inferred" ? 2 : z.src === "seen" ? 1 : 0);
import { crossHalf } from "../../../core/space.js";
const FREE = 0.5, BACK = 1.5; // m: between a crossing and the junction; from it to its stop line (QCVN 41:2024, 7.1: 1.5 to 3)

/** The places round (x, y) where a street begins: [{x, y, ux, uy (away from the junction), hw, d (m from there to its middle)}]. Only where a street of traffic
 *  meets it: past an alley's mouth the lines go on. */
export function mouthsNear(plan, x, y, out = []) {
  for (const j of plan.near(x, y)) {
    j.mouths ??= j.legs.filter((a) => j.legs.some((b) => b !== a && Math.abs(a.dir[0] * b.dir[0] + a.dir[1] * b.dir[1]) < 0.9 && (plan.rows[b.row][0] <= 3 || b.hw >= 3.5)))
      .map((a) => ({ x: a.x, y: a.y, ux: a.dir[0], uy: a.dir[1], hw: a.hw, d: Math.hypot(a.x - j.x, a.y - j.y) }));
    for (const m of j.mouths) if (!out.includes(m)) out.push(m);
  }
  return out;
}
/** Metres along `row` that lie in junctions: [[from, to]]. */
export function inJunctions(plan, row) {
  const M = [], out = []; let D = 0, n = 0; for (let i = 1; i + 3 < row.length; i += 2) n++;
  for (let i = 1, k = 0; i + 3 < row.length; i += 2, k++) {
    const x = row[i], y = row[i + 1], dx = row[i + 2] - x, dy = row[i + 3] - y, L = Math.hypot(dx, dy); if (L < 0.01) continue; const tx = dx / L, ty = dy / L;
    M.length = 0; for (let t = 0; ; t = Math.min(L, t + 40)) { mouthsNear(plan, x + tx * t, y + ty * t, M); if (t >= L) break; }
    for (const m of M) {
      const s = (m.x - x) * tx + (m.y - y) * ty, c = m.ux * tx + m.uy * ty; if (Math.abs(c) < 0.95 || Math.abs((m.x - x) * ty - (m.y - y) * tx) > 1) continue;
      if (s < (k ? 0 : -30) || s > L + (k < n - 1 ? 0 : 30)) continue; // (a leg may begin past the end of a short street)
      out.push(c > 0 ? [D + s - m.d - 1, D + s] : [D + s, D + s + m.d + 1]);
    }
    D += L;
  }
  return out;
}
const on = (z, x, y, more) => Math.abs((x - z.x) * z.ux + (y - z.y) * z.uy) < crossHalf(z) + more && Math.abs((x - z.x) * z.uy - (y - z.y) * z.ux) < z.w / 2;
/** Arrows of streets that run into one another do not lie on each other: the first stays. */
function apart(L) {
  const out = [], cells = new Map();
  for (const a of L) { const i = Math.floor(a.x / 8), j = Math.floor(a.y / 8); let hit = false;
    for (let m = -1; m <= 1 && !hit; m++) for (let n = -1; n <= 1 && !hit; n++) hit = (cells.get(`${i + m},${j + n}`) || []).some((b) => { const u = Math.abs((b.x - a.x) * a.ux + (b.y - a.y) * a.uy), v = Math.abs((b.x - a.x) * a.uy - (b.y - a.y) * a.ux); return v < 1.6 && u < 7; });
    if (!hit) { out.push(a); const k = `${i},${j}`; (cells.get(k) || cells.set(k, []).get(k)).push(a); } }
  return out;
}
/** Crossings and the marks of photos (lane_marks.js) kept off the junctions and off one another → {zebras, laneMarks: {stops, arrows}}: a crossing that lies too far in is
 *  moved out along its street; one that then lies on another, or finds no room between two junctions, goes. */
export function offJunctions(plan, zebras, laneMarks) {
  const cells = new Map(), key = (x, y) => `${Math.floor(x / 24)},${Math.floor(y / 24)}`, kept = [];
  const round = (x, y) => { const L = [], i = Math.floor(x / 24), j = Math.floor(y / 24); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) L.push(...(cells.get(`${i + a},${j + b}`) || [])); return L; };
  const into = (x, y, ux, uy, w, room) => { // (the mouth it lies in, and how far it has to go)
    let far = null; for (const m of mouthsNear(plan, x, y)) { const c = m.ux * ux + m.uy * uy, u = (x - m.x) * m.ux + (y - m.y) * m.uy, o = Math.abs((x - m.x) * m.uy - (y - m.y) * m.ux); if (Math.abs(c) > 0.8 && o < Math.max(1.5, w / 4) && u < room && u > -m.d - 1 && (!far || room - u > far.go)) far = { m, go: room - u }; } return far; };
  const same = (p, q) => { // (a photo's place is some metres off: within 24 m, both as the sources have them and as they were moved, on one street with no junction between, it is the crossing that is there already)
    const dx = q.x - p.x, dy = q.y - p.y, D = Math.hypot(dx, dy), P = p.of || [p.x, p.y], Q = q.of || [q.x, q.y]; if (Math.max(D, Math.hypot(Q[0] - P[0], Q[1] - P[1])) > 24 || !D || Math.abs(p.ux * q.ux + p.uy * q.uy) < 0.9 || Math.abs(dx * p.uy - dy * p.ux) > Math.min(p.w, q.w) / 2) return false;
    return !mouthsNear(plan, (p.x + q.x) / 2, (p.y + q.y) / 2).some((m) => { const x = m.x - m.ux * m.d - p.x, y = m.y - m.uy * m.d - p.y, u = (x * dx + y * dy) / D; return u > 0 && u < D && Math.abs(x * dy - y * dx) / D < 15; });
  };
  const fit = (z) => {
    let q = z; const H = crossHalf(z) + FREE, a = into(z.x, z.y, z.ux, z.uy, z.w, H);
    if (a) { if (a.go > 16) return null; q = { ...z, x: z.x + a.m.ux * a.go, y: z.y + a.m.uy * a.go }; if (into(q.x, q.y, q.ux, q.uy, q.w, H - 0.01)) return null; }
    const L = round(q.x, q.y); for (let o = -q.w / 2 + 0.3; o <= q.w / 2; o += 0.8) if (L.some((p) => on(p, q.x - q.uy * o, q.y + q.ux * o, H))) return null;
    return q.src === "seen" && L.some((p) => same(p, q)) ? null : q;
  };
  for (const z of (zebras || []).slice().sort((a, b) => rank(a) - rank(b))) { // (one the map or a photo has, with no room as wide as its street asks: the narrowest there is, 3 m)
    const q = fit(z) || (z.src !== "inferred" && z.cls < 4 ? fit({ ...z, cls: 4 }) : null); if (!q) continue;
    const k = key(q.x, q.y); (cells.get(k) || cells.set(k, []).get(k)).push(q); kept.push(q);
  }
  const back = (z) => crossHalf(z) + BACK + 0.1; // (a stop line that would lie on the next crossing or out in the next junction is not drawn)
  for (const z of kept) if (z.stops?.length) z.stops = z.stops.filter((t) => { const B = back(z), x = z.x - t * z.ux * B, y = z.y - t * z.uy * B; return !into(x, y, z.ux, z.uy, z.w, 0.2) && !round(x, y).some((p) => p !== z && on(p, x, y, 1)); });
  const leaving = (x, y, ux, uy, w, room) => mouthsNear(plan, x, y).some((m) => { const u = (x - m.x) * m.ux + (y - m.y) * m.uy; return m.ux * ux + m.uy * uy > 0.8 && u > -m.d - 1 && u < room && Math.abs((x - m.x) * m.uy - (y - m.y) * m.ux) < Math.max(1.5, w / 4); }); // (nobody stops just after a junction)
  for (const z of kept) if (z.stops?.length) z.stops = z.stops.filter((t) => !leaving(z.x - t * z.ux * back(z), z.y - t * z.uy * back(z), t * z.ux, t * z.uy, z.w, 8));
  const clear = (a, w, half) => !into(a.x, a.y, a.ux, a.uy, w, half) && !round(a.x, a.y).some((p) => Math.abs(p.ux * a.ux + p.uy * a.uy) > 0.7 && on(p, a.x, a.y, half + BACK + 0.5));
  const lined = (s) => round(s.x, s.y).some((z) => z.stops?.some((t) => t * (z.ux * s.ux + z.uy * s.uy) > 0.8) && Math.abs((s.x - z.x) * z.ux + (s.y - z.y) * z.uy) < 9 && Math.abs((s.x - z.x) * z.uy - (s.y - z.y) * z.ux) < z.w / 2); // (lane_marks.js asked where the crossing stood before it was moved: one line, not two)
  return { zebras: kept, laneMarks: laneMarks && { stops: laneMarks.stops.filter((s) => clear(s, s.w, 0.5) && !lined(s) && !leaving(s.x, s.y, s.ux, s.uy, s.w, 20)), arrows: apart(laneMarks.arrows.filter((a) => clear(a, 40, a.cls <= 1 ? 3 : 1.5))) } };
}
