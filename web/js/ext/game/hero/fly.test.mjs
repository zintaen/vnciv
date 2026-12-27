// The superhero's flight (fly.js) against a real blocker: never through a wall at any speed, no fall by letting go, a glide slides along
// a wall, a boost into one is a blow, a landing on roof and ground. Run: node web/js/ext/game/hero/fly.test.mjs
import assert from "node:assert/strict";
import * as F from "./fly.js";
import { blocker } from "../logic/collide.js";
const B = blocker([[60, 1, 10, -50, 20, -50, 20, 50, 10, 50], [300, 1, 40, -5, 41, -5, 41, 5, 40, 5]], 200), slope = (x) => Math.max(0, -x) * 0.5; // a 6 m high row, a 30 m tower 1 m thick; a hill to the west
const env = { surface: slope, top: B.top, wall: B.wall, solidAt: (x, y, r, z) => B.top(x, y, r) > z + 0.5 }, dt = 1 / 30;
const run = (b, inp, s, each) => { let r = null; for (let i = 0; i < s / dt && !r; i++) { r = F.step(b, env, inp, dt); assert.ok(!B.hit(b.x, b.y, 0.3) || b.alt - slope(b.x) >= B.top(b.x, b.y, 0.3) - 0.5, `in a wall at ${b.x},${b.y},${b.alt}`); each?.(b); } return r; };

{ const b = F.flyer(0, 0, 3); run(b, { f: 1, yaw: 0 }, 3); assert.ok(Math.abs(Math.hypot(b.vx, b.vy) - 15) < 0.2 && Math.abs(b.alt - 3) < 1e-6, "a glide keeps its height"); const y = b.y; run(b, {}, 6); assert.ok(b.y - y > 2 && b.y - y < 12 && Math.abs(b.alt - 3) < 1e-6 && Math.hypot(b.vx, b.vy) < 0.05, "let go: a little drift, then it hovers"); }
{ const b = F.flyer(0, 0, 3); run(b, { up: 1 }, 2); const a = b.alt; assert.ok(a > 12); run(b, { up: -1 }, 1.5); assert.ok(b.alt < a - 5); run(b, { up: 1 }, 90); assert.ok(b.alt <= F.TOP + 0.01); }
for (const [, fast] of F.LEVELS) for (const yaw of [Math.PI / 2, 1.2, 2.2, 1.6]) { const b = F.flyer(-20, 0, 25); b.alt = 14; let hit = 0; run(b, { boost: true, yaw, look: 0, fast }, 4, (q) => { hit = Math.max(hit, q.slam); }); if (yaw === Math.PI / 2) assert.ok(b.x < 40 && hit > F.SLAM, `a boost into the tower is a blow (${b.x}, ${hit})`); }
{ const b = F.flyer(0, -40, 3); let hit = 0; run(b, { f: 1, yaw: 0.6 }, 4, (q) => { hit = Math.max(hit, q.slam); }); assert.ok(Math.hypot(b.vx, b.vy) > 11 && hit < F.SLAM && b.y > 0, `a glide slides along the wall (${Math.hypot(b.vx, b.vy)}, ${hit}, ${b.y})`); }
{ const b = F.flyer(0, 0, 20); run(b, { boost: true, yaw: 0, look: -1.2, fast: 80 }, 3); assert.ok(b.alt >= 0, "not into the ground"); const c = F.flyer(-10, 0, 8); run(c, { f: 1, yaw: -Math.PI / 2 }, 3); assert.ok(c.alt >= slope(c.x), "up a hill, not into it"); }
{ const b = F.flyer(15, 0, 20); b.landing = true; assert.equal(run(b, {}, 10), "landed"); assert.equal(b.alt, 6, "on the roof"); const c = F.flyer(0, 0, 100); c.landing = true; assert.equal(run(c, {}, 20), "landed"); assert.equal(c.alt, 0); const d = F.flyer(0, 0, 30); d.landing = true; run(d, { up: 1 }, 1); assert.ok(!d.landing, "Space takes it back up"); }
{ const b = F.flyer(0, 0, 50); run(b, { boost: true, yaw: 0, fast: 50 }, 2); let bank = 0, roll = 0; run(b, { boost: true, yaw: 1.5, fast: 50 }, 1, (q) => { bank = Math.max(bank, q.bank); roll = Math.max(roll, Math.abs(q.roll)); }); assert.ok(bank > 0.3 && roll <= 0.262, `it banks into the turn (${bank}, ${roll})`); assert.ok(b.lean > 1.1, "and lies along its way"); }
{ const b = F.flyer(0, 0, 40); b.dive = 45; assert.equal(run(b, { up: 1, boost: true }, 3), "landed"); assert.ok(b.alt === 0 && b.fell > 40, `a dive ends on the ground at its speed (${b.fell})`); }
{ // through a hole in the row's wall into the room behind it (physics/breach.js: 3..6 m up), a stand on its floor, out again; never up on the roof
  const open = (x, y, r, z) => (z != null && x > 9 && x < 14 - r && Math.abs(y) < 2 - r && z > 2.5 && z < 4.5 ? 3 : null), room = { ...env, top: (x, y, r, z) => open(x, y, r, z) ?? B.top(x, y, r), solidAt: (x, y, r, z) => open(x, y, r, z) == null && B.top(x, y, r) > z + 0.5 };
  const b = F.flyer(6, 0, 3.8), go = (inp, s) => { let r = null; for (let i = 0; i < s / dt && !r; i++) { r = F.step(b, room, inp, dt); assert.ok(b.alt < 5, `lifted to ${b.alt}`); } return r; };
  go({ f: 1, yaw: Math.PI / 2, glide: 15 }, 1); go({}, 1); assert.ok(b.x > 11, `he is in the room (${b.x})`); b.landing = true; assert.equal(go({}, 3), "landed"); assert.equal(b.alt, 3, "on the room's floor"); b.landing = false; go({ up: 1 }, 2); assert.ok(b.alt < 4.5, "not through its ceiling"); b.alt = 3.8; b.vz = 0; go({ f: 1, yaw: -Math.PI / 2 }, 1); assert.ok(b.x < 9, `and out (${b.x})`); }
console.log("ok fly");
