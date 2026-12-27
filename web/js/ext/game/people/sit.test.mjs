// node sit.test.mjs [id…]: nobody's trousers stand out through the shirt, robe or coat over them, standing or on any seat, near or far; and who sits is as tall near as far (ALL=1: everybody; else four).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Vector3 } from "../../../vendor/three/three.module.js";
import { character, configure, loadChar, loadChars, setCharQuality } from "../chars.js";
import { STREET } from "./faces.js";
import { CUTS } from "./cloth.js";
import { dress } from "./figure.js";
import { Follow } from "./follow.js";
import { kept } from "./keep.js";
import { loadBase } from "./street.js";

const at = (p) => new URL(`../../../../assets/game/${p}`, import.meta.url), CLIPS = ["idle", "sit", "ride", "pillion", "drive", "passenger"], file = async (p) => new Response(readFileSync(at(`people/${p}`)));
if (!existsSync(at("people/street-far0.gz"))) { console.log("sit: no street-far0.gz here (it is on the CDN; tools/people/street.py makes it): skipped"); process.exit(0); }
configure({ base: new URL("../../../../", import.meta.url).href, fetch: async (u) => new Response(readFileSync(new URL(u))) }); setCharQuality("real"); const L = await loadChars(); // (by itself a computer of four cores or fewer takes the plain people, who have no clothes to ask)

