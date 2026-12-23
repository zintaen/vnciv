// Role-play mode: plain-array geometry for the city diorama (positions, colours, indices), no WebGL, so node can test
// it (game.test.mjs). Coordinates in: local metres, x east, y north. Out: three.js space, x east, y up, z = -north.
import { ShapeUtils, Vector2 } from "../../vendor/three/three.core.js";
import { heightOf, ringArea, heightAt, obb, styleOf, pathOf, along, lookKey, lookStyle, lookRoof } from "./logic.js";
import { makeRoof } from "./roofs.js";
import { free } from "../../core/util.js";
import { ROAD_W, PAVE, ribbonCorners, bridgeRibbonCorners } from "../../core/space.js";

export const hex3 = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
// G1 "sa bàn tí hon": warm paints for nhà ống fronts (lime washes, pastel paints), plaster for sides, concrete and glass
// as buildings rise (an original palette, not taken from a photo or a game)
const P = (a) => a.map(hex3);
// G1.5: livelier fronts (lime yellow, ochre, mint, sky, pink, peach, turquoise), warm mid-rises, tinted glass
const PAINT = {
  tube: P(["#e5cfa0", "#dfbe74", "#d9ae8e", "#c4d1b6", "#e4d8be", "#b4cad0", "#dbafa2", "#d2c0cc", "#e4ca72", "#c0cda2", "#dcb98a", "#e6dfcf",
    "#dbb356", "#d29d52", "#aac5ad", "#a4bccf", "#d79e92", "#d4987c", "#92bfb6", "#dfb586", "#c1cf94", "#cbbda6"]),
  house: P(["#e4d4b2", "#dfc396", "#d7bfa2", "#e4dcc8", "#c4d2c0", "#dfc7a8", "#deb976", "#d7b39e", "#bed2b4"]),
  hall: P(["#dcd5c6", "#cdd2cc", "#e3d6be", "#c5cfd6", "#e7dcc2"]),
  mid: P(["#dcd3c2", "#c5ced2", "#e0d3bc", "#c2cfc6", "#ded6ca", "#e1c89c", "#dabf92", "#c0d5c8", "#e2ccb8", "#b7cde0", "#e0c290", "#cfdab9"]),
  tower: P(["#a9c3d6", "#93b0c6", "#b9ccd6", "#a2bcc0", "#c3d0dc", "#86aec4", "#8fbab4", "#b8a98c", "#9fb8c9"]),
  plain: P(["#e5d9bf", "#dfd0b0", "#e6dcc6", "#ddc59e", "#ccd5c0", "#e2c8ad"]),
};
const ROOF_FLAT = P(["#bab1a2", "#ada598", "#c6bdb0", "#a49c92"]);
const NGOI = P(["#bc522e", "#ae472a", "#c8653c", "#a34c2c"]);
const TON = P(["#3f6f9a", "#a8432f", "#9aa0a3", "#4f7f5a", "#5f86a8"]);
const AWNING = P(["#a8352b", "#2b6f9e", "#2f7046", "#c8742a", "#8a8f94", "#c09a2a"]);
const SIGN = P(["#b0302a", "#e0b828", "#22588f", "#2f8a4c", "#c83a30", "#d8862a", "#1e7a8a", "#e2ded4"]);
const COLONIAL = P(["#e2b750", "#e6c66b", "#e8d8b0", "#eae2d2", "#dfc17c", "#e4ce8e"]); // G1.7: ochre and cream lime washes
const RAIL = P(["#f4f1e8", "#2f3a33", "#e9e2d2", "#3d5a4a", "#7a5a3a"]), LEAF = P(["#4f8a3c", "#5f9a45", "#3f7a34", "#6aa64c"]), BLOOM = P(["#e05a7a", "#f08a3a", "#f4d03f", "#d94f9a"]);
const PLINTH = P(["#989184", "#7d776b"]), SHUTTER = P(["#2d5a42", "#684329"]), BOUG = P(["#d93a7a", "#ea5d40", "#f0a62e"]);
/** Material slots of the building mesh (world.js gives each a material). */
// DETAIL: awnings, signs, balconies, parapets and roof stair heads (drawn in the roof material; world.js draws them near only)
export const MAT = { SHOP: 0, PLAIN: 1, HOUSE: 2, APT: 3, GLASS: 4, ROOF: 5, PITCH: 6, DETAIL: 7 };
const FACADE = { tube: MAT.HOUSE, house: MAT.HOUSE, hall: MAT.PLAIN, mid: MAT.APT, tower: MAT.GLASS, plain: MAT.PLAIN };
const BAY = { tube: 3.2, house: 3.4, hall: 6, mid: 3.4, tower: 3, plain: 5 }; // metres per window bay
const hsh = (k, s) => (Math.imul(k + 1, 2654435761) ^ Math.imul(s + 7, 40503)) >>> 0;

export const NO_KIT = 1e7; // the "kitc" of a vertex no kit house replaces
/** kitc's range (m): stored as normalized int16 (Buf.out, 0.125 m), read back × KITC_M on the GPU (materials.js, gpu.js);
 *  a scene's half is <= 2500 m, NO_KIT lands at the edge. kitq: one value as stored. */
export const KITC_M = 4096;
export const kitq = (v) => Math.max(-32767, Math.min(32767, Math.round((v / KITC_M) * 32767)));
const KITQ_NO = kitq(NO_KIT);
/** A growable typed array (push / length like an Array): the vertex buffers of a scene are built at 4 bytes a value,
 *  not as JS number arrays copied at the end (half the transient heap while a scene is built). */
class Grow {
  constructor(T = Float32Array, cap = 1024) { this.a = new T(Math.max(16, cap)); this.length = 0; }
  _grow(n = 6) {
    let cap = this.a.length * 2;
    while (cap < this.length + n) cap *= 2;
    const b = new this.a.constructor(cap); b.set(this.a); free(this.a); this.a = b;
  }
  push2(p, q) {
    if (this.length + 2 > this.a.length) this._grow(2);
    const a = this.a; a[this.length++] = p; a[this.length++] = q;
    return this.length;
  }
  push3(p, q, r) {
    if (this.length + 3 > this.a.length) this._grow(3);
    const a = this.a; a[this.length++] = p; a[this.length++] = q; a[this.length++] = r;
    return this.length;
  }
  push6(p, q, r, s, t, u) {
    if (this.length + 6 > this.a.length) this._grow(6);
    const a = this.a; a[this.length++] = p; a[this.length++] = q; a[this.length++] = r; a[this.length++] = s; a[this.length++] = t; a[this.length++] = u;
    return this.length;
  }
  push(p, q, r, s, t, u) { // (up to 6 values, never undefined; fixed parameters: no `arguments` object per call)
    if (this.length + 6 > this.a.length) this._grow(6); // (the outgrown one goes now)
    const a = this.a;
    a[this.length++] = p;
    if (q !== undefined) a[this.length++] = q;
    if (r !== undefined) a[this.length++] = r;
    if (s !== undefined) a[this.length++] = s;
    if (t !== undefined) a[this.length++] = t;
    if (u !== undefined) a[this.length++] = u;
    return this.length;
  }
  get v() { return this.a.subarray(0, this.length); }
}
class Buf {
  constructor(uv = false, kit = false, hasIdx = true, cap = 0) {
    this.p = new Grow(Float32Array, cap ? cap * 3 : 1024);
    this.c = new Grow(Float32Array, cap ? cap * 3 : 1024);
    this.i = hasIdx ? new Grow(Uint32Array, cap ? Math.ceil(cap * 1.5) : 1024) : null; // (quads: six indices for four vertices)
    this.uv = uv ? new Grow(Float32Array, cap ? cap * 2 : 1024) : null;
    this.k = kit ? new Grow(Int16Array, cap ? cap * 2 : 1024) : null;
    this._tag = null;
    this._kx = KITQ_NO;
    this._ky = KITQ_NO;
  }
  get tag() { return this._tag; }
  set tag(t) {
    this._tag = t;
    if (t) { this._kx = kitq(t[0]); this._ky = kitq(t[1]); }
    else { this._kx = this._ky = KITQ_NO; }
  }
  get n() { return this.p.length / 3; }
  v(x, y, z, col, u = 0, w = 0) {
    const p = this.p, c = this.c, uv = this.uv, k = this.k;
    const pl = p.length, id = pl / 3;
    if (pl + 3 > p.a.length) p._grow(3);
    if (c.length + 3 > c.a.length) c._grow(3);
    const pa = p.a, ca = c.a;
    pa[pl] = x; pa[pl + 1] = y; pa[pl + 2] = z; p.length = pl + 3;
    const cl = c.length; ca[cl] = col[0]; ca[cl + 1] = col[1]; ca[cl + 2] = col[2]; c.length = cl + 3;
    if (uv) {
      const ul = uv.length;
      if (ul + 2 > uv.a.length) uv._grow(2);
      const ua = uv.a; ua[ul] = u; ua[ul + 1] = w; uv.length = ul + 2;
    }
    if (k) {
      const kl = k.length;
      if (kl + 2 > k.a.length) k._grow(2);
      const ka = k.a; ka[kl] = this._kx; ka[kl + 1] = this._ky; k.length = kl + 2;
    }
    return id;
  }
  reset() {
    this.p.length = 0; this.c.length = 0;
    if (this.i) this.i.length = 0;
    if (this.uv) this.uv.length = 0;
    if (this.k) this.k.length = 0;
    this.tag = null;
  }
  dispose() { free(this.p.a, this.c.a, this.i?.a, this.uv?.a, this.k?.a); }
  out(keep = false, colorView = false, take = false) {
    if (take && !keep) {
      const takeOrSlice = (g) => {
        if (g.length > 0 && g.length >= g.a.length * 0.5) return g.v;
        const s = g.v.slice(); free(g.a); return s;
      };
      const o = { position: takeOrSlice(this.p), color: colorView ? this.c.v : takeOrSlice(this.c) };
      if (colorView) o.colorScratch = true;
      if (this.i) {
        if (this.p.length / 3 > 65535) o.index = takeOrSlice(this.i);
        else { o.index = new Uint16Array(this.i.v); free(this.i.a); }
      }
      if (this.uv) o.uv = takeOrSlice(this.uv);
      if (this.k) o.kitc = takeOrSlice(this.k);
      return o;
    }
    const o = { position: this.p.v.slice(), color: colorView ? this.c.v : this.c.v.slice() };
    if (colorView) o.colorScratch = true;
    if (this.i) o.index = this.p.length / 3 > 65535 ? this.i.v.slice() : new Uint16Array(this.i.v);
    if (this.uv) o.uv = this.uv.v.slice();
    if (this.k) o.kitc = this.k.v.slice();
    if (!keep) this.dispose();
    return o;
  }
}
// scratch (buildings: read by Buf.v at once, so one each per module, not one per wall)
const FLAT = [], FOOT = [0, 0, 0], TOP = [0, 0, 0], TAG = [0, 0];
const _SC0 = [0, 0, 0], _SC1 = [0, 0, 0], _SC2 = [0, 0, 0], _SC3 = [0, 0, 0];
const PTS_POOL = [], CONTOUR_POOL = [];
const getPt = (i) => PTS_POOL[i] || (PTS_POOL[i] = new Vector2());
const getContourPt = (i) => CONTOUR_POOL[i] || (CONTOUR_POOL[i] = new Vector2());
const setCol = (dst, src, k) => { dst[0] = src[0] * k; dst[1] = src[1] * k; dst[2] = src[2] * k; return dst; };
const ring = (row, from) => { const a = []; for (let i = from; i + 1 < row.length; i += 2) a.push(new Vector2(row[i], row[i + 1])); return a; };

