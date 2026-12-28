// A priority vehicle on an urgent task is let past (art. 27): on a two-way street through standing traffic, and first at a crossing.
import assert from "node:assert/strict";
import { buildGraph } from "./graph.js";
import { VEH } from "../ext/street/mix.js";
import { serviceOf, SERVICES } from "./priority.js";
import { createTraffic } from "./traffic.js";

const kind = (id) => VEH.findIndex((v) => v.id === id);
/** s until an ambulance has gone the 400 m, behind six cars that keep to 25 km/h; urgent or not. */
function pass(urgent) {
  const g = buildGraph([[3, 0, 0, 500, 0]]), e = g.edges[0], sim = createTraffic(g, { max: 0, radius: 1e9, maxDt: 0.5 });
  const cars = [40, 55, 70, 85, 100, 115].map((s) => { const a = sim.add({ e, s, kind: kind("sedan") }); a.state = "live"; a.alpha = 1; a.drv = 0.5; return a; });
  const u = sim.add({ e, s: 8, kind: kind("pickup") }); u.state = "live"; u.alpha = 1; if (urgent) u.urgent = 3;
  let t = 0, aside = 0;
  for (; t < 120 && u.e === e && u.s < 420; t += 0.25) {
    sim.step(0.25, t, { x: 0, y: 0 });
    for (const c of cars) { if (urgent && Math.abs(c.s - u.s) < 2) aside = Math.max(aside, c.off); assert.ok(!(Math.abs(c.s - u.s) < (c.len + u.len) / 2 - 0.2 && Math.abs(c.off - u.off) < (c.w + u.w) / 2 - 0.2 && c.e === u.e), "nobody is touched"); }
  }
  return { t, aside, past: cars.filter((c) => c.e !== e || c.s < u.s).length };
}
const fast = pass(true), slow = pass(false);
assert.ok(fast.past === 6 && fast.t < slow.t - 5, `let past all six (${JSON.stringify(fast)}), a common one waits behind them (${JSON.stringify(slow)})`);
assert.ok(fast.aside > 2.2, `they moved to the right edge (${fast.aside})`);
{ // which vehicles: the common ones in turn, every fourth a rare one; each with the lamps of art. 27(3) and a rank of art. 27(2)
  const n = {}; let x = 0; for (let k = 0; k < 400; k++) { const id = serviceOf(k, () => (x = (x + 0.37) % 1)); n[id] = (n[id] || 0) + 1; }
  assert.deepEqual(Object.keys(n).sort(), Object.keys(SERVICES).sort(), "every one of them comes"); assert.ok(n.army + n.procuracy + n.rescue + n.fire + n.funeral === 100, "a quarter are rare ones");
  for (const [k, s] of Object.entries(SERVICES)) assert.equal(s.lamps, { 1: "red", 2: "redblue", 3: "red", 4: "blue", 5: null }[s.rank], k);
}
{ // a convoy led by the traffic police: the led go where their leader goes, near it, and none of them alone keeps the right of way
  const lines = []; for (let k = 0; k <= 4; k++) lines.push([2, 0, k * 200, 800, k * 200], [2, k * 200, 0, k * 200, 800]);
  let tried = 0, L = null, sim;
  for (; tried < 60 && !L; tried++) { sim = createTraffic(buildGraph(lines), { seed: tried, max: 60, radius: 1e9, maxDt: 0.5, urgent: 1 }); sim.populate({ x: 400, y: 400 }, 0); L = sim.agents.find((a) => a.led); }
  assert.ok(L, "a scene in some has one"); assert.ok(L.svc === "police" && L.led.length === 2 && L.led.every((b) => b.urgent === L.urgent && !b.svc));
  const way = new Set(), led = L.led; let far = 0;
  for (let t = 0; t < 90 && L.state !== "out"; t += 0.25) { sim.step(0.25, t, { x: 400, y: 400 }); way.add(L.e.id); for (const b of led) if (b.lead) { far = Math.max(far, Math.hypot(b.x - L.x, b.y - L.y)); assert.ok(way.has(b.e.id), "its leader's way"); } else assert.ok(b.ends ? b.v > 50 / 3.6 : !b.urgent && b.v < 51 / 3.6, "left behind: a common vehicle, once within the limit"); }
  assert.ok(way.size > 1 && far < 201, `${way.size} streets, ${far} m`);
}
console.log("core/priority ok");
