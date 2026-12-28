// Lazy per-vehicle standalone catalog streamer (`assets/game/vehicles/manifest.json` v2 + `veh-<id>.glb.gz`).
// Keeps startup / first-frame payloads at 0 bytes: never called from `chars.js:loadChars()`, only invoked lazily
// after the first frame in gameplay. Enforces a strict ref-counted LRU cache (`<= 12` parsed templates in memory).
import { refetch } from "../../app/refetch.js";
import { BufferAttribute, MeshStandardMaterial, Vector3 } from "../../vendor/three/three.module.js";
import { GLTFLoader } from "../../vendor/three/addons/loaders/GLTFLoader.js";
import { gunzip } from "../../app/worldbin.js";
import { free } from "../../core/util.js";
import { disposeTexCpu, onKtxRendererChange, releaseTexCpu, twinned, uploadInBands } from "./world/ktx2.js";
import { shown } from "./shown.js";
import { wear } from "./look/shade.js";
import { loadPaint } from "./veh_paint.js";

export const MAX_CATALOG_LRU = 12;
export const DEFAULT_MAX_INFLIGHT = 2;

const SCOOTER_HINT_RE = /(vision|lead|\bsh\b|air_?blade|vario|pcx|vespa|piaggio|liberty|medley|klara|feliz|evo\d*|theon|vento|attila|janus|grande|nvx|freego|latte|nozza|scooter|tay ga|tay_ga)/i;
const SUV_CHASSIS = new Set(["suv", "mini_suv", "crossover", "mpv", "van", "pickup", "jeep_open", "cabover_truck"]);
const SEAT_CLIP_MAP = { pedal: "ride" };
const TEX_SLOTS = ["map", "normalMap", "roughnessMap", "metalnessMap", "aoMap", "emissiveMap", "alphaMap"];

let env = null;
const E = () => (env ??= { fetch: (...a) => refetch(...a), base: globalThis.document?.baseURI || "http://localhost/" });
const assetUrl = (p) => new URL(p, new URL("assets/game/vehicles/", E().base)).href; // (p: a name, or on the spare host the store's whole address: tools/spare_host.py)

let bridge = null;
let bridgeP = null;
let gen = 0;
let clock = 0;
let manP = null;
let manifestData = null;

const lru = new Map(); // id -> { id, root, spec, geometries, materials, textures, refCount, lastUsed }
const inFlight = new Map(); // id -> Promise<object|null>
const waitQueue = [];
let activeDownloads = 0;
let poolPruner = null;

const statsCounter = { hits: 0, misses: 0, evictions: 0, failures: 0 };

/** Register shared geometry/PBR helpers from `chars.js` to avoid circular ES imports and duplicated prep logic. */
export function bindCatalogBridge(helpers) {
  bridge = helpers;
}

/** Register an idle-pool trim hook so `live.js` can release pooled clones when LRU pressure hits the 12-vehicle cap. */
export function registerPoolPruner(fn) {
  poolPruner = typeof fn === "function" ? fn : null;
}

async function ensureBridge() {
  if (bridge) return bridge;
  bridgeP ??= import("./chars.js").then(() => bridge).catch(() => null);
  return bridgeP;
}

function disposeEntryResources(entry) {
  if (!entry) return;
  for (const mat of [...entry.materials, ...(entry.paint?.made.values() || [])]) {
    try { mat.dispose?.(); } catch {}
  }
  for (const tex of entry.textures) {
    try { disposeTexCpu(tex); } catch {}
  }
  for (const geo of entry.geometries) {
    try {
      for (const k of Object.keys(geo.attributes || {})) {
        const attr = geo.attributes[k];
        if (attr?.array?.buffer) free(attr.array);
      }
      if (geo.index?.array?.buffer) free(geo.index.array);
      geo.dispose?.();
    } catch {}
  }
  entry.materials.clear();
  entry.textures.clear();
  entry.geometries.clear();
  bridge?.prunePaintedCache?.();
}

/** Reset manifest, queued streams, and dispose every cached catalog template (preserving test/host isolation). */
export function configureCatalog(o = {}) {
  env = { fetch: (...a) => refetch(...a), base: globalThis.document?.baseURI || "http://localhost/", ...o };
  manP = null;
  manifestData = null;
  forget();
  statsCounter.hits = statsCounter.misses = statsCounter.evictions = statsCounter.failures = 0;
}
/** Every template and every download under way let go: their pictures live in one renderer only (their CPU copies are freed). */
function forget() {
  gen++;
  inFlight.clear();
  while (waitQueue.length) {
    const item = waitQueue.shift();
    try { item.resolve(null); } catch {}
  }
  activeDownloads = 0;
  for (const entry of lru.values()) disposeEntryResources(entry);
  lru.clear();
}
onKtxRendererChange(forget);

