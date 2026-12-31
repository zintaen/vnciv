// Automatic OSM bridge deck elevation, smooth clearance arch, Hermite approach ramps, and structural
// geometry (concrete deck slab, parapets/guardrails, piers). Pure JS (no three.js / WebGL), Node-testable.
// Algorithmic structure for network grouping, bank abutment elevation resolution, and deck slab/parapet
// emission adapted from OpenGeoWorld (MIT License, https://github.com/perezjoan/opengeoworld).
import { reflectance as hex3 } from "../../../core/util.js";
import { inRing, polyGrid, riverGrid, ROAD_W, SIDEWALK, segGrid, widthOf } from "../../../core/space.js";
import { pointAt } from "../../../core/graph.js";

const CUT = 4.2; // m: a deck over the ground where the drawn land ends under it (the arch's own most)
const CELL = 40; // m: spatial hash cell size for O(1) lift(x, y)
const SNAP_EXACT = 0.6; // m: shared OSM node snapping within a layer
const SNAP = 4; // m: inline collinear gap snapping between open bridge tips
const SNAP_DRY = 1.5; // m: bridge abutment -> dry street endpoint matching
const MIN_ALIGN_DOT = 0.65; // reject perpendicular cross streets (~<49° deviation only)
const MIN_WET_LEN = 12; // m: minimum continuous wet crossing length for fallback detection
const STREET_CLEAR = 4.5 + 0.65; // m: a deck's top over the street that passes under: 4.5 m free (what TCVN 4054:2005 asks over the smaller roads) and the slab
const SUB_STEP = 8; // m: max segment length along bridge decks & long wet-fallback lines
const LINE_UP = 0.3; // m: a deck over the straight line between its ends where that is clear of the ground by itself
const RISE_CAP = 65; // m: S-curve climb length from dry abutment to full viaduct clearance
const SLAB_THICK = 0.65; // m: concrete deck slab depth
const RAIL_CLEAR = 5.3 + 0.3 + SLAB_THICK, RAIL_HALF = 3, RAIL_REACH = 160; // m: a street's deck over a railway: 5.3 m free above the rail (Decree 16/2026/ND-CP art. 13(2)(c), narrow gauge, "not less than"; the
// standard gauge's 6.55 m is not told apart: the maps' rails carry no gauge here), the rail's top 0.3 m over the ground (systems/ground.js), the slab; half the way it stays so high; how far the streets before it may climb
/** How steep a bridge over a railway and the streets that climb to it may be, by class (motorway/trunk, primary, secondary, tertiary, other): TCVN 4054:2005 table 15, plain, for the grades III, IV, IV, V (5, 6, 6, 7 %)
 *  and VI (9 %, here 8). Which grade a class of OpenStreetMap stands for is our assumption. */
export const GRADE = [0.05, 0.06, 0.06, 0.07, 0.08];
/** The same for class c, `more` steeper, but nowhere over 9 % then. */
export const gradeOf = (c, more = 0) => { const g = GRADE[Math.min(c, 4)]; return more ? Math.max(g, Math.min(0.09, g + more)) : g; };
const BEND = 0.15; // the share of a climb, at its foot and at its top, in which it bends into the level
/** 0 → 1 over t 0 → 1: a straight climb, rounded at both ends (hermite is half as steep again in its middle). */
const climb = (t) => { const c = clamp(t, 0, 1), k = 1 / (2 * BEND * (1 - BEND)); return c < BEND ? k * c * c : c > 1 - BEND ? 1 - k * (1 - c) ** 2 : (c - BEND / 2) / (1 - BEND); };
const PARAPET_H = 1.07; // m: parapet and rail above the deck: a bridge's handrail is at least 1 070 mm (QCVN 07-4:2023/BXD, 2.9.10)
const SPAN_SIDE = 40; // m: a deck this near the line between two towers is theirs (Mỹ Thuận's two bridges are 350 m apart)
const PIER_STEP = 28; // m: pier spacing on spans > 24 m
const MIN_PIER_SPAN = 24; // m

/** Compact walkway allowance (m total width, 1.2 m per side) added to bridge carriageway widths. */
export const BRIDGE_SIDEWALK = (cls) => (cls <= 4 ? 2.4 : 0);

// A path over water is a footbridge: as narrow as one, a thin deck on slim piers, a light railing, level with its banks.
const FOOT_W = 2.4, FOOT_ARCH = 0.5, FOOT_SLAB = 0.28, FOOT_PIER = 9, BANK_REACH = 30; // m
const isFoot = (cls) => cls === 5 || cls === 7;

/** The buildings of C without those that are a footbridge's own outline: over the water, with a path running through (no house: it stood on the bridge like a wall).
 *  ponytail: the path is then drawn FOOT_W wide and the pavilions on it are left out; draw the outline itself as the deck if more than a handful turn up. */
export function noDecks(C) {
  const paths = (C.roads || []).filter((r) => isFoot(r[0])); if (!paths.length || !C.buildings?.length || !(C.water?.length || C.rivers?.length)) return C.buildings;
  const W = polyGrid(C.water || []), R = riverGrid(C.rivers), land = C.land?.length ? polyGrid(C.land) : null;
  const wet = (x, y) => (W.inside(x, y) >= 0 && !(land && land.inside(x, y) >= 0)) || R.clear(x, y, 1) < 0, over = [];
  for (const r of paths) for (let i = 1; i + 3 < r.length; i += 2) { const dx = r[i + 2] - r[i], dy = r[i + 3] - r[i + 1], L = Math.hypot(dx, dy), n = Math.max(1, Math.ceil(L / 4)); for (let k = 0.5; k < n; k++) { const x = r[i] + (dx * k) / n, y = r[i + 1] + (dy * k) / n; if (wet(x, y)) over.push([x, y, L / n]); } }
  if (!over.length) return C.buildings;
  return C.buildings.filter((b) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 2; i + 1 < b.length; i += 2) { x0 = Math.min(x0, b[i]); x1 = Math.max(x1, b[i]); y0 = Math.min(y0, b[i + 1]); y1 = Math.max(y1, b[i + 1]); }
    let m = 0; for (const [x, y, L] of over) if (x > x0 && x < x1 && y > y0 && y < y1 && inRing(b, x, y, 2)) m += L; if (m < 8) return true;
    let n = 0, q = 0; for (let i = 2; i + 1 < b.length; i += 2) { q++; if (wet(b[i], b[i + 1])) n++; } return n < 0.6 * q;
  });
}

/** The buildings without those that lie across the middle of an expressway (4 m of it or more; edges: core/roads.js): the roof of its toll station, no house. Drawn as
 *  one it stood on the lanes, and the traffic was shut out of the whole ramp (tile 1183/1807).
 *  (detail/tiles.js keeps them as the plan's `tolls`: a roof on pillars, geom.js canopies) */
export function noTollRoofs(buildings, edges) {
  const L = edges.filter((e) => e.flags & 512 && !(e.flags & 24) && !e.layer); if (!L.length) return buildings;
  const g = polyGrid(buildings, 2), m = new Map(), at = [0, 0, 0];
  for (const e of L) for (let s = 0.5; s < e.len; s++) { pointAt(e, s, 1, 0, at); g.each(at[0], at[1], at[0], at[1], (k) => { if (inRing(buildings[k], at[0], at[1], 2)) m.set(k, (m.get(k) || 0) + 1); }); }
  return buildings.filter((_, k) => !(m.get(k) >= 4));
}

/** Rows of paths that end in the water go on to the nearest bank (mostly straight ahead), and a path over water takes a footbridge's width. */
function footRows(roads, wet) {
  if (!wet) return;
  let deg = null; const key = (x, y) => `${Math.round(x)},${Math.round(y)}`;
  for (let k = 0; k < roads.length; k++) {
    let row = roads[k]; if (!isFoot(row[0]) || row.length < 5) continue;
    let over = false; for (let i = 1; i + 1 < row.length && !over; i += 2) over = wet(row[i], row[i + 1]) || (i + 3 < row.length && wet((row[i] + row[i + 2]) / 2, (row[i + 1] + row[i + 3]) / 2));
    if (!over) continue;
    { const r = row.slice(); for (const q of Object.keys(row)) if (!(q >= 0)) r[q] = row[q]; r.src = row.src ?? row; r.w = Math.min(row.w ?? FOOT_W, 3); row = roads[k] = r; } // (the scene's own row stays as its file has it: heights.js counts its points)
    if (!deg) { deg = new Map(); for (const r of roads) for (let i = 1; i + 1 < r.length; i += 2) { const k = key(r[i], r[i + 1]); deg.set(k, (deg.get(k) || 0) + (i === 1 || i + 3 > r.length ? 1 : 2)); } }
    for (const end of [1, 0]) {
      const i = end ? row.length - 2 : 1, j = end ? i - 2 : 3, x = row[i], y = row[i + 1]; if (!wet(x, y) || deg.get(key(x, y)) !== 1) continue;
      const L = Math.hypot(x - row[j], y - row[j + 1]) || 1, tx = (x - row[j]) / L, ty = (y - row[j + 1]) / L; let best = null, bd = Infinity;
      for (let a = 0; a < 24; a++) { const ux = Math.cos((a * Math.PI) / 12), uy = Math.sin((a * Math.PI) / 12), turn = 1.5 - 0.5 * (ux * tx + uy * ty); if (turn > 1.6) continue; /* (the bank only behind: a jetty, it ends there) */ for (let r = 1; r <= BANK_REACH && r * turn < bd; r++) if (!wet(x + ux * r, y + uy * r)) { bd = r * turn; best = [x + ux * (r + 1.5), y + uy * (r + 1.5)]; } }
      if (best) row.splice(end ? row.length : 1, 0, ...best);
    }
  }
}


const COL_SLAB = hex3("#aaa8a2");
const COL_SLAB_UNDERSIDE = COL_SLAB.map((v) => v * 0.82);
const COL_PARAPET = hex3("#bdbbb5");
const COL_RAIL = hex3("#8b8984");
const COL_PIER = hex3("#a09e98");
const COL_PIER_BASE = hex3("#7c7a75"), COL_WET = hex3("#4d5046"), COL_FOAM = hex3("#c9d6d2"); // (the tide's dark mark on a pier in the water, and the white water round its foot)

const cellKey = (ix, iy) => ix * 32768 + iy; // (a small integer, no string per lookup: a scene spans ±2.5 km, the finest cell 0.6 m)
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const hermite = (t) => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

class SnapGraph {
  constructor(snap = SNAP_EXACT) {
    this.snap = snap;
    this.nodes = [];
    this.grid = new Map();
    this.at = new Map();
  }
  /** The node of a point: always the same one for the same point. (The nearest one at the time: between pieces shorter than snap, a node made later was nearer, the bridge fell apart there and its deck lay 25 m lower for 5 m.) */
  getOrCreate(x, y) {
    const k = `${Math.round(x * 50)},${Math.round(y * 50)}`; let n = this.at.get(k); if (!n) this.at.set(k, (n = this.near(x, y))); return n;
  }
  near(x, y) {
    const gx = Math.floor(x / this.snap), gy = Math.floor(y / this.snap);
    let best = null, bd = this.snap;
    for (let ix = gx - 1; ix <= gx + 1; ix++) {
      for (let iy = gy - 1; iy <= gy + 1; iy++) {
        const list = this.grid.get(cellKey(ix, iy));
        if (!list) continue;
        for (const id of list) {
          const n = this.nodes[id];
          const d = Math.hypot(n.x - x, n.y - y);
          if (d <= bd) { bd = d; best = n; }
        }
      }
    }
    if (best) return best;
    const node = { id: this.nodes.length, x, y, bridgeEdges: [] };
    this.nodes.push(node);
    const k = cellKey(gx, gy);
    (this.grid.get(k) || this.grid.set(k, []).get(k)).push(node.id);
    return node;
  }
}

function buildTunnelGrid(C) {
  const tEdges = (C?.coreRoads?.edges || []).filter((e) => (e.flags & 16) && e.cls <= 4 && e.pts?.length >= 4);
  if (!tEdges.length) return null;
  return segGrid(tEdges.map((e) => Object.assign([e.cls, ...e.pts], { e })), () => 0.01);
}

function hasWetBuildingNear(sp0, mx, my, radius = 26) {
  if (!sp0?.buildings?.each || !sp0?.wet) return false;
  let found = false;
  sp0.buildings.each(mx - radius, my - radius, mx + radius, my + radius, (k) => {
    if (found) return;
    const r = sp0.buildings.rings[k], from = sp0.buildings.from ?? 2;
    let cx = 0, cy = 0, m = 0;
    for (let i = from; i + 1 < r.length; i += 2) { cx += r[i]; cy += r[i + 1]; m++; }
    if (m > 0 && sp0.wet(cx / m, cy / m)) found = true;
  });
  return found;
}

function maybeSubdivideRow(row, step, wantSplit) {
  const pts = [];
  for (let i = 1; i + 3 < row.length; i += 2) {
    const ax = row[i], ay = row[i + 1], bx = row[i + 2], by = row[i + 3];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 0.1) continue;
    if (i === 1) pts.push(ax, ay);
    const n = len > step && wantSplit(ax, ay, bx, by, len) ? Math.ceil(len / step) : 1;
    for (let k = 1; k <= n; k++) pts.push(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n);
  }
  return pts;
}

