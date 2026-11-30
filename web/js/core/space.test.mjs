// core/space: the surface agents stand on (surfaceOf) and the drawn street width rule (edgeWidth, rowWidths).
import assert from "node:assert/strict";
import { surfaceOf, edgeWidth, rowEdges, lanesOn, PAVE, SIDEWALK, LANE_W, ROAD_W } from "./space.js";

// a tertiary street 8 m wide along x, a residential one (5.5 m) crossing it at x = 50, the ground 0.2 m up
const rows = [[3, 0, 0, 100, 0], [4, 50, -40, 50, 40]], g = () => 0.2;
const S = surfaceOf(rows, g, { off: () => -0.3 }), near = (a, b) => Math.abs(a - b) < 1e-9;
assert.ok(near(S(20, 0), 0.2 + PAVE.road(3)), "carriageway: its lift over the ground under it");
assert.ok(near(S(20, 3.9), 0.2 + PAVE.road(3)));
assert.ok(near(S(20, 4.2), 0.2 + PAVE.kerb), "kerb line: 0.35 m past the carriageway");
assert.ok(near(S(20, 5.5), 0.2 + PAVE.walk), "sidewalk band");
assert.ok(near(S(20, 4 + SIDEWALK(3) / 2 + 0.1), 0.2 - 0.3), "off every ribbon: the base under the paving");
assert.ok(near(S(50, 0), 0.2 + Math.max(PAVE.road(3), PAVE.road(4))), "a junction: the higher layer on top, as drawn");
assert.ok(S(50, 2) >= 0.2 + PAVE.road(4) - 1e-9, "a crossing street's carriageway over the other's sidewalk");
assert.ok(near(S(102, 0), 0.2 + PAVE.road(3)), "the ribbon's end overlap (0.6 half-width) still stands");
// on a slope: linear over the quad from end to end (its ends overlap 0.6 half-width), as the triangles are
const slope = surfaceOf([[3, 0, 0, 100, 0]], (x) => x / 100);
assert.ok(near(slope(20, 0), (20 + 2.4) / 104.8 + PAVE.road(3)) && near(slope(20, 5), (20 + 2.25 * 0.6 + 4 * 0.6) / (100 + 1.2 * 6.25) + PAVE.walk));
// a bridge deck carried by ground() (world.js densifies the rows on it): the surface follows the drawn deck
const deck = surfaceOf([[2, 0, 0, 10, 0, 20, 0, 30, 0, 40, 0]], (x) => (x >= 10 && x <= 30 ? 6 : 0));
assert.ok(near(deck(20, 0), 6 + PAVE.road(2)));
// the width rule: the OSM width tag, else lanes × LANE_W (one direction on a one-way road), else the class width
assert.equal(edgeWidth({ cls: 3, width: 9.5, oneway: 0, lanesF: 1, lanesB: 1 }), 9.5);
assert.equal(edgeWidth({ cls: 3, width: 0, oneway: 1, lanesF: 2, lanesB: 0 }), 2 * LANE_W);
assert.equal(edgeWidth({ cls: 1, width: 0, oneway: 0, lanesF: 2, lanesB: 2 }), 4 * LANE_W);
assert.equal(edgeWidth({ cls: 4, width: 0, oneway: 0, lanesF: 0, lanesB: 0 }), ROAD_W[4]);
assert.ok(edgeWidth({ cls: 1, width: 0, oneway: 1, lanesF: 0, lanesB: 0 }) < ROAD_W[1], "one carriageway of a dual road is narrower");
const e3 = { cls: 3, pts: [0, 0, 100, 0], width: 0, oneway: 1, lanesF: 3, lanesB: 0 }, E = rowEdges(rows, [e3]);
assert.equal(E.get(rows[0]), e3); assert.equal(E.has(rows[1]), false);
assert.deepEqual(lanesOn(e3, 3, 9.75), [3, 0, 1]); assert.deepEqual(lanesOn(e3, 3, 6), [2, 0, 1], "trimmed to ≥ 2.5 m lanes");
assert.deepEqual(lanesOn(null, 1, 16), [2, 2, 0]); assert.equal(lanesOn(null, 3, 4).slice(0, 2).reduce((a, b) => a + b), 1, "a narrow two-way street: one lane, no line");
console.log("core/space ok");
