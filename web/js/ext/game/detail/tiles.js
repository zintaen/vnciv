// C14 street detail (pure: no DOM, no three.js; node-tested by detail.test.mjs): the street tiles of
// web/data/game/streets.json (pipeline/build/game_streets.py: a mini scene per z12 tile, 800 m, in local metres from
// the tile's centre, frame = the country layer's map units × 200) read by range from their PMTiles archive, and each
// turned into its ground plan with the scenes' own code: the roads fitted between the mapped buildings and the ML
// footprints that clash dropped (world/streets.js fitScene), the clearance space (core/space.js), street furniture
// (world/place.js furniture) and trees from the country layer's land use, every one off carriageways, buildings and
// water. What the tile sends as context (its neighbours' buildings near the edge, roads and water beyond it) takes
// part in the fit and the checks, never in what is drawn.
import { fitScene } from "../world/streets.js";
import { noDecks } from "../world/bridges.js";
import { furniture, FURNITURE } from "../world/place.js";
import { createSpace, joined, polyGrid, widthOf, lanesOn, rowEdges } from "../../../core/space.js";
import { decodeRoads, DRIVEN, FLAGS } from "../../../core/roads.js";
import { buildGraph, roomsBy } from "../../../core/graph.js";
import { signalHeads, crossingSpots, freeSpots, linesBy, onlyBy, roadAt } from "../world/heads.js";
import { seenMarks } from "../world/lane_marks.js";
import { seenInTile } from "../world/road_surface.js";
import { rng, hashStr } from "../../../core/util.js";
import { check, thingProbe } from "../../../core/rules.js";
import { cutScene, measureRoads, trimRoads, isFront, loadStreet, streetsAt } from "../measured/frame.js";
import { lonLatToMap } from "../../../core/util.js";
import { trueWidths } from "../../../core/roadwidth.js";
import { E, url, configure as configureArchive, M_PER_UNIT, TILE_UNITS, getTile } from "./archive.js";
export { M_PER_UNIT, TILE_UNITS, loadManifest, archiveUrl, getTile, select, forget } from "./archive.js";
let rulesP = null;

/** Tests (or node tools) set {fetch, base, search, host} or {load(x, y) → tile json | null}. */
export function configure(o) { configureArchive(o); rulesP = coastP = null; }

/** → Promise<{infer, map}>: web/data/catalog/infer.json (the illustrative rules) and osm_map.json (archetype → stand-in
 *  shape), each null when absent (then the scenes' defaults: FURNITURE, the national roof picks, the 3 tree shapes). */
export function loadRules() {
  rulesP ??= Promise.all(["data/catalog/infer.json", "data/catalog/osm_map.json"].map((p) => (E().fetch ? E().fetch(url(p)).then((r) => (r.ok ? r.json() : null)) : Promise.resolve(null)).catch(() => null)))
    .then(([infer, map]) => ({ infer, map, groups: standInGroups(map) }));
  return rulesP;
}
/** The islands in the sea that reach into tile x, y, as rings in its metres: OpenStreetMap's outlines that the 2D map draws (web/data/islands2d.json).
 *  The archive's tiles have the shores of rivers and lakes alone: of Song Tử Tây's own ground a part was sea, one swam there. [] when they cannot be read. */
let coastP = null;
export async function coastIn(x, y, H = 400) {
  coastP ??= E().fetch(url("data/islands2d.json")).then((r) => { if (!r.ok) throw new Error(`islands2d.json: HTTP ${r.status}`); return r.json(); }).then((d) => d.islands.map(({ p }) => {
    const r = new Float32Array(p.length), b = [Infinity, Infinity, -Infinity, -Infinity]; let u = 0, v = 0;
    for (let i = 0; i < p.length; i += 2) { r[i] = (u += p[i]) / d.q; r[i + 1] = (v += p[i + 1]) / d.q; b[0] = Math.min(b[0], r[i]); b[1] = Math.min(b[1], r[i + 1]); b[2] = Math.max(b[2], r[i]); b[3] = Math.max(b[3], r[i + 1]); }
    return { r, b };
  })).catch((e) => { coastP = null; console.warn("game: islands' outlines", e); return []; });
  const cx = (x + 0.5) * TILE_UNITS, cy = (y + 0.5) * TILE_UNITS, h = TILE_UNITS / 2;
  return ownRings((await coastP).filter(({ b }) => b[0] < cx + h && b[2] > cx - h && b[1] < cy + h && b[3] > cy - h).map(({ r }) => Array.from(r, (c, i) => (i % 2 ? cy - c : c - cx) * M_PER_UNIT)), H);
}
const SI = new Map();
/** The stand-in a catalog archetype is drawn with (osm_map.json stand_in: the longest id prefix) → {shape, group?, h?} | null. */
export function standIn(map, id, table = "shapes") {
  const k = `${table}|${id}`;
  if (SI.has(k)) return SI.get(k);
  const T = map?.stand_in?.[table] || {};
  let best = null;
  for (const p in T) if (id.startsWith(p) && (!best || p.length > best.length)) best = p;
  const v = best ? T[best] : null;
  SI.set(k, v);
  return v;
}
const EMERGENCY_TREE = ["broad", "tall", "round"];
const EMERGENCY_SMALL = ["bench", "bin", "hydrant", "bollard", "sign", "shopfront", "kiosk", "shrine", "stop", "gate", "box_grey"];
const NON_SMALL = /^(prop\.power\.tower|prop\.street\.(traffic_light|bus_shelter|water_tank|antenna))/;
const SG = new WeakMap();
/** Catalog-driven stand-in shape groups from osm_map.json (`stand_in.shapes`), with minimal emergency fallback if fetch fails. */
export function standInGroups(map) {
  if (map && SG.has(map)) return SG.get(map);
  const shapes = map?.stand_in?.shapes;
  if (!shapes) return { treeList: EMERGENCY_TREE, trees: new Set(EMERGENCY_TREE), small: new Set(EMERGENCY_SMALL) };
  const trees = new Set(), small = new Set();
  for (const [prefix, entry] of Object.entries(shapes)) {
    if (!entry?.shape) continue;
    if (entry.group === "trees") trees.add(entry.shape);
    else if (entry.small || (!entry.group && !NON_SMALL.test(prefix))) small.add(entry.shape);
  }
  const pref = EMERGENCY_TREE.filter((s) => trees.has(s));
  const treeList = [...new Set([...pref, ...trees])];
  const out = { treeList: treeList.length ? treeList : EMERGENCY_TREE, trees, small };
  SG.set(map, out);
  return out;
}

