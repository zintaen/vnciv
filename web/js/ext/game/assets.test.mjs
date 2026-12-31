// node web/js/ext/game/assets.test.mjs — loads every pack of the asset kit headless through assets.js (GLTFLoader +
// gunzip) and checks it against kit.json: names, vertex/triangle counts, sizes, tint codes, and GLB headers.
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { BufferAttribute, BufferGeometry, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshLambertMaterial, Vector3, LinearSRGBColorSpace, SRGBColorSpace } from "../../vendor/three/three.module.js";
import * as A from "./assets.js";
import { disposeTexCpu } from "./world/ktx2.js";
import { registered } from "./registry.js";
import { crownAt, treeForm } from "./world/treeform.js";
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
    || /^(props|nature|regional|service|trees.*|cover|signals|fleet|vehicles.*|boats.*|ships|street2|work2|people2?|animals2|culture.*)$/.test(p);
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

// the traffic from afar (systems/traffic.js): the simple shape of the kind until its pack is in, then each its own model, all in one pool, with what it carries; near the coarse shape is not used
const puts = [], mixPuts = [];
const tW = { C: { id: "hn", drive: [] }, occ: false, start: { x: 0, y: 0 }, pl: [0, 0], nowT: 0, surface: () => 0, pool: (g) => ({ ok: () => true, reset() {}, put() { puts.push(g); }, done() {} }),
  mixPool: (cap, room) => ({ cap, room, reset() { mixPuts.length = 0; }, put(a, m, pa) { mixPuts.push([a.geometry.name, m.clone(), pa]); }, done() {} }) };
const tH = registered("scene").find((s) => s.id === "traffic").build(tW);
const { VI, VEH } = await import("../street/mix.js"), { modelFor, SERVICE_FLEET } = await import("../street/fleet.js");
const drive = [{ id: 1, kind: VI.scooter }, { id: 2, kind: VI.taxi }, { id: 3, kind: VI.delivery }, { id: 4, kind: VI.cargo }, { id: 5, kind: VI.suv, svc: "police" }, { id: 6, kind: VI.container }].map((a, i) => ({ ...a, x: 5 * i, y: 0, h: 0, alpha: 1 }));
tW.setTraffic(drive);
tH.update(0);
assert.ok(puts.length === 6 && !mixPuts.length, "before its pack is in: the simple shapes");

