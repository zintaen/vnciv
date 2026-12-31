// C14 street detail (pure: no DOM, no three.js; node-tested by detail.test.mjs): the street tiles of
// web/data/game/streets.json (pipeline/build/game_streets.py: a mini scene per z12 tile, 800 m, in local metres from
// the tile's centre, frame = the country layer's map units × 200) read by range from their PMTiles archive, and each
// turned into its ground plan with the scenes' own code: the roads fitted between the mapped buildings and the ML
// footprints that clash dropped (world/streets.js fitScene), the clearance space (core/space.js), street furniture
// (world/place.js furniture) and trees from the country layer's land use, every one off carriageways, buildings and
// water. What the tile sends as context (its neighbours' buildings near the edge, roads and water beyond it) takes
// part in the fit and the checks, never in what is drawn.
import { fitScene } from "../world/streets.js";
import { noDecks, noTollRoofs } from "../world/bridges.js";
import { BANK, furniture, FURNITURE, TREES } from "../world/place.js";
import { wander, woodEdge } from "../woodedge.js";
import { segGrid, ringArea, createSpace, joined, polyGrid, sideBridges, widthOf, lanesOn, rowEdges } from "../../../core/space.js";
import { fences, fenceGrid } from "./fences.js";
import { decodeRoads, DRIVEN, FLAGS } from "../../../core/roads.js";
import { buildGraph, cutNarrow, roomsBy } from "../../../core/graph.js";
import { signalHeads, crossingSpots, freeSpots, linesBy, onlyBy, roadAt } from "../world/heads.js";
import { seenMarks } from "../world/lane_marks.js";
import { seenInTile } from "../world/road_surface.js";
import { rng, hashStr } from "../../../core/util.js";
import { check, thingProbe } from "../../../core/rules.js";
import { cutScene, measureRoads, trimRoads, isFront, loadStreet, streetsAt } from "../measured/frame.js";
import { KINDS, VILLAGE, inRing, kindAt } from "./groundpaint.js";
import { lonLatToMap } from "../../../core/util.js";
import { curved } from "../../../core/curve.js";
import { trueWidths } from "../../../core/roadwidth.js";
import { E, url, configure as configureArchive, M_PER_UNIT, TILE_UNITS, getHeights, getStreams, getTile } from "./archive.js";
import { asRivers } from "./streams.js";
export { M_PER_UNIT, TILE_UNITS, loadManifest, archiveUrl, getTile, select, forget } from "./archive.js";
let rulesP = null, decksP = null, bareP = null;

/** Tests (or node tools) set {fetch, base, search, host} or {load(x, y) → tile json | null}. */
export function configure(o) { configureArchive(o); rulesP = coastP = decksP = bareP = null; }

/** → Promise<{infer, map}>: web/data/catalog/infer.json (the illustrative rules) and osm_map.json (archetype → stand-in
 *  shape), each null when absent (then the scenes' defaults: FURNITURE, the national roof picks, the 3 tree shapes). */
/** The country's level crossings (web/data/game/crossings.json) that lie in tile T, in its metres: [x, y, barrier, lamps, bell]. */
const placesP = new Map(), loadCrossings = async (T) => (T?.rail?.some((r) => !r[0]) ? placesIn("crossings", T) : []);
/** The rows [lon, lat, …] of web/data/game/<name>.json that lie in tile T, in its metres. */
const placesIn = async (name, T, list = "rows") => { if (!T?.map || !E().fetch) return []; if (!placesP.has(name)) placesP.set(name, E().fetch(url(`data/game/${name}.json`)).then((r) => (r.ok ? r.json() : null)).catch(() => null)); const d = await placesP.get(name); if (!d) { placesP.delete(name); return []; }
  const at = (lon, lat) => { const [x, y] = lonLatToMap(lon, lat); return [(x - T.map.x) * M_PER_UNIT, (T.map.y - y) * M_PER_UNIT]; }, two = list !== "rows", own = ([u, v]) => Math.max(Math.abs(u), Math.abs(v)) < T.half_m + (list === "spans" ? 600 : name === "portals" && list === "rows" ? 30 : 0); /* (a main span crosses squares that neither of its towers stands in; a tunnel's mouth just over the edge: the next one minds it, world/portals.js) */
  return (d[list] || []).flatMap(([lon, lat, ...q]) => { const a = at(lon, lat), b = two ? at(q[0], q[1]) : null; return own(a) || (b && own(b)) ? [[...a, ...(b || q)]] : []; }); };
export function loadRules() {
  rulesP ??= Promise.all(["data/catalog/infer.json", "data/catalog/osm_map.json"].map((p) => (E().fetch ? E().fetch(url(p)).then((r) => (r.ok ? r.json() : null)) : Promise.resolve(null)).catch(() => null)))
    .then(([infer, map]) => ({ infer, map, groups: standInGroups(map) }));
  return rulesP;
}
/** The islands in the sea that reach into tile x, y, as rings in its metres: OpenStreetMap's outlines that the 2D map draws (web/data/islands2d.json).
 *  The archive's tiles have the shores of rivers and lakes alone: of Song Tử Tây's own ground a part was sea, one swam there. And the one that map lacks (web/data/game/beaches.json rings, with its land's class c). `.rocks`: the islets that are none but bare rocks (shore.js stones). [] when they cannot be read. */
let coastP = null;
export const isles = () => (coastP ??= E().fetch(url("data/islands2d.json")).then((r) => { if (!r.ok) throw new Error(`islands2d.json: HTTP ${r.status}`); return r.json(); }).then((d) => d.islands.map(({ p }, n) => {
    const r = new Float32Array(p.length), b = [Infinity, Infinity, -Infinity, -Infinity]; let u = 0, v = 0;
    for (let i = 0; i < p.length; i += 2) { r[i] = (u += p[i]) / d.q; r[i + 1] = (v += p[i + 1]) / d.q; b[0] = Math.min(b[0], r[i]); b[1] = Math.min(b[1], r[i + 1]); b[2] = Math.max(b[2], r[i]); b[3] = Math.max(b[3], r[i + 1]); }
    return { r, b, n };
  })).then(async (L) => { const B = await E().fetch(url("data/game/beaches.json")).then((r) => (r.ok ? r.json() : null)).catch(() => null); for (const { c, r } of B?.rings || []) { const X = r.filter((_, i) => i % 2 === 0), Y = r.filter((_, i) => i % 2); L.push({ c, r: Float32Array.from(r), b: [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)] }); } const bare = new Set(B?.rocks), out = L.filter((i) => !bare.has(i.n)); out.rocks = L.filter((i) => bare.has(i.n)); return out; }).catch((e) => { coastP = null; console.warn("game: islands' outlines", e); return []; }));
