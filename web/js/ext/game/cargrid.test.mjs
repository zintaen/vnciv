// The grid of the near vehicles answers as the whole list does: the same ones, in the same order.
import assert from "node:assert/strict";
import { carGrid } from "./cargrid.js";
let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
const L = Array.from({ length: 700 }, (_, id) => ({ id, x: r() * 900 - 450, y: r() * 900 - 450 })), g = carGrid();
const ask = (x, y, R) => g.in(L, x - R, y - R, x + R, y + R), near = (l, x, y, R) => l.filter((a) => Math.abs(a.x - x) < R && Math.abs(a.y - y) < R).map((a) => a.id);
assert.equal(ask(0, 0, 10), L); // (nobody said that they stand: the list)
g.settle(true); let few = 0;
for (let k = 0; k < 3000; k++) { const x = r() * 1000 - 500, y = r() * 1000 - 500, R = [0.5, 9, 20, 60, 200, Infinity][k % 6], q = ask(x, y, R); few += q.length < 60; assert.deepEqual(near(q, x, y, R), near(L, x, y, R)); }
assert.ok(few > 1500); // (and it does look at a few only)
for (const a of L) a.x += 40; g.settle(false); assert.equal(ask(0, 0, 10), L); g.settle(true); assert.deepEqual(near(ask(5, 5, 20), 5, 5, 20), near(L, 5, 5, 20)); // (they drove on)
L.splice(3, 5); assert.deepEqual(near(ask(5, 5, 60), 5, 5, 60), near(L, 5, 5, 60)); // (somebody was knocked out of it)
console.log("cargrid: ok");
