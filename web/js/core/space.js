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

import { segDist } from "./util.js";

const key = (i, j) => (i + 32768) * 65536 + (j + 32768);

/** A grid over segments with a half-width: rows [tag, x0, y0, …] with hw(row). → {clear(x, y, filter?) → metres to
 *  the nearest buffered edge (negative inside; Infinity if none within reach), nearest(x, y) → {row, d, hw, i, t}}. */
export function segGrid(rows, hw, cell = 20) {
  const map = new Map(), segs = []; // segs: [ax, ay, bx, by, hw, row index, vertex index]
  let reach = 0;
  rows.forEach((r, ri) => {
    const h = hw(r);
    if (!(h > 0)) return;
    reach = Math.max(reach, h);
    for (let i = 1; i + 3 < r.length; i += 2) {
      const s = segs.length;
      segs.push([r[i], r[i + 1], r[i + 2], r[i + 3], h, ri, i]);
      const x0 = Math.min(r[i], r[i + 2]) - h, x1 = Math.max(r[i], r[i + 2]) + h, y0 = Math.min(r[i + 1], r[i + 3]) - h, y1 = Math.max(r[i + 1], r[i + 3]) + h;
      for (let a = Math.floor(x0 / cell); a <= Math.floor(x1 / cell); a++) for (let b = Math.floor(y0 / cell); b <= Math.floor(y1 / cell); b++) {
        const k = key(a, b); const l = map.get(k); if (l) l.push(s); else map.set(k, [s]);
      }
    }
  });
  let stamp = 0;
  const seen = new Uint32Array(segs.length);
  function visit(x, y, r, f) {
    stamp++;
    for (let a = Math.floor((x - r) / cell); a <= Math.floor((x + r) / cell); a++) for (let b = Math.floor((y - r) / cell); b <= Math.floor((y + r) / cell); b++) {
      const l = map.get(key(a, b));
      if (l) for (const s of l) if (seen[s] !== stamp) { seen[s] = stamp; f(segs[s]); }
    }
  }
  /** Distance from (x, y) to the nearest buffered segment's edge, looking `look` m beyond the widest buffer. */
  function clear(x, y, look = 4, filter = null) { // (visit inlined: no closure per query, the hot path of every placement)
    let best = Infinity;
    stamp++;
    for (let a = Math.floor((x - look) / cell); a <= Math.floor((x + look) / cell); a++) for (let b = Math.floor((y - look) / cell); b <= Math.floor((y + look) / cell); b++) {
      const l = map.get(key(a, b));
      if (l) for (let i = 0; i < l.length; i++) {
        const k = l[i];
        if (seen[k] === stamp) continue;
        seen[k] = stamp;
        const s = segs[k];
        if (filter && !filter(rows[s[5]])) continue;
        const d = segDist(x, y, s[0], s[1], s[2], s[3]) - s[4];
        if (d < best) best = d;
      }
    }
    return best;
  }
  function nearest(x, y, look = 30) {
    let best = null;
    visit(x, y, look, (s) => {
      const dx = s[2] - s[0], dy = s[3] - s[1], L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (y - s[1]) * dy) / L));
      const d = Math.hypot(s[0] + dx * t - x, s[1] + dy * t - y);
      if (!best || d - s[4] < best.d - best.hw) best = { row: rows[s[5]], d, hw: s[4], i: s[6], t };
    });
    return best;
  }
  return { clear, nearest, visit, segs, reach };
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
  const hits = (k, x, y, r) => inRing(rings[k], x, y, from) || (r > 0 && ringDist(rings[k], x, y, from) < r);
  const inside = (x, y) => first(x, y, x, y, x, y, 0);
  const touch = (x, y, r = 0) => first(x - r, y - r, x + r, y + r, x, y, r) >= 0;
  return { inside, touch, each, box, rings, from };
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
  const rivers = same("rivers") ? reuse.rivers : segGrid((C.rivers || []).filter((r) => r[0] > 0), (r) => Math.min(r[0], 400) / 2);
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
// (holes: the land rings are islands in the water polygons, C14's street tiles; the scenes' land only counts at sea)
const wetOf = (water, land, rivers, sea, holes = false) => (x, y) => ((water.inside(x, y) >= 0 && !(holes && land.inside(x, y) >= 0)) || rivers.clear(x, y, 1) < 0) !== (sea && land.inside(x, y) < 0);

// --- the surface agents stand on ----------------------------------------------------------------------------------
/** The paved layers the street ribbons draw over the ground (m above it; geom.js ribbons, flat, later ones on top):
 *  the sidewalk band (classes 0–4: the carriageway + SIDEWALK[c] m), the kerb line (+ 0.7 m), the carriageway (each
 *  class its own lift so crossing streets do not z-fight) and the markings. world.js and detail/draw.js draw with
 *  these; every agent stands on surfaceOf() of them. */
