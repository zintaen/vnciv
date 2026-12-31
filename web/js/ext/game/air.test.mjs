// The jump, the fall and roofs (air.js) against a real blocker (logic/collide.js): the jump's apex and airtime, standing on
// a roof and off its edge, and never through a wall at any speed. Run: node web/js/ext/game/air.test.mjs
import assert from "node:assert/strict";
import * as F from "./air.js";
import { blocker } from "./logic/collide.js";

// a 10 m square block of 6 m (x 10..20, y -5..5) and a 30 m tower beside it (x 20..30)
const B = blocker([[60, 1, 10, -5, 20, -5, 20, 5, 10, 5], [300, 1, 20, -5, 30, -5, 30, 5, 20, 5]], 200);
const env = { top: B.top, solidAt: (x, y, r, z) => B.top(x, y, r) > z + 0.5 };
const dt = 1 / 30;
/** Jump until it lands: → [apex, airtime]. */
function flight(b, inp = {}) {
  let apex = 0, n = 0;
  F.step(b, env, { ...inp, jump: true }, dt);
  for (; b.air && n < 600; n++) { apex = Math.max(apex, b.z); F.step(b, env, inp, dt); }
  return [apex, (n + 1) * dt];
}

// the blocker's queries
assert.equal(B.top(15, 0), 6); assert.equal(B.top(0, 0), 0); assert.equal(B.top(9.8, 0, 0.4), 6, "touching the edge stands on it");
assert.equal(B.top(20, 0, 0.4), 30, "the higher of two");
const w = B.wall(8, 0, 3);
assert.ok(w && Math.abs(w.d - 2) < 1e-9 && w.nx === -1 && w.ny === 0 && w.h === 6, JSON.stringify(w));
assert.equal(B.wall(0, 0, 3), null);

// a jump: 1.0 m apex, 0.6 s in the air; a second press in the air does nothing
let b = F.body(0, 0), [apex, air] = flight(b);
assert.ok(Math.abs(apex - 1.0) < 0.02, `apex ${apex}`); assert.ok(Math.abs(air - 0.6) < dt + 1e-9, `airtime ${air}`);
assert.equal(b.z, 0); assert.equal(F.step(b, env, {}, dt), false, "landed: the walk is the mode's again");
b = F.body(0, 0); F.step(b, env, { jump: true }, dt);
for (apex = 0; b.air;) { F.step(b, env, { jump: true }, dt); apex = Math.max(apex, b.z); }
assert.ok(apex < 1.02, `one jump a flight: ${apex}`);

// on a roof the body is the air's; walking off its edge falls to the ground
b = Object.assign(F.body(15, 0), { z: 6 });
assert.equal(F.step(b, env, {}, dt), true); assert.equal(b.z, 6);
for (let i = 0; i < 180 && b.z > 0; i++) F.step(b, env, { want: [0, -4] }, dt);
assert.equal(b.z, 0, "walked off the edge and fell"); assert.ok(b.y < -5.4);
b = Object.assign(F.body(-1, 0), { z: 0.5, air: true, vx: 5 }); { // off a quay whose foot is 3 m lower: he keeps his height, no drop in one frame
  const ground = (x) => (x > 0 ? -3 : 0), flat = { top: () => 0, solidAt: () => false, ground }; let was = 0.5, most = 0, n = 0;
  for (; b.air && n < 90; n++) { F.step(b, flat, { want: [5, 0] }, dt); const y = ground(b.x) + b.z; most = Math.max(most, was - y); was = y; }
  assert.ok(b.x > 0 && was === -3 && most < 0.5, `fell ${most} m in one frame`);
}
b = Object.assign(F.body(9.2, 0), { z: 8, air: true, vx: 3 }); // falling onto it: stands on it
for (let i = 0; i < 60 && b.air; i++) F.step(b, env, { want: [3, 0] }, dt);
assert.equal(b.z, 6, `on the roof at ${b.x}`);

// never through a wall: a 25 m/s run from the 6 m roof into the 30 m tower beside it stops at its wall, at any frame length
for (const d of [1 / 60, 1 / 30, 0.1]) {
  const c = Object.assign(F.body(15, 0), { z: 6 });
  for (let i = 0; i < 40; i++) F.step(c, env, { want: [25, 0] }, d);
  assert.ok(c.x <= 19.6 + 1e-9 && c.z === 6, `through the tower at dt ${d}: x ${c.x}`);
  const g = F.body(0, 0); // and on the ground, mid-jump, into the block
  F.step(g, env, { jump: true, want: [25, 0] }, d);
  for (let i = 0; i < 20; i++) F.step(g, env, { want: [25, 0] }, d);
  assert.ok(g.x <= 9.6 + 1e-9, `into the block at dt ${d}: x ${g.x}`);
}
// in the air with no walk key held (go false) the speed drags to 0 with AIR_DRAG, even while the walk's own velocity is still easing down
b = Object.assign(F.body(-80, 0), { air: true, z: 30, vy: 11.7 });
for (let i = 0; i < 9; i++) F.step(b, env, { want: [0, 4], go: false }, dt);
assert.ok(Math.abs(b.vy - 11.7 * Math.exp(-0.3 / F.AIR_DRAG)) < 0.05, `drag ${b.vy}`);
// the clip: rising, falling, and up again only on a launch
b = { air: true, vz: -1 };
assert.equal(F.poseOf(b), "jump"); assert.equal(F.poseOf(b, "fall"), "fall"); assert.equal(F.poseOf({ air: true, vz: 5 }, "fall"), "jump");
assert.equal(F.poseOf({ air: true, vz: -3 }), "fall"); assert.equal(F.poseOf(F.body(0, 0), "fall"), null);
// over a shop's sill 0.28 m high and down behind it; a thing knee-high is no step
for (const [h, up] of [[0.28, true], [0.5, false]]) { const s = F.body(0, 0), e = { top: (x) => (x > 1 && x < 2 ? h : 0), solidAt: () => false }; let hi = 0; for (let i = 0; i < 90; i++) { if (!F.step(s, e, { want: [1.4, 0] }, dt)) s.x += 1.4 * dt; hi = Math.max(hi, s.z); } assert.equal(hi > 0.2, up, `${h}: ${hi}`); assert.equal(s.z, 0); }
console.log("air: ok");
