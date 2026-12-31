// The sky: a hemisphere light, a low sun with one soft shadow that follows the player (its box snapped to the shadow
// map's texels), the sky dome, the see-through hole's eye; light by the hour in Vietnam (UTC+7): the sun's arc, a warm
// dusk, a blue night; the live weather (core/clock.js weatherAt → mode.js): rain streaks and an overcast sky.
import { Color, DirectionalLight, HemisphereLight, MathUtils, Object3D, ShaderChunk, Vector3 } from "../../../vendor/three/three.module.js";
import { BOUNCE, STREET } from "../measured/veil.js";
import { SunLight } from "../../../vendor/three/addons/lights/SunLight.js";
import { installBeams, placeBeams } from "../world/beams.js";
import { setBeamHour } from "../world/veh_lights.js";
import { blink } from "../world/redlamps.js";
import { register } from "../registry.js";
import { createRain } from "../rain.js";
import { skyDome, lookFrom, NIGHT, RAINU, SUNU } from "../world/materials.js";
import { KIT_NIGHT } from "../assets.js";
import { byTurns } from "../world/cascades.js";
import { AIR_GLSL, createClouds } from "../look/sky.js";
import { now as clockNow, VN_MS } from "../../../core/clock.js";
import { moonState } from "../../../core/moon.js";
import { sunState, elevationAt, litShare } from "../../daynight/sun.js";
import { seesShadows } from "../shown.js";
import { azimuthAt, sunDir as dirOf } from "../../twofive/proj.js";
export { RAINU };

/** The sun over a place (C.origin; the middle of the country without one) at the Vietnam hour of the day of `now`, as the
 * 2D night and the 2.5D shadows have it: {ms, lat, lon, elev, az (degrees, from north through east)}. */
export function sunAt(now, hour, { lat = 16, lon = 107 } = {}) {
  const ms = now - ((now + VN_MS) % 864e5) + hour * 3.6e6, st = sunState(ms);
  return { ms, lat, lon, elev: elevationAt(lat, lon, st), az: azimuthAt(lat, lon, st) };
}
// degrees: the light never comes in lower (shadows without end in the last minutes; at 10.4 flat ground, paving and the tops of leaves took 2.5 times the light of a sun at 4, and shimmered); the sun in the sky and in the water does
export const FAIR = 30; // % cloud when no fresh weather is known: a fair day's cumulus
const LOW_SUN = 4, LOW_MOON = 55; // (a low moon would leave a street between houses black)

/** three's light loops (lights_fragment_begin) without the work for lights that do not reach the pixel. */
// (DARK_SIDE: skin takes light a little beyond the edge, people/skin.js; without the shadow there it wore orange lines in the shade of a house)
export const skipDark = (glsl) => "#ifndef DARK_SIDE\n#define DARK_SIDE 0.0\n#endif\n" + glsl.replaceAll("RE_Direct( directLight,", "if ( directLight.visible ) RE_Direct( directLight,")
  .replace("( directLight.visible && receiveShadow ) ? getSunShadow(", "( directLight.visible && receiveShadow && dot( geometryNormal, directLight.direction ) > DARK_SIDE ) ? getSunShadow(");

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

/** The daytime sky's diffuse light, nearly neutral at the same strength: houses and crowns hide most of the blue sky and
 *  throw back warm light, so a street's shade is grey (photos: blue / red 1.08; the open sky's light painted the asphalt
 *  blue). Only real sky blue by day (red < green < blue): the violet night and the golden dusk stay, and so do reflections.
 *  Not in the WebGPU materials. */
