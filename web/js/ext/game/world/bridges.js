// Automatic OSM bridge deck elevation, smooth clearance arch, Hermite approach ramps, and structural
// geometry (concrete deck slab, parapets/guardrails, piers). Pure JS (no three.js / WebGL), Node-testable.
// Algorithmic structure for network grouping, bank abutment elevation resolution, and deck slab/parapet
// emission adapted from OpenGeoWorld (MIT License, https://github.com/perezjoan/opengeoworld).
import { reflectance as hex3 } from "../../../core/util.js";
import { inRing, polyGrid, riverGrid, ROAD_W, SIDEWALK, segGrid, widthOf } from "../../../core/space.js";

const CELL = 40; // m: spatial hash cell size for O(1) lift(x, y)
const SNAP_EXACT = 0.6; // m: shared OSM node snapping within a layer
const SNAP = 4; // m: inline collinear gap snapping between open bridge tips
const SNAP_DRY = 1.5; // m: bridge abutment -> dry street endpoint matching
const MIN_ALIGN_DOT = 0.65; // reject perpendicular cross streets (~<49° deviation only)
const MIN_WET_LEN = 12; // m: minimum continuous wet crossing length for fallback detection
const SUB_STEP = 8; // m: max segment length along bridge decks & long wet-fallback lines
const RISE_CAP = 65; // m: S-curve climb length from dry abutment to full viaduct clearance
const SLAB_THICK = 0.65; // m: concrete deck slab depth
const RAIL_CLEAR = 4.8, RAIL_RUN = 60; // m: a street's deck over a railway (a train's roof is 3.85 m up, systems/vessels.js, and the slab), where the bridge has this much to climb in
const PARAPET_H = 1.07; // m: parapet and rail above the deck: a bridge's handrail is at least 1 070 mm (QCVN 07-4:2023/BXD, 2.9.10)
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


