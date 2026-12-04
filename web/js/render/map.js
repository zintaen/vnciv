// Draws the hex world. Two layers:
//  * drawStatic(): everything that only depends on the view, the lens and toggles (ocean, tiles, biome and
//    relief glyphs, rivers, borders, city tiles, resources, edge fog, state names). main.js renders it into an
//    offscreen cache and blits it.
//  * drawOverlay(): the selection, drawn every frame on top.
// `vp` is the static layer's viewport: {x0, y0, x1, y1} in km, `s` = css px per km, `dpr` = device pixel ratio.
// World drawing uses transform dpr·s with the origin at (x0, y0); screen-space drawing uses dpr.
//
// The tile ART lives in render/art/: terrain.js (cover + relief glyphs), city.js (city tiles, capital landmark)
// and water.js (ocean texture, foam, lakes, rivers). This file orders the layers and draws the map furniture
// (borders, resources, state names, fog, selection). web/dev/art.html shows every art piece side by side.
import { css, smoothstep } from "../color.js";
import { OCEAN_DEEP_CSS } from "../terrain.js";
import { LABEL_FONT, LABEL_SPACING, stateIndex, stateOutline } from "../world.js";
import { drawIcon, hasIcon } from "../icons.js";
import { drawTerrainGlyphs, GLYPHS_MIN_RPX, GROW_RPX } from "./art/terrain.js";
import { SYM } from "./art/sprites.js";
import { drawCityTile, cityTileVisible, cityIsDot, metroSpill } from "./art/city.js";
import { drawWater, drawRivers, strokeSegs } from "./art/water.js";
import { drawBaseField, regionLoops } from "./art/base.js";
import { adminLevel, lensLevel, unitColours } from "./art/admin.js";
import { clipLand, clipOutLakes, fillWater, strokeOnLand } from "./art/water.js";
import { lodFor } from "./art/lod.js";
import { reducedMotion as sysReduced } from "../app/motion.js";
import { createDeclutter, PRIORITY } from "../app/declutter.js";
import { hash01 } from "../core/util.js";

export const OCEAN_BG = OCEAN_DEEP_CSS;
export { cityIsDot } from "./art/city.js";

/**
 * z order of the built-in steps of drawStatic(). A registered static layer (app.registerStaticLayer, passed here as
 * opts.layers) with z between two steps draws after the lower one and before the higher one; a layer whose z equals
 * a step's draws right after that step. Suggested slots:
 *   45  tile improvements under the rivers (farms, terrain decals)
 *   55  roads and railroads (above rivers and borders, below the city tiles)
 *   58  restricted ground / protected land hatching on hexes
 *   65  sites on hexes: ports, airports, forts, wonders, district plaques (above city tiles, under the fog)
 *   85  trade routes and other long lines over everything on the map (above resources, below state names)
 *   95  labels above the state names (rarely needed)
 */
export const Z = Object.freeze({
  WATER: 10, LAND: 20, GRID: 30, GLYPHS: 40, RIVERS_BORDERS: 50, CITIES: 60, FOG: 70, RESOURCES: 80, LABELS: 90,
});

/** Is a static layer drawn at this zoom? (its visible() and its minRpx / maxRpx range) */
export function layerActive(l, Rpx) {
  if (!l || typeof l.draw !== "function") return false;
  if (l.minRpx != null && Rpx < l.minRpx) return false;
  if (l.maxRpx != null && Rpx >= l.maxRpx) return false;
  try {
    return typeof l.visible !== "function" || l.visible() !== false;
  } catch (err) {
    layerError(l, "visible", err);
    return false;
  }
}

const failedLayers = new WeakSet();
/** Log a layer's first failure (per layer object) and carry on; the rest of the map still draws. */
export function layerError(l, what, err) {
  if (failedLayers.has(l)) return;
  failedLayers.add(l);
  console.error(`static layer "${l?.id}" ${what}() failed; it is skipped while it keeps failing`, err);
}

// Options handed to a layer's draw() / warm(): the zoom, the visible cells and transform helpers.
function layerOpts(ctx, vp, w, opts, extra) {
  const { s, dpr } = vp;
  const dc = createDeclutter(); // one per render: the static layers' icons and labels
  dc.reset(48 / s);
  // the city plates drawn over the map each frame: labels and icons keep out of where they may stand
  const banners = [];
  if (opts.bannerBoxes) {
    try {
      const Rpx0 = w.grid.R * s;
      for (const b of opts.bannerBoxes(ctx, Rpx0, (x, y) => [(x - vp.x0) * s, (y - vp.y0) * s]) || []) {
        const k = [b[0] / s + vp.x0, b[1] / s + vp.y0, b[2] / s + vp.x0, b[3] / s + vp.y0];
        banners.push(k);
        dc.claim(k[0], k[1], k[2], k[3], PRIORITY.label, "banner");
        opts.labelBoxes?.push(k); // (and every frame's motion declutter: planes and ships no longer pass over a city's plate)
      }
    } catch (err) { console.warn("banner boxes", err); }
  }
  const Rpx = w.grid.R * s, lift = !opts.snapshot && opts.app?.lift;
  return {
    Rpx, s, dpr, lod: lodFor(Rpx),
    lens: opts.lens || null, selectedCity: opts.selectedCity || null, showResources: !!opts.showResources,
    snapshot: !!opts.snapshot, app: opts.app || null,
    // ctx back to world units (km, the default when draw() is called) or to screen css px of this canvas
    world: () => ctx.setTransform(dpr * s, 0, 0, dpr * s, -vp.x0 * dpr * s, -vp.y0 * dpr * s),
    screen: () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0),
    toScreen: (x, y) => [(x - vp.x0) * s, (y - (lift ? lift(x, y) : 0) - vp.y0) * s],
    // a drawn label's box in screen css px of this canvas → opts.labelBoxes in km (main.js keeps sprites out of it)
    label: opts.labelBoxes ? (x0, y0, x1, y1, poly = null) => {
      const b = [x0 / s + vp.x0, y0 / s + vp.y0, x1 / s + vp.x0, y1 / s + vp.y0];
      // (poly: [x, y, …] css px, the outline of a name set along a line; main.js labelClipPath clips that, not its box)
      if (poly) b.poly = poly.map((v, i) => v / s + (i % 2 ? vp.y0 : vp.x0));
      opts.labelBoxes.push(b);
      dc.claim(b[0], b[1], b[2], b[3], PRIORITY.label, "label");
    } : null,
    // an icon's box (map units) before it draws: false = another layer's icon or a label is there, leave it out. The
    // granted boxes seed every frame's motion declutter (app/declutter.js), so the moving map keeps clear of them too.
    claim(x0, y0, x1, y1, p = PRIORITY.site) {
      if (!dc.claim(x0, y0, x1, y1, p, this.owner)) return false;
      opts.iconBoxes?.push([x0, y0, x1, y1]);
      return true;
    },
    owner: "",
    // does a box (screen css px of this canvas) overlap a label an earlier layer reported? (labels from different
    // layers stay apart: a later layer skips or moves its own)
    taken: (x0, y0, x1, y1) => {
      const a = x0 / s + vp.x0, b = y0 / s + vp.y0, c = x1 / s + vp.x0, d = y1 / s + vp.y0;
      for (const B of [opts.labelBoxes || [], banners]) for (const p of B) if (a < p[2] && p[0] < c && b < p[3] && p[1] < d) return true;
      return false;
    },
    ...extra,
  };
}

