// G5a / humans: rigged, near-realistic people (MakeHuman CC0 bodies, smooth skinning, LOD0 + LOD1) and drivable vehicles
// for the role-play mode, made in tools/blender/chars.py + humans.py and shipped as
// web/assets/game/chars/{people,vehicles}.glb.gz (gzip of KHR_mesh_quantization GLBs, no wasm decoder, so no CSP
// change) with the manifest chars/chars.json. Nothing loads until loadChars().
//
//   await loadChars();                                   // both files (never throws; null when unavailable)
//   const c = character("farmer", { paints: ["#4a4038", "#2a2622"], skin: "#b98460", hair: "short", hat: "hat_nonla" });
//   setCharQuality("clean");                             // "real" (PBR-ish) or "clean" (Lambert) for weak devices
//   scene.add(c.object); c.move(1.2);                    // idle / walk / run picked by speed (m/s), feet stay planted
//   c.play("talk"); c.play("farm");                      // any clip; props (hoe, shoulder pole, stick) follow the clip
//   frame: c.update(dt);                                 // = c.mixer.update(dt)
//   const v = vehicle("scooter", { paint: "#c8d4dc" }); mount(c, v);   // rider on the seat, `ride` pose
//   frame: v.update(dt, speed, steer);                  // wheels spin by distance / radius, front wheels / bars steer
//   const crowd = new Crowd(scene); crowd.add({ char: "vendor", x, y, z, yaw, speed });  crowd.update(dt, eye)
//
// Characters face +z, metres, origin between the feet. Clips are in place: move the object yourself at `speed`
// (character.move sets timeScale = speed / (clip speed × scale), the gait's stride then matches the ground).
// Seated clips put the root on a seat anchor: vehicles' `seat` / `seat2` nodes, or the top centre of the kit's
// stool_plastic (clip "sit", 0.30 m) on the ground.
import "./people/afar.js";
import { refetch } from "../../app/refetch.js";
import { newFlow, restJoints, stepFlow, strapAttr, swayAttr, swayPatch, writeFlow } from "./world/cloth.js";
import { byLevel, figureLevels } from "./world/levels.js";
import { WIND, getAsset, perMesh, waiting } from "./assets.js";
import { veiled } from "./measured/veil.js";
import { Box3, Sphere,
  AnimationMixer, Bone, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, DataTexture, Euler, FloatType, Group, InstancedBufferAttribute, InstancedMesh, LoopOnce, LoopRepeat, Matrix3,
  Matrix4, MeshDepthMaterial, MeshLambertMaterial, MeshStandardMaterial, NearestFilter, Quaternion, RGBAFormat, Skeleton, SkinnedMesh, Texture, Vector3, DoubleSide, TextureLoader,
  RepeatWrapping, SRGBColorSpace, WebGLRenderTarget, OrthographicCamera, Scene, Mesh, MeshBasicMaterial,
  HemisphereLight, DirectionalLight, PlaneGeometry, ShaderMaterial, InstancedBufferGeometry, Color,
  UniformsLib, UniformsUtils,
} from "../../vendor/three/three.module.js";
import { GLTFLoader } from "../../vendor/three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "../../vendor/three/addons/utils/SkeletonUtils.js";
import { mergeGeometries } from "../../vendor/three/addons/utils/BufferGeometryUtils.js";
import { gunzip } from "../../app/worldbin.js";
import { reducedMotion } from "../../app/motion.js";
import { preserveGm } from "./detail/mask.js";
import { angDiff, free, reflectance, turnTo } from "../../core/util.js";
import { ktxOK, ktxWait, loadKTX2, releaseTexCpu, disposeTexCpu, onKtxRendererChange, uploadSlowly, twinned } from "./world/ktx2.js";
import { NIGHT } from "./world/materials.js";
import { byMember } from "./world/cascades.js";
import { track, wear } from "./look/shade.js";
import { SERVICES } from "../../core/priority.js";
import { paint as paintBody } from "./veh_paint.js";
import { bodyHex } from "../street/fleet.js";
import { createVehicleDamage } from "./world/veh_damage.js";
import { vehicleWhole } from "./world/veh_whole.js";
import { npcLayer } from "./pose.js";
import { joints, limitsAt, within } from "./people/limits.js";
const YEARS = { child: 8, elderly: 72 }, aged = (c) => { c.object.userData.limits = limitsAt(YEARS[c.spec?.role]); return c.object; };
import { loadRise } from "./rise.js";
import { attachVehLights } from "./world/veh_lights.js";
import { attachVehiclePlates, dropVehiclePlates } from "./world/plates.js";
import { attachVehicleBadges, fitBoard, frontAt, getLiveryDecalMaterial, probeVehicleBodyLayout, roofAt } from "./world/veh_badges.js";
import {
  acquireCatalogVehicle,
  bindCatalogBridge,
  catalogManifest,
  catalogSpec,
  catalogStats,
  catalogVehicleIds,
  configureCatalog,
  hasCatalogVehicle,
  invalidateCleanCatalog,
  isCatalogVehicleReady,
  loadCatalogManifest,
  loadCatalogVehicle,
  registerPoolPruner,
  trimCatalogLru,
  trueNormals,
} from "./vehicles_catalog.js";

import { newPeople } from "./people/switch.js";
import { fault } from "./registry.js";

let env = null; // {fetch, base}
const E = () => (env ??= { fetch: (...a) => refetch(...a), base: document.baseURI });
const url = (p) => new URL(`assets/game/chars/${p}`, E().base).href;
let man = null, lib = null, L = null; // L: the loaded library (sync access once loadChars() resolved)
let wantQ = null; // the look's tier when setCharQuality came before the load
let inFlightChars = 0, inFlightCards = 0;
const srgbToLin = (u) => (u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4);
const hexCache = new Map(), hex3 = (h) => hexCache.get(h) || hexCache.set(h, reflectance(h)).get(h);

/** A file of the new people (people/*.js). */
export const peopleFile = (f) => E().fetch(new URL(`assets/game/people/${f}`, E().base));

let told = null;
/** Only count the poses that go past a joint's end, moving nothing (f.after: with the limits on, what is still past) (people/limits.js; the count of tests). */
export const countJoints = (f) => { told = f; };
/** Tests (or a non-browser host) set fetch/base; resets the caches. */
export function configure(o) { env = { fetch: (...a) => refetch(...a), base: globalThis.document?.baseURI, ...o }; configureCatalog(o); man = null; lib = null; L = null; wantQ = null; inFlightChars = 0; inFlightCards = 0; lastVehEnv = null; texMan = null; texTier = null; texIsKtx = false; texHasNorm = false; texPendingKtx = false; texPendingNorm = false; faceIsKtx = false; faceLoaded.clear(); for (const s of FACE_SETS) { const ft = FACE_TEX[s]; ft._ktx = null; ft._hasNorm = false; } texSeq++; facesP = null; paintedCache.clear(); poseCache.clear(); bodyPoseCache.clear(); skinGeos.clear(); poseTex?.dispose(); poseTex = poseData = null; poseCap = poseCount = 0; POSE_U.tPose.value = dummyPoseTex; crowdMat = crowdSkinMat = crowdDepthMat = null; }
export const paintedCount = () => paintedCache.size;
/** Dispose and detach cached painted geometry copies not currently referenced by any live Character or Vehicle. */
export function prunePaintedCache() {
  const used = new Set();
  for (const c of live) {
    for (const m of c.meshes) if (m?.geometry) used.add(m.geometry);
    if (c.far?.whole) used.add(c.far.whole); // (what lies pressed under a hat comes back when the hat goes: people/hat.js)
    if (c.cards?.geometry) used.add(c.cards.geometry);
    if (c.faceMesh?.geometry) used.add(c.faceMesh.geometry);
    for (const o of c.propObjs.values()) if (o?.geometry) used.add(o.geometry);
  }
  for (const cr of crowds) {
    for (const pb of cr.propBatches.values()) if (pb.geo) used.add(pb.geo);
  }
  for (const v of liveVehicles) {
    v.object?.traverse?.((n) => { if (n.isMesh && n.geometry) { used.add(n.geometry); if (n.geometry.userData.of) used.add(n.geometry.userData.of); } });
  }
  for (const [k, g] of paintedCache) {
    if (used.has(g)) continue;
    const own = g.attributes.repaint ? "repaint" : g.userData?._ownColor ? "color" : null, ownAttr = g.attributes[own];
    for (const ak of Object.keys(g.attributes)) if (ak !== own) g.deleteAttribute(ak);
    g.setIndex(null);
    if (ownAttr) free(ownAttr.array);
    g.dispose();
    paintedCache.delete(k);
  }
}

/** chars.json (promise); null when it cannot be read. */
export function manifest() {
  return (man ??= E().fetch(url("chars.json")).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((m) => {
    if (!m) man = null; // (null: asked again next time)
    for (const c of Object.values(m?.clips || {})) if (c.file) c.lazy = true; // (a lazy part's clips (people-air): resident once loadPart(file) ingested it)
    return m;
  }));
}

const isCleanQ = () => (L?.quality || wantQ || autoQuality()) === "clean";

/** The bytes of a .glb.gz → its glTF; pictures decoded without a blob: address (the CSP forbids those). */
export async function parseGlbRaw(raw, skipTex = !globalThis.document || isCleanQ()) {
  const buf = await gunzip(raw);
  free(raw);
  if (!buf) throw new Error("no DecompressionStream");
  const loader = new GLTFLoader();
  if (!globalThis.document || skipTex) {
    loader.register(() => ({ name: "EXT_texture_webp", loadTexture: () => Promise.resolve(null) })); // (that name: in the place of the loader's own, which is asked first and makes a blob: address)
  } else if (typeof createImageBitmap === "function") {
    loader.register((parser) => ({
      name: "EXT_texture_webp", // (as above)
      loadTexture(textureIndex) {
        const json = parser.json;
        const texDef = json.textures?.[textureIndex];
        const srcIdx = texDef?.extensions?.EXT_texture_webp?.source
          ?? texDef?.extensions?.EXT_texture_avif?.source
          ?? texDef?.source;
        const srcDef = srcIdx !== undefined ? json.images?.[srcIdx] : null;
        if (!srcDef || srcDef.bufferView === undefined) return null;
        const mimeType = srcDef.mimeType || (texDef?.extensions?.EXT_texture_webp ? "image/webp" : "image/png");
        const directLoader = {
          isKTX2Loader: true,
          parse(bufferView, resolve, reject) {
            createImageBitmap(new Blob([bufferView], { type: mimeType }), { premultiplyAlpha: "none", colorSpaceConversion: "none" })
              .then((bmp) => {
                const tex = new Texture(bmp);
                tex.needsUpdate = true;
                resolve(tex);
              }, reject);
          },
        };
        return parser.loadTextureImage(textureIndex, srcIdx, directLoader);
      },
    }));
  }
  const gltf = await loader.parseAsync(buf, "");
  free(buf);
  trueNormals(gltf.scene);
  return gltf;
}

const bytes = async (file) => { const r = await E().fetch(url(file)); if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`); return r.arrayBuffer(); };
async function glb(file, skipTex = !globalThis.document || isCleanQ(), asked = bytes(file)) {
  let raw = await asked;
  const gltf = await parseGlbRaw(raw, skipTex);
  raw = null;
  return gltf;
}

/** A float copy of an attribute's first n components (dequantized). */
function f32(a, n = a.itemSize) {
  const out = new Float32Array(a.count * n);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = a.getComponent(i, k);
  return out;
}

function freeUnusedAttr(g, a) {
  if (!a?.array?.buffer) return;
  for (const k in g.attributes) if (g.attributes[k]?.array?.buffer === a.array.buffer) return;
  free(a.array);
}

/** COLOR_0 → "color" (3 floats) + "tint" (0 keep, 1 paint A, 2 paint B, 3 skin tone), as the kit's merge() layout.
 * Props and vehicles: a = tint / 2 (as the kit). People (people = true): a = (tint + 4 × mat) / 16, mat 0 hard,
 * 1 skin, 2 cloth, 3 hair → also a "mat" attribute (the real-quality shading). */
function prep(g, people = false) {
  const c = g.attributes.color;
  if (!c) {
    g.userData._tintMask = 0;
    const n = g.attributes.position?.count || 0;
    const rmSrc = g.attributes._rm;
    if (rmSrc) {
      g.setAttribute("rm", new BufferAttribute(f32(rmSrc, 2), 2));
      g.deleteAttribute("_rm");
      freeUnusedAttr(g, rmSrc);
    }
    const srcLamp = g.attributes._lamp || g.attributes._LAMP;
    if (srcLamp) {
      const lamp = new Uint8Array(srcLamp.count);
      for (let i = 0; i < srcLamp.count; i++) lamp[i] = Math.round(srcLamp.getComponent(i, 0) * 4);
      g.setAttribute("lamp", new BufferAttribute(lamp, 1, false));
      g.deleteAttribute("_lamp"); g.deleteAttribute("_LAMP");
      freeUnusedAttr(g, srcLamp);
    } else if (!people && n) {
      g.setAttribute("lamp", new BufferAttribute(new Uint8Array(n), 1, false));
    }
    return g;
  }
  const tint = new Uint8Array(c.count), mat = people ? new Uint8Array(c.count) : null;
  let tintMask = 0;
  for (let i = 0; i < c.count; i++) {
    const v = Math.round(c.getComponent(i, 3) * (people ? 16 : 2));
    const t = v & 3;
    tint[i] = t; if (t) tintMask |= 1 << t;
    if (people) mat[i] = v >> 2;
  }
  const col = f32(c, 3);
  for (let i = 0; i < col.length; i++) col[i] = srgbToLin(col[i]);
  g.setAttribute("color", new BufferAttribute(col, 3));
  freeUnusedAttr(g, c);
  g.setAttribute("tint", new BufferAttribute(tint, 1, false));
  g.userData._tintMask = tintMask;
  if (people) g.setAttribute("mat", new BufferAttribute(mat, 1, false));
  const rmSrc = g.attributes._rm;
  if (rmSrc) {
    g.setAttribute("rm", new BufferAttribute(f32(rmSrc, 2), 2));
    g.deleteAttribute("_rm");
    freeUnusedAttr(g, rmSrc);
  }
  const srcLamp = g.attributes._lamp || g.attributes._LAMP;
  if (srcLamp) {
    const lamp = new Uint8Array(srcLamp.count);
    for (let i = 0; i < srcLamp.count; i++) lamp[i] = Math.round(srcLamp.getComponent(i, 0) * 4);
    g.setAttribute("lamp", new BufferAttribute(lamp, 1, false));
    g.deleteAttribute("_lamp"); g.deleteAttribute("_LAMP");
    freeUnusedAttr(g, srcLamp);
  } else if (!people) {
    g.setAttribute("lamp", new BufferAttribute(new Uint8Array(c.count), 1, false));
  }
  return g;
}

/** A shallow geometry copy whose colours carry paints A/B and the skin tone (sRGB hex) on the tinted parts. One per
 * (geometry, paints, skin): the copies share the template's attributes, so none is ever disposed (that would drop the
 * shared GPU buffers) and the cache keeps their number bounded by the palettes instead of growing with every figure. */
const paintedCache = new Map();
function painted(g, a, b, skin) {
  const key = `${g.uuid}|${a}|${b}|${skin}`;
  let out = paintedCache.get(key);
  if (!out) paintedCache.set(key, (out = paint(g, a, b, skin)));
  return out;
}
/** Hair recoloured (the player's choice): each vertex keeps its shade relative to the mesh's mean, in the new colour. */
function hairTint(g, hex) {
  const key = `${g.uuid}|hair|${hex}`;
  let out = paintedCache.get(key);
  if (out) return out;
  out = paint(g);
  const base = g.attributes.color.array, n = base.length / 3, c = hex3(hex), col = new Float32Array(n * 3);
  let m = 0;
  for (let i = 0; i < n; i++) m += base[i * 3] * 0.2126 + base[i * 3 + 1] * 0.7152 + base[i * 3 + 2] * 0.0722;
  m = m / n || 1;
  for (let i = 0; i < n; i++) { const l = (base[i * 3] * 0.2126 + base[i * 3 + 1] * 0.7152 + base[i * 3 + 2] * 0.0722) / m; for (let k = 0; k < 3; k++) col[i * 3 + k] = Math.min(1, c[k] * l); }
  out.setAttribute("color", new BufferAttribute(col, 3));
  out.userData._ownColor = true;
  paintedCache.set(key, out);
  return out;
}
function paint(g, a, b, skin) {
  const out = new BufferGeometry();
  for (const k in g.attributes) out.setAttribute(k, g.attributes[k]);
  out.setIndex(g.index); out.boundingBox = g.boundingBox; out.boundingSphere = g.boundingSphere;
  if (g.userData?.levels) { out.userData.levels = g.userData.levels; out.setDrawRange(0, g.userData.levels[0]); }
  out.morphAttributes = g.morphAttributes; out.morphTargetsRelative = g.morphTargetsRelative;
  if ((!a && !b && !skin) || !g.userData?._tintMask || !g.attributes.color || !g.attributes.tint) return out;
  const base = g.attributes.color.array, t = g.attributes.tint.array, col = new Float32Array(base.length);
  const P = [null, a && hex3(a), b && hex3(b), skin && hex3(skin)];
  for (let i = 0; i < t.length; i++) {
    const p = P[t[i]];
    for (let k = 0; k < 3; k++) col[i * 3 + k] = p ? base[i * 3 + k] * p[k] : base[i * 3 + k];
  }
  out.setAttribute("color", new BufferAttribute(col, 3));
  out.userData._ownColor = true;
  return out;
}

/** The player's own colours over a figure whose clothes are baked into its texture ("real"): per vertex, cloth takes the
 * paint at the texture's brightness (folds and seams stay), skin the texture × the tone chosen. The `repaint` attribute is
 * [r, g, b, 2 cloth | 3 skin]; a mesh without it reads GL's default w = 1 and keeps its texture. */
function repainted(g, was, now) {
  if (!g.attributes.tint || now.every((h, i) => !h || h === was[i])) return g;
  const key = `${g.uuid}|re|${now}`;
  let out = paintedCache.get(key);
  if (out) return out;
  out = paint(g);
  const t = g.attributes.tint.array, re = new Float32Array(t.length * 4);
  const P = now.map((h, i) => {
    if (!h || h === was[i]) return null;
    const c = hex3(h), w = hex3(was[i]);
    return i < 2 ? [...c.map((v) => v / (w[0] * 0.2126 + w[1] * 0.7152 + w[2] * 0.0722 + REPAINT_LIFT)), 2] : [...c.map((v, k) => v / Math.max(w[k], 0.02)), 3];
  });
  for (let i = 0; i < t.length; i++) re.set(P[t[i] - 1] || [0, 0, 0, 1], i * 4);
  out.setAttribute("repaint", new BufferAttribute(re, 4));
  paintedCache.set(key, out);
  return out;
}
const REPAINT_LIFT = 0.03; // (a near-black cloth's own noise is not blown up into a light paint)
function repaintable(m) {
  if (!m || Array.isArray(m) || m.userData._repaint) return m;
  m.userData._repaint = true;
  m.userData.gm = { ...m.userData.gm, repaint: REPAINT_LIFT }; // (the WebGPU path: gpu.js)
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 repaint;\nvarying vec4 vRepaint;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRepaint = repaint;");
    swayPatch(s); veiled(s);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec4 vRepaint;")
      .replace("#include <map_fragment>", `#include <map_fragment>
      if (vRepaint.a > 2.5) diffuseColor.rgb *= vRepaint.rgb;
      else if (vRepaint.a > 1.5) diffuseColor.rgb = vRepaint.rgb * (dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)) + ${REPAINT_LIFT});`);
  };
  m.customProgramCacheKey = () => "people-baked";
  return m;
}

/** The character material for a quality: "real" (standard + the texture tier "m") or "clean" (Lambert + tier "m").
 * Without textures (before they arrive, or in node) both fall back to vertex colours. */
export const FACE_SETS = [
  "young_m_clean", "young_m_sharp", "mid_m_weathered", "mid_m_mustache", "elder_m",
  "young_f_soft", "young_f_makeup", "mid_f_warm", "elder_f", "child",
];
const FACE_SET = {
  m1: "young_m_clean", m_slim: "young_m_clean", m_ath: "young_m_sharp",
  m2: "mid_m_weathered", m_heavy: "mid_m_weathered", el_m: "elder_m",
  f1: "young_f_soft", f_slim: "young_f_soft", f_tall: "young_f_makeup",
  f2: "mid_f_warm", el: "elder_f", ch: "child",
};
const FACE_ID_SET = {
  face_m1: "young_m_clean", face_m2: "mid_m_weathered", face_m3: "young_m_sharp", face_m4: "young_m_clean",
  face_m5: "mid_m_weathered", face_m6: "mid_m_mustache", face_m7: "young_m_sharp", face_m8: "mid_m_mustache",
  face_f1: "young_f_soft", face_f2: "mid_f_warm", face_f3: "young_f_soft", face_f4: "young_f_makeup",
  face_f5: "young_f_makeup", face_f6: "mid_f_warm", face_f7: "young_f_soft",
  face_el: "elder_f", face_el_m: "elder_m", face_ch: "child",
};
const FACE_LEGACY = {
  young_m_clean: "young_m", young_m_sharp: "young_m",
  mid_m_weathered: "mid_m", mid_m_mustache: "mid_m", elder_m: "mid_m",
  young_f_soft: "young_f", young_f_makeup: "young_f",
  mid_f_warm: "mid_f", elder_f: "mid_f", child: "young_m",
};
const LEGACY_TO_FACE_SET = { young_m: "young_m_clean", young_f: "young_f_soft", mid_m: "mid_m_weathered", mid_f: "mid_f_warm" };
const BODY_FACE_FALLBACK = { m_slim: "face_m1", m_ath: "face_m1", m_heavy: "face_m2", el_m: "face_el", f_slim: "face_f1", f_tall: "face_f1" };
const FACE_TEX = Object.fromEntries(FACE_SETS.map((s) => [s, { tFace: { value: null }, tFaceN: { value: null }, uFace: { value: 0 } }]));
const normFaceSet = (s) => (s && FACE_TEX[s] ? s : LEGACY_TO_FACE_SET[s] || null);

function charMat(q, mode = "", faceSet = null) {
  const m = q === "clean" ? new MeshLambertMaterial({ vertexColors: true }) : new MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
  m.onBeforeCompile = (s) => texPatch(s, q === "real", mode, false, faceSet);
  m.customProgramCacheKey = () => "people-" + q + mode;
  if (mode === "face") { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; } // (wins the overlap band)
  m.userData.gm = { char: { mode, tex: TEX, quality: q, lamps: NIGHT, ...(faceSet ? { faceTex: FACE_TEX[faceSet] } : {}) } };
  return preserveGm(m);
}
// Shared texture uniforms (chars/tex, procedural + Blender bakes, tools/blender/chars_tex.py): skin detail in MakeHuman's UV layout,
// the fabric atlas (4 × 4 tiles, humans.FABRICS), macro garment Cloth+Multires folds, the hair strand atlas. uOn = 0 until loaded.
const TEX = { tSkin: { value: null }, tSkinN: { value: null }, tFab: { value: null }, tFabN: { value: null },
  tCloth: { value: null }, tClothN: { value: null }, tHair: { value: null }, uOn: { value: 0 },
  tFace: { value: null }, tFaceN: { value: null }, uFace: { value: 0 } };
const REP = "10.0"; // fabric repeats per UV unit
const VSH = "attribute float mat;\nattribute float _fab;\nvarying float vMat;\nvarying float vFab;\nvarying vec2 vUv2;\n";
const VSH_PACKED = "attribute vec3 aTag;\nvarying float vMat;\nvarying float vFab;\nvarying vec2 vUv2;\n";
const FSH = `varying float vMat;\nvarying float vFab;\nvarying vec2 vUv2;
uniform sampler2D tSkin; uniform sampler2D tSkinN; uniform sampler2D tFab; uniform sampler2D tFabN;
uniform sampler2D tCloth; uniform sampler2D tClothN; uniform sampler2D tHair; uniform float uOn;
uniform sampler2D tFace; uniform sampler2D tFaceN; uniform float uFace;
vec3 pnorm(vec3 n, vec3 p, vec2 uv, vec3 m) { // a tangent frame from screen derivatives (no tangent attribute)
  vec3 dp1 = dFdx(p), dp2 = dFdy(p); vec2 du1 = dFdx(uv), du2 = dFdy(uv);
  vec3 a = cross(dp2, n), b = cross(n, dp1);
  vec3 T = a * du1.x + b * du2.x, B = a * du1.y + b * du2.y;
  float k = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
  return normalize(mat3(T * k, B * k, n) * m);
}
vec2 fabUv(vec2 uv) { float t = mod(floor(vFab + 0.5), 16.0); return (fract(uv * ${REP}) + vec2(mod(t, 4.0), 3.0 - floor(t / 4.0))) / vec2(4.0, 4.0); }
vec4 fabTex(sampler2D tx, vec2 uv) { return textureGrad(tx, fabUv(uv), dFdx(uv * ${REP}) / vec2(4.0, 4.0), dFdy(uv * ${REP}) / vec2(4.0, 4.0)); }
`;
/** mode "": LOD0/LOD1 as is; "hide": LOD0 without its head skin (fab 16+: the face tier draws it); "face": the face tier
 * (head UVs: tFace / tFaceN instead of the body's skin maps). */
function texPatch(s, full, mode = "", packed = false, faceSet = null) {
  const FT = (mode === "face" && faceSet && FACE_TEX[faceSet]) || TEX;
  Object.assign(s.uniforms, TEX, { uLamps: NIGHT.uLamps });
  if (FT !== TEX) { s.uniforms.tFace = FT.tFace; s.uniforms.tFaceN = FT.tFaceN; s.uniforms.uFace = FT.uFace; }
  const SK = mode === "face" ? "tFace" : "tSkin", SKN = mode === "face" ? "tFaceN" : "tSkinN", ON = mode === "face" ? "uFace" : "uOn";
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n" + (packed ? VSH_PACKED : VSH))
    .replace("#include <begin_vertex>", `#include <begin_vertex>\n${packed ? "vMat = aTag.y; vFab = aTag.z;" : "vMat = mat; vFab = _fab;"} vUv2 = uv;`);
  swayPatch(s);
  s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