/** Nearest-road lookup over road rows [cls, x0, y0, …] (cell 25 m): dist(x, y) → metres to the nearest piece (≤ 60, else 60). */
export function roadIndex(roads, cell = 25) {
  const map = new Map(), key = (i, j) => i * 100003 + j;
  for (const r of roads || []) for (let i = 1; i + 3 < r.length; i += 2) {
    const ax = r[i], ay = r[i + 1], bx = r[i + 2], by = r[i + 3];
    for (let a = Math.floor(Math.min(ax, bx) / cell); a <= Math.floor(Math.max(ax, bx) / cell); a++)
      for (let b = Math.floor(Math.min(ay, by) / cell); b <= Math.floor(Math.max(ay, by) / cell); b++) {
        const k = key(a, b); (map.get(k) || map.set(k, []).get(k)).push(ax, ay, bx, by);
      }
  }
  return function dist(x, y) {
    let best = 3600;
    const i0 = Math.floor(x / cell), j0 = Math.floor(y / cell);
    for (let a = i0 - 1; a <= i0 + 1; a++) for (let b = j0 - 1; b <= j0 + 1; b++) {
      const s = map.get(key(a, b));
      if (!s) continue;
      for (let q = 0; q < s.length; q += 4) {
        const ax = s[q], ay = s[q + 1], dx = s[q + 2] - ax, dy = s[q + 3] - ay, L = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)), ex = ax + dx * t - x, ey = ay + dy * t - y;
        best = Math.min(best, ex * ex + ey * ey);
      }
    }
    return Math.sqrt(best);
  };
}

/**
 * Old fabric (tiled roofs likelier): 60 m cells where at least 12 footprints are small (< 160 m²) and low (≤ 12 m) and
 * they are most of the cell's buildings; or inside a data zone {kind: "old_quarter", ring: [x0, y0, …]} when a city
 * file names one (optional field "zones"). A styling rule, not a heritage map.
 */
export function oldFabric(rows, zones, cell = 60) {
  const n = new Map(), small = new Map(), key = (x, y) => Math.floor(x / cell) * 100003 + Math.floor(y / cell);
  for (const row of rows) {
    if (row.length < 8) continue;
    const k = key(row[2], row[3]);
    n.set(k, (n.get(k) || 0) + 1);
    if (Math.abs(ringArea(row, 2)) < 160 && heightOf(row) <= 12) small.set(k, (small.get(k) || 0) + 1);
  }
  const zs = (zones || []).filter((z) => z?.kind === "old_quarter" && Array.isArray(z.ring) && z.ring.length >= 6);
  return (x, y) => zs.some((z) => inside(z.ring, x, y)) || ((small.get(key(x, y)) || 0) >= 12 && small.get(key(x, y)) >= 0.7 * n.get(key(x, y)));
}

/**
 * Baked ambient occlusion (G1.5): the tallest building per `cell` m over the square, from the footprints (a cell whose
 * centre is inside a footprint takes its height; a footprint smaller than a cell marks the cell of its centre).
 * at(x, y) → metres (0 outside). Used by aoAt for the wall shading baked into vertex colours.
 */
export function heightGrid(rows, half, cell = 3) {
  const n = Math.max(1, Math.ceil((2 * half) / cell)), h = new Uint16Array(n * n);
  const ix = (v) => Math.floor((v + half) / cell);
  for (const row of rows) {
    if (row.length < 8) continue;
    const H = Math.min(65535, Math.round(heightOf(row) * 10));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, cx = 0, cy = 0;
    for (let i = 2; i + 1 < row.length; i += 2) { x0 = Math.min(x0, row[i]); x1 = Math.max(x1, row[i]); y0 = Math.min(y0, row[i + 1]); y1 = Math.max(y1, row[i + 1]); cx += row[i]; cy += row[i + 1]; }
    let hit = false;
    for (let j = Math.max(0, ix(y0)); j <= Math.min(n - 1, ix(y1)); j++) for (let i = Math.max(0, ix(x0)); i <= Math.min(n - 1, ix(x1)); i++) {
      if (inside(row, (i + 0.5) * cell - half, (j + 0.5) * cell - half, 2)) { h[j * n + i] = Math.max(h[j * n + i], H); hit = true; }
    }
    if (!hit) { const m = (row.length - 2) >> 1, i = ix(cx / m), j = ix(cy / m); if (i >= 0 && j >= 0 && i < n && j < n) h[j * n + i] = Math.max(h[j * n + i], H); }
  }
  return { n, cell, half, h, at: (x, y) => { const i = ix(x), j = ix(y); return i < 0 || j < 0 || i >= n || j >= n ? 0 : h[j * n + i] * 0.1; } };
}
const AO_D = [2, 3.5, 6, 9, 14, 21, 30], AO_A = [-0.75, 0, 0.75].map((a) => [Math.cos(a), Math.sin(a)]);
/**
 * Occlusion 0 (open sky) … 1 of a point on a wall z m up, facing (nx, ny) outward: the mean, over three directions in
 * the outward half, of the sine of the highest neighbour's elevation within 30 m (a horizon-based AO, cheap and baked).
 */
export function aoAt(G, x, y, z, nx, ny) {
  let s = 0;
  for (let a = 0; a < AO_A.length; a++) { // (index loops and sqrt: called per wall vertex, an iterator or hypot here was ~40 MB of garbage a scene)
    const c = AO_A[a][0], sn = AO_A[a][1], dx = nx * c - ny * sn, dy = nx * sn + ny * c;
    let m = 0;
    for (let k = 0; k < AO_D.length; k++) { const d = AO_D[k], dh = G.at(x + dx * d, y + dy * d) - z; if (dh > 0) m = Math.max(m, dh / Math.sqrt(dh * dh + d * d)); }
    s += m;
  }
  return s / AO_A.length;
}

/**
 * The buildings of a city: rows [h_dm, src, x0, y0, …] → one indexed mesh with material groups (MAT): facades with
 * uv in window bays and storeys (an 8 × 8 tile atlas, world.js textures), flat or pitched roofs (gable tiles "ngói",
 * single-slope sheet "tôn", hipped), parapets, shop awnings and plain sign boards on nhà ống fronts facing a road.
 * opts: {roads (rows, to find a front) or roadD (a roadIndex), zones or old (an oldFabric), detail (parapets,
 * signs, awnings, balconies), grid (a heightGrid: ambient occlusion baked into the wall colours, G1.5)}.
 * G1.5 detail: balconies with rails and potted plants on nhà ống fronts, a stair head ("tum") on flat tube roofs; every
 * surface is drawn with one winding (the roof material is double-sided) so vertex normals come out right.
 * G1.6 kit houses: a nhà ống (or a narrow mid-rise: < 400 m², ≤ 30 m) with a front 2.6–12 m wide facing a road is also listed in `kit` (the modular facade and roof of the
 * asset kit replace its front wall, front details and roof near the player): {x, y (footprint centre), g, h, ax, ay,
 * bx, by (the front wall, map metres), yaw (the front's outward normal as a three.js yaw), w, d (roof size across and
 * along the front), roof: flat|terrace|ngoi|ton, paint, awning (rgb), k (seed)}; those vertices carry kitc = (x, y)
 * (else NO_KIT) so a shader can drop them where the kit draws the house (world.js).
 * G1.7 kit blocks (`blocks`, unless opts.blocks is false): a glass tower (style "tower": every wall ≥ 3 m), a colonial-era facade (opts.colonial(x, y)
 * true, not a nhà ống or a tower, 7–26 m: the walls facing a road) or a mid-rise shophouse block (style "mid"; for a
 * kit house, its other walls; "office" when its footprint is over 1,500 m², glass like a tower: the walls facing a road, i.e. a road centre line within 18 m of a point 4 m out from the wall's middle):
 * {kind: tower|office|colonial|block, x, y, g, h, walls [ax, ay, bx, by, …] (map metres, counter-clockwise: the outward normal
 * is (dy, -dx)), paint, k}; those walls carry kitc = (x, y) like the kit houses' fronts (the roof stays a box).
 * Returns {position, color, uv, kitc, index, groups [{start, count, mat}], n, tanks [x, y, z, hx, hy, …] (rooftop water
 * tanks; hx, hy = the kit house's centre or NO_KIT), kit, blocks, styles}.
 */
