// core/space: what stands on a scene's ground, for everything that places or moves things (the 3D props and agents,
// the shared sim, the validators). Pure (no DOM); tested by space.test.mjs. Frame: local metres (x east, y north).
// - carriageways: road centrelines with a drawn width (a row's `w` when the world core gives one, else ROAD_W by class);
//   clear(x, y) = metres from the point to the nearest carriageway edge (negative inside one);
// - buildings (footprint rings [h, src, x0, y0, …]): hit(x, y, r) = does a circle touch one;
// - water (polygons, minus `land` islands; the whole ground on a sea scene) and rivers (centrelines with a width): wet(x, y).

/** Drawn carriageway width (m) by class when a road has no width of its own: 0 motorway/trunk … 4 residential,
 *  5 pedestrian, 6 service, 7 footway. (The 3D streets' ROAD table; illustrative.) */
export const ROAD_W = [16, 12, 10, 8, 5.5, 4, 4, 2];
export const widthOf = (row) => row.w ?? ROAD_W[row[0]] ?? 4;
/** The rows with what world/streets.js cut to draw a kerb in (`cut`: the piece it was) in one piece again: with that piece's width and room and, at each point, the
 *  width drawn there (`ws`). For whoever needs length more than the kerb: a walk, a row of trees or posts, the painted lines. */
export function joined(rows) {
  const out = []; let q = null, last = null, wide = 0;
  for (const r of rows) {
    if (!r.cut) { q = null; out.push(r); continue; }
    const w = widthOf(r), n = (r.length - 3) / 2;
    if (q && last.cut === r.cut && last.at(-2) === r[1] && last.at(-1) === r[2]) { for (let i = 3; i < r.length; i++) q.push(r[i]); q.ws[q.ws.length - 1] = Math.min(q.ws.at(-1), w); if (w > wide) { wide = w; if (r.ln) q.ln = r.ln; } }
    else { q = Object.assign(r.slice(), { w: r.cut.w, room: r.cut.room, walk: r.cut.walk, ws: [w] }); wide = w; for (const k of ["src", "soft", "top", "ln"]) if (r[k] != null) q[k] = r[k]; out.push(q); }
    for (let i = 0; i < n; i++) q.ws.push(w);
    last = r;
  }
  return out;
}

/** Is r one of the rows that joined() made m from: does its first piece lie in m? */
export const holds = (m, r) => { for (let i = 1; i + 3 < m.length; i += 2) if (m[i] === r[1] && m[i + 1] === r[2] && m[i + 2] === r[3] && m[i + 3] === r[4]) return true; return false; };
import { segDist } from "./util.js";

const key = (i, j) => (i + 32768) * 65536 + (j + 32768);

/** A grid over segments with a half-width: rows [tag, x0, y0, …] with hw(row). → {clear(x, y, filter?) → metres to
 *  the nearest buffered edge (negative inside; Infinity if none within reach), nearest(x, y) → {row, d, hw, i, t}}. */
/** The rivers' grid (rows [width m, x0, y0, …]): as they are drawn, their free ends straight across, no half circle of water past them. */
export const riverGrid = (rivers) => segGrid((rivers || []).filter((r) => r[0] > 0), (r) => Math.min(r[0], 400) / 2, 20, true);
export function segGrid(rows, hw, cell = 20, straight = false) {
  const segs = []; // segs: [ax, ay, bx, by, hw, row index, vertex index]
  let reach = 0, a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  const box = (s, f) => f(Math.floor((Math.min(s[0], s[2]) - s[4]) / cell), Math.floor((Math.max(s[0], s[2]) + s[4]) / cell), Math.floor((Math.min(s[1], s[3]) - s[4]) / cell), Math.floor((Math.max(s[1], s[3]) + s[4]) / cell));
  rows.forEach((r, ri) => {
    const h = hw(r);
    if (!(h > 0)) return;
    reach = Math.max(reach, h);
    for (let i = 1; i + 3 < r.length; i += 2) { const s = [r[i], r[i + 1], r[i + 2], r[i + 3], h, ri, i]; segs.push(s); box(s, (p, q, u, v) => { a0 = Math.min(a0, p); a1 = Math.max(a1, q); b0 = Math.min(b0, u); b1 = Math.max(b1, v); }); }
  });
  // (a square's cells stand in one row, asked by their number: looked up by key they took a third of a town's start. Few pieces far apart: by key)
  const H = b1 - b0 + 1, count = segs.length ? (a1 - a0 + 1) * H : 0, flat = count <= Math.max(1e5, segs.length * 8), L = flat ? new Array(count) : null, map = flat ? null : new Map();
  const listAt = (a, b) => (L ? (a >= a0 && a <= a1 && b >= b0 && b <= b1 ? L[(a - a0) * H + b - b0] : undefined) : map.get(key(a, b)));
  segs.forEach((g, s) => box(g, (p, q, u, v) => { for (let a = p; a <= q; a++) for (let b = u; b <= v; b++) { const l = listAt(a, b); if (l) l.push(s); else if (L) L[(a - a0) * H + b - b0] = [s]; else map.set(key(a, b), [s]); } }));
  const ends = new Map(), free = (x, y) => straight && ends.get(`${x},${y}`) === 1; // (an end where no other row goes on)
  if (straight) for (const r of rows) for (const k of [`${r[1]},${r[2]}`, `${r[r.length - 2]},${r[r.length - 1]}`]) ends.set(k, (ends.get(k) || 0) + 1);
  if (straight) for (const s of segs) { s[7] = s[6] === 1 && free(s[0], s[1]); s[8] = s[6] + 4 === rows[s[5]].length && free(s[2], s[3]); }
  let stamp = 0;
  const seen = new Uint32Array(segs.length);
  function visit(x, y, r, f) {
    stamp++;
    for (let a = Math.floor((x - r) / cell); a <= Math.floor((x + r) / cell); a++) for (let b = Math.floor((y - r) / cell); b <= Math.floor((y + r) / cell); b++) {
      const l = listAt(a, b);
      if (l) for (const s of l) if (seen[s] !== stamp) { seen[s] = stamp; f(segs[s]); }
    }
  }
  /** The pieces of the cell (x, y) lies in, by number (as visit with r 0; every piece no further off than its half-width is among them). */
  const cell_ = (x, y) => listAt(Math.floor(x / cell), Math.floor(y / cell));
  /** Distance from (x, y) to the nearest buffered segment's edge, looking `look` m beyond the widest buffer. */
  function clear(x, y, look = 4, filter = null) { // (visit inlined: no closure per query, the hot path of every placement)
    let best = Infinity;
    stamp++;
    for (let a = Math.floor((x - look) / cell); a <= Math.floor((x + look) / cell); a++) for (let b = Math.floor((y - look) / cell); b <= Math.floor((y + look) / cell); b++) {
      const l = listAt(a, b);
      if (l) for (let i = 0; i < l.length; i++) {
        const k = l[i];
        if (seen[k] === stamp) continue;
        seen[k] = stamp;
        const s = segs[k];
        if (filter && !filter(rows[s[5]])) continue;
        let d = segDist(x, y, s[0], s[1], s[2], s[3]) - s[4];
        if (straight && (s[7] || s[8]) && d < 0) { const ux = s[2] - s[0], uy = s[3] - s[1], l = Math.hypot(ux, uy) || 1, t = ((x - s[0]) * ux + (y - s[1]) * uy) / l; if (s[7] && t < 0) d = -t; else if (s[8] && t > l) d = t - l; }
        if (d < best) best = d;
      }
    }
    return best;
  }
  /** The nearest buffered segment, of those ok([ax, ay, bx, by, hw, …]) takes. */
  function nearest(x, y, look = 30, ok = null) {
    let best = null;
    visit(x, y, look, (s) => {
      if (ok && !ok(s)) return;
      const dx = s[2] - s[0], dy = s[3] - s[1], L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (y - s[1]) * dy) / L));
      const d = Math.hypot(s[0] + dx * t - x, s[1] + dy * t - y);
      if (!best || d - s[4] < best.d - best.hw) best = { row: rows[s[5]], d, hw: s[4], i: s[6], t, x: s[0] + dx * t, y: s[1] + dy * t };
    });
    return best;
  }
  return { clear, nearest, visit, cell: cell_, segs, reach, rows };
}

export { segDist }; // (core/util.js: the 2D map's road layer uses it without this module)

/** Segment–segment distance (0 when they cross). */
const orient = (px, py, qx, qy, rx, ry) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
export function segSeg(ax, ay, bx, by, cx, cy, dx, dy) {
  const o = orient;
  if (o(ax, ay, bx, by, cx, cy) * o(ax, ay, bx, by, dx, dy) < 0 && o(cx, cy, dx, dy, ax, ay) * o(cx, cy, dx, dy, bx, by) < 0) return 0;
  return Math.min(segDist(ax, ay, cx, cy, dx, dy), segDist(bx, by, cx, cy, dx, dy), segDist(cx, cy, ax, ay, bx, by), segDist(dx, dy, ax, ay, bx, by));
}
/** Distance from segment s [ax, ay, bx, by] to a flat ring read from `from` (0 when the segment enters it). */
export function segPoly(s, r, from = 0) {
  if (inRing(r, s[0], s[1], from) || inRing(r, s[2], s[3], from)) return 0;
  let best = Infinity;
  const n = (r.length - from) >> 1;
  for (let i = 0, j = n - 1; i < n; j = i++) best = Math.min(best, segSeg(s[0], s[1], s[2], s[3], r[from + j * 2], r[from + j * 2 + 1], r[from + i * 2], r[from + i * 2 + 1]));
  return best;
}

/** Point in a flat ring [x0, y0, …] read from index `from`. */
export function inRing(r, x, y, from = 0) {
  let c = false;
  const n = (r.length - from) >> 1;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = r[from + i * 2], yi = r[from + i * 2 + 1], xj = r[from + j * 2], yj = r[from + j * 2 + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
/** Distance from (x, y) to a flat ring's boundary. */
export function ringDist(r, x, y, from = 0) {
  let best = Infinity;
  const n = (r.length - from) >> 1;
  for (let i = 0, j = n - 1; i < n; j = i++) best = Math.min(best, segDist(x, y, r[from + j * 2], r[from + j * 2 + 1], r[from + i * 2], r[from + i * 2 + 1]));
  return best;
}

/** m² of a flat ring. */
export const ringArea = (r, from = 0) => { let a = 0; for (let i = from, j = r.length - 2; i + 1 < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return Math.abs(a) / 2; };
/** A grid over polygons (flat rings, read from index `from`): inside(x, y) → the polygon index or −1; touch(x, y, r)
 *  → does a circle of radius r touch one; each(x0, y0, x1, y1, f(index)). */
export function polyGrid(rings, from = 0, cell = 20) {
  const map = new Map(), box = [];
  rings.forEach((r, k) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = from; i + 1 < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); y0 = Math.min(y0, r[i + 1]); y1 = Math.max(y1, r[i + 1]); }
    box.push([x0, y0, x1, y1]);
    if (!(x1 >= x0) || (x1 - x0) * (y1 - y0) > 4e6) { (map.get("big") || map.set("big", []).get("big")).push(k); return; } // (huge polygons: one list)
    for (let a = Math.floor(x0 / cell); a <= Math.floor(x1 / cell); a++) for (let b = Math.floor(y0 / cell); b <= Math.floor(y1 / cell); b++) {
      const q = key(a, b); const l = map.get(q); if (l) l.push(k); else map.set(q, [k]);
    }
  });
  let stamp = 0;
  const seen = new Uint32Array(rings.length);
  function each(x0, y0, x1, y1, f) {
    stamp++;
    const big = map.get("big");
    if (big) for (const k of big) { seen[k] = stamp; const b = box[k]; if (!(x1 < b[0] || x0 > b[2] || y1 < b[1] || y0 > b[3])) f(k); }
    for (let a = Math.floor(x0 / cell); a <= Math.floor(x1 / cell); a++) for (let b = Math.floor(y0 / cell); b <= Math.floor(y1 / cell); b++) {
      const l = map.get(key(a, b));
      if (l) for (const k of l) if (seen[k] !== stamp) { seen[k] = stamp; const q = box[k]; if (!(x1 < q[0] || x0 > q[2] || y1 < q[1] || y0 > q[3])) f(k); }
    }
  }
  // inside / touch: each() inlined (no closure per query); the first polygon found in each()'s order, as before
  function first(x0, y0, x1, y1, x, y, r) {
    stamp++;
    const big = map.get("big");
    if (big) for (let i = 0; i < big.length; i++) { const k = big[i]; seen[k] = stamp; const b = box[k]; if (!(x1 < b[0] || x0 > b[2] || y1 < b[1] || y0 > b[3]) && hits(k, x, y, r)) return k; }
    for (let a = Math.floor(x0 / cell); a <= Math.floor(x1 / cell); a++) for (let b = Math.floor(y0 / cell); b <= Math.floor(y1 / cell); b++) {
      const l = map.get(key(a, b));
      if (l) for (let i = 0; i < l.length; i++) { const k = l[i]; if (seen[k] === stamp) continue; seen[k] = stamp; const q = box[k]; if (!(x1 < q[0] || x0 > q[2] || y1 < q[1] || y0 > q[3]) && hits(k, x, y, r)) return k; }
    }
    return -1;
  }
  // A long outline (a river through the whole square: thousands of points) has its edges sorted once into bands of y: only those of the point's own band can count.
  const bands = new Map();
  const holds = (k, x, y) => {
    const r = rings[k]; if (r.length < 40) return inRing(r, x, y, from);
    let b = bands.get(k); const y0 = box[k][1];
    if (!b) {
      const n = (r.length - from) >> 1, h = Math.max(0.5, (box[k][3] - y0) / n); bands.set(k, (b = { h, l: [] }));
      for (let i = 0, j = n - 1; i < n; j = i++) { const yi = r[from + i * 2 + 1], yj = r[from + j * 2 + 1]; if (yi !== yj) for (let q = Math.floor((Math.min(yi, yj) - y0) / h), e = Math.floor((Math.max(yi, yj) - y0) / h); q <= e; q++) (b.l[q] ||= []).push(r[from + i * 2], yi, r[from + j * 2], yj); }
    }
    const l = b.l[Math.floor((y - y0) / b.h)]; let c = false;
    if (l) for (let i = 0; i < l.length; i += 4) if ((l[i + 1] > y) !== (l[i + 3] > y) && x < ((l[i + 2] - l[i]) * (y - l[i + 1])) / (l[i + 3] - l[i + 1]) + l[i]) c = !c;
    return c;
  };
  const hits = (k, x, y, r) => holds(k, x, y) || (r > 0 && ringDist(rings[k], x, y, from) < r);
  const inside = (x, y) => first(x, y, x, y, x, y, 0);
  const touch = (x, y, r = 0) => first(x - r, y - r, x + r, y + r, x, y, r) >= 0;
  /** m² of the smallest polygon that (x, y) lies in; Infinity: none. */
  const sizes = [], least = (x, y) => { let m = Infinity; each(x, y, x, y, (k) => { if (holds(k, x, y)) m = Math.min(m, (sizes[k] ??= ringArea(rings[k], from))); }); return m; };
  return { inside, touch, each, least, box, rings, from };
}

