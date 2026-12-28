// core/rules/contact.js: nothing reaches into a carriageway or a building, everything stands on its surface.
// core/rules.js collects every family's per-entity RULES (by their order) into its one RULES list.
import { polyGrid, inRing, ringDist } from "../space.js";

export const TOL = 0.3; // m: what counts as reaching into something
export const GROUND_EPS = 0.05; // m: |base − surface| a standing thing may be off (no floating, no sinking)

const domain = (e) => e.id.split(".")[0];
const isVehicle = (e) => domain(e) === "vehicle" || e.cat === "road";
export const out = (rule, e, depth = 0) => ({ rule, id: e.id, depth: +(+depth).toFixed(2) });

/** Nothing but a vehicle stands on a carriageway or a track bed. */
export function offCarriageway(e) { return !isVehicle(e) && (e.road ?? 0) > TOL ? out("offCarriageway", e, e.road) : null; }
/** Nothing reaches into a building (a house is not checked against itself: the probe leaves it out). */
export function offBuildings(e) { return (e.house ?? 0) > TOL ? out("offBuildings", e, e.house) : null; }
/** Stands on the drawn surface (e.ground: base − surface, m; fliers and swimmers aside): no floating, no sinking. */
export function groundContact(e) { return e.ground != null && !(e.cat === "air" || e.cat === "water" || e.fly) && Math.abs(e.ground) > GROUND_EPS ? out("groundContact", e, Math.abs(e.ground)) : null; }

/** A street post placed by rule (illustrative: catalog/infer.json furniture) stands on the sidewalk band: within SIDEWALK_BAND
 *  m of the carriageway's edge (e.kerb). A mapped one stands where it was mapped. */
export const SIDEWALK_BAND = 4;
export function onSidewalk(e) { return e.post && e.nature === "illustrative" && (e.kerb ?? 0) > SIDEWALK_BAND ? out("onSidewalk", e, e.kerb - SIDEWALK_BAND) : null; }

export const RULES = [[10, offCarriageway], [20, offBuildings], [70, groundContact], [80, onSidewalk]];

/** Pairs of points [{x, y, g (a group: "building" …)}] of one group closer than minD (same units): two things on one
 *  spot, which a drawn set must never hold (the atlas drew a house in two sizes there, one each frame). → [{a, b, d}] */
export function noStacked(points, minD) {
  const cell = new Map(), out = [], at = (cx, cy) => cx * 2 ** 26 + cy; // (a number a cell: a tile's ten thousand things, nine cells each)
  points.forEach((p, i) => {
    const cx = Math.floor(p.x / minD), cy = Math.floor(p.y / minD);
    for (let j = cy - 1; j <= cy + 1; j++) for (let ii = cx - 1; ii <= cx + 1; ii++) for (const q of cell.get(at(ii, j)) || []) {
      const o = points[q], d = Math.hypot(o.x - p.x, o.y - p.y);
      if (o.g === p.g && d < minD) out.push({ a: q, b: i, d });
    }
    const key = at(cx, cy); (cell.get(key) || cell.set(key, []).get(key)).push(i);
  });
  return out;
}

/** Bodies [x, y, r, owner, what] (discs: world/place.js bodyDiscs) of different owners reaching into each other by more
 *  than tol: two things on one piece of ground (a car in a row of bikes, a bike in a trunk). → {n, worst} */
export function noOverlap(discs, tol = TOL, cell = 4) {
  const g = new Map(), worst = [], seen = new Set();
  let n = 0;
  discs.forEach((d, i) => { const k = `${Math.floor(d[0] / cell)},${Math.floor(d[1] / cell)}`; (g.get(k) || g.set(k, []).get(k)).push(i); });
  discs.forEach((a, i) => {
    const ci = Math.floor(a[0] / cell), cj = Math.floor(a[1] / cell);
    for (let u = ci - 1; u <= ci + 1; u++) for (let v = cj - 1; v <= cj + 1; v++) for (const j of g.get(`${u},${v}`) || []) {
      const b = discs[j];
      if (j <= i || a[3] === b[3]) continue;
      const depth = a[2] + b[2] - Math.hypot(a[0] - b[0], a[1] - b[1]), pair = a[3] < b[3] ? `${a[3]}|${b[3]}` : `${b[3]}|${a[3]}`;
      if (depth <= tol || seen.has(pair)) continue;
      seen.add(pair); n++;
      worst.push({ what: `${a[4]}+${b[4]}`, why: "overlap", depth: +depth.toFixed(2), x: Math.round(a[0]), y: Math.round(a[1]) });
    }
  });
  return { n, worst: worst.sort((a, b) => b.depth - a.depth).slice(0, 5) };
}

const TREES = new Set(["broad", "tall", "round", "palm", "flame", "bloom", "bamboo"]);
const POSTS = new Set(["pole", "pole_tx", "lamp", "signal", "stop", "sign", "hydrant", "bin", "bench", "bollard"]);
const WALL = new Set(["shopfront", "shrine", "kiosk"]);
/** A street tile's thing [shape, x, y, yaw, nature, id] (detail/tiles.js plan things) probed against its clearance space
 *  sp (core/space.js createSpace) → a per-entity e for check(): its footprint radius (a trunk 0.35 m, a post 0.2 m)
 *  reaching into a carriageway or a building; a sign on a wall hangs 3 m up (no ground contact: only a free-standing one
 *  on the carriageway counts); a lamp may light a bridge (not wet). */
/** A street tile thing's footprint radius on the ground (m): a trunk 0.35, a post 0.2, the rest 0.3; null for a thing on
 *  a wall (it hangs above the sidewalk). */
/** What a street tile's thing is to a body (core/rules/solid.js): "trunk", "post" (both rooted: they stand until they break), "thing"
 *  (a push moves it), or null (it hangs on a wall). */
export const thingClass = (shape) => (WALL.has(shape) ? null : TREES.has(shape) ? "trunk" : POSTS.has(shape) && shape !== "bin" && shape !== "bench" ? "post" : "thing");
export const thingRadius = (shape) => (WALL.has(shape) ? null : TREES.has(shape) ? 0.35 : POSTS.has(shape) ? 0.2 : 0.3);
export function thingProbe([shape, x, y, , nature, id], sp) {
  const e = { id: id || "prop.standin." + shape, nature, post: POSTS.has(shape), kerb: sp.clear(x, y), x, y };
  if (WALL.has(shape)) { e.road = sp.hit(x, y, 0.5) ? 0 : Math.max(0, TOL + 0.1 - e.kerb); return e; }
  const r = thingRadius(shape);
  e.road = Math.max(0, r + TOL - e.kerb); // (> TOL: the footprint reaches the carriageway)
  e.house = sp.hit(x, y, r * (TREES.has(shape) ? 0.6 : 1)) ? TOL + 0.01 : 0;
  e.wet = shape !== "lamp" && sp.wet(x, y);
  return e;
}

/** Pairs of building rows [h, src, x0, y0, …] overlapping by more than tol: a vertex of one inside the other, deeper than tol. */
export function noBuildingOverlap(rings, tol = TOL) {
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
  return { n, worst: worst.sort((a, b) => (b.depth || 0) - (a.depth || 0)).slice(0, 5) };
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
  o.worst = o.worst.sort((a, b) => (b.depth || 0) - (a.depth || 0)).slice(0, 5);
  return o;
}
