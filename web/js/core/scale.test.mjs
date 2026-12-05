// node web/js/core/scale.test.mjs — the figures' size law: the catalog's table, rising, continuous, readable far out.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SYMBOL_PX_BY_ZOOM, symbolPxPerM, trueScale, A1_END_RPX, carrierFit, roadGrowth } from "./scale.js";
import { scaleContinuity } from "./rules.js";

const cat = JSON.parse(readFileSync(new URL("../../data/catalog/index.json", import.meta.url)));
assert.deepEqual(cat.scale?.symbol_px_by_zoom, SYMBOL_PX_BY_ZOOM, "core/scale.js and catalog index.json scale.symbol_px_by_zoom differ");
// monotonic through the 2D zooms (hex radius up to 1000: the camera's closest), continuous everywhere
let prev = 0;
const frames = [];
for (let r = 2; r <= 1000; r *= 1.02) { const p = symbolPxPerM(r); assert.ok(p >= prev - 1e-12, `falls at ${r}`); prev = p; frames.push({ s: r, sizes: { a: p } }); }
for (let r = 1000; r <= 2 * A1_END_RPX; r *= 1.02) frames.push({ s: r, sizes: { a: symbolPxPerM(r) } });
assert.equal(scaleContinuity(frames, 0.03).length, 0);
assert.equal(symbolPxPerM(1), SYMBOL_PX_BY_ZOOM[0][1]);
assert.ok(symbolPxPerM(1000) > 4 * symbolPxPerM(25)); // (grows towards the street view)
// the A1 descent ends at true scale (within 5%), and the law is never below true scale
assert.ok(Math.abs(symbolPxPerM(A1_END_RPX) / trueScale(A1_END_RPX) - 1) < 0.05, `${symbolPxPerM(A1_END_RPX)} vs ${trueScale(A1_END_RPX)}`);
for (let r = 2; r <= 4 * A1_END_RPX; r *= 1.3) assert.ok(symbolPxPerM(r) >= trueScale(r) - 1e-9);
// carrierFit: a mover narrower than 0.8 of its carrier keeps the law; a wider one is fitted to it
assert.equal(carrierFit(10, 0.7, 20), 10);
assert.ok(Math.abs(carrierFit(10, 1.8, 5) * 1.8 - 4) < 1e-9);
assert.equal(carrierFit(10, 1.8, null), 10);
assert.ok(roadGrowth(20) === 1 && Math.abs(roadGrowth(300) - 2) < 1e-9 && roadGrowth(2000) === 2 && roadGrowth(100) > 1 && roadGrowth(100) < 2);
// the order of sizes the law keeps (one factor over true metres): a buffalo over a person over a duck
const rows = ["animal", "person"].flatMap((d) => JSON.parse(readFileSync(new URL(`../../data/catalog/${d}.json`, import.meta.url))).archetypes);
const len = (re) => { const a = rows.find((r) => re.test(r.id)); const t = a?.visual?.scale?.true_m; return t ? Math.max(...t) : null; };
const buffalo = len(/buffalo/), person = len(/^person\./), duck = len(/duck/);
assert.ok(buffalo > person && person > duck, JSON.stringify({ buffalo, person, duck }));
// a person (1.7 m) stands about a storey of the city art's tube houses, never two (owner 2026-12-03: people as tall as
// 3-4 storey houses at TP.HCM, zoom 14) from where the city art is drawn as tiles (hex radius 26) to the 2.5D band
{
  const { storeyPx } = await import("../render/art/city.js");
  for (let r = 26; r <= 1000; r *= 1.1) assert.ok(symbolPxPerM(r) * 1.7 <= 1.75 * storeyPx(r), `a person is ${(symbolPxPerM(r) * 1.7 / storeyPx(r)).toFixed(2)} storeys at ${r.toFixed(0)}`);
  const { figureRep, exaggeration } = await import("./scale.js");
  assert.equal(figureRep(1), 1); assert.equal(figureRep(0.5), 1);
  assert.ok(Math.abs(figureRep(exaggeration(350)) - 16) < 4, figureRep(exaggeration(350))); // (one figure for ~16 people at TP.HCM's zoom 14)
}
console.log("scale ok");

// an upright thing (a 7.5 m lamp post) stands at most UPRIGHT_MAX_M tall on the law; a person, a bus (longer than tall) keep it
{
  const { uprightFit, UPRIGHT_MAX_M } = await import("./scale.js");
  assert.equal(uprightFit(10, [0.36, 7.54, 2.42]) * 7.54, 10 * UPRIGHT_MAX_M);
  assert.equal(uprightFit(10, [0.5, 1.7, 0.3]), 10);
  assert.equal(uprightFit(10, [2.5, 3.2, 11]), 10);
}

// buildings never over their true size (owner 2026-12-05): asked taller, their true height; under TRUE_MIN_PX there, 0
{
  const { buildingPx, TRUE_MIN_PX, trueScale: ts } = await import("./scale.js");
  assert.equal(buildingPx(30, 8, 250), 0, "an 8 m house asked 30 px at s 10 (0.4 px true): its layer's symbol");
  assert.equal(buildingPx(30, 20, 1000), 20 * ts(1000), "a 20 m nhà rông at s 40: its true 4 px");
  assert.equal(buildingPx(2, 20, 1000), 2, "asked under its true size: as asked");
  assert.equal(buildingPx(8 * ts(250) * 1.0000001, 8, 250), 8 * ts(250) * 1.0000001, "at its true size (float noise): drawn, even under TRUE_MIN_PX");
  assert.ok(TRUE_MIN_PX === 4);
}