/** shares {roof: p} (the rest of 1 = fallback) and a hash r in 0…99 → the roof. */
export function pickRoof(shares, r, fallback = "flat") {
  let acc = 0;
  for (const k in shares || {}) { acc += shares[k] * 100; if (r < acc) return k; }
  return fallback;
}
/** Allocate reusable geometry scratch buffers for per-tile buildings() calls; release via freeBuildScratch(). */
export function createBuildScratch(withFar = true) {
  return {
    near: { b: new Buf(true, true, false), idx: Array.from({ length: 8 }, () => new Grow(Uint32Array)) },
    far: withFar ? { b: new Buf(true, true, false), idx: Array.from({ length: 8 }, () => new Grow(Uint32Array)) } : null,
  };
}
/** Release ArrayBuffers held by a createBuildScratch() instance. */
export function freeBuildScratch(s) {
  if (!s) return;
  for (const p of [s.near, s.far]) {
    if (!p) continue;
    p.b.dispose();
    for (const a of p.idx) free(a.a);
  }
}
/** Allocate one shared far-box accumulator across all building tiles so far boxes need no per-tile slice or joinFar concat. */
export function createFarAccum(estBuildings = 0) {
  return {
    b: new Buf(true, true, false, Math.max(256, estBuildings * 20)),
    idx: Array.from({ length: 8 }, (_, m) => new Grow(Uint32Array, m >= 1 && m <= 5 ? Math.max(256, estBuildings * 4) : 16)),
  };
}
/** Finalize a createFarAccum() accumulator into packed geometry buffers, freeing scratch arrays immediately. */
export function finishFarAccum(acc) {
  return pack(acc.b, acc.idx, false, false, true);
}
/** Release ArrayBuffers held by an unfinished createFarAccum() instance on error/abort. */
export function freeFarAccum(acc) {
  if (!acc) return;
  acc.b.dispose();
  for (const a of acc.idx) free(a.a);
}
export function buildings(rows, ground = () => 0, opts = {}) {
  const sc = opts.scratch, keep = !!sc, metaOnly = !!opts.metaOnly, detail = opts.detail !== false;
  const scratchPass = (slot, cap) => {
    if (slot) {
      slot.b.reset();
      for (const a of slot.idx) a.length = 0;
      return slot;
    }
    const rn = cap ? rows.length : 0;
    return {
      b: new Buf(true, true, false, cap),
      idx: Array.from({ length: 8 }, (_, m) => new Grow(Uint32Array, !rn ? 1024
        : m === MAT.DETAIL ? (detail ? rn * 96 : 16)
        : m === MAT.PLAIN ? rn * 42
        : m === MAT.HOUSE ? rn * 28
        : m === MAT.ROOF ? rn * 18
        : m === MAT.PITCH ? rn * 12
        : Math.max(64, rn * 6))),
    };
  };
  const nearCap = metaOnly ? 0 : Math.min(2200000, rows.length * (detail ? 115 : 32));
  const farCap = opts.withFar && !opts.far ? Math.min(600000, rows.length * 20) : 0;
  const near = metaOnly ? null : scratchPass(sc?.near, nearCap), b = near?.b, idx = near?.idx, kit = [], blocks = [];
  // opts.withFar: the far version too (`far`, what opts.far draws: {far, detail: false, blocks: false}), in the same pass
  const farAccum = !opts.far ? (opts.farInto || null) : null;
  const F = farAccum || (opts.withFar && !opts.far ? scratchPass(sc?.far, farCap) : null);
  const roadD = opts.roadD || (opts.roads ? roadIndex(opts.roads) : () => 99);
  const old = opts.old || oldFabric(rows, opts.zones);
  const tanks = [], styles = {};
  let n = 0, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const quad = (m, a, c, d, e) => idx[m].push6(a, c, d, a, d, e);
  rows.forEach((row, k) => {
    const rawM = (row.length - 2) >> 1;
    if (rawM < 3) return;
    const area = ringArea(row, 2);
    const pts = [];
    if (area < 0) {
      for (let i = rawM - 1, o = 0; i >= 0; i--, o += 2) {
        const x = row[2 + 2 * i], y = row[3 + 2 * i];
        if (!opts.far) pts.push(getPt(o >> 1).set(x, y));
        FLAT[o] = x; FLAT[o + 1] = y;
      }
    } else {
      for (let i = 0, o = 0; i < rawM; i++, o += 2) {
        const x = row[2 + 2 * i], y = row[3 + 2 * i];
        if (!opts.far) pts.push(getPt(i).set(x, y));
        FLAT[o] = x; FLAT[o + 1] = y;
      }
    }
    FLAT.length = 2 * rawM;
    // look: the OSM tags of this building (opts.tags, logic.js lookTags) correct the guessed style, roof and paint
    const tag = opts.tags?.get(lookKey(row)), base = Math.min(tag?.min || 0, heightOf(row) - 1), h = heightOf(row) - base; // (a building:part over min_height: its walls start there)
    const box = obb(FLAT), st = lookStyle(styleOf(row, box, Math.abs(area)), tag, h);
    styles[st] = (styles[st] || 0) + 1;
    // far (opts.far, world.js's distant tiles): the footprint's oriented box, a flat roof, no details, kit or tanks
    if (opts.far) {
      for (let q = 0; q < 4; q++) {
        const a = BOX4[q][0], c = BOX4[q][1];
        pts.push(getPt(q).set(box.cx + (box.ux * a * box.L - box.uy * c * box.W) / 2, box.cy + (box.uy * a * box.L + box.ux * c * box.W) / 2));
      }
    }
    const m = pts.length;
    let cx = 0, cy = 0;
    for (const p of pts) { cx += p.x; cy += p.y; }
    cx /= m; cy /= m;
    const gCenter = ground(cx, cy, k);
    let gMin = gCenter, gMax = gCenter;
    if (opts.slopedGround && !opts.far) {
      gMin = Infinity; gMax = -Infinity;
      for (const p of pts) {
        const gp = ground(p.x, p.y, k);
        if (gp < gMin) gMin = gp;
        if (gp > gMax) gMax = gp;
      }
    }
    const isSloped = !!(opts.slopedGround && !opts.far && (gMax - gMin > 0.15));
    const g = gCenter + base;
    const gTopRef = isSloped ? gMin + base : g;
    const wallBot = isSloped ? (base > 0 ? gTopRef : gMin - 1.0) : g;
    const eavesH = isSloped ? (base > 0 ? h : Math.max(h, gMax - gMin + 2.5)) : h;
    const top0 = gTopRef + eavesH;
    const gAnchor = isSloped ? gMin : g;
    const pal = PAINT[st], paint = tag?.colour ? hex3(tag.colour.length === 4 ? "#" + [...tag.colour.slice(1)].map((c) => c + c).join("") : tag.colour) : pal[hsh(k, 1) % pal.length];
    const farStoreys = Math.max(1, Math.round(h / (st === "hall" ? 4.5 : 3.3)));
    const storeys = isSloped ? Math.max(1, Math.round(eavesH / (st === "hall" ? 4.5 : 3.3))) : farStoreys, fh = eavesH / storeys;
    const col = hsh(k, 2) % 8;
    if (F) farRow(F.b, F.idx, k, box, st, tag, paint, h, farStoreys, col, ground, opts.grid);
    // which walls face a road (nhà ống: the short wall nearest a road is the shop front)
    let front = -1;
    const kitty = !opts.far && (st === "tube" || (st === "mid" && Math.abs(area) < 400 && h <= 30)); // G1.6: narrow mid-rise shophouses too
    if (kitty) {
      let bd = 26;
      for (let i = 0; i < m; i++) {
        const A = pts[i], B = pts[(i + 1) % m], dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy);
        if (L < 2 || Math.abs((dx * box.ux + dy * box.uy) / L) > 0.6) continue; // along the long side: a party wall
        const d = roadD((A.x + B.x) / 2 + (dy / L) * 3, (A.y + B.y) / 2 - (dx / L) * 3);
        if (d < bd) { bd = d; front = i; }
      }
    }
    const G = opts.grid;
    // R3.B: isolated small footprints without a road-facing shop front (front < 0, h >= 3): pick their front-most /
    // longest non-party side wall to carry MAT.HOUSE residential facade details instead of flat grey plaster
    let altFront = -1;
    if (!metaOnly && !opts.far && front < 0 && h >= 3 && (st === "tube" || st === "plain" || (st === "hall" && Math.abs(area) < 400))) {
      let bestScore = -Infinity;
      for (let i = 0; i < m; i++) {
        const A = pts[i], B = pts[(i + 1) % m], dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy);
        if (L < 2) continue;
        const wx = (A.x + B.x) / 2, wy = (A.y + B.y) / 2, wnx = dy / L, wny = -dx / L;
        const a0 = G ? aoAt(G, wx, wy, 1.0, wnx, wny) : 0.25;
        if (a0 > 0.65) continue; // tightly pressed party wall
        const rd = roadD(wx + wnx * 3, wy + wny * 3);
        const score = (rd < 35 ? 100 - rd : 0) + L * (1 - a0);
        if (score > bestScore) { bestScore = score; altFront = i; }
      }
    }
    let run = 0, kh = null;
    TAG[0] = cx; TAG[1] = cy;
    if (front >= 0 && h >= 3) {
      const A = pts[front], B = pts[(front + 1) % m], Lf = Math.hypot(B.x - A.x, B.y - A.y);
      if (Lf >= 2.6 && Lf <= 12) {
        const nx = (B.y - A.y) / Lf, ny = -(B.x - A.x) / Lf, along = Math.abs(nx * box.ux + ny * box.uy) > 0.7;
        kh = { x: cx, y: cy, g: gAnchor, h: eavesH, ax: A.x, ay: A.y, bx: B.x, by: B.y, yaw: Math.atan2(nx, -ny), w: along ? box.W : box.L, d: along ? box.L : box.W, roof: "flat", paint, awning: AWNING[hsh(k, 3) % AWNING.length], k };
        kit.push(kh);
      }
    }
    // G1.7: a tower, a colonial-era facade or a shophouse block: the kit's facade modules on these walls near the player
    const bk = h < 7 || opts.blocks === false ? null : kh ? (st === "mid" ? "block" : null) // (a narrow mid-rise on a corner: its other street walls)
      : st === "tower" ? "tower" : st !== "tube" && h <= 26 && opts.colonial?.(cx, cy) ? "colonial" : st === "mid" ? (Math.abs(area) > 1500 ? "office" : "block") : null;
    let bw = null;
    if (bk) {
      const walls = [];
      bw = new Set();
      for (let i = 0; i < m; i++) {
        const A = pts[i], B = pts[(i + 1) % m], L = Math.hypot(B.x - A.x, B.y - A.y);
        if (L < 3 || (kh && i === front) || (bk !== "tower" && roadD((A.x + B.x) / 2 + ((B.y - A.y) / L) * 4, (A.y + B.y) / 2 - ((B.x - A.x) / L) * 4) > 18)) continue;
        walls.push(A.x, A.y, B.x, B.y); bw.add(i);
      }
      if (walls.length) blocks.push({ kind: bk, x: cx, y: cy, g: gAnchor, h: eavesH, walls, paint: bk === "colonial" ? COLONIAL[hsh(k, 15) % COLONIAL.length] : paint, k });
      else bw = null;
    }
    // Decide roof shape before emitting walls so sloped wallTop profiles and kh.roof align with polygon-clipped roof planes
    const r = hsh(k, 5) % 100, isOld = old(cx, cy);
    let roof = "flat";
    const RS = opts.roofs; // shares by style (catalog/infer.json roof.<region>), else the national picks below
    if (RS) roof = pickRoof(RS[st === "tube" && isOld ? "tube_old" : st], r, st === "house" && isOld ? "hip" : "flat");
    else if (st === "tube") roof = isOld ? (r < 65 ? "ngoi" : r < 85 ? "ton" : "flat") : r < 18 ? "ngoi" : r < 42 ? "ton" : "flat";
    else if (st === "house") roof = isOld || r < 45 ? "hip" : "flat";
    else if (st === "hall") roof = r < 70 ? "tonlow" : "flat";
    roof = lookRoof(tag) ?? roof;
    const convex4 = m === 4 &&
      ((pts[1].x - pts[0].x) * (pts[2].y - pts[1].y) - (pts[1].y - pts[0].y) * (pts[2].x - pts[1].x) > 0) &&
      ((pts[2].x - pts[1].x) * (pts[3].y - pts[2].y) - (pts[2].y - pts[1].y) * (pts[3].x - pts[2].x) > 0) &&
      ((pts[3].x - pts[2].x) * (pts[0].y - pts[3].y) - (pts[3].y - pts[2].y) * (pts[0].x - pts[3].x) > 0) &&
      ((pts[0].x - pts[3].x) * (pts[1].y - pts[0].y) - (pts[0].y - pts[3].y) * (pts[1].x - pts[0].x) > 0);
    let roofObj = null, pitched = false;
    if (opts.far || box.W < 2.5 || roof === "flat") {
      roof = "flat";
    } else {
      const rise = roof === "tonlow" ? Math.min(2.2, box.W * 0.12) : roof === "ton" ? Math.min(1.4, box.W * 0.25) : Math.min(3.2, box.W * 0.42);
      const shape = roof === "ton" ? "skillion"
        : roof === "hip" ? "hipped"
        : roof === "tonlow" && (tag?.roof === "hipped" || tag?.roof === "half-hipped" || tag?.roof === "pyramidal" || tag?.roof === "mansard") ? "hipped"
        : "gabled";
      const minFill = st === "house" ? 0.55 : 0.65;
      const across = tag?.roofOrientation === "across";
      const isSimpleQuad = metaOnly && convex4 && rise > 0.15 && shape !== "hipped" && Math.abs(area) > 1 && Math.abs(area) / (box.L * box.W) > Math.max(minFill, 0.72);
      if (isSimpleQuad) {
        pitched = true;
      } else if (rise > 0.15) {
        const outer = new Array(m);
        for (let i = 0; i < m; i++) outer[i] = [pts[i].x, pts[i].y];
        roofObj = makeRoof(outer, [], shape, rise, minFill, across);
        if (!roofObj || roofObj.rise <= 0) {
          roof = "flat";
          roofObj = null;
        } else {
          pitched = true;
        }
      } else {
        roof = "flat";
      }
    }
    if (kh) kh.roof = roof === "flat" && hsh(k, 14) % 100 < 25 ? "terrace" : roof;
    if (metaOnly) {
      for (let i = 0; i < m; i++) {
        const px = pts[i].x, pz = -pts[i].y;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (pz < minZ) minZ = pz;
        if (pz > maxZ) maxZ = pz;
      }
      if (!pitched && !opts.far && (st === "tube" || st === "house" || st === "mid") && hsh(k, 7) % 100 < (st === "mid" ? 70 : 45)) {
        const off = Math.min(box.L * 0.3, 2.5), sgn = hsh(k, 8) % 2 ? 1 : -1;
        tanks.push(box.cx + box.ux * off * sgn, top0, -(box.cy + box.uy * off * sgn), kh ? cx : NO_KIT, kh ? cy : NO_KIT);
      }
      n++;
      return;
    }
    for (let i = 0; i < m; i++) {
      const A = pts[i], B = pts[(i + 1) % m], L = Math.hypot(B.x - A.x, B.y - A.y);
      // baked AO: the wall's foot darker in a narrow lane than on an open street, its top lit unless a taller neighbour stands over it
      const wx = (A.x + B.x) / 2, wy = (A.y + B.y) / 2, wnx = L ? (B.y - A.y) / L : 0, wny = L ? -(B.x - A.x) / L : 0;
      const a0 = G ? aoAt(G, wx, wy, 0.5, wnx, wny) : 0.35, a1 = G ? aoAt(G, wx, wy, h - 0.5, wnx, wny) : 0;
      const kf = 0.78 - 0.44 * a0, kt = 1.05 - 0.36 * a1;
      const foot = FOOT, top = TOP;
      foot[0] = paint[0] * kf; foot[1] = paint[1] * kf * 0.98; foot[2] = paint[2] * kf * 0.96; top[0] = paint[0] * kt; top[1] = paint[1] * kt; top[2] = paint[2] * kt;
      let mat = tag?.material === "glass" ? MAT.GLASS : FACADE[st], u0, u1;
      if (opts.far && st === "tube") {
        if ((i & 1) === 1 && !tag?.material) { mat = MAT.HOUSE; u0 = (col + run / BAY.house) / 8; u1 = (col + (run + L) / BAY.house) / 8; }
        else if (tag?.material === "glass") { mat = MAT.GLASS; u0 = (col + run / BAY.tube) / 8; u1 = (col + (run + L) / BAY.tube) / 8; }
        else { mat = MAT.PLAIN; u0 = run / BAY.plain / 8; u1 = (run + L) / BAY.plain / 8; }
      }
      else if (st === "tube" && i === front) { mat = MAT.SHOP; u0 = col / 8; u1 = (col + 1) / 8; }
      else if (i === altFront || (!opts.far && front < 0 && h >= 3 && st === "plain" && L >= 2 && a0 < 0.45 && roadD(wx + wnx * 3, wy + wny * 3) < 35)) {
        mat = tag?.material === "glass" ? MAT.GLASS : MAT.HOUSE; u0 = (col + run / BAY.house) / 8; u1 = (col + (run + L) / BAY.house) / 8;
      }
      else if (st === "tube") { mat = MAT.PLAIN; u0 = run / BAY.plain / 8; u1 = (run + L) / BAY.plain / 8; }
      else { u0 = (col + run / BAY[st]) / 8; u1 = (col + (run + L) / BAY[st]) / 8; }
      run += L;
      b.tag = (kh && i === front) || bw?.has(i) ? TAG : null;
      const vt = storeys / 8;
      const a = b.v(A.x, wallBot, -A.y, foot, u0, 0), c = b.v(B.x, wallBot, -B.y, foot, u1, 0);
      const d = b.v(B.x, top0, -B.y, top, u1, vt), e = b.v(A.x, top0, -A.y, top, u0, vt);
      quad(mat, a, c, d, e); // outward for a counter-clockwise ring (x east, z = -north)
      if (st === "tube" && i === front && detail && h >= 5.5) { // an awning over the shop and a plain sign board (no text)
        const dx = B.x - A.x, dy = B.y - A.y, nx = wnx, ny = wny, inA = 0.08, aw = AWNING[hsh(k, 3) % AWNING.length], sg = SIGN[hsh(k, 4) % SIGN.length];
        const awShade = setCol(_SC0, aw, 0.76), awSide = setCol(_SC1, aw, 0.65);
        const y0 = gTopRef + Math.min(3, fh * 0.92), out = Math.min(1.05, Math.max(0.55, roadD(wx + wnx * 1.5, wy + wny * 1.5) - 1.8));
        const p1 = b.v(A.x + nx * 0.05, y0, -(A.y + ny * 0.05), aw), p2 = b.v(B.x + nx * 0.05, y0, -(B.y + ny * 0.05), aw);
        const p3 = b.v(B.x + nx * out, y0 - 0.42, -(B.y + ny * out), aw), p4 = b.v(A.x + nx * out, y0 - 0.42, -(A.y + ny * out), aw);
        idx[MAT.DETAIL].push6(p1, p4, p3, p1, p3, p2); // (double-sided material)
        // Front valance lip & side brackets for 3D awning thickness
        const v3 = b.v(B.x + nx * out, y0 - 0.56, -(B.y + ny * out), awShade), v4 = b.v(A.x + nx * out, y0 - 0.56, -(A.y + ny * out), awShade);
        idx[MAT.DETAIL].push6(p4, v4, v3, p4, v3, p3);
        const w1 = b.v(A.x + nx * 0.05, y0 - 0.42, -(A.y + ny * 0.05), awSide), w2 = b.v(B.x + nx * 0.05, y0 - 0.42, -(B.y + ny * 0.05), awSide);
        idx[MAT.DETAIL].push6(p1, w1, p4, p2, p3, w2);
        const s0 = y0 + 0.35, s1 = Math.min(top0 - 0.3, s0 + 0.8), fA = 0.1, fB = 0.9;
        const sAx = A.x + dx * fA + nx * inA, sAy = -(A.y + dy * fA + ny * inA), sBx = A.x + dx * fB + nx * inA, sBy = -(A.y + dy * fB + ny * inA);
        if (s1 > s0 + 0.3) quad(MAT.DETAIL, b.v(sAx, s0, sAy, sg), b.v(sBx, s0, sBy, sg), b.v(sBx, s1, sBy, sg), b.v(sAx, s1, sAy, sg));
        // balconies on the upper storeys (up to four): a slab, a rail, now and then a pot of plants or flowers
        const rc = RAIL[hsh(k, 10) % RAIL.length], slabC = setCol(_SC0, paint, 0.86), under = setCol(_SC1, paint, 0.6);
        const q3 = (f0, o0, y0, f1, o1, y1, f2, o2, y2, f3, o3, y3, c) => quad(
          MAT.DETAIL,
          b.v(A.x + dx * f0 + nx * o0, y0, -(A.y + dy * f0 + ny * o0), c),
          b.v(A.x + dx * f1 + nx * o1, y1, -(A.y + dy * f1 + ny * o1), c),
          b.v(A.x + dx * f2 + nx * o2, y2, -(A.y + dy * f2 + ny * o2), c),
          b.v(A.x + dx * f3 + nx * o3, y3, -(A.y + dy * f3 + ny * o3), c),
        );
        for (let s = 1; s < Math.min(storeys, 5) && L >= 2.6; s++) {
          if (hsh(k, 20 + s) % 100 < 22) continue; // not every floor has one
          const y = gTopRef + s * fh, o = 0.85, f0 = 0.06, f1 = 0.94;
          q3(f0, 0, y, f1, 0, y, f1, o, y, f0, o, y, slabC); // floor (top)
          q3(f0, o, y - 0.14, f1, o, y - 0.14, f1, o, y, f0, o, y, slabC); // its edge
          q3(f1, 0, y - 0.14, f0, 0, y - 0.14, f0, o, y - 0.14, f1, o, y - 0.14, under); // underside (shaded)
          q3(f0, o, y, f1, o, y, f1, o, y + 0.95, f0, o, y + 0.95, rc); // rail
          q3(f0, 0, y, f0, o, y, f0, o, y + 0.95, f0, 0, y + 0.95, rc);
          q3(f1, o, y, f1, 0, y, f1, 0, y + 0.95, f1, o, y + 0.95, rc);
          if (hsh(k, 30 + s) % 100 < 55) { // plants on the rail + cascading bougainvillea vines
            const lc = LEAF[hsh(k, 40 + s) % LEAF.length], fl = hsh(k, 50 + s) % 100 < 30 ? BLOOM[hsh(k, 60 + s) % BLOOM.length] : lc;
            const pa = 0.15 + (hsh(k, 70 + s) % 40) / 100, pb = pa + 0.18 + (hsh(k, 80 + s) % 30) / 100;
            q3(pa, o + 0.05, y + 0.95, pb, o + 0.05, y + 0.95, pb, o + 0.08, y + 1.35, pa, o + 0.08, y + 1.35, lc);
            q3(pa, o + 0.08, y + 1.35, pb, o + 0.08, y + 1.35, pb, o - 0.35, y + 1.4, pa, o - 0.35, y + 1.4, fl);
            if (!opts.far && hsh(k, 52 + s) % 100 < 30) {
              const vc = BOUG[hsh(k, 54 + s) % BOUG.length], drop = 0.38 + (hsh(k, 56 + s) % 17) / 100;
              q3(pa, o + 0.06, y + 0.96 - drop, pb, o + 0.06, y + 0.96 - drop, pb, o + 0.08, y + 0.98, pa, o + 0.08, y + 0.98, vc);
            }
          }
        }
      } else if (detail && !opts.far && !(kh && i === front) && !bw?.has(i) && (mat === MAT.HOUSE || mat === MAT.APT) && h >= 4.0 && L >= 3.2 && a0 < 0.45 && roadD(wx + wnx * 2.5, wy + wny * 2.5) < 28) {
        // Lightweight 3D eaves, shallow balcony slabs/railings & window hoods on street-facing residential/mid-rise walls
        const dx = B.x - A.x, dy = B.y - A.y, nx = wnx, ny = wny, eaveOut = Math.min(0.62, Math.max(0.35, roadD(wx + nx * 1.5, wy + ny * 1.5) - 2.0));
        const q3 = (f0, o0, y0, f1, o1, y1, f2, o2, y2, f3, o3, y3, c) => quad(
          MAT.DETAIL,
          b.v(A.x + dx * f0 + nx * o0, y0, -(A.y + dy * f0 + ny * o0), c),
          b.v(A.x + dx * f1 + nx * o1, y1, -(A.y + dy * f1 + ny * o1), c),
          b.v(A.x + dx * f2 + nx * o2, y2, -(A.y + dy * f2 + ny * o2), c),
          b.v(A.x + dx * f3 + nx * o3, y3, -(A.y + dy * f3 + ny * o3), c),
        );
        const ec = st === "house" ? NGOI[hsh(k, 91 + i) % NGOI.length] : setCol(_SC0, paint, 0.85);
        const ecDark = setCol(_SC1, ec, 0.72);
        const yE = gTopRef + Math.min(3.1, fh * 0.92), ef0 = 0.08, ef1 = 0.92;
        if (hsh(k, 92 + i) % 100 < 72) {
          q3(ef0, 0.02, yE, ef1, 0.02, yE, ef1, eaveOut, yE - 0.22, ef0, eaveOut, yE - 0.22, ec);
          q3(ef0, eaveOut, yE - 0.31, ef1, eaveOut, yE - 0.31, ef1, eaveOut, yE - 0.22, ef0, eaveOut, yE - 0.22, ecDark);
        }
        if (st === "tube" || st === "house") { // Grounded Stone / Terrazzo Plinth Molding (0.50m tall, 0.07m out)
          const plC = PLINTH[hsh(k, 94 + i) % PLINTH.length], plTop = setCol(_SC2, plC, 0.78);
          q3(0.01, 0.07, wallBot, 0.99, 0.07, wallBot, 0.99, 0.07, gTopRef + 0.50, 0.01, 0.07, gTopRef + 0.50, plC);
          q3(0.01, 0.01, gTopRef + 0.50, 0.99, 0.01, gTopRef + 0.50, 0.99, 0.07, gTopRef + 0.50, 0.01, 0.07, gTopRef + 0.50, plTop);
        }
        const rc = RAIL[hsh(k, 93 + i) % RAIL.length], slabC = setCol(_SC0, paint, 0.86), under = setCol(_SC1, paint, 0.62);
        const shutC = SHUTTER[hsh(k, 110 + i) % SHUTTER.length], shutSide = setCol(_SC2, shutC, 0.72);
        const hoodC = NGOI[hsh(k, 115 + i) % NGOI.length], hoodUnder = setCol(_SC3, hoodC, 0.68);
        for (let s = 1; s < Math.min(storeys, 4); s++) {
          const roll = hsh(k, 100 + i * 11 + s) % 100;
          const y = gTopRef + s * fh;
          if (roll < 42 && L >= 3.6) { // shallow 3D balcony slab + rail + optional bougainvillea cascade
            const o = 0.58, f0 = 0.14, f1 = 0.86;
            q3(f0, 0, y, f1, 0, y, f1, o, y, f0, o, y, slabC);
            q3(f0, o, y - 0.12, f1, o, y - 0.12, f1, o, y, f0, o, y, slabC);
            q3(f1, 0, y - 0.12, f0, 0, y - 0.12, f0, o, y - 0.12, f1, o, y - 0.12, under);
            q3(f0, o, y, f1, o, y, f1, o, y + 0.88, f0, o, y + 0.88, rc);
            q3(f0, 0, y, f0, o, y, f0, o, y + 0.88, f0, 0, y + 0.88, rc);
            q3(f1, o, y, f1, 0, y, f1, 0, y + 0.88, f1, o, y + 0.88, rc);
            if ((st === "tube" || st === "house") && hsh(k, 120 + i * 7 + s) % 100 < 30) {
              const pa = 0.24, pb = 0.56, vc = BOUG[hsh(k, 124 + s) % BOUG.length], lc = LEAF[hsh(k, 125 + s) % LEAF.length];
              const drop = 0.35 + (hsh(k, 126 + s) % 20) / 100;
              q3(pa, o + 0.04, y + 0.86, pb, o + 0.04, y + 0.86, pb, o + 0.04, y + 1.14, pa, o + 0.04, y + 1.14, lc);
              q3(pa, o + 0.06, y + 0.88 - drop, pb, o + 0.06, y + 0.88 - drop, pb, o + 0.06, y + 0.90, pa, o + 0.06, y + 0.90, vc);
            }
          } else if (roll < 78) { // 3D louvered shutters flanking window bays + pitched terracotta mini-hoods
            const nBays = L >= 5.4 ? 2 : 1, sw = 0.32 / L, wSpan = Math.min(0.24, 0.95 / L);
            const yw0 = y + fh * 0.24, yw1 = Math.min(y + fh * 0.78, yw0 + 1.15);
            for (let bIdx = 0; bIdx < nBays; bIdx++) {
              const fc = nBays === 1 ? 0.5 : (bIdx === 0 ? 0.30 : 0.70);
              const l0 = Math.max(0.05, fc - wSpan - sw), l1 = Math.max(0.06, fc - wSpan);
              const r0 = Math.min(0.94, fc + wSpan), r1 = Math.min(0.95, fc + wSpan + sw);
              q3(l0, 0.09, yw0, l1, 0.09, yw0, l1, 0.09, yw1, l0, 0.09, yw1, shutC);
              q3(l1, 0.02, yw0, l1, 0.09, yw0, l1, 0.09, yw1, l1, 0.02, yw1, shutSide);
              q3(r0, 0.09, yw0, r1, 0.09, yw0, r1, 0.09, yw1, r0, 0.09, yw1, shutC);
              q3(r0, 0.09, yw0, r0, 0.02, yw0, r0, 0.02, yw1, r0, 0.09, yw1, shutSide);
              q3(l0, 0.02, yw1 + 0.06, r1, 0.02, yw1 + 0.06, r1, 0.22, yw1 - 0.04, l0, 0.22, yw1 - 0.04, hoodC);
              q3(r1, 0.02, yw1 - 0.04, l0, 0.02, yw1 - 0.04, l0, 0.22, yw1 - 0.04, r1, 0.22, yw1 - 0.04, hoodUnder);
            }
            if ((st === "tube" || st === "house") && hsh(k, 121 + i * 7 + s) % 100 < 30) {
              const pa = 0.36, pb = 0.64, vc = BOUG[hsh(k, 128 + s) % BOUG.length], lc = LEAF[hsh(k, 129 + s) % LEAF.length];
              const drop = 0.35 + (hsh(k, 130 + s) % 20) / 100;
              q3(pa, 0.10, yw0, pb, 0.10, yw0, pb, 0.10, yw0 + 0.18, pa, 0.10, yw0 + 0.18, lc);
              q3(pa, 0.12, yw0 - drop, pb, 0.12, yw0 - drop, pb, 0.12, yw0 + 0.04, pa, 0.12, yw0 + 0.04, vc);
            }
          }
        }
      }
    }
    b.tag = kh ? TAG : null;
    // roof
    if (!roofObj || roofObj.rise <= 0) {
      const rc0 = tag?.roofColour ? hex3(tag.roofColour)
        : st === "tower" || st === "mid" ? [paint[0] * 0.8, paint[1] * 0.8, paint[2] * 0.8]
          : (opts.far && (st === "tube" || st === "house") && hsh(k, 5) % 100 < 38)
            ? (hsh(k, 5) % 2 ? NGOI[hsh(k, 9) % NGOI.length] : TON[hsh(k, 9) % TON.length])
            : ROOF_FLAT[hsh(k, 6) % ROOF_FLAT.length];
      const baseV = b.n;
      for (const p of pts) b.v(p.x, top0, -p.y, rc0);
      if (opts.far) idx[MAT.ROOF].push6(baseV, baseV + 1, baseV + 2, baseV, baseV + 2, baseV + 3); // (the box's roof: as farRow)
      else if (m === 3) idx[MAT.ROOF].push3(baseV, baseV + 1, baseV + 2);
      else if (convex4) idx[MAT.ROOF].push6(baseV, baseV + 1, baseV + 2, baseV, baseV + 2, baseV + 3);
      else for (const [a, c, d] of ShapeUtils.triangulateShape(pts, [])) idx[MAT.ROOF].push3(baseV + a, baseV + c, baseV + d);
      if (detail && (st === "mid" || st === "tower" || st === "tube" || st === "house")) { // a parapet: outer and inner faces
        const ph = st === "tube" || st === "house" ? 0.7 : 1.1, pc = setCol(_SC0, paint, 0.93);
        for (let i = 0; i < m; i++) {
          const A = pts[i], B = pts[(i + 1) % m];
          const a = b.v(A.x, top0, -A.y, pc), c = b.v(B.x, top0, -B.y, pc), d = b.v(B.x, top0 + ph, -B.y, pc), e = b.v(A.x, top0 + ph, -A.y, pc);
          idx[MAT.DETAIL].push6(a, c, d, a, d, e);
        }
      }
      if (detail && st === "tube" && eavesH >= 9 && box.L >= 7 && hsh(k, 11) % 100 < 60) { // a stair head ("tum") at the back of the roof
        const tl = Math.min(3.2, box.L * 0.3), tw = Math.min(box.W - 0.6, 3.4), th = 2.4, ax = box.cx - box.ux * (box.L / 2 - tl / 2 - 0.4) * (hsh(k, 12) % 2 ? 1 : -1), ay = box.cy - box.uy * (box.L / 2 - tl / 2 - 0.4) * (hsh(k, 12) % 2 ? 1 : -1);
        const c4 = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s1, s2]) => [ax + box.ux * s1 * tl / 2 - box.uy * s2 * tw / 2, ay + box.uy * s1 * tl / 2 + box.ux * s2 * tw / 2]);
        const tc = setCol(_SC0, paint, 0.95), tr = ROOF_FLAT[hsh(k, 13) % ROOF_FLAT.length];
        for (let q = 0; q < 4; q++) { const [p0, p1] = [c4[q], c4[(q + 1) % 4]]; quad(MAT.DETAIL, b.v(p0[0], top0, -p0[1], tc), b.v(p1[0], top0, -p1[1], tc), b.v(p1[0], top0 + th, -p1[1], tc), b.v(p0[0], top0 + th, -p0[1], tc)); }
        quad(MAT.DETAIL, ...c4.map((p) => b.v(p[0], top0 + th, -p[1], tr)));
      }
      if (!opts.far && (st === "tube" || st === "house" || st === "mid") && hsh(k, 7) % 100 < (st === "mid" ? 70 : 45)) {
        const off = Math.min(box.L * 0.3, 2.5), sgn = hsh(k, 8) % 2 ? 1 : -1;
        tanks.push(box.cx + box.ux * off * sgn, top0, -(box.cy + box.uy * off * sgn), kh ? cx : NO_KIT, kh ? cy : NO_KIT);
      }
    } else {
      // polygon-clipped pitched roof (roofs.js): exact sloped walls via wallTop(), planar faces triangulated via ShapeUtils
      const rc = tag?.roofColour ? hex3(tag.roofColour) : roof === "ngoi" || roof === "hip" ? NGOI[hsh(k, 9) % NGOI.length] : TON[hsh(k, 9) % TON.length];
      const fascC = setCol(_SC0, rc, 0.72);
      const wallC = setCol(_SC1, paint, 0.95);
      const tonU = roof === "ton" || roof === "tonlow"; // sheet ridges run down the slope (u = 1000 + upSlope); tile rows across (u = along)
      for (let i = 0; i < m; i++) {
        const A = pts[i], B = pts[(i + 1) % m];
        const tops = roofObj.wallTop([A.x, A.y], [B.x, B.y]);
        const dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy);
        const wnx = L > 1e-6 ? dy / L : 0, wny = L > 1e-6 ? -dx / L : 0;
        if (tops.length === 3 && tops[0][1] <= 0.03 && tops[2][1] <= 0.03 && tops[1][1] > 0.03) {
          const [t1, h1] = tops[1];
          idx[MAT.ROOF].push3(
            b.v(A.x, top0, -A.y, wallC),
            b.v(B.x, top0, -B.y, wallC),
            b.v(A.x + t1 * dx, top0 + h1, -(A.y + t1 * dy), wallC),
          );
          continue;
        }
        let prevBot = -1, prevTop = -1;
        for (let s = 0; s < tops.length - 1; s++) {
          const [t0, h0] = tops[s], [t1, h1] = tops[s + 1];
          const x0 = A.x + t0 * dx, y0 = A.y + t0 * dy;
          const x1 = A.x + t1 * dx, y1 = A.y + t1 * dy;
          if (h0 > 0.03 && h1 > 0.03) {
            const a = prevBot >= 0 ? prevBot : b.v(x0, top0, -y0, wallC);
            const e = prevTop >= 0 ? prevTop : b.v(x0, top0 + h0, -y0, wallC);
            const c = b.v(x1, top0, -y1, wallC);
            const d = b.v(x1, top0 + h1, -y1, wallC);
            quad(MAT.ROOF, a, c, d, e);
            prevBot = c; prevTop = d;
          } else if (h0 > 0.03) {
            const a = prevBot >= 0 ? prevBot : b.v(x0, top0, -y0, wallC);
            const e = prevTop >= 0 ? prevTop : b.v(x0, top0 + h0, -y0, wallC);
            const c = b.v(x1, top0, -y1, wallC);
            idx[MAT.ROOF].push(a, c, e);
            prevBot = c; prevTop = -1;
          } else if (h1 > 0.03) {
            const a = prevBot >= 0 ? prevBot : b.v(x0, top0, -y0, wallC);
            const c = b.v(x1, top0, -y1, wallC);
            const d = b.v(x1, top0 + h1, -y1, wallC);
            idx[MAT.ROOF].push(a, c, d);
            prevBot = c; prevTop = d;
          } else {
            prevBot = -1; prevTop = -1;
          }
          if (detail && h0 <= 0.05 && h1 <= 0.05) {
            const ox0 = x0 + wnx * 0.03, oy0 = y0 + wny * 0.03;
            const ox1 = x1 + wnx * 0.03, oy1 = y1 + wny * 0.03;
            const drop = roof === "ton" ? 0.10 : 0.12;
            const yE0 = top0 + h0, yE1 = top0 + h1;
            quad(MAT.DETAIL, b.v(ox0, yE0 - drop, -oy0, fascC), b.v(ox1, yE1 - drop, -oy1, fascC), b.v(ox1, yE1, -oy1, fascC), b.v(ox0, yE0, -oy0, fascC));
          }
        }
      }
      for (const f of roofObj.faces) {
        if (!f.fn) continue;
        const poly = f.poly, np = poly.length;
        if (np < 3) continue;
        const gSlope = Math.hypot(f.fn.a, f.fn.b);
        const dx = gSlope > 1e-9 ? f.fn.a / gSlope : 0, dy = gSlope > 1e-9 ? f.fn.b / gSlope : 1;
        const stretch = Math.hypot(1, gSlope);
        const baseV = b.n;
        for (let i = 0; i < np; i++) {
          const px = poly[i][0], py = poly[i][1];
          const pz = f.fn.a * px + f.fn.b * py + f.fn.c;
          const uAlong = (px - cx) * dy - (py - cy) * dx;
          const upSlope = gSlope > 1e-9 ? (pz / gSlope) * stretch : 0;
          const u = tonU ? 1000 + upSlope : uAlong;
          const v = tonU ? uAlong : upSlope;
          b.v(px, top0 + pz, -py, rc, u, v);
        }
        if (np === 3) {
          const cr = (poly[1][0] - poly[0][0]) * (poly[2][1] - poly[0][1]) - (poly[1][1] - poly[0][1]) * (poly[2][0] - poly[0][0]);
          if (cr >= 0) idx[MAT.PITCH].push3(baseV, baseV + 1, baseV + 2);
          else idx[MAT.PITCH].push3(baseV, baseV + 2, baseV + 1);
        } else if (np === 4) {
          const c0 = (poly[1][0] - poly[0][0]) * (poly[2][1] - poly[1][1]) - (poly[1][1] - poly[0][1]) * (poly[2][0] - poly[1][0]);
          const c1 = (poly[2][0] - poly[1][0]) * (poly[3][1] - poly[2][1]) - (poly[2][1] - poly[1][1]) * (poly[3][0] - poly[2][0]);
          const c2 = (poly[3][0] - poly[2][0]) * (poly[0][1] - poly[3][1]) - (poly[3][1] - poly[2][1]) * (poly[0][0] - poly[3][0]);
          const c3 = (poly[0][0] - poly[3][0]) * (poly[1][1] - poly[0][1]) - (poly[0][1] - poly[3][1]) * (poly[1][0] - poly[0][0]);
          if (c0 > 0 && c1 > 0 && c2 > 0 && c3 > 0) {
            idx[MAT.PITCH].push6(baseV, baseV + 1, baseV + 2, baseV, baseV + 2, baseV + 3);
          } else if (c0 < 0 && c1 < 0 && c2 < 0 && c3 < 0) {
            idx[MAT.PITCH].push6(baseV, baseV + 2, baseV + 1, baseV, baseV + 3, baseV + 2);
          } else {
            const contour = [];
            for (let i = 0; i < np; i++) contour.push(getContourPt(i).set(poly[i][0], poly[i][1]));
            for (const [ia, ic, id] of ShapeUtils.triangulateShape(contour, [])) idx[MAT.PITCH].push3(baseV + ia, baseV + ic, baseV + id);
          }
        } else {
          const contour = [];
          for (let i = 0; i < np; i++) contour.push(getContourPt(i).set(poly[i][0], poly[i][1]));
          for (const [ia, ic, id] of ShapeUtils.triangulateShape(contour, [])) idx[MAT.PITCH].push3(baseV + ia, baseV + ic, baseV + id);
        }
      }
    }
    b.tag = null;
    n++;
  });
  if (metaOnly) {
    const o = { n, tanks, kit, blocks, styles, bounds: n ? { minX, maxX, minZ, maxZ } : null };
    if (F && !farAccum) o.far = { ...pack(F.b, F.idx, keep && !!sc?.far, false, false), n };
    return o;
  }
  const o = { ...pack(b, idx, keep, keep, false), n, tanks, kit, blocks, styles };
  if (F && !farAccum) o.far = { ...pack(F.b, F.idx, keep && !!sc?.far, false, false), n };
  return o;
}
/** A Buf and its index lists by material → {position, color, uv, kitc, index, groups}. */
function pack(b, idx, keep = false, colorView = false, take = false) {
  const out = b.out(keep, colorView, take), groups = [];
  const total = idx.reduce((s, a) => s + a.length, 0);
  const all = new (out.position.length / 3 > 65535 ? Uint32Array : Uint16Array)(total);
  let at = 0;
  idx.forEach((list, mat) => { all.set(list.v, at); if (list.length) groups.push({ start: at, count: list.length, mat }); at += list.length; if (!keep) free(list.a); });
  if (out.index) free(out.index); // (Buf.out's own index: the lists by material replace it)
  return { ...out, index: all, groups };
}
/** One building as buildings() draws it with opts.far: the oriented box with a flat roof, no details (the same numbers:
 *  buildings(withFar).far equals buildings({far, detail: false, blocks: false}), game.test.mjs). */
