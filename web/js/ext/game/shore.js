// The shore of the sea in a near tile of the country layer (z9, 6.4 km): how far each place lies from the sea's line, and whether that shore is sand or mud. The line is an island's own outline where one crosses
// a 100 m cell (islands2d.json), else the edge of the cells of sea, its corners cut; rivers and ponds are not its business. The ground's paint (ground.js), who swims (stream.js seaAt), what grows (cover.js,
// systems/tile-trees.js) all ask this one field. Pure but for `load`; node: shore.test.mjs.
import { classesIn, hgrid, side } from "./country.js";
import { refetch } from "../../app/refetch.js";
export const N = 256, W = N + 2, FAR = 127; // texels a tile's side (25 m), with one more on every side; m: farther off is all the same
export const CLIFF = 75, STRAND = 40; const REACH = 1.5, RIM = 2, SUB = 4, BARE = new Set([7, 8, 13]), MUD = new Set([11, 12]); // cells; 100 m cells read round the tile; texels a cell's side; bare or built land has a sand shore, wetland and mangrove one of mud

/** T × T texels, SUB a cell: near, the square of the way (cells) to the nearest line that follow(l) took, lean, the side of it (> 0: on its left, where the land is; 0: none within REACH). */
function lines(T, reach = REACH) {
  const near = new Float32Array(T * T).fill(reach * reach), lean = new Float32Array(T * T);
  const follow = (l, side = null) => { for (let q = 2; q + 1 < l.length; q += 2) {
    const ax = l[q - 2], ay = l[q - 1], dx = l[q] - ax, dy = l[q + 1] - ay, L = dx * dx + dy * dy; if (!L) continue;
    const to = (v, e) => Math.min(T - 1, Math.max(0, Math.floor((v + e) * SUB)));
    for (let y = to(Math.min(ay, l[q + 1]), -reach); y <= to(Math.max(ay, l[q + 1]), reach); y++) for (let x = to(Math.min(ax, l[q]), -reach); x <= to(Math.max(ax, l[q]), reach); x++) {
      const px = (x + 0.5) / SUB - ax, py = (y + 0.5) / SUB - ay, f = Math.min(1, Math.max(0, (px * dx + py * dy) / L)), d = (px - f * dx) ** 2 + (py - f * dy) ** 2, k = y * T + x, s = side ? side(k) : (dy * px - dx * py) / Math.sqrt(L); if (!s) continue;
      if (d < near[k] - 1e-6 || (d < near[k] + 1e-6 && Math.abs(s) > Math.abs(lean[k]))) { near[k] = Math.min(near[k], d); lean[k] = s; } // (at a corner both its lines are as near: the one that faces the place tells the side)
    }
  } };
  return { near, lean, follow };
}

