// Cultural VFX (Wave 4 M4-B): temple incense smoke (khói hương), wind-fluttering Vietnamese flags & five-colour bunting
// (cờ Tổ quốc / cờ phướn), and Hội An / festival night lanterns (đèn lồng). One instanced draw call per effect type,
// zero per-frame GC allocations, WebGL + WebGPU (gpu.js) parity, clean dispose().
import {
  CylinderGeometry, DoubleSide, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial,
  PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry, UniformsLib, UniformsUtils, Vector3,
} from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { preserveGm } from "../detail/mask.js";
import { WIND } from "../assets.js";
import { NIGHT } from "../world/materials.js";
import { activeEvents } from "../events.js";
import { loadLandmarks } from "../cities.js";
import { toLocal } from "../logic.js";
import { now as clockNow } from "../../../core/clock.js";

const TEMPLE_RE = /^(pagoda_|dinh_hall|temple_hall|shrine_small|caodai_temple|family_hall|assembly_hall|khmer_vihara|lma_.*(chua|pagoda|temple|dinh|den|mieu|onepillar|thienmu|thapbut|ponagar|tay|vihara))/i;
const TEMPLE_NAME_RE = /chùa|đền|miếu|đình|thiền viện|tòa thánh|pagoda|temple|shrine|vihara/i;
const FLAG_RE = /^(flag_tower|dinh_hall|cong_lang|assembly_hall|lma_.*(cotco|ngomon|dinhdoclap|lungcu|denhung|cong_lang|nhatho))/i;
const BUNTING_RE = /^(pagoda_|dinh_hall|temple_hall|caodai_temple|khmer_vihara|cong_lang|lma_.*(chua|pagoda|temple|dinh|den|thienmu|thapbut|ponagar|vihara))/i;
const HOIAN_LM_RE = /chuacau|q5965459|q1091054|chùa cầu|hội an|hoi an/i;
const HOIAN_HOUSE_RE = /(old_house|house_phoco|phoco)/i;

const LANTERN_PAL = [
  [0.95, 0.24, 0.18], // crimson silk
  [0.98, 0.62, 0.16], // warm amber
  [0.98, 0.82, 0.28], // saffron gold
  [0.90, 0.30, 0.50], // lotus rose
  [0.28, 0.72, 0.42], // jade silk
];

const SMOKE_VERT = `uniform float uTime;
uniform float uWindStrength;
attribute vec4 aSeed;
varying vec2 vUv;
varying float vLife;
varying float vFade;
#include <common>
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  float ph = fract(uTime * 0.18 + aSeed.w);
  vLife = ph;
  vec3 anchor = aSeed.xyz;
  float dist = length(cameraPosition - anchor);
  vFade = smoothstep(132.0, 92.0, dist) * sin(ph * 3.14159265);
  float rise = ph * 4.2;
  float drift = (0.28 + 0.55 * uWindStrength) * ph;
  vec3 center = anchor + vec3(
    sin(uTime * 0.9 + aSeed.w * 12.0 + ph * 4.0) * 0.32 + drift * 0.6,
    rise,
    cos(uTime * 0.75 + aSeed.w * 9.0 + ph * 3.5) * 0.28 + drift * 0.35
  );
  float sz = (0.28 + 1.05 * ph) * step(0.005, vFade);
  vec3 right = normalize(vec3(viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x));
  vec3 up = normalize(vec3(viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y));
  vec3 wp = center + (right * position.x + up * position.y) * sz;
  vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const SMOKE_FRAG = `varying vec2 vUv;
