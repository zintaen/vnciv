import test from "node:test";
import assert from "node:assert/strict";
import { Bone, Group, Mesh, Object3D, Scene } from "../../../vendor/three/three.module.js";
import { settle } from "./settle.js";

test("what is shown has the same matrices as three.js gives it, what is hidden catches up when shown", () => {
  const s = new Scene(), g = new Group(), h = new Group(), still = new Object3D(), leaf = new Object3D();
  s.add(g); g.add(h); h.add(still); still.add(leaf); still.position.x = 1; still.updateMatrix(); still.matrixAutoUpdate = false; leaf.position.y = 2; s.matrixAutoUpdate = false;
  const at = () => leaf.matrixWorld.elements.slice(12, 15);
  g.position.z = 3; settle(s); assert.deepEqual(at(), [1, 2, 3]);
  h.visible = false; g.position.z = 9; settle(s); assert.deepEqual(at(), [1, 2, 3], "hidden: left alone");
  g.matrixAutoUpdate = false; settle(s); h.visible = true; settle(s); assert.deepEqual(at(), [1, 2, 9], "shown: where its parent has gone meanwhile");
  let own = 0; leaf.updateMatrixWorld = () => { own++; }; settle(s); assert.equal(own, 1, "one with its own way goes that way");
});

test("the labels and the lights are found on the way, those hidden left out", () => {
  const s = new Scene(), g = new Group(), a = new Object3D(), b = new Object3D(), lit = new Object3D(); s.add(g, lit); g.add(a); s.add(b); a.layers.set(1); b.layers.set(1); lit.layers.enableAll();
  let L = []; settle(s, false, L); assert.deepEqual(L, [a, lit, b]);
  g.visible = false; L = []; settle(s, false, L); assert.deepEqual(L, [lit, b]);
});

test("what stands still is not worked out again; moved, moved by its parent, or hung elsewhere, it is", () => {
  const s = new Scene(), g = new Group(), h = new Group(), leaf = new Object3D(); s.matrixAutoUpdate = false; s.add(g, h); g.add(leaf); h.position.x = 5; settle(s);
  let n = 0; const m = leaf.updateMatrix; leaf.updateMatrix = function () { n++; m.call(this); }; settle(s); assert.equal(n, 0);
  leaf.position.y = 1; settle(s); assert.equal(n, 1); assert.equal(leaf.matrixWorld.elements[13], 1);
  g.position.z = 2; settle(s); assert.equal(leaf.matrixWorld.elements[14], 2);
  h.add(leaf); settle(s); assert.deepEqual(leaf.matrixWorld.elements.slice(12, 15), [5, 1, 0]);
  g.add(leaf); g.position.z = 7; leaf.updateWorldMatrix(true, false); settle(s); assert.equal(leaf.matrixWorld.elements[14], 7, "worked out by somebody else meanwhile");
});

test("bones are worked out but not walked through by the drawing, save those something hangs on", () => {
  const s = new Scene(), man = new Group(), hip = new Bone(), leg = new Bone(), head = new Bone(), hat = new Mesh(); s.add(man); man.add(hip); hip.add(leg, head); hip.position.y = 1; leg.position.x = 2;
  const drawn = () => { const L = []; s.traverseVisible((o) => L.push(o)); return L; };
  settle(s); assert.deepEqual(drawn(), [s, man]); assert.deepEqual(leg.matrixWorld.elements.slice(12, 15), [2, 1, 0]);
  hip.position.y = 3; settle(s); assert.equal(leg.matrixWorld.elements[13], 3);
  head.add(hat); assert.deepEqual(drawn(), [s, man, hip, head, hat]); settle(s); assert.equal(hat.matrixWorld.elements[13], 3);
  const twin = man.clone(); s.add(twin); settle(s); assert.equal(drawn().filter((o) => o.isBone).length, 4);
  const arm = new Bone(), bag = new Mesh(); arm.add(bag); hip.add(arm); assert.ok(drawn().includes(bag), "a limb that comes with something on it");
});

test("a bone worked out half way through a pose, then put as it was in the last picture, is drawn as it ends", () => {
  const s = new Scene(), man = new Group(), hip = new Bone(), leg = new Bone(), bag = new Object3D(); s.add(man); man.add(hip); hip.add(leg); leg.add(bag); leg.position.y = 1; bag.position.y = 1;
  const pose = () => { hip.rotation.x = 0.5; man.updateMatrixWorld(true); hip.rotation.x = 2; }, z = () => +bag.matrixWorld.elements[14].toFixed(6); // (pose.js, then physics/doll.js)
  for (let i = 0; i < 3; i++) { pose(); settle(s); assert.equal(z(), +(2 * Math.sin(2)).toFixed(6), `picture ${i}`); }
  let n = 0; const m = leg.updateMatrix; leg.updateMatrix = function () { n++; m.call(this); }; settle(s); settle(s); assert.equal(n, 0, "and rests again");
});

test("each is told of all that is shown, once, as traverseVisible would be", () => {
  const s = new Scene(), man = new Group(), hip = new Bone(), leg = new Bone(), hat = new Mesh(), off = new Group(), own = new Group(), deep = new Mesh(); own.updateMatrixWorld = function (f) { Group.prototype.updateMatrixWorld.call(this, f); };
  s.add(man, off, own); man.add(hip); hip.add(leg, hat); off.visible = false; off.add(new Mesh()); own.add(deep); settle(s);
  const L = [], M = []; settle(s, false, null, (o) => L.push(o)); s.traverseVisible((o) => M.push(o)); assert.deepEqual(new Set(L), new Set(M)); assert.equal(L.length, M.length); assert.ok(L.includes(hat) && L.includes(deep));
});
