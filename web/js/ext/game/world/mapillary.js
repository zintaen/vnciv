// Separate publicly downloadable ODbL 1.0 Mapillary traffic-sign layer (web/data/game/mapillary-signs.json +
// spatial .geojson.gz shards) displayed alongside OpenStreetMap data in 3D scenes and street tiles. Pure (no DOM, no three.js).
import { gunzip } from "../../../app/worldbin.js";
import { signInfo } from "../../../core/roads.js";
import { mPerDeg, lonLatToMap } from "../../../core/util.js";
import { codeOf, halfOf, offsets, onPost, roadType, yawOf } from "./spots.js";
import { hangers, POST_R, rootedKey } from "./place.js";
import { aside } from "../../../core/streetplan.js";

export const MAPILLARY_URL = "https://www.mapillary.com";
export const MAPILLARY_DATA_PATH = "data/game/mapillary-signs.json";
// The logo as its owner draws it, in the colours for a dark ground (mapillary.com/press-kit, logos.zip, mapillary_logo_dark.pdf): shape, spacing and colours stay as they are.
export const MAPILLARY_LOGO_SVG = '<svg class="mly-logo" viewBox="20 20 287 77" fill-rule="evenodd" role="img"><title>Mapillary</title><path fill="#ffffff" d="M134.8 40.2L134.8 78.5L127.6 78.5L127.6 58.6L119.4 78.5L115.4 78.5L107.3 58.6L107.3 78.5L100 78.5L100 40.2L107.5 40.2L117.4 64.3L127.4 40.2L134.8 40.2L134.8 40.2ZM166.6 48.6L172.9 48.6L172.9 51C173.3 50.2 174.2 49.4 175.5 48.8C176.8 48.2 178.2 47.8 179.7 47.8C181.2 47.8 182.5 48.2 183.8 48.9C185.1 49.5 186.2 50.5 187.2 51.9C188.1 53.2 188.9 54.8 189.4 56.8C190 58.7 190.2 61 190.2 63.5C190.2 66.1 190 68.3 189.4 70.3C188.9 72.2 188.2 73.9 187.2 75.2C186.3 76.5 185.2 77.5 184 78.2C182.7 78.8 181.3 79.2 179.8 79.2C178.2 79.2 176.9 78.9 175.9 78.4C175 77.9 174.3 77.2 173.8 76.5L173.8 88.4L166.6 90L166.6 48.6L166.6 48.6ZM178 72C181.5 72 183.3 69.2 183.3 63.5C183.3 60.8 182.9 58.7 182 57.2C181.1 55.8 179.8 55.1 178.2 55.1C177 55.1 176 55.5 175.2 56.4C174.4 57.2 173.8 58.3 173.3 59.4L173.3 68C173.8 69.3 174.5 70.3 175.4 71C176.2 71.7 177.1 72 178 72L178 72L178 72ZM200.7 48.6L200.7 78.5L193.4 78.5L193.4 48.6L200.7 48.6L200.7 48.6ZM193.4 41.9C193.4 40.9 193.7 39.9 194.4 39.2C195.1 38.4 196 38 197 38C198 38 198.9 38.4 199.6 39.2C200.3 39.9 200.7 40.9 200.7 41.9C200.7 43 200.3 43.8 199.6 44.5C198.9 45.3 198 45.6 197 45.6C196 45.6 195.1 45.3 194.4 44.5C193.7 43.8 193.4 43 193.4 41.9L193.4 41.9L193.4 41.9ZM204.5 40.7L211.8 38.2L211.8 78.5L204.5 78.5L204.5 40.7L204.5 40.7ZM215.6 40.7L222.8 38.2L222.8 78.5L215.6 78.5L215.6 40.7L215.6 40.7ZM262.3 48.6L262.3 50.6C262.8 49.8 263.6 49.1 264.7 48.6C265.9 48.1 267.1 47.8 268.3 47.8C269.1 47.8 269.9 48 270.7 48.2C271.5 48.5 272.1 48.9 272.5 49.5L269.9 56.2C269 55.4 268 55 266.9 55C266 55 265.2 55.3 264.5 56C263.8 56.7 263.2 57.7 262.7 59.2L262.7 78.5L255.4 78.5L255.4 48.6L262.3 48.6L262.3 48.6ZM244.3 76.3C242.4 78 240.1 79.2 237.7 79.2C229.4 79.2 225.9 72.2 225.9 63.6C225.9 54.9 229.4 47.9 237.7 47.9C240.3 47.9 242.5 49.1 244.3 50.8L244.3 48.3L251.7 48.3L251.7 78.8L244.3 78.8L244.3 76.3L244.3 76.3ZM244.3 68.7C243.4 70.8 241.8 72.1 239.4 72.1C234.9 72.2 233.2 68.4 233.1 63.7C233 58.9 234.6 55.1 239.1 55C241.4 54.9 243.3 56.4 244.3 58.9L244.3 68.7L244.3 68.7ZM156.3 76.3C154.4 78 152.1 79.2 149.7 79.2C141.3 79.2 137.9 72.2 137.9 63.6C137.9 54.9 141.3 47.9 149.7 47.9C152.3 47.9 154.5 49.1 156.3 50.8L156.3 48.3L163.7 48.3L163.7 78.8L156.3 78.8L156.3 76.3L156.3 76.3L156.3 76.3ZM156.3 68.7C155.4 70.8 153.7 72.1 151.4 72.1C146.9 72.2 145.2 68.4 145.1 63.7C145 58.9 146.6 55.1 151.1 55C153.4 54.9 155.2 56.4 156.3 58.9L156.3 68.7L156.3 68.7L156.3 68.7ZM285.9 89.1L278.3 89.1L282.8 75.9L273.3 48.6L281.3 48.6L286.7 65.9L292.1 48.6L300 48.6L285.9 89.1L285.9 89.1Z"/><path fill="#05cb63" d="M56 71C54.9 70.4 54.7 69.5 55.3 68.4C55.5 67.9 56.2 66.9 56.7 66C57.4 64.9 58.5 64.9 59 65.2C59.6 65.6 68 69.9 68.5 70.2C69.8 70.9 71.6 69.3 70.8 67.9C70.4 67.3 66.9 60.9 65.8 58.8C65.3 57.8 65.4 56.9 66.5 56.4C67.1 56.1 68.1 55.5 69 55C69.8 54.4 71 54.8 71.5 55.6C72 56.4 86.2 82.6 86.6 83.4C87.5 85 85.8 86.7 84.1 85.8C83.3 85.4 57.1 71.5 56 71ZM28.4 56.3C27 55.6 27.2 53.6 29 53.1C30.5 52.7 42.6 48.6 46.2 47.4C46.9 47.2 47.4 46.7 47.6 46C48.9 42.4 53.1 30.1 53.5 28.8C54.1 27.2 56.1 27.1 56.9 28.7C57.2 29.3 68.1 49.1 68.5 50C68.9 50.8 68.7 51.8 67.8 52.3C66.9 52.8 65.5 53.6 65 53.9C64.1 54.5 63.3 54.1 62.9 53.3C62.5 52.4 59.3 46.9 58.1 44.5C57.4 43.4 55.5 42.9 54.9 44.8C54.4 46.2 53.3 49.4 52.7 51C52.5 51.7 52 52.2 51.3 52.4C49.7 53 46.7 54 44.9 54.5C43.7 55 43.1 56.9 44.8 57.7C45.1 57.9 52.8 62 53.6 62.4C54.4 62.7 54.8 63.8 54.4 64.6C53.7 65.6 52.9 67 52.6 67.4C52.1 68.2 51.1 68.4 50.3 68C49.4 67.5 28.9 56.6 28.4 56.3Z"/></svg>';

