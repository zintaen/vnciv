// The ground plan the 3D draws and places things on (no three.js; the validator runs it in node:
// tools/validate_world.mjs). fitScene(C) → {roads, buildings, buildings_ms}, applied once when a scene is built:
// - roads: a scene row's drawn width is its world-core edge's (core/space.js edgeWidth: the OSM width tag, else its
//   lanes × LANE_W, else the class width, a one-way street's narrower; when the core file is there) or the class width
//   (core/space.js ROAD_W, illustrative), narrowed, piece by piece,
//   to what the mapped (OSM) buildings beside it leave: half-width ≤ the distance from the centre line to the nearest
//   building − GAP. Rows are cut into pieces of ≤ STEP m, each piece carrying its own
//   width `w` (m); where not even MIN_W fits (the line runs under or against a mapped building: a passage, or the
//   data's error) no piece is drawn;
// - buildings: two mapped footprints overlapping by up to SNAP m (the pipeline simplifies outlines to 1 m, so shared
//   walls of a row of nhà ống cross a little) — the smaller one's vertices inside the larger move onto its wall;
// - buildings_ms: the Microsoft ML footprints (machine-detected, misses and false detections exist) are kept only when
//   they reach no more than TOL into a mapped building, an earlier kept ML footprint, a fitted carriageway, a track
//   bed or water — the mapped data wins.
import { ROAD_W, createSpace, polyGrid, segPoly, inRing, ringDist, rowEdges, edgeWidth } from "../../../core/space.js";
import { surfaceRail } from "./place.js";

export const GAP = 0.4, TOL = 0.3, STEP = 10;
/** The narrowest piece drawn (m): a hẻm between houses; where even that does not fit, the piece is not drawn. */
export const MIN_W = 1;

const bbox = (r, from) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = from; i + 1 < r.length; i += 2) { if (r[i] < x0) x0 = r[i]; if (r[i] > x1) x1 = r[i]; if (r[i + 1] < y0) y0 = r[i + 1]; if (r[i + 1] > y1) y1 = r[i + 1]; } return [x0, y0, x1, y1]; };

/** Rows [cls, x0, y0, …] → {roads: the same lines cut into pieces of constant fitted width (row.w, m) with the room
 *  (m) left between kerb and houses (row.room), classes 5 and 7 untouched (6, the street tiles' service roads, fitted
 *  as 0–4); narrow: Map(scene row → its narrowest piece, 0 where
 *  a piece is not drawn)}. */
export function fitRoads(rows, buildings, widths = null) {
  const bg = polyGrid(buildings, 2), out = [], seg = [0, 0, 0, 0], narrow = new Map();
  for (const row of rows) {
    const c = row[0];
    if (!(c <= 4 || c === 6)) { const w = widths?.get(row); if (w != null && w !== ROAD_W[c]) { const q = row.slice(); q.w = w; q.src = row; out.push(q); } else out.push(row); continue; } // (pedestrian streets, footways: their OSM width, not fitted)
    const hwMax = (widths?.get(row) ?? ROAD_W[c]) / 2;
    let piece = null;
    for (let i = 1; i + 3 < row.length; i += 2) {
      const ax = row[i], ay = row[i + 1], bx = row[i + 2], by = row[i + 3], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / STEP));
      for (let k = 0; k < n; k++) {
        seg[0] = ax + ((bx - ax) * k) / n; seg[1] = ay + ((by - ay) * k) / n; seg[2] = ax + ((bx - ax) * (k + 1)) / n; seg[3] = ay + ((by - ay) * (k + 1)) / n;
        let d = hwMax + GAP + 2.5; // (2.5: enough to tell a sidewalk's room)
        bg.each(Math.min(seg[0], seg[2]) - d, Math.min(seg[1], seg[3]) - d, Math.max(seg[0], seg[2]) + d, Math.max(seg[1], seg[3]) + d, (b) => { d = Math.min(d, segPoly(seg, buildings[b], 2)); });
        const w = Math.min(hwMax, Math.floor((d - GAP) * 4) / 4) * 2; // (0.25 m steps)
        if (w < MIN_W) { if (piece) out.push(piece); piece = null; narrow.set(row, 0); continue; } // (under or against a mapped building: a passage, or the data's)
        narrow.set(row, Math.min(narrow.get(row) ?? Infinity, w));
        if (!piece || piece.w !== w) {
          if (piece) out.push(piece);
          piece = [c, seg[0], seg[1]]; piece.w = w; piece.room = Infinity; piece.src = row;
        }
        piece.room = Math.min(piece.room, d - w / 2); // (m between the kerb and the nearest house)
        piece.push(seg[2], seg[3]);
      }
    }
    if (piece) out.push(piece);
  }
  return { roads: out, narrow };
}

