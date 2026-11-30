// Build-time sprite baking for the 2.5D layer's fallback (tools/twofive_bake.py drives it in headless Chromium; nothing
// imports it at run time). The sprites are rendered FROM THE SAME MODELS the layer draws (the kit's LOD files, the
// layer's own plan-oblique projection and a fixed sun), so a device that cannot run the 3D layer sees the same things
// flat: every shared-sim vehicle kind at HEADINGS headings in each of its body paints, and every scene landmark model
// (unturned). → {png (data URL), index} with index = {version, rules, headings, vehicles: {asset: {paints: [hex…],
// pxPerM, cells: [[x, y, w, h, ax, ay] per paint × heading]}}, landmarks: {asset: {pxPerM, cell: [x, y, w, h, ax, ay]}}}
// (ax, ay: the model origin on the ground inside the cell, px).
import {
  WebGLRenderer, Scene, Camera, DirectionalLight, HemisphereLight, Mesh, PlaneGeometry, ShadowMaterial, PCFShadowMap,
  InstancedMesh, InstancedBufferAttribute, Matrix4, Quaternion, Vector3,
} from "../../vendor/three/three.module.js";
import { manifest, lodTable, needLevel, levelDone, getAsset, levelsOf, loadPack, packOf } from "../game/assets.js";
import { obliqueMatrix, screenOf, sunDir } from "./proj.js";
import { VEH, agentPaint } from "../street/mix.js";

export const HEADINGS = 16;
const SUN = [48, 150]; // elevation, azimuth (°): a late-morning sun from the south-south-east, shadows to the north-west
const VEH_PX_M = 3, LM_PX_M = 0.6, PAD = 2, ATLAS_W = 2048; // device px per metre baked
const UP = new Vector3(0, 1, 0);

/** The distinct body paints a kind can wear (street/mix.js agentPaint over the ids' cycle). */
export function paintsOf(kind) {
  const out = [];
  for (let id = 0; id < 60; id++) { const p = agentPaint(kind, id)[0]; if (!out.includes(p)) out.push(p); }
  return out;
}

export async function bake({ landmarks = [], level = 3, lmLevel = 2 } = {}) {
  await manifest(); await lodTable();
  const vNames = VEH.map((k) => `veh_${k.id}`);
  for (const n of vNames) needLevel(n, level);
  const lmLv = (n) => (levelsOf(n).includes(lmLevel) ? lmLevel : 0); // (a model with one level: its pack)
  for (const n of landmarks) needLevel(n, lmLv(n));
  await Promise.all([...vNames.map((n) => levelDone(n, level)), ...landmarks.map((n) => (lmLv(n) ? levelDone(n, lmLevel) : loadPack(packOf(n))))]);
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
  const jobs = []; // {name, w, h, ax, ay, draw(mesh setup), key}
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
  const index = { version: 1, headings: HEADINGS, sun: SUN, rules: "Rendered by tools/twofive_bake.py from the role-play's kit models (lod.json level " + level + " for vehicles, " + lmLevel + " for landmarks) with the 2.5D layer's plan-oblique projection (ext/twofive/proj.js) and a fixed late-morning sun; one cell per body paint × heading (heading k = k × 360°/" + HEADINGS + " from east, counter-clockwise) for each shared-sim vehicle kind, one per landmark model (unturned).", vehicles: {}, landmarks: {} };
  VEH.forEach((k, kind) => {
    const name = `veh_${k.id}`, a = getAsset(`${name}@${level}`);
    if (!a) return;
    const paints = paintsOf(kind), e = (index.vehicles[name] = { paints, pxPerM: VEH_PX_M, cells: [] });
    paints.forEach((paint, pi) => {
      for (let hk = 0; hk < HEADINGS; hk++) {
        const h = (hk * 2 * Math.PI) / HEADINGS, b = box(a.geometry, VEH_PX_M, h + Math.PI / 2);
        jobs.push({ a, h, paint: [paint, agentPaint(kind, pi)[1]], s: VEH_PX_M, b, out: (c) => { e.cells[pi * HEADINGS + hk] = c; } });
      }
    });
  });
  for (const name of landmarks) {
    const a = getAsset(lmLv(name) ? `${name}@${lmLevel}` : name);
    if (!a) continue;
    const b = box(a.geometry, LM_PX_M, 0);
    jobs.push({ a, h: -Math.PI / 2, paint: null, s: LM_PX_M, b, out: (c) => { index.landmarks[name] = { pxPerM: LM_PX_M, cell: c }; } });
  }
  // shelf packing, tallest first
  const order = jobs.map((j, i) => i).sort((p, q) => (jobs[q].b[3] - jobs[q].b[1]) - (jobs[p].b[3] - jobs[p].b[1]));
  let x = 0, y = 0, rowH = 0;
  for (const i of order) {
    const j = jobs[i], w = Math.ceil(j.b[2] - j.b[0]), h = Math.ceil(j.b[3] - j.b[1]);
    if (x + w > ATLAS_W) { x = 0; y += rowH; rowH = 0; }
    j.r = [x, y, w, h]; x += w; rowH = Math.max(rowH, h);
  }
  const H = y + rowH;
  R.setSize(ATLAS_W, H, false); R.setScissorTest(true);
  R.setViewport(0, 0, ATLAS_W, H); R.setScissor(0, 0, ATLAS_W, H); R.clear();
  const tm = new Matrix4(), tq = new Quaternion(), M = new Array(16);
  for (const j of jobs) {
    const [rx, ry, w, h] = j.r, ax = -j.b[0], ay = -j.b[1];
    const mesh = new InstancedMesh(j.a.geometry, j.a.material, 1);
    const pa = new InstancedBufferAttribute(new Float32Array(3), 3), pb = new InstancedBufferAttribute(new Float32Array(3), 3);
    const rgb = (hx) => [1, 3, 5].map((o) => parseInt(hx.slice(o, o + 2), 16) / 255);
    if (j.paint) { pa.set(rgb(j.paint[0])); pb.set(rgb(j.paint[1])); }
    j.a.geometry.setAttribute("paintA", pa); j.a.geometry.setAttribute("paintB", pb);
    tq.setFromAxisAngle(UP, j.h + Math.PI / 2); tm.compose(new Vector3(0, 0, 0), tq, new Vector3(1, 1, 1));
    mesh.setMatrixAt(0, tm); mesh.castShadow = true; mesh.frustumCulled = false; scene.add(mesh);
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
    j.out([rx, ry, w, h, Math.round(ax * 10) / 10, Math.round(ay * 10) / 10]);
  }
  return { png: canvas.toDataURL("image/png"), index, size: [ATLAS_W, H] };
}
