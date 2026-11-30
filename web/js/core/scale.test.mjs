// node web/js/core/scale.test.mjs — the figures' size law: the catalog's table, rising, continuous, readable far out.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SYMBOL_PX_BY_ZOOM, symbolPxPerM } from "./scale.js";
import { scaleContinuity } from "./rules.js";

const cat = JSON.parse(readFileSync(new URL("../../data/catalog/index.json", import.meta.url)));
assert.deepEqual(cat.scale?.symbol_px_by_zoom, SYMBOL_PX_BY_ZOOM, "core/scale.js and catalog index.json scale.symbol_px_by_zoom differ");
let prev = 0;
const frames = [];
for (let r = 2; r <= 3000; r *= 1.02) { const p = symbolPxPerM(r); assert.ok(p >= prev - 1e-12, `falls at ${r}`); prev = p; frames.push({ s: r, sizes: { a: p } }); }
assert.equal(scaleContinuity(frames, 0.03).length, 0);
assert.equal(symbolPxPerM(1), SYMBOL_PX_BY_ZOOM[0][1]);
assert.ok(symbolPxPerM(1000) > 4 * symbolPxPerM(25)); // (grows towards the street view)
// the order of sizes the law keeps (one factor over true metres): a buffalo over a person over a duck
const rows = ["animal", "person"].flatMap((d) => JSON.parse(readFileSync(new URL(`../../data/catalog/${d}.json`, import.meta.url))).archetypes);
const len = (re) => { const a = rows.find((r) => re.test(r.id)); const t = a?.visual?.scale?.true_m; return t ? Math.max(...t) : null; };
const buffalo = len(/buffalo/), person = len(/^person\./), duck = len(/duck/);
assert.ok(buffalo > person && person > duck, JSON.stringify({ buffalo, person, duck }));
console.log("scale ok");
