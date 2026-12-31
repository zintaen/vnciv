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
// ridden over a quay into the river: both fly, the car floats some seconds and fills, both lie at the bottom under the water
S.px = 0; S.py = 14; const [two, four] = parked; Object.assign(two, { x: -4, y: 17, loose: true }); Object.assign(four, { x: 3, y: 17 }); for (const p of parked) objs.set(p, draw(p)); run(1);
assert(!P.launch({ kind: "sedan", x: 0, y: 17 }), "nothing drawn: false"); for (const p of parked) assert(P.launch(p, { v: [0, 1, -7], z: 0.5 }), `${p.kind} is a body`); assert(!two.loose && moved().length === 2);
const under = (p) => { const b = P.bikes.get(p); return b.h.p[1] - slope(b.h.p[0]); }, y1 = under(two); P.step(dt); assert(under(two) < y1 + 0.06 && under(two) > 0.4, "it leaves the edge in the air"); run(3); const float = under(four); assert(parked.every((p) => P.bikes.get(p).h.p[2] < -20), "out over the water"); assert(float > -0.8 && float < -0.2, `the car floats: ${float.toFixed(2)}`);
S.py = 22; const low = [0, 0]; run(30, () => parked.forEach((p, i) => { low[i] = Math.min(low[i], P.bikes.has(p) ? under(p) : 0); })); assert(low[0] < -0.4 && low[1] < -1, `at the bottom: ${low.map((v) => v.toFixed(2))}`); assert(parked.every((p) => !p.pose), "and time brings them back to the edge");
S.live.car = { st: { kind: "sedan", x: 30, y: 0, h: 0, vx: 0, vy: 0 } }; run(1); assert.equal(all().length, 0, "to a rider they are the crash code's"); S.live.car = null; run(2); assert.equal(all().length, 2);
P.dispose(); assert(parked.every((p) => !p.body));
{ // on foot: a blow bursts a shop's clay pot, sends a plastic stool off whole, and both stand there again
  const { putAsset } = await import("../assets.js"), { setClay } = await import("../world/knock.js"), { createDebris } = await import("../world/debris.js"), { frontDiscs } = await import("../world/place.js"), { BufferAttribute } = await import("../../../vendor/three/three.module.js"), { mergeGeometries } = await import("../../../vendor/three/addons/utils/BufferGeometryUtils.js");
  setClay(JSON.parse(fs.readFileSync(new URL("data/game/physics.json", web))));
  const box = (w, h, y, tint) => { const g = new BoxGeometry(w, h, w).translate(0, y, 0); g.clearGroups(); g.setAttribute("tint", new BufferAttribute(new Float32Array(24).fill(tint), 1)); return g; };
  putAsset("pot_plant", mergeGeometries([box(0.4, 0.4, 0.2, 1), box(0.3, 0.5, 0.66, 0)])); putAsset("stool_plastic", box(0.3, 0.3, 0.15, 0));
  const occ = occupancy(), scene = new Scene(), kitThings = [["pot_plant", 0, 2], ["stool_plastic", 3, 2]].map(([name, x, y]) => ({ name, x, y, yaw: 0, down: false })), { getAsset } = await import("../assets.js"); for (const t of kitThings) occ.add(`front:${t.name}`, frontDiscs([t.name, t.x, t.y, 0]));
  const pull = (t) => { t.down = true; const held = occ.take(t.x, t.y, 0.5, (k) => k.startsWith("front:")); return { name: t.name, x: t.x, y: 0, z: -t.y, yaw: 0, g: getAsset(t.name).geometry, mesh: (g) => new Mesh(g), back: () => { t.down = false; for (const d of held) occ.add(d[3], [d]); } }; };
  const near = (b, t) => Math.abs(t.x - b.x) < b.L / 2 + 0.2 && Math.abs(t.y - b.y) < b.W / 2 + 0.2, debris = createDebris(scene, { ground: () => 0 });
  const W = { surface: () => 0, water: () => null, block: { built: () => false, hit: () => false }, posts: () => [], weather: () => ({ rain: 0 }), space: { occ }, scene, camera: cam, setLoose() {}, solid: () => false, solidStill: () => false, bodyAt: () => false, occupant: () => null, isDown: (n, x, y) => kitThings.some((t) => t.down && t.name === n && Math.hypot(t.x - x, t.y - y) < 0.1),
    loosen: (b, v, look) => kitThings.filter((t) => !t.down && near(b, t)).map((t) => (look ? { name: t.name, x: t.x, y: t.y, z: 0, yaw: 0 } : pull(t))) };
  const S = { world: W, px: 0, py: 0, ph: 0, vel: [0, 0], me: new Object3D(), foot: { v: 0 }, live: { parked: [], car: null, debris, drawn: () => null, holdParked() {} } }, P2 = await createStreetPhysics(S), run = (s) => { for (let i = 0; i < s * 30; i++) { P2.step(1 / 30); debris.update(1 / 30, S.px, -S.py); } };
  run(4); assert.equal(P2.bikes.size, 2, "a pot and a stool stand"); const shards = () => debris.splinters.filter((q) => q.t > 0).length, hit = (x, J) => P2.blow({ p: [x, 1.2, 0.5], dir: [0, 1, 0], J, r: 1.5 });
  W.kept = () => true; assert.equal(hit(0, 12000), null); assert(!shards() && !kitThings[0].down, "what is kept holds"); W.kept = null;
  assert.equal(hit(0, 60)[0].state === "broken", false); assert.equal(shards(), 0, "a tap breaks no pot"); run(25); assert(!kitThings[0].down && P2.bikes.size === 2);
  const pot = hit(0, 12000); assert.equal(pot.length, 1); assert.equal(pot[0].state, "broken"); assert.equal(shards(), 48); assert.equal(debris.list.length, 1, "its plant falls out"); run(1); assert.equal(P2.bikes.size, 1, "no body stands where nothing is"); assert(!occ.hit(0, 2, 0.1), "nor holds its ground");
  const stool = hit(3, 12000); assert.equal(stool[0].state, "pushed", "plastic springs back"); assert.equal(shards(), 48); run(0.5); assert([...P2.bikes.values()][0].moved);
  S.px = 60; run(40); S.px = 0; run(4); assert(!kitThings.some((t) => t.down) && !shards() && !debris.list.length && P2.bikes.size === 2 && [...P2.bikes.values()].every((b) => !b.moved), "both as before"); assert(occ.hit(0, 2, 0.1));
  P2.dispose();
}
{ // a bike knocked out of the traffic is, for whoever asks its row, where its body has got to; time brings the row home with it; struck anew or taken by hand it stays where it is
  const { kerb } = await import("./around.js"), src = kerb({ live: { parked: [], holdParked() {} } }, {}, () => {}, null), m = new Object3D(), row = (o) => ({ x: 1, y: 2, h: 0.3, ...o });
  m.position.set(4, 0.2, -6); m.rotation.y = 1; for (const [how, x, y] of [[{}, 1, 2], [{ loose: true }, 4, 6], [{ hand: {} }, 4, 6]]) { const p = row({ felled: true }); src.moved(p, m); src.follow(p, m); assert(p.x === 4 && p.y === 6 && Math.abs(p.h - (1 - Math.PI / 2)) < 1e-6, `it follows: ${p.x} ${p.y} ${p.h}`); Object.assign(p, how); src.give(p); assert(p.x === x && p.y === y && !p.pose && !p.from, `${JSON.stringify(how)}: ${p.x} ${p.y}`); }
  const p = row(); src.moved(p, m); src.follow(p, m); assert(p.x === 1, "one at the kerb that was only nudged keeps its place"); }
console.log(`around: ok (slope ${(lying * 57.3).toFixed(0)}°, plastic ${plastic.toFixed(2)} m, steel ${steel.toFixed(2)} m, ${n} squares laid again)`);
