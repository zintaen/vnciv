// node web/js/ext/game/people/pillion.test.mjs [-v] [vehicle …] — whoever sits behind on a motorbike: for every hold, for people of all sizes in front and behind, on several
// vehicles, straight on, in a bend and braking: the hands lie on what they hold, and no arm or leg is in the one in front, in the own body or in the bike's body. (ALL=1: every motorbike; PART=3/20: a twentieth of them.)
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Ray, Triangle, Vector3 } from "../../../vendor/three/three.module.js";
import * as C from "../chars.js";
import { HOLD, npcLayer } from "../pose.js";
import { catalogManifest, loadCatalogManifest, loadCatalogVehicle } from "../vehicles_catalog.js";
import { HOLDS, holdFor, leave, PACE, railOf, relation, SHARES, sitBehind, surface } from "./pillion.js";

const WEB = new URL("../../../../", import.meta.url), at = (p) => new URL(`assets/game/${p}`, WEB), V = (...x) => new Vector3(...x), say = process.argv.includes("-v");
// who has which hold: always the same for a ride, as often as the table says, a child never without its hands on somebody
{
  const n = {}, N = 20000; for (let i = 0; i < N; i++) { const k = holdFor(i, "others"); n[k] = (n[k] || 0) + 1; assert.equal(k, holdFor(i, "others")); }
  for (const [k, w] of Object.entries(SHARES.others)) assert.ok(Math.abs(n[k] / N - w / 100) < 0.02, `${k}: ${n[k] / N}`);
  for (const [r, t] of Object.entries(SHARES)) { assert.equal(Object.values(t).reduce((s, x) => s + x), 100, r); for (const k in t) assert.ok(HOLDS[k], k); }
  const m = { body: "m1", role: "adult" }, f = { body: "f1", role: "adult" }, ch = { body: "ch", role: "child" }, el = { body: "el", role: "elderly" };
  assert.equal(relation(ch, m, 1), "child"); assert.equal(relation(m, ch, 1), "carer"); assert.equal(relation(el, m, 1), "elder"); assert.equal(relation(m, m, 1), "others"); assert.ok(![...Array(50).keys()].some((i) => relation({ ...f, id: "student_aodai" }, m, i) === "couple"), "a pupil is no lover"); assert.equal(relation(f, m, 1, true), "fare"); assert.ok([...Array(50).keys()].some((i) => relation(f, m, i) === "couple") && ![...Array(50).keys()].some((i) => relation(m, m, i) === "couple"));
  for (const k in SHARES.child) assert.ok(!HOLDS[k].hands.some((x) => x === "rail" || x === "thigh" || x === "phone"), k);
}
if (!existsSync(at("chars/people-lod1.glb.gz")) || !existsSync(at("vehicles/veh-honda_vision.glb.gz"))) { console.log("pillion: the table ok; no figures or vehicles here (they are on the CDN): the rest skipped"); process.exit(0); }
C.configure({ base: WEB.href, fetch: async (u) => new Response(readFileSync(new URL(u))) }); C.setCharQuality("real"); await C.loadChars(); await loadCatalogManifest();

const named = process.argv.slice(2).filter((x) => x !== "-v"), BIKES = named.length ? named : process.env.ALL ? Object.entries(catalogManifest().vehicles).filter(([, x]) => x.seats?.seat2 === "pillion").map(([k]) => k).filter((_, i) => { const [k, n] = (process.env.PART || "0/1").split("/").map(Number); return i % n === k; }) : ["scooter", "underbone", "honda_vision", "honda_sh", "honda_wave_alpha", "moto_vespa_sprint", "yamaha_exciter", "moto_honda_cub_c70", "honda_lead", "honda_rebel"];
const PAIRS = [["man", "woman"], ["woman", "man"], ["office_f", "elder_f"], ["elder_m", "sunjacket_f"], ["shorts_m", "aodai"], ["rider", "univ_student"], ["mechanic", "child"], ["child", "woman", -0.1, 0.18]]; // [in front, behind, where on the seat, where the one in front is on it (a child between two)]