/** The scene square seen from a tile: hole {r? (how far out it has houses: stream.js builtTo), h (the square's half, m), m: [a, b, c, d, e, f] (tile metres → scene
 *  metres: sx = a x + b y + e, sy = c x + d y + f), ends?: [[sx, sy, cls, w?]] (the scene's road ends on its edge, w its drawn width)} →
 *  {h, f(x, y), g(sx, sy) (the inverse), inside(x, y), housed(x, y) (the scene's houses stand there), ends}. */
export function holeOf(hole) {
  if (!hole) return null;
  const [a, b, c, d, e, f] = hole.m, det = a * d - b * c, h = hole.h;
  const F = (x, y) => [a * x + b * y + e, c * x + d * y + f];
  const G = (X, Y) => { const u = X - e, v = Y - f; return [(d * u - b * v) / det, (-c * u + a * v) / det]; };
  return { h, housed: (x, y) => { const [X, Y] = F(x, y); return Math.abs(X) < h && Math.abs(Y) < h && !(hole.r && Math.hypot(X, Y) > hole.r + 8); }, f: F, g: G, ends: hole.ends || [], inside: (x, y) => { const [X, Y] = F(x, y); return Math.abs(X) < h && Math.abs(Y) < h; } };
}

/** Liang–Barsky: rows [cls, x0, y0, …] (their w / room kept) → the pieces inside the box [x0, y0, x1, y1] and outside
 *  the hole (holeOf: the scene square, turned by the grid convergence: a segment's parameter is the same in both
 *  frames). Pieces ending on the square's edge within STITCH m of a scene road end of their class are moved onto it,
 *  so the two meet exactly, at the square's width there when the end carries one (stitch: {n, max} m moved). */
export const STITCH = 6;
/** Row r, which begins (i = 1) or ends on the square's edge, runs on straight and at its width for half that and 3 m of pavement: it takes from the next pieces what it is short of. The cut leaves pieces of a
 *  hand's length there, and the round join at the end of one lay as a band of pavement across the square's carriageway. Not past a junction, nor into a row of `keep`. */
function hold(rows, r, i, keep) {
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), pts = (q, back) => { const P = []; for (let k = 1; k + 1 < q.length; k += 2) P.push([q[k], q[k + 1]]); return back ? P.reverse() : P; }, put = (q, P, back) => { q.length = 1; q.push(...(back ? P.reverse() : P).flat()); };
  const P = pts(r, i !== 1), e = P[0], need = r.w / 2 + 3, on = (Q) => { // (Q's way on from the first place `need` m from e: null, it never comes so far)
    for (let k = 1; k < Q.length; k++) if (far(e, Q[k]) >= need) { let a = Q[k - 1], b = Q[k]; if (far(e, b) < need + 0.5) return Q.slice(k); for (let n = 0; n < 20; n++) { const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (far(e, m) < need) a = m; else b = m; } return [b, ...Q.slice(k)]; }
    return null; };
  const own = on(P); if (own) return put(r, [e, ...own], i !== 1);
  for (let p = P.at(-1); ;) {
    const at = rows.filter((q) => q !== r && pts(q).some((b) => far(b, p) < 0.01)), n = at[0], back = n && far([n[1], n[2]], p) >= 0.01, N = n && pts(n, back); if (at.length !== 1 || n[0] !== r[0] || keep.has(n) || far(N[0], p) >= 0.01) return put(r, [e, p], i !== 1); // (its end, or a junction)
    const rest = on(N); if (!rest || rest.length < 2) rows.splice(rows.indexOf(n), 1); else put(n, rest, back); if (rest) return put(r, [e, rest[0]], i !== 1); p = N.at(-1);
  }
}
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
      if (!cur) { cur = [row[0], x, y]; if (row.w != null) cur.w = row.w; if (row.room != null) cur.room = row.room; if (row.ln) cur.ln = row.ln; if (row.soft) cur.soft = true; if (row.top) cur.top = row.top; if (row.cut) cur.cut = row.cut; return; }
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
      if (H.ends[k][3] > 0) { r.w = H.ends[k][3]; hold(out, r, i, new Set(pairs.map((q) => q[1]))); } // (and its width: the square's drawn one, as far as its pavement reaches)
      stitch.n++; stitch.max = Math.max(stitch.max, dd);
    }
  }
  return out;
}