/**
 * Draw the static layer into ctx (see the header for `vp`).
 * opts:
 *   lens            a lenses.json lens or null (terrain)
 *   showResources   draw resource icons
 *   resourceFilter  {types?: Set<typeId>, minValue?: number} | null: only matching resources are drawn
 *   selectedCity    the selected city (passed to the city art as `selected`)
 *   edgeFog = true  sea mist beyond the world's edges
 *   labels = true   the big state names
 *   hits            optional object; gets hits.resources = [{item, x, y, r}] (x, y in km, r in css px)
 *   timings         optional {section: ms} for profiling (registered layers time as "layer:<id>")
 *   layers          registered static layers ({id, z, draw(ctx, vp, w, o), visible?, minRpx?, maxRpx?}, see
 *                   app.registerStaticLayer in main.js), drawn at their z among the steps below (see Z)
 *   app             handed to the layers as o.app
 *   snapshot        true when drawing a share image (layers see o.snapshot)
 *   labelBoxes      optional array; gets [x0, y0, x1, y1] in km for each label a layer reports with o.label()
 *
 * A layer's draw(ctx, vp, w, o) starts in world units (km; o.screen() / o.world() switch transforms) with ctx saved
 * and restored around it. o = {Rpx, s, dpr, lod, lens, selectedCity, showResources, snapshot, app, cells, range,
 * world(), screen(), toScreen(x, y) → css px, label(x0, y0, x1, y1) | null, taken(x0, y0, x1, y1) → bool}: a label layer reports each drawn label's
 * box (screen css px, text + halo) with o.label?.(...) so close-zoom sprites stay off it. An error is logged once per layer and the layer is skipped.
 */
/** drawStatic() in steps: a generator that yields after each built-in step and each layer, so a caller can spread one
 * render over several tasks (main.js re-renders the startup batch that way while the old cache stays on screen).
 * The canvas must not be used by anything else until it is done. */
export function* drawStaticSteps(ctx, vp, w, opts) {
  // w.drawRpx: the zoom being drawn, while each slice of it runs (render/art/water.js coastLive: the one coast of this
  // zoom for every layer's land clip, also for a share image or a video frame at another zoom than the camera's)
  const it = staticSteps(ctx, vp, w, opts), Rpx = w.grid.R * vp.s;
  for (;;) {
    let r;
    w.drawRpx = Rpx;
    try { r = it.next(); } finally { w.drawRpx = undefined; }
    if (r.done) return;
    yield r.value;
  }
}

function* staticSteps(ctx, vp, w, opts) {
  const { grid } = w;
  const { s, dpr } = vp;
  const R = grid.R;
  const Rpx = R * s;
  const lod = lodFor(Rpx);
  const W = w.raw.width, H = w.raw.height;
  const { r0, r1, c0, c1 } = grid.range(vp.x0, vp.y0, vp.x1, vp.y1);
  const worldT = () => ctx.setTransform(dpr * s, 0, 0, dpr * s, -vp.x0 * dpr * s, -vp.y0 * dpr * s);

  const T = opts.timings; // optional {section: ms} for profiling
  let tMark = T ? performance.now() : 0;
  const D = globalThis.__mapDebug; // set only by tools/sweep2d.py (web/dev/sweep.js): tags what each step draws
  const lap = (name) => {
    if (!T) return;
    const t = performance.now();
    T[name] = (T[name] || 0) + t - tMark;
    tMark = t;
  };
  // symbol-scale stamps (icons, upright art past GROW_RPX) recorded into opts.symbols instead (art/sprites.js SYM)
  SYM.canvas = ctx.canvas; SYM.list = opts.symbols || null; SYM.seen = new WeakMap();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = OCEAN_BG;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  worldT();

  // Visible cells, row by row.
  const cells = [];
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) cells.push(r * grid.cols + c);

  // Registered static layers, by z (stable), drawn by upTo(z) before each built-in step.
  const layers = (opts.layers || []).filter((l) => layerActive(l, Rpx)).sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  let nextLayer = 0;
  let lo = null;
  function* upTo(z) {
    while (nextLayer < layers.length && (layers[nextLayer].z ?? 0) < z) {
      const l = layers[nextLayer++];
      lo ??= layerOpts(ctx, vp, w, opts, { cells, range: { r0, r1, c0, c1 } });
      lo.owner = l.id;
      if (D) D.layer = l.id; // (web/dev/sweep.js: what this layer draws is tagged with its id)
      ctx.save();
      lo.world();
      try {
        l.draw(ctx, vp, w, lo);
      } catch (err) {
        layerError(l, "draw", err);
      }
      ctx.restore();
      lap(`layer:${l.id}`);
      yield;
    }
    if (D) D.layer = `step:${z}`; // (Z: the built-in step drawn next)
    worldT();
  }
  yield* upTo(Z.WATER);

  // Corners grown by ~0.7px so neighbouring fills overlap (no seams).
  const grow = (R + 0.7 / s) / R;
  const K = grid.corners.map(([x, y]) => [x * grow, y * grow]);
  const tile = (i) => {
    const x = grid.cx(i), y = grid.cy(i);
    ctx.beginPath();
    ctx.moveTo(x + K[0][0], y + K[0][1]);
    for (let k = 1; k < 6; k++) ctx.lineTo(x + K[k][0], y + K[k][1]);
    ctx.fillStyle = w.colors[i];
    ctx.fill();
  };

  // 1. Water tiles, then the water art (texture, per-cell decoration, coast foam).
  for (const i of cells) if (w.water[i]) tile(i);
  drawWater(ctx, vp, w, cells, { Rpx, s, lod });
  lap("water"); yield;

  // 2. Land tiles.
  yield* upTo(Z.LAND);
  for (const i of cells) if (!w.water[i]) tile(i);
  // No hex look (phase K): the land is one seamless, softly blended surface over the tiles (render/art/base.js), from
  // the terrain colours or the lens's; a lens constant per province / former province is then filled on the real
  // outlines (render/art/admin.js, ext/basemap). The smoothed shore skips its land lobes once the field covers them.
  w.smoothBase = drawBaseField(ctx, w, vp, opts.lens && w.rgb ? w.rgb : w.terrainColors);
  if (opts.lens && w.admin) drawLensUnits(ctx, w, opts.lens);
  lap("land"); yield;
  if (w.dim) drawBandEdge(ctx, w, s);

  // 3. (No hex grid: the cells stay for computation and hit-testing only.)
  yield* upTo(Z.GRID);

  // 4. Biome + relief glyphs (terrain view only, readable sizes only).
  lap("grid"); yield;
  yield* upTo(Z.GLYPHS);
  if (!opts.lens && Rpx > GLYPHS_MIN_RPX) { yield* glyphTileSteps(ctx, vp, w, { Rpx, s, lod }); worldT(); }
  lap("glyphs"); yield;

  // 5. Rivers and borders, clipped to the world rectangle.
  yield* upTo(Z.RIVERS_BORDERS);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();
  // (the provinces' colour bands go under the rivers: a band runs along a border, and a river is often one, so at the
  // close zooms each half of it took its province's tint and one river read as two; loop 2D, the Hậu at Cần Thơ)
  drawBorders(ctx, w, s, Rpx, !!opts.lens, "bands");
  drawRivers(ctx, w, { s, Rpx, lod, lens: !!opts.lens });
  drawBorders(ctx, w, s, Rpx, !!opts.lens, "lines");
  ctx.restore();

  // 6. City tiles.
  lap("rivers+borders"); yield;
  yield* upTo(Z.CITIES);
  ctx.save();
  clipOutLakes(ctx, w); // (no city block over a lake: Hồ Tây sits in Hà Nội's tiles; ext/water2d)
  yield* cityTileSteps(ctx, w, Rpx, s, lod, opts.selectedCity || null, vp);
  ctx.restore();
  lap("cities"); yield;

  // 7. Sea mist around the edges of the known world.
  yield* upTo(Z.FOG);
  if (opts.edgeFog !== false) drawEdgeFog(ctx, vp, W, H);
  lap("fog"); yield;

  // 8. Screen-space bits: resources, then the big state names.
  yield* upTo(Z.RESOURCES);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const placed = opts.showResources && w.resources ? drawResources(ctx, vp, w, r0, r1, c0, c1, Rpx, opts.resourceFilter) : [];
  if (opts.hits) opts.hits.resources = placed;
  lap("resources"); yield;
  yield* upTo(Z.LABELS);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (opts.labels !== false) drawStateLabels(ctx, vp, w, Rpx);
  lap("labels"); yield;
  yield* upTo(Infinity);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

