// A car's doors when somebody gets in or out (pure: no DOM, no three.js): how far a door opens where the car stands,
// which door is taken, and where one stands and steps. Nothing may be in the way of the leaf or of the person:
// else it opens less, and where that is too little to get through, the next door is tried.
// A vehicle: {x, y, h} on the map; its own frame: x to its left, z forward, metres. A door (chars.js `doors`): {key, x, z: its
// hinge, len: how far it reaches behind the hinge (below 0: before it), a: the angle it opens to} or, sliding, {slide: [x, z], way: m}.

/** Where a place of the vehicle is on the map. */
export const spot = (v, x, z) => [v.x + Math.cos(v.h) * z - Math.sin(v.h) * x, v.y + Math.sin(v.h) * z + Math.cos(v.h) * x];

/** A place on the leaf: the share q of its length, the door open by the share s. */
export function leaf(d, s, q) {
  if (d.slide) return [d.x + d.slide[0] * d.way * s, d.z + d.slide[1] * d.way * s - d.len * q];
  return [d.x - d.len * q * Math.sin(d.a * s), d.z - d.len * q * Math.cos(d.a * s)];
}

/** The passers-by [{x, y, r}] as something in the way: with a pace's room (0.3 m), they walk on while it swings. */
export const onFolk = (folk) => (x, y, r) => folk.some((b) => Math.hypot(b.x - x, b.y - y) < b.r + r + 0.3);

/** How far it opens there, 0 to 1. hit(x, y, r) → truthy: something is there. */
export function opens(v, d, hit, steps = 8) {
  for (let i = 1; i <= steps; i++) for (const q of [0.5, 0.75, 1]) if (hit(...spot(v, ...leaf(d, i / steps, q)), 0.05)) return (i - 1) / steps;
  return 1;
}

/** The way in by a hinged door open by the share s, for somebody k tall (1: a woman), to the hips' seat S; the vehicle's frame with x outwards on that side → {gap: [x, z] where they stand between
 *  the body and the leaf, cross: the z the hips go in at, least: the share below which nobody gets through}. d.thick: the leaf's inner side at the window's top, d.low: under the window (m in from the hinge). */
export function way(d, S, s = 1, k = 1) {
  const a = Math.abs(d.a) * s, n = Math.max(0.05, Math.sin(a)), x = Math.abs(d.x) + 0.27 * k, hips = d.low + 0.2 * k, inside = (deep, dx = 0) => d.z - (deep + dx * Math.cos(a)) / n; // (how far ahead something that deep may stand, dx out from the body)
  return { gap: [x, Math.min(S[2] - 0.05, inside(d.thick + 0.23 * k, 0.27 * k))], cross: Math.min(S[2] - 0.05, inside(hips)), least: Math.asin(Math.min(1, hips / Math.max(0.01, d.len - PILLAR))) / Math.abs(d.a) };
}
const PILLAR = 0.28; // from the shut leaf's rear edge to the hips that pass the pillar there: its trim and half their width

const ORDER = ["door_fl", "door_f", "door_fr", "door_rl", "door_rr", "door_m"]; // (the driver's; the front one of a bus; across; behind)
const BODY = 0.24, THROUGH = 0.55; // half a person's width with the arms down (m); the least a door must open to get through

/** The door somebody takes to get in or out → {key, share, side: 1 left, -1 right, stand, step: [x, y] on the map}, or null (none opens far enough).
 *  stand: beside the car, clear of the leaf; step: in the opening, on the way to the seat. */
export function doorFor(v, doors, hit) {
  for (const key of ORDER) {
    const d = doors.find((q) => q.key === key); if (!d) continue;
    const side = Math.sign(d.x) || 1, back = Math.sign(d.len) || 1, share = opens(v, d, hit); if (share < THROUGH) continue;
    const stand = spot(v, d.x + side * 0.36, d.z - d.len - back * (d.slide ? 0 : 0.22)), step = spot(v, d.x + side * (d.slide ? 0.3 : 0.1 + 0.18 * share), d.z - d.len * 0.58);
    if (!hit(...stand, BODY) && !hit(...step, BODY - 0.06)) return { key, share, side, stand, step };
  }
  return null;
}
