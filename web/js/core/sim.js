// core/sim: one seeded traffic sim per scene on the world core's road graph, shared by both views. Pure (no DOM);
// tested by sim.test.mjs. Same scene + same time ⇒ same agents, in the 2D atlas (sampled, at street zoom) and in the
// 3D role-play (in full, near the player):
// - absolute time (Unix seconds) is cut into WINDOW-long windows; each window starts from a population placed by the
//   seed hashStr(`${scene}:${window}`) over the whole scene (weighted by length × lanes × class), then the agents
//   drive by the rules of ext/game/drive/traffic.js (IDM car following, lights, yielding, one-way streets, OSM turn
//   restrictions) in fixed steps of DT, so any view that joins at time t computes the very state the others have;
// - between steps positions are interpolated (rendering at any frame rate); at a window change the new population
//   fades in over FADE s while the old one fades out (the only moment the traffic re-sorts itself: a stated rule);
// - the 3D player's vehicle brakes the agents behind it (obstacles): near the player the state then differs from the
//   2D view until the next window (stated; the 2D map never shows the player).
// Budget: N = DENSITY vehicles per lane-km of the drivable graph, capped at MAX_AGENTS, the same on every device.
import { createTraffic } from "./traffic.js";
import { hashStr } from "./util.js";

export const WINDOW = 120, DT = 0.5, FADE = 3; // s
export const DENSITY = 6, MAX_AGENTS = 1800; // ponytail: a merge right behind one that had to wait can still overlap for a step (~0.02 % of agent samples); lane changes not modelled // vehicles per lane-km (illustrative), cap

/** Seed of a scene's window k. */
export const simSeed = (scene, k) => hashStr(`${scene}:${k}`);

/** The population size for a graph: DENSITY × lane-km (both directions), capped. */
export function populationOf(g) {
  let lk = 0;
  for (const e of g.edges) lk += (e.len / 1000) * ((e.lanesF ?? e.lanes) + (e.lanesB ?? e.lanes));
  return Math.max(10, Math.min(MAX_AGENTS, Math.round(lk * DENSITY)));
}

/**
 * createWorldSim(graph, {scene, year, tourist, max}) → {
 *   advance(t, budgetMs = Infinity, obstacles = []) → true when caught up with t (false: call again; warm-up in slices),
 *   agents (after advance): [{id, kind, group, x, y, h, alpha, e, dir, lane, len}] interpolated at t,
 *   window, max, steps (total sim steps run) }.
 * `id`s are stable within a window and unique across windows (window × 1e5 + the agent's id).
 */
export function createWorldSim(g, { scene, year = null, tourist = false, max = populationOf(g) } = {}) {
  let cur = null, old = null, steps = 0;
  const out = [], pool = [];
  const F = { x: 0, y: 0 };
  function open(k) {
    const sim = createTraffic(g, { seed: simSeed(scene, k), max, radius: Infinity, year, tourist, maxDt: DT });
    sim.populate(F);
    for (const a of sim.agents) { a.alpha = 1; a.state = "live"; }
    return { k, sim, t: k * WINDOW, prev: new Map() };
  }
  function step(w, obstacles) {
    for (const a of w.sim.agents) { let p = w.prev.get(a.id); if (!p) w.prev.set(a.id, (p = [0, 0, 0])); p[0] = a.x; p[1] = a.y; p[2] = a.h; }
    w.sim.step(DT, w.t + DT, F, obstacles); // (radius ∞: nothing fades by distance; one leaving the map fades, a new one fades in)
    w.t += DT; steps++;
  }
  function emit(w, t, alpha) {
    const f = Math.max(0, Math.min(1, 1 - (w.t - t) / DT)); // w.t ≥ t > w.t − DT
    for (const a of w.sim.agents) {
      const p = w.prev.get(a.id);
      let x = a.x, y = a.y, h = a.h;
      if (p && f < 1) {
        x = p[0] + (a.x - p[0]) * f; y = p[1] + (a.y - p[1]) * f;
        let dh = a.h - p[2]; dh -= Math.round(dh / (2 * Math.PI)) * 2 * Math.PI; h = p[2] + dh * f;
      }
      const o = pool[out.length] || (pool[out.length] = {}); // (reused objects: no garbage per frame)
      o.id = w.k * 1e5 + a.id; o.kind = a.kind; o.group = a.group; o.x = x; o.y = y; o.h = h; o.alpha = alpha * a.alpha;
      o.e = a.e; o.dir = a.dir; o.lane = a.lane; o.len = a.len; o.v = a.v;
      out.push(o);
    }
  }
  function advance(t, budgetMs = Infinity, obstacles = []) {
    const k = Math.floor(t / WINDOW), t0 = performance.now();
    if (!cur || cur.k !== k) {
      old = cur && cur.k === k - 1 && t - k * WINDOW < FADE ? cur : null;
      cur = open(k);
    }
    if (old && t - k * WINDOW >= FADE) old = null;
    // fixed steps up to the step that covers t (interpolation needs the state just after t)
    for (const w of old ? [old, cur] : [cur]) {
      while (w.t < t) { step(w, obstacles); if (performance.now() - t0 > budgetMs) return false; }
    }
    out.length = 0;
    const fin = Math.min(1, (t - k * WINDOW) / FADE);
    emit(cur, t, old ? fin : 1);
    if (old) emit(old, t, 1 - fin);
    return true;
  }
  return { advance, agents: out, get window() { return cur?.k ?? null; }, max, get steps() { return steps; }, get sim() { return cur?.sim ?? null; } };
}
