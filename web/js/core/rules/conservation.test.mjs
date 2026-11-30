// node web/js/core/rules/conservation.test.mjs — core/rules/conservation.js: figures kept through a gesture on small fixtures.
import assert from "node:assert/strict";
import * as R from "../rules.js";

// countKept: a gesture whose frames draw what the view at rest draws passes; one that hides figures fails
const still = [{ s: 1, n: 100 }, { s: 1.2, n: 150 }, { s: 1.4, n: 200 }];
assert.equal(R.countKept([{ s: 1, n: 98 }, { s: 1.19, n: 152 }, { s: 1.41, n: 197 }], still).length, 0);
assert.deepEqual(R.countKept([{ s: 1, n: 99 }, { s: 1.2, n: 20 }, { s: 1.4, n: 0 }], still).map((f) => f.i), [1, 2]);
console.log("rules/conservation ok");
