// node web/js/ext/game/assets.test.mjs — loads every pack of the asset kit headless through assets.js (GLTFLoader +
// gunzip) and checks it against kit.json: names, vertex/triangle counts, sizes, tint codes, the GLB headers, budgets.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import * as A from "./assets.js";

const WEB = new URL("../../../", import.meta.url);
const file = (u) => readFileSync(fileURLToPath(u));
const A_ENV = {
  base: WEB.href,
  fetch: async (u) => {
    try { const b = file(u); return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; }
    catch { return { ok: false, status: 404 }; }
  },
};
A.configure(A_ENV);
const kit = JSON.parse(file(new URL("assets/game/kit.json", WEB)));
const SURF = ["plain", "plaster", "tiles", "yinyang", "brick", "stone", "wood", "paving", "moss", "metal", "glass", "lacquer", "gilt", "slate", "trim", "grass"]; // (vnkit_lm.py SURF, in code order)

// culture3d triangle budgets per asset (assets authored with materials, kit.json "pbr")
function triBudget(n) {
  if (/^veh_(underbone|scooter|xeom|xichlo|bagac)$/.test(n)) return 5000;
  if (/^(veh_|boat_|cable_|train_|metro_)/.test(n)) return 6000; // (tools/lod.py's LOD0 cap for class "vehicle")
  if (/^(non_la|quat|long_den)$/.test(n)) return 1500;
  if (n === "cay_da") return 12000;
  return 9000;
}
// budgets per file (what a scene downloads in each phase, first entry / steady state, is tests/test_payload_budget.py's,
// through the loader itself: tests/payload_phases.mjs): a pack fetched before a scene's first frame (assets.js scenePlan
// `first`) ≤ 200 kB gz; one streamed after it (LATE, the tier-A models, a culture pack, the country layer's lma-vn-*
// on approach) ≤ 450 kB; the tier-A models one pack per place (tools/kit_split.py); the landmark detail atlas
// (lmdraw.js) ≤ 250 kB; every scene's landmark packs exist; core lists real packs
const total = Object.values(kit.packs).reduce((s, p) => s + p.bytes, 0);
assert.equal(total, kit.total_bytes);
const early = new Set(kit.core.filter((p) => !A.LATE.includes(p)).concat(Object.values(kit.scenes).flat().filter((p) => !p.startsWith("lma-"))));
// (vehicles2, 494 kB: nothing loads it yet, vehicles_v.js is not wired into the world; split it by model, as
// tools/kit_split.py does the landmarks, when it is)
const CAP = { vehicles2: 550e3 };
for (const [p, v] of Object.entries(kit.packs)) {
  const cap = CAP[p] || (early.has(p) ? 200e3 : 450e3);
  assert.ok(v.bytes <= cap, `${p} ${v.bytes} B > ${cap / 1e3} kB`);
  if (p.startsWith("lma-")) assert.equal(v.assets.length, 1, `${p}: one tier-A model per pack`);
  if (p.startsWith("lma-vn-")) assert.ok(!Object.values(kit.scenes).some((l) => l.includes(p)), `${p}: lazy, in no scene`);
}
const atlas = ["albedo", "normal"].reduce((s, k) => s + file(new URL(`assets/game/tex/lm_detail_${k}.webp`, WEB)).length, 0);
assert.ok(atlas <= 250e3, `landmark detail atlas ${atlas} B`);
for (const [p, v] of Object.entries(kit.packs)) {
  assert.ok(v.bytes <= 1e6, `${p} ${v.bytes} B`);
  const gz = file(new URL(`assets/game/${v.file}`, WEB));
  assert.equal(gz.length, v.bytes, `${p}: size in kit.json`);
  const glb = gunzipSync(gz);
  assert.equal(glb.length, v.glb_bytes);
  assert.equal(glb.readUInt32LE(0), 0x46546c67, "glTF magic");
  assert.equal(glb.readUInt32LE(4), 2);
  assert.equal(glb.readUInt32LE(8), glb.length);
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
  assert.deepEqual(json.extensionsRequired, ["KHR_mesh_quantization"]);
  assert.ok(!json.images && !json.textures, `${p}: no textures expected`);
}
for (const list of Object.values(kit.scenes)) for (const p of list) assert.ok(kit.packs[p], `scene pack ${p}`);
for (const p of kit.core) assert.ok(kit.packs[p], `core pack ${p}`);
assert.deepEqual(await A.packsFor("hcm"), [...kit.core, ...kit.scenes.hcm]);
assert.ok(kit.scenes.hcm.includes("lma-hcm-benthanh") && kit.scenes.hcm.includes("midrise"));
{ // the scene plan: before the first frame the core packs less LATE (+ the tier-A models the build reads), the rest after
  const p = await A.scenePlan("hn", ["lma_longbien"]);
  assert.deepEqual(p.first, [...kit.core.filter((x) => !A.LATE.includes(x)), "lma-hn-longbien", "midrise"]);
  assert.deepEqual(p.late, kit.core.filter((x) => A.LATE.includes(x)));
  assert.ok(p.landmarks.length === 17 && !p.landmarks.includes("lma-hn-longbien"));
}
assert.deepEqual(await A.packsFor("vinh"), kit.core);