export function drawStatic(ctx, vp, w, opts) {
  for (const step = drawStaticSteps(ctx, vp, w, opts); !step.next().done;);
}

// The terrain glyphs (textures, fields, every stamp: render/art/terrain.js) depend only on the world and the zoom, so
// they are rendered into world-anchored tiles of GLYPH_TILE css px, cached, and blitted: a pan re-renders only the
// tiles that come into view (country zoom: ~60 ms → a few ms per re-render; desktop, see glyphTileSteps for phones). A tile draws the cells round it with a
// margin of 2 hex radii (the tallest stamp) clipped to itself, so neighbouring tiles meet without a seam. LRU, kept
// under about twice the static cache's pixels.
const GLYPH_TILE = 256;
let GLYPH_TILES = (dpr) => dpr < 2; // (see glyphTileSteps: on a dpr-2/3 screen the tile uploads cost more than the stamps)
export function setGlyphTiles(fn) { GLYPH_TILES = fn; }
let glyphTiles = new WeakMap(); // world → {map: key → canvas (insertion order = LRU), px}
/** Drop the cached glyph tiles (web/dev/sweep.js, to record what a tile draws). */
export function clearGlyphTiles() { glyphTiles = new WeakMap(); }
/** Glyph tiles painted / re-used since load (tools and tests). */
export const glyphTileStats = { painted: 0, reused: 0 };
function* glyphTileSteps(ctx, vp, w, { Rpx, s, lod }) {
  const dpr = vp.dpr || 1, keep = GLYPH_TILES(dpr) && Rpx <= GROW_RPX, R = w.grid.R; // (past GROW_RPX the upright art is recorded, not cached in tiles)
  // cached tiles on dpr < 2 screens; on a dpr-2/3 phone each tile is painted straight into the canvas under a clip (the
  // uploads of cached tile bitmaps cost more than the stamps there), tile by tile: either way the step
  // yields after every painted tile, so a render spread over tasks (main.js renderStaticSoon) never blocks for long
  const css = GLYPH_TILE, T = css / s, n = Math.round(css * dpr);
  let C = glyphTiles.get(w);
  if (!C) glyphTiles.set(w, (C = { map: new Map(), px: 0 }));
  const budget = 2 * ctx.canvas.width * ctx.canvas.height + 8 * n * n;
  const ix0 = Math.floor(vp.x0 / T), ix1 = Math.floor(vp.x1 / T), iy0 = Math.floor(vp.y0 / T), iy1 = Math.floor(vp.y1 / T);
  const base = `${s}|${dpr}|${w.smoothBase ? 1 : 0}|${lod}|${w.coastV || 0}`; // (coastV: the OSM coast's land mask, ext/islands2d)
  const cellsAround = (ix, iy) => {
    const { r0, r1, c0, c1 } = w.grid.range(ix * T - 2 * R, iy * T - 2 * R, (ix + 1) * T + 2 * R, (iy + 1) * T + 2 * R);
    const cells = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) cells.push(r * w.grid.cols + c);
    return cells;
  };
  const D = globalThis.__mapDebug; // (tools: the tag of what draws next, set again after each yield)
  for (let iy = iy0; iy <= iy1; iy++) for (let ix = ix0; ix <= ix1; ix++) {
    if (D) D.layer = "step:40";
    if (!keep) { // straight into the canvas, clipped to this tile
      ctx.save();
      ctx.setTransform(dpr * s, 0, 0, dpr * s, -vp.x0 * dpr * s, -vp.y0 * dpr * s);
      ctx.beginPath();
      ctx.rect(ix * T, iy * T, T, T);
      ctx.clip();
      drawTerrainGlyphs(ctx, cellsAround(ix, iy), w, { Rpx, s, lod, bridges: true });
      ctx.restore();
      glyphTileStats.painted++;
      yield;
      continue;
    }
    const key = `${base}|${ix}|${iy}`;
    let cv = C.map.get(key), painted = false;
    if (cv) { C.map.delete(key); C.map.set(key, cv); glyphTileStats.reused++; } else {
      glyphTileStats.painted++;
      painted = true;
      // painted on an OffscreenCanvas and kept as an ImageBitmap (rasterised and immutable: a plain canvas used as a
      // source may keep its recorded draw list and replay it on every blit)
      const oc = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(n, n) : Object.assign(document.createElement("canvas"), { width: n, height: n });
      const g = oc.getContext("2d");
      g.setTransform(dpr * s, 0, 0, dpr * s, -ix * T * dpr * s, -iy * T * dpr * s);
      drawTerrainGlyphs(g, cellsAround(ix, iy), w, { Rpx, s, lod, bridges: true });
      cv = oc.transferToImageBitmap ? oc.transferToImageBitmap() : oc;
      C.map.set(key, cv);
      C.px += n * n;
      for (const [k, old] of C.map) { if (C.px <= budget) break; C.map.delete(k); C.px -= old.width * old.height; old.close?.(); }
    }
    // (the tiles' device offsets share one fractional part, so rounding keeps them edge to edge)
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(cv, Math.round((ix * T - vp.x0) * s * dpr), Math.round((iy * T - vp.y0) * s * dpr));
    ctx.restore();
    if (painted) yield;
  }
}