/** The triangles of a figure's parts as they stand (scene), those that hang on bones like `of`. */
export function skinned(c, of) {
  const M = c.mesh, g = M.geometry, P = g.attributes.position, J = g.attributes.skinIndex, W = g.attributes.skinWeight, on = M.skeleton.bones.map((b) => of.test(b.name)), T = [], v = V(); M.skeleton.update();
  const mine = (i) => { let k = 0; for (let j = 1; j < 4; j++) if (W.getComponent(i, j) > W.getComponent(i, k)) k = j; return on[J.getComponent(i, k)]; };
  for (let t = 0; t < g.index.count; t += 3) { const I = [0, 1, 2].map((k) => g.index.getX(t + k)); if (I.every(mine)) for (const i of I) T.push(M.applyBoneTransform(i, v.fromBufferAttribute(P, i)).applyMatrix4(M.matrixWorld).clone()); }
  return T;
}
/** How deep (m; below 0: how far off) p is in the round of T at p's height, as seen from above. */
export function inside(T, p) {
  const X = []; for (let t = 0; t < T.length; t += 3) for (let k = 0; k < 3; k++) { const a = T[t + k], b = T[t + ((k + 1) % 3)]; if (a.y < p.y === b.y < p.y) continue; const s = (p.y - a.y) / (b.y - a.y); X.push([a.x + (b.x - a.x) * s, a.z + (b.z - a.z) * s]); }
  if (X.length < 3) return -9; X.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const half = (L) => { const h = []; for (const q of L) { while (h.length > 1 && (h.at(-1)[0] - h.at(-2)[0]) * (q[1] - h.at(-2)[1]) - (h.at(-1)[1] - h.at(-2)[1]) * (q[0] - h.at(-2)[0]) <= 0) h.pop(); h.push(q); } h.pop(); return h; }, H = [...half(X), ...half([...X].reverse())];
  let d = 9, out = false; H.forEach((a, i) => { const b = H[(i + 1) % H.length], ex = b[0] - a[0], ez = b[1] - a[1], l = Math.hypot(ex, ez) || 1e-9, s = Math.max(0, Math.min(1, ((p.x - a[0]) * ex + (p.z - a[1]) * ez) / l ** 2)); if (ex * (p.z - a[1]) - ez * (p.x - a[0]) < 0) out = true; d = Math.min(d, Math.hypot(p.x - a[0] - ex * s, p.z - a[1] - ez * s)); }); return out ? -d : d;
}
/** How deep one helmet is in the other: as long, wide and high as they are (30, 22 and 24 cm). */
function heads(f, p) { const H = [f, p].map((c) => c.object.getObjectByName("head").matrixWorld), un = H[0].clone().invert().multiply(H[1]), v = V(); let k = 9; for (let i = 0; i < 400; i++) { const y = 1 - (2 * i + 1) / 400, r = Math.sqrt(1 - y * y), a = i * 2.39996; v.set(0.11 * r * Math.sin(a), 0.11 + 0.12 * y, 0.02 + 0.15 * r * Math.cos(a)).applyMatrix4(un); k = Math.min(k, Math.hypot(v.x / 0.11, (v.y - 0.11) / 0.12, (v.z - 0.02) / 0.15)); } return (1 - k) * 0.12; }
/** What these two may have: arms round only a couple. */
let folk = null; const holdsOf = (fr, bk) => { folk ??= JSON.parse(readFileSync(at("chars/chars.json"))).characters; const s = (x) => ({ ...folk[x], id: x }), pair = [...Array(60).keys()].some((i) => relation(s(bk), s(fr), i) === "couple"); return Object.keys(HOLDS).filter((k) => k !== "round" || pair); };
const seg = (a, b, c, d) => { let m = 9; for (let i = 0; i <= 10; i++) { const p = a.clone().lerp(b, i / 10), e = d.clone().sub(c), s = Math.max(0, Math.min(1, p.clone().sub(c).dot(e) / e.lengthSq())); m = Math.min(m, p.distanceTo(c.clone().addScaledVector(e, s))); } return m; };
/** How far (m) p is from the surface of the triangles T. */
function off(T, p) { let m = 9; const q = V(), t = new Triangle(); for (let i = 0; i < T.length; i += 3) m = Math.min(m, t.set(T[i], T[i + 1], T[i + 2]).closestPointToPoint(p, q).distanceTo(p)); return m; }

