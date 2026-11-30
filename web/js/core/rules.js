// core/rules: the world's invariants, written once for both views (AUDIT_LOOPS.md "one rule set, two renderers": the 2D
// and 3D audit loops call the same rules through their own probes). Pure (no DOM, no renderer state): a rule reads
// positions and states a probe sampled (or the sim's own state) plus catalog data, and returns its violations. Tested by
// rules.test.mjs. Two kinds of rule, one list:
//   per entity — RULES: (e) → null | {rule, id, depth}; check(e) runs them all. A probe measures each drawn entity's
//     contacts: e = {id (catalog id), cat?: land|water|air|road, lane?, road (m into a carriageway / track bed), water
//     (m into water) or wet (its point on a water land use), house (m into a building), hull? [wet…], month?, ground?
//     (m between its base and the drawn surface: + above, − below)}
//       offCarriageway, offBuildings, landOnLand, vesselOnWater, inSeason, laneOk, groundContact, onSidewalk, natureKnown
//     (a street tile's things probe as e = {id, kerb (m off the carriageway's edge), nature, road, house, wet}:
//     thingProbe below)
//   per set — over many entities at once:
//       onLane(arch, lane)                    may this catalog archetype use this lane? ("road", "highway" = an expressway, "rail", "sea" …)
//       offRoad(movers, roads, tol)           land vehicles farther from every drawn road's edge than tol
//       overSea(points, isLand)               land-based things whose ground point is over the sea
//       mixFit(counts, shares)                how far a drawn mix is from the expected shares: {n, kl, chi2, df, unexpected}
//       spacing(gaps)                         a road's headways: {n, cv, platoons}: cv ~0 is a uniform conveyor
//       noBuildingOverlap(rows, tol)          pairs of building footprints overlapping deeper than tol
//       pointChecks(list, sp)                 point things on a carriageway / in a building / in water (a clearance space)
//       countKept(during, still, tol)         figures drawn through a gesture: each frame within tol of the same view at rest
//       vehicleFitsLane(movers, share)        carrier-bound movers no wider than `share` of their carrier's drawn width
//       noStacked(points, minD)               pairs of things of one kind group standing on one spot (two houses, one footprint)
//       scaleContinuity(frames, eps)          drawn sizes follow the zoom frame by frame: no step while the zoom rests (the
//                                             settle), never more change than the zoom itself
import { segGrid, polyGrid, inRing, ringDist } from "./space.js";
import { archetype } from "./entities.js";

export const TOL = 0.3; // m: what counts as reaching into something
export const GROUND_EPS = 0.05; // m: |base − surface| a standing thing may be off (no floating, no sinking)

const mover = (e) => archetype(e.id)?.motion?.mover || null;
const domain = (e) => e.id.split(".")[0];
/** A water bird or a swimmer: may be on water (ducks, egrets, flocks, fish). */
export const waterOk = (e) => e.cat === "air" || mover(e) === "swimmer" || mover(e) === "flyer" || /^animal\.land\.duck/.test(e.id);
const isVessel = (e) => domain(e) === "vessel" || e.cat === "water";
const isVehicle = (e) => domain(e) === "vehicle" || e.cat === "road";
const wet = (e) => !!e.wet || (e.water ?? 0) > TOL;
const out = (rule, e, depth = 0) => ({ rule, id: e.id, depth: +(+depth).toFixed(2) });

/** Nothing but a vehicle stands on a carriageway or a track bed. */
export function offCarriageway(e) { return !isVehicle(e) && (e.road ?? 0) > TOL ? out("offCarriageway", e, e.road) : null; }
/** Nothing reaches into a building (a house is not checked against itself: the probe leaves it out). */
export function offBuildings(e) { return (e.house ?? 0) > TOL ? out("offBuildings", e, e.house) : null; }
/** Land things (people, land animals, plants, houses, stalls, vehicles) are not in water; water birds and swimmers may be. */
export function landOnLand(e) { return !isVessel(e) && !waterOk(e) && wet(e) ? out("landOnLand", e, e.water ?? 0) : null; }
/** Vessels only on water: the point and, when probed, every hull point. */
export function vesselOnWater(e) { return isVessel(e) && (!wet(e) || (e.hull && e.hull.some((w) => !w))) ? out("vesselOnWater", e) : null; }
/** In the archetype's months when it has them (a migratory bird out of season is not drawn). */
export function inSeason(e) { const m = archetype(e.id)?.time?.months; return m && e.month && !m.includes(e.month) ? out("inSeason", e) : null; }

