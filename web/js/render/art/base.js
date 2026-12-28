// Seamless base map (phase K): the terrain view's land colours (w.terrainColors: land cover, elevation tint and the
// per-hex hill shading of world.js) painted as one continuous, softly blended surface instead of one flat colour per
// hex, cut to the smoothed shoreline (water.js shoreRegions). No hex grid is drawn (owner, 2026-11-29: the 2D map has no
// hex look; the grid stays for computation and hit-testing). Under a lens the same field is made from the lens colours
// (w.rgb), and render/map.js lays the province / former-province fills (render/art/admin.js) over it.
//
//   baseField(w, cols) → {canvas, k}   per colour array (the terrain colours: once per world; a lens: once per
//                                 lens and band): a small raster (PX_PER_HEX pixels across a hex, ~0.5 MP for
//                                 Vietnam) sampled at each pixel's hex, the water filled in from the nearest land so
//                                 the coast does not bleed blue, then box-blurred (≈ half a hex) so neighbouring hexes
//                                 run into each other; drawn scaled up with bilinear smoothing
//   drawBaseField(ctx, w, vp, cols)  world transform; clipped to the land side of the smoothed shore; fades in from hex
//                                radius 3 to 5.5 px (at national zoom the tiles are pixels already)
//   smoothRegions / regionLoops  groups of hexes outlined by soft curves (land-cover textures, fields, rice seasons)
import { shoreRegions } from "./water.js";
import { makePattern } from "./sprites.js";

const PX_PER_HEX = 3; // raster pixels across a hex (flat to flat)
const BLUR_PASSES = 3;
const SEA_PX = 2, SEA_BLUR_PASSES = 8; // the sea's: coarser, blurred over ≈ a hex (σ 2.3 px) so depth steps lose their hex scallops; ~30 ms once
const FIELD_RPX = [3, 5.5]; // hex radius (css px) over which the field fades in // box blur radius 1, three times: ≈ a gaussian of 1.4 px (≈ half a hex)
const cache = new WeakMap(); // world → {cols, F}: the terrain field, and the last lens field

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** The blended raster of a world's colours ([r, g, b] per cell), or null where there is no DOM canvas. */
export function baseField(w, cols = w.terrainColors) {
  let c = cache.get(w);
  if (!c) cache.set(w, (c = { terrain: null, lens: null, lensCols: null }));
  if (cols === w.terrainColors) return (c.terrain ??= buildField(w, cols));
  // a lens field is rebuilt per lens and band (the legend's band drag): coarser, so a rebuild stays cheap
  if (c.lensCols !== cols) { c.lensCols = cols; c.lens = buildField(w, cols, 2); }
  return c.lens;
}

/** The same kind of raster over the sea (open sea and coastal water, not lakes), blurred over about a hex: water.js
 *  draws it over the sea tiles so depth changes (the shallows round the coast and the islands) have no hex steps. */
export const isSea = (w) => (i) => w.water[i] === 1 || w.water[i] === 2;
export function seaField(w) {
  let c = cache.get(w);
  if (!c) cache.set(w, (c = { terrain: null, lens: null, lensCols: null }));
  return c.sea === undefined ? (c.sea = buildField(w, w.terrainColors, SEA_PX, isSea(w), SEA_BLUR_PASSES)) : c.sea;
}

/** Draw a field's part under the view (world transform), scaled up with bilinear smoothing. */
export function blitField(ctx, F, vp) {
  const { canvas, k } = F, pad = 2;
  const sx = Math.max(0, Math.floor(vp.x0 * k) - pad), sy = Math.max(0, Math.floor(vp.y0 * k) - pad);
  const ex = Math.min(canvas.width, Math.ceil(vp.x1 * k) + pad), ey = Math.min(canvas.height, Math.ceil(vp.y1 * k) + pad);
  if (ex <= sx || ey <= sy) return false;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(canvas, sx, sy, ex - sx, ey - sy, sx / k, sy / k, (ex - sx) / k, (ey - sy) / k);
  return true;
}

/** The sea's field, from the zoom of the true land cover (s 6–8) mostly the inland water's own blue (built.js ponds): a bay or a river mouth, mapped
 *  as water inside the coast's line, met the sea in two blues along a straight line. */
