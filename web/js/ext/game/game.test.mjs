// Role-play mode: game math and geometry in node. Run: node web/js/ext/game/game.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as L from "./logic.js";
import { buildings, polygons, ribbons, scatter, inside } from "./geom.js";

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);

// look codes round-trip and clamp
const look = { hair: 2, outfit: 1, hat: 1, skin: 3, colour: 7, build: 2 };
assert.equal(L.encodeLook(look), "211372");
assert.deepEqual(L.decodeLook("211372"), look);
assert.deepEqual(L.decodeLook("zzzzzz"), { hair: 0, outfit: 0, hat: 0, skin: 0, colour: 0, build: 0 });
assert.equal(L.encodeLook({ hair: 99 }).length, 6);
assert.match(L.encodeLook({ hair: 99 }), /^[0-9a-f]{1,6}$/); // what the worker accepts (cleanLook)
// names: the same rule as the worker
const { cleanName } = await import("../../../../worker/presence.js");
for (const n of ["Lan", "Nguyễn Văn A", "a", "x".repeat(21), "<b>", "www.x", "Anh_12", " Mai  "]) assert.equal(L.nameOk(n), cleanName(n) !== null, n);

// save / stamps
const mem = new Map(), store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
const s = L.loadSave(store);
assert.deepEqual(s, { char: null, stamps: {}, city: null });
assert.ok(L.stamp(s, "city:hn", 1)); assert.ok(!L.stamp(s, "city:hn", 2));
s.city = "hn"; L.saveSave(store, s);
assert.deepEqual(L.loadSave(store).stamps, { "city:hn": 1 });
assert.equal(L.loadSave({ getItem: () => "{bad" }).city, null);
assert.equal(L.loadSave({ getItem: () => { throw new Error("blocked"); } }).city, null);

// paths and moving things are deterministic functions of time
const p = L.pathOf([9, 0, 0, 100, 0, 100, 50], 1);
assert.equal(p.len, 150);
assert.deepEqual(L.along(p, 50).slice(0, 2), [50, 0]);
assert.deepEqual(L.along(p, 125).slice(0, 2), [100, 25]);
assert.deepEqual(L.along(p, 999).slice(0, 2), [100, 50]);
const roads = [[0, -500, 0, 500, 0], [4, 0, -200, 0, 200], [6, 0, 0, 10, 10]];
const v1 = L.planVehicles(roads, 3, 1000), v2 = L.planVehicles(roads, 3, 1000);
assert.equal(v1.length, Math.floor(1000 / 45) + Math.floor(400 / 220));
assert.deepEqual(v1.map((v) => v.off), v2.map((v) => v.off));
assert.equal(L.planVehicles(roads, 3, 5).length, 5);
for (const v of v1) for (const t of [0, 10, 1e5]) {
  const [x, y] = L.vehicleAt(v, t);
  assert.ok(Math.abs(x) <= 504 && Math.abs(y) <= 204, `${x},${y}`);
}
assert.deepEqual(L.vehicleAt(v1[0], 42), L.vehicleAt(v1[0], 42));
// no jump at the turn-around (ping-pong)
const v = v1[0], a = L.vehicleAt(v, 100), b = L.vehicleAt(v, 100.05);
assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 8);
const cr = L.planCrowd(10, 20, 5, 14, 1);
for (const o of cr) { const [x, y] = L.walkerAt(o, 33); assert.ok(Math.hypot(x - 10, y - 20) <= 14 * 1.16); }

// the player
assert.deepEqual(L.stick(0, 0, 50), [0, 0]);
assert.deepEqual(L.stick(0, -50, 50), [0, 1]);
const st = L.stick(100, 0, 50); near(st[0], 1); near(st[1], 0);
let m = L.step(0, 0, [0, 1], 0, 6, 1, 1500); near(m[0], 0); near(m[1], 6); near(m[2], 0); // yaw 0 = north
m = L.step(0, 0, [0, 1], Math.PI / 2, 6, 1, 1500); near(m[0], 6); near(m[1], 0); // yaw 90° = east
m = L.step(0, 0, [1, 0], 0, 6, 1, 1500); near(m[0], 6); // strafe right
m = L.step(1494, 0, [0, 1], Math.PI / 2, 6, 10, 1500); assert.equal(m[0], 1495); // stays inside
assert.equal(L.step(0, 0, [0, 0], 0, 6, 1, 1500), null);
m = L.step(0, 0, [1, 1], 0, 6, 1, 1500); near(Math.hypot(m[0], m[1]), 6); // diagonal not faster
assert.equal(L.nearest([{ x: 0, y: 5 }, { x: 0, y: 2 }], 0, 0, 10).y, 2);
assert.equal(L.nearest([{ x: 0, y: 50 }], 0, 0, 10), null);
const ter = { n: 2, step_m: 100, z: [0, 10, 20, 30] };
near(L.heightAt(ter, 50, -50, -50), 0); near(L.heightAt(ter, 50, 0, 0), 15); near(L.heightAt(ter, 50, 50, 50), 30, 0.1);
assert.deepEqual(L.toMap({ map: { x: 100, y: 200, m_per_unit: 200 } }, 400, 200), [102, 199]); // map y grows south

