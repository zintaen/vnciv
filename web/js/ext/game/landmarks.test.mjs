// node web/js/ext/game/landmarks.test.mjs — the parametric landmarks (landmarks.js) over the real registry: every tier
// A/B row of the three served scenes yields finite geometry within budget, the blocks it replaces are the ones under it.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { sceneRows, hidden, shapes, earcut, obb, colour, roofShape, nightSpec, sites, siteXY, cutter, footprint } from "./landmarks.js";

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
  // top of every drawn part ≥ its base (no inverted walls)
  for (const r of rows) for (const p of r.parts || []) assert.ok(p[0] >= p[1], `${r.name}: height ${p[0]} < min ${p[1]}`);
}
// OSM colours and roof shapes
assert.equal(colour("#ABC", "#000000"), "#aabbcc");
assert.equal(colour("Light Grey", "#000000"), "#c8c8c2");
assert.equal(colour("#12345", "#000000"), "#000000");
assert.equal(roofShape("Pyramid"), "pyramidal");
const sq = (x, y, s) => [x, y, x + s, y, x + s, y + s / 2, x, y + s / 2];
const part = (roof, extra = []) => ({ id: roof, template: "civic", parts: [[8, 0, roof, 0, "", "", ...sq(0, 0, 20)], ...extra] });
const tris = (row) => shapes([row]).index.length / 3;
const flat = tris(part("flat"));
for (const r of ["gabled", "hipped", "half-hipped", "gambrel", "mansard", "skillion", "pyramidal", "dome"]) assert.ok(tris(part(r)) > flat, r);
assert.equal(tris(part("butterfly")), flat); // (a form not drawn here: a flat top, not a guess)
// the base: the lowest ground under the outline
const ys = shapes([part("flat")], (x) => x / 10).position.filter((_, i) => i % 3 === 1);
assert.equal(Math.min(...ys), 0);

// night anchors (kit.json `night`)
assert.deepEqual(nightSpec(null), { flood: null, windows: false, accent: [] });
assert.ok(nightSpec("flood").flood.length === 3 && !nightSpec("flood").windows);
const ns = nightSpec({ flood: "#ffffff", windows: true, accent: [[0, 10, 2, "#ff0000", 2], [1, "x", 2], [0, 5, 0]] });
assert.ok(Math.abs(ns.flood[0] - 1) < 1e-9 && ns.windows && ns.accent.length === 2 && ns.accent[0][4] === 2 && ns.accent[1][4] === 1);
assert.ok(ns.accent[0][3][0] > 0.99 && ns.accent[0][3][1] === 0);

// sites: rows outside the scene squares, placed in the country layer's frame
const S = sites(reg);
assert.ok(S.length >= 10, `${S.length} sites`);
for (const r of S) {
  assert.ok(!r.scene && r.x === 0 && r.y === 0 && r.map.every(Number.isFinite), r.name);
  const [X, Y] = siteXY(r, { x: r.map[0] - 1, y: r.map[1] + 2 });
  assert.ok(Math.abs(X - 200) < 1e-6 && Math.abs(Y - 400) < 1e-6, r.name);
  assert.ok(footprint(r).length >= 1);
  const g = shapes([r], () => 0);
  assert.ok(g.position.every(Number.isFinite), r.name);
}
const lang = S.find((r) => r.wd === "Q874234"); // Lăng Chủ tịch Hồ Chí Minh: drawn from its OSM parts
assert.ok(lang && lang.parts.length > 5);
const cut = cutter(S), [p0] = lang.parts, [px, py] = [(p0[6] + p0[8] + p0[10]) / 3, (p0[7] + p0[9] + p0[11]) / 3];
assert.ok(cut(lang.map[0] + px / 200, lang.map[1] - py / 200), "a house inside the mausoleum is left out");
assert.ok(!cut(lang.map[0] + 3, lang.map[1]), "600 m away is not");
// a kit model's footprint around x, y
assert.deepEqual(footprint({ x: 10, y: 20 }, { min: [-1, 0, -2], size: [2, 5, 4] }), [[10, 20], [9, 22], [11, 22], [11, 18], [9, 18]]);

console.log("landmarks.test.mjs ok");
