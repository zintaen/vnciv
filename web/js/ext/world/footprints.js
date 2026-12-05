// The scene squares' real buildings in 2D (ext/world, lazy: loaded with the first square at street zoom): the own
// footprints of a C14 street tile (game/detail/archive.js, the reader people/life2d.js shares; tile frame: metres from the
// tile's centre, y north) as Path2D in map units, one per roof colour, and per building its ring and height for the
// extruded blocks of the closest zooms.
import { M_PER_UNIT } from "../game/detail/archive.js";
import { simplify, SIMPLIFY_M } from "./index.js";
export { getTile, TILE_UNITS } from "../game/detail/archive.js";

// muted and coherent (owner review 2026-12-05: saturated random roofs read as confetti; then "chỉnh màu": blue sheet roofs
// read as speckle over TP.HCM): terracotta and brown-grey, one share in twelve warm grey, one a dull blue-grey sheet roof
export const ROOFS = ["#a8705a", "#9c6650", "#b27c62", "#8c786c", "#a06a58", "#94705e", "#b07a66", "#987a6c", "#a4745e", "#8e6c5c", "#8e8a84", "#808890"];
// the walls of an extruded block (from s 25, ext/world): its roof colour darker, lit (west-facing) and shaded (east)
const shade = (h, k) => `rgb(${[1, 3, 5].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) * k)).join(",")})`;
export const WALLS = ROOFS.map((c) => [shade(c, 0.68), shade(c, 0.44)]); // (strong: each building a solid volume)
/** A building's height in metres: the tile's (src 1 OSM height, 2 levels × 3.2 m, 3 GHSL, 4 Microsoft), else from its
 *  plan area (no type in the tile): a house under 150 m² 2-4 levels, a block under 600 m² 3-6, larger 4-8 (seeded). */
export function heightM(hdm, src, area, seed) {
  if (src > 0 && hdm > 0) return hdm / 10;
  const n = area < 150 ? 2 + (seed % 3) : area < 600 ? 3 + (seed % 4) : 4 + (seed % 5);
  return n * 3.2;
}
/** A street tile's own footprints (not its neighbours' context rows) → {box, paths, n} in map units, each ring
 *  simplified at SIMPLIFY_M (the streets' rule) and filled in one of ROOFS by a stable hash of its first vertex; one whose
 *  vertex mean the map draws as water (dry(x, y) false: boats an ML model read as roofs, on the Hậu) is left out. */
export function footprints(T, tx, ty, U = 4, dry = () => true) {
  const cx = T?.map?.x ?? (tx + 0.5) * U, cy = T?.map?.y ?? (ty + 0.5) * U, paths = ROOFS.map(() => new Path2D()), c = [];
  const own = (rows, n) => (rows || []).slice(0, n ?? rows?.length ?? 0);
  let n = 0;
  const B = []; // per building: {ring (map units), col, y (its vertex mean, the draw order), h (map units)}
  for (const r of [...own(T?.buildings, T?.ctx?.[0]), ...own(T?.buildings_ms, T?.ctx?.[1])]) {
    const pts = [];
    for (let k = 2; k + 1 < r.length; k += 2) pts.push([r[k], r[k + 1]]);
    if (pts.length < 3) continue;
    const q = simplify([...pts, pts[0]], SIMPLIFY_M).slice(0, -1);
    if (q.length < 3) continue;
    let mx = 0, my = 0;
    for (const [x, y] of q) { mx += x; my += y; }
    mx = cx + mx / q.length / M_PER_UNIT; my = cy - my / q.length / M_PER_UNIT;
    if (!dry(mx, my)) continue;
    const hs = (Math.abs(Math.imul(r[2] | 0, 73856093) ^ Math.imul(r[3] | 0, 19349663)) >>> 0), col = hs % ROOFS.length, P = paths[col];
    const ring = new Float32Array(q.length * 2);
    let A = 0;
    for (let i = 0; i < q.length; i++) {
      ring[2 * i] = cx + q[i][0] / M_PER_UNIT; ring[2 * i + 1] = cy - q[i][1] / M_PER_UNIT;
      const j = (i + 1) % q.length; A += q[i][0] * q[j][1] - q[j][0] * q[i][1];
      if (i) P.lineTo(ring[2 * i], ring[2 * i + 1]); else P.moveTo(ring[0], ring[1]);
    }
    P.closePath();
    B.push({ ring, col, y: my, h: heightM(r[0], r[1], Math.abs(A) / 2, hs >>> 4) / M_PER_UNIT });
    c.push(mx, my);
    n++;
  }
  return { box: [cx - U / 2 - 0.25, cy - U / 2 - 0.25, cx + U / 2 + 0.25, cy + U / 2 + 0.25], paths, n, B, c: Float32Array.from(c) }; // (c: each footprint's vertex mean, for web/dev/squares2d.js)
}
