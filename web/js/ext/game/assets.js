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
import {
  BufferAttribute, BufferGeometry, ClampToEdgeWrapping, DataArrayTexture, DataTexture, DoubleSide, FloatType, LinearFilter, LinearMipmapLinearFilter,
  LinearSRGBColorSpace, Matrix4, MeshDepthMaterial, MeshLambertMaterial, MeshStandardMaterial, MirroredRepeatWrapping, NearestFilter,
  NearestMipmapLinearFilter, NearestMipmapNearestFilter, LinearMipmapNearestFilter, RepeatWrapping, RGBAFormat, SRGBColorSpace, Texture, TextureLoader, Vector3, Vector2,
} from "../../vendor/three/three.module.js";
import { GLTFLoader } from "../../vendor/three/addons/loaders/GLTFLoader.js";
import { gunzip } from "../../app/worldbin.js";
import { free } from "../../core/util.js";
import { ktxOK, loadKTX2, releaseTexCpu, disposeTexCpu, onKtxRendererChange } from "./world/ktx2.js";
import { cloneGm, preserveGm } from "./detail/mask.js";
import { track } from "./look/shade.js";

let env = null; // {fetch, base}: the browser's by default; tests pass their own with configure()
const E = () => (env ??= { fetch: (...a) => fetch(...a), base: document.baseURI });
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
  const href = /^(data:|blob:|https?:)/i.test(uri) ? uri : url(uri);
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
export function configure(o) { env = { fetch: (...a) => fetch(...a), base: globalThis.document?.baseURI, ...o }; kit = kitNow = null; lodMan = null; packs.clear(); ready.clear(); mats.clear(); lods.clear(); full.clear(); levelP.clear(); texs.clear(); gltfTexs.clear(); deferredPbr.length = 0; deferredFolPbr = null; packEpoch = 0; packEpochDirty = false; packSeq = 0; }

/** The manifest (web/assets/game/kit.json); null when it cannot be read. */
export function manifest() {
  return (kit ??= E().fetch(url("kit.json")).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((k) => (kitNow = k)));
}

/** The kit's models of a scene's places that have no landmarks.json row (kit.json "place": {x, y}): [[name, entry]…]
 * once the manifest is in (the mode loads it before building the scene). */
export const kitPlaces = (scene) => Object.entries(kitNow?.assets || {}).filter(([, a]) => a.place?.scene === scene);

/** Packs that can arrive after the first frame (G1.6): the scene opens with the houses, props and landmarks, and the
 * mode swaps these in when they are in (world.js kitLife); the procedural shapes stand in until then. */
export const LATE = ["trees", "vehicles", "people", "boats", "animals"];

/** The packs a scene needs: the core ones plus its landmark packs (kit.json "scenes"). */
export async function packsFor(sceneId) {
  const k = await manifest();
  return k ? [...k.core, ...(k.scenes[sceneId] || [])] : [];
}

/** What a scene's entry loads (mode.js enter; tests/test_payload_budget.py runs the same through payload.mjs):
 * `first` before the first frame (the core packs less LATE, and the tier-A landmarks the world build reads: `early`
 * asset names, landmarks.js buildModels), `late` right after it, `landmarks` (every other tier-A model of the scene)
 * streamed nearest first after it (world.js lmStream). */
export async function scenePlan(sceneId, early = []) {
  const all = await packsFor(sceneId), keep = new Set(early.map(packOf).filter(Boolean)), lm = (p) => p.startsWith("lma-");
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

export const KIT_NIGHT = { uLamps: { value: 0 } };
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
#endif`);
    const hasVKlF = s.fragmentShader.includes("varying float vKl;");
    const hasULamps = s.fragmentShader.includes("uniform float uLamps;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>${hasVKlF ? "" : "\nvarying float vKl;"}${hasULamps ? "" : "\nuniform float uLamps;"}`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n#ifdef USE_COLOR\n{ float kl = dot(vColor.rgb, vec3(0.3, 0.59, 0.11)); totalEmissiveRadiance += vec3(1.0, 0.72, 0.42) * 0.6 * uLamps * vKl * step(kl, 0.16) * step(vColor.r + 0.04, vColor.b); }\n#endif");
  };
  pbr.customProgramCacheKey = () => `kit${pbr.alphaTest ? "|a" : ""}|pbr${paintMap ? "|paint" : ""}`;
  rmBind(pbr);
  preserveGm(pbr);
  track(pbr);
  gltfMats.set(m, pbr);
  return pbr;
}

