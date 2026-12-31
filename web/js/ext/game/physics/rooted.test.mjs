// node web/js/ext/game/physics/rooted.test.mjs: what the street tiles hold: a stall answers a push; a tree and a post stand
// against a walk and a slow car, bend, break under a fast one, lie, and stand again as they were
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { Box3, Mesh, Object3D, PerspectiveCamera, Quaternion, Scene, Vector3 } from "../../../vendor/three/three.module.js";
const web = new URL("../../../../", import.meta.url); if (!fs.existsSync(new URL("assets/game/jolt/jolt-physics.wasm", web))) { console.log("rooted: skipped (no wasm: tools/store.py pull --web)"); process.exit(0); }
const CLOCK = +(process.env.CLOCK || 1), real = performance.now.bind(performance); performance.now = () => real() * CLOCK; // (a slow computer: it lays its ground in smaller slices, and a tree before a bus went 1.5 m up there)
globalThis.document = { baseURI: web.href, documentElement: {} }; globalThis.fetch = async (u) => ({ json: async () => JSON.parse(fs.readFileSync(new URL(u))) });
const { createStreetPhysics } = await import("./street.js"), { occupancy } = await import("../world/place.js");
const occ = occupancy(), box = (w, h) => new Box3(new Vector3(-w / 2, 0, -w / 2), new Vector3(w / 2, h, w / 2)); let out = 0;
const F = [["thing", 4, 0, 1.2, 1.4], ["trunk", 0, 8, 5, 9], ["trunk", 9, 8, 6, 16], ["post", -8, 4, 0.4, 7]].map(([cls, x, y, w, h], i) => ({ key: `k${i}`, cls, name: `n${i}`, x, y, r: cls === "trunk" ? 0.35 : cls === "post" ? 0.2 : 0.6,
  make: (o) => Object.assign(o, { alive: () => true, size: () => box(w, h), stands: () => [new Vector3(x, 0, -y), new Quaternion(), new Vector3(1, 1, 1)], hold() {}, fell() { o.down = true; }, rise() { o.down = false; }, lift: () => (out++, o.own = new Mesh()), back: () => { if (o.own) out--; o.own = null; } }) }));