const WORLD = 16384;
const TILE_UNITS = WORLD / 2 ** 12; // z12 = 4 map units (800 m)
const M_PER_UNIT = 200;
const PASS_M = 1; // m of pavement kept free beside a sign's post, on one side of it at least
const CELL = 16; // m: spatial hash bucket for O(N) sign dedupe
let env = null;
let cache = null;

export const E = () => env || {
  fetch: (...a) => globalThis.fetch(...a),
  base: globalThis.document?.baseURI || "http://localhost/",
};

/** Tests set {fetch, base} or {data: GeoJSON | null}. */
export function configure(o) {
  env = o;
  cache = null;
}

export function reset() {
  env = null;
  cache = null;
}

/** Section 11 visible Mapillary logo + link + what comes from it. */
export function mapillaryCreditHtml(t, esc) {
  return `<a class="mly-credit" href="${MAPILLARY_URL}" target="_blank" rel="noopener">${esc(t("Traffic signs and road surface: Mapillary").replace(/\s*Mapillary\s*$/, ""))}${MAPILLARY_LOGO_SVG}</a>`;
}

function appendFeatures(layer, rawFeatures) {
  let added = 0;
  for (const f of rawFeatures || []) {
    const c = f?.geometry?.coordinates;
    const lon = c?.[0], lat = c?.[1];
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const [mx, my] = lonLatToMap(lon, lat);
    const tx = Math.floor(mx / TILE_UNITS);
    const ty = Math.floor(my / TILE_UNITS);
    const p = f.properties || {};
    const rec = {
      lon,
      lat,
      mx,
      my,
      qcvn: p.qcvn || null,
      arch: p.arch || null,
      v: p.v || "",
      city: p.city || "",
      ...(Number.isFinite(p.h) && { h: p.h }), // (the way its face looks, compass degrees)
    };
    layer.features.push(rec);
    const key = `${tx}/${ty}`;
    let bucket = layer.byTile.get(key);
    if (!bucket) {
      bucket = [];
      layer.byTile.set(key, bucket);
    }
    bucket.push(rec);
    added++;
  }
  return added;
}

