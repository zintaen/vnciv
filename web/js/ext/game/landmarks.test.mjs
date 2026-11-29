// node web/js/ext/game/landmarks.test.mjs — the parametric landmarks (landmarks.js) over the real registry: every tier
// A/B row of the three served scenes yields finite geometry within budget, the blocks it replaces are the ones under it.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { sceneRows, hidden, shapes, earcut, obb } from "./landmarks.js";

const WEB = new URL("../../../", import.meta.url);
const J = (p) => JSON.parse(readFileSync(new URL(p, WEB)));
const reg = J("data/game/landmarks.json");

// helpers
assert.equal(earcut([[0, 0], [4, 0], [4, 4], [0, 4]]).length, 2);
assert.equal(earcut([[0, 0], [4, 0], [4, 1], [1, 1], [1, 4], [0, 4]]).length, 4); // an L
const o = obb([[0, 0], [40, 0], [40, 10], [0, 10]]);
assert.ok(Math.abs(o.L - 40) < 1e-6 && Math.abs(o.W - 10) < 1e-6 && Math.abs(o.fill - 1) < 1e-6);

for (const id of ["hcm", "hn", "dn"]) {
  const C = J(`data/game/${id}.json`), rows = sceneRows(reg, id);
  assert.ok(rows.length > 3, id);
  const g = shapes(rows, () => 0);
  const n = g.position.length / 3;
  assert.ok(n > 100 && n < 200000, `${id}: ${n} vertices`);
  assert.ok(g.position.every(Number.isFinite) && g.color.every((c) => c >= 0 && c <= 1), id);
  assert.ok(g.index.every((i) => i < n), id);
  // the replaced blocks: some, each one's vertex mean inside a landmark part, and far fewer than the scene's blocks
  const hide = hidden(rows), gone = C.buildings.filter(hide);
  assert.ok(gone.length > 0 && gone.length < C.buildings.length / 50, `${id}: ${gone.length} hidden`);
  // a modelled outline also drops a block hugging it: the 21.5 m slab OSM maps in front of the post office's clock arch
  if (id === "hcm") assert.ok(gone.some((b) => b[0] === 215 && Math.abs(b[2] - 205) < 2 && Math.abs(b[3] - 813) < 2), "hcm: post office front slab");
  // top of every drawn part ≥ its base (no inverted walls)
  for (const r of rows) for (const p of r.parts || []) assert.ok(p[0] >= p[1], `${r.name}: height ${p[0]} < min ${p[1]}`);
}
console.log("landmarks.test.mjs ok");
