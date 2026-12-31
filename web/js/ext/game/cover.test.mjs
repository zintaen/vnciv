// real3: ground layers (ground.js classWeights / groundAttrs) and ground cover planning (cover.js planCover).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classWeights, groundAttrs } from "./ground.js";
import { planCover, pickW, h2, terraceDz, createCover, grassOn, LAWN_M, MEADOW_MAX_H } from "./cover.js";
import { Matrix4, Scene } from "../../vendor/three/three.module.js";

const doc = JSON.parse(readFileSync(new URL("../../../data/game/ground.json", import.meta.url)));
const spawn = JSON.parse(readFileSync(new URL("../../../data/catalog/spawn.json", import.meta.url)));
const keys = doc.layers.map((l) => l.key);
// rows normalised; the region's soil replaces "soil"
const Wd = classWeights(doc, "red_river"), Wh = classWeights(doc, "highlands");
for (let c = 0; c < 16; c++) { const s = Wd.slice(c * 8, c * 8 + 8).reduce((a, b) => a + b, 0); assert.ok(s === 0 || Math.abs(s - 1) < 1e-6, `class ${c} sums to 1`); }
assert.ok(Wd[3 * 8 + keys.indexOf("soil")] > 0 && Wd[3 * 8 + keys.indexOf("basalt")] === 0, "delta fields: soil");
assert.ok(Wh[3 * 8 + keys.indexOf("basalt")] > 0 && Wh[3 * 8 + keys.indexOf("soil")] === 0, "highland fields: red basalt");
assert.equal(Wd[2 * 8 + keys.indexOf("mud")], 1, "paddies: mud");
// per vertex: a 2×2 grid of rice | water → the middle vertex is half rice, half water
const a = groundAttrs(new Uint8Array([2, 1, 2, 1]), 2, 3, Wd, doc.water_classes), mid = 4 * 4;
assert.equal(a.lu.length, 4 * 12);
assert.ok(Math.abs(a.lu[mid] - 128) <= 1 && Math.abs(a.lu[mid + 3] - 128) <= 1, "mid vertex: rice and water shares");
assert.equal(a.lu[4 * 9], 0, "skirt vertices zero");
// cover: paddies tile a 2 m grid inside the radius, by stage; nothing off the class, on roads or without ground
const rules = spawn.country.cover, probe = { cls: (x) => (x < 0 ? 2 : 6), h: () => 1, region: () => "red_river" };
const p = planCover(rules, probe, 0, 0, { stage: "ripe" });
const rice = p.get("flora.cover.rice_ripe");
assert.ok(rice.length > 100, "ripe rice patches on the paddy half");
assert.ok(rice.every(([x, y]) => x < 0 && Math.hypot(x, y) <= rules.radius_m.desk && Math.abs(((x / 2) % 1) + 0.5) % 1 < 1e-9), "on the grid, inside the radius, on the paddy");
assert.ok((p.get("flora.cover.grass_tuft") || []).some(([x]) => x > 0), "grass on the grassland half");
assert.deepEqual(planCover(rules, probe, 0, 0, { stage: "ripe" }), p, "deterministic");
assert.equal(planCover(rules, { ...probe, off: () => true }, 0, 0, { stage: "ripe" }).size, 0, "off: none");
assert.equal(planCover(rules, { ...probe, h: () => null }, 0, 0).size, 0, "no ground: none");
const ph = planCover({ ...rules, radius_m: { desk: 90 } }, probe, 0, 0, { stage: "harvest" });
assert.ok(ph.get("flora.cover.rice_stubble")?.length && ph.get("flora.cover.rice_ripe")?.length, "harvest: cut and standing plots");
// terraces only on slopes in the northern mountains
const slope = { cls: () => 3, h: (x, y) => x * 0.2, region: () => "north_mountains" };
assert.ok(planCover(rules, slope, 0, 0, { stage: "grow" }).get("flora.cover.rice_green")?.length > 50, "terraces on a slope");
assert.ok(!planCover(rules, { ...slope, region: () => "highlands" }, 0, 0, { stage: "grow" }).get("flora.cover.rice_green"), "not outside the north");
assert.equal(pickW([["a", 1], ["b", 3]], 0.1), "a"); assert.equal(pickW([["a", 1], ["b", 3]], 0.9), "b");
assert.ok(h2(1, 2) >= 0 && h2(1, 2) < 1 && h2(1, 2) === h2(1, 2));
console.log("cover ok");
// region overrides: the highlands' tree crops show their red soil between rows (canopy painted in rows, basalt)
const Wh2 = classWeights(doc, "highlands");
assert.ok(Wh2.rows?.m > 1 && !Wd.rows && Wd.canopy[4] === 1 && Wh2[4 * 8 + keys.indexOf("basalt")] > 0.3, "highland tree crops: soil between the rows");
console.log("ground regions ok");
// no wall in front of the eye: within 6 m of the player, no rice taller than 0.6 × 1.6 m (models ≤ 1.05 m at scale 1)
{ const pr = planCover(rules, { cls: () => 2, h: () => 0, region: () => "red_river" }, 0.3, 0.7, { stage: "ripe" });
  const near = [...pr.values()].flat().filter(([x, y]) => Math.hypot(x - 0.3, y - 0.7) < 6);
  assert.ok(near.length > 5 && near.every(([x, y, , , sy]) => Math.hypot(x - 0.3, y - 0.7) >= 1.5 && 1.05 * sy <= 0.6 * 1.6), "no wall of blades near the eye"); }
