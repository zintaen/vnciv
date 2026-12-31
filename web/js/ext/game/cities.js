// Role-play scenes for every province (G2): the list of scenes (web/data/game/manifest.json) and one scene's data, read
// by HTTP range from the PMTiles archive on R2 (tiles.atlasvn.online; one gzip tile per scene, see the manifest's
// tiling), falling back to web/data/game/<id>.json for the three cities served with the site (hcm, hn, dn).
// Format: docs/DATA_CONTRACTS.md "Role-play cities". Nothing here runs until the game calls it.
//
//   import { listCities, loadCity, loadLook, loadTravel, loadPassport, nearestCity } from "./cities.js";
//   const man = await listCities();            // {cities: [{id, name, kind, province, state_abbr, map, tile, ...}], ...}
//   const city = await loadCity("vinh");       // the scene JSON (same shape as data/game/hcm.json)
import { refetch } from "../../app/refetch.js";
import { openArchive, gunzip } from "../h3/pmtiles.js";
import { reliefOf } from "./world/heights.js";
import { mapToLonLat } from "../../core/util.js";

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;
let env = null; // {fetch, base, search, host}: the browser's by default; tests pass their own with configure()
let man = null, arc = null, arcUrl = null;
const cache = new Map(); // id → Promise<scene>: the scene shown (or loading) only
let once = {}; // travel/passport promises
const MAX_CACHED = 1; // (each parsed scene is ~10 MB of JS objects: release previous scenes)

const E = () => env || {
  fetch: (...a) => refetch(...a), base: document.baseURI, search: location.search, host: location.hostname,
};
const url = (p) => new URL(p, E().base).href;

/** Tests (or a non-browser host) set fetch/base/search/host; resets the caches. */
export function configure(o) { env = o; man = null; arc = null; arcUrl = null; cache.clear(); once = {}; }

/** → Promise<manifest>; rejects when the manifest cannot be read. */
export function listCities() {
  if (!man) {
    man = E().fetch(url("data/game/manifest.json")).then((r) => {
      if (!r.ok) throw new Error(`data/game/manifest.json: HTTP ${r.status}`);
      return r.json();
    }).then((m) => {
      if (!m || !Array.isArray(m.cities) || !m.archive) throw new Error("data/game/manifest.json: bad format");
      return m;
    }).catch((e) => { man = null; throw e; });
  }
  return man;
}

/** The archive URL: R2 in production; the local copy (web/dev/game, gitignored) on localhost; ?game_tiles=r2|dev forces one. */
export function archiveUrl(m) {
  const q = new URLSearchParams(E().search || "").get("game_tiles");
  const local = LOCAL.test(E().host || "");
  return q === "r2" || (!local && q !== "dev") ? m.archive.url : url(m.archive.dev_url);
}

/** An empty scene in the open country, "open-x-y" (whole map units): whoever comes down far from every town's square needs none of them built, all he
 *  sees is the street tiles' and the country layer's (stream.js). Only what every scene carries is here: a bare 80 m, put where nobody goes (openId).
 *  → its manifest row, or null for another id. */
const OPEN = /^open-(\d{1,5})-(\d{1,5})$/;
export function openRow(m, id) {
  const q = OPEN.exec(id || ""); if (!q) return null;
  const x = +q[1], y = +q[2], [lon, lat] = mapToLonLat(x, y), c = nearestCity(m, x, y)?.city; if (!c || !Number.isFinite(lon + lat)) return null;
  return { id, name: c.province, name_en: null, kind: "open", province: c.province, state_abbr: c.state_abbr, former: c.former, lat, lon, half_m: 40, map: { x, y }, open: true };
}
export const openDoc = (r) => ({ ...r, map: { ...r.map, m_per_unit: 200 }, origin: { lat: r.lat, lon: r.lon }, base: "land", rules: [], sources: [], stats: {}, terrain: null,
  ...Object.fromEntries(["buildings", "roads", "water", "rivers", "parks", "rail", "stations", "markets", "landmarks", "land", "reefs"].map((k) => [k, []])) });
/** The empty scene for a landing at (x, y): 20 km off, in a direction where no house stands (empty(x, y)), so its bare ground is never walked on. */
export function openId(x, y, empty = () => true) {
  const at = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [x + 100 * Math.cos((k * Math.PI) / 4), y + 100 * Math.sin((k * Math.PI) / 4)]).map((p) => p.map(Math.round));
  return `open-${(at.find((p) => p[0] >= 0 && p[1] >= 0 && empty(...p)) || at[0].map((v) => Math.max(0, v))).join("-")}`;
}