/** How far a bridge goes on from (x, y) on it to where it ends, along `ways` ([[x, y, …]], all of it, each piece once): [toward the middle of the tile, away from it] | null: none there. */
export function deckLeft(x, y, ways) {
  let w = null, at = 0, m = 5, px = 0, py = 0; for (const q of ways) for (let i = 0; i + 3 < q.length; i += 2) { const dx = q[i + 2] - q[i], dy = q[i + 3] - q[i + 1], t = Math.max(0, Math.min(1, ((x - q[i]) * dx + (y - q[i + 1]) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(q[i] + dx * t - x, q[i + 1] + dy * t - y); if (d < m) { m = d; w = q; at = i; px = q[i] + dx * t; py = q[i + 1] + dy * t; } }
  if (!w) return null; const out = [Infinity, Infinity];
  for (const back of [true, false]) {
    const seen = new Set([w]); let l = 0, a = px, b = py, bx = 0, by = 0, run = back ? w.slice(0, at + 2) : w.slice(at + 2);
    for (let k = 0, rev = back; run && k < 40; k++) {
      for (let i = 0; i < run.length; i += 2) { const o = rev ? run.length - 2 - i : i; const d = Math.hypot(run[o] - a, run[o + 1] - b); l += d; a = run[o]; b = run[o + 1]; if (!bx && !by && d > 0.01) { bx = (a - px) / d; by = (b - py) / d; } }
      run = ways.find((q) => !seen.has(q) && (Math.hypot(q[0] - a, q[1] - b) < 0.7 || Math.hypot(q.at(-2) - a, q.at(-1) - b) < 0.7)); if (run) { seen.add(run); rev = Math.hypot(run[0] - a, run[1] - b) >= 0.7; }
    }
    const k = Math.max(Math.abs(px + bx), Math.abs(py + by)) <= Math.max(Math.abs(px), Math.abs(py)) ? 0 : 1; out[k] = Math.min(out[k], l);
  }
  return out;
}

function dijkstraFrom(nodeIds, segs, compNodes) {
  const dist = new Map();
  const queue = [];
  for (const n of nodeIds) { // (an id, or [id, the metres already behind it])
    const [id, d] = Array.isArray(n) ? n : [n, 0];
    dist.set(id, d);
    queue.push([d, id]);
  }
  while (queue.length) {
    let bestIdx = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i][0] < queue[bestIdx][0]) bestIdx = i;
    const [d, u] = queue[bestIdx];
    queue[bestIdx] = queue[queue.length - 1];
    queue.pop();
    if (d > (dist.get(u) ?? Infinity)) continue;
    const node = compNodes.get(u);
    if (!node) continue;
    for (const si of node.bridgeEdges) {
      const s = segs[si];
      const v = s.na === u ? s.nb : s.na;
      const nd = d + s.len;
      if (nd < (dist.get(v) ?? Infinity)) {
        dist.set(v, nd);
        queue.push([nd, v]);
      }
    }
  }
  return dist;
}

function makeDryNeighborQuery(drySegs) {
  const grid = new Map();
  const CELL_D = 3.0;
  for (let di = 0; di < drySegs.length; di++) {
    const s = drySegs[di];
    for (const [ex, ey, endIdx] of [[s.ax, s.ay, 0], [s.bx, s.by, 1]]) {
      const k = cellKey(Math.floor(ex / CELL_D), Math.floor(ey / CELL_D));
      (grid.get(k) || grid.set(k, []).get(k)).push(di * 2 + endIdx);
    }
  }
  return function dryNeighborsAt(x, y, dirX = 0, dirY = 0, minDot = -2) {
    const gx = Math.floor(x / CELL_D), gy = Math.floor(y / CELL_D);
    const bySeg = new Map();
    for (let ix = gx - 1; ix <= gx + 1; ix++) {
      for (let iy = gy - 1; iy <= gy + 1; iy++) {
        const list = grid.get(cellKey(ix, iy));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const code = list[i], di = code >> 1, endIdx = code & 1, s = drySegs[di];
          const px = endIdx === 0 ? s.ax : s.bx, py = endIdx === 0 ? s.ay : s.by;
          const dist = Math.hypot(px - x, py - y);
          if (dist > SNAP_DRY) continue;
          const prev = bySeg.get(di);
          if (!prev || dist < prev.dist) bySeg.set(di, { di, s, endIdx, dist });
        }
      }
    }
    const out = [];
    for (const { di, s, endIdx } of bySeg.values()) {
      const fromA = endIdx === 0;
      const dtx = fromA ? s.tx : -s.tx, dty = fromA ? s.ty : -s.ty;
      if (minDot > -1.5 && dirX * dtx + dirY * dty < minDot) continue;
      out.push({ di, ds: s, fromA, dtx, dty });
    }
    return out;
  };
}

function dryStreetElevation(px, py, outX, outY, dryNeighborsAt, ground0, sp0, maxDist = 25) {
  const samples = [];
  if (!sp0?.wet?.(px, py)) samples.push(ground0(px, py));
  const alignedStarts = dryNeighborsAt(px, py, outX, outY, MIN_ALIGN_DOT);
  const starts = alignedStarts.length ? alignedStarts : dryNeighborsAt(px, py, 0, 0, -2);
  const visited = new Set();
  const queue = [];
  for (const st of starts) queue.push([st, 0]);
  while (queue.length) {
    const [{ di, ds, fromA, dtx, dty }, d] = queue.shift();
    if (d >= maxDist || visited.has(di)) continue;
    visited.add(di);
    const stepD = Math.min(ds.len, maxDist - d);
    const frac = stepD / (ds.len || 1);
    const sx = fromA ? ds.ax + (ds.bx - ds.ax) * frac : ds.bx + (ds.ax - ds.bx) * frac;
    const sy = fromA ? ds.ay + (ds.by - ds.ay) * frac : ds.by + (ds.ay - ds.by) * frac;
    if (!sp0?.wet?.(sx, sy)) samples.push(ground0(sx, sy));
    const nextD = d + ds.len;
    if (nextD < maxDist) {
      const farX = fromA ? ds.bx : ds.ax, farY = fromA ? ds.by : ds.ay;
      for (const nxt of dryNeighborsAt(farX, farY, dtx, dty, alignedStarts.length ? MIN_ALIGN_DOT : -2)) {
        if (!visited.has(nxt.di)) queue.push([nxt, nextD]);
      }
    }
  }
  if (!samples.length && sp0?.wet) {
    // Footbridge or riverbank edge without dry street sample: probe radial dry bank
    for (const rad of [10, 20]) {
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4, rx = px + Math.cos(a) * rad, ry = py + Math.sin(a) * rad;
        if (!sp0.wet(rx, ry)) samples.push(ground0(rx, ry));
      }
    }
  }
  return {
    zAbut: samples.length ? Math.max(...samples) : ground0(px, py),
    alignedStarts,
  };
}

/** Does the row, of OSM way id (0: not known), run along the stored piece g of way osm: past its middle within 1 m, and its way? */
const along = (row, id, g, osm) => { if (id && osm && id !== osm) return false; const [ax, ay, , bx, by] = g, x = (ax + bx) / 2, y = (ay + by) / 2, L = Math.hypot(bx - ax, by - ay) || 1; for (let i = 1; i + 3 < row.length; i += 2) { const dx = row[i + 2] - row[i], dy = row[i + 3] - row[i + 1], l = Math.hypot(dx, dy) || 1, t = clamp(((x - row[i]) * dx + (y - row[i + 1]) * dy) / (l * l), 0, 1); if (Math.hypot(row[i] + dx * t - x, row[i + 1] + dy * t - y) < 1 && Math.abs(dx * (bx - ax) + dy * (by - ay)) > 0.85 * l * L) return true; } return false; };
/** The same for a row that may be shorter than the stored piece: one straight piece counts by its own middle too (streets.js eased() cuts a street that changes its width into pieces of 0.5 m: half of them were no deck, and stood on 11 m of earth in the middle of a viaduct). */
const onPiece = (q, id, g, osm) => along(q, id, g, osm) || (q.length === 5 && along([0, g[0], g[1], g[3], g[4]], id, [q[1], q[2], 0, q[3], q[4]], osm));
/** A tile's rows of web/data/game/rail_decks.json [group, 1 deck | 0 street that climbs to it, OSM way, x, y (dm), cm over the ground, then each point less the one before, …; 3: a deck at its true height, x, y, height all in m, each its own] → {groups: Map(group → [{deck, osm, segs [[x0, y0, m, x1, y1, m]] of at most SUB_STEP}]),
 *  has(way, piece): is that piece of a bridge among them?} | null. */
function storedDecks(rows) {
  rows = rows?.filter((q) => q[1] !== 2); if (!rows?.length) return null;
  const groups = new Map();
  for (const [c, deck, osm, ...q0] of rows) {
    const p = q0.slice(); if (deck !== 3) for (let i = 3; i < p.length; i++) p[i] += p[i - 3]; if (deck !== 3) for (let i = 0; i < p.length; i++) p[i] /= i % 3 === 2 ? 100 : 10;
    const segs = []; for (let i = 0; i + 5 < p.length; i += 3) { const n = Math.max(1, Math.ceil(Math.hypot(p[i + 3] - p[i], p[i + 4] - p[i + 1]) / SUB_STEP)), q = (k) => [0, 1, 2].map((j) => (p[i + j] + ((p[i + 3 + j] - p[i + j]) * k) / n)); for (let k = 0; k < n; k++) segs.push([...q(k), ...q(k + 1)]); }
    const line = { deck: !!deck, true: deck === 3 /* (its true heights, core/profile.js toldHeights) */, osm, segs }; (groups.get(c) || groups.set(c, []).get(c)).push(line); 
  }
  const has = (osm, seg) => { for (const lines of groups.values()) for (const l of lines) if (l.deck && l.segs.some((g) => along([0, seg.ax, seg.ay, seg.bx, seg.by], osm, g, l.osm) || along([0, g[0], g[1], g[3], g[4]], osm, [seg.ax, seg.ay, 0, seg.bx, seg.by], l.osm))) return true; return false; };
  return { groups, has };
}

/**
 * Detect OSM bridges (`edge.flags & 8`) and wet river road crossings (`cls <= 4`, `>= 12 m` in `sp0.wet`)
 * excluding Tier-A landmark decks (`tierALift(mx, my) > 0.5`) and tunnels (`edge.flags & 16`).
 * Groups bridge segments independently from underpass ground roads, attaches aligned-only Hermite approach
 * ramps at shoreline/elevated abutments, tapers dry-approach ends flush to 0 m, and returns both global `lift(x, y)`
 * own(x, y): a street's true height there or null, own.bridges: the scene rows on bridges (heights.js): then a deck goes from the one to the other, arched only as far as it must to clear what is under it.
 * own.edge(x, y, cls): the same at the scene square's edge alone, where own also tells the ends on a hill's raised streets (detail/draw.js).
 * And per-row `liftFor(row)` / `isBridgeRow(row)` / `hasRowLift(row)` evaluators.
 */
