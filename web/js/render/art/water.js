// Water art: the ocean's wave texture, per-cell water decoration (lake colour and depth, shelf, crests, glints), the
// smoothed shore (rounded shoreline, shallows, foam, sand, surf lines, lake shore highlight) and rivers (tapered, with
// banks and a lighter centre line). The flat water tile colours come from world.js (w.colors, darker with depth) and
// are filled by render/map.js; lakes are repainted here in one brighter colour (LAKE_RGB) so no per-hex step shows.
//
// Interface (used by render/map.js and web/dev/gallery.js):
//
//   drawWater(ctx, vp, w, cells, {Rpx, s, lod})
//     Everything that goes on top of the water tiles and under the land: soft blending between sea tiles of
//     different depth (so no hex steps show), texture and per-cell glyphs. It also
//     QUEUES the shore pass (drawShore) for the next drawRivers() call on the same world, because the shore must
//     be drawn after the land tiles.
//     ctx    2D context; may be in any transform on entry, is left in the WORLD transform of `vp`
//     vp     static-layer viewport {x0, y0, s, dpr} (km origin of the canvas, css px per km, device px ratio)
//     w      prepared world (needs grid, water[], colors[], raw.elev)
//     cells  iterable of visible cell indices (land cells are ignored)
//   The pieces, for callers that need them separately:
//     drawOceanTexture(ctx, vp, {Rpx}?)          screen-space wave pattern anchored to the world (all water)
//     drawWaterGlyphs(ctx, cells, w, opts)      per-cell decoration of ocean (1), coast (2) and lake (3) cells:
//                                               the lake fill and its soft depth, the shelf glow, crests, glints
//     drawShore(ctx, w, cells, {s, Rpx, lod, lens})  AFTER the land tiles: the smoothed shoreline (Chaikin through
//                                               the hex-edge midpoints), shallows, foam, sand and surf; world transform
//     drawRivers(ctx, w, {s, Rpx, lod, lens})   world.json rivers, tapered from source to mouth; world transform.
//                                               Runs a queued drawShore first. map.js draws it after the land and
//                                               the terrain glyphs, with the borders, clipped to the world.
//     shoreRegions(w) → {water, land}          the smoothed regions (Path2D, even-odd), for clipping other layers
//
// LOD: far = colour, texture, smoothed shore, shallows and foam; mid adds the river centre line; near adds wave
// crests and surf lines; close adds a second surf line, glints and lake ripples. Everything is deterministic.
//
// Water ids (world.json): 0 land, 1 ocean, 2 coast, 3 lake.
import { hash01 } from "../../hex.js";
import { lodFor, atLeast } from "./lod.js";
import { bucketPx, deviceScale, getSprite, drawSprite } from "./sprites.js";
import { seaField, blitSea } from "./base.js";

export const WATER_OCEAN = 1, WATER_COAST = 2, WATER_LAKE = 3;

/** Lakes: one brighter, fresher blue than the coastal sea (and the same family as the rivers), so a lake two hexes
 *  wide still reads as water at mid zoom. */
export const LAKE_RGB = [64, 146, 202];
const LAKE_CSS = `rgb(${LAKE_RGB.join(",")})`;

let pendingShore = null; // {w, cells, opts}: queued by drawWater, drawn by the next drawRivers (or drawShore)

const worldT = (ctx, vp) =>
  ctx.setTransform(vp.dpr * vp.s, 0, 0, vp.dpr * vp.s, -vp.x0 * vp.dpr * vp.s, -vp.y0 * vp.dpr * vp.s);

export function drawWater(ctx, vp, w, cells, opts = {}) {
  const s = opts.s ?? vp.s;
  const Rpx = opts.Rpx ?? w.grid.R * s;
  const o = { ...opts, s, Rpx, lod: opts.lod ?? lodFor(Rpx), cells };
  worldT(ctx, vp);
  o.seaField = blendWaterTiles(ctx, w, cells, Rpx, vp);
  drawOceanTexture(ctx, vp, o);
  worldT(ctx, vp);
  drawWaterGlyphs(ctx, cells, w, o);
  pendingShore = { w, cells, opts: o };
}

/** Soften the steps between sea tiles of different depth: the blurred sea field (base.js seaField) over the tiles, so
 *  the shallows round the coast and the islands have no hex outline. Without a DOM canvas (node), each sea cell whose
 *  colour differs from a sea neighbour spreads its own colour over its edges with a soft radial falloff. */
function blendWaterTiles(ctx, w, cells, Rpx, vp) {
  const F = vp?.x1 != null && seaField(w); // (at every zoom: at the national one the shelf's hex steps read as a staircase)
  if (F) { ctx.save(); blitSea(ctx, F, vp); ctx.restore(); return true; }
  if (Rpx < 6 || !w.rgb) return false;
  const { grid, water, rgb } = w;
  const R = grid.R, r1 = R * 1.25;
  for (const i of cells) {
    const wt = water[i];
    if (!wt || wt === WATER_LAKE) continue;
    const c = rgb[i];
    let diff = false;
    for (let d = 0; d < 6 && !diff; d++) {
      const j = grid.neighbour(i, d);
      if (j < 0 || !water[j] || water[j] === WATER_LAKE) continue;
      const q = rgb[j];
      diff = Math.abs(c[0] - q[0]) + Math.abs(c[1] - q[1]) + Math.abs(c[2] - q[2]) > 3;
    }
    if (!diff) continue;
    const x = grid.cx(i), y = grid.cy(i);
    const gr = ctx.createRadialGradient(x, y, R * 0.45, x, y, r1);
    gr.addColorStop(0, `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},.6)`);
    gr.addColorStop(1, `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},0)`);
    ctx.fillStyle = gr;
    ctx.fillRect(x - r1, y - r1, 2 * r1, 2 * r1);
  }
}

const newCanvas = (wd, ht) => {
  if (typeof document !== "undefined") {
    const cv = document.createElement("canvas");
    cv.width = wd;
    cv.height = ht;
    return cv;
  }
  return new OffscreenCanvas(wd, ht);
};

// --- ocean texture -------------------------------------------------------------------------------------------------
// Two screen-space patterns with sizes that don't share a small common multiple (128 and 211 css px), so the
// repetition is hard to spot: crisp wave marks (a pale crest over a dark trough) and soft light/dark mottling.

const WAVE_TILE = 128, MOTTLE_TILE = 211;
let patterns = null; // {ctx, dpr, waves, mottle}

function makeWaveTile(dpr) {
  const size = WAVE_TILE;
  const cv = newCanvas(Math.round(size * dpr), Math.round(size * dpr));
  const g = cv.getContext("2d");
  g.scale(dpr, dpr);
  g.lineCap = "round";
  g.lineJoin = "round";
  const marks = [];
  for (let k = 0; k < 15; k++) {
    marks.push({
      x: hash01(k, 41) * size, y: hash01(k, 42) * size,
      len: 6 + hash01(k, 43) * 9, a: 0.07 + hash01(k, 44) * 0.09, kind: hash01(k, 45) < 0.35 ? 2 : hash01(k, 45) < 0.7 ? 1 : 0,
    });
  }
  // kind 0: one crescent, 1: a double hump, 2: two stacked crescents (a little swell)
  const crest = (x, y, len) => {
    g.moveTo(x - len, y + len * 0.12);
    g.quadraticCurveTo(x, y - len * 0.38, x + len, y + len * 0.12);
  };
  const hump = (x, y, len) => {
    g.moveTo(x - len, y);
    g.quadraticCurveTo(x - len / 2, y - len * 0.36, x, y);
    g.quadraticCurveTo(x + len / 2, y - len * 0.36, x + len, y);
  };
  const shape = (m, ox, oy, dy) => {
    const x = m.x + ox, y = m.y + oy + dy;
    if (m.kind === 1) hump(x, y, m.len * 0.75);
    else crest(x, y, m.len * 0.6);
    if (m.kind === 2) crest(x + m.len * 0.35, y + m.len * 0.55, m.len * 0.42);
  };
  for (const pass of [0, 1]) {
    for (const m of marks) {
      g.beginPath();
      for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) shape(m, ox, oy, pass ? 0 : 1.1);
      g.strokeStyle = pass ? `rgba(196,230,252,${m.a})` : `rgba(4,22,40,${m.a * 0.9})`;
      g.lineWidth = pass ? 1 : 1.2;
      g.stroke();
    }
  }
  return cv;
}

function makeMottleTile(dpr) {
  const size = MOTTLE_TILE;
  const cv = newCanvas(Math.round(size * dpr), Math.round(size * dpr));
  const g = cv.getContext("2d");
  g.scale(dpr, dpr);
  for (let k = 0; k < 14; k++) {
    const x = hash01(k, 71) * size, y = hash01(k, 72) * size, r = 26 + hash01(k, 73) * 46;
    const light = hash01(k, 74) < 0.5;
    const a = 0.025 + hash01(k, 75) * 0.03;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const cx = x + ox, cy = y + oy;
        if (cx + r < 0 || cy + r < 0 || cx - r > size || cy - r > size) continue;
        const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r);
        gr.addColorStop(0, light ? `rgba(120,190,230,${a})` : `rgba(0,10,25,${a * 1.4})`);
        gr.addColorStop(1, light ? "rgba(120,190,230,0)" : "rgba(0,10,25,0)");
        g.fillStyle = gr;
        g.fillRect(cx - r, cy - r, 2 * r, 2 * r);
      }
    }
  }
  return cv;
}

/** Wave marks and mottling over the whole canvas, in screen pixels (same size at every zoom) but anchored to the
 *  world. Drawn before the land tiles, so only the water keeps them. Leaves the identity transform set. */
