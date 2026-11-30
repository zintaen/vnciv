// Vietnamese dictionary, keyed by the English text. Split by area so they can be edited independently.
// A key should live in one file; when it is in several, the later file wins and the clash is listed in CONFLICTS
// (tools/i18n/check_dups.mjs fails on it; vi-data.js and vi-data-more.js are generated from tools/i18n/vi-data*.json).
// The page loads it in two parts (vi-core.js with the page, vi-more.js after the first frame: i18n.js); this whole
// merge is for the tools and tests. Add a new vi-<area>.js to vi-more.js (or vi-core.js if the first screen needs it).
import { FILES as core, merge } from "./vi-core.js";
import { FILES as more } from "./vi-more.js";
import n14Layers from "./vi-n14-layers.js"; // (loaded with the N1–N4 layers: i18n.js addDict)

export const FILES = { ...core, ...more, "vi-n14-layers": n14Layers };
export const VI = Object.create(null);
/** [key, [[file, text], ...]] for every key translated differently in more than one file. */
export const CONFLICTS = [];
merge(FILES, VI, Object.create(null), CONFLICTS);