/**
 * createSpace(scene C, {roads}) → {clear(x, y) (m to the nearest carriageway edge, < 0 inside), road (segGrid),
 * hit(x, y, r) (a building), wet(x, y) (water, not on an island), rail(x, y) (m to the nearest track bed edge),
 * buildings (polyGrid)}. `roads`: the rows to use (default C.roads); a row may carry its own width `w` (m). `reuse`: an
 * earlier space whose grids are kept where they were built from the very same arrays (a scene builds its space in steps).
 * Carriageways are classes 0–4 and 6 (service); pedestrian streets (5) and footways (7) are walkable, not carriageways.
 */
export function createSpace(C, { roads = C.roads || [], reuse = null } = {}) {
  const sea = C.base === "sea", was = reuse?.inputs || {}, inputs = { roads, rail: C.rail, rivers: C.rivers, b: C.buildings, ms: C.buildings_ms, water: C.water, land: C.land, sea, holes: !!C.holes };
  const same = (...ks) => !!reuse && ks.every((k) => was[k] === inputs[k]); // (a grid of `reuse` built from the very same arrays)
  const road = same("roads") ? reuse.road : segGrid(roads, (r) => (r[0] <= 4 || r[0] === 6 ? widthOf(r) / 2 : 0));
  const walkway = same("roads") ? reuse.walkway : segGrid(roads, (r) => (r[0] === 5 || r[0] === 7 ? widthOf(r) / 2 : 0));
  const rail = same("rail") ? reuse.railGrid : segGrid(C.rail || [], (r) => (r[0] ? 3.5 : 2.5));
  const rivers = same("rivers") ? reuse.rivers : riverGrid(C.rivers);
  const buildings = same("b", "ms") ? reuse.buildings : polyGrid((C.buildings || []).concat(C.buildings_ms || []), 2);
  const wet = same("water", "land", "rivers", "sea") && was.holes === !!C.holes ? reuse.wet : wetOf(polyGrid(C.water || []), polyGrid(C.land || []), rivers, sea, !!C.holes);
  return {
    clear: (x, y, look) => road.clear(x, y, look), road, walkway, rivers,
    hit: (x, y, r = 0.4) => buildings.touch(x, y, r), buildings,
    wet, rail: (x, y) => rail.clear(x, y), railGrid: rail, inputs,
    /** Dry ground with m metres of it all round (the point and 8 around it): neighbouring street tiles keep the same
     *  shore within ~1-2 m of each other (each simplifies its own copy of a lake), so a thing a tile plants on its shore
     *  never stands in the next tile's water. */
    dry: (x, y, m = 2) => !wet(x, y) && ![0, 1, 2, 3, 4, 5, 6, 7].some((k) => wet(x + Math.cos(k * 0.7854) * m, y + Math.sin(k * 0.7854) * m)),
  };
}
// (sea scene: the ground is sea, islands are land)
// (holes: the land rings are islands in the water polygons, C14's street tiles; the scenes' land only counts at sea; a pond on an island is water again: the smallest of the rings round a place says what it is)
export const wetOf = (water, land, rivers, sea, holes = false) => (x, y) => ((water.inside(x, y) >= 0 || rivers.clear(x, y, 1) < 0) && !(holes && land.inside(x, y) >= 0 && land.least(x, y) < water.least(x, y))) !== (sea && land.inside(x, y) < 0);

// --- the surface agents stand on ----------------------------------------------------------------------------------
/** The paved layers the street ribbons draw over the ground, m above it (geom.js ribbons, planMesh): the carriageway (classes a few mm apart where the ends of ribbons
 *  lie on one another), its kerb, which rises over KERB_M from the carriageway's edge to the pavement (a mountable kerb with a sloping face), the pavement
 *  13 to 14 cm above the carriageway (TCXDVN 104:2007, 8.8.3: at least 12.5 cm above the edge of the road), a country road's verge of earth a little below it, and the
 *  markings. world.js and detail/draw.js draw with these; every agent stands on surfaceOf() of them. */
export const PAVE = { walk: 0.28, verge: 0.12, road: (c) => 0.14 + (6 - Math.min(c, 6)) * 0.002, mark: 0.165 };
export const KERB_M = 0.25;
/** Half the width of a painted crossing z, along the street, by its road's class (z.cls): the one number that the paint, stop lines, dropped kerbs, medians and walkers read.
 *  QCVN 07-4:2023/BXD, 2.2.3.4.3: more than 6 (4) m on a city's main roads, more than 4 (3) m on a district's, in brackets where there is little room: those are taken, our
 *  streets being built up already; QCVN 41:2024/BGTVT, appendix G 7.3: at least 3 m, wider by whole metres. Hence 5, 4 and 3 m. What is measured has its own (measured/ground.js). */
export const crossHalf = (z) => z.half ?? (z.cls <= 1 ? 5 : z.cls <= 3 ? 4 : 3) / 2;
/** The atlas's 2.5D streets, wider than true and lying across one another without a plan: pavement and kerb whole bands under the carriageways. */
export const PAVE_FLAT = { ...PAVE, walk: 0.08, kerb: 0.1 };
export const SIDEWALK = (c) => (c <= 1 ? 7 : c <= 4 ? 4.5 : 0);
/** What lies beside the carriageway, both sides together (m): a paved footway with its kerb, or (row.soft: a road out of town, or one
 *  OpenStreetMap says has none) a verge of trodden earth at the road's level. */
export const VERGE = 1.6, CLEAR = 4.5, CLEAR_MAIN = 4.75; // (CLEAR: m over the ground a street's tree keeps free: ext/game/assets.js clearStem; CLEAR_MAIN: on every road but the local streets, classes 0 to 3, TCVN 13592:2022, 9.10.2: assets.js tallerBy)
/** m from (x, y) to the edge of the nearest such road, or null: none that a crown there reaches. road: createSpace's. (9 m: what the widest street tree reaches to a side) */
export const byMain = (road, x, y) => { const n = road?.nearest(x, y, 9, (s) => road.rows[s[5]][0] <= 3); return n && n.d - n.hw < 9 ? [Math.max(0.6, n.d - n.hw), n.x - x, n.y - y] : null; };
export const sideOf = (row) => (row.soft && row[0] <= 4 ? VERGE : SIDEWALK(row[0]));

/** Where street pieces go on into one another (inside a row, and from a row to the next one that begins where it ends): per row, at each point [mx, my, d]:
 *  the corner of the shared edge per metre of half-width, and the metres by which the half-width there differs (halfway to the neighbour's, unless that is a true
 *  step). mx NaN: an open end or a bend over 60°, where the ribbons overlap as they always did. */
export function joints(rows) {
  const goes = (p, r) => p && p[0] === r[0] && p.length > 4 && r.length > 4 && p.at(-2) === r[1] && p.at(-1) === r[2];
  return rows.map((r, k) => {
    const n = (r.length - 1) >> 1, J = new Float64Array(3 * n), p = goes(rows[k - 1], r) ? rows[k - 1] : null, q = rows[k + 1] && goes(r, rows[k + 1]) ? rows[k + 1] : null, step = (o) => { const d = (widthOf(o) - widthOf(r)) / 4; return Math.abs(d) < 0.06 ? d : 0; };
    for (let i = 0; i < n; i++) {
      const x = r[1 + 2 * i], y = r[2 + 2 * i], a = i ? [r[2 * i - 1], r[2 * i]] : p && [p.at(-4), p.at(-3)], b = i + 1 < n ? [r[3 + 2 * i], r[4 + 2 * i]] : q && [q[3], q[4]];
      J[3 * i] = NaN; if (!a || !b) continue;
      const ax = x - a[0], ay = y - a[1], bx = b[0] - x, by = b[1] - y, A = Math.hypot(ax, ay), B = Math.hypot(bx, by), dot = (ax * bx + ay * by) / (A * B);
      if (!(A > 0.01 && B > 0.01 && dot > 0.5)) continue;
      J[3 * i] = -(ay / A + by / B) / (1 + dot); J[3 * i + 1] = (ax / A + bx / B) / (1 + dot); J[3 * i + 2] = i === 0 ? step(p) : i === n - 1 ? step(q) : 0;
    }
    return J;
  });
}

/** The 4 corners [ax, ay, ga, dx, dy, gd, ex, ey, ge, fx, fy, gf] of a ribbon quad along (x0, y0)→(x1, y1) of
 *  half-width hw with 0.6·hw end overlap. Heights follow smooth terrain slopes (no flat downhill overhang bars or
 *  floating cross-slope edges) while staying flat across sudden bridge-deck step cliffs. J, k: joints() of its row and its first
 *  point's number: an end that goes on into the next piece has that piece's corners, and no overlap. */
export function ribbonCorners(x0, y0, x1, y1, hw, ground, J = null, k = 0) {
  const j0 = J && J[3 * k] === J[3 * k], j1 = J && J[3 * k + 3] === J[3 * k + 3]; // (not NaN)
  const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
  const ux = dx / L, uy = dy / L, nx = -uy * hw, ny = ux * hw, el = hw * 0.6, ex = ux * el, ey = uy * el;
  const g0 = ground(x0, y0), g1 = ground(x1, y1);
  const cx0 = j0 ? x0 : x0 - ex, cy0 = j0 ? y0 : y0 - ey, cx1 = j1 ? x1 : x1 + ex, cy1 = j1 ? y1 : y1 + ey;
  const nx0 = j0 ? J[3 * k] * (hw + J[3 * k + 2]) : nx, ny0 = j0 ? J[3 * k + 1] * (hw + J[3 * k + 2]) : ny, nx1 = j1 ? J[3 * k + 3] * (hw + J[3 * k + 5]) : nx, ny1 = j1 ? J[3 * k + 4] * (hw + J[3 * k + 5]) : ny;
  const gs0 = ground(cx0, cy0), gs1 = ground(cx1, cy1);
  const capE = Math.max(0.4, el * 0.35);
  const gc0 = Math.abs(gs0 - g0) <= capE ? gs0 : g0;
  const gc1 = Math.abs(gs1 - g1) <= capE ? gs1 : g1;
  const capW = Math.max(0.4, hw * 0.35);
  const corner = (vx, vy, cx, cy, gc) => {
    const g = ground(vx, vy);
    if (Math.abs(g - gc) > capW) return gc;
    const gm = ground((cx + vx) * 0.5, (cy + vy) * 0.5);
    return Math.abs(gm - (gc + g) * 0.5) <= 0.15 ? g : gc;
  };
  const ax = cx0 + nx0, ay = cy0 + ny0, ddx = cx0 - nx0, ddy = cy0 - ny0;
  const eex = cx1 - nx1, eey = cy1 - ny1, fx = cx1 + nx1, fy = cy1 + ny1;
  return [
    ax, ay, corner(ax, ay, cx0, cy0, gc0),
    ddx, ddy, corner(ddx, ddy, cx0, cy0, gc0),
    eex, eey, corner(eex, eey, cx1, cy1, gc1),
    fx, fy, corner(fx, fy, cx1, cy1, gc1),
  ];
}