/** GLB bytes → Map(name → geometry in merge() layout, node transform applied; multi-primitive / PBR textures supported). */
export async function parsePack(buf, surf = false) {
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
  const visit = (o) => {
    const assoc = gltf.parser?.associations?.get(o);
    const isMultiMesh = o.isGroup && assoc?.meshes !== undefined;
    if (!o.isMesh && !isMultiMesh) {
      for (const ch of o.children) visit(ch);
      return;
    }
    const prims = isMultiMesh ? o.children.filter((c) => c.isMesh) : [o];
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
      if (g.attributes.rm && !keepRm) { const a = g.attributes.rm.array; g.setAttribute("rm", q8(g.attributes.rm, Uint8Array, 255)); free(a); }
      g.computeBoundingBox(); g.computeBoundingSphere();
      g.name = o.name; g.userData = { ...o.userData }; // (the node's extras: size, min, note; a landmark's deck)
      out.set(o.name, g);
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
          for (let i = 0; i < cnt; i++) {
            if (surf) { sc[vo + i] = Math.round(c.getComponent(i, 3) * 15); tint[vo + i] = 0; }
            else tint[vo + i] = Math.round(c.getComponent(i, 3) * 2);
          }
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
    g.name = o.name; g.userData = { ...o.userData, _mats: wrappedMats };
    out.set(o.name, g);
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
export function loadPack(pack, opts = undefined) {
  if (!packs.has(pack)) {
    const isLm = pack.startsWith("lma-");
    const prio = typeof opts?.priority === "number" ? opts.priority : (isLm ? 2 : 3);
    const epoch = isLm ? currentPackEpoch() : 0;
    packs.set(pack, (async () => {
      const k = await manifest(), p = k?.packs?.[pack];
      if (!p) throw new Error(`no pack "${pack}" in kit.json`);
      const man = await lodTable();
      const mine = Object.entries(man?.assets || {}).filter(([, e]) => e.pack === pack && e.kind === "kit");
      for (const [n, e] of mine) if (!lods.has(n)) lods.set(n, { ...e, lods: e.lods.filter((l) => l.level === 0 || ready.has(`${n}@${l.level}`)) });
      return withPackSlot(async () => {
        const r = await E().fetch(url(p.file));
        if (!r.ok) throw new Error(`${p.file}: HTTP ${r.status}`);
        const raw = await r.arrayBuffer();
        const buf = await gunzip(raw);
        free(raw);
        if (!buf) throw new Error("no DecompressionStream");
        const m = await parsePack(buf, isLm);
        free(buf);
        for (const [n, g] of m) ready.set(n, g);
        return m;
      }, prio, epoch);
    })().catch((e) => { console.warn("game assets:", e.message); return new Map(); }));
  }
  return packs.get(pack);
}

const full = new Map(); // name → its whole lod.json entry (every level; kit assets), once lod.json is in
/** lod.json (promise; null when kit.json names none or it cannot be read); fills lodFull's table. */
export async function lodTable() {
  const k = await manifest();
  return k?.lod ? (lodMan ??= E().fetch(url(k.lod)).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((m) => {
    for (const [n, e] of Object.entries(m?.assets || {})) if (e.kind === "kit") full.set(n, e);
    return m;
  })) : null;
}
const levelP = new Map(); // level file → promise (fetched once)
const onLevel = new Set();
/** fn() after each level file lands (world.js re-buckets its instances); returns the unsubscribe. */
export function onLevels(fn) { onLevel.add(fn); return () => onLevel.delete(fn); }
/** Whether `name`'s level lv is in; if not, starts fetching the one file that holds it (that pack's level lv, every
 * asset of the pack at once) and returns false. Levels the asset does not have count as in. */
export function needLevel(name, lv) {
  if (!lv) { if (ready.has(name)) return true; const p = packOf(name); if (p) loadPack(p).then(() => { for (const f of onLevel) f(); }); return !p; } // (LOD0: the pack itself)
  if (ready.has(`${name}@${lv}`)) return true;
  const e = full.get(name), l = e?.lods.find((x) => x.level === lv);
  if (!l) return true;
  if (!levelP.has(l.file)) levelP.set(l.file, loadLevel(e.pack, l.file, lv).then(() => { for (const f of onLevel) f(); }).catch((x) => console.warn("game assets: LOD", l.file, x.message)));
  return false;
}
/** Settles when `name`'s level lv has been fetched (or failed); needLevel starts it. */
export const levelDone = (name, lv) => levelP.get(full.get(name)?.lods.find((x) => x.level === lv)?.file) || Promise.resolve();
/** Every level fetch started so far, settled (tests, the payload count). */
export const levelsIdle = async () => { let n; do { n = levelP.size; await Promise.all(levelP.values()); } while (levelP.size !== n); };
/** The levels an asset has (lod.json), loaded or not: [0, 1, 2, 3] or fewer. */
export const levelsOf = (name) => full.get(name)?.lods.map((l) => l.level) || [0];

async function loadLevel(pack, f, lv) {
  const isLm = pack.startsWith("lma-"), epoch = isLm ? currentPackEpoch() : 0;
  return withPackSlot(async () => {
    const r = await E().fetch(url(f));
    if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
    const raw = await r.arrayBuffer();
    const buf = await gunzip(raw);
    free(raw);
    if (!buf) throw new Error("no DecompressionStream");
    const m = await parsePack(buf, isLm);
    free(buf);
    for (const [n, g] of m) {
      ready.set(`${n}@${lv}`, g);
      const e = full.get(n);
      if (e) lods.set(n, { ...e, lods: e.lods.filter((l) => l.level === 0 || ready.has(`${n}@${l.level}`)) });
    }
  }, isLm ? 2 : 3, epoch);
}

/** An asset's LOD entry ({radius, lods: [{level, screen, tris, …}]}, look/lod.js reads it) cut to the levels loaded so
 * far, or null (one level only). getAsset(`${name}@${level}`) gives a coarser level. */
export const lodEntry = (name) => { const e = lods.get(name); return e && e.lods.length > 1 ? e : null; };
/** The whole entry (every level the asset has, loaded or not), or null: the bands an instance should use. */
export const lodFull = (name) => { const e = full.get(name); return e && e.lods.length > 1 ? e : null; };

/** Load several packs at once (never rejects); resolves to the number of assets available. */
export async function loadKit(list) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(2, list.length) }, async () => {
    while (i < list.length) await loadPack(list[i++]);
  }));
  return assetNames().length;
}

