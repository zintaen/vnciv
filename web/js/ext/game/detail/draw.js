// C14 street detail in 3D (a lazy chunk: stream.js loads it when the player nears the scene square's edge): the street
// tiles around the player outside the square, planned off the main thread (worker.js: tiles.js planTile) and drawn in
// idle slices of ≤ SLICE_MS with the scenes' own shapes and rules (geom.js buildings with the look's facade and roof
// rules, world.js's street ribbons, the things of the tile as their catalog archetypes' stand-ins: OSM trees, lamps, poles,
// wires, stops, shop signs … and the illustrative fill (tiles.js plan things)), faded in over FADE like the country layer's tiles;
// each near tile's own shared sim (core/simclient.js on its core road graph: the same agents for the same tile and time
// on every screen), its buildings in the player's collision and its roads in the driving graph. Once a tile is in, the
// country layer's house boxes, trees and road strips step aside there (mask.js). Tiles live in the country layer's
// frame (map metres from the scene's map point) under its root, which turns them into the scene's frame (logic.js
// frameOf); the player's coordinates (hit, nearRoad, agents) are scene metres. Ranges are map units (×200 m).
import { NoBlending,
  AdditiveBlending, CanvasTexture, MeshBasicMaterial, SRGBColorSpace, ClampToEdgeWrapping, PlaneGeometry,
  Box3, BufferAttribute, BufferGeometry, CylinderGeometry, Group, IcosahedronGeometry, InstancedMesh, Mesh, MeshLambertMaterial, MeshStandardMaterial, Color, DoubleSide, BoxGeometry, ConeGeometry,
  InstancedBufferAttribute, LineSegments, Matrix4, Quaternion, Vector3,
} from "../../../vendor/three/three.module.js";
import { behind } from "../world/behind.js";
import { deckMat, decksGeo, decksOf } from "../world/decks.js";
import { shoreFeet } from "../world/stilts.js";
import { farCrown } from "../world/meshes.js";
import { typicalFronts } from "../world/typical.js";
import { geo, NIGHT, freeGeoScratch, ROAD, WALK, KERB, KERB_TOP, WATER, cachedFacade, holed, farWindows, seeThrough, merge, M, tmpM, tmpQ, tmpS, tmpP, UP, wireMat } from "../world/materials.js";
import { mirror } from "../look/sky.js";
import { guidePosts } from "../world/guide_posts.js";
import { topOf, roofLevel, buildings as geomBuildings, giveWays, markPaint, ribbons, ribbonSteps, planMesh, cutBanks, cutFloor, floorPieces, trimmed, floorSeen, paintedOnce, fillBanks, markings, zebraBands, polygons, canopies, offsetRow, MAT, roadIndex } from "../geom.js";
import { heightOf, pathOf, along, lookTags, blocker } from "../logic.js";
import { corners, redLamps, TALL } from "../world/redlamps.js";
import * as D from "./tiles.js";
import { hideCovered, DET, MAXR, setFree, setMaskFrame, outsideSquare } from "./mask.js";
import { cutTiles, dropCut, putCut, rimCut, STAYS } from "./tilecut.js";
import { bankFace } from "./bankface.js";
import { FLOAT_M, KINDS, LONE_M, OPEN_M, afloat, apart as housesApart, besideWood, cellWet, kindAt, openWater, paintSquare, knownTrees, parkTrees, shoreLines, bare, bushes, yardOf } from "./groundpaint.js";
import { dress, farShapes, kitPatch, slimBy, tallerBy, relevel, spread, unspread, dropPainted, rmBind, varyCopies, instanceAt, putInstance, RMU, LODU, BATCHU } from "../assets.js";
import { track } from "../look/shade.js";
import { SURF, surfaced } from "../lmdraw.js";
import { hangers, occupancy, offDecks, onDeck, POST_R, SIG_R } from "../world/place.js";
import { headState, linesBy, onlyBy, zebraHead } from "../world/heads.js";
import { crossSigns, planCrossings, railMarks } from "../world/crossings.js";
import { holeMat } from "../world/holes.js";
import { portals, postsOf } from "../world/portals.js";
import { armsOf, drawCrossings, roundOf } from "../world/crossing_parts.js";
import { drawCulverts, headBoxes, lidAt, mouthsOf } from "../world/culvert_parts.js";
import { signSpots } from "../world/spots.js";
import { plateOf, signDoc, signOf } from "../../../core/signs.js";
import { bindLaw, lawRows, settleSigns, soundRows } from "../../../core/law.js";
import { offJunctions } from "../world/mouths.js";
import { addRamps, trackDrops } from "../../../core/kerbs.js";
import { apron, apronGeo, apronIn, bareEdges, edgesOf, goesOn, REACH, strip, underfoot } from "../world/apron.js";
import { bars, medians } from "../world/medians.js";
import { duck, fitBeside, middles } from "../world/middles.js";
import { tileIron } from "../world/road_surface.js";
import { ensureMapillaryForTile, junctionsOf, loadMapillarySigns, mapillaryTileSpots } from "../world/mapillary.js";
import { fenceGrid, HALF } from "./fences.js";
import { thingClass, thingRadius } from "../../../core/rules/contact.js";
import { detailWorker } from "./spawn.js";
import { buildBuildings, gridHeight } from "./worker.js";
import { decodeRoads, DRIVEN, signInfo } from "../../../core/roads.js";
import { buildGraph } from "../../../core/graph.js";
import { decks as deckTops, isLevel, LEVEL_UP, profileSteps, pinned, tiedDecks, toldHeights } from "../../../core/profile.js";
import { byMain, inRing, ringArea, polyGrid, riverGrid, segGrid, wetOf, sunkSides, surfaceOf, levelRoads, cutOf, rowEdges, tileRowEdges, deepWays, mouthFade, holds, KERB_M, PAVE, PAVE_FLAT, SIDEWALK, sideOf } from "../../../core/space.js";
import { aside, byMetre, drawnClear, planLift, postClear, streetAt, streetPlan, streetTop } from "../../../core/streetplan.js";
import { createSharedSim } from "../../../core/simclient.js";
import { free, hashStr, reflectance as hex3 } from "../../../core/util.js";
import { densify, inOutlines } from "../landmarks.js";
import { askAgain, refused } from "../../../app/refetch.js";
import { trunkRadius } from "../world/tree_numbers.js";
import { ownShape, treeForm } from "../world/treeform.js";
import { createStreets, mouths } from "../measured/stream.js";
import { levelled } from "../measured/frame.js";
import { digWaters, NODE, fitBank, meetTown, seaLine, waterLevels } from "./waterline.js";
import { layRails, railGeometry, trussRuns } from "./rails.js";
import { stony } from "./ballast.js";
import { drawRailworks, trussParts, tunnelParts } from "../world/railworks_parts.js";
import { asRivers, bedsOf, brooks, layStreams } from "./streams.js";
import { deckRim, detectOsmBridges, bridgeStructures, sunkDecks, BRIDGE_SIDEWALK, railWall } from "../world/bridges.js";

/** Draw / simulate ranges (map units): tiles within `r` are drawn (dropped past 1.3 × r), sims within `sim`. */
export const RANGE = { r: 6, sim: 2.5 };
export const LIFT = 0.35; // m: the street layer over the country terrain (its 100 m triangles under 10 m pieces)
const PAINTED = 0.03; // m the painted ground (floorMesh) lies over the bare one
const DOWN = 0.1; // of LIFT: how much lower the yards and the water lie than the street layer
const FOOT = [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]]; // m round a crown's foot that is dry ground (a mangrove stands in the water)
export const LIFT_RAMP = 40; // m: none at the scene square's edge (the square's own fine ground on both sides, its streets at the same height: no step), full this far out
export const FADE = 0.7, SLICE_MS = 8, STEP_MS = 2; // (s; ms of main-thread work per idle slot, and per step within it)
/** … and how long a slot may be that came only after `waited` ms: a tenth of that. A slow machine has a slot at every 600 ms and did one step of a street tile's hundreds in it: two minutes on, not one tile stood. */
export const sliceOf = (waited, near = false) => Math.max(SLICE_MS, Math.min(60, waited / (near ? 3 : 10)), waited / 10); // (near: a third, for the square the player stands on. 60 ms at most, but where frames are over 600 ms apart a tenth all the same: with a frame in 3 s the squares had 1 % of the time, and at an avenue of TP.HCM two of ten stood after seven minutes)
function gone() { free(this.array); this.array = null; } // (an array once uploaded: core/util.js free)
const CANOPY = [1.55, 1.5, 1.25]; // (the country's canopy over its wood's colour: tile-hills.js LOOK.wood, its mean)
const AFAR = { geo: null }; // (shared: a wood's tree from afar)
const POOL = { geo: null, mat: null, head: null, lit: null }; // (shared: the tiles' lamp light, a disc on the ground and the lit head)
/** A pavement or a kerb without what lies past this square's side (H m from its middle) on a carriageway of the next square's: lane(x, y). (A row ends some metres on, at the end of its own piece:
 *  where the street's other carriageway ends sooner, its inner pavement lay as a slab of 3 x 5 m on the next square's lanes: Nguyễn Văn Cừ in TP.HCM.) */
export function ownSide(b, H, lane) {
  const M = b.position.length / 3, F = Object.entries(b).filter(([k, v]) => k !== "index" && ArrayBuffer.isView(v)).map(([k, v]) => ({ k, v, w: v.length / M, more: [] })), I = [];
  let n = M; const P = F.find((f) => f.k === "position"), at = (f, i, d) => (i < M ? f.v[i * f.w + d] : f.more[(i - M) * f.w + d]), xy = (i) => [at(P, i, 0), -at(P, i, 2)];
  const mid = (i, j) => { for (const f of F) for (let d = 0; d < f.w; d++) f.more.push((at(f, i, d) + at(f, j, d)) / 2); return n++; };
  const lay = (t) => {
    const v = t.map(xy); if (![0, 1].some((k) => v.every((c) => c[k] > H - 0.01) || v.every((c) => c[k] < 0.01 - H))) return I.push(...t);
    const on = [[1, 1, 0], [0, 1, 1], [1, 0, 1], [1, 1, 1]].filter((w) => { const m = w[0] + w[1] + w[2]; return lane(...[0, 1].map((k) => (v[0][k] * w[0] + v[1][k] * w[1] + v[2][k] * w[2]) / m)); }).length; // (the middles of its sides and its own)
    if (on === 4) return; const L = [0, 1, 2].map((i) => Math.hypot(v[i][0] - v[(i + 1) % 3][0], v[i][1] - v[(i + 1) % 3][1])), i = L.indexOf(Math.max(...L)); if (!on || L[i] < 0.6) return I.push(...t);
    const m = mid(t[i], t[(i + 1) % 3]); lay([t[i], m, t[(i + 2) % 3]]); lay([m, t[(i + 1) % 3], t[(i + 2) % 3]]); // (partly on a lane: halved over its longest side)
  };
  for (let i = 0; i < b.index.length; i += 3) lay([b.index[i], b.index[i + 1], b.index[i + 2]]);
  if (n === M && I.length === b.index.length) return b;
  return { ...b, ...Object.fromEntries(F.map(({ k, v, more }) => { const q = new v.constructor(v.length + more.length); q.set(v); q.set(more, v.length); return [k, q]; })), index: Uint32Array.from(I) };
}

/** The small lamps of a town's streets where no lamp post found room (on the walls and the power poles there): one every 34 m, over the
 *  street's edge, none within 25 m of a post → [[x, y]…]. Illustrative: no source has them. */
export function alleyLamps(roads, H, posts) {
  const out = [], near = new Set(), cell = (x, y) => `${Math.round(x / 25)},${Math.round(y / 25)}`, hold = (x, y) => near.add(cell(x, y));
  for (const [, x, y] of posts) hold(x, y);
  for (const r of roads) {
    if (r[0] > 5) continue;
    let left = 12;
    for (let i = 1; i + 3 < r.length; i += 2) {
      const dx = r[i + 2] - r[i], dy = r[i + 3] - r[i + 1], L = Math.hypot(dx, dy) || 1, w = Math.max(0.6, D.widthOf(r) / 2 - 0.4);
      for (; left < L; left += 34) {
        const x = r[i] + (dx / L) * left - (dy / L) * w, y = r[i + 1] + (dy / L) * left + (dx / L) * w;
        if (Math.abs(x) < H && Math.abs(y) < H && !near.has(cell(x, y))) { hold(x, y); out.push([x, y]); }
      }
      left -= L;
    }
  }
  return out;
}
function poolMat() {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const x = c.getContext("2d"), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [k, v] of [[0, "#ffdca0ff"], [0.35, "#ffbe6e59"], [1, "#ffaa5a00"]]) g.addColorStop(k, v);
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new MeshBasicMaterial({ map: new CanvasTexture(c), color: "#ffcf90", transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
}
const LEAFY = new Set(["broad", "tall", "round", "flame", "bloom"]); // (SHAPES() with one round crown)
let CROWN = null, CROWN_MAT = null; // (shared: the 2.5D map's park trees)
const SMALL_R = 1.2; // map units (240 m): benches, bins, hydrants, signs, shop signs … are drawn only this near
const ROWS_PER_SLICE = 100; // buildings in the first geom.js call (a step; then ~STEP_MS of rows)

/** Is (x, y) of a street tile (its own metres) in its mapped water, its islands dry? */
const wetBy = (e) => (e.wet ??= drawnWater(e.plan));
/** Is there water of the tile's own at (x, y), as it is drawn: its waterways, over an island too, and its water areas but for the islands left out of them (islesOf; by all of the plan's own rings 200 of 1.5 million points of drawn water were dry). */
function drawnWater(p) { const W = p.inland || p.water || [], f = islesOf(p), G = polyGrid(W), dry = W.map((w) => polyGrid(f(w))), R = riverGrid(p.rivers); return (x, y) => { let on = R.clear(x, y, 1) < 0; if (!on) G.each(x, y, x, y, (k) => { on ||= inRing(W[k], x, y) && dry[k].inside(x, y) < 0; }); return on; }; }
/** The ground that the country's 100 m cells may take for water: the islands in the tile's own water, and those in the sea (their ponds stay water: wetBy). */
const islesAt = (e) => (e.isles ??= polyGrid([...(e.plan.land || []), ...(e.plan.coast || [])]));
/** What the ground of the tile e is painted from (groundpaint.js). */
export const paintOf = ({ plan: p, cls, cells, sea }, hollow = false) => ({ cover: p.T.cover || [], hollow, sea, sandy: D.offshore(p.T.x), at: [p.T.x, p.T.y], cells: cells || cls, rim: cells ? 2 : 0, near: p.seam ? p.all.concat(p.seam.near) : p.all, vil: p.seam?.vil, paths: p.T.paths, water: p.inland || p.water, land: p.land, isles: islesOf(p), rivers: p.rivers });
/** A plan by the sea: the sea is none of its water, and what the 100 m cells placed keeps off it: trees, the regional life's slots, what is put up by rule. In place. */
export function ashore(p, sea) {
  if (p.water) p.inland = p.water.filter((w) => { let n = 0, wet = 0; for (let v = 20 - p.half; v < p.half; v += 40) for (let u = 20 - p.half; u < p.half; u += 40) if (inRing(w, u, v)) { n++; if (sea(u, v) === true) wet++; } return !(wet > n / 2); }); // (the sea mapped as an area: the country's ground draws it; laid over the shore's slope in a few triangles the sand stood through it. The bridges still ask p.water)
  p.trees = p.trees.filter(([x, y]) => sea(x, y, true) !== true); if (p.things) p.things.pts = p.things.pts.filter((t) => t[4] !== "illustrative" || sea(t[1], t[2], true) !== true);
  if (p.life) { const L = []; for (let i = 0; i < p.life.length; i += 5) if (sea(p.life[i], p.life[i + 1], true) !== true) L.push(...p.life.slice(i, i + 5)); p.life = Float32Array.from(L); }
}
const placeOf = (e) => (e.plan?.T ? [e.plan.T.x, e.plan.T.y] : null);
/** Is water drawn at (u, v) of the tile e, whatever leads over it: 2 the tile's own, 1 the sea (the country's shore line knows the place, stream.js shoreOfSquare) or the country's cells, 0 none. */
const waterAt = (e, u, v) => { if (wetBy(e)(u, v)) return 2; const sea = e.sea?.(u, v) ?? null; return sea ?? !(islesAt(e).inside(u, v) >= 0 || !cellWet(e.cells || e.cls, e.H, u, v, e.cells ? 2 : 0, placeOf(e)) || kindAt(e.plan.T.cover || [], u, v)) ? 1 : 0; };
/** Do the feet at (u, v) of the tile e {plan, cls, H} find water: 2 the tile's own (its OSM water areas and waterways as drawn), 1 the country's 100 m cells that are drawn as water,
 *  -1 a street over it or the ground painted round a house, dry; 0 no water. (tools/drawn_feet.mjs counts it against what is drawn) */
export function swims(e, u, v) {
  const water = waterAt(e, u, v), mapped = water === 2; if (!water) return 0; const sea = mapped ? null : e.sea?.(u, v) ?? null; // (an island in the water, a park or a wood on its shore: the country's cells do not know them, their ground is painted)
  return trod(e, u, v, mapped || sea) ? -1 : mapped ? 2 : 1;
}
/** Is (u, v) of the tile e on a street, or (not in deep water) on the ground painted round a house? */
export function trod(e, u, v, deep = false) {
  e.dryBy ??= segGrid(e.plan.roads, (r) => D.widthOf(r) / 2 + 2); if (!e.yards) { const c = e.cells || e.cls, on = (r) => afloat(c, e.H, r, e.cells ? 2 : 0); [e.yards, e.lone] = housesApart(e.plan.all.filter((r) => !on(r))).map((L) => polyGrid(L, 2)); e.piers = polyGrid(e.plan.all.filter(on), 2); }
  return e.dryBy.clear(u, v, 1) < 0 || (!deep && (e.yards.touch(u, v, yardOf(e.plan.all, bare(e.cells || e.cls, e.H, u, v, e.cells ? 2 : 0, placeOf(e)))) || e.lone.touch(u, v, LONE_M) || e.piers.touch(u, v, FLOAT_M)));
}
const turned = (r) => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; if (a >= 0) return r; const o = []; for (let i = r.length - 2; i >= 0; i -= 2) o.push(r[i], r[i + 1]); return o; };
/** plan p → (water ring) → the islands in it, for geom.js polygons. Not the banks under roads: there the road lies over the water. */
export function islesOf(p) {
  const near = segGrid(p.roads, (r) => D.widthOf(r) / 2), bank = (r) => { for (let i = 0; i < r.length; i += 2) if (near.clear(r[i], r[i + 1], 12) > 6) return false; return true; };
  const k = p.half - 0.002, inn = (v) => Math.max(-k, Math.min(k, v)), L = (p.land || []).filter((r) => !bank(r)).filter((r, i, all) => all.findIndex((q) => q.length === r.length && q[0] === r[0] && q[1] === r[1]) === i).map((r) => r.map(inn)); // (a lake mapped twice has its islands twice: cut out of it twice they were water again; 2 mm off the square's edge, where water and island are cut alike)
  return Object.assign((w) => L.filter((r) => { if (ringArea(r) > 0.999 * ringArea(w)) return false; let n = 0; /* (another water fills this hole: it is no island in itself) */ for (let i = 0; i < r.length; i += 2) if (inRing(w, r[i], r[i + 1])) n++; return n > r.length / 4; }), { rings: L, dry: [...L, ...(p.coast || [])].map(turned) }); // (dry: all that stands out of the country's water, wound alike, for one clip)
}
/**
 * createDetail({root (the country layer's Group), base() → m over the sea that every height here is less by, ground(X, Y) → [height m less base, level] | null (stream.js
 * groundAt, map metres), clsAt(mx, my) → Promise<land-use class | null>, frame() → {x, y} map units, frameF() → the
 * scene's frameOf, half() → the scene square's half (m), ends() → its road ends on the edge [[x, y, cls]], look() →
 * the world's facade materials or null}) → {update(mx, my, how), hit(x, y, r), nearRoad(x, y, d), agents(px, py, t,
 * budget, obstacles, out, r), dispose(), stats, count}.
 */
