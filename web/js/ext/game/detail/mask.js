// C14: the country layer steps aside where a street tile is drawn (stream.js patches its house, tree and road-strip
// materials; detail/draw.js fills the boxes). Eager and small: the street detail itself (draw.js) is a lazy chunk.
// Boxes are in the country layer's frame (map metres from the scene's map point, three axes: x east, z south); the
// world positions are taken back to it by the scene's frame (logic.js frameOf: uDetM0/1 = world xz → map xz).
import { Vector3, Vector4 } from "../../../vendor/three/three.module.js";

export function cloneGm(gm) {
  if (!gm || typeof gm !== "object") return gm;
  const out = {};
  for (const k of Object.keys(gm)) {
    const d = Object.getOwnPropertyDescriptor(gm, k);
    if (d && (d.get || d.set)) Object.defineProperty(out, k, d);
    else if (k === "facadePbr" && gm.facadePbr && typeof gm.facadePbr === "object") out.facadePbr = cloneGm(gm.facadePbr);
    else out[k] = gm[k];
  }
  return out;
}

export function preserveGm(m) {
  if (!m || m.clone?.__preservesGm) return m;
  const baseClone = m.clone;
  function cloneWithGm() {
    const gm = this.userData?.gm;
    if (gm) delete this.userData.gm;
    let out;
    try { out = baseClone.call(this); }
    finally { if (gm) (this.userData ||= {}).gm = gm; }
    if (gm) (out.userData ||= {}).gm = cloneGm(gm);
    return preserveGm(out);
  }
  cloneWithGm.__preservesGm = true;
  m.clone = cloneWithGm;
  return m;
}

export const MAXR = 24; // boxes the shader tests
export const DET = { uDet: { value: Array.from({ length: MAXR }, () => new Vector4(0, 0, 0, 0)) }, uDetN: { value: 0 },
  uDetM0: { value: new Vector3(1, 0, 0) }, uDetM1: { value: new Vector3(0, 1, 0) } };
const GLSL = `uniform vec4 uDet[${MAXR}];\nuniform int uDetN;\nuniform vec3 uDetM0;\nuniform vec3 uDetM1;
bool inDet(vec2 w) { vec2 p = vec2(dot(vec3(w, 1.0), uDetM0), dot(vec3(w, 1.0), uDetM1)); for (int i = 0; i < ${MAXR}; i++) { if (i >= uDetN) break; vec4 r = uDet[i]; if (p.x > r.x && p.x < r.z && p.y > r.y && p.y < r.w) return true; } return false; }`;
/** The world → country-frame map of the mask, from a scene frame f (frameOf): X = a x + b y + tx, Y = c x + d y + ty
 *  (x, y north) in three's xz (z = −y). */
export function setMaskFrame(f) {
  DET.uDetM0.value.set(f.a, -f.b, f.tx);
  DET.uDetM1.value.set(-f.c, f.d, -f.ty);
}
/** Patch a country material: "inst" drops a whole instance whose origin is in a drawn tile (houses, trees), "frag"
 *  drops the fragments there (road strips). */
export function masked(m, how) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, DET);
    if (how === "inst") {
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n" + GLSL)
        .replace("#include <project_vertex>", "#include <project_vertex>\n#ifdef USE_INSTANCING\n{ vec4 o_ = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); if (inDet(o_.xz)) gl_Position = vec4(0.0, 0.0, 2.0, 1.0); }\n#endif");
    } else {
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vDetP;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nvDetP = (modelMatrix * vec4(transformed, 1.0)).xz;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vDetP;\n" + GLSL)
        .replace("void main() {", "void main() {\nif (inDet(vDetP)) discard;");
    }
  };
  m.customProgramCacheKey = () => `det-${how}`;
  m.userData.gm = { ...m.userData.gm, masked: { how, det: DET } };
  return preserveGm(m);
}