export function detectOsmBridges(C, ground0 = () => 0, tierALift = null, sp0 = null, own = null) {
  const roads = C?.roads || [];
  if (!roads.length) {
    const emptyLift = () => 0;
    emptyLift.boxes = [];
    return { lift: emptyLift, liftFor: () => null, isBridgeRow: () => false, hasRowLift: () => false, bridges: [], hasBridges: false };
  }

  footRows(roads, sp0?.wet);
  const rails = (C.rail || []).filter((r) => r[0] === 0);
  /** Where the segment s crosses a railway: [x, y, the sine of the angle]. */
  const overRail = (s) => { const out = []; for (const r of rails) for (let i = 1; i + 3 < r.length; i += 2) {
    const ux = s.bx - s.ax, uy = s.by - s.ay, vx = r[i + 2] - r[i], vy = r[i + 3] - r[i + 1], k = ux * vy - uy * vx; if (Math.abs(k) < 1e-6) continue;
    const wx = r[i] - s.ax, wy = r[i + 1] - s.ay, t = (wx * vy - wy * vx) / k, q = (wx * uy - wy * ux) / k; if (t >= 0 && t <= 1 && q >= 0 && q <= 1) out.push([s.ax + ux * t, s.ay + uy * t, Math.abs(k) / (Math.hypot(ux, uy) * Math.hypot(vx, vy))]);
  } return out; };
  const edgesMap = C?.edges || null, kept = storedDecks(C.decks);
  const tunnelGrid = buildTunnelGrid(C);

  // 1. Collect raw road segments cleanly separated into bridge candidates vs dry surface streets
  const rawOsmSegs = [];
  const drySegs = [];
  const wetSegs = [];

  for (const row of roads) {
    if (!row || row.length < 5) continue;
    const cls = row[0];
    const rowKey = row.src ?? row;
    const w = widthOf(row);
    const fullHw = (w + BRIDGE_SIDEWALK(cls)) * 0.5;
    const edge = edgesMap?.get?.(rowKey) || edgesMap?.get?.(row) || null;
    const isTunnel = !!(edge && (edge.flags & 16));
    if (isTunnel) continue;
    const isOsmBridge = !!(edge && (edge.flags & 8)) || !!own?.bridges?.has(rowKey);

    const pts = maybeSubdivideRow(row, SUB_STEP, (ax, ay, bx, by, len) => {
      if (isOsmBridge) return true;
      if ((cls > 4 && !isFoot(cls)) || !sp0?.wet) return false;
      const samples = Math.max(2, Math.ceil(len / 10));
      for (let k = 0; k <= samples; k++) {
        const u = k / samples;
        if (sp0.wet(ax + (bx - ax) * u, ay + (by - ay) * u)) return true;
      }
      return false;
    });

    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i], ay = pts[i + 1], bx = pts[i + 2], by = pts[i + 3];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 0.1) continue;
      const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5;
      const isTierA = (tierALift?.(mx, my) || 0) > 0.5;
      const isWet = !!(sp0?.wet?.(mx, my));
      const nearTunnel = !isOsmBridge && !!tunnelGrid && tunnelGrid.clear(mx, my, 8) < 5;
      const seg = {
        ax, ay, bx, by, mx, my, len,
        tx: (bx - ax) / len, ty: (by - ay) / len,
        cls, w, fullHw,
        isOsmBridge, isTierA, isWet, rowKey,
      };

      if (isOsmBridge) {
        if (!kept?.has(edge?.osm ?? 0, seg)) rawOsmSegs.push(seg);
      } else if ((cls <= 4 || isFoot(cls)) && isWet && !isTierA && !nearTunnel && (isFoot(cls) || !hasWetBuildingNear(sp0, mx, my))) {
        wetSegs.push(seg);
      } else if (cls <= 6) {
        drySegs.push(seg);
      }
    }
  }

  // 2. Exclude Tier-A bridges cleanly (including dry ramp tips of a Tier-A bridge whose wet span is covered by Tier-A)
  const bridgeSegs = [];
  if (rawOsmSegs.length) {
    const gRaw = new SnapGraph(SNAP_EXACT);
    const osmAdj = new Map();
    for (let idx = 0; idx < rawOsmSegs.length; idx++) {
      const s = rawOsmSegs[idx];
      const na = gRaw.getOrCreate(s.ax, s.ay).id;
      const nb = gRaw.getOrCreate(s.bx, s.by).id;
      s._na = na; s._nb = nb;
      (osmAdj.get(na) || osmAdj.set(na, []).get(na)).push(idx);
      if (nb !== na) (osmAdj.get(nb) || osmAdj.set(nb, []).get(nb)).push(idx);
    }
    const seen = new Uint8Array(rawOsmSegs.length);
    for (let i = 0; i < rawOsmSegs.length; i++) {
      if (seen[i]) continue;
      const comp = [];
      const stack = [i];
      seen[i] = 1;
      while (stack.length) {
        const idx = stack.pop();
        const s = rawOsmSegs[idx];
        comp.push(s);
        for (const nid of [s._na, s._nb]) {
          for (const nbIdx of osmAdj.get(nid) || []) {
            if (!seen[nbIdx]) { seen[nbIdx] = 1; stack.push(nbIdx); }
          }
        }
      }
      const hasTierA = comp.some((s) => s.isTierA);
      let nonTierAWet = 0;
      for (const s of comp) if (!s.isTierA && s.isWet) nonTierAWet += s.len;
      for (const s of comp) {
        if (s.isTierA) continue;
        if (hasTierA && nonTierAWet < MIN_WET_LEN) continue;
        bridgeSegs.push(s);
      }
    }
  }

  // 3. Filter wet-fallback segments to contiguous wet crossings >= 12 m
  if (wetSegs.length) {
    const gWet = new SnapGraph(SNAP_EXACT);
    const wetAdj = new Map();
    for (let idx = 0; idx < wetSegs.length; idx++) {
      const s = wetSegs[idx];
      const na = gWet.getOrCreate(s.ax, s.ay).id;
      const nb = gWet.getOrCreate(s.bx, s.by).id;
      s._na = na; s._nb = nb;
      (wetAdj.get(na) || wetAdj.set(na, []).get(na)).push(idx);
      if (nb !== na) (wetAdj.get(nb) || wetAdj.set(nb, []).get(nb)).push(idx);
    }
    const seen = new Uint8Array(wetSegs.length);
    for (let i = 0; i < wetSegs.length; i++) {
      if (seen[i]) continue;
      const comp = [];
      const stack = [i];
      seen[i] = 1;
      let wetLen = 0;
      while (stack.length) {
        const idx = stack.pop();
        const s = wetSegs[idx];
        comp.push(s);
        wetLen += s.len;
        for (const nid of [s._na, s._nb]) {
          for (const nbIdx of wetAdj.get(nid) || []) {
            if (!seen[nbIdx]) { seen[nbIdx] = 1; stack.push(nbIdx); }
          }
        }
      }
      if (wetLen >= (sp0?.leastWet ?? MIN_WET_LEN)) {
        for (const s of comp) bridgeSegs.push(s);
      } else {
        for (const s of comp) drySegs.push(s);
      }
    }
  }

  if (!bridgeSegs.length && !kept) {
    const emptyLift = () => 0;
    emptyLift.boxes = [];
    return { lift: emptyLift, liftFor: () => null, isBridgeRow: () => false, hasRowLift: () => false, bridges: [], hasBridges: false };
  }

  // 4. Build a bridge-only topological graph (exact OSM nodes within 0.6 m, plus inline degree-1 tip gap stitching <= 4 m
  // without ever merging parallel sibling ramp tips sideways or absorbing perpendicular underpass streets)
  const bGraph = new SnapGraph(SNAP_EXACT);
  for (let idx = 0; idx < bridgeSegs.length; idx++) {
    const s = bridgeSegs[idx];
    s.na = bGraph.getOrCreate(s.ax, s.ay).id;
    s.nb = bGraph.getOrCreate(s.bx, s.by).id;
    bGraph.nodes[s.na].bridgeEdges.push(idx);
    if (s.nb !== s.na) bGraph.nodes[s.nb].bridgeEdges.push(idx);
  }

  const tipInfo = (node) => {
    const bs = bridgeSegs[node.bridgeEdges[0]];
    const atA = bs.na === node.id;
    return { outX: atA ? -bs.tx : bs.tx, outY: atA ? -bs.ty : bs.ty, si: node.bridgeEdges[0] };
  };
  const mergeNodes = new Int32Array(bGraph.nodes.length);
  for (let i = 0; i < mergeNodes.length; i++) mergeNodes[i] = i;
  const findN = (u) => { while (mergeNodes[u] !== u) u = mergeNodes[u] = mergeNodes[mergeNodes[u]]; return u; };
  const tipNodes = bGraph.nodes.filter((n) => n.bridgeEdges.length === 1);
  for (let a = 0; a < tipNodes.length; a++) {
    const na = tipNodes[a];
    if (findN(na.id) !== na.id) continue;
    const ta = tipInfo(na);
    let best = null, bd = SNAP;
    for (let b = a + 1; b < tipNodes.length; b++) {
      const nb = tipNodes[b];
      if (findN(nb.id) !== nb.id) continue;
      const d = Math.hypot(nb.x - na.x, nb.y - na.y);
      if (d < 0.05 || d > bd) continue;
      const tb = tipInfo(nb);
      if (ta.si === tb.si) continue;
      const ux = (nb.x - na.x) / d, uy = (nb.y - na.y) / d;
      if (ta.outX * ux + ta.outY * uy > MIN_ALIGN_DOT && -(tb.outX * ux + tb.outY * uy) > MIN_ALIGN_DOT) {
        bd = d; best = nb;
      }
    }
    if (best) {
      const keepId = na.id, dropId = best.id;
      mergeNodes[dropId] = keepId;
      for (const si of best.bridgeEdges) {
        const s = bridgeSegs[si];
        if (s.na === dropId) s.na = keepId;
        if (s.nb === dropId) s.nb = keepId;
        if (!na.bridgeEdges.includes(si)) na.bridgeEdges.push(si);
      }
      na.x = (na.x + best.x) * 0.5;
      na.y = (na.y + best.y) * 0.5;
      best.bridgeEdges.length = 0;
    }
  }

  const dryNeighborsAt = makeDryNeighborQuery(drySegs);
  /** Does a street or a path go through under these pieces of a bridge? */
  /** Where streets on the ground pass under these pieces: [piece, how far along it 0…1, x, y, the sine of the angle, the street's own piece]. */
  let dryAt = null; const near = [], add = (q) => { near.push(q[5]); };
  const streetsUnder = (segs) => segs.flatMap((s) => { const vx = s.bx - s.ax, vy = s.by - s.ay; dryAt ??= segGrid(drySegs.map((o) => [1, o.ax, o.ay, o.bx, o.by]), () => 0.01); near.length = 0; dryAt.visit((s.ax + s.bx) / 2, (s.ay + s.by) / 2, Math.max(Math.abs(vx), Math.abs(vy)) / 2 + 0.1, add); return near.sort((a, b) => a - b).map((k) => drySegs[k]).flatMap((o) => { const ux = o.bx - o.ax, uy = o.by - o.ay, k = ux * vy - uy * vx; if (Math.abs(k) < 1e-6) return []; const wx = s.ax - o.ax, wy = s.ay - o.ay, t = (wx * vy - wy * vx) / k, q = (wx * uy - wy * ux) / k; return t * o.len > 0.3 && (1 - t) * o.len > 0.3 && q >= 0 && q <= 1 ? [[s, q, s.ax + vx * q, s.ay + vy * q, Math.abs(k) / (Math.hypot(ux, uy) * s.len || 1), o]] : []; }); }), streetUnder = (segs) => streetsUnder(segs).length > 0;

  const bAdj = new Map();
  for (let idx = 0; idx < bridgeSegs.length; idx++) {
    const s = bridgeSegs[idx];
    s.id = idx;
    (bAdj.get(s.na) || bAdj.set(s.na, []).get(s.na)).push(idx);
    if (s.nb !== s.na) (bAdj.get(s.nb) || bAdj.set(s.nb, []).get(s.nb)).push(idx);
  }

  const seenB = new Uint8Array(bridgeSegs.length);
  const bridges = [];
  const liftedSegs = [];
  const boxes = [];
  const bridgeRowKeys = new Set();
  const rowBridgeIds = new Map(); // rowKey -> Set<brId>
  const markRow = (key, brId, isDeck = false) => {
    if (!key) return;
    if (isDeck) bridgeRowKeys.add(key);
    let set = rowBridgeIds.get(key);
    if (!set) rowBridgeIds.set(key, (set = new Set()));
    set.add(brId);
  };

  for (let i = 0; i < bridgeSegs.length; i++) {
    if (seenB[i]) continue;
    const brId = bridges.length;
    const compSegs = [];
    const stack = [i];
    seenB[i] = 1;
    const compNodes = new Map();

    while (stack.length) {
      const idx = stack.pop();
      const s = bridgeSegs[idx];
      compSegs.push(s);
      markRow(s.rowKey, brId, true);
      for (const nid of [s.na, s.nb]) {
        if (!compNodes.has(nid)) {
          const gn = bGraph.nodes[nid];
          compNodes.set(nid, { id: nid, x: gn.x, y: gn.y, bridgeEdges: [] });
        }
        const cn = compNodes.get(nid);
        if (!cn.bridgeEdges.includes(idx)) cn.bridgeEdges.push(idx);
        for (const nbIdx of bAdj.get(nid) || []) {
          if (!seenB[nbIdx]) { seenB[nbIdx] = 1; stack.push(nbIdx); }
        }
      }
    }

    // Identify open abutment tips (degree 1 in bridge component, else farthest pair); a piece so short that both its ends are one node leads nowhere
    let endIds = [];
    const loop = (i) => +(bridgeSegs[i].na === bridgeSegs[i].nb);
    for (const [nid, cn] of compNodes) {
      cn.bridgeEdges.sort((p, q) => loop(p) - loop(q)); // (the end's own way out is read from the first)
      if (new Set(cn.bridgeEdges.map((k) => (bridgeSegs[k].na === nid ? bridgeSegs[k].nb : bridgeSegs[k].na)).filter((o) => o !== nid)).size === 1) endIds.push(nid); // (told by the nodes next to it: pieces shorter than the snap begin and end at one node, or two of them join the same two. A widening bridge, drawn in pieces of 0.4 m, had no end at a tile's side)
    }
    if (!endIds.length) {
      const ids = [...compNodes.keys()];
      let maxD = -1, pair = [ids[0], ids[ids.length - 1]];
      for (let a = 0; a < ids.length; a++) {
        const na = compNodes.get(ids[a]);
        for (let b = a + 1; b < ids.length; b++) {
          const nb = compNodes.get(ids[b]);
          const d = Math.hypot(na.x - nb.x, na.y - nb.y);
          if (d > maxD) { maxD = d; pair = [ids[a], ids[b]]; }
        }
      }
      endIds = pair[0] === pair[1] ? [pair[0]] : pair;
    }

    const dToEnd = dijkstraFrom(endIds, bridgeSegs, compNodes);
    let maxMidDist = 0;
    const wetEndIds = new Set();
    for (const s of compSegs) {
      const da = dToEnd.get(s.na) ?? 0, db = dToEnd.get(s.nb) ?? 0;
      const dMid = 0.5 * (da + db + s.len);
      if (dMid > maxMidDist) maxMidDist = dMid;
      if (s.isWet) { wetEndIds.add(s.na); wetEndIds.add(s.nb); }
    }
    const hasWetInComp = wetEndIds.size > 0;
    const dToWet = hasWetInComp ? dijkstraFrom([...wetEndIds], bridgeSegs, compNodes) : null;
    const spanLen = Math.max(1, 2 * maxMidDist);
    // (where the square or the tile ends the bridge goes on outside: that is no abutment, its deck stays at full height CUT, the same from both sides; it dipped to the water there, 40 % down and up again.
    //  From the scene square's deck, own, the tile's goes on as it is there)
    // (and where it ends soon after the side, in this tile or the next, no higher than 12 % brings it from there: 3 m of a deck went up 4.2 m, C.deckWays: the pieces of bridges in both)
    // (C.decks' rows of kind 2, tools/deck_cuts.mjs: how high the line from the bridge's one end to its other lies over the ground at the side: no deck goes down to the water there and up again)
    const lineAt = (x, y) => (C.decks || []).reduce((m, q) => (q[1] === 2 && Math.hypot(q[3] / 10 - x, q[4] / 10 - y) < 1 ? Math.max(m, q[5] / 100) : m), 0);
    const cuts = new Map(), cutHs = new Map(), short = []; for (const eid of endIds) { const n = compNodes.get(eid), b = bridgeSegs[n.bridgeEdges[0]], at = (own?.edge ?? own)?.(n.x, n.y, b.cls) ?? null, g = ground0(n.x, n.y); if (isFoot(b.cls)) continue;
      if (C.square && at != null ? at - g > CUT - 0.5 : C.half_m && Math.abs(Math.max(Math.abs(n.x), Math.abs(n.y)) - C.half_m) < 0.6 && (b.isOsmBridge || sp0?.wet?.(n.x, n.y))) {
        const [here, there] = (C.square && at == null && C.deckWays && deckLeft(n.x, n.y, C.deckWays)) || [Infinity, Infinity], h = Math.min(CUT, 0.12 * Math.min(here, there)); cutHs.set(eid, h); if (h < CUT && there < here) short.push(eid);
        const line = C.square && at == null ? lineAt(n.x, n.y) : 0; cuts.set(eid, C.square ? at ?? g + Math.max(line + LINE_UP, h + (h < CUT ? Math.max(0, (own?.(n.x, n.y, b.cls) ?? g) - g) * (1 - h / CUT) : 0)) : (at ?? g) + CUT); if (line && h === CUT) cutHs.set(eid, clamp(CUT - line, LINE_UP, CUT)); } }
    // (a scene square that holds only a few metres of the bridge: as high at the edge as they can climb at 12 %, the tile goes on from there. Đông Hà's 10 m went up 4.2 m like a wall)
    let cutH = CUT; if (cuts.size && !C.square) { const d = dijkstraFrom(endIds.filter((e) => !cuts.has(e)), bridgeSegs, compNodes); for (const e of cuts.keys()) cutH = Math.min(cutH, (d.get(e) ?? Infinity) * 0.12); for (const e of cuts.keys()) { cuts.set(e, cuts.get(e) - CUT + cutH); cutHs.set(e, cutH); } }
    else if (cuts.size && !short.length) { cutH = Math.max(...cutHs.values()); for (const e of cuts.keys()) cutHs.set(e, cutH); }
    const dRise = cuts.size ? dijkstraFrom(endIds.filter((e) => !cuts.has(e) || short.includes(e)), bridgeSegs, compNodes) : dToEnd; // (one that comes down past the side rises from its height there)
    let riseLen = Math.min(spanLen * (cutH < CUT ? 1 : 0.5), RISE_CAP);
    const foot = compSegs.every((s) => isFoot(s.cls)), tall = foot ? FOOT_ARCH : cuts.size ? cutH : Math.min(4.2, Math.max(streetUnder(compSegs) ? 2.4 : hasWetInComp && spanLen >= 8 ? clamp(spanLen * 0.08, 0.65, 0.9) : 0.3, spanLen * 0.04)); // (2.4 m only over a street: a bridge of 7 m over a ditch was a hump of 2.4 m. Over water at least what gets a parapet, 0.6 m)
    const rampLen = clamp(spanLen * 0.25, 20, 30);

    // Resolve per-abutment elevation and aligned approach-ramp eligibility.
    // Dry approach tips >= 15 m from water (long viaducts) and all-dry overpasses taper cleanly to 0 m.
    const endDistMaps = endIds.map((eid) => dijkstraFrom([eid], bridgeSegs, compNodes));
    const abutInfo = endIds.map((eid) => {
      const node = compNodes.get(eid);
      const bs = bridgeSegs[node.bridgeEdges[0]];
      const atA = bs.na === eid;
      const outX = atA ? -bs.tx : bs.tx;
      const outY = atA ? -bs.ty : bs.ty;
      if (cuts.has(eid)) { const z = cuts.get(eid), h = cutHs.get(eid); return { eid, node, outX, outY, alignedStarts: [], hasDryRamp: false, zAbut: z - h, clearance: h, zDeck: z }; }
      const at = own?.(node.x, node.y) ?? null; if (at != null) return { eid, node, outX, outY, alignedStarts: [], hasDryRamp: false, zAbut: at, clearance: 0, zDeck: at };
      const { zAbut, alignedStarts } = dryStreetElevation(node.x, node.y, outX, outY, dryNeighborsAt, ground0, sp0, 25);
      const hasAlignedDryRamp = alignedStarts.length > 0;
      const isWetEnd = !!sp0?.wet?.(node.x, node.y);
      const distWet = dToWet ? (dToWet.get(eid) ?? Infinity) : Infinity;
      const isDryApproachEnd = !isWetEnd && (!hasWetInComp || distWet >= 15);
      const clearance = isDryApproachEnd || foot ? 0 : (hasAlignedDryRamp || isWetEnd ? tall * 0.45 : 0);
      return { eid, node, outX, outY, alignedStarts, hasDryRamp: hasAlignedDryRamp, zAbut, clearance, zDeck: zAbut + clearance };
    });

    const nodeVals = new Map(); let peakArch = tall;
    for (const [nid] of compNodes) {
      let wSum = 0, zSum = 0, cSum = 0, exact = null;
      for (let k = 0; k < endIds.length; k++) {
        const d = endDistMaps[k].get(nid);
        if (d === undefined) continue;
        if (d < 1e-6) { exact = abutInfo[k]; break; }
        const wt = 1 / d;
        wSum += wt;
        zSum += abutInfo[k].zAbut * wt;
        cSum += abutInfo[k].clearance * wt;
      }
      const zBase = exact ? exact.zAbut : wSum > 0 ? zSum / wSum : ground0(compNodes.get(nid).x, compNodes.get(nid).y);
      const cBase = exact ? exact.clearance : wSum > 0 ? cSum / wSum : 0;
      nodeVals.set(nid, { zBase, cBase, dEnd: dRise.get(nid) ?? (cuts.size ? Infinity : 0) });
    }

    const trueEnds = !!own && !cuts.size && abutInfo.every((a) => own(a.node.x, a.node.y) != null); if (trueEnds) { // (both ends at their true height: straight over, but 2.2 m clear of what lies under its middle)
      let low = Infinity; for (const s of compSegs) { const a = nodeVals.get(s.na), b = nodeVals.get(s.nb), d = (a.dEnd + b.dEnd + s.len) / 2; if (d > spanLen * 0.2) low = Math.min(low, (a.zBase + b.zBase) / 2 - ground0(s.mx, s.my)); }
      peakArch = foot ? FOOT_ARCH : clamp(2.2 - low, 0.3, tall);
      if (!foot) for (const [s, t, x, y] of streetsUnder(compSegs)) { const a = nodeVals.get(s.na), b = nodeVals.get(s.nb); peakArch = Math.max(peakArch, Math.min(2 * tall, tall + ground0(x, y) - a.zBase - (b.zBase - a.zBase) * t)); } // (and over a street as high as any bridge, reckoned from that street: Hà Nội's lay 1.2 m over the cars where the streets stand higher than the line between its ends)
      // (and over dry land that rises past that line, 40 m or more from any water: a long viaduct that ends on both sides of a hill ran 4 m deep in it, beside a street on it; Hạ Long. At a shore it is the heights' own error and is cut away)
      if (!foot) for (const s of compSegs) { const a = nodeVals.get(s.na), b = nodeVals.get(s.nb), d = (a.dEnd + b.dEnd + s.len) / 2, far = Math.min(dToWet?.get(s.na) ?? Infinity, dToWet?.get(s.nb) ?? Infinity); if (d > spanLen * 0.2 && far > 40) peakArch = Math.max(peakArch, Math.min(2 * tall, ground0(s.mx, s.my) + LINE_UP - (a.zBase + b.zBase) / 2)); }
      if (peakArch > tall) riseLen = Math.min(spanLen / 2, Math.max(riseLen, (1.5 * peakArch) / 0.08)); // (8 % at its steepest, where the span leaves room)
    }
    // over a railway: clear of the trains, and no steeper than its class. What the bridge itself is too short to climb, the streets before it climb: all that meet there, each as far as it
    // is by the street from the bridge's end, so none is left hanging at a junction. (Đông Hà's old Highway 9 lay 2 m over the track and the trains drove through the cars.)
    let ease = hermite, before = null; const quick = new Map(), rails = foot ? [] : compSegs.flatMap((s) => overRail(s).map(([x, y, sin]) => [s, x, y, sin, C.rail_top ?? RAIL_CLEAR])), under = new Set();
    // (and over a street, in a town square: the same climb to STREET_CLEAR. Where that brings no more than the arch alone, as at a bridge that begins at the square's edge or whose way ends at once, the arch stays)
    const zStreet = (x, y) => own(x, y) ?? ground0(x, y), streets = own && !foot && !cuts.size && !C.square ? streetsUnder(compSegs) : [];
    const clearNow = () => Math.min(...streets.map(([s, t, x, y]) => { const a = nodeVals.get(s.na), b = nodeVals.get(s.nb), c = a.cBase + (b.cBase - a.cBase) * t; return a.zBase + (b.zBase - a.zBase) * t + c + (peakArch - c) * ease(clamp(Math.min(a.dEnd + t * s.len, b.dEnd + (1 - t) * s.len) / riseLen, 0, 1)) - zStreet(x, y); }));
    const keep = () => ({ clear: clearNow(), peakArch, riseLen, ease, before, vals: [...nodeVals].map(([k, v]) => /** @type {[any, any]} */ ([k, { ...v }])) }), back = (o) => { ({ peakArch, riseLen, ease, before } = o); for (const [k, v] of o.vals) nodeVals.set(k, { ...v }); };
    const climbOver = (over) => {
      const grade = gradeOf(Math.min(...compSegs.map((s) => s.cls)), C.steeper), down = new Map(); let up = 0, lean = 0; for (const s of compSegs) lean = Math.max(lean, Math.abs(nodeVals.get(s.na).zBase - nodeVals.get(s.nb).zBase) / (s.len || 1)); 
        for (const a of abutInfo) for (let m = 0; m < 80; m += 10) lean = Math.max(lean, (ground0(a.node.x + a.outX * m, a.node.y + a.outY * m) - ground0(a.node.x + a.outX * (m + 10), a.node.y + a.outY * (m + 10))) / 10); // (lean: how steep the line from end to end, and the ground before it, is already)
      for (const [s, x, y, sin, clear] of over) {
        const a = nodeVals.get(s.na), b = nodeVals.get(s.nb), t = Math.hypot(x - s.ax, y - s.ay) / (s.len || 1), g0 = under.size ? zStreet(x, y) : ground0(x, y), half = RAIL_HALF / Math.max(0.3, sin);
        const fall = (b.zBase - a.zBase) / (s.len || 1); up = Math.max(up, clear + g0 - (a.zBase + fall * t * s.len) + Math.abs(fall) * half);
        endIds.forEach((e, k) => { const d = Math.min((endDistMaps[k].get(s.na) ?? Infinity) + t * s.len, (endDistMaps[k].get(s.nb) ?? Infinity) + (1 - t) * s.len) - half; down.set(e, Math.min(down.get(e) ?? Infinity, d)); });
      }
      if (up > 0) {
        ease = climb; peakArch = C.rail_top == null ? Math.max(up, peakArch) : up; riseLen = peakArch / (Math.max(grade - lean, grade * 0.4) * (1 - BEND));
        before = new Map(endIds.map((e) => { const n = compNodes.get(e); return [e, dryNeighborsAt(n.x, n.y).length ? clamp(riseLen - down.get(e), 0, under.size && !rails.length ? Math.min(RAIL_REACH, C.half_m - Math.max(Math.abs(n.x), Math.abs(n.y))) : RAIL_REACH) : 0]; })); // (at the square's edge every street is down again: the tile goes on from there)
        // (a street that climbs and then joins the very street that passes under: level again where they meet, up to half as steep again for it. Cà Mau's stood 5 m over it at the corner)
        if (under.size) { const at = (x, y) => `${Math.round(x)},${Math.round(y)}`, foot = new Set([...under].flatMap((o) => drySegs.filter((q) => q.rowKey === o.rowKey && Math.hypot((q.ax + q.bx - o.ax - o.bx) / 2, (q.ay + q.by - o.ay - o.by) / 2) < 60).flatMap((q) => [at(q.ax, q.ay), at(q.bx, q.by)]))); for (const q of bridgeSegs) for (const [n, x, y] of [[q.na, q.ax, q.ay], [q.nb, q.bx, q.by]]) if (!compNodes.has(n)) foot.add(at(x, y)); // (nor at the end of another bridge: Hạ Long's three)
        for (const [e, max] of before) { const n = compNodes.get(e), got = new Map(), Q = [[n.x, n.y, 0]]; while (Q.length) { Q.sort((p, q) => p[2] - q[2]); const [x, y, m] = Q.shift(), k = at(x, y); if (m >= max || got.has(k)) continue; got.set(k, m); if (foot.has(k)) { before.set(e, Math.min(max, 1.5 * m)); quick.set(e, before.get(e) / (m || 1)); break; } for (const { ds, fromA } of dryNeighborsAt(x, y)) if (!under.has(ds)) Q.push([fromA ? ds.bx : ds.ax, fromA ? ds.by : ds.ay, m + ds.len]); } } }
        const d = dijkstraFrom(before, bridgeSegs, compNodes); for (const [id, v] of nodeVals) { v.dEnd = d.get(id) ?? v.dEnd; v.cBase = 0; }
      }
    };
    const flat = keep(); if (rails.length) climbOver(rails);
    if (streets.length && clearNow() < STREET_CLEAR - 0.05) {
      const was = keep(); back(flat); for (const s of streets) under.add(s[5]); climbOver([...rails, ...streets.map(([s, , x, y, sin]) => [s, x, y, sin, STREET_CLEAR])]);
      if (clearNow() < was.clear + 0.05) { back(was); under.clear(); }
    }

    const evalSegAt = (s, t) => {
      const a = nodeVals.get(s.na), b = nodeVals.get(s.nb);
      const d = Math.min(a.dEnd + t * s.len, b.dEnd + (1 - t) * s.len);
      const archS = ease(clamp(d / riseLen, 0, 1));
      const zBase = a.zBase + (b.zBase - a.zBase) * t;
      const cBase = a.cBase + (b.cBase - a.cBase) * t;
      const clearance = cBase + (peakArch - cBase) * archS;
      const x = s.ax + (s.bx - s.ax) * t, y = s.ay + (s.by - s.ay) * t;
      const g0 = ground0(x, y);
      const targetZ = before ? Math.max(g0, zBase + clearance) : Math.max(g0, zBase) + clearance;
      return { x, y, targetZ };
    };

    const outSegs = [];
    for (const s of compSegs) {
      const ea = evalSegAt(s, 0), eb = evalSegAt(s, 1);
      const na = nodeVals.get(s.na), nb = nodeVals.get(s.nb);
      outSegs.push({
        ax: s.ax, ay: s.ay, bx: s.bx, by: s.by,
        len: s.len, cls: s.cls, w: s.w, fullHw: s.fullHw,
        za: ea.targetZ, zb: eb.targetZ, row: s.rowKey, wet: s.isWet,
      });
      liftedSegs.push({
        kind: "bridge",
        brId,
        ax: s.ax, ay: s.ay, bx: s.bx, by: s.by, len: s.len,
        zBaseA: na.zBase, zBaseB: nb.zBase,
        cBaseA: na.cBase, cBaseB: nb.cBase,
        dEndA: na.dEnd, dEndB: nb.dEnd,
        riseLen, peakArch, ease, trueEnds, row: s.rowKey,
        reach: s.fullHw + 0.9,
        x0: Math.min(s.ax, s.bx) - s.fullHw - 1,
        y0: Math.min(s.ay, s.by) - s.fullHw - 1,
        x1: Math.max(s.ax, s.bx) + s.fullHw + 1,
        y1: Math.max(s.ay, s.by) + s.fullHw + 1,
      });
      boxes.push([
        Math.min(s.ax, s.bx) - s.fullHw - 1,
        Math.min(s.ay, s.by) - s.fullHw - 1,
        Math.max(s.ax, s.bx) + s.fullHw + 1,
        Math.max(s.ay, s.by) + s.fullHw + 1,
      ]);
    }

    // 5. Propagate 20-30 m aligned Hermite approach ramps from elevated shore abutments only
    const rampEntries = [];
    const rampBest = new Map(); // drySegIdx -> best { ds, fromA, d0, zDeck }
    const bfs = [];
    if (before) { // (the streets that climb to a bridge over a railway, by the metres left till the climb begins, most first; none over the track itself. One that turns off begins to go down past the other's edge)
      const far = new Map(), best = new Map(), at = (x, y) => `${Math.round(x)},${Math.round(y)}`, Q = abutInfo.filter((ab) => before.get(ab.eid) > 0.5).map((ab) => ({ x: ab.node.x, y: ab.node.y, left: before.get(ab.eid), A: before.get(ab.eid), sc: quick.get(ab.eid) ?? 1, up: Math.max(0, ab.zAbut - ground0(ab.node.x, ab.node.y)), dx: ab.outX, dy: ab.outY, hw: bridgeSegs[ab.node.bridgeEdges[0]].fullHw }));
      while (Q.length) {
        Q.sort((p, q) => q.left - p.left); const q = Q.shift(), k = at(q.x, q.y); if ((far.get(k) ?? 0) >= q.left) continue; far.set(k, q.left);
        for (const { di, ds, fromA, dtx, dty } of dryNeighborsAt(q.x, q.y)) {
          const hold = q.dx * dtx + q.dy * dty < MIN_ALIGN_DOT ? Math.min(q.hw + 0.9, ds.len) : 0; if (under.has(ds) || overRail(ds).length || (best.get(di)?.left ?? 0) >= q.left) continue; best.set(di, { ds, fromA, left: q.left, hold, dx: q.dx, dy: q.dy, A: q.A, up: q.up, sc: q.sc });
          const left = q.left - q.sc * (ds.len - hold); if (left > 0) Q.push({ x: fromA ? ds.bx : ds.ax, y: fromA ? ds.by : ds.ay, left, A: q.A, sc: q.sc, up: q.up, dx: dtx, dy: dty, hw: hold ? ds.fullHw : Math.max(q.hw, ds.fullHw) });
        }
      }
      for (const [di, b] of best) rampBest.set(di, { ds: b.ds, fromA: b.fromA, d0: 0, zDeck: 0, rail: { left: b.left, hold: b.hold, dx: b.dx, dy: b.dy, A: b.A, up: b.up, sc: b.sc, rise: riseLen, peak: peakArch, other: far.get(at(b.fromA ? b.ds.bx : b.ds.ax, b.fromA ? b.ds.by : b.ds.ay)) ?? -Infinity } });
    }
    for (const ab of abutInfo) {
      if (before || ab.clearance <= 0.05 || !ab.hasDryRamp) continue;
      for (const st of ab.alignedStarts) bfs.push([st, 0, ab.zDeck]);
    }

    const bestEndD = new Map();
    while (bfs.length) {
      const [{ di, ds, fromA, dtx, dty }, d0, zDeck] = bfs.shift();
      if (d0 >= rampLen) continue;
      const prevR = rampBest.get(di);
      if (!prevR || d0 < prevR.d0) rampBest.set(di, { ds, fromA, d0, zDeck });
      const d1 = d0 + ds.len;
      if (d1 >= rampLen) continue;
      const farX = fromA ? ds.bx : ds.ax, farY = fromA ? ds.by : ds.ay;
      const ek = `${Math.round(farX * 2)},${Math.round(farY * 2)}`;
      if (d1 >= (bestEndD.get(ek) ?? Infinity)) continue;
      bestEndD.set(ek, d1);
      for (const nxt of dryNeighborsAt(farX, farY, dtx, dty, MIN_ALIGN_DOT)) {
        if (nxt.di !== di) bfs.push([nxt, d1, zDeck]);
      }
    }

    for (const { ds, fromA, d0, zDeck, rail } of rampBest.values()) {
      const maxT = rail ? 1 : Math.min(1, (rampLen - d0) / (ds.len || 1));
      if (maxT <= 0.001) continue;
      markRow(ds.rowKey, brId, false);
      const rax = fromA ? ds.ax : ds.bx, ray = fromA ? ds.ay : ds.by;
      const rbx = fromA ? ds.bx : ds.ax, rby = fromA ? ds.by : ds.ay;
      const endX = rax + (rbx - rax) * maxT, endY = ray + (rby - ray) * maxT;
      const rObj = {
        kind: "ramp",
        seg: { ax: rax, ay: ray, bx: rbx, by: rby, len: ds.len, fullHw: ds.fullHw, row: ds.rowKey },
        d0,
        rampLen,
        zDeck, rail,
        reach: ds.fullHw + 0.9,
      };
      liftedSegs.push({
        kind: "ramp",
        brId,
        ax: rax, ay: ray, bx: rbx, by: rby, len: ds.len,
        d0,
        rampLen,
        zDeck, rail, row: ds.rowKey,
        reach: ds.fullHw + 0.9,
      });
      rampEntries.push(rObj);
      boxes.push([
        Math.min(rax, endX) - ds.fullHw - 1,
        Math.min(ray, endY) - ds.fullHw - 1,
        Math.max(rax, endX) + ds.fullHw + 1,
        Math.max(ray, endY) + ds.fullHw + 1,
      ]);
    }

    bridges.push({
      id: brId,
      spanLen,
      arch: peakArch,
      rampLen,
      segments: outSegs,
      ramps: rampEntries,
      overRail: rails.map(([, x, y]) => [x, y]),
    });
  }

  let idN = bridges.length;
  if (kept) for (const [c, lines] of kept.groups) { // (the bridges whose heights are worked out over their whole line: tools/rail_decks.mjs)
    const segments = [], ramps = []; let arch = 0, spanLen = 0;
    for (const { deck: named, osm, segs, true: told } of lines) { const brId = idN++, deck = told || named && segs.some((g) => g[2] > 0.05 || g[5] > 0.05); // (named a bridge, but stored on the ground: too short to climb over the trains, a crossing)
      // (each line its own: a street's height is its own way's, also where another street of the same bridge lies beside it)
      // and each piece as wide as the widest street drawn on it: one line can hold streets of several widths, and the first one found put the parapets of a whole expressway in its lanes
      const on = roads.filter((q) => segs.some((g) => onPiece(q, edgesMap?.get(q.src ?? q)?.osm ?? 0, g, osm))), row = on[0], full = (q) => (widthOf(q) + BRIDGE_SIDEWALK(q[0])) * 0.5; let wide = on.reduce((a, q) => (a && full(a) >= full(q) ? a : q), null) ?? Object.assign([4], { w: 6 });
      for (const q of on) markRow(q.src ?? q, brId, deck);
      for (const g of segs) {
        wide = on.reduce((a, q) => ((!a || full(q) > full(a)) && onPiece(q, edgesMap?.get(q.src ?? q)?.osm ?? 0, g, osm) ? q : a), null) ?? wide; // (none just here: as the piece before)
        const [ax, ay, ha, bx, by, hb] = g, len = Math.hypot(bx - ax, by - ay), cls = wide[0], w = widthOf(wide), fullHw = full(wide), seg = { ax, ay, bx, by, len, cls, w, fullHw }; if (len < 0.05) continue;
        liftedSegs.push({ brId, ax, ay, bx, by, len, reach: fullHw + 0.9, ...(told ? { kind: "bridge", trueEnds: true, row: row?.src ?? row, zBaseA: ha, zBaseB: hb, cBaseA: 0, cBaseB: 0, peakArch: 0, riseLen: 1, dEndA: 0, dEndB: 0 } : { kind: "stored", ha, hb }) }); boxes.push([Math.min(ax, bx) - fullHw - 1, Math.min(ay, by) - fullHw - 1, Math.max(ax, bx) + fullHw + 1, Math.max(ay, by) + fullHw + 1]);
        if (deck) { const ga = ground0(ax, ay), gb = ground0(bx, by); segments.push({ ...seg, za: told ? ha : ga + ha, zb: told ? hb : gb + hb }); arch = Math.max(arch, told ? ha - ga : ha, told ? hb - gb : hb); spanLen += len; } else ramps.push({ kind: "ramp", seg, ha, hb });
      }
    }
    bridges.push({ id: bridges.length, stored: c, spanLen, arch, rampLen: 0, segments, ramps, overRail: [] });
  }

  // 6. Populate 40 m spatial hash grid + compact per-row ID mapping
  const grid = new Map();
  const idBoxes = Array.from({ length: idN }, () => []);
  for (let i = 0; i < liftedSegs.length; i++) {
    const item = liftedSegs[i];
    const reach = item.reach;
    const x0 = item.x0 ?? Math.min(item.ax, item.bx) - reach;
    const y0 = item.y0 ?? Math.min(item.ay, item.by) - reach;
    const x1 = item.x1 ?? Math.max(item.ax, item.bx) + reach;
    const y1 = item.y1 ?? Math.max(item.ay, item.by) + reach;
    idBoxes[item.brId].push([x0, y0, x1, y1]);
    for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++) {
      for (let gy = Math.floor(y0 / CELL); gy <= Math.floor(y1 / CELL); gy++) {
        const k = cellKey(gx, gy);
        (grid.get(k) || grid.set(k, []).get(k)).push(i);
      }
    }
  }
  const compactRowIds = new Map();
  for (const [rowKey, idSet] of rowBridgeIds) {
    compactRowIds.set(rowKey, [...idSet].sort((a, b) => a - b));
  }

  return {
    ...createBridgeEvaluators(liftedSegs, grid, ground0, boxes, compactRowIds, bridgeRowKeys, idBoxes),
    bridges,
    hasBridges: bridges.length > 0,
  };
}