const W = { surface: () => 0, water: () => null, block: { built: () => false, hit: () => false }, posts: () => F.filter((f) => f.cls !== "thing").map((f) => [f.x, f.y, f.r]), fixtures: () => F, weather: () => ({ rain: 0 }), solid: () => false, solidStill: () => false, bodyAt: () => false, occupant: () => null, setLoose() {}, scene: new Scene(), camera: new PerspectiveCamera(), space: { occ }, measured: null };
const S = { world: W, px: 0, py: 0, ph: 0, vel: [0, 0], me: new Object3D(), foot: { v: 0 }, live: { parked: [], car: null, debris: { list: [] }, drawn: () => null, holdParked() {} } };
const P = await createStreetPhysics(S), run = (s) => { for (let i = 0; i < s * 30; i++) P.step(1 / 30); }, all = () => [...P.bikes.values()], by = (k) => all().find((b) => b.K.kind === k); run(4);
assert.deepEqual(all().map((b) => b.K.kind), ["stall"], "a stall is a body, what is rooted is not"); assert.equal(all().filter((b) => b.moved).length, 0);
P.struck({ kind: "stall", id: by("stall").id, p: [4, 0, 1], j: [by("stall").h.kg * 2.5, 0, 0], by: "hand" }); run(1); assert(by("stall").moved && out === 1, "it goes");
const car = { kind: "sedan", m: 1320 }, meet = (x, y, a, v) => P.meetPost(x, y, a, v, [0, 1]), tip = (b) => { const [x, , z] = b.h.q; return Math.round(Math.acos(1 - 2 * (x * x + z * z)) * 57.3); };
{ const r = meet(-8, 4, car, 5.6); run(1); assert(!r.down && r.keeps === 0 && Math.abs(tip(by("post")) - 34) < 3, `a lamp post bends at 20 km/h: ${tip(by("post"))}`); assert(!F[3].down, "and holds its ground"); run(12); assert.equal(all().filter((b) => b.moved).length, 0, "straight again"); assert.equal(out, 0); run(6); }
assert.equal(meet(0, 8, car, 1).bend, 0, "a tree stands against a slow car"); assert(!meet(9, 8, car, 14).down, "a big one against a fast one"); run(20);
W.kept = () => true; assert(!meet(-8, 4, car, 14).bend, "one that belongs to a heritage site takes no mark"); W.kept = null;
P.struck({ kind: "stall", id: by("stall").id, p: [4, 0, 1], j: [by("stall").h.kg * 2.5, 0, 0], by: "hand" }); run(0.5);
const { keeps, down } = meet(0, 8, car, 25); assert(down && keeps > 0.2 && keeps < 1, `it breaks: ${keeps}`); const lamp = meet(-8, 4, car, 13.9); assert(lamp.down && Math.abs(lamp.keeps * 50 - 40) < 2, "a lamp post gives sooner");
run(4);
const up = (b) => { const [x, , z] = b.h.q; return 1 - 2 * (x * x + z * z); }, t = by("tree"), p = by("post"), lean = [up(t), up(p)]; assert(lean.every((c) => c < 0.5), `they lie: ${lean.map((c) => c.toFixed(2))}`); assert(t.discs(t.h.p, t.h.q).length > 4, "walkers go round the stem"); assert.equal(out, 3);
run(25); assert.equal(all().filter((b) => b.moved).length, 0, "up again"); assert.equal(out, 0, "drawn where they were"); run(6); assert.deepEqual(all().map((b) => b.K.kind), ["stall"], "rooted again"); assert(F.every((f) => !f.down));
{ // one entry for the hero's blows: by the reach, the way and the energy; nothing behind a wall, nothing kept
  const Z = (a) => a.map((q) => `${q.kind}:${q.state}`).sort().join(); assert.deepEqual(P.blow({ p: [4, 3, 1], dir: [0, -1, 0], J: 12e3, r: 1.3 }), [], "out of reach");
  assert.equal(Z(P.blow({ p: [4, 0.9, 1], dir: [0, -1, 0], J: 12e3, r: 1.3 })), "stall:broken"); assert.equal(Z(P.blow({ p: [-8, 4.8, 1], dir: [0, -1, 0], J: 12e3, r: 1.3 })), "post:bent"); run(30);
  assert.deepEqual(P.blow({ p: [0, 4, 1], dir: [0, -1, 0], J: 5e5, r: 6 }), [], "behind him"); assert.equal(Z(P.blow({ p: [0, 4, 1], dir: [0, 1, 0], J: 5e5, r: 6 })), "tree:down"); run(30);
  W.block.ray = () => 0.4; assert.deepEqual(P.blow({ p: [0, 4, 1], dir: [0, 1, 0], J: 5e5, r: 6 }), [], "behind a wall"); delete W.block.ray; W.kept = () => true; assert.equal(P.blow({ p: [0, 4, 1], dir: null, J: 5e5, r: 9 }), null); W.kept = null;
}
{ // struck hard by the hero a tree turns about its foot: the foot stays where it stands; before a bus it goes along, on the ground
  for (const [a, far] of [[{ kind: null, m: 1e4 }, 0.5], [{ kind: "bus", m: 16e3 }, 20]]) {
    run(30); assert(P.meetPost(0, 8, a, 16, [0, 1]).down); let hi = 0, off = 0; const b = by("tree"); for (let i = 0; i < 150; i++) { run(1 / 30); hi = Math.max(hi, b.h.p[1]); off = Math.max(off, Math.hypot(b.h.p[0] - b.home.p[0], b.h.p[2] - b.home.p[2])); }
    assert(up(b) < 0.5 && hi < 0.6 && off < far, `the foot stays down: ${hi.toFixed(2)} m up, ${off.toFixed(2)} m away`); run(30); assert.equal(all().filter((q) => q.moved).length, 0, "and up again");
  }
}
{ // a post that comes after its ground was laid (a street tile's, on a slow computer) stops a ball too, and nothing is laid again after that
  run(6); const n = P.stats.relaid, thrown = () => { const b = P.E.make({ shape: P.E.shape("ball", [{ ball: 0.15 }]), kg: 2, p: [-4, 0.8, -12], awake: true, solid: true, friction: 0.8 }); P.E.setVelocity(b, [-5, 0, 0]); run(0.6); P.E.read(b); const x = b.p[0]; P.E.drop(b); return x; };
  assert(thrown() < -5.5, "nothing there yet"); F.push({ ...F[3], key: "late", x: -5.4, y: 12 }); run(6); assert(thrown() > -5.4, "the late post holds"); const m = P.stats.relaid; assert.equal(m, n + 1); run(6); assert.equal(P.stats.relaid, m, "laid once");
}
{ // its street tile leaves while it lies about: what was made for it goes too
  run(30); assert.equal(out, 0); P.struck({ kind: "stall", id: by("stall").id, p: [4, 0, 1], j: [by("stall").h.kg * 2.5, 0, 0], by: "hand" }); run(0.5); assert.equal(out, 1); F[0].alive = () => false; F.shift(); run(0.5); assert.equal(out, 0, "no mesh is left behind"); }
P.dispose(); console.log(`rooted: ok (the tree keeps ${(keeps * 100).toFixed(0)} % of the car's speed going, leans ${lean.map((c) => Math.round(Math.acos(c) * 57.3)).join("°, ")}°)`);
if (CLOCK === 1) for (const k of [5, 10]) execFileSync(process.execPath, [new URL(import.meta.url).pathname], { env: { ...process.env, CLOCK: k }, stdio: ["ignore", "ignore", "inherit"] });
