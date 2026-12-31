// Where streets meet or lie close beside one another: one carriageway, the kerb and the pavement round its outside only (owner's rule: no pavement on a carriageway,
// no hole, no line through a junction). Away from that a street is its own ribbon (space.js ribbonCorners). The ground is cut into squares of T metres; in a square
// where the bands of two streets touch ("shared") the bands are read as distances: how far to the nearest carriageway edge, to the pavement's outer edge. What is
// drawn (ext/game/geom.js planMesh) and what a foot stands on (space.js surfaceOf) come from the same distances. Computed in the browser: the streets' widths are
// fitted to the houses there (ext/game/world/streets.js), so a build could not know them.
import { edgeWidth, KERB_M, PAVE, segDist, segGrid, widthOf } from "./space.js";
import { dropped } from "./kerbs.js";

export const T = 16, NARROW = 1.2, LAP = 0.06; // m (LAP: so far past its edge a carriageway is drawn, under the kerb; NARROW: a strip between two carriageways no wider than this is carriageway: no kerb stands there)
const FAR = 99, turn = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1]))) * 57.29578; // (degrees between two directions)
const key = (x, y) => `${Math.round(x * 10)},${Math.round(y * 10)}`, tileKey = (i, j) => i * 100003 + j;
const least = (a, b) => 1.2 * Math.max(1.2, Math.min(a.wk - a.hw, b.wk - b.hw)); // (m: a kerb corner's radius where houses leave no more)
/** The radius of a right-angled kerb corner, m. TCVN 13592:2022, 13.7.4: 12 m where two main streets meet (15 at squares), 8 m on streets of a quarter, 5 where a street is rebuilt
 *  among houses, 3 m between homes; and never so round that less than 1 m of pavement (the same, table 15, rebuilt) stays at the corner: so 9.5 m, 5.3 m and 3 m on our pavements. */
const round = (a, b) => { const c = Math.max(a.c, b.c), p = Math.min(a.wk - a.hw, b.wk - b.hw); return Math.max(least(a, b), Math.min(c <= 1 ? 12 : c <= 3 ? 8 : 3, (Math.SQRT2 * p - 1) / (Math.SQRT2 - 1))); };
/** The ground under the shared squares: g at every metre, straight between. It is drawn by triangles of a metre and more (geom.js planMesh) and stood on (space.js surfaceOf) from this one
 *  height, so a foot is where the drawing is also where two streets of different heights run together within a metre. */
export const byMetre = (g) => (x, y) => {
  const i = Math.floor(x), j = Math.floor(y), p = x - i, q = y - j, a = p < 1e-9, b = q < 1e-9; if (a && b) return g(i, j); // (what lies on a line of the grid asks two places, not four)
  const h = b ? g(i, j) * (1 - p) + g(i + 1, j) * p : a ? g(i, j) : (g(i, j) * (1 - p) + g(i + 1, j) * p); return b ? h : h * (1 - q) + (a ? g(i, j + 1) : g(i, j + 1) * (1 - p) + g(i + 1, j + 1) * p) * q;
};
/** From (x, y) to piece s: [beyond an end, sideways from its middle]. */
const off = (s, x, y) => { const px = x - s.x, py = y - s.y, u = px * s.tx + py * s.ty; return [u < 0 ? -u : u > s.L ? u - s.L : 0, Math.abs(py * s.tx - px * s.ty)]; };

/** @param rows [cls, x0, y0, …] with .w; soft(row): its pavement is a verge of earth; edge: m, half a street tile's side (or (x, y) → is a row cut there): rows cut there go on a little; walk(row): m of pavement, both sides together; skip(row, x0, y0, x1, y1): a piece on a bridge, which stays a ribbon; bend: degrees
 *  from which a street's own bend is drawn here too (on a hill its ribbon's bands twist there, one through the other).
 *  ground(x, y): the streets' height; where it is no plane across a street (another one beside it lies higher), a ribbon's four corners miss it: that place is drawn here too.
 *  built(x, y): does a house stand there? A corner is only as round as leaves a metre of pavement before it.
 *  A generator, → {ground, shared(x, y): the square or null, tiles: Map, rows, junctions: [{x, y, r, legs: [{row: its number, at: m along the row where the
 *  junction begins, x, y: that place, dir: [ux, uy] away from the junction, hw: half the carriageway}]}], near(x, y): the junctions within 64 m of it, and some more}. */
