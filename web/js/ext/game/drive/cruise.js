// Role-play driving (G5c): drive between provinces. The route planner runs on travel.json's road legs (each one a
// shortest path along OSM motorway/trunk/primary between two scenes, with its computed km), so a planned trip is the
// same trip journey.js, quests and the Worker's arrive check know. The cruise drives the player's vehicle along the
// legs' paths at the leg's speed limit with an optional fast-forward: game time runs `factor` × faster, the vehicle
// keeps moving through the world (no teleport), the distance covered always equals speed × game time, and a leg ends
// at exactly its `km`. Pure, no DOM, no three.js.
//
// Rules: a leg is an expressway leg when its first `via` ref (the ref covering the most km) is a CT. (cao tốc) road,
// else a national road (QL., ĐT., HCM): cruise speed = the limit outside urban areas, Circular 38/2024/TT-BGTVT
// (roads.LIMITS: expressway 120 km/h; a two-way road 80 cars / 60 buses and motorbikes, the conservative row as the
// legs do not say which parts are dual carriageways); motorbikes cruise at their national-road limit on any leg.
// Fast-forward (game tuning): a leg's real duration aims at 20 s + 0.15 s/km (25–90 s), factor ≤ maxFactor (150),
// eased in over RAMP s after engaging and out before the leg's end so arrivals happen at 1×.
import { LIMITS, laneOffset } from "./roads.js";

export const RAMP = 3; // s (real)
const M = 200; // metres per atlas map unit

/** Undirected road-leg graph → Dijkstra by km. → {legs: [{leg, from, to, path (Float64Array, map units, oriented),
 * km, pathM (m along the drawn path), scale (km × 1000 ÷ pathM), cls "expressway"|"national"}], km} or null. */
export function planRoute(travel, from, to, { modes = ["road"], noExpressway = false } = {}) {
  // G5d: motorbikes may not use expressways (Law 36/2024/QH15 on road traffic order and safety, Article 25(3); source
  // law36_2024): with noExpressway the expressway legs are left out (a longer national-road route, or none)
  const legs = (travel?.legs || []).filter((l) => modes.includes(l.mode) && l.path?.length >= 4 && !(noExpressway && isExpressway(l)));
  const adj = new Map();
  for (const l of legs) for (const [a, b] of [[l.a, l.b], [l.b, l.a]]) (adj.get(a) || adj.set(a, []).get(a)).push([b, l]);
  if (!adj.has(from) || !adj.has(to)) return null;
  const dist = new Map([[from, 0]]), prev = new Map(), done = new Set();
  while (true) {
    let u = null, du = Infinity;
    for (const [k, d] of dist) if (!done.has(k) && d < du) { du = d; u = k; } // ponytail: O(n²) over ≤ 100 nodes
    if (u == null || u === to) break;
    done.add(u);
    for (const [v, l] of adj.get(u)) if (du + l.km < (dist.get(v) ?? Infinity)) { dist.set(v, du + l.km); prev.set(v, [u, l]); }
  }
  if (!dist.has(to)) return null;
  const out = [];
  for (let v = to; v !== from;) { const [u, l] = prev.get(v); out.push(orient(l, u, v)); v = u; }
  out.reverse();
  return { legs: out, km: out.reduce((s, o) => s + o.km, 0) };
}
/** A travel.json leg whose first via ref (the most km) is a CT. (cao tốc) road. */
export const isExpressway = (leg) => /^CT\./.test(leg.via?.[0] || "");
export function orient(leg, from, to) { // (G5d: mode.js cruises one chosen leg)
  const p = leg.path, path = new Float64Array(p.length);
  if (leg.a === from) path.set(p); else for (let i = 0; i < p.length; i += 2) { path[i] = p[p.length - 2 - i]; path[i + 1] = p[p.length - 1 - i]; }
  const cum = new Float64Array(path.length / 2);
  for (let i = 1; i < cum.length; i++) cum[i] = cum[i - 1] + Math.hypot(path[2 * i] - path[2 * i - 2], path[2 * i + 1] - path[2 * i - 1]) * M;
  const pathM = cum.at(-1);
  return { leg, from, to, path, cum, km: leg.km, pathM, scale: (leg.km * 1000) / pathM, cls: isExpressway(leg) ? "expressway" : "national" };
}
/** Cruise speed (m/s) on a planned leg for a vehicle group. */
export function cruiseSpeed(o, group = "car") {
  if (group === "bike") return LIMITS.rural.bike.single / 3.6;
  if (o.cls === "expressway") return LIMITS.expressway / 3.6;
  return LIMITS.rural[group === "big" ? "bus" : "car"].single / 3.6;
}
/** Fast-forward factor of a leg. */
export function legFactor(o, group = "car", maxFactor = 150) {
  const gameS = (o.km * 1000) / cruiseSpeed(o, group), target = Math.min(90, Math.max(25, 20 + 0.15 * o.km));
  return Math.max(1, Math.min(maxFactor, gameS / target));
}