${s.fragmentShader.includes("uniform float uLamps;") ? "" : "uniform float uLamps;\n"}` + FSH)
    .replace("#include <color_fragment>", `#include <color_fragment>
      ${mode === "hide" ? "if (vMat < 1.5 && vFab > 6.0) discard;" : ""}
      float tRough = vMat < 0.5 ? 0.18 : vMat < 1.5 ? 0.6 : vMat < 2.5 ? 0.88 : vMat < 3.5 ? 0.95 : 0.82;
      if (vMat > 0.5 && vMat < 1.5 && ${ON} > 0.5) { vec4 t = texture2D(${SK}, vUv2); diffuseColor.rgb *= t.rgb * 1.44; tRough = t.a; }
      if (uOn > 0.5) {
        if (vMat > 0.5 && vMat < 1.5) { }
        else if (vMat > 1.5 && vMat < 2.5) {
          vec4 t = fabTex(tFab, vUv2); diffuseColor.rgb *= t.rgb; tRough = t.a;
          if (vFab < 15.5) diffuseColor.rgb *= texture2D(tCloth, vUv2).rgb;
        }
        else if (vMat > 2.5 && vMat < 3.5) { diffuseColor.rgb *= 0.75 + 0.35 * texture2D(tHair, vec2(fract(vUv2.x * 4.0), vUv2.y)).r; }
      }`);
  veiled(s); // (in a measured street: the sky and the lamps' light where the figure stands)
  if (!full) return;
  s.fragmentShader = s.fragmentShader
    .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = tRough;")
    .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
      if ((vMat > 0.5 && vMat < 1.5 && ${ON} > 0.5) || (uOn > 0.5 && vMat > 1.5 && vMat < 2.5)) {
        vec3 m = (vMat < 1.5 ? texture2D(${SKN}, vUv2).xyz : fabTex(tFabN, vUv2).xyz) * 2.0 - 1.0;
        if (vMat > 1.5 && vMat < 2.5 && vFab < 15.5) {
          vec3 mc = texture2D(tClothN, vUv2).xyz * 2.0 - 1.0;
          m = normalize(vec3(m.xy + mc.xy * 0.85, max(0.15, m.z * mc.z)));
        }
        ${mode === "face" ? `if (vFab > 2.0) { // aged faces: forehead lines, crow's feet, lines under the eyes (face UVs)
          float fv = 1.0 - vUv2.y; // (the GLB stores 1 − v)
          float fh = smoothstep(0.68, 0.74, fv) * (1.0 - smoothstep(0.86, 0.9, fv)) * sin(fv * 260.0);
          vec2 ec = vec2(abs(vUv2.x - 0.5) - 0.11, fv - 0.55); float r = length(ec), a = atan(ec.y, ec.x);
          float cf = (1.0 - smoothstep(0.02, 0.06, r)) * step(0.0, ec.x) * sin(a * 14.0);
          float ue = (1.0 - smoothstep(0.0, 0.04, abs(fv - 0.505))) * (1.0 - smoothstep(0.05, 0.1, abs(abs(vUv2.x - 0.5) - 0.06))) * sin(fv * 400.0);
          m.y += 0.3 * fh + 0.2 * ue; m.x += 0.25 * cf; }` : ""}
        normal = pnorm(normal, -vViewPosition, vUv2, normalize(m * vec3(1.0, 1.0, vMat < 1.5 ? 1.15 : 1.05)));
      }`)
    .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      { float dayK = 1.0 - 0.65 * uLamps;
        if (vMat > 0.5 && vMat < 1.5) { // skin: light bleeding under the surface (soft warm wrap lighting + rim)
          float rim = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.5);
          totalEmissiveRadiance += diffuseColor.rgb * (vec3(0.085, 0.036, 0.024) + vec3(0.18, 0.065, 0.035) * (0.35 + 0.65 * rim)) * (0.65 + 0.35 * dayK);
        } else if (vMat > 1.5 && vMat < 2.5) { // cloth: subtle sunlit silhouette rim separation
          float rimC = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.8);
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.05, 0.99, 0.90) * rimC * 0.14 * dayK;
        } else if (vMat > 2.5 && vMat < 3.5) { // hair: subtle matte edge sheen
          float rimH = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.2);
          totalEmissiveRadiance += vec3(0.035, 0.030, 0.025) * rimH * dayK;
        } }`);
}
/** Hair cards ("real", near figures): strand atlas alpha-tested, both sides, soft Kajiya–Kay-style highlight along the
 * strand (the tangent from the UV's v direction). */
let cardMat = null;
function cardMaterial() {
  if (cardMat) return cardMat;
  cardMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0, side: DoubleSide, alphaTest: 0.42 });
  cardMat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, TEX);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vUv2;\n")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvUv2 = uv;");
    swayPatch(s);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vUv2;\nuniform sampler2D tHair; uniform float uOn;\n")
      .replace("#include <alphatest_fragment>", `{ vec4 h = uOn > 0.5 ? texture2D(tHair, vUv2) : vec4(1.0, 1.0, 1.0, step(0.5, fract(vUv2.x * 40.0))); diffuseColor.rgb *= 0.62 + 0.3 * h.r; if (h.a < 0.42) discard; }`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        { vec3 p = -vViewPosition; vec3 Traw = dFdx(p) * dFdy(vUv2).y - dFdy(p) * dFdx(vUv2).y;
          float t2 = dot(Traw, Traw);
          if (t2 > 1e-10) {
            vec3 T = Traw * inversesqrt(t2), V = normalize(vViewPosition), H = normalize(V + normalize(vec3(0.3, 1.0, 0.4)));
            float th = dot(T, H); totalEmissiveRadiance += vec3(0.55, 0.5, 0.45) * pow(sqrt(max(0.0, 1.0 - th * th)), 120.0) * 0.035;
          } }`);
  };
  cardMat.customProgramCacheKey = () => "people-cards";
  cardMat.userData.gm = { hair: { tex: TEX } };
  return preserveGm(cardMat);
}
/** One loaded hair-card piece and its material, for the new bodies (people/figure.js). */
export const hairCard = (style, body) => ({ geo: L?.cards.get(`cards_${style}_${body}`), cap: L?.hair.get(`hair_${style}_${body}`), mat: cardMaterial() });
/** The face tier ("f": denser heads with lids, close-range face textures), loaded on the first face(true) in "real".
 * Resolves to Map(id → geometry) or null. */
let facesP = null, faceIsKtx = false;
const faceLoaded = new Set();
function loadFaceTex(faceSet = null) {
  if (faceSet) faceLoaded.add(faceSet);
  if (!globalThis.document) return;
  const sets = faceSet ? [faceSet] : [...faceLoaded];
  if (!sets.length) return;
  const seq = texSeq;
  Promise.all([ktxWait(), texLod()]).then(([, j]) => {
    if (texSeq !== seq) return;
    const t = j?.tiers?.f; if (!t) return;
    const ld = new TextureLoader(), ktx = ktxOK();
    const needNorm = (L?.quality || wantQ || autoQuality()) !== "clean";
    const webp = (k, srgb) => !t[k] ? Promise.resolve(null)
      : new Promise((res) => ld.load(url("tex/" + t[k].file), (x) => { if (srgb) x.colorSpace = SRGBColorSpace; x.anisotropy = 8; res(x); }, undefined, () => res(null)));
    const get = (k, srgb) => !t[k] ? Promise.resolve(null) : ktx
      ? loadKTX2(url("tex/" + t[k].file.replace(/\.webp$/, ".ktx2"))).then((x) => { if (texSeq !== seq) { disposeTexCpu(x); return null; } x.anisotropy = 8; x.userData = { ...x.userData, shared: true }; return releaseTexCpu(x, true); }).catch(() => webp(k, srgb))
      : webp(k, srgb);
    for (const s of sets) {
      const ft = FACE_TEX[s];
      if (!ft || (ft._ktx === ktx && (!needNorm || ft._hasNorm))) continue;
      ft._ktx = ktx;
      ft._hasNorm = needNorm;
      const leg = FACE_LEGACY[s] || "young_m";
      const ka = t[`face_${s}`] ? `face_${s}` : t[`face_${leg}`] ? `face_${leg}` : "face";
      const kb = t[`facen_${s}`] ? `facen_${s}` : t[`facen_${leg}`] ? `facen_${leg}` : "facen";
      Promise.all([get(ka, true), needNorm ? get(kb, false) : Promise.resolve(null)]).then(([a, b]) => {
        if (texSeq !== seq) { disposeTexCpu(a); disposeTexCpu(b); return; }
        if (!a || (needNorm && !b)) { disposeTexCpu(a); disposeTexCpu(b); if (ft._ktx === ktx) { ft._ktx = null; ft._hasNorm = false; } return; }
        if (ft.tFace.value !== a) disposeTexCpu(ft.tFace.value);
        if (ft.tFaceN.value !== b) disposeTexCpu(ft.tFaceN.value);
        ft.tFace.value = a; ft.tFaceN.value = b; ft.uFace.value = 1;
        if (s === "young_m_clean") { TEX.tFace.value = a; TEX.tFaceN.value = b; TEX.uFace.value = 1; }
        faceIsKtx = ktx;
      });
    }
  }).catch(() => {});
}
function loadFaces() {
  return (facesP ??= (async () => {
    const f = L.m.files.faces;
    if (!f) return null;
    const g = await glb(f.file), out = new Map();
    for (const o of g.scene.children) if (o.userData.kind === "face") {
      for (const [n2, i] of Object.entries(o.morphTargetDictionary || {})) o.geometry.morphAttributes.position[i].name = n2;
      out.set(o.userData.id, { geo: o.geometry, dict: o.morphTargetDictionary, prepped: false });
    }
    return out;
  })().catch((e) => { console.warn("game chars faces:", e.message); return null; }));
}

/** The texture files of a tier ("m" character detail, "f" face tier) as paths under web/assets/game/, from
 * chars/tex/lod.json (what loadTex / loadFaces fetch: the payload test asks this). */
let texMan = null;
const texLod = () => (texMan ??= E().fetch(url("tex/lod.json")).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j) => { if (!j) texMan = null; return j; }));
const TEX_KEYS = {
  m: ["skin", "skinn", "fabric", "fabricn", "cloth", "clothn", "hair"],
  f: [
    ...FACE_SETS.flatMap((s) => [`face_${s}`, `facen_${s}`]),
    ...["young_m", "young_f", "mid_m", "mid_f"].flatMap((s) => [`face_${s}`, `facen_${s}`]),
    "face", "facen",
  ],
};
export async function texFiles(tier) { const t = (await texLod())?.tiers?.[tier]; return t ? TEX_KEYS[tier].filter((k) => t[k]).map((k) => `chars/tex/${t[k].file}`) : []; }

/** Load the textures of a tier ("m") once, in the background (the people draw without them meanwhile). */
let texTier = null, texIsKtx = false, texHasNorm = false, texPendingKtx = false, texPendingNorm = false, texSeq = 0;
function loadTex(tier) {
  if (!globalThis.document) return;
  const wantNorm = tier !== "m" || (L?.quality || wantQ || autoQuality()) !== "clean";
  const wantKtx = ktxOK();
  if (texTier === tier && (texIsKtx || texPendingKtx || !wantKtx) && (!wantNorm || texHasNorm || texPendingNorm)) return;
  texTier = tier;
  texPendingKtx = wantKtx;
  texPendingNorm = wantNorm;
  const seq = ++texSeq;
  Promise.all([ktxWait(), texLod()]).then(([, j]) => {
    if (!j || texTier !== tier || texSeq !== seq) return;
    const needNorm = tier !== "m" || (L?.quality || wantQ || autoQuality()) !== "clean";
    const f = j.tiers[tier], ld = new TextureLoader(), ktx = ktxOK();
    const webp = (k, srgb) => new Promise((res) => ld.load(url("tex/" + f[k].file), (t) => { t.wrapS = t.wrapT = RepeatWrapping; if (srgb) t.colorSpace = SRGBColorSpace; t.anisotropy = 4; res(t); }, undefined, () => res(null)));
    const get = (k, srgb) => (!f[k] || (!needNorm && (k === "skinn" || k === "fabricn" || k === "clothn"))) ? Promise.resolve(null)
      : ktx ? loadKTX2(url("tex/" + f[k].file.replace(/\.webp$/, ".ktx2"))).then((x) => { if (texSeq !== seq) { disposeTexCpu(x); return null; } x.wrapS = x.wrapT = RepeatWrapping; x.anisotropy = 4; x.userData = { ...x.userData, shared: true }; return k !== "hair" ? releaseTexCpu(x, true) : x; }).catch(() => webp(k, srgb))
      : webp(k, srgb);
    return Promise.all(TEX_KEYS[tier].map((k) => get(k, k === "skin" || k === "fabric" || k === "cloth" || k === "hair"))).then((arr) => {
      const [a, b, c, d, cl, cln, e] = arr;
      if (!a || !c || texTier !== tier || texSeq !== seq) { for (const x of arr) disposeTexCpu(x); return; }
      for (const [k, t] of [["tSkin", a], ["tSkinN", b], ["tFab", c], ["tFabN", d], ["tCloth", cl], ["tClothN", cln], ["tHair", e]]) { if (TEX[k].value !== t) disposeTexCpu(TEX[k].value); TEX[k].value = t; }
      texIsKtx = ktx;
      texHasNorm = needNorm;
      TEX.uOn.value = 1;
    });
  }).catch(() => {}).finally(() => {
    if (texSeq === seq) { texPendingKtx = false; texPendingNorm = false; }
  });
}
/** Upgrade active WebP character textures to KTX2 once world.js sets the WebGL renderer. */
export function refreshCharTex() {
  if (!L || !ktxOK()) return;
  if (!texTier || !texIsKtx) loadTex(texTier || "m");
  if (facesP && !faceIsKtx) loadFaceTex();
}
onKtxRendererChange(() => {
  texTier = null; texIsKtx = false; texHasNorm = false; texPendingKtx = false; texPendingNorm = false; faceIsKtx = false; texSeq++;
  const old = new Set();
  for (const k of ["tSkin", "tSkinN", "tFab", "tFabN", "tCloth", "tClothN", "tHair", "tFace", "tFaceN"]) {
    if (TEX[k].value) old.add(TEX[k].value);
    TEX[k].value = null;
  }
  TEX.uOn.value = 0; TEX.uFace.value = 0;
  for (const s of FACE_SETS) {
    const ft = FACE_TEX[s];
    if (ft.tFace.value) old.add(ft.tFace.value);
    if (ft.tFaceN.value) old.add(ft.tFaceN.value);
    ft.tFace.value = ft.tFaceN.value = null; ft.uFace.value = 0; ft._ktx = null; ft._hasNorm = false;
  }
  for (const t of old) disposeTexCpu(t);
});
/** The device's default quality: "clean" on small / weak devices (the look stream's benchmark may call setCharQuality). */
function autoQuality() {
  const n = globalThis.navigator;
  return n && ((n.deviceMemory && n.deviceMemory <= 4) || (n.hardwareConcurrency && n.hardwareConcurrency <= 4)) ? "clean" : "real";
}
const live = new Set(); // characters alive (their material follows setCharQuality)
const crowds = new Set(); // live Crowd instances (update batch materials on setCharQuality)
const NO_PIECES = Object.freeze([]);
const liveVehicles = new Set(); // spawned vehicles alive (their materials follow setCharQuality)
const isVarMesh = (n) => /^_var_/.test(n.name) || /^_var_/.test(n.parent?.name || "");
export const VEH_RMU = { uHasRm: { value: 0 }, uHasLamp: { value: 0 }, uLamps: NIGHT.uDrive, uPoliceBeacon: { value: 0 }, uWear: { value: 0.5 } };
let lastVehEnv = null;
/** Current vehicle glass PBR material (MeshStandardMaterial tracked via shade.js), or null before loadChars(). */
export const glassMaterial = () => L?.glass || null;
/** Sync vehicle glass PBR envMap with the post system's PMREM environment texture. */
export function setVehicleEnv(tex) {
  lastVehEnv = tex || null;
  for (const g of [L?.glass, ...Object.values(L?.lens || {})]) if (g && g.envMap !== lastVehEnv) { g.envMap = lastVehEnv; g.needsUpdate = true; }
}
/** Set shared fallback police beacon phase (-1 blue .. 0 off .. +1 red). */
export function setPoliceBeacon(phase = 0) { VEH_RMU.uPoliceBeacon.value = phase; }

function vehMaterials(q, reuse = null) {
  const pane = (color, opacity) => {
    const glass = new MeshStandardMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      roughness: 0.05,
      metalness: 0.08,
      envMapIntensity: 1.35,
    });
    glass.userData.pbr = { roughness: 0.05, metalness: 0.08, env: 1.35 };
    if (lastVehEnv) glass.envMap = lastVehEnv;
    preserveGm(glass);
    track(glass);
    return glass;
  };
  const glass = reuse?.glass || pane(0x2a3238, 0.66), lens = reuse?.lens || { clear: pane(0xe8eef2, 0.14), red: pane(0x9c0d10, 0.82), amber: pane(0xc85a08, 0.82) }; // (windows: dark film, as nearly every car here wears it, the far copies' panes have the same tone; a lamp's glass: `lens` in its node's extras)
  const patchLamp = (mat, isReal) => {
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, VEH_RMU);
      const vDecl = [
        !s.vertexShader.includes("attribute vec2 rm;") && "attribute vec2 rm;",
        !s.vertexShader.includes("attribute float lamp;") && "attribute float lamp;",
        !s.vertexShader.includes("varying vec2 vRm;") && "varying vec2 vRm;",
        !s.vertexShader.includes("varying float vLamp;") && "varying float vLamp;",
        !s.vertexShader.includes("varying float vLampSide;") && "varying float vLampSide;",
        !s.vertexShader.includes("uniform float uHasRm;") && "uniform float uHasRm;",
        !s.vertexShader.includes("uniform float uHasLamp;") && "uniform float uHasLamp;",
      ].filter(Boolean).join("\n");
      const fDecl = [
        !s.fragmentShader.includes("varying vec2 vRm;") && "varying vec2 vRm;",
        !s.fragmentShader.includes("varying float vLamp;") && "varying float vLamp;",
        !s.fragmentShader.includes("varying float vLampSide;") && "varying float vLampSide;",
        !s.fragmentShader.includes("uniform float uLamps;") && "uniform float uLamps;",
        !s.fragmentShader.includes("uniform float uPoliceBeacon;") && "uniform float uPoliceBeacon;",
        !s.fragmentShader.includes("uniform float uWear;") && "uniform float uWear;",
      ].filter(Boolean).join("\n");
      s.vertexShader = s.vertexShader
        .replace("#include <common>", `#include <common>${vDecl ? "\n" + vDecl : ""}\n`)
        .replace("#include <color_vertex>", "#include <color_vertex>\nvRm = uHasRm > 0.5 ? rm : vec2(0.8, 0.0);\nvLamp = uHasLamp > 0.5 ? lamp : 0.0;\nvLampSide = position.x;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", `#include <common>${fDecl ? "\n" + fDecl : ""}\n`)
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
if (vLamp > 0.5) {
  vec3 vLc = vLamp < 1.5 ? vec3(3.0, 2.6, 1.8) * uLamps
    : vLamp < 2.5 ? vec3(2.2, 0.15, 0.10) * uLamps
    : vLamp < 3.5 ? vec3(2.4, 1.30, 0.12) * uLamps
    : (vLampSide < 0.0
      ? vec3(3.2, 0.12, 0.10) * max(0.0, uPoliceBeacon)
      : vec3(0.12, 0.45, 3.4) * max(0.0, -uPoliceBeacon));
  totalEmissiveRadiance += vLc;
}`)
        .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>
#ifdef STANDARD
roughnessFactor = clamp(vRm.x, 0.14, 1.0);
metalnessFactor = clamp(vRm.y, 0.0, 1.0);
#ifdef USE_AOMAP
vec3 vFine = texture2D(aoMap, vAoMapUv).rgb; // (tools/blender/bake.py: how open the place is, how rough, dust or wear)
float vDust = max(0.0, vFine.b * 2.0 - 1.0) * uWear, vWorn = max(0.0, 1.0 - vFine.b * 2.0) * uWear;
diffuseColor.rgb = mix(diffuseColor.rgb * mix(0.45, 1.0, vFine.r) * (1.0 + 0.5 * vWorn), vec3(0.26, 0.23, 0.19), vDust * 0.55);
roughnessFactor = clamp(mix(roughnessFactor * (0.5 + vFine.g), 0.88, max(vDust, vWorn * 0.6)), 0.14, 1.0);
#endif
#endif`);
    };
    mat.customProgramCacheKey = () => "chars-veh";
    const prev = mat.onBeforeRender;
    mat.onBeforeRender = function (r, sc, c, g, o, grp) {
      VEH_RMU.uHasRm.value = g?.attributes?.rm ? 1 : 0;
      VEH_RMU.uHasLamp.value = g?.attributes?.lamp ? 1 : 0;
      VEH_RMU.uPoliceBeacon.value = o?.userData?.policeBeacon ?? 0;
      VEH_RMU.uWear.value = o?.userData?.wear ?? 0.5;
      prev?.call(this, r, sc, c, g, o, grp); perMesh(r, this, VEH_RMU);
    };
    mat.userData.gm = { rm: VEH_RMU, lamp: VEH_RMU };
    preserveGm(mat);
    track(mat);
    return mat;
  };
  if (q === "clean") {
    return {
      veh: patchLamp(new MeshLambertMaterial({ vertexColors: true }), false),
      glass,
      lens,
    };
  }
  const veh = patchLamp(new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.0 }), true);
  return { veh, glass, lens };
}
/** The body paint of a vehicle by our own recipe with its fine maps over it: seams, treads, cast grain, rounded edges. The shapes and their colours stay as they are, so a dent, a scratch, fire and rewound time work on them as on any other; no tangents are stored: three takes them from the moved shape. */
function fineMaterial(normalMap, aoMap) {
  const m = vehMaterials("real", L || {}).veh;
  Object.assign(m, { normalMap, aoMap }); m.normalScale.set(1, -1); // (as its glTF loader does without tangents)
  m.userData.fine = true;
  return m;
}

function cloneTpl(entry) {
  const tmp = new Group();
  tmp.add(entry.root, entry.mesh);
  const t = cloneSkinned(tmp);
  tmp.remove(entry.root, entry.mesh);
  t.userData.id = entry.mesh.userData.id;
  return t;
}

