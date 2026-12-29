// node web/js/ext/game/people/mount.test.mjs [-v] — lifting a two-wheeler and getting on it: from both sides, on a slope, beside a kerb, light and heavy, tall and small, alone and helped: planted feet stay, hands are on
// their places, no leg or trunk in the bike, nothing jumps, and the weight shows in the time it takes.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Euler, Quaternion, Vector3 } from "../../../vendor/three/three.module.js";
import * as C from "../chars.js";
import { npcLayer } from "../pose.js";
import { loadCatalogManifest, loadCatalogVehicle } from "../vehicles_catalog.js";
import { joins, Mount, places, track } from "./mount.js";

const WEB = new URL("../../../../", import.meta.url), say = process.argv.includes("-v"), V = (...x) => new Vector3(...x);
assert.equal(track([[0, 1], [1, 3]], 0.5), 2); for (let t = 0; t < 2; t += 0.05) assert.ok(track([[0, 0], [1, 1], [2, 1]], t) <= 1);
for (const [y, h, x, v1] of [[1.6, 0.1, 0, 5], [-1.6, 0.5, 2, 5], [1.5, 3, -1, 4], [0.1, 0, 3, 0], [-1, -1.6, -3.6, 6]]) { // (into the lane from where it stood: on its wheels, no jump, no slide)
  const q = { x, y, h }; let d = 0, v = 0, t = 0, more = true, last = { x, y, h }; for (; more && t < 30; t += 1 / 60) {
    v = Math.min(v1, v + 1.5 / 60); d += v / 60; const a = { x: d, y: 0, h: 0, v }; more = joins(q, a, 1 / 60); const dx = a.x - last.x, dy = a.y - last.y;
    assert.ok(Math.hypot(dx, dy) < (v1 + 2.6) / 60 && Math.abs(-dx * Math.sin(a.h) + dy * Math.cos(a.h)) < 1e-6 && Math.abs(a.h - last.h) * 60 * a.v < 2.6 /* (to the side, m/s²) */, `${[y, h, x]} at ${t}`); last = a; }
  if (say) console.log("into the lane", [y, h, x, v1], t.toFixed(1)); assert.ok(v1 ? t < 20 : Math.hypot(last.x, last.y) < 0.15, `never in the lane from ${[y, h, x]}`);
}
const flat = { grip: [0.29, 0.97, 0.22], rest: [0.165, 0.31, 0.139], seat: [0, 0.744, -0.212], seat2: [0, 0.8, -0.62], pivot: null, stand: [0.115, 0.255, -0.16], wide: () => 0.14, edges: new Map() };
const lifted = (kg, help = false) => { const m = new Mount({ B: flat, p: { x: 0, y: 0, h: 0 }, kg, lean: 1.4 }); m.bike.help = help; let t = 0, from = 0; while (m.bike.down) { m.step(1 / 60); t += 1 / 60; if (m.phase === "reach") from = t; assert.ok(t < 12); } return t - from; }, T = { bicycle: lifted(15), scooter: lifted(100), helped: lifted(100, true), heavy: lifted(130) };
if (say) console.log(T); assert.ok(T.bicycle > 0.8 && T.bicycle < 1.3 && T.scooter > 2 && T.scooter < 3 && T.helped < T.scooter - 0.2 && T.heavy > T.scooter, JSON.stringify(T));
if (!existsSync(new URL("assets/game/chars/people-lod1.glb.gz", WEB)) || !existsSync(new URL("assets/game/vehicles/veh-honda_vision.glb.gz", WEB))) { console.log("mount: the times ok; no figures or vehicles here (they are on the CDN): the rest skipped"); process.exit(0); }
C.configure({ base: WEB.href, fetch: async (u) => new Response(readFileSync(new URL(u))) }); C.setCharQuality("real"); await C.loadChars(); await loadCatalogManifest();

