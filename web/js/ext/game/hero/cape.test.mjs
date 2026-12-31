// node web/js/ext/game/hero/cape.test.mjs [-v]: the flag lies over both shoulders and no arm comes through it: both costumes, six bodies, standing, walking, running and every pose of the
// hero from one into the next, at 60, 30 or 15 pictures a second (ALL=1: each body at all three). Counted: points of skin, sleeve and bracer with the drawn cloth between them and the bone they lie round.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Bone, Box3, BufferAttribute, BufferGeometry, Object3D, Scene, Skeleton, Vector3 } from "../../../vendor/three/three.module.js";
import { configure, loadChars } from "../chars.js";
import { dress } from "../people/figure.js";
import { Follow } from "../people/follow.js";
import { kept } from "../people/keep.js";
import { loadBase } from "../people/street.js";
import { WIDE, createCape, roomOf } from "./cape.js";
import { createPose } from "./pose.js";
{ const H = [{ a: [0, 0], t: [1, 0], n: [0, 1], c: 5, hw: 2, wall: { t: 0.2 }, R: { t0: 2, t1: 8, z0: 0, z1: 3, depth: 3 } }], d = (...p) => roomOf(H, ...p)?.map((w) => +w.d.toFixed(2)) ?? null; // (a hole in the wall y = 0, 4 m wide, a room 6 by 3 m behind it)
  assert.deepEqual([d(5, -2, 0), d(3, -1, 0), d(5, 0.5, 0)], [[1, 3, 3], [2, 1, 5, 0.8], [3.5, 3, 3]], "the room's sides, and beside the opening its wall"); assert.deepEqual([d(3, 0.5, 0), d(5, -1, 5), d(9, -1, 0), roomOf(undefined, 5, -1, 0)], [null, null, null, null], "no room there"); }