/** A small lake's or islet's outline of a few long lines, as somebody clicked it: each line bulges a little, its corners are cut twice (rings up to 3 km round, closed in the tile: an open piece meets its neighbour's). */
export function rounded(l) {
  const n = l.length; let L = 0; for (let i = 2; i < n; i += 2) L += Math.hypot(l[i] - l[i - 2], l[i + 1] - l[i - 1]);
  if (n < 8 || l[0] !== l[n - 2] || l[1] !== l[n - 1] || L > 30 || L / (n / 2 - 1) < 0.3) return l;
  let p = []; for (let i = 0; i + 3 < n; i += 2) { const dx = l[i + 2] - l[i], dy = l[i + 3] - l[i + 1], b = Math.min(0.12, 0.1 * Math.hypot(dx, dy)) * Math.sin(i * 2.4 + 1) / (Math.hypot(dx, dy) || 1); p.push(l[i], l[i + 1], l[i] + dx / 2 - dy * b, l[i + 1] + dy / 2 + dx * b); }
  for (let k = 0; k < 2; k++) { const q = []; for (let i = 0; i < p.length; i += 2) { const x = p[(i + 2) % p.length], y = p[(i + 3) % p.length]; q.push(p[i] * 0.75 + x * 0.25, p[i + 1] * 0.75 + y * 0.25, p[i] * 0.25 + x * 0.75, p[i + 1] * 0.25 + y * 0.75); } p = q; }
  return [...p, p[0], p[1]];
}
/** The banks of lakes and wide rivers (game_country.py banks: lines with the land on their left, in cells as shoreOf's) → null | {d: Uint8Array W × W, 128 + m from the bank, over 128 land; on: 255 where it is known, less from 85 m on, 0 past 110 m: there the cells tell}. */
export function bankOf(n, L) {
  if (!L.length) return null;
  const T = n * SUB, o = RIM * SUB - 1, { near, lean, follow } = lines(T, 1.1) /* (as far as `on` goes) */, d = new Uint8Array(W * W), on = new Uint8Array(W * W); for (const l of L) follow(rounded(l));
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const k = (y + o) * T + x + o, q = y * W + x, m = lean[k] ? Math.min(FAR, Math.sqrt(near[k]) * 100) : FAR; d[q] = 128 + Math.round(lean[k] < 0 ? -m : m); on[q] = 255 * Math.min(1, Math.max(0, (110 - m) / 25)); }
  return { d, on };
}
/** At the place (u, v) of the tile, as shoreAt: m from the bank, < 0 in the water; null: none near. */
export function bankAt(s, u, v) {
  const x = u * N + 0.5, y = v * N + 0.5, i = Math.min(W - 2, Math.max(0, Math.floor(x))), j = Math.min(W - 2, Math.max(0, Math.floor(y))), a = x - i, b = y - j, k = j * W + i, at = (A) => (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + W] * (1 - a) + A[k + W + 1] * a) * b;
  return at(s.on) > 127 ? at(s.d) - 128 : null;
}

/** cells: the classes of n × n cells of 100 m by rows, `RIM` more than the tile on every side; rings: islands' outlines in cells (0 = the first cell's corner); beach(i, j): is cell i, j of the tile a mapped beach; kinds: what the coast is made of at the tile's corners NW, NE, SW, SE ("sand", "mud", "rock"), for land that says nothing itself: from one to the other it changes little by little.
 *  → null (no sea near) | {d: Uint8Array W × W, 128 + m from the sea's line, over 128 land; 255 far; sand: the same, 255 on a sand shore; mud; both at once: rock (shoreAt); river: 255 on water that is no sea, its d as in the sea; isle: 1 inside an island's outline}. */