/** Take a people part (tools/chars_split.py) into the library: its props, hair, cards and figures, storing each
 * figure with this part's own copy of the skeleton (`root`) so cloneTpl() clones on first Character instantiation. */
const hasEmbeddedPbr = (m) => !!m && (Array.isArray(m) ? m.some(hasEmbeddedPbr) : !!(m.map || m.normalMap || m.roughnessMap || m.metalnessMap));
const embeddedCharMats = new WeakMap();
function wrapEmbeddedPbr(m, g) {
  if (!m) return m;
  if (Array.isArray(m)) return m.map((item) => wrapEmbeddedPbr(item, g));
  let cached = embeddedCharMats.get(m);
  if (cached) return cached;
  const std = m.isMeshStandardMaterial ? m : new MeshStandardMaterial({
    color: m.color ?? 0xffffff, map: m.map ?? null, normalMap: m.normalMap ?? null,
    roughnessMap: m.roughnessMap ?? null, metalnessMap: m.metalnessMap ?? null,
    aoMap: m.aoMap ?? null, aoMapIntensity: m.aoMapIntensity ?? 1.0,
    emissiveMap: m.emissiveMap ?? null, emissive: m.emissive ?? 0x000000, emissiveIntensity: m.emissiveIntensity ?? 1,
    alphaMap: m.alphaMap ?? null, alphaTest: m.alphaTest ?? 0, transparent: !!m.transparent, side: m.side,
    roughness: m.roughness ?? 0.65, metalness: m.metalness ?? 0.0,
  });
  std.vertexColors = !std.map && !!g?.attributes?.color;
  std.envMapIntensity = 0.9;
  if (!std.aoMap && m.aoMap) { std.aoMap = m.aoMap; std.aoMapIntensity = m.aoMapIntensity ?? 1.0; }
  if (std.map) std.map.colorSpace = SRGBColorSpace;
  if (std.emissiveMap) std.emissiveMap.colorSpace = SRGBColorSpace;
  track(preserveGm(std));
  embeddedCharMats.set(m, std);
  return std;
}
bindCatalogBridge({ fineMaterial, parseGlbRaw, prep, hasEmbeddedPbr, wrapEmbeddedPbr, prunePaintedCache, getLib: () => L, getWantQ: () => wantQ || autoQuality() });
export {
  catalogManifest,
  catalogSpec,
  catalogStats,
  catalogVehicleIds,
  hasCatalogVehicle,
  isCatalogVehicleReady,
  loadCatalogManifest,
  loadCatalogVehicle,
  registerPoolPruner,
  trimCatalogLru,
};
function ingest(lb, p) {
  for (const c of p.animations) lb.clips.set(c.name, c);
  const root = p.scene.getObjectByName("root");
  const kids = [...p.scene.children];
  for (const o of kids) {
    const u = o.userData;
    if (u.kind === "prop") { prep(o.geometry); o.material = /^hat_helmet/.test(u.id) ? lb.matt : lb.plain; o.castShadow = true; lb.props.set(u.id, o); }
    if (u.kind === "hair") { prep(o.geometry, true); lb.hair.set(u.id, o.geometry); }
    if (u.kind === "cards") { prep(o.geometry, true); lb.cards.set(u.id, o.geometry); }
  }
  for (const o of kids) {
    const k = o.userData.kind;
    if (k !== "char" && k !== "lod1" && k !== "lod2") continue;
    const rawMat = o.material;
    prep(o.geometry, true);
    if (k === "char") figureLevels(o.geometry);
    if (k === "char" && hasEmbeddedPbr(rawMat)) {
      const pbrMat = repaintable(wrapEmbeddedPbr(rawMat, o.geometry));
      lb.charPbrMats.set(o.userData.id, pbrMat);
      o.material = lb.quality === "clean" ? lb.mat : pbrMat;
      o.userData._embeddedPbr = true;
    } else {
      o.material = lb.mat;
    }
    o.castShadow = true;
    o.bind(sided(o.skeleton), o.bindMatrix); splitSides(o.geometry, o.skeleton);
    for (const [n, i] of Object.entries(o.morphTargetDictionary || {})) o.geometry.morphAttributes.position[i].name = n;
    (k === "char" ? lb.chars : k === "lod1" ? lb.lod1 : lb.lod2).set(o.userData.id, { root, mesh: o });
  }
}

/** The files loadChars() fetches (chars.json `files` keys): skeleton + clips + props + LOD2, LOD1, the vehicles. */
export const BASE_FILES = ["people-base", "people-lod1", "people-lod1b", "people-lod1c", "people-lod1d", "people-lod1e", "people-lod1f", "people-lod1g", "people-lod1h", "people-lod1i", "people-lod1j", "people-lod1k", "vehicles"]; // (lod1*: tools/chars_split.py)
/** The files loadChar(id) adds: that character's LOD0 and its body's hair (chars.json `files` keys). */
export const charFiles = (m, id) => [`people-${id}`, `people-hair-${m.characters[id].body}`].filter((k) => m.files[k]);

/** Load the crowd library once (BASE_FILES: every clip, props, LOD1 / LOD2 figures, vehicles); the LOD0 figures come
 * per character with loadChar(id). Resolves to the library or null (logged once). */
export function loadChars() {
  return (lib ??= (async () => {
    const m = await manifest();
    if (!m) throw new Error("no chars.json");
    const keys = BASE_FILES.filter((k) => m.files[k]);
    const quality = wantQ || autoQuality();
    const mat = charMat(quality), plain = quality === "real"
      ? new MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.08 })
      : new MeshLambertMaterial({ vertexColors: true });
    const matt = plain.clone(); if (quality === "real") matt.roughness = 0.95; // (a helmet's flat visor: at 0.48 all of it is the sun's glare at once, a white bar over the eyes)
    for (const k of [plain, matt]) { k.onBeforeCompile = (s) => { swayPatch(s); veiled(s); }; k.customProgramCacheKey = () => "props-sway"; }
    const vm = vehMaterials(quality);
    const lb = { m, mat, plain, matt, veh: vm.veh, glass: vm.glass, lens: vm.lens, quality, chars: new Map(), lod1: new Map(), lod2: new Map(), hair: new Map(), cards: new Map(), props: new Map(), clips: new Map(), vehicles: new Map(), parts: new Map(), partQuality: new Map(), charPbrMats: new Map() };
    const riders = newPeople() && quality === "clean" ? import("./people/street.js").then((s) => { const files = s.farFiles(peopleFile); files.catch(() => {}); return [s, files]; }) : null; riders?.catch(() => {}); // (beside the library's own files: after them they kept everybody's figures back, five waits in a row)
    const asked = new Map(keys.map((k) => [k, bytes(m.files[k].file)])); for (const p of asked.values()) p.catch(() => {}); // (all 3 MB at once, read five at a time: a round that waited for the one before cost a computer without a graphics chip whole pictures)
    const loadOne = (k) => glb(m.files[k].file, undefined, asked.get(k)).then((g) => ({ ok: true, k, g }), (e) => ({ ok: false, k, e }));
    const CHUNK = 5;
    for (let i = 0; i < keys.length; i += CHUNK) {
      const batch = await Promise.all(keys.slice(i, i + CHUNK).map(loadOne));
      const bad = batch.find((r) => !r.ok);
      if (bad) throw bad.e;
      for (const { k, g } of batch) {
        if (k === "vehicles") {
          for (const o of g.scene.children) {
            if (o.userData.kind !== "vehicle") continue;
            o.traverse((n) => {
              if (!n.isMesh) return;
              const isGlass = /_glass$/.test(n.name);
              const rawMat = n.material;
              prep(n.geometry);
              if (!isGlass && hasEmbeddedPbr(rawMat)) {
                n.material = wrapEmbeddedPbr(rawMat, n.geometry);
                n.userData._embeddedPbr = true;
              } else {
                n.material = isGlass ? wear(vm.glass, (wantQ || quality) === "real") : vm.veh;
              }
              n.castShadow = !isGlass; n.receiveShadow = true; // (in the shade of a house or a tree a near vehicle shone as in the sun, its far copy did not)
            });
            lb.vehicles.set(o.userData.id, o);
          }
        } else {
          ingest(lb, g);
        }
      }
    }
    lb.props.set("prop_baton", batonMesh(plain)); m.props.prop_baton = { bone: "hand_R" };
    peopleFile("rise.bin.gz").then((r) => (r.ok ? loadRise(r) : null)).catch(() => {}); // (getting up; without it the plain way of pose.js)
    if (newPeople()) await import("./people/street.js").then(async (s) => {
      if (lb.quality !== "clean") { await s.farFigures(lb, peopleFile); lb.Street = s.Street; return; }
      const own = (m) => new Map([...m].map(([id, t]) => [id, { root: t.root, mesh: t.mesh.clone() }])), K = { lod1: own(lb.lod1), lod2: own(lb.lod2) }; await s.farFigures(K, peopleFile, false, (await riders)[1]); lb.rode = K;
    }).catch((e) => { console.warn("game people:", e.message); lb.fits = null; }); // (rode: on a weak computer only who rides, or rode, is a new person, as in the baked copies farther off: the older light figures' sleeves are webbed to the hip)
    L = lb;
    if (wantQ && wantQ !== lb.quality) setCharQuality(wantQ);
    else loadTex("m");
    return lb;
  })().catch((e) => { console.warn("game chars:", e.message); lib = null; return null; })); // (a failed load is tried again on the next call)
}

/** The traffic police's baton: 0.5 m, black and white bands, from the right hand along the arm and a little forward. */
function batonMesh(mat) {
  const g = mergeGeometries([0, 1, 2, 3, 4].map((i) => {
    const b = new BoxGeometry(0.032, 0.1, 0.032).translate(0, -0.05 - 0.1 * i, 0), c = i % 2 ? 0.8 : 0.02;
    return b.setAttribute("color", new BufferAttribute(new Float32Array(b.attributes.position.count * 3).fill(c), 3));
  }));
  g.userData._tintMask = 0;
  const o = new Mesh(g, mat); o.name = "prop_baton"; o.castShadow = true; o.position.set(0, -0.07, 0.02); o.rotation.x = -0.5;
  return o;
}

/** A character's LOD0 (+ its body's hair), fetched once on first need (the player, a near crowd member); resolves
 * true when character(id) can make its LOD0 figure. Needs loadChars() resolved (else false). */
export function loadChar(id) {
  if (!L) return Promise.resolve(false);
  if (L.chars.has(id)) return Promise.resolve(true);
  if (!L.m.characters[id]) return Promise.resolve(false);
  const lb = L;
  return Promise.all(charFiles(lb.m, id).map(loadPart)).then(() => lb.chars.has(id));
}

/** A people part (chars.json `files` key) into the library once: a character's LOD0 or hair, or people-air
 * (jump, fall, swim: fetched when the player first needs one); its clips play from then on. Resolves false without
 * loadChars() or on a failed fetch (tried again next time). */
export function loadPart(k) {
  const lb = L;
  if (!lb?.m.files[k]) return Promise.resolve(false);
  if (!lb.parts.has(k)) {
    const parseQ = isCleanQ() ? "clean" : "real";
    lb.parts.set(k, twinned(lb.m.files[k].ktx, parseQ === "clean", (light) => glb(light ? `tex/${k}.glb.gz` : lb.m.files[k].file, parseQ === "clean"), (n) => url(`tex/${k}_${n}.ktx2`)).then(async (g) => {
      if (parseQ === "real") await uploadSlowly(g.scene);
      ingest(lb, g);
      lb.partQuality?.set(k, parseQ);
      for (const c of Object.values(lb.m.clips)) if (c.file === k) c.lazy = false;
      return true;
    }).catch((e) => {
      console.warn("game chars:", e.message);
      lb.parts.delete(k);
      lb.partQuality?.delete(k);
      return false;
    }));
  }
  return lb.parts.get(k);
}
/** Whether a clip can play now (its part loaded). */
export const hasClip = (name) => !!L?.clips.has(name);

/** "real" or "clean" (weak devices): swaps the people's material, live characters included; before loadChars()
 * resolved, the quality it loads with (look/shade.js's tier, through mode.js). */
export function setCharQuality(q) {
  if (q !== "real" && q !== "clean") return;
  wantQ = q;
  if (!L || q === L.quality) return;
  const old = L.mat, oldV = L.veh, oldC = crowdMat, oldCS = crowdSkinMat;
  L.mat = charMat(q); L.quality = q;
  L.veh = vehMaterials(q, L).veh;
  crowdMat = crowdSkinMat = null;
  L.matHide?.dispose(); if (L.matFaces) for (const m of Object.values(L.matFaces)) m.dispose(); L.matHide = L.matFaces = null;
  loadTex("m");
  if (q === "real" && facesP) loadFaceTex();
  for (const c of live) {
    const f = c.faceOn; c.face(false);
    for (const m of c.meshes) m.material = (q === "clean" || !m.userData?._embeddedPbr) ? L.mat : (L.charPbrMats.get(c.id) || L.mat);
    if (c.mesh.userData?._embeddedPbr && c.pa) c.paints(...c.pa, c.skin);
    c.layers(); if (f) c.face(true);
  }
  const gw = wear(L.glass, q === "real");
  for (const v of L.vehicles.values()) v.traverse((n) => { if (n.isMesh && !isVarMesh(n) && !n.userData?._embeddedPbr) n.material = /_glass$/.test(n.name) ? gw : L.veh; });
  // (only what wore the shared body paint gets the new one: lamp cones, light pools and plates have their own materials,
  // and a cone in body paint is a black slab on the road)
  const body = [oldV, wear(oldV, true), wear(oldV, false)];
  for (const v of liveVehicles) v.object.traverse((n) => { if (n.isMesh) n.material = body.includes(n.material) || n.material.userData?.fine ? L.veh : wear(n.material, q === "real"); });
  for (const cr of crowds) { cr.setShadows?.(q !== "clean"); const cm = cr.gpuSkin ? crowdSkinMaterial() : crowdMaterial(); for (const b of cr.batches.values()) if (b.mesh) b.mesh.material = cm; }
  // (nobody is gone while the new ones' programs are built: admit.js draws them in what they wore, 8 s at most)
  for (const m of [L.mat, L.veh, crowdMat, crowdSkinMat]) if (m) m.userData.stead = true;
  setTimeout(() => { for (const m of [old, oldV, oldC, oldCS]) m?.dispose(); }, 10000);
  if (q === "real") {
    invalidateCleanCatalog();
    if (globalThis.document && L.partQuality) {
      const lb = L;
      for (const [k, pq] of [...lb.partQuality.entries()]) {
        if (pq !== "clean" || !k.startsWith("people-") || k.startsWith("people-hair-") || k === "people-air" || k === "people-base" || k.startsWith("people-lod1")) continue;
        lb.parts.delete(k);
        lb.partQuality.delete(k);
        loadPart(k).then((ok) => {
          if (!ok || L !== lb || lb.quality !== "real") return;
          const cid = k.slice("people-".length);
          const pbrMat = lb.charPbrMats.get(cid);
          if (!pbrMat) return;
          for (const c of live) {
            if (c.lod || c.id !== cid) continue;
            c.mesh.userData._embeddedPbr = true;
            c.mesh.material = pbrMat;
            if (c.pa) c.paints(...c.pa, c.skin);
          }
        });
      }
    }
  }
}
export const charQuality = () => L?.quality || null;

/** Clip name for a character after its aliases (the elder stoops: idle → idle_old …). */
export function clipFor(id, name) {
  const s = L?.m.characters[id];
  return s?.alias?.[name] || name;
}

/** m/s (reference size): the walk → run switch. A brisk walk to here (the player's 2.5 m/s walks: 3D-4; walk clip
 * 1.4 m/s → ≤ 2.3 ×, the stride still reads as a walk), a run above; the two blend over WALK_MAX ± GAIT_BLEND. */
export const WALK_MAX = 3.2, GAIT_BLEND = 0.3;
/** m/s (reference size): standing below IDLE_LO, striding fully from IDLE_HI (a start or a stop blends the two). */
export const IDLE_LO = 0.15, IDLE_HI = 0.6;
/** m/s (reference size): the run lengthens into the sprint between these (the player's 5 m/s run key a run, held on to
 * 7 m/s: live.js RUN / SPRINT; the cadence stays ~3.4 steps/s, the stride grows). */
export const RUN_LO = 5, RUN_HI = 8.5;
/** idle / walk / run for a speed in m/s (the character's scale applied) and the timeScale that keeps feet planted. */
export const gaitClip = (id, speed) => gaitOf(L.m, id, speed);
/** Pure (chars.json m): the clip plays exactly at the ground speed, timeScale = v / clip speed (no floor: a clip faster
 *  than the ground slides the feet), capped at GAIT_MAX where a walk would blur (walk below WALK_MAX 3.2 m/s: ≤ 2.3 × for the
 *  adults' walk; the elders' slow walk reaches 3.3 × only past 2.2 m/s, which no walker of the scenes does). */
export const GAIT_MAX = 3.5;
/** The dominant clip of gaitMix and its timeScale (far crowds draw one baked clip; tests). */
export function gaitOf(m, id, speed) {
  const g = gaitMix(m, id, speed), [name] = g.w.reduce((a, b) => (b[1] > a[1] ? b : a));
  return { name, timeScale: m.clips[name].speed ? g.hz * m.clips[name].duration : 1 };
}
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Pure: the locomotion blend for a speed (m/s, world): w [[clip, weight], …] (idle, walk, run, sprint after the character's
 * aliases; weights sum to 1) and hz, the gait cycles per second that keep the blended stride on the ground. Every
 * striding clip plays at timeScale hz × its duration from one shared phase (the clips all put the left foot down at
 * phase 0), so a start, a stop or a walk ↔ run change never mixes two gaits out of step and no clip outruns the ground. */
export function gaitMix(m, id, speed, k = null) {
  const s = m.characters[id], v = Math.abs(speed) / s.scale, al = (n) => s.alias?.[n] || n;
  const I = al("idle"), W = al("walk"), R = al("run"), P = m.clips[al("sprint")] ? al("sprint") : R;
  const kw = k ? k[0] : sstep(IDLE_LO, IDLE_HI, v), kr = W === R ? 0 : k ? k[1] : sstep(WALK_MAX - GAIT_BLEND, WALK_MAX + GAIT_BLEND, v);
  const ks = P === R ? 0 : k ? k[2] : sstep(RUN_LO, RUN_HI, v);
  const w = new Map([[I, 1 - kw]]), add = (n, x) => w.set(n, (w.get(n) || 0) + x);
  add(W, kw * (1 - kr)); add(R, kw * kr * (1 - ks)); add(P, kw * kr * ks);
  let st = 0, sw = 0, dom = m.clips[W], dw = -1; // (the blended stride: the striding clips' strides by weight)
  for (const [n, x] of w) { const c = m.clips[n]; if (!c.speed) continue; st += x * c.stride; sw += x; if (x > dw) { dw = x; dom = c; } }
  const stride = sw > 1e-9 ? st / sw : dom.stride;
  const hz = Math.min(v / stride, (GAIT_MAX * dom.speed) / dom.stride);
  return { w: [...w], hz, k: [kw, kr, ks] };
}
/** s: how fast the blend's weights follow the speed (a stop or a Shift goes through the blend zone in a frame or
 * two: the pose changes over ~0.1 s, never in one frame; the cadence follows the speed at once, feet planted). */
export const GAIT_TAU = 0.08;
/** The gait phase a stride starts from at a standstill: the left foot about mid-stance (walk 0.6, run 0.34 of a cycle
 * on the ground from 0), so the first frames change the idle pose least. */
export const GAIT_START = 0.25;
/** rad/s: how fast a crowd member turns to a new heading (a walker turning back on its sidewalk turns, never snaps). */
export const TURN_RATE = 9;

/** An action's fade multiplier now (0..1): above 0 while it still plays, fading in or out. */
const live01 = (a) => (a.isRunning() && a.weight > 0 ? a.getEffectiveWeight() / a.weight : 0);
const REACH = new Sphere(new Vector3(), 1.6);
/** A figure's mesh is drawn, seen or as a shadow, only where the figure can be: 1.6 m round its middle whatever its clip does (a person behind the camera cost as much as one before it). */
export function bounded(mesh, figure) { mesh.frustumCulled = true; mesh.intersectsFrustum = (f) => { const e = figure.matrixWorld.elements; REACH.center.set(e[12], e[13] + 0.9, e[14]); return f.intersectsSphere(REACH); }; }

/** Fade an action's weight from where it is (from, or its own now) to `to` over s seconds: fadeIn / fadeOut start at 0 / 1,
 *  so a clip faded back before its fade ended jumped. (three.js AnimationAction._scheduleFading, the vendored version's.) */
function fadeTo(a, s, to, from = live01(a)) { a._scheduleFading(s, from, to); }

const BUILD = [0.93, 1, 1.07]; // logic.js LOOK.build: slim, medium, broad (width only: the stride stays true)
const OPEN_CROWN_HATS = new Set(["hat_nonla"]);
const isGlassesProp = (id) => !!id && /^prop_(glasses|sunglasses)/i.test(id);
const specGlassesOf = (sp) => (sp?.props || []).find(isGlassesProp) || null;
const isEnclosingHat = (id) => !!id && !isGlassesProp(id) && !OPEN_CROWN_HATS.has(id);
const isMaleBody = (b) => b === "m1" || b === "m2" || b === "m_slim" || b === "m_ath" || b === "m_heavy" || b === "el_m";
const isFemaleBody = (b) => b === "f1" || b === "f2" || b === "f_slim" || b === "f_tall" || b === "el";
const faceCompatible = (fid, body, charId = "") => {
  if (!fid || !/^face_[a-z0-9_]+$/i.test(fid)) return false;
  if (fid === "face_ch") return body === "ch" || charId === "school_boy" || charId === "child";
  if (body === "ch") return false;
  if (isMaleBody(body)) return /^face_(m\d+|el_m)$/.test(fid);
  if (isFemaleBody(body)) return /^face_(f\d+|el)$/.test(fid);
  return true;
};

const STRAP_Y = { hat_nonla: -0.06, hat_sunhat: -0.06 }; // m below the hat's own origin: what hangs lower is its strap or ribbon

// The dress's panels turn where the legs do. A flap bone sits at the waist, but silk lies on belly and thigh: so the bone is
// carried round the hip joint and the knee as well as turned. PANEL_R: from the joint to the cloth, KNEE_Y: from the hip joint
// down to the knee (m, reference size), PANEL_TIE: how much of the leading leg's angle the other half takes.
const PANEL_R = 0.115, KNEE_Y = -0.373, PANEL_TIE = 0.2, SKIRT_LIE = 0.045, _pq = new Quaternion();
const FLAPS = ["flap_F", "flap_F2", "flap_B", "flap_B2"];
/** A skeleton with each panel's chain twice, one for its half over each leg (flap_FR …: the right one's): silk drapes over the
 *  leading thigh and falls back beside it. Made at load: the files have one chain. */
