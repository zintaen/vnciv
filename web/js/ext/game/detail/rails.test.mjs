// node web/js/ext/game/detail/rails.test.mjs — a railway of a street tile: its told heights, what is dug, bridged and left out, and that its faces look up.
import assert from "node:assert/strict";
import { toldHeights } from "../../../core/profile.js";
import { layRails, railGeometry, railHead, trussRuns } from "./rails.js";

const T = toldHeights({ r: [[1, [100, 10, 10, 10, 10], [30, 50, 1, 60, 70, 2]]] }, [], 2, [[1, 0, 0, 9, 9], [0, -40, 0, 0, 0, 40, 0]]), [r] = T.rails;
assert.equal(r.z[0], 8); assert.equal(r.z.at(-1), 12); assert.deepEqual([r[1], r[2], r.at(-2), r.at(-1)], [-40, 0, 40, 0]);
assert.deepEqual([...new Set(r.on)].sort(), [0, 1, 2]); assert.equal(T.off(() => 9), true);
const { segs, runs } = layRails(T.rails, () => 5, (x) => x < 35);
assert.deepEqual(runs.map((q) => q.on), [0, 1, 0, 0]); assert.ok(Math.abs(runs.at(-1).row.at(-2) - 35) < 0.05, "ends at the side"); assert.ok(segs.every((s) => s.a.x >= 10 - 1e-6 || s.b.x <= -10 + 1e-6));
const G = railGeometry(runs, () => Infinity, () => 0, () => 0, () => 9), up = (b) => { let n = 0; for (let i = 0; i < b.index.length; i += 3) { const [a, c, d] = [0, 1, 2].map((k) => b.index[i + k] * 3), p = b.position, y = (p[c + 2] - p[a + 2]) * (p[d] - p[a]) - (p[c] - p[a]) * (p[d + 2] - p[a + 2]); if (y < -1e-9) n++; } return n; };
for (const k of ["bed", "ties", "rails"]) { assert.ok(G[k].index.length, k); assert.equal(up(G[k]), 0, `${k} seen from above`); }
assert.ok(G.deck.index.length >= 36 * 2, "a slab and a pier");
{ // a bridge named a truss has the rails alone of ours; a slab beside it, a bent one and a stump keep the slab
  const L = (y, on = 1, bend = 0) => ({ on, row: [0, 0, y, 30, y + bend, 60, y], z: [5, 5, 5] }), R = [L(0), L(50), L(100, 1, 4), { on: 1, row: [0, 0, 0, 9, 0], z: [5, 5] }], N = trussRuns(R, [[0, 0, 60, 0], [0, 100, 60, 100]]);
  assert.deepEqual(R.map((q) => !!q.truss), [true, false, false, false]); assert.equal(N.length, 1); assert.deepEqual([N[0].a[0], N[0].b[0]], [0, 60]);
  const far = () => Infinity, G = railGeometry([R[0]], far, () => 0, () => -5, () => 9); assert.equal(G.bed.index.length + G.deck.index.length + G.ties.index.length, 0); assert.ok(G.rails.index.length); assert.ok(Math.abs(Math.max(...G.rails.position.filter((_, i) => i % 3 === 1)) - N[0].a[2]) < 0.01);
}
{ // a level crossing's slabs: nothing of ours on them, the rails come down to them and the trains with them
  const D = [[-4, 0, 4, 0]], line = () => 1, G = railGeometry([{ on: 0, row: [0, -40, 0, 0, 0, 40, 0], z: [1, 1, 1] }], (x) => Math.abs(x) - 3, () => 0.9, () => 0, () => 9, D), head = railHead(line, () => 0.9, D);
  for (const k of ["bed", "ties", "rails"]) { let n = 9; for (let i = 0; i < G[k].position.length; i += 3) n = Math.min(n, Math.abs(G[k].position[i])); assert.ok(n > 3.8 && n < 6, `${k} end at the slabs: ${n}`); }
  let at = -1, end = -1; for (let i = 0; i < G.rails.position.length; i += 3) { const x = Math.abs(G.rails.position[i]), z = G.rails.position[i + 1]; if (x < 4.01) at = Math.max(at, z); if (x > 39) end = Math.max(end, z); }
  assert.ok(Math.abs(at - 1.075) < 1e-3 && Math.abs(end - 1.43) < 1e-3, `${at} ${end}`); assert.ok(Math.abs(head(0, 0) - 1.075) < 1e-6 && Math.abs(head(30, 0) - 1.43) < 1e-6);
}
console.log("rails ok");
