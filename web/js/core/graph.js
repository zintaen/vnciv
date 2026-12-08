// The road graph both views drive on (world core; was ext/game/drive/roads.js, G5c). Pure, no DOM, no three.js.
// Built from a scene's `roads` rows ([cls, x0, y0, …], local metres, x east, y north; cls 0 motorway/trunk, 1 primary,
// 2 secondary, 3 tertiary, 4 residential/unclassified/living street, 5 pedestrian = not driven) and, optionally, the
// country layer's road lines (country.buildTile(...).lines with kind 1: attr 0 motorway, 1 trunk, 2 primary; pts X, Y, Z
// in the same local frame). Rules (stated, see docs/DATA_CONTRACTS.md "Role-play driving"):
// - nodes = row ends and vertices shared by two rows (rounded to 1 m); a row end within SNAP m of another row's vertex
//   or segment joins it there (T-junctions lost to the 3 m simplification); crossings without a shared vertex are
//   bridges/underpasses and do not connect; country lines inside the scene square are dropped and a scene road ending
//   at the square's edge is joined to the nearest country node within 60 m.
// - lanes per direction (an illustrative rule from the class; OSM lanes tags are not in the scene data): motorway, trunk
//   and primary 2, others 1; lane width LANE_W; driving on the right.
// - speed limits: Circular 38/2024/TT-BGTVT (Ministry of Transport, in force 1 Jan 2025): inside a scene (urban area,
//   "khu vực đông dân cư") 60 km/h on a dual carriageway, 50 on a two-way road; outside: cars 90 / 80, buses and
//   motorbikes 70 / 60; expressways 120. Dual = motorway/trunk/primary here (no dual tag in the data: a stated rule).
// - traffic lights (illustrative, no signal data): at nodes with 3+ roads where a secondary-or-bigger road meets or
//   crosses another one (both axes, split at 45° from the biggest road's heading); nodes within 35 m share one
//   controller (dual carriageways, big junctions); a 60 s cycle (25 s green, 3 s yellow, 2 s all red per axis),
//   offset by a hash of the group (with `at`, the graph's origin in a shared frame: of the group's first node there, so
//   two street tiles' graphs that both hold a junction give it the same phases); the axes from its biggest road (ties:
//   the heading nearest east, mod π).
import { allowed as canGo, forbidden } from "./roads.js";

export const LANE_W = 3.25; // m (illustrative)
export const SNAP = 3; // m
const KMH = 1 / 3.6;
export const LIMITS = { // km/h, Circular 38/2024/TT-BGTVT art. 6 tables 1–2 and art. 9 (fetched 2026-11-29 via luatvietnam.vn)
  urban: { dual: 60, single: 50 },
  rural: { car: { dual: 90, single: 80 }, bus: { dual: 70, single: 60 }, bike: { dual: 70, single: 60 } },
  expressway: 120,
};
export const LIGHT = { cycle: 60, green: 25, yellow: 3, red: 2 };
const GROUP = 35; // m: signalled nodes this close share one controller

