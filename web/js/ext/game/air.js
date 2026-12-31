// Off the ground on foot: the jump, the fall, the landing, and standing on roofs. step() is pure physics over the world's
// queries (node-tested in air.test.mjs); features/jump.js feeds it the key and the walk. Heights z are metres above the
// ground under the player; a roof (world.js block.top) is a floor, a wall above the feet is solid (world.js solidAt):
// never through a solid.
export const G = 22.2; // m/s²: a 1.0 m apex after 0.3 s, 0.6 s in the air
export const V_JUMP = Math.sqrt(2 * G * 1.0);
export const AIR_DRAG = 0.83; // s: in the air with no walk input the speed across the ground eases to 0 with this time constant
const R = 0.4, SUB = 0.25, STEP = 0.35; // the body's radius; the longest move between two collision tests; what a foot steps up onto (m)

/** The figure's clip for a body's state (tools/blender/chars.py's air clips), or null for the walk's gait. prev: the last
 *  frame's clip, a hysteresis: falling it rises again only on a real launch (vz > V_RISE), never by a small change. */
export const V_RISE = 4;
export const poseOf = (b, prev = null) => (!b.air ? null : b.vz > (prev === "fall" ? V_RISE : -2) ? "jump" : "fall");

/** A body at (x, y) on the ground. */
export const body = (x, y) => ({ x, y, z: 0, vz: 0, vx: 0, vy: 0, air: false });

/** Move (x, y) by (dx, dy) at height z in steps of ≤ SUB m, sliding along what is solid there. */
export function moveXY(b, dx, dy, solidAt) {
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / SUB));
  for (let i = 0; i < n; i++) {
    const x1 = b.x + dx / n, y1 = b.y + dy / n;
    if (!solidAt(x1, y1, R, b.z)) { b.x = x1; b.y = y1; continue; }
    if (!solidAt(x1, b.y, R, b.z)) { b.x = x1; b.vy = 0; } else if (!solidAt(b.x, y1, R, b.z)) { b.y = y1; b.vx = 0; } else { b.vx = b.vy = 0; break; }
  }
}

/**
 * One frame. b: body(); env: {top(x, y, r), solidAt(x, y, r, z), ground(x, y)? (m)}; inp: {want: [vx, vy] (the walk's velocity, m/s), go
 * (whether a walk key or the stick is held; default true), jump (the key went down)}. Mutates b; → true when the body is
 * the air's to move (off the ground, on a roof), false when the walk on the ground is the mode's own.
 */
export function step(b, env, { want = [0, 0], go = true, jump = false }, dt) {
  if (!b.air) {
    if (jump) { b.air = true; b.vz = V_JUMP; [b.vx, b.vy] = want; }
    else if (b.z < 0.05) { const f = env.top(b.x, b.y, R, b.z); b.z = f <= STEP ? f : 0; return b.z >= 0.05; } // on the ground: the mode's own walk, up onto a low sill
    else { // on a roof: walk, step up ≤ 0.5 m, off the edge falls
      const x = b.x, y = b.y; moveXY(b, want[0] * dt, want[1] * dt, env.solidAt);
      const f = env.top(b.x, b.y, R, b.z);
      if (f >= b.z - 0.05 - Math.hypot(b.x - x, b.y - y)) /* (a tiled roof goes down under his feet: 45° at most) */ { b.z = f; return true; }
      b.air = true; b.vz = 0; [b.vx, b.vy] = want;
    }
  }
  // ballistic; the walk steers (~0.3 s to its velocity; faster than the walk along it, the speed is kept and only turned;
  // no walk input: a slow drag to a stop, the walk's own velocity still easing down is no input)
  const m = Math.hypot(want[0], want[1]), steer = go && m > 0.1, k = steer ? Math.min(1, dt * 3) : 1 - Math.exp(-dt / AIR_DRAG), v = Math.hypot(b.vx, b.vy), f = steer ? (v > m ? v / m : 1) : 0;
  b.vx += (want[0] * f - b.vx) * k; b.vy += (want[1] * f - b.vy) * k;
  const g0 = env.ground?.(b.x, b.y); moveXY(b, b.vx * dt, b.vy * dt, env.solidAt);
  if (g0 != null) b.z += g0 - env.ground(b.x, b.y); // (off a quay the ground goes away under him, he does not go down with it)
  b.z += b.vz * dt - 0.5 * G * dt * dt; b.vz -= G * dt; // (exact under constant gravity: the apex at any frame rate)
  const top = env.top(b.x, b.y, R, b.z);
  if (b.z <= top) Object.assign(b, { z: top, vz: 0, air: false });
  return true;
}
