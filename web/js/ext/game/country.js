// Role-play country layer (G4): the low-detail Vietnam between the city scenes, streamed from a PMTiles archive on R2
// (tiles.atlasvn.online; quadtree z5/z7/z9 over the atlas map units, see web/data/game/country.json) and turned into
// render-ready typed arrays: a heightfield mesh per tile, instanced points for trees and houses, polylines.
// Format and how to draw it: docs/DATA_CONTRACTS.md "Role-play country layer". No three.js here; nothing runs until called.
//
//   import * as country from "./country.js";
//   const man = await country.loadManifest();
//   const { tiles } = await country.around(mapX, mapY, origin);        // origin = {x, y} map units (the scene's map)
//   for (const t of tiles) { t.mesh.positions; t.mesh.colors; t.mesh.indices; t.trees; t.houses; t.lines; t.points }
//   const xyz = await country.drapePath(leg.path, { mode: leg.mode, origin });  // a travel leg on the terrain
import { refetch } from "../../app/refetch.js";
import { openArchive, gunzip, sliced } from "../h3/pmtiles.js";
import { segDist } from "../../core/space.js";
import { wander, woodEdge } from "./woodedge.js";
import { bankAt, shoreAt } from "./shore.js";
import { raise, reader } from "./filled.js";
import { free, reflectance } from "../../core/util.js";

export const M_PER_UNIT = 200; // metres per atlas map unit (world.json km_per_unit 0.2)
const WORLD = 16384, LEVELS = [5, 7, 9], MAX_TILES = 96;
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;
let env = null; // {fetch, base, search, host, load?}: tests pass their own with configure()
let man = null, arc = null, arcUrl = null;
const cache = new Map(); // "z/x/y" → Promise<tile | null>, least recently used first

const E = () => env || { fetch: (...a) => refetch(...a), base: document.baseURI, search: location.search, host: location.hostname };
const url = (p) => new URL(p, E().base).href;
export const side = (z) => WORLD / 2 ** z;

/** Tests (or a non-browser host) set fetch/base/search/host, or `load(z, x, y) → ArrayBuffer (gzip) | null`. */
export function configure(o) { env = o; man = null; arc = null; arcUrl = null; rides = null; filled = listed(); cache.clear(); nLines.clear(); raws.clear(); }

/** → Promise<web/data/game/country.json> (cached; a failure is not). */
export function loadManifest() {
  man ??= E().fetch(url("data/game/country.json")).then((r) => {
    if (!r.ok) throw new Error(`data/game/country.json: HTTP ${r.status}`);
    return r.json();
  }).then((m) => {
    if (!m?.archive || !Array.isArray(m.classes)) throw new Error("data/game/country.json: bad format");
    return m;
  }).catch((e) => { man = null; throw e; });
  return man;
}

/** R2 in production; the local copy (web/dev/country, gitignored) on localhost; ?country_tiles=r2|dev forces one. */
export function archiveUrl(m, a = m.archive) {
  const q = new URLSearchParams(E().search || "").get("country_tiles");
  return q === "r2" || (!LOCAL.test(E().host || "") && q !== "dev") ? a.url : url(a.dev_url);
}

const rangeOf = (u) => async (offset, length) => {
  const r = await E().fetch(u, { headers: { Range: `bytes=${offset}-${offset + length - 1}` }, cache: "no-store" });
  if (r.status !== 206) { r.body?.cancel?.(); throw new Error(`range request: HTTP ${r.status}`); } // never the whole archive
  return r.arrayBuffer();
};

const raws = new Map(); // "z/x/y" → Promise<its bytes as they came>, a few MB: a tile is asked for as itself and as its neighbours' neighbour
function rawTile(z, x, y) {
  const key = `${z}/${x}/${y}`, had = raws.get(key);
  if (had) { raws.delete(key); raws.set(key, had); return had; }
  const p = readTile(z, x, y);
  p.catch(() => raws.delete(key)); raws.set(key, p);
  while (raws.size > MAX_TILES) raws.delete(raws.keys().next().value);
  return p;
}
async function readTile(z, x, y) {
  if (E().load) return E().load(z, x, y);
  const m = await loadManifest();
  const u = archiveUrl(m);
  if (!arc || arcUrl !== u) {
    arcUrl = u;
    arc = openArchive(rangeOf(u));
    arc.header().catch(() => { arc = null; }); // offline: try again next time
  }
  return arc.tile(z, x, y);
}

/** One tile's bytes (decompressed) → {z, x, y, G, side, h (Int16Array dm, (G+1)², rows from the top), cls
 * (Uint8Array G², land-use ids), lines [{kind, attr, flags, xy (Uint16Array)}], houses {x, y, size, angle}, meta}. */
export function decodeTile(buf) {
  const v = new DataView(buf);
  if (v.getUint32(0, true) !== 0x01544356) throw new Error("not a VCT tile"); // "VCT\x01"
  const z = v.getUint8(4), G = v.getUint8(5), x = v.getUint32(8, true), y = v.getUint32(12, true);
  const nl = v.getUint32(16, true), np = v.getUint32(20, true), nh = v.getUint32(24, true), nj = v.getUint32(28, true);
  let p = 32;
  const take = (T, n) => { const a = new T(buf.slice(p, p + n * T.BYTES_PER_ELEMENT)); p += n * T.BYTES_PER_ELEMENT; return a; };
  const h = take(Int16Array, (G + 1) ** 2), cls = take(Uint8Array, G * G);
  const kind = take(Uint8Array, nl), attr = take(Uint8Array, nl), flags = take(Uint8Array, nl), end = take(Uint32Array, nl);
  const xy = take(Uint16Array, 2 * np);
  const houses = { x: take(Uint16Array, nh), y: take(Uint16Array, nh), size: take(Uint8Array, nh), angle: take(Uint8Array, nh) };
  if (p + nj > buf.byteLength) throw new Error("truncated tile");
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, p, nj)));
  const lines = [];
  for (let i = 0, s = 0; i < nl; s = end[i++]) lines.push({ kind: kind[i], attr: attr[i], flags: flags[i], xy: xy.subarray(2 * s, 2 * end[i]) });
  if (z === 9) dryShore(cls, G);
  noBed(h, cls, G);
  return { z, x, y, G, side: side(z), h, cls, lines, houses, meta };
}
/** The sea's surface is level at 0 m: the file has its bed there (-915 m by Trường Sa, -10 m by Quy Nhơn), and ground, swimmer and boat went down to it. In place: no corner of a cell of sea lies under 0.
 *  ponytail: a corner on the tile's edge by this tile's cells alone; the skirt covers the step to a neighbour of land under 0. */
