// node web/js/ext/game/assets.test.mjs — loads every pack of the asset kit headless through assets.js (GLTFLoader +
// gunzip) and checks it against kit.json: names, vertex/triangle counts, sizes, tint codes, the GLB headers, budgets.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import * as A from "./assets.js";

const WEB = new URL("../../../", import.meta.url);
const file = (u) => readFileSync(fileURLToPath(u));
A.configure({
  base: WEB.href,
  fetch: async (u) => {
    try { const b = file(u); return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; }
    catch { return { ok: false, status: 404 }; }
  },
});
const kit = JSON.parse(file(new URL("assets/game/kit.json", WEB)));
const SURF = ["plain", "plaster", "tiles", "yinyang", "brick", "stone", "wood", "paving", "moss", "metal", "glass", "lacquer", "gilt", "slate", "trim", "grass"]; // (vnkit_lm.py SURF, in code order)

// budgets per load (not the whole kit): a scene opens with the core packs and its own (kit.json scenes: its lma-<scene>
// tier-A pack first) ≤ 1.3 MB gz; the tier-A packs of places outside the scenes (lma-vn-*, no scene lists them) are
// fetched by the country layer on approach, ≤ 450 kB each; no pack over 1 MB; the landmark detail atlas (lmdraw.js)
// ≤ 250 kB; every scene's landmark packs exist; core lists real packs
const total = Object.values(kit.packs).reduce((s, p) => s + p.bytes, 0);
assert.equal(total, kit.total_bytes);
const core = kit.core.reduce((s, p) => s + kit.packs[p].bytes, 0);
for (const [sc, list] of Object.entries(kit.scenes)) {
  const b = core + list.reduce((s, p) => s + kit.packs[p].bytes, 0);
  assert.ok(b <= 1.3e6 * 1.04, `scene ${sc}: ${b} B on load > 1.3 MB`);
}
for (const [p, v] of Object.entries(kit.packs)) if (p.startsWith("lma-vn-")) {
  assert.ok(v.bytes <= 450e3, `${p} ${v.bytes} B > 450 kB`);
  assert.ok(!Object.values(kit.scenes).some((l) => l.includes(p)), `${p}: lazy, in no scene`);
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
assert.deepEqual(await A.packsFor("hcm"), [...kit.core, "lma-hcm", "midrise"]);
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
  for (const v of col.array) assert.ok(v >= 0 && v <= 1);
  for (const v of pos.array) assert.ok(Number.isFinite(v));
}
// fallbacks: a missing asset uses the procedural shape (or null); a missing pack resolves empty
const fake = { attributes: {} };
assert.equal(A.getAsset("no_such_asset"), null);
const fb = A.getAsset("no_such_asset", () => fake);
assert.equal(fb.kit, false); assert.equal(fb.geometry, fake);
assert.equal(fb.material, A.getAsset("tree_bang").material, "one shared material");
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
console.log(`assets ok: ${n} assets in ${Object.keys(kit.packs).length} packs, ${total} B`);