// every pack loads; every asset matches the manifest
const n = await A.loadKit(Object.keys(kit.packs));
assert.equal(n, Object.keys(kit.assets).length);
puts.length = 0; tH.update(0);
assert.equal(puts.length, 0);
for (const a of drive) {
  const at = mixPuts.filter(([, m]) => Math.abs(m.elements[12] - a.x) < 4 && Math.abs(m.elements[14]) < 1), name = `st_${modelFor(VEH[a.kind].id, a.id, a.svc)}`, own = mixPuts.find(([x]) => x === name);
  assert.ok(own && own[1].elements[12] === a.x && at.length, `${VEH[a.kind].id} ${a.id} is drawn as ${name}`);
}
assert.ok(SERVICE_FLEET.police.suv.includes(modelFor("suv", 5, "police")), "the police drive their own");
assert.equal(mixPuts.filter(([x]) => x === "add_goods").length, 1, "the goods of one"); assert.ok(mixPuts.filter(([x]) => x === "add_box").length >= 3, "a taxi's sign, a courier's box, the police's lamps");
tW.stills.push({ name: "pk_honda_vision", m: new Matrix4().makeTranslation(300, 0, 0), pa: [[1, 1, 1], [1, 1, 1]], adds: [] }); tH.update(0);
assert.ok(mixPuts.some(([x, m]) => x === "pk_honda_vision" && m.elements[12] === 300), "a parked one that is not near stands there too");
await A.levelsIdle(); tH.update(0); assert.ok(mixPuts.some(([x]) => x === "pk_honda_vision@3") && mixPuts.some(([x]) => x === "add_goods"), "so far off in its coarse shape, once that is in; those near keep theirs");
{ const { VSIZE } = await import("./world/meshes.js"); for (const v of VEH) assert.deepEqual(VSIZE[v.id], [v.lenM, v.wM], `VSIZE[${v.id}] matches VEH catalog`); }
// every colour becomes light once: each model without a picture against the codes in its own file (kit.json "linear": light already, the scanned animals)
const { reflectance } = await import("../../core/util.js");
const light = Array.from({ length: 256 }, (_, i) => Math.round(255 * reflectance("#" + i.toString(16).padStart(2, "0").repeat(3))[0]));
let turned = 0, kept = 0;
for (const p of Object.values(kit.packs)) {
  const b = gunzipSync(readFileSync(new URL("assets/game/" + p.file, WEB))), n = b.readUInt32LE(12), g = JSON.parse(b.subarray(20, 20 + n));
  for (const node of g.nodes) {
    const prims = g.meshes[node.mesh]?.primitives || [], c = prims.length === 1 && prims[0].material === undefined ? g.accessors[prims[0].attributes.COLOR_0] : null;
    if (c?.componentType !== 5121 || c.type !== "VEC4") continue;
    const v = g.bufferViews[c.bufferView], at = 28 + n + (v.byteOffset || 0) + (c.byteOffset || 0), step = v.byteStride || 4, col = A.getAsset(node.name).geometry.attributes.color.array, linear = !!kit.assets[node.name].linear;
    for (let i = 0; i < c.count; i++) if (!b[at + i * step + 3]) for (let k = 0; k < 3; k++) { const code = b[at + i * step + k]; if (col[3 * i + k] !== (linear ? code : light[code])) assert.fail(`${node.name}: colour ${code} came out ${col[3 * i + k]}, not ${linear ? code : light[code]} (converted ${linear ? "though it is light already" : "never or twice"})`); }
    if (linear) kept++; else turned++;
  }
}
assert.ok(turned > 150 && kept >= 25, `${turned} models turned into light, ${kept} light already`); console.log(`colours: ${turned} models turned into light once, ${kept} light already`);
for (const [name, m] of Object.entries(kit.assets)) {
  const a = A.getAsset(name);
  assert.ok(a?.kit, `${name} loaded`);
  const g = a.geometry, pos = g.attributes.position, col = g.attributes.color, tint = g.attributes.tint;
  const groups = g.groups?.length || 0;
  if (groups > 1) assert.ok(pos.count === m.verts || pos.count === m.verts * groups, `${name} verts (${pos.count} vs ${m.verts} × ${groups})`);
  else assert.equal(pos.count, m.verts, `${name} verts`);
  if (/^tree_/.test(name)) { // (no bough hangs into the street: clearStem; limbs.test.mjs: each whole)
    const W = g.attributes.wind, wood = (k) => !W || W.getY(k) < 0.01;
    const P = g.attributes.position, X = g.index.array, c = Math.min(4.5 / 0.85, 0.55 * g.boundingBox.max.y); assert.ok(X.length / 3 > 0.5 * m.tris && X.length / 3 <= m.tris, `${name} keeps its crown`);
    for (let i = 0; i < X.length; i += 3) { const v = [X[i], X[i + 1], X[i + 2]], low = Math.min(...v.map((k) => P.getY(k))); assert.ok(low >= c || wood(v[0]) && v.every((k) => P.getY(k) >= c - 0.7 || Math.hypot(P.getX(k), P.getZ(k)) < 1.4) || v.every((k) => Math.hypot(P.getX(k), P.getZ(k)) < (low < 0.3 ? 1.6 : 0.6 + 0.2 * low)), `${name}: a bough hangs into the street`); }
    if (m.size[1] > 8) for (const s of [0.77, 0.85, 0.9, 1, 1.2]) { const k = A.tallerBy(name, s); assert.ok(k >= 1 && c * s * k >= 4.75 - 0.03 && (k === 1 || c * s < 4.75), `${name} at ${s}: a lorry passes under it on a main road (${(c * s * k).toFixed(2)} m)`); }
    { const f = { ...treeForm(7, 9) }, h = 0.6, q = A.slimBy(name, f, 1, h, 1.6); let R = 0; for (let a = 0; a < 6.28; a += 0.4) R = Math.max(R, crownAt(f, m, a)); assert.ok(q * R <= 1.8 + 1e-6, `${name}, half grown by a main road: its crown ends over the kerb`); }
    // and its crown is carried: at every height from the foot into the crown some wood is drawn
    const spans = []; for (let i = 0; i < X.length; i += 3) if (wood(X[i])) { const y = [0, 1, 2].map((k) => P.getY(X[i + k])); spans.push([Math.min(...y), Math.max(...y)]); }
    for (let y = 0.2; y < c + 0.5; y += 0.1) assert.ok(spans.some(([a, b]) => a <= y && b >= y), `${name}: a stem that ends at ${y.toFixed(1)} m under a crown in the air`);
  } else if (/^(forest_|plantation_|bamboo_grove|rubber_tree_row)/.test(name)) assert.ok(g.index.count / 3 <= m.tris && g.index.count / 3 > 0.85 * m.tris, `${name} loses only its plates (${g.index.count / 3} of ${m.tris})`);
  else assert.equal(g.index.count / 3, m.tris, `${name} tris`);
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
for (const s of ["fleet", "folk", "models"]) assert.ok(existsSync(new URL(`../../../assets/game/tex/${s}_albedo-s.webp`, import.meta.url)), `${s}: the phones' small sheet (tools/compose/fleet.py)`);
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
    assert.equal(a.depth, A.plantDepth(a.material), `${name} depth`);
    if (g.attributes.uv) { assert.equal(a.material.alphaTest, 0.45); assert.equal(a.material.side, 2, `${name} two-sided`); }
  }
  assert.equal(A.getAsset("tree_bang").material, A.getAsset("palm_coconut").material, "one foliage material");
  assert.notEqual(A.plantDepth(A.getAsset("tree_bang").material), A.plantDepth(A.kitMaterial()), "leaf cards share no shadow material with plants without a picture: their shadows turned solid");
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
{ // set by hand (kit.json): copies that differ in colour, by a seed that stays; the night light by the lamp codes 5 to 7
  assert.equal(A.varied("tree", 3, 0), null);
  const c = A.varied("tree", 3, 20);
  assert.deepEqual(c, A.varied("tree@2", 3, 20));
  assert.notDeepEqual(c, A.varied("tree", 4, 20));
  for (let i = 0; i < 500; i++) for (const x of A.varied("tree", A.seedAt(i * 3.1, -i), 50)) assert.ok(x > 0.3 && x < 1.9, x);
  const p = A.packed(c); // (as kitPatch reads it back from one float)
  assert.equal(Math.fround(p), p);
  [p % 256, Math.floor(p / 256) % 256, Math.floor(p / 65536)].forEach((x, i) => assert.ok(Math.abs(x / 128 - c[i]) < 0.005));
  assert.ok(A.packed([0.3, 0.3, 0.3]) > 1.5); // (1: no colour of its own)
  const g = { attributes: { position: { count: 3 }, lamp: { array: [0, 1, 5] } }, setAttribute(n, a) { this.attributes[n] = a; } };
  A.nightLit(g, "windows"); assert.deepEqual([...g.attributes.lamp.array], [6, 1, 6]);
  A.nightLit(g, undefined); assert.deepEqual([...g.attributes.lamp.array], [0, 1, 0]);
}
{ // a species' three shapes past the first ring: one mesh, every tree at its own place, height and width; near by the shapes themselves
  const { InstancedMesh, Matrix4, Vector3 } = await import("../../vendor/three/three.module.js"); await A.loadPack("trees5");
  const shapes = ["tree_phuong", "tree_phuong_s2", "tree_phuong_s3"].map((n, k) => { const a = A.getAsset(n), m = new InstancedMesh(a.geometry, a.material, 2); m.userData.model = n; for (let i = 0; i < 2; i++) m.setMatrixAt(i, new Matrix4().makeScale(1, 1.1, 1).setPosition(10 * k + i, 0, k)); return m; });
  const far = A.farShapes(shapes), v = new Vector3(), M = new Matrix4(); assert.equal(far.count, 6); assert.equal(A.farShapes(shapes.slice(0, 1)), null);
  for (let i = 0; i < 6; i++) { far.getMatrixAt(i, M); const k = i >> 1, tall = v.setFromMatrixColumn(M, 1).length() * kit.assets.tree_phuong.size[1]; assert.deepEqual([M.elements[12], M.elements[14]], [10 * k + (i % 2), k]); assert.ok(Math.abs(tall - 1.1 * kit.assets[shapes[k].userData.model].size[1]) < 0.01, `tree ${i}: ${tall} m`); }
  far.userData.model = "tree_phuong"; const e = { kit: [...shapes, far], lv: -1 };
  A.relevel(e, 0); assert.deepEqual(e.kit.map((m) => m.visible), [true, true, true, false]); A.relevel(e, 5); assert.deepEqual(e.kit.map((m) => m.visible), [false, false, false, true]);
  A.putInstance(shapes[1], 0, M.makeScale(0, 0, 0)); far.getMatrixAt(2, M); assert.equal(M.elements[5], 0); // (felled: its far copy too)
}
console.log(`assets ok: ${n} assets in ${Object.keys(kit.packs).length} packs, ${total} B`);
{ // every instance at the level its own distance asks for, the bigger ones farther
  const at = (x, y, z, s = 1) => [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, x, y, z, 1];
  assert.deepEqual([...A.levelsAt([...at(30, 0, 0), ...at(0, 0, 50), ...at(0, 0, 50, 2), ...at(0, 150, 0), ...at(-900, 0, 0)], 0, 0, 0, 10, [4, 9, 20])], [0, 1, 0, 2, 3]);
  assert.deepEqual([...A.levelsAt([...at(500, 0, 0), ...at(3000, 0, 0), ...at(9500, 0, 0)], 0, 0, 0, 10, [8, 21, 53, 160, 900])], [2, 4, 5]);
  const g = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 0.1, 0.1, 0, 0]), 3)).setIndex([0, 1, 2, 0, 3, 4]); g.addGroup(0, 6, 0); // (a wall and a crumb: the wall stays)
  assert.deepEqual([[...A.large(g).index.array], A.large(g).groups], [[0, 1, 2], [[0, 3, 0]]]);
}
{ // the game is left and entered again: the old layer's plants are let go of while their tile still hangs under its root, and the new layer's are laid
  const { letGo } = await import("./stream.js"), lods = await A.lodTable(), eye = new Vector3(0, 2, 0);
  const [model, { pack }] = Object.entries(lods.assets).find(([, e]) => e.kind === "kit" && e.lods.length > 1); A.configure(A_ENV); await A.loadPack(pack);
  const layer = () => { // root > tile > plants, as stream.js
    const a = A.getAsset(model), im = new InstancedMesh(a.geometry, a.material, 3), root = new Group(), tile = new Group(); im.userData.model = model;
    for (let i = 0; i < 3; i++) im.setMatrixAt(i, new Matrix4().makeTranslation(i * 9, 0, -20)); a.geometry.setAttribute("paintA", new InstancedBufferAttribute(new Float32Array(9), 3)); a.geometry.userData = { ...a.geometry.userData, own: true, painted: true };
    assert.ok(A.spread(im)); assert.equal(im.layers.mask, 0, "it draws nothing itself"); root.add(tile); tile.add(im); return { root, tile, im, drawn: () => im.children.reduce((s, c) => s + c.count, 0) };
  };
  const settle = async (x) => { for (let i = 0; i < 9; i++) { eye.x = x + i * 6; A.nearest(eye); await A.levelsIdle(); } };
  const old = layer(); await settle(0); assert.ok(old.drawn() >= 3, "the first layer is laid");
  letGo(old.tile, new Set()); assert.equal(old.im.parent.parent, old.root);
  const now = layer(); await settle(100); assert.ok(now.drawn() >= 3, "the second one too, and nothing throws over the first");
  const kit = A.getAsset(model).geometry, all = kit.attributes.position.array.length; now.root.traverse((o) => { if (o.geometry) A.dropGeometry(o.geometry); }); // (world.js dispose: the scene is left)
  assert.ok(all > 0 && kit.attributes.position.array.length === all && kit.index.array.length > 0, "the next scene draws the same kit model: its shape is still there");
  { const first = layer(); for (let i = 0; i < 300; i++) layer(); await A.layAll(eye, () => null); assert.ok(first.drawn() >= 3, "behind the loading screen all are laid, the first of them too"); } // (one had its turn a frame: the lamps came after the first picture, check 278)
  // left before its plants were laid, and no frame after it: nothing keeps them (the waiting list did, and with them the whole city)
  const [v8, vm] = [await import("node:v8"), await import("node:vm")]; v8.setFlagsFromString("--expose-gc"); const gc = vm.runInNewContext("gc");
  const left = (() => { const l = layer(); letGo(l.tile, new Set()); return new WeakRef(l.root); })(); await new Promise((ok) => setTimeout(ok, 50)); gc(); assert.equal(left.deref(), undefined, "the layer left is gone");
}
{ // a train's windows: the kit's glass (#2a3a46) lit before z 5, dark behind it, its white body and its paint left alone
  const g = new BufferGeometry(), a = (l, n) => new BufferAttribute(new Float32Array(l), n); g.setAttribute("position", a([0, 0, 0, 0, 0, 9, 0, 0, 0, 0, 0, 0], 3)); g.setAttribute("color", a([0.023, 0.042, 0.061, 0.023, 0.042, 0.061, 0.8, 0.8, 0.8, 0.023, 0.042, 0.061], 3)); g.setAttribute("tint", a([0, 0, 0, 1], 1));
  assert.deepEqual([...A.steadyWindows(g, (z) => z < 5).attributes.lamp.array], [6, 7, 0, 0]); assert.ok(!g.attributes.lamp); }
{ // a far tree's card is not drawn before its picture is in (a white board stood on the horizon), and then with it
  const was = globalThis.document, img = {}; globalThis.document = { createElementNS: () => Object.assign(img, { on: {}, addEventListener(k, f) { this.on[k] = f; }, removeEventListener() {}, width: 4, height: 4 }) };
  const g = new BufferGeometry(); for (const [k, n] of [["position", 3], ["uv", 2], ["wind", 4]]) g.setAttribute(k, new BufferAttribute(new Float32Array(3 * n), n)); g.userData.impostor = "lod/none-imp.webp";
  const m = A.plantMat(g, new MeshLambertMaterial()); assert.ok(!m.visible && !m.map); await new Promise((ok) => setTimeout(ok, 20)); img.on.load.call(img); await A.plantsReady(); assert.ok(m.visible && m.map); globalThis.document = was;
}
