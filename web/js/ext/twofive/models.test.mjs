// node web/js/ext/twofive/models.test.mjs: every sticker kind mapped to a model names a kit asset; the v2 table matches
// game/vehicles_v.js; yaw and sizes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MODELS, modelFor, metresPerUnit, yawOf, KIND_ASSET, VARIANT_ASSET } from "./models.js";
const kit = JSON.parse(readFileSync(new URL("../../../assets/game/kit.json", import.meta.url)));
for (const [sheet, kinds] of Object.entries(MODELS)) for (const [k, m] of Object.entries(kinds))
  for (const a of [m.asset].flat()) assert.ok(kit.assets[a], `${sheet}.${k}: ${a} not in kit.json`);
const vv = readFileSync(new URL("../game/vehicles_v.js", import.meta.url), "utf8");
for (const [k, a] of Object.entries(KIND_ASSET)) assert.ok(vv.includes(`${k}: "${a}"`), k);
for (const [k, a] of Object.entries(VARIANT_ASSET)) assert.ok(vv.includes(`${k}: ${JSON.stringify(a).replace(/,/g, ", ")}`), k);
assert.equal(modelFor("v", "moto_tet", 1).asset, "veh_moto_peach");
assert.equal(modelFor("main", "nope"), null);
assert.equal(metresPerUnit({ unit: "moto" }), 1.9);
assert.equal(metresPerUnit({ unit: "len" }, [2, 1, 9]), 9);
assert.equal(yawOf(0, 0), 0); // facing the viewer (south)
assert.ok(Math.abs(yawOf(1, 0) - Math.PI / 2) < 1e-12); // east
console.log("twofive models ok");