export function* streetPlan(rows, { walk = /** @type {Function} */ (() => 0), skip = /** @type {Function} */ (() => false), soft = /** @type {Function} */ (() => false), bend = 60, edge = /** @type {any} */ (0), ground = null, built = /** @type {Function | null} */ (null) } = {}) {
  // the pieces, and the points where they meet
  const S = [], nodes = new Map(), tiles = new Map(); let did = 0;
  const tile = (i, j) => { const k = tileKey(i, j); let t = tiles.get(k); if (!t) tiles.set(k, (t = { i, j, segs: [], discs: [], pairs: [], rough: [], shared: false })); return t; };
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r], hw = widthOf(row) / 2, wk = hw + walk(row) / 2, sf = !!soft(row); let D = 0;
    for (let i = 1; i + 3 < row.length; i += 2) {
      const x = row[i], y = row[i + 1], dx = row[i + 2] - x, dy = row[i + 3] - y, L = Math.hypot(dx, dy); if (L < 0.01) continue;
      const s = { x, y, tx: dx / L, ty: dy / L, L, hw, wk, sf, c: row[0], r, at: D, open0: true, open1: true, k0: "", k1: "", in0: null, in1: null }; /* (all of one make from the start: readPlan asks them some million times) */ D += L; if (skip(row, x, y, row[i + 2], row[i + 3])) continue;
      S.push(s);
      for (const [end, X, Y, d] of [[0, x, y, [s.tx, s.ty]], [1, row[i + 2], row[i + 3], [-s.tx, -s.ty]]]) { const k = key(X, Y); let n = nodes.get(k); if (!n) nodes.set(k, (n = { x: X, y: Y, legs: [] })); n.legs.push({ s, end, d }); s[end ? "k1" : "k0"] = k; }
    }
    if (r % 60 === 59) yield;
  }
  if (edge) { const cut = typeof edge === "function" ? edge : (x, y) => Math.max(Math.abs(x), Math.abs(y)) > edge - 0.05; for (const s of S) { if (cut(s.x + s.tx * s.L, s.y + s.ty * s.L)) s.L += s.wk; if (cut(s.x, s.y)) { s.x -= s.tx * s.wk; s.y -= s.ty * s.wk; s.L += s.wk; s.at -= s.wk; } } }
  yield;
  // a rounded kerb where two legs meet at an angle; a round join where a street bends: discs [x, y, half width, the same with pavement or 0, that is a verge]
  const meets = [], box = (what, kind, x, y, m) => { for (let i = Math.floor((x - m) / T); i <= Math.floor((x + m) / T); i++) for (let j = Math.floor((y - m) / T); j <= Math.floor((y + m) / T); j++) tile(i, j)[kind].push(what); };
  // (m along leg q from its node to the next junction: between two near ones the corners leave room for a crossing, 5 m, its stop line and some room)
  const onward = (q) => { let m = 0, { s, end } = q; for (let k = 0; k < 20 && m < 70; k++) { m += s.L; const N = nodes.get(end ? s.k0 : s.k1), o = N?.legs.filter((p) => p.s !== s && (p.s.c < 5 || p.s.c === 6)); if (!o?.length) return Infinity; if (o.length > 1) return m; ({ s, end } = o[0]); } return Infinity; };
  // (leg q as it goes on, piece by piece, to the next junction or past 45 m: [piece, at which of its ends it begins, m from the node]. A curve is many pieces, and a fitted street has one every half metre: a round kerb and a widening told of the first alone bent and jumped where that ended)
  const arm = (q) => { const out = [[q.s, q.end, 0]]; let at = q, m = q.s.L; while (m < 45 && out.length < 90) { let o = null, more = false; for (const p of nodes.get(at.end ? at.s.k0 : at.s.k1)?.legs || []) if (p.s !== at.s && (p.s.c < 5 || p.s.c === 6)) { more = !!o; o = p; if (more) break; } if (!o || more || turn(at.d, o.d) > 40) break; let been = false; for (const p of out) if (p[0] === o.s) been = true; if (been) break; at = o; out.push([o.s, o.end, m]); m += o.s.L; } return out; };
  const heads = (q, n) => { if (q.s.L >= 12 || q.arm.length < 2) return q.d; const [s, end, m] = q.arm.filter((p) => p[2] < 12).at(-1), u = Math.min(s.L, 12 - m), v = end ? s.L - u : u, x = s.x + s.tx * v - n.x, y = s.y + s.ty * v - n.y, L = Math.hypot(x, y) || 1; return [x / L, y / L]; }; // (where it goes, over 12 m)
  for (const n of nodes.values()) {
    const l = n.legs; if (l.length < 2) continue; for (const q of l) q.s[q.end ? "open1" : "open0"] = false;
    const road = l.filter((q) => q.s.c < 5 || q.s.c === 6);
    // (a street that goes straight on into a wider one widens to it over some metres: the kerb jumped sideways by a lane's half width there)
    for (const q of road) { const d = Math.max(...road.map((p) => (p !== q && p.s.sf === q.s.sf && turn(p.d, q.d) > 150 ? p.s.hw : 0))) - q.s.hw; q.more = 0; if (d > 0.1) { q.arm ??= arm(q); const l = Math.min(TAPER * d, q.arm.at(-1)[2] + q.arm.at(-1)[0].L); q.more = d; for (const [s, end, m] of q.arm) if (m < l) { const k = end ? "in1" : "in0", g = d * (1 - m / l); if (!(s[k]?.[0] > g)) s[k] = [g, l - m]; } box("in", "rough", n.x, n.y, Math.max(l, q.s.wk + d) + 1); } }
    const second = (f) => road.map((q) => f(q.s) && f(q.s) + q.more).sort((a, b) => b - a)[1]; if (road.length < 2) continue;
    if (road.length === 2 && l.length === 2 && !road[0].more && !road[1].more && road[0].s.hw === road[1].s.hw && road[0].s.wk === road[1].s.wk && road[0].s.sf === road[1].s.sf && turn(road[0].d, road[1].d) > 179.5) continue; // (straight on at the same width: nothing to fill, and near a square's edge the round join reached into the next square's street)
    const hw = second((s) => s.hw), wk = second((s) => (s.wk > s.hw ? s.wk : 0)), sf = road.every((q) => q.s.sf); box([n.x, n.y, hw, wk, sf], "discs", n.x, n.y, Math.max(hw, wk) + 1);
    { const w = road.map((q) => q.s.hw), d = Math.max(...w) - Math.min(...w); if (d > 0.4) box(true, "rough", n.x, n.y, 4); }
    const bent = road.length > 2 || turn(road[0].d, road[1].d) <= 150; // (two pieces of one curve have no corner between them: nine nodes in ten of a fitted street)
    if (bent) for (const q of road) { q.arm ??= arm(q); q.to = heads(q, n); }
    for (let a = bent ? 0 : road.length; a < road.length; a++) for (let b = a + 1; b < road.length; b++) {
      const A = road[a].s, B = road[b].s, da = road[a].to, db = road[b].to, phi = turn(da, db), m = phi / 114.59156;
      const at = (R) => (0.2929 * R) / (1 - Math.sin(m)), r0 = at(least(A, B)), sin = Math.sin(2 * m); let r = phi > 150 || phi < 15 || turn(road[a].d, road[b].d) > 150 /* (a curve mapped in short pieces, as a roundabout's: it is its own round kerb. By where its legs lead it was a corner at every point of the ring, a step where one arc met the next) */ ? 0 : Math.max(r0, Math.min(20, at(round(A, B)))); // (as deep into the pavement at every angle: a wider corner has the wider arc)
      const kept = (r) => { // (a metre behind the arc, about its middle: is it free of houses?)
        const u = (A.hw + r) / sin, v = (B.hw + r) / sin, cx = n.x + da[0] * v + db[0] * u, cy = n.y + da[1] * v + db[1] * u, l = Math.hypot(da[0] + db[0], da[1] + db[1]), h = Math.atan2(-(da[1] + db[1]) / l, -(da[0] + db[0]) / l);
        for (let k = -2; k <= 2; k++) { const w = h + ((Math.PI / 2 - m) * k) / 2.5; if (built(cx + Math.cos(w) * (r - 1), cy + Math.sin(w) * (r - 1))) return false; } return true; };
      if (r > r0) for (const [q, o] of [[road[a], B], [road[b], A]]) r = Math.max(r0, Math.min(r, ((q.on ??= onward(q)) / 2 - o.hw / sin - 5) / (2 * Math.cos(m) ** 2)));
      if (built) while (r > r0 && !kept(r)) r = Math.max(r0, r - 0.5 - r / 8);
      if (r > 0.3) { const reach = 2 * r * Math.cos(m) ** 2; (road[a].arcs ||= new Map()).set(B, reach); (road[b].arcs ||= new Map()).set(A, reach); const far = (A.wk + B.wk) / sin + r / Math.tan(m), w = Math.sign(da[0] * db[1] - da[1] * db[0]), all = (q, w) => q.arm.filter((p) => p[2] < far).map(([s, end]) => [s, end ? -w : w]), on = (q, w) => road.reduce((l, p) => (p !== q && turn(p.to, q.to) > 150 ? l.concat(all(p, -w)) : l), all(q, w)), join = (q) => { const p = road.find((p) => p !== q && turn(p.to, q.to) > 150); return p ? [n.x, n.y, Math.min(q.s.hw + (q.more || 0), p.s.hw + (p.more || 0))] : null; }, /* (and the leg that goes straight on from it, with the round join of the two: past the node the corner leans on that one's edge, not on this one's square end) */ I = on(road[a], w), J = on(road[b], -w); const t = r / Math.tan(m), u = B.hw + (road[b].more || 0), v = A.hw + (road[a].more || 0), px = n.x + (da[0] * u + db[0] * v) / sin, py = n.y + (da[1] * u + db[1] * v) / sin, mx = px + ((da[0] + db[0]) * t) / 2, my = py + ((da[1] + db[1]) * t) / 2, end = Math.max(Math.hypot(mx - px, my - py), t * Math.sin(m)); /* (where the two edges cross, the arc's two ends, the middle of the three) */ box([I, J, r, -Math.cos(phi / 57.29578), join(road[a]), join(road[b]), mx, my, (end + 7) ** 2, end + 3] /* (I, J: the pieces of the two legs, and on which side of each the other leg lies: the corner is there) */, "pairs", mx, my, end + 7); } // (every square the arc reaches: one that did not know it cut the kerb off straight at its border)
    }
    if (road.length > 2 || turn(road[0].d, road[1].d) < 120) meets.push({ x: n.x, y: n.y, legs: road });
    for (const q of road) q.arm = null; // (up to 90 pieces for each leg of each bend of a fitted street: kept till the plan stood, they outlived the engine's quick sweep)
    if (++did > 40) { did = 0; yield; }
  }
  for (const s of S) { // (the squares each piece touches; a long slanting one: along its way, not its whole box)
    const m = s.wk + 2 + Math.max(s.in0?.[0] || 0, s.in1?.[0] || 0), n = Math.max(1, Math.ceil(s.L / T)), seen = new Set();
    for (let k = 0; k < n; k++) {
      const a = (k / n) * s.L, b = ((k + 1) / n) * s.L, x0 = s.x + s.tx * a, y0 = s.y + s.ty * a, x1 = s.x + s.tx * b, y1 = s.y + s.ty * b;
      for (let i = Math.floor((Math.min(x0, x1) - m) / T); i <= Math.floor((Math.max(x0, x1) + m) / T); i++) for (let j = Math.floor((Math.min(y0, y1) - m) / T); j <= Math.floor((Math.max(y0, y1) + m) / T); j++) { const q = tileKey(i, j); if (!seen.has(q)) { seen.add(q); tile(i, j).segs.push(s); } }
    }
    if (++did > 80) { did = 0; yield; }
  }
  nodes.clear(); // (what this returns shares its scope with onward above, which held them for the whole visit: 15 MB in Hà Nội)
  // (a wide arc reaches past the squares its two streets touch: these know both all the same)
  const both = (l, I, J) => { const a = I.some(([q]) => l.includes(q)), b = J.some(([q]) => l.includes(q)); if (a || b) for (const [q] of [...I, ...J]) if (!l.includes(q)) l.push(q); };
  if (ground) for (const s of S) {
    const n = Math.max(1, Math.ceil(s.L / 4)), h = (u, v) => ground(s.x + s.tx * u - s.ty * v, s.y + s.ty * u + s.tx * v);
    for (let k = 0; k <= n; k++) { const u = (k / n) * s.L, m = h(u, 0), a = h(u, -s.hw), b = h(u, s.hw), c = h(u, -s.wk), d = h(u, s.wk); if (Math.abs(a + b - 2 * m) > 0.06 || Math.abs(c + d - 2 * m) > 0.06 || Math.abs((d - c) * s.hw - (b - a) * s.wk) > 0.06 * s.wk) for (const v of [-s.wk, -s.wk / 2, 0, s.wk / 2, s.wk]) tile(Math.floor((s.x + s.tx * u - s.ty * v) / T), Math.floor((s.y + s.ty * u + s.tx * v) / T)).shared = true; }
    const m = Math.max(3, n); if (s.L > 2) for (const v of [-s.wk, -s.wk / 2, 0, s.wk / 2, s.wk]) { const a = h(0, v), b = h(s.L, v); for (let k = 1; k < m; k++) { const u = (k / m) * s.L; if (Math.abs(h(u, v) - a - ((b - a) * k) / m) > 0.05) for (const w of [-s.wk, 0, s.wk]) tile(Math.floor((s.x + s.tx * u - s.ty * w) / T), Math.floor((s.y + s.ty * u + s.tx * w) / T)).shared = true; } } // (nor along it: a landing's edge that crosses it aslant)
    if ((did += n) > 60) { did = 0; yield; }
  }
  // two bands that touch in a square and do not just go on into one another: that square is shared
  const gap = (a, b) => { // (the least distance between two pieces)
    const d = (s, x, y) => Math.hypot(...off(s, x, y)), bx = b.x + b.tx * b.L, by = b.y + b.ty * b.L, ax = a.x + a.tx * a.L, ay = a.y + a.ty * a.L, side = (s, x, y) => (y - s.y) * s.tx - (x - s.x) * s.ty;
    return side(a, b.x, b.y) * side(a, bx, by) < 0 && side(b, a.x, a.y) * side(b, ax, ay) < 0 ? 0 : Math.min(d(a, b.x, b.y), d(a, bx, by), d(b, a.x, a.y), d(b, ax, ay));
  };
  const cos = Math.cos(bend / 57.29578), goesOn = (a, b) => { // (the same street: a next piece, or the next row where the drawing joins them: space.js joints)
    const along = a.tx * b.tx + a.ty * b.ty; if (a.r === b.r) return along > cos && Math.abs(b.at - a.at) - (b.at > a.at ? a.L : b.L) < 3 * a.wk;
    if (Math.abs(a.r - b.r) > 1 || a.c !== b.c || Math.abs(a.hw - b.hw) > 0.12) return false;
    const [p, q] = a.r < b.r ? [a, b] : [b, a], P = rows[p.r], Q = rows[q.r]; return along > cos && P.at(-2) === Q[1] && P.at(-1) === Q[2];
  };
  yield;
  for (const t of tiles.values()) {
    const l = t.segs; for (const [I, J] of t.pairs) both(l, I, J); t.pairs = t.pairs.map(([I, J, ...q]) => [...[I, J].map((P) => P.map(([a, w]) => [l.indexOf(a), w]).filter(([a]) => a >= 0)), ...q]).filter(([I, J]) => I.length && J.length); out: for (let a = 0; a < l.length; a++) for (let b = a + 1; b < l.length; b++) if (!goesOn(l[a], l[b])) { const A = l[a], B = l[b], g = gap(A, B), w = g - A.hw - B.hw; if (g < A.wk + B.wk + 2) t.shared = true; if (w > 0.8 && w < 3.5 && Math.abs(A.tx * B.tx + A.ty * B.ty) > 0.8) { t.fine = true; break out; } }
    if (t.rough.includes("in")) t.shared = true; if (t.shared && (t.rough.length || t.pairs.length || l.some((s) => (s.c < 5 || s.c === 6) && (s.hw < 0.9 || s.open0 || s.open1)))) t.fine = true; // (a round corner, a step in the width, a lane a metre wide, a street's square end) // (fine: a narrow strip between two carriageways, read every half metre)
    if ((did += l.length ** 2) > 2000) { did = 0; yield; }
  }
  yield;
  // the junctions, for whoever paints lines: each leg from where it is clear of the others and of the round kerbs
  const grid = new Map(), junctions = [];
  for (const n of meets) {
    const legs = n.legs.map(({ s, end, d, arcs }) => {
      let at = 0; for (; at < 30; at += 0.5) if ([-1, 0, 1].every((w) => { const x = n.x + d[0] * at - d[1] * s.hw * w, y = n.y + d[1] * at + d[0] * s.hw * w; return n.legs.every((q) => { if (q.s === s) return true; const [o, v] = off(q.s, x, y); return Math.hypot(o, Math.max(0, v - q.s.hw)) > (turn(d, q.d) > 150 ? 0 : arcs?.get(q.s) ?? least(s, q.s)) - 1e-6; }); })) break;
      return { row: s.r, at: end ? s.at + s.L - at : s.at + at, x: n.x + d[0] * at, y: n.y + d[1] * at, dir: d, hw: s.hw };
    });
    const J = { x: n.x, y: n.y, r: Math.max(...legs.map((q) => Math.hypot(q.x - n.x, q.y - n.y) + q.hw)), legs }, k = tileKey(Math.floor(n.x / 64), Math.floor(n.y / 64)); (grid.get(k) || grid.set(k, []).get(k)).push(J); junctions.push(J); if (junctions.length % 20 === 0) yield;
  }
  return { ground, tiles, rows, junctions, shared: (x, y) => { const t = tiles.get(tileKey(Math.floor(x / T), Math.floor(y / T))); return t?.shared ? t : null; },
    near: (x, y) => { const out = [], a = Math.floor(x / 64), b = Math.floor(y / 64); for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) out.push(...(grid.get(tileKey(a + i, b + j)) || [])); return out; } };
}

