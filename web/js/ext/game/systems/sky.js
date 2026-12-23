// The sky: a hemisphere light, a low sun with one soft shadow that follows the player (its box snapped to the shadow
// map's texels), the sky dome, the see-through hole's eye; light by the hour in Vietnam (UTC+7): the sun's arc, a warm
// dusk, a blue night; the live weather (core/clock.js weatherAt → mode.js): rain streaks and an overcast sky.
import { Color, DirectionalLight, HemisphereLight, Object3D, ShaderChunk, Vector3 } from "../../../vendor/three/three.module.js";
import { SunLight } from "../../../vendor/three/addons/lights/SunLight.js";
import { register } from "../registry.js";
import { createRain } from "../rain.js";
import { skyDome, HOLE, NIGHT, RAINU, SUNU } from "../world/materials.js";
import { KIT_NIGHT } from "../assets.js";
export { RAINU };

/** three's light loops (lights_fragment_begin) without the work for lights that do not reach the pixel. */
export const skipDark = (glsl) => glsl.replaceAll("RE_Direct( directLight,", "if ( directLight.visible ) RE_Direct( directLight,")
  .replace("( directLight.visible && receiveShadow ) ? getSunShadow(", "( directLight.visible && receiveShadow && dot( geometryNormal, directLight.direction ) > 0.0 ) ? getSunShadow(");

/** three's soft shadow (5 taps on a disk turned by a per-pixel noise, meant for a temporal filter this chain does not
 * have: the penumbra came out as grain, and ten sines a pixel) as 4 fixed taps of the same radius, each the hardware's own 2 × 2 blend. */
export const steadyPcf = (glsl) => glsl.replace(/float phi = interleavedGradientNoise\( gl_FragCoord\.xy \) \* PI2;\s*shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy[\s\S]*?\) \* 0\.2;/,
  `shadow = 0.25 * ( ${[[0.35, 0.85], [-0.85, 0.35], [-0.35, -0.85], [0.85, -0.35]].map(([x, y]) => `texture( shadowMap, vec3( shadowCoord.xy + vec2( ${x}, ${y} ) * radius, shadowCoord.z ) )`).join(" + ")} );`);

/** three's cascaded sun shadow without its loop: a pixel picks its cascade, and takes the next one's too only in the band
 * where they fade into each other: the same picture. The loop over all three cost a third of the frame's drawing on Metal
 * (1080p: 25 → 17 ms; 1440p: 34 → 21 ms), however few samples it took. */
