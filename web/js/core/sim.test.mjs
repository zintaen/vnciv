// node web/js/core/sim.test.mjs — the shared sim: same scene + time ⇒ same agents however a view got there; on the
// road, no overlaps in a lane, one-way streets kept.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeRoads, allowed } from "./roads.js";
import { buildGraph } from "./graph.js";
import { createWorldSim, populationOf, WINDOW, DT, MAX_AGENTS } from "./sim.js";
import { boxesOverlap, stopLine } from "./traffic.js";
import { lightAt } from "./graph.js";

const D = JSON.parse(readFileSync(new URL("../../data/core/roads/hcm.json", import.meta.url)));
const g = buildGraph([], { core: decodeRoads(D, (c) => c <= 4), half: D.half_m });
assert.ok(populationOf(g) > 50 && populationOf(g) <= MAX_AGENTS);
const T0 = 1764000000 - (1764000000 % WINDOW); // a window start
const key = (ws) => ws.agents.map((a) => `${a.id}:${a.x.toFixed(3)},${a.y.toFixed(3)},${a.alpha.toFixed(2)}`).join("|");

// a view that joins at t and one that has run since the window start (at 60 fps, in slices) agree at t
const t = T0 + 47.3;
const A = createWorldSim(g, { scene: "hcm" }); A.advance(t);
const B = createWorldSim(g, { scene: "hcm" });
for (let s = T0 + 0.01; s < t; s += 1 / 60) while (!B.advance(s, 0.5));
B.advance(t);
assert.equal(key(A), key(B), "same scene + time ⇒ same agents");
const full = (ws) => ws.agents.length <= ws.max && ws.agents.length >= ws.max * 0.97; // (one leaving the map is replaced next step)
assert.ok(full(A));
// another scene, another population
const C = createWorldSim(g, { scene: "other" }); C.advance(t);
assert.notEqual(key(A), key(C));
// interpolation stays between steps: a small time step moves agents a little, never jumps
const p0 = new Map(A.agents.map((a) => [a.id, [a.x, a.y]]));
A.advance(t + DT / 3);
for (const a of A.agents) { const p = p0.get(a.id); assert.ok(Math.hypot(a.x - p[0], a.y - p[1]) < 25 * DT, "no jump"); }
// rules on the road: right direction on one-way streets, no two agents of a lane overlapping
A.advance(t + 30);
for (const a of A.agents) assert.ok(allowed(a.e, a.dir), "one-way kept");
const lanes = new Map();
for (const a of A.agents) { const k = `${a.e.id}:${a.dir}:${a.lane}`; (lanes.get(k) || lanes.set(k, []).get(k)).push(a); }
let close = 0;
for (const l of lanes.values()) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) if (Math.hypot(l[i].x - l[j].x, l[i].y - l[j].y) < (l[i].len + l[j].len) / 2 - 0.5) close++;
assert.equal(close, 0, "no overlaps in a lane");
// a window change: the new population fades in while the old fades out, then only the new
A.advance(T0 + WINDOW + 1);
assert.ok(A.agents.some((a) => a.alpha < 1) && A.agents.length > A.max * 1.5);
A.advance(T0 + WINDOW + 10);
assert.ok(full(A)); assert.ok(A.agents.filter((a) => a.alpha < 1).length < A.max * 0.03);

// invariants over simulated minutes (tools/validate_sim.mjs checks all 65 scenes the same way): no two bodies
// overlapping (> 0.15 m), nobody the wrong way, nobody over a stop line on red
for (const id of ["hcm", "hn", "dn"]) {
  const R = JSON.parse(readFileSync(new URL(`../../data/core/roads/${id}.json`, import.meta.url)));
  const gg = buildGraph([], { core: decodeRoads(R, (c) => c <= 4), half: R.half_m }), ws = createWorldSim(gg, { scene: id }), prev = new Map();
  let overlap = 0, wrong = 0, red = 0, n = 0;
  for (let t = T0 + DT; t < T0 + 2 * 60; t += DT) {
    ws.advance(t);
    const cells = new Map();
    for (const a of ws.sim.agents) {
      if (a.alpha < 0.99) continue; // (fading in or out)
      n++;
      if (!allowed(a.e, a.dir)) wrong++;
      const node = a.dir > 0 ? a.e.b : a.e.a, rem = a.e.len - a.s, SL = stopLine(gg, node), p = prev.get(a.id);
      if (p && p.e === a.e && p.rem >= SL - 1e-6 && rem < SL - 1e-6 && lightAt(gg, node, a.e.id, t) === "red") red++;
      prev.set(a.id, { e: a.e, rem });
      const cx = Math.floor(a.x / 15), cy = Math.floor(a.y / 15);
      for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) for (const b of cells.get(i * 65536 + j) || []) if (boxesOverlap(a, b, 0.15)) overlap++;
      const k = cx * 65536 + cy; (cells.get(k) || cells.set(k, []).get(k)).push(a);
    }
  }
  assert.ok(n > 10000, `${id}: enough samples`);
  assert.deepEqual({ overlap, wrong, red }, { overlap: 0, wrong: 0, red: 0 }, `${id}: sim invariants`);
}
console.log("core/sim ok");