export function drawOceanTexture(ctx, vp, opts = {}) {
  const { s, dpr } = vp;
  if (!patterns || patterns.dpr !== dpr || patterns.ctx !== ctx) {
    patterns = {
      ctx, dpr,
      waves: ctx.createPattern(makeWaveTile(dpr), "repeat"),
      mottle: ctx.createPattern(makeMottleTile(dpr), "repeat"),
    };
  }
  // One pattern pixel = one device pixel; the pattern origin sits at world (0, 0).
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const ox = -vp.x0 * s * dpr, oy = -vp.y0 * s * dpr;
  const Rpx = opts.Rpx ?? 20;
  const W = ctx.canvas.width, H = ctx.canvas.height;
  patterns.mottle.setTransform(new DOMMatrix([1, 0, 0, 1, ox, oy]));
  ctx.fillStyle = patterns.mottle;
  ctx.fillRect(0, 0, W, H);
  // Zoomed far out the marks are as big as a state: keep them quieter there.
  ctx.globalAlpha = Rpx < 6 ? 0.55 : Rpx < 10 ? 0.75 : 1;
  patterns.waves.setTransform(new DOMMatrix([1, 0, 0, 1, ox, oy]));
  ctx.fillStyle = patterns.waves;
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 1;
}

// --- shore analysis (cached per world) -------------------------------------------------------------------------
// mask[i]: bit d set when water cell i has a LAND neighbour in direction d. dist[i]: hex steps from water cell i
// to the nearest land (1 = on the shore), capped at 4; 0 for land.

const shoreCache = new WeakMap();
function shoreInfo(w) {
  let info = shoreCache.get(w);
  if (info && info.water === w.water) return info;
  const { grid, water } = w;
  const n = grid.size;
  const mask = new Uint8Array(n), dist = new Uint8Array(n);
  let front = [];
  for (let i = 0; i < n; i++) {
    if (!water[i]) continue;
    let m = 0;
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbour(i, d);
      if (j >= 0 && !water[j]) m |= 1 << d;
    }
    mask[i] = m;
    if (m) { dist[i] = 1; front.push(i); }
  }
  for (let step = 2; step <= 4 && front.length; step++) {
    const next = [];
    for (const i of front) {
      for (let d = 0; d < 6; d++) {
        const j = grid.neighbour(i, d);
        if (j >= 0 && water[j] && !dist[j]) { dist[j] = step; next.push(j); }
      }
    }
    front = next;
  }
  for (let i = 0; i < n; i++) if (water[i] && !dist[i]) dist[i] = 4;
  info = { water, mask, dist };
  shoreCache.set(w, info);
  return info;
}

const allCells = (w) => {
  const out = [];
  for (let i = 0; i < w.grid.size; i++) if (w.water[i]) out.push(i);
  return out;
};

// --- per-cell water decoration ---------------------------------------------------------------------------------

/** Per-cell decoration of water cells (world transform):
 *   lakes    one bright lake colour (LAKE_RGB), softly deeper (darker) away from the shore
 *   shelf    a soft pale glow where the coastal shelf (2) meets open ocean (1)
 *   crests   (near+) small wave crests on open water, a pale crest over a dark trough
 *   glints   (close) sun glints on oceans and lakes */
export function drawWaterGlyphs(ctx, cells, w, opts = {}) {
  const { grid, water } = w;
  const R = grid.R;
  const s = opts.s ?? 1;
  const Rpx = opts.Rpx ?? R * s;
  const lod = opts.lod ?? lodFor(Rpx);
  const { dist } = shoreInfo(w);
  const px = (v) => v / s; // css px → km

  const lakes = new Path2D(), shelf = new Path2D();
  const drawn = cells instanceof Set ? cells : new Set(cells);
  const deep = []; // [x, y, alpha] soft depth blobs in lakes
  const crests = new Path2D(), glints = new Path2D();
  let nLake = 0, nShelf = 0, nCrest = 0, nGlint = 0;
  const near = atLeast(lod, "near"), close = lod === "close";
  const K = grid.corners;
  for (const i of cells) {
    const wt = water[i];
    if (!wt) continue;
    const x = grid.cx(i), y = grid.cy(i);
    if (wt === WATER_LAKE) {
      // One colour for the whole lake (grown a little so no seam shows), darker toward the middle by soft blobs.
      lakes.moveTo(x + K[0][0] * 1.03, y + K[0][1] * 1.03);
      for (let k = 1; k < 6; k++) lakes.lineTo(x + K[k][0] * 1.03, y + K[k][1] * 1.03);
      lakes.closePath();
      nLake++;
      if (dist[i] >= 2) deep.push(x, y, dist[i] >= 3 ? 0.22 : 0.13);
    }
    if (wt === WATER_COAST && !opts.seaField) { // (the blurred sea field shows the shelf edge already; along hex edges it reads as a hex ring)
      for (let d = 0; d < 6; d++) {
        const j = grid.neighbour(i, d);
        if (j < 0 || water[j] !== WATER_OCEAN) continue;
        if (!drawn.has(j)) continue; // the glow spills onto that neighbour: only where it is drawn too
        shelf.moveTo(x + K[d][0], y + K[d][1]);
        shelf.lineTo(x + K[(d + 1) % 6][0], y + K[(d + 1) % 6][1]);
        nShelf++;
      }
    }
    if (near && dist[i] >= 2) {
      const nC = close ? (hash01(i, 301) < 0.3 ? 2 : 1) : 1;
      const p = close ? 0.62 : 0.42;
      for (let k = 0; k < nC; k++) {
        if (hash01(i, 302 + k) > p) continue;
        const cx = x + (hash01(i, 310 + k) - 0.5) * R * 1.0;
        const cy = y + (hash01(i, 320 + k) - 0.5) * R * 0.9;
        const wl = R * (wt === WATER_LAKE ? 0.16 : 0.24) * (0.75 + hash01(i, 330 + k) * 0.5);
        if (hash01(i, 340 + k) < 0.5) {
          crests.moveTo(cx - wl / 2, cy + wl * 0.06);
          crests.quadraticCurveTo(cx, cy - wl * 0.28, cx + wl / 2, cy + wl * 0.06);
        } else {
          crests.moveTo(cx - wl / 2, cy);
          crests.quadraticCurveTo(cx - wl / 4, cy - wl * 0.2, cx, cy);
          crests.quadraticCurveTo(cx + wl / 4, cy - wl * 0.2, cx + wl / 2, cy);
        }
        nCrest++;
      }
    }
    if (close && hash01(i, 350) < (wt === WATER_LAKE ? 0.22 : 0.1)) {
      const gx = x + (hash01(i, 351) - 0.5) * R * 0.9, gy = y + (hash01(i, 352) - 0.5) * R * 0.8;
      const gr = px(2.2 + hash01(i, 353) * 1.6);
      // a four-pointed sparkle
      glints.moveTo(gx - gr, gy);
      glints.quadraticCurveTo(gx, gy, gx, gy - gr * 0.7);
      glints.quadraticCurveTo(gx, gy, gx + gr, gy);
      glints.quadraticCurveTo(gx, gy, gx, gy + gr * 0.7);
      glints.quadraticCurveTo(gx, gy, gx - gr, gy);
      nGlint++;
    }
  }

  if (nLake) {
    ctx.fillStyle = LAKE_CSS;
    ctx.fill(lakes);
    // The ocean's mottle and waves again over the lakes (they were painted over), a little quieter.
    if (patterns && patterns.ctx === ctx) {
      ctx.save();
      ctx.clip(lakes);
      const m = ctx.getTransform();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = patterns.mottle;
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.globalAlpha = Rpx < 6 ? 0.35 : Rpx < 10 ? 0.45 : 0.6;
      ctx.fillStyle = patterns.waves;
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.setTransform(m);
      ctx.restore();
    }
  }
  if (deep.length) {
    const spr = blobSprite(R * deviceScale(ctx));
    for (let k = 0; k < deep.length; k += 3) {
      ctx.globalAlpha = deep[k + 2];
      drawSprite(ctx, spr, deep[k], deep[k + 1], R);
    }
    ctx.globalAlpha = 1;
  }
  if (nShelf) {
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(110,185,220,.06)";
    ctx.lineWidth = R * 0.55;
    ctx.stroke(shelf);
    ctx.strokeStyle = "rgba(130,200,230,.06)";
    ctx.lineWidth = R * 0.25;
    ctx.stroke(shelf);
  }
  if (nCrest) {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const lw = Math.min(px(close ? 1.5 : 1.15), R * 0.04);
    ctx.save();
    ctx.translate(0, px(1.1));
    ctx.strokeStyle = "rgba(3,20,38,.32)";
    ctx.lineWidth = lw * 1.2;
    ctx.stroke(crests);
    ctx.restore();
    ctx.strokeStyle = "rgba(205,236,252,.42)";
    ctx.lineWidth = lw;
    ctx.stroke(crests);
  }
  if (nGlint) {
    ctx.fillStyle = "rgba(240,250,255,.75)";
    ctx.fill(glints);
  }
}

/** A soft round darkening, 1.6 R in radius (in R units), for lake depth. Low resolution is plenty. */
function blobSprite(devPerR) {
  const upx = bucketPx(devPerR, { min: 4, max: 48 });
  return getSprite("water:depth-blob", upx, { x0: -1.6, y0: -1.6, x1: 1.6, y1: 1.6 }, (g) => {
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1.6);
    gr.addColorStop(0, "rgba(14,52,96,1)");
    gr.addColorStop(0.45, "rgba(14,52,96,.6)");
    gr.addColorStop(1, "rgba(14,52,96,0)");
    g.fillStyle = gr;
    g.fillRect(-1.6, -1.6, 3.2, 3.2);
  });
}