const BOX4 = [[-1, -1], [1, -1], [1, 1], [-1, 1]], FAR4 = BOX4.map(() => new Vector2()); // (farRow's scratch corners: read at once, one set per module)
function farRow(b, idx, k, box, st, tag, paint, h, storeys, col, ground, G) {
  const pts = FAR4;
  BOX4.forEach(([a, c], i) => pts[i].set(box.cx + (box.ux * a * box.L - box.uy * c * box.W) / 2, box.cy + (box.uy * a * box.L + box.ux * c * box.W) / 2));
  let cx = 0, cy = 0;
  for (const p of pts) { cx += p.x; cy += p.y; }
  cx /= 4; cy /= 4;
  const g = ground(cx, cy, k);
  let run = 0;
  for (let i = 0; i < 4; i++) {
    const A = pts[i], B = pts[(i + 1) % 4], L = Math.hypot(B.x - A.x, B.y - A.y);
    const wx = (A.x + B.x) / 2, wy = (A.y + B.y) / 2, wnx = L ? (B.y - A.y) / L : 0, wny = L ? -(B.x - A.x) / L : 0;
    const a0 = G ? aoAt(G, wx, wy, 0.5, wnx, wny) : 0.35, a1 = G ? aoAt(G, wx, wy, h - 0.5, wnx, wny) : 0;
    const kf = 0.78 - 0.44 * a0, kt = 1.05 - 0.36 * a1;
    FOOT[0] = paint[0] * kf; FOOT[1] = paint[1] * kf * 0.98; FOOT[2] = paint[2] * kf * 0.96; TOP[0] = paint[0] * kt; TOP[1] = paint[1] * kt; TOP[2] = paint[2] * kt;
    let mat = tag?.material === "glass" ? MAT.GLASS : FACADE[st], u0, u1;
    if (st === "tube" && !tag?.material && (i & 1) === 1) { mat = MAT.HOUSE; u0 = (col + run / BAY.house) / 8; u1 = (col + (run + L) / BAY.house) / 8; }
    else if (st === "tube") { mat = MAT.PLAIN; u0 = run / BAY.plain / 8; u1 = (run + L) / BAY.plain / 8; }
    else { u0 = (col + run / BAY[st]) / 8; u1 = (col + (run + L) / BAY[st]) / 8; }
    run += L;
    const vt = storeys / 8;
    const a = b.v(A.x, g, -A.y, FOOT, u0, 0), c = b.v(B.x, g, -B.y, FOOT, u1, 0);
    const d = b.v(B.x, g + h, -B.y, TOP, u1, vt), e = b.v(A.x, g + h, -A.y, TOP, u0, vt);
    idx[mat].push(a, c, d, a, d, e);
  }
  const top0 = g + h, rc0 = tag?.roofColour ? hex3(tag.roofColour)
    : st === "tower" || st === "mid" ? [paint[0] * 0.8, paint[1] * 0.8, paint[2] * 0.8]
      : ((st === "tube" || st === "house") && hsh(k, 5) % 100 < 38)
        ? (hsh(k, 5) % 2 ? NGOI[hsh(k, 9) % NGOI.length] : TON[hsh(k, 9) % TON.length])
        : ROOF_FLAT[hsh(k, 6) % ROOF_FLAT.length];
  const base = b.n;
  for (const p of pts) b.v(p.x, top0, -p.y, rc0);
  idx[MAT.ROOF].push(base, base + 1, base + 2, base, base + 2, base + 3); // (a box's roof: two triangles, no earcut per building)
}

