// node web/js/ext/game/physics/ride.test.mjs
import assert from "node:assert/strict";
import { watchRide } from "./ride.js";
const R = { slip_after: 0.35, slip_speed: 4, kerb_step: 0.07, kerb_angle: 25, kerb_speed: 3 }, flat = () => 0;
/** Rides at v, turning with `lat` m/s², braking with `dec`; the first event within `t` s. */
const ride = (v, lat, dec, mu, t = 2, high = flat, h = 0, x = 0, y = 0) => { const w = watchRide(R), st = { v, x, y, h, yawRate: 0 }; for (let i = 0; i < t * 60; i++) { st.yawRate = lat / Math.max(1, st.v); const e = w.step(st, 1 / 60, mu, high); if (e) return e; st.v = Math.max(0, st.v - dec / 60); st.x += Math.cos(h) * st.v / 60; st.y += Math.sin(h) * st.v / 60; } return null; };
assert.equal(ride(10, 6, 0, 0.7), null, "a full bend on a dry road holds");
assert.equal(ride(10, 6, 0, 0.45), "slip", "the same bend on a wet road does not");
assert.equal(ride(10, 3.5, 0, 0.45), null, "taken gently it does");
assert.equal(ride(12, 6, 6, 0.7), "slip", "braking hard in a bend");
assert.equal(ride(12, 0, 6, 0.7), null, "braking hard, straight on");
assert.equal(ride(3, 6, 0, 0.45), null, "too slow to slip");
const kerb = (x, y) => (y > 0.1 ? 0.15 : 0), deg = Math.PI / 180;
assert.equal(ride(5, 0, 0, 0.7, 3, kerb, 12 * deg, 0, -0.8), "kerb", "a kerb at 12 degrees");
assert.equal(ride(5, 0, 0, 0.7, 3, kerb, 80 * deg, 0, -4), null, "straight up a kerb");
assert.equal(ride(2, 0, 0, 0.7, 3, kerb, 12 * deg, 0, -0.8), null, "slowly");
assert.equal(ride(5, 0, 0, 0.7, 3, (x) => x * 0.1, 0), null, "a slope is no kerb");
console.log("ride: ok");
