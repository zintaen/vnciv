// The role-play asset kit (G1.5): low-poly GLB models made in tools/blender/vnkit.py, packed per use in
// web/assets/game/<pack>.glb.gz (gzip of a KHR_mesh_quantization GLB; no wasm decoder, so no CSP change) and listed in
// web/assets/game/kit.json. Nothing loads until the mode asks for it.
//
//   await loadKit(packsFor("hcm"));            // core packs + the scene's landmark pack (never throws)
//   const a = getAsset("tree_bang", () => treeGeos()[0]);   // {geometry, material, kit: true|false} or null
//   new InstancedMesh(a.geometry, a.material, n)            // each call: a new geometry over the kit's shared buffers
//
// Geometry matches world.js merge(): position, normal, color (sRGB palette values with baked AO) and "tint" (0 keep,
// 1 the instance's paintA, 2 its paintB); metres, facing +z, origin on the ground. kitMaterial() multiplies tinted
// parts by the paints (so the baked AO stays), and instanceColor (setColorAt) multiplies everything as usual. Assets
// authored with materials (culture3d) also carry "rm" = (roughness, metalness) per vertex (GLB attribute _RM).
import { askAgain, refetch, refused } from "../../app/refetch.js";
import { readAll } from "./progress.js";
import {
  BufferAttribute, BufferGeometry, ClampToEdgeWrapping, Color, CustomBlending, DataArrayTexture, DataTexture, DoubleSide, FloatType, LinearFilter, LinearMipmapLinearFilter,
  InstancedBufferAttribute, InstancedMesh, LinearSRGBColorSpace, Matrix4, MeshDepthMaterial, MeshLambertMaterial, MeshStandardMaterial, MirroredRepeatWrapping, NearestFilter,
  NearestMipmapLinearFilter, NearestMipmapNearestFilter, OneFactor, OneMinusSrcAlphaFactor, ZeroFactor, LinearMipmapNearestFilter, RepeatWrapping, RGBAFormat, SRGBColorSpace, Texture, TextureLoader, Vector3, Vector2,
} from "../../vendor/three/three.module.js";
import { GLTFLoader } from "../../vendor/three/addons/loaders/GLTFLoader.js";
import { gunzip } from "../../app/worldbin.js";
import { free, reflectance } from "../../core/util.js";
import { CLEAR, CLEAR_MAIN } from "../../core/space.js";
import { touchOnly } from "../../core/touch.js";
import { ktxOK, loadKTX2, releaseTexCpu, disposeTexCpu, onKtxRendererChange } from "./world/ktx2.js";
import { cloneGm, DET, inDet, preserveGm } from "./detail/mask.js";
import { MATTE, track, wear } from "./look/shade.js";
import { lift } from "./world/cascades.js";
import { crownAt, CUT_F, FORM_V, GRAIN_F, shapeAt } from "./world/treeform.js";

let env = null; // {fetch, base}: the browser's by default; tests pass their own with configure()
const E = () => (env ??= { fetch: (...a) => refetch(...a), base: document.baseURI });
const url = (p) => new URL(`assets/game/${p}`, E().base).href;
let kit = null; // kit.json (promise)
let lodMan = null; // lod.json (promise; null when kit.json names none)
const lods = new Map(); // name → its lod.json entry, lods[] cut to the levels loaded
let kitNow = null; // kit.json once read
const packs = new Map(); // pack → promise of Map(name → geometry)
const ready = new Map(); // name → geometry, once its pack is in
const mats = new Map();

const gltfTexs = new Map(); // cached glTF URI textures across packs
const gltfMats = new WeakMap(); // glTF Material → kit-patched Material
const MAX_PACK_INFLIGHT = 2;
let packInflight = 0;
const packQueue = [];
let assetTier = "real";
const deferredPbr = [];
const deferredByMat = new WeakMap();
let deferredFolPbr = null;

function watchDeferredDispose(pbr, entry) {
  const onDisp = () => { entry.disposed = true; pbr.removeEventListener?.("dispose", onDisp); };
  pbr.addEventListener?.("dispose", onDisp);
}

let packEpoch = 0, packEpochDirty = false, packSeq = 0;
function currentPackEpoch() {
  if (!packEpochDirty) {
    packEpochDirty = true;
    const t = setTimeout(() => { packEpochDirty = false; packEpoch++; }, 0);
    t.unref?.();
  }
  return packEpoch;
}

async function withPackSlot(fn, priority = 0, epoch = 0) {
  if (packInflight >= MAX_PACK_INFLIGHT) {
    await new Promise((resolve) => {
      const seq = packSeq++;
      const entry = { priority, epoch, seq, resolve };
      const idx = packQueue.findIndex((q) => q.priority < priority || (q.priority === priority && q.epoch < epoch));
      if (idx === -1) packQueue.push(entry);
      else packQueue.splice(idx, 0, entry);
    });
  } else {
    packInflight++;
  }
  try {
    return await fn();
  } finally {
    if (globalThis.document) await new Promise((r) => setTimeout(r, 0));
    if (packQueue.length) packQueue.shift().resolve();
    else if (packInflight > 0) packInflight--;
  }
}

export const TRIM_SHEETS = ["arch_trim", "trim_heritage", "trim_indochine", "trim_modern", "trim_highland"];
export const TRIM_FILES = Object.fromEntries(TRIM_SHEETS.map((s) => [s, {
  albedo: `tex/${s}_albedo.webp`,
  normal: `tex/${s}_normal.webp`,
  orm: `tex/${s}_orm.webp`,
}]));
const texColorSpace = (s) => (/(_albedo|albedo)\./i.test(s || "") ? SRGBColorSpace : LinearSRGBColorSpace);

function loadGltfTexUri(uri, name = uri, opts = {}) {
  const wrapS = opts.wrapS ?? RepeatWrapping, wrapT = opts.wrapT ?? ClampToEdgeWrapping;
  const magFilter = opts.magFilter ?? LinearFilter, minFilter = opts.minFilter ?? LinearMipmapLinearFilter;
  if (!globalThis.document) {
    const t = new Texture();
    t.name = name;
    t.flipY = false; t.colorSpace = texColorSpace(uri || name);
    t.wrapS = wrapS; t.wrapT = wrapT; t.magFilter = magFilter; t.minFilter = minFilter;
    t.userData = { uri, mimeType: opts.mimeType || "image/webp" };
    return Promise.resolve(t);
  }
  const href = /^(data:|blob:|https?:)/i.test(uri) ? uri : url(touchOnly() ? uri.replace(/^(tex\/(fleet|folk|models)_albedo)\.webp$/, "$1-s.webp") : uri); // (a phone draws these on the map only, a few points large: tools/compose/fleet.py small)
  const key = `${href}|${wrapS}|${wrapT}|${magFilter}|${minFilter}`;
  let p = gltfTexs.get(key);
  if (!p) {
    const seq = assetSeq;
    const webp = () => new TextureLoader().loadAsync(href);
    const useKtx = ktxOK() && /\.webp($|\?)/i.test(href);
    p = (useKtx ? loadKTX2(href.replace(/\.webp($|\?)/i, ".ktx2$1")).catch(webp) : webp()).then((t) => {
      if (assetSeq !== seq) { disposeTexCpu(t); return null; }
      t.name = name;
      t.flipY = false;
      t.colorSpace = texColorSpace(uri || name);
      t.wrapS = wrapS; t.wrapT = wrapT; t.magFilter = magFilter; t.minFilter = minFilter;
      t.anisotropy = 4;
      t.userData = { ...t.userData, uri, mimeType: opts.mimeType || "image/webp", shared: true };
      if (!t.isCompressedTexture) t.generateMipmaps = minFilter !== NearestFilter && minFilter !== LinearFilter;
      return releaseTexCpu(t, true);
    });
    gltfTexs.set(key, p);
  }
  return p;
}

/** Preload or fetch {albedo, normal, orm} Texture triplet for a trim sheet ('arch_trim' | 'trim_heritage' | ...). */
export async function loadTrimSheet(sheet = "arch_trim") {
  const f = TRIM_FILES[sheet] || TRIM_FILES[`trim_${sheet}`];
  if (!f) throw new Error(`unknown trim sheet "${sheet}"`);
  const [albedo, normal, orm] = await Promise.all([
    loadGltfTexUri(f.albedo),
    loadGltfTexUri(f.normal),
    loadGltfTexUri(f.orm),
  ]);
  return { albedo, normal, orm };
}

/** Tests (or a non-browser host) set fetch/base; resets the caches. */
export function configure(o) { env = { fetch: (...a) => refetch(...a), base: globalThis.document?.baseURI, ...o }; kit = kitNow = null; lodMan = null; packs.clear(); ready.clear(); mats.clear(); lods.clear(); full.clear(); levelP.clear(); texs.clear(); gltfTexs.clear(); deferredPbr.length = 0; deferredFolPbr = null; packEpoch = 0; packEpochDirty = false; packSeq = 0; }

const get = async (f) => { const r = await E().fetch(url(f)); if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r; };
const tries = new Map();
/** What failed is let go after a while (askAgain), so that whoever needs it asks again: kept, a model missed once was missing until the page was loaded anew. */
const forget = (map, key, e, redo = () => told(key)) => { if (refused(e)) return; const n = (tries.get(key) || 0) + 1, p = map.get(key); tries.set(key, n); askAgain(() => { if (map.get(key) === p) { map.delete(key); redo(); } }, n); };
/** The manifest (web/assets/game/kit.json); null when it cannot be read (the next call asks again). */
export function manifest() {
  return (kit ??= get("kit.json").then((r) => r.json()).catch(() => null).then((k) => { if (!k) kit = null; return (kitNow = k); }));
}

/** The kit's models of a scene's places that have no landmarks.json row (kit.json "place": {x, y}): [[name, entry]…]
 * once the manifest is in (the mode loads it before building the scene). */
export const kitPlaces = (scene) => Object.entries(kitNow?.assets || {}).filter(([, a]) => a.place?.scene === scene);

/** Packs that can arrive after the first frame (G1.6): the scene opens with the houses, props and landmarks, and the
 * mode swaps these in when they are in (world.js kitLife); the procedural shapes stand in until then. */
export const LATE = ["fleet", "trees", "people", "boats", "animals"];

/** The packs a scene needs: the core ones plus its landmark packs (kit.json "scenes"). */
export async function packsFor(sceneId) {
  const k = await manifest();
  return k ? [...k.core, ...(k.scenes[sceneId] || [])] : [];
}

/** What a scene's entry loads (mode.js enter; tests/test_payload_budget.py runs the same through payload.mjs):
 * `first` before the first frame (the core packs less LATE, and the tier-A landmarks the world build reads: `early`
 * asset names, landmarks.js buildModels), `late` right after it, `landmarks` (every other tier-A model of the scene)
 * streamed nearest first after it (world.js lmStream). */
export async function scenePlan(sceneId, early = [], coarse = []) {
  const all = await packsFor(sceneId); if (coarse.length) await lodTable();
  const next = coarse.filter((n) => levelsOf(n).includes(1) && !ready.has(n));
  await Promise.all(next.map((n) => (needLevel(n, 1), levelDone(n, 1))));
  const keep = new Set(early.filter((n) => !next.includes(n)).map(packOf).filter(Boolean)), lm = (p) => p.startsWith("lma-");
  return { first: all.filter((p) => !LATE.includes(p) && (!lm(p) || keep.has(p))), late: all.filter((p) => LATE.includes(p)), landmarks: all.filter((p) => lm(p) && !keep.has(p)) };
}
/** kit.json's entry of an asset, loaded or not (size, min, foot, landmark: deck, rail, hide …), else null. */
export const kitInfo = (name) => kitNow?.assets?.[name] || null;
/** The pack an asset is in (kit.json), else null. */
export const packOf = (name) => kitNow?.assets?.[name]?.pack || null;

function isIdentity(m) {
  const e = m.elements;
  return e[0] === 1 && e[1] === 0 && e[2] === 0 && e[3] === 0 &&
    e[4] === 0 && e[5] === 1 && e[6] === 0 && e[7] === 0 &&
    e[8] === 0 && e[9] === 0 && e[10] === 1 && e[11] === 0 &&
    e[12] === 0 && e[13] === 0 && e[14] === 0 && e[15] === 1;
}

/** A float copy of an attribute (dequantized: getComponent applies the normalisation). */
function f32(a, n = a.itemSize, from = 0) {
  const out = new Float32Array(a.count * n);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = a.getComponent(i, from + k);
  return out;
}

/** A float attribute as a normalized 8-bit one (values in [-1, 1] × s). */
export function q8(a, T, s) { // (a float attribute → normalized int8 / uint8: T Int8Array with s 127, Uint8Array with s 255)
  const f = a.array, out = new T(f.length);
  for (let i = 0; i < f.length; i++) out[i] = Math.max(-s, Math.min(s, Math.round(f[i] * s)));
  return new BufferAttribute(out, a.itemSize, true);
}

const GLTF_WRAP = { 10497: RepeatWrapping, 33071: ClampToEdgeWrapping, 33648: MirroredRepeatWrapping };
const GLTF_FILT = { 9728: NearestFilter, 9729: LinearFilter, 9984: NearestMipmapNearestFilter, 9985: LinearMipmapNearestFilter, 9986: NearestMipmapLinearFilter, 9987: LinearMipmapLinearFilter };

function copyAttr(src, dst, off, count, size, def = null) {
  if (src) {
    for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) dst[(off + i) * size + k] = src.getComponent(i, k);
  } else if (def) {
    for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) dst[(off + i) * size + k] = def[k];
  }
}
function copyQ8(src, dst, off, count, size, scale, def = null) {
  const lo = dst instanceof Uint8Array ? 0 : -scale;
  if (src) {
    if (!src.isInterleavedBufferAttribute && src.normalized && src.array instanceof dst.constructor && src.itemSize === size) {
      dst.set(src.array.subarray(0, count * size), off * size);
    } else if (!src.isInterleavedBufferAttribute && src.normalized && src.array instanceof dst.constructor && src.itemSize > size) {
      const a = src.array, stride = src.itemSize;
      for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) dst[(off + i) * size + k] = a[i * stride + k];
    } else {
      for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) dst[(off + i) * size + k] = Math.max(lo, Math.min(scale, Math.round(src.getComponent(i, k) * scale)));
    }
  } else if (def) {
    for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) dst[(off + i) * size + k] = Math.max(lo, Math.min(scale, Math.round(def[k] * scale)));
  }
}

