// When a two-wheeler goes from under its rider: the tyres give so much grip and no more, for turning and braking
// together (the friction circle), and a kerb taken at a shallow angle turns the front wheel away. No DOM, no three.js,
// no engine. Frame: x east, y north, h ccw from east.
const G = 9.81;

/** What the tyres of `st` {v, yawRate, prev: its speed a step ago} are asked for, as a share of what they give on a ground of friction mu. */
export const asked = (v, yaw, v0, dt, mu) => Math.hypot(v * yaw, Math.max(-12, Math.min(12, (v - v0) / dt))) / (mu * G);

/** Watches one ride. R: {slip_after, slip_speed, kerb_step, kerb_angle, kerb_speed} (data/game/physics.json `ride`).
 *  → step(st, dt, mu, high(x, y): the ground's height, wb: wheelbase) → "slip" | "kerb" | null; over: how long past the grip (s). */
export function watchRide(R) {
  const w = {
    over: 0, share: 0, v0: null,
    step(st, dt, mu, high, wb = 1.25) {
      const v = Math.abs(st.v), v0 = w.v0 ?? v; w.v0 = v;
      w.share = asked(v, st.yawRate || 0, v0, dt, mu);
      w.over = v > R.slip_speed && w.share > 1 ? w.over + dt * Math.min(2, w.share) : Math.max(0, w.over - 2 * dt);
      if (w.over > R.slip_after) return "slip";
      if (v < R.kerb_speed) return null;
      const c = Math.cos(st.h) * Math.sign(st.v), s = Math.sin(st.h) * Math.sign(st.v), x = st.x + c * wb * 0.5, y = st.y + s * wb * 0.5, z = high(x, y); // (the wheel in front)
      const rise = high(x + c * 0.3, y + s * 0.3) - z; if (rise < 0.02) return null;
      const e = 0.3, gx = high(x + e, y) - high(x - e, y), gy = high(x, y + e) - high(x, y - e), g = Math.hypot(gx, gy); // (across the kerb)
      return g > R.kerb_step && Math.abs(c * gx + s * gy) / g < Math.sin((R.kerb_angle * Math.PI) / 180) ? "kerb" : null;
    },
  };
  return w;
}
