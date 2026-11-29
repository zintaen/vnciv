// Fictional locals of the role-play mode (phase G5b), pure: no DOM, no three.js, no i18n. A persona is drawn by a
// seeded generator from web/data/game/npc.json (pipeline/build/game_npc.py: the province's age and job mix from NSO
// tables, its former provinces as hometowns, the common-surname table); the same key gives the same person on every
// device. Privacy (organisation rules): no real person, and no ethnicity, religion, politics, health or gender field;
// the age and job stay in the page.

export const JOBS = ["pupil", "student", "homemaker", "retired", "factory", "office", "trader", "teacher", "doctor", "fisher", "farmer", "worker"];
export const TEMPERAMENTS = ["cheerful", "calm", "talkative", "reserved", "witty", "practical"];
export const SPEECH = ["warm", "brief", "formal", "playful"];
// The only fields a persona has (tests check that nothing else creeps in).
export const FIELDS = ["id", "key", "province", "name", "short", "age", "group", "job", "hometown", "temperament", "speech", "look"];
// age ranges per job (illustrative; the age group itself comes from the data's job weights: pupil = 0–14 share,
// retired = 65+ share, everyone else working age)
const AGES = { pupil: [6, 14], student: [18, 24], retired: [65, 89], teacher: [23, 60], doctor: [26, 60], office: [22, 60],
  factory: [18, 50], homemaker: [18, 64], trader: [20, 64], fisher: [18, 62], farmer: [18, 64], worker: [18, 60] };

/** A seeded generator: rng("key")() → [0, 1). (FNV-1a seed, mulberry32 steps; the same as quests.js.) */
export function rng(str) {
  let a = 2166136261;
  for (let i = 0; i < str.length; i++) a = Math.imul(a ^ str.charCodeAt(i), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Weighted pick from [[item, weight], …]. */
export function weighted(r, pairs) {
  const tot = pairs.reduce((s, p) => s + p[1], 0);
  let x = r() * tot;
  for (const [it, w] of pairs) if ((x -= w) < 0) return it;
  return pairs[pairs.length - 1][0];
}
const pick = (r, a) => a[Math.floor(r() * a.length)];

/**
 * The persona of `key` (any stable string, e.g. `${scene}:${crowd slot}`) in province `abbr`.
 * N = npc.json. Returns {id, key, province, name, short, age, group: child|working|elderly, job, hometown, temperament,
 * speech, look (an integer seed for the character model's outfit and hair)} or null for an unknown province.
 */
export function makePersona(N, abbr, key) {
  const P = N?.provinces?.[abbr];
  if (!P) return null;
  const r = rng(`npc:${abbr}:${key}`);
  const job = weighted(r, Object.entries(P.jobs));
  const [a0, a1] = AGES[job];
  const age = a0 + Math.floor(r() * (a1 - a0 + 1));
  const south = P.region === "south";
  const sur = weighted(r, N.names.surnames.map(([n, s, p]) => [south ? s : n, p]));
  const given = pick(r, N.names.given);
  let middle = pick(r, N.names.middle);
  if (middle === given) middle = N.names.middle[(N.names.middle.indexOf(middle) + 1) % N.names.middle.length];
  return {
    id: `${abbr}:${key}`, key, province: abbr, name: `${sur} ${middle} ${given}`, short: given, age,
    group: job === "pupil" ? "child" : job === "retired" ? "elderly" : "working", job,
    hometown: weighted(r, P.formers), temperament: pick(r, TEMPERAMENTS), speech: pick(r, SPEECH), look: Math.floor(r() * 2 ** 31),
  };
}