/** Flat cross-section ribbon corners for elevated bridge segments so WALK, KERB, and ROAD stay strictly planar. */
export function bridgeRibbonCorners(x0, y0, x1, y1, hw, el, ground, J = null, n = 0) {
  const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy), on = (k) => !!J && J[3 * k] === J[3 * k], j0 = on(n), j1 = on(n + 1), side = (k, i) => J[3 * k + i] * (hw + J[3 * k + 2]); // (an end that goes on into the next piece has that piece's corners, as ribbonCorners: reaching 1.2 m on over a crest it hid the paint of the next)
  const ux = dx / L, uy = dy / L, nx = -uy * hw, ny = ux * hw, e0 = j0 ? 0 : el, e1 = j1 ? 0 : el, nx0 = j0 ? side(n, 0) : nx, ny0 = j0 ? side(n, 1) : ny, nx1 = j1 ? side(n + 1, 0) : nx, ny1 = j1 ? side(n + 1, 1) : ny;
  const h0 = ground(x0, y0), h1 = ground(x1, y1), k = (h1 - h0) / L, g0 = h0 - k * e0, g1 = h1 + k * e1; // (its slope goes on over the ends: level there, a deck of 8 % was a stair of 0.1 m and one of 30 % of 0.4)
  const cx0 = x0 - ux * e0, cy0 = y0 - uy * e0, cx1 = x1 + ux * e1, cy1 = y1 + uy * e1;
  const ax = cx0 + nx0, ay = cy0 + ny0, ddx = cx0 - nx0, ddy = cy0 - ny0;
  const eex = cx1 - nx1, eey = cy1 - ny1, fx = cx1 + nx1, fy = cy1 + ny1;
  return [ax, ay, g0, ddx, ddy, g0, eex, eey, g1, fx, fy, g1];
}

/** surfaceOf(rows, ground, {width, drawn, off, groundFor, walkOf, bridgeLift}) → (x, y) → the height (m) a foot
 *  or a wheel stands on at (x, y): the highest street ribbon covering it, supporting per-row bridge/ground
 *  elevation functions without cross-talking to underpass streets.
 * @param {any[]} rows
 * @param {(x: number, y: number) => number} ground
 * @param {{width?: (row: any) => number, drawn?: (cls: number) => boolean, off?: (x: number, y: number) => number, groundFor?: (row: any) => ((x: number, y: number) => number), walkOf?: (c: number, row: any) => number, bridgeLift?: (row: any) => (((x: number, y: number) => number) | null)}} [opts] */
/** Streets on hills: level from edge to edge at the height of their uphill side, so that no hill lies over a carriageway and no line shows without its
 *  street (the low side stands on its bank or wall). It was as high as the ground under its middle at each mapped point, straight between them.
 *  rows: [cls, x0, y0, …]; half(row): m from the middle to the pavement's edge; high(row, x, y): on a bridge there, which has a height of its own.
 *  own(x, y): the streets' true height at a point of theirs, or null where it is not known (then the ground's under the middle): the street lies there and the hill
 *  is cut away (cutOf). Without `own`: as said above.
 *  edge: m from the middle to the sides of a street tile. Beside a side a street lies as its own slope there tells, whatever joins it further in: both tiles hold that piece of it, so both
 *  lay it at one height (each eased towards its own junctions, and the street had a step of up to 1.9 m on the side, on the way down from Đà Lạt).
 *  past: the next tiles' streets a little past those sides (detail/tiles.js pastSides): they weigh in on the height as they do over there, and are not given back.
 *  pin(x, y, class): the height a street's end has to keep, or null; pin.decks: [[x, y, m]] where bridges begin: there too, and a deck between two of them has a height of its own.
 *  A generator, yielding every few milliseconds, → {rows: cut every ≤ 8 m where the ground bends or falls away sideways, ground(x, y): the streets' ground there, elsewhere `ground`}. */
