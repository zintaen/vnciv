// node web/js/core/roads.test.mjs — the core road graph (web/data/core/roads/*.json) decodes with true topology, and
// the role-play traffic on it keeps one-way roads, OSM turn restrictions and mapped lights.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeRoads, allowed, forbidden, signInfo } from "./roads.js";
import { buildGraph, lightAt } from "./graph.js";
import { createTraffic, boxesOverlap, WIDTH } from "./traffic.js";

const DIR = new URL("../../data/core/roads/", import.meta.url);
const doc = (id) => JSON.parse(readFileSync(new URL(`${id}.json`, DIR)));
const index = JSON.parse(readFileSync(new URL("index.json", DIR)));
assert.equal(Object.keys(index.scenes).length, 65);
assert.ok(index.rules.length >= 8 && index.coverage.pct_km.oneway > 0);

const D = doc("hn"), all = decodeRoads(D);
assert.equal(all.nodes.length, D.nodes.length / 2);
// every edge's ends are its nodes, every node's edges list it
for (const e of all.edges) {
  assert.equal(e.pts[0], all.nodes[e.a].x); assert.equal(e.pts.at(-1), all.nodes[e.b].y);
  assert.ok(all.nodes[e.a].e.includes(e.id) && all.nodes[e.b].e.includes(e.id));
}
const one = all.edges.filter((e) => e.oneway);
assert.ok(one.length > 200, "Hà Nội has mapped one-way streets");
assert.ok(all.edges.some((e) => e.name === "Phố Hàng Bạc" || e.name === "Hàng Bạc"), "street names");
assert.ok(all.signs.some((s) => s.code === "P.102") && all.plates.length > 100);
assert.equal(signInfo("P.127:50").value, "50"); assert.equal(signInfo("P.127:50").shape, "circle");
assert.equal(signInfo("VN:R.420").group, "mandatory");
assert.ok(all.restr.size > 50);

// the drivable graph the role-play builds
const DRIVE = (cls, fl) => cls <= 4 || (cls === 6 && fl & 256);
const core = decodeRoads(D, DRIVE), g = buildGraph([], { core, half: D.half_m });
assert.equal(g.mapped, true);
core.edges.forEach((c, i) => assert.equal(g.edges[i].osm, c.osm)); // ids line up (restrictions use them)
const sig = g.nodes.filter((n) => n.ctrl === "traffic_signals");
assert.ok(sig.length > 100 && sig.every((n) => n.light), "every mapped signal has a light");
assert.ok(["green", "yellow", "red"].includes(lightAt(g, g.nodes.indexOf(sig[0]), sig[0].e[0], 12)));

// traffic: never the wrong way on a one-way road, never through a forbidden turn (unconditional), deterministic
function run(seed) {
  const sim = createTraffic(g, { seed, max: 120, radius: 400 }), f = { x: 0, y: 0 }, trace = [];
  sim.populate(f);
  const prev = new Map();
  for (let k = 0; k < 600; k++) {
    sim.step(0.1, k * 0.1, f);
    for (const a of sim.agents) {
      assert.ok(allowed(a.e, a.dir), `agent ${a.id} wrong way on ${a.e.osm}`);
      const p = prev.get(a.id);
      if (p && p.e !== a.e) {
        const n = a.dir > 0 ? a.e.a : a.e.b;
        assert.ok(!forbidden(g.restr, p.e.id, n, a.e.id, a.group), `forbidden turn ${p.e.osm} → ${a.e.osm}`);
      }
      prev.set(a.id, { e: a.e });
    }
    if (k % 100 === 0) trace.push(sim.agents.map((a) => `${a.id}:${a.x.toFixed(2)},${a.y.toFixed(2)}`).join(";"));
  }
  // no two bodies of one lane overlapping (as sim.test.mjs: a motorbike that filtered past a car stands beside it)
  const lanes = new Map();
  for (const a of sim.agents) { const k = `${a.e.id}:${a.dir}:${a.lane}`; (lanes.get(k) || lanes.set(k, []).get(k)).push(a); }
  for (const l of lanes.values()) { l.sort((p, q) => p.s - q.s); for (let i = 1; i < l.length; i++) assert.ok(!boxesOverlap({ ...l[i], w: WIDTH[l[i].group] }, { ...l[i - 1], w: WIDTH[l[i - 1].group] }, 0.15), "overlap"); }
  return trace.join("|");
}
assert.equal(run(7), run(7), "same seed ⇒ same traffic");
console.log("core/roads ok");
