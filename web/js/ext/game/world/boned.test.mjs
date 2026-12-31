// node web/js/ext/game/world/boned.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Matrix4, PerspectiveCamera, Scene, Vector3 } from "../../../vendor/three/three.module.js";
import { GLTFLoader } from "../../../vendor/three/addons/loaders/GLTFLoader.js";
import { bonedAnimals, heeded, motionOf, needOf, twin, Player } from "./boned.js";
import { configure } from "../assets.js";
import { strollOf } from "../logic.js";
import { strikeBeast, stepBeast } from "./beast.js";

const load = (f) => { const b = gunzipSync(readFileSync(new URL(`../../../../assets/game/animals/${f}.glb.gz`, import.meta.url))), l = new GLTFLoader(); l.register(() => ({ name: "EXT_texture_webp", loadTexture: () => Promise.resolve(null) })); return l.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), ""); };
const kit = JSON.parse(readFileSync(new URL("../../../../assets/game/kit.json", import.meta.url))).assets, four = await load("four"), X = four.scene.children[0].userData, len = Object.fromEntries(four.animations.map((c) => [c.name, c.duration]));
const walk = [8, 3, 0.7], rest = { slot: "dog", ph: 0.2 }, busy = { slot: "dog", ph: 0.7 };

assert.deepEqual(motionOf(busy, 0, X.speed.walk, walk, X, len), ["walk", null, 1], "at the clip's own speed");
assert.equal(motionOf(busy, 0, 5.5, walk, X, len)[0], "run");
assert.equal(motionOf({ ...busy, limp: 9 }, 0, 0.6, walk, X, len)[0], "limp");
{ // a rest: sits, lies, sleeps, gets up, and stands again before it goes
  const S = strollOf(rest), seen = []; for (let t = 0; t < 64; t += 0.1) { const k = motionOf(rest, t - rest.ph * S[0], 0, S, X, len)[0]; if (k !== seen.at(-1)) seen.push(k); }
  assert.deepEqual(seen, ["idle", "sit", "idle", "rise", "lie", "rise", "sleep", "rise", "idle"]);
  const all = new Set(); for (let t = 0; t < 400; t += 0.5) all.add(motionOf(busy, t, 0, strollOf(busy), X, len)[0]); for (const k of ["idle", "sit", "sniff", "scratch", "bark", "pant"]) assert.ok(all.has(k), k);
}
{ // its needs: as often as in life, the leg only at a post, nobody near, and done before it goes on
  const n = { pee: 0, pee_squat: 0, poo: 0, scrape: 0 }, N = 400000; for (let i = 0; i < N; i++) { const o = { ph: (i % 977) * 0.0123 }, post = i % 2 ? [0, 0, 0.2] : null, k = needOf(o, i, post, true, len); if (k) n[k]++; if (k === "pee") assert.ok(post); assert.equal(needOf(o, i, post, false, len), null); }
  const min = (N * 8) / 60; assert.ok(n.poo / min > 0.015 && n.poo / min < 0.035, `poo ${n.poo / min}`); assert.ok((n.pee + n.pee_squat) / min > 0.08 && (n.pee + n.pee_squat) / min < 0.3, `pee ${(n.pee + n.pee_squat) / min}`); assert.ok(n.scrape > 0.2 * n.poo && n.scrape < 0.45 * n.poo);
  assert.equal(needOf({ ph: 1 }, 1, null, true, { idle: 1 }), null);
  for (const k of ["pee", "pee_squat", "poo", "scrape"]) { const seen = []; for (let t = 0; t < 5; t += 0.02) { const [m, at] = motionOf({ ...busy, need: k }, t + 80 - busy.ph * 8, 0, walk, X, len); if (m !== seen.at(-1)) seen.push(m); if (m === k) assert.ok(at >= 0 && at < len[k]); } assert.deepEqual(seen, ["sniff", k, "idle"]); }
}
{ // no need near what is held in respect, nor near food; in the open street it may
  const near = (n) => ({ kitNear: (x, y, r, re) => re.test(n) && Math.hypot(x, y) < r });
  for (const n of ["ban_tho_ong_dia", "shrine_small", "royal_tomb", "martyrs_cemetery", "dk_flag", "flag_red", "stall_bun", "pho_stall", "ganh_hang_rong", "vendor_ganh_fruit"]) { assert.ok(heeded(2, 2, near(n)), n); assert.ok(!heeded(5, 2, near(n)), `${n} far off`); }
  for (const n of ["pole_power", "pot_plant", "trash_bin", "tree_bang"]) assert.ok(!heeded(1, 1, near(n)), n);
  assert.ok(heeded(0, 0, { keptAt: (x) => x > 3 }) && !heeded(-3, 0, { keptAt: (x) => x > 3 })); assert.ok(heeded(0, 0, { far: { cover: (x) => (x > 3 ? "cemetery" : "grass") } })); assert.ok(heeded(0, 0, { heed: [[3, 0]] })); assert.ok(!heeded(0, 0, {}));
  const occ = (k) => ({ sp: { occ: { near: (x, y, r, only) => (only(k) ? [[0, 0, 1, k]] : []) } } }); assert.ok(heeded(0, 0, occ("statue"))); assert.ok(!heeded(0, 0, occ("street")));
}
{ // thrown: it lies, and is up when the game lets it go
  const o = { ...busy, ...strikeBeast({ h: 0 }, 9, 0, 1) }; assert.ok(o.fall); const q = [0, 0], names = []; let last = 0;
  for (;;) { const on = stepBeast(o.fall, q, 1 / 60, () => true); const [k, at] = motionOf(o, 0, 0, walk, X, len); if (k !== names.at(-1)) names.push(k); if (!on) break; last = at; }
  assert.deepEqual(names, ["struck", "rise"]); assert.ok(last > len.rise - 0.1, "on its feet");
}
{ // who grazes: eats, lies down to chew the cud, and is up again before it goes; in short stops it eats
  const cow = await load("cattle"), Y = cow.scene.children[0].userData, long = Object.fromEntries(cow.animations.map((c) => [c.name, c.duration])), o = { slot: "buffalo", ph: 0.2 }, S = strollOf(o), seen = [];
  for (let t = 0; t < S[0] - S[1]; t += 0.1) { const k = motionOf(o, t + (1 - o.ph) * S[0], 0, S, Y, long)[0]; if (k !== seen.at(-1)) seen.push(k); }
  assert.deepEqual(seen, ["graze", "idle", "rise", "lie", "ruminate", "rise", "idle"]);
  for (let t = 20; t < S[0] - S[1]; t += 0.05) { const [k, at] = motionOf(o, t + (1 - o.ph) * S[0], 0, S, Y, long); if (k === "rise") assert.ok(at >= 1.1, "it does not roll onto its side first"); }
}
for (const [name, a] of Object.entries(kit)) { // every boned model of the kit: nothing of it goes into the ground, whatever follows on whatever
  if (!a.rig) continue;
  const m = await load(a.rig.replace(/^animals\/|\.glb\.gz$/g, "")), u = m.scene.children[0].userData, Q = u.moves ? await load(u.moves) : four, own = new Set(Q.animations.map((c) => c.name)), big = u.kg > 25 ? 0.03 : 0.015, up = Q.animations.find((c) => c.name === "rise").duration, p = new Player(twin(m.scene), Q.animations, Q.scene.children[0].userData.loop), v = new Vector3(), meshes = []; p.object.traverse((o) => o.isSkinnedMesh && meshes.push(o));
  assert.notEqual(meshes[0].skeleton.bones[0], m.scene.getObjectByProperty("isSkinnedMesh", true).skeleton.bones[0], "bones of its own");
  const low = () => { p.object.updateMatrixWorld(true); let y = 9; for (const o of meshes) for (let i = 0; i < o.geometry.attributes.position.count; i += 5) y = Math.min(y, o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld).y); return y; };
  let worst = 0, at = "";
  for (const k of ["idle", "walk", "trot", "run", "trot", "graze", "idle", "sit", "lie", "ruminate", "lie", "sleep", "rise", "idle", "sit", "scratch", "sit", "idle", "sniff", "idle", "bark", "idle", "pant", "idle", "swish", "idle", "wallow", "lie", "rear", "idle", "pee", "idle", "pee_squat", "poo", "idle", "scrape", "idle", "struck", "rise", "limp", "idle", "sleep", "run"].filter((k) => own.has(k))) {
    for (let t = 0; t < (k === "rise" ? up : /^(pee|poo|scrape)/.test(k) ? 2.4 : 1.2); t += 1 / 30) { p.play(k, k === "rise" ? t : null, 1, 1 / 30); const y = low(); if (y < worst) { worst = y; at = `${k} ${t.toFixed(2)} s`; } }
  }
  console.log(name, "lowest", (worst * 1000).toFixed(1), "mm in", at);
  assert.ok(worst > -big, `${name}: ${worst} m in ${at}`);
}
{ // who is out of the picture is not posed and not drawn; back in it, it is
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 500), scene = new Scene(), was = globalThis.fetch; camera.position.y = 1.7; camera.updateMatrixWorld(); // (it looks along -z)
  configure({ base: "http://x/" });
  globalThis.fetch = async (f) => ({ ok: true, status: 200, arrayBuffer: async () => String(f) });
  const B = bonedAnimals({ camera, scene, keep() {} }, (f) => load(/animals\/(\w+)\.glb/.exec(f)[1])), o = { slot: "dog", ph: 0.3 }, rig = "animals/dog_yellow.glb.gz", at = (z) => { const r = B.draw(o, rig, new Matrix4().makeTranslation(0, 0, z), 1, 1, walk, 1 / 30); B.end(); return r; };
  for (let i = 0; i < 200 && !at(-10); i++) await new Promise((r) => setTimeout(r, 20));
  const dog = scene.children[0]; assert.ok(dog?.visible, "ahead: drawn"); const play = Player.prototype.play; let n = 0; Player.prototype.play = function (...a) { n++; return play.apply(this, a); };
  assert.ok(at(12)); assert.equal(n, 0, "behind: no bone moves"); assert.equal(dog.visible, false); assert.ok(at(2), "its shadow may reach into the picture"); assert.equal(n, 1); assert.ok(at(-10)); assert.ok(dog.visible); assert.equal(n, 2);
  const low = (z) => { scene.userData.sun = { dir: new Vector3(0, Math.sin(0.17), z * Math.cos(0.17)) }; n = 0; at(12); return n; }; assert.equal(low(1), 1, "a low sun behind the camera: its shade falls into the picture"); assert.equal(low(-1), 0, "the sun ahead: its shade falls away");
  Player.prototype.play = play; globalThis.fetch = was;
}
console.log("boned ok");