/** Flat polygons (water, parks): rows [x0, y0, …] lifted `lift` m above the ground, one colour; uv in metres. */
export function polygons(rows, colour, lift, ground = () => 0) {
  let verts = 0;
  for (const row of rows) if (row.length >= 6) verts += row.length >> 1;
  const b = new Buf(true, false, true, Math.max(64, verts)), c = hex3(colour);
  for (const row of rows) {
    let pts = ring(row, 0);
    if (pts.length < 3) continue;
    if (ringArea(row, 0) < 0) pts = pts.reverse();
    const base = b.n;
    for (const p of pts) b.v(p.x, ground(p.x, p.y) + lift, -p.y, c, p.x, p.y); // uv = metres (ground textures repeat in world space)
    for (const [a, d, e] of ShapeUtils.triangulateShape(pts, [])) b.i.push(base + a, base + d, base + e);
  }
  return b.out(false, false, true);
}

/** Borders along polygons (parks, water coping): flat coping ribbon on top + vertical drop skirt. */
export function polygonBorders(rows, topColour, sideColour, topLift, botLift, width, ground = () => 0, inWidth = 0, inward = false) {
  let verts = 0;
  for (const row of rows) if (row.length >= 6) verts += row.length >> 1;
  const b = new Buf(true, false, true, Math.max(64, verts * 8)), tc = hex3(topColour), sc = hex3(sideColour);
  const dOut = width - inWidth, dWall = inward ? -inWidth : dOut;
  for (const row of rows) {
    let pts = ring(row, 0);
    if (pts.length < 3) continue;
    if (ringArea(row, 0) < 0) pts = pts.reverse();
    const clean = [];
    for (const p of pts) {
      const prev = clean[clean.length - 1];
      if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) >= 0.15) clean.push(p);
    }
    if (clean.length > 1 && Math.hypot(clean[0].x - clean[clean.length - 1].x, clean[0].y - clean[clean.length - 1].y) < 0.15) clean.pop();
    const n = clean.length;
    if (n < 3) continue;
    const nx = [], ny = [], mx = [], my = [], wg = [];
    for (let i = 0; i < n; i++) {
      const A = clean[i], B = clean[(i + 1) % n], dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy) || 1;
      nx.push(dy / L); ny.push(-dx / L);
    }
    for (let i = 0; i < n; i++) {
      const p0 = (i - 1 + n) % n;
      let bx = nx[p0] + nx[i], by = ny[p0] + ny[i];
      const bl = Math.hypot(bx, by);
      if (bl < 1e-4) { bx = nx[i]; by = ny[i]; } else { bx /= bl; by /= bl; }
      const s = Math.min(1.8, 1 / Math.max(0.55, bx * nx[i] + by * ny[i]));
      mx.push(bx * s); my.push(by * s);
      wg.push(ground(clean[i].x, clean[i].y));
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, A = clean[i], B = clean[j], gA = wg[i], gB = wg[j];
      const axI = A.x - mx[i] * inWidth, ayI = A.y - my[i] * inWidth;
      const axO = A.x + mx[i] * dOut, ayO = A.y + my[i] * dOut;
      const bxI = B.x - mx[j] * inWidth, byI = B.y - my[j] * inWidth;
      const bxO = B.x + mx[j] * dOut, byO = B.y + my[j] * dOut;
      const t0 = b.v(axI, gA + topLift, -ayI, tc, axI, ayI);
      const t1 = b.v(axO, gA + topLift, -ayO, tc, axO, ayO);
      const t2 = b.v(bxO, gB + topLift, -byO, tc, bxO, byO);
      const t3 = b.v(bxI, gB + topLift, -byI, tc, bxI, byI);
      b.i.push(t0, t1, t2, t0, t2, t3);
      const wxA = A.x + mx[i] * dWall, wyA = A.y + my[i] * dWall;
      const wxB = B.x + mx[j] * dWall, wyB = B.y + my[j] * dWall;
      const sbA = b.v(wxA, gA + botLift, -wyA, sc, wxA, wyA);
      const sbB = b.v(wxB, gB + botLift, -wyB, sc, wxB, wyB);
      const stB = b.v(wxB, gB + topLift, -wyB, sc, wxB, wyB);
      const stA = b.v(wxA, gA + topLift, -wyA, sc, wxA, wyA);
      if (inward) b.i.push(sbB, sbA, stA, sbB, stA, stB);
      else b.i.push(sbA, sbB, stB, sbA, stB, stA);
    }
  }
  return b.out(false, false, true);
}

