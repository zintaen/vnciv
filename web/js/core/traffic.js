// Role-play driving (G5c): traffic agents on the road graph (roads.js). Pure, no DOM, no three.js; deterministic for a
// seed and a sequence of step() calls. Agents only ever stand on a lane of an edge (never off the road): position =
// roads.pointAt(edge, s, dir, laneOffset). Illustrative behaviour, not traffic data:
// - car following: the Intelligent Driver Model (Treiber et al. 2000) behind the next agent in the lane (or on the edge
//   the agent turns into), behind obstacles (the player's vehicle) and in front of a stop line;
// - lanes: a vehicle keeps a lateral offset `off` (m right of the centre line) that slides toward its lane's
//   (LAT m/s), so a lane change takes a second or two; cars and buses change lane on multi-lane edges when the next
//   lane ahead is clearly freer and the gaps ahead and behind there are safe (an incentive rule, MOBIL-like); motorbikes
//   stuck behind a slow car or bus filter between it and the next lane inward (off −1.55 m in their lane) and come
//   back when free. Leaders are whoever is ahead and overlaps sideways (own and next lanes), so a filtering bike and the
//   car beside it never follow each other;
// - junctions (3+ roads): a vehicle crosses its stop line (stopLine) only with a reservation of the node for its path
//   (stop line → node → the out edge's box exit), granted when the light allows, no reserved path within half the two
//   widths + 0.5 m crosses it (the same approach lane follows on), and the exit lane has room for the whole vehicle
//   past the box (never blocking the box: no gridlock inside a junction); a reservation ends when the rear leaves the
//   box. Nodes joined by an edge too short to wait on between their boxes form a cluster reserved all at once (up to 8
//   nodes; the ways on are planned then), cleared without stopping at its inner lines. Through a node a vehicle follows
//   a cubic turn path (CURVE m either side). One that waited REROUTE s at a line that is not red picks another way on.
//   Nobody is ever removed from the traffic but at the map's edge. Lights: red stops; yellow stops a vehicle that can stop comfortably before the line (v² / 2b), the others go
//   on (committed, `go`), and a committed one that can stop comfortably by red stops. Without a light the give-way rule
//   of Law 36/2024/QH15 art. 22 (consolidated text 55/VBHN-VPQH, incl. Law 118/2025/QH15, which leaves art. 22
//   unchanged): (1) the branch road gives way to the main road (OSM has no priority-road signs: the bigger class
//   stands for the main road, a stated rule), (2) else to vehicles coming from the right, (3) at a roundabout to those
//   coming from the left (already in the ring); when every conflicting approach is standing still (the right-hand rule
//   in a circle), the longest wait goes. Turning (art. 15(2)–(3)): from PREP m out a vehicle moves lane by lane toward
//   the inner lane for a left turn, the kerb lane for a right one; at a light a left-turner gives way to oncoming
//   traffic going straight on or right. No body ever moves into another (boxesOverlap at where the move ends: the last
//   guard); bodies on different layers (a bridge over a street, a ramp) meet only within 15 m of a node they share. Turns are picked at random with
//   straight-ish and bigger roads likelier, a U-turn only at a dead end;
// - spawn / despawn: kept at `max` within `radius` of the focus (the player); new agents appear in the outer ring
//   (0.55–1 × radius) fading in over FADE s, agents past the radius fade out, then go: nothing pops;
// - kinds by the street mix (street/mix.js mixFor: sourced shares where an open source exists; bodies the catalog's, VEH
//   lenM / wM; a coach or a container truck, placed by the catalog near highways only, starts on a trunk road and keeps
//   to it where it can: VEH major), speeds by the edge's
//   limit (roads.limitOf: Circular 38/2024) × the kind's relative speed, at most its catalog top speed (VEH vmax), × a
//   driver factor 0.85–1.0.
import { pointAt, laneOff, lanesOf, LANE_W, canGo, forbidden, lightAt, limitOf, outHeading } from "./graph.js";
import { VEH, mixFor, pick } from "../ext/street/mix.js";
import { rng } from "./util.js";
import { segSeg } from "./space.js";
import { createPass } from "./pass.js";

export const FADE = 1; // s
/** m: how far from a node two ways on different layers (a ground road and a ramp up to a flyover) still carry bodies
 *  at one height: a body's clearance (2 m) over a ramp's steepest usual grade (8 %); 15 m let a motorbike on the ground
 *  way drive into one standing on the ramp 15.1 m out (loop 2D, Đà Nẵng's Lê Duẩn). */
export const LAYER_MEET_M = 25;
/** Can bodies on edges e and f meet at (x, y)? Same layer, or near a node they share (LAYER_MEET_M). */
export function layersMeet(g, e, f, x, y) {
  if ((e.layer || 0) === (f.layer || 0)) return true;
  for (const n of [e.a, e.b]) if ((n === f.a || n === f.b) && Math.hypot(g.nodes[n].x - x, g.nodes[n].y - y) < LAYER_MEET_M) return true;
  return false;
}
const TAIL_GAP = 0.5; // m: the least body gap to the out lane's tail a vehicle enters with
const GAP = 0.1; // m: the margin each body keeps (boxes shrunk by less than the validator's 0.15 m tolerance)

/** Do two oriented bodies {x, y, h (heading), len, w} overlap, each shrunk by tol (separating axis test)? */
export function boxesOverlap(a, b, tol = 0.15) {
  const dx = b.x - a.x, dy = b.y - a.y, R = (a.len + a.w + b.len + b.w) / 2; // (half-diagonals ≤ (len + w) / 2)
  if (dx * dx + dy * dy > R * R) return false;
  const A0 = a.len / 2 - tol, A1 = a.w / 2 - tol, B0 = b.len / 2 - tol, B1 = b.w / 2 - tol;
  const ca = Math.cos(a.h), sa = Math.sin(a.h), cb = Math.cos(b.h), sb = Math.sin(b.h);
  for (let k = 0; k < 4; k++) {
    const ux = k === 0 ? ca : k === 1 ? -sa : k === 2 ? cb : -sb, uy = k === 0 ? sa : k === 1 ? ca : k === 2 ? sb : cb;
    const ra = Math.abs(ca * ux + sa * uy) * A0 + Math.abs(-sa * ux + ca * uy) * A1, rb = Math.abs(cb * ux + sb * uy) * B0 + Math.abs(-sb * ux + cb * uy) * B1;
    if (Math.abs(dx * ux + dy * uy) > ra + rb) return false;
  }
  return true;
}
const IDM = { bike: { a: 2.5, b: 3, s0: 1.2, T: 0.8 }, car: { a: 1.8, b: 3, s0: 2, T: 1.2 }, big: { a: 1, b: 2.5, s0: 2.5, T: 1.5 } };
const STOP = 5, MERGE = 20, CURVE = 6; // m before the node: the stop line, at least, and at most for a sharp merge (stopLine); a turn curve's reach either side
const LAT = { bike: 1.5, car: 1, big: 0.7 }; // m/s sideways (lane changes, filtering)
const FILTER = -1.55; // m: a filtering motorbike's offset inside its lane (toward the next lane inward)
const RETRY = 1; // s: a vehicle refused the junction asks again after this long
const REROUTE = 15; // s: waiting that long at a stop line for the junction, a vehicle picks another way on
const PREP = 120; // m: a vehicle picks its way on this far before the node (and its lane for a turn)
const TURN = 0.5; // rad: a turn sharper than this is a left (+) or right (−) turn (lanes, giving way)
const LOOK = 3; // s: a vehicle asks for the junction this far (by time) before its stop line (+ 8 m)

