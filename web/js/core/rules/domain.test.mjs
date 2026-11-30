// node web/js/core/rules/domain.test.mjs — core/rules/domain.js: land things on land, vessels on water on small fixtures.
import assert from "node:assert/strict";
import * as R from "../rules.js";

// overSea: land is x < 0
assert.deepEqual(R.overSea([{ x: -1, y: 0 }, { x: 2, y: 0 }], (x) => x < 0).map((p) => p.x), [2]);
assert.deepEqual(R.check({ id: "x.y.z", cat: "water", wet: false }).map((v) => v.rule), ["vesselOnWater"]);
assert.deepEqual(R.check({ id: "x.y.z", cat: "land", wet: true }).map((v) => v.rule), ["landOnLand"]);
assert.deepEqual(R.check({ id: "x.y.z", cat: "air", wet: true }), []);
console.log("rules/domain ok");