export function* levelRoads(rows, ground, half, /** @type {Function} */ high = () => false, own = null, /** @type {any} */ pin = null, edge = 0, /** @type {any[]} */ past = []) {
  const decks = pin?.decks || [], deckAt = (x, y) => decks.find((d) => Math.abs(d[0] - x) < 0.35 && Math.abs(d[1] - y) < 0.35);
  const N0 = rows.length, mine = rows; if (past.length) rows = rows.concat(past);
  const beside = (x, y, h) => edge > 0 && Math.abs(Math.max(Math.abs(x), Math.abs(y)) - edge) < h + 2.01;
  const STEP = 8, EASE = 0.12, LAND = 0.5, on = (r) => r.length > 4 && r[0] <= 6; // (EASE: how steeply a street comes up to a higher one it meets)
  const across = (x, y, ux, uy, h) => { let lo = Infinity, hi = -Infinity; for (const v of [-1, -0.5, 0, 0.5, 1]) { const g = ground(x - uy * h * v, y + ux * h * v); lo = Math.min(lo, g); hi = Math.max(hi, g); } return [lo, hi]; };
  // where streets meet on a hill (a point of two): one height for all of them out to the widest one's edge, a landing, before each climbs or falls
  const id = (x, y) => `${Math.round(x * 10)},${Math.round(y * 10)}`, meet = new Map();
  for (const r of rows) if (on(r)) for (let i = 1; i + 1 < r.length; i += 2) { const k = id(r[i], r[i + 1]), m = meet.get(k), h = half(r); if (m) { m.n++; m.h = Math.max(m.h, h); } else meet.set(k, { n: 1, h, x: r[i], y: r[i + 1] }); }
  for (const [k, m] of meet) { if (m.n > 1 && !(own && past.length && m.n === 2 && Math.abs(Math.max(Math.abs(m.x), Math.abs(m.y)) - edge) < 0.02) /* (the tile's side cuts one road in two: no meeting) */) { const [a, b] = across(m.x, m.y, 1, 0, m.h), [c, d] = across(m.x, m.y, 0, 1, m.h); if (Math.max(b - a, d - c) > 0.1) continue; } meet.delete(k); }
  yield; const cut = []; for (let j = 0; j < rows.length; j++) { cut.push(split(rows[j])); if (j % 100 === 99) yield; }
  function split(r) {
    if (!on(r)) return r;
    const h = half(r), /** @type {any} */ out = [r[0], r[1], r[2]], ws = r.ws && [r.ws[0]], ends = []; let more = false, D = 0;
    for (let i = 1; i + 1 < r.length; i += 2) { if (i > 1) D += Math.hypot(r[i] - r[i - 2], r[i + 1] - r[i - 1]); const m = meet.get(id(r[i], r[i + 1])); if (m) ends.push(D - m.h - LAND, D + m.h + LAND); } D = 0;
    for (let i = 3; i + 1 < r.length; i += 2) {
      const x0 = r[i - 2], y0 = r[i - 1], dx = r[i] - x0, dy = r[i + 1] - y0, L = Math.hypot(dx, dy); let n = Math.max(1, Math.ceil(L / STEP));
      if (n > 1) {
        const g0 = ground(x0, y0), g1 = ground(r[i], r[i + 1]); let bends = false;
        for (let k = 1; k < n && !bends; k++) { const t = k / n, x = x0 + dx * t, y = y0 + dy * t, [lo, hi] = across(x, y, dx / L, dy / L, h); bends = hi - lo > 0.3 || Math.abs(ground(x, y) - g0 - (g1 - g0) * t) > 0.15; }
        if (!bends) n = 1; else more = true;
      }
      let T = Array.from({ length: n - 1 }, (_, k) => (k + 1) / n);
      // (beside a tile's side on the lines of a net of 8 m that both tiles share, wherever each has cut the street)
      if (edge && [0, 0.25, 0.5, 0.75, 1].some((t) => beside(x0 + dx * t, y0 + dy * t, h + L / 8))) { T = T.filter((t) => !beside(x0 + dx * t, y0 + dy * t, h)); for (const [a, d] of [[x0, dx], [y0, dy]]) if (Math.abs(d) > 0.1) for (let g = Math.ceil(Math.min(a, a + d) / STEP) * STEP; g < Math.max(a, a + d); g += STEP) { const t = (g - a) / d; if (t > 0.1 / L && t < 1 - 0.1 / L && beside(x0 + dx * t, y0 + dy * t, h)) { T.push(t); more = true; } } }
      for (const e of ends) { const t = (e - D) / L; if (t > 0.02 && t < 0.98) { T.push(t); more = true; } } D += L;
      for (const [x, y] of decks) { const t = ((x - x0) * dx + (y - y0) * dy) / (L * L); if (t > 0.35 / L && t < 1 - 0.35 / L && Math.hypot(x - x0 - dx * t, y - y0 - dy * t) < 0.3) { T.push(t); more = true; } }
      T.sort((a, b) => a - b); T.push(1);
      for (const t of T) { out.push(t < 1 ? x0 + dx * t : r[i], t < 1 ? y0 + dy * t : r[i + 1]); if (ws) { const a = r.ws[(i - 3) / 2], b = r.ws[(i - 1) / 2]; ws.push(a + (b - a) * t); } }
    }
    if (!more) return r;
    for (const k of Object.keys(r)) if (!(+k >= 0)) out[k] = r[k];
    out.src = r.src ?? r; if (ws) out.ws = ws; return out;
  }
  // how far each point is raised over the ground under its middle; streets that meet are raised alike and come down along their way
  const pts = new Map(), P = []; for (let j = 0; j < cut.length; j++) { const r = cut[j]; if (j % (own ? 15 : 100) === 14) yield; P.push(!on(r) ? null : Array.from({ length: (r.length - 1) >> 1 }, (_, i) => {
    const x = r[1 + 2 * i], y = r[2 + 2 * i], a = Math.max(0, i - 1), b = Math.min(((r.length - 1) >> 1) - 1, i + 1), la = Math.hypot(x - r[1 + 2 * a], y - r[2 + 2 * a]) || 1, lb = Math.hypot(r[1 + 2 * b] - x, r[2 + 2 * b] - y) || 1, dx = (x - r[1 + 2 * a]) / la + (r[1 + 2 * b] - x) / lb, dy = (y - r[2 + 2 * a]) / la + (r[2 + 2 * b] - y) / lb, L = Math.hypot(dx, dy) || 1; // (its way there from the directions of both pieces, however far each is cut: two tiles cut them unlike)
    const c = ground(x, y), [lo, hi] = across(x, y, dx / L, dy / L, half(r)), t = Math.min(1, Math.max(0, (hi - lo - 0.3) / 0.7)), k = id(x, y);
    let p = pts.get(k); if (!p) pts.set(k, (p = { x, y, c, up: 0, k: 0 })); if (p.deck) return p; const dk = decks.length ? deckAt(x, y) : null; if (dk) { p.H = dk[2]; p.end = p.pin = p.deck = true; p.high = false; p.up = p.o = dk[2] - c; p.k = 1; return p; } const z = own?.(x, y); const up = (z == null || (own && pin)) && high(r, x, y); if (up) { p.high = true; p.d = Math.max(p.d ?? -Infinity, own && pin && +up || 0); /* (a street tile: the deck's height, to which the road beside it comes) */ } if (p.high) { p.up = p.d; p.k = 0; } else if (own) { p.up = p.o = (z ?? c) - c; p.k = 1; } else { p.up = p.u0 = Math.max(p.up, t ? hi - c : 0); p.k = Math.max(p.k, t); const z = pin && !p.high && (!i || i === ((r.length - 1) >> 1) - 1) ? pin(x, y, r[0]) : null; if (z != null) { p.H = z; p.end = p.pin = true; p.up = z - c; p.k = 1; } else if (!p.high && beside(x, y, half(r))) { p.H = Math.max(p.H ?? -Infinity, c + p.up); p.end = p.pin = true; } } return p;
  })); }
  yield;
  const lands = new Map(); // a meeting → the points of its landing, its own among them
  for (const l of P) if (l) for (let i = 0; i < l.length; i++) {
    const k = id(l[i].x, l[i].y), m = meet.get(k); if (!m) continue; let s = lands.get(k); if (!s) lands.set(k, (s = new Set())); s.add(l[i]);
    for (const w of [-1, 1]) for (let j = i + w, d = 0; l[j]; j += w) { d += Math.hypot(l[j].x - l[j - w].x, l[j].y - l[j - w].y); if (d > m.h + LAND + 0.3) break; s.add(l[j]); }
  }
  // (without `own`: a landing's height once, from the ground alone, the highest where landings share a point, and nothing eases into one. Each round took the points the last one had raised for
  //  ground: a junction on a hill of 30 % lifted itself by its own rise five times, streets stood 9 to 13 m in the air at Đà Lạt)
  if (!own) for (const [k, s] of lands) { const b = pts.get(k)?.high; let H = -Infinity; for (const p of s) H = Math.max(H, p.c + p.up); if (b) H = pts.get(k).c; for (const p of s) if (!p.high && (b || !p.end)) { p.H = b ? H : Math.max(p.H ?? -Infinity, H); p.end = b; } }
  const flat = () => { if (!own) { for (const s of lands.values()) for (const p of s) if (p.H != null) { p.up = p.H - p.c; p.k = 1; } return; } for (const [k, s] of lands) { let H = 0, n = 0; for (const p of s) if (!p.high) { H += p.c + p.up; n++; } H /= n || 1; /* (not the ground under a deck that begins here: that hill is no street, and lifted the street 0.8 m over the deck's end) */ if (pts.get(k)?.high || pts.get(k)?.deck) { if (pin) continue; /* (a street tile: the road beside a bridge comes to it by its own slope, core/profile.js pinned; level for 8 m on a steep hill it ended in a wall of 5 m) */ H = pts.get(k).c; } for (const p of s) if (!p.high) { p.up = H - p.c; p.k = 1; } } };
  for (let n = 0; n < 4; n++) {
    flat();
    if (!own) for (const l of P) if (l) {
      const pass = (p, q) => { if (!q.high && q.H == null) q.up = Math.max(q.up, p.up - EASE * Math.hypot(p.x - q.x, p.y - q.y)); };
      for (let i = 1; i < l.length; i++) pass(l[i - 1], l[i]); for (let i = l.length - 1; i > 0; i--) pass(l[i], l[i - 1]);
    }
  }
  // (between two landings further apart in height than the ease can climb: one even slope from the one to the other, not the ease and then a wall at the lower one)
  if (!own) for (const l of P) if (l) for (let i = 0, j; i < l.length; i = j) {
    for (j = i + 1; j < l.length && l[j].H == null; ) j++; const a = l[i], b = l[j]; if (a.H == null || !b || j < i + 2) continue;
    const D = [0]; for (let k = i + 1; k <= j; k++) D.push(D[k - i - 1] + Math.hypot(l[k].x - l[k - 1].x, l[k].y - l[k - 1].y));
    const L = D[j - i], up = b.H - a.H; if (Math.abs(up) > EASE * L) for (let k = i + 1; k < j; k++) { const q = l[k]; if (!q.high) q.up = Math.max(q.u0, Math.min(q.up, a.H + (up * D[k - i]) / L - q.c)); }
  }
  flat();
  // (the street tiles only: in the scene squares it laid kerbs over the carriageway at 43 % more places. A graded road, class 0 to 3, goes through a meeting at its own height; the others come to it, and leave it again evenly. By the mean of all that meet there a
  //  lane that lay higher lifted the road 0.4 m, over a few decimetres)
  if (own && pin) {
    const main = new Map(); P.forEach((l, j) => { if (l && cut[j][0] <= 3) l.forEach((p, i) => { const k = id(p.x, p.y); if (!meet.has(k) || p.high) return; const c = cut[j][0] + (!i || i === l.length - 1 ? 0.5 : 0), q = l[Math.max(0, i - 1)], t = l[Math.min(l.length - 1, i + 1)], w = Math.round((Math.atan2(t.y - q.y, t.x - q.x) / Math.PI + 1) * 50) % 50, m = main.get(k); if (!m || c < m.c || (c === m.c && w < m.w)) main.set(k, { c, l, i, w }); }); }); // (w: of two alike by the way they lie, not by which comes first: two tiles have them in unlike order)
    const was = new Map(); for (const q of lands.values()) for (const p of q) was.set(p, p.up);
    const kept = new Set(); for (const [k, { l, i }] of main) for (const p of lands.get(k) || []) if (l.includes(p) && !p.high) { p.up = p.o; kept.add(p); }
    for (const l of P) if (l) for (let i = 0; i < l.length; i++) {
      const M = main.get(id(l[i].x, l[i].y)), o = l[i]; if (!M || M.l === l) continue;
      const a = M.l[Math.max(0, M.i - 1)], b = M.l[Math.min(M.l.length - 1, M.i + 1)], L = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, sl = Math.max(-0.15, Math.min(0.15, (b.c + b.o - a.c - a.o) / L || 0)), R = meet.get(id(o.x, o.y)).h + LAND + 0.3;
      for (const w of [-1, 1]) {
        let d = 0, dz = 0, d0 = 0; const far = []; for (let j = i + w; l[j] && !l[j].high; j += w) {
          const p = l[j]; d += Math.hypot(p.x - l[j - w].x, p.y - l[j - w].y);
          if (d <= R && !kept.has(p)) { const up = o.c + o.up + sl * ((p.x - o.x) * ux + (p.y - o.y) * uy) - p.c; dz = up - p.o; d0 = d; p.up = up; kept.add(p); } else { far.push([p, d]); if (kept.has(p) || d - d0 > 10 * Math.abs(dz)) break; }
        }
        const D = far.length ? Math.max(0.1, Math.min(far[far.length - 1][1] - d0, 10 * Math.abs(dz))) : 0; for (const [p, e] of far) if (!kept.has(p)) p.up += dz * Math.max(0, 1 - (e - d0) / D);
      }
    }
    // (a small street that such a road lifts takes the next meeting on its way up too: the whole landing, or the others there ran against it, a wall of up to 10 m within a landing's width)
    for (const [k, q] of lands) { const o = pts.get(k), r = main.has(k) || !o || o.high ? 0 : o.up - was.get(o); if (Math.abs(r) > 0.05) for (const p of q) if (!p.high && !kept.has(p) && p.up === was.get(p)) p.up += r; }
    // (on level ground a meeting has no landing: there the point itself is one)
    const first = new Map(); for (const l of P) if (l) for (const p of l) if (!p.high && !p.deck && !was.has(p) && Math.abs(p.up - p.o) > 0.05) { const m = first.get(p); if (!m) first.set(p, l); else if (m !== l) lands.set(id(p.x, p.y), new Set([p])); }
  }
  // (and a small street comes to a meeting evenly, 1 in 10, or within EVEN m where that is not enough: it lies on the highest ground across it, at a meeting on that across the other one too, and
  //  within a few metres it was down again: a hump of 1 to 1.5 m at every other corner on a hill. EVEN: less than what a tile knows of the next one's streets, so both sides of a seam have it)
  if (own && pin) { const EVEN = 25, on = new Set(); for (const q of lands.values()) for (const p of q) on.add(p); const at = (p) => on.has(p); /* (the whole landing, level as it is) */ P.forEach((l, j) => { if (!l || cut[j][0] <= 3) return; let D = 0; const d = l.map((p, i) => (D += i ? Math.hypot(p.x - l[i - 1].x, p.y - l[i - 1].y) : 0)), M = []; l.forEach((p, i) => { if (at(p) && !p.high) M.push(i); });
    if (M.length) for (let i = 0, n = 0; i < l.length; i++) { while (M[n] < i) n++; const p = l[i]; if (p.high || p.deck || p.pin || at(p)) continue; let lo = -Infinity, hi = Infinity; const A = M[n - 1], B = M[n];
      for (const m of [A, B]) { const e = m == null ? EVEN : Math.abs(d[m] - d[i]); if (e < EVEN) { const k = Math.max(0.1 * e, (Math.abs(l[m].up - p.up) * e) / EVEN); lo = Math.max(lo, l[m].up - k); hi = Math.min(hi, l[m].up + k); } }
      const v = lo <= hi ? Math.max(lo, Math.min(hi, p.up)) : l[A].up + ((l[B].up - l[A].up) * (d[i] - d[A])) / (d[B] - d[A] || 1), e = Math.min(A == null ? 1e3 : d[i] - d[A], B == null ? 1e3 : d[B] - d[i]);
      if (p.v == null || e < p.e - 0.01 || (e < p.e + 0.01 && v < p.v)) { p.v = v; p.e = e; } /* (one point of two rows, as at a tile's side: by its nearer meeting, not by the row that comes last; the two tiles have them in unlike order) */ } });
    for (const l of P) if (l) for (const p of l) if (p.v != null) { p.up = p.v; p.v = null; } }
  // (from a pinned end, the scene square's own street, it climbs to its height 1 in 5, or evenly to the first meeting where that is nearer: the square's lies in its cut, the tile's stood 1 m over it, a wall across the street)
  if (pin || edge) for (const l of P) if (l) for (let i = 0; i < l.length; i++) for (const w of [1, -1]) if (l[i].pin) {
    const on = [], a = l[i]; let k = 0.2, d = 0; for (let j = i + w; l[j] && !l[j].high; j += w) { const q = l[j]; d += Math.hypot(q.x - l[j - w].x, q.y - l[j - w].y); if (q.pin) break; if (meet.has(id(q.x, q.y))) { k = Math.max(k, (q.c + q.up - a.H) / d); break; } on.push([q, d]); }
    for (const [q, e] of on) q.up = Math.max(Math.min(q.up, Math.max(0, a.H + k * e - q.c)), a.H - k * e - q.c);
  }
  yield; const root = new Map(), side = new Map(); if (past.length) P.forEach((l, j) => { if (l) for (const p of [l[0], l.at(-1)]) if (Math.abs(Math.max(Math.abs(p.x), Math.abs(p.y)) - edge) < 0.02) { const q = side.get(p); if (q == null) side.set(p, j); else if (j >= N0 && !root.has(j) && cut[q][0] === cut[j][0]) root.set(j, q); } }); // (a street goes on past the side: one road, not two that meet)
  const segs = []; P.forEach((l, j) => { if (l) for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i]; if (own ? (!a.high && !b.high && !(a.deck && b.deck)) || (pin && a.high !== b.high) : (a.up > 0 || b.up > 0) && !(a.deck && (b.high || b.deck)) && !(b.deck && a.high)) segs.push(Object.assign([0, a.x, a.y, b.x, b.y], { a, b, hw: half(cut[j]), h: half(cut[j]) + 1, r: root.get(j) ?? j, wk: SIDEWALK(cut[j][0]) / 2, soft: !!(cut[j].soft ?? cut[j].src?.soft) })); } });
  if (!segs.length) return { rows: mine, ground };
  // (`from`, `to`: the road goes on from here to the next piece; where it does not, its last slope is taken to go on)
  const goes = new Map(); for (const s of segs) for (const p of [s.a, s.b]) { const m = goes.get(p) || goes.set(p, new Map()).get(p); m.set(s.r, (m.get(s.r) || 0) + 1); } // (told by the point the two share: past a tile's side the road goes on in another row)
  for (const s of segs) { s.dz = s.b.c + s.b.up - s.a.c - s.a.up; s.from = goes.get(s.a).get(s.r) > 1; s.to = goes.get(s.b).get(s.r) > 1; }
  const R = new Int32Array(64), N = new Float64Array(64), Z = new Float64Array(64), C = new Int32Array(64), HZ = new Float64Array(64), KZ = new Float64Array(64), grid = segGrid(segs, (s) => s.h, 8) /* (the pieces are 8 m and less: in cells of 20 m each question went through dozens of them) */, K = (p) => Math.max(p.k, Math.min(1, Math.abs(p.up) / 0.3)) /* (abs: a bridge that begins in a cutting lies under the hill: the road went up the hill to it, a wall of 5.6 m) */, E = 0.02, HI = new Int32Array(256), HR = new Int32Array(256);
  // (what is asked of a piece at every place, worked out once: [x, y, dx, dy, length, reach, height at its beginning, at its end, K there, there, goes on before, after])
  const W12 = 12, T12 = new Float64Array(segs.length * W12); segs.forEach(({ a, b, h, from, to }, i) => T12.set([a.x, a.y, b.x - a.x, b.y - a.y, Math.hypot(b.x - a.x, b.y - a.y) || 1e-6, h, a.c + a.up, b.c + b.up, K(a), K(b), from ? 1 : 0, to ? 1 : 0], i * W12));
  const RD = Float64Array.from(segs, (q) => q.r), DZ = Float64Array.from(segs, (q) => q.dz);
  // Where two arms of one road lie beside each other (a hairpin) they run into one another as two roads do: the height was the nearer arm's alone, a wall of 1 to 15 m on the line between them.
  // How much of it is so tells the length of road i in reach of (x, y), in half widths, over what a straight one has there: → [0 none … 1 folded, height, K], the height then the mean along
  // the way by how near each piece lies (the weight of two roads, w = (1 - N)² / (N + E) with N = d² / h², summed in closed form); null: straight, its nearest place tells its height.
  const fold = (i, m, x, y) => {
    let l = -2 * Math.sqrt(1 - N[i]) - 0.1, W = 0, H = 0, Q = 0;
    for (let go = 0; go < 2; go++) { if (go && l <= 0) return null; for (let q = 0; q < m; q++) if (HR[q] === i) {
      const s = HI[q] * W12, ax = T12[s], ay = T12[s + 1], dx = T12[s + 2], dy = T12[s + 3], L = T12[s + 4], sh = T12[s + 5], from = T12[s + 10], to = T12[s + 11], t0 = ((x - ax) * dx + (y - ay) * dy) / (L * L), o = ((x - ax) * dy - (y - ay) * dx) / (L * sh), o2 = o * o; if (o2 >= 1) continue;
      const X = Math.sqrt(1 - o2), u = from ? Math.max(-X, (-t0 * L) / sh) : -X, v = to ? Math.min(X, ((1 - t0) * L) / sh) : X; if (!(v > u)) continue; if (!go) { l += v - u; continue; }
      const c2 = o2 + E, c = Math.sqrt(c2), B = 1 + E, u2 = u * u, v2 = v * v;
      const w = (B * B * (Math.atan(v / c) - Math.atan(u / c))) / c - (2 * B - c2) * (v - u) + (v2 * v - u2 * u) / 3, wx = (B * B * Math.log((c2 + v2) / (c2 + u2))) / 2 - (B - c2 / 2) * (v2 - u2) + (v2 * v2 - u2 * u2) / 4;
      const za = T12[s + 6], ka = T12[s + 8], g = (wx * sh) / L + w * (t0 < 0 && !from ? 0 : t0 > 1 && !to ? 1 : t0); W += w; H += za * w + (T12[s + 7] - za) * g; Q += ka * w + (T12[s + 9] - ka) * g; // (past a road's end its height is the end's)
    } }
    return W > 1e-9 ? [Math.min(1, l / 0.3), H / W, Q / W] : null;
  };
  pts.clear(); // (only the building asked for them; ground below would hold them as long as it lives)
  return { rows: past.length ? cut.slice(0, N0) : cut, segs, ground: (x, y) => {
    let n = 0, m = 0, hill = NaN; // (hill: the ground here, asked once. Where bands of several lie over one another: from the height of the one to that of the other, by how near the middle of each is, never a step)
    const near = grid.cell(x, y); if (near) for (let e = 0; e < near.length; e++) { // (no closure and nothing but numbers: a town with its own heights asks this a million times while it is built)
      const q = near[e], s = q * W12, dx = T12[s + 2], dy = T12[s + 3], px = x - T12[s], py = y - T12[s + 1], h = T12[s + 5], L = T12[s + 4], o = px * dy - py * dx; if (o * o > 1.000001 * h * h * L * L) continue;
      const L2 = dx * dx + dy * dy || 1, t = Math.min(1, Math.max(0, (px * dx + py * dy) / L2)), ex = px - t * dx, ey = py - t * dy, d = (ex * ex + ey * ey) / (h * h); if (d > 1) continue;
      const r = RD[q]; let i = 0; while (i < n && R[i] !== r) i++; if (i > 63) continue; if (i === n) { n++; N[i] = Infinity; C[i] = 0; } C[i]++; if (m < 256) { HR[m] = i; HI[m++] = q; } if (d >= N[i]) continue;
      R[i] = r; N[i] = d; HZ[i] = T12[s + 6] + DZ[q] * t; KZ[i] = T12[s + 8] * (1 - t) + T12[s + 9] * t;
    }
    for (let i = 0; i < n; i++) {
      const e = C[i] > 1 ? fold(i, m, x, y) : null, h = e ? HZ[i] + (e[1] - HZ[i]) * e[0] : HZ[i], k = e ? Math.min(1, Math.max(0, KZ[i] + (e[2] - KZ[i]) * e[0])) : KZ[i];
      if (k < 1 && hill !== hill) hill = ground(x, y);
      Z[i] = k >= 1 ? h : hill * (1 - k) + h * k; if (!own && k < 1) Z[i] = Math.max(Z[i], hill);
    }
    if (n < 2) return n ? Z[0] : ground(x, y); let W = 0, H = 0; for (let i = 0; i < n; i++) { const w = (1 - N[i]) ** 2 / (N[i] + 0.02) + 1e-9; W += w; H += w * Z[i]; } return H / W;
  } };
}
/** The hill cut away over streets lying at their own height (levelRoads with `own`): the highest the ground may be, on a raster over the square, and the banks
 *  beside the streets. One raster for all: the drawn ground leaves out what is above it (materials.js cutAway), feet, trees and houses stand on the lower of the two.
 *  sink: m the raster lies under a bank's face, for who draws no `under` (the street tiles: a point every 2 m let the hill out through the face). segs: levelRoads'; ground: the uncut one; free(x, y): m from there to the nearest house; wet(x, y); drawn(x, y): a street or its pavement is drawn there. A generator, → {n, step, half, z: Float32Array (row 0 south), at(x, y),
 *  banks: [[x, y, h, ux, uy, r, s] | null, …]: along each street's sides its edge, the edge's height, the way out, m out to where the hill is met, m up a metre}. */
