// Regression tests for R1: camera-orbit stability (kit, flora, signs), the signs' bodies and faces, and Gaussian vehicle headlights.
// Run: node web/js/ext/game/world/signs_stability.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import {
  BoxGeometry, DirectionalLight, Group, Mesh, MeshBasicMaterial,
  PerspectiveCamera, Scene, Vector3,
} from "../../../vendor/three/three.module.js";

const WEB = new URL("../../../../", import.meta.url);
const readF = (u) => readFileSync(fileURLToPath(u));

/** Build a valid minimal .glb.gz containing named sign kit nodes when CDN packs aren't checked out locally. */
function makeMinimalGlbGz(names) {
  const pos = new Float32Array([0, 0, 0, 0.5, 0, 0, 0, 1, 0]);
  const nrm = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const col = new Float32Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
  const idx = new Uint16Array([0, 1, 2]);
  const binLen = pos.byteLength + nrm.byteLength + col.byteLength + 8; // +8 pads Uint16[3] to 4B boundary
  const bin = new Uint8Array(binLen);
  bin.set(new Uint8Array(pos.buffer), 0);
  bin.set(new Uint8Array(nrm.buffer), 36);
  bin.set(new Uint8Array(col.buffer), 72);
  bin.set(new Uint8Array(idx.buffer), 120);
  const gltf = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: names.map((_, i) => i) }],
    nodes: names.map((name) => ({ name, mesh: 0 })),
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 }, indices: 3 }] }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 36 },
      { buffer: 0, byteOffset: 72, byteLength: 48 },
      { buffer: 0, byteOffset: 120, byteLength: 6 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [0.5, 1, 0] },
      { bufferView: 1, componentType: 5126, count: 3, type: "VEC3" },
      { bufferView: 2, componentType: 5126, count: 3, type: "VEC4" },
      { bufferView: 3, componentType: 5123, count: 3, type: "SCALAR" },
    ],
    buffers: [{ byteLength: binLen }],
  };
  let jBytes = Buffer.from(JSON.stringify(gltf), "utf8");
  const jPad = (4 - (jBytes.length % 4)) % 4;
  if (jPad) jBytes = Buffer.concat([jBytes, Buffer.from(" ".repeat(jPad), "utf8")]);
  const total = 12 + 8 + jBytes.length + 8 + binLen;
  const out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546c67, 0); // 'glTF'
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(total, 8);
  out.writeUInt32LE(jBytes.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16); // 'JSON'
  jBytes.copy(out, 20);
  const bOff = 20 + jBytes.length;
  out.writeUInt32LE(binLen, bOff);
  out.writeUInt32LE(0x004e4942, bOff + 4); // 'BIN\0'
  Buffer.from(bin).copy(out, bOff + 8);
  return gzipSync(out);
}

// 2D canvas mock capturing last ImageData put so Gaussian alpha falloff can be verified numerically
const capturedImages = [];
const noop = () => {};
const ctx2d = () => ({
  fillStyle: "", strokeStyle: "", lineCap: "", lineJoin: "", lineWidth: 1, font: "",
  textAlign: "", textBaseline: "",
  fillRect: noop, strokeRect: noop, beginPath: noop, moveTo: noop, lineTo: noop,
  closePath: noop, stroke: noop, fill: noop, arc: noop, roundRect: noop, fillText: noop,
  measureText: () => ({ width: 10 }), createLinearGradient: () => ({ addColorStop: noop }), quadraticCurveTo: noop,
  save: noop, restore: noop, scale: noop, translate: noop, rotate: noop, clip: noop,
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
  putImageData: (img) => { capturedImages.push(img); },
  getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
});
globalThis.Path2D ??= class {};
globalThis.document = {
  baseURI: WEB.href,
  createElement: () => ({ width: 256, height: 256, getContext: ctx2d, addEventListener: noop }),
};
globalThis.fetch = async (u) => {
  const s = u instanceof URL ? u.href : String(u);
  if (s.endsWith("/nature.glb.gz")) {
    const gz = makeMinimalGlbGz(["sign_street", "sign_prohibit"]);
    return { ok: true, status: 200, arrayBuffer: async () => gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.byteLength) };
  }
  try {
    const b = readF(u instanceof URL ? u : new URL(u, WEB.href));
    return {
      ok: true,
      status: 200,
      json: async () => JSON.parse(b),
      arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
    };
  } catch {
    return { ok: false, status: 404 };
  }
};

