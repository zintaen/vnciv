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
// - speed limits: the sign standing there (core/law.js), else the mapped maxspeed, else Circular 38/2024/TT-BGTVT (in force
//   1 Jan 2025): inside a scene (urban area, "khu vực đông dân cư") 60 km/h on a one-way road of two lanes and more (a dual
//   road is mapped as two of them), 50 on a two-way road or one lane; outside: cars 90 / 80, buses and motorbikes 70 / 60;
//   expressways 120 (60 at least); mopeds 40. Without the mapped graph dual = motorway/trunk/primary (a stated rule).
// - traffic lights (illustrative, no signal data): at nodes with 3+ roads where a secondary-or-bigger road meets or
//   crosses another one (both axes, split at 45° from the biggest road's heading); nodes within 35 m, or joined by a road under 50 m, share one
//   controller (dual carriageways, big junctions); a 60 s cycle (25 s green, 3 s yellow, 2 s all red per axis),
//   offset by a hash of the group (with `at`, the graph's origin in a shared frame: of the group's first node there, so
//   two street tiles' graphs that both hold a junction give it the same phases); the axes from its biggest road (ties:
//   the heading nearest east, mod π).
import { allowed as canGo, forbidden } from "./roads.js";
import { signSpeed } from "./law.js";
import { edgeWidth, inRing, LANE_MIN, LANE_W, polyGrid, ringDist } from "./space.js";

export { LANE_W };
export const SNAP = 3; // m
const KMH = 1 / 3.6;
export const LIMITS = { // km/h, Circular 38/2024/TT-BGTVT art. 6 tables 1–2 and art. 9 (fetched 2026-11-29 via luatvietnam.vn)
  urban: { dual: 60, single: 50 },
  rural: { car: { dual: 90, single: 80 }, heavy: { dual: 80, single: 70 }, bus: { dual: 70, single: 60 }, bike: { dual: 70, single: 60 } },
  expressway: 120,
};
export const LIGHT = { cycle: 60, green: 25, yellow: 3, red: 2 };
const LINK = 50; // m: a road this short between two lights holds nobody
const GROUP = 35; // m: signalled nodes this close share one controller

const cell = (a, b) => (a + 50000) * 100000 + b + 50000; // numeric grid keys (no strings: GC)
const key = (x, y) => `${Math.round(x)},${Math.round(y)}`;
const hash = (n) => { let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** Speed limit (m/s) on an edge for a vehicle group ("bike" | "car" | "big"), in direction dir at s m along it: what the
 *  sign there says to this kind at this hour, else the mapped limit, else the circular's (lorries over 3.5 t and coaches: heavy; city buses and semi-trailers: the bus's). */
