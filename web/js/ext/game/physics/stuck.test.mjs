// node web/js/ext/game/physics/stuck.test.mjs
import assert from "node:assert/strict";
import { watchStuck } from "./stuck.js";
const dt = 1 / 30;
/** Tries `dirs` headings 0.7 s each in a round pen of radius R; the time it is due, or null. */
const tries = (R, n, inside = false) => { const w = watchStuck(); let x = 0, y = 0; for (let k = 0; k < n; k++) for (let i = 0; i < 21; i++) { const a = (k * Math.PI) / 4, nx = x + Math.sin(a) * 1.4 * dt, ny = y + Math.cos(a) * 1.4 * dt; if (Math.hypot(nx, ny) < R) { x = nx; y = ny; } if (w.step(x, y, a, 1.4, inside, dt, 2.5)) return (k * 21 + i) * dt; } return null; };
assert.ok(tries(0.02, 8) < 3.5, "held on all sides");
assert.ok(tries(0.25, 24) < 8, "a small pen");
assert.equal(tries(50, 24), null, "free ground, walking about");
{ const w = watchStuck(); for (let i = 0; i < 300; i++) assert.ok(!w.step(0, 0, 1, 1.4, false, dt, 2.5), "pushing on in one direction is no trap"); }
{ const w = watchStuck(); let due = false; for (let i = 0; i < 90; i++) due ||= w.step(0, 0, null, 0, true, dt, 2.5); assert.ok(due, "inside a solid, without a key"); w.moved(3, 0); assert.equal(w.away, 1, "further off the next time"); }
console.log("stuck: ok");