const cell = (a, b) => (a + 50000) * 100000 + b + 50000; // numeric grid keys (no strings: GC)
const key = (x, y) => `${Math.round(x)},${Math.round(y)}`;
const hash = (n) => { let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** Speed limit (m/s) on an edge for a vehicle group ("bike" | "car" | "big"). */
export function limitOf(e, group = "car") {
  if (e.maxF || e.maxB) return (e.maxF || e.maxB) * KMH; // OSM maxspeed where mapped
  if (e.urban) return (e.dual ? LIMITS.urban.dual : LIMITS.urban.single) * KMH;
  if (e.expressway) return LIMITS.expressway * KMH;
  const t = LIMITS.rural[group === "big" ? "bus" : group === "bike" ? "bike" : "car"];
  return (e.dual ? t.dual : t.single) * KMH;
}

/**
 * → graph {nodes: [{x, y, e: [edge ids], light?: {offset, axis: Map(edge id → 0|1)}}], edges: [{id, a, b, pts
 * (Float64Array flat), cum (Float64Array), len, cls, lanes, urban, dual, expressway}], near(x, y, maxD), stats}.
 * Options: lines (country road lines), half (the scene's half_m; country lines inside are dropped).
 */
export function buildGraph(roads = [], { lines = [], half = Infinity, core = null, at = null } = {}) {
  const polys = []; // {cls, urban, expressway, p: [x, y, …]}
  if (!core) for (const r of roads) if (r[0] <= 4 && r.length >= 5) polys.push({ cls: r[0], urban: true, expressway: false, p: r.slice(1) });
  for (const l of lines) { // country roads outside the scene square, cut exactly at its edge
    if (l.kind !== 1) continue;
    let cur = [];
    const flush = () => { if (cur.length >= 4) polys.push({ cls: l.attr >= 2 ? 1 : 0, urban: false, expressway: l.attr === 0, p: cur }); cur = []; };
    const put = (x, y) => { if (cur.length < 2 || cur.at(-2) !== x || cur.at(-1) !== y) cur.push(x, y); };
    for (let i = 0; i + 5 < l.pts.length; i += 3) {
      const ax = l.pts[i], ay = l.pts[i + 1], bx = l.pts[i + 3], by = l.pts[i + 4], [t0, t1] = inside(ax, ay, bx, by, half);
      if (t0 >= t1) { put(ax, ay); put(bx, by); continue; } // all outside
      if (t0 > 0) { put(ax, ay); put(ax + (bx - ax) * t0, ay + (by - ay) * t0); }
      if (t0 > 0 || t1 < 1) flush();
      if (t1 < 1) { put(ax + (bx - ax) * t1, ay + (by - ay) * t1); put(bx, by); }
    }
    flush();
  }
  // snap row ends to another row's vertex (else its segment) within SNAP m
  const sg = segGrid(polys.map((o) => o.p));
  const inserts = new Map(); // poly index → [[segment index, x, y]]
  polys.forEach((o, pi) => {
    for (const vi of [0, o.p.length - 2]) {
      const x = o.p[vi], y = o.p[vi + 1];
      let vtx = null, seg = null, bv = SNAP, bs = SNAP;
      sg.each(x, y, SNAP, (pj, s) => {
        if (pj === pi) return;
        const q = polys[pj].p;
        for (const k of [s, s + 2]) { const d = Math.hypot(q[k] - x, q[k + 1] - y); if (d < bv) { bv = d; vtx = [q[k], q[k + 1]]; } }
        const ax = q[s], ay = q[s + 1], dx = q[s + 2] - ax, dy = q[s + 3] - ay, L = dx * dx + dy * dy || 1;
        const t = ((x - ax) * dx + (y - ay) * dy) / L;
        if (t <= 0 || t >= 1) return;
        const px = ax + dx * t, py = ay + dy * t, d = Math.hypot(px - x, py - y);
        if (d < bs) { bs = d; seg = [pj, s / 2, px, py]; }
      });
      if (vtx) { o.p[vi] = vtx[0]; o.p[vi + 1] = vtx[1]; }
      else if (seg) {
        o.p[vi] = seg[2]; o.p[vi + 1] = seg[3];
        (inserts.get(seg[0]) || inserts.set(seg[0], []).get(seg[0])).push([seg[1], seg[2], seg[3]]);
      }
    }
  });
  for (const [pi, list] of inserts) { // split points: last segment first, and on one segment the farthest first,
    const p = polys[pi].p, d = (s, x, y) => Math.hypot(x - p[2 * s], y - p[2 * s + 1]); // so indices stay valid and order holds
    list.sort((u, v) => v[0] - u[0] || d(...v) - d(...u));
    for (const [s, x, y] of list) p.splice(2 * s + 2, 0, x, y);
  }
  // count vertex uses → nodes
  const uses = new Map();
  for (const o of polys) for (let i = 0; i < o.p.length; i += 2) { const k = key(o.p[i], o.p[i + 1]); uses.set(k, (uses.get(k) || 0) + 1); }
  const nodes = [], nodeOf = new Map(), edges = [];
  if (core) { // the world core's OSM graph (core/roads.js decodeRoads(doc, DRIVABLE)): true junctions, no snapping
    for (const n of core.nodes) { const k = key(n.x, n.y); if (!nodeOf.has(k)) nodeOf.set(k, nodes.length); nodes.push({ x: n.x, y: n.y, e: [], ctrl: n.ctrl, cross: n.cross }); }
    for (const c of core.edges) {
      const cls = Math.min(4, c.cls), rule = cls <= 1 ? 2 : 1;
      const lanesF = c.oneway < 0 ? 0 : c.lanesF || rule, lanesB = c.oneway > 0 ? 0 : c.lanesB || rule;
      const e = { id: edges.length, a: c.a, b: c.b, pts: c.pts, cum: c.cum, len: c.len, cls, lanes: Math.max(lanesF, lanesB), lanesF, lanesB,
        oneway: c.oneway, urban: true, dual: cls <= 1, expressway: !!(c.flags & 512), maxF: c.maxF, maxB: c.maxB, name: c.name, ref: c.ref, layer: c.layer, flags: c.flags, osm: c.osm };
      edges.push(e); nodes[e.a].e.push(e.id); if (e.b !== e.a) nodes[e.b].e.push(e.id);
    }
  }
  const node = (x, y) => {
    const k = key(x, y);
    if (!nodeOf.has(k)) { nodeOf.set(k, nodes.length); nodes.push({ x: Math.round(x), y: Math.round(y), e: [] }); }
    return nodeOf.get(k);
  };
  const addEdge = (o, pts) => {
    const a = node(pts[0], pts[1]), b = node(pts.at(-2), pts.at(-1));
    const cum = new Float64Array(pts.length / 2);
    for (let i = 1; i < cum.length; i++) cum[i] = cum[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
    const len = cum.at(-1);
    if (len < 0.5 || (a === b && len < 5)) return;
    pts[0] = nodes[a].x; pts[1] = nodes[a].y; pts[pts.length - 2] = nodes[b].x; pts[pts.length - 1] = nodes[b].y;
    const lanes = o.cls <= 1 ? 2 : 1;
    const e = { id: edges.length, a, b, pts: Float64Array.from(pts), cum, len, cls: o.cls, lanes, lanesF: lanes, lanesB: lanes, oneway: 0, urban: o.urban, dual: o.cls <= 1, expressway: o.expressway };
    edges.push(e); nodes[a].e.push(e.id); if (b !== a) nodes[b].e.push(e.id);
  };
  for (const o of polys) {
    let cur = [o.p[0], o.p[1]];
    for (let i = 2; i < o.p.length; i += 2) {
      const x = o.p[i], y = o.p[i + 1];
      if (x === cur.at(-2) && y === cur.at(-1)) continue;
      cur.push(x, y);
      if (i === o.p.length - 2 || uses.get(key(x, y)) > 1) { if (cur.length >= 4) addEdge(o, cur); cur = [x, y]; }
    }
  }
  // scene roads ending at the square's edge → the nearest country node within 60 m
  if (Number.isFinite(half) && lines.length) {
    const rural = nodes.map((n, i) => i).filter((i) => nodes[i].e.some((id) => !edges[id].urban));
    nodes.forEach((n, i) => {
      if (n.e.length !== 1 || !edges[n.e[0]].urban || Math.max(Math.abs(n.x), Math.abs(n.y)) < half - 6) return;
      let best = -1, bd = 60;
      for (const j of rural) { const d = Math.hypot(nodes[j].x - n.x, nodes[j].y - n.y); if (d < bd) { bd = d; best = j; } }
      if (best < 0) return;
      const ce = edges[nodes[best].e.find((id) => !edges[id].urban)];
      addEdge({ cls: Math.min(ce.cls, edges[n.e[0]].cls), urban: false, expressway: false }, [n.x, n.y, nodes[best].x, nodes[best].y]);
    });
  }
  // traffic lights: candidate nodes, grouped when within GROUP m (a dual carriageway's or a big junction's several
  // nodes): one controller per group, the axes taken from the group's biggest road
  // with the core graph: OSM highway=traffic_signals nodes and the junctions within GROUP m of one (mapped lights);
  // without: the class rule above (illustrative)
  const osmSig = core ? nodes.map((n, i) => i).filter((i) => nodes[i].ctrl === "traffic_signals") : [];
  const cand = core
    ? nodes.map((n, i) => i).filter((i) => nodes[i].ctrl === "traffic_signals" || (nodes[i].e.length >= 3 && osmSig.some((j) => Math.abs(nodes[j].x - nodes[i].x) < GROUP && Math.abs(nodes[j].y - nodes[i].y) < GROUP)))
    : nodes.map((n, i) => i).filter((i) => nodes[i].e.length >= 3 && nodes[i].e.some((id) => edges[id].cls <= 2));
  const root = new Map(cand.map((i) => [i, i])), find = (i) => (root.get(i) === i ? i : find(root.get(i)));
  for (let u = 0; u < cand.length; u++) for (let v = u + 1; v < cand.length; v++) { // ponytail: O(k²) over candidates (≤ ~1,000)
    const p = nodes[cand[u]], q = nodes[cand[v]];
    if (Math.abs(p.x - q.x) < GROUP && Math.abs(p.y - q.y) < GROUP && Math.hypot(p.x - q.x, p.y - q.y) < GROUP) root.set(find(cand[u]), find(cand[v]));
  }
  const groups = new Map();
  for (const i of cand) { const r = find(i); (groups.get(r) || groups.set(r, []).get(r)).push(i); }
  let lights = 0, signals = 0;
  for (const [r, members] of groups) {
    let refE = null, refH = 0, refK = 0;
    for (const i of members) for (const id of nodes[i].e) {
      const h = outHeading(edges[id], i), k = ((h % Math.PI) + Math.PI) % Math.PI;
      if (!refE || edges[id].cls < refE.cls || (edges[id].cls === refE.cls && k < refK - 1e-6)) { refE = edges[id]; refH = h; refK = k; }
    }
    const axes = members.map((i) => new Map(nodes[i].e.map((id) => [id, Math.abs(Math.cos(outHeading(edges[id], i) - refH)) >= Math.SQRT1_2 ? 0 : 1])));
    const big = [0, 1].map((k) => members.some((i, m) => nodes[i].e.some((id) => axes[m].get(id) === k && edges[id].cls <= 2)));
    if (!core && (!big[0] || !big[1])) continue; // secondary or bigger on both axes, else no conflict worth a light
    let first = members[0];
    if (at) for (const i of members) if (nodes[i].x < nodes[first].x || (nodes[i].x === nodes[first].x && nodes[i].y < nodes[first].y)) first = i;
    const offset = (at ? hash(Math.imul(Math.round(nodes[first].x + at[0]), 73856093) ^ Math.imul(Math.round(nodes[first].y + at[1]), 19349663)) : hash(r * 7919 + 13)) * LIGHT.cycle;
    members.forEach((i, m) => { if (nodes[i].e.length >= 3 || nodes[i].ctrl === "traffic_signals") { nodes[i].light = { offset, axis: axes[m], group: r }; lights++; } });
    signals++;
  }
  const g = { nodes, edges, lights, signals, restr: core?.restr || null, mapped: !!core };
  g.near = nearIndex(g);
  g.stats = { nodes: nodes.length, edges: edges.length, lights, signals, km: edges.reduce((s, e) => s + e.len, 0) / 1000 };
  return g;
}

/** Liang–Barsky: the part [t0, t1] of segment a→b inside the square |x|, |y| < h (t0 ≥ t1: none). */
function inside(ax, ay, bx, by, h) {
  if (!Number.isFinite(h)) return [1, 0];
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay;
  for (const [p, q] of [[-dx, ax + h], [dx, h - ax], [-dy, ay + h], [dy, h - ay]]) {
    if (p === 0) { if (q < 0) return [1, 0]; continue; }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r);
  }
  return [t0, t1];
}

/** Heading (rad, atan2 dy dx) leaving node `n` along edge e. */
export function outHeading(e, n) {
  const p = e.pts, m = p.length;
  return e.a === n ? Math.atan2(p[3] - p[1], p[2] - p[0]) : Math.atan2(p[m - 3] - p[m - 1], p[m - 4] - p[m - 2]);
}

/** Point on edge e at distance s along the direction of travel (dir +1 a→b, −1 b→a), `off` m to the right of the
 * centre line → out [x, y, heading] (heading = direction of travel, rad, atan2). */
export function pointAt(e, s, dir = 1, off = 0, out = [0, 0, 0]) {
  const { pts, cum, len } = e;
  let d = Math.max(0, Math.min(len, dir > 0 ? s : len - s));
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= d) lo = m; else hi = m; }
  // an interior vertex within its rounding reach r: a quadratic Bézier from r before to r after it (corner cut, heading
  // and lane offset turning smoothly: no heading snap, no lane point swinging round the corner in one step)
  const v = d - cum[lo] < cum[hi] - d ? lo : hi, nv = cum.length - 1;
  if (v > 0 && v < nv) {
    const r = Math.min(ROUND_M, (cum[v] - cum[v - 1]) / 2, (cum[v + 1] - cum[v]) / 2);
    if (r > 0 && Math.abs(d - cum[v]) < r) {
      const u = (d - cum[v] + r) / (2 * r), px = pts[2 * v], py = pts[2 * v + 1];
      const ax = px + ((pts[2 * v - 2] - px) * r) / (cum[v] - cum[v - 1]), ay = py + ((pts[2 * v - 1] - py) * r) / (cum[v] - cum[v - 1]);
      const bx = px + ((pts[2 * v + 2] - px) * r) / (cum[v + 1] - cum[v]), by = py + ((pts[2 * v + 3] - py) * r) / (cum[v + 1] - cum[v]);
      const w0 = (1 - u) * (1 - u), w1 = 2 * u * (1 - u), w2 = u * u;
      let h = Math.atan2((1 - u) * (py - ay) + u * (by - py), (1 - u) * (px - ax) + u * (bx - px));
      if (dir < 0) h += Math.PI;
      out[0] = w0 * ax + w1 * px + w2 * bx + Math.sin(h) * off; out[1] = w0 * ay + w1 * py + w2 * by - Math.cos(h) * off; out[2] = h;
      return out;
    }
  }
  const f = (d - cum[lo]) / (cum[hi] - cum[lo] || 1), x0 = pts[2 * lo], y0 = pts[2 * lo + 1], x1 = pts[2 * hi], y1 = pts[2 * hi + 1];
  let h = Math.atan2(y1 - y0, x1 - x0);
  if (dir < 0) h += Math.PI;
  out[0] = x0 + (x1 - x0) * f + Math.sin(h) * off; out[1] = y0 + (y1 - y0) * f - Math.cos(h) * off; out[2] = h;
  return out;
}
/** m: how far before and after an interior vertex pointAt rounds the corner (at most half of either segment). */
export const ROUND_M = 6;
/** Lateral offset (m, right of the centre line) of lane i (0 = next to the centre line). */
export const laneOffset = (i) => (i + 0.5) * LANE_W;
/** Lanes of edge e in direction dir (+1 a→b), at least 1. */
export const lanesOf = (e, dir) => Math.max(1, (dir > 0 ? e.lanesF : e.lanesB) ?? e.lanes);
/** Lateral offset of lane i on edge e in direction dir: a one-way road's lanes are centred on its centre line. */
export const laneOff = (e, dir, i) => (i + 0.5) * LANE_W - (e.oneway ? (lanesOf(e, dir) * LANE_W) / 2 : 0);
export { canGo, forbidden };

