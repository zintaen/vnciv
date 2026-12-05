// node web/js/ext/living/living.test.mjs — the living map's date logic (run by tests/test_living.py).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { vnParts, riceStage, tetEve, nextTet, tetEveMs } from "./calendar.js";

// Vietnam time is UTC+7 all year
assert.deepEqual(vnParts(Date.parse("2026-12-31T17:30:00Z")), { y: 2027, m: 1, d: 1, wd: 5, h: 0.5 }); // (wd: core/clock.js adds the weekday)

// a season planted Jan–Feb and harvested May–Jun: grow Mar, ripe Apr; wrap-around season planted Dec
const S = [{ plant: [1, 2], harvest: [5, 6] }];
assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((m) => riceStage(S, m)), ["plant", "plant", "grow", "ripe", "harvest", "harvest", "fallow"]);
const W = [{ plant: [12], harvest: [3] }];
assert.deepEqual([12, 1, 2, 3, 4].map((m) => riceStage(W, m)), ["plant", "grow", "ripe", "harvest", "fallow"]);
// overlapping seasons: the later stage wins
assert.equal(riceStage([{ plant: [5], harvest: [8] }, { plant: [8], harvest: [11] }], 8), "harvest");

// Tết eve on the real table
const L = JSON.parse(readFileSync(new URL("../../../data/living.json", import.meta.url)));
const tet = L.tet.dates;
const d27 = tet["2027"];
const eve = tetEveMs(2027, tet);
assert.equal(tetEve(eve, tet), 2027); // 23:59:30 on the eve
assert.equal(tetEve(eve - 3 * 3600e3, tet), 0); // 21:00 minus half a minute: not yet
assert.equal(tetEve(eve + 30e3 + 3600e3 - 1, tet), 2027); // 00:59:59 on mùng 1
assert.equal(tetEve(eve + 30e3 + 3600e3 + 1000, tet), 0);
assert.deepEqual(nextTet(Date.parse("2026-11-28T00:00:00Z"), tet), { year: 2027, date: d27 });
// every date is in the lunar new year window (21 Jan – 20 Feb)
for (const [y, d] of Object.entries(tet)) {
  assert.ok(d.startsWith(`${y}-`) && d >= `${y}-01-21` && d <= `${y}-02-20`, `${y} ${d}`);
}
console.log("living ok");

// the season tints (seasons.js, smoothed per key) have no one-hex group: alone, a hex smoothed is a hard round disc
// (loop 2D r2: 19 lone rice hexes, sweep frames at Vinh's coast s 3.2 and the Cambodian border s 40)
{
  const { makeGrid } = await import("../../hex.js");
  const { createSeasons } = await import("./seasons.js");
  const world = JSON.parse(readFileSync(new URL("../../../data/world.json", import.meta.url)));
  const grid = makeGrid(world.grid), S = createSeasons({ w: { grid } }, L, () => 6);
  for (const [name, keyOf, cells] of [["rice", S.riceKey, L.rice.cells], ["flood", S.floodKey, L.flood.cells]]) {
    const lone = cells.filter((i) => { const k = keyOf(i); if (k == null) return false; for (let d = 0; d < 6; d++) { const j = grid.neighbour(i, d); if (j >= 0 && keyOf(j) === k) return false; } return true; });
    assert.equal(lone.length, 0, `${name}: lone hexes ${lone.slice(0, 5)}`);
    assert.ok(cells.filter((i) => keyOf(i) != null).length > 0.9 * cells.length, `${name}: most cells keep a tint`);
  }
}
