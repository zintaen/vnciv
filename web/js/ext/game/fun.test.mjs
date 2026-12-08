// Fun mode physics (fun.js) against a real blocker (logic/collide.js): the jump's apex and airtime, the double and the
// charge jump's heights, standing on a roof, and never through a wall at any speed. Run: node web/js/ext/game/fun.test.mjs
import assert from "node:assert/strict";
import * as F from "./fun.js";
import { blocker } from "./logic/collide.js";

// a 10 m square block of 6 m (x 10..20, y -5..5), a 30 m tower beside it (x 20..30) and a 3 m shed (x -20..-10)
const B = blocker([[60, 1, 10, -5, 20, -5, 20, 5, 10, 5], [300, 1, 20, -5, 30, -5, 30, 5, 20, 5], [30, 1, -20, -5, -10, -5, -10, 5, -20, 5]], 200);
const env = { top: B.top, wall: B.wall, ray: B.ray, solidAt: (x, y, r, z) => B.top(x, y, r) > z + 0.5 };
const toys = { double: true, charge: true, glider: true, ledge: true, wallrun: true, swing: true };
const inp = (o = {}) => ({ want: [0, 0], held: new Set(), pressed: new Set(), released: new Set(), toys, ...o });
const dt = 1 / 30, SINK_OK = 2;
/** Fly a body from a press until it lands: → [apex, airtime]. */
function flight(b, first, each = () => inp()) {
  let apex = 0, n = 0;
  F.step(b, env, first, dt);
  for (; b.air && n < 600; n++) { apex = Math.max(apex, b.z); F.step(b, env, each(n), dt); }
  return [apex, (n + 1) * dt];
}

// the blocker's new queries
assert.equal(B.top(15, 0), 6); assert.equal(B.top(0, 0), 0); assert.equal(B.top(9.8, 0, 0.4), 6, "touching the edge stands on it");
assert.equal(B.top(20, 0, 0.4), 30, "the higher of two");
const w = B.wall(8, 0, 3);
assert.ok(w && Math.abs(w.d - 2) < 1e-9 && w.nx === -1 && w.ny === 0 && w.h === 6, JSON.stringify(w));
assert.equal(B.wall(0, 0, 3), null);

// a jump: 1.0 m apex, 0.6 s in the air
let b = F.body(0, 0), [apex, air] = flight(b, inp({ pressed: new Set(["jump"]) }));
assert.ok(Math.abs(apex - 1.0) < 0.02, `apex ${apex}`); assert.ok(Math.abs(air - 0.6) < dt + 1e-9, `airtime ${air}`);
assert.equal(b.z, 0); assert.equal(F.step(b, env, inp(), dt), false, "landed: the walk is the mode's again");
// a double jump pressed at the first one's apex: 2.44 m (the reference: +1.44 m)
b = F.body(0, 0);
[apex] = flight(b, inp({ pressed: new Set(["jump"]) }), (n) => inp({ pressed: new Set(n === 8 ? ["jump"] : []) }));
assert.ok(Math.abs(apex - 2.44) < 0.03, `double ${apex}`);
// off: no second jump
b = F.body(0, 0);
[apex] = flight(b, inp({ pressed: new Set(["jump"]) }), (n) => inp({ toys: {}, pressed: new Set(n === 8 ? ["jump"] : []) }));
assert.ok(apex < 1.02, `double off ${apex}`);
// a charge held to full (1.1 s), released: 17.3 m (the reference: 17.4); a tap 1.7 m; 0.3 s 4.3 m
const charge = (s) => flight(F.body(-50, 0), inp({ released: new Set(["charge"]), chargeS: s }))[0];
assert.ok(Math.abs(charge(1.2) - 17.28) < 0.15, `charge ${charge(1.2)}`);
assert.ok(Math.abs(charge(0) - 1.67) < 0.1 && Math.abs(charge(0.3) - 4.3) < 0.15, `charge ${charge(0)} ${charge(0.3)}`);

// a charge jump beside the block, drifting onto it: lands on the 6 m roof and stands there; walking off its edge falls
b = F.body(9, 0);
flight(b, inp({ released: new Set(["charge"]), chargeS: 1 }), () => inp({ want: [3, 0] }));
assert.equal(b.z, 6, `on the roof at ${b.x}`); assert.ok(b.x > 10 && b.x < 20);
assert.equal(F.step(b, env, inp({ want: [0, 0] }), dt), true, "on a roof the body is fun's");
for (let i = 0; i < 120 && b.z > 0; i++) F.step(b, env, inp({ want: [0, -4] }), dt);
assert.equal(b.z, 0, "walked off the edge and fell"); assert.ok(b.y < -5.4);

