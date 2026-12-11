// C14 street detail (pure: no DOM, no three.js; node-tested by detail.test.mjs): the street tiles of
// web/data/game/streets.json (pipeline/build/game_streets.py: a mini scene per z12 tile, 800 m, in local metres from
// the tile's centre, frame = the country layer's map units × 200) read by range from their PMTiles archive, and each
// turned into its ground plan with the scenes' own code: the roads fitted between the mapped buildings and the ML
// footprints that clash dropped (world/streets.js fitScene), the clearance space (core/space.js), street furniture
// (world/place.js furniture) and trees from the country layer's land use, every one off carriageways, buildings and
// water. What the tile sends as context (its neighbours' buildings near the edge, roads and water beyond it) takes
// part in the fit and the checks, never in what is drawn.
import { fitScene } from "../world/streets.js";
import { furniture, FURNITURE } from "../world/place.js";
import { createSpace, widthOf, lanesOn, rowEdges } from "../../../core/space.js";
import { decodeRoads, DRIVEN } from "../../../core/roads.js";
import { buildGraph } from "../../../core/graph.js";
import { signalHeads, crossingSpots } from "../world/heads.js";
import { rng, hashStr } from "../../../core/util.js";
import { check, thingProbe } from "../../../core/rules.js";
import { E, url, configure as configureArchive, M_PER_UNIT, getTile } from "./archive.js";
export { M_PER_UNIT, TILE_UNITS, loadManifest, archiveUrl, getTile, select, forget } from "./archive.js";
let rulesP = null;

/** Tests (or node tools) set {fetch, base, search, host} or {load(x, y) → tile json | null}. */
export function configure(o) { configureArchive(o); rulesP = null; }

/** → Promise<{infer, map}>: web/data/catalog/infer.json (the illustrative rules) and osm_map.json (archetype → stand-in
 *  shape), each null when absent (then the scenes' defaults: FURNITURE, the national roof picks, the 3 tree shapes). */