const mid = (r) => { let x = 0, y = 0, n = 0; for (let i = 2; i + 1 < r.length; i += 2) { x += r[i]; y += r[i + 1]; n++; } return [x / n, y / n]; };

// trees per 100 m cell by the country layer's land-use class (country.js TREES_PER_CELL: procedural decoration, not
// data); here only where the ground plan leaves room (≥ 1.5 m off a carriageway and a track, out of buildings, 2 m off water)
export const TREES = { 2: 0.15, 3: 0.5, 4: 26, 5: 5, 6: 0.3, 7: 0.6, 8: 0.2, 11: 0.4, 12: 26, 15: 0.2 }; // (a hectare; a forest's crowns nearly close: from above it was one, the far picture's 70, and thinned out to a park as the street's square came in)
// divworld: the regional life's slots per 100 m cell by land-use class ([how many tries, radius m]: crop plots, forest
// stands, ponds, herds; illustrative density): placed here with the tile's own checks, their kinds picked by the
// catalog at draw time (countrydraw.js streetLife: the country layer's stand and life rules, the region, month, stage)
export const LIFE = { 2: [8, 8], 3: [6, 6], 4: [12, 8], 5: [6, 6], 6: [5, 6], 9: [3, 6], 11: [6, 6], 12: [8, 6], 13: [4, 6], 15: [3, 5] };
const h01 = (a, b, c) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(c + 0x165667b1, 0x27d4eb2f); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h ^= h >>> 13; return (h >>> 0) / 4294967296; };

/**
 * A tile's ground plan: T (the tile JSON), opts {hole (holeOf's input: the scene square shown now, the diorama draws
 * there; its road ends on the edge, which the tile's roads meet), clsAt(x, y) → land-use class at local metres (the country layer's z9 grid) or null}.
 * → {T, half, roads (the fitted pieces drawn: inside the tile, outside the hole), buildings, ms (the footprints
 * drawn), space (core/space over everything the tile knows: the checks), furniture {trees, poles, lamps}, trees
 * [[x, y, kind 0 broadleaf | 1 tall | 2 round]], look (the tile's look rows), core (its road graph doc), stats}.
 */
// In a town the streets are lined with the shade trees its parks service plants, not with the village's palms, bamboo and
// banyans (countrylife.js treeAt); one kind along a stretch, with a stray one here and there. Illustrative.
const STREET_TREES = { north: ["tree_sau", "tree_bang", "tree_bang_lang", "tree_phuong"], south: ["tree_dau", "tree_sao", "tree_me", "tree_bang_lang", "tree_phuong"] };
export function streetTree(region, x, y) {
  const L = STREET_TREES[/^(red_river|north)/.test(region || "") ? "north" : "south"], r = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const near = r(Math.floor(x / 160), Math.floor(y / 160)), stray = r(x, y);
  return `flora.tree.${L[Math.floor((stray < 0.12 ? stray / 0.12 : near) * L.length)]}`;
}
/** A tile's water or land rings (flat [x, y, …]) cut to its own square [-H, H]² (Sutherland-Hodgman). The archive keeps
 *  each tile's rings to its 40 m pad, and a coastal tile's sea there can fall on its neighbour's land (the side of a coast
 *  that leaves the pad box): each tile answers for its own square only, so two tiles never disagree on a shore (trees
 *  planted in a neighbour's water, the validator's street blocks). */
export function ownRings(rings, H) {
  const out = [];
  for (const r of rings || []) {
    let P = [];
    for (let i = 0; i + 1 < r.length; i += 2) P.push([r[i], r[i + 1]]);
    for (const [ax, sg] of [[0, 1], [0, -1], [1, 1], [1, -1]]) {
      const inn = (p) => sg * p[ax] <= H, Q = [];
      for (let i = 0; i < P.length; i++) {
        const c = P[i], p = P[(i + P.length - 1) % P.length];
        if (inn(c) !== inn(p)) { const t = (sg * H - p[ax]) / (c[ax] - p[ax]); Q.push([p[0] + t * (c[0] - p[0]), p[1] + t * (c[1] - p[1])]); }
        if (inn(c)) Q.push(c);
      }
      P = Q;
      if (P.length < 3) break;
    }
    if (P.length >= 3) out.push(P.flat());
  }
  return out;
}

