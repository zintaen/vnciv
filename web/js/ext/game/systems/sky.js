// The sky: a hemisphere light, a low sun with one soft shadow that follows the player (its box snapped to the shadow
// map's texels), the sky dome, the see-through hole's eye; light by the hour in Vietnam (UTC+7): the sun's arc, a warm
// dusk, a blue night; the live weather (core/clock.js weatherAt → mode.js): rain streaks and an overcast sky.
import { Color, DirectionalLight, HemisphereLight, Object3D, Vector3 } from "../../../vendor/three/three.module.js";
import { SunLight } from "../../../vendor/three/addons/lights/SunLight.js";
import { register } from "../registry.js";
import { createRain } from "../rain.js";
import { skyDome, HOLE, NIGHT } from "../world/materials.js";

/** The linear fog [near, far] that matches 1 − (1 − smoothstep(n0, f0, z)) · e^(−k z) at its 10 % and 90 % points
 *  (three's linear fog is a smoothstep: 0.196 and 0.804 of the way); bisection, a few dozen steps per hour change. */
export function haze(n0, f0, k) {
  const ss = (z) => { const x = Math.min(1, Math.max(0, (z - n0) / (f0 - n0))); return x * x * (3 - 2 * x); };
  const at = (p) => { let a = 0, b = f0; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (1 - (1 - ss(m)) * Math.exp(-k * m) < p) a = m; else b = m; } return (a + b) / 2; };
  const z1 = at(0.1), z9 = at(0.9), span = (z9 - z1) / 0.608, near = z1 - 0.196 * span;
  return [Math.max(0, near), Math.min(f0, near + span)];
}
/** The cascaded sun's shadow range (m from the camera): past it the haze and the far tiles carry no sun shadow. */
export const SUN_FAR = 170;
// the light rig's balance (tools/regress/checks/260_light3d.py holds the look they give)
// (the day's lift is light on the surfaces, DAY_SUN and DAY_SKY, not exposure: an exposure of 1.3 lifted the sky and the
// far haze with it, into ACES's shoulder, and from 200 m up the pale far city and the haze over it went flat; 253_look3d_shots)
const KEY = 0.45, FILL = 0.15, DAY_SUN = 0.35, DAY_SKY = 0.2, MOON = 0.28, DUSK_EXP = 0.4, NIGHT_EXP = 0.2, NIGHT_SKY = "#8a7cb0", NIGHT_GROUND = "#4a3a34";
register("scene", { id: "sky", order: 50, at: { update: 150 }, build(w) {
  const { scene, camera, renderer, phone, sky } = w;
  const hemi = new HemisphereLight("#dfeaff", "#b49a78", 1.2);
  // the sun: three's cascaded SunLight (two cascades fitted to the view: about 2 cm a texel near the player, so people,
  // bikes and poles cast sharp shadows, the far one out to SUN_FAR for the buildings); the WebGPU path keeps one
  // directional box round the player
  const csm = !w.gpu, sun = csm ? new SunLight("#fff1d6", 2.4) : new DirectionalLight("#fff1d6", 2.4);
  const SH = phone ? 70 : csm ? Math.round(SUN_FAR / 1.6) : 120; // (systems/kit.js inShadow: the casters within SH × 1.6 of the player)
  if (csm) sun.target = new Object3D(); // (the player's spot, as the box's centre was: kit.js asks it)
  sun.castShadow = true;
  sun.shadow.mapSize.set(phone ? 512 : 1024, phone ? 512 : 1024);
  if (csm) { sun.shadow.camera.near = 0.5; sun.shadow.camera.far = SUN_FAR; sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.04; sun.shadow.radius = 1.5; }
  else { Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 10, far: 1400 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.5; sun.shadow.radius = phone ? 2 : 3; }
  scene.add(hemi, sun, sun.target);
  const dome = skyDome(), domeU = dome.material.uniforms; scene.add(dome); // (uniforms kept: gpu.js swaps the material)
  const sunDir = new Vector3(0.4, 0.8, 0.3);
  /** G5d: follow a point without re-planning the local life (a ride or a cruise far from the player's spot). */
  function aim(x, y, z) {
    const tex = (2 * SH) / sun.shadow.mapSize.x, sx = Math.round(x / tex) * tex, sz = Math.round(-y / tex) * tex;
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
  const SKY = { night: [C3("#0b1428"), C3("#18223c"), C3("#2a3350")], dusk: [C3("#4f5f92"), C3("#b98aa6"), C3("#f2ac78")], noon: [C3("#6fa2d4"), C3("#9fc4e4"), C3("#e2e7e4")] };
  const mix3 = (a, b, f) => a.map((c, i) => c.clone().lerp(b[i], f));
  // the live weather (core/clock.js weatherAt → mode.js): rain streaks and an overcast sky
  let rain = null, wx = { rain: 0, cloud: 0 }, lastHour = 12;
  function setWeather({ rain: rl = 0, cloud = 0 } = {}) {
    wx = { rain: rl, cloud: Math.max(0, Math.min(1, cloud / 100)) };
    if (rl > 0 && !rain) rain = createRain(scene, camera, { phone });
    rain?.set(rl);
    return w.setDay(lastHour);
  }
  Object.assign(w, { hemi, sun, SH, dome, follow, setWeather });
  return {
    view(x, y, z) {
      aim(x, y, z);
      dome.position.copy(camera.position);
      HOLE.uEye.value.copy(camera.position); HOLE.uFocus.value.set(x, z + 0.9, -y);
    },
    update(t) { rain?.tick(t); domeU.t.value = t % 1e5; }, // (the clouds drift)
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
      sun.color.set(el < 0 ? "#9fb4e8" : "#fff1d6").lerp(new Color("#ffb070"), lo);
      const dusk = el >= 0 ? lo : Math.max(0, 1 + el / 0.12); // the low sun and the first minutes after it (the post grade warms it)
      // a strong key and a weaker sky fill by day (shadows read; the old fill flattened them), a soft moon at night;
      // the night's fill a warm purple (owner 2026-12-08: dark streets with pools of lamp light, never black or navy)
      sun.intensity = el < 0 ? MOON : (0.45 + 1.55 * day) * (1 + KEY * day) * (1 + DAY_SUN * day);
      hemi.intensity = (0.75 + 0.25 * day) * (1 - FILL * day) * (1 + DAY_SKY * day);
      hemi.color.set(el < 0 ? NIGHT_SKY : "#dfeaff").lerp(new Color("#ffc07a"), dusk * 0.5); // (dusk: a golden sky fill) hemi.groundColor.set(el < 0 ? NIGHT_GROUND : "#b49a78");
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
      renderer.toneMappingExposure = 1.0 + dusk * DUSK_EXP + night * NIGHT_EXP; // (night was 0.45: lit windows and lamps blew out into white blobs; dusk brighter: the reference's golden dusk)
      Object.assign(d, { day, night, lit, el, top, hor, sunDir, dusk });
    },
    dispose() { rain?.dispose(); rain = null; },
  };
} });
