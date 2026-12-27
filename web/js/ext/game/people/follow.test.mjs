// node follow.test.mjs: whatever the older bones do, the new hands are where the older ones are (as much higher as the hips) and the soles as far from the older ankles as
// at rest; nothing jumps when the figure goes from its own walk to the older one's lead and back.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Bone, BufferAttribute, BufferGeometry, Object3D, Skeleton, Vector3 } from "../../../vendor/three/three.module.js";
import { configure, loadChars } from "../chars.js";
import { dress } from "./figure.js";
import { Follow } from "./follow.js";
import { kept } from "./keep.js";
import { loadBase } from "./street.js";

const at = (p) => new URL(`../../../../assets/game/${p}`, import.meta.url), file = async (p) => new Response(readFileSync(at(p)));
if (!existsSync(at("people/street-m21.gz"))) { console.log("follow: no street-m21.gz here (it is on the CDN; tools/people/street.py makes it): skipped"); process.exit(0); }
configure({ base: new URL("../../../../", import.meta.url).href, fetch: async (u) => new Response(readFileSync(new URL(u))) }); await loadChars();
const m = JSON.parse(readFileSync(at("chars/chars.json"))), { D, M } = await loadBase((f) => file(`people/${f}`)), made = await kept(await file("people/street-m21.gz")), up = { hips: "root", spine: "hips", head: "spine" }, K = 1.084;
for (const s of "LR") for (const [a, b] of [["upperarm", "spine"], ["forearm", `upperarm_${s}`], ["hand", `forearm_${s}`], ["thigh", "hips"], ["shin", `thigh_${s}`], ["foot", `shin_${s}`], ...["index", "middle", "ring", "pinky"].map((f) => [`${f}_1`, `hand_${s}`])]) up[`${a}_${s}`] = b;
const B = {}, object = new Object3D(); for (const n of ["root", ...Object.keys(up)]) { const b = (B[n] = new Bone()); b.name = n; b.position.fromArray(m.bones_rest[n]).sub(new Vector3().fromArray(up[n] ? m.bones_rest[up[n]] : [0, 0, 0])); (B[up[n]] || object).add(b); } object.scale.setScalar(K); object.updateMatrixWorld(true);
const skeleton = new Skeleton(Object.values(B)), g = new BufferGeometry(), P = []; skeleton.boneInverses.forEach((x) => x.scale(new Vector3(K, K, K))); for (let i = 0; i < 4000; i++) { const y = (i % 40) / 40 * 0.236, a = i * 0.7; P.push(0.075 * Math.cos(a), 1.329 + y, 0.04 + 0.1 * Math.sin(a)); } g.setAttribute("position", new BufferAttribute(new Float32Array(P), 3));
const ch = { object, mesh: { skeleton, geometry: g }, propObjs: new Map(), layer: { s: {} } }, f = new Follow(ch, dress(D, M, made)); ch.follow = f; const v = new Vector3(), I = f.I, draw = () => { object.updateMatrixWorld(true); f.pose(); };
let r = 7; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647 - 0.5) * 2; let hand = 0, foot = 0;
for (let i = 0; i < 80; i++) f.frame(1 / 60, 0, false);
for (let t = 0; t < 60; t++) {
  for (const s of "LR") { B[`upperarm_${s}`].rotation.set(-1.2 + rnd(), rnd() * 0.4, (s === "L" ? 1 : -1) * (0.4 + rnd() * 0.4)); B[`forearm_${s}`].rotation.x = -0.9 + 0.7 * rnd(); B[`thigh_${s}`].rotation.set(-0.7 + 0.6 * rnd(), 0, 0.1 * rnd()); B[`shin_${s}`].rotation.x = 0.9 + 0.7 * rnd(); }
  B.hips.rotation.set(rnd() * 1.5, rnd(), rnd() * 0.5); B.spine.rotation.set(rnd() * 0.4, rnd() * 0.3, 0); object.position.set(rnd() * 50, 3, rnd() * 50); object.rotation.y = rnd() * 3; draw();
  for (const s of "LR") { if (B[`forearm_${s}`].rotation.x < -0.9) /* (a bent arm: what hangs hangs as straight) */ hand = Math.max(hand, f.P[I[`hand_${s}`]].distanceTo(v.setFromMatrixPosition(B[`hand_${s}`].matrixWorld).setY(v.y + f.raise))); foot = Math.max(foot, f.P[I[`foot_${s}`]].distanceTo(v.setFromMatrixPosition(B[`foot_${s}`].matrixWorld))); }
}
for (const b of Object.values(B)) b.rotation.set(0, 0, 0); object.position.set(0, 0, 0); object.rotation.y = 0;
let jump = 0, old = null; for (let i = 0; i < 240; i++) { f.frame(1 / 60, 1.4, i % 80 < 40); object.position.z += 1.4 / 60; draw(); const p = ["head", "hand_L", "hand_R", "foot_L", "foot_R"].map((n) => f.P[I[n]].clone()); if (old && i > 5) p.forEach((x, k) => { jump = Math.max(jump, x.distanceTo(old[k])); }); old = p; }
const rest = Math.abs(f.sole + f.m.ankle - m.rig.ankle * K); console.log(`follow: hands off by ${(hand * 1000).toFixed(1)} mm, ankles by ${(foot * 1000).toFixed(1)} (${(rest * 1000).toFixed(1)} are the thicker sole), farthest move in a picture ${(jump * 100).toFixed(1)} cm`);
assert.ok(hand < 0.02 && foot < rest + 0.02 && jump < 0.2);
// a town 7 m above the sea: who walks by themselves walks up there too, without being told the ground
object.position.set(3, 7, 5); for (let i = 0; i < 90; i++) { f.frame(1 / 60, 1.4, true); draw(); } const up7 = f.P[I.head].y - 7, low = f.P[I.foot_L].y - 7; assert.ok(up7 > 1.2 && up7 < 1.9 && low > -0.05 && low < 0.4, `head ${up7}, foot ${low} m over the street`);
// farther off the older one stands in: seen, picture after picture (it once stayed hidden: only a shadow, and the person came out of nothing at 18 m)
f.show(false, new Object3D().matrix.toArray()); for (let i = 0; i < 3; i++) object.updateMatrixWorld(true); assert.ok(ch.mesh.visible && !f.fig.object.visible, "who stands in is not seen"); f.show(true); object.updateMatrixWorld(true); assert.ok(!ch.mesh.visible && f.fig.object.visible, "two at once");
// near again, or new: the older one stays until every piece of the new one was drawn once
let drawn = false; f.met = false; f.known = () => drawn; object.updateMatrixWorld(true); assert.ok(ch.mesh.visible, "nobody there while the new one is made ready"); drawn = true; object.updateMatrixWorld(true); assert.ok(!ch.mesh.visible, "two at once");
