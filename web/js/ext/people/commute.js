// The commuters' routes (ext/people, loaded once the national roads are drawn): each commuter rides a stretch of a
// national road that passes its city's seat (the road layer's own curves, street/geom.js chainRoads), from up to ~3
// hexes out to the seat. A city with no national road near its seat has none.
import { chainRoads } from "../street/geom.js";
import { hash } from "./plan.js";

/** → {pl [chain or null], s0, s1 (arc lengths: from, to the seat)} per commuter C (people/index.js buildCities). */
export function commuteRoutes(grid, infra, cities, C) {
  const R = grid.R, roads = chainRoads(grid, infra?.roads || [], 1, infra?.bridges);
  const near = cities.map((c) => {
    const out = [];
    roads.forEach((pl) => {
      let bq = -1, bd = (1.2 * R) ** 2;
      for (let q = 0; q < pl.n; q++) { const d = (pl.xy[2 * q] - c.x) ** 2 + (pl.xy[2 * q + 1] - c.y) ** 2; if (d < bd) { bd = d; bq = q; } }
      if (bq >= 0) out.push([pl, pl.cum[bq]]);
    });
    return out;
  });
  const r = { pl: new Array(C.n).fill(null), s0: new Float32Array(C.n), s1: new Float32Array(C.n) };
  for (let k = 0; k < C.n; k++) {
    const L = near[C.city[k]];
    if (!L.length) continue;
    const [pl, ss] = L[Math.floor(hash(k, 211) * L.length) % L.length];
    const out = (0.6 + 2.4 * hash(k, 212)) * R * (hash(k, 213) < 0.5 ? -1 : 1);
    r.pl[k] = pl; r.s0[k] = Math.max(0, Math.min(pl.len, ss + out)); r.s1[k] = Math.max(0, Math.min(pl.len, ss + (hash(k, 214) - 0.5) * 0.3 * R));
  }
  return r;
}
