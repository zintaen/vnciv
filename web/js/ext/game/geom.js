// Role-play mode: plain-array geometry for the city diorama (positions, colours, indices), no WebGL, so node can test
// it (game.test.mjs). Coordinates in: local metres, x east, y north. Out: three.js space, x east, y up, z = -north.
import { inJunctions, mouthsNear } from "./world/mouths.js";
import { ShapeUtils, Vector2 } from "../../vendor/three/three.core.js";
import { heightOf, ringArea, heightAt, obb, styleOf, pathOf, along, lookKey, lookStyle, lookRoof } from "./logic.js";
import { makeRoof } from "./roofs.js";
import { free, reflectance as hex3, segDist } from "../../core/util.js";
import { crossHalf, HEM, joints, KERB_M, segGrid, SUNK, LANE_MIN, LANE_W, ROAD_W, STOREY_M, PAVE, ribbonCorners, bridgeRibbonCorners, bankReach } from "../../core/space.js";
import { T } from "../../core/streetplan.js";
import { BLOCK, KINDS, shapesJob } from "./planworker.js";
import { along as alongRow, arrow, lineSpec, markColour, markDoc, marks, speedClass } from "../../core/markings.js";

import { KIND, PITCHED, SIDE, against, bare, bays, before, frontOf, neighbours, pack as codes, ratio, typicalOf } from "./world/typical.js";