const TAPER = 4; // m along the street for each metre its half width gains
const side = (s, x, y) => (y - s.y) * s.tx - (x - s.x) * s.ty;
/** out = [to the carriageway's edge, to the pavement's outer edge, to a walkers' lane's edge, to a track's (each < 0 inside), the nearest street's row, to a verge's outer edge]. */
let D = new Float64Array(64); const B = new Float64Array(24); // (B: carriageways close beside the place: how far, and which way it lies from them)
export function readPlan(t, x, y, out) {
  let C = FAR, W = FAR, F = FAR, K = FAR, V = FAR, row = -1, near = FAR, n = 0; const l = t.segs; if (l.length > D.length) D = new Float64Array(l.length * 2);
  for (let i = 0; i < l.length; i++) {
    const s = l[i], px = x - s.x, py = y - s.y, u = px * s.tx + py * s.ty, v0 = Math.abs(py * s.tx - px * s.ty), o = u < -1e-6 ? -u : u > s.L + 1e-6 ? u - s.L : 0, a = s.in0, b = s.in1, v = a || b ? v0 - Math.max(a ? a[0] * (1 - Math.max(0, u) / a[1]) : 0, b ? b[0] * (1 - Math.max(0, s.L - u) / b[1]) : 0, 0) : v0, q = v - s.hw;
    if (o > 12 || q > 12) { D[i] = FAR; continue; } // (nothing here hangs on what is farther)
    const e = s.open0 || s.open1 ? Math.max(s.open0 ? -u : -FAR, s.open1 ? u - s.L : -FAR) : -FAR, open = o && e > 0, c = o && !open ? (q > 0 ? Math.sqrt(o * o + q * q) : o) : Math.max(q, e), m = c > 0 ? c : (v / s.hw - 1) * 0.01 + o; D[i] = c;
    if (s.c === 5) { if (c < F) F = c; } else if (s.c > 6) { if (c < K) K = c; } else { if (c < C) C = c; if (!o && c > 0 && c < NARROW && n < 8) { const g = py * s.tx - px * s.ty > 0 ? 1 : -1; B[n * 3] = c; B[n * 3 + 1] = -s.ty * g; B[n * 3 + 2] = s.tx * g; n++; } }
    if (m < near) { near = m; row = s.r; } // (on several at once: the one whose middle is nearer, for its width)
    if (s.wk > s.hw) { const w = o && !open ? Math.hypot(o, Math.max(0, v - s.wk)) : Math.max(v - s.wk, e); if (s.sf) { if (w < V) V = w; } else if (w < W) W = w; }
  }
  for (const q of t.discs) { const r = Math.hypot(x - q[0], y - q[1]); if (r - q[2] < C) C = r - q[2]; if (q[3]) { if (q[4]) V = Math.min(V, r - q[3]); else W = Math.min(W, r - q[3]); } }
  if (C > -1) for (const [I, J, r, k, u, v, X, Y, R2, end] of t.pairs) { if ((x - X) * (x - X) + (y - Y) * (y - Y) > R2) continue; let [i, si] = I[0], [j, sj] = J[0]; for (let h = 1; h < I.length; h++) if (D[I[h][0]] < D[i]) [i, si] = I[h]; for (let h = 1; h < J.length; h++) if (D[J[h][0]] < D[j]) [j, sj] = J[h]; const p = r - (u ? Math.min(D[i], Math.hypot(x - u[0], y - u[1]) - u[2]) : D[i]), q = r - (v ? Math.min(D[j], Math.hypot(x - v[0], y - v[1]) - v[2]) : D[j]); if (p > q * k && q > p * k && p + q > 0) { const e = Math.hypot(x - X, y - Y) - end, c = r - Math.sqrt((p * p + q * q - 2 * p * q * k) / (1 - k * k)) + (e > 0 ? e : 0) /* (past the last place of a straight leg it fades: beside a leg that bends it was cut off across the pavement) */; if (c < C && side(l[i], x, y) * si >= 0 && side(l[j], x, y) * sj >= 0) C = c; } } // (a true arc between the two edges, k: how their outward ways lie to each other; behind a narrow fork, where both edges run on side by side, it is none: it pushed the kerb out by a metre there, in teeth)
  if (C > 0) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (B[i * 3 + 1] * B[j * 3 + 1] + B[i * 3 + 2] * B[j * 3 + 2] < -0.3) C = Math.min(C, 2 * (B[i * 3] + B[j * 3] - NARROW)); // (a strip little wider than that: soon a kerb of its own; its edge lay flat over half a metre of width and frayed)
  out[0] = C; out[1] = W; out[2] = F; out[3] = K; out[4] = row; out[5] = V; return out;
}