export function sided(sk) {
  if (sk.bones.some((b) => b.name === "flap_FR")) return sk;
  const at = (n) => sk.bones.findIndex((b) => b.name === n), B = [...sk.bones], I = [...sk.boneInverses]; if (at(FLAPS[0]) < 0) return sk;
  for (const n of FLAPS) {
    const o = sk.bones[at(n)], up = n.endsWith("2") ? B.find((b) => b.name === `${n.slice(0, -1)}R`) : o.parent; let b = up.children.find((c) => c.name === `${n}R`);
    if (!b) { b = new Bone(); b.name = `${n}R`; b.position.copy(o.position); up.add(b); }
    B.push(b); I.push(sk.boneInverses[at(n)].clone());
  }
  return new Skeleton(B, I);
}
/** The right half of the panels' weights goes to their own chain, the two run together over a few cm in the middle. */
export function splitSides(g, sk) {
  const names = sk.bones.map((b) => b.name), to = new Map(FLAPS.map((n) => [names.indexOf(n), names.indexOf(`${n}R`)])), J = g.attributes.skinIndex, W = g.attributes.skinWeight, P = g.attributes.position;
  if (g.userData._sided || !to.get(names.indexOf(FLAPS[0]))) return; g.userData._sided = true;
  const half = 0.55 * new Vector3().setFromMatrixPosition(new Matrix4().copy(sk.boneInverses[names.indexOf("thigh_L")]).invert()).x;
  for (let i = 0; i < J.count; i++) {
    let any = false; const e = []; for (let k = 0; k < 4; k++) { const j = J.getComponent(i, k), w = W.getComponent(i, k); if (!w) continue; const q = to.get(j); if (q === undefined) { e.push([j, w]); continue; }
      any = true; const t = Math.max(0, Math.min(1, 0.5 + P.getX(i) / half / 2)), l = t * t * (3 - 2 * t); if (l > 0) e.push([j, w * l]); if (l < 1) e.push([q, w * (1 - l)]); }
    if (!any) continue;
    e.sort((a, b) => b[1] - a[1]); e.length = Math.min(4, e.length); const sum = e.reduce((a, b) => a + b[1], 0); let first = 1; // (whole 255ths that add up to one: else the vertex shrinks toward the feet)
    for (let k = 3; k >= 0; k--) { const w = k ? Math.round(((e[k]?.[1] ?? 0) / sum) * 255) / 255 : first; first -= k ? w : 0; J.setComponent(i, k, e[k]?.[0] ?? 0); W.setComponent(i, k, w); }
  }
  J.needsUpdate = W.needsUpdate = true;
}
/** Turn bone o (rest: its place in its parent) by a (rad, forward) about (y, z) of its parent. */
function fold(o, rest, y, z, a) {
  const c = Math.cos(a), n = Math.sin(a), ey = rest.y - y, ez = rest.z - z;
  o.position.set(rest.x, y + ey * c + ez * n, z + ez * c - ey * n);
  o.rotation.set(-a, 0, 0);
}

class Character {
  /** o: {paints: [A, B], skin: "#hex", hair: style (player bodies), hairColor: "#hex" | null, hat: prop id | null, glasses: prop id | null, faceId: id | null, faceSet: set | null, build: 0..2, lod: 0 | 1} */
  constructor(id, o = {}) {
    const s = L.m.characters[id];
    this.id = id; this.spec = s; this.lod = o.lod || 0; this.kin = (o.rode && L.rode) || L; // (kin: whose light figure, fits and hats)
    if (this.lod === 1) this.kin.first?.(id);
    this.object = cloneTpl(this.tpl().get(id));
    this.object.scale.setScalar(s.scale);
    this.build = o.build ?? null;
    if (this.build != null) this.object.scale.x *= BUILD[this.build] || 1;
    this.object.traverse((n) => { if (n.isSkinnedMesh) this.mesh = n; });
    if (!this.lod) this.flow = newFlow();
    byLevel(this.mesh, (this.level = { seen: 0, cast: 0 })); // (the crowd lightens the ones farther off: Crowd.update)
    bounded(this.mesh, this.object); // (clips move limbs outside the bind-pose bounds)
    this.mesh.material = (!this.mesh.userData?._embeddedPbr || L.quality === "clean") ? L.mat : (L.charPbrMats.get(this.id) || L.mat);
    this.meshes = [this.mesh];
    this.hairMesh = null; this.hairColor = o.hairColor || null;
    if (!this.lod && s.swap_hair) this.setHair(o.hair || s.hair);
    this.hat = o.hat === undefined ? s.hat : o.hat; this.hatCol = o.hatCol || null; // (a rider's helmet: its own colour, not the shirt's)
    this.hatVisible = o.hatVisible !== false;
    this.hatNode = null;
    const specGlasses = specGlassesOf(s);
    this.glasses = o.glasses === undefined ? specGlasses : (o.glasses || null);
    this.faceId = (o.faceId && faceCompatible(o.faceId, s.body, id)) ? o.faceId : (s.face || `face_${s.body}`);
    this.faceSet = normFaceSet(o.faceSet)
      || normFaceSet(s.faceSet)
      || FACE_ID_SET[this.faceId]
      || FACE_SET[s.body]
      || "young_m_clean";
    this.skin = o.skin || s.skin;
    this.cardsAllowed = o.cards !== false;
    this._crowd = !!o.crowd;
    this.paints(...(o.paints || s.paints));
    this.mixer = new AnimationMixer(this.object);
    this.actions = new Map(); this.current = null; this.name = null; this.propObjs = new Map(); this.forcedProps = new Set();
    if (this.hat || this.glasses) this.showProps(null);
    live.add(this);
  }

  tpl() { return [L.chars, this.kin.lod1, this.kin.lod2][this.lod]; }

  _propGeo(p, g, a, b, skin) {
    const m = g.userData._tintMask || 0;
    if (!m || (!a && !b && !skin)) return g;
    const isHat = !isGlassesProp(p) && (p === this.hat || /^hat_|helmet/i.test(p));
    const ha = (m & 2) ? ((isHat && (this.hatCol || this.spec.hat_col)) || a) : null;
    const hb = (m & 4) ? b : null;
    const hs = (m & 8) ? skin : null;
    return (!ha && !hb && !hs) ? g : painted(g, ha, hb, hs);
  }

  /** A shared geometry of this figure with how far its cloth and hair can go (world/cloth.js), worked out once. */
  loose(g) {
    if (this.lod || g.attributes.sway) return g;
    this._rest ??= restJoints(this.mesh.skeleton);
    return swayAttr(g, this._rest.at, this._rest.names);
  }

  /** The air past this figure: the street's wind less its own speed (and its turn's), in its own frame (none in a car). */
  air(dt) {
    const e = this.object.matrixWorld.elements, q = this.flow, x = e[12], y = e[13], z = e[14], l = Math.hypot(e[8], e[10]) || 1, sx = e[8] / l, sz = e[10] / l; // (sx, sz: ahead)
    let vx = 0, vy = 0, vz = 0, turn = 0;
    if (q.at) {
      vx = (x - q.at[0]) / dt; vy = (y - q.at[1]) / dt; vz = (z - q.at[2]) / dt; turn = Math.asin(Math.max(-1, Math.min(1, sx * q.at[4] - sz * q.at[3]))) / dt; // (rad/s to its left)
      if (vx * vx + vy * vy + vz * vz > 3600) vx = vy = vz = turn = 0; // (put somewhere else)
    }
    q.at = [x, y, z, sx, sz];
    const seat = this.name ? L.m.clips[this.name]?.seat : null, k = seat === "car" ? 0 : 1, w = WIND.street, d = WIND.uWindDir.value, ax = (d.x * w - vx) * k, az = (d.y * w - vz) * k;
    stepFlow(q, [ax * sz - az * sx - Math.max(-4, Math.min(4, turn * 0.5)) * k, -vy * 0.6 * k, ax * sx + az * sz], dt);
    writeFlow(this.mesh.skeleton, q);
  }

  /** Repaint (paint A, paint B as #rrggbb; the skin tone stays unless given). */
  paints(a, b, skin = this.skin) {
    this.pa = [a, b]; this.skin = skin;
    const tplGeo = this.loose((this.lod === 1 && this.astride && this.kin.ride?.(this.id, this.astride)) || this.tpl().get(this.id).mesh.geometry);
    this.mesh.geometry = !(this.mesh.userData?._embeddedPbr && L.quality !== "clean") ? painted(tplGeo, a, b, skin)
      : this._crowd ? tplGeo : repainted(tplGeo, [...this.spec.paints, this.spec.skin], [a, b, skin]); // (the locals wear their baked clothes)
    if (this.propObjs) for (const [p, o] of this.propObjs) {
      const t = L.props.get(p);
      if (t) o.geometry = this._propGeo(p, t.geometry, a, b, skin);
    }
    if (this.faceMesh && this.faceSkin !== skin) { const on = true; this.face(false); this.face(on); }
    this.faceSkin = skin;
    this.layers();
  }

  /** "real" quality, near figures: hair cards for the current style (none under an enclosing hat; visible under nón lá, surgical cap, or glasses; none in clean). */
  layers() {
    const style = this.spec.swap_hair ? this.hairStyle : this.spec.hair;
    const hideCards = !!this.spec.headwrap || (this.hat && this.hatVisible && isEnclosingHat(this.hat));
    const key = this.cardsAllowed && !this.lod && L.quality === "real" && !hideCards ? `cards_${style}_${this.spec.body}` : null;
    if (key === this.cardsKey) return;
    this.cards?.removeFromParent(); this.cards = null;
    const g = key && L.cards.get(key);
    if (!g) {
      this.cardsKey = null;
      const part = key && L.m.hair?.[key]?.file;
      if (part && this._cardsWait !== key && (!this._crowd || L.parts.has(part) || inFlightCards < 2)) {
        this._cardsWait = key;
        const countFlight = this._crowd && !L.parts.has(part);
        if (countFlight) inFlightCards++;
        loadPart(part).then((ok) => {
          if (this._cardsWait === key) this._cardsWait = null;
          if (ok && live.has(this)) this.layers();
        }).finally(() => {
          if (countFlight) inFlightCards = Math.max(0, inFlightCards - 1);
        });
      }
      return;
    }
    this.cardsKey = key;
    this.loose(g);
    const h = new SkinnedMesh(this.hairColor ? hairTint(g, this.hairColor) : g, cardMaterial());
    h.bind(this.mesh.skeleton, this.mesh.bindMatrix);
    bounded(h, this.object); h.castShadow = true;
    this.mesh.parent.add(h); this.cards = h;
  }

  /** Gate close-range hair cards for crowd members (default true for player & standalone characters). */
  setCardsAllowed(on) {
    const next = !!on;
    if (this.cardsAllowed === next) return;
    this.cardsAllowed = next;
    this.layers();
  }

  /** A hair style from the manifest's `hairs` (the player's bodies only), or null for none. */
  setHair(style) {
    this.hairStyle = style;
    if (this.hairMesh) { this.hairMesh.removeFromParent(); this.meshes = [this.mesh]; this.hairMesh = null; }
    const g = style && L.hair.get(`hair_${style}_${this.spec.body}`);
    if (!g) return;
    this.loose(g);
    const h = new SkinnedMesh(this.hairColor ? hairTint(g, this.hairColor) : g, L.mat);
    h.bind(this.mesh.skeleton, this.mesh.bindMatrix);
    bounded(h, this.object); h.castShadow = true;
    this.mesh.parent.add(h);
    this.hairMesh = h; this.meshes = [this.mesh, h];
    if (this.cardsKey !== undefined) this.layers();
  }

  /** Update hair color tint on swapped hair + cards. */
  setHairColor(hex) {
    const next = hex || null;
    if (this.hairColor === next) return;
    this.hairColor = next;
    if (this.spec.swap_hair) this.setHair(this.hairStyle);
    this.cardsKey = undefined;
    this.layers();
  }

  /** Update build width index (0..2) or null. */
  setBuild(build) {
    this.build = build ?? null;
    const k = this.name && L.m.clips[this.name]?.seat ? 1 : this.spec.scale;
    const bx = this.build != null ? (BUILD[this.build] || 1) : 1;
    this.object.scale.set(k * bx, k, k);
  }

  /** A hat prop id (manifest `hats` or the character's own) or null. */
  setHat(id) { this.hat = id || null; this.showProps(this.name); this.layers(); }

  /** Toggle visibility of the worn head/hat accessory node without clearing `this.hat` (preserved across clip/look/seat changes). */
  setHatVisible(visible) {
    const next = !!visible;
    const changed = this.hatVisible !== next;
    this.hatVisible = next;
    this.showProps(this.name);
    if (changed && isEnclosingHat(this.hat)) this.layers();
    return this.hatVisible;
  }

  /** Set or clear head eyewear prop (`prop_glasses_rect`, `prop_glasses_round`, `prop_sunglasses`, or null). */
  setGlasses(id) {
    const next = id || null;
    if (this.glasses === next) return;
    this.glasses = next;
    this.showProps(this.name);
  }

  /** Override face mesh id and/or face texture set; refreshes active faceMesh if mounted. */
  setFace(faceId = undefined, faceSet = undefined) {
    const s = this.spec;
    const nextId = faceId === undefined ? this.faceId : ((faceId && faceCompatible(faceId, s.body, this.id)) ? faceId : (s.face || `face_${s.body}`));
    const nextSet = faceSet === undefined
      ? (faceId !== undefined ? (FACE_ID_SET[nextId] || FACE_SET[s.body] || "young_m_clean") : this.faceSet)
      : (normFaceSet(faceSet) || FACE_ID_SET[nextId] || FACE_SET[s.body] || "young_m_clean");
    if (nextId === this.faceId && nextSet === this.faceSet) return;
    this.faceId = nextId;
    this.faceSet = nextSet;
    if (this.faceMesh) { this.face(false); this.face(true); }
  }

  /** Force-show or clear an extra prop id (such as `prop_baton` on active police) over clip props. */
  setForcedProp(id, on) {
    if (on) { if (this.forcedProps.has(id)) return; this.forcedProps.add(id); }
    else { if (!this.forcedProps.has(id)) return; this.forcedProps.delete(id); }
    this.showProps(this.name);
  }

  action(name) {
    let a = this.actions.get(name);
    if (!a) {
      const clip = L.clips.get(name);
      if (!clip) throw new Error(`no clip "${name}"`);
      a = this.mixer.clipAction(clip);
      if (L.m.clips[name]?.loop === false) { a.setLoop(LoopOnce, 1); a.clampWhenFinished = true; } else a.setLoop(LoopRepeat, Infinity); // (a one-shot clip, the climb: held at its end)
      this.actions.set(name, a);
    }
    return a;
  }

  /** Cross-fade to a clip (aliases applied); returns its AnimationAction. */
  play(name, fade = 0.25) {
    name = clipFor(this.id, name);
    if (name === this.name && !this.mix) return this.current;
    const a = this.action(name), old = this.mix ? [...this.mix] : this.current ? [this.current] : [];
    const w = live01(a); // (a clip still fading out goes on from its pose and weight: a restart from 0 popped the limbs)
    if (!w) a.reset();
    if (fade <= 0) a.stopFading?.();
    a.setEffectiveTimeScale(1).setEffectiveWeight(1);
    for (const o of old) if (o !== a) { if (fade > 0) fadeTo(o, fade, 0); else o.stop(); }
    if ((old.length || w) && fade > 0) fadeTo(a, fade, 1, w);
    a.play();
    this.mix = null;
    return this.use(a, name);
  }

  use(a, name) {
    this.current = a;
    if (name !== this.name) { this.name = name; this.showProps(name); }
    // seated clips are made for the vehicles' and the stool's real seats: drawn at the reference size (scale 1)
    const k = L.m.clips[name].seat ? 1 : this.spec.scale, bx = this.build != null ? (BUILD[this.build] || 1) : 1;
    this.object.scale.set(k * bx, k, k);
    this.trunk();
    return a;
  }

  /** On a seat of any kind (its clip is one). */
  get sits() { return !!this.name && !!L.m.clips[this.name]?.seat; }

  /** Who sits is drawn at size 1 for the seat's sake, up to 9 cm too small: where a new person's far figure is seen, all above the hips has its true size and place (lift: how much higher the hips of that figure stand). */
  trunk(own = this.sits && (!this.follow || this.follow.off)) {
    const s = (this._spine ??= this.mesh.skeleton.bones.find((b) => b.name === "spine")), fit = this.kin.fits?.get(this.id); if (!s || !fit) return;
    const o = (s.userData.rest ??= s.position.clone()), k = own ? this.spec.scale : 1; s.scale.setScalar(k); s.position.copy(o).multiplyScalar(k); if (own) s.position.y -= fit.lift || 0;
  }

  /** Locomotion by speed (m/s, world units): idle, walk and run blended by gaitMix, the striding clips in one phase
   * (feet planted at any speed, through starts, stops and walk ↔ run). From another clip it cross-fades in `fade` s. */
  move(speed, fade = 0.25) {
    const enter = !this.mix;
    this.gv = Number.isFinite(speed) ? speed : 0;
    if (enter) { // (from a pose clip or nothing: that one fades out, the gait set fades in)
      if (this.current) { if (fade > 0) fadeTo(this.current, fade, 0); else this.current.stop(); }
      this.mix = new Set(); this.gk = null; this.fadeIn = this.current && fade > 0 ? fade : 0;
    }
    this.gait(0);
    return { name: this.name, timeScale: this.current.timeScale };
  }

  /** The gait blend at this.gv, its weights eased over dt (GAIT_TAU) toward the speed's. */
  gait(dt) {
    const t = gaitMix(L.m, this.id, this.gv).k, k = this.gk ||= [...t], e = 1 - Math.exp(-dt / GAIT_TAU);
    // (from a standstill the stride starts at GAIT_START: the left foot planted under the hips, as in the idle pose)
    if (k[0] < 0.01 && t[0] > k[0]) this.setPhase(GAIT_START);
    for (let i = 0; i < k.length; i++) k[i] += (t[i] - k[i]) * e;
    const g = gaitMix(L.m, this.id, this.gv, k), on = (a) => a.isScheduled() && a.enabled;
    // (the phase from a striding clip still playing: back from a pose before the gait faded out, the stride goes on)
    const ref = [...this.mix, ...this.actions.values()].find((a) => on(a) && L.m.clips[a.getClip().name].speed);
    const phase = ref ? ref.time / ref.getClip().duration : (this.phase0 ?? GAIT_START);
    let top = null, tw = -1;
    for (const [name, w] of g.w) {
      const a = this.action(name), c = L.m.clips[name];
      if (!this.mix.has(a) || !on(a)) {
        const w0 = live01(a); // (still fading out: picked up from its weight, not restarted)
        if (!w0) { a.reset(); if (c.speed) a.time = phase * c.duration; }
        a.play(); this.mix.add(a);
        if (this.fadeIn) fadeTo(a, this.fadeIn, 1, w0); else if (w0) a.stopFading();
      }
      a.weight = w; // (not setEffectiveWeight: a fade-in under way keeps going, scaled by this)
      a.timeScale = c.speed ? g.hz * c.duration * (this.gv < 0 ? -1 : 1) : 1; // (a negative speed: the stride backwards, feet planted)
      if (w > tw) { tw = w; top = name; }
    }
    this.fadeIn = 0;
    this.use(this.action(top), top);
  }

  /** The gait's phase (0..1, the left foot down at 0) for a character entering locomotion (a crowd member taking a
   * pooled figure picks up its stride where its far stand-in was). */
  setPhase(p) { this.phase0 = p; if (this.mix) for (const a of this.mix) { const c = a.getClip(); if (L.m.clips[c.name].speed) a.time = p * c.duration; } }

  /** Without the thing of this id: it lies in the street (social/load.js). */
  without(id) { if ((this.lacks || null) !== id) { this.lacks = id; this.showProps(this.name); } }

  showProps(name) {
    const c = name ? L.m.clips[name] : {};
    const specProps = (this.spec.props || []).filter((p) => !isGlassesProp(p));
    const want = new Set([...(c.props || []), ...specProps.filter((p) => c.keepProps || c.ground === "feet" && !c.seat && L.m.props[p]?.bone === "spine"), ...(this.forcedProps || [])]); want.delete(this.lacks); // (what hangs on the shoulder does not vanish when they stop to talk)
    if (this.hat) want.add(this.hat);
    if (this.glasses) want.add(this.glasses);
    const isHatProp = (id) => !!id && !isGlassesProp(id) && (id === this.hat || /^hat_|helmet/i.test(id));
    for (const p of want) {
      if (this.propObjs.has(p)) continue;
      const t = L.props.get(p);
      if (!t || !L.m.props[p]) continue;
      const bone = this.object.getObjectByName(L.m.props[p].bone);
      if (!bone) continue;
      const strap = !this.lod && STRAP_Y[p] && this.mesh.skeleton, bi = strap ? strap.bones.indexOf(bone) : -1; // (a strap or ribbon that hangs moves in the wind: the hat skinned to the head bone)
      if (bi >= 0) strapAttr(t.geometry, bi, STRAP_Y[p] / t.scale.y, 0.035 / t.scale.y);
      const o = bi >= 0 ? new SkinnedMesh(t.geometry, t.material) : t.clone();
      if (bi >= 0) { o.name = t.name; o.userData = { ...t.userData }; o.castShadow = true; bounded(o, this.object); o.position.copy(t.position); o.quaternion.copy(t.quaternion); o.scale.copy(t.scale); }
      o.geometry = this._propGeo(p, t.geometry, this.pa?.[0], this.pa?.[1], this.skin);
      if (L.m.props[p].bone === "head") { // hats and eyewear are made for the reference head: fit this body's height, width/depth & skull Z center
        const [dy, hs, dz = 0] = this.spec.hat_fit, top = L.m.rig.head_top - L.m.bones_rest.head[1];
        const zref = (L.m.rig.head_z ?? L.m.bones_rest.head[2]) - L.m.bones_rest.head[2];
        o.scale.multiplyScalar(hs); o.position.multiplyScalar(hs);
        o.position.y += top + dy - top * hs;
        o.position.z += zref + dz - zref * hs;
      }
      if (bi >= 0) { o.updateMatrix(); o.bind(strap, new Matrix4().copy(strap.boneInverses[bi]).invert().multiply(o.matrix)); }
      bone.add(o); this.propObjs.set(p, o);
    }
    for (const [p, o] of this.propObjs) o.visible = want.has(p) && (!isHatProp(p) || this.hatVisible);
    let hatNode = (this.hat && !isGlassesProp(this.hat) && this.propObjs.get(this.hat)) || null;
    const headBone = this.object.getObjectByName("head") || this.object.getObjectByName("Head");
    if (headBone) {
      for (const child of headBone.children) {
        if (isGlassesProp(child.name) || !/^hat_|helmet/i.test(child.name)) continue;
        if (!hatNode) hatNode = child;
        if (!this.propObjs.has(child.name)) child.visible = this.hatVisible;
      }
    }
    this.hatNode = hatNode;
  }

  /** The top of the head above the feet, in metres (the rig's head top at this body's scale): name plates and bubbles sit on it. */
  get top() { return L.m.rig.head_top * this.spec.scale; }

  /** Mixer, then the face (blinks every 2–6 s; smile and lips while talking: `expression(name, v)` sets one by hand)
   * and the áo dài panels' lower halves (a damped spring that lags the hinge and leans back with speed). */
  update(dt) {
    if (this.mix) this.gait(dt);
    if (this.jointUndo) { for (const [o, q] of this.jointUndo) o.quaternion.copy(q); this.jointUndo = null; }
    if (this.dollUndo) { for (const [o, q, P] of this.dollUndo) { o.quaternion.copy(q); o.position.copy(P); } this.dollUndo = null; }
    if (this.panelUndo) { for (const [o, q] of this.panelUndo) o.quaternion.copy(q); this.panelUndo = null; }
    if (this.undo) { for (const [o, q, y, p] of this.undo) { o.quaternion.copy(q); if (y != null) o.position.y = y; if (p) o.position.copy(p); } this.undo = null; }
    { const on = L.m.clips[this.name]?.seat === "motorbike" ? (this.ahead ? 2 : 1) : 0; if (on !== (this.astride || 0)) { this.astride = on; if (this.lod === 1 && this.kin.ride?.(this.id, on || 1)) this.paints(...(this.pa || [])); } } // (long clothes gathered round each leg, people/ride.js; 2: behind somebody)
    if (this.lod === 1 && !this.follow) this.kin.farHats?.(this); // (the far figure of a new person: its hats sit on that head, not on the older one)
    this.mixer.update(dt);
    if (this.flow && dt > 0) this.air(dt);
    this.layer?.(this, dt); // (a runtime layer over the clips: the player's figure, live.js; it lists what it changed in this.undo)
    if (this.doll) { const U = (this.dollUndo = []); this.doll((b) => U.push([b, b.quaternion.clone(), b.position.clone()])); } // (who falls: physics/doll.js)
    within(this.J ??= joints(aged(this)), (this.jointUndo = []), told?.after ? undefined : told, undefined, dt); if (told?.after) within(this.J, [], told); // (no joint past its end, whatever put it there)
    const m = this.mesh, d = m.morphTargetDictionary;
    if (d && m.morphTargetInfluences) {
      const I = m.morphTargetInfluences;
      this.blinkT = (this.blinkT ?? (0.35 + Math.random() * 3.5)) - dt;
      if (this.blinkT < 0) this.blinkT = 2 + Math.random() * 4;
      if (d.blink !== undefined) I[d.blink] = this.blinkT < 0.14 ? Math.sin((this.blinkT / 0.14) * Math.PI) : 0;
      const talking = this.name === "talk", tt = this.mixer.time;
      if (d.talk !== undefined && !this.expr?.talk) I[d.talk] = talking ? Math.max(0, Math.sin(tt * 11)) * Math.max(0, Math.sin(tt * 2.3 + 1)) * 0.8 : 0;
      if (d.smile !== undefined && !this.expr?.smile) I[d.smile] += ((talking || this.name === "sell" ? 0.45 : 0.08) - I[d.smile]) * Math.min(1, dt * 2);
      for (const k in this.expr || {}) if (d[k] !== undefined) I[d[k]] = this.expr[k];
      const fm = this.faceMesh;
      if (fm?.morphTargetDictionary) for (const k in d) { const j = fm.morphTargetDictionary[k]; if (j !== undefined) fm.morphTargetInfluences[j] = I[d[k]]; }
    }
    this.hang(dt);
  }