/** Does ring r (from index 2) reach more than TOL into a building of grid g (vertex depth, both ways)? */
function intoAny(r, g) {
  const [x0, y0, x1, y1] = bbox(r, 2);
  let hit = false;
  g.each(x0, y0, x1, y1, (k) => {
    if (hit) return;
    const B = g.rings[k];
    for (const [P, Q] of [[r, B], [B, r]]) for (let i = 2; i + 1 < P.length && !hit; i += 2) if (inRing(Q, P[i], P[i + 1], 2) && ringDist(Q, P[i], P[i + 1], 2) > TOL) hit = true;
  });
  return hit;
}

/** Mapped footprints with the shallow overlaps of simplification removed (see the head); deeper ones (data) stay. */
export const SNAP = 1.5;
export function snapBuildings(B) {
  const g = polyGrid(B, 2), out = B.slice(), area = B.map((r) => { const [x0, y0, x1, y1] = bbox(r, 2); return (x1 - x0) * (y1 - y0); });
  B.forEach((A, a) => {
    const [x0, y0, x1, y1] = g.box[a];
    g.each(x0, y0, x1, y1, (b) => {
      if (b <= a) return;
      const [s, l] = area[a] <= area[b] ? [a, b] : [b, a];
      for (const [p, q] of [[s, l], [l, s]]) { // (the smaller's corners onto the larger's wall, then the other way)
        const P = out[p], Q = out[q];
        let n = 0, deep = 0;
        for (let i = 2; i + 1 < P.length; i += 2) if (inRing(Q, P[i], P[i + 1], 2)) { n++; deep = Math.max(deep, ringDist(Q, P[i], P[i + 1], 2)); }
        if (!n || deep <= TOL || deep > SNAP || n * 2 === P.length - 2) continue; // (none, within tolerance, data, or inside it)
        const R = P.slice();
        for (let i = 2; i + 1 < R.length; i += 2) if (inRing(Q, R[i], R[i + 1], 2)) { const m = nearestOn(Q, R[i], R[i + 1]); R[i] = m[0]; R[i + 1] = m[1]; }
        out[p] = R;
      }
    });
  });
  return out;
}
/** The nearest point on ring r's boundary (from index 2) to (x, y). */
function nearestOn(r, x, y) {
  let best = Infinity, bx = x, by = y;
  const n = (r.length - 2) >> 1;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = r[2 + j * 2], ay = r[3 + j * 2], cx = r[2 + i * 2], cy = r[3 + i * 2], dx = cx - ax, dy = cy - ay, L = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)), px = ax + dx * t, py = ay + dy * t, d = Math.hypot(px - x, py - y);
    if (d < best) { best = d; bx = px; by = py; }
  }
  return [bx, by];
}

/** The ML footprints kept (see the head): sp is a core/space createSpace over the fitted roads. */
export function keepMs(C, sp) {
  const osm = polyGrid(C.buildings || [], 2), kept = [], keptG = { rings: kept, each: null };
  const grid = new Map(), cell = 20, key = (a, b) => a * 100003 + b;
  const seen = new Uint32Array((C.buildings_ms || []).length); let stamp = 0; // (no Set per query: a scene asks once per ML footprint)
  keptG.each = (x0, y0, x1, y1, f) => { stamp++; for (let a = Math.floor(x0 / cell); a <= Math.floor(x1 / cell); a++) for (let b = Math.floor(y0 / cell); b <= Math.floor(y1 / cell); b++) { const l = grid.get(key(a, b)); if (l) for (const k of l) if (seen[k] !== stamp) { seen[k] = stamp; f(k); } } };
  for (const r of C.buildings_ms || []) {
    if (intoAny(r, osm) || intoAny(r, keptG)) continue;
    const [x0, y0, x1, y1] = bbox(r, 2), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rad = Math.hypot(x1 - x0, y1 - y0) / 2;
    let bad = false;
    for (const g of [sp.road, sp.railGrid]) g.visit(cx, cy, rad + g.reach, (s) => { if (!bad && s[4] - segPoly(s, r, 2) > TOL) bad = true; });
    for (let i = 2; i + 1 < r.length && !bad; i += 2) if (sp.wet(r[i], r[i + 1])) bad = true;
    if (bad) continue;
    const k = kept.push(r) - 1;
    for (let a = Math.floor(x0 / cell); a <= Math.floor(x1 / cell); a++) for (let b = Math.floor(y0 / cell); b <= Math.floor(y1 / cell); b++) (grid.get(key(a, b)) || grid.set(key(a, b), []).get(key(a, b))).push(k);
  }
  return kept;
}