/** m to the nearest edge of the carriageway as it is DRAWN (< 0 inside; as segGrid's clear): the streets' own lines (`road`), the rows led into a measured mouth
 *  (`drawn`, when they are others), the junctions' rounded corners and the narrow strips between two carriageways. What stands beside a road asks this. */
export function drawnClear(road, plan, drawn = null) {
  const led = (drawn || []).filter((r) => r.lead), more = led.length ? segGrid(led, (r) => (r[0] <= 4 || r[0] === 6 ? widthOf(r) / 2 : 0)) : null, o = [0, 0, 0, 0, 0, 0];
  return (x, y, look) => { let d = road.clear(x, y, look); if (more) d = Math.min(d, more.clear(x, y, look)); const t = plan?.shared(x, y); return t ? Math.min(d, readPlan(t, x, y, o)[0]) : d; };
}

/** (x, y) → is there a street or its pavement, as drawn? band: segGrid of the rows' own bands; over: the bridges' alone. In a shared square only the plan (and a bridge) draws:
 *  a row's band goes on there where a corner is cut or a measured street begins, and nothing lies in it. */
export const paved = (t, x, y) => { readPlan(closeBy(t, x, y), x, y, O); return O[0] <= 0 || O[1] <= 0 || O[2] <= 0 || O[3] <= 0 || O[5] <= 0; }; // (does the plan draw anything there? planLift's null, without its height)
/** The square t with only what lies within 4 m of the 2 m cell round (x, y), for the questions below, which look no farther (a third of its pieces, and most of the time went into them), and with the round corners in reach. */
const lately = []; let slot = 0;
/** The cells of the squares asked last are kept, no others: all of them, for as long as their tiles stood, were 345 MB in a big town. */
const near = (t) => { const was = lately[slot]; if (was) was.cells = null; lately[slot] = t; slot = (slot + 1) % 256; return (t.cells = []); };
export const closeBy = (t, x, y) => {
  if (t.segs.length < 4) return t; const i = Math.floor(x / 2), j = Math.floor(y / 2), k = (j & 7) * 8 + (i & 7), l = t.cells || near(t); if (l[k]) return l[k];
  const X = 2 * i + 1, Y = 2 * j + 1, away = t.segs.map((s) => segDist(X, Y, s.x, s.y, s.x + s.tx * s.L, s.y + s.ty * s.L) - Math.max(s.in0?.[0] || 0, s.in1?.[0] || 0, 0)), at = new Map(), pairs = [];
  for (const [I, J, r, ...q] of t.pairs) { if (Math.hypot(X - q[3], Y - q[4]) > Math.sqrt(q[5]) + 1.5) continue; const [A, B] = [I, J].map((P) => { const l = P.filter(([n]) => away[n] - t.segs[n].hw < 2 * r + 1.5); return l.length ? l : [P[0]]; }); pairs.push([A, B, r, ...q]); for (const [n] of [...A, ...B]) at.set(n, 0); } // (an arc ends less than two radii from either edge)
  let m = 0; const segs = t.segs.filter((s, n) => { if (!at.has(n) && away[n] - Math.max(s.hw, s.wk) > 5.8) return false; at.set(n, m++); return true; });
  return (l[k] = { segs, discs: t.discs.filter((q) => Math.hypot(X - q[0], Y - q[1]) - Math.max(q[2], q[3] || 0) < 5.8), pairs: pairs.map(([I, J, ...q]) => [I.map(([n, w]) => [at.get(n), w]), J.map(([n, w]) => [at.get(n), w]), ...q]) });
};
const edge = (v) => { const q = v / T - Math.floor(v / T); return T * Math.min(q, 1 - q); };
export const streetAt = (plan, band, over = null) => Object.assign((x, y) => { const t = plan?.shared(x, y); return t ? paved(t, x, y) || !!over && over.clear(x, y, 1) < -0.02 : band.clear(x, y, 1) < -0.02; }, {
  /** m round (x, y), up to 2, in which there is surely none: whoever goes along a line need not ask again so soon. (Where narrow strips or round corners may lie, half of what the plan says: they come nearer faster than one goes.) */
  free: (x, y) => { const t = plan?.shared(x, y); let d = over ? over.clear(x, y, 4) : 4; if (t) { readPlan(closeBy(t, x, y), x, y, O); d = Math.min(d, O[0], O[1], O[2], O[3], O[5]); } else d = Math.min(d, band.clear(x, y, 4)); d = Math.min(2, !t || !t.pairs.length && O[0] > NARROW + 2 ? d * 0.95 : d / 2); if (d > 0) for (const i of [-1, 1]) for (const j of [-1, 1]) if (!plan?.shared(x + i * d, y + j * d) !== !t) return Math.min(d, edge(x), edge(y)); return d; } }); // (past a square's edge the other of the two draws)

