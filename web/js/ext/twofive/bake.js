// Build-time sprite baking for the 2.5D layer's fallback (tools/twofive_bake.py drives it in headless Chromium; nothing
// imports it at run time). The sprites are rendered FROM THE SAME MODELS the layer draws (the kit's LOD files, the
// layer's own plan-oblique projection and a fixed sun), so a device that cannot run the 3D layer sees the same things
// flat: every model a map figure can be (models.js), the shared-sim vehicle kinds in each of their body paints, and every
// scene landmark model (unturned). → {png (data URL), index} with index = {version 2, rules, sun, models: {asset:
// {headings, paints [hex | null], pxPerM, size, cells: [[x, y, w, h, ax, ay] per paint × heading]}}} (ax, ay: the
// model origin on the ground inside the cell, px).
import {
  WebGLRenderer, Scene, Camera, DirectionalLight, HemisphereLight, Mesh, PlaneGeometry, ShadowMaterial, PCFShadowMap,
  InstancedMesh, InstancedBufferAttribute, Matrix4, Quaternion, Vector3,
} from "../../vendor/three/three.module.js";
import { manifest, lodTable, needLevel, levelDone, getAsset, levelsOf, loadPack, packOf, kitInfo, plantsReady, dress, lodFull } from "../game/assets.js";
import { MODELS } from "./models.js";
import { obliqueMatrix, screenOf, sunDir } from "./proj.js";
import { FIGURE_MAX_PX } from "../../core/scale.js";
import { VEH, agentPaint } from "../street/mix.js";

export const HEADINGS = 16;
const SUN = [48, 150]; // elevation, azimuth (°): a late-morning sun from the south-south-east, shadows to the north-west
const VEH_PX_M = 3, FIG_PX_M = 6, BOAT_PX_M = 2, H_PX_M = 1.2, LM_PX_M = 0.6, PAD = 2, ATLAS_W = 2048; // device px per metre baked
const UP = new Vector3(0, 1, 0);

/** The distinct body paints a kind can wear (street/mix.js agentPaint over the ids' cycle). */
export function paintsOf(kind) {
  const out = [];
  for (let id = 0; id < 60; id++) { const p = agentPaint(kind, id)[0]; if (!out.includes(p)) out.push(p); }
  return out;
}

/** The models a map figure can be (models.js: every sheet; the shared-sim vehicle kinds) and the scene landmark models:
 *  [{name, headings, paints, pxPerM}]. */
export function bakeList(landmarks = [], street = []) {
  const out = new Map();
  const add = (name, o) => { const e = out.get(name); if (!e) out.set(name, { name, ...o }); else e.law ||= o.law; };
  VEH.forEach((k, kind) => add(`veh_${k.id}`, { headings: HEADINGS, paints: paintsOf(kind), pxPerM: VEH_PX_M, law: true }));
  for (const kinds of Object.values(MODELS)) for (const m of Object.values(kinds)) for (const name of [m.asset].flat()) {
    const pp = m.paints || kitInfo(name)?.life?.paints?.[0] || null, paints = [pp?.[0] ?? null], paintB = pp?.[1]; // (kit.json life.paints[0]: the default colours)
    // (law: drawn by the figures' size law, any unit but "h", a still one too: run.js figPx; such a figure gets mips)
    if (m.unit === "h" || m.still) add(name, { headings: 1, paints, paintB, pxPerM: H_PX_M, law: m.unit !== "h" });
    else add(name, { headings: HEADINGS, paints, paintB, pxPerM: m.unit === "len" ? BOAT_PX_M : m.unit === "moto" ? VEH_PX_M : FIG_PX_M, law: true });
  }
  // the street tiles' things (ext/people/life2d.js street(): lamps, poles, signs …, still, on the figures' size law)
  for (const name of street) if (kitInfo(name)) add(name, { headings: 1, paints: [kitInfo(name)?.life?.paints?.[0]?.[0] ?? null], pxPerM: H_PX_M, law: true });
  for (const name of landmarks) add(name, { headings: 1, paints: [null], pxPerM: LM_PX_M, landmark: true });
  return [...out.values()];
}

/** mip: bake only the figures (not buildings, plants or landmarks) at `mip` device px per metre, for the closer zooms
 *  (the figures' size law outgrows the base cells: run.js picks a level by drawn size); prev: the next coarser mip's px
 *  per metre (0: none, the base sheet is next). */