function shardMapBounds(bounds) {
  if (!Array.isArray(bounds) || bounds.length < 4) return [-Infinity, -Infinity, Infinity, Infinity];
  const [lon0, lat0, lon1, lat1] = bounds;
  let minMx = Infinity, minMy = Infinity, maxMx = -Infinity, maxMy = -Infinity;
  for (const [lo, la] of [[lon0, lat0], [lon1, lat0], [lon0, lat1], [lon1, lat1]]) {
    const [mx, my] = lonLatToMap(lo, la);
    if (mx < minMx) minMx = mx;
    if (my < minMy) minMy = my;
    if (mx > maxMx) maxMx = mx;
    if (my > maxMy) maxMy = my;
  }
  return [minMx, minMy, maxMx, maxMy];
}

export function indexLayer(doc) {
  const layer = {
    features: [],
    byTile: new Map(),
    shards: [],
    loadedShards: new Map(),
    count: 0,
    cities: Array.isArray(doc?.cities) ? doc.cities : [],
    attribution: doc?.attribution || "Traffic sign data: Mapillary",
    license: doc?.license || "ODbL 1.0",
    url: MAPILLARY_DATA_PATH,
  };
  appendFeatures(layer, doc?.features || []);
  for (const s of doc?.shards || []) {
    if (!s?.id || !s?.file) continue;
    layer.shards.push({ ...s, mapBounds: shardMapBounds(s.bounds) });
  }
  layer.count = Number.isFinite(doc?.count) ? doc.count : layer.features.length;
  return layer;
}

/** Fetch and index data/game/mapillary-signs.json once (cached; resolves null on network/format error). */
export function loadMapillarySigns() {
  if (cache) return cache;
  cache = (async () => {
    const e = E();
    if (e.data !== undefined) return e.data ? indexLayer(e.data) : null;
    const r = await e.fetch(new URL(MAPILLARY_DATA_PATH, e.base).href);
    if (!r.ok) throw new Error(`${MAPILLARY_DATA_PATH}: HTTP ${r.status}`);
    const doc = await r.json();
    if (!doc || doc.type !== "FeatureCollection" || (!Array.isArray(doc.features) && !Array.isArray(doc.shards))) {
      throw new Error(`${MAPILLARY_DATA_PATH}: bad format`);
    }
    return indexLayer(doc);
  })().catch(() => {
    cache = null;
    return null;
  });
  return cache;
}

const boxesOverlap = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

function loadShard(layer, s) {
  const existing = layer.loadedShards.get(s.id);
  if (existing) return existing;
  const p = (async () => {
    const e = E();
    const r = await e.fetch(new URL("data/game/" + s.file, e.base).href);
    if (!r.ok) throw new Error(`${s.file}: HTTP ${r.status}`);
    let doc;
    if (typeof r.arrayBuffer === "function") {
      const ab = await gunzip(await r.arrayBuffer());
      if (!ab) throw new Error(`${s.file}: gunzip unavailable`);
      doc = JSON.parse(new TextDecoder().decode(ab));
    } else {
      doc = await r.json();
    }
    if (!Array.isArray(doc?.features)) throw new Error(`${s.file}: bad format`);
    return appendFeatures(layer, doc.features);
  })().catch(() => { layer.loadedShards.delete(s.id); return 0; }); // (lost on the way: the next that wants it asks again)
  layer.loadedShards.set(s.id, p);
  return p;
}