/** … and how high is it there, m above the sea (null: none)? ground(row) → (x, y) → m. */
export const streetTop = (plan, band, ground) => (x, y) => {
  const t = plan?.shared(x, y), m = t ? planLift(plan, t, x, y) : null, n = m != null && plan.ground ? null : band.nearest(x, y, 1)?.row; if (m != null && plan.ground) return plan.ground(x, y) + m;
  return n ? ground(n)(x, y) + (m ?? (n[0] > 4 ? PAVE.road(n[0]) : n.soft ? PAVE.verge : PAVE.walk)) : null;
};

/** The same for what stands still beside a street (posts, trees): off the road file's own width too (edges: core/roads.js). Where a house's outline pinches a street,
 *  world/streets.js draws it narrower than its lanes, and the vehicles keep to the lanes: a sign stood 0.9 m in their way. */
export function postClear(clear, edges) {
  const g = segGrid((edges || []).filter((e) => e.cls <= 4 && !(e.flags & 16)).map((e) => [e.cls, ...e.pts, edgeWidth(e) / 2]).map((r) => { const w = r.pop(); return Object.assign(r, { hw: w }); }), (r) => r.hw); // (16: a tunnel)
  return (x, y, look) => Math.min(clear(x, y, look), g.clear(x, y, look));
}

