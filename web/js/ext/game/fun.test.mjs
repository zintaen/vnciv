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
// a double jump pressed at the first one's apex: 2.2 m
b = F.body(0, 0);
[apex] = flight(b, inp({ pressed: new Set(["jump"]) }), (n) => inp({ pressed: new Set(n === 8 ? ["jump"] : []) }));
assert.ok(Math.abs(apex - 2.2) < 0.03, `double ${apex}`);
// off: no second jump
b = F.body(0, 0);
[apex] = flight(b, inp({ pressed: new Set(["jump"]) }), (n) => inp({ toys: {}, pressed: new Set(n === 8 ? ["jump"] : []) }));
assert.ok(apex < 1.02, `double off ${apex}`);
// a charge held 1 s, released: 12 m; a short hold: lower
const charge = (s) => flight(F.body(-50, 0), inp({ released: new Set(["charge"]), chargeS: s }))[0];
assert.ok(Math.abs(charge(1.2) - 12) < 0.1, `charge ${charge(1.2)}`);
assert.ok(charge(0.3) > 2 && charge(0.3) < 6);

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

// the glider: opened at a 12 m charge's apex, 10 m/s ahead and 2 m/s down; a second press stows it (falls again)
b = F.body(-80, 0);
F.step(b, env, inp({ released: new Set(["charge"]), chargeS: 1 }), dt);
for (let i = 0; i < 60 && b.vz > 0; i++) F.step(b, env, inp(), dt);
F.step(b, env, inp({ pressed: new Set(["glider"]), heading: Math.PI }), dt);
const g0 = [b.x, b.y, b.z];
for (let i = 0; i < 30; i++) F.step(b, env, inp(), dt);
assert.ok(Math.abs(Math.hypot(b.x - g0[0], b.y - g0[1]) - 10) < 0.05 && Math.abs(g0[2] - b.z - 2) < 0.05, `glide ${[b.x - g0[0], b.y - g0[1], g0[2] - b.z]}`);
assert.ok(b.y < g0[1] - 9.9, "ahead along the heading (south)");
F.step(b, env, inp({ pressed: new Set(["glider"]) }), dt);
F.step(b, env, inp(), dt);
assert.ok(!b.glide && b.vz < -SINK_OK, "stowed: gravity again");
for (let i = 0; i < 300 && b.air; i++) F.step(b, env, inp(), dt);
assert.equal(b.air, false);
// a ledge: a jump toward the 3 m shed catches its edge (hanging, feet 1.8 m under it), Space climbs onto the roof; the
// walking away lets go; with the toy off nothing is caught
b = F.body(-9.3, 0);
F.step(b, env, inp({ pressed: new Set(["jump"]), want: [-2, 0] }), dt);
for (let i = 0; i < 30 && !b.hang && b.air; i++) F.step(b, env, inp({ want: [-2, 0] }), dt);
assert.ok(b.hang && Math.abs(b.z - 1.2) < 1e-9 && b.x > -10, `hang ${JSON.stringify(b)}`);
for (let i = 0; i < 10; i++) F.step(b, env, inp(), dt);
assert.ok(b.hang && b.z === 1.2, "holds on");
F.step(b, env, inp({ pressed: new Set(["jump"]) }), dt);
assert.ok(!b.hang && !b.air && b.z === 3 && b.x < -10, `climbed ${JSON.stringify(b)}`);
b = F.body(-9.3, 0);
F.step(b, env, inp({ pressed: new Set(["jump"]), want: [-2, 0] }), dt);
for (let i = 0; i < 30 && !b.hang; i++) F.step(b, env, inp({ want: [-2, 0] }), dt);
for (let i = 0; i < 60 && b.air; i++) F.step(b, env, inp({ want: [2, 0] }), dt);
assert.ok(!b.hang && b.z === 0, "let go: down to the ground");
b = F.body(-9.3, 0);
F.step(b, env, inp({ pressed: new Set(["jump"]), want: [-2, 0], toys: { ledge: false } }), dt);
for (let i = 0; i < 60 && b.air; i++) F.step(b, env, inp({ want: [-2, 0], toys: { ledge: false } }), dt);
assert.ok(!b.hang && b.z === 0 && b.x > -9.65, "off: against the wall, no catch");

// a wall run: a jump beside the 6 m block with the key held runs along it at 8 m/s (rising, then sinking), Space kicks
// off it (out and on); without the key: an ordinary jump
b = F.body(9.3, -4);
const wr = (o = {}) => inp({ held: new Set(["wallrun"]), ...o });
F.step(b, env, wr({ pressed: new Set(["jump"]) }), dt);
for (let i = 0; i < 14; i++) F.step(b, env, wr(), dt);
assert.ok(b.wall && Math.abs(b.y - (-4 + 8 * 15 * dt)) < 0.01 && b.z > 0.3 && b.x === 9.3, `wall run ${JSON.stringify(b)}`);
F.step(b, env, wr({ pressed: new Set(["jump"]) }), dt);
assert.ok(!b.wall && b.vx < -5 && b.vy > 5 && b.vz > 5, `kick ${JSON.stringify(b)}`);
b = F.body(9.3, -4);
F.step(b, env, inp({ pressed: new Set(["jump"]) }), dt);
for (let i = 0; i < 14; i++) F.step(b, env, inp(), dt);
assert.ok(!b.wall && b.y === -4, "no key: no wall run");
// web swing: R aims at the building ahead (east: over the 6 m block, the 30 m tower's face), reels the player up and
// swings; never inside a building; let go, the speed flies on
b = F.body(0, 0);
const sw = (o = {}) => inp({ held: new Set(["swing"]), aim: Math.PI / 2, ...o });
F.step(b, env, sw({ pressed: new Set(["swing"]) }), dt);
assert.ok(b.rope && Math.abs(b.rope.x - 20) < 1 && b.rope.z > 20, `anchor ${JSON.stringify(b.rope)}`);
let maxZ = 0;
for (let i = 0; i < 60; i++) {
  F.step(b, env, sw(), dt); maxZ = Math.max(maxZ, b.z);
  assert.ok(!(B.top(b.x, b.y, 0.39) > b.z + 0.5), `inside a building at ${b.x}, ${b.y}, ${b.z}`);
}
assert.ok(maxZ >= 6 && b.x > 5, `swing ${maxZ} ${b.x}`); // (up onto the block's roof, or over it)
// from the tower's foot west of it, mid-swing, let go: the speed flies on
b = Object.assign(F.body(-12, 0), { air: true, z: 8, vx: 12, vz: 0, rope: { x: 0, y: 0, z: 20, L: 16 } });
F.step(b, env, sw(), dt);
const v0 = Math.hypot(b.vx, b.vy);
F.step(b, env, inp({ aim: Math.PI / 2 }), dt);
assert.ok(!b.rope && b.fly && v0 > 8 && Math.hypot(b.vx, b.vy) > v0 - 1, `let go: flies on ${v0} ${JSON.stringify(b)}`);
assert.equal(F.anchor(F.body(0, 0), env, -Math.PI / 2), null, "nothing ahead to the west: no line");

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
