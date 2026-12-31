// Traffic going round what stands in the road and does not drive on by itself: a wreck, a vehicle left there, a person
// lying down (owner 2026-12-23). Only obstacles that carry `pass` count (the role-play's; the 2D map sends none, and
// without one traffic.js never comes here): pass true = at rest, passed when the room beside it is free; false = still
// sliding, waited for. Pure; used by traffic.js alone.
// A vehicle keeps to its lane until it is beside free room on the carriageway (its own lanes or the oncoming ones): wide
// enough past every such thing up to where it is back in its lane, nobody standing or coming there; it goes round at
// PASS_V m/s at most and turns back in. The oncoming ones wait short of the stretch it uses. Otherwise it waits a few
// metres back, so it has room to steer out.
import { laneOff, laneW, lanesOf, openLane, pointAt } from "./graph.js";

const SIDE = 0.35; // m kept beside the thing
const BERTH = 1.2, SEE = 30; // m kept beside a person who lies there, where there is room for it; from so far on they slow down for them, in whichever lane (ours, no count found)
const SLOPE = 0.45; // m sideways per m driven, at most
const CREEP = 0.3; // m/s sideways, at least (a vehicle that stopped too close still gets out)
const PASS_V = 5; // m/s
const ROOM = 4; // m farther back than behind a vehicle: the room to steer out
const PATIENCE = 8; // s: after that it goes when the oncoming ones can brake comfortably, not only when none is near
const SOLID = 9; // m before a junction where a middle line is solid (ext/game/geom.js markings)
const NEAR = 12; // m from the centre line: farther off it is not on this road

/** The nearest place on edge e (from a) to (x, y): {s, off (m right of a → b)}, or null (past an end, or far off). */
export function project(e, x, y, r) {
  let best = null, bd = NEAR;
  for (let i = 0, last = e.cum.length - 2; i <= last; i++) {
    const ax = e.pts[2 * i], ay = e.pts[2 * i + 1], l = e.cum[i + 1] - e.cum[i];
    if (l < 1e-6) continue;
    const ux = (e.pts[2 * i + 2] - ax) / l, uy = (e.pts[2 * i + 3] - ay) / l, t = (x - ax) * ux + (y - ay) * uy;
    if ((i === 0 && t < -r) || (i === last && t > l + r)) continue;
    const k = Math.max(i ? 0 : -Infinity, Math.min(i < last ? l : Infinity, t)) /* (the first piece of several ends where the next begins: a thing far past the road's end lay on its straight line, before the start for those who drove in, and they stood for good) */, d = Math.hypot(ax + ux * k - x, ay + uy * k - y);
    if (d < bd) { bd = d; best = { s: e.cum[i] + k, off: 0, r }; }
  }
  // (against the way as it is driven: its bends are rounded, up to 1.5 m inside the line's corner)
  if (best) for (let i = 0; i < 2; i++) {
    const [px, py, h] = pointAt(e, best.s, 1, 0), c = Math.cos(h), n = Math.sin(h), f = (x - px) * c + (y - py) * n;
    best.off = (x - px) * n - (y - py) * c;
    if (best.s > 0 && best.s < e.len) { const at = best.s + f; if (at < -r || at > e.len + r) return null; /* (past the end of a short bent one: not on it) */ best.s = Math.max(0, Math.min(e.len, at)); }
  }
  return best;
}

/** createPass({agents, LAT (m/s sideways by group), CURVE (m of a turn's curve before a node), line(a): where in its lane it rides (a two-wheeler beside the middle: back there it must clear the next thing too)}) → the step's helper:
 *  begin(obstacles) → any such thing here?; steer(a, dt) → the speed it may go (m/s); lead(a, lead); hit(b, was). */