/** Lazy-fetch all overlapping spatial .geojson.gz shards for scene C -> number of newly added features. */
export async function ensureMapillaryForScene(layer, C) {
  if (!layer?.shards?.length || !C) return 0;
  const origin = C?.origin || (Number.isFinite(C?.lon) && Number.isFinite(C?.lat) ? C : null);
  if (!origin) return 0;
  const half = Number.isFinite(C?.half_m) ? C.half_m : 3000;
  const [kx, ky] = mPerDeg(origin);
  const dlat = (half + 50) / ky;
  const dlon = (half + 50) / kx;
  const box = [origin.lon - dlon, origin.lat - dlat, origin.lon + dlon, origin.lat + dlat];
  const want = layer.shards.filter((s) => !Array.isArray(s.bounds) || boxesOverlap(s.bounds, box));
  if (!want.length) return 0;
  const counts = await Promise.all(want.map((s) => loadShard(layer, s)));
  return counts.reduce((sum, n) => sum + n, 0);
}

/** Lazy-fetch overlapping spatial .geojson.gz shards for z12 street tile -> number of the tile's features that were not in when this was asked (0 when its files had
 *  come before: the files' own numbers were answered each time, so detail/draw.js laid the signs of every square near the player again each second). */
export async function ensureMapillaryForTile(layer, tile) {
  if (!layer?.shards?.length || !tile) return 0;
  const box = [
    tile.x * TILE_UNITS,
    tile.y * TILE_UNITS,
    (tile.x + 1) * TILE_UNITS,
    (tile.y + 1) * TILE_UNITS,
  ];
  const want = layer.shards.filter((s) => !Array.isArray(s.mapBounds) || boxesOverlap(s.mapBounds, box));
  if (!want.length) return 0;
  const known = () => layer.byTile.get(`${tile.x}/${tile.y}`)?.length || 0, had = known();
  await Promise.all(want.map((s) => loadShard(layer, s)));
  return known() - had;
}

const gridKey = (x, y) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;

function gridAdd(grid, item) {
  const k = gridKey(item.x, item.y);
  let bucket = grid.get(k);
  if (!bucket) {
    bucket = [];
    grid.set(k, bucket);
  }
  bucket.push(item);
}

function gridAny(grid, x, y, r, pred) {
  const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL);
  const y0 = Math.floor((y - r) / CELL), y1 = Math.floor((y + r) / CELL);
  const r2 = r * r;
  for (let gx = x0; gx <= x1; gx++) {
    for (let gy = y0; gy <= y1; gy++) {
      const b = grid.get(`${gx},${gy}`);
      if (!b) continue;
      for (let i = 0; i < b.length; i++) {
        const o = b[i];
        const dx = o.x - x, dy = o.y - y;
        if (dx * dx + dy * dy <= r2 && (!pred || pred(o))) return true;
      }
    }
  }
  return false;
}

const ONE_WAY_M = 25;
/** The nearest one-way edge: its point and its direction of travel; fits(ux, uy): only one that travels so (unit). */
function oneWayAt(E, x, y, fits = null) {
  let best = null, D = ONE_WAY_M;
  for (const e of E) for (let i = 0, p = e.pts; i + 3 < p.length; i += 2) {
    if (Math.min(p[i], p[i + 2]) > x + D || Math.max(p[i], p[i + 2]) < x - D || Math.min(p[i + 1], p[i + 3]) > y + D || Math.max(p[i + 1], p[i + 3]) < y - D) continue;
    const ux = p[i + 2] - p[i], uy = p[i + 3] - p[i + 1], L2 = ux * ux + uy * uy || 1; if (fits && !fits((e.oneway * ux) / Math.sqrt(L2), (e.oneway * uy) / Math.sqrt(L2))) continue; const t = Math.max(0, Math.min(1, ((x - p[i]) * ux + (y - p[i + 1]) * uy) / L2)), fx = p[i] + ux * t, fy = p[i + 1] + uy * t, d = Math.hypot(x - fx, y - fy);
    if (d < D) { const k = e.oneway / Math.sqrt(L2); D = d; best = { x: fx, y: fy, dx: ux * k, dy: uy * k }; }
  }
  return best;
}

/** The junctions a sign may not be moved past, of the road file core: (x, y, dx, dy, a, b, back) → does one lie between a and b m on from (x, y) along (dx, dy)? back: b leads towards those the sign
 *  speaks to; it may then stand on the near side of the junction the photo's place itself lies in (8 m). */
export function junctionsOf(core) {
  const at = hangers((core?.nodes || []).filter((n) => n.e?.reduce((k, i) => k + (core.edges[i]?.cls <= 4), 0) > 2).map((n) => [n.x, n.y]));
  return (x, y, dx, dy, a, b, back = false) => at(x + (dx * (a + b)) / 2, y + (dy * (a + b)) / 2, Math.abs(b - a) / 2 + 3).some(([X, Y]) => { const u = (X - x) * dx + (Y - y) * dy, v = (X - x) * dy - (Y - y) * dx; return Math.abs(v) < 2 && u > Math.min(a, b) + 0.5 && u < Math.max(a, b) - 0.5 && !(back && Math.abs(u - a) < 8); });
}

