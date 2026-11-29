// node web/js/ext/game/world/streets.test.mjs — the fitted ground plan (streets.js) and the placement (place.js) on a
// small made-up scene: no road drawn into a building, ML footprints that clash dropped, shallow overlaps snapped,
// walkers on sidewalks only, boats on water only.
import assert from "node:assert/strict";
import { fitScene, fitRoads, snapBuildings, GAP } from "./streets.js";
import { furniture, crowds, sidewalkWalkers, boatPlan } from "./place.js";
import { createSpace, segPoly } from "../../../core/space.js";
import { vehicleAt, walkerAt } from "../logic.js";
import { rng } from "../../../core/util.js";

const box = (x0, y0, x1, y1, h = 90) => [h, 1, x0, y0, x1, y0, x1, y1, x0, y1];
// a residential street (8 m drawn) along y = 0 with a row of houses 2 m from its centre line between x 40…60, a
// tertiary street (8 m) along x = 0 with a house standing on it at y 100…110, open ground elsewhere
const C = {
  id: "t", half_m: 400, base: "land",
  roads: [[4, -200, 0, 200, 0], [3, 0, -200, 0, 200]],
  buildings: [box(40, 2, 60, 12), box(-5, 100, 5, 110), box(100, -20, 110, -8), box(109.5, -19, 120, -9)],
  buildings_ms: [box(70, -1, 80, 6, 0), box(150, 20, 160, 30, 0), box(101, -19, 108, -10, 0)],
  rivers: [[30, -300, -150, 300, -150], [0, -300, 150, 300, 150]],
  markets: [{ x: 150, y: 60 }], landmarks: [], parks: [],
};

// roads: narrowed beside the houses (half-width ≤ 2 − GAP), not drawn under the house on the line, full width elsewhere
const { roads, narrow } = fitRoads(C.roads, C.buildings);
const piecesOf = (c) => roads.filter((r) => r[0] === c);
const near = piecesOf(4).filter((r) => r[1] >= 30 && r[1] <= 60);
assert.ok(near.length && near.every((r) => r.w <= 2 * (2 - GAP) + 1e-9), "narrowed beside the houses");
assert.ok(piecesOf(4).some((r) => r.w === 5.5), "full width away from them");
assert.equal(narrow.get(C.roads[1]), 0, "a piece under the house on the line is not drawn");
for (const b of C.buildings) for (const r of roads) for (let i = 1; i + 3 < r.length; i += 2) {
  if (r[0] > 4) continue;
  assert.ok(segPoly([r[i], r[i + 1], r[i + 2], r[i + 3]], b, 2) >= r.w / 2 + GAP - 1e-6, "no carriageway reaches a building");
}

// buildings: the two houses overlapping by 0.5 m (simplification) are snapped apart
const snapped = snapBuildings(C.buildings);
const xs = (r) => r.filter((_, i) => i >= 2 && i % 2 === 0);
assert.ok(Math.max(...xs(snapped[2])) <= Math.min(...xs(snapped[3])) + 1e-9, "the smaller's wall moved onto the larger's");
assert.deepEqual(snapped[0], C.buildings[0], "the others untouched");

// ML footprints: the one on the street and the one inside a mapped house go, the free-standing one stays
const F = fitScene(C);
assert.deepEqual(F.buildings_ms.map((r) => r[2]), [150]);
assert.ok(!F.drive.includes(C.roads[1]) && F.drive.includes(C.roads[0]) === false, "f(t) vehicles keep to rows wide enough all along");

// placement: furniture, crowds, sidewalk walkers and boats never on a carriageway / in a building / in water
const S = { ...C, ...F }, sp = createSpace(S, { roads: S.roads });
const f = furniture(S, S.roads, sp, rng(7));
for (const [x, y] of [...f.trees, ...f.poles]) assert.ok(sp.clear(x, y) >= 0.25 && !sp.hit(x, y, 0.2) && !sp.wet(x, y));
const o3 = [0, 0, 0];
const people = [...crowds(S, sp), ...sidewalkWalkers(S.roads, sp, 0, 0, 29, 40)];
assert.ok(people.some((o) => o.p), "some sidewalk walkers");
for (const o of people) for (let t = 0; t < 120; t += 5) {
  if (o.p) vehicleAt(o, t, o3); else walkerAt(o, t, o3);
  assert.ok(sp.clear(o3[0], o3[1]) >= 0.25 && !sp.hit(o3[0], o3[1], 0.25) && !sp.wet(o3[0], o3[1]), `walker at ${o3}`);
}
const boats = boatPlan(S, sp);
assert.ok(boats.length > 0, "boats on the 30 m river");
for (const b of boats) for (let t = 0; t < 120; t += 5) { vehicleAt(b, t, o3); assert.ok(sp.wet(o3[0], o3[1]), "a boat on dry land"); assert.ok(o3[1] < 0, "none on the 0-width stream"); }
console.log(`streets.test: ok (${roads.length} pieces, ${people.length} walkers, ${boats.length} boats)`);