// --- shore geometry (cached per world) ----------------------------------------------------------------------------
// Every water/land boundary of the hex grid, chained into closed loops. Cells beyond the grid count as water, so
// every loop closes, and at every hex corner exactly 0 or 2 boundary edges meet, so the chaining is unambiguous.
// Each loop runs with the water on its RIGHT (corners go clockwise on screen around a water cell).
// The smoothed shoreline is the polygon through the edge MIDPOINTS (a hex zigzag becomes a straight line), rounded
// by Chaikin corner cutting; it stays within ~0.3 R of the hex boundary. The smoothed water region is the even-odd
// fill of a rectangle around the whole grid plus every loop (each loop flips water ↔ land).

const CHAIKIN_ITERS = 3;
const CHUNK = 48; // smoothed points per stroke chunk (for culling to the view)
const A_LAKE = 1, A_VIRTUAL = 2; // point attributes: lake shore; grid-edge (not a real shore, never stroked)

const geomCache = new WeakMap();

// What each stretch of sea shore is made of (owner 2D-6: "beaches all identical"): w.coastKind (Uint8Array per cell,
// 255 = unknown) is set by ext/water2d from water2d.json (OpenStreetMap beaches, dunes, shingle, cliffs and rock,
// mangroves, tidal flats, sea walls; WorldCover / Global Mangrove Watch where nothing is mapped). Indices as its
// "kinds"; unknown draws as sand. Calm shores (mangrove, mud) get turbid shallows and no surf.
export const COAST = Object.freeze({ SAND: 0, DUNE: 1, PEBBLE: 2, ROCK: 3, MANGROVE: 4, MUD: 5, BUILT: 6 });
const CALM = new Set([COAST.MANGROVE, COAST.MUD]);
/** Map shore loop → the coast kind at each of its smoothed points (the land cell just inland of it; 255 unknown), or null. */
function loopKinds(w, G) {
  const K = w.coastKind;
  if (!K) return null;
  if (G.kindsFor === K) return G.kinds;
  const grid = w.grid, R = grid.R;
  G.kindsFor = K;
  G.kinds = new Map(G.loops.map((L) => {
    const a = new Uint8Array(L.x.length);
    for (let q = 0; q < a.length; q++) {
      let v = 255;
      for (const f of [0.35, 0.8, 0.05]) { // (just inland; a little further where the smoothing cut a corner)
        const c = grid.cellAt(L.x[q] - L.nx[q] * R * f, L.y[q] - L.ny[q] * R * f);
        if (c >= 0 && K[c] !== 255) { v = K[c]; break; }
      }
      a[q] = v;
    }
    return [L, a];
  }));
  return G.kinds;
}
/** Build the shoreline geometry now (main.js: in its own task before the first render, which would otherwise). */
export const prepareShore = (w) => void shoreGeom(w);
function shoreGeom(w) {
  let G = geomCache.get(w);
  if (G && G.water === w.water) return G;
  const { grid, water } = w;
  const n = grid.size, K = grid.corners, R = grid.R;
  const wMask = new Uint8Array(n); // water cell: bit d = land neighbour in direction d
  const lMask = new Uint8Array(n); // land cell: bit d = water neighbour in direction d
  const ex0 = [], ey0 = [], ex1 = [], ey1 = [], eAttr = [];
  const out = new Map(); // vertex key → the edge leaving it
  const key = (x, y) => `${Math.round(x * 16)},${Math.round(y * 16)}`;
  const addEdge = (ax, ay, bx, by, attr) => {
    out.set(key(ax, ay), ex0.length);
    ex0.push(ax); ey0.push(ay); ex1.push(bx); ey1.push(by); eAttr.push(attr);
  };
  let xMin = Infinity, yMin = Infinity, xMax = -Infinity, yMax = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = grid.cx(i), y = grid.cy(i);
    if (x < xMin) xMin = x;
    if (x > xMax) xMax = x;
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbour(i, d);
      const a = K[d], b = K[(d + 1) % 6];
      if (water[i]) {
        if (j < 0 || water[j]) continue;
        wMask[i] |= 1 << d;
        addEdge(x + a[0], y + a[1], x + b[0], y + b[1], water[i] === WATER_LAKE ? A_LAKE : 0);
      } else if (j < 0) {
        addEdge(x + b[0], y + b[1], x + a[0], y + a[1], A_VIRTUAL); // reversed: the (virtual) water is outside
      } else if (water[j]) {
        lMask[i] |= 1 << d;
      }
    }
  }

  const loops = [], chunks = [];
  const used = new Uint8Array(ex0.length);
  for (let e0 = 0; e0 < ex0.length; e0++) {
    if (used[e0]) continue;
    const es = [];
    for (let e = e0; e != null && !used[e]; e = out.get(key(ex1[e], ey1[e]))) {
      used[e] = 1;
      es.push(e);
    }
    if (es.length < 3) continue;
    let xs = es.map((e) => (ex0[e] + ex1[e]) / 2), ys = es.map((e) => (ey0[e] + ey1[e]) / 2);
    let at = es.map((e) => eAttr[e]);
    // Iron out the hex staircase first (phase K, no hex look): two [1 2 1] passes over the edge midpoints, so the
    // coast no longer scallops at the hex spacing. Small loops (a lone islet hex) keep their shape.
    if (xs.length >= 12) {
      for (let pass = 0; pass < 2; pass++) {
        const m = xs.length, nx = new Array(m), ny = new Array(m);
        for (let k = 0; k < m; k++) {
          const a = (k + m - 1) % m, b = (k + 1) % m;
          nx[k] = (xs[a] + 2 * xs[k] + xs[b]) / 4;
          ny[k] = (ys[a] + 2 * ys[k] + ys[b]) / 4;
        }
        xs = nx; ys = ny;
      }
    }
    for (let it = 0; it < CHAIKIN_ITERS; it++) {
      const m = xs.length;
      const nx = new Array(2 * m), ny = new Array(2 * m), na = new Array(2 * m);
      for (let k = 0; k < m; k++) {
        const k1 = (k + 1) % m;
        nx[2 * k] = 0.75 * xs[k] + 0.25 * xs[k1];
        ny[2 * k] = 0.75 * ys[k] + 0.25 * ys[k1];
        nx[2 * k + 1] = 0.25 * xs[k] + 0.75 * xs[k1];
        ny[2 * k + 1] = 0.25 * ys[k] + 0.75 * ys[k1];
        na[2 * k] = at[k];
        na[2 * k + 1] = at[k1];
      }
      xs = nx; ys = ny; at = na;
    }
    const m = xs.length;
    const L = {
      x: Float64Array.from(xs), y: Float64Array.from(ys), at: Uint8Array.from(at),
      nx: new Float64Array(m), ny: new Float64Array(m), bbox: bboxOf(xs, ys, 0, m),
    };
    // Water-side unit normals: right of the direction of travel, (-ty, tx) with y down.
    for (let k = 0; k < m; k++) {
      const a = (k + m - 1) % m, b = (k + 1) % m;
      const tx = L.x[b] - L.x[a], ty = L.y[b] - L.y[a];
      const tl = Math.hypot(tx, ty) || 1;
      L.nx[k] = -ty / tl;
      L.ny[k] = tx / tl;
    }
    loops.push(L);
    // Chunks: runs of one attribute, at most CHUNK points, each sharing its last point with the next.
    let s = 0;
    for (let k = 1; k <= m; k++) {
      if (k < m && at[k] === at[s] && k - s < CHUNK) continue;
      const ix = [];
      for (let q = s; q <= k; q++) ix.push(q % m);
      chunks.push({ L, ix, attr: at[s], bbox: bboxOf(ix.map((q) => L.x[q]), ix.map((q) => L.y[q]), 0, ix.length) });
      s = k;
    }
  }

  // The smoothed water region (even-odd): a rectangle well beyond the grid plus every loop. Adding the rectangle
  // a second time flips the parity, which gives the smoothed land region.
  const pad = 6 * R;
  const rect = [xMin - pad, yMin - pad, xMax - xMin + 2 * pad, yMax - yMin + 2 * pad];
  const waterRegion = new Path2D();
  waterRegion.rect(...rect);
  for (const L of loops) {
    waterRegion.moveTo(L.x[0], L.y[0]);
    for (let k = 1; k < L.x.length; k++) waterRegion.lineTo(L.x[k], L.y[k]);
    waterRegion.closePath();
  }
  const landRegion = new Path2D(waterRegion);
  landRegion.rect(...rect);

  G = { water, wMask, lMask, loops, chunks, waterRegion, landRegion };
  geomCache.set(w, G);
  return G;
}

function bboxOf(xs, ys, a, b) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = a; k < b; k++) {
    if (xs[k] < x0) x0 = xs[k];
    if (xs[k] > x1) x1 = xs[k];
    if (ys[k] < y0) y0 = ys[k];
    if (ys[k] > y1) y1 = ys[k];
  }
  return [x0, y0, x1, y1];
}

const outside = (bb, view, pad) => bb[2] < view[0] - pad || bb[0] > view[2] + pad || bb[3] < view[1] - pad || bb[1] > view[3] + pad;

/** Add a chunk's points to path P, pushed `off` km toward the water. */
function traceChunk(P, c, off = 0) {
  const { L, ix } = c;
  for (let k = 0; k < ix.length; k++) {
    const q = ix[k];
    const x = L.x[q] + L.nx[q] * off, y = L.y[q] + L.ny[q] * off;
    k ? P.lineTo(x, y) : P.moveTo(x, y);
  }
}

/** The fill used for a water cell's colour next to the shore (lakes use the lake colour, see drawWaterGlyphs). */
const waterFill = (w, j) => (w.water[j] === WATER_LAKE ? LAKE_CSS : w.colors[j]);

