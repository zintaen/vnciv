// The inside of a tunnel, seen through its mouth: lining, track or road, lamps, worked out in the material of the one pane that closes it (as a coach's inside behind its windows:
// world/coaches.js). The hill behind it is whole, so nothing can be dug there. Daylight comes in a few metres and is gone; a road's tunnel has its lamps on, day and night.
// The pane's own numbers: uv = m across to the left and up from its road or rails' bed; color = [1 a railway's, half its width / 20, 0] (world/portals.js holes).
// Sizes: a railway's lining after the model rw_bore (QCVN 08:2018/BGTVT, figure A.4); lamps, kerbs and tiles of a road's: usual ones, no tunnel of them measured.
import { DoubleSide, MeshLambertMaterial } from "../../../vendor/three/three.module.js";

const IN = `
varying vec3 vPane, vRay;
float holeH(vec2 p) { vec3 a = fract(vec3(p.xyx) * 0.1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
/** o: where the eye's ray comes in (across, up, 0), d: its way (z: into the hill). → what it meets there; day: how much of the daylight is left; own: the lamps' light on it. */
vec3 tunnel(vec3 o, vec3 d, float rail, float w, float wide, out float day, out float own) {
  vec3 col; float t = 1e4, k; own = 0.0; d.x += abs(d.x) < 1e-5 ? 1e-5 : 0.0; d.y += abs(d.y) < 1e-5 ? 1e-5 : 0.0;
  if (rail > 0.5) {
    const float R = 2.2, C = 3.23; k = (sign(d.x) * R - o.x) / d.x; vec3 q = o + d * k; t = k; vec2 s = vec2(q.z, q.y);
    if (q.y > C) { vec2 e = vec2(o.x, o.y - C); float a = dot(d.xy, d.xy), b = dot(e, d.xy), c = dot(e, e) - R * R; t = max(0.0, (-b + sqrt(max(0.0, b * b - a * c))) / a); q = o + d * t; s = vec2(q.z, C + R * atan(q.y - C, abs(q.x))); }
    vec2 c = s / vec2(0.62, 0.36); c.x += 0.5 * mod(floor(c.y), 2.0); vec2 f = min(fract(c), 1.0 - fract(c)) * vec2(0.62, 0.36); float far = smoothstep(0.02, 0.2, wide * t);
    col = vec3(0.30, 0.28, 0.25) * mix(mix(0.45, 1.0, smoothstep(0.008, 0.03, min(f.x, f.y))) * (0.75 + 0.5 * holeH(floor(c))), 0.92, far) * mix(1.0, 0.4, smoothstep(2.6, 4.6, s.y)); // (laid stone, black with smoke overhead)
    if (d.y < 0.0) {
      k = (0.24 - o.y) / d.y; if (k < t) { t = k; vec3 p = o + d * k; col = vec3(0.27, 0.25, 0.22) * mix(0.55 + 0.9 * holeH(floor(p.xz / 0.06)), 1.0, far) * (abs(p.x) > 1.65 ? 1.35 : 1.0); }
      k = (0.29 - o.y) / d.y; vec3 p = o + d * k; if (k < t + 1.0 && abs(p.x) < 0.95 && fract(p.z / 0.6) < 0.37) { t = k; col = vec3(0.40, 0.38, 0.35); }
      k = (0.43 - o.y) / d.y; p = o + d * k; if (abs(abs(p.x) - 0.535) < 0.036) { t = k; col = vec3(0.62, 0.58, 0.54); }
    }
    day = exp(-(o + d * t).z / 5.5) * 0.8;
  } else {
    const float H = 5.5; float kx = (sign(d.x) * w - o.x) / d.x, ky = ((d.y > 0.0 ? H : 0.0) - o.y) / d.y; t = min(kx, ky); vec3 q = o + d * t; float far = smoothstep(0.02, 0.25, wide * t);
    if (t == kx) { vec2 f = abs(fract(vec2(q.z / 1.2, q.y / 0.6)) - 0.5); col = q.y < 0.9 ? vec3(0.24) : q.y < 3.6 ? vec3(0.62, 0.62, 0.58) * mix(1.0 - 0.3 * step(0.485, max(f.x, f.y)), 0.97, far) : vec3(0.36, 0.35, 0.33); }
    else if (d.y > 0.0) { col = vec3(0.30, 0.29, 0.27); if (abs(abs(q.x) - w * 0.5) < 0.17 && abs(fract(q.z / 7.0) - 0.5) < 0.1) own = 5.0; }
    else { float x = abs(q.x), W2 = 2.0 * (w - 1.0), L = W2 / max(2.0, floor(W2 / 3.4 + 0.5)); /* (a lane: 3 m and more) */ col = x > w - 0.75 ? vec3(0.42) : abs(x - w + 0.95) < 0.075 || (x < w - 2.0 && abs(mod(q.x + w - 1.0 + L * 0.5, L) - L * 0.5) < 0.075 && fract(q.z / 6.0) < 0.35) ? vec3(0.66) : vec3(0.13, 0.13, 0.135); }
    day = exp(-q.z / 7.0) * 0.8; if (own == 0.0) own = (0.30 + 0.10 * cos(6.2832 * (q.z / 7.0 - 0.5))) * (t == ky && d.y > 0.0 ? 0.5 : 1.0) * mix(0.35, 1.0, smoothstep(0.0, 9.0, q.z)) * exp(-q.z / 160.0);
  }
  return col;
}`;
let mat = null;
export function holeMat() {
  if (mat) return mat; mat = new MeshLambertMaterial({ vertexColors: true, flatShading: true, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3 }); mat.userData.look = false;
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vPane, vRay;").replace("#include <begin_vertex>", `#include <begin_vertex>
vPane = vec3(uv, 0.0); vRay = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\n${IN}`)
      .replace("#include <color_fragment>", "float hDay, hOwn; vec3 hN = normalize(cross(dFdx(vRay), dFdy(vRay))), hR = normalize(vec3(dot(vRay, cross(vec3(0.0, 1.0, 0.0), -hN)), vRay.y, -dot(vRay, hN))); /* (hN: out of the hill; the ground's meshes have no normals but up) */ vec3 hCol = tunnel(vPane, hR, vColor.r, vColor.g * 20.0, length(fwidth(hR)), hDay, hOwn); diffuseColor.rgb = hCol * hDay;")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance = (hOwn > 1.0 ? vec3(1.0) : hCol) * hOwn * vec3(1.0, 0.86, 0.66);");
  };
  mat.customProgramCacheKey = () => "tunnel-inside"; return mat;
}
