// The superhero's flight (features/superhero.js): pure steps over the world's queries, node-tested in fly.test.mjs. Nobody
// falls by letting go: with no key held the body drifts out and hovers at its height. Never through a solid at any speed.
// Heights: alt over the map's zero, z over the ground under the body (alt - env.surface).
const R = 0.4, SUB = 0.25; // the body's radius; the longest move between two collision tests (m)
/** By strength level: m/s glide and boost (owner's table 2026-12-25). */
export const LEVELS = [[15, 30], [20, 50], [25, 80]];
export const TOP = 300; // m over the ground, as high as one flies
export const SLAM = 8; // m/s into a wall: from here on it is a blow, below a touch
const EASE = { go: 0.28, boost: 0.45, stop: 0.55 }, HELP = 0.6; // s: to the wanted speed; how far ahead a glide turns along a wall
const ROLL = 0.26; // rad (15 degrees): the most the view rolls

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** A body taking off at (x, y), alt m; yaw: its heading (0 north, clockwise). */
export const flyer = (x, y, alt, yaw = 0, vx = 0, vy = 0, vz = 0) => ({ x, y, alt, vx, vy, vz, yaw, lean: 0, bank: 0, sway: 0, fast: 0, brake: 0, roll: 0, t: 0, landing: false, dive: 0, fell: 0, slam: 0 });

/** One frame. env {surface(x, y), top(x, y, r, z) (the roof over the ground there; in a broken wall's room, for feet z over the ground, its floor), solidAt(x, y, r, z), wall(x, y, r)}; inp {f, r, up (each
 *  -1..1), boost, yaw, look (the view's elevation, rad, + up), glide, fast (m/s)}. Mutates b (slam: m/s it ran into a wall with,
 *  this frame) → "landed" when it touched down after b.landing, else null. */