export const oneCascade = (glsl) => glsl.replace(/float shadow = 1\.0;\s*for \( int i = SUN_LIGHT_CASCADES - 1; i >= 0; i -- \) \{[\s\S]*?\breturn shadow;/, () => {
  const at = (i) => `getShadow( shadowMap, sunLightShadow.shadowMapSize, sunLightShadow.shadowIntensity, sunLightShadow.shadowBias, sunLightShadow.shadowRadius, sunShadowMatrix[ cascadeOffset + ${i} ] * shadowWorldPosition )`;
  return `int i = viewDepth < sunShadowCascade[ cascadeOffset ].y ? 0 : viewDepth < sunShadowCascade[ cascadeOffset + 1 ].y ? 1 : 2;
      vec4 cascade = sunShadowCascade[ cascadeOffset + i ];
      if ( viewDepth >= cascade.y ) return 1.0;
      float shadow = ${at("i")};
      if ( viewDepth > cascade.z ) shadow = mix( shadow, i < 2 ? ${at("i + 1")} : 1.0, smoothstep( cascade.z, cascade.y, viewDepth ) );
      return shadow;`;
});

/** Exponential Height Fog + Aerial Perspective (Rayleigh cool distance scatter + sun-directional Mie forward scatter),
 *  installed once into Three's fog chunks while strictly preserving scene.fog.near / scene.fog.far on THREE.Fog. */
let fogInstalled = false;
function installFog() {
  if (fogInstalled) return;
  fogInstalled = true;
  // a light that gives a pixel nothing costs it nothing: the street lamps stay in the scene at 0 by day (lamps.js, so dusk
  // never recompiles) and were shaded in full, and faces turned from the sun still took its shadow map's samples
  // (together about a third of a 1080p frame's drawing, which the resolution scaler then paid for in blur)
  ShaderChunk.lights_fragment_begin = skipDark(ShaderChunk.lights_fragment_begin);
  ShaderChunk.shadowmap_pars_fragment = oneCascade(steadyPcf(ShaderChunk.shadowmap_pars_fragment));
  ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogMv;
  varying float vFogY;
#endif`;
  ShaderChunk.fog_vertex = `#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogMv = mvPosition.xyz;
  vFogY = cameraPosition.y + dot( viewMatrix[ 1 ].xyz, mvPosition.xyz );
#endif`;
  ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogMv;
  varying float vFogY;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`;
  ShaderChunk.fog_fragment = `#ifdef USE_FOG
  float fogU = 0.0;
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
    fogU = fogFactor;
  #else
    fogU = clamp( ( vFogDepth - fogNear ) / max( fogFar - fogNear, 1.0 ), 0.0, 1.0 );
    float fogYa = max( cameraPosition.y, 0.0 );
    float fogYb = max( vFogY, 0.0 );
    float fogDy = fogYb - fogYa;
    float fogRho = abs( fogDy ) > 0.05 ? ( exp( -0.0035 * fogYa ) - exp( -0.0035 * fogYb ) ) / ( 0.0035 * fogDy ) : exp( -0.0035 * 0.5 * ( fogYa + fogYb ) );
    float fogSs = smoothstep( 0.0, 1.0, fogU );
    float fogFactor = clamp( mix( fogSs * mix( 0.65, 1.05, fogRho ), 1.0, fogU * fogU * fogU * fogU ), 0.0, 1.0 );
  #endif
  vec3 fogCol = fogColor;
  float fogLuma = dot( fogColor, vec3( 0.2126, 0.7152, 0.0722 ) );
  float fogAerial = smoothstep( 0.15, 0.85, fogU );
  float fogHorFade = 1.0 - smoothstep( 0.65, 1.0, fogU );
  float fogRay = smoothstep( 0.06, 0.35, fogLuma ) * fogAerial * fogHorFade;
  fogCol = mix( fogCol, fogColor * vec3( 0.90, 0.97, 1.14 ), 0.18 * fogRay );
  #if NUM_SUN_LIGHTS > 0 && defined( RE_Direct )
    float fogMvLen = length( vFogMv );
    vec3 fogRayDir = fogMvLen > 1e-4 ? vFogMv / fogMvLen : vec3( 0.0, 0.0, -1.0 );
    float fogSunCos = max( dot( fogRayDir, normalize( sunLights[ 0 ].direction ) ), 0.0 );
    float fogMie = pow( fogSunCos, 6.0 ) * fogAerial * fogHorFade;
    float fogSunLuma = length( sunLights[ 0 ].color );
    vec3 fogSunTint = sunLights[ 0 ].color / max( fogSunLuma, 1e-4 );
    fogCol += fogSunTint * clamp( fogSunLuma * 0.07, 0.0, 0.16 ) * fogMie * smoothstep( 0.05, 0.3, fogLuma );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogCol, fogFactor );
#endif`;
}

/** The fog [near, far] matching 1 − (1 − smoothstep(n0, f0, z)) · e^(−k(h) z) at its 10 % and 90 % points;
 *  preserves THREE.Fog near/far for stream.js and 253_look3d_shots while driving height + aerial perspective fog. */
