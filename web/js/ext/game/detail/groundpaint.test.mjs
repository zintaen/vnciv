import assert from "node:assert/strict";
import { kindAt, paintGround, parkTrees, KINDS } from "./groundpaint.js";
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
{ // an island that the country's cells take for water is painted, inside its own shore alone; without an island nothing is
  const did = [], ctx = { save() {}, restore() {}, clip() { did.push("clip"); }, rect(...r) { did.push(r.join()); }, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, fill() {}, fillRect() {} };
  paintGround(ctx, 64, 400, { cells: [1, 4, 4, null], isles: Object.assign(() => [], { dry: [sq(-300, 100, 100)] }) }); assert.deepEqual(did, ["clip", "0,0,32,32", "32,32,32,32"]);
  did.length = 0; paintGround(ctx, 64, 400, { cells: [1, 4, 4, 4] }); assert.deepEqual(did, []);
}
{ // the island that is left in the water is the one the drawn water has: its first point may lie outside the water's ring
  let n = 0; const ctx = { save() {}, restore() {}, clip() {}, rect() {}, beginPath() { n = 0; }, moveTo() { n++; }, lineTo() {}, closePath() {}, stroke() {}, fill() { ctx.n = n; }, fillRect() {} }, isle = [-401, 0, ...sq(-300, 0, 100)];
  paintGround(ctx, 64, 400, { cover, water: [sq(-400, -400, 500)], land: [isle], isles: Object.assign(() => [isle], { dry: [isle] }) }); assert.equal(ctx.n, 2);
}
console.log("groundpaint: ok");
const { alleyLamps } = await import("./draw.js");
const al = alleyLamps([[5, -100, 0, 100, 0], [6, -100, 50, 100, 50]], 400, [["lamp", -88, 1]]);
assert.ok(al.length >= 4 && al.length <= 6 && al.every(([x, y]) => Math.abs(y) < 5 && x > -80), JSON.stringify(al));
{ // where the country's cells are drawn as water, one swims; not beside a town's cell, whose land is laid over it
  const { cellWet } = await import("./groundpaint.js"), c = new Array(64).fill(1); assert.equal(cellWet(c, 400, 10, 10), true); assert.equal(cellWet(c, 400, 410, 0), false); assert.equal(cellWet(null, 400, 0, 0), false);
  c[0] = 7; assert.equal(cellWet(c, 400, -250, 250), false); assert.equal(cellWet(c, 400, 150, -150), true); c[63] = 2; assert.equal(cellWet(c, 400, 390, -390), false);
}
