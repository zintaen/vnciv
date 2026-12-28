// node web/js/ext/game/drive/grips.test.mjs [-v] [vehicle …] — whoever drives a motorbike has both hands on its grips, wherever the bars are turned and however it leans: every motorbike, tall and small people, the far figure and the near one on it.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Vector3 } from "../../../vendor/three/three.module.js";
import * as C from "../chars.js";
import { npcLayer } from "../pose.js";
import { catalogManifest, loadCatalogManifest, loadCatalogVehicle } from "../vehicles_catalog.js";

const WEB = new URL("../../../../", import.meta.url), at = (p) => new URL(`assets/game/${p}`, WEB), V = (...x) => new Vector3(...x), say = process.argv.includes("-v"), named = process.argv.slice(2).filter((x) => x !== "-v");
if (!existsSync(at("chars/people-lod1.glb.gz")) || !existsSync(at("vehicles/veh-honda_vision.glb.gz")) || !existsSync(at("people/street-m29.gz"))) { console.log("grips: no figures or vehicles here (they are on the CDN): skipped"); process.exit(0); }
C.configure({ base: WEB.href, fetch: async (u) => new Response(readFileSync(new URL(u))) }); C.setCharQuality("real"); await C.loadChars(); await loadCatalogManifest();
const [{ STREET }, { dress }, { Follow }, { kept, unbox }, { loadBase }] = await Promise.all(["faces", "figure", "follow", "keep", "street"].map((x) => import(`../people/${x}.js`))), file = async (p) => new Response(readFileSync(at(`people/${p}`))), D = await loadBase(file), FITS = (await unbox(await file("street-far0.gz")))[0].fits, MADE = {};
const WHO = ["man", "woman", "elder_f", "shorts_m"], BIKES = named.length ? named : Object.entries(catalogManifest().vehicles).filter(([, x]) => x.seats?.seat2 === "pillion").map(([k]) => k), rig = C.rig(), bad = [], worst = { far: [0], near: [0], mesh: [0] };
for (const w of WHO) MADE[w] = await kept(await file(`street-${STREET.find((s) => s.as.includes(w)).id}.gz`));
const most = (k, x, s) => { if (x > worst[k][0]) worst[k] = [x, s]; if (x > 2) bad.push(`${k} ${s} ${x.toFixed(1)}`); };
for (const id of BIKES) {
  if (!C.manifest()?.vehicles?.[id]) await loadCatalogVehicle(id); const v = C.vehicle(id), A = v.object.userData.anchors, K = v.object.userData.controls, n = K.steer, kind = v.spec.class || "scooter"; v.object.rotation.order = "YXZ"; v.object.updateMatrixWorld(true);
  const rest = n && A?.grip_l ? ["l", "r"].map((s) => n.worldToLocal(v.object.localToWorld(V(...A[`grip_${s}`])))) : null; if (!rest) { bad.push(`${id}: no bars or no grips`); continue; }
  const P = []; n.traverse((m) => { if (m.isMesh) { const p = m.geometry.attributes.position, M = n.matrixWorld.clone().invert().multiply(m.matrixWorld); for (let i = 0; i < p.count; i++) P.push(V().fromBufferAttribute(p, i).applyMatrix4(M)); } }); // (the grip's middle is inside the bar's own mesh: a skin of it a hand's breadth round)
  rest.forEach((g, k) => { const near = P.filter((p) => p.distanceTo(g) < 0.07); const c = near.reduce((s, p) => s.add(p), V()).multiplyScalar(1 / (near.length || 1)), off = near.length < 8 ? 9 : 100 * Math.min(...near.map((p) => p.distanceTo(g))); if (off > worst.mesh[0]) worst.mesh = [off, `${id} ${"lr"[k]}`]; if (off > 3.5) bad.push(`${id}: no handle where grip_${"lr"[k]} is (${near.length} points, the nearest ${off.toFixed(1)} cm off)`); });
  for (const who of WHO) {
    const c = C.character(who, { lod: 1, hat: "hat_helmet" }); C.mount(c, v); c.layer = npcLayer(c, rig); let f = null;
    for (const near of [false, true]) { if (near) f = c.follow = new Follow(c, dress(D.D, D.M, MADE[who]), FITS[who].crown); if (near) f.g = 0; for (const st of [0, 0.15, -0.15, 0.3, -0.3, 0.45, -0.45, 0.6, -0.6]) {
      v.object.position.set(3, 1, -4); v.object.rotation.set(0.03, 0.7, -st); for (let i = 0; i < 24; i++) { v.update(1 / 30, 4, st); Object.assign(c.layer.st, { pose: "seat", dt: 1 / 30, living: { vehKind: kind, vehSteer: st, vehSpeed: 4 } }); c.update(1 / 30); }
      v.object.updateMatrixWorld(true); if (near) { f.frame(1 / 30, 0, false); f.pose(); }
      ["L", "R"].forEach((sd, k) => { const g = n.localToWorld(rest[k].clone()), hand = c.object.getObjectByName(`hand_${sd}`), what = `${who} on ${id}, bars at ${st}, ${sd}${near ? '' : ', seen from afar'}`; most("far", 100 * hand.localToWorld(V(0, -rig.grip, 0)).distanceTo(g), what);
        if (!near) return; const h = f.m.P[f.I[`hand_${sd}`]], o = V().setFromMatrixPosition(hand.matrixWorld); most("near", 100 * h.distanceTo(o), what); });
    } }
    f.dispose(); c.dispose();
  }
  v.dispose?.();
}
for (const k in worst) console.log(k.padEnd(5), "worst", worst[k][0].toFixed(1), "cm", worst[k][1]); if (say) console.log(bad.join("\n"));
console.log(`grips: ${BIKES.length} motorbikes, ${bad.length} times off`); assert.equal(bad.length, 0, bad.slice(0, 12).join("; ")); console.log("grips: ok");
