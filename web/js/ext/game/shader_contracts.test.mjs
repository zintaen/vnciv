// node web/js/ext/game/shader_contracts.test.mjs — regression tests for shader uniform/attribute contracts,
// detail material RMU binding, walker cache invalidation, and cover chunk eviction/drain.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BufferAttribute, BufferGeometry, Color, PerspectiveCamera, Scene } from "../../vendor/three/three.module.js";
import { shapedRoofs } from "./world/shaped.js";

const WEB = new URL("../../../", import.meta.url);
const readF = (u) => readFileSync(fileURLToPath(u));

// Minimal DOM & fetch stubs for Node-side shader/system contract tests
const noop = () => {};
const ctx2d = () => ({
  fillStyle: "", strokeStyle: "", lineCap: "", lineJoin: "", lineWidth: 1, font: "", textBaseline: "",
  fillRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, closePath: noop, stroke: noop, fill: noop,
  arc: noop, roundRect: noop, fillText: noop, createRadialGradient: () => ({ addColorStop: noop }), measureText: () => ({ width: 10 }),
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
  putImageData: noop, getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
});
const docMock = {
  baseURI: WEB.href,
  createElement: () => ({ width: 64, height: 64, getContext: ctx2d, addEventListener: noop }),
};
globalThis.fetch = async (u) => {
  try {
    const b = readF(u instanceof URL ? u : new URL(u, WEB.href));
    return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
  } catch {
    return { ok: false, status: 404 };
  }
};

// 1. landmarks.js BatchedMesh (lmBatch): onBeforeCompile must NOT redeclare uLodRest under USE_BATCHING
{
  globalThis.document = undefined;
  const A = await import("./assets.js");
  A.configure({ base: WEB.href, fetch: globalThis.fetch });
  await A.loadPack("lma-hn-longbien");
  globalThis.document = docMock;
  const { registered } = await import("./registry.js");
  await import("./systems/landmarks.js");
  const lmSys = registered("scene").find((s) => s.id === "landmarks");
  assert.ok(lmSys, "landmarks system registered");

  const scene = new Scene();
  const camera = new PerspectiveCamera(55, 16 / 9, 0.5, 1000);
  const w = { shapes: shapedRoofs(),
    C: {
      id: "hn",
      lmRows: [{ id: 1, name: "Cầu Long Biên", asset: "lma_longbien", x: 0, y: 0 }],
      landmarks: [],
      statues: [],
    },
    ground: () => 0,
    ground0: () => 0,
    scene,
    camera,
    renderer: { domElement: { clientHeight: 900 }, extensions: { has: () => false } },
    levelsOn: false,
    lodTier: "real",
  };
  const hooks = lmSys.build(w);
  const lmBatchMesh = scene.children.find((o) => o.name === "lmBatch");
  assert.ok(lmBatchMesh, "lmBatch BatchedMesh created");

  const fakeShader = (shaderID) => ({
    shaderID,
    uniforms: {},
    vertexShader: "#include <common>\n#include <begin_vertex>\n#include <project_vertex>",
    fragmentShader: "#include <common>\nvoid main() {\n#include <color_fragment>\n#include <normal_fragment_maps>\n#include <emissivemap_fragment>\n}",
  });
  for (const [label, mat] of [["real", lmBatchMesh.material]]) {
    const sh = fakeShader("standard");
    mat.onBeforeCompile(sh, {});
    const decls = sh.vertexShader.match(/\buniform\s+float\s+uLodRest\b/g) || [];
    assert.ok(decls.length <= 1, `lmBatch (${label}) declared uLodRest ${decls.length} times (causes GLSL redefinition error)`);
  }
  hooks.dispose?.();
}

// 2. detail/draw.js mats.kit must reset RMU.uHasRm on geometries without `rm`
{
  const A = await import("./assets.js");
  const { RMU, rmBind } = A;
  const { createDetail } = await import("./detail/draw.js");
  const { configure: cfgTiles } = await import("./detail/tiles.js");
  const tile = {
    z: 12, x: 0, y: 0, half_m: 400, ctx: [], roads: [[3, -100, 0, 100, 0]],
    buildings: [[9, 1, 10, 10, 20, 10, 20, 20, 10, 20]], buildings_ms: [], water: [], rivers: [], rail: [],
    core: { strings: [], nodes: [-100, 0, 100, 0], ways: [[1, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1, -1, -1, -1, -1, -1, -1]], edges: [[0, 1, 0]], ctrl: [], restrictions: [], signs: [], plates: [] },
  };
  cfgTiles({ base: WEB.href, fetch: globalThis.fetch, load: async () => tile });
  const rmGeo = new BufferGeometry();
  rmGeo.setAttribute("rm", new BufferAttribute(new Uint8Array([128, 0]), 2, true));
  const mWithRm = rmBind(A.kitMaterial());
  const plainGeo = new BufferGeometry();
  plainGeo.setAttribute("position", new BufferAttribute(new Float32Array([0, 0, 0]), 3));
  const root2 = new Scene();
  const det2 = createDetail({
    root: root2,
    ground: () => [0, 10],
    clsAt: async () => 4,
    frame: () => ({ x: 0, y: 0 }),
    frameF: () => ({ toL: (x, y) => [x, y], toM: (x, y) => [x, y], angle: 0 }),
    half: () => 0,
    ends: () => [],
    kitLife: () => () => ({
      mat: { dispose: noop },
      groups: [{ geo: plainGeo, list: [[0, 0, 0, 1]], feet: [], cls: "trunk", seat: noop }],
    }),
  });
  det2.update(2, 2, "walk");
  let foundKitMat = null;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 25));
    root2.traverse((o) => { if (o.isInstancedMesh && o.material?.customProgramCacheKey?.().includes("kit")) foundKitMat = o.material; });
    if (foundKitMat) break;
  }
  assert.ok(foundKitMat, "detail/draw.js kit InstancedMesh built");
  mWithRm.onBeforeRender({}, root2, new PerspectiveCamera(), rmGeo, {}, {});
  assert.equal(RMU.uHasRm.value, 1, "prior rmBind mesh set uHasRm = 1");
  foundKitMat.onBeforeRender?.({}, root2, new PerspectiveCamera(), plainGeo, {}, {});
  assert.equal(RMU.uHasRm.value, 0, "detail/draw.js mats.kit must reset RMU.uHasRm = 0 for geometry without rm");
  det2.dispose?.();
}

// 3. walkers.js walkPos(t) cache invalidation on setObstacles() / relife()
{
  const { registered } = await import("./registry.js");
  await import("./systems/walkers.js");
  const sys = registered("scene").find((s) => s.id === "walkers");
  const w = {
    C: { half_m: 300, roads: [[3, -100, 0, 100, 0], [3, 0, -100, 0, 100], [3, 400, 400, 600, 400]], lines: [] },
    occ: null,
    sp: { clear: () => 5, hit: () => false, wet: () => false },
    start: { x: 0, y: 0 },
    crowd: [],
    pl: [0, 0],
    pool: () => ({ m: {}, ok: () => false, reset() {}, put() {}, done() {} }),
    carNear: () => false, plannedNear: () => false,
    surface: () => 0,
    zebraW: 3,
    lifeN: 1,
    ext: { agents: [] },
  };
  const inst = sys.build(w);
  const w1 = w.walkers(10.0);
  const tx = w1[0].x, ty = w1[0].y;
  w.setObstacles([{ x: tx + 0.3, y: ty, r: 2.0 }]);
  const w2 = w.walkers(10.0);
  assert.ok(Math.hypot(w2[0].x - tx, w2[0].y - ty) > 0.1, "walkPos cache must invalidate on setObstacles() at same t");
  const snap2 = w2.map((p) => [p.x, p.y]);
  w.setObstacles([]);
  w.lifeN = 2;
  inst.relife(500, 400);
  const w3 = w.walkers(10.0);
  assert.ok(w3.some((p, i) => Math.hypot(p.x - snap2[i][0], p.y - snap2[i][1]) > 50), "walkPos cache must invalidate on relife() at same t");
  // planned anew 100 m on: who is within KEEP m stays the very one, the others give place
  inst.relife(0, 0); w.walkers(11); const b4 = w.crowd.map((o, i) => [o, w.walkers(11)[i]]); w.lifeN = 3; inst.relife(60, 0);
  const near = b4.map(([, p], i) => [i, Math.hypot(p.x - 60, p.y)]), stay = near.filter(([, d]) => d < 150); assert.ok(stay.length && stay.every(([i]) => w.crowd[i] === b4[i][0]), "who is near him is not exchanged");
  { const { setDown, REPLAN } = await import("./logic.js"), { LEVELS } = await import("./hero/fly.js"), step = 0.1 * Math.max(...LEVELS.flat()); assert.ok(step === 8 && !setDown(REPLAN + step, step), "a hitch in the fastest flight is no set-down"); assert.ok(setDown(120, 120) && setDown(400, 8), "120 m at once is one; so is a way no plan covered"); }
  // set down there from afar (a saved place, a journey): all are new, near him too (what was planned for the other place left the street round him empty: 1 person within 50 m, 10 before)
  const old = new Set(w.crowd); w.lifeN = 4; w.lifeNew = true; inst.relife(120, 0); assert.ok(w.crowd.every((o) => !old.has(o)), "all are planned anew where he is set down"); assert.ok(w.walkers(12).some((p) => Math.hypot(p.x - 120, p.y) < 150), "some near him");
}

// 4. cover.js rapid back-and-forth jumps drain dirty cleanly with bounded chunks
{
  const { createCover } = await import("./cover.js");
  const A = await import("./assets.js");
  A.configure({ base: WEB.href, fetch: globalThis.fetch });
  await A.loadPack("cover");
  const scene = new Scene();
  const stream = {
    F: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
    frame: { x: 0, y: 0 },
    classAt: () => 3,
    heightRaw: (x, y) => x * 0.25 + y * 0.1,
    heightAt: (x, y) => x * 0.25 + y * 0.1,
    regionAt: () => "north_mountains",
    inPark: null,
    detail: null,
    groundPaint: () => ({ color: () => "#558833", W: { rows: [] }, water: new Set([1]) }),
  };
  const cv = createCover({ scene }, stream, { budgetMs: 0.5 });
  await new Promise((r) => setTimeout(r, 150));
  const pts = [[0, 0], [500, 500], [-500, -500], [250, -250], [0, 0]];
  for (let i = 0; i < 30; i++) cv.update(...pts[i % pts.length]);
  for (let i = 0; i < 200 && cv.stats().dirty > 0; i++) { cv.update(100, 100); await new Promise((r) => setTimeout(r, 2)); }
  const st = cv.stats();
  assert.equal(st.dirty, 0, "cover dirty chunks drain to 0 after rapid jumps");
  assert.ok(st.chunks < 200 && st.terraceChunks < 100, "cover chunks stay bounded");
  cv.dispose();
}

// 5. R1.A: postChain.compileAsync matches sceneRT target (NoToneMapping) + precompiles all post passes,
// and systems/post.js deduplicates redundant PMREM fromScene() calls for matching {night, dusk}
{
  const { postChain } = await import("./post.js");
  const { Vector2 } = await import("../../vendor/three/three.module.js");
  let currentRT = null;
  const compiled = [];
  const mockRenderer = {
    capabilities: { maxSamples: 4 },
    extensions: { has: () => false },
    properties: new WeakMap(),
    getPixelRatio: () => 1,
    getSize: (v) => v.set(800, 600),
    getRenderTarget: () => currentRT,
    setRenderTarget: (rt) => { currentRT = rt; },
    compile: (obj) => { compiled.push({ obj, rt: currentRT, mat: obj.material }); },
  };
  const chain = postChain(mockRenderer);
  const sc = new Scene(), cam = new PerspectiveCamera();
  const { Mesh, BoxGeometry, MeshStandardMaterial } = await import("../../vendor/three/three.module.js");
  const m1 = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
  sc.add(m1);
  let yields = 0;
  await chain.compileAsync(mockRenderer, sc, cam, async () => { yields++; });
  assert.equal(currentRT, null, "postChain.compileAsync must restore renderTarget to null");
  const sceneCompile = compiled.find((c) => c.obj === m1);
  assert.ok(sceneCompile && sceneCompile.rt !== null, "scene mesh must compile against non-null sceneRT so toneMapping matches frame 1");
  const quadCompiles = compiled.filter((c) => c.obj !== m1);
  assert.equal(quadCompiles.length, 5, "postChain.compileAsync must precompile all 5 fullscreen pass materials");
  assert.equal(quadCompiles[4].rt, null, "final composite pass compiles against null screen target");
  assert.ok(yields >= 5, "postChain.compileAsync yields between passes");
  chain.dispose();

  const { PMREMGenerator } = await import("../../vendor/three/three.module.js");
  const { registered } = await import("./registry.js");
  await import("./systems/post.js");
  const postSys = registered("scene").find((s) => s.id === "post");
  assert.ok(postSys, "post system registered");
  const origFromScene = PMREMGenerator.prototype.fromScene;
  let bakeCount = 0;
  PMREMGenerator.prototype.fromScene = function () { bakeCount++; return { texture: {}, dispose: noop }; };
  try {
    const wPost = {
      renderer: mockRenderer,
      gpu: null,
      dome: { geometry: new BoxGeometry(1, 1, 1), material: new MeshStandardMaterial() },
      opts: { post: true },
      facadeMats: { 4: { envMap: null, envMapIntensity: 0 } },
    };
    const hooks = postSys.build(wPost);
    hooks.setDay({ night: 0, dusk: 0, el: 0.9 });
    hooks.setDay({ night: 0, dusk: 0, el: 0.9 });
    assert.equal(bakeCount, 1, "systems/post.js must deduplicate identical {night, dusk} PMREM bakes");
    hooks.setDay({ night: 0.9, dusk: 0.1, el: -0.2 });
    assert.equal(bakeCount, 2, "systems/post.js must re-bake PMREM when {night, dusk} changes");
    hooks.dispose();
  } finally {
    PMREMGenerator.prototype.fromScene = origFromScene;
  }
}

