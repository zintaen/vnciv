// core/rules: the world's placement invariants, written once for every view (AUDIT_LOOPS.md "one rule set, two
// renderers"). Pure: a rule reads one probed entity and the catalog, never a renderer. A probe (tools/validate_world.mjs
// for the 3D, the 2D sweep for the atlas) measures each drawn entity's contacts and passes
//   e = {id (catalog id), cat?: land|water|air|road, road (m into a carriageway / track bed), water (m into water, or
//        wet: true when its point is on a water land use), house (m into a building), hull?: [wet booleans]}
// Each rule returns null (kept) or {rule, id, depth}. RULES lists them; check(e) runs them all.
import { archetype } from "./entities.js";

export const TOL = 0.3; // m: what counts as reaching into something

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

export const RULES = [offCarriageway, offBuildings, landOnLand, vesselOnWater, inSeason];
/** Every rule over one probed entity → [violations]. */
export function check(e, rules = RULES) { const v = []; for (const r of rules) { const x = r(e); if (x) v.push(x); } return v; }
