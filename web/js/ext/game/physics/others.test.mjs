// node web/js/ext/game/physics/others.test.mjs: a pot's shards and nobody's vehicle go back by the one rule, as they were before the blow; whose people are there keeps its place and its damage
import assert from "node:assert/strict";
import fs from "node:fs";
import { BoxGeometry, Mesh, Scene, Vector3 } from "../../../vendor/three/three.module.js";
import { createDebris } from "../world/debris.js";
import { setLoose, stepLoose } from "../drive/crash.js";
import { createVehicleHealth, FIRE_COUNTDOWN_S, stepVehicleHealth } from "../drive/damage.js";
import { addHit } from "../drive/dents.js";
import { createReturns } from "./returns.js";
import { createOthers } from "./others.js";
const D = JSON.parse(fs.readFileSync(new URL("../../../../data/game/physics.json", import.meta.url))), R = { ...Object.fromEntries(Object.entries(D.rewind).filter(([, v]) => v.v != null).map(([k, v]) => [k, v.v])), far: 40 };
let looked = true, uid = 0, queue = -1e9, lane = false, far = 0; const dt = 1 / 30, near = (a, b, e, m) => assert(Math.abs(a - b) < e, `${m}: ${a} ${b}`);
const world = () => {
  const W = { surface: () => 0, space: { clear: (x) => (far && x > far ? x - far : lane ? -1 : 1) } }, debris = createDebris(new Scene(), { ground: () => 0 }), S = { px: 20, py: 0, live: { parked: [], car: null, debris, uidOf: (h) => (h.uid ||= ++uid), holdParked() {} }, livingData: { vitals: { state: "ok" }, world: { npcs: new Map() } } };
  const returns = createReturns(R, (x) => (x < queue ? "person" : null)), O = createOthers(S, W, R, returns, () => !looked); let now = 0;
  const run = (s, f) => { for (let i = 0; i < s * 30; i++) { for (const p of S.live.parked) if (p.loose) stepLoose(p, dt); f?.(i * dt); now += dt; O.step(now, dt); returns.step(dt); debris.update(dt, S.px, -S.py, () => looked); } };
  return { S, O, debris, returns, run };
};
{ // a smashed pot: 48 shards and the plant; whole again, once, and only after all of them are there
  const { debris, O, run } = world(), home = new Vector3(3, 0.4, 0); let back = 0, left = 1; const it = () => { if (--left <= 0) back++; };
  debris.burst(3, 0.25, 0, 3, 0, 26, "#aa5533", 0.45, 3.2, home); debris.burst(3, 0.2, 0, 2, 0, 22, "#3b2a1c", 0.4, 2, home);
  debris.add({ mesh: new Mesh(new BoxGeometry(0.3, 0.5, 0.3)), home, of: home, back: it, kind: "pot_plant", v: new Vector3(3, 1, 0), w: new Vector3(1, 0, 2) }).p.set(3, 0.5, 0);
  run(3); assert.equal(O.loose.size, 49); assert.equal(back, 0); const S0 = debris.splinters.filter((q) => q.t > 0), far = Math.max(...S0.map((q) => q.x)); assert(far > 4);
  run(16); assert.equal(back, 1); assert.equal(O.loose.size, 0); assert.equal(debris.list.length, 0); assert(debris.splinters.every((q) => q.t <= 0));
  debris.burst(3, 0.25, 0, 3, 0, 20, "#aa5533", 0.45, 3.2, home); debris.later(home, () => back++); run(20); assert.equal(back, 2, "nothing but shards"); }
{ // struck twice: the dents leave in the opposite order, each when its blow is undone; the mirror is off till then
  const { S, O, debris, run } = world(), v = { id: "p1", kind: "sedan", x: 0, y: 0, h: 0.3, health: createVehicleHealth("sedan") }; S.live.parked.push(v); run(1); assert.equal(O.loose.size, 0);
  const hit = () => { addHit(v.health, v, { px: v.x, py: v.y - 0.9, nx: 0, ny: 1, v: 6 }); v.health.hp -= 10; }; hit(); setLoose(v, 0.5, 4, 0.8, 4);
  const m = debris.add({ mesh: new Mesh(new BoxGeometry(0.2, 0.1, 0.1)), of: S.live.uidOf(v.health), mount: [[0.9, 1, 0.5], [0, 0, 0, 1]], kind: "mirror", v: new Vector3(1, 1, 2), w: new Vector3(1, 1, 0) });
  run(0.5); addHit(v.health, v, { px: v.x + 2, py: v.y, nx: -1, ny: 0, v: 7 }); run(4); assert(!v.loose && Math.hypot(v.x, v.y) > 0.8 && v.health.dents.hits.length === 2);
  const seen = []; let jump = 0, last = null; run(16, () => { const n = v.health?.dents?.hits.length || 0; if (seen.at(-1) !== n) seen.push(n); if (last) jump = Math.max(jump, Math.hypot(v.x - last[0], v.y - last[1])); last = [v.x, v.y]; });
  assert.deepEqual(seen, [2, 1, 0]); near(v.x, 0, 1e-6, "x"); near(v.h, 0.3, 1e-6, "h"); assert(jump < 0.4, `jump ${jump}`); assert(!v.health && !debris.list.includes(m) && !O.loose.size); }
