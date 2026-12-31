// node web/js/ext/game/shore.test.mjs — the sea's shore in a near tile (shore.js): its line, its sand, an island's outline instead of the 100 m cells, rivers left alone.
import assert from "node:assert/strict";
import { dryShore, noBed } from "./country.js";
import { shoreAt, shoreOf, lower } from "./shore.js";

const n = 68, at = (s, i, j) => shoreAt(s, i / 64, j / 64); // (the tile's 64 cells and 2 more on every side; i, j in cells of the tile)
const cells = (f) => Uint8Array.from({ length: n * n }, (_, k) => f((k % n) - 2, Math.floor(k / n) - 2));
// a straight coast: land (grass) up to cell 30, sea past it; bare ground in rows 10 to 19; a mapped beach in rows 40 to 49
const s = shoreOf(cells((i, j) => (i >= 30 ? 0 : j >= 10 && j < 20 ? 13 : 6)), [], (i, j) => i === 29 && j >= 40 && j < 50);
for (const j of [5.5, 15.5, 45.5]) { assert.ok(Math.abs(at(s, 30, j).d) < 8, "the line lies on the cells' edge"); assert.ok(at(s, 29.6, j).d > 30 && at(s, 30.4, j).d < -30); assert.equal(Math.round(at(s, 20, j).d), 127); }
assert.deepEqual([5.5, 15.5, 45.5].map((j) => Math.round(at(s, 29.7, j).sand)), [0, 1, 1], "sand: bare land and the mapped beach, not the grass");
const mud = shoreOf(cells((i, j) => (i >= 30 ? 0 : j < 20 ? 12 : 6)), [], (i, j) => j >= 40, ["mud", "mud", "mud", "mud"]); assert.deepEqual([5.5, 30.5, 45.5].map((j) => [Math.round(at(mud, 29.7, j).sand), Math.round(at(mud, 29.7, j).mud)]), [[0, 1], [0, 1], [1, 0]], "mangrove and a muddy coast: mud; a mapped beach there: sand");
// the kind goes from corner to corner little by little, the same on both sides of a tile's edge; rock is sand and mud at once
{ const c = cells((i, j) => (j >= 30 ? 0 : 6)), a = shoreOf(c, [], undefined, ["sand", "rock", "sand", "rock"]), b = shoreOf(c, [], undefined, ["rock", "mud", "rock", "mud"]), k = (s, i) => { const q = at(s, i, 29.7); return [q.sand, q.mud, q.rock].map((v) => +v.toFixed(1)); };
  assert.deepEqual([k(a, 0.1), k(a, 32), k(a, 64), k(b, 0), k(b, 32), k(b, 63.9)], [[1, 0, 0], [0.5, 0, 0.5], [0, 0, 1], [0, 0, 1], [0, 0.5, 0.5], [0, 1, 0]]); }
