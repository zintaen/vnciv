// core/rules/time.js: things in their season.
// core/rules.js collects every family's per-entity RULES (by their order) into its one RULES list.
import { archetype } from "../entities.js";
import { out } from "./contact.js";

/** In the archetype's months when it has them (a migratory bird out of season is not drawn). */
export function inSeason(e) { const m = archetype(e.id)?.time?.months; return m && e.month && !m.includes(e.month) ? out("inSeason", e) : null; }

export const RULES = [[50, inSeason]];