export function step(b, env, inp, dt) {
  if (!(dt > 0)) return null;
  const { f = 0, r = 0, up = 0, boost = false, yaw = 0, look = 0, glide = LEVELS[0][0], fast = LEVELS[0][1] } = inp, sy = Math.sin(yaw), cy = Math.cos(yaw), g0 = env.surface(b.x, b.y);
  b.slam = 0; b.t += dt; if (b.dive) b.landing = true; else if (up > 0 || boost) b.landing = false; // (dive, m/s: straight down to stamp, nothing calls it off)
  let wx, wy, wz, n; const go = !!(f || r || up || boost);
  if (boost) { const a = f || r ? f : 1, c = Math.cos(look); wx = sy * c * a + cy * r; wy = cy * c * a - sy * r; wz = Math.sin(look) * a + up * 0.6; n = fast / Math.max(1e-6, Math.hypot(wx, wy, wz)); wx *= n; wy *= n; wz *= n; }
  else { wx = sy * f + cy * r; wy = cy * f - sy * r; n = glide / Math.max(1, Math.hypot(wx, wy)); wx *= n; wy *= n; wz = up * glide * 0.6; }
  if (b.landing) { const z = b.alt - g0 - env.top(b.x, b.y, R, b.alt - g0); wx *= 0.4; wy *= 0.4; wz = -clamp(Math.sqrt(40 * Math.max(0, z)), 1.5, 22); if (b.dive) { wx = wy = 0; wz = -b.dive; } }
  const k = 1 - Math.exp(-dt / (b.landing ? 0.12 : !go ? EASE.stop : boost ? EASE.boost : EASE.go));
  b.vx += (wx - b.vx) * k; b.vy += (wy - b.vy) * k; b.vz += (wz - b.vz) * k;
  // a glide turns along the wall it comes to, a little at a time; a boost does not: it hits
  const z0 = b.alt - g0, sp = Math.hypot(b.vx, b.vy);
  if (!boost && sp > 2) {
    const w = env.wall?.(b.x, b.y, R + sp * HELP), vn = w && w.h > z0 + 0.5 ? b.vx * w.nx + b.vy * w.ny : 0;
    const q = (w?.d + R) / (-vn || 1); // (s until he is in it; where nothing is solid there the wall has a hole, and he goes in)
    if (vn < -0.1 && env.solidAt(b.x + b.vx * q, b.y + b.vy * q, R, z0)) { const s = clamp(1 - (w.d - R - 0.3) / (-vn * HELP), 0, 1); if (s > 0) { const tx = b.vx - w.nx * vn, ty = b.vy - w.ny * vn, tm = Math.hypot(tx, ty), keep = tm > 0.35 * sp ? Math.sqrt(Math.max(tm * tm, sp * sp - (vn * (1 - s)) ** 2)) / tm : 1; b.vx = tx * keep + w.nx * vn * (1 - s); b.vy = ty * keep + w.ny * vn * (1 - s); } }
  }
  const m = Math.max(1, Math.ceil(Math.hypot(b.vx, b.vy, b.vz) * dt / SUB));
  for (let i = 0; i < m; i++) {
    const h = dt / m; let x1 = b.x + b.vx * h, y1 = b.y + b.vy * h; const free = (x, y) => !env.solidAt(x, y, R, b.alt - env.surface(x, y));
    if (!free(x1, y1)) {
      const w = env.wall?.(x1, y1, R + 0.3) || env.wall?.(b.x, b.y, R + 0.6), v0 = Math.hypot(b.vx, b.vy); let ok = false;
      if (w) { const vn = b.vx * w.nx + b.vy * w.ny; if (vn < 0) { b.slam = Math.max(b.slam, -vn); b.vx -= vn * w.nx; b.vy -= vn * w.ny; } x1 = b.x + b.vx * h; y1 = b.y + b.vy * h; ok = free(x1, y1); }
      if (!ok) { b.slam = Math.max(b.slam, w ? 0 : v0); if (free(x1, b.y)) { y1 = b.y; b.vy = 0; } else if (free(b.x, y1)) { x1 = b.x; b.vx = 0; } else { x1 = b.x; y1 = b.y; b.vx = b.vy = 0; } }
    }
    b.x = x1; b.y = y1; { const z = b.alt + b.vz * h - env.surface(x1, y1); if (b.vz > 0 && env.top(x1, y1, R, z + 0.7) > z + 0.9) b.vz = 0; } b.alt += b.vz * h; // (a room's ceiling: the view has to fit under it too)
    const g = env.surface(b.x, b.y), floor = g + env.top(b.x, b.y, R, b.alt - g); if (b.alt > g + TOP) { b.alt = g + TOP; b.vz = Math.min(0, b.vz); }
    if (b.alt <= floor + 0.03) { b.fell = Math.max(0, -b.vz); b.alt = floor + 0.03; b.vz = Math.max(0, b.vz); if (b.landing) { b.alt = floor; return "landed"; } }
  }
  // how it lies in the air: along its way when fast, upright when it hovers, into the turn
  const hv = Math.hypot(b.vx, b.vy), v = Math.hypot(hv, b.vz), to = hv > 1.5 ? Math.atan2(b.vx, b.vy) : yaw, d = wrap(to - b.yaw), turn = d * (1 - Math.exp(-dt / 0.22)); b.yaw = wrap(b.yaw + turn);
  b.fast += ((boost && !b.landing ? 1 : 0) - b.fast) * (1 - Math.exp(-dt / 0.3)); b.brake += ((!go && !b.landing ? clamp((v - 1.5) / 7, 0, 1) : 0) - b.brake) * (1 - Math.exp(-dt / 0.22)); // (how much he lies in the boost; how hard he checks himself: he sits back in the air, no longer flat)
  const s = clamp(v / glide, 0, 1), flat = s * s * (3 - 2 * s) * (boost ? 1 : hv / (v || 1)), lean = b.landing ? 0 : -0.24 * b.brake + (1 - b.brake) * flat * (Math.PI / 2 - Math.max(boost ? -1.2 : -0.3, Math.atan2(b.vz, hv || 1e-6))) * (0.68 + 0.2 * b.fast);
  b.lean += (lean - b.lean) * (1 - Math.exp(-dt / 0.25)); b.bank += (clamp((turn / dt) * v * 0.045, -0.9, 0.9) - b.bank) * (1 - Math.exp(-dt / 0.2)); b.sway += (b.bank - b.sway) * (1 - Math.exp(-dt / 0.35));
  b.roll = clamp(b.bank * 0.35, -ROLL, ROLL); return null;
}
/** The slight bob of who hovers (m, for the picture only). */
export const bob = (b) => Math.sin(b.t * 2.2) * 0.07 * Math.max(0, 1 - Math.hypot(b.vx, b.vy, b.vz) / 4);
