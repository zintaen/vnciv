// The ground of a street square on the 2.5D map (owner 2026-12-25: the city read as built in a desert): grass, parks, pitches,
// yards and bare earth as OpenStreetMap has them (the tile's `cover`, pipeline/build/ground_cover.py). Between them, where the
// map says nothing, it is inferred: a yard in calm grey round the houses, dull green on what lies open in a town; bare earth never.
// Out of town nothing is painted: the land under it (the 2D map's picture, the country's 100 m cells) knows forest, field and paddy.
import { dice } from "../fartrees.js";
import { TREES, WOODS } from "../world/place.js";
import { polyGrid } from "../../../core/space.js";
export const KINDS = ["park", "grass", "wood", "pitch", "court", "track", "cemetery", "farm", "paved", "bare", "sand"]; // (ground_cover.py's)
export const FILL = { park: "#8fa968", grass: "#9bb072", wood: "#78965a", pitch: "#7fa858", court: "#6f8f86", track: "#b0705a", cemetery: "#a4ad86", farm: "#a9b06f", paved: "#bdbbb5", bare: "#c4ae88", sand: "#dccba6" };
export const YARD = "#bcb9b1", OPEN = "#a7ad8c", PATH = "#cfccc4", WET = "#7f9a98"; // (the rivers of the delta: green-grey, brown from close by)
export const VILLAGE = 250; const EARTH = "#aea98c", LAWN = "#8c9a6c"; // houses in and round a street square: fewer is a village
export const OPEN_M = 24; const TOWN = new Set([7, 8, 15]), EDGE = 35; // the country's cells that are town, works, or land of no known kind; m round a house that are its village's, not the forest's (with its blur under the 40 m a tile knows past its edge)
export const YARD_M = 14; const GRID = 9; // m: how far a house's yard reaches; a tree is tried every GRID in a park
const BEACH = 14; // m
const SHARE = { park: 0.55, wood: 0.85, cemetery: 0.12 };

