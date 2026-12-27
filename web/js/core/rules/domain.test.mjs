// node web/js/core/rules/domain.test.mjs — core/rules/domain.js: land things on land, vessels on water on small fixtures.
import assert from "node:assert/strict";
import * as R from "../rules.js";
import { registerArchetypes } from "../entities.js";

// overSea: land is x < 0
assert.deepEqual(R.overSea([{ x: -1, y: 0 }, { x: 2, y: 0 }], (x) => x < 0).map((p) => p.x), [2]);
assert.deepEqual(R.check({ id: "prop.street.x", cat: "water", wet: false }).map((v) => v.rule), ["vesselOnWater"]);
assert.deepEqual(R.check({ id: "prop.street.x", cat: "land", wet: true }).map((v) => v.rule), ["landOnLand"]);
assert.deepEqual(R.check({ id: "prop.street.x", cat: "air", wet: true }), []);
// habitatOk: a buffalo grazes on fields, never on a city's drawn blocks; a kind without a land cover goes anywhere
registerArchetypes([{ id: "animal.land.fixture_buffalo", domain: "animal", habitat: { landcover: ["field", "village"] } }, { id: "prop.fixture.bin", domain: "prop", habitat: {} }]);
assert.equal(R.habitatOk({ id: "animal.land.fixture_buffalo", cover: "field" }), null);
assert.equal(R.habitatOk({ id: "animal.land.fixture_buffalo", cover: "city" })?.rule, "habitatOk");
assert.equal(R.habitatOk({ id: "animal.land.fixture_buffalo" }), null);
assert.equal(R.habitatOk({ id: "animal.land.fixture_buffalo", cover: ["city", "village"] }), null); // (any of the covers a drawn ground stands for)
assert.equal(R.habitatOk({ id: "prop.fixture.bin", cover: "city" }), null);
console.log("rules/domain ok");
