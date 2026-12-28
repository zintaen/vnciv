// node web/js/ext/game/physics/things.test.mjs: the small things of the street stand by themselves, tip or slide when pushed, come to rest
import assert from "node:assert/strict";
import fs from "node:fs";
import Jolt from "../../../vendor/jolt/jolt-physics.js";
import { createEngine } from "./engine.js";
import { thingParts } from "./shapes.js";
const web = new URL("../../../../", import.meta.url), D = JSON.parse(fs.readFileSync(new URL("data/game/physics.json", web))), wasm = new URL("assets/game/jolt/jolt-physics.wasm", web);
if (!fs.existsSync(wasm)) { console.log("things: skipped (the engine's wasm is not here: tools/store.py pull --web)"); process.exit(0); }
const J = await Jolt({ locateFile: () => wasm.pathname, wasmBinary: fs.readFileSync(wasm) }), E = createEngine(J), say = [];
E.fix(E.shape("floor", [{ box: [30, 0.5, 30] }]), [0, -0.5, 0]);
const S = { stool: [0.28, 0.3, 0.28], table: [0.54, 0.5, 0.54], crate: [0.5, 0.25, 0.36], parasol: [2.3, 2.5, 2.3], bin: [0.5, 0.95, 0.5], board: [1.05, 1.65, 0.52], aboard: [0.5, 0.85, 0.48], cone: [0.36, 0.7, 0.36], planter: [0.55, 1.6, 0.55] };
Object.entries(S).forEach(([kind, [w, h, d]], i) => {
  const K = D.kinds[kind], M = D.materials[K.material], { parts, com } = thingParts({ kind, w, h, d }), x = i * 6 - 24, b = E.make({ shape: E.shape(kind, parts, com), kg: K.mass.v, p: [x, 0.005, 0], friction: M.friction.v, restitution: M.restitution.v, solid: true });
  const run = (s) => { for (let k = 0; k < s * 60; k++) E.step(); E.read(b); }, up = () => 1 - 2 * (b.q[0] ** 2 + b.q[2] ** 2);
  E.wake(b); run(3); assert(Math.hypot(b.p[0] - x, b.p[2]) < 0.01 && up() > 0.999 && !E.active(b), `${kind} stands: ${b.p} ${up()}`);
  // a walker's shove (120 N until it goes as fast as they walk) at 0.8 of its height, at most 1 m up; then left alone
  for (let k = 0; k < 24; k++) { E.read(b); if (E.velocity(b)[0] < 1.4) E.hit(b, [120 / 60, 0, 0], [b.p[0], Math.min(1, h * 0.8), b.p[2]]); E.step(); } run(12);
  assert(b.p[1] > -0.05 && !E.active(b), `${kind} rests: y ${b.p[1]}, awake ${E.active(b)}`); say.push(`${kind} ${up() < 0.8 ? "down" : "up"}, ${(b.p[0] - x).toFixed(2)} m`);
});
E.dispose(); console.log("things: ok (a shove: " + say.join("; ") + ")");