  /** The dress's, tunic's and long skirt's front and back panels for this frame's pose (after the mixer). */
  hang(dt) {
    if (this.panels === undefined) {
      const hasPanels = this.dress || this.id === "aodai" || this.id === "student_aodai" || this.id === "teacher_f" ||
        this.id === "chef" || this.id === "barista_waiter" || this.id === "barber_salon" || this.id === "artisan" ||
        this.id === "hmong_f" || this.id === "ede_f" || this.id === "thai_f" || this.id === "dao_f" ||
        this.id === "sunjacket_f" || this.id === "cham_f" || this.id === "monk" || this.id === "monk_khmer" || this.id === "tay_f";
      this.panels = hasPanels
        ? ["flap_F", "flap_B"].map((b) => ({ a: this.object.getObjectByName(b), b: this.object.getObjectByName(b + "2"), c: this.object.getObjectByName(b + "R"), d: this.object.getObjectByName(b + "2R"), x: 0, v: 0, rz: 0, prev: null })).filter((p) => p.a && p.b && p.c && p.d).map((p) => Object.assign(p, { a0: p.a.position.clone(), b0: p.b.position.clone() }))
        : [];
      this._panelIsAodai = this.dress || this.id === "aodai" || this.id === "student_aodai" || this.id === "teacher_f";
    }
    if (this.panels.length && dt > 0) {
      this._panelRig ??= {
        hips: this.object.getObjectByName("hips"),
        tL: this.object.getObjectByName("thigh_L"),
        tR: this.object.getObjectByName("thigh_R"),
        sL: this.object.getObjectByName("shin_L"),
        sR: this.object.getObjectByName("shin_R"),
      };
      const cdt = Math.min(dt, 0.05);
      const pos = this.object.getWorldPosition(_v);
      const rawDist = this.lastPos ? pos.distanceTo(this.lastPos) : 0;
      const teleport = rawDist > 1.5;
      const spRaw = (!this.lastPos || teleport) ? 0 : rawDist / Math.max(dt, 1e-4);
      const seatKind = this.name ? L?.m?.clips?.[this.name]?.seat : null;
      const isAodai = this._panelIsAodai;
      const inCabin = !isAodai || seatKind === "car" || seatKind === "stool_plastic";
      const onSeat = /motorbike|car|stool/.test(seatKind); // (she sits on the back panel)
      const sp = inCabin ? 0 : Math.min(spRaw, 12.0), fl = this.flow?.f || [0, 0, 0], fs = Math.hypot(...fl), push = inCabin ? 0 : fs / (fs * fs + 30); // (the air past it: world/cloth.js; back > 0 blows the panels back)
      const back = -fl[2] * push, across = fl[0] * push, gust = Math.min(1, fs * push);
      const tNow = this.mixer.time + (pos.x + pos.z) * 0.25;
      this.lastPos = (this.lastPos || new Vector3()).copy(pos);
      // silk hangs plumb (down as the hips have it), and the leading or trailing thigh and shin push it out
      const down = _v.set(0, -1, 0).applyQuaternion(this._panelRig.hips.getWorldQuaternion(_pq).invert()), plumb = Math.atan2(down.z, -down.y);
      const th = [0, 0], sh = [0, 0]; // each leg's thigh and shin (rad, forward)
      for (const [k, t, q] of [[0, this._panelRig.tL, this._panelRig.sL], [1, this._panelRig.tR, this._panelRig.sR]]) {
        if (!t || !q) continue;
        _v.set(0, -1, 0).applyQuaternion(t.quaternion); th[k] = Math.atan2(_v.z, -_v.y);
        _v.set(0, -1, 0).applyQuaternion(q.quaternion).applyQuaternion(t.quaternion); sh[k] = Math.atan2(_v.z, -_v.y);
      }
      const lt = Math.max(0, Math.min(1, (Math.min(th[0], th[1]) - 0.5) / 0.6)), lap = this.lap = lt * lt * (3 - 2 * lt); // (1: both thighs raised, she sits or squats)
      // somebody sits before her: the front panel is gathered in her lap, short of his back (m ahead of her hips)
      const o = isAodai && lap > 0.5 && this.ahead?.object?.getObjectByName("hips"); this.room = o ? Math.max(0.1, o.getWorldPosition(_v).distanceTo(this._panelRig.hips.getWorldPosition(new Vector3())) - 0.13) : this.astride ? 0.36 : null; // (alone at the bars it lies to near the knee: longer, it hung into the bike)
      this.panelUndo = [];
      for (let pi = 0; pi < this.panels.length; pi++) {
        const p = this.panels[pi], isFront = p.a.name === "flap_F", s = isFront ? 1 : -1;
        for (const o of [p.a, p.b, p.c, p.d]) this.panelUndo.push([o, o.quaternion.clone()]);
        if (teleport) { p.v *= 0.25; p.prev = null; }
        const most = isFront ? 2.2 : 0.95, thigh = Math.min(most, Math.max(th[0] * s, th[1] * s, plumb * s, 0)), shin = Math.max(sh[0] * s, sh[1] * s, plumb * s);
        const w = (p.prev === null || inCabin) ? 0 : Math.max(-6, Math.min(6, (thigh - p.prev) / Math.max(dt, 1e-4)));
        p.prev = thigh;
        const phase = tNow + pi * 1.4;
        const breeze = inCabin ? 0 : (Math.sin(this.flow ? this.flow.ph + pi * 1.4 : phase) * 0.05 + Math.sin((this.flow ? this.flow.ph * 2 : phase) + pi) * 0.025) * gust;
        // the swing of the lower half (it lags, blows with the air and never goes into the shins)
        const target = inCabin ? 0 : -w * 0.02 - s * back * (isFront ? 0.24 : 0.6) + breeze;
        if (inCabin) { p.x = 0; p.v = 0; p.rz = 0; }
        else {
          p.v += (54 * (target - p.x) - 10 * p.v) * cdt;
          p.x = Math.max(-0.2, Math.min(0.5, p.x + p.v * cdt));
          if (Math.abs(p.v) > 4) p.v = Math.sign(p.v) * 4;
        }
        const targetZ = inCabin ? 0 : Math.max(-0.10, Math.min(0.10, across * 0.16 + breeze * 0.4)); // (its left: toward +x)
        if (!inCabin) p.rz += (targetZ - p.rz) * Math.min(1, cdt * 8);
        for (const [k, hi, lo] of [[0, p.a, p.b], [1, p.c, p.d]]) { // the half over the other leg comes along half the way: it is one cloth
          const over = isAodai && !isFront && onSeat, sat = isAodai || isFront ? 0 : lap; let a = over ? -th[k] : Math.min(most, Math.max(th[k] * s, thigh * PANEL_TIE, plumb * s, 0)); // (she sits on it: forward under the thigh and what is left doubled back, nothing near the wheel)
          const leg = Math.max(sh[k] * s, plumb * s, shin > 0 ? shin * PANEL_TIE : -9) - (isAodai ? 0 : 0.06 * (1 - lap));
          let low = Math.max(a - 2.1, Math.min(a + (isFront ? 0.2 : isAodai ? 0.65 : 0.7), leg + Math.max(0, p.x)));
          if (over) low = a - 3.05; a += (th[k] * s - a) * sat; low += (sh[k] * s - low) * sat; // (a skirt is sat on: the back of it goes with the thighs)
          if (isAodai && isFront) { /* (silk lies on the leg, not in it: 1 cm clear at the hem) */ a += 0.018 * Math.min(1, a / 0.4); low += 0.018 * Math.min(1, a / 0.4); } fold(hi, p.a0, 0, 0, a * s); if (!isFront) hi.scale.x = over ? 0.55 : 1; if (over) hi.position.y += 0.015; // (what is under her lies between the thighs)
          fold(lo, p.b0, KNEE_Y - p.a0.y, (isFront ? 0 : -PANEL_R * (1 - sat)) - p.a0.z, (low - a) * s);
          if (!isAodai && isFront) lo.position.z -= SKIRT_LIE * Math.min(1, a / 0.4) * (1 - lap); // (heavy cloth lies on the raised knee and falls straight from it; standing it hangs plumb from the belly)
          lo.rotation.z = over ? 0 : p.rz; this.onPanel = isAodai && onSeat;
        }
      }
    }
  }

  /** The face tier for this figure (real quality only; the player, the character dialog and locals within ~6 m):
   * a denser head with lids and close-range textures replaces LOD0's head skin. Loads on first use. */
  face(on) {
    if (this.mesh?.userData?._embeddedPbr) { this.faceOn = false; return; }
    on = !!on && !this.lod && L.quality === "real";
    this.faceOn = on;
    if (!on) {
      if (this.faceMesh) { this.faceMesh.removeFromParent(); this.faceMesh = null; this.mesh.material = L.mat; }
      return;
    }
    if (this.faceMesh) return;
    loadFaces().then((F) => {
      const f = F?.get(this.faceId) || (this.spec.face && F?.get(this.spec.face)) || F?.get(`face_${this.spec.body}`) || F?.get(BODY_FACE_FALLBACK[this.spec.body]) || F?.get("face_m1");
      if (!f || !this.faceOn || this.faceMesh || L.quality !== "real") return;
      const fset = FACE_TEX[this.faceSet] ? this.faceSet : (FACE_SET[this.spec.body] || "young_m_clean");
      loadFaceTex(fset);
      L.matHide ??= charMat("real", "hide");
      L.matFaces ??= {};
      const mf = (L.matFaces[fset] ??= charMat("real", "face", fset));
      if (!f.prepped) { prep(f.geo, true); f.prepped = true; }
      const g = painted(f.geo, null, null, this.skin), m = new SkinnedMesh(g, mf);
      m.morphTargetDictionary = f.dict; m.morphTargetInfluences = new Array(Object.keys(f.dict || {}).length).fill(0);
      m.bind(this.mesh.skeleton, this.mesh.bindMatrix);
      bounded(m, this.object); m.castShadow = true;
      this.mesh.parent.add(m); this.faceMesh = m;
      this.mesh.material = L.matHide;
    });
  }

  /** Hold a face expression ("smile", "talk", "blink": 0..1), or release it with null. */
  expression(name, v) { (this.expr ||= {}); if (v == null) delete this.expr[name]; else this.expr[name] = v; }

  dispose() {
    this.gone = true; this.follow?.dispose(); this.follow = null;
    this.face(false);
    this.forcedProps?.clear();
    live.delete(this);
    this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.object);
    this.mesh.skeleton?.dispose(); // its bone texture (one per figure on the GPU; tools/perf_heap.py saw them pile up per scene)
    this.object.removeFromParent();
  }
}

/**
 * A new animated character (needs loadChars() resolved): {object, mesh, mixer, play, move, paints, setHair, setHat,
 * update, dispose}. o: {paints, skin, hair, hat, build} (see Character).
 */
export function character(id, o = {}) {
  if (!L) return null;
  if (!L.m.characters[id]) throw new Error(`no character "${id}"`);
  if (!(o.lod || L.chars.has(id))) { loadChar(id); return null; } // (its LOD0 streams in: loadChar(id).then(…) to retry)
  return new Character(id, o);
}

/** Character and vehicle ids, clip names. */
export const charIds = () => (L ? Object.keys(L.m.characters) : []);
export const hasChar = (id) => !!(L && id && L.m.characters?.[id]);
export const charSpec = (id) => (L && id ? L.m.characters?.[id] || null : null);
/** A prop (hat, helmet) as a thing of its own, off the head, or null. */
export const looseProp = (id, col = null) => { const p = L?.props.get(id)?.clone() || null; if (p && col && p.geometry.userData._tintMask & 2) p.geometry = painted(p.geometry, col, null, null); return p; }; // (col: a helmet's own colour)
export const hasProp = (id) => !!(L && id && (L.props.has(id) || L.m.props?.[id]));
export const isCharsLoaded = () => !!L;
export const vehicleIds = () => (L ? [...L.vehicles.keys()] : []);
export const clipNames = () => (L ? [...L.clips.keys()] : []);
/** The rig's numbers (chars.json rig: leg and arm lengths, ankle and hip heights, reference size). */
export const rig = () => L?.m.rig;
/** How large a figure is beside the reference one (a child 0.81). */
export const charScale = (id) => L?.m.characters[id]?.scale || 1;

/**
 * A drivable vehicle: {object, spec, wheels: [{node, r, steer}], steer (bikes: raked fork pivot), steering (cars: the
 * steering wheel), seats: {seat, seat2}, update(dt, speed, steerAngle), dispose()}. Speed in m/s along +z; steerAngle
 * in radians, positive = left (+x). Bike lean is the caller's (object.rotation.z).
 */
// Vehicle light assemblies (pools, lens flares, volumetric cones) live in world/veh_lights.js.


let varCache = null;
function byLamps(m, k) { m.onBeforeRender = function () { this.emissiveIntensity = k * NIGHT.uLamps.value; }; return m; }
function initVarCache() {
  if (varCache) return varCache;
  const decalPlaneGeo = new PlaneGeometry(1, 1);
  const taxiGeo = new BoxGeometry(0.46, 0.12, 0.18);
  const delivGeo = new BoxGeometry(0.40, 0.34, 0.42);
  const lidGeo = new BoxGeometry(0.42, 0.05, 0.44);
  const barGeo = new BoxGeometry(0.32, 0.08, 0.16);
  const ambCrossHGeo = new BoxGeometry(0.34, 0.03, 0.10);
  const ambCrossVGeo = new BoxGeometry(0.10, 0.03, 0.34);
  const busWingStripeGeo = new BoxGeometry(0.014, 0.24, 1.5);
  const motoMastGeo = new BoxGeometry(0.06, 0.24, 0.06);
  const motoBarGeo = new BoxGeometry(0.14, 0.09, 0.11);
  const motoFrontGeo = new BoxGeometry(0.08, 0.06, 0.05);
  // light boxes shine after dark with the street's lamps, never by day (one light for all: docs/STREET_COLOURS.md)
  const barR = track(preserveGm(new MeshStandardMaterial({ color: 0xd92b2b, emissive: 0xff2424, emissiveIntensity: 0.25, roughness: 0.28 })));
  const barB = track(preserveGm(new MeshStandardMaterial({ color: 0x2478e6, emissive: 0x2a88ff, emissiveIntensity: 0.25, roughness: 0.28 })));
  barR.onBeforeRender = function (r, sc, c, g, o) {
    const v = o?.userData?.policeBeacon ?? 0;
    this.emissiveIntensity = v > 0 ? 0.65 + 2.4 * v : 0;
  };
  barB.onBeforeRender = function (r, sc, c, g, o) {
    const v = o?.userData?.policeBeacon ?? 0;
    this.emissiveIntensity = v < 0 ? 0.65 + 2.4 * (-v) : 0;
  };
  varCache = {
    decalPlaneGeo, taxiGeo, delivGeo, lidGeo, barGeo, ambCrossHGeo, ambCrossVGeo,
    busWingStripeGeo, motoMastGeo, motoBarGeo, motoFrontGeo,
    taxiMat: byLamps(track(preserveGm(new MeshStandardMaterial({ color: 0xffd54f, emissive: 0x6b5208, roughness: 0.35 }))), 1),
    taxiCyanMat: byLamps(track(preserveGm(new MeshStandardMaterial({ color: 0x00a89c, emissive: 0x0a5e58, roughness: 0.30 }))), 1),
    whiteStripeMat: track(preserveGm(new MeshStandardMaterial({ color: 0xf4f1e8, roughness: 0.40 }))),
    delivMat: track(preserveGm(new MeshStandardMaterial({ color: 0x26994b, roughness: 0.48 }))),
    delivOrangeMat: track(preserveGm(new MeshStandardMaterial({ color: 0xd4691c, roughness: 0.48 }))),
    lidMat: track(preserveGm(new MeshStandardMaterial({ color: 0xf4f1e8, roughness: 0.42 }))),
    ambRedMat: track(preserveGm(new MeshStandardMaterial({ color: 0xd92626, roughness: 0.35 }))),
    motoMastMat: track(preserveGm(new MeshStandardMaterial({ color: 0x25282c, roughness: 0.45, metalness: 0.6 }))),
    barR,
    barB,
  };
  return varCache;
}

function addDoorDecals(parent, geo, mat, layout, { w, h, z = -0.04, yOffset = 0, xPad = 0.005, fit = null } = {}) {
  for (const sx of [-1, 1]) {
    if (fit) { // (a catalog model: laid on its doors, or none)
      const g = fitBoard(fit.object, fit.id, layout, sx, { w, h, y: layout.doorY + yOffset - 0.05, z }); // (under the door handles)
      if (g) parent.add(new Mesh(g, mat));
      continue;
    }
    const d = new Mesh(geo, mat);
    d.position.set(sx * (layout.doorHalfW + xPad), layout.doorY + yOffset, z);
    d.rotation.y = (sx * Math.PI) / 2;
    d.scale.set(w, h, 1);
    parent.add(d);
  }
}

const _qVehTmp = new Quaternion();
const _eVehTmp = new Euler();
const _vVehAxX = new Vector3(1, 0, 0);
const _vVehAxY = new Vector3(0, 1, 0);
const _vVehAxZ = new Vector3(0, 0, 1);

function findVehNode(object, id, key) {
  const exact = object.getObjectByName(`${id}_${key}`) || object.getObjectByName(key);
  if (exact) return exact;
  const sfx = `_${key}`;
  let found = null;
  object.traverse((n) => {
    if (!found && (n.userData?.anchor === key || n.userData?.joint === key || n.name?.endsWith(sfx))) found = n;
  });
  return found;
}

function resolveDeployedQuat(node, u) {
  if (Array.isArray(u?.deployedQuat) && u.deployedQuat.length === 4) {
    return new Quaternion(u.deployedQuat[0], u.deployedQuat[1], u.deployedQuat[2], u.deployedQuat[3]).normalize();
  }
  if (Array.isArray(u?.deployedRot) && u.deployedRot.length >= 3) {
    return new Quaternion().setFromEuler(new Euler(u.deployedRot[0], u.deployedRot[1], u.deployedRot[2], "XYZ"));
  }
  return node.quaternion.clone();
}

function applyVehJointSpin(node, restQ, axis, angle) {
  if (!node) return;
  if (axis === _vVehAxY && Math.abs(node.rotation.z) < 1e-5) { node.rotation.y = angle; return; }
  if (axis === _vVehAxZ && Math.abs(node.rotation.y) < 1e-5) { node.rotation.z = angle; return; }
  if (axis === _vVehAxX && Math.abs(node.rotation.y) < 1e-5 && Math.abs(node.rotation.z) < 1e-5) { node.rotation.x = angle; return; }
  if (!restQ) return;
  node.quaternion.copy(restQ).multiply(_qVehTmp.setFromAxisAngle(axis, angle));
}

const DOOR = 1.15; // rad, 66°: as far as a car's side door opens (the models say 53°, too narrow to get in by; a design rule for one names 80 to 90 at most: Politecnico di Torino, thesis 16384, p. 103)
function collectDoors(object, id) {
  const prefix = `${id}_`;
  const doors = new Map();
  object.traverse((n) => {
    const j = n.userData?.joint;
    if (j !== "door" && j !== "trunk" && !/_bonnet$/.test(n.name)) return;
    const key = n.name?.startsWith(prefix) ? n.name.slice(prefix.length) : (n.name || j), slide = Array.isArray(n.userData.slideDir) ? n.userData.slideDir : null, angle = n.userData.openAngle;
    doors.set(key, {
      key,
      node: n,
      joint: j,
      openAxis: n.userData.openAxis || "y",
      openAngle: slide && !angle ? 0.75 : Number.isFinite(angle) ? (j === "door" && !slide && (n.userData.openAxis || "y") === "y" ? Math.sign(angle) * Math.max(Math.abs(angle), DOOR) : angle) : (j === "trunk" ? 0.9 : -0.9), // (a slide: metres)
      slideDir: slide,
      restPos: n.position.clone(),
      restQuat: n.quaternion.clone(),
      open: 0,
      target: 0,
    });
  });
  return doors;
}

/** How deep a leaf is under its window, inwards from the hinge (m); its frame leans in over that. */
function under(node, inv, box, side) {
  const v = new Vector3(), m4 = new Matrix4(), top = box.min.y + 0.62 * (box.max.y - box.min.y); let d = 0;
  node.traverse((m) => { const P = m.isMesh && m.geometry.attributes.position; if (!P) return; m4.multiplyMatrices(inv, m.matrixWorld); for (let i = 0; i < P.count; i++) if (v.fromBufferAttribute(P, i).applyMatrix4(m4).y < top) d = Math.max(d, -v.x * side); }); return d;
}

/** A door as drive/doors.js reads it: its hinge in the vehicle's frame, how far it reaches behind it, how it opens. */
function leafOf(d, object) {
  const inv = d.node.matrixWorld.clone().invert(), box = new Box3(), at = object.worldToLocal(new Vector3().setFromMatrixPosition(d.node.matrixWorld)), k = Math.max(d.open, d.ajar || 0) * d.openAngle;
  d.node.traverse((m) => { if (m.isMesh) { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld.clone().premultiply(inv))); } });
  if (d.slideDir) at.addScaledVector(_vVehAxX, -d.slideDir[0] * k).addScaledVector(_vVehAxZ, -d.slideDir[2] * k);
  return { key: d.key, x: at.x, z: at.z, len: -box.min.z > box.max.z ? -box.min.z : -box.max.z, y0: at.y + box.min.y, y1: at.y + box.max.y, thick: at.x > 0 ? -box.min.x : box.max.x, low: (d.low ??= under(d.node, inv, box, Math.sign(at.x) || 1)), ...(d.slideDir ? { slide: [d.slideDir[0], d.slideDir[2]], way: d.openAngle } : { a: d.openAngle }) };
}

function applyDoorProgress(d) {
  if (!d) return;
  const t = Math.max(d.open, d.ajar || 0); // (ajar: knocked loose, it no longer shuts: world/veh_damage.js)
  if (d.slideDir) {
    const dist = t * d.openAngle;
    d.node.position.set(
      d.restPos.x + d.slideDir[0] * dist,
      d.restPos.y + d.slideDir[1] * dist,
      d.restPos.z + d.slideDir[2] * dist,
    );
    return;
  }
  const ax = d.openAxis === "x" ? _vVehAxX : d.openAxis === "z" ? _vVehAxZ : _vVehAxY;
  d.node.quaternion.copy(d.restQuat).multiply(_qVehTmp.setFromAxisAngle(ax, d.openAngle * t));
}

