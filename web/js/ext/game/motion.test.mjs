// node web/js/ext/game/motion.test.mjs — the role-play's movers face where they go and their gait matches the ground
// (stream "motion"): for every 3D entity class the heading each position function reports is the direction of its
// actual velocity (numerically differentiated) and the speed it reports is the real one (a waiting walker stands,
// it does not walk on the spot); and every character's idle / walk / run clip plays at the ground speed (no foot slide,
// no moonwalk). tools/regress.py motion3d checks the same in the running scene.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { angDiff } from "../../core/util.js";
import { pathOf, planCrowd, walkerAt, animalAt, STROLL, vehicleAt } from "./logic.js";
import { walkAt, stepWalker, sidewalkWalkers, crossingWalkers, buffaloCrossings, stepCrosser, boatPlan, scheduledAt, BUFFALO_V } from "./world/place.js";
import { gaitOf, GAIT_MAX, IDLE_LO, IDLE_HI, WALK_MAX, GAIT_BLEND } from "./chars.js";
import { playerLayer, LOCK } from "./pose.js";
import { Group } from "../../vendor/three/three.module.js";

const MAX_DEG = 15, DT = 0.02;
const worst = {};
/** Samples fn(t) → [x, y, heading, speed?] over [t0, t1]: where it moves, heading within MAX_DEG of its velocity and
 *  (when reported) speed within 5 % of the real one; where it stands, reported speed 0. A turn event (the heading
 *  jumping > 1 rad in one step: a ping-pong's end, a crosser leaving the kerb) is skipped: the renderers turn smoothly
 *  through it (chars.js Crowd, world.js o.hs). */
function check(name, fn, t0, t1, step = 0.25) {
  let w = 0, moving = 0;
  for (let t = t0; t < t1; t += step) {
    const a = [...fn(t)], b = [...fn(t + DT)];
    const vx = (b[0] - a[0]) / DT, vy = (b[1] - a[1]) / DT, v = Math.hypot(vx, vy);
    if (!(Math.abs(angDiff(a[2], b[2])) <= 1)) continue; // (or not in the scene: NaN)
    if (a[3] !== undefined && v < 1e-3) { assert.ok(Math.min(a[3], b[3]) < 0.02, `${name} t=${t}: stands but reports ${a[3]} m/s`); continue; }
    if (v < 0.02) continue;
    moving++;
    const d = Math.abs(angDiff(a[2], Math.atan2(vy, vx))) * (180 / Math.PI);
    w = Math.max(w, d);
    assert.ok(d <= MAX_DEG, `${name} t=${t.toFixed(2)}: heading ${d.toFixed(1)}° off its velocity`);
    // (a step that starts or stops in between — a wait ending — moves at a speed between the two reported)
    if (a[3] !== undefined) assert.ok(v >= Math.min(a[3], b[3]) * 0.95 - 0.01 && v <= Math.max(a[3], b[3]) * 1.05 + 0.01, `${name} t=${t}: reports ${a[3]} m/s, moves ${v.toFixed(3)}`);
  }
  assert.ok(moving > 0, `${name}: never moved`);
  worst[name] = Math.max(worst[name] || 0, w);
}