// 6. R1.B: Wave 1-4 userData.gm hints & gpu.js TSL node conversion (WGSL + GLSL)
{
  const THREE = await import("../../vendor/three/three.webgpu.js");
  const TSL = await import("../../vendor/three/three.tsl.js");
  const { nodeOf, fixGeo } = await import("./gpu.js");
  const { lmMaterial, surfaced, SURF } = await import("./lmdraw.js");
  const { kitMaterial, plantMat } = await import("./assets.js");
  const { groundMaterial } = await import("./ground.js");
  const { createRain } = await import("./rain.js");
  const { masked } = await import("./detail/mask.js");
  const { tinted, holed, grounded, skyDome, waterMat } = await import("./world/materials.js");
  const C = await import("./chars.js");
  C.configure({ base: WEB.href, fetch: globalThis.fetch });
  await C.loadChars();

  const makeRenderer = (wgsl) => ({
    backend: {
      isWebGPUBackend: wgsl, compatibilityMode: false, getFeature: () => true, hasFeature: () => true,
      extensions: new Set(),
      capabilities: { getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 8 },
      utils: { getTextureSampleData: () => ({ primarySamples: 1, sampleType: "float" }) },
    },
    library: new THREE.StandardNodeLibrary(),
    contextNode: TSL.context({}),
    lighting: { enabled: true, getNode: () => TSL.lights([]) },
    debug: { diagnostics: { keywords: false } },
    isWebGPURenderer: true,
    shadowMap: { enabled: false },
    toneMapping: THREE.NoToneMapping,
    outputColorSpace: THREE.SRGBColorSpace,
    currentColorSpace: THREE.SRGBColorSpace,
    getOutputRenderTarget: () => null,
    getRenderTarget: () => null,
    getMRT: () => null,
    getDrawingBufferSize: (v) => v.set(800, 600),
    getPixelRatio: () => 1,
    getMaxAnisotropy: () => 8,
    hasFeature: () => true,
    _nodes: { getForRenderCacheKey: () => "k" },
    _objects: { get: () => ({}) },
    _attributes: { get: () => ({}) },
    _pipelines: { bindings: { get: () => ({}) } },
  });
  const checkBuild = (label, mesh) => {
    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, 1, 0.5, 1000);
    sc.add(mesh);
    for (const [tag, wgsl] of [["WGSL", true], ["GLSL", false]]) {
      const b = wgsl ? new THREE.WGSLNodeBuilder(mesh, makeRenderer(true), sc) : new THREE.GLSLNodeBuilder(mesh, makeRenderer(false), sc);
      b.material = mesh.material; b.camera = cam;
      b.build();
      assert.ok(b.vertexShader && b.fragmentShader, `${label} ${tag} built non-empty shaders`);
    }
  };

  const gBase = new THREE.BoxGeometry(1, 1, 1);
  const nV = gBase.attributes.position.count;
  gBase.setAttribute("color", new THREE.BufferAttribute(new Float32Array(nV * 3).fill(0.5), 3));
  gBase.setAttribute("tint", new THREE.BufferAttribute(new Float32Array(nV).fill(1), 1));
  gBase.setAttribute("paintA", new THREE.BufferAttribute(new Float32Array(nV * 3).fill(1), 3));
  gBase.setAttribute("paintB", new THREE.BufferAttribute(new Float32Array(nV * 3).fill(1), 3));
  gBase.setAttribute("paintC", new THREE.BufferAttribute(new Float32Array(nV * 3).fill(1), 3));
  gBase.setAttribute("rm", new THREE.BufferAttribute(new Float32Array(nV * 2).fill(0.5), 2));
  gBase.setAttribute("surf", new THREE.BufferAttribute(new Float32Array(nV).fill(1), 1));
  gBase.setAttribute("wind", new THREE.BufferAttribute(new Float32Array(nV * 2).fill(0.2), 2));
  gBase.setAttribute("kitc", new THREE.BufferAttribute(new Int16Array(nV * 2), 2, true));
  gBase.setAttribute("lodF", new THREE.BufferAttribute(new Float32Array(nV * 4), 4));
  gBase.setAttribute("lu", new THREE.BufferAttribute(new Float32Array(nV * 4), 4));
  gBase.setAttribute("gw0", new THREE.BufferAttribute(new Float32Array(nV * 4), 4));
  gBase.setAttribute("gw1", new THREE.BufferAttribute(new Float32Array(nV * 4), 4));

  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  tex.needsUpdate = true;
  tex.userData = { facadePbr: tex, facadeNormal: tex };

  const sk = skyDome();
  assert.equal(sk.material.userData.gm.kind, "sky");
  sk.material = nodeOf(sk.material, sk);
  checkBuild("sky", sk);

  const wm = waterMat();
  assert.equal(wm.userData.gm.kind, "water");
  checkBuild("water", new THREE.Mesh(gBase, nodeOf(wm)));

  const lmm = lmMaterial({ flood: [1, 1, 1], windows: true }, 20, {}, true);
  assert.ok(lmm.userData.gm.lm && lmm.userData.gm.surface, "lmMaterial carries lm + surface hints");
  const lmBatch = new THREE.BatchedMesh(4, nV + 4, gBase.index.count + 4, nodeOf(lmm));
  lmBatch.addGeometry(gBase);
  checkBuild("lmBatch", lmBatch);

  const facMat = surfaced(holed(new THREE.MeshStandardMaterial({ vertexColors: true, map: tex, emissiveMap: tex, emissive: new Color("#fff"), emissiveIntensity: 0.5 }), "box"), SURF.plaster, "wall");
  assert.ok(facMat.userData.gm.surface && facMat.userData.gm.holed && facMat.userData.gm.box, "facadePbr + surfaced + holed preserves gm hints");
  const facInst = new THREE.InstancedMesh(gBase, facMat, 1);
  facInst.material = nodeOf(facMat, facInst);
  checkBuild("facadePbr-box", facInst);

  // 6b. Unique texture uniform bindings (lmAlb vs lmNrm, tSkin vs tFab vs tCloth vs tHair)
  {
    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, 1, 0.5, 1000);
    const lmOnly = lmMaterial({ flood: [1, 1, 1], windows: true }, 20, {}, true);
    const lmMesh = new THREE.Mesh(gBase, nodeOf(lmOnly));
    sc.add(lmMesh);
    const b = new THREE.WGSLNodeBuilder(lmMesh, makeRenderer(true), sc);
    b.material = lmMesh.material; b.camera = cam; b.build();
    const texBindings = b.fragmentShader.match(/var\s+nodeUniform\d+\s*:\s*texture_2d<f32>/g) || [];
    assert.ok(texBindings.length >= 2, `lmMaterial must emit distinct texture uniforms for lmAlb & lmNrm (got ${texBindings.length})`);
  }

  // 6c. holed(..., "kit") + rm: true / uHasRm=0 direct attribute read + Lambert -> MeshStandardNodeMaterial promotion
  {
    const { RMU } = await import("./assets.js");
    const hkMat = holed(new THREE.MeshLambertMaterial({ vertexColors: true }), "kit");
    const hkNode = nodeOf(hkMat);
    assert.ok(hkNode.isMeshStandardNodeMaterial, "holed('kit') Lambert promoted to MeshStandardNodeMaterial");
    checkBuild("holed-kit", new THREE.InstancedMesh(gBase, hkNode, 1));
    RMU.uHasRm.value = 0;
    const rmBool = new THREE.MeshLambertMaterial({ vertexColors: true });
    rmBool.userData.gm = { rm: RMU };
    const rmNode = nodeOf(rmBool);
    assert.ok(rmNode.isMeshStandardNodeMaterial, "rm promoted to MeshStandardNodeMaterial");
    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, 1, 0.5, 1000);
    const rmMesh = new THREE.Mesh(gBase, rmNode);
    sc.add(rmMesh);
    const wb = new THREE.WGSLNodeBuilder(rmMesh, makeRenderer(true), sc);
    wb.material = rmNode; wb.camera = cam; wb.build();
    assert.ok(wb.fragmentShader.includes("rm"), "rm shader reads rm attribute directly even when RMU.uHasRm.value === 0");
    const rmBoolTrue = new THREE.MeshLambertMaterial({ vertexColors: true });
    rmBoolTrue.userData.gm = { rm: true };
    checkBuild("rm-bool", new THREE.Mesh(gBase, nodeOf(rmBoolTrue)));
  }

  // 6c-2. fixGeo promotes 8/16-bit itemSize=1 attributes to Float32Array for WebGPU
  {
    const fg = new THREE.BufferGeometry();
    fg.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
    fg.setAttribute("tint", new THREE.BufferAttribute(new Uint8Array([0, 1, 2]), 1));
    fg.setAttribute("surf", new THREE.BufferAttribute(new Uint16Array([0, 32767, 65535]), 1, true));
    fg.setAttribute("i1", new THREE.InstancedBufferAttribute(new Int8Array([0, 127]), 1, true));
    fixGeo(fg);
    assert.ok(fg.attributes.tint.array instanceof Float32Array, "Uint8 itemSize=1 promoted to Float32Array");
    assert.equal(fg.attributes.tint.array[2], 2);
    assert.ok(fg.attributes.surf.array instanceof Float32Array && !fg.attributes.surf.normalized, "normalized Uint16 promoted & unnormalized");
    assert.ok(Math.abs(fg.attributes.surf.array[2] - 1) < 1e-4);
    assert.ok(fg.attributes.i1.isInstancedBufferAttribute && fg.attributes.i1.array instanceof Float32Array);
    assert.ok(Math.abs(fg.attributes.i1.array[1] - 1) < 1e-4);

    // 6c-3. fixGeo interleaves static per-vertex attributes when buffer count > 7 (WebGPU maxVertexBuffers = 8)
    const heavy = new THREE.BufferGeometry();
    heavy.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
    heavy.setAttribute("normal", new THREE.BufferAttribute(new Int8Array([0, 127, 0, 0, 127, 0, 0, 127, 0]), 3, true));
    heavy.setAttribute("uv", new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1]), 2));
    heavy.setAttribute("color", new THREE.BufferAttribute(new Uint8Array([255, 128, 0, 255, 128, 0, 255, 128, 0]), 3, true));
    heavy.setAttribute("tint", new THREE.BufferAttribute(new Uint8Array([0, 1, 2]), 1));
    heavy.setAttribute("mat", new THREE.BufferAttribute(new Float32Array([1, 2, 3]), 1));
    heavy.setAttribute("_fab", new THREE.BufferAttribute(new Float32Array([0, 1, 2]), 1));
    heavy.setAttribute("rm", new THREE.BufferAttribute(new Uint8Array([204, 0, 128, 255, 64, 0]), 2, true));
    heavy.setAttribute("skinIndex", new THREE.BufferAttribute(new Uint16Array([0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0]), 4));
    heavy.setAttribute("skinWeight", new THREE.BufferAttribute(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4));
    fixGeo(heavy);
    const distinctBufs = new Set(Object.values(heavy.attributes).map((a) => (a.isInterleavedBufferAttribute ? a.data : a)));
    assert.ok(distinctBufs.size <= 5, `expected <= 5 vertex buffers after interleaving, got ${distinctBufs.size}`);
    assert.ok(Math.abs(heavy.attributes.normal.getY(0) - 1) < 1e-2, "interleaved normal preserved");
    assert.ok(Math.abs(heavy.attributes.rm.getX(0) - 204 / 255) < 1e-2, "interleaved rm preserved");
    assert.ok(!heavy.attributes.skinIndex.isInterleavedBufferAttribute && !heavy.attributes.skinWeight.isInterleavedBufferAttribute);

    // 6c-4. raw ShaderMaterial (e.g. countrydraw poolM) converts cleanly via nodeOf
    const pool = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      fragmentShader: "varying vec2 vU; void main() { float r = length(vU); gl_FragColor = vec4(vec3(1.0, 0.78, 0.42) * 0.55 * pow(max(0.0, 1.0 - r), 2.2), 1.0); }",
    });
    const poolNode = nodeOf(pool);
    assert.ok(poolNode.isNodeMaterial, "raw ShaderMaterial converted to NodeMaterial");
    checkBuild("rawShader-poolM", new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), poolNode, 1));
  }

  // 6d. facadePbr lazy init() + .normal (on un-prewarmed facade map & Lambert material)
  {
    const { facade } = await import("./world/materials.js");
    const f = facade("shop", 64, 1);
    assert.equal(f.map.userData.facadePbr, undefined, "facadePbr starts lazy before init/prewarmPbr");
    const lamFac = holed(new THREE.MeshLambertMaterial({ vertexColors: true, map: f.map, emissiveMap: f.lit, emissive: new Color("#fff"), emissiveIntensity: 0.5 }), "box");
    const facNode = nodeOf(lamFac);
    assert.ok(facNode.isMeshStandardNodeMaterial, "Lambert facadePbr promoted to MeshStandardNodeMaterial");
    assert.ok(f.map.userData.facadePbr && f.map.userData.facadeNormal, "nodeOf() invokes facadePbr.init() lazily");
    const inst = new THREE.InstancedMesh(gBase, facNode, 1);
    checkBuild("facadePbr-lazy-lambert", inst);
    const clonedFac = lamFac.clone();
    checkBuild("facadePbr-cloned", new THREE.InstancedMesh(gBase, nodeOf(clonedFac), 1));
  }

  // 6e. Impostors (charImpostorMat uses positionGeometry without double-applying instanceMatrix)
  {
    const imp = new C.Impostors({ getRenderTarget: () => null, setRenderTarget: noop, getClearColor: (c) => c, getClearAlpha: () => 1, setClearColor: noop, clear: noop, render: noop });
    imp.mesh.material = nodeOf(imp.mat, imp.mesh);
    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, 1, 0.5, 1000);
    sc.add(imp.mesh);
    const b = new THREE.WGSLNodeBuilder(imp.mesh, makeRenderer(true), sc);
    b.material = imp.mesh.material; b.camera = cam; b.build();
    const posLines = b.vertexShader.split("\n").filter((l) => l.includes("positionLocal ="));
    assert.equal(posLines.length, 3, `charImpostorMat expected 3 positionLocal = lines (got ${posLines.length})`);
    assert.ok(!posLines[2].includes("positionLocal.x") && posLines[2].includes("position.x"), `charImpostorMat positionNode must read positionGeometry (got: ${posLines[2]})`);
    checkBuild("charImpostor", imp.mesh);
    imp.dispose();
  }

  // 6f. roadFade hint builds cleanly with masked("frag")
  {
    const rfMat = masked(new THREE.MeshLambertMaterial({ color: "#4a4c50", transparent: true, opacity: 0.5 }), "frag");
    rfMat.userData.gm = { ...rfMat.userData.gm, roadFade: true };
    checkBuild("roadFade", new THREE.Mesh(gBase, nodeOf(rfMat)));
  }

  const km = kitMaterial();
  assert.ok(km.userData.gm.kit && km.userData.gm.rm && km.userData.gm.lod, "kitMaterial carries kit/rm/lod hints");
  const kBatch = new THREE.BatchedMesh(4, nV + 4, gBase.index.count + 4, nodeOf(km));
  kBatch.addGeometry(gBase);
  checkBuild("kit-batched", kBatch);
  checkBuild("kit-cloned", new THREE.InstancedMesh(gBase, nodeOf(km.clone()), 1));

  const gImp = gBase.clone();
  gImp.userData = { impostor: "imp/tree_bang.webp" };
  const pm = plantMat(gImp, holed(new THREE.MeshStandardMaterial({ vertexColors: true }), "", true));
  assert.ok(pm.userData.gm.wind && pm.userData.gm.imp, "plantMat carries wind + imp hints");
  assert.ok(!km.userData.gm.wind, "plantMat must not mutate base material userData.gm");
  const pmInst = new THREE.InstancedMesh(gImp, pm, 2);
  pmInst.setColorAt(0, new Color("#f0a070"));
  pmInst.material = nodeOf(pm, pmInst);
  checkBuild("plant-leafy-imp", pmInst);
  checkBuild("plant-cloned", new THREE.InstancedMesh(gImp, nodeOf(pm.clone()), 1));

  const gm = groundMaterial(new THREE.MeshStandardMaterial({ vertexColors: true }), { m: 4, soil: "#5a4a3a" }, false);
  assert.ok(gm.userData.gm.ground, "groundMaterial carries ground hint");
  checkBuild("ground", new THREE.Mesh(gBase, nodeOf(gm)));
  checkBuild("ground-cloned", new THREE.Mesh(gBase, nodeOf(gm.clone())));

  const grd = surfaced(grounded(new THREE.MeshStandardMaterial({ vertexColors: true }), 0.5, true), SURF.slab);
  assert.ok(grd.userData.gm.grounded && grd.userData.gm.surface, "grounded + surfaced preserves both hints");
  checkBuild("grounded-sf-grass", new THREE.Mesh(gBase, nodeOf(grd)));
  checkBuild("grounded-cloned", new THREE.Mesh(gBase, nodeOf(grd.clone())));

  const rs = new Scene();
  const rain = createRain(rs, new PerspectiveCamera());
  assert.ok(rain.mesh.material.userData.gm.rain, "rain material carries rain hint");
  const rainClone = rain.mesh.material.clone();
  rain.mesh.material = nodeOf(rain.mesh.material, rain.mesh);
  checkBuild("rain", rain.mesh);
  checkBuild("rain-cloned", new THREE.Mesh(gBase, nodeOf(rainClone)));
  rain.dispose();

  const mkInstMat = masked(new THREE.MeshLambertMaterial({ vertexColors: true }), "inst");
  assert.equal(mkInstMat.userData.gm.masked.how, "inst");
  const mkInst = new THREE.InstancedMesh(gBase, mkInstMat, 2);
  mkInst.material = nodeOf(mkInstMat, mkInst);
  checkBuild("masked-inst", mkInst);
  checkBuild("masked-cloned", new THREE.InstancedMesh(gBase, nodeOf(mkInstMat.clone()), 1));

  const mkFragMat = masked(new THREE.MeshLambertMaterial({ vertexColors: true }), "frag");
  assert.equal(mkFragMat.userData.gm.masked.how, "frag");
  checkBuild("masked-frag", new THREE.Mesh(gBase, nodeOf(mkFragMat)));

  // 6g. Crowd: unique character texture bindings, skinned normal preservation, and plain-Mesh paint fallback
  const cr = new C.Crowd(new Scene());
  cr.add({ char: "man", x: 0, y: 0, z: 0, yaw: 0, speed: 1.0 });
  cr.update(0.016, new THREE.Vector3(0, 1, 100));
  for (const b of cr.batches.values()) {
    if (!b.mesh) continue;
    assert.ok(b.mesh.material.userData.gm.people?.poseUni, "crowdSkinMaterial carries people.poseUni hint");
    const clonedSkin = b.mesh.material.clone();
    b.mesh.material = nodeOf(b.mesh.material, b.mesh);
    checkBuild("crowdSkinBatch", b.mesh);
    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, 1, 0.5, 1000);
    sc.add(b.mesh);
    const wb = new THREE.WGSLNodeBuilder(b.mesh, makeRenderer(true), sc);
    wb.material = b.mesh.material; wb.camera = cam; wb.build();
    const texBindings = wb.fragmentShader.match(/var\s+nodeUniform\d+\s*:\s*texture_2d<f32>/g) || [];
    assert.ok(texBindings.length >= 4, `crowdSkinBatch must emit distinct texture uniforms for tSkin/tFab/tCloth/tHair (got ${texBindings.length})`);
    const nlLines = wb.vertexShader.split("\n").filter((l) => l.includes("normalLocal ="));
    const postInitReset = nlLines.slice(2).some((l) => l.trim() === "normalLocal = normal;");
    assert.ok(!postInitReset, "crowdSkinBatch must NOT overwrite skinned normalLocal with bind-pose normal before instancing");
    checkBuild("crowdSkinBatch-cloned", new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), nodeOf(clonedSkin)));
    break;
  }
  cr.dispose();

  const crPlain = new C.Crowd(new Scene(), { near: 0, nearR: 0, farR: 200, lod2R: 10 });
  crPlain.add({ char: "man", x: 0, y: 0, z: 0, yaw: 0, speed: 1.0 });
  crPlain.update(0.016, new THREE.Vector3(0, 1, 50));
  const bakedBatch = [...crPlain.batches.values()].find((b) => b.mesh);
  if (bakedBatch) {
    checkBuild("crowd-plain-fallback", new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), nodeOf(bakedBatch.mesh.material, new THREE.Mesh())));
  }
  crPlain.dispose();

  // Partial people.tex guard (without tSkin/tFab/etc.)
  {
    const pmPartial = new THREE.MeshStandardMaterial({ vertexColors: true });
    pmPartial.userData.gm = { people: { tex: { uOn: { value: 0 } } } };
    checkBuild("people-partial-tex", new THREE.Mesh(gBase, nodeOf(pmPartial)));
  }

  const tm = tinted();
  const tInst = new THREE.InstancedMesh(gBase, tm, 2);
  tInst.material = nodeOf(tm, tInst);
  checkBuild("tinted", tInst);

  // 6d. arch_trim_cutout (DoubleSide + kit + rm + lod + normalMap/roughnessMap/metalnessMap/aoMap) fragment input limit <= 14
  {
    const { RMU, LODU, WIND } = await import("./assets.js");
    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, 1, 0.5, 1000);
    const gTrim = gBase.clone();
    gTrim.setAttribute("tangent", new THREE.BufferAttribute(new Float32Array(nV * 4).fill(1), 4));
    gTrim.setAttribute("paintA", new THREE.InstancedBufferAttribute(new Float32Array(6).fill(1), 3));
    gTrim.setAttribute("paintB", new THREE.InstancedBufferAttribute(new Float32Array(6).fill(1), 3));
    gTrim.setAttribute("lodF", new THREE.InstancedBufferAttribute(new Float32Array([0, 0, 48, 59, 0, 0, 48, 59]), 4));
    const trimMat = holed(new THREE.MeshStandardMaterial({
      name: "arch_trim_cutout", side: THREE.DoubleSide, vertexColors: true,
      normalMap: tex, roughnessMap: tex, metalnessMap: tex, aoMap: tex, alphaTest: 0.45,
    }), "kit");
    trimMat.userData.gm.rm = RMU;
    trimMat.userData.gm.lod = LODU;
    const trimInst = new THREE.InstancedMesh(gTrim, nodeOf(trimMat), 2);
    sc.add(trimInst);
    const mainSig = (src, label) => {
      const start = src.indexOf("fn main(");
      const end = src.indexOf(") ->", start);
      assert.ok(start >= 0 && end > start, `${label} must emit fn main(...) ->`);
      return src.slice(start, end);
    };
    const wb = new THREE.WGSLNodeBuilder(trimInst, makeRenderer(true), sc);
    wb.material = trimInst.material; wb.camera = cam; wb.build();
    const fragMain = mainSig(wb.fragmentShader, "arch_trim_cutout fragment");
    const fragLocs = fragMain.match(/@location\(\s*\d+\s*\)/g) || [];
    assert.ok(fragMain.length > 0 && fragLocs.length > 0 && fragLocs.length <= 14, `arch_trim_cutout fragment user-defined inputs must be 1..14 (got ${fragLocs.length})`);

    // Also verify InstancedMesh tree (wind + lodF) reads instanceMatrix via buffer/uniform (instanceIndex), not vertex @location
    const tMat = holed(new THREE.MeshLambertMaterial({ vertexColors: true }), "", true);
    tMat.userData.gm.wind = WIND;
    tMat.userData.gm.lod = LODU;
    const treeInst = new THREE.InstancedMesh(gTrim, nodeOf(tMat), 2);
    sc.add(treeInst);
    const bt = new THREE.WGSLNodeBuilder(treeInst, makeRenderer(true), sc);
    bt.material = treeInst.material; bt.camera = cam; bt.build();
    const vertMain = mainSig(bt.vertexShader, "InstancedMesh wind/lodF vertex");
    assert.ok(vertMain.length > 0 && !/nodeAttribute\d+/.test(vertMain), "InstancedMesh wind/lodF must NOT bind instanceMatrix as per-vertex nodeAttribute slots");
    assert.ok(bt.vertexShader.includes("instanceIndex"), "InstancedMesh wind/lodF reads instanceMatrix by instanceIndex");

    // Verify large InstancedMesh (cnt = 2000 > 1024 uniform limit) with wind + lodF shares one InstancedInterleavedBuffer (totalAttrs <= 16)
    const bigTree = new THREE.InstancedMesh(gTrim.clone(), nodeOf(tMat), 2000);
    bigTree.geometry.setAttribute("lodF", new THREE.InstancedBufferAttribute(new Float32Array(2000 * 4), 4));
    sc.add(bigTree);
    const bBig = new THREE.WGSLNodeBuilder(bigTree, makeRenderer(true), sc);
    bBig.material = bigTree.material; bBig.camera = cam; bBig.build();
    const bigVertMain = mainSig(bBig.vertexShader, "cnt=2000 InstancedMesh wind+lodF vertex");
    const bigLocs = bigVertMain.match(/@location\(\s*\d+\s*\)/g) || [];
    assert.ok(bigVertMain.length > 0 && bigLocs.length > 0 && bigLocs.length <= 16, `cnt=2000 InstancedMesh wind+lodF vertex @location count must be 1..16 (got ${bigLocs.length})`);

    // Verify PointsMaterial without uv builds via PointsNodeMaterial cleanly
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 1, 0]), 3));
    const pMat = new THREE.PointsMaterial({ size: 6, map: tex, transparent: true, depthWrite: false });
    const pts = new THREE.Points(pGeo, nodeOf(pMat, { isPoints: true }));
    assert.ok(pts.material.isPointsNodeMaterial, "PointsMaterial converted to PointsNodeMaterial");
    checkBuild("points-glow", pts);
  }

  // 7. post.js compileSliced & postChain.compilePending deduplication + state restoration
  {
    const { compileSliced, postChain } = await import("./post.js");
    const compiled = [];
    const sc = new Scene(), cam = new PerspectiveCamera(55, 1, 0.5, 1000);
    cam.layers.enableAll();
    const mA = new THREE.MeshLambertMaterial({ color: "#fff" });
    const mesh1 = new THREE.Mesh(gBase, mA), mesh2 = new THREE.Mesh(gBase, mA);
    sc.add(mesh1, mesh2);
    let rtNow = null;
    const mockR = {
      capabilities: { maxSamples: 0 },
      properties: { get: () => ({}) },
      extensions: { has: () => false },
      getRenderTarget: () => rtNow,
      setRenderTarget: (rt) => { rtNow = rt; },
      compile: (o) => { compiled.push(o); },
    };
    const ch = postChain(mockR);
    await ch.compileAsync(mockR, sc, cam, async () => {});
    assert.equal(compiled.filter((o) => o === mesh1 || o === mesh2).length, 1, "compileSliced deduplicates identical (material, variant) meshes");
    assert.equal(rtNow, null, "compileAsync restores renderTarget");
    assert.equal(cam.layers.mask, -1, "compileAsync restores camera.layers.mask");
    const mB = new THREE.MeshLambertMaterial({ color: "#eee" });
    const mesh3 = new THREE.Mesh(gBase, mB);
    sc.add(mesh3);
    await ch.compilePending(mockR, sc, cam, async () => {});
    assert.equal(compiled.filter((o) => o === mesh3).length, 1, "compilePending compiles newly added scene mesh");
    assert.equal(compiled.filter((o) => o === mesh1 || o === mesh2).length, 1, "compilePending skips already-compiled scene meshes");
    assert.equal(rtNow, null, "compilePending restores renderTarget");
    assert.equal(cam.layers.mask, -1, "compilePending restores camera.layers.mask");
    ch.dispose();

    // Parallel KHR_parallel_shader_compile path uses compileAsync
    const asyncCompiled = [];
    const mockAsyncR = {
      extensions: { has: (ext) => ext === "KHR_parallel_shader_compile" },
      getRenderTarget: () => null,
      setRenderTarget: () => {},
      compile: () => { throw new Error("should use compileAsync when KHR_parallel_shader_compile is available"); },
      compileAsync: async (o) => { asyncCompiled.push(o); },
    };
    const mC = new THREE.MeshLambertMaterial({ color: "#ccc" });
    const mesh4 = new THREE.Mesh(gBase, mC);
    const sc2 = new Scene(); sc2.add(mesh4);
    await compileSliced(mockAsyncR, sc2, cam, async () => {});
    assert.equal(asyncCompiled.length, 1, "compileSliced uses renderer.compileAsync when KHR_parallel_shader_compile is present");
  }

  // 8. Night sky pinpoint stars, night water scaling, and distance-faded wireMat
  {
    const { skyDome, waterMat, wireMat } = await import("./world/materials.js");
    const sd = skyDome(), sf = sd.material.fragmentShader;
    assert.ok(sf.includes("smoothstep(0.28, 0.04, length(f))"), "skyDome draws soft radial pinpoint stars");
    const wm = waterMat(), wf = wm.fragmentShader;
    assert.ok(wf.includes("ng = smoothstep(0.45, 1.0, glow)"), "waterMat damps foam, reflection & glow in deep night");
    const wr = wireMat({ color: "#2a2622" });
    assert.equal(wr.transparent, true);
    assert.equal(wr.depthWrite, false);
    assert.equal(wr.customProgramCacheKey(), "wireFade");
    const sh = {
      uniforms: {}, vertexShader: "#include <common>\n#include <project_vertex>",
      fragmentShader: "#include <common>\n#include <fog_fragment>",
    };
    wr.onBeforeCompile(sh);
    assert.ok(sh.vertexShader.includes("vWirePx = 0.022 * abs(projectionMatrix[0][0]) * uWireW") && sh.vertexShader.includes("varying float vWireD;") && sh.vertexShader.includes("varying float vWireEl;"));
    assert.ok(sh.fragmentShader.includes("smoothstep(55.0, 145.0, vWireD)") && sh.fragmentShader.includes("smoothstep(0.24, 0.38, vWireEl)") && !sh.fragmentShader.includes("discard"));
    sd.geometry.dispose(); sd.material.dispose(); wm.dispose(); wr.dispose();
  }

  // 9. M0-C + Facade/Flat-Roof PBR contracts (detailFiles tiering, facade_wall/roof_flat < 200 kB, MAT.PITCH dual ngoi/ton, MAT.GLASS PBR, world/facade surfaces <= 14 frag inputs, look/shade.js sync)
  {
    const { ShaderLib, ShaderChunk } = await import("../../vendor/three/three.module.js");
    const { detailFiles, facade, WORLD_PBR } = await import("./world/materials.js");
    const { setKtxRenderer } = await import("./world/ktx2.js");
    const { twin, sync } = await import("./look/shade.js");
    const cleanList = detailFiles(true, true);
    const realList = detailFiles(true, false);
    assert.equal(cleanList.length, 6, "clean tier stays at 6 albedo-only KTX2 maps");
    assert.ok(cleanList.every(([, k, f]) => k === "albedo" && f.endsWith("_albedo.ktx2")), "clean tier loads albedo-only KTX2");
    assert.equal(realList.length, 27, "real tier loads 9x3 = 27 PBR textures");
    for (const n of ["asphalt", "paving", "grass", "tiles", "glass", "roof_ngoi", "roof_ton", "facade_wall", "roof_flat"]) {
      for (const k of ["albedo", "normal", "orm"]) assert.ok(realList.some(([rn, rk]) => rn === n && rk === k), `real detailFiles includes ${n}_${k}`);
    }
    assert.equal(WORLD_PBR.facade_wall.tile, 3.0, "WORLD_PBR.facade_wall tile is 3.0 m");
    assert.equal(WORLD_PBR.roof_flat.tile, 3.2, "WORLD_PBR.roof_flat tile is 3.2 m");
    for (const n of ["facade_wall", "roof_flat"]) {
      for (const k of ["albedo", "normal", "orm"]) {
        for (const ext of ["webp", "ktx2"]) {
          const bytes = readF(new URL(`assets/game/tex/${n}_${k}.${ext}`, WEB));
          assert.ok(bytes.length > 0 && bytes.length < 200 * 1024, `${n}_${k}.${ext} exists and < 200 kB (got ${bytes.length} B)`);
        }
      }
    }

    const mainSig = (src, label) => {
      const start = src.indexOf("fn main(");
      const end = src.indexOf(") ->", start);
      assert.ok(start >= 0 && end > start, `${label} must emit fn main(...) ->`);
      return src.slice(start, end);
    };
    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, 1, 0.5, 1000);

    // MAT.PITCH dual ngoi/ton WebGL + WebGPU
    const pitchBase = surfaced(holed(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), "box"), SURF.rooftile, "roof");
    const pitchStd = twin(pitchBase, true);
    const pitchSh = {
      shaderID: "standard",
      uniforms: {},
      vertexShader: "#include <common>\n#include <project_vertex>",
      fragmentShader: "#include <common>\nvoid main() {\n#include <color_fragment>\n#include <normal_fragment_maps>\n}",
    };
    pitchStd.onBeforeCompile(pitchSh, {});
    assert.ok(pitchSh.fragmentShader.includes("vSfU.x > 500.0") && pitchSh.fragmentShader.includes("uSfAltAlb"), "MAT.PITCH WebGL dispatches roof_ngoi vs roof_ton via vSfU.x > 500.0");
    assert.ok(pitchSh.fragmentShader.includes("sfOrm.g") && pitchSh.fragmentShader.includes("sfOrm.b"), "MAT.PITCH WebGL reads ORM roughness and metalness");
    const pitchInst = new THREE.InstancedMesh(gBase, nodeOf(pitchBase, new THREE.InstancedMesh(gBase, pitchBase, 1)), 1);
    checkBuild("M0C-pitch-roof", pitchInst);
    sc.add(pitchInst);
    const pb = new THREE.WGSLNodeBuilder(pitchInst, makeRenderer(true), sc);
    pb.material = pitchInst.material; pb.camera = cam; pb.build();
    const pLocs = mainSig(pb.fragmentShader, "M0C-pitch-roof").match(/@location\(\s*\d+\s*\)/g) || [];
    assert.ok(pLocs.length > 0 && pLocs.length <= 14, `MAT.PITCH fragment inputs must be <= 14 (got ${pLocs.length})`);

    // Building facade walls (SURF.plaster, "wall" -> WORLD_PBR.facade_wall) WebGL + WebGPU + sync
    const fsWall = facade("shop", 64, 11);
    const wallBase = surfaced(holed(new THREE.MeshLambertMaterial({
      vertexColors: true, map: fsWall.map, emissiveMap: fsWall.lit, emissive: new Color("#fff"), emissiveIntensity: 0,
    }), "box"), SURF.plaster, "wall");
    const wallStd = twin(wallBase, true);
    for (const sid of ["standard", "physical"]) {
      const wSh = {
        shaderID: sid,
        uniforms: {},
        vertexShader: ShaderLib.standard.vertexShader,
        fragmentShader: ShaderLib.standard.fragmentShader,
      };
      wallStd.onBeforeCompile(wSh, {});
      assert.ok(wSh.uniforms.uSfAlb === WORLD_PBR.facade_wall.albedo && wSh.uniforms.uSfNrm === WORLD_PBR.facade_wall.normal && wSh.uniforms.uSfOrm === WORLD_PBR.facade_wall.orm, `facade_wall (${sid}) binds WORLD_PBR.facade_wall triplet`);
      assert.ok(wSh.fragmentShader.includes("/ 3.00") && wSh.fragmentShader.includes("mix(roughnessFactor, sfOrm.g, sfM)"), `facade_wall (${sid}) preserves window/rail PBR via sfM mask`);
      assert.ok(!wSh.fragmentShader.includes("vSfU.x > 500.0"), `facade_wall (${sid}) does not dispatch pitched roof`);
    }
    // Also verify surfaced(..., "wall") compiles cleanly without USE_MAP (no bare vMapUv outside #ifdef USE_MAP)
    const wallNoMap = surfaced(new THREE.MeshStandardMaterial({ vertexColors: true }), SURF.plaster, "wall");
    const wallNoMapSh = { shaderID: "standard", uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
    wallNoMap.onBeforeCompile(wallNoMapSh, {});
    const expandChunksWall = (src, d = 0) => d > 8 ? src : src.replace(/#include\s+<([^>]+)>/g, (_, k) => expandChunksWall(ShaderChunk[k] || "", d + 1));
    const nmLines = expandChunksWall(wallNoMapSh.fragmentShader).split("\n");
    let useMapDepth = 0, unguardedVMapUv = false;
    for (const ln of nmLines) {
      const t = ln.trim();
      if (/^#(if|ifdef)\b/.test(t) && t.includes("USE_MAP")) useMapDepth++;
      else if (/^#endif\b/.test(t) && useMapDepth > 0) useMapDepth--;
      else if (useMapDepth === 0 && t.includes("vMapUv")) unguardedVMapUv = true;
    }
    assert.ok(!unguardedVMapUv, "facade_wall GLSL must guard vMapUv inside #ifdef USE_MAP");
    const wallInst = new THREE.InstancedMesh(gBase, nodeOf(wallBase, new THREE.InstancedMesh(gBase, wallBase, 1)), 1);
    checkBuild("facade-wall", wallInst);
    sc.add(wallInst);
    const fwb = new THREE.WGSLNodeBuilder(wallInst, makeRenderer(true), sc);
    fwb.material = wallInst.material; fwb.camera = cam; fwb.build();
    const fwLocs = mainSig(fwb.fragmentShader, "facade-wall").match(/@location\(\s*\d+\s*\)/g) || [];
    assert.ok(fwLocs.length > 0 && fwLocs.length <= 14, `facade_wall WGSL fragment inputs must be <= 14 (got ${fwLocs.length})`);
    sc.remove(wallInst);

    // Flat roofs (SURF.plaster without "wall" -> WORLD_PBR.roof_flat) WebGL + WebGPU
    const flatRoofBase = surfaced(holed(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), "box"), SURF.plaster);
    const flatRoofStd = twin(flatRoofBase, true);
    const frSh = { shaderID: "standard", uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
    flatRoofStd.onBeforeCompile(frSh, {});
    assert.ok(frSh.uniforms.uSfAlb === WORLD_PBR.roof_flat.albedo && frSh.uniforms.uSfNrm === WORLD_PBR.roof_flat.normal && frSh.uniforms.uSfOrm === WORLD_PBR.roof_flat.orm, "roof_flat binds WORLD_PBR.roof_flat triplet");
    assert.ok(frSh.fragmentShader.includes("/ 3.20") && frSh.fragmentShader.includes("sfOrm.g"), "roof_flat WebGL samples 3.20 m tile & ORM roughness");
    const flatRoofInst = new THREE.InstancedMesh(gBase, nodeOf(flatRoofBase, new THREE.InstancedMesh(gBase, flatRoofBase, 1)), 1);
    checkBuild("roof-flat", flatRoofInst);
    sc.add(flatRoofInst);
    const frb = new THREE.WGSLNodeBuilder(flatRoofInst, makeRenderer(true), sc);
    frb.material = flatRoofInst.material; frb.camera = cam; frb.build();
    const frLocs = mainSig(frb.fragmentShader, "roof-flat").match(/@location\(\s*\d+\s*\)/g) || [];
    assert.ok(frLocs.length > 0 && frLocs.length <= 14, `roof_flat WGSL fragment inputs must be <= 14 (got ${frLocs.length})`);
    sc.remove(flatRoofInst);

    // look/shade.js twin/sync propagates emissiveIntensity & dynamic maps on facade_wall and roof_flat twins
    wallBase.emissiveIntensity = 0.75;
    sync();
    assert.equal(wallStd.emissiveIntensity, 0.75, "look/shade.js sync propagates facade_wall emissiveIntensity to Standard twin");
    const tmpTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    tmpTex.needsUpdate = true;
    flatRoofBase.map = tmpTex;
    sync();
    assert.equal(flatRoofStd.map, tmpTex, "look/shade.js sync propagates roof_flat map to Standard twin");

    // onKtxRendererChange cleans all 9 REAL_NAMES in WORLD_PBR
    const prevQs = docMock.querySelector;
    docMock.querySelector = () => null;
    try {
      let disposedCount = 0;
      for (const n of ["asphalt", "paving", "grass", "tiles", "glass", "roof_ngoi", "roof_ton", "facade_wall", "roof_flat"]) {
        for (const k of ["albedo", "normal", "orm"]) {
          WORLD_PBR[n][k].value = { dispose: () => { disposedCount++; } };
        }
      }
      WORLD_PBR.on.value = 1;
      setKtxRenderer({ isWebGLRenderer: true });
      setKtxRenderer({ isWebGLRenderer: true });
      assert.equal(disposedCount, 27, "onKtxRendererChange disposes all 27 WORLD_PBR textures across 9 REAL_NAMES");
      assert.equal(WORLD_PBR.on.value, 0, "onKtxRendererChange resets WORLD_PBR.on");
      for (const n of ["facade_wall", "roof_flat"]) {
        for (const k of ["albedo", "normal", "orm"]) assert.equal(WORLD_PBR[n][k].value, null, `WORLD_PBR.${n}.${k} nulled on renderer change`);
      }
      setKtxRenderer(null);
    } finally {
      docMock.querySelector = prevQs;
    }

    // MAT.GLASS PBR WebGL + WebGPU
    const fg = facade("glass", 64, 15);
    const glassMat = holed(new THREE.MeshStandardMaterial({ vertexColors: true, map: fg.map, emissiveMap: fg.lit, emissive: new Color("#fff"), roughness: 0.22, metalness: 0.45 }), "box");
    const glassSh = {
      shaderID: "standard",
      uniforms: {},
      vertexShader: "#include <common>\n#include <project_vertex>",
      fragmentShader: "#include <common>\nvoid main() {\n#include <color_fragment>\n#include <metalnessmap_fragment>\n#include <normal_fragment_maps>\n#include <emissivemap_fragment>\n}",
    };
    glassMat.onBeforeCompile(glassSh, {});
    assert.ok(glassSh.fragmentShader.includes("uGlOrm") && glassSh.fragmentShader.includes("uGlNrm"), "MAT.GLASS WebGL binds glass PBR normal+ORM");
    const glassInst = new THREE.InstancedMesh(gBase, nodeOf(glassMat), 1);
    checkBuild("M0C-glass", glassInst);
    sc.add(glassInst);
    const gb = new THREE.WGSLNodeBuilder(glassInst, makeRenderer(true), sc);
    gb.material = glassInst.material; gb.camera = cam; gb.build();
    const gLocs = mainSig(gb.fragmentShader, "M0C-glass").match(/@location\(\s*\d+\s*\)/g) || [];
    assert.ok(gLocs.length > 0 && gLocs.length <= 14, `MAT.GLASS fragment inputs must be <= 14 (got ${gLocs.length})`);

    // World surfaces (asphalt, paving, grass) WebGPU
    for (const [label, cls] of [["asphalt", SURF.asphalt], ["paving", SURF.paving], ["grass", SURF.grass]]) {
      const wm2 = surfaced(new THREE.MeshLambertMaterial({ vertexColors: true }), cls);
      const mesh2 = new THREE.Mesh(gBase, nodeOf(wm2));
      checkBuild(`M0C-${label}`, mesh2);
      sc.add(mesh2);
      const wb2 = new THREE.WGSLNodeBuilder(mesh2, makeRenderer(true), sc);
      wb2.material = mesh2.material; wb2.camera = cam; wb2.build();
      const locs = mainSig(wb2.fragmentShader, `M0C-${label}`).match(/@location\(\s*\d+\s*\)/g) || [];
      assert.ok(locs.length > 0 && locs.length <= 14, `M0C-${label} fragment inputs must be <= 14 (got ${locs.length})`);
    }

    // look/shade.js sync copies dynamic PBR maps when both sides support them
    const lam = new THREE.MeshLambertMaterial({ vertexColors: true });
    const stdTwin = twin(lam, true);
    lam.normalMap = tex;
    sync();
    assert.equal(stdTwin.normalMap, tex, "look/shade.js sync propagates normalMap");
    pitchBase.dispose(); wallBase.dispose(); wallNoMap.dispose(); flatRoofBase.dispose(); fsWall.map.dispose(); fsWall.lit.dispose(); tmpTex.dispose(); glassMat.dispose(); fg.map.dispose(); fg.lit.dispose(); lam.dispose();
  }

  // 10. M1-A: Multi-trim BatchedMesh (lmTrimBatch) floodlight/window sync + WebGPU TSL parity (<= 14 frag inputs, ORM preserved)
  {
    const { registered } = await import("./registry.js");
    const { LM_NIGHT, lmTrimMaterial } = await import("./lmdraw.js");
    const { RMU, LODU, TRIM_SHEETS } = await import("./assets.js");
    const A = await import("./assets.js");
    globalThis.document = undefined;
    A.configure({ base: WEB.href, fetch: globalThis.fetch });
    await A.loadPack("lma-hn-cotco_hn");
    globalThis.document = docMock;
    const lmSys = registered("scene").find((s) => s.id === "landmarks");
    const scLm = new Scene(), camLm = new PerspectiveCamera(55, 16 / 9, 0.5, 1000);
    const hooks = lmSys.build({ shapes: shapedRoofs(),
      C: { id: "hn", lmRows: [{ id: 2, name: "Cột cờ Hà Nội", asset: "lma_cotco_hn", x: 0, y: 0 }], landmarks: [], statues: [] },
      ground: () => 0, ground0: () => 0, scene: scLm, camera: camLm,
      renderer: { domElement: { clientHeight: 900 }, extensions: { has: () => false } },
      levelsOn: false, lodTier: "real",
    });
    const trimBatchMesh = scLm.children.find((o) => o.name === "lmTrimBatch");
    assert.ok(trimBatchMesh, "lmTrimBatch BatchedMesh created for trim-sheet landmark");
    const trimSh = {
      shaderID: "standard",
      uniforms: {},
      vertexShader: "#include <common>\n#include <begin_vertex>\n#include <project_vertex>",
      fragmentShader: "#include <common>\nvoid main() {\n#include <color_fragment>\n#include <metalnessmap_fragment>\n#include <normal_fragment_maps>\n#include <emissivemap_fragment>\n}",
    };
    trimBatchMesh.material.onBeforeCompile(trimSh, {});
    assert.ok(trimSh.uniforms.uLmN === LM_NIGHT && trimSh.uniforms.uLmBatch?.value, "lmTrimBatch shares LM_NIGHT + uLmBatch");
    assert.ok(trimSh.fragmentShader.includes("vLmF * diffuseColor.rgb * uLmN"), "lmTrimBatch WebGL applies landmark night floodlight");
    assert.ok(trimSh.fragmentShader.includes("vLmW") && trimSh.fragmentShader.includes("vLmFade"), "lmTrimBatch WebGL applies night windows + fade");
    const decls = trimSh.vertexShader.match(/\buniform\s+float\s+uLodRest\b/g) || [];
    assert.ok(decls.length <= 1, `lmTrimBatch declared uLodRest ${decls.length} times`);
    hooks.dispose?.();

    const mainSig = (src, label) => {
      const start = src.indexOf("fn main(");
      const end = src.indexOf(") ->", start);
      assert.ok(start >= 0 && end > start, `${label} must emit fn main(...) ->`);
      return src.slice(start, end);
    };
    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, 1, 0.5, 1000);
    const trimTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    trimTex.needsUpdate = true;
    const gTrim = gBase.clone();
    gTrim.setAttribute("tangent", new THREE.BufferAttribute(new Float32Array(nV * 4).fill(1), 4));
    for (const shName of TRIM_SHEETS) {
      const srcMat = new THREE.MeshStandardMaterial({
        name: `${shName}_cutout`, side: THREE.DoubleSide, vertexColors: true,
        map: trimTex, normalMap: trimTex, roughnessMap: trimTex, metalnessMap: trimTex, aoMap: trimTex, alphaTest: 0.45,
      });
      const lmMat = lmTrimMaterial(srcMat, { flood: [1, 0.9, 0.7], windows: true }, 25);
      lmMat.userData.gm.lod = LODU;
      const lmBatchObj = new THREE.BatchedMesh(4, nV + 4, gTrim.index.count + 4, nodeOf(lmMat));
      lmBatchObj.addGeometry(gTrim);
      checkBuild(`M1A-lmTrim-${shName}`, lmBatchObj);
      sc.add(lmBatchObj);
      const wb = new THREE.WGSLNodeBuilder(lmBatchObj, makeRenderer(true), sc);
      wb.material = lmBatchObj.material; wb.camera = cam; wb.build();
      const locs = mainSig(wb.fragmentShader, `M1A-lmTrim-${shName}`).match(/@location\(\s*\d+\s*\)/g) || [];
      assert.ok(locs.length > 0 && locs.length <= 14, `M1A-lmTrim-${shName} fragment inputs must be <= 14 (got ${locs.length})`);
      assert.ok(lmBatchObj.material.roughnessNode === null && lmBatchObj.material.metalnessNode === null, `${shName}: ORM roughnessMap/metalnessMap not overridden by rm fallback`);
      sc.remove(lmBatchObj);
      srcMat.dispose(); lmMat.dispose();
    }
    // Kit trim material preserves roughnessMap/metalnessMap on WebGPU too
    const kitTrim = holed(new THREE.MeshStandardMaterial({
      name: "trim_heritage_cutout", side: THREE.DoubleSide, vertexColors: true,
      map: trimTex, normalMap: trimTex, roughnessMap: trimTex, metalnessMap: trimTex, aoMap: trimTex, alphaTest: 0.45,
    }), "kit");
    kitTrim.userData.gm.rm = RMU;
    kitTrim.userData.gm.lod = LODU;
    const kitTrimNode = nodeOf(kitTrim);
    assert.ok(kitTrimNode.roughnessNode === null && kitTrimNode.metalnessNode === null, "kit trim preserves ORM maps on WebGPU");
    checkBuild("M1A-kitTrim-heritage", new THREE.InstancedMesh(gTrim, kitTrimNode, 1));
    kitTrim.dispose();
  }

  // 11. M2-A: Botanical foliage 2048 PBR (normal/ORM) + 4-layer bark array WebGL & WebGPU shader contract
  {
    const { ShaderLib } = await import("../../vendor/three/three.module.js");
    const { plantMat, kitMaterial, plantDepth, FOL_PBR } = await import("./assets.js");
    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, 1, 0.5, 1000);
    const gFol = gBase.clone();
    gFol.setAttribute("wind", new THREE.BufferAttribute(new Float32Array(nV * 2).fill(0.4), 2));
    gFol.setAttribute("lodF", new THREE.InstancedBufferAttribute(new Float32Array([0, 0, 48, 59, 0, 0, 48, 59]), 4));
    const folMat = plantMat(gFol, kitMaterial());
    assert.ok(folMat.userData.gm.folPbr === FOL_PBR, "fol plantMat attaches FOL_PBR hint");
    assert.ok(folMat.defines?.KIT_FOL_PBR !== undefined, "fol plantMat enables KIT_FOL_PBR define");

    // WebGL patch compile on Standard (real PBR twin) and plantDepth
    const shStd = {
      uniforms: {},
      defines: { ...folMat.defines },
      vertexShader: ShaderLib.standard.vertexShader,
      fragmentShader: ShaderLib.standard.fragmentShader,
    };
    folMat.onBeforeCompile(shStd, {});
    assert.ok(shStd.vertexShader.includes("vFolInfo") && shStd.fragmentShader.includes("uBarkAlb") && shStd.fragmentShader.includes("uFolNrm"),
      "windPatch injects foliage normal/ORM + 4-layer bark PBR on Standard twin");
    const shDepth = { uniforms: {}, defines: {}, vertexShader: ShaderLib.depth.vertexShader, fragmentShader: ShaderLib.depth.fragmentShader };
    plantDepth(kitMaterial()).onBeforeCompile(shDepth, {});
    assert.ok(!shDepth.fragmentShader.includes("uBarkAlb"), "plantDepth does not bind bark/foliage PBR samplers");

    // WebGPU TSL build check with WGSLNodeBuilder (<= 14 fragment inputs, <= 16 vertex inputs)
    const folInst = new THREE.InstancedMesh(gFol, nodeOf(folMat), 2);
    sc.add(folInst);
    assert.ok(folInst.material.isMeshStandardNodeMaterial, "folPbr promotes plantMat to MeshStandardNodeMaterial");
    const wb = new THREE.WGSLNodeBuilder(folInst, makeRenderer(true), sc);
    wb.material = folInst.material; wb.camera = cam; wb.build();
    const sIdx = wb.fragmentShader.indexOf("fn main("), eIdx = wb.fragmentShader.indexOf(") ->", sIdx);
    assert.ok(sIdx >= 0 && eIdx > sIdx, "M2A-folPbr must emit fn main(...) ->");
    const fragLocs = wb.fragmentShader.slice(sIdx, eIdx).match(/@location\(\s*\d+\s*\)/g) || [];
    assert.ok(fragLocs.length > 0 && fragLocs.length <= 14, `M2A-folPbr fragment inputs must be <= 14 (got ${fragLocs.length})`);
    assert.ok(wb.fragmentShader.includes("texture_2d_array") && wb.fragmentShader.includes("texture_2d<"),
      "M2A-folPbr WGSL emits 2d_array (bark) + 2d (foliage) texture bindings");
    sc.remove(folInst);
  }

  // 12. M3-A: Character 4x4 fabric atlas + 4-set face TSL parity (<= 14 fragment inputs) & persona privacy check
  {
    const { ShaderLib } = await import("../../vendor/three/three.module.js");
    const { FIELDS } = await import("./npc/persona.js");
    assert.ok(!("gender" in FIELDS) && !Object.values(FIELDS).includes("gender"), "npc/persona.js must never store or transmit gender");
    const { createRenderer } = await import("./gpu.js");
    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, 1, 0.5, 1000);
    const dummy = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    dummy.needsUpdate = true;
    const tex = {
      tSkin: { value: dummy }, tSkinN: { value: dummy }, tFab: { value: dummy }, tFabN: { value: dummy },
      tCloth: { value: dummy }, tClothN: { value: dummy }, tHair: { value: dummy }, uOn: { value: 1 },
      tFace: { value: dummy }, tFaceN: { value: dummy }, uFace: { value: 1 },
    };
    const faceTex = { tFace: { value: dummy }, tFaceN: { value: dummy }, uFace: { value: 1 } };
    const charSrc = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
    charSrc.userData.gm = { char: { mode: "face", tex, faceTex, quality: "real" } };
    const gChar = gBase.clone();
    gChar.setAttribute("mat", new THREE.BufferAttribute(new Float32Array(nV).fill(1), 1));
    gChar.setAttribute("_fab", new THREE.BufferAttribute(new Float32Array(nV).fill(9), 1));
    const charMesh = new THREE.Mesh(gChar, nodeOf(charSrc));
    sc.add(charMesh);
    const wb = new THREE.WGSLNodeBuilder(charMesh, makeRenderer(true), sc);
    wb.material = charMesh.material; wb.camera = cam; wb.build();
    const sIdx = wb.fragmentShader.indexOf("fn main("), eIdx = wb.fragmentShader.indexOf(") ->", sIdx);
    assert.ok(sIdx >= 0 && eIdx > sIdx, "M3A-charFace must emit fn main(...) ->");
    const fragLocs = wb.fragmentShader.slice(sIdx, eIdx).match(/@location\(\s*\d+\s*\)/g) || [];
    assert.ok(fragLocs.length > 0 && fragLocs.length <= 14, `M3A-charFace fragment inputs must be <= 14 (got ${fragLocs.length})`);
    sc.remove(charMesh);
    charSrc.dispose();
  }

  // 13. M4-B: Water reflection/rain-ripple + Wet road puddle PBR + Cultural VFX (smoke/flags/lanterns) WebGL & WebGPU parity (<= 14 frag inputs)
  {
    const { ShaderLib } = await import("../../vendor/three/three.module.js");
    const { waterMat, RAINU } = await import("./world/materials.js");
    const { RAINU: SKY_RAINU } = await import("./systems/sky.js");
    const { twin } = await import("./look/shade.js");
    assert.strictEqual(RAINU, SKY_RAINU, "sky.js re-exports shared RAINU");

    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, 1, 0.5, 1000);
    const checkWgsl = (obj, label) => {
      sc.add(obj);
      const wb = new THREE.WGSLNodeBuilder(obj, makeRenderer(true), sc);
      wb.material = obj.material; wb.camera = cam; wb.build();
      const sIdx = wb.fragmentShader.indexOf("fn main("), eIdx = wb.fragmentShader.indexOf(") ->", sIdx);
      assert.ok(sIdx >= 0 && eIdx > sIdx, `${label} must emit fn main(...) ->`);
      const locs = wb.fragmentShader.slice(sIdx, eIdx).match(/@location\(\s*\d+\s*\)/g) || [];
      assert.ok(locs.length > 0 && locs.length <= 14, `${label} fragment inputs must be <= 14 (got ${locs.length})`);
      sc.remove(obj);
      return wb;
    };

    // Water reflection + circular raindrop ripples
    const wm = waterMat();
    assert.ok(wm.uniforms.uRain === RAINU.uRain && wm.uniforms.skyMid, "waterMat exposes uRain + skyMid uniforms");
    assert.ok(wm.fragmentShader.includes("wRainRing") && wm.fragmentShader.includes("ng = smoothstep(0.45, 1.0, glow)"), "waterMat WebGL keeps night damp + raindrop ripples");
    checkWgsl(new THREE.Mesh(gBase, nodeOf(wm)), "M4B-water");
    wm.dispose();

    // Wet road (asphalt & paving) WebGL + WebGPU <= 14 frag inputs (check both "physical" runtime MeshStandardMaterial ID and "standard")
    for (const [cls, label] of [[SURF.asphalt, "asphalt"], [SURF.paving, "paving"]]) {
      const roadBase = surfaced(new THREE.MeshLambertMaterial({ vertexColors: true }), cls, "flat");
      const roadStd = twin(roadBase, true);
      for (const sid of ["physical", "standard"]) {
        const sh = { shaderID: sid, uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
        roadStd.onBeforeCompile(sh, {});
        assert.ok(sh.uniforms.uWet === RAINU.uWet && sh.uniforms.uRain === RAINU.uRain, `${label} (${sid}): surfaced binds RAINU uniforms`);
        assert.ok(sh.fragmentShader.includes("sfPud") && sh.fragmentShader.includes("max(sfDamp * 0.85, sfPud)"), `${label} (${sid}): wet road puddle darkening & roughness drop`);
      }
      checkWgsl(new THREE.Mesh(gBase, nodeOf(roadStd)), `M4B-wet-${label}`);
      roadBase.dispose();
    }
    // Landmark & facade PBR contracts also fire under runtime shaderID === "physical"
    {
      const { lmMaterial } = await import("./lmdraw.js");
      const lm = lmMaterial({}, 20, {}, true);
      const shLm = { shaderID: "physical", uniforms: { uLmF: { value: new THREE.Color() } }, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
      lm.onBeforeCompile(shLm, {});
      assert.ok(shLm.fragmentShader.includes("lmNrm") && shLm.fragmentShader.includes("roughnessFactor"), "lmMaterial (physical): binds DETAIL_N");
      lm.dispose();

      const { facade } = await import("./world/materials.js");
      const fgPbr = facade("glass", 64, 15);
      const gmPbr = holed(new THREE.MeshStandardMaterial({ vertexColors: true, map: fgPbr.map, emissiveMap: fgPbr.lit, emissive: new Color("#fff"), roughness: 0.22, metalness: 0.45 }), "box");
      const shFac = { shaderID: "physical", uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
      gmPbr.onBeforeCompile(shFac, {});
      assert.ok(shFac.fragmentShader.includes("uGlOrm") && shFac.fragmentShader.includes("fWin"), "holed facade (physical): binds uGlOrm & interior parallax");
      gmPbr.dispose();
      fgPbr.map.dispose(); fgPbr.lit.dispose();
    }

    // VFX materials (smoke / flag / lantern) WebGPU node parity
    const gSmoke = gBase.clone(); gSmoke.setAttribute("aSeed", new THREE.InstancedBufferAttribute(new Float32Array(8), 4));
    const mSmoke = new THREE.ShaderMaterial({ userData: { gm: { kind: "vfx_smoke", uTime: { value: 0 }, uWindStrength: { value: 1 } } }, transparent: true });
    checkWgsl(new THREE.InstancedMesh(gSmoke, nodeOf(mSmoke), 2), "M4B-vfx-smoke");

    const gFlag = gBase.clone(); gFlag.setAttribute("aFlag", new THREE.InstancedBufferAttribute(new Float32Array(8), 4));
    const mFlag = new THREE.ShaderMaterial({ userData: { gm: { kind: "vfx_flag", uWindTime: { value: 0 }, uWindStrength: { value: 1 } } }, side: THREE.DoubleSide });
    const wbFlag = checkWgsl(new THREE.InstancedMesh(gFlag, nodeOf(mFlag), 2), "M4B-vfx-flag");
    assert.ok(wbFlag.fragmentShader.includes("0.80901699") && wbFlag.fragmentShader.includes("0.381966"), "vfx_flag WGSL emits 5-point star5 SDF");
    {
      const dispAt = wbFlag.vertexShader.indexOf("positionLocal.z ="), instAt = wbFlag.vertexShader.indexOf("instanceIndex ] * vec4");
      assert.ok(dispAt >= 0 && instAt > dispAt, "vfx_flag displaces positionLocal in local space before instanceMatrix");
    }

    const gLant = gBase.clone();
    gLant.setAttribute("aLanternCol", new THREE.InstancedBufferAttribute(new Float32Array(6).fill(1), 3));
    gLant.setAttribute("aPhase", new THREE.InstancedBufferAttribute(new Float32Array(2), 1));
    const mLant = new THREE.ShaderMaterial({ userData: { gm: { kind: "vfx_lantern", uWindTime: { value: 0 }, uWindStrength: { value: 1 }, uLamps: { value: 1 } } } });
    const wbLant = checkWgsl(new THREE.InstancedMesh(gLant, nodeOf(mLant), 2), "M4B-vfx-lantern");
    {
      const dispAt = wbLant.vertexShader.indexOf("positionLocal.x ="), instAt = wbLant.vertexShader.indexOf("instanceIndex ] * vec4");
      assert.ok(dispAt >= 0 && instAt > dispAt, "vfx_lantern displaces positionLocal in local space before instanceMatrix");
    }
  }

  // 14. Stage 3 R1: WebGL shader compile/identifier contracts (vfx_smoke/flag/lantern, windPatch ±map, fol alphaTest, clutter sign TSL, twin clone safety)
  {
    const { ShaderLib, ShaderChunk } = await import("../../vendor/three/three.module.js");
    const { registered } = await import("./registry.js");
    const { plantMat, FOL_PBR } = await import("./assets.js");
    const { twin } = await import("./look/shade.js");
    const { preserveGm } = await import("./detail/mask.js");
    await import("./systems/vfx.js");

    const expandChunks = (src, depth = 0) => depth > 8 ? src : src.replace(/#include\s+<([^>]+)>/g, (_, k) => expandChunks(ShaderChunk[k] || "", depth + 1));
    const stripInactiveUseMap = (src, hasMap, hasKitImp = false) => {
      // Evaluate #ifdef USE_MAP / #if defined(...USE_MAP...) blocks cleanly so unguarded vMapUv / _folLeaf references fail
      const lines = src.split("\n"), out = [], stack = [];
      for (const ln of lines) {
        const t = ln.trim();
        if (/^#(if|ifdef|ifndef)\b/.test(t)) {
          let active = true;
          if (t.includes("USE_MAP") && !hasMap) active = false;
          if (t.includes("KIT_IMP") && !hasKitImp) active = false;
          if (/^#ifndef\s+USE_MAP\b/.test(t)) active = !hasMap;
          stack.push({ active, keepDirective: !t.includes("USE_MAP") && !t.includes("KIT_IMP") });
          if (stack.at(-1).keepDirective && stack.every((x) => x.active)) out.push(ln);
          continue;
        }
        if (/^#elif\b/.test(t) && stack.length) {
          const top = stack.at(-1);
          if (!top.keepDirective) {
            let active = true;
            if (t.includes("USE_MAP") && !hasMap) active = false;
            if (t.includes("KIT_IMP") && !hasKitImp) active = false;
            top.active = !top.active && active;
          } else if (stack.every((x) => x.active)) out.push(ln);
          continue;
        }
        if (/^#else\b/.test(t) && stack.length) {
          const top = stack.at(-1);
          if (!top.keepDirective) top.active = !top.active;
          else if (stack.every((x) => x.active)) out.push(ln);
          continue;
        }
        if (/^#endif\b/.test(t) && stack.length) {
          const top = stack.pop();
          if (top.keepDirective && stack.every((x) => x.active)) out.push(ln);
          continue;
        }
        if (stack.every((x) => x.active)) out.push(ln);
      }
      return out.join("\n");
    };

    // 14a. vfx.js builds smoke, flag, and Hội An Chùa Cầu lanterns (even when landmark has scene: null & map coords)
    const vfxSys = registered("scene").find((s) => s.id === "vfx");
    assert.ok(vfxSys, "vfx system registered");
    const vfxScene = new THREE.Scene();
    const vfxHooks = vfxSys.build({
      C: {
        id: "dn",
        map: { x: 5391.87, y: 4273.54 },
        lmRows: [{ name: "Chùa Thiên Mụ", asset: "pagoda_tiered", x: 10, y: 20 }],
        places: [],
        reg: {
          landmarks: [
            { id: "vn:q1091054", name: "Chùa Cầu", scene: null, tier: "A", asset: "lma_chuacau", wd: "Q1091054", x: 0, y: 0, map: [5445.6056, 4375.65697] },
          ],
        },
      },
      ground: () => 0,
      scene: vfxScene,
      bgeo: { kit: [] },
    });
    const vfxMats = vfxScene.children.map((c) => c.material).filter((m) => m?.isShaderMaterial);
    assert.equal(vfxMats.length, 3, "vfx builds smoke, flag, and Chùa Cầu lantern ShaderMaterials");
    for (const m of vfxMats) {
      const vs = expandChunks(m.vertexShader), fs = expandChunks(m.fragmentShader);
      assert.ok(!vs.includes("cameraViewMatrix") && !fs.includes("cameraViewMatrix"), `${m.userData.gm.kind}: must use viewMatrix, not cameraViewMatrix`);
      const vVars = [...vs.matchAll(/\bvarying\s+\w+\s+(\w+)\s*;/g)].map((x) => x[1]);
      for (const [, fVar] of fs.matchAll(/\bvarying\s+\w+\s+(\w+)\s*;/g)) {
        assert.ok(vVars.includes(fVar), `${m.userData.gm.kind}: varying ${fVar} declared in fragmentShader must exist in vertexShader`);
      }
      for (const [, uName] of (vs + "\n" + fs).matchAll(/\buniform\s+\w+\s+(\w+)\s*;/g)) {
        if (!uName.startsWith("fog")) assert.ok(uName in m.uniforms, `${m.userData.gm.kind}: uniform ${uName} bound`);
      }
    }
    vfxHooks.dispose?.();

    // 14b. windPatch on holed MeshLambertMaterial (like flora.js tmat) without map vs with map, and MeshStandardMaterial twin
    const floraBase = new THREE.MeshLambertMaterial({ vertexColors: true });
    // Emulate world/materials.js holed() injecting vViewPosition in fragmentShader before windPatch chains on
    floraBase.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace("#include <map_fragment>", "#include <map_fragment>\nfloat _hole = length(vViewPosition);"); };
    floraBase.customProgramCacheKey = () => "holed";
    const gWind = gBase.clone();
    gWind.setAttribute("wind", new THREE.BufferAttribute(new Float32Array(nV * 2).fill(0.4), 2));
    const floraWind = plantMat(gWind, floraBase);
    assert.equal(floraWind.map, null, "before async foliage texture loads, floraWind.map starts null (USE_MAP undefined)");

    for (const [libKey, hasMap] of [["lambert", false], ["lambert", true], ["standard", false], ["standard", true]]) {
      const sh = {
        uniforms: {},
        defines: { ...floraWind.defines },
        vertexShader: ShaderLib[libKey].vertexShader,
        fragmentShader: ShaderLib[libKey].fragmentShader,
      };
      floraWind.onBeforeCompile(sh, {});
      const fsExp = stripInactiveUseMap(expandChunks(sh.fragmentShader), hasMap);
      if (!hasMap) {
        assert.ok(!fsExp.includes("vMapUv"), `${libKey} (no map): windPatch must not reference vMapUv outside #ifdef USE_MAP`);
        assert.ok(!fsExp.includes("_folLeaf") && !fsExp.includes("_folBark"), `${libKey} (no map): windPatch must not reference _folLeaf/_folBark outside #ifdef USE_MAP`);
      } else {
        assert.ok(fsExp.includes("float _folLeaf"), `${libKey} (with map): windPatch declares _folLeaf inside USE_MAP`);
        if (libKey === "standard") assert.ok(fsExp.includes("roughnessFactor = clamp(_fOrm.g"), "standard (with map): windPatch updates roughnessFactor");
        assert.ok(fsExp.includes("uFolNrm"), `${libKey} (with map): windPatch applies uFolNrm`);
      }
    }

    // 14c. plantMat on a shade.js twin with CompressedTexture in FOL_PBR must never warn 'Unable to serialize Texture'
    const prevNrm = FOL_PBR.uFolNrm.value;
    const prevWarn = console.warn;
    const warns = [];
    console.warn = (...a) => warns.push(a.join(" "));
    try {
      FOL_PBR.uFolNrm.value = new THREE.CompressedTexture([], 4, 4);
      const pmTwin = twin(floraWind, true);
      const reused = plantMat(gWind, pmTwin);
      assert.strictEqual(reused, pmTwin, "plantMat recognizes existing wind twin without redundant cloning");
      const forced = plantMat(gWind, Object.assign(new THREE.MeshStandardMaterial(), { userData: { realMap: new THREE.CompressedTexture([], 4, 4) } }));
      assert.ok(forced.userData?.gm?.wind, "plantMat cleanly clones non-preserveGm material with Texture userData");
      assert.ok(!warns.some((w) => w.includes("Unable to serialize Texture")), `unexpected Texture serialization warning: ${warns.join("; ")}`);
    } finally {
      console.warn = prevWarn;
      FOL_PBR.uFolNrm.value = prevNrm;
    }

    // 14d. gpu.js lazy foliage alphaTest maskNode (map still null) & clutter sign TSL (gm.sign)
    const folNoMapNode = nodeOf(floraWind);
    assert.ok(folNoMapNode.maskNode !== null, "gpu.js keeps foliage alphaTest maskNode even before lazy map loads");

    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, 1, 0.5, 1000);
    const signTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
    signTex.needsUpdate = true;
    const signMat = preserveGm(new THREE.MeshLambertMaterial({
      map: signTex, emissiveMap: signTex, emissive: new THREE.Color("#ffffff"), emissiveIntensity: 0, vertexColors: true,
      userData: { gm: { sign: true } },
    }));
    const gSign = gBase.clone();
    gSign.setAttribute("aFace", new THREE.BufferAttribute(new Float32Array(nV).fill(1), 1));
    gSign.setAttribute("sgR", new THREE.InstancedBufferAttribute(new Float32Array([0, 0, 1, 1, 0, 0, 1, 1]), 4));
    const signInst = new THREE.InstancedMesh(nodeOf ? gSign : gSign, nodeOf(signMat), 2);
    sc.add(signInst);
    const wbSign = new THREE.WGSLNodeBuilder(signInst, makeRenderer(true), sc);
    wbSign.material = signInst.material; wbSign.camera = cam; wbSign.build();
    const sIdx = wbSign.fragmentShader.indexOf("fn main("), eIdx = wbSign.fragmentShader.indexOf(") ->", sIdx);
    const signLocs = wbSign.fragmentShader.slice(sIdx, eIdx).match(/@location\(\s*\d+\s*\)/g) || [];
    assert.ok(signLocs.length > 0 && signLocs.length <= 14, `clutter sign WGSL fragment inputs <= 14 (got ${signLocs.length})`);
    sc.remove(signInst);
    signMat.dispose();

    // 14e. Async Chùa Cầu lantern placement even after addFrontLanterns() saturates street fronts (with real dn frame projection)
    const { configure: cfgCities } = await import("./cities.js");
    cfgCities({ base: WEB.href, fetch: globalThis.fetch, search: "", host: "localhost" });
    const dnJson = JSON.parse(readF(new URL("data/game/dn.json", WEB)).toString());
    const dnScene = new THREE.Scene();
    const fullFronts = Array.from({ length: 120 }, (_, i) => ({
      ax: i * 10, ay: 0, bx: i * 10 + 7, by: 0, h: 6, g: 0, style: "house_phoco",
    }));
    let surfH = 0;
    const dnHooks = vfxSys.build({
      C: { id: "dn", map: dnJson.map, origin: dnJson.origin, half_m: dnJson.half_m, lmRows: [], places: [] },
      ground: () => 0,
      surface: () => surfH,
      scene: dnScene,
      bgeo: { kit: fullFronts },
    });
    // Wait for async loadLandmarks() inside vfx.js to resolve and rebuild vfxLanterns
    await new Promise((r) => setTimeout(r, 40));
    const vfxLant = dnScene.getObjectByName("vfxLanterns");
    assert.ok(vfxLant && vfxLant.count <= 360, `dn vfxLanterns created with capped count (${vfxLant?.count})`);
    const ccX = 10582.66, ccY = -20359.86; // (Chùa Cầu in Đà Nẵng's frame, true metres)
    const m4 = new THREE.Matrix4(), p3 = new THREE.Vector3();
    let nearChuaCau = 0;
    for (let i = 0; i < vfxLant.count; i++) {
      vfxLant.getMatrixAt(i, m4); p3.setFromMatrixPosition(m4);
      if (Math.hypot(p3.x - ccX, -p3.z - ccY) < 20) nearChuaCau++;
    }
    assert.ok(nearChuaCau >= 20, `async Chùa Cầu must place >= 20 lanterns within 20 m of frame-projected [10582.7, -20359.9] (got ${nearChuaCau})`);
    // Simulate player moving off-square to Chùa Cầu before stream terrain pumps, then terrain rising to 5.02 m
    dnHooks.follow?.(ccX, ccY);
    surfH = 5.02;
    dnHooks.update?.(1.0);
    let minCcY = Infinity;
    for (let i = 0; i < vfxLant.count; i++) {
      vfxLant.getMatrixAt(i, m4); p3.setFromMatrixPosition(m4);
      if (Math.hypot(p3.x - ccX, -p3.z - ccY) < 20) minCcY = Math.min(minCcY, p3.y);
    }
    assert.ok(minCcY >= 7.5, `Chùa Cầu lantern Y must resync above 5.02 m bridge surface via follow/update (got ${minCcY})`);
    dnHooks.dispose?.();
  }

  // 15. Group 2 + Group 4: Interior Mapping, dual-octave wet road ripples, volumetric lamp cones,
  //     water planar reflection uniforms/WGSL, createGpuPostChain, detectWebGpu, & WGSL attribute/fragment budgets
  {
    const { ShaderLib } = await import("../../vendor/three/three.module.js");
    const { facade, waterMat, RAINU } = await import("./world/materials.js");
    const { twin } = await import("./look/shade.js");
    const { detectWebGpu, createGpuPostChain } = await import("./gpu.js");

    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, 1, 0.5, 1000);
    const checkWgslBudget = (obj, label, { allowInstanced = false } = {}) => {
      sc.add(obj);
      const wb = new THREE.WGSLNodeBuilder(obj, makeRenderer(true), sc);
      wb.material = obj.material; wb.camera = cam; wb.build();
      const fs = wb.fragmentShader || "", vs = wb.vertexShader || "";
      const sF = fs.indexOf("fn main("), eF = fs.indexOf(") ->", sF);
      assert.ok(sF >= 0 && eF > sF, `${label} WGSL emits fragment main`);
      const fragLocs = fs.slice(sF, eF).match(/@location\(\s*\d+\s*\)/g) || [];
      assert.ok(fragLocs.length > 0 && fragLocs.length <= 14, `${label} WGSL fragment inputs <= 14 (got ${fragLocs.length})`);
      const sV = vs.indexOf("fn main("), eV = vs.indexOf(") ->", sV);
      if (sV >= 0 && eV > sV) {
        const vertLocs = vs.slice(sV, eV).match(/@location\(\s*\d+\s*\)/g) || [];
        assert.ok(vertLocs.length <= 16, `${label} WGSL vertex inputs <= 16 (got ${vertLocs.length})`);
      }
      if (!allowInstanced) {
        assert.ok(Object.keys(obj.geometry.attributes).length <= 16, `${label} attribute count <= 16`);
      }
      sc.remove(obj);
      return wb;
    };

    // 15a. Enhanced Interior Mapping: GLSL (shop shelf/strip/glow clamp <= 1.45, zero extra varyings) & TSL WGSL parity
    const fgPbr = facade("glass", 64, 15);
    const holedBase = holed(new THREE.MeshStandardMaterial({
      vertexColors: true, map: fgPbr.map, emissiveMap: fgPbr.lit,
      emissive: new THREE.Color("#ffffff"), roughness: 0.22, metalness: 0.45,
    }), "box");
    const baseSh = { shaderID: "standard", uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
    const baseVaryings = (ShaderLib.standard.vertexShader.match(/\bvarying\b/g) || []).length;
    const facSh = { shaderID: "standard", uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
    holedBase.onBeforeCompile(facSh, {});
    assert.ok(facSh.fragmentShader.includes("isShop") && facSh.fragmentShader.includes("min(1.45"), "holed Interior Mapping includes shop variant & <= 1.45 room glow clamp");
    assert.ok((facSh.vertexShader.match(/\bvarying\b/g) || []).length <= baseVaryings + 3, "holed vertex shader stays within compact varying budget");
    checkWgslBudget(new THREE.Mesh(gBase, nodeOf(holedBase)), "G2-interior-mapping");
    holedBase.dispose();
    fgPbr.map.dispose(); fgPbr.lit.dispose();
    void baseSh;

    // 15b. Dual-octave wet road rain ripples (65->18m distance fade, WebGL + WGSL)
    const roadWet = twin(surfaced(new THREE.MeshLambertMaterial({ vertexColors: true }), SURF.asphalt, "flat"), true);
    const roadSh = { shaderID: "physical", uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
    roadWet.onBeforeCompile(roadSh, {});
    assert.ok(roadSh.fragmentShader.includes("ripFade") && roadSh.fragmentShader.includes("rq2"), "surfaced asphalt binds dual-octave rain ripple GLSL");
    checkWgslBudget(new THREE.Mesh(gBase, nodeOf(roadWet)), "G2-wet-asphalt-ripples");
    roadWet.dispose();

    // 15c. Volumetric night streetlamp cones (WGSL <= 14 frag inputs, opacity capped <= 0.28)
    const mCone = new THREE.ShaderMaterial({
      userData: { gm: { kind: "vfx_lamp_cone", uLit: { value: 1 }, uRain: RAINU.uRain }, look: false },
      transparent: true,
    });
    const wbCone = checkWgslBudget(new THREE.InstancedMesh(gBase, nodeOf(mCone), 2), "G2-vfx-lamp-cone", { allowInstanced: true });
    assert.ok(wbCone.fragmentShader.includes("0.28"), "vfx_lamp_cone WGSL enforces <= 0.28 opacity cap");
    mCone.dispose();

    // 15d. WebGPU planar water reflection uniforms + TSL WGSL compile
    const wmPlanar = waterMat();
    assert.ok("uReflTex" in wmPlanar.uniforms && "uReflMat" in wmPlanar.uniforms && "uReflOn" in wmPlanar.uniforms, "waterMat exposes planar reflection uniforms");
    wmPlanar.uniforms.uReflOn.value = 1;
    checkWgslBudget(new THREE.Mesh(gBase, nodeOf(wmPlanar)), "G4-water-planar-refl");
    wmPlanar.dispose();

    // 15e. detectWebGpu probe + createGpuPostChain API
    const probeNone = await detectWebGpu();
    assert.equal(probeNone.ok, false, "detectWebGpu rejects environments without WebGPU API");
    const fakeRenderer = makeRenderer(true);
    const chain = createGpuPostChain(fakeRenderer, sc, cam);
    for (const fnName of ["setFx", "setSun", "setNight", "setSize", "setDrs", "getDrs", "render", "dispose"]) {
      assert.equal(typeof chain[fnName], "function", `createGpuPostChain exposes ${fnName}()`);
    }
    assert.equal(chain.getDrs(), 1);
    assert.equal(chain.setDrs(0.8), true);
    assert.equal(chain.getDrs(), 0.8);
    chain.dispose();

    // 15f. R1 Volumetric vehicle headlight cone shader & vLeaf non-inverted sightline dither
    const { ensureVehLights, disposeVehLightsCache } = await import("./world/veh_lights.js");
    const assertOrderedSmoothstep = (src, label) => {
      for (const m of src.matchAll(/smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g)) {
        assert.ok(Number(m[1]) <= Number(m[2]), `${label}: smoothstep(${m[1]}, ${m[2]}, ...) must have edge0 <= edge1`);
      }
    };
    const vlc = ensureVehLights();
    assertOrderedSmoothstep(vlc.coneMat.fragmentShader, "veh_lights coneMat");
    const wbVehCone = checkWgslBudget(new THREE.Mesh(gBase, nodeOf(vlc.coneMat)), "R1-vfx-veh-cone");
    assert.ok(wbVehCone.fragmentShader.includes("0.18"), "vfx_veh_cone WGSL enforces <= 0.18 opacity cap");
    const matSrc = readFileSync(new URL("./world/materials.js", import.meta.url), "utf8");
    const vLeafStart = matSrc.indexOf("if (vLeaf > 0.5)");
    const vLeafBlock = matSrc.slice(vLeafStart, vLeafStart + 1400);
    assertOrderedSmoothstep(vLeafBlock, "materials.js vLeaf");
    assert.ok(vLeafBlock.includes("max(tp, 0.0)"), "vLeaf clamps tp >= 0 before smoothstep width computation");
    disposeVehLightsCache();
  }
}

// a screen's colour code reaches the 3D light in one way only (core/util.js reflectance; docs/STREET_COLOURS.md): a grey card is 0.2159 on every path, and no file parses codes for itself
{
  const { reflectance, screenCode } = await import("../../core/util.js"), { ribbons, polygons, hex3 } = await import("./geom.js"), { col } = await import("./measured/mesh.js"), { readdirSync } = await import("node:fs");
  const grey = (c) => assert.ok([0, 1, 2].every((i) => Math.abs(c[i] - 0.21586) < 1e-3), `a grey card reads ${[...c].slice(0, 3)}`), road = ribbons([[0, 0, 0, 10, 0]], () => ({ w: 4, c: "#808080", lift: 0 })), park = polygons([[0, 0, 5, 0, 5, 5, 0, 5]], "#808080", 0);
  for (const c of [reflectance("#808080"), hex3("#808080"), col("#808080"), road.color, park.color, new Color("#808080").toArray()]) grey(c);
  assert.equal(screenCode(reflectance("#c8407f")), "#c8407f");
  const own = readdirSync(new URL("./js/ext/", WEB), { recursive: true }).filter((n) => /^(game|twofive|atlas25d)\/.*\.js$/.test(n) && !/test|twofive\/bake\.js/.test(n)).filter((n) => /parseInt\([^;]{0,60}16\)\s*\/\s*255/.test(readFileSync(new URL(`./js/ext/${n}`, WEB), "utf8")));
  assert.deepEqual(own, [], "these files turn colour codes into light by themselves: use reflectance()"); // (bake.js tints 2D pictures: screen colours in, screen colours out)
}

// A copy's colour is its leaves': the wood is set back to its own colour once, never divided by the tint (materials.js had taken the red of a
// winter bàng off its trunk already: divided again by 0.16 of blue, the trunk went light blue).
{
  const { ShaderLib } = await import("../../vendor/three/three.module.js"), { windPatch } = await import("./assets.js");
  const s = { uniforms: {}, defines: {}, vertexShader: "attribute vec4 lodF;\n" + ShaderLib.lambert.vertexShader, fragmentShader: ShaderLib.lambert.fragmentShader }; windPatch(s);
  assert.ok(s.vertexShader.includes("if (wind.y < 0.01) vColor.rgb = color.rgb;"), "the wood of a tinted tree keeps its own colour");
  assert.ok(!/vColor\.rgb\s*\/=/.test(s.vertexShader), "a tint is divided out of a colour that may not carry it");
}

console.log("shader_contracts ok");
{ // a list of bytes that grows with the square fits every card (WebGL 2 may end at 2048 a line; 4096 rows hold a square of 8 km), and byteAt's way finds each byte again
  const { byteTexture } = await import("./world/materials.js"), a = Uint8Array.from({ length: 1250 * 10000 }, (_, i) => (i * 2654435761) >>> 24), { data, width, height } = byteTexture(a).image;
  assert.ok(width <= 2048 && height <= 4096 && data.length === width * height * 4);
  for (let i = 0; i < a.length; i += 997) assert.equal(data[(((i >> 2) & 2047) + (i >> 13) * width) * 4 + (i & 3)], a[i]);
}
{ // the soft (dotted) edge of leaves round the eye and on the look settles while the camera rests
  const { ShaderLib, MeshLambertMaterial } = await import("../../vendor/three/three.module.js"), { holed } = await import("./world/materials.js"), { LODU } = await import("./assets.js");
  const m = holed(new MeshLambertMaterial({ vertexColors: true }), "", true), s = { uniforms: {}, defines: {}, vertexShader: ShaderLib.lambert.vertexShader, fragmentShader: ShaderLib.lambert.fragmentShader }; m.onBeforeCompile(s, {});
  assert.equal(s.fragmentShader.match(/uniform float uHoleRest;/g)?.length, 1); assert.ok(s.fragmentShader.includes("gone = mix(gone, step(0.5, gone), uHoleRest);")); assert.equal(s.uniforms.uHoleRest, LODU.uLodRest);
}
