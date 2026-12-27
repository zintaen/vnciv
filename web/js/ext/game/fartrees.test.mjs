import assert from "node:assert/strict";
import { test } from "node:test";
import { treesOf } from "./fartrees.js";

test("the far city's trees: the same each time, dense in the green, none in a house, on a street or in water", () => {
  const green = (x) => (x > 300 ? [0, 0, 255] : x > 0 ? [0, 255, 0] : [0, 0, 0]), box = [100, 100, 40, 20, 0.5];
  const one = () => treesOf(5, 7, 800, green, [box], [[-300, 0, -100, 0, 12, 2]], [-350, 20]);
  const t = one(), at = Array.from({ length: t.n }, (_, i) => [t.xy[2 * i], t.xy[2 * i + 1]]);
  assert.deepEqual(one(), t);
  assert.ok(at.some(([x, y]) => x === -350 && y === 20), "a known tree keeps its place");
  assert.ok(at.filter(([x]) => x > 0 && x < 300).length > 4 * at.filter(([x]) => x < 0).length);
  assert.equal(at.filter(([x]) => x > 304).length, 0);
  const c = Math.cos(0.5), s = Math.sin(0.5);
  assert.equal(at.filter(([x, y]) => Math.abs((x - 100) * c + (y - 100) * s) < 20 && Math.abs((y - 100) * c - (x - 100) * s) < 10).length, 0);
  const row = at.filter(([x, y]) => x > -300 && x < -100 && Math.abs(Math.abs(y) - 8.2) < 0.01).length;
  assert.ok(row > 10 && row < 36, `${row} along the street`);
  let t0 = performance.now(); for (let i = 0; i < 50; i++) treesOf(i, 7, 800, green, Array(800).fill(box), [], []);
  console.log(`${((performance.now() - t0) / 50).toFixed(2)} ms a tile`);
});
