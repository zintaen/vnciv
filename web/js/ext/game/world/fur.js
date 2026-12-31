// Short fur on a boned animal near the camera: the skin drawn again as shells, each a little further out and combed the way the hair lies; between the hairs one sees
// through. The model says how (its _FUR: which way, w: how long, of 32 mm: tools/blender/animals/rig.py length()). One draw for all shells.
import { Color, InstancedBufferGeometry, SkinnedMesh } from "../../../vendor/three/three.module.js";

const SHELLS = 14, LONG = 0.032, FINE = 1250; // hairs across the picture's width (about 0.6 mm apart)
const made = new WeakMap(); // coat's geometry → the shells'
const COATS = [[1.06, 1.08, 1.16], [1, 1, 1], [0.84, 0.80, 0.76], [0.98, 0.88, 0.78], [1.12, 1.16, 1.3]]; // times the model's own: straw, as built, light brown, reddish, pale
const tone = new Color();
/** The coat of the animal with this seed: a colour the model's is multiplied by. No two are alike; near and far copies take the same. */
export function coatOf(seed) {
  const f = (n) => { const x = Math.sin((seed + n) * 127.1) * 43758.5; return x - Math.floor(x); }, a = COATS[Math.floor(f(1) * COATS.length)], b = COATS[Math.floor(f(2) * COATS.length)], k = f(3) * 0.5, l = 0.92 + 0.14 * f(4);
  return tone.setRGB(...a.map((v, i) => (v + (b[i] - v) * k) * l));
}

const patch = (s) => {
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 _fur; varying float vShell; varying vec2 vHair;")
    .replace("#include <begin_vertex>", `#include <begin_vertex>
vShell = _fur.w > 0.02 ? (float(gl_InstanceID) + 0.6) / ${SHELLS}.0 : 2.0; vHair = uv;
transformed += (normal * 0.5 * vShell + _fur.xyz * 0.85 * vShell * vShell) * _fur.w * ${LONG};`);
  s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vShell; varying vec2 vHair;\nvec3 hairAt(vec2 c) { vec3 p = fract(vec3(c.xyx) * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yzz) * p.zyx); }")
    .replace("#include <map_fragment>", `#include <map_fragment>
if (vShell > 1.0) discard;
vec2 hf = fwidth(vHair) * ${FINE}.0; float hk = exp2(max(0.0, ceil(log2(max(hf.x, hf.y) * 1.3)))); // (from farther off thicker tufts: finer than a pixel they would glitter)
vec2 hc = vHair * ${FINE}.0 / hk; vec3 hr = hairAt(floor(hc)); float len = mix(0.45, 1.0, hr.x);
if (length(fract(hc) - 0.5 - (hr.yz - 0.5) * 0.35) > 0.62 * (1.0 - vShell / len)) discard;
diffuseColor.rgb *= mix(0.68, 1.14, vShell) * mix(1.0, mix(0.80, 1.18, hr.z), 1.0 / hk);`);
};
/** The fur of a coat (a SkinnedMesh whose geometry has _fur), a mesh of its own beside it; null when it has none. */
export function furOf(mesh) {
  const a = mesh.geometry.attributes; if (!a._fur) return null;
  let g = made.get(mesh.geometry);
  if (!g) {
    g = new InstancedBufferGeometry(); g.index = mesh.geometry.index; Object.assign(g.attributes, a); g.instanceCount = SHELLS; g.boundingSphere = mesh.geometry.boundingSphere;
    made.set(mesh.geometry, g);
  }
  const m = mesh.material.clone(); m.normalMap = m.roughnessMap = m.metalnessMap = null; m.roughness = 1; m.metalness = 0; m.envMapIntensity = 0.7; m.onBeforeCompile = patch; m.customProgramCacheKey = () => "fur";
  const f = new SkinnedMesh(g, m); f.bind(mesh.skeleton, mesh.bindMatrix); f.receiveShadow = true; f.name = "fur"; mesh.parent.add(f);
  return f;
}