export function createPass({ agents, LAT, CURVE, line = (a) => laneOff(a.e, a.dir, a.lane) }) {
  let all = [], out = [], walls = [], caught = new Set(); // (caught: those a wall was found round (o.wall: the houses come after the traffic): no wall holds them until they are out of it)
  const onEdge = new Map(), views = [];
  const slot = (dir) => (dir > 0 ? 0 : 1);
  /** The things on edge e as a vehicle going dir meets them, by s. */
  function things(e, dir) {
    let v = onEdge.get(e);
    if (!v) {
      const f = [];
      for (const o of all) { const p = project(e, o.x, o.y, o.r); if (p) { p.pass = o.pass; p.wall = o.wall; p.hurt = o.hurt; p.by = o.by; f.push(p); } }
      const b = f.map((p) => ({ ...p, s: e.len - p.s, off: -p.off })), by = (p, q) => p.s - q.s;
      onEdge.set(e, (v = [f.sort(by), b.sort(by)]));
    }
    return v[slot(dir)];
  }
  // Never over a solid middle line (QCVN 41:2024 appendix G, 1.2 and 1.3): two of them where there are two lanes each way.
  // ponytail: by the class and lanes the drawn lines are derived from; a measured street's own painted line is not read here
  const solid = (e, dir) => lanesOf(e, dir) + lanesOf(e, -dir) >= 4;
  const beside = (a, o, x, berth = SIDE) => Math.abs(o.off - x) < o.r + a.w / 2 + (o.hurt ? berth : SIDE);
  /** m/s at which a goes past somebody lying there: most at a walk to a slow ride, one in ten hardly slows down (it is chance, by nobody's kind). */
  const calm = (a) => { const u = (a.id * 0.618034) % 1; return u > 0.9 ? 7 : 2 + 1.8 * u; };
  /** The way round what stands before a: {off, end (the last thing's far side), to (back in the lane)}, or null. */
  function plan(a, D, first, berth) {
    const e = a.e, home = laneOff(e, a.dir, a.lane), own = line(a), from = Math.min(a.s, first.s - first.r) - a.len / 2;
    const one = e.oneway ? (lanesOf(e, a.dir) * laneW(e)) / 2 : 0, lo = one ? -one : solid(e, a.dir) ? 0 : -lanesOf(e, -a.dir) * laneW(e), hi = one || lanesOf(e, a.dir) * laneW(e);
    const ways = [];
    for (const side of [-1, 1]) {
      let x = home, end = first.s + first.r, ok = true;
      for (let i = 0; i < 24; i++) { // (past one, then past the next one that it would meet there or on the way back)
        const to = end + Math.abs(x - home) / SLOPE + a.len, o = D.find((p) => p.s + p.r > from && p.s - p.r < to && (beside(a, p, x, berth) || (p.s + p.r > end && (beside(a, p, home, berth) || beside(a, p, own, berth)))));
        if (!o) break;
        if (!o.pass) { ok = false; break; }
        if (beside(a, o, x, berth)) x = o.off + side * (o.r + a.w / 2 + (o.hurt ? berth : SIDE) + 0.01);
        end = Math.max(end, o.s + o.r);
        if (i === 23) ok = false;
      }
      const to = end + Math.abs(x - home) / SLOPE + a.len;
      if (ok && x - a.w / 2 >= lo && x + a.w / 2 <= hi && to < e.len - CURVE && (one || x - a.w / 2 >= 0 || !(e.cls <= 2 && e.len > 40) || (a.s > SOLID && to < e.len - SOLID))) ways.push({ off: x, end, to });
    }
    return ways.sort((p, q) => Math.abs(p.off - home) - Math.abs(q.off - home)).find((w) => free(a, w, home, first)) || null;
  }
  /** Is the room for way w free of the others: beside it, behind (coming up there), and oncoming? */
  function free(a, w, home, first) {
    const lo = Math.min(a.off, w.off), hi = Math.max(a.off, w.off), T = (w.to - a.s) / (PASS_V * 0.7) + 2, tired = a.held > PATIENCE;
    for (const q of agents) {
      if (q === a) continue;
      const m = (q.w + a.w) / 2 + SIDE;
      if (q.e === a.e && q.dir === a.dir) {
        const d = q.s - a.s, half = (q.len + a.len) / 2, swept = q.off > lo - m && q.off < hi + m;
        if (d > 0) {
          if (q.dodge || q.s - q.len / 2 > w.to) continue; // (on its way round before a; or past the place it is back)
          if (Math.abs(q.off - w.off) < m && q.v < 2) return false; // stands in the room
          if (Math.abs(q.off - home) < m && (q.s < first.s || q.v < 2)) return false; // (before a in the queue, or in the way back)
        } else if (swept && Math.abs(q.off - a.off) >= (q.w + a.w) / 2 && -d - half < Math.max(2, (q.v - a.v) * 2 + 1)) return false; // coming up beside
        else if (d > -half && swept && Math.abs(q.off - w.off) < m) return false; // alongside
        continue;
      }
      let s, x; // (an oncoming one, or one about to turn in toward a: in a's frame)
      if (q.e === a.e) { s = a.e.len - q.s; x = -q.off; } else if (q.next?.e === a.e && q.next.dir === -a.dir) { s = a.e.len + q.e.len - q.s; x = -laneOff(a.e, -a.dir, openLane(a.e, -a.dir, q.lane)); } else continue;
      const y = q.dodge && q.e === a.e ? -q.dodge.off : x;
      if (Math.max(x, y) <= lo - m || Math.min(x, y) >= hi + m || s + q.len / 2 < a.s - a.len / 2) continue;
      if (s - q.len / 2 < w.to + 3 + (tired ? q.v * 1.5 + (q.v * q.v) / 4 : q.v * T)) return false;
    }
    return true;
  }
  function begin(obstacles) {
    all = obstacles.filter((o) => o.pass !== undefined);
    onEdge.clear();
    walls = all.filter((o) => o.wall); caught.clear(); if (walls.length) for (const a of agents) if (inWall(a)) caught.add(a);
    out = agents.filter((a) => a.dodge);
    return all.length > 0 || out.length > 0;
  }
  /** Decide and follow the way round (a.dodge {off, end, to, back}); → the speed a may go meanwhile. */
  function steer(a, dt) {
    const D = before(a); let v = way(a, D, dt);
    for (const o of D) if (o.hurt && o.s - a.s > -1.5 && o.s - a.s < SEE && Math.abs(o.off - a.off) < 5) { const c = calm(a); v = Math.min(v, Math.sqrt(c * c + 3 * Math.max(0, o.s - o.r - a.s - 4))); }
    return D.some((o) => o.hurt && o.by === a.id && Math.abs(o.s - a.s) < SEE) ? 0 : v; // (whoever struck them stays where it stopped until they are on their feet and away: Law 36/2024/QH15 art. 80(1))
  }
  function way(a, D, dt) {
    const home = laneOff(a.e, a.dir, a.lane);
    if (a.dodge) {
      const w = a.dodge;
      if (w.back || a.s - a.len / 2 > w.end + 0.3) { w.off = line(a); w.back = true; } // (to where it rides in its lane, not the lane's middle: others stand there)
      if (w.back && Math.abs(a.off - w.off) < 0.05) { a.dodge = null; return Infinity; }
      const d = Math.abs(w.off - a.off), lo = Math.min(a.off, w.off), hi = Math.max(a.off, w.off);
      let v = PASS_V;
      if (d > 0.05) for (const o of D) if (o.s > a.s && beside(a, o, Math.max(lo, Math.min(hi, o.off)))) { const gp = o.s - o.r - a.s - a.len / 2 - 0.4; v = Math.min(v, gp > d / SLOPE ? (gp * LAT[a.group]) / d : Math.max(0, (gp * CREEP) / d)); } // (steered out by the time it is there; too close: sideways first)
      return (w.v = v);
    }
    const first = D.find((o) => o.s > a.s && o.s - a.s < 40 && (beside(a, o, a.off, BERTH) || beside(a, o, home, BERTH)));
    if (!first) { a.held = 0; return Infinity; }
    a.held = a.v < 0.5 ? (a.held || 0) + dt : a.held || 0;
    a.look = (a.look || 0) - dt;
    if (first.pass && !a.cvOut && a.look <= 0) {
      a.look = 0.4;
      const w = (first.hurt && plan(a, D, first, BERTH)) || plan(a, D, first, SIDE);
      if (w) { a.dodge = w; out.push(a); }
    }
    return Infinity;
  }
  /** What a must not run into: the things before it here and just into its next edge, the end of the stretch an oncoming
   *  one uses to go round, the oncoming ones while it is on their side, and the node until it is back in its lane. */
  function lead(a, to) {
    const rem = a.e.len - a.s, w = a.dodge, half = a.len / 2;
    for (const o of before(a)) {
      if (o.s <= a.s || o.s - a.s > 40 || !(w ? beside(a, o, w.off) && !w.back : beside(a, o, a.off) || beside(a, o, laneOff(a.e, a.dir, a.lane)))) continue;
      const gp = o.s - o.r - a.s - half;
      to(w ? gp : a.v < 1 && gp < ROOM ? 0 : Math.max(gp - ROOM, Math.min(o.pass ? gp : Math.max(gp, (a.v * a.v) / 16), (a.v * a.v) / 6)), 0); // (ROOM back; nearer only as its brakes need it. One that slides here: hard on the brakes, never stopped dead)
      break;
    }
    const nx = a.next;
    if (nx?.e && rem < 40) {
      const x = laneOff(nx.e, nx.dir, openLane(nx.e, nx.dir, a.lane));
      if (!caught.has(a)) for (const o of things(nx.e, nx.dir)) if (beside(a, o, x)) { to(rem + o.s - o.r - half, 0); break; }
    }
    if (w?.v < 0.05) to(0, 0);
    if (w && rem > CURVE + 1 && Math.abs(a.off - line(a)) > 0.05) to(Math.max(0, rem - CURVE - 1.2), 0); // (nearer than that nobody moves sideways any more, traffic.js: one stopped there 14 cm off its place, for good)
    for (const q of out) {
      if (q === a || !q.dodge) continue;
      const here = q.e === a.e && q.dir === -a.dir, m = (q.w + a.w) / 2 + SIDE;
      if (!here && !(nx?.e === q.e && nx.dir === -q.dir && rem < 40)) continue;
      const x = here ? a.off : laneOff(q.e, -q.dir, openLane(q.e, -q.dir, a.lane)), s0 = here ? a.s : -rem;
      const lo = Math.min(-q.off, -q.dodge.off), hi = Math.max(-q.off, -q.dodge.off);
      if (x <= lo - m || x >= hi + m || s0 - half > q.e.len - q.s + q.len / 2) continue;
      const far = q.e.len - q.dodge.to - s0 - half; // (short of the stretch; inside it already: short of the vehicle)
      to(far > 0 ? far : q.e.len - q.s - q.len / 2 - s0 - half, 0);
    }
    if (w) for (const q of agents) if (q.e === a.e && q.dir === -a.dir) {
      const gp = a.e.len - q.s - a.s - half - q.len / 2;
      if (gp > -1 && gp < 40 && Math.abs(-q.off - a.off) < (q.w + a.w) / 2 + (a.idle > 4 ? 0.02 : 0.1)) to(gp, 0); // (face to face they stood for good over 7 cm: past each other at a walk, as near as they fit)
    }
  }
  const inWall = (b) => walls.some((o) => Math.abs(o.x - b.x) < 12 && Math.abs(o.y - b.y) < 12 && touch(b, o)), before = (a) => { const D = things(a.e, a.dir); return caught.has(a) ? D.filter((o) => !o.wall) : D; };
  /** Would body b touch one of the things (that it did not touch at `at`)? */
  function hit(b, at) {
    const free = at && walls.length && inWall(at);
    for (const o of all) if (!(free && o.wall) && touch(b, o) && !(at && touch(at, o))) return true;
    return false;
  }
  function touch(b, o) {
    const dx = o.x - b.x, dy = o.y - b.y, c = Math.cos(b.h), s = Math.sin(b.h);
    return Math.hypot(Math.max(0, Math.abs(dx * c + dy * s) - b.len / 2), Math.max(0, Math.abs(dy * c - dx * s) - b.w / 2)) < o.r + 0.05;
  }
  /** Is somebody going round something on edge e? */
  const used = (e) => out.some((q) => q.e === e);
  /** m/s sideways while it goes round. */
  const slide = (a) => Math.max(CREEP, Math.min(LAT[a.group], SLOPE * a.v));
  return { begin, steer, lead, hit, used, slide };
}
