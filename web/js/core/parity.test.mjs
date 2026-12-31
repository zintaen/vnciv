// node web/js/core/parity.test.mjs — same place + same time ⇒ same entities in both views, the pure half (the browser
// half: tools/regress/checks/230_parity.py through web/dev/parity.js). For Hà Nội, TP.HCM and Cần Thơ at a morning and
// an evening time:
// - the drive graph the 2D map's sim builds (core/simworker.js graphFor: the core roads doc) and the one the role-play
//   builds (ext/game/live.js: the doc decoded once with DRIVEN, into the same graphFor with the scene's own rows, which a core doc
//   overrides) give the very same agents;
// - the two views on one page have one run between them, which goes on while either is open;
// - every kind the sim can spawn names a vehicle model (veh_<VEH id>, what both views draw) that exactly one catalog
//   archetype owns: the same archetype on the map and in the role-play.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeRoads, DRIVEN } from "./roads.js";
import { graphFor, join, leave, look } from "./simworker.js";
import { createWorldSim } from "./sim.js";
import { vehRegionAt } from "./life.js";
import { lonLatToMap } from "./util.js";
import { VEH } from "../ext/street/mix.js";

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const key = (ws) => ws.agents.map((a) => `${a.id}:${a.kind}:${a.x.toFixed(4)},${a.y.toFixed(4)}`).join("|");
// 2026-06-15 07:30 and 17:45 Vietnam time (UTC+7), Unix seconds
const TIMES = [Date.parse("2026-06-15T00:30:20Z") / 1000, Date.parse("2026-06-15T10:45:50Z") / 1000];

for (const scene of ["hn", "hcm", "can-tho"]) {
  const doc = json(`../../data/core/roads/${scene}.json`), tourist = scene === "hn";
  const g2 = graphFor({ doc: structuredClone(doc), half: doc.half_m });
  const g3 = graphFor({ core: decodeRoads(structuredClone(doc), DRIVEN), roads: [[3, -50, 0, 50, 0]], half: doc.half_m }); // (live.js: decoded once, the scene rows overridden)
  for (const t of TIMES) {
    const A = createWorldSim(g2, { scene, tourist }), B = createWorldSim(g3, { scene, tourist });
    A.advance(t - 4); B.advance(t - 4); A.advance(t); B.advance(t);
    assert.ok(A.agents.length > 50, `${scene}: a city's traffic (${A.agents.length})`);
    assert.equal(key(A), key(B), `${scene} @ ${t}: the 2D and the 3D graph give the same agents`);
    const C = join({ scene, tourist, graph: g3 }, "3D"), D = join({ scene, tourist, graph: g2 }, "2D"); assert.equal(C, D, "one run for the page"); // (30 frames a second, both looking)
    for (let s = t - 4; s < t; s += 1 / 30) { look(C, "3D", s, Infinity, [], null); look(D, "2D", s, Infinity, [], null); }
    look(C, "3D", t, Infinity, [], null);
    assert.equal(key(A), key(C), `${scene} @ ${t}: both views, the same agents`);
    leave(C, "3D"); assert.equal(join({ scene, tourist, graph: g3 }, "3D"), D, "it runs on while one of them has it open"); leave(D, "2D"); leave(D, "3D"); assert.notEqual(join({ scene, tourist, graph: g3 }, "x"), D); leave(join({ scene, tourist, graph: g3 }, "x"), "x");
  }
}

// the region whose households' cars the traffic takes (street/mix.js mixFor): the map asks for the middle of the square, the role-play for its row's place
const vm = json("../../data/vehmix.json"), sq = json("../../data/core/roads/index.json").scenes, regions = new Set();
for (const c of json("../../data/game/manifest.json").cities) if (sq[c.id]) { const r = vehRegionAt(vm, c.map.x, c.map.y); assert.ok(r); regions.add(r); assert.equal(vehRegionAt(vm, ...lonLatToMap(sq[c.id].lon, sq[c.id].lat)), r, c.id); }
assert.equal(regions.size, 6);

const owners = new Map();
for (const a of json("../../data/catalog/vehicle.json").archetypes) {
  const m = a.visual?.model;
  for (const n of Array.isArray(m) ? m : [m]) if (n) owners.set(n, [...(owners.get(n) || []), a.id]);
}
for (const v of VEH) assert.equal(owners.get(`veh_${v.id}`)?.length, 1, `veh_${v.id}: one catalog archetype (${owners.get(`veh_${v.id}`)})`);
console.log(`core/parity ok (3 scenes × ${TIMES.length} times, ${VEH.length} vehicle kinds)`);
