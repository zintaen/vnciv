// node web/js/ext/game/detail/shore_cells.test.mjs — the 100 m cells an island's outline crosses are sea (tiles.js shoreCells): the outline lays the ground, no green square stands past it
import assert from "node:assert/strict";
import { configure, shoreCells } from "./tiles.js";
const ring = [5 * 80 + 25, 5 * 80 + 25, 30, 0, 0, 30, -30, 0]; // (a square of 300 m in tile 5, 5 (4 units = 800 m): half-cells 2.5 to 5.5; q 20)
configure({ base: "http://x/", host: "127.0.0.1", search: "", fetch: async () => new Response(JSON.stringify({ q: 20, islands: [{ p: ring }] })) });
const at = (c, i, j) => c[(j + 2) * 12 + i + 2], cells = (f) => Array.from({ length: 144 }, (_, k) => f((k % 12) - 2, Math.floor(k / 12) - 2));
const isle = await shoreCells(cells((i, j) => (i >= 2 && i <= 5 && j >= 2 && j <= 5 ? 4 : 0)), 5, 5);
assert.equal(at(isle, 2, 2), -4); assert.equal(at(isle, 5, 4), -4); assert.equal(at(isle, 3, 4), 4); assert.equal(at(isle, 7, 7), 0);
const main = await shoreCells(cells((i) => (i >= 2 ? 4 : 0)), 5, 5); // (land goes on past the outline: the mainland's shore stays)
assert.equal(at(main, 5, 4), 4);
console.log("shore cells ok");