/** Ribbons along lines: rows [cls, x0, y0, …]; style(cls, row) → {w (m), c ("#hex"), lift, ground?, bridge?, bridgeLift?, wBase?, bridgeEl?,
 *  sides? {w, lift, d, c} (the d m high side faces of the band w m wide at that lift, off the bridges: the raised pavement
 *  is a slab, not a floating sheet; drawn with its kerb: stone, not stretched paving)}. */
export function ribbons(rows, style, ground = () => 0) {
  const st = rows.map((row) => style(row[0], row));
  let nv = 0; // (what they take exactly: a doubling holds three times a scene's kerbs while it is built)
  rows.forEach((row, i) => { if (st[i] && row.length >= 5) nv += (((row.length - 1) >> 1) - 1) * (st[i].sides ? 12 : 4); });
  const b = new Buf(true, false, true, Math.max(256, nv));
  for (const [r, row] of rows.entries()) {
    const s = st[r];
    if (!s) continue;
    const c = hex3(s.c), gFn = s.ground || ground, bl = s.bridgeLift || null;
    const wBase = s.wBase ?? s.w, wBr = s.bridgeW ?? s.w;
    const bel = s.bridgeEl ?? Math.min(wBase * 0.25, 1.2);
    for (let i = 1; i + 3 < row.length; i += 2) {
      const x0 = row[i], y0 = row[i + 1], x1 = row[i + 2], y1 = row[i + 3];
      const L = Math.hypot(x1 - x0, y1 - y0);
      if (L < 0.01) continue;
      const onBr = !!s.bridge || (!!bl && (bl(x0, y0) > 0.05 || bl(x1, y1) > 0.05 || bl((x0 + x1) * 0.5, (y0 + y1) * 0.5) > 0.05));
      const hw = (onBr ? wBr : s.w) / 2;
      const q = onBr ? bridgeRibbonCorners(x0, y0, x1, y1, hw, bel, gFn) : ribbonCorners(x0, y0, x1, y1, hw, gFn);
      const a = b.v(q[0], q[2] + s.lift, -q[1], c, q[0], q[1]);
      const d = b.v(q[3], q[5] + s.lift, -q[4], c, q[3], q[4]);
      const e = b.v(q[6], q[8] + s.lift, -q[7], c, q[6], q[7]);
      const f = b.v(q[9], q[11] + s.lift, -q[10], c, q[9], q[10]);
      b.i.push6(a, d, e, a, e, f);
      if (s.sides && !onBr) {
        const S = s.sides, sc = hex3(S.c), o = ribbonCorners(x0, y0, x1, y1, S.w / 2, gFn);
        const v = (k, z) => b.v(o[k], o[k + 2] + S.lift - z, -o[k + 1], sc, o[k], o[k + 1]);
        for (const [i, j] of [[3, 6], [9, 0]]) { const p = v(i, S.d), r = v(j, S.d), t = v(j, 0), u = v(i, 0); b.i.push6(p, r, t, p, t, u); }
      }
    }
  }
  return b.out(false, false, true);
}

