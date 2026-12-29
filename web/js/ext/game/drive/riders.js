// Who rides the two-wheelers of the traffic and in what: the walkers' own figures (people/faces.js STREET), one of a kind among those near, by
// weight and by chance. The shirt's colour is the traffic's own (street/mix.js agentPaint), so that far and near it is the same rider.
// ponytail: how often each is seen is judged by eye, not counted (colours, garments, helmets, the shares of masks: 45 % of riders, 13 % of walkers); count riders in street photos when there is a detector for it.

/** [older figure, weight]: each another person with another garment and hair. */
export const RIDERS = [["sunjacket_f", 14], ["rider", 12], ["man", 10], ["woman", 9], ["office", 9], ["office_f", 8], ["shorts_m", 8], ["univ_student", 7], ["mechanic", 6], ["pyjama_f", 4], ["worker", 3], ["artist_photographer", 3], ["vendor", 3],
  ["athlete_jogger", 2], ["tour_guide", 2], ["cyclo_driver", 2], ["taxi_driver", 2], ["aodai", 2], ["elder_m", 1], ["businessman", 1], ["elder_f", 1]];
export const COURIERS = ["rider", "man", "univ_student", "sunjacket_f", "mechanic", "shorts_m", "woman"]; // (in the firm's colour)
const LEGS = ["#22242a", "#22242a", "#2b3648", "#2b3648", "#3a4c68", "#4d6283", "#55585c", "#8b8069", "#5a4c40"]; // black, dark and faded denim, grey, khaki, brown
/* (the day's light lifts them: deep here, plain there) */ const SHELL = ["#1f2023", "#1f2023", "#1f2023", "#1f2023", "#1f2023", "#e9e8e3", "#e9e8e3", "#e9e8e3", "#e9e8e3", "#55595f", "#55595f", "#55595f", "#26344f", "#26344f", "#26344f", "#8b8f94", "#8b8f94", "#5e1a1d", "#5e1a1d", "#8a5f69", "#2f5273", "#80662a", "#4a3a2e", "#2b4639"];
const h = (id, k) => { let x = Math.imul((id | 0) + 0x9e37 * (k + 1), 0x9e3779b1); x = Math.imul(x ^ (x >>> 15), 0x85ebca6b); return (x ^ (x >>> 13)) >>> 0; };

/** The figure of agent id: the first of its own row of chances that nobody in `taken` has. */
export function riderFor(id, courier = false, taken = null) {
  const all = courier ? COURIERS.map((c) => [c, 1]) : RIDERS, sum = all.reduce((s, [, w]) => s + w, 0); let first = null;
  for (let k = 0; k < 60; k++) { let r = h(id, k) % sum; const c = all.find(([, w]) => (r -= w) < 0)[0]; first ??= c; if (!taken?.has(c)) return c; }
  return RIDERS.find(([c]) => !taken.has(c))?.[0] || first;
}
/** Whether somebody sits behind the rider of agent id: on about a third of the motorbikes (by eye as well). */
export const twoUp = (id) => h(id, 106) % 3 === 0;
/** Whether a child sits between the two (one pair in six, by eye; two and a child under 12 are allowed, Law 36/2024 Article 33), helmet on. */
export const withChild = (id) => twoUp(id) && h(id, 107) % 6 === 0;
/** Whether the one behind is a child alone, on the way to or from school (one pair in eight, by eye). */
export const pupilOf = (id) => twoUp(id) && !withChild(id) && h(id, 108) % 8 === 0;
/** Getting on, el s after they set out from {x, y}: a step to the saddle's side, the leg over, down on it. to: live.js rideOn's {x, y, h, on}. → {x, y, z, yaw, speed, swing (0–1: the leg), clip: once they sit, done}. */
export function boardAt(from, to, el) {
  const V = 1.3, OVER = 0.65, d = Math.hypot(to.x - from.x, to.y - from.y), T = d / V, h = to.h + Math.PI / 2, k = Math.min(1, el / (T || 1));
  if (el < T) return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, z: 0, yaw: d > 0.15 ? Math.atan2(to.y - from.y, to.x - from.x) + Math.PI / 2 : h, speed: V, swing: 0, clip: null, done: false };
  const p = Math.min(1, (el - T) / OVER), q = Math.max(0, (p - 0.18) / 0.82), e = q * q * (3 - 2 * q), sit = Math.min(1, Math.max(0, (el - T - OVER) / 0.25));
  return { x: to.x + (to.on.x - to.x) * e, y: to.y + (to.on.y - to.y) * e, z: to.on.z * sit, yaw: h, speed: 0, swing: p < 1 ? Math.max(0.01, p) : 0, clip: p < 1 ? null : to.on.clip, done: sit === 1 };
}
/** What else agent id wears: { legs, hat, hatCol }; helmet: the firm's colour. A helmet's colour has nothing to do with the shirt's. */
export const wearFor = (id, helmet = null) => ({ legs: LEGS[h(id, 101) % LEGS.length], hat: h(id, 102) % 4 ? "hat_helmet" : "hat_helmet_34", hatCol: helmet || SHELL[h(id, 103) % SHELL.length] });
/** The mask agent or walker id wears, or null: [colour, 1 pleated paper | 0 cloth]. share: of a hundred riders about forty-five (dust and sun). */
const MASKS = [["#a9cbdc", 1], ["#a9cbdc", 1], ["#a9cbdc", 1], ["#ecebe7", 1], ["#ecebe7", 1], ["#2b2d31", 1], ["#26282c", 0], ["#26282c", 0], ["#8d9095", 0], ["#33405c", 0], ["#66756b", 0], ["#c9a0a2", 0], ["#5f7f8f", 0], ["#d9d3c7", 0]];
export const maskFor = (id, share = 0.45) => (h(id, 104) % 1000 < share * 1000 ? MASKS[h(id, 105) % MASKS.length] : null);
