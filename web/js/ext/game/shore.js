// The shore of the sea in a near tile of the country layer (z9, 6.4 km): how far each place lies from the sea's line, and whether that shore is sand or mud. The line is an island's own outline where one crosses
// a 100 m cell (islands2d.json), else the edge of the cells of sea, its corners cut; rivers and ponds are not its business. The ground's paint (ground.js), who swims (stream.js seaAt), what grows (cover.js,
// systems/tile-trees.js) all ask this one field. Pure but for `load`; node: shore.test.mjs.
import { classesIn, hgrid, side } from "./country.js";
import { refetch } from "../../app/refetch.js";
export const N = 256, W = N + 2, FAR = 127; // texels a tile's side (25 m), with one more on every side; m: farther off is all the same
export const CLIFF = 75, STRAND = 40; const REACH = 1.5, RIM = 2, SUB = 4, BARE = new Set([7, 8, 13]), MUD = new Set([11, 12]); // cells; 100 m cells read round the tile; texels a cell's side; bare or built land has a sand shore, wetland and mangrove one of mud

/** cells: the classes of n × n cells of 100 m by rows, `RIM` more than the tile on every side; rings: islands' outlines in cells (0 = the first cell's corner); beach(i, j): is cell i, j of the tile a mapped beach; kind: what the coast is made of thereabouts ("sand", "mud"), for land that says nothing itself.
 *  → null (no sea near) | {d: Uint8Array W × W, 128 + m from the sea's line, over 128 land; 255 far; sand: the same, 255 on a sand shore; mud; river: 255 on water that is no sea, its d as in the sea}. */
export function shoreOf(cells, rings = [], beach = () => false, kind0 = "", coast = []) {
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
  const near = new Float32Array(T * T).fill(REACH * REACH), lean = new Float32Array(T * T);
  for (const l of coast) for (let q = 2; q + 1 < l.length; q += 2) {
    const ax = l[q - 2], ay = l[q - 1], dx = l[q] - ax, dy = l[q + 1] - ay, L = dx * dx + dy * dy; if (!L) continue;
    const to = (v, e) => Math.min(T - 1, Math.max(0, Math.floor((v + e) * SUB)));
    for (let y = to(Math.min(ay, l[q + 1]), -REACH); y <= to(Math.max(ay, l[q + 1]), REACH); y++) for (let x = to(Math.min(ax, l[q]), -REACH); x <= to(Math.max(ax, l[q]), REACH); x++) {
      const px = (x + 0.5) / SUB - ax, py = (y + 0.5) / SUB - ay, f = Math.min(1, Math.max(0, (px * dx + py * dy) / L)), d = (px - f * dx) ** 2 + (py - f * dy) ** 2, k = y * T + x, s = (dy * px - dx * py) / Math.sqrt(L);
      if (d < near[k] - 1e-6 || (d < near[k] + 1e-6 && Math.abs(s) > Math.abs(lean[k]))) { near[k] = Math.min(near[k], d); lean[k] = s; } // (at a corner both its lines are as near: the one that faces the place tells the side)
    }
  }
  for (let k = 0; k < T * T; k++) if (lean[k]) { const sea = lean[k] < 0; if (sea) kind[k] = 1; else if (kind[k] === 1) kind[k] = 0; }
  // m to the nearest texel of a kind (two sweeps, 25 m straight and 35 m across)
  const far = (is) => {
    const d = new Float32Array(T * T).fill(1e6); for (let k = 0; k < d.length; k++) if (is(kind[k])) d[k] = 0;
    const go = (k, x, y, a, b) => { const X = x + a, Y = y + b; if (X >= 0 && Y >= 0 && X < T && Y < T) d[k] = Math.min(d[k], d[Y * T + X] + (a && b ? 35.4 : 25)); };
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const k = y * T + x; go(k, x, y, -1, 0); go(k, x, y, 0, -1); go(k, x, y, -1, -1); go(k, x, y, 1, -1); }
    for (let y = T - 1; y >= 0; y--) for (let x = T - 1; x >= 0; x--) { const k = y * T + x; go(k, x, y, 1, 0); go(k, x, y, 0, 1); go(k, x, y, 1, 1); go(k, x, y, -1, 1); }
    return d;
  };
  const toSea = far((k) => k === 1), toLand = far((k) => k === 0), o = RIM * SUB - 1, d = new Uint8Array(W * W), sand = new Uint8Array(W * W), mud = new Uint8Array(W * W), river = new Uint8Array(W * W);
  const made = (i, j) => { const c = cells[j * n + i]; return !(c > 1) ? "" : beach(i - RIM, j - RIM) ? "sand" : MUD.has(c) ? "mud" : kind0 || (BARE.has(c) ? "sand" : ""); };
  let any = false;
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const k = (y + o) * T + x + o, q = y * W + x, i = Math.floor((x + o) / SUB), j = Math.floor((y + o) / SUB); if (kind[k] === 1) any = true;
    const by = kind[k] === 1 ? toLand[k] - 12.5 : toSea[k] - 12.5, line = lean[k] ? Math.sqrt(near[k]) * 100 : by, m = Math.min(FAR, line > by + 36 ? by : line); // (from the mapped line itself, not from its texels of 25 m: they left the shore in steps. Another water nearer than the line counts by its texels)
    d[q] = kind[k] === 2 ? 128 - Math.min(FAR, Math.round(toLand[k] - 12.5)) /* (where it runs into the sea there is no land between: as 255 a strip of ground 25 m wide with square corners lay across the mouth) */ : 128 + Math.round(kind[k] === 1 ? -m : m); river[q] = kind[k] === 2 ? 255 : 0;
    let s = made(i, j); if (!s && cells[j * n + i] <= 1) for (let b = j - 1; b <= j + 1 && !s; b++) for (let a = i - 1; a <= i + 1 && !s; a++) s = made(a, b); // (an outline's land in a cell of sea: as the land beside it)
    sand[q] = s === "sand" ? 255 : 0; mud[q] = s === "mud" ? 255 : 0;
  }
  return any ? { d, sand, mud, river } : null;
}
/** At the place (u, v) of the tile, 0 … 1 from its north-west corner: {d m from the sea's line (< 0: in the sea), sand, mud, river}. */
export function shoreAt(s, u, v) {
  const x = u * N + 0.5, y = v * N + 0.5, i = Math.min(W - 2, Math.max(0, Math.floor(x))), j = Math.min(W - 2, Math.max(0, Math.floor(y))), a = x - i, b = y - j, k = j * W + i;
  const at = (A) => (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + W] * (1 - a) + A[k + W + 1] * a) * b;
  const d = at(s.d) - 128, w = at(s.river); return { d, sand: at(s.sand) / 255, mud: at(s.mud) / 255, river: w > (d < 0 ? 127 : 2) };
}
/** Low ground in the sea is the sea: the tile's height corners there that stand up to 5 m high lie at 0 m (its drawn grid, in place), and any within CLIFF of the land (the 30 m heights smear a bluff out past its foot: plates of sand stood in the sea off Mũi Né). What is higher farther out is a rock that no outline knows, it stays. */
const lowered = new WeakSet(); // (once a grid: a second time would press the bluffs down again)
export function lower(t, s) {
  const [h, G] = hgrid(t); if (lowered.has(h)) return; lowered.add(h);
  for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) { const k = j * (G + 1) + i; if (h[k] > 0) { const q = shoreAt(s, i / G, j / G); if (q.d < 0 && !q.river && (h[k] <= 50 || q.d > -CLIFF)) h[k] = 0; else if (!q.river && q.d < STRAND) h[k] = Math.min(h[k], Math.max(1, Math.round(h[k] > 50 ? h[k] * (q.d / STRAND) ** 2 : q.d * 0.4))); } } // (land rises out of the sea from its line on, low land 1 in 25, a bluff within STRAND: a corner of the 25 m grid a step inland stood up at once and drew the shore as a stair)
}