varying float vLife;
varying float vFade;
#include <common>
#include <fog_pars_fragment>
void main() {
  vec2 d = vUv - 0.5;
  float r = length(d) * 2.0;
  float wisp = 0.75 + 0.25 * sin(d.x * 14.0 + vLife * 7.0) * cos(d.y * 12.0 - vLife * 5.0);
  float a = smoothstep(1.0, 0.18, r) * wisp * vFade * 0.34;
  if (a < 0.01) discard;
  gl_FragColor = vec4(0.90, 0.87, 0.82, a);
  #include <fog_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const FLAG_VERT = `uniform float uWindTime;
uniform float uWindStrength;
attribute vec4 aFlag;
varying vec2 vUv;
varying float vKind;
#include <common>
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vKind = aFlag.x;
  vec3 p = position;
  float u = uv.x;
  float wave = sin(uWindTime * 5.4 - u * 6.8 + aFlag.y) * 0.14 + sin(uWindTime * 8.7 - u * 11.0 + aFlag.y * 1.7) * 0.05;
  p.z += wave * u * (0.45 + 0.65 * uWindStrength);
  p.y -= (1.0 - cos(u * 0.55)) * 0.08 * u;
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FLAG_FRAG = `varying vec2 vUv;
varying float vKind;
#include <common>
#include <fog_pars_fragment>
float star5(vec2 p, float r) {
  const vec2 k1 = vec2(0.809016994, -0.587785252);
  const vec2 k2 = vec2(-0.809016994, -0.587785252);
  p.x = abs(p.x);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= r;
  vec2 ba = vec2(-0.309016994, 0.951056516) * 0.381966 - vec2(0.0, 1.0);
  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}
void main() {
  vec3 c;
  if (vKind < 0.5) {
    vec2 sp = (vUv - vec2(0.5, 0.5)) * vec2(1.5, 1.0);
    float s = smoothstep(0.02, -0.015, star5(vec2(sp.x, -sp.y), 0.22));
    c = mix(vec3(0.84, 0.11, 0.09), vec3(1.0, 0.82, 0.08), s);
  } else {
    float band = floor(clamp(vUv.y, 0.0, 0.999) * 5.0);
    c = band < 0.5 ? vec3(0.86, 0.13, 0.11)
      : band < 1.5 ? vec3(0.95, 0.71, 0.16)
      : band < 2.5 ? vec3(0.14, 0.52, 0.25)
      : band < 3.5 ? vec3(0.16, 0.36, 0.68)
      : vec3(0.94, 0.92, 0.87);
    float edge = step(0.90, vUv.x);
    c = mix(c, vec3(0.95, 0.72, 0.18), edge * 0.75);
  }
  c *= 0.86 + 0.14 * sin(vUv.x * 16.0);
  gl_FragColor = vec4(c, 1.0);
  #include <fog_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const LANTERN_VERT = `uniform float uWindTime;
uniform float uWindStrength;
attribute vec3 aLanternCol;
attribute float aPhase;
varying vec3 vCol;
varying vec2 vUv;
#include <common>
#include <fog_pars_vertex>
void main() {
  vCol = aLanternCol;
  vUv = uv;
  vec3 p = position;
  float sway = sin(uWindTime * 2.1 + aPhase) * 0.06 * (0.35 + 0.65 * uWindStrength);
  p.x += sway * (0.5 - position.y);
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const LANTERN_FRAG = `uniform float uLamps;
varying vec3 vCol;
varying vec2 vUv;
#include <common>
#include <fog_pars_fragment>
void main() {
  float ribs = 0.86 + 0.14 * sin(vUv.y * 28.0);
  float cap = step(0.14, vUv.y) * (1.0 - step(0.86, vUv.y));
  vec3 silk = vCol * ribs * mix(0.35, 1.0, cap);
  vec3 glow = silk * (0.45 + 1.85 * uLamps) * mix(0.25, 1.0, cap);
  gl_FragColor = vec4(glow, 1.0);
  #include <fog_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

register("scene", { id: "vfx", order: 978, build(w) {
  const { C, ground, scene, bgeo } = w;
  const surf = w.surface || w.groundAll || ground;
  const lmRows = C.lmRows || [], places = C.places || [], kitFronts = bgeo?.kit || [];
  const ms = clockNow();
  const ev = activeEvents(null, ms, null);
  const isTet = ev.some((e) => e.kind === "tet");
  const isFest = isTet || ev.some((e) => e.kind === "trungthu");

  const smokePts = [];
  const flagList = [];
  const lanternList = [];
  const seenSmoke = [];
  const pushSmoke = (x, y) => {
    for (const [sx, sy] of seenSmoke) if (Math.hypot(sx - x, sy - y) < 16) return;
    seenSmoke.push([x, y]);
    smokePts.push([x, surf(x, y) + 1.15, -y]);
  };

  const hoianAnchors = [];
  const pushHoian = (x, y) => {
    for (const [hx, hy] of hoianAnchors) if (Math.hypot(hx - x, hy - y) < 8) return;
    hoianAnchors.push([x, y]);
  };
  const rowXY = (r) => {
    if (r?.map && C?.map && (r.x == null || r.y == null || (r.x === 0 && r.y === 0 && !r.scene))) {
      const m = Array.isArray(r.map) ? r.map : [r.map.x, r.map.y];
      if (Number.isFinite(m[0]) && Number.isFinite(m[1])) return toLocal(C, m[0], m[1]);
    }
    return Number.isFinite(r?.x) && Number.isFinite(r?.y) ? [r.x, r.y] : null;
  };
  const scanLm = (rows, streamed = false) => {
    for (const r of rows || []) {
      const xy = rowXY(r);
      if (!xy) continue;
      const [rx, ry] = xy;
      if (streamed && r.scene && r.scene !== C.id) continue;
      if (streamed && !r.scene && Math.hypot(rx, ry) > 60000) continue;
      const asset = r.asset || "", nm = r.name || "", wd = r.wd || "", id = r.id || "";
      if (!streamed) {
        if (TEMPLE_RE.test(asset) || TEMPLE_NAME_RE.test(nm)) pushSmoke(rx, ry);
        if (FLAG_RE.test(asset) || TEMPLE_NAME_RE.test(nm)) flagList.push({ x: rx + 2.2, y: ry + 1.8, kind: 0, h: 6.5, yaw: 0.4 });
        if (BUNTING_RE.test(asset) || TEMPLE_NAME_RE.test(nm)) {
          flagList.push({ x: rx - 2.6, y: ry + 2.0, kind: 1, h: 5.2, yaw: 0.25 });
          flagList.push({ x: rx + 2.6, y: ry - 2.0, kind: 1, h: 5.2, yaw: 2.1 });
        }
      }
      if (HOIAN_LM_RE.test(asset) || HOIAN_LM_RE.test(nm) || HOIAN_LM_RE.test(wd) || HOIAN_LM_RE.test(id)) pushHoian(rx, ry);
    }
  };
  scanLm(lmRows, false);
  scanLm(C.landmarks, false);
  scanLm(w.reg?.landmarks || C.reg?.landmarks, true);
  for (const p of places) {
    if (smokePts.length < 42 && (p.kind === "pagoda" || TEMPLE_NAME_RE.test(p.name || ""))) pushSmoke(p.x, p.y);
    if (HOIAN_LM_RE.test(p.name || "") || HOIAN_LM_RE.test(p.id || "")) pushHoian(p.x, p.y);
  }

  const MAX_LANTERNS = 360, ANCHOR_RESERVE = 64;
  const addFrontLanterns = () => {
    const genCap = C?.map || hoianAnchors.length ? MAX_LANTERNS - ANCHOR_RESERVE : MAX_LANTERNS;
    for (let i = 0; i < kitFronts.length && lanternList.length < MAX_LANTERNS; i++) {
      const f = kitFronts[i], mx = (f.ax + f.bx) * 0.5, my = (f.ay + f.by) * 0.5;
      const nearHoian = hoianAnchors.some(([hx, hy]) => Math.hypot(mx - hx, my - hy) < 220);
      const isOldHouse = HOIAN_HOUSE_RE.test(f.asset || f.model || f.style || "");
      if (isFest && i % 6 === 0 && flagList.length < 160 && !lanternList.length) {
        const yaw = Math.atan2(f.by - f.ay, f.bx - f.ax);
        flagList.push({ x: mx, y: my, kind: isTet && i % 12 === 0 ? 1 : 0, h: 4.4, yaw });
      }
      const cap = nearHoian || isOldHouse ? MAX_LANTERNS : genCap;
      if ((nearHoian || isOldHouse || (isFest && i % 4 === 0)) && lanternList.length < cap) {
        const dx = f.bx - f.ax, dy = f.by - f.ay, L = Math.hypot(dx, dy) || 1;
        const n = Math.min(5, Math.max(3, Math.round(L / 1.4)));
        const baseY = Math.max(surf(mx, my), f.g ?? 0) + Math.min(4.2, Math.max(2.6, (f.h || 4) * 0.72));
        for (let k = 0; k < n && lanternList.length < cap; k++) {
          const t = (k + 0.5) / n, sag = 0.35 * 4 * t * (1 - t);
          lanternList.push({
            x: f.ax + dx * t,
            y: f.ay + dy * t,
            dy: baseY - surf(f.ax + dx * t, f.ay + dy * t) - sag,
            z: baseY - sag,
            col: LANTERN_PAL[(i + k) % LANTERN_PAL.length],
            ph: (i * 0.73 + k * 1.19) % 6.283,
          });
        }
      }
    }
  };
  const addAnchorFallbackLanterns = (fromIdx = 0) => {
    for (let ai = fromIdx; ai < hoianAnchors.length; ai++) {
      const [hx, hy] = hoianAnchors[ai], gy = surf(hx, hy);
      if (lanternList.some((L) => Math.hypot(L.x - hx, L.y - hy) < 220)) continue;
      // Ensure room for 24 anchor lanterns even if street fronts already filled MAX_LANTERNS
      while (lanternList.length + 24 > MAX_LANTERNS) {
        const dropIdx = lanternList.findLastIndex((L) => !L.anchor);
        if (dropIdx < 0) break;
        lanternList.splice(dropIdx, 1);
      }
      // Warm silk lantern festoons across the bridge/street span + surrounding eaves
      for (let k = 0; k < 12 && lanternList.length < MAX_LANTERNS; k++) {
        const t = k / 11 - 0.5, lx = hx + t * 16.0, side = k % 2 ? 1.8 : -1.8;
        const dy = 3.55 - 0.28 * (1 - 4 * t * t);
        lanternList.push({
          x: lx, y: hy + side, dy, z: gy + dy, anchor: true,
          col: LANTERN_PAL[(ai + k) % LANTERN_PAL.length],
          ph: (k * 0.67 + ai) % 6.283,
        });
      }
      for (let k = 0; k < 12 && lanternList.length < MAX_LANTERNS; k++) {
        const a = (k / 12) * Math.PI * 2, rad = 6.2 + (k % 2) * 2.4;
        const dy = 3.4 - (k % 2) * 0.25;
        lanternList.push({
          x: hx + Math.cos(a) * rad, y: hy + Math.sin(a) * rad, dy, z: gy + dy, anchor: true,
          col: LANTERN_PAL[(ai + k + 2) % LANTERN_PAL.length],
          ph: (k * 0.85 + ai * 1.3) % 6.283,
        });
      }
    }
  };

  if (isFest || hoianAnchors.length || kitFronts.some((f) => HOIAN_HOUSE_RE.test(f.asset || f.model || f.style || ""))) {
    addFrontLanterns();
  }
  if (hoianAnchors.length) addAnchorFallbackLanterns(0);

  const ownedGeo = [], ownedMat = [], ownedMesh = [];
  const M4 = new Matrix4(), Q4 = new Quaternion(), P3 = new Vector3(), S3 = new Vector3();

  // 1. Temple incense smoke (1 draw call)
  if (smokePts.length) {
    const WISP_PER = 6, total = smokePts.length * WISP_PER;
    const geo = new PlaneGeometry(1, 1);
    const seed = new Float32Array(total * 4);
    const mat = preserveGm(new ShaderMaterial({
      userData: { gm: { kind: "vfx_smoke", uTime: WIND.uWindTime, uWindStrength: WIND.uWindStrength } },
      uniforms: UniformsUtils.merge([UniformsLib.fog, { uTime: { value: 0 }, uWindStrength: { value: 1 } }]),
      vertexShader: SMOKE_VERT,
      fragmentShader: SMOKE_FRAG,
      transparent: true,
      depthWrite: false,
      fog: true,
    }));
    Object.assign(mat.uniforms, { uTime: WIND.uWindTime, uWindStrength: WIND.uWindStrength });
    const im = new InstancedMesh(geo, mat, total);
    im.frustumCulled = false;
    im.renderOrder = 4;
    for (let i = 0; i < smokePts.length; i++) {
      const [ax, ay, az] = smokePts[i];
      for (let j = 0; j < WISP_PER; j++) {
        const idx = i * WISP_PER + j;
        seed[idx * 4] = ax; seed[idx * 4 + 1] = ay; seed[idx * 4 + 2] = az;
        seed[idx * 4 + 3] = (j / WISP_PER + (i * 0.37) % 1) % 1;
        M4.makeTranslation(ax, ay, az);
        im.setMatrixAt(idx, M4);
      }
    }
    geo.setAttribute("aSeed", new InstancedBufferAttribute(seed, 4));
    im.instanceMatrix.needsUpdate = true;
    scene.add(im);
    ownedGeo.push(geo); ownedMat.push(mat); ownedMesh.push(im);
  }

  // 2. Flags & bunting (1 draw call for cloth + 1 for poles)
  if (flagList.length) {
    const geo = new PlaneGeometry(1.05, 0.66, 8, 2);
    geo.translate(0.525, 0, 0);
    const aFlag = new Float32Array(flagList.length * 4);
    const mat = preserveGm(new ShaderMaterial({
      userData: { gm: { kind: "vfx_flag", uWindTime: WIND.uWindTime, uWindStrength: WIND.uWindStrength } },
      uniforms: UniformsUtils.merge([UniformsLib.fog, { uWindTime: { value: 0 }, uWindStrength: { value: 1 } }]),
      vertexShader: FLAG_VERT,
      fragmentShader: FLAG_FRAG,
      side: DoubleSide,
      fog: true,
    }));
    Object.assign(mat.uniforms, { uWindTime: WIND.uWindTime, uWindStrength: WIND.uWindStrength });
    const im = new InstancedMesh(geo, mat, flagList.length);
    im.frustumCulled = false;

    const pGeo = new CylinderGeometry(0.032, 0.042, 1, 6);
    pGeo.translate(0, 0.5, 0);
    const pMat = new MeshBasicMaterial({ color: "#b6b1a6" });
    const poles = new InstancedMesh(pGeo, pMat, flagList.length);
    poles.frustumCulled = false;

    for (let i = 0; i < flagList.length; i++) {
      const fl = flagList[i], gy = surf(fl.x, fl.y);
      P3.set(fl.x, gy + fl.h - 0.35, -fl.y);
      Q4.setFromAxisAngle(new Vector3(0, 1, 0), fl.yaw);
      S3.set(1, 1, 1);
      M4.compose(P3, Q4, S3);
      im.setMatrixAt(i, M4);
      aFlag[i * 4] = fl.kind;
      aFlag[i * 4 + 1] = (i * 1.37) % 6.283;

      P3.set(fl.x, gy, -fl.y);
      Q4.identity();
      S3.set(1, fl.h, 1);
      M4.compose(P3, Q4, S3);
      poles.setMatrixAt(i, M4);
    }
    geo.setAttribute("aFlag", new InstancedBufferAttribute(aFlag, 4));
    im.instanceMatrix.needsUpdate = poles.instanceMatrix.needsUpdate = true;
    scene.add(im, poles);
    ownedGeo.push(geo, pGeo); ownedMat.push(mat, pMat); ownedMesh.push(im, poles);
  }

  // 3. Hội An & festival night lanterns (1 draw call)
  let lanternIm = null, lanternGeo = null, lanternMat = null;
  let lastLit = NIGHT.uLamps.value, lastPx = 0, lastPy = 0, lastProbeT = -Infinity;
  const resyncHeights = (px, py) => {
    if (!lanternIm || !hoianAnchors.length) return;
    let near = false;
    for (const [hx, hy] of hoianAnchors) if (Math.hypot(px - hx, py - hy) < 350) { near = true; break; }
    if (!near) return;
    let dirty = false;
    Q4.identity(); S3.set(1, 1, 1);
    for (let i = 0; i < lanternList.length; i++) {
      const L = lanternList[i];
      if (Math.hypot(px - L.x, py - L.y) > 350) continue;
      const ny = surf(L.x, L.y) + (L.dy ?? 3.4);
      if (Math.abs(ny - L.z) > 0.05) {
        L.z = ny;
        P3.set(L.x, L.z, -L.y);
        M4.compose(P3, Q4, S3);
        lanternIm.setMatrixAt(i, M4);
        dirty = true;
      }
    }
    if (dirty) lanternIm.instanceMatrix.needsUpdate = true;
  };
  const syncLanternMesh = () => {
    if (!lanternList.length) return;
    if (lanternIm) {
      scene.remove(lanternIm);
      const mi = ownedMesh.indexOf(lanternIm); if (mi >= 0) ownedMesh.splice(mi, 1);
      const gi = ownedGeo.indexOf(lanternGeo); if (gi >= 0) ownedGeo.splice(gi, 1);
      const ti = ownedMat.indexOf(lanternMat); if (ti >= 0) ownedMat.splice(ti, 1);
      lanternGeo?.dispose(); lanternMat?.dispose();
    }
    const geo = lanternGeo = new SphereGeometry(0.18, 8, 6);
    geo.scale(1, 1.25, 1);
    const aCol = new Float32Array(lanternList.length * 3);
    const aPh = new Float32Array(lanternList.length);
    const mat = lanternMat = preserveGm(new ShaderMaterial({
      userData: { gm: { kind: "vfx_lantern", uWindTime: WIND.uWindTime, uWindStrength: WIND.uWindStrength, uLamps: NIGHT.uLamps } },
      uniforms: UniformsUtils.merge([UniformsLib.fog, { uWindTime: { value: 0 }, uWindStrength: { value: 1 }, uLamps: { value: 0 } }]),
      vertexShader: LANTERN_VERT,
      fragmentShader: LANTERN_FRAG,
      fog: true,
    }));
    Object.assign(mat.uniforms, { uWindTime: WIND.uWindTime, uWindStrength: WIND.uWindStrength, uLamps: NIGHT.uLamps });
    lanternIm = new InstancedMesh(geo, mat, lanternList.length);
    lanternIm.name = "vfxLanterns";
    lanternIm.frustumCulled = false;
    Q4.identity(); S3.set(1, 1, 1);
    for (let i = 0; i < lanternList.length; i++) {
      const L = lanternList[i];
      P3.set(L.x, L.z, -L.y);
      M4.compose(P3, Q4, S3);
      lanternIm.setMatrixAt(i, M4);
      aCol.set(L.col, i * 3);
      aPh[i] = L.ph;
    }
    geo.setAttribute("aLanternCol", new InstancedBufferAttribute(aCol, 3));
    geo.setAttribute("aPhase", new InstancedBufferAttribute(aPh, 1));
    lanternIm.instanceMatrix.needsUpdate = true;
    lanternIm.visible = lastLit > 0.02 || hoianAnchors.length > 0;
    if (w.gpu) { w.gpu.fixGeo?.(geo, lanternIm); lanternIm.material = w.gpu.nodeOf?.(mat, lanternIm) || mat; }
    scene.add(lanternIm);
    ownedGeo.push(geo); ownedMat.push(mat); ownedMesh.push(lanternIm);
  };
  syncLanternMesh();

  let disposed = false;
  if (C?.map && typeof globalThis.fetch === "function") {
    try {
      Promise.resolve(loadLandmarks()).then((reg) => {
        if (disposed || w.disposed || !reg?.landmarks) return;
        const before = hoianAnchors.length;
        scanLm(reg.landmarks, true);
        if (hoianAnchors.length > before) {
          addAnchorFallbackLanterns(before);
          syncLanternMesh();
          resyncHeights(lastPx, lastPy);
        }
      }).catch(() => null);
    } catch { /* unconfigured headless test without location */ }
  }

  return {
    follow(px, py) {
      lastPx = px; lastPy = py;
      resyncHeights(px, py);
    },
    view(px, py) {
      lastPx = px; lastPy = py;
      resyncHeights(px, py);
    },
    update(t) {
      if (t - lastProbeT >= 0.4) { lastProbeT = t; resyncHeights(lastPx, lastPy); }
    },
    setDay(d) {
      lastLit = d?.lit ?? NIGHT.uLamps.value;
      if (lanternIm) lanternIm.visible = lastLit > 0.02 || hoianAnchors.length > 0;
    },
    dispose() {
      disposed = true;
      for (const m of ownedMesh) scene.remove(m);
      for (const g of ownedGeo) g.dispose();
      for (const m of ownedMat) m.dispose();
      ownedMesh.length = 0; ownedGeo.length = 0; ownedMat.length = 0;
      lanternIm = null;
    },
  };
} });