/** A mover on a lane its archetype may use (e.lane set by the probe: "road", "highway", "sea" …). */
export function laneOk(e) { const a = archetype(e.id); return e.lane && a?.motion?.lanes && !onLane(a, e.lane) ? out("laneOk", e) : null; }
/** Stands on the drawn surface (e.ground: base − surface, m; fliers and swimmers aside): no floating, no sinking. */
export function groundContact(e) { return e.ground != null && !(e.cat === "air" || e.cat === "water" || e.fly) && Math.abs(e.ground) > GROUND_EPS ? out("groundContact", e, Math.abs(e.ground)) : null; }

/** A street post placed by rule (illustrative: catalog/infer.json furniture) stands on the sidewalk band: within SIDEWALK_BAND
 *  m of the carriageway's edge (e.kerb). A mapped one stands where it was mapped. */
export const SIDEWALK_BAND = 4;
export function onSidewalk(e) { return e.post && e.nature === "illustrative" && (e.kerb ?? 0) > SIDEWALK_BAND ? out("onSidewalk", e, e.kerb - SIDEWALK_BAND) : null; }
/** A placed thing says what it is: measured, modelled or illustrative (the UI discloses it). */
export function natureKnown(e) { return "nature" in e && !["measured", "modelled", "illustrative"].includes(e.nature) ? out("natureKnown", e) : null; }

export const RULES = [offCarriageway, offBuildings, landOnLand, vesselOnWater, inSeason, laneOk, groundContact, onSidewalk, natureKnown];
/** Every per-entity rule over one probed entity → [violations]. */
export function check(e, rules = RULES) { const v = []; for (const r of rules) { const x = r(e); if (x) v.push(x); } return v; }

/** Pairs of points [{x, y, g (a group: "building" …)}] of one group closer than minD (same units): two things on one
 *  spot, which a drawn set must never hold (the atlas drew a house in two sizes there, one each frame). → [{a, b, d}] */
export function noStacked(points, minD) {
  const cell = new Map(), out = [], k = (x, y) => `${Math.floor(x / minD)},${Math.floor(y / minD)}`;
  points.forEach((p, i) => {
    const cx = Math.floor(p.x / minD), cy = Math.floor(p.y / minD);
    for (let j = cy - 1; j <= cy + 1; j++) for (let ii = cx - 1; ii <= cx + 1; ii++) for (const q of cell.get(`${ii},${j}`) || []) {
      const o = points[q], d = Math.hypot(o.x - p.x, o.y - p.y);
      if (o.g === p.g && d < minD) out.push({ a: q, b: i, d });
    }
    const key = k(p.x, p.y); (cell.get(key) || cell.set(key, []).get(key)).push(i);
  });
  return out;
}

// --- per set ---------------------------------------------------------------------------------------------------------

const TREES = new Set(["broad", "tall", "round", "palm", "flame", "bloom", "bamboo"]);
const POSTS = new Set(["pole", "pole_tx", "lamp", "signal", "stop", "sign", "hydrant", "bin", "bench", "bollard"]);
const WALL = new Set(["shopfront", "shrine", "kiosk"]);
/** A street tile's thing [shape, x, y, yaw, nature, id] (detail/tiles.js plan things) probed against its clearance space
 *  sp (core/space.js createSpace) → a per-entity e for check(): its footprint radius (a trunk 0.35 m, a post 0.2 m)
 *  reaching into a carriageway or a building; a sign on a wall hangs 3 m up (no ground contact: only a free-standing one
 *  on the carriageway counts); a lamp may light a bridge (not wet). */