/** The sides [x, y, u, v] of islands' outlines that are shore: not those where the outline is cut at the square's edge (tiles.js ownRings), for there the island goes on: with sand along them a white band 28 m wide ran straight across Song Tử Tây. */
export function shoreLines(rings, H) {
  const cut = (a, b) => Math.abs(a) > H - 0.05 && Math.abs(a - b) < 0.05, out = [];
  for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (!cut(r[j], r[i]) && !cut(r[j + 1], r[i + 1])) out.push([r[j], r[j + 1], r[i], r[i + 1]]);
  return out;
}
/** Paints the tile's ground on `ctx` (n × n px over 2H × 2H metres, north up). p: {cover, near: all houses' rows, woods: (no cells) the classes with 2 more on every side, for its forests, cells: the country's classes of its 100 m cells and of `rim` more on every side (so that two squares paint the ground at their seam alike), rows from the north; none: a town all over; village: few houses, VILLAGE}. isles: draw.js islesOf, the islands by the water they lie in (an island's first point can lie just outside it). The water's areas are left out: its own surface, or the 2D map's, shows there (painted, the floor, which is see-through and drawn last, lay over the sea); a stream known by its line alone has no surface: painted, or (hollow) left out too, for the 2D map's own. */
export function paintGround(ctx, n, H, { cover = [], near = [], paths = [], water = [], land = [], rivers = [], cells = null, woods = null, rim = 0, isles = null, sea = null, sandy = false, hollow = false, at = null, village = near.length < VILLAGE }) {
  const k = n / (2 * H), poly = (r, i0 = 0, g = ctx) => { for (let i = i0; i + 1 < r.length; i += 2) g[i === i0 ? "moveTo" : "lineTo"]((r[i] + H) * k, (H - r[i + 1]) * k); g.closePath(); };
  // all the houses as one shape, put together from small ones: closePath measures the whole path so far, so a town's houses in one took 100 ms, a held frame at the tilt
  const swims = cells ? near.filter((r) => afloat(cells, H, r, rim)) : [], on = swims.length ? near.filter((r) => !swims.includes(r)) : near; const [rows, lone] = apart(on), done = new Map();
  const houses = (L) => {
    if (!globalThis.Path2D) { ctx.beginPath(); for (const r of L) poly(r, 2); ctx.stroke(); ctx.fill(); return; }
    let one = done.get(L); if (!one) { done.set(L, (one = new Path2D())); for (let i = 0; i < L.length; i += 32) { const q = new Path2D(); for (const r of L.slice(i, i + 32)) poly(r, 2, q); one.addPath(q); } }
    ctx.stroke(one); ctx.fill(one);
  };
  const line = (r, w) => { ctx.lineWidth = Math.max(1, w * k); ctx.beginPath(); for (let i = 0; i + 1 < r.length; i += 2) ctx[i ? "lineTo" : "moveTo"]((r[i] + H) * k, (H - r[i + 1]) * k); ctx.stroke(); };
  ctx.fillStyle = ctx.strokeStyle = OPEN; ctx.lineJoin = "round";
  if (!cells) {
    ctx.fillRect(0, 0, n, n);
    if (woods?.some((c) => TREES[c] > 1)) { // (a scene's square: a forest's floor under its trees, world/place.js landTrees, where the town's dull green lay)
      const N = Math.round(Math.sqrt(woods.length)), a = n / (N - 4); ctx.filter = `blur(${(9 * k).toFixed(1)}px)`; ctx.fillStyle = WOODS; ctx.beginPath(); woods.forEach((c, i) => { if (!(TREES[c] > 1)) return; const x = (i % N - 2) * a, y = (Math.floor(i / N) - 2) * a; if (at) wavy(ctx, x, y, x + a + 0.5, y + a + 0.5, a / 8, at[0] * n, at[1] * n, k); else ctx.rect(x, y, a + 0.5, a + 0.5); }); ctx.fill(); ctx.filter = "none"; ctx.fillStyle = OPEN;
    }
  }
  else { // (soft: no edge of a cell or of a halo shows)
    const N = Math.round(Math.sqrt(cells.length)), a = n / (N - 2 * rim); ctx.filter = `blur(${(9 * k).toFixed(1)}px)`;
    if (isles?.dry.length && cells.some((c) => c <= 1)) { // (an island the 100 m cells take for water, or no cell at all, is grass, EDGE m over the cells' edge, where their water still shows: one walked over water there)
      ctx.save(); ctx.beginPath(); for (const r of isles.dry) poly(r); ctx.clip(); ctx.fillStyle = ctx.strokeStyle = LAWN; ctx.lineWidth = 2 * EDGE * k; ctx.beginPath();
      cells.forEach((c, i) => { if (c <= 1) ctx.rect((i % N - rim) * a, (Math.floor(i / N) - rim) * a, a, a); }); ctx.stroke(); ctx.fill(); ctx.restore();
    }
    ctx.beginPath();
    const lay = ([x0, y0, x1, y1]) => (at ? wavy(ctx, x0, y0, x1, y1, a / 8, at[0] * n, at[1] * n, k) : ctx.rect(x0, y0, x1 - x0, y1 - y0));
    townCells(cells, N, rim, n).forEach(lay); ctx.fill();
    ctx.lineWidth = 2 * OPEN_M * k; ctx.fillStyle = ctx.strokeStyle = village ? LAWN : OPEN; houses(rows); ctx.filter = "none";
    const sheet = at ? waterCells(cells, N, rim, n) : []; if (sheet.length) { // (what is soft on land has an edge at the water: the town's colour ran out over the bay like a stain)
      ctx.save(); for (const r of isles?.dry || []) { ctx.beginPath(); ctx.rect(-n, -n, 3 * n, 3 * n); poly(r); ctx.clip("evenodd"); } // (one by one: an island with two outlines, its own and the sea's, was water again)
      ctx.globalCompositeOperation = "destination-out"; ctx.filter = "blur(1px)"; ctx.beginPath();
      sheet.forEach(lay); ctx.fill(); ctx.restore();
    }
    if (sandy && isles?.dry.length) { // (a coral island: white sand all round, BEACH m of it, thinning out under the grass)
      ctx.save(); ctx.beginPath(); for (const r of isles.dry) poly(r); ctx.clip(); ctx.filter = `blur(${(4 * k).toFixed(1)}px)`; ctx.strokeStyle = FILL.sand; ctx.lineWidth = 2 * BEACH * k; ctx.lineCap = "round"; ctx.beginPath(); for (const [x, y, u, v] of shoreLines(isles.dry, H)) { ctx.moveTo((x + H) * k, (H - y) * k); ctx.lineTo((u + H) * k, (H - v) * k); } ctx.stroke(); ctx.filter = "none"; ctx.restore();
    }
  }
  // (a village's yards are trodden earth and grass that run into the land round them: in a town's pale grey each house stood on a round white patch)
  // (straight along the walls, never round; and a house by itself has a small yard of earth and nothing more: on 14 m of pale grey with a soft green rim each farm of the delta stood on a round spot)
  ctx.lineJoin = "miter"; ctx.miterLimit = 2; ctx.lineWidth = 2 * LONE_M * k; ctx.strokeStyle = ctx.fillStyle = EARTH; houses(lone);
  ctx.lineWidth = 2 * (village ? 6 : YARD_M) * k; ctx.strokeStyle = ctx.fillStyle = village ? EARTH : YARD; if (village) ctx.filter = `blur(${(3 * k).toFixed(1)}px)`;
  houses(rows); if (swims.length) { ctx.lineWidth = 2 * FLOAT_M * k; ctx.beginPath(); for (const r of swims) poly(r, 2); ctx.stroke(); ctx.fill(); } ctx.filter = "none"; ctx.lineJoin = "round";
  for (const [kind, ...rings] of cover) { // (a wood as dark as the forest it is part of, in the map's light green it lay on a hill in pieces with hard edges; on the country's own forest nothing, whose floor shows. Not on the 2.5D map, hollow: no such floor is under it, the wood was cut there along the 100 m cells)
    const wood = KINDS[kind] === "wood", bare = wood && !hollow && cells?.some((c) => c === 4 || c === 12); ctx.fillStyle = wood && (!hollow || woods) ? WOODS : FILL[KINDS[kind]] || YARD;
    if (bare) { const N = Math.round(Math.sqrt(cells.length)), a = n / (N - 2 * rim); ctx.save(); ctx.beginPath(); cells.forEach((c, i) => { if (c !== 4 && c !== 12) ctx.rect((i % N - rim) * a, (Math.floor(i / N) - rim) * a, a, a); }); ctx.clip(); }
    ctx.beginPath(); for (const r of rings) poly(r); ctx.fill("evenodd"); if (bare) ctx.restore();
  }
  ctx.lineCap = "round"; ctx.strokeStyle = PATH; // (footways and lanes of a park, as light as its paving)
  for (const [w, ...r] of paths) line(r, w);
  ctx.strokeStyle = WET; if (hollow) ctx.globalCompositeOperation = "destination-out";
  for (const [w, ...r] of rivers) if (w > 0) line(r, Math.min(w, 400));
  ctx.globalCompositeOperation = "destination-out"; // (an island is a ring in its water)
  for (const w of water) { ctx.beginPath(); poly(w); for (const r of isles ? isles(w) : land.filter((r) => inRing(w, r[0], r[1]))) poly(r); ctx.fill("evenodd"); }
  if (sea) { // (past the country's shore line nothing is painted, whatever its 100 m cells say: green squares and yards lay on the sea)
    const q = 2 / k; /* (past the picture's edge too: its blur left a line of yard along the square's side, out over the sea) */ ctx.filter = "blur(1px)"; ctx.beginPath();
    for (let y = 0; y < n; y += 2) for (let x = 0, from = -1; x <= n; x += 2) { const on = x < n && sea(x / k - H + q / 2, H - y / k - q / 2) === true; if (on && from < 0) from = x; else if (!on && from >= 0) { const u = from ? from : -4, v = y ? y : -4; ctx.rect(u, v, (x < n ? x : n + 4) - u, (y + 2 < n ? y + 2 : n + 4) - v); from = -1; } }
    ctx.fill(); ctx.filter = "none";
  }
  ctx.globalCompositeOperation = "source-over";
}

