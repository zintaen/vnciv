// node --test web/js/core/winds.test.mjs: a long vehicle is only let into a narrow street whose bends it gets round without a wall (traffic.js may).
import test from "node:test";
import assert from "node:assert/strict";
import { buildGraph } from "./graph.js";
import { decodeRoads } from "./roads.js";
import { may } from "./traffic.js";

const edge = (room, ...mid) => buildGraph([], { core: decodeRoads({ strings: [], nodes: [0, 0, 100, 0], ways: [[1, 4, 0, 0, 0, 0, 30, 0, 0, 0, 0, -1, -1, -1]], edges: [[0, 1, 0, ...mid]], room: { 0: room * 10 }, ctrl: [], restrictions: [], signs: [], plates: [] }) }).edges[0];

test("a bus: straight on in 4 m, not round a sharp bend of 4 m, round it where there is room; a motorbike always", () => {
  assert.ok(may(edge(4), 1, "bus", 12));
  assert.ok(!may(edge(4, 40, 0, 40, 8, 50, 8), 1, "bus", 12));
  assert.ok(may(edge(9, 40, 0, 60, 4), 1, "bus", 12));
  assert.ok(may(edge(4, 40, 0, 40, 8, 50, 8), 1, "underbone", 12));
});