/**
 * createCruise(route, {group = "car", ff = true, maxFactor = 150}) → cruise:
 *   cruise.step(dtReal) → {x, y (map units), h (heading, rad, atan2 in x east / y north), leg (index), km (done, along
 *     the legs' km), gameS (game seconds elapsed), realS, factor (now), v (m/s game), done, arrived: [scene ids reached
 *     in this step]}
 *   cruise.ff = true|false (engage / leave fast-forward; eased), cruise.state (the last result)
 * Distances: metres along a leg are its km; the drawn path (simplified to 100 m) is stretched to them (scale).
 */
export function createCruise(route, { group = "car", ff = true, maxFactor = 150 } = {}) {
  let i = 0, d = 0, f = 1, kmDone = 0, gameS = 0, realS = 0, wantFF = ff;
  const st = { x: route.legs[0].path[0], y: route.legs[0].path[1], h: 0, leg: 0, km: 0, gameS: 0, realS: 0, factor: 1, v: 0, done: false, arrived: [] };
  function place() {
    const o = route.legs[i], s = Math.min(d / o.scale, o.pathM), cum = o.cum, p = o.path;
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const t = (s - cum[lo]) / (cum[hi] - cum[lo] || 1), dx = p[2 * hi] - p[2 * lo], dy = p[2 * hi + 1] - p[2 * lo + 1];
    const h = Math.atan2(-dy, dx), off = laneOffset(0) / M; // map y grows south
    st.x = p[2 * lo] + dx * t + Math.sin(h) * off; st.y = p[2 * lo + 1] + dy * t + Math.cos(h) * off; st.h = h; // right of travel
  }
  function step(dtReal) {
    st.arrived = [];
    if (st.done || dtReal <= 0) return st;
    let left = dtReal;
    while (left > 1e-9 && i < route.legs.length) {
      const o = route.legs[i], v = cruiseSpeed(o, group), L = o.km * 1000, F = wantFF ? legFactor(o, group, maxFactor) : 1;
      // ease: towards F, and down to 1× over the last RAMP real seconds of the leg (remaining game time ÷ RAMP)
      const remGame = (L - d) / v, cap = 1 + remGame / RAMP;
      const goal = Math.min(F, cap);
      f += (goal - f) * Math.min(1, left / RAMP * 3);
      f = Math.max(1, Math.min(f, cap));
      const dtGame = Math.min(left * f, remGame);
      d += v * dtGame; gameS += dtGame; realS += dtGame / f; left -= dtGame / f; st.v = v;
      if (d >= L - 1e-6) { kmDone += o.km; d = 0; st.arrived.push(o.to); if (++i === route.legs.length) { st.done = true; i--; d = L; break; } }
    }
    place();
    Object.assign(st, { leg: i, km: st.done ? kmDone : kmDone + d / 1000, gameS, realS, factor: f });
    return st;
  }
  place();
  return { step, get state() { return st; }, get ff() { return wantFF; }, set ff(b) { wantFF = !!b; } };
}

/** The Worker's arrive check (worker/progress.js: real seconds ≥ max(3, km ÷ cap × 3600 ÷ 600), road cap 120 km/h). */
export const minRealS = (km) => Math.max(3, (km / 120) * 3600 / 600);
