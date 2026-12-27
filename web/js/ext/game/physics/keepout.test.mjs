// node web/js/ext/game/physics/keepout.test.mjs: a bicycle and a car driven from all sides, straight and turning, at what stands loose in the street and at a parked car:
// no picture shows them in it (3 cm), and what is light still gives way
import assert from "node:assert/strict";
import fs from "node:fs";
import { gunzipSync } from "node:zlib";
import { Mesh, BufferGeometry, BufferAttribute, PerspectiveCamera, Scene, Object3D } from "../../../vendor/three/three.module.js";
const web = new URL("../../../../", import.meta.url); if (!fs.existsSync(new URL("assets/game/jolt/jolt-physics.wasm", web))) { console.log("keepout: skipped (no wasm: tools/store.py pull --web)"); process.exit(0); }
globalThis.document = { baseURI: web.href, documentElement: {} }; globalThis.fetch = async (u) => ({ json: async () => JSON.parse(fs.readFileSync(new URL(u))) });
const { createStreetPhysics } = await import("./street.js"), { occupancy } = await import("../world/place.js");
const b = gunzipSync(fs.readFileSync(new URL("assets/game/parked/honda_vision.glb.gz", web))), len = b.readUInt32LE(12), G = JSON.parse(b.subarray(20, 20 + len)), k = G.nodes.findIndex((q) => q.mesh != null), a = G.accessors[G.meshes[G.nodes[k].mesh].primitives[0].attributes.POSITION], v = G.bufferViews[a.bufferView];
const points = Array.from({ length: a.count }, (_, i) => [0, 1, 2].map((c) => { const o = 28 + len + (v.byteOffset || 0) + (a.byteOffset || 0) + i * (v.byteStride || 0); return (a.componentType === 5126 ? b.readFloatLE(o + 4 * c) : a.componentType === 5122 ? b.readInt16LE(o + 2 * c) / (a.normalized ? 32767 : 1) : b.readUInt16LE(o + 2 * c) / (a.normalized ? 65535 : 1)); }));
{ const n = G.nodes[k], s = n.scale || [1, 1, 1], t = n.translation || [0, 0, 0]; for (const p of points) for (let c = 0; c < 3; c++) p[c] = p[c] * s[c] + t[c]; }

const rows = Array.from({ length: 9 }, (_, i) => ["bikes", 10 + i * 0.65, 5, 0, 0, i, 0.1, 0.1, 0, 0]), taken = new Set(), geo = () => new Mesh(new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(9), 3)));
const carPts = [[-0.95, 0, -2.2], [0.95, 1.5, 2.2]], park = { lean() {}, rows: () => rows, model: (q) => (q[0] === "cars" ? { id: "car_toyota_vios", points: carPts } : { id: "honda_vision", points }), body: geo, take: (q) => taken.add(q), give: (q) => taken.delete(q) };
const small = ["stool", "table", "crate", "bin"].map((kind, i) => ({ kind, id: kind, x: 4 + i * 1.5, y: 12, z: 0, yaw: 0.3, ...{ stool: { w: 0.28, h: 0.3, d: 0.28 }, table: { w: 0.54, h: 0.5, d: 0.54 }, crate: { w: 0.5, h: 0.25, d: 0.36 }, bin: { w: 0.5, h: 0.95, d: 0.5 } }[kind] }));
const loose = { rows: () => small, body: geo, take: (q) => taken.add(q), give: (q) => taken.delete(q) }, cam = new PerspectiveCamera(); cam.position.set(10, 2, 4); cam.lookAt(12, 0, -5); cam.updateMatrixWorld(true);
const scene = (more = {}) => { const occ = occupancy(), W = { surface: () => 0, block: { built: () => false, hit: () => false }, weather: () => ({ rain: 0 }), space: { occ }, measured: { parked: park, loose }, scene: new Scene(), camera: cam, setLoose(f) { this.loose = f; }, solid: () => false, solidStill: () => false, bodyAt: () => false, occupant: () => null, ...more };
  return { world: W, px: 8, py: 5, ph: Math.PI / 2, vel: [0, 0], me: new Object3D(), foot: { v: 0 }, live: { parked: [], car: null, debris: { list: [] } } }; };
