// The one sky of the 3D (the role-play, the flight down to it, the 2.5D street): a gradient by the hour, stars and the moon's
// disc, high wisps, modelled cumulus, an overcast deck. Everything is computed here, nothing downloaded.
//   clouds  heaps of puffs, marched once into one half-float picture of the whole sky (a heap a frame, again as the sun
//           moves on or the cover changes; the new picture fades in over the old), then one texture read a pixel, in the
//           dome and in every water that mirrors it
//   water   the country's water also mirrors hills, trees and houses, out of the frame itself (SSR in post.js, by the mask in alpha)
//   grass   blades lit through by the sun (BACKLIT)
import { Color, HalfFloatType, LinearFilter, Mesh, CustomBlending, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, PlaneGeometry, RepeatWrapping, ShaderMaterial, Vector3, Vector4, WebGLRenderTarget } from "../../../vendor/three/three.module.js";

const col = (c) => ({ value: new Color(c) });
/** The sky's state, one for every shader that draws or mirrors it (set by systems/sky.js; until then a plain day, as on the 2.5D map): colours at the zenith, the middle and
 *  the horizon; sun = the disc in the sky (the moon at night); cov 0 … 1; drift in turns; a → b the two cloud pictures; mask = 1
 *  while the post chain mirrors the frame in the water. */
export const SKYU = { skTop: col("#86aed4"), skMid: col("#b4c8da"), skHor: col("#e2e4df"), skSun: { value: new Vector3(0.34, 0.91, 0.23) }, skSunC: col("#fff1d6"), skNight: { value: 0 }, skCov: { value: 0 }, skDrift: { value: 0 },
  skA: { value: null }, skB: { value: null }, skMix: { value: 0 }, skOn: { value: 0 }, skMask: { value: 0 } };
const TURN = 6e-5; // turns a second of the clouds round the eye: about 8 m/s at 20 km. ponytail: the whole sky turns; per-heap wind when somebody watches one cloud for long

/** GLSL: lookSky(direction). The cloud picture's u = azimuth, v = the root of the height. */
export const SKY_GLSL = `uniform vec3 skTop; uniform vec3 skMid; uniform vec3 skHor; uniform vec3 skSun; uniform vec3 skSunC; uniform float skNight; uniform float skCov; uniform float skDrift; uniform sampler2D skA; uniform sampler2D skB; uniform float skMix; uniform float skOn; uniform float skMask;
float skH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float skN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(skH(i), skH(i + vec2(1.0, 0.0)), f.x), mix(skH(i + vec2(0.0, 1.0)), skH(i + 1.0), f.x), f.y); }
vec3 lookSky(vec3 d) {
  float h = clamp(d.y, 0.0, 1.0), s = max(dot(d, skSun), 0.0), clear = 1.0 - smoothstep(0.55, 0.95, skCov);
  vec3 c = mix(skHor, skMid, 1.0 - exp(-h * 9.0)); c = mix(c, skTop, smoothstep(0.08, 0.85, h));
  if (skNight > 0.01) { // stars, each a soft point; the moon a disc twice its size
    vec3 gs = d * 260.0, q = floor(gs), f = fract(gs) - 0.5; float st = fract(sin(dot(q, vec3(12.99, 78.23, 37.71))) * 43758.5);
    c += vec3(0.92, 0.95, 1.0) * step(0.9965, st) * smoothstep(0.28, 0.04, length(f)) * (0.45 + 0.55 * fract(st * 91.7)) * skNight * smoothstep(0.05, 0.4, h) * clear;
    c += skSunC * smoothstep(0.99994, 0.99997, s) * 2.0 * skNight * clear;
  }
  c += skSunC * (pow(s, 9.0) * 0.16 + pow(s, 900.0) * 6.0) * (1.0 - 0.93 * skNight) * mix(0.35, 1.0, clear);
  vec2 q = d.xz / (h + 0.22) + skDrift * 60.0; // (thin high wisps, drawn out by the wind)
  float w = skN(q * vec2(1.1, 3.4) + skN(q * 2.3) * 1.3) * 0.55 + skN(q * vec2(4.0, 11.0) + 7.0) * 0.28 + skN(q * vec2(9.0, 21.0)) * 0.17;
  c = mix(c, mix(skHor * 1.02, vec3(0.95, 0.98, 1.05), smoothstep(0.5, 0.8, skHor.b)), smoothstep(0.60, 0.86, w) * smoothstep(0.10, 0.3, h) * 0.34);
  if (skOn > 0.5) { vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5 + skDrift, sqrt(h)); vec4 k = textureLod(skA, uv, 0.0); if (skMix > 0.0) k = mix(k, textureLod(skB, uv, 0.0), skMix); c = c * (1.0 - k.a) + k.rgb; }
  if (clear < 1.0) { vec2 g = d.xz / (h + 0.14) * 0.9 + skDrift * 90.0; float n = skN(g) * 0.5 + skN(g * 2.3 + 5.0) * 0.32 + skN(g * 5.1) * 0.18; c = mix(c, mix(skHor, skMid, 0.45) * mix(0.72, 1.12, n), (1.0 - clear) * 0.94); } // (the deck of a grey day)
  return mix(skHor, c, mix(1.0, smoothstep(0.0, 0.09, d.y), max(skNight, 1.0 - clear))); // (under a grey deck the far hills fade into the haze's colour, not into flat white shapes before a darker sky; at night the haze over the land and the sky meet in one colour: seen from above, the clouds' dark feet drew a line there)
}
`;

