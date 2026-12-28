// node web/js/ext/game/physics/others.test.mjs: a pot's shards, a dented vehicle with its lost mirror, the player's fallen bike go back by the one rule
import assert from "node:assert/strict";
import fs from "node:fs";
import { BoxGeometry, Mesh, Scene, Vector3 } from "../../../vendor/three/three.module.js";
import { createDebris } from "../world/debris.js";
import { setLoose, stepLoose } from "../drive/crash.js";
import { createVehicleHealth } from "../drive/damage.js";
import { addHit } from "../drive/dents.js";
import { createReturns } from "./returns.js";
import { createOthers } from "./others.js";
const D = JSON.parse(fs.readFileSync(new URL("../../../../data/game/physics.json", import.meta.url))), R = { ...Object.fromEntries(Object.entries(D.rewind).filter(([, v]) => v.v != null).map(([k, v]) => [k, v.v])), far: 40 };
let looked = true, uid = 0, queue = -1e9; const dt = 1 / 30, near = (a, b, e, m) => assert(Math.abs(a - b) < e, `${m}: ${a} ${b}`);
const world = () => {
  const W = { surface: () => 0 }, debris = createDebris(new Scene(), { ground: () => 0 }), S = { px: 20, py: 0, live: { parked: [], car: null, debris, uidOf: (h) => (h.uid ||= ++uid), holdParked() {} }, livingData: { vitals: { state: "ok" } } };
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
{ const { v, run, S } = ride(12, 2); assert(Math.abs(v.fall) > 1.3, "it waits while its rider stands by it"); S.px += 4; run(14); near(v.x, 0, 1e-6, "taken here"); assert.equal(v.fall, 0); assert(!v.health); }
{ const { v, run } = ride(80, 6); assert(v.x > 75 && v.fall === 0 && !v.health, `it stands where it fell: ${v.x} ${v.fall}`); looked = false; run(0.2); near(v.x, 0, 1e-6, "back at its place unseen"); looked = true; }
{ // others queue behind it: up again where it fell, it does not wait for them for ever
  queue = 5; const { v, run } = ride(12, 6); run(6); assert(v.x >= 4.5 && v.fall === 0 && !v.health, `it stands in the queue: ${v.x} ${v.fall}`); looked = false; run(0.2); near(v.x, 0, 1e-6, "and is back unseen"); looked = true; queue = -1e9; }
{ // one that drives on with a mark: it comes out by itself, in turn, the hero's once his clock has run
  const { S, returns, run } = world(), e = { health: createVehicleHealth("sedan") }, v = { kind: "sedan", x: 0, y: 0, h: 0 }; let drawn = 0; S.live.heroes = new Map([[7, e]]); S.live.redress = () => drawn++;
  addHit(e.health, v, { px: 0, py: -0.9, nx: 0, ny: 1, v: 4 }); run(1); addHit(e.health, v, { px: 2, py: 0, nx: -1, ny: 0, v: 4 }); run(R.after - 1); assert.equal(e.health.dents.hits.length, 2); run(3); assert(!e.health && drawn === 2, `${drawn}`);
  e.health = createVehicleHealth("sedan"); returns.hero(); addHit(e.health, v, { px: 0, py: -0.9, nx: 0, ny: 1, v: 4 }); run(R.hero - 1); assert(e.health); run(3); assert(!e.health); }
{ // one of the traffic, struck out of it, and the next one stands where it stood: whole again where it lies, not waiting for ever
  const { S, run } = world(), v = { id: "ai_7", agent: { id: 7 }, kind: "sedan", x: 0, y: 0, h: 0, health: createVehicleHealth("sedan") }; queue = 1; S.live.parked.push(v); run(0.2); addHit(v.health, v, { px: 1, py: -0.9, nx: 0, ny: 1, v: 6 }); setLoose(v, 7, 0, 0, 7);
  run(16); assert(v.x > 2 && !v.health && !v.fall, `it stands whole where it came to rest: ${v.x}`); queue = -1e9; }
{ // shut in on all sides where it lies: it gets up there, slowly, and is back unseen
  queue = 1e9; const { v, run, S } = ride(12, 2); S.px += 4; let jump = 0, was = v.fall; run(18, () => { jump = Math.max(jump, Math.abs(v.fall - was)); was = v.fall; }); assert(v.x > 12 && Math.abs(v.fall) < 1e-6 && jump < 0.15, `up where it lay: ${v.x} ${v.fall} ${jump}`); looked = false; run(0.2); near(v.x, 0, 1e-6, "and back unseen"); looked = true; queue = -1e9; }
{ // parked by its rider with a dent: it stays there, the dent goes, the mirror comes to it
  const { S, run, O } = world(), h = createVehicleHealth("sedan"), st = { kind: "sedan", x: 0, y: 0, h: 0, health: h }; S.live.car = { id: "c", st }; run(0.2); addHit(h, st, { px: 0, py: -0.9, nx: 0, ny: 1, v: 6 });
  const m = S.live.debris.add({ mesh: new Mesh(new BoxGeometry(0.2, 0.1, 0.1)), of: S.live.uidOf(h), mount: [[0.9, 1, 0.5], [0, 0, 0, 1]], kind: "mirror", v: new Vector3(0, 1, 1), w: new Vector3(1, 0, 0) }); run(1.5, () => { st.x += 6 * dt; }); run(10); assert(S.live.debris.list.includes(m), "it waits as long as he rides");
  const v = { id: "c", kind: "sedan", x: st.x, y: 0, h: 0, asRidden: "s", health: h }; S.live.car = null; S.live.parked.push(v); S.px = 0; S.py = 12; let p = null; run(16, () => { if (S.live.debris.list.includes(m)) p = m.p.clone(); });
  assert(!v.health && !S.live.debris.list.length && !O.loose.size); near(v.x, st.x, 1e-6, "it stays"); assert(p.distanceTo(new Vector3(v.x + 0.5, 1, 0.9)) < 0.4 || p.distanceTo(new Vector3(v.x + 0.5, 1, -0.9)) < 0.4, `the mirror came to it: ${p.toArray()} ${v.x}`); }
console.log("others: ok (a pot of 48 shards, dents in turn, the player's bike near and far, a dent in a parked car)");