export const KIT_NIGHT = { uLamps: { value: 0 }, uDrive: { value: 0 } }; // (uDrive: as materials.js NIGHT)
// The kit's own models (tools/blender/vnkit*.py) hold their colours as a screen shows them, the scanned animals (integrate_entities.py; kit.json: "linear") the light they
// throw back. Here all become light (core/util.js reflectance); a painted vertex is white in its own shade, a share of light already.
const isLinear = (name) => !!kitNow?.assets?.[name.split("@")[0]]?.linear;
const LIGHT8 = Uint8Array.from({ length: 256 }, (_, i) => Math.round(255 * reflectance(`#${i.toString(16).padStart(2, "0").repeat(3)}`)[0]));
function toLight(col, tint) { for (let i = 0; i < tint.length; i++) if (!tint[i]) for (let k = 3 * i; k < 3 * i + 3; k++) col[k] = LIGHT8[col[k]]; }
function kitGltfMat(m) {
  if (!m) return kitMaterial();
  let out = gltfMats.get(m);
  if (out) return out;
  // Convert / wrap glTF PBR MeshStandardMaterial so kitPatch (paintA/paintB, _rm, lodF) + night windows + shade.js twin() work cleanly
  const pbr = m.isMeshStandardMaterial ? m : new MeshStandardMaterial({ color: m.color, vertexColors: true, roughness: 0.8, metalness: 0.0 });
  pbr.vertexColors = true;
  const paintMap = !!pbr.userData?.paintMap; // (tools/compose/fleet.py: the albedo's alpha says how much of the vertex colour and paint a texel takes)
  pbr.userData = { ...pbr.userData, gm: { ...pbr.userData?.gm, ...(paintMap ? { paintMap } : {}), kit: KIT_NIGHT, rm: RMU, lamp: LAMPU, lod: LODU, batch: BATCHU }, pbr: { roughness: pbr.roughness ?? 0.8, metalness: pbr.metalness ?? 0.0 } };
  pbr.onBeforeCompile = (s) => {
    kitPatch(s);
    if (paintMap) s.fragmentShader = s.fragmentShader.replace("#include <color_fragment>", "#if defined(USE_COLOR) || defined(USE_INSTANCING_COLOR) || defined(USE_BATCHING_COLOR)\ndiffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, diffuseColor.a);\n#endif\ndiffuseColor.a = 1.0;");
    s.uniforms.uLamps ??= KIT_NIGHT.uLamps;
    const hasVKlV = s.vertexShader.includes("varying float vKl;");
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>${hasVKlV ? "" : "\nvarying float vKl;"}`)
      .replace("#include <project_vertex>", `#include <project_vertex>
#ifdef USE_BATCHING
vKl = step(0.5, fract(sin(dot(batchingMatrix[3].xz + floor(position.y / 3.0) * 7.31, vec2(12.9898, 78.233))) * 43758.5));
#elif defined(USE_INSTANCING)
vKl = step(0.5, fract(sin(dot(instanceMatrix[3].xz + floor(position.y / 3.0) * 7.31, vec2(12.9898, 78.233))) * 43758.5));
#else
vKl = 0.0;
#endif
vKl *= step(tint, 0.5); // (glass only: a dark blue car or a black scooter is no lit window)`);
    const hasVKlF = s.fragmentShader.includes("varying float vKl;");
    const hasULamps = s.fragmentShader.includes("uniform float uLamps;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>${hasVKlF ? "" : "\nvarying float vKl;"}${hasULamps ? "" : "\nuniform float uLamps;"}`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n#ifdef USE_COLOR\n{ vec3 kc = pow(max(vColor.rgb, 0.0), vec3(0.4545)); float kl = dot(kc, vec3(0.3, 0.59, 0.11)); totalEmissiveRadiance += vec3(1.0, 0.72, 0.42) * 0.6 * uLamps * vKl * step(kl, 0.16) * step(kc.r + 0.04, kc.b); }\n#endif");
  };
  pbr.customProgramCacheKey = () => `kit${pbr.alphaTest ? "|a" : ""}|pbr${paintMap ? "|paint" : ""}`;
  rmBind(pbr);
  preserveGm(pbr);
  track(pbr);
  gltfMats.set(m, pbr);
  return pbr;
}

const BARE = { color: [255, 255, 255], tangent: [127, 0, 0, 127], rm: [204, 0] }; // what a part without the attribute gets, as in parsePack
/** The parts of model o ([[name, geometry]], in the model's frame) as one geometry, drawn once a material; userData.parts:
 *  {name: [[first vertex, one past the last], …]}, to take a copy apart again. */
export function joinParts(o, L) {
  const mats = L.some(([, g]) => g.userData._mats); if (mats && !L.every(([, g]) => g.userData._mats)) throw new Error(`${o.name}: some parts have a material and some have none`);
  const out = new BufferGeometry(), parts = {}, nv = L.reduce((s, [, g]) => s + g.attributes.position.count, 0), kinds = new Map(), runs = new Map();
  for (const [, g] of L) for (const [k, a] of Object.entries(g.attributes)) if (!kinds.has(k)) kinds.set(k, a);
  for (const [k, a] of kinds) {
    const n = a.itemSize, to = new a.array.constructor(nv * n), bare = BARE[k]; let v = 0;
    for (const [, g] of L) { const b = g.attributes[k], c = g.attributes.position.count; if (b) to.set(b.array, v * n); else if (bare) for (let i = 0; i < c * n; i++) to[v * n + i] = bare[i % n]; v += c; }
    out.setAttribute(k, new BufferAttribute(to, n, a.normalized));
  }
  let v = 0;
  for (const [name, g] of L) {
    for (const { start, count, materialIndex } of mats ? g.groups : [{ start: 0, count: g.index.count }]) { const m = mats ? g.userData._mats[materialIndex] : null; (runs.get(m) || runs.set(m, []).get(m)).push([g.index.array, start, count, v]); }
    const end = v + g.attributes.position.count; (parts[name] ||= []).push([v, end]); v = end;
  }
  const ix = new (nv > 65535 ? Uint32Array : Uint16Array)(L.reduce((s, [, g]) => s + g.index.count, 0)), _mats = [...runs.keys()]; let i = 0;
  _mats.forEach((m, k) => { const from = i; for (const [a, start, count, base] of runs.get(m)) for (let j = 0; j < count; j++) ix[i++] = a[start + j] + base; if (mats) out.addGroup(from, i - from, k); });
  out.setIndex(new BufferAttribute(ix, 1)); out.computeBoundingBox(); out.computeBoundingSphere();
  out.name = o.name; out.userData = { ...o.userData, parts, ...(mats ? { _mats } : {}) };
  for (const [, g] of L) g.dispose();
  return out;
}

/** GLB bytes → Map(name → geometry in merge() layout, node transform applied; multi-primitive / PBR textures supported). */
export async function parsePack(buf, surf = false) {
  if (!kitNow && (env || globalThis.document)) await manifest(); // (which models hold light already)
  const loader = new GLTFLoader();
  const skippedTex = new Map();
  loader.register((parser) => ({
    name: "VncivGltfTex",
    loadTexture(textureIndex) {
      const json = parser.json, texDef = json.textures?.[textureIndex], srcIndex = texDef?.source;
      const srcDef = json.images?.[srcIndex];
      if (!srcDef) return null;
      const sampler = json.samplers?.[texDef.sampler] || {};
      const wrapS = GLTF_WRAP[sampler.wrapS] || RepeatWrapping, wrapT = GLTF_WRAP[sampler.wrapT] || RepeatWrapping;
      const magFilter = GLTF_FILT[sampler.magFilter] || LinearFilter, minFilter = GLTF_FILT[sampler.minFilter] || LinearMipmapLinearFilter;
      if (!globalThis.document) {
        return loadGltfTexUri(srcDef.uri, texDef.name || srcDef.name || srcDef.uri || `img_${srcIndex}`, { wrapS, wrapT, magFilter, minFilter, mimeType: srcDef.mimeType });
      }
      if (!srcDef.uri) return null; // embedded bufferView: let GLTFLoader decode via Blob in browser
      const name = texDef.name || srcDef.name || srcDef.uri;
      const opts = { wrapS, wrapT, magFilter, minFilter, mimeType: srcDef.mimeType };
      if (assetTier === "clean" && /_(normal|orm)\.(webp|ktx2)(\?|$)/i.test(srcDef.uri)) {
        skippedTex.set(textureIndex, { uri: srcDef.uri, name, opts });
        return Promise.resolve(null);
      }
      return loadGltfTexUri(srcDef.uri, name, opts);
    },
  }));
  const gltf = await loader.parseAsync(buf, globalThis.document && E().base ? url("") : "");
  gltf.scene.updateMatrixWorld(true);
  const json = gltf.parser?.json || {};
  const out = new Map();
  const tmpBufs = new Set();
  const addAb = (a) => {
    const ab = a?.isInterleavedBufferAttribute ? a.data?.array?.buffer : a?.array?.buffer;
    if (ab instanceof ArrayBuffer && ab !== buf) tmpBufs.add(ab);
  };
  const collectTmpBufs = (geom) => {
    if (!geom) return;
    addAb(geom.index);
    for (const a of Object.values(geom.attributes || {})) addAb(a);
  };
  const recordDeferred = (srcMat, pbr) => {
    if (!skippedTex.size || !srcMat || !pbr) return;
    const matAssoc = gltf.parser?.associations?.get(srcMat);
    const mDef = matAssoc?.materials !== undefined ? json.materials?.[matAssoc.materials] : null;
    if (!mDef) return;
    const byTexIdx = new Map();
    const addSlot = (idx, slot) => {
      if (idx === undefined || !skippedTex.has(idx)) return;
      let slots = byTexIdx.get(idx);
      if (!slots) byTexIdx.set(idx, (slots = []));
      if (!slots.includes(slot)) slots.push(slot);
    };
    addSlot(mDef.normalTexture?.index, "normalMap");
    addSlot(mDef.pbrMetallicRoughness?.metallicRoughnessTexture?.index, "roughnessMap");
    addSlot(mDef.pbrMetallicRoughness?.metallicRoughnessTexture?.index, "metalnessMap");
    addSlot(mDef.occlusionTexture?.index, "aoMap");
    if (!byTexIdx.size) return;
    let seen = deferredByMat.get(pbr);
    if (!seen) deferredByMat.set(pbr, (seen = new Set()));
    for (const [idx, slots] of byTexIdx) {
      const spec = skippedTex.get(idx);
      if (!spec || seen.has(spec.uri)) continue;
      seen.add(spec.uri);
      const entry = { mat: pbr, slots, spec, disposed: false };
      watchDeferredDispose(pbr, entry);
      deferredPbr.push(entry);
    }
  };
  const linked = (o) => gltf.parser?.associations?.get(o), many = (o) => o.isGroup && linked(o)?.meshes !== undefined;
  const isPrim = (c) => c.isMesh && linked(c)?.nodes === undefined; // (a mesh node's own primitive, not another node hung on it)
  const visit = (o, whole = "", put = (g) => out.set(g.name, g)) => {
    const assoc = linked(o), name = whole || o.name; // (whole: the model that this node is a part of)
    const isMultiMesh = many(o);
    if (!o.isMesh && !isMultiMesh) {
      const parts = [];
      if (o !== gltf.scene) o.traverse((n) => { if ((n.isMesh && !(many(n.parent) && isPrim(n))) || many(n)) parts.push(n); });
      if (parts.some((n) => n.userData.part)) { // named parts (docs/MODEL_STANDARD.md): one model under this node's name
        const L = []; for (const n of parts) visit(n, o.name, (g) => L.push([n.userData.part || n.name, g]));
        put(joinParts(o, L)); return;
      }
      for (const ch of o.children) visit(ch);
      return;
    }
    const prims = isMultiMesh ? o.children.filter(whole ? isPrim : (c) => c.isMesh) : [o];
    if (!prims.length) return;
    const meshDef = assoc?.meshes !== undefined ? json.meshes?.[assoc.meshes] : null;
    const hasExplicitMats = isMultiMesh || (meshDef?.primitives?.some((p) => p.material !== undefined) ?? false);

    if (!hasExplicitMats && prims.length === 1) {
      const pm = prims[0], s = pm.geometry, c = s.attributes.color, g = new BufferGeometry(), idMat = isIdentity(o.matrixWorld);
      const srcPos = s.attributes.position, srcNrm = s.attributes.normal, srcRm = s.attributes._rm;
      g.setAttribute("position", idMat && srcPos.array instanceof Float32Array && !srcPos.isInterleavedBufferAttribute ? new BufferAttribute(srcPos.array.slice(), 3) : new BufferAttribute(f32(srcPos), 3));
      const keepNrm = idMat && srcNrm.array instanceof Int8Array && srcNrm.normalized && !srcNrm.isInterleavedBufferAttribute;
      g.setAttribute("normal", keepNrm ? new BufferAttribute(srcNrm.array.slice(), 3, true) : new BufferAttribute(f32(srcNrm), 3));
      if (c.array instanceof Uint8Array && c.normalized && !c.isInterleavedBufferAttribute && c.itemSize >= 3) {
        const ca = c.array, stride = c.itemSize, col8 = new Uint8Array(c.count * 3);
        for (let i = 0; i < c.count; i++) { col8[i * 3] = ca[i * stride]; col8[i * 3 + 1] = ca[i * stride + 1]; col8[i * 3 + 2] = ca[i * stride + 2]; }
        g.setAttribute("color", new BufferAttribute(col8, 3, true));
      } else {
        g.setAttribute("color", new BufferAttribute(f32(c, 3), 3));
      }
      const tint = new Uint8Array(c.count);
      for (let i = 0; i < c.count; i++) tint[i] = Math.round(c.getComponent(i, 3) * 2);
      g.setAttribute("tint", new BufferAttribute(tint, 1));
      if (s.attributes.uv) g.setAttribute("uv", new BufferAttribute(f32(s.attributes.uv), 2)); // (plants: the foliage atlas, foliageMat)
      const srcTan = s.attributes.tangent;
      const keepTan = idMat && srcTan?.array instanceof Int8Array && srcTan.normalized && !srcTan.isInterleavedBufferAttribute;
      if (srcTan) g.setAttribute("tangent", keepTan ? new BufferAttribute(srcTan.array.slice(), 4, true) : new BufferAttribute(f32(srcTan, 4), 4));
      if (s.attributes._wind) g.setAttribute("wind", new BufferAttribute(f32(s.attributes._wind), 2)); // (plants: bend, flutter; WIND)
      const keepRm = idMat && srcRm?.array instanceof Uint8Array && srcRm.normalized && !srcRm.isInterleavedBufferAttribute;
      if (srcRm) g.setAttribute("rm", keepRm ? new BufferAttribute(srcRm.array.slice(), 2, true) : new BufferAttribute(f32(srcRm, 2), 2)); // (culture3d: roughness, metalness per vertex; the PBR tier reads it, Lambert ignores it)
      const srcLamp = s.attributes._lamp || s.attributes._LAMP;
      if (srcLamp) {
        const lamp = new Float32Array(srcLamp.count);
        for (let i = 0; i < srcLamp.count; i++) lamp[i] = Math.round(srcLamp.getComponent(i, 0) * 4);
        g.setAttribute("lamp", new BufferAttribute(lamp, 1));
      }
      if (surf) { // tier-A landmark packs (lma-*): the alpha is the surface class (tools/blender/vnkit_lm.py SURF; lmdraw.js), not a tint
        const sc = new Uint8Array(c.count);
        for (let i = 0; i < c.count; i++) { sc[i] = Math.round(c.getComponent(i, 3) * 15); tint[i] = 0; }
        g.setAttribute("surf", new BufferAttribute(sc, 1));
      }
      g.setIndex(new BufferAttribute(s.index.array.slice(), 1));
      if (!idMat) { // (the node's scale only dequantizes positions: the normals are true already and take its turn alone)
        const turn = new Matrix4().extractRotation(o.matrixWorld);
        g.attributes.position.applyMatrix4(o.matrixWorld); g.attributes.normal.transformDirection(turn); g.attributes.tangent?.transformDirection(turn);
      }
      // (normals, tangents, colours and roughness / metalness back to the pack's own 8 bits once the node's turn is applied: the GLB
      // stores them as normalized int8 / uint8, so the colours are exact and a normal moves < 0.4 %; 27 of a vertex's 48
      // bytes less, on the CPU, where the kit stays for its next user, and on the GPU; positions stay floats, they are read)
      if (!keepNrm) { const a = g.attributes.normal.array; g.setAttribute("normal", q8(g.attributes.normal, Int8Array, 127)); free(a); }
      if (g.attributes.tangent && !keepTan) { const a = g.attributes.tangent.array; g.setAttribute("tangent", q8(g.attributes.tangent, Int8Array, 127)); free(a); }
      if (!(g.attributes.color.array instanceof Uint8Array)) { const a = g.attributes.color.array; g.setAttribute("color", q8(g.attributes.color, Uint8Array, 255)); free(a); }
      if (!isLinear(name)) toLight(g.attributes.color.array, tint);
      if (g.attributes.rm && !keepRm) { const a = g.attributes.rm.array; g.setAttribute("rm", q8(g.attributes.rm, Uint8Array, 255)); free(a); }
      g.computeBoundingBox(); g.computeBoundingSphere();
      g.name = name; g.userData = { ...o.userData }; // (the node's extras: size, min, note; a landmark's deck)
      put(g);
      collectTmpBufs(s);
      s.dispose();
      return;
    }

    // Multi-primitive or explicit glTF material mesh: merge primitives into one BufferGeometry with groups + _mats
    const s0 = prims[0].geometry, a0 = s0.attributes;
    const sharedVerts = prims.length > 1 && prims.every((pm) => {
      const a = pm.geometry.attributes;
      return a.position === a0.position && a.normal === a0.normal && a.color === a0.color
        && a.uv === a0.uv && a.tangent === a0.tangent && a._wind === a0._wind && a._rm === a0._rm;
    });
    let nv = sharedVerts ? a0.position.count : 0, ni = 0, hasUv = false, hasTan = false, hasWind = false, hasRm = false, hasLamp = false;
    for (const pm of prims) {
      const s = pm.geometry, a = s.attributes;
      if (!sharedVerts) nv += a.position.count;
      ni += s.index ? s.index.count : a.position.count;
      hasUv ||= !!a.uv; hasTan ||= !!a.tangent; hasWind ||= !!a._wind; hasRm ||= !!a._rm; hasLamp ||= !!(a._lamp || a._LAMP);
    }
    const pos = new Float32Array(nv * 3), nrm = new Int8Array(nv * 3), col = new Uint8Array(nv * 3), tint = new Uint8Array(nv);
    const sc = surf ? new Uint8Array(nv) : null;
    const uv = hasUv ? new Float32Array(nv * 2) : null, tan = hasTan ? new Int8Array(nv * 4) : null;
    const wind = hasWind ? new Float32Array(nv * 2) : null, rm = hasRm ? new Uint8Array(nv * 2) : null;
    const lamp = hasLamp ? new Float32Array(nv) : null;
    const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    const g = new BufferGeometry(), wrappedMats = [];
    let vo = 0, io = 0;
    prims.forEach((pm, mi) => {
      const s = pm.geometry, a = s.attributes, c = a.color, cnt = a.position.count;
      if (!sharedVerts || mi === 0) {
        copyAttr(a.position, pos, vo, cnt, 3);
        copyQ8(a.normal, nrm, vo, cnt, 3, 127, [0, 1, 0]);
        if (c) {
          copyQ8(c, col, vo, cnt, 3, 255, [1, 1, 1]);
          const code = !pm.material?.map && !isLinear(name);
          for (let i = 0; i < cnt; i++) {
            if (surf) { sc[vo + i] = Math.round(c.getComponent(i, 3) * 15); tint[vo + i] = 0; }
            else tint[vo + i] = Math.round(c.getComponent(i, 3) * 2);
          }
          if (code) toLight(col.subarray(3 * vo, 3 * (vo + cnt)), tint.subarray(vo, vo + cnt)); // (under a picture the vertex colour is its shade alone)
        } else {
          col.fill(255, vo * 3, (vo + cnt) * 3);
        }
        if (uv) copyAttr(a.uv, uv, vo, cnt, 2, [0, 0]);
        if (tan) copyQ8(a.tangent, tan, vo, cnt, 4, 127, [1, 0, 0, 1]);
        if (wind) copyAttr(a._wind, wind, vo, cnt, 2, [0, 0]);
        if (rm) copyQ8(a._rm, rm, vo, cnt, 2, 255, [0.8, 0]);
        if (lamp) {
          const sl = a._lamp || a._LAMP;
          if (sl) for (let i = 0; i < cnt; i++) lamp[vo + i] = Math.round(sl.getComponent(i, 0) * 4);
        }
      }
      const pIdx = s.index, ic = pIdx ? pIdx.count : cnt, baseV = sharedVerts ? 0 : vo;
      if (pIdx) for (let i = 0; i < ic; i++) idx[io + i] = pIdx.getX(i) + baseV;
      else for (let i = 0; i < ic; i++) idx[io + i] = baseV + i;
      g.addGroup(io, ic, mi);
      const pbr = kitGltfMat(pm.material);
      recordDeferred(pm.material, pbr);
      wrappedMats.push(pbr);
      if (!sharedVerts) vo += cnt;
      io += ic;
    });
    for (const pm of prims) { collectTmpBufs(pm.geometry); pm.geometry.dispose(); }
    if (!isIdentity(o.matrixWorld)) {
      const turn = new Matrix4().extractRotation(o.matrixWorld), v = new Vector3(); // (as above: no scale on normals and tangents)
      for (let i = 0; i < pos.length; i += 3) { v.set(pos[i], pos[i + 1], pos[i + 2]).applyMatrix4(o.matrixWorld); pos[i] = v.x; pos[i + 1] = v.y; pos[i + 2] = v.z; }
      for (let i = 0; i < nrm.length; i += 3) { v.set(nrm[i] / 127, nrm[i + 1] / 127, nrm[i + 2] / 127).transformDirection(turn); nrm[i] = Math.max(-127, Math.min(127, Math.round(v.x * 127))); nrm[i + 1] = Math.max(-127, Math.min(127, Math.round(v.y * 127))); nrm[i + 2] = Math.max(-127, Math.min(127, Math.round(v.z * 127))); }
      if (tan) for (let i = 0; i < tan.length; i += 4) { v.set(tan[i] / 127, tan[i + 1] / 127, tan[i + 2] / 127).transformDirection(turn); tan[i] = Math.max(-127, Math.min(127, Math.round(v.x * 127))); tan[i + 1] = Math.max(-127, Math.min(127, Math.round(v.y * 127))); tan[i + 2] = Math.max(-127, Math.min(127, Math.round(v.z * 127))); }
    }
    g.setAttribute("position", new BufferAttribute(pos, 3));
    g.setAttribute("normal", new BufferAttribute(nrm, 3, true));
    g.setAttribute("color", new BufferAttribute(col, 3, true));
    g.setAttribute("tint", new BufferAttribute(tint, 1));
    if (sc) g.setAttribute("surf", new BufferAttribute(sc, 1));
    if (uv) g.setAttribute("uv", new BufferAttribute(uv, 2));
    if (tan) g.setAttribute("tangent", new BufferAttribute(tan, 4, true));
    if (wind) g.setAttribute("wind", new BufferAttribute(wind, 2));
    if (rm) g.setAttribute("rm", new BufferAttribute(rm, 2, true));
    if (lamp) g.setAttribute("lamp", new BufferAttribute(lamp, 1));
    g.setIndex(new BufferAttribute(idx, 1));
    g.computeBoundingBox(); g.computeBoundingSphere();
    g.name = name; g.userData = { ...o.userData, _mats: wrappedMats };
    put(g);
  };
  visit(gltf.scene);
  const binBody = gltf.parser?.extensions?.KHR_binary_glTF?.body;
  if (binBody instanceof ArrayBuffer && binBody !== buf) tmpBufs.add(binBody);
  gltf.parser?.cache?.removeAll?.();
  gltf.parser?.associations?.clear?.();
  const outBufs = new Set();
  for (const g of out.values()) {
    const ib = g.index?.array?.buffer;
    if (ib instanceof ArrayBuffer) outBufs.add(ib);
    for (const a of Object.values(g.attributes || {})) {
      const ab = a?.array?.buffer;
      if (ab instanceof ArrayBuffer) outBufs.add(ab);
    }
  }
  for (const ab of tmpBufs) if (!outBufs.has(ab)) free(ab);
  return out;
}

