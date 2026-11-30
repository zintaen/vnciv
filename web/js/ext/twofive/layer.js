// The 2.5D entity layer's renderer (three.js, loaded only at street zoom over a role-play square; ext/twofive/index.js).
// The role-play's own glTF models (the kit's coarsest LOD files, assets.js) drawn with a fixed plan-oblique
// orthographic camera (proj.js) into an offscreen WebGL canvas, which the motion item copies into the map between the
// cached map (base, lenses, streets) and its labels. Sun and sky light by the hour at the scene, soft shadows cast on
// the map through a shadow-only ground plane.
import {
  WebGLRenderer, Scene, Camera, DirectionalLight, HemisphereLight, InstancedMesh, InstancedBufferAttribute, Matrix4,
  Quaternion, Vector3, Mesh, PlaneGeometry, ShadowMaterial, PCFShadowMap, Color,
} from "../../vendor/three/three.module.js";
import { manifest, lodTable, needLevel, getAsset, onLevels, kitPlaces, lodFull } from "../game/assets.js";
import { obliqueMatrix, groundView, sunDir } from "./proj.js";

const UP = new Vector3(0, 1, 0), tmpM = new Matrix4(), tmpQ = new Quaternion(), tmpP = new Vector3(), tmpS = new Vector3();
const hexCache = new Map();
const rgb = (h) => { let c = hexCache.get(h); if (!c) hexCache.set(h, (c = [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255])); return c; };

/** → {canvas, need(names, level) → all in?, begin(cam, A, o), put(name, x, y, h, scale, paints), end() → stats, dispose()}.
 *  Throws when the browser gives no WebGL (the caller then keeps the sprites). */
