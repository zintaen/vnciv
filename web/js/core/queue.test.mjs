// A queue of 4,000 in one lane: each moves after the one ahead, and no call may stand inside another for it (core/traffic.js drive: 1,500 in a jam in Hải Phòng overflowed the stack, and the traffic stopped for good).
import assert from "node:assert/strict";
import { buildGraph } from "./graph.js";
import { createTraffic } from "./traffic.js";
import { VEH } from "../ext/street/mix.js";
const g = buildGraph([[3, 0, 0, 14000, 0]]), sim = createTraffic(g, { max: 0, radius: 1e9, maxDt: 0.5 }), kind = VEH.findIndex((k) => k.id === "scooter"), L = [];
for (let i = 0; i < 4000; i++) L.push(sim.add({ e: g.edges[0], dir: 1, s: 20 + i * 3.4, kind, v: 0 }));
L.reverse(); sim.agents.sort((a, b) => a.s - b.s); // (the last of the queue is asked first: the longest way to its head)
const x = L[0].x; for (let t = 0; t < 5; t += 0.5) sim.step(0.5, 1.8e9 + t, { x: 0, y: 0 });
assert.ok(L[0].x > x + 1, "the first drives on"); console.log("core/queue ok");