export function haze(n0, f0, k, h = 0) {
  const kh = k * Math.exp(-0.0035 * Math.max(0, h));
  const ss = (z) => { const x = Math.min(1, Math.max(0, (z - n0) / (f0 - n0))); return x * x * (3 - 2 * x); };
  const at = (p) => { let a = 0, b = f0; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (1 - (1 - ss(m)) * Math.exp(-kh * m) < p) a = m; else b = m; } return (a + b) / 2; };
  const z1 = at(0.1), z9 = at(0.9), span = (z9 - z1) / 0.608, near = z1 - 0.196 * span;
  return [Math.max(0, near), Math.min(f0, near + span)];
}
/** The cascaded sun's shadow range (m from the camera): past it the haze and the far tiles carry no sun shadow. */
export const SUN_FAR = 170;
// the light rig's balance (tools/regress/checks/260_light3d.py holds the look they give)
// (the day's lift is light on the surfaces, DAY_SUN and DAY_SKY, not exposure: an exposure of 1.3 lifted the sky and the
// far haze with it, into ACES's shoulder, and from 200 m up the pale far city and the haze over it went flat; 253_look3d_shots)
const KEY = 0.45, FILL = 0.15, DAY_SUN = 0.35, DAY_SKY = 0.2, MOON = 0.28, DUSK_EXP = 0.4, NIGHT_EXP = 0.2, NIGHT_SKY = "#987cb4", NIGHT_GROUND = "#4a3a34";
register("scene", { id: "sky", order: 50, at: { update: 150 }, build(w) {
  installFog();
  const { scene, camera, renderer, sky } = w;
  const hemi = new HemisphereLight("#dfeaff", "#b49a78", 1.2);
  // the sun: three's cascaded SunLight (three cascades fitted to the view: tight near the player, so people,
  // bikes and poles cast sharp shadows, mid for blocks, and the far one out to SUN_FAR for landmarks); the WebGPU path
  // keeps one directional box round the player
  const csm = !w.gpu, sun = csm ? new SunLight("#fff1d6", 2.4) : new DirectionalLight("#fff1d6", 2.4);
  const SH = csm ? Math.round(SUN_FAR / 1.6) : 65; // (systems/kit.js inShadow: the casters within SH × 1.6 of the player)
  if (csm) sun.target = new Object3D(); // (the player's spot, as the box's centre was: kit.js asks it)
  sun.castShadow = true;
  sun.shadow.mapSize.set(csm ? 1024 : 2048, csm ? 1024 : 2048);
  if (csm) { sun.shadow.camera.near = 0.5; sun.shadow.camera.far = SUN_FAR; sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.04; sun.shadow.radius = 1.5; }
  else { Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 10, far: 1400 }); sun.shadow.bias = -0.00035; sun.shadow.normalBias = 0.12; sun.shadow.radius = 2; }
  scene.add(hemi, sun, sun.target);
  const dome = skyDome(), domeU = dome.material.uniforms; scene.add(dome); // (uniforms kept: gpu.js swaps the material)
  w.markRefl?.(hemi); w.markRefl?.(sun); w.markRefl?.(sun.target); w.markRefl?.(dome);
  const sunDir = new Vector3(0.4, 0.8, 0.3), aimFwd = new Vector3();
  /** G5d: follow a point without re-planning the local life (a ride or a cruise far from the player's spot). */
  function aim(x, y, z) {
    let ax = x, ay = y;
    if (!csm && camera?.getWorldDirection) {
      camera.getWorldDirection(aimFwd);
      const fl = Math.hypot(aimFwd.x, aimFwd.z);
      if (fl > 1e-3) { ax += (aimFwd.x / fl) * 26; ay -= (aimFwd.z / fl) * 26; }
    }
    const tex = (2 * SH) / sun.shadow.mapSize.x, sx = Math.round(ax / tex) * tex, sz = Math.round(-ay / tex) * tex;
    sun.target.position.set(sx, z, sz);
    if (csm) sun.position.copy(sunDir); // (the cascaded sun is a direction; its cascades follow the camera)
    else sun.position.set(sx + sunDir.x * 600, z + sunDir.y * 600, sz + sunDir.z * 600);
  }
  function follow(x, y, z) {
    aim(x, y, z);
    dome.position.copy(camera.position);
    HOLE.uEye.value.copy(camera.position); HOLE.uFocus.value.set(x, z + 0.9, -y);
  }
  // light by the hour in Vietnam (UTC+7): the sun's arc, a warm dusk, a blue night; windows, lamps and stars at night
  const C3 = (h) => new Color(h);
  // [top, middle band, horizon] (owner 2026-12-06: a dusk of violet, pink and orange)
  const SKY = { night: [C3("#0b1428"), C3("#18223c"), C3("#2a3350")], dusk: [C3("#4f5f92"), C3("#b98aa6"), C3("#f2ac78")], noon: [C3("#4b8bd4"), C3("#83bce8"), C3("#dcecf0")] };
  const mix3 = (a, b, f) => a.map((c, i) => c.clone().lerp(b[i], f));
  // the live weather (core/clock.js weatherAt → mode.js): rain streaks and an overcast sky
  let rain = null, wx = { rain: 0, cloud: 0 }, lastHour = 12, lastWetT = null;
  w.rainLevel ??= 0; w.cloudLevel ??= 0;
  function setWeather({ rain: rl = 0, cloud = 0 } = {}) {
    const r = Math.max(0, Math.min(1, rl || 0));
    wx = { rain: r, cloud: Math.max(0, Math.min(1, cloud / 100)) };
    w.rainLevel = r;
    w.cloudLevel = wx.cloud;
    RAINU.uRain.value = r;
    if (r > 0.01 && RAINU.uWet.value < r * 0.6) RAINU.uWet.value = Math.min(1, r * 0.65);
    if (r > 0 && !rain) rain = createRain(scene, camera);
    rain?.set(r);
    return w.setDay(lastHour);
  }
  Object.assign(w, { hemi, sun, SH, dome, follow, setWeather });
  return {
    view(x, y, z) {
      aim(x, y, z);
      dome.position.copy(camera.position);
      HOLE.uEye.value.copy(camera.position); HOLE.uFocus.value.set(x, z + 0.9, -y);
    },
    update(t) {
      rain?.tick(t);
      domeU.t.value = t % 1e5; // (the clouds drift)
      RAINU.uTime.value = t % 3600;
      const dt = lastWetT == null ? 0.016 : Math.max(0, Math.min(0.1, t - lastWetT));
      lastWetT = t;
      const target = wx.rain > 0 ? Math.max(0.35, Math.min(1, 0.35 + wx.rain * 0.65)) : 0;
      const cur = RAINU.uWet.value;
      if (Math.abs(target - cur) > 1e-4) {
        const rate = target > cur ? 0.35 : 0.06; // wets in ~2-3 s, dries gradually after rain stops
        RAINU.uWet.value = target > cur ? Math.min(target, cur + dt * rate) : Math.max(target, cur - dt * rate);
      }
    },
    setDay(d) {
      const hour = d.hour;
      lastHour = hour;
      const a = ((hour - 6) / 12) * Math.PI, el = Math.sin(a);
      const day = Math.max(0, Math.min(1, el * 2.2 + 0.25)), night = 1 - Math.min(1, day * 2.5);
      sunDir.set(Math.cos(a) * 0.75, Math.max(0.18, el), -0.45).normalize();
      if (el < 0) sunDir.set(-0.35, 0.8, 0.45).normalize(); // the moon
      if (csm) sun.position.copy(sunDir);
      // the dusk window (about 17:15–18:30 in Vietnam): a low sun turns #ffb070
      const lo = el < 0 ? 0 : 1 - Math.min(1, Math.max(0, (el - 0.05) / 0.3));
      sun.color.set(el < 0 ? "#aab0e8" : "#fff0d0").lerp(new Color("#ffb070"), lo);
      const dusk = el >= 0 ? lo : Math.max(0, 1 + el / 0.12); // the low sun and the first minutes after it (the post grade warms it)
      // a strong key and a weaker sky fill by day (shadows read; the old fill flattened them), a soft moon at night;
      // the night's fill a warm purple (owner 2026-12-08: dark streets with pools of lamp light, never black or navy)
      sun.intensity = el < 0 ? MOON : (0.45 + 1.55 * day) * (1 + KEY * day) * (1 + DAY_SUN * day);
      hemi.intensity = (0.75 + 0.25 * day) * (1 - FILL * day) * (1 + DAY_SKY * day);
      hemi.color.set(el < 0 ? NIGHT_SKY : "#c8e2ff").lerp(new Color("#ffc07a"), dusk * 0.5); hemi.groundColor.set(el < 0 ? NIGHT_GROUND : "#96a374"); // (dusk: a golden sky fill; day: fresh sunlit meadow bounce)
      const [top, mid, hor] = day < 0.5 ? mix3(SKY.night, SKY.dusk, day * 2) : mix3(SKY.dusk, SKY.noon, (day - 0.5) * 2);
      const du = domeU;
      const grey = Math.max(wx.rain, wx.cloud * 0.6); // overcast: a greyer sky, a weaker sun
      if (grey > 0) { const G = new Color(el < 0 ? "#1c2230" : "#8e98a3"); top.lerp(G, grey * 0.7); mid.lerp(G, grey * 0.65); hor.lerp(G, grey * 0.6); sun.intensity *= 1 - 0.55 * grey; }
      du.top.value.copy(top); du.mid.value.copy(mid); du.hor.value.copy(hor); du.sun.value.copy(sunDir); du.sunC.value.copy(sun.color); du.night.value = night;
      du.cov.value = Math.min(1, 0.3 + wx.cloud * 0.6 + wx.rain * 0.3);
      sky.copy(hor); scene.fog.color.copy(hor);
      // haze: the linear fog (NEAR → FAR) times an exponential term by the hour (k /m: 0.00035 by day, 0.0008 at dusk,
      // 0.002 at night), drawn as the one linear fog whose 10 % and 90 % points match the product's (three's fog is one or
      // the other; scene.fog stays a plain Fog that a ride or the 2.5D view may scale)
      const k = el > 0.25 ? 0.00035 : el > 0 ? 0.0008 + (0.00035 - 0.0008) * el / 0.25 : 0.0008 + (0.002 - 0.0008) * Math.min(1, -el / 0.2);
      [scene.fog.near, scene.fog.far] = scene.userData.haze = haze(w.fog0[0], w.fog0[1], k); // (scene.userData.haze: the hour's city haze, the target the country stream eases back to: stream.js air)
      // lamps and windows: in from a sun 0.15 high (about 17:30), full at sunset, and on through the night
      const lit = Math.max(night, Math.min(1, Math.max(0, (0.15 - el) / 0.15)));
      NIGHT.uLamps.value = lit;
      KIT_NIGHT.uLamps.value = lit;
      const sunUp = el > 0 ? Math.min(1, el / 0.12) : 0;
      SUNU.uSunDir.value.copy(sunDir);
      SUNU.uSunColor.value.copy(sun.color).multiplyScalar(el < 0 ? 0 : Math.min(1.5, sun.intensity * 0.45));
      SUNU.uSunUp.value = sunUp;
      (scene.userData.sun ||= { dir: new Vector3(), up: 1 }).dir.copy(sunDir);
      scene.userData.sun.up = sunUp;
      w.chain?.setSun?.(sunDir, sunUp, dusk);
      renderer.toneMappingExposure = 1.0 + dusk * DUSK_EXP + night * NIGHT_EXP; // (night was 0.45: lit windows and lamps blew out into white blobs; dusk brighter: the reference's golden dusk)
      Object.assign(d, { day, night, lit, el, top, mid, hor, sunDir, dusk });
    },
    dispose() { rain?.dispose(); rain = null; RAINU.uRain.value = 0; RAINU.uWet.value = 0; },
  };
} });
