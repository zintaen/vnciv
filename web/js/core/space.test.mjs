// core/space: the surface agents stand on (surfaceOf) and the drawn street width rule (edgeWidth, rowWidths).
import assert from "node:assert/strict";
import { bridgeRibbonCorners, joints, riverGrid, surfaceOf, edgeWidth, rowEdges, lanesOn, PAVE, SIDEWALK, LANE_W, ROAD_W, KERB_M, createSpace, sideBridges, tileRowEdges, deepWays, mouthFade } from "./space.js";
import { polyGrid as grid, inRing as within } from "./space.js";
{ // a long outline, asked by bands of its edges: the same answer as the walk round all of it, on its corners' heights too
  const r = []; for (let i = 0; i < 900; i++) { const a = (i / 900) * 6.283185, q = 300 * (0.6 + 0.4 * Math.sin(i * 1.7) * Math.cos(i * 0.31)); r.push(Math.round(Math.cos(a) * q * 10) / 10, Math.round(Math.sin(a) * q * 10) / 10); }
  const g = grid([r]); let inn = 0; for (let i = 0; i < 6000; i++) { const x = ((i * 37) % 641) - 320.5, y = i % 3 ? ((i * 91) % 653) - 326.5 : r[((i * 2) % 1800) + 1], w = within(r, x, y); inn += w; if ((g.inside(x, y) === 0) !== w) throw new Error(`band ${x} ${y}`); }
  if (inn < 500 || inn > 5500) throw new Error("no fair sample");
}