// --- shore: smoothed shoreline, shallows, foam, sand, surf ----------------------------------------------------------

/** The smoothed shore, drawn AFTER the land tiles (world transform):
 *   1. the corner lobes: where the smooth shoreline cuts into a land hex it is filled with the neighbouring water
 *      colour, and where it cuts into a water hex with the neighbouring land colour (the hex steps disappear)
 *   2. on the water side (clipped to the smoothed water region): turquoise shallows, a foam rim, a crisp waterline;
 *      lakes get a bright shoreline highlight; calm shores (mangrove, mud) silty water, rock white foam; close: lake
 *      ripples (the surf itself is ext/motion's wash, Effects on)
 *   3. on the land side: a rim by what the coast is made of (drawRim: sand, dune, shingle, rock, mangrove, mud, wall)
 *  `cells` limits the lobes to those cells (strokes are culled by the view); lens: lobes and a quiet waterline only.
 *  map.js does not need to call this: drawWater() queues it and the next drawRivers() for the same world draws it
 *  first (rivers then run over it). Calling it yourself (e.g. right after the land tiles) clears the queue. */
export const RIM_RPX = 40; // css px of a hex radius beyond which the shore's shallows and rims stop widening (drawShore)
export function drawShore(ctx, w, cells, opts = {}) {
  pendingShore = null;
  const { grid, water } = w;
  if (!w.colors) return;
  const R = grid.R;
  const s = opts.s ?? 1;
  const Rpx = opts.Rpx ?? R * s;
  const lod = opts.lod ?? lodFor(Rpx);
  const lens = !!opts.lens;
  const G = shoreGeom(w);
  // the OSM mainland coast, from the zoom ext/islands2d draws it (its band of hexes: that coast's shallows and rims
  // instead of the grid's smoothed shore, clipped to the band; elsewhere the grid's): {band, loops, bandPath, notBand, sea, land}
  const CO = w.coastShore?.(Rpx) || null;
  if (!G.loops.length) return;
  cells = cells ?? allCells(w);
  const px = (v) => v / s;
  const near = atLeast(lod, "near"), close = lod === "close";
  const K = grid.corners;
  const view = visibleRect(ctx);

  // 1. Lobes: wedges (cell centre → shore edge) in the neighbour's colour, clipped to the region they change to.
  const field = !!w.smoothBase; // render/art/base.js painted the land side already (render/map.js)
  if (Rpx >= 4) {
    const toLand = new Map(), toWater = new Map();
    const gr = 1.03;
    const wedge = (map, colour, x, y, d) => {
      let P = map.get(colour);
      if (!P) map.set(colour, (P = new Path2D()));
      const a = K[d], b = K[(d + 1) % 6];
      P.moveTo(x, y);
      P.lineTo(x + a[0] * gr, y + a[1] * gr);
      P.lineTo(x + b[0] * gr, y + b[1] * gr);
      P.closePath();
    };
    for (const i of cells) {
      const m = water[i] ? G.wMask[i] : G.lMask[i];
      if (!m || CO?.band[i]) continue; // (the OSM coast's band: drawn from that coast, below)
      const x = grid.cx(i), y = grid.cy(i);
      for (let d = 0; d < 6; d++) {
        if (!(m & (1 << d))) continue;
        const j = grid.neighbour(i, d);
        if (water[i]) { if (!field) wedge(toLand, w.colors[j], x, y, d); }
        else wedge(toWater, waterFill(w, j), x, y, d);
      }
    }
    if (toLand.size) {
      ctx.save();
      ctx.clip(G.landRegion, "evenodd");
      for (const [colour, P] of toLand) {
        ctx.fillStyle = colour;
        ctx.fill(P);
      }
      ctx.restore();
    }
    if (toWater.size) {
      ctx.save();
      ctx.clip(G.waterRegion, "evenodd");
      for (const [colour, P] of toWater) {
        ctx.fillStyle = colour;
        ctx.fill(P);
      }
      ctx.restore();
    }
  }

  // The visible shoreline, split into sea and lake shores, plus the offset surf lines.
  // (the surf is not drawn here: ext/motion's wash rolls along the shore while Effects are on; still, the foam rim and
  // the kinds' rims tell the coast: owner 2D-6, no dashed segments)
  const sea = new Path2D(), lake = new Path2D(), ripple = new Path2D();
  const byKind = new Map(); // coast kind → Path2D of the sea shoreline made of it
  const kinds = loopKinds(w, G);
  let nSea = 0, nLake = 0;
  const padV = R * 1.5;
  const inBand = CO ? (x, y) => CO.band[grid.cellAt(x, y)] === 1 : null;
  const chunks = CO ? (CO.chunks ??= bandSplit(G.chunks, inBand)) : G.chunks; // (once per coast level)
  for (const c of chunks) {
    if (c.attr & A_VIRTUAL) continue;
    if (view && outside(c.bbox, view, padV)) continue;
    if (c.attr & A_LAKE) {
      traceChunk(lake, c);
      nLake++;
      if (close && !lens) traceChunk(ripple, c, R * 0.15);
    } else {
      traceChunk(sea, c);
      nSea++;
      const ka = kinds?.get(c.L);
      if (!ka || lens) continue;
      let P = null, cur = -1;
      for (let k = 0; k < c.ix.length; k++) {
        const q = c.ix[k], kd = ka[q] === 255 ? COAST.SAND : ka[q], x = c.L.x[q], y = c.L.y[q];
        if (kd !== cur) {
          if (P) P.lineTo(x, y); // (the stretch ends where the next begins: no gap)
          cur = kd;
          P = byKind.get(kd) || byKind.set(kd, new Path2D()).get(kd);
          P.moveTo(x, y);
        } else P.lineTo(x, y);
      }
    }
  }
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // (the shallows' and rims' widths are in hex radii up to RIM_RPX css px of one, then stay that wide on screen: closer
  // in, a mangrove rim of 0.22 R was 550 m of dark green and the silt 1.1 R out 3 km, Móng Cái s 10, owner review)
  const Rr = Math.min(R, px(RIM_RPX));
  paintShore(ctx, { sea, lake, ripple, byKind, nSea, nLake }, (c) => { c.clip(G.waterRegion, "evenodd"); if (CO) c.clip(CO.notBand, "evenodd"); },
    (c) => { c.clip(G.landRegion, "evenodd"); if (CO) c.clip(CO.notBand, "evenodd"); }, { R: Rr, px, lens, close, near });
  if (!CO) return;
  // the OSM coast's stretch in view (its kinds keyed from the nearest grid shore cell inland, ext/islands2d)
  const sea2 = new Path2D(), kinds2 = new Map();
  let n2 = 0;
  for (const L of CO.loops) {
    let P = null, cur = -1, on = false;
    for (let q = 0; q < L.x.length; q++) {
      const x = L.x[q], y = L.y[q];
      // (across a river's mouth or a bay's, mapped water 40 m inside it too: no shore there)
      if (on && w.shoreWater) { const mx = (x + L.x[q - 1]) / 2 - L.nx[q] * 0.2, my = (y + L.y[q - 1]) / 2 - L.ny[q] * 0.2; if (w.shoreWater(mx, my)) { on = false; P = null; cur = -1; } }
      if (view && (x < view[0] - padV || x > view[2] + padV || y < view[1] - padV || y > view[3] + padV)) { on = false; P = null; cur = -1; continue; }
      const kd = L.kinds[q] === 255 ? COAST.SAND : L.kinds[q];
      if (on) sea2.lineTo(x, y); else { sea2.moveTo(x, y); on = true; n2++; }
      if (lens) continue;
      if (kd !== cur) { if (P) P.lineTo(x, y); cur = kd; P = kinds2.get(kd) || kinds2.set(kd, new Path2D()).get(kd); P.moveTo(x, y); } else P.lineTo(x, y);
    }
  }
  if (n2) paintShore(ctx, { sea: sea2, lake: null, ripple: null, byKind: kinds2, nSea: n2, nLake: 0 }, (c) => { c.clip(CO.bandPath); c.clip(CO.sea); c.clip(CO.notIsl, "evenodd"); },
    (c) => { c.clip(CO.bandPath); c.clip(CO.land); }, { R: Rr, px, lens, close, near });
}

/** Split shore chunks where they enter the OSM coast's band (inBand(x, y)): the runs outside it, as chunks. */
function bandSplit(chunks, inBand) {
  const out = [];
  for (const c of chunks) {
    let run = [];
    const flush = () => { if (run.length > 1) out.push({ L: c.L, ix: run, attr: c.attr, bbox: c.bbox }); run = []; };
    for (const q of c.ix) { if (inBand(c.L.x[q], c.L.y[q])) flush(); else run.push(q); }
    flush();
  }
  return out;
}

