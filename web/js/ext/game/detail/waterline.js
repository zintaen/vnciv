// How high the mapped waters of a street tile lie: not from bank top to bank top (a river stood 3 m too high at Huế and a bridge went under it), but as the ground's own data has the water inside the outline,
// and the ground inside the outline dug to it, the bank falling from the outline within a few metres. Pure JS (no three.js).
import { inRing, polyGrid, segGrid } from "../../../core/space.js";

const OVER = 0.15, NEAR = 80, GRID = 20, BANK = 0.65, BED = 0.6, MOUTH = 120; // m: the water over the data's height there; how far along a river a place looks; between the places asked; how steep a bank falls; the bed under the water at its foot; over how far a river comes down to the sea
export const NODE = 80; // m between the heights that are kept: the drawn surface has its points on that grid (geom.js polygons)
const low = (l, q = 0.25) => { const s = l.slice().sort((a, b) => a - b); return s[Math.floor((s.length - 1) * q)]; };

/** waters: flat outlines [x, y, …]; isles(row): the rings of dry land in one; ground(x, y): m; H: half the tile's side.
 *  sea(x, y): m to the sea (seaLine), zero: its height: a river ends there at the sea's own.
 *  → level(k, x, y, free: no corner of the outline, but a place inside the water, or false: between two corners): the height of water k at a point of its outline, never over the ground there. A water that lies whole in the tile has one height; one that goes on past the side takes there what lies on the side alone, as the next tile does. */
export function waterLevels(waters, isles, ground, H, sea = null, zero = 0) {
  const raw = levels(waters, isles, ground, H); if (!sea) return raw;
  return (k, x, y, free) => { const h = raw(k, x, y, free), t = Math.max(0, Math.min(1, (sea(x, y) - 15) / (MOUTH - 15))), s = t * t * (3 - 2 * t); return zero + (h - zero) * s; };
}
/** How far (m) a place is from the sea in and round a tile, or null where there is none near: sea(x, y) === true in the sea (stream.js shoreOfSquare).
 *  ponytail: a grid of 20 m asked once; past the country tile's own side its last value counts, so at every eighth tile's side two mouths can differ a little. */
export function seaLine(sea, H) {
  if (!sea) return null; const P = []; for (let y = -H - MOUTH; y <= H + MOUTH; y += GRID) for (let x = -H - MOUTH; x <= H + MOUTH; x += GRID) if (sea(x, y) === true) P.push([x, y]);
  return P.length ? (x, y) => { let d = 1e9; for (const p of P) d = Math.min(d, (p[0] - x) ** 2 + (p[1] - y) ** 2); return Math.sqrt(d); } : null;
}
/** The outlines with points put in where the bank dips between two corners: the water would lie over it there. row k's, at(x, y) its height at a corner; not along the tile's side. hole: the ring of an island, the water lies outside it. */
export function fitBank(row, at, ground, H, hole = false) {
  let area = 0; for (let i = 0; i < row.length; i += 2) { const j = (i + 2) % row.length; area += row[i] * row[j + 1] - row[j] * row[i + 1]; }
  const out = [], wet = area > 0 !== hole ? 1 : -1, on = (v, w) => Math.abs(v) > H - 0.05 && Math.abs(w - v) < 0.05;
  for (let i = 0; i < row.length; i += 2) {
    const x0 = row[i], y0 = row[i + 1], j = (i + 2) % row.length, x1 = row[j], y1 = row[j + 1], L = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(L / 10); out.push(x0, y0); if (n < 2 || on(x0, x1) || on(y0, y1)) continue;
    const a = at(x0, y0), b = at(x1, y1), P = []; let dips = Math.abs(a - b) > 1 /* (a steep stream: the grid's own points lie between, higher than the straight line) */; for (let k = 1; k < n; k++) { const t = k / n, o = wet * (0.01 / L + 1e-4) * 4 * t * (1 - t), x = x0 + (x1 - x0) * t - (y1 - y0) * o, y = y0 + (y1 - y0) * t + (x1 - x0) * o; /* (a few centimetres into the water, in a bow: in one line the triangulation leaves them out, and out of it a triangle from corner to corner stood on edge there, a wall of water metres high) */ P.push(x, y); const z = a + (b - a) * t; if (z > ground(x, y) + 0.05 || at(x, y) > z + 0.3 /* (the surface has points of its own where the grid's lines cross the outline) */) dips = true; } if (dips) out.push(...P);
  }
  return out;
}
/** level(k, x, y) that meets the waters of a town's scene at its square: town [[x, y, height]] is the town's drawn water along the square's edge; within 150 m of it a water that reaches it, or goes on past the tile, comes to that height.
 *  ponytail: the nearest place counts, whichever water it is of; two rivers that cross the edge within 150 m of each other would pull at each other. */
