// 3D & 2D Studio rendering engine for web/dev/assets.html.
// Manages the interactive Three.js viewport (#view3d) with AgX tone mapping, live plan-oblique 2D projection (#flat),
// 3D metric ruler overlay, side-by-side A/B scissor comparison, LOD/lighting presets, character animation, and GLB inspection.
import * as THREE from "../js/vendor/three/three.module.js";
import { GLTFLoader } from "../js/vendor/three/addons/loaders/GLTFLoader.js";
import * as K from "../js/ext/game/assets.js";
import * as C from "../js/ext/game/chars.js";
import { obliqueMatrix } from "../js/ext/twofive/proj.js";
import { THINGS, throwThing } from "../js/ext/game/world/knock.js";
import { createDebris } from "../js/ext/game/world/debris.js";
import { furOf } from "../js/ext/game/world/fur.js";

const base = new URL("../", location.href).href;
const noStoreFetch = (u, o) => fetch(u, { cache: "no-store", ...o });
K.configure({ base, fetch: noStoreFetch });
C.configure({ base, fetch: noStoreFetch });

const LIGHT_PRESETS = {
  studio: { bgLight: "#dfe4ec", bgDark: "#151f30", hemiSky: "#d8e4f5", hemiGround: "#3c3934", hemiInt: 0.48, sunCol: "#fff7ec", sunInt: 2.6, lamps: 0 },
  day: { bgLight: "#cbe1f2", bgDark: "#18283c", hemiSky: "#d8ebff", hemiGround: "#87826f", hemiInt: 0.95, sunCol: "#fff4e0", sunInt: 2.5, lamps: 0 },
  sunset: { bgLight: "#ecd4bf", bgDark: "#241d29", hemiSky: "#f4bfa0", hemiGround: "#594842", hemiInt: 0.85, sunCol: "#ff9a5a", sunInt: 2.1, lamps: 0.6 },
  night: { bgLight: "#212b3c", bgDark: "#0b1322", hemiSky: "#4c6288", hemiGround: "#1e2430", hemiInt: 0.55, sunCol: "#8cb0e8", sunInt: 0.8, lamps: 1.0 },
};

const rgb = (hx) => [1, 3, 5].map((o) => parseInt(hx.slice(o, o + 2), 16) / 255);

function setLayerRecursive(node, layer) {
  node.layers.set(layer);
  for (const ch of node.children || []) setLayerRecursive(ch, layer);
}

function makeTextSprite(text, { color = "#f8fafc", bg = "rgba(15, 23, 42, 0.84)", border = "rgba(148, 163, 184, 0.45)", worldHeight = 0.24 } = {}) {
  const cv = document.createElement("canvas");
  const ctx = cv.getContext("2d");
  const fontPx = 28;
  const padX = 16;
  const padY = 10;
  ctx.font = `600 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const textW = Math.ceil(ctx.measureText(text).width);
  cv.width = Math.max(64, textW + padX * 2);
  cv.height = fontPx + padY * 2;
  ctx.font = `600 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(1, 1, cv.width - 2, cv.height - 2, 10);
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, cv.width * 0.5, cv.height * 0.5 + 1);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(worldHeight * (cv.width / cv.height), worldHeight, 1);
  sp.renderOrder = 10;
  sp.layers.set(1);
  return sp;
}