async function read(offset, length) {
  const r = await E().fetch(arcUrl, { headers: { Range: `bytes=${offset}-${offset + length - 1}` }, cache: "no-store" });
  if (r.status !== 206) { r.body?.cancel?.(); throw new Error(`range request: HTTP ${r.status}`); } // never the whole archive
  return r.arrayBuffer();
}

function archive(m) {
  const u = archiveUrl(m);
  if (!arc || arcUrl !== u) {
    arcUrl = u;
    arc = openArchive(read);
    arc.header().catch(() => { arc = null; }); // offline or blocked: try again on the next call
  }
  return arc;
}

const span = (r) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let i = 0; i + 1 < r.length; i += 2) { a = Math.min(a, r[i]); c = Math.max(c, r[i]); b = Math.min(b, r[i + 1]); d = Math.max(d, r[i + 1]); } return [a, b, c, d]; };
/** Is it one outline twice (each simplified in its own way)? */
const sameRing = (a, b) => { const q = span(b); return span(a).every((v, i) => Math.abs(v - q[i]) < 3); };

/** Footprint rows [h, src, x0, y0, …] from a scene file's columns {h, s, n, x, y} (pipeline/build/game_city.py pack_rows:
 *  each vertex a step from the one before), or the rows themselves in a file written before them. */
export function unpackRows(d) {
  if (!d?.h) return d;
  let i = 0, x = 0, y = 0;
  return d.h.map((h, k) => { const r = [h, d.s[k]]; for (let n = d.n[k]; n > 0; n--, i++) r.push((x += d.x[i]), (y += d.y[i])); return r; });
}

async function fromArchive(m, c) {
  const buf = await archive(m).tile(...c.tile);
  if (!buf) throw new Error(`${c.id}: not in the archive`);
  const d = JSON.parse(new TextDecoder().decode(await gunzip(buf)));
  if (d.id !== c.id) throw new Error(`${c.id}: the archive tile holds ${d.id}`);
  return d;
}

async function fromJson(c) {
  const r = await E().fetch(url(c.fallback));
  if (!r.ok) throw new Error(`${c.fallback}: HTTP ${r.status}`);
  return r.json();
}

/**
 * One scene by id → Promise<scene JSON>. From the archive; for a scene with a `fallback` (hcm, hn, dn) the JSON file
 * served with the site is used when the archive fails (or first, with {prefer: "json"}). Rejects for an unknown id or
 * when no copy can be read.
 */
export function loadCity(id, { prefer = "archive" } = {}) {
  const key = `${id}|${prefer}`;
  if (cache.has(key)) return cache.get(key);
  const sites = json("services").catch(() => null), isles = json("isles").catch(() => null);
  const p = (async () => {
    const m = await listCities();
    const o = openRow(m, id); if (o) return openDoc(o);
    const c = m.cities.find((x) => x.id === id);
    if (!c) throw new Error(`unknown city ${id}`);
    if (c.fallback && prefer === "json") return fromJson(c);
    try { return await fromArchive(m, c); } catch (e) {
      if (!c.fallback) throw e;
      return fromJson(c);
    }
  })().then(async (d) => { const s = (await sites)?.scenes?.[id]; d.buildings_ms = unpackRows(d.buildings_ms); let k = 0; for (const n of d.unseen_ms || []) if (d.buildings_ms[(k += n)]) d.buildings_ms[k].gone = true; for (const [rows, steps] of [[d.buildings, d.posts], [d.buildings_ms, d.posts_ms]]) { let j = 0; for (const n of steps || []) if (rows[(j += n)]) rows[j].posts = true; } if (d.kept) d.kept.rings = keptRings(d); if (d.land) d.land = d.land.map(unstep); const alone = (rows, water) => rows?.filter((r) => !(water || []).some((w) => sameRing(w, r))), E = alone((await isles)?.past?.[id], d.water_out); if (E?.length && d.water_out) d.isles_out = E; const I = alone((await isles)?.scenes?.[id], d.water); if (I?.length && !d.holes) { d.isles = I; d.land = (d.land || []).concat(I); d.holes = true; } /* (not a hole that another water fills, a basin in a river: Quy Nhơn's lay pale in it; the islands in its lakes and rivers, which the square's own outlines leave out: pipeline/build/game_isles.py) */ return s ? Object.assign(d, { services: s }) : d; }); // (real clinics, police posts and phở shops: social/hubs3d.js)
  p.catch(() => cache.delete(key)); // a failure is not remembered
  cache.set(key, p);
  while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value);
  return p;
}