export function blitSea(ctx, F, vp) {
  if (!blitField(ctx, F, vp)) return;
  const a = 0.8 * smooth(6, 8, vp.s);
  if (a <= 0) return;
  if (!F.pale) {
    F.pale = Object.assign(document.createElement("canvas"), { width: F.canvas.width, height: F.canvas.height });
    const g = F.pale.getContext("2d"); g.drawImage(F.canvas, 0, 0); g.globalCompositeOperation = "source-in"; g.fillStyle = "#4692c8"; g.fillRect(0, 0, F.pale.width, F.pale.height);
  }
  ctx.save(); ctx.globalAlpha *= a; blitField(ctx, { canvas: F.pale, k: F.k }, vp); ctx.restore();
}

const GRAIN_S = [5, 16]; // css px per km over which the ground grain fades in (close zoom; the camera stops at 40)
function paintGrain(g, n) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 320; k++) { // specks: dark soil, light dust
    const x = rnd() * n, y = rnd() * n, r = 0.35 + rnd() * 0.8;
    g.fillStyle = rnd() < 0.55 ? `rgba(40,34,18,${0.1 + rnd() * 0.12})` : `rgba(255,250,220,${0.09 + rnd() * 0.1})`;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  g.lineWidth = 0.7;
  for (let k = 0; k < 70; k++) { // short grass ticks
    const x = rnd() * n, y = rnd() * n, h = 1.5 + rnd() * 2.2, d = (rnd() - 0.5) * 1.4;
    g.strokeStyle = `rgba(30,60,16,${0.12 + rnd() * 0.12})`;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + d, y - h); g.stroke();
  }
}

/** Pure part (tested in node): RGBA pixels of the field, width × height, at k px per map unit. */
export function fieldPixels(w, PX = PX_PER_HEX, cols = w.terrainColors, keep = null, passes = BLUR_PASSES) {
  const { grid } = w, water = w.water;
  keep ??= (i) => !water[i];
  const k = PX / grid.W;
  // the grid runs half a hex past the world's width on odd rows
  const W = Math.ceil(Math.max(w.raw.width, (grid.cols + 1) * grid.W) * k), H = Math.ceil(Math.max(w.raw.height, (grid.rows + 1) * grid.H) * k), n = W * H;
  const r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n), a = new Uint8Array(n);
  for (let y = 0; y < H; y++) {
    const my = (y + 0.5) / k;
    for (let x = 0; x < W; x++) {
      const i = grid.cellAt((x + 0.5) / k, my);
      if (i < 0 || !keep(i)) continue;
      const c = cols[i], p = y * W + x;
      r[p] = c[0]; g[p] = c[1]; b[p] = c[2]; a[p] = 1;
    }
  }
  // Fill the water next to the land with the mean of its land neighbours (a few pixels: the smoothed shore reaches at
  // most half a hex into a water hex), so the blur and the clip never show blue on the land side.
  for (let pass = 0; pass < PX; pass++) {
    const a0 = a.slice();
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        if (a0[p]) continue;
        let m = 0, sr = 0, sg = 0, sb = 0;
        if (x > 0 && a0[p - 1]) { m++; sr += r[p - 1]; sg += g[p - 1]; sb += b[p - 1]; }
        if (x < W - 1 && a0[p + 1]) { m++; sr += r[p + 1]; sg += g[p + 1]; sb += b[p + 1]; }
        if (y > 0 && a0[p - W]) { m++; sr += r[p - W]; sg += g[p - W]; sb += b[p - W]; }
        if (y < H - 1 && a0[p + W]) { m++; sr += r[p + W]; sg += g[p + W]; sb += b[p + W]; }
        if (!m) continue;
        r[p] = sr / m; g[p] = sg / m; b[p] = sb / m; a[p] = 1;
      }
    }
  }
  // Box blur (radius 1) along x then y, `passes` times, over the filled pixels only (open sea stays empty).
  const tmp = new Float32Array(n);
  const blur = (ch) => {
    for (let pass = 0; pass < passes; pass++) {
      for (let y = 0; y < H; y++) {
        const o = y * W;
        for (let x = 0; x < W; x++) {
          const p = o + x;
          if (!a[p]) { tmp[p] = ch[p]; continue; }
          let s = ch[p], m = 1;
          if (x > 0 && a[p - 1]) { s += ch[p - 1]; m++; }
          if (x < W - 1 && a[p + 1]) { s += ch[p + 1]; m++; }
          tmp[p] = s / m;
        }
      }
      for (let y = 0; y < H; y++) {
        const o = y * W;
        for (let x = 0; x < W; x++) {
          const p = o + x;
          if (!a[p]) { ch[p] = tmp[p]; continue; }
          let s = tmp[p], m = 1;
          if (y > 0 && a[p - W]) { s += tmp[p - W]; m++; }
          if (y < H - 1 && a[p + W]) { s += tmp[p + W]; m++; }
          ch[p] = s / m;
        }
      }
    }
  };
  blur(r); blur(g); blur(b);
  const px = new Uint8ClampedArray(n * 4);
  for (let p = 0; p < n; p++) {
    if (!a[p]) continue;
    px[4 * p] = r[p]; px[4 * p + 1] = g[p]; px[4 * p + 2] = b[p]; px[4 * p + 3] = 255;
  }
  return { px, W, H, k };
}

