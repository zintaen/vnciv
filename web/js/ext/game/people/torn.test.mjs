// node torn.test.mjs [id…] [-v]: no cloth and no skin is drawn out between two limbs: in every movement of the street, on the saddle and behind, knocked down, no
// edge of a figure grows by more than a hand's breadth over what it is at rest (a shirt's side that hangs on the arm spans from hem to hand once the hands are on the bars).
// Who rides on a weak computer (quality "clean", only its light figures) is told in a run of its own, CLEAN=1, which this one starts: every rider, in every pose of a seat.
// Every person, from afar (both levels) and near by (all pieces). ALL=1: everybody; else six. OLD=1: the older whole figures too, only told.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Vector3 } from "../../../vendor/three/three.module.js";
import { character, configure, loadChar, loadChars, mount, rig, setCharQuality, vehicle } from "../chars.js";
import { loadCatalogManifest, loadCatalogVehicle } from "../vehicles_catalog.js";
import { npcLayer } from "../pose.js";
import { STREET } from "./faces.js";
import { CUTS } from "./cloth.js";
import { RIDERS } from "../drive/riders.js";
import { dress } from "./figure.js";
import { Follow } from "./follow.js";
import { kept } from "./keep.js";
import { loadBase } from "./street.js";
import { HOLDS, PACE, sitBehind } from "./pillion.js";

const at = (p) => new URL(`../../../../assets/game/${p}`, import.meta.url), file = async (p) => new Response(readFileSync(at(`people/${p}`)));
if (!existsSync(at("people/street-far0.gz")) || !existsSync(at("vehicles/veh-honda_sh.glb.gz"))) { console.log("torn: the people's files are not here (on the CDN): skipped"); process.exit(0); }
configure({ base: new URL("../../../../", import.meta.url).href, fetch: async (u) => new Response(readFileSync(new URL(u))) }); const CLEAN = !!process.env.CLEAN; setCharQuality(CLEAN ? "clean" : "real"); const L = await loadChars(); PACE.ms = 0;
await loadCatalogManifest(); await loadCatalogVehicle("honda_sh"); const bike = vehicle("honda_sh"), base = await loadBase(file);
const TIMES = 1.9, ROBE = (s) => s.wear.some((n) => n === "aodai" || CUTS[n]?.hem < -0.3);
/** m an edge may grow. Near by and to 70 m: a bent knee or a raised shoulder takes up to 15 cm in a long triangle (measured), a torn shirt 40 to 65. Few, big triangles beyond 70 m, and a robe or
 *  long skirt between two legs that run (one tube, drawn wide) take more: as measured on 30 December 2026, not to grow. */
