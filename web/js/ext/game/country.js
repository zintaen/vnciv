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
import { openArchive, gunzip } from "../h3/pmtiles.js";
import { segDist } from "../../core/space.js";

export const M_PER_UNIT = 200; // metres per atlas map unit (world.json km_per_unit 0.2)
const WORLD = 16384, LEVELS = [5, 7, 9], MAX_TILES = 96;
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;
let env = null; // {fetch, base, search, host, load?}: tests pass their own with configure()
let man = null, arc = null, arcUrl = null;
const cache = new Map(); // "z/x/y" → Promise<tile | null>, least recently used first

const E = () => env || { fetch: (...a) => fetch(...a), base: document.baseURI, search: location.search, host: location.hostname };
const url = (p) => new URL(p, E().base).href;
export const side = (z) => WORLD / 2 ** z;

/** Tests (or a non-browser host) set fetch/base/search/host, or `load(z, x, y) → ArrayBuffer (gzip) | null`. */
export function configure(o) { env = o; man = null; arc = null; arcUrl = null; rides = null; cache.clear(); nLines.clear(); }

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
export function archiveUrl(m) {
  const q = new URLSearchParams(E().search || "").get("country_tiles");
  return q === "r2" || (!LOCAL.test(E().host || "") && q !== "dev") ? m.archive.url : url(m.archive.dev_url);
}

async function read(offset, length) {
  const r = await E().fetch(arcUrl, { headers: { Range: `bytes=${offset}-${offset + length - 1}` } });
  if (r.status !== 206) { r.body?.cancel?.(); throw new Error(`range request: HTTP ${r.status}`); } // never the whole archive
  return r.arrayBuffer();
}

async function rawTile(z, x, y) {
  if (E().load) return E().load(z, x, y);
  const m = await loadManifest();
  const u = archiveUrl(m);
  if (!arc || arcUrl !== u) {
    arcUrl = u;
    arc = openArchive(read);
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
  return { z, x, y, G, side: side(z), h, cls, lines, houses, meta };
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

/** → Promise<tile | null>: the archive's tile, else one cut from the nearest ancestor, else null (open sea: water at 0 m). */
export function getTile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (cache.has(key)) { const p = cache.get(key); cache.delete(key); cache.set(key, p); return p; }
  const p = (async () => {
    const g = await rawTile(z, x, y);
    if (g) { const t = decodeTile(await gunzip(g)); if (t.houses.x.length) t.houses = clearHouses(t, await rideWays(), await neighbourLines(t)); return t; }
    if (z <= LEVELS[0]) return null;
    const up = await getTile(z - 2, x >> 2, y >> 2);
    return up && childOf(up, z, x, y);
  })();
  p.catch(() => cache.delete(key)); // offline now: ask again next time
  cache.set(key, p);
  while (cache.size > MAX_TILES) cache.delete(cache.keys().next().value);
  return p;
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
      nLines.set(key, rawTile(9, t.x + dx, t.y + dy).then(async (g) => (g ? edgeLines(await gunzip(g), p) : [])).catch(() => { nLines.delete(key); return []; }));
      while (nLines.size > MAX_TILES * 2) nLines.delete(nLines.keys().next().value);
    }
    out.push({ dx, dy, lines: await nLines.get(key) });
  }
  return out;
}

/** The drawn road / rail segments (no tunnels) of an encoded tile (decodeTile's layout) reaching within p tile units of
 *  its border, one line each, read in place: a neighbour's heights, classes, houses and points are never decoded (the
 *  phone's heap while the country streams in). */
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

/** The road and rail travel legs (travel.json) as ways [half-width m, path (map units)…]: a cruise road strip 9 m,
 *  a rail bed 5 m (stream.roadMesh, ride.js). Cached; none when travel.json cannot be read. */
let rides = null;
export function rideWays() {
  rides ??= E().fetch(url("data/game/travel.json")).then((r) => (r.ok ? r.json() : { legs: [] }))
    .then((j) => (j.legs || []).filter((l) => l.mode === "rail" || l.mode === "road").map((l) => [l.mode === "rail" ? 2.5 : 4.5, ...l.path]))
    .catch(() => { rides = null; return []; });
  return rides;
}

/** A z9 tile's houses less those whose footprint (a circle of size·√½ m) touches a drawn way: the tile's roads
 *  ([14, 10, 8] m by attr, stream.js LINE) and rails (4.5 m), tunnels excepted, and the ride ways `ways`
 *  ([half-width m, path map units…]). Houses are one OSM / Microsoft building per 25 m square; the drawn ways are wider
 *  than the mapped roads, so a roadside house would stand on the strip. nbrs: the neighbour tiles' lines [{dx, dy, lines}]
 *  (neighbourLines). → houses {x, y, size, angle} (a filtered copy). */
