// core/rules/domain.js: each thing in its own domain: land things on land, vessels on water, a known nature.
// core/rules.js collects every family's per-entity RULES (by their order) into its one RULES list.
import { archetype } from "../entities.js";
import { TOL, out } from "./contact.js";

const mover = (e) => archetype(e.id)?.motion?.mover || null;
const domain = (e) => e.id.split(".")[0];
/** A water bird or a swimmer: may be on water (ducks, egrets, flocks, fish). */
export const waterOk = (e) => e.cat === "air" || mover(e) === "swimmer" || mover(e) === "flyer" || /^animal\.land\.duck/.test(e.id);
const isVessel = (e) => domain(e) === "vessel" || e.cat === "water";
const wet = (e) => !!e.wet || (e.water ?? 0) > TOL;

/** Land things (people, land animals, plants, houses, stalls, vehicles) are not in water; water birds and swimmers may be. */
export function landOnLand(e) { return !isVessel(e) && !waterOk(e) && wet(e) ? out("landOnLand", e, e.water ?? 0) : null; }
/** Vessels only on water: the point and, when probed, every hull point. */
export function vesselOnWater(e) { return isVessel(e) && (!wet(e) || (e.hull && e.hull.some((w) => !w))) ? out("vesselOnWater", e) : null; }
/** A placed thing says what it is: measured, modelled or illustrative (the UI discloses it). */
export function natureKnown(e) { return "nature" in e && !["measured", "modelled", "illustrative"].includes(e.nature) ? out("natureKnown", e) : null; }

/** Stands on drawn ground its archetype lives on: e.cover (the land cover the view draws under it, or the covers one drawn
 *  ground stands for: a 2D city tile is ["city", "town"]) among the catalog's habitat.landcover, when it lists any (a
 *  buffalo grazing on a city block is not). `a`: the
 *  archetype row when the caller holds it (a probe with its own catalog). */
export function habitatOk(e, a = archetype(e.id)) { const lc = e.cover && a?.habitat?.landcover; return lc?.length && ![].concat(e.cover).some((c) => lc.includes(c)) ? out("habitatOk", e) : null; }
export const RULES = [[30, landOnLand], [35, habitatOk], [40, vesselOnWater], [90, natureKnown]];

/** Land-based things over the sea: points [{x, y, …}] where isLand(x, y) is false. */
export const overSea = (points, isLand) => points.filter((p) => !isLand(p.x, p.y));
