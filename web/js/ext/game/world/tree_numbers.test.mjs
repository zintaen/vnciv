// Unit tests for world/tree_numbers.js (numbered Vietnamese urban street trees: white-lime base collars + ID plates).
import assert from "node:assert/strict";
import { InstancedMesh, Matrix4, BufferGeometry, Quaternion, Scene, ShaderLib, ShaderChunk, Vector3 } from "../../../vendor/three/three.module.js";
import { createSpace } from "../../../core/space.js";
import { createTreeNumbers, extractStreetTrees, treePlateId, trunkMetrics, TREE_NUM_RANGE } from "./tree_numbers.js";

// 1. Deterministic plate ID & bounds 0..255
{
  const a = treePlateId(12.34, -45.67);
  const b = treePlateId(12.34, -45.67);
  assert.equal(a, b, "treePlateId is deterministic");
  assert.ok(Number.isInteger(a) && a >= 0 && a < 256, `treePlateId in 0..255 (got ${a})`);
}

// 2. Trunk radius table (kit vs procedural fallback)
{
  const proc = trunkMetrics("tree_bang", 0, false);
  const kit = trunkMetrics("tree_bang", 0, true);
  assert.ok(proc[1] > 0 && kit[1] > proc[1], "kit tree_bang trunk thicker than procedural fallback");
}

// 3. Extract street-side trees with road-facing yaw + fallback to k===0 without road space
{
  const g = new BufferGeometry();
  const far0 = new InstancedMesh(g, null, 3);
  const far1 = new InstancedMesh(g, null, 2);
  const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(), UP = new Vector3(0, 1, 0);
  // k=0: tree 0 at (0, -7.6) near E-W road (hw=6 -> d-hw=1.6m), tree 1 at (10, -7.6), tree 2 at (0, -50) far park
  [[0, 0, -7.6], [1, 10, -7.6], [2, 0, -50]].forEach(([i, x, y]) => {
    m.compose(p.set(x, 0, -y), q.setFromAxisAngle(UP, i), s.set(1, 1, 1));
    far0.setMatrixAt(i, m);
  });
  // k=1: tree 0 at (20, -7.6) road-adjacent sao, tree 1 at (20, -50) deep park sao (should be excluded)
  [[0, 20, -7.6], [1, 20, -50]].forEach(([i, x, y]) => {
    m.compose(p.set(x, 0, -y), q.setFromAxisAngle(UP, 0), s.set(1.05, 1.05, 1.05));
    far1.setMatrixAt(i, m);
  });
  const tiles = [{ far: far0, k: 0, model: "tree_bang" }, { far: far1, k: 1, model: "tree_sao" }];

  const sp = createSpace({ buildings: [], water: [], rivers: [], land: [] }, { roads: [[2, -100, 0, 100, 0]] });
  const withRoad = extractStreetTrees({ sp, surface: () => 0.14 }, tiles);
  // Includes all 3 k===0 plus the road-adjacent k===1 tree, excluding deep park k===1
  assert.equal(withRoad.length, 4, "extracts road-adjacent trees across species and k===0 trees");
  // Tree at (0, -7.6) faces north (0, +1) toward road at y=0 -> yawFace = atan2(0, -1) = pi (facing north in three.js -z)
  const t0 = withRoad.find((t) => Math.abs(t.x) < 0.01 && Math.abs(t.y - (-7.6)) < 0.01);
  assert.ok(Math.abs(Math.abs(t0.yawFace) - Math.PI) < 1e-4, `south-side plaque faces north toward street (got ${t0.yawFace})`);

  const noRoad = extractStreetTrees({}, tiles);
  assert.equal(noRoad.length, 3, "without w.sp, extracts k===0 street trees");
  g.dispose();
}