export { hex3 };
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
// A house nobody has measured yet (owner 2026-12-25): a plain block at its real place, footprint and height, in calm light
// plaster tones; no doors, windows, signs or balconies are invented. (opts.massing: false: the guessed fronts of before.)
const TONE = P(["#bbb2a1", "#b3b2ae", "#c1b198", "#c2afa4", "#aeb4a5", "#acb4b7"]); // (cream, grey, ochre, rose, sage, blue plasters: one brightness)
const toneAt = (x, y) => TONE[hsh(Math.round(x), Math.round(y)) % TONE.length], LIP = 0.35; // (m: the light band along a block's upper edge)
const ROOF_FLAT = P(["#bab1a2", "#ada598", "#c6bdb0", "#a49c92"]);
/** Tiles and sheets under sun, rain and dust: r 0 … 1, how old. One rule for every level, near and far. */
const aged = (c, r) => c.map((v, k) => v + ([0.26, 0.21, 0.17][k] - v) * (0.3 + 0.35 * r));
const NGOI = P(["#bc522e", "#ae472a", "#c8653c", "#a34c2c"]);
const TON = P(["#3f6f9a", "#a8432f", "#9aa0a3", "#4f7f5a", "#5f86a8"]);
const FRONTS = P(["#e9c14e", "#7fb2d2", "#f1eee4", "#9ccfb2", "#c8745a", "#e6d3a6", "#e2a294", "#b1b0aa", "#cf9540", "#c4d083", "#f4e3b0", "#8fa9b5"]), BRICK = P(["#b27c62", "#a6705a", "#bb8c72"]), CEMENT = P(["#a5a39c", "#97968f"]); // (typical town fronts: neighbours differ plainly; bare side walls)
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
    this.f = kit ? new Grow(Float32Array, cap ? cap * 2 : 1024) : null; this.at = null; // (at: [along, up, code, code] of the next vertex, world/typical.js: the first two go into its uv, the codes into `front`; null: no front)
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
      const f = this.f, fl = f.length, q = this.at; if (fl + 2 > f.a.length) f._grow(2);
      const fa = f.a; fa[fl] = q ? q[2] : 0; fa[fl + 1] = q ? q[3] : 0; f.length = fl + 2; if (q && q[2] && uv) { uv.a[uv.length - 2] = q[0]; uv.a[uv.length - 1] = q[1]; }
    }
    return id;
  }
  reset() {
    this.p.length = 0; this.c.length = 0;
    if (this.i) this.i.length = 0;
    if (this.uv) this.uv.length = 0;
    if (this.k) this.k.length = this.f.length = 0;
    this.tag = null;
  }
  dispose() { free(this.p.a, this.c.a, this.i?.a, this.uv?.a, this.k?.a, this.f?.a); }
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
      if (this.k) o.kitc = takeOrSlice(this.k), o.front = takeOrSlice(this.f);
      return o;
    }
    const o = { position: this.p.v.slice(), color: colorView ? this.c.v : this.c.v.slice() };
    if (colorView) o.colorScratch = true;
    if (this.i) o.index = this.p.length / 3 > 65535 ? this.i.v.slice() : new Uint16Array(this.i.v);
    if (this.uv) o.uv = this.uv.v.slice();
    if (this.k) o.kitc = this.k.v.slice(), o.front = this.f.v.slice();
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
        const k = key(a, b); (map.get(k) || map.set(k, []).get(k)).push(ax, ay, bx, by, (r.w ?? ROAD_W[r[0]] ?? 0) / 2);
      }
  }
  return function dist(x, y) {
    let best = 3600; dist.half = 0;
    const i0 = Math.floor(x / cell), j0 = Math.floor(y / cell);
    for (let a = i0 - 1; a <= i0 + 1; a++) for (let b = j0 - 1; b <= j0 + 1; b++) {
      const s = map.get(key(a, b));
      if (!s) continue;
      for (let q = 0; q < s.length; q += 5) {
        const ax = s[q], ay = s[q + 1], dx = s[q + 2] - ax, dy = s[q + 3] - ay, L = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)), ex = ax + dx * t - x, ey = ay + dy * t - y;
        const e = ex * ex + ey * ey; if (e < best) { best = e; dist.x = ex; dist.y = ey; dist.half = s[q + 4]; } // (and the way to it from here)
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
/** How high the flat top (or the eaves) of a house is drawn, m in the scene: ground is the one it was built on (logic/collide.js asks the same as buildings()). */
export function roofLevel(row, ground, tags = null, sloped = false) {
  const m = (row.length - 2) >> 1, tag = tags?.get(lookKey(row)), base = Math.min(tag?.min || 0, heightOf(row) - 1), h = heightOf(row) - base; let x = 0, y = 0, lo = Infinity, hi = -Infinity;
  for (let i = 0; i < m; i++) { const a = row[2 + 2 * i], b = row[3 + 2 * i]; x += a; y += b; if (sloped) { const g = ground(a, b); lo = Math.min(lo, g); hi = Math.max(hi, g); } }
  return sloped && hi - lo > 0.15 ? lo + base + (base > 0 ? h : Math.max(h, hi - lo + 2.5)) : ground(x / m, y / m) + base + h;
}
export function buildings(rows, ground = () => 0, opts = {}) {
  const sc = opts.scratch, keep = !!sc, metaOnly = !!opts.metaOnly, detail = opts.detail !== false, [part0, part1] = opts.part || [0, rows.length], count = Math.min(part1, rows.length) - part0; // (part: these rows alone, numbered and seen among them all: a tile in slices)
  const scratchPass = (slot, cap) => {
    if (slot) {
      slot.b.reset();
      for (const a of slot.idx) a.length = 0;
      return slot;
    }
    const rn = cap ? count : 0;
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
  const nearCap = metaOnly ? 0 : Math.min(2200000, count * (detail ? 115 : 32));
  const farCap = opts.withFar && !opts.far ? Math.min(600000, rows.length * 20) : 0;
  const near = metaOnly ? null : scratchPass(sc?.near, nearCap), b = near?.b, idx = near?.idx, kit = [], blocks = [];
  // opts.withFar: the far version too (`far`, what opts.far draws: {far, detail: false, blocks: false}), in the same pass
  const farAccum = !opts.far ? (opts.farInto || null) : null;
  const F = farAccum || (opts.withFar && !opts.far ? scratchPass(sc?.far, farCap) : null);
  const roadD = opts.roadD || (opts.roads ? roadIndex(opts.roads) : () => 99);
  const old = opts.old || oldFabric(rows, opts.zones);
  const tanks = [], styles = {};
  const all = opts.around || rows, near1 = opts.massing === false || opts.fronts === false ? null : opts.near || neighbours(all), k0 = opts.around || opts.near ? opts.from || 0 : 0, town = near1 && builtUp(all), org = opts.origin || [0, 0]; // (the houses round each one: world/typical.js)
  let n = 0, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const quad = (m, a, c, d, e) => idx[m].push6(a, c, d, a, d, e);
  rows.forEach((row, k) => {
    if (k < part0 || k >= part1) return;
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
    const box = obb(FLAT), glass = tag?.material === "glass" && h >= 24, st = glass ? "tower" : lookStyle(styleOf(row, box, Math.abs(area)), tag, h); // (glass: a tower known to be glass, by its OSM tag or a photo, keeps its glass front, never a plaster block)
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
    // where each wall ends below: under the open land as drawn there (opts.land: the scene's carved mesh, whose 30 m triangles lie well under a rise), else 0.3 m under the
    // ground, and DIP's rest under that (world/house_feet.test.mjs counts it)
    const under = (x, y) => Math.min(ground(x, y, k) - 0.3, opts.land?.(x, y, k) ?? Infinity) - (DIP - 0.3), feet = base > 0 || opts.far || metaOnly ? null : pts.map((p) => under(p.x, p.y));
    if (feet && opts.slopedGround) for (let i = 0; i < m; i++) { // (a long wall over a dip: both its ends go down by what the dip is deeper)
      const j = (i + 1) % m, A = pts[i], B = pts[j], n = Math.ceil(Math.hypot(B.x - A.x, B.y - A.y) / 3); let sag = 0;
      for (let q = 1; q < n; q++) { const t = q / n; sag = Math.max(sag, feet[i] + (feet[j] - feet[i]) * t - under(A.x + (B.x - A.x) * t, A.y + (B.y - A.y) * t)); }
      feet[i] -= sag; feet[j] -= sag;
    }
    const wallBot = feet && !row.posts ? Math.min(...feet) : gTopRef;
    const eavesH = isSloped ? (base > 0 ? h : Math.max(h, gMax - gMin + 2.5)) : h;
    const top0 = gTopRef + eavesH;
    const gAnchor = isSloped ? gMin : g;
    const pal = PAINT[st], paint = tag?.colour ? hex3(tag.colour.length === 4 ? "#" + [...tag.colour.slice(1)].map((c) => c + c).join("") : tag.colour) : pal[hsh(k, 1) % pal.length];
    const farStoreys = Math.max(1, Math.round(h / (st === "hall" ? 4.5 : STOREY_M)));
    const storeys = isSloped ? Math.max(1, Math.round(eavesH / (st === "hall" ? 4.5 : STOREY_M))) : farStoreys, fh = eavesH / storeys;
    const col = hsh(k, 2) % 8;
    if (opts.massing !== false && !glass) {
      const tone = row.film ? FILM : tag?.colour ? paint : toneAt(box.cx, box.cy);
      const t = near1 && !row.film && !row.posts && !base ? typicalOf({ st, type: tag?.type, h, area: Math.abs(area), W: box.W, L: box.L, town, region: opts.region }, ...(opts.place ? opts.place(box.cx, box.cy) : [org[0] + box.cx, org[1] + box.cy])) : null;
      if (t && t.kind === KIND.town && h >= 12 && bare(t) === 1) { // (four floors and up: no two brick sides near each other. ponytail: within one tile, in the rows' order, kept with near1 for its other slices and rebuilds; a pair over the tile's edge is not seen)
        const L = (near1.tall ||= []), d = L.map(([x, y]) => Math.hypot(x - box.cx, y - box.cy));
        if (!d.some((q) => q < 0.01)) { if (d.some((q) => q < 15)) while (bare(t) === 1) t.seed = (t.seed + 1) & 255; else L.push([box.cx, box.cy]); }
      }
      if (t) t.paint = tag?.colour ? paint : t.kind === KIND.works ? TON[t.seed % TON.length].map((c) => c * 0.4 + 0.33) : (t.kind === KIND.town ? FRONTS : t.kind === KIND.flats || t.kind === KIND.office ? PAINT.mid : t.kind === KIND.school ? SCHOOL : PAINT.house)[(t.seed * 7) % (t.kind === KIND.school ? SCHOOL.length : t.kind === KIND.town ? FRONTS.length : 9)].map((c, i) => c * 0.86 + tone[i] * 0.06);
      if (t) { const RS = (opts.roofs || ROOFS)[t.kind === KIND.works ? "hall" : t.kind === KIND.village || st === "house" ? "house" : "tube"]; t.roof = t.kind === KIND.flats || t.kind === KIND.office || t.kind === KIND.school && h > 12 ? "flat" : lookRoof(tag) ?? pickRoof(RS, t.r(5) * 100 * (t.kind === KIND.village ? Object.values(RS).reduce((a, b) => a + b, 0) / PITCHED : 1)); t.W = box.W; t.roofC = tag?.roofColour ? hex3(tag.roofColour) : (t.roof === "ngoi" || t.roof === "hip" ? NGOI : TON)[t.seed % 4]; if (!tag?.roofColour) { t.roofC = aged(t.roofC, t.r(90)); if (t.roof === "ngoi" || t.roof === "hip") { const w = 0.1 + 0.6 * t.r(91); t.roofC = t.roofC.map((c, i) => c * (1 - w) + [0.17, 0.095, 0.06][i] * w); } } } /* (tiles go brown with the years, no two roofs alike) */
      const afar = (P) => { if (!t) return null; let x = 0, y = 0, front = -1, most = -Infinity; for (const p of P) { x += p.x / P.length; y += p.y / P.length; } const road = roadD(x, y) < 60; // (far off: the wall that looks most straight at the nearest road, else the longest; no neighbours asked, what they hide is hidden)
        P.forEach((A, i) => { const B = P[(i + 1) % P.length], L = Math.hypot(B.x - A.x, B.y - A.y) || 1, s = L < 1.6 ? -1e9 : road ? ((B.y - A.y) * roadD.x - (B.x - A.x) * roadD.y) / L : L; if (s > most) { most = s; front = i; } }); return { t, free: P.map(() => OPEN), front, tight: false, street: P.map(() => false), roadD, lift: opts.lift || 0 }; };
      const facing = opts.far ? afar : (P) => { if (!t) return null; const look = (far) => P.map((A, i) => against(near1, k + k0, A, P[(i + 1) % P.length], far)), free = look(1.45); let front = frontOf(P, free, roadD), tight = false; if (front < 0) { const f2 = look(0.3); front = frontOf(P, f2, roadD); if ((tight = front >= 0)) free[front] = f2[front]; }
        if (front >= 0 && !tight) tight = [0.35, 0.6, 0.9, 1.15].some((d) => Math.max(...against(near1, k + k0, P[front], P[(front + 1) % P.length], d)) > 0); // (a thin corner between the two depths: nothing stands out there)
        const street = P.map((A, i) => { const B = P[(i + 1) % P.length], L = Math.hypot(B.x - A.x, B.y - A.y) || 1; return i !== front && roadD((A.x + B.x) / 2 + (2 * (B.y - A.y)) / L, (A.y + B.y) / 2 - (2 * (B.x - A.x)) / L) < 8; }); return { t, free, front, tight, street, roadD, lift: opts.lift || 0 }; }; // (tight: an alley under 1.4 m wide before the door: nothing stands out into it)
      if (F) farRow(F.b, F.idx, k, box, st, tag, tone, h, farStoreys, col, ground, opts.grid, true, afar);
      if (metaOnly) for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, -p.y); maxZ = Math.max(maxZ, -p.y); }
      else if (row.film && !opts.far) film(b, idx, pts, box, pts.map((p) => ground(p.x, p.y, k)), top0, feet);
      else massing(b, idx, pts, g, top0, tone, tag?.roofColour ? hex3(tag.roofColour) : null, opts.grid, h, opts.far ? 0 : Math.min(LIP, h / 4), !base && (isSloped || feet?.some((z) => z < g - 2 * DIP)) ? pts.map((p) => ground(p.x, p.y, k)) : null, row.posts, feet, row.dry, roadD, facing(pts)); // (over a bank's edge too: plain wall under the ground)
      n++;
      return;
    }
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
            ? aged(hsh(k, 5) % 2 ? NGOI[hsh(k, 9) % NGOI.length] : TON[hsh(k, 9) % TON.length], (hsh(k, 90) % 100) / 100)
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
      const rc = tag?.roofColour ? hex3(tag.roofColour) : aged(roof === "ngoi" || roof === "hip" ? NGOI[hsh(k, 9) % NGOI.length] : TON[hsh(k, 9) % TON.length], (hsh(k, 90) % 100) / 100);
      pitchedRoof(b, idx, pts, top0, roofObj, roof, rc, paint, detail ? MAT.DETAIL : -1);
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
/** A plain block over the ring pts (counter-clockwise) from y0 to y1: walls of bare plaster (one clean spot of the "plain"
 *  facade picture: its relief, no windows), a cement roof; the foot darker (G: by how near its neighbours stand), a light band
 *  `lip` m high along the upper edge. */
export const BARE = [(3 + 2.5 / 32) / 8, (3 + 4 / 32) / 8], BLOCK_UV = 0.4 / 256; // (the clean spot, and how far from it a wall's uv may go: farWindows)
const FLOOR = 1.2; // m: a house on posts, its floor over the water
const DIP = 0.35; // m: how far a wall goes under the ground it stands on: the open land beside it lies 0.3 m lower (world.js surface)
const LIME = [0.88, 0.82, 0.69]; // (that spot's own colour, linear: taken out of the paint)
/** A pitched roof (roofs.js) over the ring pts from the eaves top0: its gables, its fascia (in material slot `fascia`; -1: none), its planes. */
function pitchedRoof(b, idx, pts, top0, roofObj, roof, rc, paint, fascia, wall = MAT.ROOF) { // (wall: the gables' material; MAT.PLAIN: a typical house's own wall, its plaster laid upright)
  const m = pts.length, quad = (q, a, c, d, e) => idx[q].push6(a, c, d, a, d, e); let cx = 0, cy = 0; for (const p of pts) { cx += p.x / m; cy += p.y / m; }
  const fascC = setCol(_SC0, wall === MAT.PLAIN ? [0.3, 0.27, 0.24].map((v, k) => v + rc[k] * 0.12) : rc, 0.72); // (a typical house's eaves end in a board of cement or wood, not in more tile)
  const wallC = setCol(_SC1, paint, 0.95), gv = wall === MAT.PLAIN ? (x, y, z) => b.v(x, y, z, wallC, BARE[0], BARE[1]) : (x, y, z) => b.v(x, y, z, wallC); if (wall === MAT.PLAIN) for (let k = 0; k < 3; k++) wallC[k] = Math.min(1, wallC[k] / LIME[k]);
  const tonU = roof === "ton" || roof === "tonlow"; // sheet ridges run down the slope (u = 1000 + upSlope); tile rows across (u = along)
  for (let i = 0; i < m; i++) {
    const A = pts[i], B = pts[(i + 1) % m];
    const tops = roofObj.wallTop([A.x, A.y], [B.x, B.y]);
    const dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy);
    const wnx = L > 1e-6 ? dy / L : 0, wny = L > 1e-6 ? -dx / L : 0;
    if (tops.length === 3 && tops[0][1] <= 0.03 && tops[2][1] <= 0.03 && tops[1][1] > 0.03) {
      const [t1, h1] = tops[1];
      idx[wall].push3(
        gv(A.x, top0, -A.y),
        gv(B.x, top0, -B.y),
        gv(A.x + t1 * dx, top0 + h1, -(A.y + t1 * dy)),
      );
      continue;
    }
    let prevBot = -1, prevTop = -1;
    for (let s = 0; s < tops.length - 1; s++) {
      const [t0, h0] = tops[s], [t1, h1] = tops[s + 1];
      const x0 = A.x + t0 * dx, y0 = A.y + t0 * dy;
      const x1 = A.x + t1 * dx, y1 = A.y + t1 * dy;
      if (h0 > 0.03 && h1 > 0.03) {
        const a = prevBot >= 0 ? prevBot : gv(x0, top0, -y0);
        const e = prevTop >= 0 ? prevTop : gv(x0, top0 + h0, -y0);
        const c = gv(x1, top0, -y1);
        const d = gv(x1, top0 + h1, -y1);
        quad(wall, a, c, d, e);
        prevBot = c; prevTop = d;
      } else if (h0 > 0.03) {
        const a = prevBot >= 0 ? prevBot : gv(x0, top0, -y0);
        const e = prevTop >= 0 ? prevTop : gv(x0, top0 + h0, -y0);
        const c = gv(x1, top0, -y1);
        idx[wall].push(a, c, e);
        prevBot = c; prevTop = -1;
      } else if (h1 > 0.03) {
        const a = prevBot >= 0 ? prevBot : gv(x0, top0, -y0);
        const c = gv(x1, top0, -y1);
        const d = gv(x1, top0 + h1, -y1);
        idx[wall].push(a, c, d);
        prevBot = c; prevTop = d;
      } else {
        prevBot = -1; prevTop = -1;
      }
      if (fascia >= 0 && h0 <= 0.05 && h1 <= 0.05) {
        const ox0 = x0 + wnx * 0.03, oy0 = y0 + wny * 0.03;
        const ox1 = x1 + wnx * 0.03, oy1 = y1 + wny * 0.03;
        const drop = roof === "ton" ? 0.10 : 0.12;
        const yE0 = top0 + h0, yE1 = top0 + h1;
        const uv = fascia === MAT.PLAIN ? BARE : []; quad(fascia, b.v(ox0, yE0 - drop, -oy0, fascC, ...uv), b.v(ox1, yE1 - drop, -oy1, fascC, ...uv), b.v(ox1, yE1, -oy1, fascC, ...uv), b.v(ox0, yE0, -oy0, fascC, ...uv));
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
const ROOFS = { tube: { ngoi: 0.18, ton: 0.24 }, house: { hip: 0.45, tonlow: 0.2 }, hall: { tonlow: 0.7 } }; // (where the province is not known: infer.json roof.default)
/** The pitched roof of a typical house, its ridge at the house's own height: {obj, rise} or null (flat). */
function roofOf(t, pts, h) {
  if (t.roof === "flat" || t.W < 2.6 || h < 2.9) return null;
  const rise = Math.min(h - 2.7, t.roof === "tonlow" ? Math.min(1.8, t.W * 0.14) : t.roof === "ton" ? Math.min(1, t.W * 0.18) : Math.min(2.6, t.W * 0.3)); if (rise < 0.25) return null;
  const obj = makeRoof(pts.map((p) => [p.x, p.y]), [], t.roof === "ton" ? "skillion" : t.roof === "hip" ? "hipped" : "gabled", rise, 0.6, false); return obj && obj.rise > 0 ? obj : null;
}
const OPEN = [0, 0, 0]; // (a wall nobody stands before: against())
const END = 0.25; // m: how far what stands out keeps from the ends of its wall or bay (against() does not look at the last 0.2 m)
/** What stands out from a typical front, near by: a town house's balconies and its awning, a village house's porch, the step before a door over sloping ground; none of it over a carriageway (g.road: m from its edge), none lower than HEAD over the ground but the step (a porch hangs on arms: ponytail: posts once they are solid to those who walk). All of
 *  it lies before a wall nobody stands close to (against(): 1.4 m) and within that. g: the front {A, B, L, nx, ny, z0, h0, hu, n, nb, door}. */
function outworks(b, idx, t, g) {
  const { A, B, L, nx, ny, z0, h0, hu, n } = g, ux = (B.x - A.x) / L, uy = (B.y - A.y) / L, at = (u, d, z, c, up) => (up ? b.v(A.x + ux * u + nx * d, z, -(A.y + uy * u + ny * d), c.map((v, k) => Math.min(1, v / LIME[k])), BARE[0], BARE[1]) : b.v(A.x + ux * u + nx * d, z, -(A.y + uy * u + ny * d), c, CEM + 1000)), mul = (c, k) => c.map((v) => v * k);
  const face = (a, c, d, e, col, thin) => { const up = !thin && [0, 1].some((k) => a[k] === c[k] && c[k] === d[k] && d[k] === e[k]) /* (upright: the wall's plaster; laid flat it would run down it in streaks; thin: one leaf seen from both sides) */, v = [a, c, d, e].map((q) => at(q[0], q[1], q[2], col, up)); idx[up ? MAT.PLAIN : MAT.PITCH].push6(v[0], v[1], v[2], v[0], v[2], v[3]); };
  const box = (u0, u1, d0, d1, y0, y1, c, no = "") => { const has = (k) => !no.includes(k); /* (no: faces nobody sees: f front, t top, b bottom) */ if (has("f")) face([u0, d1, y0], [u1, d1, y0], [u1, d1, y1], [u0, d1, y1], c); if (has("t")) face([u0, d0, y1], [u0, d1, y1], [u1, d1, y1], [u1, d0, y1], mul(c, 1.04)); if (has("b")) face([u0, d0, y0], [u1, d0, y0], [u1, d1, y0], [u0, d1, y0], mul(c, 0.6)); face([u0, d0, y0], [u0, d1, y0], [u0, d1, y1], [u0, d0, y1], mul(c, 0.85)); face([u1, d1, y0], [u1, d0, y0], [u1, d0, y1], [u1, d1, y1], mul(c, 0.85)); };
  const tin = (q, col) => { const v = q.map(([u, d, z]) => b.v(A.x + ux * u + nx * d, z, -(A.y + uy * u + ny * d), col, 1000 + d, u)); idx[MAT.PITCH].push6(v[0], v[1], v[2], v[0], v[2], v[3]); }; // (a corrugated sheet, its ridges down the slope: pitchedRoof's tôn)
  const sheet = (u0, u1, d, y, dy, c) => { const lo = y - dy - 0.12; tin([[u0, 0.02, y], [u1, 0.02, y], [u1, d, y - dy], [u0, d, y - dy]], c); face([u0, d, lo], [u1, d, lo], [u1, d, y - dy], [u0, d, y - dy], mul(c, 0.8)); tin([[u0, 0.02, lo], [u1, 0.02, lo], [u1, d, lo], [u0, d, lo]], mul(c, 0.95)); face([u0, 0.02, lo], [u0, d, lo], [u0, d, y - dy], [u0, 0.02, y], mul(c, 0.7)); face([u1, d, lo], [u1, 0.02, lo], [u1, 0.02, y], [u1, d, y - dy], mul(c, 0.7)); }; // (an awning: closed, so it stands from below and from its ends too)
  const brace = (u, d, y, c, k = 0.5) => { const e = d * 0.85, w = 0.025; face([u, 0.02, y - k], [u, e, y - 0.03], [u, e, y], [u, 0.02, y - k + 0.06], c, true); face([u - w, 0.02, y - k], [u + w, 0.02, y - k], [u + w, e, y - 0.03], [u - w, e, y - 0.03], mul(c, 0.8)); }; // (a steel arm from the wall to the underside y of an awning; its foot clear of heads: k)
  const wall = t.paint, bw = L / g.nb, D = 0.9, rail = t.r(6) < 0.5 ? [0.5, 0.5, 0.48] : [0.07, 0.08, 0.08];
  const HEAD = 2.2, arm = (y) => Math.min(0.5, y - g.high - HEAD), over = g.road(1.15) > 0.1; // (arm: how far down the wall a steel arm goes from the height y)
  if (t.kind === KIND.town) {
    if (t.win === 0 || t.win === 1 && t.r(7) < 0.35) for (let k = 1; k < n; k++) {
      const y = z0 + h0 + (k - 1) * hu, u0 = END, u1 = bw - END; box(u0, u1, 0, D, y - 0.14, y, mul(wall, 0.95));
      if (t.rail < 2) { box(u0, u1, D - 0.1, D, y, y + 0.85, wall, "tb"); box(u0, u1, D - 0.14, D + 0.03, y + 0.85, y + 0.92, mul(wall, 1.05), "b"); for (const u of [u0, u1 - 0.1]) box(u, u + 0.1, 0, D - 0.1, y, y + 0.85, wall, "fb"); }
      else { face([u0, D, y + 0.9], [u1, D, y + 0.9], [u1, D, y + 0.95], [u0, D, y + 0.95], rail, true); face([u0, D - 0.06, y + 0.95], [u0, D, y + 0.95], [u1, D, y + 0.95], [u1, D - 0.06, y + 0.95], rail); face([u0, D - 0.03, y + 0.1], [u1, D - 0.03, y + 0.1], [u1, D - 0.03, y + 0.13], [u0, D - 0.03, y + 0.13], rail, true); const m = Math.max(3, Math.round((u1 - u0) / 0.3)); for (let i = 0; i <= m; i++) { const u = u0 + ((u1 - u0 - 0.025) * i) / m; face([u, D - 0.03, y], [u + 0.025, D - 0.03, y], [u + 0.025, D - 0.03, y + 0.9], [u, D - 0.03, y + 0.9], rail, true); } for (const u of [u0, u1]) for (const q of [0.12, 0.92]) face([u, 0, y + q - 0.03], [u, D, y + q - 0.03], [u, D, y + q], [u, 0, y + q], rail, true); }
    }
    if (over && z0 + Math.min(h0 - 0.35, 3.25) - 0.44 > g.high + HEAD + 0.12) for (let q = 0; q < g.nb; q++) { if (t.r(20 + q) > 0.42) continue; const c = AWNING[Math.floor(t.r(60 + q) * AWNING.length)].map((v) => v * 0.55 + 0.1), y = z0 + Math.min(h0 - 0.35, 3.25), d = 1.15, a = q * bw + END, e = (q + 1) * bw - END; sheet(a, e, d, y, 0.32, c); const m = Math.max(1, Math.round((e - a) / 2.5)); for (let i = 0; i <= m; i++) brace(a + 0.12 + ((e - a - 0.24) * i) / m, d, y - 0.44, rail, arm(y - 0.44)); } // (one outline over several houses: each its own awning, none before its neighbour's)
  } else if (t.kind === KIND.village && n === 1 && t.r(8) < 0.6 && L > 5 && over && z0 + Math.min(g.top - z0 - 0.1, 2.9) - 0.47 > g.high + HEAD + 0.12) {
    const c = t.roofC.map((v) => v * 0.7), y = z0 + Math.min(g.top - z0 - 0.1, 2.9), d = 1.3, m = Math.max(2, Math.round(L / 3)), E = L - END; sheet(END, E, d, y, 0.35, c);
    for (let i = 0; i <= m; i++) { const u = END + ((L - 2 * END - 0.12) * i) / m; brace(u + 0.06, d, y - 0.47, rail, arm(y - 0.47)); }
  }
  const u = ((g.door + 0.5) * L) / g.nb; if ((z0 - g.gd > 0.06 || t.kind === KIND.village) && z0 - g.gd < 0.6 && g.road(0.3) > 0.1) box(Math.max(END, u - 1.1), Math.min(L - END, u + 1.1), 0, 0.3, Math.min(g.low, g.gd) - 0.05, z0 + 0.02, [0.36, 0.35, 0.33], "b");
}
const SCHOOL = P(["#e3c56a", "#e8d08a", "#e6dcc0"]);
/** Is it a town: over 400 houses a square kilometre (web/data/catalog/infer.json "settlement")? */
function builtUp(rows) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const r of rows) { a = Math.min(a, r[2]); c = Math.max(c, r[2]); b = Math.min(b, r[3]); d = Math.max(d, r[3]); }
  return rows.length / Math.max(0.25, ((c - a) * (d - b)) / 1e6) >= 1500;
}
/** The walls of a house with a typical front (world/typical.js; W: {t, free, front}): below the ground its own colour, the ground
 *  storey, the storeys above. Its floor is level: on a slope it lies at the ground before its door. */
function walls(b, idx, pts, y0, y1, paint, G, h, lip, at, feet, W) {
  const { t, free, front, tight, street, roadD, lift } = W, m = pts.length, I = idx[MAT.PLAIN], id = [BARE[0], BARE[1]], F = Math.max(0, front), len = (i) => Math.hypot(pts[(i + 1) % m].x - pts[i].x, pts[(i + 1) % m].y - pts[i].y), baysOf = (i) => (t.kind === KIND.town && i === front && len(i) <= 6 ? 1 : Math.max(1, Math.round(len(i) / t.bay)));
  const nf = front < 0 ? baysOf(F) : bays(free[F], len(F), baysOf(F)) || 1, open = [...Array(Math.min(31, nf)).keys()].filter((q) => !before(free[F], q, nf)), door = !open.length ? 0 : t.kind === KIND.village || t.kind === KIND.office || t.kind === KIND.flats ? open.reduce((a, q) => (Math.abs(q + 0.5 - nf / 2) < Math.abs(a + 0.5 - nf / 2) ? q : a)) : open[t.seed % open.length], z0 = lift + (at ? at[F] + ((at[(F + 1) % m] - at[F]) * (door + 0.5)) / nf : y0); // (lift: how high the street tile's yards and pavements lie over the ground the house was set on, detail/draw.js LIFT: its floor begins there)
  const stands = front >= 0 && !tight && !Math.max(...free[front]) && len(F) > 2; if (!stands && t.kind === KIND.town && t.win === 0) t.win = 2; // (no balcony there: no door upstairs)
  const bs = t.kind === KIND.town ? bare(t) : 0, side1 = bs ? (bs === 1 ? BRICK : CEMENT)[t.seed % (bs === 1 ? 3 : 2)] : null;
  const H = Math.max(2.2, y1 - z0), n = t.kind === KIND.works ? 1 : Math.max(1, Math.min(Math.round(H / 3.3), Math.floor((H - 2.9) / 2.7) + 1)), one = n === 1 && H <= 5.3, w0 = n === 1 ? Math.min(6.2, H) : Math.min(t.h0, H - (n - 1) * 2.7), /* (a ground storey a door fits in) */ q0 = one ? 1 : ratio(w0, n > 1 ? (H - w0) / (n - 1) : Math.min(5.3, Math.max(2.4, H - w0))), hu = one ? H : n > 1 ? H / (q0 + n - 1) : w0 / q0, h0 = q0 * hu, up = (z) => (z - z0) / hu; // (up: storeys of the upper kind over the floor; the shader knows how many of them the ground storey takes, so one quad holds the whole wall)
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m, A = pts[i], B = pts[j], L = len(i); if (L < 0.05) continue;
    const ga = lift + (at ? at[i] : y0), gb = lift + (at ? at[j] : y0), fa = Math.min(ga - lift, feet ? feet[i] : ga), fb = Math.min(gb - lift, feet ? feet[j] : gb), x = (A.x + B.x) / 2, y = (A.y + B.y) / 2, nx = (B.y - A.y) / L, ny = -(B.x - A.x) / L;
    const shut = Math.max(...free[i]), own = i === front || street[i] || (!shut && t.kind !== KIND.town) ? t.paint : side1 || t.paint.map((c, q) => c * 0.35 + paint[q] * 0.6), a0 = G ? aoAt(G, x, y, 0.5, nx, ny) : 0.25, k1 = 1 - 0.36 * a0, tone = (k) => own.map((c, q) => Math.min(1, (c * k) / LIME[q])), c2 = tone(k1), c3 = tone(1 - 0.3 * (G ? aoAt(G, x, y, h - 0.5, nx, ny) : 0));
    const nb = i === front ? nf : baysOf(i), low = (q) => { const f = before(free[i], q, nb); let k = 0; if (f > 0) while (k < n && z0 + (k ? h0 + (k - 1) * hu : 0) + 0.8 < Math.max(ga, gb) + f / 10 + 0.4) k++; return k; }; // (above the neighbour's roof alone)
    const mix = (a, c, q) => a + (c - a) * q, runs = []; for (let q = 0; q < nb; q++) { const k = low(q), r = runs.at(-1); if (r && (r[2] === k || !lip)) { r[1] = q + 1; r[2] = Math.min(r[2], k); } else runs.push([q, q + 1, k]); }
    for (const [q0, q1, min] of runs) { // (the bays with the same neighbour before them; far off one leaf a wall)
    const side = min >= n || min > 15 || L < 1.6 ? SIDE.blank : i === front || (t.kind > KIND.village && t.kind !== KIND.hut && L > 6) ? SIDE.front : street[i] ? SIDE.street : SIDE.side, [ka, kb] = codes(t, side, L / nb, h0, hu, i === front ? door : 31, side === SIDE.blank ? 15 : min), u0 = q0 / nb, u1 = q1 / nb;
    const quad = (za, zb, wa, wb, p, q) => { if (wa <= za + 1e-4 && wb <= zb + 1e-4) return; const v = (s, z, z2, c) => { const x = mix(A.x, B.x, s), y = mix(A.y, B.y, s), h = mix(z, z2, s); b.at = [s * nb, up(h), ka, kb]; return b.v(x, h, -y, c, id[0], id[1]); }, a = v(u0, za, zb, p), c = v(u1, za, zb, p), d = v(u1, wa, wb, q), e = v(u0, wa, wb, q); I.push6(a, c, d, a, d, e); };
    quad(fa < ga - 0.01 ? fa : ga, fb < gb - 0.01 ? fb : gb, y1, y1, c2, c3); // (its foot's shade and what is under the ground: the shader)
    }
  }
  b.at = null;
  if (lip && stands) { b.at = [0, 0, 0, 1]; /* (no front of its own, but told from the walls: typical.test.mjs) */ const A = pts[F], B = pts[(F + 1) % m], L = len(F), gu = (q) => (at ? at[F] + (at[(F + 1) % m] - at[F]) * q : y0); outworks(b, idx, t, { road: (d) => Math.min(...[0, 0.5, 1].map((q) => roadD(A.x + (B.x - A.x) * q + (d * (B.y - A.y)) / L, A.y + (B.y - A.y) * q - (d * (B.x - A.x)) / L) - (roadD.half || 0))), A, B, L, nx: (B.y - A.y) / L, ny: -(B.x - A.x) / L, z0, h0, hu, n, nb: nf, door, top: y1, low: Math.min(gu(0), gu(1)), high: lift + Math.max(gu(0), gu(1)), gd: lift + Math.min(gu(Math.max(0, (door + 0.5) / nf - 1 / L)), gu(Math.min(1, (door + 0.5) / nf + 1 / L))) }); b.at = null; }
}
const CEM = 3000; // (u of a flat cement roof among the pitched ones, MAT.PITCH: lmdraw.js surfaced(); one draw a tile for both; 1000 more: a slab, smooth, without the roof's grit)
function massing(b, idx, pts, y0, y1, paint, roof, G, h, lip, at = null, posts = false, feet = null, dry = null, roadD = null, W = null) { // (at: the ground at each corner, on a slope: the foot goes up with it)
  if (posts) { // over the water: its floor FLOOR m up on square posts, one at each corner and every 3 m or so between
    const up = Math.min(FLOOR, (y1 - y0) / 3), z = feet ? Math.min(...feet) : y0 - DIP, c = [0.19, 0.17, 0.15], f = dry?.length ? Math.max(...dry.flatMap((d) => [d[2], d[5]])) + 0.02 : y0 + up, land = (x, y) => dry?.some(([ax, ay, , bx, by]) => segDist(x, y, ax, ay, bx, by) < 0.3), P = 0.11, /* (a part of it on land: its floor is level with that) */ B = idx[MAT.PITCH], cx = pts.reduce((s, p) => s + p.x, 0) / pts.length, cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    pts.forEach((A, i) => { const Q = pts[(i + 1) % pts.length], L = Math.hypot(Q.x - A.x, Q.y - A.y); if (L < 0.8) return; for (let k = 0, n = Math.max(1, Math.round(L / 3)); k < n; k++) {
      let x = A.x + ((Q.x - A.x) * k) / n, y = A.y + ((Q.y - A.y) * k) / n; if (land(x, y)) continue; const d = Math.hypot(cx - x, cy - y) || 1; x += ((cx - x) / d) * 0.25; y += ((cy - y) / d) * 0.25; // (inside the walls' line)
      for (const [ax, ay, bx, by] of [[-P, -P, P, -P], [P, -P, P, P], [P, P, -P, P], [-P, P, -P, -P]]) { const a = b.v(x + ax, z, -(y + ay), c, CEM), e = b.v(x + bx, z, -(y + by), c, CEM), g = b.v(x + bx, f, -(y + by), c, CEM), h2 = b.v(x + ax, f, -(y + ay), c, CEM); B.push6(a, e, g, a, g, h2); }
    } });
    const v0 = b.n; for (const p of pts) b.v(p.x, f, -p.y, c, CEM); for (const [p, q, s] of ShapeUtils.triangulateShape(pts, [])) B.push3(v0 + p, v0 + s, v0 + q); // (the floor from below)
    y0 = f; y1 = Math.max(y1, f + 2.5); at = feet = null;
  }
  let m = pts.length, low = at ? Math.min(...at) : y0, id = BARE[0] + (Math.floor(h * 1462 + paint[0] * 103400 + paint[1] * 42200) % 200 / 200) * BLOCK_UV, per = (BLOCK_UV / 64) * Math.round(h / STOREY_M) / (y1 - low), // (which block, which storey: materials.js farWindows)
     col = [0, 1, 2, 3].map(() => [0, 0, 0]), rc = roof || paint.map((c) => c * 0.92), foot = lip && h > 3 ? 1.5 : 0;
  const quad = (A, B, z0, z1, c0, c1, w0 = z0, w1 = z1) => { const v = (p, z, c) => b.v(p.x, z, -p.y, c, id, BARE[1] + Math.max(0, z - low) * per), a = v(A, z0, c0), c = v(B, w0, c0), d = v(B, w1, c1), e = v(A, z1, c1); // (z: at A, w: at B)
    idx[MAT.PLAIN].push6(a, c, d, a, d, e); };
  let mark = -1, best = Infinity; // the wall that carries the mark: the nearest to a road (away from the road, one with nothing close before it; no road: the longest)
  if (foot && !W) for (let i = 0; i < m; i++) { const A = pts[i], B = pts[(i + 1) % m], L = Math.hypot(B.x - A.x, B.y - A.y); if (L < 0.4) continue;
    const x = (A.x + B.x) / 2, y = (A.y + B.y) / 2, nx = (B.y - A.y) / L, ny = -(B.x - A.x) / L, d = roadD ? roadD(x + nx * 3, y + ny * 3) : 99, s = d - L / 1000 + (d > 8 && G && aoAt(G, x, y, 0.5, nx, ny) >= 0.45 ? 30 : 0); if (s < best) { best = s; mark = i; } }
  if (W) { const up = roofOf(W.t, pts, h), top = up ? y1 - up.rise * (lip ? 1 : 0.5) : y1; walls(b, idx, pts, y0, top, paint, G, h, lip, at, feet, W); if (up && lip) return pitchedRoof(b, idx, pts, top, up, W.t.roof, W.t.roofC, W.t.paint, -1, MAT.PLAIN); if (up) { y1 = top; rc = W.t.roofC; } /* (far off: flat, half as high, in its colour) */ }
  else for (let i = 0; i < m; i++) {
    const A = pts[i], B = pts[(i + 1) % m], L = Math.hypot(B.x - A.x, B.y - A.y);
    if (L < 0.05) continue;
    const ga = at ? at[i] : y0, gb = at ? at[(i + 1) % m] : y0, fa = feet ? feet[i] : y0, fb = feet ? feet[(i + 1) % m] : y0, la = at ? ga : fa, lb = at ? gb : fb;
    const x = (A.x + B.x) / 2, y = (A.y + B.y) / 2, nx = (B.y - A.y) / L, ny = -(B.x - A.x) / L;
    const a0 = G ? aoAt(G, x, y, 0.5, nx, ny) : 0.25, k1 = 1 - 0.36 * a0, k = [k1 * 0.76, k1, 1 - 0.3 * (G ? aoAt(G, x, y, h - 0.5, nx, ny) : 0), 1.12]; // the ground, the foot's end, under the edge, the edge
    for (let q = 0; q < 4; q++) for (let c = 0; c < 3; c++) col[q][c] = Math.min(1, (paint[c] * k[q]) / LIME[c]);
    if (at && feet) quad(A, B, fa, ga, col[0], col[0], fb, gb);
    if (foot) quad(A, B, la, ga + foot, col[0], col[1], lb, gb + foot);
    if (i === mark) { // the mark "not measured yet" (owner, HQ 259): a small plate with three strokes low at the wall's end
      const at1 = (u, d) => ({ x: A.x + ((B.x - A.x) * u) / L + nx * d, y: A.y + ((B.y - A.y) * u) / L + ny * d }), z = Math.max(ga, la) + 0.42, pale = [0.42, 0.41, 0.37].map((v, c) => v / LIME[c]), dark = [0.12, 0.12, 0.11]; quad(at1(0.05, 0.012), at1(0.27, 0.012), z, z + 0.15, pale, pale);
      const s = (u, up) => { const p = at1(u, 0.018); return b.v(p.x, z + up, -p.y, dark, id, BARE[1]); }; for (const u of [0.05, 0.09, 0.13]) { const p = s(u, 0), q = s(u + 0.02, 0), r = s(u + 0.14, 0.15), o = s(u + 0.12, 0.15); idx[MAT.PLAIN].push6(p, q, r, p, r, o); }
    }
    quad(A, B, foot ? ga + foot : la, y1 - lip, col[1], col[2], foot ? gb + foot : lb, y1 - lip);
    if (lip) quad(A, B, y1 - lip, y1, col[3], col[3]);
    if (lip) for (let f = 1, n = Math.round(h / STOREY_M); f < n; f++) { // a thin joint at each storey (STOREY_M): the size can be read off the wall
      const z = low + (f * (y1 - low)) / n, P2 = (p) => ({ x: p.x + nx * 0.012, y: p.y + ny * 0.012 }); for (let c = 0; c < 3; c++) col[0][c] = Math.min(1, (paint[c] * 0.62) / LIME[c]);
      quad(P2(A), P2(B), z - 0.05, z + 0.02, col[0], col[0]);
    }
  }
  if (posts) for (const [ax, ay, az, bx, by, bz] of dry || []) { for (let c = 0; c < 3; c++) col[0][c] = Math.min(1, (paint[c] * 0.72) / LIME[c]); quad({ x: ax, y: ay }, { x: bx, y: by }, az - DIP, y0, col[0], col[0], bz - DIP, y0); } // (where it stands on land: its wall, down to the ground)
  const v0 = b.n, R = idx[MAT.PITCH];
  for (const p of pts) b.v(p.x, y1, -p.y, rc, CEM);
  if (m === 4 && pts.every((p, i) => { const q = pts[(i + 1) % 4], r = pts[(i + 2) % 4]; return (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x) > 0; })) R.push6(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
  else for (const [a, c, d] of ShapeUtils.triangulateShape(pts, [])) R.push3(v0 + a, v0 + c, v0 + d);
}
/** A greenhouse over the ring pts (counter-clockwise; box: its obb; row.film: a street tile's glass_ms): tunnels side by side along its long side, one some BAY_M wide,
 *  pale film (MAT.DETAIL: the film material of detail/draw.js) on thin ribs over rows of a crop. gs: the ground at each corner, feet: where each wall ends below. */
export const FILM = [0.78, 0.81, 0.78];
const BAY_M = 8, ARCH = [0, 0.7, 1, 0.7, 0], RISE = 1.8, RIB_M = 4, STEEL = [0.36, 0.4, 0.39], BASE = [0.33, 0.3, 0.25], CROP = [0.12, 0.3, 0.06], SOIL = [0.27, 0.19, 0.12], BED = 0.7; // (illustrative, but for the outline and the height)
const side = (P, a, c, t, keep) => { const out = []; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], u = p.x * a + p.y * c - t, v = q.x * a + q.y * c - t; if (u * keep >= 0) out.push(p); if (u * v < 0) out.push(new Vector2(p.x + ((q.x - p.x) * u) / (u - v), p.y + ((q.y - p.y) * u) / (u - v))); } return out; };
/** (x, y) → the height, up more, of the plane that lies best over the corners' heights: only those are known everywhere (detail/worker.js cornerGround). */
function plane(pts, gs, up) {
  const n = pts.length, mx = pts.reduce((q, p) => q + p.x, 0) / n, my = pts.reduce((q, p) => q + p.y, 0) / n, mz = gs.reduce((q, z) => q + z, 0) / n; let xx = 0, xy = 0, yy = 0, xz = 0, yz = 0;
  pts.forEach((p, i) => { const x = p.x - mx, y = p.y - my, z = gs[i] - mz; xx += x * x; xy += x * y; yy += y * y; xz += x * z; yz += y * z; });
  const d = xx * yy - xy * xy, a = d > 1e-6 ? (xz * yy - yz * xy) / d : 0, c = d > 1e-6 ? (yz * xx - xz * xy) / d : 0;
  return (x, y) => mz + up + a * (x - mx) + c * (y - my);
}
function film(b, idx, ring, box, gs, y1, feet) {
  const pts = ring.map((p) => p.clone()), ax = -box.uy, ay = box.ux, mid = box.cx * ax + box.cy * ay, bays = Math.max(1, Math.round(box.W / BAY_M)), w = box.W / bays / 4, n = bays * 4, t0 = mid - box.W / 2;
  const z = (t) => { const k = Math.min(n, Math.max(0, (t - t0) / w)), i = Math.min(n - 1, Math.floor(k)), f = k - i; return y1 - RISE / 2 + RISE * (ARCH[i % 4] * (1 - f) + ARCH[(i % 4) + 1] * f); };
  const F = idx[MAT.DETAIL], R = idx[MAT.ROOF], T = (p) => p.x * ax + p.y * ay, tint = (k, g = 0) => [FILM[0] * k * (1 - 0.35 * g), FILM[1] * k, FILM[2] * k * (1 - 0.4 * g)], top = plane(pts, gs, 0.12);
  const on = (x, y) => { let q = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const A = pts[i], B = pts[j]; if (A.y > y !== B.y > y && x < ((B.x - A.x) * (y - A.y)) / (B.y - A.y) + A.x) q = !q; } return q; };
  const strip = (x0, y0, a0, a1, x1, y2, b0, b1, c) => { const v = b.v(x0, a0, -y0, c), q = b.v(x1, b0, -y2, c), r = b.v(x1, b1, -y2, c), u = b.v(x0, a1, -y0, c); R.push6(v, q, r, v, r, u); }; // (upright; the roof's material is seen from both sides)
  const bar = (x0, y0, z0, x1, y2, z1, hx, hy) => { const a = b.v(x0 - hx, z0, -(y0 - hy), STEEL), c = b.v(x0 + hx, z0, -(y0 + hy), STEEL), d = b.v(x1 + hx, z1, -(y2 + hy), STEEL), e = b.v(x1 - hx, z1, -(y2 - hy), STEEL); R.push6(a, c, d, a, d, e); };
  const ridge = (t) => 1 - Math.abs((((t - t0) / w) % 1 + 1) % 1 - 0.5) * 2, leaf = (k) => [0, 1, 2].map((q) => SOIL[q] + (CROP[q] - SOIL[q]) * k);
  const s0 = box.cx * box.ux + box.cy * box.uy - box.L / 2, ribs = Math.max(1, Math.round(box.L / RIB_M));
  for (let i = 0; i < n; i++) {
    const a = t0 + i * w, c = a + w, P = side(side(pts, ax, ay, a, 1), ax, ay, c, -1); if (P.length < 3) continue;
    const tris = ShapeUtils.triangulateShape(P, []), v0 = b.n; for (const p of P) { const t = T(p); b.v(p.x, z(t), -p.y, tint(0.84 + (0.2 * (z(t) - y1 + RISE / 2)) / RISE)); }
    for (const [q, r, u] of tris) F.push3(v0 + q, v0 + r, v0 + u);
    for (let e = 0; e < 2; e++) { // (a planted ridge a strip: earth in the furrow, leaves on the crown)
      const Q = side(side(P, ax, ay, a + (e * w) / 2, 1), ax, ay, a + ((e + 1) * w) / 2, -1); if (Q.length < 3) continue;
      const f0 = b.n; for (const p of Q) { const k = ridge(T(p)); b.v(p.x, top(p.x, p.y) + BED * k, -p.y, leaf(k)); }
      for (const [q, r, u] of ShapeUtils.triangulateShape(Q, [])) R.push3(f0 + q, f0 + r, f0 + u);
    }
    for (let k = 1; k < ribs; k++) { const s = s0 + (k * box.L) / ribs, x0 = box.ux * s + ax * a, y0 = box.uy * s + ay * a, x1 = box.ux * s + ax * c, y2 = box.uy * s + ay * c; if (on(x0 + ax * 0.05, y0 + ay * 0.05) && on(x1 - ax * 0.05, y2 - ay * 0.05)) bar(x0, y0, z(a) + 0.03, x1, y2, z(c) + 0.03, box.ux * 0.05, box.uy * 0.05); }
  }
  const eave = y1 - RISE / 2; let gate = -1, wide = 4; // (gate: the longest wall that closes the tunnels' ends has the door)
  pts.forEach((A, i) => { const B = pts[(i + 1) % pts.length], L = Math.hypot(B.x - A.x, B.y - A.y); if (L > wide && Math.abs((B.x - A.x) * ax + (B.y - A.y) * ay) > 0.8 * L) { wide = L; gate = i; } });
  pts.forEach((A, i) => {
    const j = (i + 1) % pts.length, B = pts[j], L = Math.hypot(B.x - A.x, B.y - A.y), ta = T(A), tb = T(B); if (L < 0.05) return;
    const cut = [0, 1]; for (let k = 1; k < n; k++) { const f = (t0 + k * w - ta) / (tb - ta); if (f > 0.001 && f < 0.999) cut.push(f); } cut.sort((p, q) => p - q);
    const ux = (B.x - A.x) / L, uy = (B.y - A.y) / L, at = (f, d = 0) => [A.x + (B.x - A.x) * f + uy * d, A.y + (B.y - A.y) * f - ux * d], gd = (f) => gs[i] + (gs[j] - gs[i]) * f, fz = (f) => (feet ? feet[i] + (feet[j] - feet[i]) * f : gd(f) - DIP), zt = (f) => z(ta + (tb - ta) * f), low = tint(0.8, 0.2), high = tint(0.97);
    for (let k = 0; k + 1 < cut.length; k++) {
      const f = cut[k], g = cut[k + 1], [x0, y0] = at(f), [x1, y2] = at(g), v = b.v(x0, fz(f), -y0, low), q = b.v(x1, fz(g), -y2, low), r = b.v(x1, zt(g), -y2, high), u = b.v(x0, zt(f), -y0, high); F.push6(v, q, r, v, r, u);
      strip(...at(f, 0.05), zt(f) - 0.12, zt(f) + 0.04, ...at(g, 0.05), zt(g) - 0.12, zt(g) + 0.04, STEEL); // (the arch along the wall's upper edge)
    }
    if (Math.abs(tb - ta) > w / 4) { // (the ridges' ends, closed)
      const q = [0, 1]; for (let k = 1; k < 2 * n; k++) { const f = (t0 + (k * w) / 2 - ta) / (tb - ta); if (f > 0.001 && f < 0.999) q.push(f); } q.sort((a, c) => a - c);
      for (let k = 0; k + 1 < q.length; k++) { const [f, e] = [q[k], q[k + 1]], [x0, y0] = at(f, -0.03), [x1, y2] = at(e, -0.03), g0 = top(x0, y0), g1 = top(x1, y2); strip(x0, y0, g0 - 0.3, g0 + BED * ridge(ta + (tb - ta) * f), x1, y2, g1 - 0.3, g1 + BED * ridge(ta + (tb - ta) * e), leaf(0.7)); }
    }
    const over = (h) => strip(...at(0, 0.05), h - 0.05, h + 0.05, ...at(1, 0.05), h - 0.05, h + 0.05, STEEL); over(eave - 0.05);
    const m = Math.max(1, Math.round(L / RIB_M)), row = (d, h0, h1, c) => { for (let k = 0; k < m; k++) strip(...at(k / m, d), gd(k / m) + h0, gd(k / m) + h1, ...at((k + 1) / m, d), gd((k + 1) / m) + h0, gd((k + 1) / m) + h1, c); };
    strip(...at(0, 0.04), fz(0), gd(0) + 0.4, ...at(1, 0.04), fz(1), gd(1) + 0.4, BASE); row(0.05, 1.45, 1.53, STEEL);
    for (let k = 0; k < m; k++) bar(...at(k / m, 0.05), fz(k / m), ...at(k / m, 0.05), zt(k / m), ux * 0.05, uy * 0.05);
    if (i === gate) { // a sliding door of two leaves
      const c = (Math.floor((L / 2 / RIB_M)) + 0.5) * RIB_M / L, e = 1.3 / L, y = gd(c), h = Math.min(2.6, eave - y - 0.2); for (const [p, q, k] of [[c - e, c, 0.9], [c, c + e, 1]]) strip(...at(p, 0.08), y, y + h, ...at(q, 0.08), y, y + h, [0.3 * k, 0.4 * k, 0.38 * k]);
      for (const p of [c - e, c, c + e]) bar(...at(p, 0.1), y, ...at(p, 0.1), y + h, ux * 0.05, uy * 0.05); strip(...at(c - e, 0.1), y + h - 0.05, y + h + 0.1, ...at(c + e, 0.1), y + h - 0.05, y + h + 0.1, STEEL);
    }
  });
}
/** A plain block's wall: {paint: its tone (linear), glass: a tower of glass}, by its ring in its own frame (as buildings() paints it). */
export function paintOf(ring, tags, h) {
  const tag = tags?.get(lookKey([0, 0, ...ring])), box = obb([...ring]);
  return { glass: tag?.material === "glass" && h >= 24, paint: tag?.colour ? hex3(tag.colour.length === 4 ? "#" + [...tag.colour.slice(1)].map((c) => c + c).join("") : tag.colour) : toneAt(box.cx, box.cy) };
}
/** One building as buildings() draws it with opts.far: the oriented box with a flat roof, no details (the same numbers:
 *  buildings(withFar).far equals buildings({far, detail: false, blocks: false}), game.test.mjs). */
const BOX4 = [[-1, -1], [1, -1], [1, 1], [-1, 1]], FAR4 = BOX4.map(() => new Vector2()); // (farRow's scratch corners: read at once, one set per module)
function farRow(b, idx, k, box, st, tag, paint, h, storeys, col, ground, G, plain = false, facing = null) {
  const pts = FAR4;
  BOX4.forEach(([a, c], i) => pts[i].set(box.cx + (box.ux * a * box.L - box.uy * c * box.W) / 2, box.cy + (box.uy * a * box.L + box.ux * c * box.W) / 2));
  let cx = 0, cy = 0;
  for (const p of pts) { cx += p.x; cy += p.y; }
  cx /= 4; cy /= 4;
  const g = ground(cx, cy, k);
  if (plain) return massing(b, idx, pts, g, g + h, paint, tag?.roofColour ? hex3(tag.roofColour) : null, G, h, 0, null, false, null, null, null, facing?.(pts));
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
        ? aged(hsh(k, 5) % 2 ? NGOI[hsh(k, 9) % NGOI.length] : TON[hsh(k, 9) % TON.length], (hsh(k, 90) % 100) / 100)
        : ROOF_FLAT[hsh(k, 6) % ROOF_FLAT.length];
  const base = b.n;
  for (const p of pts) b.v(p.x, top0, -p.y, rc0);
  idx[MAT.ROOF].push(base, base + 1, base + 2, base, base + 2, base + 3); // (a box's roof: two triangles, no earcut per building)
}

/** Flat polygons (water, parks): rows [x0, y0, …] lifted `lift` m above the ground, one colour; uv in metres. */
/** polygons' buffer for ground that is not level: cut along the terrain's own triangles (squares of `step` m from -half, the diagonal from north-east to south-west), so that a lawn
 *  lies on the hill and not across it from rim to rim; near a shore in halves down to step / 8, and nothing over water (wet(x, y), near(x, y): a shore within a few metres). A generator. */
export function* draped(rows, colour, lift, ground, { step, half, wet = null, near = () => false }) {
  const b = new Buf(true, false, true, 256), c = hex3(colour), by = (P, f) => { const o = []; P.forEach((p, i) => { const q = P[(i + 1) % P.length], u = f(p), v = f(q); if (u >= 0) o.push(p); if ((u > 0 && v < 0) || (u < 0 && v > 0)) { const t = u / (u - v); o.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } }); return o; };
  const dry = (P) => { const w = P.map((p) => wet(...p)); if (!w.includes(true)) return P; if (!w.includes(false)) return []; const o = []; P.forEach((p, i) => { const j = (i + 1) % P.length, q = P[j]; if (!w[i]) o.push(p); if (w[i] !== w[j]) { let [a, d] = w[i] ? [q, p] : [p, q]; for (let k = 0; k < 7; k++) { const m = [(a[0] + d[0]) / 2, (a[1] + d[1]) / 2]; if (wet(...m)) d = m; else a = m; } o.push(a); } }); return o; };
  const put = (P) => { if (P.length < 3) return; const n = b.n; for (const p of P) b.v(p[0], ground(p[0], p[1]) + lift, -p[1], c, p[0], p[1]); for (let k = 1; k + 1 < P.length; k++) b.i.push(n, n + k, n + k + 1); };
  const cells = (P, s, f) => { const xs = P.map((p) => p[0] + half), ys = P.map((p) => p[1] + half); for (let i = Math.floor(Math.min(...xs) / s); i * s < Math.max(...xs); i++) { const col = by(by(P, (p) => p[0] + half - i * s), (p) => (i + 1) * s - p[0] - half); if (col.length > 2) for (let j = Math.floor(Math.min(...ys) / s); j * s < Math.max(...ys); j++) { const q = by(by(col, (p) => p[1] + half - j * s), (p) => (j + 1) * s - p[1] - half); if (q.length > 2) f(q, i * s - half, j * s - half, s); } } };
  const two = (P, x, y, s) => { const d = (p) => p[0] - x - (p[1] - y); for (const k of [1, -1]) { const q = by(P, (p) => d(p) * k); put(wet ? dry(q) : q); } };
  const todo = [], lay = (q, x, y, s) => { if (wet && s > step / 7) for (let u = 0; u <= s; u += step / 8) for (let v = 0; v <= s; v += step / 8) if (near(x + u, y + v)) return cells(q, s / 2, (...a) => todo.push(a)); two(q, x, y, s); };
  for (const row of rows) { let pts = ring(row, 0); if (pts.length < 3) continue; if (ringArea(row, 0) < 0) pts = pts.reverse();
    for (const t of ShapeUtils.triangulateShape(pts, [])) { cells(t.map((k) => [pts[k].x, pts[k].y]), step, (...a) => todo.push(a)); for (let n = 1; todo.length; n++) { lay(...todo.pop()); if (n % 60 === 0) yield; } yield; } }
  return b.out(false, false, true);
}
export function polygons(rows, colour, lift, ground = () => 0, rowGround = null, isles = null, grid = 0) { // (grid: m; the surface has rowGround(k, x, y, false on its outline, else true) on the lines of such a grid too, not at its corners alone; two that share an edge have the same points there; isles(row) → the rings of dry land in it, left open)
  let verts = 0;
  for (const row of rows) if (row.length >= 6) verts += row.length >> 1;
  const b = new Buf(true, false, true, Math.max(64, verts)), c = hex3(colour);
  for (const [k, row] of rows.entries()) {
    let pts = ring(row, 0);
    if (pts.length < 3) continue;
    if (ringArea(row, 0) < 0) pts = pts.reverse();
    let P = pts, T = null;
    const H = (isles?.(row) || []).map((r) => ring(r, 0)).filter((r) => r.length >= 3);
    if (H.length) {
      const size = (r) => Math.abs(ShapeUtils.area(r)), whole = size(pts), left = H.reduce((q, r) => q - size(r), whole); if (left < 0.01 * whole) continue; // (all of it land)
      for (const r of [pts, ...H]) if (r.at(-1).equals(r[0])) r.pop();
      const Q = pts.concat(...H), t = ShapeUtils.triangulateShape(pts, H), got = t.reduce((q, [a, d, e]) => q + size([Q[a], Q[d], Q[e]]), 0);
      if (Math.abs(got - left) < 50 + 0.02 * whole) [P, T] = [Q, t]; // (else rings that cross each other: whole, as without isles)
    }
    const base = b.n;
    for (const p of P) b.v(p.x, (rowGround ? rowGround(k, p.x, p.y) : ground(p.x, p.y)) + lift, -p.y, c, p.x, p.y); // uv = metres (ground textures repeat in world space)
    const tris = T || ShapeUtils.triangulateShape(pts, []); if (!grid || !rowGround) { for (const [a, d, e] of tris) b.i.push(base + a, base + d, base + e); continue; }
    const key = (i, j) => (i < j ? i * 1e6 + j : j * 1e6 + i), rim = new Map(), ids = new Map(P.map((p, i) => [`${p.x.toFixed(3)},${p.y.toFixed(3)}`, base + i])); for (const t of tris) for (let i = 0; i < 3; i++) { const q = key(t[i], t[(i + 1) % 3]); rim.set(q, !rim.has(q)); }
    const strips = (poly, ax) => { // (a convex piece cut along the lines of one direction)
      const v = poly.map((p) => p[ax]), hi = Math.max(...v), out = []; let rest = poly;
      for (let c = (Math.floor(Math.min(...v) / grid + 1e-6) + 1) * grid; c < hi - 1e-4 && rest.length > 2; c += grid) { const L = [], R = []; rest.forEach((p, i) => { const q = rest[(i + 1) % rest.length], s = p[ax] - c, t = q[ax] - c; if (s <= 0) L.push(p); if (s >= 0) R.push(p); if (s * t < 0) { const [A, B] = p[0] < q[0] || (p[0] === q[0] && p[1] < q[1]) ? [p, q] : [q, p], f = (c - A[ax]) / (B[ax] - A[ax]), m = ax ? [A[0] + (B[0] - A[0]) * f, c] : [c, A[1] + (B[1] - A[1]) * f]; L.push(m); R.push(m); } }); out.push(L); rest = R; }
      out.push(rest); return out; };
    for (const t of tris) {
      const C = t.map((i) => [P[i].x, P[i].y]), shore = [0, 1, 2].filter((i) => rim.get(key(t[i], t[(i + 1) % 3]))).map((i) => [C[i], C[(i + 1) % 3]]), onRim = (x, y) => shore.some(([A, B]) => Math.abs((B[0] - A[0]) * (y - A[1]) - (B[1] - A[1]) * (x - A[0])) < 1e-3 * Math.hypot(B[0] - A[0], B[1] - A[1]));
      const id = ([x, y]) => { const q = `${x.toFixed(3)},${y.toFixed(3)}`; let i = ids.get(q); if (i === undefined) { ids.set(q, (i = b.n)); b.v(x, rowGround(k, x, y, !onRim(x, y)) + lift, -y, c, x, y); } return i; };
      for (const s of strips(C, 0)) if (s.length > 2) for (const q of strips(s, 1)) { const I = q.map(id).filter((v, i, l) => v !== l[(i + 1) % l.length]); for (let i = 1; i + 1 < I.length; i++) b.i.push(I[0], I[i], I[i + 1]); }
    }
  }
  return b.out(false, false, true);
}

export const TOLL_CLEAR = 5; // m under a toll station's roof (QCVN 41:2024 asks 4.75 m over a lane)
/** The roofs of toll stations: tolls [{ring: flat outline, posts: [[x, y]…]}] → a white slab with a blue band round it, TOLL_CLEAR over the highest ground under it, on square pillars. */
export function canopies(tolls, ground = () => 0) {
  const b = new Buf(true, false, true, 256), white = hex3("#e9ebec"), blue = hex3("#2f66a3"), under = hex3("#b9bdc0"), post = hex3("#c9cccd"), T = 0.9, P = 0.22;
  const quad = (x0, y0, x1, y1, z0, z1, c) => { const a = b.v(x0, z0, -y0, c), d = b.v(x1, z0, -y1, c), e = b.v(x1, z1, -y1, c), f = b.v(x0, z1, -y0, c); b.i.push6(a, d, e, a, e, f); };
  for (const { ring: r, posts } of tolls) {
    let pts = ring(r, 0); if (pts.length < 3) continue; if (ringArea(r, 0) < 0) pts = pts.reverse();
    const z = Math.max(...pts.map((p) => ground(p.x, p.y))) + TOLL_CLEAR, top = b.n; for (const p of pts) b.v(p.x, z + T, -p.y, white); const low = b.n; for (const p of pts) b.v(p.x, z, -p.y, under);
    for (const [i, j, k] of ShapeUtils.triangulateShape(pts, [])) { b.i.push3(top + i, top + j, top + k); b.i.push3(low + i, low + k, low + j); }
    pts.forEach((A, i) => { const Q = pts[(i + 1) % pts.length]; quad(A.x, A.y, Q.x, Q.y, z, z + T, blue); });
    for (const [x, y] of posts) { const g = ground(x, y) - 0.3; for (const [i, j, k, l] of [[-P, -P, P, -P], [P, -P, P, P], [P, P, -P, P], [-P, P, -P, -P]]) quad(x + i, y + j, x + k, y + l, g, z, post); }
  }
  return b.out(false, false, true);
}

/** Borders along polygons (parks, water coping): flat coping ribbon on top + vertical drop skirt. */
/** (no border along an edge `open` m or farther out: there the water goes on past the square, it is no shore) */
export function polygonBorders(rows, topColour, sideColour, topLift, botLift, width, ground = () => 0, inWidth = 0, inward = false, open = Infinity, every = Infinity) { // (every: on ground that is not level the border follows it that often, m)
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
    if (clean.length > 2 && every < Infinity) clean.splice(0, clean.length, ...clean.flatMap((A, i) => { const B = clean[(i + 1) % clean.length], k = Math.ceil(Math.hypot(B.x - A.x, B.y - A.y) / every); return Array.from({ length: Math.max(1, k) }, (_, t) => (t ? { x: A.x + ((B.x - A.x) * t) / k, y: A.y + ((B.y - A.y) * t) / k } : A)); }));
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
      if ((Math.abs(A.x) >= open && Math.abs(B.x) >= open && A.x * B.x > 0) || (Math.abs(A.y) >= open && Math.abs(B.y) >= open && A.y * B.y > 0)) continue;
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

/** The pieces (12 indices each) of an inward polygonBorders() whose land side is soft: soft(x, y) 4 m out from the piece's
 *  middle. No kerb stands on a beach. pos, idx: the mesh's own arrays. → [first index…]. */
export function softPieces(pos, idx, soft, m = 4) {
  const out = [];
  for (let k = 0; k + 11 < idx.length; k += 12) {
    const [a, b, c] = [idx[k] * 3, idx[k + 1] * 3, idx[k + 2] * 3], L = Math.hypot(pos[b] - pos[a], pos[b + 2] - pos[a + 2]) || 1;
    if (soft((pos[b] + pos[c]) / 2 + (m * (pos[b] - pos[a])) / L, -(pos[b + 2] + pos[c + 2]) / 2 - (m * (pos[b + 2] - pos[a + 2])) / L)) out.push(k);
  }
  return out;
}

/** What lies there instead: a slope of sand, wet at its foot, from w m out on the ground (low m under the kerb's top) to just under the water. */
export function softSlopes(pos, idx, at, w, low, sand, wet) {
  const b = new Buf(true, false, true, Math.max(64, at.length * 6)), dry = hex3(sand), damp = hex3(wet);
  for (const k of at) {
    const [A, a, c, C] = [idx[k], idx[k + 1], idx[k + 2], idx[k + 5]], col = (i, o) => { // (one end's three points, water → land; 1.5 m of it wet)
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], L = Math.hypot(pos[o * 3] - x, pos[o * 3 + 2] - z) || 1, ux = (pos[o * 3] - x) / L, uz = (pos[o * 3 + 2] - z) / L;
      return [[-0.6, -0.08, damp], [1.5, -0.12, damp], [w, -low, dry]].map(([d, h, q]) => b.v(x + ux * d, y + h, z + uz * d, q, x + ux * d, -(z + uz * d)));
    }, p = col(A, a), q = col(C, c);
    for (let j = 0; j < 2; j++) b.i.push(p[j], p[j + 1], q[j + 1], p[j], q[j + 1], q[j]);
  }
  return b.out(false, false, true);
}

const BED_HEM = 2.9; // m: a stream's bank goes on over a whole cell of the cut (2 m, aslant): the ground leaves out whole cells, and beside a bed in a rice field the floor under them showed as saw teeth
/** The cut hillside beside streets (core/space.js cutOf `banks`): from the pavement's edge up to where the hill, plane(x, y) as drawn, is met, and a hem on it
 *  over the cut's own edge. Earth, a wall of stone where it is as good as upright; a step of a hand or two is of the ground's own colour.
 *  town(x, y): built up there: a face of stone with a paved top, no earth and grass. street(x, y): in a carriageway; a post without a bank that stands in one goes down under it (a bank's last piece lay on the asphalt of a crossing, a brown square). */
export function cutBanks(banks, plane, ground = "#7d6c4a", HEM0 = HEM, town = null, street = null) {
  const b = new Buf(true, false, true, Math.max(64, banks.length * 3)), foot = hex3("#7d6c4a"), top = hex3("#64793f"), wall = hex3("#8d8880"), paved = hex3("#a39d92"), floor = hex3(ground), tone = (c, q) => { const k = Math.min(1, Math.max(0, q[5] * q[6] - 0.3) / 0.9); return c.map((v, i) => floor[i] + (v - floor[i]) * k); }; let was = null, low = null, on = false, px = 0, py = 0;
  // (a post on the line between its neighbours is left out: a street's side is long and even. SLACK, m: its foot, its top, the hem's end)
  const SLACK = [0.03, 0.03, 0.03, 0.3, 0.3, 0.1, 0.3, 0.3, 0.1];
  const post = (q) => { const [x, y, h, ux, uy, r, s] = q, hem = q[9] ? BED_HEM : HEM0, X = x + ux * r, Y = y + uy * r, hx = X + ux * hem, hy = Y + uy * hem, up = r > 0, z = up || !street?.(x + ux * hem / 2, y + uy * hem / 2) ? h : h - 0.8; return [x, y, z, X, Y, up ? h + s * r : z - 0.05, hx, hy, up ? plane(hx, hy) + 0.03 : z - 0.1]; };
  const even = (A, B, l) => l.every((P) => { const dx = B[0] - A[0], dy = B[1] - A[1], L = dx * dx + dy * dy; if (L < 0.01) return false; const t = ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / L; return t > 0 && t < 1 && P.every((v, i) => Math.abs(A[i] + (B[i] - A[i]) * t - v) < SLACK[i]); });
  const draw = (q, [, , h, X, Y, z, hx, hy, hz]) => {
    const [x, y, , ux, uy, r, s] = q, built = !!town?.(X, Y), stone = built || (q[8] ?? s) >= 8, up = r > 0;
    const v = [b.v(x, h - 0.05, -y, tone(stone ? wall : foot, q), x, y), b.v(X, z, -Y, tone(stone ? wall : top, q), X, Y + (stone ? h + s * r : 0)), b.v(hx, hz, -hy, tone(built ? paved : top, q), hx, hy)];
    if (was && (up || on)) for (let j = 0; j < 2; j++) if ((hx - px) * uy - (hy - py) * ux > 0) b.i.push6(was[j], v[j + 1], was[j + 1], was[j], v[j], v[j + 1]); else b.i.push6(was[j], was[j + 1], v[j + 1], was[j], v[j + 1], v[j]); // (its face up on either side of the street)
    if (low && (q[7] || low[7])) { const o = b.n; for (const k of [low, q]) for (const d of [0, 0.3]) b.v(k[0] - k[3] * d, k[2] - 0.05, -k[1] + k[4] * d, tone(foot, k), k[0], k[1]); b.i.push6(o, o + 2, o + 3, o, o + 3, o + 1); } low = q; // (a moved foot stands on a curve between its posts: a strip goes on under the pavement)
    was = v; on = up; px = hx; py = hy;
  };
  let A = null, B = null, mid = []; // (the last post drawn, the one waiting, those left out between)
  for (const q of banks) {
    if (!q) { if (B) draw(...B); was = low = A = B = null; mid = []; continue; }
    const P = [q, post(q)]; if (!A) { draw(...P); A = P; continue; }
    if (B) { mid.push(B[1]); if ((B[0][5] > 0) !== (A[0][5] > 0) || (q[5] > 0) !== (B[0][5] > 0) || (q[8] ?? q[6]) !== (B[0][8] ?? B[0][6]) || !even(A[1], P[1], mid)) { draw(...B); A = B; mid = []; } }
    B = P;
  }
  if (B) draw(...B);
  return b.out(false, false, true);
}
/** What closes the slits between them (core/space.js lay's rest: banks.rim, banks.fill): the hill's side, and pieces of ground. posts: cutBanks' own { position, index }. */
export function* cutHoles(banks, plane, posts, ground = "#7d6c4a", town = null) {
  const b = new Buf(true, false, true, 4096), foot = hex3("#7d6c4a"), top = hex3("#64793f"), wall = hex3("#8d8880"), floor = hex3(ground); let did = 0;
  const over = topOf([posts]), at = (x, y) => { const z = Math.min(banks.at(x, y), plane(x, y)), t = over(x, y); return t > -1e8 ? Math.min(z, t - 0.05) : z; }; // (a piece never stands out of a bank whose foot was moved)
  const R = banks.rim || []; for (let i = 0; i < R.length; i += 4) { if (++did % 32 === 0) yield; // (the hill's edge over a gap between two banks: its side, down under the lower ground)
    const x0 = R[i], y0 = R[i + 1], x1 = R[i + 2], y1 = R[i + 3], x = (x0 + x1) / 2, y = (y0 + y1) / 2, L = Math.hypot(x1 - x0, y1 - y0) || 1, u = ((y1 - y0) / L) * 0.12, v = ((x0 - x1) / L) * 0.12, z = plane(x, y); let t = -Infinity; for (const k of [0, 1, -1, 2.5, -2.5, 5, -5]) { t = Math.max(t, over(x + u * k, y + v * k)); if (z - t < 0.15) break; } if (z - t < 0.15) continue; // (a bank that rises through it within two feet closes it: the board stood alone before it)
    let low = t; if (!(t > -1e8)) { low = z; for (const [e, f] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) low = Math.min(low, banks.at(x + e * u + f * v, y + e * v - f * u)); } if (z - low < 0.15) continue;
    const o = b.n; for (const [X, Y, d] of [[x0, y0, 0], [x1, y1, 0], [x1, y1, 1], [x0, y0, 1]]) b.v(X, d ? low - 0.3 : plane(X, Y) + 0.02, -Y, d ? foot : top, X, Y); b.i.push6(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  const rows = (banks.fill || []).sort((a, c) => a[1] - c[1] || a[0] - c[0]);
  for (let i = 0; i < rows.length;) { if (++did % 32 === 0) yield; // (half metres in a row as one piece while they lie even)
    const [X, Y, deep = 0.02] = rows[i], tint = town?.(X, Y) ? wall : foot, z = [at(X, Y), at(X, Y + 0.5)]; let n = 1; const flat = (m) => { const e = [at(X + m / 2, Y), at(X + m / 2, Y + 0.5)]; for (let k = 1; k < m; k++) for (const j of [0, 1]) if (Math.abs(z[j] + ((e[j] - z[j]) * k) / m - at(X + k / 2, Y + j / 2)) > 0.04) return false; return true; };
    while (n < 16 && rows[i + n]?.[1] === Y && (rows[i + n][2] ?? 0.02) === deep && rows[i + n][0] === X + n / 2 && flat(n + 1)) n++;
    const o = b.n; for (const [u, v] of [[0, 0], [n / 2, 0], [n / 2, 0.5], [0, 0.5]]) { const x = X + u, y = Y + v, k = Math.min(1, Math.max(0, plane(x, y) - banks.at(x, y) - 0.3) / 0.9); b.v(x, at(x, y) - deep, -y, floor.map((c, q) => c + (tint[q] - c) * k), x, y); } b.i.push6(o, o + 1, o + 2, o, o + 2, o + 3); i += n;
  }
  return b.out(false, false, true);
}

/** The earth under a cut (core/space.js cutOf), a little deeper than its raster (each point as low as the lowest beside it) and up to the hill at its rim: seen only where the hill is left out and neither street nor bank covers it (the notch
 *  between two banks). For the street tiles; a scene's square closes these to the half metre with cutOf's `lay`, at a hundred times the work. */
export function* cutFloor({ n, step, half, z, edge }, hill, colour) {
  const b = new Buf(true, false, true, 2048), c = hex3(colour), top = hex3("#64793f"), /* (as the banks' upper edge: at its rim the floor is the hill's own height, and earth there stood in the grass as saw teeth) */ at = new Int32Array(n * n).fill(-1), over = new Int8Array(n * n);
  const h = (k) => over[k] || (over[k] = z[k] < 9e3 && hill((k % n) * step - half, Math.floor(k / n) * step - half) > z[k] ? 1 : -1);
  const v = (k) => { if (at[k] < 0) { const i = k % n, j = Math.floor(k / n), x = i * step - half, y = j * step - half; let low = hill(x, y), ex = 0, ey = 0; if (h(k) > 0) for (let q = Math.max(0, j - 1); q <= Math.min(n - 1, j + 1); q++) for (let p = Math.max(0, i - 1); p <= Math.min(n - 1, i + 1); p++) low = Math.min(low, z[q * n + p]); else for (let q = Math.max(0, j - 1); q <= Math.min(n - 1, j + 1); q++) for (let p = Math.max(0, i - 1); p <= Math.min(n - 1, i + 1); p++) if (h(q * n + p) > 0) { ex += i - p; ey += j - q; } const u = Math.min(1, Math.max(0, (hill(x, y) - low) / 1.5)); at[k] = b.v(x + 0.15 * Math.sign(ex), low - (h(k) > 0 ? 0.1 : 0.34) /* (at its rim as deep as the country's ground is drawn, and a hand in under it: one saw the sky between them) */, -y - 0.15 * Math.sign(ey), c.map((q, m) => top[m] + (q - top[m]) * u), x, y); } return at[k]; };
  // (edge: m to a water's bank, below 0 on the land. The bank begins on that line and not at the raster's next point: it stood as saw teeth of two metres along every river)
  const mids = new Map(), mid = (p, q) => { const id = p < q ? p * n * n + q : q * n * n + p; let m = mids.get(id); if (m === undefined) { const t = Math.min(1, Math.max(0, (edge[p] + 0.15) / (edge[p] - edge[q]))), x = ((p % n) + ((q % n) - (p % n)) * t) * step - half, y = (Math.floor(p / n) + (Math.floor(q / n) - Math.floor(p / n)) * t) * step - half; m = b.v(x, hill(x, y) - 0.34, -y, top, x, y); mids.set(id, m); } return m; };
  const parted = (K) => { if (!edge || !K.every((k) => Number.isFinite(edge[k]) && edge[k] > 0 === h(k) > 0) || K.every((k) => edge[k] > 0)) return false;
    const P = []; K.forEach((p, i) => { const q = K[(i + 1) % 4]; if (edge[p] > 0) P.push(v(p)); if (edge[p] > 0 !== edge[q] > 0) P.push(mid(p, q)); }); for (let i = 1; i + 1 < P.length; i++) b.i.push(P[0], P[i], P[i + 1]); return true; }; // (the land's part: the hill itself goes on to the bank there, detail/tilecut.js shoreRaster)
  for (let j = 0; j < n - 1; j++) { if (j % 40 === 39) yield "cut floor"; for (let i = 0; i < n - 1; i++) { const k = j * n + i; if (h(k) < 0 && h(k + 1) < 0 && h(k + n) < 0 && h(k + n + 1) < 0) continue; if (parted([k, k + 1, k + n + 1, k + n])) continue; b.i.push6(v(k), v(k + 1), v(k + n + 1), v(k), v(k + n + 1), v(k + n)); } }
  const o = b.out(false, false, true), at2 = new Int32Array(o.position.length / 3).fill(-1); for (let k = 0; k < at.length; k++) if (at[k] >= 0) at2[at[k]] = k;
  o.cells = { n, at: at2 }; return o; // (which point of the raster each of its points is: floorPieces)
}
/** The same floor in as few pieces as its heights allow: index: triangles of F (cutFloor: its position, color and cells), → an index of the same points. Cells that are whole and lie even (SLACK, m and shade)
 *  go together to rectangles, and a point is left out only where no piece beside it needs it, so that nothing opens between two. In a flat town every street is dug by a hand, and its floor was a third of all triangles. */
export function floorPieces(index, { position: p, color: c, cells }, SLACK = cells.slack ?? 0.02, MOST = 32) {
  const { n, at } = cells; let N = 0; for (let i = 0; i < at.length; i++) if (at[i] >= N) N = at[i] + 1; const T = new Int32Array((N >> 6) + 1); let pages = 1; /* (page 0: the empty one) */ for (let i = 0; i < index.length; i++) { const k = at[index[i]]; if (k >= 0 && !T[k >> 6]) T[k >> 6] = pages++; }
  const w0 = (k) => (T[k >> 6] << 6) | (k & 63), id = new Int32Array(pages << 6), half = new Uint8Array(pages << 6), out = [], rest = [], need = new Set(); // need: points a piece beside asks for; id: raster point → point of F; half: cell → which of its two triangles are there. Both only for the pages of 64 points in a row that a triangle touches: the medians' raster has 25 million points, 127 MB, nearly all of them empty
  for (let i = 0; i < index.length; i += 3) { const A = at[index[i]], B = at[index[i + 1]], C = at[index[i + 2]], q = A < 0 || C !== A + n + 1 && B !== A + n + 1 ? 0 : B === A + 1 && C === A + n + 1 ? 1 : B === A + n + 1 && C === A + n ? 2 : 0;
    if (!q) { rest.push(index[i], index[i + 1], index[i + 2]); for (const m of [A, B, C]) need.add(m); continue; } half[w0(A)] |= q; for (let j = 0; j < 3; j++) id[w0(at[index[i + j]])] = index[i + j]; }
  const full = (k) => half[w0(k)] === 3, R = [], order = []; for (let t = 0; t < T.length; t++) if (T[t]) for (let i = 0; i < 64; i++) if (half[(T[t] << 6) | i]) order.push((t << 6) | i);
  const even = (k, w, h) => { // (asked a hundred thousand times a tile: no lists, no calls)
    for (let m = 0; m < 6; m++) { const P = m < 3 ? p : c, o = m % 3, a = P[3 * id[w0(k)] + o], b = P[3 * id[w0(k + w)] + o], d = P[3 * id[w0(k + h * n)] + o], e = P[3 * id[w0(k + h * n + w)] + o]; if (Math.abs(a + e - b - d) > 2 * SLACK) return false; /* (twisted: either way of cutting it across) */
      for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) { const u = i / w, v = j / h; if (Math.abs((a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + e * u) * v - P[3 * id[w0(k + j * n + i)] + o]) > SLACK) return false; } } return true; };
  const row = (k, w, d) => { for (let i = 0; i < w; i++) if (!full(k + i * d)) return false; return true; };
  const grow = (k, first) => { const s = [1, 1]; for (const a of first ? [1, 0] : [0, 1]) while (s[a] < MOST) { const t = [...s]; t[a]++; if (!row(k + s[a] * (a ? n : 1), s[1 - a], a ? 1 : n) || !even(k, t[0], t[1])) break; s[a]++; } return s; };
  for (const k of order) { if (!full(k)) { if (half[w0(k)]) { const t = half[w0(k)] & 1 ? [k, k + 1, k + n + 1] : [k, k + n + 1, k + n]; out.push(...t); for (const q of t) need.add(q); } continue; }
    const a = grow(k, 0), b = grow(k, 1), [w, h] = a[0] * a[1] >= b[0] * b[1] ? a : b; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) half[w0(k + j * n + i)] = 0; R.push([k, w, h]); for (const q of [k, k + w, k + h * n, k + h * n + w]) need.add(q); }
  for (const [k, w, h] of R) { if (w * h === 1) { out.push(k, k + 1, k + n + 1, k, k + n + 1, k + n); continue; } // (its outline with the points on it that somebody needs, cut up ear by ear; never one that leaves a line behind: points of its longest side would lie on no corner)
    const P = [], side = (from, d, m) => { for (let i = 0; i < m; i++) if (!i || need.has(from + i * d)) P.push(from + i * d); }; side(k, 1, w); side(k + w, n, h); side(k + h * n + w, -1, w); side(k + h * n, -n, h);
    const X = (q) => (q - k) % n, Y = (q) => Math.floor((q - k) / n), twice = (a, b, d) => (X(b) - X(a)) * (Y(d) - Y(a)) - (X(d) - X(a)) * (Y(b) - Y(a)); let left = 2 * w * h;
    while (P.length > 3) { let e = -1, short = Infinity; for (let i = 0; i < P.length; i++) { const a = P.at(i - 1), d = P[(i + 1) % P.length], t = twice(a, P[i], d), L = (X(a) - X(d)) ** 2 + (Y(a) - Y(d)) ** 2; if (t > 0 && t < left && L < short) { short = L; e = i; } } const a = P.at(e - 1), d = P[(e + 1) % P.length]; out.push(a, P[e], d); left -= twice(a, P[e], d); P.splice(e, 1); }
    out.push(...P);
  }
  return Uint32Array.from(rest.concat(out.map((k) => id[w0(k)])));
}
/** {position, color, uv, index} without the points no triangle asks for. */
export function trimmed({ position: p, color: c, uv: u, index: I }) {
  const to = new Int32Array(p.length / 3).fill(-1), at = []; const index = Uint32Array.from(I, (v) => (to[v] < 0 ? (to[v] = at.push(v) - 1) : to[v])), take = (a, k) => { const o = new a.constructor(at.length * k); at.forEach((v, i) => { for (let m = 0; m < k; m++) o[i * k + m] = a[v * k + m]; }); return o; };
  return { position: take(p, 3), color: take(c, 3), uv: take(u, 2), index };
}
/** The triangles of a cutting's floor {position, index} (cutFloor) that can be seen: all but those that lie whole under one street. streets: segGrid of what is paved from edge to edge, no decks. */
export function floorSeen({ position: p, index: I }, streets) {
  const seen = [], last = (s) => s[6] + 4 === streets.rows[s[5]].length;
  for (let i = 0; i < I.length; i += 3) {
    const X = [0, 1, 2].map((k) => p[3 * I[i + k]]), Y = [0, 1, 2].map((k) => -p[3 * I[i + k] + 2]), x = (X[0] + X[1] + X[2]) / 3, y = (Y[0] + Y[1] + Y[2]) / 3, R = Math.max(...X.map((u, k) => Math.hypot(u - x, Y[k] - y))) + 0.1; let under = false;
    streets.visit(x, y, 0, (s) => { if (under) return; const dx = s[2] - s[0], dy = s[3] - s[1], L = Math.hypot(dx, dy); if (L < 0.05) return; const a = ((x - s[0]) * dx + (y - s[1]) * dy) / L;
      under = Math.hypot(((x - s[0]) * dy - (y - s[1]) * dx) / L, Math.max(-a, a - L, 0)) < s[4] - R && !(s[6] === 1 && a < R) && !(last(s) && a > L - R); }); // (at a street's end nothing beyond it: it is drawn square there)
    if (!under) seen.push(I[i], I[i + 1], I[i + 2]);
  }
  return I.constructor.from(seen);
}
/** Earth in the painted ground's look is drawn once: {position, index} → {paint: the triangles that wear it (wears(a, b, c): their corners' numbers), earth: the others, and those over which the picture lets something through}.
 *  through(x0, x1, y0, y1): is it see-through somewhere in there. (All was drawn twice: 220,000 triangles too many in a dense town.) */
export function paintedOnce({ position: p, index: I }, wears, through) {
  const paint = [], earth = [];
  for (let i = 0; i < I.length; i += 3) { const a = I[i], b = I[i + 1], c = I[i + 2], x = [p[3 * a], p[3 * b], p[3 * c]], y = [-p[3 * a + 2], -p[3 * b + 2], -p[3 * c + 2]], w = wears(a, b, c); if (w) paint.push(a, b, c); if (!w || through(Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y))) earth.push(a, b, c); }
  return { paint, earth: I.constructor.from(earth) };
}
/** The earth under the edges of the streets of `segs` (core/space.js levelRoads: a, b, hw, r) that stand over the hill, on(r): which rows; at(x, y): the ground as bankReach asks it, low(x, y): as it is.
 *  It starts under the carriageway, as the verge there has gaps too, and lies a hand's breadth inside the banks of ribbons and planMesh, whose pieces leave gaps at bends and where an outline is left out: the hill showed through as between planks. */
