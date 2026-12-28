// node web/js/core/rules/traffic.test.mjs — core/rules/traffic.js: lanes, roads, headways and carriers on small fixtures.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as R from "../rules.js";

// offRoad: one straight road along y = 0, half width 1
const roads = [{ xy: [0, 0, 100, 0], hw: 1 }];
const off = R.offRoad([{ x: 10, y: 0.5 }, { x: 50, y: 1.8 }, { x: 70, y: 5 }, { x: 140, y: 0 }], roads, 1);
assert.deepEqual(off.map((m) => m.x), [70, 140]);
assert.ok(Math.abs(off[0].d - 4) < 1e-9);
assert.equal(R.offRoad([], roads, 1).length, 0);

// spacing: a conveyor has cv 0 and no platoons; bunched traffic has both
assert.deepEqual(R.spacing([5, 5, 5, 5]), { n: 4, cv: 0, platoons: 0 });
const bunched = R.spacing([1, 1.2, 9, 1, 1.1, 12]);
assert.ok(bunched.cv > 0.8 && bunched.platoons === 2, JSON.stringify(bunched));

// lanes from the catalog: motorbikes, bicycles, three-wheelers and farm vehicles never on an expressway (lane "highway"); cars, buses and
// trucks may use one; every road vehicle uses roads
const veh = JSON.parse(readFileSync(new URL("../../../data/catalog/vehicle.json", import.meta.url))).archetypes;
const road = veh.filter((a) => R.onLane(a, "road"));
assert.ok(road.length > 40);
for (const a of road) {
  const ex = R.onLane(a, "highway");
  assert.equal(ex, ["car", "bus", "truck"].includes(a.class), `${a.id} expressway ${ex}`);
}
// vehicleFitsLane: a car within 0.8 of its lane passes, one wider fails; a free figure (no carrier) is not judged
assert.deepEqual(R.vehicleFitsLane([{ w: 3, carrier: 4 }, { w: 3.5, carrier: 4 }, { w: 9, carrier: null }]).map((m) => m.w), [3.5]);
console.log("rules/traffic ok");
{ // a road across the country beside a close view: the grid holds only what lies about the movers (it overran a Map)
  const long = { xy: Array.from({ length: 2000 }, (_, i) => (i % 2 ? 100 : 5 * i)), hw: 0.01 }, near = { xy: [0, 5, 10, 5], hw: 0.1 };
  const bad = R.offRoad([{ id: 1, x: 5, y: 5.05 }, { id: 2, x: 5, y: 6 }], [long, near], 0.0002);
  if (bad.length !== 1 || bad[0].id !== 2) throw new Error("offRoad near a long road");
}