function qcvnPriority(qcvn) {
  if (!qcvn) return 2;
  if (/^(?:P\.127:|R\.122$|P\.123[ab]$|P\.124a$)/.test(qcvn)) return 0;
  if (/^(?:P\.102|W\.208|R\.303|P\.13[01][abc]?|R\.30[12][a-h])$/.test(qcvn)) return 1;
  return 2;
}

/**
 * Snap Mapillary detections to the nearest carriageway kerb in `sp` in O(N), obeying OSM priority
 * c.h: the way its face looks (compass degrees), measured from the photos: it stands by the nearest road running that way and
 * faces along it. Without one, whom it faces is worked out (derived: "facing"): the drivers on its side of the road; "no entry" and
 * "one way" by the one-way street within ONE_WAY_M (oneWays: the road file's), left out with none there; core/law.js soundRows
 * tries the other ways.
 * (OSM src 0 / 3 wins within dedupeOsmM) and replacing inferred signs (src 1 / 2) within replaceInferredM.
 */
export function placeSigns(candidates, sp, existingSpots = [], {
  dedupeOsmM = 10,
  replaceInferredM = 12,
  kerbDist = 12,
  selfDedupeM = 15.0,
  minPostM = 4.0,
  oneWays = null,
  junctions = null, // (junctionsOf the road file)
  report = null, // (what became of it, the photo's sign, the spot, [x, y, dx, dy] its street there): posts_clear.test.mjs counts them
} = {}) {
  const off = sp.posts || sp.clear, ok = (x, y, half) => off(x, y) >= half + 0.45 && !sp.hit(x, y, half + 0.05) && !sp.wet(x, y) && !sp.occ?.hit(x, y, Math.max(half + 0.05, POST_R), (k) => rootedKey(k) || k === "heads" || k === "things" || k === "statue" || k === "parked", 0.05, true);
  const osmGrid = new Map();
  for (const s of existingSpots) {
    if (s.kind === "sign" && (s.src === 0 || s.src === 3)) gridAdd(osmGrid, s);
  }
  const ordered = candidates.length > 1
    ? candidates.map((c, idx) => [qcvnPriority(c.qcvn), idx, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2])
    : candidates;

  const spots = [];
  const spotGrid = new Map();

  for (const c of ordered) {
    const info = c.qcvn ? signInfo(c.qcvn) : null;
    if (!info || /^S\./.test(info.code)) { report?.(info ? "an extra plate alone" : "no known code", c); continue; } // (a sign no code is known for is counted as missing, never drawn: data/signs/counts.json)
    const seen = Number.isFinite(c.h), fx0 = Math.sin((c.h * Math.PI) / 180), fy0 = Math.cos((c.h * Math.PI) / 180);
    const to = info.code === "P.102" ? 1 : -1; // (no entry faces those who come against the way it goes, "one way" those who go with it)
    const way = oneWays && /^(P\.102|I\.407a)$/.test(info.code) ? oneWayAt(oneWays, c.x, c.y, seen ? (ux, uy) => (ux * fx0 + uy * fy0) * to > 0.7 : null) : null;
    if (!seen && oneWays && !way && /^(P\.102|I\.407a)$/.test(info.code)) { report?.("no one-way street", c); continue; }
    let n = way ? sp.road.nearest(way.x, way.y, 8) : sp.road.nearest(c.x, c.y, kerbDist + 10, seen ? (q) => Math.abs((q[2] - q[0]) * fx0 + (q[3] - q[1]) * fy0) > 0.7 * Math.hypot(q[2] - q[0], q[3] - q[1]) : null);
    let askew = false; if (seen && !way && (!n || n.d - n.hw > kerbDist)) { const m = sp.road.nearest(c.x, c.y, kerbDist + 10); if (m && m.d - m.hw <= kerbDist) { n = m; askew = true; } } // (it looks across the street it stands by, at those who come out of another: there, with its face as the photos have it)
    if (!n || (!way && n.d - n.hw > kerbDist)) { report?.(n ? "over 12 m from any street" : "no street near", c); continue; }
    const r = n.row;
    const L = Math.hypot(r[n.i + 2] - r[n.i], r[n.i + 3] - r[n.i + 1]) || 1;
    const dx = (r[n.i + 2] - r[n.i]) / L;
    const dy = (r[n.i + 3] - r[n.i + 1]) / L;
    const fx = r[n.i] + (r[n.i + 2] - r[n.i]) * n.t;
    const fy = r[n.i + 1] + (r[n.i + 3] - r[n.i + 1]) * n.t;
    const s = (c.x - fx) * dy - (c.y - fy) * dx >= 0 ? 1 : -1;
    const code = codeOf(/^H/.test(info.code) ? c.qcvn : info.code);
    if (!code) { report?.("no face", c); continue; }
    const road = roadType(sp, c.x, c.y, r[0]), codes = [[code, /^H/.test(info.code) ? null : info.value]], half = halfOf(codes, road);

    const back1 = info.code === "P.102" ? 1 : -1, yaw = askew ? yawOf(fx0, fy0) : seen ? yawOf(...(dx * fx0 + dy * fy0 > 0 ? [dx, dy] : [-dx, -dy])) : way ? yawOf(way.dx * back1, way.dy * back1) : yawOf(s > 0 ? -dx : dx, s > 0 ? -dy : dy);
    const t0 = (c.x - fx) * dx + (c.y - fy) * dy; // (m along its street from (fx, fy): 0 but for the ends)
    const has = (p) => p.codes.some(([q, v]) => q === code && (v ?? null) === (info.value ?? null)), alike = (p) => Math.cos(p.yaw - yaw) > 0.94, room = (p) => alike(p) && p.codes.length < 3 && !p.codes.some(([q]) => q === code);
    // the same sign seen from two rides (its places differ by some metres, its facing by some degrees): one face, facing alike within 15 m, or within 25 m on the same side of the street with no
    // junction between (it holds that far: a second one would say nothing), or within 8 m turned by up to 75 degrees
    const twice = (x, y, face = yaw) => gridAny(spotGrid, x, y, 25, (p) => { const c1 = Math.cos(p.yaw - face); if (c1 < 0.25 || !has(p)) return false; const D = Math.hypot(p.x - x, p.y - y); if (/^H/.test(info.code)) return D <= 5; /* (the arrows round a bend stand in a row) */ if (D <= 8 || (D <= selfDedupeM && c1 > 0.7)) return true;
      const t = (X, Y) => (X - fx) * dx + (Y - fy) * dy, l = (X, Y) => (X - fx) * dy - (Y - fy) * dx; return c1 > 0.7 && Math.abs(l(p.x, p.y) - l(x, y)) < 4 && !junctions?.(fx, fy, dx, dy, t(x, y), t(p.x, p.y)); });
    const up = Math.sign(dx * Math.sin(yaw) - dy * Math.cos(yaw)), on = (t) => !junctions?.(fx, fy, dx, dy, t0, t, (t - t0) * up > 0), told = (k, spot) => report?.(k, c, spot, [fx, fy, dx, dy]);
    const join = (p) => { if (twice(p.x, p.y, p.yaw)) return told("seen twice"); p.codes = onPost([...p.codes, ...codes]); p.code = p.codes[0][0]; told("on a sign's post", p); };
    const kerb = (backs, ks, ok1, sd = s) => { for (const back of backs) if (on(back)) for (const k of ks) { const o = sd * (n.hw + k), tx = fx + dx * back + dy * o, ty = fy + dy * back - dx * o; if (ok1(tx, ty)) return [tx, ty]; } return null; };
    const out = Array.from({ length: 8 }, (_, k) => half + 0.5 + k / 2).filter((k) => k < half + 4), NEAR = [0, -2.5, 2.5, -5, 5, -7.5, 7.5], drawn = (x, y) => off(x, y) <= half + 1.7 && ok(x, y, half); // (a street drawn wider there than its own line says, a rounded corner or a measured mouth: out to that kerb, no farther from it than Article 18 has it, and a few metres along the street at most)
    const own = (q) => { const m = q && sp.road.nearest(c.x, c.y, 8)?.row; return m && (m === q || (m.src && m.src === q.src)); };
    let at = !way && Math.abs(t0) < 1 && own(r) && drawn(c.x, c.y) ? [c.x, c.y] /* (where the photo has it, when that is a place for a sign) */ : kerb([0, -2.5, 2.5], offsets(half), (x, y) => ok(x, y, half)) || kerb(NEAR, out, drawn), hung = false;
    if (at && !way && Math.hypot(at[0] - c.x, at[1] - c.y) > 8 && drawn(c.x, c.y)) at = [c.x, c.y]; // (far off, while its photographed place is a pavement's kerb, another street's: there)
    if (at) {
      if (gridAny(osmGrid, ...at, dedupeOsmM)) { told("mapped already"); continue; }
      if (twice(...at)) { told("seen twice"); continue; } // (one sign seen from two rides: its places differ by some metres)
      let post = null, any = false; gridAny(spotGrid, ...at, minPostM, (p) => { any = true; if (alike(p)) post = p; return !!post; }); // (seen at one place: on one post, up to three, each code once: of two values the one seen last)
      if (post && post.codes.some(([q]) => q === code)) { told("seen twice"); continue; }
      if (post && room(post) && on((post.x - fx) * dx + (post.y - fy) * dy)) { join(post); continue; }
      if (any) at = null; // (a full post, or one that faces others: beside it)
    }
    let loose = null; const pass = (x, y) => { if (off(x, y) - POST_R >= PASS_M) return true; const l = (x - fx) * dy - (y - fy) * dx >= 0 ? 1 : -1, d = POST_R + PASS_M / 2, X = x + dy * l * d, Y = y - dx * l * d; return !sp.hit(X, Y, PASS_M / 2) && !sp.wet(X, Y) && off(X, Y) >= PASS_M / 2; }; // (a metre to walk by, between post and kerb or behind it)
    if (at && !pass(...at)) { loose = at; at = null; } // (it stays there only when no place, post or pole near leaves that metre)
    if (!at) { // no room at its place: beside the posts there; on the post, the lamp or the power pole that stands nearest on its side; else along its side, never past a junction
      const alone = (x, y) => !gridAny(spotGrid, x, y, 2 * half + 0.1), side = (x, y, R) => { const t = (x - fx) * dx + (y - fy) * dy, l = ((x - fx) * dy - (y - fy) * dx) * s; return Math.abs(t) <= R && l > 0 && l < n.hw + 6 && on(t) ? Math.abs(t - t0) : Infinity; };
      const walk = (x, y) => drawn(x, y) && alone(x, y) && (pass(x, y) || (loose ||= [x, y], false));
      at = kerb(NEAR, [...offsets(half), ...out], walk);
      if (!at) { let p = null, D = 12; gridAny(spotGrid, fx, fy, 24, (q) => { const d = room(q) ? side(q.x, q.y, 12) : D; if (d < D) { D = d; p = q; } return false; }); if (p) { join(p); continue; } }
      if (!at && half < 0.8) { let D = 12; for (const [x, y, R] of sp.hang?.(fx, fy, 24) || []) { const d = side(x, y, 12), X = x + Math.sin(yaw) * R, Y = y - Math.cos(yaw) * R; if (d < D && on((X - fx) * dx + (Y - fy) * dy) && alone(X, Y) && !sp.occ?.near(X, Y, 1.2).some((q) => Math.hypot(q[0] - x, q[1] - y) > 0.05) /* (no trunk's limbs before its face) */ && off(X, Y) >= Math.min(0.3, half)) { D = d; at = [X, Y]; hung = true; } } }
      const LONG = [10, 12.5, 15, 17.5, 20, 22.5, 25, 27.5, 30].flatMap((b) => [-b, b]), ks = [...offsets(half), ...out], beside = (x, y) => drawn(x, y) && alone(x, y);
      if (!at && loose) at = kerb(LONG.filter((b) => Math.abs(b) <= 12.5), ks, walk) || loose;
      if (!at) at = kerb(LONG, ks, walk) || loose;
      if (!at) at = kerb([...NEAR, ...LONG], ks, beside, -s); // (no pavement at all on its side, between two carriageways: across, for the same drivers)
      const WIDE = Array.from({ length: 32 }, (_, k) => half + 4 + k / 2); if (!at) at = kerb([...NEAR, ...LONG], WIDE, beside) || kerb([...NEAR, ...LONG], WIDE, beside, -s); // (over the middle of a wide street: at its kerb)
      if (!at) { // (at last a tight place: the post off the carriageway and free of all that stands there, its plate over the pavement or a yard: a wide plate needed a metre and more on each side; by a street tile's seam most had none)
        const tight = (x, y) => off(x, y) >= 0.35 && !sp.hit(x, y, POST_R) && !sp.wet(x, y) && !sp.occ?.hit(x, y, POST_R, (k) => rootedKey(k) || k === "heads" || k === "things" || k === "statue" || k === "parked", 0.05, true) && !gridAny(spotGrid, x, y, 2 * POST_R + 0.05), T = Array.from({ length: 51 }, (_, k) => (k % 2 ? 1 : -1) * Math.ceil(k / 2)), K = Array.from({ length: 40 }, (_, k) => 0.4 + k / 4);
        for (const sd of [s, -s]) if ((at = kerb(T, K, tight, sd))) break;
      }
      if (!at) { told("no kerb with room before the next junction"); continue; }
      if (gridAny(osmGrid, ...at, dedupeOsmM)) { told("mapped already"); continue; }
      if (twice(...at)) { told("seen twice"); continue; }
    }
    const spot = { kind: "sign", codes, code, road, x: at[0], y: at[1], yaw, src: 4, mapillary: true, ...(hung && { hasPost: false, hung }), ...(!seen && { facing: "derived" }), ...(info.code === "I.423" && { derived: info.code }) };
    spots.push(spot);
    gridAdd(spotGrid, spot); told(hung ? "on a pole" : "own post", spot);
  }

  const dropIndices = new Set();
  if (spots.length) {
    existingSpots.forEach((ex, idx) => {
      if (ex.kind === "sign" && (ex.src === 1 || ex.src === 2) && gridAny(spotGrid, ex.x, ex.y, replaceInferredM)) {
        dropIndices.add(idx);
      }
    });
  }
  // a street's name plate has no photo behind its place: where a photographed sign stands on it, its post (with all its plates) steps aside
  const names = new Map(), apart = 2 * POST_R; for (const s of existingSpots) if (s.kind === "plate") gridAdd(names, s);
  if (names.size) for (const s of spots) {
    let p = null; gridAny(names, s.x, s.y, apart, (q) => (p = q)); if (!p) continue; const { x, y } = p, busy = (u, v) => gridAny(spotGrid, u, v, apart) || gridAny(names, u, v, apart, (q) => q.x !== x || q.y !== y);
    const free = (u, v) => (ok(u, v, 0.05) ? 1 : -1), q = aside(free, x, y, 0.3, undefined, 3, busy) || aside(free, x, y, 0.3, undefined, 9, busy); if (!q) continue; const all = existingSpots.filter((e) => e.kind === "plate" && e.x === x && e.y === y); for (const e of all) { [e.x, e.y] = q; gridAdd(names, e); }
  }
  return { spots, dropIndices };
}

