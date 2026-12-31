// node web/js/ext/game/filled.test.mjs: the filled land's list: a tile's corners, the same corners round a street tile, across the edge of two near tiles, and under the finer heights
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { raise, roundTile, WIDE, REACH } from "./filled.js";
import { withFine } from "./country.js";

const P = 65, doc = { cls: { "0/0": [7, 1, 7] }, tiles: { "0/0": [10 * P + 63, 2, 22], "1/0": [10 * P, 2, 22] } }; // corners 63, 64 | 0, 1 of row 10
const tile = (x) => ({ x, y: 0, G: 64, side: 32, h: new Int16Array(P * P).fill(-30), cls: new Uint8Array(64 * 64).fill(8) });
const a = raise(tile(0), doc), b = raise(tile(1), doc);
assert.equal(a.h[10 * P + 64], 22); assert.equal(b.h[10 * P], 22, "both tiles have the corner on their edge alike"); assert.equal(a.h[0], -30); assert.deepEqual([a.cls[7], a.cls[8], b.cls[7]], [7, 8, 8]); assert.equal(a.up[10 * P + 63], 22); assert.equal(raise(tile(2), doc).up, undefined);
const u = roundTile(7, 1, doc); // (street tile 7, 1: corners 56…64, 8…16)
assert.equal(u.length, WIDE * WIDE); for (const [i, v] of [[62, 0], [63, 22], [64, 22], [65, 22], [66, 0]]) assert.equal(u[(10 - 8 + REACH) * WIDE + i - 56 + REACH], v, `corner ${i}`);
assert.equal(roundTile(0, 7, doc), null);
{ const t = tile(0), all = { tiles: { "0/0": [0, P * P, 22] } }; raise(t, all); const F = 128, h = new Int16Array((F + 1) ** 2); h[70 * (F + 1) + 70] = 60; const f = withFine(t, { F, h }); // (GLO-30 has the sea there, 0; what it has higher stays)
  assert.equal(f.hf[50 * (F + 1) + 50], 22); assert.equal(f.hf[70 * (F + 1) + 70], 60); }
const D = JSON.parse(readFileSync(new URL("../../../data/game/filled.json", import.meta.url), "utf8")), C = JSON.parse(readFileSync(new URL("../../../data/game/country.json", import.meta.url), "utf8"));
assert.equal(D.base, C.archive.file, "the list was made for another country archive: python -m pipeline.build.filled_land");
for (const k in D.tiles) { const r = D.tiles[k]; for (let i = 0; i < r.length; i += 3) assert.ok(r[i] >= 0 && r[i] + r[i + 1] <= P * P && r[i + 2] >= 0 && r[i + 2] <= 22, k); }
console.log("filled land tests passed");