export function shoreOf(cells, rings = [], beach = () => false, kinds = [], coast = []) {
  if (!cells.includes(0)) return null;
  const n = Math.round(Math.sqrt(cells.length)), T = n * SUB, wet = (i, j) => cells[Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))] <= 1 ? 1 : 0, kind = new Uint8Array(T * T); // 0 land, 1 sea, 2 other water
  const seaBy = (i, j) => { for (let q = 0; q < 9; q++) { const a = i + [0, 1, -1, 0, 0, 1, 1, -1, -1][q], b = j + [0, 0, 0, 1, -1, 1, -1, 1, -1][q]; if (a >= 0 && b >= 0 && a < n && b < n && cells[b * n + a] <= 1) return cells[b * n + a] === 0 ? 1 : 2; } return 1; };
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const u = (x + 0.5) / SUB - 0.5, v = (y + 0.5) / SUB - 0.5, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    if ((wet(i, j) * (1 - a) + wet(i + 1, j) * a) * (1 - b) + (wet(i, j + 1) * (1 - a) + wet(i + 1, j + 1) * a) * b > 0.5) kind[y * T + x] = seaBy(Math.floor(x / SUB), Math.floor(y / SUB));
  }
  // the islands' outlines, by rows of texels
  const inside = new Uint8Array(T * T);
  for (const r of rings) for (let y = 0; y < T; y++) {
    const v = (y + 0.5) / SUB, at = [];
    for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) if (r[i + 1] > v !== r[k + 1] > v) at.push(r[i] + ((v - r[i + 1]) / (r[k + 1] - r[i + 1])) * (r[k] - r[i]));
    at.sort((p, q) => p - q); for (let k = 0; k + 1 < at.length; k += 2) for (let x = Math.max(0, Math.ceil(at[k] * SUB - 0.5)); x < T && (x + 0.5) / SUB < at[k + 1]; x++) inside[y * T + x] = 1;
  }
  if (rings.length) {
    const on = new Uint8Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let c = 0; for (let q = 0; q < SUB * SUB; q++) c += inside[(j * SUB + Math.floor(q / SUB)) * T + i * SUB + (q % SUB)]; on[j * n + i] = c === 0 ? 0 : c === SUB * SUB ? 1 : 2; }
    const main = (i, j) => { for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) if (a >= 0 && b >= 0 && a < n && b < n && !on[b * n + a] && cells[b * n + a] > 1) return true; return false; }; // (land that no outline reaches: the mainland's shore)
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (on[j * n + i] === 2 || (on[j * n + i] === 0 && cells[j * n + i] <= 1) || (on[j * n + i] === 1 && cells[j * n + i] !== 1)) for (let q = 0; q < SUB * SUB; q++) {
      const k = (j * SUB + Math.floor(q / SUB)) * T + i * SUB + (q % SUB); if (inside[k]) kind[k] = 0; else if (on[j * n + i] === 2 ? !main(i, j) : !main(i, j) && kind[k] === 0) kind[k] = 1;
    }
  }
  // a mapped coastline (its land on the left as it runs) has the last word up to REACH from it: an island of 100 m cells had square corners. Water on its land side is a river's or a pond's
  const { near, lean, follow } = lines(T);
  for (const l of coast) follow(l);
  // so has an island's own outline where no coastline is mapped: by its texels of 25 m alone its shore was a stair
  const done = Uint8Array.from(lean, (v) => (v ? 1 : 0));
  for (const r of rings) follow([...r, r[0], r[1]], (k) => (done[k] || kind[k] !== (inside[k] ? 0 : 1) ? 0 : inside[k] ? 1 : -1));
  for (let k = 0; k < T * T; k++) if (lean[k]) { const sea = lean[k] < 0; if (sea) kind[k] = 1; else if (kind[k] === 1) kind[k] = 0; }
  // m to the nearest texel of a kind (two sweeps, 25 m straight and 35 m across)
  const far = (is) => {
    const d = new Float32Array(T * T).fill(1e6); for (let k = 0; k < d.length; k++) if (is(kind[k])) d[k] = 0;
    const go = (k, x, y, a, b) => { const X = x + a, Y = y + b; if (X >= 0 && Y >= 0 && X < T && Y < T) d[k] = Math.min(d[k], d[Y * T + X] + (a && b ? 35.4 : 25)); };
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const k = y * T + x; go(k, x, y, -1, 0); go(k, x, y, 0, -1); go(k, x, y, -1, -1); go(k, x, y, 1, -1); }
    for (let y = T - 1; y >= 0; y--) for (let x = T - 1; x >= 0; x--) { const k = y * T + x; go(k, x, y, 1, 0); go(k, x, y, 0, 1); go(k, x, y, 1, 1); go(k, x, y, -1, 1); }
    return d;
  };
  const toSea = far((k) => k === 1), toLand = far((k) => k === 0), o = RIM * SUB - 1, d = new Uint8Array(W * W), sand = new Uint8Array(W * W), mud = new Uint8Array(W * W), river = new Uint8Array(W * W), isle = new Uint8Array(W * W);
  const made = (i, j) => { const c = cells[j * n + i]; return !(c > 1) ? 0 : beach(i - RIM, j - RIM) ? 1 : MUD.has(c) ? 2 : BARE.has(c) ? 3 : 0; }; // (3: sand where the corners know nothing)
  const says = new Uint8Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let s = made(i, j); if (!s && cells[j * n + i] <= 1) for (let b = Math.max(0, j - 1); b <= Math.min(n - 1, j + 1) && !s; b++) for (let a = Math.max(0, i - 1); a <= Math.min(n - 1, i + 1) && !s; a++) s = made(a, b); says[j * n + i] = s; } // (an outline's land in a cell of sea: as the land beside it)
  const S = new Float32Array(T * T), M = new Float32Array(T * T), by = new Float32Array(T * T);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const k = y * T + x, s = says[Math.floor(y / SUB) * n + Math.floor(x / SUB)]; by[k] = Math.min(toSea[k], toLand[k]) < 65 ? 1 : 1e-6; // (what lies off the strand has no say in it)
    if (s === 1 || s === 2) { (s === 1 ? S : M)[k] = by[k]; continue; }
    const u = Math.min(1, Math.max(0, ((x + 0.5) / SUB - RIM) / (n - 2 * RIM))), v = Math.min(1, Math.max(0, ((y + 0.5) / SUB - RIM) / (n - 2 * RIM))); let a = 0, b = 0, none = 1;
    for (let q = 0; q < 4; q++) if (kinds[q]) { const w = (q & 1 ? u : 1 - u) * (q > 1 ? v : 1 - v); none -= w; if (kinds[q] !== "mud") a += w; if (kinds[q] !== "sand") b += w; }
    S[k] = (a + (s === 3 ? none : 0)) * by[k]; M[k] = b * by[k];
  }
  const soft = (A) => { for (const [p, q] of [[1, T], [T, 1]]) { const B = A.slice(); for (let i = 0; i < T; i++) for (let j = 0; j < T; j++) { let s = 0; for (let e = Math.max(0, j - 3); e <= Math.min(T - 1, j + 3); e++) s += B[i * q + e * p]; A[i * q + j * p] = s; } } }; // (from one kind to the next in 150 m along the strand)
  soft(S); soft(M); soft(by);
  const off = new Float32Array(T * T); for (let k = 0; k < T * T; k++) off[k] = Math.max(-150, Math.min(150, kind[k] ? 12.5 - toLand[k] : toSea[k] - 12.5));
  const round = (A) => { for (const [p, q] of [[1, T], [T, 1]]) { const B = A.slice(); for (let i = 0; i < T; i++) for (let j = 2; j < T - 2; j++) { const k = i * q + j * p; A[k] = (B[k - 2 * p] + B[k - p] + B[k] + B[k + p] + B[k + 2 * p]) / 5; } } return A; };
  { const a = round(off.slice()), b = round(a.slice()); for (let k = 0; k < T * T; k++) off[k] = 2 * a[k] - b[k]; } // (a shore known by its cells alone is rounded off, no stair of 25 m; twice less once: an islet of one cell does not shrink away)
  let any = false;
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const k = (y + o) * T + x + o, q = y * W + x; if (kind[k] === 1) any = true;
    const raw = kind[k] === 1 ? toLand[k] - 12.5 : toSea[k] - 12.5, thin = !kind[k] && toSea[k] < 30 && toSea[k - 1] < 30 && toSea[k + 1] < 30 && toSea[k - T] < 30 && toSea[k + T] < 30, line = lean[k] ? Math.max(Math.sqrt(near[k]) * 100, thin ? 9 : 0) /* (a reef one texel wide stays whole) */ : raw, m = Math.max(-FAR, Math.min(FAR, line > raw + 36 ? raw : lean[k] ? line : kind[k] === 1 ? -off[k] : off[k])); // (from the mapped line itself, not from its texels of 25 m: they left the shore in steps. Another water nearer than the line counts by its texels)
    d[q] = kind[k] === 2 ? 128 - Math.min(FAR, Math.round(toLand[k] - 12.5)) /* (where it runs into the sea there is no land between: as 255 a strip of ground 25 m wide with square corners lay across the mouth) */ : 128 + Math.round(kind[k] === 1 ? -m : m); river[q] = kind[k] === 2 ? 255 : 0; isle[q] = inside[k];
    sand[q] = Math.min(255, Math.round((255 * S[k]) / by[k])); mud[q] = Math.min(255, Math.round((255 * M[k]) / by[k]));
  }
  return any ? { d, sand, mud, river, isle } : null;
}
/** At the place (u, v) of the tile, 0 … 1 from its north-west corner: {d m from the sea's line (< 0: in the sea), sand, mud, rock, river}. */
export function shoreAt(s, u, v) {
  const x = u * N + 0.5, y = v * N + 0.5, i = Math.min(W - 2, Math.max(0, Math.floor(x))), j = Math.min(W - 2, Math.max(0, Math.floor(y))), a = x - i, b = y - j, k = j * W + i;
  const at = (A) => (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + W] * (1 - a) + A[k + W + 1] * a) * b;
  const d = at(s.d) - 128, w = at(s.river), sand = at(s.sand) / 255, mud = at(s.mud) / 255, rock = Math.max(0, sand + mud - 1); return { d, sand: sand - rock, mud: mud - rock, rock, river: w > (d < 0 ? 127 : 2) };
}
/** The boulders of a bare rock in the sea, r its outline [x, y, …] in m → [[x, y, radius, height]…]: the largest first, as many as fill it, the same at every visit. Pure. */
export function stones(r) {
  const X = r.filter((_, i) => !(i & 1)), Y = r.filter((_, i) => i & 1), x0 = Math.min(...X), y0 = Math.min(...Y), x1 = Math.max(...X), y1 = Math.max(...Y), R = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); }, all = [], out = [];
  for (let j = 0; y0 + j * 4 < y1; j++) for (let i = 0; x0 + i * 4 < x1; i++) {
    const x = x0 + (i + R(i, j + 7)) * 4, y = y0 + (j + R(i + 5, j)) * 4; let on = false, d = Infinity;
    for (let a = 0, b = r.length - 2; a < r.length; b = a, a += 2) { const ux = r[a] - r[b], uy = r[a + 1] - r[b + 1], f = Math.min(1, Math.max(0, ((x - r[b]) * ux + (y - r[b + 1]) * uy) / (ux * ux + uy * uy || 1))); d = Math.min(d, Math.hypot(x - r[b] - f * ux, y - r[b + 1] - f * uy)); if (r[a + 1] > y !== r[b + 1] > y && x < r[a] + ((y - r[a + 1]) / (r[b + 1] - r[a + 1])) * (r[b] - r[a])) on = !on; }
    if (on) all.push([x, y, Math.min(13, d + 1.5) * (0.7 + 0.3 * R(x, y))]);
  }
  if (!all.length) all.push([(x0 + x1) / 2, (y0 + y1) / 2, Math.max(2, Math.min(x1 - x0, y1 - y0) / 2)]);
  for (const [x, y, q] of all.sort((a, b) => b[2] - a[2])) if (out.every((s) => Math.hypot(s[0] - x, s[1] - y) > 0.7 * s[2])) out.push([x, y, q, q * (0.35 + 0.45 * R(y, x))]);
  return out;
}
/** m over the sea at (x, y) on those boulders; 0 beside them. */
export function stoneTop(S, x, y) {
  let h = 0; for (const [a, b, r, t] of S) { const d = ((x - a) ** 2 + (y - b) ** 2) / (r * r); if (d < 1) h = Math.max(h, t * Math.sqrt(1 - d) * (0.82 + 0.18 * Math.sin(x * 0.9 + a) * Math.sin(y * 1.1 + b))); }
  return h;
}
/** Low ground in the sea is the sea: the tile's height corners there that stand up to 5 m high lie at 0 m (its drawn grid, in place), and any within CLIFF of the land (the 30 m heights smear a bluff out past its foot: plates of sand stood in the sea off Mũi Né). What is higher farther out is a rock that no outline knows, it stays where it is large or steep: up to a hectare and 15 m high it is the radar's smear, and lay in the sea as a flat plate of six sides. And land of an outline, sunk with the cells of sea or by the 30 m heights (a coral island of 1 m), comes up out of the water. */
const lowered = new WeakSet(); // (once a grid: a second time would press the bluffs down again)
export function lower(t, s) {
  const [h, G] = hgrid(t); if (lowered.has(h)) return; lowered.add(h);
  const C = t.cls ? t.G : 0, sea = (i, j) => { for (const b of [-0.5, 0.5]) for (const a of [-0.5, 0.5]) { const x = Math.floor(((i + a) * C) / G), y = Math.floor(((j + b) * C) / G); if (x >= 0 && y >= 0 && x < C && y < C && t.cls[y * C + x] === 0) return true; } return false; };
  for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) { const k = j * (G + 1) + i; if (h[k] <= 0 && C) { const q = shoreAt(s, i / G, j / G); if (q.d < STRAND && q.d > -FAR && !q.river) h[k] = q.d > 0 ? Math.max(1, Math.min(10, Math.round(q.d * 0.4))) : 0; } /* (the sea's floor, 300 m down beside a reef: the ground dived under the water inside its own line; and at 0 m, level with the sheet, a thin reef had slits of sea) */ if (h[k] < 10 && C && (sea(i, j) || s.isle?.[(Math.round((j / G) * (N - 1)) + 1) * W + Math.round((i / G) * (N - 1)) + 1])) { const q = shoreAt(s, i / G, j / G); if (q.d > 0 && !q.river) h[k] = Math.max(h[k], Math.min(10, Math.round(q.d * 0.4))); } if (h[k] > 0) { const q = shoreAt(s, i / G, j / G); if (q.d < 0 && !q.river && (h[k] <= 50 || q.d > -CLIFF)) h[k] = 0; else if (!q.river && q.d < STRAND) h[k] = Math.min(h[k], Math.max(1, Math.round(h[k] > 50 ? h[k] * (q.d / STRAND) ** 2 : q.d * 0.4))); } } // (land rises out of the sea from its line on, low land 1 in 25, a bluff within STRAND: a corner of the 25 m grid a step inland stood up at once and drew the shore as a stair)
  clear(h, G, s);
}

