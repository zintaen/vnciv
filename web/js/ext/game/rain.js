// Role-play weather (world core clock): rain streaks around the camera when the live GFS weather (core/clock.js
// weatherAt, the same now.json the 2D atlas draws) has rain at the scene. Level 0 … 1 from rainLevel(mm/h): how many
// streaks fall (illustrative density), nothing drawn at 0.
import { BufferAttribute, BufferGeometry, Color, LineSegments, ShaderMaterial, UniformsLib, UniformsUtils, Vector2, Vector3 } from "../../vendor/three/three.module.js";
import { rng } from "../../core/util.js";
import { preserveGm } from "./detail/mask.js";

const BOX = 40, TOP = 26, FALL = 14, LEN = 0.9; // m around / above the camera; m/s; streak length (m)

const VERT = `uniform float uTime;
uniform vec3 uCenter;
uniform vec2 uWind;
attribute float aEnd;
#include <common>
#include <fog_pars_vertex>
void main() {
  float boxW = ${(2 * BOX).toFixed(1)};
  float topH = ${TOP.toFixed(1)};
  float fall = uTime * ${FALL.toFixed(1)};
  vec2 drift = uWind * (fall / ${LEN.toFixed(1)});
  vec3 p = position;
  p.x = uCenter.x - ${BOX.toFixed(1)} + mod(p.x + drift.x - (uCenter.x - ${BOX.toFixed(1)}), boxW);
  p.z = uCenter.z - ${BOX.toFixed(1)} + mod(p.z + drift.y - (uCenter.z - ${BOX.toFixed(1)}), boxW);
  float baseY = uCenter.y - 6.0;
  p.y = baseY + mod(p.y - fall - baseY, topH);
  p += vec3(uWind.x, -${LEN.toFixed(1)}, uWind.y) * aEnd;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = `uniform vec3 uColor;
uniform float uOpacity;
#include <common>
#include <fog_pars_fragment>
void main() {
  gl_FragColor = vec4(uColor, uOpacity);
  #include <fog_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createRain(scene, camera) {
  const N = 1500, pos = new Float32Array(N * 6), end = new Float32Array(N * 2), r = rng(17);
  for (let i = 0; i < N; i++) {
    const sx = (r() - 0.5) * 2 * BOX, sy = r() * TOP, sz = (r() - 0.5) * 2 * BOX, k = 6 * i;
    pos[k] = sx; pos[k + 1] = sy; pos[k + 2] = sz;
    pos[k + 3] = sx; pos[k + 4] = sy; pos[k + 5] = sz;
    end[2 * i] = 0; end[2 * i + 1] = 1;
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(pos, 3));
  geo.setAttribute("aEnd", new BufferAttribute(end, 1));
  const mat = preserveGm(new ShaderMaterial({
    userData: { gm: { rain: true } },
    uniforms: UniformsUtils.merge([UniformsLib.fog, {
      uTime: { value: 0 },
      uCenter: { value: new Vector3() },
      uWind: { value: new Vector2(0.08, 0) },
      uColor: { value: new Color("#c9d6e2") },
      uOpacity: { value: 0.45 },
    }]),
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    fog: true,
  }));
  const lines = new LineSegments(geo, mat);
  lines.frustumCulled = false; lines.visible = false; lines.renderOrder = 5;
  scene.add(lines);
  let level = 0;
  const api = {
    set(l) {
      level = Math.max(0, Math.min(1, l || 0));
      lines.visible = level > 0;
      mat.uniforms.uOpacity.value = 0.25 + 0.3 * level;
      geo.setDrawRange(0, Math.round(N * level) * 2);
    },
    get level() { return level; },
    setWind(x = 0.08, z = 0) { mat.uniforms.uWind.value.set(x, z); },
    tick(t) {
      if (!level) return;
      mat.uniforms.uTime.value = t;
      if (camera?.position) mat.uniforms.uCenter.value.copy(camera.position);
    },
    update(t, wind) {
      if (wind) api.setWind(wind.x ?? wind[0] ?? 0.08, wind.y ?? wind.z ?? wind[1] ?? 0);
      api.tick(t);
    },
    get mesh() { return lines; },
    dispose() { scene.remove(lines); geo.dispose(); mat.dispose(); },
  };
  return api;
}
