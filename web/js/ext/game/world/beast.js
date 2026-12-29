// What a blow does to an animal (pure; docs/DAMAGE.md, Animals): by the change of its own speed like a person, four legs
// hold twice as much. Below its hold it only bolts; over it, it is thrown, lies stunned, gets up and runs off unhurt.
import { downMs, stepOf } from "../social/weight.js";

const RISE = 0.9, G = 9.8, MU = 0.6; // s to its feet; sliding on its side

/** A body of M kg going (vx, vy) meets an animal of kg going (ax, ay), side: -1 | 1 (the side of its middle it was met on). By
 *  momentum alone, hardly any bounce: → {vx, vy, vz: what the animal has after, k: the share of its speed the striker keeps, rel: m/s
 *  they met at}. Lifted (a bumper gets under it) only as far as it is the lighter one: what weighs more than the striker keeps to the ground. */
export function shoved(vx, vy, M, kg, side = 1, ax = 0, ay = 0) {
  const v = Math.hypot(vx, vy), ux = vx / v, uy = vy / v, a = ax * ux + ay * uy, rel = Math.max(0, v - a), e = rel > 1.5 ? 0.05 : 0, mine = ((1 + e) * kg * rel) / (M + kg), its = ((1 + e) * M * rel) / (M + kg);
  const w = side * Math.min(1.5, its * 0.15), f = a + its;
  return { vx: ux * f - uy * w, vy: uy * f + ux * w, vz: Math.min(2.8, its * 0.2) * Math.max(0, 1 - kg / M), k: (v - mine) / v, rel };
}
/** → {step 0..4, fall: null | {vx, vy, vz, z, t, down: s it lies, roll 0..1, side: ±1 it falls over to}} for an animal facing h that is given (vx, vy, vz). */
export function strikeBeast({ h = 0, four = true, fall = null }, vx, vy, vz = 0) {
  const dv = Math.hypot(vx - (fall?.vx || 0), vy - (fall?.vy || 0)), step = stepOf(dv / (four ? 2 : 1));
  if (step < 3 && !fall) return { step, fall: null };
  const down = Math.max(fall ? fall.down - fall.t : 0, downMs(Math.max(3, step), dv) / 1000);
  return { step, fall: { vx, vy, vz: Math.max(vz, fall?.vz || 0), z: fall?.z || 0, t: 0, down, roll: fall?.roll || 0, side: fall?.side || (Math.sin(h) * vx - Math.cos(h) * vy >= 0 ? 1 : -1) } };
}
/** Out of the way of a vehicle b {x, y, h, L, W} for a small animal a {x, y, h, L, W}: out to b's nearer side, then to the other: [[dx, dy], …]. */
export function asides(b, a) {
  const c = Math.cos(b.h), s = Math.sin(b.h), l = -(a.x - b.x) * s + (a.y - b.y) * c, t = (a.h || 0) - b.h, half = (b.W + Math.abs(a.L * Math.sin(t)) + Math.abs(a.W * Math.cos(t))) / 2 + 0.03, k = l < 0 ? -1 : 1;
  return [k * half - l, -k * half - l].map((d) => [-s * d, c * d]);
}
/** One step of a thrown animal at q [x, y] (moved); can(x, y): there is room; tip: s it takes to go over (a big one stumbles longer). → true while it is not on its feet yet. */
export function stepBeast(f, q, dt, can, tip = 0.3) {
  f.t += dt; const v = Math.hypot(f.vx, f.vy);
  if (v > 0) { const x = q[0] + f.vx * dt, y = q[1] + f.vy * dt; if (can(x, y)) { q[0] = x; q[1] = y; } else if (can(x, q[1])) { q[0] = x; f.vy = 0; } else if (can(q[0], y)) { q[1] = y; f.vx = 0; } else f.vx = f.vy = 0; }
  f.z += f.vz * dt; f.vz -= G * dt; if (f.z <= 0) { f.z = 0; f.vz = 0; const k = v ? Math.max(0, v - MU * G * dt) / v : 0; f.vx *= k; f.vy *= k; }
  if (Math.hypot(f.vx, f.vy) > 0.1 || f.roll < 1 && f.t < f.down) f.t = Math.min(f.t, Math.max(0, f.down - 0.8)); // (it does not get up while it slides)
  f.roll = f.t < f.down ? Math.min(1, f.roll + dt / tip) : Math.max(0, 1 - (f.t - f.down) / RISE);
  return f.t < f.down + RISE;
}
