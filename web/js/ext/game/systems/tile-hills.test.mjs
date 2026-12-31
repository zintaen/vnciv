// node tile-hills.test.mjs: a wild wood stands in no rows, is dense and thin by stretches, and has the same number of patches.
import assert from "node:assert/strict";
import { stray } from "./tile-hills.js";
const N = 128, P = [], W = 25 * N; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const [x, z] = stray(37120 + i, 60160 + j); P.push([(((i + 0.5) * 25 + x) + W) % W, (((j + 0.5) * 25 + z) + W) % W]); }
const wave = (u, v) => { let c = 0, s = 0; for (const [x, z] of P) { const p = (2 * Math.PI * (u * x + v * z)) / 25; c += Math.cos(p); s += Math.sin(p); } return (c * c + s * s) / P.length; }; // (the rows' own waves: P.length on a grid, about 1 by chance)
for (const [u, v] of [[1, 0], [0, 1], [1, 1], [1, -1], [2, 0], [0, 2], [0.5, 0], [0, 0.5]]) assert.ok(wave(u, v) < 0.012 * P.length, `no rows at (${u}, ${v}): ${wave(u, v).toFixed(1)}`);
const far = new Float64Array(400); for (const [x, z] of P) far[Math.floor(x / 160) + 20 * Math.floor(z / 160)]++;
far.sort(); const d = (q) => far[Math.floor(q * 400)] / 40.96; // (patches per 160 m square, 1 = the mean)
assert.ok(d(0.1) < 0.85 && d(0.9) > 1.15 && far[0] > 0, `dense and thin: ${d(0.1).toFixed(2)} to ${d(0.9).toFixed(2)}`);
assert.deepEqual(stray(37376, 60200), stray(37376, 60200));
console.log("tile-hills ok");
{ // a wood's edge bends: along a straight edge of cells it goes in and out, as much wood as before; at water, rice and houses it keeps to its cell
  const { wander, woodEdge } = await import("../woodedge.js"), n = 4000, on = (i, d) => { const [x] = wander((i % 400) * 25, 5000 + 400 * Math.floor(i / 400)); return woodEdge(d < 0 ? 4 : 6, d * 25 + x < 0 ? 4 : 6) === 4; };
  let wood = 0; const reach = new Set(); for (let i = 0; i < n; i++) { let w = 0; for (let d = -4; d < 4; d++) w += on(i, d + 0.5); wood += w; reach.add(w); }
  assert.ok(reach.size > 2 && Math.abs(wood / n - 4) < 0.25, `the edge: ${reach.size} depths, ${wood / n} of 4`); assert.deepEqual([woodEdge(2, 4), woodEdge(4, 7), woodEdge(0, 4), woodEdge(4, 1), woodEdge(6, 4)], [4, 4, 0, 4, 4]);
}