export function thingProbe([shape, x, y, , nature, id], sp) {
  const e = { id: id || "prop.standin." + shape, nature, post: POSTS.has(shape), kerb: sp.clear(x, y), x, y };
  if (WALL.has(shape)) { e.road = sp.hit(x, y, 0.5) ? 0 : Math.max(0, TOL + 0.1 - e.kerb); return e; }
  const r = TREES.has(shape) ? 0.35 : POSTS.has(shape) ? 0.2 : 0.3;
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

// The numbers (lanes, shares) come from the catalog (data/catalog/<domain>.json, built by pipeline/build/catalog_entities.py).

/** May archetype `arch` (a catalog row: motion.lanes) use `lane`? A row with no lanes moves nowhere. */
export const onLane = (arch, lane) => !!arch?.motion?.lanes?.includes(lane);

/** Land vehicles off the drawn roads: movers [{x, y, …}] whose ground point is farther than tol from the edge of every
 *  road [{xy: [x0, y0, x1, y1, …], hw}] (core/space.js segGrid: the 3D placement's own segment grid). → [{…mover, d}] */
export function offRoad(movers, roads, tol) {
  const hw = roads.reduce((m, r) => Math.max(m, r.hw || 0), 0);
  const G = segGrid(roads.map((r) => [r.hw || 1e-9, ...r.xy]), (row) => row[0], Math.max(tol * 4, hw * 4, 1e-6));
  const out = [];
  for (const m of movers) { const d = G.clear(m.x, m.y, tol + hw); if (d > tol) out.push({ ...m, d }); }
  return out;
}

/** Land-based things over the sea: points [{x, y, …}] where isLand(x, y) is false. */
export const overSea = (points, isLand) => points.filter((p) => !isLand(p.x, p.y));

/**
 * A drawn mix against its expected shares: counts {id: n}, shares {id: w} (any scale; ids missing from shares count as
 * unexpected). → {n, kl (bits, drawn ‖ expected, add-½ smoothed), chi2, df, unexpected [ids drawn with no share]}.
 */
export function mixFit(counts, shares) {
  const ids = [...new Set([...Object.keys(shares), ...Object.keys(counts)])];
  const W = ids.reduce((s, k) => s + (shares[k] || 0), 0), n = ids.reduce((s, k) => s + (counts[k] || 0), 0);
  let kl = 0, chi2 = 0;
  const unexpected = ids.filter((k) => counts[k] > 0 && !(shares[k] > 0));
  if (!n || !W) return { n, kl: 0, chi2: 0, df: 0, unexpected };
  const N = n + ids.length / 2;
  for (const k of ids) {
    const p = ((counts[k] || 0) + 0.5) / N, q = Math.max(1e-9, (shares[k] || 0) / W);
    kl += p * Math.log2(p / q);
    const e = q * n;
    chi2 += ((counts[k] || 0) - e) ** 2 / e;
  }
  return { n, kl, chi2, df: ids.length - 1, unexpected };
}

/** Headways along one road (gaps between consecutive vehicles, any unit): their coefficient of variation and how many
 *  platoons (runs of gaps under half the mean). A uniform conveyor has cv ≈ 0 and no platoons. */
export function spacing(gaps) {
  const n = gaps.length;
  if (n < 2) return { n, cv: 0, platoons: 0 };
  const m = gaps.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(gaps.reduce((a, g) => a + (g - m) ** 2, 0) / n);
  let platoons = 0, inRun = false;
  for (const g of gaps) { const close = g < m / 2; if (close && !inRun) platoons++; inRun = close; }
  return { n, cv: m ? sd / m : 0, platoons };
}

/**
 * Sizes follow the zoom continuously. frames [{s (scale this frame), sizes {id: px}}] in drawing order (an id: one
 * figure, or one quantile of all figures' sizes); eps: relative tolerance. A violation: a size that changes while the
 * scale holds (a step at the gesture's end), or that changes by more than the scale did (a jump). → [{i, id, why, from, to}]
 */
export function scaleContinuity(frames, eps = 0.03) {
  const out = [];
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1], b = frames[i], ds = Math.abs(Math.log(b.s / a.s));
    for (const id of Object.keys(b.sizes)) {
      const u0 = a.sizes[id], u1 = b.sizes[id];
      if (!(u0 > 0 && u1 > 0)) continue;
      const d = Math.abs(Math.log(u1 / u0));
      if (d > ds + eps) out.push({ i, id, why: ds < 1e-4 ? "step at rest" : "jumps past the zoom", from: u0, to: u1 });
    }
  }
  return out;
}

/** Figures stay drawn through a gesture: during [{s, n}] the figures drawn each frame of it at scale s, still [{s, n}]
 *  the figures drawn at rest at some of those scales (a zoom changes how many show by its LOD: the reference is the
 *  same view at rest). → the gesture frames outside their two neighbouring rest counts by more than tol (relative)
 *  and slack (figures: a kind of few figures may flicker by one or two):
 *  [{i, s, n, ref}]. */
export function countKept(during, still, tol = 0.1, slack = 2) {
  const st = [...still].sort((a, b) => a.s - b.s), out = [];
  during.forEach((f, i) => {
    let k = st.findIndex((r) => r.s >= f.s);
    if (k < 0) k = st.length - 1;
    const a = st[Math.max(0, k - 1)], b = st[k];
    if (!a || f.s < st[0].s * 0.97 || f.s > st.at(-1).s * 1.03) return; // (outside the scales sampled at rest)
    const lo = Math.min(a.n, b.n) * (1 - tol) - slack, hi = Math.max(a.n, b.n) * (1 + tol) + slack; // (between its two neighbours at rest)
    if (f.n < lo || f.n > hi) out.push({ i, s: f.s, n: f.n, ref: [a.n, b.n] });
  });
  return out;
}

/** A mover bound to a carrier fits it: movers [{w (drawn width, px), carrier (the lane's or river's drawn width, px)}]
 *  → those wider than share × carrier (1% slack): a car spilling over its lane, a boat wider than its river. */
export const vehicleFitsLane = (movers, share = 0.8) => movers.filter((m) => m.carrier > 0 && m.w > share * m.carrier * 1.01);
