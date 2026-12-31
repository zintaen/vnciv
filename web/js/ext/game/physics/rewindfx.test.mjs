// The trail of what goes back in time goes out while its clock stands (rewindfx.js): held by somebody in the way it hung in the air as a thread.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRewindFx } from "./rewindfx.js";
const K = Object.fromEntries(Object.entries(JSON.parse(readFileSync(new URL("../../../../data/game/physics.json", import.meta.url))).rewindfx).map(([k, q]) => [k, q.v])), way = { from: 0, at: (t, p) => { p[0] = t; p[1] = 1; p[2] = 0; } };
const H = { at: 5, size: "vehicle", list: [{ way, size: "vehicle" }], play: { played: 1, length: 4, ahead: (d) => H.at - d } }, W = { camera: { position: { x: 0, y: 2, z: 5 } }, scene: { add() {} }, surface: () => 0 };
const fx = createRewindFx({}, W, { heaps: new Set([H]) }, (t, p, a) => { a[0] = p[0]; a[1] = p[1]; a[2] = p[2]; return a; }, K, () => false), seen = () => { let m = 0; for (let i = 0; i < fx.quads * 16; i += 4) m = Math.max(m, fx.mesh.geometry.attributes.color.array[i + 3]); return m; };
for (let i = 0; i < 10; i++) { H.at -= 0.03; fx.step(0.03); } assert(seen() > 0, "a trail while it goes");
for (let i = 0; i < 20; i++) fx.step(0.03); assert.equal(seen(), 0, "none once it stands");
H.at -= 0.03; fx.step(0.03); assert(seen() > 0, "again when it goes on"); console.log("rewindfx ok");
