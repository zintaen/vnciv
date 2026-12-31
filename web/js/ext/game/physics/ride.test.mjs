// node web/js/ext/game/physics/ride.test.mjs
import assert from "node:assert/strict";
import { watchRide } from "./ride.js";
import { attachLivingState, createVehicle, stepLivingVehicle } from "../drive/vehicle.js";
const R = { slip_after: 0.35, slip_speed: 4, kerb_step: 0.07, kerb_slope: 0.35, kerb_angle: 25, kerb_speed: 3 }, flat = () => 0;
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
assert.equal(ride(5, 0, 0, 0.7, 3, (x, y) => y * 0.4, 12 * deg, 0, -0.8), null, "nor is the mouth of two steep lanes, 40 % aslant");
assert.equal(ride(5, 0, 0, 0.7, 3, (x, y) => Math.max(0, y) * 0.4, 12 * deg, 0, -0.8), null, "nor where it begins");
assert.equal(ride(5, 0, 0, 0.7, 3, (x, y) => y * 0.1 + kerb(x, y), 12 * deg, 0, -0.8), "kerb", "a kerb on a slope is one");
for (const k of [0.12, 0.2, 0.27, 0.32]) assert.equal(ride(5, 0, 0, 0.7, 3, (x, y) => y * k, 12 * deg), null, `nor is a lane of ${k} ridden aslant`);
// ten minutes of ordinary riding by the keys (whole or nothing, a rider who looks every 0.15 s): blocks of 120 m, 6 m wide streets with a kerb of 14 cm, corners, a stop
// now and then: nobody falls, dry or wet. Then what a rider does fall by: the wheel locked in a bend, a kerb met flat.
{ const B = 120, HW = 3, near = (v) => Math.abs(v - Math.round(v / B) * B), high = (x, y) => { const d = Math.min(near(x), near(y)) - HW; return d <= 0 ? 0 : Math.min(1, d / 0.25) * 0.14; }, cap = { scooter: 11, underbone: 13, bicycle: 6 };
  const go = (kind, mu, minutes, extra = null) => {
    let seed = 7; const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32, st = attachLivingState(createVehicle(kind, 0, -1.5, 0)) || null, w = watchRide(R), dt = 1 / 30, falls = []; let dir = [1, 0], at = [B, 0], turn = null, keys = {}, look = 0, stop = 0, turns = 0, m = 0, off = 0;
    for (let i = 0; i < (minutes * 60) / dt; i++) {
      const left = (at[0] - st.x) * dir[0] + (at[1] - st.y) * dir[1]; if (!turn && left < 60) { const k = Math.floor(rnd() * 3) - 1; turn = k ? [-k * dir[1], k * dir[0]] : dir; if (rnd() < 0.15) stop = 2; }
      const k = turn ? dir[0] * turn[1] - dir[1] * turn[0] : 0; // (+1 left, -1 right: they keep right, 1.5 m off the middle)
      if (turn && left < (k > 0 ? 2 : k < 0 ? 5 : 0)) { if (k) turns++; dir = turn; at = [at[0] + dir[0] * B, at[1] + dir[1] * B]; turn = null; }
      if ((look -= dt) <= 0) { look = 0.15; const s = (st.x - at[0]) * dir[0] + (st.y - at[1]) * dir[1], F = Math.max(4, st.v * 0.7), a = Math.atan2(at[1] + dir[1] * (s + F) - dir[0] * 1.5 - st.y, at[0] + dir[0] * (s + F) + dir[1] * 1.5 - st.x) - st.h, e = Math.atan2(Math.sin(a), Math.cos(a));
        const halt = stop > 0 && left < 14, want = halt ? 0 : k ? Math.min(cap[kind], Math.sqrt(16 + 2 * (mu < 0.5 ? 2.5 : 4) * Math.max(0, left - 6))) : Math.abs(e) > 0.35 ? 4 : cap[kind];
        keys = halt && st.v < 0.6 ? { riderSeated: true } : { steer: Math.abs(e) < 0.06 ? 0 : -Math.sign(e), throttle: st.v < want ? 1 : 0, brake: st.v > want + 1 || halt ? 1 : 0, riderSeated: true }; if (halt && st.v < 0.6) stop -= 0.15; }
      const ev = stepLivingVehicle(st, extra?.(st, i * dt) || keys, dt, { mu, now: i * dt * 1000 }), why = ev.some((e) => e.bailOut) ? "thrown" : w.step(st, dt, mu, high); m += Math.abs(st.v) * dt; if (high(st.x, st.y) > 0.1) off += dt;
      if (why) { falls.push([why, (i * dt).toFixed(1), st.v.toFixed(1), st.x.toFixed(1), st.y.toFixed(1)]); if (extra) break; w.over = 0; }
    } return { falls, km: m / 1000, turns, off }; };
  for (const kind of ["scooter", "underbone", "bicycle"]) for (const mu of [0.7, 0.45]) { const q = go(kind, mu, 10); console.log(`ride: 10 min on a ${kind}, ${mu > 0.5 ? "dry" : "wet"}: ${q.km.toFixed(1)} km, ${q.turns} corners, ${q.off.toFixed(0)} s on the pavement, ${q.falls.length} falls ${q.falls.slice(0, 5).join(" ")}`); if (!process.env.ALL) { assert(q.km > 2 && q.turns > 12, "they ride"); assert.equal(q.falls.length, 0, `${kind} ${mu}`); } }
  assert.equal(go("scooter", 0.45, 1, (st, t) => t > 6 && { steer: 1, handbrake: true, riderSeated: true }).falls[0]?.[0], "slip", "the wheel locked in a wet bend");
  assert.equal(go("scooter", 0.7, 1, (st, t) => t > 4 && { steer: st.h > -0.2 ? 0.3 : 0, throttle: 0.3, riderSeated: true }).falls[0]?.[0], "kerb", "drifting onto the kerb");
}
console.log("ride: ok");
