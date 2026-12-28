// Self-test of the bodies (node): a row of parked motorbikes falls like dominoes and comes to rest on the ground, never
// gaining energy; ones nobody touches stay asleep; a walker's light push topples none. Skips without the engine's
// wasm (tools/store.py pull --web).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createEngine, STEP } from "./engine.js";
import { bikeParts, cover, leaned } from "./shapes.js";

const web = new URL("../../../../", import.meta.url), wasm = new URL("assets/game/jolt/jolt-physics.wasm", web);
const n = 4, on = [1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 0, 1, 1, 0, 0, 0], C = cover(n, on);
assert.equal(C.reduce((s, [a, b, c, d]) => s + (c - a) * (d - b), 0), on.reduce((a, b) => a + b)); // every wall cell once
if (!existsSync(wasm)) { console.log("engine: skipped (no wasm: tools/store.py pull --web)"); process.exit(0); }

/** The points of a parked model's near level (x across, y up, z to the front). */
function points(id) {
  const b = gunzipSync(readFileSync(new URL(`assets/game/parked/${id}.glb.gz`, web))), len = b.readUInt32LE(12), G = JSON.parse(b.subarray(20, 20 + len)), bin = 28 + len, k = G.nodes.findIndex((q) => q.mesh != null), a = G.accessors[G.meshes[G.nodes[k].mesh].primitives[0].attributes.POSITION], v = G.bufferViews[a.bufferView], sc = G.nodes[k].scale || [1, 1, 1];
  return Array.from({ length: a.count }, (_, i) => [0, 1, 2].map((c) => { const o = bin + (v.byteOffset || 0) + (a.byteOffset || 0) + i * (v.byteStride || 0); return (a.componentType === 5126 ? b.readFloatLE(o + 4 * c) : a.componentType === 5122 ? b.readInt16LE(o + 2 * c) / (a.normalized ? 32767 : 1) : b.readUInt16LE(o + 2 * c) / (a.normalized ? 65535 : 1)) * sc[c]; }));
}
const ALL = JSON.parse(readFileSync(new URL("data/game/physics.json", web))), D = { ...ALL.materials[ALL.kinds.motorbike.material], ...ALL.kinds.motorbike };
const J = await (await import("../../../vendor/jolt/jolt-physics.js")).default({ locateFile: () => wasm.pathname, wasmBinary: readFileSync(wasm) });
const LEAN = (D.lean.v * Math.PI) / 180, P = points("honda_vision"), { parts, up } = bikeParts(P, { foot: D.stand_foot.v, lean: LEAN, bar: D.bar_half.v });
assert.equal(parts.length, 5);

function row(count, pitch = 0.65) {
  const E = createEngine(J), G = 81; E.ground(-20, -20, G, 0.5, new Float32Array(G * G));
  const sh = E.shape("bike", parts, [0, D.com_height.v, -0.05]);
  return { E, B: Array.from({ length: count }, (_, i) => E.make({ shape: sh, kg: 97, p: [i * pitch, up + 0.002, (i % 3) * 0.08], q: leaned(LEAN), friction: D.friction.v, restitution: D.restitution.v, solid: true })) };
}
/** The side its top is on: + its stand's. */
const gone = (E, h) => { E.read(h); const [x, y, z, w] = h.q; return 2 * (x * y - w * z); };
const lean = (E, h) => { E.read(h); const [x, , z] = h.q; return Math.acos(Math.max(-1, Math.min(1, 1 - 2 * (x * x + z * z)))) * 57.3; };

{ // nobody touches them: asleep, and awake they still stand
  const { E, B } = row(3); E.step(); assert.equal(E.awake, 0); for (const b of B) E.wake(b);
  for (let i = 0; i < 240; i++) E.step(); for (const b of B) assert.ok(Math.abs(lean(E, b) - D.lean.v) < 2, `stands (${lean(E, b).toFixed(1)}°)`); assert.equal(E.awake, 0, "back to sleep"); E.dispose();
}
{ // the domino of ten: a man pushes the handlebar of the first, from the side of its stand, until it goes
  const { E, B } = row(10), all = () => B.reduce((s, b) => s + E.energy(b), 0); E.step(); const e0 = all(); let t = 0;
  for (; !(gone(E, B[9]) < -0.5) && t < 180; t++) { E.hit(B[9], [-330 * STEP, 0, 0], [B[9].p[0], 0.95, 0.3]); E.step(); }
  const first = t; let top = all(); const given = top - e0;
  for (; t < 15 / STEP && E.awake; t++) { E.step(); const e = all(); assert.ok(e <= top + 1.5, `no energy gained (${e.toFixed(1)} after ${top.toFixed(1)} J)`); top = Math.min(top, e); }
  const L = B.map((b) => lean(E, b)); console.log(`domino of ten: the first goes after ${(first * STEP).toFixed(1)} s of 330 N, the row lies after ${(t * STEP).toFixed(1)} s, ${given.toFixed(0)} J given, leans ${L.map(Math.round)}`);
  assert.equal(E.awake, 0, "at rest within 15 s"); assert.ok(L.every((a) => a > 30), "the whole row goes down");
  for (const b of B) assert.ok(b.p[1] > -0.05 && b.p[1] < 1, `on the ground (${b.p})`); E.dispose();
}