/** A grid of segments over flat polylines: each(x, y, r, f(polyline index, flat index of the segment start)). Cells
 * are filled by stepping along each segment (not its bounding box: long diagonals stay cheap). */
function segGrid(list, C = 25) {
  const grid = new Map();
  list.forEach((p, li) => {
    for (let i = 0; i + 3 < p.length; i += 2) {
      const n = Math.ceil(Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]) / (C / 4)) + 1; // C/4 steps: a segment grazing a cell corner by more than ~C/8 is listed there
      let last = NaN;
      for (let k = 0; k <= n; k++) {
        const x = p[i] + ((p[i + 2] - p[i]) * k) / n, y = p[i + 1] + ((p[i + 3] - p[i + 1]) * k) / n, c = cell(Math.floor(x / C), Math.floor(y / C));
        if (c === last) continue;
        last = c;
        const l = grid.get(c);
        if (!l) grid.set(c, [li, i]); else if (l[l.length - 2] !== li || l[l.length - 1] !== i) l.push(li, i);
      }
    }
  });
  return {
    each(x, y, r, f) { // ponytail: a segment listed in several cells may be visited more than once; harmless for min searches
      for (let b = Math.floor((y - r) / C); b <= Math.floor((y + r) / C); b++) for (let a = Math.floor((x - r) / C); a <= Math.floor((x + r) / C); a++) {
        const l = grid.get(cell(a, b));
        if (l) for (let k = 0; k < l.length; k += 2) f(l[k], l[k + 1]);
      }
    },
  };
}