export function clearHouses(t, ways = [], nbrs = []) {
  const q = (t.side / 65535) * M_PER_UNIT, s = t.side, x0 = t.x * s, y0 = t.y * s, pad = 40 / M_PER_UNIT, S = 65535 * q;
  const h = t.houses, n = h.x.length;
  if (!n) return h;
  // the houses in a grid of CELL m (typed arrays, counting sort); each drawn segment then visits the houses near it
  // (no array per segment: a tile has tens of thousands of them, the phone's heap)
  const CELL = 256, G = Math.ceil(S / CELL) + 1, cell = (v) => Math.max(0, Math.min(G - 1, Math.floor(v / CELL)));
  const X = new Float64Array(n), Y = new Float64Array(n), R = new Float64Array(n), at = new Int32Array(G * G + 1), order = new Int32Array(n), drop = new Uint8Array(n);
  let maxR = 0;
  for (let k = 0; k < n; k++) { X[k] = h.x[k] * q; Y[k] = h.y[k] * q; R[k] = h.size[k] * Math.SQRT1_2; maxR = Math.max(maxR, R[k]); at[cell(Y[k]) * G + cell(X[k]) + 1]++; }
  for (let c = 0; c < G * G; c++) at[c + 1] += at[c];
  { const fill = at.slice(0, G * G); for (let k = 0; k < n; k++) order[fill[cell(Y[k]) * G + cell(X[k])]++] = k; }
  let dropped = 0;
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
  if (!dropped) return h;
  const pick = (a) => { const o = new a.constructor(n - dropped); for (let k = 0, i = 0; k < n; k++) if (!drop[k]) o[i++] = a[k]; return o; };
  return { x: pick(h.x), y: pick(h.y), size: pick(h.size), angle: pick(h.angle) };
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
  const G = t.G, c = G / t.side;
  const fx = Math.min(Math.max((px - t.x * t.side) * c, 0), G - 1e-6), fy = Math.min(Math.max((py - t.y * t.side) * c, 0), G - 1e-6);
  const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, P = G + 1, h = t.h;
  return (h[j * P + i] * (1 - u) * (1 - v) + h[j * P + i + 1] * u * (1 - v) + h[(j + 1) * P + i] * (1 - u) * v + h[(j + 1) * P + i + 1] * u * v) / 10;
}

const hex = (s) => [1, 3, 5].map((k) => parseInt(s.slice(k, k + 2), 16) / 255);
// trees per 100 m cell by class (procedural decoration from the land use, not data): see DATA_CONTRACTS
export const TREES_PER_CELL = { 2: 0.15, 3: 0.5, 4: 3, 5: 1.5, 6: 0.3, 7: 0.6, 8: 0.2, 11: 0.4, 12: 3, 15: 0.2 };
export const TREE = { broadleaf: 0, pine: 1, mangrove: 2, bush: 3 };
const hash = (a, b, c, d) => { // 32-bit integer hash → [0, 1)
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(c + 0x165667b1, 0x27d4eb2f) ^ d;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
};

/**
 * Render-ready buffers of one tile in local metres around `origin` (map units): X = (x − origin.x) × 200 (east),
 * Y = (origin.y − y) × 200 (north, as logic.toLocal), Z = height (m, up). Options: palette ({class id: "#rrggbb"},
 * default the manifest's), skirt (m, default 40: a downward rim hiding cracks between levels), trees (default: z9
 * only), treeDensity (× TREES_PER_CELL), roadLift (m, default 0.6).
 * → {key, z, x, y, cls, mesh: {positions, normals, colors (Float32Array), indices (Uint32Array)}, trees (Float32Array:
 * X, Y, Z, scale, kind per tree), houses (Float32Array: X, Y, Z, size m, angle rad from north, clockwise), lines
 * [{kind, attr, flags, pts (Float32Array X, Y, Z)}], points [{kind, name, X, Y, Z}]}.
 */
