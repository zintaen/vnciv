// node web/js/core/rules.test.mjs — the world's invariants (core/rules.js) on small fixtures, and the catalog's lanes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as R from "./rules.js";

// offRoad: one straight road along y = 0, half width 1
const roads = [{ xy: [0, 0, 100, 0], hw: 1 }];
const off = R.offRoad([{ x: 10, y: 0.5 }, { x: 50, y: 1.8 }, { x: 70, y: 5 }, { x: 140, y: 0 }], roads, 1);
assert.deepEqual(off.map((m) => m.x), [70, 140]);
assert.ok(Math.abs(off[0].d - 4) < 1e-9);
assert.equal(R.offRoad([], roads, 1).length, 0);

// overSea: land is x < 0
assert.deepEqual(R.overSea([{ x: -1, y: 0 }, { x: 2, y: 0 }], (x) => x < 0).map((p) => p.x), [2]);

// mixFit: a drawn mix equal to the shares is close; a mix of one kind is far; unknown kinds are named
const fair = R.mixFit({ a: 50, b: 30, c: 20 }, { a: 5, b: 3, c: 2 }), skew = R.mixFit({ a: 100 }, { a: 5, b: 3, c: 2 });
assert.ok(fair.kl < 0.01 && fair.chi2 < 0.5, JSON.stringify(fair));
assert.ok(skew.kl > 0.5 && skew.chi2 > 50, JSON.stringify(skew));
assert.deepEqual(R.mixFit({ a: 3, z: 1 }, { a: 1 }).unexpected, ["z"]);

// spacing: a conveyor has cv 0 and no platoons; bunched traffic has both
assert.deepEqual(R.spacing([5, 5, 5, 5]), { n: 4, cv: 0, platoons: 0 });
const bunched = R.spacing([1, 1.2, 9, 1, 1.1, 12]);
assert.ok(bunched.cv > 0.8 && bunched.platoons === 2, JSON.stringify(bunched));

// lanes from the catalog: motorbikes, bicycles, three-wheelers and farm vehicles never on an expressway (lane "highway"); cars, buses and
// trucks may use one; every road vehicle uses roads
const veh = JSON.parse(readFileSync(new URL("../../data/catalog/vehicle.json", import.meta.url))).archetypes;
const road = veh.filter((a) => R.onLane(a, "road"));
assert.ok(road.length > 40);
for (const a of road) {
  const ex = R.onLane(a, "highway");
  assert.equal(ex, ["car", "bus", "truck"].includes(a.class), `${a.id} expressway ${ex}`);
}
// per-entity rules (one list, one check): a crop plot on a road, a buffalo in water, a boat ashore, a floating tree
assert.equal(R.RULES.length, 7);
assert.deepEqual(R.check({ id: "flora.crop.rice_paddy_patch_green", cat: "land", road: 0.1, wet: false, house: 0, ground: 0.02 }), []);
assert.deepEqual(R.check({ id: "flora.crop.rice_paddy_patch_green", cat: "land", road: 1.2 }).map((v) => v.rule), ["offCarriageway"]);
assert.deepEqual(R.check({ id: "x.y.z", cat: "water", wet: false }).map((v) => v.rule), ["vesselOnWater"]);
assert.deepEqual(R.check({ id: "x.y.z", cat: "land", wet: true }).map((v) => v.rule), ["landOnLand"]);
assert.deepEqual(R.check({ id: "x.y.z", cat: "air", wet: true }), []);
assert.deepEqual(R.check({ id: "x.y.z", cat: "land", ground: 0.4 }).map((v) => v.rule), ["groundContact"]);
assert.deepEqual(R.check({ id: "x.y.z", cat: "air", ground: 12 }), []);
// noStacked: two houses on one spot (one group), a house and a buffalo there are fine
assert.deepEqual(R.noStacked([{ x: 0, y: 0, g: "building" }, { x: 1, y: 0, g: "building" }, { x: 1, y: 0, g: "animal" }, { x: 30, y: 0, g: "building" }], 4).map((v) => [v.a, v.b]), [[0, 1]]);
// scaleContinuity: sizes that follow the zoom (or hold, capped) pass; a step after the zoom stopped fails
const zoom = [1, 1.1, 1.25, 1.4, 1.4, 1.4];
assert.equal(R.scaleContinuity(zoom.map((s) => ({ s, sizes: { a: 10 * s, b: 8 } }))).length, 0);
const lag = zoom.map((s, i) => ({ s, sizes: { a: 10 * (i < 4 ? Math.min(s, 1.25) : 1.4) } })); // held during the gesture, snaps after it
assert.deepEqual(R.scaleContinuity(lag).map((v) => v.why), ["step at rest"]);
// countKept: a gesture whose frames draw what the view at rest draws passes; one that hides figures fails
const still = [{ s: 1, n: 100 }, { s: 1.2, n: 150 }, { s: 1.4, n: 200 }];
assert.equal(R.countKept([{ s: 1, n: 98 }, { s: 1.19, n: 152 }, { s: 1.41, n: 197 }], still).length, 0);
assert.deepEqual(R.countKept([{ s: 1, n: 99 }, { s: 1.2, n: 20 }, { s: 1.4, n: 0 }], still).map((f) => f.i), [1, 2]);
// vehicleFitsLane: a car within 0.8 of its lane passes, one wider fails; a free figure (no carrier) is not judged
assert.deepEqual(R.vehicleFitsLane([{ w: 3, carrier: 4 }, { w: 3.5, carrier: 4 }, { w: 9, carrier: null }]).map((m) => m.w), [3.5]);
console.log("rules ok");