const NEUTRAL_AIR = `#if defined( RE_IndirectDiffuse )
{ vec3 q = irradiance; float l = dot( q, vec3( 0.2126, 0.7152, 0.0722 ) ); irradiance = mix( q, l * vec3( 0.97, 1.0, 1.05 ), 0.8 * smoothstep( 0.0, 0.12, q.g - q.r ) );
  #if defined( RE_IndirectSpecular )
  q = iblIrradiance; l = dot( q, vec3( 0.2126, 0.7152, 0.0722 ) ); iblIrradiance = mix( q, l * vec3( 0.97, 1.0, 1.05 ), 0.8 * smoothstep( 0.0, 0.12, q.g - q.r ) );
  #endif
}
#endif
`;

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
  // (a leaf card smaller than a pixel had its colour and normal read outside its own triangle, negative at times: black specks on far crowns)
  for (const k of ["color_pars_vertex", "color_pars_fragment", "normal_pars_vertex", "normal_pars_fragment"]) ShaderChunk[k] = ShaderChunk[k].replaceAll("varying vec", "centroid varying vec");
  ShaderChunk.lights_fragment_end = NEUTRAL_AIR + ShaderChunk.lights_fragment_end;
  installBeams();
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
${AIR_GLSL}  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogCol, fogFactor );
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
// DAY_SUN and DAY_FILL: a sunlit wall against the same wall in the shade, and against the sky, as in the street's photos of 8:34)
const KEY = 0.45, FILL = 0.15, DAY_SUN = 0.7, DAY_FILL = 0.65, MOON = 0.2, CLOUD_FILL = 1, CITY_GLOW = 0.35, NIGHT_SKY = "#8582a0", NIGHT_GROUND = "#4a3a34"; // (the night: little light from the sky, so that the lamps, the shops and the vehicles make the picture)
const DAYC = new Color("#fff1d8"), GOLDC = new Color("#ffcf92"), MOONC = new Color("#b2bad8"), SHADEC = new Color("#a9cdf5"); // the sun high and low, the moon, the blue in the shade
/** How far the eye opens: by the sun's height alone (its sine), the same in every place and weather. 1.3 while the sun is
 * high; it opens as the light goes, until a road in the open shade stays readable at sunset, as in 1,300 street photos by the
 * sun's height (road about 100 under a high sun, 80 from 14° to the horizon, 60 at 6° below); closes again as the lamps take over, 10° below. */
