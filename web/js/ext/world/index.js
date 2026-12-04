// The world core in the 2D atlas (web/js/core/): app.places (the place registry both views resolve ids with) and the
// streets with their shared traffic.
// Streets at the closest zooms: the world core's OpenStreetMap road graph (web/data/core/roads/<scene>.json, the same
// graph the role-play drives on) inside the 65 role-play scene squares, drawn into the cached map from hex radius
// MIN_RPX: every street, alley and footway at its class width, one-way streets with a centre arrow, mapped traffic
// lights. Outside the squares the national hex roads (layers/) stay the map's roads. Files load when a square first
// comes into view at that zoom (index.json first, ~5 kB).
// Inside the squares the real buildings come in with the veil (owner 2026-12-04): every footprint of the role-play's
// street tiles (game/detail/archive.js: OSM outlines, then the Microsoft and Google footprints where OSM has none: the
// rows the role-play and the 2.5D atlas build their buildings from, one source), filled flat in the city art's roof
// colours, so the real centre no longer reads as bare streets inside a ring of illustrative blocks.
import { t } from "../../i18n.js";
import { decodeRoads } from "../../core/roads.js";
import { hash01 } from "../../core/util.js";
import { createPlaces } from "../../core/places.js";
import { lonLatToMap, EARTH_KM } from "../../core/util.js";
import { baseField, blitField, drawGrain } from "../../render/art/base.js";
import { clipLand, drawRivers, waterDrawnAt } from "../../render/art/water.js";
import { symbolPxPerM, carrierFit, trueScale } from "../../core/scale.js";

const MIN_RPX = 110; // hex radius css px (≈ 45 m per css px)
const M_PER_UNIT = 200; // world.json: 1 map unit = 0.2 km
// by class 0 motorway/trunk … 4 residential, 5 pedestrian, 6 service/alley, 7 footway/path/steps: width (m), colours
const STYLE = [
  { w: 16, fill: "#f2c66d", edge: "#a77b2c" }, { w: 13, fill: "#f6dc94", edge: "#a98a4a" },
  { w: 11, fill: "#fbf0c8", edge: "#a99a74" }, { w: 9, fill: "#ffffff", edge: "#9d9486" },
  { w: 6.5, fill: "#ffffff", edge: "#a7a092" }, { w: 5, fill: "#ece6f2", edge: "#a99fb4" },
  { w: 3.5, fill: "#f7f5f0", edge: "#b3ac9f" }, { w: 1.4, fill: "#c46a5a", edge: null },
];
const ORDER = [7, 6, 5, 4, 3, 2, 1, 0];
const SIM_RPX = 160, FULL_RPX = 400;
// Inside the scene squares the illustrative city tile art (render/art, z 60) fades under a veil from VEIL_RPX0 to
// VEIL_RPX1 (owner decision 2026-11-30), so the real streets and the shared traffic read cleanly (no pop: its alpha
// follows the settled zoom in 0.05 steps). The veil is the map's own land surface (render/art/base.js drawBaseField),
// not a paper colour, and veil and streets fade out together in a soft round patch: fully on within CORE of the
// extract's half-size, gone at its edge (the OpenStreetMap extract's inscribed circle), so the square never shows as
// a box of another map (owner 2D-5) and no street ends on a hard line.
const VEIL_RPX0 = 110, VEIL_RPX1 = 170, VEIL_MAX = 0.94, INSET = 150, CORE = 0.55; // m, share of the half-size
export const veilAlpha = (Rpx) => { const u = Math.max(0, Math.min(1, (Rpx - VEIL_RPX0) / (VEIL_RPX1 - VEIL_RPX0))); return Math.round(u * u * (3 - 2 * u) * 20) / 20; }; // the shared traffic shows from here, every vehicle from FULL_RPX (a sample before)
const SIZE = { bike: [1.9, 0.8], car: [4.5, 1.8], big: [11, 2.5] }; // m
const PAINT = { bike: ["#2f3a4f", "#7d3c98", "#c0392b", "#3b4f74"], car: ["#f4f1e8", "#c0392b", "#2e86c1", "#6b6357", "#e6b422"], big: ["#2f7f8f", "#f4f1e8"] };

/** Local metres (x east, y north of lon0/lat0) → map units, through lon/lat and the map's projection. */
export function toMap(lon0, lat0) {
  const ky = (EARTH_KM * 1000 * Math.PI) / 180, kx = ky * Math.cos((lat0 * Math.PI) / 180);
  return (x, y) => lonLatToMap(lon0 + x / kx, lat0 + y / ky);
}

