// node web/js/ext/game/world/startle.test.mjs
import assert from "node:assert/strict";
import { react, threatOf, SHY } from "./startle.js";
const dt = 1 / 30, open = () => true, run = (slot, T, n, o = { ph: 1 }, free = open, wet) => { let r, hi = 0, far = 0; for (let i = 0; i < n; i++) { const b = [0, 0, 0, 0]; r = react(o, slot, b, typeof T === "function" ? T(i * dt) : T, dt, free, wet); hi = Math.max(hi, r[4] || 0); far = Math.max(far, Math.hypot(r[0], r[1])); } return { r, hi, far, o }; };
{ // calm: nothing changes, not even the array
  const b = [1, 2, 3, 0], o = { ph: 1 }; assert.equal(react(o, "dog", b, [{ x: 20, y: 0, vx: 0, vy: 0, L: 0, W: 0 }], dt, open), b); assert.ok(!o.st);
  assert.equal(react(o, "buffalo", b, [{ x: 1, y: 2, vx: 0, vy: 0, L: 0, W: 0 }], dt, open), b);
}
{ // a car going by 3 m aside or parked is no threat to a dog; one that would hit it is
  const car = (y, vx = 9) => [{ x: -8, y, vx, vy: 0, L: 2.2, W: 0.9 }];
  assert.ok(!threatOf(SHY.dog, 0, 0, car(3.2)) && !threatOf(SHY.dog, 0, 0, car(0.5, 0)) && threatOf(SHY.dog, 0, 0, car(0.5)));
}
{ // a car at 9 m/s straight at a dog and at hens: never hit; they come back afterwards
  for (const [slot, y] of [["dog", 0.2], ["dog", -0.7], ["chicken", 0.3], ["chicken", -0.5]]) {
    const o = { ph: 2 }; let near = 9;
    for (let i = 0; i < 900; i++) { const t = i * dt, c = { x: -20 + 9 * t, y, vx: 9, vy: 0, L: 2.2, W: 0.9 }, r = react(o, slot, [0, 0, 0, 0], [c], dt, open); near = Math.min(near, Math.hypot(Math.max(0, Math.abs(r[0] - c.x) - c.L), Math.max(0, Math.abs(r[1] - c.y) - c.W))); }
    assert.ok(near > 0.25, `${slot} ${y}: ${near}`); assert.ok(!o.st, `${slot} is back`);
  }
}
{ // a bird takes off when somebody walks up, stays out while they stand there, and comes down when they leave
  const P = (t) => [{ x: 5, y: 0, vx: 0, vy: 0, L: 0, W: 0 }].map((q) => (t < 1 ? { ...q, vx: -1.4 } : t < 30 ? { ...q, x: 2 } : { ...q, x: 60 }));
  const a = run("egret", P, 28 * 30); assert.ok(a.hi > 6 && a.r[4] > 5 && a.far > 12 && a.far < 45, `${a.hi} ${a.far}`);
  const b = run("egret", P, 90 * 30); assert.ok(!b.o.st && b.r[0] === 0, "landed at its place");
}
{ // no way through a wall, a duck stays on the water
  const wall = (x) => x < 1, a = run("dog", (t) => (t < 1 ? [{ x: -1, y: 0, vx: 0, vy: 0, L: 0, W: 0 }] : []), 40, { ph: 1 }, wall); assert.ok(a.r[0] < 1.05, `${a.r[0]}`);
  const pond = (x, y) => Math.hypot(x, y) < 4, d = { ph: 1 }; let out = 0; for (let i = 0; i < 200; i++) { const r = react(d, "duck", [0, 0, 0, 0], [{ x: 2, y: 0, vx: 0, vy: 0, L: 0, W: 0 }], dt, open, pond); if (!pond(r[0], r[1])) out++; } assert.equal(out, 0);
}
console.log("startle ok");
