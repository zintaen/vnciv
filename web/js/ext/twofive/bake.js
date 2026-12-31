// Build-time sprite baking for the 2.5D layer's fallback (tools/twofive_bake.py drives it in headless Chromium; nothing
// imports it at run time). The sprites are rendered FROM THE SAME MODELS the layer draws (the kit's LOD0 files and the
// rigged chars.json figures, the layer's own plan-oblique projection and a fixed sun), so a device that cannot run the 3D
// layer sees the same things flat: every model in the entity catalog (447/447), every models.js entry, every vehicle of
// the streets (street/fleet.js) in each colour it is met in, and every landmark model (scene + country lma-*). → {png, pngs, index, size, sizes}.
import {
  WebGLRenderer, Scene, Camera, DirectionalLight, HemisphereLight, Mesh, PlaneGeometry, ShadowMaterial, PCFShadowMap,
  InstancedMesh, InstancedBufferAttribute, Matrix4, Quaternion, Vector3,
} from "../../vendor/three/three.module.js";
import {
  manifest, lodTable, needLevel, levelDone, getAsset, levelsOf, loadPack, packOf, kitInfo, plantsReady, dress, lodFull,
  configure as assetsConfigure,
} from "../game/assets.js";
import {
  loadChars, loadChar, character, setCharQuality, configure as charsConfigure,
} from "../game/chars.js";
import { MODELS } from "./models.js";
import { obliqueMatrix, screenOf, sunDir } from "./proj.js";
import { FIGURE_MAX_PX } from "../../core/scale.js";
import { agentPaint } from "../street/mix.js";
import { FLEET, SERVICE_FLEET, lookOf } from "../street/fleet.js";

export const HEADINGS = 16;
const SUN = [48, 150]; // elevation, azimuth (°): a late-morning sun from the south-south-east, shadows to the north-west
const VEH_PX_M = 3, FIG_PX_M = 6, BOAT_PX_M = 2, H_PX_M = 1.2, LM_PX_M = 0.6, PAD = 2; // device px per metre baked
const ATLAS_W = 4096, PAGE_MAX = 4096; // within WebGL MAX_TEXTURE_SIZE and well under Cloudflare 25 MiB cap
const UP = new Vector3(0, 1, 0);
const BATCH_MODELS = 20, BATCH_PACKS = 8, BATCH_BYTES = 3 * 1024 * 1024, CHAR_BATCH = 6;

function catalogOpts(a) {
  const d = a.domain;
  if (d === "building" || d === "structure" || d === "flora") return { headings: 1, pxPerM: H_PX_M, law: false };
  if (d === "prop" || d === "fx") return { headings: 1, pxPerM: H_PX_M, law: true };
  if (d === "vehicle" || d === "rail") return { headings: HEADINGS, pxPerM: VEH_PX_M, law: true };
  if (d === "vessel") return { headings: HEADINGS, pxPerM: BOAT_PX_M, law: true };
  return { headings: HEADINGS, pxPerM: FIG_PX_M, law: true }; // animal, person
}

/** Reads all 10 catalog domains + chars.json to collect every catalog model and rigged character entry. */
async function catalogEntries(jsonFetch) {
  const catIdx = await jsonFetch(new URL("../../../data/catalog/index.json", import.meta.url).href).then((r) => r.json()).catch(() => null);
  const charsDoc = await jsonFetch(new URL("../../../assets/game/chars/chars.json", import.meta.url).href).then((r) => r.json()).catch(() => null);
  const kitItems = [], charItems = new Map();
  if (catIdx?.domains) {
    const docs = await Promise.all(Object.values(catIdx.domains).map((d) => jsonFetch(new URL(`../../../data/catalog/${d.file}`, import.meta.url).href).then((r) => r.json()).catch(() => null)));
    for (const doc of docs) {
      for (const a of doc?.archetypes || []) {
        const v = a.visual || {}, ms = [v.lod_far ?? v.model].flat().filter(Boolean);
        const pp = v.paints?.[0] || null;
        const opts = catalogOpts(a);
        for (const name of ms) {
          kitItems.push({ name, ...opts, paints: [pp?.[0] ?? null], paintB: pp?.[1], size: v.scale?.true_m || null });
        }
        if (v.chars && !charItems.has(v.chars)) {
          charItems.set(v.chars, { name: `char_${v.chars}`, headings: HEADINGS, paints: [null], pxPerM: FIG_PX_M, law: true, chars: v.chars, size: v.scale?.true_m || null });
        }
      }
    }
  }
  for (const [cid, c] of Object.entries(charsDoc?.characters || {})) {
    if (!charItems.has(cid)) {
      charItems.set(cid, { name: `char_${cid}`, headings: HEADINGS, paints: [null], pxPerM: FIG_PX_M, law: true, chars: cid, size: [0.5, Math.round(1.66 * (c.scale || 1) * 100) / 100, 0.3] });
    }
  }
  return { kitItems, charItems: [...charItems.values()] };
}