/** The day's clear air (sky.js, the fog): the near kilometre stays itself, each farther range is bluer and paler; opaque where the drawn world ends. */
// (from where the haze begins: at once for a walker; the flight's long lens stands kilometres off a picture that is as clear as the map's)
export const AIR_GLSL = `
  #ifndef FOG_EXP2
  float airDay = smoothstep(0.2, 0.45, fogLuma); if (airDay > 0.0) { float airF = airDay * (1.0 - exp(-pow(max(0.0, vFogDepth - fogNear) / 5200.0, 1.25))); float airE = smoothstep(0.82, 1.0, fogU); fogCol = mix(fogColor * vec3(0.50, 0.70, 0.93), fogCol, max(airF * 0.8, airE)); fogFactor = max(airF, airE); }
  #endif
`;
/** Blades lit through: against the sun the light a blade lets out is brighter, warmer, greener (only where the sun reaches). */
export const BACKLIT = (glsl) => glsl.replace("void main() {", "uniform vec3 skSun; uniform float skNight;\nvoid main() {").replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
{ float b = max(dot(normalize(-vViewPosition), (viewMatrix * vec4(skSun, 0.0)).xyz), 0.0); reflectedLight.directDiffuse *= 1.0 + vec3(1.15, 1.3, 0.35) * (0.12 + 0.9 * b * b * b) * (1.0 - skNight); }`);

export const skClock = { value: 0 }; // s: the small waves
/** Open water away from a shore: one rule for the sea under everything, the street tiles' water (mirror) and the scene's own, which goes over into it
 *  (world/materials.js waterMat). P: the place, V: the way the eye looks, far: how far off, mir: how much of it is mirror. After SKY_GLSL. */
export const OPEN_WATER = `uniform float skClock;
// The sea seen from above: waves 11, 45 and 190 m long before one wind, each at the pace of its length, drawn only while a pixel is
// well under its size, and gusts that darken the water in wide patches. How bright the water is by them, about 1.
float swell(vec2 at) {
  float px = max(length(dFdx(at)), length(dFdy(at))), s = 0.0, L = 11.0; vec2 p = vec2(dot(at, vec2(0.86, 0.51)), dot(at, vec2(-0.51, 0.86)));
  for (int i = 0; i < 3; i++) { // (the longest first to fade in on the way down, the shortest last)
    vec2 q = (p - vec2(skClock * 1.25 * sqrt(L), 0.0)) / (L * vec2(1.0, 2.4));
    s += (skN(q) - skN(q + vec2(0.35, 0.1))) * (1.0 - smoothstep(0.12, 0.35, px / L)); L *= 4.15;
  }
  return 1.0 + 0.34 * s + 0.16 * (skN(p / vec2(420.0, 900.0) - skClock * 0.004) - 0.5) * (1.0 - smoothstep(60.0, 200.0, px));
}
vec3 openWater(vec3 P, vec3 V, float far, out float mir) {
  float f = 1.0 / (1.0 + far * 0.05);
  vec2 W = mod(P.xz, 512.0), A = W * vec2(0.55, 1.0) + skClock * 0.3, B = W * vec2(2.3, 3.7) - skClock * 0.28; // (far from the map's middle a float has no room left for a wave)
  vec2 g = (vec2(skN(A) - skN(A + vec2(0.4, 0.0)), skN(A) - skN(A + vec2(0.0, 0.4))) + 0.5 * vec2(skN(B) - skN(B + vec2(0.4, 0.0)), skN(B) - skN(B + vec2(0.0, 0.4)))) * 0.3 * f;
  vec3 n = normalize(vec3(g.x, 1.0, g.y)), R = reflect(V, n); R.y = abs(R.y);
  mir = 0.05 + 0.95 * pow(1.0 - max(dot(n, -V), 0.0), 3.0); // (steeper than bare Fresnel: small waves turn their faces to the eye)
  return mix(vec3(0.045, 0.125, 0.105) * (0.6 + 0.8 * skSunC) * (1.0 - 0.85 * skNight), mix(lookSky(R), mix(skHor, skMid, smoothstep(0.0, 0.5, R.y + 0.15)), 0.7 * (1.0 - f)), mir) * swell(P.xz); // (farther out the waves are smaller than a pixel: they mix the sky, and no cloud stands in them)
}`;
/** A flat water layer (the street tiles' lakes and rivers, the country's river strips) that mirrors the sky; post.js SSR adds the shores. */
export function mirror(m) {
  const was = m.onBeforeCompile, key = m.customProgramCacheKey.call(m);
  m.onBeforeCompile = (s, r) => {
    was.call(m, s, r); Object.assign(s.uniforms, SKYU, { skClock });
    s.fragmentShader = s.fragmentShader.replace("void main() {", SKY_GLSL + OPEN_WATER + "\nvoid main() {").replace("#include <opaque_fragment>", `float lkMir = 0.0;
  outgoingLight = openWater(cameraPosition + (vec4(-vViewPosition, 0.0) * viewMatrix).xyz, normalize((vec4(-vViewPosition, 0.0) * viewMatrix).xyz), length(vViewPosition), lkMir);
