// The few who break the law on purpose, and the traffic police who stop some of them at the kerb. No DOM; used by core/traffic.js.
// - Who does is chance alone: a hash of the vehicle's number and the run's seed. Never by region, job, kind of person or model. (The motorbikes alone weave: a car has no room for it.)
// - "weave": from one side of its lane to the other and back between the others (Law 36/2024/QH15 art. 9(5)); "speed": SPEED times the limit (art. 12); "race": late at night, RACE times it (art. 9(5));
//   "early": away EARLY s before the light turns green, once the way is free (art. 11); "phone": a phone in the hand (art. 9(5)): it looks away more often (rules/driver.js), with whoever is there to see it.
//   They keep their distance, stop at lights and touch nobody, like everybody else: that is all they are free from.
// - Checks: by day CHECKS officers stand at the kerb of a big street, POST_H hours in one place, and wave an offender who comes by in the kerb lane to the side (art. 65, 66): it stands FINE s beside
//   him, and goes on by the rules. One at a time, so some get through. He comes and goes only while nobody can see it.
// All these numbers are ours: no count was found.
// ponytail: only motorbikes are stopped (a car at the kerb would shut its lane); a lay-by per check when cars shall be too. Riding on the pavement in a jam isn't done: the traffic knows no bodies there.
export const SHARE = 0.08 /* (the owner's, 28 Dec 2026) */, EARLY = 1.5, SPEED = 1.35, RACE = 1.6, CHECKS = 3, POST_H = 3, FINE = 30, SEE = 45;

const mix = (a, b) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 1, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
export const late = (h) => h >= 23 || h < 4;
/** What the vehicle with this number does against the law on purpose at this hour: "weave" | "speed" | "race" | "early" | "phone" | null. motorbike: it has two files to weave between. */
export function offenceOf(id, seed, hour, motorbike) {
  const u = mix(id, seed) / SHARE; if (u >= 1) return null;
  return u < 0.3 ? (motorbike ? "weave" : "speed") : u < 0.6 ? (late(hour) && motorbike && u > 0.45 ? "race" : "speed") : u < 0.8 ? "early" : "phone";
}
export const faster = (a) => (a.bad === "speed" ? SPEED : a.bad === "race" ? RACE : 1);

/** fits(e, dir): may a check stand on it (lanes wide enough, nobody parked in the way)? kerb(e, dir, s) → [x, y, h] of the officer's place. */
export function createChecks(g, { seed = 1, line, fits, kerb }) {
  const at = []; let block = null;
  const load = (e) => (4 - e.cls) * (e.busy || 1);
  const spots = () => g.edges.flatMap((e) => (e.oneway ? [e.oneway] : [1, -1]).filter((d) => e.cls <= 2 && e.len > 110 && !e.shared && !e.layer && !e.expressway && !(e.flags & 4) && fits(e, d)).map((d) => [e, d])).sort((p, q) => load(q[0]) - load(p[0])).slice(0, 14); // (the busiest streets: there he stands in life)
  let all = null;
  function step(t, hour, view) {
    const b = hour >= 6 && hour < 23 ? Math.floor(((t / 3600 + 7) / POST_H)) : -1; if (b === block) return;
    const hidden = (x, y) => !view || (view.r < Infinity && Math.hypot(x - view.x, y - view.y) > view.r);
    if (at.some((c) => c.who || !hidden(c.x, c.y))) return; // (someone stands there, or somebody looks: later)
    at.length = 0; block = b; if (b < 0) return;
    all ||= spots(); const free = all.slice();
    for (let k = 0; k < CHECKS && free.length; k++) {
      const [e, dir] = free.splice(Math.floor(mix(b * 7 + k, seed) * free.length), 1)[0], s = Math.min(e.len - line(dir > 0 ? e.b : e.a) - 35, e.len * 0.6), [x, y, h] = kerb(e, dir, s + 1.5);
      if (s < SEE + 15 || !hidden(x, y) || at.some((c) => Math.hypot(c.x - x, c.y - y) < 150)) { k--; continue; }
      at.push({ id: `check${e.id}`, e, dir, s, x, y, h, who: null, until: 0 });
    }
  }
  /** Is a waved to the side now? → the check, whose place it stops at. */
  const wave = (a) => { for (const c of at) if (!c.who && c.e === a.e && c.dir === a.dir && c.s - a.s < SEE && c.s - a.s > 4 + (a.v * a.v) / 5) { c.who = a; c.until = 0; return c; } return null; };
  /** Does a, waved over, still stand there? (Its time runs from when it stands.) */
  function holds(a, c, t) { if (c.who !== a) return false; if (!c.until) { if (a.v < 0.1 && c.s - a.s < 2) c.until = t + FINE; } else if (t > c.until) { c.who = null; return false; } return true; }
  const list = () => at.map((c) => ({ id: c.id, x: c.x, y: c.y, h: c.who && c.until ? c.h : c.h + Math.PI / 2 /* (he looks toward those who come; then at the rider) */, sig: c.who && !c.until ? "wave" : c.who ? "fine" : "watch", say: [] }));
  return { step, wave, holds, list, at, drop: (a) => { for (const c of at) if (c.who === a) c.who = null; } };
}