// a tertiary street 8 m wide along x, a residential one (5.5 m) crossing it at x = 50, the ground 0.2 m up
const rows = [[3, 0, 0, 100, 0], [4, 50, -40, 50, 40]], g = () => 0.2;
const S = surfaceOf(rows, g, { off: () => -0.3 }), near = (a, b) => Math.abs(a - b) < 1e-9;
assert.ok(near(S(20, 0), 0.2 + PAVE.road(3)), "carriageway: its lift over the ground under it");
assert.ok(near(S(20, 3.9), 0.2 + PAVE.road(3)));
assert.ok(near(S(20, 4 + KERB_M / 2), 0.2 + (PAVE.walk + PAVE.road(3)) / 2), "the kerb rises to the pavement");
for (let c = 0; c < 5; c++) assert.ok(PAVE.walk - PAVE.road(c) >= 0.125 && PAVE.walk - PAVE.road(c) <= 0.15, "TCXDVN 104:2007, 8.8.3");
assert.ok(near(S(20, 5.5), 0.2 + PAVE.walk), "sidewalk band");
assert.ok(near(S(20, 4 + SIDEWALK(3) / 2 + 0.1), 0.2 - 0.3), "off every ribbon: the base under the paving");
assert.ok(near(S(50, 0), 0.2 + Math.max(PAVE.road(3), PAVE.road(4))), "a junction: the higher layer on top, as drawn");
assert.ok(near(S(102, 0), 0.2 + PAVE.road(3)), "the ribbon's end overlap (0.6 half-width) still stands");
// on a slope: follows the ground slope smoothly (no flat downhill overhang bars or floating sidewalk edges), matching geom.js ribbons()
{ // a street under a bridge: on top one stands on the deck, with a cap on what lies under it
  const deck = [3, 0, 0, 100, 0], low = [4, 50, -40, 50, 40], T = surfaceOf([deck, low], g, { groundFor: (r) => (r === deck ? () => 5.2 : g) });
  assert.ok(near(T(50, 0), 5.2 + PAVE.road(3)) && near(T(50, 0, 1.4), 0.2 + PAVE.road(4)));
}
const slope = surfaceOf([[3, 0, 0, 100, 0]], (x) => x / 100);
assert.ok(near(slope(20, 0), 20 / 100 + PAVE.road(3)) && near(slope(20, 5), 20 / 100 + PAVE.walk));
// segmented 8 % longitudinal slope + cross-slope: carriageway stays above sidewalk on flat cross-section, and follows cross-slope without floating
const longSlope = surfaceOf([[3, 0, 0, 10, 0, 20, 0, 30, 0]], (x) => 0.08 * x);
const segSlope = surfaceOf([[3, 0, 0, 10, 0, 20, 0, 30, 0]], (x, y) => 0.08 * x + 0.04 * y);
for (let x = 2; x <= 28; x += 2) {
  assert.ok(near(longSlope(x, 4.5) - longSlope(x, 0), PAVE.walk - PAVE.road(3)), `long x=${x}: the pavement above the carriageway on an 8% slope`);
  assert.ok(near(segSlope(x, 0), 0.08 * x + PAVE.road(3)), `cross x=${x}: carriageway height`);
  assert.ok(near(segSlope(x, 5.5), 0.08 * x + 0.04 * 5.5 + PAVE.walk), `cross x=${x}: sidewalk follows cross-slope`);
}
// bridge deck carried by ground() (world.js densifies the rows on it): follows the deck without dropping at side cliffs
const deck = surfaceOf([[2, 0, 0, 10, 0, 20, 0, 30, 0, 40, 0]], (x, y) => (x >= 10 && x <= 30 && Math.abs(y) <= 5.5 ? 6 : 0));
assert.ok(near(deck(20, 0), 6 + PAVE.road(2)));
assert.ok(near(deck(20, 6.5), 6 + PAVE.walk), "wide sidewalk keeps bridge deck height across step cliff");
// the width rule: the OSM width tag, else lanes × LANE_W (one direction on a one-way road), else the class width
assert.equal(edgeWidth({ cls: 3, width: 9.5, oneway: 0, lanesF: 1, lanesB: 1 }), 9.5);
assert.equal(edgeWidth({ cls: 3, width: 0, oneway: 1, lanesF: 2, lanesB: 0 }), 2 * LANE_W);
assert.equal(edgeWidth({ cls: 1, width: 0, oneway: 0, lanesF: 2, lanesB: 2 }), 4 * LANE_W);
assert.equal(edgeWidth({ cls: 4, width: 0, oneway: 0, lanesF: 0, lanesB: 0 }), ROAD_W[4]);
assert.ok(edgeWidth({ cls: 1, width: 0, oneway: 1, lanesF: 0, lanesB: 0 }) < ROAD_W[1], "one carriageway of a dual road is narrower");
const e3 = { cls: 3, pts: [0, 0, 100, 0], width: 0, oneway: 1, lanesF: 3, lanesB: 0 }, E = rowEdges(rows, [e3]);
assert.equal(E.get(rows[0]), e3); assert.equal(E.has(rows[1]), false);
{ // a street along two tiles' common side is drawn by both: the one whose core lacks it takes the neighbour's bridge (4.2 m between the two at tile 1024/366)
  const row = [2, 405, 100, 401, -100], half = [3, 390, 0, 430, 0], br = { cls: 2, flags: 8, osm: 7, pts: [-395, 100, -399, -100] }, beside = sideBridges([br, { ...br, flags: 0 }, { ...br, pts: [0, 0, 9, 9] }], 400).map((b) => ({ ...b, pts: b.pts.map((v, i) => v + (i % 2 ? 0 : 800)) }));
  assert.equal(beside.length, 1); assert.equal(rowEdges([row], []).size, 0); assert.equal(tileRowEdges([row], [], beside).get(row).osm, 7);
  const own = { cls: 3, flags: 0, osm: 1, pts: [390, 0, 400, 0] }; assert.equal(tileRowEdges([half], [own], beside).size, 0, "a quarter of it says nothing of the rest");
}
assert.deepEqual(lanesOn(e3, 3, 9.75), [3, 0, 1]); assert.deepEqual(lanesOn(e3, 3, 6), [2, 0, 1], "trimmed to ≥ 2.5 m lanes");
assert.deepEqual(lanesOn(null, 1, 16), [2, 2, 0]); assert.equal(lanesOn(null, 3, 4).slice(0, 2).reduce((a, b) => a + b), 1, "a narrow two-way street: one lane, no line");
{ // a pond on an island in a river is water, the island round it dry
  const sq = (r) => [-r, -r, r, -r, r, r, -r, r], w = createSpace({ water: [sq(90), sq(10)], land: [sq(50)], holes: true }, { roads: [] }).wet;
  assert.deepEqual([0, 30, 70, 95].map((x) => w(x, 0)), [true, false, true, false]);
}
// a bank under a street dries a river's strip as it does a water polygon (street tiles: holes)
const ground = createSpace({ rivers: [[20, 0, 0, 100, 0]], land: [[40, -8, 60, -8, 60, 8, 40, 8]], holes: true }, { roads: [] });
assert.equal(ground.wet(10, 5), true); assert.equal(ground.wet(50, 5), false);
{ // a river ends straight across, as it is drawn: the street 7 m past its source was water and its traffic swam (1015/353); two rows of one river stay round where they meet
  const g = riverGrid([[30, 0, 0, 100, 0], [30, 100, 0, 200, 80], [0, 0, -50, 100, -50]]), wet = (x, y) => g.clear(x, y, 1) < 0;
  assert.deepEqual([wet(-7, 0), wet(-0.1, 10), wet(1, 14), wet(1, 16), wet(104, -13), wet(100, -14), wet(50, -50)], [false, false, true, false, true, true, false]);
}
console.log("core/space ok");
// a tunnel no road is drawn of: its cars are not drawn either; a short one keeps its road and its cars; a street that crosses over is not its road
{ const t = (osm, cls, pts, flags = 16) => ({ osm, cls, flags, pts }), E = [t(1, 1, [0, 0, 400, 0, 800, 0]), t(2, 2, [0, 50, 100, 50]), t(3, 2, [100, 50, 300, 50], 0), t(4, 1, [-300, 0, 0, 0], 0)];
  const D = deepWays(E, [[2, 0, 50, 300, 50], [4, 200, -90, 200, 90], [1, -300, 0, 0, 0]]);
  assert.deepEqual([...D], [[1, [0, 0]]]); assert.equal(mouthFade(D.get(1), 0, 0), 1); assert.equal(mouthFade(D.get(1), 6, 0), 0.5); assert.equal(mouthFade(D.get(1), 800, 0), 0); assert.equal(deepWays([E[2]], []).size, 0); }
{ // a deck over a crest: each piece ends where the next begins (it reached 1.2 m on, over the next one's paint); its free ends still reach
  const row = [2, 0, 0, 20, 0, 40, 0], J = joints([row])[0], h = (x) => 5 - Math.abs(x - 20) * 0.05, a = bridgeRibbonCorners(0, 0, 20, 0, 5, 1.2, h, J, 0), b = bridgeRibbonCorners(20, 0, 40, 0, 5, 1.2, h, J, 1);
  assert.deepEqual([a[0], a[6], a[8], b[0], b[2], b[6]], [-1.2, 20, 5, 20, 5, 41.2]); }