const SIDES = ["L", "R"], worst = {}, over = {}, most = (k, x, s) => { if (x > LIMIT[k]) { const j = `${k} | ${s.split(" on ")[0]}`; over[j] = Math.max(over[j] || 0, x); } if (!(worst[k]?.[0] >= x)) worst[k] = [x, s]; }, bad = {}, rig = C.rig();
const hugs = [0, 0]; let none = 0;
const LIMIT = { "skin in cloth cm": 1.6, "skin off cloth cm": 1, "far skin off cloth cm": 2, /* (the palm is at its place, but the wrist turns only as far as a wrist goes, so the hand lies up to 24 degrees off flat. Worst seen: near 0.7, univ_student behind rider; far, seen from beyond 8.5 m, 1.7, elder_f behind office_f; both on moto_kawasaki_ninja. Agreed 29 Dec; not to be loosened further without asking) */ "wrist bent deg": 45, "hand off cm": 2, "palm off cm": 4.5, "arm in front cm": 1.5, "arm in own cm": 2.5, "leg in front cm": 2.5, "arm in arm cm": 1.5, "shin in bike cm": 1.5, "head in head cm": 0, "bone turns deg": 14, "trunk in trunk cm": 1.5, "near trunk in trunk cm": 2, "elbow over shoulder": 2, "near hand off cm": 2, "near arm in cm": 1.5, "near arm in arm": 1, "near finger in cm": 1 };
let count = 0, asked = 0, fell = 0;
PACE.ms = 0; // (when the hands are measured must not hang on how fast this machine is)
for (const id of BIKES) {
  if (!C.manifest()?.vehicles?.[id]) await loadCatalogVehicle(id); const v = C.vehicle(id); assert.ok(v?.seats.seat2, id); v.object.rotation.order = "YXZ"; const kind = v.spec.class || "scooter";
  for (const [fr, bk, dz = 0, fdz = 0] of PAIRS) {
    const seat = fdz ? "seat2" : "seat", f = C.character(fr, { lod: 1 }), p = C.character(bk, { lod: 1 }); let first = null; if (fdz) { first = C.character("man", { lod: 1 }); C.mount(first, v); first.layer = npcLayer(first, rig); Object.assign(first.layer.st, { pose: "seat", dt: 1 / 30, living: { vehKind: kind, vehSteer: 0, vehSpeed: 8 } }); first.update(0.3); }
    C.mount(f, v, seat); f.object.position.z = fdz; if (first) { sitBehind(f, v, first, { id: 7, dz: fdz }); f.update(0.3); } else { f.layer = npcLayer(f, rig); Object.assign(f.layer.st, { pose: "seat", dt: 1 / 30, living: { vehKind: kind, vehSteer: 0, vehSpeed: 8 } }); }
    for (const hold of bk === "child" ? Object.keys(SHARES.child) : fr === "child" ? Object.keys(SHARES.carer) : holdsOf(fr, bk)) {
      C.mount(p, v, "seat2"); p.object.position.z = dz; const L = sitBehind(p, v, f, { id: 11, dz, hold }), name = `${hold}: ${bk} behind ${fr} on ${id}`; asked++; let was = null;
      for (let i = 0; i < 40; i++) {
        const bank = i < 12 ? 0 : i < 26 ? 0.35 : -0.3, brake = i > 30 ? 1 : 0, dt = i ? 1 / 30 : 0.5; v.object.position.set(3 + i * 0.3, 1, -4); v.object.rotation.set(0.03, 0.7, bank * Math.min(1, i / 16));
        first?.update(dt); if (f.layer.info) L.st && Object.assign(f.layer.st, { dt, bank, brake }); f.update(dt); Object.assign(L.st, { dt, bank, brake }); p.update(dt); v.object.updateMatrixWorld(true); const w = (c, n) => V().setFromMatrixPosition(c.object.getObjectByName(n).matrixWorld);
        const turn = ["spine", "head", "upperarm_L", "forearm_L", "upperarm_R", "forearm_R", "thigh_L"].map((n) => p.object.getObjectByName(n).quaternion.clone()); if (was && i > 2) turn.forEach((q, k) => most("bone turns deg", q.angleTo(was[k]) * 57.3, `${name} frame ${i} bone ${k}`)); was = turn;
        if (![1, 11, 25, 39].includes(i)) continue;
        const up = v.object.matrixWorld, un = up.clone().invert(), flat = (T) => T.map((x) => x.applyMatrix4(un)), P = (c, n) => w(c, n).applyMatrix4(un), front = flat(skinned(f, /^(hips|spine)/)), own = flat(skinned(p, /^(hips|spine)/)), legs = flat(skinned(f, /^(hips|thigh)/)), I = L.info(); // (all in the vehicle's frame)
        SIDES.forEach((s, k) => {
          const T = L.tgt[k], what = `${name} ${s} at ${i}`, A = P(p, `upperarm_${s}`), E = P(p, `forearm_${s}`), H = P(p, `hand_${s}`), K = P(p, `shin_${s}`), G = P(p, `thigh_${s}`), N = P(p, `foot_${s}`), tip = p.object.getObjectByName(`middle_1_${s}`) ? P(p, `middle_1_${s}`) : null;
          const hb = p.object.getObjectByName(`hand_${s}`), d = V(0, -HOLD[1] * hb.parent.getWorldScale(V()).y, 0).applyQuaternion(hb.getWorldQuaternion(p.object.quaternion.clone())).add(w(p, `hand_${s}`)).distanceTo(T.want) * 100; /* (the palm holds: the wrist lies where its ends let it) */ most("hand off cm", d, what); if (d > 2) (bad[name] ||= []).push(d.toFixed(1));
          const held = HOLDS[I.kind].hands[(I.swap && HOLDS[I.kind].swap) ? 1 - k : k]; if (/rail|edge/.test(held) && tip) most("wrist bent deg", tip.clone().sub(H).angleTo(H.clone().sub(E)) * 57.3, what); if (held === "waist" || held === "round" || held === "shoulder") most(held === "round" ? "palm off cm" : `palm off ${held}`, off(held === "shoulder" ? flat(skinned(f, /^(spine|upperarm)/)) : front, T.on.clone().applyMatrix4(un)) * 100, what);
          for (let u = 0; u <= 1; u += 0.125) { const x = A.clone().lerp(E, u), y = E.clone().lerp(H, u); most("arm in front cm", (inside(front, x) + 0.03) * 100, what); most("arm in front cm", (inside(front, y) + 0.025) * 100, what); if (u > 0.4) most("arm in own cm", (inside(own, x) + 0.03) * 100, what); most("arm in own cm", (inside(own, y) + 0.025) * 100, what); if (u > 0.3) { most("leg in front cm", (inside(legs, G.clone().lerp(K, u)) + 0.05) * 100, what); } }
          for (const s2 of SIDES) for (const [x, y, r] of [["upperarm", "forearm", 0.075], ["forearm", "hand", 0.065]]) most("arm in arm cm", (r - Math.min(seg(A, E, P(f, `${x}_${s2}`), P(f, `${y}_${s2}`)), seg(E, H, P(f, `${x}_${s2}`), P(f, `${y}_${s2}`)))) * 100, `${what} his ${x}_${s2}`);
          const R = railOf(v); for (let u = 0.35; u <= 1; u += 0.13) { const x = K.clone().lerp(N, u); most("shin in bike cm", (R.wide(x.z - R.seat.z, x.y) - Math.abs(x.x) + 0.04) * 100, what); }
        });
        if (i === 39) for (let t = 0; t < own.length; t += 11) most("trunk in trunk cm", inside(front, own[t]) * 100, name);
        const hd = (c) => V(0, 0.1, 0.02).applyMatrix4(c.object.getObjectByName("head").matrixWorld); most("head in head cm", heads(f, p) * 100, name);
      }
      count++; if (hold === "round") hugs[L.info().kind === "round" ? 0 : 1]++; const bare = L.info().kind === "thighs" && hold !== "thighs"; if (bare) none++; if (L.info().kind !== hold) { fell++; if (say) console.log(`${name}: too far, ${L.info().kind}`); } if (say) console.log(name, JSON.stringify(L.info(), (_, x) => (typeof x === "number" ? +x.toFixed(2) : x))); leave(p);
    }
    f.dispose(); p.dispose(); first?.dispose();
  }
  v.dispose();
}
/** How far each of the points Q is from the cloth T (corners of triangles), nearest first; − behind it. */
function skinOff(T, Q, out) {
  const F = Array.from({ length: T.length / 3 }, (_, i) => { const t = new Triangle(T[i * 3], T[i * 3 + 1], T[i * 3 + 2]); return [t, t.getMidpoint(V()), t.getNormal(V())]; }), a = V(), b = V(), R = new Ray();
  return Q.map((p) => { let m = 9, s = 1, w = 0; for (const [t, c, n] of F) { if (c.distanceTo(p) > m + 0.06) continue; t.closestPointToPoint(p, a); const d = a.distanceTo(p), u = b.copy(p).sub(a).dot(n); if (d < m - 1e-6 || (d < m + 1e-6 && Math.abs(u) > w)) { m = Math.min(m, d); w = Math.abs(u); s = u < 0 ? -1 : 1; } /* (nearest to an edge of two: the one that faces it more knows the side) */ } if (s < 0) { R.set(p, out); if (!F.some(([t]) => { const h = R.intersectTriangle(t.a, t.b, t.c, false, a); return h && h.distanceTo(p) < 0.15; })) s = 1; } /* (in it only with cloth over it: at a collar's open edge the nearest triangle does not know) */ return m * s; }).sort((x, y) => x - y);
}
// near: the whole figures of the same people stand on the older bones (people/follow.js), with arms of their own length: their hands lie at the same places, their arms are in nobody
if (existsSync(at("people/street-m29.gz")) && !process.env.ALL) {
  const [{ STREET }, { dress }, { Follow }, { kept }, { loadBase }] = await Promise.all(["faces", "figure", "follow", "keep", "street"].map((x) => import(`../people/${x}.js`))), file = async (p) => new Response(readFileSync(at(`people/${p}`))), D = await loadBase(file), I = D.D.bone, first = {};
  // one motorbike of every shape: its kind, how far behind the rider the pillion sits (7 cm steps) and how much higher or lower (6 cm steps)
  for (const [k, x] of Object.entries(catalogManifest().vehicles)) if (x.seats?.seat2 === "pillion") { const { seat: a, seat2: b } = x.anchors; first[[x.chassis === "scooter" || x.class === "scooter", Math.floor((a[2] - b[2]) / 0.07), Math.floor((b[1] - a[1]) / 0.06)]] ??= k; }
  for (const id of named.length ? BIKES : [BIKES[0], ...Object.values(first)]) {
  if (!C.manifest()?.vehicles?.[id]) await loadCatalogVehicle(id); const v = C.vehicle(id);
  for (const [fr, bk] of PAIRS.slice(0, 7)) for (const hold of bk === "child" ? ["waist"] : holdsOf(fr, bk)) {
    const make = async (x, seat) => { const s = STREET.find((q) => q.as.includes(x)), c = C.character(x, { lod: 1, hat: null }); C.mount(c, v, seat); return Object.assign(new Follow(c, dress(D.D, D.M, await kept(await file(`street-${s.id}.gz`)))), { c }); };
    const f = await make(fr, "seat"), p = await make(bk, "seat2"); f.c.layer = npcLayer(f.c, rig); Object.assign(f.c.layer.st, { pose: "seat", dt: 1 / 30, living: { vehKind: v.spec.class || "scooter", vehSteer: 0, vehSpeed: 8 } }); const L = sitBehind(p.c, v, f.c, { id: 11, hold }), name = `near, ${hold}: ${bk} behind ${fr} on ${id}`; f.c.trunk(); p.c.trunk();
    for (let i = 0; i < 45; i++) { f.c.update(1 / 30); Object.assign(L.st, { dt: 1 / 30, bank: Math.min(i, 19) / 60, brake: 0 }); p.c.update(1 / 30); v.object.updateMatrixWorld(true); for (const x of [f, p]) { x.frame(1 / 30, 0, false); x.pose(); } }
    const un = v.object.matrixWorld.clone().invert(), shirt = (q) => { const trunk = []; for (const x of q.fig.meshes) if (x.userData.kind === "wear" && !/^(trousers|shorts)$/.test(x.userData.name)) { const A = x.geometry.attributes, X = q.m.skin(A.position.array, A.skinIndex.array, A.skinWeight.array, null, undefined, null), J = x.geometry.index.array, arm = (i) => { let w = 0; for (let h = 0; h < 4; h++) if (/arm|hand|elbow|shoulder|clavicle|_\d_/.test(D.D.bones[A.skinIndex.array[i * 4 + h]][0])) w += A.skinWeight.array[i * 4 + h]; return w > 76; }; for (let t = 0; t < J.length; t += 3) if (![0, 1, 2].some((k) => arm(J[t + k]))) for (let k = 0; k < 3; k++) trunk.push(V().fromArray(X, J[t + k] * 3).applyMatrix4(un)); } return trunk; }, trunk = shirt(f), back = shirt(p);
    for (let t = 0; t < back.length; t += 23) most("near trunk in trunk cm", inside(trunk, back[t]) * 100, name);
    assert.ok(trunk.length > 300, "his clothes"); SIDES.forEach((s, k) => { const P = (n) => p.m.P[I[`${n}_${s}`]].clone(), what = `${name} ${s}`, [A, E, H] = ["upperarm", "forearm", "hand"].map(P); most("near hand off cm", H.distanceTo(L.tgt[k].p) * 100, what); if (L.info().kind === "shoulders") most("elbow over shoulder", (E.y - A.y) * 100, what); for (const x of [A, E, H]) x.applyMatrix4(un); if (L.info().kind === "round") for (const n of ["middle_1", "middle_2", "middle_3", "index_3", "pinky_3"]) most("near finger in cm", inside(trunk, P(n).applyMatrix4(un)) * 100, `${what} ${n}`); for (let u = 0; u <= 1; u += 0.125) { most("near arm in cm", (inside(trunk, A.clone().lerp(E, u)) + 0.03) * 100, what); most("near arm in cm", (inside(trunk, E.clone().lerp(H, u)) + 0.025) * 100, what); } });
    SIDES.forEach((s) => { const P = (q, n) => q.m.P[I[`${n}_${s}`]]; for (const s2 of SIDES) for (const [x, y] of [["upperarm", "forearm"], ["forearm", "hand"]]) for (const [u, w] of [["upperarm", "forearm"], ["forearm", "hand"]]) most("near arm in arm", (0.07 - seg(P(p, u), P(p, w), f.m.P[I[`${x}_${s2}`]], f.m.P[I[`${y}_${s2}`]])) * 100, `${name} ${s} his ${x}_${s2}`); });
    for (const near of [true, false]) { // the hand's own skin, near and then as the far figures: it lies on the cloth it holds, nine tenths of it not in it
      const kind = L.info().kind; if (!near) { for (const x of [f, p]) x.dispose(); for (let i = 0; i < 20; i++) { f.c.update(1 / 30); Object.assign(L.st, { dt: 1 / 30, bank: 0, brake: 0 }); p.c.update(1 / 30); v.object.updateMatrixWorld(true); } } if (/rail|edge|phone/.test(HOLDS[kind].hands)) continue; const on = surface((HOLDS[kind].hands[0] === "thigh" ? p : f).c);
      for (const s of SIDES) { const d = skinOff(on, surface(p.c, s), L.tgt[SIDES.indexOf(s)].out), what = `${near ? "near" : "far"} ${kind}: ${bk} behind ${fr} on ${id} ${s}`; most("skin in cloth cm", -d[Math.floor(d.length / 10)] * 100, what); if (kind !== "round") most(near ? "skin off cloth cm" : "far skin off cloth cm", d[0] * 100, what); }
    }
    leave(p.c); for (const x of [f, p]) x.c.dispose();
  }
  v.dispose(); }
}
for (const k in worst) console.log(k.padEnd(18), worst[k][0].toFixed(1).padStart(6), worst[k][0] > LIMIT[k] ? "BAD" : "ok ", worst[k][1]);
if (say) for (const [k, x] of Object.entries(over)) console.log("  over", k, x.toFixed(1)); // (each hold of each pair that is over a limit)
console.log(`${count} rides, ${Object.keys(bad).length} with a hand off, ${fell} of ${asked} too far for their hold`); for (const [k, x] of Object.entries(bad).slice(0, 12)) console.log("  ", k, x.join(" "));
for (const k in LIMIT) assert.ok(!worst[k] || worst[k][0] <= LIMIT[k], `${k}: ${worst[k]?.[0].toFixed(1)} > ${LIMIT[k]} (${worst[k]?.[1]})`);
assert.ok(hugs[0] >= (process.env.ALL ? 5 : 1) * hugs[1], `arms round: ${hugs[0]} reach, ${hugs[1]} do not`); // (a couple whose arms never reach would pass all of the above)
if (process.env.ALL) assert.ok(none < 0.12 * asked, `${none} of ${asked} have nothing to hold on to`);
console.log("pillion: ok");
