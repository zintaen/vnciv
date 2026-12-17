// Automatic OSM bridge deck elevation, smooth clearance arch, Hermite approach ramps, and structural
// geometry (concrete deck slab, parapets/guardrails, piers). Pure JS (no three.js / WebGL), Node-testable.
// Algorithmic structure for network grouping, bank abutment elevation resolution, and deck slab/parapet
// emission adapted from OpenGeoWorld (MIT License, https://github.com/perezjoan/opengeoworld).
import { ROAD_W, SIDEWALK, segGrid, widthOf } from "../../../core/space.js";

const CELL = 40; // m: spatial hash cell size for O(1) lift(x, y)
const SNAP = 4; // m: endpoint grouping tolerance between connected segments
const MIN_WET_LEN = 12; // m: minimum continuous wet crossing length for fallback detection
const SUB_STEP = 8; // m: max segment length along bridge decks & long wet-fallback lines
const SLAB_THICK = 0.65; // m: concrete deck slab depth
const PARAPET_H = 0.95; // m: total parapet + guardrail height above deck
const PIER_STEP = 28; // m: pier spacing on spans > 24 m
const MIN_PIER_SPAN = 24; // m

const hex3 = (h) => [
  parseInt(h.slice(1, 3), 16) / 255,
  parseInt(h.slice(3, 5), 16) / 255,
  parseInt(h.slice(5, 7), 16) / 255,
];

const COL_SLAB = hex3("#b0a898");
const COL_SLAB_UNDERSIDE = COL_SLAB.map((v) => v * 0.82);
const COL_PARAPET = hex3("#c8c0b2");
const COL_RAIL = hex3("#8e877a");
const COL_PIER = hex3("#9b9384");
const COL_PIER_BASE = hex3("#7b7468");

const cellKey = (ix, iy) => `${ix},${iy}`;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const hermite = (t) => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

