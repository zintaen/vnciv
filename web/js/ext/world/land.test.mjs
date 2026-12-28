// node web/js/ext/world/land.test.mjs: the land's class borders, its relief's light and its textures' size.
import assert from "node:assert/strict";
const { classAt, share, relief, textureScale, byRiver, nearLines, turnsOf, bareEarth, snowOn } = await import("./land.js");
const C = [2, 2, 4, 4, 2, 2, 4, 4, 2, 2, 4, 4, 2, 2, 2, 2];
assert.equal(classAt(C, 4, 0.5, 0.5), 2); assert.equal(classAt(C, 4, 3.5, 0.5), 4); assert.equal(classAt(C, 4, -3, 9), 2); // (outside: the nearest cell's)
assert.equal(classAt(C, 4, 2.1, 2.9), 2); assert.equal(classAt(C, 4, 3.2, 2.6), 4); // (a corner is cut, not stepped)
const slope = (a, b) => (i, j) => 100 * (a * i + b * j); // dm: 10 m a 100 m cell
assert.equal(relief(slope(0, 0), 3, 3, 100), 1);
assert.ok(relief(slope(1, 1), 3, 3, 100) > 1.1 && relief(slope(-1, -1), 3, 3, 100) < 0.9); // (rising to the south-east: it faces north-west, the light)
for (const px of [13, 28, 60, 140, 280]) { const k = textureScale(px); assert.ok(k * px >= 0.33 && (k * 256) % 1 === 0, `${px}: ${k}`); } // (a texture px never under a third of a screen px; doubled in steps)
const W = [0, 1, 0, 1]; // (a straight bank: half a cell in, all water; on the border, half)
assert.ok(share(W, 2, 1.5, 1) > 0.8 && Math.abs(share(W, 2, 1, 1) - 0.5) < 1e-6 && share(W, 2, 0.5, 1) < 0.2);
const R = byRiver([{ kind: 3, xy: [0, 32768, 65536, 32768] }, { kind: 4, xy: [0, 0, 65536, 0] }], 16, 1); // (a river across the middle; a canal is none)
assert.deepEqual([6, 7, 8, 9, 10].map((j) => R[j * 16 + 5]), [0, 1, 1, 1, 0]); assert.equal(R[0], 0);
const NL = nearLines([{ xy: [0, 32768, 65536, 32768] }], 32, 4); // (a road across the middle: near it, its nearest point)
assert.ok(Math.abs(NL.y[14 * 32 + 9] - 16) < 1e-6 && Math.abs(NL.x[14 * 32 + 9] - 9.5) < 0.3); assert.ok(Number.isNaN(NL.x[3 * 32 + 9]));
const TU = turnsOf([{ xy: [0, 0, 65536, 65536] }], 64); // (45°: turn 2 of 4, by the line)
assert.ok(TU.every((t) => t >= 0 && t < 4) && TU[20 * 64 + 22] === 2);
assert.equal(turnsOf([{ xy: [0, 30000, 65536, 30000] }], 64)[31 * 64 + 30], 0); assert.equal(turnsOf([{ xy: [30000, 0, 30000, 65536] }], 64)[31 * 64 + 30], 0); // (along or across: one turn)
{ // two neighbours work out the same turns at their edge: with a wider margin nothing changes
  const l = [{ xy: [10000, 2000, 60000, 30000, 90000, 50000] }, { xy: [70000, 60000, 130000, 9000] }];
  assert.deepEqual(turnsOf(l, 64, 0, 0, 16), turnsOf(l, 64, 0, 0, 32));
}
{ // a part of a tile sees the same line as the whole
  const l = [{ xy: [0, 32768, 65536, 32768] }], a = nearLines(l, 32, 16, { K: 4, i: 1, j: 1 }); // (its lower edge is the line)
  assert.ok(Math.abs(a.y[31 * 32 + 9] - 32) < 1e-6 && Number.isNaN(a.x[3 * 32 + 9]));
}
{ // bare ground: sand low by the sea or by a river, earth inland and on a slope
  const t = (o) => ({ z: 9, x: 0, y: 0, G: 8, h: new Int16Array(81), cls: new Uint8Array(64).fill(13), water: [], ...o }), of = (o) => bareEarth(t(o))[27];
  assert.equal(of({}), 16); assert.equal(of({ sea: () => true }), 13);
  assert.equal(of({ water: [{ kind: 3, xy: [0, 32768, 65536, 32768] }] }), 13);
  assert.equal(of({ sea: () => true, h: Int16Array.from({ length: 81 }, (_, k) => 200 * (k % 9)) }), 16); // (20 m a cell)
}
{ // snow on Fansipan (3,143 m), none at Sa Pa (1,500 m) or on a ridge at 2,400 m
  assert.ok(snowOn(3143, 1) > 0.9 && snowOn(1500, 1) === 0 && snowOn(2400, 1, 1) === 0 && snowOn(3143, 0.4) < snowOn(3143, 1));
}
console.log("ok: land");