/** (exported for the asset manager, which shows it on a model by itself) */
export function attachVehicleVariant(object, id, variant, o = {}) {
  for (let i = object.children.length - 1; i >= 0; i--) {
    if (/^_var_/.test(object.children[i].name)) object.remove(object.children[i]);
  }
  const cls = o.baseClass || id;
  const livery = typeof o.livery === "string" ? o.livery : o.livery?.key || "";
  if (!variant && cls !== "bus" && !livery) return;
  if (variant === "ambulance" && findVehNode(object, id, "beacon_L")) return; // (built as one: its own lamps, stripes and signs)
  const c = initVarCache();
  const qReal = L?.quality === "real";
  const layout = probeVehicleBodyLayout(object, id);
  const fit = o.catalog ? { object, id } : null;

  if (variant === "taxi" && (cls === "sedan" || cls === "suv")) {
    const isEvCyan = livery === "ev_cyan" || String(o.paint || "").toLowerCase() === "#00a89c";
    const isEmerald = livery === "emerald_taxi" || String(o.paint || "").toLowerCase() === "#1d7f46";
    const roofY = layout.roofY + 0.055;
    const sign = new Mesh(c.taxiGeo, wear(isEvCyan ? c.taxiCyanMat : c.taxiMat, qReal));
    sign.name = "_var_taxi"; sign.position.set(0, roofY, 0.12); sign.castShadow = true;
    const roofKey = isEvCyan ? "taxi_ev_roof" : isEmerald ? "taxi_emerald_roof" : "taxi_classic_roof";
    const roofFaceMat = byLamps(getLiveryDecalMaterial(roofKey, { emissive: isEvCyan ? 0x0a5e58 : 0x5c4706, emissiveIntensity: 0.35 }), 0.35);
    for (const sz of [1, -1]) {
      const f = new Mesh(c.decalPlaneGeo, roofFaceMat);
      f.scale.set(0.42, 0.10, 1);
      f.position.set(0, 0, sz * 0.092);
      if (sz < 0) f.rotation.y = Math.PI;
      sign.add(f);
    }
    object.add(sign);

    // Door decal script probed flush to local cabin door half-width
    const livGroup = new Group();
    livGroup.name = "_var_livery";
    const doorKey = isEvCyan ? "taxi_ev_door" : isEmerald ? "taxi_emerald_door" : "taxi_classic_door";
    addDoorDecals(livGroup, c.decalPlaneGeo, getLiveryDecalMaterial(doorKey), layout, { w: 1.34, h: 0.20, z: -0.05, fit });
    object.add(livGroup);
  } else if (cls === "bus" && !fit) { // (a catalog bus wears its company's livery and route board already)
    const livGroup = new Group();
    livGroup.name = "_var_livery";
    const paintLow = String(o.paint || "").toLowerCase();
    const busDoorKey = (livery === "city_bus_blue" || paintLow === "#1b4f8a")
      ? "bus_door_blue"
      : (livery === "city_bus_red" || paintLow === "#b92b27")
        ? "bus_door_red"
        : "bus_door_teal";
    addDoorDecals(livGroup, c.decalPlaneGeo, getLiveryDecalMaterial(busDoorKey), layout, { w: 4.5, h: 0.34, z: -0.05, yOffset: 0.04, xPad: 0.006 });
    const whiteMat = wear(c.whiteStripeMat, qReal);
    for (const sx of [-1, 1]) {
      for (const zOff of [-3.15, 3.05]) {
        const wing = new Mesh(c.busWingStripeGeo, whiteMat);
        wing.position.set(sx * (layout.doorHalfW + 0.002), layout.doorY + 0.04, zOff);
        livGroup.add(wing);
      }
    }
    // Front illuminated LED route board header proud of brow bezel
    const hdr = new Mesh(c.decalPlaneGeo, getLiveryDecalMaterial("bus_route_board", { emissive: 0x8f5d0c, emissiveIntensity: 0.45 }));
    hdr.name = "_var_bus_header";
    hdr.position.set(0, layout.headerY ?? (layout.min.y + layout.height * 0.875), (layout.headerZ ?? layout.frontZ) + 0.012);
    hdr.scale.set(1.48, 0.20, 1);
    livGroup.add(hdr);
    object.add(livGroup);
  } else if (variant === "delivery" && (cls === "underbone" || cls === "scooter")) {
    const isOrange = livery === "courier_orange" || String(o.paint || "").toLowerCase() === "#d4691c";
    const seat2 = findVehNode(object, id, "seat2");
    const box = new Mesh(c.delivGeo, wear(isOrange ? c.delivOrangeMat : c.delivMat, qReal));
    box.name = "_var_delivery";
    box.position.set(0, seat2 ? seat2.position.y + 0.16 : 0.96, seat2 ? Math.min(-0.56, seat2.position.z - 0.02) : -0.58);
    box.castShadow = true;
    const lid = new Mesh(c.lidGeo, wear(c.lidMat, qReal));
    lid.position.set(0, 0.18, 0);
    box.add(lid);
    const boxDecalMat = getLiveryDecalMaterial(isOrange ? "delivery_orange_box" : "delivery_green_box");
    for (const sx of [-1, 1]) {
      const sd = new Mesh(c.decalPlaneGeo, boxDecalMat);
      sd.position.set(sx * 0.203, 0, 0);
      sd.rotation.y = (sx * Math.PI) / 2;
      sd.scale.set(0.36, 0.24, 1);
      box.add(sd);
    }
    object.add(box);
  } else if (variant === "cargo") { // (the goods it carries when it is seen from afar: street/fleet.js addsOf)
    const a = getAsset("add_goods"), seat2 = findVehNode(object, id, "seat2");
    if (a && seat2) { const goods = new Mesh(a.geometry, a.material); goods.name = "_var_cargo"; goods.position.copy(seat2.position); goods.castShadow = goods.receiveShadow = true; object.add(goods); }
  } else if (["police", "procuracy", "army", "rescue", "fire"].includes(variant)) {
    const z0 = variant === "fire" ? 3.1 : 0.12, y = ((fit && roofAt(object, layout, 0, z0)) ?? layout.roofY) + 0.045; // (over a lorry's cab)
    const g = new Group(); g.name = "_var_police";
    const bar = new Group(); bar.name = "_var_bar"; bar.position.set(0, y, z0); if (z0 > 1) bar.scale.x = 1.8;
    const l = new Mesh(c.barGeo, wear(SERVICES[variant].lamps === "blue" ? c.barB : c.barR, qReal)) /* (the colours: Law 36/2024/QH15 art. 27(3)) */; l.position.x = -0.17;
    const r = new Mesh(c.barGeo, wear(SERVICES[variant].lamps === "red" ? c.barR : c.barB, qReal)); r.position.x = 0.17;
    bar.add(l, r);
    g.add(bar);
    if (z0 > 1) for (const sx of [-1, 1]) { const d = new Mesh(c.decalPlaneGeo, getLiveryDecalMaterial("fire_door")); d.position.set(sx * 1.206, 2.6, -1); d.rotation.y = sx * Math.PI / 2; d.scale.set(2.2, 0.41, 1); g.add(d); } // (on its body, over the shutters)
    else if (variant !== "army") addDoorDecals(g, c.decalPlaneGeo, getLiveryDecalMaterial(`${variant}_door`), layout, { w: 1.34, h: 0.20, z: -0.05, fit });
    object.add(g);
  } else if (variant === "police_moto" && (cls === "underbone" || cls === "scooter")) {
    const g = new Group(); g.name = "_var_police";
    const mast = new Mesh(c.motoMastGeo, wear(c.motoMastMat, qReal));
    mast.castShadow = true;
    const l = new Mesh(c.motoBarGeo, wear(c.barR, qReal));
    l.position.set(-0.075, 0.2, 0);
    const r = new Mesh(c.motoBarGeo, wear(c.barB, qReal));
    r.position.set(0.075, 0.2, 0);
    const bar = new Group(); bar.name = "_var_bar"; bar.position.set(0, 0.92, -0.74);
    bar.add(mast, l, r);
    g.add(bar);
    for (const [x, m] of [[-0.09, c.barR], [0.09, c.barB]]) { // (on the leg shield or the cowl; none where the model has neither)
      const z = fit ? frontAt(object, layout, x, 0.78) : layout.frontZ || 0.56;
      if (z === null || z < 0.1) continue;
      const f = new Mesh(c.motoFrontGeo, wear(m, qReal)); f.position.set(x, 0.78, z + 0.005); g.add(f);
    }
    object.add(g);
  } else if (variant === "funeral") {
    const g = new Group(); g.name = "_var_funeral";
    addDoorDecals(g, c.decalPlaneGeo, getLiveryDecalMaterial("funeral_door"), layout, { w: 1.1, h: 0.2, z: -0.7, fit });
    object.add(g);
  } else if (variant === "ambulance") {
    const y = layout.roofY + 0.048;
    const g = new Group(); g.name = "_var_ambulance";
    const barL = new Mesh(c.barGeo, wear(c.barR, qReal)); barL.position.set(-0.18, y, 0.26);
    const barR = new Mesh(c.barGeo, wear(c.barR, qReal)); barR.position.set(0.18, y, 0.26); // (red alone: art. 27(3)a)
    const ch = new Mesh(c.ambCrossHGeo, wear(c.ambRedMat, qReal)); ch.position.set(0, y - 0.025, -0.35);
    const cv = new Mesh(c.ambCrossVGeo, wear(c.ambRedMat, qReal)); cv.position.set(0, y - 0.025, -0.35);
    g.add(barL, barR, ch, cv);
    addDoorDecals(g, c.decalPlaneGeo, getLiveryDecalMaterial("ambulance_door"), layout, { w: 1.34, h: 0.21, z: -0.05, fit });
    object.add(g);
  }
  for (const [name, e] of [["_var_taxi", o.extras?.taxi], ["_var_delivery", o.extras?.box], ["_var_bar", o.extras?.bar]]) { // (moved by hand: vehicles/edits.json)
    const n = e && object.getObjectByName(name);
    if (!n) continue;
    n.position.x += e.left || 0; n.position.y += e.up || 0; n.position.z += e.fwd || 0;
    n.scale.setScalar(e.k || 1);
  }
}

export function vehicle(id, o = {}) {
  if (!L) return null;
  let resolvedId = id;
  let spec = L.m.vehicles[resolvedId];
  let tpl = spec ? L.vehicles.get(resolvedId) : null;
  let catalogHandle = null;
  if (!tpl) {
    catalogHandle = acquireCatalogVehicle(resolvedId, !!o.light); // (light: as it is seen from a few steps off)
    if (catalogHandle) {
      tpl = catalogHandle.object;
      spec = catalogHandle.spec;
    } else if (o.fallbackKind && L.vehicles.has(o.fallbackKind)) {
      resolvedId = o.fallbackKind;
      spec = L.m.vehicles[resolvedId];
      tpl = L.vehicles.get(resolvedId);
    }
  }
  if (!spec || !tpl) return null;
  const object = tpl.clone(true); object.userData.vehicle = true; // (admit.js: it comes into the picture whole)
  const baseClass = spec.class || resolvedId;
  const paint = o.paint || spec.paint;
  const qReal = L.quality === "real";
  object.traverse((n) => {
    if (!n.isMesh) return;
    if (n.userData?._embeddedPbr) {
      n.material = wear(n.material, qReal);
      return;
    }
    const isGlass = /_glass$/i.test(n.name) || /_glass$/i.test(String(n.userData?.part || "")) || n.userData?.part === "glass";
    if (!isGlass && (n.userData?.tint?.includes(1) || (!n.userData?.tint && (n.geometry?.userData?._tintMask & 2)))) {
      n.geometry = painted(n.geometry, paint, null);
    }
    n.material = isGlass ? wear(L.lens[n.userData.lens] || L.glass, qReal) : catalogHandle?.fine && qReal && n.geometry.attributes.uv ? catalogHandle.fine : L.veh;
  });
  const bodyPaint = catalogHandle?.paint, own = bodyPaint?.row.colours[0], hex = bodyPaint ? bodyHex(bodyPaint.row.colours, o) : null;
  if (hex !== own && bodyPaint) paintBody(object, bodyPaint, own, hex);
  attachVehicleVariant(object, resolvedId, o.variant, { ...o, baseClass, catalog: !!spec.isCatalog, extras: spec });
  const isPolice = !!SERVICES[o.variant]?.lamps;
  if (o.variant === "funeral") { // (its bright paint dulled: a sober vehicle)
    let dull = null;
    object.traverse((n) => {
      if (!n.isMesh || !n.material.map || !n.userData._embeddedPbr) return;
      const src = n.material; if (!dull) { dull = track(src.clone()); dull.userData = src.userData; dull.color.multiply(new Color(0x8d7a78)); dull.onBeforeCompile = (s, r) => src.onBeforeCompile.call(src, s, r); dull.customProgramCacheKey = () => src.customProgramCacheKey(); }
      n.material = dull;
    });
  }
  let beaconActive = !!o.beacon, beaconTime = o.beaconPhase || 0;
  // (a model with its own lamps, beacon_L and beacon_R: they flash red in turn, off when off; else the add-on bar's phase)
  // (a material each: the shared one's uniforms are sent once for all it draws, so neither lamp lit)
  const lamps = (isPolice ? ["beacon_L", "beacon_R"] : []).map((k) => {
    const node = findVehNode(object, resolvedId, k), meshes = [];
    node?.traverse((n) => { if (n.isMesh) meshes.push(n); });
    return meshes.length ? { meshes, mat: track(preserveGm(new MeshStandardMaterial({ color: 0xb81414, emissive: 0xff1c10, emissiveIntensity: 0, roughness: 0.28 }))) } : null;
  });
  const syncBeacon = () => {
    if (!isPolice) return 0;
    const on = beaconActive; // (lit on an urgent task alone: art. 27(3))
    const phase = on ? (Math.sin(beaconTime * 14.0) >= 0 ? 1 : -1) : 0;
    if (lamps[0] && lamps[1]) {
      lamps.forEach((l, i) => {
        const lit = phase === (i ? -1 : 1) ? 1 : 0;
        l.mat.emissiveIntensity = lit * 4;
        for (const n of l.meshes) { n.material = l.mat; n.userData.policeBeacon = lit; }
      });
      return phase;
    }
    object.traverse((n) => { if (n.isMesh) n.userData.policeBeacon = phase; });
    return phase;
  };
  if (isPolice) syncBeacon();
  const get = (k) => findVehNode(object, resolvedId, k);
  const steer = spec.steer ? get("steer") : null, steering = spec.steering ? get("steering") : null;
  const crank = spec.crank ? get("crank") : null;
  const pedalL = crank ? get("pedal_L") : null, pedalR = crank ? get("pedal_R") : null;
  const kickstand = spec.kickstand || spec.isCatalog ? get("kickstand") : null;
  const steerRestQ = steer ? steer.quaternion.clone() : null;
  const steeringRestQ = steering ? steering.quaternion.clone() : null;
  const crankRestQ = crank ? crank.quaternion.clone() : null;
  const pedalLRestQ = pedalL ? pedalL.quaternion.clone() : null;
  const pedalRRestQ = pedalR ? pedalR.quaternion.clone() : null;
  const kickRestQ = kickstand ? (kickstand.userData.folded = kickstand.quaternion.clone()) : null; // (physics/around.js: a fallen one's shape has it folded)
  const kickDeployedQ = kickstand ? resolveDeployedQuat(kickstand, kickstand.userData) : null;
  const kickLeanRz = Number.isFinite(kickstand?.userData?.leanRz) ? kickstand.userData.leanRz
    : (Number.isFinite(spec.kickstand?.lean_rz) ? spec.kickstand.lean_rz : -0.145);
  let kickTarget = 0, kickBlend = 0;
  let crankSpin = 0;
  const doors = collectDoors(object, resolvedId);

  object.userData.anchors = spec.anchors || object.userData.anchors || {};
  if (/^(underbone|scooter|bicycle)$/.test(resolvedId) && !object.userData.anchors.grip_l) object.userData.anchors = { ...object.userData.anchors, grip_l: [0.31, 1.06, 0.2], grip_r: [-0.31, 1.06, 0.2] }; // (the light models: one bar for all three, measured; without it a hand hung beside the grip as soon as the body leaned)
  object.userData.pedals = crank && pedalL && pedalR ? { crank, L: pedalL, R: pedalR } : null;
  object.userData.controls = {
    steer: steer || null,
    steering: steering || null,
    steerRestQ,
    steeringRestQ,
  };
  const wheels = (spec.wheels || []).map((w) => {
    const node = get(w.node);
    if (!node) return null;
    node.rotation.order = "YXZ";
    return { node, r: w.r || 0.3, steer: !!(w.steer && node.parent !== steer), spin: 0 };
  }).filter(Boolean);
  const seats = {};
  for (const k in spec.anchors) {
    if (!spec.seats?.[k] && k !== "seat" && !/^seat\d+$/.test(k)) continue;
    seats[k] = get(k);
  }
  const whole = spec.tier === "recipe" ? vehicleWhole(object, [steer, steering, crank, pedalL, pedalR, kickstand, ...wheels.map((w) => w.node)]) : null; // (drawn as one until it is opened or hit; before its lamps, plates and badges come on)
  // HOOK: veh_lights
  const setLights = attachVehLights(object, resolvedId, spec);
  const plateAllowed = baseClass !== "bicycle" && baseClass !== "xuong" && baseClass !== "boat_motor";
  let plateInfo = plateAllowed && o.plateSpec ? attachVehiclePlates(object, resolvedId, o.plateSpec, { variant: o.variant, frontBadge: o.frontBadge, fit: spec.fit ? spec.plates : null, scheme: spec.number?.scheme }) : null;
  const skipCatalogAiBadge = spec.isCatalog && (spec.tier === "ai_mv" || spec.tier === "recipe") && !o.forceBadge;
  const badgeBrandSpec = spec.brand && !o.modelSpec?.brand ? { ...(o.modelSpec || {}), brand: spec.brand, modelId: o.modelSpec?.modelId || resolvedId } : o.modelSpec;
  let badgeInfo = skipCatalogAiBadge ? null : attachVehicleBadges(object, resolvedId, { modelSpec: badgeBrandSpec, variant: o.variant, livery: o.livery });
  let damage = null;
  const v = {
    object, spec, wheels, steer, steering, crank, pedalL, pedalR, kickstand, doors, seats,
    watercraft: !!spec.watercraft,
    isCatalog: !!spec.isCatalog,
    catalogId: spec.isCatalog ? resolvedId : null, light: !!catalogHandle?.light, hex, // (hex: the colour its body shows; null: as it was photographed)
    get kickstandLean() { return kickstand && kickBlend > 0 ? kickLeanRz * kickBlend : 0; },
    setKickstand(deployed = true, immediate = false) {
      if (!kickstand || !kickRestQ || !kickDeployedQ) return 0;
      kickTarget = deployed ? 1 : 0;
      if (immediate) {
        kickBlend = kickTarget;
        kickstand.quaternion.copy(kickRestQ).slerp(kickDeployedQ, kickBlend);
      }
      return v.kickstandLean;
    },
    setDoorOpen(which = "door_fl", amount = 1, immediate = false) {
      const targetKey = which === "driver"
        ? (doors.has("door_fl") ? "door_fl" : doors.has("door_f") ? "door_f" : doors.keys().next().value)
        : which;
      const d = doors.get(targetKey);
      if (!d) return false;
      d.target = Math.max(0, Math.min(1, amount));
      if (d.target) whole?.(false);
      if (immediate) { d.open = d.target; applyDoorProgress(d); }
      return true;
    },
    /** Its doors for somebody who gets in or out (drive/doors.js): those that are still on it. (Not `doors`: those are the parts themselves, the damage bends them.) */
    get leaves() { object.updateWorldMatrix(true, true); return [...doors.values()].filter((d) => d.joint === "door" && d.node.visible && (d.slideDir || d.openAxis === "y")).map((d) => leafOf(d, object)).filter((d) => Number.isFinite(d.len)); /* (29 models, every bus among them, name a door that has no leaf of its own: nothing opens there) */ },
    get shut() { return [...doors.values()].every((d) => !d.open && !d.target); },
    setBeacon(on = true, t = null) {
      beaconActive = !!on;
      if (t != null) beaconTime = reducedMotion.matches ? t / 2 : t;
      return syncBeacon();
    },
    setLights,
    setPlate(plateSpec, pOpts = {}) {
      if (!plateAllowed || !plateSpec) return null;
      plateInfo = attachVehiclePlates(object, resolvedId, plateSpec, { variant: o.variant, frontBadge: o.frontBadge, fit: spec.fit ? spec.plates : null, scheme: spec.number?.scheme, ...pOpts });
      return plateInfo;
    },
    setBadges(bOpts = {}) {
      if (skipCatalogAiBadge && !bOpts.force) return null;
      badgeInfo = attachVehicleBadges(object, resolvedId, { modelSpec: badgeBrandSpec, variant: o.variant, livery: o.livery, ...bOpts });
      return badgeInfo;
    },
    setLivery(variant = o.variant, livery = o.livery, liveryPaint = o.paint ?? paint, modelSpec = o.modelSpec) {
      attachVehicleVariant(object, resolvedId, variant, { ...o, baseClass, catalog: !!spec.isCatalog, variant, livery, paint: liveryPaint, modelSpec });
      if (!skipCatalogAiBadge) {
        badgeInfo = attachVehicleBadges(object, resolvedId, { modelSpec: modelSpec || badgeBrandSpec, variant, livery });
      }
    },
    get plate() { return plateInfo?.spec || null; },
    get badge() { return badgeInfo?.brand || null; },
    pedalWorld(outL, outR) {
      if (!crank || !pedalL || !pedalR) return false;
      object.updateMatrixWorld(true);
      if (outL) pedalL.getWorldPosition(outL);
      if (outR) pedalR.getWorldPosition(outR);
      return true;
    },
    update(dt, speed = 0, steerAngle = 0, pedalPhase = undefined) {
      for (const w of wheels) {
        w.spin = (w.spin + (speed * dt) / w.r) % (Math.PI * 2);
        w.node.rotation.x = w.spin;
        if (w.steer) w.node.rotation.y = steerAngle;
      }
      applyVehJointSpin(steer, steerRestQ, _vVehAxY, steerAngle + (damage?.twist || 0));
      damage?.turn();
      applyVehJointSpin(steering, steeringRestQ, _vVehAxZ, -steerAngle * 3);
      if (crank) {
        if (typeof pedalPhase === "number") crankSpin = pedalPhase;
        else if (pedalPhase !== null && Math.abs(speed) > 0.35) crankSpin = (crankSpin + (speed * dt) / 0.62) % (Math.PI * 2);
        applyVehJointSpin(crank, crankRestQ, _vVehAxX, crankSpin);
        applyVehJointSpin(pedalL, pedalLRestQ, _vVehAxX, -crankSpin);
        applyVehJointSpin(pedalR, pedalRRestQ, _vVehAxX, -crankSpin);
      }
      if (kickstand && Math.abs(kickTarget - kickBlend) > 1e-4) {
        kickBlend += (kickTarget - kickBlend) * Math.min(1, Math.max(dt, 0.016) * 10);
        if (Math.abs(kickTarget - kickBlend) <= 1e-4) kickBlend = kickTarget;
        kickstand.quaternion.copy(kickRestQ).slerp(kickDeployedQ, kickBlend);
      }
      for (const d of doors.values()) {
        if (Math.abs(d.target - d.open) > 1e-4) {
          d.open += (d.target - d.open) * Math.min(1, Math.max(dt, 0.016) * 10);
          if (Math.abs(d.target - d.open) <= 1e-4) d.open = d.target;
          applyDoorProgress(d);
        }
      }
      whole?.(!v.damaged && ![...doors.values()].some((d) => d.open || d.target));
      if (isPolice) {
        beaconTime += reducedMotion.matches ? dt / 2 : dt; // (2.2 changes there and back a second, under the three of WCAG 2.3.1)
        syncBeacon();
      }
    },
    /** Draw what its crashes left (health: drive/damage.js, dents: drive/dents.js); null: whole. → the pieces that came off now. */
    setDamage(health) { if (health?.dents || health?.exploded) whole?.(false); return damage || health?.dents || health?.exploded ? (damage ||= createVehicleDamage(v, baseClass)).set(health, applyDoorProgress) : NO_PIECES; },
    get damaged() { return !!damage?.drawn; },
    dispose() { damage?.dispose(); if (plateInfo) dropVehiclePlates(plateInfo.group); plateInfo = null; liveVehicles.delete(v); catalogHandle?.release?.(); for (const l of lamps) l?.mat.dispose(); object.removeFromParent(); },
  };
  whole?.(true);
  liveVehicles.add(v);
  return v;
}

/** Put a character on a vehicle seat ("seat" = the rider / driver, "seat2" = the passenger) and play its pose. */
export function mount(c, v, seat = "seat", fade = 0.2) {
  const s = v.seats[seat];
  if (!s) throw new Error(`${v.spec.id || "vehicle"} has no ${seat}`);
  s.add(c.object);
  c.object.position.set(0, 0, 0); c.object.quaternion.identity();
  c.play(v.spec.seats[seat], fade);
}

