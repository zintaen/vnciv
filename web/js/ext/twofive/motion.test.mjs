// node web/js/ext/twofive/motion.test.mjs: the 2D map's movers (pure parts) face where they go. Each is sampled over
// time, its velocity taken by finite differences and compared with the heading it hands the sticker / model; the
// figures placed inline by the layers (people, markets, regions, hexlife) are checked in the browser by
// tools/regress.py "motion2d" (web/dev/motion.js).
import assert from "node:assert/strict";
import { polyline, moverAt, P } from "../street/geom.js";
import { bargeAt, shipAt, fishAt, fishPath } from "../flows/model.js";
import { grazeState, grazeWalk, pingPong } from "../people/plan.js";
import { stroll, strolling } from "../../core/util.js";

const TOL = 20; // degrees
let n = 0, worst = 0;
function check(name, at, T = 400, dt = 0.05) { // at(t) → [x, y, hx, hy]
  for (let t = 0; t < T; t += 0.37) {
    const a = at(t), b = at(t + dt), vx = b[0] - a[0], vy = b[1] - a[1], v = Math.hypot(vx, vy) / dt;
    if (v < 0.1) continue; // (all but still: under a css px in 4 s at the zooms these show, R = 25 units ≈ 60 px)
    const h = at(t + dt / 2), hl = Math.hypot(h[2], h[3]);
    if (!hl) continue;
    if (Math.abs(Math.atan2(a[3], a[2]) - Math.atan2(b[3], b[2])) > 0.05) continue; // (a corner or a U-turn inside the step)
    const ang = (Math.acos(Math.max(-1, Math.min(1, (h[2] * vx + h[3] * vy) / (hl * Math.hypot(vx, vy))))) * 180) / Math.PI;
    worst = Math.max(worst, ang); n++;
    assert.ok(ang <= TOL, `${name}: heading ${ang.toFixed(1)}° off its way at t ${t.toFixed(2)}`);
  }
}
const pl = polyline([0, 0, 40, 5, 70, 40, 90, 42, 130, 10]);
// (keeping right is a sideways offset along each piece: at a sharp bend it hops by up to the offset, a fraction of a
// px on the map; checked on the centre line. ponytail: an offset polyline per lane if bends ever show it)
check("street traffic (moverAt, both ways)", (t) => { moverAt(pl, 0.3, 6, t, 0, 25); return [P.x, P.y, P.dx, P.dy]; });
check("barge (bargeAt)", (t) => { bargeAt({ pl, T: 40, phase: 0.2 }, t, 25); return [P.x, P.y, P.dx, P.dy]; });
for (const dir of [1, -1]) check(`coastal ship dir ${dir} (shipAt)`, (t) => { const o = { phase: 0.1, speed: 1, dir, side: 0 }; shipAt(pl, { pos: new Float32Array(9), neg: new Float32Array(9) }, o, t, 0.4); return [P.x, P.y, o.dir * P.dx, o.dir * P.dy]; });
// fishing boats: moored (still), out, drifting round the ground, home
const fp = fishPath(pl, () => true, 25), FP = { u: 0, lamp: 0, drift: 0 };
for (const [elev, rising] of [[20, false], [9, false], [2, false], [-3, false], [-5.5, false], [-7, false], [-14, false], [-12, true], [-9, true], [0, true], [3.5, true]]) {
  // (the sun moves: elevation sweeps with time so the boat really travels out / home)
  // (the sun's elevation changes about 0.25° a minute: 0.0042° a second)
  check(`fishing boat from elev ${elev} ${rising ? "morning" : "evening"} (fishAt)`, (t) => { fishAt(fp, { k: 1, j: 0, ph: 0.4 }, elev + (rising ? 1 : -1) * t * 0.0042, rising, t, 25, FP); return [P.x, P.y, P.dx, P.dy]; }, 600);
}
// the buffalo along the dyke (people/index.js): grazes, lifts its head, walks a few steps on (and back)
const PP = { p: 0, d: 1 };
check("buffalo on a dyke (grazeWalk + pingPong)", (t) => { pingPong(grazeWalk(t) * 1.2, 12, PP); return [PP.p * 12 * 0.8, PP.p * 12 * 0.36, 0.8 * PP.d, 0.36 * PP.d]; });
for (let t = 0; t < 64; t += 0.5) { // it walks only in its walking seconds, so it never slides while grazing
  const moved = grazeWalk(t + 0.5) - grazeWalk(t);
  if (grazeState(t + 0.25) !== 2) assert.equal(moved, 0);
}
// a wild animal's stroll (wildlife/index.js "walk"): back and forth, stopping to graze
check("wildlife walk (stroll)", (t) => { const s = stroll(t, 10, 4) * 2, u = (((s / 11) % 2) + 2) % 2; return [(u < 1 ? u : 2 - u) * 11, 0, u < 1 ? 1 : -1, 0]; });
assert.ok(!strolling(1, 10, 4) && strolling(8, 10, 4));
console.log(`2D movers ok: ${n} samples, worst ${worst.toFixed(1)}°`);