const ride = (far, away) => { // the player takes a bike, rides `far` m, falls off it, walks `away` m from it
  const w = world(), { S, run } = w, h = createVehicleHealth("scooter"), st = { kind: "scooter", x: 0, y: 0, h: 0, v: 0, health: h }; S.live.car = { id: "b", st }; run(0.2); run(far / 8, () => { st.x += 8 * dt; });
  const v = setLoose({ id: "b", kind: "scooter", x: st.x, y: st.y, h: 0, asRidden: "s", health: h }, 5, 0, 1, 5); addHit(h, v, { px: v.x + 1, py: 0, nx: -1, ny: 0, v: 5 }); S.live.car = null; S.live.parked.push(v); S.px = v.x; run(3); assert(Math.abs(v.fall) > 1.3); S.px = v.x + away; run(14); return { ...w, v }; };
const hits = (v) => v.health?.dents?.hits.length || 0;
{ // theirs: it lies where it fell, as it is, whether they stand by it or walk off; too long in a lane and it is stood up there, and the dent stays
  lane = true; const { v, run, S, O } = ride(12, 2), x = v.x; assert(Math.abs(v.fall) > 1.3 && !O.loose.has(v), "time does not take it"); S.px += 40; run(R.latest - 20); assert(Math.abs(v.fall) > 1.3, "not before its time");
  let jump = 0, was = v.fall; run(8, () => { jump = Math.max(jump, Math.abs(v.fall - was)); was = v.fall; }); assert(v.fall === 0 && jump < 0.15, `up where it lay: ${v.fall} ${jump}`); near(v.x, x, 1e-6, "it has not moved"); assert.equal(hits(v), 1); lane = false; }
{ // its rider still lies there, then a bike beside it is lifted: the time they have begins when they can lift it
  lane = true; const { v, run, S } = ride(12, 2), n = { rides: "b", vitals: { state: "knockdown" } }; S.livingData.world = { npcs: new Map([["n", n]]) }; run(R.latest + 5); assert(Math.abs(v.fall) > 1.3, "nobody could lift it yet");
  n.vitals.state = "ok"; let turn = true; S.live.beside = () => turn; run(R.latest + 5); assert(Math.abs(v.fall) > 1.3, "not their turn yet"); turn = false; run(R.latest - 5); assert(Math.abs(v.fall) > 1.3, "their time runs"); run(8); assert(v.fall === 0, "too long: it is stood up"); lane = false; }
{ const { v, run } = ride(12, 6); run(R.latest); assert(Math.abs(v.fall) > 1.3, "beside the lanes it is in nobody's way"); run(R.kerb - R.latest); assert(v.fall === 0 && hits(v) === 1); }
{ // ridden far and left: stood up where it fell, and back where it was taken once nobody looks, no better than it was left
  lane = true; const { v, run } = ride(80, 6); run(R.latest); assert(v.x > 75 && v.fall === 0 && hits(v) === 1, `it stands where it fell: ${v.x} ${v.fall}`); looked = false; queue = 5; run(0.2); assert(v.x > 75, "not into those who stand at its place"); queue = -1e9; run(0.2); near(v.x, 0, 1e-6, "back at its place unseen"); assert.equal(hits(v), 1); looked = true; lane = false; }
{ // one of the traffic, its rider knocked off and coming back: time leaves it to them, they lift it and it drives on dented; it burns out and they cannot: time takes it, whole as before the blow
  const { S, O, run } = world(), v = { id: "ai_7", agent: { id: 7 }, kind: "scooter", x: 0, y: 0, h: 0, health: createVehicleHealth("scooter") }, n = { rides: "ai_7" }; S.livingData.world.npcs.set(1, n); S.live.parked.push(v); run(0.2);
  addHit(v.health, v, { px: 1, py: 0, nx: -1, ny: 0, v: 6 }); setLoose(v, 7, 0, 1, 7); run(R.after + 6); const x = v.x; assert(x > 2 && Math.abs(v.fall) > 1.3 && hits(v) === 1 && !O.loose.has(v), `it waits for its rider: ${x} ${v.fall}`);
  v.hand = {}; run(3); Object.assign(v, { fall: 0, hand: null }); run(20); near(v.x, x, 1e-6, "lifted where it lay"); assert.equal(hits(v), 1, "and no better for it");
  Object.assign(v.health, { exploded: true, stage: 4, hp: 0 }); setLoose(v, 5, 0, 1, 5); run(20); assert(hits(v) === 1 && !v.health.exploded && v.health.hp > 0 && !v.fall && !O.loose.size, `the wreck is as it was before it blew up, dent and all: ${hits(v)} ${v.fall}`); near(v.x, x, 1e-6, "where it stood");
  addHit(v.health, v, { px: 1, py: 0.2, nx: -1, ny: 0, v: 6 }); setLoose(v, 7, 0, 1, 7); run(1); n.rides = null; run(20); assert(hits(v) === 1 && !v.fall, "its rider has gone: nobody's, so time's"); near(v.x, x, 1e-6, "home"); }