/** Steps 2 and 3 of drawShore for one set of shore paths, each side under its own clip (clipWater, clipLand). */
function paintShore(ctx, { sea, lake, ripple, byKind, nSea, nLake }, clipWater, clipLand, { R, px, lens, close, near }) {
  const calm = new Path2D(); // calm shores (mangrove, mud): turbid shallows, no bright foam
  let nCalm = 0;
  for (const k of CALM) if (byKind.has(k)) { calm.addPath(byKind.get(k)); nCalm++; }
  if (!nSea && !nLake) return;

  // 2. Water side. Strokes are centred on the shoreline and clipped, so each width shows by half.
  ctx.save();
  clipWater(ctx);
  if (lens) {
    ctx.strokeStyle = "rgba(225,240,245,.45)";
    ctx.lineWidth = px(2.2);
    if (nSea) ctx.stroke(sea);
    if (nLake) ctx.stroke(lake);
    ctx.restore();
    return;
  }
  if (nSea) {
    // Shallows: turquoise, strongest against the land; then a soft foam band and a crisp waterline.
    const bands = [[1.3, "rgba(70,170,180,.07)"], [0.85, "rgba(80,185,190,.085)"], [0.48, "rgba(110,205,205,.11)"]];
    for (const [k, style] of bands) {
      ctx.strokeStyle = style;
      ctx.lineWidth = Math.max(R * k, px(4));
      ctx.stroke(sea);
    }
    ctx.strokeStyle = "rgba(225,245,248,.24)";
    ctx.lineWidth = Math.max(R * 0.22, px(3));
    ctx.stroke(sea);
    ctx.strokeStyle = "rgba(242,252,252,.62)";
    ctx.lineWidth = Math.max(R * 0.075, px(2));
    ctx.stroke(sea);
    if (nCalm) { // silty water off mangroves and mud flats, over the clear shallows and the foam
      for (const [k, style] of [[1.1, "rgba(122,110,62,.16)"], [0.55, "rgba(132,116,70,.22)"], [0.24, "rgba(110,98,60,.42)"]]) {
        ctx.strokeStyle = style;
        ctx.lineWidth = Math.max(R * k, px(3));
        ctx.stroke(calm);
      }
    }
    if (byKind.has(COAST.ROCK)) { // waves breaking white on rock
      ctx.strokeStyle = "rgba(250,253,255,.55)";
      ctx.lineWidth = Math.max(R * 0.12, px(2.6));
      ctx.stroke(byKind.get(COAST.ROCK));
    }
  }
  if (nLake) {
    // Lakes: a lighter, cleaner rim so even a narrow lake reads at mid zoom.
    ctx.strokeStyle = "rgba(140,210,230,.16)";
    ctx.lineWidth = Math.max(R * 0.7, px(4));
    ctx.stroke(lake);
    ctx.strokeStyle = "rgba(170,225,236,.2)";
    ctx.lineWidth = Math.max(R * 0.3, px(3));
    ctx.stroke(lake);
    ctx.strokeStyle = "rgba(236,248,246,.7)";
    ctx.lineWidth = Math.max(R * 0.07, px(2.2));
    ctx.stroke(lake);
  }
  if (close && nLake) {
    ctx.setLineDash([R * 0.3, R * 0.3]);
    ctx.strokeStyle = "rgba(225,245,250,.24)";
    ctx.lineWidth = px(1.1);
    ctx.stroke(ripple);
    ctx.setLineDash([]);
  }
  ctx.restore();

  // 3. Land side: a sandy beach rim on sea shores, a pale grassy-sand edge on lakes, with a brighter line at the waterline.
  ctx.save();
  clipLand(ctx);
  if (nSea && !byKind.size) { // (no coast kinds yet: a sandy rim all along)
    ctx.strokeStyle = "rgba(226,208,156,.55)";
    ctx.lineWidth = Math.max(R * 0.13, px(2.6));
    ctx.stroke(sea);
    ctx.strokeStyle = "rgba(246,232,190,.5)";
    ctx.lineWidth = Math.max(R * 0.05, px(1.4));
    ctx.stroke(sea);
  }
  for (const [k, P] of byKind) drawRim(ctx, k, P, R, px, near);
  if (nLake) {
    ctx.strokeStyle = "rgba(214,206,160,.42)";
    ctx.lineWidth = Math.max(R * 0.09, px(2.2));
    ctx.stroke(lake);
  }
  ctx.restore();
}

/** The land-side rim of a stretch of coast of kind k (world transform, clipped to the land; strokes show by half):
 *  golden sand, white dune sand, grey shingle, dark rock with a pale wash line, a ragged mangrove fringe, brown mud,
 *  a concrete sea wall. Widths in hex radii with a css-px floor (px). */
export function drawRim(ctx, k, P, R, px, near) {
  const st = (style, wR, wPx, dash = null) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = Math.max(R * wR, px(wPx));
    if (dash) ctx.setLineDash(dash.map((v) => v * R));
    ctx.stroke(P);
    if (dash) ctx.setLineDash([]);
  };
  switch (k) {
    case COAST.DUNE: st("rgba(240,234,212,.7)", 0.2, 3.2); st("rgba(252,250,240,.6)", 0.07, 1.6); break;
    case COAST.PEBBLE: st("rgba(170,164,152,.65)", 0.1, 2.4); if (near) st("rgba(120,114,104,.5)", 0.05, 1.2, [0.02, 0.05]); break;
    case COAST.ROCK: st("rgba(86,80,72,.72)", 0.12, 2.6); if (near) st("rgba(150,142,130,.55)", 0.06, 1.4, [0.05, 0.08]); break;
    case COAST.MANGROVE: st("rgba(40,78,46,.78)", 0.22, 3.4); if (near) st("rgba(62,104,58,.85)", 0.11, 2, [0.03, 0.045]); break;
    case COAST.MUD: st("rgba(140,124,92,.6)", 0.16, 2.8); st("rgba(116,102,76,.5)", 0.05, 1.2); break;
    case COAST.BUILT: st("rgba(160,158,152,.75)", 0.05, 2); st("rgba(90,88,84,.6)", 0.015, 0.8); break;
    default: st("rgba(226,206,150,.6)", 0.13, 2.6); st("rgba(246,232,190,.5)", 0.05, 1.4); // sand
  }
}

/** The smoothed water and land regions as Path2D in world km; fill or clip them with "evenodd". Lets other layers
 *  follow the smoothed coast, e.g. ctx.clip(shoreRegions(w).land, "evenodd") around the state border bands. */
export function shoreRegions(w) {
  const G = shoreGeom(w);
  return { water: G.waterRegion, land: G.landRegion };
}
export const shoreLoops = (w) => shoreGeom(w).loops; // (ext/islands2d coast.js: the grid's land as a nonzero path)

/** Does the map draw the OSM mainland coast now (ext/islands2d: loaded, and the zoom at or past its COAST_RPX)? One
 *  coast a zoom: below it the map draws the grid's smoothed shore, and every layer that follows the shore (clipLand,
 *  fillWater, strokeOnLand, landAt, surfArcs) follows that one, not the OSM line kilometres off it (owner, Cần Giờ:
 *  TP.HCM's outline on the OSM coast and the drawn shore 2 km out, two parallel coastlines at the country zoom). The
 *  zoom is the static render's in progress (render/map.js w.drawRpx), else the camera's. */
export function coastLive(w) {
  return !!w.coastClip && (w.drawRpx ?? w.camRpx?.() ?? Infinity) >= (w.coastMinRpx ?? 0);
}

/** Clip to the land as landAt has it: the grid's smoothed shore, and inside the OSM coast's band that coast
 *  (ext/islands2d w.coastClip: two nonzero paths whose intersection is that land). For every "on land only" layer. */
export function clipLand(ctx, w) {
  const K = coastLive(w) && w.coastClip;
  if (!K) ctx.clip(shoreGeom(w).landRegion, "evenodd");
  else { ctx.clip(K.x); ctx.clip(K.y); }
  clipOutLakes(ctx, w);
}
/** Clip the OpenStreetMap lakes out (ext/water2d w.lakePaths: the lakes in view; their islands stay in). */
export function clipOutLakes(ctx, w) {
  const L = w.lakePaths?.(ctx);
  if (L) ctx.clip(L.out, "evenodd");
}
/** Fill the water as landAt has it (the complement of clipLand's land) in the current fill style. */
export function fillWater(ctx, w) {
  const K = coastLive(w) && w.coastClip, L = w.lakePaths?.(ctx);
  if (L) ctx.fill(L.lakes, "evenodd");
  if (!K) return ctx.fill(shoreGeom(w).waterRegion, "evenodd");
  ctx.save(); ctx.clip(K.xw); ctx.fill(K.yw); ctx.restore();
}

/** Admin outlines on land only (owner, 2026-12-01: real units, drawn on land, never over the sea). draw(p, k) strokes
 *  p with its line widths × k, and is called twice: with the unit's own border cut to the land (k = 1), then with
 *  the drawn shore cut to the unit (k = 2: only the half inside shows), so the line is the border of unit ∩ land.
 *  Islands are land loops of their own and keep their part. path: the unit (Path2D, world units, even-odd). */
export function strokeOnLand(ctx, w, path, draw) {
  const G = shoreGeom(w);
  G.shorePieces ??= linePieces(G.loops, true);
  const K = coastLive(w) && w.coastClip, T = ctx.getTransform(), I = T.inverse(), cv = ctx.canvas;
  const a = I.transformPoint(new DOMPoint(0, 0)), b = I.transformPoint(new DOMPoint(cv?.width ?? 1e9, cv?.height ?? 1e9));
  const seen = (box, m = 0) => box[0] <= b.x + m && box[2] >= a.x - m && box[1] <= b.y + m && box[3] >= a.y - m;
  const inView = (pieces) => { // (only the pieces of a long line in view: dashing the whole country's shore cost ~10 ms a frame)
    const P = new Path2D();
    for (const p of pieces) if (seen(p.box)) P.addPath(p.P);
    return P;
  };
  const body = (fine) => {
    draw(path, 1);
    ctx.save();
    ctx.clip(path, "evenodd");
    if (fine) draw(fine, 2);
    else if (!K) draw(inView(G.shorePieces), 2);
    else { // (the grid's shore off the OSM coast's band, that coast's line in it)
      ctx.save(); ctx.clip(K.notBand, "evenodd"); draw(inView(G.shorePieces), 2); ctx.restore();
      ctx.save(); ctx.clip(K.band); draw(inView(K.pieces), 2); ctx.restore();
    }
    ctx.restore();
  };
  ctx.save();
  clipLand(ctx, w);
  if (!w.borderStroke?.(ctx, T, body, inView, seen)) body(null); // (ext/islands2d/border.js: the fine land border)
  ctx.restore();
}

