import test from "node:test";
import assert from "node:assert/strict";
import { inJunctions, offJunctions } from "./mouths.js";
import { streetPlan } from "../../../core/streetplan.js";
const R = (c, w, ...p) => Object.assign([c, ...p], { w });
function plan(rows) { const g = streetPlan(rows, { walk: () => 6 }); for (;;) { const q = g.next(); if (q.done) return q.value; } }
const cross = [R(2, 10, -80, 0, 0, 0), R(2, 10, 0, 0, 80, 0), R(2, 12, 0, 0, 0, 80), R(2, 12, 0, -80, 0, 0)], P = plan(cross);
const end = (row) => Math.max(...inJunctions(P, row).map((q) => q[1]));
test("the lines of a street end where the junction begins, also of one that is a single row through it", () => {
  const b = end(cross[1]); assert.ok(b > 6 && b < 14, `to ${b}`);
  const through = inJunctions(P, R(2, 10, -80, 0, 80, 0)); assert.ok(Math.min(...through.map((q) => q[0])) < 74 && Math.max(...through.map((q) => q[1])) > 86);
});
test("a crossing in the junction moves out along its street, a second one there goes, stop lines and arrows out in it too", () => {
  const z = (x, y, src = "seen") => ({ x, y, ux: 1, uy: 0, w: 10, stops: [-1], src }), o = offJunctions(P, [z(5, 0), z(12, 0), z(60, 0)], { stops: [{ x: 4, y: 0, ux: -1, uy: 0, w: 10 }, { x: 40, y: 0, ux: -1, uy: 0, w: 10 }], arrows: [{ x: 3, y: 2, ux: -1, uy: 0 }, { x: 30, y: 2, ux: -1, uy: 0 }] });
  assert.equal(o.zebras.length, 2); const b = end(cross[1]); assert.ok(Math.abs(o.zebras[0].x - b - 2.1) < 0.01);
  assert.deepEqual(o.laneMarks.stops.map((s) => s.x), [40]); assert.deepEqual(o.laneMarks.arrows.map((s) => s.x), [30]);
});
test("past the mouth of an alley the lines go on", () => assert.equal(inJunctions(plan([cross[0], cross[1], R(4, 4, 0, 0, 0, 50)]), cross[1]).length, 0));
test("a photo's crossing close to one that is there is that one; across a junction it is another", () => {
  const z = (x, src) => ({ x, y: 0, ux: 1, uy: 0, w: 10, stops: [], src });
  assert.deepEqual(offJunctions(P, [z(60, "seen"), z(45, "osm")]).zebras.map((q) => q.x), [45]);
  assert.equal(offJunctions(P, [z(11.8, "seen"), z(-11.8, "osm")]).zebras.length, 2);
});