/** The strip of land under a causeway comes from a raster of 2 m (pipeline/build/game_city.py banks): its edge went up and down in steps like a saw beside the road. A ring of such steps → the same
 *  with its corners cut at the middle of each step (a long side keeps its place); any other ring as it is. */
export function unstep(r) {
  const n = r.length / 2; let steps = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; if (r[2 * i] % 2 || r[2 * i + 1] % 2) return r; if ((r[2 * i] === r[2 * j]) !== (r[2 * i + 1] === r[2 * j + 1])) steps++; }
  if (n < 12 || steps < 0.6 * n) return r; const o = [];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, x = r[2 * i], y = r[2 * i + 1], dx = r[2 * j] - x, dy = r[2 * j + 1] - y, L = Math.hypot(dx, dy); for (const t of L > 4 ? [1 / L, 1 - 1 / L] : [0.5]) o.push(x + dx * t, y + dy * t); }
  return o;
}

/** What never breaks in a scene (pipeline/build/game_kept.py: rows of its houses as the archive numbers them, and grounds): their outlines. */
export const keptRings = (d) => [[d.buildings, d.kept.b], [d.buildings_ms, d.kept.ms]].flatMap(([rows, steps]) => { let k = 0; return (steps || []).map((n) => rows?.[(k += n)]?.slice(2)).filter((r) => r?.length >= 6); }).concat(d.kept.ground || []);

const json = (name) => (once[name] ??= E().fetch(url(`data/game/${name}.json`)).then((r) => {
  if (!r.ok) throw new Error(`data/game/${name}.json: HTTP ${r.status}`);
  return r.json();
}).catch((e) => { delete once[name]; throw e; }));
/** The travel network (data/game/travel.json): nodes (scene ids + island ports) and legs by rail, air, road, ferry. */
export const loadTravel = () => json("travel");
/** The timetables (data/transit.json: SE trains, metro service, ferries): trains and ferries in the scenes. */
export const loadTransit = () => (once.transit ??= E().fetch(url("data/transit.json")).then((r) => {
  if (!r.ok) throw new Error(`data/transit.json: HTTP ${r.status}`);
  return r.json();
}).catch((e) => { delete once.transit; throw e; }));
/** What each part of a vehicle stands (data/game/hurt.json; drive/blow.js). */
export const loadHurt = () => json("hurt");
/** The materials and the things of the street (data/game/physics.json; world/knock.js, physics/street.js). */
export const loadPhysics = () => json("physics");
/** The passport (data/game/passport.json): provinces, their scenes and landmark stamps. */
export const loadPassport = () => json("passport");
/** The landmark registry (data/game/landmarks.json): famous places, their tier and OSM parts (landmarks.js draws them). */
export const loadLandmarks = () => json("landmarks");

/** The OSM building tags of a scene (data/game/look/<id>.json, only for the scenes look/index.json lists) → Promise<tags
 * or null>; never rejects (the city then keeps its guessed styles). */
export async function loadLook(id) {
  try {
    const ix = await json("look/index");
    if (!ix.scenes?.[id]) return null;
    const r = await E().fetch(url(`data/game/look/${id}.json`));
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

/** Per-city relief → Promise<record | null>; never rejects. The true heights where the scene has them (data/game/heights/<id>.json: world/heights.js; index.json lists
 *  them), else the Copernicus 30m/90m grid (data/game/relief.json). */
export async function loadRelief(id) {
  if (OPEN.test(id)) return null;
  try {
    if ((await json("heights/index")).scenes?.[id]) { const r = await E().fetch(url(`data/game/heights/${id}.json`)), h = r.ok ? reliefOf(await r.json()) : null; if (h) return h; }
  } catch { /* none built: the older grid */ }
  try { return (await json("relief"))?.scenes?.[id] || null; } catch { return null; }
}

/** Per-city WorldPop 2025 population density (data/game/pop.json) → Promise<record | null>; never rejects. */
export async function loadPop(id) {
  try { return (await json("pop"))?.cities?.[id] || null; } catch { return null; }
}

/** The scene whose origin is nearest a point in atlas map units (manifest cities[].map) → {city, km} or null. */
export function nearestCity(m, x, y, kmPerUnit = 0.2) {
  let best = null, bd = Infinity;
  for (const c of m?.cities || []) {
    const d = Math.hypot(c.map.x - x, c.map.y - y);
    if (d < bd) { bd = d; best = c; }
  }
  return best ? { city: best, km: bd * kmPerUnit } : null;
}