/** Take a character off (it keeps its world position under `parent`) and stand it up immediately on ground. */
export function dismount(c, parent) {
  if (c.undo) { for (const [o, q, y, p] of c.undo) { o.quaternion.copy(q); if (y != null) o.position.y = y; if (p) o.position.copy(p); } c.undo = null; }
  if (c.layer?.s) { c.layer.s.footDownW = 0; c.layer.s.pedalW = 0; c.layer.s.standW = 0; c.layer.s.steerA = 0; }
  parent.attach(c.object);
  _eTmp.setFromQuaternion(c.object.quaternion, "YXZ");
  const yaw = _eTmp.y;
  c.object.rotation.order = "XYZ";
  c.object.rotation.set(0, yaw, 0);
  c.play("idle", 0);
  c.mixer.update(0);
  c.object.updateMatrixWorld(true);
}

// --- baked poses for far crowds ---------------------------------------------------------------------------------
const baked = new Map();
const _v = new Vector3(), _m = new Matrix4(), _n3 = new Matrix3();

/** The LOD1 (or LOD2: a few hundred triangles) figure (default hair and hat, the clip's props) posed at time t, as a
 * static geometry (position, normal, color, tint: 1/2/3 = paint A/B/skin, plus uv, mat, _fab on LOD1), unscaled.
 * Cached per (id, clip, t, lod). */
export function bakePose(id, name, t = 0, lod = 1) {
  name = clipFor(id, name);
  const key = `${id}|${name}|${t.toFixed(3)}|${lod}`;
  if (baked.has(key)) return baked.get(key);
  const c = new Character(id, { lod });
  c.paints(null, null, null);
  c.play(name, 0); c.mixer.setTime(t);
  c.object.scale.setScalar(1);
  c.hang(1 / 60); // (their panels too: the far figures' legs do not walk through them)
  c.object.updateMatrixWorld(true);
  const m = c.mesh, g = m.geometry, pos = g.attributes.position, nrm = g.attributes.normal, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const P = new Float32Array(pos.count * 3), N = new Float32Array(pos.count * 3), mats = [];
  m.skeleton.bones.forEach((b, j) => { mats[j] = new Matrix4().multiplyMatrices(b.matrixWorld, m.skeleton.boneInverses[j]); });
  const _a = new Vector3(), M3 = new Matrix3();
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i); m.applyBoneTransform(i, _v); _v.toArray(P, i * 3);
    _a.set(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w) _a.addScaledVector(_v.fromBufferAttribute(nrm, i).applyMatrix3(M3.getNormalMatrix(mats[si.getComponent(i, k)])), w);
    }
    _a.normalize().toArray(N, i * 3);
  }
  const body = new BufferGeometry();
  body.setAttribute("position", new BufferAttribute(P, 3)); body.setAttribute("normal", new BufferAttribute(N, 3));
  body.setAttribute("color", g.attributes.color); body.setAttribute("tint", g.attributes.tint); body.setIndex(g.index);
  const hasTex = lod <= 1 && g.attributes.uv && g.attributes.mat && g.attributes._fab;
  body.setAttribute("uv", hasTex ? new BufferAttribute(f32(g.attributes.uv, 2), 2) : new BufferAttribute(new Float32Array(pos.count * 2), 2));
  body.setAttribute("mat", hasTex ? new BufferAttribute(f32(g.attributes.mat, 1), 1) : new BufferAttribute(new Float32Array(pos.count).fill(4), 1));
  body.setAttribute("_fab", hasTex ? new BufferAttribute(f32(g.attributes._fab, 1), 1) : new BufferAttribute(new Float32Array(pos.count), 1));
  const parts = [body];
  for (const o of c.propObjs.values()) {
    if (!o.visible || (lod > 1 && o.geometry.index.count > 900)) continue; // (LOD2: no fine props)
    const s = o.geometry, pg = new BufferGeometry(), pc = s.attributes.position.count;
    pg.setAttribute("position", new BufferAttribute(f32(s.attributes.position), 3));
    pg.setAttribute("normal", new BufferAttribute(f32(s.attributes.normal), 3));
    pg.setAttribute("color", s.attributes.color); pg.setAttribute("tint", s.attributes.tint); pg.setIndex(s.index);
    pg.setAttribute("uv", s.attributes.uv ? new BufferAttribute(f32(s.attributes.uv), 2) : new BufferAttribute(new Float32Array(pc * 2), 2));
    pg.setAttribute("mat", new BufferAttribute(new Float32Array(pc), 1));
    pg.setAttribute("_fab", new BufferAttribute(new Float32Array(pc), 1));
    parts.push(pg.applyMatrix4(o.matrixWorld));
  }
  const out = parts.length > 1 ? mergeGeometries(parts) : body;
  out.computeBoundingSphere();
  c.dispose();
  baked.set(key, out);
  return out;
}

/** Instanced far-crowd material: tinted parts × paintA/paintB/skin + MakeHuman LOD1 textures/normals. */
let crowdMat = null, crowdSkinMat = null, crowdDepthMat = null;
const POSE_W = 256; // 41 bones × 4 RGBA texels = 164 ≤ 256
let poseTex = null, poseData = null, poseCap = 0, poseCount = 0;
const poseCache = new Map(), bodyPoseCache = new Map(), skinGeos = new Map();
const dummyPoseTex = new DataTexture(new Float32Array(4), 1, 1, RGBAFormat, FloatType);
dummyPoseTex.magFilter = dummyPoseTex.minFilter = NearestFilter;
dummyPoseTex.generateMipmaps = false;
dummyPoseTex.needsUpdate = true;
const POSE_U = { tPose: { value: dummyPoseTex } };
const _bm = new Matrix4(), _bmi = new Matrix4(), _pm = new Matrix4();
const _pPos = new Vector3(), _pSc = new Vector3();

function ensurePoseRow() {
  if (!poseTex) {
    poseCap = 128;
    poseData = new Float32Array(POSE_W * poseCap * 4);
    poseTex = new DataTexture(poseData, POSE_W, poseCap, RGBAFormat, FloatType);
    poseTex.magFilter = poseTex.minFilter = NearestFilter;
    poseTex.generateMipmaps = false;
    poseTex.needsUpdate = true;
    POSE_U.tPose.value = poseTex;
  } else if (poseCount >= poseCap) {
    const nextCap = poseCap * 2, nextData = new Float32Array(POSE_W * nextCap * 4);
    nextData.set(poseData);
    poseTex.dispose();
    poseData = nextData; poseCap = nextCap;
    poseTex = new DataTexture(poseData, POSE_W, poseCap, RGBAFormat, FloatType);
    poseTex.magFilter = poseTex.minFilter = NearestFilter;
    poseTex.generateMipmaps = false;
    poseTex.needsUpdate = true;
    POSE_U.tPose.value = poseTex;
  }
  return poseCount++;
}

/** Pose bone matrices stored once in poseTex per (body, clip, t) + prop transforms evaluated from cached bone matrices. */
function poseOf(id, name, t = 0) {
  name = clipFor(id, name);
  const key = `${id}|${name}|${t.toFixed(3)}`;
  let entry = poseCache.get(key);
  if (entry) return entry;
  const s = L.m.characters[id];
  const bKey = `${L.fits?.has(id) && L.m.clips[name]?.seat ? id : s.body}|${name}|${t.toFixed(3)}`; /* (seated: Character.trunk) */
  let bp = bodyPoseCache.get(bKey);
  if (!bp) {
    const c = new Character(id, { lod: 1 });
    c.paints(null, null, null);
    c.play(name, 0); c.mixer.setTime(t);
    c.object.scale.setScalar(1);
    c.dress = true; c.hang(1 / 60); // (one pose for every figure of this body, those in long dress among them)
    c.object.updateMatrixWorld(true);
    const m = c.mesh, sk = m.skeleton, row = ensurePoseRow(), base = row * POSE_W * 4;
    _bmi.copy(m.bindMatrixInverse);
    for (let j = 0; j < sk.bones.length; j++) {
      _bm.multiplyMatrices(sk.bones[j].matrixWorld, sk.boneInverses[j]);
      _bm.premultiply(_bmi).multiply(m.bindMatrix);
      _bm.toArray(poseData, base + j * 16);
    }
    poseTex.needsUpdate = true;
    const bones = new Map();
    for (const p of Object.values(L.m.props || {})) {
      if (p?.bone && !bones.has(p.bone)) {
        const bo = c.object.getObjectByName(p.bone);
        if (bo) bones.set(p.bone, bo.matrixWorld.clone());
      }
    }
    c.dispose();
    bp = { row, bones };
    bodyPoseCache.set(bKey, bp);
  }
  const cSpec = name ? L.m.clips[name] : {};
  const specProps = (s.props || []).filter((p) => !isGlassesProp(p));
  const want = new Set([...(cSpec?.props || []), ...specProps.filter((p) => cSpec?.keepProps || cSpec?.ground === "feet" && !cSpec.seat && L.m.props[p]?.bone === "spine")]);
  if (s.hat) want.add(s.hat);
  const specGlasses = specGlassesOf(s);
  if (specGlasses) want.add(specGlasses);
  const props = [];
  for (const pid of want) {
    const tObj = L.props.get(pid), pMeta = L.m.props?.[pid];
    if (!tObj || !pMeta) continue;
    const boneW = bp.bones.get(pMeta.bone);
    if (!boneW) continue;
    _pPos.copy(tObj.position);
    _pSc.copy(tObj.scale);
    if (pMeta.bone === "head") {
      const [dy, hs, dz = 0] = s.hat_fit, top = L.m.rig.head_top - L.m.bones_rest.head[1];
      const zref = (L.m.rig.head_z ?? L.m.bones_rest.head[2]) - L.m.bones_rest.head[2];
      _pSc.multiplyScalar(hs); _pPos.multiplyScalar(hs);
      _pPos.y += top + dy - top * hs;
      _pPos.z += zref + dz - zref * hs;
    }
    _pm.compose(_pPos, tObj.quaternion, _pSc); if (pMeta.bone === "head" && L.fits?.has(id)) _pm.premultiply(_bm.fromArray(L.fits.get(id).fit)); _pm.premultiply(boneW);
    props.push([pid, _pm.clone(), tObj.geometry.index.count > 900]);
  }
  entry = { row: bp.row, props, head: bp.bones.get("head") };
  poseCache.set(key, entry);
  return entry;
}

function skinBatchGeo(id, lod) {
  const key = `${id}|${lod}`;
  let g = skinGeos.get(key);
  if (g) return g;
  const src = (lod === 2 ? L.lod2 : L.lod1).get(id).mesh.geometry;
  g = new BufferGeometry();
  for (const k of ["position", "normal", "color", "skinIndex", "skinWeight", "uv"]) if (src.attributes[k]) g.setAttribute(k, src.attributes[k]);
  const nv = src.attributes.position.count, tag = new Uint8Array(nv * 3);
  const aT = src.attributes.tint, aM = src.attributes.mat, aF = src.attributes._fab;
  for (let i = 0; i < nv; i++) {
    tag[i * 3] = aT ? aT.getX(i) : 0;
    tag[i * 3 + 1] = aM ? aM.getX(i) : 4;
    tag[i * 3 + 2] = aF ? aF.getX(i) : 0;
  }
  g.setAttribute("aTag", new BufferAttribute(tag, 3, false));
  g.setIndex(src.index);
  g.boundingBox = src.boundingBox; g.boundingSphere = src.boundingSphere;
  skinGeos.set(key, g);
  return g;
}

const CROWD_SKIN_V_PARS = `attribute vec4 skinIndex;\nattribute vec4 skinWeight;\n#ifdef USE_INSTANCING\nattribute vec4 aPaintPose;\n#endif\nuniform highp sampler2D tPose;
mat4 crowdBoneMat(float bIdx, float poseRow) {
  int x = int(bIdx + 0.5) * 4;
  int y = int(poseRow + 0.5);
  return mat4(
    texelFetch(tPose, ivec2(x, y), 0),
    texelFetch(tPose, ivec2(x + 1, y), 0),
    texelFetch(tPose, ivec2(x + 2, y), 0),
    texelFetch(tPose, ivec2(x + 3, y), 0)
  );
}\n`;
const CROWD_SKIN_N = `#include <beginnormal_vertex>
#ifdef USE_INSTANCING
mat4 cSkinMat = mat4(0.0);
if (aPaintPose.w >= 0.0) {
  cSkinMat = skinWeight.x * crowdBoneMat(skinIndex.x, aPaintPose.w)
           + skinWeight.y * crowdBoneMat(skinIndex.y, aPaintPose.w)
           + skinWeight.z * crowdBoneMat(skinIndex.z, aPaintPose.w)
           + skinWeight.w * crowdBoneMat(skinIndex.w, aPaintPose.w);
  objectNormal = (cSkinMat * vec4(objectNormal, 0.0)).xyz;
}
#endif`;
const CROWD_SKIN_V = `#include <begin_vertex>
#ifdef USE_INSTANCING
if (aPaintPose.w >= 0.0) transformed = (cSkinMat * vec4(transformed, 1.0)).xyz;
#endif`;

function crowdMaterial() {
  if (crowdMat) return crowdMat;
  const q = L?.quality || "real";
  crowdMat = q === "clean" ? new MeshLambertMaterial({ vertexColors: true }) : new MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
  crowdMat.onBeforeCompile = (s) => {
    texPatch(s, q === "real", "");
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float tint;\n#ifdef USE_INSTANCING\nattribute vec3 paintA;\nattribute vec3 paintB;\nattribute vec3 paintC;\n#endif")
      .replace("#include <color_vertex>", "#include <color_vertex>\n#ifdef USE_INSTANCING\nvColor.rgb *= tint < 0.5 ? vec3(1.0) : tint < 1.5 ? paintA : tint < 2.5 ? paintB : paintC;\n#endif");
  };
  crowdMat.customProgramCacheKey = () => "people-crowd-" + q;
  crowdMat.userData.gm = { people: { tex: TEX, quality: q, lamps: NIGHT } }; // (the WebGPU path rebuilds it with the paints: gpu.js)
  return preserveGm(crowdMat);
}

function crowdSkinMaterial() {
  if (crowdSkinMat) return crowdSkinMat;
  const q = L?.quality || "real";
  crowdSkinMat = q === "clean" ? new MeshLambertMaterial({ vertexColors: true }) : new MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
  crowdSkinMat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, POSE_U);
    texPatch(s, q === "real", "", true);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\n" + CROWD_SKIN_V_PARS + "#ifdef USE_INSTANCING\nattribute vec3 paintB;\nattribute vec3 paintC;\n#endif")
      .replace("#include <color_vertex>", "#include <color_vertex>\n#ifdef USE_INSTANCING\nvColor.rgb *= aTag.x < 0.5 ? vec3(1.0) : aTag.x < 1.5 ? aPaintPose.rgb : aTag.x < 2.5 ? paintB : paintC;\n#endif")
      .replace("#include <beginnormal_vertex>", CROWD_SKIN_N)
      .replace("#include <begin_vertex>", CROWD_SKIN_V);
  };
  crowdSkinMat.customProgramCacheKey = () => "people-crowd-skin-" + q;
  crowdSkinMat.userData.gm = { people: { poseUni: POSE_U.tPose, packed: true, tex: TEX, quality: q, lamps: NIGHT } };
  return preserveGm(crowdSkinMat);
}

function crowdDepthMaterial() {
  if (crowdDepthMat) return crowdDepthMat;
  crowdDepthMat = new MeshDepthMaterial();
  crowdDepthMat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, POSE_U);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\n" + CROWD_SKIN_V_PARS)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
#ifdef USE_INSTANCING
if (aPaintPose.w >= 0.0) {
  mat4 cSkinMat = skinWeight.x * crowdBoneMat(skinIndex.x, aPaintPose.w)
                + skinWeight.y * crowdBoneMat(skinIndex.y, aPaintPose.w)
                + skinWeight.z * crowdBoneMat(skinIndex.z, aPaintPose.w)
                + skinWeight.w * crowdBoneMat(skinIndex.w, aPaintPose.w);
  transformed = (cSkinMat * vec4(transformed, 1.0)).xyz;
}
#endif`);
  };
  crowdDepthMat.customProgramCacheKey = () => "people-crowd-depth";
  return crowdDepthMat;
}

// --- impostors: very far figures as camera-facing cards from a pre-rendered atlas ----------------------------------
const DIRS = 8, IFR = 4; // 8 directions × (4 walk frames + 1 standing) per character
/**
 * new Impostors(renderer, {cell: [48, 96]}): renders, once per character id when first asked, its LOD1 figure walking
 * (4 frames) and standing, from 8 directions, into two atlases (lit colour with white paints, and a mask: paint A in
 * red, paint B green, skin blue), then draws members as cylindrical billboards that pick the cell for their view
 * angle and frame and recolour themselves with their own paints (one InstancedMesh, one draw call).
 */
