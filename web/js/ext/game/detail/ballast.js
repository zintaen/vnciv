// The crushed stone of a railway's bed: single stones 3 to 6 cm across, each with its own tilt and shade, dark between them, worked out in the material (no texture, no mesh). Where a dot of
// the picture is wider than a stone it is their mean. uv.x: 0 on the bed, 1 at the outer rim of its loose edge, where fewer and fewer stones lie on the ground.
export function stony(m) {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vStone;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvStone = vec3(position.xz, uv.x);");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 vStone;
vec3 stoneH(vec2 p) { vec3 a = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); a += dot(a, a.yxz + 33.33); return fract((a.xxy + a.yzz) * a.zyx); }`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
{ vec2 p = vStone.xy / 0.052, c = floor(p), to = vec2(0.0); float near = 9.0, next = 9.0; vec3 id = vec3(0.5);
  vec2 w = fwidth(p); float far = smoothstep(0.35, 1.1, max(w.x, w.y));
  if (far < 1.0) for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) { vec2 q = c + vec2(i, j); vec3 h = stoneH(q); vec2 d = p - q - 0.15 - 0.7 * h.xy; float l = dot(d, d) * (0.75 + 0.5 * h.z); if (l < near) { next = near; near = l; to = d; id = h; } else next = min(next, l); }
  float gap = far < 1.0 ? smoothstep(0.0, 0.16, sqrt(next) - sqrt(near)) : 1.0;
  if (vStone.z > 0.0) { if (far < 1.0 ? (stoneH(floor(p - to) + 7.0).x < vStone.z * 1.1 || near > 0.2 || gap < 0.35) : stoneH(floor(p * 0.5)).x < vStone.z * 1.1) discard; }
  vec3 tilt = vec3(to * 0.75 + (id.xy - 0.5) * 0.9, 0.0).xzy; normal = normalize(mix(normalize(normal + (viewMatrix * vec4(tilt, 0.0)).xyz * (gl_FrontFacing ? 1.0 : -1.0)), normal, far));
  diffuseColor.rgb *= mix(mix(0.22, 1.0, gap) * (0.62 + 0.85 * id.z) * mix(vec3(1.06, 0.99, 0.9), vec3(0.95, 1.0, 1.05), id.x), vec3(0.86), far); }`);
  };
  m.customProgramCacheKey = () => "stones"; return m;
}
