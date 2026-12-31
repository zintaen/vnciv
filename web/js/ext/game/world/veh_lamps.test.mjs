// node web/js/ext/game/world/veh_lamps.test.mjs: the lamps of a vehicle by their parts' names: what shines, what a blow puts out, what hangs or falls off, and all of it back.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BoxGeometry, BufferAttribute, Group, Mesh, MeshStandardMaterial } from "../../../vendor/three/three.module.js";
import { attachVehLights, partNode } from "./veh_lights.js";
import { createVehicleDamage, damagedCount, MAX_DAMAGED } from "./veh_damage.js";
import { addHit, hornOf } from "../drive/dents.js";
import { setHurt } from "../drive/blow.js";

setHurt(JSON.parse(readFileSync(new URL("../../../../data/game/hurt.json", import.meta.url), "utf8")));
const M = new MeshStandardMaterial({ vertexColors: true });
const box = (name, w, h, l, extras = {}) => { const g = new BoxGeometry(w, h, l, 4, 4, 4); g.setAttribute("color", new BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(0.5), 3)); const m = new Mesh(g, M); m.name = name; m.userData = extras; return m; };
const lamp = (part, at, does, lens, up, more = {}) => {
  const n = new Group(); n.name = `x_${part}`; n.userData = { part }; n.position.set(...at).sub(up.position); up.add(n);
  n.add(box(`x_${part}_mesh`, 0.1, 0.1, 0.05, { part }), box(`x_${part}_glass`, 0.1, 0.1, 0.01, { part: `${part}_glass`, lens })); return { part, at, does, lens, ...more };
};
/** A motorbike with its lamps as parts, its headlamp and front indicators on the handlebar. */
function bike() {
  const object = new Group(), steer = new Group(); steer.name = "x_steer"; steer.position.set(0, 0.9, 0.4); object.add(box("x_body", 0.3, 0.6, 1.7), steer); object.children[0].position.y = 0.5;
  const lights = [lamp("headlamp", [0, 0.95, 0.5], ["low", "high"], "clear", steer, { always: true }), lamp("signal_fl", [0.12, 0.95, 0.48], ["signal"], "clear", steer), lamp("signal_fr", [-0.12, 0.95, 0.48], ["signal"], "clear", steer),
    lamp("tail_lamp", [0, 0.75, -0.85], ["tail", "brake", "plate"], "red", object), lamp("signal_rl", [0.1, 0.75, -0.84], ["signal"], "clear", object), lamp("signal_rr", [-0.1, 0.75, -0.84], ["signal"], "clear", object), { part: "horn", at: [0, 0.7, 0.36] }];
  for (const s of ["L", "R"]) { const m = box(`x_mirror_${s}`, 0.08, 0.06, 0.02, { part: `mirror_${s}` }); m.position.set(s === "L" ? 0.3 : -0.3, 0.25, 0); steer.add(m); }
  const spec = { tier: "recipe", class: "underbone", lights, lamps: { head: [0, 0.95, 0.5, 0.15, 0.1], tail: [0, 0.75, -0.85, 0.12, 0.08] } }, v = { object, spec, steer, wheels: [], doors: new Map(), seats: {} };
  object.updateMatrixWorld(true); v.setLights = attachVehLights(object, "x", spec); v.lights = lights; return v;
}
/** The names of the parts that shine now (their shapes; glow: the light round them too). */
const shining = (v, glow = false) => { const L = new Set(); v.object.traverse((n) => { if (n.visible && n.userData.lamps && (glow ? n.isSprite : n.isMesh && n.userData.of)) L.add(n.userData.lamps[0]); }); return [...L].sort().join(); };
const hit = (v, h, side, speed, dims) => addHit(h, { x: 0, y: 0, h: 0, kind: "underbone", dims }, { px: side === "F" ? 1 : side === "B" ? -1 : 0, py: 0, nx: side === "F" ? -1 : side === "B" ? 1 : 0, ny: 0, v: speed });