export function buildField(w, cols, PX = PX_PER_HEX, keep = null, passes = BLUR_PASSES) {
  if (typeof document === "undefined" || !cols) return null;
  const { px, W, H, k } = fieldPixels(w, PX, cols, keep, passes);
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  canvas.getContext("2d").putImageData(new ImageData(px, W, H), 0, 0);
  return { canvas, k };
}

/** Draw the field over the land tiles (world transform), clipped to the smoothed land region. */
export function drawBaseField(ctx, w, vp, cols = w.terrainColors) {
  // National zoom: a hex is two or three pixels, the tiles already read as one surface and keep the relief crisp; the
  // field fades in from there (FIELD_RPX).
  const fade = smooth(FIELD_RPX[0], FIELD_RPX[1], w.grid.R * vp.s);
  if (fade <= 0) return false;
  const F = baseField(w, cols);
  if (!F) return false;
  ctx.save();
  ctx.clip(shoreRegions(w).land, "evenodd");
  ctx.globalAlpha = fade;
  if (!blitField(ctx, F, vp)) { ctx.restore(); return false; }
  drawGrain(ctx, vp, vp.x0, vp.y0, vp.x1, vp.y1);
  ctx.restore();
  return fade >= 1; // fully drawn: the shore pass can leave out its land lobes
}

/** Close up (to ~5 m per css px) the blended raster is many times its size: a ground grain at screen resolution
 *  (specks of soil and grass, light and dark) keeps the land crisp. One pattern fill over the rectangle (world
 *  transform); anchored to the map. Leaves globalAlpha changed. */
export function drawGrain(ctx, vp, x0, y0, x1, y1) {
  const grain = smooth(GRAIN_S[0], GRAIN_S[1], vp.s);
  if (grain <= 0) return;
  const pat = makePattern(ctx, "base:grain", 97, vp.dpr || 1, paintGrain);
  try { pat.setTransform(new DOMMatrix().scale(1 / vp.s)); } catch { /* old browsers: the grain scales with the map */ }
  ctx.globalAlpha = grain;
  ctx.fillStyle = pat;
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
}

function* allCells(n) { for (let i = 0; i < n; i++) yield i; }

// --- smooth regions: groups of hexes outlined by soft curves instead of hex edges -----------------------------------

const regionCache = new WeakMap(); // world → Map<name, Map<key, Path2D>>

/** Outline loops (Chaikin-smoothed, through the hex-edge midpoints like the shore) of every group of cells sharing
 *  keyOf(i) (null / undefined = no group). Pure: returns Map<key, [{x: Float64Array, y: Float64Array}, …]>. Loops run
 *  clockwise round their group (holes the other way), so fill them "evenodd". */