export function createLayer({ phone = false, shadows = true } = {}) {
  const canvas = document.createElement("canvas");
  canvas.dataset.composite = "1"; // (web/dev/sweep.js: not a sprite sheet)
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: !phone, premultipliedAlpha: true, powerPreference: "low-power", preserveDrawingBuffer: false });
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene(), camera = new Camera();
  const sun = new DirectionalLight(0xffffff, 2.4), hemi = new HemisphereLight(0xdfe8f2, 0x8c8270, 1.1);
  sun.castShadow = shadows;
  sun.shadow.mapSize.set(phone ? 1024 : 2048, phone ? 1024 : 2048);
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target, hemi);
  // the map is the ground: a plane that shows only the shadows falling on it
  const catcher = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new ShadowMaterial({ color: 0x1d2433, opacity: 0.3, depthWrite: false }));
  catcher.receiveShadow = true; catcher.frustumCulled = false; catcher.renderOrder = -1;
  scene.add(catcher);

  const pools = new Map(); // asset name → {mesh, cap, n, A, B}
  let landed = 0;
  const offLevels = onLevels(() => { landed++; });
  manifest(); lodTable(); // (kit.json, lod.json: small, once)
  function pool(name) {
    let p = pools.get(name);
    if (p) return p;
    const a = getAsset(name);
    if (!a) return null;
    p = { a, mesh: null, cap: 0, n: 0, A: null, B: null };
    grow(p, 64);
    pools.set(name, p);
    return p;
  }
  function grow(p, cap) {
    if (p.mesh) { scene.remove(p.mesh); p.mesh.dispose(); }
    const g = p.a.geometry;
    p.A = new InstancedBufferAttribute(new Float32Array(cap * 3), 3); p.B = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    g.setAttribute("paintA", p.A); g.setAttribute("paintB", p.B);
    p.mesh = new InstancedMesh(g, p.a.material, cap);
    p.mesh.castShadow = shadows; p.mesh.frustumCulled = false; p.mesh.count = 0;
    scene.add(p.mesh);
    p.cap = cap;
  }
  const W = { w: 0, h: 0, dpr: 0 }, M = new Array(16);
  let drawn = 0, ms = 0;
  return {
    canvas, renderer,
    get landed() { return landed; },
    /** The kit's places with no landmarks.json row in a scene ([[name, entry]…], kit.json "place"; Hồ Con Rùa). */
    kitPlaces,
    /** An asset's bounding radius (lod.json, m), or 0 before lod.json is in. */
    radius: (name) => lodFull(name)?.radius || 0,
    /** Are these assets' `level` in (assets.js needLevel starts the one file holding them)? */
    need(names, level) { let ok = true; for (const n of names) ok = needLevel(n, level) && ok; return ok; },
    /** A new frame: camera from the 2D view, light by the hour. o: {w, h, dpr, sun: [elev°, az°], night 0..1, tall m}. */
    begin(cam, A, o) {
      if (W.w !== o.w || W.h !== o.h || W.dpr !== o.dpr) { renderer.setPixelRatio(o.dpr); renderer.setSize(o.w, o.h, false); W.w = o.w; W.h = o.h; W.dpr = o.dpr; }
      obliqueMatrix({ x: cam.x, y: cam.y, scale: cam.scale, w: o.w, h: o.h }, A, M);
      camera.projectionMatrix.fromArray(M); camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      // light: the sun's direction and colour at this hour; at night a dim bluish key and no shadows (the 2D night
      // shade above darkens the whole map, these models with it)
      const [elev, az] = o.sun, d = sunDir(elev, az), day = Math.max(0, Math.min(1, (elev + 4) / 10)), low = Math.max(0, Math.min(1, 1 - elev / 25));
      sun.color.setRGB(1, 1 - 0.22 * low * day, 1 - 0.45 * low * day).lerp(new Color(0.62, 0.7, 0.95), 1 - day);
      sun.intensity = 1.0 + 1.4 * day; hemi.intensity = 1.5 - 0.4 * day; // (night: brighter than true, the 2D night shade above darkens it once)
      const g = groundView({ x: cam.x, y: cam.y, scale: cam.scale, w: o.w, h: o.h }, A, o.tall || 0, 30);
      const cx = (g[0] + g[2]) / 2, cz = -(g[1] + g[3]) / 2, hw = (g[2] - g[0]) / 2, hh = (g[3] - g[1]) / 2, R = Math.hypot(hw, hh);
      sun.position.set(cx + d[0] * 2000, d[1] * 2000, cz + d[2] * 2000); sun.target.position.set(cx, 0, cz);
      sun.castShadow = shadows && day > 0.3 && !o.noShadow;
      const sc = sun.shadow.camera; sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R; sc.near = 1; sc.far = 4000; sc.updateProjectionMatrix();
      catcher.visible = sun.castShadow;
      catcher.position.set(cx, 0.02, cz); catcher.scale.set(2 * hw, 1, 2 * hh);
      for (const p of pools.values()) p.n = 0;
      drawn = 0;
    },
    /** One instance of asset `name` (loaded, e.g. "veh_sedan@3") at local (x, y) m, heading h (rad, atan2: x east,
     *  y north), uniform scale; paints [hexA, hexB] for the kit's tinted parts. → false when the asset is not in. */
    put(name, x, y, h, scale, paints, lift = 0.05) {
      const p = pool(name);
      if (!p) return false;
      if (p.n >= p.cap) { const old = p.mesh, n = p.n; grow(p, p.cap * 2); for (let i = 0; i < n; i++) { old.getMatrixAt(i, tmpM); p.mesh.setMatrixAt(i, tmpM); } p.n = n; }
      tmpQ.setFromAxisAngle(UP, h + Math.PI / 2); // (heading → yaw of a +z-facing kit model, as world.js)
      tmpM.compose(tmpP.set(x, lift, -y), tmpQ, tmpS.set(scale, scale, scale));
      p.mesh.setMatrixAt(p.n, tmpM);
      if (paints) { const a = rgb(paints[0]), b = rgb(paints[1]); p.A.setXYZ(p.n, a[0], a[1], a[2]); p.B.setXYZ(p.n, b[0], b[1], b[2]); }
      p.n++; drawn++;
      return true;
    },
    /** Render the frame into the canvas. → {drawn, ms, calls, tris}. */
    end() {
      const t0 = performance.now();
      for (const p of pools.values()) {
        p.mesh.count = p.n; p.mesh.visible = p.n > 0;
        if (p.n) { p.mesh.instanceMatrix.needsUpdate = true; p.A.needsUpdate = p.B.needsUpdate = true; }
      }
      renderer.render(scene, camera);
      ms = performance.now() - t0;
      return { drawn, ms, calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
    },
    dispose() {
      offLevels();
      for (const p of pools.values()) p.mesh.dispose();
      pools.clear();
      catcher.geometry.dispose(); catcher.material.dispose();
      renderer.dispose(); renderer.forceContextLoss?.();
    },
  };
}
