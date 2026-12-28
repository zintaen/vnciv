// node web/js/ext/game/world/heads.test.mjs — the traffic lights' placement (world/heads.js): one per approach of a
// signalled crossroads, on the approaching drivers' right past the kerb, facing them; opposing approaches share the
// phase, crossing ones the other.
import assert from "node:assert/strict";
import { buildGraph } from "../../../core/graph.js";
import { signalHeads, headState, headYaw, crossingSpots, freeSpots, linesBy, onlyBy, zebraHead } from "./heads.js";
import { decodeRoads, DRIVEN } from "../../../core/roads.js";

const g = buildGraph([[1, -200, 0, 0, 0, 200, 0], [1, 0, -200, 0, 0, 0, 200]]); // two primary streets crossing (class rule: a light)
const H = signalHeads(g);
assert.equal(H.length, 4, "one head per approach");
for (const hd of H) {
  const n = g.nodes[hd.n], ux = Math.cos(hd.h), uy = Math.sin(hd.h), dx = hd.x - n.x, dy = hd.y - n.y;
  assert.ok(dx * ux + dy * uy < 0, "before the junction");
  assert.ok(dx * uy - dy * ux > 3, "on the drivers' right, past the lanes");
  const fx = Math.sin(headYaw(hd.h)), fy = -Math.cos(headYaw(hd.h)); // (the model's +z in map axes)
  assert.ok(fx * ux + fy * uy < -0.99, "facing the traffic");
}
const by = (ux, uy) => H.find((hd) => Math.cos(hd.h) * ux + Math.sin(hd.h) * uy > 0.9);
for (let t = 0; t < 120; t += 1.5) {
  const [E, W, N, S] = [by(1, 0), by(-1, 0), by(0, 1), by(0, -1)].map((hd) => headState(hd, t));
  assert.equal(E, W, "opposing approaches together"); assert.equal(N, S);
  assert.ok(!(E === "green" && N === "green"), "never both axes green");
}
const states = new Set(); for (let t = 0; t < 60; t++) states.add(headState(H[0], t));
assert.deepEqual([...states].sort(), ["green", "red", "yellow"], "the phase changes");
// keep and clear: a node left out has none; a wider drawn road pushes the post out to its kerb
assert.equal(signalHeads(g, { keep: () => false }).length, 0);
const wide = signalHeads(g, { clear: (x, y) => Math.max(Math.abs(x), Math.abs(y)) - 9 }); // (off a 9 m half width, near the junction)
assert.ok(wide.every((hd) => Math.max(Math.abs(hd.x), Math.abs(hd.y)) >= 9.8), "past a 9 m half-width kerb");
console.log("heads.test: ok");

// zebras: one inferred on each approach of the signalled crossroads, between its stop line and the cross street
const Z = crossingSpots(g);
assert.equal(Z.length, 4, "a zebra per approach");
for (const z of Z) { const d = Math.hypot(z.x, z.y); assert.ok(z.src === "inferred" && d > 6.5 && d < 14, `${d} m from the node`); assert.ok(Math.abs(z.ux * z.x + z.uy * z.y) > 0.99 * d, "across its street"); }

// a core doc: a crossing node (crossing=marked) 60 m out on one arm, an unmarked one on another, a signalled node:
// the mapped zebra stands, the unmarked has none, and the inferred one on the marked arm gives way to it (within 20 m)
const doc = { strings: [], nodes: [0, 0, -200, 0, 200, 0, 0, -200, 0, 200, 14, 0, -60, 0],
  ways: [[1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1, -1, -1, -1, -1, -1, -1], [2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1, -1, -1, -1, -1, -1, -1]],
  edges: [[1, 6, 0], [6, 0, 0], [0, 5, 0], [5, 2, 0], [3, 0, 1], [0, 4, 1]], ctrl: [[0, 0], [5, 3, 1], [6, 3, 2]], restrictions: [], signs: [], plates: [] };
