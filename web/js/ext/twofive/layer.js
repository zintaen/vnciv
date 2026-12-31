// The 2.5D entity layer's renderer (three.js, loaded only when the map first shows something with a model;
// ext/twofive/index.js). The role-play's own glTF models (the kit's LOD files, assets.js) drawn with a fixed
// plan-oblique orthographic camera (proj.js) into an offscreen WebGL canvas, which the motion item copies into the map
// under its labels. World units are map units (X = map x, Z = map y, Y up), so every layer's figures, wherever on the
// map, share one pass. Sun and sky by the hour, soft shadows cast on the map through a shadow-only ground plane, lit
// landmarks at night.
import {
  WebGLRenderer, Scene, Camera, DirectionalLight, HemisphereLight, InstancedMesh, InstancedBufferAttribute, Matrix4,
  Quaternion, Vector3, Euler, Mesh, PlaneGeometry, ShadowMaterial, PCFShadowMap, Color, MeshLambertMaterial,
} from "../../vendor/three/three.module.js";
import { manifest, lodTable, needLevel, getAsset, onLevels, kitPlaces, lodFull, kitInfo, levelsOf, kitPatch } from "../game/assets.js";
import { setKtxRenderer } from "../game/world/ktx2.js";
import { reflectance } from "../../core/util.js";
import { obliqueMatrix, groundView, sunDir } from "./proj.js";
import { NIGHT_A } from "../daynight/sun.js";

export const A_MAP = [1, 0, 0, -1, 0, 0]; // (proj.js's local frame = map units, y north = −map y)
const UP = new Vector3(0, 1, 0), tmpE = new Euler(0, 0, 0, "YXZ"), tmpM = new Matrix4(), tmpQ = new Quaternion(), tmpP = new Vector3(), tmpS = new Vector3();
const NIGHT_KEY = new Color(0.62, 0.7, 0.95), FLOOD = 0xffd9a0, DAY_LIGHT = 1.8 + 0.95, // (a high sun's key + sky light, below)
  HEMI_LUMA = 0.798, UP_LIGHT = 2.36; // (the sky light's own colour, 0xdfe8f2; what a matte surface facing up gets of both at 10:00)
const hexCache = new Map();
const rgb = (h) => { let c = hexCache.get(h); if (!c) hexCache.set(h, (c = reflectance(h))); return c; };

/** → {canvas, renderer, level(name), need(name, level), info(name), begin(cam, o), put(…), end(), dispose()}.
 *  Throws when the browser gives no WebGL (the caller then keeps the stickers). */
