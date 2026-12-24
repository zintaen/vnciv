// node web/js/ext/game/drive/dents.test.mjs
import assert from "node:assert/strict";
import { addHit, crushOf, layDown, MAX_HITS, ownSpeed } from "./dents.js";
import { createVehicleHealth } from "./damage.js";
import { repairVehicle } from "../economy.js";

const car = { x: 0, y: 0, h: 0, kind: "sedan" };
const front = (v, y = 0) => ({ px: 2.25, py: y, nx: -1, ny: 0, v });
{ // energy: harder → deeper; a car's front about half a metre at 48 km/h; a bike in front of a bus takes most of it
  assert.ok(crushOf("sedan", 13.4) > 0.4 && crushOf("sedan", 4) < 0.12 && crushOf("sedan", 1.5) === 0);
  assert.ok(ownSpeed(10, 100, 12000) > 7 && ownSpeed(10, 12000, 100) < 1 && ownSpeed(10, 1200, Infinity) === 10);
}
{ // the place: left front → left lamp only; the frame turns with the vehicle
  const h = createVehicleHealth("sedan"), g = createVehicleHealth("sedan");
  assert.ok(addHit(h, car, front(4, 0.7)));
  assert.deepEqual(h.dents.lamps, { fL: true, fR: false, rL: false, rR: false });
  addHit(g, { ...car, h: Math.PI / 2 }, { px: -0.7, py: 2.25, nx: 0, ny: -1, v: 4 });
  assert.ok(Math.abs(g.dents.hits[0].w - h.dents.hits[0].w) < 1e-9 && g.dents.hits[0].side === "F");
  assert.ok(!h.dents.lost.bumperF && !h.dents.glass.F);
  addHit(h, car, front(9, 0.7)); // (the same place again: energies add up)
  assert.ok(h.dents.hits.length === 1 && Math.abs(h.dents.hits[0].v - Math.hypot(4, 9)) < 1e-9 && h.dents.lost.bumperF && h.dents.glass.F === 1);
  addHit(h, car, { px: 0.2, py: 0.9, nx: 0, ny: -1, v: 6 });
  assert.ok(h.dents.glass.Lf === 2 && h.dents.lost.mirrorL && !h.dents.lost.mirrorR);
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
console.log("dents ok");
