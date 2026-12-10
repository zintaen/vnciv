// node web/js/ext/game/shader_contracts.test.mjs — regression tests for shader uniform/attribute contracts,
// detail material RMU binding, walker cache invalidation, and cover chunk eviction/drain.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BufferAttribute, BufferGeometry, Color, PerspectiveCamera, Scene } from "../../vendor/three/three.module.js";

const WEB = new URL("../../../", import.meta.url);
const readF = (u) => readFileSync(fileURLToPath(u));

// Minimal DOM & fetch stubs for Node-side shader/system contract tests
const noop = () => {};
const ctx2d = () => ({
  fillStyle: "", strokeStyle: "", lineCap: "", lineJoin: "", lineWidth: 1, font: "", textBaseline: "",
  fillRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, closePath: noop, stroke: noop, fill: noop,
  arc: noop, roundRect: noop, fillText: noop, measureText: () => ({ width: 10 }),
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
  const w = {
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
    kitHouses: () => () => ({
      rest: [],
      mat: { dispose: noop },
      groups: [{ geo: plainGeo, list: [[0, 0, 0, 0, 1]] }],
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
    carNear: () => false,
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

console.log("shader_contracts ok");
