// Role-play mode (G1.5): the post-processing chain of the WebGL renderer, drawn after the scene into half-float targets.
// Desktop: depth-based ambient occlusion (half resolution, 12 samples), tilt-shift depth of field (the miniature look:
// sharp around the player, softer in front and far away), bloom for the lights at night, colour grading (saturation,
// a warm/cool balance by the hour, a vignette), then the renderer's ACES tone mapping and sRGB. Edges: 2x multisampling
// plus a smoothing step in the composite. Phones: no AO, no multisampling, no smoothing (the light chain). Labels (layer 1) are drawn after it, sharp. All shaders are written here (no addons).
import {
  BufferAttribute, BufferGeometry, Color, DepthTexture, HalfFloatType, LinearFilter, Matrix4, Mesh, NearestFilter, NoBlending, AdditiveBlending,
  OrthographicCamera, ShaderMaterial, UnsignedByteType, UnsignedIntType, Vector2, WebGLRenderTarget,
} from "../../vendor/three/three.module.js";

const VERT = "varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }";
// a 4-tap box at the corners of the centre texel ("dual filter" down): a blur that halves the size
const DOWN = `uniform sampler2D src; uniform vec2 px; uniform float thr; varying vec2 vUv;
  void main() {
    vec3 c = texture2D(src, vUv).rgb * 4.0 + texture2D(src, vUv - px).rgb + texture2D(src, vUv + px).rgb + texture2D(src, vUv + vec2(px.x, -px.y)).rgb + texture2D(src, vUv - vec2(px.x, -px.y)).rgb;
    c /= 8.0;
    if (thr > 0.0) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(thr, thr * 1.6, l); }
    gl_FragColor = vec4(min(c, vec3(32.0)), 1.0);
  }`;
// a tent up (added onto the next level up)
const UP = `uniform sampler2D src; uniform vec2 px; varying vec2 vUv;
  void main() {
    vec3 c = texture2D(src, vUv + vec2(-px.x, 0.0)).rgb + texture2D(src, vUv + vec2(px.x, 0.0)).rgb + texture2D(src, vUv + vec2(0.0, -px.y)).rgb + texture2D(src, vUv + vec2(0.0, px.y)).rgb;
    gl_FragColor = vec4(c * 0.25, 1.0);
  }`;
// scalable ambient occlusion from depth alone (view positions rebuilt from the depth buffer)
const AO = `uniform sampler2D tDepth; uniform mat4 projInv; uniform vec2 res; uniform float radius; uniform float py; varying vec2 vUv;
  vec3 at(vec2 uv) { float d = texture2D(tDepth, uv).x; vec4 p = projInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
  void main() {
    float d0 = texture2D(tDepth, vUv).x;
    if (d0 >= 1.0) { gl_FragColor = vec4(1.0); return; }
    vec3 P = at(vUv), e = vec3(1.0 / res, 0.0);
    vec3 N = normalize(cross(at(vUv + e.xz) - P, at(vUv + e.zy) - P));
    if (dot(N, P) > 0.0) N = -N;
    float rpx = clamp(radius * py * 0.5 * res.y / -P.z, 3.0, 48.0);
    float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832, occ = 0.0;
    for (int i = 0; i < 12; i++) {
      float f = (float(i) + 0.5) / 12.0, a = n + float(i) * 2.39996;
      vec3 v = at(vUv + vec2(cos(a), sin(a)) * f * rpx / res) - P;
      float L2 = dot(v, v);
      occ += max(0.0, dot(v, N) - 0.02 * -P.z) / (L2 + 0.05) * smoothstep(radius * radius * 4.0, 0.0, L2);
    }
    gl_FragColor = vec4(vec3(clamp(1.0 - occ * radius * 0.16, 0.0, 1.0)), 1.0);
  }`;