// Past CITY_GROW_RPX a city hex cross-fades (to 1.75× that) into a lattice of tiles a quarter its size, fixed on the
// map (the middle one the city, the others mid-rise in three variants that stay cached): at street zoom buildings keep
// a believable size instead of 2,000 px towers, and the lattice never moves with the zoom (no pops).
const CITY_GROW_RPX = 200, CITY_SUB = 0.25, LATTICE_K = 0.72;
function cityLattice(ctx, city, x, y, R, o) {
  const u = smoothstep(0, 1, (o.Rpx - CITY_GROW_RPX) / (0.75 * CITY_GROW_RPX));
  const a0 = ctx.globalAlpha;
  if (u < 1) {
    if (u > 0) ctx.globalAlpha = a0 * (1 - u);
    drawCityTile(ctx, city, x, y, R, o);
    ctx.globalAlpha = a0;
  }
  if (u <= 0) return;
  ctx.globalAlpha = a0 * u;
  // (a little closer than touching hexes, the tile art stops short of its hex: on the map-fixed lattice of built-up
  // hexes closer still, LATTICE_K, so a sub-tile's art meets its neighbours' and no small hexagon shows)
  const G0 = o.grid && o.built && o.cell != null, k = G0 ? LATTICE_K : 0.86;
  const r = R * CITY_SUB, dx = r * Math.sqrt(3) * k, dy = r * 1.5 * k, n = Math.ceil(1.2 / CITY_SUB);
  // (the ring: mid-rise in two densities, towers only in the middle tile)
  const rings = [{ ...city, population: Math.min(city.population, 4e5) }, { ...city, population: Math.min(city.population, 1.6e5) }];
  const sub = { ...o, Rpx: o.Rpx * CITY_SUB };
  const list = [];
  // The lattice is fixed on the map, not on the hex: a hex takes the lattice's slots whose centre falls in it, so two
  // built-up hexes side by side meet with no gap and no hex-shaped cluster (owner: "lục giác"; loop 2D: the city read
  // as hexagons with gaps between the cells at s 12). Against a hex that is not built up its edge slots thin out by a
  // fixed draw, a ragged edge rather than the hex's outline. Without the grid (a tool's call): the hex's own disc.
  const G = o.grid, built = o.built;
  if (G && built && o.cell != null) {
    const j0 = Math.floor((y - R) / dy), j1 = Math.ceil((y + R) / dy);
    for (let j = j0; j <= j1; j++) {
      const i0 = Math.floor((x - R) / dx - j / 2), i1 = Math.ceil((x + R) / dx - j / 2);
      for (let i = i0; i <= i1; i++) {
        const px = dx * (i + j / 2), py = dy * j;
        if (G.cellAt(px, py) !== o.cell) continue;
        const d = Math.hypot(px - x, py - y) / R;
        if (d > 0.62) { // (near the edge: the hex across it built up? else thinned by a fixed draw)
          const nb = G.cellAt(x + (px - x) * 1.6, y + (py - y) * 1.6);
          if (!built.has(nb) && hash01((i + 4096) * 8191 + j + 4096, 41) > 1.6 - d) continue;
        }
        list.push([py, px, i, j, d]);
      }
    }
    let c = null; // (the city's own tile on the slot nearest the hex's centre)
    for (const q of list) if (!c || q[4] < c[4]) c = q;
    if (c) { c[2] = 0; c[3] = 0; }
  } else for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
    const px = x + dx * (i + j / 2), py = y + dy * j;
    if (Math.hypot(px - x, py - y) > R * 0.92 - r * 0.5) continue;
    list.push([py, px, i, j]);
  }
  list.sort((a, b) => a[0] - b[0]); // back to front
  // eight ring variants (two densities × four seeds) picked by a hash of the slot, so no pattern repeats in rows; few
  // enough distinct sprites to stay cached while the map pans (render/art/city.js)
  for (const [py, px, i, j] of list) {
    if (!i && !j) { drawCityTile(ctx, city, px, py, r, { ...sub, seed: o.seed }); continue; }
    const h = G && built ? hash01((i + 4096) * 8191 + j + 4096, 37) : hash01((o.seed ?? 0) * 977 + (i + 64) * 131 + j + 64, 37);
    drawCityTile(ctx, rings[h < 0.35 ? 1 : 0], px, py, r, { ...sub, seed: (o.seed ?? 0) * 7 + 1 + Math.floor(h * 1e4) % 4 });
  }
  ctx.globalAlpha = a0;
}

// (a generator: at street zoom a city hex is a lattice of tiles, so the step yields after each city hex)
function* cityTileSteps(ctx, w, Rpx, s, lod, selectedCity, vp) {
  const { grid } = w;
  const R = grid.R;
  // Only cities near the viewport: every tile is a cached sprite, and painting sprites for the whole country at a
  // new zoom is what made the first render at each zoom slow. 3R covers the tallest skyline and the capital dome.
  const m = 3 * R;
  const D = globalThis.__mapDebug;
  // (the hexes drawn built up at this zoom: their lattices meet across their shared edges, cityLattice)
  const built = new Set();
  if (Rpx > CITY_GROW_RPX) {
    for (const [cell, city] of w.cityByCell) if (cityTileVisible(city, Rpx) && !cityIsDot(city, Rpx)) built.add(cell);
    for (const [cell, spill] of metroSpill(w)) if (!cityIsDot(spill, Rpx) && cityTileVisible(spill.of, Rpx) && !cityIsDot(spill.of, Rpx)) built.add(cell);
  }
  for (const [cell, city] of w.cityByCell) {
    if (D) D.layer = "step:60";
    if (!cityTileVisible(city, Rpx)) continue;
    if (vp) {
      const x = grid.cx(cell), y = grid.cy(cell);
      if (x < vp.x0 - m || x > vp.x1 + m || y < vp.y0 - m || y > vp.y1 + m) continue;
    }
    const stateColor = w.stateColor[w.raw.owner[cell]] || [200, 200, 200];
    cityLattice(ctx, city, grid.cx(cell), grid.cy(cell), R, { Rpx, s, lod, stateColor, seed: cell, selected: city === selectedCity, grid, built, cell });
    if (Rpx > CITY_GROW_RPX) yield;
  }
  // Big metros spill their mid-rise blocks into the most built-up neighbouring hexes, so a skyline reads as a
  // cluster across several hexes rather than one tower hex in a ring of suburbs.
  for (const [cell, spill] of metroSpill(w)) {
    if (D) D.layer = "step:60";
    if (cityIsDot(spill, Rpx) || !cityTileVisible(spill.of, Rpx) || cityIsDot(spill.of, Rpx)) continue;
    const x = grid.cx(cell), y = grid.cy(cell);
    if (vp && (x < vp.x0 - m || x > vp.x1 + m || y < vp.y0 - m || y > vp.y1 + m)) continue;
    const stateColor = w.stateColor[w.raw.owner[cell]] || [200, 200, 200];
    cityLattice(ctx, spill, x, y, R, { Rpx, s, lod, stateColor, seed: cell, grid, built, cell });
    if (Rpx > CITY_GROW_RPX) yield;
  }
}



/**
 * Warm the sprite caches for a render of `vp` without drawing anything that matters: paints the terrain-glyph and
 * city-tile sprites that drawStatic() would need at vp.s, so the first real render at that zoom is mostly blits.
 * `ctx` should be a small scratch canvas (the sprites are sized from ctx's transform, not its canvas, and every
 * stamp lands off-canvas). opts: {lens, selectedCity, layers, app}: registered layers with a warm(ctx, vp, w, o)
 * get it called (same o as draw(); paint your sprites, stamps may land anywhere). Used by main.js in idle time for
 * the next zoom steps.
 */
