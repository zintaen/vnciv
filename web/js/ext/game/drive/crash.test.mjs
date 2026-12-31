import assert from "node:assert/strict";
import test from "node:test";
import { apart, closePairs, groundOf, liftersOf, pull, stuckFor, BODY, RIDER_KG, boxContact, boxDist, collide, flightFacing, pedThrow, riderThrow, setLoose, stepLoose, DOWN_MU } from "./crash.js";
import { boardPath, createVehicle, modelSteer, stepLivingVehicle } from "./vehicle.js";
import { VEHICLE_SPECS, createDriveState, stepDriveDynamics } from "./specs.js";
import { throwBody, stepRagdollSlide } from "../social/combat.js";
import { createSocialWorld, stepSocialWorld, stepThrown, syncBubble } from "../social/bubble.js";
import { createVitals } from "../social/combat.js";

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a.toFixed(3)} vs ${b}`);
const other = (kind, x, y, h = 0, o = {}) => ({ id: "o", kind, x, y, h, L: BODY[kind][0], W: BODY[kind][1], mass: VEHICLE_SPECS[kind].mass, v: 0, movable: true, ...o });
/** kind at v m/s into a body in its way: → {st, o, ev, v1: its speed right after the blow} (the struck body then moves on, as live.js does). */
function ram(kind, v, o, s = 1.5) {
  const st = createVehicle(kind, 0, 0, 0); st.v = v;
  const all = []; let v1 = null;
  for (let t = 0; t < s; t += 1 / 60) {
    const q = { ...o }, ev = stepLivingVehicle(st, { throttle: 0 }, 1 / 60, { now: 1000 + t * 1000, others: [q] });
    all.push(...ev);
    const e = ev.find((k) => k.type === "struck");
    if (e) { v1 ??= st.v; Object.assign(o, { x: q.x, y: q.y }); setLoose(o, e.vx, e.vy, e.w, e.dv); }
    stepLoose(o, 1 / 60);
  }
  return { st, o, ev: all, v1 };
}

test("steering right turns the model's front wheel, bars and hands right (the model's + is left)", () => {
  for (const kind of Object.keys(VEHICLE_SPECS)) {
    const st = createVehicle(kind, 0, 0, 0); st.v = 4;
    for (let i = 0; i < 20; i++) stepLivingVehicle(st, { throttle: 1, steer: 1 }, 1 / 30, { now: i });
    assert.ok(st.h < 0, `${kind} turns right`);
    assert.ok(modelSteer(st) < -0.05, `${kind}: the front turns the same way (${modelSteer(st)})`);
    if (VEHICLE_SPECS[kind].bike) assert.ok(st.lean > 0, `${kind} leans right`);
  }
});
test("a car and a three-wheeler roll out of the turn, a bike leans into it", () => {
  for (const [kind, max] of [["sedan", 8], ["suv", 8], ["bus", 6], ["bagac", 20], ["xichlo", 8]]) {
    const st = createVehicle(kind, 0, 0, 0); st.v = 6;
    for (let i = 0; i < 50; i++) stepLivingVehicle(st, { throttle: 1, steer: 1 }, 1 / 60, { now: i });
    const roll = ((st.dyn.tipRoll + st.suspRoll + st.roll) * 180) / Math.PI;
    assert.ok(roll < -0.5 && roll > -max, `${kind} turning right rolls ${roll}°`);
  }
  for (const kind of ["scooter", "underbone", "bicycle"]) for (const steer of [1, -1]) {
    const st = createDriveState(kind); st.v = 9;
    for (let i = 0; i < 60; i++) stepDriveDynamics(st, { throttle: 0.6, steer }, 1 / 30);
    const all = st.lean + st.tipRoll, needs = Math.atan((-st.v * st.yawRate) / 9.81);
    assert.ok(all * steer > 0.3 && Math.abs(all - needs) < 0.06 && Math.abs(all) < 0.62, `${kind}: leans as the turn needs, once (${all} / ${needs})`);
  }
});

test("collide keeps the total momentum, with spin; a parting pair is left alone", () => {
  const a = { x: 0, y: 0, vx: 10, vy: 1, w: 0, m: 1320, L: 4.5, W: 1.8 }, b = { x: 2.55, y: 0.8, vx: 0, vy: 0, w: 0, m: 180, L: 2, W: 0.7 };
  const P = () => [a.m * a.vx + b.m * b.vx, a.m * a.vy + b.m * b.vy], p0 = P();
  const c = boxContact({ ...a, h: 0 }, { ...b, h: Math.PI / 2 });
  assert.ok(c && c.nx < -0.9, "touching, pushed back");
  assert.ok(collide(a, b, c) > 9);
  const p1 = P(); near(p1[0], p0[0], 1e-6, "momentum x"); near(p1[1], p0[1], 1e-6, "momentum y");
  assert.ok(b.vx > 3 && a.vx > 8, `the light one is thrown, the heavy one goes on (${b.vx}, ${a.vx})`); assert.ok(Math.abs(b.w) > 0.1, "off its middle it spins");
  assert.ok(collide(a, b, c) <= 0, "now they part");
});
test("a car keeps most of its speed against a motorbike and a bicycle; a bus against a car; not a car against a bus", () => {
  for (const k of ["underbone", "scooter", "bicycle"]) {
    const r = ram("sedan", 12, other(k, 8, 0, Math.PI / 2));
    assert.ok(r.v1 > 10, `sedan 12 → ${k}: ${r.v1}`); assert.ok(r.st.v > 9, `and goes on: ${r.st.v}`);
    assert.ok(r.o.x > 9.5 && Math.abs(r.o.fall) > 1.2, `the ${k} is thrown ahead and down (${r.o.x}, ${r.o.fall})`);
  }
  assert.ok(ram("bus", 12, other("sedan", 11, 0)).v1 > 10);
  const sedan = ram("sedan", 12, other("sedan", 8, 0));
  assert.ok(sedan.v1 > 4 && sedan.v1 < 7, `equal masses share it: ${sedan.v1}`);
  assert.ok(ram("sedan", 12, other("bus", 12, 0)).v1 < 1.5);
  const bike = ram("underbone", 12, other("sedan", 6, 0, Math.PI / 2));
  assert.ok(bike.v1 < 1 && Math.hypot(bike.o.x - 6, bike.o.y) < 0.6, `a motorbike stops against a car (${bike.v1})`);
});
// The target: it slides on by itself v² / 2µg (µ = DOWN_MU) from the speed the car last touched it at, after at most ~5 m
// of being pushed (one pushed along by a point does not stay ahead of it); a bus is wider: ~10 m.
test("a motorbike hit by a car with the throttle held is thrown to a side and slides to rest by itself, even hit dead centre", () => {
  for (const [kind, m] of [["sedan", 5], ["suv", 5], ["bus", 10]]) for (const v of [3, 8, 14]) for (const y of [0, 0.4, -0.8]) for (const h of [0, 0.7, Math.PI / 2]) {
    const x0 = kind === "bus" ? 9 : 5, st = createVehicle(kind, 0, 0, 0), p = { kind: "underbone", x: x0, y, h }; st.v = v; let first = 0, last = 0, vl = 0;
    for (let t = 0; t < 8; t += 1 / 60) {
      const q = other("underbone", p.x, p.y, p.h, { vx: p.vx || 0, vy: p.vy || 0, w: p.w || 0, down: !!p.fall });
      const e = stepLivingVehicle(st, { throttle: 1 }, 1 / 60, { now: 1000 + t * 1000, others: [q] }).find((k) => k.type === "struck");
      if (e) { first ||= t; last = t; vl = st.v; Object.assign(p, { x: q.x, y: q.y }); if (e.dv >= 0.15) setLoose(p, e.vx, e.vy, e.w, e.dv); }
      stepLoose(p, 1 / 60);
    }
    const d = Math.hypot(p.x - x0, p.y - y), most = (vl * vl) / (2 * DOWN_MU * 9.81) + m, at = `${kind} at ${v} m/s, ${y} m off, turned ${h.toFixed(1)}`;
    assert.ok(d < most && !p.loose, `${at}: moved ${d.toFixed(1)} m, at most ${most.toFixed(1)}`);
    assert.ok(last - first < 2.5 && st.v > v, `${at}: pushed ${(last - first).toFixed(1)} s, goes on at ${st.v.toFixed(1)}`);
  }
});
test("bodies are boxes: a car passes a motorbike 1.6 m beside it, a bus a car in the next lane", () => {
  for (const [a, b, d] of [["sedan", "underbone", 1.6], ["bus", "sedan", 3], ["underbone", "bus", 2]]) {
    const st = createVehicle(a, 0, 0, 0); st.v = 8; let ev = [];
    for (let i = 0; i < 90; i++) ev.push(...stepLivingVehicle(st, { throttle: 1 }, 1 / 60, { now: i, others: [other(b, 7, d)] }));
    assert.ok(!ev.some((e) => e.type === "bump"), `${a} beside ${b}`);
  }
  near(boxDist({ x: 0, y: 0, h: Math.PI / 2, L: 4, W: 2 }, 0, 3), 1, 1e-9, "from its nose");
});
test("a struck vehicle slides to rest, a wall stops it, and a slow touch of a traffic vehicle takes nothing from the sim", () => {
  const w = setLoose({ kind: "sedan", x: 0, y: 0, h: 0 }, 6, 0, 0.5); let n = 0;
  while (stepLoose(w, 1 / 60, (x) => x > 3) && n++ < 900);
  assert.ok(n < 600 && w.x < 3.01 && w.v === 0, `${n} ${w.x}`);
  const st = createVehicle("sedan", 0, 0, 0); st.v = 1;
  const ev = stepLivingVehicle(st, {}, 0.05, { others: [other("sedan", 4.45, 0, 0, { minHit: 2.5 })] });
  assert.ok(!ev.some((e) => e.type === "struck") && st.x < 0.01);
});

test("a rider flies on the way they were going, whatever side the blow comes from", () => {
  const head = riderThrow(10, 0, -11, 0); assert.ok(head[0] > 8 && head[1] === 0);
  const side = riderThrow(5, 0, 0, 6); assert.ok(side[0] > 4 && side[1] > 3);
  const st = createVehicle("underbone", 0, 0, 0); st.v = 14; let out = null;
  for (let i = 0; i < 60 && !out; i++) out = stepLivingVehicle(st, { throttle: 0 }, 1 / 60, { now: i, others: [other("sedan", 6, 0.9, 1.2)] }).find((e) => e.bailOut)?.bailOut;
  assert.ok(out && Math.abs(Math.atan2(out.vy, out.vx)) < 0.35, `an oblique hit: thrown ahead (${out?.vx}, ${out?.vy})`);
  const wall = createVehicle("underbone", 0, 0, 0.5); wall.v = 14; out = null;
  for (let i = 0; i < 60 && !out; i++) out = stepLivingVehicle(wall, { throttle: 0 }, 1 / 60, { now: i, hit: (x) => x > 3 }).find((e) => e.bailOut)?.bailOut;
  assert.ok(out, "thrown at a wall"); near(Math.atan2(out.vy, out.vx), 0.5, 0.05, "with the speed it had");
});
test("the body lies along its flight, falls by gravity, and hits what stands in its way at its height", () => {
  assert.deepEqual(flightFacing(5, 0, 0.6), { h: 0, dir: "back" });
  assert.equal(flightFacing(5, 0, Math.PI - 0.2).dir, "front");
  const f = throwBody({ x: 0, y: 0, z: 0.7, vx: 8, vy: 0, vz: 2, h: 0 }).body, car = (x, y, r, z) => z < 1.4 && x > 3 && x < 5;
  let top = 0; for (let i = 0; i < 400 && stepRagdollSlide(f, 1 / 60, car); i++) top = Math.max(top, f.z);
  assert.ok(f.x < 3.01, `stopped by the car (${f.x})`); near(top, 0.7 + 4 / (2 * 9.81), 0.06, "the arc's top");
  const hard = throwBody({ x: 0, y: 0, z: 0.7, vx: 9, vz: 2 }).body; for (let i = 0; i < 400 && stepRagdollSlide(hard, 1 / 60, (x) => x > 3); i++);
  assert.ok(hard.x > 1.8, `it crumples on a wall, no ball (${hard.x})`);
  const thin = throwBody({ x: 0, y: 0, vx: 14, vz: 1 }).body;
  for (let i = 0; i < 100 && stepRagdollSlide(thin, 0.1, (x) => x > 3 && x < 3.4); i++);
  assert.ok(thin.x < 3.01, `no post skipped at 10 fps (${thin.x})`);
});
test("a thrown body knocks into people instead of going through them", () => {
  const w = createSocialWorld({}), me = { id: "me", x: 50, y: 0, yaw: 0, vitals: createVitals() };
  syncBubble(w, { ...me, x: 0 }, [{ id: "a", seed: 1, x: 3, y: 0.1 }], [], 0);
  const b = throwBody({ x: 0, y: 0, vx: 9, vz: 0.5 }).body; let v0 = null;
  for (let i = 0; i < 60; i++) { const v = b.vx; stepThrown(w, b, "me", 1 / 60, null, i); if (v - b.vx > 1.5) v0 ??= b.vx; }
  assert.ok(v0 && v0 < 5.5, "it gives its speed on"); assert.equal(w.npcs.get("a").vitals.state, "knockdown");
});
test("a vehicle knocks down who its body meets, the way it goes (reversing too), and the player on foot", () => {
  const strike = (veh, px, py, foot = false) => {
    const w = createSocialWorld({}), p = { id: "me", x: foot ? px : 90, y: foot ? py : 0, yaw: 0, vitals: createVitals(), vehicleId: null };
    if (!foot) syncBubble(w, { ...p, x: 0 }, [{ id: "a", seed: 1, x: px, y: py }], [], 0);
    w.vehicles.set("v", { id: "v", x: 0, y: 0, h: 0, r: 2.2, controller: "ai", driverId: null, health: { stage: 0 }, ...veh });
    return stepSocialWorld(w, p, 1 / 60, 5000).find((e) => e.type === (foot ? "player_hurt" : "ped_struck"));
  };
  const car = { kind: "sedan", drive: { v: 10, h: 0 } };
  assert.equal(strike(car, 0, 2.2), undefined, "1.3 m off its side: not touched");
  const e = strike(car, 2.3, 0.3); assert.ok(e.vx > 8 && Math.abs(e.vy) < 2);
  assert.ok(strike({ kind: "sedan", drive: { v: -4, h: 0 } }, -2.3, 0).vx < -3, "reversing");
  assert.equal(strike(car, -2.3, 0), undefined, "driving away from them");
  const me = strike(car, 2.3, 0, true); assert.ok(me.kx > 8 && me.kz > 0);
  const t = pedThrow(10, 0, 1320 + RIDER_KG, 1, 0); assert.ok(t.vx < 14 && t.vz <= 4.2);
});
test("the way to a vehicle's saddle goes round it, never through, at no more than a run", () => {
  for (const kind of ["scooter", "sedan", "bus"]) for (let a = 0; a < 6.3; a += 0.4) {
    const v = { kind, x: 10, y: 5, h: 0.7, L: BODY[kind][0], W: BODY[kind][1] }, side = v.W / 2 + 0.3;
    const x0 = v.x + Math.cos(a) * 4.4, y0 = v.y + Math.sin(a) * 4.4; if (boxDist(v, x0, y0) < 0.3) continue;
    const sx = v.x - Math.sin(v.h) * side, sy = v.y + Math.cos(v.h) * side, p = boardPath(x0, y0, sx, sy, v);
    for (let u = 0; u <= 1; u += 0.02) { const [x, y] = p.at(u); assert.ok(boxDist(v, x, y) > 0, `${kind} from ${a.toFixed(1)}: ${u.toFixed(2)}`); }
    const [ex, ey] = p.at(1); near(Math.hypot(ex - sx, ey - sy), 0, 1e-6, "there");
  }
});
test("bikes that go down together: neither lies in another, and whoever lifts one has room", () => { // 200 double falls beside a third that stands, and a post
  const run = (on) => { let seed = 7; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647, r = (a, b) => a + R() * (b - a), out = { deep: 0, bad: 0, legs: 0, post: 0, jump: 0, late: 0 };
    for (let n = 0; n < 200; n++) {
      const bike = (x, y) => ({ kind: ["scooter", "underbone", "bicycle"][Math.floor(R() * 3)], x, y, h: Math.PI / 2 + r(-0.3, 0.3) }), a = bike(0, 0), b = bike(r(0.8, 1.6), r(-1, 1)), st = { ...bike(r(-0.4, 0.8), -2.8), h: Math.PI / 2 }, post = [r(-3, 3), r(1.5, 3)], all = [a, b, st];
      const solid = (x, y, q) => Math.hypot(x - post[0], y - post[1]) < q + 0.06; for (const w of [a, b]) setLoose(w, r(-4, 4), r(-2, 4), r(-2, 2), 3); let t = 0;
      for (; t < 8 && (a.loose || b.loose); t += 1 / 60) for (const w of [a, b]) if (w.loose) { const x = w.x, y = w.y, v = Math.hypot(w.vx, w.vy); stepLoose(w, 1 / 60, solid); if (on) apart(w, all.filter((q) => q !== w), 1 / 60, solid); out.jump = Math.max(out.jump, Math.hypot(w.x - x, w.y - y) - v / 60); }
      const D = Math.max(...[[a, b], [a, st], [b, st]].map(([p, q]) => boxContact(groundOf(p), groundOf(q))?.depth || 0)), T = Math.max(boxContact(liftersOf(a), groundOf(b))?.depth || 0, boxContact(liftersOf(b), groundOf(a))?.depth || 0);
      out.deep = Math.max(out.deep, D); out.bad += D > 0.03; out.legs += T > 0.03; out.post += [a, b].some((w) => solid(liftersOf(w).x, liftersOf(w).y, 0.36)); out.late = Math.max(out.late, t); }
    return out; };
  const was = run(false), is = run(true); if (process.env.WHY) console.log("before", was, "after", is);
  assert.ok(was.bad > 50 && is.deep < 0.03 && is.legs === 0 && is.jump < 0.05 && is.late < 6, JSON.stringify(is));
});
test("a post stands where the bike is to be lifted: it is pulled clear, and nobody waits 20 s", () => { // 200 bikes that lie with a post in the lifter's place, the lifter kept 0.36 m from it
  let seed = 3, worst = 0, far = 0; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 200; n++) {
    const w = { kind: "scooter", x: 0, y: 0, h: R() * 6.28, fall: R() < 0.5 ? 1.4 : -1.4 }, place = () => { const q = liftersOf(w); return { x: q.x + 0.25 * Math.cos(q.h), y: q.y + 0.25 * Math.sin(q.h) }; }, a0 = place(), g = R() * 6.28, post = [a0.x + 0.2 * Math.cos(g), a0.y + 0.2 * Math.sin(g)], solid = (x, y, r) => Math.hypot(x - post[0], y - post[1]) < r + 0.06;
    const out = Math.atan2(a0.y - w.y, a0.x - w.x), man = { x: post[0] + 0.6 * Math.cos(out), y: post[1] + 0.6 * Math.sin(out) }; let t = 0, at = a0;
    for (; t < 20; t += 1 / 30) { at = place(); if (Math.hypot(at.x - man.x, at.y - man.y) < 0.5) break; const s = stuckFor(man, at, t * 1000), d = Math.hypot(man.x - at.x, man.y - at.y); if (s > 3) pull(w, ((man.x - at.x) / d) * 0.017, ((man.y - at.y) / d) * 0.017, [], solid); if (s > 10 && d < 1.3) break; }
    worst = Math.max(worst, t); far = Math.max(far, Math.hypot(w.x, w.y)); }
  if (process.env.WHY) console.log("longest wait", worst, "pulled at most", far); assert.ok(worst < 20 && far <= 0.9, `${worst} ${far}`);
});

test("the pairs of vehicles that can touch: the same as each compared with each, in the same order, and few in a jam of hundreds", () => {
  let u = 7; const r = () => (u = (u * 16807) % 2147483647) / 2147483647, A = Array.from({ length: 900 }, () => ({ x: r() * 400 - 200, y: r() * 60, len: r() < 0.1 ? 10 : 1.9 })), P = closePairs(A, (a) => a.len), all = [];
  for (let i = 0; i < A.length; i++) for (let k = i + 1; k < A.length; k++) if (Math.hypot(A[i].x - A[k].x, A[i].y - A[k].y) < (A[i].len + A[k].len) / 2 + 4) all.push([i, k]);
  assert.deepEqual(P, all); assert.ok(P.length < 900 * 899 / 2 / 20, `${P.length} pairs`); assert.deepEqual(closePairs([], () => 0), []);
});