export function createLayer({ shadows = true, strong = false } = {}) {
  const canvas = document.createElement("canvas");
  canvas.dataset.composite = "1"; // (web/dev/sweep.js: not a sprite sheet)
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true, powerPreference: strong ? "high-performance" : "low-power" }); // (strong: the role-play is built in it too, lend())
  if (strong) setKtxRenderer(renderer); // (its pictures are the street's own: one copy, in the format the street asks for)
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene(), camera = new Camera();
  const sun = new DirectionalLight(0xffffff, 2.4), hemi = new HemisphereLight(0xdfe8f2, 0x8c8270, 1.1);
  sun.castShadow = shadows;
  sun.shadow.mapSize.set(2048, 2048);
  scene.add(sun, sun.target, hemi);
  const catcher = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new ShadowMaterial({ color: 0x1d2433, opacity: 0.3, depthWrite: false }));
  catcher.receiveShadow = true; catcher.frustumCulled = false; catcher.renderOrder = -1;
  scene.add(catcher);
  // The map's shade takes the same share of every colour as the screen shows it; light dimmed by a power takes more of a dark one (the
  // screen's curve is straight near black): a dark model keeps its share too. uKeep: what the map keeps of its brightness at this hour.
  const uKeep = { value: 1 };
  const keepShare = (sh) => {
    sh.uniforms.uKeep = uKeep;
    sh.fragmentShader = sh.fragmentShader.replace("void main() {", "uniform float uKeep;\nvoid main() {").replace("#include <opaque_fragment>", `if (uKeep < 0.999) {
  vec3 c = max(outgoingLight - totalEmissiveRadiance, 0.0) / pow(uKeep, 2.2); c = uKeep * mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  outgoingLight = max(outgoingLight, totalEmissiveRadiance + mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)));
}
#include <opaque_fragment>`);
  };
  // lit landmarks at night (kit.json "night": flood / windows): the same model, its material glowing warm
  const litMat = new MeshLambertMaterial({ vertexColors: true, emissive: FLOOD, emissiveIntensity: 0 });
  // floodlights stand on the ground: a wall is lit in its own colours, less the higher up, a roof hardly; and some of its
  // windows are lit (illustrative: by the wall's own metres, no window in the data)
  const flood = (sh, col) => {
    kitPatch(sh); keepShare(sh);
    sh.vertexShader = sh.vertexShader.replace("void main() {", "varying vec3 vFl;\nvoid main() {\nvFl = vec3(position.y, normal.y, dot(position.xz, vec2(-normal.z, normal.x)));");
    sh.fragmentShader = sh.fragmentShader.replace("void main() {", "varying vec3 vFl;\nvoid main() {").replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
{ float wall = 1.0 - smoothstep(0.25, 0.7, abs(vFl.y)), e = totalEmissiveRadiance.r; vec2 c = vec2(vFl.z / 2.6, vFl.x / 3.5), f = fract(c); float r = fract(sin(dot(floor(c), vec2(12.99, 78.23))) * 43758.5);
  float win = wall * step(0.28, f.x) * step(f.x, 0.72) * step(0.3, f.y) * step(f.y, 0.78) * step(r, 0.36) * step(1.0, vFl.x);
  totalEmissiveRadiance *= ${col} * 2.2 * (0.06 + wall * (0.14 + 0.8 * exp(-max(vFl.x, 0.0) / 9.0)));
  totalEmissiveRadiance += win * e * 1.5 * (r < 0.18 ? vec3(1.0, 0.76, 0.46) : r < 0.28 ? vec3(1.0, 0.93, 0.8) : vec3(0.76, 0.88, 1.0)); }`);
  };
  litMat.onBeforeCompile = (sh) => flood(sh, "vColor.rgb");
  litMat.customProgramCacheKey = () => "kit-lit";
  const litCache = new WeakMap(), litMats = [];
  function litOf(mat) {
    if (Array.isArray(mat)) return mat.map(litOf);
    if (!mat || (!mat.map && !mat.normalMap && !mat.alphaTest && !mat.side)) return litMat;
    let out = litCache.get(mat);
    if (out) return out;
    out = new MeshLambertMaterial({
      vertexColors: true, emissive: FLOOD, emissiveIntensity: litMat.emissiveIntensity,
      map: mat.map || null, normalMap: mat.normalMap || null, alphaTest: mat.alphaTest || 0, side: mat.side || 0,
    });
    if (mat.color) out.color.copy(mat.color);
    if (mat.normalScale) out.normalScale.copy(mat.normalScale);
    out.onBeforeCompile = (sh) => flood(sh, "diffuseColor.rgb");
    out.customProgramCacheKey = () => `kit-lit${mat.alphaTest ? "|a" : ""}${mat.map ? "|m" : ""}`;
    litCache.set(mat, out); litMats.push(out);
    return out;
  }

  // a sheet's gloss and metal (tools/compose/fleet.py, the trim atlases) left out: those live on the sun alone, and at
  // dusk the figures and the steel carts sank below the map's own shade (begin()'s sky light counts on matte ones)
  const matteCache = new WeakMap();
  function matteOf(mat) {
    if (Array.isArray(mat)) return mat.map(matteOf);
    if (!mat) return mat;
    let out = matteCache.get(mat);
    if (out) return out;
    out = new MeshLambertMaterial({ vertexColors: mat.vertexColors, color: mat.color, map: mat.map, alphaTest: mat.alphaTest, side: mat.side, transparent: mat.transparent, opacity: mat.opacity });
    out.onBeforeCompile = (sh, gl) => { mat.onBeforeCompile(sh, gl); keepShare(sh); };
    out.customProgramCacheKey = () => `${mat.customProgramCacheKey()}|matte`;
    matteCache.set(mat, out);
    return out;
  }

  const tmpA = new Matrix4(), tmpB = new Matrix4();
  /** One more of a pool, at tmpM. */
  function lay(p, paints) {
    if (p.n >= p.cap) grow(p, p.cap * 2);
    p.mesh.setMatrixAt(p.n, tmpM);
    if (paints) { const a = rgb(paints[0]), b = rgb(paints[1]); p.A.setXYZ(p.n, a[0], a[1], a[2]); p.B.setXYZ(p.n, b[0], b[1], b[2]); }
    else { p.A.setXYZ(p.n, 1, 1, 1); p.B.setXYZ(p.n, 1, 1, 1); }
    p.n++; drawn++;
  }
  const pools = new Map(); // "asset@level[|lit]" → {mesh, cap, n, A, B}
  let landed = 0;
  const offLevels = onLevels(() => { landed++; });
  const ready = Promise.all([manifest(), lodTable()]);
  let tableIn = false;
  ready.then(() => { tableIn = true; });
  function pool(key, name, lit) {
    let p = pools.get(key);
    if (p) return p;
    const a = getAsset(name);
    if (!a) return null;
    p = { a, mat: lit ? litOf(a.material) : matteOf(a.material), mesh: null, cap: 0, n: 0, A: null, B: null, top: tops.has(name.split("@")[0]) };
    grow(p, 32);
    pools.set(key, p);
    return p;
  }
  function grow(p, cap) {
    const old = p.mesh;
    const g = p.a.geometry;
    const A = new InstancedBufferAttribute(new Float32Array(cap * 3), 3), B = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    if (p.A) { A.array.set(p.A.array.subarray(0, p.n * 3)); B.array.set(p.B.array.subarray(0, p.n * 3)); }
    p.A = A; p.B = B;
    g.setAttribute("paintA", A); g.setAttribute("paintB", B);
    p.mesh = new InstancedMesh(g, p.mat, cap);
    p.mesh.castShadow = shadows; p.mesh.frustumCulled = false; p.mesh.count = 0;
    if (old) { for (let i = 0; i < p.n; i++) { old.getMatrixAt(i, tmpM); p.mesh.setMatrixAt(i, tmpM); } scene.remove(old); old.dispose(); }
    scene.add(p.mesh);
    p.cap = cap;
  }
  // lend(): the role-play's session built in this context while the map still draws (seam.js). The renderer's settings (tone,
  // shadows, clear colour) are the session's between the map's frames and this layer's within one (own(): back when the
  // frame's task ends); the canvas keeps the map's size until the session surfaces.
  const settings = () => { const r = renderer, s = r.shadowMap; return [r.toneMapping, r.toneMappingExposure, r.outputColorSpace, r.autoClear, s.enabled, s.type, s.autoUpdate, s.needsUpdate, r.getClearColor(new Color()), r.getClearAlpha(), r.getRenderTarget()]; };
  const set = (v) => { const r = renderer, s = r.shadowMap; [r.toneMapping, r.toneMappingExposure, r.outputColorSpace, r.autoClear, s.enabled, s.type, s.autoUpdate, s.needsUpdate] = v; r.setClearColor(v[8], v[9]); r.setRenderTarget(v[10]); }; // (its picture under way stays bound between frames: the map drew into it, and the canvas showed the street)
  const setSize = renderer.setSize.bind(renderer), setPixelRatio = renderer.setPixelRatio.bind(renderer);
  let mine = null, lent = null, swapped = false;
  function own() {
    const ours = mine || lent; if (!ours || swapped) return; // (lent: the session has the canvas, and the map's shaders are made meanwhile: atlas25d come)
    const theirs = settings(); swapped = true; set(ours);
    queueMicrotask(() => { swapped = false; if (mine || lent) set(theirs); });
  }
  const W = { w: 0, h: 0, dpr: 0 }, M = new Array(16);
  let drawn = 0, keep = 0;
  const tops = new Set(); // (assets drawn over the world's depth: the landmarks stand where the world has their footprint too)
  return {
    canvas, renderer, ready, own,
    /** → {surface(), sink()}: the canvas and the renderer are the session's alone from then on, until it sinks or this layer is disposed. */
    lend() {
      mine = settings();
      renderer.setSize = renderer.setPixelRatio = () => {};
      return {
        surface() { lent = mine; mine = null; renderer.setSize = setSize; renderer.setPixelRatio = setPixelRatio; },
        sink() { mine = lent; W.w = 0; renderer.setSize = renderer.setPixelRatio = () => {}; }, // (under the map again: its next frame takes its own size)
      };
    },
    get landed() { return landed; },
    get tableIn() { return tableIn; },
    kitPlaces,
    /** kit.json's entry of an asset (size, night…), loaded or not. */
    info: kitInfo,
    /** An asset's bounding radius (lod.json, m), or 0 before lod.json is in. */
    radius: (name) => lodFull(name)?.radius || 0,
    /** The coarsest level an asset has (lod.json): a map figure is a few px. */
    coarsest: (name) => Math.max(...levelsOf(name)),
    /** Is `name`'s level in (assets.js needLevel starts the one file holding it)? Level 0 = its pack. */
    need: (name, level) => needLevel(name, level),
    /** A new frame: camera from the 2D view, light by the hour. o: {w, h, dpr, sun: [elev°, az°], night 0..1, tall (map
     *  units: what may rise into view from below the screen), noShadow}. */
    begin(cam, o) {
      own();
      if (W.w !== o.w || W.h !== o.h || W.dpr !== o.dpr) { setPixelRatio(o.dpr); setSize(o.w, o.h, false); W.w = o.w; W.h = o.h; W.dpr = o.dpr; }
      const c = { x: cam.x, y: cam.y, scale: cam.scale, w: o.w, h: o.h };
      obliqueMatrix(c, A_MAP, M);
      camera.projectionMatrix.fromArray(M); camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      // the sun's direction and colour at this hour; at night a dim bluish key, no shadows, the lit landmarks glow
      // (this layer draws above the map's night shade: it darkens itself)
      const [elev, az] = o.sun, d = sunDir(elev, az), day = Math.max(0, Math.min(1, (elev + 4) / 10)), low = Math.max(0, Math.min(1, 1 - elev / 25));
      sun.color.setRGB(1, 1 - 0.22 * low * day, 1 - 0.45 * low * day).lerp(NIGHT_KEY, 1 - day);
      // (the models are never darker than the map under them: key + sky light at least the day's, shaded as ext/daynight
      // shades the map at this hour (NIGHT_A of the night colour; ^2.2: linear light). Below it, at dusk and night, people,
      // trucks and boxy vehicles read as near-black silhouettes on the map, loop 2D; the sky light makes up the rest)
      const dark = 1 - 0.72 * (o.night || 0);
      sun.intensity = (0.45 + 1.35 * day) * dark;
      const sunLuma = 0.2126 * sun.color.r + 0.7152 * sun.color.g + 0.0722 * sun.color.b;
      const shade = (uKeep.value = 1 - NIGHT_A * (o.night || 0)) ** 2.2, up = (UP_LIGHT * shade - sun.intensity * sunLuma * Math.max(0, d[1])) / HEMI_LUMA;
      hemi.intensity = Math.max((0.7 + 0.25 * day) * dark, DAY_LIGHT * shade - sun.intensity * sunLuma * (0.65 + 0.35 * d[1]));
      // (what faces up, roofs, hats and bonnets, gets next to nothing of a sun at the horizon: the sky light makes up for it too, eased in with the dusk)
      hemi.intensity += Math.max(0, up - hemi.intensity) * Math.min(1, (o.night || 0) / 0.2);
      const em = 0.5 * (o.night || 0); // (a flood light lifts the facade's own colours, warm; not a flat glow)
      litMat.emissiveIntensity = em; for (const m of litMats) m.emissiveIntensity = em;
      const g = groundView(c, A_MAP, o.tall || 0, 2 / cam.scale);
      const cx = (g[0] + g[2]) / 2, cz = -(g[1] + g[3]) / 2, hw = (g[2] - g[0]) / 2, hh = (g[3] - g[1]) / 2, R = Math.hypot(hw, hh);
      sun.position.set(cx + d[0] * 4 * R, d[1] * 4 * R, cz + d[2] * 4 * R); sun.target.position.set(cx, 0, cz);
      sun.castShadow = shadows && day > 0.3 && !o.noShadow;
      const sc = sun.shadow.camera; sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R; sc.near = R * 0.5; sc.far = R * 8; sc.updateProjectionMatrix();
      sun.shadow.bias = -0.0005; sun.shadow.normalBias = (2 * R) / sun.shadow.mapSize.x;
      catcher.visible = sun.castShadow;
      catcher.position.set(cx, 0, cz); catcher.scale.set(2 * hw, 1, 2 * hh);
      for (const p of pools.values()) p.n = 0;
      drawn = 0; keep = 0;
    },
    /** One instance of asset `name` (its level `lv`; 0 = the pack) at map (x, y), yaw (rad, three's: 0 faces the
     *  viewer), uniform scale (map units per model metre); paints [hexA, hexB] for the kit's tinted parts; lit = a
     *  lit landmark at night; lift (model m), pitch, roll (rad): models.js cueOf, a figure's gait or sway; adds: what a vehicle
     *  carries (street/fleet.js addsOf). → false when the asset is not in. */
    put(name, lv, x, y, yaw, scale, paints = null, lit = false, lift = 0, pitch = 0, roll = 0, adds = null) {
      const an = lv ? `${name}@${lv}` : name, key = lit ? `${an}|lit` : an, p = pool(key, an, lit);
      if (!p) return false;
      if (pitch || roll) tmpQ.setFromEuler(tmpE.set(pitch, yaw, roll)); else tmpQ.setFromAxisAngle(UP, yaw);
      tmpM.compose(tmpP.set(x, lift * scale, y), tmpQ, tmpS.set(scale, scale, scale));
      lay(p, paints);
      if (adds?.length) {
        tmpB.copy(tmpM);
        for (const [n, ax, ay, az, sx, sy, sz, hex] of adds) { const q = pool(`${n}@${lv}`, `${n}@${lv}`); if (q) { tmpM.multiplyMatrices(tmpB, tmpA.makeScale(sx, sy, sz).setPosition(ax, ay, az)); lay(q, [hex, "#ffffff"]); } }
      }
      return true;
    },
    /** ext/atlas25d, right after it drew its world into this canvas: the frame's figures test against the world's depth
     *  (a figure behind a tower is hidden by its facade). k: the world's clip depth per height unit of this layer (both
     *  depths are −height only, proj.js). Once: the next end() uses it. */
    keepDepth(k) { keep = k; },
    /** Draw asset `name` over the world's depth (keepDepth), on its own: a landmark over the world's footprint of it. */
    onTop(name) { if (!tops.has(name)) { tops.add(name); for (const [key, p] of pools) if (key.split(/[@|]/)[0] === name) p.top = true; } },
    /** Render the frame into the canvas. → {drawn, ms, calls, tris}. */
    end() {
      const t0 = performance.now();
      let sent = 0, wait = false; // (one new picture a frame: six of 2048² at once held the map up for 280 ms; what waits is drawn in the next frames)
      for (const p of pools.values()) {
        if (p.n && !p.made) { // (its shader is made beside the frame and waited for: asked for in the draw it held the map up for 60 ms)
          if (p.made === undefined && !renderer.extensions?.has("KHR_parallel_shader_compile")) p.made = true; // (nothing builds beside the page there)
          if (p.made === undefined) { p.made = false; const ok = () => { p.made = true; }; renderer.compileAsync(p.mesh, camera, scene).then(ok, ok); }
          p.n = 0; wait = true;
        }
        for (const k of ["map", "normalMap", "emissiveMap"]) {
          const x = p.n && p.mat[k]; if (!x?.image || !x.version || renderer.properties.get(x).__version === x.version) continue;
          if (sent++) { p.n = 0; wait = true; } else renderer.initTexture(x);
        }
        p.mesh.count = p.n; p.mesh.visible = p.n > 0;
        if (p.n) { p.mesh.instanceMatrix.needsUpdate = true; p.A.needsUpdate = p.B.needsUpdate = true; }
      }
      if (keep) { // (the world's depth buffer is still in the canvas: clear the colour only)
        const P = camera.projectionMatrix.clone(), e = camera.projectionMatrix.elements; e[6] = -keep; e[14] = 0; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
        const top = [...pools.values()].filter((p) => p.top && p.n);
        for (const p of top) p.mesh.visible = false;
        catcher.material.depthTest = false; // (the shadow plane lies at the base, under a rising ground)
        renderer.autoClear = false; renderer.clear(true, false, true); renderer.render(scene, camera);
        if (top.length) { // the landmarks over it, on their own depth (no shadow pass again)
          for (const p of scene.children) if (p.isInstancedMesh) p.userData.v = p.visible, p.visible = false;
          for (const p of top) p.mesh.visible = true;
          const cs = sun.castShadow, cv = catcher.visible; sun.castShadow = false; catcher.visible = false;
          camera.projectionMatrix.copy(P); camera.projectionMatrixInverse.copy(P).invert();
          renderer.clear(false, true, false); renderer.render(scene, camera);
          sun.castShadow = cs; catcher.visible = cv;
          for (const p of scene.children) if (p.isInstancedMesh) p.visible = p.userData.v;
        }
        renderer.autoClear = true; catcher.material.depthTest = true; keep = 0;
      } else renderer.render(scene, camera);
      return { wait, drawn, ms: performance.now() - t0, calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
    },
    dispose() {
      offLevels();
      for (const p of pools.values()) p.mesh.dispose();
      pools.clear();
      catcher.geometry.dispose(); catcher.material.dispose(); litMat.dispose();
      for (const m of litMats) m.dispose();
      renderer.dispose(); renderer.forceContextLoss?.();
    },
  };
}
