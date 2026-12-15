// Separate publicly downloadable ODbL 1.0 Mapillary traffic-sign layer (web/data/game/mapillary-signs.json +
// spatial .geojson.gz shards) displayed alongside OpenStreetMap data in 3D scenes and street tiles. Pure (no DOM, no three.js).
import { gunzip } from "../../../app/worldbin.js";
import { signInfo } from "../../../core/roads.js";
import { EARTH_KM, lonLatToMap } from "../../../core/util.js";
import { signModel, signFace, yawOf } from "./spots.js";

export const MAPILLARY_URL = "https://www.mapillary.com";
export const MAPILLARY_DATA_PATH = "data/game/mapillary-signs.json";
export const MAPILLARY_LOGO_SVG =
  '<svg class="mly-logo" viewBox="0 0 24 24" width="11" height="11" aria-hidden="true">' +
  '<path fill="#05CB63" d="M12 2L4 21l8-4 8 4z"/></svg>';

const WORLD = 16384;
const TILE_UNITS = WORLD / 2 ** 12; // z12 = 4 map units (800 m)
const M_PER_UNIT = 200;
const KERB = 1.0;
const CELL = 16; // m: spatial hash bucket for O(N) sign dedupe
const ARCH_MODEL = {
  "prop.sign.noentry": "sign_noentry",
  "prop.sign.prohibit": "sign_prohibit",
  "prop.sign.warn": "sign_warn",
  "prop.sign.mandatory": "sign_mandatory",
  "prop.sign.indicate": "sign_indicate",
  "prop.sign.post_plate": "sign_post_plate",
};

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

/** Section 11 visible Mapillary logo + link + required "Traffic sign data: Mapillary" wording. */
export function mapillaryCreditHtml(t, esc) {
  return `<a class="mly-credit" href="${MAPILLARY_URL}" target="_blank" rel="noopener">${MAPILLARY_LOGO_SVG}${esc(t("Traffic sign data: Mapillary"))}</a>`;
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
  })().catch(() => 0);
  layer.loadedShards.set(s.id, p);
  return p;
}

/** Lazy-fetch all overlapping spatial .geojson.gz shards for scene C -> number of newly added features. */
export async function ensureMapillaryForScene(layer, C) {
  if (!layer?.shards?.length || !C) return 0;
  const origin = C?.origin || (Number.isFinite(C?.lon) && Number.isFinite(C?.lat) ? C : null);
  if (!origin) return 0;
  const half = Number.isFinite(C?.half_m) ? C.half_m : 3000;
  const ky = (EARTH_KM * 1000 * Math.PI) / 180;
  const kx = ky * Math.cos((origin.lat * Math.PI) / 180);
  const dlat = (half + 50) / ky;
  const dlon = (half + 50) / kx;
  const box = [origin.lon - dlon, origin.lat - dlat, origin.lon + dlon, origin.lat + dlat];
  const want = layer.shards.filter((s) => !Array.isArray(s.bounds) || boxesOverlap(s.bounds, box));
  if (!want.length) return 0;
  const counts = await Promise.all(want.map((s) => loadShard(layer, s)));
  return counts.reduce((sum, n) => sum + n, 0);
}

/** Lazy-fetch overlapping spatial .geojson.gz shards for z12 street tile -> number of newly added features. */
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
  const counts = await Promise.all(want.map((s) => loadShard(layer, s)));
  return counts.reduce((sum, n) => sum + n, 0);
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

function qcvnPriority(qcvn) {
  if (!qcvn) return 2;
  if (/^(?:P\.127:|R\.122$|P\.123[ab]$|P\.124a$)/.test(qcvn)) return 0;
  if (/^(?:P\.102|W\.208|R\.303|P\.130|R\.301)$/.test(qcvn)) return 1;
  return 2;
}

/**
 * Snap Mapillary detections to the nearest carriageway kerb in `sp` in O(N), obeying OSM priority
 * (OSM src 0 / 3 wins within dedupeOsmM) and replacing inferred signs (src 1 / 2) within replaceInferredM.
 */
