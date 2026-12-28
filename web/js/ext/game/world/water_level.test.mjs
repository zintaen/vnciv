// Water is level (terrain_mesh.js waterLevels): run with node.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { heightAt } from "../logic.js";
import { waterLevels, dryGround } from "./terrain_mesh.js";

const slope = (x, y) => 10 + x * 0.05 + (Math.hypot(x, y) < 10 ? -6 : 0); // a hollow in the middle of the lake: the model's noise
const lake = [-100, -100, 100, -100, 100, 100, -100, 100], w = waterLevels([lake], [], slope);
for (const [x, y] of [[-99, 0], [0, 0], [99, 99]]) assert.equal(w.at(x, y), 5); // level, at the shore's lowest
assert.equal(w.at(200, 0), null);
const g = dryGround(slope, w);
assert.ok(g(0, 0) >= 5.3 && g(80, 0) === slope(80, 0)); // the islet in the hollow is dry, higher land is left alone
assert.equal(g(200, 0), slope(200, 0));

const river = [-1000, -20, 1000, -20, 1000, 20, -1000, 20], r = waterLevels([river], [[0, -900, 0, 0, 0, 900, 0]], slope);
assert.ok(r.at(-900, 0) < r.at(0, 5) && r.at(0, 5) < r.at(900, 0)); // it falls along its length
assert.ok(r.at(900, 0) <= slope(900, 0) && r.at(900, -10) === r.at(900, 10)); // never over its bank, level across
const two = waterLevels([[-100, -10, 0, -10, 0, 10, -100, 10], [0, -10, 100, -10, 100, 10, 0, 10]], [], (x) => (x < 0 ? 2 : 9)); // a river mapped in two pieces
assert.equal(two.of(0, 0, 0), two.of(1, 0, 0)); // … meets at one level
// the real squares in git, on the fine relief: no islet, house or landmark's foot under the water that covers it
const read = (f) => JSON.parse(readFileSync(new URL(`../../../../data/game/${f}.json`, import.meta.url)));
const fine = read("relief").scenes;
for (const id of ["hn", "hcm", "dn"]) {
  const C = read(id), ter = fine[id], base = Math.min(...ter.z), raw = (x, y) => heightAt(ter, C.half_m, x, y) - base;
  const water = waterLevels(C.water, C.rivers, raw), ground = dryGround(raw, water);
  let under = 0;
  for (let i = 0; i < 20000; i++) { const x = (((i * 0.61803) % 1) - 0.5) * 2 * C.half_m, y = (((i * 0.75488) % 1) - 0.5) * 2 * C.half_m, k = water.find(x, y); assert.equal(water.at(x, y), k >= 0 ? water.of(k, x, y) : null); } // (what is remembered per cell is what the outlines say)
  for (const r of [...(C.land || []), ...C.buildings.map((q) => q.slice(2))]) for (let i = 0; i + 1 < r.length; i += 2) {
    const z = water.at(r[i], r[i + 1]);
    if (z != null && ground(r[i], r[i + 1]) < z + 0.12) under++;
  }
  assert.equal(under, 0, `${id}: ${under} points under water`);
  if (id !== "hn") continue;
  const o = C.origin, [kx, ky] = o.m_deg || [111320 * Math.cos((o.lat * Math.PI) / 180), 110574];
  for (const [name, lon, lat] of [["Turtle Tower", 105.8522, 21.0278], ["Ngoc Son islet", 105.8524, 21.0308], ["The Huc bridge", 105.8531, 21.0305]]) {
    const x = (lon - o.lon) * kx, y = (lat - o.lat) * ky, z = water.at(x, y);
    assert.ok(z == null || ground(x, y) > z + 0.12, `${name} is under water`);
  }
}
// a high bank: a slope out into the water where nothing is built, an upright wall where something is
const { buildTerrainMesh } = await import("./terrain_mesh.js");
const pool = { waterAt: (e, n) => (Math.abs(e) < 300 && Math.abs(n) < 300 ? { level: 0 } : null), ground0: () => 6, half: 500, res: 40, hasRelief: true };
const reach = (m) => { let in_ = 0; for (let i = 0; i < m.walls.position.length; i += 3) in_ = Math.max(in_, 300 - Math.max(Math.abs(m.walls.position[i]), Math.abs(m.walls.position[i + 2]))); return in_; };
const narrow = { ...pool, natural: () => true, waterAt: (e, n) => (Math.abs(e) < 10 ? { level: 0 } : null) }; // (a 20 m canal: the two slopes never meet)
assert.ok([...buildTerrainMesh(narrow).walls.position].every((v, i) => i % 3 || Math.abs(v) >= 0.9));
assert.ok(reach(buildTerrainMesh(pool)) < 1); // (no `natural`: walls as before)
assert.ok(reach(buildTerrainMesh({ ...pool, natural: () => false })) < 1);
assert.ok(Math.abs(reach(buildTerrainMesh({ ...pool, natural: () => true })) - 15) < 1.5); // 6 m high: 1 to 2.5, so 15 m out
console.log("water levels ok");


// a lawn on a hill lies on the terrain's triangles, and none of it over the pond in it
const { draped } = await import("../geom.js"), pond = (x, y) => Math.hypot(x - 20, y - 10) < 25;
const lawn = ((g) => { for (;;) { const q = g.next(); if (q.done) return q.value; } })(draped([[-100, -70, 110, -70, 90, 80, 0, 40, -90, 90]], "#558833", 0.05, (x, y) => 0.1 * x, { step: 30, half: 150, wet: pond, near: (x, y) => Math.abs(Math.hypot(x - 20, y - 10) - 25) < 8 }));
let area = 0; for (let i = 0; i < lawn.index.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => lawn.index[i + k] * 3), P = lawn.position, s = ((P[b] - P[a]) * (P[a + 2] - P[c + 2]) - (P[c] - P[a]) * (P[a + 2] - P[b + 2])) / 2; assert.ok(s > -1e-6, "a triangle of the lawn faces down"); area += s; assert.ok(Math.hypot((P[a] + P[b] + P[c]) / 3 - 20, (P[a + 2] + P[b + 2] + P[c + 2]) / 3 + 10) > 24.8, "lawn over the pond"); }
const whole = [-100, -70, 110, -70, 90, 80, 0, 40, -90, 90].reduce((s, _, i, r) => (i & 1 ? s : s + r[i] * r[(i + 3) % 10] - r[(i + 2) % 10] * r[i + 1]), 0) / 2;
assert.ok(Math.abs(whole - Math.PI * 625 - area) < 15, `the lawn is ${area.toFixed(0)} m2 large, not ${(whole - Math.PI * 625).toFixed(0)}`);