/** A cell with uneven sides, as town and field meet: each point of them moved by up to 18 m, by its place in the country alone (X, Y: the picture's corner there, px), so that the next cell and the next square
 *  move it alike. In straight lines of 100 m the ground changed its colour as if cut with a knife. */
function wavy(ctx, x0, y0, x1, y1, d, X, Y, k) {
  let to = "moveTo"; const go = (x, y) => { const u = (X + x) / k, v = (Y + y) / k; ctx[to](x + k * (11 * Math.sin(u / 23 + 2 * Math.sin(v / 31)) + 7 * Math.sin(v / 9 + u / 37)), y + k * (11 * Math.sin(v / 21 + 2 * Math.sin(u / 33)) + 7 * Math.sin(u / 10 - v / 41))); to = "lineTo"; };
  const side = (ax, ay, bx, by) => { const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / d)); for (let i = 0; i < n; i++) go(ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n); };
  side(x0, y0, x1, y0); side(x1, y0, x1, y1); side(x1, y1, x0, y1); side(x0, y1, x0, y0); ctx.closePath();
}
/** Houses (rows) that stand together, and those by themselves: fewer than 3 others within GAP m. → [[…], […]] */
export const LONE_M = 4; const GAP = 14;
export function apart(rows) {
  const B = rows.map((r) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let i = 2; i + 1 < r.length; i += 2) { a = Math.min(a, r[i]); c = Math.max(c, r[i]); b = Math.min(b, r[i + 1]); d = Math.max(d, r[i + 1]); } return [a, b, c, d]; }), C = 40, grid = new Map(), out = [[], []];
  const cells = ([a, b, c, d], m, f) => { for (let i = Math.floor((a - m) / C); i <= Math.floor((c + m) / C); i++) for (let j = Math.floor((b - m) / C); j <= Math.floor((d + m) / C); j++) f(i * 4099 + j); };
  B.forEach((q, i) => cells(q, 0, (k) => (grid.get(k) || grid.set(k, []).get(k)).push(i)));
  B.forEach((q, i) => { const by = new Set(); cells(q, GAP, (k) => { if (by.size < 3) for (const o of grid.get(k) || []) { const p = B[o]; if (o !== i && Math.max(p[0] - q[2], q[0] - p[2], p[1] - q[3], q[1] - p[3]) < GAP) by.add(o); } }); out[by.size < 3 ? 1 : 0].push(rows[i]); });
  return out;
}