function touchLru(entry) {
  lru.delete(entry.id);
  entry.lastUsed = ++clock;
  lru.set(entry.id, entry);
  return entry;
}

function evictOldestUnpinned(targetMax, excludeId = null) {
  let evicted = 0;
  for (const [id, entry] of [...lru.entries()]) {
    if (lru.size <= targetMax) break;
    if (id === excludeId || entry.refCount > 0) continue;
    lru.delete(id);
    disposeEntryResources(entry);
    statsCounter.evictions++;
    evicted++;
  }
  return evicted;
}

/** Evict oldest `refCount === 0` catalog templates until at most `targetSize` entries stay cached. */
export function trimCatalogLru(targetSize = MAX_CATALOG_LRU) {
  const cap = Math.max(0, Math.min(MAX_CATALOG_LRU, targetSize | 0));
  let n = evictOldestUnpinned(cap);
  if (lru.size > cap && poolPruner) {
    poolPruner(lru.size - cap);
    n += evictOldestUnpinned(cap);
  }
  return n;
}

/** Evict/invalidate any catalog entries parsed with textures skipped in "clean" mode when toggling to "real". */
export function invalidateCleanCatalog() {
  poolPruner?.(MAX_CATALOG_LRU);
  let dropped = 0;
  for (const [id, entry] of [...lru.entries()]) {
    if (entry.parsedQuality !== "clean") continue;
    if (entry.refCount === 0) {
      lru.delete(id);
      disposeEntryResources(entry);
      statsCounter.evictions++;
      dropped++;
    } else {
      entry.staleClean = true;
    }
  }
  return dropped;
}

function ensureHeadroom(neededFree = 1, excludeId = null) {
  const targetMax = Math.max(0, MAX_CATALOG_LRU - neededFree);
  if (lru.size <= targetMax) return true;
  evictOldestUnpinned(targetMax, excludeId);
  if (lru.size > targetMax && poolPruner) {
    poolPruner(lru.size - targetMax);
    evictOldestUnpinned(targetMax, excludeId);
  }
  return lru.size <= targetMax;
}

/** Resolve canonical gameplay class (`scooter`, `underbone`, `bicycle`, `sedan`, `suv`, `bus`, `truck`, `xichlo`, `bagac`). */
export function resolveCatalogClass(id, raw) {
  const cat = String(raw?.category || "").toLowerCase();
  const ch = String(raw?.chassis || "").toLowerCase();
  const text = `${id} ${raw?.name || ""} ${raw?.pdf_section || ""}`;
  if (cat === "bicycle" || ch === "bicycle") return "bicycle";
  if (cat === "trike" || ch === "trike") return id.includes("xichlo") ? "xichlo" : "bagac";
  if (cat === "bus" || ch.startsWith("bus_")) return "bus";
  if (cat === "truck" || ch.startsWith("truck_")) return "truck";
  if (cat === "moto" || ch === "moto") return SCOOTER_HINT_RE.test(text) ? "scooter" : "underbone";
  if (cat === "car" || ch) return SUV_CHASSIS.has(ch) ? "suv" : "sedan";
  return "sedan";
}

/** Resolve physical vehicle kind bucket (`bike`, `trike`, `car`, `bus`). */
export function resolveCatalogKind(cls) {
  if (cls === "scooter" || cls === "underbone" || cls === "bicycle") return "bike";
  if (cls === "xichlo" || cls === "bagac") return "trike";
  if (cls === "bus") return "bus";
  return "car";
}

function normalizeSpec(id, raw, root = null) {
  const cls = resolveCatalogClass(id, raw);
  const kind = resolveCatalogKind(cls);
  const seats = {};
  for (const [k, clip] of Object.entries(raw?.seats || {})) {
    seats[k] = SEAT_CLIP_MAP[clip] || clip;
  }
  const joints = Array.isArray(raw?.joints) ? raw.joints : [];
  const hasSteer = joints.some((j) => j.joint === "steer" || j.name === "steer")
    || (!!root?.getObjectByName?.(`${id}_steer`));
  const hasSteering = joints.some((j) => j.joint === "steering" || j.name === "steering")
    || (!!root?.getObjectByName?.(`${id}_steering`));
  const colors = Array.isArray(raw?.colors) ? raw.colors : [];
  const firstPaint = raw?.paints?.[0]?.hex || colors[0] || "#c8d4dc";
  return {
    ...raw,
    id,
    isCatalog: true,
    class: cls,
    kind,
    watercraft: false,
    seats,
    anchors: raw?.anchors || {},
    wheels: Array.isArray(raw?.wheels) ? raw.wheels : [],
    steer: hasSteer ? "steer" : null,
    steering: hasSteering ? "steering" : null,
    paint: firstPaint,
    paints: raw?.paints || colors,
  };
}

