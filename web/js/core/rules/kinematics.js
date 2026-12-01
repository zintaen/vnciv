// core/rules/kinematics.js: movers keep to their archetype's speeds and to physics between two samples.
// core/rules.js collects every family's per-entity RULES (by their order) into its one RULES list.
import { archetype } from "../entities.js";
import { out } from "./contact.js";
export const A_MAX = 9.5; // m/s²: the hardest braking or launch a road vehicle manages (~0.95 g; the sim's IDM floors at −9)
export const STEP_EPS = 0.3; // m: what a sample may move past v·dt (rounding, a lane change's sideways part)
/** No faster than the archetype's motion.speed_mps (e.speed: m/s, measured by the probe; 1% slack). */
export function speedOk(e) {
  const m = archetype(e.id)?.motion?.speed_mps?.[1];
  return m && e.speed > m * 1.01 + 0.05 ? out("speedOk", e, e.speed - m) : null;
}
export const RULES = [[65, speedOk]];
/** One mover between two samples p, q {x, y (m), v (m/s)} dt s apart: a jump (moved farther than its speed allows: a
 *  teleport) or a speed change no vehicle manages (|Δv| / dt > aMax: a stop from speed in one step). → null | {why, by} */
export function motionOk(p, q, dt, aMax = A_MAX, eps = STEP_EPS) {
  const d = Math.hypot(q.x - p.x, q.y - p.y), lim = Math.max(p.v, q.v) * dt + eps;
  if (d > lim) return { why: "jump", by: +(d - lim).toFixed(2) };
  const a = Math.abs(q.v - p.v) / dt;
  return a > aMax ? { why: q.v < p.v ? "brake" : "launch", by: +a.toFixed(1) } : null;
}
