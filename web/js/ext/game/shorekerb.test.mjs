// A beach has no kerb: the pieces of a water's border beside sand are found, the others stay.
import test from "node:test";
import assert from "node:assert/strict";
import { polygonBorders, softPieces, softSlopes } from "./geom.js";

test("only the side of the water that lies on sand is soft", () => {
  const b = polygonBorders([[0, 0, 100, 0, 100, 100, 0, 100]], "#b9b1a2", "#75726a", 0.135, -0.34, 0.55, () => 0, 0, true);
  assert.equal(b.index.length, 48);
  const west = softPieces(b.position, b.index, (x) => x < -3);
  assert.equal(west.length, 1);
  const s = softSlopes(b.position, b.index, west, 6, 0.4, "#dccba6", "#a3936f"), xs = [0, 1, 2, 3, 4, 5].map((i) => s.position[i * 3]);
  assert.ok(Math.min(...xs) < -4 && Math.max(...xs) > 0.4); // (a square: its ends lie on the diagonal)
  assert.ok(s.position[7] < s.position[1]); // (the land's end lower than the water's)
  assert.equal(softPieces(b.position, b.index, () => false).length, 0);
  assert.equal(softPieces(b.position, b.index, (x, y) => y > 0 && y < 100 && x > 0 && x < 100).length, 0); // (never the water's own side)
});

test("a second outline of the same water, however close behind the first, takes the stone edge off it", () => {
  const b = polygonBorders([[0, 0, 100, 0, 100, 100, 0, 100]], "#b9b1a2", "#75726a", 0.135, -0.34, 0.55, () => 0, 0, true), strip = (x) => x > -2 && x < 40; // (2 m wider in the west)
  assert.equal(softPieces(b.position, b.index, strip, 0.3).length, 1);
  assert.equal(softPieces(b.position, b.index, strip).length, 0);
});