/** The nearest place to (x, y), within `most` m, that lies `r` m or more off the carriageway (clear: drawnClear), is free(x, y) and not taken(x, y) (by another post): [x, y], itself when it does; null: there is none. */
export function aside(clear, x, y, r = 0.3, /** @type {Function} */ free = () => true, most = 3, /** @type {Function} */ taken = () => false) {
  if (clear(x, y) >= r && !taken(x, y)) return [x, y];
  for (let d = 0.25; d <= most; d += 0.25) for (let k = 0; k < 16; k++) { const u = x + Math.cos(k * 0.3927) * d, v = y + Math.sin(k * 0.3927) * d; if (clear(u, v) >= r && free(u, v) && !taken(u, v)) return [u, v]; }
  return null;
}

/** The kerb and the pavement C m out from the carriageway's edge, m over the streets' ground. */
export const kerbLift = (C, road) => (C < KERB_M ? road + ((PAVE.walk - road) * C) / KERB_M : PAVE.walk);
/** The finished street at (x, y) of a shared square, m over the streets' ground; null beside it. Its layers as geom.js planMesh lays them. */
const O = [0, 0, 0, 0, 0, 0];
export function planLift(plan, t, x, y) {
  readPlan(t, x, y, O); const C = O[0], W = O[1], F = O[2], K = O[3], r = O[4], V = O[5];
  if (C <= 0) return PAVE.road(plan.rows[r]?.[0] ?? 4);
  if (W <= 0) { const road = PAVE.road(plan.rows[r]?.[0] ?? 4), h = kerbLift(C, road); return t.ramps ? dropped(t.ramps, x, y, h, road) : h; }
  if (C <= LAP) return PAVE.road(plan.rows[r]?.[0] ?? 4); // (no kerb there: the asphalt itself. A foot fell 0.2 m to the ground under it, all along its edge)
  return F <= 0 ? PAVE.road(5) : K <= 0 ? PAVE.road(7) : V <= 0 ? PAVE.verge : null;
}

