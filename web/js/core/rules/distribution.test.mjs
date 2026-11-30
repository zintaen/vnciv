// node web/js/core/rules/distribution.test.mjs — core/rules/distribution.js: a drawn mix against its shares on small fixtures.
import assert from "node:assert/strict";
import * as R from "../rules.js";

// mixFit: a drawn mix equal to the shares is close; a mix of one kind is far; unknown kinds are named
const fair = R.mixFit({ a: 50, b: 30, c: 20 }, { a: 5, b: 3, c: 2 }), skew = R.mixFit({ a: 100 }, { a: 5, b: 3, c: 2 });
assert.ok(fair.kl < 0.01 && fair.chi2 < 0.5, JSON.stringify(fair));
assert.ok(skew.kl > 0.5 && skew.chi2 > 50, JSON.stringify(skew));
assert.deepEqual(R.mixFit({ a: 3, z: 1 }, { a: 1 }).unexpected, ["z"]);
console.log("rules/distribution ok");