// travel
assert.ok(L.hasFlight({ domestic: [{ a: "HAN", b: "SGN" }] }, "SGN", "HAN"));
assert.ok(!L.hasFlight({ domestic: [{ a: "HAN", b: "SGN" }] }, "DAD", "HAN"));
const cx = (c) => c * 10, cy = () => 0;
assert.deepEqual(L.railPath([[1, 2], [2, 3], [3, 4], [7, 8]], cx, cy, [9, 0], [41, 0]), [[10, 0], [20, 0], [30, 0], [40, 0]]);
assert.equal(L.railPath([[1, 2], [7, 8]], cx, cy, [10, 0], [80, 0]), null);
assert.equal(L.polyLen([[0, 0], [3, 4], [3, 10]]), 11);
assert.deepEqual(L.simplify([[0, 0], [10, 1], [20, -1], [30, 0]], 2), [[0, 0], [30, 0]]);
assert.deepEqual(L.simplify([[0, 0], [10, 9], [20, 0]], 2), [[0, 0], [10, 9], [20, 0]]);
near(L.gcKm({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }), 111.19, 0.01);
// the real data: the three airports have domestic routes between them, and the rail links Hà Nội to TP.HCM
const W = new URL("../../../data/", import.meta.url);
const air = JSON.parse(readFileSync(new URL("air_routes.json", W)));
assert.ok(L.hasFlight(air, "HAN", "SGN") && L.hasFlight(air, "HAN", "DAD") && L.hasFlight(air, "DAD", "SGN"));
const infra = JSON.parse(readFileSync(new URL("infrastructure.json", W)));
for (const id of Object.values(L.AIRPORT)) assert.ok(infra.airports.some((a) => a.id === id), id);

// geometry
const sq = [0, 0, 10, 0, 10, 10, 0, 10]; // counter-clockwise
near(L.ringArea(sq), 100); near(L.ringArea([...sq].reverse().flatMap((_, i, r) => (i % 2 ? [] : [r[i + 1], r[i]]))), -100);
const g = buildings([[200, 1, ...sq], [0, 0, 0, 0, 0, 10, 10, 10, 10, 0], [50, 1, 0, 0, 1, 1]]);
assert.equal(g.n, 2, "a 2-vertex footprint is dropped");
assert.equal(g.position.length / 3, 24); // foot ring, top ring, roof ring
assert.equal(g.index.length, 2 * (4 * 6 + 2 * 3));
const ys = []; for (let i = 1; i < g.position.length; i += 3) ys.push(g.position[i]);
assert.equal(Math.max(...ys.slice(0, 12)), 20); // 200 dm
assert.equal(Math.max(...ys.slice(12)), L.DEFAULT_H); // no height known → the stated default
// roof triangles face up, walls face out (both footprints, whatever their winding)
const P = g.position, I = g.index;
const vtx = (k) => [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]];
const normal = (i) => {
  const [a, b, c] = [vtx(I[i]), vtx(I[i + 1]), vtx(I[i + 2])];
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
};
for (let i = 0; i < I.length; i += 3) {
  const n = normal(i), [a, b, c] = [vtx(I[i]), vtx(I[i + 1]), vtx(I[i + 2])];
  const mid = [(a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3];
  if (Math.abs(n[1]) > 1e-9 && Math.abs(n[0]) < 1e-9 && Math.abs(n[2]) < 1e-9) assert.ok(n[1] > 0, "roof up");
  else assert.ok(n[0] * (mid[0] - 5) + n[2] * (mid[1] + 5) > 0, "wall out"); // centre (5, -5) in three space
}
const pg = polygons([sq], "#3f8ea6", 0.1);
assert.equal(pg.index.length, 6);
const rb = ribbons([[1, 0, 0, 100, 0], [9, 0, 0, 1, 1]], (c) => (c === 1 ? { w: 10, c: "#555555", lift: 0.2 } : null));
assert.equal(rb.index.length, 6);
assert.ok(inside(sq, 5, 5) && !inside(sq, 15, 5));
const pts = scatter([sq], 10, 100, L.rng(1));
assert.equal(pts.length, 10);
assert.ok(pts.every(([x, y]) => inside(sq, x, y)));

// the shipped city files load into geometry within budget
for (const id of L.CITIES) {
  const C = JSON.parse(readFileSync(new URL(`game/${id}.json`, W)));
  const t0 = performance.now(), b = buildings(C.buildings);
  const ms = performance.now() - t0;
  assert.ok(b.n > 1000, `${id}: ${b.n} buildings`);
  assert.ok(ms < 3000, `${id}: buildings in ${ms} ms`);
  assert.ok(C.map.m_per_unit > 0 && C.state_abbr && C.half_m > 0);
  console.log(`${id}: ${b.n} buildings, ${b.position.length / 3} vertices, ${Math.round(ms)} ms; vehicles ${L.planVehicles(C.roads, 11, 420).length}`);
}
console.log("game tests ok");
