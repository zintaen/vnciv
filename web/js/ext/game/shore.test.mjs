// node web/js/ext/game/shore.test.mjs — the sea's shore in a near tile (shore.js): its line, its sand, an island's outline instead of the 100 m cells, rivers left alone.
import assert from "node:assert/strict";
import { dryShore, noBed, underHouses } from "./country.js";
import { shoreAt, shoreOf, lower } from "./shore.js";

const n = 68, at = (s, i, j) => shoreAt(s, i / 64, j / 64); // (the tile's 64 cells and 2 more on every side; i, j in cells of the tile)
const cells = (f) => Uint8Array.from({ length: n * n }, (_, k) => f((k % n) - 2, Math.floor(k / n) - 2));
// a straight coast: land (grass) up to cell 30, sea past it; bare ground in rows 10 to 19; a mapped beach in rows 40 to 49
const s = shoreOf(cells((i, j) => (i >= 30 ? 0 : j >= 10 && j < 20 ? 13 : 6)), [], (i, j) => i === 29 && j >= 40 && j < 50);
for (const j of [5.5, 15.5, 45.5]) { assert.ok(Math.abs(at(s, 30, j).d) < 8, "the line lies on the cells' edge"); assert.ok(at(s, 29.6, j).d > 30 && at(s, 30.4, j).d < -30); assert.equal(Math.round(at(s, 20, j).d), 127); }
assert.deepEqual([5.5, 15.5, 45.5].map((j) => Math.round(at(s, 29.7, j).sand)), [0, 1, 1], "sand: bare land and the mapped beach, not the grass");
const mud = shoreOf(cells((i, j) => (i >= 30 ? 0 : j < 20 ? 12 : 6)), [], (i, j) => j >= 40, "mud"); assert.deepEqual([5.5, 30.5, 45.5].map((j) => [Math.round(at(mud, 29.7, j).sand), Math.round(at(mud, 29.7, j).mud)]), [[0, 1], [0, 1], [1, 0]], "mangrove and a muddy coast: mud; a mapped beach there: sand");
// a one-cell islet stays, a one-cell channel too
const one = shoreOf(cells((i, j) => (i === 30 && j === 30 ? 4 : 0))); assert.ok(at(one, 30.5, 30.5).d > 20 && at(one, 30.5, 32).d < 0);
const gap = shoreOf(cells((i) => (i === 30 ? 0 : 4))); assert.ok(at(gap, 30.5, 30).d < -20 && at(gap, 31.5, 30).d > 20);
// a river's bank is none of its business, nor its mouth a shore of sand
const mouth = shoreOf(cells((i, j) => (i >= 30 ? 0 : j >= 30 && j < 34 ? 1 : 13))); assert.ok(at(mouth, 20, 32).river && at(mouth, 29, 32).river && !at(mouth, 29.5, 36).river); assert.ok(at(mouth, 20, 34.3).d > 100); for (let x = 28; x < 34; x += 0.1) { assert.ok(at(mouth, x, 32).d < 0, `no strip of land across the mouth at ${x}`); }
assert.equal(shoreOf(cells(() => 6)), null); assert.equal(shoreOf(cells((i) => (i > 40 ? 1 : 6))), null);
// an island's outline (a square from 20.3 to 24.6 cells, + the 2 cells of the rim) over cells that stand out of it to 26: nothing of them past the outline, the land inside it whole
const q = [22.3, 22.3, 26.6, 22.3, 26.6, 26.6, 22.3, 26.6], isle = shoreOf(cells((i, j) => (i >= 20 && j >= 20 && i < 25 && j < 25 ? 4 : 0)), [q]);
assert.ok(at(isle, 20.1, 22).d < 0 && at(isle, 24.9, 22).d < 0 && at(isle, 20.6, 22).d > 0 && at(isle, 24.3, 24.3).d > 0);
// a mapped coastline (land on its left: here it runs south to north at 30.5 cells, land to the west) over the cells' edge at 30; beyond its reach the cells tell
const line = shoreOf(cells((i) => (i >= 30 ? 0 : i < 10 ? 1 : 4)), [], undefined, "", [[32.5, 68, 32.5, 34, 32.5, 0]]);
assert.ok(Math.abs(at(line, 30.5, 34.2).d) < 14 && at(line, 30.25, 20).d > 10 && at(line, 31.2, 50).d < -40 && at(line, 5, 30).river && at(line, 20, 30).d > 120);
// low ground in the sea goes to 0 m, a rock and the land stay
const t = { G: 64, h: new Int16Array(65 * 65).fill(20) }; t.h[10 * 65 + 40] = 300; lower(t, s); assert.deepEqual([t.h[10 * 65 + 50], t.h[10 * 65 + 40], t.h[10 * 65 + 20]], [0, 300, 20]);
{ const c = shoreOf(cells((i) => (i >= 30.5 ? 0 : 6))), b = { G: 256, h: new Int16Array(257 * 257).fill(300) }; lower(b, c); assert.deepEqual([122, 125, 126, 140].map((i) => b.h[40 * 257 + i]), [300, 0, 0, 300]); assert.ok(b.h[40 * 257 + 123] > 1 && b.h[40 * 257 + 123] < 150, "a bluff rises from the line, not a step at once"); const was = b.h.slice(); lower(b, c); assert.deepEqual(b.h, was); } // (a bluff's foot by the land; a rock 300 m out)
// a few cells of "water" on the beach are land, a river's mouth is water
{ const c = Uint8Array.from({ length: 4096 }, (_, k) => { const i = k % 64, j = Math.floor(k / 64); return i < 20 ? 0 : i === 20 && j < 3 ? 1 : j === 40 ? 1 : 7; }); dryShore(c, 64); assert.deepEqual([c[20], c[2 * 64 + 20], c[40 * 64 + 20], c[40 * 64 + 50]], [7, 7, 1, 1]); }
// the sea is level at 0, land under 0 stays
{ const h = new Int16Array(16).fill(-50); noBed(h, Uint8Array.from([0, 7, 7, 7, 7, 7, 7, 7, 7]), 3); assert.deepEqual([...h].map((v, i) => (v ? -1 : i)).filter((i) => i >= 0), [0, 1, 4, 5]); }
// a house in a cell of water makes it land, but for a cell a river's line runs through
{ const c = new Uint8Array(64).fill(4); c[9] = c[10] = c[30] = 1; const u = (i) => ((i + 0.5) / 8) * 65535; underHouses(c, 8, { x: [u(1), u(6)], y: [u(1), u(3)] }, [{ kind: 3, xy: [u(6), u(0), u(6), u(7)] }]); assert.deepEqual([c[9], c[10], c[30]], [4, 1, 1]); }
console.log("ok shore");
