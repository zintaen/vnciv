// The hero's blows (features/superhero.js): how much energy a punch, a kick or a stamp carries, and the one place where they are dealt.
// What it does to things, plants and people is the physics' (physics/blow.js).
const lerp = (a, b, k) => a + (b - a) * k;
/** kind "punch" | "kick" | "stamp", c: how far charged (0..1), v: the speed of who strikes (m/s) → {J (joules), r: m it reaches}. A kick is a quarter stronger than a punch. */
export function power(kind, c = 0, v = 0) {
  if (kind === "stamp") { const k = Math.min(1, Math.max(c, (v - 10) / 50)); return { J: lerp(1e5, 6e5, k), r: lerp(3.5, 9, k) }; }
  if (kind === "ram") return { J: Math.min(6e5, 300 * v * v), r: 1.6 };
  return { J: lerp(12e3, 9e5, c * c) * (kind === "kick" ? 1.25 : 1), r: lerp(1.6, 6, c) };
}
/** Deals a blow {p: [x, y, z over the sea], dir: unit [east, north, up] or null (to all sides), J, r}. → the things struck; null: it is kept (heritage), the blow bounces off. */
export const blow = (S, o) => (S.phys?.ready ? S.phys.blow({ ...o, by: "hero" }) : []);
