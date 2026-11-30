// The sky: a hemisphere light, a low sun with one soft shadow that follows the player (its box snapped to the shadow
// map's texels), the sky dome, the see-through hole's eye; light by the hour in Vietnam (UTC+7): the sun's arc, a warm
// dusk, a blue night; the live weather (core/clock.js weatherAt → mode.js): rain streaks and an overcast sky.
import { Color, DirectionalLight, HemisphereLight, Vector3 } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { createRain } from "../rain.js";
import { skyDome, HOLE, NIGHT } from "../world/materials.js";

register("scene", { id: "sky", order: 50, at: { update: 150 }, build(w) {
  const { scene, camera, renderer, phone, sky } = w;
  const hemi = new HemisphereLight("#dfeaff", "#b49a78", 1.2);
  const sun = new DirectionalLight("#fff1d6", 2.4);
  const SH = phone ? 70 : 120;
  sun.castShadow = true;
  sun.shadow.mapSize.set(phone ? 512 : 1024, phone ? 512 : 1024);
  Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 10, far: 1400 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.5; sun.shadow.radius = phone ? 2 : 3;
  scene.add(hemi, sun, sun.target);
  const dome = skyDome(), domeU = dome.material.uniforms; scene.add(dome); // (uniforms kept: gpu.js swaps the material)
  const sunDir = new Vector3(0.4, 0.8, 0.3);
  /** G5d: follow a point without re-planning the local life (a ride or a cruise far from the player's spot). */
  function follow(x, y, z) {
    const tex = (2 * SH) / sun.shadow.mapSize.x, sx = Math.round(x / tex) * tex, sz = Math.round(-y / tex) * tex;
    sun.target.position.set(sx, z, sz);
    sun.position.set(sx + sunDir.x * 600, z + sunDir.y * 600, sz + sunDir.z * 600);
    dome.position.copy(camera.position);
    HOLE.uEye.value.copy(camera.position); HOLE.uFocus.value.set(x, z + 0.9, -y);
  }
  // light by the hour in Vietnam (UTC+7): the sun's arc, a warm dusk, a blue night; windows, lamps and stars at night
  const C3 = (h) => new Color(h);
  const SKY = { night: [C3("#0e1830"), C3("#26324c")], dusk: [C3("#5a78a8"), C3("#f0b48a")], noon: [C3("#86aed4"), C3("#e2e4df")] };
  const lerp2 = (a, b, f) => a.clone().lerp(b, f);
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
      const tex = (2 * SH) / sun.shadow.mapSize.x, sx = Math.round(x / tex) * tex, sz = Math.round(-y / tex) * tex;
      sun.target.position.set(sx, z, sz);
      sun.position.set(sx + sunDir.x * 600, z + sunDir.y * 600, sz + sunDir.z * 600);
      dome.position.copy(camera.position);
      HOLE.uEye.value.copy(camera.position); HOLE.uFocus.value.set(x, z + 0.9, -y);
    },
    update(t) { rain?.tick(t); },
    setDay(d) {
      const hour = d.hour;
      lastHour = hour;
      const a = ((hour - 6) / 12) * Math.PI, el = Math.sin(a);
      const day = Math.max(0, Math.min(1, el * 2.2 + 0.25)), night = 1 - Math.min(1, day * 2.5);
      sunDir.set(Math.cos(a) * 0.75, Math.max(0.18, el), -0.45).normalize();
      if (el < 0) sunDir.set(-0.35, 0.8, 0.45).normalize(); // the moon
      const lo = Math.max(0, 1 - Math.abs(el) * 2.2); // a low sun: warm light
      sun.color.set(el < 0 ? "#9fb4e8" : "#fff1d6").lerp(new Color("#ffb070"), el < 0 ? 0 : lo * 0.7);
      sun.intensity = el < 0 ? 0.3 : 0.45 + 1.55 * day;
      hemi.intensity = 0.75 + 0.25 * day;
      hemi.color.set(el < 0 ? "#7d90c0" : "#dfeaff"); hemi.groundColor.set(el < 0 ? "#3a3440" : "#b49a78");
      const [top, hor] = day < 0.5 ? [lerp2(SKY.night[0], SKY.dusk[0], day * 2), lerp2(SKY.night[1], SKY.dusk[1], day * 2)] : [lerp2(SKY.dusk[0], SKY.noon[0], (day - 0.5) * 2), lerp2(SKY.dusk[1], SKY.noon[1], (day - 0.5) * 2)];
      const du = domeU;
      du.top.value.copy(top); du.hor.value.copy(hor); du.sun.value.copy(sunDir); du.sunC.value.copy(sun.color); du.night.value = night;
      const grey = Math.max(wx.rain, wx.cloud * 0.6); // overcast: a greyer sky, a weaker sun
      if (grey > 0) { const G = new Color(el < 0 ? "#1c2230" : "#8e98a3"); top.lerp(G, grey * 0.7); hor.lerp(G, grey * 0.6); sun.intensity *= 1 - 0.55 * grey; du.top.value.copy(top); du.hor.value.copy(hor); }
      sky.copy(hor); scene.fog.color.copy(hor);
      NIGHT.uLamps.value = night;
      renderer.toneMappingExposure = 1.0 + night * 0.45;
      Object.assign(d, { day, night, el, top, hor, sunDir });
    },
    dispose() { rain?.dispose(); rain = null; },
  };
} });
