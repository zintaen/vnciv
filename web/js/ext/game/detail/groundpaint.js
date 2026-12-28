// The ground of a street square on the 2.5D map (owner 2026-12-25: the city read as built in a desert): grass, parks, pitches,
// yards and bare earth as OpenStreetMap has them (the tile's `cover`, pipeline/build/ground_cover.py). Between them, where the
// map says nothing, it is inferred: a yard in calm grey round the houses, dull green on what lies open in a town; bare earth never.
// Out of town nothing is painted: the land under it (the 2D map's picture, the country's 100 m cells) knows forest, field and paddy.
import { dice } from "../fartrees.js";
export const KINDS = ["park", "grass", "wood", "pitch", "court", "track", "cemetery", "farm", "paved", "bare", "sand"]; // (ground_cover.py's)
export const FILL = { park: "#8fa968", grass: "#9bb072", wood: "#78965a", pitch: "#7fa858", court: "#6f8f86", track: "#b0705a", cemetery: "#a4ad86", farm: "#a9b06f", paved: "#bdbbb5", bare: "#c4ae88", sand: "#dccba6" };
export const YARD = "#bcb9b1", OPEN = "#a7ad8c", PATH = "#cfccc4", WET = "#7f9a98"; // (the rivers of the delta: green-grey, brown from close by)
const VILLAGE = 250, EARTH = "#aea98c", LAWN = "#8c9a6c"; // houses in and round a street square: fewer is a village
const TOWN = new Set([7, 8, 15]), OPEN_M = 24, EDGE = 35; // the country's cells that are town, works, or land of no known kind; m round a house that are its village's, not the forest's (with its blur under the 40 m a tile knows past its edge)
export const YARD_M = 14; const GRID = 9; // m: how far a house's yard reaches; a tree is tried every GRID in a park
const SHARE = { park: 0.55, wood: 0.85, cemetery: 0.12 };

/** Paints the tile's ground on `ctx` (n × n px over 2H × 2H metres, north up). p: {cover, near: all houses' rows, cells: the country's classes of its 100 m cells, rows from the north; none: a town all over}. isles: draw.js islesOf, the islands by the water they lie in (an island's first point can lie just outside it). The water's areas are left out: its own surface, or the 2D map's, shows there (painted, the floor, which is see-through and drawn last, lay over the sea); a stream known by its line alone has no surface: painted, or (hollow) left out too, for the 2D map's own. */
export function paintGround(ctx, n, H, { cover = [], near = [], paths = [], water = [], land = [], rivers = [], cells = null, isles = null, hollow = false }) {
  const k = n / (2 * H), poly = (r, i0 = 0) => { for (let i = i0; i + 1 < r.length; i += 2) ctx[i === i0 ? "moveTo" : "lineTo"]((r[i] + H) * k, (H - r[i + 1]) * k); ctx.closePath(); };
  const line = (r, w) => { ctx.lineWidth = Math.max(1, w * k); ctx.beginPath(); for (let i = 0; i + 1 < r.length; i += 2) ctx[i ? "lineTo" : "moveTo"]((r[i] + H) * k, (H - r[i + 1]) * k); ctx.stroke(); };
  ctx.fillStyle = ctx.strokeStyle = OPEN; ctx.lineJoin = "round";
  if (!cells) ctx.fillRect(0, 0, n, n);
  else { // (soft: no edge of a cell or of a halo shows)
    const N = Math.round(Math.sqrt(cells.length)), a = n / N; ctx.filter = `blur(${(9 * k).toFixed(1)}px)`;
    if (isles?.dry.length && cells.some((c) => c <= 1)) { // (an island the 100 m cells take for water, or no cell at all, is grass, EDGE m over the cells' edge, where their water still shows: one walked over water there)
      ctx.save(); ctx.beginPath(); for (const r of isles.dry) poly(r); ctx.clip(); ctx.fillStyle = ctx.strokeStyle = LAWN; ctx.lineWidth = 2 * EDGE * k; ctx.beginPath();
      cells.forEach((c, i) => { if (c <= 1) ctx.rect((i % N) * a, Math.floor(i / N) * a, a, a); }); ctx.stroke(); ctx.fill(); ctx.restore();
    }
    ctx.beginPath();
    const at = (X, Y) => X >= 0 && X < N && Y >= 0 && Y < N && TOWN.has(cells[Y * N + X]), shore = (c, i) => { if (c > 1) return false; const X = i % N, Y = Math.floor(i / N); for (let q = 0; q < 9; q++) if (at(X + (q % 3) - 1, Y + Math.floor(q / 3) - 1)) return true; return false; }; // (a cell half at sea or in a river beside the town: its dry part is town, the water is laid over it)
    cells.forEach((c, i) => { if (TOWN.has(c) || shore(c, i)) { const X = i % N, Y = Math.floor(i / N), x0 = X ? X * a : -n, y0 = Y ? Y * a : -n; ctx.rect(x0, y0, (X === N - 1 ? 2 * n : (X + 1) * a) - x0 + 0.5, (Y === N - 1 ? 2 * n : (Y + 1) * a) - y0 + 0.5); } }); ctx.fill();
    ctx.lineWidth = 2 * OPEN_M * k; ctx.fillStyle = ctx.strokeStyle = near.length < VILLAGE ? LAWN : OPEN; ctx.beginPath(); for (const r of near) poly(r, 2); ctx.stroke(); ctx.fill(); ctx.filter = "none";
  }
  // (a village's yards are trodden earth and grass that run into the land round them: in a town's pale grey each house stood on a round white patch)
  const village = near.length < VILLAGE;
  ctx.lineJoin = "round"; ctx.lineWidth = 2 * (village ? 6 : YARD_M) * k; ctx.strokeStyle = ctx.fillStyle = village ? EARTH : YARD; if (village) ctx.filter = `blur(${(3 * k).toFixed(1)}px)`;
  ctx.beginPath(); for (const r of near) poly(r, 2); ctx.stroke(); ctx.fill(); ctx.filter = "none";
  for (const [kind, ...rings] of cover) { ctx.fillStyle = FILL[KINDS[kind]] || YARD; ctx.beginPath(); for (const r of rings) poly(r); ctx.fill("evenodd"); }
  ctx.lineCap = "round"; ctx.strokeStyle = PATH; // (footways and lanes of a park, as light as its paving)
  for (const [w, ...r] of paths) line(r, w);
  ctx.strokeStyle = WET; if (hollow) ctx.globalCompositeOperation = "destination-out";
  for (const [w, ...r] of rivers) if (w > 0) line(r, Math.min(w, 400));
  ctx.globalCompositeOperation = "destination-out"; // (an island is a ring in its water)
  for (const w of water) { ctx.beginPath(); poly(w); for (const r of isles ? isles(w) : land.filter((r) => inRing(w, r[0], r[1]))) poly(r); ctx.fill("evenodd"); }
  ctx.globalCompositeOperation = "source-over";
}