/** How far (m) trousers' points stand out over the cloth that should hide them: straight in from a point of the legs' cloth there is the upper cloth, seen from its outer side. X: points, legs / over: triangles. */
export function out(X, legs, over, deep = 0.06) {
  const N = new Float32Array(X.length), p = (i) => new Vector3(X[i * 3], X[i * 3 + 1], X[i * 3 + 2]), T = [], res = [];
  const face = (J, t) => { const a = p(J[t]), b = p(J[t + 1]), c = p(J[t + 2]), e = b.clone().sub(a), f = c.clone().sub(a); return { a, e, f, n: e.clone().cross(f) }; };
  for (let t = 0; t < legs.length; t += 3) { const { n } = face(legs, t); for (let k = 0; k < 3; k++) { N[legs[t + k] * 3] += n.x; N[legs[t + k] * 3 + 1] += n.y; N[legs[t + k] * 3 + 2] += n.z; } }
  for (let t = 0; t < over.length; t += 3) T.push(face(over, t));
  for (const i of new Set(legs)) {
    const o = p(i), n = new Vector3(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]); if (n.lengthSq() < 1e-14) continue; n.normalize(); let far = 0;
    for (const { a, e, f, n: m } of T) { // a ray from o along -n
      const d = -m.dot(n), up = m.dot(o) - m.dot(a); if (d >= 0 || up <= 0) continue; // (from its outer side only)
      const l = -up / d; if (l > deep) continue; const q = o.clone().addScaledVector(n, -l).sub(a), ee = e.dot(e), ff = f.dot(f), ef = e.dot(f), qe = q.dot(e), qf = q.dot(f), D = ee * ff - ef * ef, u = (ff * qe - ef * qf) / D, v = (ee * qf - ef * qe) / D; if (u >= 0 && v >= 0 && u + v <= 1) far = Math.max(far, l);
    }
    if (far > 0.002) res.push([far, i]);
  }
  return res;
}
const skinned = (mesh) => { const P = mesh.geometry.attributes.position, X = new Float32Array(P.count * 3), v = new Vector3(); for (let i = 0; i < P.count; i++) mesh.applyBoneTransform(i, v.fromBufferAttribute(P, i)).applyMatrix4(mesh.matrixWorld).toArray(X, i * 3); return X; };
const high = (X) => { let y = -9; for (let i = 1; i < X.length; i += 3) y = Math.max(y, X[i]); return y; };
const area = (X, J, t) => { const [a, b, c] = [0, 1, 2].map((k) => new Vector3().fromArray(X, J[t + k] * 3)); return b.sub(a).cross(c.sub(a)).length() * 5e3; };
const base = await loadBase(file), street = async (s) => existsSync(at(`people/street-${s.id}.gz`)) && file(`street-${s.id}.gz`), hand = (A, i) => { let w = 0; for (let h = 0; h < 4; h++) if (/arm|hand|elbow|_\d_/.test(base.D.bones[A.skinIndex.array[i * 4 + h]][0])) w += A.skinWeight.array[i * 4 + h]; return w > 76; };
const only = process.argv.slice(2).filter((a) => a !== "-v"), FEW = ["m29", "w34", "m55", "w26"], bad = [];
for (const s of STREET) {
  const id = s.as[0]; if (only.length ? !only.includes(s.id) && !only.includes(id) : !process.env.ALL && !FEW.includes(s.id)) continue; await loadChar(id);
  const c = character(id, { lod: 1, hat: null }), J = c.mesh.geometry.index.array, bones = c.mesh.skeleton.bones, G = c.mesh.geometry.attributes, sleeve = (i) => { let w = 0; for (let h = 0; h < 4; h++) if (/arm|hand/.test(bones[G.skinIndex.getComponent(i, h)].name)) w += G.skinWeight.getComponent(i, h); return w > 0.3; }, part = (k) => L.fits.get(id).cloth[0].flatMap(([q, from, n]) => (q === k ? [...J.subarray(from * 3, (from + n) * 3)] : [])), over = part(1).filter((_, t, a) => !sleeve(a[t - (t % 3)])) /* (hands lie on knees) */, legs = part(2);
  const top = []; const r = CLIPS.map((n) => { c.play(n, 0); c.mixer.setTime(0.3); c.object.updateMatrixWorld(true); c.mesh.skeleton.update(); const X = skinned(c.mesh); top.push(high(X)); const q = new Set(out(X, legs, over).map((x) => x[1])); let cm2 = 0; for (let t = 0; t < legs.length; t += 3) if ([0, 1, 2].every((k) => q.has(legs[t + k]))) cm2 += area(X, legs, t); return `${n} ${q.size}/${cm2.toFixed(0)}`; });
  // near: the whole figure on the older bones; its trousers are drawn a little deeper than they are (figure.js), which hides that much
  const near = [], f = await street(s); if (f) {
    const m = await kept(f), full = character(id, { hat: null }), w = new Follow(full, dress(base.D, base.M, m)), under = s.wear.includes("aodai") ? 0.04 : s.wear.some((x) => CUTS[x]?.hem < -0.3) ? 0.07 : 0.022;
    for (const n of CLIPS) { full.play(n, 0); full.mixer.setTime(0.3); full.object.updateMatrixWorld(true); for (let i = 0; i < 40; i++) { w.frame(1 / 60, 0, n === "idle"); w.pose(); } let cm2 = 0;
      const set = (want) => m.parts.filter(([k, name]) => k === "wear" && (/^(trousers|shorts)$/.test(name) ? 2 : 1) === want).map(([, , g]) => { const A = g.attributes, all = (g.userData.far || g).index.array; return [w.m.skin(A.position.array, A.skinIndex.array, A.skinWeight.array, null, undefined, null), want === 2 ? all : all.filter((_, t, a) => !hand(A, a[t - (t % 3)]))]; });
      const U = set(1); for (const [X, J] of set(2)) for (const [Y, K] of U) { const Z = new Float32Array(X.length + Y.length); Z.set(X); Z.set(Y, X.length); const q = new Set(out(Z, J, K.map((i) => i + X.length / 3)).filter((x) => x[0] > under).map((x) => x[1])); for (let t = 0; t < J.length; t += 3) if ([0, 1, 2].every((k) => q.has(J[t + k]))) cm2 += area(X, J, t); }
      if (n !== "idle") { let y = -9; for (const [k, , g] of m.parts) if (k !== "eye") { const A = g.attributes; y = Math.max(y, high(w.m.skin(A.position.array, A.skinIndex.array, A.skinWeight.array, null, undefined, null))); } y -= top[near.length]; if (Math.abs(y) > 0.02) bad.push(`${s.id} ${n}: ${(y * 100).toFixed(1)} cm taller near than far`); }
      near.push(`${n} ${cm2.toFixed(0)}`); }
    w.dispose(); full.dispose(); }
  c.dispose(); if (only.length || process.argv.includes("-v")) console.log(s.id, id, s.wear.join("+"), "| far, points out / cm2:", r.join("  "), "| near, cm2:", near.join("  "));
  const say = (x, far) => { const [q, a = q] = x.split(" ")[1].split("/").map(Number); if (a > (far ? 15 : 32) || (far && q > (s.id === "m20" ? 23 : 14))) bad.push(`${s.id} ${far ? "far" : "near"} ${x}`); }; r.forEach((x) => say(x, true)); near.forEach((x) => say(x)); // (points and cm2: a crease of the lap at the hem; before the mend the rider had 15 to 20 points out by up to 57 mm. m20: the soldier's jacket ends above the lap)
}
assert.deepEqual(bad, [], "trousers through the shirt, or another height"); console.log("sit: ok");
{ // eight ride past: the six nearest get the whole figure, the one out of the picture and the far one do not (chars.js SEATS)
  const { Crowd } = await import("../chars.js"), { Scene } = await import("../../../vendor/three/three.module.js"), scene = new Scene(), crowd = new Crowd(scene, { near: 4, nearR: 20, farR: 60, shadows: false, impostors: false });
  const all = Array.from({ length: 9 }, (_, i) => { const c = character("man", { lod: 1 }); c.play("ride", 0); c.update(0); scene.add(c.object); return { c, char: "man", clip: "ride", paints: c.pa, phase: 0, x: 0, y: 1, z: i === 8 ? 12 : 2 + i * 0.5 }; }); crowd.sees = (h) => h !== all[0];
  for (let k = 0; k < 40 && !all.some((h) => h.c.follow); k++) { crowd.riders.push(...all); crowd.update(1 / 60, { x: 0, y: 1, z: 0 }, { x: 0, z: 0 }); await new Promise((ok) => setTimeout(ok, 50)); }
  const full = all.map((h, i) => (h.c.follow && !h.c.follow.off ? i : -1)).filter((i) => i >= 0); assert.deepEqual(full, [1, 2, 3, 4, 5, 6]);
}
console.log("riders: ok");