#include <opaque_fragment>
gl_FragColor.a *= 1.0 - lkMir * skMask * step(0.99, gl_FragColor.a);`);
  };
  m.customProgramCacheKey = () => `${key}|mirror2`;
  return m;
}

// --- the clouds: heaps of puffs, km, the eye at 0 ----------------------------------------------------------------------
const W = 4096, H = 640, NP = 14; // (two pictures of 20 MB)
const rnd = (seed) => () => { seed = Math.imul(seed ^ (seed >>> 15), 1 | seed); seed ^= seed + Math.imul(seed ^ (seed >>> 7), 61 | seed); return ((seed ^ (seed >>> 14)) >>> 0) / 4294967296; };
/** The heaps [{p: [Vector4 x, y, z, r], c: Vector4 bounding ball, base, k: size}], the farthest first. Pure. */
export function heaps(cover = 0.3) {
  const R = rnd(1993), out = [], n = Math.round(cover * 40); // (the seed: no two great towers side by side)
  for (let i = 0; i < n; i++) {
    const big = i < 6, high = !big && i < 9, mid = !big && !high && i < 16, a = big ? (i + 0.2 + 0.6 * R()) / 6 * 6.2832 : high ? (i + 0.3 + 0.4 * R()) / 3 * 6.2832 : R() * 6.2832;
    const D = big ? 17 + 13 * R() : high ? 8.5 + 2.5 * R() : mid ? 13 + 14 * R() : 4 + 9 * R(), k = big ? 1.9 + 1.0 * R() : high ? 1.15 + 0.3 * R() : mid ? 0.7 + 0.5 * R() : 0.22 + 0.25 * R(); // (km away, the size)
    const base = 1.1 + 0.15 * R(), cx = Math.cos(a) * D, cz = Math.sin(a) * D, tall = big ? 1.5 + 0.9 * R() : high ? 1.7 + 0.5 * R() : 0.9 + 0.7 * R(), p = [];
    const lean = [(R() - 0.5) * 0.5, (R() - 0.5) * 0.5];
    for (let j = 0; j < NP; j++) {
      const f = j < 6 ? 0 : (j - 5) / (NP - 6), t = R() * 6.2832, sp = j < 6 ? 0.9 + 1.5 * R() : (1 - 0.55 * f) * 1.05 * R(), r = k * (j < 6 ? 0.5 + 0.35 * R() : 0.72 - 0.3 * f + 0.22 * R());
      p.push(new Vector4(cx + k * (Math.cos(t) * sp + lean[0] * f * tall), base + (j < 6 ? r * 0.35 : k * tall * f * 0.95 + r * 0.2), cz + k * (Math.sin(t) * sp + lean[1] * f * tall), r));
    }
    const c = new Vector3(); for (const q of p) c.add(new Vector3(q.x, q.y, q.z)); c.multiplyScalar(1 / NP);
    out.push({ p, base, k, D, c: new Vector4(c.x, c.y, c.z, Math.max(...p.map((q) => Math.hypot(q.x - c.x, q.y - c.y, q.z - c.z) + q.w)) + 0.35 * k) });
  }
  return out.sort((a, b) => b.D - a.D);
}
const MARCH = `precision highp float; varying vec2 vUv; uniform vec4 P[${NP}]; uniform vec4 ball; uniform float base; uniform float k; uniform vec3 sun; uniform vec3 sunC; uniform vec3 up; uniform vec3 low; uniform vec3 hor;
vec3 h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float cell(vec3 p) { vec3 i = floor(p), f = fract(p); float m = 1.0; for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) { vec3 o = vec3(x, y, z), r = o + h3(i + o) - f; m = min(m, dot(r, r)); } return sqrt(m); }
float heap(vec3 p) { float d = 1e3; for (int i = 0; i < ${NP}; i++) { float e = length((p - P[i].xyz) * vec3(1.0, 1.08, 1.0)) - P[i].w; float h = clamp(0.5 + 0.5 * (d - e) / (0.16 * k), 0.0, 1.0); d = mix(d, e, h) - 0.16 * k * h * (1.0 - h); } return max(d, base - p.y); }
// the signed distance (km, < 0 inside) with the billows on it: round heads outwards, creases between them
float cloud(vec3 p, int oct) {
  float d = heap(p); if (d > 0.45 * k) return d - 0.2 * k;
  vec3 q = p / k; float b = (cell(q * 1.9) - 0.45) * 0.42; b += (cell(q * 4.3 + 3.1) - 0.45) * 0.2;
  if (oct > 2) { b += (cell(q * 9.7 + 7.7) - 0.45) * 0.095; b += (cell(q * 21.0 + 1.7) - 0.45) * 0.045; }
  return d + b * k * smoothstep(-0.02, 0.25, (p.y - base) / k + 0.1);
}
void main() {
  float az = (vUv.x - 0.5) * 6.2831853, y = vUv.y * vUv.y, c = sqrt(max(1.0 - y * y, 0.0)); vec3 rd = vec3(cos(az) * c, y, sin(az) * c);
  float b = dot(rd, ball.xyz), q = b * b - dot(ball.xyz, ball.xyz) + ball.w * ball.w; if (q < 0.0 || b < 0.0) discard;
  float s = sqrt(q), t = max(b - s, 0.0), end = b + s, T = 1.0; vec3 col = vec3(0.0); float mu = dot(rd, sun), first = 0.0;
  float soft = 0.05 * k;
  for (int i = 0; i < 110 && t < end && T > 0.02; i++) {
    vec3 p = rd * t; float d = cloud(p, 4);
    if (d < 0.0) {
      if (first == 0.0) first = t;
      float den = smoothstep(0.0, soft * 2.0, -d) * 7.0 / k, st = 0.045 * k, a = 1.0 - exp(-den * st);
      float tau = 0.0, l = 0.07 * k; vec3 lp = p; for (int j = 0; j < 6; j++) { lp += sun * l; tau += smoothstep(0.05 * k, -0.12 * k, cloud(lp, 2)) * l; l *= 1.6; }
      tau *= 3.4 / k;
      float hg = clamp((p.y - base) / (2.2 * k), 0.0, 1.0), crease = smoothstep(0.0, 0.22 * k, -heap(p));
      float lit = 0.80 * exp(-tau) + 0.20 * exp(-tau * 0.22); lit *= 1.0 + 0.9 * pow(max(mu, 0.0), 8.0);
      vec3 e = sunC * lit * mix(1.0, 0.72, crease) + mix(low, up, 0.25 + 0.75 * hg) * mix(1.0, 0.6, crease);
      col += T * a * e; T *= 1.0 - a; t += st;
    } else t += max(d * 0.75, 0.02 * k);
  }
  float A = 1.0 - T; if (A < 0.004) discard;
  float air = 1.0 - exp(-first / 62.0); air = mix(air, 1.0, (1.0 - smoothstep(0.0, 0.055, rd.y)) * 0.75); // (the far heaps in the air's light, their feet in the haze)
  gl_FragColor = vec4(mix(col, hor * A, air), A);
}`;
/** createClouds(renderer) → {set(light, now), step(t), dispose()}: light {key, sunDir, sunC, up, low, hor, cover}; step, every
 *  frame: one heap into the next picture, then its fading in (at once with now). */
export function createClouds(renderer) {
  const mk = () => { const t = new WebGLRenderTarget(W, H, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false }); t.texture.wrapS = RepeatWrapping; return t; };
  let a = null, b = null, todo = null, want = null, key = "", fadeT = null, turn = 0;
  const cam = new OrthographicCamera(), m = new ShaderMaterial({ fragmentShader: MARCH, depthTest: false, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor,
    vertexShader: "uniform vec4 rect; uniform float off; varying vec2 vUv; void main() { vec2 p = mix(rect.xy, rect.zw, uv); vUv = p; gl_Position = vec4((p + vec2(off, 0.0)) * 2.0 - 1.0, 0.0, 1.0); }",
    uniforms: { rect: { value: new Vector4() }, off: { value: 0 }, P: { value: [] }, ball: { value: new Vector4() }, base: { value: 1 }, k: { value: 1 }, sun: { value: new Vector3() }, sunC: { value: new Vector3() }, up: { value: new Vector3() }, low: { value: new Vector3() }, hor: { value: new Vector3() } } });
  const quad = new Mesh(new PlaneGeometry(1, 1), m), was = new Color(), v = (y) => Math.sqrt(Math.max(0, Math.min(1, y))); quad.frustumCulled = false;
  const into = (rt, draw) => { const r0 = renderer.getRenderTarget(), ac = renderer.autoClear, ca = renderer.getClearAlpha(); renderer.getClearColor(was); renderer.autoClear = false; renderer.setRenderTarget(rt); draw(); renderer.setRenderTarget(r0); renderer.setClearColor(was, ca); renderer.autoClear = ac; };
  function heap(h) {
    const u = m.uniforms, D = Math.hypot(h.c.x, h.c.z), az = Math.atan2(h.c.z, h.c.x) / 6.2831853 + 0.5, da = Math.asin(Math.min(0.99, h.c.w / D)) / 6.2831853;
    u.P.value = h.p; u.ball.value.copy(h.c); u.base.value = h.base; u.k.value = h.k;
    u.rect.value.set(az - da, v((h.c.y - h.c.w) / Math.hypot(D + h.c.w, h.c.y)), az + da, v((h.c.y + h.c.w) / Math.hypot(Math.max(0.1, D - h.c.w), h.c.y + h.c.w)));
    for (const o of [0, az - da < 0 ? 1 : az + da > 1 ? -1 : null]) if (o != null) { u.off.value = o; renderer.render(quad, cam); }
  }
  return {
    set(light) { if (light.key !== key) { key = light.key; want = light; } },
    step(t) {
      turn = (t * TURN) % 1; SKYU.skDrift.value = turn; skClock.value = t % 3600;
      if (fadeT != null) { // the new picture over the old
        SKYU.skMix.value = Math.min(1, (t - fadeT) / 5);
        if (SKYU.skMix.value === 1) { [a, b] = [b, a]; SKYU.skA.value = a.texture; SKYU.skB.value = b.texture; SKYU.skMix.value = 0; fadeT = null; }
        return;
      }
      if (want) {
        const u = m.uniforms, th = turn * 6.2831853, { x, y, z } = want.sunDir, c = Math.cos(th), s = Math.sin(th);
        u.sun.value.set(x * c - z * s, y, x * s + z * c); // (the light in the picture's own, turned frame)
        for (const n of ["sunC", "up", "low", "hor"]) u[n].value.set(want[n].r, want[n].g, want[n].b);
        todo = heaps(want.cover); want = null; b ||= mk(); into(b, () => { renderer.setClearColor(0, 0); renderer.clear(); });
      }
      if (!todo) return;
      if (todo.length) { const h = todo.shift(); into(b, () => heap(h)); return; }
      todo = null;
      if (a) fadeT = t; else { a = b; b = null; SKYU.skA.value = SKYU.skB.value = a.texture; SKYU.skOn.value = 1; }
      if (b) SKYU.skB.value = b.texture;
    },
    dispose() { if (a && SKYU.skA.value === a.texture) { SKYU.skOn.value = SKYU.skMix.value = 0; SKYU.skA.value = SKYU.skB.value = null; } a?.dispose(); b?.dispose(); m.dispose(); quad.geometry.dispose(); },
  };
}

// --- post: water that mirrors the frame ----------------------------------------------------------
/** GLSL for post.js COMP: c = the pixel with what the water at it mirrors. alpha of the scene < 1 = water (1 − alpha = its mirror's weight). */
export const SSR = `
  { float wetA = 1.0 - texture2D(tScene, vUv).a;
    if (wetA > 0.02) {
      vec4 q = projInv * vec4(vUv * 2.0 - 1.0, texture2D(tDepth, vUv).x * 2.0 - 1.0, 1.0); vec3 P = q.xyz / q.w, V = normalize(P);
      vec3 R = normalize(reflect(V, normalize(skUp))); float st = max(0.35, -P.z * 0.035), hit = 0.0, t = st * (0.4 + 0.6 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))); vec2 uvH = vUv;
      for (int i = 0; i < 40; i++) {
        vec3 S = P + R * t; vec4 k = proj * vec4(S, 1.0); vec2 uv = k.xy / k.w * 0.5 + 0.5; if (k.w <= 0.0 || uv.x < 0.0 || uv.x > 1.0 || uv.y > 1.0 || uv.y < 0.0) break;
        float dz = -S.z - viewZ(texture2D(tDepth, uv).x);
        if (dz > 0.0 && dz < st * 2.2 + 0.04 * -S.z) { float lo = t - st, hi = t; for (int j = 0; j < 5; j++) { float m = 0.5 * (lo + hi); vec4 km = proj * vec4(P + R * m, 1.0); vec2 um = km.xy / km.w * 0.5 + 0.5; if (P.z * -1.0 - R.z * m > viewZ(texture2D(tDepth, um).x)) { hi = m; uvH = um; } else lo = m; } hit = 1.0; break; }
        st *= 1.13; t += st;
      }
      if (hit > 0.5 && texture2D(tDepth, uvH).x < 0.99999) { vec4 m = texture2D(tScene, uvH + vec2(sin(vUv.y * 900.0) * 0.0006, 0.0)); float edge = smoothstep(0.0, 0.06, uvH.x) * smoothstep(1.0, 0.94, uvH.x) * smoothstep(1.0, 0.9, uvH.y); c = mix(c, safeFin(m.rgb) * 0.82, wetA * edge); }
    } }`;