export function noBed(h, cls, G) {
  const P = G + 1;
  for (let k = 0; k < G * G; k++) if (cls[k] === 0) { const q = Math.floor(k / G) * P + (k % G); for (const c of [q, q + 1, q + P, q + P + 1]) if (h[c] < 0) h[c] = 0; }
}
const PUDDLE = 6;
/** Up to PUDDLE cells of "water" between the sea and the land are the beach (the land cover saw wet sand, the coastline has them on land; houses stand there): each takes the class of most land cells round it, in place. More of them are a
 *  river's mouth or a lagoon and stay. ponytail: by the tile's own cells; a puddle over its edge is judged by its part here. */
export function dryShore(cls, G) {
  const seen = new Uint8Array(G * G), round = (k, f) => { const i = k % G, j = (k - i) / G; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if ((a || b) && i + a >= 0 && j + b >= 0 && i + a < G && j + b < G) f(k + b * G + a); };
  for (let s = 0; s < G * G; s++) if (cls[s] === 1 && !seen[s]) {
    const L = [s]; let sea = false; seen[s] = 1; for (let q = 0; q < L.length; q++) round(L[q], (k) => { if (cls[k] === 0) sea = true; else if (cls[k] === 1 && !seen[k]) { seen[k] = 1; L.push(k); } });
    if (!sea || L.length > PUDDLE) continue;
    const to = L.map((k) => { const n = new Uint8Array(256); let best = 0; round(k, (o) => { if (cls[o] > 1 && ++n[cls[o]] > n[best]) best = cls[o]; }); return best; });
    L.forEach((k, q) => { cls[k] = to[q] || 13; });
  }
}

/** A missing tile cut from its parent's grid (no lines, houses or points): abroad or at sea, far from Vietnam. */
export function childOf(parent, z, x, y) {
  const f = 2 ** (z - parent.z), G = parent.G / f;
  if (!Number.isInteger(G) || G < 1) return null;
  const i0 = (x - parent.x * f) * G, j0 = (y - parent.y * f) * G, P = parent.G + 1;
  const h = new Int16Array((G + 1) ** 2), cls = new Uint8Array(G * G);
  for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) h[j * (G + 1) + i] = parent.h[(j0 + j) * P + i0 + i];
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) cls[j * G + i] = parent.cls[(j0 + j) * parent.G + i0 + i];
  const none = new Uint16Array(0);
  return { z, x, y, G, side: side(z), h, cls, lines: [], houses: { x: none, y: none, size: new Uint8Array(0), angle: new Uint8Array(0) },
    meta: { points: [], virtual: true } };
}