/** The stop line of node n (m before it): clear of the widest crossing carriageway (its outer lane's edge + 1 m), at
 *  least STOP. A vehicle waiting there never reaches into a lane of the cross street. */
export function stopLine(g, n) {
  let d = STOP;
  const E = g.nodes[n].e, hw = (e) => (e.oneway ? (lanesOf(e, e.oneway) * LANE_W) / 2 : Math.max(lanesOf(e, 1), lanesOf(e, -1)) * LANE_W);
  for (const id of E) d = Math.max(d, hw(g.edges[id]) + 1);
  // where two roads meet at a sharp angle their carriageways part only r m out: 2 r sin(θ / 2) ≥ both half widths + 0.5
  for (let i = 0; i < E.length; i++) for (let j = i + 1; j < E.length; j++) {
    const a = g.edges[E[i]], b = g.edges[E[j]], th = Math.abs(Math.atan2(Math.sin(outHeading(a, n) - outHeading(b, n)), Math.cos(outHeading(a, n) - outHeading(b, n))));
    d = Math.max(d, Math.min(MERGE, (hw(a) + hw(b) + 0.5) / (2 * Math.max(Math.sin(th / 2), 0.05))));
  }
  return d;
}

const endNode = (e, dir) => (dir > 0 ? e.b : e.a);
const startNode = (e, dir) => (dir > 0 ? e.a : e.b);

/**
 * createTraffic(graph, {seed, max = 80, radius = 250, year, tourist, maxDt = 0.1 (s: longer steps are clamped)}) → sim:
 *   sim.step(dt, t, focus {x, y}, obstacles [{x, y, v, r, pass? (a wreck: gone round, pass.js)}] = []) → events [{type: "spawn"|"despawn", id}]
 *   sim.agents: [{id, kind (VEH index), group, len, e, dir, s, v, lane, alpha (0..1), x, y, h (heading rad, atan2),
 *     state "in"|"live"|"out", wait}] (x, y, h refreshed by step)
 *   sim.populate(focus): fill to `max` at once (scene start; agents still fade in); sim.add({e, dir, s, kind, v})
 *   sim.max (settable: the density budget by device)
 */