/** How high a street that climbs to a bridge lies at (x, y), m metres along its piece `item` of length L (from the end nearer the bridge), over the ground there (g0). */
export function rampAt(item, x, y, m, L, g0 = 0) {
  const d = item.d0 + m, q = item.rail; if (!q) return d < item.rampLen ? hermite(1 - d / item.rampLen) * Math.max(0, item.zDeck - g0) : 0;
  const s = q.hold && d < q.hold ? ((x - item.ax) * q.dx + (y - item.ay) * q.dy) * Math.min(1, 3 * (1 - d / q.hold)) : 0; // (still on the street it turns off from: as that one slopes)
  const k = q.sc ?? 1, left = Math.max(q.left - k * Math.max(0, d - q.hold), q.other - k * (L - m)) - s * k; // (m to where the climb begins, from whichever end is nearer the bridge)
  return left > 0 ? q.peak * climb(left / q.rise) + q.up * Math.min(1, left / q.A) : 0;
}
/** Module-level evaluator factories closing only over compact numeric segment descriptors (frees builder graph/arrays). */
function createBridgeEvaluators(liftedSegs, grid, ground0, boxes, compactRowIds, bridgeRowKeys, idBoxes) {
  function evalAt(x, y, idSet, straight = true, street = null) { // (straight false: without the decks deckAt knows; street: a street that climbs to a bridge takes its own climb alone, not the deck that comes back over it nor the climb of another beside it: Cà Mau's stood 5 m up beside the street it joins there)
    const list = grid.get(cellKey(Math.floor(x / CELL), Math.floor(y / CELL)));
    if (!list) return 0;
    let best = 0, past = 0; // (past: of the pieces that end within 1 m of here, for the outside of a bend; else the next piece up would lift the last metre of this one, a step of 6 cm on a climb)
    const g0 = ground0(x, y); let line = -1, off = 0, own = 0; // (of a stored line the piece nearest to here, not the highest: a street that bends back lies beside itself)
    for (let k = 0; k < list.length; k++) {
      const item = liftedSegs[list[k]];
      if ((idSet && !idSet.includes(item.brId)) || (!straight && item.trueEnds) || (street && (item.kind === "bridge" || (item.kind === "ramp" && item.row !== street)))) continue;
      const dx = item.bx - item.ax, dy = item.by - item.ay, L = item.len || Math.hypot(dx, dy) || 1;
      const sProj = ((x - item.ax) * dx + (y - item.ay) * dy) / L;
      if (sProj < -1.0 || sProj > L + 1.0) continue;
      const perp = Math.abs((x - item.ax) * (-dy) + (y - item.ay) * dx) / L;
      if (perp > item.reach) continue;
      const t = clamp(sProj / L, 0, 1), on = sProj >= 0 && sProj <= L; let h = 0;
      if (item.kind === "stored") {
        const d = Math.hypot(item.ax + dx * t - x, item.ay + dy * t - y); if (line !== item.brId) { best = Math.max(best, own); line = item.brId; off = Infinity; } if (d < off) { off = d; own = item.ha + (item.hb - item.ha) * t; } continue;
      } else if (item.kind === "bridge") {
        const d = Math.min(item.dEndA + t * L, item.dEndB + (1 - t) * L);
        const archS = (item.ease || hermite)(clamp(d / item.riseLen, 0, 1));
        const zBase = item.zBaseA + (item.zBaseB - item.zBaseA) * t;
        const cBase = item.cBaseA + (item.cBaseB - item.cBaseA) * t;
        const clearance = cBase + (item.peakArch - cBase) * archS;
        const targetZ = item.trueEnds ? zBase + clearance : item.ease === climb ? Math.max(g0, zBase + clearance) : Math.max(g0, zBase) + clearance;
        h = item.trueEnds && targetZ < g0 - 0.05 ? 0.06 : Math.max(0, targetZ - g0); // (0.06: liftFor)
      } else {
        h = rampAt(item, x, y, t * L, L, g0);
      }
      if (on) best = Math.max(best, h); else past = Math.max(past, h);
    }
    return Math.max(best, own) || past;
  }

  /** How high the row's deck lies at (x, y) where both its ends are at their true height: straight from the one to the other and its arch, whatever hill stands over it there (that is cut away: world.js); null: no such deck. Row null: any row's. */
  const near = []; function deckAt(row, x, y) {
    const ids = row && (compactRowIds.get(row.src ?? row) || compactRowIds.get(row)), street = ids && !isBridgeRow(row) ? row.src ?? row : null, list = (ids || !row) && grid.get(cellKey(Math.floor(x / CELL), Math.floor(y / CELL))); if (!list) return null;
    const key = row && (row.src ?? row); let on = -Infinity, past = -Infinity, n = 0, mine = -Infinity, best = Infinity; // (as evalAt: of two pieces that both reach here the higher, for that is the one drawn on top. By the nearest, two carriageways running into one lay one under the other, and so did their cars; Hải Phòng. A row's own piece rises to the other's over the last 2.5 m of that one's width, so none jumps where it begins; one in TP.HCM stood 0.35 m up across both carriageways)
    for (const k of list) {
      const q = liftedSegs[k]; if (!q.trueEnds || street || (ids && !ids.includes(q.brId))) continue;
      let side = 0; const dx = q.bx - q.ax, dy = q.by - q.ay, L = q.len || 1, m = ((x - q.ax) * dx + (y - q.ay) * dy) / L; if (m < -1 || m > L + 1 || (side = Math.abs((x - q.ax) * dy - (y - q.ay) * dx) / L) > q.reach) continue;
      const t = clamp(m / L, 0, 1), c = q.cBaseA + (q.cBaseB - q.cBaseA) * t, z = q.zBaseA + (q.zBaseB - q.zBaseA) * t + c + (q.peakArch - c) * (q.ease || hermite)(clamp(Math.min(q.dEndA + t * L, q.dEndB + (1 - t) * L) / q.riseLen, 0, 1));
      if (m >= 0 && m <= L) { if (key && q.row === key && side < best) { best = side; mine = z; } on = Math.max(on, z); near[n++] = z; near[n++] = clamp((q.reach - side) / 2.5, 0, 1); } else past = Math.max(past, z);
    }
    let z = past; if (on > -Infinity) { z = on; if (mine > -Infinity) { z = mine; for (let i = 0; i < n; i += 2) z = Math.max(z, mine + (near[i] - mine) * near[i + 1]); } } if (z === -Infinity) return null;
    const l = evalAt(x, y, ids || null, false, street); return l > 0.05 ? Math.max(z, ground0(x, y) + l) : z; // (another bridge's piece of the same street)
  }

  function lift(x, y) { return evalAt(x, y, null); }
  lift.boxes = boxes;

  const fnByKey = new Map();
  function liftFor(row) {
    if (!row) return null;
    const ids = compactRowIds.get(row.src ?? row) || compactRowIds.get(row);
    if (!ids) return null;
    const street = isBridgeRow(row) ? null : row.src ?? row, cacheKey = street ?? ids.join(",");
    let fn = fnByKey.get(cacheKey);
    if (!fn) {
      fn = (x, y) => { const z = deckAt(row, x, y); if (z == null) return evalAt(x, y, ids, true, street); const l = z - ground0(x, y); return l < -0.05 ? 0.06 : Math.max(0, l); }; // (under the hill it is a deck all the same: over 0.05 everybody takes it for one, and its height is deckAt's)
      const b = [];
      for (const id of ids) for (const box of idBoxes[id] || []) b.push(box);
      fn.boxes = b;
      fnByKey.set(cacheKey, fn);
    }
    return fn;
  }

  const isBridgeRow = (row) => !!row && (bridgeRowKeys.has(row.src ?? row) || bridgeRowKeys.has(row));
  const hasRowLift = (row) => !!row && (compactRowIds.has(row.src ?? row) || compactRowIds.has(row));
  return { lift, liftFor, isBridgeRow, hasRowLift, deckAt };
}

