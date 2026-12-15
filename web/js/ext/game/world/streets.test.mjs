// node web/js/ext/game/world/streets.test.mjs — the fitted ground plan (streets.js) and the placement (place.js) on a
// small made-up scene: no road drawn into a building, ML footprints that clash dropped, shallow overlaps snapped,
// walkers on sidewalks only, boats on water only.
import assert from "node:assert/strict";
import { fitScene, fitRoads, snapBuildings, GAP } from "./streets.js";
import { isRealJunction, signSpots } from "./spots.js";
import { furniture, crowds, sidewalkWalkers, crossingWalkers, walkAt, separate, onZebra, boatPlan, scheduled, scheduledAt, buffaloCrossings, stepCrosser, MIN_GAP, stepWalker, crossing, pedSignals, surfaceRail } from "./place.js";
import { zebraSpots } from "../geom.js";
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
// a space built in steps keeps the grids made from the very same arrays, and answers as a fresh one does
{
  const re = createSpace(S, { roads: S.roads, reuse: F.space }), fresh = createSpace(S, { roads: S.roads });
  assert.equal(re.road, F.space.road, "same roads: the road grid kept");
  assert.notEqual(re.buildings, F.space.buildings, "the ML footprints added: buildings rebuilt");
  const T = { ...S, rail: [[1, -50, 0, 50, 0]] }, rt = createSpace(T, { roads: S.roads, reuse: re });
  assert.notEqual(rt.railGrid, re.railGrid); assert.equal(rt.buildings, re.buildings);
  for (let k = 0; k < 200; k++) { const x = (k * 37) % 300 - 150, y = (k * 53) % 300 - 150; assert.deepEqual([re.clear(x, y), re.hit(x, y, 1), re.wet(x, y), re.rail(x, y)], [fresh.clear(x, y), fresh.hit(x, y, 1), fresh.wet(x, y), fresh.rail(x, y)]); }
}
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
// sidewalk walkers turn back on the same sidewalk (their side of the line never changes)
const sw = people.find((o) => o.p);
{
  const pts = [];
  for (let t = 0; t < 200; t += 0.5) { walkAt(sw, t, o3); pts.push([o3[0], o3[1]]); }
  for (let i = 1; i < pts.length; i++) assert.ok(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) < 1.6, "no jump across the street");
}
// zebra crossers: on a carriageway only on the zebra, with waits at the kerb
const Z = { ...C, roads: [[2, -200, -300, 0, -300], [2, 0, -300, 200, -300]], buildings: [], buildings_ms: [], rivers: [] };
const ZF = { ...Z, ...fitScene(Z) }, zsp = createSpace(ZF, { roads: ZF.roads }), spots = zebraSpots(ZF.lines, (c) => 10);
assert.ok(spots.length >= 1);
const cw = crossingWalkers(spots, zsp, 0, -300, 3, 6);
assert.ok(cw.length >= 3 && cw.every((o) => o.legs.some((g) => g.wait)));
let onCarriage = 0;
for (const o of cw) for (let t = 0; t < o.T; t += 0.5) { walkAt(o, t, o3); if (zsp.clear(o3[0], o3[1]) < 0.25) { onCarriage++; assert.ok(onZebra(spots, o3[0], o3[1]), "off the zebra on the street"); } }
assert.ok(onCarriage > 0, "they do cross");
// stepped crossers wait at the kerb while canGo says no, then cross
{
  const o = { ...cw[0], off: 0, k: null };
  for (let i = 0; i < 400; i++) { stepWalker(o, 0.5, () => false, o3); assert.ok(!crossing(o), "crossed while told to wait"); }
  let crossed = false;
  for (let i = 0; i < 400; i++) { stepWalker(o, 0.5, () => true, o3); if (crossing(o)) crossed = true; }
  assert.ok(crossed);
}
// pedestrian phase: walk while the crossed road's light is red
{
  const g = { nodes: [{ x: 0, y: -300, e: [0], light: {} }], edges: [{ a: 0, b: 1, pts: [0, -300, 100, -300] }] };
  const z = { x: 10, y: -300, ux: 1, uy: 0 };
  assert.equal(pedSignals(g, () => "red")(z, 0), true);
  assert.equal(pedSignals(g, () => "green")(z, 0), false);
  assert.equal(pedSignals(g, () => "red")({ x: 500, y: 500, ux: 1, uy: 0 }, 0), null, "no signal near");
}
// separation: walkers closer than MIN_GAP are pushed apart where they stay on foot
const P = new Float64Array([10, 20, 10.1, 20, 10.05, 20.1]);
separate(P, () => true);
for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(Math.hypot(P[2 * i] - P[2 * j], P[2 * i + 1] - P[2 * j + 1]) >= MIN_GAP - 0.02);
// two on a narrow strip (a zebra's edge) where neither can be pushed along the line between them: one steps aside
const Q = new Float64Array([0, 0, 0.2, 0]);
separate(Q, (x, y) => Math.abs(x - 0.1) <= 0.1 + 1e-9 && Math.abs(y) < 5);
assert.ok(Math.hypot(Q[0] - Q[2], Q[1] - Q[3]) >= MIN_GAP - 0.02, `apart: ${[...Q]}`);
// ten held at one kerb by the light: all apart
const K = new Float64Array(20).map((_, i) => (i % 2 ? 0 : 0.05 * i) + Math.sin(i) * 0.03);
separate(K, () => true);
for (let i = 0; i < 10; i++) for (let j = i + 1; j < 10; j++) assert.ok(Math.hypot(K[2 * i] - K[2 * j], K[2 * i + 1] - K[2 * j + 1]) >= 0.45, `kerb crowd ${i} ${j}`);
// one standing (V 0) and one walking by (V 1.3): the standing one holds its place, the walker steps aside the whole gap
const SW = new Float64Array([0, 0, 0.3, 0]);
separate(SW, () => true, 12, [0, 1.3]);
assert.deepEqual([SW[0], SW[1]], [0, 0], "the standing one is not shoved");
assert.ok(Math.hypot(SW[2], SW[3]) >= MIN_GAP, `the walker stepped aside: ${[...SW]}`);
// the walker against a wall (no room on its side): the even push, as before
const SX = new Float64Array([0, 0, 0.3, 0]);
separate(SX, (x) => x <= 0.3 + 1e-9, 12, [0, 1.3]);
assert.ok(Math.hypot(SX[0] - SX[2], SX[1] - SX[3]) >= MIN_GAP - 0.02, `apart at a wall: ${[...SX]}`);
// boats keep right on a wide river: two boats going opposite ways never on the same line
assert.ok(boats.every((b) => b.lane > 0), "the 30 m river has two lanes");
// trains by the timetable: standing at the station from arr to dep, gone after, on the track
const T = { ...C, map: { x: 0, y: 0, m_per_unit: 200 }, rail: [[0, -1000, 50, 1000, 50]] };
const transit = { rail: { stations: [{ x: 0, y: -0.25 }], trains: [{ id: "SE9", dir: "S", stops: [[0, 600, 610]] }] } };
const trs = scheduled(T, transit, null);
assert.equal(trs.length, 1);
assert.deepEqual(scheduledAt(trs[0], 605, 0, o3).slice(0, 2).map(Math.round), [0, 50], "at the station during its stop");
assert.ok(scheduledAt(trs[0], 599, 0, [0, 0, 0]) && scheduledAt(trs[0], 640, 0, [0, 0, 0]) === null, "coming in before, gone 30 min after");
// a buffalo waits at the kerb while a vehicle is near, then crosses
const [bf] = buffaloCrossings(S.roads, sp, 0, 0, 5, 1);
assert.ok(bf, "a buffalo walk across the residential street"); {
  bf.s = 0; bf.dir = 1;
  for (let i = 0; i < 400; i++) stepCrosser(bf, 0.5, () => true);
  assert.ok(sp.clear(bf.x, bf.y) >= 0, "blocked: it never steps on the street");
  let crossed = false;
  for (let i = 0; i < 400; i++) { stepCrosser(bf, 0.5, () => false); if (sp.clear(bf.x, bf.y) < 0) crossed = true; }
  assert.ok(crossed, "free: it crosses");
}
// surfaceRail drops connected kind===1 underground tunnel components touching a building while keeping surface/elevated rail
{
  const sr = surfaceRail([
    [0, -100, 0, 100, 0],     // surface rail touching building: preserved
    [1, -50, 0, 50, 0],       // subway segment hitting building
    [1, 50, 0, 150, 0],       // connected continuation of that underground subway: also dropped
    [1, -50, 80, 100, 80],    // separate elevated metro clear of buildings: preserved
  ], (x, y) => Math.abs(x) < 5 && Math.abs(y) < 5);
  assert.equal(sr.length, 2);
  assert.equal(sr[0][0], 0);
  assert.equal(sr[1][2], 80);
}
// utility poles maintain >= 2.4 m center clearance from nearby tree trunks while still placing on clear segments
{
  const PC = {
    id: "pole_gap", half_m: 400, base: "land",
    roads: [[3, -200, 0, 200, 0]],
    buildings: [], buildings_ms: [], rivers: [], markets: [], landmarks: [], parks: [],
  };
  const PF = fitScene(PC), PS = { ...PC, ...PF }, psp = createSpace(PS, { roads: PS.roads });
  const pf = furniture(PS, PS.roads, psp, rng(11), {
    trees: { classes: [3], every_m: 16, sides: [1], r: 0.4 },
    poles: { classes: [3], every_m: 16, sides: [1], r: 0.25 },
    lamps: { classes: [], every_m: 38, sides: [-1], r: 0.2 },
  });
  assert.ok(pf.trees.length > 0 && pf.poles.length === 0, "poles sharing tree spots are excluded when within 2.4 m");
  const pf2 = furniture(PS, PS.roads, psp, rng(11), {
    trees: { classes: [3], every_m: 32, sides: [1], r: 0.4 },
    poles: { classes: [3], every_m: 16, sides: [1], r: 0.25 },
    lamps: { classes: [], every_m: 38, sides: [-1], r: 0.2 },
  });
  assert.ok(pf2.poles.length > 0, "poles still place along clear spans");
  for (const [px, py] of pf2.poles) for (const [tx, ty] of pf2.trees) {
    assert.ok(Math.hypot(px - tx, py - ty) >= 2.4, `pole (${px},${py}) too close to tree (${tx},${ty})`);
  }
}
// spots.js: mid-block service/footway nodes get 0 street plates; real 2-street junctions get 1 post with stacked boards; fitScene loads coreRoads
{
  const mkCore = () => {
    const nodes = [{ x: -50, y: 0, e: [0, 1, 2] }, { x: 0, y: 0, e: [0, 3, 4] }, { x: 50, y: 0, e: [3] }, { x: -50, y: -40, e: [2] }, { x: 0, y: 50, e: [4] }];
    const edges = [
      { id: 0, a: 0, b: 1, cls: 2, flags: 0, oneway: 0, lanesF: 1, lanesB: 1, width: 8, name: "Lê Duẩn", pts: new Float64Array([-50, 0, 0, 0]) },
      { id: 1, a: 1, b: 2, cls: 2, flags: 0, oneway: 0, lanesF: 1, lanesB: 1, width: 8, name: "Lê Duẩn", pts: new Float64Array([0, 0, 50, 0]) },
      { id: 2, a: 0, b: 3, cls: 6, flags: 0, oneway: 0, lanesF: 1, lanesB: 1, width: 3.5, name: "", pts: new Float64Array([-50, 0, -50, -40]) },
      { id: 3, a: 1, b: 2, cls: 2, flags: 0, oneway: 0, lanesF: 1, lanesB: 1, width: 8, name: "Lê Duẩn", pts: new Float64Array([0, 0, 50, 0]) },
      { id: 4, a: 1, b: 4, cls: 2, flags: 0, oneway: 0, lanesF: 1, lanesB: 1, width: 8, name: "Nam Kỳ Khởi Nghĩa", pts: new Float64Array([0, 0, 0, 50]) },
    ];
    nodes[0].e = [0, 2]; nodes[1].e = [0, 3, 4];
    const plates = [
      { name: "Lê Duẩn", x: -43, y: -6, h: 0 }, // mid-block driveway node (cls 6): must be skipped
      { name: "Lê Duẩn", x: 7, y: -6, h: 0 },   // real junction (Lê Duẩn x Nam Kỳ Khởi Nghĩa)
    ];
    return { nodes, edges, plates, signs: [] };
  };
  const core = mkCore();
  assert.equal(isRealJunction(core, 0), false, "mid-block driveway node is not a street junction");
  assert.equal(isRealJunction(core, 1), true, "intersection of 2 distinct named drivable streets is a real junction");
  const spJ = createSpace({ buildings: [], water: [], rivers: [], land: [] }, { roads: [[2, -50, 0, 50, 0], [2, 0, 0, 0, 50]] });
  const js = signSpots(core, spJ);
  const posts = js.filter((s) => s.hasPost !== false);
  const faces = new Set(js.map((s) => s.face));
  assert.equal(posts.length, 1, "one corner post at real junction, 0 at mid-block node");
  assert.ok(faces.has("Lê Duẩn") && faces.has("Nam Kỳ Khởi Nghĩa"), "corner post stacks both crossing street names");
  assert.ok(js.every((s) => Math.hypot(s.x - (-43), s.y - (-6)) > 5), "no plate near mid-block node");

  const tunnel6 = { id: 5, a: 0, b: 1, cls: 6, flags: 16, oneway: 0, lanesF: 1, lanesB: 1, width: 3.5, name: "Hầm", pts: new Float64Array([-40, 0, 40, 0]) };
  const fc = fitScene({ half_m: 100, roads: [[3, -50, 20, 50, 20]], buildings: [], coreRoads: { edges: [...core.edges, tunnel6] } });
  assert.ok(fc.roads.some((r) => r[0] === 3) && fc.roads.some((r) => r[0] === 6), "fitScene keeps continuous cls 3 roads and appends surface cls 6 driveways from coreRoads");
  assert.ok(!fc.lines.some((r) => fc.edges?.get(r) === tunnel6), "fitScene excludes tunnel edges");
}
console.log(`streets.test: ok (${roads.length} pieces, ${people.length} walkers, ${boats.length} boats)`);
