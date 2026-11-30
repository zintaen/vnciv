// node web/js/core/rules/scale.test.mjs — core/rules/scale.js: sizes follow the zoom on small fixtures.
import assert from "node:assert/strict";
import * as R from "../rules.js";

// scaleContinuity: sizes that follow the zoom (or hold, capped) pass; a step after the zoom stopped fails
const zoom = [1, 1.1, 1.25, 1.4, 1.4, 1.4];
assert.equal(R.scaleContinuity(zoom.map((s) => ({ s, sizes: { a: 10 * s, b: 8 } }))).length, 0);
const lag = zoom.map((s, i) => ({ s, sizes: { a: 10 * (i < 4 ? Math.min(s, 1.25) : 1.4) } })); // held during the gesture, snaps after it
assert.deepEqual(R.scaleContinuity(lag).map((v) => v.why), ["step at rest"]);
console.log("rules/scale ok");
