import assert from "node:assert/strict";
import { FILL, kindAt, paintGround, parkTrees, shoreLines, KINDS } from "./groundpaint.js";
import { ownRings, shoreline } from "./tiles.js";
const sq = (x, y, w) => [x, y, x + w, y, x + w, y + w, x, y + w], park = KINDS.indexOf("park"), pitch = KINDS.indexOf("pitch");
const cover = [[park, sq(-200, -200, 300), sq(-20, -20, 40)], [pitch, sq(-180, -180, 60)]];
assert.equal(kindAt(cover, -100, 0), "park"); assert.equal(kindAt(cover, 0, 0), null); assert.equal(kindAt(cover, -150, -150), "pitch"); assert.equal(kindAt(cover, 300, 300), null);
const a = parkTrees(cover, 400, 7, () => true), b = parkTrees(cover, 400, 7, () => true);
assert.deepEqual(a, b); assert.ok(a.length > 300 && a.every(([x, y]) => kindAt(cover, x, y) === "park"));
assert.equal(parkTrees(cover, 400, 7, () => false).length, 0);
assert.ok(parkTrees(cover, 400, 7, () => true, [[-100, 0]]).length < a.length);
const painted = (cells) => { let all = 0, rects = 0; paintGround({ fillRect: () => all++, rect: () => rects++, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {} }, 64, 400, { cells }); return [all, rects]; };
assert.deepEqual(painted(null), [1, 0]); assert.deepEqual(painted([4, 4, 7, 4]), [0, 1]); // (a forest keeps the land's own picture)
{ // the water is taken out of the paint, last of all, never painted: the see-through floor is drawn over the water's own surface
  const did = [], ctx = { beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, fillRect() {}, fill() { did.push(ctx.globalCompositeOperation); } };
  paintGround(ctx, 64, 400, { cover, water: [sq(-400, -400, 500)] }); assert.deepEqual(did.slice(-1), ["destination-out"]); assert.equal(ctx.globalCompositeOperation, "source-over");
}
{ // two squares side by side paint the country's cells alike on either side of their seam: town against country, and an edge cell of water beside a town's
  const cls = (i, j) => (j === 2 && i === 4 ? 1 : i > 4 ? 7 : j > 5 ? 8 : 4), sq4 = (i0) => { const c = []; for (let j = -2; j < 6; j++) for (let i = -2; i < 6; i++) c.push(cls(i0 + i, j)); return c; };
  const rects = (i0) => { const R = []; paintGround({ rect: (...r) => R.push(r), beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {} }, 64, 200, { cells: sq4(i0), rim: 2 }); return (x, y) => R.some(([a, b, w, h]) => x >= a && y >= b && x < a + w && y < b + h); };
  const A = rects(0), B = rects(4); for (let y = 4; y < 64; y += 8) for (let x = -12; x < 16; x += 4) assert.equal(A(64 + x, y), B(x, y), `${x} ${y}`);
  assert.equal(A(60, 40), false); assert.equal(A(68, 40), true); assert.ok(B(2, 40));
}
{ // what a square needs of those round it: which are villages, and the houses at the seam in its own metres
  const { configure, seamRound } = await import("./tiles.js"), h = (x, y) => [50, 0, ...sq(x, y, 10)];
  configure({ load: async (x, y) => (x === 5 && y === 5 ? { half_m: 400, buildings: [] } : x === 6 && y === 5 ? { half_m: 400, buildings: Array(249).fill(h(0, 0)), buildings_ms: [h(-398, 0)] } : null) });
  const r = await seamRound(5, 5); assert.deepEqual(r.vil, [null, null, null, null, true, false, null, null, null]); assert.deepEqual(r.near, [[50, 0, 402, 0, 412, 0, 412, 10, 402, 10]]);
}
{ // an island that the country's cells take for water is painted, inside its own shore alone; without an island nothing is
  const did = [], ctx = { save() {}, restore() {}, clip() { did.push("clip"); }, rect(...r) { did.push(r.join()); }, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, fill() {}, fillRect() {} };
  paintGround(ctx, 64, 400, { cells: [1, 4, 4, null], isles: Object.assign(() => [], { dry: [sq(-300, 100, 100)] }) }); assert.deepEqual(did, ["clip", "0,0,32,32", "32,32,32,32"]);
  did.length = 0; paintGround(ctx, 64, 400, { cells: [1, 4, 4, 4] }); assert.deepEqual(did, []);
}
{ // an island over two squares: a beach along its shore, none along the squares' edge between them
  const isle = [-100, 300, 100, 300, 100, 500, -100, 500], cut = (dy) => ownRings([isle.map((v, i) => (i % 2 ? v - dy : v))], 400), long = (dy) => shoreLines(cut(dy), 400).reduce((n, [x, y, u, v]) => n + Math.hypot(u - x, v - y), 0);
  assert.equal(long(0), 400); assert.equal(long(800), 400); assert.equal(shoreLines([isle], 800).length, 4);
}
{ // a lake's outline over two squares, each knowing 40 m past their edge: its corners go, and both draw the same shore up to the seam
  const lake = [-300, 100, -190, 330, -150, 407, -60, 640, 210, 610, 260, 428, 300, 150], of = (dy) => shoreline(ownRings([lake.map((v, i) => (i % 2 ? v - dy : v))], 440), 400, 0, dy, () => false).flatMap((r) => ownRings([r], 400))[0];
  const seam = (r, y) => r.filter((v, i) => i % 2 === 0 && Math.abs(r[i + 1] - y) < 1e-6).sort((a, b) => a - b), a = seam(of(0), 400), b = seam(of(800), -400); assert.equal(a.length, 2); a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 0.01, `${a} ${b}`));
  assert.ok(!of(0).some((v, i, r) => i % 2 === 0 && Math.hypot(v + 300, r[i + 1] - 100) < 2)); assert.deepEqual(shoreline([lake], 1000, 0, 0, () => true), [lake]);
}
{ // the island that is left in the water is the one the drawn water has: its first point may lie outside the water's ring
  let n = 0; const ctx = { save() {}, restore() {}, clip() {}, rect() {}, beginPath() { n = 0; }, moveTo() { n++; }, lineTo() {}, closePath() {}, stroke() {}, fill() { ctx.n = n; }, fillRect() {} }, isle = [-401, 0, ...sq(-300, 0, 100)];
  paintGround(ctx, 64, 400, { cover, water: [sq(-400, -400, 500)], land: [isle], isles: Object.assign(() => [isle], { dry: [isle] }) }); assert.equal(ctx.n, 2);
}
{ // past the shore line the paint is taken off, the half of the square that is sea
  const R = [], ctx = { save() {}, restore() {}, clip() {}, rect: (...r) => R.push([...r, ctx.globalCompositeOperation]), beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, fill() {}, fillRect() {} };
  paintGround(ctx, 64, 400, { cells: [4, 4, 4, 4], sea: (u) => (u > 0 ? true : u < -300 ? null : false) }); assert.equal(R.length, 32); assert.deepEqual(R[5], [32, 10, 36, 2, "destination-out"]);
}
console.log("groundpaint: ok");
const { alleyLamps } = await import("./draw.js");
const al = alleyLamps([[5, -100, 0, 100, 0], [6, -100, 50, 100, 50]], 400, [["lamp", -88, 1]]);
assert.ok(al.length >= 4 && al.length <= 6 && al.every(([x, y]) => Math.abs(y) < 5 && x > -80), JSON.stringify(al));
{ // the painter's edges are wavy, and the feet go by the same line: up to 18 m off the cells' own, never farther, and on both sides of it
  const { cellWet } = await import("./groundpaint.js"), c = Array.from({ length: 64 }, (_, i) => (i % 8 < 4 ? 7 : 1)), H = 400, off = []; // (a town on the west, water on the east: the first row of water beside it is its shore)
  for (let y = -390; y < 390; y += 7) for (let x = -390; x < 390; x += 7) if (cellWet(c, H, x, y) !== cellWet(c, H, x, y, 0, [1099, 1921])) off.push(x - 100);
  assert.ok(off.length > 20 && Math.min(...off) < 0 && Math.max(...off) <= 20 && Math.min(...off) >= -20, `${off.length} ${Math.min(...off)} ${Math.max(...off)}`);
}
{ // where the country's cells are drawn as water, one swims; not beside a town's cell, whose land is laid over it
  const { cellWet } = await import("./groundpaint.js"), c = new Array(64).fill(1); assert.equal(cellWet(c, 400, 10, 10), true); assert.equal(cellWet(c, 400, 410, 0), false); assert.equal(cellWet(null, 400, 0, 0), false);
  c[0] = 7; assert.equal(cellWet(c, 400, -250, 250), false); assert.equal(cellWet(c, 400, 150, -150), true); c[63] = 2; assert.equal(cellWet(c, 400, 390, -390), false);
}
{ // water that no mapped river runs through is the bay: only its half beside the town is land, and a house in it has no yard
  const { afloat, cellWet, openWater, OPEN_WATER } = await import("./groundpaint.js"), H = 200, c = [7, 1, 1, 4, 4, 1, 1, 4, 4, 4, 1, 4, 4, 4, 4, 4], q = openWater(c, H, 0, { rivers: [[8, -80, 190, -20, 190]] }), h = (x, y) => [5, 0, ...sq(x, y, 8)];
  assert.deepEqual(q.map((v) => v === OPEN_WATER), c.map((v, i) => v === 1 && i !== 1)); assert.equal(cellWet(q, H, -50, 150), false);
  assert.equal(cellWet(q, H, -90, 90), false); assert.equal(cellWet(q, H, -20, 20), true); assert.equal(cellWet(q, H, 50, 50), true);
  assert.equal(afloat(q, H, h(50, 50)), true); assert.equal(afloat(q, H, h(-90, 85)), false); assert.equal(afloat(q, H, h(-150, 0)), false); assert.equal(afloat(null, H, h(0, 0)), false);
}
{ // a house by itself is told from those that stand together, however far across the tile it lies
  const { apart } = await import("./groundpaint.js"), h = (x, y) => [5, 0, ...sq(x, y, 8)], town = [0, 15, 30, 45].map((x) => h(x % 30, x > 15 ? 15 : 0)), farm = [h(300, -300), h(315, -300)];
  assert.deepEqual(apart([...farm, ...town]), [town, farm]);
  assert.deepEqual(apart([...farm, ...farm]), [[], [...farm, ...farm]]);
}
{ // a river's island that the country's shore line takes for sea is grass, though no cell of it is water (Huế: a rim round open water)
  const laid = (sea) => { let n = 0; const ctx = { save() {}, restore() {}, clip() {}, rect() { n++; }, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {} }; paintGround(ctx, 64, 400, { cells: [3, 3, 3, 3], isles: Object.assign(() => [], { dry: [sq(0, 0, 200)] }), sea }); return n; }, dry = () => false;
  assert.equal(laid(Object.assign(() => false, { raw: () => true })) - laid(Object.assign(() => false, { raw: dry })), 64);
}
{ // under a scene's square the forest's cells have the forest's floor, not the town's dull green
  const R = [], ctx = { rect: () => R.push(ctx.fillStyle), fillRect: () => R.push("all"), beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {} }, w = new Array(64).fill(7); w[27] = 4;
  paintGround(ctx, 64, 200, { woods: w }); assert.deepEqual([R[0], R.length], ["all", 2]);
}
{ // a town's houses go into the paint in small paths (closePath takes as long as its path is: 100 ms for one of them all), every house once in each of the two coats
  let most = 0, all = 0; const drawn = [];
  globalThis.Path2D = class { n = 0; moveTo() {} lineTo() {} closePath() { this.n++; all++; most = Math.max(most, this.n); } addPath(q) { this.sum = (this.sum || 0) + q.n; } };
  paintGround({ rect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill(P) { if (P?.sum) drawn.push(P.sum); }, stroke() {} }, 64, 400, { cells: [8, 8, 8, 8], near: Array.from({ length: 1000 }, (_, i) => [50, 0, ...sq(i % 90, i % 70, 9)]) });
  assert.ok(most <= 32); assert.equal(all, 1000); assert.deepEqual(drawn, [1000, 1000]); delete globalThis.Path2D;
}
{ // a mapped wood half on the country's forest: in the world it gives way to the forest's floor there, on the 2.5D map (hollow) it is painted whole, not cut along the cells; round it the forest gets its floor, inside the forest's cells alone
  const cut = (hollow) => { let in_ = 0, wood = null, fringe = 0; const c = { save() {}, restore: () => (in_ = 0), clip: () => (in_ = 1), rect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill: (rule) => { if (rule) wood = in_; }, stroke: () => { if (in_ && c.strokeStyle === FILL.wood) fringe++; } }; paintGround(c, 64, 400, { cells: [4, 8, 8, 4], cover: [[2, [-300, -300, 300, -300, 300, 300, -300, 300]]], hollow }); return [wood, fringe]; };
  assert.deepEqual([cut(false), cut(true)], [[1, 0], [0, 1]]);
}
{ // an island in a scene's river is left to its own ground: the town's paint is taken off it, once; a tile's own picture (cells) and a square without islands keep theirs
  const cleared = (o) => { let n = 0; paintGround({ save() {}, restore() {}, clip() {}, clearRect: () => n++, fillRect() {}, rect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {} }, 64, 400, { hollow: true, own: [[-90, -90, 90, -90, 90, 90, -90, 90]], ...o }); return n; };
  assert.deepEqual([cleared({ woods: [8] }), cleared({ woods: [8], own: [] }), cleared({ cells: [8] })], [1, 0, 0]);
}