export function limitOf(e, group = "car", dir = e.oneway || 1, s = 0, kind = group, hour = null) {
  const v = e.law ? signSpeed(e, dir, s, kind, hour) : 0; if (v) return v;
  const m = (dir > 0 ? e.maxF : e.maxB) || e.maxF || e.maxB; if (m) return m * KMH; // OSM maxspeed where mapped
  if (e.urban) return (e.dual ? LIMITS.urban.dual : LIMITS.urban.single) * KMH;
  if (e.expressway) return LIMITS.expressway * KMH;
  const t = LIMITS.rural[group === "big" ? (kind === "boxtruck" || kind === "coach" ? "heavy" : "bus") : group === "bike" ? "bike" : "car"];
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
    for (const n of core.nodes) { const k = key(n.x, n.y); if (!nodeOf.has(k)) nodeOf.set(k, nodes.length); nodes.push({ x: n.x, y: n.y, e: [], ctrl: n.ctrl, cross: n.cross, near: n.near }); }
    for (const c of core.edges) {
      const cls = Math.min(4, c.cls), rule = cls <= 1 ? 2 : 1;
      const lanesF = c.oneway < 0 ? 0 : c.lanesF || rule, lanesB = c.oneway > 0 ? 0 : c.lanesB || rule;
      const e = { id: edges.length, a: c.a, b: c.b, pts: c.pts, cum: c.cum, len: c.len, cls, lanes: Math.max(lanesF, lanesB), lanesF, lanesB,
        oneway: c.oneway, urban: true, dual: !!c.oneway && Math.max(lanesF, lanesB) >= 2, expressway: !!(c.flags & 512), maxF: c.maxF, maxB: c.maxB, name: c.name, ref: c.ref, layer: c.layer, flags: c.flags, osm: c.osm, busy: c.busy, laneW: c.laneW };
      e.straight = c.straight; e.lineF = c.lineF || 0; e.lineB = c.lineB || 0; // (m before b and before a where the painted stop line lies, 0: none)
      e.onlyF = c.onlyF || 0; e.onlyB = c.onlyB || 0; // ([lanes, bits]: the lanes whose painted arrow lets nobody straight on)
      e.room = c.room || Infinity; // (m between the houses; under LEAST: closed to all, traffic.js may)
      fitLanes(e, Math.min(e.room < LEAST ? Infinity : e.room, c.laneW ? Infinity : edgeWidth(c)));
      const m = Math.max(e.lanesF, e.lanesB); // (more lanes one way than the other: those lie farther out on their side)
      if (!e.oneway && e.lanesF !== e.lanesB && e.room >= LEAST && e.room < 2 * m * laneW(e)) { const k = Math.max(1, Math.min(m, Math.floor(e.room / 2 / LANE_MIN))); e.lanesF = Math.min(e.lanesF, k); e.lanesB = Math.min(e.lanesB, k); e.lanes = Math.max(e.lanesF, e.lanesB); e.laneW = Math.min(laneW(e), e.room / 2 / e.lanes); }
      edges.push(e); nodes[e.a].e.push(e.id); if (e.b !== e.a) nodes[e.b].e.push(e.id);
    }
    narrowPairs(edges); keepApart(edges);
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
    const e = { id: edges.length, a, b, pts: Float64Array.from(pts), cum, len, cls: o.cls, lanes, lanesF: lanes, lanesB: lanes, oneway: 0, urban: o.urban, dual: o.cls <= 1, expressway: o.expressway, lineF: 0, lineB: 0 };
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
  // with the core graph: OSM highway=traffic_signals nodes and the junctions within 35 m of one (mapped lights);
  // without: the class rule above (illustrative)
  const osmSig = core ? nodes.map((n, i) => i).filter((i) => nodes[i].ctrl === "traffic_signals") : [];
  const cand = core
    ? nodes.map((n, i) => i).filter((i) => nodes[i].ctrl === "traffic_signals" || (nodes[i].e.length >= 3 && osmSig.some((j) => Math.abs(nodes[j].x - nodes[i].x) < 35 && Math.abs(nodes[j].y - nodes[i].y) < 35)))
    : nodes.map((n, i) => i).filter((i) => nodes[i].e.length >= 3 && nodes[i].e.some((id) => edges[id].cls <= 2));
  const root = new Map(cand.map((i) => [i, i])), find = (i) => (root.get(i) === i ? i : find(root.get(i)));
  for (let u = 0; u < cand.length; u++) for (let v = u + 1; v < cand.length; v++) { // ponytail: O(k²) over candidates (≤ ~1,000)
    const p = nodes[cand[u]], q = nodes[cand[v]];
    if (Math.abs(p.x - q.x) < GROUP && Math.abs(p.y - q.y) < GROUP && Math.hypot(p.x - q.x, p.y - q.y) < GROUP) root.set(find(cand[u]), find(cand[v]));
  }
  // and those a road shorter than LINK joins, plain nodes between them or not: nobody can wait there for the second light
  const lit = new Set(cand); if (core) for (const i of cand) {
    const todo = [[i, 0]], seen = new Set([i]);
    for (let [j, d] of todo) for (const id of nodes[j].e) { const e = edges[id], k = e.a === j ? e.b : e.a, l = d + e.len; if (l > LINK || seen.has(k)) continue; seen.add(k); if (lit.has(k)) root.set(find(i), find(k)); else todo.push([k, l]); }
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
    // the two phases part the ways in as well as they can: the biggest road's own direction, unless that puts ways that cross into one phase (Hàm Nghi and Nam Kỳ Khởi Nghĩa, TP.HCM: a slanted slip road was the biggest) and another one doesn't
    const inn = members.flatMap((i) => nodes[i].e.flatMap((id) => { const e = edges[id], o = e.a === i ? e.b : e.a; return members.includes(o) || (e.oneway && e.oneway !== (e.b === i ? 1 : -1)) ? [] : [[outHeading(e, i), 6 - Math.min(5, e.cls)]]; }));
    const crossed = (H) => { const ax = inn.map(([h]) => Math.abs(Math.cos(h - H)) >= Math.SQRT1_2); let c = 0; inn.forEach(([h, w], i) => { for (let j = 0; j < i; j++) if (ax[j] === ax[i]) { const x = Math.abs(Math.sin(h - inn[j][0])); if (x > 0.7) c += x * w * inn[j][1]; } }); return c; };
    let least = crossed(refH); if (least) for (let k = 0, H0 = refH; k < 18; k++) { const c = crossed(H0 + k * Math.PI / 36); if (c < least - 0.5) { least = c; refH = H0 + k * Math.PI / 36; } }
    const axes = members.map((i) => new Map(nodes[i].e.map((id) => [id, Math.abs(Math.cos(outHeading(edges[id], i) - refH)) >= Math.SQRT1_2 ? 0 : 1])));
    const big = [0, 1].map((k) => members.some((i, m) => nodes[i].e.some((id) => axes[m].get(id) === k && edges[id].cls <= 2)));
    if (!core && (!big[0] || !big[1])) continue; // secondary or bigger on both axes, else no conflict worth a light
    let first = members[0];
    if (at) for (const i of members) if (nodes[i].x < nodes[first].x || (nodes[i].x === nodes[first].x && nodes[i].y < nodes[first].y)) first = i;
    const offset = (at ? hash(Math.imul(Math.round(nodes[first].x + at[0]), 73856093) ^ Math.imul(Math.round(nodes[first].y + at[1]), 19349663)) : hash(r * 7919 + 13)) * LIGHT.cycle;
    members.forEach((i, m) => { if (nodes[i].e.length >= 3 || nodes[i].ctrl === "traffic_signals") { nodes[i].light = { offset, axis: axes[m], group: r }; lights++; } });
    signals++;
  }
  // zone: the signalled junction a node lies in: its own light's, or a plain node's between two lights of one junction (no stop line there)
  nodes.forEach((o, i) => {
    if (!o.light) return; o.zone = o.light.group;
    const /** @type {[number, number, number[]][]} */ todo = [[i, 0, []]], seen = new Set([i]);
    for (const [j, d, way] of todo) for (const id of nodes[j].e) { const e = edges[id], k = e.a === j ? e.b : e.a, l = d + e.len; if (l > LINK || seen.has(k)) continue; seen.add(k); if (!nodes[k].light) todo.push([k, l, [...way, k]]); else if (nodes[k].light.group === o.zone) for (const m of way) nodes[m].zone = o.zone; }
  });
  const g = { nodes, edges, lights, signals, restr: core?.restr || null, mapped: !!core, half: core?.doc?.half_m ?? half, people: core?.doc?.people || 0 };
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
  if (!e.skew) return onLine(e, s, dir, off, out);
  let w = 0, k = 0; const [wa, da, wb, db] = e.skew, d = Math.max(0, Math.min(e.len, dir > 0 ? s : e.len - s)); // (beside its line at a fork: narrowPairs)
  if (d < da) { w += wa * (1 - d / da); k -= wa / da; }
  if (e.len - d < db) { w += wb * (1 - (e.len - d) / db); k += wb / db; }
  onLine(e, s, dir, off + w * dir * e.oneway, out); out[2] -= Math.atan(k * e.oneway); return out; // (k: m to the right of its way per m along the line, the same either way it is read)
}
function onLine(e, s, dir, off, out) {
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
/** A lane's width on edge e: narrower where cars stand along both kerbs (the road file's, ext/game/measured/frame.js measureRoads). */
export const laneW = (e) => e.laneW || LANE_W;
/** The lanes of edge e in a road W m wide (kerb to kerb, core/space.js edgeWidth, or what the houses leave: tools/lane_room.mjs): narrower ones, not under
 *  LANE_MIN; then fewer; where a road for both ways has no room for two, `shared`: one strip W m wide, vehicles that cannot pass each other wait at its
 *  ends (traffic.js). Under CAR_ROOM no cars. */
export const CAR_ROOM = 2.2, LEAST = 0.8; // (LEAST: a motorbike)
/** On a `shared` strip nobody drives faster (m/s): the law says to slow down on a narrow road (36/2024/QH15 art. 12(3)d), the number is ours. */
export const NARROW_V = 20 / 3.6;
export function fitLanes(e, W) {
  const n = lanesOf(e, 1) * +(e.oneway >= 0) + lanesOf(e, -1) * +(e.oneway <= 0); if (!e.oneway && n === 2 && laneW(e) < LANE_MIN) e.shared = true; /* (measured so, between cars parked along both kerbs) */ if (n * laneW(e) <= W + 0.05) return;
  if (W < CAR_ROOM) e.flags |= 128;
  if (W / n >= LANE_MIN) { e.laneW = W / n; return; }
  if (!e.oneway && W < 2 * LANE_MIN) { e.lanes = e.lanesF = e.lanesB = 1; e.laneW = W / 2; e.shared = true; return; }
  const k = Math.max(1, Math.floor((W / (e.oneway ? 1 : 2)) / LANE_MIN)); e.lanes = k; if (e.oneway >= 0) e.lanesF = k; if (e.oneway <= 0) e.lanesB = k; e.laneW = Math.min(laneW(e), W / (e.oneway ? k : 2 * k));
}
/** How wide (m) the lanes of a road file's edge lie about its line: more than it is wide where one way has more of them than the other. */
function spread(e) {
  const k = e.cls <= 1 ? 2 : 1, F = e.oneway < 0 ? 0 : e.lanesF || k, B = e.oneway > 0 ? 0 : e.lanesB || k, w = edgeWidth(e);
  return Math.max(w, (e.oneway ? F + B : 2 * Math.max(F, B)) * (e.laneW || Math.min(LANE_W, w / (F + B))));
}
/** What the houses leave the traffic of a road file (core: decodeRoads; H: footprints [_, _, x0, y0, …]) → {room: {edge's place in the file (row): dm}, only where it is less than the
 *  street is wide: twice the way from its middle, as it is driven, to the nearest house, at its narrowest place, less WALL each side (1: nobody passes); near: {node: dm to the nearest house},
 *  under NEAR: turns there keep off the corner (traffic.js cornerOf); straight: [rows] whose lanes may not swing out beside their line at a fork (narrowPairs): a house is there}.
 * Not for ways under something, nor for what a bridge passes over. */
export const NEAR = 10, WALL = 0.25; // m
export function roomsBy(core, H, open = []) {
  const { edges, nodes } = core;
  const walls = polyGrid(H, 2), room = {}, near = {}, at = [0, 0, 0], to = (x, y, d) => { walls.each(x - d, y - d, x + d, y + d, (k) => { d = inRing(H[k], x, y, 2) ? 0 : Math.min(d, ringDist(H[k], x, y, 2)); }); return d; };
  const over = (e) => e.flags & 8 || e.layer > 0, ground = new Set(edges.flatMap((e) => (over(e) || e.layer < 0 ? [] : [e.a, e.b])));
  for (const e of edges) {
    if (e.layer < 0 || open.includes(e.osm)) continue;
    const lo = over(e) ? (ground.has(e.a) ? 10 : 0) : Infinity, hi = ground.has(e.b) ? e.len - 10 : Infinity; // (a bridge: its ends on the ground, 10 m)
    const full = Math.max(2.8, spread(e)); let d = full / 2 + WALL; // (2.8: the widest body and its margin, on a street said to be narrower too)
    for (let s = 0; s < e.len + 0.5 && d > 0; s += 0.5) if (s < lo || s > hi) { pointAt(e, s, 1, 0, at); d = to(at[0], at[1], d); }
    const w = 2 * (d - WALL); if (w < full - 0.01) room[e.row] = w < LEAST ? 1 : Math.floor(w * 10);
    for (const n of [e.a, e.b]) if (ground.has(n) && !(n in near)) { const m = to(nodes[n].x, nodes[n].y, NEAR); near[n] = m < NEAR ? Math.floor(m * 10) : 0; }
  }
  for (const n in near) if (!near[n]) delete near[n];
  const straight = []; if (edges.some((e) => e.oneway)) for (const e of buildGraph([], { core: { ...core, edges: edges.map((e) => ({ ...e, room: (room[e.row] || 0) / 10 })) } }).edges) if (e.skew && !(e.layer < 0) && !open.includes(e.osm)) {
    const n = lanesOf(e, e.oneway), w = laneW(e), b = Math.min(1.25, w / 2 - 0.05);
    for (let s = 0.5; s < e.len; s++) if ([0, n - 1].some((l) => { pointAt(e, s, e.oneway, (l + 0.5 - n / 2) * w, at); return to(at[0], at[1], b) < b; })) { straight.push(edges[e.id].row); break; }
  }
  return { room, near, straight };
}
/** The road file doc with its long two-way edges cut where the houses leave no room for two to pass: the strip (`shared`) is then that place and a little before
 *  and after it, not the whole edge (a house 2.5 m from the middle of a trunk road held its 789 m to one vehicle at a time). core, H, room: as for roomsBy.
 *  The first piece keeps its place in the file; a turn ban goes to the piece at its node, a sign to the piece nearest it. Not where nobody passes at all. */
const BEFORE = 6, HOLD = 40; // m: the strip begins so far before the house; a piece shorter than HOLD between strips, or before one, stays with it: nobody could wait there
export function cutNarrow(doc, core, H, room) {
  const walls = polyGrid(H, 2), at = [0, 0, 0], need = LANE_MIN + WALL, out = { ...doc, nodes: doc.nodes.slice(), edges: doc.edges.slice() }, parts = new Map();
  const tight = (x, y) => { let hit = false; walls.each(x - need, y - need, x + need, y + need, (k) => { hit ||= inRing(H[k], x, y, 2) || ringDist(H[k], x, y, 2) < need; }); return hit; };
  for (const e of core.edges) {
    const r = (room[e.row] || Infinity) / 10; if (e.oneway || e.cls > 4 || e.layer || e.flags & 24 || r < LEAST || r >= 2 * LANE_MIN || e.len < 2 * HOLD || edgeWidth(e) < 2 * LANE_MIN || e.laneW && e.laneW < LANE_MIN) continue; // (else one at a time all along anyway)
    const S = []; for (let s = 0; s < e.len + 0.5; s += 0.5) { pointAt(e, s, 1, 0, at); if (!tight(at[0], at[1])) continue; const u = S.at(-1), a = s - BEFORE < HOLD ? 0 : s - BEFORE, b = e.len - s - BEFORE < HOLD ? e.len : s + BEFORE; if (u && a - u[1] < HOLD) u[1] = b; else S.push([a, b]); }
    const cuts = S.flat().filter((s) => s > 0 && s < e.len); if (!cuts.length) continue;
    const row = doc.edges[e.row], ps = []; let from = row[0], s0 = 0;
    for (const s of [...cuts, e.len]) {
      const q = [from, row[1], row[2]]; for (let i = 1; i < e.cum.length - 1; i++) if (e.cum[i] > s0 + 0.05 && e.cum[i] < s - 0.05) q.push(e.pts[2 * i], e.pts[2 * i + 1]);
      if (s < e.len) { let i = 1; while (e.cum[i] < s) i++; const f = (s - e.cum[i - 1]) / (e.cum[i] - e.cum[i - 1]); q[1] = from = out.nodes.push(...[0, 1].map((k) => Math.round((e.pts[2 * i - 2 + k] * (1 - f) + e.pts[2 * i + k] * f) * 100) / 100)) / 2 - 1; }
      ps.push(ps.length ? out.edges.push(q) - 1 : (out.edges[e.row] = q, e.row)); s0 = s;
    }
    parts.set(e.row, ps);
  }
  if (!parts.size) return doc; out.parts = Object.fromEntries(parts); // (core/profile.js toldHeights: its heights are told for the whole edge)
  const end = (k, n) => { const ps = parts.get(k); return ps && doc.edges[k][1] === n ? ps.at(-1) : k; };
  out.restrictions = (doc.restrictions || []).map(([f, n, t, ...q]) => [end(f, n), n, end(t, n), ...q]);
  const off = (k, x, y) => { const q = out.edges[k], p = [...q.slice(3), ...out.nodes.slice(2 * q[1], 2 * q[1] + 2)]; let d = Infinity; for (let i = 0, a = out.nodes[2 * q[0]], b = out.nodes[2 * q[0] + 1]; i < p.length; a = p[i++], b = p[i++]) { const u = p[i] - a, v = p[i + 1] - b, f = Math.max(0, Math.min(1, ((x - a) * u + (y - b) * v) / (u * u + v * v || 1))); d = Math.min(d, Math.hypot(a + u * f - x, b + v * f - y)); } return d; };
  out.signs = (doc.signs || []).map((q) => (parts.has(q[4]) ? q.with(4, parts.get(q[4]).reduce((m, k) => (off(k, q[1], q[2]) < off(m, q[1], q[2]) ? k : m))) : q));
  return out;
}
/** The two carriageways of one road drawn nearer to each other than their lanes are wide together: lanes as narrow as the room between them
 *  asks, not under LANE_MIN (else vehicles of the two ways met head on in the inner lanes). Looked at every 4 m, not in the 12 m at
 *  an end, where the two may join. Where even LANE_MIN is too much, fewer lanes: the count in the data is wrong there, or the two lines are.
 *  A road that forks into its two halves: the lines part from one point, so the lanes start beside them, right of the middle as before the fork, and
 *  come over to their line where the two have parted (e.skew, pointAt), up to FORK m on. (Cut to one lane for all that way, three lanes and a whole
 *  roundabout queued behind it: Hạ Long, Lê Thánh Tông.) */
const FORK = 60;
export function narrowPairs(edges) {
  const C = 30, grid = new Map(), tight = new Map(), ends = new Map(), key = (x, y) => Math.floor(x / C) * 65536 + Math.floor(y / C), all = [];
  for (const e of edges) for (const n of [e.a, e.b]) if (n !== undefined) ends.set(n, (ends.get(n) || 0) + 1);
  for (const e of edges) if (e.oneway) for (let i = 0, s = 0, p = e.pts; i + 3 < p.length; i += 2) {
    const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], L = Math.hypot(dx, dy); if (L < 0.5) continue;
    for (let t = L < 8 ? L / 2 : 1; t < L; t += 4) { /* (a piece of 5 m by its middle: looked at only at its ends it kept its full width, and two stood nose to nose there for good) */ const q = { e, x: p[i] + (dx * t) / L, y: p[i + 1] + (dy * t) / L, c: (dx / L) * e.oneway, s: (dy / L) * e.oneway, end: (s + t < e.len / 2 ? ends.get(e.a) : ends.get(e.b)) !== 2 /* (where the road merely goes on in the next piece it is measured to its very end: Điện Biên Phủ, Hà Nội, the two halves lay 1.8 m on each other there and riders stood nose to nose) */ && Math.min(s + t, e.len - s - t) < Math.min(12, e.len / 3), d: s + t }; all.push(q); const k = key(q.x, q.y); (grid.get(k) || grid.set(k, []).get(k)).push(q); }
    s += L;
  }
  const half = (e) => (lanesOf(e, e.oneway) * laneW(e)) / 2, right = (q) => { const k = q.e.skew; return k ? k[0] * Math.max(0, 1 - q.d / k[1]) + k[2] * Math.max(0, 1 - (q.e.len - q.d) / k[3]) : 0; };
  const forks = new Map(); // "edge|end" → [e, end (0 a, 2 b), m to where they have parted]
  for (const fork of [true, false]) { for (const q of all) {
    if (q.end) continue; const n = lanesOf(q.e, q.e.oneway);
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const r of grid.get(key(q.x + i * C, q.y + j * C)) || []) {
      if (r.e === q.e || r.e.layer !== q.e.layer || r.c * q.c + r.s * q.s > -0.95) continue;
      const dx = r.x - q.x, dy = r.y - q.y, off = dy * q.c - dx * q.s; if (off < 1 || Math.abs(dx * q.c + dy * q.s) > 2.1) continue; // (off: that one's line is so far to the left of this one's)
      if (fork) { // (two halves from one point, q.e.a or q.e.b)
        const at = q.e.a === undefined ? null : q.e.a === r.e.a || q.e.a === r.e.b ? q.e.a : q.e.b === r.e.a || q.e.b === r.e.b ? q.e.b : null; if (at == null || off >= half(q.e) + half(r.e)) continue;
        for (const u of [q, r]) { const end = u.e.a === at ? 0 : 2, k = `${u.e.id}|${end}`, D = (end ? u.e.len - u.d : u.d) + 4, f = forks.get(k); if (!f || f[2] < D) forks.set(k, [u.e, end, D]); }
        continue;
      }
      const w = (2 * (off + right(q) + right(r))) / (n + lanesOf(r.e, r.e.oneway)); if (w < laneW(q.e)) q.e.laneW = Math.max(LANE_MIN, w);
      if (w < (tight.get(q.e) ?? LANE_MIN)) tight.set(q.e, w);
    }
  }
  if (fork) for (const [e, end, D] of forks.values()) if (D <= FORK && !e.straight) { e.skew ||= [0, 1, 0, 1]; e.skew[end] = half(e); e.skew[end + 1] = Math.min(D, e.len); } }
  for (const [e, w] of tight) { const n = Math.max(1, Math.floor((lanesOf(e, e.oneway) * w) / LANE_MIN + 0.05)); e.lanes = n; if (e.oneway > 0) e.lanesF = n; else e.lanesB = n; } // (not even so: fewer lanes)
}
/** Streets that run beside each other so near that their lanes lie on each other (a slip road or a side street and its main road, one level): narrower lanes, not under LANE_MIN; then the
 *  smaller one has fewer; then the bigger one, unless the smaller is a two-way street; and where nothing fits, the lines are wrong and nobody drives the smaller one. Each pair of which
 *  one is one-way at least, looked at every 4 m, not in the 12 m at an end nor in the FORK m from a node they share. */
