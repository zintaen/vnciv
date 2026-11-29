// Landmarks in three.js (landmarks.json rows; landmarks.js shapes them): a row's kit model (tools/blender/vnkit_lm.py)
// or its parametric form as a Mesh with its own material, so a crossfade can set its opacity; at night the model's
// kit.json `night` (landmarks.js nightSpec) lights it without shadow-casting lights: a floodlight and lit windows are
// emissive terms in its material, and accent anchors share a small pool of point lights near the eye (none in the
// clean look). The scene's diorama (world.js) and the country layer (stream.js) both draw with it.
import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshLambertMaterial, PointLight, Vector3 } from "../../vendor/three/three.module.js";
import { shapes, nightSpec } from "./landmarks.js";
import { getAsset, assetInfo } from "./assets.js";

/** Night 0..1, set by world.setDay from the day–night clock: every landmark material and the accent lights read it. */
export const LM_NIGHT = { value: 0 };
/** Calibration: floodlight strength (× the surface colour), accent pool size, candela, reach (m), eye range (m). */
export const NIGHT_LM = { flood: 0.8, lights: 3, cd: 40, reach: 45, range: 400 };

/** A vertex-coloured Lambert material; with a floodlight (spec.flood: linear rgb) and/or lit windows (the kit's dark
 * blue glass, as world.js lights it) it adds them as emission at night. top = the model's height (m). */
export function lmMaterial(spec = nightSpec(null), top = 20, o = {}) {
  const m = new MeshLambertMaterial({ vertexColors: true, ...o });
  if (!spec.flood && !spec.windows) return m;
  const f = spec.flood || [0, 0, 0], u = { uLmN: LM_NIGHT, uLmF: { value: new Vector3(f[0], f[1], f[2]).multiplyScalar(NIGHT_LM.flood) }, uLmTop: { value: Math.max(1, top) }, uLmW: { value: spec.windows ? 1 : 0 } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float vLmH;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvLmH = position.y;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vLmH;\nuniform float uLmN;\nuniform float uLmTop;\nuniform float uLmW;\nuniform vec3 uLmF;")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
{ float lh = clamp(vLmH / uLmTop, 0.0, 1.0); // floodlit from the ground: brightest low, fading up the walls
  totalEmissiveRadiance += uLmF * diffuseColor.rgb * uLmN * (1.1 - 0.75 * lh);
  float kl = dot(vColor.rgb, vec3(0.3, 0.59, 0.11));
  totalEmissiveRadiance += vec3(1.0, 0.72, 0.42) * 0.9 * uLmN * uLmW * step(kl, 0.16) * step(vColor.r + 0.04, vColor.b); }`);
  };
  m.customProgramCacheKey = () => "lmnight";
  return m;
}

const ACC = new Set(); // meshes with accent anchors (userData.accent)

/** A landmark's kit model (its pack loaded) as a Mesh at the origin, lit by its kit.json `night`; null when not loaded. */
export function modelMesh(name, o = {}) {
  const a = getAsset(name);
  if (!a) return null;
  const info = assetInfo(name) || {}, spec = nightSpec(info.night);
  const m = new Mesh(a.geometry, lmMaterial(spec, info.size?.[1], o));
  m.name = name; m.castShadow = m.receiveShadow = true; m.userData.shared = true; // (the kit's buffers: not disposed)
  if (spec.accent.length) addAccents(m, spec.accent);
  return m;
}

/** Give a mesh accent anchors (nightSpec accent: [x, y, z, [r, g, b], intensity] in its frame) for lightTick. */
export function addAccents(m, list) { m.userData.accent = list; ACC.add(m); }

/** The parametric form of rows (landmarks.js shapes) → BufferGeometry, or null when there is nothing to draw. */
export function shapeGeometry(rows, ground, modelled) {
  const s = shapes(rows, ground, modelled);
  if (!s.index.length) return null;
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(s.position, 3)); g.setAttribute("color", new BufferAttribute(s.color, 3)); g.setIndex(new BufferAttribute(s.index, 1));
  g.computeVertexNormals();
  return g;
}

/** …as a Mesh (flat-shaded, both sides), or null. */
export function shapeMesh(rows, ground, modelled, o = {}) {
  const g = shapeGeometry(rows, ground, modelled);
  if (!g) return null;
  const m = new Mesh(g, lmMaterial(undefined, 20, { side: DoubleSide, ...o }));
  m.name = "landmarks"; m.castShadow = m.receiveShadow = true;
  return m;
}

/** Remove a landmark mesh and free what it owns. */
export function dropMesh(m) {
  m.removeFromParent(); ACC.delete(m);
  m.material.dispose();
  if (!m.userData.shared) m.geometry.dispose();
}

const pools = new WeakMap(), tv = new Vector3();
/**
 * Per frame: the accent anchors nearest the eye (scene space) in this scene take the pool's point lights at night.
 * The pool is made the first time an anchor is near (a one-off shader recompile), hidden while `on` is false (the
 * clean look: no per-fragment lights), and costs nothing in a scene without anchors.
 */
export function lightTick(scene, eye, on) {
  const near = [], N = LM_NIGHT.value;
  if (on && N > 0.02) for (const m of ACC) {
    if (!m.parent) { ACC.delete(m); continue; } // (a disposed world's)
    let r = m, vis = true;
    while (r.parent) { vis &&= r.visible; r = r.parent; }
    if (r !== scene || !vis) continue;
    const op = m.material.transparent ? m.material.opacity : 1;
    for (const a of m.userData.accent) {
      tv.set(a[0], a[1], a[2]); m.localToWorld(tv);
      const d = tv.distanceTo(eye);
      if (d < NIGHT_LM.range) near.push([d, tv.clone(), a[3], a[4] * op]);
    }
  }
  let pool = pools.get(scene);
  if (!pool && !near.length) return;
  if (!pool) { pool = [...Array(NIGHT_LM.lights)].map(() => { const l = new PointLight("#ffd9a0", 0, NIGHT_LM.reach, 2); scene.add(l); return l; }); pools.set(scene, pool); }
  near.sort((a, b) => a[0] - b[0]);
  pool.forEach((l, i) => {
    const n = near[i];
    l.visible = on;
    if (n) { l.position.copy(n[1]); l.color.setRGB(n[2][0], n[2][1], n[2][2]); l.intensity = NIGHT_LM.cd * n[3] * N; } else l.intensity = 0;
  });
}
