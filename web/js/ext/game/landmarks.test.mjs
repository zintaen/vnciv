// node web/js/ext/game/landmarks.test.mjs — the parametric landmarks (landmarks.js) over the real registry: every tier
// A/B row of the three served scenes yields finite geometry within budget, the blocks it replaces are the ones under it.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { sceneRows, hidden, shapes, earcut, obb, deckH, deckLift, densify, colour, roofShape, nightSpec, sites, siteXY, cutter, footprint, standIn } from "./landmarks.js";
import { fadeMaterials } from "./stream.js";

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
  // a modelled outline also drops a block hugging it: the slab OSM maps in front of the post office's clock arch
  if (id === "hcm") assert.ok(gone.some((b) => Math.abs(b[2] - 205) < 2 && Math.abs(b[3] - 809) < 2), "hcm: post office front slab");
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
// no roof tag: the type's typical roof (church nave gabled, colonial hipped), modern types flat, a tower-like part flat
for (const t of ["church", "colonial", "market", "pagoda"]) assert.ok(tris({ ...part(""), template: t }) > tris({ ...part(""), template: "civic" }), t);
const towerPart = { id: "t", template: "church", parts: [[30, 0, "", 0, "", "", ...sq(0, 0, 6).slice(0, 4), 6, 6, 0, 6]] };
assert.equal(tris(towerPart), tris({ ...towerPart, template: "civic" }));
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
// Lăng Chủ tịch Hồ Chí Minh has its tier-A model (lm-central): one unit at the model's anchor, no parametric parts
assert.ok(S.some((r) => r.wd === "Q874234" && r.asset === "lma_lang_hcm" && !r.parts.length));
const lang = S.filter((r) => !r.asset && r.parts?.length > 5)[0]; // a place drawn from its OSM parts
assert.ok(lang, "a parametric site");
const cut = cutter(S), [p0] = lang.parts, [px, py] = [(p0[6] + p0[8] + p0[10]) / 3, (p0[7] + p0[9] + p0[11]) / 3];
assert.ok(cut(lang.map[0] + px / 200, lang.map[1] - py / 200), "a house inside the mausoleum is left out");
assert.ok(!cut(lang.map[0] + 3, lang.map[1]), "600 m away is not");
// a row with kit models (lm-central's anchors): one unit per model at its own map point, no parametric form
const reg2 = { landmarks: [{ id: "vn:x", tier: "A", scene: null, map: [10, 10], x: 0, y: 0, parts: lang.parts, asset: "a1",
  models: [{ asset: "a1", map: [10, 10] }, { asset: "a2", map: [10.5, 10] }] }, { id: "vn:w", tier: "A", scene: null, map: [20, 20], x: 0, y: 0, parts: [], walls: [[0, -50, 0, 50, 0]] }] };
const U = sites(reg2);
assert.deepEqual(U.map((u) => [u.id, u.asset, u.map[0], u.parts.length]), [["vn:x/a1", "a1", 10, 0], ["vn:x/a2", "a2", 10.5, 0], ["vn:w", undefined, 20, 0]]);
const cutM = cutter(U, 200, (n) => (n === "a2" ? { min: [-5, 0, -5], size: [10, 5, 10] } : null));
assert.ok(cutM(10.5, 10) && !cutM(10.5 + 0.05, 10), "inside the model's footprint only");
// an earthen rampart along its OSM line: 12 m wide at the foot, 5 m high
const rp = shapes([U[2]]).position, xs = rp.filter((_, i) => i % 3 === 0), hs = rp.filter((_, i) => i % 3 === 1), zs = rp.filter((_, i) => i % 3 === 2);
assert.ok(Math.max(...hs) === 5 && Math.max(...zs) - Math.min(...zs) === 12 && Math.max(...xs) === 50);
// a kit model's footprint around x, y
assert.deepEqual(footprint({ x: 10, y: 20 }, { min: [-1, 0, -2], size: [2, 5, 4] }), [[10, 20], [9, 22], [11, 22], [11, 18], [9, 18]]);
// densify preserves fitted width/room/src on subdivided bridge roads
{
  const lift = () => 6;
  lift.boxes = [[-50, -50, 50, 50]];
  const r0 = Object.assign([2, -20, 0, 20, 0], { w: 9.5, room: 3, src: "orig" });
  const [r1] = densify([r0], lift, 8);
  assert.ok(r1.length > r0.length && r1.w === 9.5 && r1.room === 3 && r1.src === "orig");
}
// streamed multi-material landmark fade-in sets opacity, transparent, depthWrite on every element of a material array
{
  const mats = [
    { opacity: 0, transparent: true, depthWrite: false, userData: {} },
    { opacity: 0, transparent: true, depthWrite: false, userData: {} },
    { opacity: 0, transparent: true, depthWrite: false, userData: { fadeAlpha: true } },
  ];
  fadeMaterials(mats, 0.35);
  assert.deepEqual(mats.map((m) => [m.opacity, m.transparent, m.depthWrite]), [
    [0.35, true, false],
    [0.35, true, false],
    [0.35, true, false],
  ]);
  fadeMaterials(mats, 1);
  assert.deepEqual(mats.map((m) => [m.opacity, m.transparent, m.depthWrite]), [
    [1, false, true],
    [1, false, true],
    [1, true, false],
  ]);
  const single = { opacity: 0, transparent: true, depthWrite: false, userData: {} };
  fadeMaterials(single, 0.75);
  assert.deepEqual([single.opacity, single.transparent, single.depthWrite], [0.75, true, true]);
}