// never through a wall: a 25 m/s run from the 6 m roof into the 30 m tower beside it stops at its wall
// (the tower's wall is above), at any frame length
for (const d of [1 / 60, 1 / 30, 0.1]) {
  const c = Object.assign(F.body(15, 0), { z: 6 });
  for (let i = 0; i < 40; i++) F.step(c, env, inp({ want: [25, 0] }), d);
  assert.ok(c.x <= 19.6 + 1e-9 && c.z === 6, `through the tower at dt ${d}: x ${c.x}`);
  const g = F.body(0, 0); // and on the ground, mid-jump, into the block
  F.step(g, env, inp({ pressed: new Set(["jump"]), want: [25, 0] }), d);
  for (let i = 0; i < 20; i++) F.step(g, env, inp({ want: [25, 0] }), d);
  assert.ok(g.x <= 9.6 + 1e-9, `into the block at dt ${d}: x ${g.x}`);
}

// the glider: opened at a charge's apex, eases (0.8 s) to 12 m/s ahead and 2.2 m/s down; a second press stows it (falls again)
b = F.body(-80, 0);
F.step(b, env, inp({ released: new Set(["charge"]), chargeS: 1 }), dt);
for (let i = 0; i < 60 && b.vz > 0; i++) F.step(b, env, inp(), dt);
F.step(b, env, inp({ pressed: new Set(["glider"]), heading: Math.PI }), dt);
const g1 = [b.x, b.y, b.z];
for (let i = 0; i < 24; i++) F.step(b, env, inp(), dt);
assert.ok(Math.hypot(b.x - g1[0], b.y - g1[1]) < 5.5, "eases in: not at full speed at once");
for (let i = 0; i < 96; i++) F.step(b, env, inp(), dt);
const g0 = [b.x, b.y, b.z];
for (let i = 0; i < 30; i++) F.step(b, env, inp(), dt);
assert.ok(Math.abs(Math.hypot(b.x - g0[0], b.y - g0[1]) - 12) < 0.15 && Math.abs(g0[2] - b.z - 2.2) < 0.05, `glide ${[b.x - g0[0], b.y - g0[1], g0[2] - b.z]}`);
assert.ok(b.y < g0[1] - 11.8, "ahead along the heading (south)");
F.step(b, env, inp({ pressed: new Set(["glider"]) }), dt);
F.step(b, env, inp(), dt);
assert.ok(!b.glide && b.vz < -SINK_OK, "stowed: gravity again");
for (let i = 0; i < 300 && b.air; i++) F.step(b, env, inp(), dt);
assert.equal(b.air, false);
// a ledge: a jump toward the 3 m shed catches its edge (hanging, feet 1.9 m under it), Space climbs onto the roof (over
// 0.55 s); walking away or the charge key lets go; with the toy off nothing is caught; a charge rising fast past a
// 6 m edge catches it too (the reference)
b = F.body(-9.3, 0);
F.step(b, env, inp({ pressed: new Set(["jump"]), want: [-2, 0] }), dt);
for (let i = 0; i < 30 && !b.hang && b.air; i++) F.step(b, env, inp({ want: [-2, 0] }), dt);
assert.ok(b.hang && Math.abs(b.z - 1.1) < 1e-9 && b.x > -10, `hang ${JSON.stringify(b)}`);
for (let i = 0; i < 10; i++) F.step(b, env, inp(), dt);
assert.ok(b.hang && b.z === 1.1, "holds on");
F.step(b, env, inp({ pressed: new Set(["jump"]) }), dt);
F.step(b, env, inp(), dt);
assert.ok(b.climb && b.z > 1.1 && b.z < 3, `climbing ${JSON.stringify(b)}`);
for (let i = 0; i < 16; i++) F.step(b, env, inp(), dt);
assert.ok(!b.hang && !b.climb && !b.air && b.z === 3 && b.x < -10, `climbed ${JSON.stringify(b)}`);
b = F.body(-9.3, 0);
F.step(b, env, inp({ pressed: new Set(["jump"]), want: [-2, 0] }), dt);
for (let i = 0; i < 30 && !b.hang; i++) F.step(b, env, inp({ want: [-2, 0] }), dt);
F.step(b, env, inp({ pressed: new Set(["charge"]) }), dt);
for (let i = 0; i < 60 && b.air; i++) F.step(b, env, inp(), dt);
assert.ok(!b.hang && b.z === 0, "the charge key lets go");
b = F.body(9.3, 0);
F.step(b, env, inp({ released: new Set(["charge"]), chargeS: 1.1, want: [2, 0] }), dt);
for (let i = 0; i < 30 && !b.hang; i++) F.step(b, env, inp({ want: [2, 0] }), dt);
assert.ok(b.hang && b.hang.h === 6 && Math.abs(b.z - 4.1) < 1e-9, `caught rising ${JSON.stringify(b)}`);
b = F.body(-9.3, 0);
F.step(b, env, inp({ pressed: new Set(["jump"]), want: [-2, 0] }), dt);
for (let i = 0; i < 30 && !b.hang; i++) F.step(b, env, inp({ want: [-2, 0] }), dt);
for (let i = 0; i < 60 && b.air; i++) F.step(b, env, inp({ want: [2, 0] }), dt);
assert.ok(!b.hang && b.z === 0, "let go: down to the ground");
b = F.body(-9.3, 0);
F.step(b, env, inp({ pressed: new Set(["jump"]), want: [-2, 0], toys: { ledge: false } }), dt);
for (let i = 0; i < 60 && b.air; i++) F.step(b, env, inp({ want: [-2, 0], toys: { ledge: false } }), dt);
assert.ok(!b.hang && b.z === 0 && b.x > -9.65, "off: against the wall, no catch");

