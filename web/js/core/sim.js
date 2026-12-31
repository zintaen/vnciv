// core/sim: one seeded traffic sim per scene on the world core's road graph, shared by both views. Pure (no DOM);
// tested by sim.test.mjs.
// - It runs on for as long as somebody has it open (core/simworker.js shares one per scene and page: the 2D atlas, sampled, at
//   street zoom, and the 3D role-play, in full, near the player, draw the same agents), by the rules of core/traffic.js in fixed
//   steps of DT. It is populated once, over the whole scene (weighted by length × lanes × class); from then on vehicles come in and leave
//   where the map ends, or come out of a yard where nobody can see it (view), so that none appears or vanishes in sight;
// - its number is `max`: it may be set at any time, by the hour of the day too; the traffic grows or thins out to it as they come and go;
// - it has a clock of its own that never jumps. The lights follow the time of day: when the views' time has jumped (the tab slept, over
//   PAUSE s), the vehicles go on from where they stood and only the lights' time moves on;
// - between steps positions are interpolated (rendering at any frame rate);
// - the 3D player's vehicle brakes the agents behind it (obstacles).
// Two pages do not show the same agents: each has its own run (online play would need one server's run for all).
// Budget: N = one vehicle under way for every PER_VEHICLE people of the square, SPARSE to DENSITY of them per lane-km of the drivable graph, capped at MAX_AGENTS, the same on every device.
import { createTraffic } from "./traffic.js";
import { vnHour } from "./law.js";
import { hashStr } from "./util.js";

export const DT = 0.5, PAUSE = 5, AHEAD = 0.25; // s (AHEAD: a page that waits for the worker moves them on by itself, at most so long)
export const DENSITY = 6, SPARSE = 2, PER_VEHICLE = 100, MAX_AGENTS = 1800; // vehicles per lane-km at most and at least, people per vehicle (illustrative: a small town is not as full as TP.HCM), cap

/** To a lane-km: so many of the usual mix at most, at any hour; at the height of the rush, where many live (CROWD × their vehicles by PER_VEHICLE), up to FULL, those above
 *  the usual ones motorbikes; RUSH_MAX in all (what a step costs). Ours, measured on TP.HCM and Hà Nội at 17:15: at 9 they drive 18 to 19 km/h and 2 to 4 % stand over 45 s. */
export const USUAL = 3.8, FULL = 9, CROWD = 1.5, RUSH_MAX = 3100; const CALM = 0.35; // (of the way from the usual number to the peak's: up to there it is no rush hour; noon is at 0.3)
const laneKm = (g) => { let lk = 0; for (const e of g.edges) lk += (e.len / 1000) * ((e.lanesF ?? e.lanes) + (e.lanesB ?? e.lanes)); return lk; };

/** The population size for a graph: by its people and its lane-km (both directions); DENSITY where nobody was counted. */
export function populationOf(g) {
  const lk = laneKm(g);
  return Math.max(10, Math.min(MAX_AGENTS, Math.round(g.people ? Math.max(lk * SPARSE, Math.min(lk * DENSITY, g.people / PER_VEHICLE)) : lk * DENSITY)));
}

/** How full the streets are by the hour of a working day, 1 at mid-morning: [hour, times]. The hours of the two rushes are those the cities know (about 7 to 8:30
 *  and 16:30 to 19); the heights are ours, no count by the hour was found (illustrative). */
const DAY = [[0, 0.12], [4, 0.1], [5, 0.3], [6, 0.8], [7, 1.6], [8, 1.6], [9, 1.15], [10, 1], [11.5, 1.2], [13, 1], [15.5, 1.1], [16.5, 1.5], [17.25, 1.7], [18.5, 1.6], [19.5, 1.2], [21, 0.8], [22.5, 0.4], [24, 0.12]];
export const PEAK = Math.max(...DAY.map((d) => d[1]));
/** The same for a square whose usual number is n: a small town's rush is milder (full from BIG vehicles on), and so is a weekend's. */
const BIG = 900;
export function demandAt(hour, weekend = false, n = BIG) {
  let i = 1; while (DAY[i][0] < hour) i++;
  const [h0, a] = DAY[i - 1], [h1, b] = DAY[i], x = a + ((b - a) * (hour - h0)) / (h1 - h0);
  return x <= 1 ? x : 1 + (x - 1) * Math.min(1, 0.4 + (0.6 * n) / BIG) * (weekend ? 0.5 : 1);
}
/** The number at an hour: the usual one (at most what leaves room for the rush under the cap) times demandAt. */
export const numberAt = (n, hour, weekend = false) => Math.max(1, Math.round(Math.min(n, MAX_AGENTS / PEAK) * demandAt(hour, weekend, n)));

/**
 * createWorldSim(graph, {scene, year, tourist, region, max, seed}) → {
 *   advance(t, budgetMs = Infinity, obstacles = [], view = null) → true when caught up with t (Unix s; false: call again: it steps in
 *     slices); view {x, y, r, hour}: who looks sees no farther than r (none given: anywhere may be in sight), and what time their world has (none: the real one's in Vietnam),
 *   agents (after advance): [{id, kind, group, x, y, h, alpha, e, dir, lane, len, w (m: the kind's catalog size)}] interpolated at t,
 *   max (the usual number, settable; byHour: by the hour of day more or fewer, numberAt), steps (sim steps run), sim (core/traffic.js, once started), wall (the views' time of its last step), next (its own clock's next one), left (s from the t asked to its last step) }.
 * seam: {inside, pass, share() → the part of its streets that are its own} where other traffic goes on (core/simworker.js).
 * @param {any} g
 * @param {{scene?: string, year?: number | null, tourist?: boolean, region?: string | null, max?: number, urgent?: number | null, seed?: number, byHour?: boolean, id0?: number, seam?: any}} [opts]
 */