/** What each road row wears where nothing was measured → Map(row → {soft: no footway but a verge, top: 1 concrete | 2 earth or gravel
 *  (0 asphalt), w?: its width}). A footway only where OpenStreetMap says so or in a town: a through road with houses along it, a small
 *  street in a dense quarter. A road out of town is narrower than the same class in it, a lane there of concrete. Illustrative but for the tags. */
const OUT_W = { 2: 8, 3: 6, 4: 3.5 }; // m
export function sides(C, settle, edges) {
  const out = new Map(), g = polyGrid([...(C.buildings || []), ...(C.buildings_ms || [])], 2);
  for (const row of C.roads || []) {
    const c = row[0], fl = edges?.get(row)?.flags || 0; if (c > 4 && c !== 6) continue;
    let n = 0, near = 0;
    if (settle && settle !== "rural" && c <= 3) for (let i = 1; i + 3 < row.length; i += 2) for (let k = 0, m = Math.max(1, Math.round(Math.hypot(row[i + 2] - row[i], row[i + 3] - row[i + 1]) / 20)); k < m; k++) { const f = (k + 0.5) / m; n++; if (g.touch(row[i] + (row[i + 2] - row[i]) * f, row[i + 1] + (row[i + 3] - row[i + 1]) * f, 25)) near++; }
    const town = !settle || (c <= 3 ? n && near / n >= 0.3 : settle === "city"), soft = fl & FLAGS.walk ? false : fl & FLAGS.no_walk ? true : !town;
    out.set(row, { soft, top: fl & FLAGS.unpaved ? 2 : fl & FLAGS.concrete || (soft && c >= 4) ? 1 : 0, w: soft && !town ? OUT_W[c] : undefined });
  }
  return out;
}

/** The measured streets that reach into tile T cut into its raw content (roads, houses, traffic graph), so that all that is planned from
 *  it keeps clear of them: the one place where a measured street takes the place of a tile's own. Those in the scene square are the scene's. */
export async function cutStreets(T, hole = null) {
  const at = (lon, lat) => { const [x, y] = lonLatToMap(lon, lat); return [(x - T.map.x) * M_PER_UNIT, (T.map.y - y) * M_PER_UNIT]; }, base = url("data/game/measured/"), H = T.half_m + 60, h = holeOf(hole);
  const names = await streetsAt((lon, lat, r) => { const [x, y] = at(lon, lat); return Math.abs(x) < H + r && Math.abs(y) < H + r && !h?.inside(x, y); }, base); if (!names.length) return T;
  const docs = await Promise.all(names.map((n) => loadStreet(n, base))), origin = { at }, core = T.core?.ways ? measureRoads({ ...T.core, origin }, docs) : T.core;
  return { ...cutScene({ ...T, origin, coreRoads: { doc: core } }, docs), core: core && { ...core, origin: T.core.origin }, origin: undefined, coreRoads: undefined, uncut: T };
}