export function warmSprites(ctx, vp, w, opts = {}) {
  const { grid } = w;
  const { s, dpr } = vp;
  const Rpx = grid.R * s;
  const lod = lodFor(Rpx);
  ctx.setTransform(dpr * s, 0, 0, dpr * s, -vp.x0 * dpr * s, -vp.y0 * dpr * s);
  if (!opts.lens && Rpx > GLYPHS_MIN_RPX) {
    const { r0, r1, c0, c1 } = grid.range(vp.x0, vp.y0, vp.x1, vp.y1);
    const cells = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) cells.push(r * grid.cols + c);
    drawTerrainGlyphs(ctx, cells, w, { Rpx, s, lod });
  }
  for (const _ of cityTileSteps(ctx, w, Rpx, s, lod, opts.selectedCity || null, vp)); // (all at once here)
  const layers = (opts.layers || []).filter((l) => typeof l.warm === "function" && layerActive(l, Rpx));
  if (layers.length) {
    const { r0, r1, c0, c1 } = grid.range(vp.x0, vp.y0, vp.x1, vp.y1);
    const cells = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) cells.push(r * grid.cols + c);
    const lo = layerOpts(ctx, vp, w, opts, { cells, range: { r0, r1, c0, c1 } });
    for (const l of layers) {
      ctx.save();
      lo.world();
      try {
        l.warm(ctx, vp, w, lo);
      } catch (err) {
        layerError(l, "warm", err);
      }
      ctx.restore();
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

function drawEdgeFog(ctx, vp, W, H) {
  const band = Math.max(260, 200 / vp.s); // map units, and at least 200 css px wide (zoomed in the edge stays soft)
  const v = vp;
  if (v.x0 > band && v.y0 > band && v.x1 < W - band && v.y1 < H - band) return;
  // Beyond the map: misty deep ocean (not grey), so tall/portrait screens read as open sea.
  const fog = (a) => `rgba(24,48,74,${a})`;
  // Outside the rectangle: solid sea mist.
  ctx.fillStyle = fog(0.92);
  const big = 1e5;
  ctx.fillRect(-big, -big, 2 * big + W, big); ctx.fillRect(-big, H, 2 * big + W, big);
  ctx.fillRect(-big, 0, big, H); ctx.fillRect(W, 0, big, H);
  // Soft gradient bands along each edge.
  const edge = (x0, y0, x1, y1, rx, ry, rw, rh) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, fog(0.92)); g.addColorStop(0.3, fog(0.3)); g.addColorStop(1, fog(0));
    ctx.fillStyle = g;
    ctx.fillRect(rx, ry, rw, rh);
  };
  edge(0, 0, 0, band, 0, 0, W, band);
  edge(0, H, 0, H - band, 0, H - band, W, band);
  edge(0, 0, band, 0, 0, 0, band, H);
  edge(W, 0, W - band, 0, W - band, 0, band, H);
  // No cloud puffs: soft radial blobs read as a rendering glitch; the flat mist bands read as open sea.
}


// A province band only between provinces and along the land border: the coast has the smoothed shoreline, and a band
// along its hex edges brought back coloured hex outlines round every coastal and island hex (phase K).
const inlandBands = new WeakMap();
function inlandBand(w, segs) {
  let out = inlandBands.get(segs);
  if (out) return out;
  const keep = [];
  for (let k = 0; k < segs.length; k += 8) {
    // the point just beyond the outer edge's middle, away from the band's inner edge
    const mx = (segs[k] + segs[k + 2]) / 2, my = (segs[k + 1] + segs[k + 3]) / 2;
    const ix = (segs[k + 4] + segs[k + 6]) / 2, iy = (segs[k + 5] + segs[k + 7]) / 2;
    const j = w.grid.cellAt(mx + (mx - ix) * 2, my + (my - iy) * 2);
    if (j >= 0 && w.water[j]) continue;
    for (let q = 0; q < 8; q++) keep.push(segs[k + q]);
  }
  inlandBands.set(segs, (out = keep));
  return out;
}

// A lens whose value is constant over each province (or former province): one fill per real outline, over the lens
// field, cut to the smoothed shore. Colours: each unit's mean lens colour (w.rgb), cached per colour array.
const unitFills = new WeakMap();
function drawLensUnits(ctx, w, lens) {
  const level = lensLevel(w, lens), A = w.admin[level];
  if (!A) return;
  let c = unitFills.get(w.rgb);
  if (!c || c.level !== level) unitFills.set(w.rgb, (c = { level, cols: unitColours(w, level) }));
  ctx.save();
  clipLand(ctx, w);
  for (const [u, P] of A.unitPath) {
    const col = c.cols.get(u);
    if (!col) continue;
    ctx.fillStyle = col;
    ctx.fill(P, "evenodd");
  }
  ctx.restore();
}

// Borders on the real outlines (ext/basemap loaded admin_geo.json and the map shows the 34 or the 63): a colour band
// inside each unit along its land borders (no band on the coast), the inner borders and the national land border.
function drawAdminBorders(ctx, w, A, s, Rpx, lens, part) {
  // On land only (owner, 2026-12-01): an inner border that runs out over a bay or the sea is cut at the drawn shore.
  ctx.save();
  clipLand(ctx, w);
  const bandColor = w.bandColor || w.stateColor;
  const bandAlpha = lens ? 0.4 : 0.42 - 0.14 * smoothstep(12, 40, Rpx);
  const band = Math.max(1.4 / s, w.grid.R * 0.15) * 2; // stroked on the outline, clipped inside: half shows
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.lineWidth = band;
  if (part !== "lines") for (const [u, E] of w.showBands === false ? [] : A.bandEdge) {
    const col = bandColor[u];
    if (!col) continue;
    ctx.save();
    ctx.clip(A.unitPath.get(u), "evenodd");
    ctx.strokeStyle = css(col, bandAlpha);
    ctx.stroke(E);
    ctx.restore();
  }
  if (part === "bands") { ctx.restore(); return; }
  // (from the coast zoom, the 34's lines at 100 m / 10 m, the line the land is clipped to: ext/islands2d/border.js)
  const B = w.borderFine && A === w.admin?.["34"] && Rpx >= w.borderFine.minRpx ? w.borderFine : A;
  ctx.strokeStyle = "rgba(15,10,5,.55)";
  ctx.lineWidth = Math.max(0.8, Math.min(2, Rpx * 0.08)) / s;
  ctx.stroke(B.inner);
  ctx.strokeStyle = "rgba(255,232,160,.85)";
  ctx.lineWidth = Math.max(1.2, Math.min(3, Rpx * 0.12)) / s;
  ctx.stroke(B.nation);
  ctx.restore();
}

