// node web/js/ext/street/geom.test.mjs — the roads and rails are the mapped lines (road_lines.json), not hex links: they
// cover the hexes infrastructure.json counts, run without jumps, and do not wave from hex centre to hex centre.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeGrid } from "../../hex.js";
import { withLines, roadLines, atLen, P, hash2 } from "./geom.js";

const load = (n) => JSON.parse(readFileSync(new URL(`../../../data/${n}.json`, import.meta.url)));
const infra = withLines(load("infrastructure"), load("road_lines")), grid = makeGrid(load("world").grid), R = grid.R;
for (const cls of [0, 1]) {
  const lines = roadLines(infra, cls), on = new Set();
  let km = 0;
  for (const pl of lines) {
    assert.ok(pl.n >= 2 && pl.len > 0);
    km += pl.len / 5;
    for (let s = 0; s <= pl.len; s += 1) { atLen(pl, s); on.add(grid.cellAt(P.x, P.y)); }
  }
  // every hex the counted network of this class passes has the drawn road in it (a neighbour hex at a corner; the other
  // carriageway and 300 m ends are left out)
  const cells = new Set(infra.roads.filter((l) => l[2] === cls).flatMap((l) => [l[0], l[1]]));
  const miss = [...cells].filter((c) => !on.has(c) && ![0, 1, 2, 3, 4, 5].some((d) => on.has(grid.neighbour(c, d))));
  assert.ok(miss.length <= cells.size * 0.01, `class ${cls}: ${miss.length} of ${cells.size} hexes without their road`);
  console.log(`class ${cls}: ${lines.length} lines, ${Math.round(km)} km, ${miss.length}/${cells.size} hexes bare`);
}
// the North–South railway's drawn length is the real one (1,726 km), not the 2,026 km of its hex zigzag
const ns = infra.lines.trains.north_south.len / 5;
assert.ok(Math.abs(ns - 1726) < 25, `north_south ${ns} km`);
for (const id of ["branch_1", "branch_2", "branch_3", "branch_4", "branch_5"]) assert.ok(infra.lines.trains[id].len > R);
// Móng Cái's expressway crosses the estuary on its mapped spans (y ≈ 1233.6)
let mc = 0;
for (const pl of roadLines(infra, 0)) for (let s = 0; s < pl.len; s += 0.5) {
  atLen(pl, s);
  if (P.x > 5175 && P.x < 5195 && Math.abs(P.y - 1235.5) < 4) { mc++; assert.ok(Math.abs(P.y - 1233.6) < 1, `Móng Cái off its spans at ${P.x},${P.y}`); }
}
assert.ok(mc > 3);
assert.ok(roadLines(infra, 1).some((l) => l.ql1));
assert.equal(hash2(3, 4), hash2(3, 4));
console.log("ok: roads and rails on their mapped lines");