const SERVICE_RPX = 220, FOOT_RPX = 450; // hex radius css px
const TILE = 2.5; // map units (500 m): the streets are stroked per tile, so a close view strokes only what it shows
/** A decoded scene → {tiles [{x, y, paths [Path2D per class]}], arrows [[x, y, angle]], lights [[x, y]]} in map units
 *  (an edge goes to the tile of its first point; a view takes the tiles around it with a one-tile margin). */
// A traffic light as the map draws it: a dark disc with a red dot, d device px across (cached by size).
const lightSprites = new Map();
function lightSprite(d) {
  d = Math.max(2, Math.min(64, d));
  let c = lightSprites.get(d);
  if (!c) {
    c = document.createElement("canvas"); c.width = c.height = d;
    const x = c.getContext("2d");
    x.fillStyle = "#2a2a2a"; x.beginPath(); x.arc(d / 2, d / 2, d / 2, 0, 7); x.fill();
    x.fillStyle = "#e3483c"; x.beginPath(); x.arc(d / 2, d / 2, (d / 2) * (0.5 / 0.9), 0, 7); x.fill();
    lightSprites.set(d, c);
  }
  return c;
}
// The drawn lines are simplified to SIMPLIFY_M (Douglas–Peucker; at the closest zoom 1 m ≈ 0.2 css px, so 2.5 m stays
// under a pixel): fewer segments to rasterise, the same picture. (The data and the drive graph keep their 1 m.)
const SIMPLIFY_M = 2.5;
function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [i, j] = st.pop(), [ax, ay] = pts[i], [bx, by] = pts[j], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
    let m = -1, dm = eps;
    for (let k = i + 1; k < j; k++) { const d = L ? Math.abs(dx * (ay - pts[k][1]) - dy * (ax - pts[k][0])) / L : Math.hypot(pts[k][0] - ax, pts[k][1] - ay); if (d > dm) { dm = d; m = k; } }
    if (m > 0) { keep[m] = 1; st.push([i, m], [m, j]); }
  }
  return pts.filter((_, k) => keep[k]);
}
function prepare(sc, g) {
  const P = toMap(sc.lon, sc.lat), groups = new Map(), arrows = [], lights = [];
  for (const e of g.edges) {
    const q = e.pts, a = P(q[0], q[1]), tx = Math.floor(a[0] / TILE), ty = Math.floor(a[1] / TILE), key = (tx * 100000 + ty) * 8 + e.cls;
    (groups.get(key) || groups.set(key, { tx, ty, cls: e.cls, edges: [] }).get(key)).edges.push(e);
    if (e.oneway && e.len > 40 && e.cls <= 6) {
      const m = Math.floor(q.length / 4) * 2, u = P(q[m - 2] ?? q[0], q[m - 1] ?? q[1]), v = P(q[m], q[m + 1]);
      const ang = Math.atan2(v[1] - u[1], v[0] - u[0]) + (e.oneway < 0 ? Math.PI : 0);
      arrows.push([(u[0] + v[0]) / 2, (u[1] + v[1]) / 2, ang]);
    }
  }
  // per tile and class, edges that meet end to end are chained into one sub-path: far fewer line caps to rasterise
  // (the round caps were most of the cost at the closest zoom), the same picture
  const tiles = new Map();
  for (const gr of groups.values()) {
    const tk = gr.tx * 100000 + gr.ty;
    let tl = tiles.get(tk);
    if (!tl) tiles.set(tk, (tl = { x: gr.tx * TILE, y: gr.ty * TILE, paths: STYLE.map(() => new Path2D()) }));
    const at = new Map(), used = new Set();
    for (const e of gr.edges) for (const n of [e.a, e.b]) (at.get(n) || at.set(n, []).get(n)).push(e);
    const next = (n) => at.get(n)?.find((x) => !used.has(x));
    const ptsOf = (e, fwd) => { const out = []; for (let i = 0; i < e.pts.length; i += 2) out.push([e.pts[i], e.pts[i + 1]]); return fwd ? out : out.reverse(); };
    for (const e0 of gr.edges) {
      if (used.has(e0)) continue;
      used.add(e0);
      let line = ptsOf(e0, true);
      for (let end = e0.b, e; (e = next(end));) { used.add(e); const fwd = e.a === end; line = line.concat(ptsOf(e, fwd).slice(1)); end = fwd ? e.b : e.a; }
      for (let end = e0.a, e; (e = next(end));) { used.add(e); const fwd = e.b === end; line = ptsOf(e, fwd).slice(0, -1).concat(line); end = fwd ? e.a : e.b; }
      line = simplify(line, SIMPLIFY_M);
      const p = tl.paths[gr.cls], a = P(...line[0]);
      p.moveTo(a[0], a[1]);
      for (let i = 1; i < line.length; i++) { const b = P(...line[i]); p.lineTo(b[0], b[1]); }
    }
  }
  for (const n of g.nodes) if (n.ctrl === "traffic_signals") lights.push(P(n.x, n.y));
  // an affine fit of toMap over the square (map = A·[x, y] + b; < 1 cm off within 3 km): for the moving vehicles
  const o = P(0, 0), ex = P(1000, 0), ny = P(0, 1000);
  const aff = [(ex[0] - o[0]) / 1000, (ny[0] - o[0]) / 1000, (ex[1] - o[1]) / 1000, (ny[1] - o[1]) / 1000, o[0], o[1]];
  return { tiles: [...tiles.values()], arrows, lights, aff };
}

