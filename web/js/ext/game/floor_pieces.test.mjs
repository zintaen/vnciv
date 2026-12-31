// node web/js/ext/game/floor_pieces.test.mjs: a cut's floor in few pieces covers what it did, at the same heights, and nothing opens between two (geom.js floorPieces)
import assert from "node:assert";
import { cutFloor, floorPieces, inside, insideOf } from "./geom.js";

const run = (g) => { let r = g.next(); while (!r.done) r = g.next(); return r.value; };
let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (const [name, hill, few] of [["flat", () => 2, 0.4], ["a slope", (x, y) => 2 + 0.05 * x - 0.03 * y, 0.4], ["waves", (x, y) => 2 + Math.sin(x / 9) * Math.cos(y / 7), 1]]) {
  const n = 81, step = 2, half = 80, z = new Float64Array(n * n).fill(1e4); // (streets every 40 m, 14 m wide, a hand deep, and one aslant)
  for (let k = 0; k < z.length; k++) { const x = (k % n) * step - half, y = Math.floor(k / n) * step - half; if (Math.abs(((x + 200) % 40) - 20) < 7 || Math.abs(((y + 200) % 40) - 20) < 7 || Math.abs(x - y) < 6) z[k] = hill(x, y) - 0.15; }
  const F = run(cutFloor({ n, step, half, z }, hill, "#7d6c4a")), P = F.position, all = [...F.index], part = []; for (let i = 0; i < all.length; i += 3) if (rnd() > 0.02) part.push(all[i], all[i + 1], all[i + 2]); // (some of it lies under a street and is gone)
  const I = floorPieces(part, F), T = [], area = (J, sum = 0) => { for (let i = 0; i < J.length; i += 3) { const [a, b, c] = [J[i], J[i + 1], J[i + 2]].map((v) => [P[3 * v], -P[3 * v + 2]]); const s = ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2; assert.ok(s > 0, "face up, none a line"); sum += s; if (J === I) T.push([a, b, c]); } return sum; };
  assert.ok(Math.abs(area(part) - area(I)) < 1e-6 * area(part), `${name}: as much of it`); assert.ok(I.length <= few * part.length, `${name}: ${part.length / 3} triangles -> ${I.length / 3}`);
  const used = new Map(); for (const v of I) used.set(v, [P[3 * v], -P[3 * v + 2]]); let open = 0;
  for (const t of T) for (let e = 0; e < 3; e++) { const a = t[e], b = t[(e + 1) % 3], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (const q of used.values()) { const u = ((q[0] - a[0]) * (b[0] - a[0]) + (q[1] - a[1]) * (b[1] - a[1])) / L; if (u > 1e-4 && u < L - 1e-4 && Math.abs((q[0] - a[0]) * (b[1] - a[1]) - (q[1] - a[1]) * (b[0] - a[0])) / L < 1e-4) open++; } } assert.equal(open, 0, `${name}: no point on another's edge`);
  const at = (J, x, y) => { let h = null; for (let i = 0; i < J.length && h === null; i += 3) { const [a, b, c] = [J[i], J[i + 1], J[i + 2]], X = (v) => P[3 * v], Y = (v) => -P[3 * v + 2], d = (X(b) - X(a)) * (Y(c) - Y(a)) - (X(c) - X(a)) * (Y(b) - Y(a)), u = ((x - X(a)) * (Y(c) - Y(a)) - (X(c) - X(a)) * (y - Y(a))) / d, v = ((X(b) - X(a)) * (y - Y(a)) - (x - X(a)) * (Y(b) - Y(a))) / d; if (u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9) h = P[3 * a + 1] * (1 - u - v) + P[3 * b + 1] * u + P[3 * c + 1] * v; } return h; };
  for (let i = 0; i < 1500; i++) { const x = rnd() * 158 - 79, y = rnd() * 158 - 79, a = at(part, x, y), b = at(I, x, y); assert.equal(a === null, b === null, `${name}: the same places`); if (a !== null) assert.ok(Math.abs(a - b) < 0.05, `${name}: ${a} ${b}`); }
  console.log(`${name}: ${part.length / 3} -> ${I.length / 3} triangles`);
}
console.log("floor pieces ok");

{ // (a ring asked by its bands answers as the ring itself)
  for (const n of [3, 40, 1500]) {
    const ring = Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI, r = 200 + 90 * rnd(); return [Math.round(r * Math.cos(a) * 10) / 10, Math.round(r * 0.6 * Math.sin(a) * 10) / 10]; }).flat(), f = insideOf(ring);
    for (let i = 0; i < 4000; i++) { const k = 2 * Math.floor(rnd() * n), x = rnd() * 700 - 350, y = i & 1 ? ring[k + 1] : rnd() * 440 - 220; assert.equal(f(x, y), inside(ring, x, y), `${n}: ${x}, ${y}`); }
  }
}