console.log("eye ok");
// real3: terraces as ground: on a northern crop slope the ground steps up to the next contour (never down), level on a
// tread; flat ground, other classes or regions and past the radius stay as they are
{
  const k = rules.kinds.find((q) => q.steps); assert.ok(k, "the terrace kind has steps");
  const s = k.steps.step_m, P = { cls: () => 3, h: (x) => 0.2 * x, region: () => "north_mountains" };
  for (const x of [1, 3.3, 7.9, 12]) { const dz = terraceDz(k, P, x, 0); assert.ok(dz >= 0 && dz < s + 1e-9); assert.ok(Math.abs(((0.2 * x + dz) / s) - Math.round((0.2 * x + dz) / s)) < 1e-9, "on a tread"); }
  assert.equal(terraceDz(k, { ...P, h: () => 5 }, 3, 0), 0); assert.equal(terraceDz(k, { ...P, cls: () => 4 }, 3.3, 0), 0);
  assert.equal(terraceDz(k, { ...P, region: () => "highlands" }, 3.3, 0), 0); assert.equal(terraceDz(k, P, 3.3, 0, 50, 40), 0);
  console.log("terraces ok");
}
// Sunwind meadow & lotus cover: boundingSphere computed in emitMeadow(), diverse layers, and EYE <= 0.96 m within 6 m
{
  const prevDoc = globalThis.document, prevFetch = globalThis.fetch;
  globalThis.document = { baseURI: new URL("../../../", import.meta.url).href };
  globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
  try {
    const scene = new Scene();
    const world = {
      scene,
      lodTier: "real",
      space: {
        wet: (x, y) => x > 8,
        clear: () => 12,
        occ: { hit: () => false },
      },
      block: { hit: () => false },
      groundKind: (x) => (x > 8 ? "water" : "park"),
      surface: (x) => (x > 8 ? 0.12 : 0.05),
      water: (x) => (x > 8 ? 0.12 : null),
    };
    const stream = {
      F: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
      frame: { x: 0, y: 0 },
      inPark: (x) => (x <= 8 ? 0.05 : null),
      classAt: () => 6,
      heightRaw: () => 0,
    };
    const cv = createCover(world, stream, { half: () => 100, budgetMs: 500 });
    cv.update(0, 0);
    const meshes = cv.root.children.filter((m) => m.isInstancedMesh);
    assert.ok(meshes.length >= 4, `meadow layers created (${meshes.map((m) => m.name).join(",")})`);
    const m4 = new Matrix4();
    // a city's park is mown: its blades 3 to 8 cm, no wild flowers in it; and the clumps keep their whole width off what is not lawn
    const lawn = meshes.filter((m) => /^meadow_grass/.test(m.name)), blade = [0.24, 0.54]; let n = 0;
    for (const im of lawn) for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m4); const e = m4.elements; if (e[12] > 7.9) continue; n++; assert.ok(e[5] * blade[1] <= LAWN_M[1] + 1e-6, `a mown blade of ${(e[5] * blade[1]).toFixed(3)} m`); }
    assert.ok(n > 1000, `the lawn is close (${n})`);
    for (const im of meshes.filter((m) => /flower|stems/.test(m.name))) for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m4); assert.ok(m4.elements[12] > 7.9, "no wild flowers on a lawn"); }
    for (const im of meshes) {
      if (im.count === 0) continue;
      assert.ok(im.boundingSphere && im.boundingSphere.radius > 0, `${im.name}: boundingSphere computed in emitMeadow`);
      const kIdx = ["meadow_grass", "meadow_flower", "meadow_sunflower", "shore_reed", "water_lotus", "meadow_stems", "meadow_grass_far", "meadow_grass_lawn"].indexOf(im.name);
      assert.ok(kIdx >= 0, `known meadow layer ${im.name}`);
      const pos = im.geometry.getAttribute("position").array;
      let geoMaxY = -Infinity;
      for (let j = 1; j < pos.length; j += 3) if (pos[j] > geoMaxY) geoMaxY = pos[j];
      assert.ok(geoMaxY <= MEADOW_MAX_H[kIdx] + 1e-4, `${im.name} geoMaxY (${geoMaxY.toFixed(3)}) <= MEADOW_MAX_H (${MEADOW_MAX_H[kIdx]})`);
      if (im.name === "meadow_flower" || im.name === "meadow_sunflower") {
        const col = im.geometry.getAttribute("color").array;
        for (let j = 0; j < col.length; j += 3) {
          assert.ok(!(col[j + 1] > Math.max(col[j], col[j + 2]) * 1.1), `${im.name} keeps green stems/leaves separated from flower-tinted mesh`);
        }
      }
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, m4);
        const ix = m4.elements[12], iy = -m4.elements[14], sy = m4.elements[5];
        const dist = Math.hypot(ix, iy);
        assert.ok(dist >= 1.5 - 1e-6, `${im.name} respects EYE.clear`);
        if (dist < 6.0) {
          assert.ok(MEADOW_MAX_H[kIdx] * sy <= 0.6 * 1.6 + 1e-6, `${im.name} within 6m stays <= 0.96m (got ${(MEADOW_MAX_H[kIdx] * sy).toFixed(3)})`);
        }
      }
    }
    cv.dispose();
    console.log("meadow sunwind ok");
  } finally {
    globalThis.document = prevDoc;
    globalThis.fetch = prevFetch;
  }
}