export function createWorldSim(g, { scene, year = null, tourist = false, region = null, max = populationOf(g), urgent = null, seed = 0, byHour = true, id0 = 1, seam = null } = {}) {
  let sim = null, T = 0, off = 0, steps = 0, left = 0, ahead = false; // (T: its own clock at the last step; off: the views' time less it)
  const out = [], pool = [], F = { x: 0, y: 0 };
  const lk = laneKm(g), most = Math.max(10, lk * USUAL), top = Math.min(RUSH_MAX, lk * Math.max(USUAL, Math.min(FULL, (CROWD * (g.people || 0)) / PER_VEHICLE / lk)));
  const part = () => (seam?.share?.() ?? 1) * (typeof document === "undefined" ? 1 : 0.5); // (no worker, on the page's own thread: half of them, a step falls into one frame)
  const wanted = (t, view) => { // → [the usual ones, with the rush hour's motorbikes]
    if (!byHour) return [max * part(), max * part()];
    const hour = view?.hour ?? vnHour(t), weekend = (Math.floor((t / 3600 + 7) / 24) + 4) % 7 % 6 === 0, n = Math.min(most, numberAt(max, hour, weekend)); // (day 0 was a Thursday; 0 Sunday, 6 Saturday)
    return [n * part(), (n + Math.max(0, demandAt(hour, weekend, max) - 1) / (PEAK - 1) * Math.max(0, top - n)) * part()];
  };
  const full = Math.max(0, Math.min(1, (top / lk - USUAL) / (FULL - USUAL))); // (how much of a rush hour the place has at all: by its people)
  const fill = (t, view) => { const [n, all] = wanted(t, view); sim.max = Math.round(all); sim.more = 1 - n / all; const b = Math.max(0, all - n) / Math.max(1, (top - n) * part()); sim.rush = full * Math.max(0, (b - CALM) / (1 - CALM)); }; // (by day, between the rushes, the street is as full as the city: no crowd round the player at noon)
  function step(obstacles, view) {
    fill(T + off, view);
    for (const a of sim.agents) if (!(a.upTo >= T + DT)) { a.px = a.x; a.py = a.y; a.ph = a.h; } // (where each was a step ago: interpolation)
    T += DT; steps++;
    sim.step(DT, T, F, obstacles, view); if (ahead) sim.glide(AHEAD); // (radius ∞: nothing fades by distance; one leaving the map fades, a new one fades in)
  }
  function emit(t) {
    const f = Math.max(0, Math.min(1, 1 - (T - t) / DT)); left = Math.max(0, T - t); // T ≥ t > T − DT
    out.length = 0;
    for (const a of sim.agents) {
      let x = a.x, y = a.y, h = a.h, vx = 0, vy = 0;
      if (a.px !== undefined && f < 1) {
        x = a.px + (a.x - a.px) * f; y = a.py + (a.y - a.py) * f; vx = (a.x - a.px) / DT; vy = (a.y - a.py) / DT;
        let dh = a.h - a.ph; dh -= Math.round(dh / (2 * Math.PI)) * 2 * Math.PI; h = a.ph + dh * f;
      }
      const o = pool[out.length] || (pool[out.length] = {}); // (reused objects: no garbage per frame)
      o.id = a.id; o.kind = a.kind; o.group = a.group; o.x = x; o.y = y; o.h = h; o.alpha = a.alpha;
      o.e = a.e; o.dir = a.dir; o.lane = a.lane; o.len = a.len; o.w = a.w; o.v = a.v; o.svc = a.svc || null; o.urgent = a.urgent || 0; o.way = a.e.osm || 0; o.vx = vx; o.vy = vy; o.on = a.on ?? a.v; // (vx, vy: its true way for the rest of this step, left s; on: how fast it may be moved on after that)
      out.push(o);
    }
  }
  function advance(t, budgetMs = Infinity, obstacles = [], view = null) {
    const t0 = performance.now();
    if (!sim) {
      T = Math.floor(t / DT) * DT;
      sim = createTraffic(g, { seed: hashStr(`${scene}:${seed}`), max: 0, radius: Infinity, year, tourist, region, maxDt: DT, urgent, id0, seam });
      fill(T, view); sim.populate(F, T, view?.hour);
      for (const a of sim.agents) { a.alpha = 1; a.state = "live"; }
    }
    if (t - off > T + PAUSE || t - off < T - PAUSE) { off = t - T; sim.lights = off; }
    t -= off;
    while (T < t) { step(obstacles, view); if (T < t && performance.now() - t0 > budgetMs) return false; }
    emit(t);
    return true;
  }
  return { advance, agents: out, get max() { return max; }, set max(m) { max = m; }, get steps() { return steps; }, get sim() { return sim; }, get wall() { return T + off; }, get next() { return T + DT; }, get left() { return left; }, /** For a page that moves them on by itself till the next reply (core/simclient.js). */ set ahead(v) { ahead = v; } };
}
