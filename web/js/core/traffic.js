// Role-play driving (G5c): traffic agents on the road graph (roads.js). Pure, no DOM, no three.js; deterministic for a
// seed and a sequence of step() calls. Agents only ever stand on a lane of an edge (never off the road): position =
// roads.pointAt(edge, s, dir, laneOffset). Illustrative behaviour, not traffic data:
// - car following: the Intelligent Driver Model (Treiber et al. 2000) behind the next agent in the lane (or on the edge
//   the agent turns into), behind obstacles (the player's vehicle) and in front of a stop line;
// - junctions: red / yellow lights stop (roads.lightAt); without a light a vehicle on the smaller road yields to one on
//   the bigger road arriving within 4 s, equal roads by arrival time, and nobody enters while another approach holds the
//   junction; a vehicle that has waited 6 s goes (no gridlock); stop lines sit clear of the widest crossing carriageway
//   (stopLine); no body ever moves into another (boxesOverlap: junction paths, merges, bend corners), one boxed in for
//   BOXED s leaves the traffic; turns are picked at random with straight-ish and
//   bigger roads likelier, a U-turn only at a dead end;
// - spawn / despawn: kept at `max` within `radius` of the focus (the player); new agents appear in the outer ring
//   (0.55–1 × radius) fading in over FADE s, agents past the radius fade out, then go: nothing pops;
// - kinds by the street mix (street/mix.js mixFor: sourced shares where an open source exists), speeds by the edge's
//   limit (roads.limitOf: Circular 38/2024) × the kind's relative speed × a driver factor 0.85–1.0.
import { pointAt, laneOff, lanesOf, LANE_W, canGo, forbidden, lightAt, limitOf, outHeading } from "./graph.js";
import { VEH, mixFor, pick } from "../ext/street/mix.js";
import { rng } from "./util.js";

export const FADE = 1; // s
const LEN = { bike: 1.9, car: 4.5, big: 11 }; // m (illustrative)
export const WIDTH = { bike: 0.7, car: 1.8, big: 2.5 }; // m (illustrative)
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
const STOP = 5; // m before the node: the stop line, at least (stopLine)
const BOXED = 8; // s: boxed in that long, a vehicle leaves the traffic (step)
const HOLD = 2; // m past the stop line's distance that still holds the junction

/** The stop line of node n (m before it): clear of the widest crossing carriageway (its outer lane's edge + 1 m), at
 *  least STOP. A vehicle waiting there never reaches into a lane of the cross street. */
export function stopLine(g, n) {
  let d = STOP;
  for (const id of g.nodes[n].e) {
    const e = g.edges[id], hw = e.oneway ? (lanesOf(e, e.oneway) * LANE_W) / 2 : Math.max(lanesOf(e, 1), lanesOf(e, -1)) * LANE_W;
    if (hw + 1 > d) d = hw + 1;
  }
  return d;
}

const endNode = (e, dir) => (dir > 0 ? e.b : e.a);
const startNode = (e, dir) => (dir > 0 ? e.a : e.b);

/**
 * createTraffic(graph, {seed, max = 80, radius = 250, year, tourist, maxDt = 0.1 (s: longer steps are clamped)}) → sim:
 *   sim.step(dt, t, focus {x, y}, obstacles [{x, y, v, r}] = []) → events [{type: "spawn"|"despawn", id}]
 *   sim.agents: [{id, kind (VEH index), group, len, e, dir, s, v, lane, alpha (0..1), x, y, h (heading rad, atan2),
 *     state "in"|"live"|"out", wait}] (x, y, h refreshed by step)
 *   sim.populate(focus): fill to `max` at once (scene start; agents still fade in); sim.add({e, dir, s, kind, v})
 *   sim.max (settable: the density budget by device)
 */
