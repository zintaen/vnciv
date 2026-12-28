// core/rules: the world's invariants, written once for both views (AUDIT_LOOPS.md "one rule set, two renderers": the 2D
// and 3D audit loops call the same rules through their own probes). Pure (no DOM, no renderer state): a rule reads
// positions and states a probe sampled (or the sim's own state) plus catalog data, and returns its violations. Tested by
// rules.test.mjs. Two kinds of rule, one list:
//   per entity — RULES: (e) → null | {rule, id, depth}; check(e) runs them all. A probe measures each drawn entity's
//     contacts: e = {id (catalog id), cat?: land|water|air|road, lane?, road (m into a carriageway / track bed), water
//     (m into water) or wet (its point on a water land use), house (m into a building), hull? [wet…], month?, ground?
//     (m between its base and the drawn surface: + above, − below)}
//       offCarriageway, offBuildings, landOnLand, habitatOk (e.cover: the land cover drawn under it), vesselOnWater,
//       inSeason, laneOk, speedOk (e.speed m/s), groundContact, onSidewalk, natureKnown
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
//       noPassThrough(bodies, tol)            bodies of any kinds deeper in one another than touching (rules/solid.js: the
//                                             table of all kinds against all kinds, solidShape: every kind has a class)
//       motionOk(p, q, dt)                    one mover between two samples: no jump past v·dt, no |Δv|/dt past A_MAX
//   Each family lives in core/rules/<family>.js and exports its per-entity rules as RULES = [[order, rule], …]: a new
//   rule is a line in its family's file; a new family is one import below.
import * as contact from "./rules/contact.js";
import * as domain from "./rules/domain.js";
import * as time from "./rules/time.js";
import * as traffic from "./rules/traffic.js";
import * as distribution from "./rules/distribution.js";
import * as scale from "./rules/scale.js";
import * as conservation from "./rules/conservation.js";
import * as kinematics from "./rules/kinematics.js";
import * as solid from "./rules/solid.js";
export * from "./rules/contact.js";
export * from "./rules/domain.js";
export * from "./rules/time.js";
export * from "./rules/traffic.js";
export * from "./rules/distribution.js";
export * from "./rules/scale.js";
export * from "./rules/conservation.js";
export * from "./rules/kinematics.js";
export * from "./rules/solid.js";

export const FAMILIES = { contact, domain, time, traffic, distribution, scale, conservation, kinematics, solid };
/** The per-entity rules of these families, by their order. */
export const collect = (fams) => Object.values(fams).flatMap((f) => f.RULES || []).sort((a, b) => a[0] - b[0]).map((r) => r[1]);
export const RULES = collect(FAMILIES);
/** Every per-entity rule over one probed entity → [violations]. */
export function check(e, rules = RULES) { const v = []; for (const r of rules) { const x = r(e); if (x) v.push(x); } return v; }