export function loadRules() {
  rulesP ??= Promise.all(["data/catalog/infer.json", "data/catalog/osm_map.json"].map((p) => (E().fetch ? E().fetch(url(p)).then((r) => (r.ok ? r.json() : null)) : Promise.resolve(null)).catch(() => null)))
    .then(([infer, map]) => ({ infer, map, groups: standInGroups(map) }));
  return rulesP;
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

/** The scene square seen from a tile: hole {h (the square's half, m), m: [a, b, c, d, e, f] (tile metres → scene
 *  metres: sx = a x + b y + e, sy = c x + d y + f), ends?: [[sx, sy, cls, w?]] (the scene's road ends on its edge, w its drawn width)} →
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
 *  so the two meet exactly, at the square's width there when the end carries one (stitch: {n, max} m moved). */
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
      if (H.ends[k][3] > 0) r.w = H.ends[k][3]; // (and its width: the square's drawn one, over this ≤ 10 m fitted piece)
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
 * there; its road ends on the edge, which the tile's roads meet), clsAt(x, y) → land-use class at local metres (the country layer's z9 grid) or null}.
 * → {T, half, roads (the fitted pieces drawn: inside the tile, outside the hole), buildings, ms (the footprints
 * drawn), space (core/space over everything the tile knows: the checks), furniture {trees, poles, lamps}, trees
 * [[x, y, kind 0 broadleaf | 1 tall | 2 round]], look (the tile's look rows), core (its road graph doc), stats}.
 */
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

export function plan(T, { hole: hole0 = null, clsAt = null, rules = null } = {}) {
  const hole = holeOf(hole0), inBox = (_, x, y) => !!hole && hole.inside(x, y), stitch = { n: 0, max: 0 };
  const H = T.half_m, ms0 = T.buildings_ms || [], [nb, nm] = T.ctx || [(T.buildings || []).length, ms0.length];
  // the ML footprints in one order on every tile (by their first vertex in the shared frame): two tiles weigh a clash
  // between one's own and the other's the same way, so never both are kept
  const gx = (T.map?.x || 0) * M_PER_UNIT, gy = -(T.map?.y || 0) * M_PER_UNIT, gk = (r) => Math.round((r[3] + gy) * 10) * 1e9 + Math.round((r[2] + gx) * 10);
  const C = { half_m: H, roads: T.roads || [], buildings: T.buildings || [], buildings_ms: ms0.slice().sort((a, b) => gk(a) - gk(b)), water: T.water || [], land: T.land || [], holes: true, rivers: T.rivers || [], rail: T.rail || [] };
  const fit = fitScene(C);
  // (the fit keeps the pad's water: a footprint across the tile's edge into a neighbour's lake; what the tile plants and
  // draws is its own square's: ownRings)
  C.water = ownRings(C.water, H); C.land = ownRings(C.land, H);
  if (fit.rail) C.rail = fit.rail;
  const keptMs = new Set(fit.buildings_ms);
  const spaceMs = [...fit.buildings_ms, ...ms0.slice(nm).filter((r) => !keptMs.has(r))];
  const space = createSpace({ ...C, buildings: fit.buildings, buildings_ms: spaceMs }, { roads: fit.roads });
  const own = new Set(ms0.slice(0, nm));
  const keep = (r) => { const [x, y] = mid(r); return Math.abs(x) <= H && Math.abs(y) <= H && !inBox(hole, x, y); };
  const buildings = fit.buildings.slice(0, nb).filter(keep), ms = fit.buildings_ms.filter((r) => own.has(r) && keep(r));
  // lanes for the markings (geom.js markings) from the tile's own core edges; the widths stay the class's: a road's
  // context copy in the next tile has no edge there (or differs at the ±440 m slice midpoint), and both tiles must fit it alike
  let edges = null, core = null;
  if (T.core?.ways) try { core = decodeRoads(T.core); edges = rowEdges(C.roads, core.edges); } catch { /* an older tile: class rules */ }
  for (const r of fit.roads) if (r[0] <= 3) r.ln = lanesOn(edges?.get(r.src), r[0], widthOf(r), rules?.infer?.lanes || undefined);
  const box = [-H, -H, H, H], roads = clipRows(fit.roads, box, hole, stitch);
  const seed = hashStr(`st:${T.z}/${T.x}/${T.y}`);
  const IF = rules?.infer, MAP = rules?.map, FU = IF?.furniture || FURNITURE;
  const fu = furniture({ half_m: H }, roads, space, rng(seed), FU), out = (p) => !inBox(hole, p[0], p[1]);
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
      if (!si || id === "prop.street.traffic_light") continue; // (the lights: one per approach of the junction, systems/signals.js)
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
  const trees = [], life = [];
  if (clsAt) for (let j = 0; j < (2 * H) / 100; j++) for (let i = 0; i < (2 * H) / 100; i++) {
    const x0 = -H + i * 100, y0 = H - (j + 1) * 100, c = clsAt(x0 + 50, y0 + 50), d = TREES[c] || 0;
    if (!d) continue;
    const n = Math.floor(d) + (h01(T.x * 8 + i, T.y * 8 + j, 1) < d % 1 ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const x = x0 + h01(i, j, k * 2 + seed) * 100, y = y0 + h01(j, i, k * 2 + 1 + seed) * 100;
      if (inBox(hole, x, y) || space.clear(x, y) < 1.5 || space.hit(x, y, 1.5) || space.rail(x, y) < 1.5 || !space.dry(x, y, 2.5)) continue; // (off the water all round: a shore one tile clips a little differently from the next)
      trees.push([x, y, c === 4 || c === 12 ? 2 : k % 3 === 0 ? 1 : 0]);
    }
    const L = LIFE[c];
    if (L) for (let k = 0, n = L[0]; k < n; k++) { // (the regional life's slots: clear of everything by their radius)
      const r = L[1], x = x0 + r + h01(i, j, k * 2 + 77 + seed) * (100 - 2 * r), y = y0 + r + h01(j, i, k * 2 + 78 + seed) * (100 - 2 * r);
      if (Math.max(Math.abs(x), Math.abs(y)) > H - r - 30 || inBox(hole, x, y) || space.clear(x, y) < r + 3.5 || space.hit(x, y, r + 1) || space.rail(x, y) < r + 3 || !space.dry(x, y, r + 2)) continue;
      life.push(x, y, c, k, r); // (flat: x, y, class, slot, radius per slot)
    }
  }
  // the junction furniture, as the squares have it (world/heads.js, world/spots.js): the lights per approach of a signalled
  // junction (their controller's phase: the graph the tile's sim drives, origin `at` in the shared frame, so a neighbour
  // gives a junction the same phases), the zebras (mapped crossings, inferred on signalled approaches); each tile its own
  // (in its square, outside the hole: the square has its own). The signs and plates: detail/draw.js tileSigns.
  const mine = (x, y) => Math.abs(x) <= H && Math.abs(y) <= H && !inBox(hole, x, y);
  let heads = [], zebras = [];
  if (core) {
    const g = buildGraph([], { core: decodeRoads(T.core, DRIVEN), at: [gx, gy] });
    heads = signalHeads(g, { keep: (n) => mine(g.nodes[n].x, g.nodes[n].y), clear: (x, y) => space.clear(x, y) }).map(({ x, y, h, sx, sy, off, ax }) => ({ x, y, h, sx, sy, off, ax }));
    const road = (x, y) => {
      const n = space.road.nearest(x, y, 6), r = n?.row;
      if (!r || n.d > n.hw + 1) return null;
      const dx = r[n.i + 2] - r[n.i], dy = r[n.i + 3] - r[n.i + 1], L = Math.hypot(dx, dy) || 1;
      return { hw: n.hw, ux: dx / L, uy: dy / L };
    };
    zebras = crossingSpots(g, { keep: mine, road, rule: IF?.zebra || undefined });
    if (zebras.some((z) => z.src === "inferred")) used[IF?.zebra?.rule || "z.signal_approach"] = zebras.filter((z) => z.src === "inferred").length;
  }
  for (const [x, y, k] of trees) things.pts.push([treeList[k % treeList.length], x, y, x * 7.1 + y, "illustrative", null]);
  nature.illustrative += trees.length;
  if (trees.length) used["f.landuse_trees"] = trees.length;
  // core/rules.js has the last word (the validator's probe)
  things.pts = things.pts.filter((t) => { if (!check(thingProbe(t, space)).length) return true; dropped[t[0]] = (dropped[t[0]] || 0) + 1; nature[t[4]]--; return false; });
  for (const r of [...buildings, ...ms]) if (r[1] >= 10) { const id = T.infer?.[r[1] - 10]; if (id) used[id] = (used[id] || 0) + 1; }
  return { T, half: H, water: C.water, land: C.land, roads, buildings, ms, space, heads, zebras, fitted: fit.roads, all: fit.buildings.concat(fit.buildings_ms), furniture: fur, trees, life: Float32Array.from(life), things, roofs, look: T.look || null, core: T.core || null,
    stitch, stats: { nature, rules: used, dropped, roads: roads.length, km: roads.reduce((s, r) => { let L = 0; for (let i = 1; i + 3 < r.length; i += 2) L += Math.hypot(r[i + 2] - r[i], r[i + 3] - r[i + 1]); return s + L / 1000; }, 0), buildings: buildings.length, ms: ms.length, trees: trees.length + fur.trees.length, poles: fur.poles.length, lamps: fur.lamps.length, lights: heads.length,
      zebras: { osm: zebras.filter((z) => z.src === "osm").length, inferred: zebras.filter((z) => z.src === "inferred").length } } };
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
  return { T: { z: p.T.z, x: p.T.x, y: p.T.y, half_m: p.T.half_m, map: p.T.map, region: p.T.region, settlement: p.T.settlement }, half: p.half, roads: p.roads, w: p.roads.map((r) => r.w ?? null), ln: p.roads.map((r) => r.ln ?? null),
    buildings: p.buildings, ms: p.ms, water: p.water || [], rivers: p.T.rivers || [], all: p.all, furniture: p.furniture, trees: p.trees, life: p.life, things: p.things, roofs: p.roofs, look: p.look, core: p.core, stats: p.stats, stitch: p.stitch,
    heads: p.heads, zebras: p.zebras };
}
/** One tile planned from a message {x, y, hole, cls (land-use classes of its 100 m cells, rows from the north)}
 *  → packPlan(…) or null (no tile there): the worker's job, or the main thread's when there is no worker. */
export async function planTile(m) {
  const T = await getTile(m.x, m.y);
  if (!T) return null;
  const rules = await loadRules();
  const H = T.half_m, N = (2 * H) / 100, cls = m.cls;
  return packPlan(plan(T, { hole: m.hole, rules, clsAt: cls ? (x, y) => cls[Math.floor((H - y) / 100) * N + Math.floor((x + H) / 100)] ?? null : null }));
}
/** packPlan's inverse (no space: hitGrid makes the collision grid when it is first asked). */
export function unpackPlan(o) { o.roads.forEach((r, i) => { if (o.w[i] != null) r.w = o.w[i]; if (o.ln?.[i]) r.ln = o.ln[i]; }); return o; }
