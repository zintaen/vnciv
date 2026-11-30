// real3: ground layers (ground.js classWeights / groundAttrs) and ground cover planning (cover.js planCover).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classWeights, groundAttrs } from "./ground.js";
import { planCover, pickW, h2, terraceDz } from "./cover.js";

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
