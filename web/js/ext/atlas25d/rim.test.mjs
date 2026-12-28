// node web/js/ext/atlas25d/rim.test.mjs: the 2.5D world's edge has no line in it.
import assert from "node:assert/strict";
import { RIM, shareAt, stubAt } from "./rim.js";
const S = { "0/0": 1, "1/0": 1, "0/1": 0.3, "1/1": 0 }, of = (x, y) => S[`${x}/${y}`] ?? 0, at = (x, y) => { const i = Math.floor(x), j = Math.floor(y); return shareAt(x - i, y - j, (a, b) => of(i + a, j + b)); };
for (let k = 0; k <= 400; k++) for (const [x, y, dx, dy] of [[k / 200, 0.99999, 0, 1], [0.99999, k / 200, 1, 0]]) assert.ok(Math.abs(at(x, y) - at(x + dx * 2e-5, y + dy * 2e-5)) < 0.01, `a step at ${x}, ${y}`); // (both sides of a shared border agree)
assert.ok(at(1e-6, 0.5) < 0.01 && at(1.5, 1e-6) < 0.01, "nothing left where no square stands beyond");
assert.equal(at((RIM / 4) * 1.01, 0.5), 1, "whole 100 m in"); assert.equal(at(1, 0.5), 1, "and between two that stand");
const one = (i, j) => (i === -1 && !j ? 1 : 0); assert.ok(stubAt(1e-6, 0.5, one) > 0.99 && stubAt(RIM / 4 + 0.01, 0.5, one) === 0 && stubAt(0.5, 0.5, () => 1) === 1, "a road past the last square is gone 100 m on");
console.log("rim ok");