/** Load one pack (cached); resolves to its Map, or an empty Map when it is missing or broken (logged once). Only the
 * pack's base level comes (LOD0): coarser levels are fetched per level when an
 * instance first needs one (needLevel), never all up front.
 * @param {string} pack
 * @param {{priority?: number}} [opts]
 */
/** What is not in the first view waits for this: the country beyond a city's streets, its animals, the finer vehicles (mode.js: until
 *  the player who comes down out of the map stands on the street; owner's limit of 80 MB until then). */
let first = null;
export const holdLate = (p) => { const q = (first = p.then(() => { if (first === q) first = null; })); };
export const waiting = () => first;
export const later = (pack) => (first ? first.then(() => loadPack(pack)) : loadPack(pack));
export function loadPack(pack, opts = undefined) {
  if (!packs.has(pack)) {
    const isLm = pack.startsWith("lma-");
    const prio = typeof opts?.priority === "number" ? opts.priority : (isLm ? 2 : 3);
    const epoch = isLm ? currentPackEpoch() : 0;
    let none = false; // (the kit has no such pack: no use to ask again)
    packs.set(pack, (async () => {
      const k = await manifest(), p = k?.packs?.[pack];
      if (!p) { if (k) none = true; throw new Error(`no pack "${pack}" in kit.json`); }
      const man = await lodTable();
      const mine = Object.entries(man?.assets || {}).filter(([, e]) => e.pack === pack && e.kind === "kit");
      for (const [n, e] of mine) if (!lods.has(n)) lods.set(n, { ...e, lods: e.lods.filter((l) => l.level === 0 || ready.has(`${n}@${l.level}`)) });
      return withPackSlot(async () => {
        const r = await get(p.file);
        const raw = opts?.onBytes ? await readAll(r, opts.onBytes) : await r.arrayBuffer();
        const buf = await gunzip(raw);
        free(raw);
        if (!buf) throw new Error("no DecompressionStream");
        const m = await parsePack(buf, isLm);
        free(buf);
        for (const [n, g] of m) ready.set(n, clearStem(n, byHand(n, g)));
        tries.delete(pack); return m;
      }, prio, epoch);
    })().catch((e) => { console.warn("game assets:", e.message); if (!none) forget(packs, pack, e, () => loadPack(pack).then((m) => { if (m.size) told(pack); })); return new Map(); }));
  }
  return packs.get(pack);
}

const GLOW = { flood: 5, windows: 6, none: 7 }; // (codes of the vertex attribute `lamp`, kitPatch: 1 to 4 are a vehicle's lamps)
/** The night light of a model that is no landmark (those: lmdraw.js): lit from below, its dark glass, or none at all. */
export function nightLit(g, night) {
  const n = g.attributes.position.count, was = g.attributes.lamp?.array, a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = was?.[i] > 0 && was[i] < 4.5 ? was[i] : GLOW[night] || 0;
  g.setAttribute("lamp", new BufferAttribute(a, 1));
}
/** A moving model's windows at night, one by one: lit(z) or dark. (The seeded half goes by where a copy stands: on a train it would flicker.) A geometry of its own, the arrays shared. */
export function steadyWindows(g, lit) {
  const { tint, position: p, color: c } = g.attributes, q = new BufferGeometry(), a = new Float32Array(p.count); if (!c) return g;
  for (let i = 0; i < p.count; i++) { const r = c.getX(i), b = c.getZ(i); if (!tint?.getX(i) && b > r * 1.5 + 0.002 && 0.3 * r + 0.59 * c.getY(i) + 0.11 * b < 0.16) a[i] = lit(p.getZ(i)) ? GLOW.windows : GLOW.none; }
  q.setIndex(g.index); for (const k in g.attributes) q.setAttribute(k, g.attributes[k]); q.setAttribute("lamp", new BufferAttribute(a, 1)); return q;
}
/** The colour [r, g, b] over one copy of a model whose copies differ (kit.json vary, %, set by hand), by the copy's own seed; null when they do not. */
export function varied(name, seed, v = kitNow?.assets?.[name.split("@")[0]]?.vary) {
  if (!v) return null;
  const h = (k) => { const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return (2 * (x - Math.floor(x)) - 1) * v / 100; };
  const l = 1 + h(1), w = 0.4 * h(2); // (lighter or darker, and a little warmer or cooler)
  return [l * (1 + w), l, l * (1 - w)];
}
/** A copy's seed from where it stands (m): the same however often the scene is laid again. */
export const seedAt = (x, z) => (Math.round(x * 20) + Math.round(z * 20) * 7919) % 1e6;
/** Each instance of a still kit mesh in its own colour, once its matrices are set (nothing when the model's copies are alike). */
export function varyCopies(im, name) {
  if (!varied(name, 0)) return;
  const at = im.instanceMatrix.array, c = new Color();
  for (let i = 0; i < im.count; i++) im.setColorAt(i, c.setRGB(...varied(name, seedAt(at[i * 16 + 12], at[i * 16 + 14]))));
}
/** The same colour in one number, for the batches' texture (kitPatch). */
export const packed = (c) => c.reduce((s, x, i) => s + Math.min(255, Math.round(x * 128)) * 256 ** i, 0);

/** A model as set by hand in the asset manager (kit.json k: its size, tone: a colour over its own; pipeline/edits.py). */
function byHand(name, g) {
  const { k, tone, night, landmark } = kitNow?.assets?.[name] || {}, c = g.attributes.color;
  if (night && !landmark && !name.startsWith("lma_")) nightLit(g, night);
  if (k) { g.scale(k, k, k); if (g.boundingSphere) g.computeBoundingSphere(); }
  if (tone && c) { const q = reflectance(tone); for (let i = 0; i < c.count; i++) for (let j = 0; j < 3; j++) c.setComponent(i, j, c.getComponent(i, j) * q[j]); }
  return g;
}

const full = new Map(); // name → its whole lod.json entry (every level; kit assets), once lod.json is in
/** lod.json (promise; null when kit.json names none or it cannot be read); fills lodFull's table. */
export async function lodTable() {
  const k = await manifest();
  return k?.lod ? (lodMan ??= get(k.lod).then((r) => r.json()).catch(() => null).then((m) => {
    if (!m) lodMan = null;
    for (const [n, e] of Object.entries(m?.assets || {})) if (e.kind === "kit") full.set(n, e);
    return m;
  })) : null;
}
const levelP = new Map(); // level file → promise (fetched once)
const onLevel = new Set();
const told = (again) => { for (const f of onLevel) f(again); };
/** fn() after each level file lands, and fn(what) when a pack that failed is in after all or a level file that failed may be asked for again (world.js re-buckets its instances); returns the unsubscribe. */
export function onLevels(fn) { onLevel.add(fn); return () => onLevel.delete(fn); }
/** Whether `name`'s level lv is in; if not, starts fetching the one file that holds it (that pack's level lv, every
 * asset of the pack at once) and returns false. Levels the asset does not have count as in. */