/** Long lines ({x, y} point arrays; closed: back to the start) in pieces of 256 points with their boxes
 *  (strokeOnLand strokes only those in view). */
export function linePieces(lines, closed) {
  const out = [];
  for (const { x, y } of lines) {
    const n = x.length, m = closed ? n + 1 : n;
    for (let s = 0; s < m - 1; s += 256) {
      const e = Math.min(m - 1, s + 256), P = new Path2D(), box = [Infinity, Infinity, -Infinity, -Infinity];
      for (let k = s; k <= e; k++) {
        const px = x[k % n], py = y[k % n];
        if (k === s) P.moveTo(px, py); else P.lineTo(px, py);
        box[0] = Math.min(box[0], px); box[1] = Math.min(box[1], py); box[2] = Math.max(box[2], px); box[3] = Math.max(box[3], py);
      }
      out.push({ P, box });
    }
  }
  return out;
}

/** Is (x, y) on land as the map draws it? The smoothed shore (sea and lakes are water), islands2d's real islet
 *  outlines (w.isletCells / w.isletAt) and water2d's OpenStreetMap lakes (w.lakeAt, once loaded). The one land mask of
 *  every land layer; a bucket lookup, cheap per frame. */
export function landAt(w, x, y) {
  const grid = w.grid, c = grid.cellAt(x, y);
  if (c < 0) return false;
  if (w.lakeAt?.(x, y)) return false;
  if (w.coastCells?.[c] && coastLive(w)) return w.coastAt(x, y); // (the OSM mainland coast's band, where drawn: ext/islands2d)
  if (w.isletCells?.[c]) return w.isletAt(x, y);
  const G = shoreGeom(w), R = grid.R;
  if (!G.near) { // shore points bucketed by R, and per cell whether one is within 1.5 R (else its water code decides)
    const b = new Map(), shore = new Uint8Array(grid.size);
    for (const L of G.loops) for (let k = 0; k < L.x.length; k++) {
      const q = Math.floor(L.x[k] / R) * 65536 + Math.floor(L.y[k] / R);
      (b.get(q) || b.set(q, []).get(q)).push(L, k);
      const i = grid.cellAt(L.x[k], L.y[k]);
      if (i >= 0) { shore[i] = 1; for (let d = 0; d < 6; d++) { const j = grid.neighbour(i, d); if (j >= 0) shore[j] = 1; } }
    }
    G.near = b; G.shore = shore;
  }
  if (!G.shore[c]) return !w.water[c];
  const bx = Math.floor(x / R), by = Math.floor(y / R);
  let bd = (1.5 * R) ** 2, bl = null, bk = 0;
  for (let i = bx - 1; i <= bx + 1; i++) for (let j = by - 1; j <= by + 1; j++) {
    const a = G.near.get(i * 65536 + j);
    if (a) for (let q = 0; q < a.length; q += 2) {
      const L = a[q], k = a[q + 1], d = (L.x[k] - x) ** 2 + (L.y[k] - y) ** 2;
      if (d < bd) { bd = d; bl = L; bk = k; }
    }
  }
  if (bl) return (x - bl.x[bk]) * bl.nx[bk] + (y - bl.y[bk]) * bl.ny[bk] <= 0;
  return !w.water[c];
}

/** The surf's wash along the smoothed SEA shore (not lakes, not the grid edge, not calm mangrove or mud shores), for
 *  the animated surf (ext/motion, ext/land): each unbroken stretch of shore cut into overlapping runs of 14–28
 *  smoothed points (~8–17 km) in alternating phase groups, so the wash follows the coast without gaps or ruled arcs
 *  (owner 2D-6). Cached per world and coast kinds. Points: x, y, the water-side unit normal nx, ny and ph, a phase
 *  that wanders along the shore (traceSurfArc makes the wash's reach irregular with it); run k covers points
 *  start[k] .. start[k] + len[k] - 1, with bbox[4k..4k+3] and a phase group 0–3. */
export function surfArcs(w) {
  const G = shoreGeom(w);
  const kinds = loopKinds(w, G);
  const coast = coastLive(w) ? w.coastLoops : null; // (the shore the map draws at this zoom: one surf, one coast)
  G.arcsBy ??= new Map();
  const hit = G.arcsBy.get(coast);
  if (hit && hit.kinds === kinds) return hit.arcs;
  const band = coast ? w.coastCells : null, grid = w.grid;
  // (the band's own hexes and the ones next to them: the grid's shore wanders a hex out to sea from the coast, and its surf
  // broke in lines across the bays)
  const inBand = (c) => c >= 0 && (!!band[c] || [0, 1, 2, 3, 4, 5].some((d) => { const j = grid.neighbour(c, d); return j >= 0 && !!band[j]; }));
  const X = [], Y = [], NX = [], NY = [], PH = [], start = [], len = [], group = [], bbox = [];
  let g = 0;
  for (const L of band ? G.loops.concat(coast) : G.loops) {
    const m = L.x.length, ka = L.kinds || kinds?.get(L), own = !L.kinds;
    // (lake shore, grid edge, calm shore: no surf; a grid loop's points in the OSM coast's band: that coast's instead)
    const ok = (q) => !L.at[q] && !(ka && CALM.has(ka[q])) && !(own && band && inBand(grid.cellAt(L.x[q], L.y[q])));
    let q = 0;
    while (q < m) {
      if (!ok(q)) { q++; continue; }
      let e = q;
      while (e + 1 < m && ok(e + 1)) e++;
      // the stretch q..e: runs of 14–28 points, each overlapping the next by 3
      for (let a = q; a < e - 2;) {
        const n = Math.min(e - a + 1, 14 + Math.floor(hash01(a + m, 62) * 15));
        if (n < 8) break; // (a stretch's short tail: its taper would read as a spike)
        start.push(X.length); len.push(n);
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        const h1 = hash01(a, 65) * 6.283, h2 = hash01(a, 66) * 6.283;
        for (let p = a; p < a + n; p++) {
          const x = L.x[p], y = L.y[p];
          X.push(x); Y.push(y); NX.push(L.nx[p]); NY.push(L.ny[p]);
          PH.push(2.2 * Math.sin(p * 0.41 + h1) + 1.6 * Math.sin(p * 0.17 + h2));
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
        bbox.push(x0, y0, x1, y1);
        g = (g + 1 + (hash01(a, 63) < 0.5 ? 0 : 1)) & 3; // (neighbouring runs never share a phase)
        group.push(g);
        a += n - 3;
      }
      q = e + 1;
    }
  }
  const arcs = {
    n: start.length, x: Float32Array.from(X), y: Float32Array.from(Y), nx: Float32Array.from(NX), ny: Float32Array.from(NY),
    ph: Float32Array.from(PH), start: Uint32Array.from(start), len: Uint8Array.from(len), group: Uint8Array.from(group),
    bbox: Float32Array.from(bbox),
  };
  if (G.arcsBy.size > 3) G.arcsBy.clear(); // (the grid's and the coast's levels in: a few at most)
  G.arcsBy.set(coast, { kinds, arcs });
  return arcs;
}

/** Add run k of the wash to the current path of ctx, pushed up to d toward the water: its reach wanders along the
 *  shore and with time t (s) and tapers into the shoreline at both ends, so a run never ends on open water. */
export function traceSurfArc(ctx, A, k, d, t = 0) {
  const s0 = A.start[k], n = A.len[k];
  for (let q = 0; q < n; q++) {
    const p = s0 + q, u = q / (n - 1);
    const off = d * Math.sqrt(Math.sin(u * Math.PI)) * (0.6 + 0.4 * Math.sin(A.ph[p] + t * 0.7));
    const x = A.x[p] + A.nx[p] * off, y = A.y[p] + A.ny[p] * off;
    q ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
}

/** Older name of the shore pass (it used to stroke the hex edges before the land); same as drawShore(). */
export const drawCoastFoam = (ctx, w, opts = {}) => drawShore(ctx, w, opts.cells, opts);

// --- rivers ------------------------------------------------------------------------------------------------------
// Each river is drawn as a filled ribbon whose width grows from source to mouth (the end that lies lower, or in
// water), over a darker bank ribbon, with a lighter centre line on top. Rivers outside the canvas are skipped.

const riverCache = new WeakMap(); // rivers array -> prepared [{pts (source → mouth), cum, len, bbox, rank}]

function prepRivers(w) {
  const rivers = w.raw?.rivers || [], widths = w.riverWidths || null;
  let prep = riverCache.get(rivers);
  if (prep && prep.widths === widths) return prep;
  const grid = w.grid, elev = w.raw?.elev, water = w.water;
  const height = (x, y) => {
    if (!grid || !elev) return null;
    const c = grid.cellAt(x, y);
    if (c < 0) return null;
    return water && water[c] ? -1e4 : elev[c];
  };
  prep = [];
  prep.widths = widths;
  rivers.forEach((rv, idx) => {
    let p = rv.pts;
    if (!p || p.length < 4) return;
    let n = p.length;
    let wm = widths?.[idx]?.length === n / 2 ? Float32Array.from(widths[idx]) : null;
    // pts run in either direction in world.json; make them run source → mouth.
    const h0 = height(p[0], p[1]), h1 = height(p[n - 2], p[n - 1]);
    if (h0 != null && h1 != null && h0 < h1) {
      const q = [];
      for (let k = n - 2; k >= 0; k -= 2) q.push(p[k], p[k + 1]);
      p = q;
      wm?.reverse();
    }
    if (wm && !wm.some((v) => v > 0)) wm = null;
    if (wm) fillGaps(wm, 6);
    [p, wm] = smoothLine(p, wm); // (the line's ~900 m vertices drew a wide river as straight runs and sharp corners)
    n = p.length;
    const cum = new Float64Array(n / 2);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < n; k += 2) {
      if (k) cum[k / 2] = cum[k / 2 - 1] + Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]);
      x0 = Math.min(x0, p[k]); x1 = Math.max(x1, p[k]);
      y0 = Math.min(y0, p[k + 1]); y1 = Math.max(y1, p[k + 1]);
    }
    prep.push({ pts: p, cum, len: cum[cum.length - 1], bbox: [x0, y0, x1, y1], rank: rv.rank, wm, wmax: wm ? Math.max(...wm) : 0 });
  });
  riverCache.set(rivers, prep);
  return prep;
}