/** The rings of the places where f < 0 in the n × n cells of `step` m from (x0, y0): [[x, y, …]], outer ones anticlockwise, holes clockwise. f: (n + 1)² values, row 0
 *  south. Marching squares; the area's own edge closes them, so that neighbours meet exactly. */
export function ringsOf(f, n, x0, y0, step) {
  let in_ = 0; const M = (n + 1) * (n + 1); for (let k = 0; k < M; k++) if (f[k] < 0) in_++; if (!in_) return []; if (in_ === M) { const a = x0 + n * step, b = y0 + n * step; return [[x0, y0, a, y0, a, b, x0, b]]; }
  const N = n + 3, v = (i, j) => (i < 1 || j < 1 || i > n + 1 || j > n + 1 ? 1 : f[(j - 1) * (n + 1) + i - 1]), px = (i) => x0 + Math.min(n, Math.max(0, i - 1)) * step, py = (j) => y0 + Math.min(n, Math.max(0, j - 1)) * step;
  const next = new Map(), P = new Map(); // an edge of the grid → the edge the line goes to; the crossing on it
  const edge = (i, j, up) => { const k = (j * N + i) * 2 + up; if (!P.has(k)) { const i1 = up ? i : i + 1, j1 = up ? j + 1 : j, a = v(i, j), t = a / (a - v(i1, j1)); P.set(k, [px(i) + (px(i1) - px(i)) * t, py(j) + (py(j1) - py(j)) * t]); } return k; };
  const on = new Uint8Array(N * N); for (let j = 0, k = 0; j <= n; j++) for (let i = 0; i <= n; i++) if (f[k++] < 0) on[(j + 1) * N + i + 1] = 1; // (inside or not, once for each point: most cells are neither here nor there)
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
    const c = j * N + i, m = on[c] + 2 * on[c + 1] + 4 * on[c + N + 1] + 8 * on[c + N]; if (!m || m === 15) continue;
    const S = edge.bind(null, i, j, 0), E = edge.bind(null, i + 1, j, 1), U = edge.bind(null, i, j + 1, 0), W = edge.bind(null, i, j, 1), go = (p, q) => next.set(p(), q()); // (the inside on the left)
    if (m === 5 || m === 10) { const full = v(i, j) + v(i + 1, j) + v(i + 1, j + 1) + v(i, j + 1) < 0; if (m === 5) { if (full) { go(S, E); go(U, W); } else { go(S, W); go(U, E); } } else if (full) { go(W, S); go(E, U); } else { go(E, S); go(W, U); } continue; }
    go(...{ 1: [S, W], 2: [E, S], 3: [E, W], 4: [U, E], 6: [U, S], 7: [U, W], 8: [W, U], 9: [S, U], 11: [E, U], 12: [W, E], 13: [S, E], 14: [W, S] }[m]);
  }
  const out = [];
  while (next.size) {
    const ring = []; let k = next.keys().next().value; while (next.has(k)) { const p = P.get(k), q = ring.at(-1), m = next.get(k); if (!q || Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) > 1e-6) ring.push(p); next.delete(k); k = m; }
    const r = thin(ring, (p, q) => (p[0] === q[0] && (p[0] === x0 || p[0] === x0 + n * step)) || (p[1] === q[1] && (p[1] === y0 || p[1] === y0 + n * step))); if (r.length > 2) out.push(r.flat());
  }
  return out;
}