export function regionLoops(grid, keyOf, iters = 2, cells = null) {
  const n = grid.size, K = grid.corners;
  let keys;
  if (cells) { // only these cells can be in a group: look keys up as needed
    const m = new Map();
    keys = { get: (i) => { let v = m.get(i); if (v === undefined) m.set(i, (v = keyOf(i) ?? null)); return v; } };
  } else {
    const a = new Array(n);
    for (let i = 0; i < n; i++) a[i] = keyOf(i) ?? null;
    keys = { get: (i) => a[i] };
  }
  const byKey = new Map(); // key → {ex0, ey0, ex1, ey1, out: Map<vertex, edge>}
  const vkey = (x, y) => `${Math.round(x * 16)},${Math.round(y * 16)}`;
  for (const i of cells || allCells(n)) {
    const k = keys.get(i);
    if (k === null) continue;
    const x = grid.cx(i), y = grid.cy(i);
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbour(i, d);
      if (j >= 0 && keys.get(j) === k) continue;
      let E = byKey.get(k);
      if (!E) byKey.set(k, (E = { x0: [], y0: [], x1: [], y1: [], out: new Map() }));
      const a = K[d], b = K[(d + 1) % 6];
      E.out.set(vkey(x + a[0], y + a[1]), E.x0.length);
      E.x0.push(x + a[0]); E.y0.push(y + a[1]); E.x1.push(x + b[0]); E.y1.push(y + b[1]);
    }
  }
  const res = new Map();
  for (const [k, E] of byKey) {
    const used = new Uint8Array(E.x0.length), loops = [];
    for (let e0 = 0; e0 < E.x0.length; e0++) {
      if (used[e0]) continue;
      let xs = [], ys = [];
      for (let e = e0; e != null && !used[e]; e = E.out.get(vkey(E.x1[e], E.y1[e]))) {
        used[e] = 1;
        xs.push((E.x0[e] + E.x1[e]) / 2); ys.push((E.y0[e] + E.y1[e]) / 2);
      }
      if (xs.length < 3) continue;
      for (let it = 0; it < iters; it++) {
        const m = xs.length, nx = new Array(2 * m), ny = new Array(2 * m);
        for (let q = 0; q < m; q++) {
          const q1 = (q + 1) % m;
          nx[2 * q] = 0.75 * xs[q] + 0.25 * xs[q1]; ny[2 * q] = 0.75 * ys[q] + 0.25 * ys[q1];
          nx[2 * q + 1] = 0.25 * xs[q] + 0.75 * xs[q1]; ny[2 * q + 1] = 0.25 * ys[q] + 0.75 * ys[q1];
        }
        xs = nx; ys = ny;
      }
      loops.push({ x: Float64Array.from(xs), y: Float64Array.from(ys) });
    }
    res.set(k, loops);
  }
  return res;
}

/** regionLoops as Path2D per key, cached per world under `name` (keyOf must depend only on the world). */
export function smoothRegions(w, name, keyOf) {
  let byName = regionCache.get(w);
  if (!byName) regionCache.set(w, (byName = new Map()));
  let m = byName.get(name);
  if (m) return m;
  m = new Map();
  for (const [k, loops] of regionLoops(w.grid, keyOf)) {
    const P = new Path2D();
    for (const L of loops) {
      P.moveTo(L.x[0], L.y[0]);
      for (let q = 1; q < L.x.length; q++) P.lineTo(L.x[q], L.y[q]);
      P.closePath();
    }
    m.set(k, P);
  }
  byName.set(name, m);
  return m;
}

/** A patch id for cell i: the nearest of a jittered lattice of seeds about `cellsAcross` hexes apart (organic
 *  patches for the field directions, so neighbouring field hexes share one parcel orientation). */
export function patchOf(grid, i, cellsAcross = 7, hash) {
  const B = grid.W * cellsAcross, x = grid.cx(i), y = grid.cy(i);
  const bx = Math.floor(x / B), by = Math.floor(y / B);
  let best = 0, bd = Infinity;
  for (let v = -1; v <= 1; v++) {
    for (let u = -1; u <= 1; u++) {
      const cx = bx + u, cy = by + v, id = (cy + 1000) * 4096 + (cx + 1000);
      const sx = (cx + 0.15 + 0.7 * hash(id, 515)) * B, sy = (cy + 0.15 + 0.7 * hash(id, 516)) * B;
      const d = (sx - x) ** 2 + (sy - y) ** 2;
      if (d < bd) { bd = d; best = id; }
    }
  }
  return best;
}
