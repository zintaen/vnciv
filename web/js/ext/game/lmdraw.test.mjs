// node web/js/ext/game/lmdraw.test.mjs — landmark night lighting (lmdraw.js): the flood / windows shader patch, and the
// accent light pool (made only when an anchor is near at night, nearest anchors first, hidden in the clean look).
import assert from "node:assert/strict";
import { BoxGeometry, Group, Mesh, Scene, Vector3 } from "../../vendor/three/three.module.js";
import { LM_NIGHT, NIGHT_LM, lmMaterial, addAccents, lightTick } from "./lmdraw.js";
import { nightSpec } from "./landmarks.js";

// the material: plain without night anchors; patched (flood + windows) with them
assert.equal(lmMaterial(nightSpec(null)).onBeforeCompile.toString(), lmMaterial().onBeforeCompile.toString());
const m = lmMaterial(nightSpec({ flood: true, windows: true }), 30);
const sh = { uniforms: {}, vertexShader: "#include <common>\n#include <begin_vertex>", fragmentShader: "#include <common>\n#include <emissivemap_fragment>" };
m.onBeforeCompile(sh);
assert.ok(sh.uniforms.uLmN === LM_NIGHT && sh.uniforms.uLmTop.value === 30 && sh.uniforms.uLmW.value === 1 && sh.uniforms.uLmF.value.x > 0);
assert.ok(/vLmH = position\.y/.test(sh.vertexShader) && /totalEmissiveRadiance \+= uLmF/.test(sh.fragmentShader));

// the pool
const scene = new Scene(), eye = new Vector3(0, 2, 0);
LM_NIGHT.value = 1;
lightTick(scene, eye, true);
assert.equal(scene.children.length, 0, "no anchors: no lights");
const g = new Group(); scene.add(g);
const box = (x) => { const b = new Mesh(new BoxGeometry(), lmMaterial()); b.position.set(x, 0, 0); g.add(b); return b; };
for (const x of [10, 50, 30, 900]) addAccents(box(x), [[0, 5, 0, [1, 0.5, 0.2], 1]]);
lightTick(scene, eye, true);
const L = scene.children.filter((c) => c.isPointLight);
assert.equal(L.length, NIGHT_LM.lights);
assert.deepEqual(L.map((l) => l.position.x), [10, 30, 50], "the nearest anchors");
assert.ok(L.every((l) => l.visible && l.intensity > 0));
LM_NIGHT.value = 0; lightTick(scene, eye, true);
assert.ok(L.every((l) => l.intensity === 0), "by day: dark");
LM_NIGHT.value = 1; lightTick(scene, eye, false);
assert.ok(L.every((l) => !l.visible), "the clean look: none");
g.visible = false; lightTick(scene, eye, true);
assert.ok(L.every((l) => l.intensity === 0), "a hidden landmark lights nothing");
assert.equal(scene.children.filter((c) => c.isPointLight).length, NIGHT_LM.lights, "one pool per scene");
console.log("lmdraw.test.mjs ok");