/** part: "bands" (the colour bands only), "lines" (the border lines only) or both (undefined). */
function drawBorders(ctx, w, s, Rpx, lens, part) {
  const level = w.admin ? adminLevel(w) : null;
  if (level && w.admin[level]) return drawAdminBorders(ctx, w, w.admin[level], s, Rpx, lens, part);
  if (part === "bands") return; // (the hex-edge fallback draws both with its lines)
  // (Before admin_geo.json is in, or a historical frame of ext/borders: the hex-edge borders.)
  // Inner colour band per state (Civ-style), then the edge lines.
  const bandColor = w.bandColor || w.stateColor; // world.js adminBorders: the 63 former provinces have their own
  const bandAlpha = lens ? 0.4 : 0.42 - 0.14 * smoothstep(12, 40, Rpx);
  for (const [st, all] of w.showBands === false ? [] : w.bands) {
    const segs = inlandBand(w, all);
    ctx.beginPath();
    for (let k = 0; k < segs.length; k += 8) {
      ctx.moveTo(segs[k], segs[k + 1]);
      ctx.lineTo(segs[k + 2], segs[k + 3]);
      ctx.lineTo(segs[k + 6], segs[k + 7]);
      ctx.lineTo(segs[k + 4], segs[k + 5]);
      ctx.closePath();
    }
    ctx.fillStyle = css(bandColor[st], bandAlpha); // phase K: softer (at 0.62 they read as coloured hex outlines)
    ctx.fill();
  }
  // The smoothed shore (render/art/water.js drawShore) draws the waterline; a stroke along the hex edges here would
  // bring the hex staircase back, so it is only drawn when hexes are too small for the shore pass's lobes.
  if (Rpx < 4) strokeSegs(ctx, w.coastLines, "rgba(240,226,180,.5)", 1.1 / s);
  strokeSegs(ctx, w.stateLines, "rgba(15,10,5,.55)", Math.max(0.8, Math.min(2, Rpx * 0.08)) / s);
  strokeSegs(ctx, w.nationLines, "rgba(255,232,160,.85)", Math.max(1.2, Math.min(3, Rpx * 0.12)) / s);
}


export function hexPath(ctx, grid, i, f = 1) {
  const x = grid.cx(i), y = grid.cy(i);
  ctx.beginPath();
  ctx.moveTo(x + grid.corners[0][0] * f, y + grid.corners[0][1] * f);
  for (let k = 1; k < 6; k++) ctx.lineTo(x + grid.corners[k][0] * f, y + grid.corners[k][1] * f);
  ctx.closePath();
}


// --- resources (screen space) --------------------------------------------------------------------------------------

export const RESOURCE_MIN_RPX = 11; // below this only each state's headline sites show (overview mode)
const RESOURCE_OVERVIEW_MIN_RPX = 2.5; // nothing at all below this
const RESOURCE_OVERVIEW_PER_STATE = 2;
// Slots inside a hex (in R units) for 1, 2 and 3 icons; city cells push them off the skyline.
const RES_SLOTS = {
  free: [[[0, 0.08]], [[-0.36, 0.12], [0.36, 0.12]], [[-0.4, 0.22], [0.4, 0.22], [0, -0.34]]],
  city: [[[0.46, 0.4]], [[0.46, 0.4], [-0.46, 0.4]], [[0.46, 0.4], [-0.46, 0.4], [0, 0.66]]],
};

/** Icon diameter (css px) for a resource at this zoom; very large sites get a boost. */
export function resourceIconSize(Rpx, norm = 0) {
  if (Rpx < RESOURCE_MIN_RPX) return 11 + 3 * smoothstep(RESOURCE_OVERVIEW_MIN_RPX, RESOURCE_MIN_RPX, Rpx) + 3 * smoothstep(0.6, 1, norm);
  const base = Math.max(16, Math.min(24, 16 + (Rpx - RESOURCE_MIN_RPX) * 0.2));
  return base + 5 * smoothstep(0.45, 1, norm);
}

// Zoomed out: each state's few headline sites, so the resource layer still says something at the national view.
// Per state: the biggest site of each type (relative to the largest site of that type nationally), then up to
// RESOURCE_OVERVIEW_PER_STATE of distinct types, with types already picked often elsewhere discounted so the
// overview isn't a wall of coal plants. Cached on the prepared resources as Map<cell, item>.
function overviewItems(w, filter = null, sig = "") {
  const res = w.resources;
  if (res.overview && res.overviewSig === sig) return res.overview;
  const owner = w.raw.owner;
  const cand = new Map(); // state -> Map<type, item>
  for (const [i, list] of res.byCell) {
    const st = owner[i];
    if (st == null || st < 0) continue;
    if (!cand.has(st)) cand.set(st, new Map());
    const m = cand.get(st);
    for (const it of list) {
      if (filter && !filter(it)) continue;
      const cur = m.get(it.type);
      if (!cur || (res.norm.get(it) ?? 0) > (res.norm.get(cur) ?? 0)) m.set(it.type, it);
    }
  }
  const used = new Map();
  const out = new Map();
  const states = [...cand.keys()].sort((a, b) => a - b);
  for (let round = 0; round < RESOURCE_OVERVIEW_PER_STATE; round++) {
    for (const st of states) {
      const m = cand.get(st);
      let best = null, bestScore = 0.02;
      for (const it of m.values()) {
        if (out.has(it.cell)) continue;
        const score = (res.norm.get(it) ?? 0) * 0.8 ** (used.get(it.type) ?? 0);
        if (score > bestScore) { best = it; bestScore = score; }
      }
      if (!best) continue;
      out.set(best.cell, best);
      m.delete(best.type);
      used.set(best.type, (used.get(best.type) ?? 0) + 1);
    }
  }
  res.overview = out;
  res.overviewSig = sig;
  return out;
}

/** A predicate for app.state.resourceFilter ({types?: Set<typeId>, minValue?: number}), or null for "all". */
export function resourcePredicate(f) {
  if (!f || (!f.types && !(f.minValue > 0))) return null;
  return (it) => (!f.types || f.types.has(it.type)) && (!(f.minValue > 0) || (Number.isFinite(it.value) && it.value >= f.minValue));
}
/** A string that changes whenever the filter's effect changes (for cache keys). */
export function resourceFilterSig(f) {
  if (!f) return "";
  return `${f.types ? [...f.types].sort().join(",") : "*"}|${f.minValue ?? ""}`;
}

