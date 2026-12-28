// node web/js/ext/game/world/medians.test.mjs — the raised strip between two carriageways (medians.js): where it stands, how high, where it ends. The real squares: posts_clear.test.mjs.
import assert from "node:assert/strict";
import { topOf } from "../geom.js";
import { bars, LEAST, MEDIAN_M, medians } from "./medians.js";
import { PAVE, segGrid, widthOf } from "../../../core/space.js";

const W = 7, row = (c, ...p) => Object.assign([c, ...p], { w: W }), G = () => (x, y) => 0.01 * y;
const lay = (rows, way, o = {}) => { const g = medians(rows, { one: (r) => way[rows.indexOf(r)], road: segGrid(rows, (r) => (r[0] < 5 ? widthOf(r) / 2 : 0)), ground: G, bar: bars(rows, { touch: () => false, wet: () => false, ...o }) }); let q; do q = g.next(); while (!q.done); return q.value; };
const N = row(1, 5, -40, 5, 40), S = row(1, -5, 40, -5, -40); // (north on the right, south on the left: 10 m between their middles, 3 m between their edges)
for (const [rows, way] of [[[N, S], [1, 1]], [[row(1, 5, 40, 5, -40), row(1, -5, -40, -5, 40)], [-1, -1]]]) {
  const M = lay(rows, way), h = topOf([M]); assert.equal(M.runs, 1); assert.ok(M.metres > 76 && M.metres <= 80, `${M.metres}`);
  for (const x of [-1.4, 0, 1.4]) assert.ok(Math.abs(h(x, 10) - (0.1 + PAVE.road(1) + MEDIAN_M)) < 1e-4, `${h(x, 10)}`); assert.equal(h(1.6, 10), -Infinity); assert.equal(h(-1.6, 10), -Infinity);
  const P = M.position, I = M.index; let up = 0; for (let i = 0; i < I.length; i += 3) { const [a, b, c] = [I[i], I[i + 1], I[i + 2]].map((k) => P.slice(3 * k, 3 * k + 3)), n = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]); if (n < -1e-6) assert.fail("a face looks down"); if (n > 1) up++; } assert.ok(up > 1 && I.length / 3 <= 16, `${up} ${I.length / 3}`);
}
{ const M = medians([N, S], { one: () => 1, road: segGrid([N, S], () => W / 2), ground: (q) => () => (q === N ? 0.7 : 0) }); let q; do q = M.next(); while (!q.done); const h = topOf([q.value]), z = 0.7 + PAVE.road(1) + MEDIAN_M; // (one carriageway 0.7 m above the other: level from its side, so its pavement does not lie over the strip)
  for (const x of [1.4, 0, -1.3]) assert.ok(Math.abs(h(x, 0) - z) < 1e-4, `${x} ${h(x, 0)}`); }
assert.equal(lay([N, S], [1, -1]).runs, 0, "both the same way: no median"); assert.equal(lay([N, S], [1, 0]).runs, 0, "a street for both ways");
assert.equal(lay([N, row(1, -W - LEAST / 2 + 5, 40, -W - LEAST / 2 + 5, -40)], [1, 1]).runs, 0, "no room");
assert.equal(lay([N, S], [1, 1], { green: [[-1.5, -40, 1.5, -40, 1.5, 40, -1.5, 40]] }).runs, 0, "a mapped lawn stays one");
{ const h = topOf([lay([N, S], [1, 1], { zebras: [{ x: 5, y: 0, ux: 0, uy: 1, w: W }] })]); assert.equal(h(0, 0), -Infinity); assert.equal(h(0, 2.5), -Infinity); assert.ok(h(0, 8) > 0 && h(0, -8) > 0); } // (a crossing goes through)
{ const h = topOf([lay([N, S, row(3, -40, 0, 40, 0)], [1, 1, 0])]); assert.equal(h(0, 3.2), -Infinity); assert.ok(h(0, 8) > 0 && h(0, -8) > 0); } // (a street goes through)
console.log("ok medians");
