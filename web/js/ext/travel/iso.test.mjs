// node web/js/ext/travel/iso.test.mjs: travel-time sanity on the real data (web/data).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { travelTimes } from "./iso.js";
import { makeGrid } from "../../hex.js";

const load = (n) => JSON.parse(readFileSync(new URL(`../../../data/${n}.json`, import.meta.url)));
const W = load("world"), I = load("infrastructure"), TR = load("travel"), C = load("cities");
const cities = Array.isArray(C) ? C : C.cities;
const g = makeGrid(W.grid);
const stepKm = g.W * (W.km_per_unit || 0.2);
const cell = (id) => cities.find((c) => c.id === id).cell;
const run = (mode, from) => travelTimes({ grid: W.grid, owner: W.owner, roads: I.roads, start: cell(from), sp: TR.speeds[mode], stepKm, maxMin: 2000 });

// toy graph: a straight road of 3 links at 60 km/h = 3 steps × stepKm
{
  const grid = { radius: 25, cols: 5, rows: 1 }, owner = [0, 0, 0, 0, 0];
  const T = travelTimes({ grid, owner, roads: [[0, 1, 1], [1, 2, 1], [2, 3, 1]], start: 0, sp: { expressway: null, national: 60, local: 30 }, stepKm: 10 });
  assert.deepEqual([...T].map((x) => Math.round(x)), [0, 10, 20, 30, 50]);
  const F = travelTimes({ grid, owner: [0, 0, -2, 0, 0], roads: [], start: 0, sp: { expressway: null, national: 60, local: 30 }, stepKm: 10 });
  assert.equal(F[3], Infinity, "foreign land blocks");
}

const car = run("car", "HN"), moto = run("motorbike", "HN");
const hp = cell("HP");
console.log(`Hà Nội → Hải Phòng: car ${car[hp].toFixed(0)} min, motorbike ${moto[hp].toFixed(0)} min; step ${stepKm.toFixed(2)} km`);
// ~100 km by CT.04 at 120 km/h ≈ 50 min plus local steps; by QL.5 at 60 km/h ≈ 100 min
assert.ok(car[hp] >= 40 && car[hp] <= 80, `car HN→HP ${car[hp]}`);
assert.ok(moto[hp] >= 80 && moto[hp] <= 150, `motorbike HN→HP ${moto[hp]}`);
assert.ok(moto[hp] > car[hp]);
// Hà Nội → TP. Hồ Chí Minh (~1,700 km by road): at least 13 h even at 120 km/h, and reachable
const sg = cell("SG");
console.log(`Hà Nội → TP. Hồ Chí Minh: car ${(car[sg] / 60).toFixed(1)} h`);
assert.ok(car[sg] > 13 * 60 && car[sg] < 30 * 60, `car HN→SG ${car[sg]}`);
// monotone: no cell is reached faster by motorbike than by car (car speeds ≥ motorbike speeds everywhere)
for (let i = 0; i < car.length; i++) if (moto[i] < Infinity) assert.ok(car[i] <= moto[i] + 1e-3, `cell ${i}`);
console.log("travel ok");
