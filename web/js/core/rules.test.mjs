// node web/js/core/rules.test.mjs — the placement rules (core/rules.js) on a tiny street: one carriageway, two houses.
import assert from "node:assert/strict";
import { createSpace } from "./space.js";
import { noBuildingOverlap, treesOffCarriageway, polesOnSidewalk, signsOffCarriageway, natureKnown, checkAll, RULES } from "./rules.js";

const sq = (x, y, s) => [60, 1, x, y, x + s, y, x + s, y + s, x, y + s];
// a residential street (class 4) along y = 0, x −100…100; buildings north of it
const roads = [[4, -100, 0, 100, 0]];
const C = { half_m: 200, roads, buildings: [sq(-20, 10, 10), sq(-14, 14, 10), sq(20, 10, 8)], buildings_ms: [], water: [], land: [], rivers: [], rail: [] };
const sp = createSpace(C, { roads });

// overlap: the first two overlap by 4 m, the third stands alone
const ov = noBuildingOverlap(C.buildings);
assert.equal(ov.n, 1);
assert.ok(ov.worst[0].depth > 0.3);
assert.equal(noBuildingOverlap([sq(0, 0, 5), sq(5.1, 0, 5)]).n, 0);

// trees: on the carriageway (y = 0) and in a house fail; on the sidewalk passes
const trees = [["broad", 0, 0, 0, "measured"], ["broad", -15, 15, 0, "illustrative"], ["palm", 0, 5, 0, "measured"], ["pole", 0, 0, 0, "measured"]];
const tr = treesOffCarriageway(trees, sp);
assert.equal(tr.n, 2);
assert.deepEqual(tr.worst.map((w) => w.why).sort(), ["building", "road"]);

// posts: on the carriageway fails; an illustrative one 9 m off the kerb fails (off sidewalk); a measured one there passes
const posts = [["lamp", 0, 0.5, 0, "illustrative"], ["pole", 40, 5, 0, "illustrative"], ["pole", 40, -12, 0, "illustrative"], ["pole", 60, -12, 0, "measured"]];
const po = polesOnSidewalk(posts, sp);
assert.equal(po.n, 2);
assert.deepEqual(po.worst.map((w) => w.why).sort(), ["off sidewalk", "road"]);

assert.equal(signsOffCarriageway([["shopfront", 0, 0], ["shopfront", 0, 9.9]], sp).n, 1); // (free-standing on the street; on a wall)
// a sign on a wall where the lane's carriageway reaches the wall: fine (it hangs 3 m up)
assert.equal(signsOffCarriageway([["shopfront", 0, 0]], { clear: () => 0, hit: () => true }).n, 0);
assert.equal(natureKnown([["broad", 0, 9, 0, "measured"], ["broad", 0, 9, 0, undefined]]).n, 1);

// the rule list runs every rule on its input
const all = checkAll({ buildings: C.buildings, things: [...trees, ...posts], space: sp });
assert.deepEqual(Object.keys(all).sort(), RULES.map((r) => r.id).sort());
assert.equal(all["building.no_overlap"].n, 1);
console.log("rules.test: ok");