export function meetTown(level, waters, town, H, far = 150) {
  if (!town.length) return level; const memo = [], reach = (k) => (memo[k] ??= waters[k].some((v, i, r) => !(i & 1) && (Math.abs(v) > H - 0.05 || Math.abs(r[i + 1]) > H - 0.05 || town.some((p) => Math.hypot(p[0] - v, p[1] - r[i + 1]) < 15))));
  return (k, x, y, free) => { const h = level(k, x, y, free); if (!reach(k)) return h; let d = far, z = h; for (const p of town) { const q = Math.hypot(p[0] - x, p[1] - y); if (q < d) { d = q; z = p[2]; } } const t = Math.max(0, d - 12) / (far - 12); return z + (h - z) * t * t * (3 - 2 * t); };
}
function levels(waters, isles, ground, H) {
  const memo = [], shore = new Map(), side = (v) => Math.abs(v) > H - 0.05;
  const of = (k) => {
    if (memo[k]) return memo[k]; const r = waters[k], dry = polyGrid(isles?.(r) || []), wet = (x, y) => inRing(r, x, y) && dry.inside(x, y) < 0, P = [], cells = new Map(); let x0 = H, y0 = H, x1 = -H, y1 = -H, out = false;
    for (let i = 0; i + 1 < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); y0 = Math.min(y0, r[i + 1]); y1 = Math.max(y1, r[i + 1]); out ||= side(r[i]) || side(r[i + 1]); }
    for (let y = Math.ceil(y0 / GRID) * GRID; y <= y1; y += GRID) for (let x = Math.ceil(x0 / GRID) * GRID; x <= x1; x += GRID) if (Math.abs(x) < H && Math.abs(y) < H && wet(x, y)) { const p = [x, y, ground(x, y)], q = `${Math.floor(x / NEAR)},${Math.floor(y / NEAR)}`; P.push(p); (cells.get(q) || cells.set(q, []).get(q)).push(p); }
    if (!P.length) { for (let i = 0; i + 1 < r.length; i += 2) P.push([r[i], r[i + 1], ground(r[i], r[i + 1])]); if (out) for (const p of P) { const q = `${Math.floor(p[0] / NEAR)},${Math.floor(p[1] / NEAR)}`; (cells.get(q) || cells.set(q, []).get(q)).push(p); } }
    return (memo[k] = { r, wet, cells, one: out ? null : low(P.map((p) => p[2])) + OVER });
  };
  /** The water's height round one point of a grid of NODE m, or null: none of it near. */
  const near = (w, x, y) => {
    const l = [], bx = side(x), by = side(y); if (bx && by) return ground(x, y) + OVER; // (a corner: four tiles meet there, and know no more in common; not even whether it is wet, a bank through it is in one's outline and not in the other's)
    // (every 2 m: the two tiles' outlines end some decimetres apart there, and one place more or less out of seven moved the water by a metre and a half)
    if (bx || by) for (let d = -NEAR; d <= NEAR; d += 2) { const X = bx ? Math.sign(x) * H : x + d, Y = bx ? y + d : Math.sign(y) * H, i = bx ? Math.sign(x) * (H - 0.1) : X, j = bx ? Y : Math.sign(y) * (H - 0.1); if (Math.max(Math.abs(X), Math.abs(Y)) <= H && waters.some((_, k) => of(k).wet(i, j))) l.push(ground(X, Y)); } // (any water of the tile: what is one outline here may be two in the next tile)
    else { const a = Math.floor(x / NEAR), b = Math.floor(y / NEAR); for (let u = a - 1; u <= a + 1; u++) for (let v = b - 1; v <= b + 1; v++) for (const p of w.cells.get(`${u},${v}`) || []) if (Math.hypot(p[0] - x, p[1] - y) <= NEAR) l.push(p[2]); }
    if (!l.length) return null; if (!bx && !by) return low(l) + OVER;
    let z = 0; for (let q = 0; q < 7; q++) z += low(l, 0.1 + q * 0.05); return z / 7 + OVER; // (as many below a quarter as above: one place alone may lie on another step of the bed in the next tile)
  };
  return (k, x, y, free) => {
    const w = of(k), g = ground(x, y) + (free || (free === false && side(x) !== side(y)) ? 0.05 : 0); /* (out on the water too: a step from a low bank it stood two metres over it) */ if (w.one != null) return Math.min(w.one, g);
    // (between the points of the grid in a straight line: on the tile's side those of the side alone count)
    const fx = x / NODE, fy = y / NODE, i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j; let h = 0, n = 0; w.at ??= new Map();
    for (const [u, v, q] of [[i, j, (1 - a) * (1 - b)], [i + 1, j, a * (1 - b)], [i, j + 1, (1 - a) * b], [i + 1, j + 1, a * b]]) if (q > 1e-9) { const c = u * 1e4 + v; const m = side(u * NODE) || side(v * NODE) ? shore : w.at; let z = m.get(c); if (z === undefined) m.set(c, (z = near(w, u * NODE, v * NODE))); if (z != null) { h += q * z; n += q; } }
    return n ? Math.min(h / n, g) : g;
  };
}