const g2 = buildGraph([], { core: decodeRoads(doc, DRIVEN), at: [1000, 2000] }), Z2 = crossingSpots(g2);
assert.equal(Z2.filter((z) => z.src === "osm").length, 1, "the marked crossing, not the unmarked");
assert.ok(Z2.some((z) => z.src === "osm" && Math.abs(z.x - 14) < 0.5 && Math.abs(z.y) < 0.5));
assert.equal(Z2.filter((z) => z.src === "inferred").length, 3, "inferred on the arms with no mapped crossing near");
// the same junction in two graphs with different frames (two street tiles): the same phases
const shift = { ...doc, nodes: doc.nodes.map((v, i) => v + (i % 2 ? 800 : -800)) };
const g3 = buildGraph([], { core: decodeRoads(shift, DRIVEN), at: [1800, 1200] });
const h2 = signalHeads(g2), h3 = signalHeads(g3);
for (const a of h2) { const b = h3.find((q) => Math.abs(q.x + 800 - a.x) < 0.01 && Math.abs(q.y - 800 - a.y) < 0.01); for (let t = 0; t < 60; t += 2) assert.equal(headState(a, t), headState(b, t), "same phases in both frames"); }
// a street of two carriageways crossed by another: two nodes, one junction: no light between them (who is in goes on out)
{ const two = { nodes: [], edges: [] }, N = (x, y, zone) => two.nodes.push({ x, y, e: [], zone }) - 1, E = (a, b) => { const p = two.nodes[a], q = two.nodes[b], id = two.edges.length, len = Math.hypot(q.x - p.x, q.y - p.y); two.edges.push({ id, a, b, len, cls: 2, oneway: 0, pts: [p.x, p.y, q.x, q.y], cum: [0, len] }); p.e.push(id); q.e.push(id); };
  const a = N(0, 0, 7), b = N(40, 0, 7); E(N(-100, 0), a); E(a, b); E(b, N(140, 0)); E(N(0, 100), a); E(b, N(40, 100));
  for (const n of [a, b]) two.nodes[n].light = { offset: 0, axis: new Map(two.nodes[n].e.map((id) => [id, 0])), group: 7 };
  assert.deepEqual(signalHeads(two).map((h) => h.e).sort(), [0, 2, 3, 4], "a light on the four arms, none between the two nodes"); }
console.log("heads.test: zebras ok");
// each inferred zebra's walkers wait on the head of the street it crosses (red there: they go)
for (const z of Z) { const hd = zebraHead(z, H); assert.ok(hd, "a head for the zebra"); assert.ok(Math.abs(Math.cos(hd.h) * z.ux + Math.sin(hd.h) * z.uy) > 0.7); }
console.log("heads.test: zebra heads ok");

// crossings seen in photos: one 60 m out on the south arm stands there with a stop line each way; one in the middle of the junction is
// brought out of it; one by the mapped crossing is that crossing; a one-way arm has one line from kerb to kerb, and none where it leaves
{ const L = crossingSpots(g, { seen: [[1, -60], [2, 9], [60, 30]] }), S = L.filter((z) => z.src === "seen");
  assert.equal(S.length, 2, "one off every street is left out"); assert.deepEqual(S.map((z) => z.stops.length).sort(), [1, 2]);
  assert.equal(L.filter((z) => z.src === "inferred").length, 3, "a seen one stands for the inferred one on its arm");
  const one = { ...g, edges: g.edges.map((e) => ({ ...e, oneway: 1 })) }, O = crossingSpots(one).filter((z) => z.src === "inferred");
  assert.ok(O.every((z) => z.full) && O.filter((z) => z.stops.length === 1).length === 2 && O.filter((z) => !z.stops.length).length === 2);
  assert.ok(crossingSpots(g2, { seen: [[16, 1]] }).every((z) => z.src !== "seen")); }
console.log("heads.test: seen zebras ok");

{ // no crossing painted near: people cross a plain street at the junction; painted lines as the traffic is told them
  const way = [1, 4, 0, 0, 0, 0, 30, 0, 0, 0, 0, -1, -1, -1], D = { strings: [], nodes: [0, 0, -100, 0, 100, 0, 0, 100], ways: [way], edges: [[1, 0, 0], [0, 2, 0], [0, 3, 0]], ctrl: [], restrictions: [], plates: [], signs: [] };
  const core = decodeRoads(D, DRIVEN), q = buildGraph([], { core }), F = freeSpots(q, []);
  assert.equal(F.length, 1); assert.ok(F[0].free && !F[0].stops.length && Math.hypot(F[0].x, F[0].y) > 5);
  assert.equal(freeSpots(q, [{ x: 30, y: 0 }]).length, 0, "a painted one is near: there");
  const z = { x: -12, y: 0, ux: 1, uy: 0, w: 6, cls: 3, stops: [1], e: 0, s: 88 };
  assert.deepEqual(linesBy(q, core, [z]), { 0: [158, 0] }); assert.deepEqual(linesBy(q, core, [{ ...z, stops: [-1] }]), {}, "the other way leads to no junction");
}
{ // an arrow that leads only to the left: nobody goes straight on from that lane; not where no street goes left
  const w = [1, 1, 1, 0, 3, 0, 40, 0, 0, 0, 0, -1, -1, -1], D = (y) => ({ strings: [], nodes: [0, 0, -100, 0, 100, 0, 0, y], ways: [w, [2, 3, 0, 0, 1, 1, 30, 0, 0, 0, 0, -1, -1, -1]], edges: [[1, 0, 0], [0, 2, 0], [0, 3, 1]], ctrl: [], restrictions: [], plates: [], signs: [] });
  const only = (y, kind = "left") => { const core = decodeRoads(D(y), DRIVEN); return onlyBy(buildGraph([], { core }), core, [{ x: -20, y: 0, ux: 1, uy: 0, kind, lane: 0, of: 3 }]); };
  assert.deepEqual(only(100), { 0: [[3, 1], 0] }); assert.deepEqual(only(-100), {}); assert.deepEqual(only(100, "straight_left"), {});
}