/** (lack: only the outlines that OpenStreetMap's coastline lacks as well: its sea lies over them in the archive too, planTile) */
export async function coastIn(x, y, H = 400, lack = false) {
  const cx = (x + 0.5) * TILE_UNITS, cy = (y + 0.5) * TILE_UNITS, h = H / M_PER_UNIT;
  return ownRings((await isles()).filter(({ b, c }) => (c || !lack) && b[0] < cx + h && b[2] > cx - h && b[1] < cy + h && b[3] > cy - h).map(({ r }) => Array.from(r, (c, i) => (i % 2 ? cy - c : c - cx) * M_PER_UNIT)), H);
}
/** The 100 m cells of tile x, y (and `rim` round it, rows from the north) that an island's outline crosses: sea, with the land's class kept as −class for the trees on the island's part; the outline itself lays the island's ground there (groundpaint.js),
 *  and past it no square of land stands in the water. Not one beside land that no outline reaches: that is the mainland's shore. */
export async function shoreCells(cells, x, y, H = 400, rim = 2) {
  const N = Math.round(Math.sqrt(cells.length)), s = TILE_UNITS / (N - 2 * rim), x0 = x * TILE_UNITS - rim * s, y0 = y * TILE_UNITS - rim * s, on = new Uint8Array(N * N), L = cells.some((c) => c === 0) ? await isles() : [];
  for (const { r, b } of L) {
    if (b[0] > x0 + N * s || b[2] < x0 || b[1] > y0 + N * s || b[3] < y0) continue;
    const g = Array.from(r, (c, i) => (c - (i % 2 ? y0 : x0)) / s); // (in cells)
    for (let j = 0; j < N * N; j++) if (!on[j] && inRing(g, (j % N) + 0.5, Math.floor(j / N) + 0.5)) on[j] = 1;
    for (let i = 0, k = g.length - 2; i < g.length; k = i, i += 2) for (let m = 0, n = Math.ceil(Math.hypot(g[i] - g[k], g[i + 1] - g[k + 1]) * 20) + 1; m <= n; m++) {
      const u = Math.floor(g[k] + ((g[i] - g[k]) * m) / n), v = Math.floor(g[k + 1] + ((g[i + 1] - g[k + 1]) * m) / n); if (u >= 0 && v >= 0 && u < N && v < N) on[v * N + u] = 2;
    }
  }
  const main = (i) => { for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const u = (i % N) + a, v = Math.floor(i / N) + b, j = v * N + u; if (u >= 0 && v >= 0 && u < N && v < N && !on[j] && cells[j] > 1) return true; } return false; };
  return cells.map((c, i) => (on[i] === 2 && c > 0 && !main(i) ? -c : c));
}
/** → Promise<{"x/y": rows}>: the streets' bridges over railways and over other streets, their heights worked out over the whole line (tools/rail_decks.mjs; the rows: world/bridges.js storedDecks); {} when absent: each tile raises its own piece. */
export function loadDecks() {
  return (decksP ??= Promise.all(["rail_decks", "street_decks"].map((n) => (E().fetch ? E().fetch(url(`data/game/${n}.json`)).then((r) => (r.ok ? r.json() : null)) : Promise.resolve(null)).then((d) => d?.tiles || {}, () => ({}))))
    .then(([a, b]) => { for (const k in b) a[k] = (a[k] || []).concat(b[k]); return a; }));
}
/** → Promise<{"x/y": [x, y, …]}>: the trees (whole metres in the tile) that would stand in a large house of the next square, which this square's rows do not have (web/data/game/tree_gaps.json, tied to the archive); {} when absent. */
export function loadBare() { bareP ??= (E().fetch ? E().fetch(url("data/game/tree_gaps.json")).then((r) => (r.ok ? r.json() : null)) : Promise.resolve(null)).catch(() => null).then((d) => d?.tiles || {}); return bareP; }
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
/** Row r with the width a where it begins and b where it ends: the one that differs more from its own width w for half of that and 3 m of pavement (at most a third of the way), drawn in to the other by
 *  1 m a side in 10 m, 0.2 m at a time (core/space.js joints draws that as one even edge). */