const A = await import("../assets.js");
A.configure({ base: WEB.href, fetch: globalThis.fetch });
await A.manifest();
const signPack = A.packOf("sign_street");
assert.ok(signPack, "sign_street pack resolved from kit.json");
await A.loadPack(signPack);
await A.loadPack("culture-street");
assert.ok(A.getAsset("sign_street"), "sign_street geometry loaded");
assert.ok(A.getAsset("non_la"), "culture-street real pack loaded");

// ---------------------------------------------------------------------------
// 1. world/signs.js: stable spot-keyed quad identity, hysteresis, a sign's body and figure
// ---------------------------------------------------------------------------
{
  const { loadSigns, loadFaces, plateOf } = await import("../../../core/signs.js"), { plates } = await import("./sign_plate.js");
  await loadSigns(); await loadFaces(["P.127", "S.501", "W.224"]);
  { const { signKit } = await import("./sign_plate.js"), K = signKit([["KM.1a"]]), G = signKit([["KM.2b"]]), size = (m) => { const g = A.getAsset(m.name).geometry || A.getAsset(m.name); g.computeBoundingBox(); return g.boundingBox; };
    assert.ok(K.name !== signKit([["KM.1b"]]).name && Math.abs(size(K).max.y - 0.78) < 1e-3 && Math.abs(size(K).max.z - size(K).min.z - 0.2) < 1e-3 && size(K).min.y > -1e-3, "a low kilometre post stands on the ground, 0.78 m high and 0.20 m thick");
    assert.ok(Math.abs(size(G).max.y - 2.15) < 1e-3 && size(G).min.y < 0, "a tall kilometre post: 1.20 m of pipe under 0.95 m"); }
  { const L = plates([["P.127", "40"], ["W.224"]], 3); assert.ok(Math.abs(L[0].w - 0.7) < 1e-6 && Math.abs(L[1].y - L[1].h / 2 - 2) < 1e-6 && Math.abs(L[0].y - L[0].h / 2 - L[1].y - L[1].h / 2 - 0.05) < 1e-6, "0.70 m in a town, 2 m above the road, 5 cm apart"); assert.ok(Math.abs(plateOf("P.127", 0).w - 1.4) < 1e-6);
    for (const [c, k] of [["P.127", 1.25], ["W.224", 1.25], ["R.301a", 1.25], ["R.403a", 1.25], ["I.401", 1.5]]) assert.ok(Math.abs(plateOf(c, 1).w / plateOf(c, 3).w - k) < 1e-6, `${c} on an ordinary road out of town: ${k} times its size in a town (QCVN 41:2024/BGTVT, 12.2, table 2)`); }
  const { createSigns, SIGN_R, TEXT } = await import("./signs.js");
  assert.equal(SIGN_R, 140);
  assert.equal(TEXT.r, 100);
  assert.ok(TEXT.n >= 24, "sign text pool >= 24");

  const scene = new Scene();
  const dynamicSpots = [
    { model: "sign_street", x: 15, y: 0, yaw: 0, face: "Lê Lợi", lift: 0 },
    { model: "sign_street", x: -15, y: 0, yaw: Math.PI, face: "Nguyễn Huệ", lift: 0 },
    { kind: "sign", codes: [["P.127", "40"]], road: 3, x: 0, y: 99, yaw: 0, hasPost: true },
    { kind: "sign", codes: [["W.999"]], road: 3, x: 5, y: 5, yaw: 0, hasPost: true }, // (no such code)
  ];
  const mgr = createSigns(null, null, () => 0, scene, noop, {
    more: () => dynamicSpots,
  });

  const puts = [];
  const kput = (...args) => puts.push(args);

  // Equal distance for A and B at player (0, 0), C enters inside T.r = 100
  mgr.relay(0, 0, kput);
  assert.equal(mgr.stats.faces, 3);
  assert.ok(puts.some(([n]) => n.startsWith("sign|disc70x70@235")) && A.getAsset(puts.find(([n]) => n.startsWith("sign|"))[0]), "the sign's body is a kit asset");
  assert.ok(mgr.lost.has("W.999") && puts.length === 3, "a code the table does not hold is not drawn");

  const grpOf = (needle) => scene.children.find((g) => g.userData?.spotKey?.includes(needle));
  const grpA0 = grpOf("Lê Lợi");
  const grpB0 = grpOf("Nguyễn Huệ");
  const grpC0 = grpOf("P.127");
  assert.ok(grpA0 && grpB0 && grpC0, "all three sign face Groups mounted with spotKey");
  const texA0 = grpA0.children[1].material.map;
  const texB0 = grpB0.children[1].material.map;

  // Flip sort order (closer to B, then closer to A) and insert a new spot D closer than all:
  // A and B must keep exact same Group, Mesh, and Texture objects (zero array-index swap!)
  dynamicSpots.push({ model: "sign_street", x: 2, y: 0, yaw: 0, face: "Đồng Khởi", lift: 0 });
  mgr.relay(-1, 0, kput);
  mgr.relay(1, 0, kput);
  assert.strictEqual(grpOf("Lê Lợi"), grpA0, "spot A retains identical Group across sort flip + insertion");
  assert.strictEqual(grpOf("Nguyễn Huệ"), grpB0, "spot B retains identical Group across sort flip + insertion");
  assert.strictEqual(grpA0.children[1].material.map, texA0, "spot A retains identical CanvasTexture");
  assert.strictEqual(grpB0.children[1].material.map, texB0, "spot B retains identical CanvasTexture");

  // Hysteresis: spot C entered at 99 m (< 100 m); moving player to (0, -4) places C at 103 m (< 100 + 6), so it stays!
  // Moving player to (0, -9) places C at 108 m (> 106 m), so C detaches cleanly without disturbing A or B.
  mgr.relay(0, -4, kput);
  assert.ok(grpOf("P.127"), "spot C remains visible inside exit hysteresis band (103 m <= 106 m)");
  mgr.relay(0, -9, kput);
  assert.ok(!grpOf("P.127"), "spot C detaches cleanly past exit radius (108 m > 106 m)");
  assert.strictEqual(grpOf("Lê Lợi"), grpA0, "spot A still unaffected after C detaches");

  mgr.dispose();
  assert.equal(scene.children.length, 0, "signs dispose removes all face Groups");
}

