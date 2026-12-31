import test from "node:test";
import assert from "node:assert/strict";
import { seenMarks } from "./lane_marks.js";
import { segGrid } from "../../../core/space.js";
const row = Object.assign([1, 0, 0, 100, 0], { w: 14 }), grid = segGrid([row], () => 7), two = () => [2, 2, 0];
test("an arrow lies in the middle of its lane, along the traffic of its side", () => {
  const { arrows: [a, b] } = seenMarks([[4, 50, -1], [6, 50, 6.5]], grid, two);
  assert.deepEqual([a.kind, a.lane, Math.round(a.y * 100), a.ux], ["straight", 0, -175, 1]);
  assert.deepEqual([b.kind, b.lane, Math.round(b.y * 100), b.ux], ["right", 1, 525, -1]);
});
test("on a one-way street every lane goes its way, a reversed one against the row", () => {
  const [a] = seenMarks([[4, 50, 6]], grid, () => [4, 0, 1]).arrows, [b] = seenMarks([[4, 50, 6]], grid, () => [4, 0, -1]).arrows;
  assert.deepEqual([a.lane, a.ux], [0, 1]); assert.deepEqual([b.lane, b.ux], [3, -1]);
});
test("the same arrow seen twice is one; a stop line at a crossing is the crossing's own", () => {
  assert.equal(seenMarks([[4, 50, -1], [4, 53, -2]], grid, two).arrows.length, 1);
  assert.equal(seenMarks([[3, 50, -3]], grid, two).stops.length, 1);
  assert.equal(seenMarks([[3, 50, -3]], grid, two, [{ x: 54, y: 0, ux: 1, uy: 0 }]).stops.length, 0);
  assert.equal(seenMarks([[3, 50, 30]], grid, two).stops.length, 0);
});
test("an arrow never lies on a crossing: it goes to the nearer side of it, clear of the stop line", () => {
  const z = { x: 50, y: 0, ux: 1, uy: 0, cls: 1, w: 14 }, at = (x) => seenMarks([[5, x, -1]], grid, two, [z]).arrows[0].x;
  for (const x of [44, 47, 50, 53, 56, 58]) { const a = at(x); assert.ok(a <= 50 - 2.5 - 3 - 2 || a >= 50 + 2.5 + 3 + 0.4, `${x} -> ${a}`); }
  for (const x of [30, 57]) assert.ok(Math.abs(at(x) - x) < 1e-6); assert.ok(at(47) < 47 && at(55) > 55);
});