export function keepApart(edges) {
  const C = 30, grid = new Map(), key = (i, j) => i * 65536 + j, pairs = new Map(), at = [0, 0, 0], open = edges.filter((e) => !(e.room < LEAST));
  const walk = (e, f) => { for (let s = 12; s < e.len - 12; s += 4) { onLine(e, s, 1, 0, at); f(at[0], at[1], Math.cos(at[2]), Math.sin(at[2]), s, Math.floor(at[0] / C), Math.floor(at[1] / C)); } };
  for (const e of open) if (e.oneway) walk(e, (x, y, c, n, s, i, j) => { const q = { e, x, y, c, n, s }; for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) { const k = key(i + u, j + v); (grid.get(k) || grid.set(k, []).get(k)).push(q); } });
  const nearShared = (e, s, f) => (s < FORK && (e.a === f.a || e.a === f.b)) || (e.len - s < FORK && (e.b === f.a || e.b === f.b));
  if (grid.size) for (const e of open) walk(e, (x, y, c, n, s, i, j) => { for (const q of grid.get(key(i, j)) || []) {
    if (q.e === e || q.e.layer !== e.layer || (e.oneway && q.e.id < e.id)) continue; const cc = q.c * c + q.n * n; if (Math.abs(cc) < 0.95) continue;
    const dx = q.x - x, dy = q.y - y; if (Math.abs(dx * c + dy * n) > 2.1 || nearShared(e, s, q.e)) continue;
    const off = dy * c - dx * n, k = `${e.id}|${q.e.id}|${off > 0}`, P = pairs.get(k); if (P) { P.n++; P.off = Math.min(P.off, Math.abs(off)); } else pairs.set(k, { e, f: q.e, n: 1, off: Math.abs(off), d: off > 0 ? -1 : 1 }); // (d: the way of e whose lanes lie on that side, were it two-way)
  } });
  const n = (e, d) => (e.oneway ? lanesOf(e, e.oneway) / 2 : e.shared ? 1 : lanesOf(e, d)), fewer = (e, room, d) => { while (e.lanes > 1 && n(e, d) * laneW(e) > room + 0.01) { e.lanes--; e.lanesF = Math.min(e.lanesF, e.lanes); e.lanesB = Math.min(e.lanesB, e.lanes); } };
  for (const { e, f, n: m, off, d } of pairs.values()) {
    const lap = () => n(e, d) * laneW(e) + n(f) * laneW(f) - off; if (m < 2 || lap() < 0.3 || e.room < LEAST || f.room < LEAST) continue;
    const w = Math.max(LANE_MIN, off / (n(e, d) + n(f))); for (const q of [e, f]) if (!q.shared && laneW(q) > w) q.laneW = w; if (lap() < 0.3) continue;
    const [low, high, dl, dh] = e.cls > f.cls || (e.cls === f.cls && !e.oneway) || (e.cls === f.cls && e.lanes < f.lanes) ? [e, f, d] : [f, e, 1, d];
    fewer(low, off - n(high, dh) * laneW(high), dl); if (lap() < 0.3) continue;
    if (low.oneway && off >= LANE_MIN - 0.3) { fewer(high, off - n(low, dl) * laneW(low), dh); if (lap() < 0.3) continue; }
    low.room = 0.1;
  }
}
/** Lateral offset of lane i on edge e in direction dir: a one-way road's lanes are centred on its centre line; on a shared strip a car keeps as far right as it fits. */
export const laneOff = (e, dir, i) => e.shared ? Math.max(0, laneW(e) - 1.05) : (i + 0.5) * laneW(e) - (e.oneway ? (lanesOf(e, dir) * laneW(e)) / 2 : 0);
/** The lane of e (going dir) that one from lane l comes into: the same one, or the nearest that is not shut (e.shut: {1: [lanes], "-1": [lanes]}, a wall
 *  of the data stands in it; the role-play's, ext/game/drive/lanewalls.js; nowhere else set). */
export const openLane = (e, dir, l) => { const n = lanesOf(e, dir); l = Math.min(l, n - 1); const no = e.shut?.[dir]; if (no?.includes(l)) for (let k = 1; k < n; k++) for (const q of [l + k, l - k]) if (q >= 0 && q < n && !no.includes(q)) return q; return l; };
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
  /** → {e, i (the segment's start in e.pts), s (from a), d, side (+1 right of a→b), x, y} of the nearest centre line within maxD, or null. */
  return function near(x, y, maxD = 15, fit = null) { // (fit(e, dx, dy of the segment): only such ones)
    let best = null, bd = maxD;
    sg.each(x, y, maxD, (id, i) => {
      const e = g.edges[id], p = e.pts;
      const ax = p[i], ay = p[i + 1], dx = p[i + 2] - ax, dy = p[i + 3] - ay, L = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)), px = ax + dx * t, py = ay + dy * t, d = Math.hypot(x - px, y - py);
      if (d < bd && (!fit || fit(e, dx, dy))) { bd = d; best = { e, i, s: e.cum[i >> 1] + t * Math.sqrt(L), d, side: dx * (y - ay) - dy * (x - ax) < 0 ? 1 : -1, x: px, y: py }; }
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