/** Is cell i sea or water beside a town's: half at sea or in a river, its dry part is town, the water is laid over it. */
const shore = (cells, N, i) => { if (cells[i] > 1 || cells[i] < 0) return false; const X = i % N, Y = Math.floor(i / N); for (let b = Y - 1; b <= Y + 1; b++) for (let a = X - 1; a <= X + 1; a++) if (a >= 0 && b >= 0 && a < N && b < N && TOWN.has(cells[b * N + a])) return true; return false; };
/** A cell of water that no mapped river, canal or lake runs through (openWater marks it): the satellite saw it whole. Only its half beside a town's cell is land, and a house in it has no
 *  yard but FLOAT_M round it, under its deck (world/decks.js): a flat field and round lawns lay on the bay at Cái Chiên. */
export const OPEN_WATER = 0.5, FLOAT_M = 1;
export function openWater(cells, H, rim, { water = [], rivers = [] }) {
  const N = Math.round(Math.sqrt(cells.length)), n = N - 2 * rim, a = (2 * H) / n, on = new Set(), at = (x, y) => on.add((Math.floor((H - y) / a) + rim) * N + Math.floor((x + H) / a) + rim);
  const line = (r, i0, shut) => { for (let i = i0; i + 1 < r.length; i += 2) { const j = i + 3 < r.length ? i + 2 : shut ? i0 : i, m = Math.max(1, Math.ceil(Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1]) / 25)); for (let q = 0; q <= m; q++) at(r[i] + ((r[j] - r[i]) * q) / m, r[i + 1] + ((r[j + 1] - r[i + 1]) * q) / m); } };
  for (const w of water) line(w, 0, true); for (const v of rivers) line(v, 1, false);
  return cells.map((c, i) => { const X = i % N - rim, Y = Math.floor(i / N) - rim; return c === 1 && !on.has(i) && X >= 0 && Y >= 0 && X < n && Y < n && !water.some((w) => inRing(w, (X + 0.5) * a - H, H - (Y + 0.5) * a)) ? OPEN_WATER : c; });
}
/** Where a cell of open water has town beside it: [east 1 | west -1 | 0, south 1 | north -1 | 0]. */
const halves = (cells, N, i) => { const X = i % N, Y = Math.floor(i / N), out = []; for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) { const a = X + u, b = Y + v; if (a >= 0 && b >= 0 && a < N && b < N && TOWN.has(cells[b * N + a])) out.push([u, v]); } return out; };
/** The cells painted as a town's ground, and those left to the water, as [x0, y0, x1, y1] on a picture n wide (rows from the north): what the painter lays, wavy, and the feet ask (cellWet). */
function townCells(cells, N, rim, n) {
  const a = n / (N - 2 * rim), out = [];
  cells.forEach((c, i) => { const X = i % N - rim, Y = Math.floor(i / N) - rim; if (c === OPEN_WATER) for (const [u, v] of halves(cells, N, i)) { const x = (X + (u > 0 ? 0.5 : 0)) * a, y = (Y + (v > 0 ? 0.5 : 0)) * a; out.push([x, y, x + (u ? a / 2 : a) + 0.5, y + (v ? a / 2 : a) + 0.5]); }
    else if (TOWN.has(c) || shore(cells, N, i)) out.push([X > -rim ? X * a : -n, Y > -rim ? Y * a : -n, X === N - rim - 1 ? 2 * n : (X + 1) * a + 0.5, Y === N - rim - 1 ? 2 * n : (Y + 1) * a + 0.5]); });
  return out;
}
function waterCells(cells, N, rim, n) {
  const a = n / (N - 2 * rim), out = [];
  cells.forEach((c, i) => { if (!(c <= 1 && c >= 0) || shore(cells, N, i)) return; const X = i % N - rim, Y = Math.floor(i / N) - rim, H4 = c === OPEN_WATER ? halves(cells, N, i) : [], on = (u, v) => !H4.some(([p, q]) => (!p || p === u) && (!q || q === v)), all = !H4.length;
    for (const v of all ? [0] : [-1, 1]) for (const u of all ? [0] : [-1, 1]) if (all || on(u, v)) { const s = all ? a : a / 2, x = X * a + (u > 0 ? s : 0), y = Y * a + (v > 0 ? s : 0); out.push([x, y, x + s + 0.5, y + s + 0.5]); } });
  return out;
}
/** The same outlines in the tile's metres, as the painter bends them: {town, sheet: polyGrid}, once for a tile's cells. */
const bent = new WeakMap();
function outlines(cells, H, rim, at) {
  let o = bent.get(cells); if (o) return o;
  const N = Math.round(Math.sqrt(cells.length)), n = 2 * H, a = n / (N - 2 * rim), ring = (q) => { const r = [], put = (x, y) => r.push(x - H, H - y); wavy({ moveTo: put, lineTo: put, closePath() {} }, ...q, a / 8, at[0] * n, at[1] * n, 1); return r; };
  bent.set(cells, (o = { town: polyGrid(townCells(cells, N, rim, n).map(ring)), sheet: polyGrid(waterCells(cells, N, rim, n).map(ring)) })); return o;
}
/** Is (x, y) where the painter took the ground off the water again: nothing painted before it is left there, a house's wide halo neither (OPEN_M; its yard comes after: yardOf). */
export const bare = (cells, H, x, y, rim, at) => !!at && outlines(cells, H, rim, at).sheet.inside(x, y) >= 0;
export const yardOf = (near) => (near.length < VILLAGE ? 6 : YARD_M);
/** Does the house of row r stand in open water? */
export const afloat = (cells, H, r, rim = 0) => { if (!cells?.includes(OPEN_WATER)) return false; let x = 0, y = 0; for (let i = 2; i + 1 < r.length; i += 2) { x += r[i]; y += r[i + 1]; } const n = (r.length - 2) / 2, N = Math.round(Math.sqrt(cells.length)); x /= n; y /= n; return Math.abs(x) < H && Math.abs(y) < H && cells[(Math.floor(((H - y) / (2 * H)) * (N - 2 * rim)) + rim) * N + Math.floor(((x + H) / (2 * H)) * (N - 2 * rim)) + rim] === OPEN_WATER && cellWet(cells, H, x, y, rim); };
/** Is the ground at (x, y) of a tile (its own metres, side 2H) shown as water by the country's cells: a cell of sea or water not beside a town's (paintGround lays land over those)? rim: as there; at: the tile's place, with which the painter's edges are wavy: up to 18 m off the cells' own, and the feet
 *  go by them (one walked on the bay, and swam on a town's ground, 296 of 1.5 million points). */
