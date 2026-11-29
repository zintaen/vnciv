// Surface detail for the tier-A landmark models (packs lma-<scene>, tools/blender/vnkit_lm.py): each vertex carries a
// surface class (assets.js "surf", from the COLOR_0 alpha) and this material draws the class's pattern procedurally in
// world space over the baked colour — no textures to load, no UVs: aged lime plaster (stains, rain streaks, a darker
// foot), Western clay roof tiles (courses along the eaves, barrel ridges that tilt the normal, tile-to-tile tone),
// brick (stretcher bond, pale mortar), dressed stone (block courses), slate / zinc (standing seams), paving (square
// slabs), smooth stucco trim (a faint mottle). Patterns fade to their mean where they would alias (fwidth).
//
//   const m = surfMaterial();   new Mesh(asset.geometry, m)    // one shared material for every landmark
//
// Classes (vnkit_lm.py SURF): 0 none (glass, paint, metal), 1 plaster, 2 clay tiles, 3 brick, 4 stone, 5 slate / zinc,
// 6 paving, 7 trim. The WebGL path only (gpu.js leaves an unhinted material as it is: plain colours there).
import { MeshLambertMaterial } from "../../vendor/three/three.module.js";

const VERT_PARS = "#include <common>\nattribute float surf;\nvarying float vSurf;\nvarying vec3 vSP;\nvarying vec3 vSN;\nvarying float vSY;";
const VERT = `#include <project_vertex>
vSurf = surf; vSY = position.y; vSP = (modelMatrix * vec4(transformed, 1.0)).xyz; vSN = normalize(mat3(modelMatrix) * objectNormal);`;
const FRAG_PARS = `#include <common>
varying float vSurf; varying vec3 vSP; varying vec3 vSN; varying float vSY;
float sh1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float sn2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(sh1(i), sh1(i + vec2(1.0, 0.0)), f.x), mix(sh1(i + vec2(0.0, 1.0)), sh1(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm2(vec2 p) { return sn2(p) * 0.55 + sn2(p * 2.07 + 3.1) * 0.3 + sn2(p * 4.3 + 7.7) * 0.15; }
// joints of a running-bond grid (cell w × h, odd rows offset half a cell): 0 in a joint, 1 inside; id of the cell
float bond(vec2 q, vec2 cell, float joint, out vec2 id) {
  float r = floor(q.y / cell.y); q.x += mod(r, 2.0) * 0.5 * cell.x; id = vec2(floor(q.x / cell.x), r);
  vec2 f = fract(q / cell) * cell, d = min(f, cell - f);
  vec2 aa = fwidth(q) * 0.75 + 1e-4;
  return smoothstep(joint - aa.x, joint + aa.x, d.x) * smoothstep(joint - aa.y, joint + aa.y, d.y);
}`;
// after normal_fragment_maps: diffuseColor and the view-space normal are both known
const FRAG = `#include <normal_fragment_maps>
{
  float s = floor(vSurf + 0.5);
  if (s > 0.5) {
    vec3 n = normalize(vSN), p = vSP;
    vec2 nh = length(n.xz) > 1e-3 ? normalize(n.xz) : vec2(0.0, 1.0);
    vec3 uw = vec3(-nh.y, 0.0, nh.x);                // along the wall / the eaves (world)
    float u = dot(p, uw), slope = 1.0 - abs(n.y);
    float k = 1.0, detail = clamp(1.6 - length(fwidth(p)) * 6.0, 0.0, 1.0); // (fades out where a pixel spans > ~25 cm)
    float stain = fbm2(vec2(u * 0.35, p.y * 0.12));
    if (s < 1.5) {        // lime plaster: mottle, rain streaks under ledges, a darker damp foot
      k = 0.94 + 0.08 * fbm2(vec2(u, p.y) * 0.9) - 0.1 * smoothstep(0.55, 0.85, fbm2(vec2(u * 1.3, p.y * 0.08)));
      k *= mix(0.8, 1.0, smoothstep(0.3, 1.6, vSY));
    } else if (s < 2.5) { // clay tiles: courses along the eaves, barrel ridges, tile-to-tile tone, lichen in the laps
      vec2 q = vec2(u / 0.24, vSY / 0.3); vec2 id = floor(q);
      float ridge = abs(sin(3.14159 * q.x)), lap = smoothstep(0.0, 0.3, fract(q.y));
      float tone = 0.88 + 0.2 * sh1(id + floor(q.x * 0.5));
      k = mix(0.93, (0.72 + 0.3 * ridge) * mix(0.7, 1.0, lap) * tone, detail) * (0.92 + 0.12 * stain);
      vec3 tv = normalize((viewMatrix * vec4(uw, 0.0)).xyz);
      normal = normalize(normal + tv * cos(3.14159 * q.x) * sign(sin(3.14159 * q.x)) * 0.35 * detail * step(0.15, slope));
    } else if (s < 3.5) { // brick: stretcher bond 25 × 7.5 cm, pale mortar, some bricks darker
      vec2 id; vec2 q = abs(n.y) > 0.7 ? p.xz : vec2(u, p.y);
      float b = bond(q, vec2(0.25, 0.075), 0.006, id);
      float tone = 0.86 + 0.22 * sh1(id);
      k = mix(1.0, mix(1.35, tone, b), detail) * (0.9 + 0.12 * stain);
    } else if (s < 4.5) { // dressed stone: 1.2 × 0.5 m blocks, dark joints
      vec2 id; vec2 q = abs(n.y) > 0.7 ? p.xz : vec2(u, p.y);
      float b = bond(q, vec2(1.2, 0.5), 0.01, id);
      k = mix(0.96, mix(0.7, 0.9 + 0.14 * sh1(id), b), detail) * (0.9 + 0.12 * stain);
    } else if (s < 5.5) { // slate / zinc: standing seams every 0.5 m down the slope
      float d = abs(fract(u / 0.5) - 0.5) * 0.5, aa = fwidth(u) + 1e-4;
      k = mix(0.97, mix(1.12, 0.95 + 0.06 * fbm2(vec2(u, vSY) * 2.0), smoothstep(0.012, 0.012 + aa, 0.25 - d)), detail);
    } else if (s < 6.5) { // paving: 0.5 m square slabs
      vec2 id; float b = bond(p.xz, vec2(0.5, 0.5), 0.008, id);
      k = mix(0.95, mix(0.75, 0.9 + 0.15 * sh1(id), b), detail);
    } else {              // trim: smooth stucco, a faint mottle
      k = 0.95 + 0.07 * fbm2(vec2(u, p.y) * 1.5);
    }
    diffuseColor.rgb *= k;
  }
}`;

let shared = null;
/** The shared landmark material (vertex colours with baked AO × the surface patterns). */
export function surfMaterial() {
  if (shared) return shared;
  const m = new MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", VERT_PARS).replace("#include <project_vertex>", VERT);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", FRAG_PARS).replace("#include <normal_fragment_maps>", FRAG);
  };
  m.customProgramCacheKey = () => "lmsurf";
  return (shared = m);
}
