// node web/js/ext/game/drive/blow.test.mjs — one energy per blow (docs/DAMAGE.md)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { burns, CONCRETE, handling, kerbBlow, lostEnergy, meetRooted, setHurt, shareBlow, stiffOf, trunk, tube, kerbBetween, wheelsAt } from "./blow.js";
import { boxContact, collide, BODY } from "./crash.js";
import { addHit, hurtWheel } from "./dents.js";
import { createVehicleHealth, DMG_STAGE, flamesOf, stepVehicleHealth, wearOf, applyVehicleDamage } from "./damage.js";
import { createVehicle, stepLivingVehicle } from "./vehicle.js";

setHurt(JSON.parse(readFileSync(new URL("../../../../data/game/hurt.json", import.meta.url))));
const M = JSON.parse(readFileSync(new URL("../../../../data/game/physics.json", import.meta.url))).materials, Y = M.steel.yield.v, S = M.wood.strength.v;
const near = (a, b, d, m) => assert.ok(Math.abs(a - b) <= d, `${m}: ${a.toFixed(3)}, wanted ${b}`), kmh = (v) => v / 3.6;
{ // the pairs of the table at 60 km/h
  const pair = (a, b, v = 60) => shareBlow(lostEnergy((a.m * b.m) / (a.m + b.m), kmh(v)), a, b), car = { kind: "sedan", m: 1320 }, bus = { kind: "bus", m: 12000 }, bike = { kind: "scooter", m: 115 };
  const [c1, c2] = pair(car, car); near(c1, 8.2, 0.1, "car, car"); near(c1, c2, 1e-9, "alike");
  const [c, b] = pair(car, bus); near(c, 14.9, 0.3, "car into bus"); near(b, 1.6, 0.2, "the bus");
  const [r, s] = pair({ kind: "scooter", m: 180 }, car); near(r, 11.8, 0.4, "motorbike"); near(s, 3.7, 0.4, "the car it ran into");
  for (const q of [car, bus, bike]) for (const w of [car, bus, bike]) assert.ok(Math.max(...pair(q, w, 5)) < 2, `at 5 km/h only a scratch: ${q.kind} ${w.kind}`);
}
{ // energy before = after + taken in, for a square and a slanting blow (friction left out of it)
  for (const [ka, ma, kb, mb, turn] of [["sedan", 1320, "sedan", 1320, 0], ["sedan", 1320, "bus", 12000, 0.35], ["scooter", 180, "sedan", 1320, 0.35], ["sedan", 1320, "scooter", 115, 0]]) {
    const a = { x: 0, y: 0, h: 0, vx: 10, vy: 0, w: 0, m: ma, L: BODY[ka][0], W: BODY[ka][1] }, b = { x: BODY[ka][0] / 2 + BODY[kb][0] / 2 - 0.05, y: 0.2, h: turn, vx: 0, vy: 0, w: 0, m: mb, L: BODY[kb][0], W: BODY[kb][1] };
    const E = (q) => 0.5 * q.m * (q.vx ** 2 + q.vy ** 2) + ((q.m * (q.L ** 2 + q.W ** 2)) / 24) * q.w ** 2, E0 = E(a), c = boxContact(a, b), v = collide(a, b, c, 0.15, 0), [ua, ub] = shareBlow(lostEnergy(c.mu, v), { kind: ka, m: ma }, { kind: kb, m: mb });
    near((E(a) + E(b) + 0.5 * ma * ua ** 2 + 0.5 * mb * ub ** 2) / E0, 1, 0.1, `${ka} ${kb}`);
  }
}
{ // posts and trees give way by degrees, and the vehicle is hurt no more than they hold
  const car = { kind: "sedan", m: 1320 }, lamp = tube(0.168, 0.004, Y), at = (t, v, a = car) => meetRooted(a, t, kmh(v));
  assert.ok(!at(lamp, 5).bend && at(lamp, 5).keeps === 0, "5 km/h: nothing"); const q = at(lamp, 20); near((q.bend * 180) / Math.PI, 34, 2, "bent"); assert.ok(!q.down && q.keeps === 0);
  const r = at(lamp, 50); assert.ok(r.down); near(r.keeps * 50, 40, 1, "goes on"); near(r.own, 2.7, 0.1, "its own"); assert.ok(at(tube(0.06, 0.003, Y), 20).down && !at(tube(0.22, 0.006, Y), 40).down);
  assert.ok(at(CONCRETE, 30).down && !at(CONCRETE, 20).down && !at(trunk(0.4, S), 60).down && !at(trunk(0.6, S), 120).down && at(trunk(0.2, S), 30).down && at(trunk(0.1, S), 20).down && at(trunk(0.4, S), 70).bend > 0);
  assert.ok(!at({ ...lamp, kept: true }, 100).bend && at({ ...lamp, kept: true }, 100).own === kmh(100), "a kept one takes no mark, the vehicle all of it");
  for (const t of [lamp, trunk(0.2, S), CONCRETE]) for (const v of [15, 30, 60]) { const o = at(t, v), E = 660 * kmh(v) ** 2, took = 660 * o.own ** 2 + 660 * (o.keeps * kmh(v)) ** 2; assert.ok(took <= E * 1.0001 && (!o.keeps || E - took >= t.flat * 0.999), "no energy from nowhere"); }
  assert.ok(stiffOf("bus", 12000, 0.2) > stiffOf("sedan", 1320, 0.2));
}
{ // blow → parts → driving; burst tyres pull to their own side; the same blow twice is the same; no fire at 5 km/h
  const car = { x: 0, y: 0, h: 0, kind: "sedan" }, bike = { x: 0, y: 0, h: 0, kind: "scooter" }, hit = (veh, q) => { const h = createVehicleHealth(veh.kind); addHit(h, veh, q); return h; };
  const f = (v, y = 0, x = 2.25) => ({ px: x, py: y, nx: -1, ny: 0, v });
  assert.deepEqual(Object.values(hit(car, f(1.4)).dents.parts), [], "5 km/h: a scratch"); const m = hit(car, f(9)); assert.equal(m.dents.parts.bonnet, 2); assert.equal(m.dents.parts.bumper_f, 3); assert.equal(handling(m, "sedan").power, 0.8);
  assert.deepEqual(hit(car, f(13, 0.8)).dents, hit(car, f(13, 0.8)).dents); const L = handling(hit(car, f(13, 0.8)), "sedan"), R = handling(hit(car, f(13, -0.8)), "sedan"); assert.ok(L.steer < -0.1 && R.steer > 0.1 && L.cap < 12 && L.grip < 0.9);
  const fork = hit(bike, f(12, 0, 1)); assert.ok(handling(fork, "scooter").stuck); assert.ok(!handling(hit(bike, f(7, 0, 1)), "scooter").stuck);
  const st = Object.assign(createVehicle("scooter"), { health: fork }); for (let i = 0; i < 60; i++) stepLivingVehicle(st, { throttle: 1 }, 1 / 60, { now: i * 17 }); assert.ok(Math.abs(st.v) < 0.01, "a bent fork: the gas does nothing");
  for (const [w, s] of [["fl", 1], ["fr", -1]]) { const t = Object.assign(createVehicle("sedan"), { v: 8, vx: 8, health: createVehicleHealth("sedan") }); t._syncV = 8; hurtWheel(t.health, w, 2); for (let i = 0; i < 120; i++) stepLivingVehicle(t, { throttle: 0.5 }, 1 / 60, { now: i * 17 }); assert.ok(t.h * s > 0.05, `${w} pulls to its side: ${t.h}`); }
}
{ // fire: 40 s, first smoke; lying on its side never burns; engine and tank at once
  const h = createVehicleHealth("sedan"); applyVehicleDamage(h, wearOf(h, 17.1)); assert.equal(h.stage, DMG_STAGE.FIRE); let t = 0; const seen = []; while (!h.exploded) { stepVehicleHealth(h, 0.1); t += 0.1; const k = flamesOf(h); if (seen.at(-1) !== k) seen.push(k); } near(t, 40, 0.2, "burns"); assert.deepEqual(seen.slice(0, 3), [0, 1, 2]);
  assert.equal(burns("sedan", "F", 12), "smoke"); assert.equal(burns("sedan", "L", 30), null); assert.equal(burns("scooter", "L", 21), "blast"); assert.equal(wearOf(createVehicleHealth("sedan"), 1.9), 0);
}
assert.ok(kerbBlow("sedan", 0.12, 3.2) === 2 && kerbBlow("sedan", 0.12, 2) === 0 && kerbBlow("sedan", 0.08, 4) === 0 && kerbBlow("bus", 0.12, 4) === 0 && kerbBlow("scooter", 0.12, 7) === 1);
assert.ok(!/Math\.random|rng/.test(["blow.js", "dents.js", "damage.js"].map((n) => readFileSync(new URL(n, import.meta.url), "utf8")).join("")), "no random number in the rule");
{ // a kerb 12 cm high along x = 1, and a ramp that is none
  const k = kerbBetween((x) => (x > 1 ? 0.12 : 0), 0.8, 0, 1.2, 0.3); assert.ok(Math.abs(k.h - 0.12) < 1e-9 && k.nx > 0.98); assert.equal(kerbBetween((x) => x * 0.2, 0, 0, 0.5, 0), null, "a slope"); assert.equal(kerbBetween((x) => (x > 1 ? 0 : 0.12), 0.8, 0, 1.2, 0), null, "down it");
  assert.deepEqual(wheelsAt({ kind: "sedan", x: 0, y: 0, h: Math.PI / 2 }, [4, 2]).map(([n, x, y]) => [n, Math.sign(Math.round(x * 9)), Math.sign(Math.round(y * 9))]), [["fl", -1, 1], ["fr", 1, 1], ["rl", -1, -1], ["rr", 1, -1]]);
}
{ // the player's own bicycle past riding: it goes when they do not look, are far, or after 30 s (small within a second), never while it moves; one that still rides stays theirs
  const { spent, wreckStays } = await import("./blow.js"), lies = { moving: false, seen: true, far: 3, s: 5 };
  assert.ok(!spent(null, "bicycle") && !spent({ dents: { parts: { fork: 1 } } }, "bicycle") && spent({ dents: { parts: { fork: 2 } } }, "bicycle") && spent({ exploded: true }, "bicycle") && spent({ stage: 3 }, "bicycle"));
  assert.equal(wreckStays(lies), 1); assert.equal(wreckStays({ ...lies, seen: false }), 0); assert.equal(wreckStays({ ...lies, far: 26 }), 0); assert.equal(wreckStays({ ...lies, s: 30 }), 1); assert.ok(Math.abs(wreckStays({ ...lies, s: 30.5 }) - 0.5) < 1e-9); assert.equal(wreckStays({ ...lies, s: 31 }), 0);
  for (const o of [{ seen: false }, { far: 99 }, { s: 99 }]) assert.equal(wreckStays({ ...lies, ...o, moving: true }), 1, "not while it slides or they are thrown off it"); }
console.log("blow ok");