export function fillBanks(segs, on, at, low, { c, foot }) {
  const b = new Buf(true, false, true, 1024), cc = hex3(c), cf = hex3(foot);
  const way = (s) => { const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L, L]; }, turn = (s, q, p) => { // (out at a bend of the row: along the line that halves it, as its drawn corner; [across x, y, how much further])
    const [tx, ty] = way(s); if (!q || q.r !== s.r || Math.hypot(q[p].x - s[p === "a" ? "b" : "a"].x, q[p].y - s[p === "a" ? "b" : "a"].y) > 0.05) return [-ty, tx, 1]; const [ux, uy] = way(q), x = -ty - uy, y = tx + ux, L = Math.hypot(x, y); return L < 0.7 ? [-ty, tx, 1] : [x / L, y / L, Math.min(2, 2 / L)]; };
  segs = segs.filter((s) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) >= 0.05); // (a point told twice makes a piece without a direction: the edge beside it went out to twice its width, as a fin)
  const lanes = segGrid(segs.map((s) => [s.hw, s.a.x, s.a.y, s.b.x, s.b.y]), (r) => r[0]), other = (s, x, y) => { let hit = false; lanes.visit(x, y, 0, (q) => { const o = segs[q[5]]; if (hit || o === s) return; const dx = q[2] - q[0], dy = q[3] - q[1], t = ((x - q[0]) * dx + (y - q[1]) * dy) / (dx * dx + dy * dy); hit = t >= 0 && t <= 1 && Math.hypot(x - q[0] - t * dx, y - q[1] - t * dy) < o.hw - 0.5; }); return hit; }; // (not where the edge lies in another road's lane, or on the inside of a sharp bend in its own: patches of earth in the asphalt)
  segs.forEach((s, n) => {
    if (!on(s.r)) return; const [tx, ty, L] = way(s), m = Math.max(1, Math.ceil(L / 4)), A = turn(s, segs[n - 1], "b"), B = turn(s, segs[n + 1], "a"), ha = s.a.c + s.a.up, hb = s.b.c + s.b.up;
    for (const w of [1, -1]) { let was = null;
      for (let i = 0; i <= m; i++) {
        const t = i / m, [ox, oy, k] = i ? (i === m ? B : [-ty, tx, 1]) : A, ux = ox * w, uy = oy * w, x = s.a.x + (s.b.x - s.a.x) * t + ux * (s.hw * k - 0.03), y = s.a.y + (s.b.y - s.a.y) * t + uy * (s.hw * k - 0.03), h = ha + (hb - ha) * t + PAVE.verge - 0.03, [r, d] = bankReach(h, (q) => at(x + ux * q, y + uy * q)), deep = (r > 0 || h - low(x, y) > 0.6) && !other(s, x, y);
        const X = x + ux * r, Y = y + uy * r, in0 = Math.min(1.2, s.hw), v = deep ? [b.v(x - ux * in0, h, -y + uy * in0, cc, x - ux * in0, y - uy * in0), b.v(x, h, -y, cc, x, y), b.v(X, r ? Math.min(h - r * d, low(X, Y)) - 0.13 : low(x, y) - 0.2, -Y, cf, X, Y)] : null;
        if (was && v) for (const j of [0, 1]) if (w > 0) b.i.push6(was[j], v[j], v[j + 1], was[j], v[j + 1], was[j + 1]); else b.i.push6(was[j], v[j + 1], v[j], was[j], was[j + 1], v[j + 1]); was = v;
      } }
  });
  return b.out(false, false, true);
}
/** A ribbon's quads Q ([x, y, ground, lift] × 4 each; q: its whole outline) and its upright sides along o without what lies in shared squares; false where none does: then it is drawn whole. */
function clipped(b, plan, Q, s, c, q, o, gFn) {
  const E = o || q, xs = [q[0], q[3], q[6], q[9], E[0], E[3], E[6], E[9]], ys = [q[1], q[4], q[7], q[10], E[1], E[4], E[7], E[10]], i0 = Math.floor(Math.min(...xs) / T), i1 = Math.floor(Math.max(...xs) / T), j0 = Math.floor(Math.min(...ys) / T), j1 = Math.floor(Math.max(...ys) / T);
  const own = [], mid = (i, j) => plan.shared((i + 0.5) * T, (j + 0.5) * T); let any = false;
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (mid(i, j)) any = true; else own.push([i, j]);
  if (!any) return false;
  const cut = (P, k, at, sign) => { const out = []; for (let n = 0; n < P.length; n++) { const p = P[n], r = P[(n + 1) % P.length], d = (p[k] - at) * sign, e = (r[k] - at) * sign; if (d >= 0) out.push(p); if ((d > 0 && e < 0) || (d < 0 && e > 0)) { const t = d / (d - e); out.push([p[0] + (r[0] - p[0]) * t, p[1] + (r[1] - p[1]) * t, p[2] + (r[2] - p[2]) * t, p[3] + (r[3] - p[3]) * t]); } } return out; };
  for (const [i, j] of own) for (const [A, D, X, F] of Q) for (const tri of [[A, D, X], [A, X, F]]) {
    let P = cut(cut(cut(cut(tri, 0, i * T, 1), 0, (i + 1) * T, -1), 1, j * T, 1), 1, (j + 1) * T, -1); if (P.length < 3) continue;
    const base = b.n; for (const p of P) b.v(p[0], gFn(p[0], p[1]) + p[3], -p[1], c, p[0], p[1]); for (let n = 1; n + 1 < P.length; n++) b.i.push(base, base + n, base + n + 1);
  }
  if (o) for (const [k, m] of [[3, 6], [9, 0]]) { // (the sides, from line to line of the squares)
    const x = o[k], y = o[k + 1], dx = o[m] - x, dy = o[m + 1] - y, at = [0, 1]; for (const [p, d] of [[x, dx], [y, dy]]) if (Math.abs(d) > 1e-6) for (let n = Math.ceil(Math.min(p, p + d) / T); n * T < Math.max(p, p + d); n++) at.push((n * T - p) / d); at.sort((e, f) => e - f);
    for (let n = 0; n + 1 < at.length; n++) { const t0 = at[n], t1 = at[n + 1]; if (t1 - t0 < 1e-6 || plan.shared(x + (dx * (t0 + t1)) / 2, y + (dy * (t0 + t1)) / 2)) continue; skirt(b, [t0, t1].map((t) => [x + dx * t, y + dy * t, o[k + 2] + (o[m + 2] - o[k + 2]) * t + s.sides.lift]), s.sides, gFn); }
  }
  return true;
}
/** The upright side of a slab along [[x, y, top], [x, y, top]], d m deep or down to the ground (outside on the right of the way); a country road's (S.low): an earth bank. */
function skirt(b, [p, q], S, gFn) {
  if (S.low) {
    const c = hex3(S.c), lc = hex3(S.low), L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, ux = (q[1] - p[1]) / L, uy = (p[0] - q[0]) / L, R = [p, q].map(([x, y, h]) => bankReach(h, (d) => (S.at || gFn)(x + ux * d, y + uy * d)));
    if (R[0][0] || R[1][0]) { const f = [p, q].map(([x, y, h], i) => { const [r, s] = R[i], w = (i ? 0.3 : -0.3) * r, X = x + ux * r - uy * w, Y = y + uy * r + ux * w; return b.v(X, r ? Math.min(h - r * s, gFn(X, Y)) - 0.1 : Math.min(h - S.d, (S.ground || gFn)(x, y) - 0.2), -Y, lc, X, Y); }), /* (its foot goes on a little past both ends: at a bend the next piece runs out another way, and the hill showed between them as between planks) */ e = b.v(q[0], q[2], -q[1], c, q[0], q[1]), g = b.v(p[0], p[2], -p[1], c, p[0], p[1]); b.i.push6(f[0], f[1], e, f[0], e, g); return; }
  }
  const c = hex3(S.c), foot = ([x, y, h]) => Math.min(h - S.d, (S.ground || gFn)(x, y) - 0.2), v = (r, h) => b.v(r[0], h, -r[1], c, r[0], r[1]);
  const a = v(p, foot(p)), d = v(q, foot(q)), e = v(q, q[2]), f = v(p, p[2]); b.i.push6(a, d, e, a, e, f);
}