for (const kind of ["burns", "wreck", "smokes"]) { // its rider stands by it and may not lift one that burns or is a wreck: time gives it back within 60 s, whole; one that only smokes is theirs to lift, black smoke too
  const { S, run } = world(), v = { id: "ai_7", agent: { id: 7 }, kind: "scooter", x: 0, y: 0, h: 0, health: createVehicleHealth("scooter") }; S.livingData.world.npcs.set(1, { rides: "ai_7" }); S.live.parked.push(v); run(0.2);
  addHit(v.health, v, { px: 1, py: 0, nx: -1, ny: 0, v: 6 }); Object.assign(v.health, kind === "burns" ? { hp: v.health.maxHp * 0.1, stage: 3, burnTimer: FIRE_COUNTDOWN_S } : kind === "wreck" ? { hp: 0, stage: 4, exploded: true } : { hp: v.health.maxHp * 0.3, stage: 2 }); setLoose(v, 7, 0, 1, 7);
  let t = 0, done = 0; run(60, () => { t += dt; if (v.health && !v.loose) stepVehicleHealth(v.health, dt); if (!done && !v.fall && !v.loose && !(v.health?.stage >= 3)) done = t; });
  if (kind === "smokes") assert(!done && Math.abs(v.fall) > 1.3 && v.health.stage === 2, "left to its rider"); else assert(done > 0 && done < 60 && near(v.x, 0, 1e-6, "home") === undefined, `${kind}: back after ${done} s`); if (process.env.WHY) console.log(kind, done); }
{ // thrown so far off the road that its rider cannot ride it on from there: time brings it home, as it was before the blow, and there they get on
  const { S, O, run } = world(), v = { id: "ai_7", agent: { id: 7 }, kind: "scooter", x: 0, y: 0, h: 0, health: createVehicleHealth("scooter") }; S.livingData.world.npcs.set(1, { rides: "ai_7" }); S.live.parked.push(v); run(0.2); far = 3;
  addHit(v.health, v, { px: 1, py: 0, nx: -1, ny: 0, v: 6 }); setLoose(v, 12, 0, 1, 12); run(1); assert(O.loose.has(v), "time has it"); run(R.after + 14); near(v.x, 0, 1e-6, "home"); assert(!v.fall && !v.health && !O.loose.size, `whole, as before: ${v.fall}`); far = 0; }
{ // one of the traffic, struck out of it by nobody's fault, nobody comes, and the next one stands where it stood: whole again where it lies, not waiting for ever
  const { S, run } = world(), v = { id: "ai_7", agent: { id: 7 }, kind: "sedan", x: 0, y: 0, h: 0, health: createVehicleHealth("sedan") }; queue = 1; S.live.parked.push(v); run(0.2); addHit(v.health, v, { px: 1, py: -0.9, nx: 0, ny: 1, v: 6 }); setLoose(v, 7, 0, 0, 7);
  run(16); assert(v.x > 2 && !v.health && !v.fall, `it stands whole where it came to rest: ${v.x}`); queue = -1e9; }
{ // a dent in a vehicle that stands stays; knocked away later it comes home as it was before that blow: with the old dent, without the new one
  const { S, O, run } = world(), v = { id: "p1", kind: "sedan", x: 0, y: 0, h: 0.3, health: createVehicleHealth("sedan") }; S.live.parked.push(v); run(1); addHit(v.health, v, { px: v.x, py: v.y - 0.9, nx: 0, ny: 1, v: 6 }); v.health.hp -= 10;
  run(R.hero + 6); assert(hits(v) === 1 && !O.loose.size, "no healing in place"); addHit(v.health, v, { px: v.x + 2, py: v.y, nx: -1, ny: 0, v: 7 }); v.health.hp -= 10; setLoose(v, 0.5, 4, 0.8, 4); run(20);
  near(v.x, 0, 1e-6, "x"); assert(hits(v) === 1 && v.health.hp === v.health.maxHp - 10 && !O.loose.size, `as before the blow: ${hits(v)} ${v.health.hp}`);
  Object.assign(v.health, { exploded: true, stage: 4, hp: 0 }); S.py = 12; run(1); assert(O.loose.has(v), "a wreck that stands: time's"); run(12); assert(hits(v) === 1 && !v.health.exploded && v.health.hp === v.health.maxHp - 10, "and again no better than before"); }
{ // one that drives on with a mark keeps it (it is whole again when it comes by the next time: live.js)
  const { S, run } = world(), e = { health: createVehicleHealth("sedan") }, v = { kind: "sedan", x: 0, y: 0, h: 0 }; S.live.heroes = new Map([[7, e]]); addHit(e.health, v, { px: 0, py: -0.9, nx: 0, ny: 1, v: 4 }); run(R.hero + 6); assert.equal(e.health.dents.hits.length, 1); }
{ // parked by the player with a dent: it stays there, the dent stays; the mirror lies in the street until nobody looks
  const { S, run, O } = world(), h = createVehicleHealth("sedan"), st = { kind: "sedan", x: 0, y: 0, h: 0, health: h }; S.live.car = { id: "c", st }; run(0.2); addHit(h, st, { px: 0, py: -0.9, nx: 0, ny: 1, v: 6 });
  const m = S.live.debris.add({ mesh: new Mesh(new BoxGeometry(0.2, 0.1, 0.1)), of: S.live.uidOf(h), mount: [[0.9, 1, 0.5], [0, 0, 0, 1]], kind: "mirror", v: new Vector3(0, 1, 1), w: new Vector3(1, 0, 0) }); run(1.5, () => { st.x += 6 * dt; }); run(10); assert(S.live.debris.list.includes(m), "it lies there while he rides on");
  const v = { id: "c", kind: "sedan", x: st.x, y: 0, h: 0, asRidden: "s", health: h }; S.live.car = null; S.live.parked.push(v); S.px = 0; S.py = 12; run(R.kerb + 6); assert(v.health === h && hits(v) === 1 && S.live.debris.list.includes(m), "time never makes it better"); near(v.x, st.x, 1e-6, "it stays");
  looked = false; run(0.2); looked = true; assert(!S.live.debris.list.includes(m) && !O.loose.size && hits(v) === 1, "the mirror is gone unseen, the dent is not"); }
console.log("others: ok (a pot of 48 shards, dents in turn, theirs lies and keeps its damage, nobody's comes home as before the blow, a dent that stands stays)");