// ---------------------------------------------------------------------------
// 2. systems/kit.js: BatchedMesh perObjectFrustumCulled=false & 360-deg invariance
// ---------------------------------------------------------------------------
{
  const { registered } = await import("../registry.js");
  await import("../systems/kit.js");
  const kitSys = registered("scene").find((s) => s.id === "kit");
  assert.ok(kitSys, "kit system registered");

  const scene = new Scene();
  const camera = new PerspectiveCamera(55, 16 / 9, 0.5, 1000);
  const sun = new DirectionalLight();
  const testSpots = [
    [25, 0],
    [-25, 0],
    [0, 55],
    [0, -55],
    [48, -48], // hypot = 67.88m < 70m keep-ring
    [0, -110], // > 70m: only in wide forward wedge
  ];
  const w = {
    gpu: null,
    scene,
    camera,
    renderer: { domElement: { clientHeight: 900 } },
    sun,
    SH: 40,
    bgeo: { kit: [], blocks: [] },
    poles: [],
    surface: () => 0,
    fillTanks: noop,
    clutter: { reset: noop, flush: noop },
    lodTier: "real",
    levelsOn: false,
    pl: [0, 0],
    signs: {
      relay(_x, _y, kp) {
        for (const [x, z] of testSpots) kp("sign_street", x, 0, z, 0, 1, 1, 1);
      },
    },
  };

  const hooks = kitSys.build(w);
  camera.position.set(0, 2, 6);
  camera.lookAt(0, 1, 0);
  camera.updateMatrixWorld();
  hooks.view(0, 0);

  const batches = scene.children.filter((m) => m.isBatchedMesh);
  assert.ok(batches.length >= 1, "kit created BatchedMesh");
  for (const bm of batches) {
    assert.equal(bm.perObjectFrustumCulled, false, "BatchedMesh must disable perObjectFrustumCulled");
    assert.equal(bm.frustumCulled, false, "BatchedMesh keeps frustumCulled=false");
  }

  // Test 360-degree camera orbit while player stands still at [0, 0]
  assert.equal(w.inWedge(0, 69, 69), true, "inWedge keeps behind-camera d < 70m");
  assert.equal(w.inWedge(0, -69, 69), true, "inWedge keeps ahead d < 70m");

  // Turning 4.5 deg triggers turned(); 3 deg does not
  const yaw0 = w.wedgeNow();
  assert.equal(w.turned([0, 0, yaw0 + (3 * Math.PI) / 180]), false, "3 deg < 4 deg threshold");
  assert.equal(w.turned([0, 0, yaw0 + (4.5 * Math.PI) / 180]), true, "4.5 deg > 4 deg threshold");

  const statsPerAngle = [];
  for (let deg = 0; deg < 360; deg += 45) {
    const a = (deg * Math.PI) / 180;
    camera.position.set(6 * Math.sin(a), 2, 6 * Math.cos(a));
    camera.lookAt(0, 1.5, 0);
    camera.updateMatrixWorld();
    hooks.draw();
    const visibleInstances = batches.reduce((sum, bm) => {
      let c = 0;
      for (let i = 0; i < bm.instanceCount; i++) if (bm.getVisibleAt(i)) c++;
      return sum + c;
    }, 0);
    statsPerAngle.push(visibleInstances);
    assert.ok(visibleInstances >= 5, `angle ${deg}: all 5 inner instances (<70m) stay visible (got ${visibleInstances})`);
  }
  // At 0 deg camera looks -Z (towards [0, -110]), so far instance joins (6); at 180 deg it looks +Z (far [0,-110] outside)
  assert.ok(Math.min(...statsPerAngle) >= 5, "minimum visible across 360 orbit includes every <70m instance");
  hooks.dispose();
}