/** What planMesh asks the workers: the outlines of a plan's shared squares, in batches. Asked for as soon as the plan is there they are ready when its meshes are laid. A generator. */
export function* planJobs(plan, chunk = 0) {
  const M = T + 1, Z = new Float64Array(M * M), H = plan.ground, cls = Int8Array.from(plan.rows, (r) => r[0]), jobs = []; let batch = [], n = 0;
  const block = (t) => Math.floor((t.i * T) / BLOCK) * 100003 + Math.floor((t.j * T) / BLOCK), of = (t) => (chunk ? Math.floor((t.i * T) / chunk) * 1003 + Math.floor((t.j * T) / chunk) : 0), all = [...plan.tiles.values()].filter((t) => t.shared).sort((a, b) => of(a) - of(b) || block(a) - block(b)); let was = null, now = all[0];
  for (const t of all) {
    if (block(t) !== was) { was = block(t); if (batch.length > 11 || n > 100 || of(t) !== of(now)) { jobs.push([shapesJob(batch, cls, chunk > 0), now]); batch = []; n = 0; now = t; yield; } }
    // (the ground bends, a triangle does not: parts of 16 down to 1 m, each as good as flat)
    const X = t.i * T, Y = t.j * T, parts = [], z = (i, j) => { const k = j * M + i; return Z[k] === Z[k] ? Z[k] : (Z[k] = H(X + i, Y + j)); }; Z.fill(NaN);
    const part = (u, v, n) => { if (n > 1) { const a = z(u, v), b = z(u + n, v), c = z(u, v + n), d = z(u + n, v + n), st = n > 8 ? 2 : 1; let off = Math.abs(a + d - b - c) > 0.06; for (let j = 0; j <= n && !off; j += st) for (let i = 0; i <= n && !off; i += st) { const p = i / n, q = j / n; off = Math.abs(z(u + i, v + j) - (a * (1 - p) + b * p) * (1 - q) - (c * (1 - p) + d * p) * q) > 0.025; } if (off) { const m = n / 2; part(u, v, m); part(u + m, v, m); part(u, v + m, m); part(u + m, v + m, m); return; } } parts.push([u, v, n]); }; part(0, 0, T);
    batch.push({ t: { i: t.i, j: t.j, fine: t.fine, segs: t.segs, discs: t.discs, pairs: t.pairs, ramps: t.ramps }, parts, z: parts.length < 2 ? Float32Array.of(z(0, 0), z(T, 0), z(0, T), z(T, T)) : Float32Array.from(Z, (v, k) => (v === v ? v : H(X + (k % M), Y + Math.floor(k / M)))) }); n += parts.length;
    if (parts.length > 40) yield;
  }
  if (batch.length) jobs.push([shapesJob(batch, cls, chunk > 0), now]);
  return { jobs, of };
}
/** Two streets of different surfaces meet on the edge of the greater one's carriageway, as laid in life: put(b, q, o) adds the triangles of a road layer q (its points stand in b from o on), those that both share cut along that edge.
 *  (A point wore the colour of the nearest street, and a triangle of some metres between two of them ran from one into the other: a soft smear on the asphalt.) Pure. */