/** A ring without the points within half a centimetre of the line between those kept. border(p, q): both on one side of the area: where the line comes to a side or leaves it, it does so at
 *  the same place in the next area, so that point stays. */
export function thin(p, /** @type {Function} */ border = () => false) {
  if (p.length < 4) return p;
  let far = 0, D = 0; p.forEach((q, i) => { const d = Math.hypot(q[0] - p[0][0], q[1] - p[0][1]); if (d > D) { D = d; far = i; } });
  const cut = (a, b) => { const A = p[a % p.length], B = p[b % p.length], L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1; let m = 0, k = -1; for (let i = a + 1; i < b; i++) { const q = p[i % p.length], d = Math.abs((q[0] - A[0]) * (B[1] - A[1]) - (q[1] - A[1]) * (B[0] - A[0])) / L; if (d > m) { m = d; k = i; } } return m > 0.005 ? [...cut(a, k), ...cut(k, b)] : [A]; };
  const N = p.length, keep = []; for (let i = 0; i < N; i++) if (border(p[i], p[(i + N - 1) % N]) !== border(p[i], p[(i + 1) % N])) keep.push(i); if (keep.length < 2) return [...cut(0, far), ...cut(far, N)];
  return keep.flatMap((a, k) => cut(a, k + 1 < keep.length ? keep[k + 1] : keep[0] + N));
}