/** Is the ground at (x, y) of a tile (its own metres, side 2H) shown as water by the country's cells: a cell of sea or water not beside a town's (paintGround lays land over those)? */
export function cellWet(cells, H, x, y) {
  const N = Math.round(Math.sqrt(cells?.length || 0)), i = Math.floor(((x + H) / (2 * H)) * N), j = Math.floor(((H - y) / (2 * H)) * N);
  if (!(i >= 0 && j >= 0 && i < N && j < N) || !(cells[j * N + i] <= 1) || cells[j * N + i] == null) return false;
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (i + a >= 0 && j + b >= 0 && i + a < N && j + b < N && TOWN.has(cells[(j + b) * N + i + a])) return false;
  return true;
}
const inRing = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
/** The surface at (x, y): the topmost area's kind, else null. */
export function kindAt(cover, x, y) {
  for (let i = cover.length - 1; i >= 0; i--) { let c = false; for (let k = 1; k < cover[i].length; k++) if (inRing(cover[i][k], x, y)) c = !c; if (c) return KINDS[cover[i][0]]; }
  return null;
}
/** Trees of the parks and woods the map has no single trees for → [[x, y]…], the same at every visit; free(x, y): no house, street, water there. */
export function parkTrees(cover, H, seed, free, known = []) {
  const rnd = dice(seed), out = [], has = new Set(known.map(([x, y]) => `${Math.floor(x / 25)},${Math.floor(y / 25)}`));
  if (!cover.some((c) => SHARE[KINDS[c[0]]])) return out;
  for (let y = -H + GRID / 2; y < H; y += GRID) for (let x = -H + GRID / 2; x < H; x += GRID) {
    const X = x + (rnd() - 0.5) * 7, Y = y + (rnd() - 0.5) * 7, u = rnd();
    if (Math.abs(X) >= H || Math.abs(Y) >= H || has.has(`${Math.floor(X / 25)},${Math.floor(Y / 25)}`)) continue; // (single trees mapped here: these are the true ones)
    if (u < (SHARE[kindAt(cover, X, Y)] || 0) && free(X, Y)) out.push([X, Y]);
  }
  return out;
}