/** Lazy-fetch `assets/game/vehicles/manifest.json` (`version: 2`); resolves `null` on failure without throwing. */
export function loadCatalogManifest() {
  if (manifestData) return Promise.resolve(manifestData);
  const myGen = gen;
  return (manP ??= shown.then(() => E().fetch(assetUrl("manifest.json")))
    .then((r) => (r && r.ok ? r.json() : null))
    .catch(() => null)
    .then((m) => {
      if (myGen !== gen) return null;
      if (!m || m.version !== 2 || !m.vehicles || typeof m.vehicles !== "object") {
        manP = null;
        return null;
      }
      manifestData = m;
      return m;
    }));
}

export const catalogManifest = () => manifestData;
export const catalogEntry = (id) => manifestData?.vehicles?.[id] || null;
export const hasCatalogVehicle = (id) => !!manifestData?.vehicles?.[id];
export const isCatalogVehicleReady = (id) => {
  const e = lru.get(id);
  return !!e && !e.staleClean;
};
export const catalogVehicleIds = () => [...lru.keys()];

export function catalogSpec(id) {
  const cached = lru.get(id);
  if (cached) return cached.spec;
  const raw = manifestData?.vehicles?.[id];
  return raw ? normalizeSpec(id, raw) : null;
}

export function catalogStats() {
  return {
    cap: MAX_CATALOG_LRU,
    size: lru.size,
    inFlight: inFlight.size,
    queued: waitQueue.length,
    manifestReady: !!manifestData,
    hits: statsCounter.hits,
    misses: statsCounter.misses,
    evictions: statsCounter.evictions,
    failures: statsCounter.failures,
    entries: [...lru.values()].map((e) => ({ id: e.id, refCount: e.refCount, lastUsed: e.lastUsed, class: e.spec.class })),
  };
}

/** Our GLBs keep true normals under a node whose uneven scale only dequantizes the positions; the renderer divides normals
 * by that scale, so flat sides shade as if they leaned. Multiply it in first, once per geometry (16 bits: it is divided out again). */
export function trueNormals(scene) {
  scene.updateMatrixWorld(true);
  const seen = new Set(), s = new Vector3(), v = new Vector3();
  scene.traverse((o) => {
    const g = o.geometry, n = g?.attributes?.normal;
    if (!n || o.isSkinnedMesh || seen.has(g)) return;
    seen.add(g);
    s.setFromMatrixScale(o.matrixWorld);
    const hi = Math.max(s.x, s.y, s.z);
    if (Math.min(s.x, s.y, s.z) > hi * 0.999) return;
    s.divideScalar(hi);
    const out = new Int16Array(n.count * 3);
    for (let i = 0; i < n.count; i++) {
      v.fromBufferAttribute(n, i).multiply(s).normalize().multiplyScalar(32767);
      out[i * 3] = Math.round(v.x); out[i * 3 + 1] = Math.round(v.y); out[i * 3 + 2] = Math.round(v.z);
    }
    g.setAttribute("normal", new BufferAttribute(out, 3, true));
  });
}

async function parseCatalogGlbRaw(raw, br, skipTex = !globalThis.document) {
  if (br?.parseGlbRaw) return br.parseGlbRaw(raw, skipTex);
  const buf = await gunzip(raw);
  free(raw);
  if (!buf) throw new Error("no DecompressionStream");
  const loader = new GLTFLoader();
  if (skipTex) loader.register(() => ({ name: "SkipTex", loadTexture: () => Promise.resolve(null) }));
  const gltf = await loader.parseAsync(buf, "");
  free(buf);
  trueNormals(gltf.scene);
  return gltf;
}

function collectMaterialTextures(mat, texSet) {
  if (!mat) return;
  if (Array.isArray(mat)) {
    for (const item of mat) collectMaterialTextures(item, texSet);
    return;
  }
  for (const slot of TEX_SLOTS) {
    const tex = mat[slot];
    if (tex?.isTexture) texSet.add(tex);
  }
}