/** Points inside polygons, about one per `area` m² (seeded, capped): trees in parks. Over the cap, every polygon gets
 *  its share (the density thinned evenly), not the first rows all of it (Hồ Gươm's shore came after the cap). */
export function scatter(rows, area, cap, r) {
  const out = [], total = rows.reduce((s, row) => s + Math.abs(ringArea(row, 0)), 0);
  area = Math.max(area, total / cap);
  for (const row of rows) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i + 1 < row.length; i += 2) { x0 = Math.min(x0, row[i]); x1 = Math.max(x1, row[i]); y0 = Math.min(y0, row[i + 1]); y1 = Math.max(y1, row[i + 1]); }
    const n = Math.min(400, Math.round(Math.abs(ringArea(row, 0)) / area));
    for (let k = 0, tries = 0; k < n && tries < n * 4 && out.length < cap; tries++) {
      const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0);
      if (inside(row, x, y)) { out.push([x, y]); k++; }
    }
  }
  return out;
}
export function inside(row, x, y, from = 0) {
  let c = false;
  const n = (row.length - from) >> 1;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = row[from + i * 2], yi = row[from + i * 2 + 1], xj = row[from + j * 2], yj = row[from + j * 2 + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
/**
 * Zebra crossings (G1.5) & QCVN 41:2019 stop bars (7.1): where two or more street pieces meet (shared end points,
 * classes <= 4), across each main street (class <= 3) a few metres back from the junction.
 */
export function zebras(roads, width, ground = () => 0, skipSpot = null) {
  const spots = zebraSpots(roads, width);
  return zebraBands(skipSpot ? spots.filter((z) => !skipSpot(z)) : spots, ground);
}

function pushExactQuad(b, ax, ay, bx, by, cx, cy, dx, dy, c, lift, ground) {
  const i0 = b.v(ax, ground(ax, ay) + lift, -ay, c, ax, ay);
  const i1 = b.v(bx, ground(bx, by) + lift, -by, c, bx, by);
  const i2 = b.v(cx, ground(cx, cy) + lift, -cy, c, cx, cy);
  const i3 = b.v(dx, ground(dx, dy) + lift, -dy, c, dx, dy);
  b.i.push(i0, i1, i2, i0, i2, i3);
}

function pushSegQuad(b, x0, y0, x1, y1, hw, c, lift, ground) {
  const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
  if (L < 0.01) return;
  const nx = (-dy / L) * hw, ny = (dx / L) * hw;
  pushExactQuad(b, x0 + nx, y0 + ny, x0 - nx, y0 - ny, x1 - nx, y1 - ny, x1 + nx, y1 + ny, c, lift, ground);
}

function pushRibbonQuad(b, x0, y0, x1, y1, hw, c, lift, ground) {
  if (Math.hypot(x1 - x0, y1 - y0) < 0.01) return;
  const q = ribbonCorners(x0, y0, x1, y1, hw, ground);
  const i0 = b.v(q[0], q[2] + lift, -q[1], c, q[0], q[1]);
  const i1 = b.v(q[3], q[5] + lift, -q[4], c, q[3], q[4]);
  const i2 = b.v(q[6], q[8] + lift, -q[7], c, q[6], q[7]);
  const i3 = b.v(q[9], q[11] + lift, -q[10], c, q[9], q[10]);
  b.i.push(i0, i1, i2, i0, i2, i3);
}

/**
 * QCVN 41:2019 crosswalks (7.3: 0.46 m white bars every 0.96 m, 3.2 m long) + Vạch 7.1 stop bars (0.32 m solid
 * white line 2.6 m upstream of the crosswalk across approaching lanes). Every shape emits quad pairs (% 6 indices).
 */
export function zebraBands(spots, ground = () => 0) {
  const b = new Buf(false, false, true, Math.max(64, (spots?.length || 0) * 60));
  const white = hex3("#f2f0e8"), lift = 0.25;
  for (const z of spots || []) {
    for (let o = -z.w / 2 + 0.55; o <= z.w / 2 - 0.5; o += 0.96) {
      const cx = z.x - z.uy * o, cy = z.y + z.ux * o;
      pushRibbonQuad(b, cx - z.ux * 1.6, cy - z.uy * 1.6, cx + z.ux * 1.6, cy + z.uy * 1.6, 0.23, white, lift, ground);
    }
    if (z.w >= 5.0) {
      // Vạch 7.1 stop line upstream of crosswalk (right half per approach; both directions on mid-block OSM crossings)
      const dirs = z.src === "osm" ? [1, -1] : [z.dir ?? 1];
      for (const dSign of dirs) {
        const sx = z.x - dSign * z.ux * 2.6, sy = z.y - dSign * z.uy * 2.6;
        const o0 = dSign > 0 ? -z.w / 2 + 0.28 : 0.15;
        const o1 = dSign > 0 ? -0.15 : z.w / 2 - 0.28;
        if (o1 - o0 > 0.6) {
          pushSegQuad(b, sx - z.uy * o0, sy + z.ux * o0, sx - z.uy * o1, sy + z.ux * o1, 0.16, white, lift, ground);
        }
      }
    }
  }
  return b.out(false, false, true);
}

/** Where zebras() draws its crossings: [{x, y, ux, uy, w, cls, row, dir}]. Pedestrians cross there (world/place.js). */
export function zebraSpots(roads, width) {
  const key = (x, y) => `${Math.round(x)},${Math.round(y)}`, n = new Map(), out = [], cells = new Map();
  for (const r of roads || []) if (r[0] <= 4 && r.length >= 5) for (const i of [1, r.length - 2]) n.set(key(r[i], r[i + 1]), (n.get(key(r[i], r[i + 1])) || 0) + 1);
  for (const r of roads || []) {
    if (r[0] > 3 || r.length < 5) continue;
    const p = pathOf(r, 1), w = width(r[0], r);
    if (p.len < 30 || !(w > 0)) continue;
    for (const [i, s, dir] of [[1, 6 + w * 0.4, -1], [r.length - 2, p.len - 6 - w * 0.4, 1]]) {
      if ((n.get(key(r[i], r[i + 1])) || 0) < 2) continue;
      const a = along(p, s, [0, 0, 0]), ux = Math.cos(a[2]), uy = Math.sin(a[2]);
      const ci = Math.floor(a[0] / 14), cj = Math.floor(a[1] / 14);
      let taken = false;
      for (let di = -1; di <= 1 && !taken; di++) for (let dj = -1; dj <= 1 && !taken; dj++) for (const z of cells.get((ci + di) * 65536 + cj + dj) || []) if ((z.x - a[0]) ** 2 + (z.y - a[1]) ** 2 < 196) { taken = true; break; }
      if (taken) continue; // one crossing per spot (a 14 m grid: the scan over every crossing was quadratic)
      const z = { x: a[0], y: a[1], ux, uy, w, cls: r[0], row: r, dir };
      out.push(z); const ck = ci * 65536 + cj; (cells.get(ck) || cells.set(ck, []).get(ck)).push(z);
    }
  }
  return out;
}
export { heightAt };

/** A copy of a line row [cls, x0, y0, …] shifted o metres to its left (rails either side of a track). */
export function offsetRow(row, o) {
  const out = [row[0]];
  for (let i = 1; i + 1 < row.length; i += 2) {
    const a = i > 1 ? i - 2 : i, b = i + 2 < row.length ? i + 2 : i;
    const dx = row[b] - row[a], dy = row[b + 1] - row[a + 1], L = Math.hypot(dx, dy) || 1;
    out.push(row[i] - (dy / L) * o, row[i + 1] + (dx / L) * o);
  }
  return out;
}

function pushDiamond76(b, cx, cy, ux, uy, col, lift, ground) {
  // QCVN 41:2019 Vạch 7.6 pedestrian-ahead warning diamond (2.4 m along road x 0.96 m wide)
  const L = 1.20, W = 0.48, t = 0.13;
  const nx = -uy, ny = ux;
  const pts = [
    [cx + ux * L, cy + uy * L],
    [cx + nx * W, cy + ny * W],
    [cx - ux * L, cy - uy * L],
    [cx - nx * W, cy - ny * W],
  ];
  const inPts = [
    [cx + ux * (L - t * 2.2), cy + uy * (L - t * 2.2)],
    [cx + nx * (W - t * 1.15), cy + ny * (W - t * 1.15)],
    [cx - ux * (L - t * 2.2), cy - uy * (L - t * 2.2)],
    [cx - nx * (W - t * 1.15), cy - ny * (W - t * 1.15)],
  ];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) & 3;
    pushExactQuad(b, pts[i][0], pts[i][1], inPts[i][0], inPts[i][1], inPts[j][0], inPts[j][1], pts[j][0], pts[j][1], col, lift, ground);
  }
}

function pushArrow93(b, cx, cy, ux, uy, turnSide, col, lift, ground) {
  // QCVN 41:2019 Vạch 9.3 directional pavement arrow (turnSide: 0 straight, +1 straight+right, -1 straight+left)
  const nx = -uy, ny = ux;
  const pt = (s, o) => [cx + ux * s + nx * o, cy + uy * s + ny * o];
  // Main stem (-1.30 .. +0.65 m)
  const p0 = pt(-1.30, 0), p1 = pt(0.65, 0);
  pushSegQuad(b, p0[0], p0[1], p1[0], p1[1], 0.085, col, lift, ground);
  // Tapered arrowhead (1 convex dart quad so index count stays multiple of 6)
  const tip = pt(1.35, 0), base = pt(0.55, 0), wingL = pt(0.45, 0.30), wingR = pt(0.45, -0.30);
  pushExactQuad(b, tip[0], tip[1], wingL[0], wingL[1], base[0], base[1], wingR[0], wingR[1], col, lift, ground);
  if (turnSide !== 0) {
    // Secondary branch turning right (-1 in left-normal o) or left (+1 in left-normal o)
    const sg = -turnSide;
    const b0 = pt(-0.35, 0), b1 = pt(-0.15, sg * 0.42);
    pushSegQuad(b, b0[0], b0[1], b1[0], b1[1], 0.07, col, lift, ground);
    const bt = pt(-0.02, sg * 0.66), bw1 = pt(-0.32, sg * 0.48), bw2 = pt(-0.06, sg * 0.24);
    pushExactQuad(b, bt[0], bt[1], bw1[0], bw1[1], b1[0], b1[1], bw2[0], bw2[1], col, lift, ground);
  }
}