const listed = () => reader(async () => { if (E().load) return { tiles: {} }; const r = await E().fetch(url("data/game/filled.json")); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
let filled = listed(); // (filled.js: the land filled in since the heights were measured)
/** → Promise<tile | null>: the archive's tile, else one cut from the nearest ancestor, else null (open sea: water at 0 m). */
export function getTile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (cache.has(key)) { const p = cache.get(key); cache.delete(key); cache.set(key, p); return p; }
  const p = (async () => {
    const land = z === 9 ? filled() : null, g = await rawTile(z, x, y); // (here and below what a square needs is asked for at once: without a graphics chip every wait in a row costs a whole picture, some seconds)
    if (g) { const raw = await gunzip(g), t = decodeTile(raw); free(raw); if (land) raise(t, await land); if (t.houses.x.length) { const h = t.houses; t.houses = clearHouses(t, ...(await Promise.all([rideWays(), neighbourLines(t)]))); if (t.houses !== h) free(h.x, h.y, h.size, h.angle); } return t; }
    if (z <= LEVELS[0]) return null;
    const up = await getTile(z - 2, x >> 2, y >> 2);
    return up && childOf(up, z, x, y);
  })();
  p.catch(() => cache.delete(key)); // offline now: ask again next time
  cache.set(key, p);
  while (cache.size > MAX_TILES) cache.delete(cache.keys().next().value);
  return p;
}

/** The land classes (100 m cells) of the square of `span` map units from (x, y), without the tiles' houses → Uint8Array by rows; 0 sea, 255 not known (no answer). */
export async function classesIn(x, y, span, coast = null, bank = null) { // (coast, bank: arrays that take the coastlines and the lakes' and rivers' banks of the tiles read, in cells from (x, y))
  const s9 = side(9), n = span * 2, out = new Uint8Array(n * n).fill(255);
  const all = [];
  for (let ty = Math.floor(y / s9); ty * s9 < y + span; ty++) for (let tx = Math.floor(x / s9); tx * s9 < x + span; tx++) all.push(rawTile(9, tx, ty).then(async (g) => [tx, ty, g ? await gunzip(g) : null, g ? null : await getTile(9, tx, ty)]).catch(() => null));
  for (const one of await Promise.all(all)) {
    if (!one) continue;
    const [tx, ty, raw, cut] = one; let cls, lines; try { ({ cls, lines } = (raw ? decodeTile(raw) : cut) || {}); } catch { continue; } // (no tile here nor above it: open sea)
    const G = s9 * 2, q = cls ? Math.sqrt(cls.length) / G : 1 /* (a tile cut from its parent has cells of 400 m) */, u = (tx * s9 - x) * 2, v = (ty * s9 - y) * 2;
    if (coast && lines) for (const l of lines) if (l.kind === 5 || (bank && l.kind === 6)) (l.kind === 5 ? coast : bank).push(Array.from(l.xy, (c, i) => (c / 65535) * G + (i % 2 ? v : u)));
    for (let j = Math.max(0, -v); j < G && v + j < n; j++) for (let i = Math.max(0, -u); i < G && u + i < n; i++) out[(v + j) * n + u + i] = cls ? cls[Math.floor(j * q) * G * q + Math.floor(i * q)] : 0;
  }
  return out;
}

// real3: the finer heights near the player (Copernicus GLO-30 at a 25 m grid, game_country.py fine; country.json
// "fine": its own archive, only over the 1° cells it was built for). stream.js asks for them on the z9 tiles nearest
// the player; everything that reads a tile's heights (tileHeight, countrylife.heightIn, the mesh) then reads them.
let fineArc = null, fineUrl = null;
const fineCache = new Map(); // "x/y" → Promise<{F, h} | null>
/** z9 tile x, y's GLO-30 heights → Promise<{F (grid cells a side), h (Int16Array dm, (F+1)², rows from the top)} |
 *  null> (none built there, or no "fine" in the manifest). */
export function fineHeights(x, y) {
  const key = `${x}/${y}`;
  if (fineCache.has(key)) return fineCache.get(key);
  const p = (async () => {
    let g;
    if (E().loadFine) g = await E().loadFine(x, y);
    else {
      const m = await loadManifest();
      if (!m.fine) return null;
      const u = archiveUrl(m, m.fine);
      if (!fineArc || fineUrl !== u) { fineUrl = u; fineArc = openArchive(sliced(u, u === m.fine.url && m.fine.slice, (from, o, n) => rangeOf(from)(o, n))); fineArc.header().catch(() => { fineArc = null; }); } // (offline: as arc; it kept the failure, and every hill of the session stayed coarse)
      g = await fineArc.tile(9, x, y);
    }
    if (!g) return null;
    const raw = await gunzip(g), v = new DataView(raw);
    if (v.getUint32(0, true) !== 0x01464356) throw new Error("not a VCF tile"); // "VCF\x01"
    const F = v.getUint16(6, true), P = F + 1, h = new Int16Array(raw.slice(16, 16 + 2 * P * P));
    free(raw);
    for (let j = 0; j < P; j++) for (let i = 1; i < P; i++) h[j * P + i] += h[j * P + i - 1]; // (each row's differences; 16-bit wrap as written)
    return { F, h };
  })();
  p.catch(() => fineCache.delete(key));
  fineCache.set(key, p);
  while (fineCache.size > 16) fineCache.delete(fineCache.keys().next().value);
  return p;
}
/** Tile t with finer heights (fineHeights' {F, h}) as {...t, F, hf}: F grid cells a side, taken down to `cells` (a
 *  power-of-two step), blended to t's own heights over its outer `edge` m (the neighbour tiles keep theirs: no seam),
 *  or t's own drawn finer (no f.h: a shore's), and t's where both are at or below sea level (GLO-30 is 0 over the sea, t carries the sea floor) and on a lake t has level: the finer heights are older than many a dam.
 *  On filled land (t.up, filled.js) t's own where it is the higher: there GLO-30 has the sea. Pure. */
export function withFine(t, f, cells = f.F, edge = 200) {
  const k = f.F / cells, F = cells, P = F + 1, Pf = f.F + 1, hf = new Int16Array(P * P), G = t.G, own = t.raw || t.h /* (from before shore.js settle: it lifts the land round a lake, and no shore cell was level any more) */, Pc = G + 1, ce = (edge * F) / (t.side * M_PER_UNIT);
  const n = F / G, lake = new Uint8Array(P * P), least = new Int16Array(P * P).fill(-32768), at = (j, i) => (j * P + i) * n; if (f.h && t.cls && n >= 1) {
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) if (t.cls[j * G + i] === 1 && isLevel(t, i, j)) for (let v = 0; v <= n; v++) lake.fill(1, at(j, i) + v * P, at(j, i) + v * P + n + 1);
    // (and its shore's cells of water go no deeper: the finer heights have the valley from before the dam there, and the lake went 33 m down at its edge)
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) if (t.cls[j * G + i] === 1 && !isLevel(t, i, j)) { const L = Math.max(...[[j, i], [j, i + 1], [j + 1, i], [j + 1, i + 1]].map(([b, a]) => (lake[at(b, a)] ? own[b * Pc + a] : -32768))); if (L > -32768) for (let v = 0; v <= n; v++) for (let u = 0; u <= n; u++) { const q = at(j, i) + v * P + u; least[q] = Math.max(least[q], L); } }
  }
  for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) {
    const fx = (i * G) / F, fy = (j * G) / F, i0 = Math.min(G - 1, Math.floor(fx)), j0 = Math.min(G - 1, Math.floor(fy)), u = fx - i0, w = fy - j0;
    const c = own[j0 * Pc + i0] * (1 - u) * (1 - w) + own[j0 * Pc + i0 + 1] * u * (1 - w) + own[(j0 + 1) * Pc + i0] * (1 - u) * w + own[(j0 + 1) * Pc + i0 + 1] * u * w;
    const v = f.h ? Math.max(f.h[j * k * Pf + i * k], Math.min(c, least[j * P + i])) : c, e = Math.min(1, Math.min(i, j, F - i, F - j) / ce), s = e * e * (3 - 2 * e);
    const q = t.up && (t.up[j0 * Pc + i0] || t.up[j0 * Pc + i0 + 1] || t.up[(j0 + 1) * Pc + i0] || t.up[(j0 + 1) * Pc + i0 + 1]);
    hf[j * P + i] = (v <= (q ? c : 0) && (q || c <= 0)) || lake[j * P + i] ? c : c + (v - c) * s;
  }
  return { ...t, F, hf };
}
/** Is the tile's cell i, j as level as a lake? */
const isLevel = (t, i, j) => { const h = t.raw || t.h, P = t.G + 1, a = j * P + i, z = h[a]; return z === h[a + 1] && z === h[a + P] && z === h[a + P + 1]; };
/** The country's own heights (m) round a scene square, x, y scene metres, out to `reach` m past its half → Promise<(x, y) → m | null>.
 *  The scene's ground goes on by them past its edge (world.js): it went on level, and the hills began in one step, 165 m at Cao Bang. */