/** The raster of cuts (core/space.js cutOf; null: a new one) with the ground inside the waters taken down to under their surface, sheet(x, y): m, below -1e8 where none is; keep(x, y): a street or a house stands there, nothing is dug; deep(x, y): m of water over the bed there; open(x, y): the sea or the country's own water lies there, drawn on its ground: beside it nothing is dug either, there is no bank (in a lagoon each mapped part had a rim of green teeth). → it, or null where nothing had to be dug. */
export function* digWaters(cut, waters, isles, ground, sheet, H, keep, deep = () => BED, open = null, ends = null) {
  const step = 2, n = Math.round((2 * H) / step) + 1, z = cut?.z || new Float32Array(n * n).fill(1e4), rings = waters.flatMap((r) => [r, ...(isles?.(r) || [])]), shut = (r) => (r[0] === r.at(-2) && r[1] === r.at(-1) ? r : r.concat(r[0], r[1])); let any = !!cut, did = 0;
  // (not along the tile's side: there the water goes on; where the next tile has none (ends: E, W, N, S) the country's ground stands there, and the dug side was a slit up to 60 m high that one saw the sea through)
  const side = (a, b, i) => Math.abs(a) > H - 0.05 && a === b && !ends?.[i + (a > 0 ? 0 : 1)];
  // (nor where another water begins: a river mapped in parts had a wall of earth from bank to bank)
  const cut10 = (x0, y0, x1, y1, out) => { const L = Math.hypot(x1 - x0, y1 - y0), m = Math.ceil(L / 10), nx = (y1 - y0) / L, ny = (x0 - x1) / L; for (let k = 0; k < m; k++) { const [a, b] = [k / m, (k + 1) / m], x = x0 + ((x1 - x0) * (a + b)) / 2, y = y0 + ((y1 - y0) * (a + b)) / 2; if (Math.min(sheet(x + nx, y + ny), sheet(x - nx, y - ny)) < -1e8) out.push([1, x0 + (x1 - x0) * a, y0 + (y1 - y0) * a, x0 + (x1 - x0) * b, y0 + (y1 - y0) * b]); } };
  const lines = rings.flatMap((r) => { const q = shut(r), out = []; for (let i = 0; i + 3 < q.length; i += 2) if (!side(q[i], q[i + 2], 0) && !side(q[i + 1], q[i + 3], 2)) cut10(q[i], q[i + 1], q[i + 2], q[i + 3], out); return out; }), bank = segGrid(lines, () => 0.01);
  const edge = new Float32Array(n * n).fill(NaN);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    if (++did % 4000 === 0) yield; const x = i * step - H, y = j * step - H, s = sheet(x, y), far = bank.clear(x, y, 3); if (far < 3) edge[j * n + i] = s < -1e8 ? -Math.max(0.01, far) : Math.max(0.01, far); if (s < -1e8) continue; const g = ground(x, y), d = deep(x, y); if (g < s - d || (ends && far < 0.05 && Math.max(Math.abs(x), Math.abs(y)) === H)) continue; // (deep enough as it is. A hand's breadth under the surface is not: a town's bed ended at the square's side in a wall as high as the water)
    const off = bank.clear(x, y, 12), c = Math.max(s - d, g - 0.05 - BANK * Math.max(0, off)), k = j * n + i; if (c >= z[k] || c > g || keep(x, y) || (open && off < 5 && [[5, 0], [-5, 0], [0, 5], [0, -5], [3.5, 3.5], [3.5, -3.5], [-3.5, 3.5], [-3.5, -3.5]].some(([u, v]) => sheet(x + u, y + v) < -1e8 && open(x + u, y + v)))) continue; z[k] = c; any = true;
  }
  if (!any) return null; if (cut) return Object.assign(cut, { edge });
  const at = (x, y) => { const fx = (x + H) / step, fy = (y + H) / step; if (!(fx >= 0 && fy >= 0 && fx <= n - 1 && fy <= n - 1)) return 1e4; const i = Math.min(n - 2, fx | 0), j = Math.min(n - 2, fy | 0), u = fx - i, v = fy - j, k = j * n + i; return (z[k] * (1 - u) + z[k + 1] * u) * (1 - v) + (z[k + n] * (1 - u) + z[k + n + 1] * u) * v; };
  return { n, step, half: H, z, edge, at, banks: [], street: () => false };
}