export const HEM = 1.2; // m a bank goes on over the hill's top
export const CUT_S = [1.5, 2.5, 8]; // m up a metre out: earth, a steep cut, a wall
export function* cutOf(segs, ground, half, /** @type {Function} */ free = () => 99, /** @type {Function} */ wet = () => false, drawn = null, step = 2, sink = 0) {
  const n = Math.round((2 * half) / step) + 1, z = new Float32Array(n * n).fill(1e4), road = new Uint8Array(sink ? n * n : 0), rim = new Uint8Array(n * n), /** @type {any} */ banks = [], key = (p) => `${Math.round(p.x * 4)} ${Math.round(p.y * 4)}`, ends = new Map(), K = 6, all = segs.slice(); let did = 0;
  for (const { a, b } of segs) for (const [p, q] of [[a, b], [b, a]]) { const k = key(p), L = Math.hypot(q.x - p.x, q.y - p.y) || 1, l = ends.get(k); (l || ends.set(k, []).get(k)).push([(q.x - p.x) / L, (q.y - p.y) / L]); }
  for (const { a, b, hw, wk, soft, r } of segs) for (const [p, q] of [[a, b], [b, a]]) if (ends.get(key(p)).length === 1) { // (a street's end, drawn square and 0.6 of its half width further: ribbonCorners)
    const L = Math.hypot(p.x - q.x, p.y - q.y) || 1, e = { ...p, x: p.x + ((p.x - q.x) / L) * hw * 0.6, y: p.y + ((p.y - q.y) / L) * hw * 0.6 }; all.push(Object.assign([0, p.x, p.y, e.x, e.y], { a: p, b: e, hw, wk, soft, r, last: true }));
  }
  let G = /** @type {any} */ (new Float64Array(n * n).fill(NaN)); /* (let go below: at() and street() live as long as the city, and with them all this function knows) */ const hill = (k, x, y) => (G[k] === G[k] ? G[k] : (G[k] = ground(x, y))); // (a point of the raster lies beside five to ten pieces of street, and the ground there is asked of the country's relief)
  const mid = segGrid(all, (q) => q.hw), UNDER = [PAVE.road(6) - 0.03, PAVE.walk - 0.03]; let under = 0; yield; // (UNDER: ground this high over a street's own height is still covered, by its carriageway, by its pavement: there nothing is cut and no bank stands)
  let sill = 0, bed = false; /* (a stream's: r of -1e6 or lower. No strip beside it is taken away) */ const post = (x, y, h, ux, uy, open) => { // (one place on a street's edge: how far out, and how steep, up to the hill)
    const at = (q) => ground(x + ux * q, y + uy * q); let r = 0, s = CUT_S[0];
    if (at(0) > h + under && (open ?? mid.clear(x + ux * 0.6, y + uy * 0.6, 1) > 0)) { const room = free(x, y); find: for (s of CUT_S) for (let q = 0.25; q <= 8; q += 0.25) if (h + s * q >= at(q)) { if (s < 8 && q > room) break; r = q; break find; } if (!r) r = 8; }
    // (another street within 16 m, no further above or below than 0.6 of that, no house between: the strip between them is taken away with the hill, from the one's height to the other's; two banks left a ridge of earth in every median. The street tiles only)
    if (r && sink && !bed) { let to = null, w = 1; for (; w <= 16 && to == null; w++) mid.visit(x + ux * w, y + uy * w, 0, (q) => { if (all[q[5]].r <= -1e6) return;
      const dx = q[2] - q[0], dy = q[3] - q[1], t = Math.min(1, Math.max(0, ((x + ux * w - q[0]) * dx + (y + uy * w - q[1]) * dy) / (dx * dx + dy * dy || 1))), { a, b, hw } = all[q[5]]; if (Math.hypot(x + ux * w - q[0] - t * dx, y + uy * w - q[1] - t * dy) < hw) to = a.c + a.up + (b.c + b.up - a.c - a.up) * t; });
      w--; if (to != null && Math.abs(to - h) < 0.6 * w && free(x, y) >= w / 2) { r = w / 2; s = Math.min((to - h) / w, 1); } }
    if (r && (wet(x, y, bed) || wet(x + ux * r, y + uy * r, bed))) r = 0; // (a river's shore is no hill)
    return [x, y, h, ux, uy, r, r ? Math.min(s, (Math.max(0, at(r) - h) + 0.05) / r) : s, 0, s, bed, sill]; // (its top ends 5 cm over the hill: r goes by quarter metres, and a full slope stood over the ground behind it, a ridge beside the street. Last: the slope it was chosen for)
  };
  for (const { a, b, hw, wk, last, soft, r: kind } of all) { bed = kind <= -1e6; sill = wk > 0 ? (soft ? PAVE.verge : PAVE.walk) : 0;
    under = UNDER[wk > 0 ? 1 : 0];
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy); if (L < 0.05) continue;
    const m = Math.max(1, Math.ceil(L / 4)), ha = a.c + a.up, hb = b.c + b.up, tx = dx / L, ty = dy / L, nx = -ty, ny = tx, side = [], W = Math.max(1, Math.ceil(hw / 2));
    // where just two lines meet at under 90 degrees of a bend both end their banks on the bisector: one line, no gap
    const bend = (p, g) => { const l = last ? [] : ends.get(key(p)) || []; if (l.length !== 2) return null; const o = l.find((d) => d[0] * tx * g + d[1] * ty * g > -0.999) || l[1], q = [tx + o[0] * g, ty + o[1] * g], Q = Math.hypot(...q), c = (q[0] * tx + q[1] * ty) / Q; return c > 0.7 ? [-q[1] / Q, q[0] / Q, hw / c] : null; }, A = bend(a, -1), B = bend(b, 1);
    for (const w of [1, -1]) side.push(Array.from({ length: m + 1 }, (_, i) => { const t = i / m, [ox, oy, e] = (i ? i === m && B : A) || [nx, ny, hw]; return post(a.x + dx * t + ox * w * e, a.y + dy * t + oy * w * e, ha + (hb - ha) * t, ox * w, oy * w); }));
    // round each end: a fan about a joint (the outer side of a bend), a square front with two corners at the street's end
    const fan = (p, h, g, square) => {
      const l = [], turn = (k, ox) => { const c = Math.cos((k / K) * Math.PI), e = Math.sin((k / K) * Math.PI) * g, ux = nx * c + tx * e, uy = ny * c + ty * e, r = square ? 0 : hw; l.push(post(p.x + nx * ox + ux * r, p.y + ny * ox + uy * r, h, ux, uy, square)); };
      for (let k = 0; k <= K / 2; k++) turn(k, square == null ? 0 : hw); if (square != null) for (let i = 1; i <= W; i++) turn(K / 2, hw - (2 * hw * i) / W); for (let k = K / 2 + 1; k <= K; k++) turn(k, square == null ? 0 : -hw); return l;
    };
    const front = last ? mid.clear(b.x + tx * (hw + 0.3), b.y + ty * (hw + 0.3), 1) > 0 : undefined, F = [last || A ? null : fan(a, ha, -1), B ? null : fan(b, hb, 1, front)]; if (last && a.wall) for (const q of F[1]) q[5] = 0; // (a culvert's head stands there: the earth goes on behind it, no bank)
    for (const l of side) if (l.some((q) => q[5])) banks.push(...l, null);
    for (const l of F) if (l?.some((q) => q[5])) banks.push(...l.map((q) => (q[5] ? q : null)), null);
    const out = 8 + 1.5 * step + hw, i0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - out + half) / step)), i1 = Math.min(n - 1, Math.ceil((Math.max(a.x, b.x) + out + half) / step)), j0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - out + half) / step)), j1 = Math.min(n - 1, Math.ceil((Math.max(a.y, b.y) + out + half) / step));
    for (let v = j0; v <= j1; v++) for (let u = i0; u <= i1; u++) {
      const x = u * step - half, y = v * step - half, px = x - a.x, py = y - a.y, al = px * tx + py * ty, lat = px * nx + py * ny, over = al < 0 ? al : al > L ? al - L : 0, sq = last && over > 0; if (last && al < 0) continue;
      const d = sq ? Math.hypot(Math.max(0, Math.abs(lat) - hw), over) : Math.hypot(lat, over) - hw; if (d > 8 + 1.5 * step) continue;
      const t = Math.min(1, Math.max(0, al / L)), h = ha + (hb - ha) * t; let q;
      if (!over) q = side[lat >= 0 ? 0 : 1][Math.round(t * m)];
      else if (!F[over < 0 ? 0 : 1]) q = side[lat >= 0 ? 0 : 1][over < 0 ? 0 : m];
      else { const l = F[over < 0 ? 0 : 1], o = sq ? (Math.abs(lat) <= hw ? null : lat - Math.sign(lat) * hw) : lat, k = o == null ? 0 : Math.round((Math.atan2(Math.abs(over), o) / Math.PI) * K); q = l[o == null ? K / 2 + Math.round(((hw - lat) / (2 * hw)) * W) : k + (sq && lat < 0 ? W : 0)]; }
      if (bed && d > 0) { // (the ground ends a hand behind the bank's top, or the wall: the point beyond it stands as high as brings the line between the points to the ground there. Else the ground hung up to two metres out over the bed, in steps)
        const g = hill(v * n + u, x, y), over = d - (q[5] ? q[5] + 0.3 : 0), deep = (e) => g - (e <= 0 ? h : h + q[6] * e - sink), k = v * n + u; if (over >= step) continue; const c = over <= 0 ? h + q[6] * d - sink : g + (Math.max(0.1, deep(d - step)) * over) / (step - over); if (c < z[k]) { z[k] = c; rim[k] = +(over > 0); } continue;
      }
      if (d > q[5] + 1.5 * step) continue;
      const g = hill(v * n + u, x, y), lid = h + UNDER[0] + (-d < wk ? (UNDER[1] - UNDER[0]) * (1 + d / wk) : 0), c = d <= 0 ? (g <= lid ? lid : h) : d <= q[5] ? h + q[6] * d - sink : Math.max(h + q[6] * d, g + 1), k = v * n + u; if (c < z[k]) { z[k] = c; rim[k] = 0; } if (sink && d <= 0 && !bed) road[k] = 1;
    }
    if ((did += m) > 12) { did = 0; yield; }
  }
  const at = (x, y) => {
    const fx = (x + half) / step, fy = (y + half) / step; if (!(fx >= 0 && fy >= 0 && fx <= n - 1 && fy <= n - 1)) return 1e4;
    const i = Math.min(n - 2, fx | 0), j = Math.min(n - 2, fy | 0), u = fx - i, v = fy - j, k = j * n + i; return (z[k] * (1 - u) + z[k + 1] * u) * (1 - v) + (z[k + n] * (1 - u) + z[k + n + 1] * u) * v;
  };
  // (what is left of the hill between two streets that lie within 22 m along or across, no house on it: taken away as in post, which looks straight out from a street alone; at a crossing it left a pyramid in each middle strip. The street tiles only)
  if (sink) for (const [A, B] of [[1, n], [n, 1]]) { for (let v = 0; v < n; v++) for (let u = 0, w = -1; u < n; u++) {
    const k = v * B + u * A; if (!road[k]) continue; const G = u - w, k0 = v * B + w * A; if (w >= 0 && G > 1 && G * step <= 22 && Math.abs(z[k] - z[k0]) < 0.6 * G * step) {
      const X = (q) => ((q % n) * step) - half, Y = (q) => Math.floor(q / n) * step - half; let clear = true; for (let q = k0 + A; q < k; q += A) if (free(X(q), Y(q)) < step / 2 || wet(X(q), Y(q))) { clear = false; break; }
      if (clear) for (let q = k0 + A, i = 1; q < k; q += A, i++) z[q] = Math.min(z[q], z[k0] + ((z[k] - z[k0]) * i) / G - sink); } w = u; } yield; }
  // (a bank ends where another street's cut has taken the hill it leans on: at a crossing the banks of the one road stood as wedges in the other's middle strip. The street tiles only)
  if (sink) { const cut = new Set();
  for (const q of banks) if (q?.[5] && (q[8] < 8 || q[5] >= 8)) for (let d = 0.5; d <= q[5]; d += 0.25) { const z1 = at(q[0] + q[3] * d, q[1] + q[4] * d) + sink; if (q[2] + q[6] * d - z1 > 0.75) { q[5] = d; q[6] = Math.min(q[6], (z1 - q[2]) / d); cut.add(q); break; } }
  // (and the places beside such a one go down to it: a single long one between two short ones stood up as a spike)
  const near = (p, q) => { if (q?.[5] && p && cut.has(p)) { const r = p[5] + 0.5 + Math.hypot(p[0] - q[0], p[1] - q[1]); if (r < q[5]) { q[5] = r; cut.add(q); } } }; for (let i = 1; i < banks.length; i++) near(banks[i - 1], banks[i]); for (let i = banks.length - 1; i > 0; i--) near(banks[i], banks[i - 1]);
  for (const q of banks) if (q?.[5]) { const top = Math.max(...[0, 2].map((d) => at(q[0] + q[3] * (q[5] + d), q[1] + q[4] * (q[5] + d)))) + sink; if (q[2] + q[6] * q[5] - top > 1) q[6] = Math.max(0, top - q[2]) / q[5]; } } // (nor does any stand free: a bank is as high as the ground behind it)
  for (const q of banks) if (q?.[5] && q[10]) { const top = q[5] * q[6], up = Math.min(q[10], top); q[2] += up; q[6] = (top - up) / q[5]; } // (behind a pavement its foot is as high as that: from the street's own level it left a gutter 0.3 m deep and as narrow as a foot along every cut street)
  const foot = (x, y) => { let c = at(x, y); mid.visit(x, y, 1, (q) => { const { a, b, hw } = all[q[5]], ex = b.x - a.x, ey = b.y - a.y, L2 = ex * ex + ey * ey || 1, u = Math.max(0, Math.min(1, ((x - a.x) * ex + (y - a.y) * ey) / L2)), d = Math.hypot(x - a.x - ex * u, y - a.y - ey * u) - hw; if (d < 1) c = Math.min(c, a.c + a.up + (b.c + b.up - a.c - a.up) * u + UNDER[0] + CUT_S[2] * Math.max(0, d)); }); return c; }; // (banks.at once lay is through. Not made in there: it would hold lay's rasters for the whole visit, 35 MB)
  // where the hill is cut and neither a street nor a bank lies (the notch between two streets): half metres of the cut itself, drawn as it lies (geom.js cutBanks)
  // Asked once the banks have their last form (besideStreets moves their feet); inside(x, y): on a street or pavement as drawn.
  function* lay(/** @type {Function} */ inside = () => false) {
  // (a street's drawn width, not the round about its ends; about a sharp corner or a joint its true outline, drawn(x, y): it is mitred there)
  const sharp = new Set(); for (const [k, l] of ends) if (l.length !== 2 || l[0][0] * l[1][0] + l[0][1] * l[1][1] > -0.98) sharp.add(k);
  const S = all.map(({ a, b, hw }) => { const E = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: a.x, y: a.y, tx: (b.x - a.x) / E, ty: (b.y - a.y) / E, E, hw, a: sharp.has(key(a)), b: sharp.has(key(b)) }; });
  let on2 = 0, sx = 0, sy = 0, m2 = 0; const look = (q) => { if (on2 === 2) return; const s = S[q[5]], px = sx - s.x, py = sy - s.y, u = px * s.tx + py * s.ty; if (u < m2 - 0.1 || u > s.E + 0.1 - m2 || Math.abs(py * s.tx - px * s.ty) > s.hw - 0.35 - m2) return; const j = (u < s.hw + m2 && s.a) || (u > s.E - s.hw - m2 && s.b) ? 1 : 2; if (j > on2 || !m2) on2 = j; }, street = (x, y, m = 0) => { on2 = 0; sx = x; sy = y; m2 = m; mid.visit(x, y, 0, look); return on2; }; // (m: … and so everywhere within m of it)
  // which of the raster's squares lie well inside one street, found street by street: 1 as street(its middle, 0.54 step) === 2, 2 as mid.clear(its middle) < -0.3 - 0.71 step (asked square by square, half a million times, that took a third of all this)
  const well = new Uint8Array(n * n), m1 = 0.54 * step, m0 = 0.3 + 0.71 * step; for (const s of S) { if ((s.hw <= 0.35 + m1 && s.hw <= m0) || (!s.tx && !s.ty)) continue; const x1 = s.x + s.tx * s.E, y1 = s.y + s.ty * s.E, c = (q) => Math.max(0, Math.min(n - 1, Math.floor((q + half) / step))), w = s.hw + step, u0 = Math.max(m1 - 0.1, s.a ? s.hw + m1 : 0), u1 = Math.min(s.E + 0.1 - m1, s.b ? s.E - s.hw - m1 : s.E + 1);
    for (let j = c(Math.min(s.y, y1) - w), j1 = c(Math.max(s.y, y1) + w); j <= j1; j++) for (let i = c(Math.min(s.x, x1) - w), i1 = c(Math.max(s.x, x1) + w); i <= i1; i++) { const px = (i + 0.5) * step - half - s.x, py = (j + 0.5) * step - half - s.y, u = px * s.tx + py * s.ty, l = Math.abs(py * s.tx - px * s.ty); if (l > s.hw) continue;
      if (u >= u0 && u <= u1 && l <= s.hw - 0.35 - m1) well[j * n + i] |= 1; if (Math.hypot(l, u < 0 ? u : u > s.E ? u - s.E : 0) - s.hw < -m0) well[j * n + i] |= 2; }
    if ((did += s.E) > 400) { did = 0; yield; } }
  const N = Math.ceil(half / 2) * 8, done = new Uint8Array((N * N) / 8), M = N + 8, node = new Uint8Array((M * M) / 8), fill = [], corners = segGrid(all.flatMap(({ a, b, hw }) => [a, b].filter((p) => sharp.has(key(p))).map((p) => Object.assign([0, p.x, p.y, p.x, p.y], { hw }))), (q) => q.hw + 1); let was = null;
  for (const q of banks) {
    const in4 = q && (corners.clear(q[0], q[1], 1) < 0 ? 0 : 0.4), o = q && [q[0] - q[3] * in4, q[1] - q[4] * in4, q[0] + q[3] * (q[5] + HEM), q[1] + q[4] * (q[5] + HEM), q[5], in4];
    if (o && was && (o[4] || was[4])) for (const [ax, ay, bx, by, cx, cy] of [[was[0], was[1], was[2], was[3], o[2], o[3]], [was[0], was[1], o[2], o[3], o[0], o[1]]]) {
      const D = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(D) < 1e-6) continue; const at2 = (v) => Math.floor((v + half) * 2);
      for (let v = Math.max(0, at2(Math.min(ay, by, cy))); v <= Math.min(N - 1, at2(Math.max(ay, by, cy)) + 1); v++) for (let u = Math.max(0, at2(Math.min(ax, bx, cx))); u <= Math.min(N - 1, at2(Math.max(ax, bx, cx)) + 1); u++) {
        for (const [w, d, R] of /** @type {[number, Uint8Array, number][]} */ ([[0, node, M], [0.25, done, N]])) { const x = u / 2 + w - half - ax, y = v / 2 + w - half - ay, e = (x * (cy - ay) - y * (cx - ax)) / D, f = ((bx - ax) * y - (by - ay) * x) / D; if (e >= -0.01 && f >= -0.01 && e + f <= 1.01) d[(v * R + u) >> 3] |= 1 << (u & 7); }
      }
    }
    was = o; if (++did % 3000 === 0) yield;
  }
  const on = (u, v) => (node[(v * M + u) >> 3] >> (u & 7)) & 1, mid2 = (u, v) => (done[(v * N + u) >> 3] >> (u & 7)) & 1, paved = (x, y) => (drawn ? drawn(x, y) : street(x, y)) || inside(x, y);
  // (a half metre is closed when its middle and each of its corners lie under a bank or a pavement as drawn: else a slit)
  const SLIT = [0.05, 0.15, 0.25, 0.35, 0.45].flatMap((a) => [[a, 0], [a, 0.25], [a, 0.5], [0, a], [0.5, a]]); // (two pavements a hand apart: the gap crosses one of these lines)
  let known = /** @type {any} */ (null); const over = (u, v) => { if (on(u, v)) return true; const c = v * M + u, s = (c & 3) * 2, k = (known[c >> 2] >> s) & 3; if (k) return k === 2; const p = paved(u / 2 - half, v / 2 - half); known[c >> 2] |= (p ? 2 : 1) << s; return p; }; did = 0; // (each corner asked once)
  // rim: where the hill's drawn edge runs, in pieces x0, y0, x1, y1 of half a metre, one after another: geom.js cutBanks hangs a side under it where no bank comes up to it (between the ends of two)
  const rim = [], F = new Float32Array(25), node0 = (i, j) => hill(j * n + i, i * step - half, j * step - half), edge = (i, j, k) => { if (well[k] & 2) return; // (wholly inside a street no edge is taken)
    let banked = 0, up = 0, dn = 0; for (let q = 0; q < 4; q++) banked |= (done[((j * 4 + q) * N + i * 4) >> 3] >> ((i & 1) * 4)) & 15;
    const near = banked ? 1.5 : 0.5; for (let q = 0; q < 4; q++) { const a = q & 1, b = q >> 1, f = node0(i + a, j + b) - z[k + b * n + a]; if (f > -near) up++; if (f < near) dn++; } if (!up || !dn) return; // (near: how far the ground between four points can part from them; under a bank it is left out 0.95 m further down)
    for (let q = 0; q < 25; q++) { const x = i * step - half + (q % 5) / 2, y = j * step - half + ((q / 5) | 0) / 2; F[q] = ground(x, y) - at(x, y) - 0.02; }
    for (const lim of [0, 0.97]) for (let q = 0; q < 16; q++) { if (lim && !mid2(i * 4 + (q & 3), j * 4 + (q >> 2))) continue; const c = (q >> 2) * 5 + (q & 3), l = []; // (lim: under a bank it is left out down to 0.95 m under the cut, materials.js cutAway)
      for (const [o, d, dx, dy] of [[0, 1, 1, 0], [1, 5, 0, 1], [5, 1, 1, 0], [0, 5, 0, 1]]) { const f = F[c + o] + lim, g = F[c + o + d] + lim; if (f > 0 !== g > 0) { const t = f / (f - g), e = c + o; l.push(i * step - half + (e % 5) / 2 + (dx * t) / 2, j * step - half + ((e / 5) | 0) / 2 + (dy * t) / 2); } } for (let e = 0; e + 3 < l.length; e += 4) { const x = (l[e] + l[e + 2]) / 2, y = (l[e + 1] + l[e + 3]) / 2; if (mid.clear(x, y, 1) > -0.3 && !inside(x, y)) rim.push(l[e], l[e + 1], l[e + 2], l[e + 3]); } }
  };
  const inner = new Uint8Array(done.length);
  // inner: each half metre whole under a street (street() === 2: not about its sharp corners), left out with the banks' at the end: the raster has a point every 2 m and the drawn ground triangles of 20 to 30 m, so on a slope it came up through a pavement in pale corners
  for (const { a, b, hw } of all) { const ex = b.x - a.x, ey = b.y - a.y, E = Math.hypot(ex, ey), w = hw - 0.35; if (E < 0.05 || w <= 0) continue; const tx = ex / E, ty = ey / E, from = sharp.has(key(a)) ? hw : 0, to = E - (sharp.has(key(b)) ? hw : 0), c = (q) => Math.floor((q + half) * 2);
    for (let v = Math.max(0, c(Math.min(a.y, b.y) - hw)); v <= Math.min(N - 1, c(Math.max(a.y, b.y) + hw)); v++) { const y = v / 2 + 0.25 - half - a.y; let x0 = Math.min(0, ex) - hw, x1 = Math.max(0, ex) + hw; // (the row's stretch inside the street)
      if (Math.abs(ty) > 1e-6) { const p = (y * tx - w) / ty, q = (y * tx + w) / ty; x0 = Math.max(x0, Math.min(p, q)); x1 = Math.min(x1, Math.max(p, q)); } else if (Math.abs(y) > w) continue;
      if (Math.abs(tx) > 1e-6) { const p = (from - y * ty) / tx, q = (to - y * ty) / tx; if (to < from) continue; x0 = Math.max(x0, Math.min(p, q)); x1 = Math.min(x1, Math.max(p, q)); } else if (y * ty < from || y * ty > to) continue;
      for (let u = Math.max(0, Math.ceil((x0 + a.x + half) * 2 - 0.5)), m = Math.min(N - 1, Math.floor((x1 + a.x + half) * 2 - 0.5)); u <= m; u++) inner[(v * N + u) >> 3] |= 1 << (u & 7); }
    if ((did += E) > 400) { did = 0; yield; } }
  // what a first picture needs is known here; rest finds the slits and the hill's bare edges (a hand wide, four fifths of the time): systems/ground.js asks for it after the first picture
  const early = done.slice(); for (let k = 0; k < early.length; k++) early[k] |= inner[k]; G = null;
  return { under: early, N, rest: function* () {
  G = new Float64Array(n * n).fill(NaN); known = new Uint8Array(M * M / 4); // (made only now: 30 MB, just while a city takes the place of another)
  const over0 = (x, y) => ground(x, y) > at(x, y) + 0.02;
  for (let j = 0; j < n - 1; j++) { if (j % 20 === 0) yield; for (let i = 0; i < n - 1; i++) {
    const k = j * n + i; if (Math.min(z[k], z[k + 1], z[k + n], z[k + n + 1]) > 9e3) continue; if (++did % 40 === 0) yield; if (well[k] & 1 || Math.max(node0(i, j) - z[k], node0(i + 1, j) - z[k + 1], node0(i, j + 1) - z[k + n], node0(i + 1, j + 1) - z[k + n + 1]) < -0.95) continue; // (or the hill lies a metre under the cut: beside it nothing is taken)
    for (let q = 0; q < 16; q++) { const u = i * 4 + (q & 3), v = j * 4 + (q >> 2), X = u / 2 - half, Y = v / 2 - half, m = mid2(u, v); if (m ? on(u, v) && on(u + 1, v) && on(u, v + 1) && on(u + 1, v + 1) : (inner[(v * N + u) >> 3] >> (u & 7)) & 1) continue; const f = ground(X + 0.25, Y + 0.25) - at(X + 0.25, Y + 0.25); if (f < -0.4) continue; const s = m ? 0 : street(X + 0.25, Y + 0.25); if (s === 2) continue; /* (0.35 m inside one street: its corners too) */ if (!(f > 0) && !(over0(X + 0.02, Y + 0.02) || over0(X + 0.48, Y + 0.02) || over0(X + 0.02, Y + 0.48) || over0(X + 0.48, Y + 0.48))) continue; const c = m ? 2 : s || inside(X + 0.25, Y + 0.25);
      if (c && over(u, v) && over(u + 1, v) && over(u, v + 1) && over(u + 1, v + 1) && (c === 2 || mid.clear(X + 0.25, Y + 0.25, 1) < -0.75 || SLIT.every(([a, b]) => paved(X + a, Y + b)))) continue; fill.push([X, Y, c ? 0.3 : 0.02]); } // (m under the cut: where only a slit is open the piece lies deep, else its corners stand out of the bank)
  } }
  const whole = done.slice(); // (from here on done: whole under banks, or under a bank and a pavement: at a bank's foot half a metre is part of each, else the hill's ground stands out there)
  for (let v = 0; v < N; v++) { if (v % 100 === 0) yield; for (let u = 0; u < N; u++) { const k = v * N + u; if (!(u & 7) && !whole[k >> 3] && !node[(v * M + u) >> 3] && !node[((v + 1) * M + u) >> 3] && !(node[(v * M + u + 8) >> 3] & 1) && !(node[((v + 1) * M + u + 8) >> 3] & 1)) { u += 7; continue; }
    const m = (whole[k >> 3] >> (k & 7)) & 1, c = on(u, v) + on(u + 1, v) + on(u, v + 1) + on(u + 1, v + 1); if (m ? c === 4 : !c) continue; // (stays as it is)
    const b = 1 << (k & 7); if ((m || paved((u + 0.5) / 2 - half, (v + 0.5) / 2 - half)) && over(u, v) && over(u + 1, v) && over(u, v + 1) && over(u + 1, v + 1)) { done[k >> 3] |= b; const X = u / 2 - half, Y = v / 2 - half; if (corners.clear(X + 0.25, Y + 0.25, 1) < 0.5) fill.push([X, Y, 0.3]); } /* (about a joint a slit may be left between the two: a piece lies under it) */ else done[k >> 3] &= ~b; } }
  for (let v = 1; v < N - 1; v++) { if (v % 100 === 0) yield; for (let b = 0; b < N / 8; b++) if (done[(v * N) / 8 + b]) for (let q = 0; q < 8; q++) { const u = b * 8 + q; if (!mid2(u, v)) continue; // (the hill is left out over these too, as far as it comes near the cut: materials.js cutAway)
    for (const [e, f] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!mid2(u + e, v + f) && !paved((u + e + 0.5) / 2 - half, (v + f + 0.5) / 2 - half)) { const x = (u + 0.5 + e / 2) / 2 - half, y = (v + 0.5 + f / 2) / 2 - half, g = ground(x, y) - at(x, y); if (g > -0.95 && g <= 0.02 && ground(x + e / 4, y + f / 4) <= at(x + e / 4, y + f / 4) + 0.02 && mid.clear(x, y, 1) > -0.3 && !inside(x, y)) rim.push(x - f / 4, y - e / 4, x + f / 4, y + e / 4); } } }
  for (let j = 0; j < n - 1; j++) { if (j % 20 === 0) yield; for (let i = 0; i < n - 1; i++) { const k = j * n + i; if (Math.min(z[k], z[k + 1], z[k + n], z[k + n + 1]) > 9e3) continue; if (++did % 40 === 0) yield; edge(i, j, k); } }
  banks.fill = fill; banks.rim = rim; /* (at a street's edge the raster rises already: never over the street itself) */ banks.at = foot;
  for (let k = 0; k < done.length; k++) done[k] |= inner[k];
  G = known = null; return done;
  } }; // (under, and what rest gives: a bit for each half metre a bank or the paving covers whole, N a side)
  }
  if (sink) G = null; // (the street tiles never ask for lay)
  return { n, step, half, z, rim, at, banks, lay, street: (x, y) => mid.clear(x, y, 1) < 0 };
}
export const BANK_M = 8, BANK_S = [1.5, 2.5]; // m out at most; m down a metre out: firm earth, else a steep cut
/** The earth bank of a country road at its edge: [m it reaches out, m down a metre out]. top: the edge's height, at(r): the ground r m out. [0, 0]: hardly
 *  a drop there, or one no bank settles within BANK_M (a wall). Drawn (geom.js ribbons `low`) and stood on (surfaceOf) by this one rule. */