export async function rimHeights(toMap, half, reach = 700) {
  const s = side(9), r = half + reach, at = new Map(), keys = new Set();
  for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) keys.add(toMap((i * r) / 4, (j * r) / 4).map((v) => Math.floor(v / s)).join("/"));
  await Promise.all([...keys].map(async (k) => { const [x, y] = k.split("/").map(Number), t = await getTile(9, x, y), f = t && await fineHeights(x, y).catch(() => null); if (t) at.set(k, f ? withFine(t, f) : t); }));
  return (x, y) => { const [mx, my] = toMap(x, y), t = at.get(`${Math.floor(mx / s)}/${Math.floor(my / s)}`); return t ? tileHeight(t, mx, my) : null; };
}
/** The land classes in a scene square, by scene metres → Promise<(x, y) → class>. */
export async function landRound(toMap, half) {
  const at = [-half, half].flatMap((x) => [-half, half].map((y) => toMap(x, y))), lo = [0, 1].map((k) => Math.floor(Math.min(...at.map((p) => p[k])))), n = Math.ceil(Math.max(...[0, 1].map((k) => Math.max(...at.map((p) => p[k])) - lo[k]))), c = await classesIn(...lo, n);
  return (x, y) => { const [mx, my] = toMap(x, y); return c[Math.floor((my - lo[1]) * 2) * n * 2 + Math.floor((mx - lo[0]) * 2)]; };
}
/** A tile's drawn height grid: [heights (dm), cells a side] (the finer one when stream.js gave it one). */
export const hgrid = (t) => (t.hf ? [t.hf, t.F] : [t.h, t.G]);
/** Tile t's classes at its drawn grid's cells (each class cell split k × k when finer heights are in). */
/** The land classes on the drawn grid (hgrid): the 100 m cells', and where the fine heights are in, no water up a hillside (dm). */
export function vertexCls(t) {
  const [, F] = hgrid(t), G = t.G, at = (i, j) => { const n = G + 4; return t.round?.length === n * n ? t.round[(j + 2) * n + i + 2] : t.cls[Math.max(0, Math.min(G - 1, j)) * G + Math.max(0, Math.min(G - 1, i))]; };
  if (F === G) return t.cls;
  if (t.vc) return t.vc;
  const out = new Uint8Array(F * F), n = F / G, R = 2, low = new Map();
  // a 100 m cell of water often takes in the foot of a hill: there it is water only within DRY of its own level (the lowest of
  // the water cells round it), above it stands the hill's foot, in shrubs
  const DRY = 25, wet = (c) => c === 1 || c === 9, around = (a, b, f) => { for (let q = -R; q <= R; q++) for (let p = -R; p <= R; p++) if (a + p >= 0 && b + q >= 0 && a + p < G && b + q < G ) f(a + p, b + q); };
  const level = (a, b) => { const k = b * G + a; if (!low.has(k)) { let m = Infinity; around(a, b, (p, q) => { if (wet(t.cls[q * G + p])) for (let y = q * n; y <= (q + 1) * n; y++) for (let x = p * n; x <= (p + 1) * n; x++) m = Math.min(m, t.hf[y * (F + 1) + x]); }); low.set(k, m); } return low.get(k); };
  for (let j = 0; j < F; j++) for (let i = 0; i < F; i++) {
    const a = Math.floor(i / n), b = Math.floor(j / n); let c = t.cls[b * G + a];
    if (wet(c) && !(isLevel(t, a, b) && t.hf[j * (F + 1) + i] === (t.raw || t.h)[b * (G + 1) + a]) /* (a lake: beside a deeper water its middle was wood) */ && Math.max(t.hf[j * (F + 1) + i], t.hf[(j + 1) * (F + 1) + i + 1]) > level(a, b) + DRY) c = 5;
    else { const [e, f] = wander((t.x + (i + 0.5) / F) * 6400, (t.y + (j + 0.5) / F) * 6400); c = woodEdge(c, at(Math.floor((i + 0.5) / n + e / 100), Math.floor((j + 0.5) / n + f / 100))); } // (the ground bends with its wood)
    const m = t.bank && c && c !== 9 ? bankAt(t.bank, (i + 0.5) / F, (j + 0.5) / F) : null; if (m < 0) c = 1; // (a lake by its own line; null < 0 is false)
    if ((c === 0 && t.shore && shoreAt(t.shore, (i + 0.5) / F, (j + 0.5) / F).d > 4) || (c === 1 && m > 0)) { let best = 9; for (let q = -R; q <= R; q++) for (let p = -R; p <= R; p++) { const o = at(a + p, b + q), m = p * p + q * q; if (o > 1 && o < 16 && o !== 14 && m < best) { best = m; c = o; } } } // (land by its outline that the cells call sea: what the land beside it bears; an islet off Quảng Ninh was half wood, half bare)
    out[j * F + i] = c;
  }
  return (t.vc = out);
}
/** The same with one more drawn cell on every side, the neighbours' (shore.js load reads them; 255: not known): colours and shares at a tile's edge are the mean of both sides, else every border of two kinds there was a ruled line. → (F + 2)². */
export function roundCls(t) {
  const F = hgrid(t)[1], G = t.G, P = F + 2, v = vertexCls(t), out = new Uint8Array(P * P).fill(255), n = G + 4, r = t.round?.length === n * n ? t.round : null, k = F / G;
  for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) {
    if (i && j && i <= F && j <= F) out[j * P + i] = v[(j - 1) * F + i - 1];
    else if (r) { const a = Math.floor((i - 1) / k), b = Math.floor((j - 1) / k), c = r[(b + 2) * n + a + 2]; if (k === 1) out[j * P + i] = c; else { const [e, f] = wander((t.x + (i - 0.5) / F) * 6400, (t.y + (j - 0.5) / F) * 6400), q = (v) => Math.max(-2, Math.min(G + 1, Math.floor(v))); out[j * P + i] = woodEdge(c, r[(q((j - 0.5) / k + f / 100) + 2) * n + q((i - 0.5) / k + e / 100) + 2]); } }
  }
  return out;
}

/** The drawn road / rail lines of the z9 neighbours a house of tile t could reach (a house near an edge stands by a
 *  road of the next tile: the archive cuts lines at tile edges): [{dx, dy (tiles), lines}]. Only the sides with a house
 *  within REACH of the edge; read from the archive (a small cache of their lines only, never their houses' neighbours). */
const REACH = 40, nLines = new Map();
async function neighbourLines(t) {
  const h = t.houses, q = (t.side / 65535) * M_PER_UNIT, S = 65535 * q, bit = (i, j) => 1 << ((i + 1) * 3 + j + 1);
  let near = 0; // (the sides and corners with a house within reach: one bit each)
  for (let k = 0; k < h.x.length; k++) {
    const x = h.x[k] * q, y = h.y[k] * q, i = x < REACH ? -1 : x > S - REACH ? 1 : 0, j = y < REACH ? -1 : y > S - REACH ? 1 : 0;
    if (i) near |= bit(i, 0); if (j) near |= bit(0, j); if (i && j) near |= bit(i, j);
  }
  const out = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    if (!(near & bit(dx, dy))) continue;
    const key = `${t.x + dx}/${t.y + dy}`;
    if (!nLines.has(key)) { // (kept: only its road / rail segments within reach of one of its edges, one line each)
      const p = ((REACH + 10) / S) * 65535;
      nLines.set(key, rawTile(9, t.x + dx, t.y + dy).then(async (g) => { if (!g) return []; const raw = await gunzip(g), e = edgeLines(raw, p); free(raw); return e; }).catch(() => { nLines.delete(key); return []; }));
      while (nLines.size > MAX_TILES * 2) nLines.delete(nLines.keys().next().value);
    }
    out.push(nLines.get(key).then((lines) => ({ dx, dy, lines })));
  }
  return Promise.all(out);
}