export function createTraffic(g, { seed = 1, max = 80, radius = 250, year = null, tourist = false, maxDt = 0.1 } = {}) {
  const r = rng(seed), cum = mixFor(year, { tourist }), agents = [];
  let nextId = 1, cand = null, candAt = null;
  const tmp = [0, 0, 0], probe = { x: 0, y: 0, h: 0, len: 0, w: 0, e: null }, was = { x: 0, y: 0, h: 0, len: 0, w: 0 };
  const cells = new Map(), usedC = [], CELL = 10, REACH = Math.max(...VEH.map((k) => (k.lenM + k.wM) / 2)); // (REACH: the largest body's half-extent bound, a container truck's)
  const cellOf = (a) => { const k = Math.floor(a.x / CELL) * 65536 + Math.floor(a.y / CELL); let l = cells.get(k); if (!l) cells.set(k, (l = [])); if (!l.length) usedC.push(l); l.push(a); a.ck = k; };
  const recell = (a) => { if (Math.floor(a.x / CELL) * 65536 + Math.floor(a.y / CELL) === a.ck) return; const l = cells.get(a.ck), i = l.indexOf(a); l[i] = l[l.length - 1]; l.pop(); cellOf(a); };
  const SLc = new Map(), SL = (n) => { let d = SLc.get(n); if (d === undefined) SLc.set(n, (d = stopLine(g, n))); return d; };
  const meets = (e, f, x, y) => layersMeet(g, e, f, x, y);
  const pass = createPass({ agents, LAT, CURVE }); let wrecks = false; // (any in this step?)
  /** Would agent a's body at probe overlap another's that it does not overlap already (cells: where everyone is now,
   *  kept as they move)? → the one in the way, or null. Bodies on other layers (a bridge) count only next to a shared node. */
  function blocked(a) {
    was.x = a.x; was.y = a.y; was.h = a.h; was.len = probe.len = a.len; was.w = probe.w = a.w;
    const pe = probe.e || a.e; // (a move onto the next way meets on that way's layer: a car turning onto a bridge from the road)
    if (wrecks && pass.hit(probe, was)) return a;
    const rr = (a.len + a.w) / 2 + REACH;
    for (let i = Math.floor((probe.x - rr) / CELL), i1 = Math.floor((probe.x + rr) / CELL); i <= i1; i++) for (let j = Math.floor((probe.y - rr) / CELL), j1 = Math.floor((probe.y + rr) / CELL); j <= j1; j++) {
      const l = cells.get(i * 65536 + j);
      // (bodies on other layers meet near a node they share: where either of the two stands there; and one already touching
      // is let on only if they met where it stood: loop 2D, dn, a motorbike coming off Lê Duẩn's flyover ramp drove into
      // one standing on it, the overlap begun where only the mover was farther than 15 m from the shared node)
      if (l) for (const q of l) if (q !== a && (meets(q.e, pe, probe.x, probe.y) || meets(q.e, pe, q.x, q.y)) && boxesOverlap(probe, q, GAP) && !(boxesOverlap(was, q, GAP) && (meets(q.e, a.e, was.x, was.y) || meets(q.e, a.e, q.x, q.y)))) return q;
    }
    // without a reservation: never into a path reserved through a junction (but its own approach or exit lane's)
    if (!a.rs.length && resList.length) {
      const cx = Math.floor(probe.x / RC), cy = Math.floor(probe.y / RC), m = a.len / 2 + a.w / 2 + 1.5; // (m: past a path's bounding box no body reaches it)
      for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) {
        const l = resGrid.get(i * 65536 + j);
        if (l) for (const q of l) if (q.a !== a && q.ik !== a.lk && q.k !== a.lk && probe.x > q.x0 - m && probe.x < q.x1 + m && probe.y > q.y0 - m && probe.y < q.y1 + m) { const d1 = pathGap(probe, a.w, q); if (d1 < 0 && d1 < pathGap(was, a.w, q) - 1e-9) return q.a; }
      }
    }
    return null;
  }
  /** Clearance (m, < 0: inside) of body b (x, y, h, len) of width w from reservation q's path (half widths + 0.2 m). */
  function pathGap(b, w, q) {
    const P = q.P, hl = Math.max(0, (b.len - w) / 2), ux = Math.cos(b.h) * hl, uy = Math.sin(b.h) * hl;
    let d = Infinity;
    for (let i = 0; i < 12; i += 2) { const x = segSeg(b.x - ux, b.y - uy, b.x + ux, b.y + uy, P[i], P[i + 1], P[i + 2], P[i + 3]); if (x < d) d = x; }
    return d - ((w + q.a.w) / 2 + 0.2);
  }
  const lanes = new Map(), entered = new Map(), enteredV = new Map(), appr = new Map(), used = []; // (per step; entered: lane key → the rear (s) of the last one that entered it this step)
  const res = new Map(), resList = [], resGrid = new Map(), RC = 30; // node → [reservation {a, P (path), k (exit lane key), ik (approach lane key)}] (kept across steps); all of them; by 30 m cells (per step)
  const put = (m, k, a) => { let l = m.get(k); if (!l) m.set(k, (l = [])); if (!l.length) used.push(l); l.push(a); };
  const lk = (e, dir, lane) => e.id * 8 + (dir > 0 ? 4 : 0) + lane, byS = (p, q) => p.s - q.s;
  const box = g.edges.map((e) => { // [x0, y0, x1, y1]
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < e.pts.length; i += 2) { b[0] = Math.min(b[0], e.pts[i]); b[1] = Math.min(b[1], e.pts[i + 1]); b[2] = Math.max(b[2], e.pts[i]); b[3] = Math.max(b[3], e.pts[i + 1]); }
    return b;
  });
  const outLane = (a, nx) => Math.min(a.lane, lanesOf(nx.e, nx.dir) - 1);

  function candidates(f) { // edges near the focus, weighted by length × lanes × class (bigger roads busier)
    if (candAt && Math.hypot(candAt.x - f.x, candAt.y - f.y) < 50) return cand;
    candAt = { x: f.x, y: f.y };
    const R = radius + 50, w = [], list = [];
    let tot = 0;
    for (const e of g.edges) {
      const b = box[e.id];
      if (b[0] > f.x + R || b[2] < f.x - R || b[1] > f.y + R || b[3] < f.y - R) continue;
      tot += e.len * e.lanes * [4, 3, 2, 1.5, 1][e.cls];
      list.push(e); w.push(tot);
    }
    cand = { list, w, tot };
    return cand;
  }
  function make(kind, e, dir, s, v, lane, alpha, drv) {
    const group = VEH[kind].cls, off = laneOff(e, dir, lane);
    pointAt(e, s, dir, off, tmp);
    return { id: nextId++, kind, group, len: VEH[kind].lenM, w: VEH[kind].wM, e, dir, s, v, lane, off, sub: 0, alpha, x: tmp[0], y: tmp[1], h: tmp[2],
      state: alpha < 1 ? "in" : "live", wait: 0, drv, next: null, rs: [], plan: null, go: null, lcT: 0, rnd: rng(seed * 7919 + nextId) };
  }
  function spawn(f, inner) {
    const c = candidates(f);
    if (!c.list.length) return null;
    for (let tries = 0; tries < 6; tries++) {
      const u = r() * c.tot;
      let lo = 0, hi = c.w.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (c.w[m] < u) lo = m + 1; else hi = m; }
      const e = c.list[lo], d0 = r() < 0.5 ? 1 : -1, dir = e.oneway || d0, s = r() * e.len;
      const kind = pick(cum, r()), group = VEH[kind].cls, nl = lanesOf(e, dir);
      const lane = group === "car" && nl > 1 ? nl - 2 : nl - 1; // motorbikes and buses keep right, cars one lane in
      pointAt(e, s, dir, laneOff(e, dir, lane), tmp);
      const d = Math.hypot(tmp[0] - f.x, tmp[1] - f.y);
      if (d > radius || d < inner) continue;
      if (e.len - s < SL(endNode(e, dir)) + 2 || s < SL(startNode(e, dir)) + VEH[kind].lenM) continue; // (never inside a junction box)
      if (VEH[kind].major && e.cls > 0) continue; // (a coach, a container truck: born on a trunk road or expressway, catalog habitat: near highway)
      if (agents.some((a) => a.e === e && a.dir === dir && a.lane === lane && Math.abs(a.s - s) < 12)) continue;
      probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2]; probe.len = VEH[kind].lenM; probe.w = VEH[kind].wM;
      if (agents.some((a) => boxesOverlap(probe, a, GAP)) || (wrecks && (pass.used(e) || pass.hit(probe)))) continue; // (never born inside another, nor on a wreck or where one is being passed)
      const drv = 0.85 + 0.15 * r();
      const a = make(kind, e, dir, s, 0.8 * Math.min(limitOf(e, group) * Math.min(1, VEH[kind].speed), VEH[kind].vmax) * drv, lane, 0, drv);
      agents.push(a);
      return a;
    }
    return null;
  }
  const desired = (a, e) => Math.min(limitOf(e, a.group) * Math.min(1, VEH[a.kind].speed), VEH[a.kind].vmax) * a.drv; // never over the limit nor the kind's top speed (catalog)

  /** The way on from edge e (dir, arriving with heading inH) for a: {e, dir}, {out: true} (leaves the map) or a
   *  U-turn at a dead end. Random by a's own rng: straight-ish and bigger roads likelier. */
  function chooseFrom(a, e0, dir0, inH) {
    const n = endNode(e0, dir0), node = g.nodes[n];
    const all = node.e.filter((id) => id !== e0.id || node.e.length === 1);
    // one-way roads and OSM turn restrictions; when nothing is left (a mapping gap) any road out is taken
    const legal = all.filter((id) => { const e = g.edges[id]; return canGo(e, e.a === n ? 1 : -1) && !forbidden(g.restr, e0.id, n, id, a.group); });
    // nothing legal on the mapped graph (a one-way street at the scene's edge, a mapping gap): the vehicle leaves there
    if (!legal.length && g.mapped) return { out: true };
    let opts = legal.length ? legal : all;
    if (!opts.length) return { e: e0, dir: -dir0 }; // dead end: turn round
    const open = opts.filter((id) => Math.cos(outHeading(g.edges[id], n) - inH) > -0.87); // (no hairpin back past 150° while another way is open)
    if (open.length) opts = open;
    let tot = 0;
    const w = opts.map((id) => {
      const e = g.edges[id], h = outHeading(e, n), c = Math.cos(h - inH); // 1 straight, −1 back
      tot += (0.3 + Math.max(0, c) * 2) * [3, 2.5, 2, 1.5, 1][e.cls] * (VEH[a.kind].major && e.cls > 0 ? 0.05 : 1) * (g.nodes[e.a === n ? e.b : e.a].e.length > 1 ? 1 : 0.15);
      return tot;
    });
    const u = a.rnd() * tot, e = g.edges[opts[w.findIndex((x) => x >= u)]];
    return { e, dir: e.a === n ? 1 : -1 };
  }
  /** a's next way on: the planned one (a junction cluster reserved ahead), else a new pick. */
  const chooseNext = (a) => (a.plan?.length ? a.plan.shift() : chooseFrom(a, a.e, a.dir, a.h));

  // --- turn paths: through node n a cubic from the in edge c m before it to the out edge c m after it (c = CURVE m,
  //     at most the stop line or half of either edge), tangent to both lanes; positions on it go by the share of the 2c covered
  /** The curve (and reservation path cv.P) from (inE, inDir, lane) through its end node onto nx. */
  function curveFor(cv, inE, inDir, lane, nx, len) {
    const n = endNode(inE, inDir), ol = Math.min(lane, lanesOf(nx.e, nx.dir) - 1), c = Math.min(CURVE, SL(n), inE.len / 2, nx.e.len / 2);
    let k = c * 0.55;
    pointAt(inE, inE.len - c, inDir, laneOff(inE, inDir, lane), tmp); const x0 = tmp[0], y0 = tmp[1], h0 = tmp[2];
    pointAt(nx.e, c, nx.dir, laneOff(nx.e, nx.dir, ol), tmp); const x3 = tmp[0], y3 = tmp[1], h3 = tmp[2];
    k *= Math.max(0.1, Math.cos(Math.atan2(Math.sin(h3 - h0), Math.cos(h3 - h0)) / 2) ** 2); // (shorter handles the sharper the turn: no swing wide of the road)
    Object.assign(cv, { n, c, inE, inDir, outE: nx.e, outDir: nx.dir, lane, turn: Math.atan2(Math.sin(h3 - h0), Math.cos(h3 - h0)), x0, y0, x1: x0 + Math.cos(h0) * k, y1: y0 + Math.sin(h0) * k, x2: x3 - Math.cos(h3) * k, y2: y3 - Math.sin(h3) * k, x3, y3 });
    // the reservation path: the stop line, five points on the curve, the front's place on the out edge at the release
    const L = cv.L || (cv.L = new Float64Array(CURVE_N + 1));
    bez(cv, 0, tmp);
    for (let i = 1, px = tmp[0], py = tmp[1]; i <= CURVE_N; i++) { bez(cv, i / CURVE_N, tmp); L[i] = L[i - 1] + Math.hypot(tmp[0] - px, tmp[1] - py); px = tmp[0]; py = tmp[1]; }
    const P = cv.P || (cv.P = new Float64Array(14)), d = SL(n);
    pointAt(inE, Math.max(0, inE.len - d), inDir, laneOff(inE, inDir, lane), tmp); P[0] = tmp[0]; P[1] = tmp[1];
    for (let i = 0; i <= 4; i++) { onCurve(cv, i / 4, tmp); P[2 + i * 2] = tmp[0]; P[3 + i * 2] = tmp[1]; }
    pointAt(nx.e, Math.min(nx.e.len, d + len), nx.dir, laneOff(nx.e, nx.dir, ol), tmp); P[12] = tmp[0]; P[13] = tmp[1]; // (the front when the rear leaves the box)
    return cv;
  }
  /** a's next turn (a.next), built once; two slots (a.cv, a.cvN): on a short edge the next turn is built while the
   *  last one's out part is still being driven. */
  function curveOf(a) {
    const nx = a.next;
    for (const cv of [a.cv, a.cvN]) if (cv && cv.inE === a.e && cv.inDir === a.dir && cv.outE === nx.e && cv.outDir === nx.dir && cv.lane === a.lane) return cv;
    const busy = (cv) => cv && a.cvOut && cv.outE === a.e && cv.outDir === a.dir;
    if (busy(a.cv)) return curveFor(a.cvN || (a.cvN = {}), a.e, a.dir, a.lane, nx, a.len);
    return curveFor(a.cv || (a.cv = {}), a.e, a.dir, a.lane, nx, a.len);
  }
  function bez(cv, u, out) {
    const v = 1 - u, b0 = v * v * v, b1 = 3 * v * v * u, b2 = 3 * v * u * u, b3 = u * u * u;
    out[0] = b0 * cv.x0 + b1 * cv.x1 + b2 * cv.x2 + b3 * cv.x3; out[1] = b0 * cv.y0 + b1 * cv.y1 + b2 * cv.y2 + b3 * cv.y3;
    const dx = 3 * (v * v * (cv.x1 - cv.x0) + 2 * v * u * (cv.x2 - cv.x1) + u * u * (cv.x3 - cv.x2)), dy = 3 * (v * v * (cv.y1 - cv.y0) + 2 * v * u * (cv.y2 - cv.y1) + u * u * (cv.y3 - cv.y2));
    out[2] = Math.atan2(dy, dx);
    return out;
  }
  /** The point of the curve at share u of its length (arc length, from CURVE_N chords): a vehicle crossing it at a
   *  steady speed moves steadily (the cubic's own parameter crowds its points at the tight middle of a turn). */
  const CURVE_N = 8;
  function onCurve(cv, u, out) {
    const L = cv.L, want = Math.max(0, Math.min(1, u)) * L[CURVE_N];
    let i = 0;
    while (i < CURVE_N - 1 && L[i + 1] < want) i++;
    return bez(cv, (i + (want - L[i]) / (L[i + 1] - L[i] || 1)) / CURVE_N, out);
  }
  /** Where a stands at (e, dir, s) with lateral offset off: on its turn's curve near the node, else on the lane. */
  function posAt(a, e, dir, s, off, out) {
    for (const cv of [a.cv, a.cvN]) if (cv && cv.c > 0.5) { // (an edge of almost nothing: no curve)
      if (e === cv.inE && dir === cv.inDir && s > e.len - cv.c && a.next?.e === cv.outE && a.lane === cv.lane) return onCurve(cv, (s - (e.len - cv.c)) / (2 * cv.c), out);
      if (e === cv.outE && dir === cv.outDir && s < cv.c && (a.e !== e ? cv.inE === a.e : a.cvOut && a.cvFrom === cv.inE)) return onCurve(cv, 0.5 + s / (2 * cv.c), out);
    }
    return pointAt(e, s, dir, off, out);
  }

  // --- junction reservations ---
  const pathOf = (a) => curveOf(a).P;
  /** Do two reservation paths of bodies a and b come too close: side by side (under 30°) closer than the half widths
   *  + 0.5 m; at an angle, crossing, or their bodies along them touching (bodiesMeet)? */
  function pathsMeet(P, a, Q, b) {
    const side = (a.w + b.w) / 2 + 0.5, cross = (Math.hypot(a.len, a.w) + Math.hypot(b.len, b.w)) / 2 + 0.3;
    let px0 = Infinity, py0 = Infinity, px1 = -Infinity, py1 = -Infinity, qx0 = Infinity, qy0 = Infinity, qx1 = -Infinity, qy1 = -Infinity;
    for (let i = 0; i < 14; i += 2) {
      px0 = Math.min(px0, P[i]); px1 = Math.max(px1, P[i]); py0 = Math.min(py0, P[i + 1]); py1 = Math.max(py1, P[i + 1]);
      qx0 = Math.min(qx0, Q[i]); qx1 = Math.max(qx1, Q[i]); qy0 = Math.min(qy0, Q[i + 1]); qy1 = Math.max(qy1, Q[i + 1]);
    }
    if (px0 > qx1 + cross || qx0 > px1 + cross || py0 > qy1 + cross || qy0 > py1 + cross) return false; // (bounding boxes apart)
    for (let i = 0; i < 12; i += 2) for (let j = 0; j < 12; j += 2) {
      const d = segSeg(P[i], P[i + 1], P[i + 2], P[i + 3], Q[j], Q[j + 1], Q[j + 2], Q[j + 3]);
      if (d >= cross) continue;
      const ux = P[i + 2] - P[i], uy = P[i + 3] - P[i + 1], vx = Q[j + 2] - Q[j], vy = Q[j + 3] - Q[j + 1], c = Math.abs(ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
      if (c > 0.866) { if (d < side) return true; continue; }
      if (d < 1e-9 || bodiesMeet(P, i, a, Q, j, b)) return true; // (the paths cross, or the bodies along them touch)
    }
    return false;
  }
  // A near miss at an angle: the two bodies stepped along their segments (at most half the shorter body a step), each
  // turned along its segment and, at a joint, along the next or the last one too, as oriented boxes with 0.15 m to spare
  // (boxesOverlap). A disc of the half diagonal, as before, grew every crossing's reach with the body's length: with
  // the catalog's 2.04 m scooter, junctions it clears held it back (loop 2D: Hà Nội's stuck +18%).
  const SA = { x: 0, y: 0, h: 0, len: 0, w: 0 }, SB = { x: 0, y: 0, h: 0, len: 0, w: 0 }, PA = [], PB = [];
  function poses(P, i, body, out) {
    out.length = 0;
    const x0 = P[i], y0 = P[i + 1], ux = P[i + 2] - x0, uy = P[i + 3] - y0, L = Math.hypot(ux, uy), h = Math.atan2(uy, ux);
    const n = Math.max(1, Math.ceil(L / (body.len / 2))), hn = i + 5 < 14 ? Math.atan2(P[i + 5] - P[i + 3], P[i + 4] - P[i + 2]) : h, hp = i >= 2 ? Math.atan2(P[i + 1] - P[i - 1], P[i] - P[i - 2]) : h;
    for (let k = 0; k <= n; k++) {
      const f = k / n, x = x0 + ux * f, y = y0 + uy * f;
      out.push(x, y, h);
      if (k === n && hn !== h) out.push(x, y, hn);
      if (k === 0 && hp !== h) out.push(x, y, hp);
    }
    return out;
  }
  function bodiesMeet(P, i, a, Q, j, b) {
    poses(P, i, a, PA); poses(Q, j, b, PB);
    SA.len = a.len; SA.w = a.w; SB.len = b.len; SB.w = b.w;
    for (let p = 0; p < PA.length; p += 3) {
      SA.x = PA[p]; SA.y = PA[p + 1]; SA.h = PA[p + 2];
      for (let q = 0; q < PB.length; q += 3) { SB.x = PB[q]; SB.y = PB[q + 1]; SB.h = PB[q + 2]; if (boxesOverlap(SA, SB, -0.15)) return true; }
    }
    return false;
  }
  const crossesP = (a, P, b, Q) => !(a.e === b.e && a.dir === b.dir && a.lane === b.lane) && pathsMeet(P, a, Q, b);
  /** Does a yield to o at unsignalled node n (Law 36/2024/QH15 art. 22(1)–(3); the bigger road as the main road)? */
  function yieldsTo(a, o, n) {
    const ra = a.e.flags & 4, ro = o.e.flags & 4; // (roads.js F.roundabout)
    let y;
    if (ro !== ra) y = !!ro; // the ring first
    else if (o.e.cls !== a.e.cls) y = o.e.cls < a.e.cls;
    else { const N = g.nodes[n], rx = o.x - N.x, ry = o.y - N.y, c = Math.cos(a.h) * ry - Math.sin(a.h) * rx; y = c < -0.3 * Math.hypot(rx, ry); } // from the right
    if (y && o.v < 0.5 && o.wait > 2 && (a.wait > o.wait || (a.wait === o.wait && a.id < o.id))) y = false; // all standing: the longest wait goes
    return y;
  }
  /** The transitions a must hold at once from its next node: through a cluster of nodes joined by edges too short
   *  to wait on between their boxes (a dual carriageway's crossing, a slip lane), up to 8; plans the ways on (a.plan). */
  function chainOf(a) {
    const out = [];
    let e = a.e, dir = a.dir, lane = a.lane, nx = a.next;
    a.plan = a.plan || [];
    for (let k = 0; k < 8 && nx?.e; k++) {
      const n = endNode(e, dir), it = chainBuf[k] || (chainBuf[k] = { cv: {} });
      it.n = n; it.e = e; it.dir = dir; it.lane = lane; it.nx = nx;
      curveFor(it.cv, e, dir, lane, nx, a.len);
      out.push(it);
      const n2 = endNode(nx.e, nx.dir);
      if (nx.e.len >= SL(n) + SL(n2) + a.len + 1 || g.nodes[n2].e.length < 2) break;
      lane = Math.min(lane, lanesOf(nx.e, nx.dir) - 1);
      pointAt(nx.e, nx.e.len, nx.dir, 0, tmp);
      if (!a.plan[k]) a.plan[k] = chooseFrom(a, nx.e, nx.dir, tmp[2]);
      e = nx.e; dir = nx.dir; nx = a.plan[k];
    }
    return out;
  }
  const chainBuf = [];
  /** Reserve a's way through its next node (or node cluster): all or nothing (see the head). */
  function reserve(a, t) {
    const ch = chainOf(a);
    for (let k = 0; k < ch.length; k++) {
      const it = ch[k], n = it.n, P = it.cv.P, R = res.get(n);
      if (R) for (const q of R) if (q.a !== a && !(q.ik === lk(it.e, it.dir, it.lane)) && pathsMeet(P, a, q.P, q.a)) { a.why = "conf"; return false; }
      const ol = Math.min(it.lane, lanesOf(it.nx.e, it.nx.dir) - 1), kk = lk(it.nx.e, it.nx.dir, ol), l = lanes.get(kk);
      if (k + 1 < ch.length) { // (a short link in the cluster: empty, and nobody else's way out of a box into it)
        if (l?.length || resList.some((q) => q.k === kk && q.a !== a)) { a.why = "exit"; return false; }
      }
      else {
        let room = l?.length ? l[0].s - l[0].len / 2 : Infinity;
        if (R) for (const q of R) if (q.k === kk && q.a.e !== it.nx.e) room -= q.a.len + 1.5;
        if (room < SL(n) + a.len + 1) { a.why = "exit"; return false; }
      }
      if (!g.nodes[n].light) for (const o of appr.get(n) || []) {
        if (o === a || holds(o, n) || (o.e === it.e && o.dir === it.dir) || o.etaL > 4 || !o.next?.e) continue;
        if (crossesP(a, P, o, pathOf(o)) && yieldsTo(a, o, n)) { a.why = "yield"; return false; }
      }
      // turning left at a light: give way to the oncoming traffic going straight on or right (Law 36/2024/QH15 art. 15(3))
      if (g.nodes[n].light && it.cv.turn > TURN) for (const o of appr.get(n) || []) { // (the oncoming one at the line before a has cleared the box)
        if (o === a || holds(o, n) || o.etaL > Math.max(0, a.e.len - a.s - SL(n)) / Math.max(a.v, 0.5) + 3 || !o.next?.e || o.e === it.e || Math.cos(o.h - a.h) > -0.7 || lightAt(g, n, o.e.id, t) === "red" || curveOf(o).turn > TURN) continue;
        if (crossesP(a, P, o, pathOf(o))) { a.why = "left"; return false; }
      }
      if (!sweepClear(a, it)) return false;
    }
    for (const it of ch) {
      const n = it.n, R = res.get(n) || [], q = { a, P: Float64Array.from(it.cv.P), k: lk(it.nx.e, it.nx.dir, Math.min(it.lane, lanesOf(it.nx.e, it.nx.dir) - 1)), ik: lk(it.e, it.dir, it.lane), n, out: it.nx.e, chain: it !== ch[0] };
      q.x0 = q.y0 = Infinity; q.x1 = q.y1 = -Infinity;
      for (let i = 0; i < 14; i += 2) { q.x0 = Math.min(q.x0, q.P[i]); q.x1 = Math.max(q.x1, q.P[i]); q.y0 = Math.min(q.y0, q.P[i + 1]); q.y1 = Math.max(q.y1, q.P[i + 1]); }
      R.push(q); res.set(n, R); resList.push(q); a.rs.push(q);
      const N = g.nodes[n], gk = Math.floor(N.x / RC) * 65536 + Math.floor(N.y / RC); (resGrid.get(gk) || resGrid.set(gk, []).get(gk)).push(q);
    }
    return true;
  }
  const holds = (a, n) => { for (const q of a.rs) if (q.n === n) return true; return false; };
  /** Is a's body clear of everyone along its turn (on the curve, then to the box exit), but those behind it in its lane? */
  function sweepClear(a, it) {
    const cv = it.cv, d = SL(it.n), ol = Math.min(it.lane, lanesOf(cv.outE, cv.outDir) - 1), sw = { x: 0, y: 0, h: 0, len: a.len, w: a.w }, rr = (a.len + a.w) / 2 + REACH;
    for (let i = 0; i <= 10; i++) {
      if (i <= 8) onCurve(cv, i / 8, tmp); else pointAt(cv.outE, Math.min(cv.outE.len, cv.c + ((d + a.len / 2 - cv.c) * (i - 8)) / 2), cv.outDir, laneOff(cv.outE, cv.outDir, ol), tmp);
      sw.x = tmp[0]; sw.y = tmp[1]; sw.h = tmp[2];
      for (let x = Math.floor((sw.x - rr) / CELL), x1 = Math.floor((sw.x + rr) / CELL); x <= x1; x++) for (let y = Math.floor((sw.y - rr) / CELL), y1 = Math.floor((sw.y + rr) / CELL); y <= y1; y++) {
        const l = cells.get(x * 65536 + y);
        if (l) for (const q of l) if (q !== a && !(q.lk === a.lk && q.s < a.s) && meets(q.e, a.e, sw.x, sw.y) && boxesOverlap(sw, q, GAP)) { a.why = "sweep"; return false; }
      }
    }
    return true;
  }
  function release(a, q) {
    const R = res.get(q.n);
    R.splice(R.indexOf(q), 1); resList.splice(resList.indexOf(q), 1);
    const N = g.nodes[q.n], l = resGrid.get(Math.floor(N.x / RC) * 65536 + Math.floor(N.y / RC)); l.splice(l.indexOf(q), 1);
    a.rs.splice(a.rs.indexOf(q), 1);
  }
  /** The nearest one ahead of a on edge e, dir, lanes lane−1…lane+1 that overlaps it sideways (at offset off) → gap, v. */
  const L0 = { gap: Infinity, v: 0, q: null };
  function leaderNear(a, off, lane, behind = false) {
    L0.gap = Infinity; L0.v = 0; L0.q = null;
    const nl = lanesOf(a.e, a.dir);
    for (let ln = Math.max(0, lane - 1); ln <= Math.min(nl - 1, lane + 1); ln++) {
      const l = lanes.get(lk(a.e, a.dir, ln));
      if (!l) continue;
      let lo = 0, hi = l.length; // (sorted by s: the first past a.s, then outward to the nearest that overlaps sideways)
      while (lo < hi) { const m = (lo + hi) >> 1; if (l[m].s <= a.s) lo = m + 1; else hi = m; }
      for (let i = behind ? lo - 1 : lo; behind ? i >= 0 : i < l.length; i += behind ? -1 : 1) {
        const q = l[i];
        if (q === a || (behind && q.s >= a.s) || Math.abs(q.off - off) >= (q.w + a.w) / 2 + 0.25) continue;
        // (one that moved on to another edge earlier this step: ahead by a's rest of the edge plus its s on a's next edge;
        // on any other edge it is out of a's way. Its stale s read as a body touching a's front: a stop from speed)
        if (q.e !== a.e) { if (behind || q.e !== a.next?.e) continue; const gp = a.e.len - a.s + q.s - (q.len + a.len) / 2; if (gp < L0.gap) { L0.gap = gp; L0.v = q.v; L0.q = q; } break; }
        const gp = Math.abs(q.s - a.s) - (q.len + a.len) / 2;
        if (gp < L0.gap) { L0.gap = gp; L0.v = q.v; L0.q = q; }
        break;
      }
    }
    return L0;
  }

  function step(dt, t, focus, obstacles = []) {
    const ev = [];
    if (dt <= 0) return ev;
    dt = Math.min(dt, maxDt); // ponytail: one clamp; a long hitch slows the traffic instead of tunnelling through
    // lanes: (edge, dir, lane) → agents sorted by s (the maps and their lists live across steps: emptied, not rebuilt)
    for (const l of used) l.length = 0;
    used.length = 0;
    for (const l of usedC) l.length = 0;
    usedC.length = 0;
    for (const a of agents) cellOf(a);
    entered.clear(); enteredV.clear();
    wrecks = pass.begin(obstacles);
    for (const a of agents) put(lanes, (a.lk = lk(a.e, a.dir, a.lane)), a);
    const nl = used.length;
    for (let j = 0; j < nl; j++) { const l = used[j]; if (l.length > 1) l.sort(byS); for (let i = 0; i < l.length; i++) l[i].li = i; }
    // who approaches which node (for giving way): eta to the stop line
    for (const a of agents) {
      const rem = a.e.len - a.s;
      if (rem > 80) continue;
      const n = endNode(a.e, a.dir);
      if (!a.next) a.next = chooseNext(a); // (known to those giving way)
      a.etaL = Math.max(0, rem - SL(n)) / Math.max(a.v, 0.5);
      put(appr, n, a);
    }
    for (const a of agents) {
      const P = IDM[a.group], e = a.e, rem = e.len - a.s, n = endNode(e, a.dir), deg = g.nodes[n].e.length;
      if (!a.next && rem < PREP) a.next = chooseNext(a);
      if (a.next?.e && rem < 60) curveOf(a);
      if (a.cvOut && a.s >= CURVE) a.cvOut = false; // (off the curve on the out edge)
      const v0 = wrecks ? Math.min(desired(a, e), pass.steer(a, dt)) : desired(a, e), nlan = lanesOf(e, a.dir);
      a.lcT += dt;
      // before a turn, lane by lane toward the lane nearest it (Law 36/2024/QH15 art. 15(2)): the inner lane (0) for a
      // left turn, the kerb lane for a right turn; when the gaps there are safe and the line is still far enough off
      const tv = nlan > 1 && a.next?.e && rem < PREP && !holds(a, n) ? curveOf(a).turn : 0, want = tv > TURN ? 0 : tv < -TURN ? nlan - 1 : -1;
      if (want >= 0 && a.lane !== want && !a.dodge && rem > 35 && a.lcT > 1.5 && !a.cvOut && Math.abs(a.off - laneOff(e, a.dir, a.lane)) < 0.05) {
        const ln = a.lane + Math.sign(want - a.lane), to = laneOff(e, a.dir, ln);
        if (leaderNear(a, to, ln).gap > Math.max(3, a.v * 0.8)) { const bk = leaderNear(a, to, ln, true); if (!bk.q || bk.gap > Math.max(3, bk.v)) { a.lane = ln; a.lcT = 0; } }
      }
      // lane change (cars, buses) on a multi-lane edge, away from its ends, when the next lane ahead is clearly freer
      if (want < 0 && a.group !== "bike" && nlan > 1 && !a.dodge && rem > 25 && a.s > 15 && a.lcT > 3 && a.v > 2 && Math.abs(a.off - laneOff(e, a.dir, a.lane)) < 0.05) {
        const own = leaderNear(a, a.off, a.lane).gap;
        if (own < 30) for (const ln of [a.lane - 1, a.lane + 1]) {
          if (ln < 0 || ln >= nlan) continue;
          const to = laneOff(e, a.dir, ln), ahead = leaderNear(a, to, ln).gap;
          if (ahead < own + 8 || ahead < Math.max(4, a.v * 0.8)) continue;
          const bk = leaderNear(a, to, ln, true);
          if (bk.q && bk.gap < Math.max(3, bk.v * 1.0)) continue;
          a.lane = ln; a.lcT = 0; break;
        }
      }
      // motorbikes filter past a slow car or bus toward the next lane inward, and come back when free
      if (a.group === "bike" && nlan > 1 && a.lane > 0 && rem > 20 && !a.cvOut) {
        const L = leaderNear(a, laneOff(e, a.dir, a.lane), a.lane);
        a.sub = L.q && L.q.group !== "bike" && L.q.v < 4 && L.gap < 15 && rem > 15 ? FILTER : L.gap > 20 || !L.q ? 0 : a.sub;
      } else a.sub = 0;
      let gap = Infinity, dv = 0;
      const lead = (gp, v2) => { if (gp < gap) { gap = gp; dv = a.v - v2; } };
      { const L = leaderNear(a, a.off, a.lane); if (L.q) lead(L.gap, L.v); }
      if (a.next?.e && gap > rem) { // the first one on the next edge
        const ne = a.next.e, l2 = lanes.get(lk(ne, a.next.dir, outLane(a, a.next)));
        if (l2?.length) lead(rem + l2[0].s - (l2[0].len + a.len) / 2, l2[0].v);
        const ek = lk(ne, a.next.dir, outLane(a, a.next)), er = entered.get(ek); // (one that turned in ahead this step: its rear)
        if (er !== undefined) lead(rem + er - a.len / 2, enteredV.get(ek));
      }
      if (wrecks) pass.lead(a, lead);
      for (const o of obstacles) { // the player's vehicle (or anything else on the road) ahead in this lane
        if (o.pass !== undefined) continue;
        const dx = o.x - a.x, dy = o.y - a.y, f = dx * Math.cos(a.h) + dy * Math.sin(a.h), l = -dx * Math.sin(a.h) + dy * Math.cos(a.h);
        if (f > 0 && f < 40 && Math.abs(l) < (o.r || 1) + 1.2) lead(f - (o.r || 1) - a.len / 2, o.v || 0);
      }
      // junction: the stop line d m before the node
      let stop = false;
      if (rem < 45) {
        const d = SL(n), ahead = rem > d - 1e-6, L = lightAt(g, n, e.id, t), canStop = a.v * a.v / (2 * P.b) <= rem - d;
        if (L === "yellow" && a.go !== n) { if (canStop) stop = true; else a.go = n; } // stop or go, by distance
        else if (L === "red" && !(a.go === n && !canStop)) stop = true;
        else if (L === "green") a.go = null;
        if (ahead) {
          if (stop && a.rs.some((q) => q.n === n && q.chain)) stop = false; // (inside a reserved cluster: it clears the junction)
          if (stop) { const i0 = a.rs.findIndex((q) => q.n === n); if (i0 >= 0) { for (let i = a.rs.length - 1; i >= i0; i--) release(a, a.rs[i]); a.plan = null; } }
          else if (deg >= 2 && !holds(a, n) && a.next?.e) {
            const q = lanes.get(a.lk)[a.li + 1], first = !q || q.e !== e || holds(q, n);
            stop = !(rem - d <= a.v * LOOK + 8 && first && t >= (a.tryAt || 0) && (reserve(a, t) || ((a.tryAt = t + RETRY), false)));
            // waited REROUTE s at the line with a light that is not red (its way out full, or crossed): another way on
            if (stop && first && a.wait > REROUTE && L !== "red") {
              for (let k = 0; k < 3; k++) { const alt = chooseFrom(a, e, a.dir, a.h); if (alt.e && alt.e !== a.next.e) { a.next = alt; a.plan = null; break; } }
              a.wait = 0;
            }
          }
          if (stop) lead(rem - d - a.len / 2, 0); // (the front at the line)
        }
      }
      // IDM
      const ss = P.s0 + Math.max(0, a.v * P.T + (a.v * dv) / (2 * Math.sqrt(P.a * P.b)));
      let acc = P.a * (1 - (a.v / Math.max(v0, 0.1)) ** 4 - (gap < Infinity ? (ss / Math.max(gap, 0.1)) ** 2 : 0));
      acc = Math.max(acc, -9);
      a.v = Math.max(0, a.v + acc * dt);
      if (gap < Infinity) a.v = Math.min(a.v, Math.max(0, gap) / dt); // never through the one in front
      a.wait = a.v < 0.3 && stop ? a.wait + dt : stop ? a.wait : 0;
      // sideways toward the lane (+ a filtering bike's offset), unless that would touch someone
      const tgt = a.dodge ? a.dodge.off : laneOff(e, a.dir, a.lane) + a.sub, offOld = a.off;
      if (a.off !== tgt && rem > (a.dodge ? CURVE : 20) && !a.cvOut) {
        const st = (a.dodge ? pass.slide(a) : LAT[a.group]) * dt;
        a.off = Math.abs(tgt - a.off) <= st ? tgt : a.off + Math.sign(tgt - a.off) * st;
        posAt(a, e, a.dir, a.s, a.off, tmp); probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2];
        if (blocked(a)) a.off = offOld;
      }
      // never into another body (a junction's crossing paths, merging lanes, the corner of a bend): where the move
      // would end, the body must not overlap one it did not overlap before; else it waits this step
      let okX = NaN, okY = NaN, okH = NaN; // (the move's end, checked clear)
      if (a.v > 0) {
        const s1 = a.s + a.v * dt, nx = s1 < e.len ? null : a.next || (a.next = chooseNext(a));
        if (!nx) posAt(a, e, a.dir, s1, a.off, tmp);
        else if (nx.e) posAt(a, nx.e, nx.dir, s1 - e.len, laneOff(nx.e, nx.dir, outLane(a, nx)), tmp);
        else posAt(a, e, a.dir, e.len, a.off, tmp);
        probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2]; probe.e = nx?.e || e; // (the way the move ends on: its layer)
        const hit = blocked(a);
        probe.e = null;
        if (hit) a.v = 0; else { okX = tmp[0]; okY = tmp[1]; okH = tmp[2]; }
      }
      const sOld = a.s, was0 = [a.e, a.dir, a.lane, a.off, a.next, a.cvOut, a.cvFrom, a.sub, a.wait, a.go];
      let shifted;
      a.s += a.v * dt;
      if (a.s >= a.e.len && (a.next || (a.next = chooseNext(a))).out) { a.s = a.e.len - 0.01; a.v = 0; a.state = "out"; a.leaving = "map"; } // leaves the map
      if (a.s >= a.e.len) { // into the next edge, unless its lane's tail (or one that merged in this step) is too close
        const nx = a.next || chooseNext(a), nk = lk(nx.e, nx.dir, outLane(a, nx));
        const t0 = lanes.get(nk)?.[0], s1 = a.s - a.e.len, rear = Math.min(t0 ? t0.s - t0.len / 2 : Infinity, entered.get(nk) ?? Infinity);
        if (rear - (s1 + a.len / 2) < TAIL_GAP) { a.s = a.e.len - 0.01; a.v = 0; } // (bodies, as the car following measures them)
        else { entered.set(nk, s1 - a.len / 2); enteredV.set(nk, a.v); }
      }
      if (a.s >= a.e.len) {
        const nx = a.next || chooseNext(a);
        a.s -= a.e.len; a.lane = outLane(a, nx); a.e = nx.e; a.dir = nx.dir; a.next = a.plan?.length ? (shifted = a.plan.shift()) : null; a.wait = 0; a.go = null;
        a.off = laneOff(a.e, a.dir, a.lane); a.sub = 0; a.dodge = null; a.cvOut = true; a.cvFrom = e; // (on the out part of the turn from e)
        if (a.s >= a.e.len) a.s = a.e.len - 0.01;
      }
      posAt(a, a.e, a.dir, a.s, a.off, tmp);
      // where it ended must be clear too (held back at its edge's end, on through a junction, or moved by its turn's curve
      // being planned anew while it stands: any change of place, not only of s; loop 2D, dong-hoi: a motorbike held at a
      // 1.4 m edge's end swung onto its new curve into another one), unless that is the end already checked; else it
      // stays exactly where it was
      if ((tmp[0] !== a.x || tmp[1] !== a.y || tmp[2] !== a.h) && !(tmp[0] === okX && tmp[1] === okY && tmp[2] === okH)) {
        probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2];
        if (blocked(a)) {
          if (a.e !== was0[0] || a.dir !== was0[1]) { if (shifted) a.plan.unshift(shifted); [a.e, a.dir, a.lane, a.off, a.next, a.cvOut, a.cvFrom, a.sub, a.wait, a.go] = was0; }
          a.s = sOld; a.v = 0; tmp[0] = a.x; tmp[1] = a.y; tmp[2] = a.h;
        }
      }
      for (let i = a.rs.length - 1; i >= 0; i--) { // (the rear left the box: on the out edge past it, or further on)
        const q = a.rs[i];
        if (a.e === q.out ? a.s - a.len / 2 > Math.min(SL(q.n), q.out.len - 0.5) && startNode(a.e, a.dir) === q.n : endNode(a.e, a.dir) !== q.n && !a.rs.some((r) => r !== q && endNode(a.e, a.dir) === r.n)) release(a, q);
      }
      a.x = tmp[0]; a.y = tmp[1]; a.h = tmp[2];
      recell(a);
      // fade
      const dd = Math.hypot(a.x - focus.x, a.y - focus.y);
      if (a.state !== "out" && dd > radius * 1.05) a.state = "out";
      if (a.state === "in") { a.alpha = Math.min(1, a.alpha + dt / FADE); if (a.alpha >= 1) a.state = "live"; }
      else if (a.state === "out") { if (dd < radius * 0.95 && !a.leaving) a.state = "in"; else a.alpha = Math.max(0, a.alpha - dt / FADE); }
    }
    for (let k = agents.length - 1; k >= 0; k--) if (agents[k].state === "out" && agents[k].alpha <= 0) {
      const a = agents[k];
      for (let i = a.rs.length - 1; i >= 0; i--) release(a, a.rs[i]);
      ev.push({ type: "despawn", id: a.id }); agents.splice(k, 1);
    }
    for (let k = 0; k < 2 && agents.length < max; k++) { const a = spawn(focus, Number.isFinite(radius) ? radius * 0.55 : 0); if (a) ev.push({ type: "spawn", id: a.id }); }
    return ev;
  }
  /** Place an agent (scripted scenes, tests): {e, dir, s, kind (VEH index, default a sedan), v}. */
  function add({ e, dir = 1, s = 0, kind = VEH.findIndex((k) => k.id === "sedan"), v = 0, lane = null }) {
    const group = VEH[kind].cls, nl = lanesOf(e, dir), ln = lane ?? (group === "car" && nl > 1 ? nl - 2 : nl - 1);
    const a = make(kind, e, dir, s, v, ln, 1, 1);
    agents.push(a);
    return a;
  }
  function populate(focus) { for (let k = 0; k < max * 4 && agents.length < max; k++) spawn(focus, 0); }
  return { agents, step, populate, add, reservations: res, set max(m) { max = m; }, get max() { return max; } };
}
