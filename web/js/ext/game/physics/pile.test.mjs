// node web/js/ext/game/physics/pile.test.mjs [-v] [old]: two-wheelers struck into one another, onto one that lies, onto one that stands: they lie on
// each other, and what is DRAWN of one never goes through the other, while they fall, lie and go back. Measured on the models' own
// triangles (web/dev/meshcross.js), not on the bodies: those were what the older check asked, and it saw nothing (clip 64). old: flat boxes that slide apart, clip: flat boxes, as on clip 64 (it must see that)
import assert from "node:assert/strict";
import fs from "node:fs";
import { Object3D, PerspectiveCamera, Scene, Vector3 } from "../../../vendor/three/three.module.js";
import { cross, depthOf, trianglesOf } from "../../../../dev/meshcross.js";
const web = new URL("../../../../", import.meta.url), say = process.argv.includes("-v"), clip = process.argv.includes("clip"), old = clip || process.argv.includes("old");
if (!["assets/game/jolt/jolt-physics.wasm", "assets/game/vehicles/veh-honda_vision.glb.gz", "assets/game/chars/people-lod1.glb.gz"].every((f) => fs.existsSync(new URL(f, web)))) { console.log("pile: skipped (no wasm or no vehicles: they are on the CDN)"); process.exit(0); }
globalThis.self = globalThis; // (three reads a picture through it)
const C = await import("../chars.js"), { loadCatalogManifest, loadCatalogVehicle } = await import("../vehicles_catalog.js"), blind = console.error; console.error = (...a) => /texture/.test(a[0]) || blind(...a); C.configure({ base: web.href, fetch: async (u) => new Response(fs.readFileSync(new URL(u))) }); C.setCharQuality("real"); await C.loadChars(); await loadCatalogManifest();
/** [name, models, the second's place beside the first (forward, left, turn), what strikes each: (to its left m/s, forward m/s) or null: it stands] */
const CASES = [
  ["side by side, one onto the other", ["honda_vision", "honda_vision"], [0, 0.95, 0], [[2.6, 0], null]],
  ["both the same way", ["honda_vision", "honda_wave_rs"], [0.3, 0.95, 0.15], [[3, 1], [1.2, 0]]],
  ["across one another", ["honda_wave_rs", "honda_vision"], [0.2, 1.8, 1.57], [[3.5, 0], [0.5, 1.5]]],
  ["head to tail", ["honda_vision", "yamaha_sirius"], [0.1, 1.2, 3.14], [[3, 0], [3, 0]]],
  ["the later one onto one that lies", ["honda_vision", "honda_vision"], [0, 2.6, 0.4], [[5.5, 0], [2.2, 0]]],
  ["ridden into from behind", ["honda_vision", "honda_wave_rs"], [2.3, 0.15, 0.1], [[0.6, 8], [-0.5, 1]]],
  ["pushed over at speed, close together", ["honda_vision", "honda_vision"], [0.4, 0.75, 0.1], [[5, 5], [0.4, 4]]],
  ["ridden into its side", ["honda_wave_rs", "honda_vision"], [2.1, 0.2, 1.57], [[0.5, 7], [0.5, 1]]],
  ["the simple ones the traffic is drawn with", ["underbone", "scooter"], [0.1, 0.95, 0.1], [[2.6, 0], [0.8, 0]]],
  ["two simple ones apart, one to each side", ["underbone", "underbone"], [0, 6, 0], [[2.6, 0], [-2.6, 0]]],
  ["a bicycle and a scooter", ["bike_btwin", "honda_vision"], [0.2, 0.9, 0.1], [[2.6, 0], [-2, 0]]],
  ["pulled off at ten pictures a second", ["honda_vision", "honda_wave_rs"], [0.1, 0.95, 0.1], [[2.6, 0], [0.8, 0]]],
  ["with parts that stick out under them (a bicycle's stand, a wide folded stand)", ["bicycle", "moto_vinfast_feliz_s"], [0, 6, 0], [[-2.6, 0], [-2.6, 0]]],
];
const made = []; for (const [, models] of CASES) { const m = []; for (const id of models) { if (!C.manifest()?.vehicles?.[id]) await loadCatalogVehicle(id); const v = C.vehicle(id); v.object.rotation.order = "YXZ"; m.push(v); } made.push(m); } // (before there is a document: their lamps would paint on a canvas)
globalThis.document = { baseURI: web.href, documentElement: {} }; globalThis.fetch = async (u) => ({ json: async () => JSON.parse(fs.readFileSync(new URL(u))) }); performance.now = () => 0; // (the ground is laid at once)
const { createStreetPhysics } = await import("./street.js"), { occupancy } = await import("../world/place.js"), { mirrorUnder } = await import("../drive/dents.js"), { createVehicleHealth } = await import("../drive/damage.js"), { apart, setLoose, stepLoose, BODY } = await import("../drive/crash.js");
const KIND = { underbone: "underbone", scooter: "scooter", honda_vision: "scooter", honda_wave_rs: "underbone", yamaha_sirius: "underbone", bike_btwin: "bicycle", bicycle: "bicycle", moto_vinfast_feliz_s: "scooter" }, dt = 1 / 30, bad = [];
for (const [n, [name, models, [f, l, turn], blows]] of CASES.entries()) { if (process.env.ONLY && +process.env.ONLY !== n) continue;
  const h = 0.4, c = Math.cos(h), s = Math.sin(h), parked = [], drawn = new Map();
  for (const [i, m] of models.entries()) { const p = { id: `b${i}`, visualId: m, kind: KIND[m], x: i ? c * f - s * l : 0, y: i ? s * f + c * l : 0, h: h + (i ? turn : 0), fall: 0 }; parked.push(p); drawn.set(p, made[n][i]); }
  const draw = () => { for (const [p, v] of drawn) { const o = v.object; if (p.pose) { o.position.copy(p.pose.position); o.quaternion.copy(p.pose.quaternion); if (mirrorUnder((p.health ||= createVehicleHealth(p.kind)), p.pose.quaternion)) v.setDamage?.(p.health); v.setKickstand?.(!p.felled, true); continue; } const k = p.fall; o.position.set(p.x, k ? Math.max(0, 0.49 * Math.abs(Math.sin(k)) - 0.57 * Math.cos(k)) * BODY[p.kind][1] : 0, -p.y); o.rotation.set(0, p.h + Math.PI / 2, k ? (v.setKickstand?.(false, true), k) : v.setKickstand?.(true, true) ?? 0); } }; // (live.js drawParked)
  const W = { surface: () => 0, water: () => null, block: { built: () => false, hit: () => false }, posts: () => [], weather: () => ({ rain: 0 }), space: { occ: occupancy() }, scene: new Scene(), camera: new PerspectiveCamera(), setLoose() {}, solid: () => false, solidStill: () => false, bodyAt: () => false, occupant: () => null };
  const S = { world: W, px: -6, py: 0, ph: 0, vel: [0, 0], me: new Object3D(), foot: { v: 0 }, live: { parked, car: null, debris: { list: [] }, drawn: (p) => drawn.get(p)?.object, holdParked() {}, uidOf: () => 1 } };
  const P = await createStreetPhysics(S); draw(); for (let i = 0; i < 90; i++) { P.step(dt); draw(); }
  const before = depthOf(...parked.map((p) => trianglesOf(drawn.get(p).object, Vector3))); parked.forEach((p, i) => { const b = blows[i]; if (b) setLoose(p, -Math.sin(p.h) * b[0] + Math.cos(p.h) * b[1], Math.cos(p.h) * b[0] + Math.sin(p.h) * b[1], 0.3, Math.hypot(...b)); });
  if (name.startsWith("pulled")) { // (once a picture it was 0.42 m in the second instead of 0.65: a slow computer never got it clear)
    if (!old) { for (let i = 0; i < 150; i++) P.step(dt); const p = parked[1], x0 = p.pose.position.clone(), d = [-Math.sin(p.h), Math.cos(p.h)]; for (let i = 0; i < 10; i++) { P.tug(p, d); P.step(0.1); } const m = Math.hypot(p.pose.position.x - x0.x, p.pose.position.z - x0.z); if (say) console.log(name, "| m in a second", m.toFixed(2)); if (m < 0.55) bad.push(`${name}: only ${m.toFixed(2)} m in a second`); 
      let up = 0; const y0 = p.pose?.position.y; for (let i = 0; i < 40 && p.pose; i++) { P.tug(p, [-d[0], -d[1]]); P.step(0.1); up = Math.max(up, p.pose.position.y - y0); } if (say) console.log(name, "| m up while it is pulled against the other", up.toFixed(2)); if (up > 0.35) bad.push(`${name}: it floats ${up.toFixed(2)} m up while they pull`); } // (it rose as long as somebody pulled, over their head)
    if (!old) { const held = () => W.space.occ.near(0, 0, 6, (k) => k === "physics").length, lay = held(); parked.length = 0; for (let i = 0; i < 30; i++) P.step(1 / 30); // (lifted and ridden off: the ground they lay on is free. It was not, and the rider stood in his own bike's place for good)
      if (say) console.log(name, "| spots while they lie", lay, "and once they are gone", held()); if (!lay || held()) bad.push(`${name}: ${lay} spots while they lie, ${held()} once they are gone`); }
    P.dispose(); continue; }
  let worst = 0, when = 0, frames = 0, still = 0, low = 0, lowAt = 0, t = 0, seen = ""; const way = [];
  for (; t < 24 && (t < 5 || parked.some((p) => p.pose || p.loose)); t += dt) {
    if (old) for (const p of parked) { if (p.loose) { stepLoose(p, dt); if (!clip) apart(p, parked.filter((q) => q !== p), dt); } } else P.step(dt);
    draw(); if (Math.round(t * 30) % 3) continue; const now = parked.map((p) => { const o = drawn.get(p).object; return [...o.position.toArray(), ...o.quaternion.toArray()].map((v) => v.toFixed(3)); }).join(); if (now === seen) continue; seen = now; // (nothing moved: measured already)
    const T = parked.map((p) => trianglesOf(drawn.get(p).object, Vector3)), d = depthOf(...T, 0.12); way.push(d.toFixed(2)); if (d > 0.03) frames++; if (d > worst) [worst, when] = [d, t]; if (d > 0.11) break; // (one lies in the other)
    if (process.env.WHERE) { const c = cross(...T); parked.forEach((p, k) => { const o = drawn.get(p).object, L = (x) => o.worldToLocal(new Vector3(...x)).toArray().map((v) => +v.toFixed(2)); let m = 1; for (let i = 1; i < T[k].length; i += 3) if (m === 1 || T[k][i] < T[k][m]) m = i; if (T[k][m] < -0.04) console.log(t.toFixed(1), p.id, "low", T[k][m].toFixed(2), L([T[k][m - 1], T[k][m], T[k][m + 1]])); if (d > 0.015) console.log(t.toFixed(1), p.id, "cross", d.toFixed(3), L(c.at)); }); }
    for (const X of T) for (let i = 1; i < X.length; i += 3) if (X[i] < low) [low, lowAt] = [X[i], t]; if (t < 4) still = parked.map((p) => { const o = drawn.get(p).object, u = new Vector3(0, 1, 0).applyQuaternion(o.quaternion); return [o.position.x, -o.position.z, o.position.y, Math.acos(u.y) * 57.3].map((v) => +v.toFixed(2)); });
  }
  if (say) console.log(name, "| before", before.toFixed(2), "| worst", worst.toFixed(3), "at", when.toFixed(1), "s, over 3 cm in", frames, "of", way.length, "| into the ground", low.toFixed(2), "at", lowAt.toFixed(1), "| then", JSON.stringify(still), "| home after", t.toFixed(1), "\n  ", way.slice(0, 60).join(" "));
  if (worst > 0.03) bad.push(`${name}: ${worst.toFixed(2)} m at ${when.toFixed(1)} s`); if (!clip && low < -0.045) bad.push(`${name}: ${(-low).toFixed(2)} m into the ground at ${lowAt.toFixed(1)} s`); P.dispose();
}
assert.deepEqual(bad, [], "nothing of one goes through the other"); console.log("pile: ok");