/** The drawn road / rail segments (no tunnels) of an encoded tile (decodeTile's layout) reaching within p tile units of
 *  its border, one line each, read in place: a neighbour's heights, classes, houses and points are never decoded. */
export function edgeLines(buf, p) {
  const U = 65535;
  const v = new DataView(buf);
  if (v.getUint32(0, true) !== 0x01544356) throw new Error("not a VCT tile");
  const G = v.getUint8(5), nl = v.getUint32(16, true);
  const K = 32 + 2 * (G + 1) ** 2 + G * G, A = K + nl, F = A + nl, E = F + nl, XY = E + 4 * nl, out = [];
  for (let i = 0, s = 0; i < nl; s = v.getUint32(E + 4 * i++, true)) {
    const kind = v.getUint8(K + i), flags = v.getUint8(F + i), e = v.getUint32(E + 4 * i, true);
    if ((kind !== 1 && kind !== 2) || flags & 2) continue;
    for (let k = s; k + 1 < e; k++) {
      const o = XY + 4 * k, ax = v.getUint16(o, true), ay = v.getUint16(o + 2, true), bx = v.getUint16(o + 4, true), by = v.getUint16(o + 6, true);
      if (Math.min(ax, bx) < p || Math.max(ax, bx) > U - p || Math.min(ay, by) < p || Math.max(ay, by) > U - p) out.push({ kind, attr: v.getUint8(A + i), flags, xy: [ax, ay, bx, by] });
    }
  }
  return out;
}

/** The road and rail travel legs (travel.json; not the direct train legs, which repeat track legs) as ways [half-width m, path (map units)…]: a cruise road strip 9 m,
 *  a rail bed 5 m (stream.roadMesh, ride.js). Cached; none when travel.json cannot be read. */
let rides = null;
export function rideWays() {
  rides ??= E().fetch(url("data/game/travel.json")).then((r) => (r.ok ? r.json() : { legs: [] }))
    .then((j) => (j.legs || []).filter((l) => (l.mode === "rail" || l.mode === "road") && l.basis !== "dsvn_timetable").map((l) => [l.mode === "rail" ? 2.5 : 4.5, ...l.path]))
    .catch(() => { rides = null; return []; });
  return rides;
}

/** m above the sea: the floor of the houses that stand on it (rafts and stilt houses, systems/tile-houses.js puts a plain deck under each). */
export const DECK = 0.5;
const inSea = (t, x, y) => t.cls?.[Math.min(t.G - 1, Math.floor((y * t.G) / 65535)) * t.G + Math.min(t.G - 1, Math.floor((x * t.G) / 65535))] === 0;
/** Houses in the sea by the coastline: those of a group of four or more, 200 m from one to the next, are a floating or stilt village; the
 *  others are not drawn (every one is on the list data/sea_houses.json). ks: their numbers, X, Y: m → the numbers left out. */
function strays(ks, X, Y) {
  const left = new Set(ks), out = [];
  for (const a of ks) if (left.delete(a)) {
    const g = [a];
    for (const i of g) for (const j of left) if (Math.hypot(X[i] - X[j], Y[i] - Y[j]) < 200) { left.delete(j); g.push(j); }
    if (g.length < 4) out.push(...g);
  }
  return out;
}

/** A z9 tile's houses less those whose footprint (a circle of size·√½ m) touches a drawn way: the tile's roads
 *  ([14, 10, 8] m by attr, systems/tile-lines.js LINE) and rails (4.5 m), tunnels excepted, and the ride ways `ways`
 *  ([half-width m, path map units…]). Houses are one OSM / Microsoft building per 25 m square; the drawn ways are wider
 *  than the mapped roads, so a roadside house would stand on the strip. nbrs: the neighbour tiles' lines [{dx, dy, lines}]
 *  (neighbourLines). → houses {x, y, size, angle} (a filtered copy). */
export function clearHouses(t, ways = [], nbrs = []) {
  const q = (t.side / 65535) * M_PER_UNIT, s = t.side, x0 = t.x * s, y0 = t.y * s, pad = 40 / M_PER_UNIT, S = 65535 * q;
  const h = t.houses, n = h.x.length;
  if (!n) return h;
  // the houses in a grid of CELL m (typed arrays, counting sort); each drawn segment then visits the houses near it
  // (no array per segment: a tile has tens of thousands of them)
  const CELL = 256, G = Math.ceil(S / CELL) + 1, cell = (v) => Math.max(0, Math.min(G - 1, Math.floor(v / CELL)));
  const X = new Float64Array(n), Y = new Float64Array(n), R = new Float64Array(n), at = new Int32Array(G * G + 1), order = new Int32Array(n), drop = new Uint8Array(n);
  let maxR = 0;
  for (let k = 0; k < n; k++) { X[k] = h.x[k] * q; Y[k] = h.y[k] * q; R[k] = h.size[k] * Math.SQRT1_2; maxR = Math.max(maxR, R[k]); at[cell(Y[k]) * G + cell(X[k]) + 1]++; }
  for (let c = 0; c < G * G; c++) at[c + 1] += at[c];
  { const fill = at.slice(0, G * G); for (let k = 0; k < n; k++) order[fill[cell(Y[k]) * G + cell(X[k])]++] = k; free(fill); }
  let dropped = 0;
  if (t.cls) { const wet = []; for (let k = 0; k < n; k++) if (inSea(t, h.x[k], h.y[k])) wet.push(k); for (const k of strays(wet, X, Y)) { drop[k] = 1; dropped++; } } // (a cell with a house on its dry part is land, game_country.py shore_cells)
  const seg = (hw, ax, ay, bx, by) => { // a house goes when its circle reaches into the buffered segment
    const e = hw + maxR, i0 = cell(Math.min(ax, bx) - e), i1 = cell(Math.max(ax, bx) + e), j0 = cell(Math.min(ay, by) - e), j1 = cell(Math.max(ay, by) + e);
    if (Math.max(ax, bx) + e < 0 || Math.min(ax, bx) - e > S || Math.max(ay, by) + e < 0 || Math.min(ay, by) - e > S) return;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (let m = at[j * G + i], end = at[j * G + i + 1]; m < end; m++) {
      const k = order[m];
      if (!drop[k] && segDist(X[k], Y[k], ax, ay, bx, by) - hw < R[k]) { drop[k] = 1; dropped++; }
    }
  };
  for (const { dx = 0, dy = 0, lines } of [{ lines: t.lines }, ...nbrs]) for (const l of lines) {
    if ((l.kind !== 1 && l.kind !== 2) || l.flags & 2) continue;
    const hw = l.kind === 1 ? ([14, 10, 8][l.attr] || 8) / 2 : 2.25, ox = dx * S, oy = dy * S, a = l.xy;
    for (let i = 0; i + 3 < a.length; i += 2) seg(hw, a[i] * q + ox, a[i + 1] * q + oy, a[i + 2] * q + ox, a[i + 3] * q + oy);
  }
  for (const w of ways) for (let i = 1; i + 3 < w.length; i += 2) { // (only the segments near this tile)
    const ax = w[i], ay = w[i + 1], bx = w[i + 2], by = w[i + 3];
    if (Math.max(ax, bx) < x0 - pad || Math.min(ax, bx) > x0 + s + pad || Math.max(ay, by) < y0 - pad || Math.min(ay, by) > y0 + s + pad) continue;
    seg(w[0], (ax - x0) * M_PER_UNIT, (ay - y0) * M_PER_UNIT, (bx - x0) * M_PER_UNIT, (by - y0) * M_PER_UNIT);
  }
  free(X, Y, R, at, order);
  if (!dropped) { free(drop); return h; }
  const pick = (a) => { const o = new a.constructor(n - dropped); for (let k = 0, i = 0; k < n; k++) if (!drop[k]) o[i++] = a[k]; return o; };
  const out = { x: pick(h.x), y: pick(h.y), size: pick(h.size), angle: pick(h.angle) };
  free(drop);
  return out;
}

