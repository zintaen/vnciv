// The true heights of a town (data/game/heights/<scene>.json, pipeline: FABDEM, a ground without houses): a grid over the square and the streets' own
// heights along the rows of the scene's `roads`. Pure JS, Node-tested (heights.test.mjs).
import { segGrid } from "../../../core/space.js";
import { heightAt } from "../logic.js";

/** The file's grid in metres, as logic.js terrainOf and heightAt read one: {n, step_m, z, doc}; null if it is not whole. */
export function reliefOf(doc) {
  if (!doc?.z || doc.z.length !== doc.n * doc.n) return null;
  return { n: doc.n, step_m: doc.step_m, src: doc.source, z: Float32Array.from(doc.z, (v) => v * doc.unit), doc };
}
/** The grid drawn to the streets lying on it: → a relief whose posts within REACH of a street are moved by as much as the streets near them stand off the ground (both are made of the same 30 m
 *  heights, but a street's are smoothed along its way: it stood on a dam, a trench on both sides, or in a cut where the land is level). rows: the scene's roads; own: streetHeights. A generator (8 slices). */
export function* fitStreets(relief, rows, own = streetHeights(rows, relief?.doc)) {
  if (!relief?.z || !own || !rows) return relief;
  const REACH = 45, n = relief.n, st = relief.step_m, half = ((n - 1) * st) / 2, z = Float32Array.from(relief.z), S = [], ter = { n, step_m: st, z }, A = new Float32Array(n * n), B = new Float32Array(n * n), q = REACH / st;
  for (const r of rows) if (r[0] <= 6) for (let i = 1; i + 3 < r.length; i += 2) {
    const dx = r[i + 2] - r[i], dy = r[i + 3] - r[i + 1], m = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 6));
    for (let k = 0; k < m; k++) { const x = r[i] + (dx * k) / m, y = r[i + 1] + (dy * k) / m, h = Math.max(Math.abs(x), Math.abs(y)) < half ? own(x, y) : null; if (h != null) S.push(x, y, h); }
  }
  for (let it = 0; it < 8; it++) {
    yield; A.fill(0); B.fill(0);
    for (let s = 0; s < S.length; s += 3) {
      const e = S[s + 2] - heightAt(ter, half, S[s], S[s + 1]), u = (S[s] + half) / st, v = (S[s + 1] + half) / st;
      for (let b = Math.max(0, Math.ceil(v - q)); b <= Math.min(n - 1, v + q); b++) for (let a = Math.max(0, Math.ceil(u - q)); a <= Math.min(n - 1, u + q); a++) { const d = ((a - u) ** 2 + (b - v) ** 2) / (q * q); if (d < 1) { const w = (1 - d) ** 2; A[b * n + a] += w * e; B[b * n + a] += w; } }
    }
    for (let i = 0; i < z.length; i++) if (B[i]) z[i] += A[i] / (B[i] + 0.2);
  }
  return { ...relief, z };
}
/** The streets' heights at a place on their lines: (x, y) → m above the sea, null off them or on a bridge or in a tunnel; .bridges: the rows on bridges. rows: the scene's roads as its file has
 *  them; doc.streets: per row, leg by leg between its points, a height at each of max(1, ⌈leg / 15⌉) equal parts, and one at its end. null if the file was made
 *  for other rows. (By place, not by row: the drawn rows are pieces of these, core rows among them: world/streets.js.) */
export function streetHeights(drawn, doc, rows = drawn) { // (rows: as the file has them, where a measured street has moved some of the drawn ones: one more point in one row and all TP.HCM was without its streets' heights)
  if (!rows || !doc?.streets || doc.roads_of?.[0] !== rows.length || doc.roads_of[1] !== rows.reduce((n, r) => n + ((r.length - 1) >> 1), 0)) return null;
  const off = new Set([...(doc.bridges || []), ...(doc.tunnels || [])]), segs = [];
  for (let k = 0; k < rows.length; k++) {
    const r = rows[k], z = doc.streets[k]; let j = 0; if (off.has(k)) continue;
    for (let i = 1; i + 3 < r.length; i += 2) {
      const dx = r[i + 2] - r[i], dy = r[i + 3] - r[i + 1], m = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 15 - 1e-9));
      for (let q = 0; q < m; q++, j++) segs.push(Object.assign([0, r[i] + (dx * q) / m, r[i + 1] + (dy * q) / m, r[i] + (dx * (q + 1)) / m, r[i + 1] + (dy * (q + 1)) / m], { a: z?.[j] * doc.unit, b: z?.[j + 1] * doc.unit }));
    }
    if (r.length > 4 && z?.length !== j + 1) return null;
  }
  const grid = segGrid(segs, () => 0.6);
  return Object.assign((x, y) => {
    let best = null, near = 0.6;
    grid.visit(x, y, 0, (s) => { const dx = s[2] - s[0], dy = s[3] - s[1], t = Math.min(1, Math.max(0, ((x - s[0]) * dx + (y - s[1]) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(x - s[0] - t * dx, y - s[1] - t * dy); if (d < near) { near = d; const q = segs[s[5]]; best = q.a + (q.b - q.a) * t; } });
    return best;
  }, { bridges: new Set((doc.bridges || []).map((k) => drawn[k])) });
}