export function plan(T, { hole: hole0 = null, clsAt = null, rules = null } = {}) {
  trueWidths(T); const hole = holeOf(hole0), inBox = (_, x, y) => !!hole && hole.inside(x, y), stitch = { n: 0, max: 0 };
  const M = T.measured, raw = T.uncut || T, rawMs = raw.buildings_ms || [], H = T.half_m, ms0 = T.buildings_ms || [], [nb, nm] = T.ctx || [(raw.buildings || []).length, rawMs.length];
  // the ML footprints in one order on every tile (by their first vertex in the shared frame): two tiles weigh a clash
  // between one's own and the other's the same way, so never both are kept
  const gx = (T.map?.x || 0) * M_PER_UNIT, gy = -(T.map?.y || 0) * M_PER_UNIT, gk = (r) => Math.round((r[3] + gy) * 10) * 1e9 + Math.round((r[2] + gx) * 10);
  // (what the archive says of a row by its number: put on the raw row, and on what a measured street cut out of it)
  const from = (r) => { while (r.src) r = r.src; return r.of ?? r; };
  for (const [k, L, js] of [["gone", rawMs, T.unseen_ms], ["posts", rawMs, T.posts_ms], ["posts", raw.buildings || [], T.posts]]) for (const j of js || []) if (L[j]) L[j][k] = true; // (over the water: pipeline/build/shore_houses.py)
  if (raw !== T) for (const r of [...ms0, ...(T.buildings || [])]) { const f = from(r); if (f !== r) for (const k of ["gone", "posts"]) if (f[k]) r[k] = true; }
  const C = { half_m: H, roads: T.roads || [], buildings: T.buildings || [], buildings_ms: ms0.slice().sort((a, b) => gk(a) - gk(b)), water: T.water || [], land: T.land || [], holes: true, rivers: T.rivers || [], rail: T.rail || [], measured: M };
  // lanes for the markings (geom.js markings) from the tile's own core edges; the widths stay the class's: a road's
  // context copy in the next tile has no edge there (or differs at the ±440 m slice midpoint), and both tiles must fit it alike
  let edges = null, core = null;
  if (T.core?.ways) try { core = decodeRoads(T.core); edges = rowEdges(C.roads, core.edges); } catch { /* an older tile: class rules */ }
  // (T.way, pipeline road_room.widths: each road's side, top and width, decided once for the whole of it; an older tile: as this tile sees it)
  C.side = T.way ? new Map(C.roads.map((r, i) => [r, T.way[i]]).filter(([, w]) => w >= 0).map(([r, w]) => [r, { soft: !!(w & 1), top: (w >> 1) & 3, w: w >> 3 ? (w >> 3) / 10 : undefined, once: true }])) : sides(C, T.settlement, edges);
  C.buildings = noDecks(C); const fit = fitScene(C);
  C.buildings.forEach((r, i) => { if (r.posts && fit.buildings[i]) fit.buildings[i].posts = true; });
  // (the fit keeps the pad's water: a footprint across the tile's edge into a neighbour's lake; what the tile plants and
  // draws is its own square's: ownRings)
  C.water = ownRings(C.water, H); C.land = ownRings(C.land, H);
  if (fit.rail) C.rail = fit.rail;
  const keptMs = new Set(fit.buildings_ms.map(from)), own = new Set([...rawMs.slice(0, nm), ...(raw.buildings || []).slice(0, nb)]); // (a cut footprint's parts are its row's: world/streets.js keepMs)
  const spaceMs = [...fit.buildings_ms, ...ms0.filter((r) => !own.has(from(r)) && !keptMs.has(from(r)))];
  const space = createSpace({ ...C, buildings: fit.buildings, buildings_ms: spaceMs }, { roads: fit.roads });
  const keep = (r) => { const [x, y] = mid(r); return Math.abs(x) <= H && Math.abs(y) <= H && !hole?.housed(x, y); };
  const buildings = fit.buildings.filter((r, i) => own.has(from(C.buildings[i])) && keep(r)), seen = (r) => r.every((v, i) => i < 2 || Math.abs(v) <= H + 40); // (the tile's streets are known 40 m past its edge: a part cut there may lie in one)
  const ms = fit.buildings_ms.filter((r) => own.has(from(r)) && keep(from(r)) && (!r.src || seen(r)));
  for (const r of fit.roads) if (r[0] <= 3) r.ln = lanesOn(edges?.get(r.src), r[0], widthOf(r), rules?.infer?.lanes || undefined);
  const box = [-H, -H, H, H], roads = clipRows(fit.roads, box, hole, stitch);
  const seed = hashStr(`st:${T.z}/${T.x}/${T.y}`);
  const IF = rules?.infer, MAP = rules?.map, FU = IF?.furniture || FURNITURE;
  const fu = furniture({ half_m: H, measured: M }, roads, space, rng(seed), FU), out = (p) => !inBox(hole, p[0], p[1]);
  // measured things (the full-tag store: game_streets.py things) first; a measured one of a family within near_m of an
  // illustrative one of that family replaces it (catalog/infer.json furniture)
  const things = { pts: [], lines: [] }, nature = { measured: 0, modelled: 0, illustrative: 0 }, used = {}, dropped = {};
  // a tree without a mapped species: no archetype here; the draw picks the region's catalog tree (countrydraw.js
  // streetTrees: the country layer's rule) and falls back to the catalog's stand-in tree shape list
  const treeList = (rules?.groups || standInGroups(MAP)).treeList;
  const tree = (x, y, k) => [treeList[k % treeList.length], null];
  const near = { trees: new Map(), poles: new Map(), lamps: new Map() }, cell = (x, y) => `${Math.floor(x / 20)},${Math.floor(y / 20)}`;
  const mark = (g, x, y) => { const m = near[g]; if (!m) return; const c = cell(x, y); (m.get(c) || m.set(c, []).get(c)).push(x, y); };
  const isNear = (g, x, y, d) => { const m = near[g]; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const l = m.get(`${Math.floor(x / 20) + i},${Math.floor(y / 20) + j}`); if (l) for (let k = 0; k < l.length; k += 2) if (Math.hypot(l[k] - x, l[k + 1] - y) < d) return true; } return false; };
  const yawOf = (hd) => Math.atan2(Math.cos(hd), -Math.sin(hd)); // (a stand-in faces +z: turn it to face heading hd)
  const TH = T.things;
  if (TH && MAP) {
    for (const [a, x, y, hd, n] of TH.pts) {
      if (Math.abs(x) > H || Math.abs(y) > H || inBox(hole, x, y)) continue;
      const id = a >= 0 ? TH.arch[a] : null, si = id ? standIn(MAP, id) : { shape: null, group: "trees" };
      if (!si || id === "prop.street.traffic_light" || /^prop\.sign\.(?!frame)/.test(id || "")) continue; // (the lights: one per approach of the junction, systems/signals.js; the road signs: with their faces, world/signs.js, an unknown one not at all)
      let shape = si.shape, sp = id;
      if (!id) [shape, sp] = tree(x, y, 0);
      things.pts.push([shape, x, y, yawOf(hd), n === 2 ? "modelled" : "measured", sp]); // (n 1: the species the region's; n 2: Mapillary's)
      nature[n === 2 ? "modelled" : "measured"]++;
      if (n === 1) used["species.region"] = (used["species.region"] || 0) + 1;
      mark(si.group, x, y);
    }
    for (const [a, n, ...xy] of TH.lines) {
      const id = a >= 0 ? TH.arch[a] : "flora.tree.", si = standIn(MAP, id, "lines");
      if (!si) continue;
      if (si.shape === "row") { // a tree row: a tree every 7 m along it (positions illustrative, the row measured)
        for (let i = 0; i + 3 < xy.length; i += 2) {
          const L = Math.hypot(xy[i + 2] - xy[i], xy[i + 3] - xy[i + 1]);
          for (let d = 0; d < L; d += 7) {
            const x = xy[i] + ((xy[i + 2] - xy[i]) * d) / L, y = xy[i + 1] + ((xy[i + 3] - xy[i + 1]) * d) / L;
            if (inBox(hole, x, y)) continue;
            const [shape, sp] = a >= 0 ? [standIn(MAP, id)?.shape || treeList[0], id] : tree(x, y, 0);
            things.pts.push([shape, x, y, 0, "measured", sp]); nature.measured++; mark("trees", x, y);
          }
        }
        continue;
      }
      if (xy.length >= 4 && !inBox(hole, xy[0], xy[1])) { things.lines.push([si.shape, si.h, xy]); nature.measured++; }
    }
  }
  const nearM = (g) => FU[g]?.near_m || 0;
  const fill = (g, list) => list.filter((p) => out(p) && !(nearM(g) && isNear(g, p[0], p[1], nearM(g))));
  const fur = { trees: fill("trees", fu.trees), poles: fill("poles", fu.poles), lamps: fill("lamps", fu.lamps) };
  for (const [x, y, k] of fur.trees) { const [shape, sp] = tree(x, y, k); things.pts.push([shape, x, y, x * 7.1 + y, "illustrative", sp]); }
  for (const [x, y, hd] of fur.poles) things.pts.push(["pole", x, y, hd - Math.PI / 2, "illustrative", "prop.street.pole_transformer"]);
  for (const [x, y, hd, sd] of fur.lamps) things.pts.push(["lamp", x, y, Math.atan2(-Math.sin(hd) * sd, -Math.cos(hd) * sd), "illustrative", "prop.street.street_lamp"]);
  nature.illustrative += fur.trees.length + fur.poles.length + fur.lamps.length;
  for (const [g, r] of [["trees", "f.street_trees"], ["poles", "f.poles"], ["lamps", "f.lamps"]]) if (fur[g].length) used[r] = (used[r] || 0) + fur[g].length;
  const roofs = IF?.roof ? { ...IF.roof.default, ...(IF.roof[T.region] || {}) } : null;
  const trees = [], life = [], coast = ownRings(T.coast, H), isles = C.land.concat(coast), isle = isles.length ? polyGrid(isles) : null;
  /** The land class nearest to a place that the country takes for water: that of an island's own dry part, or of the bank beside it. */
  const isleCls = (x, y) => { let c = null, d = Infinity; for (let v = 50 - H; v < H; v += 100) for (let u = 50 - H; u < H; u += 100) { const q = clsAt(u, v), m = Math.hypot(u - x, v - y); if (q > 1 && m < d) { d = m; c = q; } } return c; };
  if (clsAt) for (let j = 0; j < (2 * H) / 100; j++) for (let i = 0; i < (2 * H) / 100; i++) {
    const x0 = -H + i * 100, y0 = H - (j + 1) * 100, own = clsAt(x0 + 50, y0 + 50), over = isle && own <= 1, c = over ? isleCls(x0 + 50, y0 + 50) : own, d = TREES[c] || 0; // (over: what stands of an island in a cell the country takes for water)
    if (!d) continue;
    const n = Math.floor(d) + (h01(T.x * 8 + i, T.y * 8 + j, 1) < d % 1 ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const x = x0 + h01(i, j, k * 2 + seed) * 100, y = y0 + h01(j, i, k * 2 + 1 + seed) * 100;
      // (by the seam more room from a road: the next tile fits its copy of the road its own way)
      if ((over && isle.inside(x, y) < 0) || inBox(hole, x, y) || space.clear(x, y) < (Math.max(Math.abs(x), Math.abs(y)) > H - 10 ? 4 : 1.5) || space.hit(x, y, 1.5) || space.rail(x, y) < 1.5 || !space.dry(x, y, 2.5)) continue; // (off the water all round: a shore one tile clips a little differently from the next)
      trees.push([x, y, c === 4 || c === 12 ? 2 : k % 3 === 0 ? 1 : 0]);
    }
    const L = LIFE[c];
    if (L) for (let k = 0, n = L[0]; k < n; k++) { // (the regional life's slots: clear of everything by their radius)
      const r = L[1], x = x0 + r + h01(i, j, k * 2 + 77 + seed) * (100 - 2 * r), y = y0 + r + h01(j, i, k * 2 + 78 + seed) * (100 - 2 * r);
      if ((over && isle.inside(x, y) < 0) || Math.max(Math.abs(x), Math.abs(y)) > H - r - 30 || inBox(hole, x, y) || space.clear(x, y) < r + 3.5 || space.hit(x, y, r + 1) || space.rail(x, y) < r + 3 || !space.dry(x, y, r + 2)) continue;
      life.push(x, y, c, k, r); // (flat: x, y, class, slot, radius per slot)
    }
  }
  // the junction furniture, as the squares have it (world/heads.js, world/spots.js): the lights per approach of a signalled
  // junction (their controller's phase: the graph the tile's sim drives, origin `at` in the shared frame, so a neighbour
  // gives a junction the same phases), the zebras (mapped crossings, those in photos, inferred on signalled approaches); each tile its own
  // (in its square, outside the hole: the square has its own). The signs and plates: detail/draw.js tileSigns.
  const mine = (x, y) => Math.abs(x) <= H && Math.abs(y) <= H && !inBox(hole, x, y) && !M?.inside(x, y, 2);
  let heads = [], zebras = [], free = [], laneMarks = null, traffic = T.core || null;
  if (core) {
    const own = decodeRoads(T.core, DRIVEN), g = buildGraph([], { core: own, at: [gx, gy] });
    heads = signalHeads(g, { keep: (n) => mine(g.nodes[n].x, g.nodes[n].y), clear: (x, y) => space.clear(x, y) }).map(({ x, y, h, sx, sy, off, ax }) => ({ x, y, h, sx, sy, off, ax }));
    zebras = crossingSpots(g, { keep: mine, road: roadAt(space.road), seen: (T.seen || []).filter((q) => q[0] === 2).map((q) => [q[1], q[2]]), photos: (T.seen || []).map((q) => [q[1], q[2]]), rule: IF?.zebra || undefined });
    laneMarks = seenMarks((T.seen || []).filter((q) => mine(q[1], q[2])), space.road, (r) => lanesOn(edges?.get(r.src), r[0], widthOf(r), rules?.infer?.lanes || undefined), zebras);
    free = freeSpots(g, zebras, { keep: mine, road: roadAt(space.road) });
    // (the traffic's lanes and turns keep off the houses, and it stops at the lines painted here, as in the squares: tools/lane_room.mjs)
    traffic = { ...T.core, ...roomsBy(core, fit.buildings.concat(fit.buildings_ms)), lines: linesBy(g, own, zebras, laneMarks.stops), only: onlyBy(g, own, laneMarks.arrows) };
    if (zebras.some((z) => z.src === "inferred")) used[IF?.zebra?.rule || "z.signal_approach"] = zebras.filter((z) => z.src === "inferred").length;
  }
  for (const [x, y, k] of trees) things.pts.push([treeList[k % treeList.length], x, y, x * 7.1 + y, "illustrative", null]);
  nature.illustrative += trees.length;
  if (trees.length) used["f.landuse_trees"] = trees.length;
  // core/rules.js has the last word (the validator's probe)
  if (M) things.pts = things.pts.filter((t) => !M.inside(t[1], t[2], treeList.includes(t[0]) ? 12 : 1)); // (a measured street has its own; no tree 12 m round it that its photos do not show)
  things.pts = things.pts.filter((t) => { if (!check(thingProbe(t, space)).length) return true; dropped[t[0]] = (dropped[t[0]] || 0) + 1; nature[t[4]]--; return false; });
  for (const r of [...buildings, ...ms]) if (r[1] >= 10) { const id = T.infer?.[r[1] - 10]; if (id) used[id] = (used[id] || 0) + 1; }
  // (the measured streets: which, and how deep the house behind each front is where that front lies in this tile)
  const streets = M?.streets.map((st) => ({ name: st.doc.file, depth: (st.doc.fronts || []).map((q) => { const [x, y] = st.f.at((q.a0 + q.a1) / 2, q.o ?? 0); return Math.abs(x) <= H && Math.abs(y) <= H ? q.depth ?? 0 : null; }) })) || [];
  return { T, streets, drawn: M ? trimRoads(roads, M) : null, marked: joined(M ? trimRoads(roads, M, true) : roads), half: H, water: C.water, land: C.land, coast, roads, buildings, ms, space, heads, zebras, free, laneMarks, fitted: fit.roads, all: fit.buildings.concat(fit.buildings_ms), furniture: fur, trees, life: Float32Array.from(life), things, roofs, look: T.look || null, core: traffic,
    stitch, stats: { nature, rules: used, dropped, roads: roads.length, km: roads.reduce((s, r) => { let L = 0; for (let i = 1; i + 3 < r.length; i += 2) L += Math.hypot(r[i + 2] - r[i], r[i + 3] - r[i + 1]); return s + L / 1000; }, 0), buildings: buildings.length, ms: ms.length, trees: trees.length + fur.trees.length, poles: fur.poles.length, lamps: fur.lamps.length, lights: heads.length,
      zebras: { osm: zebras.filter((z) => z.src === "osm").length, seen: zebras.filter((z) => z.src === "seen").length, inferred: zebras.filter((z) => z.src === "inferred").length } } };
}