export function buildTile(t, origin, { palette, skirt = 40, trees = t.z === 9, houses: withHouses = true, treeDensity = 1, roadLift = 0.6 } = {}) {
  const G = t.G, P = G + 1, s = t.side, step = s / G, M = M_PER_UNIT, x0 = t.x * s, y0 = t.y * s;
  const LX = (mx) => (mx - origin.x) * M, LY = (my) => (origin.y - my) * M;
  const pal = [];
  for (let k = 0; k < 16; k++) pal.push(hex(palette?.[k] || "#b0a98f"));
  const nv = P * P, ns = 4 * G; // grid + skirt vertices
  const positions = new Float32Array((nv + ns) * 3), normals = new Float32Array((nv + ns) * 3), colors = new Float32Array((nv + ns) * 3);
  for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) {
    const k = j * P + i, o = 3 * k;
    positions[o] = LX(x0 + i * step); positions[o + 1] = LY(y0 + j * step); positions[o + 2] = t.h[k] / 10;
    let r = 0, g = 0, b = 0, n = 0; // vertex colour = mean of the (up to 4) cells touching it (no arrays per vertex: tiles stream while moving)
    for (let cj = j - 1; cj <= j; cj++) for (let ci = i - 1; ci <= i; ci++) {
      if (ci < 0 || cj < 0 || ci >= G || cj >= G) continue;
      const c = pal[t.cls[cj * G + ci]]; r += c[0]; g += c[1]; b += c[2]; n++;
    }
    colors[o] = r / n; colors[o + 1] = g / n; colors[o + 2] = b / n;
    const hl = t.h[j * P + Math.max(i - 1, 0)], hr = t.h[j * P + Math.min(i + 1, G)];
    const hu = t.h[Math.max(j - 1, 0) * P + i], hd = t.h[Math.min(j + 1, G) * P + i];
    const dx = (hr - hl) / 10 / ((Math.min(i + 1, G) - Math.max(i - 1, 0)) * step * M), dy = (hu - hd) / 10 / ((Math.min(j + 1, G) - Math.max(j - 1, 0)) * step * M);
    const L = Math.sqrt(dx * dx + dy * dy + 1); normals[o] = -dx / L; normals[o + 1] = -dy / L; normals[o + 2] = 1 / L;
  }
  const idx = new Uint32Array(6 * G * G + 6 * ns);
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
  ring.forEach((k, n) => {
    const o = 3 * (nv + n);
    positions[o] = positions[3 * k]; positions[o + 1] = positions[3 * k + 1]; positions[o + 2] = positions[3 * k + 2] - skirt;
    for (let q = 0; q < 3; q++) { colors[o + q] = colors[3 * k + q]; normals[o + q] = normals[3 * k + q]; }
    const k2 = ring[(n + 1) % ns], m1 = nv + n, m2 = nv + (n + 1) % ns;
    idx[ni++] = k; idx[ni++] = m1; idx[ni++] = k2; idx[ni++] = k2; idx[ni++] = m1; idx[ni++] = m2;
  });

  const at = (mx, my) => tileHeight(t, mx, my);
  const q = s / 65535;
  const treesOut = [];
  if (trees) {
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const c = t.cls[j * G + i], dens = (TREES_PER_CELL[c] || 0) * treeDensity * (step * 5) ** 2; // per 100 m cell
      let n = Math.floor(dens) + (hash(t.x * G + i, t.y * G + j, t.z, 1) < dens % 1 ? 1 : 0);
      for (let k = 0; k < n; k++) {
        const mx = x0 + (i + hash(i, j, k, t.x ^ 2)) * step, my = y0 + (j + hash(i, j, k, t.y ^ 3)) * step, z = at(mx, my);
        const kind = c === 12 ? TREE.mangrove : c === 5 ? TREE.bush : c === 4 && z >= 1600 ? TREE.pine : TREE.broadleaf;
        treesOut.push(LX(mx), LY(my), z, 0.8 + 0.5 * hash(k, i, j, t.z), kind);
      }
    }
  }
  const hs = t.houses, nh = withHouses ? hs.x.length : 0, houses = new Float32Array(nh * 5);
  for (let k = 0; k < nh; k++) {
    const mx = x0 + hs.x[k] * q, my = y0 + hs.y[k] * q;
    houses[5 * k] = LX(mx); houses[5 * k + 1] = LY(my); houses[5 * k + 2] = at(mx, my); houses[5 * k + 3] = hs.size[k]; houses[5 * k + 4] = (hs.angle[k] * Math.PI) / 256;
  }
  const lines = t.lines.map((l) => {
    const n = l.xy.length / 2, pts = new Float32Array(3 * n), lift = l.kind === 1 || l.kind === 2 ? roadLift : 0;
    for (let k = 0; k < n; k++) {
      const mx = x0 + l.xy[2 * k] * q, my = y0 + l.xy[2 * k + 1] * q;
      pts[3 * k] = LX(mx); pts[3 * k + 1] = LY(my); pts[3 * k + 2] = Math.max(at(mx, my), 0) + lift;
    }
    return { kind: l.kind, attr: l.attr, flags: l.flags, pts };
  });
  const points = (t.meta.points || []).map(([kind, name, mx, my]) => ({ kind, name, X: LX(mx), Y: LY(my), Z: at(mx, my) }));
  return { key: `${t.z}/${t.x}/${t.y}`, z: t.z, x: t.x, y: t.y, cls: t.cls, mesh: { positions, normals, colors, indices: idx },
    trees: new Float32Array(treesOut), houses, lines, points };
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