export function cellWet(cells, H, x, y, rim = 0, at = null) {
  const N = Math.round(Math.sqrt(cells?.length || 0)), n = N - 2 * rim, u = ((x + H) / (2 * H)) * n, v = ((H - y) / (2 * H)) * n, i = Math.floor(u), j = Math.floor(v), k = (j + rim) * N + i + rim;
  if (at) { if (!(i >= 0 && j >= 0 && i < n && j < n && cells[k] != null && cells[k] <= 1)) return false; const o = outlines(cells, H, rim, at); return o.town.inside(x, y) < 0 || o.sheet.inside(x, y) >= 0; }
  if (cells?.[k] === OPEN_WATER) return !halves(cells, N, k).some(([a, b]) => (!a || u - i > 0.5 === a > 0) && (!b || v - j > 0.5 === b > 0));
  return i >= 0 && j >= 0 && i < n && j < n && cells[k] != null && cells[k] <= 1 && !shore(cells, N, k);
}
/** Paints it with its yards and lawns gone over, BLEND m before the square's edge, into those of the squares beside it that are a town where it is a village (or the other way): at the edge both show the
 *  mean of the squares that meet there. vil: [v of the 9 squares round and with it, rows from the north] (tiles.js seamRound; null: no square there); canvas(n): a new one. */
