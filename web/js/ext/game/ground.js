// divworld: the country layer's ground painted by its land use (the terrain's own material, no props): paddy mosaics
// with bunds and canals at the rice stage's colour (a water mirror while planting, stubble after the harvest), terraces
// and tea-like rows along the contours where fields lie on a slope, field patchworks, and a mottled canopy over forest.
// Per vertex `lu` = the shares of the touching 100 m cells that are rice, other fields, forest (landUse); the pattern
// is in world metres, so it runs on across tiles, and fades out where it would alias (far away). Illustrative texture
// over the measured land use (country.json classes), not mapped plots.
export const GROUND = { uMirror: { value: 0 }, uStubble: { value: 0 } };
const RICE = new Set([2]), FIELD = new Set([3, 6, 13, 15]), FOREST = new Set([4, 5, 12]);

/** Rice / field / forest shares per vertex of a (G+1)² grid (plus `extra` zero vertices: the skirt). */
export function landUse(cls, G, extra = 0) {
  const P = G + 1, lu = new Float32Array(3 * (P * P + extra));
  for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) {
    let r = 0, f = 0, w = 0, n = 0;
    for (let cj = j - 1; cj <= j; cj++) for (let ci = i - 1; ci <= i; ci++) {
      if (ci < 0 || cj < 0 || ci >= G || cj >= G) continue;
      const c = cls[cj * G + ci]; n++;
      if (RICE.has(c)) r++; else if (FIELD.has(c)) f++; else if (FOREST.has(c)) w++;
    }
    const o = 3 * (j * P + i); lu[o] = r / n; lu[o + 1] = f / n; lu[o + 2] = w / n;
  }
  return lu;
}

const V = "attribute vec3 lu;\nvarying vec3 vLu;\nvarying vec3 vWP;\nvarying vec3 vWN;";
const FR = `varying vec3 vLu;\nvarying vec3 vWP;\nvarying vec3 vWN;\nuniform float uMirror;\nuniform float uStubble;
float gh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gh(i), gh(i + vec2(1.0, 0.0)), f.x), mix(gh(i + vec2(0.0, 1.0)), gh(i + vec2(1.0, 1.0)), f.x), f.y); }
vec3 paint(vec3 base) {
  vec2 p = vWP.xz; float far = clamp(1.0 - length(fwidth(p)) / 3.0, 0.0, 1.0);
  if (far <= 0.0 || vLu.x + vLu.y + vLu.z < 0.02) return base;
  float slope = 1.0 - clamp(vWN.y, 0.0, 1.0);
  vec2 blk = floor(p / 190.0); float a = gh(blk) * 1.57; mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a)); vec2 q = R * p;
  // flat fields: plots in blocks (each block turned its own way), bunds between them, a canal along each block's edge
  vec2 sz = vec2(24.0 + 10.0 * gh(blk + 3.0), 15.0 + 6.0 * gh(blk + 7.0)), cell = floor(q / sz), f = fract(q / sz) * sz;
  float h = gh(cell + blk * 17.0), bund = 1.0 - smoothstep(0.35, 0.9, min(min(f.x, sz.x - f.x), min(f.y, sz.y - f.y)));
  vec2 e = abs(fract(p / 190.0) - 0.5) * 190.0; float canal = smoothstep(93.0, 94.2, max(e.x, e.y));
  // slopes: contour terraces (bands of ~1.6 m height), segments along each band
  float band = vWP.y / 1.6, bf = fract(band) , seg = gh(vec2(floor(band), floor(dot(p, vec2(0.7, 0.7)) / 30.0)));
  float terr = smoothstep(0.015, 0.05, slope), tb = 1.0 - smoothstep(0.0, 0.14, min(bf, 1.0 - bf) * 1.6);
  h = mix(h, seg, terr); bund = mix(bund, tb, terr); canal *= 1.0 - terr;
  vec3 water = vec3(0.55, 0.68, 0.72), bundC = vec3(0.36, 0.45, 0.22);
  vec3 rice = base * (0.82 + 0.36 * h);
  rice = mix(rice, water * (0.9 + 0.2 * h), uMirror * step(0.35, h));                          // flooded plots mirror the sky
  rice = mix(rice, vec3(0.62, 0.52, 0.34) * (0.85 + 0.3 * h), uStubble * step(0.5, h));     // cut plots: straw and mud
  rice = mix(mix(rice, bundC, bund * 0.85), water * 0.8, canal);
  vec3 field = base * (0.78 + 0.44 * gh(cell * 1.3 + 5.0));
  field = mix(field, field * (0.72 + 0.28 * step(0.5, fract(vWP.y / 0.9))), terr);             // rows along the contours
  field = mix(field, bundC, bund * 0.5);
  vec3 forest = base * (0.62 + 0.55 * gn(p / 7.0) * 0.6 + 0.35 * gn(p / 23.0) * 0.6);
  vec3 c = base * (1.0 - vLu.x - vLu.y - vLu.z) + rice * vLu.x + field * vLu.y + forest * vLu.z;
  return mix(base, c, far);
}`;

/** Patch a terrain material (MeshLambertMaterial with vertexColors) to paint the ground; geometry needs `lu`. */
export function groundMaterial(m) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, GROUND);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n" + V)
      .replace("#include <project_vertex>", "#include <project_vertex>\nvLu = lu; vWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\n" + FR)
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = paint(diffuseColor.rgb);");
  };
  m.customProgramCacheKey = () => "ground";
  return m;
}
/** The rice stage of the moment (core/clock.js riceStage): flooded plots while planting, stubble at harvest and fallow. */
export function setStage(stage) { GROUND.uMirror.value = stage === "plant" ? 1 : 0; GROUND.uStubble.value = stage === "harvest" ? 0.5 : stage === "fallow" ? 1 : 0; }
