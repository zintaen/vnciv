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

export function segDist(x, y, ax, ay, bx, by) { // (hot: Math.sqrt, not Math.hypot, which allocates per call in V8)
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
  const ex = ax + dx * t - x, ey = ay + dy * t - y;
  return Math.sqrt(ex * ex + ey * ey);
}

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
  };
}
// (sea scene: the ground is sea, islands are land)
// (holes: the land rings are islands in the water polygons, C14's street tiles; the scenes' land only counts at sea)
const wetOf = (water, land, rivers, sea, holes = false) => (x, y) => ((water.inside(x, y) >= 0 && !(holes && land.inside(x, y) >= 0)) || rivers.clear(x, y, 1) < 0) !== (sea && land.inside(x, y) < 0);
