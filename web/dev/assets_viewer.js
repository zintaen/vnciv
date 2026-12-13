// 3D & 2D Studio rendering engine for web/dev/assets.html.
// Manages the interactive Three.js viewport (#view3d), live plan-oblique 2D projection (#flat),
// LOD level previews, lighting presets, character animation playback, and staged GLB comparison.
import * as THREE from "../js/vendor/three/three.module.js";
import { GLTFLoader } from "../js/vendor/three/addons/loaders/GLTFLoader.js";
import * as K from "../js/ext/game/assets.js";
import * as C from "../js/ext/game/chars.js";
import { obliqueMatrix } from "../js/ext/twofive/proj.js";

const base = new URL("../", location.href).href;
const noStoreFetch = (u, o) => fetch(u, { cache: "no-store", ...o });
K.configure({ base, fetch: noStoreFetch });
C.configure({ base, fetch: noStoreFetch });

const LIGHT_PRESETS = {
  studio: { bgLight: "#dfe4ec", bgDark: "#151f30", hemiSky: "#eef4fb", hemiGround: "#7e776a", hemiInt: 1.2, sunCol: "#fff7ec", sunInt: 2.3, lamps: 0 },
  day: { bgLight: "#cbe1f2", bgDark: "#18283c", hemiSky: "#d8ebff", hemiGround: "#87826f", hemiInt: 1.15, sunCol: "#fff4e0", sunInt: 2.5, lamps: 0 },
  sunset: { bgLight: "#ecd4bf", bgDark: "#241d29", hemiSky: "#f4bfa0", hemiGround: "#594842", hemiInt: 0.95, sunCol: "#ff9a5a", sunInt: 2.1, lamps: 0.6 },
  night: { bgLight: "#212b3c", bgDark: "#0b1322", hemiSky: "#4c6288", hemiGround: "#1e2430", hemiInt: 0.65, sunCol: "#8cb0e8", sunInt: 0.8, lamps: 1.0 },
};

const rgb = (hx) => [1, 3, 5].map((o) => parseInt(hx.slice(o, o + 2), 16) / 255);