/** The models of the catalog's street-thing archetypes (life2d.js STREET_DOMAINS). */
async function streetModels() {
  const { STREET_DOMAINS } = await import("../people/life2d.js"), out = new Set();
  for (const d of STREET_DOMAINS) for (const a of (await fetch(new URL(`../../../data/catalog/${d}.json`, import.meta.url)).then((r) => r.json()).catch(() => null))?.archetypes || []) for (const m of [a.visual?.lod_far ?? a.visual?.model].flat()) if (m) out.add(m);
  return [...out];
}

export async function bake({ landmarks = [], mip = 0, prev = 0 } = {}) {
  await manifest(); await lodTable();
  const street = await streetModels();
  // (every figure on the size law: people, animals, boats, vehicles, still craftspeople and icons of any layer; not
  // buildings, plants or landmarks, unit "h", which keep their map-symbol size)
  // (and only those the size law can draw big enough to need this sheet: no figure is drawn longer than FIGURE_MAX_PX,
  // so a long boat never needs more than the next coarser one; a figure the next coarser sheet already covers is left out)
  const need = (o) => { const z = kitInfo(o.name)?.size || [1, 1, 1]; return FIGURE_MAX_PX / Math.max(z[0], z[2]) / 1.5; };
  const list = mip ? bakeList([], street).filter((o) => o.law && !o.landmark && need(o) > Math.max(o.pxPerM, prev)).map((o) => ({ ...o, pxPerM: mip })) : bakeList(landmarks, street);
  const atlasW = mip ? 4096 : ATLAS_W;
  const lvOf = (n) => Math.max(...levelsOf(n).filter((l) => l !== lodFull(n)?.impostor?.level)); // (the coarsest level: what the map draws; 0 = the pack itself; not a plant's impostor, crossed cards that read as a cross from above)
  for (const o of list) needLevel(o.name, lvOf(o.name));
  await Promise.all(list.map((o) => (lvOf(o.name) ? levelDone(o.name, lvOf(o.name)) : loadPack(packOf(o.name)))));
  const canvas = document.createElement("canvas");
  const R = new WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  R.setClearColor(0, 0); R.shadowMap.enabled = true; R.shadowMap.type = PCFShadowMap; R.setPixelRatio(1);
  const scene = new Scene(), cam = new Camera();
  const sun = new DirectionalLight(0xfff4e6, 2.4), hemi = new HemisphereLight(0xdfe8f2, 0x8c8270, 1.1), d = sunDir(...SUN);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target, hemi);
  const catcher = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new ShadowMaterial({ color: 0x1d2433, opacity: 0.3, depthWrite: false }));
  catcher.receiveShadow = true; scene.add(catcher);
  const A = [1, 0, 0, -1, 0, 0]; // map = metres, north up
  const jobs = [];
  const box = (geo, s, yaw) => { // the screen box of the model turned by yaw, at s px per metre, origin at 0
    const p = geo.attributes.position, q = new Quaternion().setFromAxisAngle(UP, yaw), v = new Vector3();
    let x0 = 0, x1 = 0, y0 = 0, y1 = 0;
    for (let i = 0; i < p.count; i += Math.max(1, (p.count / 400) | 0)) {
      v.fromBufferAttribute(p, i).applyQuaternion(q);
      const [sx, sy] = screenOf({ x: 0, y: 0, scale: s, w: 0, h: 0 }, A, v.x, -v.z, v.y);
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
    }
    const sh = (geo.boundingBox.max.y || 2) * s * 0.9; // (room for the shadow to the north-west)
    return [x0 - sh - PAD, y0 - sh - PAD, x1 + PAD + 1, y1 + PAD + 1];
  };
  const index = { version: 2, sun: SUN, rules: "Rendered by tools/twofive_bake.py from the role-play's kit models (each at its coarsest lod.json level, as the map draws them) with the 2.5D layer's plan-oblique projection (ext/twofive/proj.js) and a fixed late-morning sun; per model `headings` cells (heading k = k × 360°/headings from east, counter-clockwise; one = unturned) for each body paint (null = the model's own colours).", models: {} };
  for (const o of list) {
    const lv = lvOf(o.name), a = getAsset(lv ? `${o.name}@${lv}` : o.name);
    if (!a) continue;
    const e = (index.models[o.name] = { headings: o.headings, paints: o.paints, pxPerM: o.pxPerM, size: kitInfo(o.name)?.size || null, cells: [] });
    const kind = VEH.findIndex((k) => `veh_${k.id}` === o.name);
    o.paints.forEach((paint, pi) => {
      for (let hk = 0; hk < o.headings; hk++) {
        const h = o.headings === 1 ? -Math.PI / 2 : (hk * 2 * Math.PI) / o.headings, b = box(a.geometry, o.pxPerM, h + Math.PI / 2);
        const pp = paint ? [paint, kind >= 0 ? agentPaint(kind, pi)[1] : o.paintB ?? "#5b3a24"] : null;
        jobs.push({ a, h, paint: pp, s: o.pxPerM, b, out: (c) => { e.cells[pi * o.headings + hk] = c; } });
      }
    });
  }
  await plantsReady(); // (the plants' leaf atlas and impostor renders)
  // shelf packing, tallest first, onto pages of at most PAGE_H px (the finer sheets span several: a cell's 7th entry)
  const order = jobs.map((j, i) => i).sort((p, q) => (jobs[q].b[3] - jobs[q].b[1]) - (jobs[p].b[3] - jobs[p].b[1]));
  const pageMax = mip ? 1024 : Infinity; // (a page under the repo budget, tests/test_repo_budget.py: 600 kB webp)
  let x = 0, y = 0, rowH = 0, page = 0;
  const pageH = [];
  for (const i of order) {
    const j = jobs[i], w = Math.ceil(j.b[2] - j.b[0]), h = Math.ceil(j.b[3] - j.b[1]);
    if (h > pageMax || w > atlasW) { j.skip = true; continue; } // (a ship at this resolution: bigger than a page, left to the base sheet)
    if (x + w > atlasW) { x = 0; y += rowH; rowH = 0; }
    if (y + h > pageMax) { pageH[page++] = y; x = 0; y = 0; rowH = 0; }
    j.r = [x, y, w, h]; j.page = page; x += w; rowH = Math.max(rowH, h);
  }
  pageH[page] = y + rowH;
  const pngs = [];
  const tm = new Matrix4(), tq = new Quaternion(), M = new Array(16);
  for (let pg = 0; pg <= page; pg++) {
    const H = pageH[pg];
    R.setSize(atlasW, H, false); R.setScissorTest(true);
    R.setViewport(0, 0, atlasW, H); R.setScissor(0, 0, atlasW, H); R.clear();
    for (const j of jobs) {
      if (j.skip || j.page !== pg) continue;
      const [rx, ry, w, h] = j.r, ax = -j.b[0], ay = -j.b[1];
      const mesh = new InstancedMesh(j.a.geometry, j.a.material, 1);
      const pa = new InstancedBufferAttribute(new Float32Array(3), 3), pb = new InstancedBufferAttribute(new Float32Array(3), 3);
      const rgb = (hx) => [1, 3, 5].map((o) => parseInt(hx.slice(o, o + 2), 16) / 255);
      if (j.paint) { pa.set(rgb(j.paint[0])); pb.set(rgb(j.paint[1])); } else { pa.set([1, 1, 1]); pb.set([1, 1, 1]); }
      j.a.geometry.setAttribute("paintA", pa); j.a.geometry.setAttribute("paintB", pb);
      tq.setFromAxisAngle(UP, j.h + Math.PI / 2); tm.compose(new Vector3(0, 0, 0), tq, new Vector3(1, 1, 1));
      mesh.setMatrixAt(0, tm); dress(mesh); mesh.castShadow = true; mesh.frustumCulled = false; scene.add(mesh);
      // the cell's camera: the origin at (ax, ay) of the w × h cell
      obliqueMatrix({ x: (w / 2 - ax) / j.s, y: (h / 2 - ay) / j.s, scale: j.s, w, h }, A, M);
      cam.projectionMatrix.fromArray(M); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      const span = Math.max(w, h) / j.s;
      sun.position.set(d[0] * 1000, d[1] * 1000, d[2] * 1000); sun.target.position.set(0, 0, 0);
      const sc = sun.shadow.camera; sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.near = 1; sc.far = 3000; sc.updateProjectionMatrix();
      catcher.scale.set(span * 2, 1, span * 2);
      R.setViewport(rx, H - ry - h, w, h); R.setScissor(rx, H - ry - h, w, h);
      R.render(scene, cam);
      scene.remove(mesh); mesh.dispose();
      j.out([rx, ry, w, h, Math.round(ax * 10) / 10, Math.round(ay * 10) / 10, ...(mip ? [pg] : [])]);
    }
    pngs.push(canvas.toDataURL("image/png"));
  }
  return { png: pngs[0], pngs, index, size: [atlasW, pageH[0]], sizes: pageH.map((h) => [atlasW, h]) };
}
