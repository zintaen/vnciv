import assert from "node:assert/strict";
import { test } from "node:test";
import { landAndSea, shoreCells } from "./fararea.js";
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

test("the far city's picture: land the country knows as sea is sea, a coast's own line and unknown cells stay, a block not in the archive has the country's land", async () => {
  const n = 12, k = 5, w = n * k, data = new Uint8ClampedArray(4 * w * w); // (all land; cell 1 has a drop of water in it)
  data[4 * 7 + 2] = 255;
  const ctx = { canvas: { width: w }, getImageData: (x, y, W, H) => ({ data: data.subarray(4 * y * w, 4 * (y + H) * w) }), globalCompositeOperation: "copy", sea: [], land: [], fillRect(x, y) { assert.equal(this.globalCompositeOperation, "source-over"); assert.equal(this.fillStyle, "#070"); this.land.push((y / k) * n + x / k); },
    save() {}, restore() {}, beginPath() { this.r = []; }, rect(x, y) { this.r.push((y / k) * n + x / k); }, clip() { this.sea = this.r; }, fill(how) { assert.deepEqual([how, this.fillStyle, this.globalCompositeOperation], ["evenodd", "#00f", "source-over"]); } };
  const cls = new Uint8Array(n * n).fill(4), none = Array(36).fill(false); cls.set([0, 0, 255]); cls[9] = 0;
  none[5] = true; cls[10] = 255; cls[22] = 1; // (block 5: cells 10, 11, 22, 23)
  await landAndSea(ctx, cls, none);
  assert.deepEqual([ctx.sea, ctx.land], [[0, 9], [11, 23]]);
});

test("an island's outline: the cells it runs through are cut along it, but not where the mainland's own land lies beside", () => {
  const n = 8, isle = [2.5, 2.5, 4.5, 2.5, 4.5, 4.5, 2.5, 4.5], cls = new Uint8Array(n * n);
  for (const c of [18, 19, 20, 26, 27, 28, 34, 35, 36]) cls[c] = 4;
  assert.deepEqual([...shoreCells(cls, n, [isle])].sort((a, b) => a - b), [18, 19, 20, 26, 28, 34, 35, 36]);
  cls[29] = 4; // (land east of it that is in no outline)
  assert.ok(!shoreCells(cls, n, [isle]).has(28));
});
