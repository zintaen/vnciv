// node web/js/ext/game/physics/doll.test.mjs: a thrown figure falls, its joints hold and bend only as a person's, it comes to rest lying
import assert from "node:assert/strict";
import fs from "node:fs";
import Jolt from "../../../vendor/jolt/jolt-physics.js";
import { Object3D, Quaternion, Vector3 } from "../../../vendor/three/three.module.js";
import { createEngine } from "./engine.js";
import { createDoll, limbs } from "./doll.js";
const wasm = new URL("../../../../assets/game/jolt/jolt-physics.wasm", import.meta.url); if (!fs.existsSync(wasm)) { console.log("doll: skipped (no wasm: tools/store.py pull --web)"); process.exit(0); }
const J = await Jolt({ locateFile: () => wasm.pathname, wasmBinary: fs.readFileSync(wasm) }), E = createEngine(J), say = [];
E.fix(E.shape("floor", [{ box: [60, 0.5, 60] }]), [0, -0.5, 0]);
const figure = (y, turn) => { const o = new Object3D(), B = { root: o }; o.position.set(0, y, 0); o.rotation.y = turn; for (const [k, [of, at]] of Object.entries(limbs)) { const b = B[k] = new Object3D(); b.name = k; b.position.set(...(at || [0, 0.8127, 0])); (of ? B[of] : o).add(b); } return [o, B]; };
const p = new Vector3(), a = new Vector3(), q = new Quaternion(), q2 = new Quaternion(), size0 = E.size;
for (const [name, v, w, y, turn] of [["off a bike", [5, 1, 1], [0, 2, -3], 0.4, 1], ["bumped", [1.5, 0.3, 0], [0, 0, -1], 0, 0], ["by a car", [8, 3, 2], [2, 1, -6], 0, 2], ["pushed over backwards", [0, 0, -2], [-2, 0, 0], 0, 0]]) {
  const [o, B] = figure(y, turn), d = createDoll(E, o, v, w); let s = 0, gap = 0, bend = 0;
  for (; s < 8 && !d.still; s += 1 / 60) { E.step(); d.step(1 / 60);
    for (const [k, [of, at, , , j]] of Object.entries(limbs)) if (of) { p.set(...at).applyQuaternion(q.fromArray(d.L[of].q)).add(a.fromArray(d.L[of].p)); gap = Math.max(gap, p.distanceTo(a.fromArray(d.L[k].p))); if (j.hinge) { q.invert().multiply(q2.fromArray(d.L[k].q)); let e = 2 * Math.atan2(q.x, q.w); if (e > Math.PI) e -= 2 * Math.PI; if (e < -Math.PI) e += 2 * Math.PI; bend = Math.max(bend, e - j.hinge[1], j.hinge[0] - e); } } }
  const low = Math.min(...Object.values(d.L).map((h) => h.p[1])), top = d.L.head.p[1]; assert(d.calm > 0.3 && top < 0.75 && low > -0.02 && gap < 0.08 && bend < 0.35, `${name}: s ${s.toFixed(1)} head ${top.toFixed(2)} low ${low.toFixed(2)} gap ${gap.toFixed(3)} bend ${bend.toFixed(2)}`);
  const undo = []; d.apply(1, (b) => undo.push(b)); o.updateMatrixWorld(true); for (const k of Object.keys(limbs)) { const e = B[k].getWorldPosition(p).distanceTo(a.fromArray(d.L[k].p)); assert(e < 0.12, `${name} ${k}: the bone follows its limb, ${e}`); }
  const l = d.lie(); assert(Number.isFinite(l.yaw + l.roll)); say.push(`${name}: ${s.toFixed(1)} s, ${Math.hypot(d.hips[0], d.hips[2]).toFixed(1)} m, roll ${(l.roll * 57.3).toFixed(0)}°`); d.drop(); assert.equal(E.size, size0);
}
E.dispose(); console.log("doll: ok (" + say.join("; ") + ")");