export function bankReach(top, at) {
  if (top - at(0) >= 0.6) for (const s of BANK_S) for (let r = 0.5; r <= BANK_M; r += 0.5) if (top - r * s <= at(r)) return [r, s];
  return [0, 0];
}
/** On bridges (no part of the streets' plan): beside which pieces, on which side (1 left, -1 right), the pavement would lie on another carriageway at the same height, as between the two
 *  carriageways of one bridge: there kerb and pavement lie SUNK m over the deck, under the roads (geom.js ribbons, surfaceOf). → (x0, y0, x1, y1, side) → boolean. */
export const SUNK = 0.1;
export function sunkSides(rows, bridgeLift, { width = widthOf, walkOf = (_c, r) => sideOf(r) } = {}) {
  const out = new Set(), roads = rows.filter((r) => r[0] < 5 || r[0] === 6), grid = segGrid(roads, (r) => width(r) / 2), id = (a, b, c, d, s) => `${a.toFixed(1)},${b.toFixed(1)},${c.toFixed(1)},${d.toFixed(1)},${s}`;
  for (const r of roads) { const bl = bridgeLift(r), w = width(r) / 2, m = walkOf(r[0], r) / 2; if (!bl || !m) continue;
    for (let i = 1; i + 3 < r.length; i += 2) { const x = r[i], y = r[i + 1], dx = r[i + 2] - x, dy = r[i + 3] - y, L = Math.hypot(dx, dy); if (L < 0.01 || !(bl(x, y) > 0.05 || bl(x + dx, y + dy) > 0.05 || bl(x + dx / 2, y + dy / 2) > 0.05)) continue;
      for (const s of [1, -1]) { let hit = false; for (const t of [0.05, 0.35, 0.65, 0.95]) for (const o of [0.1, m * 0.5, m]) { if (hit) break; const px = x + dx * t - (dy / L) * s * (w + o), py = y + dy * t + (dx / L) * s * (w + o), h = bl(px, py) || bl(x + dx * t, y + dy * t); grid.visit(px, py, 0, (q) => { const R = roads[q[5]]; if (hit || R === r) return; const ex = q[2] - q[0], ey = q[3] - q[1], E = Math.hypot(ex, ey) || 1, u = ((px - q[0]) * ex + (py - q[1]) * ey) / E; if (u > 0 && u < E && Math.abs((py - q[1]) * ex - (px - q[0]) * ey) / E < width(R) / 2 - 0.02 && Math.abs((bridgeLift(R)?.(px, py) || 0) - h) < 0.8) hit = true; }); }
        if (hit) out.add(id(x, y, x + dx, y + dy, s)); } } }
  return (x0, y0, x1, y1, s) => out.has(id(x0, y0, x1, y1, s));
}
/** A piece's corners for band k, worked out once. */
const corner = (s, k, bridge, ax, ay, bx, by, hw, el, g, j, n) => ((s.q ??= [])[k] ??= bridge ? bridgeRibbonCorners(ax, ay, bx, by, hw, el, g, j, n) : ribbonCorners(ax, ay, bx, by, hw, g, j, n));
export function surfaceOf(rows, ground, { width = widthOf, drawn = /** @type {Function} */ (() => true), off = /** @type {Function} */ (() => 0), groundFor = null, walkOf = null, bridgeLift = null, bank = null, layers = 3, plan = null, planLift = null, sunk = null, only = false } = {}) { // (only: whether a street lies there at all, 1 or the ground: no heights are worked out. bank(x, y): the ground a country road's earth slope runs out to, -Infinity in a house: geom.js ribbons `low`)
  const banked = (r) => (bank && r.soft && r[0] < 5 ? BANK_M : 0), grid = segGrid(rows, (r) => (drawn(r[0]) ? (width(r) + (walkOf ? walkOf(r[0], r) : sideOf(r))) / 2 + banked(r) : 0));
  const J = joints(rows); // (a segment's corner heights are worked out when first asked for and kept, s.q: the grounds given here must not change afterwards)
  return (x, y, cap = Infinity) => { // (cap: ribbons higher than this are passed under, not stood on)
    let best = -Infinity; const sq = plan?.shared(x, y); // (where streets meet: streetplan.js; there only a bridge is a ribbon)
    let paved = false; if (sq) { const h = planLift(plan, sq, x, y); if (h != null) { paved = true; best = plan.ground(x, y) + h; if (best > cap) best = -Infinity; } }
    grid.visit(x, y, 0, (s) => { if (only && best === 1) return;
      const ax = s[0], ay = s[1], bx = s[2], by = s[3], row = rows[s[5]], c = row[0], w = width(row), dx = bx - ax, dy = by - ay, L = Math.sqrt(dx * dx + dy * dy);
      if (L < 0.01) return;
      const sw = walkOf ? walkOf(c, row) : sideOf(row);
      const u = ((x - ax) * dx + (y - ay) * dy) / L, maxHw = (c >= 5 ? w : w + sw) / 2, sv0 = ((x - ax) * (-dy) + (y - ay) * dx) / L, out = banked(row) ? Math.max(0, Math.abs(sv0) - maxHw) : 0;
      const sv = out ? Math.sign(sv0) * maxHw : sv0, v = Math.abs(sv); // (beside a banked road: its edge's height, less its bank's slope)
      const maxEl = bridgeLift ? Math.max(Math.min(w * 0.25, 1.2), maxHw * 0.6) : maxHw * 0.6;
      if (v > maxHw + 0.06 || u < -maxEl || u > L + maxEl) return;
      const gFn = groundFor ? groundFor(row) : ground;
      const bl = bridgeLift ? bridgeLift(row) : null;
      const segBridge = !!bl && (bl(ax, ay) > 0.05 || bl(bx, by) > 0.05 || bl((ax + bx) * 0.5, (ay + by) * 0.5) > 0.05);
      if ((sq && !segBridge && (paved || !out)) || (out && (segBridge || out > BANK_M))) return;
      const bel = segBridge ? Math.min(w * 0.25, 1.2) : 0;
      // carriageway, kerb, pavement (or an earth verge, from the carriageway's edge on): each a band of its own, the outer ones two strips (layers 1: the carriageways alone)
      const soft = !!row.soft && !segBridge;
      for (let k = out ? 2 : 0; k < layers; k++) {
        if (k && (c >= 5 || !sw)) break; if (k === 1 && soft) continue;
        const wide = [w / 2, w / 2 + KERB_M, (w + sw) / 2], hw = wide[k];
        const i = k ? (soft ? 0 : k - 1) : 0, reach = (hw) => (segBridge ? bel : hw * 0.6);
        // (from where to where along it, at this distance from its middle, and how wide there: an end that goes on is cut along the shared edge)
        const j = J[s[5]], n = 3 * ((s[6] - 1) >> 1), j0 = !segBridge && j[n] === j[n], j1 = !segBridge && j[n + 3] === j[n + 3], f = k ? Math.min(1, Math.max(0, (v - wide[i]) / (hw - wide[i] || 1))) : 1, el = reach(wide[i]) * (1 - f) + reach(hw) * f;
        const u0 = j0 ? (sv * (j[n] * dx + j[n + 1] * dy)) / L : -el, u1 = j1 ? L + (sv * (j[n + 3] * dx + j[n + 4] * dy)) / L : L + el; if (u < u0 - 1e-6 || u > u1 + 1e-6) continue;
        const tx = u1 > u0 ? (u - u0) / (u1 - u0) : 0, dw = (j0 ? j[n + 2] : 0) * (1 - tx) + (j1 ? j[n + 5] : 0) * tx, h2 = hw + dw; if (v > h2 + 1e-9 || (only && k && v < wide[i] + dw)) continue; if (only) { best = 1; return; }
        const q = corner(s, k, segBridge, ax, ay, bx, by, hw, reach(hw), gFn, j, n / 3), ga = q[2], gd = q[5], ge = q[8], gf = q[11]; let h;
        if (!k) { const ty = (sv + h2) / (2 * h2); h = (tx + ty <= 1 ? gd + tx * (ge - gd) + ty * (ga - gd) : gf + (1 - tx) * (ga - gf) + (1 - ty) * (ge - gf)) + PAVE.road(c); }
        else {
          const h1 = wide[i] + dw; if (v < h1) continue;
          const p = corner(s, i, segBridge, ax, ay, bx, by, wide[i], reach(wide[i]), gFn, j, n / 3), t = h2 > h1 ? (v - h1) / (h2 - h1) : 1, at = (q) => (sv > 0 ? q[2] + (q[11] - q[2]) * tx : q[5] + (q[8] - q[5]) * tx);
          const low = segBridge && sunk && (sv > 0 ? (s.sl ??= sunk(ax, ay, bx, by, 1)) : (s.sr ??= sunk(ax, ay, bx, by, -1))) ? SUNK : soft ? PAVE.verge : 0;
          const lo = at(p) + (low || (k === 1 ? PAVE.road(c) : PAVE.walk)); h = lo + (at(q) + (low || PAVE.walk) - lo) * t;
        }
        if (out) { const s1 = Math.sign(sv0) / L, ex = x + dy * s1 * out, ey = y - dx * s1 * out; const [r, s] = bankReach(h, (q) => bank(ex - dy * s1 * q, ey + dx * s1 * q)); if (out >= r) continue; h -= out * s; }
        if (h > best && h <= cap) best = h;
      }
    });
    return Math.max(best, ground(x, y) + off(x, y)); // (a lawn drawn over a street on a slope stands above it: on top, as seen)
  };
}