// a wall run: a jump beside the 6 m block with the key held runs along it at 9 m/s (lifted, then sinking), Space kicks
// off it (out and on); without the key: an ordinary jump
b = F.body(9.3, -4);
const wr = (o = {}) => inp({ held: new Set(["wallrun"]), ...o });
F.step(b, env, wr({ pressed: new Set(["jump"]) }), dt);
for (let i = 0; i < 14; i++) F.step(b, env, wr(), dt);
assert.ok(b.wall && Math.abs(b.y - (-4 + 9 * 15 * dt)) < 0.01 && b.z > 0.3 && b.x === 9.3, `wall run ${JSON.stringify(b)}`);
F.step(b, env, wr({ pressed: new Set(["jump"]) }), dt);
assert.ok(!b.wall && b.vx < -5 && b.vy > 5 && b.vz > 5, `kick ${JSON.stringify(b)}`);
b = F.body(9.3, -4);
F.step(b, env, inp({ pressed: new Set(["jump"]) }), dt);
for (let i = 0; i < 14; i++) F.step(b, env, inp(), dt);
assert.ok(!b.wall && b.y === -4, "no key: no wall run");
// the web (as the reference): held, it shoots where the view aims (north here: the ground 34 m ahead, 0.05 rad down);
// the line flies 0.17 s with the body held, then a launch at 40 m/s across the ground on the arc that lands on the hook;
// held on, another shot each 1.0 s (from shot to shot); aimed at the sky: nothing; at the 6 m block east: its face, and never through it
const sw = (o = {}) => inp({ held: new Set(["swing"]), aim: 0, look: -0.05, ...o });
b = F.body(0, 0);
F.step(b, env, sw(), dt);
const hook = b.rope;
assert.ok(b.zip && hook && Math.abs(hook.x) < 1e-9 && Math.abs(hook.y - 1.7 / Math.tan(0.05)) < 0.1 && Math.abs(hook.z) < 1e-9, `hook ${JSON.stringify(hook)}`);
let n = 1;
for (; b.zip && n < 20; n++) { assert.ok(b.x === 0 && b.y === 0 && b.z === 0, "held while the line flies"); F.step(b, env, sw(), dt); }
assert.ok(Math.abs(n * dt - 0.17) < dt + 1e-9 && b.launch && Math.abs(Math.hypot(b.vx, b.vy) - 40) < 1e-6, `launch ${n} ${JSON.stringify(b)}`);
let shots = 1, was = false;
for (; b.air && n < 200; n++) { F.step(b, env, inp({ aim: 0, look: -0.05 }), dt); }
assert.ok(Math.abs(b.y - hook.y) < 0.3 && Math.abs(b.x) < 1e-6, `landed on the hook: ${b.y} vs ${hook.y}`);
b = F.body(0, 0); // (at 10 fps too: the launch lands where its arc meets the ground, not a frame (4 m) past it)
for (let i = 0; i < 60 && (i < 3 || b.air || b.zip); i++) F.step(b, env, i < 3 ? sw() : inp({ aim: 0, look: -0.05 }), 0.1);
assert.ok(Math.abs(b.y - hook.y) < 0.5, `10 fps: landed on the hook: ${b.y} vs ${hook.y}`);
b = F.body(0, 0);
for (let i = 0; i < 32; i++) { F.step(b, env, sw(), dt); if (b.zip && !was) shots++; was = !!b.zip; }
assert.equal(shots - 1, 2, "held 1.07 s: a second shot (the cooldown 1.0 s from the shot)");
b = Object.assign(F.body(0, 0), { air: true, z: 10 }); F.step(b, env, sw(), dt);
assert.ok(b.zip && b.rope.z === 0 && b.rope.y > 30 && b.rope.y < 60, `high up: the ground lower in the frame ${JSON.stringify(b.rope)}`);
b = F.body(0, 0); F.step(b, env, sw({ look: 0.5 }), dt);
assert.ok(!b.zip && !b.air, "the sky: no hook");
// open water (a lake north of y 20): the web hooks no ground on it: lower in the frame, on the bank; all water: none
const wet = { ...env, water: (x, y) => y > 20 };
b = F.body(0, 0); F.step(b, wet, sw(), dt);
assert.ok(b.zip && Math.abs(b.rope.z) < 1e-9 && b.rope.y > 5 && b.rope.y <= 20, `the lake: the bank lower in the frame ${JSON.stringify(b.rope)}`);
b = F.body(0, 0); F.step(b, { ...env, water: () => true }, sw(), dt);
assert.ok(!b.zip, "all water: no hook");
b = F.body(0, 0); F.step(b, env, sw({ toys: {} }), dt);
assert.ok(!b.zip, "the toy off: no web");
for (const d of [1 / 60, 1 / 30, 0.1]) {
  b = F.body(-30, 0);
  for (let i = 0; i < 60; i++) F.step(b, env, sw({ aim: Math.PI / 2, look: 0.1, held: new Set(i < 10 ? ["swing"] : []) }), d);
  assert.ok(b.x <= 9.6 + 1e-9, `through the block at dt ${d}: ${b.x}`);
}
assert.ok(Math.abs(F.target(F.body(0, 0), env, Math.PI / 2, 0.1).x - 9.6) < 0.6, "east: just short of the block's face (the ray's 0.8 m steps)");
// as the reference (acceptance 2026-12-08, its player state read per frame):
// a jump while the line flies calls the shot off: an ordinary jump, no launch
b = F.body(0, 0); F.step(b, env, sw(), dt); F.step(b, env, inp({ pressed: new Set(["jump"]), aim: 0, look: -0.05 }), dt);
assert.ok(!b.zip && !b.launch && b.air && Math.abs(b.vz - F.V_JUMP) < 1, `zip + jump: a plain jump ${JSON.stringify(b)}`);
// a web flight lands in a 0.6 s forward roll, ~0.9 m on; a jump's landing does not roll
b = F.body(0, 0);
for (let i = 0; i < 200 && (i < 3 || b.air || b.zip); i++) F.step(b, env, i < 3 ? sw() : inp({ aim: 0, look: -0.05 }), dt);
const land = b.y; let rolled = 0;
for (; b.roll > 0 && rolled < 60; rolled++) F.step(b, env, inp(), dt);
assert.ok(Math.abs(rolled * dt - F.ROLL_S) < dt + 1e-9 && Math.abs(b.y - land - 0.9) < 0.1 && b.z === 0, `roll ${rolled} ${b.y - land}`);
assert.equal(F.step(b, env, inp(), dt), false, "rolled: the walk is the mode's again");
b = F.body(0, 0); flight(b, inp({ pressed: new Set(["jump"]) })); assert.ok(!(b.roll > 0), "a jump lands standing");
// the glider opened while rising: the climb dies in ~0.5 s (vertical time constant 1/3 s), not 1.2 s
b = Object.assign(F.body(-80, 0), { air: true, z: 10, vz: 7.7, jumps: 1 });
F.step(b, env, inp({ pressed: new Set(["glider"]) }), dt);
let top = b.z; for (let i = 0; i < 60; i++) { F.step(b, env, inp(), dt); top = Math.max(top, b.z); }
assert.ok(top - 10 < 1.6 && Math.abs(b.vz + F.SINK) < 0.3, `glide rise ${top - 10} vz ${b.vz}`);
// a charge launched walking carries on along the walk at 7.4 m/s and keeps it in the air (the run's: 9.1, then on to its 12)
b = F.body(-80, 0); F.step(b, env, inp({ released: new Set(["charge"]), chargeS: 1.1, want: [0, 1.4] }), dt);
assert.ok(Math.abs(b.vy - 7.4) < 1e-6 && b.vx === 0, `walk launch ${b.vy}`);
for (let i = 0; i < 30; i++) F.step(b, env, inp({ want: [0, 4.7] }), dt);
assert.ok(Math.abs(b.vy - 7.4) < 1e-6, `kept along the walk ${b.vy}`);
b = F.body(-80, 0); F.step(b, env, inp({ released: new Set(["charge"]), chargeS: 1.1, want: [0, 2.1], run: true }), dt);
assert.ok(Math.abs(b.vy - 9.1) < 1e-6, `run launch ${b.vy}`);
for (let i = 0; i < 30; i++) F.step(b, env, inp({ want: [0, 12] }), dt);
assert.ok(b.vy > 11.5, `on to the run's 12 ${b.vy}`);
// a part charge launches part of the way from the creep (a 0.3 s tap: ~3 m/s; the reference 3.25)
b = F.body(-80, 0); F.step(b, env, inp({ released: new Set(["charge"]), chargeS: 0.3, want: [0, 1.4] }), dt);
assert.ok(Math.abs(b.vy - (1.4 + 6 * 0.3 / F.CHARGE_S)) < 1e-6, `part launch ${b.vy}`);
// in the air with no walk key held (go false) the speed drags to 0 with a 0.83 s time constant, even while the walk's own
// velocity is still easing down (the reference after a stowed glider: 11.7 → 8.2 m/s in 0.3 s)
b = Object.assign(F.body(-80, 0), { air: true, z: 30, vy: 11.7, jumps: 1 });
for (let i = 0; i < 9; i++) F.step(b, env, inp({ want: [0, 4], go: false }), dt);
assert.ok(Math.abs(b.vy - 11.7 * Math.exp(-0.3 / F.AIR_DRAG)) < 0.05, `drag ${b.vy}`);
// a landing's carried speed: held CARRY_HOLD s, then down to the walk (the reference: 7.4 → ~5.9 0.8 s after, 4.8 by 1.2 s;
// 11.7 → ~6.9 1.1 s after, 4.8 by 1.7 s); a plain walk's speed is never raised
assert.equal(F.carried({ v: 7.4, t: 4 }, 4.8), 7.4);
assert.ok(Math.abs(F.carried({ v: 7.4, t: 4.78 }, 4.8) - 5.92) < 0.3 && F.carried({ v: 7.4, t: 5.4 }, 4.8) === 4.8, "carry, walk");
assert.ok(Math.abs(F.carried({ v: 11.7, t: 5.17 }, 4.8) - 6.88) < 0.5 && F.carried({ v: 11.7, t: 5.9 }, 4.8) === 4.8, "carry, glide");
assert.equal(F.carried({ v: 4.7, t: 0 }, 4.7), 4.7);

