// node web/js/ext/game/physics/edges.test.mjs: over an edge of the ground on foot, on two wheels and in a car, with the walk's rule alone and
// with the physics: up and down any edge one just goes, never held or set back (the ground is set under them by the game's rule; to the physics it is no wall).
import assert from "node:assert/strict";
import fs from "node:fs";
import { Object3D, PerspectiveCamera, Scene } from "../../../vendor/three/three.module.js";
const web = new URL("../../../../", import.meta.url); if (!fs.existsSync(new URL("assets/game/jolt/jolt-physics.wasm", web))) { console.log("edges: skipped (no wasm: tools/store.py pull --web)"); process.exit(0); }
globalThis.document = { baseURI: web.href, documentElement: {} }; globalThis.fetch = async (u) => ({ json: async () => JSON.parse(fs.readFileSync(new URL(u))) });
const { createStreetPhysics } = await import("./street.js"), { occupancy } = await import("../world/place.js"), { BODY } = await import("../drive/crash.js");

const none = { rows: () => [], body: () => null, take() {}, give() {}, lean() {}, model: () => null };
/** A field that is `rise` m higher (or lower) from x = 0 on (askew to the squares of the ground: a = 30°). → how far they came in 4 s along x and the longest standstill (s). */
async function cross(rise, speed, by, physics, fps = 30) {
  const A = Math.PI / 6, along = (x, y) => x * Math.cos(A) + y * Math.sin(A), ground = (x, y) => (along(x, y) > 0 ? rise : 0), dt = 1 / fps;
  const W = { surface: ground, block: { built: () => false, hit: () => false }, solid: () => false, occupant: () => null, weather: () => ({ rain: 0 }), space: { occ: occupancy() }, measured: { parked: none, loose: none }, scene: new Scene(), camera: new PerspectiveCamera(), setLoose() {} };
  const S = { world: W, px: -6 * Math.cos(A), py: -6 * Math.sin(A), ph: Math.PI / 2 - A, vel: [0, 0], me: new Object3D(), foot: { v: 0 }, live: { parked: [], car: null, debris: { list: [] } } };
  const P = physics ? await createStreetPhysics(S) : null, st = { kind: by === "foot" ? "bicycle" : by, x: S.px, y: S.py, h: A, mh: A, v: 0, vx: 0, vy: 0, yawRate: 0 };
  if (by !== "foot") S.live.car = { st };
  if (P) for (let i = 0; i < 6000 && (i < 60 || !P.ready); i++) P.step(1 / 30); // (its ground is laid in slices)
  if (by !== "foot") assert(BODY[by], `${by}: a kind the physics makes a body for`);
  const v = [speed * Math.cos(A), speed * Math.sin(A)]; st.vx = v[0]; st.vy = v[1]; st.v = speed; S.foot.v = speed; let still = 0, worst = 0, back = 0, aside = 0;
  for (let t = 0; t < 12 / speed + 0.5; t += dt) {
    const x = S.px, y = S.py;
    if (by !== "foot") { st.x += st.vx * dt; st.y += st.vy * dt; S.px = st.x; S.py = st.y; }
    else { S.px += v[0] * dt; S.py += v[1] * dt; }
    P?.step(dt); if (by !== "foot") { S.px = st.x; S.py = st.y; }
    const d = along(S.px, S.py) - along(x, y); still = d < 0.3 * speed * dt ? still + dt : 0; worst = Math.max(worst, still); back = Math.min(back, d); aside = Math.max(aside, Math.abs(S.px * Math.sin(A) - S.py * Math.cos(A)), Math.abs(st.h - A), Math.abs(st.yawRate), by === "foot" ? 0 : Math.abs(Math.hypot(st.vx, st.vy) - speed) / speed);
  }
  P?.dispose?.(); return { to: along(S.px, S.py), worst, back, aside };
}
const seen = []; let runs = 0;
for (const physics of [false, true]) for (const speed of [1.4, 5, 7]) for (const fps of [30, 12]) {
  for (const by of ["foot", "bicycle", "scooter", "sedan", "bus"]) for (const rise of [-0.15, -0.3, -0.6, -0.62, -0.9, -1, -2, 0.15, 0.3, 0.44, 0.62, 1, 2]) {
    // (aside: off its line, turned, or its speed changed)
    const r = await cross(rise, speed, by, physics, fps), ok = r.to > 5 && r.worst < 0.12 && r.back > -0.02 && r.aside < 0.02; runs++; if (!ok) seen.push([by, rise, speed, fps, physics ? "physics" : "walk alone", r]);
  }
}
assert.equal(runs, 2 * 3 * 2 * 5 * 13); assert.deepEqual(seen.map((q) => JSON.stringify(q)), []);
// the map's water (x < 4) reaches up its bank: who stands dry on the bank's foot stays there; who stands in a wall that rises from the water (x < -4) is set free all the same
for (const [x, wall, moved] of [[2, false, false], [-6, true, true], [2, true, true]]) {
  const walls = (u, v, r) => wall && Math.hypot(u - x, v) < 1 + r, W = { surface: () => 0, water: () => null, block: { built: () => false, hit: () => false }, solid: (u, v, r, skip, only, fx, fy, swim = false) => walls(u, v, r) || (!swim && u - r < 4), solidStill: () => false, bodyAt: () => false, occupant: () => null, weather: () => ({ rain: 0 }), space: { occ: occupancy() }, measured: { parked: none, loose: none }, scene: new Scene(), camera: new PerspectiveCamera(), setLoose() {} };
  const S = { world: W, px: x, py: 0, ph: 0, vel: [0, 0], me: new Object3D(), foot: { v: 0 }, live: { parked: [], car: null, debris: { list: [] } } }, P = await createStreetPhysics(S); S.me.position.set(x, 0, 0);
  for (let i = 0; i < 30 * 5; i++) P.step(1 / 30); assert.equal(Math.hypot(S.px - x, S.py) > 0.5, moved, `at ${x}, ${wall ? "in a wall" : "on the bank"}: ${S.px.toFixed(2)}, ${S.py.toFixed(2)}`); assert(!moved || !W.solid(S.px, S.py, 0.4), "set down on dry, free ground"); P.dispose();
}
console.log("edges: ok (0.15 to 2 m down and up, on foot at 1.4, 5, 7 m/s and by bicycle, motorbike, car and bus, never held, turned or thrown off the line, with the physics and without)");
process.exit(0);
