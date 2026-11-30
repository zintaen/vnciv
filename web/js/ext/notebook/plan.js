// B5 itinerary planner, pure logic: interests + days → a route of stops over the role-play's real travel legs
// (data/game/travel.json: rail along OSM track, domestic air routes, roads, ferries; the same legs the game rides).
// One stop a day; between stops the shortest chain of legs by distance. Greedy: each next stop is the one with the most
// interest for the distance, a province counted once. score(city) → {gain ≥ 0, why: [text]} comes from the caller.

/** Shortest distances from `from` over legs [{a, b, km, mode}] between ids in `ids` → {dist: Map, prev: Map(id → leg)}. */
export function shortest(legs, ids, from) {
  const adj = new Map();
  for (const l of legs || []) {
    if (!ids.has(l.a) || !ids.has(l.b) || !(l.km > 0)) continue;
    (adj.get(l.a) || adj.set(l.a, []).get(l.a)).push([l.b, l]);
    (adj.get(l.b) || adj.set(l.b, []).get(l.b)).push([l.a, l]);
  }
  const dist = new Map([[from, 0]]), prev = new Map(), done = new Set();
  for (;;) {
    let u = null, du = Infinity;
    for (const [k, d] of dist) if (!done.has(k) && d < du) { u = k; du = d; } // (65 nodes: a scan is enough)
    if (u == null) break;
    done.add(u);
    for (const [v, l] of adj.get(u) || []) if (du + l.km < (dist.get(v) ?? Infinity)) { dist.set(v, du + l.km); prev.set(v, [u, l]); }
  }
  return { dist, prev };
}
/** The legs from the search's start to `to`, in order → [{from, to, leg}]. */
export function pathTo(prev, to) {
  const out = [];
  for (let v = to; prev.has(v);) { const [u, l] = prev.get(v); out.unshift({ from: u, to: v, leg: l }); v = u; }
  return out;
}

/** cities: [{id, state_abbr}], legs: travel.json legs, start: city id, days ≥ 1, score(city) → {gain, why}.
 *  → [{city, day, legs: [{from, to, leg}], km, why}] (the first stop is the start, with no legs). */
export function plan({ cities, legs, start, days, score, maxLegKm = 500 }) {
  const ids = new Set(cities.map((c) => c.id)), byId = new Map(cities.map((c) => [c.id, c]));
  if (!byId.has(start)) return [];
  const seenProv = new Set(), stops = [];
  const take = (id, legsIn, km) => {
    const c = byId.get(id), s = score(c);
    seenProv.add(c.state_abbr);
    stops.push({ city: id, day: stops.length + 1, legs: legsIn, km, why: s.why || [] });
  };
  take(start, [], 0);
  while (stops.length < days) {
    const here = stops[stops.length - 1].city, { dist, prev } = shortest(legs, ids, here);
    let best = null, bv = 0;
    for (const [id, d] of dist) {
      if (!d || d > maxLegKm || stops.some((s) => s.city === id)) continue;
      const c = byId.get(id), g = score(c).gain * (seenProv.has(c.state_abbr) ? 0.2 : 1);
      const v = g / (1 + d / 150); // interest for the distance (ponytail: a plain distance penalty, not travel time; use leg hours when travel.json has them)
      if (v > bv) { bv = v; best = id; }
    }
    if (!best) break;
    take(best, pathTo(prev, best), dist.get(best));
  }
  return stops;
}
