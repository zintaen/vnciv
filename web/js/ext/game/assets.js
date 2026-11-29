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
import { BufferAttribute, BufferGeometry, MeshLambertMaterial } from "../../vendor/three/three.module.js";
import { GLTFLoader } from "../../vendor/three/addons/loaders/GLTFLoader.js";
import { gunzip } from "../../app/worldbin.js";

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
export function configure(o) { env = { fetch: (...a) => fetch(...a), base: globalThis.document?.baseURI, ...o }; kit = kitNow = null; lodMan = null; packs.clear(); ready.clear(); mats.clear(); lods.clear(); }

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

/** A float copy of an attribute (dequantized: getComponent applies the normalisation). */
function f32(a, n = a.itemSize, from = 0) {
  const out = new Float32Array(a.count * n);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = a.getComponent(i, from + k);
  return out;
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
    if (s.attributes._rm) g.setAttribute("rm", new BufferAttribute(f32(s.attributes._rm, 2), 2)); // (culture3d: roughness, metalness per vertex; the PBR tier reads it, Lambert ignores it)
    if (surf) { // tier-A landmark packs (lma-*): the alpha is the surface class (tools/blender/vnkit_lm.py SURF; lmdraw.js), not a tint
      const sc = new Float32Array(c.count);
      for (let i = 0; i < c.count; i++) { sc[i] = Math.round(c.getComponent(i, 3) * 15); tint[i] = 0; }
      g.setAttribute("surf", new BufferAttribute(sc, 1));
    }
    g.setIndex(new BufferAttribute(s.index.array.slice(), 1));
    g.applyMatrix4(o.matrixWorld);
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

/** Load one pack (cached); resolves to its Map, or an empty Map when it is missing or broken (logged once). */
export function loadPack(pack) {
  if (!packs.has(pack)) {
    packs.set(pack, (async () => {
      const k = await manifest(), p = k?.packs?.[pack];
      if (!p) throw new Error(`no pack "${pack}" in kit.json`);
      const man = k.lod ? await (lodMan ??= E().fetch(url(k.lod)).then((r) => (r.ok ? r.json() : null)).catch(() => null)) : null;
      // (tier-A landmarks, lma-*: lmdraw.js draws LOD0 alone, so their coarser levels serve only the lite swap below)
      const mine = Object.entries(man?.assets || {}).filter(([, e]) => e.pack === pack && e.kind === "kit" && (lite || !pack.startsWith("lma-")));
      let lodsDone = null;
      const lodsIn = () => (lodsDone ??= loadLods(pack, mine).catch((e) => console.warn("game assets: LOD", pack, e.message))); // (LOD0 alone is fine)
      const byName = new Map(mine);
      if (lite && p.assets.every((n) => byName.get(n)?.lods.some((l) => l.level === 1))) {
        await lodsIn();
        const m = new Map(p.assets.filter((n) => ready.has(`${n}@1`)).map((n) => [n, ready.get(`${n}@1`)]));
        if (m.size === p.assets.length) { for (const [n, g] of m) ready.set(n, g); return m; }
      }
      const r = await E().fetch(url(p.file));
      if (!r.ok) throw new Error(`${p.file}: HTTP ${r.status}`);
      const buf = await gunzip(await r.arrayBuffer());
      if (!buf) throw new Error("no DecompressionStream");
      const m = await parsePack(buf, pack.startsWith("lma-"));
      for (const [n, g] of m) ready.set(n, g);
      await lodsIn();
      return m;
    })().catch((e) => { console.warn("game assets:", e.message); return new Map(); }));
  }
  return packs.get(pack);
}

/** The coarser levels of a pack's assets (lod.json entries `mine`), registered as "<name>@<level>". */
async function loadLods(pack, mine) {
  const files = new Set(mine.flatMap(([, e]) => e.lods.filter((l) => l.level > 0).map((l) => l.file)));
  const got = new Set();
  await Promise.all([...files].map(async (f) => {
    const r = await E().fetch(url(f));
    if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
    const lv = +f.match(/-l(\d)\.glb/)[1];
    for (const [n, g] of await parsePack(await gunzip(await r.arrayBuffer()), pack.startsWith("lma-"))) { ready.set(`${n}@${lv}`, g); got.add(`${n}@${lv}`); }
  }));
  for (const [n, e] of mine) lods.set(n, { ...e, lods: e.lods.filter((l) => l.level === 0 || got.has(`${n}@${l.level}`)) });
}

/** An asset's LOD entry ({radius, lods: [{level, screen, tris, …}]}, look/lod.js reads it) or null (one level only).
 * getAsset(`${name}@${level}`) gives a coarser level. */
export const lodEntry = (name) => { const e = lods.get(name); return e && e.lods.length > 1 ? e : null; };

/** Load several packs at once (never rejects); resolves to the number of assets available. */
export async function loadKit(list) {
  await Promise.all(list.map(loadPack));
  return assetNames().length;
}

/** The paint patch for a vertex shader: tinted parts × the instance paints (paintA/paintB attributes, as world.js
 * instanced() adds them). Chain it into another onBeforeCompile (e.g. world.js holed()) when needed. */
export function kitPatch(s) {
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float tint;\n#ifdef USE_INSTANCING\nattribute vec3 paintA;\nattribute vec3 paintB;\n#endif\n" + LOD_V)
    .replace("#include <color_vertex>", "#include <color_vertex>\n#ifdef USE_INSTANCING\nvColor.rgb *= tint < 0.5 ? vec3(1.0) : tint < 1.5 ? paintA : paintB;\n#endif")
    .replace("#include <project_vertex>", "#include <project_vertex>\n" + LOD_V2);
  lodFrag(s);
}
/** The LOD crossfade alone (for a material without the kit's paints, e.g. world.js's building tiles). */
export function lodPatch(s) {
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n" + LOD_V).replace("#include <project_vertex>", "#include <project_vertex>\n" + LOD_V2);
  lodFrag(s);
}
function lodFrag(s) { s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vLodT;").replace("void main() {", "void main() {\n" + LOD_F); }
// LOD crossfade (look/lod.js lodFade): attribute lodF = [in0, in1, out0, out1] metres from the camera to the model's
// origin (per instance, or per vertex on a single mesh); a level fades in over in0..in1 and out over out0..out1 by a
// 4×4 ordered dither, the next level the exact complement (no popping, no blending). An end below 1.5 m = no fade
// there (a missing attribute reads 0 or 1). Negative values: the distance is each vertex's own (large meshes such as
// world.js's building tiles, whose origin is far from their nearest parts).
const LOD_V = "attribute vec4 lodF;\nvarying float vLodT;";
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

/**
 * An asset by name: {geometry, material, kit: true} once its pack is loaded; else {geometry: fallback(), material,
 * kit: false} when a fallback (the procedural shape, a merge() geometry) is given; else null.
 */
export function getAsset(name, fallback = null, matOpts) {
  const src = (lite && ready.get(`${name}@1`)) || ready.get(name);
  if (src) { // a new geometry sharing the kit's buffers: instanced() may add its own paintA/paintB to it
    const g = new BufferGeometry();
    for (const k in src.attributes) g.setAttribute(k, src.attributes[k]);
    g.setIndex(src.index); g.boundingBox = src.boundingBox; g.boundingSphere = src.boundingSphere; g.name = name; g.userData = src.userData;
    return { geometry: g, material: kitMaterial(matOpts), kit: true };
  }
  return fallback ? { geometry: fallback(), material: kitMaterial(matOpts), kit: false } : null;
}

/** The kit.json entry of a loaded asset (size, min, landmark, night…), else null. */
export const assetInfo = (name) => (ready.has(name) ? kitNow?.assets?.[name.split("@")[0]] || {} : null);

/** Names loaded so far. */
export const assetNames = () => [...ready.keys()].filter((n) => !n.includes("@")); // (not the LOD levels)

/** URL of a file under web/assets/game (the landmark detail atlas, lmdraw.js). */
export const assetURL = (p) => url(p);