const _clip = [0, 0, 0, 0, 0, 0];
function clipSegBox(x0, y0, x1, y1, H) {
  const dx = x1 - x0, dy = y1 - y0;
  let t0 = 0, t1 = 1;
  for (let k = 0; k < 4; k++) {
    const p = k === 0 ? -dx : k === 1 ? dx : k === 2 ? -dy : dy;
    const q = k === 0 ? x0 + H : k === 1 ? H - x0 : k === 2 ? y0 + H : H - y0;
    if (p === 0) { if (q < 0) return false; }
    else {
      const r = q / p;
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
      else { if (r < t0) return false; if (r < t1) t1 = r; }
    }
  }
  _clip[0] = x0 + dx * t0; _clip[1] = y0 + dy * t0;
  _clip[2] = x0 + dx * t1; _clip[3] = y0 + dy * t1;
  _clip[4] = t0; _clip[5] = t1;
  return true;
}

function coreRowsClipped(coreEdges, H, clsMin = 6, clsMax = 6) {
  const rows = [], edges = new Map();
  for (const e of coreEdges) {
    if ((e.flags & 16) || e.cls < clsMin || e.cls > clsMax || !e.pts || e.pts.length < 4 || (e.len != null && e.len < 6)) continue;
    let cur = null;
    for (let i = 0; i + 3 < e.pts.length; i += 2) {
      if (!clipSegBox(e.pts[i], e.pts[i + 1], e.pts[i + 2], e.pts[i + 3], H)) { if (cur) { rows.push(cur); edges.set(cur, e); cur = null; } continue; }
      if (!cur) cur = [e.cls, _clip[0], _clip[1], _clip[2], _clip[3]];
      else cur.push(_clip[2], _clip[3]);
      if (_clip[5] < 1) { rows.push(cur); edges.set(cur, e); cur = null; }
    }
    if (cur && cur.length >= 5) { rows.push(cur); edges.set(cur, e); }
  }
  return { rows, edges };
}

/** The scene's fitted ground plan: {roads, buildings, buildings_ms, drive, narrow, lines (the scene rows)} (see the
 *  head; narrow: fitRoads'; edges: Map(scene row → its world-core edge) or null; each piece's `src` is its scene row); drive: the scene rows wide
 *  enough all along for the illustrative f(t) vehicles (logic.js planVehicles: lanes 3.2 m out on classes ≤ 1, 1.8 m
 *  on the others, plus half a car). */
export function fitScene(C) {
  const baseRows = [...(C.roads || [])];
  const edges = C.coreRoads ? rowEdges(baseRows, C.coreRoads.edges) : null; // (C.coreRoads: core/roads.js decodeRoads of the scene's file)
  if (C.coreRoads?.edges?.length && C.coreRoads.edges[0]?.pts) {
    const extra = coreRowsClipped(C.coreRoads.edges, C.half_m || 1500, 6, 6);
    for (const r of extra.rows) { baseRows.push(r); edges?.set(r, extra.edges.get(r)); }
  }
  let widths = null;
  if (edges) { widths = new Map(); for (const [r, e] of edges) widths.set(r, edgeWidth(e)); }
  const buildings = snapBuildings(C.buildings || []), { roads, narrow } = fitRoads(baseRows, buildings, widths);
  let rail = C.rail;
  if ((C.rail || []).some((r) => r[0] === 1)) {
    const bg = polyGrid(buildings, 2);
    rail = surfaceRail(C.rail, (x, y) => bg.touch(x, y, 0.2));
  }
  const sp = createSpace({ ...C, buildings, buildings_ms: [], rail }, { roads });
  const drive = (C.roads || []).filter((r) => r[0] > 4 || (narrow.get(r) ?? Infinity) >= (r[0] <= 1 ? 8.2 : 5.4));
  const out = { roads, buildings, buildings_ms: keepMs({ ...C, buildings }, sp), drive, narrow, lines: baseRows, space: sp, edges };
  if (C.rail) out.rail = rail;
  return out;
}
