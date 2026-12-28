// What only casts a shadow is seen by the shadow cameras and not by the picture's (three's rule: a shadow camera with a layer above 0 decides by its own).
import assert from "node:assert";
import { DirectionalLight, Mesh, PerspectiveCamera } from "../../vendor/three/three.module.js";
import { SHADOW_ONLY, seesShadows } from "./shown.js";
const caster = new Mesh(), plain = new Mesh(), sun = new DirectionalLight(), eye = new PerspectiveCamera();
caster.layers.set(SHADOW_ONLY); seesShadows(sun); eye.layers.set(0); // (post.js draws the scene with layer 0)
const c = sun.shadow.camera;
assert.ok((c.layers.mask & 0xfffffffe) !== 0, "three takes the shadow camera's own layers");
assert.ok(caster.layers.test(c.layers) && plain.layers.test(c.layers), "both cast");
assert.ok(!caster.layers.test(eye.layers) && plain.layers.test(eye.layers), "only the other one is drawn");
console.log("ok");
