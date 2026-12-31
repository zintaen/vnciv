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
import { lonLatToMap, mPerDeg } from "../../core/util.js";
import { baseField, blitField, drawGrain } from "../../render/art/base.js";
import { SEEN } from "../../render/art/improvements.js";
import { N, createRim, stubAt } from "../atlas25d/rim.js";
import { clipLand, drawRivers, waterDrawnAt } from "../../render/art/water.js";
import { landCovers, setBuilt, snowKey, treeStamp } from "../../render/art/terrain.js";
import { namesLayer } from "./names.js";
import { nightness, sunElevation, mapToLonLat } from "../daynight/sun.js";
import { symbolPxPerM, carrierFit, trueScale } from "../../core/scale.js";

const MIN_RPX = 150; // hex radius css px (s 6, the city tier)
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
// The one place where illustration gives way to the real city (s 6–7): the country's built-up land and houses (built.js)
// replace the city tiles everywhere, and inside the scene squares the houses and streets of the country tiles give way to the square's own under a veil from VEIL_RPX0 to
// VEIL_RPX1 (owner decision 2026-11-30), so the real streets and the shared traffic read cleanly (no pop: its alpha
// follows the settled zoom in 0.05 steps). The veil is the map's own land surface (render/art/base.js drawBaseField),
// not a paper colour, and veil and streets fade out together in a soft round patch: fully on within CORE of the
// extract's half-size, gone at its edge (the OpenStreetMap extract's inscribed circle), so the square never shows as
// a box of another map (owner 2D-5) and no street ends on a hard line.
const VEIL_RPX0 = 500, VEIL_RPX1 = 625, VEIL_MAX = 0.94, INSET = 150, CORE = 0.55; // m, share of the half-size
export const veilAlpha = (Rpx) => { const u = Math.max(0, Math.min(1, (Rpx - VEIL_RPX0) / (VEIL_RPX1 - VEIL_RPX0))); return Math.round(u * u * (3 - 2 * u) * 20) / 20; }; // the shared traffic shows from here, every vehicle from FULL_RPX (a sample before)
// the country's own houses and main roads (built.js, z9) come in over s 6–7; inside the squares too, until their veil
const CITY_IN0 = 150, CITY_IN1 = 175;
const cityIn = (Rpx) => { const u = Math.max(0, Math.min(1, (Rpx - CITY_IN0) / (CITY_IN1 - CITY_IN0))); return u * u * (3 - 2 * u); };
const SIZE = { bike: [1.9, 0.8], car: [4.5, 1.8], big: [11, 2.5] }; // m
const PAINT = { bike: ["#2f3a4f", "#7d3c98", "#c0392b", "#3b4f74"], car: ["#f4f1e8", "#c0392b", "#2e86c1", "#6b6357", "#e6b422"], big: ["#2f7f8f", "#f4f1e8"] };