/** The drawn carriageway width (m) of a world-core edge (core/roads.js decodeRoads): its OSM width tag (2–40 m); else
 *  its lanes (both directions; a one-way road only its own) × LANE_W; else the class width (ROAD_W, a two-way street)
 *  or, on a one-way edge, ONEWAY of it (one carriageway of a dual road, a one-way street in the old quarters). The
 *  lane width and the shares are illustrative (stated in DATA_CONTRACTS "Role-play streets"). */
export const LANE_W = 3.25, LANE_MIN = 2.3, ONEWAY = 0.6; // m (illustrative; the one width of a lane, and the narrowest one, painted and driven alike. TCVN 13592 asks 2.75 of a new street; with it 4,320 real streets of 4.6 to 5.5 m in the scene squares became one strip where cars wait for each other)
export const STOREY_M = 3.2; // m, floor to floor: what the data's heights are made of (pipeline/build/game_city.py LEVEL_M), so what a wall is divided by
export function edgeWidth(e) {
  if (e.width >= 2 && e.width <= 40) return e.width;
  const lanes = e.oneway ? (e.oneway > 0 ? e.lanesF : e.lanesB) : e.lanesF + e.lanesB;
  if (lanes > 0) return Math.min(lanes, 8) * LANE_W;
  const w = ROAD_W[Math.min(e.cls, 7)] ?? 4;
  return e.oneway ? Math.max(3, Math.round(w * ONEWAY * 4) / 4) : w;
}
/** The world-core edge under each row [cls, x0, y0, …]: → Map(row → edge) for the rows whose middle segment's midpoint
 *  lies on an edge of the same class (within 2 m), else the edge under most of the row; the rest have none (class widths and rules). */
