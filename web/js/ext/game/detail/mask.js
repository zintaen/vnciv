// C14: the country layer steps aside where a street tile is drawn (stream.js patches its house, tree and road-strip
// materials; detail/draw.js fills the boxes). Eager and small: the street detail itself (draw.js) is a lazy chunk.
// Boxes are in the country layer's frame (map metres from the scene's map point, three axes: x east, z south); the
// world positions are taken back to it by the scene's frame (logic.js frameOf: uDetM0/1 = world xz → map xz).
import { DataTexture, RedFormat, Vector3, Vector4 } from "../../../vendor/three/three.module.js";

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

export const MAXR = 48; // boxes the shader tests (the map's 2.5D view at its widest: atlas25d/run.js REACH)
export const FREE_N = 32; // patches a square's side (25 m) that say if the country's canopy may stay there (detail/tiles.js wild)
export const DET = { uDetFree: { value: new DataTexture(new Uint8Array(FREE_N * FREE_N * MAXR), FREE_N * FREE_N, MAXR, RedFormat) }, uDet: { value: Array.from({ length: MAXR }, () => new Vector4(0, 0, 0, 0)) }, uDetN: { value: 0 },
  uDetHigh: { value: 0 }, uDetM0: { value: new Vector3(1, 0, 0) }, uDetM1: { value: new Vector3(0, 1, 0) } };
for (const [k, value] of [["by", null], ["at", 0], ["free", []]]) Object.defineProperty(DET, k, { value, writable: true }); // (whose squares they are: a draw.js' tiles; when they last were in use)
Object.defineProperty(DET, "v", { value: 0, writable: true }); // (grows with every change of the boxes; not a uniform: Object.assign skips it)
const GLSL = `uniform vec4 uDet[${MAXR}];\nuniform int uDetN;\nuniform float uDetHigh;\nuniform vec3 uDetM0;\nuniform vec3 uDetM1;
bool inDet(vec2 w) { vec2 p = vec2(dot(vec3(w, 1.0), uDetM0), dot(vec3(w, 1.0), uDetM1)); for (int i = 0; i < ${MAXR}; i++) { if (i >= uDetN) break; vec4 r = uDet[i]; if (p.x > r.x && p.x < r.z && p.y > r.y && p.y < r.w) return true; } return false; }
#ifdef CANOPY
uniform sampler2D uDetFree;
// is a clump of the canopy at w left out: it stands in a square, off its free patches (255), or beside one, up to 22 m of its trunks over a patch with water (64)?
bool noWood(vec2 w) { vec2 p = vec2(dot(vec3(w, 1.0), uDetM0), dot(vec3(w, 1.0), uDetM1)); for (int i = 0; i < ${MAXR}; i++) { if (i >= uDetN) break; vec4 r = uDet[i]; vec2 q = clamp(p, r.xy + 0.1, r.zw - 0.1), o = abs(p - q); if (max(o.x, o.y) > 22.0) continue; ivec2 c = ivec2((q - r.xy) / (r.zw - r.xy) * ${FREE_N}.0); float f = texelFetch(uDetFree, ivec2(c.y * ${FREE_N} + c.x, i), 0).r; if (f < 0.5 && (f > 0.1 || max(o.x, o.y) < 0.11)) return true; } return false; }
#endif`;
/** The world → country-frame map of the mask, from a scene frame f (frameOf): X = a x + b y + tx, Y = c x + d y + ty
 *  (x, y north) in three's xz (z = −y). */
export function setMaskFrame(f) {
  DET.uDetM0.value.set(f.a, -f.b, f.tx);
  DET.uDetM1.value.set(-f.c, f.d, -f.ty);
}
/** The same on the processor: is this place of the country's frame (x east, z south) in a drawn tile, and none of its canopy left there? */
export function inDet(x, z) { const U = DET.uDet.value; for (let i = 0; i < DET.uDetN.value; i++) { const r = U[i]; if (x > r.x && x < r.z && z > r.y && z < r.w) return !DET.free[i]; } return false; }
/** Square n of the mask: its patches free for the canopy (null: none). */
export function setFree(n, wild) { const T = DET.uDetFree.value, L = FREE_N * FREE_N, o = n * L; if (wild) T.image.data.set(wild, o); else T.image.data.fill(0, o, o + L); DET.free[n] = !!wild?.includes(255); T.needsUpdate = true; }
/** How much of the woods' canopy stays over the drawn tiles, 0 … 1 (flight.js: from high above their own trees are too few to be a wood). */
export function woodsFromAbove(k) { const was = DET.uDetHigh.value; DET.uDetHigh.value = k; if (!was !== !k) hideCovered(); }
/** Cells of the country (userData.half: half their width, m) that need not be drawn at all once every part of them is in drawn tiles. */
export const COVERED = new Set();
export function hideCovered() { DET.v++; for (const o of COVERED) { const h = o.userData.half, end = o.userData.end; if (end) end.distance = DET.uDetHigh.value > 0 ? Infinity : end.near; /* (the map's eye stands past where a walker's woods end: they broke off in a straight line there) */ let x = 0, z = 0, p = o; for (; p.parent && !p.userData.tileRoot; p = p.parent) { x += p.position.x; z += p.position.z; } if (p.userData.tileRoot) { x += p.position.x; z += p.position.z; o.visible = DET.uDetHigh.value > 0 || ![-1, 0, 1].every((i) => [-1, 0, 1].every((j) => inDet(x + i * h * 0.999, z + j * h * 0.999))); } } }
/** A material that draws nothing inside the square |x|, |z| < half.value of the world (0: everywhere): a street tile's
 *  water. The scene draws its own there, level and below the ground, and the tile's, laid on the ground, would hang over it. inside: nothing outside it. */
export function outsideSquare(m, half, inside = false) {
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => {
    prev?.call(m, s, r);
    s.uniforms.uSquare = half;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vSq;").replace("#include <project_vertex>", "#include <project_vertex>\nvSq = (modelMatrix * vec4(transformed, 1.0)).xz;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vSq;\nuniform float uSquare;").replace("void main() {", `void main() {\nif (max(abs(vSq.x), abs(vSq.y)) ${inside ? ">" : "<"} uSquare) discard;`);
  };
  m.customProgramCacheKey = () => `${key}-square${inside ? "in" : ""}`;
  return m;
}
/** Patch a country material: "inst" drops a whole instance whose origin is in a drawn tile (houses, trees), "frag"
 *  drops the fragments there (road strips); "wood": as inst, but for the patches the square leaves free, and shrunk away by uDetHigh; "shade": a wood's shadow. */
export function masked(m, how) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, DET);
    if (how !== "frag") {
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n" + (how === "inst" ? "" : "#define CANOPY\n") + GLSL)
        .replace("#include <project_vertex>", `#include <project_vertex>\n#ifdef USE_INSTANCING\n{ vec4 o_ = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); if (${how === "inst" ? "inDet" : "noWood"}(o_.xz)) ${how === "wood" ? "gl_Position = uDetHigh > 0.01 ? projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(transformed * uDetHigh, 1.0) : " : "gl_Position = "}vec4(0.0, 0.0, 2.0, 1.0); }\n#endif`);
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