function prepareCatalogTree(id, rawSpec, gltf, br, parsedQuality = "real") {
  const root = gltf.scene.children.find((c) => c.userData?.id === id)
    || gltf.scene.getObjectByName(id)
    || gltf.scene.children[0]
    || gltf.scene;
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  const lb = br?.getLib?.() || null;
  const quality = lb?.quality || br?.getWantQ?.() || "real";
  const vehMat = lb?.veh || new MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.1 });
  const glassMat = lb?.glass || new MeshStandardMaterial({ color: 0x99b8cc, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.48 });

  root.traverse((n) => {
    const nm = String(n.name || "");
    const u = (n.userData ||= {});
    if (u.plate === "F" || /_plate_f$/i.test(nm)) u.anchor ??= "plate_f";
    else if (u.plate === "R" || /_plate_r$/i.test(nm)) u.anchor ??= "plate_r";

    if (!n.isMesh) return;
    if (n.geometry) geometries.add(n.geometry);
    const isGlass = /_glass$/i.test(nm) || /_glass$/i.test(String(u.part || "")) || u.part === "glass";
    const rawMat = n.material;
    const isPbr = parsedQuality !== "clean" && !isGlass && !!br?.hasEmbeddedPbr?.(rawMat);
    if (isPbr) {
      collectMaterialTextures(rawMat, textures);
      const keepVertexTint = !!u.tint?.length;
      if (keepVertexTint) br?.prep?.(n.geometry);
      const pbrMat = br.wrapEmbeddedPbr(rawMat, n.geometry);
      if (Array.isArray(pbrMat)) for (const pm of pbrMat) materials.add(pm);
      else if (pbrMat) materials.add(pbrMat);
      u._embeddedPbr = true;
      n.material = pbrMat;
    } else {
      br?.prep?.(n.geometry);
      if (rawMat && rawMat !== vehMat && rawMat !== glassMat && Array.isArray(rawMat) === false && rawMat.isMaterial) {
        materials.add(rawMat);
      }
      n.material = isGlass ? wear(glassMat, quality === "real") : vehMat;
    }
    n.castShadow = !isGlass;
  });

  const spec = normalizeSpec(id, rawSpec, root);
  root.userData.spec = spec;
  // (the seats where the shipped body has its saddle, tools/blender/vehicles/fit.py; the files keep the older body's)
  if (rawSpec.fit) for (const k in spec.seats) if (spec.anchors[k]) root.getObjectByName(`${id}_${k}`)?.position.fromArray(spec.anchors[k]);
  root.userData.anchors = spec.anchors;
  return { id, root, spec, geometries, materials, textures, refCount: 0, lastUsed: ++clock, parsedQuality, staleClean: false };
}

function drainQueue() {
  while (activeDownloads < DEFAULT_MAX_INFLIGHT && waitQueue.length) {
    const job = waitQueue.shift();
    if (job.myGen !== gen) { job.resolve(null); continue; }
    activeDownloads++;
    runCatalogDownload(job.id, job.entry, job.myGen)
      .then(job.resolve, () => job.resolve(null))
      .finally(() => {
        if (job.myGen === gen) activeDownloads--; // (forget() has counted the others out)
        drainQueue();
      });
  }
}