function drawnIn(r, a, b, w) {
  const back = Math.abs(b - w) > Math.abs(a - w), [near, far] = back ? [b, a] : [a, b], P = []; for (let k = 1; k + 1 < r.length; k += 2) P.push([r[k], r[k + 1]]); if (back) P.reverse();
  const at = [0]; for (let k = 1; k < P.length; k++) at.push(at[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]));
  const L = at.at(-1), hold = Math.min(near / 2 + 3, L / 3), n = Math.ceil(Math.abs(far - near) / 0.2 - 1e-9), run = Math.min(5 * Math.abs(far - near), L / 3), cuts = Array.from({ length: n + 1 }, (_, k) => hold + (run * k) / n);
  const on = (m) => { let k = 1; while (k < P.length - 1 && at[k] < m) k++; const t = (m - at[k - 1]) / (at[k] - at[k - 1] || 1); return [P[k - 1][0] + (P[k][0] - P[k - 1][0]) * t, P[k - 1][1] + (P[k][1] - P[k - 1][1]) * t]; };
  const out = [0, ...cuts].map((s, k) => {
    const e = k > n ? L : cuts[k], pts = [s ? on(s) : P[0], ...P.filter((_, j) => at[j] > s + 0.01 && at[j] < e - 0.01), k > n ? P.at(-1) : on(e)]; if (back) pts.reverse();
    const v = near + ((far - near) * k) / (n + 1), q = Object.assign([r[0], ...pts.flat()], { w: Math.round(v * 100) / 100, cut: r }); for (const f of ["ln", "soft", "top"]) if (r[f] != null) q[f] = r[f]; if (r.room != null) q.room = r.room; return q;
  });
  r.w = Math.max(a, b); return back ? out.reverse() : out;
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
    const pairs = [], E = H.ends, at = (r, back) => (back ? r.length - 2 : 1);
    for (const r of out) for (const back of [false, true]) {
      const [X, Y] = H.f(r[at(r, back)], r[at(r, back) + 1]);
      if (Math.abs(Math.max(Math.abs(X), Math.abs(Y)) - H.h) > 0.01) continue;
      E.forEach((e, k) => { const dd = Math.hypot(e[0] - X, e[1] - Y); if (e[2] === r[0] && dd < STITCH) pairs.push([dd, r, back, k]); });
    }
    pairs.sort((p, q) => p[0] - q[0]);
    const used = new Set(), took = new Map(), keep = new Set(pairs.map((q) => q[1]));
    for (const [dd, r, back, k] of pairs) {
      const t = took.get(r) || { w: r.w, by: [] };
      if (used.has(k) || t.by[+back] != null) continue;
      const w = E[k][3] > 0 ? E[k][3] : 0; used.add(k); t.by[+back] = w; took.set(r, t);
      const i = at(r, back); [r[i], r[i + 1]] = H.g(E[k][0], E[k][1]);
      if (w) { r.w = w; hold(out, r, i, keep); } // (and its width: the square's drawn one, as far as its pavement reaches)
      stitch.n++; stitch.max = Math.max(stitch.max, dd);
    }
    for (const [r, { w, by: [a, b] }] of took) if (a && b && a !== b) out.splice(out.indexOf(r), 1, ...drawnIn(r, a, b, w ?? b)); // (out of the square and back into it: each end at its own width)
  }
  return out;
}

const mid = (r) => { let x = 0, y = 0, n = 0; for (let i = 2; i + 1 < r.length; i += 2) { x += r[i]; y += r[i + 1]; n++; } return [x / n, y / n]; };