const BLEND = 40; // m
export function paintSquare(ctx, n, H, p, vil, canvas) {
  const own = vil?.[4]; if (own == null) return paintGround(ctx, n, H, p);
  paintGround(ctx, n, H, { ...p, village: own }); if (!vil.some((v) => v != null && v !== own)) return;
  const other = canvas(n), o = other.getContext("2d"), mask = canvas(n), m = mask.getContext("2d"), d = m.createImageData(n, n), px = (2 * H) / n, off = (i, j) => { const v = vil[(j + 1) * 3 + i + 1]; return v != null && v !== own ? 1 : 0; };
  const side = (i) => { const u = (i + 0.5) * px, lo = 0.5 * Math.max(0, 1 - u / BLEND), hi = 0.5 * Math.max(0, 1 - (2 * H - u) / BLEND); return hi > lo ? [1, hi] : [-1, lo]; }, S = Array.from({ length: n }, (_, i) => side(i));
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const [a, u] = S[i], [b, v] = S[j]; d.data[(j * n + i) * 4 + 3] = Math.round(255 * (u * (1 - v) * off(a, 0) + (1 - u) * v * off(0, b) + u * v * off(a, b))); }
  m.putImageData(d, 0, 0); paintGround(o, n, H, { ...p, village: !own });
  o.globalCompositeOperation = "destination-in"; o.drawImage(mask, 0, 0); ctx.globalCompositeOperation = "destination-out"; ctx.drawImage(mask, 0, 0); ctx.globalCompositeOperation = "lighter"; ctx.drawImage(other, 0, 0); ctx.globalCompositeOperation = "source-over";
}
export const inRing = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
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