/** Every colour the street's vehicles are met in (street/fleet.js): their far copy → [hex, …], the one it was photographed in first. */
export function fleetColours(info = kitInfo) {
  const out = new Map();
  for (const [kind, svc] of [...Object.keys(FLEET).map((k) => [k, null]), ...Object.keys(SERVICE_FLEET).map((s) => ["suv", s]), ["sedan", "police"]]) for (let n = 0; n < 4000; n++) {
    const { model, hex } = lookOf(kind, n, info, svc), name = `st_${model}`;
    if (info(name)) (out.get(name) || out.set(name, new Set()).get(name)).add(hex || "#ffffff");
  }
  return new Map([...out].map(([name, s]) => { const own = info(name).colours?.[0]; return [name, s.has(own) ? [own, ...[...s].filter((h) => h !== own)] : [...s]]; }));
}

/** The models a map figure can be (models.js: every sheet; the shared-sim vehicle kinds), all landmark models, and all
 *  catalog archetypes (kit models + rigged chars): [{name, headings, paints, pxPerM, ...}]. */
export function bakeList(landmarks = [], extra = []) {
  const out = new Map();
  const add = (name, o) => { const e = out.get(name); if (!e) out.set(name, { name, ...o }); else e.law ||= o.law; };
  for (const [name, paints] of fleetColours()) add(name, { headings: HEADINGS, paints, pxPerM: VEH_PX_M, law: true });
  for (const kinds of Object.values(MODELS)) for (const m of Object.values(kinds)) for (const name of m.fleet ? [] : [m.asset].flat()) {
    const pp = m.paints || kitInfo(name)?.life?.paints?.[0] || null, paints = [pp?.[0] ?? null], paintB = pp?.[1];
    if (m.unit === "h" || m.still) add(name, { headings: 1, paints, paintB, pxPerM: H_PX_M, law: m.unit !== "h" });
    else add(name, { headings: HEADINGS, paints, paintB, pxPerM: m.unit === "len" ? BOAT_PX_M : m.unit === "moto" ? VEH_PX_M : FIG_PX_M, law: true });
  }
  for (const name of landmarks) add(name, { headings: 1, paints: [null], pxPerM: LM_PX_M, landmark: true, law: false });
  for (const item of extra) {
    if (typeof item === "string") {
      if (kitInfo(item)) add(item, { headings: 1, paints: [kitInfo(item)?.life?.paints?.[0]?.[0] ?? null], pxPerM: H_PX_M, law: true });
    } else if (item?.name && (item.chars || kitInfo(item.name))) {
      const pp = item.paints?.[0] != null ? item.paints : [kitInfo(item.name)?.life?.paints?.[0]?.[0] ?? null];
      const paintB = item.paintB ?? kitInfo(item.name)?.life?.paints?.[0]?.[1];
      add(item.name, { ...item, paints: pp, paintB });
    }
  }
  return [...out.values()];
}

function makeCachedFetch() {
  const jsonCache = new Map();
  return async (input, init) => {
    const u = typeof input === "string" ? input : input.url;
    if (!init?.method && /\.json($|\?)/i.test(u)) {
      let p = jsonCache.get(u);
      if (!p) {
        p = fetch(input, init).then(async (r) => ({ ok: r.ok, status: r.status, text: await r.text() }));
        jsonCache.set(u, p);
      }
      const d = await p;
      return new Response(d.text, { status: d.status, headers: { "Content-Type": "application/json" } });
    }
    return fetch(input, init);
  };
}