export function needLevel(name, lv, prio = 0) {
  if (!lv) { if (ready.has(name)) return true; const p = packOf(name); if (p) loadPack(p, prio ? { priority: prio } : undefined).then(() => { if (ready.has(name)) told(); }); return !p; } // (LOD0: the pack itself; one that failed is not told: who hears it asks at once again, and without a pause between the page stood still for good)
  if (ready.has(`${name}@${lv}`)) return true;
  const e = full.get(name), l = e?.lods.find((x) => x.level === lv);
  if (!l) return true;
  if (!levelP.has(l.file)) levelP.set(l.file, loadLevel(e.pack, l.file, lv, prio).then(() => { tries.delete(l.file); told(); }).catch((x) => { console.warn("game assets: LOD", l.file, x.message); forget(levelP, l.file, x); }));
  return false;
}
/** Settles when `name`'s level lv has been fetched (or failed); needLevel starts it. */
export const levelDone = (name, lv) => levelP.get(full.get(name)?.lods.find((x) => x.level === lv)?.file) || Promise.resolve();
/** Every level of these models is asked for: null once all of them are in, else what settles when those that lack came (or did not). */
export const levelsIn = (names) => { const miss = names.flatMap((n) => levelsOf(n).filter((l) => l && !needLevel(n, l)).map((l) => levelDone(n, l))); return miss.length ? Promise.all(miss) : null; };
/** Every level fetch started so far, settled (tests, the payload count). */
export const levelsIdle = async () => { let n; do { n = levelP.size; await Promise.all(levelP.values()); } while (levelP.size !== n); };
/** The connected piece a vertex belongs to, as one of its vertices (corners at one place count as one; key: what else must agree). */
function pieces(g, key = () => "") {
  const p = g.attributes.position, ix = g.index.array, n = p.count, par = new Int32Array(n), at = new Map();
  const of = (x) => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
  for (let i = 0; i < n; i++) { const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)},${key(i)}`; par[i] = at.get(k) ?? i; if (par[i] === i) at.set(k, i); }
  for (let i = 0; i + 2 < ix.length; i += 3) { par[of(ix[i + 1])] = of(ix[i]); par[of(ix[i + 2])] = of(ix[i]); }
  return of;
}
/** A stand's flat dark plates, one at each trunk's foot, go: on a slope they stood out of the grass, and the ground paints its own floor. */
function noPlates(g) {
  const p = g.attributes.position, ix = g.index.array, of = pieces(g), hi = new Float32Array(p.count), out = [];
  if (g.groups.length > 1) return g;
  for (let i = 0; i < p.count; i++) hi[of(i)] = Math.max(hi[of(i)], p.getY(i));
  for (let i = 0; i + 2 < ix.length; i += 3) if (hi[of(ix[i])] > 0.05) out.push(ix[i], ix[i + 1], ix[i + 2]);
  g.setIndex(new BufferAttribute(new ix.constructor(out), 1)); if (g.groups.length) { const m = g.groups[0].materialIndex; g.clearGroups(); g.addGroup(0, out.length, m); }
  return g;
}
const STAND = /^(forest_|plantation_|bamboo_grove|rubber_tree_row)/, PLANTED = /^(tree_|palm_|bamboo_|forest_|plantation_|rubber_tree)/;
const raised = new Map(); // tree → the two heights of raise(), the same for all its levels
/** Where a limb stands out from the stem under c, the stem is drawn longer and the crown closer by as much: the tree's height stays. */
function raise(name, g, c, wood) {
  const p = g.attributes.position, n = p.count;
  if (!raised.has(name)) {
    const top = g.boundingBox.max.y; let reach = c;
    for (let i = 0; i < n; i++) { const y = p.getY(i); if (wood(i) && y > 1.5 && y < reach && Math.hypot(p.getX(i), p.getZ(i)) > 1.2) reach = y; }
    const from = 0.6 * reach; raised.set(name, reach < c ? [from, from + ((c - reach) * (top - from)) / (top - reach), top] : null);
  }
  const r = raised.get(name);
  if (r) for (let i = 0; i < n; i++) { const y = p.getY(i), [a, b, t] = r; if (y > 0 && y < t) p.setY(i, y < a ? (y * b) / a : b + ((y - a) * (t - b)) / (t - a)); }
}
/** What a street's tree keeps clear, CLEAR m (at its smallest scale, 0.85; of a small tree the lower 55 %): no limb hangs lower beside
 *  its stem (raise), and the leaves that do are cut, and a buttress wider than one walks round: people, a truck and the camera pass. A piece goes
 *  whole or not at all, and no limb goes: cut in part, or cut though it carried others, it left stumps, spikes and boughs in the air. */
const freeOf = (top) => Math.min(CLEAR / 0.85, 0.55 * top); // (m in the model)
/** How many times taller a street's tree, sy times its model's height, grows by a main road, so that its lowest bough hangs CLEAR_MAIN over it: its crown is as wide as before.
 *  A fifth over its model at the most: a shrub of a tree (under 7 m) cannot arch over a road (slimBy). */
export function tallerBy(name, sy) { const h = /^tree_/.test(name || "") && kitInfo(name.split("@")[0])?.size?.[1]; return h ? Math.max(1, Math.min(1.2 / Math.min(1, sy), CLEAR_MAIN / (freeOf(h) * sy))) : 1; }
/** How many times narrower a tree stands by a main road, `edge` m from its trunk, whose boughs hang too low to arch over it (a small species, a young tree under the wires): its crown ends over the kerb.
 *  f: its treeForm, s and sy: how many times its model it is wide and tall. */
export function slimBy(name, f, s, sy, edge) { const k = /^tree_/.test(name || "") && kitInfo(name.split("@")[0]); if (!k || freeOf(k.size[1]) * sy >= CLEAR_MAIN - 0.05) return 1; let R = 0; for (let a = 0; a < 6.28; a += 0.4) R = Math.max(R, crownAt(f, k, a)); return Math.min(1, (edge + 0.2) / (R * s)); }
export function clearStem(name, g) {
  if (STAND.test(name) && g.index && !g.userData?.impostor) noPlates(g);
  if (PLANTED.test(name) && g.index && !g.userData?.impostor) { // the foot goes on into the earth: on a slope it hung over its lower side
    if (!g.boundingBox) g.computeBoundingBox(); // (its size stays the tree's own)
    const p = g.attributes.position, w = g.attributes.wind, deep = STAND.test(name) ? 1.5 : 0.5;
    for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.03 && (!w || w.getY(i) < 0.01)) p.setY(i, -deep);
  }
  if (!/^tree_/.test(name) || g.userData?.impostor || !g.index) return g;
  if (!g.boundingBox) g.computeBoundingBox();
  const p = g.attributes.position, ix = g.index.array, out = [], c = freeOf(g.boundingBox.max.y), groups = g.groups.length ? g.groups : [{ start: 0, count: ix.length }], to = [];
  const w = g.attributes.wind, wood = (i) => !w || w.getY(i) < 0.01, of = pieces(g, wood), hangs = new Uint8Array(p.count), high = new Uint8Array(p.count), foot = new Uint8Array(p.count);
  raise(name, g, c, wood);
  for (let i = 0; i < p.count; i++) if (wood(i)) { const y = p.getY(i); if (y > c) high[of(i)] = 1; if (y < 0.3 && Math.hypot(p.getX(i), p.getZ(i)) > 1.6) foot[of(i)] = 1; }
  for (let i = 0; i < p.count; i++) if (foot[i] && !high[i]) hangs[i] = 1;
  for (let i = 0; i + 2 < ix.length; i += 3) {
    const v = [ix[i], ix[i + 1], ix[i + 2]], low = Math.min(...v.map((k) => p.getY(k)));
    if (!wood(v[0]) && low < c && Math.max(...v.map((k) => Math.hypot(p.getX(k), p.getZ(k)))) >= 0.6 + 0.2 * low) hangs[of(v[0])] = 1;
  }
  for (const q of groups) {
    const start = out.length;
    for (let i = q.start; i + 2 < q.start + q.count; i += 3) if (!hangs[of(ix[i])]) out.push(ix[i], ix[i + 1], ix[i + 2]);
    to.push([start, out.length - start, q.materialIndex]);
  }
  if (g.groups.length) { g.clearGroups(); for (const [s, n, m] of to) g.addGroup(s, n, m); }
  g.setIndex(new BufferAttribute(new ix.constructor(out), 1));
  return g;
}
/** A far tree is two pictures that stand crossed: from high above, two thin lines. A third lies in its crown, cut from the crown's
 *  part of the same picture; from the ground it is seen edge-on, that is not at all. */
export function topCard(name, g) {
  if (!/^tree_/.test(name) || !g.userData?.impostor || g.index?.count !== 12) return g;
  const P = g.attributes.position, U = g.attributes.uv, V = [0, 1, 2, 3].map((i) => ({ i, y: P.getY(i), h: Math.hypot(P.getX(i), P.getZ(i)), u: U.getX(i), v: U.getY(i) }));
  const hi = Math.max(...V.map((q) => q.y)), lo = Math.min(...V.map((q) => q.y)), top = V.filter((q) => q.y > (hi + lo) / 2), low = V.find((q) => q.y < (hi + lo) / 2);
  if (top.length !== 2 || !low) return g;
  const R = Math.max(top[0].h, top[1].h), deep = Math.min(2 * R, 0.75 * (hi - lo)), v1 = top[0].v, v0 = v1 + ((low.v - v1) * deep) / (hi - lo), y = hi - deep / 2;
  const at = { position: [[-R, y, -R], [R, y, -R], [R, y, R], [-R, y, R]], normal: Array(4).fill([0, 1, 0]), uv: [[top[0].u, v1], [top[1].u, v1], [top[1].u, v0], [top[0].u, v0]] };
  for (const k in g.attributes) {
    const a = g.attributes[k], n = a.itemSize, b = new BufferAttribute(new a.array.constructor(12 * n), n, a.normalized);
    for (let i = 0; i < 12; i++) for (let c = 0; c < n; c++) b.setComponent(i, c, i < 8 ? a.getComponent(i, c) : at[k] ? at[k][i - 8][c] : a.getComponent(top[0].i, c));
    g.setAttribute(k, b);
  }
  g.setIndex([...g.index.array, 8, 10, 9, 8, 11, 10]);
  if (g.groups.length) { const m = g.groups[0].materialIndex; g.clearGroups(); g.addGroup(0, 18, m); }
  return g;
}
/** The levels an asset has (lod.json), loaded or not: [0, 1, 2, 3] or fewer. */
export const levelsOf = (name) => full.get(name)?.lods.map((l) => l.level) || [0];

async function loadLevel(pack, f, lv, prio = 0) {
  const isLm = pack.startsWith("lma-"), epoch = isLm ? currentPackEpoch() : 0;
  return withPackSlot(async () => {
    const r = await get(f);
    const raw = await r.arrayBuffer();
    const buf = await gunzip(raw);
    free(raw);
    if (!buf) throw new Error("no DecompressionStream");
    const m = await parsePack(buf, isLm);
    free(buf);
    for (const [n, g] of m) {
      ready.set(`${n}@${lv}`, topCard(n, clearStem(n, byHand(n, g))));
      const e = full.get(n);
      if (e) lods.set(n, { ...e, lods: e.lods.filter((l) => l.level === 0 || ready.has(`${n}@${l.level}`)) });
    }
  }, prio || (isLm ? 2 : 3), epoch);
}

/** An asset's LOD entry ({radius, lods: [{level, screen, tris, …}]}, look/lod.js reads it) cut to the levels loaded so
 * far, or null (one level only). getAsset(`${name}@${level}`) gives a coarser level. */
export const lodEntry = (name) => { const e = lods.get(name); return e && e.lods.length > 1 ? e : null; };
/** The whole entry (every level the asset has, loaded or not), or null: the bands an instance should use. */
export const lodFull = (name) => { const e = full.get(name); return e && e.lods.length > 1 ? e : null; };

/** Load several packs at once (never rejects); resolves to the number of assets available. */
export async function loadKit(list, onPart = null) {
  let i = 0, got = 0;
  const k = onPart && await manifest(), all = list.reduce((n, p) => n + (k?.packs?.[p]?.bytes || 0), 0) || 1;
  await Promise.all(Array.from({ length: Math.min(2, list.length) }, async () => {
    while (i < list.length) {
      const p = list[i++], size = k?.packs?.[p]?.bytes || 0; let had = 0; // (the bytes as they come; a pack that was in already, or a compressed answer that counts otherwise: its size once it is in)
      await loadPack(p, onPart && { onBytes(n) { n = Math.min(n, size - had); had += n; got += n; onPart(got / all); } });
      got += size - had; onPart?.(got / all);
    }
  }));
  return assetNames().length;
}

/** The paint patch for a vertex shader: tinted parts × the instance paints (paintA/paintB attributes, as world.js
 * instanced() adds them), plus per-vertex PBR roughness/metalness (attribute rm, defaulting to 0.8/0.0 when absent).
 * Chain it into another onBeforeCompile (e.g. world.js holed()) when needed. */
export const RMU = { uHasRm: { value: 0 } };
export const LAMPU = { uHasLamp: { value: 0 }, uLamps: KIT_NIGHT.uDrive, uPoliceBeacon: { value: 0 } };
const emptyBatch = new DataTexture(new Float32Array(16), 4, 1, RGBAFormat, FloatType);
emptyBatch.magFilter = emptyBatch.minFilter = NearestFilter; emptyBatch.generateMipmaps = false; emptyBatch.needsUpdate = true;
export const BATCHU = { uBatchData: { value: emptyBatch } };
export function batchTexture(cap = 16) {
  const h = Math.max(1, Math.ceil(cap / 1024));
  const data = new Float32Array(4096 * h * 4);
  const tex = new DataTexture(data, 4096, h, RGBAFormat, FloatType);
  tex.magFilter = tex.minFilter = NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  return { tex, data, cap: h * 1024 };
}
/** Sends the values that differ from mesh to mesh on one shared material (u: uniform's name → {value}, numbers) for this very mesh: call it last in the material's onBeforeRender. three.js sends a
 * built-in material's values only when another material or program was drawn before it, so a whole run of meshes had those of its first: every rim in view turned from metal to white plastic
 * and back whenever another car came to the front. */
export function perMesh(r, m, u) {
  const p = r.properties?.get?.(m)?.currentProgram; if (!p) return; // (its first draw; or no WebGL renderer)
  if (r.state.useProgram(p.program)) return void r.state.useProgram(null); // (something else was at work: three sends everything)
  const U = p.getUniforms(), gl = r.getContext(); for (const k in u) U.setValue(gl, k, u[k].value);
}
const RM_LAMP = { ...RMU, uHasLamp: LAMPU.uHasLamp, uPoliceBeacon: LAMPU.uPoliceBeacon };
const rmBound = new WeakSet();
export function rmBind(m) {
  if (!m || rmBound.has(m)) return m;
  rmBound.add(m);
  const prev = m.onBeforeRender;
  m.onBeforeRender = function (r, sc, c, g, o, grp) {
    RMU.uHasRm.value = g?.attributes?.rm ? 1 : 0;
    LAMPU.uHasLamp.value = g?.attributes?.lamp ? 1 : 0;
    LAMPU.uPoliceBeacon.value = o?.userData?.policeBeacon ?? 0;
    const bt = o?.userData?.batchData ?? o?.userData?.uBatchData;
    if (bt) BATCHU.uBatchData.value = bt;
    prev?.call(this, r, sc, c, g, o, grp); perMesh(r, this, RM_LAMP);
  };
  return m;
}
export function kitPatch(s) {
  Object.assign(s.uniforms, LODU, RMU);
  s.uniforms.uHasLamp ??= LAMPU.uHasLamp;
  s.uniforms.uPoliceBeacon ??= LAMPU.uPoliceBeacon;
  s.uniforms.uLamps ??= KIT_NIGHT.uLamps;
  s.uniforms.uBatchData ??= BATCHU.uBatchData;
  const vDecl = [
    !s.vertexShader.includes("attribute float tint;") && "attribute float tint;",
    !s.vertexShader.includes("attribute vec2 rm;") && "attribute vec2 rm;",
    !s.vertexShader.includes("attribute float lamp;") && "attribute float lamp;",
    !s.vertexShader.includes("varying vec2 vRm;") && "varying vec2 vRm;",
    !s.vertexShader.includes("varying float vLamp;") && "varying float vLamp;",
    !s.vertexShader.includes("varying float vLampSide;") && "varying float vLampSide;",
    !s.vertexShader.includes("uniform float uHasRm;") && "uniform float uHasRm;",
    !s.vertexShader.includes("uniform float uHasLamp;") && "uniform float uHasLamp;",
    !s.vertexShader.includes("attribute vec3 paintA;") && "#ifdef USE_INSTANCING\nattribute vec3 paintA;\nattribute vec3 paintB;\n#endif",
  ].filter(Boolean).join("\n");
  s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\n${vDecl ? vDecl + "\n" : ""}` + LOD_V)
    .replace("#include <color_vertex>", `#include <color_vertex>
vRm = uHasRm > 0.5 ? rm : vec2(0.8, 0.0);
vLamp = uHasLamp > 0.5 || lamp > 4.5 ? lamp : 0.0;
vLampSide = lamp > 4.5 ? position.y : position.x;
#ifdef USE_BATCHING
{ int bIdx = int(getIndirectIndex(gl_DrawID));
  ivec2 bUv = ivec2((bIdx & 1023) * 4, bIdx >> 10);
  vec3 bPA = texelFetch(uBatchData, bUv, 0).rgb;
  vec4 bPB = texelFetch(uBatchData, bUv + ivec2(1, 0), 0);
  vColor.rgb *= tint < 0.5 ? vec3(1.0) : tint < 1.5 ? bPA : bPB.rgb;
  if (bPB.a > 1.5) vColor.rgb *= vec3(mod(bPB.a, 256.0), mod(floor(bPB.a / 256.0), 256.0), floor(bPB.a / 65536.0)) / 128.0; }
#elif defined(USE_INSTANCING)
vColor.rgb *= tint < 0.5 ? vec3(1.0) : tint < 1.5 ? paintA : paintB;
#endif`)
    .replace("#include <project_vertex>", "#include <project_vertex>\n" + LOD_V2);
  const fDecl = [
    !s.fragmentShader.includes("varying vec2 vRm;") && "varying vec2 vRm;",
    !s.fragmentShader.includes("varying float vLamp;") && "varying float vLamp;",
    !s.fragmentShader.includes("varying float vLampSide;") && "varying float vLampSide;",
    !s.fragmentShader.includes("uniform float uLamps;") && "uniform float uLamps;",
    !s.fragmentShader.includes("uniform float uPoliceBeacon;") && "uniform float uPoliceBeacon;",
  ].filter(Boolean).join("\n");
  s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>${fDecl ? "\n" + fDecl : ""}`)
    .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>
#ifdef STANDARD
#ifndef USE_ROUGHNESSMAP
roughnessFactor = clamp(vRm.x, 0.14, 1.0);
#endif
#ifndef USE_METALNESSMAP
metalnessFactor = clamp(vRm.y, 0.0, 1.0);
#endif
#endif`)
    .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
