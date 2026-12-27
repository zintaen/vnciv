// core/rules/traffic.js: movers on their lanes and roads, at believable headways, within their carriers.
// core/rules.js collects every family's per-entity RULES (by their order) into its one RULES list.
import { segGrid } from "../space.js";
import { archetype } from "../entities.js";
import { out } from "./contact.js";

// The numbers (lanes, shares) come from the catalog (data/catalog/<domain>.json, built by pipeline/build/catalog_entities.py).

/** A mover on a lane its archetype may use (e.lane set by the probe: "road", "highway", "sea" …). */
export function laneOk(e) { const a = archetype(e.id); return e.lane && a?.motion?.lanes && !onLane(a, e.lane) ? out("laneOk", e) : null; }

export const RULES = [[60, laneOk]];

/** May archetype `arch` (a catalog row: motion.lanes) use `lane`? A row with no lanes moves nowhere. */
export const onLane = (arch, lane) => !!arch?.motion?.lanes?.includes(lane);

/** Land vehicles off the drawn roads: movers [{x, y, …}] whose ground point is farther than tol from the edge of every
 *  road [{xy: [x0, y0, x1, y1, …], hw}] (core/space.js segGrid: the 3D placement's own segment grid). → [{…mover, d}] */
export function offRoad(movers, roads, tol) {
  const hw = roads.reduce((m, r) => Math.max(m, r.hw || 0), 0);
  // (only the stretches about the movers: the whole country's roads in cells of a close view's size overran the grid)
  const B = [Infinity, Infinity, -Infinity, -Infinity], m0 = tol + hw, rows = [];
  for (const m of movers) { B[0] = Math.min(B[0], m.x - m0); B[1] = Math.min(B[1], m.y - m0); B[2] = Math.max(B[2], m.x + m0); B[3] = Math.max(B[3], m.y + m0); }
  for (const { xy, hw: h } of roads) for (let i = 0; i + 3 < xy.length; i += 2) {
    if (Math.max(xy[i], xy[i + 2]) >= B[0] && Math.min(xy[i], xy[i + 2]) <= B[2] && Math.max(xy[i + 1], xy[i + 3]) >= B[1] && Math.min(xy[i + 1], xy[i + 3]) <= B[3]) rows.push([h || 1e-9, xy[i], xy[i + 1], xy[i + 2], xy[i + 3]]);
  }
  const G = segGrid(rows, (row) => row[0], Math.max(tol * 4, hw * 4, 1e-6));
  const out = [];
  for (const m of movers) { const d = G.clear(m.x, m.y, tol + hw); if (d > tol) out.push({ ...m, d }); }
  return out;
}

/** Headways along one road (gaps between consecutive vehicles, any unit): their coefficient of variation and how many
 *  platoons (runs of gaps under half the mean). A uniform conveyor has cv ≈ 0 and no platoons. */
export function spacing(gaps) {
  const n = gaps.length;
  if (n < 2) return { n, cv: 0, platoons: 0 };
  const m = gaps.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(gaps.reduce((a, g) => a + (g - m) ** 2, 0) / n);
  let platoons = 0, inRun = false;
  for (const g of gaps) { const close = g < m / 2; if (close && !inRun) platoons++; inRun = close; }
  return { n, cv: m ? sd / m : 0, platoons };
}

/** A mover bound to a carrier fits it: movers [{w (drawn width, px), carrier (the lane's or river's drawn width, px)}]
 *  → those wider than share × carrier (1% slack): a car spilling over its lane, a boat wider than its river. */
export const vehicleFitsLane = (movers, share = 0.8) => movers.filter((m) => m.carrier > 0 && m.w > share * m.carrier * 1.01);
