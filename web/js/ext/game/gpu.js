// Role-play mode (G1.5): the experimental WebGPU path, only with ?gpu=webgpu. three.js WebGPURenderer (it falls back to
// its own WebGL 2 backend where the browser has no WebGPU). The WebGL path's shader patches (onBeforeCompile) and GLSL
// materials do not run there, so nodeify() rebuilds them as node materials (TSL) from the hints world.js leaves in
// material.userData.gm. The post chain (post.js) is WebGL only: this path draws without it.
import { WebGPURenderer, MeshLambertNodeMaterial, MeshStandardNodeMaterial, MeshBasicNodeMaterial } from "../../vendor/three/three.webgpu.js";
import {
  Fn, If, OnObjectUpdate, add, attribute, vertexColor, float, int, ivec2, mat3, mat4, select, vec2, vec3, vec4, uniform, texture, positionWorld, positionLocal, normalLocal, cameraPosition, normalize, mix,
  smoothstep, dot, pow, max, reflect, length, clamp, materialColor, screenCoordinate, mod, floor, not, normalWorld, fract, sin, step, bool,
} from "../../vendor/three/three.tsl.js";
import { KITC_M } from "./geom.js";

export { WebGPURenderer };
const live = (get) => uniform(get()).onRenderUpdate(get); // a float uniform read from the WebGL-side object each frame

const done = new WeakMap(), solo = new WeakMap(); // WebGL-side material → its node version (world.js calls nodeify once the textures are in)
/** The node version of a hinted material (cached), e.g. for meshes made after nodeify() (world.js kit modules); `o` =
 * the mesh, when known: a kit material on a plain Mesh (a landmark) gets a version without the instance paints. */
export function nodeOf(m, o = null) {
  if (!m?.userData?.gm || m.isNodeMaterial) return m;
  const one = !!(o && !o.isInstancedMesh && !o.isBatchedMesh && m.userData.gm.kit), map = one ? solo : done;
  if (!map.has(m)) map.set(m, build(m, one));
  return map.get(m);
}
/** Replace every hinted material of `scene` by its node version (once; again after textures arrive). */
export function nodeify(scene) {
  scene.traverse((o) => {
    if (o.material) o.material = Array.isArray(o.material) ? o.material.map((m) => nodeOf(m, o)) : nodeOf(o.material, o);
  });
}

function build(m, one = false) {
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
  if (g.kit && !one) { // the kit modules (world.js holed "kit", assets.js kitPatch): tinted parts × the instance paints (the baked AO
    // stays); at night about half the dark glass lit warm, seeded per 4 m cell and storey (the WebGL path seeds per instance)
    const t = attribute("tint", "float"), vc = vertexColor().rgb;
    N.vertexColors = false;
    N.colorNode = vc.mul(select(t.lessThan(0.5), vec3(1), select(t.lessThan(1.5), attribute("paintA", "vec3"), attribute("paintB", "vec3"))));
    if (g.kit.uLamps) {
      const lamps = live(() => g.kit.uLamps.value), kl = dot(vc, vec3(0.3, 0.59, 0.11)), cell = floor(positionWorld.xz.div(4)).add(floor(positionWorld.y.div(3)).mul(7.31));
      const lit = step(0.5, fract(sin(dot(cell, vec2(12.9898, 78.233))).mul(43758.5))).mul(step(kl, 0.16)).mul(step(vc.r.add(0.04), vc.b));
      N.emissiveNode = vec3(1.0, 0.72, 0.42).mul(0.9).mul(lamps).mul(lit);
    }
  }
  if (g.people) { // chars.js far crowds: tinted parts × the instance's paint A / paint B / skin tone (paintC) + optional GPU bone-matrix skinning
    const t = g.people.packed ? attribute("aTag", "vec3").x : attribute("tint", "float");
    const pa = g.people.packed ? attribute("aPaintPose", "vec4").xyz : attribute("paintA", "vec3");
    N.vertexColors = false;
    N.colorNode = vertexColor().rgb.mul(select(t.lessThan(0.5), vec3(1), select(t.lessThan(1.5), pa, select(t.lessThan(2.5), attribute("paintB", "vec3"), attribute("paintC", "vec3")))));
    if (g.people.poseUni) {
      const origSetup = N.setupPosition.bind(N);
      N.setupPosition = function (builder) {
        const poseTex = texture(g.people.poseUni.value);
        OnObjectUpdate(() => { poseTex.value = g.people.poseUni.value; });
        const aPose = g.people.packed ? attribute("aPaintPose", "vec4").w : attribute("aPose", "float");
        const si = attribute("skinIndex", "uvec4");
        const sw = attribute("skinWeight", "vec4");
        const boneAt = (bi, row) => {
          const x = int(bi).mul(4).toConst(), y = int(row.add(0.5)).toConst();
          return mat4(
            poseTex.load(ivec2(x, y)),
            poseTex.load(ivec2(x.add(1), y)),
            poseTex.load(ivec2(x.add(2), y)),
            poseTex.load(ivec2(x.add(3), y))
          );
        };
        If(aPose.greaterThanEqual(0), () => {
          const sm = add(
            sw.x.mul(boneAt(si.x, aPose)),
            sw.y.mul(boneAt(si.y, aPose)),
            sw.z.mul(boneAt(si.z, aPose)),
            sw.w.mul(boneAt(si.w, aPose))
          ).toConst();
          positionLocal.assign(sm.mul(vec4(positionLocal, 1)).xyz);
          if (builder.hasGeometryAttribute("normal")) normalLocal.assign(mat3(sm).mul(normalLocal));
        });
        return origSetup(builder);
      };
    }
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
      const hole = on.greaterThan(0.5).and(tp.greaterThan(0)).and(tp.lessThan(L.sub(1))).and(a.mul(0.92).greaterThan(bayer));
      if (!g.box) return not(hole);
      // G1.7: a kit house's or block's box walls and roof (attribute kitc = its centre) give way to the kit's modules
      // within uKit.z of the player (the WebGL path drops the vertices; here the fragments)
      const K = uniform(g.box.uKit.value), kc = attribute("kitc", "vec2").mul(KITC_M); // (normalized int16: geom.js Buf.out)
      return not(hole.or(length(kc.sub(K.xy)).lessThan(K.z)));
    })();
    if (g.box) N.maskShadowNode = bool(true); // (the box still casts the house's shadow, as in the WebGL path)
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
