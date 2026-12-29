import test from "node:test";
import assert from "node:assert/strict";
import { inJunctions, offJunctions } from "./mouths.js";
import { streetPlan } from "../../../core/streetplan.js";
const R = (c, w, ...p) => Object.assign([c, ...p], { w });
function plan(rows) { const g = streetPlan(rows, { walk: () => 6 }); for (;;) { const q = g.next(); if (q.done) return q.value; } }
const cross = [R(2, 10, -80, 0, 0, 0), R(2, 10, 0, 0, 80, 0), R(2, 12, 0, 0, 0, 80), R(2, 12, 0, -80, 0, 0)], P = plan(cross);
const end = (row) => Math.max(...inJunctions(P, row).map((q) => q[1]));
test("the lines of a street end where the junction begins, also of one that is a single row through it", () => {
  const b = end(cross[1]); assert.ok(b > 6 && b < 14.5, `to ${b}`);
  const through = inJunctions(P, R(2, 10, -80, 0, 80, 0)); assert.ok(Math.min(...through.map((q) => q[0])) < 74 && Math.max(...through.map((q) => q[1])) > 86);
});
test("a crossing in the junction moves out along its street, a second one there goes, stop lines and arrows out in it too", () => {
  const z = (x, y, src = "seen") => ({ x, y, ux: 1, uy: 0, w: 10, cls: 2, stops: [-1], src }), o = offJunctions(P, [z(5, 0), z(12, 0), z(60, 0)], { stops: [{ x: 4, y: 0, ux: -1, uy: 0, w: 10 }, { x: 40, y: 0, ux: -1, uy: 0, w: 10 }], arrows: [{ x: 3, y: 2, ux: -1, uy: 0 }, { x: 30, y: 2, ux: -1, uy: 0 }] });
  assert.equal(o.zebras.length, 2); const b = end(cross[1]); assert.ok(Math.abs(o.zebras[0].x - b - 2.5) < 0.01);
  assert.deepEqual(o.laneMarks.stops.map((s) => s.x), [40]); assert.deepEqual(o.laneMarks.arrows.map((s) => s.x), [30]);
});
test("a crossing is 5, 4 or 3 m wide by its road's class (QCVN 07-4:2023/BXD, 2.2.3.4.3), and the paint, the walkers and the dropped kerbs keep to that", async () => {
  const { crossHalf } = await import("../../../core/space.js"), { zebraBands } = await import("../geom.js"), { onZebra } = await import("./place.js"), { addRamps } = await import("../../../core/kerbs.js"), { useMarks } = await import("../../../core/markings.js"), { readFileSync } = await import("node:fs");
  useMarks(JSON.parse(readFileSync(new URL("../../../../data/signs/markings.json", import.meta.url), "utf8")));
  for (const [cls, m] of [[0, 5], [1, 5], [2, 4], [3, 4], [4, 3], [undefined, 3]]) {
    const z = { x: 45, y: 0, ux: 1, uy: 0, w: 10, cls, stops: [] }, p = zebraBands([z]).position, X = Array.from({ length: p.length / 3 }, (_, i) => p[3 * i]);
    assert.equal(2 * crossHalf(z), m); assert.ok(Math.abs(Math.max(...X) - Math.min(...X) - m) < 1e-3);
    assert.ok(onZebra([z], 45 + m / 2 - 0.01, 0) && !onZebra([z], 45 + m / 2 + 0.01, 0));
    const Q = plan(cross); addRamps(Q, [z]); const r = Q.shared?.(45, 5.2)?.ramps?.[0] ?? [...Q.tiles.values()].find((t) => t.ramps)?.ramps[0]; assert.ok(r && r.flat > 1 && r.flat < m / 2, "a dropped kerb no wider than the stripes");
  }
});
test("kerb corners: 9.5 m where main streets meet, 5.3 m on others, 3 m between homes (TCVN 13592:2022, 13.7.4), a metre of pavement left; tight before a house", async () => {
  const { readPlan } = await import("../../../core/streetplan.js"), X = (c, walk, built) => { const g = streetPlan([R(c, 10, -90, 0, 0, 0), R(c, 10, 0, 0, 90, 0), R(c, 10, 0, 0, 0, 90), R(c, 10, 0, -90, 0, 0)], { walk: () => walk, built }); for (;;) { const q = g.next(); if (q.done) return q.value; } };
  const edge = (p, x, y) => { const o = [0, 0, 0, 0, 0, 0], t = p.shared(x, y); return t ? readPlan(t, x, y, o)[0] : null; };
  for (const [c, walk, r] of [[1, 7, 9.54], [2, 4.5, 5.27], [4, 4.5, 3]]) {
    const p = X(c, walk), k = 5 + 0.2929 * r; for (const [i, j] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) assert.ok(Math.abs(edge(p, i * k, j * k)) < 0.03, `class ${c}: the kerb's middle ${edge(p, k, k)} m off`);
    for (let a = 0.05; a < 1.55; a += 0.1) { const x = 5 + r - r * Math.cos(a), y = 5 + r - r * Math.sin(a); assert.ok(Math.abs(edge(p, x, y)) < 0.03, `class ${c}: at ${x.toFixed(1)}, ${y.toFixed(1)} the kerb is ${edge(p, x, y)} m off`); } // (all along the arc, over the squares' edges)
    assert.ok(Math.abs(Math.abs(p.junctions[0].legs[0].at - 90) % 90 - 5 - r) < 0.51 || Math.abs(p.junctions[0].legs[1].at - 5 - r) < 0.51);
  }
  const k = 5 + 0.2929 * 4.2, p = X(1, 7, (x, y) => x > 6.9 && y > 6.9); assert.ok(Math.abs(edge(p, k, k)) < 0.03 && edge(p, -k, -k) < -0.5, "a house at one corner: that one stays tight");
});
test("past the mouth of an alley the lines go on", () => assert.equal(inJunctions(plan([cross[0], cross[1], R(4, 4, 0, 0, 0, 50)]), cross[1]).length, 0));
test("a photo's crossing close to one that is there is that one; across a junction it is another", () => {
  const z = (x, src) => ({ x, y: 0, ux: 1, uy: 0, w: 10, stops: [], src });
  assert.deepEqual(offJunctions(P, [z(60, "seen"), z(45, "osm")]).zebras.map((q) => q.x), [45]);
  assert.equal(offJunctions(P, [z(11.8, "seen"), z(-11.8, "osm")]).zebras.length, 2);
});
test("the markings that ask for something ahead: diamonds, bus stop, give-way and stop lines, railway (QCVN 41:2024, G 7.1, 7.2, 7.6, 7.7, 9.2)", async () => {
  const { readFileSync } = await import("node:fs"), { useMarks } = await import("../../../core/markings.js"), { markings, giveWays, markPaint, zebraBands } = await import("../geom.js"), { railMarks } = await import("./crossings.js");
  useMarks(JSON.parse(readFileSync(new URL("../../../../data/signs/markings.json", import.meta.url), "utf8")));
  const long = R(2, 12, 0, 0, 200, 0), none = plan([long]), size = (b) => b.index.length / 3, two = () => [1, 1], z = { x: 100, y: 0, ux: 1, uy: 0, w: 12, cls: 2, stops: [1, -1] };
  const at = (more, bus) => markings([long], two, () => 0, null, more, null, none, bus), bare = size(at([z])), junction = size(at([{ ...z, stops: [1] }]));
  assert.equal(bare - junction, 2 * 2 * 4 * 2, "two diamonds each way, of four strips"); // (one lane each way)
  const b = at([z]), X = []; for (let i = 0; i < b.position.length; i += 3) if (Math.abs(Math.abs(b.position[i + 2]) - 3) < 0.55 && Math.abs(b.position[i] - 100) < 60) X.push(b.position[i]);
  assert.ok(Math.abs(Math.max(...X.filter((x) => x < 100)) - (100 - 2 - 30 + 1.25)) < 0.01, "the first 30 m before the stripes");
  const stop = size(at([z], [[40, -7]])) - bare; assert.ok(stop > 0, "a zigzag by the bus stop"); assert.equal(size(at([z], [[92, -7]])) - bare, 0, "none by a crossing"); assert.equal(size(at([z], [[40, 0.5]])) - bare, 0, "none for a stop mapped out on the road");
  const w = (cls) => { const p = zebraBands([{ ...z, cls, line: true, stops: [1] }]).position, x = []; for (let i = 0; i < p.length; i += 3) x.push(p[i]); return Math.max(...x) - Math.min(...x); };
  assert.ok(Math.abs(w(1) - 0.3) < 1e-4 && Math.abs(w(2) - 0.2) < 1e-4, "30 cm on a main street, 20 cm on another");
  // from the west at the cross's junction: the sign at his right, the line across his half, before the mouth
  const yaw = Math.atan2(-1, 0), s = { x: -25, y: -6.5, yaw, codes: [["W.208", null]] }, G = giveWays([s, { ...s, x: -26 }], cross, P); assert.equal(G.length, 1); assert.equal(G[0].code, "7.2");
  const p = markPaint(G).position; let x0 = 99, x1 = -99, y0 = 99, y1 = -99; for (let i = 0; i < p.length; i += 3) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, -p[i + 2]); y1 = Math.max(y1, -p[i + 2]); }
  assert.ok(x1 < -6 && x1 > -16 && x0 > x1 - 5 && y1 < 0 && y0 > -5, `${[x0, x1, y0, y1]}`);
  assert.equal(giveWays([s], cross, P, [{ x: -10, y: 0, ux: 1, uy: 0, stops: [1] }]).length, 0, "the crossing's own line stands there"); assert.equal(giveWays([{ ...s, codes: [["R.122", null]] }], cross, P)[0].code, "7.1");
  const road = { nearest: (x, y) => ({ row: long, i: 1, d: Math.abs(y), hw: 6 }) }, c = { cls: 2, hw: 6, arms: null, sides: [{ x: 60, y: 0, h: 0, hw: 6 }] };
  const T = railMarks([c], road); assert.deepEqual(T.map((q) => q.code), ["7.1", "7.7"]); assert.equal(railMarks([{ ...c, arms: "full" }], road).length, 0, "none where barriers are");
  assert.deepEqual(railMarks([c], road, null, () => 0, [[0, 63, -30, 63, 30]]).map((q) => q.code), ["7.1", "7.7"], "the track it crosses is in nobody's way"); assert.equal(railMarks([c], road, null, () => 0, [[0, 0, -4, 90, -4]]).length, 0, "none under a track along the road");
  const pair = giveWays([s], cross, P, [], () => [2, 0, 1]); assert.equal(pair.length, 2, "a triangle in each lane"); assert.ok(Math.abs(pair[0].axis[0][1] - pair[1].axis[0][1]) > 2.5);
  assert.equal(giveWays([s], cross, P, [{ x: -10, y: 12, ux: 1, uy: 0, stops: [1] }]).length, 1, "a line on the street beside it is not its own");
  const q = markPaint(T).position; for (let i = 0; i < q.length; i += 3) assert.ok(-q[i + 2] < 0 && -q[i + 2] > -6 && q[i] > 28 && q[i] < 60.21);
});
test("between two near junctions the corners stay small enough for a crossing, elsewhere they are as wide as the pavement lets them", () => {
  const r = (gap) => { const L = plan([R(0, 12, -80, 0, 0, 0), R(0, 12, 0, 0, gap, 0), R(0, 12, gap, 0, gap + 80, 0), R(0, 12, 0, 0, 0, 80), R(0, 12, gap, 0, gap, 80)]).junctions.find((j) => Math.abs(j.x) < 1).legs.find((q) => q.dir[0] > 0.9); return L.x; };
  assert.ok(r(200) - r(30) > 2 && 30 - 2 * r(30) >= 9.5, `${r(200)} ${r(30)}`);
});
test("a photo's stop line behind a crossing that has its own is not drawn a second time", () => {
  const P = plan([R(0, 10, -80, 0, 80, 0)]), z = { x: 0, y: 0, ux: 1, uy: 0, w: 10, cls: 1, stops: [1], src: "osm" }, S = (x, ux) => ({ x, y: 0, ux, uy: 0, w: 10 });
  assert.deepEqual(offJunctions(P, [z], { stops: [S(-6.5, 1), S(6.5, -1), S(-30, 1)], arrows: [] }).laneMarks.stops.map((s) => s.x), [6.5, -30]);
});
test("two crossings are one only where both the sources and we have them near one another", () => {
  const P = plan([R(0, 10, -80, 0, 80, 0)]), z = (x, of, src) => ({ x, y: 0, ux: 1, uy: 0, w: 10, cls: 2, stops: [], src, of: [of, 0] });
  assert.equal(offJunctions(P, [z(0, -3, "osm"), z(20, 23, "seen")]).zebras.length, 2); assert.equal(offJunctions(P, [z(0, -3, "osm"), z(20, 19, "seen")]).zebras.length, 1); assert.equal(offJunctions(P, [z(-4, 0, "osm"), z(22, 19, "seen")]).zebras.length, 2);
});