// settings: off by default, each toy on under it, the switches kept (the keys: keys.js, features.test.mjs)
const mem = new Map(), st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
const s0 = F.load(st);
assert.equal(s0.on, false); assert.ok(Object.values(s0.toys).every((v) => v === true)); // (as the reference: every toy on under the master)
F.save({ ...s0, on: true, toys: { ...s0.toys, glider: false } }, st);
assert.equal(F.load(st).on, true); assert.equal(F.load(st).toys.glider, false); assert.equal(F.load(st).toys.swing, true);
F.save({ ...s0, toys: Object.fromEntries(Object.keys(s0.toys).map((k) => [k, false])) }, st); // (v 2: all off is a choice, kept)
assert.ok(Object.values(F.load(st).toys).every((v) => v === false));
st.setItem("vnciv-game-fun", JSON.stringify({ on: true, toys: { swing: false, glider: false } })); // (before v 2: none on was the old default)
assert.ok(Object.values(F.load(st).toys).every((v) => v === true));
st.setItem("vnciv-game-fun", JSON.stringify({ on: true, toys: { glider: true } })); // (before v 2 with a toy on: as saved)
assert.equal(F.load(st).toys.glider, true); assert.equal(F.load(st).toys.swing, false);
console.log("fun: ok");
// the roll clip plays while b.roll runs (the animation layer's poseOf), nothing of the body is spun by the feature any more
assert.equal(F.poseOf(Object.assign(F.body(0, 0), { roll: 0.3 }), "fall"), "roll");
assert.notEqual(F.poseOf(F.body(0, 0), "roll"), "roll");
