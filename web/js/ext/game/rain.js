// Role-play weather (world core clock): rain streaks around the camera when the live GFS weather (core/clock.js
// weatherAt, the same now.json the 2D atlas draws) has rain at the scene. Level 0 … 1 from rainLevel(mm/h): how many
// streaks fall (illustrative density), nothing drawn at 0.
import { BufferAttribute, BufferGeometry, Color, LineSegments, ShaderMaterial, UniformsLib, UniformsUtils, Vector2, Vector3, Vector4 } from "../../vendor/three/three.module.js";
import { rng } from "../../core/util.js";
import { preserveGm } from "./detail/mask.js";

const LAMPS = 3, DROPS = 170, R = 4.5; // the lamps whose light has its own drops, how many each, m round it
const BOX = 40, TOP = 26, FALL = 14, LEN = 0.9; // m around / above the camera; m/s; streak length (m)

const VERT = `uniform float uTime;
uniform vec3 uCenter;
uniform vec2 uWind;
attribute float aEnd;
attribute float aLamp;
uniform vec4 uLamp[${LAMPS}];
varying float vLit;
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
  vLit = -1.0;
  if (aLamp > -0.5) { // (a drop in a lamp's light: it falls from the lamp to the ground, bright under it, gone R m aside)
    vec4 L = uLamp[int(aLamp + 0.5)]; vec2 c = L.xz - ${R.toFixed(1)};
    p.xz = c + mod(position.xz + drift - c, ${(2 * R).toFixed(1)});
    p.y = L.y - mod(L.y - position.y + fall, 6.9);
    float r = length(p.xz - L.xz) / ${R.toFixed(1)}, d = (L.y - p.y) / 6.9;
    vLit = L.w * (1.0 - smoothstep(0.35, 1.0, r)) * (1.0 - 0.75 * d) * step(r * 0.8, d + 0.25);
  }
  p += vec3(uWind.x, -${LEN.toFixed(1)}, uWind.y) * aEnd;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = `uniform vec3 uColor;
uniform float uOpacity;
varying float vLit;
#include <common>
#include <fog_pars_fragment>
void main() {
  if (vLit == 0.0) discard;
  gl_FragColor = vLit < 0.0 ? vec4(uColor, uOpacity) : vec4(1.6, 1.25, 0.8, vLit * 0.45);
  #include <fog_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createRain(scene, camera) {
  const M = LAMPS * DROPS, N = 1500 + M, pos = new Float32Array(N * 6), end = new Float32Array(N * 2), lamp = new Float32Array(N * 2).fill(-1), r = rng(17);
  for (let i = 0; i < N; i++) {
    const sx = (r() - 0.5) * 2 * BOX, sy = r() * TOP, sz = (r() - 0.5) * 2 * BOX, k = 6 * i;
    pos[k] = sx; pos[k + 1] = sy; pos[k + 2] = sz;
    pos[k + 3] = sx; pos[k + 4] = sy; pos[k + 5] = sz;
    end[2 * i] = 0; end[2 * i + 1] = 1; if (i < M) lamp[2 * i] = lamp[2 * i + 1] = i % LAMPS;
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(pos, 3));
  geo.setAttribute("aEnd", new BufferAttribute(end, 1));
  geo.setAttribute("aLamp", new BufferAttribute(lamp, 1));
  const mat = preserveGm(new ShaderMaterial({
    userData: { gm: { rain: true } },
    uniforms: UniformsUtils.merge([UniformsLib.fog, {
      uTime: { value: 0 },
      uCenter: { value: new Vector3() },
      uWind: { value: new Vector2(0.08, 0) },
      uColor: { value: new Color("#c9d6e2") },
      uOpacity: { value: 0.45 },
      uLamp: { value: Array.from({ length: LAMPS }, () => new Vector4()) },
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
      geo.setDrawRange(0, (M + Math.round((N - M) * level)) * 2);
    },
    get level() { return level; },
    setWind(x = 0.08, z = 0) { mat.uniforms.uWind.value.set(x, z); },
    /** spots: the real lights at the lamps nearest the player (systems/lamps.js). */
    tick(t, spots = null) {
      if (!level) return;
      mat.uniforms.uTime.value = t;
      mat.uniforms.uLamp.value.forEach((v, i) => { const s = spots?.[i]; if (s) v.set(s.position.x, s.position.y, s.position.z, s.intensity > 0 ? Math.min(1, 0.4 + level) : 0); else v.w = 0; });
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