// circling walkers (markets, landmarks): their loop breathes, the heading follows the true velocity
for (const o of planCrowd(10, 20, 30, 14, 7)) check("circling walker", (t) => walkerAt(o, t), 0, 120);
// a fake scene: everything is open, dry pavement
const sp = { clear: () => 20, hit: () => false, wet: () => false };
const rows = [Object.assign([4, -150, 0, -20, 30, 150, 40], { room: 2, w: 6 })];
// sidewalk walkers, back and forth on one sidewalk
const sw = sidewalkWalkers(rows, sp, 0, 20, 3, 6);
assert.ok(sw.length >= 3);
for (const o of sw) check("sidewalk walker", (t) => walkAt(o, t, [0, 0, 0, 0]), 0, 200);
// zebra crossers: walk, wait at the kerb (speed 0), cross, … — as planned f(t) and as stepped (waiting for the light)
const spots = [{ x: 0, y: 0, ux: 1, uy: 0, w: 8 }];
const cw = crossingWalkers(spots, sp, 0, 0, 5, 4);
assert.ok(cw.length >= 2);
for (const o of cw) check("zebra walker f(t)", (t) => walkAt(o, t, [0, 0, 0, 0]), 0, o.T * 2);
for (const o of crossingWalkers(spots, sp, 0, 0, 5, 4)) {
  let n = 0;
  const out = [0, 0, 0, 0], go = () => n++ % 3000 > 2000; // (the light: walk a while, wait a while)
  check("zebra walker stepped", (t) => { stepWalker(o, t - (o.lt ?? t), go, out); o.lt = t; return out; }, 0, 200, DT);
}
// buffalo crossing a village street: rests at the ends, turns standing, never walks back
for (const o of buffaloCrossings(rows, sp, 0, 20, 9, 2)) {
  let flip = 0;
  check("buffalo crosser", (t) => { stepCrosser(o, t - (o.lt ?? t), () => flip++ % 400 < 100); o.lt = t; return [o.x, o.y, o.h, o.v]; }, 0, 400, DT);
  assert.ok(o.v <= BUFFALO_V + 1e-9);
}
// the animals: stand (graze, peck), then stroll on; the heading is the way they walk
for (const [kind, [P, W, v]] of Object.entries(STROLL)) for (const w of [0.2, -0.1, 0]) {
  const o = { x: 3, y: 4, a: 1, rad: kind === "egret" ? 0.1 : 2, w, ph: 0.3 };
  check(`animal ${kind}`, (t) => animalAt(o, t, P, W, v, [0, 0, 0, 0]), 0, 3 * P, 0.1);
  let walked = 0;
  for (let t = 0; t < P; t += 0.1) walked += animalAt(o, t, P, W, v, [0, 0, 0, 0])[3] > 0;
  if (W < P) assert.ok(walked < (P / 0.1) * 0.9, `${kind} also stands`);
}
// f(t) vehicles, river ducks and boats: ping-pong along a path, turned round at the ends
const p = pathOf([0, ...Array.from({ length: 121 }, (_, i) => [i * 2, 20 * Math.sin(i / 20)]).flat()], 1); // (a bending road, 2 m chords)
for (const v of [6, -6]) for (const lane of [0, 2]) check("f(t) vehicle", (t) => vehicleAt({ p, off: 13, v, lane }, t), 0, 200);
const C = { half_m: 1e5, rivers: [[20, -600, 0, -200, 40, 200, 20, 600, 0]] };
const wet = { ...sp, wet: () => true };
const boats = boatPlan(C, wet);
assert.ok(boats.length);
for (const b of boats) check("boat", (t) => vehicleAt(b, t), 0, 600);
// scheduled trains / metro / ferries (place.js scheduled): car c trails, heading the way of travel, both ways
for (const dir of [1, -1]) for (const c of [0, 2]) {
  const o = { p, lane: 1.8, dir, at: (m) => { const u = (m * 60 * 8) % p.len; return dir > 0 ? u : p.len - u; } };
  check("scheduled", (t) => scheduledAt(o, 2 + t / 60, c, [0, 0, 0]) || [NaN, NaN, NaN], 0, 25);
}