const dist = (px, py, z, x, y) => {
  const s = side(z), dx = Math.max(x * s - px, 0, px - (x + 1) * s), dy = Math.max(y * s - py, 0, py - (y + 1) * s);
  return Math.hypot(dx, dy);
};

/**
 * Tiles to draw around a point (map units): a quadtree cover without overlaps. z5 tiles within `far`; a tile closer
 * than its level's split distance is replaced by its 16 children (z5 → z7 within split5, z7 → z9 within split7).
 * Defaults: 600 / 200 / 20 map units = 120 / 40 / 4 km. → [{z, x, y, d (map units to the tile)}], nearest first.
 */
export function select(px, py, { far = 600, split5 = 200, split7 = 20 } = {}) {
  const out = [], split = { 5: split5, 7: split7 };
  const visit = (z, x, y) => {
    const d = dist(px, py, z, x, y);
    if (z < 9 && d < split[z]) { for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) visit(z + 2, x * 4 + i, y * 4 + j); }
    else out.push({ z, x, y, d });
  };
  const s = side(5), n = 2 ** 5;
  for (let y = Math.max(0, Math.floor((py - far) / s)); y <= Math.min(n - 1, Math.floor((py + far) / s)); y++) {
    for (let x = Math.max(0, Math.floor((px - far) / s)); x <= Math.min(n - 1, Math.floor((px + far) / s)); x++) {
      if (dist(px, py, 5, x, y) <= far) visit(5, x, y);
    }
  }
  return out.sort((a, b) => a.d - b.d);
}

/** Height (m) of a tile at map point (px, py), bilinear in its grid. */
export function tileHeight(t, px, py) {
  const h = t.hf || t.h, G = t.hf ? t.F : t.G, c = G / t.side; // (hgrid inlined: no array per call, the hot loops' callee)
  const fx = Math.min(Math.max((px - t.x * t.side) * c, 0), G - 1e-6), fy = Math.min(Math.max((py - t.y * t.side) * c, 0), G - 1e-6);
  const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, k = j * (G + 1) + i, b = h[k + 1], a = h[k + G + 1];
  return (u + v <= 1 ? h[k] + u * (b - h[k]) + v * (a - h[k]) : h[k + G + 2] + (1 - u) * (a - h[k + G + 2]) + (1 - v) * (b - h[k + G + 2])) / 10; // (on the mesh's own two triangles a cell, buildTile: a surface bent across the cell lay up to 1.8 m off what is drawn)
}

// trees per 100 m cell by class (procedural decoration from the land use, not data): see DATA_CONTRACTS
export const TREES_PER_CELL = { 2: 0.15, 3: 0.5, 4: 3, 5: 1.5, 6: 0.3, 7: 0.6, 8: 0.2, 11: 0.4, 12: 3, 15: 0.2 };
export const TREE = { broadleaf: 0, pine: 1, mangrove: 2, bush: 3 };
const hash = (a, b, c, d) => { // 32-bit integer hash → [0, 1)
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(c + 0x165667b1, 0x27d4eb2f) ^ d;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
};

/** A tile's (P × P) values, n a vertex, told four times over, of(q) for what holds at its corner q (NW, NE, SW, SE): from one to the other little by little → of(0)'s array, mixed in place. Neighbours share their corners:
 *  a region's colours changed on the straight edge of a tile. */
export function cornered(of, P, n) {
  const [A, B, C, D] = [0, 1, 2, 3].map(of);
  for (let j = 0, o = 0; j < P; j++) for (let i = 0; i < P; i++) { const u = i / (P - 1), v = j / (P - 1); for (let k = 0; k < n; k++, o++) A[o] = (A[o] * (1 - u) + B[o] * u) * (1 - v) + (C[o] * (1 - u) + D[o] * u) * v; }
  return A;
}

