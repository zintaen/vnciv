// node web/js/core/rules.test.mjs — the world's invariants (core/rules.js) on small fixtures, and the catalog's lanes.
import assert from "node:assert/strict";
import * as R from "./rules.js";

// per-entity rules (one list, one check): a crop plot on a road, a buffalo in water, a boat ashore, a floating tree
assert.equal(R.RULES.length, 12); // (+ onSidewalk, natureKnown: the street tiles' things, osmfull; speedOk: kinematics; habitatOk; solidShape)
assert.deepEqual(R.check({ id: "flora.crop.rice_paddy_patch_green", cat: "land", road: 0.1, wet: false, house: 0, ground: 0.02 }), []);
assert.deepEqual(R.check({ id: "flora.crop.rice_paddy_patch_green", cat: "land", road: 1.2 }).map((v) => v.rule), ["offCarriageway"]);
assert.deepEqual(R.check({ id: "prop.street.x", cat: "water", wet: false }).map((v) => v.rule), ["vesselOnWater"]);
assert.deepEqual(R.check({ id: "prop.street.x", cat: "land", wet: true }).map((v) => v.rule), ["landOnLand"]);
assert.deepEqual(R.check({ id: "prop.street.x", cat: "air", wet: true }), []);
assert.deepEqual(R.check({ id: "prop.street.x", cat: "land", ground: 0.4 }).map((v) => v.rule), ["groundContact"]);
assert.deepEqual(R.check({ id: "prop.street.x", cat: "air", ground: 12 }), []);
assert.ok(R.RULES.includes(R.onSidewalk) && R.RULES.includes(R.natureKnown), "one rule list");
// the seam: a rule is a line in its family (core/rules/<family>.js RULES = [[order, rule]]), collected by order with
// no edit to this list; a fixture family's rule lands between its neighbours and the shipped list is unchanged
const fixture = (e) => (e.fixture ? { rule: "fixture", id: e.id, depth: 0 } : null);
const withFixture = R.collect({ ...R.FAMILIES, fixture: { RULES: [[55, fixture]] } });
assert.deepEqual(withFixture.map((r) => r.name), ["offCarriageway", "offBuildings", "landOnLand", "habitatOk", "vesselOnWater", "inSeason", "fixture", "laneOk", "speedOk", "groundContact", "solidShape", "onSidewalk", "natureKnown"]);
assert.deepEqual(R.check({ id: "prop.street.x", cat: "land", fixture: 1 }, withFixture).map((v) => v.rule), ["fixture"]);
assert.deepEqual(R.RULES.map((r) => r.name), withFixture.filter((r) => r !== fixture).map((r) => r.name));
// every family's per-entity rules are in the one list, once
const fams = Object.values(R.FAMILIES).flatMap((f) => (f.RULES || []).map((r) => r[1]));
assert.equal(new Set(fams).size, R.RULES.length);
console.log("rules ok");
