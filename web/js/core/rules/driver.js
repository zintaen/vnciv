// core/rules/driver.js: what sort of driver somebody is, and the mistakes drivers make. No DOM; core/traffic.js keeps to it.
// - By chance alone: a hash of the vehicle's number and the run's seed. Never by region, job, age, looks or kind of vehicle.
// - The gap they like to keep differs everywhere. Mistakes are made only round whoever walks or drives in the 3D game (view.human): the maps show traffic as it should be.
// - "away": they look away for 1 to 3 s (naturalistic driving studies: about 8 % of the time) while the way ahead seems free, and hold their speed. Then they brake as hard as
//   the road lets them. Mostly that is enough (a near miss); if not, they hit the one ahead. "rash": at a junction without lights they go though it is not their turn, having misjudged who comes.
// ponytail: RASH is set so that a busy street sees about one crash in 15 minutes (tools/law_count.mjs --human); from counts of real crossings when there are any.
export const DRIVER = { spread: 0.3, gap: [0.6, 1.9], away: 0.08, look: [1, 3], react: [0.3, 0.7], phone: 4, rash: 0.01, bump: 1.5, warned: 420, seen: 300 };

const mix = (a, b, c) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 1, 0xc2b2ae35) ^ Math.imul(c + 7, 0x27d4eb2f); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
/** The driver of vehicle id: keeps (times the usual time gap, 1 in the middle), react (s until the foot is on the brake). */
export function driverOf(id, seed) {
  const z = Math.sqrt(-2 * Math.log(1 - mix(id, seed, 1))) * Math.cos(2 * Math.PI * mix(id, seed, 2)), [lo, hi] = DRIVER.gap, [r0, r1] = DRIVER.react;
  return { keeps: Math.min(hi, Math.max(lo, Math.exp(DRIVER.spread * z))), react: r0 + (r1 - r0) * mix(id, seed, 3) };
}
/** Does id look away from now (t, in steps of dt s)? → for how long (s), its reaction after it in it, or 0. often: times the usual. */
export function looksAway(id, seed, t, dt, react, often = 1) {
  const k = Math.round(t / dt), [lo, hi] = DRIVER.look; return mix(id, seed ^ k, 4) < (often * DRIVER.away * dt) / ((lo + hi) / 2) ? lo + (hi - lo) * mix(id, seed ^ k, 5) + react : 0;
}
/** Does id, whose turn it is not, go all the same now? */
export const goesRash = (id, seed, t) => mix(id, seed ^ Math.round(t * 2), 6) < DRIVER.rash;
/** Has a crash (hits: [{x, y, t}]) within DRIVER.seen m made them careful there: for DRIVER.warned s on average no more mistakes at (x, y)? So a street has about its one crash in 15 minutes however full it is. */
export const warned = (hits, x, y, t) => hits.some((h) => t - h.t < -DRIVER.warned * Math.log(1 - mix(Math.round(h.x), Math.round(h.y), 8)) && Math.hypot(h.x - x, h.y - y) < DRIVER.seen);
/** A number by chance from an id, the k-th for it. */
export const chance = (id, k) => { let x = Math.imul((id | 0) + 0x9e37 * (k + 1), 0x9e3779b1); x = Math.imul(x ^ (x >>> 15), 0x85ebca6b); return (x ^ (x >>> 13)) >>> 0; };
/** Whether somebody sits behind the rider of agent id: on about a third of the motorbikes (by eye as well). */
export const twoUp = (id) => chance(id, 106) % 3 === 0;
/** Whether a child sits between the two (one pair in six, by eye; two and a child under 12 are allowed, Law 36/2024 Article 33), helmet on. */
export const withChild = (id) => twoUp(id) && chance(id, 107) % 6 === 0;
/** Whether the one behind is a child alone, on the way to or from school (one pair in eight, by eye). */
export const pupilOf = (id) => twoUp(id) && !withChild(id) && chance(id, 108) % 8 === 0;