// which grass where: mown on a town's greens, tall in the country and on a town's marshes, none on paving
assert.deepEqual([["park", 7, true], ["park", 6, false], ["grass", 7, true], ["grass", 6, false], [null, 6, true], [null, 6, false], [null, 11, true], ["paved", 6, false], ["court", 7, true], ["cemetery", 6, false]].map((a) => grassOn(...a)),
  ["lawn", "lawn", "lawn", "wild", "lawn", "wild", "wild", null, null, "lawn"]);
console.log("lawns ok");
{ // a tile's edge is the mean of both sides (rim), an unknown neighbour has no say; ponds and plots have their own shares
  const cls = new Uint8Array(16).fill(2); for (const k of [3, 7, 11, 15]) cls[k] = 9; for (const k of [0, 4, 8, 12]) cls[k] = 255;
  const e = groundAttrs(cls, 2, 0, Wd, [0, 1, 9], 1); assert.deepEqual([0, 1, 2].map((i) => [e.lu[4 * i], e.pd[2 * i]]), [[255, 0], [255, 0], [128, 128]]); assert.equal(a.pd[8], 0);
  const f = groundAttrs(new Uint8Array([3, 3, 6, 13]), 2, 0, Wd); assert.deepEqual([0, 6].map((i) => [f.lu[4 * i + 1], f.pd[2 * i + 1]]), [[255, 255], [255, 0]]); // (crops are plots; grass and bare ground are open land without a grid)
}
process.exit(0); // (all is said. The layer's own pack is not in this test's kit: it is asked for again and again for 155 s more, app/refetch.js askAgain, and nobody here looks at that)