if (vLamp > 6.5) totalEmissiveRadiance = vec3(0.0);
else if (vLamp > 5.5) {
#ifdef USE_COLOR
  totalEmissiveRadiance = vec3(1.0, 0.72, 0.42) * 0.6 * uLamps * step(dot(vColor.rgb, vec3(0.3, 0.59, 0.11)), 0.16) * step(vColor.r * 1.5 + 0.002, vColor.b); // (every pane, in linear light: the kit's glass has 0.023 and 0.061; else a seeded half: kitGltfMat)
#endif
} else if (vLamp > 4.5) totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.80, 0.55) * 0.35 * uLamps * exp(-0.12 * max(0.0, vLampSide));
else if (vLamp > 0.5) {
  vec3 kLc = vLamp < 1.5 ? vec3(3.0, 2.6, 1.8) * uLamps
    : vLamp < 2.5 ? vec3(2.2, 0.15, 0.10) * uLamps
    : vLamp < 3.5 ? vec3(2.4, 1.30, 0.12) * uLamps
    : (vLampSide < 0.0
      ? vec3(3.2, 0.12, 0.10) * max(0.0, uPoliceBeacon)
      : vec3(0.12, 0.45, 3.4) * max(0.0, -uPoliceBeacon));
  totalEmissiveRadiance += kLc;
}`);
  lodFrag(s);
}
/** The LOD crossfade alone (for a material without the kit's paints, e.g. world.js's building tiles). */
export function lodPatch(s, perPixel = false) {
  Object.assign(s.uniforms, LODU);
  if (perPixel) { // (building tiles: a wall's corners lie far apart, and the near house and its far box have different ones: a fade worked out at the corners left holes one saw the sky through)
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 lodF;\nflat varying vec4 vLodB;\nvarying vec3 vLodP;").replace("#include <project_vertex>", `#include <project_vertex>
vLodB = abs(lodF);
#ifdef USE_INSTANCING
vLodP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
vLodP = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nflat varying vec4 vLodB;\nvarying vec3 vLodP;\nuniform float uLodRest;").replace("void main() {", "void main() {\nfloat vLodT; { vec4 lf = vLodB; float d = distance(cameraPosition, vLodP);\n" + LOD_T + "}\n" + LOD_F);
    return;
  }
  s.uniforms.uBatchData ??= BATCHU.uBatchData;
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n" + LOD_V).replace("#include <project_vertex>", "#include <project_vertex>\n" + LOD_V2);
  lodFrag(s);
}
function lodFrag(s) { s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vLodT;").replace("void main() {", "void main() {\n" + LOD_F); }
// LOD crossfade (look/lod.js lodFade): attribute lodF = [in0, in1, out0, out1] metres from the camera to the model's
// origin (per instance, or per vertex on a single mesh); a level fades in over in0..in1 and out over out0..out1 by a
// 4×4 ordered dither, the next level the exact complement (no popping, no blending). An end below 1.5 m = no fade
// there (a missing attribute reads 0 or 1). Negative values: the distance is each vertex's own (large meshes such as
// world.js's building tiles, whose origin is far from their nearest parts). The dither is only the fade: once the camera
// rests (lodRest), uLodRest takes every partial fade to whole over 0.4 s (each instance to the level of its band's
// middle, the other level the exact complement), so nothing stands dithered at rest.
const LOD_V = `#ifndef USE_BATCHING
attribute vec4 lodF;
#else
uniform highp sampler2D uBatchData;
#endif
varying float vLodT;
uniform float uLodRest;`;
export const LODU = { uLodRest: { value: 0 } };
const camAt = new Float64Array(7);
let restAt = 0;
/** Once a frame (world.js draw): the crossfade settles while the camera stands still, and comes back as it moves. */
export function lodRest(cam, now = performance.now()) {
  const p = cam.position, q = cam.quaternion, v = [p.x, p.y, p.z, q.x, q.y, q.z, q.w], dt = Math.min(0.1, (now - restAt) / 1000) || 0;
  const moved = v.some((x, i) => Math.abs(x - camAt[i]) > 1e-4);
  camAt.set(v); restAt = now;
  LODU.uLodRest.value = Math.max(0, Math.min(1, LODU.uLodRest.value + (moved ? -dt : dt) / 0.4));
}
const LOD_T = `float fi = lf.y > 1.5 ? clamp((d - lf.x) / (lf.y - lf.x), 0.0, 1.0) : 1.0;
  float fo = lf.w > 1.5 ? clamp((d - lf.z) / (lf.w - lf.z), 0.0, 1.0) : 0.0;
  fi = mix(fi, step(0.5, fi), uLodRest); fo = mix(fo, step(0.5, fo), uLodRest);
  vLodT = fo > 0.0 ? -fo : fi; `;
const LOD_V2 = `{
#ifdef USE_BATCHING
  int bIdx = int(getIndirectIndex(gl_DrawID));
  vec4 lfSrc = texelFetch(uBatchData, ivec2((bIdx & 1023) * 4 + 2, bIdx >> 10), 0);
  bool pv = lfSrc.y < -1.5 || lfSrc.w < -1.5; vec4 lf = abs(lfSrc);
  vec3 lo = (modelMatrix * batchingMatrix * vec4(pv ? transformed : vec3(0.0), 1.0)).xyz;
#else
  bool pv = lodF.y < -1.5 || lodF.w < -1.5; vec4 lf = abs(lodF); // (negative: by each vertex's own distance)
#ifdef USE_INSTANCING
  vec3 lo = (modelMatrix * instanceMatrix * vec4(pv ? transformed : vec3(0.0), 1.0)).xyz;
#else
  vec3 lo = (modelMatrix * vec4(pv ? transformed : vec3(0.0), 1.0)).xyz;
#endif
#endif
  float d = distance(cameraPosition, lo);
${LOD_T}}`;
const LOD_F = `{ vec2 lp = mod(floor(gl_FragCoord.xy), 4.0);
  float g = ((mod(lp.x + lp.y * 2.0, 4.0) * 4.0 + mod(lp.y, 2.0) * 2.0 + mod(lp.x, 2.0)) + 0.5) / 16.0;
  if (vLodT < 0.0 ? -vLodT >= 1.0 - g : vLodT < 1.0 - g) discard; }`;

/** The shared material (one per opts, e.g. {flatShading: true}): vertex colours (baked AO kept) with kitPatch. */
export function kitMaterial(o = {}) {
  const key = JSON.stringify(o);
  if (mats.has(key)) return mats.get(key);
  const m = new MeshLambertMaterial({ vertexColors: true, ...o });
  m.onBeforeCompile = kitPatch;
  m.customProgramCacheKey = () => "kit";
  m.userData.gm = { ...m.userData?.gm, kit: {}, rm: RMU, lamp: LAMPU, lod: LODU, batch: BATCHU }; // (the WebGPU path rebuilds it with the paints: gpu.js)
  m.userData.pbr = { roughness: 0.8, metalness: 0.0 };
  rmBind(m);
  preserveGm(m);
  track(m);
  mats.set(key, m);
  return m;
}

// --- plants (stream real3): wind and leaf cards ---------------------------------------------------------------------
/** The wind every plant sways in: the game loop advances uWindTime (s) once a frame (world.js draw); uWindStrength 0
 * calm … 1 a fresh breeze … 2 a gale, uWindDir where it blows to (scene x, z), street: m/s among the houses. The live
 * weather sets them all (world/cloth.js setWind, blow). */
export const WIND = { uWindTime: { value: 0 }, uWindStrength: { value: 1 }, uWindDir: { value: new Vector2(0.8, 0.6) }, street: 1.5 };
const _fol1 = (r, g, b) => { const t = new DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, RGBAFormat); t.needsUpdate = true; return t; };
const _bark1 = (r, g, b) => {
  const buf = new Uint8Array(16);
  for (let i = 0; i < 4; i++) { buf[i * 4] = r; buf[i * 4 + 1] = g; buf[i * 4 + 2] = b; buf[i * 4 + 3] = 255; }
  const t = new DataArrayTexture(buf, 1, 1, 4); t.needsUpdate = true; return t;
};
export const BARK_KINDS = ["smooth", "fissured", "palm", "bamboo"];
const FOL_DUMMIES = {
  uFolNrm: _fol1(128, 128, 255),
  uFolOrm: _fol1(255, 132, 0),
  uBarkAlb: _bark1(225, 225, 225),
  uBarkNrm: _bark1(128, 128, 255),
  uBarkOrm: _bark1(240, 200, 0),
};
export const FOL_PBR = {
  uFolNrm: { value: FOL_DUMMIES.uFolNrm },
  uFolOrm: { value: FOL_DUMMIES.uFolOrm },
  uFolPbrOn: { value: 0 },
  uBarkAlb: { value: FOL_DUMMIES.uBarkAlb },
  uBarkNrm: { value: FOL_DUMMIES.uBarkNrm },
  uBarkOrm: { value: FOL_DUMMIES.uBarkOrm },
  uBarkOn: { value: 0 },
};
// per vertex `wind` (GLB _WIND, tools/blender/vnkit_lib.py): x = bend (follows the sway, ×0.6 m at strength 1; 0 at the
// ground), y = flutter (leaf-card tips); the phase from the instance's position, so no two trees move as one
/** The plants that differ from copy to copy (world/treeform.js): one tree a model, never a stand of several. */
const TREE = /^(tree|palm)_/;
// ponytail: WebGL only, as LIME: the WebGPU trial (gpu.js) draws every copy alike
const TREE_V = `#ifdef KIT_TREE
vec2 treeQ = vec2(0.0); // (its own place in its tile or scene; at the very origin, a felled tree's own mesh: as it is)
vCut = vec4(-1.0, -1.0, -1.0, step(0.01, wind.y)); // (not pruned: left unset, a felled tree's leaves had backs of sawn wood)
#ifdef USE_BATCHING
treeQ = batchingMatrix[3].xz;
#elif defined(USE_INSTANCING)
treeQ = instanceMatrix[3].xz;
#endif
if (treeQ != vec2(0.0)) { transformed = treeShape(transformed, treeQ);
#if defined(USE_INSTANCING) && !defined(USE_BATCHING)
vCut = vec4(treeCut(transformed, paintB), step(0.01, wind.y)); // (pruned round the wires: a tree has no second paint, its place carries the cut)
#endif
#ifdef USE_COLOR
if (wind.y > 0.01) vColor.rgb *= treeLeaf(treeQ);
#endif
}
#endif
`;
const WIND_V = `{ mat4 wm = modelMatrix;
#ifdef USE_BATCHING
  wm = wm * batchingMatrix;
#elif defined(USE_INSTANCING)
  wm = wm * instanceMatrix;
#endif
  float ph = dot(wm[3].xz, vec2(0.37, 0.23)), wt = uWindTime, ws = uWindStrength;
  vec3 wd = normalize((vec4(uWindDir.x, 0.0, uWindDir.y, 0.0) * wm).xyz + 1e-5);
  transformed += wd * wind.x * 0.6 * ws * (0.55 + 0.35 * sin(wt * 0.9 + ph) + 0.15 * sin(wt * 2.1 + ph * 1.7));
  transformed += vec3(0.4, 1.0, 0.3) * wind.y * 0.07 * ws * sin(wt * 5.3 + ph * 3.0 + dot(position, vec3(2.1, 1.3, 1.7))); }`;
// A street tree's whitewash ("quét vôi gốc cây"): paint in its own bark up to 0.8-1.2 m, each tree its own, never a mesh round it. An instance
// carries it as a negative lodF.x (the crossfade reads |lodF|; a tinted tree has no vertex attribute left for a flag):
// systems/flora.js, by tree_numbers.js. ponytail: WebGL only; the WebGPU trial (gpu.js) shows bare bark, port it there if it ships
const LIME_V = `#if defined(USE_INSTANCING) && !defined(USE_BATCHING)
vLime = vec4(position * vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)), lodF.x < 0.0 && wind.y < 0.01 ? 1.0 : 0.0);
vLimeN = fract(dot(instanceMatrix[3].xz, vec2(0.731, 0.417))) * 6.28;
#ifdef KIT_TREE
vLime.y *= tf_tall(instanceMatrix[3].xz);
#endif
#else
vLime = vec4(0.0); vLimeN = 0.0;
#endif
#if defined(USE_INSTANCING_COLOR) && defined(USE_COLOR) && !defined(KIT_IMP)
if (wind.y < 0.01) vColor.rgb = color.rgb; // (an instance's colour is its leaves', the red ones of the cool months too: the wood keeps its own; dividing it out turned a trunk blue where materials.js had already done so)
#endif`;
const LIME_F = `if (vLime.w > 0.5 && vLime.y < 1.3) {
  float la = atan(vLime.z, vLime.x), lh = vLime.y;
  float lr = 0.86 + 0.24 * fract(vLimeN * 1.7) + 0.05 * sin(la * 2.0 + vLimeN * 3.1) + 0.016 * sin(la * 4.0 + vLimeN) + 0.011 * sin(la * 11.0 + vLimeN * 2.3) + 0.007 * sin(la * 31.0 + 6.0 * sin(la * 3.0 + vLimeN)) * sin(la * 5.0); // (the brush's edge)
  float lk = 1.0 - smoothstep(lr - 0.05, lr + 0.03 + fwidth(lh), lh + 0.035 * sin(la * 13.0 + vLimeN) * sin(la * 7.3 + vLimeN * 2.0) + 0.012 * sin(la * 37.0 + 4.0 * sin(la * 5.0)));
  float ll = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float lw = sin(lh * 23.0 + 3.0 * sin(la * 5.0 + vLimeN)) * sin(la * 17.0 + lh * 9.0 + vLimeN); // (thin where rain ran and the bark is deepest)
  lk *= 0.93 - 0.18 * smoothstep(0.35, 1.0, lw) - 0.35 * (1.0 - smoothstep(0.0, 0.03, ll));
  vec3 lc = vec3(0.80, 0.78, 0.71) * (0.80 + 0.28 * smoothstep(0.02, 0.30, ll)); // (the bark's relief stays under it)
  lc = mix(vec3(0.36, 0.30, 0.22), lc, 0.35 + 0.65 * smoothstep(0.02, 0.24 + 0.05 * sin(la * 7.0 + vLimeN), lh)); // (earth splashed up from the ground)
  diffuseColor.rgb = mix(diffuseColor.rgb, lc, lk);
}
#include <alphatest_fragment>`;
/** The wind patch (chain it into any onBeforeCompile of a plant's material; a geometry without `wind` must not use it). */
/** 1: leaves as dull as the city view's own crowns (flight.js), 0: as they are. */
export const FAR_LEAF = { uFarLeaf: { value: 0 } };
export function windPatch(s) {
  Object.assign(s.uniforms, FAR_LEAF, { uWindTime: WIND.uWindTime, uWindStrength: WIND.uWindStrength, uWindDir: WIND.uWindDir });
  const folPbr = s.defines?.KIT_FOL_PBR !== undefined && s.fragmentShader.includes("#include <map_fragment>") && !s.fragmentShader.includes("KIT_IMP");
  if (folPbr) Object.assign(s.uniforms, FOL_PBR);
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 wind;\nuniform float uWindTime;\nuniform float uWindStrength;\nuniform vec2 uWindDir;\n#ifdef KIT_TREE\n" + (/attribute vec3 paintB;/.test(s.vertexShader) ? "" : "attribute vec3 paintB;\n") + "varying vec4 vCut;\n" + FORM_V + "\n#endif" + (folPbr ? "\nvarying vec4 vFolInfo;" : ""))
    .replace("#include <begin_vertex>", "#include <begin_vertex>\n" + (folPbr ? "vFolInfo = vec4(position, step(0.02, wind.y));\n" : "") + TREE_V + WIND_V + (s.vertexShader.includes("varying float vLeaf;") ? "\nvLeaf = max(vLeaf, step(0.01, wind.y));\nvPlant = 1.0;" : ""));
  if (s.vertexShader.includes("varying float vLeaf;")) { // a plant's limbs and trunk too fade with its leaves round the eye and on the sightline to the player
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float vPlant;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vPlant;").replace("if (vLeaf > 0.5) { // leaves dissolve", "if (vLeaf > 0.5 || vPlant > 0.5) { // leaves dissolve");
  }
  s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\n#ifdef KIT_TREE\nvarying vec4 vCut;\n#endif").replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>\n#ifdef KIT_TREE\n${CUT_F}\n#endif`)
    .replace("#include <color_fragment>", `#include <color_fragment>\n#ifdef KIT_TREE\n${GRAIN_F}\n#endif`);
  // (a leaf is what flutters, wind.y, whatever its colour: a phượng's or a sấu's winter crown is not green, and the
  // crown fade round the camera, world/materials.js holed, missed it: the camera sat inside a beige canopy)
  // leaf cards are two-sided and carry normals out of the crown: the back face keeps the front's normal
  s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uFarLeaf;")
    .replace("#include <opaque_fragment>", "outgoingLight = mix(outgoingLight, mix(vec3(dot(outgoingLight, vec3(0.3, 0.6, 0.1))), outgoingLight, 0.6) * vec3(0.62, 0.55, 0.5), uFarLeaf);\n#include <opaque_fragment>");
  s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n#ifdef DOUBLE_SIDED\nnormal *= faceDirection;\n#endif");
  // impostors (KIT_IMP, tools/blender/impostor.py): the render is tint-neutral and its alpha the tint code per texel
  // (0.6 keep, 0.8 paint A, 1.0 paint B; below 0.45 cut), so a far tree keeps its instance paints (bloom, cherries)
  if (s.vertexShader.includes("attribute vec4 lodF;")) {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec4 vLime;\nvarying float vLimeN;").replace("#include <begin_vertex>", "#include <begin_vertex>\n" + LIME_V);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec4 vLime;\nvarying float vLimeN;").replace("#include <alphatest_fragment>", LIME_F);
  }
  const paints = s.vertexShader.includes("attribute vec3 paintA") || s.vertexShader.includes("uBatchData");
  if (paints) s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vPA;\nvarying vec3 vPB;")
    .replace("#include <begin_vertex>", `#include <begin_vertex>
#ifdef KIT_IMP
#ifdef USE_BATCHING
{ int bIdx = int(getIndirectIndex(gl_DrawID));
  ivec2 bUv = ivec2((bIdx & 1023) * 4, bIdx >> 10);
  vPA = texelFetch(uBatchData, bUv, 0).rgb;
  vPB = texelFetch(uBatchData, bUv + ivec2(1, 0), 0).rgb; }
#elif defined(USE_INSTANCING)
vPA = paintA;
#ifdef KIT_TREE
vPB = vec3(1.0);
#else
vPB = paintB;
#endif
#else
vPA = vec3(1.0); vPB = vec3(1.0);
#endif
#endif`);
  s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\n" + (paints ? "varying vec3 vPA;\nvarying vec3 vPB;\n" : "")
    + (folPbr ? `varying vec4 vFolInfo;
uniform sampler2D uFolNrm;
uniform sampler2D uFolOrm;
uniform float uFolPbrOn;
uniform sampler2DArray uBarkAlb;
uniform sampler2DArray uBarkNrm;
uniform sampler2DArray uBarkOrm;
uniform float uBarkOn;
` : ""))
    .replace("#include <map_fragment>", `#include <map_fragment>
#if defined(KIT_IMP) && defined(USE_MAP)
{ float ta = texture2D(map, vMapUv).a; diffuseColor.a = step(0.45, ta); diffuseColor.rgb *= mix(vec3(0.5, 0.48, 0.43), vec3(0.58), smoothstep(0.0, 0.05, diffuseColor.g - diffuseColor.r)); /* the bark's and the leaves' own shade, which a flat card lacks */${paints ? "\n  diffuseColor.rgb *= ta > 0.9 ? vPB : ta > 0.7 ? vPA : vec3(1.0);" : ""} }
#endif${folPbr ? `
#ifdef USE_MAP
float _folLeaf = step(0.5, vFolInfo.w);
float _folBark = (1.0 - _folLeaf) * step(0.040, vMapUv.x) * (1.0 - step(0.063, vMapUv.x)) * (1.0 - step(0.188, vMapUv.y));
if (_folBark > 0.5 && !gl_FrontFacing) discard; // (wood is closed: its inside is seen only where a bough dissolves before the camera, and there it read as a sawn stump)
float _barkK = step(0.060, vMapUv.y) + step(0.103, vMapUv.y) + step(0.145, vMapUv.y);
vec3 _bp = vFolInfo.xyz / 1.15;
vec3 _bn = normalize(cross(dFdx(vFolInfo.xyz), dFdy(vFolInfo.xyz)) + 1e-6);
vec3 _bw = pow(abs(_bn), vec3(4.0)); _bw /= max(_bw.x + _bw.y + _bw.z, 1e-5);
vec2 _bux = _bp.zy, _buy = _bp.xz, _buz = _bp.xy;
vec3 _bAlb = texture(uBarkAlb, vec3(_bux, _barkK)).rgb * _bw.x + texture(uBarkAlb, vec3(_buy, _barkK)).rgb * _bw.y + texture(uBarkAlb, vec3(_buz, _barkK)).rgb * _bw.z;
vec3 _bOrm = texture(uBarkOrm, vec3(_bux, _barkK)).rgb * _bw.x + texture(uBarkOrm, vec3(_buy, _barkK)).rgb * _bw.y + texture(uBarkOrm, vec3(_buz, _barkK)).rgb * _bw.z;
vec3 _fOrm = texture2D(uFolOrm, vMapUv).rgb;
if (_folBark > 0.5 && uBarkOn > 0.5) {
  diffuseColor.rgb *= _bAlb * _bOrm.r;
} else if (_folLeaf > 0.5 && uFolPbrOn > 0.5) {
  diffuseColor.rgb *= _fOrm.r;
}
#endif` : ""}`);
  if (folPbr && s.fragmentShader.includes("#include <roughnessmap_fragment>")) {
    s.fragmentShader = s.fragmentShader.replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
#ifdef USE_MAP
if (_folBark > 0.5 && uBarkOn > 0.5) roughnessFactor = clamp(_bOrm.g, 0.55, 1.0);
else if (_folLeaf > 0.5 && uFolPbrOn > 0.5) roughnessFactor = clamp(_fOrm.g, 0.44, 1.0);
#endif`);
  }
  if (folPbr && s.fragmentShader.includes("#include <normal_fragment_maps>")) {
    s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
#ifdef USE_MAP
if (_folLeaf > 0.5 && uFolPbrOn > 0.5) {
  vec3 _fn = texture2D(uFolNrm, vMapUv).xyz * 2.0 - 1.0;
  vec3 _dp1 = dFdx(-vViewPosition), _dp2 = dFdy(-vViewPosition);
  vec2 _duv1 = dFdx(vMapUv), _duv2 = dFdy(vMapUv);
  float _det = _duv1.x * _duv2.y - _duv1.y * _duv2.x;
  if (abs(_det) > 1e-8) {
    float _sg = _det > 0.0 ? 1.0 : -1.0;
    vec3 _t = normalize((_dp1 * _duv2.y - _dp2 * _duv1.y) * _sg + 1e-9);
    vec3 _b = normalize((_dp2 * _duv1.x - _dp1 * _duv2.x) * _sg + 1e-9);
    normal = normalize(normal + (_t * _fn.x + _b * _fn.y) * 0.78);
  }
} else if (_folBark > 0.5 && uBarkOn > 0.5) {
  vec2 _nx = texture(uBarkNrm, vec3(_bux, _barkK)).xy * 2.0 - 1.0;
  vec2 _ny = texture(uBarkNrm, vec3(_buy, _barkK)).xy * 2.0 - 1.0;
  vec2 _nz = texture(uBarkNrm, vec3(_buz, _barkK)).xy * 2.0 - 1.0;
  vec3 _nObj = vec3(0.0, _nx.y, _nx.x) * _bw.x + vec3(_ny.x, 0.0, _ny.y) * _bw.y + vec3(_nz.x, _nz.y, 0.0) * _bw.z;
  vec3 _dp1 = dFdx(-vViewPosition), _dp2 = dFdy(-vViewPosition);
  vec3 _fp1 = dFdx(vFolInfo.xyz), _fp2 = dFdy(vFolInfo.xyz);
  vec3 _r2 = cross(_dp2, normal), _r1 = cross(normal, _dp1);
  vec3 _vX = normalize(_r2 * _fp1.x + _r1 * _fp2.x + 1e-9);
  vec3 _vY = normalize(_r2 * _fp1.y + _r1 * _fp2.y + 1e-9);
  vec3 _vZ = normalize(_r2 * _fp1.z + _r1 * _fp2.z + 1e-9);
  normal = normalize(normal + (_vX * _nObj.x + _vY * _nObj.y + _vZ * _nObj.z) * 0.85);
}
#endif`);
  }
}
const texs = new Map(); // map key ("fol" = the leaf atlas, else an impostor file) → {tex, users: Set of materials}
let barkLoadP = null, assetSeq = 0;
function loadBarkArrays() {
  if (barkLoadP || !globalThis.document || typeof Image !== "function") return barkLoadP;
  const seq = assetSeq;
  const setArr = (alb, nrm, orm) => {
    if (assetSeq !== seq) { disposeTexCpu(alb); disposeTexCpu(nrm); disposeTexCpu(orm); return; }
    for (const [k, t, srgb] of [["uBarkAlb", alb, true], ["uBarkNrm", nrm, false], ["uBarkOrm", orm, false]]) {
      t.flipY = false; t.wrapS = RepeatWrapping; t.wrapT = RepeatWrapping; t.anisotropy = 4;
      t.colorSpace = srgb ? SRGBColorSpace : LinearSRGBColorSpace;
      t.userData = { ...t.userData, shared: true };
      FOL_PBR[k].value = releaseTexCpu(t, true);
    }
    FOL_PBR.uBarkOn.value = 1;
  };
  const webpArr = async () => {
    const loadImg = (u) => new Promise((res, rej) => { const im = new Image(); im.crossOrigin = "anonymous"; im.onload = () => res(im); im.onerror = rej; im.src = url(u); });
    const pack = async (suffix, srgb) => {
      const imgs = await Promise.all(BARK_KINDS.map((k) => loadImg(`tex/bark_${k}_${suffix}.webp`)));
      const sz = 512, c = document.createElement("canvas"); c.width = sz; c.height = sz;
      const ctx = c.getContext("2d", { willReadFrequently: true }), buf = new Uint8Array(sz * sz * 4 * imgs.length);
      imgs.forEach((im, i) => { ctx.clearRect(0, 0, sz, sz); ctx.drawImage(im, 0, 0, sz, sz); buf.set(ctx.getImageData(0, 0, sz, sz).data, i * sz * sz * 4); });
      c.width = c.height = 0;
      const arr = new DataArrayTexture(buf, sz, sz, imgs.length);
      arr.generateMipmaps = true; arr.minFilter = LinearMipmapLinearFilter; arr.magFilter = LinearFilter;
      arr.colorSpace = srgb ? SRGBColorSpace : LinearSRGBColorSpace; arr.needsUpdate = true;
      return arr;
    };
    setArr(...(await Promise.all([pack("albedo", true), pack("normal", false), pack("orm", false)])));
  };
  barkLoadP = (ktxOK()
    ? Promise.all([loadKTX2(url("tex/bark_albedo.ktx2")), loadKTX2(url("tex/bark_normal.ktx2")), loadKTX2(url("tex/bark_orm.ktx2"))]).then(([a, n, o]) => setArr(a, n, o)).catch(webpArr)
    : webpArr()).catch((e) => console.warn("game assets: bark", e.message));
  return barkLoadP;
}
function texOf(key) {
  let t = texs.get(key);
  if (t) return t;
  texs.set(key, (t = { tex: null, users: new Set(), p: null }));
  const seq = assetSeq;
  if (globalThis.document) t.p = (async () => { // the leaf atlas tier: the largest ≤ lod.json budgets.tiers[tier].maxTex (tools/foliage_tex.py)
    let f = key, fn = null, fo = null;
    if (key === "fol") {
      const [m, l] = await Promise.all([E().fetch(url("tex/foliage.json")).then((r) => r.json()), lodTable()]), cap = l?.budgets?.tiers?.real?.maxTex || 2048;
      if (assetSeq !== seq) return;
      const pick = (arr) => arr?.filter((x) => x.size <= cap).sort((a, b) => b.size - a.size)[0]?.file;
      f = "tex/" + pick(m.albedo);
      const nf = pick(m.normal), of_ = pick(m.orm);
      if (nf) fn = "tex/" + nf;
      if (of_) fo = "tex/" + of_;
    }
    const loadMap = async (rel, linear) => {
      const webp = () => new TextureLoader().loadAsync(url(rel));
      const x = key === "fol" && ktxOK() ? await loadKTX2(url(rel.replace(/\.webp$/, ".ktx2"))).catch(webp) : await webp();
      if (assetSeq !== seq) { disposeTexCpu(x); return null; }
      x.flipY = false; x.anisotropy = 4;
      if (linear) x.colorSpace = LinearSRGBColorSpace;
      x.userData = { ...x.userData, shared: true };
      return releaseTexCpu(x, true);
    };
    const wantPbr = key === "fol" && assetTier !== "clean";
    if (key === "fol" && !wantPbr) deferredFolPbr = { fn, fo, loadMap };
    else if (key === "fol") deferredFolPbr = null;
    const [x, xn, xo] = await Promise.all([
      loadMap(f, false),
      wantPbr && fn ? loadMap(fn, true).catch(() => null) : Promise.resolve(null),
      wantPbr && fo ? loadMap(fo, true).catch(() => null) : Promise.resolve(null),
    ]);
    if (assetSeq !== seq || !x) { disposeTexCpu(x); disposeTexCpu(xn); disposeTexCpu(xo); return; }
    t.tex = x;
    if (key === "fol" && xn && xo) {
      FOL_PBR.uFolNrm.value = xn; FOL_PBR.uFolOrm.value = xo; FOL_PBR.uFolPbrOn.value = 1;
    }
    for (const m of t.users) { m.map = x; m.visible = true; m.needsUpdate = true; const d = depths.get(m); if (d) d.needsUpdate = true; } // (the shadow was solid until its picture came)
    if (key === "fol" && wantPbr) await loadBarkArrays();
  })().catch((e) => console.warn("game assets: foliage", key, e.message));
  return t;
}
/** Settles when every plant texture asked for so far has loaded or failed (tools/twofive_bake.py waits on it). */
export const plantsReady = () => Promise.all([...texs.values()].map((t) => t.p).concat(barkLoadP ? [barkLoadP] : []));
let fol = new WeakMap();
const isFol = new WeakSet();
onKtxRendererChange(() => {
  assetSeq++;
  packs.clear(); ready.clear(); lods.clear(); levelP.clear();
  for (const m of mats.values()) m.dispose();
  mats.clear(); fol = new WeakMap();
  for (const p of gltfTexs.values()) p.then((t) => disposeTexCpu(t)).catch(() => {});
  gltfTexs.clear();
  deferredPbr.length = 0; deferredFolPbr = null;
  for (const t of texs.values()) disposeTexCpu(t.tex);
  texs.clear();
  barkLoadP = null;
  for (const [k, dummy] of Object.entries(FOL_DUMMIES)) {
    if (FOL_PBR[k].value && FOL_PBR[k].value !== dummy) disposeTexCpu(FOL_PBR[k].value);
    FOL_PBR[k].value = dummy;
  }
  FOL_PBR.uFolPbrOn.value = 0; FOL_PBR.uBarkOn.value = 0;
});

/** Set asset texture detail tier ('real' | 'clean'); clean skips unused normal/ORM maps and hydrates them if switched back to real. */
export function setAssetTier(tier) {
  const next = tier === "clean" ? "clean" : "real";
  if (next === assetTier) return;
  assetTier = next;
  if (next !== "real") return;
  for (const entry of deferredPbr.splice(0, deferredPbr.length)) {
    if (entry.disposed) continue;
    const { mat, slots, spec } = entry;
    loadGltfTexUri(spec.uri, spec.name, spec.opts).then((tex) => {
      if (!tex || entry.disposed) return;
      for (const slot of slots) mat[slot] = tex;
      mat.needsUpdate = true;
    }).catch(() => {});
  }
  if (deferredFolPbr) {
    const { fn, fo, loadMap } = deferredFolPbr;
    deferredFolPbr = null;
    Promise.all([
      fn ? loadMap(fn, true).catch(() => null) : Promise.resolve(null),
      fo ? loadMap(fo, true).catch(() => null) : Promise.resolve(null),
    ]).then(([xn, xo]) => {
      if (assetTier !== "real") return;
      if (xn && xo) {
        FOL_PBR.uFolNrm.value = xn; FOL_PBR.uFolOrm.value = xo; FOL_PBR.uFolPbrOn.value = 1;
      }
      return loadBarkArrays();
    }).catch(() => {});
  }
}
const depths = new WeakMap(); // a plant's material → its shadow's
/** The shadow material of a plant drawn with material m: the wind, and the card's map and alphaTest (three copies them from
 *  the mesh's). One for each m: three keeps a shared one's first program and picture, so leaves after a plain plant cast solid cards. */
export function plantDepth(m) {
  let d = depths.get(m);
  if (!d) { depths.set(m, (d = new MeshDepthMaterial())); d.onBeforeCompile = windPatch; if (m.defines?.KIT_TREE !== undefined) d.defines = { KIT_TREE: "" }; d.customProgramCacheKey = () => "kitwind"; m.addEventListener?.("dispose", () => d.dispose()); }
  return d;
}
/** A plant's material made from `base` (kitMaterial, or a caller's own: world.js, countrydraw.js): base + the wind,
 * and for leaf cards (uv) the atlas map (the impostor render for a last level), alphaTest, two-sided. Missing map =
 * the vertex colours (a last level's card: not drawn). Other geometry: base itself. */
export function plantMat(g, base) {
  const key = g.attributes.uv ? g.userData?.impostor || "fol" : "";
  const isFolAtlas = key === "fol", tree = TREE.test(g.name), kind = tree ? key + "|tree" : key;
  if (!g?.attributes.wind || isFol.has(base) || (base.userData?.gm?.wind === WIND
      && (isFolAtlas ? !!base.userData.gm.folPbr : key ? !!base.userData.gm.imp : !base.userData.gm.folPbr && !base.userData.gm.imp))) {
    return base;
  }
  const by = fol.get(base) || new Map();
  fol.set(base, by);
  let m = by.get(kind);
  if (m) return m;
  // Strip non-JSON refs (gm, Texture values e.g. from shade.js twin() / world.js texUse) so Material.copy never warns on Texture serialization
  const ud = base.userData, stashed = [];
  if (ud) {
    for (const k of Object.keys(ud)) {
      if (k === "gm" || ud[k]?.isTexture) { stashed.push([k, ud[k]]); delete ud[k]; }
    }
  }
  try { m = base.clone(); }
  finally { if (ud) for (const [k, v] of stashed) ud[k] = v; }
  const ob = base.onBeforeCompile, ck = base.customProgramCacheKey;
  m.onBeforeCompile = (s, r) => {
    ob.call(base, s, r); windPatch(s);
    if (key) s.fragmentShader = s.fragmentShader.replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nreflectedLight.directSpecular *= 0.2;")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(mix(normal, viewMatrix[1].xyz, 0.6 * smoothstep(8.0, 45.0, length(vViewPosition))));"); // (a leaf's wax glints, it is no mirror: as world/materials.js LEAFS; a crown against the sun went white; farther off the cards take the crown's light, not each its own: they flickered)
  };
  m.customProgramCacheKey = () => ck.call(base) + (isFolAtlas ? "|wind|folpbr" : "|wind");
  if (base.onBeforeRender) m.onBeforeRender = base.onBeforeRender;
  const baseGm = cloneGm(base.userData?.gm) || {};
  m.userData = { ...m.userData, gm: { ...baseGm, wind: WIND, ...(key && !isFolAtlas ? { imp: true } : isFolAtlas ? { folPbr: FOL_PBR } : {}) } };
  preserveGm(m);
  if (key) {
    const t = texOf(key); m.side = DoubleSide; m.alphaTest = 0.45; m.map = t.tex; t.users.add(m);
    if (!isFolAtlas) { m.visible = !!t.tex; m.defines = { ...m.defines, KIT_IMP: "" }; } // (a far tree's card without its picture is a white board on the horizon: not drawn till it is in)
    else m.defines = { ...m.defines, KIT_FOL_PBR: "" };
  }
  m.defines = { ...m.defines, ...MATTE };
  track(m);
  base.addEventListener("dispose", () => { m.dispose(); texs.get(key)?.users.delete(m); });
  if (tree) m.defines = { ...m.defines, KIT_TREE: "" };
  isFol.add(m); by.set(kind, m);
  return m;
}
/** A mesh of a kit plant on any material: its plant material and shadow (no-op for other geometry). → the material. */
export function dress(o) {
  if (o.geometry?.attributes.wind) { o.userData.plain ??= o.material; o.material = plantMat(o.geometry, o.material); o.customDepthMaterial = plantDepth(o.material); }
  return o.material;
}

/**
 * An asset by name: {geometry, material, depth, kit: true} once its pack is loaded (a plant gets plantMat and depth =
 * its mesh's customDepthMaterial); else {geometry: fallback(), material, kit: false} when a fallback (the procedural
 * shape, a merge() geometry) is given; else null.
 */
export function getAsset(name, fallback = null, matOpts) {
  const src = ready.get(name);
  if (src) { // a new geometry sharing the kit's buffers: instanced() may add its own paintA/paintB to it
    const g = new BufferGeometry();
    for (const k in src.attributes) g.setAttribute(k, src.attributes[k]);
    for (const gr of src.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
    g.setIndex(src.index); g.boundingBox = src.boundingBox; g.boundingSphere = src.boundingSphere; g.name = name; g.userData = src.userData;
    if (g.attributes.wind && TREE.test(name)) { if (!g.boundingSphere) g.computeBoundingSphere(); g.boundingSphere = g.boundingSphere.clone(); g.boundingSphere.radius *= 1.25; } // (the tallest, widest copy)
    const ms = src.userData?._mats;
    const mat = ms?.length ? (ms.length === 1 ? plantMat(g, ms[0]) : g.attributes.wind ? ms.map((m) => plantMat(g, m)) : ms) : plantMat(g, kitMaterial(matOpts));
    return { geometry: g, material: mat, depth: g.attributes.wind ? plantDepth(mat) : undefined, kit: true };
  }
  return fallback ? { geometry: fallback(), material: kitMaterial(matOpts), kit: false } : null;
}

/** The shape of its species that stands at (x, z): `model`, or its `_s2`, `_s3` where the kit has them (tools/blender/vnkit_c_foliage.py F_dau). */
export function shapeName(model, x, z) {
  if (shapes.kit !== kitNow) { shapes.kit = kitNow; shapes.n.clear(); }
  let n = shapes.n.get(model); if (n === undefined) { n = 1; while (kitNow?.assets?.[`${model}_s${n + 1}`]) n++; shapes.n.set(model, n); }
  const i = n > 1 ? shapeAt(x, z, n) : 0; return i ? `${model}_s${i + 1}` : model;
}
const shapes = { kit: null, n: new Map() };

/** Map units from the camera to a tile → its kit models' level (the street tiles' and the country layer's life). */
export const KIT_LV = [[0.75, 0], [2.5, 1], [Infinity, 2]];
/** Past hideAt map units (stream.js setKitHide: the haze's far end, where the linear fog is opaque, plus a unit for the
 *  chase camera's offset) a tile's kit models are not drawn at all, so no pixel changes. By day the haze ends near the
 *  camera's far plane and little goes; at night (haze ~1.3 km) the Hà Nội start drops from 3.3 M to 1.5 M triangles
 *  (perf study 2026-12-07). The open country's wider haze (stream.js air) moves the hide out with it. */
export const HIDE = 9;
let hideAt = Infinity;
export const setKitHide = (u) => { hideAt = u; };
export function relevel(e, d, least = 0) {
  const lv = d >= hideAt ? HIDE : Math.max(least, KIT_LV.find(([r]) => d < r)[1]);
  if (e.lv === lv || !e.kit) return;
  const here = (im) => !im.userData.band || !!im.userData.base || (im.userData.band === "far") === lv > 0; // (farShapes)
  for (const im of e.kit) im.visible = lv !== HIDE && here(im);
  if (lv === HIDE) { e.lv = lv; return; } // (the level they had stays: shown again as it was, then relevelled)
  for (const im of e.kit) {
    if (!here(im)) continue;
    if (im.userData.base) continue; // (spread: each instance by its own distance)
    const name = im.userData.model, l = Math.max(0, ...(lodFull(name)?.lods.map((x) => x.level).filter((x) => x <= lv) || [])), want = l ? `${name}@${l}` : name; // (the coarsest level it has up to lv)
    if (l && !needLevel(name, l)) return; // (not in yet)
    const a = getAsset(want);
    if (!a || a.geometry.index === im.geometry.index) continue;
    for (const k of ["paintA", "paintB"]) if (im.geometry.attributes[k]) a.geometry.setAttribute(k, im.geometry.attributes[k]);
    a.geometry.userData = { ...a.geometry.userData, own: true, painted: true }; // (own: detail/draw.js drop disposes it; painted: stream.js drop disposes it without freeing the kit level's shared arrays)
    im.geometry = a.geometry; // (no dispose: the paints' buffers live on the GPU only; the bounds stay LOD0's)
  }
  for (const im of e.kit) im.castShadow = lv === 0 && !im.userData.base; // (of those only the near ones do: the sun's shadow ends at 170 m)
  e.lv = lv;
}

/** A tile's trees of one species in several shapes, each an instanced mesh of its own near by; past SHAPED radii (about 110 m; a tile without levels: the first
 *  KIT_LV ring) one mesh draws them all, the first shape at each copy's own height and width, and throws their shadows (a third of the draw calls). list: the shapes' meshes; → that mesh, or null when there is one shape. */
export function farShapes(list) {
  const base = list[0].userData.model.replace(/_s\d$/, ""), a = list.length > 1 && getAsset(base), size = (n) => kitNow?.assets?.[n]?.size; if (!a || !size(base)) return null;
  const at = (m) => m.userData.base || m.instanceMatrix.array, n = list.reduce((s, m) => s + at(m).length / 16, 0), g = a.geometry, far = new InstancedMesh(g, list[0].userData.plain || list[0].material, n), M = far.instanceMatrix.array, size0 = new Float32Array(n); let i = 0;
  const paints = ["paintA", "paintB"].filter((k) => list[0].geometry.attributes[k]).map((k) => [k, new Float32Array(3 * n)]);
  for (const m of list) {
    const [w, h, d] = size(m.userData.model).map((v, k) => v / size(base)[k]), k = [w * d > 0 ? Math.sqrt(w * d) : 1, h, 0]; k[2] = k[0]; const A = at(m), q = A.length / 16;
    for (const [p, to] of paints) to.set(m.geometry.attributes[p].array.subarray(0, 3 * q), 3 * i);
    m.userData.twin = [far, i, k]; const r = lodFull(m.userData.model)?.radius || 0;
    for (let j = 0; j < q; j++, i++) { size0[i] = r * Math.hypot(A[16 * j], A[16 * j + 1], A[16 * j + 2]); for (let c = 0; c < 16; c++) M[16 * i + c] = A[16 * j + c] * (c < 12 ? k[c >> 2] : 1); }
    m.userData.band = "near";
  }
  for (const [p, v] of paints) g.setAttribute(p, new InstancedBufferAttribute(v, 3));
  g.userData = { ...g.userData, painted: true, own: true }; far.userData.band = "far"; far.userData.size = size0; far.visible = false; return far;
}
/** Every instance at the level its own distance asks for: a cell is about a kilometre wide, so one level for all of it drew a forest's
 *  900 clumps of 6,282 triangles whole, in the picture and again in each shadow. A tree is a picture on two cards past CARD radii.
 *  spread(im), once its matrices and paints are set → is it such a model? (then its arrays are kept here and it draws nothing itself:
 *  its children do, one per level, and one that only the shadow pass sees, coarse: castCoarse). */
const SPREAD = new Set(), CARD = [4, 8, 32], SHAPED = [4, 14, 32], SCREEN = [8.6, 21, 53, 160, 900], SHADE_R = 120, eye0 = new Vector3(1e9, 0, 0), eyeL = new Vector3(), invM = new Matrix4();
const CAP = { real: 2.5e6, clean: 1e6 }; let kNear = 1, det0 = 0, todo = []; // triangles of all of them together: past it every level begins nearer
export function spread(im) {
  const e = lodFull(im.userData.model); if (!(e?.lods.length > 1)) return false;
  const P = im.geometry.attributes, u = im.userData, last = e.lods[e.lods.length - 1];
  u.base = im.instanceMatrix.array.slice(); u.paint = ["paintA", "paintB"].filter((k) => P[k]).map((k) => [k, P[k].array.slice(), P[k].itemSize, P[k].normalized]);
  u.tint = im.instanceColor?.array.slice(); // (varyCopies)
  u.lods = e.lods; u.r = e.radius; u.cut = u.band ? SHAPED : last.tris <= 8 ? CARD : SCREEN; im.visible = true; u.lv = null; u.per = {}; if (!im.boundingSphere) im.computeBoundingSphere();
  im.count = 0; im.layers.mask = 0; /* (with none to draw three.js still set up its program and all it wears, some 250 times a picture; what hangs on it is asked by itself) */ im.castShadow = false; im.instanceMatrix = new InstancedBufferAttribute(new Float32Array(16), 16); SPREAD.add(im); todo.push(im);
  return true;
}
/** Instance i of a kit mesh, spread or not: its matrix into m; or put in place of it. */
export const instanceAt = (im, i, m) => m.fromArray(im.userData.base || im.instanceMatrix.array, 16 * i);
export function putInstance(im, i, m) {
  if (im.userData.twin) { const [far, at, k] = im.userData.twin, e = m.elements; putInstance(far, at + i, new Matrix4().fromArray(e.map((v, c) => v * (c < 12 ? k[c >> 2] : 1)))); } // (farShapes: the same tree)
  if (im.userData.base) { m.toArray(im.userData.base, 16 * i); im.userData.far = false; if (SPREAD.has(im)) todo.push(im); } else { im.setMatrixAt(i, m); im.instanceMatrix.needsUpdate = true; } }
/** Each instance's (matrices, 16 numbers each) place in the list of levels, seen from (x, y, z): r the model's radius, cut the distances in radii, size: each one's own radius instead. Pure. */
export function levelsAt(m, x, y, z, r, cut, k = 1, size = null) {
  const out = new Uint8Array(m.length / 16);
  for (let i = 0, o = 0; o < m.length; i++, o += 16) {
    const s = (size ? size[i] : Math.hypot(m[o], m[o + 1], m[o + 2]) * r) * k, d = Math.hypot(m[o + 12] - x, m[o + 13] - y, m[o + 14] - z);
    out[i] = d < cut[0] * s ? 0 : d < cut[1] * s ? 1 : d < cut[2] * s ? 2 : d < (cut[3] ?? Infinity) * s ? 3 : d < cut[4] * s ? 4 : 5; // (4: only its large triangles; 5: two pixels high, not drawn)
  }
  return out;
}
/** The few large triangles that make 96 % of a model's surface (a far house is its walls and its roof): a new index and its groups, once a model. */
export function large(g) {
  const p = g.attributes.position, ix = g.index.array, n = ix.length / 3, area = new Float32Array(n), keep = new Uint8Array(n); let all = 0, sum = 0;
  for (let i = 0; i < n; i++) {
    const [a, b, c] = [ix[3 * i], ix[3 * i + 1], ix[3 * i + 2]], ux = p.getX(b) - p.getX(a), uy = p.getY(b) - p.getY(a), uz = p.getZ(b) - p.getZ(a), vx = p.getX(c) - p.getX(a), vy = p.getY(c) - p.getY(a), vz = p.getZ(c) - p.getZ(a);
    all += area[i] = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  }
  for (const i of [...area.keys()].sort((a, b) => area[b] - area[a])) { if (sum > 0.96 * all) break; sum += area[i]; keep[i] = 1; }
  const out = [], groups = (g.groups.length ? g.groups : [{ start: 0, count: ix.length, materialIndex: 0 }]).map(({ start, count, materialIndex }) => {
    const at = out.length; for (let i = start / 3; i < (start + count) / 3; i++) if (keep[i]) out.push(ix[3 * i], ix[3 * i + 1], ix[3 * i + 2]);
    return [at, out.length - at, materialIndex];
  });
  return { index: new BufferAttribute(new ix.constructor(out), 1), groups };
}
const LARGE = new Map();
function child(im, key, lv, ids) {
  const u = im.userData, name = lv ? `${u.model}@${lv}` : u.model, shade = key === "shade"; let n = u.per[key];
  if (n && (n.userData.name !== name || n.instanceMatrix.count < ids.length)) { im.remove(n); dropPainted(n.geometry); n.dispose(); n = u.per[key] = null; }
  if (!ids.length) { if (n) n.count = n.layers.mask = 0; return; }
  if (!n) {
    const a = getAsset(name), cap = Math.min(u.base.length / 16, Math.ceil(ids.length * 1.4) + 4); if (!a) return;
    if (key === "far") {
      if (!LARGE.has(name)) LARGE.set(name, large(a.geometry));
      const L = LARGE.get(name), had = a.geometry.groups.length; a.geometry.setIndex(L.index); a.geometry.clearGroups(); if (had) for (const g of L.groups) a.geometry.addGroup(...g);
      u.farTris = L.index.count / 3;
    }
    if (!shade) for (const [k, , z, norm] of u.paint) a.geometry.setAttribute(k, new InstancedBufferAttribute(new Float32Array(cap * z), z, norm));
    a.geometry.userData = { ...a.geometry.userData, own: true, painted: true };
    const card = a.geometry.userData.impostor && a.geometry.attributes.wind, src = im.material, mat = card ? plantMat(a.geometry, u.plain || src) : src;
    n = u.per[key] = new InstancedMesh(a.geometry, wear(mat), cap); n.userData.name = name; n.castShadow = shade; n.visible = !shade; n.receiveShadow = im.receiveShadow && !card;
    if (a.depth) n.customDepthMaterial = a.depth;
    if (card && mat !== src) { const old = n.onBeforeRender; n.onBeforeRender = (...q) => { old.apply(n, q); mat.opacity = src.opacity; }; } // (it fades in and out with its tile)
    im.add(n);
  }
  const M = n.instanceMatrix.array;
  ids.forEach((i, k) => M.set(u.base.subarray(16 * i, 16 * i + 16), 16 * k));
  if (!shade) for (const [k, src, z] of u.paint) { const a = n.geometry.attributes[k]; ids.forEach((i, q) => a.array.set(src.subarray(z * i, z * i + z), z * q)); a.needsUpdate = true; }
  if (!shade && u.tint) { const a = (n.instanceColor ||= new InstancedBufferAttribute(new Float32Array(3 * n.instanceMatrix.count), 3)); ids.forEach((i, q) => a.array.set(u.tint.subarray(3 * i, 3 * i + 3), 3 * q)); a.needsUpdate = true; }
  n.count = ids.length; n.layers.mask = 1; n.instanceMatrix.needsUpdate = true;
  if (ids.length < 400) n.computeBoundingSphere(); else n.boundingSphere = im.boundingSphere.clone();
}
/** Its tile is let go of (stream.js letGo, detail/draw.js drop): its arrays are gone, so it is laid no more. Its group may still hang under the old layer.
 *  Nor does it wait to be laid: no frame comes after the game is left, and the list held the whole city. */
export const unspread = (im) => { if (SPREAD.delete(im)) todo = todo.filter((o) => o !== im); };
function lay(im, eye) {
  if (!SPREAD.has(im)) return true;
  const u = im.userData; if (!im.parent?.parent) { if (u.seen) SPREAD.delete(im); return !!u.seen; } // (its tile is not in yet, or went)
  u.seen = true; im.updateWorldMatrix(true, false); eyeL.copy(eye).applyMatrix4(invM.copy(im.matrixWorld).invert());
  const cut = im.material.userData?.gm?.masked?.how === "inst", S = im.boundingSphere; if (u.far && S.center.distanceTo(eyeL) - S.radius > u.cut[2] * u.r * 1.5 && !(S.center.distanceTo(eyeL) + S.radius > (u.cut[3] ?? Infinity) * u.r * 0.4) && u.det === (cut ? DET.v : 0)) return true; // (all of it still far)
  u.det = cut ? DET.v : 0;
  const W = im.matrixWorld.elements, m0 = DET.uDetM0.value, m1 = DET.uDetM1.value;
  const at = levelsAt(u.base, eyeL.x, eyeL.y, eyeL.z, u.r, u.cut, kNear, u.band === "far" ? u.size : null), by = [[], [], [], [], [], []], shade = [], b = u.base; let in_ = true;
  for (let i = 0; i < at.length; i++) {
    if (cut) { const x = b[16 * i + 12], y = b[16 * i + 13], z = b[16 * i + 14], X = W[0] * x + W[4] * y + W[8] * z + W[12], Z = W[2] * x + W[6] * y + W[10] * z + W[14]; if (inDet(m0.x * X + m0.y * Z + m0.z, m1.x * X + m1.y * Z + m1.z)) continue; } // (a street's square has its own)
    if (!u.band || (u.band === "far") === at[i] > 1) by[at[i]].push(i); if (u.band !== "near" && Math.hypot(b[16 * i + 12] - eyeL.x, b[16 * i + 14] - eyeL.z) < SHADE_R) shade.push(i); }
  const need = u.lods.map((l) => l.level), pick = (q) => { let l = Math.max(...need.filter((x) => x <= q)); if (needLevel(u.model, l)) return l; in_ = false; return Math.max(0, ...need.filter((x) => x && getAsset(`${u.model}@${x}`))); };
  const got = {}; by.forEach((ids, q) => { if (ids.length && q < 4) { const l = pick(q); got[l] = (got[l] || []).concat(ids); } });
  u.tris = 0; for (const l of need) { child(im, l, l, got[l] || []); u.tris += (got[l]?.length || 0) * u.lods.find((x) => x.level === l).tris; }
  child(im, "far", by[4].length ? pick(3) : 0, by[4]); u.tris += by[4].length * (u.farTris || 0);
  const off = (i) => Math.hypot(b[16 * i + 12] - eyeL.x, b[16 * i + 14] - eyeL.z); shade.sort((p, q) => off(p) - off(q)); // (nearest first: world/cascades.js trim)
  child(im, "shade", shade.length ? pick(2) : 0, shade);
  u.far = !by[0].length && !by[1].length && !by[2].length && !by[4].length && in_; return in_;
}
export function nearest(eye, tier = "real") {
  const t0 = performance.now();
  if (eye0.distanceToSquared(eye) > 25 || det0 !== DET.v) {
    if (!todo.length) { // (counted when all of them were laid)
      const cap = CAP[tier] || CAP.real; let sum = 0; for (const im of SPREAD) sum += im.userData.tris || 0;
      if (sum > cap) kNear = Math.max(0.5, kNear * 0.8); else if (sum < cap * 0.4 && kNear < 1) kNear = Math.min(1, kNear / 0.8);
    }
    eye0.copy(eye); det0 = DET.v; const left = new Set(todo); todo = [...SPREAD].filter((im) => !left.has(im)).concat(todo); // (what still waited goes first: at a run on a slow machine the first ones in, the lamps, never had their turn)
  }
  const again = [];
  while (todo.length && performance.now() - t0 < 2) { const im = todo.pop(); if (!lay(im, eye)) again.push(im); } // (2 ms a frame; a level still on its way: asked again)
  todo.unshift(...again);
}
/** All of them once, behind the loading screen (mode.js): at 2 ms a frame the street lamps came some frames after the first picture. turn(): between them. */
export async function layAll(eye, turn) { const all = [...SPREAD]; todo = []; for (const im of all) { if (!lay(im, eye)) todo.push(im); await turn(); } }
/** Lets the renderer draw the coarse casters in its shadow passes only. */
export function castCoarse(renderer) {
  const sm = renderer.shadowMap, draw = sm?.render; if (!draw || sm.coarse) return; sm.coarse = true;
  const show = (v) => { for (const im of SPREAD) { const n = im.userData.per.shade; if (n) n.visible = v; } };
  sm.render = function (...a) { show(true); try { return draw.apply(this, a); } finally { show(false); lift(); } };
}

/** A painted kit geometry off the GPU: only its own paints (paintA / paintB). Its other attributes and index are the kit
 *  level's, shared with every other tile drawing that model: three's dispose would delete their GL buffers under the
 *  other tiles' vertex array objects ("no buffer is bound to enabled attribute", regress 220_country3d). */
export function dropPainted(g) {
  for (const k of Object.keys(g.attributes)) if (k !== "paintA" && k !== "paintB") g.deleteAttribute(k);
  g.clearGroups();
  g.setIndex(null);
  g.dispose();
}
/** A geometry of a scene that is left: off the GPU, and its own arrays let go at once. Of a painted one (a level of a kit model, spread) only the paints are
 *  the scene's; its shape is every scene's: emptied here, the next town's street lamps were drawn from empty buffers. */
export function dropGeometry(g) {
  if (g.userData.painted) return dropPainted(g);
  if (g.userData.own) { free(g.index?.array); for (const k in g.attributes) free(g.attributes[k].array); }
  g.dispose();
}

/** The kit.json entry of a loaded asset (size, min, landmark, night…), else null. */
export const assetInfo = (name) => (ready.has(name) ? kitNow?.assets?.[name.split("@")[0]] || {} : null);

/** A geometry made in code (world/sign_plate.js), drawn, batched and knocked over like a kit model from now on. */
export const putAsset = (name, g) => { ready.set(name, g); };

/** Names loaded so far. */
export const assetNames = () => [...ready.keys()].filter((n) => !n.includes("@")); // (not the LOD levels)

/** URL of a file under web/assets/game (the landmark detail atlas, lmdraw.js). */
export const assetURL = (p) => url(p);
