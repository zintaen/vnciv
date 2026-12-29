// node web/js/ext/game/admit.test.mjs: what is new to the GPU comes in a little at a time, and nothing stays out (admit.js)
import assert from "node:assert";
import { createAdmit } from "./admit.js";
import { MeshLambertMaterial } from "../../vendor/three/three.module.js";
import { sweep, twin } from "./look/shade.js";

let T = 0;
const ready = new Set(), props = new Map();
const gl = { SYNC_STATUS: 1, SIGNALED: 2, SYNC_GPU_COMMANDS_COMPLETE: 3, done: true, lost: false, isContextLost: () => gl.lost, fenceSync: () => ({}), LINK_STATUS: 4, getProgramParameter: (p) => (gl.lost ? null : p !== "faulty"), deleteSync() {}, getSyncParameter: () => (gl.done ? 2 : 0) };
const renderer = { debug: { onShaderError: (_, p) => errors.push(p) }, getContext: () => gl, getRenderTarget: () => null, setRenderTarget() {}, properties: { get: (m) => props.get(m) || {} },
  compile(s) { s.traverse((o) => { if (o.material.breaks) throw new Error("no shader"); for (const m of [o.material].flat()) props.set(m, { currentProgram: { id: m.uuid, program: m.uuid, isReady: () => ready.has(m.uuid) } }); }); } };
const mesh = (uuid, x = {}) => ({ isMesh: true, frustumCulled: true, layers: { mask: 5 }, geometry: { attributes: { position: 1 }, boundingSphere: {} }, material: { uuid, version: 0, ...x } });
const errors = [], kids = [], scene = { traverseVisible: (f) => kids.forEach(f) };
const A = createAdmit(renderer, scene, () => T);
const warn = console.warn; console.warn = () => {};
/** One draw: the meshes it shows. */
const draw = (many) => { T += 16; const left = A.hold({}, null, many), on = kids.filter((o) => o.layers.mask); A.release(); assert.equal(left, kids.length - on.length); assert.ok(kids.every((o) => o.layers.mask === 5 && o.frustumCulled)); return on; };

const [a, b, c] = ["a", "b", "c"].map((u) => mesh(u));
kids.push(a, b, c);
assert.deepEqual(draw(8), [], "no program built yet: all left out"); assert.ok(!A.known(a));
ready.add("a").add("b").add("c");
assert.deepEqual(draw(1), [a], "one new pipeline a frame"); assert.ok(A.known(a) && !A.known(b));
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
ready.add("lost"); const gone = mesh("lost"); kids.push(gone); gl.lost = true; T += 20000; A.hold({}, null, 1); A.release(); gl.lost = false; assert.equal(errors.length, 1, "a context lost just then answers null: no broken shader"); kids.pop();
// a broken program that the driver is slow to build: let in after the limit like any other, then said and out again
gl.getProgramParameter = (p) => p !== "faulty" && p !== "slow"; const slow = mesh("slow"); kids.push(slow); A.hold({}, null, 1); A.release(); T += 9000; A.hold({}, null, 1); assert.equal(slow.layers.mask, 5); A.release(); assert.equal(errors.length, 1);
ready.add("slow"); for (const dt of [16, 9000]) { T += dt; A.hold({}, null, 1); assert.equal(slow.layers.mask, 0, "drew nothing, and nobody was told"); A.release(); assert.deepEqual(errors, ["faulty", "slow"]); } kids.pop();
const body = mesh("body"), hair = mesh("a"); body.isSkinnedMesh = true; body.parent = { traverse: (f) => [body, hair].forEach(f) }; kids.push(hair, body);
A.hold({}, null, 1); assert.ok(!body.layers.mask && !hair.layers.mask, "a figure's hair waits for its body"); A.release(); assert.ok(hair.layers.mask === 5 && body.layers.mask === 5);
const whole = {}, dented = mesh("dented"), own = dented.geometry; dented.userData = { was: [whole, a.material] }; kids.push(dented);
A.hold({}, null, 1); assert.ok(dented.layers.mask === 5 && dented.geometry === whole && dented.material === a.material, "a dent not ready yet: the mesh is drawn as it was"); A.release(); assert.ok(dented.geometry === own && dented.material.uuid === "dented");
ready.add("dented"); T += 9000; for (let i = 0; i < 4; i++) { T += 3000; A.hold({}, null, 1); A.release(); } assert.ok(!dented.userData.was, "… and then with it");
// the look's tier changes in play: a mesh goes on in the material it wore till the other one's program is ready
const wall = mesh("wall"), lam = wall.material = new MeshLambertMaterial(), std = twin(lam, true); kids.push(wall); ready.add(lam.uuid); A.hold({}, null, 9); A.release();
wall.material = std; assert.ok(A.hold({}, null, 9) > 0 && wall.layers.mask === 5 && wall.material === lam, "drawn as it was"); A.release(); assert.equal(wall.material, std);
ready.add(std.uuid); A.hold({}, null, 9); assert.ok(wall.layers.mask === 5 && wall.material === std, "and in the new one once it is ready"); A.release();
const anew = wall.material = mesh("people anew").material; A.hold({}, null, 9); assert.equal(wall.layers.mask, 0, "another material altogether: left out"); A.release();
anew.userData = { stead: true }; A.hold({}, null, 9); assert.ok(wall.layers.mask === 5 && wall.material === std, "unless it says it stands in for the old one (chars.js)"); A.release();
// a house, whose material is a list, too (298: a whole wall was gone for 60 frames, since the sweep changed the list in place)
const house = mesh("house"), hl = [new MeshLambertMaterial(), new MeshLambertMaterial()], was = house.material = [...hl]; house.traverse = (f) => f(house); kids.push(house); for (const m of hl) ready.add(m.uuid); A.hold({}, null, 9); A.release();
sweep(house, true); A.hold({}, null, 9); assert.ok(house.layers.mask === 5 && house.material === was && was[0] === hl[0], "the house stands in its old list"); A.release(); assert.ok(house.material[1] === twin(hl[1], true));
console.warn = warn;
console.log("admit ok");
