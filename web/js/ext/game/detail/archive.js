// The street tiles' reader (C14, pipeline/build/game_streets.py): web/data/game/streets.json and its PMTiles archive read
// by range, one LRU of tiles. Its own small module so the 2D map (ext/world: the squares' building footprints) and
// tiles.js (the plans, people/life2d.js street things) share one cache and one fetch per tile without the planner.
import { refetch } from "../../../app/refetch.js";
import { openArchive, gunzip, sliced } from "../../h3/pmtiles.js";
import { reader, roundTile } from "../filled.js";

const WORLD = 16384;
export const M_PER_UNIT = 200, TILE_UNITS = WORLD / 2 ** 12; // (z12: 800 m)
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/, MAX_TILES = 40;
let told = null, env = null, man = null, arc = null, arcUrl = null; const sides = new Map(); // (sides: the archives beside the streets')
const cache = new Map(); // "x/y" → Promise<tile json | null>, least recently used first
export const E = () => env || { fetch: (...a) => refetch(...a), base: document.baseURI, search: location.search, host: location.hostname };
export const url = (p) => new URL(p, E().base).href;

/** Tests (or node tools) set {fetch, base, search, host} or {load(x, y) → tile json | null}. */
export function configure(o) { env = o; man = null; arc = null; arcUrl = null; sides.clear(); cache.clear(); kept.clear(); keptN = 0; filled = listed(); }
/** Let the parsed tiles go (A1 opening over the 2.5D atlas: atlas25d/run.js); the next use fetches them again. */
export function forget() { cache.clear(); }

/** → Promise<web/data/game/streets.json> (cached; a failure is not: no street detail, the country layer as before). */
export function loadManifest() {
  man ??= E().fetch(url("data/game/streets.json")).then((r) => {
    if (!r.ok) throw new Error(`data/game/streets.json: HTTP ${r.status}`);
    return r.json();
  }).then((m) => { if (!m?.archive || !m.tiling) throw new Error("data/game/streets.json: bad format"); return m; })
    .catch((e) => { man = null; throw e; });
  return man;
}
/** R2 in production; the local copy (web/dev/streets, gitignored) on localhost; ?country_tiles=r2|dev forces one. */
export function archiveUrl(m, a = m.archive) {
  const q = new URLSearchParams(E().search || "").get("country_tiles");
  return q === "r2" || (!LOCAL.test(E().host || "") && q !== "dev") ? a.url : url(a.dev_url);
}
// cache: "no-store": the browser's HTTP cache takes a lock per URL, so range reads of one archive through it run one
// at a time (a view's ~100 street tiles one after another); every reader of a tile archive by range skips it (the tiles
// are kept in memory here; tests/test_range_nostore.py holds the class)
// The bytes as they came stay, KEEP of them: a view at the flat map's end is 100 tiles, more than are kept parsed, and the map asks each
// again whenever a shore it is cut by comes in (377 reads and 17.7 MB for 5.5 MB over the middle of TP.HCM).
const KEEP = 8e6, kept = new Map(); // "url offset" → ArrayBuffer, least recently used first
let keptN = 0;
async function read(from, offset, length, signal) {
  const key = `${from} ${offset}`, had = kept.get(key);
  if (had?.byteLength === length) { kept.delete(key); kept.set(key, had); return had; }
  const r = await E().fetch(from, { headers: { Range: `bytes=${offset}-${offset + length - 1}` }, cache: "no-store", signal });
  if (r.status !== 206) { r.body?.cancel?.(); throw new Error(`range request: HTTP ${r.status}`); }
  const b = await r.arrayBuffer();
  if (b.byteLength === length && !kept.has(key)) { kept.set(key, b); keptN += length; }
  for (const [k, v] of kept) { if (keptN <= KEEP) break; kept.delete(k); keptN -= v.byteLength; }
  return b;
}

async function open() {
  const m = await loadManifest(), u = archiveUrl(m);
  if (!arc || arcUrl !== u) { arcUrl = u; arc = openArchive(sliced(u, u === m.archive.url && m.archive.slice, read)); arc.header().catch(() => { arc = null; }); }
  return m;
}
/** The list and the archive's head read ahead of the first tile (a failure: the first tile asks again). */
export const warm = () => (E().load ? null : open().catch(() => {}));

/** The tile x, y (z = the manifest's) as its JSON, or null (no streets or buildings there). Cached. signal: aborting it
 *  drops the request (and the cached promise; its other callers see the rejection and ask again). */
export function getTile(x, y, signal) {
  const key = `${x}/${y}`;
  if (cache.has(key)) { const p = cache.get(key); cache.delete(key); cache.set(key, p); return p; }
  const p = (async () => {
    if (E().load) return E().load(x, y);
    const m = await open(), g = await arc.tile(m.tiling.z, x, y, signal);
    return g ? JSON.parse(new TextDecoder().decode(new Uint8Array(await gunzip(g)))) : null;
  })();
  p.catch(() => cache.delete(key));
  cache.set(key, p);
  while (cache.size > MAX_TILES) cache.delete(cache.keys().next().value);
  return p;
}

/** The z tiles within r map units of (px, py), nearest first → [{x, y, d}] (d: map units to the tile). */
export function select(px, py, r, z = 12) {
  const s = WORLD / 2 ** z, out = [];
  for (let x = Math.floor((px - r) / s); x <= Math.floor((px + r) / s); x++) for (let y = Math.floor((py - r) / s); y <= Math.floor((py + r) / s); y++) {
    const dx = Math.max(x * s - px, 0, px - (x + 1) * s), dy = Math.max(y * s - py, 0, py - (y + 1) * s), d = Math.hypot(dx, dy);
    if (d <= r) out.push({ x, y, d });
  }
  return out.sort((a, b) => a.d - b.d);
}
/** A side archive of the streets' (streets.json `name`), its tile x, y as JSON, or null: none there. */
async function beside(name, m, x, y) { if (!sides.has(name)) { const u = archiveUrl(m, m[name]); sides.set(name, openArchive(sliced(u, u === m[name].url && m[name].slice, read))); } const g = await sides.get(name).tile(m.tiling.z, x, y); return g ? JSON.parse(new TextDecoder().decode(new Uint8Array(await gunzip(g)))) : null; }
const listed = () => reader(async () => { const r = await E().fetch(url("data/game/filled.json")); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
let filled = listed();
/** How high the greater roads and bridges of the tile x, y lie, by the edges of its core (pipeline/build/game_profiles.py; core/profile.js toldHeights), or null: none there, or none made for this archive. */
export async function getHeights(x, y) {
  if (E().load) return null; const m = await loadManifest();
  if (m.heights?.of !== m.archive.file) { if (told !== m) { told = m; console.error(`road heights made for ${m.heights?.of || "no archive"}, the streets are ${m.archive.file}: every slope is worked out in the page`); } return null; } // (said aloud: the browser suite fails on it)
  const [h, F] = await Promise.all([beside("heights", m, x, y), filled()]), u = h && roundTile(x, y, F);
  return u ? { ...h, u } : h; // (u: how far the filled land under them rose, dm)
}
/** The small waterways of the tile x, y (pipeline/build/game_streams.py; streams.js), or null. */
export async function getStreams(x, y) { if (E().load) return null; const m = await loadManifest(); return m.streams ? (await beside("streams", m, x, y))?.s || null : null; }