/** The world.json rivers as drawn (smoothed, source → mouth): [{pts, cum, len, bbox, rank, wm}]; one geometry for the
 *  ribbons, the flow dashes (ext/motion/ambient.js) and the water tests (waterDrawnAt). */
export const riverLines = (w) => prepRivers(w);

const SMOOTH_TURN = (12 * Math.PI) / 180; // (a bend sharper than this is rounded, in pieces of about this much turn)
/** Round a polyline's bends (flat x,y pairs): each vertex that turns more than SMOOTH_TURN becomes a quadratic curve
 *  from a point before it to one after it (up to just under half of either segment away), with the vertex as its
 *  control point; a straight run stays as it is, and the ends are kept, so joined pieces still join. vals (one per
 *  vertex, or null) follow along: blended where both are > 0, else the nearer one. → [pts, vals]. */
export function smoothLine(p, vals = null) {
  const n = p.length / 2;
  if (n < 3) return [p, vals];
  const out = [p[0], p[1]], ov = vals ? [vals[0]] : null;
  const mix = (a, b, f) => (a > 0 && b > 0 ? a + (b - a) * f : f < 0.5 ? a : b);
  const push = (x, y, v) => {
    if (Math.hypot(x - out[out.length - 2], y - out[out.length - 1]) < 1e-6) return;
    out.push(x, y);
    ov?.push(v);
  };
  for (let i = 1; i < n - 1; i++) {
    const x = p[2 * i], y = p[2 * i + 1], ix = x - p[2 * i - 2], iy = y - p[2 * i - 1], ox = p[2 * i + 2] - x, oy = p[2 * i + 3] - y;
    const li = Math.hypot(ix, iy), lo = Math.hypot(ox, oy);
    let turn = li > 1e-6 && lo > 1e-6 ? Math.acos(Math.max(-1, Math.min(1, (ix * ox + iy * oy) / (li * lo)))) : 0;
    if (turn <= SMOOTH_TURN) { push(x, y, vals?.[i]); continue; }
    const d = 0.49 * Math.min(li, lo), ax = x - (ix / li) * d, ay = y - (iy / li) * d, bx = x + (ox / lo) * d, by = y + (oy / lo) * d;
    const m = Math.min(8, Math.ceil(turn / SMOOTH_TURN));
    for (let j = 0; j <= m; j++) {
      const t = j / m, u = 1 - t;
      push(u * u * ax + 2 * u * t * x + t * t * bx, u * u * ay + 2 * u * t * y + t * t * by,
        vals && (j === 0 ? mix(vals[i - 1], vals[i], 1 - d / li) : j === m ? mix(vals[i], vals[i + 1], d / lo) : vals[i]));
    }
  }
  push(p[2 * n - 2], p[2 * n - 1], vals?.[n - 1]);
  return [out, ov && Float32Array.from(ov)];
}

/** Fill runs of unmeasured (≤ 0) widths of at most `max` vertices between two measured ones, linearly. */
export function fillGaps(a, max) {
  for (let k = 0; k < a.length;) {
    if (a[k] > 0) { k++; continue; }
    let e = k;
    while (e < a.length && !(a[e] > 0)) e++;
    if (k > 0 && e < a.length && e - k <= max) for (let q = k; q < e; q++) a[q] = a[k - 1] + ((a[e] - a[k - 1]) * (q - k + 1)) / (e - k + 1);
    k = e;
  }
  return a;
}

/** The world rectangle the canvas shows under ctx's current (axis-aligned) transform, or null if unknown. */
function visibleRect(ctx) {
  if (!ctx.getTransform || !ctx.canvas) return null;
  const m = ctx.getTransform();
  if (!m.a || !m.d || m.b || m.c) return null;
  const xa = -m.e / m.a, xb = (ctx.canvas.width - m.e) / m.a;
  const ya = -m.f / m.d, yb = (ctx.canvas.height - m.f) / m.d;
  return [Math.min(xa, xb), Math.min(ya, yb), Math.max(xa, xb), Math.max(ya, yb)];
}

/** Add a ribbon around polyline p (flat x,y pairs) to path P; halfWidth(k) gives the half width at vertex k. */
function ribbon(P, p, halfWidth) {
  const n = p.length / 2;
  const L = new Float64Array(n * 2), Rr = new Float64Array(n * 2);
  for (let k = 0; k < n; k++) {
    const i0 = Math.max(0, k - 1) * 2, i1 = Math.min(n - 1, k + 1) * 2;
    let dx = p[i1] - p[i0], dy = p[i1 + 1] - p[i0 + 1];
    const dl = Math.hypot(dx, dy) || 1;
    dx /= dl; dy /= dl;
    // Miter: divide by the cosine between the vertex normal and the outgoing segment's normal (capped).
    let miter = 1;
    if (k > 0 && k < n - 1) {
      let sx = p[k * 2 + 2] - p[k * 2], sy = p[k * 2 + 3] - p[k * 2 + 1];
      const sl = Math.hypot(sx, sy) || 1;
      sx /= sl; sy /= sl;
      miter = 1 / Math.max(0.55, dx * sx + dy * sy);
    }
    const hw = halfWidth(k) * miter;
    L[k * 2] = p[k * 2] - dy * hw; L[k * 2 + 1] = p[k * 2 + 1] + dx * hw;
    Rr[k * 2] = p[k * 2] + dy * hw; Rr[k * 2 + 1] = p[k * 2 + 1] - dx * hw;
  }
  P.moveTo(L[0], L[1]);
  for (let k = 1; k < n; k++) P.lineTo(L[k * 2], L[k * 2 + 1]);
  // Round-ish mouth: go through a point just past the end.
  const e = (n - 1) * 2;
  const ex = p[e] - p[Math.max(0, e - 2)], ey = p[e + 1] - p[Math.max(1, e - 1)];
  const el = Math.hypot(ex, ey) || 1;
  const hwEnd = halfWidth(n - 1);
  P.lineTo(p[e] + (ex / el) * hwEnd * 0.8, p[e + 1] + (ey / el) * hwEnd * 0.8);
  for (let k = n - 1; k >= 0; k--) P.lineTo(Rr[k * 2], Rr[k * 2 + 1]);
  P.closePath();
}

/** Is (x, y) on water the map draws at scale s (css px per map unit): off the land (the sea, a lake's cells) or on a river's
 *  ribbon (its widest measured water, else its class width at s), within pad map units? (Vessels go only there: core/rules
 *  vesselOnWater; the 2D probe asks the same.) */
export function waterDrawnAt(w, x, y, s, pad = 0) {
  const true_ = landAt(w, x, y) ? w.shoreWater?.(x, y) : true; // (where the mapped shorelines are drawn, they say: ext/world; undefined elsewhere)
  return true_ ?? riverHalfWidthAt(w, x, y, s, pad) > 0;
}
/** The half width (map units) of the drawn river ribbon (x, y) is on within pad, the widest there; 0 off every river. */
const RIX_G = 8, RIX_PAD = 3; // (the index's cell and the reach it covers round each river's box, map units)
function riverIndex(prep, mPerUnit) {
  if (prep.ix) return prep.ix;
  const ix = new Map();
  for (const rv of prep) {
    const e = Math.max(RIX_PAD, rv.wm ? rv.wmax / 2 / mPerUnit : 0), b = rv.bbox;
    for (let gx = Math.floor((b[0] - e) / RIX_G); gx <= Math.floor((b[2] + e) / RIX_G); gx++) for (let gy = Math.floor((b[1] - e) / RIX_G); gy <= Math.floor((b[3] + e) / RIX_G); gy++) {
      const k = gx * 65536 + gy, a = ix.get(k);
      if (a) a.push(rv); else ix.set(k, [rv]);
    }
  }
  return (prep.ix = ix);
}
export function riverHalfWidthAt(w, x, y, s, pad = 0) {
  const mPerUnit = (w.raw?.km_per_unit ?? 0.2) * 1000, prep = prepRivers(w);
  // (the rivers near (x, y) from a grid index, which holds each river round its box out to RIX_PAD or its measured half
  // width: the point's cell when no pad is asked and the class width stays within that, else the cells round it out to
  // the rest of the reach. Every river once was scanned then, and the city art asks with a lot's half
  // width at each lot's five points: 1.5 s of the first frames at Hà Nội s 3, the frame rate halved, loop 2D)
  const ix = riverIndex(prep, mPerUnit), gx = Math.floor(x / RIX_G), gy = Math.floor(y / RIX_G), C = Math.max(0.4, 1.2 * Math.sqrt(s / 0.25)) / s;
  let near = ix.get(gx * 65536 + gy) || [];
  if (pad > 0 || C > RIX_PAD) {
    const q = Math.max(0, pad) + Math.max(0, C - RIX_PAD), set = new Set();
    for (let i = Math.floor((x - q) / RIX_G); i <= Math.floor((x + q) / RIX_G); i++) for (let j = Math.floor((y - q) / RIX_G); j <= Math.floor((y + q) / RIX_G); j++) for (const rv of ix.get(i * 65536 + j) || []) set.add(rv);
    near = set;
  }
  let best = 0;
  for (const rv of near) {
    const hw = (rv.wm ? rv.wmax / 2 / mPerUnit : 0) || Math.max(0.4, (10 - rv.rank) * 0.12 * Math.sqrt(s / 0.25)) / s, r = hw + pad, b = rv.bbox;
    if (hw <= best || x < b[0] - r || x > b[2] + r || y < b[1] - r || y > b[3] + r) continue;
    const p = rv.pts;
    for (let k = 0; k + 3 < p.length; k += 2) {
      if ((x < p[k] - r && x < p[k + 2] - r) || (x > p[k] + r && x > p[k + 2] + r) || (y < p[k + 1] - r && y < p[k + 3] - r) || (y > p[k + 1] + r && y > p[k + 3] + r)) continue; // (off the piece's box)
      const ax = p[k], ay = p[k + 1], dx = p[k + 2] - ax, dy = p[k + 3] - ay, L = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
      if (Math.hypot(x - ax - u * dx, y - ay - u * dy) <= r) { best = hw; break; }
    }
  }
  return best;
}