const touching = (dx, dy) => dx * dx + dy * dy < 0.36; // (0.6 m; Math.hypot allocates on each call)
function connectedHeadToTail(a, b) {
  const dot = a.tx * b.tx + a.ty * b.ty;
  if (dot > 0.5) return touching(a.bx - b.ax, a.by - b.ay) || touching(a.ax - b.bx, a.ay - b.by);
  return dot < -0.5 && (touching(a.ax - b.ax, a.ay - b.ay) || touching(a.bx - b.bx, a.by - b.by));
}

/** The pieces of decks that lie lower than the hill: cut free as a street is (core/space.js cutOf's segs); the hill lay up to 2 m over them. off(row, x, y): m over the hill, 0 off a deck.
 *  Every 8 m: asked at a straight road's corners alone, one of them out of the square, an expressway lay a kilometre under the land. */
export function sunkDecks(rows, off, hill, half) {
  const out = [];
  for (const r of rows) for (let i = 1; r[0] <= 6 && i + 3 < r.length; i += 2) {
    const dx = r[i + 2] - r[i], dy = r[i + 3] - r[i + 1], n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 8)), at = (k) => { const x = r[i] + (dx * k) / n, y = r[i + 1] + (dy * k) / n, d = off(r, x, y); return { x, y, c: hill(x, y) + d, up: 0, d }; };
    for (let k = 0, a = at(0); k < n; k++) { const b = at(k + 1); if (a.d && b.d && Math.min(a.d, b.d) < -0.3) out.push(Object.assign([0, a.x, a.y, b.x, b.y], { a, b, hw: half(r), wk: 0 })); a = b; }
  }
  return out;
}

