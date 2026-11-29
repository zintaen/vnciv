// Role-play mode (G1.5): the experimental WebGPU path, only with ?gpu=webgpu. three.js WebGPURenderer (it falls back to
// its own WebGL 2 backend where the browser has no WebGPU). The WebGL path's shader patches (onBeforeCompile) and GLSL
// materials do not run there, so nodeify() rebuilds them as node materials (TSL) from the hints world.js leaves in
// material.userData.gm. The post chain (post.js) is WebGL only: this path draws without it.
import { WebGPURenderer, MeshLambertNodeMaterial, MeshStandardNodeMaterial, MeshBasicNodeMaterial } from "../../vendor/three/three.webgpu.js";
import {
  Fn, attribute, vertexColor, select, float, vec2, vec3, vec4, uniform, texture, positionWorld, positionLocal, cameraPosition, normalize, mix,
  smoothstep, dot, pow, max, reflect, length, clamp, materialColor, screenCoordinate, mod, floor, not, normalWorld,
} from "../../vendor/three/three.tsl.js";

export { WebGPURenderer };
const live = (get) => uniform(get()).onRenderUpdate(get); // a float uniform read from the WebGL-side object each frame

/** Replace every hinted material of `scene` by its node version (once; again after textures arrive). */
export function nodeify(scene) {
  const done = new Map();
  scene.traverse((o) => {
    if (!o.material) return;
    const conv = (m) => {
      if (!m?.userData?.gm || m.isNodeMaterial) return m;
      if (!done.has(m)) done.set(m, build(m));
      return done.get(m);
    };
    o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
  });
}

function build(m) {
  const g = m.userData.gm;
  if (g.kind === "sky") return sky(m.uniforms);
  if (g.kind === "water") return water(m.uniforms, g);
  const N = m.isMeshStandardMaterial ? new MeshStandardNodeMaterial() : new MeshLambertNodeMaterial();
  N.copy(m); // colour, maps, vertexColors, side, polygon offset, emissive…
  N.userData = {};
  if (g.tinted) { // per-instance paints, lamps lit at night
    const t = attribute("tint", "float");
    N.vertexColors = false;
    N.colorNode = select(t.lessThan(0.5).or(t.greaterThan(2.5)), vertexColor(), select(t.lessThan(1.5), attribute("paintA", "vec3"), attribute("paintB", "vec3")));
    const lamps = live(() => g.night.uLamps.value);
    N.emissiveNode = select(t.greaterThan(3.5), vec3(2.2, 0.15, 0.1), select(t.greaterThan(2.5), vec3(3.0, 2.6, 1.8), vec3(0))).mul(lamps);
  }
  if (g.grounded) { // the ground bake: contact shadow, grass patches far from buildings
    const G = g.grounded, half = live(() => G.uni.uGHalf.value);
    const gb = texture(G.uni.uGB.value, vec2(positionWorld.x.add(half), half.sub(positionWorld.z)).div(half.mul(2)));
    let c = materialColor.mul(float(1).sub(float(G.ao).mul(float(1).sub(gb.r))));
    if (G.grass) c = mix(c, vec3(uniform(G.uni.uGrass.value)).mul(float(1).sub(float(0.55).mul(float(1).sub(gb.r)))), smoothstep(0.35, 0.8, gb.g).mul(gb.b).mul(0.6));
    N.colorNode = c;
  }
  if (g.holed) { // the dithered see-through hole between the camera and the player
    const H = g.holed, eye = uniform(H.uEye.value), focus = uniform(H.uFocus.value), on = live(() => H.uHole.value);
    N.maskNode = Fn(() => {
      const ab = focus.sub(eye), L = length(ab), d = ab.div(max(L, 0.001)), tp = dot(positionWorld.sub(eye), d);
      const rr = length(positionWorld.sub(eye).sub(d.mul(tp))), R = tp.mul(0.07).add(1.8);
      const a = smoothstep(R, R.mul(0.55), rr);
      const p = mod(floor(screenCoordinate.xy), 4);
      const bayer = mod(p.x.add(p.y.mul(2)), 4).mul(4).add(mod(p.y, 2).mul(2)).add(mod(p.x, 2)).div(16);
      return not(on.greaterThan(0.5).and(tp.greaterThan(0)).and(tp.lessThan(L.sub(1))).and(a.mul(0.92).greaterThan(bayer)));
    })();
  }
  return N;
}

function sky(u) {
  const m = new MeshBasicNodeMaterial({ side: 1, depthWrite: false, fog: false }); // BackSide
  const night = live(() => u.night.value);
  m.colorNode = Fn(() => {
    const d = normalize(positionLocal), h = clamp(d.y, -0.2, 1);
    const s = max(dot(d, normalize(uniform(u.sun.value))), 0);
    return mix(uniform(u.hor.value), uniform(u.top.value), smoothstep(0, 0.55, h)).add(vec3(uniform(u.sunC.value)).mul(pow(s, 600).mul(2).add(pow(s, 12).mul(0.25))).mul(float(1).sub(night.mul(0.8))));
  })();
  return m;
}

function water(u) {
  const m = new MeshBasicNodeMaterial({ fog: true, side: 2, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const half = live(() => u.uGHalf.value), glow = live(() => u.glow.value);
  m.colorNode = Fn(() => {
    const v = normalize(cameraPosition.sub(positionWorld)), n = normalWorld;
    const fr = pow(float(1).sub(max(dot(n, v), 0)), 4);
    const dry = texture(u.uGB.value, vec2(positionWorld.x.add(half), half.sub(positionWorld.z)).div(half.mul(2))).b;
    let c = mix(uniform(u.shallow.value), uniform(u.deep.value), smoothstep(0.55, 0.05, dry));
    const r = reflect(v.negate(), n);
    const band = smoothstep(0.08, 0.42, dry).mul(float(1).sub(smoothstep(0.5, 0.62, dry)));
    const sk = mix(mix(uniform(u.sky.value), uniform(u.skyTop.value), smoothstep(0, 0.45, r.y)), uniform(u.refl.value), band.mul(0.75));
    c = mix(c, sk, fr.mul(0.5).add(0.12).add(band.mul(0.25)));
    c = c.add(vec3(uniform(u.sunC.value)).mul(pow(max(dot(r, normalize(uniform(u.sun.value))), 0), 90).mul(1.6)));
    return vec4(c.add(vec3(1, 0.72, 0.4).mul(glow).mul(band.mul(0.18))), 1);
  })();
  return m;
}
