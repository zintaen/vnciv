// Loaded with street life's data (street/index.js ensure), not at startup.
import { VEH, mixFor } from "./mix.js";

// The catalog's road vehicles (data/catalog/vehicle.json) take their class shares from the sourced national mix (mix.js):
// the catalog says which kinds exist, where and when, and their weights within a class; mixFor(year) says how many
// bicycles, motorbikes (with three-wheelers and farm vehicles), cars and buses or trucks are on the road that year
// (bicycles in the 1990s, few cars before 2010, no electric scooters before 2018).
const GROUP = { pedal: "bicycle", motorbike: "bike", three_wheel: "bike", farm: "bike", car: "car", bus: "big", truck: "big" };
/** The mix group of catalog archetype a: "bicycle" | "bike" | "car" | "big" | null. */
export const groupOf = (a) => GROUP[a?.class] ?? null;
const gsCache = new Map();
/** Shares of the four groups in `year` (null = now) and the electric scooters' share of the motorbikes then and now. */
export function groupShares(year) {
  const y = year ?? new Date().getFullYear();
  let g = gsCache.get(y);
  if (g) return g;
  const one = (yy) => {
    const c = mixFor(yy), o = { bicycle: 0, bike: 0, car: 0, big: 0, e: 0 };
    VEH.forEach((v, i) => { const sh = c[i] - (i ? c[i - 1] : 0); o[v.id === "bicycle" ? "bicycle" : v.cls] += sh; if (v.id === "escooter") o.e += sh; });
    o.e = o.bike ? o.e / o.bike : 0;
    return o;
  };
  g = one(y);
  g.e0 = one(new Date().getFullYear()).e;
  gsCache.set(y, g);
  return g;
}
/** Catalog rows [{a, w}] (one road's kinds) → [{a, w}] with each group's total set to its share in `year`. */
export function calibrate(rows, year) {
  const G = groupShares(year), sum = {};
  const ws = rows.map((r) => r.w * (r.a.kind === "escooter" ? (G.e0 ? G.e / G.e0 : 0) : 1));
  rows.forEach((r, i) => { const g = groupOf(r.a); if (g) sum[g] = (sum[g] || 0) + ws[i]; });
  return rows.map((r, i) => { const g = groupOf(r.a); return { a: r.a, w: g && sum[g] ? (ws[i] / sum[g]) * G[g] : 0 }; }).filter((r) => r.w > 0);
}