// every pack loads; every asset matches the manifest
const n = await A.loadKit(Object.keys(kit.packs));
assert.equal(n, Object.keys(kit.assets).length);
for (const [name, m] of Object.entries(kit.assets)) {
  const a = A.getAsset(name);
  assert.ok(a?.kit, `${name} loaded`);
  const g = a.geometry, pos = g.attributes.position, col = g.attributes.color, tint = g.attributes.tint;
  assert.equal(pos.count, m.verts, `${name} verts`);
  assert.equal(g.index.count / 3, m.tris, `${name} tris`);
  assert.equal(g.attributes.normal.count, m.verts);
  assert.equal(col.itemSize, 3);
  const bb = g.boundingBox, size = { x: bb.max.x - bb.min.x, y: bb.max.y - bb.min.y, z: bb.max.z - bb.min.z };
  for (const [k, i] of [["x", 0], ["y", 1], ["z", 2]]) assert.ok(Math.abs(size[k] - m.size[i]) < 0.02 + m.size[i] * 0.002, `${name} size ${k}: ${size[k]} vs ${m.size[i]}`);
  assert.ok(Math.abs(g.boundingBox.min.y - m.min[1]) < 0.02 + m.size[1] * 0.002, `${name} ground`);
  if (m.pack.startsWith("lma-")) { // tier-A landmarks: the vertex alpha is the surface class (lmdraw.js), no tints
    for (const c of g.attributes.surf.array) assert.ok(Number.isInteger(c) && c >= 0 && c <= 15, `${name} surf ${c}`);
    for (const [mn, v] of Object.entries(m.materials)) assert.ok(SURF.includes(v[3]), `${name}: ${mn} surface ${v[3]}`);
  } else assert.equal(g.attributes.surf, undefined, name);
  const codes = new Set(tint.array);
  for (const c of codes) assert.ok(c === 0 || c === 1 || c === 2, `${name} tint ${c}`);
  assert.deepEqual([...codes].filter((c) => c).sort(), m.tint, `${name} tint codes`);
  assert.ok(col.normalized && col.array instanceof Uint8Array && g.attributes.normal.normalized && g.attributes.normal.array instanceof Int8Array, `${name} 8-bit normals and colours`); // (the GLB's own precision)
  for (let i = 0; i < col.count; i += 7) { const v = col.getComponent(i, 0); assert.ok(v >= 0 && v <= 1); }
  const rm = g.attributes.rm; // optional PBR inputs (culture3d): 2 per vertex, 0..1, and only on assets that have them
  assert.equal(!!rm, !!m.pbr, `${name} rm vs kit.json pbr`);
  if (rm) { assert.equal(rm.itemSize, 2); assert.equal(rm.count, m.verts); for (let i = 0; i < rm.count; i++) { const v = rm.getComponent(i, 1); assert.ok(v >= 0 && v <= 1, `${name} rm`); } }
  for (const v of pos.array) assert.ok(Number.isFinite(v));
  if (m.pbr) assert.ok(m.tris <= triBudget(name), `${name} ${m.tris} tris > ${triBudget(name)}`); // culture3d budgets (DATA_CONTRACTS)
}
// fallbacks: a missing asset uses the procedural shape (or null); a missing pack resolves empty
const fake = { attributes: {} };
assert.equal(A.getAsset("no_such_asset"), null);
const fb = A.getAsset("no_such_asset", () => fake);
assert.equal(fb.kit, false); assert.equal(fb.geometry, fake);
assert.equal(fb.material, A.getAsset("veh_bus").material, "one shared material");
// plants (stream real3): every flora model sways (wind: bend, flutter); leaf-card models (uv) get the two-sided,
// alpha-tested foliage material (one per base material, shared) and the plant shadow material; budgets of the cover pack
{
  const flora = /^(tree_|palm_|bamboo_|banyan_|blossom_tree|mangrove_|cay_|forest_|plantation_|crop_|rice_|tea_bush|coffee_|rubber_tree|sugarcane|banana_|seagrass|water_hyacinth|cover_)/; // (vnkit_lib.py PLANT)
  for (const [name, m] of Object.entries(kit.assets)) {
    const a = A.getAsset(name), g = a.geometry;
    if (!flora.test(name)) { assert.equal(g.attributes.wind, undefined, `${name}: no wind`); continue; }
    assert.ok(g.attributes.wind?.itemSize === 2, `${name}: wind`);
    for (const v of g.attributes.wind.array) assert.ok(v >= 0 && v <= 1, `${name} wind`);
    assert.equal(a.depth, A.plantDepth(), `${name} depth`);
    if (g.attributes.uv) { assert.equal(a.material.alphaTest, 0.45); assert.equal(a.material.side, 2, `${name} two-sided`); }
    if (m.pack === "cover") assert.ok(m.tris <= (/rice/.test(name) ? 420 : /grass/.test(name) ? 60 : 120), `${name} ${m.tris} tris`);
  }
  assert.equal(A.getAsset("tree_bang").material, A.getAsset("palm_coconut").material, "one foliage material");
  assert.ok(A.getAsset("tree_bang").geometry.attributes.uv, "tree_bang on leaf cards");
  const fj = JSON.parse(file(new URL("assets/game/tex/foliage.json", WEB)));
  for (const t of fj.albedo) assert.ok(file(new URL(`assets/game/tex/${t.file}`, WEB)).length <= 450e3, t.file);
}
const g1 = A.getAsset("veh_bus").geometry, g2 = A.getAsset("veh_bus").geometry;
assert.notEqual(g1, g2, "a new geometry per call"); assert.equal(g1.attributes.position, g2.attributes.position, "shared buffers");
// models of places with no registry row (kit.json "place"): listed per scene, in that scene's packs and square
for (const [n, e] of A.kitPlaces("hcm")) {
  assert.ok(kit.scenes.hcm.includes(e.pack), n);
  assert.ok(Math.abs(e.place.x) < 1500 && Math.abs(e.place.y) < 1500, n);
}
assert.ok(A.kitPlaces("hcm").some(([n]) => n === "lma_conrua"));
const warn = console.warn; console.warn = () => {};
assert.equal((await A.loadPack("nope")).size, 0);
console.warn = warn;
// LOD levels (lod.json): a coarser level loads when asked (needLevel: its pack's file for that level, once), under
// "<name>@<level>"; setLite gives LOD1 by name
{
  assert.equal(A.lodEntry("street_lamp"), null, "no coarser level before one is asked for");
  assert.ok(A.lodFull("street_lamp").lods.length >= 2);
  let heard = 0; const off = A.onLevels(() => heard++);
  assert.equal(A.needLevel("street_lamp", 1), false);
  await A.levelsIdle(); off();
  assert.ok(A.needLevel("street_lamp", 1) && heard === 1, "fetched once, listeners told");
  const e = A.lodEntry("street_lamp");
  assert.ok(e && e.lods.length === 2 && e.radius > 0, "street_lamp: LOD0 + LOD1 loaded");
  assert.ok(A.needLevel("street_lamp", 9), "a level the asset lacks counts as in");
  const l1 = A.getAsset("street_lamp@1"), l0 = A.getAsset("street_lamp");
  assert.ok(l1.geometry.index.count < l0.geometry.index.count, "LOD1 is coarser");
  A.setLite(true);
  assert.equal(A.getAsset("street_lamp").geometry.index.count, l1.geometry.index.count, "lite: LOD1");
  A.setLite(false);
  assert.ok(!A.assetNames().some((n) => n.includes("@")));
}
// lite (phones, the clean tier): a pack whose every asset has a LOD1 (lod.json) loads that file instead of LOD0 (never
// fetched), under the same names with fewer triangles; the others load LOD0 and give LOD1 by name
{
  const lodj = JSON.parse(file(new URL(`assets/game/${kit.lod}`, WEB)));
  const full = Object.keys(kit.packs).filter((p) => kit.packs[p].assets.every((n) => lodj.assets[n]?.lods.some((l) => l.level === 1)));
  for (const p of ["vehicles", "vehicles2", "boats"]) assert.ok(full.includes(p), `${p} has a LOD1 for every asset`);
  for (const p of full) {
    const got = [];
    A.configure({ ...A_ENV, fetch: (u, ...r) => (got.push(u), A_ENV.fetch(u, ...r)) }); A.setLite(true);
    const m = await A.loadPack(p);
    assert.deepEqual([...m.keys()].sort(), [...kit.packs[p].assets].sort(), `${p}: LOD1 names`);
    assert.ok(!got.some((u) => u.endsWith(`/${kit.packs[p].file}`)), `${p}: LOD0 not fetched in lite`);
    for (const [n, g] of m) assert.ok(g.index.count / 3 <= kit.assets[n].tris, `${n} lite tris`);
    for (const [n, g] of m) assert.equal(!!g.attributes.rm, !!kit.assets[n].pbr, `${n} lite rm (_RM kept by tools/lod.py)`);
    for (const n of kit.packs[p].assets) assert.equal(A.getAsset(n).geometry.index.count, m.get(n).index.count, `${n} lite by name`);
  }
  A.setLite(false); A.configure(A_ENV);
}
console.log(`assets ok: ${n} assets in ${Object.keys(kit.packs).length} packs, ${total} B`);