function seamed(plan, colour, H) {
  const tones = new Map(); plan.rows.forEach((row, r) => { if (!(row?.w > 0)) return; const c = colour(r), k = c.join(); let t = tones.get(k); if (!t) tones.set(k, (t = { c, cls: 99, rows: [] })); t.cls = Math.min(t.cls, row[0]); t.rows.push(row); });
  const L = [...tones.values()].sort((a, b) => a.cls - b.cls), of = new Map(L.map((t, i) => [t.c.join(), i])); if (L.length < 2) return null; for (const t of L) t.grid = segGrid(t.rows, (row) => row.w / 2);
  const kind = plan.rows.map((row, r) => of.get(colour(r).join()) ?? 0);
  return (b, q, o) => {
    const N = q.r.length, D = new Float64Array(L.length * N), F = new Float64Array(L.length * N); // (m · points + a point: how far off that surface's streets it lies, how far was looked: each point is in six triangles, and a look round a town's point 40 m wide took 5 s of its start)
    const off = (m, v, far) => { const k = m * N + v; if (F[k] && (D[k] < F[k] || F[k] >= far)) return D[k]; F[k] = far; return (D[k] = L[m].grid.clear(q.p[2 * v], q.p[2 * v + 1], far)); };
    for (let i = 0; i < q.i.length; i += 3) {
      if (!kind[q.r[q.i[i]]] && !kind[q.r[q.i[i + 1]]] && !kind[q.r[q.i[i + 2]]]) { b.i.push(o + q.i[i], o + q.i[i + 1], o + q.i[i + 2]); continue; } // (all on the greatest street)
      const V = [q.i[i], q.i[i + 1], q.i[i + 2]], K = V.map((v) => kind[q.r[v]]), low = Math.max(...K); let m = 0, f = null; const side = Math.min(40, 0.1 + Math.max(...[0, 1, 2].map((n) => Math.hypot(q.p[2 * V[n]] - q.p[2 * V[(n + 1) % 3]], q.p[2 * V[n] + 1] - q.p[2 * V[(n + 1) % 3] + 1])))); // (a corner further off than the triangle is long: none of it lies on that street)
      for (; m < low; m++) { f = V.map((v) => off(m, v, side)); if (Math.min(...f) < -0.02) break; }
      if (m >= low && K.every((k) => k === low)) { b.i.push(o + V[0], o + V[1], o + V[2]); continue; }
      const P = V.map((v, n) => [q.p[2 * v], q.p[2 * v + 1], q.l[v], m < low ? Math.max(-1e3, Math.min(1e3, f[n])) : 1]), rest = Math.max(...K);
      for (const [sign, tone] of [[-1, m], [1, rest]]) { const R = []; for (let n = 0; n < 3; n++) { const a = P[n], e = P[(n + 1) % 3], d = a[3] * sign, g = e[3] * sign; if (d >= 0) R.push(a); if ((d > 0 && g < 0) || (d < 0 && g > 0)) { const t = d / (d - g); R.push([0, 1, 2].map((k) => a[k] + (e[k] - a[k]) * t)); } }
        if (R.length < 3) continue; const at = R.map(([x, y, l]) => b.v(x, H(x, y) + l, -y, L[tone].c, x, y)); for (let n = 1; n + 1 < at.length; n++) b.i.push(at[0], at[n], at[n + 1]); }
    }
  };
}
/** The shared squares of a plan (core/streetplan.js streetPlan, with .ground) as meshes. road(row): a carriageway's colour; walk, kerb: theirs; sides: as ribbons'; verge: the
 *  sides of a country road's earth verge, c its colour. A generator, → {road, walk, kerb, side, verge}: buffers as ribbons' (side: the pavements' upright edges). chunk m: many such, one
 *  for each square of that side: [{road…, x, y: its middle}]. The outlines are worked out by a worker where there is
 *  one (planworker.js); here the ground's height is asked and laid under them. */