/**
 * Emit structural mesh buffers `{ position, color, index }` (compatible with `materials.js geo(b, false)`)
 * for detected OSM bridges: 0.65 m concrete deck slab (`#aaa8a2`, recessed beneath road/walk ribbons),
 * 1.07 m parapets/guardrails (`#bdbbb5` / `#8b8984`) on elevated spans >= 0.60 m masked at Y-forks, twin spans,
 * and cross-roads, and piers every ~28 m on spans > 24 m with clearance >= 1.8 m (clear of underpass lanes). The streets
 * that climb to a bridge stand on earth between walls, open over a railway of `tracks` (rows [0, x, y, …]).
 */
export function bridgeStructures(bridges = [], ground0 = () => 0, roads = null, tracks = null, top0 = ground0, wetAt = null, own = null, topOf = null, spans = null) { // (spans: [ax, ay, bx, by], the two towers of a great bridge's main span: no pier between them, one at each)
  // (top0: the ground a climbing street's height is told over, where a road beside it is dug into ground0; topOf(row): (x, y) → that street's own height as drawn)
  const pos = [];
  const col = [];
  const idx = [];
  const rails = []; // [ax, ay, za, bx, by, zb]: a parapet's middle line, at the height of its foot (railWall)

  const allSegs = [];
  const bridgeGrid = new Map();
  const addGrid = (grid, cell, x0, y0, x1, y1, val) => {
    for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) {
      for (let gy = Math.floor(y0 / cell); gy <= Math.floor(y1 / cell); gy++) {
        const k = cellKey(gx, gy);
        (grid.get(k) || grid.set(k, []).get(k)).push(val);
      }
    }
  };
  const visitGrid = (grid, cell, x, y, fn) => {
    const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
    for (let ix = gx - 1; ix <= gx + 1; ix++) {
      for (let iy = gy - 1; iy <= gy + 1; iy++) {
        const list = grid.get(cellKey(ix, iy));
        if (list) for (let i = 0; i < list.length; i++) if (fn(list[i])) return true;
      }
    }
    return false;
  };

  for (let brIdx = 0; brIdx < (bridges || []).length; brIdx++) {
    const segs = bridges[brIdx]?.segments || [];
    for (let segIdx = 0; segIdx < segs.length; segIdx++) {
      const seg = segs[segIdx];
      const ax = seg.ax, ay = seg.ay, bx = seg.bx, by = seg.by;
      const len = seg.len ?? Math.hypot(bx - ax, by - ay);
      if (len < 0.1) continue;
      const fullHw = seg.fullHw ?? ((seg.w ?? ROAD_W[seg.cls ?? 3] ?? 6) + BRIDGE_SIDEWALK(seg.cls ?? 3)) * 0.5;
      const za = seg.za ?? ground0(ax, ay);
      const zb = seg.zb ?? ground0(bx, by);
      const flatSeg = {
        selfId: allSegs.length,
        brIdx, segIdx, ax, ay, bx, by, len,
        tx: (bx - ax) / len, ty: (by - ay) / len,
        fullHw, za, zb, foot: isFoot(seg.cls),
      };
      allSegs.push(flatSeg);
      const pad = fullHw + 1.5;
      addGrid(bridgeGrid, CELL, Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad, flatSeg);
    }
  }

  const inBridgeFootprint = (x, y, rtx, rty) => visitGrid(bridgeGrid, CELL, x, y, (b) => {
    if (Math.abs(rtx * b.tx + rty * b.ty) <= 0.85) return false;
    const sProj = (x - b.ax) * b.tx + (y - b.ay) * b.ty;
    if (sProj < -0.6 || sProj > b.len + 0.6) return false;
    const perp = Math.abs((x - b.ax) * (-b.ty) + (y - b.ay) * b.tx);
    return perp < Math.min(1, b.fullHw + 0.6); // (on its middle line: the deck's own road. Beside that it is a street that runs along under the deck: a pier stood in one)
  });

  // Build 30 m spatial grid over non-bridge road segments when `roads` is supplied
  const ROAD_CELL = 30;
  let roadGrid = null;
  if (roads?.length && allSegs.length) {
    roadGrid = new Map();
    for (const row of roads) {
      if (!row || row.length < 5 || row[0] > 6) continue;
      const hw = (row.w ?? ROAD_W[row[0]] ?? 4) * 0.5;
      for (let i = 1; i + 3 < row.length; i += 2) {
        const ax = row[i], ay = row[i + 1], bx = row[i + 2], by = row[i + 3];
        const rLen = Math.hypot(bx - ax, by - ay);
        if (rLen < 0.1) continue;
        const rmx = (ax + bx) * 0.5, rmy = (ay + by) * 0.5;
        const z = topOf?.(row)(rmx, rmy), mid = inBridgeFootprint(rmx, rmy, (bx - ax) / rLen, (by - ay) / rLen); if (z == null && mid) continue;
        const rSeg = { z, mid, rax: ax, ray: ay, rbx: bx, rby: by, rLen, rHw: hw, row };
        const pad = hw + 1.0;
        addGrid(roadGrid, ROAD_CELL, Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad, rSeg);
      }
    }
  }

  const onTrack = (x, y, near = 3.5) => (tracks || []).some((r) => { if (r[0] !== 0) return false; for (let i = 1; i + 3 < r.length; i += 2) { const dx = r[i + 2] - r[i], dy = r[i + 3] - r[i + 1], t = clamp(((x - r[i]) * dx + (y - r[i + 1]) * dy) / (dx * dx + dy * dy || 1), 0, 1); if (Math.hypot(x - r[i] - dx * t, y - r[i + 1] - dy * t) < near) return true; } return false; });
  // (own: a pier is the square's it stands in: its neighbour, which draws the same bridge on past its side, does not know the streets there and put one in a road)
  const noPier = (x, y, deckZ) => (own && !own(x, y)) || hitsUnderpassRoad(x, y, deckZ) || onTrack(x, y, 2.6); // (nor on a railway: half a pier and half a train's way)
  const hitsUnderpassRoad = (px, py, deckZ, extraPad = 0.8) => {
    if (!roadGrid) return false;
    return visitGrid(roadGrid, ROAD_CELL, px, py, (r) => {
      if (r.z > deckZ - 1.5) return false; // (the deck's own road, or one above. Any lower one is in the way, one straight under it and one on a deck of its own too: 298 piers stood in such ones)
      const { rax, ray, rbx, rby, rLen, rHw } = r;
      const dx = rbx - rax, dy = rby - ray;
      const sProj = ((px - rax) * dx + (py - ray) * dy) / rLen;
      if (sProj < -0.5 || sProj > rLen + 0.5) return false;
      const perp = Math.abs((px - rax) * (-dy) + (py - ray) * dx) / rLen;
      return perp < rHw + extraPad;
    });
  };

  const isParapetMasked = (px, py, pz, selfSeg, sd) => {
    const hitBridge = visitGrid(bridgeGrid, CELL, px, py, (other) => {
      if (other.selfId === selfSeg.selfId) return false;
      const next = other.brIdx === selfSeg.brIdx && connectedHeadToTail(selfSeg, other); // (the next piece of its own: only where a sharp bend brings the parapet over that one's lane)
      const sProj = (px - other.ax) * other.tx + (py - other.ay) * other.ty;
      if (sProj < -0.6 || sProj > other.len + 0.6) return false;
      const lat = (px - other.ax) * (-other.ty) + (py - other.ay) * other.tx, perp = Math.abs(lat);
      if (perp >= other.fullHw + (next ? -0.6 : 0.65)) return false;
      if (other.selfId > selfSeg.selfId && perp > other.fullHw - 0.3 && lat * sd * (other.tx * selfSeg.tx + other.ty * selfSeg.ty) > 0) return false; // (two decks that part share this rim: one of them keeps its parapet, where each left it to the other)
      const tOther = clamp(sProj / other.len, 0, 1);
      const zOther = other.za + (other.zb - other.za) * tOther;
      return Math.abs(zOther + 0.14 - pz) < 1; // (decks that meet, or run side by side at about one height. By a deck a man's height above or below the edge is open: a parapet)
    });
    if (hitBridge) return true;
    if (!roadGrid) return false;
    return visitGrid(roadGrid, ROAD_CELL, px, py, (r) => {
      if (r.mid) return false; // (a deck's own road)
      const { rax, ray, rbx, rby, rLen, rHw } = r;
      const dx = rbx - rax, dy = rby - ray;
      const sProj = ((px - rax) * dx + (py - ray) * dy) / rLen;
      if (sProj < -0.5 || sProj > rLen + 0.5) return false;
      const perp = Math.abs((px - rax) * (-dy) + (py - ray) * dx) / rLen;
      if (perp >= rHw + 0.45) return false;
      const d = (topOf ? topOf(r.row) : ground0)(px, py) - pz; return d > -1.15 && d < 1.6; // (by the street's own height, not the bare ground's: one that climbs beside the deck, or leaves it, had the parapet across its lane. One a metre lower lies beside a drop)
    });
  };

  const pushQuad = (a, b, c, d, color) => {
    const base = pos.length / 3;
    pos.push(
      a[0], a[1], -a[2],
      b[0], b[1], -b[2],
      c[0], c[1], -c[2],
      d[0], d[1], -d[2],
    );
    for (let i = 0; i < 4; i++) col.push(color[0], color[1], color[2]);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  const pushBoxPrism = (ax, ay, bx, by, o0, o1, y0a, y1a, y0b, y1b, topCol, sideCol, botCol = null) => {
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
    if (L < 0.05) return;
    const nx = -dy / L, ny = dx / L;
    const P = (x, y, o, h) => [x + nx * o, h, y + ny * o];
    const aL0 = P(ax, ay, o1, y0a), aL1 = P(ax, ay, o1, y1a);
    const aR0 = P(ax, ay, o0, y0a), aR1 = P(ax, ay, o0, y1a);
    const bL0 = P(bx, by, o1, y0b), bL1 = P(bx, by, o1, y1b);
    const bR0 = P(bx, by, o0, y0b), bR1 = P(bx, by, o0, y1b);
    pushQuad(aR1, bR1, bL1, aL1, topCol);
    if (botCol) pushQuad(aL0, bL0, bR0, aR0, botCol);
    pushQuad(aL0, aL1, bL1, bL0, sideCol);
    pushQuad(bR0, bR1, aR1, aR0, sideCol);
    pushQuad(aR0, aR1, aL1, aL0, sideCol);
    pushQuad(bL0, bL1, bR1, bR0, sideCol);
  };

  const pushPierColumn = (cx, cy, tx, ty, wAlong, wAcross, yBot, yTop) => {
    const nx = -ty, ny = tx;
    const ha = wAlong * 0.5, hc = wAcross * 0.5;
    const ring = [
      [cx - tx * ha - nx * hc, cy - ty * ha - ny * hc],
      [cx + tx * ha - nx * hc, cy + ty * ha - ny * hc],
      [cx + tx * ha + nx * hc, cy + ty * ha + ny * hc],
      [cx - tx * ha + nx * hc, cy - ty * ha + ny * hc],
    ];
    for (let i = 0; i < 4; i++) {
      const p = ring[i], q = ring[(i + 1) % 4];
      const base = pos.length / 3;
      pos.push(p[0], yBot, -p[1], q[0], yBot, -q[1], q[0], yTop, -q[1], p[0], yTop, -p[1]);
      col.push(...COL_PIER_BASE, ...COL_PIER_BASE, ...COL_PIER, ...COL_PIER);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  };

  /** A pier's foot in a river: a cap on its piles from under the water (level: z) to 0.9 m over it, dark as far as the water wets it, white water round it. A bare column ended on the water as if cut off. */
  const pushFooting = (cx, cy, tx, ty, wAlong, wAcross, z) => {
    const nx = -ty, ny = tx, a = wAlong / 2 + 0.7, c = wAcross / 2 + 0.7, ring = (k, h) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [cx + tx * (a + k) * i + nx * (c + k) * j, cy + ty * (a + k) * i + ny * (c + k) * j, h]).map(([x, y, h]) => [x, h, y]);
    const band = (p, q, col) => { for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; pushQuad(p[i], p[j], q[j], q[i], col); } }, low = ring(0, z - 2), mark = ring(0, z + 0.4), top = ring(0, z + 0.9);
    band(low, mark, COL_WET); band(mark, top, COL_PIER); pushQuad(...top, COL_PIER); band(ring(0.35, z + 0.14), ring(-0.05, z + 0.2), COL_FOAM);
  };

  let segCursor = 0;
  for (let brIdx = 0; brIdx < (bridges || []).length; brIdx++) {
    const br = bridges[brIdx];
    const segs = br.segments || [];
    if (!segs.length) continue;
    let cumSpan = 0;
    const totalLen = segs.reduce((acc, s) => acc + (s.len ?? Math.hypot(s.bx - s.ax, s.by - s.ay)), 0);
    const spanLen = br.spanLen ?? totalLen;
    const pierTargets = [];
    const foot = segs.every((s) => isFoot(s.cls)); if (foot ? totalLen > FOOT_PIER : spanLen > MIN_PIER_SPAN && totalLen > MIN_PIER_SPAN) {
      const nPiers = Math.max(1, Math.round(totalLen / (foot ? FOOT_PIER : PIER_STEP)) - 1);
      for (let k = 1; k <= nPiers; k++) pierTargets.push((k * totalLen) / (nPiers + 1));
    }
    for (const [ax, ay, bx, by] of spans || []) { // (ships pass there: with a pier every 28 m no river was open)
      const L = Math.hypot(bx - ax, by - ay), on = (x, y) => [((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L, Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / L], gone = [], towers = []; let m = 0;
      for (const s of segs) { const len = s.len ?? Math.hypot(s.bx - s.ax, s.by - s.ay), [a, p] = on(s.ax, s.ay), [b, q] = on(s.bx, s.by), at = (g) => m + (len * (g - a)) / (b - a);
        if (len >= 0.1 && Math.max(p, q) < SPAN_SIDE) { const [lo, hi] = Math.abs(b - a) < 0.01 ? (a > 0 && a < L ? [m, m + len] : [0, 0]) : [at(a < b ? -PIER_STEP : L + PIER_STEP), at(a < b ? L + PIER_STEP : -PIER_STEP)] /* (nor beside a tower: a second row of columns stood 15 m behind Cần Thơ's) */; if (Math.min(hi, m + len) > Math.max(lo, m)) gone.push([Math.max(lo, m), Math.min(hi, m + len)]); for (const g of [0, L]) if ((a - g) * (b - g) <= 0 && a !== b) towers.push(at(g)); }
        m += len; }
      const left = pierTargets.filter((s) => !gone.some(([lo, hi]) => s >= lo && s <= hi)); pierTargets.splice(0, Infinity, ...left, ...towers.filter((s, i) => towers.findIndex((t) => Math.abs(t - s) < 1) === i)); pierTargets.sort((a, b) => a - b);
    }
    let nextPierIdx = 0;

    for (let segIdx = 0; segIdx < segs.length; segIdx++) {
      const seg = segs[segIdx];
      const ax = seg.ax, ay = seg.ay, bx = seg.bx, by = seg.by;
      const len = seg.len ?? Math.hypot(bx - ax, by - ay);
      if (len < 0.1) continue;
      const selfSeg = allSegs[segCursor++];
      if (own && !Array.from({ length: Math.ceil(len / 10) + 1 }, (_, i, n = Math.ceil(len / 10) || 1) => [0, selfSeg.fullHw, -selfSeg.fullHw].some((q) => own(ax + ((bx - ax) * i) / n - ((by - ay) * q) / len, ay + ((by - ay) * i) / n + ((bx - ax) * q) / len))).some(Boolean) /* (its rim reaches in where its middle does not: 338 m of deck edge lay bare along one square's side) */) { cumSpan += len; while (pierTargets[nextPierIdx] <= cumSpan + 1e-6) nextPierIdx++; continue; } // (the neighbour's piece: this square knows the bridge's height to 200 m past its side only and holds it there: at Cần Thơ and Mỹ Thuận a second bare deck hung up to 38 m beside the road)
      const fullHw = selfSeg.fullHw;
      const slab = selfSeg.foot ? FOOT_SLAB : SLAB_THICK, slabHw = fullHw + (selfSeg.foot ? 0.12 : 0.36);
      const za = selfSeg.za, zb = selfSeg.zb;
      const tx = selfSeg.tx, ty = selfSeg.ty;
      const nx = -ty, ny = tx;
      const elevA = za - ground0(ax, ay), elevB = zb - ground0(bx, by);

      // Clamp sibling parallel decks & Y-forks so deck slabs never bleed across
      const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5, zMid = (za + zb) * 0.5;
      let oNeg = -slabHw, oPos = slabHw;
      visitGrid(bridgeGrid, CELL, mx, my, (other) => {
        if (other.selfId === selfSeg.selfId) return false;
        if (other.brIdx === brIdx && connectedHeadToTail(selfSeg, other)) return false;
        const sProj = (mx - other.ax) * other.tx + (my - other.ay) * other.ty;
        if (sProj < -0.6 || sProj > other.len + 0.6) return false;
        const tOther = clamp(sProj / other.len, 0, 1);
        const ox = other.ax + (other.bx - other.ax) * tOther;
        const oy = other.ay + (other.by - other.ay) * tOther;
        const zOther = other.za + (other.zb - other.za) * tOther;
        if (Math.abs(zOther - zMid) >= 2.2) return false;
        const projLat = (ox - mx) * nx + (oy - my) * ny;
        if (projLat > 0 && projLat < slabHw + other.fullHw) {
          oPos = Math.min(oPos, Math.max(fullHw * 0.45, projLat * 0.5 + 0.15));
        } else if (projLat < 0 && -projLat < slabHw + other.fullHw) {
          oNeg = Math.max(oNeg, -Math.min(slabHw, Math.max(fullHw * 0.45, -projLat * 0.5 + 0.15)));
        }
        return false;
      });

      // 1. 0.65 m concrete deck slab recessed 2 cm beneath za/zb so ribbons (>= +14 cm) sit cleanly above
      if (Math.max(elevA, elevB) >= 0.35) {
        const slabTopA = za - 0.02, slabBotA = slabTopA - slab;
        const slabTopB = zb - 0.02, slabBotB = slabTopB - slab;
        pushBoxPrism(ax, ay, bx, by, oNeg, oPos, slabBotA, slabTopA, slabBotB, slabTopB, COL_SLAB, COL_SLAB, COL_SLAB_UNDERSIDE);
      }

      // 2. 1.07 m parapets/guardrails strictly on elevated spans (deck >= 0.60 m over ground0)
      { // (each place asks for itself, at the edge: by the ground under the middle a deck beside a high street had none on its open side)
        const pInner = fullHw + 0.04, pOuter = fullHw + 0.34;
        const deckTopA = za + 0.14, deckTopB = zb + 0.14;
        const midParaH = PARAPET_H * 0.72;
        const nSteps = Math.max(1, Math.ceil(len)); // (every metre: with 2.5 m up to that much was left open where a deck joins another)
        for (const sd of [-1, 1]) {
          const o0 = sd > 0 ? pInner : -pOuter;
          const o1 = sd > 0 ? pOuter : -pInner;
          const latOff = sd * (fullHw + 0.19);
          const ptOk = (t) => {
            const px = ax + (bx - ax) * t + nx * latOff;
            const py = ay + (by - ay) * t + ny * latOff;
            const zDeck = za + (zb - za) * t;
            if (zDeck - ground0(px, py) < 0.60) return false;
            const pz = deckTopA + (deckTopB - deckTopA) * t;
            return !isParapetMasked(px, py, pz, selfSeg, sd);
          };
          let runStart = -1, okEnd = ptOk(0); // (each step's end is the next one's start)
          for (let k = 0; k <= nSteps; k++) {
            let ok = false;
            if (k < nSteps) {
              const t0 = k / nSteps, t1 = (k + 1) / nSteps, from = okEnd;
              okEnd = ptOk(t1);
              ok = from && okEnd && ptOk((t0 + t1) * 0.5);
            }
            if (ok && runStart < 0) runStart = k;
            if (!ok && runStart >= 0) {
              const ts = runStart / nSteps, te = k / nSteps;
              if (!((ts > 0 || te < 1) && (te - ts) * len < 1)) {
                const rax = ax + (bx - ax) * ts, ray = ay + (by - ay) * ts;
                const rbx = ax + (bx - ax) * te, rby = ay + (by - ay) * te;
                const rza = deckTopA + (deckTopB - deckTopA) * ts;
                const rzb = deckTopA + (deckTopB - deckTopA) * te;
                rails.push([rax + nx * latOff, ray + ny * latOff, rza, rbx + nx * latOff, rby + ny * latOff, rzb]);
                if (selfSeg.foot) { // (a hand rail, one under it, a post every 2 m)
                  const m = sd * (fullHw + 0.05), at = (u, h) => [rax + (rbx - rax) * u, ray + (rby - ray) * u, rza + (rzb - rza) * u + h], n = Math.max(1, Math.round(((te - ts) * len) / 2));
                  for (const [h, d] of [[PARAPET_H, 0.03], [0.55, 0.02]]) pushBoxPrism(rax, ray, rbx, rby, m - d, m + d, rza + h - 2 * d, rza + h, rzb + h - 2 * d, rzb + h, COL_RAIL, COL_RAIL);
                  for (let q = 0; q < n; q++) { const p = at(q / n, 0); pushBoxPrism(p[0], p[1], p[0] + tx * 0.06, p[1] + ty * 0.06, m - 0.03, m + 0.03, p[2] - 0.3, p[2] + PARAPET_H - 0.02, p[2] - 0.3, p[2] + PARAPET_H - 0.02, COL_RAIL, COL_RAIL); }
                  runStart = -1; continue;
                }
                pushBoxPrism(rax, ray, rbx, rby, o0, o1, rza - 0.06, rza + midParaH, rzb - 0.06, rzb + midParaH, COL_PARAPET, COL_PARAPET);
                pushBoxPrism(rax, ray, rbx, rby, o0 - 0.02, o1 + 0.02, rza + midParaH, rza + PARAPET_H, rzb + midParaH, rzb + PARAPET_H, COL_RAIL, COL_RAIL);
              }
              runStart = -1;
            }
          }
        }
      }

      // 3. Piers every ~28 m on spans > 24 m with >= 1.8 m clear vertical room, keeping off ground lanes
      const segEnd = cumSpan + len;
      while (nextPierIdx < pierTargets.length && pierTargets[nextPierIdx] <= segEnd + 1e-6) {
        const s = pierTargets[nextPierIdx++];
        const t = clamp((s - cumSpan) / len, 0, 1);
        const px = ax + (bx - ax) * t, py = ay + (by - ay) * t;
        const deckZ = za + (zb - za) * t;
        const g0 = ground0(px, py), z0 = wetAt?.(px, py) ?? null; // (the water's surface as drawn, null on dry ground)
        if (selfSeg.foot) { // (a pair of slim posts)
          const top = deckZ - FOOT_SLAB; if (deckZ - g0 > 0.7) for (const sd of [-1, 1]) { const lat = sd * (fullHw - 0.25); pushPierColumn(px + nx * lat, py + ny * lat, tx, ty, 0.26, 0.26, g0 - 1.5, top); }
          continue;
        }
        if (deckZ - g0 < 1.8) continue;
        const yBot = Math.min(g0, z0 ?? g0) - (z0 == null ? 2 : 3), /* (in water through the bed as drawn too: up to 2.2 m under it) */ wet = z0 != null && deckZ - z0 > 2.6;
        const yTop = deckZ - 0.02 - SLAB_THICK + 0.1;
        if (yTop > yBot + 0.2) {
          if (fullHw > 5.5) {
            // (where a road runs along under the deck a leg goes out beside it, as far as 1.5 m past the deck's edge, and the crossbeam with it)
            const leg = (sd) => { for (let l = fullHw * 0.52; l < fullHw + 1.5; l += 0.4) if (!noPier(px + nx * l * sd, py + ny * l * sd, deckZ)) return l; return 0; }, lL = leg(-1), lR = leg(1), hitL = !lL, hitR = !lR;
            const lx = px - nx * lL, ly = py - ny * lL, rx = px + nx * lR, ry = py + ny * lR;
            for (const [x, y, hit] of [[lx, ly, hitL], [rx, ry, hitR]]) if (!hit) { pushPierColumn(x, y, tx, ty, 1.35, 1.35, yBot, yTop); if (wet) pushFooting(x, y, tx, ty, 1.35, 1.35, z0); }
            if (!hitL || !hitR) {
              const capAx = px - tx * 0.8, capAy = py - ty * 0.8, capBx = px + tx * 0.8, capBy = py + ty * 0.8;
              const capNeg = Math.min(Math.max(oNeg * 0.9, -(fullHw * 0.82)), -(lL && lL + 0.7));
              const capPos = Math.max(Math.min(oPos * 0.9, fullHw * 0.82), lR && lR + 0.7);
              pushBoxPrism(capAx, capAy, capBx, capBy, capNeg, capPos, yTop - 0.65, yTop, yTop - 0.65, yTop, COL_SLAB, COL_PIER, COL_PIER_BASE);
            }
          } else if (!noPier(px, py, deckZ)) {
            const across = Math.min(fullHw * 1.15, 2.8); pushPierColumn(px, py, tx, ty, 1.3, across, yBot, yTop); if (wet) pushFooting(px, py, tx, ty, 1.3, across, z0);
          }
        }
      }
      cumSpan = segEnd;
    }
  }

  // The streets that climb: a body from the ground up to the street, every 3 m; over a track only a slab.
  // ponytail: no parapets on it; add them once the side streets' mouths are known here
  for (const br of bridges || []) for (const r of br.ramps || []) {
    const q = r.seg, L = q.len, W = q.fullHw + 0.3; if (!(L > 0.1)) continue;
    const item = r.ha == null && { ax: q.ax, ay: q.ay, d0: r.d0, rampLen: r.rampLen, zDeck: r.zDeck, rail: r.rail };
    const n = Math.ceil(L / 3), nx = -(q.by - q.ay) / L, ny = (q.bx - q.ax) / L, at = (k) => { const t = k / n, x = q.ax + (q.bx - q.ax) * t, y = q.ay + (q.by - q.ay) * t, g = top0(x, y); return [x, y, g, item ? rampAt(item, x, y, t * L, L, g) : r.ha + (r.hb - r.ha) * t]; };
    for (let k = 0, a = at(0); k < n; k++) {
      const b = at(k + 1), over = Math.min(a[3], b[3]) > SLAB_THICK && [-1, 0, 1].some((s) => onTrack((a[0] + b[0]) / 2 + nx * W * s, (a[1] + b[1]) / 2 + ny * W * s)), low = (p) => (over ? p[2] + p[3] - 0.02 - SLAB_THICK : Math.min(p[2], ground0(p[0] + nx * W, p[1] + ny * W), ground0(p[0] - nx * W, p[1] - ny * W)) - 0.5);
      if (Math.max(a[3], b[3]) > 0.3) pushBoxPrism(a[0], a[1], b[0], b[1], -W, W, low(a), a[2] + a[3] - 0.02, low(b), b[2] + b[3] - 0.02, COL_SLAB, COL_SLAB, COL_SLAB_UNDERSIDE);
      a = b;
    }
  }

  return {
    rails,
    position: new Float32Array(pos),
    color: new Float32Array(col),
    index: (pos.length / 3 > 65535 ? Uint32Array : Uint16Array).from(idx),
  };
}

const RAIL_T = 0.17; // m: half a parapet's thickness
const RAIL_HOP = 1.6; // m: feet lower than this over its foot do not get past it: a jump (1.0 m, air.js) from the bridge's own pavement or its slope cleared 1.07 m; who flies does
/** What a bridge's parapets (bridgeStructures' rails) stop: (x, y, r, me) → is a disc of radius r at (x, y) in one, for him who stands at me [x, y, z],
 *  z his feet: one below the deck goes under it, one higher than the rail over it; and who touches one already gets away from it. */
export function railWall(rails) {
  const G = new Map(), C = 16, key = (i, j) => i * 100003 + j;
  for (const q of rails) for (let i = Math.floor((Math.min(q[0], q[3]) - 2) / C); i <= Math.floor((Math.max(q[0], q[3]) + 2) / C); i++) for (let j = Math.floor((Math.min(q[1], q[4]) - 2) / C); j <= Math.floor((Math.max(q[1], q[4]) + 2) / C); j++) { const k = key(i, j); (G.get(k) || G.set(k, []).get(k)).push(q); }
  const near = (q, x, y) => { const dx = q[3] - q[0], dy = q[4] - q[1], t = Math.max(0, Math.min(1, ((x - q[0]) * dx + (y - q[1]) * dy) / (dx * dx + dy * dy || 1))); return [Math.hypot(q[0] + dx * t - x, q[1] + dy * t - y), t]; };
  return (x, y, r, me) => {
    for (const q of G.get(key(Math.floor(x / C), Math.floor(y / C))) || []) {
      const [d, t] = near(q, x, y); if (d >= r + RAIL_T) continue;
      const up = me[2] - (q[2] + (q[5] - q[2]) * t); if (up < -2 || up > RAIL_HOP) continue;
      const m = near(q, me[0], me[1])[0]; if (m < r + RAIL_T && d >= m - 1e-6) continue;
      return true;
    }
    return false;
  };
}

/** Is (x, y) on the rim of a deck: its lift says nothing there, but it does within 2.4 m? At a bend and along an edge the drawn deck goes farther than its lift (1.6 m at Hai Phong). */
export const deckRim = (lift, x, y) => { for (let r = 0.8; r < 2.5; r += 0.8) for (let k = 0; k < 8; k++) if (lift(x + r * Math.cos(k * 0.7854), y + r * Math.sin(k * 0.7854)) >= 2) return true; return false; };
/** Are feet at z under the deck there? base: the ground, up: the lift, top: what is drawn highest. Where the ground is raised the deck lies up to 1.2 m lower than its lift says (he dropped
 *  through it at Hai Phong); beside the drawn deck the lift goes on over open ground (Quang Ngai: he was set on top). */
export const underDeck = (z, base, up, top) => (up >= 2 ? z < (top > base + 1.2 ? Math.min(base + up, top) : base + up) - 1.2 : top > base + 2 && z < top - 1.2);
/** Does what is drawn at height s, d m from feet at z, lie over them as a deck, not before them as a slope? A street more than 1.5 m over its land is not known to run under a bridge until one is under it:
 *  the front wheels were set on the deck before that, and the car drove over it (2.9 m free, Ninh Binh; a lane under the highway, Ha Tinh). */
export const overHead = (s, z, d) => s - z > 1.2 + 0.4 * d;