const VERGE_C = "#9a8a6c", BANK_C = "#64793f", TOP = { 1: "#8f8d86", 2: "#9c8462" }; // (trodden earth; a road of concrete, of earth or gravel: tiles.js TOP)
export function createDetail(o) {
  const R = RANGE, reach = () => o.reach?.() ?? [R.r, R.r, R.r], root = new Group(); // reach: [half-width, half-height, radius] (map units) drawn round the point
  let lastReach = 0;
  root.name = "street detail"; o.root.add(root);
  let manP = null, dead = false, busy = false, last = null, frameKey = "", pumping = false, mlyLayer = null;
  const tiles = new Map(); // "x/y" → {key, x, y, ox, oy, H, d, plan, g, fa, gen, born, died, shown, sim, drive, grid}
  const stats = { tiles: 0, buildings: 0, km: 0, builds: 0, buildMs: 0, sliceMax: 0, stepMax: 0, step: null, sims: 0, agents: 0, stitched: 0, stitchMax: 0, worker: false, mapillary: 0, steps: {} };
  loadMapillarySigns().then((layer) => {
    if (dead || !layer || (!layer.features.length && !layer.shards?.length)) return;
    mlyLayer = layer;
    for (const e of tiles.values()) {
      if (e.plan?.signs) { e.plan.signs = null; if (e.L) delete e.L.signs; }
    }
  }).catch(() => {});
  // shared textures and one shared static material set across all street tiles (no fragment discard so SwiftShader keeps Early-Z)
  const px = o.lodTier?.() === "clean" ? 64 : 128;
  const kinds = [["shop", 11], ["plain", 12], ["house", 13], ["apt", 14], ["glass", 15]].map(([k, s]) => cachedFacade(o.renderer, k, px, s));
  let pbrIdx = 0, rulesCache = null;
  D.loadRules().then((r) => { rulesCache = r; }).catch(() => {});
  const tileFade = (m) => m;
  let lastTex = null;
  // the map's 2.5D view (o.windows(kind) → the share of that kind's windows lit now): each window lit or not on its own
  // and in its own light, by its place on the wall and its building's paint, not the texture's one repeated pattern
  const WIN = { shop: { value: 1 }, plain: { value: 1 }, house: { value: 1 }, apt: { value: 1 }, glass: { value: 1 } };
  const windowed = (m, kind) => {
    const f = m.onBeforeCompile, key = m.customProgramCacheKey;
    m.onBeforeCompile = (s, r) => {
      f?.call(m, s, r); s.uniforms.uWin = WIN[kind];
      s.fragmentShader = s.fragmentShader.replace("void main() {", "uniform float uWin;\nvoid main() {").replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
{ vec2 wc = floor(vEmissiveMapUv * 8.0); float wb = fract(sin(dot(vColor.rgb, vec3(91.7, 37.3, 53.1))) * 4375.5), wr = fract(sin(dot(wc, vec2(12.99, 78.23)) + wb * 61.0) * 43758.5), wh = fract(wr * 7.13 + wb);
  vec3 wt = wh < ${kind === "glass" ? "0.2" : "0.5"} ? vec3(1.0, 0.74, 0.44) : wh < 0.85 ? vec3(1.0, 0.86, 0.66) : vec3(0.74, 0.87, 1.0);
  vec2 wf = fwidth(vEmissiveMapUv * 8.0); float far = smoothstep(0.25, 0.7, max(wf.x, wf.y)); // (windows under ~2 px: their mean, no sparkle)
  totalEmissiveRadiance = max(max(totalEmissiveRadiance.r, totalEmissiveRadiance.g), totalEmissiveRadiance.b) * mix(wt * step(wr, uWin) * (${kind === "glass" ? "0.15 + 0.45" : "0.45 + 0.6"} * fract(wr * 13.7)), vec3(1.0, 0.82, 0.6) * uWin * ${kind === "glass" ? "0.35" : "0.7"}, far); }`);
    };
    if (m.metalness) { m.metalness = 0; m.color.setScalar(3); } // (dark glass, metal with no sky to mirror: black)
    m.customProgramCacheKey = () => `${key.call(m)}|win-${kind === "glass"}`;
    return m;
  };
  const TONE = { value: 0 };
  const HALF = { value: 0 }; // (the scene square's half, m: a tile's painted ground ends there, the square's own begins)
  const LAP = { value: 0 }; // (the tiles' streets go on so far under the square's: 0.6 m)
  const SQUARE = { value: 0 }; // (the scene square's half and the water it has round it, m: the tiles' is not drawn inside it)
  const mats = (() => {
    const fac = [];
    const prep = (m, fn) => { m.userData.look = false; holed(m); fn?.(m); return tileFade(m); };
    [MAT.SHOP, MAT.PLAIN, MAT.HOUSE, MAT.APT, MAT.GLASS].forEach((k, i) => {
      fac[k] = prep(k === MAT.GLASS
        ? new MeshStandardMaterial({ vertexColors: true, map: kinds[i].map, emissiveMap: kinds[i].lit, emissive: new Color("#ffffff"), emissiveIntensity: 0, roughness: 0.22, metalness: 0.45, envMap: null, envMapIntensity: 0.9, roughnessMap: null })
        : new MeshLambertMaterial({ vertexColors: true, map: kinds[i].map, emissiveMap: kinds[i].lit, emissive: new Color("#ffffff"), emissiveIntensity: 0 }),
      k !== MAT.GLASS ? (m) => surfaced(m, SURF.plaster, "wall") : null);
      if (o.windows) windowed(fac[k], Object.keys(WIN)[i]);
      if (k === MAT.PLAIN) fac[k].userData.wall = true, typicalFronts(farWindows(fac[k], o.windows ? WIN.plain : NIGHT.uWindows, !!o.windows), o.windows ? WIN.plain : NIGHT.uWindows);
    });
    fac[MAT.ROOF] = prep(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), (m) => surfaced(m, SURF.plaster)); // (the scene's surfaces: houses.js, systems/ground.js)
    fac[MAT.PITCH] = prep(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), (m) => surfaced(m, SURF.rooftile, "roof"));
    fac[MAT.DETAIL] = prep(new MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.6, side: DoubleSide, forceSinglePass: true, depthWrite: false, roughness: 0.38, metalness: 0 })); // (a greenhouse's film, geom.js film(): the plain blocks draw nothing else with it; no depth of its own: the ribs, the beds and the far film show through)
    for (const [k, p] of [[MAT.SHOP, 0.82], [MAT.PLAIN, 0.9], [MAT.HOUSE, 0.86], [MAT.APT, 0.8], [MAT.ROOF, 0.93], [MAT.PITCH, 0.72]]) fac[k].userData.pbr = { roughness: p };
    const flat = (u, f = -1) => { const m = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: u }); m.userData.look = false; return m; };
    const layer = { water: outsideSquare(tileFade(mirror(flat(-1)) /* (before the bed, 0.6 m under it: from 1600 m a step of the depth is 1.5 m, and the bed's brown came through) */), SQUARE), walk: tileFade(surfaced(flat(-2), SURF.paving)), kerb: tileFade(surfaced(flat(-3), SURF.slab)), verge: bankFace(tileFade(surfaced(flat(-2), SURF.soil))), floor: Object.assign(bankFace(tileFade(surfaced(flat(2), SURF.soil))), { side: 0 }) /* (a cut's banks and the earth under it: from above alone, the end of a bank stood up beside a path as a dark board from behind) */, road: tileFade(surfaced(flat(-4), SURF.asphalt)), stones: tileFade(stony(flat(-4))), mark: tileFade(flat(-6)) };
    // (the painted ground writes no depth and comes after all that is not see-through: over a street that starts from the square's edge in its cut it lay as slivers of grass. The streets come after it, and end a little inside the square, under its own: along the edge the two are up to 0.2 m apart where a street crosses it aslant on a slope)
    if (!o.paint) for (const k of ["walk", "verge", "floor", "kerb", "road", "stones", "mark"]) { outsideSquare(layer[k], k === "floor" ? HALF : LAP); layer[k].transparent = true; layer[k].blending = NoBlending; }
    const thing = tileFade(seeThrough(new MeshLambertMaterial({ vertexColors: true })));
    const bridgeMat = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
    bridgeMat.userData.look = false; bridgeMat.userData.pbr = { roughness: 0.86 };
    const bridge = tileFade(surfaced(bridgeMat, SURF.slab, "wall") /* (laid on each face: from above alone the joints of the slabs ran down a pier as the grain of wood) */);
    const wire = tileFade(wireMat({ vertexColors: true })), fence = tileFade(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
    const kit = rmBind(new MeshLambertMaterial({ vertexColors: true })); kit.onBeforeCompile = kitPatch; kit.customProgramCacheKey = () => "kit"; kit.userData.gm = { ...kit.userData.gm, kit: {}, rm: RMU, lod: LODU, batch: BATCHU }; tileFade(kit);
    const kitTree = seeThrough(kit), wood = tileFade(holed(new MeshLambertMaterial({ vertexColors: true }), "", true));
    const all = [...new Set(fac.filter(Boolean)), ...Object.values(layer), thing, bridge, wire, fence, kit, kitTree, wood];
    for (const m of all) { delete m.userData.look; if (o.paint) { mapCodes(m); if (fac.includes(m)) mapTone(m); } track(m); }
    if (o.paint) for (const k in layer) layer[k].transparent = true; // (the map's 2.5D view: the flat map shows through the ground, veil() below)
    return { fac, layer, thing, bridge, wire, fence, kit, kitTree, wood, all };
  })();
  const clearStreetTex = () => {
    lastTex = null;
    for (const k of ["walk", "road"]) {
      const m = mats.layer[k];
      if (m.map || m.normalMap) { m.map = null; m.normalMap = null; m.needsUpdate = true; }
    }
  };
  const syncGlass = () => { // (the originals, never the look's twins: each mesh has its own list, shade.js swaps the materials in it)
    const lookMats = o.look?.(), wl = lookMats?.[MAT.SHOP]?.emissiveIntensity;
    if (wl != null) for (const k2 of [MAT.SHOP, MAT.PLAIN, MAT.HOUSE, MAT.APT, MAT.GLASS]) mats.fac[k2].emissiveIntensity = wl;
    if (o.windows) for (const k in WIN) WIN[k].value = o.windows(k);
    const gm = lookMats?.[MAT.GLASS], mg = mats.fac[MAT.GLASS];
    if (gm) {
      const nextEnv = gm.envMap || null, nextRough = gm.roughnessMap || null;
      if (mg.envMap !== nextEnv || mg.roughnessMap !== nextRough) { mg.envMap = nextEnv; mg.roughnessMap = nextRough; mg.needsUpdate = true; }
      mg.envMapIntensity = gm.envMapIntensity;
    } else if (mg.envMap) {
      mg.envMap = null; mg.needsUpdate = true;
    }
    const pm = lookMats?.[MAT.PITCH], mp = mats.fac[MAT.PITCH];
    if (pm && mp) {
      const nextMap = pm.map || null;
      if (mp.map !== nextMap) { mp.map = nextMap; mp.needsUpdate = true; }
    }
  };
  // the things' stand-in shapes (SHAPES below: the scenes' tree shapes, poles and lamps, and the rest of osm_map.json stand_in)
  const things = SHAPES();
  const M_ = D.M_PER_UNIT, F = () => o.frameF(), now = () => performance.now() / 1000;
  const measured = o.streets ? createStreets({ W: o.world, M: M_, frame: o.frame, F, half: o.half, lift: LIFT }) : null; // (the streets measured from photos, in the role-play)
  const centre = (x, y, H) => { const s = (H * 2) / M_, f = o.frame(); return [((x + 0.5) * s - f.x) * M_, (f.y - (y + 0.5) * s) * M_]; };

  /** The scene square seen from tile e (tiles.js holeOf's input) or null (not near): tile metres → scene metres. */
  function holeMsg(ox, oy, H) {
    const h = o.half(); if (!h) return null;
    const f = F(), [e0, f0] = f.toL(ox, oy), [ax, ay] = f.toL(ox + 1, oy), [bx, by] = f.toL(ox, oy + 1);
    const m = [ax - e0, bx - e0, ay - f0, by - f0, e0, f0], r = H * Math.SQRT2 + 1;
    if (Math.abs(e0) - r > h || Math.abs(f0) - r > h) return null;
    return { h, r: o.built?.(), m, ends: o.ends().filter(([x, y]) => Math.abs(x - e0) < H * 1.5 + 10 && Math.abs(y - f0) < H * 1.5 + 10) };
  }
  const inside = (ox, oy, H) => { const h = o.half(); if (!h) return false; const f = F(); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, b]) => { const [x, y] = f.toL(ox + a * H, oy + b * H); return Math.abs(x) <= h && Math.abs(y) <= h && !(Math.hypot(x, y) > (o.built?.() ?? Infinity)); }); };

  // --- planning & building geometry: the worker (or this thread when there is none) ------------------------------
  let W, seq = 0;
  const pending = new Map();
  function worker() {
    if (W === undefined) {
      W = typeof Worker !== "undefined" ? detailWorker() : null;
      if (W) {
        W.onmessage = (ev) => { const r = pending.get(ev.data.id); pending.delete(ev.data.id); r?.(ev.data); };
        W.onerror = () => { W.terminate?.(); W = null; for (const r of pending.values()) r({ error: "worker" }); pending.clear(); };
        W.postMessage({ type: "config", base: document.baseURI, search: location.search, host: location.hostname });
        stats.worker = true;
      }
    }
    return W;
  }
  function requestPlan(msg) {
    const w = worker();
    if (!w) return D.planTile(msg).then((plan) => ({ plan }), (e) => ({ error: String(e) }));
    return new Promise((res) => { const id = ++seq; pending.set(id, res); w.postMessage({ ...msg, id }); });
  }
  function requestBuildings(msg, xfer = []) {
    const w = worker();
    if (!w) return Promise.resolve({ geom: buildBuildings(msg) });
    return new Promise((res) => { const id = ++seq; pending.set(id, res); w.postMessage({ ...msg, type: "buildings", id }, xfer); });
  }
  /** A tile that failed (the line dropped, the worker stopped) is asked for again (app/refetch.js askAgain): kept so, its streets were missing until one had walked far away and back. */
  function lost(e, why) {
    console.warn("game: street tile", e.key, why); e.none = e.failed = true; e.plan = null; if (refused(why)) return;
    askAgain(() => { if (dead || tiles.get(e.key) !== e) return; e.none = e.failed = false; e.gen = null; e.bldgWait = false; drop(e); measured?.left(e.streets, e); e.streets = null; plan(e).catch((x) => lost(e, x)); }, (e.tries = (e.tries || 0) + 1));
  }
  /** The country's classes of a square's 100 m cells and of two more on every side, rows from the north. */
  async function cellsOf({ x, y, H }) {
    const s = (H * 2) / M_, cx = (x + 0.5) * s, cy = (y + 0.5) * s, N = (2 * H) / 100, cells = [];
    for (let j = -2; j < N + 2; j++) for (let i = -2; i < N + 2; i++) cells.push(await o.clsAt(cx + (-H + i * 100 + 50) / M_, cy - (H - j * 100 - 50) / M_));
    return cells;
  }
  let misses = 0; // (selections in a row without the tiles' manifest)
  async function plan(e) {
    const H = e.H, N = (2 * H) / 100, cells = await cellsOf(e);
    cells.splice(0, cells.length, ...(await D.shoreCells(cells, e.x, e.y, H)));
    if (dead || tiles.get(e.key) !== e) return;
    const cls = cells.filter((_, k) => { const i = k % (N + 4) - 2, j = Math.floor(k / (N + 4)) - 2; return i >= 0 && j >= 0 && i < N && j < N; }); e.cls = cls; e.cells = cells; // (cells: and two more on every side, for its seams: the next square's edge cells, and what they lie beside)
    const [r, near, sea] = await Promise.all([requestPlan({ x: e.x, y: e.y, hole: holeMsg(e.ox, e.oy, H), cls, streets: !!measured }), measured?.near(e.ox, e.oy, H, e, Group), o.shore?.(e.x, e.y, 2 * H)]);
    if (dead || tiles.get(e.key) !== e) { if (near) measured.left(near, e); return; } // (the tile itself is the mark: one laid anew in its place holds the streets on its own)
    if (near?.length) e.streets = near; // (at once: a tile without a plan lets them go too)
    if (r.error) return lost(e, r.error);
    if (!r.plan) { e.none = true; return; }
    e.plan = D.unpackPlan(r.plan); e.sea = sea ? Object.assign((u, v, any) => (islesAt(e).inside(u, v) >= 0 ? false : sea(u, v, any)), { raw: sea }) : null; if (sea) ashore(e.plan, e.sea); { const w = { water: e.plan.inland || e.plan.water, rivers: e.plan.rivers }; e.cells = openWater(e.cells, H, 2, w); e.cls = openWater(e.cls, H, 0, w); } if (near?.length) measured.planned(near, r.plan); // (an island's own outline is finer than the 25 m the line is kept in: a breakwater was cut through)
    stats.stitched += e.plan.stitch.n; stats.stitchMax = Math.max(stats.stitchMax, e.plan.stitch.max);
    pump();
  }

  // The 2.5D view's ground (water, footways, roads, marks, the painted floor) at one opacity over the flat map it lies exactly on
  // (ext/atlas25d/run.js groundOf): the colours cross over once, by the zoom alone. Being see-through, laid in the layers' own order.
  const laid = o.paint ? new Map(Object.values(mats.layer).map((m, i) => [m, i - 9])) : new Map(["floor", "walk", "verge", "kerb", "road", "stones", "mark"].map((k, i) => [mats.layer[k], -1.99 + i / 10])); // (the floor before the aprons, which write their depth and are clear in a wood: there the sky showed)
  let gk = 1;
  const tone = (k) => { TONE.value = k; };
  function veil(k) { if (k === gk) return; gk = k; for (const n in mats.layer) { mats.layer[n].opacity = k; mats.layer[n].visible = k > 0 && (n !== "water" || waterOn); } for (const e of [...tiles.values(), ...floors.values()]) if (e.paint) { e.paint.mt.opacity = k; e.paint.mt.visible = k > 0; } }
  let waterOn = true;
  /** The 2.5D map is a map still: it draws a colour as light as its code on the screen (core/util.js reflectance undone), or its roads turn black beside the 2D map. */
  function mapCodes(m) {
    const was = m.onBeforeCompile, key = m.customProgramCacheKey;
    m.onBeforeCompile = (s, r) => { was?.call(m, s, r); s.fragmentShader = s.fragmentShader.replace("#include <color_fragment>", "#ifdef USE_COLOR\ndiffuseColor.rgb *= pow(max(vColor.rgb, vec3(0.0)), vec3(1.0 / 2.2));\n#else\n#include <color_fragment>\n#endif"); };
    m.customProgramCacheKey = () => `${key?.call(m) || ""}|mapcodes`;
  }
  /** The map's 2.5D view: a block wears one of the map's own roof colours (ext/world/footprints.js ROOFS) by TONE, 1 … 0 (tone()). */
  function mapTone(m) {
    const was = m.onBeforeCompile, key = m.customProgramCacheKey;
    m.onBeforeCompile = (s, r) => { was?.call(m, s, r); s.uniforms.uMapTone = TONE; s.fragmentShader = s.fragmentShader.replace("void main() {", "uniform float uMapTone;\nvoid main() {").replace("#include <alphamap_fragment>", `{ float h = fract(sin(dot(vColor.rgb, vec3(91.7, 37.3, 53.1))) * 4375.5);
  vec3 c = h < 0.2 ? vec3(0.66, 0.44, 0.35) : h < 0.36 ? vec3(0.61, 0.40, 0.31) : h < 0.52 ? vec3(0.58, 0.44, 0.37) : h < 0.68 ? vec3(0.74, 0.70, 0.64) : h < 0.84 ? vec3(0.56, 0.65, 0.71) : vec3(0.64, 0.61, 0.56);
  diffuseColor.rgb = mix(diffuseColor.rgb, c * (vNormal.y > 0.5 ? 1.0 : 0.72), uMapTone); }
#include <alphamap_fragment>`); };
    m.customProgramCacheKey = () => `${key?.call(m) || ""}|maptone`;
  }
  /** Under the scene's square the picture ends at the water by the pixel: its dots are 1.6 m, and their soft edge hung out from the top of a quay, a veil over the wall and over who climbs it (Cần Thơ).
   *  At 0.75, not 0.5: there a sliver still hung out. Only where it ends within a dot or two: a house's soft yard on an island stays soft. */
  function shoreCut(m) {
    const was = m.onBeforeCompile, key = m.customProgramCacheKey();
    m.onBeforeCompile = (s, r) => { was?.call(m, s, r); s.fragmentShader = s.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
if (sampledDiffuseColor.a < 0.75) { float l = textureLodOffset(map, vMapUv, 0.0, ivec2(-1, 0)).a, r = textureLodOffset(map, vMapUv, 0.0, ivec2(1, 0)).a, u = textureLodOffset(map, vMapUv, 0.0, ivec2(0, 1)).a, d = textureLodOffset(map, vMapUv, 0.0, ivec2(0, -1)).a; if (max(abs(r - l), abs(u - d)) > 0.3) discard; }`); };
    m.customProgramCacheKey = () => `${key}-shore`;
  }
  /** A tile's ground as painted (groundpaint.js) → its mesh, e.paint its picture and material. hs: half the scene's square: cut out of it, or (only) all but it. */
  function floorMesh(e, src, hs, at, only = false) {
    const { H, ox, oy } = e, N = 512, N1 = (2 * H) / (only && !o.world?.()?.level ? 20 : e.streets?.length ? 10 : e.hilly ? 25 : 100), c = document.createElement("canvas"), ctx = c.getContext("2d"); c.width = c.height = N;
    paintSquare(ctx, N, H, src, src.vil, (n) => Object.assign(document.createElement("canvas"), { width: n, height: n }));
    const x = new CanvasTexture(c); x.colorSpace = SRGBColorSpace; x.anisotropy = 4; x.wrapS = x.wrapT = ClampToEdgeWrapping;
    const mt = surfaced(new MeshLambertMaterial({ map: x, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), SURF.soil), pg = new PlaneGeometry(2 * H, 2 * H, N1, N1).rotateX(-Math.PI / 2), m = new Mesh(pg, mt), q = pg.attributes.position;
    if (hs) outsideSquare(mt, HALF, only); // (cut by the pixel: cut out of the picture, 1.6 m a dot, the ground lay as a veil 2 m wide over the streets that cross the square's edge)
    if (only) { shoreCut(mt); o.world?.()?.cutAway?.(mt); } for (let i = 0; i < q.count; i++) q.setY(i, at(q.getX(i), -q.getZ(i))); e.flat = gridHeight(Float64Array.from({ length: q.count }, (_, i) => q.getY(i)), H, N1); /* (what feet stand on: these very triangles) */ pg.computeVertexNormals(); pg.computeBoundingSphere(); // (the terrain's own triangles; a scene's with relief is finer)
    if (!only) pg.setAttribute("raised", new BufferAttribute(new Float32Array(q.count).fill(3e-6), 1)); /* (tilecut.js: it lies 0.03 m over the country's ground and is left out where that is: else a brown line of that stood in a yard where a cut only touches the hill) */
    m.renderOrder = o.paint ? -10 : -2; mt.opacity = gk; mt.visible = gk > 0; m.receiveShadow = true; pg.userData.own = true; e.paint = { x, mt };
    return m;
  }
  /** A mesh in the painted ground's material that writes its depth, which the flat paint does not: else the corners' shading saw the lower ground under a raised strip, a dark slit beside a house. */
  const writesDepth = (m) => { m.onBeforeRender = (r, s, c, g, mt) => { mt.depthWrite = true; }; m.onAfterRender = (r, s, c, g, mt) => { mt.depthWrite = false; }; };
  /** The same ground under the scene's square (its own is one bare plane, 0.3 m under its streets), a tile at a time. */
  const floors = new Map();
  /** How high it lies at scene point (x, y) as drawn, or null: not laid yet (world.js off). */
  const painted = (x, y) => { const [X, Y] = F().toM(x, y); for (const e of floors.values()) if (e.flat && Math.abs(X - e.ox) <= e.H && Math.abs(Y - e.oy) <= e.H) return e.flat(X - e.ox, Y - e.oy); return null; };
  async function floor(x, y, H) {
    const key = `${x}/${y}`, [ox, oy] = centre(x, y, H), e = { key, x, y, ox, oy, H }, was = frameKey;
    floors.set(key, e);
    const [r, woods] = await Promise.all([requestPlan({ x, y, raw: true }), cellsOf(e)]);
    if (dead || floors.get(key) !== e || was !== frameKey || !r.plan) return;
    e.g = new Group(); e.g.position.set(ox, 0, -oy); e.g.name = "floor"; const at = o.level(), f = F(); if (!at) return;
    const here = (q) => q.flatMap((_, i) => { if (i % 2) return []; const [X, Y] = f.toM(q[i], q[i + 1]); return [X - ox, Y - oy]; }), own = (o.world?.()?.isles || []).map(here), wet = o.world?.()?.wet, past = (q) => here(q.map((v) => (Math.abs(v) > o.half() - 0.06 ? v + Math.sign(v) * 2 : v))); // (past: over the square's edge, where its outlines end and this ground goes on half a metre)
    // (the scene's own: a tile knows an island as a gap between two outlines, Tuyên Quang)
    e.g.add(floorMesh(e, { ...r.plan, hollow: true, own: own.concat(r.plan.land || []), woods, at: [x, y], ...(wet && { water: wet.water.map(past), land: wet.land.map(past), rivers: wet.rivers.map(([w, ...q]) => [w, ...past(q)]) }) /* (the scene's own water, that its quays stand at: the tile's outline lies up to some metres off it) */ }, o.half(), (u, v) => at(...f.toL(ox + u, oy + v)), true)); // (and over what of it rises to the streets' edges)
    const A = o.world?.()?.aprons?.(), B = A && apronIn(A, H, (x, y) => { const [X, Y] = f.toM(x, y); return [X - ox, Y - oy]; }); if (B?.index.length) { const q = apronGeo(B, 2 * H), m = new Mesh(q, e.paint.mt); q.userData.own = true; writesDepth(m); m.renderOrder = o.paint ? -9 : -1; m.receiveShadow = true; e.g.add(m); }
    track(e.g); root.add(e.g);
    const sand = (r.plan.cover || []).filter((c) => KINDS[c[0]] === "sand"); if (sand.length) o.world?.()?.softShore?.((x, y) => { const [X, Y] = f.toM(x, y); return kindAt(sand, X - ox, Y - oy) === "sand"; });
  }

  // --- drawing, in slices ----------------------------------------------------------------------------------------
  function* steps(e) {
    const p = e.plan, H = e.H, ox = e.ox, oy = e.oy, f = F(), hb = o.half() ? o.half() + 560 : 0;
    // the ground (world-relative metres): the country layer's grid vertices under the tile (25 m where it is hilly: its finest), interpolated on its
    // triangles as stream.js heightAt does (z12 tiles align with the z9 grid); the diorama's own ground by its square
    const GS = 25, N = (2 * H) / GS, P1 = N + 1, hv = new Float64Array(P1 * P1);
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) hv[j * P1 + i] = o.ground(ox - H + Math.min(i * GS, 2 * H - 0.01), oy + H - Math.min(j * GS, 2 * H - 0.01))?.[0] ?? 0; // (the east and south edge by its own country tile, which groundIn waited for: exactly on the seam the next one answers, or a coarser one while that is on its way)
    // (every 100 m told all while the country had no finer heights: on a hill the streets, the water and the feet then lay up to 33 m off the ground drawn there)
    e.hilly = hv.some((h, k) => { const i = k % P1, j = (k - i) / P1, a = i - (i % 4), b = j - (j % 4), at = (p, q) => hv[Math.min(N, q) * P1 + Math.min(N, p)], u = (i % 4) / 4, w = (j % 4) / 4; return Math.abs(h - (at(a, b) * (1 - u) * (1 - w) + at(a + 4, b) * u * (1 - w) + at(a, b + 4) * (1 - u) * w + at(a + 4, b + 4) * u * w)) > 0.3; });
    const onGrid = gridHeight(hv, H, N);
    const gr0 = (x, y) => {
      if (hb) { const [lx, ly] = f.toL(x + ox, y + oy); if (Math.abs(lx) < hb && Math.abs(ly) < hb) return o.ground(x + ox, y + oy)?.[0] ?? 0; }
      return onGrid(x, y);
    };
    // (level under a measured street, whose terrain holds the roofs beside it, and as high as its photos show it)
    while (e.streets?.some((st) => st.level == null && [0, 0.5, 1].some((t) => !(o.ground(...f.toM(...st.f.at(st.f.length * t, 0)))?.[1] >= 9)))) yield "wait";
    const lev = e.streets && levelled(e.streets, (u, v) => { const [X, Y] = f.toM(u, v); return o.ground(X, Y)?.[0] ?? 0; }), gr = !lev ? gr0 : (x, y) => { const g0 = gr0(x, y); return lev(...f.toL(x + ox, y + oy), g0); };
    e.gr = gr; const hl = o.half(), ramp = !hl ? () => LIFT : (x, y) => { const [lx, ly] = f.toL(x + ox, y + oy); return LIFT * Math.max(0, Math.min(1, (Math.max(Math.abs(lx), Math.abs(ly)) - hl) / LIFT_RAMP)); };
    let cut = null, dug = null; const hill = (x, y) => gr(x, y) + ramp(x, y), land0 = (x, y) => gr(x, y) + (1 - DOWN) * ramp(x, y), under = (f) => (x, y) => (cut ? Math.min(f(x, y), cut.at(x, y)) : f(x, y)), baseLift = under(hill), yard = under(land0), g = new Group(); // (hill, land0: before the roads are dug into it)
    e.crowns = []; const crown = (x, y, z, r) => e.crowns.push([x, y, z, r]); // (where the trees' crowns are: the flight's camera goes between them)
    let bridgeLift = null, tileBridges = null, br = null;
    // (a street or a bridge that ends at the scene square goes on from the square's own, its deck there too: a causeway stood 1.9 m over it at Quy Nhơn)
    // (c: the street's class: two that end within a metre of one another, one on a bridge, one under it, each go on at their own height)
    let ends = null; const liftAt = (w, x, y, c) => { const br = w.osmBridges; if (!br?.hasBridges) return 0; const h = o.half(); ends ??= (w.C?.roads || []).flatMap((r) => [1, r.length - 2].filter((i) => Math.abs(Math.max(Math.abs(r[i]), Math.abs(r[i + 1])) - h) < 0.6).map((i) => [r[i], r[i + 1], r])); const own = ends.filter((q) => q[2][0] === c && Math.hypot(q[0] - x, q[1] - y) < 1.5); return own.length ? Math.max(...own.map((q) => br.liftFor(q[2])?.(x, y) || 0)) : br.lift(x, y); };
    const pin = (x, y, c, bare = 1) => { const h = o.half(), w = o.world?.()?.stage; if (!h || !w?.streetGround) return null; const [lx, ly] = f.toL(x + ox, y + oy), k = (v) => Math.max(0.05 - h, Math.min(h - 0.05, v)); return Math.abs(Math.max(Math.abs(lx), Math.abs(ly)) - h) < 0.6 ? bare * w.streetGround(k(lx), k(ly)) + liftAt(w, k(lx), k(ly), c) : null; };
    const inWet = (x, y) => wetBy(e)(x, y);
    const wide = (x, y) => { const g0 = Math.max(Math.abs(x), Math.abs(y)) > H ? o.ground(x + ox, y + oy) : null; return g0 ? g0[0] + ramp(x, y) : hill(x, y); } /* (the grid ends with the tile: past it a street was levelled over the height at the side) */, /** @type {any[]} */ abut = [];
    // where streets are dug into the hill (core/profile.js): their own heights, before the bridges, which begin at them
    const half = (r) => (D.widthOf(r) + sideOf(r)) / 2, told = p.T.heights ? toldHeights(p.T.heights, p.core ? decodeRoads(p.core).edges : [], o.base?.(), p.T.rail, p.core?.parts) : null, level = o.paint || (told?.off(hill) ? !(e.hilly = true) : !e.hilly || isLevel(p.roads, hill, half)), graded = level ? null : yield* profileSteps(p.past?.length ? p.roads.concat(p.past) : p.roads, wide, H, p.core?.ways?.some((w) => w[2] & 16) ? rowEdges(p.roads, decodeRoads(p.core).edges.filter((q) => q.flags & 16)) : null, told?.own); if (graded) yield "profile";
    const flagged = !!(told?.decks || p.T.decks)?.length || !!p.seam?.over?.length || p.core?.ways?.some((w) => (w[2] & 8) !== 0), foot = !flagged && (p.water?.length || p.rivers?.length) && p.roads.some((r) => { if (r[0] !== 5 && r[0] !== 7) return false; for (let i = 1; i + 1 < r.length; i += 2) if (inWet(r[i], r[i + 1])) return true; return false; }); // (a path over water: a footbridge)
    if (flagged || foot) {
      try {
        const tileCore = p.core ? decodeRoads(p.core) : null;
        const tileEdges = tileCore ? tileRowEdges(p.roads, tileCore.edges, p.seam?.over) : null;
        const isles = islesOf(p).rings, tileSp = { wet: wetOf(polyGrid(p.water || []), polyGrid(isles), riverGrid(p.rivers), false, true), leastWet: isles.length ? 6 : undefined /* (the channels between the islands are what one long bridge went over before: none under 12 m left without) */ }; // (a street on a bank of its own still goes over the water, as one on an island does not)
        // (on a hill a street is raised to its uphill side, levelRoads: a bridge begins and ends at that height. It lay on the ground under its middle: 3 to 5 m of wall at both ends of one on the way down from Đà Lạt)
        const near = e.hilly && segGrid(p.roads.filter((r) => r[0] <= 6), () => 0.01), brow = (x, y, c) => { const at = pin(x, y, c); if (at != null || !near || c === 7) return at; const q = near.nearest(x, y, 1)?.row; if (!q) return null; let b = null, m = 1; for (let i = 1; i + 3 < q.length; i += 2) { const dx = q[i + 2] - q[i], dy = q[i + 3] - q[i + 1], L = Math.hypot(dx, dy); if (L < 0.1) continue; const t = Math.max(0, Math.min(1, ((x - q[i]) * dx + (y - q[i + 1]) * dy) / (L * L))), d = Math.hypot(x - q[i] - t * dx, y - q[i + 1] - t * dy); if (d < m) { m = d; b = [dx / L, dy / L]; } }
          if (!b) return null; const h = (D.widthOf(q) + sideOf(q)) / 2, g = [-1, -0.5, 0, 0.5, 1].map((v) => wide(x - b[1] * h * v, y + b[0] * h * v)), hi = Math.max(...g), z = graded ? graded(x, y) : hi - Math.min(...g) > 0.3 ? hi : wide(x, y); if (!abut.some((o) => Math.hypot(o[0] - x, o[1] - y) < 0.3)) abut.push([x, y, z]); return abut.find((o) => Math.hypot(o[0] - x, o[1] - y) < 0.3)[2]; };
        br = detectOsmBridges({ roads: p.roads, edges: tileEdges, coreRoads: tileCore, half_m: H, square: true, decks: told ? tiedDecks(told.decks, p.roads.flatMap((r) => [1, r.length - 2].flatMap((i) => { const z = pin(r[i], r[i + 1], r[0]); return z == null ? [] : [[r[i], r[i + 1], z]]; }))) : p.T?.decks, deckWays: [...new Map((p.seam?.over || []).concat(tileCore?.edges || []).filter((q) => q.flags & 8).map((q) => [[...q.pts.slice(0, 2), ...q.pts.slice(-2)].map(Math.round).join(), Array.from(q.pts)])).values()] }, hill, null, tileSp, Object.assign(brow, { edge: pin })); // (hill: a lift is told over the ground before the streets are dug into it, also afterwards; world.js the same)
        if (br.hasBridges) {
          bridgeLift = br.lift;
          tileBridges = br.bridges; e.wayLifts = new Map(); for (const [r, q] of tileEdges || []) (e.wayLifts.get(q.osm) || e.wayLifts.set(q.osm, new Set()).get(q.osm)).add(br.liftFor(r));
          const was = p.roads, own = new Set(was), up = was.filter((r) => !!br.liftFor(r)); if (p.marked !== was) for (const m of p.marked) if (!own.has(m) && !br.liftFor(m)) m.src = up.find((r) => holds(m, r)) ?? m.src; /* (a street drawn in several widths is one line for its paint: that lay on the grass under the deck) */ p.roads = densify(was, bridgeLift, 8, (r) => br.liftFor(r)); for (const k of ["drawn", "marked"]) p[k] = p[k] === was ? p.roads : densify(p[k], bridgeLift, 8, (r) => br.liftFor(r));
          e.rg = null; e.FR = null; e.surf = null;
        }
      } catch { /* older or malformed tile core */ }
    }
    // the railways: at their told heights, towards the scene's square (whose rails lie on its ground) at the ground's
    const past = (x, y) => { const h = o.half(); if (!h) return Infinity; const [X, Y] = f.toL(x + ox, y + oy); return Math.max(Math.abs(X), Math.abs(Y)) - h; }; told?.rails.forEach((r) => { r.z = r.z.map((z, i) => { const x = r[1 + 2 * i], y = r[2 + 2 * i], k = Math.max(0, Math.min(1, past(x, y) / 60)), g = k < 1 ? wide(x, y) : z; return g + (z - g) * k; }); });
    const trackOf = (rs) => layRails(rs, wide, (x, y) => Math.abs(x) <= H && Math.abs(y) <= H && past(x, y) > 0); let line = o.paint ? null : told?.rails.length ? trackOf(told.rails) : trackOf((p.rail || []).filter((r) => !r[0]));
    let streetG = baseLift; const rgCache = new Map();
    // (a deck that comes out of the scene square and is no bridge here any more: its road comes down from it, as on a hill, and does not begin with a wall. Đông Hà: 2.9 m)
    if (!e.hilly && p.roads.some((r) => r[0] <= 6 && [1, r.length - 2].some((i) => pin(r[i], r[i + 1], r[0], 0) > 1 && !(br?.hasBridges && br.liftFor(r)?.(r[i], r[i + 1]) > 0.5)))) e.hilly = true;
    const pins = Object.assign((x, y, c, bare) => pin(x, y, c, bare), { decks: abut }), off = (r, x, y) => { const z = told && br?.hasBridges ? br.deckAt?.(r, x, y) : null; if (z != null) return z - hill(x, y) || 1e-3; const h = (br?.hasBridges && br.liftFor(r)?.(x, y)) || 0; return h > 0.05 ? h : 0; }; let decked = null, lowDecks = [];
    if (e.hilly) { const was = p.roads, own = graded && pinned(graded, was, pin, br?.hasBridges ? off : null, hill); // (dug in, a street comes to the bare ground at the tile's sides, core/profile.js)
      const V = yield* levelRoads(was, wide, half, off, own, pins, H, p.past); streetG = !own && !o.paint && V.segs && level ? (x, y) => Math.min(V.ground(x, y), hill(x, y) + LEVEL_UP) : V.ground; p.roads = V.rows; for (const k of ["drawn", "marked"]) p[k] = p[k] === was ? V.rows : (yield* levelRoads(p[k], wide, half, off, own, pins, H, p.past)).rows; e.rg = null; e.FR = null; e.surf = null;
      lowDecks = br?.hasBridges ? sunkDecks(was, off, hill, half) : []; /* (also where every street of the square is on a deck) */
      const segs = own ? (V.segs || []).concat(line?.segs || []) : []; if (segs.length) { dug = { ...V, segs }; if (br?.hasBridges) decked = deckTops(was, off); } }
    // (the mapped waters at their own height, the ground inside them dug to it: waterline.js)
    const townWater = () => { const h = o.half(), w = o.world?.(), out = []; if (!h || !w?.water) return out; for (let t = 1 - h; t < h; t += 10) for (const [a, b] of [[t, 1 - h], [t, h - 1], [1 - h, t], [h - 1, t]]) { const [X, Y] = f.toM(a, b), x = X - ox, y = Y - oy; if (Math.max(Math.abs(x), Math.abs(y)) > H + 150) continue; const z = w.water(a, b); if (z != null) out.push([x, y, z]); } return out; }; // (the scene's own water along its square)
    const bedOf = () => { const h = o.half(); if (!h) return undefined; const [X, Y] = f.toM(0, 0); return (x, y) => 2.2 - 1.6 * Math.max(0, Math.min(1, (Math.max(Math.abs(x + ox - X), Math.abs(y + oy - Y)) - h) / 40)); }; // (a scene's own bed lies 2.2 m under the surface, world/terrain_mesh.js: along its square the tile's comes down to it over 40 m)
    const lakes = o.water !== false && p.water?.length ? p.inland || p.water : [], levelOf = !o.paint && lakes.length ? meetTown(waterLevels(lakes, islesOf(p), hill, H, seaLine(e.sea, H), -(o.base?.() ?? 0)), lakes, townWater(), H) : null;
    if (levelOf) { e.dugWater = true; const isl = islesOf(p), fit = (r, k, hole) => fitBank(r, (x, y) => levelOf(k, x, y), hill, H, hole), rows = lakes.map((r, k) => fit(r, k)), q = polygons(rows, WATER, 0, null, levelOf, isl && ((row) => { const k = rows.indexOf(row); return isl(lakes[k]).map((r) => fit(r, k, true)); }), NODE); e.sheet = topOf([q], 50); e.pond = q; }
    /* (the small waterways: dug as the streets' cuttings are, on level ground too) */ const brook = o.paint || !p.T.streams?.length ? null : (() => { const B = polyGrid(p.all, 2), S = segGrid(p.roads.filter((r) => !br?.isBridgeRow?.(r)), (r) => half(r)), town = p.T.settlement === "city" || p.T.settlement === "town", wayAt = (x, y) => { const n = S.nearest(x, y, 6); return n && { h: Math.atan2(n.row[n.i + 3] - n.row[n.i + 1], n.row[n.i + 2] - n.row[n.i]), busy: 2 * n.hw >= 5, town, off: S.clear(x, y, 6) }; }, T = segGrid((p.rail || []).filter((r) => !r[0]), () => 3); return Object.assign(layStreams(p.T.streams, wide, H, (x, y, r) => (past(x, y) < r ? "square" : S.clear(x, y, r) < r || T.clear(x, y, r) < r ? "street" : B.touch(x, y, r) ? "house" : waterAt(e, x, y) ? "water" : null), streetG, (x, y) => Math.max(levelOf ? e.sheet?.(x, y) ?? -1e9 : -1e9, waterAt(e, x, y) === 1 ? gr(x, y) /* (there the ground's picture is clear and the country's own ground shows, 0.32 m under it) */ : -1e9), br?.hasBridges ? ((g) => (x, y) => g.clear(x, y, 20) < 20)(segGrid(p.roads.filter((r) => br.isBridgeRow(r)), (r) => half(r))) : undefined, wayAt), { way: wayAt }); })();
    { const segs = (dug?.segs || []).concat(lowDecks, brook?.segs || []); if (segs.length) { const V = dug || {}, B = polyGrid(p.all, 2), room = (x, y) => [0.5, 1, 2, 4, 8].find((r) => B.touch(x, y, r)) ?? 99; cut = yield* cutOf(segs, wide, H, (x, y) => room(x, y) / 2, (x, y, bed) => (bed ? waterAt(e, x, y) > 0 : inWet(x, y)), null, 2, 0.5); const mine = (x, y) => Math.abs(x) <= H && Math.abs(y) <= H; if (dug) dug = { ...V, segs: dug.segs.filter(({ a, b }) => mine((a.x + b.x) / 2, (a.y + b.y) / 2)) }; cut.banks.forEach((q, i, l) => { if (q && !mine(q[0], q[1])) l[i] = null; }); /* (what lies past the side is the next tile's to draw) */ } }
    if (levelOf) { const streets = segGrid(p.roads, (r) => (r[0] <= 6 && !br?.liftFor?.(r) ? half(r) + 1 : 0)), homes = (e.grid ??= polyGrid(p.all, 2)), was = cut; cut = yield* digWaters(cut, lakes, islesOf(p), hill, e.sheet, H, (x, y) => streets.clear(x, y, 1) < 0 || homes.touch(x, y, 1), bedOf(), (x, y) => waterAt(e, x, y) === 1, p.seam?.ends); if (cut && !was) cut.banks = []; }
    if (cut) rimCut(cut, hill);
    if (!cut && line?.segs.length) line = trackOf(told.rails.map((r) => Object.assign([...r], { on: r.on, z: r.z.map((z, i) => (r.on[i] && r.on[i - 1] ? z : Math.max(z, wide(r[1 + 2 * i], r[2 + 2 * i])))) }))); // (nothing is dug here: not under the ground)
    const rowGround = (row) => {
      const rl = br?.hasBridges ? br.liftFor(row) : null;
      if (!rl) return streetG;
      let fn = rgCache.get(rl);
      if (!fn) { const deck = br.isBridgeRow(row); fn = !e.hilly ? (x, y) => streetG(x, y) + rl(x, y) : (x, y) => { const z = told ? br.deckAt?.(row, x, y) : null; if (z != null) return z; const l = rl(x, y); return l > 0.05 ? (deck ? hill(x, y) + l : Math.max(hill(x, y) + l, streetG(x, y))) : streetG(x, y); }; rgCache.set(rl, fn); } /* (a deck's height is told from the ground, not from the street raised at its end) */
      return fn;
    };
    e.rowGround = rowGround; if (e.hilly) e.streetG = streetG;
    const lift = bridgeLift ? (x, y) => { const l = bridgeLift(x, y); return l > 0.05 ? hill(x, y) + l : baseLift(x, y); } : baseLift;
    g.visible = false;
    e.ramp = ramp;
    e.brLift = bridgeLift; e.liftFor = br?.hasBridges ? br.liftFor : null; // (a street's own lift: world/iron.js)
    g.position.set(ox, 0, -oy);
    e.g = g; e.fa = 0; e.lift = lift; e.land = baseLift;
    const bank = e.bank = (x, y) => ((e.grid ??= polyGrid(e.plan.all, 2)).touch(x, y, 0.5) || inWet(x, y) ? -Infinity : baseLift(x, y)); // (no earth against a house below the road, nor out into mapped water: a wall stays there)
    // where streets meet or touch: one surface, drawn and stood on (core/streetplan.js)
    const over = (row, ...c) => { const l = br?.hasBridges && br.liftFor(row); return !!l && (l(c[0], c[1]) > 0.05 || l(c[2], c[3]) > 0.05 || l((c[0] + c[2]) / 2, (c[1] + c[3]) / 2) > 0.05); };
    const plan = e.sp = (o.roadK || 1) !== 1 ? null /* (the atlas's wider streets) */ : yield* streetPlan(p.drawn, { walk: sideOf, soft: (r) => r.soft, skip: over, bend: e.hilly ? 30 : 60, edge: (x, y) => { if (Math.max(Math.abs(x), Math.abs(y)) > H - 0.05) return true; const [lx, ly] = o.half() ? f.toL(x + ox, y + oy) : [0, 0]; return Math.abs(Math.max(Math.abs(lx), Math.abs(ly)) - o.half()) < 0.05 && o.half() > 0; } /* (and at the scene's square: cut square across, a street that crosses its edge aslant left a wedge of ground open) */, ground: e.hilly ? streetG : null, built: (x, y) => (e.grid ??= polyGrid(p.all, 2)).touch(x, y, 0) }); if (plan) plan.ground = e.hilly ? byMetre(streetG) : streetG;
    if (plan) { Object.assign(p, offJunctions(plan, p.zebras, p.laneMarks)); addRamps(plan, (p.zebras || []).concat(trackDrops(told?.rails || p.T?.rail || [], p.drawn, (_r, _x, _y, q, i) => !q.on?.[(i - 1) / 2])).filter((z) => !(bridgeLift?.(z.x, z.y) > 0.4))); } // (the crossings, and the kerbs dropped at them)
    let edge = null; // (x, y) → m to the carriageway as drawn
    if (plan) { // (what the tile's plan set beside the streets' own lines and now stands on the drawn carriageway, at a rounded corner or a measured mouth, or in the lanes, steps aside)
      let lanes = null; if (p.core?.ways) try { lanes = decodeRoads(p.core).edges; } catch { /* an older tile */ }
      const clear = edge = postClear(drawnClear(segGrid(p.roads, (r) => (r[0] <= 4 || r[0] === 6 ? D.widthOf(r) / 2 : 0)), plan, p.drawn), lanes), inTile = (x, y) => Math.max(Math.abs(x), Math.abs(y)) <= H, free = (x, y) => inTile(x, y) /* (what steps aside stays on its own tile too) */ && !(e.grid ??= polyGrid(p.all, 2)).touch(x, y, 0.4);
      const stood = occupancy(), root = (t) => /trunk|post/.test(thingClass(t[0])), inner = (v) => Math.max(0.35 - H, Math.min(H - 0.35, v)); // (inner: nor on the seam, where the next tile has its own)
      const place = (x, y, r, far, full) => aside(clear, x, y, 0.3, free, far, full) || r > 0 && inHouse(e, x, y, r) && aside(() => 1, x, y, 0.3, inTile, far, full); // (in an alley without 0.3 m beside its lane: at the lane's edge, not in the wall)
      // (and off one another and off the fences and the houses: the data has some posts twice, 0.1 m apart: one stays)
      if (p.things) p.things.pts = p.things.pts.filter((t) => {
        const r = !root(t) ? 0 : thingClass(t[0]) === "trunk" ? 0.5 : thingRadius(t[0]) /* (an old tree's: its species comes later) */; if (r) { t[1] = inner(t[1]); t[2] = inner(t[2]); } if (r && stood.near(t[1], t[2], 0.3, (k) => k === t[0]).length) return false;
        const full = (x, y) => r > 0 && (!!stood.hit(x, y, r) || fenced(e).hit(x, y, r) || inHouse(e, x, y, r)), q = place(t[1], t[2], r, 3, full); if (q) { [t[1], t[2]] = q; if (r) stood.add(t[0], [[...q, r]]); } return q; });
      for (const h of p.heads || []) { h.x = inner(h.x); h.y = inner(h.y); const q = place(h.x, h.y, POST_R, 6, (x, y) => !!stood.hit(x, y, POST_R) || fenced(e).hit(x, y, POST_R) || inHouse(e, x, y, POST_R)); if (q) { [h.x, h.y] = q; stood.add("heads", [[...q, POST_R]]); } }
    }
    if (bridgeLift) { const { trees } = rulesCache?.groups || D.standInGroups(rulesCache?.map); if (p.things) p.things.pts = offDecks(p.things.pts, bridgeLift, (s) => trees.has(s)); p.trees = p.trees?.filter(([x, y]) => !onDeck(bridgeLift, x, y)); } // (after they have stepped aside, up to 3 m)
    e.sunk = br?.hasBridges && plan ? sunkSides(p.drawn, (row) => br.liftFor(row), { width: D.widthOf, walkOf: (c, row) => (br.isBridgeRow?.(row) ? BRIDGE_SIDEWALK(c) : sideOf(row)) }) : null;
    e.occ = null; // (the posts have stepped aside above: who asked before that has their old places)
    const open = (x, y, feet = false) => { const h = hill(x, y); if (!cut || h <= cut.at(x, y) + 0.02) return !feet ? h : e.flat?.(x, y) ?? land0(x, y) + PAINTED; const z = e.floor?.(x, y) ?? -Infinity; return (z > -1e8 ? z : baseLift(x, y)) - (feet ? DOWN * ramp(x, y) : 0); }; // (the open ground as drawn: the hill, or where that is left out the cutting's floor. feet: with the paint that lies on it: wheels and shoes stood 3 cm deep in it)
    e.surf = surfaceOf(p.roads, (x, y) => open(x, y, true), { plan, planLift,
      width: D.widthOf,
      groundFor: rowGround,
      walkOf: (c, row) => (br?.isBridgeRow?.(row) ? BRIDGE_SIDEWALK(c) : sideOf(row)),
      bridgeLift: br?.hasBridges ? (row) => br.liftFor(row) : null, sunk: e.sunk,
      bank,
    }); // (the one surface of the tile, stood on from here on: surface() made its own when it was asked in the middle of the steps, on a slow computer, and that one stayed)
    const sf = (x, y) => Math.max(e.apron?.(x, y) ?? -Infinity, e.median?.(x, y) ?? -Infinity, e.surf(x, y), e.dug?.(x, y) ?? -Infinity); // (poles, lamps and street trees stand on the sidewalk as drawn)
    yield "ground";
    // streets: sidewalk band, kerb, carriageway, markings (the scenes' widths and colours)
    // (o.roadK: the atlas's 2.5D world draws its streets wider than true, as the 2D map's roads; the role-play true)
    const K = o.roadK || 1, wOf = (row) => K * D.widthOf(row);
    const st = (c, row) => ({ ...(ROAD[Math.min(c, 5)] || ROAD[4]), ...(c === 6 ? { c: ROAD[4].c } : {}), ...(row.top && c !== 5 ? { c: TOP[row.top] } : {}), w: wOf(row) });
    /** What of a cutting's floor and banks lies within 0.9 m of the open ground: in the painted ground's own look, as the aprons (in earth and dark green it stood along a street's edge as saw teeth; all: a cutting's floor whole, brown slabs lay between a town's streets). */
    let clear; const through = (x0, x1, y0, y1) => { // (inside the scene's square the picture is cut away)
      if (clear === undefined) clear = e.paint?.x.image?.getContext?.("2d")?.getImageData?.(0, 0, 512, 512)?.data ?? null; if (!clear || past((x0 + x1) / 2, (y0 + y1) / 2) < 3) return true;
      const k = 256 / H, px = (v) => Math.max(0, Math.min(511, Math.floor(v))), u1 = px((x1 + H) * k + 1), v1 = px((H - y0) * k + 1); for (let v = px((H - y1) * k - 1); v <= v1; v++) for (let u = px((x0 + H) * k - 1); u <= u1; u++) if (clear[4 * (v * 512 + u) + 3] < 250) return true; return false; };
    const few = (b) => (b?.cells && b.index.length ? trimmed({ ...b, index: floorPieces(b.index, b) }) : b), mown = (b, all) => {
      if (!e.paint) return few(b); const p = b.position, n = p.length / 3, by = new Uint8Array(n); for (let i = 0; i < n; i++) by[i] = all || Math.abs(p[3 * i + 1] - hill(p[3 * i], -p[3 * i + 2])) < 0.9 ? 1 : 0;
      const level = (u, v, w) => { const [a, c, d] = [0, 1, 2].map((k) => p[3 * v + k] - p[3 * u + k]), [e, f, h] = [0, 1, 2].map((k) => p[3 * w + k] - p[3 * u + k]), ny = Math.abs(d * e - a * h); return ny > 0.93 * Math.hypot(c * h - d * f, ny, a * f - c * e); }; /* (no bank, however deep: at a street's corner it lay as a brown triangle) */ const { paint: I0, earth } = paintedOnce(b, (u, v, w) => (by[u] && by[v] && by[w]) || level(u, v, w), through); if (!I0.length) return few(b); const I = b.cells ? [...floorPieces(I0, b)] : I0;
      const at = new Map(), P = []; I.forEach((v, i) => { let k = at.get(v); if (k === undefined) { at.set(v, (k = P.length / 3)); P.push(p[3 * v], p[3 * v + 1] + 0.02, p[3 * v + 2]); } I[i] = k; });
      const q = apronGeo({ position: new Float32Array(P), index: new Uint32Array(I) }, 2 * H), m = new Mesh(q, e.paint.mt); q.userData.own = true; m.name = "aprons"; writesDepth(m); m.renderOrder = (laid.get(mats.layer.floor) ?? 0) + 0.01; m.receiveShadow = true; g.add(m);
      return few({ ...b, index: earth }); // (below the paint and drawn first, where that lets through what lies under it, in a wood or over a stream: over a cut there is no ground of the country's, the sky showed)
    };
    const underStreets = (F) => ({ ...F, index: floorSeen(F, segGrid(p.drawn.filter((r) => !isBrRow(r) && (r[0] <= 4 || r[0] === 6)), (r) => (wOf(r) + sideOf(r)) / 2)) });
    let beyond = null; const nextLane = (x, y) => !!p.past?.length && (beyond ??= segGrid(p.past, (r) => (r[0] <= 4 && !isBrRow(r) ? wOf(r) / 2 : 0))).clear(x, y, 1) < -0.3;
    const add = (b, m, bare = false) => { if (b.index.length && (m === mats.layer.walk || m === mats.layer.kerb)) b = ownSide(b, H, nextLane); if (bare) b = mown(b, bare === "all"); if (b.index.length) { const x = new Mesh(geo(b), m); x.receiveShadow = true; x.renderOrder = laid.get(m) ?? 0; g.add(x); } else free(b.position, b.color, b.uv, b.index); };
    // (a reservoir's bare rim, as the country's ground has it: its level rises and falls. Over 7 m only, not in the deltas, a town or a park)
    { const c = e.cells || e.cls, q = e.cells ? 2 : 0, N = Math.sqrt(c?.length || 0), town = (x, y) => [7, 8].includes(c?.[(Math.floor((H - y) / 100) + q) * N + Math.floor((x + H) / 100) + q]), isl = levelOf && islesOf(p);
      const rows = levelOf ? lakes.flatMap((w, k) => (levelOf(k, w[0], w[1]) + (o.base?.() ?? 0) > 7 ? shoreLines([w, ...isl(w)], H) : [])).filter(([x, y, u, v]) => { const a = (x + u) / 2, b = (y + v) / 2; return !town(a, b) && !["park", "paved", "pitch", "court"].includes(kindAt(p.T.cover || [], a, b)); }).map((s) => [1, ...s]) : []; e.rim = rows.length ? segGrid(rows, () => 0.01) : null; e.rimRows = rows; }
    // the ground itself: neither the 2D map under the 2.5D view nor the country's 100 m cells know a park from a yard
    if (globalThis.document) {
      const paint = Object.assign(paintOf(e, !!o.paint), { shore: e.rimRows }, brook && { beds: bedsOf(brook.runs), open: (x, y) => waterAt(e, x, y) === 1 }), { cover } = paint, m = floorMesh(e, paint, hb && o.half(), (u, v) => land0(u, v) + PAINTED - (e.streets?.some((st) => st.contains(...st.f.inv(...f.toL(u + ox, v + oy)), -2)) ? 0.12 : 0) /* (a measured street lies on it with its own falls: between these points the ground came through beside its kerbs) */); if (cut) cutTiles(e.paint.mt);
      yield "paint";
      g.add(m); o.renderer?.initTexture?.(e.paint.x); yield "paint";
      if (!o.paint) yield "paint"; else { // (the role-play plants its own trees, near ones with leaves)
      const crowns = [], tree = D.standInGroups(rulesCache?.map).treeList, blk = polyGrid(p.all, 2), rd = segGrid(p.roads, (r) => (D.widthOf(r) * (o.roadK || 1)) / 2), wet = drawnWater(p) /* (dry on an islet in a river) */, ways = segGrid([...(p.T.paths || []), ...(p.rivers || [])], (r) => Math.max(r[0], 1) / 2), yard0 = yardOf(p.all) + 4, beside = besideWood(paint, H); // (yard0: a yard and a crown's half)
      const known = knownTrees(p, tree); // (single trees somebody mapped, not those sown by the ground's kind: round these the map left its own crowns out, and half a hill stood nearly bare; a path or a stream through the wood stays in sight)
      yield "paint";
      for (const [u, v] of parkTrees(cover, H, p.T.x * 73856093 ^ p.T.y * 19349663, (u, v) => !blk.touch(u, v, 2) && rd.clear(u, v, 6) > 2 && ways.clear(u, v, 6) > 4 && !wet(u, v) && paint.sea?.(u, v) !== true, known, beside && ((u, v) => (blk.touch(u, v, yard0) ? 0 : beside(u, v))))) crowns.push([u, v]);
      const wide = crowns.length, inn = new Set(p.trees.filter((t) => t[2] === 2).map(([x, y]) => `${x},${y}`)); yield "paint";
      // every other tree the plan knows, in the same greens: as the role-play's far stand-ins they lay over the map as pale dots. Not those it has sown in a wood: that has its crowns, or the map's picture of a forest
      for (const [k, x, y] of p.things.pts) if (LEAFY.has(k) && !inn.has(`${x},${y}`)) crowns.push([x, y, 2.3 + ((((x * 13 + y * 7) % 1) + 1) % 1) * 1.1]);
      const tall = crowns.length; for (const q of bushes(paint, H, p.T.x * 19349663 ^ p.T.y * 83492791, (u, v, s) => !blk.touch(u, v, s + 2) && rd.clear(u, v, 9) > s && ways.clear(u, v, 9) > s && !wet(u, v) && paint.sea?.(u, v) !== true)) crowns.push(q);
      if (crowns.length) {
        const im = new InstancedMesh(CROWN ??= new IcosahedronGeometry(1, 1), CROWN_MAT ??= track(new MeshLambertMaterial()), crowns.length), q = new Color();
        crowns.forEach(([u, v, r], i) => { // (an old city park's trees: crowns of 7 to 13 m; a bush lies on the ground, half as high as wide, duller and yellower)
          const low = i >= tall, s = r || 3.5 + ((i * 0.618) % 1) * 3, z = (i < wide || low ? yard(u, v) : sf(u, v)) + (low ? 0.15 * s : s * 1.35); if (!low) crown(u, v, z, s); im.setMatrixAt(i, tmpM.compose(tmpP.set(u, z, -v), tmpQ.setFromAxisAngle(UP, i), tmpS.set(s, s * (low ? 0.45 : 0.8), s)));
          im.setColorAt(i, low ? q.setHSL(0.22 + ((i * 0.37) % 1) * 0.05, 0.46, 0.19 + ((i * 0.71) % 1) * 0.07) : q.setHSL(0.25 + ((i * 0.37) % 1) * 0.05, 0.36, 0.2 + ((i * 0.71) % 1) * 0.08));
        });
        im.computeBoundingSphere(); im.castShadow = true; g.add(im);
      }
      }
      yield "paint";
    }
    // the water: the tile's OSM water areas and its waterways at their real width (the country layer's 100 m cells and
    // river strokes step aside under the tile: mask.js)
    if (p.water?.length && o.water !== false) { const q = e.pond || polygons(lakes, WATER, 0.08, yard, null, islesOf(p)); e.pond = null; e.sheet ??= topOf([q], 50); add(q, mats.layer.water); }
    const rv = (p.rivers || []).filter((r) => r[0] > 0);
    if (rv.length && o.water !== false) add(ribbons(rv.map((r) => [Math.min(r[0], 400), ...r.slice(1)]), (w) => ({ w, c: WATER, lift: 0.07 }), yard), mats.layer.water);
    // the level crossings: no line of the road runs over the track, nor on from where one waits
    if (p.T.crossings?.length && !o.paint) { const R = (p.T.rail || []).filter((r) => !r[0]); e.crossRoad = segGrid(p.roads.filter((r) => r[0] !== 5 && !br?.isBridgeRow?.(r)), (r) => D.widthOf(r) / 2); if (edge) e.crossRoad.edge = edge; e.grid ??= polyGrid(p.all, 2); e.crossings = planCrossings(p.T.crossings, null, H, e.crossRoad, R, (x, y, r) => Math.max(Math.abs(x), Math.abs(y)) > H - 1 || e.grid.touch(x, y, r) || inWet(x, y));
      const spots = e.crossings.flatMap((c) => [...c.sides.flatMap((s) => [...s.posts, ...(s.mast ? [s.mast] : [])]).map(([x, y]) => [x, y, 1.2]), ...c.sides.flatMap((s) => (s.strip ? [1, 3, 5, 7, 9, 11, 13].filter((t) => t < 2 * s.hw + 4).map((t) => [s.strip[0] + Math.cos(s.strip[2]) * t, s.strip[1] + Math.sin(s.strip[2]) * t, 1.5]) : [])), ...(c.hut ? [[c.hut[0], c.hut[1], c.hut[3] === "house" ? 5 : 2.2]] : [])]), free = (x, y) => !spots.some(([a, b, r]) => Math.hypot(a - x, b - y) < r); // (no tree or thing where a post or the guard's house stands)
      if (spots.length) { p.trees = p.trees.filter((t) => free(t[0], t[1])); if (p.things) p.things.pts = p.things.pts.filter((t) => free(t[1], t[2])); } }
    if (brook) e.brooks = brook.runs.map((r) => [r.w + 5, ...r.row.slice(1)]); // (bed and banks where it is really dug)
    if (brook?.runs.length) { const q = brooks(brook.runs), at = new Map(q.map((b) => { const g = segGrid([b.row], () => 0.01), sea = b.out && waterAt(e, ...b.out) === 1; return [b.row, [b.w, (x, y) => { if (sea && waterAt(e, x, y) === 1) return gr(x, y) - 0.02; /* (each corner on the sea as it shows: it slopes across the mouth too) */ const n = g.nearest(x, y, 30); if (!n) return b.z[0]; const i = (n.i - 1) / 2; return b.z[i] + (b.z[i + 1] - b.z[i]) * n.t; }]]; })); if (q.length && o.water !== false) add(ribbons(q.map((b) => b.row), (_, r) => ({ w: at.get(r)[0], c: WATER, lift: 0, ground: at.get(r)[1] })), mats.layer.water); 
      const M = (e.culverts = mouthsOf(brook.mouths, streetG, brook.way, hill));

      if (M.length) drawCulverts(M).then((G) => { if (!G) return; if (e.g !== g) { G.traverse((n) => { if (n.isInstancedMesh) { unspread(n); n.dispose(); } }); return; } g.add(G); }).catch((err) => console.warn("game: culverts", err)); yield "streams"; }
    const works = []; // (trusses and tunnel mouths of the railway: world/railworks_parts.js)
    const rl = o.paint ? (p.rail || []).filter((r) => !r[0]) : []; // (on the map, which has no country layer to draw them: the bed as dark as the flat map's sleepers and, wide enough to be seen from there, the rails)
    if (line?.runs.length) {
      for (const q of trussRuns(line.runs, p.T.truss)) works.push(...trussParts({ ...q, ground: (x, y) => wide(x, y) }));
      const on = segGrid(p.drawn.filter((r) => !br?.isBridgeRow?.(r)), (r) => (r[0] <= 6 ? wOf(r) / 2 : 0)), T = railGeometry(line.runs, (x, y, h) => { const d = on.clear(x, y, 6); return d < 6 && Math.abs(streetG(x, y) - h) < 0.6 ? d : Infinity; }, streetG, (x, y) => wide(x, y), (x, y) => on.clear(x, y, 4), (e.crossings || []).flatMap((c) => c.tracks));
      e.track = topOf([T.bed]); add(T.bed, mats.layer.stones); add(T.loose, mats.layer.stones); add(T.ties, mats.layer.road); add(T.rails, mats.layer.mark); if (T.deck.index.length) { const m = new Mesh(geo(T.deck, false), mats.bridge); m.castShadow = m.receiveShadow = true; g.add(m); } yield "rails";
    }
    if (rl.length) { add(ribbons(rl, () => ({ w: 6, c: "#3a2a20", lift: 0.09 }), yard), mats.layer.road); add(ribbons(rl.flatMap((r) => [-1, 1].map((d) => offsetRow(r, d))), () => ({ w: 0.8, c: "#e4e7ea", lift: 0.1 }), yard), mats.layer.road); }
    if (p.tolls?.length) { const m = new Mesh(geo(canopies(p.tolls, baseLift)), mats.bridge); m.castShadow = m.receiveShadow = true; g.add(m); }
    yield "water";
    if (tileBridges?.length) {
      for (const b of tileBridges || []) for (const q of b.segments || []) if (q.row) { const f = rowGround(q.row); q.za = Math.min(q.za, f(q.ax, q.ay)); q.zb = Math.min(q.zb, f(q.bx, q.by)); } // (the slab never over its own carriageway, as in the town squares: a band of concrete lay across an expressway at a bridge's end, Hà Tĩnh)
      const sb = bridgeStructures(tileBridges, baseLift, p.roads, p.T?.rail, hill, (x, y) => (waterAt(e, x, y) ? Math.max(e.sheet?.(x, y) ?? -Infinity, yard(x, y) + 0.02) : null), (x, y) => Math.abs(x) <= e.H && Math.abs(y) <= e.H && past(x, y) > 0 /* (nor in the scene's square, which has a deck of its own: Bãi Cháy bridge lay twice, one 20 m over the other) */, rowGround, p.T?.spans); e.rail = sb.rails.length ? railWall(sb.rails) : null;
      if (sb.index.length) {
        const bm = new Mesh(geo(sb, false), mats.bridge);
        bm.castShadow = true;
        bm.receiveShadow = true;
        g.add(bm);
      } else {
        free(sb.position, sb.color, sb.index);
      }
      yield "bridges";
    }
    const brRowLift = (row) => br?.liftFor?.(row) || null;
    const isBrRow = (row) => !!br?.isBridgeRow?.(row);
    /** A kerb or a footpath across a carriageway at its own height, where a junction's squares end at a deck: left out. */
    let inner = null; const offLanes = (b) => { const G = (inner ??= segGrid(p.drawn, (r) => (r[0] <= 4 ? wOf(r) / 2 : 0))), q = b.position, I = [], N = b.index; for (let i = 0; i < N.length; i += 3) {
      const m = (k) => (q[3 * N[i] + k] + q[3 * N[i + 1] + k] + q[3 * N[i + 2] + k]) / 3, x = m(0), y = -m(2), z = Math.max(q[3 * N[i] + 1], q[3 * N[i + 1] + 1], q[3 * N[i + 2] + 1]); let on = false;
      G.visit(x, y, 0, (s) => { if (on) return; const dx = s[2] - s[0], dy = s[3] - s[1], u = ((x - s[0]) * dx + (y - s[1]) * dy) / (dx * dx + dy * dy || 1); on = u >= 0 && u <= 1 && Math.hypot(x - s[0] - u * dx, y - s[1] - u * dy) < s[4] - 1 && Math.abs(z - rowGround(p.drawn[s[5]])(x, y)) < 0.4; }); if (!on) I.push(N[i], N[i + 1], N[i + 2]); }
      if (I.length < N.length) b.index = N.constructor.from(I); };
    const lanes = cut && segGrid(p.drawn.filter((r) => !isBrRow(r)), (r) => (r[0] <= 4 || r[0] === 6 ? wOf(r) / 2 : 0)), between = lanes && plan ? yield* middles(p.drawn, { one: (r) => (isBrRow(r) ? 0 : r.ln?.[2] || 0), road: segGrid(p.drawn, (r) => (r[0] <= 4 && !isBrRow(r) ? wOf(r) / 2 : 0)) /* (no deck: its asphalt lay on the ground under it; no lane: that has its own look) */, ground: streetG, c: hex3(ROAD[2].c) }) : null /* (in the hills: earth lay between the four carriageways of a crossing) */, allLanes = cut && segGrid(p.drawn, (r) => (r[0] <= 4 || r[0] === 6 ? wOf(r) / 2 : 0)) /* (the decks too: one can lie lower than the street beside it) */, lowered = (q) => (lanes ? duck(q.index ? fitBeside(q, allLanes, (s, x, y) => rowGround(p.drawn[s[5]])(x, y)) : q, lanes, between?.filled, streetG) : q), edges = [], RS = 400, PV = plan ? PAVE : PAVE_FLAT; // (road rows a slice)
    if (plan) { const kerbs = { lift: PAVE.walk, d: 0.5, c: KERB_TOP, ground: baseLift }, q = yield* planMesh(plan, { road: (row) => st(row[0], row).c, walk: WALK, kerb: KERB, sides: kerbs, verge: { lift: PAVE.verge, d: 0.5, c: VERGE_C, low: BANK_C, at: bank, ground: baseLift } });
      if (told) for (const k of ["walk", "kerb"]) if (q[k]) offLanes(q[k]); for (const k of ["walk", "verge", "kerb", "road"]) add(k === "verge" && q[k] ? lowered(q[k]) : q[k], mats.layer[k]); e.between = between?.filled; edges.push(q.side); yield "junctions"; }
    for (let i = 0; i < p.drawn.length; i += RS) { // (drawn: up to the measured streets, which draw themselves)
      const rs = p.drawn.slice(i, i + RS);
      add(yield* ribbonSteps(rs, (c, row) => { const w = wOf(row); return c === 5 ? { w, wBase: w, c: WALK, lift: PAVE.road(c), ground: rowGround(row), bridgeLift: brRowLift(row) } /* (for walkers alone, a promenade: paved from edge to edge) */ : c > 5 || (row.soft && !isBrRow(row)) ? null : { w: w + (isBrRow(row) ? BRIDGE_SIDEWALK(c) : SIDEWALK(c)), wBase: w, c: WALK, in: plan ? w + 2 * KERB_M : null, lift: PV.walk, ground: rowGround(row), bridgeLift: brRowLift(row), sunk: e.sunk }; }, baseLift, plan), mats.layer.walk); yield "walk";
      add(lowered(yield* ribbonSteps(rs, (c, row) => { const w = wOf(row); return c >= 5 || !row.soft || isBrRow(row) ? null : { w: w + sideOf(row), wBase: w, in: lanes ? Math.max(0.5, w - 0.4) : null /* (a strip each side: one across the whole road tilted under it where one edge came down to a lower road) */, c: VERGE_C, lift: PAVE.verge, sides: { w: w + sideOf(row), lift: PAVE.verge, d: 0.5, c: VERGE_C, low: BANK_C, at: bank, ground: baseLift }, ground: rowGround(row), bridgeLift: brRowLift(row), sunk: e.sunk, flush: decked }; }, baseLift, plan)), mats.layer.verge); yield "verge";
      edges.push(yield* ribbonSteps(rs, (c, row) => { const w = wOf(row); return c >= 5 || (row.soft && !isBrRow(row)) ? null : { ...(plan ? { w: w + 2 * KERB_M, in: w, liftIn: PAVE.road(c), lift: PAVE.walk } : { w: w + 0.7, lift: PV.kerb }), wBase: w, c: KERB, sides: { w: w + SIDEWALK(c), lift: PV.walk, d: 0.5, c: KERB_TOP, ground: baseLift }, ground: rowGround(row), bridgeLift: brRowLift(row), sunk: e.sunk }; }, baseLift, plan)); yield "kerb";
      add(yield* ribbonSteps(rs, (c, row) => { const s = st(c, row); return c === 5 ? null : { ...s, wBase: s.w, lift: PAVE.road(c), ground: rowGround(row), bridgeLift: brRowLift(row), flush: isBrRow(row) ? null : decked }; } /* (square before a deck, as its verge: reaching on down the deck its last piece sloped under the verge, a strip of sand across the road) */, baseLift, plan), mats.layer.road); yield "road";
    }
    // the plots behind the pavements begin at their height, as in a scene's square (world/apron.js), in the painted ground's own look
    if (plan && e.paint) {
      const wide = (r) => wOf(r) / 2, side = (r) => wide(r) + (r[0] < 5 ? sideOf(r) / 2 : 0), all = p.past?.length ? segGrid(p.drawn.concat(p.past), side) : segGrid(p.drawn, side) /* (nor over the next tile's streets: a bank lay 2 m high across one that crosses the side) */, street = streetAt(plan, all, segGrid(p.drawn.filter(isBrRow), side));
      const L = edges.map(edgesOf), h = o.half(), on = goesOn(p.drawn, side, (x, y) => { if (Math.max(Math.abs(x), Math.abs(y)) > H - 0.05) return true; const [X, Y] = h ? F().toL(x + ox, y + oy) : [0, 0]; return !!h && Math.abs(Math.max(Math.abs(X), Math.abs(Y)) - h) < 0.5; }), A = yield* apron([...L.flat(), ...bareEdges(p.drawn, wide, PAVE.road, rowGround, (x, y, row, ...c) => !!plan.shared(x, y) || over(row, ...c))].filter((e) => !on(e)), (x, y) => yard(x, y) + 0.03, street, inWet, streetTop(plan, segGrid(p.drawn, side), rowGround)); edges.forEach((b, i) => strip(b, L[i])); yield "apron";
      if (A.index.length) {
        const q = apronGeo(A, 2 * H); q.userData.own = true;
        const m = new Mesh(q, e.paint.mt); m.name = "aprons"; writesDepth(m); m.renderOrder = -1; m.receiveShadow = true; g.add(m); e.apron = topOf(underfoot(A), 4);
      }
      yield "apron";
    }
    if (plan) { // the strips between two carriageways, as in a scene's square (world/medians.js)
      const road = segGrid(p.drawn, (r) => (r[0] <= 4 || r[0] === 6 ? wOf(r) / 2 : 0)), G = (e.grid ??= polyGrid(p.all, 2)), M = yield* medians(p.drawn, { one: (r) => r.ln?.[2] || 0, road, ground: rowGround, kerb: hex3(KERB), top: hex3(KERB_TOP), bar: bars(p.drawn, { touch: (x, y, q) => G.touch(x, y, q), wet: inWet, zebras: p.zebras, green: (p.T.cover || []).filter((c) => ["park", "grass", "wood", "scrub"].includes(KINDS[c[0]])).map((c) => c[1]), skip: (x, y) => bridgeLift?.(x, y) > 0.05 || !!e.streets?.some((st) => st.contains(...st.f.inv(...f.toL(x + ox, y + oy)), 1)) }) });
      const T = [M, between].filter((q) => q?.index.length); if (T.length) e.median = topOf(T, 4); add(M, mats.layer.kerb); if (between) add(few(between), mats.layer.road); yield "medians";
    }
    if (told) { edges.forEach(offLanes); yield "kerbs"; }
    for (const b of edges) add(b, mats.layer.kerb);
    if (cut) { cut.banks.fill = []; /* (an Array's own fill else: cutOf's lay is not asked here) */ const beds = brook?.runs.length ? segGrid(e.brooks, (r) => r[0] / 2) : null, open = (x, y) => !!beds && waterAt(e, x, y) === 1; /* (at a stream's mouth: over the open sea its earth ends or goes down under the water. At the hill's height it lay 0.3 m over it, as brown plates) */ if (beds) cut.banks.forEach((q, i, l) => { if (q && open(q[0] + q[3] * q[5], q[1] + q[4] * q[5])) l[i] = null; }); const F = yield* cutFloor(cut, (x, y) => (open(x, y) ? gr(x, y) - 0.4 : hill(x, y)), "#7d6c4a"); if (F.index.length) e.floor = topOf([F], 4); F.index.length && add(underStreets(duck(F, { clear: (x, y) => (between ? lanes.clear(x, y, 3) + 2 : 9) } /* (well inside a carriageway too: at its edge the floor stays) */, (x, y) => between?.filled(x, y))), mats.layer.floor, "all"); /* (threads of it lay on the asphalt of a crossing) */ yield "cut floor"; const b = cutBanks(cut.banks, (x, y) => { if ([[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].some(([u, v]) => open(x + u, y + v))) return gr(x, y) - 0.4; /* (its hem dives a little before the shore: a green tip on the sand) */ const g = hill(x, y), c = cut.at(x, y) + 0.5; return cut.street(x, y) ? Math.min(g, c) - 0.8 : g - c > 0.75 ? c : g; } /* (where another street's cut took the hill behind a bank its hem ends down there: up at the old hill it stood as a spike between two streets; where it ends in another street it goes under that one: brown squares lay on the asphalt of a crossing) */, "#7d6c4a", 2 /* (m over the hill's top: a cell of the raster aslant. At 1.2 the hill was left out up to 0.4 m farther than that, a slit down to the floor) */, null, cut.street); const l = dug ? fillBanks(dug.segs, (r) => (r < 0 ? r > -1e6 : dug.rows[r]?.soft), bank, hill, { c: VERGE_C, foot: BANK_C }) : null; if (b.index.length || l?.index.length) e.dug = topOf([b, l].filter((q) => q?.index.length)); add(lowered(b), mats.layer.floor, true); yield "cut banks"; if (l) add(lowered(l), mats.layer.verge, true); yield "fill banks"; const { n, step, half: h0 } = cut; /* (over the open sea its own sheet stays whole, but for the water of the bed up to the shore: the bed's square cells left holes in it, brown plates and a zigzag line) */ const whole = (x, y) => open(x, y) && (beds.clear(x, y, 9) > -1 || (open(x - step, y) && open(x + step, y) && open(x, y - step) && open(x, y + step))); const pt = (k) => [(k % n) * step - h0, Math.floor(k / n) * step - h0], sea = beds ? cut.z.map((z, k) => (z < 9e3 && whole(...pt(k)) ? 1 : 0)) : null; putCut(o.renderer, e, { ...cut, at: cut.at, rim: sea ? sea.map((w, k) => w || cut.rim?.[k] || 0) : cut.rim, z: cut.z.map((z, k) => (sea?.[k] ? STAYS : z < 9e3 && (cut.rim?.[k] || z < hill(...pt(k))) ? z : 1e4)) }, hill) /* (only what is cut: on a slope the lowest corner of a cell that is not lay under its other side, and the ground had holes along a lane) */; cut.banks = null; yield "banks"; }
    // before a measured street's ends: footpath and asphalt from its own edge out to the map's crossing street
    for (const st of e.streets || []) { const T = (P) => P.flatMap(([a, q]) => { const [X, Y] = f.toM(...st.f.at(a, q)); return [X - ox, Y - oy]; });
      for (const m of mouths(st, p.roads, (u, v) => st.f.inv(...f.toL(u + ox, v + oy)), D.widthOf)) { if (T([[m.at, 0]]).some((v) => Math.abs(v) > H)) continue; // (the tile this end lies in lays it)
        if (m.foot) add(polygons([T(m.foot)], WALK, PAVE.walk + 0.006, baseLift), mats.layer.walk); add(polygons([T(m.road)], ROAD[2].c, PAVE.road(0) + 0.004, baseLift), mats.layer.road); } }
    yield "dashes";
    if (e.sp && p.core?.lines) { const core = decodeRoads(p.core, DRIVEN), g = buildGraph([], { core }); p.core = { ...p.core, lines: linesBy(g, core, p.zebras, p.laneMarks?.stops), only: onlyBy(g, core, p.laneMarks?.arrows) }; yield "lines"; } // (its traffic waits at the lines as they are drawn)
    const low = (z) => !(bridgeLift?.(z.x, z.y) > 0.4), across = (p.zebras || []).concat(p.laneMarks?.stops || []).filter(low), arrowsAt = (p.laneMarks?.arrows || []).filter(low); // (tiles.js plan: crossings mapped, in photos, inferred at signals; stop lines and arrows in photos)
    if (p.T.portals?.length && !o.paint) { // (a long tunnel's mouth: as wide as the road that ends there is drawn)
      const lanes = segGrid(p.roads.filter((r) => r[0] < 5), (r) => D.widthOf(r) / 2), track = segGrid((p.T.rail || []).filter((r) => !r[0]), () => 2.1), half = (x, y, rail, any) => { const n = (rail ? track : lanes).nearest(x, y, 8); return !n || (!any && Math.max(Math.abs(x), Math.abs(y)) > H) /* (any: also in the next tile's strip) */ ? null : rail ? 2.1 : D.widthOf(n.row) / 2; };
      const ends = (line?.runs || []).flatMap((q) => [[q.row[1], q.row[2], q.z[0]], [q.row.at(-2), q.row.at(-1), q.z.at(-1)]]), railZ = (x, y) => { let m = 8, h = null; for (const [a, c, z] of ends) { const d = Math.hypot(a - x, c - y); if (d < m) { m = d; h = z; } } return h ?? e.surf(x, y); };
      for (const [x, y, deg, rail] of p.T.portals) if (rail && half(x, y, true) != null) { const a = (deg * Math.PI) / 180; works.push(...tunnelParts({ x: x - Math.cos(a), y: y - Math.sin(a), z: railZ(x, y) + 0.43, h: a + Math.PI, deep: 0 })); }
      const b = portals(p.T.portals, (x, y, rail) => half(x, y, rail), (x, y) => (half(x, y, true) != null && half(x, y, false) == null ? railZ(x, y) : e.surf(x, y))); if (b) { add(b.frame, mats.layer.kerb); add(b.holes, holeMat()); e.mouths = postsOf(p.T.portals, half); }
    }
    if (works.length) drawRailworks(works).then((d) => { if (!d) return; if (e.g === g) g.add(d); else d.traverse((n) => { if (n.isInstancedMesh) { unspread(n); n.dispose(); } }); }).catch((err) => console.warn("game: railworks", err));
    const tracks = (e.crossings || []).flatMap((c) => { const [a, b] = c.sides.map((s) => (s.x - c.x) * c.ux + (s.y - c.y) * c.uy), m = [Math.min(a ?? 0, b ?? 0), Math.max(a ?? 0, b ?? 0)]; const v = (m[0] + m[1]) / 2; return [{ x: c.x + c.ux * v, y: c.y + c.uy * v, ux: c.ux, uy: c.uy, stops: [], half: (m[1] - m[0]) / 2 + 1 }]; });
    add(markings(p.marked, (row) => row.ln || [1, 1], baseLift, rowGround, across.concat(tracks), arrowsAt, e.sp, (p.things?.pts || []).filter((t) => /bus_(stop|shelter)$/.test(t[5] || "")).map((t) => [t[1], t[2]])), mats.layer.mark); yield "marks";
    if (across.length) add(zebraBands(across, streetG), mats.layer.mark);
    if (e.crossings?.length) { const P = railMarks(e.crossings, e.crossRoad, e.sp, (r) => (r.ln ? Math.sign(r.ln[0]) - Math.sign(r.ln[1]) : 0), p.T.rail.filter((r) => !r[0])); if (P.length) add(markPaint(P, streetG), mats.layer.mark);
      const L = e.crossings, top = (x, y) => e.surf(x, y), arms = (e.arms = armsOf(L, top)); // (their barriers, lamps and guard's houses stand open: no train runs out here yet)
      drawCrossings(L, arms, top).then((d) => { if (!d) return; if (e.g !== g) { d.group.traverse((n) => { if (n.isInstancedMesh) { unspread(n); n.dispose(); } }); return; } for (const a of arms) d.place(a); g.add(d.group); }).catch((err) => console.warn("game: level crossings", err)); }
    yield "zebras";
    // buildings: OSM footprints, then the ML ones the fit kept (heights: OSM, Microsoft, the GHSL cell, else the
    // style's guess), a slice of rows at a time, merged into one mesh
    const rows = p.buildings.concat(p.ms).filter((r) => !D.isFront(r));
    if (!o.paint) { const p = redLamps(rows.filter((r) => heightOf(r) >= TALL).flatMap((r) => { const q = corners(r), z = gr((q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2) + heightOf(r) + 0.8; return q.map(([x, y]) => [x, z, -y]); })); if (p) g.add(p); }
    // buildings: OSM footprints, then the ML ones the fit kept (heights: OSM, Microsoft, the GHSL cell, else the
    // style's guess), built off-thread in worker.js (with synchronous sliced main-thread fallback when Worker is absent)
    if (rows.length) {
      if (o.lodTier?.() !== "clean") while (pbrIdx < kinds.length) { kinds[pbrIdx++].map.userData.facadePbrInit?.(); yield "pbr"; }
      // (two cells more on each side: a house over the seam goes down to the next tile's ground, not to the height at the edge carried on; Cao Bằng, up to 4.2 m in the air)
      const W1 = N + 5, hw = new Float64Array(W1 * W1);
      for (let j = 0; j < W1; j++) for (let i = 0; i < W1; i++) {
        const a = Math.min(Math.max(i - 2, 0), N), b = Math.min(Math.max(j - 2, 0), N), q = a === i - 2 && b === j - 2 ? null : o.ground(ox - H + (i - 2) * GS, oy + H - (j - 2) * GS);
        hw[j * W1 + i] = q?.[1] >= 9 ? q[0] : hv[b * P1 + a]; // (the next country tile not there yet: as at the edge)
      }
      const wide = gridHeight(hw, H + 2 * GS, N + 4), foot = (x, y) => { if (Math.max(Math.abs(x), Math.abs(y)) <= H) return gr(x, y); const [lx, ly] = hb ? f.toL(x + ox, y + oy) : [0, 0]; return hb && Math.abs(lx) < hb && Math.abs(ly) < hb ? gr(x, y) : wide(x, y); }; shoreFeet(rows, inWet, foot);
      const land = (x, y) => { let z = Infinity; for (const [u, v] of [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]]) z = Math.min(z, Math.max(open(x + u, y + v), e.dug?.(x + u, y + v) ?? -Infinity)); return z; }; // (a wall goes down to the ground as drawn: beside a cutting that is lower than the hill it was measured on)
      const w = worker();
      let useSync = !w;
      if (w) {
        const validRows = rows.filter((row) => ((row.length - 2) >> 1) >= 3);
        const msg = { rows: validRows, roads: p.roads, look: p.look, roofs: p.roofs, region: p.T.region, lift: LIFT, origin: [(e.x + 0.5) * 2 * H, -(e.y + 0.5) * 2 * H] }, xfer = [];
        if (cut) xfer.push((msg.cornerLand = Float32Array.from(validRows.flatMap((r) => { const z = []; for (let j = 2; j + 1 < r.length; j += 2) z.push(land(r[j], r[j + 1])); return z; }))).buffer);
        const [e0, f0] = hb ? f.toL(ox, oy) : [0, 0], rBox = H * Math.SQRT2 + 1;
        if (lev || (hb && Math.abs(e0) - rBox < hb && Math.abs(f0) - rBox < hb)) {
          const rg = new Float32Array(validRows.length);
          for (let ri = 0; ri < validRows.length; ri++) {
            const row = validRows[ri], m = (row.length - 2) >> 1;
            let cx = 0, cy = 0;
            for (let j = 2; j + 1 < row.length; j += 2) { cx += row[j]; cy += row[j + 1]; }
            rg[ri] = gr(cx / m, cy / m);
          }
          const cg = Float32Array.from(validRows.flatMap((r) => { const z = []; for (let j = 2; j + 1 < r.length; j += 2) z.push(foot(r[j], r[j + 1])); return z; }));
          msg.rowGround = rg; msg.cornerGround = cg;
          xfer.push(rg.buffer, cg.buffer);
        } else {
          msg.hv = hw; msg.H = H + 2 * GS; msg.N = N + 4;
        }
        e.bldgWait = true; e.bldgGeom = null; e.bldgErr = false;
        requestBuildings(msg, xfer).then((res) => {
          if (dead || tiles.get(e.key) !== e || e.died != null) {
            if (res?.geom) free(res.geom.position, res.geom.color, res.geom.normal, res.geom.uv, res.geom.front, res.geom.index);
            return;
          }
          e.bldgWait = false;
          if (res?.error) { e.bldgErr = true; console.warn("game: street buildings", e.key, res.error); }
          else e.bldgGeom = res?.geom || null;
          pump();
        });
        yield "buildings_wait";
        if (e.bldgErr) { useSync = true; }
        else if (e.bldgGeom?.index?.length) {
          const b = e.bldgGeom; e.bldgGeom = null;
          const bg = geo(b, false);
          freeGeoScratch();
          for (const q of b.groups) bg.addGroup(q.start, q.count, q.mat);
          bg.computeBoundingSphere();
          syncGlass();
          const m = new Mesh(bg, [...mats.fac]); m.castShadow = true; m.receiveShadow = true; g.add(m);
          yield "buildings";
        }
      }
      if (useSync) {
        const parts = [], bopt = { slopedGround: true, land: cut && land, tags: lookTags(p.look), roadD: roadIndex(p.roads), detail: true, blocks: false, roofs: p.roofs, region: p.T.region, lift: LIFT, origin: [(e.x + 0.5) * 2 * H, -(e.y + 0.5) * 2 * H], around: rows, from: 0 };
        let step = ROWS_PER_SLICE;
        for (let i = 0; i < rows.length; i += step) {
          const t0 = performance.now(), n = step;
          bopt.from = i; const b = geomBuildings(rows.slice(i, i + n), foot, bopt), t = new BufferGeometry(); // (normals here, a slice each)
          t.setAttribute("position", new BufferAttribute(b.position, 3)); t.setIndex(new BufferAttribute(b.index, 1)); t.computeVertexNormals();
          b.normal = t.attributes.normal.array; parts.push(b);
          step = Math.max(20, Math.min(n * 2, Math.round((n * STEP_MS) / Math.max(0.1, performance.now() - t0)))); // (the next slice's rows: ~STEP_MS of work, dense old quarters take fewer)
          yield "buildings";
        }
        if (parts.length) {
          const mg = mergeParts(parts);
          let b; while (!(b = mg.next()).done) yield "merge";
          b = b.value;
          const bg = geo(b, false);
          freeGeoScratch();
          for (const q of b.groups) bg.addGroup(q.start, q.count, q.mat);
          bg.computeBoundingSphere();
          syncGlass();
          const m = new Mesh(bg, [...mats.fac]); m.castShadow = true; m.receiveShadow = true; g.add(m);
          yield "merge";
        }
      }
    }
    const fix = (e.fix = []), inst = (geo0, list, fn, into = g) => { // (fix: what a blow moves or fells, fixtures())
      if (!list.length) return;
      const im = new InstancedMesh(geo0, mats.thing, list.length);
      list.forEach((a, i) => { fn(a); im.setMatrixAt(i, tmpM); });
      im.computeBoundingSphere(); im.castShadow = true; into.add(im); return im;
    };
    // every thing (measured, modelled, illustrative: tiles.js plan things) as its catalog archetype: trees through the
    // region's kit models (countrydraw.js streetTrees: a mapped species' own, else the country layer's rule), the rest
    // (and a tree whose model is not in yet) as the archetype's stand-in, one InstancedMesh per shape and tile; the small
    // props in their own group, drawn only within SMALL_R of the camera
    const { trees: TREE, small: SMALL } = rulesCache?.groups || D.standInGroups(rulesCache?.map);
    const treeAt = ([, x, y]) => tmpM.compose(tmpP.set(x, sf(x, y), -y), tmpQ.setFromAxisAngle(UP, x * 7.1 + y), tmpS.setScalar(0.85 + ((x * 13 + y * 7) % 1 + 1) % 1 * 0.3));
    const top = (geo0, x, y) => { const b = geo0.boundingBox || (geo0.computeBoundingBox(), geo0.boundingBox), k = tmpM.elements, s = Math.hypot(k[0], k[2]), r = (Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2) * s; crown(x, y, sf(x, y) + b.max.y * k[5] - r, r); };
    /** The crowns of a stand of trees: one over each of its trunks, as wide as the stand reaches past the outermost. */
    const crownsOf = (q, x, y, yaw, s) => {
      const b = q.geo.boundingBox || (q.geo.computeBoundingBox(), q.geo.boundingBox), out = Math.max(0, ...q.feet.map((f) => Math.max(Math.abs(f[0]), Math.abs(f[1])))), r = Math.max(1.5, Math.max(b.max.x, -b.min.x, b.max.z, -b.min.z) - out) * s, c = Math.cos(yaw), n = Math.sin(yaw);
      for (const [u, v] of q.feet) { const X = x + (u * c + v * n) * s, Y = y + (u * n - v * c) * s; crown(X, Y, sf(X, Y) + b.max.y * s - r, r); }
    };
    let pts = p.things.pts; if (o.paint) pts = pts.filter((t) => !LEAFY.has(t[0])); // (drawn above, with the map's crowns)
    const kt = o.kitTrees?.();
    if (kt) {
      const tr = [], other = [];
      for (const t of pts) (TREE.has(t[0]) ? tr : other).push(t);
      const urban = p.T.settlement === "city" || p.T.settlement === "town", want = tr.map((t) => [t[1], t[2], t[5] || (urban ? D.streetTree(p.T.region, t[1] + ox, t[2] + oy) : null), t]); let st = kt(want, o.frame());
      if (st.wait) { // (their models are on the way: other squares go on meanwhile, 10 s at most)
        const go = () => { if (e.bldgWait) { e.bldgWait = false; pump(); } }; e.bldgWait = true; st.wait.then(go, go); setTimeout(go, 10000); yield "wait"; st = kt(want, o.frame(), true);
      }
      if (st.mat) { const mainRoad = segGrid(p.roads.filter((r) => r[0] <= 3), (r) => D.widthOf(r) / 2); st.mat.dispose(); const kinds = new Map(); for (const q of st.groups) { const im = new InstancedMesh(q.geo, mats.kitTree, q.list.length); q.list.forEach(([x, y], i) => { treeAt([0, x, y]); { const m = byMain(mainRoad, x, y), E = tmpM.elements; if (m != null) { E[5] *= tallerBy(q.geo.name, E[5]); const w = slimBy(q.geo.name, treeForm(x, -y), Math.hypot(E[0], E[2]), E[5], m[0]); for (const k of [0, 2, 8, 10]) E[k] *= w; } } q.seat?.(tmpM.elements, sf, x, y, Math.hypot(tmpM.elements[0], tmpM.elements[2])); im.setMatrixAt(i, tmpM); top(q.geo, x, y); }); kitIm(e, im, q.geo); g.add(im); { const s = q.geo.name.replace(/_s\d$/, ""); (kinds.get(s) || kinds.set(s, []).get(s)).push(im); } const rs = q.list.map(([x, y], i) => trunkRadius(q.geo.name, 0, true) * (treeAt([0, x, y]), tmpM.getMaxScaleOnAxis()) * treeForm(x, -y).girth); q.list.forEach(([x, y], i) => (e.stems ||= new Map()).set(`${x},${y}`, rs[i])); e.occ = null; fix.push({ im, list: q.list, k: 0, cls: "trunk", rs }); } for (const L of kinds.values()) { const far = farShapes(L); if (far) { kitIm(e, far, far.geometry); g.add(far); } } }
      pts = other.concat(st.rest.map((r) => r[3]));
      yield "trees";
    }
    const kl = o.kitLife?.(); // (divworld: crops, forest stands, ponds, herds and farmers of the region on the tile's clear spots)
    if (kl && p.life?.length) {
      const sl = kl(p.life, o.frame(), p.all.length > 60), O = occupancy(); // (named: hit() answers with the owner, and "" read as nobody: a stand's stem stood in a street tree at Đồng Xoài; a stand none of whose trunks is in a tree or a post that stands there, or in another stand's)
      for (const [x, y, r] of (e.occ = null, held(e)).near(0, 0, 2 * H, (k) => k === "rooted" || k === "heads")) O.add("stood", [[x, y, r]]);
      for (const q of sl.groups) if (q.cls !== "thing") q.list = q.list.filter(([x, y, yaw, s]) => { const c = Math.cos(yaw) * s, n = Math.sin(yaw) * s, F = q.feet.map(([u, v, r]) => [x + u * c + v * n, y + u * n - v * c, r * s]); if (F.some((f) => O.hit(...f) || fenced(e).hit(...f) || inHouse(e, ...f) || Math.max(Math.abs(f[0]), Math.abs(f[1])) > H - f[2])) return false; /* (nor over the seam, where the next tile has its own) */ O.add("stood", F); return true; });
      sl.groups = sl.groups.filter((q) => q.list.length);
      e.trunks = sl.groups.flatMap((q) => q.list.flatMap(([x, y, yaw, s]) => { const c = Math.cos(yaw) * s, n = Math.sin(yaw) * s; return q.cls === "thing" ? [] : q.feet.map(([u, v, r]) => [x + u * c + v * n, y + u * n - v * c, r * s, , `${x},${y}`]); })); e.goods = sl.groups.flatMap((q) => (q.cls === "thing" ? q.list.map(([x, y, , s]) => [x, y, Math.max(0.3, ...q.feet.map((d) => Math.hypot(d[0], d[1]) * 0.6 + d[2])) * s]) : [])); e.occ = null; // (every trunk of a stand, a beast's body, a hut: countrydraw.js feetOf)
      if (sl.mat) { sl.mat.dispose(); for (const q of sl.groups) { const im = new InstancedMesh(q.geo, mats.kit, q.list.length); q.list.forEach(([x, y, yaw, s], i) => { tmpM.compose(tmpP.set(x, 0, -y), tmpQ.setFromAxisAngle(UP, yaw), tmpS.setScalar(s)); q.seat(tmpM.elements, sf, x, y, s); im.setMatrixAt(i, tmpM); if (q.cls === "trunk") crownsOf(q, x, y, yaw, s); }); kitIm(e, im, q.geo); g.add(im); if (q.cls === "thing" || (q.cls === "trunk" && q.feet.length === 1)) fix.push({ im, list: q.list, k: 0, cls: q.cls, r: q.feet[0]?.[2] || 0.3 }); } }
      yield "life";
    }
    p.life = null; // (drawn)
    // the street lamps' light by night (systems/lamps.js has the square's): a warm pool under each
    const lamps = o.paint ? [] : pts.filter((t) => t[0] === "lamp");
    const small4 = o.paint || !p.T.settlement || p.T.settlement === "rural" ? [] : alleyLamps(p.roads, H, lamps);
    if (lamps.length + small4.length && globalThis.document) {
      e.lights = lamps.map(([, x, y, yaw]) => { const u = x + Math.sin(yaw) * 1.5, v = y - Math.cos(yaw) * 1.5; return [u, sf(u, v), v, 6.8]; });
      for (const [x, y] of small4) e.lights.push([x, sf(x, y), y, 4.6]);
      const im = new InstancedMesh(POOL.geo ??= new PlaneGeometry(16, 16).rotateX(-Math.PI / 2), POOL.mat ??= poolMat(), e.lights.length), hd = new InstancedMesh(POOL.head ??= new BoxGeometry(0.34, 0.06, 0.54), POOL.lit ??= new MeshBasicMaterial({ color: "#ffe2a8" }), e.lights.length);
      e.lights.forEach(([u, z, v, h], i) => { const k = h / 6.8; im.setMatrixAt(i, tmpM.compose(tmpP.set(u, z + 0.2, -v), tmpQ.identity(), tmpS.setScalar(k))); hd.setMatrixAt(i, tmpM.compose(tmpP.set(u, z + h + 0.02, -v), tmpQ, tmpS)); });
      im.computeBoundingSphere(); hd.computeBoundingSphere(); g.add(im, hd);
    }
    { const c = e.cells || e.cls, sea = (r) => afloat(c, H, r, e.cells ? 2 : 0), D = decksOf(p.all.filter((r) => !sea(r)), inWet, yard).concat(decksOf(p.all.filter(sea), () => true, yard)); if (D.length) { const q = decksGeo(D), m = new Mesh(q, deckMat()); q.userData.own = true; m.name = "decks"; m.castShadow = m.receiveShadow = true; g.add(m); yield "decks"; } }
    // a wood from afar: its trees stand 20 m apart and end small and pale, a bald slope between them; each bears a wide low crown from 120 m on (systems/flora.js has the square's)
    const wood = o.paint ? [] : p.trees.filter((t) => t[2] === 2);
    if (wood.length) {
      { const B = polyGrid(p.all, 2), R = segGrid(p.roads, (r) => (D.widthOf(r) * (o.roadK || 1)) / 2); yield "woods"; const cs = e.cells || e.cls, rim = e.cells ? 2 : 0, N = Math.sqrt(cs?.length || 0), low = (x, y) => cs?.[(Math.floor((H - y) / 100) + rim) * N + Math.floor((x + H) / 100) + rim] === 12; for (let i = 0, n = wood.length; i < n; i++) { const [x, y] = wood[i], m = low(x, y); wood[i] = [x, y, m]; for (let k = 0, q = m ? 13 : 7; k < q; k++) { const a = x * 7.1 + y + k * 2.4, r = 14 * Math.sqrt((k + 0.7) / q), u = x + r * Math.cos(a), v = y + r * Math.sin(a); if (Math.abs(u) < H && Math.abs(v) < H && !B.touch(u, v, 4) && R.clear(u, v, 6) > 4 && !(m ? [[0, 0]] : FOOT).some(([a, b]) => inWet(u + a, v + b))) wood.push([u, v, m]); } } yield "woods"; } // (as close and as fine as the country's canopy beside it, tile-hills.js clump: 200 crowns a hectare, 360 lower and smaller ones of mangrove; the square lay thin and coarse in the wood)
      const q = (AFAR.geo ??= farCrown()).clone(), im = new InstancedMesh(q, mats.wood, wood.length), L = new Float32Array(wood.length * 4), tone = new Color(), w = o.wood?.(p.T.x, p.T.y), C = w && q.attributes.color, of = hex3("#47703a");
      if (w) hex3(w).forEach((c, k) => { for (let i = 0; i < C.count; i++) C.setComponent(i, k, (C.getComponent(i, k) * c * CANOPY[k]) / of[k]); }); // (in the green of the country's own canopy round it, systems/tile-hills.js: a square of other trees lay in the wood. Not by the instances' tint: one redder than green is a leaf turned rust)
      wood.forEach(([x, y, m], i) => { const a = ((x * 13 + y * 7) % 1 + 1) % 1, s = (0.4 + 0.5 * a ** 1.6) * (m ? 0.72 : 1); im.setMatrixAt(i, tmpM.compose(tmpP.set(x, sf(x, y), -y), tmpQ.setFromAxisAngle(UP, x * 7.1 + y), tmpS.set(s, (0.75 + 0.35 * a) * (m ? 0.6 : 1), s))); { const v = (0.6 + 0.75 * ((a * 7) % 1)) * (0.86 + 0.14 * Math.sin((x + ox) / 21) * Math.sin((y + oy) / 17)), w = (a * 23) % 1; im.setColorAt(i, tone.setRGB(v * (0.8 + 0.22 * w), v * (0.94 + 0.1 * w), v * (1.06 - 0.1 * w))); } /* (as uneven as the canopy: tile-hills.js LOOK.wood) */ L.set([110, 140, 0, 0], i * 4); });
      q.userData.own = true; q.setAttribute("lodF", new InstancedBufferAttribute(L, 4)); im.name = "woods"; im.computeBoundingSphere(); g.add(im); yield "woods";
    }
    const by = new Map(), small = new Group();
    small.name = "small props"; g.add(small); e.small = small;
    for (const t of pts) { if (!things[t[0]]) continue; (by.get(t[0]) || by.set(t[0], []).get(t[0])).push(t); }
    for (const [shape, list] of by) {
      const wall = shape === "shopfront" || shape === "shrine" || shape === "kiosk";
      const im = inst(things[shape], list, TREE.has(shape) ? (t) => { treeAt(t); top(things[shape], t[1], t[2]); } : ([, x, y, yaw]) => tmpM.compose(tmpP.set(x, wall ? lift(x, y) : sf(x, y), -y), tmpQ.setFromAxisAngle(UP, yaw), tmpS.setScalar(1)), SMALL.has(shape) ? small : g); if (thingClass(shape)) fix.push({ im, list, k: 1, cls: thingClass(shape), r: thingRadius(shape) });
      yield "things";
    }
    // lines: power wires (three conductors, a sag between vertices), walls, fences, hedges (OSM barriers)
    const wv = [], wc = [], qb = { position: [], color: [], index: [] };
    let nl = 0;
    for (const [shape, h, xy] of p.things.lines) {
      if (++nl % 250 === 0) yield "lines"; // (a slice of lines at a time: a walled town has thousands)
      if (shape === "wire") {
        for (let i = 0; i + 3 < xy.length; i += 2) {
          const ax = xy[i], ay = xy[i + 1], bx = xy[i + 2], by2 = xy[i + 3], L = Math.hypot(bx - ax, by2 - ay), n = Math.max(2, Math.min(8, Math.round(L / 12)));
          if (L < 1) continue;
          const nx = -(by2 - ay) / L, ny = (bx - ax) / L, sag = Math.min(2.5, L * 0.02);
          for (const o of h > 10 ? [-3, 0, 3] : [-0.5, 0.5]) for (let k = 0; k < n; k++) for (const u of [k / n, (k + 1) / n]) {
            const x = ax + (bx - ax) * u + nx * o, y = ay + (by2 - ay) * u + ny * o;
            wv.push(x, lift(x, y) + h - sag * 4 * u * (1 - u), -y); wc.push(0.16, 0.16, 0.17);
          }
        }
        continue;
      }
      const col = shape === "wall" ? [0.78, 0.76, 0.72] : shape === "hedge" ? [0.33, 0.5, 0.26] : [0.45, 0.42, 0.38];
      for (let i = 0; i + 3 < xy.length; i += 2) {
        const ax = xy[i], ay = xy[i + 1], bx = xy[i + 2], by2 = xy[i + 3], g0 = lift(ax, ay), g1 = lift(bx, by2), b0 = qb.position.length / 3;
        qb.position.push(ax, g0, -ay, bx, g1, -by2, bx, g1 + h, -by2, ax, g0 + h, -ay);
        for (let k = 0; k < 4; k++) qb.color.push(...(k < 2 ? col.map((c) => c * 0.8) : col));
        qb.index.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
      }
    }
    if (wv.length) { e.wires = new Float32Array(wv); const lg = new BufferGeometry(); lg.setAttribute("position", new BufferAttribute(new Float32Array(wv), 3)); lg.setAttribute("color", new BufferAttribute(new Float32Array(wc), 3)); lg.userData.own = true; g.add(new LineSegments(lg, mats.wire)); }
    if (qb.index.length) { const bg = new BufferGeometry(); bg.setAttribute("position", new BufferAttribute(new Float32Array(qb.position), 3)); bg.setAttribute("color", new BufferAttribute(new Float32Array(qb.color), 3)); bg.setIndex(qb.index); bg.computeVertexNormals(); bg.userData.own = true; const m = new Mesh(bg, mats.fence); m.castShadow = true; g.add(m); }
    yield "lines";
    for (const { name } of p.streets || []) { const st = e.streets?.find((s) => s.doc.file === name); while (st && st.deep >= st.doc.fronts.length && !measured.step(st)) yield "wait"; } // (seen together; a street that reaches into a tile not wanted yet waits for that one)
    if (o.eye && !o.flat && !o.paint) { e.behind = behind(root, g, new Box3().setFromObject(g), o.eye, o.low, () => e.fa > 0); yield; } // (its arrays are still here)
    g.traverse((n) => { // (placed and painted once: those arrays live on the GPU; the kit's shared buffers stay)
      if (!n.isInstancedMesh) return;
      if (n.userData.per || n.parent?.isInstancedMesh) return; // (a crossing's or a railway work's, in already and laid by distance: its places are written again)
      if (!o.paint && e.kit?.includes(n) && spread(n)) { e.lv = -1; return; } // (its level may have been set while the tile was being built)
      if (fix.some((q) => q.im === n)) return; // (what a blow may fell is read again: fixture())
      if (n.userData.base || n.parent?.userData.base || n.parent?.name === "level crossings") return; // (railway works and crossings that came in while the tile was being built: their levels are laid and their barriers moved again)
      if (!n.boundingSphere) n.computeBoundingSphere(); /* (while its places can be read: the renderer asks for it when it sorts, and where the array was gone by then each frame ended in an error) */ n.instanceMatrix.onUpload(gone);
      for (const k of ["paintA", "paintB"]) n.geometry.attributes[k]?.onUpload(gone);
    });
    track(g);
    root.add(g);
    e.born = now(); for (const st of e.streets || []) if (st.done) st.root.visible = true;
    e.prov = p.T.province; p.buildings = p.ms = null; // (drawn: the collision keeps p.all)
  }
  /** A kit model's instances in tile e (regional houses, trees, life): its level follows the camera (relevel). */
  function kitIm(e, im, g0) { dress(im); im.userData.model = g0.name; varyCopies(im, g0.name); im.computeBoundingSphere(); (e.kit ||= []).push(im); e.lv = -1; }
  /** geom.js buildings() outputs → one, the index grouped by material again (a generator: one part a step). */
  function* mergeParts(parts) {
    if (parts.length === 1) { delete parts[0].kitc; return parts[0]; }
    let nv = 0, ni = 0;
    const per = new Array(8).fill(0);
    for (const b of parts) { nv += b.position.length / 3; ni += b.index.length; for (const gq of b.groups) per[gq.mat] += gq.count; }
    const position = new Float32Array(nv * 3), color = new Float32Array(nv * 3), normal = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), front = new Float32Array(nv * 2), index = nv <= 65536 ? new Uint16Array(ni) : new Uint32Array(ni), groups = [];
    const at = []; // each material's next index slot
    for (let mat = 0, q = 0; mat < 8; mat++) { at[mat] = q; if (per[mat]) groups.push({ start: q, count: per[mat], mat }); q += per[mat]; }
    let v = 0;
    for (const b of parts) {
      position.set(b.position, v * 3); color.set(b.color, v * 3); normal.set(b.normal, v * 3); if (b.uv) uv.set(b.uv, v * 2); if (b.front) front.set(b.front, v * 2);
      for (const gq of b.groups) { let q = at[gq.mat]; for (let i = gq.start; i < gq.start + gq.count; i++) index[q++] = b.index[i] + v; at[gq.mat] = q; }
      v += b.position.length / 3;
      free(b.position, b.color, b.uv, b.front, b.index, b.kitc, b.normal);
      yield;
    }
    return { position, color, normal, uv, front, index, groups };
  }
  const bare = () => { for (const e of tiles.values()) if (e.plan && !e.born && e.died == null && !(e.d > 0)) return true; return false; }; // (the square the player stands on has no streets and houses yet: a busy computer gives it a slot at every 100 ms)
  const idle = (f) => (!globalThis.requestIdleCallback ? setTimeout(f, 16) : o.hurry?.() ? setTimeout(f, 0) : requestIdleCallback(f, { timeout: bare() ? 100 : 600 })); // (hurry: someone waits for the first picture; a moving map leaves hardly any idle time)
  const groundIn = (e) => [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].every(([a, b]) => (o.ground(e.ox + a * e.H * 0.99, e.oy + b * e.H * 0.99)?.[1] ?? 0) >= 9);
  function pump() {
    if (pumping || dead) return;
    pumping = true; const asked = performance.now();
    idle(() => {
      pumping = false;
      if (dead) return;
      // nearest first, one tile at a time, only where the ground under it is in (the finest country tile, or the diorama)
      const ready = [...tiles.values()].filter((e) => e.plan && !e.born && e.died == null && !e.bldgWait && (e.gen || groundIn(e))).sort((a, b) => a.d - b.d);
      const e = ready[0];
      if (e) {
        const t0 = performance.now(), slice = sliceOf(t0 - asked, bare());
        e.gen ??= steps(e);
        try {
          for (let t1 = t0, r; !(r = e.gen.next()).done; t1 = performance.now()) {
            const dt = performance.now() - t1; if (dt > stats.stepMax) { stats.stepMax = dt; stats.step = r.value; } stats.steps[r.value] = Math.max(stats.steps[r.value] || 0, Math.round(dt * 10) / 10);
            if (r.value === "wait" || e.bldgWait || performance.now() - t0 + Math.max(dt, STEP_MS * 3) > slice) break; // (the next step would likely end past the slice, or waiting on worker)
          }
        } catch (err) { lost(e, err); }
        const ms = performance.now() - t0;
        stats.buildMs += ms; stats.sliceMax = Math.max(stats.sliceMax, ms);
        if (e.born) { stats.builds++; e.gen = null; }
      }
      if ([...tiles.values()].some((x) => x.plan && !x.born && x.died == null)) (e ? pump() : setTimeout(pump, 500));
    });
  }
  function drop(e) {
    if (e.g) {
      e.g.traverse((n) => {
        if (!n.isMesh && !n.isLine) return;
        n.onBeforeRender = null; unspread(n);
        if (n.isInstancedMesh) { free(n.instanceMatrix.array); n.dispose(); } // (as stream.js letGo)
        if (n.geometry.userData.painted) dropPainted(n.geometry);
        else if (n.geometry.userData.own) {
          free(n.geometry.index?.array);
          for (const k in n.geometry.attributes) free(n.geometry.attributes[k].array);
          n.geometry.dispose();
        }
      });
      e.paint?.x.dispose(); e.paint?.mt.dispose(); e.paint = null;
      e.g.removeFromParent(); e.g = null; e.behind?.drop(); e.behind = null;
    }
    e.brLift = null; e.liftFor = null; e.dug = null; e.track = null; dropCut(e);
  }
  /** Out of range or a new scene: off the mask at once, faded out (dropped at once when not drawn yet). */
  function retire(e, at = now()) {
    e.sim?.close(); e.sim = null; e.drive = null; e.L = e.rg = e.FR = null; e.grid = e.yards = e.lone = e.piers = null; e.block = null; e.shown = false;
    if (e.born && e.g) e.died = at; else { drop(e); tiles.delete(e.key); }
    measured?.left(e.streets, e); e.streets = null;
    rects();
  }
  // One mask for two worlds, the 2.5D map's and the role-play's: whichever is being drawn has its own squares in it. The other one, built unseen meanwhile,
  // writes nothing there (on the way back up the map's world took it at its first tile, and the country's houses stood inside the street tiles' own).
  const mine = () => !DET.by || DET.by === tiles || now() - DET.at > 0.3;
  /** This world is drawn now: the mask is its own at once. */
  function mask() { if (DET.by === tiles) return; DET.by = null; setMaskFrame(F()); rects(); }
  /** The tiles fully faded in: the mask's boxes (the country layer's frame: x east, z south). */
  function rects() {
    let n = 0; const m = mine();
    for (const e of tiles.values()) if (e.shown && n < MAXR) { if (m) DET.uDet.value[n].set(e.ox - e.H, -e.oy - e.H, e.ox + e.H, -e.oy + e.H), setFree(n, e.plan?.wild); n++; }
    if (m) { DET.uDetN.value = n; DET.by = tiles; DET.at = now(); hideCovered(); }
    stats.tiles = n; stats.floors = [...floors.values()].filter((e) => e.g).length; stats.buildings = 0; stats.km = 0;
    for (const e of tiles.values()) if (e.plan && e.died == null) { stats.buildings += e.plan.stats.buildings + e.plan.stats.ms; stats.km += e.plan.stats.km; }
  }
  const clearFrame = () => {
    clearStreetTex();
    for (const e of [...tiles.values()]) { measured?.left(e.streets, e); e.streets = null; drop(e); e.sim?.close(); tiles.delete(e.key); }
    for (const e of floors.values()) drop(e); floors.clear();
    pending.clear();
    last = null;
    frameKey = "";
    rects();
  };

  /** Is every square of the box (map units) here to its full, or known to have none (a failed one: neither)? */
  function whole(x0, y0, x1, y1) {
    const e0 = tiles.values().next().value; if (!e0) return false;
    const s = (2 * e0.H) / M_;
    for (let i = Math.floor(x0 / s); i * s < x1; i++) for (let j = Math.floor(y0 / s); j * s < y1; j++) { const e = tiles.get(`${i}/${j}`); if (!e || !(e.shown || (e.none && !e.failed))) return false; }
    return true;
  }

  async function select(mx, my) {
    busy = true;
    try {
      manP ??= D.loadManifest(); manP.catch(() => {}); // (waited for below)
      if (!rulesCache) rulesCache = await D.loadRules().catch(() => null);
      const m = await manP, z = m.tiling.z, H = m.tiling.half_m, s = (2 * H) / M_;
      stats.sources = m.sources || [];
      const [rx, ry, r] = reach();
      const gap = (v, i) => Math.max(i * s - v, 0, v - (i + 1) * s), sel = D.select(mx, my, r, z).filter((q) => gap(mx, q.x) <= rx && gap(my, q.y) <= ry);
      const away = (e) => Math.hypot(Math.max(e.x * s - mx, 0, mx - (e.x + 1) * s), Math.max(e.y * s - my, 0, my - (e.y + 1) * s));
      for (const e of [...tiles.values()]) if (e.died == null && away(e) > r * 1.3) retire(e);
      for (const { x, y, d } of sel) {
        const key = `${x}/${y}`, have = tiles.get(key);
        if (have && have.died == null) { have.d = d; continue; }
        if (have) { drop(have); tiles.delete(key); } // (it was fading out: made anew, else it went and left a hole till the next selection)
        const [ox, oy] = centre(x, y, H);
        if (o.level?.() && globalThis.document && !floors.has(key)) { const [u, v] = F().toL(ox, oy), h = o.half() + H * 1.42; if (Math.abs(u) < h && Math.abs(v) < h) floor(x, y, H); }
        if (inside(ox, oy, H)) continue; // (wholly in the scene square: the diorama's)
        const e = { key, x, y, ox, oy, H, d, born: 0, died: null };
        tiles.set(key, e);
        plan(e).catch((x) => lost(e, x));
      }
      rects();
      misses = 0;
    } catch (e) { manP = null; if (!refused(e)) askAgain(() => { last = null; }, ++misses); /* (kept, the failure left the session without streets and houses off the square) */ if (!String(e).includes("streets.json")) console.warn("game: street detail", e); }
    busy = false;
  }
  /** Each frame (stream.update): fades; a new selection after moving 1 map unit (walking / driving, not at speed). */
  function update(mx, my, how) {
    if (dead) return;
    if (POOL.mat) { const n = NIGHT.uLamps.value; POOL.mat.visible = POOL.lit.visible = n > 0.05; POOL.mat.opacity = n * 0.37; }
    HALF.value = o.half() || 0; LAP.value = Math.max(0, HALF.value - 0.6);
    SQUARE.value = (o.level?.() && o.half() + (o.world?.()?.pastWater || 0)) || 0;
    const fr = o.frame(), k = `${fr.x},${fr.y},${o.half()},${!!o.level?.()}`, tn = now();
    if (k !== frameKey) { clearFrame(); frameKey = k; if (mine()) setMaskFrame(F()); } // (a new scene: its square and frame)
    if (DET.by === tiles) DET.at = now(); else if (mine()) mask();
    let moved = false;
    for (const e of [...tiles.values()]) {
      if (!e.born) continue;
      const fa = Math.max(0, Math.min(1, (tn - e.born) / FADE) * (e.died == null ? 1 : 1 - Math.min(1, (tn - e.died) / FADE)));
      e.fa = fa;
      e.g.visible = fa > 0;
      if (e.died == null && fa >= 1 && !e.shown) { e.shown = true; moved = true; }
      if (e.died != null && tn - e.died > FADE) { drop(e); tiles.delete(e.key); }
    }
    if (moved) rects();
    for (const e of tiles.values()) if (e.small) { // the small props only near the camera (SMALL_R map units of the tile)
      const sd = (2 * e.H) / M_, d = Math.hypot(Math.max(e.x * sd - mx, 0, mx - (e.x + 1) * sd), Math.max(e.y * sd - my, 0, my - (e.y + 1) * sd));
      e.small.visible = d < SMALL_R;
    }
    for (const e of tiles.values()) if (e.kit && e.died == null) { const sd = (2 * e.H) / M_; relevel(e, Math.hypot(Math.max(e.x * sd - mx, 0, mx - (e.x + 1) * sd), Math.max(e.y * sd - my, 0, my - (e.y + 1) * sd))); }
    if (how === "walk" && !busy && (!last || Math.hypot(mx - last[0], my - last[1]) > 1 || Math.abs(reach()[2] - lastReach) > 1)) { last = [mx, my]; lastReach = reach()[2]; select(mx, my); }
    const tx = o.streetTex?.() || null; // the square's paving and asphalt on the tiles' sidewalks and carriageways (no seam at its edge)
    if (tx !== lastTex) {
      lastTex = tx;
      for (const [k, t] of [["walk", tx?.walk], ["road", tx?.road]]) {
        const m = mats.layer[k], next = t?.map || null, nextN = t?.normalMap || null;
        if (m.map !== next) { m.map = next; m.needsUpdate = true; }
        if (m.normalMap !== nextN) { m.normalMap = nextN; if (nextN) m.normalScale.set(0.8, 0.8); m.needsUpdate = true; }
      }
    }
    stats.drawn = 0;
    for (const e of tiles.values()) if (e.born && e.died == null) stats.drawn++;
    stats.tex = lastTex ? stats.drawn : 0;
    stats.drawn = 0;
    for (const e of tiles.values()) if (e.born && e.died == null) stats.drawn++;
    syncGlass();
  }
  const OVER = 20 + REACH; // m a tile's raised ground lies past its seam at most: half the widest street (8 lanes) with its pavement, then REACH
  const at = (X, Y, r = 0) => { const out = []; for (const e of tiles.values()) if (e.plan && e.died == null && Math.abs(X - e.ox) <= e.H + r && Math.abs(Y - e.oy) <= e.H + r) out.push(e); return out; };
  /** The height a foot or a wheel stands on at scene point (x, y) on a drawn street tile (core/space.js surfaceOf over
   *  its ribbons, as steps() draws them: LIFT over the terrain, none at the square's edge; off them the terrain), else null (no tile drawn there).
   *  way: under a bridge the height of the street one is on (its OSM number, or "low": what lies under every bridge), not the deck's, as world.js surfaceOn has it in the square. */
  const footing = (e, u, v) => e.streetG?.(u, v) ?? e.land(u, v); // (what lies under a deck: the land, or on a hill the street, raised over it or cut into it: he fell 4.8 m through one before the deck began)
  const seaBare = (e, u, v, z) => { const c = e.cells || e.cls; return e.gr && (e.salt ??= !!e.sea || !!c?.some((k) => k <= 1)) && z < e.land(u, v) + 0.05 && swims(e, u, v) === 1; }; // (the open sea and the lagoons, nothing over them: the tile draws nothing there, the country's own water shows, LIFT under the tile's ground: feet, wheels and swimmers were 0.33 m over it)
  function surface(x, y, way) {
    const [X, Y] = F().toM(x, y);
    for (const e of at(X, Y)) {
      if (!e.surf) continue; // (steps() is not that far yet: the country's ground)
      const u = X - e.ox, v = Y - e.oy, up = way && e.brLift ? e.brLift(u, v) : 0; let cap = Infinity;
      if (up >= 2) { const own = way === "low" ? [] : e.wayLifts.get(way); if (own) { let h = 0; for (const f of own) if (f) h = Math.max(h, f(u, v)); if (h <= up - 1.2) cap = footing(e, u, v) + h + 1.2; } }
      const m = e.median?.(u, v) ?? -Infinity; let z = Math.max(e.surf(u, v, cap), m > cap ? -Infinity : m, e.dug?.(u, v) ?? -Infinity), t = e.track?.(u, v) ?? -Infinity; if (!way || t < footing(e, u, v) + 1.2) z = Math.max(z, t); /* (a railway's bridge is over who goes on the street below) */ if (way === "low" && up < 2 && e.brLift && z > footing(e, u, v) + 2 && deckRim(e.brLift, u, v)) z = e.surf(u, v, (cap = footing(e, u, v) + 1.2)); /* (under the rim of a deck he was lifted onto it: Hai Phong) */
      if (e.culverts) for (const m of e.culverts) z = Math.max(z, lidAt(m, u, v));
      for (const q of at(X, Y, OVER)) { if (q.apron) z = Math.max(z, q.apron(X - q.ox, Y - q.oy)); const k = q !== e && q.surf && q.brLift && !(cap < Infinity) ? q.brLift(X - q.ox, Y - q.oy) : 0; if (k > 0.5 && !(way === "low" && k >= 2)) z = Math.max(z, q.surf(X - q.ox, Y - q.oy)); } // (a deck is cut across its road, not along the seam: by a slanting one a part of it is the neighbour's; and the raised ground beside a street at the seam lies partly on the next tile)
      return seaBare(e, u, v, z) ? e.gr(u, v) : z;
    }
    return null;
  }
  /** The land of the street tile at scene point (x, y), its bridges' decks left out; null: none drawn there. */
  function land(x, y) { const [X, Y] = F().toM(x, y); for (const e of at(X, Y)) if (e.land) return e.land(X - e.ox, Y - e.oy) - e.ramp(X - e.ox, Y - e.oy); return null; }
  /** A street tile's building (mapped, ML kept, or a neighbour's) within r of scene point (x, y). */
  function hit(x, y, r = 0.4) {
    const [X, Y] = F().toM(x, y);
    for (const e of at(X, Y, r)) { e.grid ??= polyGrid(e.plan.all, 2); if (e.grid.touch(X - e.ox, Y - e.oy, r)) return true; }
    return false;
  }
  /** Is the map point (mx, my) on what a street tile draws as land (an island, a park on the shore: the country's 100 m cells do not know them: no boat there)? */
  function isle(mx, my) { const f = o.frame(), X = (mx - f.x) * M_, Y = (f.y - my) * M_; return at(X, Y).some((e) => swims(e, X - e.ox, Y - e.oy) === 0); }
  /** Has a street tile painted its own ground over the country's at scene point (x, y): a street, a yard, a park? No pond is there. */
  function dry(x, y) { const [X, Y] = F().toM(x, y); return at(X, Y).some((e) => e.land && (trod(e, X - e.ox, Y - e.oy) || !!kindAt(e.plan.T.cover || [], X - e.ox, Y - e.oy))); }
  /** The height of a street tile's water surface at scene point (x, y) (swims; its own 0.12 m over the tile's ground), or null on dry ground: the player swims there (world.js water). */
  function wet(x, y) {
    const [X, Y] = F().toM(x, y);
    for (const e of at(X, Y)) {
      if (!e.land) continue;
      const u = X - e.ox, v = Y - e.oy, s = swims(e, u, v); if (!s) continue;
      const h = s === 1 && e.gr ? e.gr(u, v) + 0.02 : Math.max(e.land(u, v) - DOWN * e.ramp(u, v) + (s === 2 ? (e.dugWater ? -1e9 : 0.12) : 0.02), s === 2 && e.sheet ? e.sheet(u, v) + 0.04 : -Infinity); if (s < 0 || surface(x, y, "low") > h + 0.6) return null; /* (the water lies under a bridge, not on its deck: who swam there was lifted onto it, the islands' bridges) */
      return h;
    }
    for (const e of tiles.values()) if (e.none && !e.failed && Math.abs(X - e.ox) <= e.H && Math.abs(Y - e.oy) <= e.H) {
      const f = o.frame(), s = o.seaAt?.(f.x + X / M_, f.y - Y / M_, true), g = o.ground(X, Y)?.[0] ?? 0; // (the sea's line as it is drawn: shore.js)
      if (s && s.d < 64 ? s.d < 0 && s.up < 0.8 : (o.bankAt?.(f.x + X / M_, f.y - Y / M_) ?? (cellWet(e.cls, e.H, X - e.ox, Y - e.oy, 0, placeOf(e)) ? -1 : 1)) < 0) return g + 0.02;
    } // (the open sea has no street tile: he stood on it off Hoang Sa)
    return null;
  }
  /** The tiles' crowns within R of scene point (x, y) as systems/flora.js gives the square's ([[x, z, y, r]]), and their wires ([x, z, −y …] by pairs). */
  function crowns(x, y, R) {
    const [X, Y] = F().toM(x, y), out = [];
    for (const e of at(X, Y, R)) for (const [u, v, h, r] of e.crowns || []) if (Math.hypot(u + e.ox - X, v + e.oy - Y) < R) out.push([u + e.ox - X + x, h, v + e.oy - Y + y, r]);
    return out;
  }
  function wires(x, y, R) {
    const [X, Y] = F().toM(x, y), out = [];
    for (const e of at(X, Y, R)) if (e.wires) { const dx = e.ox - X + x, dy = e.oy - Y + y; out.push(e.wires.map((q, i) => (i % 3 === 0 ? q + dx : i % 3 === 2 ? q - dy : q))); }
    return out;
  }
  const inHouse = (e, x, y, r) => (e.grid ??= polyGrid(e.plan.all, 2)).touch(x, y, r * 0.8); // (a trunk of that place reaches into a wall)
  const fenced = (e) => (e.fenced ||= fenceGrid((e.plan.things?.lines || []).filter((l) => l[0] !== "wire")));
  /** The walls, fences and hedges of the street tiles within R of scene point (x, y), straight pieces as drawn: [[ax, ay, bx, by, height]] in scene metres. */
  function fences(x, y, R) {
    const f = F(), [X, Y] = f.toM(x, y), out = []; for (const e of at(X, Y, R)) for (const s of fenced(e).near(X - e.ox, Y - e.oy, R)) out.push([...f.toL(s[0] + e.ox, s[1] + e.oy), ...f.toL(s[2] + e.ox, s[3] + e.oy), s[4]]); return out;
  }
  /** A street tile's thing (a trunk, a post, a stall: its plan's things, world/place.js occupancy discs) within r of scene
   *  point (x, y): the player's way off the square (world.js solid); keep(owner): those that count. */
  function solid(x, y, r = 0.4, keep = null, z = 0) { // (z: the feet over the ground: who jumps or flies passes over a fence)
    const [X, Y] = F().toM(x, y);
    for (const e of at(X, Y, r)) {
      if (held(e).hit(X - e.ox, Y - e.oy, r, keep) || fenced(e).hit(X - e.ox, Y - e.oy, r, z)) return true;
    }
    return false;
  }
  /** The ground tile e's things hold: its plan's, and the trunks of the region's stands (steps "life"); "kit-bodies": those that are bodies now. */
  const signDiscs = (e) => (e.plan.signs || []).filter((q) => q.hasPost !== false).map((q) => [q.x, q.y, POST_R]); // (in held() too: what a tile holds is read anew whenever its trees or its goods come, and its sign posts were lost with it: one drove through them)
  const held = (e) => { if (!e.occ) { e.occ = occupancy(); const L = e.plan.things?.pts || [], disc = ([shape, tx, ty]) => [tx, ty, e.stems?.get(`${tx},${ty}`) ?? thingRadius(shape)]; e.occ.set("rooted", L.filter((t) => /trunk|post/.test(thingClass(t[0]))).map(disc).concat(e.trunks || [])); e.occ.set("heads", (e.plan.heads || []).map((h) => [h.x, h.y, POST_R])); e.occ.set("things", L.filter((t) => thingClass(t[0]) === "thing").map(disc).concat(e.goods || [])); e.occ.set("tolls", (e.plan.tolls || []).flatMap((t) => t.posts.map(([x, y]) => [x, y, 0.3]))); e.occ.set("signs", signDiscs(e)); if (e.culverts?.length) e.occ.set("culverts", e.culverts.filter((m) => m.guard).flatMap((m) => { const [b] = headBoxes(m), n = Math.max(2, Math.ceil(b.L / 0.4)); return Array.from({ length: n }, (_, i) => { const t = ((i + 0.5) / n - 0.5) * b.L; return [b.x + Math.cos(b.h) * t, b.y + Math.sin(b.h) * t, 0.2]; }); })); /* (the low wall on the road's edge; the wings lie in the bank) */ if (e.mouths) e.occ.set("portals", e.mouths); if (e.arms) e.occ.set("crossings", roundOf(e.crossings, e.arms).concat(e.crossings.flatMap(({ hut: h }) => (!h ? [] : h[3] === "house" ? [-0.9, 0.9].map((k) => [h[0] - Math.sin(h[2]) * k, h[1] + Math.cos(h[2]) * k, 1.9]) : [[h[0], h[1], 1.1]])))); } return e.occ; };
  /** A bridge's parapet within r of scene point (x, y), for one who stands at me (world/bridges.js railWall). */
  const rail = (x, y, r, me) => { const f = F(), [X, Y] = f.toM(x, y); for (const e of at(X, Y, 2)) if (e.rail) { const [u, v] = f.toM(me[0], me[1]); if (e.rail(X - e.ox, Y - e.oy, r, [u - e.ox, v - e.oy, me[2]])) return true; } return false; };
  /** Those within R of scene point (x, y): [[x, y, r]] in scene metres (rooted: only what nothing but a hard blow moves; or a filter of owners). */
  function posts(x, y, R, rooted = false) {
    const f = F(), [X, Y] = f.toM(x, y), out = [];
    for (const e of at(X, Y, R)) for (const [u, v, r, , body] of held(e).near(X - e.ox, Y - e.oy, R, typeof rooted === "function" ? rooted : rooted ? (k) => k === "rooted" || k === "heads" || k === "signs" || k === "tolls" /* (the posts of traffic lights and signs: physics had none there, a ball flew through) */ : undefined)) out.push([...f.toL(u + e.ox, v + e.oy), r, , body]);
    if (rooted !== true) for (const e of at(X, Y, R)) for (const s of fenced(e).near(X - e.ox, Y - e.oy, R)) { const p = f.toL(s[5] + e.ox, s[6] + e.oy); if (typeof rooted !== "function" || rooted("fence", p)) out.push([...p, HALF, s[4]]); } // (a fence: its nearest point, and its height)
    return out;
  }
  /** What a push moves or a hard blow fells within R of scene point (x, y), as physics/around.js takes it: [{key, cls, x, y, r, name}]. */
  function fixtures(x, y, R) {
    const f = F(), [X, Y] = f.toM(x, y), out = [];
    for (const e of at(X, Y, R)) if (e.fix && e.died == null) e.fix.forEach((q, n) => { for (let i = 0; i < q.list.length; i++) { const u = q.list[i][q.k], v = q.list[i][q.k + 1]; if (Math.abs(u + e.ox - X) > R || Math.abs(v + e.oy - Y) > R) continue; const [a, b] = f.toL(u + e.ox, v + e.oy); out.push({ key: `${e.key}|${n}|${i}`, cls: q.cls, name: q.im.userData.model || String(q.list[i][0]), x: a, y: b, r: q.rs?.[i] ?? q.r, e, q, i, u, v, make: fixture }); } });
    return out;
  }
  const MW = new Matrix4();
  /** One of them for the physics: size() → its box; stands() → [position, quaternion, scale] where it is drawn; hold(on): its ground is a body's;
   *  lift() → a mesh of its own (it leaves the tile's), back(): in again; alive(). */
  function fixture(o) {
    const { e, q, i } = o, im = q.im, geo0 = () => im.geometry; let was = null, mesh = null;
    return Object.assign(o, {
      alive: () => tiles.get(e.key) === e && e.died == null && !!im.parent,
      size: () => { const g = geo0(); if (!g.boundingBox) g.computeBoundingBox(); return g.boundingBox; },
      stands: () => { im.updateWorldMatrix(true, false); instanceAt(im, i, MW); MW.premultiply(im.matrixWorld); const p = new Vector3(), r = new Quaternion(), s = new Vector3(); MW.decompose(p, r, s); return [p, r, s]; },
      hold: (on) => { const a = on ? /^(things|rooted)$/ : /^kit-bodies$/, L = held(e).take(o.u, o.v, 0.05, (k) => a.test(k)); if (L.length) held(e).add(on ? "kit-bodies" : q.cls === "thing" ? "things" : "rooted", L.slice(0, 1)); },
      fell: () => { held(e).take(o.u, o.v, 0.05, () => true); o.down = true; }, rise: () => { if (o.down) { o.down = false; held(e).add(q.cls === "thing" ? "things" : "rooted", [[o.u, o.v, o.r]]); } },
      lift: () => {
        const g = new BufferGeometry(), src = geo0(); for (const k in src.attributes) { const a = src.attributes[k]; g.setAttribute(k, a.isInstancedBufferAttribute ? new InstancedBufferAttribute(a.array.slice(i * a.itemSize, (i + 1) * a.itemSize), a.itemSize, a.normalized) : a); }
        g.setIndex(src.index); for (const c of src.groups) g.addGroup(c.start, c.count, c.materialIndex); g.boundingSphere = src.boundingSphere; if (q.rs) ownShape(g, o.u, -o.v);
        mesh = new InstancedMesh(g, im.material, 1); mesh.setMatrixAt(0, MW.makeScale(...o.stands()[2].toArray())); const tint = im.userData.tint || im.instanceColor?.array; if (tint) mesh.instanceColor = new InstancedBufferAttribute(tint.slice(i * 3, i * 3 + 3), 3); // (its own shade of the kind: assets.js varyCopies)
        mesh.castShadow = im.castShadow || !!im.userData.base; mesh.receiveShadow = im.receiveShadow; mesh.frustumCulled = false; mesh.layers.mask = im.userData.base ? 1 : im.layers.mask;
        was = instanceAt(im, i, new Matrix4()); putInstance(im, i, MW.copy(was).scale(new Vector3(0, 0, 0))); return mesh;
      },
      back: () => { if (!mesh) return; if (im.parent) putInstance(im, i, was); const g = mesh.geometry; for (const k of Object.keys(g.attributes)) if (!g.attributes[k].isInstancedBufferAttribute) g.deleteAttribute(k); g.setIndex(null); g.dispose(); mesh.dispose(); mesh = null; }, // (the arrays are the tile's: only its own go)
    });
  }
  /** A tile's walls and roofs, these as high as they are drawn (gr: the ground its houses were built on; until it is laid there is nothing drawn either). */
  function blockOf(e) {
    if (e.block && e.blockOn === e.gr) return e.block;
    const tags = lookTags(e.plan.look), f = F(), at = e.gr || ((x, y) => o.ground(x + e.ox, y + e.oy)?.[0] ?? 0); e.blockOn = e.gr;
    return (e.block = blocker(e.plan.all, e.H + 60, 10, tags, { level: (r) => roofLevel(r, at, tags, true), base: at, shaped: D.isFront, shape: (u, v) => o.world?.()?.stage?.shapes.at(...f.toL(u + e.ox, v + e.oy)) }));
  }
  /** The camera arm against the street tiles' building volumes (logic.js blocker ray; z in the scene, scene metres):
   *  the share of the segment (ax, ay, az) → (bx, by, bz) before it enters a building, 1 when clear. */
  function ray(ax, ay, az, bx, by, bz, ...how) {
    const f = F(), [AX, AY] = f.toM(ax, ay), [BX, BY] = f.toM(bx, by);
    let best = 1;
    for (const e of at((AX + BX) / 2, (AY + BY) / 2, Math.hypot(BX - AX, BY - AY) / 2 + 1)) {
      blockOf(e);
      best = Math.min(best, e.block.rayAt(AX - e.ox, AY - e.oy, az, BX - e.ox, BY - e.oy, bz, ...how));
    }
    return best;
  }
  /** The highest street-tile roof within r of scene point (x, y), m in the scene (−Infinity: none), and the nearest wall (logic.js blocker). */
  function roof(x, y, r = 0.4) {
    const [X, Y] = F().toM(x, y);
    let h = -Infinity;
    for (const e of at(X, Y, r)) { blockOf(e); h = Math.max(h, e.block.roof(X - e.ox, Y - e.oy, r)); }
    return h;
  }
  function wall(x, y, r = 1) {
    const [X, Y] = F().toM(x, y);
    let best = null;
    for (const e of at(X, Y, r)) { blockOf(e); const w = e.block.wall(X - e.ox, Y - e.oy, r); if (w && (!best || w.d < best.d)) best = w; }
    return best;
  }
  /** Is what stands at scene point (x, y) never to be broken (the tile's kept: tiles.js keptOf)? null: its tile has no such list. */
  function kept(x, y) {
    const [X, Y] = F().toM(x, y), e = at(X, Y)[0], K = e?.plan.T.kept; if (!K) return null;
    e.kept ??= inOutlines(K); return e.kept(X - e.ox, Y - e.oy);
  }
  /** The house of a street tile whose wall is nearest within r of scene point (x, y) (logic.js blocker house), in scene metres; at: its own frame's shift. */
  function house(x, y, r = 1) {
    const f = F(), [X, Y] = f.toM(x, y); let best = null, on = null;
    for (const e of at(X, Y, r)) { blockOf(e); const w = e.block.house(X - e.ox, Y - e.oy, r); if (w && (!best || w.d < best.d)) { best = w; on = e; } }
    if (!best) return null; const L = (u, v) => f.toL(u + on.ox, v + on.oy), own = best.ring, ring = []; for (let i = 0; i < own.length; i += 2) ring.push(...L(own[i], own[i + 1]));
    const a = L(...best.a), b = L(...best.b), m = [(best.a[0] + best.b[0]) / 2, (best.a[1] + best.b[1]) / 2], p = L(...m), q = L(m[0] + best.nx, m[1] + best.ny);
    return { ...best, a, b, nx: q[0] - p[0], ny: q[1] - p[1], ring, own, k: `${on.key}|${best.k}` };
  }
  /** The land at scene point (x, y) as the map has it (groundpaint.js KINDS; "paved" on a street, its pavements and a park's paths), null where
   *  it says nothing, undefined where no street tile is in yet (cover.js: which grass grows there). */
  function ground(x, y) {
    const [X, Y] = F().toM(x, y), e = at(X, Y)[0]; if (!e) return undefined;
    const u = X - e.ox, v = Y - e.oy, T = e.plan.T;
    e.laid ??= [segGrid(e.plan.roads, (r) => (D.widthOf(r) * (o.roadK || 1) + SIDEWALK(r[0])) / 2), segGrid(T.paths || [], (r) => r[0] / 2), segGrid((T.rail || []).filter((r) => !r[0]), () => 2.6)]; // (a railway's bed too: grass a foot high stood between its rails)
    if (e.laid.some((g) => g.clear(u, v, 1) < 0)) return "paved"; if (e.dugWater && wetBy(e)(u, v)) return "water";
    if (T.streams?.length && (e.beds ??= segGrid(e.brooks || asRivers(T.streams), (r) => r[0] / 2)).clear(u, v, 1) < 0) return "bare"; // (a stream's bed and banks)
    e.areas ??= (T.cover || []).map((c) => { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (let i = 0; i < c[1].length; i += 2) { b[0] = Math.min(b[0], c[1][i]); b[1] = Math.min(b[1], c[1][i + 1]); b[2] = Math.max(b[2], c[1][i]); b[3] = Math.max(b[3], c[1][i + 1]); } return [b, c]; });
    return kindAt(e.areas.filter(([b]) => u >= b[0] && v >= b[1] && u <= b[2] && v <= b[3]).map((q) => q[1]), u, v);
  }
  /** Is the scene point on the bare rim of a street tile's reservoir? Nothing grows there. */
  function rim(x, y) { const [X, Y] = F().toM(x, y); return at(X, Y).some((e) => e.rim && e.rim.clear(X - e.ox, Y - e.oy, 8) < 7); }
  /** The nearest drivable street (classes 0–4) within d m of scene point (x, y): a graph hit as core/graph near() gives
   *  it, in scene metres (the tile's graph taken into the scene's frame). */
  function nearRoad(x, y, d = 9) {
    const f = F(), [X, Y] = f.toM(x, y);
    let best = null;
    for (const e of at(X, Y, d)) {
      if (!e.plan.core) continue;
      e.drive ??= buildGraph([], { core: decodeRoads(D.shiftDoc(e.plan.core, (a, b) => f.toL(a + e.ox, b + e.oy)), DRIVEN) });
      if (e.plan.signs && !e.drive.bound) { bindLaw(e.drive, lawRows(toScene(e, e.plan.signs, f), signDoc())); e.drive.bound = true; }
      const n = e.drive.near(x, y, d);
      if (n && (!best || n.d < best.d)) best = n;
    }
    return best;
  }
  /** A drawn tile's plan list in scene metres (positions through the frame, headings and yaws turned by its angle). */
  const toScene = (e, list, f) => list.map((q) => {
    const [x, y] = f.toL(q.x + e.ox, q.y + e.oy), o = { ...q, x, y };
    if (q.sx != null) [o.sx, o.sy] = f.toL(q.sx + e.ox, q.sy + e.oy);
    if (q.h != null) o.h = q.h - f.angle;
    if (q.yaw != null) o.yaw = q.yaw - f.angle;
    if (q.ux != null) { const c = Math.cos(f.angle), sn = Math.sin(f.angle); o.ux = q.ux * c + q.uy * sn; o.uy = -q.ux * sn + q.uy * c; }
    return o;
  });
  /** Is a tile's place (tile metres) the tile's to furnish: outside the scene's square, and not in a measured street, which has its own signs? */
  const tilesOwn = (e, f, x, y) => { const [sx, sy] = f.toL(x + e.ox, y + e.oy); return Math.max(Math.abs(sx), Math.abs(sy)) > (o.half() || 0) && !e.streets?.some((st) => st.contains(...st.f.inv(sx, sy), 4)); };
  /** The guide posts of a drawn tile's roads outside towns (world/guide_posts.js), outside the scene's square. */
  function tileGuides(e, f, signs = []) {
    if (!e.surf || !e.sp) return []; const road = segGrid(e.plan.roads, (r) => (r[0] <= 4 || r[0] === 6 ? D.widthOf(r) / 2 : 0)); e.grid ??= polyGrid(e.plan.all, 2);
    const wet = wetBy(e);
    let edges = []; if (e.plan.core?.ways) try { edges = decodeRoads(e.plan.core).edges; } catch { /* an older tile */ }
    return guidePosts(e.plan.marked, { edges, top: (x, y) => e.surf(x, y), wet, bridge: (x, y) => e.brLift?.(x, y) || 0, free: (x, y) => { if (Math.abs(x) > e.H || Math.abs(y) > e.H || road.clear(x, y, 3) < 0.4 || e.between?.(x, y) || wet(x, y) || e.grid.touch(x, y, 0.3) || held(e).hit(x, y, 0.2) || signs.some((q) => q.hasPost !== false && Math.hypot(q.x - x, q.y - y) < 0.5)) return false; return tilesOwn(e, f, x, y); } });
  }
  /** The give-way and stop lines of a drawn tile, by its signs (geom.js giveWays); again when more signs came. */
  function giveLines(e) {
    if (e.yields) { e.yields.removeFromParent(); e.yields.geometry.dispose(); e.yields = null; } if (!e.g || !e.sp) return;
    const p = e.plan, L = giveWays(p.signs, p.marked, e.sp, (p.zebras || []).concat(p.laneMarks?.stops || []), (r) => r.ln || [1, 1]).filter((q) => Math.abs(q.axis[0][0]) < e.H && Math.abs(q.axis[0][1]) < e.H && !(e.brLift?.(...q.axis[0]) > 0.4)); if (!L.length) return;
    const m = (e.yields = new Mesh(geo(markPaint(L, e.land)), mats.layer.mark)); m.geometry.userData.own = true; m.receiveShadow = true; e.g.add(m);
  }
  /** A drawn tile's plan list k (heads, signs, zebras) within r of scene point (x, y), in scene metres (cached per tile). */
  function near(k, x, y, r) {
    const f = F(), [X, Y] = f.toM(x, y), out = [];
    for (const e of at(X, Y, r)) {
      if (k === "signs" && e.born && signDoc() && !e.plan.signs) { held(e).set("signs", []); /* (its own of the laying before are not in the way: every guide post was left out where it had stood, and came back the next time) */ { const S = tileSigns(e, f).concat(railSigns(e)); e.plan.signs = S.concat(tileGuides(e, f, S)); } e.drive = null; soundSigns(e); held(e).set("signs", signDiscs(e)); giveLines(e); }
      if (k === "iron" && e.born) tileIron(e, (u, v) => { const [sx, sy] = f.toL(u + e.ox, v + e.oy); return Math.max(Math.abs(sx), Math.abs(sy)) > o.half() && !e.streets?.some((st) => st.contains(...st.f.inv(sx, sy), 1)); }, wetBy(e));
      if (!e.born || !e.plan[k]?.length) continue;
      const L = (e.L ??= {})[k] ??= toScene(e, e.plan[k], f);
      if (k === "signs" && o.onMapillary && L.some((q) => q.mapillary)) o.onMapillary(mlyLayer);
      for (const q of L) if (Math.abs(q.x - x) < r && Math.abs(q.y - y) < r) out.push(q);
    }
    return out;
  }
  /** The signs of a drawn tile's level crossings (world/crossings.js). */
  const railSigns = (e) => (e.crossings?.length ? crossSigns(e.crossings, e.crossRoad, (x, y) => Math.max(Math.abs(x), Math.abs(y)) < e.H - 0.4 && !e.grid.touch(x, y, 0.3) && e.crossRoad.clear(x, y, 2) > 0.2 && !wetBy(e)(x, y)).filter((q) => signOf(q.code)?.w && plateOf(q.code, 3)).map((q) => ({ kind: "sign", codes: [[q.code, null]], road: 3, hasPost: true, src: 0, ...q })) : []);
  /** Its signs as its traffic reads them (e.rows); the ones misread from photos go (core/law.js soundRows). */
  function soundSigns(e) {
    if (!e.plan.core || !e.plan.signs.length) return;
    const g = buildGraph([], { core: decodeRoads(e.plan.core, DRIVEN) }), R = soundRows(g, lawRows(e.plan.signs, signDoc())), L = e.plan.signs;
    settleSigns(L, R);
    e.rows = R.rows;
  }
  /** A drawn tile's QCVN 41 signs and street-name plates (world/spots.js, as the squares': its core doc's, at the kerbs
   *  of its drawn carriageways, off its buildings and water), tile metres, in its square and outside the scene's. Here on
   *  the main thread, not in tiles.js's worker: world/spots.js is in the page already (world/signs.js), the worker would
   *  carry a second copy. */
  function tileSigns(e, f) {
    let core = null;
    if (e.plan.core?.ways) try { core = decodeRoads(e.plan.core); } catch { /* an older tile */ }
    if (!core) return [];
    for (const [x, y, h, v] of e.plan.T.heights?.l || []) { const raw = `P.117:${String(v).replace(".", ",")}`; core.signs.push({ ...signInfo(raw), raw, x, y, h, e: -1, src: 0 }); } // (a low bridge ahead: core/law.js keeps the taller ones out)
    const road = segGrid(e.plan.roads, (r) => (r[0] <= 4 || r[0] === 6 ? D.widthOf(r) / 2 : 0)), hl = o.half() || 0;
    e.grid ??= polyGrid(e.plan.all, 2);
    const wet = wetBy(e), over = (x, y) => Math.max(Math.abs(x), Math.abs(y)) > e.H - 0.35; // (over the seam no post stands: a photographed sign that finds no room looks up to 30 m along its street, and stood on the next tile's carriageway, where who asks close by is not told of it)
    const sp = { road, clear: postClear(drawnClear(road, e.sp, e.plan.drawn), core.edges), hit: (x, y, r) => e.grid.touch(x, y, r), wet: (x, y) => over(x, y) || wet(x, y), occ: held(e), hang: hangers((e.plan.things?.pts || []).filter((t) => t[0] === "pole" || t[0] === "pole_tx" || t[0] === "lamp").map((t) => [t[1], t[2], t[0] === "lamp" ? 0.08 : 0.11])) };
    const base = signSpots(core, sp).filter((q) => Math.abs(q.x) <= e.H && Math.abs(q.y) <= e.H && tilesOwn(e, f, q.x, q.y));
    if (!mlyLayer) return base;
    if (mlyLayer.shards?.length) {
      ensureMapillaryForTile(mlyLayer, e).then((added) => {
        if (!dead && added > 0 && tiles.get(e.key) === e) {
          e.plan.signs = null;
          if (e.L) delete e.L.signs;
        }
      }).catch(() => {});
    }
    if (!mlyLayer.features.length) return base;
    const { spots, dropIndices } = mapillaryTileSpots(mlyLayer, e, sp, base, f, hl, { oneWays: core.edges.filter((q) => q.oneway && q.cls <= 4), junctions: junctionsOf(core) });
    const ms = spots.filter((q) => tilesOwn(e, f, q.x, q.y)); if (!ms.length) return base;
    stats.mapillary += ms.length - (e.mlyN || 0);
    e.mlyN = ms.length;
    o.onMapillary?.(mlyLayer);
    return base.filter((_, i) => !dropIndices.has(i)).concat(ms);
  }
  /** The traffic lights (tiles.js plan heads, world/heads.js: their phase is the tile sim's own, headState), the
   *  street-name plates and QCVN 41 signs (world/spots.js: world/signs.js draws them with the square's own) and the
   *  zebras (world/heads.js crossingSpots) of the drawn tiles within r of scene point (x, y), in scene metres. */
  const heads = (x, y, r) => near("heads", x, y, r), signs = (x, y, r) => near("signs", x, y, r), zebras = (x, y, r) => near("zebras", x, y, r), iron = (x, y, r) => near("iron", x, y, r); // (iron: covers and inlets, world/road_surface.js)
  /** Where the sidewalk walkers go off the square (systems/walkers.js relife, world/place.js sidewalkWalkers and
   *  crossingWalkers), within R of scene point (x, y): {rows (the tiles' street pieces of classes 0–4, scene metres),
   *  zebras (each with sig(t): true on the walkers' phase — its road's head red —, null where no head stands), sp
   *  (clear: m to the nearest drawn carriageway's edge; hit: a building; wet: water)}. */
  function foot(x, y, R) {
    const f = F(), [X, Y] = f.toM(x, y), rows = [];
    for (const e of at(X, Y, R)) {
      if (!e.born) continue;
      e.FR ??= e.plan.roads.filter((r) => r[0] <= 4).map((r) => { const o = [r[0]]; for (let i = 1; i < r.length; i += 2) o.push(...f.toL(r[i] + e.ox, r[i + 1] + e.oy)); if (r.w != null) o.w = r.w; if (r.room != null) o.room = r.room; if (r.soft) o.soft = true; return o; });
      rows.push(...e.FR);
    }
    const hs = heads(x, y, R + SIG_R);
    const zebras = near("zebras", x, y, R).map((z) => {
      const hd = zebraHead(z, hs, SIG_R);
      return { ...z, sig: (t) => (hd ? headState(hd, t) === "red" : null) };
    });
    const sp = { clear: (u, v) => { const p = piece(u, v, 30); return p ? p.d - p.hw : 30; }, hit: (u, v, r) => hit(u, v, r) || solid(u, v, r), wet: (u, v) => wet(u, v) != null };
    return { rows, zebras: zebras.concat(near("free", x, y, R)), sp };
  }
  /** The drawn street tiles within r of scene point (x, y) for the small map (hud.js): [{X, Y: the point in the tile's own metres, turn (the
   *  scene's frame against the tile's), C: its shapes as a scene has them, sea: [x0, y0, side] of the country's cells drawn as water}]. */
  function mini(x, y, r) {
    const [X, Y] = F().toM(x, y), [a, b] = F().toM(x + 100, y);
    return at(X, Y, r).filter((e) => e.born).map((e) => {
      e.mini ??= { roads: e.plan.roads, water: e.plan.water, land: islesOf(e.plan).rings, coast: e.plan.coast || [], rivers: e.plan.rivers, buildings: e.plan.all, sea: (e.cls || []).flatMap((_, i) => { const n = Math.round(Math.sqrt(e.cls.length)), s = (2 * e.H) / n, x0 = -e.H + (i % n) * s, y0 = e.H - (Math.floor(i / n) + 1) * s, w = (x, y) => !!swims(e, x, y), all = w(x0 + s / 2, y0 + s / 2); if (!e.sea || [0.01, 0.99].every((a) => [0.01, 0.99].every((b) => w(x0 + a * s, y0 + b * s) === all))) return all ? [[x0, y0, s]] : []; return Array.from({ length: 16 }, (_, k) => [x0 + ((k % 4) * s) / 4, y0 + (Math.floor(k / 4) * s) / 4, s / 4]).filter(([a, b, q]) => w(a + q / 2, b + q / 2)); }) };
      return { X: X - e.ox, Y: Y - e.oy, turn: Math.atan2(b - Y, a - X), C: e.mini };
    });
  }
  /** The drawn carriageway piece of a street tile nearest scene point (x, y) within d m: {cls, hw (m, its drawn half
   *  width), d (m from its centre line)} or null (the seam check: the square's road goes on at its width). */
  function piece(x, y, d = 8) {
    const [X, Y] = F().toM(x, y);
    let best = null;
    for (const e of at(X, Y, d)) {
      if (!e.born) continue;
      e.rg ??= segGrid(e.plan.roads.filter((r) => r[0] <= 4), (r) => D.widthOf(r) / 2);
      const n = e.rg.nearest(X - e.ox, Y - e.oy, d);
      if (n && n.d <= d && (!best || n.d < best.d)) best = { cls: n.row[0], hw: n.hw, d: n.d };
    }
    return best;
  }
  /** The tiles' traffic near scene point (px, py) at time t: each tile's shared sim (opened within R.sim, closed past
   *  1.3 ×), its agents inside the tile and outside the square (one that drives over an edge goes on in the next one's: core/simworker.js), in scene metres,
   *  within r of the player, appended to out. */
  const pool = [], NONE = new Map();
  function agents(px, py, t, budget, obstacles, out, r = Infinity, hour = undefined, human = 0, wait = false) {
    const met = []; // (→ who ran into each other there, in scene metres: core/traffic.js crashes)
    let ns = 0, na = 0;
    const f = F(), [PX, PY] = f.toM(px, py), h = o.half(), seen = new Set(out.map((a) => a.id));
    for (const e of tiles.values()) {
      if (!e.plan?.core || e.died != null) continue;
      const H = e.H, d = Math.max(Math.abs(PX - e.ox) - H, Math.abs(PY - e.oy) - H, 0);
      if (!e.sim && e.born && d < R.sim * M_) e.sim = createSharedSim({ scene: `st:${e.key}`, region: e.plan.T.map ? o.regionAt?.(e.plan.T.map.x, e.plan.T.map.y) : null, doc: e.plan.core, half: H, frame: { a: 1, b: 0, c: 0, d: 1, tx: e.ox, ty: e.oy }, tile: true, id0: 1 + ((hashStr(e.key) % 997) + 1) * 1e7, at: [(e.plan.T.map?.x || 0) * M_, -(e.plan.T.map?.y || 0) * M_] }); // (at: as tiles.js plan's graph, its lights' phases)
      else if (e.sim && d > R.sim * M_ * 1.3) { e.sim.close(); e.sim = null; }
      if (!e.sim) continue;
      e.deep ??= e.plan.core.ways?.some((w) => w[2] & 16) ? deepWays(decodeRoads(e.plan.core).edges, e.plan.roads) : NONE;
      if (e.rows && e.sim.told !== e.rows) e.sim.signs((e.sim.told = e.rows)); // (its standing signs, as the square's: core/law.js)
      ns++;
      if (!e.sim.advance(t, budget, obstacles.map((b) => { const [X, Y] = f.toM(b.x, b.y); return { ...b, x: X - e.ox, y: Y - e.oy }; }), { x: PX - e.ox, y: PY - e.oy, r: r * 1.5, hour, ...(human && { human: { x: PX - e.ox, y: PY - e.oy, r: human, wait } }) })) continue; // (nobody comes in where the player sees: core/traffic.js spawn)
      if (human) for (const c of e.sim.crashes?.() || []) { for (const q of [c.a, c.b]) { [q.x, q.y] = f.toL(q.x + e.ox, q.y + e.oy); q.h -= f.angle; } met.push(c); }
      for (const a of e.sim.agents) {
        const edge = H - Math.max(Math.abs(a.x), Math.abs(a.y));
        const m = e.deep.get(a.way), dim = m ? mouthFade(m, a.x, a.y) : 1; if (edge <= -15 || seen.has(a.id) || !dim) continue; // (just over the border: till the one next door has it in its list)
        const [x, y] = f.toL(a.x + e.ox, a.y + e.oy);
        if ((h && Math.abs(x) < h - 15 && Math.abs(y) < h - 15) || Math.abs(x - px) > r || Math.abs(y - py) > r) continue;
        const b = pool[na] || (pool[na] = {}); // (reused objects: no garbage per frame)
        b.id = a.id; seen.add(a.id); b.kind = a.kind; b.group = a.group; b.x = x; b.y = y; b.h = a.h - f.angle; b.v = a.v; b.len = a.len; b.alpha = (a.alpha ?? 1) * dim; b.svc = a.svc; b.urgent = a.urgent; b.way = a.way;
        out.push(b); na++;
      }
    }
    stats.sims = ns; stats.agents = na; return met;
  }
  function dispose() {
    dead = true;
    for (const e of [...tiles.values()]) { drop(e); e.sim?.close(); }
    tiles.clear(); if (DET.by === tiles) { DET.uDetN.value = 0; DET.by = null; } // (else the other world's: emptied here, its squares' woods came back over them)
    for (const e of floors.values()) drop(e); floors.clear(); // (the ground under the scene's square: left here, its material's shader patch held the whole world)
    W?.terminate?.(); pending.clear();
    mats.all.forEach((m) => m.dispose());
    for (const k of kinds) { if (!k.map.userData?.shared) k.map.dispose(); if (!k.lit.userData?.shared) k.lit.dispose(); }
    Object.values(things).forEach((t) => t.dispose());
    root.removeFromParent();
  }
  /** The lamps' heads within r of scene point (x, y): [x, height of the ground, y, the head's over it] (the real lights go to the nearest: systems/lamps.js). */
  function lights(x, y, r = 60) {
    const [X, Y] = F().toM(x, y), out = [];
    for (const e of at(X, Y, r)) for (const [u, z, v, h] of e.lights || []) if (Math.hypot(u + e.ox - X, v + e.oy - Y) < r) { const [a, b] = F().toL(u + e.ox, v + e.oy); out.push([a, z, b, h]); }
    return out;
  }
  return { update, mask, rail, mini, isle, dry, rim, lights, iron, veil, tone, province(mx, my) { const e0 = tiles.values().next().value, u = e0 && (2 * e0.H) / M_; return u && tiles.get(`${Math.floor(mx / u)}/${Math.floor(my / u)}`)?.prov; }, water: (on) => { waterOn = on; mats.layer.water.visible = on && gk > 0; }, shown: (x, y) => !!tiles.get(`${x}/${y}`)?.shown, /** Is it known that no street tile is there (the open sea)? */ bare: (x, y) => { const e = tiles.get(`${x}/${y}`); return !!e?.none && !e.failed; }, whole, fading: () => [...tiles.values()].filter((e) => e.g && e.fa < 1).map((e) => { const s = (2 * e.H) / M_; return [e.x * s, e.y * s, s, e.fa]; }), hit, solid, ground, posts, fences, fixtures, crowns, wires, wet, ray, roof, wall, house, kept, nearRoad, agents, heads, signs, zebras, piece, foot, surface, painted, land, clearStreetTex, clearFrame, dispose, stats, root, get waiting() { let n = busy || !last ? 1 : 0; for (const e of tiles.values()) if (!e.born && !e.none && e.died == null) n++; return n; }, /** The squares there are to draw (not those of the open sea, which have none: a picture that waited for as many drawn as there are here never cleared at Ha Long). */ get count() { let n = 0; for (const e of tiles.values()) if (!e.none) n++; return n; } };
}

/** The low-poly stand-ins of the catalog archetypes in the street tiles (osm_map.json stand_in: id prefix → shape),
 *  each facing +z, its foot at the origin. The catalog's own models replace them (one per archetype) once the kit has them. */
export function SHAPES() {
  const T_ = (h, r) => new CylinderGeometry(r * 0.6, r, h, 5, 1, true), C_ = (r, sy) => new IcosahedronGeometry(r, 0).scale(1, sy, 1), cyl = (r, h, n = 5) => new CylinderGeometry(r, r, h, n, 1);
  const box = (w, h, d) => new BoxGeometry(w, h, d), bark = "#6b4f35", leaf = "#5f9a45";
  const palmCrown = [0, 1, 2, 3, 4].map((k) => [new ConeGeometry(0.35, 3.2, 3).rotateZ(Math.PI / 2.4), "#5f8f3a", M(Math.cos(k * 1.257) * 1.3, 8.1, Math.sin(k * 1.257) * 1.3, 0, -k * 1.257, 0)]);
  return {
    broad: merge([[T_(3.4, 0.2), bark, M(0, 1.7, 0)], [C_(2.9, 0.62), leaf, M(0, 4.2, 0)]]),
    tall: merge([[T_(10, 0.24), "#7a6450", M(0, 5, 0)], [C_(2.1, 1.25), "#588f3e", M(0, 11.2, 0)]]),
    round: merge([[T_(2.8, 0.22), bark, M(0, 1.4, 0)], [C_(2.6, 0.9), "#6aa64c", M(0, 4.4, 0)]]),
    flame: merge([[T_(4, 0.26), bark, M(0, 2, 0)], [C_(4.2, 0.38), "#5c9440", M(0, 5.2, 0)]]),
    bloom: merge([[T_(4.2, 0.2), bark, M(0, 2.1, 0)], [C_(2.5, 1.1), "#6c9c4c", M(0, 5.6, 0)]]),
    palm: merge([[cyl(0.16, 8.2), "#8a7660", M(0, 4.1, 0)], ...palmCrown]),
    bamboo: merge([-0.5, 0, 0.5].flatMap((o, k) => [[cyl(0.06, 7 - k), "#7d9a4a", M(o, (7 - k) / 2, k * 0.3 - 0.3, 0.06 * (k - 1), 0, 0.08 * (k - 1))], [C_(1.1, 1.6), "#6f9a45", M(o * 1.6, 6.4 - k, k * 0.3 - 0.3)]])),
    pole: merge([[new CylinderGeometry(0.1, 0.14, 8, 5, 1, true), "#8d8a83", M(0, 4, 0)], [box(1.4, 0.08, 0.08), "#5a5650", M(0, 7.3, 0)]]),
    pole_tx: merge([[new CylinderGeometry(0.1, 0.14, 8.5, 5, 1, true), "#8d8a83", M(0, 4.25, 0)], [box(1.4, 0.08, 0.08), "#5a5650", M(0, 7.8, 0)], [box(0.9, 1.1, 0.7), "#9a9c98", M(0, 5.6, 0.45)]]),
    lamp: merge([[new CylinderGeometry(0.07, 0.11, 7, 5, 1, true), "#5d6166", M(0, 3.5, 0)], [box(0.08, 0.08, 1.6), "#5d6166", M(0, 6.95, 0.8)], [box(0.3, 0.12, 0.5), "#f3e7c4", M(0, 6.88, 1.5)]]),
    tower: merge([...[-1, 1].flatMap((a) => [-1, 1].map((b) => [box(0.25, 26, 0.25), "#9aa0a4", M(a * 1.6, 13, b * 1.6, b * 0.06, 0, -a * 0.06)])), [box(9, 0.4, 0.5), "#9aa0a4", M(0, 22, 0)], [box(6, 0.4, 0.5), "#9aa0a4", M(0, 18, 0)], [box(1.5, 3, 1.5), "#9aa0a4", M(0, 25, 0)]]),
    signal: merge([[cyl(0.08, 3.6), "#4a4d52", M(0, 1.8, 0)], [box(0.36, 1.0, 0.3), "#2e3135", M(0, 3.6, 0.1)], [box(0.2, 0.2, 0.05), "#c8402f", M(0, 3.9, 0.27)], [box(0.2, 0.2, 0.05), "#d9a531", M(0, 3.6, 0.27)], [box(0.2, 0.2, 0.05), "#3f9b4a", M(0, 3.3, 0.27)]]),
    stop: merge([[cyl(0.05, 2.6), "#6c7076", M(0, 1.3, 0)], [box(0.6, 0.6, 0.04), "#2f62b0", M(0, 2.45, 0)]]),
    shelter: merge([[box(3.4, 0.08, 1.6), "#4d6b8a", M(0, 2.5, 0)], ...[-1, 1].map((a) => [box(0.08, 2.5, 0.08), "#6c7076", M(a * 1.6, 1.25, -0.7)]), [box(3.2, 1.8, 0.05), "#9fb7c4", M(0, 1.4, -0.75)], [box(2.6, 0.08, 0.45), "#7a5a3c", M(0, 0.45, -0.45)]]),
    bench: merge([[box(1.6, 0.06, 0.45), "#7a5a3c", M(0, 0.45, 0)], [box(1.6, 0.4, 0.05), "#7a5a3c", M(0, 0.7, -0.2)], ...[-1, 1].map((a) => [box(0.06, 0.45, 0.4), "#4a4d52", M(a * 0.7, 0.22, 0)])]),
    bin: merge([[cyl(0.25, 0.9, 6), "#3f7a4a", M(0, 0.45, 0)]]),
    hydrant: merge([[cyl(0.12, 0.75, 6), "#c0392b", M(0, 0.37, 0)], [box(0.42, 0.1, 0.1), "#c0392b", M(0, 0.5, 0)]]),
    sign: merge([[cyl(0.04, 2.3), "#7d8186", M(0, 1.15, 0)], [box(0.6, 0.6, 0.03), "#e7e2d8", M(0, 2.15, 0.03)]]),
    shopfront: merge([[box(2.4, 0.75, 0.08), "#c43d32", M(0, 3.1, 0.06)], [box(2.3, 0.6, 0.02), "#f2d36b", M(0, 3.1, 0.11)]]),
    kiosk: merge([[box(0.9, 1.9, 0.6), "#4a6f9a", M(0, 0.95, 0.3)], [box(0.7, 0.4, 0.02), "#dfe6ee", M(0, 1.4, 0.61)]]),
    shrine: merge([[box(0.8, 1.1, 0.6), "#b8432f", M(0, 0.55, 0.35)], [new ConeGeometry(0.7, 0.45, 4).rotateY(Math.PI / 4), "#7a2f22", M(0, 1.3, 0.35)]]),
    gate: merge([...[-1, 1].map((a) => [box(0.3, 2.2, 0.3), "#8d8a83", M(a * 1.8, 1.1, 0)]), [box(3.6, 0.12, 0.08), "#5d6166", M(0, 1.9, 0)]]),
    bollard: merge([[cyl(0.1, 0.9, 6), "#6c7076", M(0, 0.45, 0)]]),
    box_grey: merge([[box(2.2, 1.8, 1.4), "#9a9c98", M(0, 0.9, 0)]]),
    tank: merge([[cyl(0.7, 1.4, 8), "#d8d4cb", M(0, 0.7, 0)]]),
    mast: merge([[new CylinderGeometry(0.15, 0.4, 24, 5, 1, true), "#b9bcbf", M(0, 12, 0)]]),
  };
}