// The hot loops of buildTile, apart: plain numbers and typed arrays only, so they stay optimized whatever the rest of
// buildTile does (an unoptimized loop boxes every number it computes: a megabyte of garbage a tile).
function terrain(h, cls, pal, G, x0, y0, step, ox, oy, positions, normals, colors) { // (G: the height grid's cells a side; cls: one more on every side, roundCls)
  const P = G + 1, M = M_PER_UNIT;
  for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) {
    const k = j * P + i, o = 3 * k;
    positions[o] = ((x0 + i * step) - ox) * M; positions[o + 1] = (oy - (y0 + j * step)) * M; positions[o + 2] = h[k] / 10;
    let r = 0, g = 0, b = 0, n = 0; // vertex colour = mean of the (up to 4) cells touching it (no arrays per vertex: tiles stream while moving)
    for (let cj = j - 1; cj <= j; cj++) for (let ci = i - 1; ci <= i; ci++) {
      const c = 3 * cls[(cj + 1) * (G + 2) + ci + 1]; if (c > 45) continue;
      r += pal[c]; g += pal[c + 1]; b += pal[c + 2]; n++;
    }
    colors[o] = r / n; colors[o + 1] = g / n; colors[o + 2] = b / n;
    const hl = h[j * P + Math.max(i - 1, 0)], hr = h[j * P + Math.min(i + 1, G)];
    const hu = h[Math.max(j - 1, 0) * P + i], hd = h[Math.min(j + 1, G) * P + i];
    const dx = (hr - hl) / 10 / ((Math.min(i + 1, G) - Math.max(i - 1, 0)) * step * M), dy = (hu - hd) / 10 / ((Math.min(j + 1, G) - Math.max(j - 1, 0)) * step * M);
    const L = Math.sqrt(dx * dx + dy * dy + 1); normals[o] = -dx / L; normals[o + 1] = -dy / L; normals[o + 2] = 1 / L;
  }
}
function plant(t, G, x0, y0, step, ox, oy, treeDensity) {
  const M = M_PER_UNIT, D = new Float64Array(256), BROAD = TREE.broadleaf, PINE = TREE.pine, MANG = TREE.mangrove, BUSH = TREE.bush;
  for (let c = 0; c < 256; c++) D[c] = (TREES_PER_CELL[c] || 0) * treeDensity * (step * 5) ** 2; // per 100 m cell (a table: no keyed lookups in the loop)
  let most = 0; // (an upper bound, sized up front: a typed array, never grown in the loop)
  for (let k = 0; k < G * G; k++) most += Math.ceil(D[t.cls[k]]);
  const treesOut = new Float32Array(5 * most);
  let nt = 0;
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const c = t.cls[j * G + i], dens = D[c];
    let n = Math.floor(dens) + (hash(t.x * G + i, t.y * G + j, t.z, 1) < dens % 1 ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const mx = x0 + (i + hash(i, j, k, t.x ^ 2)) * step, my = y0 + (j + hash(i, j, k, t.y ^ 3)) * step, z = tileHeight(t, mx, my);
      const kind = c === 12 ? MANG : c === 5 ? BUSH : c === 4 && z >= 1600 ? PINE : BROAD;
      treesOut[nt++] = ((mx) - ox) * M; treesOut[nt++] = (oy - (my)) * M; treesOut[nt++] = z; treesOut[nt++] = 0.8 + 0.5 * hash(k, i, j, t.z); treesOut[nt++] = kind;
    }
  }
  return treesOut.slice(0, nt);
}
function place(t, hs, x0, y0, q, ox, oy) {
  const M = M_PER_UNIT, nh = hs.x.length, houses = new Float32Array(nh * 5);
  for (let k = 0; k < nh; k++) {
    const mx = x0 + hs.x[k] * q, my = y0 + hs.y[k] * q;
    houses[5 * k] = ((mx) - ox) * M; houses[5 * k + 1] = (oy - (my)) * M; houses[5 * k + 2] = inSea(t, hs.x[k], hs.y[k]) ? DECK : tileHeight(t, mx, my); houses[5 * k + 3] = hs.size[k]; houses[5 * k + 4] = (hs.angle[k] * Math.PI) / 256;
  }
  return houses;
}
/** A line of a tile (0..65535 a side) with a point wherever it crosses an edge of the ground's triangles, G cells a side: a strip on it lies on the ground all along (between two points a hill stood up to 6 m over the road). */
export function creased(xy, G) {
  const o = [xy[0], xy[1]], c = G / 65535;
  for (let i = 2; i + 1 < xy.length; i += 2) { const x = xy[i - 2], y = xy[i - 1], dx = xy[i] - x, dy = xy[i + 1] - y, T = [];
    for (const [a, d] of [[x, dx], [y, dy], [x + y, dx + dy]]) if (d) for (let k = Math.ceil(Math.min(a, a + d) * c), e = Math.max(a, a + d) * c; k <= e; k++) T.push((k / c - a) / d);
    let was = 0; for (const t of T.sort((a, b) => a - b)) if (t > was + 1e-4 && t < 1 - 1e-4) { o.push(x + dx * t, y + dy * t); was = t; } o.push(xy[i], xy[i + 1]); }
  return o;
}
function drape(t, xy, x0, y0, q, ox, oy, lift) {
  const M = M_PER_UNIT, n = xy.length / 2, pts = new Float32Array(3 * n);
  for (let k = 0; k < n; k++) {
    const mx = x0 + xy[2 * k] * q, my = y0 + xy[2 * k + 1] * q;
    pts[3 * k] = ((mx) - ox) * M; pts[3 * k + 1] = (oy - (my)) * M; pts[3 * k + 2] = Math.max(tileHeight(t, mx, my), 0) + lift;
  }
  return pts;
}

/**
 * Render-ready buffers of one tile in local metres around `origin` (map units): X = (x − origin.x) × 200 (east),
 * Y = (origin.y − y) × 200 (north, as logic.toLocal), Z = height (m, up). Options: palette ({class id: "#rrggbb"},
 * default the manifest's), corners (four of them where the regions at the tile's corners differ), skirt (m, default 40: a downward rim hiding cracks between levels), trees (default: z9
 * only), treeDensity (× TREES_PER_CELL), roadLift (m, default 0.6).
 * → {key, z, x, y, cls, mesh: {positions, normals, colors (Float32Array), indices (Uint16Array, Uint32Array past 65,535 vertices)}, trees (Float32Array:
 * X, Y, Z, scale, kind per tree), houses (Float32Array: X, Y, Z, size m, angle rad from north, clockwise), lines
 * [{kind, attr, flags, pts (Float32Array X, Y, Z)}], points [{kind, name, X, Y, Z}]}.
 */
