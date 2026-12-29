// node web/js/ext/game/world/woods.test.mjs — a scene square bears the woods the 2D map paints: trees where the country's 100 m cells are forest, mangrove or shrubs,
// none in town. Before, only its parks had any: 7,263 ha of forest in 59 of the 65 squares stood as bare ground, the hill in the middle of Hạ Long among them.
import assert from "node:assert/strict";
import { BANK, TREES, landTrees, hillWoods } from "./place.js";

const cls = (x, y) => (x < 0 ? (y < 0 ? 4 : 12) : y < 0 ? 5 : 7), all = landTrees(cls, 500, () => true), n = (c) => all.filter(([x, y]) => cls(x, y) === c).length;
for (const c of [4, 12, 5]) assert.ok(Math.abs(n(c) / (50 * TREES[c]) - 1) < 0.25, `class ${c}: ${n(c)} trees on 25 ha`);
assert.equal(n(7), 0, "woods in a town's cells");
assert.ok(all.every(([x, y, k]) => Math.abs(x) < 500 && Math.abs(y) < 500 && [0, 1, 2].includes(k)));
assert.deepEqual(landTrees(cls, 500, () => true), all, "other trees at the next visit");
assert.ok(landTrees(cls, 500, (x) => x < -100).every(([x]) => x < -100), "a tree where there is no room");
{ // a slope half as long again as on the map bears half as many trees again, the first ones where they stood
  const L = landTrees(cls, 500, () => true, 1, () => 1.5); assert.deepEqual(L.slice(0, all.length), all); assert.ok(Math.abs(L.length / all.length - 1.5) < 0.08, `${L.length} of ${all.length}`);
}
{ // no crown out over the water: a lake east of x = -200, the forest keeps off it, the mangrove stands at it
  const L = landTrees(cls, 500, (x, y, c) => x < -200 - BANK(c)), east = (c) => Math.max(...L.filter(([x, y]) => cls(x, y) === c).map(([x]) => x));
  assert.ok(east(4) < -208 && east(12) > -208, "trees at the water");
}
{ // a wood goes on over its hillside where the cells say town: not on flat ground, not by a house, not far from it
  const c = (x) => (x < 0 ? 4 : 7), steep = hillWoods(c, (x) => x * 0.5, (x, y) => y > 0), flat = hillWoods(c, () => 3, () => false);
  assert.deepEqual([steep(50, -5), steep(50, 5), steep(150, -5), steep(-50, 5), flat(50, -5)], [4, 7, 7, 4, 7]);
}
console.log("woods ok");