export function createViewer() {
  const cv3 = document.createElement("canvas");
  cv3.id = "view3d";
  const cvF = document.createElement("canvas");
  cvF.id = "flat";
  cvF.width = 400;
  cvF.height = 400;

  const R = new THREE.WebGLRenderer({ canvas: cv3, antialias: true });
  R.outputColorSpace = THREE.SRGBColorSpace;
  R.shadowMap.enabled = true;
  R.setPixelRatio(Math.min(devicePixelRatio, 2));

  const RF = new THREE.WebGLRenderer({ canvas: cvF, antialias: true, alpha: true });
  RF.outputColorSpace = THREE.SRGBColorSpace;
  RF.setPixelRatio(1);
  RF.setClearColor(0, 0);

  const scene = new THREE.Scene();
  const hemi = new THREE.HemisphereLight("#eef4fb", "#7e776a", 1.2);
  const sun = new THREE.DirectionalLight("#fff7ec", 2.3);
  sun.position.set(4, 8, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  scene.add(hemi, sun, sun.target);

  const groundMat = new THREE.MeshLambertMaterial({ color: "#b6b1a4" });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), groundMat);
  ground.receiveShadow = true;
  ground.layers.set(1);
  scene.add(ground);

  const grid = new THREE.GridHelper(20, 20, "#66748a", "#9aa7ba");
  grid.position.y = 0.002;
  grid.layers.set(1);
  grid.visible = false;
  scene.add(grid);

  let boxHelper = null;
  const cam = new THREE.PerspectiveCamera(35, 1, 0.05, 5000);
  cam.layers.enable(1);
  const flatCam = new THREE.Camera();

  const orbit = { yaw: 0.7, pitch: 0.35, dist: 5, target: new THREE.Vector3(), baseDist: 5, baseTarget: new THREE.Vector3() };
  const state = {
    wireframe: false,
    showGrid: false,
    showBounds: false,
    autoRotate: false,
    light: "studio",
    bgMode: "auto", // auto | light | dark
    animPaused: false,
    animSpeed: 1,
    activeClip: "idle",
  };

  let obj = null;
  let fig = null;
  let activeMaterials = [];
  const box = new THREE.Box3();
  let flatHeadingTurn = 0;

  function place() {
    const { yaw, pitch, dist, target } = orbit;
    cam.position.set(
      target.x + dist * Math.cos(pitch) * Math.sin(yaw),
      target.y + dist * Math.sin(pitch),
      target.z + dist * Math.cos(pitch) * Math.cos(yaw),
    );
    cam.lookAt(target);
  }

  // Orbit (left drag) + Pan (Shift+drag or right-drag) + Zoom (wheel)
  let drag = null;
  cv3.addEventListener("contextmenu", (e) => e.preventDefault());
  cv3.onpointerdown = (e) => {
    drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey };
    cv3.setPointerCapture(e.pointerId);
  };
  cv3.onpointermove = (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (drag.pan) {
      const k = orbit.dist * 0.0018;
      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
      orbit.target.addScaledVector(right, -dx * k).addScaledVector(up, dy * k);
    } else {
      orbit.yaw -= dx * 0.01;
      orbit.pitch = Math.max(-0.2, Math.min(1.5, orbit.pitch + dy * 0.01));
    }
    place();
  };
  cv3.onpointerup = () => { drag = null; };
  cv3.onpointercancel = () => { drag = null; };
  cv3.onwheel = (e) => {
    e.preventDefault();
    orbit.dist = Math.max(0.05, Math.min(5000, orbit.dist * Math.exp(e.deltaY * 0.001)));
    place();
  };

  function applyEnvironment() {
    const p = LIGHT_PRESETS[state.light] || LIGHT_PRESETS.studio;
    const pageDark = document.documentElement.dataset.theme === "dark"
      || (document.documentElement.dataset.theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    const useDark = state.bgMode === "dark" || (state.bgMode === "auto" && pageDark);
    scene.background = new THREE.Color(useDark ? p.bgDark : p.bgLight);
    hemi.color.set(p.hemiSky);
    hemi.groundColor.set(p.hemiGround);
    hemi.intensity = p.hemiInt;
    sun.color.set(p.sunCol);
    sun.intensity = p.sunInt;
    K.KIT_NIGHT.uLamps.value = p.lamps;
    groundMat.color.set(state.light === "night" ? "#3b424f" : state.light === "sunset" ? "#938073" : "#b6b1a4");
  }

  function applyWireframe() {
    for (const m of activeMaterials) {
      if (m && "wireframe" in m) m.wireframe = state.wireframe;
    }
  }

  function clearCurrentObject() {
    for (const m of activeMaterials) {
      if (m && "wireframe" in m) m.wireframe = false;
    }
    activeMaterials = [];
    if (boxHelper) {
      scene.remove(boxHelper);
      boxHelper.dispose();
      boxHelper = null;
    }
    if (!obj) return;
    scene.remove(obj);
    obj.traverse?.((n) => {
      if (n.isInstancedMesh) n.dispose();
    });
    obj = null;
  }

  function disposeStaged(staged) {
    if (!staged?.scene) return;
    staged.scene.traverse?.((n) => {
      if (!n.isMesh) return;
      n.geometry?.dispose?.();
      for (const m of (Array.isArray(n.material) ? n.material : [n.material])) {
        for (const v of Object.values(m || {})) {
          if (v?.isTexture) v.dispose?.();
        }
        m?.dispose?.();
      }
    });
  }

  function collectMaterials(o) {
    const seen = new Set();
    o.traverse?.((n) => {
      if (!n.material) return;
      for (const m of (Array.isArray(n.material) ? n.material : [n.material])) {
        if (m) seen.add(m);
      }
    });
    return [...seen];
  }

  function showObject(o, turn = 0, preserveOrbit = false) {
    clearCurrentObject();
    obj = o;
    scene.add(o);
    o.traverse((n) => {
      if (n.isMesh) n.castShadow = true;
    });
    activeMaterials = collectMaterials(o);
    applyWireframe();

    o.updateMatrixWorld(true);
    box.setFromObject(o);
    if (box.isEmpty()) box.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));
    const size = box.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.y, size.z, 0.3);

    box.getCenter(orbit.baseTarget);
    orbit.baseDist = span * 2.25;
    if (!preserveOrbit) {
      orbit.target.copy(orbit.baseTarget);
      orbit.dist = orbit.baseDist;
    }

    ground.scale.set(span * 8, 1, span * 8);
    ground.position.set(orbit.baseTarget.x, 0, orbit.baseTarget.z);
    const gridScale = Math.max(0.2, Math.pow(2, Math.round(Math.log2(Math.max(1, span)))));
    grid.scale.setScalar(gridScale / 2);
    grid.position.set(orbit.baseTarget.x, 0.002, orbit.baseTarget.z);
    grid.visible = state.showGrid;

    boxHelper = new THREE.Box3Helper(box, "#f4ba17");
    boxHelper.layers.set(1);
    boxHelper.visible = state.showBounds;
    scene.add(boxHelper);

    Object.assign(sun.shadow.camera, { left: -span * 1.3, right: span * 1.3, top: span * 1.3, bottom: -span * 1.3, near: 0.1, far: span * 20 });
    sun.position.set(orbit.baseTarget.x + span * 2, span * 4, orbit.baseTarget.z + span * 3);
    sun.target.position.copy(orbit.baseTarget);
    sun.shadow.camera.updateProjectionMatrix();
    cam.far = Math.max(200, span * 60);
    cam.near = Math.max(0.01, span / 250);
    cam.updateProjectionMatrix();
    place();

    flatHeadingTurn = turn;
    updateFlatCam();
    applyEnvironment();
  }

  function updateFlatCam() {
    const rot = new THREE.Matrix4().makeRotationY(flatHeadingTurn);
    const b = box.clone().applyMatrix4(rot);
    const sz = b.getSize(new THREE.Vector3());
    const A = [1, 0, 0, -1, 0, 0];
    const W = cvF.width;
    const zc = (b.min.z + b.max.z) / 2;
    const hc = (b.min.y + b.max.y) / 2;
    const s = 0.85 * Math.min(W / Math.max(0.1, sz.x), W / Math.max(0.1, sz.z + 0.8 * sz.y));
    const M = new THREE.Matrix4().fromArray(obliqueMatrix({ x: (b.min.x + b.max.x) / 2, y: zc - 0.8 * hc, scale: s, w: W, h: W }, A, new Array(16)));
    flatCam.projectionMatrix.copy(M.multiply(rot));
    flatCam.projectionMatrixInverse.copy(flatCam.projectionMatrix).invert();
  }

  let last = performance.now();
  R.setAnimationLoop((now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!cv3.isConnected) return;
    const w = cv3.clientWidth;
    const h = cv3.clientHeight;
    if (!w || !h) return;
    if (fig) fig.update(state.animPaused ? 0 : dt * state.animSpeed);
    if (state.autoRotate && !drag) {
      orbit.yaw += dt * 0.6;
      place();
    }
    const pr = R.getPixelRatio();
    if (cv3.width !== Math.round(w * pr) || cv3.height !== Math.round(h * pr)) {
      R.setSize(w, h, false);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    }
    R.render(scene, cam);
    if (cvF.isConnected) {
      const prevBg = scene.background;
      scene.background = null;
      RF.render(scene, flatCam);
      scene.background = prevBg;
    }
  });

  async function buildCatalog3d(a, rec, { pair = 0, lod = 0, turn = 0, preserveOrbit = false, clip = null } = {}) {
    if (a.visual.chars) {
      await C.loadChars();
      await C.loadChar(a.visual.chars);
      const cMan = await C.manifest();
      const targetClip = clip || state.activeClip || "idle";
      if (cMan?.clips?.[targetClip]?.file && !C.hasClip(targetClip)) {
        await C.loadPart(cMan.clips[targetClip].file);
      }
      fig = C.character(a.visual.chars, {
        paints: rec.paints,
        skin: rec.skin,
        hair: rec.hair || undefined,
        hat: rec.hat ?? null,
      });
      fig.object.scale.setScalar(rec.scale);
      fig.play(C.hasClip(targetClip) ? targetClip : "idle", 0);
      const g = new THREE.Group();
      g.add(fig.object);
      showObject(g, turn, preserveOrbit);
      return;
    }
    fig = null;
    if (!a.visual.model) {
      showObject(new THREE.Group(), turn, preserveOrbit);
      return;
    }
    await K.lodTable();
    await K.loadPack(a.visual.pack);
    let key = a.visual.model;
    if (lod > 0) {
      K.needLevel(a.visual.model, lod);
      await K.levelDone(a.visual.model, lod);
      if (K.getAsset(`${a.visual.model}@${lod}`)) key = `${a.visual.model}@${lod}`;
    }
    const as = K.getAsset(key);
    if (!as) throw new Error(`Không tải được mẫu ${key} trong gói ${a.visual.pack}`);
    const m = new THREE.InstancedMesh(as.geometry, as.material, 1);
    m.setMatrixAt(0, new THREE.Matrix4());
    const p = (rec.life?.paints || [])[pair];
    const pa = new THREE.InstancedBufferAttribute(new Float32Array(p ? rgb(p[0]) : [1, 1, 1]), 3);
    const pb = new THREE.InstancedBufferAttribute(new Float32Array(p?.[1] ? rgb(p[1]) : [1, 1, 1]), 3);
    as.geometry.setAttribute("paintA", pa);
    as.geometry.setAttribute("paintB", pb);
    K.dress(m);
    m.frustumCulled = false;
    showObject(m, turn, preserveOrbit);
  }

  /** Parse an uploaded .glb or .glb.gz in browser and inspect raw mesh stats before transforming. */
  async function parseUploadedGlb(file) {
    let buf = await file.arrayBuffer();
    if (file.name.toLowerCase().endsWith(".gz") || new Uint8Array(buf, 0, 2)[0] === 0x1f) {
      buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    }
    if (buf.byteLength < 20) throw new Error("Tệp quá ngắn, không phải GLB hợp lệ");
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546c67) throw new Error("Thiếu header glTF (không phải tệp .glb)");
    const jsonLen = dv.getUint32(12, true);
    const jsonTxt = new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen));
    const json = JSON.parse(jsonTxt);
    const used = new Set([...(json.extensionsUsed || []), ...(json.extensionsRequired || [])]);
    if (used.has("KHR_draco_mesh_compression") || used.has("EXT_meshopt_compression")) {
      throw new Error("GLB có nén Draco/Meshopt — hãy xuất lại từ Blender ở chế độ glTF Binary thường (tắt Compression).");
    }
    const gltf = await new GLTFLoader().parseAsync(buf, "");
    gltf.scene.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(gltf.scene);
    if (rawBox.isEmpty()) throw new Error("GLB không có lưới 3D nào");
    let verts = 0;
    let tris = 0;
    let mats = 0;
    let textures = 0;
    const matSet = new Set();
    const texSet = new Set();
    gltf.scene.traverse((n) => {
      if (!n.isMesh) return;
      const pos = n.geometry?.attributes?.position;
      if (pos) verts += pos.count;
      const idx = n.geometry?.index;
      tris += idx ? Math.floor(idx.count / 3) : pos ? Math.floor(pos.count / 3) : 0;
      for (const m of (Array.isArray(n.material) ? n.material : [n.material])) {
        if (!m) continue;
        matSet.add(m);
        for (const v of Object.values(m)) if (v?.isTexture) texSet.add(v);
      }
    });
    mats = matSet.size;
    textures = texSet.size;
    const rawSize = rawBox.getSize(new THREE.Vector3());
    return {
      file,
      buf,
      scene: gltf.scene,
      rawBox,
      rawSize: [rawSize.x, rawSize.y, rawSize.z],
      rawMin: [rawBox.min.x, rawBox.min.y, rawBox.min.z],
      verts,
      tris,
      materials: mats,
      textures,
    };
  }

  function showStagedUpload(staged, opts = {}, turn = 0, preserveOrbit = true) {
    fig = null;
    const model = staged.scene;
    model.removeFromParent();
    model.updateMatrixWorld(true);
    const b0 = new THREE.Box3().setFromObject(model);
    const piv = new THREE.Vector3((b0.min.x + b0.max.x) * 0.5, b0.min.y, (b0.min.z + b0.max.z) * 0.5);
    const rawDy = b0.max.y - b0.min.y;
    const targetH = Number(opts.target_height) || 0;
    const scale = targetH > 0 ? targetH / Math.max(rawDy, 1e-4) : (Number(opts.scale) || 1);
    const rad = ((Number(opts.rotate_y) || 0) * Math.PI) / 180;

    const inner = new THREE.Group();
    inner.position.copy(piv).negate();
    inner.add(model);

    const rs = new THREE.Group();
    rs.rotation.y = rad;
    rs.scale.setScalar(scale);
    rs.add(inner);

    const wrap = new THREE.Group();
    wrap.position.copy(piv);
    wrap.add(rs);
    wrap.updateMatrixWorld(true);

    const b1 = new THREE.Box3().setFromObject(wrap);
    const shift = new THREE.Vector3(
      opts.center_xz ? -(b1.min.x + b1.max.x) * 0.5 : 0,
      opts.snap_ground ? -b1.min.y : 0,
      opts.center_xz ? -(b1.min.z + b1.max.z) * 0.5 : 0,
    );
    const root = new THREE.Group();
    root.position.copy(shift);
    root.add(wrap);
    root.updateMatrixWorld(true);

    const bFinal = new THREE.Box3().setFromObject(root);
    const sz = bFinal.getSize(new THREE.Vector3());
    showObject(root, turn, preserveOrbit);
    return {
      size: [Number(sz.x.toFixed(2)), Number(sz.y.toFixed(2)), Number(sz.z.toFixed(2))],
      min: [Number(bFinal.min.x.toFixed(3)), Number(bFinal.min.y.toFixed(3)), Number(bFinal.min.z.toFixed(3))],
    };
  }

  return {
    cv3,
    cvF,
    state,
    resetAssetCaches: () => {
      K.configure({ base, fetch: noStoreFetch });
      C.configure({ base, fetch: noStoreFetch });
    },
    disposeStaged,
    getLodLevels: (model) => (K.lodFull(model)?.lods || []).map((l) => ({ ...l })),
    resetCamera: () => {
      orbit.yaw = 0.7;
      orbit.pitch = 0.35;
      orbit.target.copy(orbit.baseTarget);
      orbit.dist = orbit.baseDist;
      place();
    },
    setOption: (key, val) => {
      state[key] = val;
      if (key === "wireframe") applyWireframe();
      if (key === "showGrid") grid.visible = !!val;
      if (key === "showBounds" && boxHelper) boxHelper.visible = !!val;
      if (key === "light" || key === "bgMode") applyEnvironment();
    },
    playClip: async (clipName) => {
      state.activeClip = clipName;
      if (!fig) return;
      const cMan = await C.manifest();
      if (cMan?.clips?.[clipName]?.file && !C.hasClip(clipName)) {
        await C.loadPart(cMan.clips[clipName].file);
      }
      fig.play(C.hasClip(clipName) ? clipName : "idle", 0.15);
    },
    refreshTheme: () => applyEnvironment(),
    buildCatalog3d,
    parseUploadedGlb,
    showStagedUpload,
  };
}