export function rowEdges(rows, edges) {
  const g = segGrid(edges.map((e) => { const r = /** @type {any} */ ([e.cls]); for (let i = 0; i < e.pts.length; i++) r.push(e.pts[i]); r.e = e; return r; }), () => 0.01), out = new Map();
  for (const r of rows) {
    if (r.length < 5) continue;
    const i = 1 + 2 * Math.floor((r.length - 3) / 4), mx = (r[i] + r[i + 2]) / 2, my = (r[i + 1] + r[i + 3]) / 2;
    const on = (x, y) => { const n = g.nearest(x, y, 3); return n && n.d <= 2 && Math.min(n.row.e.cls, 6) === Math.min(r[0], 6) ? n.row.e : null; };
    let e = on(mx, my);
    if (!e) { // (a street along a tile's side has its middle past it, where the tile's core has no edge: the edge under most of the row, if it is half of it or more. A bridge lay on the ground in one of two tiles, 4.2 m)
      const hits = new Map(); let L = 0; for (let j = 1; j + 3 < r.length; j += 2) { const l = Math.hypot(r[j + 2] - r[j], r[j + 3] - r[j + 1]); L += l; for (let k = 0.5; k < 8; k++) { const q = on(r[j] + ((r[j + 2] - r[j]) * k) / 8, r[j + 1] + ((r[j + 3] - r[j + 1]) * k) / 8); if (q) hits.set(q, (hits.get(q) || 0) + l / 8); } }
      for (const [q, c] of hits) if (c >= L / 2) e = q;
    }
    if (e) out.set(r, e);
  }
  return out;
}
/** The bridges among a street tile's core edges within SIDE m of its sides (half: H), for the tiles round it: a street along a side is drawn by both, and only one has its edge. */
const SIDE = 60;
export const sideBridges = (edges, H) => edges.filter((e) => e.flags & 8 && Math.max(...e.pts.map(Math.abs)) > H - SIDE).map(({ cls, flags, osm, layer, oneway, lanesF, lanesB, width, pts }) => ({ cls, flags, osm, layer, oneway, lanesF, lanesB, width, pts: Array.from(pts) }));
/** A tile's rowEdges, and for the rows that have none the neighbours' bridge under them (beside: sideBridges in this tile's metres). */
export function tileRowEdges(rows, edges, beside = []) {
  const out = rowEdges(rows, edges); if (beside.length) for (const [r, e] of rowEdges(rows.filter((r) => !out.has(r)), beside)) out.set(r, e);
  return out;
}
/** Lanes [forward, backward] of a drawn piece w m wide on edge e (or none): OSM lanes, else rule L (infer.json lanes),
 *  a one-way's all forward; trimmed so a lane is ≥ LANE_MIN wide. */
export const LANES = { per_direction: { 0: 2, 1: 2, 2: 1, 3: 1, 4: 1 } };
export function lanesOn(e, c, w, L = LANES) {
  const rule = L.per_direction[Math.min(c, 4)] || 1, one = e?.oneway || 0;
  let f = one < 0 ? 0 : e?.lanesF || rule, b = one > 0 ? 0 : e?.lanesB || rule;
  if (one < 0) [f, b] = [e.lanesB || rule, 0]; // (a reverse one-way: its lanes run against the row)
  while (f + b > 1 && w / (f + b) < LANE_MIN) { if (f >= b) f--; else b--; }
  return [Math.max(f, b ? 0 : 1), b, one];
}
/** The ways no road is drawn of: a tunnel that runs deep under the ground or a river (pipeline game_city.py deep). edges: the graph's, rows: the roads drawn. Those cars are nowhere to be seen (they drove over the river's bed).
 *  → Map(way → its mouths [x, y, …]: where a drawn road goes over into one). */
export function deepWays(edges, rows) {
  const T = edges.filter((e) => e.flags & 16), out = new Map(); if (!T.length) return out;
  const g = segGrid(rows, () => 0.01), drawn = new Set(), ends = (e) => [e.pts.slice(0, 2), e.pts.slice(-2)];
  for (const e of T) for (let i = 0; i + 3 < e.pts.length; i += 2) { const n = g.nearest((e.pts[i] + e.pts[i + 2]) / 2, (e.pts[i + 1] + e.pts[i + 3]) / 2, 3, (q) => Math.min(rows[q[5]][0], 6) === Math.min(e.cls, 6)); if (n && n.d <= 2) drawn.add(e.osm); } // (the middles alone: at its mouth the open road ends on it; ponytail: a road of its class crossing right over a middle counts as its own)
  const deep = T.filter((e) => !drawn.has(e.osm)), at = new Map(); for (const e of deep) { out.set(e.osm, []); for (const [x, y] of ends(e)) at.set(`${Math.round(x)},${Math.round(y)}`, [x, y]); }
  const open = edges.filter((e) => !out.has(e.osm)).flatMap(ends).map(([x, y]) => at.get(`${Math.round(x)},${Math.round(y)}`)).filter(Boolean), M = [...new Set(open)].flat(); for (const w of out.keys()) out.set(w, M);
  return out;
}
/** How much of a vehicle is seen on such a way: all of it at the mouth, nothing MOUTH m in. */
const MOUTH = 12;
export const mouthFade = (mouths, x, y) => { let d = Infinity; for (let i = 0; i < mouths.length; i += 2) d = Math.min(d, Math.hypot(mouths[i] - x, mouths[i + 1] - y)); return Math.max(0, 1 - d / MOUTH); };