// a one-cell islet stays, a one-cell channel too
const one = shoreOf(cells((i, j) => (i === 30 && j === 30 ? 4 : 0))); assert.ok(at(one, 30.5, 30.5).d > 10 && at(one, 30.5, 32).d < 0);
const gap = shoreOf(cells((i) => (i === 30 ? 0 : 4))); assert.ok(at(gap, 30.5, 30).d < -15 && at(gap, 31.5, 30).d > 20);
// a river's bank is none of its business, nor its mouth a shore of sand
const mouth = shoreOf(cells((i, j) => (i >= 30 ? 0 : j >= 30 && j < 34 ? 1 : 13))); assert.ok(at(mouth, 20, 32).river && at(mouth, 29, 32).river && !at(mouth, 29.5, 36).river); assert.ok(at(mouth, 20, 34.3).d > 100); for (let x = 28; x < 34; x += 0.1) { assert.ok(at(mouth, x, 32).d < 0, `no strip of land across the mouth at ${x}`); }
assert.equal(shoreOf(cells(() => 6)), null); assert.equal(shoreOf(cells((i) => (i > 40 ? 1 : 6))), null);
// an island's outline (a square from 20.3 to 24.6 cells, + the 2 cells of the rim) over cells that stand out of it to 26: nothing of them past the outline, the land inside it whole
const q = [22.3, 22.3, 26.6, 22.3, 26.6, 26.6, 22.3, 26.6], isle = shoreOf(cells((i, j) => (i >= 20 && j >= 20 && i < 25 && j < 25 ? 4 : 0)), [q]);
assert.ok(at(isle, 20.1, 22).d < 0 && at(isle, 24.9, 22).d < 0 && at(isle, 20.6, 22).d > 0 && at(isle, 24.3, 24.3).d > 0);
// a mapped coastline (land on its left: here it runs south to north at 30.5 cells, land to the west) over the cells' edge at 30; beyond its reach the cells tell
const line = shoreOf(cells((i) => (i >= 30 ? 0 : i < 10 ? 1 : 4)), [], undefined, [], [[32.5, 68, 32.5, 34, 32.5, 0]]);
assert.ok(Math.abs(at(line, 30.5, 34.2).d) < 14 && at(line, 30.25, 20).d > 10 && at(line, 31.2, 50).d < -40 && at(line, 5, 30).river && at(line, 20, 30).d > 120);
// low ground in the sea goes to 0 m, a rock and the land stay
const t = { G: 64, h: new Int16Array(65 * 65).fill(20) }; t.h[10 * 65 + 40] = 300; lower(t, s); assert.deepEqual([t.h[10 * 65 + 50], t.h[10 * 65 + 40], t.h[10 * 65 + 20]], [0, 300, 20]);
{ const a = { G: 64, cls: new Uint8Array(4096), h: new Int16Array(65 * 65).fill(-20) }; lower(a, isle); assert.deepEqual([a.h[22 * 65 + 22] > 0, a.h[22 * 65 + 30]], [true, -20], "an outline's land in the sea's cells comes up"); }
{ const c = shoreOf(cells((i) => (i >= 30.5 ? 0 : 6))), b = { G: 256, h: new Int16Array(257 * 257).fill(300) }; lower(b, c); assert.deepEqual([122, 125, 126, 140].map((i) => b.h[40 * 257 + i]), [300, 0, 0, 300]); assert.ok(b.h[40 * 257 + 123] > 1 && b.h[40 * 257 + 123] < 150, "a bluff rises from the line, not a step at once"); const was = b.h.slice(); lower(b, c); assert.deepEqual(b.h, was); } // (a bluff's foot by the land; a rock 300 m out)
// a few cells of "water" on the beach are land, a river's mouth is water
{ const c = Uint8Array.from({ length: 4096 }, (_, k) => { const i = k % 64, j = Math.floor(k / 64); return i < 20 ? 0 : i === 20 && j < 3 ? 1 : j === 40 ? 1 : 7; }); dryShore(c, 64); assert.deepEqual([c[20], c[2 * 64 + 20], c[40 * 64 + 20], c[40 * 64 + 50]], [7, 7, 1, 1]); }
// the sea is level at 0, land under 0 stays
{ const h = new Int16Array(16).fill(-50); noBed(h, Uint8Array.from([0, 7, 7, 7, 7, 7, 7, 7, 7]), 3); assert.deepEqual([...h].map((v, i) => (v ? -1 : i)).filter((i) => i >= 0), [0, 1, 4, 5]); }
// a house in a cell of water makes it land, but for a cell a river's line runs through
{ // a lake by its own bank (clockwise: the land on its left): true to a metre or two between the cells, its water level, its shore rising out of it, and the far side of a dam as it was
  const { bankOf, bankAt, settle } = await import("./shore.js"), at = (b, x, y) => bankAt(b, (x - 2) / 64, (y - 2) / 64), b = bankOf(68, [[20.3, 20, 40.6, 20, 40.6, 40, 20.3, 40, 20.3, 20]]);
  assert.equal(bankOf(68, []), null); assert.equal(at(b, 10, 30), null); assert.equal(at(b, 30, 30), null, "the cells tell in the middle");
  for (const [x, y, m] of [[20.8, 30, -50], [20, 30, 30], [40.9, 30, 30], [30, 20.4, -40], [30, 19.5, 50]]) assert.ok(Math.abs(at(b, x, y) - m) < 3, `${x} ${y}: ${at(b, x, y)} for ${m}`);
  const G = 256, P = G + 1, cls = new Uint8Array(64 * 64).fill(4), h = new Int16Array(P * P).fill(300), t = { G: 64, F: G, hf: h, h: new Int16Array(65 * 65), cls, bank: b }; // (cells 18 … 38 of the tile, the first and last column of the lake not)
  for (let y = 18; y < 38; y++) for (let x = 19; x < 38; x++) { cls[y * 64 + x] = 1; for (let j = 0; j <= 4; j++) for (let i = 0; i <= 4; i++) h[(y * 4 + j) * P + x * 4 + i] = 250; }
  for (let y = 0; y < P; y++) for (let x = 0; x < 74; x++) h[y * P + x] = x < 70 ? 100 : h[y * P + x];
  settle(t); const z = (x, y) => h[Math.round((y - 2) * 4) * P + Math.round((x - 2) * 4)];
  assert.deepEqual([z(20.5, 30), z(30, 30), z(40.5, 30)], [250, 250, 250]); assert.ok(z(40.75, 30) > 250 && z(40.75, 30) < 262 && z(42.5, 30) === 300 && z(19, 30) === 100, [z(40.75, 30), z(42.5, 30), z(19, 30)].join());
}
{ // a lake over the side of two tiles, a part of it beside the side in one of them, its bed in a gorge: both have the side at the same heights, water and shore
  const { bankOf, settle } = await import("./shore.js"), wet = (x, y) => x >= 55 && x < (y < 30 ? 63 : 70) && y >= 20 && y < 40, tall = (x, y) => Math.round(200 + 9 * Math.abs(x - 61) + 40 * Math.max(0, 22 - y) + 3 * y), G = 64, F = 256, P = F + 1, side = [0, 64].map((o) => {
    const ring = [55, 20, 63.4, 20, 63.4, 30, 70, 30, 70, 40, 55, 40, 55, 20].map((v, i) => v + 2 - (i % 2 ? 0 : o)), round = Uint8Array.from({ length: 68 * 68 }, (_, k) => (wet((k % 68) - 2 + o, Math.floor(k / 68) - 2) ? 1 : 4)), cls = Uint8Array.from({ length: G * G }, (_, k) => (wet((k % G) + o, Math.floor(k / G)) ? 1 : 4)), h = Int16Array.from({ length: P * P }, (_, k) => tall((k % P) / 4 + o, Math.floor(k / P) / 4));
    settle({ G, F, hf: h, cls, round, bank: bankOf(68, [ring]) }); return Array.from({ length: P }, (_, j) => h[j * P + (o ? 0 : F)]); });
  assert.deepEqual(side[0], side[1]); assert.ok(side[0].some((v, j) => v !== tall(64, j / 4)));
}
{ // an islet clicked with four corners has none; a big lake, one mapped finely and a piece cut at the tile's edge stay as they are
  const { rounded } = await import("./shore.js"), sq = (n, w) => { const l = []; for (const [x, y, u, v] of [[0, 0, 1, 0], [w, 0, 0, 1], [w, w, -1, 0], [0, w, 0, -1]]) for (let i = 0; i < n; i++) l.push(x + (u * w * i) / n, y + (v * w * i) / n); return [...l, 0, 0]; };
  const r = rounded(sq(1, 3)); let area = 0, turn = 0; for (let i = 0; i + 3 < r.length; i += 2) { area += (r[i] * r[i + 3] - r[i + 2] * r[i + 1]) / 2; if (i) turn = Math.max(turn, Math.abs(Math.atan2((r[i] - r[i - 2]) * (r[i + 3] - r[i + 1]) - (r[i + 1] - r[i - 1]) * (r[i + 2] - r[i]), (r[i] - r[i - 2]) * (r[i + 2] - r[i]) + (r[i + 1] - r[i - 1]) * (r[i + 3] - r[i + 1])))); }
  assert.ok(area > 7.5 && area < 9.5 && turn < 0.7 && r[0] === r.at(-2) && r[1] === r.at(-1), [area, turn].join());
  for (const l of [sq(1, 20), sq(20, 3), sq(1, 3).slice(0, 8)]) assert.equal(rounded(l), l);
}
console.log("ok shore");
{ // an island's own outline is drawn from the outline, not from the texels of 25 m: a round one is round, its area kept; and one known by its cells alone has no stair
  const { stones, stoneTop } = await import("./shore.js"), n = 68, sea = new Uint8Array(n * n), ring = Array.from({ length: 64 }, (_, i) => [10 + 3 * Math.cos(i / 64 * 2 * Math.PI), 10 + 3 * Math.sin(i / 64 * 2 * Math.PI)]).flat(), s = shoreOf(sea, [ring]);
  let worst = 0, area = 0; for (let a = 0; a < 360; a += 3) { let r = 2; while (shoreAt(s, (8 + r * Math.cos(a / 57.3)) / 64, (8 + r * Math.sin(a / 57.3)) / 64).d > 0) r += 0.01; worst = Math.max(worst, Math.abs(r - 3)); area += (r * r) / 9 / 120; }
  assert.ok(worst < 0.04 && Math.abs(area - 1) < 0.01, `a round island: ${worst.toFixed(3)} cells off, area ${area.toFixed(3)}`);
  const step = Uint8Array.from(sea, (_, i) => (i % n) + Math.floor(i / n) < 20 ? 6 : 0), q = shoreOf(step), at = []; for (let k = 5; k < 11; k += 0.05) at.push((() => { let e = -3; while (shoreAt(q, (k + e) / 64, (16 - k + e) / 64).d > 0) e += 0.01; return e; })());
  const mean = at.reduce((a, b) => a + b, 0) / at.length; assert.ok(Math.max(...at) - Math.min(...at) < 0.12, `a stair of ${(Math.max(...at) - Math.min(...at)).toFixed(2)} cells`); assert.ok(Math.abs(mean) < 0.6);
  const box = [0, 0, 60, 0, 60, 30, 0, 30], S = stones(box); assert.deepEqual(S, stones(box)); assert.ok(S.length > 3 && S.length < 60); let on = 0; for (let y = -15; y < 45; y++) for (let x = -15; x < 75; x++) on += stoneTop(S, x, y) > 0; assert.ok(on > 0.8 * 1800 && on < 1.3 * 1800, `boulders over ${on} of 1800 m²`);
}
{ // a low corner alone in the sea goes down, a steep one stays, and so does one at the tile's edge
  const { clear } = await import("./shore.js"), G = 256, h = new Int16Array((G + 1) ** 2), k = (i, j) => j * (G + 1) + i, s = shoreOf(new Uint8Array(68 * 68)); h[k(40, 40)] = 80; h[k(41, 40)] = 60; h[k(90, 90)] = 400; h[k(0, 50)] = 80;
  clear(h, G, s); assert.deepEqual([h[k(40, 40)], h[k(41, 40)], h[k(90, 90)], h[k(0, 50)]], [0, 0, 400, 80]);
}
{ // the sea's floor beside a reef does not pull its edge under the water; a pit far from the sea keeps its depth
  const { lower } = await import("./shore.js"), G = 64, n = 68, cells = new Uint8Array(n * n).fill(13); for (let j = 0; j < n; j++) for (let i = 0; i < 12; i++) cells[j * n + i] = 0;
  const s = shoreOf(cells), h = new Int16Array((G + 1) ** 2).fill(20), t = { G, h, cls: new Uint8Array(G * G).fill(13) }; h[30 * (G + 1) + 10] = -3000; h[30 * (G + 1) + 50] = -900;
  lower(t, s); assert.ok(h[30 * (G + 1) + 10] >= 0); assert.equal(h[30 * (G + 1) + 50], -900);
}