/** The heights that stand alone in the sea (d < 0), a hectare at most and under 15 m, go down to it; not those at the tile's edge, whose other half the next tile has. h: dm, (G + 1)², in place. */
export function clear(h, G, s) {
  const P = G + 1, most = Math.max(1, Math.floor((G / 64) ** 2)), out = (k) => { const q = shoreAt(s, (k % P) / G, Math.floor(k / P) / G); return q.d < 0 && !q.river; }, seen = new Uint8Array(P * P);
  for (let k = 0; k < P * P; k++) if (h[k] > 0 && !seen[k] && out(k)) {
    const L = [k]; let top = 0, edge = false; seen[k] = 1;
    for (let n = 0; n < L.length; n++) { const i = L[n] % P, j = Math.floor(L[n] / P); top = Math.max(top, h[L[n]]); if (!i || !j || i === G || j === G) { edge = true; continue; } for (const q of [L[n] - 1, L[n] + 1, L[n] - P, L[n] + P, L[n] - P - 1, L[n] - P + 1, L[n] + P - 1, L[n] + P + 1]) if (h[q] > 0 && !seen[q] && out(q)) { seen[q] = 1; L.push(q); } }
    if (!edge && L.length <= most && top < 150) for (const q of L) h[q] = 0;
  }
}