class SnapGraph {
  constructor(snap = SNAP) {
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
    const node = { id: this.nodes.length, x, y, bridgeEdges: [], dryEdges: [] };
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

function dryStreetElevation(startNode, drySegs, allNodes, ground0, sp0, maxDist = 25) {
  const samples = [];
  if (!sp0?.wet?.(startNode.x, startNode.y)) samples.push(ground0(startNode.x, startNode.y));
  const visited = new Map([[startNode.id, 0]]);
  const queue = [[0, startNode.id]];
  while (queue.length) {
    const [d, nid] = queue.shift();
    if (d >= maxDist) continue;
    const node = allNodes[nid];
    for (const di of node.dryEdges) {
      const s = drySegs[di];
      const other = s.na === nid ? s.nb : s.na;
      const stepD = Math.min(s.len, maxDist - d);
      const frac = stepD / (s.len || 1);
      const sx = s.na === nid ? s.ax + (s.bx - s.ax) * frac : s.bx + (s.ax - s.bx) * frac;
      const sy = s.na === nid ? s.ay + (s.by - s.ay) * frac : s.by + (s.ay - s.by) * frac;
      if (!sp0?.wet?.(sx, sy)) samples.push(ground0(sx, sy));
      const nextD = d + s.len;
      if (nextD < maxDist && nextD < (visited.get(other) ?? Infinity)) {
        visited.set(other, nextD);
        queue.push([nextD, other]);
      }
    }
  }
  if (!samples.length && sp0?.wet) {
    // Footbridge or riverbank edge without dry street sample: probe radial dry bank
    for (const rad of [10, 20]) {
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4, px = startNode.x + Math.cos(a) * rad, py = startNode.y + Math.sin(a) * rad;
        if (!sp0.wet(px, py)) samples.push(ground0(px, py));
      }
    }
  }
  return samples.length ? Math.max(...samples) : ground0(startNode.x, startNode.y);
}

/**
 * Detect OSM bridges (`edge.flags & 8`) and wet river road crossings (`cls <= 4`, `>= 12 m` in `sp0.wet`)
 * excluding Tier-A landmark decks (`tierALift(mx, my) > 0.5`) and tunnels (`edge.flags & 16`).
 * Groups connected segments (endpoints <= 4 m), resolves dry bank abutment heights, computes a smooth
 * clearance arch `Math.min(4.2, Math.max(2.4, spanLen * 0.04))` plus 20-30 m Hermite approach ramps on
 * connected dry streets, and builds a 40 m spatial hash grid for O(1) `lift(x, y)`.
 */
export function detectOsmBridges(C, ground0 = () => 0, tierALift = null, sp0 = null) {
  const roads = C?.roads || [];
  if (!roads.length) {
    const emptyLift = () => 0;
    emptyLift.boxes = [];
    return { lift: emptyLift, bridges: [], hasBridges: false };
  }

  const edgesMap = C?.edges || null;
  const tunnelGrid = buildTunnelGrid(C);
  const graph = new SnapGraph(SNAP);

  // 1. Collect raw road segments, tagging OSM bridge / tunnel / wet / Tier-A flags
  const rawOsmSegs = [];
  const drySegs = [];
  const wetSegs = [];

  for (const row of roads) {
    if (!row || row.length < 5) continue;
    const cls = row[0];
    const w = widthOf(row);
    const fullHw = (w + SIDEWALK(cls)) * 0.5;
    const edge = edgesMap?.get?.(row.src ?? row) || edgesMap?.get?.(row) || null;
    const isTunnel = !!(edge && (edge.flags & 16));
    if (isTunnel) continue;
    const isOsmBridge = !!(edge && (edge.flags & 8));

    const pts = maybeSubdivideRow(row, SUB_STEP, (ax, ay, bx, by, len) => {
      if (isOsmBridge) return true;
      if (cls > 4 || !sp0?.wet) return false;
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
      const na = graph.getOrCreate(ax, ay).id;
      const nb = graph.getOrCreate(bx, by).id;
      const seg = { ax, ay, bx, by, mx, my, len, cls, w, fullHw, na, nb, isOsmBridge, isTierA, isWet };

      if (isOsmBridge) {
        rawOsmSegs.push(seg);
      } else if (cls <= 4 && isWet && !isTierA && !nearTunnel && !hasWetBuildingNear(sp0, mx, my)) {
        wetSegs.push(seg);
      } else if (cls <= 6) {
        const di = drySegs.push(seg) - 1;
        graph.nodes[na].dryEdges.push(di);
        if (nb !== na) graph.nodes[nb].dryEdges.push(di);
      }
    }
  }

  // 2. Exclude Tier-A bridges cleanly (including dry ramp tips of a Tier-A bridge whose wet span is covered by Tier-A)
  const bridgeSegs = [];
  if (rawOsmSegs.length) {
    const osmAdj = new Map();
    rawOsmSegs.forEach((s, idx) => {
      (osmAdj.get(s.na) || osmAdj.set(s.na, []).get(s.na)).push(idx);
      if (s.nb !== s.na) (osmAdj.get(s.nb) || osmAdj.set(s.nb, []).get(s.nb)).push(idx);
    });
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
        for (const nid of [s.na, s.nb]) {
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
        // If Tier-A already carries the entire water crossing of this OSM bridge component, skip its dry ramp tips
        if (hasTierA && nonTierAWet < MIN_WET_LEN) continue;
        bridgeSegs.push(s);
      }
    }
  }

  // 3. Filter wet-fallback segments to contiguous wet crossings >= 12 m
  if (wetSegs.length) {
    const wetAdj = new Map();
    wetSegs.forEach((s, idx) => {
      (wetAdj.get(s.na) || wetAdj.set(s.na, []).get(s.na)).push(idx);
      if (s.nb !== s.na) (wetAdj.get(s.nb) || wetAdj.set(s.nb, []).get(s.nb)).push(idx);
    });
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
        for (const nid of [s.na, s.nb]) {
          for (const nbIdx of wetAdj.get(nid) || []) {
            if (!seen[nbIdx]) { seen[nbIdx] = 1; stack.push(nbIdx); }
          }
        }
      }
      if (wetLen >= MIN_WET_LEN) {
        for (const s of comp) bridgeSegs.push(s);
      } else {
        // Short wet puddle (< 12 m): treat as ordinary street so approach ramps can still walk it if needed
        for (const s of comp) {
          const di = drySegs.push(s) - 1;
          graph.nodes[s.na].dryEdges.push(di);
          if (s.nb !== s.na) graph.nodes[s.nb].dryEdges.push(di);
        }
      }
    }
  }

  if (!bridgeSegs.length) {
    const emptyLift = () => 0;
    emptyLift.boxes = [];
    return { lift: emptyLift, bridges: [], hasBridges: false };
  }

  // 4. Group all final bridge segments into connected bridge components (endpoints <= 4 m)
  const bAdj = new Map();
  bridgeSegs.forEach((s, idx) => {
    s.id = idx;
    (bAdj.get(s.na) || bAdj.set(s.na, []).get(s.na)).push(idx);
    if (s.nb !== s.na) (bAdj.get(s.nb) || bAdj.set(s.nb, []).get(s.nb)).push(idx);
  });

  const seenB = new Uint8Array(bridgeSegs.length);
  const bridges = [];
  const liftedSegs = [];
  const boxes = [];

  for (let i = 0; i < bridgeSegs.length; i++) {
    if (seenB[i]) continue;
    const compSegs = [];
    const stack = [i];
    seenB[i] = 1;
    const compNodes = new Map();

    while (stack.length) {
      const idx = stack.pop();
      const s = bridgeSegs[idx];
      compSegs.push(s);
      for (const nid of [s.na, s.nb]) {
        if (!compNodes.has(nid)) {
          const gn = graph.nodes[nid];
          compNodes.set(nid, { id: nid, x: gn.x, y: gn.y, bridgeEdges: [], dryEdges: gn.dryEdges });
        }
        const cn = compNodes.get(nid);
        if (!cn.bridgeEdges.includes(idx)) cn.bridgeEdges.push(idx);
        for (const nbIdx of bAdj.get(nid) || []) {
          if (!seenB[nbIdx]) { seenB[nbIdx] = 1; stack.push(nbIdx); }
        }
      }
    }

    // Identify abutment end nodes (degree 1 in bridge component, else farthest pair)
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
    for (const s of compSegs) {
      const da = dToEnd.get(s.na) ?? 0, db = dToEnd.get(s.nb) ?? 0;
      const dMid = 0.5 * (da + db + s.len);
      if (dMid > maxMidDist) maxMidDist = dMid;
    }
    const spanLen = Math.max(1, 2 * maxMidDist);
    const peakArch = Math.min(4.2, Math.max(2.4, spanLen * 0.04));
    const rampLen = clamp(spanLen * 0.25, 20, 30);

    // Resolve per-abutment elevation from connected dry streets and whether an approach ramp attaches
    const endDistMaps = endIds.map((eid) => dijkstraFrom([eid], bridgeSegs, compNodes));
    const abutInfo = endIds.map((eid) => {
      const node = compNodes.get(eid);
      const hasDryRamp = node.dryEdges.length > 0;
      const isWetEnd = !!sp0?.wet?.(node.x, node.y);
      const zAbut = dryStreetElevation(node, drySegs, graph.nodes, ground0, sp0, 25);
      // Keep elevated clearance at abutments that connect to a dry approach ramp OR cut across water at tile/scene edge
      const clearance = hasDryRamp || isWetEnd ? peakArch * 0.55 : 0;
      return { eid, node, hasDryRamp, zAbut, clearance, zDeck: zAbut + clearance };
    });

    // Helper for base elevation, abutment clearance blend, and smooth arch along this bridge component
    const nodeVals = new Map();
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

    const evalSegAt = (s, t) => {
      const a = nodeVals.get(s.na), b = nodeVals.get(s.nb);
      const d = Math.min(a.dEnd + t * s.len, b.dEnd + (1 - t) * s.len);
      const uSym = clamp(d / spanLen, 0, 0.5);
      const archS = Math.sin(Math.PI * uSym) ** 2;
      const zBase = a.zBase + (b.zBase - a.zBase) * t;
      const cBase = a.cBase + (b.cBase - a.cBase) * t;
      const clearance = cBase + (peakArch - cBase) * archS;
      const x = s.ax + (s.bx - s.ax) * t, y = s.ay + (s.by - s.ay) * t;
      const g0 = ground0(x, y);
      const targetZ = Math.max(g0, zBase) + clearance;
      return { x, y, targetZ, lift: Math.max(0, targetZ - g0) };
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
        ax: s.ax, ay: s.ay, bx: s.bx, by: s.by, len: s.len,
        zBaseA: na.zBase, zBaseB: nb.zBase,
        cBaseA: na.cBase, cBaseB: nb.cBase,
        dEndA: na.dEnd, dEndB: nb.dEnd,
        spanLen, peakArch,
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

    // 5. Propagate 20-30 m Hermite approach ramps onto connected dry streets
    const rampEntries = [];
    const rampBest = new Map(); // drySegIdx -> best { dStart, dEnd, fromA, zDeckAbut }
    const bfs = [];
    for (const ab of abutInfo) {
      if (ab.clearance <= 0.05 || !ab.hasDryRamp) continue;
      bfs.push([ab.eid, 0, ab.zDeck]);
    }
    // Also attach ramps from intermediate bridge nodes that touch dry streets with elevated deck
    for (const [nid, cn] of compNodes) {
      if (!cn.dryEdges.length || endIds.includes(nid)) continue;
      const nv = nodeVals.get(nid);
      const uSym = clamp(nv.dEnd / spanLen, 0, 0.5);
      const clr = nv.cBase + (peakArch - nv.cBase) * (Math.sin(Math.PI * uSym) ** 2);
      if (clr > 0.05) bfs.push([nid, 0, Math.max(ground0(cn.x, cn.y), nv.zBase) + clr]);
    }

    const nodeRampDist = new Map();
    for (const [nid, d, zD] of bfs) {
      const prev = nodeRampDist.get(nid);
      if (!prev || d < prev.d) nodeRampDist.set(nid, { d, zDeck: zD });
    }
    while (bfs.length) {
      const [nid, d0, zDeck] = bfs.shift();
      if (d0 >= rampLen) continue;
      const gn = graph.nodes[nid];
      for (const di of gn.dryEdges) {
        const ds = drySegs[di];
        const fromA = ds.na === nid;
        const other = fromA ? ds.nb : ds.na;
        const prevR = rampBest.get(di);
        if (!prevR || d0 < prevR.d0) {
          rampBest.set(di, { di, ds, fromA, d0, zDeck });
        }
        const d1 = d0 + ds.len;
        if (d1 < rampLen) {
          const prevN = nodeRampDist.get(other);
          if (!prevN || d1 < prevN.d) {
            nodeRampDist.set(other, { d: d1, zDeck });
            bfs.push([other, d1, zDeck]);
          }
        }
      }
    }

    for (const { ds, fromA, d0, zDeck } of rampBest.values()) {
      const maxT = Math.min(1, (rampLen - d0) / (ds.len || 1));
      if (maxT <= 0.001) continue;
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
      id: bridges.length,
      spanLen,
      arch: peakArch,
      rampLen,
      segments: outSegs,
      ramps: rampEntries,
    });
  }

  // 6. Populate 40 m spatial hash grid for O(1) lift(x, y)
  const grid = new Map();
  for (let i = 0; i < liftedSegs.length; i++) {
    const item = liftedSegs[i];
    const reach = item.reach;
    const x0 = item.x0 ?? Math.min(item.ax, item.bx) - reach;
    const y0 = item.y0 ?? Math.min(item.ay, item.by) - reach;
    const x1 = item.x1 ?? Math.max(item.ax, item.bx) + reach;
    const y1 = item.y1 ?? Math.max(item.ay, item.by) + reach;
    for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++) {
      for (let gy = Math.floor(y0 / CELL); gy <= Math.floor(y1 / CELL); gy++) {
        const k = cellKey(gx, gy);
        (grid.get(k) || grid.set(k, []).get(k)).push(i);
      }
    }
  }

  return { lift: createBridgeLift(liftedSegs, grid, ground0, boxes), bridges, hasBridges: bridges.length > 0 };
}

