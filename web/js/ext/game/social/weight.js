// What a body weighs and what a blow does to who carries it (pure): the one table for blows, blasts, vehicles and bodies
// that meet (docs/DAMAGE.md, People, Animals). A person is moved by the push (kg × m/s), so the measure is the change of
// their own speed; nothing but the body makes a difference, and nobody bleeds or keeps a harm.
export const TALL = 1.65; // m: who has no height of their own
/** kg of a person h m tall: grown ups by a body mass index of 22, children under 1.4 m of 16. */
export const kgOf = (h = TALL) => (h < 1.4 ? 16 : 22) * h * h;
/** Of anybody the game keeps (the player's or a passer-by's state). */
export const heightOf = (n) => n?.profile?.height || n?.height || TALL;
/** m/s of change that makes a person sway, stagger, fall, fly: by their height; the old lose their balance a little sooner. */
export const limitsOf = (h = TALL, old = false) => [0.4 * (h / 1.7), 1.4 * Math.sqrt(h / 1.7)].map((v) => v * (old ? 0.8 : 1)).concat(4);
/** 0 nothing, 1 sways, 2 staggers a step or two, 3 falls and gets up, 4 is thrown, lies stunned and limps a while. */
export function stepOf(dv, h = TALL, old = false) { const [a, b, c] = limitsOf(h, old); return dv < a * 0.4 ? 0 : dv < a ? 1 : dv < b ? 2 : dv <= c ? 3 : 4; }
/** ms on the ground before getting up. */
export const downMs = (step, dv) => (step < 4 ? 1300 : Math.min(6000, 4000 + (dv - 4) * 300));
export const LIMP_MS = 10000;

const BEASTS = [[/buffalo|trau/, 450], [/cow|bo_|cattle|horse|ngua/, 300], [/pig|lon|goat/, 90], [/dog|cho/, 15], [/cat|meo|goose|heron/, 4], [/chicken|ga_|duck|vit/, 2]];
/** kg of an animal by its name in the catalog, else by its length in m (× length³). */
export const beastKg = (id, L = 1) => BEASTS.find(([re]) => re.test(id || ""))?.[1] ?? Math.max(1, 25 * L ** 3);