// the composite (comments here, not in the shader text: they would ship in the build):
// - smoothEdge, FXAA-style with 2x multisampling in place of 4x on the half-float scene: luma on a compressed scale
//   (the scene is linear HDR), the edge's direction from the 4 diagonal taps, two taps along it; flat areas as they are;
//   desktop only (EDGE): phones never had multisampling, and the smoothing alone blurred their texture detail;
// - tilt-shift: blur by distance from the focus (the player) in depth (the street ahead stays sharp from a camera close
//   behind the player: blur from 40 m), and toward the top and bottom of the view;
// - grading in linear light: saturation, a colour balance by the hour, a soft vignette (tone mapping comes after).
const COMP = `uniform sampler2D tScene; uniform sampler2D tDepth; uniform sampler2D tAO; uniform sampler2D tH2; uniform sampler2D tH4; uniform sampler2D tBloom;
  uniform vec2 aoPx; uniform float useAO; uniform float near; uniform float far; uniform float focus; uniform float dof; uniform float bloom;
  uniform float sat; uniform vec3 balance; uniform float vignette; uniform float tilt; uniform vec2 px; varying vec2 vUv;
  #define T(o) texture2D(tScene, uv + (o)).rgb
  float lu(vec3 c) { return dot(c / (1.0 + c), vec3(0.3, 0.59, 0.11)); }
  vec3 smoothEdge(vec2 uv) {
    vec3 m = T(0.0); vec2 s = vec2(px.x, -px.y);
    float a = lu(T(-px)), b = lu(T(s)), c = lu(T(-s)), d = lu(T(px)), e = lu(m);
    float lo = min(e, min(min(a, b), min(c, d))), hi = max(e, max(max(a, b), max(c, d)));
    if (hi - lo < max(0.03, hi * 0.125)) return m;
    vec2 g = vec2(c + d - a - b, a + c - b - d);
    g = clamp(g / (min(abs(g.x), abs(g.y)) + max((a + b + c + d) * 0.03, 0.008)), -8.0, 8.0) * px;
    vec3 p = 0.5 * (T(-g / 6.0) + T(g / 6.0)), q = p * 0.5 + 0.25 * (T(-g * 0.5) + T(g * 0.5));
    float l = lu(q);
    return l < lo || l > hi ? p : q;
  }
  float viewZ(float d) { float z = d * 2.0 - 1.0; return 2.0 * near * far / (far + near - z * (far - near)); }
  void main() {
    #ifdef EDGE
    vec3 c = smoothEdge(vUv);
    #else
    vec3 c = texture2D(tScene, vUv).rgb;
    #endif
    if (useAO > 0.5) {
      float ao = (texture2D(tAO, vUv + vec2(aoPx.x, 0.0)).r + texture2D(tAO, vUv - vec2(aoPx.x, 0.0)).r + texture2D(tAO, vUv + vec2(0.0, aoPx.y)).r + texture2D(tAO, vUv - vec2(0.0, aoPx.y)).r) * 0.25;
      c *= mix(1.0, ao, useAO);
    }
    float z = viewZ(texture2D(tDepth, vUv).x);
    float coc = max(smoothstep(max(focus * 1.8, 40.0), max(focus * 7.0, 300.0), z), smoothstep(focus * 0.5, focus * 0.2, z) * 0.45);
    coc = max(coc, (smoothstep(0.66, 1.0, vUv.y) * 0.8 + smoothstep(0.08, 0.0, vUv.y) * 0.35) * tilt) * dof;
    c = mix(c, texture2D(tH2, vUv).rgb, smoothstep(0.0, 0.5, coc));
    c = mix(c, texture2D(tH4, vUv).rgb, smoothstep(0.45, 1.0, coc));
    c += texture2D(tBloom, vUv).rgb * bloom;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = max(mix(vec3(l), c, sat), 0.0) * balance;
    vec2 q = vUv - 0.5;
    c *= 1.0 - vignette * smoothstep(0.25, 0.85, dot(q, q) * 2.2);
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/**
 * The chain for `renderer`. opts: {phone}. Returns {render(scene, camera, focus, labels), setSize(w, h), setNight(f),
 * dispose()}; focus = the camera's distance to the player (m), labels = draw layer 1 after the chain.
 */
export function postChain(renderer, { phone = false } = {}) {
  const tri = new BufferGeometry();
  tri.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const quad = new Mesh(tri), cam = new OrthographicCamera();
  quad.frustumCulled = false;
  const mat = (frag, u, o = {}) => new ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms: u, depthTest: false, depthWrite: false, blending: NoBlending, ...o });
  const rt = (o = {}) => new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, ...o });
  const useAO = !phone;
  // 2x multisampling keeps thin lines whole (a stop line 50 m off broke into dashes with the edge smoothing alone); the
  // composite smooths the rest (COMP smoothEdge). 4x on this half-float target was ~150 MB of GPU memory on a Retina view
  const sceneRT = rt({ depthBuffer: true, samples: phone ? 0 : 2 });
  sceneRT.depthTexture = new DepthTexture(1, 1, UnsignedIntType);
  sceneRT.depthTexture.minFilter = sceneRT.depthTexture.magFilter = NearestFilter;
  const aoRT = useAO ? rt({ type: UnsignedByteType }) : null;
  const h2 = rt(), h4 = rt(), b8 = rt(), b16 = rt(), b32 = rt();
  const down = mat(DOWN, { src: { value: null }, px: { value: new Vector2() }, thr: { value: 0 } });
  const up = mat(UP, { src: { value: null }, px: { value: new Vector2() } }, { blending: AdditiveBlending });
  const ao = mat(AO, { tDepth: { value: sceneRT.depthTexture }, projInv: { value: new Matrix4() }, res: { value: new Vector2() }, radius: { value: 1.4 }, py: { value: 1 } });
  const comp = mat(COMP, {
    tScene: { value: sceneRT.texture }, tDepth: { value: sceneRT.depthTexture }, tAO: { value: aoRT?.texture || null }, tH2: { value: h2.texture }, tH4: { value: h4.texture }, tBloom: { value: b8.texture },
    aoPx: { value: new Vector2() }, useAO: { value: useAO ? 0.85 : 0 }, near: { value: 0.5 }, far: { value: 1000 }, focus: { value: 16 }, dof: { value: phone ? 0.7 : 1 }, bloom: { value: 0.6 },
    sat: { value: 0.94 }, balance: { value: new Color(1.02, 1, 0.97) }, vignette: { value: 0.28 }, tilt: { value: 1 }, px: { value: new Vector2() },
  }, { defines: phone ? {} : { EDGE: 1 } });
  const pass = (m, target) => { quad.material = m; renderer.setRenderTarget(target); renderer.render(quad, cam); };
  const downTo = (src, target, thr = 0) => { down.uniforms.src.value = src.texture; down.uniforms.px.value.set(0.5 / src.width, 0.5 / src.height); down.uniforms.thr.value = thr; pass(down, target); };
  const upTo = (src, target) => { up.uniforms.src.value = src.texture; up.uniforms.px.value.set(1 / src.width, 1 / src.height); const a = renderer.autoClear; renderer.autoClear = false; pass(up, target); renderer.autoClear = a; };
  let thr = 1.6, aoOn = useAO, bloomK = 1, nf = 0;
  return {
    /** The look (look/shade.js): ao on/off (desktop only), dof strength, tilt = the miniature's top/bottom blur, bloom
     * scale, vignette. Values left out are kept. */
    setFx({ ao, dof, tilt, bloom, vignette } = {}) {
      if (ao != null) { aoOn = useAO && ao; comp.uniforms.useAO.value = aoOn ? 0.85 : 0; }
      if (dof != null) comp.uniforms.dof.value = dof;
      if (tilt != null) comp.uniforms.tilt.value = tilt;
      if (bloom != null) { bloomK = bloom; this.setNight(nf); }
      if (vignette != null) comp.uniforms.vignette.value = vignette;
    },
    setSize(w, h) {
      const pr = renderer.getPixelRatio(), W = Math.max(1, Math.round(w * pr)), H = Math.max(1, Math.round(h * pr));
      sceneRT.setSize(W, H);
      const s = (k) => [Math.max(1, Math.round(W / k)), Math.max(1, Math.round(H / k))];
      aoRT?.setSize(...s(2)); h2.setSize(...s(2)); h4.setSize(...s(4)); b8.setSize(...s(8)); b16.setSize(...s(16)); b32.setSize(...s(32));
      comp.uniforms.px.value.set(1 / W, 1 / H);
      ao.uniforms.res.value.set(...s(2)); comp.uniforms.aoPx.value.set(1 / s(2)[0], 1 / s(2)[1]);
    },
    /** f = 0 day … 1 night: bloom for the lights, a cooler balance. */
    setNight(f) {
      nf = f;
      thr = 1.6 - f * 0.85;
      comp.uniforms.bloom.value = (0.35 + f * 0.75) * bloomK;
      comp.uniforms.balance.value.setRGB(1.03 - f * 0.08, 1, 0.96 + f * 0.1);
      comp.uniforms.sat.value = 0.94 + f * 0.08;
    },
    render(scene, camera, focus, labels = true) {
      const bg = scene.background;
      camera.layers.set(0);
      renderer.setRenderTarget(sceneRT); renderer.render(scene, camera);
      if (aoRT && aoOn) {
        ao.uniforms.projInv.value.copy(camera.projectionMatrixInverse); ao.uniforms.py.value = camera.projectionMatrix.elements[5];
        pass(ao, aoRT);
      }
      downTo(sceneRT, h2); downTo(h2, h4); downTo(h4, b8, thr); downTo(b8, b16); downTo(b16, b32);
      upTo(b32, b16); upTo(b16, b8);
      comp.uniforms.near.value = camera.near; comp.uniforms.far.value = camera.far; comp.uniforms.focus.value = Math.max(3, focus);
      pass(comp, null);
      if (labels) { // the labels, sharp, over the chain (no clear, no sky, no second shadow pass)
        const ac = renderer.autoClear, sm = renderer.shadowMap.autoUpdate;
        renderer.autoClear = false; renderer.shadowMap.autoUpdate = false; scene.background = null;
        camera.layers.set(1); renderer.render(scene, camera);
        renderer.autoClear = ac; renderer.shadowMap.autoUpdate = sm; scene.background = bg;
      }
      camera.layers.enableAll();
    },
    dispose() { for (const x of [sceneRT, aoRT, h2, h4, b8, b16, b32, down, up, ao, comp, tri]) x?.dispose(); sceneRT.depthTexture.dispose(); },
  };
}
