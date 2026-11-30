// C14 street detail (pure: no DOM, no three.js; node-tested by detail.test.mjs): the street tiles of
// web/data/game/streets.json (pipeline/build/game_streets.py: a mini scene per z12 tile, 800 m, in local metres from
// the tile's centre, frame = the country layer's map units × 200) read by range from their PMTiles archive, and each
// turned into its ground plan with the scenes' own code: the roads fitted between the mapped buildings and the ML
// footprints that clash dropped (world/streets.js fitScene), the clearance space (core/space.js), street furniture
// (world/place.js furniture) and trees from the country layer's land use, every one off carriageways, buildings and
// water. What the tile sends as context (its neighbours' buildings near the edge, roads and water beyond it) takes
// part in the fit and the checks, never in what is drawn.
import { openArchive, gunzip } from "../../h3/pmtiles.js";
import { fitScene } from "../world/streets.js";
import { furniture } from "../world/place.js";
import { createSpace, widthOf, lanesOn, rowEdges } from "../../../core/space.js";
import { decodeRoads } from "../../../core/roads.js";
import { rng, hashStr } from "../../../core/util.js";

export const M_PER_UNIT = 200;
const WORLD = 16384, LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/, MAX_TILES = 40;
let env = null, man = null, arc = null, arcUrl = null;
const cache = new Map(); // "x/y" → Promise<tile json | null>, least recently used first
const E = () => env || { fetch: (...a) => fetch(...a), base: document.baseURI, search: location.search, host: location.hostname };
const url = (p) => new URL(p, E().base).href;

/** Tests (or node tools) set {fetch, base, search, host} or {load(x, y) → tile json | null}. */
export function configure(o) { env = o; man = null; arc = null; arcUrl = null; cache.clear(); }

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
export function archiveUrl(m) {
  const q = new URLSearchParams(E().search || "").get("country_tiles");
  return q === "r2" || (!LOCAL.test(E().host || "") && q !== "dev") ? m.archive.url : url(m.archive.dev_url);
}
async function read(offset, length) {
  const r = await E().fetch(arcUrl, { headers: { Range: `bytes=${offset}-${offset + length - 1}` } });
  if (r.status !== 206) { r.body?.cancel?.(); throw new Error(`range request: HTTP ${r.status}`); }
  return r.arrayBuffer();
}

