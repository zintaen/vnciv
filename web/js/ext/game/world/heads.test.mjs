// node web/js/ext/game/world/heads.test.mjs — the traffic lights' placement (world/heads.js): one per approach of a
// signalled crossroads, on the approaching drivers' right past the kerb, facing them; opposing approaches share the
// phase, crossing ones the other.
import assert from "node:assert/strict";
import { buildGraph } from "../../../core/graph.js";
import { signalHeads, headState, headYaw, crossingSpots, zebraHead } from "./heads.js";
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
console.log("heads.test: zebras ok");
// each inferred zebra's walkers wait on the head of the street it crosses (red there: they go)
for (const z of Z) { const hd = zebraHead(z, H); assert.ok(hd, "a head for the zebra"); assert.ok(Math.abs(Math.cos(hd.h) * z.ux + Math.sin(hd.h) * z.uy) > 0.7); }
console.log("heads.test: zebra heads ok");