export function buildTile(t, origin, { palette, corners = null, skirt = 40, trees = t.z === 9, houses: withHouses = true, treeDensity = 1, roadLift = 0.6 } = {}) {
  const [hg, G] = hgrid(t), P = G + 1, s = t.side, step = s / G, M = M_PER_UNIT, x0 = t.x * s, y0 = t.y * s; // (G: the drawn grid, t.G the classes')
  const ox = origin.x, oy = origin.y; // (inlined, no closures: a closure made per call deopts the loops on every tile, and unoptimized loops box every number)
  const linear = (p) => { const L = new Float64Array(48); for (let k = 0; k < 16; k++) L.set(reflectance(p?.[k] || "#b0a98f"), 3 * k); return L; }, pal = linear(palette);
  const nv = P * P, ns = 4 * G; // grid + skirt vertices
  const positions = new Float32Array((nv + ns) * 3), normals = new Float32Array((nv + ns) * 3), colors = new Float32Array((nv + ns) * 3);
  const vc = roundCls(t), paint = (p, out) => { terrain(hg, vc, p, G, x0, y0, step, ox, oy, positions, normals, out); return out; };
  if (corners) cornered((q) => paint(linear(corners[q]), q ? new Float32Array(colors.length) : colors), P, 3); else paint(pal, colors);
  const idx = new (nv + ns > 65535 ? Uint32Array : Uint16Array)(6 * G * G + 6 * ns); // (16 bits when they fit: three's setIndex rule)
  let ni = 0;
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const a = j * P + i, b = a + 1, c = a + P, d = c + 1; // Y is north, rows run south: (a, c, b) is counter-clockwise from above
    idx[ni++] = a; idx[ni++] = c; idx[ni++] = b; idx[ni++] = b; idx[ni++] = c; idx[ni++] = d;
  }
  // skirt: the border vertices again, `skirt` m lower, joined to the border
  const ring = [];
  for (let i = 0; i < G; i++) ring.push(i);
  for (let j = 0; j < G; j++) ring.push(j * P + G);
  for (let i = G; i > 0; i--) ring.push(G * P + i);
  for (let j = G; j > 0; j--) ring.push(j * P);
  for (let n = 0; n < ns; n++) {
    const k = ring[n];
    const o = 3 * (nv + n);
    positions[o] = positions[3 * k]; positions[o + 1] = positions[3 * k + 1]; positions[o + 2] = positions[3 * k + 2] - skirt;
    for (let q = 0; q < 3; q++) { colors[o + q] = colors[3 * k + q]; normals[o + q] = normals[3 * k + q]; }
    const k2 = ring[(n + 1) % ns], m1 = nv + n, m2 = nv + (n + 1) % ns;
    idx[ni++] = k; idx[ni++] = m1; idx[ni++] = k2; idx[ni++] = k2; idx[ni++] = m1; idx[ni++] = m2;
  }

  const q = s / 65535;
  const treesOut = trees ? plant(t, t.G, x0, y0, s / t.G, ox, oy, treeDensity) : new Float32Array(0);
  const hs = t.houses, houses = withHouses ? place(t, hs, x0, y0, q, ox, oy) : new Float32Array(0);
  const lines = t.lines.filter((l) => l.kind < 6).map((l) => ({ kind: l.kind, attr: l.attr, flags: l.flags, pts: drape(t, t.z === 9 ? creased(l.xy, G) : l.xy, x0, y0, q, ox, oy, l.kind === 1 || l.kind === 2 ? roadLift : 0) }));
  const points = (t.meta.points || []).map(([kind, name, mx, my]) => ({ kind, name, X: ((mx) - ox) * M, Y: (oy - (my)) * M, Z: tileHeight(t, mx, my) }));
  return { key: `${t.z}/${t.x}/${t.y}`, z: t.z, x: t.x, y: t.y, cls: t.cls, mesh: { positions, normals, colors, indices: idx },
    trees: treesOut, houses, lines, points };
}

/**
 * Stream the cover around (px, py): loads the select() tiles (nearest first, cached) and builds them; trees only on
 * z9 tiles within `treeRange`, houses within `houseRange` (map units; defaults 15 = 3 km and 25 = 5 km).
 * → {tiles: [buildTile results, open-sea tiles left out], keys: [every selected "z/x/y"]}. Pass `have` (a Set of keys
 * already built) to skip rebuilding those: their keys are still listed, so the caller drops only keys not in `keys`.
 * (A tile built without trees/houses and later in range must be rebuilt: leave it out of `have`.)
 */
export async function around(px, py, origin, { have = new Set(), palette, treeRange = 15, houseRange = 25, ...opt } = {}) {
  const m = await loadManifest();
  palette ??= Object.fromEntries(m.classes.map((c) => [c.id, c.color]));
  const sel = select(px, py, opt), tiles = [];
  await Promise.all(sel.map(async ({ z, x, y, d }) => {
    if (have.has(`${z}/${x}/${y}`)) return;
    const t = await getTile(z, x, y);
    if (t) tiles.push(buildTile(t, origin, { palette, trees: z === 9 && d < treeRange, houses: d < houseRange, ...opt }));
  }));
  return { tiles, keys: sel.map(({ z, x, y }) => `${z}/${x}/${y}`) };
}

/** Height (m) at a map point from the finest tile there (loaded on demand, cached); 0 at open sea. */
export async function heightAt(px, py) {
  for (const z of [9, 7, 5]) {
    const s = side(z), t = await getTile(z, Math.floor(px / s), Math.floor(py / s));
    if (t) return tileHeight(t, px, py);
  }
  return 0; // open sea
}

/**
 * A travel leg's path (flat map units, travel.json `path`) on the terrain → Float32Array (X, Y, Z local metres around
 * `origin`, a point every `step` map units). rail/road: z9 heights (z7 where no z9 tile), at least 1 m over water,
 * then grade-limited (rail 2.5 %, road 8 %, other 100 %) by lowering what is too steep (a cutting or a tunnel through
 * a ridge, never above the ground); ferry: 0 m.
 */
export async function drapePath(flat, { mode = "rail", origin = { x: flat[0], y: flat[1] }, step = 0.5 } = {}) {
  const pts = [];
  for (let i = 0; i + 3 < flat.length; i += 2) {
    const [ax, ay, bx, by] = [flat[i], flat[i + 1], flat[i + 2], flat[i + 3]], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = i ? 1 : 0; k <= n; k++) pts.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  if (flat.length === 2) pts.push([flat[0], flat[1]]);
  const z = new Float64Array(pts.length);
  if (mode !== "ferry") {
    for (let k = 0; k < pts.length; k++) z[k] = Math.max(1, await heightAt(pts[k][0], pts[k][1]));
    const g = mode === "rail" ? 0.025 : mode === "road" ? 0.08 : 1;
    for (const dir of [1, -1]) {
      for (let k = dir > 0 ? 1 : pts.length - 2; k >= 0 && k < pts.length; k += dir) {
        const d = Math.hypot(pts[k][0] - pts[k - dir][0], pts[k][1] - pts[k - dir][1]) * M_PER_UNIT;
        z[k] = Math.min(z[k], z[k - dir] + g * d);
      }
    }
  }
  const out = new Float32Array(pts.length * 3);
  pts.forEach(([mx, my], k) => out.set([(mx - origin.x) * M_PER_UNIT, (origin.y - my) * M_PER_UNIT, z[k]], 3 * k));
  return out;
}