let beachP = null, isleP = null;
const get = (u) => refetch(new URL(`data/${u}`, document.baseURI)).then((r) => { if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r.json(); });
/** The tile's shore, once (t.shore: null where there is none); its heights are mended with it. A list that cannot be read: by the cells alone, and asked for again with the next tile. */
export async function load(t) {
  if (t.z !== 9 || !t.cls) return;
  if (t.shore !== undefined) { if (t.shore) lower(t, t.shore); return; } // (its finer heights came after)
  const s = side(9), x0 = t.x * s - RIM / 2, y0 = t.y * s - RIM / 2, coast = [], cells = await classesIn(x0, y0, s + RIM, coast), n = (s + RIM) * 2;
  if (!cells.includes(0)) { t.shore = null; return; }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (cells[j * n + i] === 255) cells[j * n + i] = t.cls[Math.min(t.G - 1, Math.max(0, j - RIM)) * t.G + Math.min(t.G - 1, Math.max(0, i - RIM))]; // (a neighbour that did not come)
  const [B, L] = await Promise.all([(beachP ??= get("game/beaches.json").catch((e) => { beachP = null; console.warn("game: beaches", e); return null; })), (isleP ??= import("./detail/tiles.js").then((D) => D.isles()).catch((e) => { isleP = null; console.warn("game: islands' outlines", e); return []; }))]);
  const set = new Set(); let k = 0; for (const q of B?.tiles[`${t.x}/${t.y}`] || []) set.add((k += q));
  const e = s + RIM, rings = L.filter(({ b }) => b[0] < x0 + e && b[2] > x0 && b[1] < y0 + e && b[3] > y0).map(({ r }) => Array.from(r, (c, i) => (c - (i % 2 ? y0 : x0)) * 2));
  t.shore = shoreOf(cells, rings, (i, j) => i >= 0 && j >= 0 && i < t.G && j < t.G && set.has(j * t.G + i), ["sand", "mud"].find((q) => B?.kinds[q].includes(`${t.x}/${t.y}`)), coast); if (t.shore) lower(t, t.shore);
}