/** Local metres (x east, y north) of a scene's origin {lon, lat, m_deg?} → map units, through lon/lat and the map's projection. */
export function toMap(o) {
  const [kx, ky] = mPerDeg(o);
  return (x, y) => lonLatToMap(o.lon + x / kx, o.lat + y / ky);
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
// The drawn lines are simplified to SIMPLIFY_M (Douglas–Peucker): at the closest zoom (160 px a map unit) 1 m is 0.8 css px,
// so the 2D street stays within a third of a pixel of the 3D's. (The data and the drive graph keep their own.)
export const SIMPLIFY_M = 0.4;
export function simplify(pts, eps) {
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
  const P = toMap(sc), groups = new Map(), arrows = [], lights = [];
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
  const cv = w.coastV || 0, hasLakes = !!w.lakePaths;
  if (sc.veil && sc.veilFor === cols && sc.veilCoastV === cv && sc.veilLakes === hasLakes) return sc.veil;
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
  sc.veil = c; sc.veilFor = cols; sc.veilCoastV = cv; sc.veilLakes = hasLakes;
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


// the squares' building footprints (./footprints.js, lazy: the street tiles' reader and the rings' paths)
const SHADOW = "rgba(70,52,40,0.55)", EDGE = "rgba(70,46,32,0.35)", LENS_ROOF = "#8c8478";
let FP = null;
let stub = null; // (the fade of the roads past the last square)
const bldTiles = new Map(); // "x/y" → {box, paths: [Path2D per roof colour], n, c} | null while loading; LRU, BLD_KEEP
const BLD_KEEP = 280; // (derived rings and paths: a few kB a village tile, up to ~150 kB a dense city one; the tile JSON itself is the reader's LRU)
// the real buildings outside the squares too (owner 2026-12-05, true size): from this hex radius (s 30, a 10 m house
// 1.5 css px) over a view of at most BLD_VIEW tiles (a 1440 × 900 desktop with its 160 px cache margin: 234 at s 25)
const FP_RPX = 750, BLD_VIEW = 260;
// from FP_RPX0 (s 25) to FP_RPX (s 30) the city tiles' block art fades out where the footprints replace it, and the
// footprints fade in and rise to their height (extruded blocks: owner 2026-12-05, "real OSM buildings with height")
const FP_RPX0 = 625, BAND = 400;
// a square's real buildings with the whole veil: below it a house is sub-pixel, its tiles 30-40 MB held (#106)
const sqBld = (Rpx) => Rpx >= VEIL_RPX1;
export const builtFade = (Rpx) => { const u = Math.max(0, Math.min(1, (Rpx - FP_RPX0) / (FP_RPX - FP_RPX0))); return u * u * (3 - 2 * u); };

const WATER_C = "#4692c8"; // (the drawn rivers' blue: render/art/water.js)
const TINT_RPX = 36, TINT_A = 0.6, LAND_A = 0.5, CITY_RPX0 = 40, CITY_RPX1 = 50, COVER_RPX0 = 150, COVER_RPX1 = 200; // (built.js: the built-up land's true shape, from s 1.4)

export async function install(app) {
  // one registry of places for both views (ids as the role-play's passport and journal store them)
  app.places = createPlaces((file) => (/^[a-z0-9_-]+$/.test(file) ? app.loadData(file) : fetch(new URL(`data/${file}.json`, document.baseURI)).then((r) => (r.ok ? r.json() : null))));
  let on = true, index = null, ver = 0, bldOn = true;
  const base = new URL("data/core/roads/", document.baseURI);
  const scenes = new Map(); // id → {id, lon, lat, box, state: 0 idle | 1 loading | 2 ready | 3 missing, art}
  const ready = fetch(new URL("index.json", base)).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((d) => {
    index = d;
    for (const [id, s] of Object.entries(d?.scenes || {})) {
      const P = toMap(s), h = s.half_m + INSET, a = P(-h, h), b = P(h, -h);
      const box = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
      const u = (box[2] - box[0]) / (2 * h), c = P(0, 0); // map units per metre
      scenes.set(id, { id, lon: s.lon, lat: s.lat, m_deg: s.m_deg, box, disc: [c[0], c[1], CORE * s.half_m * u, s.half_m * u], state: 0, art: null });
    }
    app.requestDraw?.();
  });
  // covered by the role-play or A1 (app.motion releasable): the squares' road docs, their drawing and their shared sims
  // go; back, the ones that were in are fetched again (the browser's cache) before the map draws
  let had = null;
  app.motion?.releasable?.({
    id: "streets", early: true,
    release(who) { // (A1's own square stays: its view reads it)
      had = [];
      for (const sc of scenes.values()) if (sc.state === 2 && !(who === "twofive-street" && app.twofive?.owns?.(sc))) { had.push(sc); sc.sim?.close?.(); sc.sim = null; sc.doc = null; sc.art = null; sc.state = 0; }
      const freed = had.length > 0 || bldTiles.size > 0;
      built?.clear();
      bldTiles.clear();
      for (const ac of inflight.values()) ac.abort();
      if (freed) ver++;
      return freed;
    },
    restore() { const h = had || []; had = null; return Promise.all(h.map((sc) => (sc.state === 0 ? load(sc) : null))); },
  });
  function load(sc) {
    if (had) return null; // (covered: nothing loads)
    sc.state = 1;
    sc.ac = new AbortController();
    return fetch(new URL(`${encodeURIComponent(sc.id)}.json`, base), { signal: sc.ac.signal }).then((r) => (r.ok ? r.json() : null)).then((doc) => {
      if (had) { sc.state = 0; return; } // (covered meanwhile)
      if (!doc) { sc.state = 3; return; }
      sc.art = prepare(sc, decodeRoads(doc));
      sc.doc = doc;
      sc.state = 2; ver++;
      app.requestDraw?.();
    }).catch(() => { sc.state = 0; }); // offline: ask again next time it is in view
  }

  // requests the camera has left are aborted: a fast zoom or pan does not queue every view it passed (zoom brief)
  const inflight = new Map(); // "x/y" → AbortController
  app.on?.("camera", () => {
    const cam = app.cam, z = cam.zoomTarget, S = z ? Math.min(z.scale, cam.scale) : cam.scale, m = 200 / S, far = (app.w?.grid?.R ?? 25) * (z?.scale ?? cam.scale) < MIN_RPX;
    const v = cam.view();
    if (z) { const [ax, ay] = cam.toWorld(z.sx, z.sy), k = cam.scale / S; v.x0 = ax + (v.x0 - ax) * k; v.x1 = ax + (v.x1 - ax) * k; v.y0 = ay + (v.y0 - ay) * k; v.y1 = ay + (v.y1 - ay) * k; }
    // the view a wheel or a flight goes to, if that is close up: its street tiles are asked for at once (before, only where it had come to
    // rest), and the module with the archive's head a little earlier still (25 kB)
    const f = cam.flight, R = app.w?.grid?.R ?? 25, s1 = z?.scale ?? f?.s1 ?? 0;
    let goal = null;
    if (on && bldOn && !had && s1 * R >= FP_RPX0) {
      const [ax, ay] = z ? cam.toWorld(z.sx, z.sy) : [f.x1, f.y1], x0 = ax - (z ? z.sx : cam.w / 2) / s1, y0 = ay - (z ? z.sy : cam.h / 2) / s1, u = 4;
      goal = [x0, y0, x0 + cam.w / s1, y0 + cam.h / s1];
      if (s1 <= cam.scale || (cam.w / s1 + 2 * u) * (cam.h / s1 + 2 * u) > BLD_VIEW * u * u) goal = null;
    }
    const past = (b) => !goal || b[2] < goal[0] || b[0] > goal[2] || b[3] < goal[1] || b[1] > goal[3];
    if (goal) bldOf(goal); else if (!FP && on && bldOn && !had && cam.scale * R >= FP_RPX0 / 3) bldOf([0, 0, -1, -1]);
    const out = (b) => past(b) && (far || b[2] < v.x0 - m || b[0] > v.x1 + m || b[3] < v.y0 - m || b[1] > v.y1 + m);
    for (const sc of scenes.values()) if (sc.state === 1 && out(sc.box)) sc.ac?.abort();
    if (!inflight.size || !fpIn()) return;
    const U = FP.TILE_UNITS;
    for (const [k, ac] of inflight) { const [x, y] = k.split("/").map(Number); if (out([x * U, y * U, (x + 1) * U, (y + 1) * U])) ac.abort(); }
  });
  // the square's footprints: the street tiles over its box, each derived once (bldTiles) and redrawn from the cache
  let turn = Promise.resolve(), turnT0 = 0; // (the arrived tiles' work in turn, a frame's after 8 ms: 40 ms a tile in a big city, and four in one frame stopped a zoom)
  const frameOff = () => new Promise((ok) => { setTimeout(ok, document.hidden ? 0 : 60); if (!document.hidden) requestAnimationFrame(() => setTimeout(ok)); }); // (60 ms at most: where the graphics are slow a frame came every 4 s, and the tiles that were in waited minutes)
  const paced = (work) => { const p = turn.then(async () => { if (performance.now() - turnT0 > 8) { await frameOff(); turnT0 = performance.now(); } return work(); }); turn = p.catch(() => {}); return p; };
  let shoreN = 0; // the shore files and coasts read so far: a tile of footprints knows how many it was derived with
  // a tile the network did not give: not asked for again at once (each asking hides the view's streets and houses, gate below:
  // offline they stayed away, and the map was drawn anew without end), but when the connection is back
  const failed = new Map(); // "x/y" → when
  globalThis.addEventListener?.("online", () => { if (!failed.size) return; failed.clear(); ver++; app.requestDraw?.(); });
  let bldDrawn = 0; // (regress 250_zoom2d)
  const due = new Set(); // the tiles being read or derived: the view is painted anew once, when its last one is in (each one's own call stopped the picture under way)
  const settled = (k) => { due.delete(k); if (gate.keys.includes(k) || gate.more.includes(k)) { if (![...gate.keys, ...gate.more].some((q) => due.has(q))) { ver++; app.requestDraw?.(); } } };
  const boxKeys = (b, U) => { const out = []; for (let x = Math.floor(b[0] / U); x <= Math.floor(b[2] / U); x++) for (let y = Math.floor(b[1] / U); y <= Math.floor(b[3] / U); y++) out.push(`${x}/${y}`); return out; };
  function bldOf(b) {
    if (had) return [];
    if (!FP) { FP = import("./footprints.js").then((m) => { FP = m; m.warm(); ver++; app.requestDraw?.(); }) /* (ver: the layers' sig moves, so the cache draws them; without it a view that settled before the module came had none) */.catch(() => { FP = null; }); return []; }
    if (FP instanceof Promise) return [];
    const U = FP.TILE_UNITS, out = [];
    for (let x = Math.floor(b[0] / U); x <= Math.floor(b[2] / U); x++) for (let y = Math.floor(b[1] / U); y <= Math.floor(b[3] / U); y++) {
      const k = `${x}/${y}`;
      const had0 = bldTiles.get(k), known = bldTiles.has(k);
      if (!known && performance.now() - failed.get(k) < 10000) continue; // (what is there shows without it)
      bldTiles.delete(k); bldTiles.set(k, had0 ?? null); // (most recent last)
      if (had0) out.push(had0);
      if (known && (!had0 || had0.v === shoreN || gate.part)) continue; // (made anew only once the screen has all its tiles: they waited behind, up to 6 s)
      if (had0) had0.v = shoreN; // (new shores since: derived once more, this one drawn till then)
      while (bldTiles.size > BLD_KEEP) bldTiles.delete(bldTiles.keys().next().value);
      const ac = new AbortController();
      inflight.set(k, ac); due.add(k);
      FP.getTile(x, y, ac.signal).finally(() => inflight.delete(k)).then(async (T) => {
        let v; const gone = () => !bldTiles.has(k) || had, e = await paced(() => { v = shoreN; return !gone() && FP.footprints(T, x, y, U, (px, py) => !waterDrawnAt(app.w, px, py, 40) && !built?.wetAt(px, py)); });
        const s1 = app.cam.zoomTarget?.scale ?? app.cam.flight?.s1 ?? app.cam.scale; // (where the camera is going)
        if (e && s1 > 18) await paced(() => { bandMs = 0; if (!gone()) bandsOf(e, upAt(s1 * app.w.grid.R)); });
        if (e && !gone()) { e.v = v; bldTiles.set(k, e); }
        settled(k); // (one of the view the camera is still on its way to changes no picture yet)
      },
        () => { bldTiles.delete(k); if (ac.signal.aborted) due.delete(k); else { failed.set(k, performance.now()); settled(k); } app.requestDraw?.(); });
    }
    return out;
  }
  // the footprints in view: flat (a darker copy one css px down-right first as a shadow), or from s 25 extruded to `up`
  // of their height, at alpha a
  function* fillBld(ctx, list, vp, o, a, up = 0) {
    const B = list.filter((e) => e.n && e.box[2] > vp.x0 && e.box[0] < vp.x1 && e.box[3] > vp.y0 && e.box[1] < vp.y1);
    if (!B.length) return;
    bldDrawn += B.length;
    ctx.save();
    ctx.globalAlpha = a;
    if (up > 0) { yield* blocks(ctx, B, vp, o, up); ctx.restore(); return; }
    const d = 1 / vp.s;
    ctx.translate(d, d);
    ctx.fillStyle = SHADOW;
    for (const e of B) for (const P of e.paths) ctx.fill(P);
    ctx.translate(-d, -d);
    B.forEach((e) => e.paths.forEach((P, c) => { ctx.fillStyle = o.lens ? LENS_ROOF : FP.ROOFS[c]; ctx.fill(P); }));
    ctx.strokeStyle = EDGE; // (a thin darker edge: each building reads as a solid)
    ctx.lineWidth = 0.6 / vp.s;
    for (const e of B) for (const P of e.paths) ctx.stroke(P);
    ctx.restore();
  }
  // extruded blocks, back to front: the tiles row by row, in a tile by their vertex mean in bands of BAND buildings
  // (within a band all walls, then all roofs: an overlap inside one band can draw a little out of order); a wall only
  // where it faces the viewer (down the screen), lit facing west, shaded facing east; the roof at its height, with the
  // thin edge. A tile's paths are kept while it is in view, so a pan's renders only fill them.
  let upNow = 0;
  const BAND_MS = 24, UPS = 5; // (the heights they rise through, s 25–30)
  const upAt = (Rpx) => Math.max(1, Math.round(builtFade(Rpx) * UPS)) / UPS;
  let bandMs = 0; // (this draw's: over BAND_MS a tile keeps the last height's until the next draw)
  function bandsOf(e, up) {
    if (e.blk && (e.blk.up === up || bandMs > BAND_MS)) return e.blk.bands;
    const t0 = performance.now();
    const all = e.B.slice().sort((p, q) => p.y - q.y), bands = [];
    for (let i = 0; i < all.length; i += BAND) {
      const lit = [], dark = [], roof = [];
      for (let k = i; k < Math.min(all.length, i + BAND); k++) {
        const { ring: r, col, h } = all[k], n = r.length / 2, dh = h * up;
        let A = 0;
        for (let j = 0; j < n; j++) { const q = (j + 1) % n; A += r[2 * j] * r[2 * q + 1] - r[2 * q] * r[2 * j + 1]; }
        const sg = A > 0 ? 1 : -1, R = (roof[col] ||= new Path2D());
        R.moveTo(r[0], r[1] - dh);
        for (let j = 0; j < n; j++) {
          const q = (j + 1) % n, ax = r[2 * j], ay = r[2 * j + 1], bx = r[2 * q], by = r[2 * q + 1];
          const nx = sg * (by - ay), ny = -sg * (bx - ax); // (the outward normal)
          if (ny > 0) { const W = nx < 0 ? (lit[col] ||= new Path2D()) : (dark[col] ||= new Path2D()); W.moveTo(ax, ay); W.lineTo(bx, by); W.lineTo(bx, by - dh); W.lineTo(ax, ay - dh); }
          R.lineTo(bx, by - dh); // (back to the first point: no closePath, slow in a long path)
        }
      }
      bands.push({ lit, dark, roof });
    }
    e.blk = { up, bands };
    bandMs += performance.now() - t0;
    return bands;
  }
  // Tiles drawn at another zoom's height get this one's beside the frames, and the map is painted once more when all have it (each 24 ms of
  // them called for a new picture, which stopped the one under way: seven begun and thrown away, 5 to 9 s, before the buildings stood)
  let raising = 0, raised = 0; // (raised: how often a picture had to wait for that; regress 250_zoom2d)
  function raise(B, up) {
    if (raising === up) return;
    raising = up; raised++;
    Promise.all(B.map((e) => paced(() => { if (raising === up && e.blk && e.blk.up !== up) { bandMs = 0; bandsOf(e, up); } })))
      .finally(() => { if (raising !== up) return; raising = 0; if (upNow === up) { ver++; app.requestDraw?.(); } });
  }
  function* blocks(ctx, B, vp, o, u) {
    const up = (upNow = upAt(o.Rpx)), nc = FP.ROOFS.length;
    bandMs = 0;
    ctx.strokeStyle = EDGE;
    ctx.lineWidth = 0.6 / vp.s;
    for (const e of B.slice().sort((p, q) => p.box[1] - q.box[1] || p.box[0] - q.box[0])) { yield; for (const { lit, dark, roof } of bandsOf(e, up)) {
      for (let c = 0; c < nc; c++) {
        if (lit[c]) { ctx.fillStyle = o.lens ? LENS_ROOF : FP.WALLS[c][0]; ctx.fill(lit[c]); }
        if (dark[c]) { ctx.fillStyle = o.lens ? LENS_ROOF : FP.WALLS[c][1]; ctx.fill(dark[c]); }
      }
      for (let c = 0; c < nc; c++) if (roof[c]) { ctx.fillStyle = o.lens ? LENS_ROOF : FP.ROOFS[c]; ctx.fill(roof[c]); ctx.stroke(roof[c]); }
    } }
    if (B.some((e) => e.blk && e.blk.up !== up)) raise(B, up);
  }
  // does a loaded street tile hold footprints at (x, y)? (render/art/terrain.js: its home symbols step aside there)
  const builtAt = (x, y, Rpx) => {
    if (Rpx >= CITY_IN0 && on && bldOn && built?.has(x, y)) return true;
    if (Rpx < FP_RPX0 || !on || !bldOn || had || !gate.ok || !FP || FP instanceof Promise) return false;
    const U = FP.TILE_UNITS;
    return !!bldTiles.get(`${Math.floor(x / U)}/${Math.floor(y / U)}`)?.n;
  };
  // the city tiles give way once, s 1.6 to 2, where the country's built-up land is in
  const cityFade = (Rpx) => smoothstep((Rpx - CITY_RPX0) / (CITY_RPX1 - CITY_RPX0));
  // the true land cover and relief (land.js) takes the hexagons' illustrated art's place over s 6–8, where all of it is in
  const coverFade = (Rpx) => smoothstep((Rpx - COVER_RPX0) / (COVER_RPX1 - COVER_RPX0));
  const landAt = (v, Rpx) => Rpx >= COVER_RPX1 && on && bldOn && (!!built?.landIn(9, v, true) || !!built?.landIn(7, v, true)); // (z7's 400 m cells stand in till z9 is in: no symbol trees in between)
  const cityAt = (x, y, Rpx) => Rpx >= CITY_RPX0 && on && bldOn && !!built?.has(x, y, true); // (z7 stands in till z9 is in, as landAt: no symbol city on the true land)
  setBuilt(builtAt, cityFade, cityAt, landAt);
  // the built-up land and its houses from the country tiles (built.js, lazy)
  let built = null, builtP = null, builtV = 0, litShare = null, paintLamps = null;
  const wantBuilt = () => { builtP ??= import("./built.js").then((m) => { ({ litShare, paintLamps } = m); built = m.createBuilt({ changed: (why) => { if (why) shoreN++; /* (the footprints derived again, with the shores in: no house on the water) */ builtV++; setBuilt(builtAt, cityFade, cityAt, landAt); app.requestDraw?.(); }, sea: (x, y) => { const c = app.w.grid.cellAt(x, y); return c >= 0 && [c, ...[0, 1, 2, 3, 4, 5].map((d) => app.w.grid.neighbour(c, d))].some((k) => app.w.water[k] === 1 || app.w.water[k] === 2); } }); builtV++; app.requestDraw?.(); }, () => { builtP = null; }); };
  // how much of the 2.5D atlas's world stands over the map at zoom s (models mode, past the old closest zoom): the flat
  // footprints step aside for its buildings by that much (never both)
  const worldAlpha = (s) => (app.atlas25d?.world && app.atlas25d.stats.whole ? app.atlas25d.alphaOf?.(Math.min(s, SEEN.s)) ?? 0 : 0); // (whole: every street tile in view stands in 2.5D; until then the flat one stays under it)
  const underWorld = (s) => 1 - Math.max(0, Math.min(1, (worldAlpha(s) - 0.8) / 0.2)); // (the map's own houses: whole until the 2.5D blocks over them are nearly in, else the light ground shines through both)

  // All or nothing (owner 2026-12-06: no frame mixes two zooms' styles): a view's street data (squares' road docs,
  // footprints) draws once all of it has landed; till then the sig stays put, so one re-render (main.js cross-fades it)
  const gate = { ok: false, wait: false, keys: [], sq: [], part: false, scr: [], more: [] }; // part: the tiles of the screen (scr) come first, then those of the margin round it (more)
  let bldCoastV = -1;
  const fpIn = () => !!FP && !(FP instanceof Promise);
  const gateOk = () => !gate.part && (!gate.wait || fpIn()) && gate.sq.every((sc) => sc.state >= 2) && gate.keys.every((k) => bldTiles.get(k) || !bldTiles.has(k)); // (a failed tile: not waited for)
  const inYet = (k) => !!bldTiles.get(k) || (!bldTiles.has(k) && failed.has(k));
  /** The screen v's street tiles are all in, those of the margin m round it not yet: asks for them and gives the whole tiles' box, all of
   *  which can be painted (main.js staticVp); null: paint the margin too. */
  app.leanBox = (v, b) => {
    if (!on || !bldOn || had || !fpIn() || v.s * (app.w?.grid?.R ?? 25) < FP_RPX0) return null;
    const U = FP.TILE_UNITS, all = boxKeys(b, U), scr = boxKeys([v.x0, v.y0, v.x1, v.y1], U);
    if (all.length > BLD_VIEW || !scr.every(inYet) || all.every(inYet)) return null;
    gate.more = all;
    bldOf(b);
    return [Math.floor(v.x0 / U) * U, Math.floor(v.y0 / U) * U, (Math.floor(v.x1 / U) + 1) * U - 1e-6, (Math.floor(v.y1 / U) + 1) * U - 1e-6];
  };
  const gateSig = () => `${gate.part ? (gate.scr.every(inYet) ? "s" : "p") : gateOk() ? ver : "p"}|${app.atlas25d?.world ? 1 : 0}${app.atlas25d?.stats.whole ? 1 : 0}|${SEEN.s < 160 ? Math.floor(4 * Math.log2(SEEN.s)) : ""}|${app.w?.coastV || 0}|${app.w?.lakePaths ? 1 : 0}`;
  app.registerStaticLayer({
    id: "streets-gate", z: 0, minRpx: MIN_RPX,
    visible: () => on && !had,
    sig: gateSig,
    draw(ctx, vp, w, o) {
      const cv = w.coastV || 0;
      if (bldCoastV !== cv) { bldCoastV = cv; if (bldTiles.size) { shoreN++; ver++; } }
      const v = [vp.x0, vp.y0, vp.x1, vp.y1], boxes = [];
      gate.sq = [];
      for (const sc of scenes.values()) {
        const b = sc.box;
        if (b[2] < v[0] || b[0] > v[2] || b[3] < v[1] || b[1] > v[3]) continue;
        if (sc.state === 0) load(sc);
        gate.sq.push(sc);
        if (bldOn && sqBld(o.Rpx)) boxes.push([Math.max(b[0], v[0]), Math.max(b[1], v[1]), Math.min(b[2], v[2]), Math.min(b[3], v[3])]);
      }
      const U = fpIn() ? FP.TILE_UNITS : 4, nView = (Math.floor(v[2] / U) - Math.floor(v[0] / U) + 1) * (Math.floor(v[3] / U) - Math.floor(v[1] / U) + 1);
      if (bldOn && o.Rpx >= FP_RPX0 && nView <= BLD_VIEW) boxes.push(v);
      const keys = new Set(), sv = app.cam.view();
      gate.part = false;
      for (const b of boxes) {
        const K = fpIn() ? boxKeys(b, U) : [];
        for (const k of K) keys.add(k);
        const near = [Math.max(b[0], sv.x0), Math.max(b[1], sv.y0), Math.min(b[2], sv.x1), Math.min(b[3], sv.y1)];
        if (b === v && K.length && !K.every(inYet) && near[0] < near[2] && near[1] < near[3]) { gate.part = true; gate.scr = boxKeys(near, U); bldOf(near); } else bldOf(b);
      }
      gate.more = gate.more.filter((k) => due.has(k));
      const was = gate.ok ? gate.keys.join() : null;
      gate.keys = [...keys];
      gate.wait = boxes.length > 0 && !fpIn();
      gate.ok = gateOk();
      if (gate.ok ? was !== gate.keys.join() : was !== null) setBuilt(builtAt, cityFade, cityAt, landAt);
    },
  });

  let tintZ = 7;
  /** Clip to the land of view v that no loaded street tile covers. */
  const offTiles = (ctx, v) => {
    ctx.beginPath();
    ctx.rect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
    for (const k of gate.keys) if (bldTiles.get(k)?.n) { const [x, y] = k.split("/").map(Number), U = FP.TILE_UNITS; ctx.rect(x * U, y * U, U, U); }
    ctx.clip("evenodd");
  };
  // the rivers' ribbons, one width a stretch, end where a street tile maps the water itself (they ran over the houses on the
  // banks: Việt Trì); there the tile's water shows, the country tile's by 100 m cells and its rivers' lines
  app.w.offRivers = (ctx, vp, Rpx) => { if (on && bldOn && !had && gate.ok && Rpx >= FP_RPX0 && builtFade(Rpx) >= 1) offTiles(ctx, vp); };
  app.registerStaticLayer({
    id: "built-land", z: 39, minRpx: TINT_RPX, // (on the land, under its trees and fields' art, z 40)
    visible: () => on && bldOn && !had,
    sig: () => builtV,
    draw(ctx, vp, w, o) {
      if (!built) return wantBuilt();
      const z = o.Rpx >= CITY_IN0 ? 9 : 7;
      if (built.want(z, vp, vp.s * vp.dpr)) tintZ = z; // (till z9 is in, what there is of z7)
      if (o.lens) return;
      const a = smoothstep((o.Rpx - TINT_RPX) / 14);
      clipLand(ctx, w);
      built.land(ctx, tintZ, vp, LAND_A * a);
      built.tint(ctx, tintZ, vp, TINT_A * a);
    },
  });
  const cover = (ctx, vp, o) => {
    if (!on || !bldOn || had || !built || o.lens || o.Rpx < COVER_RPX0) return;
    if (!built.landIn(9, vp)) { if (!built.landIn(7, vp)) return; built.land(ctx, 7, vp, coverFade(o.Rpx)); }
    built.land(ctx, 9, vp, coverFade(o.Rpx), 0.85, gate.ok && o.Rpx >= FP_RPX0 ? (g) => {
      g.fillStyle = `rgba(0,0,0,${builtFade(o.Rpx)})`;
      for (const k of gate.keys) if (bldTiles.get(k)?.n) { const [x, y] = k.split("/").map(Number), U = FP.TILE_UNITS; g.fillRect(x * U, y * U, U, U); }
    } : null);
    // the symbols' trees walk over onto the real woods, smaller as the zoom grows, and melt into the crowns by s 32
    const u = Math.max(30, 90 * Math.min(1, 150 / o.Rpx)), ga = coverFade(o.Rpx) * (1 - smoothstep((o.Rpx - 450) / 350));
    if (ga > 0) { const memo = {}; built.groves(ctx, vp, ga, u, (n, kd, v) => (memo[n + kd + v] ??= treeStamp(n, kd, v, u * vp.dpr))); }
    if (o.Rpx >= COVER_RPX1) built.wantShores(vp);
    if (o.Rpx >= COVER_RPX1 && app.ui?.mapToggles?.().find((x) => x.id === "waterways")?.on !== false) built.waterways(ctx, vp, 0.9);
    built.ponds(ctx, vp, coverFade(o.Rpx)); // (over the lines: a canal's banks end at the river's shore)
  };
  const houses = (ctx, vp, o) => {
    if (!built) return;
    const a = cityIn(o.Rpx), fp = gate.ok && o.Rpx >= FP_RPX0 ? builtFade(o.Rpx) : 0;
    built.roads(ctx, vp, a * (1 - fp));
    built.houses(ctx, vp, a * (1 - fp));
    if (!(fp > 0)) return;
    ctx.save(); // (where no street tile covers the land, its houses stay)
    offTiles(ctx, vp);
    built.roads(ctx, vp, a * fp);
    built[vp.s >= 30 ? "blocks" : "houses"](ctx, vp, a * fp);
    ctx.restore();
  };
  // (ext/islands2d draws its ground again, over the hexagons' shore: the cover, and an island's houses, on it too, in its clip)
  // the rivers' true shores drawn over view [x0, y0, x1, y1] (render/art/water.js: their ribbons then only fill the gaps)
  app.w.shoreWater = (x, y) => (on && bldOn && !had && built && app.w.grid.R * app.cam.scale >= COVER_RPX1 ? built.shoreWater(x, y) : undefined);
  app.w.shoresIn = ([x0, y0, x1, y1]) => on && bldOn && !had && !!built && app.w.grid.R * app.cam.scale >= COVER_RPX1 && built.shoresIn({ x0, y0, x1, y1 });
  app.w.bridgeDecks = (ctx, vp, stroke) => { if (on && bldOn && !had && built) built.decks(ctx, vp, stroke); }; // (render/art/improvements.js drawRoads)
  app.w.adrift = (off) => (built && app.w.grid.R * app.cam.scale >= COVER_RPX1 ? ["houses", "all"].map((k) => built.adrift(app.cam.view(), k, off)) : [[], []]); // (tools/atlas2d.py)
  app.w.paddy = (x, y) => built?.paddy(x, y);
  app.w.lived = (x, y) => app.w.grid.R * app.cam.scale < COVER_RPX1 || !built || built.lived(x, y);
  // (isle 2: islands off the hexagons' land; they have no art of their own, so from the province view in they show the 400 m cells: Côn Đảo is wooded)
  app.w.landCover = (ctx, vp, o, isle = 0) => { ctx.save(); if (isle === 2 && o.Rpx >= TINT_RPX && o.Rpx < COVER_RPX1 && on && bldOn && !had && built && !o.lens && built.landIn(7, vp)) built.land(ctx, 7, vp, 1); cover(ctx, vp, o); if (isle && o.Rpx >= CITY_IN0 && on && bldOn && !had) houses(ctx, vp, o); ctx.restore(); };
  app.registerStaticLayer({
    id: "land-cover", z: 44, minRpx: COVER_RPX0, // (over the hexagons' art, under the coast's line and the lakes, z 45)
    visible: () => on && bldOn && !had,
    sig: () => `${builtV}|${snowKey()}`,
    draw(ctx, vp, w, o) {
      clipLand(ctx, w);
      cover(ctx, vp, o);
    },
  });
  app.registerStaticLayer({
    id: "built-houses", z: 49, minRpx: CITY_IN0, // (under the rivers and roads)
    visible: () => on && bldOn && !had,
    sig: () => `${builtV}|${gateOk() ? 1 : 0}`,
    draw(ctx, vp, w, o) {
      houses(ctx, vp, o);
    },
  });

  // over the city tiles (z 60: where a street tile holds footprints the tile gives way, render/map.js) and under the
  // squares' streets (z 61); none in the street tiles' gaps (no data: the terrain's home symbols and the city's blocks stay)
  app.registerStaticLayer({
    id: "footprints", z: 60.5, minRpx: FP_RPX0,
    visible: () => on && bldOn && !had,
    sig: gateSig,
    *draw(ctx, vp, w, o) { // (in parts: 40 ms at once at s 30)
      if (!gate.ok) return;
      const U = FP && !(FP instanceof Promise) ? FP.TILE_UNITS : 4, b = [vp.x0, vp.y0, vp.x1, vp.y1];
      if ((Math.floor(b[2] / U) - Math.floor(b[0] / U) + 1) * (Math.floor(b[3] / U) - Math.floor(b[1] / U) + 1) > BLD_VIEW) return;
      const u = builtFade(o.Rpx), a = u * underWorld(vp.s); // (a: the houses, which the 2.5D world draws itself; its ground lets the map's streets show, atlas25d groundOf)
      const list = bldOf(b), k = vp.s / M_PER_UNIT;
      const inV = new Set(list);
      for (const e of bldTiles.values()) if (e?.blk && !inV.has(e)) e.blk = null; // (out of view: its paths go)
      ctx.save();
      ctx.save(); clipLand(ctx, w); // (the sea and the big lakes are the map's: a tile's water beside them showed the tile's square)
      ctx.globalAlpha = u; ctx.fillStyle = WATER_C; // (under the 2.5D world too: one water, one blue)
      for (const e of list) { const P = w.isletCells?.[w.grid.cellAt((e.box[0] + e.box[2]) / 2, (e.box[1] + e.box[3]) / 2)] === 2 ? e.ponds : e.water; if (!P) continue; if (!e.sea) { ctx.fill(P); continue; } ctx.save(); ctx.clip(e.sea, "evenodd"); ctx.fill(P); ctx.restore(); }
      ctx.restore();
      yield;
      // (past the last square its roads run on a little: they fade there, they do not stop. On a sheet of their own then)
      const stands = (x, y) => { const e = bldTiles.get(`${x}/${y}`); return !e || e.n || Object.keys(e.roads || {}).length ? 1 : 0; }, bx = b.map((v) => Math.floor(v / U)), m = ctx.getTransform();
      let g = ctx, edge = false; for (let y = bx[1]; y <= bx[3]; y++) for (let x = bx[0]; x <= bx[2]; x++) edge ||= !stands(x, y);
      if (edge && list.length) { g = new OffscreenCanvas(ctx.canvas.width, ctx.canvas.height).getContext("2d"); g.setTransform(m); }
      g.globalAlpha = u; g.lineCap = "round"; g.lineJoin = "round";
      built?.decks(g, vp, (g, add) => { for (const c of ORDER) if (c <= 6) { g.lineWidth = Math.max(0.8, STYLE[c].w * k + 1.4) / vp.s + add; for (const e of list) if (e.roads[c]) g.stroke(e.roads[c]); } }, list);
      yield;
      for (const c of ORDER) if (c <= 5 || o.Rpx >= FP_RPX) for (const casing of [true, false]) {
        const w = Math.max(0.8, STYLE[c].w * k);
        if (casing && (w < 2 || !STYLE[c].edge)) continue;
        g.strokeStyle = casing ? STYLE[c].edge : STYLE[c].fill; g.lineWidth = (casing ? w + 1.4 : w) / vp.s;
        for (const e of list) if (e.roads[c]) g.stroke(e.roads[c]);
        yield;
      }
      w.tileRail?.(g, vp, o, list.filter((e) => e.n && e.rail).map((e) => e.rail));
      if (g !== ctx) {
        const k = (stub ??= createRim(stubAt))(...bx, stands).canvas, px = U / N; g.globalAlpha = 1; g.globalCompositeOperation = "destination-in"; g.drawImage(k, bx[0] * U, bx[1] * U, k.width * px, k.height * px);
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.drawImage(g.canvas, 0, 0); ctx.setTransform(m); g.canvas.width = 0;
      }
      ctx.restore();
      // (a square whose 2.5D picture fades into the map at its rim keeps its flat houses under it)
      const rims = a < u ? list.filter((e) => app.atlas25d.rims((e.box[0] + e.box[2]) / 2 / U | 0, (e.box[1] + e.box[3]) / 2 / U | 0)) : [];
      if (rims.length) yield* fillBld(ctx, rims, vp, o, u, u);
      if (a > 0) yield* fillBld(ctx, rims.length ? list.filter((e) => !rims.includes(e)) : list, vp, o, a, u);
    },
  });
  app.registerStaticLayer({
    id: "streets", z: 61, minRpx: MIN_RPX, // (above the city tiles, z 60: the veil covers them inside the squares)
    visible: () => on && !!index,
    sig: gateSig,
    draw(ctx, vp, w, o) {
      if (!gate.ok) return;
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
        // (on the true land cover no veil: the ground, the water and the houses are one inside and outside; it hid the
        // river through Phan Thiết and the Hậu's bank at Ninh Kiều)
        const vc = va > 0 && (o.lens || !landCovers(vp, o.Rpx)) && veilOf(sc, w, o.lens && w.rgb ? w.rgb : w.terrainColors);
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
        const fa = veilAlpha(o.Rpx) * underWorld(s);
        if (vc && fa > 0 && bldOn && sqBld(o.Rpx)) {
          for (const _ of fillBld(ctx, bldOf([Math.max(b[0], vp.x0), Math.max(b[1], vp.y0), Math.min(b[2], vp.x1), Math.min(b[3], vp.y1)]), vp, o, fa, builtFade(o.Rpx))); // (what is in view: the whole square was 230 tiles, 12 MB)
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
  let SC = null, regionAt = null; // (regionAt: which of the survey's regions a place is in, as the role-play asks: more or fewer cars)
  function simFor(sc) {
    if (!SC) SC = Promise.all([import("../../core/simclient.js"), import("../../core/life.js"), app.loadData("vehmix").catch(() => null)]).then(([m, L, v]) => { regionAt = (x, y) => L.vehRegionAt(v, x, y); m.setSimWorker(() => new Worker(new URL("../../core/simworker.js", import.meta.url), { type: "module" })); SC = m; }).catch((e) => console.warn("streets: no traffic sim", e));
    if (SC instanceof Promise) return null;
    if (simSc !== sc) {
      simSc = sc;
      // the role-play's drive graph: classes 0–4, no country lines (game/live.js)
      sc.sim ??= SC.createSharedSim({ scene: sc.id, tourist: sc.id === "hn", region: regionAt(sc.disc[0], sc.disc[1]), doc: sc.doc, half: sc.doc.half_m }); // (a Web Worker when it can)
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

  // the night's lights over the day–night shade: from the province view the built-up land's glow, in the city its houses'
  // windows and the main roads' lamps, close up every street's lamps (over the 2.5D world too)
  const loaded = () => { const out = []; for (const e of bldTiles.values()) if (e) out.push(e); return out; };
  // (its glow over the names too, faint there: kept off them it left each a dark box)
  app.motion?.register?.({
    id: "city-glow", z: 94.4, ambient: false, active: () => false,
    draw(ctx, cam) {
      const rpx = Rpx(cam), dn = app.daynight;
      if (!built || !on || !bldOn || !dn?.on || rpx < TINT_RPX) return;
      const v = cam.view(), [lo, la] = mapToLonLat(cam.x, cam.y), n = nightness(sunElevation(la, lo, dn.now()));
      if (n < 0.02) return;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      built.tint(ctx, tintZ, v, n * (0.24 - 0.1 * cityIn(rpx)) * smoothstep((rpx - TINT_RPX) / 14) * (1 - 0.4 * worldAlpha(cam.scale)), true);
      ctx.restore();
    },
  });
  // the water by night, whatever draws it (sea, rivers, lakes, the 2.5D world's): the picture's strongly blue pixels go to a
  // moonlit navy, and the lamps by it lie on it as short streaks. Two SVG filters pick them out (alpha from the colour);
  // where a canvas takes no filter (Safari) the water stays as it was.
  const NS = "http://www.w3.org/2000/svg", pick = (id, m) => `<filter id="${id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feColorMatrix values="${m}"/></filter>`;
  let nw = null; // {all: the screen; wet, lamp: a quarter of it}
  app.motion?.register?.({
    id: "night-water", z: 94.6, belowLabels: false, ambient: false, active: () => false,
    draw(ctx, cam) {
      const dn = app.daynight;
      if (!on || !dn?.on || app.state.lens || !("filter" in ctx)) return;
      const [lo, la] = mapToLonLat(cam.x, cam.y), n = nightness(sunElevation(la, lo, dn.now()));
      if (n < 0.02) return;
      if (!nw) {
        const el = document.createElementNS(NS, "svg");
        el.setAttribute("width", 0); el.setAttribute("height", 0); el.style.position = "absolute"; el.setAttribute("aria-hidden", "true");
        el.innerHTML = pick("nw-wet", "0 0 0 0 .09 0 0 0 0 .17 0 0 0 0 .3 -7 0 7 0 -.75") + pick("nw-lamp", "0 0 0 0 1 0 0 0 0 .78 0 0 0 0 .45 5 2 -2 0 -4.2");
        document.body.append(el);
        nw = { all: document.createElement("canvas"), wet: document.createElement("canvas"), lamp: document.createElement("canvas") };
      }
      const src = ctx.canvas, W = src.width, H = src.height, w = Math.ceil(W / 4), h = Math.ceil(H / 4), lit = cam.scale >= 10;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const take = (k, f, W1, H1) => { const c = nw[k], g = c.getContext("2d"); if (c.width !== W1 || c.height !== H1) { c.width = W1; c.height = H1; } g.globalCompositeOperation = "copy"; g.filter = `url(#${f})`; g.drawImage(src, 0, 0, W1, H1); g.filter = "none"; };
      take("all", "nw-wet", W, H); // (apart, then laid on: a canvas's alpha counts before its filter, not after)
      if (lit) {
        take("wet", "nw-wet", w, h); take("lamp", "nw-lamp", w, h);
        const g = nw.lamp.getContext("2d");
        g.globalCompositeOperation = "lighter";
        for (const d of [2, 4, 8]) { g.globalAlpha = 0.55; g.drawImage(nw.lamp, 0, d); } // (each doubles the streak: 14 px down, fainter on)
        g.globalAlpha = 1; g.globalCompositeOperation = "destination-in"; g.drawImage(nw.wet, 0, 0);
      }
      ctx.globalAlpha = 0.9 * n;
      ctx.drawImage(nw.all, 0, 0);
      if (lit) { ctx.globalAlpha = 0.7 * n; ctx.globalCompositeOperation = "lighter"; ctx.imageSmoothingEnabled = true; ctx.drawImage(nw.lamp, 0, 0, W, H); }
      ctx.restore();
    },
  });
  app.motion?.register?.({
    id: "city-lights", z: 94.5, belowLabels: true, ambient: false,
    active: () => false,
    draw(ctx, cam) {
      const rpx = Rpx(cam), dn = app.daynight;
      if (!built || !on || !bldOn || !dn?.on || rpx < TINT_RPX) return;
      const v = cam.view(), now = dn.now(), [lo, la] = mapToLonLat(cam.x, cam.y), n = nightness(sunElevation(la, lo, now));
      if (n < 0.02) return;
      const c = cityIn(rpx), wa = worldAlpha(cam.scale), share = litShare((((now / 36e5 + 7) % 24) + 24) % 24);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const win = n * c * (0.35 + 0.65 * share);
      if (win > 0) built.houses(ctx, v, win * (1 - wa), true);
      if (win > 0 && wa > 0) { ctx.save(); offTiles(ctx, v); built.houses(ctx, v, win * wa, true); ctx.restore(); } // (the 2.5D world's own windows are its street tiles')
      const near = smoothstep((rpx - FP_RPX0) / (FP_RPX - FP_RPX0));
      const till = performance.now() + 6; let fresh = 0; // (new pictures: 6 ms of a frame, and always one: a slow screen used them up on drawing and asked for frames for ever)
      if (near > 0) for (const e of loaded()) {
        const b = e.box;
        if (!e.lamps.length || b[2] < v.x0 || b[0] > v.x1 || b[3] < v.y0 || b[1] > v.y1) continue;
        if (!e.lit) { if (!fresh++ || performance.now() < till) e.lit = paintLamps(e.lamps, b); else { app.requestDraw?.(); continue; } }
        ctx.globalAlpha = n * near * (0.55 + 0.45 * smoothstep((cam.scale - 30) / 40)); // (a street's lamps closer together on the screen: each fainter)
        ctx.drawImage(e.lit, b[0], b[1], b[2] - b[0], b[3] - b[1]);
      }
      ctx.restore();
    },
  });
  loaded.version = () => `${ver}|${builtV}`;
  app.motion?.register?.(namesLayer(app, loaded, () => on, (v) => built?.places(v) || []));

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
    gate, get bldDrawn() { return bldDrawn; }, get raised() { return raised; }, get bld() { return bldOn; }, set bld(v) { bldOn = !!v; ver++; app.requestDraw?.(); }, // (the footprints; off only for web/dev/squares2d.js's before/after)
    keepAt, showAt, edgeFade, SIM_RPX, FULL_RPX, SIZE,
    // how much a square's veil covers (x, y) at this zoom, 0..1: the hex roads under it are hidden by that much (the
    // ambient traffic on them steps aside, ext/street; the 2D probe's veiled test is this > 0.5)
    veiledAt: (x, y, Rpx) => { const va = gate.ok ? veilAlpha(Rpx) : 0; if (!va) return 0; let m = 0; for (const sc of scenes.values()) if (sc.state === 2) { const b = sc.box; if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) m = Math.max(m, va * edgeFade(sc, x, y)); } return m; } };
}
