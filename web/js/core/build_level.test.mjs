// node web/js/core/build_level.test.mjs: the level at a place, on the real file and on a made-up one.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { LEVELS, STATES, beside, squareState, levelAt, levelAtMap, levels, nearestBuilt, setLevels, unbuilt } from "./build_level.js";
import { lonLatToMap } from "./util.js";

assert.equal(levelAt(106.7, 10.77), null, "nothing is said before the file is read");
const doc = JSON.parse(await readFile(new URL("../../data/game/level.json", import.meta.url)));
for (const k of ["streets", "country"]) assert.equal(doc.base[k], JSON.parse(await readFile(new URL(`../../data/game/${k}.json`, import.meta.url))).archive.file, `level.json counts another ${k} archive than the game draws: the zoom would shut places that are built; python -m pipeline street level --base`);
await setLevels(doc);
assert.deepEqual(LEVELS.map((l) => l.id), [0, 1, 2, 3, 4]);
assert.equal(new Set(LEVELS.map((l) => l.color)).size, 5);
assert.equal(new Set(LEVELS.filter((l) => l.pattern.kind !== "none").map((l) => `${l.pattern.kind}${l.pattern.angle}`)).size, 3, "three patterns, told apart without colour");
// on the axis of every street: its level, or a further one of a street it meets
for (const s of doc.streets) for (let i = 0; i + 1 < s.line.length; i++) {
  const [p, q] = [s.line[i], s.line[i + 1]], at = levelAt((p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
  assert.ok(at.level >= s.l && at.street, `${s.id} at piece ${i}`);
}
// never built without a street of the list beside it: 20 000 places all over, and 5 000 round the streets
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const near = doc.streets.map((s) => s.line[0]);
const seen = new Set();
for (let k = 0; k < 25000; k++) {
  const [lon, lat] = k < 20000 || !near.length ? [102 + rnd() * 8, 8 + rnd() * 15.5] : near[k % near.length].map((v) => v + (rnd() - 0.5) * 0.01);
  const a = levelAt(lon, lat), [x, y] = lonLatToMap(lon, lat);
  if (a.level > 1) assert.ok(levels().S.some((o) => o.s.l === a.level && beside(o, x, y) != null));
  else { const s = squareState(Math.floor(x / 4), Math.floor(y / 4)); assert.deepEqual([a.state, a.level, STATES[a.state].id], [s, +(s === 1), +(s === 1)]); seen.add(s); }
}
assert.deepEqual([...seen].sort(), [0, 1, 5], "in the game, data alone, neither: all three are met");
assert.equal(levelAt(110.5, 12).state, 0, "the open sea has no houses");
// the way down of the zoom: open in the city and over the sea, shut in a village whose houses are not in the game; from there the nearest place is one
assert.equal(unbuilt(...lonLatToMap(106.7033, 10.7731)), false);
assert.equal(unbuilt(...lonLatToMap(110.5, 12)), false);
{ // (the place is looked for: the village named here before stands in the game since the street archive covers the country)
  let q = null, n = 0; for (let i = 0; i < 4096; i++) for (let j = 0; j < 4096; j++) if (squareState(i, j) === 5) { n++; q ??= [i * 4 + 2, j * 4 + 2]; }
  assert.ok(q, "no village left without houses: this part and the zoom's way out of it can go"); assert.equal(unbuilt(...q), true);
  const to = nearestBuilt(...q); assert.ok(to && !unbuilt(...to), String(to)); if (process.env.SHOW) console.log(`${n} squares with outlines alone`, q, to);
}
// a made-up street, 10 m to its left and 5 m to its right, running east
const row = { id: "t", name: "T", l: 3, r: [10, 5], miss: [], line: [[106.7, 10.77], [106.702, 10.77]] };
await setLevels({ ...doc, streets: [row] });
const off = (m, dx = 0.001) => levelAt(106.7 + dx, 10.77 + m / 110600).level;
assert.deepEqual([off(9), off(11), off(-4), off(-6)], [3, 1, 3, 1]);
assert.equal(off(0, -0.0002), 1, "not past its end");
assert.equal(levelAtMap(-5, -5).level, 0);
console.log("build_level: ok");
