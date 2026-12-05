// node web/js/core/parity.test.mjs — same place + same time ⇒ same entities in both views, the pure half (the browser
// half: tools/regress/checks/230_parity.py through web/dev/parity.js). For Hà Nội, TP.HCM and Cần Thơ at a morning and
// an evening time:
// - the drive graph the 2D map's sim builds (core/simworker.js graphFor: the core roads doc) and the one the role-play
//   builds (ext/game/live.js: the doc decoded once with DRIVEN, into the same graphFor with the scene's own rows, which a core doc
//   overrides) give the very same agents;
// - a view joining at t and one that has run frame by frame since earlier in the window agree at t;
// - every kind the sim can spawn names a vehicle model (veh_<VEH id>, what both views draw) that exactly one catalog
//   archetype owns: the same archetype on the map and in the role-play.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeRoads, DRIVEN } from "./roads.js";
import { graphFor } from "./simworker.js";
import { createWorldSim, WINDOW, FADE } from "./sim.js";
import { VEH } from "../ext/street/mix.js";

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const key = (ws) => ws.agents.map((a) => `${a.id}:${a.kind}:${a.x.toFixed(4)},${a.y.toFixed(4)}`).join("|");
// 2026-06-15 07:30 and 17:45 Vietnam time (UTC+7), Unix seconds; neither inside a window's first FADE seconds (where a
// joining view shows only the new population: core/sim.js's stated rule)
const TIMES = [Date.parse("2026-06-15T00:30:20Z") / 1000, Date.parse("2026-06-15T10:45:50Z") / 1000];
for (const t of TIMES) assert.ok(t % WINDOW > FADE + 1);

for (const scene of ["hn", "hcm", "can-tho"]) {
  const doc = json(`../../data/core/roads/${scene}.json`), tourist = scene === "hn";
  const g2 = graphFor({ doc: structuredClone(doc), half: doc.half_m });
  const g3 = graphFor({ core: decodeRoads(structuredClone(doc), DRIVEN), roads: [[3, -50, 0, 50, 0]], half: doc.half_m }); // (live.js: decoded once, the scene rows overridden)
  for (const t of TIMES) {
    const A = createWorldSim(g2, { scene, tourist }), B = createWorldSim(g3, { scene, tourist });
    A.advance(t); B.advance(t);
    assert.ok(A.agents.length > 50, `${scene}: a city's traffic (${A.agents.length})`);
    assert.equal(key(A), key(B), `${scene} @ ${t}: the 2D and the 3D graph give the same agents`);
    const C = createWorldSim(g3, { scene, tourist }); // (joined 20 s earlier, 30 frames a second)
    for (let s = t - 20; s < t; s += 1 / 30) C.advance(s);
    C.advance(t);
    assert.equal(key(A), key(C), `${scene} @ ${t}: joining now or 20 s ago, the same agents`);
  }
}

const owners = new Map();
for (const a of json("../../data/catalog/vehicle.json").archetypes) {
  const m = a.visual?.model;
  for (const n of Array.isArray(m) ? m : [m]) if (n) owners.set(n, [...(owners.get(n) || []), a.id]);
}
for (const v of VEH) assert.equal(owners.get(`veh_${v.id}`)?.length, 1, `veh_${v.id}: one catalog archetype (${owners.get(`veh_${v.id}`)})`);
console.log(`core/parity ok (3 scenes × ${TIMES.length} times, ${VEH.length} vehicle kinds)`);