// 4. createTreeNumbers lifecycle, range throttling (~72m), sgR atlas rect, and clean dispose
{
  const prevDoc = globalThis.document;
  const noop = () => {};
  const grad = { addColorStop: noop };
  const ctx = {
    fillStyle: "", strokeStyle: "", lineWidth: 0, font: "", textAlign: "", textBaseline: "",
    globalCompositeOperation: "source-over",
    createLinearGradient: () => grad, fillRect: noop, strokeRect: noop, fillText: noop,
  };
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try {
    const scene = new Scene(), disposables = [];
    const g = new BufferGeometry();
    const far0 = new InstancedMesh(g, null, 2);
    const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(), UP = new Vector3(0, 1, 0);
    m.compose(p.set(5, 0, -8), q.setFromAxisAngle(UP, 0), s.set(1, 1, 1));
    far0.setMatrixAt(0, m);
    m.compose(p.set(200, 0, -200), q.setFromAxisAngle(UP, 0), s.set(1, 1, 1));
    far0.setMatrixAt(1, m);

    const tn = createTreeNumbers({ scene, ground: () => 0, disposables }, [{ far: far0, k: 0 }]);
    assert.equal(tn.count, 2);
    const collars = scene.getObjectByName("tree_lime_collars");
    const plaques = scene.getObjectByName("tree_id_plaques");
    assert.ok(collars && plaques, "adds collar & plaque InstancedMeshes to scene");
    assert.ok(plaques.geometry.getAttribute("sgR") && plaques.geometry.getAttribute("aFace"), "WebGPU sign atlas attributes present");
    assert.ok(collars.geometry.getAttribute("wind") && plaques.geometry.getAttribute("wind"), "zero-sway wind attributes present for sightline dissolve");
    assert.ok(collars.material.userData.gm?.holed && collars.material.userData.gm?.wind, "collars carry holed + wind contract");
    assert.equal(plaques.material.userData.gm?.sign, true, "plaques match gpu.js sign shader contract");
    assert.ok(plaques.material.userData.gm?.holed && plaques.material.userData.gm?.wind, "plaques carry holed + wind contract");
    assert.notEqual(collars.material.customProgramCacheKey(), plaques.material.customProgramCacheKey(), "distinct program cache keys");

    // WebGL ShaderLib expansion verifies holed + windPatch + sign atlas without missing declarations
    const expand = (s) => {
      for (let i = 0; i < 6 && s.includes("#include <"); i++) s = s.replace(/#include <([a-zA-Z0-9_]+)>/g, (_, k) => ShaderChunk[k] || "");
      return s;
    };
    for (const [lbl, mat] of [["collar", collars.material], ["plaque", plaques.material]]) {
      const sh = { uniforms: {}, defines: { USE_MAP: "", USE_COLOR: "", USE_INSTANCING: "" }, vertexShader: ShaderLib.lambert.vertexShader, fragmentShader: ShaderLib.lambert.fragmentShader };
      mat.onBeforeCompile(sh, {});
      const vs = expand(sh.vertexShader), fs = expand(sh.fragmentShader);
      assert.ok(vs.includes("varying float vPlant;") && fs.includes("vPlant > 0.5"), `${lbl}: WebGL sightline dissolve active`);
      assert.ok(fs.includes("uniform vec3 uEye;") && fs.includes("uniform float uHole;"), `${lbl}: holed uniforms injected`);
      assert.ok(!fs.includes("#include <"), `${lbl}: all fragment shader chunks resolved`);
    }

    tn.update(0, 0);
    assert.equal(tn.stats.active, 1, `only tree within ${TREE_NUM_RANGE}m is active`);
    assert.equal(collars.count, 1);
    assert.equal(plaques.count, 1);
    assert.ok(collars.boundingSphere && plaques.boundingSphere, "computes bounding spheres");

    const sg = plaques.geometry.getAttribute("sgR").array;
    assert.ok(sg[0] >= 0 && sg[0] < 1 && sg[1] >= 0 && sg[1] < 1 && sg[2] > 0 && sg[3] > 0, "valid atlas UV rect");

    // Plaque position is offset outward from trunk at ~1.45m height
    const pm = new Matrix4();
    plaques.getMatrixAt(0, pm);
    const py = pm.elements[13];
    assert.ok(py >= 1.35 && py <= 1.55, `plaque height ~1.45m (got ${py})`);

    // Throttling: tiny <4m player step skips rebuild
    const v0 = collars.instanceMatrix.version;
    tn.update(1, 1);
    assert.equal(collars.instanceMatrix.version, v0, "update throttled within 4m");
    // Moving near the second tree switches active instance
    tn.update(200, 200);
    assert.equal(tn.stats.active, 1);
    const pm2 = new Matrix4();
    plaques.getMatrixAt(0, pm2);
    assert.ok(Math.abs(pm2.elements[12] - 200) < 1, "active tree switches to nearby tree");

    tn.dispose();
    assert.equal(scene.children.length, 0, "dispose removes meshes from scene");
    g.dispose();
  } finally {
    globalThis.document = prevDoc;
  }
}

// 5. Minimal canvas context stubs (missing createLinearGradient / fillText) fall back cleanly
{
  const prevDoc = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({}) }) };
  try {
    const scene = new Scene(), g = new BufferGeometry();
    const far0 = new InstancedMesh(g, null, 1);
    far0.setMatrixAt(0, new Matrix4());
    const tn = createTreeNumbers({ scene, ground: () => 0 }, [{ far: far0, k: 0 }]);
    assert.equal(tn.count, 1, "handles sparse test canvas stubs without throwing");
    tn.dispose(); g.dispose();
  } finally {
    globalThis.document = prevDoc;
  }
}

console.log("tree_numbers tests passed");
