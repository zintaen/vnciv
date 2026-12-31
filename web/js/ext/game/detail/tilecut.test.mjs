// node web/js/ext/game/detail/tilecut.test.mjs — what stands beside a cutting stands on what is drawn there: the hill is left out all the way from a cut point to the next, and a house's walls go down to the cutting's floor.
import assert from "node:assert/strict";
import { rimCut, shoreRaster, STAYS } from "./tilecut.js";
import { buildBuildings } from "./worker.js";
import { footOf } from "../countrylife.js";

const n = 11, step = 2, half = 10, z = new Float32Array(n * n).fill(1e4), hill = (x, y) => 20 + 0.1 * x; // (a street along x = 0, 4 m deep in the hill, cut to 2 m out)
for (let j = 0; j < n; j++) for (const i of [4, 5, 6]) z[j * n + i] = 16;
const at = (z, x, y) => { const fx = (x + half) / step, fy = (y + half) / step, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, k = j * n + i; return (z[k] * (1 - u) + z[k + 1] * u) * (1 - v) + (z[k + n] * (1 - u) + z[k + n + 1] * u) * v; };
const seen = shoreRaster({ n, step, half, z }, hill).map((v) => (v > 5e4 ? v - 1e5 : v)) /* (as the shader takes the marks off) */, asked = rimCut({ n, step, half, z: z.slice() }, hill).z;
for (const r of [seen, asked]) for (const y of [-6.5, 0.5]) {
  for (let x = -3.9; x < 3.9; x += 0.2) assert.ok(at(r, x, y) < hill(x, y), `the hill still stands at ${x.toFixed(1)}: ${at(r, x, y).toFixed(1)}`);
  for (const x of [-5, 5]) assert.ok(at(r, x, y) > hill(x, y), `the hill is gone at ${x}`);
}
{ const Z = z.slice(), rim = new Uint8Array(n * n); for (let j = 0; j < n; j++) { Z[j * n + 7] = STAYS; rim[j * n + 7] = 1; } // (open sea beside a cut: marked, and its ground stays nearly up to the cut point)
  const o = shoreRaster({ n, step, half, z: Z, rim }, hill), x7 = 7 * step - half; assert.ok(o[7] > 5e4 && at(o.map((v) => (v > 5e4 ? v - 1e5 : v)), x7 - step * 0.9, 0.5) > hill(x7 - step * 0.9, 0.5), "the sea beside a cut is left out"); }
const row = [60, 0, 0, 0, 10, 0, 10, 8, 0, 8], low = [20, 20, 17, 20], b = buildBuildings({ rows: [row], roads: [], look: [], rowGround: new Float32Array([20]), cornerGround: new Float32Array([20, 20, 20, 20]), cornerLand: new Float32Array(low) }).position ?? null;
let bot = Infinity, top = -Infinity; for (let i = 0; i < b.length; i += 3) { top = Math.max(top, b[i + 1]); if (Math.abs(b[i] - 10) < 0.05 && Math.abs(-b[i + 2] - 8) < 0.05) bot = Math.min(bot, b[i + 1]); }
assert.ok(bot < 17, `the wall over the cutting ends at ${bot}`); assert.ok(top > 25 && top < 32, `its roof stays: ${top}`);
assert.ok(footOf("flora.tree.tree_bang") < 0.15 && footOf("flora.forest.forest_pine") > 0.6 && footOf("structure.any") === 0.9);
console.log("tilecut ok: the rim, the walls", bot.toFixed(2));
{ // behind a pavement (0.28 m over its street) or an earth verge the bank of a cutting begins as high as that: from the street's own level it left a gutter as narrow as a foot (check 284: a ball lay in one)
  const { cutOf: cutIn, PAVE: P } = await import("../../../core/space.js"), of = (soft, wk) => { const a = { x: -60, y: 0, c: 0, up: 0 }, b = { x: 60, y: 0, c: 0, up: 0 }, g = cutIn([Object.assign([0, -60, 0, 60, 0], { a, b, hw: 6, wk, soft, r: 0 })], () => 2, 100, undefined, undefined, null, 2, 0.5); for (;;) { const q = g.next(); if (q.done) return q.value.banks.filter((q) => q?.[5] && Math.abs(q[0]) <= 60); } }; // (along its sides)
  for (const [soft, wk, h] of [[false, 2, P.walk], [true, 2, P.verge], [false, 0, 0]]) { const B = of(soft, wk); if (!(B.length > 20 && B.every((q) => Math.abs(q[2] - h) < 1e-6 && Math.abs(q[2] + q[5] * q[6] - 2.05) < 0.01))) throw new Error(`a cutting's bank does not begin at ${h} m and end on the hill: ${B.length} ${B[0]}`); }
}