/** Width (m) a fitted piece is drawn at (core/space.js widthOf: the fitted w, else the class width). */
export { widthOf, isFront };
/** A core doc through f(x, y) → [x, y] (a tile's graph in the frame the player drives in); a number pair = a shift. */
export function shiftDoc(doc, f, dy) {
  if (typeof f === "number") { const dx = f; f = (x, y) => [x + dx, y + dy]; }
  const r = (v) => Math.round(v * 10) / 10, nodes = doc.nodes.slice(), edges = doc.edges.map((e) => e.slice());
  for (let i = 0; i + 1 < nodes.length; i += 2) { const [x, y] = f(nodes[i], nodes[i + 1]); nodes[i] = r(x); nodes[i + 1] = r(y); }
  for (const e of edges) for (let i = 3; i + 1 < e.length; i += 2) { const [x, y] = f(e[i], e[i + 1]); e[i] = r(x); e[i + 1] = r(y); }
  return { ...doc, nodes, edges, signs: [], plates: [] };
}

/** A plan as a worker posts it (structured clone keeps no array properties: the pieces' widths go apart). */
const softOf = (r) => (r.soft ? 1 : 0) + 2 * (r.top || 0), soften = (r, q = 0) => { if (q & 1) r.soft = true; if (q >> 1) r.top = q >> 1; };
const apart = (rows) => rows && { rows, w: rows.map((r) => r.w ?? null), ln: rows.map((r) => r.ln ?? r.src?.ln ?? null), lead: rows.map((r) => r.lead ?? null), ws: rows.map((r) => r.ws ?? null), soft: rows.map(softOf) };
const whole = (o) => o && o.rows.map((r, i) => { if (o.w[i] != null) r.w = o.w[i]; if (o.ln[i]) r.ln = o.ln[i]; if (o.lead[i] != null) r.lead = o.lead[i]; if (o.ws?.[i]) r.ws = o.ws[i]; soften(r, o.soft?.[i]); return r; });
/** The outlines of what is never to be broken in raw tile T (its `kept`: numbers of its own rows, and grounds), its own metres; null: it has no such list. */
export const keptOf = ({ kept: K, buildings, buildings_ms }) => K ? [[buildings, K.b], [buildings_ms, K.ms]].flatMap(([rows, js]) => (js || []).map((j) => rows?.[j]?.slice(2)).filter((r) => r?.length >= 6)).concat(K.ground || []) : null;
export function packPlan(p) {
  return { streets: p.streets, drawn: apart(p.drawn), marked: apart(p.marked), T: { z: p.T.z, x: p.T.x, y: p.T.y, half_m: p.T.half_m, map: p.T.map, region: p.T.region, province: p.T.province, settlement: p.T.settlement, cover: p.T.cover, paths: p.T.paths, kept: keptOf(p.T.uncut || p.T) }, half: p.half, roads: p.roads, w: p.roads.map((r) => r.w ?? null), ln: p.roads.map((r) => r.ln ?? null), soft: p.roads.map(softOf),
    buildings: p.buildings, ms: p.ms, water: p.water || [], land: p.land || [], coast: p.coast || [], rivers: p.T.rivers || [], all: p.all, furniture: p.furniture, trees: p.trees, life: p.life, things: p.things, roofs: p.roofs, look: p.look, core: p.core, stats: p.stats, stitch: p.stitch,
    heads: p.heads, zebras: p.zebras, free: p.free, laneMarks: p.laneMarks, seen: p.T.seen };
}
/** One tile planned from a message {x, y, hole, cls (land-use classes of its 100 m cells, rows from the north)}
 *  → packPlan(…) or null (no tile there): the worker's job, or the main thread's when there is no worker. */