function nearIndex(g) {
  const sg = segGrid(g.edges.map((e) => e.pts));
  /** → {e, s (from a), d, side (+1 right of a→b), x, y} of the nearest centre line within maxD, or null. */
  return function near(x, y, maxD = 15) {
    let best = null, bd = maxD;
    sg.each(x, y, maxD, (id, i) => {
      const e = g.edges[id], p = e.pts;
      const ax = p[i], ay = p[i + 1], dx = p[i + 2] - ax, dy = p[i + 3] - ay, L = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)), px = ax + dx * t, py = ay + dy * t, d = Math.hypot(x - px, y - py);
      if (d < bd) { bd = d; best = { e, s: e.cum[i >> 1] + t * Math.sqrt(L), d, side: dx * (y - ay) - dy * (x - ax) < 0 ? 1 : -1, x: px, y: py }; }
    });
    return best;
  };
}

/** Light at node n for a vehicle arriving on edge id at time t (s) → "green" | "yellow" | "red" | null (no light). */
export function lightAt(g, n, edgeId, t) {
  const L = g.nodes[n].light;
  return L ? phaseAt(L.offset, L.axis.get(edgeId) ?? 0, t) : null;
}
/** The phase of axis ax (0 | 1) of a controller with this offset at time t (s) → "green" | "yellow" | "red". */
export function phaseAt(offset, ax, t) {
  const c = LIGHT.cycle / 2;
  const u = (((t + offset) % LIGHT.cycle) + LIGHT.cycle) % LIGHT.cycle - ax * c;
  const v = ((u % LIGHT.cycle) + LIGHT.cycle) % LIGHT.cycle;
  return v < LIGHT.green ? "green" : v < LIGHT.green + LIGHT.yellow ? "yellow" : "red";
}

