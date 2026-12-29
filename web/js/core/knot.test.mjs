// Who has not moved for longer than any light keeps it is taken out of the knot, but only where the player cannot see it (traffic.js KNOT, UNSEEN).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { graphFor } from "./simworker.js";
import { createWorldSim } from "./sim.js";
import { decodeRoads, DRIVEN } from "./roads.js";
const g = graphFor({ doc: JSON.parse(readFileSync(new URL("../../data/core/roads/lao-cai.json", import.meta.url))) }), W = createWorldSim(g, { scene: "lao-cai", seed: 1 });
let t = 1.8e9; const view = { x: 0, y: 0, r: 675, hour: 10 }; for (let i = 0; i < 4; i++) W.advance((t += 0.5), Infinity, [], view);
const L = W.sim.agents.filter((a) => !a.lead && !a.led && !a.urgent && a.state === "live"), d = (a) => Math.hypot(a.x, a.y), far = L.find((a) => d(a) > 750), mid = L.find((a) => d(a) > 300 && d(a) < 600), near = L.find((a) => d(a) < 150);
assert.ok(far && near && mid); far.idle = near.idle = 500; mid.idle = 200; far.v = near.v = mid.v = 0;
/* (each held where it is by somebody right before it) */ const post = (a) => ({ x: a.x + Math.cos(a.h) * (a.len / 2 + 0.6), y: a.y + Math.sin(a.h) * (a.len / 2 + 0.6), v: 0, r: 0.5 });
W.advance((t += 0.5), Infinity, [post(far), post(near), post(mid)], view);
assert.ok(!W.sim.agents.includes(far), "out of sight: gone"); assert.ok(W.sim.agents.includes(near), "in sight: it stays"); assert.ok(W.sim.agents.includes(mid), "in the distance: not yet"); assert.equal(W.sim.knots, 1);

// What made knots in Cần Thơ: a blind street of 120 m was taken as any other, thirty stood in it, each to turn round at its end. Only those who live there go in.
{ const g = graphFor({ core: decodeRoads(JSON.parse(readFileSync(new URL("../../data/core/roads/can-tho.json", import.meta.url))), DRIVEN) }), W = createWorldSim(g, { scene: "can-tho", seed: 1 }), inIt = new Set(); let t = 1798160400;
  for (let i = 0; i < 1200; i++) { W.advance((t += 0.5), Infinity, []); for (const a of W.sim.agents) if (Math.hypot(a.x - 195, a.y + 75) < 25) inIt.add(a.id); }
  assert.ok(inIt.size < 45, `${inIt.size} went into the blind street in ten minutes`); }
console.log("core/knot ok");
