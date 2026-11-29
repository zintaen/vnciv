// When and how much the tiny people do, pure (no DOM; people.test.mjs checks it in node against web/data).
// Every hour window here is ILLUSTRATIVE (a typical day, not a survey): the Map panel switches say so. The dates and
// places come from data: festivals from seasons.json (lunar days → solar dates by Hồ Ngọc Đức's calendar), rice work
// from living.json's crop calendar (riceStage), sunsets from daynight/sun.js.

// 0 … 1 trapezoid over the clock hour h: rises a→b, full b→c, falls c→d
export function trap(h, a, b, c, d) {
  if (h <= a || h >= d) return 0;
  if (h < b) return (h - a) / (b - a);
  if (h <= c) return 1;
  return (d - h) / (d - c);
}

/** Crowd at an ordinary market: busiest in the early morning (chợ sáng), a small afternoon market, shut at night. */
export const marketLevel = (h) => Math.max(trap(h, 4.5, 5.5, 8.5, 11), 0.3 * trap(h, 10.5, 11, 15.5, 16.5), 0.55 * trap(h, 15.5, 16.5, 18, 19.5));
/** Floating markets trade at dawn and early morning only. */
export const floatingLevel = (h) => trap(h, 4.5, 5.25, 8, 10);
/** People at work in the fields: morning and afternoon, a midday break. */
export const fieldLevel = (h) => Math.max(trap(h, 5.5, 6.5, 10.5, 11.5), trap(h, 13.5, 14.5, 17, 18));
/** Rush hour (school and work): {level, dir}: dir +1 heading into town (around 6:30), −1 heading home (around 16:30). */
export function rush(h) {
  const am = trap(h, 5.75, 6.5, 7.25, 8.25), pm = trap(h, 15.75, 16.5, 17.75, 19);
  return am >= pm ? { level: am, dir: 1 } : { level: pm, dir: -1 };
}

// --- evening and night (illustrative hours, the places from data: see index.js) ----------------------------------------
/** Night markets (OSM "chợ đêm" / "night market" names, and some city-centre marketplaces): from dusk, busiest 18:30–22. */
export const nightMarketLevel = (h) => trap(h, 17.5, 18.5, 22, 23);
/** Street food on the busiest city hexes: from 17:00 to 23:00. */
export const streetFoodLevel = (h) => trap(h, 16.5, 17.5, 22.5, 23.5);
/** Evening walkers in the city squares and parks: 18–22 h, tapering after. */
export const eveningWalkLevel = (h) => trap(h, 17.5, 18.5, 21, 22.75);

// --- fades (nothing pops in or out) ---------------------------------------------------------------------------------------
/** 0..1 smoothstep of x between e0 and e1. */
export function smooth(e0, e1, x) {
  const u = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return u * u * (3 - 2 * u);
}
/** Alpha of an item with stable hash rank (0..1) when a cap or level selects rank < level: it fades over band instead of
 *  popping, and the same items stay as the level moves (hash-ordered). */
export const fadeRank = (rank, level, band = 0.1) => Math.max(0, Math.min(1, (level - rank) / band));
/** Alpha of the j-th of a fractional count x (x = 2.4: two full, the third at 0.4). */
export const fadeCount = (j, x) => Math.max(0, Math.min(1, x - j));
/** v0 below r0, v1 above r1, linear between (densities by zoom, so an LOD threshold is a ramp, not a step). */
export const ramp = (r, r0, r1, v0, v1) => v0 + (v1 - v0) * Math.max(0, Math.min(1, (r - r0) / (r1 - r0)));

// --- living animation (pose frames of the sprite atlas: build_sprites.py buffalo_graze, egret_stand, plant, reap) ------
// A buffalo's 16 s: grazing with the head down, lifting it to chew now and then, then a few steps along the dyke.
const GRAZE = "0001001100012222"; // per second: 0 head down, 1 head up, 2 walking
/** Buffalo state at t (s): 0 head down, 1 head up, 2 walking. */
export const grazeState = (t) => +GRAZE[((Math.floor(t) % 16) + 16) % 16];
/** Distance walked (seconds of walking) by t: it only grows during the walking seconds, so a grazing buffalo stands. */
export function grazeWalk(t) {
  const c = Math.floor(t / 16), r = t - c * 16;
  return 4 * c + Math.max(0, Math.min(4, r - 12));
}
/** Back and forth along a segment: position 0..1 and direction (+1 / −1) of a walk of length s on a path of length L. */
export function pingPong(s, L, o = {}) {
  const u = (((s / L) % 2) + 2) % 2;
  o.p = u < 1 ? u : 2 - u; o.d = u < 1 ? 1 : -1;
  return o;
}
/** Two-frame work pose (plant: reach down / back; reap: sweep / gather) at t for a worker with phase ph, rate per s. */
export const workFrame = (t, ph, rate = 1.3) => (((Math.floor(t * rate + ph * 7) % 2) + 2) % 2);
/** An egret flock's day: legs back and forth between roost (A) and paddy (B), each leg a stand of 30% then a flight.
 *  u: time in legs (any real); i: the bird (take-offs staggered); o: the object written (no allocation per frame). → o {leg (0 A→B, 1 B→A), fly (bool), p (0..1 along
 *  the leg; 0 while standing at the start, 1 once landed), alt (0..1 height of the arc)}. */
export function flock(u, i = 0, o = {}) {
  const k = Math.floor(u), f = u - k;
  o.leg = ((k % 2) + 2) % 2;
  o.p = Math.max(0, Math.min(1, (f - 0.3 - 0.012 * i) / 0.66));
  o.fly = o.p > 0 && o.p < 1; o.alt = Math.sin(o.p * Math.PI);
  return o;
}

/** The rice work a stage brings (living/calendar.js riceStage): who is in the paddy. */
export const WORK = { plant: "planting", grow: "tending", ripe: "tending", harvest: "harvest", fallow: "fallow" };

/** Vietnam calendar date (UTC+7) of ms as "YYYY-MM-DD". */
export const vnDate = (ms) => new Date(ms + 7 * 36e5).toISOString().slice(0, 10);

/** The festivals (seasons.json festivals) held on the Vietnam date of ms. */
export function festivalsOn(list, ms) {
  const d = vnDate(ms); // (solar is keyed by the LUNAR year: a month-11/12 festival of 2025 falls in January 2026)
  return (list || []).filter((f) => Object.values(f.solar || {}).includes(d));
}

/** The vehicles of an era (illustrative): bicycles before 2000, motorbikes after, cars joining from 2020. year null = now. */
export function eraOf(year) {
  const y = year ?? new Date().getFullYear();
  return y < 2000 ? "bicycle" : y < 2020 ? "motorbike" : "car";
}

/** A stable 0..1 hash of two integers. */
export function hash(a, b) {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}