/** The ground along a bank (t.bank), once a grid as lower: in the water it lies as high as the nearest of the water's own cells, out of it it rises from the line on, 1 in 25, a bluff within STRAND. The other side of a dam stays. */
const settled = new WeakSet();
export function settle(t) {
  const [h, G] = hgrid(t), b = t.bank; if (!b || settled.has(h)) return; settled.add(h); if (!t.hf) t.raw = h.slice(); /* (country.js withFine) */
  const P = G + 1, C = t.G, f = G / C, Z = new Int16Array(P * P), way = new Uint8Array(P * P), L = [], most = Math.ceil((1.5 * G) / C), at = new Float32Array(P * P).fill(FAR);
  for (let k = 0; k < P * P; k++) { const m = bankAt(b, (k % P) / G, Math.floor(k / P) / G); if (m != null) at[k] = m; }
  for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) if (t.cls[y * C + x] === 1) for (let j = y * f; j <= (y + 1) * f; j++) for (let i = x * f; i <= (x + 1) * f; i++) { const k = j * P + i; if (!way[k] && at[k] < 0) { way[k] = 1; Z[k] = h[k]; L.push(k); } }
  // the tile's sides by what both tiles know: the water that touches them, along the side alone; a corner by itself. Each took the nearest water of its own half: up to 100 m of a step in the ground between two tiles
  const n = C + 2 * RIM, cell = (i, j) => (t.round?.length === n * n ? t.round[(j + RIM) * n + i + RIM] : t.cls[Math.max(0, Math.min(C - 1, j)) * C + Math.max(0, Math.min(C - 1, i))]), rim = (k) => { const i = k % P, j = (k - i) / P; return !i || !j || i === G || j === G; }, E = [];
  for (let k = 0; k < P * P; k++) if (rim(k)) { const x = (k % P) / f, y = Math.floor(k / P) / f, on = [Math.ceil(x) - 1, Math.floor(x)], up = [Math.ceil(y) - 1, Math.floor(y)]; way[k] = 0; if (at[k] < 0 && on.some((i) => up.some((j) => cell(i, j) === 1))) { way[k] = 1; Z[k] = h[k]; E.push(k); } }
  for (const [o, d] of [[0, 1], [P * G, 1], [0, P], [G, P]]) for (const [a, b] of [[1, 1], [G - 1, -1]]) for (let i = a; i > 0 && i < G; i += b) { const k = o + i * d, q = k - b * d; if (way[q] && way[q] <= most && at[k] < FAR && (!way[k] || way[q] + 1 < way[k])) { if (!way[k]) E.push(k); way[k] = way[q] + 1; Z[k] = Z[q]; } }
  L.push(...E.sort((a, b) => way[a] - way[b])); const own = new Set(E), S = L.filter((k) => !rim(k) || own.delete(k)); L.length = 0; L.push(...S);
  for (let n = 0; n < L.length; n++) { const k = L[n], i = k % P, w = way[k] + 1; if (w <= most + 1) for (const [q, ok] of [[k - 1, i], [k + 1, i < G], [k - P, k >= P], [k + P, k < P * G]]) if (ok && !way[q] && at[q] < FAR && !rim(q)) { way[q] = w; Z[q] = Z[k]; L.push(q); } }
  for (const k of L) { const m = at[k], r = h[k] - Z[k]; if (m < 0) h[k] = Z[k]; else if (r > -10) h[k] = Z[k] + (m >= STRAND ? Math.max(r, 10) : Math.max(1, Math.round(r > 50 ? r * (m / STRAND) ** 2 : m * 0.4))); }
}

