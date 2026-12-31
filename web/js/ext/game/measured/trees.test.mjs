// Every kind of tree a street's file may name has a shape: 1 m high, on the ground, lighter from afar.
import assert from "node:assert/strict";
import { TREES } from "./form.js";
import { reachOf, treeMesh } from "./trees.js";

for (const sp of TREES) for (const seed of [0, 1, 2]) {
  const [m, far] = [treeMesh(sp, seed), treeMesh(sp, seed, true)], up = m.p.filter((_, i) => i % 3 === 1), top = up.reduce((a, b) => Math.max(a, b)), low = up.reduce((a, b) => Math.min(a, b));
  assert(m.p.every(Number.isFinite) && m.c.every(Number.isFinite), `${sp}: a broken number`);
  assert(top > 0.85 && top < 1.25 && low > (sp === "bush" ? -0.6 : -0.3), `${sp} ${seed}: from ${low.toFixed(2)} to ${top.toFixed(2)}`);
  assert(far.i.length < m.i.length && m.leaf > 0 && m.leaf < m.count && reachOf(sp) > 0.1, sp);
}
console.log(`trees: ${TREES.size} kinds ok`);