export async function planTile(m) {
  const T0 = trueWidths(await getTile(m.x, m.y));
  if (!T0) return null;
  if (m.raw) return { cover: T0.cover || [], near: (T0.buildings || []).concat(T0.buildings_ms || []), paths: T0.paths, water: ownRings(T0.water || [], T0.half_m), land: ownRings(T0.land || [], T0.half_m), rivers: T0.rivers || [] }; // (what its ground is painted from: draw.js floor)
  const [T1, rules, seen, coast] = await Promise.all([m.streets ? cutStreets(T0, m.hole) : T0, loadRules(), seenInTile(T0), m.cls?.some((c) => !c) ? coastIn(m.x, m.y, T0.half_m) : []]), T = { ...T1, seen, coast };
  const H = T.half_m, N = (2 * H) / 100, cls = m.cls;
  return packPlan(plan(T, { hole: m.hole, rules, clsAt: cls ? (x, y) => cls[Math.floor((H - y) / 100) * N + Math.floor((x + H) / 100)] ?? null : null }));
}
/** packPlan's inverse (no space: hitGrid makes the collision grid when it is first asked). */
export function unpackPlan(o) { o.drawn = whole(o.drawn) || o.roads; o.marked = whole(o.marked) || o.roads; o.roads.forEach((r, i) => { if (o.w[i] != null) r.w = o.w[i]; if (o.ln?.[i]) r.ln = o.ln[i]; soften(r, o.soft?.[i]); }); return o; }
