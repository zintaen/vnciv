// node web/js/ext/game/people/climb_body.test.mjs [who] [-v]: out of the water over an edge on the bodies one sees (follow.js), skin and clothes: nothing of them deeper than 1 cm in the wall or the ground behind it,
// a hand that carries stays where it is, no joint past its end (limits.js), nothing springs; men, women, a child, old people; low and high edges; level, with a coping, a slope. Without the files of the people
// (they are on the CDN) it is skipped. OUT=file: the bones of every picture.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Bone, BufferAttribute, BufferGeometry, Object3D, Skeleton, Vector3 } from "../../../vendor/three/three.module.js";
import { configure, loadChars } from "../chars.js";
import { npcLayer } from "../pose.js";
import { loadRise, riseAt } from "../rise.js";
import { placeAt, planClimb, riseFrom, standsOn } from "../climb.js";
import { getupOf } from "../social/combat.js";
import { dress } from "./figure.js";
import { Follow } from "./follow.js";
import { kept } from "./keep.js";
import { bend, joints, within } from "./limits.js";
import { loadBase } from "./street.js";

const at = (p) => new URL(`../../../../assets/game/${p}`, import.meta.url), file = (p) => new Response(readFileSync(at(p))), only = process.argv.slice(2).filter((x) => x !== "-v"), say = process.argv.includes("-v");
const WHO = [["m21", 1.084], ["b10", 0.8106], ["m78", 1.0265, 1.35], ["w72", 0.9942, 1.35], ["w24", 0.99], ["m40", 1.05], ["w45", 0.97]].filter(([n]) => (!only.length || only.includes(n)) && existsSync(at(`people/street-${n}.gz`)) && existsSync(at("chars/people-base.glb.gz")));
if (!WHO.length) { console.log("climb on bodies: no files of the people here: skipped"); process.exit(0); }
configure({ base: new URL("../../../../", import.meta.url).href, fetch: async (u) => new Response(readFileSync(new URL(u))) }); await loadChars(); await loadRise(file("people/rise.bin.gz"));
const m = JSON.parse(readFileSync(at("chars/chars.json"))), { D, M } = await loadBase(async (f) => file(`people/${f}`)), up = { hips: "root", spine: "hips", head: "spine" }, DT = 1 / 60, worst = {}, most = (k, x, n) => { if (!(worst[k]?.[0] >= x)) worst[k] = [x, n]; }, films = {};
for (const s of "LR") for (const [a, b] of [["upperarm", "spine"], ["forearm", `upperarm_${s}`], ["hand", `forearm_${s}`], ["thigh", "hips"], ["shin", `thigh_${s}`], ["foot", `shin_${s}`], ...["index", "middle", "ring", "pinky"].map((f) => [`${f}_1`, `hand_${s}`])]) up[`${a}_${s}`] = b;
for (const [who, K, slow = 1] of WHO) {
  const made = await kept(file(`people/street-${who}.gz`));
  for (const [over, land] of [[0.3, "flat"], [0.6, "flat"], [0.1, "slope"], [0.45, "coping"], [1.5, "flat"], [2.9, "coping"]].filter(([o]) => !process.env.OVER || +process.env.OVER === o)) {
    const B = {}, object = new Object3D(); for (const n of ["root", ...Object.keys(up)]) { const b = (B[n] = new Bone()); b.name = n; b.position.fromArray(m.bones_rest[n]).sub(new Vector3().fromArray(up[n] ? m.bones_rest[up[n]] : [0, 0, 0])); (B[up[n]] || object).add(b); } for (const n of Object.keys(up)) if (/_1_/.test(n)) B[n].quaternion.setFromAxisAngle(new Vector3(1, 0, 0), -0.5); /* (half closed, as the clip under it leaves them in the game) */ object.scale.setScalar(K); object.updateMatrixWorld(true);
    const skeleton = new Skeleton(Object.values(B)), g = new BufferGeometry(), P = []; skeleton.boneInverses.forEach((x) => x.scale(new Vector3(K, K, K))); for (let i = 0; i < 4000; i++) { const y = ((i % 40) / 40) * 0.236, a = i * 0.7; P.push(0.075 * Math.cos(a), 1.329 + y, 0.04 + 0.1 * Math.sin(a)); } g.setAttribute("position", new BufferAttribute(new Float32Array(P), 3));
    const layer = npcLayer({ object }, m.rig), ch = { object, mesh: { skeleton, geometry: g }, propObjs: new Map(), layer }, f = new Follow(ch, dress(D, M, made)), J = joints(object); ch.follow = f; let undo = {};
    const step = (living) => { for (const [b, q, y, p] of undo.undo || []) { b.quaternion.copy(q); if (y != null) b.position.y = y; if (p) b.position.copy(p); } undo = {}; layer.st.living = living; layer(undo, DT); object.updateMatrixWorld(true); f.frame(DT, 0, false); object.updateMatrixWorld(true); f.pose(); };
    const Z = 1, ground = (x) => (x < 0 ? Z - over - 3 : land === "coping" && x > 0.55 ? Z - 0.2 : land === "slope" ? Z + 0.1 * x : Z), p = planClimb({ x: 0, y: 0, z: Z, yaw: Math.PI / 2, from: Z - over * K - 1.25 * K, scale: K, slow, ground, ladder: over > 0.6 }), film = [], names = [...Object.keys(up)].filter((n) => !/_1_/.test(n)); let was = null, holds = {};
    const look = (n, t, at_) => { const old = was;
      const now = Object.fromEntries(names.map((b) => [b, new Vector3().setFromMatrixPosition(B[b].matrixWorld)])); film.push(names.map((b) => [now[b].x, now[b].y - Z, now[b].z].map((x) => +x.toFixed(3)))); if (was) for (const b of names) most("moves cm a picture", now[b].distanceTo(was[b]) * 100, `${b} ${n}`); was = now;
      within(J, [], (j, a, tw, x) => { if (j) most(`past an end: ${j.replace(/_[LR]$/, "")}`, a + tw, `${j} ${n} ${x?.map((v) => v.toFixed(0))}`); });
      if (process.env.DUMP && film.length % (+process.env.DUMP) === 0) console.log(n.slice(4), ["upperarm", "forearm", "hand", "thigh", "shin"].flatMap((b) => ["L", "R"].map((s) => `${b.slice(0, 5)}_${s} ${bend(B[`${b}_${s}`].quaternion, false, s === "L" ? 1 : -1).map((v) => v.toFixed(0))}`)).join("  "));
      if (film.length % (+process.env.EACH || 2)) return; const down = t === "climb" && old ? ["L", "R"].filter((s) => old[`hand_${s}`].distanceTo(now[`hand_${s}`]) < 3e-4 && now[`hand_${s}`].y > Z - 0.1 && now[`hand_${s}`].x > -0.1) : [], gap = { L: 9, R: 9 };
      const stand = over > 0.6 && t === "climb" ? standsOn(p, at_) : [], sole = { L: 9, R: 9 }, tips = { L: -9, R: -9 };
      for (const x of f.fig.meshes) { const g = x.geometry, A = g.attributes, X = f.m.skin(A.position.array, A.skinIndex.array, A.skinWeight.array, null, undefined, g.userData.fix || null), I = A.skinIndex, W = A.skinWeight; for (const s of down) if (x.userData.kind === "skin") for (let i = 0; i < X.length / 3; i++) if (I.getComponent(i, 0) === D.bone[`hand_${s}`] || /^(index|middle|ring|pinky|thumb)/.test(D.bones[I.getComponent(i, 0)][0]) && D.bones[I.getComponent(i, 0)][0].endsWith(s)) gap[s] = Math.min(gap[s], X[i * 3] < 0 ? 9 : X[i * 3 + 1] - ground(X[i * 3])); if (over > 0.6 && t === "climb") for (let i = 0; i < X.length; i += 3) { const y = X[i + 1] - Z, z = Math.abs(X[i + 2]), r = z < 0.33 && y < -0.28 ? 0.014 - Math.hypot(X[i] + 0.15, y - Math.round(y / 0.3) * 0.3) : -1, rail = y < -0.285 ? 0.022 - Math.hypot(X[i] + 0.15, z - 0.33) : -1, d = Math.max(r, rail); if (d > 0.002) { const j = i / 3; let q = 0; for (let k = 1; k < 4; k++) if (W.getComponent(j, k) > W.getComponent(j, q)) q = k; const part = D.bones[I.getComponent(j, q)][0].replace(/_[LR]$/, "").replace(/\d$/, ""); if (!/hand|index|middle|ring|pinky|thumb|foot|toes/.test(part)) most(`iron in it cm: ${part}`, d * 100, `${x.userData.name || x.userData.kind} at ${y.toFixed(2)} ${X[i + 2].toFixed(2)} ${n}`); } }
        // the drawn sole over the rung it stands on: where the shoe's underside crosses the rung's axis
        for (const s of stand) { const ix = g.index?.array, F = D.bone[`foot_${s}`], T = D.bone[`toes_${s}`], own = (i) => [F, T].includes(I.getComponent(i, 0)); for (let e = 0; e < (ix?.length || 0); e++) { const i = ix[e], j = ix[e - (e % 3) + ((e + 1) % 3)], a = X[i * 3] + 0.15, b = X[j * 3] + 0.15; if (a * b <= 0 && a !== b && own(i) && own(j)) { const y = X[i * 3 + 1] + (X[j * 3 + 1] - X[i * 3 + 1]) * (a / (a - b)); sole[s] = Math.min(sole[s], y); } } }
        for (const s of down) if (x.userData.kind === "skin") for (let i = 0; i < X.length / 3; i++) if (/^(index|middle|ring|pinky)_3/.test(D.bones[I.getComponent(i, 0)][0]) && D.bones[I.getComponent(i, 0)][0].endsWith(s)) tips[s] = Math.max(tips[s], X[i * 3 + 1] - ground(X[i * 3]));
        let deep = 0, i0 = -1; for (let i = 0; i < X.length; i += 3) { const d = X[i] < -0.0 ? -1 : Math.min(X[i], ground(X[i]) - X[i + 1]); if (d > deep) { deep = d; i0 = i / 3; } }
        if (i0 >= 0) { let k = 0; for (let j = 1; j < 4; j++) if (W.getComponent(i0, j) > W.getComponent(i0, k)) k = j; const part = D.bones[I.getComponent(i0, k)][0].replace(/_[LR]$/, "").replace(/\d$/, ""); most(`${t} in it cm: ${part}`, deep * 100, `${x.userData.kind} ${x.userData.name || ""} ${D.bones[I.getComponent(i0, k)][0]} at ${[0, 1].map((q) => (X[i0 * 3 + q] - q * Z).toFixed(2))} ${n}`); } }
      for (const s of stand) { const h = sole[s] - Z, up = h - Math.round((h - 0.014) / 0.3) * 0.3 - 0.014; if (process.env.SOLE) console.log("sole", s, (up * 100).toFixed(1), h.toFixed(2), n); most(up > 0 ? "a sole over its rung cm" : "a sole in its rung cm", Math.abs(up) * 100, `${s} ${n}`); }
      if (t === "climb" && over > 0.6 && at_ > p.slow && !stand.length && now.shin_R.x < 0) most("no foot on the ladder, no knee on the edge", 1, n);
      if (process.env.GAP) for (const s of down) console.log("tips", s, (tips[s] * 100).toFixed(1), "palm", (gap[s] * 100).toFixed(1), "wrist", now[`hand_${s}`].x.toFixed(2), (now[`hand_${s}`].y - Z).toFixed(3), n);
      if (land === "flat") for (const s of down) most("fingers of a hand that carries, over its palm cm", (tips[s] - Math.max(0, gap[s])) * 100, `${s} ${n}`);
      if (process.env.GAP) for (const s of down) console.log("gap", (gap[s] * 100).toFixed(1), s, n);
      for (const s of down) most("a hand that carries, over the ground cm", gap[s] * 100, `${s} ${n}`);
    };
    object.rotation.y = p.yaw; for (let t = 0; t < p.T; t += DT) { const a = placeAt(p, t); object.position.set(a.x, a.f, -a.y); step({ climb: { plan: p, t } }); look(`${who} ${land} ${over} t ${(t / slow).toFixed(2)}`, "climb", t); }
    const r = riseFrom(p), vit = { state: "getup", getupMs: r.ms }; object.rotation.y = r.yaw;
    for (let ms = r.ms; ms > -600; ms -= DT * 1000) { vit.stateMs = Math.max(0, ms); if (ms <= 0) vit.state = "ok"; const u = getupOf(vit), to = riseAt(r, u || 1); object.position.set(to.x, ground(to.x), -to.y); step({ getupT: u, rise: r }); look(`${who} ${land} ${over} rise ${((r.ms - ms) / 1000).toFixed(2)}`, "rise"); }
    films[`${who} ${land} ${over}`] = film; if (say) console.log(who, land, over, "stands at", object.position.x.toFixed(2)); assert.ok(object.position.x > 0.3, "stands on the ground behind the edge");
  }
}
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ names: [...Object.keys(up)].filter((n) => !/_1_/.test(n)), films })); for (const k of Object.keys(worst).sort()) if (worst[k][0] > 0.05) console.log(k, worst[k][0].toFixed(1), worst[k][1]);
const LIMIT = [[/^moves/, 11], [/^past/, 14] /* (as asked of the joints: the clamp of limits.js takes it back before it is drawn) */, [/^a hand/, 3.2], [/^a sole over/, 3], [/^a sole in/, 1.5], [/^no foot/, 0], [/^fingers/, 4], [/^iron/, 1.2], [/in it/, 1.05]];
for (const [k, [x, n]] of Object.entries(worst)) assert.ok(x <= LIMIT.find(([r]) => r.test(k))[1], `${k}: ${x.toFixed(1)} (${n})`);
