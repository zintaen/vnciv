// node web/js/ext/game/assets.test.mjs — loads every pack of the asset kit headless through assets.js (GLTFLoader +
// gunzip) and checks it against kit.json: names, vertex/triangle counts, sizes, tint codes, and GLB headers.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { LinearSRGBColorSpace, SRGBColorSpace } from "../../vendor/three/three.module.js";
import * as A from "./assets.js";
import { disposeTexCpu } from "./world/ktx2.js";
import { registered } from "./registry.js";
import "./systems/traffic.js";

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

const total = Object.values(kit.packs).reduce((s, p) => s + p.bytes, 0);
assert.equal(total, kit.total_bytes);
for (const [p, v] of Object.entries(kit.packs)) {
  if (p.startsWith("lma-")) assert.equal(v.assets.length, 1, `${p}: one tier-A model per pack`);
  if (p.startsWith("lma-vn-")) assert.ok(!Object.values(kit.scenes).some((l) => l.includes(p)), `${p}: lazy, in no scene`);
}
for (const [p, v] of Object.entries(kit.packs)) {
  const gz = file(new URL(`assets/game/${v.file}`, WEB));
  assert.equal(gz.length, v.bytes, `${p}: size in kit.json`);
  const glb = gunzipSync(gz);
  assert.equal(glb.length, v.glb_bytes);
  assert.equal(glb.readUInt32LE(0), 0x46546c67, "glTF magic");
  assert.equal(glb.readUInt32LE(4), 2);
  assert.equal(glb.readUInt32LE(8), glb.length);
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
  assert.deepEqual(json.extensionsRequired, ["KHR_mesh_quantization"]);
  const pbrPack = p === "nhaong" || p === "midrise" || p.startsWith("lma-")
    || /^(props|nature|regional|service|trees.*|cover|signals|vehicles.*|boats.*|ships|street2|work2|people2?|animals2|culture.*)$/.test(p);
  if (!pbrPack) {
    assert.ok(!json.images && !json.textures, `${p}: no textures expected`);
  } else {
    const nImg = json.images?.length || 0, nTex = json.textures?.length || 0, nMat = json.materials?.length || 0, nSamp = json.samplers?.length || 0;
    for (const img of json.images || []) {
      assert.equal(img.bufferView, undefined, `${p}: image must use external uri, not embedded bufferView`);
      assert.ok(typeof img.uri === "string" && /^tex\/[a-z0-9_.-]+\.(webp|png|ktx2)$/i.test(img.uri) && !img.uri.includes(".."), `${p}: approved tex/ uri ${img.uri}`);
      assert.ok(file(new URL(`assets/game/${img.uri}`, WEB)).length > 0, `${p}: image file exists ${img.uri}`);
    }
    for (const tex of json.textures || []) {
      assert.ok(Number.isInteger(tex.source) && tex.source >= 0 && tex.source < nImg, `${p}: texture source ${tex.source}`);
      if (tex.sampler !== undefined) assert.ok(Number.isInteger(tex.sampler) && tex.sampler >= 0 && tex.sampler < nSamp, `${p}: texture sampler ${tex.sampler}`);
    }
    for (const mat of json.materials || []) {
      const refs = [mat.pbrMetallicRoughness?.baseColorTexture, mat.pbrMetallicRoughness?.metallicRoughnessTexture, mat.normalTexture, mat.occlusionTexture, mat.emissiveTexture];
      for (const ref of refs) if (ref) assert.ok(Number.isInteger(ref.index) && ref.index >= 0 && ref.index < nTex, `${p}: material texture ${ref.index}`);
    }
    for (const mesh of json.meshes || []) for (const prim of mesh.primitives || []) {
      if (prim.material !== undefined) assert.ok(Number.isInteger(prim.material) && prim.material >= 0 && prim.material < nMat, `${p}: primitive material ${prim.material}`);
      if (prim.attributes?.TANGENT !== undefined) assert.ok(prim.attributes.TEXCOORD_0 !== undefined && prim.attributes.NORMAL !== undefined, `${p}: TANGENT requires TEXCOORD_0 and NORMAL`);
    }
  }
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

// tpools sim traffic created before the vehicles pack lands upgrades to kit assets on kitLife()
const tPoolsCalls = [];
const tW = { C: { id: "hn", drive: [] }, occ: false, start: { x: 0, y: 0 }, pl: [0, 0], nowT: 0, surface: () => 0, pool: (g, m, cap) => { tPoolsCalls.push({ g, cap }); return { ok: () => true, reset() {}, put() {}, done() {} }; } };
const tH = registered("scene").find((s) => s.id === "traffic").build(tW);
tW.setTraffic([{ id: 1, kind: 0, x: 0, y: 0, h: 0, alpha: 1 }]);
tH.update(0);
assert.equal(tPoolsCalls.length, 1, "before kit load: only procedural far pool for tpools");

// every pack loads; every asset matches the manifest
const n = await A.loadKit(Object.keys(kit.packs));
assert.equal(n, Object.keys(kit.assets).length);
tH.kitLife();
assert.equal(tPoolsCalls.length, 2, "kitLife upgrades existing tpools entries once vehicles pack loads");
assert.ok(tPoolsCalls[1].g.attributes.position.count > 0 && tPoolsCalls[1].cap === 48);
// < 35 m agents claim p.near GLB pool ahead of > 48 distant agents at 45 m
{
  const nearX = [], farX = [];
  const pW = {
    C: { id: "hn", drive: [] }, occ: false, start: { x: 0, y: 0 }, pl: [0, 0], nowT: 0, surface: () => 0,
    pool: (g, m, cap) => {
      const target = cap === 48 ? nearX : farX;
      let left = cap;
      return {
        ok: () => left > 0,
        reset() { left = cap; target.length = 0; },
        put(mat) { left--; target.push(Math.round(mat.elements[12])); },
        done() {},
      };
    },
  };
  const pH = registered("scene").find((s) => s.id === "traffic").build(pW);
  const agents = [];
  for (let i = 0; i < 50; i++) agents.push({ id: i + 10, kind: 0, x: 45, y: 0, h: 0, alpha: 1 });
  agents.push({ id: 999, kind: 0, x: 10, y: 0, h: 0, alpha: 1 }); // last in array, but < 35 m from player
  pW.setTraffic(agents);
  pH.update(0);
  assert.equal(nearX.length, 48);
  assert.equal(nearX[0], 10, "< 35 m agent takes first p.near GLB slot ahead of 45 m agents");
  assert.equal(farX.length, 3, "only excess distant agents spill to procedural far pool");
  const { VEH } = await import("../street/mix.js");
  const { VSIZE } = await import("./world/meshes.js");
  for (const v of VEH) assert.deepEqual(VSIZE[v.id], [v.lenM, v.wM], `VSIZE[${v.id}] matches VEH catalog`);
}
for (const [name, m] of Object.entries(kit.assets)) {
  const a = A.getAsset(name);
  assert.ok(a?.kit, `${name} loaded`);
  const g = a.geometry, pos = g.attributes.position, col = g.attributes.color, tint = g.attributes.tint;
  const groups = g.groups?.length || 0;
  if (groups > 1) assert.ok(pos.count === m.verts || pos.count === m.verts * groups, `${name} verts (${pos.count} vs ${m.verts} × ${groups})`);
  else assert.equal(pos.count, m.verts, `${name} verts`);
  assert.equal(g.index.count / 3, m.tris, `${name} tris`);
  assert.equal(g.attributes.normal.count, pos.count);
  assert.equal(col.itemSize, 3);
  if (g.attributes.uv) { assert.equal(g.attributes.uv.itemSize, 2); assert.equal(g.attributes.uv.count, pos.count, `${name} uv`); }
  if (g.attributes.tangent) { assert.equal(g.attributes.tangent.itemSize, 4); assert.equal(g.attributes.tangent.count, pos.count, `${name} tangent`); assert.ok(g.attributes.uv, `${name} tangent uv`); }
  if (g.userData?._mats) {
    assert.ok(Array.isArray(g.userData._mats) && g.userData._mats.length >= 1, `${name} _mats`);
    assert.equal(groups, g.userData._mats.length, `${name} groups`);
    let off = 0;
    for (let gi = 0; gi < groups; gi++) {
      const gr = g.groups[gi];
      assert.equal(gr.start, off, `${name} group ${gi} start`);
      assert.ok(gr.count > 0, `${name} group ${gi} count`);
      assert.equal(gr.materialIndex, gi, `${name} group ${gi} materialIndex`);
      off += gr.count;
    }
    assert.equal(off, g.index.count, `${name} groups cover index`);
    if (g.userData._mats.length === 1) assert.ok(a.material?.isMaterial && a.material.vertexColors, `${name} gltf material`);
    else assert.ok(Array.isArray(a.material) && a.material.length === g.userData._mats.length && a.material.every((x) => x?.isMaterial && x.vertexColors), `${name} multi-primitive materials`);
    for (const mat of Array.isArray(a.material) ? a.material : [a.material]) {
      assert.ok(mat.userData?.gm?.kit, `${name} material gm.kit`);
      for (const tk of ["map", "normalMap", "roughnessMap", "metalnessMap", "aoMap"]) {
        const tx = mat[tk];
        if (!tx) continue;
        assert.ok(tx.isTexture, `${name} ${tk} isTexture`);
        assert.equal(tx.flipY, false, `${name} ${tk} flipY false`);
        assert.equal(tx.colorSpace, tk === "map" ? SRGBColorSpace : LinearSRGBColorSpace, `${name} ${tk} colorSpace`);
        if (tx.userData?.uri) assert.ok(file(new URL(`assets/game/${tx.userData.uri}`, WEB)).length > 0, `${name} ${tk} uri ${tx.userData.uri}`);
      }
    }
  }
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
  if (rm) { assert.equal(rm.itemSize, 2); assert.equal(rm.count, pos.count); for (let i = 0; i < rm.count; i++) { const v = rm.getComponent(i, 1); assert.ok(v >= 0 && v <= 1, `${name} rm`); } }
  for (const v of pos.array) assert.ok(Number.isFinite(v));
}
// fallbacks: a missing asset uses the procedural shape (or null); a missing pack resolves empty
const fake = { attributes: {} };
assert.equal(A.getAsset("no_such_asset"), null);
const fb = A.getAsset("no_such_asset", () => fake);
assert.equal(fb.kit, false); assert.equal(fb.geometry, fake);
assert.equal(fb.material, A.kitMaterial(), "one shared material");
{ const m = A.getAsset("veh_sedan").material; assert.ok(m.userData.paintMap && m.userData.gm.paintMap && m.map.userData.uri === "tex/fleet_albedo.webp", "the everyday vehicles wear their sheet, painted by its alpha");
  assert.equal(m, A.getAsset("veh_bus").material, "one sheet, one material"); }
assert.ok(Array.isArray(A.getAsset("veh_brt").material) && A.getAsset("veh_brt").material.length >= 2, "veh_brt multi-material trim");
// plants (stream real3): every flora model sways (wind: bend, flutter); leaf-card models (uv) get the two-sided,
// alpha-tested foliage material (one per base material, shared) and the plant shadow material
{
  const flora = /^(tree_|palm_|bamboo_|banyan_|blossom_tree|mangrove_|cay_|forest_|plantation_|crop_|rice_|tea_bush|coffee_|rubber_tree|sugarcane|banana_|seagrass|water_hyacinth|cover_)/; // (vnkit_lib.py PLANT)
  for (const [name, m] of Object.entries(kit.assets)) {
    const a = A.getAsset(name), g = a.geometry;
    if (!flora.test(name)) { assert.equal(g.attributes.wind, undefined, `${name}: no wind`); continue; }
    assert.ok(g.attributes.wind?.itemSize === 2, `${name}: wind`);
    for (const v of g.attributes.wind.array) assert.ok(v >= 0 && v <= 1, `${name} wind`);
    assert.equal(a.depth, A.plantDepth(), `${name} depth`);
    if (g.attributes.uv) { assert.equal(a.material.alphaTest, 0.45); assert.equal(a.material.side, 2, `${name} two-sided`); }
  }
  assert.equal(A.getAsset("tree_bang").material, A.getAsset("palm_coconut").material, "one foliage material");
  assert.ok(A.getAsset("tree_bang").geometry.attributes.uv, "tree_bang on leaf cards");
  const fj = JSON.parse(file(new URL("assets/game/tex/foliage.json", WEB)));
  assert.ok(fj.albedo.every((t) => file(new URL(`assets/game/tex/${t.file}`, WEB)).length > 0));
}
const g1 = A.getAsset("veh_brt").geometry, g2 = A.getAsset("veh_brt").geometry;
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
// "<name>@<level>"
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
  assert.ok(!A.assetNames().some((n) => n.includes("@")));
  const pg0 = A.getAsset("pagoda_gate_hall").geometry, pgMeta = A.lodFull("pagoda_gate_hall")?.lods?.[0];
  assert.ok(pg0.groups.length >= 2 && pgMeta && pg0.attributes.position.count === pgMeta.verts, "shared-vertex multi-primitive mesh keeps single vertex buffer");
  assert.ok(A.getAsset("veh_brt").geometry.groups.length >= 2, "veh_brt keeps multi-primitive material groups");
}
// Trim sheets (M1-A): all 5 trim sheets (arch_trim + 4x 2048x2048) have WebP + KTX2 twins and load with flipY=false + proper colorSpace
for (const sheet of A.TRIM_SHEETS) {
  const f = A.TRIM_FILES[sheet];
  for (const k of ["albedo", "normal", "orm"]) {
    assert.ok(file(new URL(`assets/game/${f[k]}`, WEB)).length > 0, `${sheet} ${k} webp exists`);
    assert.ok(file(new URL(`assets/game/${f[k].replace(/\.webp$/, ".ktx2")}`, WEB)).length > 0, `${sheet} ${k} ktx2 exists`);
  }
  const ts = await A.loadTrimSheet(sheet);
  assert.equal(ts.albedo.flipY, false);
  assert.equal(ts.albedo.colorSpace, SRGBColorSpace);
  assert.equal(ts.normal.flipY, false);
  assert.equal(ts.normal.colorSpace, LinearSRGBColorSpace);
  assert.equal(ts.orm.flipY, false);
  assert.equal(ts.orm.colorSpace, LinearSRGBColorSpace);
}
assert.equal(typeof A.setAssetTier, "function", "setAssetTier exported");
// Epoch-FIFO for lma-* landmarks (newer-epoch preemption), strict FIFO for non-lma packs/levels (prio 3), explicit prio > 3
{
  const seen = [], gates = [];
  A.configure({
    base: WEB.href,
    fetch: async (u) => {
      const f = String(u).split("/").pop();
      if (f === "lma-hn-hoalo.glb.gz" || f === "lma-hn-nhatholon.glb.gz") {
        seen.push(f);
        await new Promise((r) => gates.push(r));
      } else if (f.endsWith(".glb.gz")) {
        seen.push(f);
      }
      return A_ENV.fetch(u);
    },
  });
  await A.manifest();
  await A.lodTable();
  const micro = async (n = 4) => { for (let i = 0; i < n; i++) await Promise.resolve(); };
  const p1 = A.loadPack("lma-hn-hoalo");
  const p2 = A.loadPack("lma-hn-nhatholon");
  await micro();
  const qA = A.loadPack("lma-hn-cotco_hn");
  const qB = A.loadPack("lma-hn-longbien");
  await micro();
  await new Promise((r) => setTimeout(r, 0)); // next macrotask -> epoch 1
  const qNewLm = A.loadPack("lma-hcm-dinhdoclap");
  assert.equal(A.needLevel("street_lamp", 1), false);
  const qAn = A.loadPack("animals");
  await micro();
  await new Promise((r) => setTimeout(r, 0)); // next macrotask -> non-lma keeps epoch 0 (FIFO after animals)
  const qBoat = A.loadPack("boats");
  const qUrgent = A.loadPack("vehicles", { priority: 4 });
  await micro();
  assert.equal(gates.length, 2, "two slots held busy while queue forms");
  for (const r of gates) r();
  await Promise.all([p1, p2, qA, qB, qNewLm, qAn, qBoat, qUrgent, A.levelsIdle()]);
  assert.deepEqual(seen.slice(2), [
    "vehicles.glb.gz",
    "props-l1.glb.gz",
    "animals.glb.gz",
    "boats.glb.gz",
    "lma-hcm-dinhdoclap.glb.gz",
    "lma-hn-cotco_hn.glb.gz",
    "lma-hn-longbien.glb.gz",
  ], `unexpected Epoch-FIFO pack order: ${seen.join(", ")}`);
  A.configure(A_ENV);
}
{ // disposeTexCpu clears mipmaps/image.data, disables onUpdate, calls dispose(), and stays safe on repeated/shared calls
  let disposeCount = 0;
  const sharedMip = { data: new Uint8Array(16), width: 4, height: 4 };
  const t1 = {
    isCompressedTexture: true,
    mipmaps: [sharedMip],
    image: { data: new Uint8Array(8), width: 4, height: 4 },
    onUpdate: () => {},
    dispose() { disposeCount++; },
  };
  const t2 = {
    isCompressedTexture: true,
    mipmaps: [sharedMip],
    image: t1.image,
    onUpdate: () => {},
    dispose() { disposeCount++; },
  };
  disposeTexCpu(t1);
  disposeTexCpu(t2);
  disposeTexCpu(t1);
  disposeTexCpu(null);
  assert.equal(t1.onUpdate, null);
  assert.equal(t2.onUpdate, null);
  assert.equal(t1.mipmaps.length, 0);
  assert.equal(t2.mipmaps.length, 0);
  assert.equal(sharedMip.data, null);
  assert.ok(t1.image == null || t1.image.data == null);
  assert.ok(disposeCount >= 2);
}
console.log(`assets ok: ${n} assets in ${Object.keys(kit.packs).length} packs, ${total} B`);
