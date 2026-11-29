import assert from "node:assert/strict";
import { gridAt, foam, mistAmount, rotorOmega, cluster } from "./field.js";

const doc = { grid: { lat0: 10, lon0: 100, step: 0.5, nlat: 3, nlon: 3 } };
const h = [1, 2, null, 3, 4, null, null, null, null];
assert.equal(gridAt(doc, h, 100, 10), 1);
assert.equal(gridAt(doc, h, 100.25, 10), 1.5);
assert.equal(gridAt(doc, h, 100.25, 10.25), 2.5);
assert.ok(Math.abs(gridAt(doc, h, 100.5, 10.4) - 3.6) < 1e-9); // null neighbours ignored
assert.equal(gridAt(doc, h, 101, 11), 4); // all four empty: the ring around
assert.equal(gridAt(doc, h, 90, 10), null);
assert.equal(foam(0.1), null);
assert.ok(foam(4).a > foam(1).a && foam(10).a === foam(4).a);
assert.equal(mistAmount(5, -5, 70), 0);
assert.equal(mistAmount(5, -5, 95), 1);
assert.equal(mistAmount(9, 18, 95), 0);
assert.equal(mistAmount(15, 50, 99), 0);
assert.equal(mistAmount(22, -40, 95), 0.5);
assert.equal(rotorOmega(2), 0);
assert.ok(rotorOmega(12) > rotorOmega(5) && rotorOmega(30) === rotorOmega(12));
const c = cluster([[0, 0], [2, 0], [10, 10]], (x) => (x < 5 ? 0 : 1));
assert.deepEqual([...c], [1, 0, 2, 10, 10, 1]);
console.log("land field ok");