const long = (s, level) => (level === "far 2" ? (ROBE(s) ? 0.75 : 0.42) : ROBE(s) ? 0.5 : 0.16);
/** The edge that grew most: [m, from, to] of those that are more than TIMES as long as at rest. X0, X: points at rest and now; J: triangles. */
export function drawn(X0, X, J) {
  let worst = [0]; const len = (Q, a, b) => Math.hypot(Q[a * 3] - Q[b * 3], Q[a * 3 + 1] - Q[b * 3 + 1], Q[a * 3 + 2] - Q[b * 3 + 2]);
  for (let t = 0; t < J.length; t += 3) for (let k = 0; k < 3; k++) { const a = J[t + k], b = J[t + ((k + 1) % 3)], l0 = len(X0, a, b), l = len(X, a, b); if (l - l0 > worst[0] && l > TIMES * l0) worst = [l - l0, a, b]; }
  return worst;
}
{ const X0 = [0, 0, 0, 0.05, 0, 0, 0, 0.05, 0], X = [0, 0, 0, 0.4, 0, 0, 0, 0.05, 0]; assert(drawn(X0, X, [0, 1, 2])[0] > 0.3 && drawn(X0, X0, [0, 1, 2])[0] === 0); }
const skinned = (mesh) => { const P = mesh.geometry.attributes.position, X = new Float32Array(P.count * 3), v = new Vector3(); mesh.skeleton.update(); for (let i = 0; i < P.count; i++) mesh.applyBoneTransform(i, v.fromBufferAttribute(P, i)).toArray(X, i * 3); return X; };
const plain = (g) => { const P = g.attributes.position, X = new Float32Array(P.count * 3); for (let i = 0; i < P.count; i++) for (let k = 0; k < 3; k++) X[i * 3 + k] = P.getComponent(i, k); return X; };
const CLIPS = Object.keys(L.m.clips).filter((n) => L.clips.has(n)), front = character("man", { lod: 1 }); mount(front, bike, "seat"); front.layer = npcLayer(front, rig()); Object.assign(front.layer.st, { pose: "seat", dt: 0.3, living: { vehKind: "scooter", vehSteer: 0, vehSpeed: 8 } }); front.update(0.3);
/** Every pose of c, one after another: its name each time. */
function* poses(c) {
  for (const n of CLIPS) for (const u of [0.05, 0.35, 0.7]) { c.layer = null; c.play(n, 0); if (c.name !== n) break; c.mixer.setTime(u * L.m.clips[n].duration); c.update(1 / 60); c.object.updateMatrixWorld(true); yield n; }
  for (const roll of [0, 1, 3]) { c.play("idle", 0); c.layer = npcLayer(c, rig()); Object.assign(c.layer.st, { dt: 1 / 60, living: { knockdown: true, ragdollRoll: roll } }); for (let i = 0; i < 90; i++) c.update(1 / 60); c.object.updateMatrixWorld(true); yield `lies ${roll}`; }
  for (const steer of [-0.4, 0, 0.4]) for (const v of [0, 8]) { mount(c, bike, "seat"); c.layer = npcLayer(c, rig()); Object.assign(c.layer.st, { pose: "seat", dt: 0.3, living: { footDown: !v, vehKind: "scooter", vehSteer: steer, vehSpeed: v } }); for (let i = 0; i < 3; i++) c.update(0.3); bike.object.updateMatrixWorld(true); yield `rides, bars at ${steer}${v ? "" : ", stands"}`; }
  for (const hold of Object.keys(HOLDS)) { mount(c, bike, "seat2"); const l = sitBehind(c, bike, front, { id: 11, hold }); for (let i = 0; i < 4; i++) { Object.assign(l.st, { dt: 0.3, bank: 0, brake: 0 }); c.update(0.3); } bike.object.updateMatrixWorld(true); yield `behind, ${hold}`; }
}
const only = process.argv.slice(2).filter((a) => a !== "-v"), FEW = ["m29", "w34", "m55", "w26", "m27", "w31"], bad = [], told = [], say = (s, level, [x, a, b], pose) => { const t = `${s.id} ${s.as[0]} ${level} ${(x * 100).toFixed(1)} cm ${pose} (${a}-${b})`; told.push([x, t]); if (x > long(s, level) && !level.startsWith("old")) bad.push(t); };
let n = 0;
/** Triangles that hang between a forearm or hand and the trunk or legs, in the mesh itself (each corner on the bone that bears most of it): a sleeve that is one web with the shirt's side. */
const main = (m) => { const { skinIndex: B, skinWeight: W } = m.geometry.attributes, of = []; for (let i = 0; i < B.count; i++) { let k = 0; for (let j = 1; j < 4; j++) if (W.getComponent(i, j) > W.getComponent(i, k)) k = j; of.push(m.skeleton.bones[B.getComponent(i, k)].name); } return of; };
const webs = (m) => { const of = main(m); let n = 0; const J = m.geometry.index.array; for (let t = 0; t < J.length; t += 3) { const q = [of[J[t]], of[J[t + 1]], of[J[t + 2]]]; n += q.some((x) => /^(forearm|hand)/.test(x)) && q.some((x) => /^(spine|hips|thigh)/.test(x)); } return n; };
if (CLEAN) for (const [id] of [...RIDERS, ["child"]]) { // (live.js syncHeroTraffic asks for just this figure)
  const s = STREET.find((s) => s.as.includes(id)), c = character(id, { lod: 1, rode: true, hat: null }), worst = [[0], ""]; let rest = null, of = null; n++;
  for (const p of poses(c)) { if (!/^(rides|behind|lies)/.test(p)) continue; const g = c.mesh.geometry; if (g !== of) { of = g; rest = null; } const w = drawn(rest ??= plain(g), skinned(c.mesh), g.index.array); if (w[0] > worst[0][0]) worst.splice(0, 2, w, p); }
  say({ ...s, as: [id] }, "rides, weak computer", ...worst); const web = webs(c.mesh); { const g = c.mesh.geometry, P = g.attributes.position, sk = c.mesh.skeleton, D = sk.bones.findIndex((b) => b.name === "forearm_L"), O = sk.boneInverses[D].clone().invert().elements, J = g.index.array, of = main(c.mesh), far = (v) => /arm|hand/.test(of[v]) && Math.abs(P.getY(v) - O[13]) > 0.05; let over = 0; if (/tee|shorts/.test(s.wear.join())) for (let t = 0; t < J.length; t++) { const a = J[t], b = J[t % 3 === 2 ? t - 2 : t + 1]; over += far(a) && far(b) && (P.getY(a) > O[13]) !== (P.getY(b) > O[13]); } if (over) bad.push(`${id} rides, weak computer: ${over} edges run past the elbow of a bare arm (a cone from sleeve to wrist)`); }
  if (web > 2) bad.push(`${id} rides, weak computer: ${web} triangles hang between forearm and trunk`);
  for (const kind of ["underbone", "scooter", "bicycle"]) { // (the light level's own bikes: the palm on the grip, moving or with a foot down)
    const b = vehicle(kind), A = b.object.userData.anchors; for (const footDown of [false, true]) { mount(c, b, "seat"); c.layer = npcLayer(c, rig()); Object.assign(c.layer.st, { pose: "seat", dt: 0.3, living: { footDown, vehKind: kind, vehSteer: 0, vehSpeed: footDown ? 0 : 5, pedalPhase: kind === "bicycle" && !footDown ? 1 : null } }); for (let i = 0; i < 4; i++) c.update(0.3); b.object.updateMatrixWorld(true);
      for (const s of ["l", "r"]) { const palm = c.mesh.skeleton.bones.find((x) => x.name === `hand_${s.toUpperCase()}`).localToWorld(new Vector3(0, -(rig().grip ?? 0.075), 0)), off = A.grip_l ? palm.distanceTo(b.object.localToWorld(new Vector3(...A[`grip_${s}`]))) : Infinity; if (off > 0.03) bad.push(`${id} on ${kind}${footDown ? ", foot down" : ""}: palm ${s} ${(off * 100).toFixed(1)} cm from the grip`); } }
  }
  c.dispose();
}
else for (const s of STREET) {
  const id = s.as[0]; if (only.length ? !only.includes(s.id) && !only.includes(id) : !process.env.ALL && !FEW.includes(s.id)) continue; n++; await loadChar(id);
  for (const level of [1, 2, ...(process.env.OLD ? [0] : [])]) {
    const c = character(id, { lod: level, hat: null }), worst = [[0], ""]; let rest = null, of = null; if (!c) continue;
    for (const p of poses(c)) { const g = c.mesh.geometry; if (g !== of) { of = g; rest = null; } const w = drawn(rest ??= plain(g), skinned(c.mesh), g.index.array); if (w[0] > worst[0][0]) worst.splice(0, 2, w, p); }
    say(s, level ? `far ${level}` : "old near", worst[0], worst[1]); c.dispose();
  }
  const f = `street-${s.id}.gz`; if (!existsSync(at(`people/${f}`))) continue;
  const m = await kept(await file(f)), full = character(id, { hat: null }), w = new Follow(full, dress(base.D, base.M, m)), worst = new Map();
  for (const p of poses(full)) { for (let i = 0; i < 12; i++) { w.frame(1 / 60, 0, false); w.pose(); } for (const [kind, name, g] of m.parts) { if (kind === "lash" || kind === "eye") continue; const A = g.attributes, X = w.m.skin(A.position.array, A.skinIndex.array, A.skinWeight.array, null, undefined, null), q = drawn(A.position.array, X, (g.userData.far || g).index.array), k = name || kind; if (q[0] > (worst.get(k)?.[0][0] ?? 0)) worst.set(k, [q, p]); } }
  const top = [...worst].sort((x, y) => y[1][0][0] - x[1][0][0])[0]; if (top) say(s, `near ${top[0]}`, ...top[1]); w.dispose(); full.dispose();
}
told.sort((x, y) => y[0] - x[0]); for (const [, x] of process.argv.includes("-v") || process.env.ALL ? told : told.slice(0, 5)) console.log(x);
console.log(`${n} persons, ${CLIPS.length} movements, the longest edge grown by ${(told[0]?.[0] * 100).toFixed(1)} cm`); assert.deepEqual(bad, [], "cloth or skin drawn out between two limbs"); console.log("torn: ok");
if (!CLEAN) { const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, CLEAN: "1" }, encoding: "utf8" }); process.stdout.write(r.stdout); assert.equal(r.status, 0, r.stderr.slice(0, 3000)); }