const smoothstep = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
/** 1 well inside a scene square's round patch, 0 at the extract's edge (x, y in map units). */
export function edgeFade(sc, x, y) {
  const [cx, cy, r0, r1] = sc.disc;
  return smoothstep((r1 - Math.hypot(x - cx, y - cy)) / (r1 - r0));
}
// A square's veil: the map's land surface over its box (base.js field, cut to the smoothed shore), painted once per
// colour set into a small canvas (VEIL_PX across: ~5–10 m a pixel) and stretched; clipping the country's shore path
// on every static render cost ~6 ms a square.
const VEIL_PX = 512;
function veilOf(sc, w, cols) {
  if (sc.veil && sc.veilFor === cols) return sc.veil;
  const F = baseField(w, cols);
  if (!F) return null;
  const b = sc.box, k = VEIL_PX / Math.max(b[2] - b[0], b[3] - b[1]);
  const c = sc.veil ?? document.createElement("canvas");
  c.width = Math.ceil((b[2] - b[0]) * k); c.height = Math.ceil((b[3] - b[1]) * k);
  const g = c.getContext("2d");
  g.setTransform(k, 0, 0, k, -b[0] * k, -b[1] * k);
  clipLand(g, w);
  blitField(g, F, { x0: b[0], y0: b[1], x1: b[2], y1: b[3] });
  // the rivers show through: the veil is land only, so one river keeps one colour and one edge across the square's
  // boundary (loop 2D: the Hậu at Cần Thơ read as two rivers, the map's ribbon outside, its veiled half inside; ribbons as
  // drawn where the veil is whole, VEIL_RPX1)
  g.globalCompositeOperation = "destination-out";
  const sv = VEIL_RPX1 / w.grid.R;
  drawRivers(g, w, { s: sv, Rpx: VEIL_RPX1 });
  sc.veil = c; sc.veilFor = cols;
  return c;
}
// one scratch canvas for a square's veil and streets (allocated at street zoom only, grown as needed)
let scratchCv = null;
function scratch(w, h) {
  if (!scratchCv) { scratchCv = document.createElement("canvas"); scratchCv.dataset.composite = "1"; } // (web/dev/sweep.js: not a sprite)
  if (scratchCv.width < w || scratchCv.height < h) { scratchCv.width = Math.max(scratchCv.width, w); scratchCv.height = Math.max(scratchCv.height, h); }
  const g = scratchCv.getContext("2d");
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = "source-over";
  g.clearRect(0, 0, w, h);
  return g;
}
/** Keep what g drew at full alpha within r0 of (cx, cy) (device px), fading to 0 at r1. */
// (the mask is the union of a centre disc and LOBES soft lobes round it, each a fixed draw of the square: one round fade
// read as a circle of street-level detail inside the coarser city carpet, loop 2D; the lobes stay within r1)
const LOBES = 7;
let maskCv = null;
function fadeDisc(g, cx, cy, r0, r1, x0, y0, cw, ch, seed = 1) {
  maskCv ||= document.createElement("canvas");
  if (maskCv.width < cw || maskCv.height < ch) { maskCv.width = Math.max(maskCv.width, cw); maskCv.height = Math.max(maskCv.height, ch); }
  const m = maskCv.getContext("2d");
  m.setTransform(1, 0, 0, 1, 0, 0); m.globalCompositeOperation = "source-over"; m.clearRect(0, 0, maskCv.width, maskCv.height);
  m.setTransform(1, 0, 0, 1, -x0, -y0); // (the mask in g's own frame: (x0, y0) at its corner)
  const lobe = (x, y, a, b) => { const gr = m.createRadialGradient(x, y, a, x, y, b); for (let i = 0; i <= 6; i++) gr.addColorStop(i / 6, `rgba(0,0,0,${smoothstep(1 - i / 6).toFixed(3)})`); m.fillStyle = gr; m.fillRect(x0, y0, cw, ch); };
  const rr = (k) => { const v = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
  const rc = r0 + (r1 - r0) * 0.55;
  lobe(cx, cy, r0 * 0.8, rc);
  for (let k = 0; k < LOBES; k++) {
    const a = ((k + rr(k) * 0.6) / LOBES) * 2 * Math.PI, d = (r1 - r0) * (0.15 + 0.3 * rr(k + 9)) + r0 * 0.55, rl = Math.min(r1 - d, r0 * (0.55 + 0.35 * rr(k + 21)));
    if (rl > 0) lobe(cx + Math.cos(a) * d, cy + Math.sin(a) * d, rl * 0.35, rl);
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = "destination-in";
  g.drawImage(maskCv, 0, 0, cw, ch, x0, y0, cw, ch);
  g.globalCompositeOperation = "source-over";
}


// --- the squares' building footprints (the street tiles' own rows; tile frame: metres from the tile's centre, y north)
const ROOFS = ["#b05036", "#9e4630", "#bc6840", "#4e7092", "#5c8064", "#a03e34"]; // (render/art/city.js P.roofs)
const SHADOW = "rgba(70,52,40,0.55)", LENS_ROOF = "#8c8478";
let TA = null; // game/detail/archive.js once a square's footprints are first wanted (lazy, small: no planner)
const bldTiles = new Map(); // "x/y" → {box, paths: [Path2D per roof colour], n} | null while loading; LRU, BLD_KEEP
const BLD_KEEP = 160; // (derived paths only, ~ a few kB each; the tile JSON itself is the reader's LRU, not held here)
/** A street tile's own footprints (not its neighbours' context rows) → {box, paths, n} in map units, each ring
 *  simplified at SIMPLIFY_M (the streets' rule) and filled in one of ROOFS by a stable hash of its first vertex; one whose
 *  vertex mean the map draws as water (dry(x, y) false: boats an ML model read as roofs, on the Hậu) is left out. */
export function footprints(T, tx, ty, U = 4, dry = () => true) {
  const cx = T?.map?.x ?? (tx + 0.5) * U, cy = T?.map?.y ?? (ty + 0.5) * U, paths = ROOFS.map(() => new Path2D()), c = [];
  const own = (rows, n) => (rows || []).slice(0, n ?? rows?.length ?? 0);
  let n = 0;
  for (const r of [...own(T?.buildings, T?.ctx?.[0]), ...own(T?.buildings_ms, T?.ctx?.[1])]) {
    const pts = [];
    for (let k = 2; k + 1 < r.length; k += 2) pts.push([r[k], r[k + 1]]);
    if (pts.length < 3) continue;
    const q = simplify([...pts, pts[0]], SIMPLIFY_M).slice(0, -1);
    if (q.length < 3) continue;
    let mx = 0, my = 0;
    for (const [x, y] of q) { mx += x; my += y; }
    mx = cx + mx / q.length / M_PER_UNIT; my = cy - my / q.length / M_PER_UNIT;
    if (!dry(mx, my)) continue;
    const P = paths[(Math.abs(Math.imul(r[2] | 0, 73856093) ^ Math.imul(r[3] | 0, 19349663)) >>> 0) % ROOFS.length];
    P.moveTo(cx + q[0][0] / M_PER_UNIT, cy - q[0][1] / M_PER_UNIT);
    for (let i = 1; i < q.length; i++) P.lineTo(cx + q[i][0] / M_PER_UNIT, cy - q[i][1] / M_PER_UNIT);
    P.closePath();
    c.push(mx, my);
    n++;
  }
  return { box: [cx - U / 2 - 0.25, cy - U / 2 - 0.25, cx + U / 2 + 0.25, cy + U / 2 + 0.25], paths, n, c: Float32Array.from(c) }; // (c: each footprint's vertex mean, for web/dev/squares2d.js)
}

export async function install(app) {
  // one registry of places for both views (ids as the role-play's passport and journal store them)
  app.places = createPlaces((file) => (/^[a-z0-9_-]+$/.test(file) ? app.loadData(file) : fetch(new URL(`data/${file}.json`, document.baseURI)).then((r) => (r.ok ? r.json() : null))));
  let on = true, index = null, ver = 0, bldOn = true;
  const base = new URL("data/core/roads/", document.baseURI);
  const scenes = new Map(); // id → {id, lon, lat, box, state: 0 idle | 1 loading | 2 ready | 3 missing, art}
  const ready = fetch(new URL("index.json", base)).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((d) => {
    index = d;
    for (const [id, s] of Object.entries(d?.scenes || {})) {
      const P = toMap(s.lon, s.lat), h = s.half_m + INSET, a = P(-h, h), b = P(h, -h);
      const box = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
      const u = (box[2] - box[0]) / (2 * h), c = P(0, 0); // map units per metre
      scenes.set(id, { id, lon: s.lon, lat: s.lat, box, disc: [c[0], c[1], CORE * s.half_m * u, s.half_m * u], state: 0, art: null });
    }
    app.requestDraw?.();
  });
  // covered by the role-play or A1 (app.motion releasable): the squares' road docs, their drawing and their shared sims
  // go; back, the ones that were in are fetched again (the browser's cache) before the map draws
  let had = null;
  app.motion?.releasable?.({
    id: "streets",
    release(who) { // (A1's own square stays: its view reads it)
      had = [];
      for (const sc of scenes.values()) if (sc.state === 2 && !(who === "twofive-street" && app.twofive?.owns?.(sc))) { had.push(sc); sc.sim?.close?.(); sc.sim = null; sc.doc = null; sc.art = null; sc.state = 0; }
      const freed = had.length > 0 || bldTiles.size > 0;
      bldTiles.clear();
      if (freed) ver++;
      return freed;
    },
    restore() { const h = had || []; had = null; return Promise.all(h.map((sc) => (sc.state === 0 ? load(sc) : null))); },
  });
  function load(sc) {
    if (had) return null; // (covered: nothing loads)
    sc.state = 1;
    return fetch(new URL(`${encodeURIComponent(sc.id)}.json`, base)).then((r) => (r.ok ? r.json() : null)).then((doc) => {
      if (had) { sc.state = 0; return; } // (covered meanwhile)
      if (!doc) { sc.state = 3; return; }
      sc.art = prepare(sc, decodeRoads(doc));
      sc.doc = doc;
      sc.state = 2; ver++;
      app.requestDraw?.();
    }).catch(() => { sc.state = 0; }); // offline: ask again next time it is in view
  }

  // the square's footprints: the street tiles over its box, each derived once (bldTiles) and redrawn from the cache
  function bldOf(sc) {
    if (had) return [];
    if (!TA) { TA = import("../game/detail/archive.js").then((m) => { TA = m; app.requestDraw?.(); }).catch(() => { TA = null; }); return []; }
    if (TA instanceof Promise) return [];
    const b = sc.box, U = TA.TILE_UNITS, out = [];
    for (let x = Math.floor(b[0] / U); x <= Math.floor(b[2] / U); x++) for (let y = Math.floor(b[1] / U); y <= Math.floor(b[3] / U); y++) {
      const k = `${x}/${y}`;
      if (bldTiles.has(k)) { const e = bldTiles.get(k); bldTiles.delete(k); bldTiles.set(k, e); if (e) out.push(e); continue; } // (most recent last)
      bldTiles.set(k, null);
      while (bldTiles.size > BLD_KEEP) bldTiles.delete(bldTiles.keys().next().value);
      TA.getTile(x, y).then((T) => { if (bldTiles.has(k) && !had) { bldTiles.set(k, footprints(T, x, y, U, (px, py) => !waterDrawnAt(app.w, px, py, 40))); ver++; app.requestDraw?.(); } },
        () => bldTiles.delete(k)); // (offline: asked again next time)
    }
    return out;
  }
  // how much of the 2.5D atlas's world stands over the map at zoom s (models mode, past the old closest zoom): the flat
  // footprints step aside for its buildings by that much (never both)
  const worldAlpha = (s) => (app.atlas25d?.world ? app.atlas25d.alphaOf?.(s) ?? 0 : 0);

  app.registerStaticLayer({
    id: "streets", z: 61, minRpx: MIN_RPX, // (above the city tiles, z 60: the veil covers them inside the squares)
    visible: () => on && !!index,
    sig: () => `${ver}|${app.atlas25d?.world ? 1 : 0}`, // (the cache re-renders whenever the zoom settles: the veil follows o.Rpx there)
    draw(ctx, vp, w, o) {
      const s = vp.s, k = s / M_PER_UNIT; // css px per metre
      const va = veilAlpha(o.Rpx) * VEIL_MAX;
      const cache = ctx;
      for (const sc of scenes.values()) {
        const b = sc.box;
        if (b[2] < vp.x0 || b[0] > vp.x1 || b[3] < vp.y0 || b[1] > vp.y1) continue;
        if (sc.state === 0) load(sc);
        if (sc.state !== 2) continue;
        // the square's part of the cache canvas (device px), drawn on the scratch canvas, then faded at the edge
        const m = cache.getTransform(), cv = cache.canvas;
        const bx0 = m.a * b[0] + m.e, by0 = m.d * b[1] + m.f, bx1 = m.a * b[2] + m.e, by1 = m.d * b[3] + m.f;
        const cx0 = Math.max(0, Math.floor(bx0)), cy0 = Math.max(0, Math.floor(by0)), cw = Math.min(cv.width, Math.ceil(bx1)) - cx0, ch = Math.min(cv.height, Math.ceil(by1)) - cy0;
        if (cw <= 0 || ch <= 0) continue;
        const ctx = scratch(cw, ch);
        ctx.setTransform(m.a, m.b, m.c, m.d, m.e - cx0, m.f - cy0);
        const vc = va > 0 && veilOf(sc, w, o.lens && w.rgb ? w.rgb : w.terrainColors);
        if (vc) { // the land surface itself (no other colour than the map's), at va, with the map's grain on its land
          ctx.save();
          ctx.globalAlpha = va;
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(vc, b[0], b[1], b[2] - b[0], b[3] - b[1]);
          ctx.globalCompositeOperation = "source-atop";
          drawGrain(ctx, vp, b[0], b[1], b[2], b[3]);
          ctx.restore();
        }
        // the real buildings where the veil hides the illustrative blocks: as much as the veil, less the 2.5D world's
        // share (its own buildings, models mode past zoom 40); a darker copy one css px down-right first, as a shadow
        const fa = veilAlpha(o.Rpx) * (1 - worldAlpha(s));
        if (fa > 0 && bldOn) {
          const B = bldOf(sc).filter((e) => e.n && e.box[2] > vp.x0 && e.box[0] < vp.x1 && e.box[3] > vp.y0 && e.box[1] < vp.y1);
          if (B.length) {
            ctx.save();
            ctx.globalAlpha = fa;
            const d = 1 / s;
            ctx.translate(d, d);
            ctx.fillStyle = SHADOW;
            for (const e of B) for (const P of e.paths) ctx.fill(P);
            ctx.translate(-d, -d);
            B.forEach((e) => e.paths.forEach((P, c) => { ctx.fillStyle = o.lens ? LENS_ROOF : ROOFS[c]; ctx.fill(P); }));
            ctx.restore();
          }
        }
        // streets here are at most a few px wide: butt caps and bevel joins look the same as round ones at that size
        // (a chain ends on the centre of the street it meets, which covers it) and rasterise far faster
        ctx.lineCap = "butt"; ctx.lineJoin = "bevel";
        const A = sc.art;
        ctx.globalAlpha = 0.35 + 0.65 * veilAlpha(o.Rpx); // the streets come in with the veil
        const T = A.tiles.filter((tl) => tl.x + 2 * TILE > vp.x0 && tl.x - TILE < vp.x1 && tl.y + 2 * TILE > vp.y0 && tl.y - TILE < vp.y1);
        const strokeAll = (c) => { for (const tl of T) ctx.stroke(tl.paths[c]); }; // (per tile: faster than one big path even with all in view)
        // detail by zoom (the 3 ms budget): alleys and service roads from SERVICE_RPX, footways from FOOT_RPX (solid, thin),
        // casings only where the street is at least 2 px wide
        const show = (c) => (c === 7 ? o.Rpx >= FOOT_RPX : c === 6 ? o.Rpx >= SERVICE_RPX : true);
        for (const c of ORDER) if (STYLE[c].edge && show(c) && STYLE[c].w * k >= 2) { ctx.strokeStyle = STYLE[c].edge; ctx.lineWidth = (STYLE[c].w * k + 1.4) / s; strokeAll(c); }
        // a street under 1.5 px is drawn at 1 px at most: canvas draws lines up to 1 px wide as hairlines, ~15× faster than
        // a 1.3 px one (the closest zoom's residential streets: 3.7 → 0.2 ms over Đà Nẵng), and 0.3 px narrower is not seen
        const px = (c) => { const v = STYLE[c].w * k; return Math.max(c === 7 ? 0.6 : 0.8, v < 1.5 ? Math.min(v, 1) : v); };
        for (const c of ORDER) if (show(c)) { ctx.strokeStyle = STYLE[c].fill; ctx.lineWidth = px(c) / s; strokeAll(c); }
        ctx.globalAlpha = 1;
        if (o.Rpx >= 250) { // one-way arrows and mapped lights once the streets are wide enough to carry them
          ctx.fillStyle = "#6b6357";
          const r = Math.max(2.2, 3 * k) / s;
          ctx.beginPath(); // all arrows in one path (one fill, not one per arrow)
          for (const [x, y, a] of A.arrows) {
            if (x < vp.x0 || x > vp.x1 || y < vp.y0 || y > vp.y1) continue;
            const c = Math.cos(a), d = Math.sin(a);
            ctx.moveTo(x + c * r, y + d * r); ctx.lineTo(x - c * r * 0.6 - d * r * 0.6, y - d * r * 0.6 + c * r * 0.6); ctx.lineTo(x - c * r * 0.6 + d * r * 0.6, y - d * r * 0.6 - c * r * 0.6); ctx.closePath();
          }
          ctx.fill();
          // the lights: one small drawn sprite stamped per light (arcs per light cost ~1 ms over TP.HCM's 356)
          const spr = lightSprite(Math.ceil(r * 0.9 * s * (o.dpr || 1) * 2)), rr = r * 0.9;
          for (const [x, y] of A.lights) if (x >= vp.x0 && x <= vp.x1 && y >= vp.y0 && y <= vp.y1) ctx.drawImage(spr, x - rr, y - rr, 2 * rr, 2 * rr);
        }
        ctx.setTransform(1, 0, 0, 1, -cx0, -cy0);
        const D = sc.disc;
        fadeDisc(ctx, m.a * D[0] + m.e, m.d * D[1] + m.f, D[2] * m.a, D[3] * m.a, cx0, cy0, cw, ch, D[0] + D[1]);
        cache.save();
        cache.setTransform(1, 0, 0, 1, 0, 0);
        cache.drawImage(ctx.canvas, 0, 0, cw, ch, cx0, cy0, cw, ch);
        cache.restore();
      }
    },
  });

  // the scene's shared traffic (core/sim.js: the very vehicles the role-play shows at this time), at street zoom
  const M = app.motion, cap = M?.frameCap?.(1000 / 30);
  let simSc = null, shown = 0;
  const Rpx = (cam) => (app.w?.grid?.R ?? 25) * cam.scale;
  // core/simclient.js is loaded at the first scene shown at street zoom, not at startup (the startup budget); the shared
  // traffic sim runs in a module worker (an entry module starts it: tools/build.py gives entries worker URLs)
  let SC = null;
  function simFor(sc) {
    if (!SC) SC = import("../../core/simclient.js").then((m) => { m.setSimWorker(() => new Worker(new URL("../../core/simworker.js", import.meta.url), { type: "module" })); SC = m; }).catch((e) => console.warn("streets: no traffic sim", e));
    if (SC instanceof Promise) return null;
    if (simSc !== sc) {
      simSc = sc;
      // the role-play's drive graph: classes 0–4, no country lines (game/live.js)
      sc.sim ??= SC.createSharedSim({ scene: sc.id, tourist: sc.id === "hn", doc: sc.doc, half: sc.doc.half_m }); // (a Web Worker when it can)
    }
    return sc.sim;
  }
  const keepAt = (rpx) => Math.min(1, 0.25 + 0.75 * (rpx - SIM_RPX) / (FULL_RPX - SIM_RPX)); // (share of the agents shown; by a stable hash of the id)
  // An agent's alpha from the zoom: it fades in over SHOW_RPX past SIM_RPX and, as the sample grows with the zoom, over
  // SHOW_W of its hash, so no vehicle pops in or out while zooming (owner 2D-4). (ext/twofive draws the same agents.)
  const SHOW_RPX = 40, SHOW_W = 0.08;
  const showAt = (rpx, id) => {
    const z = Math.min(1, Math.max(0, (rpx - SIM_RPX) / SHOW_RPX)), k = keepAt(rpx) * (1 + SHOW_W);
    return z * Math.min(1, Math.max(0, (k - hash01(id % 1e5, 3)) / SHOW_W));
  };
  let readyAt = 0; // when the sim last caught up (after a catch-up the traffic fades in, not all at once)
  const inView = (v) => { for (const sc of scenes.values()) { const b = sc.box; if (sc.state === 2 && !(b[2] < v.x0 || b[0] > v.x1 || b[3] < v.y0 || b[1] > v.y1)) return sc; } return null; };
  M?.register({
    id: "streets-traffic", z: 86, belowLabels: true,
    active: () => on && shown > 0 && !M.idle && (cap ? cap.due() : true),
    draw(ctx, cam, _a, f) {
      shown = 0;
      if (!on || f.still || Rpx(cam) < SIM_RPX) return;
      const v = cam.view(), sc = inView(v);
      if (!sc || app.twofive?.owns?.(sc)) return; // (the 2.5D layer draws these vehicles as the role-play's models)
      cap?.drew();
      const sim = simFor(sc);
      if (!sim || !sim.advance(Date.now() / 1000, 4)) { shown = 1; readyAt = 0; return; } // catching up in 4 ms slices
      const now = performance.now(), boot = Math.min(1, (now - (readyAt ||= now)) / 400);
      const A = sc.art.aff, s = cam.scale, k = Math.hypot(A[0], A[2]), rpx = Rpx(cam); // map units per metre
      for (const a of sim.agents) {
        const sa = a.alpha * showAt(rpx, a.id);
        if (sa <= 0.02) continue;
        const x = A[0] * a.x + A[1] * a.y + A[4], y = A[2] * a.x + A[3] * a.y + A[5];
        if (x < v.x0 || x > v.x1 || y < v.y0 || y > v.y1) continue;
        const [L, W] = SIZE[a.group] || SIZE.car, c = Math.cos(a.h), sn = Math.sin(a.h);
        let dx = A[0] * c + A[1] * sn, dy = A[2] * c + A[3] * sn; // heading on the map (y down)
        const d = Math.hypot(dx, dy); dx /= d; dy /= d;
        const pm = carrierFit(1.6 * symbolPxPerM(rpx), W, 3.5 * trueScale(rpx)) / s, hl = (L * pm) / 2, hw = (W * pm) / 2, nx = -dy, ny = dx;
        ctx.globalAlpha = sa * boot * edgeFade(sc, x, y);
        ctx.fillStyle = PAINT[a.group]?.[a.id % PAINT[a.group].length] || "#555";
        ctx.beginPath();
        ctx.moveTo(x + dx * hl + nx * hw, y + dy * hl + ny * hw); ctx.lineTo(x + dx * hl - nx * hw, y + dy * hl - ny * hw);
        ctx.lineTo(x - dx * hl - nx * hw, y - dy * hl - ny * hw); ctx.lineTo(x - dx * hl + nx * hw, y - dy * hl + ny * hw);
        ctx.fill();
        shown++;
      }
      ctx.globalAlpha = 1;
    },
  });

  app.ui?.addMapToggle?.({
    id: "streets", group: "transport", icon: "🛣", default: true, nature: "measured",
    label: t("Streets (OpenStreetMap)"),
    title: t("Every street, alley and footway of the 65 role-play squares (province centres and former provincial seats) when zoomed in close, from OpenStreetMap: one-way arrows and mapped traffic lights. The same road network the role-play drives on.") + " " + t("Closer in, the vehicles and the landmarks are the role-play's own 3D models (vehicles drawn larger than life so they can be seen; the traffic is illustrative). Zoom in further to go down into the 3D street."),
    get: () => on,
    set: (v) => { on = !!v; app.requestDraw?.(); },
  });
  // (ext/twofive draws the same agents as 3D models: the scene in view, its shared sim, the same sample and edge fade)
  app.streets = { ready, scenes, get index() { return index; }, get shown() { return shown; }, sim: () => simSc?.sim ?? null,
    get on() { return on; }, inView, simFor, bldOf, bldTiles,
    get bld() { return bldOn; }, set bld(v) { bldOn = !!v; ver++; app.requestDraw?.(); }, // (the footprints; off only for web/dev/squares2d.js's before/after)
    keepAt, showAt, edgeFade, SIM_RPX, FULL_RPX, SIZE,
    // how much a square's veil covers (x, y) at this zoom, 0..1: the hex roads under it are hidden by that much (the
    // ambient traffic on them steps aside, ext/street; the 2D probe's veiled test is this > 0.5)
    veiledAt: (x, y, Rpx) => { const va = veilAlpha(Rpx); if (!va) return 0; let m = 0; for (const sc of scenes.values()) if (sc.state === 2) { const b = sc.box; if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) m = Math.max(m, va * edgeFade(sc, x, y)); } return m; } };
}
