// The jump (Space) and whatever puts the feet off the ground: the mode calls move() on foot each frame; it answers the
// feet's height when the air (../air.js) moves the body.
import { t } from "../../../i18n.js";
import { register } from "../registry.js";
import { addKey, keyOf } from "../keys.js";
import * as A from "../air.js";
import { heightOf, kgOf } from "../social/weight.js";

addKey({ action: "jump", default: " ", label: () => t("Jump"), group: () => t("Move"), order: 6 });
try { localStorage.removeItem("vnciv-game-fun"); } catch { /* private mode */ } // (settings of a mode that is gone)

/** The feet's state off the ground: b the body, t the game time, peak the highest feet so far (regress 251 reads them). */
const leapOf = (S) => (S.leap ??= { b: A.body(S.px, S.py), t: 0, peak: 0, press: false });

/** The next frame jumps. On foot only; in the air E does nothing (mode.js: S.air). */
export function jump(S) {
  if (S.live?.car || S.cruise || S.inside) return;
  leapOf(S).press = true; S.kick();
}

register("feature", {
  id: "jump", order: 5,
  key: (S, k) => { if (k !== keyOf("jump") || S.live?.car || S.cruise) return; jump(S); return true; },
  /** On foot, after the walk's proposal s ([x, y, heading] or null): → the feet's height when the air moved the player. */
  move: (S, dt, s) => {
    const F = leapOf(S), W = S.world;
    let b = F.b;
    if (Math.hypot(b.x - S.px, b.y - S.py) > 3) b = F.b = A.body(S.px, S.py); // (moved by the mode: a travel leg, a car)
    else if (!b.air && b.z < 0.05) { b.x = S.px; b.y = S.py; } // (the mode walked it)
    F.t += dt; F.peak = Math.max(F.peak, b.z);
    const own = W.occupant?.(S.px, S.py, 0.4), was = b.air;
    const mine = A.step(b, { top: W.block.top, ground: W.surface, solidAt: (x, y, r, z) => W.solidAt(x, y, r, z, own, S.px, S.py) },
      { want: s ? [(s[0] - S.px) / dt, (s[1] - S.py) / dt] : [0, 0], go: ["f", "b", "l", "r"].some((k) => S.keys.has(k)), jump: F.press && !S.swim }, dt);
    F.press = false; if (!b.air && !was) F.met = false; else if (b.air) F.sink = -b.vz; // (m/s down)
    if (b.air || was) { const to = W.shove?.({ x: b.x, y: b.y, r: 0.3, z0: b.z, z1: b.z + 1.7 }, (x, y) => !W.block.built(x, y, 0.3), null); if (to && was && !F.met && F.sink > 4) { F.met = true; S.phys?.blow?.({ p: [b.x, b.y, W.surface(b.x, b.y) + b.z], J: 0.5 * kgOf(heightOf(S.livingData?.world?.player)) * F.sink ** 2, r: 0.7, by: "fall" }); } /* (from higher than a jump: whom or what it comes down on takes the blow) */ if (to) { b.x += to[0]; b.y += to[1]; } } // (beside what it comes down on: a parked vehicle, an animal, someone)
    if (b.air && b.z < 8 && b.z > W.block.top(b.x, b.y, 0.3, b.z)) { const q = W.beside?.(b.x, b.y, 0.3); if (q) { const n = Math.hypot(...q), k = Math.min(1, (6 * dt) / n), x = b.x + q[0] * k, y = b.y + q[1] * k; if (!W.block.built(x, y, 0.3)) { b.x = x; b.y = y; } } } // (over a thing: down at its side, not through it)
    const wl = b.air ? W.water?.(b.x, b.y) ?? null : null, feet = W.surface(b.x, b.y) + b.z;
    if (wl != null && feet <= wl) { // (into the water: under by his own fall, and the swim takes him from there: mode.js)
      S.vel[0] = b.vx; S.vel[1] = b.vy; S.px = b.x; S.py = b.y; S.fall = { x: b.x, y: b.y, z: feet, v: -b.vz }; Object.assign(b, { z: 0, vz: 0, air: false }); S.feetZ = 0; S.air = false; S.pose = null; return;
    }
    if (was && !b.air) { S.vel[0] = b.vx; S.vel[1] = b.vy; } // landed (on the ground or a roof): the walk goes on from the body's velocity
    S.feetZ = b.z; S.air = b.air; // (mode.js: no interaction prompt while off the ground)
    S.pose = A.poseOf(b, S.pose); // (the figure's clip in the air: mode.js → live.js figure)
    if (!mine) return;
    S.px = b.x; S.py = b.y;
    if (b.air && Math.hypot(b.vx, b.vy) > 0.5) S.ph = Math.atan2(b.vx, b.vy); else if (s) S.ph = s[2];
    S.fresh = false;
    return W.surface(S.px, S.py) + b.z;
  },
  exited: (S) => { S.leap = null; S.air = false; S.pose = null; S.feetZ = 0; },
});