/** The paint patch for a vertex shader: tinted parts × the instance paints (paintA/paintB attributes, as world.js
 * instanced() adds them), plus per-vertex PBR roughness/metalness (attribute rm, defaulting to 0.8/0.0 when absent).
 * Chain it into another onBeforeCompile (e.g. world.js holed()) when needed. */
export const RMU = { uHasRm: { value: 0 } };
export const LAMPU = { uHasLamp: { value: 0 }, uLamps: KIT_NIGHT.uLamps, uPoliceBeacon: { value: 0 } };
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
    prev?.call(this, r, sc, c, g, o, grp);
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
vLamp = uHasLamp > 0.5 ? lamp : 0.0;
vLampSide = position.x;
#ifdef USE_BATCHING
{ int bIdx = int(getIndirectIndex(gl_DrawID));
  ivec2 bUv = ivec2((bIdx & 1023) * 4, bIdx >> 10);
  vec3 bPA = texelFetch(uBatchData, bUv, 0).rgb;
  vec3 bPB = texelFetch(uBatchData, bUv + ivec2(1, 0), 0).rgb;
  vColor.rgb *= tint < 0.5 ? vec3(1.0) : tint < 1.5 ? bPA : bPB; }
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
if (vLamp > 0.5) {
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
export function lodPatch(s) {
  Object.assign(s.uniforms, LODU);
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
  float fi = lf.y > 1.5 ? clamp((d - lf.x) / (lf.y - lf.x), 0.0, 1.0) : 1.0;
  float fo = lf.w > 1.5 ? clamp((d - lf.z) / (lf.w - lf.z), 0.0, 1.0) : 0.0;
  fi = mix(fi, step(0.5, fi), uLodRest); fo = mix(fo, step(0.5, fo), uLodRest);
  vLodT = fo > 0.0 ? -fo : fi; }`;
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
/** The wind patch (chain it into any onBeforeCompile of a plant's material; a geometry without `wind` must not use it). */
export function windPatch(s) {
  Object.assign(s.uniforms, { uWindTime: WIND.uWindTime, uWindStrength: WIND.uWindStrength, uWindDir: WIND.uWindDir });
  const folPbr = s.defines?.KIT_FOL_PBR !== undefined && s.fragmentShader.includes("#include <map_fragment>") && !s.fragmentShader.includes("KIT_IMP");
  if (folPbr) Object.assign(s.uniforms, FOL_PBR);
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 wind;\nuniform float uWindTime;\nuniform float uWindStrength;\nuniform vec2 uWindDir;" + (folPbr ? "\nvarying vec4 vFolInfo;" : ""))
    .replace("#include <begin_vertex>", "#include <begin_vertex>\n" + (folPbr ? "vFolInfo = vec4(position, step(0.02, wind.y));\n" : "") + WIND_V + (s.vertexShader.includes("varying float vLeaf;") ? "\nvLeaf = max(vLeaf, step(0.01, wind.y));\nvPlant = 1.0;" : ""));
  if (s.vertexShader.includes("varying float vLeaf;")) { // a plant's limbs and trunk too fade with its leaves round the eye and on the sightline to the player
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float vPlant;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vPlant;").replace("if (vLeaf > 0.5) { // leaves dissolve", "if (vLeaf > 0.5 || vPlant > 0.5) { // leaves dissolve");
  }
  // (a leaf is what flutters, wind.y, whatever its colour: a phượng's or a sấu's winter crown is not green, and the
  // crown fade round the camera, world/materials.js holed, missed it: the camera sat inside a beige canopy)
  // leaf cards are two-sided and carry normals out of the crown: the back face keeps the front's normal
  s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n#ifdef DOUBLE_SIDED\nnormal *= faceDirection;\n#endif");
  // impostors (KIT_IMP, tools/blender/impostor.py): the render is tint-neutral and its alpha the tint code per texel
  // (0.6 keep, 0.8 paint A, 1.0 paint B; below 0.45 cut), so a far tree keeps its instance paints (bloom, cherries)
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
vPA = paintA; vPB = paintB;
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
{ float ta = texture2D(map, vMapUv).a; diffuseColor.a = step(0.45, ta);${paints ? "\n  diffuseColor.rgb *= ta > 0.9 ? vPB : ta > 0.7 ? vPA : vec3(1.0);" : ""} }
#endif${folPbr ? `
#ifdef USE_MAP
float _folLeaf = step(0.5, vFolInfo.w);
float _folBark = (1.0 - _folLeaf) * step(0.040, vMapUv.x) * (1.0 - step(0.063, vMapUv.x)) * (1.0 - step(0.188, vMapUv.y));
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
    for (const m of t.users) { m.map = x; m.needsUpdate = true; }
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
let depthM = null;
/** The shadow material of every plant: the wind, and the card's map and alphaTest (three copies them from the mesh's). */
export function plantDepth() {
  if (!depthM) { depthM = new MeshDepthMaterial(); depthM.onBeforeCompile = windPatch; depthM.customProgramCacheKey = () => "kitwind"; }
  return depthM;
}
/** A plant's material made from `base` (kitMaterial, or a caller's own: world.js, countrydraw.js): base + the wind,
 * and for leaf cards (uv) the atlas map (the impostor render for a last level), alphaTest, two-sided. Missing map =
 * the vertex colours. Other geometry: base itself. */
export function plantMat(g, base) {
  const key = g.attributes.uv ? g.userData?.impostor || "fol" : "";
  const isFolAtlas = key === "fol";
  if (!g?.attributes.wind || isFol.has(base) || (base.userData?.gm?.wind === WIND
      && (isFolAtlas ? !!base.userData.gm.folPbr : key ? !!base.userData.gm.imp : !base.userData.gm.folPbr && !base.userData.gm.imp))) {
    return base;
  }
  const by = fol.get(base) || new Map();
  fol.set(base, by);
  let m = by.get(key);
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
  m.onBeforeCompile = (s, r) => { ob.call(base, s, r); windPatch(s); };
  m.customProgramCacheKey = () => ck.call(base) + (isFolAtlas ? "|wind|folpbr" : "|wind");
  if (base.onBeforeRender) m.onBeforeRender = base.onBeforeRender;
  const baseGm = cloneGm(base.userData?.gm) || {};
  m.userData = { ...m.userData, gm: { ...baseGm, wind: WIND, ...(key && !isFolAtlas ? { imp: true } : isFolAtlas ? { folPbr: FOL_PBR } : {}) } };
  preserveGm(m);
  if (key) {
    const t = texOf(key); m.side = DoubleSide; m.alphaTest = 0.45; m.map = t.tex; t.users.add(m);
    if (!isFolAtlas) m.defines = { ...m.defines, KIT_IMP: "" };
    else m.defines = { ...m.defines, KIT_FOL_PBR: "" };
  }
  track(m);
  base.addEventListener("dispose", () => { m.dispose(); texs.get(key)?.users.delete(m); });
  isFol.add(m); by.set(key, m);
  return m;
}
/** A mesh of a kit plant on any material: its plant material and shadow (no-op for other geometry). → the material. */
export function dress(o) {
  if (o.geometry?.attributes.wind) { o.material = plantMat(o.geometry, o.material); o.customDepthMaterial = plantDepth(); }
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
    const ms = src.userData?._mats;
    const mat = ms?.length ? (ms.length === 1 ? plantMat(g, ms[0]) : g.attributes.wind ? ms.map((m) => plantMat(g, m)) : ms) : plantMat(g, kitMaterial(matOpts));
    return { geometry: g, material: mat, depth: g.attributes.wind ? plantDepth() : undefined, kit: true };
  }
  return fallback ? { geometry: fallback(), material: kitMaterial(matOpts), kit: false } : null;
}