export function* planMesh(plan, { road, walk, kerb, sides, verge = null, chunk = 0, ahead = null }) { // (ahead: planJobs of the same plan and chunk, asked for earlier)
  const fresh = () => Object.fromEntries([...KINDS, "side"].map((k) => [k, new Buf(true, false, true, k === "verge" ? 256 : 1024)])), close = (B) => Object.fromEntries(Object.keys(B).map((k) => { const o = B[k].out(false, false, true); o.sides = k === "side" || k === "verge"; return [k, o]; }));
  let B = fresh(); const H = plan.ground, cw = hex3(walk), ck = hex3(kerb), cv = verge && hex3(verge.c), tone = new Map();
  const colour = (r) => { let c = tone.get(r); if (!c) tone.set(r, (c = hex3(road(plan.rows[r])))); return c; }, { jobs, of } = ahead || (yield* planJobs(plan, chunk)), made = []; const seam = seamed(plan, colour, H);
  const put = (t) => { made.push(Object.assign(close(B), { x: (Math.floor((t.i * T) / chunk) + 0.5) * chunk, y: (Math.floor((t.j * T) / chunk) + 0.5) * chunk })); B = fresh(); }; let last = null;
  for (const [job, t] of jobs) {
    if (chunk && last && of(t) !== of(last)) { put(last); yield; } last = t;
    while (!job.done()) yield "wait";
    const Q = job.take();
    for (const k of KINDS) {
      const q = Q[k], b = B[k]; if (!q) continue; const o = b.n, fixed = k === "walk" ? cw : k === "kerb" ? ck : k === "verge" ? cv : null; if (k === "verge" && !verge) continue;
      for (let i = 0, m = q.l.length; i < m; i++) { const x = q.p[i * 2], y = q.p[i * 2 + 1]; b.v(x, H(x, y) + q.l[i], -y, fixed || colour(q.r[i]), x, y); if (i % 1500 === 1499) yield; }
      if (k === "road" && seam) seam(b, q, o); else for (let i = 0; i < q.i.length; i++) b.i.push(o + q.i[i]);
      if (q.s.length) { const S = k === "verge" ? verge : sides, sb = k === "verge" ? b : B.side; for (let i = 0; i < q.s.length; i += 4) { skirt(sb, [[q.s[i], q.s[i + 1]], [q.s[i + 2], q.s[i + 3]]].map(([x, y]) => [x, y, H(x, y) + (k === "verge" ? PAVE.verge : k === "road" ? PAVE.road(5) : PAVE.walk)]), S, H); if (i % 1200 === 1196) yield; } }
      yield;
    }
  }
  if (!chunk) return close(B); if (last) put(last); return made;
}

/** Ribbons along lines: rows [cls, x0, y0, …]; style(cls, row) → {w (m), c ("#hex"), lift, ground?, bridge?, bridgeLift?, wBase?, bridgeEl?,
 *  in? (m: the band is two strips, from w `in` m wide out to w; liftIn: at their inner edges, for a kerb's slope), sides? {w, lift, d, c, low?, ground?} (ground: what they go down to, where the street itself is levelled; low: the colour a high one takes towards its foot, at(x, y): the ground its bank runs out to, as surfaceOf's `bank`; the side faces, d m high or down to the ground, of the band w m wide at that lift, off the bridges: the raised pavement
 *  is a slab, not a floating sheet; drawn with its kerb: stone, not stretched paving)}. */