const { depth } = await import("../../../core/rules/solid.js"), { BODY } = await import("../drive/crash.js");
rows.length = 0; rows.push(["cars", 20, 0, 0, 0, 1, 0.1, 0.1, 0, 0]); const S = scene(), dt = 1 / 30; S.px = 12; S.py = 4; const P = await createStreetPhysics(S); for (let i = 0; i < 300; i++) P.step(dt);
let sd = 5, worst = 0, at = null, gave = 0, rides = 0; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647, reach = (st, b) => Math.max(...P.ground(b).map((o) => depth({ x: st.x, y: st.y, h: st.h, L: BODY[st.kind][0], W: BODY[st.kind][1] }, o)));
for (let n = 0; n < 60; n++) {
  const kind = n % 2 ? "sedan" : "bicycle", all = () => [...P.bikes.values()], T = all().sort((a, b) => (a.K.kind < b.K.kind ? -1 : 1)), o = T[n % T.length], [X, Y] = o.discs(o.home.p, o.home.q)[0], a = rnd() * 6.283, d = 4 + rnd() * 2, v = 2 + rnd() * 8, h = a + Math.PI + (rnd() - 0.5) * 0.5;
  const st = { kind, x: X + Math.cos(a) * d, y: Y + Math.sin(a) * d, h, mh: h, v, vx: v * Math.cos(h), vy: v * Math.sin(h), yawRate: n % 3 ? (rnd() - 0.5) * 3 : 0 }; if (T.some((b) => reach(st, b) > 0)) continue; rides++;
  S.live.car = { st }; for (let i = 0; i < 45; i++) { st.x += st.vx * dt; st.y += st.vy * dt; st.h += st.yawRate * dt; S.px = st.x; S.py = st.y; P.step(dt); for (const b of all()) if (!b.moved) { const e = reach(st, b); if (e > worst) { worst = e; at = `${kind} into ${b.K.kind}, ride ${n}, frame ${i}`; } } }
  if (all().some((b) => b.moved && b.K.kind !== "vehicle")) gave++; S.live.car = null; S.px = 12; S.py = 24; for (let i = 0; i < 1800 && (i < 10 || all().some((b) => b.moved)); i++) P.step(dt);
}
// slowly too: at 1 m/s it touches what is light, and pushes it
{ let slow = 0; const L = [...P.bikes.values()].filter((b) => b.K.foot).map((b) => b.id); for (const id of L) { const o = [...P.bikes.values()].find((b) => b.id === id), st = { kind: "bicycle", x: o.home.p[0] + 1.6, y: -o.home.p[2], h: Math.PI, mh: Math.PI, v: 1, vx: -1, vy: 0, yawRate: 0 }; S.live.car = { st }; S.px = st.x; S.py = st.y; P.step(dt); for (let i = 0; i < 60; i++) { st.x -= dt; S.px = st.x; P.step(dt); } if (o.moved) slow++; S.live.car = null; S.px = 12; S.py = 24; for (let i = 0; i < 1800 && (i < 10 || [...P.bikes.values()].some((b) => b.moved)); i++) P.step(dt); } assert.equal(slow, L.length, `${slow} of ${L.length} pushed at 1 m/s`); }
// and the row of parked motorbikes goes over before a scooter at 3 m/s: its wheels and bars are no box to stop at
{ rows.length = 0; for (let i = 0; i < 9; i++) rows.push(["bikes", 10 + i * 0.65, 5, 0, 0, i, 0.1, 0.1, 0, 0]); const R = scene(); R.px = 6; R.py = 5; const Q = await createStreetPhysics(R); for (let i = 0; i < 300; i++) Q.step(dt); const st = { kind: "scooter", x: 6, y: 5, h: 0, mh: 0, v: 3, vx: 3, vy: 0, yawRate: 0 }; R.live.car = { st }; for (let i = 0; i < 70; i++) { st.x += st.vx * dt; st.y += st.vy * dt; R.px = st.x; R.py = st.y; Q.step(dt); } const n = [...Q.bikes.values()].filter((b) => b.moved).length; assert(n >= 2, `${n} of the row moved`); }
assert(rides > 40 && gave > 20, `${gave} of ${rides} rides moved something`); assert(worst <= 0.031, `${worst.toFixed(2)} m: ${at}`);
console.log(`keepout: ok (${rides} rides, ${worst.toFixed(3)} m at most, ${gave} knocked something over)`); process.exit(0);
