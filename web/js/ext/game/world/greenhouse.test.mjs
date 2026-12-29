// A greenhouse (a street tile's glass_ms → row.film): film tunnels over ribs instead of a plain block, inside its outline and near its height; the mark survives a cut.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildings, MAT } from "../geom.js";
import { fitScene } from "./streets.js";

const ring = [60, 5, 0, 0, 60, 0, 60, 24, 30, 24, 30, 40, 0, 40]; // (an L, 6 m high)
const film = (r) => Object.assign([...r], { film: true });

test("a greenhouse is film over ribs, no plain block", () => {
  const o = buildings([film(ring)]), plain = buildings([ring]), mats = (b) => b.groups.map((g) => g.mat);
  assert(!mats(plain).includes(MAT.DETAIL), "the plain blocks leave the film's material alone");
  assert(mats(o).includes(MAT.DETAIL) && !mats(o).includes(MAT.PLAIN));
  const P = o.position; let hi = -Infinity, area = 0; const g = o.groups.find((q) => q.mat === MAT.DETAIL);
  for (let i = 0; i < P.length; i += 3) { hi = Math.max(hi, P[i + 1]); assert(P[i] > -0.2 && P[i] < 60.2 && -P[i + 2] > -0.2 && -P[i + 2] < 40.2, "inside its outline"); }
  assert(Math.abs(hi - 6) < 1, `as high as it is measured: ${hi}`);
  for (let i = g.start; i < g.start + g.count; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => 3 * o.index[i + k]); area += ((P[b] - P[a]) * -(P[c + 2] - P[a + 2]) + (P[b + 2] - P[a + 2]) * (P[c] - P[a])) / 2; }
  assert(Math.abs(area - 1920) < 2, `its roof covers the whole of it once, facing up: ${area}`);
});

test("on a slope its beds and its walls' feet follow the ground", () => {
  const g = (x, y) => 0.1 * x + 0.05 * y, o = buildings([film(ring)], g, { slopedGround: true }), P = o.position; let hung = 0, seen = 0;
  for (let i = 0; i < P.length; i += 3) { const d = P[i + 1] - g(P[i], -P[i + 2]); seen++; if (d < -0.8) hung++; }
  assert(seen && !hung, `${hung} corners far under the ground`);
});

test("a greenhouse cut by a street stays one", () => {
  const fit = fitScene({ half_m: 200, roads: [[4, -100, 20, 150, 20]], buildings: [], buildings_ms: [film([60, 5, 0, 0, 60, 0, 60, 60, 0, 60])] });
  assert(fit.buildings_ms.length && fit.buildings_ms.every((r) => r.film));
});
