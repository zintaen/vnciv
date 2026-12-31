// node web/js/core/offence.test.mjs: who breaks the law on purpose, by chance alone; the check at the kerb.
import assert from "node:assert/strict";
import { createChecks, FINE, offenceOf, SHARE } from "./offence.js";

const N = 40000, day = Array.from({ length: N }, (_, i) => offenceOf(i, 7, 14, true)), n = (k) => day.filter((x) => x === k).length;
assert.ok(Math.abs(day.filter(Boolean).length / N - SHARE) < 0.005 && ["weave", "speed", "early", "phone"].every((k) => n(k) > 400) && !n("race"));
assert.ok(Array.from({ length: N }, (_, i) => offenceOf(i, 7, 0.5, true)).includes("race") && !Array.from({ length: N }, (_, i) => offenceOf(i, 7, 0.5, false)).some((x) => x === "race" || x === "weave"));

// one street, one check: it stops who is waved over, for FINE s, then lets it go
const g = { nodes: [{}, {}], edges: [{ id: 0, a: 0, b: 1, len: 400, cls: 1, oneway: 1, flags: 0 }] };
const c = createChecks(g, { seed: 1, line: () => 10, fits: () => true, kerb: (e, d, s) => [s, -9, 0] });
c.step(0, 10, null); assert.equal(c.at.length, 1);
const at = c.at[0], a = { e: g.edges[0], dir: 1, s: at.s - 40, v: 9 };
assert.equal(c.wave(a), at); assert.equal(c.wave({ ...a }), null, "one at a time");
assert.ok(c.holds(a, at, 1)); assert.equal(c.list()[0].sig, "wave"); a.s = at.s - 0.5; a.v = 0; assert.ok(c.holds(a, at, 5)); assert.equal(c.list()[0].sig, "fine");
assert.ok(c.holds(a, at, 5 + FINE)); assert.ok(!c.holds(a, at, 6 + FINE) && !at.who);
c.step(0, 23.5, { x: 0, y: 0, r: 1e4 }); assert.equal(c.at.length, 1, "nobody goes in sight"); c.step(0, 23.5, null); assert.equal(c.at.length, 0);
console.log("core/offence ok");