// ---------------------------------------------------------------------------
// 3. systems/flora.js: player-anchored tbucket, 75m keep-ring, hook publication
// ---------------------------------------------------------------------------
{
  const { registered } = await import("../registry.js");
  await import("../systems/flora.js");
  const floraSys = registered("scene").find((s) => s.id === "flora");
  assert.ok(floraSys, "flora system registered");

  // Lightweight seeded PRNG + minimal wedge helpers mirroring kit.js
  let seed = 42;
  const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const tgs = [new BoxGeometry(1, 3, 1), new BoxGeometry(1, 3, 1), new BoxGeometry(1, 3, 1)];
  const scene = new Scene();
  const camera = new PerspectiveCamera(55, 16 / 9, 0.5, 1000);
  const fwd = new Vector3();
  const wedge = { fx: 0, fz: -1, cos: Math.cos(Math.PI * 0.45), half: Math.PI * 0.45 };
  const wedgeNow = () => {
    camera.getWorldDirection(fwd);
    const L = Math.hypot(fwd.x, fwd.z) || 1;
    wedge.fx = fwd.x / L; wedge.fz = fwd.z / L;
    return Math.atan2(wedge.fx, wedge.fz);
  };
  const turned = (at) => {
    const y = wedgeNow();
    return Math.abs(Math.atan2(Math.sin(y - at[2]), Math.cos(y - at[2]))) > (4 * Math.PI) / 180;
  };
  const inWedge = (dx, dz, d) => d < 70 || (dx * wedge.fx + dz * wedge.fz) / d >= wedge.cos;

  let readyCount = 0;
  const treeNumberUpdates = [];
  const treeAt = [
    [[12, 0], [-12, 0], [0, 68], [0, -73], [40, 40]],
    [[30, -30]],
    [],
  ];
  const w = {
    ground: () => 0,
    scene,
    camera,
    renderer: { domElement: { clientHeight: 900 } },
    disposables: [],
    tile: 200,
    treeR: rng,
    tgs,
    treeAt,
    FAR_R: 650,
    lodTier: "real",
    levelsOn: false,
    pl: [0, 0],
    wedge, wedgeNow,
    turned,
    inWedge,
    inShadow: () => false,
    onTreeTilesReady: (tiles) => { readyCount = tiles.length; },
    treeNumbers: { update: (x, y) => treeNumberUpdates.push([x, y]), dispose: noop },
  };

  const hooks = floraSys.build(w);
  assert.ok(readyCount > 0 && w.treeTiles === w.treeTiles && w.treeTiles.length === readyCount, "onTreeTilesReady and w.treeTiles published");

  const activeCounts = [];
  for (let deg = 0; deg < 360; deg += 45) {
    const a = (deg * Math.PI) / 180;
    camera.position.set(8 * Math.sin(a), 2.5, 8 * Math.cos(a));
    camera.lookAt(0, 1.5, 0);
    camera.updateMatrixWorld();
    hooks.draw();
    const totalShown = scene.children.filter((m) => m.isInstancedMesh && m.visible).reduce((s, m) => s + m.count, 0);
    activeCounts.push(totalShown);
  }
  assert.equal(new Set(activeCounts).size, 1, `all <75m trees remain identical across 360 orbit: ${JSON.stringify(activeCounts)}`);
  assert.equal(activeCounts[0], 6, "all 6 trees within 75m stay mounted at every orbit angle");
  assert.ok(treeNumberUpdates.length === 8 && treeNumberUpdates.every(([x, y]) => x === 0 && y === 0), "treeNumbers receives player anchor");
  hooks.dispose?.();
}

