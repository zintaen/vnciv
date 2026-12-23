// node web/js/ext/twofive/models.test.mjs: every sticker kind mapped to a model names a kit asset; the v2 table matches
// game/vehicles_v.js; yaw and sizes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MODELS, modelFor, patternVariant, metresPerUnit, yawOf, KIND_ASSET, VARIANT_ASSET } from "./models.js";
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
// every kind of the old hand-made sheets (deleted: sprites-r, -n, -w; main and v in street/atlas*.test.mjs) has a model
const OLD = {
  r: "stilt rong ruong phoco khmer cham horse picker steamer",
  n: "mangrove rice coffee tea sugarcane cassava maize coconut banana tropical_fruit vegetables street_tree landmark_tree blossom_white blossom_pink blossom_red blossom_yellow blossom_purple fields_gold pagoda pagoda_small dinh temple shrine family_hall assembly_hall church church_small caodai mosque hindu_temple lighthouse waterfall martyrs_cemetery royal_tomb flag_tower old_house well artisan carpenter cook incense kiln loom potter smith fire smoke coral seagrass sign_prohibit sign_warn sign_mandatory sign_indicate sign_street sign_ql",
  w: "crane crane_fly flock wader hornbill turtle croc dugong fishes otter elephant gaur primate",
};
for (const [sheet, ks] of Object.entries(OLD)) for (const k of ks.split(" ")) assert.ok(MODELS[sheet][k], `${sheet}.${k} has a model`);
assert.equal(modelFor("w", "primate", 6).asset, "wild_hatinh_langur");
assert.equal(metresPerUnit({ unit: "dim" }, [2, 1, 9]), 9);
assert.match(modelFor("main", "pattern", patternVariant(22.3, 0.1)).asset, /hmong|dao|thai|tay/); // Bắc Hà
assert.match(modelFor("main", "pattern", patternVariant(12.7, 0.9)).asset, /ede|giarai/); // Buôn Ma Thuột
console.log("twofive models ok");
// motion cues: a standing figure is still; a walker bobs twice and sways once per gait second (1.4 m); poses bend
{
  const { cueOf } = await import("./models.js");
  const w = modelFor("main", "nonla");
  assert.deepEqual(cueOf(w, "nonla", NaN), [0, 0, 0]);
  assert.ok(cueOf(w, "nonla", 0.25)[0] > 0.05 && Math.abs(cueOf(w, "nonla", 0.5)[0]) < 1e-9, "a bob a step");
  assert.ok(Math.abs(cueOf(w, "nonla", 0.25)[2] + cueOf(w, "nonla", 0.75)[2]) < 1e-9, "a sway a stride");
  assert.ok(cueOf(modelFor("main", "buffalo_graze"), "buffalo_graze", 0.5)[1] > 0.1 && cueOf(modelFor("main", "buffalo_graze"), "buffalo_graze", 1.5)[1] === 0);
  assert.ok(cueOf(modelFor("main", "scooter"), "scooter", 1)[2] !== 0 && cueOf(modelFor("main", "sedan"), "sedan", 1)[2] === 0);
  assert.ok(cueOf(modelFor("main", "sampan"), "sampan", 1)[0] > 0);
}
console.log("twofive cues ok");
// 2.5D character heights: every person archetype's scale.lod_k matches personLodK / figScale and brings kit.json size[1] to true_m[1]
{
  const { personLodK, figScale, syncPersonScales } = await import("./models.js");
  const { useCatalog } = await import("../../core/entities.js");
  const personCat = JSON.parse(readFileSync(new URL("../../../data/catalog/person.json", import.meta.url)));
  assert.equal(personLodK("walker_school"), 1, "before catalog load, defaults to 1");
  useCatalog({ archetypes: personCat.archetypes });
  syncPersonScales();
  let checked = 0;
  for (const a of personCat.archetypes) {
    const v = a.visual, lk = v.scale?.lod_k;
    const asset = v.lod_far || v.model || (v.chars ? `char_${v.chars}` : null);
    if (!asset) continue;
    if (lk != null) {
      assert.equal(personLodK(asset), lk, `${a.id} (${asset}) lod_k`);
      if (v.lod_far) {
        const far = kit.assets[v.lod_far], h0 = far?.size?.[1];
        if (far.ref) assert.ok(Math.abs(lk - 1 / (far.ref_scale || 1)) < 0.001, `${a.id}: made of the figure itself (tools/compose), its scale ${lk}`);
        else assert.ok(Math.abs(h0 * personLodK(v.lod_far) - v.scale.true_m[1]) < 0.015, `${a.id}: ${h0} * ${lk} vs ${v.scale.true_m[1]}`);
      }
      if (v.lod_far && v.chars) {
        assert.equal(personLodK(`char_${v.chars}`), 1, `${a.id}: rigged char_${v.chars} stays at 1`);
      }
      checked++;
    } else {
      assert.equal(personLodK(asset), 1, `${a.id} (${asset}) without lod_k stays 1`);
    }
  }
  assert.ok(checked >= 20, `expected >= 20 lod_k person archetypes, got ${checked}`);
  assert.equal(figScale(modelFor("main", "school")), 1);
  assert.equal(figScale(modelFor("kit", "walker_school_boy")), 1.266);
  assert.equal(figScale(modelFor("char", "child")), 1);
  assert.equal(figScale(modelFor("main", "scooter")), 1);
  assert.equal(figScale(modelFor("kith", "lma_ngomon")), 1);
  console.log(`twofive person lod_k ok (${checked} archetypes)`);
}
