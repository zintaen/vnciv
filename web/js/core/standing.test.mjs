// node web/js/core/standing.test.mjs: whoever stands in one place has the street's own traffic round them, not more and more of it (it grew from 1,650 to 2,300 in TP.HCM at noon, a step from 12 ms to 70)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { graphFor } from "./simworker.js";
import { createWorldSim } from "./sim.js";
import { RUSH } from "./traffic.js";
const g = graphFor({ doc: JSON.parse(readFileSync(new URL("../../data/core/roads/hcm.json", import.meta.url), "utf8")) }), P = { x: 446.4, y: 90.9 };
for (const hour of [12, 17.5]) {
  const W = createWorldSim(g, { scene: "hcm" }), t0 = 1798160400 + (hour - 8) * 3600, view = { ...P, r: 675, hour, human: { ...P, r: 160 } }, near = () => W.sim.agents.filter((a) => Math.hypot(a.x - P.x, a.y - P.y) < RUSH.far).length;
  let most = 0; for (let k = 0; k <= 480; k++) { W.advance(t0 + k / 2, Infinity, [], view); if (k > 120) { most = Math.max(most, near()); assert.ok(W.sim.agents.length <= W.sim.max * 1.01, `${hour} h, ${k / 2} s: ${W.sim.agents.length} on the list, ${W.sim.max} wanted`); } }
  assert.ok(most < (hour === 12 ? 100 : RUSH.most * 1.15), `${hour} h: ${most} near the player`); console.log(`standing at ${hour} h, 4 min: at most ${most} near, list ${W.sim.agents.length} of ${W.sim.max}`);
}
{ // (human.wait: the page still builds the streets round the player. None of the crowd is there yet; then they come in, a few a second, none in sight, till as many are there)
  const W = createWorldSim(g, { scene: "hcm" }), t0 = 1798160400 + 9.5 * 3600, view = { ...P, r: 675, hour: 17.5, human: { ...P, r: 160, wait: true } }, crowd = () => W.sim.agents.filter((a) => a.crowd).length; let had = new Set(), fast = 0;
  for (let k = 0; k < 40; k++) { W.advance(t0 + k / 2, Infinity, [], view); assert.equal(crowd(), 0, "nobody of the crowd while the page builds"); }
  view.human.wait = false; for (let k = 40; k < 400; k++) { W.advance(t0 + k / 2, Infinity, [], view); const now = W.sim.agents.filter((a) => a.crowd), more = now.filter((a) => !had.has(a.id)); if (k < 80) fast = Math.max(fast, more.length); had = new Set(now.map((a) => a.id)); for (const a of more) assert.ok(Math.hypot(a.x - P.x, a.y - P.y) > 35, "one came in beside the player"); }
  assert.ok(fast <= RUSH.pace, `${fast} at once`); assert.ok(crowd() > 60, `${crowd()} after three minutes`); console.log(`late rush: at most ${fast} a step, ${crowd()} after 3 min`);
}