/** Shortest route by time (len ÷ limit) from node `from` to node `to` → [{e, dir}] or null (A*, straight-line bound). */
export function route(g, from, to, group = "car") {
  const N = g.nodes, vmax = LIMITS.expressway * KMH, goal = N[to];
  const h = (i) => Math.hypot(N[i].x - goal.x, N[i].y - goal.y) / vmax;
  const best = new Float64Array(N.length).fill(Infinity), prev = new Int32Array(N.length).fill(-1), done = new Uint8Array(N.length);
  best[from] = 0;
  const open = [[h(from), from]]; // ponytail: array heap via sort-insert; a binary heap if routes get long
  while (open.length) {
    const [, i] = open.shift();
    if (done[i]) continue;
    done[i] = 1;
    if (i === to) break;
    for (const id of N[i].e) {
      const e = g.edges[id], j = e.a === i ? e.b : e.a, c = best[i] + e.len / limitOf(e, group);
      if (c < best[j]) {
        best[j] = c; prev[j] = id;
        const f = c + h(j);
        let lo = 0, hi = open.length;
        while (lo < hi) { const m = (lo + hi) >> 1; if (open[m][0] < f) lo = m + 1; else hi = m; }
        open.splice(lo, 0, [f, j]);
      }
    }
  }
  if (from !== to && prev[to] < 0) return null;
  const out = [];
  for (let i = to; i !== from;) { const e = g.edges[prev[i]], dir = e.b === i ? 1 : -1; out.push({ e, dir }); i = dir > 0 ? e.a : e.b; }
  return out.reverse();
}
