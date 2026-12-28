// node web/js/ext/game/physics/broken.test.mjs: the engine breaks while the street is open: what was thrown stands again, the frame goes on, it starts anew once
// and then the player is asked; who leaves can leave. A blow lands also while the ground farther off is still being laid. Every post stops a ball.
import assert from "node:assert/strict";
import fs from "node:fs";
import { Box3, Mesh, Object3D, PerspectiveCamera, Quaternion, Scene, Vector3 } from "../../../vendor/three/three.module.js";
const web = new URL("../../../../", import.meta.url); if (!fs.existsSync(new URL("assets/game/jolt/jolt-physics.wasm", web))) { console.log("broken: skipped (no wasm: tools/store.py pull --web)"); process.exit(0); }
globalThis.document = { baseURI: web.href, documentElement: {} }; globalThis.location = { search: "" }; globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }; globalThis.fetch = async (u) => ({ json: async () => JSON.parse(fs.readFileSync(new URL(u))) });
const { registered } = await import("../registry.js"); await import("../features/physics.js"); const { occupancy } = await import("../world/place.js"), { blow } = await import("../hero/blow.js"), F = registered("feature").find((f) => f.id === "physics");
let out = 0; const occ = occupancy(), stall = { key: "k", cls: "thing", name: "n", x: 0, y: 1.5, r: 0.6, make: (o) => Object.assign(o, { alive: () => true, size: () => new Box3(new Vector3(-0.6, 0, -0.6), new Vector3(0.6, 1.4, 0.6)), stands: () => [new Vector3(0, 0, -1.5), new Quaternion(), new Vector3(1, 1, 1)], hold() {}, fell() {}, rise() {}, lift: () => (out++, new Mesh()), back: () => out-- }) };
const W = { surface: () => { const t = performance.now(); while (performance.now() - t < 0.004); return 0; }, water: () => null, block: { built: () => false, hit: () => false }, posts: () => [], fixtures: () => [stall], weather: () => ({ rain: 0 }), solid: () => false, solidStill: () => false, bodyAt: () => false, occupant: () => null, setLoose() {}, scene: new Scene(), camera: new PerspectiveCamera(), space: { occ }, measured: null };
const said = [], S = { world: W, px: 0, py: 0, ph: 0, vel: [0, 0], me: new Object3D(), foot: { v: 0 }, toast: (m, a) => { said.push(a); return { remove() {} }; }, live: { parked: [], car: null, debris: { list: [] }, drawn: () => null, holdParked() {} } };
for (const [i, k] of ["heads", "signs", "crossings", "statue"].entries()) occ.set(k, [[-3, -6 - i * 2, 0.2]]);
const error = console.error, started = async () => { for (let i = 0; i < 200 && !S.phys; i++) await new Promise((r) => setTimeout(r, 10)); return S.phys; }, punch = () => blow(S, { p: [0, 0, 1], dir: [0, 1, 0], J: 12e3, r: 1.6 });
F.entered(S); const P = await started(); assert(P); for (let i = 0; i < 400 && !(P.bikes.size && P.on && !P.ready); i++) P.step(1 / 30);
assert(P.on && !P.ready, "the squares farther off are still being laid"); assert.equal(punch()[0]?.kind, "stall", "and the blow lands"); P.step(1 / 30); P.step(1 / 30); assert.equal(out, 1);
for (let i = 0; i < 3000 && !P.ready; i++) P.step(1 / 30);
for (let y = 6; y <= 12; y += 2) { const b = P.E.make({ shape: P.E.shape("ball", [{ ball: 0.15 }]), kg: 2, p: [-1.5, 0.8, y], awake: true, solid: true }); P.E.setVelocity(b, [-6, 0, 0]); for (let i = 0; i < 20; i++) P.step(1 / 30); P.E.read(b); assert(b.p[0] > -3, `the post at ${y} holds: ${b.p[0].toFixed(2)}`); P.E.drop(b); }
punch(); P.step(1 / 30); P.step(1 / 30); assert.equal(out, 1); let told = 0; console.error = () => told++;
P.E.step = () => { throw new WebAssembly.RuntimeError("unreachable"); }; F.frame(S, 1 / 30); assert.equal(told, 1); assert(!S.phys && out === 0, "the street goes on, the stall stands in it again");
const again = await started(); assert(again && again !== P && !said.length, "once anew by itself"); again.E.step = () => { throw new Error("again"); }; for (let i = 0; i < 400 && S.phys; i++) F.frame(S, 1 / 30);
await new Promise((r) => setTimeout(r, 300)); assert(!S.phys && said.length === 1 && said[0].run, "then the player is asked"); said[0].run(); const third = await started(); assert(third); third.E.dispose = () => { throw new Error("no way out"); }; const warn = console.warn; console.warn = () => {}; F.exit(S); assert(!S.phys, "nobody is kept in"); console.warn = warn; console.error = error;
console.log("broken: ok"); process.exit(0);
