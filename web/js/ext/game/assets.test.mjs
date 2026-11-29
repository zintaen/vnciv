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

// culture3d triangle budgets per asset (assets authored with materials, kit.json "pbr")
function triBudget(n) {
  if (/^veh_(underbone|scooter|xeom|xichlo|bagac)$/.test(n)) return 5000;
  if (/^(veh_|boat_|cable_|train_|metro_)/.test(n)) return 6000; // (tools/lod.py's LOD0 cap for class "vehicle")
  if (/^(non_la|quat|long_den)$/.test(n)) return 1500;
  if (n === "cay_da") return 12000;
  return 9000;
}
// budgets: the whole kit ≤ 3 MB, no pack over 1 MB; every scene's landmark packs exist; core lists real packs
const total = Object.values(kit.packs).reduce((s, p) => s + p.bytes, 0);
assert.equal(total, kit.total_bytes);
assert.ok(total <= 3e6, `kit ${total} B > 3 MB`);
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
assert.deepEqual(await A.packsFor("hcm"), [...kit.core, "lm-hcm", "midrise"]);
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
  const codes = new Set(tint.array);
  for (const c of codes) assert.ok(c === 0 || c === 1 || c === 2, `${name} tint ${c}`);
  assert.deepEqual([...codes].filter((c) => c).sort(), m.tint, `${name} tint codes`);
  for (const v of col.array) assert.ok(v >= 0 && v <= 1);
  const rm = g.attributes.rm; // optional PBR inputs (culture3d): 2 per vertex, 0..1, and only on assets that have them
  assert.equal(!!rm, !!m.pbr, `${name} rm vs kit.json pbr`);
  if (rm) { assert.equal(rm.itemSize, 2); assert.equal(rm.count, m.verts); for (const v of rm.array) assert.ok(v >= 0 && v <= 1, `${name} rm`); }
  for (const v of pos.array) assert.ok(Number.isFinite(v));
  if (m.pbr) assert.ok(m.tris <= triBudget(name), `${name} ${m.tris} tris > ${triBudget(name)}`); // culture3d budgets (DATA_CONTRACTS)
}
// fallbacks: a missing asset uses the procedural shape (or null); a missing pack resolves empty
const fake = { attributes: {} };
assert.equal(A.getAsset("no_such_asset"), null);
const fb = A.getAsset("no_such_asset", () => fake);
assert.equal(fb.kit, false); assert.equal(fb.geometry, fake);
assert.equal(fb.material, A.getAsset("tree_bang").material, "one shared material");
const g1 = A.getAsset("veh_bus").geometry, g2 = A.getAsset("veh_bus").geometry;
assert.notEqual(g1, g2, "a new geometry per call"); assert.equal(g1.attributes.position, g2.attributes.position, "shared buffers");
const warn = console.warn; console.warn = () => {};
assert.equal((await A.loadPack("nope")).size, 0);
console.warn = warn;
// lite (light devices): each listed pack's LOD1 file has the same asset names, fewer triangles, and loads instead of LOD0
for (const [p, f] of Object.entries(kit.lite || {})) {
  assert.ok(kit.packs[p], `lite pack ${p}`);
  A.configure({ ...A_ENV }); A.setLite(true);
  const m = await A.loadPack(p);
  assert.deepEqual([...m.keys()].sort(), [...kit.packs[p].assets].sort(), `${p}: ${f} names`);
  for (const [n, g] of m) assert.ok(g.index.count / 3 <= kit.assets[n].tris, `${n} lite tris`);
  assert.ok(file(new URL(`assets/game/${f}`, WEB)).length < kit.packs[p].bytes, `${f} smaller than LOD0`);
}
A.setLite(false);
console.log(`assets ok: ${n} assets in ${Object.keys(kit.packs).length} packs, ${total} B`);
