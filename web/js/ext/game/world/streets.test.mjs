// node web/js/ext/game/world/streets.test.mjs — the fitted ground plan (streets.js) and the placement (place.js) on a
// small made-up scene: no road drawn into a building, ML footprints that clash dropped, shallow overlaps snapped,
// walkers on sidewalks only, boats on water only.
import assert from "node:assert/strict";
import { fitScene, noStripsUnder, fitRoads, snapBuildings, GAP } from "./streets.js";
import { isRealJunction, signSpots } from "./spots.js";
import { furniture, poleLamp, lampReach, crowds, sidewalkWalkers, crossingWalkers, walkAt, separate, onZebra, boatPlan, boatFits, scheduled, runsWithin, scheduledAt, MIN_GAP, stepWalker, crossing, blocksZebra, pedSignals, surfaceRail } from "./place.js";
import { zebraSpots } from "../geom.js";
import { holds, joined, joints, ribbonCorners, surfaceOf, KERB_M, PAVE, SIDEWALK, createSpace, segPoly, inRing, ringDist } from "../../../core/space.js";
import { ribbons, topOf } from "../geom.js";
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

{ // at a junction it may change its width at once: what lies beyond is no narrower for the narrow part before it
  const X = fitRoads([[4, 0, 0, 40, 0, 100, 0], [4, 40, -50, 40, 50]], [box(11, 2, 19, 12)]).roads.filter((r) => r.src[2] === 0 && r.src[1] === 0), wide = (x) => X.find((r) => r[1] <= x && r.at(-2) >= x).w;
  assert.ok(wide(15) <= 3.2 && wide(26) > 3.2 && wide(26) < 5.5 && wide(40.4) === 5.5, "drawn in before the junction, whole after it");
}
{ // who needs a length more than the kerb gets the piece it was cut from, with the width drawn at each point (core/space.js joined)
  const J = joined(roads), len = (R) => R.reduce((n, r) => { for (let i = 1; i + 3 < r.length; i += 2) n += Math.hypot(r[i + 2] - r[i], r[i + 3] - r[i + 1]); return n; }, 0);
  assert.ok(J.length < roads.length / 2 && Math.abs(len(J) - len(roads)) < 1e-6 && J.every((r) => !r.ws || (r.ws.length === (r.length - 1) / 2 && Math.max(...r.ws) <= r.w)), `${roads.length} pieces, ${J.length} joined`);
  const cut = J.filter((r) => !roads.includes(r)); assert.ok(cut.length && cut.every((m) => roads.some((r) => holds(m, r))) && !holds([3, 0, 0, 9, 9], [3, 0, 0, 5, 5]), "a joined line knows the pieces it was made from: its paint goes up on a bridge with them");
}
{ // drawn and walked on are the same ground, over bends and where the kerb draws in; and the pavement's outer edge has no tooth where two pieces meet
  const R = fitRoads([[3, 0, 0, 40, 0, 62, 12, 80, 40, 80, 90]], [box(38, 5, 46, 14), box(66, 50, 74.5, 62)]).roads.filter((r) => r[0] === 3), top = topOf([ribbons(R, (c, r) => ({ w: r.w + SIDEWALK(c), in: r.w + 2 * KERB_M, c: "#888888", lift: PAVE.walk })), ribbons(R, (c, r) => ({ w: r.w + 2 * KERB_M, in: r.w, liftIn: PAVE.road(c), c: "#888888", lift: PAVE.walk })), ribbons(R, (c, r) => ({ w: r.w, c: "#888888", lift: PAVE.road(c) }))]), walk = surfaceOf(R, () => 0);
  let n = 0, bad = 0; for (let x = 6; x < 90; x += 0.37) for (let y = -8; y < 84; y += 0.41) { const h = top(x, y); n++; if (Math.abs((h > -1 ? h : 0) - walk(x, y)) > 0.005) bad++; }
  assert.ok(R.length > 20 && bad / n < 0.001, `${bad} of ${n} points where the drawing and the ground differ (${R.length} pieces)`);
  // (across the pavement's edge on the outer side of the bends, a step of 10 cm along moves it by the lean and the turn alone; but for the step a car's 2.4 m keeps to a narrower passage)
  const J = joints(R); let worst = 0, prev = null;
  R.forEach((r, k) => { for (let i = 1; i + 3 < r.length; i += 2) { const q = ribbonCorners(r[i], r[i + 1], r[i + 2], r[i + 3], (r.w + SIDEWALK(3)) / 2, () => 0, J[k], (i - 1) / 2); if (prev && (i > 1 || Math.max(r.w, R[k - 1].w) !== 2.4)) worst = Math.max(worst, Math.hypot(q[3] - prev[0], q[4] - prev[1]), Math.hypot(q[0] - prev[2], q[1] - prev[3])); prev = [q[6], q[7], q[9], q[10]]; } });
  assert.ok(worst < 0.06, `the edge jumps ${worst.toFixed(2)} m from one piece to the next`);
}
// its kerbs run in a line: from one piece to the next the width changes by 10 cm (5 a side) at most, though the houses leave 3.2 m and then the full width (but a piece keeps 2.4 m for a car beside a narrower one)
for (const [i, r] of roads.entries()) { const p = roads[i - 1]; if (p && p.src === r.src && p.at(-2) === r[1] && p.at(-1) === r[2]) assert.ok(Math.abs(p.w - r.w) <= 0.1 + 1e-9 || Math.max(p.w, r.w) === 2.4, `a step of ${Math.abs(p.w - r.w)} m at ${r[1]}, ${r[2]}`); }

