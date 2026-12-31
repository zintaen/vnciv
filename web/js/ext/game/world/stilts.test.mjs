// A house that reaches over water stands on posts only there: where its wall meets land it goes down to the ground (world/stilts.js, geom.js massing).
import assert from "node:assert/strict";
import { test } from "node:test";
import { shoreFeet, shoreOf } from "./stilts.js";
import { buildings } from "../geom.js";
const house = () => Object.assign([60, 5, 0, 0, 20, 0, 20, 10, 0, 10], { posts: true }), wet = (x) => x > 14, ground = (x) => (x > 14 ? -2 : 1);
test("its walls on land and over the water, whichever way round the ring goes", () => {
  const a = shoreOf(house(), wet); assert.ok(Math.abs(a.wet - 22) <= 1, String(a.wet)); assert.equal(a.dry.length, 3);
  const r = [60, 5, 0, 10, 20, 10, 20, 0, 0, 0], b = shoreOf(r, wet); for (const d of [a.dry, b.dry]) for (const [x0, y0, x1, y1] of d) if (y0 === y1) assert.ok(y0 === 0 ? x1 > x0 : x1 < x0, "counter-clockwise");
  assert.equal(shoreOf(house(), (x, y) => x > 19.2 && y < 1).wet, 0, "a corner's metre is the outline's noise");
});
test("drawn: no post on land, the wall there down to the ground, posts over the water", () => {
  const row = house(); shoreFeet([row], wet, ground); const P = buildings([row], ground, { detail: false, blocks: false }).position; let post = 0, foot = 0, floor = Infinity;
  for (let i = 0; i < P.length; i += 3) { const [x, y] = [P[i], P[i + 1]]; if (y < -2) { post++; assert.ok(x > 13, `a post on land at ${x}`); } else if (y < 1 && x < 14.1) foot++; }
  assert.ok(post > 8 && foot >= 8, JSON.stringify([post, foot, floor]));
});
test("nowhere over the water: a house like any other", () => { const row = house(); shoreFeet([row], () => false, ground); assert.equal(row.posts, false); });