/** Map units from the camera to a tile → its kit models' level (the street tiles' and the country layer's life). */
export const KIT_LV = [[0.75, 0], [2.5, 1], [Infinity, 2]];
/** Past hideAt map units (stream.js setKitHide: the haze's far end, where the linear fog is opaque, plus a unit for the
 *  chase camera's offset) a tile's kit models are not drawn at all, so no pixel changes. By day the haze ends near the
 *  camera's far plane and little goes; at night (haze ~1.3 km) the Hà Nội start drops from 3.3 M to 1.5 M triangles
 *  (perf study 2026-12-07). The open country's wider haze (stream.js air) moves the hide out with it. */
export const HIDE = 9;
let hideAt = Infinity;
export const setKitHide = (u) => { hideAt = u; };
export function relevel(e, d) {
  const lv = d >= hideAt ? HIDE : KIT_LV.find(([r]) => d < r)[1];
  if (e.lv === lv || !e.kit) return;
  for (const im of e.kit) im.visible = lv !== HIDE;
  if (lv === HIDE) { e.lv = lv; return; } // (the level they had stays: shown again as it was, then relevelled)
  for (const im of e.kit) {
    const name = im.userData.model, l = Math.max(0, ...(lodFull(name)?.lods.map((x) => x.level).filter((x) => x <= lv) || [])), want = l ? `${name}@${l}` : name; // (the coarsest level it has up to lv)
    if (l && !needLevel(name, l)) return; // (not in yet)
    const a = getAsset(want);
    if (!a || a.geometry.index === im.geometry.index) continue;
    for (const k of ["paintA", "paintB"]) if (im.geometry.attributes[k]) a.geometry.setAttribute(k, im.geometry.attributes[k]);
    a.geometry.userData = { ...a.geometry.userData, own: true, painted: true }; // (own: detail/draw.js drop disposes it; painted: stream.js drop disposes it without freeing the kit level's shared arrays)
    im.geometry = a.geometry; // (no dispose: the paints' buffers live on the GPU only; the bounds stay LOD0's)
  }
  for (const im of e.kit) im.castShadow = lv === 0;
  e.lv = lv;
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

/** The kit.json entry of a loaded asset (size, min, landmark, night…), else null. */
export const assetInfo = (name) => (ready.has(name) ? kitNow?.assets?.[name.split("@")[0]] || {} : null);

/** Names loaded so far. */
export const assetNames = () => [...ready.keys()].filter((n) => !n.includes("@")); // (not the LOD levels)

/** URL of a file under web/assets/game (the landmark detail atlas, lmdraw.js). */
export const assetURL = (p) => url(p);
