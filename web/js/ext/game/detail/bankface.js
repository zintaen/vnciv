// The face of a road's banks and cuts: rock with cracks and tufts of grass where the earth is steep, the flat verge stays as it is. One noise in space, so that it runs on over
// the lines where two pieces of a bank meet. No picture, no geometry: only the steep pixels change.
import { wear } from "../look/shade.js";

const FN = `varying vec3 vBkP;
float bkH(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float bkN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); vec2 o = vec2(0.0, 1.0);
  return mix(mix(mix(bkH(i), bkH(i + o.yxx), f.x), mix(bkH(i + o.xyx), bkH(i + o.yyx), f.x), f.y), mix(mix(bkH(i + o.xxy), bkH(i + o.yxy), f.x), mix(bkH(i + o.xyy), bkH(i + o.yyy), f.x), f.y), f.z); }`;
/** The material m of a layer of earth (and its twin of the other look) with it. */
export function bankFace(m) {
  const was = m.onBeforeCompile, key = m.customProgramCacheKey.call(m), patch = (s, r) => {
    was?.call(m, s, r);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vBkP;").replace("#include <project_vertex>", "#include <project_vertex>\nvBkP = mod((modelMatrix * vec4(transformed, 1.0)).xyz, 4096.0);");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\n${FN}`).replace("#include <color_fragment>", `#include <color_fragment>
float bkY = abs(normalize(cross(dFdx(vBkP), dFdy(vBkP))).y), bkS = 1.0 - smoothstep(0.80, 0.95, bkY), bkF = fwidth(vBkP.y) + 0.02; // (the drawn face's own slope: its corners' normals are the road's)
if (bkS > 0.01) {
  float a = bkN(vBkP * vec3(0.33, 0.8, 0.33)), b = bkN(vBkP * vec3(1.7, 3.1, 1.7)), c = abs(bkN(vBkP * vec3(1.1, 0.6, 1.1) + b * 1.4 + 9.0) - 0.5), g = bkN(vBkP * 0.55 + 21.0) * 0.6 + b * 0.4;
  vec3 rock = mix(diffuseColor.rgb, mix(vec3(0.17, 0.145, 0.11), vec3(0.36, 0.30, 0.22), a), 0.65) * (0.7 + 0.55 * b) * mix(0.72, 1.0, smoothstep(0.0, 0.05, c));
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(rock, vec3(0.085, 0.13, 0.035) * (0.65 + 0.7 * b), 0.85 * smoothstep(0.50, 0.68, g + 0.14 * smoothstep(0.55, 0.85, bkY))), bkS);
  float w = 1.0 - smoothstep(0.03, 0.08, bkY); // (upright, where no bank fits: a retaining wall of laid stone; a rock cut leans 1 in 8 and stays rock. In the slope's dark rock and green, in its own shade, it was a black hole beside the road)
  if (w > 0.01) { float r = vBkP.y / 0.45, k = floor(r), q = (vBkP.x + vBkP.z) / 0.8 + 0.5 * mod(k, 2.0), j = min(min(fract(r), 1.0 - fract(r)) * 0.45, min(fract(q), 1.0 - fract(q)) * 0.8); // (courses of 0.45 m; the joints fade with the distance)
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.46, 0.43, 0.37) * (0.78 + 0.3 * bkN(vec3(floor(q), k, 3.0)) + 0.15 * b) * mix(1.0, 0.62 + 0.38 * smoothstep(0.0, bkF, j), clamp(0.1 / bkF, 0.0, 1.0)), w); }
}`);
  };
  for (const x of new Set([m, wear(m)])) { x.onBeforeCompile = patch; x.customProgramCacheKey = () => `${key}|bank`; x.needsUpdate = true; }
  return m;
}