// foot slide: every character's clip, at the ground speed, covers the ground it walks (timeScale × clip speed × scale)
const m = JSON.parse(readFileSync(new URL("../../../assets/game/chars/chars.json", import.meta.url)));
let lo = Infinity, hi = 0;
for (const id of Object.keys(m.characters)) {
  const s = m.characters[id];
  for (let v = 0.2; v <= 3.5; v += 0.05) {
    const g = gaitOf(m, id, v), c = m.clips[g.name];
    // (a start or stop blends idle in, chars.js gaitMix: idle leads below the middle of IDLE_LO–IDLE_HI)
    if (!c.speed) { assert.ok(v / s.scale < (IDLE_LO + IDLE_HI) / 2, `${id} at ${v} m/s plays ${g.name}`); continue; }
    if (g.timeScale >= GAIT_MAX) continue; // (past the cap: no walker of the scenes goes this fast in that clip)
    if (v / s.scale < IDLE_HI || Math.abs(v / s.scale - WALK_MAX) < GAIT_BLEND) continue; // (blends: chars.test.mjs checks the blended stride)
    const r = (g.timeScale * c.speed * s.scale) / v;
    lo = Math.min(lo, r); hi = Math.max(hi, r);
    assert.ok(Math.abs(r - 1) < 0.1, `${id} at ${v.toFixed(2)} m/s: ${g.name} covers ${r.toFixed(2)} × the ground`);
  }
  assert.equal(gaitOf(m, id, 0).timeScale, 1); // (idle)
  assert.ok(gaitOf(m, id, 1.6).timeScale <= 2.4, `${id}: a sidewalk pace stays a walk`);
}
// foot-lock IK (pose.js): releasing over LOCK.reach or teleporting must ease back / clear, never permanently locking across the map
{
  const root = new Group();
  const node = (name, parent, y) => { const g = new Group(); g.name = name; g.position.y = y; parent.add(g); return g; };
  const hips = node("hips", root, 0.95);
  node("spine", hips, 0.25); node("head", hips, 0.65);
  for (const sd of ["L", "R"]) {
    const t = node("thigh_" + sd, hips, 0);
    const s = node("shin_" + sd, t, -0.43);
    node("foot_" + sd, s, -0.44);
  }
  const rig = { hip: 0.95, ankle: 0.08, leg: [0.43, 0.44] };
  const ch = {}, layer = playerLayer({ object: root }, rig);
  layer.st.v = 1.5;
  const foot = root.getObjectByName("foot_L");
  const reset = () => { if (ch.undo) { for (const [b, q, y] of ch.undo) { b.quaternion.copy(q); if (y !== null) b.position.y = y; } ch.undo = null; } };
  const step = () => { reset(); layer(ch, 1 / 30); root.updateMatrixWorld(true); return foot.getWorldPosition(root.position.clone()); };
  step();
  // Case A: physically impossible multi-frame displacement (> 1.5 * scale) while moving releases & settles to new root
  root.position.x = 0.8;
  step();
  root.position.x = 1.6;
  const p1 = step();
  assert.ok(Math.hypot(p1.x - 1.6, p1.z) <= LOCK.reach + 0.05, `frame 1 clamped to reach: ${p1.x}`);
  let pEnd = p1;
  for (let i = 0; i < 20; i++) pEnd = step();
  assert.ok(Math.hypot(pEnd.x - 1.6, pEnd.z) < 0.03, `after 20 frames foot settled at new root (${pEnd.x})`);
  // Case B: stale lock while idle (st.v = 0, > LOCK.reach) releases after idle settle & converges smoothly
  layer.st.v = 0;
  root.position.x = 2.05;
  let pIdleEnd = step();
  for (let i = 0; i < 25; i++) pIdleEnd = step();
  assert.ok(Math.hypot(pIdleEnd.x - 2.05, pIdleEnd.z) < 0.03, `idle settled at new root (${pIdleEnd.x})`);
  // Case C: large single-frame jump/teleport clears locks immediately
  root.position.x = 12.0;
  const pJump = step();
  assert.ok(Math.hypot(pJump.x - 12.0, pJump.z) < 0.05, `teleport cleared lock immediately (${pJump.x})`);
}
console.log("max heading error (°):", Object.fromEntries(Object.entries(worst).map(([k, v]) => [k, +v.toFixed(2)])));
console.log(`clip / ground speed ${lo.toFixed(3)}…${hi.toFixed(3)}`);
console.log("game motion ok");
