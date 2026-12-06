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
import { BufferAttribute, BufferGeometry, DoubleSide, MeshDepthMaterial, MeshLambertMaterial, TextureLoader } from "../../vendor/three/three.module.js";
import { GLTFLoader } from "../../vendor/three/addons/loaders/GLTFLoader.js";
import { gunzip } from "../../app/worldbin.js";
import { ktxOK, loadKTX2 } from "./world/ktx2.js";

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

/** Tests (or a non-browser host) set fetch/base; resets the caches. */
export function configure(o) { env = { fetch: (...a) => fetch(...a), base: globalThis.document?.baseURI, ...o }; kit = kitNow = null; lodMan = null; packs.clear(); ready.clear(); mats.clear(); lods.clear(); full.clear(); levelP.clear(); texs.clear(); }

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

/** GLB bytes → Map(name → geometry in merge() layout, node transform applied). */
export async function parsePack(buf, surf = false) {
  const gltf = await new GLTFLoader().parseAsync(buf, "");
  gltf.scene.updateMatrixWorld(true);
  const out = new Map();
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const s = o.geometry, c = s.attributes.color, g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(f32(s.attributes.position), 3));
    g.setAttribute("normal", new BufferAttribute(f32(s.attributes.normal), 3));
    g.setAttribute("color", new BufferAttribute(f32(c, 3), 3));
    const tint = new Float32Array(c.count);
    for (let i = 0; i < c.count; i++) tint[i] = Math.round(c.getComponent(i, 3) * 2);
    g.setAttribute("tint", new BufferAttribute(tint, 1));
    if (s.attributes.uv) g.setAttribute("uv", new BufferAttribute(f32(s.attributes.uv), 2)); // (plants: the foliage atlas, foliageMat)
    if (s.attributes._wind) g.setAttribute("wind", new BufferAttribute(f32(s.attributes._wind), 2)); // (plants: bend, flutter; WIND)
    if (s.attributes._rm) g.setAttribute("rm", new BufferAttribute(f32(s.attributes._rm, 2), 2)); // (culture3d: roughness, metalness per vertex; the PBR tier reads it, Lambert ignores it)
    if (surf) { // tier-A landmark packs (lma-*): the alpha is the surface class (tools/blender/vnkit_lm.py SURF; lmdraw.js), not a tint
      const sc = new Float32Array(c.count);
      for (let i = 0; i < c.count; i++) { sc[i] = Math.round(c.getComponent(i, 3) * 15); tint[i] = 0; }
      g.setAttribute("surf", new BufferAttribute(sc, 1));
    }
    g.setIndex(new BufferAttribute(s.index.array.slice(), 1));
    g.applyMatrix4(o.matrixWorld);
    // (normals, colours and roughness / metalness back to the pack's own 8 bits once the node's turn is applied: the GLB
    // stores them as normalized int8 / uint8, so the colours are exact and a normal moves < 0.4 %; 27 of a vertex's 48
    // bytes less, on the CPU, where the kit stays for its next user, and on the GPU; positions stay floats, they are read)
    g.setAttribute("normal", q8(g.attributes.normal, Int8Array, 127));
    g.setAttribute("color", q8(g.attributes.color, Uint8Array, 255));
    if (g.attributes.rm) g.setAttribute("rm", q8(g.attributes.rm, Uint8Array, 255));
    g.computeBoundingBox(); g.computeBoundingSphere();
    g.name = o.name; g.userData = { ...o.userData }; // (the node's extras: size, min, note; a landmark's deck)
    out.set(o.name, g);
    s.dispose();
  });
  return out;
}

let lite = false;
/** Light devices (phones, the look's clean tier): getAsset(name) gives the asset's LOD1 when it has one (lod.json, tools/lod.py),
 * and a pack whose every asset has a LOD1 loads that file in place of LOD0 (registered under the plain names too), so
 * LOD0 is never downloaded. Call before loadPack. */
export function setLite(on) { lite = !!on; }

/** Load one pack (cached); resolves to its Map, or an empty Map when it is missing or broken (logged once). Only the
 * pack's base level comes (LOD0; in lite LOD1 when every asset has one): coarser levels are fetched per level when an
 * instance first needs one (needLevel), never all up front. */