function drawResources(ctx, vp, w, r0, r1, c0, c1, Rpx, filterSpec = null) {
  if (Rpx < RESOURCE_OVERVIEW_MIN_RPX) return [];
  const filter = resourcePredicate(filterSpec);
  const overview = Rpx < RESOURCE_MIN_RPX ? overviewItems(w, filter, resourceFilterSig(filterSpec)) : null;
  const { grid } = w;
  const R = grid.R;
  const { typeById, byCell, norm } = w.resources;
  const perCell = overview ? 1 : Rpx < 26 ? 1 : Rpx < 42 ? 2 : 3;
  const badges = !overview && Rpx >= 24;
  const toS = (x, y) => [(x - vp.x0) * vp.s, (y - vp.y0) * vp.s];

  // Visible cells, best first (the first item of each list is that cell's best), so the most important
  // sites win the screen-space declutter below.
  const cells = [];
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const i = r * grid.cols + c;
      if (overview) {
        const it = overview.get(i);
        if (it) cells.push([i, [it]]);
        continue;
      }
      let list = byCell.get(i);
      if (list && filter) list = list.filter(filter);
      if (list && list.length) cells.push([i, list]);
    }
  }
  const prio = overview ? (it) => -(norm?.get(it) ?? 0) : (it) => typeById.get(it.type).cat * 2 - (norm?.get(it) ?? 0);
  cells.sort((a, b) => prio(a[1][0]) - prio(b[1][0]));

  const placed = []; // [x, y, r]
  // Zoomed out, icons keep clear of each other (fewer, more important ones); zoomed in they may touch.
  const gap = overview ? 1.6 ** 2 : (1.3 - 0.45 * smoothstep(13, 30, Rpx)) ** 2;
  const free = (x, y, r) => placed.every(([px, py, pr]) => (px - x) ** 2 + (py - y) ** 2 > (pr + r) ** 2 * gap);
  const draws = [], extras = [];
  for (const [i, list] of cells) {
    const n = Math.min(perCell, list.length);
    const slots = overview ? [[0, 0]] : RES_SLOTS[w.cityByCell.has(i) ? "city" : "free"][n - 1];
    let shown = 0, last = null;
    for (let k = 0; k < n; k++) {
      const it = list[k];
      const size = resourceIconSize(Rpx, norm?.get(it) ?? 0);
      const [sx, sy] = toS(grid.cx(i) + slots[k][0] * R, grid.cy(i) + slots[k][1] * R);
      if (!free(sx, sy, size / 2)) continue;
      placed.push([sx, sy, size / 2]);
      draws.push({ it, sx, sy, size, dim: w.dim && w.dim[i] });
      shown++;
      last = [sx, sy, size];
    }
    if (badges && last && list.length > shown) extras.push([last, list.length - shown]);
  }

  // Draw lowest priority first so the important ones sit on top where they touch.
  for (let k = draws.length - 1; k >= 0; k--) {
    const { it, sx, sy, size, dim } = draws[k];
    const t = typeById.get(it.type);
    if (dim) ctx.globalAlpha = 0.45;
    // medallions carry their own soft cast shadow; the value-pip ring shows the site's size within its type
    const id = t.icon || `r-${t.id}`;
    const pips = Math.max(1, Math.round((norm?.get(it) ?? 0) * 5));
    if (!hasIcon(id) || !drawIcon(ctx, id, sx, sy, size, { bg: t.color || "#24384f", pips })) {
      ctx.beginPath();
      ctx.arc(sx, sy, size / 2, 0, Math.PI * 2);
      ctx.fillStyle = css(t.rgb);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#c9a45c";
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  ctx.font = "700 9px Be Vietnam Pro, -apple-system, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const [[sx, sy, size], n] of extras) {
    const text = `+${n}`;
    const bw = Math.max(14, ctx.measureText(text).width + 7), bh = 12;
    const bx = sx + size * 0.32, by = sy - size * 0.5 - 1;
    pill(ctx, bx, by, bw, bh);
    ctx.fillStyle = "rgba(18,14,8,.92)";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#c9a45c";
    ctx.stroke();
    ctx.fillStyle = "#f6e7bf";
    ctx.fillText(text, bx + bw / 2, by + bh / 2 + 0.5);
  }
  // Where each icon landed, in km (so hit tests and highlight rings survive pans of the cached layer).
  return draws.map((d) => ({ item: d.it, x: vp.x0 + d.sx / vp.s, y: vp.y0 + d.sy / vp.s, r: d.size / 2 }));
}

function pill(ctx, x, y, w, h) {
  const r = h / 2;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x + r, y + h);
  ctx.arc(x + r, y + r, r, Math.PI / 2, (3 * Math.PI) / 2);
  ctx.closePath();
}

// --- lens band edge ------------------------------------------------------------------------------------------------

// The legend band's edge: a soft curve round the dimmed land (phase K: no hex edges). The loops are those of
// everything that is not dimmed land (water and foreign land included), so the coast gets no line; the part along
// the grid's frame is clipped off. Cached per dim array (one per band drag).
const bandEdges = new WeakMap();
function drawBandEdge(ctx, w, s) {
  const { grid, dim } = w, owner = w.raw.owner;
  let P = bandEdges.get(dim);
  if (!P) {
    P = new Path2D();
    for (const L of regionLoops(grid, (i) => (owner[i] >= 0 && dim[i] ? null : 1)).get(1) || []) {
      P.moveTo(L.x[0], L.y[0]);
      for (let q = 1; q < L.x.length; q++) P.lineTo(L.x[q], L.y[q]);
      P.closePath();
    }
    bandEdges.set(dim, P);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(grid.W, grid.H, w.raw.width - 2 * grid.W, w.raw.height - 2 * grid.H);
  ctx.clip();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = "rgba(10,8,4,.55)";
  ctx.lineWidth = 3 / s;
  ctx.stroke(P);
  ctx.strokeStyle = "rgba(255,236,170,.85)";
  ctx.lineWidth = 1.3 / s;
  ctx.stroke(P);
  ctx.restore();
}

// --- state names (screen space) ------------------------------------------------------------------------------------

export function stateLabelAlpha(lbl, Rpx, s) {
  const px = lbl.size * s;
  return smoothstep(8, 13, px) * (1 - smoothstep(13, 22, Rpx));
}

// Cells per state (for sizing postal-code labels of small states). Cached on w.
function stateCells(w) {
  if (!w._stateCells) {
    const n = new Int32Array(w.raw.states.length);
    for (const o of w.raw.owner) if (o >= 0) n[o]++;
    w._stateCells = n;
  }
  return w._stateCells;
}

function drawStateLabels(ctx, vp, w, Rpx) {
  const { s } = vp;
  const spaced = "letterSpacing" in ctx;
  const cells = stateCells(w);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  // Biggest labels first; a label that would collide with one already placed is dropped.
  const order = [...w.stateLabels].sort((a, b) => b.size - a.size);
  const placed = [];
  for (const lbl of order) {
    let a = stateLabelAlpha(lbl, Rpx, s);
    if (a < 0.02) continue;
    let px = Math.min(lbl.size * s, 110);
    const abbr = lbl.text.length <= 3;
    if (abbr) {
      // Small states (DE, RI, CT, NJ, MD, DC...): a modest postal code that must fit the state on screen.
      const extent = Math.sqrt(cells[lbl.state] || 1) * Rpx * 1.6;
      px = Math.min(px, 15, extent * 0.42);
      if (px < 9) continue;
      a = Math.min(a, smoothstep(9, 11, px));
    }
    const sx = (lbl.x - vp.x0) * s, sy = (lbl.y - vp.y0) * s;
    if (sx < -600 || sy < -200 || sx > vp.cssW + 600 || sy > vp.cssH + 200) continue;
    // Axis-aligned box of the rotated text (approximate width from the em estimate).
    const tw = px * (lbl.text.length * 0.78 + LABEL_SPACING * (lbl.text.length - 1)), th = px * 0.8;
    const c = Math.abs(Math.cos(lbl.angle)), sn = Math.abs(Math.sin(lbl.angle));
    const bw = (tw * c + th * sn) / 2, bh = (tw * sn + th * c) / 2;
    const box = [sx - bw, sy - bh, sx + bw, sy + bh];
    if (placed.some((p) => box[0] < p[2] && p[0] < box[2] && box[1] < p[3] && p[1] < box[3])) continue;
    placed.push(box);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(lbl.angle);
    ctx.font = `${abbr ? "bold " : ""}${px.toFixed(1)}px ${LABEL_FONT}`;
    ctx.lineWidth = Math.max(abbr ? 2.5 : 1.5, px * 0.07);
    ctx.strokeStyle = `rgba(25,18,10,${(abbr ? 0.6 : 0.45) * a})`;
    ctx.fillStyle = `rgba(255,246,222,${(abbr ? 0.8 : 0.72) * a})`;
    const gap = px * (abbr ? 0.12 : LABEL_SPACING);
    if (spaced) {
      ctx.letterSpacing = `${gap.toFixed(1)}px`;
      // letterSpacing also adds space after the last glyph; shift by half of it to stay centred.
      ctx.strokeText(lbl.text, gap / 2, 0);
      ctx.fillText(lbl.text, gap / 2, 0);
      ctx.letterSpacing = "0px";
    } else {
      const widths = [...lbl.text].map((ch) => ctx.measureText(ch).width);
      let x = -(widths.reduce((p, q) => p + q, 0) + gap * (widths.length - 1)) / 2;
      ctx.textAlign = "left";
      [...lbl.text].forEach((ch, k) => {
        ctx.strokeText(ch, x, 0);
        ctx.fillText(ch, x, 0);
        x += widths[k] + gap;
      });
      ctx.textAlign = "center";
    }
    ctx.restore();
  }
}

// --- per-frame overlay ------------------------------------------------------------------------------------------

const reducedMotion = sysReduced; // the Effects switch (the system setting is its default)

// When a state is selected a bright glint sweeps once around its border (a conic gradient turning about the
// province's middle), then the border rests on its still frame, so an idle map draws nothing. main.js passes
// now = 0 (the still frame) when app.motion is off.
const SELECT_ANIM_MS = 1100;
const easeInOut = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
let selAnim = { key: null, t0: 0 };

/** True while the overlay animates (the selected state's border); main's draw loop keeps requesting frames. */
export function isAnimating(state) {
  if (state?.selectedState == null || reducedMotion.matches) return false;
  // A selection the overlay has not drawn yet starts its animation on the next frame.
  return selAnim.key !== state.selectedState || performance.now() - selAnim.t0 < SELECT_ANIM_MS;
}

// Selected state (dim the rest, one glowing outline with light flowing along it, a one-off sweep) and the selected city's ring.
// ctx is in world transform. `now` (ms) drives the animation; it defaults to performance.now().
export function drawOverlay(ctx, cam, w, state, now = performance.now()) {
  const { grid } = w;
  const s = cam.scale;
  const si = state.selectedState != null ? stateIndex(w, state.selectedState) : -1;
  // now === 0 (share images) draws the still frame and leaves the live animation's clock alone.
  if (now && selAnim.key !== state.selectedState) selAnim = { key: state.selectedState, t0: now };
  const t = now && !reducedMotion.matches && si >= 0 ? Math.min(SELECT_ANIM_MS, Math.max(0, now - selAnim.t0)) : -1;
  if (si >= 0) drawSelectedState(ctx, cam, w, si, t, now && !reducedMotion.matches ? now : -1);
  if (state.selectedCity && state.selectedCity.cell != null) {
    const i = state.selectedCity.cell;
    ctx.beginPath(); // a ring, not the hex (phase K: no hex look)
    ctx.arc(grid.cx(i), grid.cy(i), grid.R * 0.92, 0, Math.PI * 2);
    ctx.lineJoin = "round";
    ctx.strokeStyle = `rgba(255,214,110,.5)`;
    ctx.lineWidth = Math.max(5 / s, grid.R * 0.16);
    ctx.stroke();
    ctx.strokeStyle = "#ffe9a8";
    ctx.lineWidth = Math.max(2 / s, grid.R * 0.05);
    ctx.stroke();
  }
  // No hover highlight (owner 2D-1: a glow under the pointer read as a hex cell lighting up): the tooltip answers.
}

// The bounding box of a state's longest outline loop (its mainland, not far islands): the sweep turns about it.
function mainLoopBox(loops) {
  const pts = loops.reduce((m, l) => (l.length > m.length ? l : m), []);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < pts.length; k += 2) {
    x0 = Math.min(x0, pts[k]); y0 = Math.min(y0, pts[k + 1]); x1 = Math.max(x1, pts[k]); y1 = Math.max(y1, pts[k + 1]);
  }
  return { x0, y0, x1, y1 };
}