/** Module-level lift evaluator closing only over compact numeric segment descriptors (frees builder graph/arrays). */
function createBridgeLift(liftedSegs, grid, ground0, boxes) {
  function lift(x, y) {
    const list = grid.get(cellKey(Math.floor(x / CELL), Math.floor(y / CELL)));
    if (!list) return 0;
    let best = 0;
    const g0 = ground0(x, y);
    for (let k = 0; k < list.length; k++) {
      const item = liftedSegs[list[k]];
      const dx = item.bx - item.ax, dy = item.by - item.ay, L = item.len || Math.hypot(dx, dy) || 1;
      const sProj = ((x - item.ax) * dx + (y - item.ay) * dy) / L;
      if (sProj < -1.0 || sProj > L + 1.0) continue;
      const perp = Math.abs((x - item.ax) * (-dy) + (y - item.ay) * dx) / L;
      if (perp > item.reach) continue;
      const t = clamp(sProj / L, 0, 1);
      if (item.kind === "bridge") {
        const d = Math.min(item.dEndA + t * L, item.dEndB + (1 - t) * L);
        const uSym = clamp(d / item.spanLen, 0, 0.5);
        const archS = Math.sin(Math.PI * uSym) ** 2;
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
  lift.boxes = boxes;
  return lift;
}

/**
 * Emit structural mesh buffers `{ position, color, index }` (compatible with `materials.js geo(b, false)`)
 * for detected OSM bridges: 0.65 m concrete deck slab (`#b0a898`), 0.95 m parapets/guardrails
 * (`#c8c0b2` / `#8e877a`) outside road+sidewalk half-width, and piers every ~28 m on spans > 24 m down to `ground0(x, y) - 2.0`.
 */
export function bridgeStructures(bridges = [], ground0 = () => 0, roads = null) {
  const pos = [];
  const col = [];
  const idx = [];

  // Flatten all bridge segments and index them in a 40 m spatial grid for O(1) junction/twin masking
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
      const fullHw = seg.fullHw ?? ((seg.w ?? ROAD_W[seg.cls ?? 3] ?? 6) + SIDEWALK(seg.cls ?? 3)) * 0.5;
      const za = seg.za ?? ground0(ax, ay);
      const zb = seg.zb ?? ground0(bx, by);
      const flatSeg = {
        brIdx, segIdx, ax, ay, bx, by, len,
        tx: (bx - ax) / len, ty: (by - ay) / len,
        fullHw, za, zb,
      };
      allSegs.push(flatSeg);
      const pad = fullHw + 1.5;
      addGrid(bridgeGrid, CELL, Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad, flatSeg);
    }
  }

  const inBridgeFootprint = (x, y, rtx, rty) => visitGrid(bridgeGrid, CELL, x, y, (b) => {
    if (Math.abs(rtx * b.tx + rty * b.ty) <= 0.85) return false; // keep crossing streets even when centered on bridge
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
        const rSeg = [ax, ay, bx, by, rLen, hw];
        const pad = hw + 1.0;
        addGrid(roadGrid, ROAD_CELL, Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad, rSeg);
      }
    }
  }

  const isParapetMasked = (px, py, pz, brIdx, segIdx) => {
    const hitBridge = visitGrid(bridgeGrid, CELL, px, py, (other) => {
      if (other.brIdx === brIdx && Math.abs(other.segIdx - segIdx) <= 1) return false;
      const sProj = (px - other.ax) * other.tx + (py - other.ay) * other.ty;
      if (sProj < -0.6 || sProj > other.len + 0.6) return false;
      const perp = Math.abs((px - other.ax) * (-other.ty) + (py - other.ay) * other.tx);
      if (perp >= other.fullHw + 0.55) return false;
      const tOther = clamp(sProj / other.len, 0, 1);
      const zOther = other.za + (other.zb - other.za) * tOther;
      return Math.abs(zOther - pz) < 2.2;
    });
    if (hitBridge) return true;
    if (!roadGrid) return false;
    return visitGrid(roadGrid, ROAD_CELL, px, py, (r) => {
      const [rax, ray, rbx, rby, rLen, rHw] = r;
      const dx = rbx - rax, dy = rby - ray;
      const sProj = ((px - rax) * dx + (py - ray) * dy) / rLen;
      if (sProj < -0.5 || sProj > rLen + 0.5) return false;
      const perp = Math.abs((px - rax) * (-dy) + (py - ray) * dx) / rLen;
      if (perp >= rHw + 0.45) return false;
      return Math.abs(ground0(px, py) - pz) < 1.4;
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
    // Top face (+Y)
    pushQuad(aR1, bR1, bL1, aL1, topCol);
    // Bottom face (-Y)
    if (botCol) pushQuad(aL0, bL0, bR0, aR0, botCol);
    // Left face (+normal)
    pushQuad(aL0, aL1, bL1, bL0, sideCol);
    // Right face (-normal)
    pushQuad(bR0, bR1, aR1, aR0, sideCol);
    // End caps
    pushQuad(aR0, aR1, aL1, aL0, sideCol);
    pushQuad(bL0, bL1, bR1, bR0, sideCol);
  };

  const pushPierColumn = (cx, cy, tx, ty, wAlong, wAcross, yBot, yTop) => {
    const nx = -ty, ny = tx;
    const ha = wAlong * 0.5, hc = wAcross * 0.5;
    const c00 = [cx - tx * ha - nx * hc, cy - ty * ha - ny * hc];
    const c10 = [cx + tx * ha - nx * hc, cy + ty * ha - ny * hc];
    const c11 = [cx + tx * ha + nx * hc, cy + ty * ha + ny * hc];
    const c01 = [cx - tx * ha + nx * hc, cy - ty * ha + ny * hc];
    const ring = [c00, c10, c11, c01];
    for (let i = 0; i < 4; i++) {
      const p = ring[i], q = ring[(i + 1) % 4];
      const base = pos.length / 3;
      pos.push(p[0], yBot, -p[1], q[0], yBot, -q[1], q[0], yTop, -q[1], p[0], yTop, -p[1]);
      col.push(...COL_PIER_BASE, ...COL_PIER_BASE, ...COL_PIER, ...COL_PIER);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  };

  for (let brIdx = 0; brIdx < (bridges || []).length; brIdx++) {
    const br = bridges[brIdx];
    const segs = br.segments || [];
    if (!segs.length) continue;
    let cumSpan = 0;
    const totalLen = segs.reduce((acc, s) => acc + (s.len ?? Math.hypot(s.bx - s.ax, s.by - s.ay)), 0);
    const spanLen = br.spanLen ?? totalLen;
    const pierTargets = [];
    if (spanLen > MIN_PIER_SPAN && totalLen > MIN_PIER_SPAN) {
      const nPiers = Math.max(1, Math.round(totalLen / PIER_STEP) - 1);
      for (let k = 1; k <= nPiers; k++) pierTargets.push((k * totalLen) / (nPiers + 1));
    }
    let nextPierIdx = 0;

    for (let segIdx = 0; segIdx < segs.length; segIdx++) {
      const seg = segs[segIdx];
      const ax = seg.ax, ay = seg.ay, bx = seg.bx, by = seg.by;
      const len = seg.len ?? Math.hypot(bx - ax, by - ay);
      if (len < 0.1) continue;
      const fullHw = seg.fullHw ?? ((seg.w ?? ROAD_W[seg.cls ?? 3] ?? 6) + SIDEWALK(seg.cls ?? 3)) * 0.5;
      const slabHw = fullHw + 0.38;
      const za = seg.za ?? ground0(ax, ay);
      const zb = seg.zb ?? ground0(bx, by);
      const tx = (bx - ax) / len, ty = (by - ay) / len;
      const nx = -ty, ny = tx;

      // 1. 0.65 m concrete deck slab (#b0a898) clamped on twin bridges so slab edges never bleed across
      const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5, zMid = (za + zb) * 0.5;
      let oNeg = -slabHw, oPos = slabHw;
      visitGrid(bridgeGrid, CELL, mx, my, (other) => {
        if (other.brIdx === brIdx) return false;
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

      const slabTopA = za + 0.02, slabBotA = slabTopA - SLAB_THICK;
      const slabTopB = zb + 0.02, slabBotB = slabTopB - SLAB_THICK;
      pushBoxPrism(ax, ay, bx, by, oNeg, oPos, slabBotA, slabTopA, slabBotB, slabTopB, COL_SLAB, COL_SLAB, COL_SLAB_UNDERSIDE);

      // 2. 0.95 m parapets/guardrails outside road+sidewalk half-width, masked at junctions and twin bridges
      const pInner = fullHw + 0.04, pOuter = fullHw + 0.34;
      const deckTopA = za + 0.14, deckTopB = zb + 0.14;
      const midParaH = PARAPET_H * 0.72; // 0.684 m concrete parapet + 0.266 m top rail = 0.95 m
      const nSteps = Math.max(1, Math.ceil(len / 2.5));
      for (const sd of [-1, 1]) {
        const o0 = sd > 0 ? pInner : -pOuter;
        const o1 = sd > 0 ? pOuter : -pInner;
        const latOff = sd * (fullHw + 0.19);
        const ptOk = (t) => {
          const px = ax + (bx - ax) * t + nx * latOff;
          const py = ay + (by - ay) * t + ny * latOff;
          const pz = deckTopA + (deckTopB - deckTopA) * t;
          return !isParapetMasked(px, py, pz, brIdx, segIdx);
        };
        let runStart = -1;
        for (let k = 0; k <= nSteps; k++) {
          let ok = false;
          if (k < nSteps) {
            const t0 = k / nSteps, t1 = (k + 1) / nSteps;
            ok = ptOk(t0) && ptOk((t0 + t1) * 0.5) && ptOk(t1);
          }
          if (ok && runStart < 0) runStart = k;
          if (!ok && runStart >= 0) {
            const ts = runStart / nSteps, te = k / nSteps;
            if (!((ts > 0 || te < 1) && (te - ts) * len < 3.5)) {
              const rax = ax + (bx - ax) * ts, ray = ay + (by - ay) * ts;
              const rbx = ax + (bx - ax) * te, rby = ay + (by - ay) * te;
              const rza = deckTopA + (deckTopB - deckTopA) * ts;
              const rzb = deckTopA + (deckTopB - deckTopA) * te;
              pushBoxPrism(rax, ray, rbx, rby, o0, o1, rza - 0.06, rza + midParaH, rzb - 0.06, rzb + midParaH, COL_PARAPET, COL_PARAPET);
              pushBoxPrism(rax, ray, rbx, rby, o0 - 0.02, o1 + 0.02, rza + midParaH, rza + PARAPET_H, rzb + midParaH, rzb + PARAPET_H, COL_RAIL, COL_RAIL);
            }
            runStart = -1;
          }
        }
      }

      // 3. Piers every ~28 m on spans > 24 m extending down to ground0(x, y) - 2.0
      const segEnd = cumSpan + len;
      while (nextPierIdx < pierTargets.length && pierTargets[nextPierIdx] <= segEnd + 1e-6) {
        const s = pierTargets[nextPierIdx++];
        const t = clamp((s - cumSpan) / len, 0, 1);
        const px = ax + (bx - ax) * t, py = ay + (by - ay) * t;
        const deckZ = za + (zb - za) * t;
        const yBot = ground0(px, py) - 2.0;
        const yTop = deckZ + 0.02 - SLAB_THICK + 0.1;
        if (yTop > yBot + 0.2) {
          if (fullHw > 5.5) {
            const lat = fullHw * 0.52;
            pushPierColumn(px - nx * lat, py - ny * lat, tx, ty, 1.35, 1.35, yBot, yTop);
            pushPierColumn(px + nx * lat, py + ny * lat, tx, ty, 1.35, 1.35, yBot, yTop);
            // Pier cap beam clamped within [oNeg * 0.9, oPos * 0.9]
            const capAx = px - tx * 0.8, capAy = py - ty * 0.8, capBx = px + tx * 0.8, capBy = py + ty * 0.8;
            const capNeg = Math.max(oNeg * 0.9, -(fullHw * 0.82));
            const capPos = Math.min(oPos * 0.9, fullHw * 0.82);
            pushBoxPrism(capAx, capAy, capBx, capBy, capNeg, capPos, yTop - 0.65, yTop, yTop - 0.65, yTop, COL_SLAB, COL_PIER, COL_PIER_BASE);
          } else {
            pushPierColumn(px, py, tx, ty, 1.3, Math.min(fullHw * 1.15, 2.8), yBot, yTop);
          }
        }
      }
      cumSpan = segEnd;
    }
  }

  return {
    position: new Float32Array(pos),
    color: new Float32Array(col),
    index: (pos.length / 3 > 65535 ? Uint32Array : Uint16Array).from(idx),
  };
}