const at = (p) => new URL(`../../../../assets/game/${p}`, import.meta.url), file = async (p) => new Response(readFileSync(at(p))), V = process.argv.includes("-v");
if (!existsSync(at("people/pl-m0-hero.gz"))) { console.log("cape: (files not on this machine)"); process.exit(0); }
configure({ base: new URL("../../../../", import.meta.url).href, fetch: async (u) => new Response(readFileSync(new URL(u))) }); await loadChars();
const rest = JSON.parse(readFileSync(at("chars/chars.json"))).bones_rest, { D, M } = await loadBase((f) => file(`people/${f}`)), K = 1.084, up = { hips: "root", spine: "hips", head: "spine" }; for (const s of "LR") for (const [a, b] of [["upperarm", "spine"], ["forearm", `upperarm_${s}`], ["hand", `forearm_${s}`], ["thigh", "hips"], ["shin", `thigh_${s}`], ["foot", `shin_${s}`], ["index_1", `hand_${s}`]]) up[`${a}_${s}`] = b;
/** The older rig with the costumed body on it, as in the game. */
function person(made) {
  const B = {}, object = new Object3D(); for (const n of ["root", ...Object.keys(up)]) { const b = (B[n] = new Bone()); b.name = n; b.position.fromArray(rest[n]).sub(new Vector3().fromArray(up[n] ? rest[up[n]] : [0, 0, 0])); (B[up[n]] || object).add(b); } object.scale.setScalar(K); object.updateMatrixWorld(true);
  const skeleton = new Skeleton(Object.values(B)), g = new BufferGeometry(), P = []; skeleton.boneInverses.forEach((x) => x.scale(new Vector3(K, K, K))); for (let i = 0; i < 4000; i++) { const y = ((i % 40) / 40) * 0.236, a = i * 0.7; P.push(0.075 * Math.cos(a), 1.329 + y, 0.04 + 0.1 * Math.sin(a)); } g.setAttribute("position", new BufferAttribute(new Float32Array(P), 3));
  const ch = { object, mesh: { skeleton, geometry: g }, propObjs: new Map(), layer: { s: {} } }; ch.follow = new Follow(ch, dress(D, M, made, { over: {}, gold: null })); return { ch, B };
}
const isArm = (n) => /^(upperarm|forearm|elbow|hand|shoulder|index|middle|ring|pinky|thumb)/.test(n || ""), e1 = [0, 0, 0];
/** Does the segment p → q cross a triangle of the drawn cloth? Boxes of 3 × 3 squares first. */
function sheet(geo) {
  const P = geo.attributes.position.array, I = geo.index.array, cells = []; for (let t = 0; t < I.length; t += 6) { const c = [9, 9, 9, -9, -9, -9]; for (let k = 0; k < 6; k++) for (let a = 0; a < 3; a++) { const v = P[I[t + k] * 3 + a]; c[a] = Math.min(c[a], v); c[a + 3] = Math.max(c[a + 3], v); } cells.push([c, t]); }
  const all = cells.reduce((b, [c]) => b.map((v, a) => (a < 3 ? Math.min(v, c[a]) : Math.max(v, c[a]))), [9, 9, 9, -9, -9, -9]), miss = (c, p, q) => { for (let a = 0; a < 3; a++) if (Math.max(p[a], q[a]) < c[a] || Math.min(p[a], q[a]) > c[a + 3]) return true; return false; };
  assert.ok(all.every(Number.isFinite) && P.every(Number.isFinite) && all[0] < all[3], "the cloth is no cloth");
  // (sixteen squares of the cloth at a time: most lines pass far from most of it)
  const lots = []; for (let i = 0; i < cells.length; i += 16) { const l = cells.slice(i, i + 16); lots.push([l.reduce((b, [c]) => b.map((v, a) => (a < 3 ? Math.min(v, c[a]) : Math.max(v, c[a]))), [9, 9, 9, -9, -9, -9]), l]); }
  const cross = (p, q) => {
    if (miss(all, p, q)) return false; const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    for (const [box, l] of lots) if (!miss(box, p, q)) for (const [c, t0] of l) { if (miss(c, p, q)) continue; for (let t = t0; t < t0 + 6; t += 3) { const [a, b, g] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3], ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[g] - P[a], vy = P[g + 1] - P[a + 1], vz = P[g + 2] - P[a + 2], hx = d[1] * vz - d[2] * vy, hy = d[2] * vx - d[0] * vz, hz = d[0] * vy - d[1] * vx, det = ux * hx + uy * hy + uz * hz; if (Math.abs(det) < 1e-12) continue; e1[0] = p[0] - P[a]; e1[1] = p[1] - P[a + 1]; e1[2] = p[2] - P[a + 2]; const u = (e1[0] * hx + e1[1] * hy + e1[2] * hz) / det; if (u < 0 || u > 1) continue; const wx = e1[1] * uz - e1[2] * uy, wy = e1[2] * ux - e1[0] * uz, wz = e1[0] * uy - e1[1] * ux, v = (d[0] * wx + d[1] * wy + d[2] * wz) / det; if (v < 0 || u + v > 1) continue; const s = (vx * wx + vy * wy + vz * wz) / det; if (s >= 0 && s <= 1) return t + 1; } }
    return false;
  };
  cross.far = (p) => p.some((v, a) => v < all[a] - 0.3 || v > all[a + 3] + 0.3); // (no arm is that thick: nothing from its middle to p can meet the cloth)
  return cross;
}
/** The edges of the hat's cone (without the chin cord: what lies lower than its brim). */
function hatEdges(geo) {
  const g = geo.attributes, p = g.position, ix = geo.index.array, b = new Box3().setFromBufferAttribute(p), m = b.getCenter(new Vector3()), R = (b.max.x - b.min.x) / 2, rim = []; for (let i = 0; i < p.count; i++) if (Math.hypot(p.getX(i) - m.x, p.getZ(i) - m.z) > 0.93 * R) rim.push(p.getY(i));
  const low = rim.reduce((a, y) => a + y, 0) / rim.length - 0.03, seen = new Map(); for (let t = 0; t < ix.length; t += 3) { const v = [ix[t], ix[t + 1], ix[t + 2]]; if (v.every((i) => p.getY(i) > low)) v.forEach((a, k) => { const c = v[(k + 1) % 3]; seen.set(Math.min(a, c) * 1e6 + Math.max(a, c), [a, c]); }); }
  assert.ok(seen.size > 100, "the hat has no cone"); return { g, p, fix: geo.userData.fix || null, edges: [...seen.values()] };
}
// [pose, s, how fast it takes it, along his way m/s, leaning rad, what lies under it]
const PLAY = [["stand", 1.5, 0, 0], ["walk", 2, 0, 1.4], ["run", 2.5, 0, 5], ["stand", 0.6, 0, 0], ["punchUp", 0.8, 0.14, 0], ["punch", 0.5, 0.045, 0], ["punchUp", 0.4, 0.14, 0], ["punch", 0.4, 0.045, 0], ["stand", 2.5, 0.14, 0], ["kickUp", 0.5, 0.14, 0], ["kick", 0.5, 0.045, 0], ["hover", 1.2, 0.14, 0, 0.05], ["punchUp", 0.5, 0.14, 0, 0.05, "hover"], ["punch", 0.4, 0.045, 3, 0.05, "hover"], ["glide", 2, 0.14, 14, 1.07], ["boost", 2, 0.14, 40, 1.38], ["brake", 0.8, 0.14, 8, -0.2], ["glide", 1, 0.14, 14, 1.07], ["hover", 0.8, 0.14, 1, 0.1], ["rise", 0.8, 0.14, 1, 0], ["sink", 0.8, 0.14, 1, 0], ["dive", 0.7, 0.14, 30, 0.2], ["land", 0.7, 0.05, 0], ["stand", 3, 0.14, 0], ["hover", 0.8, 0.14, 0, 0.05], ["plunge", 1.2, 0.14, 0, 0.05], ["land", 0.7, 0.05, 0], ["hover", 1.2, 0.14, 0], ["start", 1.2, 0.14, 0]]; // (start: from standing in the air into fast level flight, speed and leaning as the game gives them; plunge: 22 m/s straight down)
/** How wide the star stands from the tip of one arm to the other, of its width on the flat flag (between two folds of a gathered cloth it is less). */
const starWide = ({ p, C, R }) => { const j = Math.round(0.407 * (R - 1)), h = Math.round(0.19 * (C - 1)), a = (j * C + (C >> 1) - h) * 3; return Math.hypot(...[0, 1, 2].map((c) => p[a + c] - p[a + h * 6 + c])) / ((2 * h * WIDE) / (C - 1)); };
const W = { scene: new Scene(), surface: () => 0, block: { wall: () => null } }, bad = []; let ms = 0, pics = 0;
// (all six: in two processes, a part of them each, for a machine that is busy)
const HALF = { a: ["m0", "m1"], b: ["m2", "f0", "f1", "f2"] }, half = process.env.CAPE_HALF;
if (!half && !process.env.ALL && process.argv.length < 3) { const { execFile } = await import("node:child_process"), out = await Promise.all(["a", "b"].map((h) => new Promise((ok) => execFile(process.execPath, [new URL(import.meta.url).pathname], { env: { ...process.env, CAPE_HALF: h } }, (e, o, err) => ok([e, o + err]))))); for (const [, t] of out) console.log(t.trim()); process.exit(out.some(([e]) => e) ? 1 : 0); }
const only = process.argv.find((a) => /^[mf]\d$/.test(a)), pace = +process.argv.find((a) => /^\d+$/.test(a));
for (const id of ["m0", "m1", "m2", "f0", "f1", "f2"]) for (const fps of [60, 30, 15]) {
  if (half && !HALF[half].includes(id)) continue;
  if (only || pace ? (only && id !== only) || (pace && fps !== pace) : !process.env.ALL && fps !== [60, 30, 15][(+id[1] + (id[0] === "f" ? 1 : 0)) % 3 | 0]) continue;
  const { ch, B } = person(await kept(await file(`people/pl-${id}-hero.gz`))), fol = ch.follow, me = new Object3D(), pose = createPose(ch.object), cape = createCape(W), S = { me, px: 0, py: 0 }, dt = 1 / fps, most = {}, far = {}; me.add(ch.object); W.scene.add(me);
  const parts = fol.fig.meshes.filter((m) => m.isSkinnedMesh && m.geometry.attributes.skinIndex && !/hair|head|eye/.test(m.userData.kind)).map((m) => { const g = m.geometry, J = g.attributes.skinIndex, w = g.attributes.skinWeight, P = g.attributes.position, ix = []; for (let i = 0; i < P.count; i += 2) { let a = 0; for (let j = 0; j < 4; j++) if (isArm(D.bones[J.getComponent(i, j)]?.[0])) a += w.getComponent(i, j); if (a > 0.6) ix.push(i); } return { p: P.array, ji: J.array, jw: w.array, fix: g.userData.fix || null, ix }; }).filter((x) => x.ix.length);
  const hatMesh = fol.fig.meshes.find((m) => m.userData.name === "hat"), hat = hatMesh && hatEdges(hatMesh.geometry); // (its cone, edge by edge: none of them goes through the cloth)
  let down = 0, v = 0, lean = 0, z = 0, alt = 0; const wide = {}; let rose = -9;
  for (const [name, s, tau, speed, tilt = 0, under = null] of PLAY) for (let i = 0; i < Math.round(s * fps); i++) {
    const own = name === "stand" || name === "walk" || name === "run", ease = 1 - Math.exp(-dt / 0.15); v += (speed - v) * (own ? 1 - Math.exp(-dt / 0.3) : ease); lean += (tilt - lean) * ease; if (name === "start") { const t = (i + 1) * dt; v = 14.7 * (1 - Math.exp(-t / 0.3)); lean = 1.07 * (1 - Math.exp(-((t / 0.62) ** 1.7))); } alt += ((tilt || name === "start" ? 3 : 0) - alt) * ease; z += v * dt;
    for (const b of Object.values(B)) b.rotation.set(0, 0, 0); B.hips.position.fromArray(rest.hips).sub(new Vector3().fromArray(rest.root)); pose.to(own ? null : name === "plunge" ? "hover" : name === "start" ? "glide" : name, tau || 0.14, own ? null : under); pose.step(dt); pose.apply(() => {}); me.position.set(0, alt, z); me.rotation.x = lean; S.py = -z; ch.fist = [1, 1]; fol.frame(dt, own ? v : 0, own && !pose.shown);
    down += ((name === "plunge" ? 22 : 0) - down) * (name === "land" ? 1 : ease); const vel = [0, -v, -down]; const t = performance.now(); cape.step(S, ch, dt, vel); ms += performance.now() - t; pics++; const hem = fol.m.panels; if (hem && !hem.still) { hem.still = true; hem.step = hem.draw = () => {}; } // (her long panels hang still once the depth of her back is taken: a quarter of a woman's time, and nothing here looks at them)
   
    if (name === "stand" && !tau && i === Math.round(fps * 1.4)) { // over both shoulders, held in front of them, up at the neck; the star of the flag at least 0.45 as wide as on the flat flag (the cape of 24 December: 0.46 to 0.51)
      const p = cape.cloth.p, V = (k) => [p[k * 3], p[k * 3 + 1], p[k * 3 + 2]], j = (n) => fol.P[fol.I[n]].clone().sub(me.position).toArray(), n = cape.cloth.C, up = (k, q) => V(k)[1] - j(`upperarm_${q}`)[1];
      if (!(V(0)[2] > j("upperarm_R")[2] + 0.03 && V(n - 1)[2] > j("upperarm_L")[2] + 0.03 && Math.abs(V(0)[0]) > 0.07 && Math.abs(V(n - 1)[0]) > 0.07 && Math.min(up(4, "R"), up(n - 5, "L")) > 0.05 && V(n >> 1)[1] > j("upperarm_L")[1] + 0.06)) bad.push(`${id} at ${fps}: not over the shoulders ${[V(0), V(5), V(13), V(n - 1)].map((v) => v.map((x) => x.toFixed(2)))} joints ${j("upperarm_L").map((x) => x.toFixed(2))}`);
      const cut = sheet(cape.mesh.geometry), top = j("neck"), low = j("spine2"), O = me.position; let through = 0; for (const m of fol.fig.meshes) { if (!m.isSkinnedMesh || !/wear|over/.test(m.userData.kind) || m.userData.name === "hat") continue; const g = m.geometry, X = fol.m.skin.call({ W: fol.W, P: fol.P, __proto__: fol.m }, g.attributes.position.array, g.attributes.skinIndex.array, g.attributes.skinWeight.array, null, undefined, g.userData.fix || null); for (let k = 0; k < X.length; k += 3) { const q = [X[k] - O.x, X[k + 1] - O.y, X[k + 2] - O.z]; if (Math.abs(q[0]) < 0.15 && q[1] > low[1] && q[1] < top[1] && q[2] < low[2] - 0.05 && cut([q[0] * 0.6, q[1] - 0.03, low[2] + 0.03], q)) through++; } } if (through) bad.push(`${id} at ${fps}: ${through} points of the back and its straps outside the flag`);
      const w = starWide(cape.cloth); if (process.argv.includes("-v")) console.log(`the star stands ${w.toFixed(2)} of its width`); if (w < 0.45) bad.push(`${id} at ${fps}: the star ${w.toFixed(2)} of its width`); }
    if (name === "start") { const p = cape.cloth.p; let y = 0; const { C, R } = cape.cloth; for (let c = 0; c < C; c++) y += p[((R - 1) * C + c) * 3 + 1] / C; rose = Math.max(rose, y - p[(C >> 1) * 3 + 1]); } // (the hem over the neck)
    if ((name === "glide" || name === "boost") && i > fps / 2) { const q = (wide[name] ||= [0, 0]); q[0] += starWide(cape.cloth); q[1]++; } // (in flight: the star from arm to arm, of its flat width)
    if (i % Math.max(1, Math.round(fps / 15)) || (name === "stand" && !tau && i < fps / 2)) continue; // (15 looks a second; at the start it falls into place)
    const cross = sheet(cape.mesh.geometry), O = me.position; let hit = 0; const J = (n) => fol.P[fol.I[n]].clone().sub(O).toArray(); let n = 0;
    const lines = [..."LR"].map((q) => { const a = J(`upperarm_${q}`), b = J(`forearm_${q}`), c = J(`hand_${q}`), e = c.map((x, k) => x + ((x - b[k]) / Math.hypot(...c.map((y, h) => y - b[h]))) * 0.07); return [[a, b], [b, c], [c, e]]; }), near = (p) => { let d0 = 9, r = null; for (const L of lines) for (const [a, b] of L) { const d = b.map((x, k) => x - a[k]), t = Math.max(0, Math.min(1, p.reduce((h, x, k) => h + (x - a[k]) * d[k], 0) / d.reduce((h, x) => h + x * x, 0))), c = a.map((x, k) => x + d[k] * t), l = Math.hypot(...p.map((x, k) => x - c[k])); if (l < d0) { d0 = l; r = c; } } return r; };
    for (const L of lines) for (const [a, b] of L) if (cross(a, b)) n += 1000; // (the bone itself)
    for (const x of parts) { const X = fol.m.skin.call({ ...fol.m, W: fol.W, P: fol.P, __proto__: fol.m }, x.p, x.ji, x.jw, null, undefined, x.fix); for (const v of x.ix) { const k = v * 3; const p = [X[k] - O.x, X[k + 1] - O.y, X[k + 2] - O.z]; if (!cross.far(p) && (hit = cross(near(p), p))) { n++; if (V) far[name] = `${[x.p[k], x.p[k + 1], x.p[k + 2]].map((v) => v.toFixed(2)).join()} at the cloth's ${Math.floor(((hit - 1) / 6) % 52)} across, ${Math.floor((hit - 1) / 6 / 52)} down of 34`; } } }
    if (hat) { const X = fol.m.skin.call({ W: fol.W, P: fol.P, __proto__: fol.m }, hat.p.array, hat.g.skinIndex.array, hat.g.skinWeight.array, null, undefined, hat.fix), at = (k) => [X[k * 3] - O.x, X[k * 3 + 1] - O.y, X[k * 3 + 2] - O.z]; let h = 0; for (const [a, b] of hat.edges) if (cross(at(a), at(b))) h++; if (h > (most[`${name}: hat`] || 0)) most[`${name}: hat`] = h; }
    if (n > (most[name] || 0)) most[name] = n;
  }
  if (rose > 0.45) bad.push(`${id} at ${fps}: at the start of a flight the hem stands ${rose.toFixed(2)} m over the neck`); if (V) console.log(`hem over neck at the start ${rose.toFixed(2)}`);
  for (const k in wide) if (wide[k][0] / wide[k][1] < 0.42) bad.push(`${id} at ${fps}: in ${k} the star ${(wide[k][0] / wide[k][1]).toFixed(2)} of its width`);
  if (V) console.log(id, fps, JSON.stringify(most), JSON.stringify(far)); for (const k in most) bad.push(`${id} at ${fps}: ${k} ${most[k]}`); cape.dispose(); me.removeFromParent();
}
// The ground under the flag: a pavement 0.4 m up behind him (its near edge b m away, 0.5 m wide), a roof he stands on whose edge is there, a low flight over kerbs.
if (!only && half !== "b") { const { ch, B } = person(await kept(await file("people/pl-m0-hero.gz"))), fol = ch.follow, me = new Object3D(), pose = createPose(ch.object); me.add(ch.object); W.scene.add(me); const dt = 1 / 30, sank = [];
  for (const where of ["kerb", "roof", "low flight"]) for (const b of [0.2, 0.5, 0.9]) {
    const S = { me, px: 0, py: 0 }, fly = where === "low flight"; W.surface = (x, y) => (where === "roof" ? -9.3 : fly ? ((((y % 3) + 3) % 3) < 0.6 ? 0.4 : 0) : y - S.py > b && y - S.py < b + 0.5 ? 0.4 : 0); W.block.top = (x, y) => (where === "roof" && y - S.py < b ? 9.3 : 0);
    const cape = createCape(W); let v = 0, least = 9, z = 0, lean = 0;
    for (let i = 0; i < 200; i++) { const to = fly ? 28 : i > 90 && i < 120 ? 5 : 0; v += (to - v) * 0.2; lean += ((fly ? 1.35 : 0) - lean) * 0.2; z += v * dt; for (const q of Object.values(B)) q.rotation.set(0, 0, 0); B.hips.position.fromArray(rest.hips).sub(new Vector3().fromArray(rest.root)); pose.to(fly ? "boost" : i > 120 && i < 140 ? "land" : null, 0.14, null); pose.step(dt); pose.apply(() => {}); me.position.set(0, fly ? 0.45 : 0, z); me.rotation.x = lean; S.py = -z; ch.fist = [1, 1]; me.updateMatrixWorld(true); fol.frame(dt, fly ? 0 : v, !pose.shown, () => me.position.y); cape.step(S, ch, dt, [0, -v, 0]);
      const P = cape.mesh.geometry.attributes.position.array; for (let k = 0; k < P.length; k += 3) { const x = P[k], y = S.py - P[k + 2], g = W.surface(x, y) + W.block.top(x, y); least = Math.min(least, P[k + 1] + me.position.y - g); } }
    if (V) console.log(where, b, least.toFixed(3)); if (least < 0.01 /* m of air left; it never touches */) sank.push(`${where} ${b}: ${least.toFixed(3)}`); cape.dispose(); }
  assert.deepEqual(sank, [], "the flag under what lies below it"); }
console.log(`cape: ${pics} pictures, ${(ms / pics).toFixed(2)} ms each`); assert.deepEqual(bad, []); console.log("cape: ok, no point of an arm on the far side of the cloth");