const LIMBS = [["thigh", "shin", 0.055], ["shin", "foot", 0.035]], LIMIT = { "foot slides cm": 2, "hand off cm": 3, "foot off cm": 3.5, "in the bike cm": 3.5, "hips m/s": 2.6, "foot m/s": 6 }, bad = [];
async function run(name, bike, who, o = {}) {
  if (/_/.test(bike)) await loadCatalogVehicle(bike); await C.loadChar(who); const v = C.vehicle(bike), B = places(v), c = C.character(who), g = o.ground || (() => 0), p = { x: 3, y: 5, h: 0.7 }, k = c.spec.scale, tilt = o.tilt || [0, 0], side = o.side || 1;
  const own = (o.behind ? new Mount({ B, p, side, k: 1.05, W: 0.7, lean: 0, ground: g, tilt, ...(o.through == null ? {} : { through: o.through }) }) : null); if (own) own.waits = true;
  const m = new Mount({ B, p, side, k, kg: o.kg || 100, W: 0.7, lean: o.lean ?? 1.4, ground: g, tilt, ...(o.through == null ? {} : { through: o.through }), rider: own, dz: o.dz || 0 }), L = npcLayer(c, C.rig()); c.play("idle", 0); L.st.living = { mount: m }; c.layer = L;
  const body = []; v.object.updateMatrixWorld(true); v.object.traverse((n) => { if (!n.isMesh) return; for (let q = n; q; q = q.parent) if (q === v.steer || q === v.kickstand) return; const P = n.geometry.attributes.position; for (let i = 0; i < P.count; i += 3) body.push(v.object.worldToLocal(n.localToWorld(V().fromBufferAttribute(P, i)))); });
  const O = c.object, w = (n) => O.getObjectByName(n).getWorldPosition(V()), S = Object.fromEntries(Object.keys(LIMIT).map((x) => [x, [0]])), put = (x, d, t) => { if (d > S[x][0]) S[x] = [d, t, m.phase, m.t.toFixed(2)]; if (process.env.LIST && d > LIMIT[x]) { const k = `${x} ${m.phase} ${(Math.floor(m.t * 10) / 10).toFixed(1)}`; L2[k] = Math.max(L2[k] || 0, d); } }; let was = null, t = 0; const L2 = {}, L3 = {};
  for (; !m.done && t < 25; t += 1 / 60) {
    if (own) own.step(1 / 60); if (o.lets) { m.lets = t < 7; if (t > 6 && t < 7 && m.P.hips[2] > B.seat2[2] - 0.6) bad.push(`${name}: in the child's way (${m.P.hips[2].toFixed(2)})`); } m.step(1 / 60); const at = m.at(m.P.hips); O.position.set(at.x, g(at.x, -at.z), at.z); O.rotation.y = m.th + m.P.yaw * side; c.update(1 / 60); O.updateMatrixWorld(true); if (t < 0.25) continue;
    const a = m.bike.a; v.object.rotation.order = "YXZ"; v.object.position.set(p.x, g(p.x, p.y) + (a > 0.3 ? Math.max(0, 0.49 * Math.sin(a) - 0.57 * Math.cos(a)) * 0.7 : 0), -p.y); v.object.rotation.set(-tilt[0], p.h + Math.PI / 2, -a * side - tilt[1]); v.object.updateMatrixWorld(true);
    const P = m.P, now = { hips: P.hips, fl: P.fl, fr: P.fr }; if (was) { put("hips m/s", 60 * Math.hypot(...P.hips.map((x, i) => x - was.hips[i])), t); for (const f of ["fl", "fr"]) { const d = Math.hypot(P[f][0] - was[f][0], P[f][2] - was[f][2]); put("foot m/s", d * 60, t); } } was = now;
    for (const [sd, s] of [["L", 1], ["R", -1]]) {
      const l = s * side > 0, f = l ? P.fl : P.fr, ft = w(`foot_${sd}`); put("foot off cm", 100 * ft.distanceTo(m.at(f)), t); const low = f[1] - m.road(f[0], f[2]) < C.rig().ankle * k + 0.004, pl = (S.at ||= {}); if (low) { if (pl[sd]) put("foot slides cm", 100 * Math.hypot(ft.x - pl[sd].x, ft.z - pl[sd].z), t); else pl[sd] = ft; } else pl[sd] = null;
      const h = O.getObjectByName(`hand_${sd}`), palm = h.localToWorld(V(0, -0.075, 0)); if ((l ? P.gl : P.gr) > 0.7) put("hand off cm", 100 * palm.distanceTo(m.at(l ? P.hl : P.hr)), t);
      for (const [a1, b1, r] of LIMBS) { const A = w(`${a1}_${sd}`), D = w(`${b1}_${sd}`).sub(A), n = D.lengthSq(), inv = v.object.matrixWorld.clone().invert(), A2 = A.clone().applyMatrix4(inv), D2 = A.clone().add(D).applyMatrix4(inv).sub(A2); for (const q of body) { const u = Math.max(0.12, Math.min(1, V().copy(q).sub(A2).dot(D2) / n)), d = r * k - V().copy(A2).addScaledVector(D2, u).distanceTo(q); if (d > 0) { if (100 * d > S["in the bike cm"][0]) S.where = `${a1}_${sd} ${q.toArray().map((x) => x.toFixed(2))}`; if (process.env.LIST && 100 * d > LIMIT["in the bike cm"]) { const kk = `${m.phase} ${m.t.toFixed(1)} ${a1}_${sd}`; L3[kk] ||= `in ${q.toArray().map((x) => x.toFixed(2))} from ${A2.toArray().map((x) => x.toFixed(2))} to ${A2.clone().add(D2).toArray().map((x) => x.toFixed(2))}`; } put("in the bike cm", 100 * d, t); } } }
    }
  }
  const where = S.where; delete S.where; delete S.at; if (process.env.LIST) console.log(name, Object.entries(L2).map(([k, d]) => `${k}: ${d.toFixed(1)}`).join("\n   "), L3); assert.ok(m.done, `${name}: never done (${m.phase})`); const line = Object.entries(S).map(([x, [d, at, ph, pt]]) => `${x} ${d.toFixed(1)}${at ? ` (${ph} ${pt})` : ""}`).join(", "); if (say) console.log(name, B.step.toFixed(2), m.through, t.toFixed(1), "s:", line, "|", where); for (const [x, [d, , ph, pt]] of Object.entries(S)) if (d > LIMIT[x]) bad.push(`${name}: ${x} ${d.toFixed(1)} (${ph} ${pt})`); c.dispose(); v.dispose();
}
const slope = (f, s) => { const dir = [Math.cos(0.7), Math.sin(0.7)], left = [-Math.sin(0.7), Math.cos(0.7)]; return { ground: (x, y) => ((x - 3) * dir[0] + (y - 5) * dir[1]) * Math.tan(f) + ((x - 3) * left[0] + (y - 5) * left[1]) * Math.tan(s), tilt: [f, s] }; }, kerb = { ground: (x, y) => (-(x - 3) * Math.sin(0.7) + (y - 5) * Math.cos(0.7) > 0.75 ? 0.13 : 0) };
await run("scooter, from the left", "honda_vision", "man", {});
await run("from the right", "honda_vision", "woman", { side: -1 });
await run("underbone, over the saddle", "honda_wave_alpha", "man", { through: false });
await run("small, old", "honda_wave_alpha", "elder", {});
await run("uphill, across too", "honda_vision", "man", { ...slope(0.08, 0.04) });
await run("a kerb beside it", "honda_vision", "woman", { ...kerb });
await run("standing, from the right", "honda_vision", "man", { lean: 0, side: -1 });
await run("bicycle", "bike_phuong_hoang", "woman", { kg: 15 });
await run("behind", "honda_vision", "woman", { lean: 0, behind: true });
await run("behind, from the right", "honda_wave_alpha", "man", { lean: 0, behind: true, side: -1 });
await run("behind, a child in front of them first", "moto_cub_82", "elder_f", { lean: 0, behind: true, lets: true, dz: -0.1 });
for (const who of ["man", "elder_f"]) for (const st of [0, 0.45, -0.45]) { // (riding: both hands stay on the grips with the bars turned as far as they go)
  await C.loadChar(who); const v = C.vehicle("honda_wave_alpha"), c = C.character(who, { lod: 1 }), A = v.object.userData.anchors, K = v.object.userData.controls, n = K.steer; C.mount(c, v); c.layer = npcLayer(c, C.rig());
  for (let i = 0; i < 40; i++) { v.update(1 / 30, 2, st); Object.assign(c.layer.st, { pose: "seat", dt: 1 / 30, living: { vehKind: "underbone", vehSteer: st, vehSpeed: 2 } }); c.update(1 / 30); } v.object.updateMatrixWorld(true);
  for (const sd of ["l", "r"]) { let hand; c.object.traverse((q) => { if (q.name === `hand_${sd.toUpperCase()}`) hand = q; }); const g = n.parent.worldToLocal(v.object.localToWorld(V(...A[`grip_${sd}`]))).sub(n.position).applyQuaternion(K.steerRestQ.clone().invert()).applyQuaternion(n.quaternion).add(n.position);
    const off = 100 * hand.localToWorld(V(0, -C.rig().grip, 0)).distanceTo(n.parent.localToWorld(g)); if (off > 3) bad.push(`${who}, bars at ${st}: hand ${sd} ${off.toFixed(1)} cm off the grip`); } }
assert.deepEqual(bad, []); console.log("mount ok", T);