let dimPath = null, dimFor = -1, dimWorld = null;
// t: ms into the selection animation (it rests at SELECT_ANIM_MS), or -1 for the still frame; flow: the clock (ms) of
// the light flowing along the outline, or -1 (Effects off, reduced motion, a share image: the still outline).
function drawSelectedState(ctx, cam, w, si, t, flow = -1) {
  const s = cam.scale;
  const o = stateOutline(w, si);
  // Everything outside the state, as one even-odd path: a big rectangle with the state's loops cut out.
  // Keyed on the outline itself: a province selected before admin_geo.json arrived had the hex-edge outline, and a
  // cache keyed on the index kept dimming around those hexes after the real outline came in (hex-shaped light
  // patches over the sea along the coast).
  if (dimFor !== o.path || dimWorld !== w) {
    dimPath = new Path2D();
    dimPath.rect(-1e5, -1e5, 2e5 + w.raw.width, 2e5 + w.raw.height);
    dimPath.addPath(o.path);
    dimFor = o.path;
    dimWorld = w;
  }
  ctx.save();
  ctx.fillStyle = "rgba(6,10,18,.4)";
  ctx.fill(dimPath, "evenodd");
  // The unit's waters (bays, sea inside its official outline) step back with the rest: only its land is in focus.
  ctx.save();
  ctx.clip(o.path, "evenodd");
  fillWater(ctx, w);
  ctx.restore();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  // One clear, still outline (owner 2D-2: no dark under-line, no dashes): a soft glow under one crisp line, on the
  // border of the unit's land (owner, 2026-12-01: never over the sea; render/art/water.js strokeOnLand).
  const b = t >= 0 && t < SELECT_ANIM_MS && typeof ctx.createConicGradient === "function" ? (o.mainBox ??= mainLoopBox(o.loops)) : null;
  strokeOnLand(ctx, w, o.path, (P, k) => {
    ctx.strokeStyle = "rgba(255,200,90,.18)";
    ctx.lineWidth = (k * 11) / s;
    ctx.stroke(P);
    ctx.strokeStyle = "rgba(255,214,120,.36)";
    ctx.lineWidth = (k * 5.5) / s;
    ctx.stroke(P);
    ctx.strokeStyle = "#ffe7a3";
    ctx.lineWidth = (k * 2) / s;
    ctx.stroke(P);
    if (flow >= 0) { // the focus is alive: bright dashes flow along the outline, clockwise, ~24 css px a second (main.js caps the frames)
      ctx.setLineDash([10 / s, 14 / s]);
      ctx.lineDashOffset = -((flow / 1000) * 24) / s;
      ctx.strokeStyle = "rgba(255,252,236,.9)";
      ctx.lineWidth = (k * 2) / s;
      ctx.stroke(P);
      ctx.setLineDash([]);
    }
    if (b) {
      // The sweep: a 60° glint whose head turns once clockwise around the box centre, fading in and out at the ends.
      const p = t / SELECT_ANIM_MS;
      const env = Math.min(1, p / 0.12, (1 - p) / 0.2);
      const WEDGE = 60 / 360;
      const g = ctx.createConicGradient(-Math.PI / 2 + easeInOut(p) * Math.PI * 2 - WEDGE * Math.PI * 2, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);
      g.addColorStop(0, "rgba(255,244,200,0)");
      g.addColorStop(WEDGE, `rgba(255,244,200,${0.95 * env})`);
      g.addColorStop(WEDGE + 0.004, "rgba(255,244,200,0)");
      g.addColorStop(1, "rgba(255,244,200,0)");
      ctx.strokeStyle = g;
      ctx.lineWidth = (k * 6) / s;
      ctx.stroke(P);
      ctx.lineWidth = (k * 2.5) / s;
      ctx.stroke(P);
    }
  });
  ctx.restore();
}