export function loadPack(pack) {
  if (!packs.has(pack)) {
    packs.set(pack, (async () => {
      const k = await manifest(), p = k?.packs?.[pack];
      if (!p) throw new Error(`no pack "${pack}" in kit.json`);
      const man = await lodTable();
      const mine = Object.entries(man?.assets || {}).filter(([, e]) => e.pack === pack && e.kind === "kit");
      for (const [n, e] of mine) if (!lods.has(n)) lods.set(n, { ...e, lods: e.lods.filter((l) => l.level === 0 || ready.has(`${n}@${l.level}`)) });
      const byName = new Map(mine);
      if (lite && p.assets.every((n) => byName.get(n)?.lods.some((l) => l.level === 1))) {
        await Promise.all(p.assets.map((n) => needLevel(n, 1) || levelP.get(byName.get(n).lods.find((l) => l.level === 1).file)));
        const m = new Map(p.assets.filter((n) => ready.has(`${n}@1`)).map((n) => [n, ready.get(`${n}@1`)]));
        if (m.size === p.assets.length) { for (const [n, g] of m) ready.set(n, g); return m; }
      }
      const r = await E().fetch(url(p.file));
      if (!r.ok) throw new Error(`${p.file}: HTTP ${r.status}`);
      const buf = await gunzip(await r.arrayBuffer());
      if (!buf) throw new Error("no DecompressionStream");
      const m = await parsePack(buf, pack.startsWith("lma-"));
      for (const [n, g] of m) ready.set(n, g);
      return m;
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
  const r = await E().fetch(url(f));
  if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
  for (const [n, g] of await parsePack(await gunzip(await r.arrayBuffer()), pack.startsWith("lma-"))) {
    ready.set(`${n}@${lv}`, g);
    const e = full.get(n);
    if (e) lods.set(n, { ...e, lods: e.lods.filter((l) => l.level === 0 || ready.has(`${n}@${l.level}`)) });
  }
}

/** An asset's LOD entry ({radius, lods: [{level, screen, tris, …}]}, look/lod.js reads it) cut to the levels loaded so
 * far, or null (one level only). getAsset(`${name}@${level}`) gives a coarser level. */
export const lodEntry = (name) => { const e = lods.get(name); return e && e.lods.length > 1 ? e : null; };
/** The whole entry (every level the asset has, loaded or not), or null: the bands an instance should use. */
export const lodFull = (name) => { const e = full.get(name); return e && e.lods.length > 1 ? e : null; };

/** Load several packs at once (never rejects); resolves to the number of assets available. */
export async function loadKit(list) {
  await Promise.all(list.map(loadPack));
  return assetNames().length;
}

/** The paint patch for a vertex shader: tinted parts × the instance paints (paintA/paintB attributes, as world.js
 * instanced() adds them). Chain it into another onBeforeCompile (e.g. world.js holed()) when needed. */
export function kitPatch(s) {
  Object.assign(s.uniforms, LODU);
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float tint;\n#ifdef USE_INSTANCING\nattribute vec3 paintA;\nattribute vec3 paintB;\n#endif\n" + LOD_V)
    .replace("#include <color_vertex>", "#include <color_vertex>\n#ifdef USE_INSTANCING\nvColor.rgb *= tint < 0.5 ? vec3(1.0) : tint < 1.5 ? paintA : paintB;\n#endif")
    .replace("#include <project_vertex>", "#include <project_vertex>\n" + LOD_V2);
  lodFrag(s);
}
/** The LOD crossfade alone (for a material without the kit's paints, e.g. world.js's building tiles). */
export function lodPatch(s) {
  Object.assign(s.uniforms, LODU);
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
const LOD_V = "attribute vec4 lodF;\nvarying float vLodT;\nuniform float uLodRest;";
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
  bool pv = lodF.y < -1.5 || lodF.w < -1.5; vec4 lf = abs(lodF); // (negative: by each vertex's own distance)
#ifdef USE_INSTANCING
  vec3 lo = (modelMatrix * instanceMatrix * vec4(pv ? transformed : vec3(0.0), 1.0)).xyz;
#else
  vec3 lo = (modelMatrix * vec4(pv ? transformed : vec3(0.0), 1.0)).xyz;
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
  m.userData.gm = { kit: {} }; // (the WebGPU path rebuilds it with the paints: gpu.js)
  mats.set(key, m);
  return m;
}

// --- plants (stream real3): wind and leaf cards ---------------------------------------------------------------------
/** The wind every plant sways in: the game loop advances uWindTime (s) once a frame (world.js draw); uWindStrength 0
 * calm … 1 a fresh breeze … 2 a gale (weather may set it). */
export const WIND = { uWindTime: { value: 0 }, uWindStrength: { value: 1 } };
// per vertex `wind` (GLB _WIND, tools/blender/vnkit_lib.py): x = bend (follows the sway, ×0.6 m at strength 1; 0 at the
// ground), y = flutter (leaf-card tips); the phase from the instance's position, so no two trees move as one
const WIND_V = `{ mat4 wm = modelMatrix;
#ifdef USE_INSTANCING
  wm = wm * instanceMatrix;
#endif
  float ph = dot(wm[3].xz, vec2(0.37, 0.23)), wt = uWindTime, ws = uWindStrength;
  vec3 wd = normalize((vec4(0.8, 0.0, 0.6, 0.0) * wm).xyz + 1e-5);
  transformed += wd * wind.x * 0.6 * ws * (0.55 + 0.35 * sin(wt * 0.9 + ph) + 0.15 * sin(wt * 2.1 + ph * 1.7));
  transformed += vec3(0.4, 1.0, 0.3) * wind.y * 0.07 * ws * sin(wt * 5.3 + ph * 3.0 + dot(position, vec3(2.1, 1.3, 1.7))); }`;
/** The wind patch (chain it into any onBeforeCompile of a plant's material; a geometry without `wind` must not use it). */
export function windPatch(s) {
  Object.assign(s.uniforms, WIND);
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 wind;\nuniform float uWindTime;\nuniform float uWindStrength;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\n" + WIND_V + (s.vertexShader.includes("varying float vLeaf;") ? "\nvLeaf = max(vLeaf, step(0.01, wind.y));\nvPlant = 1.0;" : ""));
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
  const paints = s.vertexShader.includes("attribute vec3 paintA");
  if (paints) s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vPA;\nvarying vec3 vPB;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\n#ifdef KIT_IMP\n#ifdef USE_INSTANCING\nvPA = paintA; vPB = paintB;\n#else\nvPA = vec3(1.0); vPB = vec3(1.0);\n#endif\n#endif");
  s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\n" + (paints ? "varying vec3 vPA;\nvarying vec3 vPB;\n" : ""))
    .replace("#include <map_fragment>", `#include <map_fragment>
#if defined(KIT_IMP) && defined(USE_MAP)
{ float ta = texture2D(map, vMapUv).a; diffuseColor.a = step(0.45, ta);${paints ? "\n  diffuseColor.rgb *= ta > 0.9 ? vPB : ta > 0.7 ? vPA : vec3(1.0);" : ""} }
#endif`);
}
const texs = new Map(); // map key ("fol" = the leaf atlas, else an impostor file) → {tex, users: Set of materials}
function texOf(key) {
  let t = texs.get(key);
  if (t) return t;
  texs.set(key, (t = { tex: null, users: new Set(), p: null }));
  if (globalThis.document) t.p = (async () => { // the leaf atlas tier: the largest ≤ lod.json budgets.tiers[tier].maxTex (tools/foliage_tex.py)
    let f = key;
    if (key === "fol") {
      const [m, l] = await Promise.all([E().fetch(url("tex/foliage.json")).then((r) => r.json()), lodTable()]), cap = l?.budgets?.tiers?.[lite ? "clean" : "real"]?.maxTex || 512;
      f = "tex/" + m.albedo.filter((x) => x.size <= cap).sort((a, b) => b.size - a.size)[0].file;
    }
    // the leaf atlas compressed where the transcoder may run (world/ktx2.js: tools/ktx2_twins.py, rows as the WebP's)
    const webp = () => new TextureLoader().loadAsync(url(f));
    const x = key === "fol" && ktxOK() ? await loadKTX2(url(f.replace(/\.webp$/, ".ktx2"))).catch(webp) : await webp();
    x.flipY = false; x.anisotropy = lite ? 2 : 4; // (glTF UVs; values used as they are, like the vertex colours)
    t.tex = x;
    for (const m of t.users) { m.map = x; m.needsUpdate = true; }
  })().catch((e) => console.warn("game assets: foliage", key, e.message));
  return t;
}
/** Settles when every plant texture asked for so far has loaded or failed (tools/twofive_bake.py waits on it). */
export const plantsReady = () => Promise.all([...texs.values()].map((t) => t.p));
const fol = new WeakMap(), isFol = new WeakSet();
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
  if (!g?.attributes.wind || isFol.has(base)) return base;
  const key = g.attributes.uv ? g.userData?.impostor || "fol" : "", by = fol.get(base) || new Map();
  fol.set(base, by);
  let m = by.get(key);
  if (m) return m;
  m = base.clone();
  const ob = base.onBeforeCompile, ck = base.customProgramCacheKey;
  m.onBeforeCompile = (s, r) => { ob.call(base, s, r); windPatch(s); };
  m.customProgramCacheKey = () => ck.call(base) + "|wind";
  if (key) { const t = texOf(key); m.side = DoubleSide; m.alphaTest = 0.45; m.map = t.tex; t.users.add(m); if (key !== "fol") m.defines = { ...m.defines, KIT_IMP: "" }; }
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
  const src = (lite && ready.get(`${name}@1`)) || ready.get(name);
  if (src) { // a new geometry sharing the kit's buffers: instanced() may add its own paintA/paintB to it
    const g = new BufferGeometry();
    for (const k in src.attributes) g.setAttribute(k, src.attributes[k]);
    g.setIndex(src.index); g.boundingBox = src.boundingBox; g.boundingSphere = src.boundingSphere; g.name = name; g.userData = src.userData;
    return { geometry: g, material: plantMat(g, kitMaterial(matOpts)), depth: g.attributes.wind ? plantDepth() : undefined, kit: true };
  }
  return fallback ? { geometry: fallback(), material: kitMaterial(matOpts), kit: false } : null;
}

/** Map units from the camera to a tile → its kit models' level (the street tiles' and the country layer's life); past
 *  2 km none (HIDE): the haze is two thirds closed there and the ground's far paint stands for the trees and houses
 *  (perf study 2026-12-07: past 2.4 km they were ~300 of ~540 draw calls and ~1 M triangles at the Hà Nội start). */
export const HIDE = 9;
export const KIT_LV = [[0.75, 0], [2.5, 1], [10, 2], [Infinity, HIDE]];
/** The kit instances e.kit (userData.model: their asset) at the level distance d (map units) asks (KIT_LV: the far
 *  tiles' trees and houses are LOD1–2, about a third of the triangles; only the nearest casts shadows); a level not
 *  fetched yet starts loading (the next call tries again). e.lv: the level they are at (-1 at first). */
export function relevel(e, phone, d) {
  const lv = KIT_LV.find(([r]) => d < r)[1];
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
  for (const im of e.kit) im.castShadow = !phone && lv === 0;
  e.lv = lv;
}

/** A painted kit geometry off the GPU: only its own paints (paintA / paintB). Its other attributes and index are the kit
 *  level's, shared with every other tile drawing that model: three's dispose would delete their GL buffers under the
 *  other tiles' vertex array objects ("no buffer is bound to enabled attribute", regress 220_country3d). */
export function dropPainted(g) {
  for (const k of Object.keys(g.attributes)) if (k !== "paintA" && k !== "paintB") g.deleteAttribute(k);
  g.setIndex(null);
  g.dispose();
}

/** The kit.json entry of a loaded asset (size, min, landmark, night…), else null. */
export const assetInfo = (name) => (ready.has(name) ? kitNow?.assets?.[name.split("@")[0]] || {} : null);

/** Names loaded so far. */
export const assetNames = () => [...ready.keys()].filter((n) => !n.includes("@")); // (not the LOD levels)

/** URL of a file under web/assets/game (the landmark detail atlas, lmdraw.js). */
export const assetURL = (p) => url(p);
