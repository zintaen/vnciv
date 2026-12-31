// node web/js/ext/game/drive/dents.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addHit, crushOf, hornOf, lampsHit, layDown, mirrorUnder, MAX_HITS } from "./dents.js";
import { setHurt } from "./blow.js";
import { createVehicleHealth } from "./damage.js";
import { repairVehicle } from "../economy.js";

const HURT = JSON.parse(readFileSync(new URL("../../../../data/game/hurt.json", import.meta.url))); setHurt(HURT);

const car = { x: 0, y: 0, h: 0, kind: "sedan" };
const front = (v, y = 0) => ({ px: 2.25, py: y, nx: -1, ny: 0, v });
{ // energy: harder → deeper; a car's front a third of a metre at 50 km/h, deeper into a post
  assert.ok(Math.abs(crushOf("sedan", 13.9) - 0.33) < 0.01 && crushOf("sedan", 8, true) > 0.35 && crushOf("sedan", 2) === 0);
}
{ // the place: left front → left lamp only; the frame turns with the vehicle
  const h = createVehicleHealth("sedan"), g = createVehicleHealth("sedan");
  assert.ok(addHit(h, car, front(4, 0.7)));
  assert.deepEqual(h.dents.lamps, { lamp_fl: true, signal_fl: true });
  addHit(g, { ...car, h: Math.PI / 2 }, { px: -0.7, py: 2.25, nx: 0, ny: -1, v: 4 });
  assert.ok(Math.abs(g.dents.hits[0].w - h.dents.hits[0].w) < 1e-9 && g.dents.hits[0].side === "F");
  assert.ok(!h.dents.lost.bumperF && !h.dents.glass.F);
  addHit(h, car, front(9, 0.7)); // (the same place again: energies add up)
  assert.ok(h.dents.hits.length === 1 && Math.abs(h.dents.hits[0].v - Math.hypot(4, 9)) < 1e-9 && h.dents.lost.bumperF && h.dents.glass.F === 1);
  addHit(h, car, { px: 0.2, py: 0.9, nx: 0, ny: -1, v: 6 });
  assert.ok(h.dents.glass.Lf === 2 && h.dents.lost.mirrorL && !h.dents.lost.mirrorR);
}
{ // lamps and horn, each by itself: cracked, dark, hanging, off; hoarse, then silent; by the places the model says, or the four corners of its kind
  const h = createVehicleHealth("sedan"), all = (v) => { const g = createVehicleHealth("sedan"); addHit(g, car, front(v)); return g; };
  addHit(h, car, front(3.5, 0.7)); assert.ok(h.dents.parts.lamp_fl === 1 && !h.dents.lamps.lamp_fl && !hornOf(h), "a cracked glass still shines");
  assert.deepEqual([all(4.5), all(6), all(7.5)].map((g) => [g.dents.lamps.lamp_fr, g.dents.parts.lamp_fr]), [[true, 1], [true, 2], [true, 3]]); assert.deepEqual([5, 9, 13].map((v) => hornOf(all(v))), [0, 1, 2]);
  const bike = { x: 0, y: 0, h: 0, kind: "underbone", dims: Object.assign([1.92, 0.7, 1], { lights: [{ part: "headlamp", at: [0, 0.95, 0.4] }, { part: "signal_fl", at: [0.12, 0.95, 0.4] }, { part: "signal_fr", at: [-0.12, 0.95, 0.4] }, { part: "tail_lamp", at: [0, 0.75, -0.8] }, { part: "horn", at: [0.05, 0.6, 0.5] }] }) };
  assert.deepEqual(lampsHit(bike, "F", 1, 0), ["headlamp", "signal_fl", "signal_fr", "horn"]); assert.deepEqual(lampsHit(bike, "B", -1, 0), ["tail_lamp"]); assert.deepEqual(lampsHit(bike, "L", 0.4, 1), [], "its indicators sit in the cowl: a fall leaves them whole");
  assert.deepEqual(lampsHit(car, "F", 1, 0, true), ["horn"], "a post between the lamps"); assert.deepEqual(lampsHit(car, "L", 0.9, 1), ["lamp_fl", "signal_fl"]); assert.deepEqual(lampsHit({ kind: "scooter" }, "L", 0.5, 1), ["signal_fl"]);
}
{ // bounded, and scraping along a wall does not redraw each frame
  const h = createVehicleHealth("sedan");
  for (let i = 0; i < 40; i++) addHit(h, car, { px: (i % 9) * 0.5 - 2, py: i % 2 ? 0.9 : -0.9, nx: 0, ny: i % 2 ? -1 : 1, v: 3 });
  assert.ok(h.dents.hits.length <= MAX_HITS);
  const r = h.dents.rev; for (let i = 0; i < 100; i++) addHit(h, car, { px: 0, py: 0.9, nx: 0, ny: -1, v: 0.7 });
  assert.ok(h.dents.rev - r < 8, `${h.dents.rev - r}`);
}
{ // a bike on its right side is scraped there; the shop takes it all away
  const h = createVehicleHealth("scooter");
  layDown(h, { x: 0, y: 0, h: 0, kind: "scooter", fallTo: 1.4 });
  assert.ok(h.dents.hits[0].side === "R" && h.dents.lost.mirrorR);
  const gs = { get: () => ({ vnd: 1e6 }), dispatch: () => true }; assert.ok(repairVehicle(gs, { health: h }).ok && !h.dents);
}
// what comes off and when is hurt.json's alone: just under its step it is there, at it gone (a car's plate sits on its bumper)
for (const [kind, limit, x] of [["sedan", HURT.car.bumper.off, 2.25], ["sedan", HURT.car.bumper.off, -2.25], ["scooter", HURT.moto.plate_holder.off, -0.95]]) {
  const gone = (v) => { const h = createVehicleHealth(kind); addHit(h, { x: 0, y: 0, h: 0, kind }, { px: x, py: 0, nx: -Math.sign(x), ny: 0, v }); return !!h.dents.lost[x > 0 ? "plateF" : "plateB"]; };
  assert.ok(!gone(limit - 0.01) && gone(limit), `${kind} plate`);
}
console.log("dents ok");
// a two-wheeler lies on its left (+x down): that mirror is gone, once; standing or half over it keeps both
{ const h = {}, at = (r) => ({ x: 0, y: 0, z: Math.sin(-r / 2), w: Math.cos(r / 2) }); assert.ok(!mirrorUnder(h, at(0)) && !mirrorUnder(h, at(0.7)) && !h.dents); assert.ok(mirrorUnder(h, at(1.4)) && !mirrorUnder(h, at(1.4))); assert.deepEqual(h.dents.lost, { mirrorL: true }); assert.ok(mirrorUnder(h, at(-1.4)) && h.dents.lost.mirrorR); }
{ const h = {}; assert.ok(mirrorUnder(h, { x: 0, y: 0, z: 1, w: 0 }) && h.dents.lost.mirrorL && h.dents.lost.mirrorR && !mirrorUnder(h, { x: 0, y: 0, z: 1, w: 0 }), "on its head: both mirrors"); }