export function createTraffic(g, { seed = 1, max = 80, radius = 250, year = null, tourist = false, maxDt = 0.1 } = {}) {
  const r = rng(seed), cum = mixFor(year, { tourist }), agents = [];
  let nextId = 1, cand = null, candAt = null, holders = new Map(); // node → agent id holding it
  const tmp = [0, 0, 0], probe = { x: 0, y: 0, h: 0, len: 0, w: 0 }, was = { x: 0, y: 0, h: 0, len: 0, w: 0 };
  const cells = new Map(), usedC = [], CELL = 10, REACH = 6.75; // (REACH: the largest half-diagonal, a bus's)
  const cellOf = (a) => { const k = Math.floor(a.x / CELL) * 65536 + Math.floor(a.y / CELL); let l = cells.get(k); if (!l) cells.set(k, (l = [])); if (!l.length) usedC.push(l); l.push(a); a.ck = k; };
  const recell = (a) => { if (Math.floor(a.x / CELL) * 65536 + Math.floor(a.y / CELL) === a.ck) return; const l = cells.get(a.ck), i = l.indexOf(a); l[i] = l[l.length - 1]; l.pop(); cellOf(a); };
  /** Would agent a's body at probe overlap another's that it does not overlap already (cells: where everyone is now,
   *  kept as they move)? → the one in the way, or null */
  function blocked(a) {
    was.x = a.x; was.y = a.y; was.h = a.h; was.len = probe.len = a.len; was.w = probe.w = a.w;
    const rr = (a.len + a.w) / 2 + REACH;
    for (let i = Math.floor((probe.x - rr) / CELL), i1 = Math.floor((probe.x + rr) / CELL); i <= i1; i++) for (let j = Math.floor((probe.y - rr) / CELL), j1 = Math.floor((probe.y + rr) / CELL); j <= j1; j++) {
      const l = cells.get(i * 65536 + j);
      if (l) for (const q of l) if (q !== a && boxesOverlap(probe, q, GAP) && !boxesOverlap(was, q, GAP)) return q;
    }
    return null;
  }
  const lanes = new Map(), byId = new Map(), entered = new Map(), appr = new Map(), used = []; // (per step; entered: lane key → the rear of the last one that entered it this step)
  const put = (m, k, a) => { let l = m.get(k); if (!l) m.set(k, (l = [])); if (!l.length) used.push(l); l.push(a); };
  const lk = (e, dir, lane) => e.id * 8 + (dir > 0 ? 4 : 0) + lane, byS = (p, q) => p.s - q.s;
  const box = g.edges.map((e) => { // [x0, y0, x1, y1]
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < e.pts.length; i += 2) { b[0] = Math.min(b[0], e.pts[i]); b[1] = Math.min(b[1], e.pts[i + 1]); b[2] = Math.max(b[2], e.pts[i]); b[3] = Math.max(b[3], e.pts[i + 1]); }
    return b;
  });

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
  function spawn(f, inner) {
    const c = candidates(f);
    if (!c.list.length) return null;
    for (let tries = 0; tries < 6; tries++) {
      const u = r() * c.tot;
      let lo = 0, hi = c.w.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (c.w[m] < u) lo = m + 1; else hi = m; }
      const e = c.list[lo], d0 = r() < 0.5 ? 1 : -1, dir = e.oneway || d0, s = r() * e.len;
      const kind = pick(cum, r()), group = VEH[kind].cls, nl = lanesOf(e, dir);
      const lane = nl > 1 && group !== "bike" ? 0 : nl - 1; // motorbikes keep right, cars and buses inside
      pointAt(e, s, dir, laneOff(e, dir, lane), tmp);
      const d = Math.hypot(tmp[0] - f.x, tmp[1] - f.y);
      if (d > radius || d < inner) continue;
      if (e.len - s < stopLine(g, endNode(e, dir)) + 2) continue;
      if (agents.some((a) => a.e === e && a.dir === dir && a.lane === lane && Math.abs(a.s - s) < 12)) continue;
      probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2]; probe.len = LEN[group]; probe.w = WIDTH[group];
      if (agents.some((a) => boxesOverlap(probe, a, GAP))) continue; // (never born inside another)
      const drv = 0.85 + 0.15 * r();
      const a = { id: nextId++, kind, group, len: LEN[group], w: WIDTH[group], e, dir, s, v: 0.8 * limitOf(e, group) * Math.min(1, VEH[kind].speed) * drv, lane, alpha: 0, x: tmp[0], y: tmp[1], h: tmp[2],
        state: "in", wait: 0, drv, next: null, rnd: rng(seed * 7919 + nextId) };
      agents.push(a);
      return a;
    }
    return null;
  }
  const desired = (a, e) => limitOf(e, a.group) * Math.min(1, VEH[a.kind].speed) * a.drv; // never over the limit

  function chooseNext(a) {
    const n = endNode(a.e, a.dir), node = g.nodes[n], inH = a.h;
    const all = node.e.filter((id) => id !== a.e.id || node.e.length === 1);
    // one-way roads and OSM turn restrictions; when nothing is left (a mapping gap) any road out is taken
    const legal = all.filter((id) => { const e = g.edges[id]; return canGo(e, e.a === n ? 1 : -1) && !forbidden(g.restr, a.e.id, n, id, a.group); });
    // nothing legal on the mapped graph (a one-way street at the scene's edge, a mapping gap): the vehicle leaves there
    if (!legal.length && g.mapped) return { out: true };
    const opts = legal.length ? legal : all;
    if (!opts.length) return { e: a.e, dir: -a.dir }; // dead end: turn round
    let tot = 0;
    const w = opts.map((id) => {
      const e = g.edges[id], h = outHeading(e, n), c = Math.cos(h - inH); // 1 straight, −1 back
      tot += (0.3 + Math.max(0, c) * 2) * [3, 2.5, 2, 1.5, 1][e.cls] * (g.nodes[e.a === n ? e.b : e.a].e.length > 1 ? 1 : 0.15);
      return tot;
    });
    const u = a.rnd() * tot, e = g.edges[opts[w.findIndex((x) => x >= u)]];
    return { e, dir: e.a === n ? 1 : -1 };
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
    byId.clear(); entered.clear();
    for (const a of agents) { put(lanes, lk(a.e, a.dir, a.lane), a); byId.set(a.id, a); }
    const nl = used.length;
    for (let j = 0; j < nl; j++) { const l = used[j]; if (l.length > 1) l.sort(byS); for (let i = 0; i < l.length; i++) l[i].li = i; }
    // who approaches which node (for yielding)
    for (const a of agents) {
      const rem = a.e.len - a.s;
      if (rem > 45) continue;
      a.eta = rem / Math.max(a.v, 0.5);
      put(appr, endNode(a.e, a.dir), a);
    }
    for (const a of agents) {
      const P = IDM[a.group], e = a.e, rem = e.len - a.s;
      if (!a.next && rem < 60) a.next = chooseNext(a);
      const v0 = desired(a, e);
      let gap = Infinity, dv = 0;
      const lead = (s2, len2, v2) => { const gp = s2 - len2 / 2 - a.len / 2; if (gp < gap) { gap = gp; dv = a.v - v2; } };
      const own = lanes.get(lk(e, a.dir, a.lane)), i = a.li;
      if (i + 1 < own.length) { const b = own[i + 1]; lead(b.s - a.s, b.len, b.v); }
      else if (a.next?.e) { // the first one on the next edge
        const ne = a.next.e, nl = lanes.get(lk(ne, a.next.dir, Math.min(a.lane, lanesOf(ne, a.next.dir) - 1)));
        if (nl?.length) lead(rem + nl[0].s, nl[0].len, nl[0].v);
      }
      for (const o of obstacles) { // the player's vehicle (or anything else on the road) ahead in this lane
        const dx = o.x - a.x, dy = o.y - a.y, f = dx * Math.cos(a.h) + dy * Math.sin(a.h), l = -dx * Math.sin(a.h) + dy * Math.cos(a.h);
        if (f > 0 && f < 40 && Math.abs(l) < (o.r || 1) + 1.2) lead(f, 2 * (o.r || 1), o.v || 0);
      }
      // junction: a stop line SL m before the node
      const n = endNode(e, a.dir), SL = rem < 45 ? stopLine(g, n) : STOP;
      let stop = false;
      if (rem < 45 && rem > SL - 1) {
        const L = lightAt(g, n, e.id, t);
        if (L === "red") stop = true;
        else if (L === "yellow") stop = a.v * a.v / (2 * P.b) < rem - SL; // stop if it can, comfortably
        else if (!L && g.nodes[n].e.length > 2 && a.wait < 6) {
          const me = a.eta, h = holders.get(n);
          if (h != null && h !== a.id) { const ha = byId.get(h); stop = !!ha && ha.e !== e && !(ha.prevE === e); }
          if (!stop && me < 6) for (const o of appr.get(n)) {
            if (o === a || o.e === e || o.eta > 4) continue;
            if (o.e.cls < e.cls || (o.e.cls === e.cls && (o.eta < me || (o.eta === me && o.id < a.id)) && o.wait <= a.wait + 6)) { stop = true; break; }
          }
        }
        if (stop) lead(rem - SL + a.len / 2, 0, 0);
      }
      // IDM
      const ss = P.s0 + Math.max(0, a.v * P.T + (a.v * dv) / (2 * Math.sqrt(P.a * P.b)));
      let acc = P.a * (1 - (a.v / Math.max(v0, 0.1)) ** 4 - (gap < Infinity ? (ss / Math.max(gap, 0.1)) ** 2 : 0));
      acc = Math.max(acc, -9);
      a.v = Math.max(0, a.v + acc * dt);
      if (gap < Infinity) a.v = Math.min(a.v, Math.max(0, gap) / dt); // never through the one in front
      a.wait = a.v < 0.3 && stop ? a.wait + dt : stop ? a.wait : 0;
      // never into another body (a junction's crossing paths, merging lanes, the corner of a bend): where the move
      // would end, the body must not overlap one it did not overlap before; else it waits this step
      if (a.v > 0) {
        const s1 = a.s + a.v * dt, nx = s1 < e.len ? null : a.next || (a.next = chooseNext(a));
        if (!nx) pointAt(e, s1, a.dir, laneOff(e, a.dir, a.lane), tmp);
        else if (nx.e) pointAt(nx.e, s1 - e.len, nx.dir, laneOff(nx.e, nx.dir, Math.min(a.lane, lanesOf(nx.e, nx.dir) - 1)), tmp);
        else pointAt(e, e.len, a.dir, laneOff(e, a.dir, a.lane), tmp);
        probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2];
        a.by = blocked(a); if (a.by) a.v = 0;
      }
      // boxed in (two noses in one junction, each waiting for the other): after BOXED s the vehicle leaves the traffic
      // (fades out like one leaving the map; a new one is born elsewhere). ponytail: no junction reservation or turn
      // paths; reserve the junction box if the fades show
      a.boxed = a.by ? (a.boxed || 0) + dt : 0;
      if (a.boxed > BOXED && a.state !== "out") { a.state = "out"; a.leaving = true; }
      const sOld = a.s;
      a.s += a.v * dt;
      if (a.s >= a.e.len && (a.next || (a.next = chooseNext(a))).out) { a.s = a.e.len - 0.01; a.v = 0; a.state = "out"; a.leaving = true; } // leaves the map
      if (a.s >= a.e.len) { // into the next edge, unless its lane's tail (or one that merged in this step) is too close
        const nx = a.next || chooseNext(a), nk = lk(nx.e, nx.dir, Math.min(a.lane, lanesOf(nx.e, nx.dir) - 1));
        const tail = Math.min(lanes.get(nk)?.[0]?.s ?? Infinity, entered.get(nk) ?? Infinity), s1 = a.s - a.e.len;
        if (tail - s1 < a.len + 1) { a.s = a.e.len - 0.01; a.v = 0; }
        else entered.set(nk, s1 - a.len);
      }
      if (a.s >= a.e.len) {
        const nx = a.next || chooseNext(a);
        holders.set(n, a.id); a.prevE = a.e; a.held = n;
        a.s -= a.e.len; a.e = nx.e; a.dir = nx.dir; a.lane = Math.min(a.lane, lanesOf(a.e, a.dir) - 1); a.next = null; a.wait = 0;
        if (a.s >= a.e.len) a.s = a.e.len - 0.01;
      }
      if (a.held != null && (a.s > stopLine(g, a.held) + HOLD || startNode(a.e, a.dir) !== a.held)) { if (holders.get(a.held) === a.id) holders.delete(a.held); a.held = null; }
      pointAt(a.e, a.s, a.dir, laneOff(a.e, a.dir, a.lane), tmp);
      if (a.e === e && a.s !== sOld) { // held back on its edge (the next lane's tail, the map's end): not where the guard looked
        probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2];
        if (blocked(a)) { a.s = sOld; a.v = 0; pointAt(a.e, a.s, a.dir, laneOff(a.e, a.dir, a.lane), tmp); }
      }
      a.x = tmp[0]; a.y = tmp[1]; a.h = tmp[2];
      recell(a);
      // fade
      const d = Math.hypot(a.x - focus.x, a.y - focus.y);
      if (a.state !== "out" && d > radius * 1.05) a.state = "out";
      if (a.state === "in") { a.alpha = Math.min(1, a.alpha + dt / FADE); if (a.alpha >= 1) a.state = "live"; }
      else if (a.state === "out") { if (d < radius * 0.95 && !a.leaving) a.state = "in"; else a.alpha = Math.max(0, a.alpha - dt / FADE); }
    }
    for (let k = agents.length - 1; k >= 0; k--) if (agents[k].state === "out" && agents[k].alpha <= 0) {
      const a = agents[k];
      if (a.held != null && holders.get(a.held) === a.id) holders.delete(a.held);
      ev.push({ type: "despawn", id: a.id }); agents.splice(k, 1);
    }
    for (let k = 0; k < 2 && agents.length < max; k++) { const a = spawn(focus, Number.isFinite(radius) ? radius * 0.55 : 0); if (a) ev.push({ type: "spawn", id: a.id }); }
    return ev;
  }
  /** Place an agent (scripted scenes, tests): {e, dir, s, kind (VEH index, default a sedan), v}. */
  function add({ e, dir = 1, s = 0, kind = VEH.findIndex((k) => k.id === "sedan"), v = 0, lane = null }) {
    const group = VEH[kind].cls, nl = lanesOf(e, dir), ln = lane ?? (nl > 1 && group !== "bike" ? 0 : nl - 1);
    pointAt(e, s, dir, laneOff(e, dir, ln), tmp);
    const a = { id: nextId++, kind, group, len: LEN[group], w: WIDTH[group], e, dir, s, v, lane: ln, alpha: 1, x: tmp[0], y: tmp[1], h: tmp[2], state: "live", wait: 0, drv: 1, next: null, rnd: rng(seed * 7919 + nextId) };
    agents.push(a);
    return a;
  }
  function populate(focus) { for (let k = 0; k < max * 4 && agents.length < max; k++) spawn(focus, 0); }
  return { agents, step, populate, add, get holders() { return holders; }, set max(m) { max = m; }, get max() { return max; } };
}