/**
 * QCVN 41:2019 lane markings, edge lines (3.1), directional arrows (9.3), pedestrian-ahead diamonds (7.6),
 * and black-white painted kerbs (`bó vỉa sơn trắng đen`) along fitted road rows [cls, x0, y0, ...].
 */
export function markings(rows, lanes, ground = () => 0, rowGround = null) {
  const b = new Buf(false, false, true, Math.max(256, (rows?.length || 0) * 18));
  const YEL = hex3("#f3c948"), WHITE = hex3("#f1efe6"), EDGE = hex3("#eae8df");
  const KERB_BLK = hex3("#232629"), KERB_WHT = hex3("#ebe8dd");
  const mLift = PAVE.mark, kLift = PAVE.kerb + 0.004;
  const tmp = [0, 0, 0], tmp2 = [0, 0, 0];

  const emitLineSegs = (lineRow, hw, col, lift, s0, s1, rg) => {
    if (s1 <= s0 + 0.5) return;
    const pts = [];
    let d = 0;
    for (let i = 1; i + 3 < lineRow.length; i += 2) {
      const x0 = lineRow[i], y0 = lineRow[i + 1], x1 = lineRow[i + 2], y1 = lineRow[i + 3];
      const L = Math.hypot(x1 - x0, y1 - y0);
      if (L < 0.01) continue;
      const a = Math.max(s0, d), e = Math.min(s1, d + L);
      if (e > a + 0.1) {
        const t0 = (a - d) / L, t1 = (e - d) / L;
        const ax = x0 + (x1 - x0) * t0, ay = y0 + (y1 - y0) * t0;
        const bx = x0 + (x1 - x0) * t1, by = y0 + (y1 - y0) * t1;
        if (!pts.length || Math.hypot(ax - pts[pts.length - 1][0], ay - pts[pts.length - 1][1]) > 0.05) pts.push([ax, ay]);
        pts.push([bx, by]);
      }
      d += L;
    }
    if (pts.length < 2) return;
    let prevL = -1, prevR = -1;
    for (let k = 0; k < pts.length; k++) {
      const [px, py] = pts[k];
      let nx0 = 0, ny0 = 0, nx1 = 0, ny1 = 0, c0 = 0, c1 = 0;
      if (k > 0) {
        const dx = px - pts[k - 1][0], dy = py - pts[k - 1][1], L = Math.hypot(dx, dy);
        if (L > 1e-4) { nx0 = -dy / L; ny0 = dx / L; c0 = 1; }
      }
      if (k + 1 < pts.length) {
        const dx = pts[k + 1][0] - px, dy = pts[k + 1][1] - py, L = Math.hypot(dx, dy);
        if (L > 1e-4) { nx1 = -dy / L; ny1 = dx / L; c1 = 1; }
      }
      let nx = nx0 + nx1, ny = ny0 + ny1, nL = Math.hypot(nx, ny), scale = hw;
      if (nL < 1e-4) {
        nx = c1 ? nx1 : nx0; ny = c1 ? ny1 : ny0;
      } else {
        nx /= nL; ny /= nL;
        if (c0 && c1) {
          const dot = nx * nx1 + ny * ny1;
          scale = dot > 0.35 ? Math.min(hw * 1.6, hw / dot) : hw;
        }
      }
      const lx = px + nx * scale, ly = py + ny * scale;
      const rx = px - nx * scale, ry = py - ny * scale;
      const curL = b.v(lx, rg(lx, ly) + lift, -ly, col, lx, ly);
      const curR = b.v(rx, rg(rx, ry) + lift, -ry, col, rx, ry);
      if (prevL >= 0) b.i.push(prevL, prevR, curR, prevL, curR, curL);
      prevL = curL; prevR = curR;
    }
  };

  const emitDashed = (lineRow, hw, col, dash, gap, s0, s1, rg) => {
    const p = pathOf(lineRow, 1);
    for (let d = s0; d + dash < s1 && d < p.len; d += dash + gap) {
      along(p, d, tmp);
      along(p, Math.min(s1, d + dash), tmp2);
      pushRibbonQuad(b, tmp[0], tmp[1], tmp2[0], tmp2[1], hw, col, mLift, rg);
    }
  };

  for (const row of rows || []) {
    const c = row[0], w = row.w ?? ROAD_W[c];
    if (c > 3 || w < 5) continue;
    const rg = rowGround ? rowGround(row) : ground;
    const [f, bk] = lanes(row), n = f + bk;
    const p = pathOf(row, 1);
    const appEnd = c <= 1 && p.len > 40 ? 9 : 0;

    // 1. Centerlines (Vạch 1.1 dashed, 1.2 solid, 1.3 double yellow) & same-direction lane lines (2.1/2.2)
    for (let k = 1; k < n; k++) {
      const o = w / 2 - (k * w) / n, centre = bk > 0 && f > 0 && k === bk;
      if (centre && c <= 1 && n >= 4) {
        // Vạch 1.3 double solid yellow centerline
        for (const doff of [-0.13, 0.13]) {
          emitLineSegs(offsetRow(row, o + doff), 0.062, YEL, mLift, 0, p.len, rg);
        }
        continue;
      }
      const line = o ? offsetRow(row, o) : row;
      const hw = centre ? 0.075 : 0.065;
      const col = centre ? YEL : WHITE;
      const dash = 3, gap = centre ? 6 : 6.5;
      if (centre && (c <= 1 || (c === 2 && n >= 4))) {
        emitLineSegs(line, hw, col, mLift, 0, p.len, rg);
      } else {
        if (appEnd > 0) {
          emitLineSegs(line, hw, col, mLift, 1.5, appEnd, rg);
          emitLineSegs(line, hw, col, mLift, p.len - appEnd, p.len - 1.5, rg);
        }
        emitDashed(line, hw, col, dash, gap, appEnd > 0 ? appEnd + 2 : 2, p.len - (appEnd > 0 ? appEnd + 2 : 0), rg);
      }
    }

    // 2. Vạch 3.1 continuous white carriageway edge lines on primary/trunk boulevards (c <= 1, w >= 10)
    if (c <= 1 && w >= 10 && p.len > w + 6) {
      const eOff = w / 2 - 0.22, trim = w * 0.5 + 1.8;
      emitLineSegs(offsetRow(row, eOff), 0.065, EDGE, mLift, trim, p.len - trim, rg);
      emitLineSegs(offsetRow(row, -eOff), 0.065, EDGE, mLift, trim, p.len - trim, rg);
    }

    // 3. Vạch 9.3 directional arrows & Vạch 7.6 pedestrian-ahead diamonds on major street approaches
    if (c <= 2 && w >= 7.5 && p.len >= 38) {
      const sOff = w * 0.5 + 9.5;
      if (f > 0 && sOff < p.len - 6) {
        along(p, p.len - sOff, tmp);
        const ux = Math.cos(tmp[2]), uy = Math.sin(tmp[2]);
        for (let li = 0; li < f; li++) {
          const lo = w / 2 - (bk + li + 0.5) * (w / n);
          const turnSide = f >= 2 && li === f - 1 ? 1 : 0;
          pushArrow93(b, tmp[0] - uy * lo, tmp[1] + ux * lo, ux, uy, turnSide, WHITE, mLift, rg);
        }
        if (c <= 1 && w >= 10 && p.len >= 48) {
          const dOff = w * 0.5 + 15.5;
          along(p, p.len - dOff, tmp);
          const dux = Math.cos(tmp[2]), duy = Math.sin(tmp[2]);
          const dlo = w / 2 - (bk + Math.min(f - 1, Math.floor(f / 2)) + 0.5) * (w / n);
          pushDiamond76(b, tmp[0] - duy * dlo, tmp[1] + dux * dlo, dux, duy, WHITE, mLift, rg);
        }
      }
      if (bk > 0 && sOff < p.len - 6) {
        along(p, sOff, tmp);
        const ux = -Math.cos(tmp[2]), uy = -Math.sin(tmp[2]);
        for (let li = 0; li < bk; li++) {
          const lo = w / 2 - (li + 0.5) * (w / n);
          const turnSide = bk >= 2 && li === 0 ? 1 : 0;
          pushArrow93(b, tmp[0] - uy * lo, tmp[1] + ux * lo, ux, uy, turnSide, WHITE, mLift, rg);
        }
        if (c <= 1 && w >= 10 && p.len >= 48) {
          const dOff = w * 0.5 + 15.5;
          along(p, dOff, tmp);
          const dux = -Math.cos(tmp[2]), duy = -Math.sin(tmp[2]);
          const dlo = w / 2 - (Math.floor(bk / 2) + 0.5) * (w / n);
          pushDiamond76(b, tmp[0] - duy * dlo, tmp[1] + dux * dlo, dux, duy, WHITE, mLift, rg);
        }
      }
    }

    // 4. Black-and-white painted kerbs (`bó vỉa sơn trắng đen`): boulevard junction approaches (c <= 1)
    const kerbClear = w * 0.5 + 1.5;
    if (c <= 1 && p.len > kerbClear * 2 + 2) {
      const kOff = w / 2 + 0.175, blk = 5.0;
      const paintKerbSpan = (sA, sB) => {
        let idx = 0;
        for (let d = sA; d + 0.4 < sB; d += blk, idx++) {
          const dEnd = Math.min(sB, d + blk);
          along(p, d, tmp);
          along(p, dEnd, tmp2);
          const cCol = (idx & 1) === 0 ? KERB_WHT : KERB_BLK;
          const u0x = Math.cos(tmp[2]), u0y = Math.sin(tmp[2]);
          const u1x = Math.cos(tmp2[2]), u1y = Math.sin(tmp2[2]);
          if (Math.hypot(tmp2[0] - tmp[0], tmp2[1] - tmp[1]) < 0.25) continue;
          for (const sd of [-1, 1]) {
            const o = sd * kOff;
            const ax = tmp[0] - u0y * o, ay = tmp[1] + u0x * o;
            const bx = tmp2[0] - u1y * o, by = tmp2[1] + u1x * o;
            pushSegQuad(b, ax, ay, bx, by, 0.155, cCol, kLift, rg);
          }
        }
      };
      const cornerEnd = Math.min(kerbClear + 16.0, p.len * 0.45);
      paintKerbSpan(kerbClear, cornerEnd);
      paintKerbSpan(Math.max(cornerEnd + 1, p.len - cornerEnd), p.len - kerbClear);
    }
  }
  return b.out(false, false, true);
}

/** The top of drawn geometry: bufs [{position, index}] as ribbons() / polygons() give (three.js space: x, height, −y)
 *  → (x, y) → the highest triangle's height over map point (x, y), else −Infinity (a grid of `cell` m, built once). */
export function topOf(bufs, cell = 8) {
  const tris = [], grid = new Map(), key = (i, j) => i * 100003 + j;
  for (const b of bufs) {
    const P = b.position, I = b.index;
    for (let t = 0; t + 2 < I.length; t += 3) {
      const k = tris.length, q = [I[t], I[t + 1], I[t + 2]].flatMap((i) => [P[3 * i], P[3 * i + 1], -P[3 * i + 2]]); // (x, height, y)
      tris.push(q);
      const x0 = Math.min(q[0], q[3], q[6]), x1 = Math.max(q[0], q[3], q[6]), y0 = Math.min(q[2], q[5], q[8]), y1 = Math.max(q[2], q[5], q[8]);
      for (let a = Math.floor(x0 / cell); a <= Math.floor(x1 / cell); a++) for (let c = Math.floor(y0 / cell); c <= Math.floor(y1 / cell); c++) (grid.get(key(a, c)) || grid.set(key(a, c), []).get(key(a, c))).push(k);
    }
  }
  return (x, y) => {
    let best = -Infinity;
    for (const k of grid.get(key(Math.floor(x / cell), Math.floor(y / cell))) || []) {
      const [ax, ah, ay, bx, bh, by, cx, ch, cy] = tris[k], d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-12) continue;
      const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d, l3 = 1 - l1 - l2;
      if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue;
      const h = l1 * ah + l2 * bh + l3 * ch;
      if (h > best) best = h;
    }
    return best;
  };
}