// ---------------------------------------------------------------------------
// 4. world/veh_lights.js: Gaussian textures (zero hard corners), class fitting
// ---------------------------------------------------------------------------
{
  const { attachVehLights, ensureVehLights, disposeVehLightsCache, getTrafficLightPoolSpec } = await import("./veh_lights.js");
  disposeVehLightsCache();
  capturedImages.length = 0;

  const cache = ensureVehLights();
  assert.strictEqual(ensureVehLights(), cache, "ensureVehLights returns shared singleton cache");
  assert.equal(capturedImages.length, 4, "poolTex1 (256), poolTex2 (256), lensTex (64), coronaTex (128)");

  // Verify every Gaussian texture falls off cleanly to 0 at its rectangle corners & edges (no hard borders!)
  for (const img of capturedImages) {
    const { data, width, height } = img;
    const cornerAlpha = data[3];
    const edgeMidTopAlpha = data[((Math.floor(width / 2)) * 4) + 3];
    const farCornerAlpha = data[((height - 1) * width + (width - 1)) * 4 + 3];
    let maxCenter = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > maxCenter) maxCenter = data[i];
    assert.equal(cornerAlpha, 0, `${width}x${height} top-left corner alpha is 0`);
    assert.equal(farCornerAlpha, 0, `${width}x${height} bottom-right corner alpha is 0`);
    assert.equal(edgeMidTopAlpha, 0, `${width}x${height} top edge alpha is 0`);
    assert.ok(maxCenter >= 150, `${width}x${height} interior peak alpha >= 150 (got ${maxCenter})`);
  }

  // Test bicycle/watercraft safely return no-op
  const bike = new Group();
  const bikeUpd = attachVehLights(bike, "bicycle", {});
  bikeUpd({ headlights: true, brake: true, turn: 1, t: 0.2 });
  assert.equal(bike.children.length, 0, "bicycle adds no motorized light rig");

  // Test all 9 powered classes fit to actual body geometry vs protrusive mirror/var meshes
  const classes = [
    ["scooter", "scooter", false],
    ["underbone", "underbone", false],
    ["bagac", "bagac", false],
    ["xichlo", "xichlo", false],
    ["sedan", "sedan", true],
    ["suv", "suv", true],
    ["bus", "bus", true],
    ["police", "police", true],
    ["ambulance", "ambulance", true],
  ];
  for (const [cls, id, dualHead] of classes) {
    const obj = new Group();
    // Main chassis [ -0.9..0.9, 0.1..1.4, -2.0..2.0 ] plus far-protruding mirror/variant at z = 2.5
    const body = new Mesh(new BoxGeometry(1.8, 1.3, 4.0), new MeshBasicMaterial());
    body.position.set(0, 0.75, 0);
    const mirror = new Mesh(new BoxGeometry(0.15, 0.15, 0.2), new MeshBasicMaterial());
    mirror.name = "mirror_var_rack";
    mirror.position.set(0, 1.2, 2.5);
    obj.add(body, mirror);

    const upd = attachVehLights(obj, id, { class: cls });
    const lightGrp = obj.children.find((c) => c.name === "_veh_lights");
    assert.ok(lightGrp, `${id}: _veh_lights group attached`);

    // Probe should hug chassis (~2.0) and ignore mirror_var_rack at 2.5
    const shaderCones = lightGrp.children.filter((c) => c.material === cache.coneMat);
    assert.equal(shaderCones.length, dualHead ? 2 : 1, `${id}: expected ${dualHead ? 2 : 1} Fresnel cone(s)`);
    assert.ok(shaderCones[0].position.z <= 2.15, `${id}: lamp sits on chassis surface, not protruding var`);

    // State toggle check
    upd({ headlights: true, brake: false, turn: 1, t: 0.1, isPlayer: true });
    assert.equal(shaderCones[0].visible, true, `${id}: headlights toggle turns cones visible`);
    upd({ headlights: false, brake: true, turn: 0, hazard: false, t: 0.1, isPlayer: false });
    assert.equal(shaderCones[0].visible, false, `${id}: headlights off hides cones`);
  }

  const trafficSpec = getTrafficLightPoolSpec(true);
  assert.strictEqual(trafficSpec.material, cache.poolMat2);
  assert.strictEqual(trafficSpec.geometry, cache.poolGeo);
  disposeVehLightsCache();
}

console.log("signs_stability ok");
