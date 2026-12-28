// node web/js/ext/game/physics/around.test.mjs: street.js in a place without a measured street: a motorbike and a car at the
// kerb of a slope, water that carries plastic and lets steel sink, a wall that comes in with its street tile
import assert from "node:assert/strict";
import fs from "node:fs";
import { BoxGeometry, Mesh, Object3D, PerspectiveCamera, Scene } from "../../../vendor/three/three.module.js";
const web = new URL("../../../../", import.meta.url); if (!fs.existsSync(new URL("assets/game/jolt/jolt-physics.wasm", web))) { console.log("around: skipped (no wasm: tools/store.py pull --web)"); process.exit(0); }
globalThis.document = { baseURI: web.href, documentElement: {} }; globalThis.fetch = async (u) => ({ json: async () => JSON.parse(fs.readFileSync(new URL(u))) });
const { createStreetPhysics } = await import("./street.js"), { occupancy } = await import("../world/place.js");
const slope = (x) => 100 + x * 0.12, occ = occupancy(), cam = new PerspectiveCamera(); let tile = false, held = 0;
const W = { surface: slope, water: (x, y) => (y > 20 ? slope(x) : null), block: { built: (x, y) => tile && x > 6 && x < 9 && y < -6, hit: () => false }, posts: () => [[-6, -6, 0.3]], weather: () => ({ rain: 0 }), space: { occ }, scene: new Scene(), camera: cam, setLoose() {}, solid: () => false, solidStill: () => false, bodyAt: () => false, occupant: () => null };
const lying = Math.atan(0.12), draw = (p) => { const o = new Object3D(); o.rotation.order = "YXZ"; const b = new Mesh(new BoxGeometry(0.14, 0.9, 1.9, 4, 16, 24)); b.position.y = 0.45; o.add(b); o.position.set(p.x, slope(p.x), -p.y); o.rotation.set(0, p.h + Math.PI / 2, p.kind === "scooter" ? -0.14 : 0); return o; };
const parked = [{ id: "p0", kind: "scooter", x: 3, y: 0, h: Math.PI / 2 }, { id: "p1", kind: "sedan", x: 0, y: 5, h: Math.PI / 2 }], objs = new Map(parked.map((p) => [p, draw(p)]));
const S = { world: W, px: 0, py: 0, ph: Math.PI / 2, vel: [0, 0], me: new Object3D(), foot: { v: 0 }, live: { parked, car: null, debris: { list: [] }, drawn: (p) => objs.get(p), holdParked() { held++; } } };
const P = await createStreetPhysics(S), dt = 1 / 30, all = () => [...P.bikes.values()], moved = () => all().filter((q) => q.moved), run = (s, f) => { for (let i = 0; i < s * 30; i++) { f?.(); P.step(dt); } };
run(4); assert.equal(all().length, 2, "both are bodies"); assert.equal(moved().length, 0, "nothing slides down by itself"); assert(held > 0 && parked.every((p) => p.body));
const [bike, car] = ["motorbike", "vehicle"].map((k) => all().find((b) => b.K.kind === k));
const hit = (b, j, up = 0.8) => P.struck({ kind: b.K.kind, id: b.id, p: [b.home.p[0], -b.home.p[2], b.home.p[1] + up], j, by: "hand" });
hit(bike, [160, 0, 0]); run(2); assert(bike.moved && parked[0].pose === bike.mesh, "it is drawn where its body is"); assert(Math.abs(bike.h.p[1] - slope(bike.h.p[0])) < 0.6, "on the slope");
S.px = -12; run(20); assert(!moved().length && !parked[0].pose && Math.hypot(...bike.h.p.map((c, i) => c - bike.home.p[i])) < 1e-6, "and home again");
hit(car, [60, 0, 0]); run(1.5); assert(Math.hypot(car.h.p[0] - car.home.p[0], car.h.p[2] - car.home.p[2]) < 0.05, "a shove moves no car");
tile = true; run(8); assert(P.stats.relaid > 0, "the tile's wall came in"); const n = P.stats.relaid; run(6); assert.equal(P.stats.relaid, n, "and nothing more is laid");
// in the water: a stool's plastic floats, steel lies at the bottom; both come to rest
const inWater = (density) => { const b = { h: P.E.make({ shape: P.E.shape("w", [{ box: [0.15, 0.15, 0.15] }]), kg: 2, p: [0, slope(0) + 1, -24], awake: true }), K: { density, back: 8, kind: "stool" }, q: {}, src: { give() {} }, home: { p: [0, slope(0) + 1, -24], q: [0, 0, 0, 1] }, moved: true, discs: () => [], way: { add() {}, spans: () => [] }, mesh: new Object3D(), t: 0, still: () => false }; P.bikes.set(b.q, b); S.px = 0; S.py = 16; run(7); const y = b.h.p[1] - slope(b.h.p[0]), rest = !P.E.active(b.h); P.bikes.delete(b.q); P.E.drop(b.h); return [y, rest]; };
const [plastic, r1] = inWater(920), [steel, r2] = inWater(7850); assert(plastic > -0.35 && plastic < 0.1 && r1, `plastic at ${plastic.toFixed(2)} ${r1}`); assert(steel < -0.8 && r2, `steel at ${steel.toFixed(2)} ${r2}`);
S.live.car = { st: { kind: "sedan", x: 30, y: 0, h: 0, vx: 0, vy: 0 } }; run(1); assert.equal(all().length, 0, "to a rider they are the crash code's"); S.live.car = null; run(2); assert.equal(all().length, 2);
P.dispose(); assert(parked.every((p) => !p.body)); console.log(`around: ok (slope ${(lying * 57.3).toFixed(0)}°, plastic ${plastic.toFixed(2)} m, steel ${steel.toFixed(2)} m, ${n} squares laid again)`);