/** Is the tile (z12 column) one of Hoàng Sa's or Trường Sa's: east of 111 E, where no land is but coral islands. */
export const offshore = (x) => x > 1725;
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
const MIDDLE = /bang|me$|phuong/; // (10 to 15 m tall: catalog/flora.json; the others are taller)
export function streetTree(region, x, y, middle = false) {
  const all = STREET_TREES[/^(red_river|north)/.test(region || "") ? "north" : "south"], L = middle ? all.filter((id) => MIDDLE.test(id)) : all, r = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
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

/** Water's outlines as a shore runs: each corner cut over 12 m, each side of more than 24 m bent by 1.5 m at most (drawn on the map in sides of 30 to 100 m, a lake was a sheet with corners). By the place on the map (gx, gy: the tile's own) and only
 *  as far as the 40 m pad knows, so two tiles meet; not in a town, and no corner that two rings share: a river mapped in pieces came apart there. town(x, y). */
export function shoreline(rings, H, gx, gy, town) {
  const key = (r, i) => `${r[i].toFixed(1)},${r[i + 1].toFixed(1)}`, n = new Map(); for (const r of rings) for (let i = 0; i < r.length; i += 2) n.set(key(r, i), (n.get(key(r, i)) || 0) + 1);
  const bend = (x, y) => Math.sin((x + gx) * 0.113 + (y + gy) * 0.047) + 0.5 * Math.sin((y + gy) * 0.171 - (x + gx) * 0.079 + 2);
  return rings.map((r) => {
    const out = [], m = r.length, cut = (i) => Math.max(Math.abs(r[i]), Math.abs(r[i + 1])) > H + 39 || n.get(key(r, i)) > 1 || town(r[i], r[i + 1]) ? 0 : 12;
    for (let i = 0; i < m; i += 2) {
      const x = r[i], y = r[i + 1], j = (i + 2) % m, h = (i + m - 2) % m, dx = r[j] - x, dy = r[j + 1] - y, L = Math.hypot(dx, dy), ex = x - r[h], ey = y - r[h + 1], E = Math.hypot(ex, ey), c = cut(i);
      if (!c || !L || !E) out.push(x, y);
      else { const a = Math.min(c, E / 2) / E, b = Math.min(c, L / 2) / L, x0 = x - ex * a, y0 = y - ey * a, x1 = x + dx * b, y1 = y + dy * b; for (const t of [0, 0.25, 0.5, 0.75, 1]) out.push(x0 * (1 - t) ** 2 + 2 * x * t * (1 - t) + x1 * t * t, y0 * (1 - t) ** 2 + 2 * y * t * (1 - t) + y1 * t * t); }
      const ax = Math.abs(dx) >= Math.abs(dy) ? 0 : 1, d = ax ? dy : dx, o = r[i + ax], s = Math.sign(d); if (L <= 24 || (Math.abs(x) > H + 39 && Math.abs(dx) < 0.05) || (Math.abs(y) > H + 39 && Math.abs(dy) < 0.05)) continue;
      for (let g = (Math.floor((o * s + 4) / 8) * 8 + 4) * s; /* (never on the seam itself) */ (g - o) * s < Math.abs(d); g += 8 * s) { const t = (g - o) / d, f = Math.min(1, Math.min(t, 1 - t) * L / 12 - 1), px = x + dx * t, py = y + dy * t; if (f <= 0 || town(px, py)) continue; out.push(px + (ax ? f * bend(px, py) : 0), py + (ax ? 0 : f * bend(px, py))); }
    }
    return out;
  });
}

/** A tile's own {water, land}. A square that lies whole on an island has the river round it and the island cut alike: which of
 *  the two is on top their sizes no longer tell, their number does (river, island, lake on it, …). On land the water goes;
 *  it lay over whole squares of the river islands of the Mekong, their houses and woods in it. The island's ring goes with it
 *  where canals run, which it would call dry. */
export function ownWater({ water, land, rivers }, H) {
  const all = (r) => ringArea(r) > 0.999 * 4 * H * H, W = ownRings(water, H), L = ownRings(land, H), w = W.filter(all).length;
  return w && L.filter(all).length >= w ? { water: W.filter((r) => !all(r)), land: rivers?.length ? L.filter((r) => !all(r)) : L } : { water: W, land: L };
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
  const M = T.measured, raw = T.uncut || T, rawMs = raw.buildings_ms || [], H = T.half_m, off = (rows = []) => (T.portals?.length ? rows.filter((r) => !T.portals.some(([x, y, deg]) => { const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180); for (let d = -10; d <= 20; d += 2) if (inRing(r, x + d * c, y + d * s, 2)) return true; return false; })) : rows) /* (what an image took for a house over a tunnel's mouth is the mouth itself) */, ms0 = off(T.buildings_ms), [nb, nm] = T.ctx || [(raw.buildings || []).length, rawMs.length];
  // the ML footprints in one order on every tile (by their first vertex in the shared frame): two tiles weigh a clash
  // between one's own and the other's the same way, so never both are kept
  const gx = (T.map?.x || 0) * M_PER_UNIT, gy = -(T.map?.y || 0) * M_PER_UNIT, gk = (r) => Math.round((r[3] + gy) * 10) * 1e9 + Math.round((r[2] + gx) * 10);
  // (what the archive says of a row by its number: put on the raw row, and on what a measured street cut out of it)
  const from = (r) => { while (r.src) r = r.src; return r.of ?? r; };
  for (const [k, L, js] of [["gone", rawMs, T.unseen_ms], ["posts", rawMs, T.posts_ms], ["film", rawMs, T.glass_ms], ["posts", raw.buildings || [], T.posts]]) for (const j of js || []) if (L[j]) L[j][k] = true; // (over the water: pipeline/build/shore_houses.py)
  if (raw !== T) for (const r of [...ms0, ...(T.buildings || [])]) { const f = from(r); if (f !== r) for (const k of ["gone", "posts", "film"]) if (f[k]) r[k] = true; }
  const inTown = clsAt && ((x, y) => { const c = clsAt(Math.max(1 - H, Math.min(H - 1, x)), Math.max(1 - H, Math.min(H - 1, y))); return c === 7 || c === 8; }), shore = inTown && T.water?.length ? shoreline([...T.water, ...(T.land || [])], H, gx, gy, inTown) : null;
  const C = { half_m: H, roads: (T.roads || []).map((r, i) => (r[0] <= 3 && T.way?.[i] > 0 && T.way[i] & 1 ? curved(r) : r)) /* (country roads: core/curve.js; the town's bends are its houses') */, buildings: off(T.buildings), buildings_ms: ms0.slice().sort((a, b) => gk(a) - gk(b)), water: shore ? shore.slice(0, T.water.length) : T.water || [], land: shore ? shore.slice(T.water.length) : T.land || [], holes: true, rivers: T.rivers || [], rail: T.rail || [], measured: M };
  // lanes for the markings (geom.js markings) from the tile's own core edges; the widths stay the class's: a road's
  // context copy in the next tile has no edge there (or differs at the ±440 m slice midpoint), and both tiles must fit it alike
  let edges = null, core = null;
  if (T.core?.ways) try { core = decodeRoads(T.core); edges = rowEdges(C.roads, core.edges); } catch { /* an older tile: class rules */ }
  // (T.way, pipeline road_room.widths: each road's side, top and width, decided once for the whole of it; an older tile: as this tile sees it)
  C.side = T.way ? new Map(C.roads.map((r, i) => [r, T.way[i], T.arm?.[i]]).filter(([, w]) => w >= 0).map(([r, w, arm]) => [r, { arm, soft: !!(w & 1), top: (w >> 1) & 3, w: w >> 3 ? (w >> 3) / 10 : undefined, once: true }])) : sides(C, T.settlement, edges);
  const houses = noDecks(C) || [], shut = new Set(noTollRoofs(houses, core?.edges || [])), tollRoofs = houses.filter((r) => !shut.has(r)); C.buildings = houses.filter((r) => shut.has(r)); const fit = fitScene(C);
  C.buildings.forEach((r, i) => { if (r.posts && fit.buildings[i]) fit.buildings[i].posts = true; });
  // (the fit keeps the pad's water: a footprint across the tile's edge into a neighbour's lake; what the tile plants and
  // draws is its own square's: ownRings)
  Object.assign(C, ownWater(C, H));
  if (fit.rail) C.rail = fit.rail;
  const keptMs = new Set(fit.buildings_ms.map(from)), own = new Set([...rawMs.slice(0, nm), ...(raw.buildings || []).slice(0, nb)]); // (a cut footprint's parts are its row's: world/streets.js keepMs)
  const spaceMs = [...fit.buildings_ms, ...ms0.filter((r) => !own.has(from(r)) && !keptMs.has(from(r)))];
  const space = createSpace({ ...C, rivers: C.rivers.concat(asRivers(T.streams)) /* (a stream's bed is kept free as water is; nothing sails on it) */, buildings: fit.buildings, buildings_ms: spaceMs }, { roads: fit.roads });
  // (the next squares' houses that reach over the edge, whole as they were built: each square's fit may cut or drop its copy another way, so nothing is planted in the outline)
  const next = polyGrid([...(raw.buildings || []).slice(nb), ...rawMs.slice(nm)], 2);
  // (a toll station's roof stands on pillars every 5 m or so along its edge, 0.8 m in, none on a lane or in a house)
  const tolls = tollRoofs.map((r) => {
    const n = (r.length - 2) / 2, at = (i) => [r[2 + 2 * (i % n)], r[3 + 2 * (i % n)]], c = [0, 1].map((k) => { let s = 0; for (let i = 0; i < n; i++) s += at(i)[k]; return s / n; }), posts = [];
    for (let i = 0; i < n; i++) { const [a, b] = at(i), [u, v] = at(i + 1), m = Math.max(1, Math.round(Math.hypot(u - a, v - b) / 5)); for (let q = 0; q < m; q++) { const x = a + ((u - a) * q) / m, y = b + ((v - b) * q) / m, d = Math.hypot(c[0] - x, c[1] - y) || 1, X = x + ((c[0] - x) / d) * 0.8, Y = y + ((c[1] - y) / d) * 0.8; if (space.clear(X, Y) > 0.8 && !space.hit(X, Y, 0.5)) posts.push([X, Y]); } }
    const out = r.slice(2); // (lanes from edge to edge under it, its islands between them not mapped: a corner goes out by at most 2 m to where its pillar has room)
    if (posts.length < 2) for (let i = 0; i < n; i++) { const [a, b] = at(i), d = Math.hypot(a - c[0], b - c[1]) || 1, u = (a - c[0]) / d, v = (b - c[1]) / d; for (let q = 0; q <= 2; q += 0.25) if (space.clear(a + u * q, b + v * q) > 0.4 && !space.hit(a + u * q, b + v * q, 0.5)) { posts.push([a + u * q, b + v * q]); out[2 * i] = a + u * (q + 0.3); out[2 * i + 1] = b + v * (q + 0.3); break; } }
    return { ring: out, posts };
  }).filter((t) => t.posts.length > 1); // (one that has no room for a pillar beside the lanes drawn under it is left out: it would hang in the air)
  const keep = (r) => { const [x, y] = mid(r); return (!!T.ctx || (Math.abs(x) <= H && Math.abs(y) <= H)) && !hole?.housed(x, y); }; // (ctx says which are the square's own: a roof cut along a street may have its middle past the edge)
  const buildings = fit.buildings.filter((r, i) => own.has(from(C.buildings[i])) && keep(r)), seen = (r) => r.every((v, i) => i < 2 || Math.abs(v) <= H + 40); // (the tile's streets are known 40 m past its edge: a part cut there may lie in one)
  const ms = fit.buildings_ms.filter((r) => own.has(from(r)) && keep(from(r)) && (!r.src || seen(r)));
  for (const r of fit.roads) if (r[0] <= 3) r.ln = lanesOn(edges?.get(r.src), r[0], widthOf(r), rules?.infer?.lanes || undefined);
  const box = [-H, -H, H, H], roads = clipRows(fit.roads, box, hole, stitch);
  const seed = hashStr(`st:${T.z}/${T.x}/${T.y}`);
  const IF = rules?.infer, MAP = rules?.map, FU = IF?.furniture || FURNITURE;
  const fu = furniture({ half_m: H, measured: M, map: T.map && { x: T.map.x, y: T.map.y, m_per_unit: M_PER_UNIT } }, roads, space, rng(seed), FU), out = (p) => !inBox(hole, p[0], p[1]);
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
  const TH = T.things, bars = []; // (bars: walls, fences, hedges)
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
      if (xy.length < 4) continue;
      if (si.shape !== "wire") bars.push([si.shape, si.h, xy]); else if (!inBox(hole, xy[0], xy[1])) { things.lines.push([si.shape, si.h, xy]); nature.measured++; }
    }
  }
  const stood = fences(bars, { space, half: H, rows: fit.buildings.concat(spaceMs), paths: T.paths || [], gates: things.pts.filter((t) => t[0] === "gate").map((t) => [t[1], t[2]]), keep: (x, y) => !inBox(hole, x, y) && !M?.inside(x, y, 1) });
  things.lines.push(...stood); nature.measured += stood.length; const fence = stood.length ? fenceGrid(stood).hit : () => false;
  const nearM = (g) => FU[g]?.near_m || 0;
  const fill = (g, list) => list.filter((p) => out(p) && !next.touch(p[0], p[1], 0.3) && !fence(p[0], p[1], 0.4) && !(nearM(g) && isNear(g, p[0], p[1], nearM(g))));
  // (our own choice, no standard's figure: no tree of ours in the median of an expressway or within 4 m of its edge)
  const fast = core?.edges.some((q) => q.flags & 512) ? segGrid(core.edges.filter((q) => q.flags & 512).map((q) => [0, ...q.pts]), () => 5.5) : null, byFast = (x, y, r) => !!fast && fast.clear(x, y, r + 1) < r;
  const fur = { trees: fill("trees", fu.trees).filter(([x, y, , middle]) => !byFast(x, y, middle ? 9 : 4)), poles: fill("poles", fu.poles), lamps: fill("lamps", fu.lamps) };
  const town = T.settlement === "city" || T.settlement === "town";
  for (const [x, y, k, middle] of fur.trees) { const [shape, sp0] = tree(x, y, k), sp = middle && town ? streetTree(T.region, x, y, true) : sp0; things.pts.push([shape, x, y, x * 7.1 + y, "illustrative", sp]); }
  for (const [x, y, hd, tx] of fur.poles) things.pts.push([tx ? "pole_tx" : "pole", x, y, hd - Math.PI / 2, "illustrative", tx ? "prop.street.pole_transformer" : "prop.street.pole_power"]);
  for (const [x, y, hd, sd] of fur.lamps) things.pts.push(["lamp", x, y, Math.atan2(-Math.sin(hd) * sd, -Math.cos(hd) * sd), "illustrative", "prop.street.street_lamp"]);
  nature.illustrative += fur.trees.length + fur.poles.length + fur.lamps.length;
  for (const [g, r] of [["trees", "f.street_trees"], ["poles", "f.poles"], ["lamps", "f.lamps"]]) if (fur[g].length) used[r] = (used[r] || 0) + fur[g].length;
  const roofs = IF?.roof ? { ...IF.roof.default, ...(IF.roof[T.region] || {}) } : null;
  const trees = [], life = [], coast = ownRings(T.coast, H), isles = C.land.concat(coast), isle = isles.length ? polyGrid(isles) : null;
  /** The land class nearest to a place that the country takes for water: that of an island's own dry part, or of the bank beside it. */
  const isleCls = (x, y) => { let c = null, d = Infinity; for (let v = 50 - H; v < H; v += 100) for (let u = 50 - H; u < H; u += 100) { const q = clsAt(u, v), m = Math.hypot(u - x, v - y); if (q > 1 && m < d) { d = m; c = q; } } return c; };
  // (an island of Hoàng Sa or Trường Sa: "grass", or no land at all, by its 100 m cells; it bears low trees and shrubs)
  const woodR = (T.cover || []).filter((q) => KINDS[q[0]] === "wood"), inWood = (x, y) => woodR.some(([, ...rs]) => rs.reduce((s, r) => s !== inRing(r, x, y), false)); // (a mapped wood is one whatever the 100 m cells say: it lay as a dark green sheet with no tree on it)
  if (clsAt) for (let j = 0; j < (2 * H) / 100; j++) for (let i = 0; i < (2 * H) / 100; i++) {
    const x0 = -H + i * 100, y0 = H - (j + 1) * 100, own = clsAt(x0 + 50, y0 + 50), cay = isle && offshore(T.x), over = isle && (own <= 1 || cay), c0 = own < 0 ? -own : over ? isleCls(x0 + 50, y0 + 50) : own, c = cay && !(c0 > 6) ? 5 : c0, d = TREES[c] || 0; // (over: what stands of an island in a cell the country takes for water)
    const wild = (q) => q === 4 || q === 12, by = !cay && clsAt && [-1, 0, 1].some((b) => [-1, 0, 1].some((a) => (a || b) && Math.abs(x0 + 50 + a * 100) < H && Math.abs(y0 + 50 + b * 100) < H && wild(Math.abs(clsAt(x0 + 50 + a * 100, y0 + 50 + b * 100))) !== wild(c))); // (at a wood's edge)
    if (!d && !woodR.length && !by) continue;
    const own0 = Math.floor(d) + (h01(T.x * 8 + i, T.y * 8 + j, 1) < d % 1 ? 1 : 0), n = woodR.length || by ? Math.max(own0, TREES[4]) : own0;
    for (let k = 0; k < n; k++) {
      const x = x0 + h01(i, j, k * 2 + seed) * 100, y = y0 + h01(j, i, k * 2 + 1 + seed) * 100;
      // (by the seam more room from a road: the next tile fits its copy of the road its own way)
      let q = c; if (by) { const [e, s] = wander(gx + x, -gy - y), to = (v) => Math.max(-H + 1, Math.min(H - 1, v)); q = woodEdge(c, Math.abs(clsAt(to(x + e), to(y - s)))); }
      const wood = wild(q) || (woodR.length > 0 && inWood(x, y)); if (!wood && k >= (wild(c) ? TREES[q] || 0 : own0)) continue;
      if ((over && isle.inside(x, y) < 0) || inBox(hole, x, y) || byFast(x, y, 4) || fence(x, y, 0.6) || next.touch(x, y, 1) || space.clear(x, y) < (Math.max(Math.abs(x), Math.abs(y)) > H - 10 ? 4 : 1.5) || space.hit(x, y, 1.5) || space.rail(x, y) < 1.5 || !space.dry(x, y, 2.5) || (wood && !space.dry(x, y, BANK(c)))) continue; // (off the water all round: a shore one tile clips a little differently from the next)
      trees.push([x, y, wood ? 2 : k % 3 === 0 ? 1 : 0]);
    }
    const L = LIFE[c];
    if (L) for (let k = 0, n = L[0]; k < n; k++) { // (the regional life's slots: clear of everything by their radius)
      const r = L[1], x = x0 + r + h01(i, j, k * 2 + 77 + seed) * (100 - 2 * r), y = y0 + r + h01(j, i, k * 2 + 78 + seed) * (100 - 2 * r);
      if ((over && isle.inside(x, y) < 0) || Math.max(Math.abs(x), Math.abs(y)) > H - r - 30 || inBox(hole, x, y) || fence(x, y, r + 0.3) || next.touch(x, y, r + 1) || space.clear(x, y) < r + 3.5 || space.hit(x, y, r + 1) || space.rail(x, y) < r + 3 || !space.dry(x, y, r + 2)) continue;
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
    const walls = fit.buildings.concat(fit.buildings_ms), room = roomsBy(core, walls), doc = cutNarrow(T.core, core, walls, room.room), own = decodeRoads(doc, DRIVEN), g = buildGraph([], { core: own, at: [gx, gy] });
    heads = signalHeads(g, { keep: (n) => mine(g.nodes[n].x, g.nodes[n].y), clear: (x, y) => space.clear(x, y) }).map(({ x, y, h, sx, sy, off, ax }) => ({ x, y, h, sx, sy, off, ax }));
    zebras = crossingSpots(g, { keep: mine, road: roadAt(space.road), seen: (T.seen || []).filter((q) => q[0] === 2).map((q) => [q[1], q[2]]), photos: (T.seen || []).map((q) => [q[1], q[2]]), rule: IF?.zebra || undefined });
    laneMarks = seenMarks((T.seen || []).filter((q) => mine(q[1], q[2])), space.road, (r) => lanesOn(edges?.get(r.src), r[0], widthOf(r), rules?.infer?.lanes || undefined), zebras);
    free = freeSpots(g, zebras, { keep: mine, road: roadAt(space.road) });
    // (the traffic's lanes and turns keep off the houses, and it stops at the lines painted here, as in the squares: tools/lane_room.mjs)
    traffic = { ...doc, ...(doc === T.core ? room : roomsBy(decodeRoads(doc), walls)), lines: linesBy(g, own, zebras, laneMarks.stops), only: onlyBy(g, own, laneMarks.arrows) };
    if (zebras.some((z) => z.src === "inferred")) used[IF?.zebra?.rule || "z.signal_approach"] = zebras.filter((z) => z.src === "inferred").length;
  }
  // where this square has nothing of its own, in patches of 25 m: the country's canopy goes on there (mask.js), else every wood ended at a street square's side in a ruled line
  const PN = 32 /* (mask.js FREE_N) */, ps = (2 * H) / PN, wild = clsAt ? new Uint8Array(PN * PN) : null, plain = (T.cover || []).filter((q) => KINDS[q[0]] !== "wood");
  if (wild) for (let j = 0; j < PN; j++) for (let i = 0; i < PN; i++) { const x = (i + 0.5) * ps - H, y = H - (j + 0.5) * ps; if (space.clear(x, y) > 22 && !space.hit(x, y, 20) && space.rail(x, y) > 24 && space.dry(x, y, Math.abs(clsAt(x, y)) === 12 ? 14 : 36) /* (mangrove may; a patch's corner is 18 m from its middle, and a clump's outer trunk 14 m from the clump's: they stood in the water. The square's own trees go on from there to the bank) */ && !fence(x, y, 16) && !inBox(hole, x, y) && !M?.inside(x, y, 25) && !(plain.length && kindAt(plain, x, y))) wild[j * PN + i] = 255; }
  if (wild) for (const r of [...(T.paths || []), ...roads.filter((q) => q[0] === 5)]) for (let k = 3; k + 1 < r.length; k += 2) for (let L = Math.hypot(r[k] - r[k - 2], r[k + 1] - r[k - 1]), e = 0; e <= L; e += 8) for (const [a, b] of [[-7, -7], [7, -7], [-7, 7], [7, 7]]) { // (no crowns over a footpath)
    const i = Math.floor((r[k - 2] + ((r[k] - r[k - 2]) * e) / (L || 1) + a + H) / ps), j = Math.floor((H - r[k - 1] - ((r[k + 1] - r[k - 1]) * e) / (L || 1) + b) / ps); if (i >= 0 && j >= 0 && i < PN && j < PN) wild[j * PN + i] = 0;
  }
  if (wild) for (let q = 0; q < wild.length; q++) { const x = ((q % PN) + 0.5) * ps - H, y = H - (Math.floor(q / PN) + 0.5) * ps; if (!wild[q] && Math.abs(clsAt(x, y)) !== 12 && !space.dry(x, y, 18)) wild[q] = 64; } // (water: no clump from beside the square hangs over it either)
  if (wild) trees.splice(0, Infinity, ...trees.filter(([x, y, k]) => k !== 2 || ![4, 12].includes(clsAt(x, y)) || wild[Math.min(PN - 1, Math.max(0, Math.floor((H - y) / ps))) * PN + Math.min(PN - 1, Math.max(0, Math.floor((x + H) / ps)))] !== 255)); // (a wood's own trees only where the country has no canopy: by the roads, houses and banks, on an island its cells take for water)
  const bare = new Set(); for (let i = 0; i < (T.bare?.length || 0); i += 2) bare.add(`${T.bare[i]},${T.bare[i + 1]}`);
  const housed = (x, y) => bare.size > 0 && bare.has(`${Math.round(x)},${Math.round(y)}`); // (in the next square's house: loadBare)
  if (bare.size) { trees.splice(0, Infinity, ...trees.filter(([x, y]) => !housed(x, y))); things.pts = things.pts.filter((t) => t[4] === "measured" || !housed(t[1], t[2])); }
  for (const [x, y, k] of trees) things.pts.push([treeList[k % treeList.length], x, y, x * 7.1 + y, "illustrative", null]);
  nature.illustrative += trees.length;
  if (trees.length) used["f.landuse_trees"] = trees.length;
  // core/rules.js has the last word (the validator's probe)
  if (M) things.pts = things.pts.filter((t) => !M.inside(t[1], t[2], treeList.includes(t[0]) ? 12 : 1)); // (a measured street has its own; no tree 12 m round it that its photos do not show)
  things.pts = things.pts.filter((t) => { if (!check(thingProbe(t, space)).length) return true; dropped[t[0]] = (dropped[t[0]] || 0) + 1; nature[t[4]]--; return false; });
  for (const r of [...buildings, ...ms]) if (r[1] >= 10) { const id = T.infer?.[r[1] - 10]; if (id) used[id] = (used[id] || 0) + 1; }
  // (the measured streets: which, and how deep the house behind each front is where that front lies in this tile)
  const streets = M?.streets.map((st) => ({ name: st.doc.file, depth: (st.doc.fronts || []).map((q) => { const [x, y] = st.f.at((q.a0 + q.a1) / 2, q.o ?? 0); return Math.abs(x) <= H && Math.abs(y) <= H ? q.depth ?? 0 : null; }) })) || [];
  return { T, streets, drawn: M ? trimRoads(roads, M) : null, marked: joined(M ? trimRoads(roads, M, true) : roads), half: H, water: C.water, land: C.land, coast, tolls, roads, buildings, ms, space, heads, zebras, free, laneMarks, fitted: fit.roads, all: fit.buildings.concat(fit.buildings_ms), furniture: fur, trees, wild, life: Float32Array.from(life), things, roofs, look: T.look || null, core: traffic,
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
/** The streets of a tile's context within PAST m past its sides (half: H): what its own are levelled with, so that both tiles of a side lay them alike (core/space.js levelRoads `past`). */
const PAST = 30;
export const pastSides = (rows, H, W = H + PAST) => (rows ? [[-W, H, W, W], [-W, -W, W, -H], [-W, -H, -H, H], [H, -H, W, H]].flatMap((box) => clipRows(rows, box)) : []);
export function packPlan(p) {
  return { past: apart(pastSides(p.fitted, p.half)), streets: p.streets, drawn: apart(p.drawn), marked: apart(p.marked), T: { z: p.T.z, x: p.T.x, y: p.T.y, half_m: p.T.half_m, map: p.T.map, region: p.T.region, province: p.T.province, settlement: p.T.settlement, cover: p.T.cover, paths: p.T.paths, kept: keptOf(p.T.uncut || p.T), decks: p.T.decks, heights: p.T.heights, crossings: p.T.crossings, portals: p.T.portals, truss: p.T.truss, spans: p.T.spans, rail: p.T.rail, streams: p.T.streams }, half: p.half, roads: p.roads, w: p.roads.map((r) => r.w ?? null), ln: p.roads.map((r) => r.ln ?? null), soft: p.roads.map(softOf),
    buildings: p.buildings, ms: p.ms, water: p.water || [], land: p.land || [], coast: p.coast || [], rivers: p.T.rivers || [], rail: p.T.rail || [], tolls: p.tolls || [], all: p.all, furniture: p.furniture, trees: p.trees, wild: p.wild, life: p.life, things: p.things, roofs: p.roofs, look: p.look, core: p.core, stats: p.stats, stitch: p.stitch,
    heads: p.heads, zebras: p.zebras, free: p.free, laneMarks: p.laneMarks, seen: p.T.seen };
}
/** What the ground of tile x, y needs of the 8 squares round it to be painted as they paint theirs at the seam (groundpaint.js paintSquare):
 *  {vil: [few houses there? of the 9, rows from the north; null: no square], near: [their houses within SEAM m, in this tile's metres], over: [their bridges near its sides (core/space.js sideBridges)]}. */
const SEAM = 45, SEAMS = 400, seams = new Map(); // m: a halo and its blur; squares kept, only what this needs of each
function seamOf(x, y) {
  const key = `${x}/${y}`; let p = seams.get(key); seams.delete(key);
  p ??= getTile(x, y).then((T) => { if (!T) return null; const L = T.half_m - SEAM, all = (T.buildings || []).concat(T.buildings_ms || []); let br = []; if (T.core?.ways?.some((w) => w[2] & 8)) try { br = sideBridges(decodeRoads(T.core).edges, T.half_m); } catch { /* an older tile */ } return { br, wet: [[0, 1], [0, -1], [1, 1], [1, -1]].map(([a, s]) => (T.water || []).some((w) => w.some((v, i) => i % 2 === a && v * s > T.half_m - 0.05))) /* (its water reaches its side E, W, N, S) */, few: all.length < VILLAGE, H: T.half_m, edge: all.filter((r) => { for (let i = 2; i < r.length; i += 2) if (Math.abs(r[i]) > L || Math.abs(r[i + 1]) > L) return true; return false; }) }; }).catch(() => { seams.delete(key); return null; }); // (a lost connection: no blend, asked again next time)
  seams.set(key, p); if (seams.size > SEAMS) seams.delete(seams.keys().next().value);
  return p;
}
export async function seamRound(x, y) {
  const sq = await Promise.all(Array.from({ length: 9 }, (_, i) => seamOf(x + (i % 3) - 1, y + Math.floor(i / 3) - 1))), near = [], over = [];
  sq.forEach((q, k) => { if (!q || k === 4) return; const dx = ((k % 3) - 1) * 2 * q.H, dy = (1 - Math.floor(k / 3)) * 2 * q.H, L = q.H + SEAM;
    for (const b of q.br) over.push({ ...b, pts: b.pts.map((v, i) => v + (i % 2 ? dy : dx)) });
    for (const r of q.edge) { const m = r.map((v, i) => (i < 2 ? v : v + (i % 2 ? dy : dx))); for (let i = 2; i < m.length; i += 2) if (Math.abs(m[i]) < L && Math.abs(m[i + 1]) < L) { near.push(m); break; } } });
  return { vil: sq.map((q) => q && q.few), near, over, ends: [[5, 1], [3, 0], [1, 3], [7, 2]].map(([k, s]) => !sq[k]?.wet[s]) /* (E, W, N, S: no water goes on there: a square of nothing but lake is not in the archive) */ };
}
/** One tile planned from a message {x, y, hole, cls (land-use classes of its 100 m cells, rows from the north)}
 *  → packPlan(…) or null (no tile there): the worker's job, or the main thread's when there is no worker. */
export async function planTile(m) {
  const T0 = trueWidths(await getTile(m.x, m.y));
  if (!T0) return null;
  if (m.raw) return { cover: T0.cover || [], near: (T0.buildings || []).concat(T0.buildings_ms || []), paths: T0.paths, ...ownWater(T0, T0.half_m), rivers: T0.rivers || [] }; // (what its ground is painted from: draw.js floor)
  const [T1, rules, seen, coast, seam, decks, bare, lack, heights, crossings, streams, portals, truss, spans] = await Promise.all([m.streets ? cutStreets(T0, m.hole) : T0, loadRules(), seenInTile(T0), m.cls?.some((c) => !(c > 0)) ? coastIn(m.x, m.y, T0.half_m) : [], seamRound(m.x, m.y), loadDecks(), loadBare(), coastIn(m.x, m.y, T0.half_m, true), getHeights(m.x, m.y).catch(() => null), loadCrossings(T0), getStreams(m.x, m.y).catch(() => null), placesIn("portals", T0), placesIn("portals", T0, "truss"), placesIn("portals", T0, "spans")]), T = { ...T1, water: T1.water?.filter((w) => !lack.some((r) => Math.abs(ringArea(ownRings([w], T0.half_m)[0] || []) / ringArea(r) - 1) < 0.1)) /* (the archive's sea that is this island) */, bare: bare[`${m.x}/${m.y}`], seen, coast, decks: decks?.[`${m.x}/${m.y}`], heights, crossings, streams, portals, truss, spans };
  const H = T.half_m, N = (2 * H) / 100, cls = m.cls;
  return Object.assign(packPlan(plan(T, { hole: m.hole, rules, clsAt: cls ? (x, y) => cls[Math.floor((H - y) / 100) * N + Math.floor((x + H) / 100)] ?? null : null })), { seam });
}
/** packPlan's inverse (no space: hitGrid makes the collision grid when it is first asked). */
export function unpackPlan(o) { o.past = whole(o.past) || []; o.drawn = whole(o.drawn) || o.roads; o.marked = whole(o.marked) || o.roads; o.roads.forEach((r, i) => { if (o.w[i] != null) r.w = o.w[i]; if (o.ln?.[i]) r.ln = o.ln[i]; soften(r, o.soft?.[i]); }); return o; }
