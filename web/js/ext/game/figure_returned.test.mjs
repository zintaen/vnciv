// node figure_returned.test.mjs: a figure given back by somebody who lies on the road or is getting up, worn at once by the next one 100 m on, is drawn as a fresh one is (it was drawn lying where the last one lay)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Jolt from "../../vendor/jolt/jolt-physics.js";
import { Vector3 } from "../../vendor/three/three.module.js";
import { charScale, character, configure, Crowd, loadChar, loadChars, rig } from "./chars.js";
import { npcLayer } from "./pose.js";
import { createDoll } from "./physics/doll.js";
import { createEngine } from "./physics/engine.js";
import { loadRise, planRise } from "./rise.js";

const at = (p) => new URL(`../../../assets/game/${p}`, import.meta.url), WHO = "univ_student", DT = 1 / 30;
configure({ base: new URL("../../../", import.meta.url).href, fetch: async (u) => new Response(readFileSync(new URL(u))) }); await loadChars(); await loadRise(new Response(readFileSync(at("people/rise.bin.gz")))); await loadChar(WHO);
const wasm = at("jolt/jolt-physics.wasm"), E = createEngine(await Jolt({ locateFile: () => wasm.pathname, wasmBinary: readFileSync(wasm) })); E.fix(E.shape("floor", [{ box: [60, 0.5, 60] }]), [0, -0.5, 0]);
for (const up of [false, true]) {
  const c = character(WHO, { lod: 1 }), o = c.object; c.layer = c._npcLay = npcLayer(c, rig()); const S1 = c.layer.s, put = (ch, living) => { ch.layer = ch._npcLay ??= npcLayer(ch, rig()); Object.assign(ch.layer.st, { living, dt: DT }); ch.update(DT); ch.object.updateMatrixWorld(true); };
  for (let i = 0; i < 30; i++) put(c, null); const doll = createDoll(E, o, [3, 1, 1], [2, 0, 4], 0, null); c.doll = (keep) => doll.apply(1, keep); while (!doll.still) { E.step(DT / 2); E.step(DT / 2); doll.step(DT); put(c, { knockdown: true, ragdollRoll: 0 }); }
  const { yaw, roll } = doll.lie(), [x, , z] = doll.hips, play = c.doll; Object.assign(S1, { fallW: 1, fallPitchDir: -1, fallRoll: roll, doll: () => doll.apply(1, () => {}) }); if (up) { c.doll = null; const p = planRise({ x, y: -z, yaw, roll, id: 1, hard: 0.6, scale: charScale(WHO), ground: () => 0 }); o.position.set(x, 0, z); put(c, { getupT: 0.2, rise: p }); }
  Crowd.prototype.release.call({ pool: new Map() }, { char: WHO, c }); assert.ok(c.doll !== play, "the figure is free of the fall");
  const f = character(WHO, { lod: 1 }), next = [c, f].map((ch) => { ch.object.position.set(100, 0, 50); ch.object.rotation.set(0, 1, 0); ch.play("idle", 0).time = 0; put(ch, { knockdown: true, ragdollRoll: 0 }); return ["hips", "head", "hand_L", "foot_R"].map((n) => ch.object.getObjectByName(n).getWorldPosition(new Vector3())); });
  next[0].forEach((v, i) => assert.ok(v.distanceTo(next[1][i]) < 0.01, `the next wearer is drawn ${v.distanceTo(next[1][i]).toFixed(2)} m off (${up ? "getting up" : "lying"}, part ${i})`)); doll.drop();
}
E.dispose();