/** A river's ribbon at scale s: Wm the mouth width (css px) by rank, never wider than a good part of a hex; hwPx(k) /
 *  hw(k) the half width at vertex k (css px / map units). Widths (owner 2D-7, "rivers all about the same width"): the
 *  class width by rank, scaled by the measured water width there (water2d.json: ×0.6 for a 70 m stream … ×2 for a 2 km
 *  Mekong branch), never narrower than the measured width itself. drawRivers draws it, riverBank asks it. */
function ribbonWidth(rv, s, Rpx, mPerUnit) {
  const Wm = Math.min(Math.max(0.8, (10 - rv.rank) * 0.24 * Math.sqrt(s / 0.25)), Rpx * 0.3), wm = rv.wm;
  const taper = Math.min(1, rv.len / 450); // short pieces keep their width
  const frac = (k) => 1 - taper * (1 - (0.32 + 0.68 * Math.sqrt(rv.len ? rv.cum[k] / rv.len : 1)));
  const cls = (k) => (wm && wm[k] > 0 ? Math.min(2, Math.max(0.6, (wm[k] / 250) ** 0.4)) : 1);
  const hwPx = (k) => Math.max(0.35, (Wm * frac(k) * cls(k)) / 2);
  return { Wm, hwPx, hw: (k) => Math.max(hwPx(k) / s, wm && wm[k] > 0 ? wm[k] / 2 / mPerUnit : 0) };
}

/** The ribbons drawn at scale s (narrower in map units closer in) as a query: f(x, y) → null more than pad off every
 *  ribbon, else {x, y, side, hw}: the point moved pad past the edge on its own side (±1), hw the half width there (at a
 *  confluence the deepest first, 3 times at most). (improvements.js riverBankAt; onroad.test.mjs) */
export function riverBank(w, s, pad = 0) {
  const mPerUnit = (w.raw?.km_per_unit ?? 0.2) * 1000, Rpx = (w.grid?.R ?? 25) * s, G = RIX_G;
  const ix = new Map();
  for (const rv of prepRivers(w)) {
    const hw = ribbonWidth(rv, s, Rpx, mPerUnit).hw, p = rv.pts;
    for (let k = 0; k + 3 < p.length; k += 2) {
      const h0 = hw(k / 2), h1 = hw(k / 2 + 1), e = Math.max(h0, h1) + pad;
      for (let gx = Math.floor((Math.min(p[k], p[k + 2]) - e) / G); gx <= Math.floor((Math.max(p[k], p[k + 2]) + e) / G); gx++)
        for (let gy = Math.floor((Math.min(p[k + 1], p[k + 3]) - e) / G); gy <= Math.floor((Math.max(p[k + 1], p[k + 3]) + e) / G); gy++) {
          const q = gx * 65536 + gy, l = ix.get(q);
          if (l) l.push(p, k, h0, h1); else ix.set(q, [p, k, h0, h1]);
        }
    }
  }
  return (x, y) => {
    let hit = null;
    for (let it = 0; it < 3; it++) {
      let best = 0, bx = 0, by = 0, nx = 0, ny = 0, side = 0, bh = 0;
      const l = ix.get(Math.floor(x / G) * 65536 + Math.floor(y / G));
      if (l) for (let q = 0; q < l.length; q += 4) {
        const p = l[q], k = l[q + 1], ax = p[k], ay = p[k + 1], dx = p[k + 2] - ax, dy = p[k + 3] - ay, L2 = dx * dx + dy * dy || 1;
        const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)), fx = ax + u * dx, fy = ay + u * dy;
        const d = Math.hypot(x - fx, y - fy), h = l[q + 2] + u * (l[q + 3] - l[q + 2]), r = h + pad;
        if (d >= r || r - d <= best) continue;
        const sd = dx * (y - ay) - dy * (x - ax) < 0 ? -1 : 1, L = Math.sqrt(L2);
        best = r - d; bx = fx; by = fy; side = sd; bh = h;
        nx = (d > 1e-9 ? (x - fx) / d : (-dy / L) * sd) * r; ny = (d > 1e-9 ? (y - fy) / d : (dx / L) * sd) * r;
      }
      if (!best) break;
      x = bx + nx * 1.0001; y = by + ny * 1.0001;
      hit ||= { side, hw: bh };
    }
    return hit ? { x, y, side: hit.side, hw: hit.hw } : null;
  };
}

export function drawRivers(ctx, w, { s, Rpx, lod, lens = false, clip = null }) {
  const R = w.grid?.R ?? (Rpx && s ? Rpx / s : 25);
  Rpx = Rpx ?? R * s;
  lod = lod ?? lodFor(Rpx);
  // The shore queued by drawWater() goes first: it must follow the land tiles, and the rivers run over it.
  if (pendingShore && pendingShore.w === w) {
    const q = pendingShore;
    drawShore(ctx, w, q.cells, { ...q.opts, s, Rpx, lod, lens });
  }
  clip?.(); // (the rivers' own, not the shore's)
  const rivers = prepRivers(w);
  const view = visibleRect(ctx);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  const visible = (rv, padKm) =>
    !view || !(rv.bbox[2] < view[0] - padKm || rv.bbox[0] > view[2] + padKm || rv.bbox[3] < view[1] - padKm || rv.bbox[1] > view[3] + padKm);

  if (lens) {
    // Lens views: one quiet constant-width line, so the rivers orient without competing with the data.
    ctx.strokeStyle = "rgba(120,170,210,.45)";
    for (const rv of rivers) {
      if (!visible(rv, 10)) continue;
      ctx.lineWidth = ribbonWidth(rv, s, Rpx, 1).Wm * 0.8 / s;
      strokePolyline(ctx, rv.pts);
    }
    return;
  }

  // Each river gets its own ribbons: one path for all of them would cancel where two ribbons of opposite
  // winding overlap (confluences). Banks first, then the water, then the centre lines.
  const banks = [], bodies = [], centre = new Path2D();
  let nCentre = 0;
  const showCentre = atLeast(lod, "mid");
  // (widths: ribbonWidth)
  const mPerUnit = (w.raw?.km_per_unit ?? 0.2) * 1000;
  // (where the water's true areas are drawn already, ext/world, a ribbon only fills the stretches with none)
  const real = !!view && !!w.shoresIn?.(view);
  for (const rv of rivers) {
    const { Wm, hwPx: px, hw: wide } = ribbonWidth(rv, s, Rpx, mPerUnit), hid = (f) => (real && rv.wm ? (k) => (rv.wm[k] > 0 ? 0 : f(k)) : f), hwPx = hid(px), hw = hid(wide);
    if (!visible(rv, (Wm * 2) / s + (rv.wm ? 8 : 0))) continue;
    const body = new Path2D(), bank = new Path2D();
    ribbon(body, rv.pts, hw);
    ribbon(bank, rv.pts, (k) => (hwPx(k) ? hw(k) + (hwPx(k) * 0.25 + 0.75) / s : 0));
    bodies.push(body);
    banks.push(bank);
    if (showCentre && !real && Wm >= 2.2) {
      // The centre line starts some way down, where the river has some width.
      const p = rv.pts;
      let started = false;
      for (let k = 0; k < p.length; k += 2) {
        if (rv.cum[k / 2] < rv.len * 0.3 * Math.min(1, rv.len / 450)) continue; // (the taper, ribbonWidth)
        if (!started) { centre.moveTo(p[k], p[k + 1]); started = true; }
        else centre.lineTo(p[k], p[k + 1]);
      }
      nCentre++;
    }
  }
  ctx.fillStyle = "rgba(38,52,30,.42)";
  for (const P of banks) ctx.fill(P);
  ctx.fillStyle = "#3f8cc4";
  for (const P of bodies) ctx.fill(P);
  if (nCentre) {
    ctx.strokeStyle = "rgba(150,210,240,.55)";
    ctx.lineWidth = Math.max(0.6, Math.min(2.2, Rpx * 0.035)) / s;
    ctx.stroke(centre);
  }
}

function strokePolyline(ctx, p) {
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  for (let k = 2; k < p.length; k += 2) ctx.lineTo(p[k], p[k + 1]);
  ctx.stroke();
}

/** Stroke flat [x0, y0, x1, y1, ...] segment pairs in one path. */
export function strokeSegs(ctx, segs, style, width) {
  ctx.beginPath();
  for (let k = 0; k < segs.length; k += 4) {
    ctx.moveTo(segs[k], segs[k + 1]);
    ctx.lineTo(segs[k + 2], segs[k + 3]);
  }
  ctx.strokeStyle = style;
  ctx.lineWidth = width;
  ctx.stroke();
}