export function ribbons(...a) { const g = ribbonSteps(...a); let r; do r = g.next(); while (!r.done); return r.value; }
/** The same in steps, for a page that draws meanwhile. */
export function* ribbonSteps(rows, style, ground = () => 0, plan = null) { // (plan: core/streetplan.js; its shared squares are left out, planMesh draws those)
  const st = rows.map((row) => style(row[0], row));
  let nv = 0; // (what they take exactly: a doubling holds three times a scene's kerbs while it is built)
  rows.forEach((row, i) => { if (st[i] && row.length >= 5) nv += (((row.length - 1) >> 1) - 1) * ((st[i].sides ? 8 : 0) + (st[i].in != null ? 8 : 4)); });
  const b = new Buf(true, false, true, Math.max(256, nv)), J = joints(rows); let did = 0;
  for (const [r, row] of rows.entries()) {
    const s = st[r];
    if (!s) continue; if ((did += row.length) > 160) { did = 0; yield "ribbons"; }
    const c = hex3(s.c), gFn = s.ground || ground, bl = s.bridgeLift || null;
    if (s.flush) for (const [i, j] of [[1, 3], [row.length - 2, row.length - 4]]) { const k = 3 * ((i - 1) >> 1), dx = row[i] - row[j], dy = row[i + 1] - row[j + 1], d = (Math.hypot(dx, dy) || 1) * (i === 1 ? -1 : 1); if (J[r][k] !== J[r][k] && s.flush(row[i], row[i + 1])) { J[r][k] = -dy / d; J[r][k + 1] = dx / d; J[r][k + 2] = 0; } } // (flush(x, y): an end that stops square there and does not reach on: a road's shoulder lay across the deck it climbs to, 3 m of earth)
    const wBase = s.wBase ?? s.w, wBr = s.bridgeW ?? s.w;
    const bel = s.bridgeEl ?? Math.min(wBase * 0.25, 1.2);
    for (let i = 1; i + 3 < row.length; i += 2) {
      const x0 = row[i], y0 = row[i + 1], x1 = row[i + 2], y1 = row[i + 3];
      const L = Math.hypot(x1 - x0, y1 - y0);
      if (L < 0.01) continue;
      const onBr = !!s.bridge || (!!bl && (bl(x0, y0) > 0.05 || bl(x1, y1) > 0.05 || bl((x0 + x1) * 0.5, (y0 + y1) * 0.5) > 0.05));
      const at = (w) => (onBr ? bridgeRibbonCorners(x0, y0, x1, y1, w / 2, bel, gFn, J[r], (i - 1) / 2) : ribbonCorners(x0, y0, x1, y1, w / 2, gFn, J[r], (i - 1) / 2)), q = at(onBr ? wBr : s.w), o = s.sides && !onBr && at(s.sides.w);
      const pt = (q, k, lift) => [q[k], q[k + 1], q[k + 2], lift], z = s.lift; let Q = [[0, 3, 6, 9].map((k) => pt(q, k, z))];
      if (s.in != null) { const p = at(s.in), y = s.liftIn ?? z, S = (side) => (onBr && s.sunk?.(x0, y0, x1, y1, side) ? [SUNK, SUNK] : [z, y]), [z1, y1_] = S(1), [z2, y2] = S(-1); Q = [[pt(q, 0, z1), pt(p, 0, y1_), pt(p, 9, y1_), pt(q, 9, z1)], [pt(p, 3, y2), pt(q, 3, z2), pt(q, 6, z2), pt(p, 6, y2)]]; }
      if (plan && !onBr && clipped(b, plan, Q, s, c, q, o, gFn)) continue;
      for (const P of Q) { const [a, d, e, f] = P.map((p) => b.v(p[0], p[2] + p[3], -p[1], c, p[0], p[1])); b.i.push6(a, d, e, a, e, f); }
      if (s.sides && !onBr) {
        const S = s.sides, sc = hex3(S.c);
        const lc = S.low && hex3(S.low), far = { 3: 0, 0: 3, 6: 9, 9: 6 }, v0 = (k, z) => { const top = o[k + 2] + S.lift, y = z ? Math.min(top - z, (S.ground || gFn)(o[k], o[k + 1]) - 0.2) : top, g = lc && z ? Math.min(1, Math.max(0, top - y - z) / 1.5) : 0; return b.v(o[k], y, -o[k + 1], g ? sc.map((q, n) => q + (lc[n] - q) * g) : sc, o[k], o[k + 1]); }, v = (k, z) => { // (a country road's: an earth bank out to the ground)
          if (!lc || !z) return v0(k, z); const m = far[k], d = Math.hypot(o[k] - o[m], o[k + 1] - o[m + 1]) || 1, ux = (o[k] - o[m]) / d, uy = (o[k + 1] - o[m + 1]) / d, top = o[k + 2] + S.lift, [r, s] = bankReach(top, (q) => (S.at || gFn)(o[k] + ux * q, o[k + 1] + uy * q)); if (!r) return v0(k, z);
          const x = o[k] + ux * r, y = o[k + 1] + uy * r; return b.v(x, Math.min(top - r * s, gFn(x, y)) - 0.1, -y, lc, x, y); }; // (down into the ground: across a hillside the road is level and its edge stood metres over the slope, a board in the air)
        for (const [i, j] of [[3, 6], [9, 0]]) { const p = v(i, S.d), r = v(j, S.d), t = v(j, 0), u = v(i, 0); b.i.push6(p, r, t, p, t, u); }
      }
    }
  }
  const o = b.out(false, false, true); if (st.some((q) => q?.sides)) o.sides = true; // (materials.js geo: upright faces among the flat ones)
  return o;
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
/** For polygons' isles: which of `rings` lie in a row, by a place half a metre inside each of their sides (their own corners lie on the row's outline where two waters meet round an island, or where both were cut at one box's side). */
export const islesIn = (rings) => rings && ((row) => rings.filter((r) => {
  const n = r.length; let a = 0, k = 0; for (let i = 0; i < n; i += 2) a += r[i] * r[(i + 3) % n] - r[(i + 2) % n] * r[i + 1];
  for (let i = 0; i < n; i += 2) { const dx = r[(i + 2) % n] - r[i], dy = r[(i + 3) % n] - r[i + 1], q = (0.5 * Math.sign(a)) / (Math.hypot(dx, dy) || 1); k += inside(row, r[i] + dx / 2 - dy * q, r[i + 1] + dy / 2 + dx * q) ? 1 : -1; }
  return k > 0;
}));
/** inside(row, x, y) for a ring asked very often (a river of a thousand corners): the same answer from the edges at that y alone. */
export function insideOf(row) {
  let lo = Infinity, hi = -Infinity; for (let i = 1; i < row.length; i += 2) { lo = Math.min(lo, row[i]); hi = Math.max(hi, row[i]); }
  const n = row.length >> 1, N = Math.min(512, n), step = (hi - lo) / N || 1, bands = Array.from({ length: N + 1 }, () => []), at = (y) => Math.floor((y - lo) / step);
  for (let i = 0, j = n - 1; i < n; j = i++) { const a = row[i * 2 + 1], b = row[j * 2 + 1]; for (let k = at(Math.min(a, b)); k <= at(Math.max(a, b)); k++) bands[k].push(row[i * 2], a, row[j * 2], b); }
  return (x, y) => { if (!(y >= lo && y <= hi)) return false; const q = bands[at(y)]; let c = false; for (let i = 0; i < q.length; i += 4) if ((q[i + 1] > y) !== (q[i + 3] > y) && x < ((q[i + 2] - q[i]) * (y - q[i + 1])) / (q[i + 3] - q[i + 1]) + q[i]) c = !c; return c; };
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
 * The crossings (marking 7.3: bars of 40 cm, 60 cm apart, as long as core/space.js crossHalf says) with the stop line of 7.1 (stopLineW) 1.5 m before them across
 * the approaching half; the sizes are the table's (data/signs/markings.json). Every shape is quads (% 6 indices).
 */
export function zebraBands(spots, ground = () => 0) {
  const b = new Buf(false, false, true, Math.max(64, (spots?.length || 0) * 60)), M = markDoc()?.marks;
  if (!M) return b.out(false, false, true);
  const Z = M["7.3"], S = M["7.1"], white = hex3(markColour(Z.colour)), lift = PAVE.mark + 0.005, bar = Z.stripe[0] / 100, step = bar + Z.gap / 100;
  for (const z of spots || []) {
    const line = stopLineW(z.cls), behind = S.before_crossing[0] / 100 + line / 2, half = crossHalf(z), h = half - bar * 0.3, back = z.line ? 0 : half + behind; // (h: ribbonCorners lengthens a strip by 0.6 of its half width at each end) // (a stop line alone: world/lane_marks.js)
    if (!z.line) for (let n = Math.floor((z.w - (z.cls === 4 ? 1.6 : 0.6) - bar) / step), o0 = (-n * step) / 2, i = 0; i <= n; i++) {
      const o = o0 + i * step, cx = z.x - z.uy * o, cy = z.y + z.ux * o;
      const at = (f) => [cx + z.ux * h * f, cy + z.uy * h * f], g = (f) => ground(...at(f)), g0 = g(-1), g1 = g(1);
      const bent = Math.max(...[-0.5, 0, 0.5].map((f) => Math.abs(g(f) - g0 - ((g1 - g0) * (f + 1)) / 2))), parts = bent > 0.005 && bent < 0.5 ? Math.ceil(h / 0.2) : 1; // (where the road bends under it, in pieces of 0.4 m: one straight stripe lay under the road but for its ends; over 0.5 m it is a wall, no bend)
      const laid = parts === 1 ? ground : (x, y) => { const e = ground(x, y), f = ((x - cx) * z.ux + (y - cy) * z.uy) / h; return Math.max(e, Math.min(e + 0.02, g0 + ((g1 - g0) * (f + 1)) / 2)); }; // (in a dip up to 2 cm over the ground, towards the straight stripe: the drawn road is coarser than the ground asked here and hid the pieces)
      for (let k = 0; k < parts; k++) pushRibbonQuad(b, ...at((2 * k) / parts - 1), ...at((2 * k + 2) / parts - 1), bar / 2, white, lift, laid);
    }
    if (z.w >= 5.0) {
      const dirs = z.stops ?? [z.dir ?? 1]; // (the right half of each approach, the whole width of a one-way street: world/heads.js)
      for (const dSign of dirs) {
        const sx = z.x - dSign * z.ux * back, sy = z.y - dSign * z.uy * back;
        const o0 = dSign > 0 || z.full ? -z.w / 2 + 0.55 : 0.15; // (it ends before the gutter: no paint on a grating; so do a lane's stripes, before its covered channel)
        const o1 = dSign < 0 || z.full ? z.w / 2 - 0.55 : -0.15;
        if (o1 - o0 > 0.6) {
          pushSegQuad(b, sx - z.uy * o0, sy + z.ux * o0, sx - z.uy * o1, sy + z.ux * o1, line / 2, white, lift, ground);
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

/** A copy of a line row [cls, x0, y0, …] shifted o metres (or o[k] at its point k) to its left (rails either side of a track, painted lines). */
export function offsetRow(row, o) {
  const out = [row[0]];
  for (let i = 1; i + 1 < row.length; i += 2) {
    const a = i > 1 ? i - 2 : i, b = i + 2 < row.length ? i + 2 : i;
    const dx = row[b] - row[a], dy = row[b + 1] - row[a + 1], L = Math.hypot(dx, dy) || 1;
    const m = o.length ? o[(i - 1) / 2] : o;
    out.push(row[i] - (dy / L) * m, row[i + 1] + (dx / L) * m);
  }
  return out;
}

/** A painted line [cls, x0, y0, …] with its corners rounded: a curve from half a piece before each to half a piece after it, at most `off` m from the corner (the edge line lies 0.3 m in from the kerb, which keeps the
 *  map's straight pieces). A road's bend is mapped in pieces of 5 to 30 m, and its lines had their corners. */
export function roundLine(row, off = 0.25) {
  if (row.length < 7) return row; const out = [row[0], row[1], row[2]];
  for (let i = 3; i + 3 < row.length; i += 2) {
    const x = row[i], y = row[i + 1], ax = row[i - 2] - x, ay = row[i - 1] - y, bx = row[i + 2] - x, by = row[i + 3] - y, A = Math.hypot(ax, ay), B = Math.hypot(bx, by), h = A && B ? Math.hypot(ax / A + bx / B, ay / A + by / B) : 0; // (h / 4 of t: how far the curve's middle is from the corner)
    const t = Math.min(A / 2, B / 2, (4 * off) / (h || 1), 15), n = 2 * Math.min(6, Math.ceil(h / 0.12)); if (h < 0.02 || t < 0.3) { out.push(x, y); continue; }
    for (let k = 0; k <= n; k++) { const u = k / n, p = ((1 - u) * (1 - u) * t) / A, q = (u * u * t) / B; out.push(x + ax * p + bx * q, y + ay * p + by * q); }
  }
  out.push(row.at(-2), row.at(-1)); return out;
}

const arrows = new Map();
/** An arrow of marking 9.3 with its middle at (cx, cy), pointing along (ux, uy). */
function pushArrow(b, kind, size, cx, cy, ux, uy, col, lift, ground) {
  const key = kind + size; let A = arrows.get(key);
  if (!A) { const P = arrow(kind, size).map(([x, y]) => new Vector2(x / 100, y / 100)), top = Math.max(...P.map((p) => p.y)); P.forEach((p) => (p.y -= top / 2)); if (ShapeUtils.area(P) < 0) P.reverse(); arrows.set(key, (A = { P, T: ShapeUtils.triangulateShape(P, []) })); }
  const at = A.P.map((p) => { const x = cx + ux * p.y + uy * p.x, y = cy + uy * p.y - ux * p.x; return b.v(x, ground(x, y) + lift, -y, col, x, y); });
  for (const [i, j, k] of A.T) b.i.push(at[i], at[j], at[k]);
}
/** The letter R of marking 7.7, h m high and w wide, its foot's middle at (x, y): plain shapes (a road's paint has no typeface). */
const letterR = (x, y, h, w, t = 0.18) => [[[0, 0], [t, 0], [t, h], [0, h]], [[t, h - t], [w, h - t], [w, h], [t, h]], [[t, 0.45 * h], [w, 0.45 * h], [w, 0.45 * h + t], [t, 0.45 * h + t]], [[w - t, 0.45 * h + t], [w, 0.45 * h + t], [w, h - t], [w - t, h - t]], [[w - t, 0], [w, 0], [t + (w - t) / 2 + t / 2, 0.45 * h], [t + (w - t) / 2 - t / 2, 0.45 * h]]].map((P) => P.map(([a, b]) => [x - w / 2 + a, y + b]));
/** Paints single markings into b: P is core/markings.js marks()' paint, laid along `axis` (points in metres) from its first one on, x to its right. */
function pushPaint(b, P, axis, lift, ground) {
  const flat = P.flatMap(([c, p]) => (Array.isArray(p) ? [[c, p]] : p.word === "R" ? letterR(p.x / 100, p.y / 100, p.h / 100, 0.75).map((q) => [c, q]) : []));
  for (const [c, p] of alongRow(axis, flat)) {
    const V = p.map(([x, y]) => new Vector2(x, y)), col = hex3(markColour(c)); if (ShapeUtils.area(V) < 0) V.reverse();
    const at = V.map((q) => b.v(q.x, ground(q.x, q.y) + lift, -q.y, col, q.x, q.y));
    for (const [i, j, k] of ShapeUtils.triangulateShape(V, [])) b.i.push(at[i], at[j], at[k]);
  }
}
/** Single markings as one mesh: items [{P, axis}] (pushPaint). */
export function markPaint(items, ground = () => 0) {
  const b = new Buf(false, false, true, Math.max(64, items.length * 60));
  if (markDoc()) for (const { P, axis } of items) pushPaint(b, P, axis, PAVE.mark + 0.005, ground);
  return b.out(false, false, true);
}
/** The give-way marking (7.2, two broken lines and a triangle) where W.208 stands, the stop line (7.1) where R.122 does: across the half that comes, its front at the junction's
 *  mouth. signs: world/spots.js spots ({x, y, yaw, codes}); rows: the fitted streets; crossings that have a stop line of their own keep that one. → markPaint()'s items. */
export function giveWays(signs, rows, plan, crossings = [], lanes = () => [1, 1, 0]) {
  const out = [], had = new Set(); if (!markDoc() || !plan) return out;
  const grid = segGrid(rows, (r) => (r[0] <= 4 ? (r.w ?? ROAD_W[r[0]]) / 2 : 0));
  for (const s of signs) {
    const code = s.codes?.some(([c]) => c === "R.122") ? "7.1" : s.codes?.some(([c]) => c === "W.208") ? "7.2" : null; if (!code) continue;
    const ux = -Math.sin(s.yaw), uy = Math.cos(s.yaw); let q = null, D = 9; // (the way of those who read it)
    grid.visit(s.x, s.y, D, ([ax, ay, bx, by, hw, ri]) => { const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy); if (L < 0.01 || Math.abs(dx * ux + dy * uy) < 0.8 * L) return; const t = Math.max(0, Math.min(1, ((s.x - ax) * dx + (s.y - ay) * dy) / L / L)), d = Math.hypot(ax + dx * t - s.x, ay + dy * t - s.y) - hw; if (d < D) { D = d; q = rows[ri]; } });
    if (!q || q[0] > 4) continue;
    let m = null, near = 40; const M = []; for (let t = 0; t <= 40; t += 20) mouthsNear(plan, s.x + ux * t, s.y + uy * t, M);
    for (const k of M) { const a = (k.x - s.x) * ux + (k.y - s.y) * uy, o = Math.abs((k.x - s.x) * uy - (k.y - s.y) * ux); if (k.ux * ux + k.uy * uy < -0.8 && a > -6 && a < near && o < k.hw + 4) { near = a; m = k; } }
    if (!m || m.hw < 2.5) continue;
    const key = `${m.x.toFixed(1)},${m.y.toFixed(1)}`, [fw, bw, way = 0] = lanes(q); if (had.has(key)) continue;
    if (way) { let d = 0, best = Infinity; for (let i = 1; i + 3 < q.length; i += 2) { const e = Math.hypot((q[i] + q[i + 2]) / 2 - m.x, (q[i + 1] + q[i + 3]) / 2 - m.y); if (e < best) { best = e; d = Math.sign((q[i + 2] - q[i]) * -m.ux + (q[i + 3] - q[i + 1]) * -m.uy); } } if (d !== Math.sign(way)) continue; } // (nobody comes that way)
    if (crossings.some((z) => (z.line || z.stops?.length) && Math.abs(z.ux * m.ux + z.uy * m.uy) > 0.8 && Math.abs((z.x - m.x) * m.uy - (z.y - m.y) * m.ux) < m.hw + 1 && Math.hypot(z.x - m.x, z.y - m.y) < 16)) { had.add(key); continue; }
    had.add(key); const n = code === "7.1" ? 1 : Math.max(1, way ? fw + bw : Math.min(fw, bw)), all = way ? 2 * m.hw : m.hw, W = (all - 0.4) / n, P = marks(code, { width: W, speed: MARK_KMH[q[0]] ?? 40 }), top = Math.max(...P.flatMap(([, p]) => p.map((v) => v[1])));
    for (let i = 0; i < n; i++) { // (a triangle in each lane; m.u leads away from the junction: those who come keep to its left)
      const off = (way ? 0 : m.hw / 2) + (i - (n - 1) / 2) * W, x = m.x + m.ux * (top + 0.3) - m.uy * off, y = m.y + m.uy * (top + 0.3) + m.ux * off;
      out.push({ P, code, axis: [[x, y], [x - m.ux, y - m.uy]] });
    }
  }
  return out;
}
/** The ways on at each street's ends: "x,y" (whole metres) → [[ux, uy] away from it, its half width, open that way]. */
function waysOn(rows, lanes) {
  const M = new Map();
  for (const r of rows || []) if (r[0] <= 5 && r.length >= 5) for (const [i, j, go] of [[1, 3, 1], [r.length - 2, r.length - 4, -1]]) {
    const one = lanes(r)[2] || 0;
    const k = `${Math.round(r[i])},${Math.round(r[i + 1])}`, dx = r[j] - r[i], dy = r[j + 1] - r[i + 1], L = Math.hypot(dx, dy) || 1;
    (M.get(k) || M.set(k, []).get(k)).push([dx / L, dy / L, (r.w ?? ROAD_W[r[0]]) / 2, !one || one === go]);
  }
  return M;
}
/** The stop line's width, m (7.1: 20, 30 or 40 cm, the wider the faster the street). */
const stopLineW = (cls) => markDoc().marks["7.1"].w[{ slow: 0, high: 1, fast: 2 }[speedClass(MARK_KMH[cls] ?? 40)]] / 100;
/** The arrow of lane i (0 = the one by the middle of the road) of n towards an end with these ways on, travelling along (ux, uy), or null
 *  where the ways on are not known: left turns from the inmost lane, right turns from the outmost, straight on from all. */
export function laneArrow(ways, ux, uy, i, n) {
  let left = false, right = false, on = false;
  for (const [x, y, , open = true] of ways || []) { const c = ux * x + uy * y, s = ux * y - uy * x; if (c < -0.8 || !open) continue; if (c > 0.82) on = true; else if (s > 0) left = true; else right = true; }
  left &&= i === 0; right &&= i === n - 1;
  if (n < 2 || !(left || right || on)) return null;
  return left && right ? (on ? null : "left_right") : left ? (on ? "straight_left" : "left") : right ? (on ? "straight_right" : "right") : on ? "straight" : null;
}
/** km/h the markings of a street class are sized for (their dashes and arrows grow with it): Circular 38/2024's limits in towns. */
const MARK_KMH = [80, 60, 50, 50];

/**
 * The road markings of QCVN 41:2024 appendix G along fitted road rows [cls, x0, y0, ...], from the table of core/markings.js: the
 * middle line (1.1, 1.2, 1.3), lane lines (2.1, 2.2), edge lines (3.1a) and lane arrows (9.3). Which of them a street wears is
 * derived from its class and lanes (a measured street paints its own); what the standard does not ask for there is not drawn.
 */
export function markings(rows, lanes, ground = () => 0, rowGround = null, spots = null, seen = null, plan = null, buses = null) {
  const b = new Buf(false, false, true, Math.max(256, (rows?.length || 0) * 18));
  if (!markDoc()) return b.out(false, false, true);
  const mLift = PAVE.mark, ways = waysOn(rows, lanes);
  const tmp = [0, 0, 0], tmp2 = [0, 0, 0];
  // no line runs through a crossing or on from its stop line (spots: zebraBands', the stop lines alone too), nor out into the junction: m kept free along a row
  const cells = new Map(), ck = (x, y) => `${Math.floor(x / 20)},${Math.floor(y / 20)}`;
  for (const z of spots || []) { const k = ck(z.x, z.y); (cells.get(k) || cells.set(k, []).get(k)).push(z); }
  let mids = []; // (the crossings of this row: m along it, half their width, between two junctions?)
  const free = (row, w, p) => {
    const out = plan ? inJunctions(plan, row) : [], e = row.length - 2; // (the streets' plan knows where each junction begins; without it, by the widths)
    if (!plan) for (const [i, j, end] of [[1, 3, 0], [e, e - 2, 1]]) { // (the junction: to the edge of the widest street across)
      const L = Math.hypot(row[j] - row[i], row[j + 1] - row[i + 1]) || 1, ux = (row[j] - row[i]) / L, uy = (row[j + 1] - row[i + 1]) / L;
      let c = 0; for (const [x, y, h] of ways.get(`${Math.round(row[i])},${Math.round(row[i + 1])}`) || []) if (Math.abs(ux * x + uy * y) < 0.8) c = Math.max(c, h);
      if (c) out.push(end ? [p.len - c - 0.5, p.len] : [0, c + 0.5]);
    }
    let d = 0; const got = new Set();
    for (let i = 1; i + 3 < row.length; i += 2) {
      const ax = row[i], ay = row[i + 1], dx = row[i + 2] - ax, dy = row[i + 3] - ay, L = Math.hypot(dx, dy); if (L < 0.01) continue;
      const seen = new Set(); for (let t = 0; t <= L + 10; t += 10) for (const a of [-20, 0, 20]) for (const b of [-20, 0, 20]) seen.add(ck(ax + (dx * t) / L + a, ay + (dy * t) / L + b));
      for (const k of seen) for (const z of cells.get(k) || []) {
        if (got.has(z)) continue; const s = ((z.x - ax) * dx + (z.y - ay) * dy) / L, o = Math.abs((z.x - ax) * dy - (z.y - ay) * dx) / L, c = (z.ux * dx + z.uy * dy) / L;
        if (s < (i === 1 ? -4 : -0.5) || s > L + (i + 5 < row.length ? 0.5 : 4) || o > w / 2 || Math.abs(c) < 0.8) continue;
        got.add(z); if (!z.line) mids.push([d + s, crossHalf(z), z.stops?.length === 2]); const st = (z.stops ?? [z.dir ?? 1]).map((q) => q * Math.sign(c)); // (the ways along the row that stop before it)
        if (z.line) out.push([d + s - 0.4, d + s + 0.4]); else { const h = crossHalf(z); out.push([d + s - h - (st.includes(1) ? 1.9 : 0.3), d + s + h + (st.includes(-1) ? 1.9 : 0.3)]); }
      }
      d += L;
    }
    return out.sort((a, b) => a[0] - b[0]);
  };

  // nor on the stripes of another street's crossing, nor across the carriageway of a street this one runs into: the greater one's lines stay there
  const beds = segGrid((rows || []).map((r) => (r[0] <= 3 && (r.w ?? ROAD_W[r[0]]) >= 5 ? r : [r[0]])), (r) => (r.length > 4 ? (r.w ?? ROAD_W[r[0]]) / 2 : 0)), rank = new Map((rows || []).map((r, i) => [r, r[0] * 1e6 - (r.w ?? ROAD_W[r[0]]) * 1e3 + i * 1e-3]));
  const bars = new Map(), bk0 = (i, j) => i * 65599 + j;
  for (const z of spots || []) if (!z.line) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const k = bk0(Math.floor(z.x / 20) + i, Math.floor(z.y / 20) + j); (bars.get(k) || bars.set(k, []).get(k)).push(z); }
  const taken = (row, x, y, rg) => {
    for (const z of bars.get(bk0(Math.floor(x / 20), Math.floor(y / 20))) || []) if (Math.abs((x - z.x) * z.ux + (y - z.y) * z.uy) < 1.9 && Math.abs((x - z.x) * z.uy - (y - z.y) * z.ux) < z.w / 2) return true;
    let hit = false; beds.visit(x, y, 0, (s) => {
      const o = rows[s[5]]; if (hit || o === row || rank.get(o) > rank.get(row)) return;
      const dx = s[2] - s[0], dy = s[3] - s[1], L = Math.hypot(dx, dy) || 1, u = ((x - s[0]) * dx + (y - s[1]) * dy) / L, v = Math.abs((x - s[0]) * dy - (y - s[1]) * dx) / L;
      if (u > 0.3 && u < L - 0.3 && v < s[4] - 0.4) hit = !rowGround || Math.abs(rowGround(o)(x, y) - rg(x, y)) < 1.5; // (not under a bridge)
    });
    return hit;
  };
  /** The stretches of s0…s1 along a line that are free of them, each to the metre. */
  const open = (row, line, s0, s1, rg) => {
    const p = pathOf(line, 1), out = []; let from = null;
    for (let s = s0; ; s = Math.min(s1, s + 1)) { along(p, Math.max(0, Math.min(p.len, s)), tmp); const no = taken(row, tmp[0], tmp[1], rg); if (no) { if (from != null && s - 1 > from) out.push([from, s - 1]); from = null; } else from ??= s; if (s >= s1) break; }
    if (from != null && s1 > from) out.push([from, s1]); return out;
  };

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

  // the bus stops, each on the street beside it: the kerb it stands at (one mapped out on the middle of the road tells no side)
  const stopsOn = new Map();
  if (buses?.length) {
    const G = segGrid((rows || []).map((r) => (r[0] <= 3 && (r.w ?? ROAD_W[r[0]]) >= 7 ? r : [r[0]])), (r) => (r.length > 4 ? (r.w ?? ROAD_W[r[0]]) / 2 : 0));
    for (const [x, y] of buses) {
      const q = G.nearest(x, y, 6), r = q?.row; if (!r) continue; let s = 0; for (let i = 1; i < q.i; i += 2) s += Math.hypot(r[i + 2] - r[i], r[i + 3] - r[i + 1]);
      const dx = r[q.i + 2] - r[q.i], dy = r[q.i + 3] - r[q.i + 1], L = Math.hypot(dx, dy) || 1, o = ((y - r[q.i + 1]) * dx - (x - r[q.i]) * dy) / L; if (Math.abs(o) < q.hw * 0.5) continue;
      const at = s + q.t * L, side = Math.sign(o), list = stopsOn.get(r) || stopsOn.set(r, []).get(r); if (!list.some(([a, b]) => b === side && Math.abs(a - at) < 14)) list.push([at, side]);
    }
  }

  const emitDashed = (lineRow, hw, col, dash, gap, s0, s1, rg) => {
    const p = pathOf(lineRow, 1);
    if (s1 - s0 < dash) return; const A = s0 - 1.5, L = s1 + 1.5 - A, n = Math.max(1, Math.round(L / (dash + gap))), step = L / n; // (spread evenly from end to end, half a gap at both: counted from one end, the last gap was up to 2.5 times the others where a street or a bridge goes on in the next tile)
    for (let k = 0; k < n; k++) {
      const d = A + (k + 0.5) * step - dash / 2; if (d < s0 - 0.01 || d + dash > s1 + 0.01) continue;
      along(p, d, tmp);
      along(p, Math.min(s1, d + dash), tmp2);
      pushRibbonQuad(b, tmp[0], tmp[1], tmp2[0], tmp2[1], hw, col, mLift, rg);
    }
  };

  // the arrows seen in photos (world/lane_marks.js); an approach that has one wears those alone
  for (const a of seen || []) pushArrow(b, a.kind, (MARK_KMH[a.cls] ?? 40) > 50 ? "high" : "slow", a.x, a.y, a.ux, a.uy, hex3(markColour("white")), mLift, ground);

  for (const row of rows || []) {
    const c = row[0], w = row.w ?? ROAD_W[c];
    if (c > 3 || w < 5) continue;
    const rg = rowGround ? rowGround(row) : ground, v = MARK_KMH[c];
    const [f, bk, one] = lanes(row), n = f + bk;
    const p = pathOf(row, 1);
    const W = row.soft ? Math.min(w, n * LANE_W) : w; // (a road out of town has shoulders: its lanes are painted where core/graph.js drives them)
    // (a kerb that draws in, core/space.js joined: the lines draw in with it, as far as the lanes still fit)
    const ws = row.ws, wAt = (s) => { let k = 0, d = 0; for (; ws && k + 1 < ws.length; k++) { const l = Math.hypot(row[3 + 2 * k] - row[1 + 2 * k], row[4 + 2 * k] - row[2 + 2 * k]); if (d + l >= s) break; d += l; } return ws ? ws[k] : w; };
    let from = 0, to = p.len; mids = [];
    if (ws && n > 1) { while (from < to && wAt(from) < n * LANE_MIN) from += 0.5; while (to > from && wAt(to) < n * LANE_MIN) to -= 0.5; }
    const near = c <= 2 && p.len > 40 ? 9 : 0; // m before a junction or a crossing where the line is solid
    const runs = []; { let s = 1.5; for (const [a, z] of free(row, w, p)) { if (a > s + 10) runs.push([s, a]); s = Math.max(s, z); } if (p.len - 1.5 > s + (s > 1.5 ? 10 : 1)) runs.push([s, p.len - 1.5]); }
    const lay = (code, o, s0, s1) => { s0 = Math.max(s0, from); s1 = Math.min(s1, to); for (const l of lineSpec(code, v)) { const line = roundLine(offsetRow(row, ws ? ws.map((q) => (row.soft && code !== "3.1a" ? o : (o * q) / w) + l.x) : o + l.x)), col = hex3(l.colour); for (const [a, z] of s1 > s0 ? open(row, line, s0, s1, rg) : []) if (l.off) emitDashed(line, l.w / 2, col, l.on, l.off, a, z, rg); else emitLineSegs(line, l.w / 2, col, mLift, a, z, rg); } };

    // the middle line between the two directions (yellow), the lines between lanes of one direction (white)
    for (let k = 1; k < n; k++) {
      const o = W / 2 - (k * W) / n, mid = bk > 0 && f > 0 && k === bk;
      if (mid && n >= 4) { for (const [a, z] of runs) lay("1.3", o, a, z); continue; }
      const [dashed, solid] = mid ? ["1.1", "1.2"] : ["2.1", "2.2"];
      for (const [a, z] of runs) {
        if (!near || z - a < 2 * near) { lay(near ? solid : dashed, o, a, z); continue; }
        lay(solid, o, a, a + near); lay(solid, o, z - near, z); lay(dashed, o, a + near + 2, z - near - 1);
      }
    }
    if (c <= 2 && w >= (row.soft ? 7 : 9)) for (const s of [1, -1]) for (const [a, z] of runs) lay("3.1a", s * (w / 2 - 0.3), a, z); // the edge: its line 15 to 30 cm in

    // the arrows, one a lane, where a direction has two lanes or more and the ways on at the junction are known
    const back = w * 0.5 + 12;
    if (c <= 2 && p.len >= 2 * back) for (const [m, end, s, dir] of [[one < 0 ? 0 : f, row.length - 2, p.len - back, 1], [one < 0 ? f : bk, 1, back, -1]]) {
      if (m < 2 || s < from || s > to) continue;
      along(p, s, tmp);
      const ux = dir * Math.cos(tmp[2]), uy = dir * Math.sin(tmp[2]), at = ways.get(`${Math.round(row[end])},${Math.round(row[end + 1])}`);
      if (seen?.some((a) => { const X = a.x - tmp[0], Y = a.y - tmp[1]; return a.ux * ux + a.uy * uy > 0.8 && Math.abs(X * ux + Y * uy) < 45 && Math.abs(X * uy - Y * ux) < w / 2; })) continue;
      for (let i = 0; i < m; i++) {
        const kind = laneArrow(at, ux, uy, i, m), o = (W / 2 - (one < 0 ? n - i - 0.5 : dir * (i + 0.5) + bk) * (W / n)) * (row.soft ? 1 : wAt(s) / w); // (o: to the row's left)
        if (kind) pushArrow(b, kind, v > 50 ? "high" : "slow", tmp[0] - Math.sin(tmp[2]) * o, tmp[1] + Math.cos(tmp[2]) * o, ux, uy, hex3(markColour("white")), mLift, rg);
      }
    }
    const bare = (a, z) => a >= from && z <= to && runs.some(([p0, p1]) => a > p0 && z < p1), T = markDoc().marks;
    // two diamonds (7.6) in each lane before a crossing between two junctions: 30 to 50 m before its stripes, 10 to 20 m apart, the longer where the street is faster
    for (const [m, h, two] of mids) if (two) for (const [k, dir] of [[one < 0 ? 0 : f, 1], [one < 0 ? f : bk, -1]]) {
      const i0 = v > 50 ? 1 : 0, D = [0, 1].map((i) => m - dir * (h + T["7.6"].ahead_m[i0] + i * T["7.6"].between_m[i0])); if (!k || !D.every((s) => bare(s - 2, s + 2)) || (c <= 2 && D.some((s) => Math.abs(s - (dir > 0 ? p.len - back : back)) < 6))) continue;
      for (const s of D) for (let i = 0; i < k; i++) {
        along(p, s, tmp); const ux = dir * Math.cos(tmp[2]), uy = dir * Math.sin(tmp[2]), o = (W / 2 - (one < 0 ? n - i - 0.5 : dir * (i + 0.5) + bk) * (W / n)) * (row.soft ? 1 : wAt(s) / w), x = tmp[0] - Math.sin(tmp[2]) * o - ux * 1.25, y = tmp[1] + Math.cos(tmp[2]) * o - uy * 1.25;
        if (!seen?.some((a) => Math.hypot(a.x - x, a.y - y) < 7)) pushPaint(b, marks("7.6"), [[x, y], [x + ux, y + uy]], mLift, rg);
      }
    }
    // the yellow zigzag (9.2) along the kerb where the map has a bus stop: 12 m, clear of junctions and 10 m of crossings (TCVN 13592:2022, 20.3.4)
    for (const [s, side] of stopsOn.get(row) || []) {
      const L = 12, near10 = mids.some(([m, h]) => Math.abs(m - s) < h + 10 + L / 2); if (near10 || !bare(s - L / 2 - 0.3, s + L / 2 + 0.3)) continue;
      const axis = []; for (let i = 0; i <= 6; i++) { along(p, s - L / 2 + (i * L) / 6, tmp); const o = side * (wAt(s) / 2 - 1.55); axis.push([tmp[0] - Math.sin(tmp[2]) * o, tmp[1] + Math.cos(tmp[2]) * o]); }
      pushPaint(b, marks("9.2", { width: 2, length: L }), axis, mLift, rg);
    }
  }
  return b.out(false, false, true);
}

/** The top of drawn geometry: bufs [{position, index}] as ribbons() / polygons() give (three.js space: x, height, −y)
 *  → (x, y) → the highest triangle's height over map point (x, y), else −Infinity (a grid of `cell` m, built once). */
export const topOf = (bufs, cell = 8) => footTop(bufs.map(footCopy), cell); // (its own copy: the arrays given may change or go. An array a triangle and a Map of lists took 75 MB for a city's aprons, that is 16)

/** Release 2: the foot reads the drawn triangles of the town square's streets; ?feet=surface asks surfaceOf alone, as before (to compare). */
export const FEET_DRAWN = !/[?&]feet=surface\b/.test(globalThis.location?.search || "");

/** What a foot keeps of a street mesh: its points and triangles, copied before geo() (world/materials.js) lets the arrays go once they are on the GPU. Only the
 *  square's own streets are kept so (one square at a time: about 20 MB); the street tiles round it answer as before (surfaceOf). */
export const footCopy = (b) => ({ position: b.position.slice(), index: b.index.slice() });
/** topOf for what every foot asks in every picture: reads the arrays given (no object a triangle, no copy; they must stay as they are), two passes over them list each
 *  cell's, a query looks at one cell. → (x, y) → the highest triangle's height there, −Infinity beside them. */
export function footTop(bufs, cell = 8) {
  let X0 = Infinity, X1 = -Infinity, Y0 = Infinity, Y1 = -Infinity;
  for (const { position: P, index: I } of bufs) for (const v of I) { const x = P[3 * v], y = -P[3 * v + 2]; if (x < X0) X0 = x; if (x > X1) X1 = x; if (y < Y0) Y0 = y; if (y > Y1) Y1 = y; }
  if (!(X1 >= X0)) return () => -Infinity;
  const nx = Math.floor((X1 - X0) / cell) + 1, ny = Math.floor((Y1 - Y0) / cell) + 1, from = new Uint32Array(nx * ny + 1);
  const each = (f) => bufs.forEach(({ position: P, index: I }, b) => {
    for (let t = 0; t + 2 < I.length; t += 3) {
      const a = 3 * I[t], c = 3 * I[t + 1], d = 3 * I[t + 2];
      const i0 = ((Math.min(P[a], P[c], P[d]) - X0) / cell) | 0, i1 = ((Math.max(P[a], P[c], P[d]) - X0) / cell) | 0;
      const j0 = ((-Math.max(P[a + 2], P[c + 2], P[d + 2]) - Y0) / cell) | 0, j1 = ((-Math.min(P[a + 2], P[c + 2], P[d + 2]) - Y0) / cell) | 0;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) f(j * nx + i, b, t);
    }
  });
  each((k) => from[k + 1]++);
  for (let k = 0; k < nx * ny; k++) from[k + 1] += from[k];
  const put = from.slice(), tri = new Uint32Array(from[nx * ny]), of = new Uint16Array(tri.length);
  each((k, b, t) => { tri[put[k]] = t; of[put[k]++] = b; });
  const top = (x, y) => {
    const i = Math.floor((x - X0) / cell), j = Math.floor((y - Y0) / cell);
    let best = -Infinity;
    if (!(i >= 0 && i < nx && j >= 0 && j < ny)) return best;
    for (let n = from[j * nx + i], end = from[j * nx + i + 1]; n < end; n++) {
      const { position: P, index: I } = bufs[of[n]], t = tri[n], a = 3 * I[t], b = 3 * I[t + 1], c = 3 * I[t + 2];
      const ax = P[a], ay = -P[a + 2], bx = P[b], by = -P[b + 2], cx = P[c], cy = -P[c + 2], d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-12) continue; // (an upright face)
      const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d, l3 = 1 - l1 - l2;
      if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue;
      const h = l1 * P[a + 1] + l2 * P[b + 1] + l3 * P[c + 1];
      if (h > best) best = h;
    }
    return best;
  };
  top.bytes = bufs.reduce((n, b) => n + b.position.byteLength + b.index.byteLength, from.byteLength + tri.byteLength + of.byteLength); // (all it holds)
  return top;
}

const ROUND = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
/** A foot's height as drawn: where the street layers cover (x, y) (top(): footTop of them, nothing till they are made), their height, or floor(x, y) (ground,
 *  lawn) if that lies over them; beside them, on and under a deck (lift(x, y) within 1 m) and under a cap, surf (core/space.js surfaceOf) as before. */
export const footDrawn = (surf, top, floor, lift) => (x, y, cap) => {
  const at = cap === undefined && top();
  if (at && !(lift && ROUND.some(([i, j]) => lift(x + i, y + j) > 0.05))) { const t = at(x, y); if (t > -Infinity) return Math.max(t, floor(x, y)); }
  return surf(x, y, cap);
};
