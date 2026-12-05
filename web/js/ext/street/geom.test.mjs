// node web/js/ext/street/geom.test.mjs — the road chains cover every national-road link once, follow the hexes
// continuously, and never use an expressway link.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeGrid } from "../../hex.js";
import { chainRoads, atLen, hash2 } from "./geom.js";

const root = new URL("../../../data/", import.meta.url);
const world = JSON.parse(readFileSync(new URL("world.json", root)));
const infra = JSON.parse(readFileSync(new URL("infrastructure.json", root)));
const grid = makeGrid(world.grid), R = grid.R;
const chains = chainRoads(grid, infra.roads, 1);
// every edge midpoint crossed = one link; class-1 links whose cells are neighbours
const want = infra.roads.filter((l) => l[2] === 1).length;
const H = Math.sqrt(3) / 2, mid = new Set();
let crossings = 0;
for (const pl of chains) {
  assert.ok(pl.n >= 2 && pl.len > 0);
  for (let k = 1; k < pl.n; k++) {
    const step = Math.hypot(pl.xy[2 * k] - pl.xy[2 * k - 2], pl.xy[2 * k + 1] - pl.xy[2 * k - 1]);
    assert.ok(step <= R * 1.01, `gap ${step}`); // continuous: no jumps across the map
  }
  for (let k = 0; k < pl.n; k++) {
    const x = pl.xy[2 * k], y = pl.xy[2 * k + 1], c = grid.cellAt(x, y);
    const d = Math.hypot(x - grid.cx(c), y - grid.cy(c));
    if (Math.abs(d - R * H) < 0.01) {
      const key = `${Math.round(x * 10)},${Math.round(y * 10)}`;
      // a closed loop repeats its first point at its end
      if (!(k === pl.n - 1 && pl.xy[0] === x && pl.xy[1] === y)) { assert.ok(!mid.has(key), "link walked twice"); mid.add(key); crossings++; }
    }
  }
}
assert.equal(crossings, want, "every class-1 link once");
// no expressway-only link is crossed
for (const [a, b, c] of infra.roads) {
  if (c !== 0) continue;
  const x = (grid.cx(a) + grid.cx(b)) / 2, y = (grid.cy(a) + grid.cy(b)) / 2;
  assert.ok(!mid.has(`${Math.round(x * 10)},${Math.round(y * 10)}`), "expressway link in a bike chain");
}
const p = atLen(chains[0], chains[0].len / 2);
assert.ok(Math.abs(Math.hypot(p.dx, p.dy) - 1) < 1e-3);
assert.equal(hash2(3, 4), hash2(3, 4));
// with the mapped bridges: Móng Cái's expressway crosses the estuary on its mapped spans (y ≈ 1233.5), not on the hex
// row 0.8 km south of them (render/art/improvements.js bridgeSnap: the road layer draws it there too)
let mc = 0;
for (const pl of chainRoads(grid, infra.roads, 0, infra.bridges)) for (let k = 0; k < pl.n; k++) {
  const x = pl.xy[2 * k], y = pl.xy[2 * k + 1];
  if (x > 5175 && x < 5195 && Math.abs(y - 1235.5) < 4) { mc++; assert.ok(Math.abs(y - 1233.6) < 1, `Móng Cái expressway off its spans at ${x.toFixed(1)},${y.toFixed(2)}`); }
}
assert.ok(mc > 3, "Móng Cái's expressway chain sampled");
console.log(`ok: ${chains.length} chains, ${crossings} links, Móng Cái's crossing on its spans (${mc} points)`);
