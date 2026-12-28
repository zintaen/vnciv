// node web/js/ext/world/built.test.mjs — the lit share by hour, the lamps' spacing, and a street's name on its straight run.
import assert from "node:assert/strict";
globalThis.Path2D ??= class { moveTo() {} lineTo() {} closePath() {} rect() {} };
const { litShare, along } = await import("./built.js");
const { streetNames } = await import("./names.js");
for (let h = 0; h < 24; h += 0.25) assert.ok(litShare(h) > 0 && litShare(h) <= 1, `hour ${h}: ${litShare(h)}`);
assert.ok(litShare(20) > litShare(23.5) && litShare(23.5) > litShare(3));
const at = [];
along([0, 0, 100, 0, 100, 100], 40, (x, y) => at.push([x, y]));
assert.deepEqual(at, [[20, 0], [60, 0], [100, 0], [100, 40], [100, 80]]); // (carried on round the bend)
// a street of three 100 m blocks running east, and a side street too short to matter
const way = (name) => [1, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, name, -1, -1];
const T = { half_m: 400, core: { strings: ["Lê Lợi"], nodes: [-150, 0, -50, 0, 50, 0, 150, 0, 50, 10], ways: [way(0), way(-1)],
  edges: [[0, 1, 0], [1, 2, 0], [2, 3, 0], [2, 4, 1]], ctrl: [], restrictions: [], signs: [], plates: [] } };
const N = streetNames(T, 1000, 2000);
assert.equal(N.length, 1);
assert.ok(N[0].n === "Lê Lợi" && Math.abs(N[0].a) < 1e-9 && Math.abs(N[0].L - 1.5) < 1e-9 && Math.abs(N[0].x - 1000) < 1e-6 && N[0].y === 2000, JSON.stringify(N[0]));
console.log("ok: lit share, lamps, street names");
{ // a house makes its cell and the ones around it lived in
  const { houseCells } = await import("./built.js");
  const N = houseCells({ x: [32768], y: [100] }, 16);
  assert.deepEqual([N[8], N[7], N[16 + 9], N[2 * 16 + 8], N[6]], [1, 1, 1, 0, 0]);
  assert.equal(houseCells(null, 16).some(Boolean), false);
}
{ // trees only on forest and mangrove cells, the same each time
  const { groveOf } = await import("./built.js");
  const cls = new Uint8Array(64 * 64).map((_, i) => (i % 64 < 32 ? 4 : 2)), t = { x: 120, y: 200, cls, h: null }, W = groveOf(t, 64);
  assert.ok(W.length > 60 && W.every((p) => p[0] < 0.5)); assert.deepEqual(W, groveOf(t, 64));
}
{ // a shores file: deltas from the square's corner to map units, a box an area
  const { decodeShores } = await import("./built.js");
  class P { constructor() { this.p = []; } moveTo(x, y) { this.p.push(["M", x, y]); } lineTo(x, y) { this.p.push(["L", x, y]); } closePath() {} }
  const d = decodeShores({ q: 40, water: [[[40, 80, 40, 0, 0, 40]]], streams: [[0, 0, 20, 20]] }, 2, 3, 256, P);
  assert.deepEqual(d.water[0].box, [513, 770, 514, 771]);
  const { dryHouses } = await import("./built.js"), h = { x: [0, 100, 200], y: [0, 0, 0] };
  assert.deepEqual(dryHouses(h, (i) => i === 0, [512 + 200 * 0.001, 768], 512, 768, 0.001), [0, 2]); // (on land; adrift; mapped afloat)
  assert.deepEqual(d.streams.p, [["M", 512, 768], ["L", 512.5, 768.5]]);
}
{ // a village's name stands at the village: off the woods, to the nearest houses on open land, else where it is
  const { seatOf } = await import("./built.js"), cls = new Uint8Array(64 * 64).fill(4), near = new Uint8Array(64 * 64);
  assert.equal(seatOf(cls, near, 64, 20, 20), null);
  cls[20 * 64 + 26] = 7; assert.deepEqual(seatOf(cls, near, 64, 20, 20), [26, 20]);
  near[20 * 64 + 20] = 1; assert.equal(seatOf(cls, near, 64, 20, 20), null);
}