export const PAVE = { walk: 0.14, kerb: 0.16, road: (c) => 0.2 + (6 - Math.min(c, 6)) * 0.004, mark: 0.24 };
export const SIDEWALK = (c) => (c <= 1 ? 7 : c <= 4 ? 4.5 : 0);

/** The 4 corners [ax, ay, ga, dx, dy, gd, ex, ey, ge, fx, fy, gf] of a ribbon quad along (x0, y0)→(x1, y1) of
 *  half-width hw with 0.6·hw end overlap. Heights follow smooth terrain slopes (no flat downhill overhang bars or
 *  floating cross-slope edges) while staying flat across sudden bridge-deck step cliffs. */
export function ribbonCorners(x0, y0, x1, y1, hw, ground) {
  const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
  const ux = dx / L, uy = dy / L, nx = -uy * hw, ny = ux * hw, el = hw * 0.6, ex = ux * el, ey = uy * el;
  const g0 = ground(x0, y0), g1 = ground(x1, y1);
  const cx0 = x0 - ex, cy0 = y0 - ey, cx1 = x1 + ex, cy1 = y1 + ey;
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
  const ax = cx0 + nx, ay = cy0 + ny, ddx = cx0 - nx, ddy = cy0 - ny;
  const eex = cx1 - nx, eey = cy1 - ny, fx = cx1 + nx, fy = cy1 + ny;
  return [
    ax, ay, corner(ax, ay, cx0, cy0, gc0),
    ddx, ddy, corner(ddx, ddy, cx0, cy0, gc0),
    eex, eey, corner(eex, eey, cx1, cy1, gc1),
    fx, fy, corner(fx, fy, cx1, cy1, gc1),
  ];
}

/** Flat cross-section ribbon corners for elevated bridge segments so WALK, KERB, and ROAD stay strictly planar. */
export function bridgeRibbonCorners(x0, y0, x1, y1, hw, el, ground) {
  const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
  const ux = dx / L, uy = dy / L, nx = -uy * hw, ny = ux * hw, ex = ux * el, ey = uy * el;
  const g0 = ground(x0, y0), g1 = ground(x1, y1);
  const cx0 = x0 - ex, cy0 = y0 - ey, cx1 = x1 + ex, cy1 = y1 + ey;
  const ax = cx0 + nx, ay = cy0 + ny, ddx = cx0 - nx, ddy = cy0 - ny;
  const eex = cx1 - nx, eey = cy1 - ny, fx = cx1 + nx, fy = cy1 + ny;
  return [ax, ay, g0, ddx, ddy, g0, eex, eey, g1, fx, fy, g1];
}

/** surfaceOf(rows, ground, {width, drawn, off, groundFor, walkOf, bridgeLift}) → (x, y) → the height (m) a foot
 *  or a wheel stands on at (x, y): the highest street ribbon covering it, supporting per-row bridge/ground
 *  elevation functions without cross-talking to underpass streets.
 * @param {any[]} rows
 * @param {(x: number, y: number) => number} ground
 * @param {{width?: (row: any) => number, drawn?: (cls: number) => boolean, off?: (x: number, y: number) => number, groundFor?: (row: any) => ((x: number, y: number) => number), walkOf?: (c: number, row: any) => number, bridgeLift?: (row: any) => (((x: number, y: number) => number) | null)}} [opts] */