// buildings: the two houses overlapping by 0.5 m (simplification) are snapped apart
const snapped = snapBuildings(C.buildings);
const xs = (r) => r.filter((_, i) => i >= 2 && i % 2 === 0);
assert.ok(Math.max(...xs(snapped[2])) <= Math.min(...xs(snapped[3])) + 1e-9, "the smaller's wall moved onto the larger's");
assert.deepEqual(snapped[0], C.buildings[0], "the others untouched");

// ML footprints: the one inside a mapped house goes, the free-standing one stays, the one reaching into the street keeps the
// part behind it (the street narrows to 3 m for it, no more)
const F = fitScene(C);
assert.deepEqual(F.buildings_ms.map((r) => r[2]), [80, 150]); assert.ok(Math.min(...F.buildings_ms[0].filter((_, i) => i > 2 && i % 2)) > 1.1, "clear of the narrowed street");
// a block with an alley (a service road, 4 m) through it: a part on each side, the alley open between them; a block round
// the end of an alley (a U) stays one ring; a footprint mostly on a street: nothing; a row of touching houses: all of
// them; a block over a mapped house keeps the parts beside it; the footpath stays free
{
  const kept = (ms, roads, extra = {}) => fitScene({ id: "k", half_m: 400, base: "land", roads, buildings: [], rivers: [], ...extra, buildings_ms: ms }).buildings_ms;
  const area = (r) => { let a = 0; for (let i = 2, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return Math.abs(a / 2); }, sum = (l) => l.reduce((a, r) => a + area(r), 0);
  const block = box(0, 0, 60, 40), alley = kept([block], [[6, 30, -50, 30, 90]]);
  assert.equal(alley.length, 2, "a part on each side of the alley");
  assert.ok(alley.every((r) => r.src === block && r[0] === block[0] && xs(r).every((x) => x <= 28 + 1e-6 || x >= 32 - 1e-6)) && Math.abs(sum(alley) - 56 * 40) < 1e-6, "the alley open, the rest of the block kept");
  assert.equal(kept([box(0, -3, 12, 3)], [[4, -100, 0, 100, 0]]).length, 0, "nothing of a footprint on the street");
  const row = [0, 1, 2, 3, 4].map((i) => box(i * 4, 20, i * 4 + 4.4, 34)); // (each 0.4 m into the next)
  assert.equal(kept(row, [[4, -100, 0, 100, 0]]).length, 5, "a row of touching houses stays");
  const U = [90, 1, 0, 0, 60, 0, 60, 40, 40, 40, 40, 20, 20, 20, 20, 40, 0, 40], legs = kept([U], [[6, -50, 30, 110, 30]]); // (the alley crosses both legs of the U)
  assert.ok(legs.length === 3 && Math.abs(sum(legs) - (area(U) - 2 * 20 * 4)) < 1e-6, "a U cut across its legs: three parts, no seam between them");
  const over = kept([box(0, 0, 40, 20)], [], { buildings: [box(10, -5, 20, 25)] });
  assert.ok(over.length === 2 && Math.abs(sum(over) - 600) < 1e-6, "the mapped house keeps its ground");
  // two houses across one block, the second with no corner in it: the wall cut for the first lies in the second, cut again
  const two = [box(10, -6, 21, 26), box(9, -5, 12, 60)], twice = kept([box(0, 0, 40, 20)], [], { buildings: two });
  assert.ok(twice.length === 2 && twice.every((r) => xs(r).every((x) => x <= 9.31 || x >= 21 - 1e-6)), "no part's corner in a house");
  const walk = kept([box(0, 3, 12, 20)], [[4, -100, 0, 100, 0]]); // (2.5 m of carriageway, as the house leaves it, and the footpath gives way to it)
  assert.ok(walk.length === 1 && Math.min(...walk[0].filter((_, i) => i > 2 && i % 2)) === 3, "whole: the assumed footpath gives way");
  const gone = Object.assign(box(0, 7.5, 8, 14), { gone: true }); // (2.5 m off a through street's kerb)
  assert.equal(kept([gone], [[2, -100, 0, 100, 0]]).length, 0, "on the pavement and not in the raster: no house"); assert.equal(kept([gone], [[4, -100, 0, 100, 0]]).length, 1, "on a residential street it stays");
  assert.equal(kept([block], [], { measured: { inside: (x) => x > 50 } }).length, 0, "not into a measured street");
}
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
// a lamp's head hangs nearer the road than its post, on a power pole too (the poles were turned, their lamps not: they lit the houses, not the road)
{ const L = [...f.lamps, ...f.poles.map(poleLamp)]; assert.ok(f.poles.length && f.lamps.length); for (const l of L) { const [rx, ry] = lampReach(l); assert.ok(sp.clear(l[0] + rx, l[1] + ry) < sp.clear(l[0], l[1]) - 1, `a lamp turned away from its road at ${l}`); } }
for (const [x, y] of [...f.trees, ...f.poles]) assert.ok(sp.clear(x, y) >= 0.25 && !sp.hit(x, y, 0.2) && !sp.wet(x, y));
const o3 = [0, 0, 0];
const people = [...crowds(S, sp), ...sidewalkWalkers(S.roads, sp, 0, 0, 29, 40)];
assert.ok(people.some((o) => o.p), "some sidewalk walkers");
for (const o of people) for (let t = 0; t < 120; t += 5) {
  walkAt(o, t, o3); // (as the game walks them: on their own side of the street)
  assert.ok(sp.clear(o3[0], o3[1]) >= 0.25 && !sp.hit(o3[0], o3[1], 0.25) && !sp.wet(o3[0], o3[1]), `walker at ${o3}`);
}
const boats = boatPlan(S, sp);
assert.ok(boats.length > 0, "boats on the 30 m river");
for (const b of boats) for (let t = 0; t < 120; t += 5) { vehicleAt(b, t, o3); assert.ok(sp.wet(o3[0], o3[1]), "a boat on dry land"); assert.ok(o3[1] < 0, "none on the 0-width stream"); }
{ // a house on stilts on the outer bank of a bend: no hull swings its bow into it
  const T = { ...S, rivers: [[40, -400, 0, 0, 0, 145, 373]] }, B = boatPlan(T, { wet: () => true, hit: (x, y, r) => Math.hypot(x - 7, y + 7) < 2 + r }), q = [0, 0, 0]; assert.ok(B.length > 0, "boats beside the house");
  for (const b of B) for (let t = 0; t < 1500; t += 0.5) { if (!vehicleAt(b, t, q)) continue; const c = Math.cos(q[2]), s = Math.sin(q[2]); for (let f = -5.5; f <= 5.5; f += 0.5) for (const o of [-1.3, 1.3]) assert.ok(Math.hypot(q[0] + c * f - s * o - 7, q[1] + s * f + c * o + 7) > 2, "a bow in the house"); }
  { const wall = { wet: () => true, hit: (x, y, r) => x + r > 15 && Math.abs(y) < 20 }, open = { wet: () => true, hit: () => false }, [b] = boatPlan({ ...S, rivers: [[40, 0, -300, 0, 300]] }, wall); assert.equal(b.lane, 12, "3 m off its lane the planned hull goes by"); assert.ok(boatFits(b, wall, 11, 2.6) && !boatFits(b, wall, 26, 6.3) && boatFits(b, open, 26, 6.3), "a barge only where it has room"); }
}
{ // where two rivers meet: no two boats by each other's way
  const T = { ...S, rivers: [[40, -400, 0, 400, 0], [40, 0, -400, 0, 400]] }, B = boatPlan(T, { wet: () => true, hit: () => false }), a = [0, 0, 0], b = [0, 0, 0]; assert.ok(B.length >= 3);
  for (let t = 0; t < 1500; t += 1) for (let i = 0; i < B.length; i++) for (let j = 0; j < i; j++) { vehicleAt(B[i], t, a); vehicleAt(B[j], t, b); assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 7.5, `two boats ${Math.hypot(a[0] - b[0], a[1] - b[1]).toFixed(1)} m apart`); }
}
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
  for (let off = 0; off < cw[0].T; off += 1) { const q = { ...cw[0], off, k: null }; stepWalker(q, 0.1, () => false, o3); assert.ok(!crossing(q), "comes into being on the crossing at red"); }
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
// who keeps people off a crossing: a vehicle on the stripes or too near to stop, not one standing at its line, driving off or far enough
{
  const z = { x: 0, y: 0, ux: 1, uy: 0, w: 8, cls: 3 }, car = (x, v, y = -2, h = 0) => blocksZebra(z, { x, y, h, v, len: 4.4, w: 1.8 });
  assert.ok(car(0, 0), "stands on it"); assert.ok(car(-12, 8), "too near to stop");
  assert.ok(!car(-7, 0), "waits at its line"); assert.ok(!car(-35, 8), "can stop"); assert.ok(!car(8, 8), "has driven over it");
  assert.ok(!car(-8, 6, -8, Math.PI / 2), "drives along the cross street");
}
// separation: walkers closer than MIN_GAP are pushed apart where they stay on foot
{ // (three in a line between a kerb and a house: the middle one was pushed to and fro and stood in the others)
  const L = new Float64Array([0, 0, 0.4, 0, 0.7, 0]); separate(L, (x, y) => x >= 0 && x <= 0.7 && Math.abs(y) < 1);
  for (const [a, b] of [[0, 1], [1, 2], [0, 2]]) assert.ok(Math.hypot(L[2 * a] - L[2 * b], L[2 * a + 1] - L[2 * b + 1]) > 0.45, `${a} and ${b} apart: ${L}`);
}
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
{ // a train on a line of 40 s only is announced all the time from 75 s before until it has gone (a barrier opened before it)
  const o = { at: (m) => (m >= 600 && m <= 600 + 40 / 60 ? 1 : null) };
  for (let s = -74; s <= 40; s++) assert.ok(runsWithin(o, 600 + s / 60, 75), `${s} s`);
  assert.ok(!runsWithin(o, 600 - 76 / 60, 75) && !runsWithin(o, 601, 75));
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
  assert.ok(pf.trees.length > 0 && pf.poles.length > 0 && pf.poles.every(([x, y]) => pf.trees.every(([a, b]) => Math.hypot(x - a, y - b) >= 2.4)), "a pole whose place a tree has stands aside, 2.4 m from the trunk");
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
{ // a road across a hillside: its side faces reach into the ground on the low side
  const { ribbons } = await import("../geom.js"), hill = (x, y) => 0.6 * y, b = ribbons([[4, 0, 0, 50, 0]], () => ({ w: 16, c: "#888888", lift: 0.1, sides: { w: 16, lift: 0.1, d: 0.5, c: "#888888" } }), hill);
  let low = Infinity; for (let i = 0; i < b.position.length; i += 3) if (b.position[i + 2] > 7.9) low = Math.min(low, b.position[i + 1]); assert.ok(low < hill(0, -8) - 0.1, `${low}`);
}
console.log(`streets.test: ok (${roads.length} pieces, ${people.length} walkers, ${boats.length} boats)`);
// a row no footway is known for wears a verge, a narrower lane; a sidewalk tag wins; no street trees or lamps along it
{
  const { plan } = await import("../detail/tiles.js"), T = (settlement) => ({ z: 12, x: 0, y: 0, half_m: 400, map: { x: 0, y: 0 }, settlement, roads: [[4, -300, 0, 300, 0]], buildings: [], buildings_ms: [] });
  const rural = plan(T("rural")), city = plan(T("city"));
  assert.ok(rural.roads.every((r) => r.soft && r.top === 1 && r.w === 3.5) && !rural.furniture.trees.length && !rural.furniture.lamps.length, "a village lane: a verge, concrete, no row of trees or lamps");
  assert.ok(city.roads.every((r) => !r.soft) && city.furniture.trees.length > 0, "a town's street keeps its footway and trees");
}
// no block stands in another: two crooked houses that share 25 cm of wall, a corner in a neighbour's side, a mapped one over a mapped one
{
  const C2 = { id: "k", half_m: 400, base: "land", roads: [], rivers: [], buildings: [box(0, 0, 10, 10), box(9.7, 2, 16, 8)], buildings_ms: [box(-6, 0, 0.25, 10, 0), [0, 0, 5, 9.8, 12, 20, -2, 20], box(-6, 9.9, 1, 18, 0)] };
  const F2 = fitScene(C2), all = [...F2.buildings, ...F2.buildings_ms]; let deep = 0;
  all.forEach((a, i) => all.forEach((b, j) => { if (i !== j) for (let k = 2, l = a.length - 2; k < a.length; l = k, k += 2) for (let t = 0; t < 1; t += 0.05) { const x = a[l] + (a[k] - a[l]) * t, y = a[l + 1] + (a[k + 1] - a[l + 1]) * t; if (inRing(b, x, y, 2)) deep = Math.max(deep, ringDist(b, x, y, 2)); } }));
  assert.ok(all.length === 5 && deep < 0.05, `blocks stand ${deep} m in each other`);
}
// a house over the water is neither cut nor left out, whatever height it has: the builders say which stand on posts
{
  const { plan } = await import("../detail/tiles.js"), pond = [0, 0, 60, 0, 60, 40, 0, 40];
  const p = plan({ z: 12, x: 0, y: 0, half_m: 400, map: { x: 0, y: 0 }, settlement: "rural", roads: [], buildings: [], buildings_ms: [box(-9, 5, 3, 15), box(-9, 20, 3, 30), box(20, 10, 30, 20)].map((r) => [60, 4, ...r.slice(2)]), water: [pond], posts_ms: [1, 2] });
  const east = (r) => Math.max(...r.filter((_, i) => i > 1 && !(i & 1)));
  assert.deepEqual(p.ms.map(east).sort((a, b) => a - b), [3, 3, 30], "every house keeps its whole outline");
  const { buildings } = await import("../geom.js"), low = buildings(p.ms.filter((r) => r.posts), () => 0, { detail: false }), ys = Array.from(low.position).filter((_, i) => i % 3 === 1);
  assert.ok(Math.abs(Math.min(...ys) + 0.35) < 1e-6 && ys.some((y) => Math.abs(y - 1.2) < 1e-3), "its floor is up on posts, their feet under the land");
}
// the street trees by the street (place.js treeRule): spacing in the rules' ranges, the tall kinds only where the pavement is widest, none within 5 m of a corner
{
  const { treeRule, lampSides, FURNITURE: FN } = await import("./place.js"), T = FN.trees;
  assert.deepEqual([[1], [1, 0, 0, 1, 0], [3], [4]].map((r) => treeRule(T, r)), [[14, true], [14, true], [12, false], [16, false]]); assert.deepEqual(treeRule(T, Object.assign([1], { walk: 1.5 })), [16, false]);
  const on = (w) => [0, 1].map((k) => lampSides(FN.lamps, Object.assign([2], { w }))(k).join()); assert.deepEqual([6, 9, 13].map(on), [["-1", "-1"], ["-1", "1"], ["-1,1", "-1,1"]]); // (TCVN 13608:2023: one side, staggered, facing)
  const C = { half_m: 300, roads: [[3, -200, 0, 0, 0], [3, 0, 0, 200, 0], [3, 0, 0, 0, 200], [3, 0, -200, 0, 0]] }, tsp = createSpace(C, { roads: C.roads }), L = furniture(C, C.roads, tsp, rng(5), { ...FN, poles: { ...FN.poles, classes: [] }, lamps: { ...FN.lamps, classes: [] } }).trees;
  assert.ok(L.length > 40 && L.every(([x, y, k, middle]) => middle && k === 0)); for (const [x, y] of L) for (const d of [-4.9, 4.9]) assert.ok(tsp.clear(x + d, y) >= 0 || tsp.clear(x, y) > 5 || Math.abs(y) > Math.abs(x), `${[x, y]}`);
}// trees 12 m apart take no power pole's place: a pole stands a little aside, 2.4 m from every trunk
{
  const C = { half_m: 600, roads: [[2, -500, 0, 500, 0]] }, sp = createSpace(C, { roads: C.roads }), F = furniture(C, C.roads, sp, rng(5));
  assert.equal(F.poles.length, 31); assert.ok(F.poles.every(([x, y]) => F.trees.every(([a, b]) => Math.hypot(x - a, y - b) >= 2.4)));
  assert.equal(F.lamps.length, 43, 'the lamps keep their 23 m'); assert.ok(F.trees.length > 140 && F.lamps.every(([x, y]) => F.trees.every(([a, b]) => Math.hypot(x - a, y - b) >= 5)), 'no trunk within 5 m of a lamp');
}
{ // a bridge: its lamps stand on its footway (1.2 m wide), over land they keep 1.6 m from the carriageway
  const C = { half_m: 300, roads: [[2, -250, 0, 250, 0]], water: [[-60, -100, 60, -100, 60, 100, -60, 100]] }, sp = createSpace(C, { roads: C.roads }), L = furniture(C, C.roads, sp, rng(5)).lamps, w = sp.road.clear(0, 0) * -1;
  const off = (over) => L.filter(([x]) => Math.abs(x) < 60 === over).map(([, y]) => Math.abs(y) - w); assert.ok(off(true).length > 2 && off(true).every((d) => d > 0.5 && d < 1.2), `${off(true)}`); assert.ok(off(false).every((d) => d > 1.5), `${off(false)}`);
}
{ // a strip of land under a street on a level over the water goes (Huế's Trường Tiền); a causeway's stays, and so does one that both use, and an island
  const box = (x) => [x, 0, x + 10, 0, x + 10, 100, x, 100], e = (x, layer) => ({ layer, flags: 0, pts: [x + 5, -20, x + 5, 120] }), land = [box(0), box(50), box(100), box(150)], isles = [land[3]];
  const left = noStripsUnder({ land, isles, coreRoads: { edges: [e(0, 2), e(50, 0), e(100, 1), e(100, 0), e(150, 1)] } });
  assert.deepEqual(left, [land[1], land[2], land[3]]);
}
// no pole where the power lines are proven to lie underground (Lê Lợi in the former Quận 1, round Hồ Gươm); elsewhere one transformer in some 300 m of wired street
{
  const { buried } = await import("./underground.js"); assert.ok(buried(4587.83, 7226.69) && buried(4130.341, 1512.695) && !buried(4587.83, 7300) && !buried(4129.91, 1530));
  const at = (map) => { const C = { half_m: 900, map: { ...map, m_per_unit: 200 }, roads: [[2, -850, 0, 850, 0], [3, -850, 200, 850, 200], [3, -850, -200, 850, -200]] }; return furniture(C, C.roads, createSpace(C, { roads: C.roads }), rng(5)).poles; };
  assert.equal(at({ x: 4587.83, y: 7226.69 }).length, 0); const P = at({ x: 4587.83, y: 7400 }), n = P.filter((p) => p[3]).length; assert.ok(P.length > 130 && Math.abs(n - (P.length * 32) / 300) < 2.5, `${n} transformers on ${P.length} poles`);
}