{ // nothing at a man's height stands further out of the wall than a hand: the walls themselves are what a walker is kept from (a plinth 0.25 m out took his leg on Lê Thánh Tôn)
  const g = shapes([{ id: "x", template: "civic", parts: [[12, 0, "flat", 0, null, null, 0, 0, 40, 0, 40, 30, 0, 30]] }]), P = g.position; let n = 0;
  for (let i = 0; i < P.length; i += 3) if (P[i + 1] < 2) { n++; const x = P[i], y = Math.abs(P[i + 2]); assert.ok(x > -0.1 && x < 40.1 && y < 30.1, `${x}, ${y}`); }
  assert.ok(n >= 8);
}
{ // until a landmark's file is in a plain block stands there: its outline and parts, flat tops, no block for bridges and grounds
  const sq = (a, b) => [a, a, b, a, b, b, a, b], box = (r, k) => { const g = shapes([standIn(r, k)]).position, h = Math.max(...g.filter((_, i) => i % 3 === 1)); return h; }, base = { id: "x", template: "market", x: 0, y: 0 };
  assert.equal(box({ ...base, tags: { building: "retail" }, ring: sq(-50, 50), parts: [[0, 0, "", 0, "", "", ...sq(20, 24)]] }), 8); // (Bến Thành: its hall is the outline, OSM tags no height: the type's)
  assert.equal(standIn({ ...base, tags: { building: "yes" }, ring: sq(0, 10), parts: [[21, 0, "", 0, "", "", ...sq(0, 10)]] }).parts.length, 1); // (not twice over the same ground)
  assert.deepEqual(standIn({ ...base, template: "pagoda", parts: [[21, 0, "", 0, "", "", ...sq(0, 5)], [0, 0, "", 0, "", "", ...sq(9, 20)]] }).parts.map((p) => p[0]), [21, 6]); // (a tower's height is not its halls')
  assert.equal(box({ ...base, template: "palace", facts: { height_m: [26, "Q11573"] }, parts: [[0, 0, "", 0, "", "", ...sq(0, 40)]] }), 26);
  assert.equal(box({ ...base, template: "church" }, { foot: [[0, 0], [9, 0], [9, 9]] }), 12);
  assert.equal(standIn({ ...base, template: "bridge", lines: [sq(0, 9)] }, { foot: [[0, 0], [9, 0], [9, 9]] }), null);
  assert.equal(standIn({ ...base, template: "hindu", ring: sq(0, 90) }), null); // (grounds, no building)
}
{ // a modelled place without a registry row (Hồ Con Rùa) is a block of its model's foot and height, at its true place
  const { placeRow } = await import("./landmarks.js"), foot = [[-4, -4], [4, -4], [4, 4], [-4, 4]], q = standIn(placeRow("lma_x", { size: [50, 21.7, 50], foot, place: { x: 100, y: 200 } }));
  assert.equal(q.parts.length, 1); assert.equal(q.parts[0][0], 21.7); assert.deepEqual(q.parts[0].slice(6, 10), [96, 196, 104, 196]);
}
console.log("landmarks.test.mjs ok");