/** Mapillary signs inside scene square C (origin {lon, lat}, half_m). */
export function mapillarySceneSpots(layer, C, sp, existingSpots = [], opts = {}) {
  const origin = C?.origin || (Number.isFinite(C?.lon) && Number.isFinite(C?.lat) ? C : null);
  if (!layer?.features?.length || !origin || !sp?.road) return { spots: [], dropIndices: new Set() };
  const half = C?.half_m ?? Infinity;
  const [kx, ky] = mPerDeg(origin);
  const cands = [];
  const dlat = Number.isFinite(half) ? (half + 50) / ky : 90;
  const dlon = Number.isFinite(half) ? (half + 50) / kx : 180;

  for (const f of layer.features) {
    if (Math.abs(f.lon - origin.lon) > dlon || Math.abs(f.lat - origin.lat) > dlat) continue;
    const x = (f.lon - origin.lon) * kx;
    const y = (f.lat - origin.lat) * ky;
    if (Math.abs(x) > half || Math.abs(y) > half) continue;
    cands.push({ x, y, qcvn: f.qcvn, arch: f.arch, h: f.h });
  }
  return placeSigns(cands, sp, existingSpots, opts);
}

/** Mapillary signs inside a z12 street tile (tile {x, y, H, ox, oy}), excluding the scene square `half` via frame `f`. */
export function mapillaryTileSpots(layer, tile, sp, existingSpots = [], f = null, half = 0, opts = {}) {
  if (!layer?.byTile || !tile || !sp?.road) return { spots: [], dropIndices: new Set() };
  const rows = layer.byTile.get(`${tile.x}/${tile.y}`);
  if (!rows?.length) return { spots: [], dropIndices: new Set() };
  const cx = (tile.x + 0.5) * TILE_UNITS;
  const cy = (tile.y + 0.5) * TILE_UNITS;
  const H = tile.H ?? (TILE_UNITS * M_PER_UNIT) / 2;
  const cands = [];

  for (const r of rows) {
    const x = (r.mx - cx) * M_PER_UNIT;
    const y = (cy - r.my) * M_PER_UNIT;
    if (Math.abs(x) > H || Math.abs(y) > H) continue;
    if (f && half) {
      const [sx, sy] = f.toL(x + tile.ox, y + tile.oy);
      if (Math.max(Math.abs(sx), Math.abs(sy)) <= half) continue;
    }
    cands.push({ x, y, qcvn: r.qcvn, arch: r.arch, h: r.h }); // (the map's north and the true one differ by a degree or two)
  }
  return placeSigns(cands, sp, existingSpots, opts);
}
