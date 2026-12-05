// The scene squares' real buildings in 2D (ext/world, lazy: loaded with the first square at street zoom): the own
// footprints of a C14 street tile (game/detail/archive.js, the reader people/life2d.js shares; tile frame: metres from the
// tile's centre, y north) as Path2D in map units, one per roof colour.
import { M_PER_UNIT } from "../game/detail/archive.js";
import { simplify, SIMPLIFY_M } from "./index.js";
export { getTile, TILE_UNITS } from "../game/detail/archive.js";

// muted and coherent (owner review 2026-12-05: saturated random roofs read as confetti): mostly terracotta and brown-grey,
// one share each of grey and blue sheet roofs
export const ROOFS = ["#a8705a", "#9c6650", "#b27c62", "#8c786c", "#8a8c8e", "#74849a"];
/** A street tile's own footprints (not its neighbours' context rows) → {box, paths, n} in map units, each ring
 *  simplified at SIMPLIFY_M (the streets' rule) and filled in one of ROOFS by a stable hash of its first vertex; one whose
 *  vertex mean the map draws as water (dry(x, y) false: boats an ML model read as roofs, on the Hậu) is left out. */
export function footprints(T, tx, ty, U = 4, dry = () => true) {
  const cx = T?.map?.x ?? (tx + 0.5) * U, cy = T?.map?.y ?? (ty + 0.5) * U, paths = ROOFS.map(() => new Path2D()), c = [];
  const own = (rows, n) => (rows || []).slice(0, n ?? rows?.length ?? 0);
  let n = 0;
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
    const P = paths[(Math.abs(Math.imul(r[2] | 0, 73856093) ^ Math.imul(r[3] | 0, 19349663)) >>> 0) % ROOFS.length];
    P.moveTo(cx + q[0][0] / M_PER_UNIT, cy - q[0][1] / M_PER_UNIT);
    for (let i = 1; i < q.length; i++) P.lineTo(cx + q[i][0] / M_PER_UNIT, cy - q[i][1] / M_PER_UNIT);
    P.closePath();
    c.push(mx, my);
    n++;
  }
  return { box: [cx - U / 2 - 0.25, cy - U / 2 - 0.25, cx + U / 2 + 0.25, cy + U / 2 + 0.25], paths, n, c: Float32Array.from(c) }; // (c: each footprint's vertex mean, for web/dev/squares2d.js)
}