async function runCatalogDownload(id, rawSpec, myGen) {
  let br = null;
  try {
    br = await ensureBridge();
    if (myGen !== gen) return null;
    const cur = lru.get(id);
    if (cur && !cur.staleClean) return touchLru(cur).spec;
    if (cur?.staleClean && cur.refCount === 0) {
      lru.delete(id);
      disposeEntryResources(cur);
      statsCounter.evictions++;
    }
    if (!ensureHeadroom(1, id)) return null;

    const quality = br?.getLib?.()?.quality || br?.getWantQ?.() || "real";
    const skipTex = !globalThis.document || quality === "clean";
    const gltf = await twinned(rawSpec.ktx, skipTex, async (light) => {
      const res = await E().fetch(assetUrl(light ? `tex/${id}.glb.gz` : rawSpec.file || `veh-${id}.glb.gz`));
      if (!res?.ok) { if (light) throw new Error(`HTTP ${res?.status}`); return null; }
      return parseCatalogGlbRaw(await res.arrayBuffer(), br, skipTex);
    }, (n) => assetUrl(`tex/${id}_${n}.ktx2`));
    if (!gltf || myGen !== gen) return null;
    // its pictures to the GPU one a turn (prepareCatalogTree uploads what is left at once: 90–150 ms for a car's set)
    const pics = new Set();
    if (!skipTex) gltf.scene.traverse((n) => { if (n.isMesh && !/_glass$/i.test(n.name) && n.userData?.part !== "glass" && br?.hasEmbeddedPbr?.(n.material)) for (const m of [n.material].flat()) for (const k of TEX_SLOTS) if (m[k]?.isTexture) pics.add(m[k]); });
    for (const t of pics) { t.userData.shared = true; /* (the catalogue's, not a town's: world.js dispose took it off the GPU, and its picture is let go once it is there) */ await uploadInBands(releaseTexCpu(t)); await new Promise((r) => setTimeout(r, 30)); }
    const entry = prepareCatalogTree(id, rawSpec, gltf, br, quality);
    entry.paint = skipTex ? null : await loadPaint(id, (f) => assetUrl(`paint/${f}`));
    if (entry.paint?.mask) { entry.textures.add(entry.paint.mask); await uploadInBands(releaseTexCpu(entry.paint.mask)); }
    if (myGen !== gen || !ensureHeadroom(1, id)) {
      disposeEntryResources(entry);
      return null;
    }
    lru.set(id, entry);
    return entry.spec;
  } catch (e) {
    statsCounter.failures++;
    console.warn(`vehicles_catalog(${id}):`, e?.message || e);
    return null;
  }
}

/**
 * Lazily stream and cache `veh-<id>.glb.gz` into the strict `<= 12` LRU template cache.
 * Concurrent calls for the same ID share a single download. Returns the normalized spec or `null` if unavailable.
 */
export async function loadCatalogVehicle(id) {
  if (!id) return null;
  const cached = lru.get(id);
  if (cached && !cached.staleClean) {
    statsCounter.hits++;
    return touchLru(cached).spec;
  }
  if (inFlight.has(id)) return inFlight.get(id);
  statsCounter.misses++;

  const myGen = gen;
  const p = (async () => {
    const man = await loadCatalogManifest();
    if (myGen !== gen || !man) return null;
    const rawSpec = man.vehicles?.[id];
    if (!rawSpec) return null;
    const cachedAfter = lru.get(id);
    if (cachedAfter && !cachedAfter.staleClean) return touchLru(cachedAfter).spec;
    if (!ensureHeadroom(1, id)) return null;

    return new Promise((resolve) => {
      waitQueue.push({ id, entry: rawSpec, myGen, resolve });
      drainQueue();
    });
  })().finally(() => {
    inFlight.delete(id);
  });

  inFlight.set(id, p);
  return p;
}

/**
 * Acquire a ref-counted handle `{ object, spec, release() }` for an already-cached catalog vehicle template.
 * Returns `null` if `id` is not yet resident in the LRU cache.
 */
export function acquireCatalogVehicle(id) {
  const entry = lru.get(id);
  if (!entry || entry.staleClean) return null;
  touchLru(entry);
  entry.refCount++;
  let released = false;
  return {
    object: entry.root,
    spec: entry.spec,
    paint: entry.paint,
    release() {
      if (released) return;
      released = true;
      entry.refCount = Math.max(0, entry.refCount - 1);
      if (entry.staleClean && entry.refCount === 0 && lru.get(id) === entry) {
        lru.delete(id);
        disposeEntryResources(entry);
        statsCounter.evictions++;
      }
    },
  };
}

/**
 * Gently prefetch up to `limit` flagship catalog vehicles one-by-one outside frame bottlenecks.
 * Stops cleanly on navigation/teardown (`isStopped`) or when the LRU headroom target is reached.
 */
export async function prefetchCatalogVehicles(ids, { yieldFn = null, limit = 8, isStopped = null } = {}) {
  const man = await loadCatalogManifest();
  if (!man || isStopped?.()) return 0;
  const target = Math.max(0, Math.min(MAX_CATALOG_LRU, limit | 0));
  let loaded = 0;
  const seen = new Set();
  for (const id of ids || []) {
    if (isStopped?.()) break;
    if (!id || seen.has(id) || !man.vehicles[id]) continue;
    seen.add(id);
    if (lru.has(id)) continue;
    if (lru.size >= target) break;
    const res = await loadCatalogVehicle(id);
    if (res) loaded++;
    if (isStopped?.()) break;
    if (yieldFn) await yieldFn();
  }
  return loaded;
}
