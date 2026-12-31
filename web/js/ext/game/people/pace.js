// How fast people move by their age: the one table for walking, getting up, righting a two-wheeler and getting on (owner, 30 Dec 2026: slower than life, and
// no difference between a child and a grandmother). Everything that moves a person by the clock reads it here.
// walk, m/s at ease: grown ups Bohannon & Williams Andrews 2011 (Physiotherapy 97:182, 41 studies; means of men and women: 1.35 at 20-29, 1.38 at 30-59, 1.20 at 70-79, 0.96 from 80;
//   read as a table on a second page, not in the paper); children about 1.26 (Lythgo 2011, seen in a search only).
// rise, s from lying on the back to standing: children 2.1 (Ng 2013, mean 5 years), 2.6 at 23 (Ulbrich 2000), 3.7 at 19-39 (Schwickert 2015), 4.1 at 50-90 (Bohannon & Lusardi 2004), 5.5 at 73
//   (Ulbrich 2000): all in the review of Cattuzzo and others 2020 (Int J Environ Res Public Health 17:5794). Grown ups between 30 and 60: 3.2, between those.
// hands: how fast they right a two-wheeler and get on, 1 = people/mount.js as drawn. No figure was found: in step with the rise, by eye.
export const PACE = { child: { walk: 1.26, rise: 2.1, hands: 1.3 }, young: { walk: 1.35, rise: 2.6, hands: 1.6 }, adult: { walk: 1.38, rise: 3.2, hands: 1.5 }, old: { walk: 1.2, rise: 5.5, hands: 1 } };
const BY = [[/^(child|school_boy|student_aodai)$/, "child"], [/^elder/, "old"], [/^(student|univ|athlete)/, "young"]];
/** The age group of somebody: by their years where they are known, else by the figure they have. */
export function ageOf(n) { const y = n?.profile?.age ?? n?.age, by = BY.find(([r]) => r.test(n?.char || ""))?.[1]; return by === "child" || by === "old" || !Number.isFinite(y) ? by || (n?.profile?.child ? "child" : "adult") : y < 14 ? "child" : y < 30 ? "young" : y < 60 ? "adult" : "old"; }
export const paceFor = (n) => PACE[ageOf(n)];
/** 0-1, the same for the same person at the same matter k: so that no two do a thing on one clock. */
export function own(id, k = 0) { let h = 2166136261 ^ k; for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
/** ms somebody lies before they begin to get up, once at rest. hard 0-1 (combat.js): a light fall 0.4 to 1.6 s, a hard one 1.5 to 4.5; the old twice as long, children less. fall: which of theirs. spread 0: the shortest (the player: nobody likes to wait for himself). */
export function restMs(n, hard = 0.5, fall = 0, spread = own(n?.id, 7 + fall)) { const a = ageOf(n), h = Math.max(0, Math.min(1, (hard - 0.35) / 0.65)); return Math.round((400 + 1100 * h + (1200 + 1800 * h) * spread) * (a === "old" ? 2 : a === "child" ? 0.7 : 1)); }
/** ms from lying to standing: the figure of their age, up to a third longer after a hard fall, each a tenth faster or slower. */
export const riseMs = (n, hard = 0.5) => Math.round(paceFor(n).rise * 1000 * (0.95 + 0.35 * Math.max(0, hard - 0.4)) * (0.9 + 0.2 * own(n?.id, 3)));
