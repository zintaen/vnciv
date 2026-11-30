// node web/js/core/rules/contact.test.mjs — core/rules/contact.js: carriageways, buildings, surfaces and the street tiles' things on small fixtures.
import assert from "node:assert/strict";
import * as R from "../rules.js";
import { createSpace } from "../space.js";

// osmfull: a street tile's things through thingProbe + check, and the per-set building and point checks, on a tiny
// street: one residential carriageway along y = 0, three houses north of it (the first two overlap by 4 m)
const sq = (x, y, s) => [60, 1, x, y, x + s, y, x + s, y + s, x, y + s];
const sroads = [[4, -100, 0, 100, 0]];
const C = { half_m: 200, roads: sroads, buildings: [sq(-20, 10, 10), sq(-14, 14, 10), sq(20, 10, 8)], buildings_ms: [], water: [], land: [], rivers: [], rail: [] };
const sp = createSpace(C, { roads: sroads });
const ov = R.noBuildingOverlap(C.buildings);
assert.equal(ov.n, 1); assert.ok(ov.worst[0].depth > 0.3);
assert.equal(R.noBuildingOverlap([sq(0, 0, 5), sq(5.1, 0, 5)]).n, 0);
const rulesOf = (t) => R.check(R.thingProbe(t, sp)).map((v) => v.rule).sort();
assert.deepEqual(rulesOf(["broad", 0, 0, 0, "measured"]), ["offCarriageway"], "a tree on the carriageway");
assert.deepEqual(rulesOf(["broad", -15, 15, 0, "illustrative"]), ["offBuildings"], "a tree in a house");
assert.deepEqual(rulesOf(["palm", 0, 5, 0, "measured"]), [], "a tree on the sidewalk");
assert.deepEqual(rulesOf(["lamp", 0, 0.5, 0, "illustrative"]), ["offCarriageway"]);
assert.deepEqual(rulesOf(["pole", 40, -12, 0, "illustrative"]), ["onSidewalk"], "a rule-placed pole off the sidewalk band");
assert.deepEqual(rulesOf(["pole", 60, -12, 0, "measured"]), [], "a mapped one stands where it was mapped");
assert.deepEqual(rulesOf(["shopfront", 0, 0, 0, "measured"]), ["offCarriageway"], "a free-standing sign on the street");
assert.deepEqual(rulesOf(["shopfront", 0, 9.9, 0, "measured"]), [], "a sign on a wall");
assert.deepEqual(R.check(R.thingProbe(["shopfront", 0, 0, 0, "measured"], { clear: () => 0, hit: () => true, wet: () => false })), [], "a wall sign over a lane");
assert.deepEqual(rulesOf(["broad", 0, 9, 0, undefined]), ["natureKnown"]);
assert.ok(R.RULES.includes(R.onSidewalk) && R.RULES.includes(R.natureKnown), "one rule list");
const pc = R.pointChecks([[0, 0, 0.3, "tree"], [0, 5, 0.3, "tree"]], sp);
assert.equal(pc.road, 1);
// noStacked: two houses on one spot (one group), a house and a buffalo there are fine
assert.deepEqual(R.noStacked([{ x: 0, y: 0, g: "building" }, { x: 1, y: 0, g: "building" }, { x: 1, y: 0, g: "animal" }, { x: 30, y: 0, g: "building" }], 4).map((v) => [v.a, v.b]), [[0, 1]]);
console.log("rules/contact ok");
