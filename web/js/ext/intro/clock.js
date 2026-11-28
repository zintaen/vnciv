// The intro's simulated clock (pure; tested by clock.test.mjs in node).
const H = 36e5;

/** The simulated clock: from dusk (lights coming on) to now. → [A (dusk), B (night), C (night, held), now]. */
export function sweep(now) {
  const vn = (now + 7 * H) % (24 * H); // Vietnam time of day
  let A = now - ((vn - 17.5 * H + 24 * H) % (24 * H)); // the last 17:30 in Vietnam
  if (now - A <= 3 * H) A = now - 3 * H; // early evening: start 3 h back, still in daylight
  return [A, A + 2.5 * H, A + 3 * H, now];
}
export const sm = (p) => p * p * (3 - 2 * p);
/** Simulated time at intro progress p (0..1): dusk falls over the first 55%, the night holds, then on to now. */
export function simAt(p, [A, B, C, N]) {
  if (p < 0.55) return A + (B - A) * sm(p / 0.55);
  if (p < 0.75) return B + (C - B) * ((p - 0.55) / 0.2);
  return C + (N - C) * sm((p - 0.75) / 0.25);
}