/** Finest available level (LOD0 preferred; falls back to next finest non-impostor level). */
function lvOf(n) {
  const ls = levelsOf(n).filter((l) => l !== lodFull(n)?.impostor?.level);
  if (ls.includes(0)) return 0;
  return ls.length ? Math.min(...ls) : 0;
}

function geoPoints(geo) {
  const p = geo.attributes.position, step = Math.max(1, (p.count / 4000) | 0);
  const pts = [];
  for (let i = 0; i < p.count; i += step) pts.push(p.getX(i), p.getY(i), p.getZ(i));
  return { pts: new Float32Array(pts), maxY: geo.boundingBox?.max?.y ?? 2 };
}

function posedCharPoints(c) {
  c.object.updateMatrixWorld(true);
  const pts = [], v = new Vector3();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const push = (x, y, z) => {
    pts.push(x, y, z);
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  };
  c.object.traverse((n) => {
    if (!n.isMesh || !n.visible) return;
    const pos = n.geometry?.attributes?.position;
    if (!pos) return;
    const step = Math.max(1, (pos.count / 2000) | 0);
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i);
      if (n.isSkinnedMesh) n.applyBoneTransform(i, v); // (→ the mesh's own frame: a skinned hat's is quantized, 1 unit a fraction of a mm)
      v.applyMatrix4(n.matrixWorld);
      push(v.x, v.y, v.z);
    }
  });
  const size = Number.isFinite(minX)
    ? [Math.round((maxX - minX) * 1000) / 1000, Math.round((maxY - minY) * 1000) / 1000, Math.round((maxZ - minZ) * 1000) / 1000]
    : [0.5, 1.66, 0.3];
  return { pts: new Float32Array(pts), maxY: Number.isFinite(maxY) ? maxY : 1.66, size };
}

function screenBox(pts, maxY, s, yaw) {
  const A = [1, 0, 0, -1, 0, 0];
  const q = new Quaternion().setFromAxisAngle(UP, yaw), v = new Vector3();
  let x0 = 0, x1 = 0, y0 = 0, y1 = 0;
  for (let i = 0; i < pts.length; i += 3) {
    v.set(pts[i], pts[i + 1], pts[i + 2]).applyQuaternion(q);
    const [sx, sy] = screenOf({ x: 0, y: 0, scale: s, w: 0, h: 0 }, A, v.x, -v.z, v.y);
    x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
  }
  const sh = (maxY || 2) * s * 0.9; // room for the shadow to the north-west
  return [x0 - sh - PAD, y0 - sh - PAD, x1 + PAD + 1, y1 + PAD + 1];
}

function buildKitBatches(items, kitDoc) {
  const byPack = new Map();
  for (const o of items) {
    const p = packOf(o.name) || "_none";
    if (!byPack.has(p)) byPack.set(p, []);
    byPack.get(p).push(o);
  }
  const batches = [];
  let curItems = [], curPacks = [], curBytes = 0;
  const flush = () => {
    if (curItems.length) batches.push({ packs: curPacks, items: curItems });
    curItems = []; curPacks = []; curBytes = 0;
  };
  for (const p of [...byPack.keys()].sort()) {
    const pItems = byPack.get(p), pBytes = kitDoc?.packs?.[p]?.bytes || 0;
    if (curItems.length && (curItems.length + pItems.length > BATCH_MODELS || curPacks.length >= BATCH_PACKS || curBytes + pBytes > BATCH_BYTES)) {
      flush();
    }
    curPacks.push(p);
    curItems.push(...pItems);
    curBytes += pBytes;
    if (curItems.length >= BATCH_MODELS || curBytes >= BATCH_BYTES) flush();
  }
  flush();
  return batches;
}

function disposeKitAsset(a) {
  if (!a) return;
  a.geometry?.dispose?.();
  const mats = Array.isArray(a.material) ? a.material : [a.material];
  for (const m of mats) {
    if (!m) continue;
    for (const k of ["map", "normalMap", "roughnessMap", "metalnessMap", "aoMap", "emissiveMap", "alphaMap"]) {
      m[k]?.dispose?.();
    }
    m.dispose?.();
  }
}