export class Impostors {
  constructor(renderer, o = {}) {
    const [cw, ch] = o.cell || [48, 96], cols = 32, rows = 16;
    Object.assign(this, { renderer, cw, ch, cols, rows, slots: new Map(), next: 0, queue: [], pending: false, _lastMs: 0, _started: false });
    const W = cw * cols, H = ch * rows;
    this.rt = new WebGLRenderTarget(W, H); this.mk = new WebGLRenderTarget(W, H);
    this.scene = new Scene();
    const sun = new DirectionalLight("#fff4e6", 2.4); sun.position.set(0.4, 1, 0.8);
    this.scene.add(new HemisphereLight("#e6eeff", "#8a7a64", 1.3), sun);
    this.cam = new OrthographicCamera(-0.5, 0.5, 2, 0, -5, 5);
    this.cap = 64; this.n = 0;
    const g = new InstancedBufferGeometry().copy(new PlaneGeometry(1, 2).translate(0, 1, 0));
    this.rect = new InstancedBufferAttribute(new Float32Array(this.cap * 4), 4);
    this.pA = new InstancedBufferAttribute(new Float32Array(this.cap * 3), 3);
    this.pB = new InstancedBufferAttribute(new Float32Array(this.cap * 3), 3);
    this.pC = new InstancedBufferAttribute(new Float32Array(this.cap * 3), 3);
    g.setAttribute("rect", this.rect); g.setAttribute("pA", this.pA); g.setAttribute("pB", this.pB); g.setAttribute("pC", this.pC);
    this.mat = preserveGm(new ShaderMaterial({
      userData: { gm: { charImpostor: true } },
      fog: true,
      uniforms: {
        ...UniformsUtils.clone(UniformsLib.fog),
        tCol: { value: this.rt.texture },
        tMask: { value: this.mk.texture },
      },
      vertexShader: `attribute vec4 rect; attribute vec3 pA; attribute vec3 pB; attribute vec3 pC; varying vec2 vUv; varying vec3 vA; varying vec3 vB; varying vec3 vC;
        #include <fog_pars_vertex>
        void main() {
          vec3 c = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; float sc = length(instanceMatrix[0].xyz);
          vec3 right = normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]) * vec3(1.0, 0.0, 1.0));
          vec3 wp = c + right * position.x * sc + vec3(0.0, position.y * sc, 0.0);
          vUv = rect.xy + uv * rect.zw; vA = pA; vB = pB; vC = pC;
          vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `uniform sampler2D tCol; uniform sampler2D tMask; varying vec2 vUv; varying vec3 vA; varying vec3 vB; varying vec3 vC;
        #include <fog_pars_fragment>
        void main() {
          vec4 c = texture2D(tCol, vUv); if (c.a < 0.5) discard;
          vec3 m = texture2D(tMask, vUv).rgb;
          vec3 k = mix(vec3(1.0), vA, m.r) * mix(vec3(1.0), vB, m.g) * mix(vec3(1.0), vC, m.b);
          gl_FragColor = vec4(c.rgb * k, 1.0);
          #include <fog_fragment>
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.geo = g;
    this.mesh = new InstancedMesh(g, this.mat, this.cap);
    this.mesh.frustumCulled = false; this.mesh.count = 0;
  }

  /** The atlas block of a character once rendered, else -1 (it is queued: pump() renders a few cells per idle slot,
   * ≤ ~4 ms each, so nothing hitches; members use LOD2 meshes meanwhile). */
  slot(id) {
    const s = this.slots.get(id);
    if (s !== undefined) return s;
    if (!this.queue.some((q) => q.id === id)) {
      if (this.next + DIRS * (IFR + 1) > this.cols * this.rows) { this.slots.set(id, -1); return -1; }
      this.queue.push({ id, s: this.next, f: 0, pass: 0 }); this.next += DIRS * (IFR + 1);
      this.schedule();
    }
    return -1;
  }

  schedule() {
    if (this.pending || !this.queue.length) return;
    this.pending = true;
    const ric = globalThis.requestIdleCallback;
    const run = (dl) => {
      this.pending = false;
      this.pump(dl ? Math.min(4, dl.timeRemaining()) : 4);
      this.schedule();
    };
    if (!this._started) {
      this._started = true;
      setTimeout(() => (ric ? ric(run, { timeout: 500 }) : setTimeout(() => run(null), 16)), 1200);
    } else if (this._lastMs > 40) {
      setTimeout(() => { this.pending = false; this.schedule(); }, L?.quality === "clean" ? 250 : 120);
      this._lastMs = 0;
    } else if (ric) {
      ric(run, { timeout: 500 });
    } else {
      setTimeout(() => run(null), 16);
    }
  }

  /** Render queued cells (one pose × 8 directions per step) for up to `ms` milliseconds. */
  pump(ms = 4) {
    const t0 = performance.now();
    while (this.queue.length) {
      const p0 = performance.now();
      const q = this.queue[0];
      this.renderPose(q.id, q.s, q.f, q.pass);
      this._lastMs = performance.now() - p0;
      if (++q.f > IFR) { q.f = 0; if (++q.pass > 1) { this.queue.shift(); this.slots.set(q.id, q.s); } }
      if (performance.now() - t0 >= ms) break;
    }
  }

  /** One pose (frame f) of a character from 8 directions into the colour (pass 0) or mask (pass 1) atlas. */
  renderPose(id, s, f, pass) {
    const R = this.renderer, prev = R.getRenderTarget(), cc = R.getClearColor(new Color()), ca = R.getClearAlpha();
    const sp = L.m.characters[id], gait = clipFor(id, "walk"), T = L.m.clips[gait].duration;
    const g0 = f < IFR ? bakePose(id, gait, (f / IFR) * T) : bakePose(id, "idle", 0);
    this.colM ??= charMat("clean"); this.maskM ??= new MeshBasicMaterial({ vertexColors: true });
    R.setClearColor(0x000000, 0);
    for (const [rt, m] of [pass ? [this.mk, this.maskM] : [this.rt, this.colM]]) {
      rt.scissorTest = true;
      {
        const g = new BufferGeometry();
        g.setAttribute("position", g0.attributes.position); g.setAttribute("normal", g0.attributes.normal); g.setIndex(g0.index);
        if (!pass && g0.attributes.uv && g0.attributes.mat && g0.attributes._fab) {
          g.setAttribute("uv", g0.attributes.uv); g.setAttribute("mat", g0.attributes.mat); g.setAttribute("_fab", g0.attributes._fab);
        }
        const t = g0.attributes.tint.array, base = g0.attributes.color.array, need = t.length * 3;
        if (!this._c3 || this._c3.length < need) this._c3 = new Float32Array(need);
        const c3 = this._c3.subarray(0, need);
        if (pass) c3.fill(0);
        for (let i = 0; i < t.length; i++) {
          if (pass) { if (t[i] > 0.5) c3[i * 3 + Math.round(t[i]) - 1] = 1; }
          else for (let k = 0; k < 3; k++) c3[i * 3 + k] = base[i * 3 + k];
        }
        g.setAttribute("color", new BufferAttribute(c3, 3));
        const o = new Mesh(g, m); o.scale.setScalar(sp.scale);
        this.scene.add(o);
        for (let d = 0; d < DIRS; d++) {
          o.rotation.y = -(d / DIRS) * Math.PI * 2; // (the cell seen from angle d/DIRS·2π off the figure's front)
          const cell = s + d * (IFR + 1) + f, x = (cell % this.cols) * this.cw, y = Math.floor(cell / this.cols) * this.ch;
          rt.viewport.set(x, y, this.cw, this.ch); rt.scissor.set(x, y, this.cw, this.ch); // (a target's own viewport)
          R.setRenderTarget(rt); R.clear(); R.render(this.scene, this.cam);
        }
        this.scene.remove(o); g.dispose();
      }
    }
    R.setRenderTarget(prev); R.setClearColor(cc, ca);
  }

  begin() { this.n = 0; }

  /** One figure: position, yaw, scale, the frame (0..3 walking, 4 standing), paints and skin, seen from `eye`. */
  add(id, x, y, z, yaw, scale, frame, pa, pb, skin, eye) {
    const s = this.slot(id);
    if (s < 0) return false;
    if (this.n >= this.cap) this.grow();
    const view = Math.atan2(eye.x - x, eye.z - z) - yaw, d = ((Math.round((view / (Math.PI * 2)) * DIRS) % DIRS) + DIRS) % DIRS;
    const cell = s + d * (IFR + 1) + frame, W = this.cw * this.cols, H = this.ch * this.rows;
    this.rect.setXYZW(this.n, ((cell % this.cols) * this.cw) / W, (Math.floor(cell / this.cols) * this.ch) / H, this.cw / W, this.ch / H);
    this.pA.setXYZ(this.n, ...hex3(pa)); this.pB.setXYZ(this.n, ...hex3(pb)); this.pC.setXYZ(this.n, ...hex3(skin));
    this.mesh.setMatrixAt(this.n, _m.compose(_v.set(x, y, z), _q.identity(), _s.set(scale, scale, scale)));
    this.n++;
    return true;
  }

  end() {
    this.mesh.count = this.n;
    for (const a of [this.rect, this.pA, this.pB, this.pC, this.mesh.instanceMatrix]) a.needsUpdate = true;
  }

  grow() {
    this.cap *= 2;
    for (const k of ["rect", "pA", "pB", "pC"]) {
      const a = this[k], b = new InstancedBufferAttribute(new Float32Array(this.cap * a.itemSize), a.itemSize);
      b.array.set(a.array); this[k] = b; this.geo.setAttribute(k, b);
    }
    const m = new InstancedMesh(this.geo, this.mat, this.cap);
    m.instanceMatrix.array.set(this.mesh.instanceMatrix.array); m.frustumCulled = false;
    this.mesh.parent?.add(m); this.mesh.removeFromParent(); this.mesh = m;
  }

  dispose() {
    this.queue.length = 0;
    this.mesh.removeFromParent();
    free(this.rect?.array, this.pA?.array, this.pB?.array, this.pC?.array, this.mesh?.instanceMatrix?.array, this._c3);
    this._c3 = null;
    this.geo.dispose(); this.mat.dispose(); this.rt.dispose(); this.mk.dispose(); this.colM?.dispose(); this.maskM?.dispose();
  }
}

// --- crowds: a few animated figures near the eye, baked-pose instancing further out ------------------------------
const SEATED = 10, SEATS = 6; // m from the eye, and how many: who sits or rides nearest, in the picture, has all of the figure; the others are baked poses, or ride in the far figure
/**
 * new Crowd(parent, {near: 8, nearR: 30, farR: 150, frames: 8, lod2R: 60, shadows: true, renderer, cell}). Beyond lod2R
 * the figures are billboard impostors (class Impostors) when a renderer is given, else LOD2 meshes. Each frame: set each
 * member's x, y, z, yaw (radians,
 * 0 = facing +z), speed (m/s) and optional clip, then crowd.update(dt, eye). The `near` members closest to `eye`
 * within nearR are real skinned characters (LOD0, a pooled AnimationMixer each, GPU skinning); the others within
 * farR are drawn as InstancedMeshes of baked LOD1 poses (one per character × clip × frame, frames spread over a gait
 * cycle; beyond lod2R the LOD2 meshes, 4 frames), shrinking in over the last 10 % of farR so nobody pops. Members keep
 * their gait phase across the switch. shadows: false keeps the instanced (far) figures out of the shadow map.
 * A member may carry paints [A, B] and skin "#hex" (else the character's defaults).
 */
export class Crowd {
  constructor(parent, o = {}) {
    this.parent = parent;
    this.o = { near: 24, nearR: 40, farR: 150, frames: 8, lod2R: 60, shadows: true, ...o };
    this.gpuSkin = o.renderer?.capabilities?.maxVertexTextures !== 0;
    this.members = new Set(); this.pool = new Map(); this.batches = new Map(); this.propBatches = new Map();
    this.live = 0; this.street = null; // (the new people: people/street.js, a switch)
    if (L.fits) this.street = new L.Street(L.fits, peopleFile);
    { const K = L.rode || L; this.masks = K.masks && K.fits ? new K.Masks(K.masks, K.fits, parent) : null; } this.riders = []; this.sees = null; // (live.js, each picture: who rides, {char, c, clip, paints, phase, x, y, z}; whether a place is in the picture)
    crowds.add(this);
  }

  add(m) {
    const ch = L.m.characters[m?.char] ? m.char : "man";
    const h = { char: ch, paints: null, skin: null, hat: undefined, glasses: undefined, faceId: undefined, faceSet: undefined, hair: undefined, hairColor: undefined, build: undefined, living: null, priority: false, baton: false, pose: null, x: 0, y: 0, z: 0, yaw: 0, speed: 0, clip: null, phase: Math.random(), c: null, ...m, char: ch };
    h.paints ||= L.m.characters[h.char].paints;
    h.skin ||= L.m.characters[h.char].skin;
    this.members.add(h);
    return h;
  }

  remove(h) { this.release(h); this.members.delete(h); }

  release(h) {
    if (!h.c) return;
    h.c.doll = h.c._npcLay = null; // (nor how they fell or got up:
    // the next to wear this figure was drawn lying where the last one lay, 100 m from his own bicycle)
    if (h.c.jointUndo) { for (const [o, q] of h.c.jointUndo) o.quaternion.copy(q); h.c.jointUndo = null; }
    if (h.c.dollUndo) { for (const [o, q, P] of h.c.dollUndo) { o.quaternion.copy(q); o.position.copy(P); } h.c.dollUndo = null; }
    if (h.c.panelUndo) { for (const [o, q] of h.c.panelUndo) o.quaternion.copy(q); h.c.panelUndo = null; }
    if (h.c.panels?.length) for (const p of h.c.panels) { p.x = p.v = p.rz = 0; p.prev = null; }
    h.c.lastPos = null;
    h.c.flow = h.c.flow && newFlow();
    if (h.c.undo) { for (const [o, q, y, p] of h.c.undo) { o.quaternion.copy(q); if (y != null) o.position.y = y; if (p) o.position.copy(p); } h.c.undo = null; }
    h.c.layer = null;
    h.c.setForcedProp("prop_baton", false);
    h.c.object.rotation.set(0, 0, 0);
    const sp = L.m.characters[h.char];
    const specGlasses = specGlassesOf(sp);
    h.c.setCardsAllowed(false);
    h.c.setHatVisible(true);
    h.c.setHat(sp.hat);
    h.c.setGlasses(specGlasses);
    h.c.setFace(sp.face || `face_${sp.body}`, sp.faceSet || undefined);
    h.c.setHairColor(null);
    h.c.setBuild(null);
    if (sp.swap_hair && !h.c.lod) h.c.setHair(sp.hair);
    h.c.face(false);
    h.c.object.removeFromParent();
    { const k = h.char + (h.c.kin !== L ? "|rode" : ""); (this.pool.get(k) || this.pool.set(k, []).get(k)).push(h.c); }
    h.c = null;
  }

  batch(id, name, frame, t, lod = 1) {
    const key = `${id}|${name}|${frame}|${lod}`;
    let b = this.batches.get(key);
    if (!b) { b = { geo: bakePose(id, name, t, lod).clone(), mesh: null, cap: 0, n: 0 }; this.batches.set(key, b); }
    if (b.n >= b.cap) this.grow(b);
    return b;
  }

  skinBatch(id, lod = 1) {
    const key = `${id}|${lod}`;
    let b = this.batches.get(key);
    if (!b) {
      const src = skinBatchGeo(id, lod), g = new BufferGeometry();
      for (const k in src.attributes) g.setAttribute(k, src.attributes[k]);
      g.setIndex(src.index); g.boundingBox = src.boundingBox; g.boundingSphere = src.boundingSphere;
      b = { geo: g, mesh: null, cap: 0, n: 0, skinned: true };
      this.batches.set(key, b);
    }
    if (b.n >= b.cap) this.grow(b);
    return b;
  }

  propBatch(pid, a = null, b = null, skin = null) {
    const base = L.props.get(pid).geometry, m = base.userData._tintMask || 0;
    const pa = (m & 2) ? a : null, pb = (m & 4) ? b : null, ps = (m & 8) ? skin : null;
    const key = (pa || pb || ps) ? `${pid}|${pa}|${pb}|${ps}` : pid;
    let batch = this.propBatches.get(key);
    if (!batch) {
      batch = { geo: (pa || pb || ps) ? painted(base, pa, pb, ps) : base, mesh: null, cap: 0, n: 0 };
      this.propBatches.set(key, batch);
    }
    if (batch.n >= batch.cap) {
      const cap = Math.max(16, batch.cap * 2), old = batch.mesh;
      const mesh = new InstancedMesh(batch.geo, L.props.get(pid).material, cap);
      mesh.castShadow = this.o.shadows; byMember(mesh);
      if (old) { mesh.instanceMatrix.array.set(old.instanceMatrix.array); free(old.instanceMatrix?.array); old.removeFromParent(); old.dispose(); }
      this.parent.add(mesh);
      batch.mesh = mesh; batch.cap = cap;
    }
    return batch;
  }

  grow(b) {
    const cap = Math.max(16, b.cap * 2), old = b.mesh;
    if (b.skinned) {
      const prevPP = b.geo.attributes.aPaintPose;
      const PP = new InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      if (old && prevPP) { PP.array.set(prevPP.array); free(prevPP.array); }
      b.geo.setAttribute("aPaintPose", PP);
      for (const k of ["paintB", "paintC"]) {
        const prev = b.geo.attributes[k];
        const A = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);
        if (old && prev) { A.array.set(prev.array); free(prev.array); }
        b.geo.setAttribute(k, A);
      }
    } else {
      for (const k of ["paintA", "paintB", "paintC"]) {
        const prev = b.geo.attributes[k];
        const A = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);
        if (old && prev) { A.array.set(prev.array); free(prev.array); }
        b.geo.setAttribute(k, A);
      }
    }
    const mesh = new InstancedMesh(b.geo, b.skinned ? crowdSkinMaterial() : crowdMaterial(), cap);
    mesh.castShadow = mesh.receiveShadow = this.o.shadows; // (receives too: in the shade of a tree or a house the ones farther off shone)
    if (b.skinned && this.o.shadows) mesh.customDepthMaterial = crowdDepthMaterial();
    b.geo.boundingSphere = new Sphere(new Vector3(0, 0.9, 0), 1.5); /* (in any pose) */ byMember(mesh); mesh.userData.blob = true; // (systems/blobs.js)
    if (old) { mesh.instanceMatrix.array.set(old.instanceMatrix.array); free(old.instanceMatrix?.array); old.removeFromParent(); old.dispose(); }
    this.parent.add(mesh);
    b.mesh = mesh; b.cap = cap;
  }

  /** Enable or disable shadow casting on crowd batches when graphics tier changes. */
  setShadows(on) {
    this.o.shadows = !!on;
    for (const b of this.batches.values()) {
      if (!b.mesh) continue;
      b.mesh.castShadow = b.mesh.receiveShadow = this.o.shadows;
      if (b.skinned && this.o.shadows && !b.mesh.customDepthMaterial) b.mesh.customDepthMaterial = crowdDepthMaterial();
    }
    for (const pb of this.propBatches.values()) if (pb.mesh) pb.mesh.castShadow = this.o.shadows;
  }

  update(dt, eye, anchor = null) {
    const { near, nearR, farR, frames } = this.o, list = [];
    for (const h of this.members) {
      const s = L.m.characters[h.char];
      let name, ts = 1;
      // the figure turns toward its heading at TURN_RATE; while turned away from where it goes the stride shortens
      // (cos of the gap, nothing past 90°): it never walks backwards or sideways
      h.ry = h.ry === undefined ? h.yaw : turnTo(h.ry, h.yaw, TURN_RATE * dt);
      if (h.clip) name = clipFor(h.char, h.clip);
      else ({ name, timeScale: ts } = gaitClip(h.char, (h.gv = h.speed * Math.max(0, Math.cos(angDiff(h.ry, h.yaw))))));
      const c = L.m.clips[name];
      if (name !== h.name) h.name = name;
      h.ts = ts;
      h.phase = (h.phase + (dt * ts) / c.duration) % 1;
      h.dEye = Math.hypot(h.x - eye.x, h.y - eye.y, h.z - eye.z);
      h.d = anchor ? Math.hypot(h.x - anchor.x, h.z - anchor.z) : h.dEye;
      h.s = c.seat ? 1 : s.scale;
      list.push(h);
    }
    // near: the closest ones (a little stickier for those already animated, so the boundary does not flicker)
    // (a member's LOD0 streams in on approach, loadChar: until it is in, the member stays a LOD1 batch)
    const prio = (x) => (x.priority || x.living ? -100 : 0);
    for (const h of this.riders) h.dEye = Math.hypot(h.x - eye.x, h.y - eye.y, h.z - eye.z);
    this.street?.cast([...this.riders, ...list]);
    const sat = new Set((this.street ? [...this.riders, ...list.filter((h) => h.clip === "sit")] : []).filter((h) => h.dEye < SEATED * (h.sat ? 1.1 : 1) && this.street.has(h.char) && (!this.sees || this.sees(h))).sort((a, b) => a.dEye - (a.sat ? 1 : 0) - b.dEye + (b.sat ? 1 : 0)).slice(0, this.o.seats ?? SEATS));
    for (const h of this.riders) try { h.sat = sat.has(h); if (h.sat && this.street.ready(h)) this.street.step(h.c, h, dt); else if (h.c.follow) this.street.rest(h.c, h); } catch (e) { fault(`person ${h.char}`, e); }
    this.masks?.begin(); for (const h of this.riders) if (h.mask && h.dEye < this.o.lod2R) this.masks?.on(h.c, h.mask);
    this.riders.length = 0;
    const inRange = list
      .filter((h) => h.dEye < (h.priority || h.living ? Math.max(nearR, 52) : (h.clip === "sit" ? ((h.sat = sat.has(h)) || (!this.street?.has(h.char) && h.dEye < 5) ? nearR : 0) : nearR) * (h.c ? 1.1 : 1))) // (who sits still needs no bones of their own from a few steps on)
      .sort((a, b) => (a.dEye + prio(a) - (a.c ? 2 : 0)) - (b.dEye + prio(b) - (b.c ? 2 : 0)));
    const topNear = inRange.slice(0, near);
    if ((this._ticks = (this._ticks || 0) + 1) > 3) {
      for (const h of topNear) {
        if (inFlightChars >= 2) break;
        if (waiting() && h.d > 10) continue; // (on the way down: who stands beside the landing)
        if (this.street?.has(h.char)) this.street.ready(h);
        else if (!(h.rode && L.rode) && !L.chars.has(h.char) && !L.parts.has(`people-${h.char}`)) {
          inFlightChars++;
          loadChar(h.char).finally(() => { inFlightChars = Math.max(0, inFlightChars - 1); });
        }
      }
    }
    const nearSet = new Set(inRange.filter((h) => (this.street?.has(h.char) ? this.street.ready(h) || h.priority /* (thrown, or about something of their own: in the far figure on bones of their own until the near one is read; as a stand-in that rider stood there stiff for a second before he fell) */ : (h.rode && L.rode) || L.chars.has(h.char) || h.priority)).slice(0, near));
    for (const h of list) if (h.c && !nearSet.has(h)) this.release(h);
    this.live = 0; this.impostors = 0;
    if (this.o.impostors !== false && this.o.renderer && !this.imp) { this.imp = new Impostors(this.o.renderer, { cell: this.o.cell }); this.parent.add(this.imp.mesh); }
    this.imp?.begin();
    for (const b of this.batches.values()) b.n = 0;
    for (const pb of this.propBatches.values()) pb.n = 0;
    for (const h of list) try { // (whoever cannot be drawn is left out, the others go on)
      if (nearSet.has(h)) {
        let fresh = false;
        if (!h.c) {
          const rode = !!(h.rode && L.rode), P = this.pool.get(h.char + (rode ? "|rode" : "")) || [], pooled = P.splice(P.findIndex((c) => c.follow?.face === h.face), 1)[0] || null; // (one with this face first, else the last)
          const sp = L.m.characters[h.char];
          const specGlasses = specGlassesOf(sp);
          const opt = {
            paints: h.paints,
            skin: h.skin,
            hat: h.hat, hatCol: h.hatCol,
            glasses: h.glasses,
            faceId: h.faceId,
            faceSet: h.faceSet,
            hair: h.hair,
            hairColor: h.hairColor,
            build: h.build,
            cards: h.dEye < 14,
            crowd: true,
            rode, lod: rode || this.street?.has(h.char) || !L.chars.has(h.char) ? 1 : 0, // (a new person's older figure is not seen: the lightest does)
          };
          if (pooled) {
            h.c = pooled;
            h.c.setBuild(h.build);
            h.c.setHairColor(h.hairColor);
            if (sp.swap_hair && !h.c.lod) h.c.setHair(h.hair === undefined ? sp.hair : h.hair);
            h.c.setFace(h.faceId, h.faceSet);
            h.c.setGlasses(h.glasses === undefined ? specGlasses : h.glasses);
            h.c.hatCol = h.hatCol || null; h.c.paints(...h.paints, h.skin);
            h.c.setHat(h.hat === undefined ? sp.hat : h.hat);
          } else {
            h.c = new Character(h.char, opt);
          }
          h.c.name = null;
          fresh = true;
        } else if (h.hat !== undefined && h.c.hat !== (h.hat || null)) {
          h.c.setHat(h.hat);
        }
        const c = h.c;
        if (!c.object.parent) this.parent.add(c.object);
        c.object.position.set(h.x, h.y, h.z); c.object.rotation.set(0, h.ry, 0);
        c.face(h.dEye < (this.o.faceR ?? 6));
        c.level.seen = h.dEye < (c.level.seen ? 8.5 : 9.5) ? 0 : 1; c.level.cast = h.dEye < 5 ? 1 : 2;
        c.setCardsAllowed(h.dEye < 14);
        c.layer = h.living ? (c._npcLay ??= npcLayer(c, rig())) : null;
        if (c.layer) Object.assign(c.layer.st, { living: h.living, pose: h.pose || null, dt });
        c.setHatVisible(!h.living?.hatOff);
        c.setForcedProp("prop_baton", !!h.baton); c.without(h.living?.loadOff || null);
        if (h.clip) {
          const a = c.play(h.name, fresh ? 0 : 0.25);
          a.timeScale = h.ts;
          if (fresh) a.time = h.phase * a.getClip().duration;
        } else { // (walkers: the phase-locked gait blend, chars.js gaitMix; a fresh figure takes up the far stand-in's stride)
          c.move(h.gv, fresh ? 0 : 0.25);
          if (fresh) c.setPhase(h.phase);
        }
        c.update(dt);
        if (c.lod && this.street?.has(h.char)) { if (this.street.ready(h)) this.street.step(c, h, dt); else if (c.follow) this.street.rest(c, h); }
        if (h.mask && (L.fits || c.kin !== L)) this.masks?.on(c, h.mask);
        this.live++;
      } else if (h.d < farR && h.dEye > this.o.lod2R && this.imp && this.imp.add(h.char, h.x, h.y, h.z, h.ry, 1,
        L.m.clips[h.name].speed ? Math.floor(h.phase * IFR) % IFR : IFR, h.paints[0], h.paints[1], h.skin, eye)) {
        this.impostors++;
      } else if (h.d < farR) {
        const lod = h.dEye > this.o.lod2R ? 2 : 1, fr = lod === 2 ? Math.min(4, frames) : frames;
        const c = L.m.clips[h.name], k = c.speed ? Math.floor(h.phase * fr) % fr : 0, pt = c.speed ? (k / fr) * c.duration : 0;
        const f = h.s;
        _m.compose(_v.set(h.x, h.y, h.z), _q.setFromAxisAngle(_up, h.ry), _s.set(f, f, f));
        if (this.gpuSkin) {
          const pose = poseOf(h.char, h.name, pt), b = this.skinBatch(h.char, lod);
          const pa = hex3(h.paints[0]), pb = hex3(h.paints[1]), pc = hex3(h.skin);
          b.mesh.setMatrixAt(b.n, _m);
          b.geo.attributes.aPaintPose.setXYZW(b.n, pa[0], pa[1], pa[2], pose.row);
          b.geo.attributes.paintB.setXYZ(b.n, pb[0], pb[1], pb[2]);
          b.geo.attributes.paintC.setXYZ(b.n, pc[0], pc[1], pc[2]);
          b.n++; if (h.mask && lod < 2 && pose.head && L.fits) this.masks?.far(_m, pose.head, h.char, h.mask, L.m.characters[h.char].scale);
          for (let pi = 0; pi < pose.props.length; pi++) {
            const [pid, pm, skipLod2] = pose.props[pi];
            if (lod > 1 && skipLod2 || pid === h.living?.loadOff) continue;
            const isHat = !isGlassesProp(pid) && /^hat_|helmet/i.test(pid);
            const ha = (isHat && (h.hatCol || L.m.characters[h.char]?.hat_col)) || h.paints[0];
            const pbBatch = this.propBatch(pid, ha, h.paints[1], h.skin);
            pbBatch.mesh.setMatrixAt(pbBatch.n++, _pm.multiplyMatrices(_m, pm));
          }
        } else {
          const b = this.batch(h.char, h.name, k, pt, lod);
          const pa = hex3(h.paints[0]), pb = hex3(h.paints[1]), pc = hex3(h.skin);
          b.mesh.setMatrixAt(b.n, _m);
          b.geo.attributes.paintA.setXYZ(b.n, pa[0], pa[1], pa[2]); b.geo.attributes.paintB.setXYZ(b.n, pb[0], pb[1], pb[2]);
          b.geo.attributes.paintC.setXYZ(b.n, pc[0], pc[1], pc[2]);
          b.n++;
        }
      }
    } catch (e) { fault(`person ${h.char}`, e); }
    this.masks?.end();
    if (this.imp) { this.imp.end(); if (!this.imp.mesh.parent) this.parent.add(this.imp.mesh); }
    for (const b of this.batches.values()) {
      if (!b.mesh) continue;
      b.mesh.count = b.n; b.mesh.visible = b.n > 0;
      if (b.n) {
        b.mesh.instanceMatrix.needsUpdate = true;
        if (b.skinned) {
          b.geo.attributes.aPaintPose.needsUpdate = b.geo.attributes.paintB.needsUpdate = b.geo.attributes.paintC.needsUpdate = true;
        } else {
          for (const k of ["paintA", "paintB", "paintC"]) b.geo.attributes[k].needsUpdate = true;
        }
      }
    }
    for (const pb of this.propBatches.values()) {
      if (!pb.mesh) continue;
      pb.mesh.count = pb.n; pb.mesh.visible = pb.n > 0;
      if (pb.n) pb.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() {
    crowds.delete(this); this.masks?.dispose(); this.street?.dispose(); this.street = null;
    for (const h of this.members) this.release(h);
    for (const cs of this.pool.values()) for (const c of cs) c.dispose();
    for (const b of this.batches.values()) {
      b.mesh?.removeFromParent();
      free(b.mesh?.instanceMatrix?.array, b.mesh?.instanceColor?.array);
      b.mesh?.dispose();
      if (!b.skinned) {
        free(b.geo.attributes.paintA?.array, b.geo.attributes.paintB?.array, b.geo.attributes.paintC?.array);
        b.geo.dispose();
      } else {
        free(b.geo.attributes.aPaintPose?.array, b.geo.attributes.paintB?.array, b.geo.attributes.paintC?.array);
        for (const k of Object.keys(b.geo.attributes)) {
          if (k !== "aPaintPose" && k !== "paintB" && k !== "paintC") b.geo.deleteAttribute(k);
        }
        b.geo.setIndex(null);
        b.geo.dispose();
      }
    }
    for (const pb of this.propBatches.values()) {
      pb.mesh?.removeFromParent();
      free(pb.mesh?.instanceMatrix?.array);
      pb.mesh?.dispose();
    }
    this.imp?.dispose(); this.imp = null;
    this.members.clear(); this.pool.clear(); this.batches.clear(); this.propBatches.clear();
  }
}
export const liveChars = () => live;
const _q = new Quaternion(), _s = new Vector3(), _up = new Vector3(0, 1, 0), _eTmp = new Euler(0, 0, 0, "YXZ");
