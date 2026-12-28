// A wheel after a blow: flat tyre and bent rim as functions of place, so every vehicle keeps the one wheel mesh it shares
// (no second model, no morph targets in the file). The wheel's own frame: x its axle, r = its radius and rim = that of
// its rim (the wheel node's extras). Pure; `wheelShape` is the same for a shader.

/** A tyre with `flat` (0 whole .. 1 empty) of its air: what lies under the rim is pressed to the ground and bulges sideways.
 *  (dy, dz): the way down in the wheel's frame, a unit vector (it turns against the wheel). Moves p = [x, y, z] in place. */
export function flatTyre(p, { r, rim }, flat, dy, dz) {
  const down = p[1] * dy + p[2] * dz, ground = r - (r - rim) * 0.72 * flat, over = down - ground;
  if (over <= 0 || Math.hypot(p[1], p[2]) < rim * 0.98) return p;
  p[1] -= dy * over; p[2] -= dz * over; p[0] *= 1 + 0.5 * flat * Math.min(1, (r - down + 0.02) / (r - rim));
  return p;
}
/** How much lower the axle stands on it, m. */
export const flatDrop = ({ r, rim }, flat) => (r - rim) * 0.72 * flat;

/** A rim bent by `bent` (0 .. 1): it wobbles sideways like a potato crisp and has a dent at angle `at` (radians, from +z to +y). */
export function bentRim(p, { r }, bent, at = 0) {
  const d = Math.hypot(p[1], p[2]), k = (d / r) ** 2, a = Math.atan2(p[1], p[2]) - at, near = Math.max(0, Math.cos(a)) ** 6, f = 1 - 0.16 * bent * k * near;
  p[0] += Math.cos(2 * a) * 0.13 * r * bent * k; p[1] *= f; p[2] *= f;
  return p;
}

/** The same two for a vertex shader: `transformed = wheelShape(transformed)`; uWheel (r, rim, flat, bent), uDown (dy, dz, at). */
export const wheelShape = `uniform vec4 uWheel; uniform vec3 uDown;
vec3 wheelShape(vec3 p) {
  float r = uWheel.x, rim = uWheel.y, d = length(p.yz), k = (d / r) * (d / r), a = atan(p.y, p.z) - uDown.z;
  p.x += cos(2.0 * a) * 0.13 * r * uWheel.w * k; p.yz *= 1.0 - 0.16 * uWheel.w * k * pow(max(0.0, cos(a)), 6.0);
  float down = dot(p.yz, uDown.xy), over = down - (r - (r - rim) * 0.72 * uWheel.z);
  if (over > 0.0 && length(p.yz) >= rim * 0.98) { p.yz -= uDown.xy * over; p.x *= 1.0 + 0.5 * uWheel.z * min(1.0, (r - down + 0.02) / (r - rim)); }
  return p;
}`;