async function loadKitBatch(batch, lvs) {
  const needPacks = new Set();
  const needLvs = [];
  for (const o of batch.items) {
    const lv = lvs.get(o.name) ?? 0;
    if (lv) { needLevel(o.name, lv); needLvs.push([o.name, lv]); }
    else { const p = packOf(o.name); if (p) needPacks.add(p); }
  }
  for (const p of needPacks) await loadPack(p);
  for (const [n, lv] of needLvs) await levelDone(n, lv);
  await plantsReady();
}

export async function bake({ landmarks = [], mip = 0, prev = 0, only = null } = {}) {
  const cachedFetch = makeCachedFetch();
  assetsConfigure({ fetch: cachedFetch });
  const kitDoc = await manifest();
  await lodTable();
  const { kitItems, charItems } = await catalogEntries(cachedFetch);
  const extra = [...kitItems, ...charItems];

  const need = (o) => {
    const z = o.size || kitInfo(o.name)?.size || [1, 1, 1];
    return FIGURE_MAX_PX / Math.max(z[0], z[2]) / 1.5;
  };
  const onlySet = Array.isArray(only) && only.length ? new Set(only) : null;
  const baseList = mip
    ? bakeList([], extra).filter((o) => o.law && !o.landmark && need(o) > Math.max(o.pxPerM, prev)).map((o) => ({ ...o, pxPerM: mip }))
    : bakeList(landmarks, extra);
  const list = onlySet ? baseList.filter((o) => onlySet.has(o.name)) : baseList;
  if (!list.length) {
    return { png: "", pngs: [], index: { version: 2, sun: SUN, models: {} }, size: [0, 0], sizes: [] };
  }

  const kitList = list.filter((o) => !o.chars);
  const charList = list.filter((o) => o.chars);
  const kitBatches = buildKitBatches(kitList, kitDoc);

  // Record finest LOD and kit metadata before resetting between batches
  const lvs = new Map(), sizes = new Map();
  for (const o of kitList) {
    lvs.set(o.name, lvOf(o.name));
    sizes.set(o.name, kitInfo(o.name)?.size || o.size || null);
  }
  for (const o of charList) sizes.set(o.name, o.size || null);

  const index = {
    version: 2,
    sun: SUN,
    rules: "Rendered by tools/twofive_bake.py from the role-play's kit models (LOD0, or finest available lod.json level) and rigged chars.json figures with the 2.5D layer's plan-oblique projection (ext/twofive/proj.js) and a fixed late-morning sun; per model `headings` cells (heading k = k × 360°/headings from east, counter-clockwise; one = unturned) for each body paint (null = the model's own colours).",
    models: {},
  };
  const jobs = [];
  const addJobs = (o, pts, maxY) => {
    const e = (index.models[o.name] = { headings: o.headings, paints: o.paints, pxPerM: o.pxPerM, size: sizes.get(o.name) || null, cells: [] });
    o.paints.forEach((paint, pi) => {
      for (let hk = 0; hk < o.headings; hk++) {
        const h = o.headings === 1 ? -Math.PI / 2 : (hk * 2 * Math.PI) / o.headings;
        const b = screenBox(pts, maxY, o.pxPerM, h + Math.PI / 2);
        const pp = paint ? [paint, o.name.startsWith("st_") ? agentPaint(0, pi)[1] : o.paintB ?? "#5b3a24"] : null;
        jobs.push({ name: o.name, chars: o.chars || null, h, paint: pp, s: o.pxPerM, b, out: (c) => { e.cells[pi * o.headings + hk] = c; } });
      }
    });
  };

  // --- Pass 1: measure bounding boxes sequentially in bounded batches ------------------------------------------------
  for (const batch of kitBatches) {
    assetsConfigure({ fetch: cachedFetch });
    await manifest(); await lodTable();
    await loadKitBatch(batch, lvs);
    for (const o of batch.items) {
      const lv = lvs.get(o.name) ?? 0;
      const a = getAsset(lv ? `${o.name}@${lv}` : o.name);
      if (!a) continue;
      const { pts, maxY } = geoPoints(a.geometry);
      addJobs(o, pts, maxY);
      disposeKitAsset(a);
    }
  }
  assetsConfigure({ fetch: cachedFetch });

  if (charList.length) {
    charsConfigure({ fetch: cachedFetch });
    await loadChars();
    setCharQuality("clean");
    for (let i = 0; i < charList.length; i += CHAR_BATCH) {
      const slice = charList.slice(i, i + CHAR_BATCH);
      await Promise.all(slice.map((o) => loadChar(o.chars)));
      for (const o of slice) {
        const c = character(o.chars);
        if (!c) continue;
        c.play("idle", 0);
        c.update(0);
        const { pts, maxY, size } = posedCharPoints(c);
        sizes.set(o.name, o.size || size);
        addJobs(o, pts, maxY);
        c.dispose();
      }
    }
    charsConfigure({});
  }

  // --- Shelf packing across 4096×4096 pages (both base and mips) ---------------------------------------------------
  const atlasW = ATLAS_W, pageMax = PAGE_MAX;
  const order = jobs.map((j, i) => i).sort((p, q) => (jobs[q].b[3] - jobs[q].b[1]) - (jobs[p].b[3] - jobs[p].b[1]));
  let x = 0, y = 0, rowH = 0, page = 0;
  const pageH = [];
  for (const i of order) {
    const j = jobs[i], w = Math.ceil(j.b[2] - j.b[0]), h = Math.ceil(j.b[3] - j.b[1]);
    if (w > atlasW || h > pageMax) {
      throw new Error(`cell too large for ${j.name}: ${w}x${h} > ${atlasW}x${pageMax}`);
    }
    if (x + w > atlasW) { x = 0; y += rowH; rowH = 0; }
    if (y + h > pageMax) { pageH[page++] = y; x = 0; y = 0; rowH = 0; }
    j.r = [x, y, w, h]; j.page = page; x += w; rowH = Math.max(rowH, h);
  }
  pageH[page] = Math.max(1, y + rowH);
  const multiPage = page > 0;

  let maxCellW = 256, maxCellH = 256;
  for (const j of jobs) {
    maxCellW = Math.max(maxCellW, j.r[2]);
    maxCellH = Math.max(maxCellH, j.r[3]);
  }
  const tileW = Math.min(atlasW, maxCellW), tileH = Math.min(pageMax, maxCellH);

  // Page 2D canvases collect rendered cells without holding a giant WebGL framebuffer or all packs in GPU memory
  const pageCanvases = pageH.map((H) => {
    const cv = document.createElement("canvas");
    cv.width = atlasW; cv.height = H;
    return cv;
  });
  const pageCtxs = pageCanvases.map((cv) => cv.getContext("2d"));

  // --- Pass 2: render sequentially in bounded batches --------------------------------------------------------------
  const glCanvas = document.createElement("canvas");
  const R = new WebGLRenderer({ canvas: glCanvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  R.setClearColor(0, 0); R.shadowMap.enabled = true; R.shadowMap.type = PCFShadowMap; R.setPixelRatio(1);
  R.setSize(tileW, tileH, false);
  R.setScissorTest(true);

  const scene = new Scene(), cam = new Camera();
  const sun = new DirectionalLight(0xfff4e6, 2.4), hemi = new HemisphereLight(0xdfe8f2, 0x8c8270, 1.1), d = sunDir(...SUN);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target, hemi);
  const catcher = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new ShadowMaterial({ color: 0x1d2433, opacity: 0.3, depthWrite: false }));
  catcher.receiveShadow = true; scene.add(catcher);

  const A = [1, 0, 0, -1, 0, 0];
  const tm = new Matrix4(), tq = new Quaternion(), M = new Array(16), origin = new Vector3(0, 0, 0), one = new Vector3(1, 1, 1);
  const rgb = (hx) => [1, 3, 5].map((o) => parseInt(hx.slice(o, o + 2), 16) / 255);

  const jobsByModel = new Map();
  for (const j of jobs) {
    let arr = jobsByModel.get(j.name);
    if (!arr) jobsByModel.set(j.name, (arr = []));
    arr.push(j);
  }

  const renderCell = (j) => {
    const [rx, ry, w, h] = j.r, ax = -j.b[0], ay = -j.b[1];
    obliqueMatrix({ x: (w / 2 - ax) / j.s, y: (h / 2 - ay) / j.s, scale: j.s, w, h }, A, M);
    cam.projectionMatrix.fromArray(M); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    const span = Math.max(w, h) / j.s;
    sun.position.set(d[0] * 1000, d[1] * 1000, d[2] * 1000); sun.target.position.set(0, 0, 0);
    const sc = sun.shadow.camera; sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.near = 1; sc.far = 3000; sc.updateProjectionMatrix();
    catcher.scale.set(span * 2, 1, span * 2);
    R.setViewport(0, 0, w, h); R.setScissor(0, 0, w, h); R.clear();
    R.render(scene, cam);
    pageCtxs[j.page].drawImage(glCanvas, 0, tileH - h, w, h, rx, ry, w, h);
    j.out([rx, ry, w, h, Math.round(ax * 10) / 10, Math.round(ay * 10) / 10, ...(mip || multiPage ? [j.page] : [])]);
  };

  for (const batch of kitBatches) {
    assetsConfigure({ fetch: cachedFetch });
    await manifest(); await lodTable();
    await loadKitBatch(batch, lvs);
    for (const o of batch.items) {
      const lv = lvs.get(o.name) ?? 0;
      const a = getAsset(lv ? `${o.name}@${lv}` : o.name);
      if (!a) continue;
      for (const j of jobsByModel.get(o.name) || []) {
        const mesh = new InstancedMesh(a.geometry, a.material, 1);
        const pa = new InstancedBufferAttribute(new Float32Array(3), 3), pb = new InstancedBufferAttribute(new Float32Array(3), 3);
        if (j.paint) { pa.set(rgb(j.paint[0])); pb.set(rgb(j.paint[1])); } else { pa.set([1, 1, 1]); pb.set([1, 1, 1]); }
        a.geometry.setAttribute("paintA", pa); a.geometry.setAttribute("paintB", pb);
        tq.setFromAxisAngle(UP, j.h + Math.PI / 2); tm.compose(origin, tq, one);
        mesh.setMatrixAt(0, tm);
        if (!Array.isArray(a.material)) dress(mesh);
        else if (a.depth) mesh.customDepthMaterial = a.depth;
        mesh.castShadow = true; mesh.frustumCulled = false;
        scene.add(mesh);
        renderCell(j);
        scene.remove(mesh);
        mesh.dispose();
      }
      disposeKitAsset(a);
    }
    R.renderLists.dispose();
  }
  assetsConfigure({});

  if (charList.length) {
    charsConfigure({ fetch: cachedFetch });
    await loadChars();
    setCharQuality("clean");
    await new Promise((r) => setTimeout(r, 150)); // allow background character textures to settle uniformly
    for (let i = 0; i < charList.length; i += CHAR_BATCH) {
      const slice = charList.slice(i, i + CHAR_BATCH);
      await Promise.all(slice.map((o) => loadChar(o.chars)));
      for (const o of slice) {
        const c = character(o.chars);
        if (!c) continue;
        c.play("idle", 0);
        c.update(0);
        scene.add(c.object);
        for (const j of jobsByModel.get(o.name) || []) {
          c.object.rotation.set(0, j.h + Math.PI / 2, 0);
          renderCell(j);
        }
        scene.remove(c.object);
        c.dispose();
      }
      R.renderLists.dispose();
    }
    charsConfigure({});
  }

  catcher.geometry.dispose(); catcher.material.dispose();
  R.dispose(); R.forceContextLoss?.();

  const pngs = pageCanvases.map((cv) => cv.toDataURL("image/png"));
  for (const cv of pageCanvases) { cv.width = 0; cv.height = 0; }
  glCanvas.width = 0; glCanvas.height = 0;

  return { png: pngs[0], pngs, index, size: [atlasW, pageH[0]], sizes: pageH.map((h) => [atlasW, h]) };
}