export function placeSigns(candidates, sp, existingSpots = [], {
  dedupeOsmM = 10,
  replaceInferredM = 12,
  kerbDist = 12,
  selfDedupeM = 6.0,
  minPostM = 4.0,
} = {}) {
  const ok = (x, y) => sp.clear(x, y) >= 0.3 && !sp.hit(x, y, 0.35) && !sp.wet(x, y);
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
    const model = (info && signModel(info)) || ARCH_MODEL[c.arch] || null;
    if (!model) continue;

    const n = sp.road.nearest(c.x, c.y, kerbDist + 10);
    if (!n || n.d - n.hw > kerbDist) continue;
    const r = n.row;
    const L = Math.hypot(r[n.i + 2] - r[n.i], r[n.i + 3] - r[n.i + 1]) || 1;
    const dx = (r[n.i + 2] - r[n.i]) / L;
    const dy = (r[n.i + 3] - r[n.i + 1]) / L;
    const fx = r[n.i] + (r[n.i + 2] - r[n.i]) * n.t;
    const fy = r[n.i + 1] + (r[n.i + 3] - r[n.i + 1]) * n.t;
    const s = (c.x - fx) * dy - (c.y - fy) * dx >= 0 ? 1 : -1;

    let qx = null, qy = null;
    for (const k of [KERB, KERB + 0.6, KERB - 0.5]) {
      const o = s * (n.hw + k);
      const tx = fx + dy * o;
      const ty = fy - dx * o;
      if (ok(tx, ty)) {
        qx = tx;
        qy = ty;
        break;
      }
    }
    if (qx == null) continue;

    if (gridAny(osmGrid, qx, qy, dedupeOsmM)) continue;

    const face = info ? signFace(info) : null;
    if (minPostM > 0 && gridAny(spotGrid, qx, qy, minPostM)) continue;
    if (selfDedupeM > minPostM && gridAny(spotGrid, qx, qy, selfDedupeM, (p) => p.model === model && p.face === face)) {
      continue;
    }

    const nx = s > 0 ? -dx : dx;
    const ny = s > 0 ? -dy : dy;
    const spot = {
      kind: "sign",
      model,
      x: qx,
      y: qy,
      yaw: yawOf(nx, ny),
      face,
      code: info?.code || null,
      src: 4,
      mapillary: true,
    };
    spots.push(spot);
    gridAdd(spotGrid, spot);
  }

  const dropIndices = new Set();
  if (spots.length) {
    existingSpots.forEach((ex, idx) => {
      if (ex.kind === "sign" && (ex.src === 1 || ex.src === 2) && gridAny(spotGrid, ex.x, ex.y, replaceInferredM)) {
        dropIndices.add(idx);
      }
    });
  }
  return { spots, dropIndices };
}

/** Mapillary signs inside scene square C (origin {lon, lat}, half_m). */
export function mapillarySceneSpots(layer, C, sp, existingSpots = [], opts = {}) {
  const origin = C?.origin || (Number.isFinite(C?.lon) && Number.isFinite(C?.lat) ? C : null);
  if (!layer?.features?.length || !origin || !sp?.road) return { spots: [], dropIndices: new Set() };
  const half = C?.half_m ?? Infinity;
  const ky = (EARTH_KM * 1000 * Math.PI) / 180;
  const kx = ky * Math.cos((origin.lat * Math.PI) / 180);
  const cands = [];
  const dlat = Number.isFinite(half) ? (half + 50) / ky : 90;
  const dlon = Number.isFinite(half) ? (half + 50) / kx : 180;

  for (const f of layer.features) {
    if (Math.abs(f.lon - origin.lon) > dlon || Math.abs(f.lat - origin.lat) > dlat) continue;
    const x = (f.lon - origin.lon) * kx;
    const y = (f.lat - origin.lat) * ky;
    if (Math.abs(x) > half || Math.abs(y) > half) continue;
    cands.push({ x, y, qcvn: f.qcvn, arch: f.arch });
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
    cands.push({ x, y, qcvn: r.qcvn, arch: r.arch });
  }
  return placeSigns(cands, sp, existingSpots, opts);
}
