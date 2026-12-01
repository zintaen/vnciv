// node web/js/core/rules/kinematics.test.mjs — core/rules/kinematics.js on fixtures, then on the shared sim (core/sim.js:
// what the 2D square and the 3D role-play both draw): every kind within its catalog top speed, jumps and hard stops
// held to their measured rates (ratchets: lower them when the sim's merging and yielding see the leader earlier and a
// lane's offset path rounds its polyline's corners).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as R from "../rules.js";
import { registerArchetypes } from "../entities.js";
import { VEH } from "../../ext/street/mix.js";
import { decodeRoads } from "../roads.js";
import { buildGraph } from "../graph.js";
import { createWorldSim, WINDOW, DT } from "../sim.js";

// speedOk: the archetype's top speed, 1% slack; a row without speeds is never checked
registerArchetypes([{ id: "vehicle.pedal.fixture_bike", domain: "vehicle", motion: { speed_mps: [2, 5] } }, { id: "prop.fixture.pot", domain: "prop", motion: {} }]);
assert.equal(R.speedOk({ id: "vehicle.pedal.fixture_bike", speed: 5 }), null);
assert.equal(R.speedOk({ id: "vehicle.pedal.fixture_bike", speed: 8.3 })?.rule, "speedOk");
assert.equal(R.speedOk({ id: "prop.fixture.pot", speed: 99 }), null);
assert.ok(R.RULES.includes(R.speedOk));
// motionOk: a step of v·dt is fine, a jump and a stop from 15 m/s in one 0.5 s step are not
assert.equal(R.motionOk({ x: 0, y: 0, v: 10 }, { x: 5, y: 0, v: 10 }, 0.5), null);
assert.equal(R.motionOk({ x: 0, y: 0, v: 10 }, { x: 9, y: 0, v: 10 }, 0.5).why, "jump");
assert.equal(R.motionOk({ x: 0, y: 0, v: 15 }, { x: 7.5, y: 0, v: 0 }, 0.5).why, "brake");
assert.equal(R.motionOk({ x: 0, y: 0, v: 15 }, { x: 7, y: 0, v: 11 }, 0.5), null);

// one definition of a kind's top speed: the sim's VEH vmax is the catalog's motion.speed_mps top for the archetype
// carrying that sticker
const cat = JSON.parse(readFileSync(new URL("../../../data/catalog/vehicle.json", import.meta.url))).archetypes;
registerArchetypes(cat);
const ofKind = {};
for (const a of cat) for (const [sh, k] of a.visual?.stickers || []) if (sh === "main") ofKind[k] = a;
for (const k of VEH) assert.equal(k.vmax, ofKind[k.id]?.motion?.speed_mps?.[1], `VEH ${k.id} vmax = catalog ${ofKind[k.id]?.id} top speed`);

// the shared sim over Huế for a window: sampled each step as a probe would
const D = JSON.parse(readFileSync(new URL("../../../data/core/roads/hue.json", import.meta.url)));
const g = buildGraph([], { core: decodeRoads(D, (c) => c <= 4), half: D.half_m });
const ws = createWorldSim(g, { scene: "hue" }), T0 = 1764000000 - (1764000000 % WINDOW), prev = new Map();
let n = 0, fast = 0, brake = 0, jump = 0, worst = null;
for (let t = T0 + DT; t < T0 + 100; t += DT) {
  ws.advance(t);
  for (const a of ws.sim.agents) {
    const id = ofKind[VEH[a.kind].id].id, p = prev.get(a.id), q = { x: a.x, y: a.y, v: a.v };
    n++;
    if (R.speedOk({ id, speed: a.v })) { fast++; worst ||= { id, v: a.v }; }
    const m = p && R.motionOk(p, q, DT, R.A_MAX, R.STEP_EPS + 0.2 * q.v * DT); // (a lane's offset round a bend: the path is up to 20% longer than its centre line)
    if (m?.why === "brake") brake++; else if (m?.why === "jump") jump++;
    prev.set(a.id, q);
  }
}
assert.equal(fast, 0, `faster than the catalog allows: ${JSON.stringify(worst)}`);
const perK = (x) => (x / n) * 1000;
assert.ok(perK(jump) < 0.9, `jumps ${perK(jump).toFixed(2)} per 1000 samples`); // (measured 0.75 on 2026-12-01: a lane's offset point swings round a sharp polyline vertex, graph.js pointAt)
assert.ok(perK(brake) < 1.6, `hard stops (|Δv|/dt > ${R.A_MAX} m/s²) ${perK(brake).toFixed(2)} per 1000 samples`); // (measured 1.42 on 2026-12-01)
console.log(`rules/kinematics ok (${n} samples: hard stops ${perK(brake).toFixed(2)}, jumps ${perK(jump).toFixed(2)} per 1000)`);