const COL_SLAB = hex3("#b0a898");
const COL_SLAB_UNDERSIDE = COL_SLAB.map((v) => v * 0.82);
const COL_PARAPET = hex3("#c8c0b2");
const COL_RAIL = hex3("#8e877a");
const COL_PIER = hex3("#9b9384");
const COL_PIER_BASE = hex3("#7b7468");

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
  }
  getOrCreate(x, y) {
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

function dijkstraFrom(nodeIds, segs, compNodes) {
  const dist = new Map();
  const queue = [];
  for (const id of nodeIds) {
    dist.set(id, 0);
    queue.push([0, id]);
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

/**
 * Detect OSM bridges (`edge.flags & 8`) and wet river road crossings (`cls <= 4`, `>= 12 m` in `sp0.wet`)
 * excluding Tier-A landmark decks (`tierALift(mx, my) > 0.5`) and tunnels (`edge.flags & 16`).
 * Groups bridge segments independently from underpass ground roads, attaches aligned-only Hermite approach
 * ramps at shoreline/elevated abutments, tapers dry-approach ends flush to 0 m, and returns both global `lift(x, y)`
 * own(x, y): a street's true height there or null, own.bridges: the scene rows on bridges (heights.js): then a deck goes from the one to the other, arched only as far as it must to clear what is under it.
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
  /** Where the segment s crosses a railway. */
  const overRail = (s) => { const out = []; for (const r of rails) for (let i = 1; i + 3 < r.length; i += 2) {
    const ux = s.bx - s.ax, uy = s.by - s.ay, vx = r[i + 2] - r[i], vy = r[i + 3] - r[i + 1], k = ux * vy - uy * vx; if (Math.abs(k) < 1e-6) continue;
    const wx = r[i] - s.ax, wy = r[i + 1] - s.ay, t = (wx * vy - wy * vx) / k, q = (wx * uy - wy * ux) / k; if (t >= 0 && t <= 1 && q >= 0 && q <= 1) out.push([s.ax + ux * t, s.ay + uy * t]);
  } return out; };
  const edgesMap = C?.edges || null;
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
        rawOsmSegs.push(seg);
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

  if (!bridgeSegs.length) {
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

    // Identify open abutment tips (degree 1 in bridge component, else farthest pair)
    let endIds = [];
    for (const [nid, cn] of compNodes) {
      if (cn.bridgeEdges.length === 1) endIds.push(nid);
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
    let riseLen = Math.min(spanLen * 0.5, RISE_CAP);
    const foot = compSegs.every((s) => isFoot(s.cls)), tall = foot ? FOOT_ARCH : Math.min(4.2, Math.max(2.4, spanLen * 0.04));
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
      nodeVals.set(nid, { zBase, cBase, dEnd: dToEnd.get(nid) ?? 0 });
    }

    if (own && abutInfo.every((a) => own(a.node.x, a.node.y) != null)) { // (both ends at their true height: straight over, but 2.2 m clear of what lies under its middle)
      let low = Infinity; for (const s of compSegs) { const a = nodeVals.get(s.na), b = nodeVals.get(s.nb), d = (a.dEnd + b.dEnd + s.len) / 2; if (d > spanLen * 0.2) low = Math.min(low, (a.zBase + b.zBase) / 2 - ground0(s.mx, s.my)); }
      peakArch = foot ? FOOT_ARCH : clamp(2.2 - low, 0.3, tall);
    }
    // (over a railway: clear of the trains, all the way up by the track; Đông Hà's old Highway 9 lay 2 m over it and the
    // trains drove through the cars. ponytail: a bridge that meets the track within RAIL_RUN of its end stays as it is:
    // its street would have to climb before it)
    for (const s of foot ? [] : compSegs) for (const [x, y] of overRail(s)) {
      const a = nodeVals.get(s.na), b = nodeVals.get(s.nb), t = Math.hypot(x - s.ax, y - s.ay) / (s.len || 1), d = Math.min(a.dEnd + t * s.len, b.dEnd + (1 - t) * s.len); if (d < RAIL_RUN) continue;
      const g0 = ground0(x, y), up = RAIL_CLEAR + g0 - Math.max(g0, a.zBase + (b.zBase - a.zBase) * t);
      if (up > peakArch || d < riseLen) { peakArch = Math.max(peakArch, up); riseLen = Math.min(d, Math.max(riseLen, 100)); }
    }

    const evalSegAt = (s, t) => {
      const a = nodeVals.get(s.na), b = nodeVals.get(s.nb);
      const d = Math.min(a.dEnd + t * s.len, b.dEnd + (1 - t) * s.len);
      const archS = hermite(clamp(d / riseLen, 0, 1));
      const zBase = a.zBase + (b.zBase - a.zBase) * t;
      const cBase = a.cBase + (b.cBase - a.cBase) * t;
      const clearance = cBase + (peakArch - cBase) * archS;
      const x = s.ax + (s.bx - s.ax) * t, y = s.ay + (s.by - s.ay) * t;
      const g0 = ground0(x, y);
      const targetZ = Math.max(g0, zBase) + clearance;
      return { x, y, targetZ };
    };

    const outSegs = [];
    for (const s of compSegs) {
      const ea = evalSegAt(s, 0), eb = evalSegAt(s, 1);
      const na = nodeVals.get(s.na), nb = nodeVals.get(s.nb);
      outSegs.push({
        ax: s.ax, ay: s.ay, bx: s.bx, by: s.by,
        len: s.len, cls: s.cls, w: s.w, fullHw: s.fullHw,
        za: ea.targetZ, zb: eb.targetZ,
      });
      liftedSegs.push({
        kind: "bridge",
        brId,
        ax: s.ax, ay: s.ay, bx: s.bx, by: s.by, len: s.len,
        zBaseA: na.zBase, zBaseB: nb.zBase,
        cBaseA: na.cBase, cBaseB: nb.cBase,
        dEndA: na.dEnd, dEndB: nb.dEnd,
        riseLen, peakArch,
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
    for (const ab of abutInfo) {
      if (ab.clearance <= 0.05 || !ab.hasDryRamp) continue;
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

    for (const { ds, fromA, d0, zDeck } of rampBest.values()) {
      const maxT = Math.min(1, (rampLen - d0) / (ds.len || 1));
      if (maxT <= 0.001) continue;
      markRow(ds.rowKey, brId, false);
      const rax = fromA ? ds.ax : ds.bx, ray = fromA ? ds.ay : ds.by;
      const rbx = fromA ? ds.bx : ds.ax, rby = fromA ? ds.by : ds.ay;
      const endX = rax + (rbx - rax) * maxT, endY = ray + (rby - ray) * maxT;
      const rObj = {
        kind: "ramp",
        seg: { ax: rax, ay: ray, bx: rbx, by: rby, len: ds.len, fullHw: ds.fullHw },
        d0,
        rampLen,
        zDeck,
        reach: ds.fullHw + 0.9,
      };
      liftedSegs.push({
        kind: "ramp",
        brId,
        ax: rax, ay: ray, bx: rbx, by: rby, len: ds.len,
        d0,
        rampLen,
        zDeck,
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
    });
  }

  // 6. Populate 40 m spatial hash grid + compact per-row ID mapping
  const grid = new Map();
  const idBoxes = Array.from({ length: bridges.length }, () => []);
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

/** Module-level evaluator factories closing only over compact numeric segment descriptors (frees builder graph/arrays). */
function createBridgeEvaluators(liftedSegs, grid, ground0, boxes, compactRowIds, bridgeRowKeys, idBoxes) {
  function evalAt(x, y, idSet) {
    const list = grid.get(cellKey(Math.floor(x / CELL), Math.floor(y / CELL)));
    if (!list) return 0;
    let best = 0;
    const g0 = ground0(x, y);
    for (let k = 0; k < list.length; k++) {
      const item = liftedSegs[list[k]];
      if (idSet && !idSet.includes(item.brId)) continue;
      const dx = item.bx - item.ax, dy = item.by - item.ay, L = item.len || Math.hypot(dx, dy) || 1;
      const sProj = ((x - item.ax) * dx + (y - item.ay) * dy) / L;
      if (sProj < -1.0 || sProj > L + 1.0) continue;
      const perp = Math.abs((x - item.ax) * (-dy) + (y - item.ay) * dx) / L;
      if (perp > item.reach) continue;
      const t = clamp(sProj / L, 0, 1);
      if (item.kind === "bridge") {
        const d = Math.min(item.dEndA + t * L, item.dEndB + (1 - t) * L);
        const archS = hermite(clamp(d / item.riseLen, 0, 1));
        const zBase = item.zBaseA + (item.zBaseB - item.zBaseA) * t;
        const cBase = item.cBaseA + (item.cBaseB - item.cBaseA) * t;
        const clearance = cBase + (item.peakArch - cBase) * archS;
        const targetZ = Math.max(g0, zBase) + clearance;
        const h = Math.max(0, targetZ - g0);
        if (h > best) best = h;
      } else {
        const d = item.d0 + t * L;
        if (d >= item.rampLen) continue;
        const h = hermite(1 - d / item.rampLen) * Math.max(0, item.zDeck - g0);
        if (h > best) best = h;
      }
    }
    return best;
  }

  function lift(x, y) { return evalAt(x, y, null); }
  lift.boxes = boxes;

  const fnByKey = new Map();
  function liftFor(row) {
    if (!row) return null;
    const ids = compactRowIds.get(row.src ?? row) || compactRowIds.get(row);
    if (!ids) return null;
    const cacheKey = ids.join(",");
    let fn = fnByKey.get(cacheKey);
    if (!fn) {
      fn = (x, y) => evalAt(x, y, ids);
      const b = [];
      for (const id of ids) for (const box of idBoxes[id] || []) b.push(box);
      fn.boxes = b;
      fnByKey.set(cacheKey, fn);
    }
    return fn;
  }

  const isBridgeRow = (row) => !!row && (bridgeRowKeys.has(row.src ?? row) || bridgeRowKeys.has(row));
  const hasRowLift = (row) => !!row && (compactRowIds.has(row.src ?? row) || compactRowIds.has(row));
  return { lift, liftFor, isBridgeRow, hasRowLift };
}

const touching = (dx, dy) => dx * dx + dy * dy < 0.36; // (0.6 m; Math.hypot allocates on each call)
function connectedHeadToTail(a, b) {
  const dot = a.tx * b.tx + a.ty * b.ty;
  if (dot > 0.5) return touching(a.bx - b.ax, a.by - b.ay) || touching(a.ax - b.bx, a.ay - b.by);
  return dot < -0.5 && (touching(a.ax - b.ax, a.ay - b.ay) || touching(a.bx - b.bx, a.by - b.by));
}

/**
 * Emit structural mesh buffers `{ position, color, index }` (compatible with `materials.js geo(b, false)`)
 * for detected OSM bridges: 0.65 m concrete deck slab (`#b0a898`, recessed beneath road/walk ribbons),
 * 1.07 m parapets/guardrails (`#c8c0b2` / `#8e877a`) on elevated spans >= 0.60 m masked at Y-forks, twin spans,
 * and cross-roads, and piers every ~28 m on spans > 24 m with clearance >= 1.8 m (clear of underpass lanes).
 */
export function bridgeStructures(bridges = [], ground0 = () => 0, roads = null) {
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
    return perp < b.fullHw + 0.6;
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
        if (inBridgeFootprint(rmx, rmy, (bx - ax) / rLen, (by - ay) / rLen)) continue;
        const rSeg = { rax: ax, ray: ay, rbx: bx, rby: by, rLen, rHw: hw };
        const pad = hw + 1.0;
        addGrid(roadGrid, ROAD_CELL, Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad, rSeg);
      }
    }
  }

  const hitsUnderpassRoad = (px, py, extraPad = 0.8) => {
    if (!roadGrid) return false;
    return visitGrid(roadGrid, ROAD_CELL, px, py, (r) => {
      const { rax, ray, rbx, rby, rLen, rHw } = r;
      const dx = rbx - rax, dy = rby - ray;
      const sProj = ((px - rax) * dx + (py - ray) * dy) / rLen;
      if (sProj < -0.5 || sProj > rLen + 0.5) return false;
      const perp = Math.abs((px - rax) * (-dy) + (py - ray) * dx) / rLen;
      return perp < rHw + extraPad;
    });
  };

  const isParapetMasked = (px, py, pz, selfSeg) => {
    const hitBridge = visitGrid(bridgeGrid, CELL, px, py, (other) => {
      if (other.selfId === selfSeg.selfId) return false;
      if (other.brIdx === selfSeg.brIdx && connectedHeadToTail(selfSeg, other)) return false;
      const sProj = (px - other.ax) * other.tx + (py - other.ay) * other.ty;
      if (sProj < -0.6 || sProj > other.len + 0.6) return false;
      const perp = Math.abs((px - other.ax) * (-other.ty) + (py - other.ay) * other.tx);
      if (perp >= other.fullHw + 0.65) return false;
      const tOther = clamp(sProj / other.len, 0, 1);
      const zOther = other.za + (other.zb - other.za) * tOther;
      return Math.abs(zOther - pz) < 2.2;
    });
    if (hitBridge) return true;
    if (!roadGrid) return false;
    return visitGrid(roadGrid, ROAD_CELL, px, py, (r) => {
      const { rax, ray, rbx, rby, rLen, rHw } = r;
      const dx = rbx - rax, dy = rby - ray;
      const sProj = ((px - rax) * dx + (py - ray) * dy) / rLen;
      if (sProj < -0.5 || sProj > rLen + 0.5) return false;
      const perp = Math.abs((px - rax) * (-dy) + (py - ray) * dx) / rLen;
      if (perp >= rHw + 0.45) return false;
      return Math.abs(ground0(px, py) - pz) < 1.6;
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
    let nextPierIdx = 0;

    for (let segIdx = 0; segIdx < segs.length; segIdx++) {
      const seg = segs[segIdx];
      const ax = seg.ax, ay = seg.ay, bx = seg.bx, by = seg.by;
      const len = seg.len ?? Math.hypot(bx - ax, by - ay);
      if (len < 0.1) continue;
      const selfSeg = allSegs[segCursor++];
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
      if (Math.max(elevA, elevB) >= 0.60) {
        const pInner = fullHw + 0.04, pOuter = fullHw + 0.34;
        const deckTopA = za + 0.14, deckTopB = zb + 0.14;
        const midParaH = PARAPET_H * 0.72;
        const nSteps = Math.max(1, Math.ceil(len / 2.5));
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
            return !isParapetMasked(px, py, pz, selfSeg);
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
              if (!((ts > 0 || te < 1) && (te - ts) * len < (selfSeg.foot ? 1 : 3.5))) {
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
        const g0 = ground0(px, py);
        if (selfSeg.foot) { // (a pair of slim posts)
          const top = deckZ - FOOT_SLAB; if (deckZ - g0 > 0.7) for (const sd of [-1, 1]) { const lat = sd * (fullHw - 0.25); pushPierColumn(px + nx * lat, py + ny * lat, tx, ty, 0.26, 0.26, g0 - 1.5, top); }
          continue;
        }
        if (deckZ - g0 < 1.8) continue;
        const yBot = g0 - 2.0;
        const yTop = deckZ - 0.02 - SLAB_THICK + 0.1;
        if (yTop > yBot + 0.2) {
          if (fullHw > 5.5) {
            const lat = fullHw * 0.52;
            const lx = px - nx * lat, ly = py - ny * lat;
            const rx = px + nx * lat, ry = py + ny * lat;
            const hitL = hitsUnderpassRoad(lx, ly), hitR = hitsUnderpassRoad(rx, ry);
            if (!hitL) pushPierColumn(lx, ly, tx, ty, 1.35, 1.35, yBot, yTop);
            if (!hitR) pushPierColumn(rx, ry, tx, ty, 1.35, 1.35, yBot, yTop);
            if (!hitL || !hitR) {
              const capAx = px - tx * 0.8, capAy = py - ty * 0.8, capBx = px + tx * 0.8, capBy = py + ty * 0.8;
              const capNeg = Math.max(oNeg * 0.9, -(fullHw * 0.82));
              const capPos = Math.min(oPos * 0.9, fullHw * 0.82);
              pushBoxPrism(capAx, capAy, capBx, capBy, capNeg, capPos, yTop - 0.65, yTop, yTop - 0.65, yTop, COL_SLAB, COL_PIER, COL_PIER_BASE);
            }
          } else if (!hitsUnderpassRoad(px, py)) {
            pushPierColumn(px, py, tx, ty, 1.3, Math.min(fullHw * 1.15, 2.8), yBot, yTop);
          }
        }
      }
      cumSpan = segEnd;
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
/** What a bridge's parapets (bridgeStructures' rails) stop: (x, y, r, me) → is a disc of radius r at (x, y) in one, for him who stands at me [x, y, z],
 *  z his feet: one below the deck goes under it, one higher than the rail over it; and who touches one already gets away from it. */
export function railWall(rails) {
  const G = new Map(), C = 16, key = (i, j) => i * 100003 + j;
  for (const q of rails) for (let i = Math.floor((Math.min(q[0], q[3]) - 2) / C); i <= Math.floor((Math.max(q[0], q[3]) + 2) / C); i++) for (let j = Math.floor((Math.min(q[1], q[4]) - 2) / C); j <= Math.floor((Math.max(q[1], q[4]) + 2) / C); j++) { const k = key(i, j); (G.get(k) || G.set(k, []).get(k)).push(q); }
  const near = (q, x, y) => { const dx = q[3] - q[0], dy = q[4] - q[1], t = Math.max(0, Math.min(1, ((x - q[0]) * dx + (y - q[1]) * dy) / (dx * dx + dy * dy || 1))); return [Math.hypot(q[0] + dx * t - x, q[1] + dy * t - y), t]; };
  return (x, y, r, me) => {
    for (const q of G.get(key(Math.floor(x / C), Math.floor(y / C))) || []) {
      const [d, t] = near(q, x, y); if (d >= r + RAIL_T) continue;
      const up = me[2] - (q[2] + (q[5] - q[2]) * t); if (up < -2 || up > PARAPET_H) continue;
      const m = near(q, me[0], me[1])[0]; if (m < r + RAIL_T && d >= m - 1e-6) continue;
      return true;
    }
    return false;
  };
}