export function createViewer() {
  const cv3 = document.createElement("canvas");
  cv3.id = "view3d";
  cv3.className = "studio-view3d";
  const cvF = document.createElement("canvas");
  cvF.id = "flat";
  cvF.className = "studio-flat-canvas";
  cvF.width = 400;
  cvF.height = 400;

  const R = new THREE.WebGLRenderer({ canvas: cv3, antialias: true });
  R.outputColorSpace = THREE.SRGBColorSpace;
  R.toneMapping = THREE.AgXToneMapping;
  R.toneMappingExposure = 1.08;
  R.shadowMap.enabled = true;
  R.setPixelRatio(Math.min(devicePixelRatio, 2));

  const RF = new THREE.WebGLRenderer({ canvas: cvF, antialias: true, alpha: true });
  RF.outputColorSpace = THREE.SRGBColorSpace;
  RF.toneMapping = THREE.NoToneMapping;
  RF.setPixelRatio(1);
  RF.setClearColor(0, 0);

  const scene = new THREE.Scene();
  const hemi = new THREE.HemisphereLight("#d8e4f5", "#3c3934", 0.48);
  const sun = new THREE.DirectionalLight("#fff7ec", 2.6);
  sun.position.set(4, 8, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.018;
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

  const rulerGroup = new THREE.Group();
  rulerGroup.layers.set(1);
  rulerGroup.visible = true;
  scene.add(rulerGroup);

  let boxHelper = null;
  let boxHelperB = null;
  const cam = new THREE.PerspectiveCamera(35, 1, 0.05, 5000);
  cam.layers.enable(1);
  const flatCam = new THREE.Camera();

  const orbit = { yaw: 0.7, pitch: 0.35, dist: 5, target: new THREE.Vector3(), baseDist: 5, baseTarget: new THREE.Vector3() };
  const state = {
    wireframe: false,
    showGrid: false,
    showBounds: false,
    showRuler: true,
    agx: true,
    autoRotate: false,
    light: "studio",
    bgMode: "auto", // auto | light | dark
    animPaused: false,
    animSpeed: 1,
    activeClip: "idle",
  };

  let obj = null;
  let objB = null;
  const shownBox = new THREE.Box3(); // the model's own, whatever else is in the picture
  let abMode = false;
  let fig = null;
  let renderTick = null;
  let studioEnvTex = null;
  let activeMaterials = [];
  const box = new THREE.Box3();
  let flatHeadingTurn = 0;

  function getStudioEnv() {
    if (studioEnvTex) return studioEnvTex;
    const pmrem = new THREE.PMREMGenerator(R);
    pmrem.compileEquirectangularShader();
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color("#0e121a");
    const hdrMat = (r, g, b) => new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(r, g, b),
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(22, 32, 20),
      new THREE.MeshBasicMaterial({ color: "#0e121a", side: THREE.BackSide }),
    );
    const horizonBand = new THREE.Mesh(
      new THREE.CylinderGeometry(18, 18, 3.2, 48, 1, true),
      new THREE.MeshBasicMaterial({ color: "#263040", side: THREE.BackSide }),
    );
    horizonBand.position.y = 0.5;
    const floorDisk = new THREE.Mesh(
      new THREE.CircleGeometry(18, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: "#1c1e24" }),
    );
    floorDisk.position.y = -3.5;
    const topStrip = new THREE.Mesh(
      new THREE.PlaneGeometry(0.65, 16).rotateX(Math.PI / 2),
      hdrMat(3.4, 3.3, 3.2),
    );
    topStrip.position.set(1.6, 9.5, 0);
    const keyPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(6.5, 1.3),
      hdrMat(2.8, 2.6, 2.3),
    );
    keyPanel.position.set(9, 5.2, 8);
    keyPanel.lookAt(0, 0, 0);
    const rimPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(7.0, 1.2),
      hdrMat(2.0, 2.4, 3.1),
    );
    rimPanel.position.set(-9, 4.2, -8);
    rimPanel.lookAt(0, 0, 0);
    const accentPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(6.0, 0.9),
      hdrMat(1.6, 1.8, 2.1),
    );
    accentPanel.position.set(-7, 1.4, 9);
    accentPanel.lookAt(0, 0, 0);
    envScene.add(skyDome, horizonBand, floorDisk, topStrip, keyPanel, rimPanel, accentPanel);
    studioEnvTex = pmrem.fromScene(envScene, 0.008).texture;
    envScene.traverse((n) => {
      n.geometry?.dispose?.();
      n.material?.dispose?.();
    });
    pmrem.dispose();
    return studioEnvTex;
  }
  scene.environment = getStudioEnv();

  const seen = new Set(); // the eighths of a turn this model was looked at from
  function place() {
    const { yaw, pitch, dist, target } = orbit;
    seen.add(((Math.floor((yaw / Math.PI) * 4) % 8) + 8) % 8);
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
      orbit.pitch = Math.max(-1.15, Math.min(1.5, orbit.pitch + dy * 0.01));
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

  function clearRuler() {
    while (rulerGroup.children.length) {
      const ch = rulerGroup.children.pop();
      rulerGroup.remove(ch);
      ch.geometry?.dispose?.();
      for (const m of (Array.isArray(ch.material) ? ch.material : [ch.material])) {
        if (!m) continue;
        m.map?.dispose?.();
        m.dispose?.();
      }
    }
  }

  function rebuildRuler(b) {
    clearRuler();
    const sz = b.getSize(new THREE.Vector3());
    const span = Math.max(sz.x, sz.y, sz.z, 0.3);
    const step = b.max.y <= 4 ? 0.5 : b.max.y <= 12 ? 1.0 : b.max.y <= 30 ? 2.0 : 5.0;
    const maxH = Math.max(2.0, Math.ceil((Math.max(b.max.y, 1.7) * 1.12) / step) * step);
    const poleX = b.max.x + Math.max(0.22, span * 0.14);
    const poleZ = (b.min.z + b.max.z) * 0.5;
    const poleW = Math.max(0.025, Math.min(0.14, span * 0.015));
    const tickW = Math.max(0.10, Math.min(0.45, span * 0.045));
    const labelH = Math.max(0.16, Math.min(1.4, span * 0.08));

    const bandSteps = Math.max(1, Math.round(maxH / step));
    const matLight = new THREE.MeshBasicMaterial({ color: "#f8fafc" });
    const matDark = new THREE.MeshBasicMaterial({ color: "#1e293b" });
    for (let i = 0; i < bandSteps; i++) {
      const y0 = i * step;
      const segH = Math.min(step, maxH - y0);
      if (segH <= 0) break;
      const band = new THREE.Mesh(new THREE.BoxGeometry(poleW, segH, poleW), i % 2 === 0 ? matDark : matLight);
      band.position.set(poleX, y0 + segH * 0.5, poleZ);
      rulerGroup.add(band);
    }

    const tickMat = new THREE.MeshBasicMaterial({ color: "#334155" });
    for (let i = 0; i <= bandSteps; i++) {
      const y = Number((i * step).toFixed(3));
      const tick = new THREE.Mesh(new THREE.BoxGeometry(tickW, Math.max(0.008, poleW * 0.35), Math.max(0.008, poleW * 0.35)), tickMat);
      tick.position.set(poleX - tickW * 0.35, y, poleZ);
      rulerGroup.add(tick);
      if (step >= 1 || i % 2 === 0 || Math.abs(y - maxH) < 0.01) {
        const lbl = Number.isInteger(y) ? `${y} m` : `${y.toFixed(1)} m`;
        const sp = makeTextSprite(lbl, { worldHeight: labelH });
        sp.position.set(poleX + labelH * 1.15, Math.max(labelH * 0.45, y), poleZ);
        rulerGroup.add(sp);
      }
    }

    if (maxH <= 12) {
      const humanY = 1.66;
      const lineLen = Math.max(0.4, (poleX - b.min.x) + tickW);
      const refMat = new THREE.MeshBasicMaterial({ color: "#f59e0b" });
      const refBar = new THREE.Mesh(new THREE.BoxGeometry(lineLen, Math.max(0.012, poleW * 0.45), Math.max(0.012, poleW * 0.45)), refMat);
      refBar.position.set((b.min.x + poleX) * 0.5, humanY, poleZ);
      rulerGroup.add(refBar);
      const refSp = makeTextSprite("1.66 m (người)", {
        color: "#fef3c7",
        bg: "rgba(180, 83, 9, 0.90)",
        border: "rgba(251, 191, 36, 0.8)",
        worldHeight: labelH * 0.92,
      });
      refSp.position.set(poleX + labelH * 2.1, humanY, poleZ);
      rulerGroup.add(refSp);
    }

    const barZ = b.max.z + Math.max(0.18, span * 0.08);
    const barW = Math.max(0.25, sz.x);
    const footMat = new THREE.MeshBasicMaterial({ color: "#0ea5e9" });
    const footBar = new THREE.Mesh(new THREE.BoxGeometry(barW, Math.max(0.012, poleW * 0.45), Math.max(0.016, poleW * 0.55)), footMat);
    footBar.position.set((b.min.x + b.max.x) * 0.5, 0.01, barZ);
    rulerGroup.add(footBar);
    const dimSp = makeTextSprite(`${sz.x.toFixed(2)} × ${sz.y.toFixed(2)} × ${sz.z.toFixed(2)} m`, {
      color: "#e0f2fe",
      bg: "rgba(12, 74, 110, 0.88)",
      border: "rgba(56, 189, 248, 0.7)",
      worldHeight: labelH * 0.95,
    });
    dimSp.position.set((b.min.x + b.max.x) * 0.5, labelH * 0.55, barZ + poleW * 2);
    rulerGroup.add(dimSp);

    setLayerRecursive(rulerGroup, 1);
    rulerGroup.visible = !!state.showRuler;
  }

  function clearCurrentObject() {
    whole(); person = null; showPins([]);
    if (street) showStreet(false);
    for (const m of activeMaterials) {
      if (m && "wireframe" in m) m.wireframe = false;
    }
    activeMaterials = [];
    if (boxHelper) {
      scene.remove(boxHelper);
      boxHelper.dispose();
      boxHelper = null;
    }
    if (boxHelperB) {
      scene.remove(boxHelperB);
      boxHelperB.dispose();
      boxHelperB = null;
    }
    if (obj) {
      scene.remove(obj);
      obj.traverse?.((n) => {
        if (n.isInstancedMesh) n.dispose();
      });
      obj = null;
    }
    if (objB) {
      scene.remove(objB);
      objB.traverse?.((n) => {
        if (n.isInstancedMesh) n.dispose();
      });
      objB = null;
    }
    abMode = false;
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
    o?.traverse?.((n) => {
      if (!n.material) return;
      for (const m of (Array.isArray(n.material) ? n.material : [n.material])) {
        if (m) seen.add(m);
      }
    });
    return [...seen];
  }

  function frameBounds(b, turn = 0, preserveOrbit = false) {
    box.copy(b);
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

    Object.assign(sun.shadow.camera, { left: -span * 1.3, right: span * 1.3, top: span * 1.3, bottom: -span * 1.3, near: 0.1, far: span * 20 });
    sun.position.set(orbit.baseTarget.x + span * 2, span * 4, orbit.baseTarget.z + span * 3);
    sun.target.position.copy(orbit.baseTarget);
    sun.shadow.camera.updateProjectionMatrix();
    cam.far = Math.max(200, span * 60);
    cam.near = Math.max(0.01, Math.min(0.04, span / 250));
    cam.updateProjectionMatrix();
    place();

    flatHeadingTurn = turn;
    updateFlatCam();
    rebuildRuler(box);
    applyEnvironment();
  }

  function showObject(o, turn = 0, preserveOrbit = false, boundsTarget = null) {
    clearCurrentObject();
    obj = o;
    scene.add(o);
    o.traverse((n) => {
      if (n.isMesh && !/_glass$/i.test(n.name) && !n.userData?.noShadow) n.castShadow = true;
    });
    activeMaterials = collectMaterials(o);
    applyWireframe();

    o.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(boundsTarget || o);
    if (b.isEmpty()) b.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));
    boxHelper = new THREE.Box3Helper(b.clone(), "#f4ba17");
    boxHelper.layers.set(1);
    boxHelper.visible = state.showBounds;
    scene.add(boxHelper);

    shownBox.copy(b);
    if (!preserveOrbit) seen.clear();
    frameBounds(b, turn, preserveOrbit);
    return b;
  }

  // --- the plain view: the model large in its picture, from its front corner, on a ground without an edge ---------------------
  const softEdge = (() => {
    const c = Object.assign(document.createElement("canvas"), { width: 256, height: 256 }), g = c.getContext("2d"), r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    r.addColorStop(0, "#fff"); r.addColorStop(0.3, "#ddd"); r.addColorStop(1, "#000"); g.fillStyle = r; g.fillRect(0, 0, 256, 256); return new THREE.CanvasTexture(c);
  })();
  function plainGround(on) { groundMat.alphaMap = on ? softEdge : null; groundMat.transparent = on; groundMat.needsUpdate = true; }
  /** Puts box b into the picture so that it takes `fill` of it, seen from yaw (its front corner; a flat thing from above). */
  function fit(b = shownBox, fill = 0.98, aspect = cv3.clientWidth / cv3.clientHeight || 1.5, yaw = 0.62) {
    if (b.isEmpty()) return;
    const s = b.getSize(new THREE.Vector3()), flat = s.y < 0.12 * Math.max(s.x, s.z);
    orbit.yaw = yaw; orbit.pitch = flat ? 0.85 : 0.2; b.getCenter(orbit.target);
    const z = new THREE.Vector3(Math.cos(orbit.pitch) * Math.sin(yaw), Math.sin(orbit.pitch), Math.cos(orbit.pitch) * Math.cos(yaw)), x = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), y = z.clone().cross(x);
    const half = Math.tan((cam.fov * Math.PI) / 360), ty = Math.min(fill, 0.94) * half, tx = fill * half * aspect, // (a box is wider than what is in it, seldom taller)
      p = new THREE.Vector3(); let d = 0.1;
    for (let i = 0; i < 8; i++) { p.set(i & 1 ? s.x : -s.x, i & 2 ? s.y : -s.y, i & 4 ? s.z : -s.z).multiplyScalar(0.5); d = Math.max(d, p.dot(z) + Math.abs(p.dot(x)) / tx, p.dot(z) + Math.abs(p.dot(y)) / ty); }
    orbit.dist = d; ground.scale.setScalar(Math.max(s.x, s.y, s.z) * 7); place();
  }
  /** The model's picture for the library: 480 x 360, light ground, whatever the page looks like → a WebP blob. */
  async function portrait() {
    if (!obj) return null;
    const was = [{ ...orbit, target: orbit.target.clone() }, R.toneMappingExposure, cam.aspect, ground.visible, grid.visible, rulerGroup.visible, pins.visible, state.light], size = R.getSize(new THREE.Vector2()), pr = R.getPixelRatio(), scale = ground.scale.x;
    state.light = "day"; applyEnvironment(); scene.background = new THREE.Color("#e9ecef"); R.toneMappingExposure = 1.35; ground.visible = grid.visible = rulerGroup.visible = pins.visible = false; if (boxHelper) boxHelper.visible = false;
    fit(shownBox, 1.06, 4 / 3); cam.aspect = 4 / 3; cam.updateProjectionMatrix(); R.setPixelRatio(1); R.setSize(960, 720, false); R.render(scene, cam);
    const c = Object.assign(document.createElement("canvas"), { width: 480, height: 360 }), g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(cv3, 0, 0, 480, 360); // (at once, while the drawing buffer still holds it)
    R.setPixelRatio(pr); R.setSize(size.x, size.y, false); const { target, ...o } = was[0]; Object.assign(orbit, o); orbit.target.copy(target); ground.scale.setScalar(scale);
    [, R.toneMappingExposure, cam.aspect, ground.visible, grid.visible, rulerGroup.visible, pins.visible, state.light] = was; applyEnvironment(); cam.updateProjectionMatrix(); place();
    return new Promise((ok) => c.toBlob(ok, "image/webp", 0.86));
  }

  // --- a stretch of street with a person on it, for the size; the ground of the picture gives way to it ---------------------
  let street = null, walker = null, streetOn = false;
  async function showStreet(on, along = false) {
    streetOn = on;
    if (street) { scene.remove(street); street.traverse((n) => { if (n.isMesh && n.userData.own) { n.geometry.dispose(); n.material.dispose(); } }); street = null; }
    ground.visible = !on;
    if (!on) { walker = null; if (obj) { frameBounds(shownBox, flatHeadingTurn); fit(); } return; }
    await C.loadChars(); await C.loadChar("man");
    if (!streetOn) return;
    const b = shownBox, g = new THREE.Group(), curb = 0.15, far = Math.max(90, (b.max.x - b.min.x) * 8, (b.max.z - b.min.z) * 8);
    const slab = (w, h, d, x, y, z, color) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.95 })); m.position.set(x, y - h / 2, z); m.receiveShadow = true; m.userData.own = true; g.add(m); };
    // along: a vehicle stands on the road, which runs with it; anything else stands on the footpath and the road runs past its front
    const edge = along ? b.max.x + 0.35 : b.max.z + 1.3, foot = along ? 0 + curb : 0, road = along ? 0 : -curb, wide = 7, deep = along ? 3 : b.max.z - b.min.z + 5;
    const put = (a0, a1, y, color, len = far * 2) => (along ? slab(a1 - a0, 0.3, len, (a0 + a1) / 2, y, 0, color) : slab(len, 0.3, a1 - a0, 0, y, (a0 + a1) / 2, color));
    if (along) { put(edge - wide, edge, road - 0.001, "#55575b"); put(edge, edge + 0.18, foot, "#b9b6ae"); put(edge + 0.18, edge + deep, foot - 0.004, "#a39c90"); }
    else { put(edge, edge + wide, road, "#55575b"); put(edge - 0.18, edge, foot - 0.001, "#b9b6ae"); put(edge - 0.18 - deep, edge - 0.18, foot - 0.002, "#a39c90"); }
    put(edge + (along ? -wide - far : wide), edge + (along ? -wide : wide + far), foot, "#9b958a"); put(edge + (along ? deep : -0.18 - deep - far), edge + (along ? deep + far : -0.18 - deep), foot - 0.006, "#9b958a"); // (the ground on both sides goes on)
    for (let k = -Math.floor(far / 6); k <= far / 6; k++) { const m = along ? [edge - wide / 2, k * 6] : [k * 6, edge + wide / 2]; slab(along ? 0.12 : 2, 0.01, along ? 2 : 0.12, m[0], road + 0.006, m[1], "#d9d7cf"); }
    walker = C.character("man", {}); walker.play("idle", 0);
    walker.object.position.set(along ? b.max.x + 0.95 : b.min.x - 0.6, foot, along ? 0 : b.max.z - Math.min(0.5, (b.max.z - b.min.z) / 2)); // (beside it, where he hides nothing from the front corner)
    walker.object.traverse((n) => { if (n.isMesh) n.castShadow = true; });
    g.add(walker.object); street = g; scene.add(g);
    const p = walker.object.position, all = b.clone().union(new THREE.Box3(new THREE.Vector3(p.x - 0.35, foot, p.z - 0.3), new THREE.Vector3(p.x + 0.35, foot + 1.72, p.z + 0.3)));
    frameBounds(all, flatHeadingTurn); fit(all);
  }

  // --- struck as in the game: the same pieces, thrown the same way (world/knock.js) -------------------------------------------
  let debris = null, mend = 0;
  function whole() { debris?.dispose(); debris = null; mend = 0; if (obj) obj.visible = true; }
  function strike(name) {
    if (!THINGS[name] || !obj?.isInstancedMesh) return;
    whole();
    const o = obj;
    debris = createDebris(scene, { ground: () => 0 });
    throwThing(debris, { name, x: 0, y: 0, z: 0, yaw: 0, g: o.geometry, mesh: (g) => {
      const m = new THREE.InstancedMesh(g, o.material, 1); m.setMatrixAt(0, new THREE.Matrix4());
      for (const k of ["paintA", "paintB"]) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3));
      K.dress(m); m.frustumCulled = false; return m;
    } }, 5, 1.5);
    o.visible = false; mend = 6;
  }
  /** The same for a model whose pieces are in a file of their own (root: that file's scene, its meshes dressed): each flies by its weight. */
  function strikeInto(root) {
    if (!obj) return;
    whole();
    debris = createDebris(scene, { ground: () => 0 }); root.updateMatrixWorld(true);
    const home = new THREE.Vector3(0, 0.4, 0), V = (...a) => new THREE.Vector3(...a);
    root.traverse((n) => {
      if (!n.isMesh) return;
      const m = new THREE.Mesh(n.geometry, n.material), i = n.parent.userData.piece || 0, light = Math.min(1, 6 / ((n.parent.userData.kg || 5) + 1)), at = n.getWorldPosition(V());
      n.matrixWorld.decompose(m.position, m.quaternion, m.scale); m.receiveShadow = true;
      debris.add({ mesh: m, own: false, home, of: home, mu: 0.6, v: V(0.7 + 1.4 * light + at.x * 3, 0.5 + 1.6 * light, at.z * (0.8 + 1.2 * light)), w: V(Math.sin(i * 5.7) * 3, Math.sin(i * 3.1) * 2, -1 - 4 * light) });
    });
    obj.visible = false; mend = 6;
  }

  // --- a spot on the model ------------------------------------------------------------------------------------------------------
  const pins = new THREE.Group(); pins.layers.set(1); scene.add(pins);
  const ray = new THREE.Raycaster();
  const rootOf = () => fig?.object || person?.object || obj?.children?.[0] || obj;
  let person = null, restHeads = null, notes = [];
  C.manifest().then((m) => { restHeads = m?.bones_rest || null; }).catch(() => {});
  /** The bone whose end moves with the spot, and what turns its frame into the model's own (metres, at rest). */
  const boneFrame = (bone) => { const q = new THREE.Matrix4().copy(rootOf().matrixWorld).invert().multiply(bone.matrixWorld), h = restHeads?.[bone.name] || [0, 0, 0]; return { q, h: new THREE.Vector3(...h) }; };
  /** What lies under the pixel (or the middle of the picture): {at: [x, y, z], part} in the model's own metres at rest, or null. */
  function pick(cx, cy) {
    if (!obj) return null;
    const r = cv3.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(cx === undefined ? 0 : ((cx - r.left) / r.width) * 2 - 1, cy === undefined ? 0 : 1 - ((cy - r.top) / r.height) * 2), cam);
    ray.layers.enableAll();
    obj.updateMatrixWorld(true);
    obj.traverse((n) => { if (n.isSkinnedMesh) { n.computeBoundingSphere(); n.boundingBox = null; } });
    const hit = ray.intersectObject(obj, true).find((h) => h.object.isMesh);
    if (!hit) return null;
    const p = hit.point.clone(), n = hit.object;
    if (n.isSkinnedMesh) {
      const si = n.geometry.attributes.skinIndex, sw = n.geometry.attributes.skinWeight; let best = 0, w = -1;
      for (let k = 0; k < 4; k++) if (sw.getComponent(hit.face.a, k) > w) { w = sw.getComponent(hit.face.a, k); best = si.getComponent(hit.face.a, k); }
      const bone = n.skeleton.bones[best], f = boneFrame(bone);
      p.applyMatrix4(new THREE.Matrix4().copy(bone.matrixWorld).invert()).add(f.h);
      return { at: p.toArray(), part: bone.name };
    }
    if (n.isInstancedMesh) { const m = new THREE.Matrix4(); n.getMatrixAt(hit.instanceId || 0, m); p.applyMatrix4(m.premultiply(n.matrixWorld).invert()); return { at: p.toArray(), part: "" }; }
    rootOf().worldToLocal(p);
    let part = ""; for (let q = n; q && q !== obj && !part; q = q.parent) part = q.userData.part || q.userData.joint || "";
    return { at: p.toArray(), part };
  }
  /** Numbered marks at the spots of notes [{at, part}]. */
  function showPins(list) {
    notes = list;
    while (pins.children.length) { const c = pins.children.pop(); c.material.map.dispose(); c.material.dispose(); }
    list.forEach((_, i) => { const m = makeTextSprite(String(i + 1), { color: "#ffffff", bg: "#b3261e", border: "#ffffff", worldHeight: 1 }); m.renderOrder = 20; pins.add(m); });
  }
  function movePins() {
    if (!pins.children.length || !obj) return;
    let bones = null; const root = rootOf(), k = new THREE.Matrix4();
    root.updateWorldMatrix(true, true);
    if (obj.isInstancedMesh) obj.getMatrixAt(0, k);
    pins.visible = obj.visible;
    pins.children.forEach((m, i) => {
      const { at, part } = notes[i], p = new THREE.Vector3(...at);
      if (!bones) { bones = new Map(); root.traverse((n) => { if (n.isBone) bones.set(n.name, n); }); }
      const bone = bones.get(part);
      if (bone) p.sub(boneFrame(bone).h).applyMatrix4(bone.matrixWorld); else p.applyMatrix4(k).applyMatrix4(root.matrixWorld);
      m.position.copy(p);
      const h = 0.035 * orbit.dist; m.scale.set(h * (m.material.map.image.width / m.material.map.image.height), h, 1);
    });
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
    const animDt = state.animPaused ? 0 : dt * state.animSpeed;
    if (fig) fig.update(animDt);
    if (renderTick) renderTick(dt, animDt);
    if (walker) walker.update(dt);
    if (debris) { debris.update(dt, 0, 0, () => true); if ((mend -= dt) <= 0) whole(); }
    movePins();
    if (state.autoRotate && !drag) {
      orbit.yaw += dt * 0.6;
      place();
    }
    const pr = R.getPixelRatio();
    if (cv3.width !== Math.round(w * pr) || cv3.height !== Math.round(h * pr)) {
      R.setSize(w, h, false);
    }

    if (abMode && obj && objB) {
      const half = Math.max(1, Math.floor(w / 2));
      const aspectHalf = half / h;
      const abZoom = aspectHalf < 1.05 ? 1.05 / Math.max(0.38, aspectHalf) : 1;
      const savedPos = cam.position.clone();
      if (abZoom > 1) {
        cam.position.copy(orbit.target).addScaledVector(savedPos.clone().sub(orbit.target), abZoom);
        cam.lookAt(orbit.target);
      }
      R.setScissorTest(true);

      cam.aspect = aspectHalf;
      cam.updateProjectionMatrix();
      obj.visible = true;
      objB.visible = false;
      if (boxHelper) boxHelper.visible = state.showBounds;
      if (boxHelperB) boxHelperB.visible = false;
      R.setViewport(0, 0, half, h);
      R.setScissor(0, 0, half, h);
      R.render(scene, cam);

      cam.aspect = Math.max(1, w - half) / h;
      cam.updateProjectionMatrix();
      obj.visible = false;
      objB.visible = true;
      if (boxHelper) boxHelper.visible = false;
      if (boxHelperB) boxHelperB.visible = state.showBounds;
      R.setViewport(half, 0, Math.max(1, w - half), h);
      R.setScissor(half, 0, Math.max(1, w - half), h);
      R.render(scene, cam);

      R.setScissorTest(false);
      R.setViewport(0, 0, w, h);
      cam.position.copy(savedPos);
      cam.lookAt(orbit.target);
      obj.visible = true;
      objB.visible = true;
      if (boxHelper) boxHelper.visible = state.showBounds;
      if (boxHelperB) boxHelperB.visible = state.showBounds;
    } else {
      R.setScissorTest(false);
      R.setViewport(0, 0, w, h);
      const targetAspect = w / h;
      if (Math.abs(cam.aspect - targetAspect) > 1e-4) {
        cam.aspect = targetAspect;
        cam.updateProjectionMatrix();
      }
      R.render(scene, cam);
    }

    if (cvF.offsetParent) {
      const prevBg = scene.background;
      const prevA = obj?.visible;
      const prevB = objB?.visible;
      if (abMode && obj && objB) {
        obj.visible = false;
        objB.visible = true;
      }
      scene.background = null;
      RF.render(scene, flatCam);
      scene.background = prevBg;
      if (abMode && obj && objB) {
        obj.visible = prevA;
        objB.visible = prevB;
      }
    }
  });

  async function buildCatalogObject(a, rec, { pair = 0, lod = 0, clip = null } = {}) {
    if (a.visual.chars) {
      await C.loadChars();
      await C.loadChar(a.visual.chars);
      const cMan = await C.manifest();
      const targetClip = clip || state.activeClip || "idle";
      if (cMan?.clips?.[targetClip]?.file && !C.hasClip(targetClip)) {
        await C.loadPart(cMan.clips[targetClip].file);
      }
      const loadedFig = C.character(a.visual.chars, {
        paints: rec.paints,
        skin: rec.skin,
        hair: rec.hair || undefined,
        hat: rec.hat ?? null,
      });
      loadedFig.object.scale.setScalar(rec.scale);
      loadedFig.play(C.hasClip(targetClip) ? targetClip : "idle", 0);
      const g = new THREE.Group();
      g.add(loadedFig.object);
      return { object: g, loadedFig };
    }
    if (!a.visual.model) {
      return { object: new THREE.Group(), loadedFig: null };
    }
    if (a.visual.rig && !lod) return boned(a.visual, rec.k || 1, clip);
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
    const copies = rec.vary ? 5 : 1, m = new THREE.InstancedMesh(as.geometry, as.material, copies); // (copies set to differ in colour: a row of them)
    const had = K.kitInfo(a.visual.model) || {}, k = (rec.k || 1) / (had.k || 1); // (assets.js laid the saved ones on as it loaded)
    if (rec.night !== had.night && !had.landmark && !a.visual.model.startsWith("lma_")) K.nightLit(as.geometry, rec.night);
    as.geometry.computeBoundingBox();
    const gap = (as.geometry.boundingBox.max.x - as.geometry.boundingBox.min.x) * 1.1 * k;
    const c = rgb(rec.tone || "#ffffff"), c0 = rgb(had.tone || "#ffffff");
    for (let q = 0; q < copies; q++) {
      m.setMatrixAt(q, new THREE.Matrix4().makeTranslation((q - (copies - 1) / 2) * gap, 0, 0).scale(new THREE.Vector3(k, k, k)));
      const own = K.varied(a.visual.model, q * 37 + 11, rec.vary) || [1, 1, 1];
      if (rec.vary || c.some((x, i) => x !== c0[i])) m.setColorAt(q, new THREE.Color(...c.map((x, i) => (x / Math.max(c0[i], 0.004)) * own[i])));
    }
    const p = (rec.life?.paints || [])[pair];
    const pa = new THREE.InstancedBufferAttribute(new Float32Array(Array(copies).fill(p ? rgb(p[0]) : [1, 1, 1]).flat()), 3);
    const pb = new THREE.InstancedBufferAttribute(new Float32Array(Array(copies).fill(p?.[1] ? rgb(p[1]) : [1, 1, 1]).flat()), 3);
    as.geometry.setAttribute("paintA", pa);
    as.geometry.setAttribute("paintB", pb);
    K.dress(m);
    m.frustumCulled = false;
    return { object: m, loadedFig: null };
  }

  /** A model with the bones of a shared skeleton (kit.json "rig"), playing that skeleton's own motion file (model-states.json, plans). */
  async function boned(visual, k, clip) {
    const load = async (f) => {
      let b = await (await noStoreFetch(new URL(`assets/game/${f}`, base))).arrayBuffer();
      if (new Uint8Array(b, 0, 2)[0] === 0x1f) b = await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
      return new GLTFLoader().parseAsync(b, "");
    };
    const m = await load(visual.rig), plans = (await (await noStoreFetch(new URL("data/game/model-states.json", base))).json()).plans;
    const u = m.scene.children[0].userData, moves = await load(u.moves ? `animals/${u.moves}.glb.gz` : plans[u.plan].file), x = moves.scene.children[0].userData, mixer = new THREE.AnimationMixer(m.scene), acts = new Map();
    for (const c of moves.animations) acts.set(c.name, mixer.clipAction(c));
    m.scene.scale.setScalar(k); const coats = []; m.scene.traverse((o) => { if (o.isSkinnedMesh) coats.push(o); }); coats.push(...coats.map(furOf).filter(Boolean)); for (const o of coats) o.frustumCulled = false;
    let now = null;
    const play = (name, fade = 0.2) => {
      const n = acts.get(name) || acts.get("idle"); if (n === now) return;
      n.reset().setLoop(x.loop.includes(name) ? THREE.LoopRepeat : THREE.LoopOnce).play(); n.clampWhenFinished = true;
      if (now) n.crossFadeFrom(now, fade); now = n;
    };
    play(clip || "idle", 0);
    const g = new THREE.Group(); g.add(m.scene); mixer.update(0);
    return { object: g, loadedFig: { object: m.scene, clips: [...acts.keys()], play, update: (dt) => mixer.update(dt) } };
  }

  async function buildCatalog3d(a, rec, { pair = 0, lod = 0, turn = 0, preserveOrbit = false, clip = null } = {}) {
    renderTick = null;
    const built = await buildCatalogObject(a, rec, { pair, lod, clip });
    fig = built.loadedFig;
    showObject(built.object, turn, preserveOrbit);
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
    const clonedDefaults = new Map();
    const fixDefaultMat = (m) => {
      if (!m || !m.isMeshStandardMaterial) return m;
      const isUnnamedDefault = !json.materials?.length || (!m.name && m.metalness === 1 && m.roughness === 1
        && !m.map && !m.metalnessMap && !m.roughnessMap && !m.normalMap);
      if (!isUnnamedDefault) return m;
      if (!clonedDefaults.has(m)) {
        const cloned = m.clone();
        cloned.metalness = 0.0;
        cloned.roughness = 0.8;
        clonedDefaults.set(m, cloned);
      }
      return clonedDefaults.get(m);
    };
    gltf.scene.traverse((n) => {
      if (!n.isMesh || !n.material) return;
      n.material = Array.isArray(n.material) ? n.material.map(fixDefaultMat) : fixDefaultMat(n.material);
    });
    gltf.scene.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(gltf.scene);
    if (rawBox.isEmpty()) throw new Error("GLB không có lưới 3D nào");
    let verts = 0;
    let tris = 0;
    let nonFiniteVerts = 0;
    let missingNormals = false;
    let missingUvsWithTex = false;
    const matSet = new Set();
    const texSet = new Set();
    const hasPbrMaps = { baseColor: false, normal: false, orm: false };
    let maxTexDim = 0;
    let minRoughness = null;

    gltf.scene.traverse((n) => {
      if (!n.isMesh) return;
      const pos = n.geometry?.attributes?.position;
      if (pos) {
        verts += pos.count;
        for (let i = 0; i < pos.count; i++) {
          if (!Number.isFinite(pos.getX(i)) || !Number.isFinite(pos.getY(i)) || !Number.isFinite(pos.getZ(i))) {
            nonFiniteVerts++;
          }
        }
      }
      if (!n.geometry?.attributes?.normal) missingNormals = true;
      const idx = n.geometry?.index;
      tris += idx ? Math.floor(idx.count / 3) : pos ? Math.floor(pos.count / 3) : 0;
      const ms = Array.isArray(n.material) ? n.material : [n.material];
      let meshHasTex = false;
      for (const m of ms) {
        if (!m) continue;
        matSet.add(m);
        if (typeof m.roughness === "number" && Number.isFinite(m.roughness)) {
          minRoughness = minRoughness === null ? m.roughness : Math.min(minRoughness, m.roughness);
        }
        if (m.map) { hasPbrMaps.baseColor = true; meshHasTex = true; }
        if (m.normalMap) { hasPbrMaps.normal = true; meshHasTex = true; }
        if (m.roughnessMap || m.metalnessMap || m.aoMap) { hasPbrMaps.orm = true; meshHasTex = true; }
        if (m.emissiveMap) meshHasTex = true;
        for (const v of Object.values(m)) {
          if (v?.isTexture) {
            texSet.add(v);
            const iw = v.image?.width || 0;
            const ih = v.image?.height || 0;
            if (Math.max(iw, ih) > maxTexDim) maxTexDim = Math.max(iw, ih);
          }
        }
      }
      if (meshHasTex && !n.geometry?.attributes?.uv) missingUvsWithTex = true;
    });

    const rawSize = rawBox.getSize(new THREE.Vector3());
    return {
      file,
      fileBytes: file.size,
      buf,
      scene: gltf.scene,
      rawBox,
      rawSize: [rawSize.x, rawSize.y, rawSize.z],
      rawMin: [rawBox.min.x, rawBox.min.y, rawBox.min.z],
      verts,
      tris,
      materials: matSet.size,
      textures: texSet.size,
      nonFiniteVerts,
      missingNormals,
      missingUvsWithTex,
      hasPbrMaps,
      maxTexDim,
      minRoughness: minRoughness !== null ? Number(minRoughness.toFixed(3)) : null,
    };
  }

  function buildStagedRoot(staged, opts = {}) {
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
    if (bFinal.isEmpty()) bFinal.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));
    const sz = bFinal.getSize(new THREE.Vector3());
    return {
      root,
      box: bFinal,
      size: [Number(sz.x.toFixed(2)), Number(sz.y.toFixed(2)), Number(sz.z.toFixed(2))],
      min: [Number(bFinal.min.x.toFixed(3)), Number(bFinal.min.y.toFixed(3)), Number(bFinal.min.z.toFixed(3))],
    };
  }

  function showStagedUpload(staged, opts = {}, turn = 0, preserveOrbit = true) {
    renderTick = null;
    fig = null;
    const { root, size, min } = buildStagedRoot(staged, opts);
    showObject(root, turn, preserveOrbit);
    return { size, min };
  }

  async function showSideBySideForCatalog(a, rec, staged, opts = {}, { pair = 0, lod = 0, turn = 0, preserveOrbit = true } = {}) {
    renderTick = null;
    const built = await buildCatalogObject(a, rec, { pair, lod });
    const stagedBuilt = buildStagedRoot(staged, opts);
    clearCurrentObject();
    fig = built.loadedFig;
    obj = built.object;
    objB = stagedBuilt.root;
    abMode = true;
    scene.add(obj, objB);
    for (const rootObj of [obj, objB]) {
      rootObj.traverse((n) => {
        if (n.isMesh) n.castShadow = true;
      });
    }
    activeMaterials = [...collectMaterials(obj), ...collectMaterials(objB)];
    applyWireframe();

    obj.updateMatrixWorld(true);
    objB.updateMatrixWorld(true);
    const boxA = new THREE.Box3().setFromObject(obj);
    if (boxA.isEmpty()) boxA.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));
    const boxB = stagedBuilt.box;
    boxHelper = new THREE.Box3Helper(boxA.clone(), "#f4ba17");
    boxHelper.layers.set(1);
    boxHelper.visible = state.showBounds;
    boxHelperB = new THREE.Box3Helper(boxB.clone(), "#22c55e");
    boxHelperB.layers.set(1);
    boxHelperB.visible = state.showBounds;
    scene.add(boxHelper, boxHelperB);

    const unionBox = boxA.clone().union(boxB);
    frameBounds(unionBox, turn, preserveOrbit);
    return { size: stagedBuilt.size, min: stagedBuilt.min };
  }

  cv3.tabIndex = 0;
  cv3.setAttribute("role", "img");
  cv3.onkeydown = (e) => {
    const d = { ArrowLeft: [0.2, 0], ArrowRight: [-0.2, 0], ArrowUp: [0, 0.12], ArrowDown: [0, -0.12] }[e.key];
    if (d) { orbit.yaw += d[0]; orbit.pitch = Math.max(-1.15, Math.min(1.5, orbit.pitch + d[1])); }
    else if (e.key === "+" || e.key === "=" || e.key === "-") orbit.dist *= e.key === "-" ? 1.15 : 1 / 1.15;
    else return;
    e.preventDefault(); place();
  };

  const api = {
    cv3,
    cvF,
    state,
    stage: null, // where the plain view keeps the picture; without it, where the workspace asks for it
    mount: (host) => (api.stage || host)?.append(cv3),
    fit, portrait, plainGround, showStreet, strike, strikeInto, pick, showPins,
    strikes: (name) => !!THINGS[name] && !THINGS[name].bike,
    turned: () => seen.size,
    setPerson: (f) => { person = f; },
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
      if (key === "showRuler") rulerGroup.visible = !!val;
      if (key === "showBounds") {
        if (boxHelper) boxHelper.visible = !!val;
        if (boxHelperB) boxHelperB.visible = !!val;
      }
      if (key === "agx") {
        R.toneMapping = val ? THREE.AgXToneMapping : THREE.NoToneMapping;
        R.toneMappingExposure = 1.0;
        applyEnvironment();
      }
      if (key === "light" || key === "bgMode") applyEnvironment();
    },
    playClip: async (clipName) => {
      state.activeClip = clipName;
      if (!fig) return;
      if (fig.clips) return fig.play(clipName);
      const cMan = await C.manifest();
      if (cMan?.clips?.[clipName]?.file && !C.hasClip(clipName)) {
        await C.loadPart(cMan.clips[clipName].file);
      }
      fig.play(C.hasClip(clipName) ? clipName : "idle", 0.15);
    },
    refreshTheme: () => applyEnvironment(),
    getStudioEnv,
    clips: () => fig?.clips || [], // (names of the motions a boned model can play)
    showExternalObject: (o, { turn = 0, preserveOrbit = false, boundsTarget = null } = {}) => {
      fig = null;
      return showObject(o, turn, preserveOrbit, boundsTarget);
    },
    setCameraPose: (eye, target) => {
      orbit.target.set(target.x, target.y, target.z);
      const dx = eye.x - target.x;
      const dy = eye.y - target.y;
      const dz = eye.z - target.z;
      orbit.dist = Math.max(0.05, Math.hypot(dx, dy, dz));
      orbit.pitch = Math.max(-1.45, Math.min(1.5, Math.asin(Math.max(-0.999, Math.min(0.999, dy / orbit.dist)))));
      orbit.yaw = Math.atan2(dx, dz);
      place();
    },
    setRenderTick: (fn) => { renderTick = typeof fn === "function" ? fn : null; },
    refreshMaterials: () => {
      activeMaterials = obj ? [...collectMaterials(obj), ...(objB ? collectMaterials(objB) : [])] : [];
      applyWireframe();
    },
    buildCatalog3d,
    parseUploadedGlb,
    showStagedUpload,
    showSideBySideForCatalog,
  };
  return api;
}
