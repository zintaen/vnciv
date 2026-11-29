// node web/js/ext/game/landmarks.test.mjs — the parametric landmarks (landmarks.js) over the real registry: every tier
// A/B row of the three served scenes yields finite geometry within budget, the blocks it replaces are the ones under it.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { sceneRows, hidden, shapes, earcut, obb, deckH, deckLift, densify } from "./landmarks.js";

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
// raised bridge decks: Đà Nẵng's two modelled bridges lift the street and everything that follows ground() over the
// river, back to street level at both ends; the roads over them are cut fine enough that walkers and vehicles (which
// sample the ground at their position along the densified road) climb the deck without steps
{
  const kitJ = J("assets/game/kit.json"), rows = sceneRows(reg, "dn"), meta = (n) => kitJ.assets[n];
  assert.equal(deckH([[0, 0], [10, 6], [20, 6], [30, 0]], 15), 6);
  assert.ok(Math.abs(deckH([[0, 0], [10, 6]], 5) - 3) < 1e-9);
  const lift = deckLift(rows, meta);
  assert.ok(lift, "dn has decks");
  for (const wd of ["Q5305270", "Q10752400"]) {
    const r = rows.find((q) => q.wd === wd), d = meta(r.asset).landmark.deck;
    const at = (u, v = 0) => lift(r.x + d.cx + Math.sin(d.bearing) * u + Math.cos(d.bearing) * v, r.y + d.cy + Math.cos(d.bearing) * u - Math.sin(d.bearing) * v);
    const top = Math.max(...d.prof.map((p) => p[1]));
    assert.ok(top >= 5 && Math.abs(at(0) - top) < 1e-6, `${wd}: ${at(0)} over the river`);
    assert.ok(at(d.prof[0][0] + 1) < 0.1 && at(d.prof.at(-1)[0] - 1) < 0.1, `${wd}: street level at the ends`);
    assert.equal(at(0, d.half_w + 3), 0, `${wd}: nothing beside the deck`);
  }
  const C = J("data/game/dn.json"), roads = densify(C.roads, lift);
  let on = 0;
  for (const row of roads) for (let i = 3; i + 1 < row.length; i += 2) {
    const h0 = lift(row[i - 2], row[i - 1]), h1 = lift(row[i], row[i + 1]);
    if (h0 > 0 || h1 > 0) on++;
    if (h0 > 0 && h1 > 0) assert.ok(Math.abs(h1 - h0) < 0.8, `a step of ${(h1 - h0).toFixed(2)} m on a deck road`);
  }
  assert.ok(on > 40, `${on} road segments on the decks`);
  assert.equal(roads.length, C.roads.length);
}
console.log("landmarks.test.mjs ok");
