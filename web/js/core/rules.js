// World placement rules (pure: no DOM, no three.js, no renderer state; node-tested by rules.test.mjs). Each rule reads
// placed things plus the clearance space (core/space.js createSpace: clear(x, y) = metres to the nearest carriageway
// edge, hit(x, y, r), wet(x, y)) and returns {n (violations), worst: [{what, why, depth?, x, y}] (≤ 5)}. The 3D
// validator (tools/validate_world.mjs) and the 2D sweep call the same functions; RULES lists them for other streams to
// add to. Thresholds are in metres.
import { polyGrid, inRing, ringDist } from "./space.js";

const top = (w, k = 5) => w.sort((a, b) => (b.depth || 0) - (a.depth || 0)).slice(0, k);

/** Pairs of building rows [h, src, x0, y0, …] overlapping by more than tol: a vertex of one inside the other, deeper than tol. */
export function noBuildingOverlap(rings, tol = 0.3) {
  const g = polyGrid(rings, 2), worst = [];
  let n = 0;
  rings.forEach((A, a) => {
    const [x0, y0, x1, y1] = g.box[a];
    g.each(x0, y0, x1, y1, (b) => {
      if (b <= a) return;
      const B = rings[b];
      let depth = 0;
      for (const [P, Q] of [[A, B], [B, A]]) for (let i = 2; i + 1 < P.length; i += 2) if (inRing(Q, P[i], P[i + 1], 2)) depth = Math.max(depth, ringDist(Q, P[i], P[i + 1], 2));
      if (depth > tol) { n++; worst.push({ what: "building", why: "building", depth: +depth.toFixed(2), x: Math.round(A[2]), y: Math.round(A[3]) }); }
    });
  });
  return { n, worst: top(worst) };
}

/** Point things [x, y, r, what] on a carriageway (closer than r to its edge), in a building (within 0.8 r) or in water. */
export function pointChecks(list, sp, { carriage = true, building = true, water = true } = {}) {
  const o = { n: list.length, road: 0, building: 0, water: 0, worst: [] };
  for (const [x, y, r, what] of list) {
    const c = sp.clear(x, y);
    if (carriage && c < r) { o.road++; o.worst.push({ what, why: "road", depth: +(r - c).toFixed(2), x: Math.round(x), y: Math.round(y) }); }
    if (building && sp.hit(x, y, r * 0.8)) { o.building++; o.worst.push({ what, why: "building", x: Math.round(x), y: Math.round(y) }); }
    if (water && sp.wet(x, y)) { o.water++; o.worst.push({ what, why: "water", x: Math.round(x), y: Math.round(y) }); }
  }
  o.worst = top(o.worst);
  return o;
}

const TREES = new Set(["broad", "tall", "round", "palm", "flame", "bloom", "bamboo"]);
const POSTS = new Set(["pole", "pole_tx", "lamp", "signal", "stop", "sign", "hydrant", "bin", "bench", "bollard"]);
const WALL = new Set(["shopfront", "shrine", "kiosk"]);

/** Trees (things [shape, x, y, …]) with their trunk (r m: the street trees are placed 0.4 m clear) on a carriageway,
 *  in a building or in water. */
export function treesOffCarriageway(things, sp, r = 0.35) {
  const worst = [];
  let n = 0;
  for (const [shape, x, y] of things) {
    if (!TREES.has(shape)) continue;
    const c = sp.clear(x, y), why = c < r ? "road" : sp.hit(x, y, r * 0.6) ? "building" : sp.wet(x, y) ? "water" : null;
    if (why) { n++; worst.push({ what: shape, why, depth: c < r ? +(r - c).toFixed(2) : 0, x: Math.round(x), y: Math.round(y) }); }
  }
  return { n, worst: top(worst) };
}

/** Street posts (poles, lamps, signals, signs, stops, hydrants, bins, benches) on a carriageway, in a building or in
 *  water; and the illustrative ones (placed by a rule, not mapped) off the sidewalk band: farther than band m from the
 *  carriageway edge (they belong on the sidewalk: catalog/infer.json furniture). */
export function polesOnSidewalk(things, sp, { r = 0.2, band = 4 } = {}) {
  const worst = [];
  let n = 0;
  for (const [shape, x, y, , nature] of things) {
    if (!POSTS.has(shape)) continue;
    const c = sp.clear(x, y);
    const why = c < r ? "road" : sp.hit(x, y, r) ? "building" : sp.wet(x, y) && shape !== "lamp" ? "water" : nature === "illustrative" && c > band ? "off sidewalk" : null;
    if (why) { n++; worst.push({ what: shape, why, depth: c < r ? +(r - c).toFixed(2) : 0, x: Math.round(x), y: Math.round(y) }); }
  }
  return { n, worst: top(worst) };
}

/** Shop signs, shrines, kiosks standing on a carriageway: a free-standing one (not within wall m of a building; a
 *  sign on a wall hangs 3 m up, over the street's edge in a narrow lane, which is fine). */
export function signsOffCarriageway(things, sp, r = 0.1, wall = 0.5) {
  const worst = [];
  let n = 0;
  for (const [shape, x, y] of things) if (WALL.has(shape) && sp.clear(x, y) < r && !sp.hit(x, y, wall)) { n++; worst.push({ what: shape, why: "road", x: Math.round(x), y: Math.round(y) }); }
  return { n, worst: top(worst) };
}

/** Every thing keeps its nature (measured | modelled | illustrative): one without is a bug (the UI must disclose it). */
export function natureKnown(things) {
  const worst = [];
  let n = 0;
  for (const [shape, x, y, , nature] of things) if (!["measured", "modelled", "illustrative"].includes(nature)) { n++; worst.push({ what: shape, why: "nature", x: Math.round(x), y: Math.round(y) }); }
  return { n, worst: top(worst) };
}

/** The rule set: id, what it reads ("buildings": rows; "things": [shape, x, y, yaw, nature, id] + a space), the check. */
export const RULES = [
  { id: "building.no_overlap", input: "buildings", check: (b) => noBuildingOverlap(b) },
  { id: "tree.off_carriageway", input: "things", check: (t, sp) => treesOffCarriageway(t, sp) },
  { id: "post.on_sidewalk", input: "things", check: (t, sp) => polesOnSidewalk(t, sp) },
  { id: "sign.off_carriageway", input: "things", check: (t, sp) => signsOffCarriageway(t, sp) },
  { id: "thing.nature_known", input: "things", check: (t) => natureKnown(t) },
];
/** All rules over one input → {rule id: {n, worst}}. */
export function checkAll({ buildings = null, things = null, space = null }) {
  const out = {};
  for (const R of RULES) {
    if (R.input === "buildings" && buildings) out[R.id] = R.check(buildings);
    if (R.input === "things" && things && space) out[R.id] = R.check(things, space);
  }
  return out;
}
