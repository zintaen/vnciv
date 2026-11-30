// node web/js/core/rules/time.test.mjs — core/rules/time.js: things in their season on a small fixture.
import assert from "node:assert/strict";
import * as R from "../rules.js";
import { registerArchetypes } from "../entities.js";

// a winter visitor (months 10–4) is drawn in January, not in July; a row without months is never out of season
registerArchetypes([{ id: "animal.air.fixture_crane", domain: "animal", time: { months: [10, 11, 12, 1, 2, 3, 4] } }, { id: "animal.land.fixture_dog", domain: "animal", time: {} }]);
assert.equal(R.inSeason({ id: "animal.air.fixture_crane", month: 1 }), null);
assert.deepEqual(R.inSeason({ id: "animal.air.fixture_crane", month: 7 }), { rule: "inSeason", id: "animal.air.fixture_crane", depth: 0 });
assert.equal(R.inSeason({ id: "animal.land.fixture_dog", month: 7 }), null);
assert.ok(R.RULES.includes(R.inSeason));
console.log("rules/time ok");