export function surfaceOf(rows, ground, { width = widthOf, drawn = () => true, off = () => 0, groundFor = null, walkOf = null, bridgeLift = null } = {}) {
  const grid = segGrid(rows, (r) => (drawn(r[0]) ? (width(r) + (walkOf ? walkOf(r[0], r) : SIDEWALK(r[0]))) / 2 : 0));
  const hit = (u, v, L, hw, el) => v <= hw && u >= -el && u <= L + el;
  return (x, y) => {
    let best = -Infinity;
    grid.visit(x, y, 0, (s) => {
      const ax = s[0], ay = s[1], bx = s[2], by = s[3], row = rows[s[5]], c = row[0], w = width(row), dx = bx - ax, dy = by - ay, L = Math.sqrt(dx * dx + dy * dy);
      if (L < 0.01) return;
      const sw = walkOf ? walkOf(c, row) : SIDEWALK(c);
      const u = ((x - ax) * dx + (y - ay) * dy) / L, sv = ((x - ax) * (-dy) + (y - ay) * dx) / L, v = Math.abs(sv);
      const maxHw = (c >= 5 ? w : w + sw) / 2;
      const maxEl = bridgeLift ? Math.max(Math.min(w * 0.25, 1.2), maxHw * 0.6) : maxHw * 0.6;
      if (v > maxHw || u < -maxEl || u > L + maxEl) return;
      const gFn = groundFor ? groundFor(row) : ground;
      const bl = bridgeLift ? bridgeLift(row) : null;
      const segBridge = !!bl && (bl(ax, ay) > 0.05 || bl(bx, by) > 0.05 || bl((ax + bx) * 0.5, (ay + by) * 0.5) > 0.05);
      const bel = segBridge ? Math.min(w * 0.25, 1.2) : 0;
      for (let k = 0; k < 3; k++) { // (every layer of the segment: on a slope a wider band's own overlap can stand higher)
        if (k && c >= 5) break;
        const hw = (k === 0 ? w : k === 1 ? w + 0.7 : w + sw) / 2;
        const el = segBridge ? bel : hw * 0.6;
        if (!hit(u, v, L, hw, el)) continue;
        const q = segBridge ? bridgeRibbonCorners(ax, ay, bx, by, hw, el, gFn) : ribbonCorners(ax, ay, bx, by, hw, gFn);
        const tx = (u + el) / (L + 2 * el), ty = (sv + hw) / (2 * hw);
        const ga = q[2], gd = q[5], ge = q[8], gf = q[11];
        const h0 = tx + ty <= 1 ? gd + tx * (ge - gd) + ty * (ga - gd) : gf + (1 - tx) * (ga - gf) + (1 - ty) * (ge - gf);
        const h = h0 + (k === 0 ? PAVE.road(c) : k === 1 ? PAVE.kerb : PAVE.walk);
        if (h > best) best = h;
      }
    });
    return Math.max(best, ground(x, y) + off(x, y)); // (a lawn drawn over a street on a slope stands above it: on top, as seen)
  };
}

/** The drawn carriageway width (m) of a world-core edge (core/roads.js decodeRoads): its OSM width tag (2–40 m); else
 *  its lanes (both directions; a one-way road only its own) × LANE_W; else the class width (ROAD_W, a two-way street)
 *  or, on a one-way edge, ONEWAY of it (one carriageway of a dual road, a one-way street in the old quarters). The
 *  lane width and the shares are illustrative (stated in DATA_CONTRACTS "Role-play streets"). */
export const LANE_W = 3.25, ONEWAY = 0.6;
export function edgeWidth(e) {
  if (e.width >= 2 && e.width <= 40) return e.width;
  const lanes = e.oneway ? (e.oneway > 0 ? e.lanesF : e.lanesB) : e.lanesF + e.lanesB;
  if (lanes > 0) return Math.min(lanes, 8) * LANE_W;
  const w = ROAD_W[Math.min(e.cls, 7)] ?? 4;
  return e.oneway ? Math.max(3, Math.round(w * ONEWAY * 4) / 4) : w;
}
/** The world-core edge under each row [cls, x0, y0, …]: → Map(row → edge) for the rows whose middle segment's midpoint
 *  lies on an edge of the same class (within 2 m); the rest have none (class widths and rules). */
export function rowEdges(rows, edges) {
  const g = segGrid(edges.map((e) => { const r = /** @type {any} */ ([e.cls]); for (let i = 0; i < e.pts.length; i++) r.push(e.pts[i]); r.e = e; return r; }), () => 0.01), out = new Map();
  for (const r of rows) {
    if (r.length < 5) continue;
    const i = 1 + 2 * Math.floor((r.length - 3) / 4), mx = (r[i] + r[i + 2]) / 2, my = (r[i + 1] + r[i + 3]) / 2;
    const n = g.nearest(mx, my, 3);
    if (n && n.d <= 2 && Math.min(n.row.e.cls, 6) === Math.min(r[0], 6)) out.set(r, n.row.e);
  }
  return out;
}
/** Lanes [forward, backward] of a drawn piece w m wide on edge e (or none): OSM lanes, else rule L (infer.json lanes),
 *  a one-way's all forward; trimmed so a lane is ≥ L.min_lane_m wide. */
export const LANES = { per_direction: { 0: 2, 1: 2, 2: 1, 3: 1, 4: 1 }, min_lane_m: 2.5 };
export function lanesOn(e, c, w, L = LANES) {
  const rule = L.per_direction[Math.min(c, 4)] || 1, one = e?.oneway || 0;
  let f = one < 0 ? 0 : e?.lanesF || rule, b = one > 0 ? 0 : e?.lanesB || rule;
  if (one < 0) [f, b] = [e.lanesB || rule, 0]; // (a reverse one-way: its lanes run against the row)
  while (f + b > 1 && w / (f + b) < L.min_lane_m) { if (f >= b) f--; else b--; }
  return [Math.max(f, b ? 0 : 1), b, one];
}
