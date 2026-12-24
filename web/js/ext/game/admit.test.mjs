// node web/js/ext/game/admit.test.mjs: what is new to the GPU comes in a little at a time, and nothing stays out (admit.js)
import assert from "node:assert";
import { createAdmit } from "./admit.js";

let T = 0;
const ready = new Set(), props = new Map();
const gl = { SYNC_STATUS: 1, SIGNALED: 2, SYNC_GPU_COMMANDS_COMPLETE: 3, done: true, fenceSync: () => ({}), LINK_STATUS: 4, getProgramParameter: (p) => p !== "faulty", deleteSync() {}, getSyncParameter: () => (gl.done ? 2 : 0) };
const renderer = { debug: { onShaderError: (_, p) => errors.push(p) }, getContext: () => gl, getRenderTarget: () => null, setRenderTarget() {}, properties: { get: (m) => props.get(m) || {} },
  compile(s) { s.traverse((o) => { if (o.material.breaks) throw new Error("no shader"); props.set(o.material, { currentProgram: { id: o.material.uuid, program: o.material.uuid, isReady: () => ready.has(o.material.uuid) } }); }); } };
const mesh = (uuid, x = {}) => ({ isMesh: true, frustumCulled: true, layers: { mask: 5 }, geometry: { attributes: { position: 1 }, boundingSphere: {} }, material: { uuid, version: 0, ...x } });
const errors = [], kids = [], scene = { traverseVisible: (f) => kids.forEach(f) };
const A = createAdmit(renderer, scene, () => T);
const warn = console.warn; console.warn = () => {};
/** One draw: the meshes it shows. */
const draw = (many) => { T += 16; const left = A.hold({}, null, many), on = kids.filter((o) => o.layers.mask); A.release(); assert.equal(left, kids.length - on.length); assert.ok(kids.every((o) => o.layers.mask === 5 && o.frustumCulled)); return on; };

const [a, b, c] = ["a", "b", "c"].map((u) => mesh(u));
kids.push(a, b, c);
assert.deepEqual(draw(8), [], "no program built yet: all left out");
ready.add("a").add("b").add("c");
assert.deepEqual(draw(1), [a], "one new pipeline a frame");
gl.done = false;
assert.deepEqual(draw(1), [a], "the GPU still builds the last one");
gl.done = true;
assert.deepEqual(draw(1), [a, b]);
assert.deepEqual(draw(1), [a, b, c]);
const a2 = mesh("a"); kids.push(a2);
assert.deepEqual(draw(0), [a, b, c, a2], "a pipeline drawn before costs nothing");

const never = mesh("never"), broken = mesh("broken", { breaks: true });
kids.push(never, broken);
assert.ok(!draw(1).includes(never) && draw(1).includes(broken), "a program that cannot be asked for lets its mesh in");
T += 9000;
assert.ok(draw(1).includes(never), "one that never links lets it in after the limit");
gl.done = false; ready.add("d"); const d = mesh("d"); kids.push(d); draw(1); T += 3000; // (under the limit)
draw(1); assert.ok(draw(1).includes(d), "a mark the GPU never passes is dropped");
ready.add("faulty"); const faulty = mesh("faulty"); kids.push(faulty); T += 20000;
const left = A.hold({}, null, 1); assert.equal(faulty.layers.mask, 0, "a program that failed to link draws nothing"); A.release();
assert.ok(left === 0 && errors.length === 1 && faulty.layers.mask === 5, "… waits for nothing, said once");
console.warn = warn;
console.log("admit ok");