/** The tile x, y (z = the manifest's) as its JSON, or null (no streets or buildings there). Cached. */
export function getTile(x, y) {
  const key = `${x}/${y}`;
  if (cache.has(key)) { const p = cache.get(key); cache.delete(key); cache.set(key, p); return p; }
  const p = (async () => {
    if (E().load) return E().load(x, y);
    const m = await loadManifest(), u = archiveUrl(m);
    if (!arc || arcUrl !== u) { arcUrl = u; arc = openArchive(read); arc.header().catch(() => { arc = null; }); }
    const g = await arc.tile(m.tiling.z, x, y);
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

/** The scene square seen from a tile: hole {h (the square's half, m), m: [a, b, c, d, e, f] (tile metres → scene
 *  metres: sx = a x + b y + e, sy = c x + d y + f), ends?: [[sx, sy, cls]] (the scene's road ends on its edge)} →
 *  {h, f(x, y), g(sx, sy) (the inverse), inside(x, y), ends}. */
export function holeOf(hole) {
  if (!hole) return null;
  const [a, b, c, d, e, f] = hole.m, det = a * d - b * c, h = hole.h;
  const F = (x, y) => [a * x + b * y + e, c * x + d * y + f];
  const G = (X, Y) => { const u = X - e, v = Y - f; return [(d * u - b * v) / det, (-c * u + a * v) / det]; };
  return { h, f: F, g: G, ends: hole.ends || [], inside: (x, y) => { const [X, Y] = F(x, y); return Math.abs(X) < h && Math.abs(Y) < h; } };
}

/** Liang–Barsky: rows [cls, x0, y0, …] (their w / room kept) → the pieces inside the box [x0, y0, x1, y1] and outside
 *  the hole (holeOf: the scene square, turned by the grid convergence: a segment's parameter is the same in both
 *  frames). Pieces ending on the square's edge within STITCH m of a scene road end of their class are moved onto it,
 *  so the two meet exactly (stitch: {n, max} m moved). */
export const STITCH = 6;
export function clipRows(rows, box, hole = null, stitch = { n: 0, max: 0 }) {
  const out = [], H = hole && (hole.f ? hole : holeOf(hole));
  const seg = (ax, ay, bx, by, [x0, y0, x1, y1]) => {
    let t0 = 0, t1 = 1;
    const dx = bx - ax, dy = by - ay;
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
      if (p === 0) { if (q < 0) return null; continue; }
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    }
    return t0 < t1 ? [t0, t1] : null;
  };
  const sq = H && [-H.h, -H.h, H.h, H.h];
  for (const row of rows) {
    let cur = null;
    const flush = () => { if (cur && cur.length >= 5) out.push(cur); cur = null; };
    const put = (x, y) => {
      if (!cur) { cur = [row[0], x, y]; if (row.w != null) cur.w = row.w; if (row.room != null) cur.room = row.room; if (row.ln) cur.ln = row.ln; return; }
      if (cur.at(-2) !== x || cur.at(-1) !== y) cur.push(x, y);
    };
    for (let i = 1; i + 3 < row.length; i += 2) {
      const ax = row[i], ay = row[i + 1], bx = row[i + 2], by = row[i + 3], r = seg(ax, ay, bx, by, box);
      if (!r) { flush(); continue; }
      // the part in the box, less the hole (at most two parts)
      const parts = [];
      if (!H) parts.push(r);
      else {
        const [sax, say] = H.f(ax, ay), [sbx, sby] = H.f(bx, by), h = seg(sax, say, sbx, sby, sq);
        if (!h || h[1] <= r[0] || h[0] >= r[1]) parts.push(r);
        else { if (h[0] > r[0]) parts.push([r[0], h[0]]); if (h[1] < r[1]) parts.push([h[1], r[1]]); }
      }
      parts.forEach(([t0, t1], k) => {
        if (k || t0 > 0) flush();
        put(ax + (bx - ax) * t0, ay + (by - ay) * t0); put(ax + (bx - ax) * t1, ay + (by - ay) * t1);
        if (t1 < 1) flush();
      });
    }
    flush();
  }
  if (H?.ends.length) { // stitch the ends on the square's edge: pairs of the class, nearest first, each end once
    const pairs = [];
    for (const r of out) for (const i of [1, r.length - 2]) {
      const [X, Y] = H.f(r[i], r[i + 1]);
      if (Math.abs(Math.max(Math.abs(X), Math.abs(Y)) - H.h) > 0.01) continue;
      H.ends.forEach((e, k) => { const dd = Math.hypot(e[0] - X, e[1] - Y); if (e[2] === r[0] && dd < STITCH) pairs.push([dd, r, i, k]); });
    }
    pairs.sort((a, b) => a[0] - b[0]);
    const usedE = new Set(), usedP = new Set();
    for (const [dd, r, i, k] of pairs) {
      const pk = `${out.indexOf(r)}:${i}`;
      if (usedE.has(k) || usedP.has(pk)) continue;
      usedE.add(k); usedP.add(pk);
      [r[i], r[i + 1]] = H.g(H.ends[k][0], H.ends[k][1]);
      stitch.n++; stitch.max = Math.max(stitch.max, dd);
    }
  }
  return out;
}

const mid = (r) => { let x = 0, y = 0, n = 0; for (let i = 2; i + 1 < r.length; i += 2) { x += r[i]; y += r[i + 1]; n++; } return [x / n, y / n]; };

// trees per 100 m cell by the country layer's land-use class (country.js TREES_PER_CELL: procedural decoration, not
// data); here only where the ground plan leaves room (≥ 1.5 m off a carriageway and a track, out of buildings, 2 m off water)
export const TREES = { 2: 0.15, 3: 0.5, 4: 3, 5: 1.5, 6: 0.3, 7: 0.6, 8: 0.2, 11: 0.4, 12: 3, 15: 0.2 };
// divworld: the regional life's slots per 100 m cell by land-use class ([how many tries, radius m]: crop plots, forest
// stands, ponds, herds; illustrative density): placed here with the tile's own checks, their kinds picked by the
// catalog at draw time (countrydraw.js streetLife: the country layer's stand and life rules, the region, month, stage)
export const LIFE = { 2: [8, 8], 3: [6, 6], 4: [12, 8], 5: [6, 6], 6: [5, 6], 9: [3, 6], 11: [6, 6], 12: [8, 6], 13: [4, 6], 15: [3, 5] };
const h01 = (a, b, c) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(c + 0x165667b1, 0x27d4eb2f); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h ^= h >>> 13; return (h >>> 0) / 4294967296; };

/**
 * A tile's ground plan: T (the tile JSON), opts {hole (holeOf's input: the scene square shown now, the diorama draws
 * there; its road ends on the edge, which the tile's roads meet), clsAt(x, y) → land-use class at local metres (the country layer's z9 grid) or null, phone}.
 * → {T, half, roads (the fitted pieces drawn: inside the tile, outside the hole), buildings, ms (the footprints
 * drawn), space (core/space over everything the tile knows: the checks), furniture {trees, poles, lamps}, trees
 * [[x, y, kind 0 broadleaf | 1 tall | 2 round]], look (the tile's look rows), core (its road graph doc), stats}.
 */
export function plan(T, { hole: hole0 = null, clsAt = null, phone = false } = {}) {
  const hole = holeOf(hole0), inBox = (_, x, y) => !!hole && hole.inside(x, y), stitch = { n: 0, max: 0 };
  const H = T.half_m, ms0 = T.buildings_ms || [], [nb, nm] = T.ctx || [(T.buildings || []).length, ms0.length];
  // the ML footprints in one order on every tile (by their first vertex in the shared frame): two tiles weigh a clash
  // between one's own and the other's the same way, so never both are kept
  const gx = (T.map?.x || 0) * M_PER_UNIT, gy = -(T.map?.y || 0) * M_PER_UNIT, gk = (r) => Math.round((r[3] + gy) * 10) * 1e9 + Math.round((r[2] + gx) * 10);
  const C = { half_m: H, roads: T.roads || [], buildings: T.buildings || [], buildings_ms: ms0.slice().sort((a, b) => gk(a) - gk(b)), water: T.water || [], land: T.land || [], holes: true, rivers: T.rivers || [], rail: T.rail || [] };
  const fit = fitScene(C);
  const space = createSpace({ ...C, buildings: fit.buildings, buildings_ms: fit.buildings_ms }, { roads: fit.roads });
  const own = new Set(ms0.slice(0, nm));
  const keep = (r) => { const [x, y] = mid(r); return Math.abs(x) <= H && Math.abs(y) <= H && !inBox(hole, x, y); };
  const buildings = fit.buildings.slice(0, nb).filter(keep), ms = fit.buildings_ms.filter((r) => own.has(r) && keep(r));
  // lanes for the markings (geom.js markings) from the tile's own core edges; the widths stay the class's: a road's
  // context copy in the next tile has no edge there, and both tiles must fit it alike
  let edges = null;
  if (T.core?.ways) try { edges = rowEdges(C.roads, decodeRoads(T.core).edges); } catch { /* an older tile: class rules */ }
  for (const r of fit.roads) if (r[0] <= 3) r.ln = lanesOn(edges?.get(r.src), r[0], widthOf(r));
  const box = [-H, -H, H, H], roads = clipRows(fit.roads, box, hole, stitch);
  const seed = hashStr(`st:${T.z}/${T.x}/${T.y}`);
  const fu = furniture({ half_m: H }, roads, space, rng(seed), phone), out = (p) => !inBox(hole, p[0], p[1]);
  const fur = { trees: fu.trees.filter(out), poles: fu.poles.filter(out), lamps: fu.lamps.filter(out) };
  const trees = [], life = [];
  if (clsAt) for (let j = 0; j < (2 * H) / 100; j++) for (let i = 0; i < (2 * H) / 100; i++) {
    const x0 = -H + i * 100, y0 = H - (j + 1) * 100, c = clsAt(x0 + 50, y0 + 50), d = (TREES[c] || 0) * (phone ? 0.5 : 1);
    if (!d) continue;
    const n = Math.floor(d) + (h01(T.x * 8 + i, T.y * 8 + j, 1) < d % 1 ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const x = x0 + h01(i, j, k * 2 + seed) * 100, y = y0 + h01(j, i, k * 2 + 1 + seed) * 100;
      if (inBox(hole, x, y) || space.clear(x, y) < 1.5 || space.hit(x, y, 1.5) || space.rail(x, y) < 1.5 || [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].some(([a, b]) => space.wet(x + a, y + b))) continue; // (2 m off the water: a shore one tile clips a little differently from the next)
      trees.push([x, y, c === 4 || c === 12 ? 2 : k % 3 === 0 ? 1 : 0]);
    }
    const L = LIFE[c];
    if (L) for (let k = 0, n = Math.round(L[0] * (phone ? 0.25 : 1)); k < n; k++) { // (the regional life's slots: clear of everything by their radius)
      const r = L[1], x = x0 + r + h01(i, j, k * 2 + 77 + seed) * (100 - 2 * r), y = y0 + r + h01(j, i, k * 2 + 78 + seed) * (100 - 2 * r);
      if (Math.max(Math.abs(x), Math.abs(y)) > H - r - 30 || inBox(hole, x, y) || space.clear(x, y) < r + 3.5 || space.hit(x, y, r + 1) || space.rail(x, y) < r + 3 || [[0, 0], [r + 2, 0], [-r - 2, 0], [0, r + 2], [0, -r - 2]].some(([a, b]) => space.wet(x + a, y + b))) continue;
      life.push(x, y, c, k, r); // (flat: x, y, class, slot, radius per slot)
    }
  }
  return { T, half: H, roads, buildings, ms, space, fitted: fit.roads, all: fit.buildings.concat(fit.buildings_ms), furniture: fur, trees, life: Float32Array.from(life), look: T.look || null, core: T.core || null,
    stitch, stats: { roads: roads.length, km: roads.reduce((s, r) => { let L = 0; for (let i = 1; i + 3 < r.length; i += 2) L += Math.hypot(r[i + 2] - r[i], r[i + 3] - r[i + 1]); return s + L / 1000; }, 0), buildings: buildings.length, ms: ms.length, trees: trees.length + fur.trees.length, poles: fur.poles.length, lamps: fur.lamps.length } };
}

/** Width (m) a fitted piece is drawn at (core/space.js widthOf: the fitted w, else the class width). */
export { widthOf };
/** A core doc through f(x, y) → [x, y] (a tile's graph in the frame the player drives in); a number pair = a shift. */
export function shiftDoc(doc, f, dy) {
  if (typeof f === "number") { const dx = f; f = (x, y) => [x + dx, y + dy]; }
  const r = (v) => Math.round(v * 10) / 10, nodes = doc.nodes.slice(), edges = doc.edges.map((e) => e.slice());
  for (let i = 0; i + 1 < nodes.length; i += 2) { const [x, y] = f(nodes[i], nodes[i + 1]); nodes[i] = r(x); nodes[i + 1] = r(y); }
  for (const e of edges) for (let i = 3; i + 1 < e.length; i += 2) { const [x, y] = f(e[i], e[i + 1]); e[i] = r(x); e[i + 1] = r(y); }
  return { ...doc, nodes, edges, signs: [], plates: [] };
}

/** A plan as a worker posts it (structured clone keeps no array properties: the pieces' widths go apart). */
export function packPlan(p) {
  return { T: { z: p.T.z, x: p.T.x, y: p.T.y, half_m: p.T.half_m, map: p.T.map }, half: p.half, roads: p.roads, w: p.roads.map((r) => r.w ?? null), ln: p.roads.map((r) => r.ln ?? null),
    buildings: p.buildings, ms: p.ms, all: p.all, furniture: p.furniture, trees: p.trees, life: p.life, look: p.look, core: p.core, stats: p.stats, stitch: p.stitch };
}
/** One tile planned from a message {x, y, hole, cls (land-use classes of its 100 m cells, rows from the north), phone}
 *  → packPlan(…) or null (no tile there): the worker's job, or the main thread's when there is no worker. */
export async function planTile(m) {
  const T = await getTile(m.x, m.y);
  if (!T) return null;
  const H = T.half_m, N = (2 * H) / 100, cls = m.cls;
  return packPlan(plan(T, { hole: m.hole, phone: m.phone, clsAt: cls ? (x, y) => cls[Math.floor((H - y) / 100) * N + Math.floor((x + H) / 100)] ?? null : null }));
}
/** packPlan's inverse (no space: hitGrid makes the collision grid when it is first asked). */
export function unpackPlan(o) { o.roads.forEach((r, i) => { if (o.w[i] != null) r.w = o.w[i]; if (o.ln?.[i]) r.ln = o.ln[i]; }); return o; }