{ // what shines when
  const v = bike();
  v.setLights({}); assert.equal(shining(v), "");
  v.setLights({ run: true }); assert.equal(shining(v), "headlamp", "its headlamp burns by day while it is ridden"); assert.equal(shining(v, true), "", "by day without a glow");
  v.setLights({ headlights: true, run: true }); assert.equal(shining(v), "headlamp,tail_lamp"); assert.equal(shining(v, true), "headlamp");
  v.setLights({ headlights: true, brake: true, turn: 1, t: 0.2 }); assert.equal(shining(v), "headlamp,signal_fl,signal_rl,tail_lamp"); assert.equal(shining(v, true), "headlamp,signal_fl,signal_rl,tail_lamp");
  v.setLights({ hazard: true, t: 0.2 }); assert.equal(shining(v), "signal_fl,signal_fr,signal_rl,signal_rr"); v.setLights({ hazard: true, t: 0.5 }); assert.equal(shining(v), "");
  const lit = []; v.object.traverse((n) => { if (n.userData.of) lit.push(n); }); assert.ok(lit.some((n) => /tail_lamp_glass/.test(n.parent.name)) && !lit.some((n) => /tail_lamp_mesh|signal.*glass|headlamp_glass/.test(n.parent.name)), "a red glass shines itself, a clear one shows what shines behind it");
}
{ // blow by blow
  const dims = (v) => Object.assign([1.9, 0.7, 1], { lights: v.lights });
  for (const [speed, dark, step] of [[3.4, false, 1], [4.5, true, 1], [6, true, 2], [8.5, true, 3]]) {
    const v = bike(), h = { hp: 1000, maxHp: 1000 }, D = createVehicleDamage(v, "underbone"), n = partNode(v.object, "headlamp"), was = n.quaternion.clone(), g = n.children[1].geometry;
    v.setLights({ headlights: true, run: true }); hit(v, h, "F", speed, dims(v)); const off = D.set(h);
    assert.equal(!!h.dents.lamps.headlamp, dark); assert.equal(shining(v).includes("headlamp"), !dark); assert.ok(shining(v).includes("tail_lamp"), "the other end shines on");
    assert.equal(h.dents.parts.headlamp, step); assert.equal(n.visible, step < 3); assert.equal(n.quaternion.angleTo(was) > 0.1, step === 2); const gone = off.filter((q) => q.key === "headlamp" && q.part === "lamp"); assert.equal(gone.length, +(step === 3)); for (const q of gone) assert.equal(q.object.children.length, 1, "the lamp and its glass, not its beam");
    assert.equal(hornOf(h), speed > 8 ? 2 : speed > 5 ? 1 : 0);
    assert.deepEqual(D.set(h), [], "what lies on the road does not fall off again"); let web = 0; n.traverse((m) => { if (m.name === "_crack") web++; }); assert.equal(web > 0, step === 1, "a cracked glass wears its web");
    D.set(null); assert.ok(n.visible && n.quaternion.angleTo(was) < 1e-6 && n.children[1].geometry === g && !D.drawn); assert.equal(shining(v), "headlamp,tail_lamp", "mended, or the time taken back: it shines again");
  }
  const v = bike(), h = { hp: 1000, maxHp: 1000 }, D = createVehicleDamage(v, "underbone"); hit(v, h, "B", 4.5, dims(v)); D.set(h);
  v.setLights({ headlights: true, brake: true, turn: -1, t: 0.2 }); assert.equal(shining(v), "headlamp,signal_fr", "struck from behind: no tail, brake or turn sign there");
  h.dents.lost.mirrorL = true; h.dents.rev++; const off = D.set(h); assert.ok(off.some((q) => q.part === "mirror") && !partNode(v.object, "mirror_L").visible && partNode(v.object, "mirror_R").visible, "its mirror comes off by its name");
  h.exploded = true; D.set(h); v.setLights({ headlights: true, brake: true, hazard: true, t: 0.2 }); assert.equal(shining(v), "", "burnt out: nothing shines");
}
{ // a model without lamps of its own: by its corners, as many as it has
  const object = new Group(); object.add(box("y_body", 1.7, 1.2, 4)); object.children[0].position.y = 0.7; const spec = { class: "sedan", lamps: { head: [0.6, 0.7, 2, 0.3, 0.1], tail: [0, 0.8, -2, 0.3, 0.1] } }, set = attachVehLights(object, "y", spec), kids = object.getObjectByName("_veh_lights").children, on = () => kids.slice(0, 2).map((m) => m.visible);
  set({ headlights: true }); assert.deepEqual(on(), [true, true]); set.broken({ lamp_fl: true }); assert.deepEqual(on(), [false, true]); set.broken({ headlamp: true }); assert.deepEqual(on(), [false, false]); set.broken(null); assert.deepEqual(on(), [true, true]);
  assert.deepEqual(Object.keys(set.lampAt).sort(), ["headlamp", "lamp_fl", "lamp_fr", "lamp_rl", "lamp_rr", "tail_lamp"]);
}
console.log("veh_lamps ok");
{ // more models that cannot be drawn damaged than may be so at once: the next one still can, and nothing waits for them (making room for it went round for ever: the game stood still)
  const dims = Object.assign([1.9, 0.7, 1], { lights: bike().lights }), hurt = () => { const h = {}; hit(null, h, "F", 12, dims); return h; };
  for (let i = 0; i <= MAX_DAMAGED; i++) { const v = bike(); v.doors = new Map([["door_fl", {}]]); assert.throws(() => createVehicleDamage(v, "underbone").set(hurt())); }
  const d = createVehicleDamage(bike(), "underbone"); d.set(hurt()); assert.ok(d.drawn && damagedCount() <= MAX_DAMAGED); d.dispose();
}
