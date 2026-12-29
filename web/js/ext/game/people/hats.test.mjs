// node web/js/ext/game/people/hats.test.mjs [-v] — nothing of a head or its hair stands through the hat on it: every near figure of the street (people/*.gz) and the older one under it, with every hat of the game.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Matrix4, Vector3 } from "../../../vendor/three/three.module.js";
import * as C from "../chars.js";
import { covers, out, shell } from "./hat.js";

const WEB = new URL("../../../../", import.meta.url), at = (p) => new URL(`assets/game/${p}`, WEB), say = process.argv.includes("-v");
if (!existsSync(at("chars/people-lod1.glb.gz")) || !existsSync(at("people/street-m29.gz"))) { console.log("hats: no figures here (they are on the CDN): skipped"); process.exit(0); }
C.configure({ base: WEB.href, fetch: async (u) => new Response(readFileSync(new URL(u))) }); C.setCharQuality("real"); await C.loadChars();
const [{ STREET }, { dress }, { Follow }, { kept, unbox }, { loadBase }] = await Promise.all(["faces", "figure", "follow", "keep", "street"].map((x) => import(`./${x}.js`))), file = async (p) => new Response(readFileSync(at(`people/${p}`))), D = await loadBase(file), FITS = (await unbox(await file("street-far0.gz")))[0].fits;
const HATS = ["hat_helmet", "hat_helmet_34", "hat_cap", "hat_nonla", "hat_sunhat", "hat_hard", "hat_police", "hat_csgt", "hat_military", "hat_militia"], v = new Vector3();

/** How far (m) the points (scene) stand out of the hat x, seen from the middle of the head; its size. */
function through(x, points) { const S = shell(x), M = new Matrix4().compose(x.position, x.quaternion, x.scale).multiply(new Matrix4().copy(x.matrixWorld).invert()), k = Math.cbrt(M.determinant()); let most = -9; for (const p of points) most = Math.max(most, out(S, p.clone().applyMatrix4(M)) / k); return { most, size: 1 / k }; }
const bad = []; let n = 0;
for (const s of STREET) {
  const src = existsSync(at(`people/street-${s.id}.gz`)) && (await kept(await file(`street-${s.id}.gz`))); if (!src) continue;
  for (const id of s.as.filter((x) => C.hasChar(x) && FITS[x])) for (const hat of HATS) {
    const c = C.character(id, { lod: 1, hat }); if (c.spec.headwrap && !covers(hat)) { c.dispose(); continue; } c.object.updateMatrixWorld(true); const x = c.propObjs.get(hat); if (!x) { c.dispose(); continue; } const pts = [], used = (g, f) => { const J = g.index.array, S = new Set(J); for (const i of S) { v.fromBufferAttribute(g.attributes.position, i); if (f(i)) pts.push(v.clone()); } };
    const hb = c.object.getObjectByName("head"), M = c.mesh, bi = M.skeleton.bones.indexOf(hb), old = () => { const old = []; for (const h of [M, c.hairMesh, c.cards]) if (h?.visible) for (const i of new Set(h.geometry.index.array)) { const p = h.geometry.attributes.position; if (h.isSkinnedMesh) { h.applyBoneTransform(i, v.fromBufferAttribute(p, i)); v.applyMatrix4(h.matrixWorld); if (v.y > hb.matrixWorld.elements[13] + 0.04) old.push(v.clone()); } } return old; };
    c.update(0); c.object.updateMatrixWorld(true); C.prunePaintedCache(); if (!c.far?.whole?.attributes.position && /helmet|cap/.test(hat)) bad.push(`${id} ${hat}: what the hat pressed was thrown away`); const alone = through(x, old()); if (alone.most > 0.004) bad.push(`far, never near ${id} ${hat} ${(alone.most * 100).toFixed(1)} cm`); if (!c.far) bad.push(`${id}: its hats sit as on the older head`);
    const f = new Follow(c, dress(D.D, D.M, src), FITS[id].crown); f.show(false, FITS[id].fit); c.object.updateMatrixWorld(true); const far = through(x, old()); f.show(true); f.frame(1 / 30, 0, false); f.pose(); f.props(); const m = f.m, H = m.D.bone.head, inv = new Matrix4().makeTranslation(...m.B.rig.pos[H].toArray().map((k) => -k)), w = new Matrix4().compose(m.P[H], m.W[H], new Vector3(1, 1, 1)).multiply(inv);
    for (const h of f.fig.meshes) if (["head", "hair"].includes(h.userData.kind) || (h.userData.name === "khan" && h.visible)) used(h.geometry, () => v.y > m.B.rig.pos[H].y + 0.04); for (const p of pts) p.applyMatrix4(w);
    const near = through(x, pts); n++;
    if (say) console.log(`${id} (${s.id}, ${s.hair}) ${hat}`.padEnd(50), "near", (near.most * 100).toFixed(1), "far", (far.most * 100).toFixed(1), "x" + near.size.toFixed(2), "old", f.crowns[0].top.toFixed(3), f.crowns[0].w.toFixed(3), f.crowns[0].l.toFixed(3), "new", f.crowns[1].top.toFixed(3), f.crowns[1].w.toFixed(3), f.crowns[1].l.toFixed(3));
    if (near.most > 0.004) bad.push(`near ${id} ${hat} ${(near.most * 100).toFixed(1)} cm`); if (far.most > 0.004) bad.push(`far ${id} ${hat} ${(far.most * 100).toFixed(1)} cm`); f.dispose(); c.dispose();
  }
}
console.log(`hats: ${n} heads with a hat, ${bad.length} stand through it`); assert.equal(bad.length, 0, bad.slice(0, 20).join("; ")); console.log("hats: ok");
