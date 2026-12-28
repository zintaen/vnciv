// C14: the street tiles' planning worker (detail/worker.js). An entry module starts it (game/index.js: tools/build.py
// gives entries worker URLs); none (node, tests) = planned in-thread.
let make = null;
/** f() → a new module Worker on detail/worker.js (the first caller's wins). */
export const setDetailWorker = (f) => { make ??= f; };
export function detailWorker() { try { return make?.() || null; } catch { return null; } }
/** The street outlines' (../planworker.js) and the country tiles' (../countryworker.js) likewise, kept here and not there: those files bring three.js, and the entry modules are loaded by phones and by who only looks at the map. */
export const MAKE = { plan: null, country: null };
export const setPlanWorker = (f) => { MAKE.plan = f; };
export const setCountryWorker = (f) => { MAKE.country = f; };
/** The far city's area likewise (../farworker.js); null: none. */
export let startArea = null;
export const setAreaWorker = (f) => { startArea ??= f; };