export const exposureAt = (el) => (el >= 0 ? 1.1 + 1.6 * (1 - MathUtils.smoothstep(el, 0.03, 0.42)) : 1.9 + 0.8 * (1 - MathUtils.smoothstep(-el, 0, 0.17)));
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
  sun.castShadow = true; seesShadows(sun);
  sun.shadow.mapSize.set(csm ? 1024 : 2048, csm ? 1024 : 2048);
  if (csm) { sun.shadow.camera.near = 0.5; sun.shadow.camera.far = SUN_FAR; sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.04; sun.shadow.radius = 1.5; }
  else { Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 10, far: 1400 }); sun.shadow.bias = -0.00035; sun.shadow.normalBias = 0.12; sun.shadow.radius = 2; }
  /** The lowest ground in the camera's view out to R, less 12 m (a hollow between the places asked, a river): shade below it is not looked for (world/cascades.js). */
  const lowest = (c, R) => { const e = c.matrixWorld.elements, h = Math.atan2(-e[8], -e[10]), x = c.position.x, z = c.position.z; let y = Infinity; for (const a of [-0.8, -0.4, 0, 0.4, 0.8]) for (const d of [0, 0.1, 0.25, 0.45, 0.7, 1]) y = Math.min(y, w.groundAll(x + Math.sin(h + a) * d * R, -(z + Math.cos(h + a) * d * R))); return Math.min(y, c.position.y) - 12; };
  scene.add(hemi, sun, sun.target); if (csm) w.sunTurn = byTurns(sun.shadow, lowest);
  const dome = skyDome(), domeU = dome.material.uniforms; dome.name = "sky"; scene.add(dome); // (uniforms kept: gpu.js swaps the material)
  w.markRefl?.(hemi); w.markRefl?.(sun); w.markRefl?.(sun.target); w.markRefl?.(dome);
  const clouds = w.gpu ? null : createClouds(renderer);
  const sunDir = new Vector3(0.4, 0.8, 0.3), disc = new Vector3(), moon = {}, aimFwd = new Vector3();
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
  const foot = new Vector3();
  function follow(x, y, z) {
    aim(x, y, z);
    dome.position.copy(camera.position);
    lookFrom(camera.position, foot.set(x, z + 0.9, -y));
  }
  // light by the hour in Vietnam (UTC+7): the sun's arc, a warm dusk, a blue night; windows, lamps and stars at night
  const C3 = (h) => new Color(h);
  // [top, middle band, horizon] (owner 2026-12-06: a dusk of violet, pink and orange)
  const SKY = { night: [C3("#070b17"), C3("#0f1628"), C3("#1c2438")], duskLit: [C3("#8290a6"), C3("#b3b8bd"), C3("#efb98a")], /* (what a dusk lights the ground with: the whole sky, clouds and all; dry roads read neutral grey in the photos of 17:17 to 17:59) */ dusk: [C3("#3c517a"), C3("#838e9e"), C3("#cf9f76")], noon: [C3("#1c5cae"), C3("#66b0ec"), C3("#cfe6f6")], low: [C3("#1f5196"), C3("#6f9cc7"), C3("#d9c6b0")],
    lit: [C3("#4b8bd4"), C3("#83bce8"), C3("#dcecf0")] }; // (low: the gold of the afternoon; lit: the day sky the surfaces are lit by, matched to photos: systems/post.js bakeEnv)
  const mix3 = (a, b, f) => a.map((c, i) => c.clone().lerp(b[i], f));
  // the live weather (core/clock.js weatherAt → mode.js): rain streaks and an overcast sky
  let rain = null, wx = { rain: 0, cloud: FAIR / 100 }, lastHour = 12, lastEl = 1, lastNow, lastWetT = null;
  w.rainLevel ??= 0; w.cloudLevel ??= 0;
  function setWeather({ rain: rl = 0, cloud = FAIR } = {}) {
    const r = Math.max(0, Math.min(1, rl || 0));
    wx = { rain: r, cloud: Math.max(0, Math.min(1, cloud / 100)) };
    w.rainLevel = r;
    w.cloudLevel = wx.cloud;
    RAINU.uRain.value = r;
    if (r > 0.01 && RAINU.uWet.value < r * 0.6) RAINU.uWet.value = Math.min(1, r * 0.65);
    if (r > 0 && !rain) rain = createRain(scene, camera);
    rain?.set(r);
    return w.setDay(lastHour, lastNow);
  }
  // 1 in a city … 0 out in the country (stream.js measures it from the land around)
  let beam = 0; // the headlights' light at this hour
  let town = w.C?.kind === "centre" ? 1 : 0;
  function relight(t) { if (Math.abs(t - town) < 0.12) return; town = t; if (lastEl < 0) w.setDay(lastHour, lastNow); }
  Object.assign(w, { hemi, sun, SH, dome, follow, setWeather, relight });
  return {
    view(x, y, z) {
      aim(x, y, z);
      dome.position.copy(camera.position);
      lookFrom(camera.position, foot.set(x, z + 0.9, -y));
    },
    update(t) {
      rain?.tick(t, w.nightLights?.spots); blink(t, NIGHT.uLamps.value);
      domeU.t.value = t % 1e5; // (gpu.js's clouds drift by it)
      clouds?.step(t);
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
    draw() { dome.position.copy(camera.position); /* (its middle anywhere else and the horizon it paints is not the eye's: a line over the haze) */ placeBeams(w.pl[0], -w.pl[1], beam); },
    setDay(d) {
      lastHour = d.hour; lastNow = d.now;
      const s = sunAt(d.now ?? clockNow(), d.hour, w.C?.origin), el = Math.sin((s.elev * Math.PI) / 180); // (el: the sine of the sun's true height)
      lastEl = el;
      const day = Math.max(0, Math.min(1, el * 2.2 + 0.25)), night = 1 - Math.min(1, day * 2.5);
      if (el < 0) moonState(s.ms, s.lat, s.lon, moon); // (at night the light and the disc are the moon's; a moon that is down still lights, unseen)
      const [alt, az, least] = el < 0 ? [moon.alt, moon.az, LOW_MOON] : [s.elev, s.az, LOW_SUN];
      sunDir.fromArray(dirOf(Math.max(least, alt), az));
      disc.copy(sunDir).setY(0).setLength(Math.cos((alt * Math.PI) / 180)).setY(Math.sin((alt * Math.PI) / 180));
      if (csm) sun.position.copy(sunDir);
      // the dusk window (the sun's last 7°, about half an hour before it sets): a low sun turns #ffb070; higher up it is a warm white with a touch of gold
      const lo = el < 0 ? 0 : 1 - Math.min(1, Math.max(0, (el - 0.045) / 0.085));
      const dn = MathUtils.smoothstep(-el, 0, 0.1); // (0 as the sun sets … 1 when it is 6° down: the night's light comes over that time, not at a stroke)
      const gold = 1 - Math.min(1, Math.max(0, (el - 0.06) / 0.5)); // 0 a high sun … 1 a low one: from about 15:30
      sun.color.copy(el < 0 ? MOONC : mix3([DAYC], [GOLDC], gold)[0]).lerp(new Color("#ffb070"), lo);
      const over = Math.max(0, (wx.cloud - 0.4) / 0.6), grey = Math.max(wx.rain, over * 0.85), // overcast (fair clouds leave the sun alone): a greyer sky, a weaker sun, a dusk without gold
        dusk = (el >= 0 ? lo : Math.max(0, 1 + el / 0.12)) * (1 - grey); // the low sun and the first minutes after it (the post grade warms it)
      // a strong key and a weaker sky fill by day (shadows read; the old fill flattened them), a soft moon at night;
      // the night's fill a warm purple (owner 2026-12-08: dark streets with pools of lamp light, never black or navy)
      sun.intensity = el < 0 ? dn * MOON * (1 + 0.6 * (1 - town)) : // (away from the lamps the eye opens for the moon)
        (0.45 + 1.55 * day) * (1 + KEY * day) * (1 + DAY_SUN * day) * (1 + (0.08 + 0.3 * gold + 1.3 * (1 - MathUtils.smoothstep(el, 0.09, 0.3))) * Math.min(1, el / 0.1)) * MathUtils.smoothstep(el, 0, 0.03);
      hemi.intensity = (0.75 + 0.25 * day) * (1 - FILL * day) * (1 + (1.2 * DAY_FILL - 1) * day);
      const city = dn * night * town; hemi.intensity *= 1 + CITY_GLOW * city + 0.5 * dn * night * (1 - town); // (a city's own light, thrown back by its haze; the land outside stays darker)
      hemi.color.set("#c8e2ff").lerp(new Color("#e6e3de"), 1 - MathUtils.smoothstep(el, 0, 0.35)).lerp(new Color(NIGHT_SKY), dn).lerp(SHADEC, 0.4 * day * (1 - night)); hemi.color.lerp(new Color("#a39c9a"), 0.6 * city); hemi.groundColor.set("#96a374").lerp(new Color(NIGHT_GROUND), dn); if (el < 0) { hemi.color.lerp(new Color("#8492ac"), 0.8 * dn * (1 - town)); hemi.groundColor.lerp(new Color("#39434a"), 0.8 * dn * (1 - town)); } /* (no town near: the moon's blue, not the haze's purple; by eye) */ // (the sky's fill is cool at dusk too: the low sun alone is warm; day: fresh sunlit meadow bounce)
      const hue = el >= 0 ? 0.5 + 0.5 * MathUtils.smoothstep(el, 0, 0.1) : Math.max(0, 0.5 + el * 3); // (the sky's colours: the day's until the sun is 6° up, the dusk's as it sets, the night's when it is 10° down)
      const by = (noon, dusk = SKY.dusk) => (hue < 0.5 ? mix3(SKY.night, dusk, hue * 2) : mix3(dusk, noon, (hue - 0.5) * 2)), [top, mid, hor] = by(mix3(SKY.noon, SKY.low, gold)), lit3 = by(SKY.lit.map((c) => c.clone().multiplyScalar(DAY_FILL)), SKY.duskLit);
      if (city > 0) { hor.lerp(new Color("#3d2f31"), 0.6 * city); mid.lerp(new Color("#1d1c2b"), 0.6 * city); } // (over a town the haze throws its lamps back: a warm band along the horizon, and what stands far off fades into it)
      const du = domeU;
      if (grey > 0) { // (the weather is seen in the sky and in softer shadows, not in a darker street: owner 2026-12-27; what the sun loses comes from the whole sky. 282_weather_light holds it)
        const by = (1 - gold) ** 1.5; // (a low sun gives the street little anyway: there is less to make up for)
        const wet = Math.min(1, wx.rain * 1.2), shut = Math.min(1, Math.max(wx.rain * 3, over * over * 1.25)), G = new Color("#bcc6d0").lerp(new Color("#a3aeb9"), wet).multiplyScalar(0.35 + 0.65 * day).lerp(new Color("#1c2230"), dn);
        for (const c of lit3) c.multiplyScalar(1 + CLOUD_FILL * by * grey * day);
        for (const [t, m, h] of [[top, mid, hor], lit3]) { const k = (v) => grey * v + (0.95 - grey * v) * wet; t.lerp(G, k(0.7)); m.lerp(G, k(0.65)); h.lerp(G, k(0.6)); }
        sun.intensity *= 1 - 0.55 * shut; hemi.intensity *= 1 + 2.3 * by * shut * day; hemi.color.lerp(new Color("#efe9df"), 0.7 * grey * day);
      }
      du.top.value.copy(top); du.mid.value.copy(mid); du.hor.value.copy(hor); du.sun.value.copy(disc); du.sunC.value.copy(sun.color); du.night.value = night;
      const cover = Math.min(1, Math.max(wx.cloud, wx.rain > 0 ? 0.8 + 0.2 * wx.rain : 0)); du.cov.value = cover;
      // the clouds take the true sun, under the horizon too (their feet glow after sunset), then the moon
      const glow = el < 0 ? Math.max(0, 1 + el / 0.14) : 1, sunV = new Vector3().fromArray(dirOf(s.elev, s.az)).setY(0).setLength(Math.cos(Math.asin(el))).setY(el), byMoon = glow === 0;
      clouds?.set({ key: [Math.round(Math.max(-0.2, el) * 50), disc.x > 0, byMoon && Math.floor(d.hour), Math.round(cover * 10), Math.round(wx.rain * 4)].join(), cover, sunDir: byMoon ? disc : sunV, hor: hor.clone(),
        sunC: byMoon ? MOONC.clone().multiplyScalar(moon.alt > 0 ? 0.16 * moon.fraction : 0) : sun.color.clone().lerp(new Color("#ff9a62"), dusk * 0.55).multiplyScalar(2.3 * glow * (1 - 0.4 * lo) * (1 - 0.7 * grey)),
        up: new Color("#8fb4e0").lerp(new Color("#a7a9cf"), gold).multiplyScalar(0.8).lerp(top, 1 - day), low: new Color("#4c6c9c").lerp(new Color("#6f6f9c"), gold).multiplyScalar(0.62).lerp(mid, 1 - day).multiplyScalar(1 - 0.35 * night) });
      sky.copy(hor); scene.fog.color.copy(hor);
      // haze: the linear fog (NEAR → FAR) times an exponential term by the hour (k /m: 0.00035 until the sun sets,
      // 0.002 at night), drawn as the one linear fog whose 10 % and 90 % points match the product's (three's fog is one or
      // the other; scene.fog stays a plain Fog that a ride or the 2.5D view may scale)
      const k = 0.00035 + (0.002 - 0.00035) * Math.min(1, Math.max(0, -el) / 0.2);
      [scene.fog.near, scene.fog.far] = scene.userData.haze = haze(w.fog0[0], w.fog0[1], k); // (scene.userData.haze: the hour's city haze, the target the country stream eases back to: stream.js air)
      // lamps, signs and windows come on as the sun sets, all of them ten minutes later
      const lit = Math.min(1, Math.max(0, (0.01 - el) / 0.05));
      NIGHT.uLamps.value = lit; NIGHT.uWindows.value = litShare(d.hour); NIGHT.uDrive.value = d.hour >= 18 || d.hour < 6 || wx.rain > 0.05 ? Math.max(lit, 0.5) : lit;
      KIT_NIGHT.uLamps.value = lit; KIT_NIGHT.uDrive.value = NIGHT.uDrive.value;
      { const k = lit * (0.25 + 0.75 * dn); beam = 1.2 * k + 0.02 * (NIGHT.uDrive.value > 0 ? 1 : 0); setBeamHour(k, !!w.gpu); } // (by day their light drowns in the sky's: the lamps are seen, the road is not lit)
      const sunUp = el > 0 ? Math.min(1, el / 0.12) : 0;
      SUNU.uSunDir.value.copy(sunDir);
      SUNU.uSunColor.value.copy(sun.color).multiplyScalar(el < 0 ? 0 : Math.min(1.5, sun.intensity * 0.45));
      SUNU.uSunUp.value = sunUp;
      { const h = Math.max(0, el), k = el < 0 ? 0 : sun.intensity * (h + 0.4 * Math.sqrt(1 - h * h)); BOUNCE.value.set(sun.color.r * STREET[0] * k, sun.color.g * STREET[1] * k, sun.color.b * STREET[2] * k); } // (on the ground by the sun's height, on walls the lower it stands)
      (scene.userData.sun ||= { dir: new Vector3(), disc, up: 1 }).dir.copy(sunDir);
      scene.userData.sun.up = sunUp;
      w.chain?.setSun?.(disc, sunUp, dusk);
      renderer.toneMappingExposure = exposureAt(el);
      Object.assign(d, { day, night, lit, el, top, mid, hor, sunDir: disc, dusk, lit3, grey, fill: DAY_FILL * (1 + CLOUD_FILL * (1 - gold) ** 1.5 * grey) });
    },
    dispose() { clouds?.dispose(); rain?.dispose(); rain = null; RAINU.uRain.value = 0; RAINU.uWet.value = 0; },
  };
} });
