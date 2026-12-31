// node people/rise_body.test.mjs: getting up on the bodies one sees (follow.js), a man, a child and two old people: the planted hands reach the ground and stay there, nothing goes
// into it, no slide when the figure takes the lead again. Without the files of the people (they are on the CDN; tools/people/street.py makes them) it is skipped.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Bone, BufferAttribute, BufferGeometry, Object3D, Quaternion, Skeleton, Vector3 } from "../../../vendor/three/three.module.js";
import { configure, loadChars } from "../chars.js";
import { npcLayer } from "../pose.js";
import { loadRise, planRise, riseAt } from "../rise.js";
import { createDoll, limbs } from "../physics/doll.js";
import { getupOf } from "../social/combat.js";
import { dress } from "./figure.js";
import { Follow } from "./follow.js";
import { kept } from "./keep.js";
import { loadBase } from "./street.js";

const at = (p) => new URL(`../../../../assets/game/${p}`, import.meta.url), file = (p) => new Response(readFileSync(at(p))), WHO = [["m21", 1.084], ["b10", 0.8106], ["m78", 1.0265], ["w72", 0.9942]].filter(([n]) => existsSync(at(`people/street-${n}.gz`)) && existsSync(at("chars/people-base.glb.gz")));
if (!WHO.length) { console.log("rise on bodies: no street-m21.gz here: skipped"); process.exit(0); }
configure({ base: new URL("../../../../", import.meta.url).href, fetch: async (u) => new Response(readFileSync(new URL(u))) }); await loadChars(); await loadRise(file("people/rise.bin.gz"));
const m = JSON.parse(readFileSync(at("chars/chars.json"))), { D, M } = await loadBase(async (f) => file(`people/${f}`)), up = { hips: "root", spine: "hips", head: "spine" }, v = new Vector3(), DT = 1 / 60, worst = {}, most = (k, x, n) => { if (!(worst[k]?.[0] >= x)) worst[k] = [x, n]; };
for (const s of "LR") for (const [a, b] of [["upperarm", "spine"], ["forearm", `upperarm_${s}`], ["hand", `forearm_${s}`], ["thigh", "hips"], ["shin", `thigh_${s}`], ["foot", `shin_${s}`], ...["index", "middle", "ring", "pinky"].map((f) => [`${f}_1`, `hand_${s}`])]) up[`${a}_${s}`] = b;
for (const [who, K] of WHO) {
  const made = await kept(file(`people/street-${who}.gz`));
  for (const [roll, id, hard] of [[0, "a", 0.5], [1.4, "a", 1], [-1.4, "a", 0.2], [3, "a", 1], [-2.6, "b", 0.4], [3, "c", 0.6], [2.4, "f", 0.2]]) {
    const B = {}, object = new Object3D(); for (const n of ["root", ...Object.keys(up)]) { const b = (B[n] = new Bone()); b.name = n; b.position.fromArray(m.bones_rest[n]).sub(new Vector3().fromArray(up[n] ? m.bones_rest[up[n]] : [0, 0, 0])); (B[up[n]] || object).add(b); } object.scale.setScalar(K); object.updateMatrixWorld(true);
    const skeleton = new Skeleton(Object.values(B)), g = new BufferGeometry(), P = []; skeleton.boneInverses.forEach((x) => x.scale(new Vector3(K, K, K))); for (let i = 0; i < 4000; i++) { const y = ((i % 40) / 40) * 0.236, a = i * 0.7; P.push(0.075 * Math.cos(a), 1.329 + y, 0.04 + 0.1 * Math.sin(a)); } g.setAttribute("position", new BufferAttribute(new Float32Array(P), 3));
    const layer = npcLayer({ object }, m.rig), ch = { object, mesh: { skeleton, geometry: g }, propObjs: new Map(), layer }, f = new Follow(ch, dress(D, M, made)), I = f.I; ch.follow = f; let undo = {}, doll = null;
    const step = (living, own) => { for (const [b, q, y, p] of undo.undo || []) { b.quaternion.copy(q); if (y != null) b.position.y = y; if (p) b.position.copy(p); } undo = {}; layer.st.living = living; layer(undo, DT); if (doll) { const U = []; doll((b) => U.push([b, b.quaternion.clone(), b.position.clone()])); undo.undo = [...U.map(([b, q, x]) => [b, q, null, x]), ...(undo.undo || [])]; ch.doll = doll; } else ch.doll = null; f.frame(DT, 0, own); object.updateMatrixWorld(true); f.pose(); };
    for (let i = 0; i < 90; i++) step({ knockdown: true, ragdollRoll: roll }, false);
    { const E = { shape: () => 0, make: (h) => ({ p: [...h.p], q: [...h.q] }), setVelocity() {}, joint() {}, read() {} }, d = createDoll(E, object), T = new Quaternion(); // (lies with its limbs as the fall left them: physics/doll.js, street.js fallen; an engine counts in short numbers: a turn is a little too long)
      for (const [i, n] of Object.keys(limbs).entries()) d.L[n].q = T.setFromAxisAngle(v.set(Math.sin(i), Math.cos(i), Math.sin(2 * i)).normalize(), /hand|foot|arm|shin/.test(n) ? 0.5 : 0.25).multiply(new Quaternion().fromArray(d.L[n].q)).toArray().map((x) => x * 1.0005);
      doll = (keep) => d.apply(1, keep); layer.s.doll = () => d.apply(1, () => {}); for (let i = 0; i < 20; i++) step({ knockdown: true, ragdollRoll: roll }, false); }
    const p = planRise({ x: 0, y: 0, yaw: 0, roll, id, hard, scale: K, ground: () => 0 }), vit = { state: "getup", getupMs: p.ms }, still = {}, bones = ["hips", "head", ...["L", "R"].flatMap((s) => ["upperarm", "forearm", "hand", "thigh", "shin", "foot"].map((n) => `${n}_${s}`))]; let was = Object.fromEntries(bones.map((b) => [b, f.P[I[b]].clone()])); object.rotation.y = p.yaw;
    for (let ms = p.ms; ms > -2600; ms -= DT * 1000) {
      vit.stateMs = Math.max(0, ms); if (ms <= 0) vit.state = "ok"; const u = getupOf(vit), to = riseAt(p, u || 1), n = `${who} ${p.name} roll ${roll} hard ${hard} ${u ? `u ${u.toFixed(2)}` : `${-ms | 0} ms after`}`; object.position.set(to.x, 0, -to.y); step({ getupT: u, rise: p, ...(!u && { npcAction: "dust", dustT: -ms / 2600 }) }, true); doll = null;
      const now = Object.fromEntries(bones.map((b) => [b, f.P[I[b]].clone()])); if (was) for (const b of bones) most("moves cm a picture", now[b].distanceTo(was[b]) * 100, `${b} ${n}`); was = now; for (const b of bones) most("a turn that is no turn", Math.abs(B[b].quaternion.length() - 1), `${b} ${n}`); for (const [i, x] of f.m.bones.entries()) { const e = x.matrixWorld.elements; if (/_[LR]$|hips|spine|head/.test(x.name) && !/bend/.test(x.name)) most("a bone grows", Math.abs(Math.hypot(e[0], e[1], e[2]) - 1), `${x.name || i} ${n}`); } if (p.ms - ms < 900) continue;
      for (const s of ["L", "R"]) {
        const old = v.setFromMatrixPosition(B[`hand_${s}`].matrixWorld).clone(); if (old.y < 0.06 * K && u) most("a planted hand short of the ground cm", now[`hand_${s}`].distanceTo(old) * 100, `${s} ${n}`);
        most("knee under cm", (0.04 - now[`shin_${s}`].y) * 100, `${s} ${n}`); most("elbow under cm", (0.03 - now[`forearm_${s}`].y) * 100, `${s} ${n}`); most("ankle under cm", (0.05 - now[`foot_${s}`].y) * 100, `${s} ${n}`);
       
        for (const [b, lim] of [[`hand_${s}`, 0.064], [`foot_${s}`, 0.105]]) { if (b[0] === "f" && u) continue; /* (before, a foot turns over its ball: rise.test.mjs) */ const c = now[b], z = (still[b] ||= {}); if (c.y > lim * K) { z.p = null; continue; } if (!z.p || (z.last && Math.hypot(c.x - z.last.x, c.z - z.last.z) > 0.006)) z.p = c; else most(`slides cm ${b[0] === "h" ? "hand" : "foot"}`, Math.hypot(c.x - z.p.x, c.z - z.p.z) * 100, `${b} ${n}`); z.last = c; }
      }
    }
  }
}
for (const k in worst) console.log(k, worst[k][0] < 0.01 ? worst[k][0].toExponential(1) : worst[k][0].toFixed(2), worst[k][1]);
for (const [k, l] of Object.entries({ "moves cm a picture": 6.5 /* (6 before: the elbow now goes round to where a shoulder can hold it. Worst seen 6.32, one elbow at 1.9 m/s; 5.52 before. Agreed 29 Dec; not to be loosened further without asking) */, "knee under cm": 1, "elbow under cm": 2, "ankle under cm": 1, "a planted hand short of the ground cm": 1, "slides cm hand": 2, "a turn that is no turn": 1e-3, "a bone grows": 1e-3, "slides cm foot": 2 })) assert.ok(worst[k][0] <= l, `${k}: ${worst[k][0].toFixed(2)} > ${l} (${worst[k][1]})`);