let beachP = null, isleP = null;
const get = (u) => refetch(new URL(`data/${u}`, document.baseURI)).then((r) => { if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r.json(); });
/** A tile cut from its parent (cells of 400 m) in G × G cells, its heights drawn between the same corners. */
function finer(t, G) {
  const f = G / t.G, P = t.G + 1, h = new Int16Array((G + 1) ** 2), cls = new Uint8Array(G * G);
  for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) { const u = Math.min(t.G - 1, Math.floor(i / f)), v = Math.min(t.G - 1, Math.floor(j / f)), a = i / f - u, b = j / f - v, k = v * P + u; h[j * (G + 1) + i] = (t.h[k] * (1 - a) + t.h[k + 1] * a) * (1 - b) + (t.h[k + P] * (1 - a) + t.h[k + P + 1] * a) * b; if (i < G && j < G) cls[j * G + i] = t.cls[v * t.G + u]; }
  Object.assign(t, { G, h, cls });
}
/** The tile's shore, once (t.shore: null where there is none); its heights are mended with it. A list that cannot be read: by the cells alone, and asked for again with the next tile. */
export async function load(t) {
  if (t.z !== 9 || !t.cls) return;
  if (t.shore !== undefined) { if (t.shore) lower(t, t.shore); settle(t); return; } // (its finer heights came after)
  const s = side(9), x0 = t.x * s - RIM / 2, y0 = t.y * s - RIM / 2, coast = [], bank = [], cells = await classesIn(x0, y0, s + RIM, coast, bank), n = (s + RIM) * 2;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (cells[j * n + i] === 255) cells[j * n + i] = t.cls[Math.min(t.G - 1, Math.max(0, j - RIM)) * t.G + Math.min(t.G - 1, Math.max(0, i - RIM))]; // (a neighbour that did not come)
  t.round = cells; // (country.js roundCls: the ground at the tile's edge)
  t.bank = bankOf(n, bank);
  if (!cells.includes(0)) { t.shore = null; settle(t); return; }
  const [B, L] = await Promise.all([(beachP ??= get("game/beaches.json").catch((e) => { beachP = null; console.warn("game: beaches", e); return null; })), (isleP ??= import("./detail/tiles.js").then((D) => D.isles()).catch((e) => { isleP = null; console.warn("game: islands' outlines", e); return []; }))]);
  const G = 64, key = (i, j) => `${t.x + Math.floor(i / G)}/${t.y + Math.floor(j / G)}`, list = (L) => (L || []).map(((k) => (q) => (k += q))(0)), sets = {}, beach = (i, j) => { const f = key(i, j), set = (sets[f] ??= new Set(list(B?.tiles[f]))); return set.has((j & 63) * G + (i & 63)); }; // (the neighbours' too: the strand goes on over the edge)
  // what the archive has wrong about the islands (game_country.py isle_mend): sea where one lies, squares of land round it
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) for (const [c, L] of Object.entries(B?.cells?.[key(a * G, b * G)] || {})) {
    if (!a && !b && t.G < G) finer(t, G);
    for (const k of list(L)) { const i = a * G + (k % G) + RIM, j = b * G + Math.floor(k / G) + RIM; if (i >= 0 && j >= 0 && i < n && j < n) cells[j * n + i] = +c; if (!a && !b) t.cls[k] = +c; }
  }
  const e = s + RIM, here = ({ b }) => b[0] < x0 + e && b[2] > x0 && b[1] < y0 + e && b[3] > y0, near = L.filter(here), bare = (L.rocks || []).filter(here), rings = near.map(({ r }) => Array.from(r, (c, i) => (c - (i % 2 ? y0 : x0)) * 2));
  t.shore = shoreOf(cells, rings, beach, [0, 1, 2, 3].map((q) => Object.keys(B?.kinds || {}).find((m) => B.kinds[m].includes(`${t.x + (q & 1)}/${t.y + (q >> 1)}`))), coast.filter((l) => !bare.some(({ b }) => l.every((v, i) => v > (b[i & 1] - (i % 2 ? y0 : x0)) * 2 - 0.15 && v < (b[2 + (i & 1)] - (i % 2 ? y0 : x0)) * 2 + 0.15)))); // (no ground under the rocks: a flat plate of six sides stood there)
  t.rocks = bare.map(({ r, b }) => ({ b: b.map((v, i) => (v - (i & 1 ? t.y : t.x) * s) * 200), S: stones(Array.from(r, (v, i) => (v - (i & 1 ? t.y : t.x) * s) * 200)) })); // (m from the tile's north-west corner)
  if (t.shore) lower(t, t.shore); settle(t);
}
