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
import { obliqueMatrix, groundView, sunDir } from "./proj.js";
import { NIGHT_A } from "../daynight/sun.js";

export const A_MAP = [1, 0, 0, -1, 0, 0]; // (proj.js's local frame = map units, y north = −map y)
const UP = new Vector3(0, 1, 0), tmpE = new Euler(0, 0, 0, "YXZ"), tmpM = new Matrix4(), tmpQ = new Quaternion(), tmpP = new Vector3(), tmpS = new Vector3();
const NIGHT_KEY = new Color(0.62, 0.7, 0.95), FLOOD = 0xffd9a0, DAY_LIGHT = 1.8 + 0.95, // (a high sun's key + sky light, below)
  HEMI_LUMA = 0.798, UP_LIGHT = 2.36; // (the sky light's own colour, 0xdfe8f2; what a matte surface facing up gets of both at 10:00)
const hexCache = new Map();
const rgb = (h) => { let c = hexCache.get(h); if (!c) hexCache.set(h, (c = [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255])); return c; };

/** → {canvas, renderer, level(name), need(name, level), info(name), begin(cam, o), put(…), end(), dispose()}.
 *  Throws when the browser gives no WebGL (the caller then keeps the stickers). */
export function createLayer({ shadows = true } = {}) {
  const canvas = document.createElement("canvas");
  canvas.dataset.composite = "1"; // (web/dev/sweep.js: not a sprite sheet)
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true, powerPreference: "low-power" });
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
  // lit landmarks at night (kit.json "night": flood / windows): the same model, its material glowing warm
  const litMat = new MeshLambertMaterial({ vertexColors: true, emissive: FLOOD, emissiveIntensity: 0 });
  litMat.onBeforeCompile = (sh) => { kitPatch(sh); sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vColor.rgb * 2.2;"); }; // (the facade lit in its own colours) litMat.customProgramCacheKey = () => "kit-lit";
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
    out.onBeforeCompile = (sh) => { kitPatch(sh); sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= diffuseColor.rgb * 2.2;"); };
    out.customProgramCacheKey = () => `kit-lit${mat.alphaTest ? "|a" : ""}${mat.map ? "|m" : ""}`;
    litCache.set(mat, out); litMats.push(out);
    return out;
  }

  // a sheet's gloss and metal (tools/compose/fleet.py, the trim atlases) left out: those live on the sun alone, and at
  // dusk the figures and the steel carts sank below the map's own shade (begin()'s sky light counts on matte ones)
  const matteCache = new WeakMap();
  function matteOf(mat) {
    if (Array.isArray(mat)) return mat.map(matteOf);
    if (!mat?.isMeshStandardMaterial || !mat.map) return mat;
    let out = matteCache.get(mat);
    if (out) return out;
    out = new MeshLambertMaterial({ vertexColors: mat.vertexColors, color: mat.color, map: mat.map, alphaTest: mat.alphaTest, side: mat.side });
    out.onBeforeCompile = mat.onBeforeCompile;
    out.customProgramCacheKey = () => `${mat.customProgramCacheKey()}|matte`;
    matteCache.set(mat, out);
    return out;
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
  const W = { w: 0, h: 0, dpr: 0 }, M = new Array(16);
  let drawn = 0, ground = null, keep = 0;
  const tops = new Set(); // (assets drawn over the world's depth: the landmarks stand where the world has their footprint too)
  return {
    canvas, renderer, ready,
    get landed() { return landed; },
    get tableIn() { return tableIn; },
    /** ext/atlas25d: fn(x, y) → the drawn ground's height (map units) under map point (x, y), or null: figures stand on it. */
    setGround(fn) { ground = fn; },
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
      if (W.w !== o.w || W.h !== o.h || W.dpr !== o.dpr) { renderer.setPixelRatio(o.dpr); renderer.setSize(o.w, o.h, false); W.w = o.w; W.h = o.h; W.dpr = o.dpr; }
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
      const shade = (1 - NIGHT_A * (o.night || 0)) ** 2.2, up = (UP_LIGHT * shade - sun.intensity * sunLuma * Math.max(0, d[1])) / HEMI_LUMA;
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
     *  lit landmark at night; lift (model m), pitch, roll (rad): models.js cueOf, a figure's gait or sway. → false when
     *  the asset is not in. */
    put(name, lv, x, y, yaw, scale, paints = null, lit = false, lift = 0, pitch = 0, roll = 0) {
      const an = lv ? `${name}@${lv}` : name, key = lit ? `${an}|lit` : an, p = pool(key, an, lit);
      if (!p) return false;
      if (p.n >= p.cap) grow(p, p.cap * 2);
      if (pitch || roll) tmpQ.setFromEuler(tmpE.set(pitch, yaw, roll)); else tmpQ.setFromAxisAngle(UP, yaw);
      tmpM.compose(tmpP.set(x, lift * scale + (ground !== null ? ground(x, y) : 0), y), tmpQ, tmpS.set(scale, scale, scale));
      p.mesh.setMatrixAt(p.n, tmpM);
      if (paints) { const a = rgb(paints[0]), b = rgb(paints[1]); p.A.setXYZ(p.n, a[0], a[1], a[2]); p.B.setXYZ(p.n, b[0], b[1], b[2]); }
      else { p.A.setXYZ(p.n, 1, 1, 1); p.B.setXYZ(p.n, 1, 1, 1); }
      p.n++; drawn++;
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
      for (const p of pools.values()) {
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
      return { drawn, ms: performance.now() - t0, calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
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
