// Cultural VFX (Wave 4 M4-B): temple incense smoke (khói hương), wind-fluttering Vietnamese flags & five-colour bunting
// (cờ Tổ quốc / cờ phướn), and Hội An / festival night lanterns (đèn lồng). One instanced draw call per effect type,
// zero per-frame GC allocations, WebGL + WebGPU (gpu.js) parity, clean dispose().
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DataTexture, DoubleSide,
  InstancedBufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial, MeshLambertMaterial,
  PlaneGeometry, Quaternion, RGBAFormat, ShaderMaterial, SphereGeometry, SRGBColorSpace, UniformsLib, UniformsUtils, Vector3,
} from "../../../vendor/three/three.module.js";
import { mergeGeometries } from "../../../vendor/three/addons/utils/BufferGeometryUtils.js";
import { register } from "../registry.js";
import { preserveGm } from "../detail/mask.js";
import { track } from "../look/shade.js";
import { WIND } from "../assets.js";
import { NIGHT, seeThrough } from "../world/materials.js";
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
const FEATURED_CITY_RE = /^(hn|hue|hcm|dn|can-tho|hoi-an)$/i;

const SHOP_SIGNS = [
  ["PHỞ BÒ", "GIA TRUYỀN", "#a81d18", "#ffe26a", "#ffcf54"],
  ["CÀ PHÊ", "SỮA ĐÁ · TRÀ ĐÁ", "#2e1f16", "#f7ecd0", "#ffba68"],
  ["NHÀ THUỐC", "ĐẠT CHUẨN GPP", "#166838", "#ffffff", "#8ff0b6"],
  ["TẠP HÓA", "BÁN BUÔN · BÁN LẺ", "#1d4b94", "#ffffff", "#85c7ff"],
  ["SỬA XE", "RỬA XE · VÁ VỎ", "#22252a", "#ffd542", "#ff7048"],
  ["BÁNH MÌ", "NÓNG GIÒN", "#b84514", "#fff6df", "#ffd078"],
  ["CƠM TẤM", "SƯỜN BÌ CHẢ", "#9e1c24", "#fff3d0", "#ff9e7d"],
  ["TRÀ ĐÁ", "VỈA HÈ · GIẢI KHÁT", "#1a6d62", "#f4fff8", "#6cf2df"],
  ["BÚN CHẢ", "HÀ NỘI", "#b8231e", "#f5d23c", "#ffe08a"],
  ["BÚN BÒ", "HUẾ · GIA TRUYỀN", "#7a1d42", "#fff0c8", "#ff8ab8"],
  ["HỦ TIẾU", "NAM VANG", "#1f4e9a", "#ffe678", "#88c8ff"],
  ["CẮT TÓC", "GỘI ĐẦU", "#272a30", "#f4f6f8", "#6ee2ff"],
  ["CHÈ", "CUNG ĐÌNH", "#8a4814", "#fff4cf", "#ffca6e"],
  ["ĐIỆN THOẠI", "SIM THẺ · PHỤ KIỆN", "#134e7a", "#ffffff", "#66d8ff"],
  ["MAY ĐO", "ÁO DÀI · ÂU PHỤC", "#5e2256", "#ffefc8", "#f79ef0"],
  ["QUÁN ĂN", "BÌNH DÂN", "#c0392b", "#ffffff", "#ffd27a"],
];

function makeSignAtlas() {
  const cols = 4, rows = 4, cw = 128, ch = 64, W = cols * cw, H = rows * ch;
  const c = typeof document !== "undefined" ? document.createElement?.("canvas") : null;
  const g = c?.getContext?.("2d");
  if (!g) {
    const data = new Uint8Array(cols * rows * 4);
    const tmp = new Color();
    for (let i = 0; i < SHOP_SIGNS.length; i++) {
      tmp.set(SHOP_SIGNS[i][2]);
      data[i * 4] = Math.round(tmp.r * 255);
      data[i * 4 + 1] = Math.round(tmp.g * 255);
      data[i * 4 + 2] = Math.round(tmp.b * 255);
      data[i * 4 + 3] = 255;
    }
    const tex = new DataTexture(data, cols, rows, RGBAFormat);
    tex.colorSpace = SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }
  c.width = W; c.height = H;
  for (let i = 0; i < SHOP_SIGNS.length; i++) {
    const [t1, t2, bg, fg, led] = SHOP_SIGNS[i];
    const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
    g.fillStyle = bg;
    g.fillRect(x, y, cw, ch);
    g.strokeStyle = led;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x + 3, y + 3); g.lineTo(x + cw - 3, y + 3);
    g.lineTo(x + cw - 3, y + ch - 3); g.lineTo(x + 3, y + ch - 3);
    g.closePath();
    g.stroke();
    g.fillStyle = fg;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = 'bold 21px "Be Vietnam Pro", system-ui, sans-serif';
    g.fillText(t1, x + cw * 0.5, y + 23);
    g.font = '600 10px "Be Vietnam Pro", system-ui, sans-serif';
    g.fillText(t2, x + cw * 0.5, y + 46);
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeSignGeo() {
  const parts = [];
  const box = new BoxGeometry(1, 0.44, 0.06);
  const bc = new Float32Array(box.attributes.position.count * 3);
  for (let i = 0; i < bc.length; i += 3) { bc[i] = 0.20; bc[i + 1] = 0.22; bc[i + 2] = 0.25; }
  box.setAttribute("color", new BufferAttribute(bc, 3));
  box.setAttribute("aFace", new BufferAttribute(new Float32Array(box.attributes.position.count), 1));
  parts.push(box);

  const face = new PlaneGeometry(0.94, 0.38);
  face.translate(0, 0, 0.032);
  const fc = new Float32Array(face.attributes.position.count * 3).fill(1);
  face.setAttribute("color", new BufferAttribute(fc, 3));
  face.setAttribute("aFace", new BufferAttribute(new Float32Array(face.attributes.position.count).fill(1), 1));
  parts.push(face);

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

let _cloudTex = null;
function makeCloudTexture() {
  if (_cloudTex) return _cloudTex;
  if (typeof document === "undefined") {
    const tex = new DataTexture(new Uint8Array([255, 255, 255, 220, 255, 255, 255, 220, 255, 255, 255, 220, 255, 255, 255, 220]), 2, 2);
    tex.needsUpdate = true;
    return (_cloudTex = tex);
  }
  const c = document.createElement("canvas");
  c.width = 256; c.height = 128;
  const x = c.getContext("2d");
  if (x && typeof x.createRadialGradient === "function") {
    const lobes = [
      [128, 72, 62, 0.92, "255,253,248"],
      [76, 82, 46, 0.85, "246,249,255"],
      [180, 80, 48, 0.85, "246,249,255"],
      [102, 54, 42, 0.90, "255,255,252"],
      [154, 56, 40, 0.90, "255,255,252"],
      [48, 92, 30, 0.65, "232,240,252"],
      [208, 90, 32, 0.65, "232,240,252"],
    ];
    for (const [cx, cy, r, a, rgb] of lobes) {
      const g = x.createRadialGradient(cx, cy, r * 0.14, cx, cy, r);
      g.addColorStop(0, `rgba(${rgb},${a})`);
      g.addColorStop(0.55, `rgba(${rgb},${a * 0.55})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      x.fillStyle = g;
      x.beginPath();
      x.arc(cx, cy, r, 0, Math.PI * 2);
      x.fill();
    }
  } else if (x) {
    x.fillStyle = "rgba(255,255,255,0.8)";
    x.beginPath();
    x.arc(128, 64, 52, 0, Math.PI * 2);
    x.fill();
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return (_cloudTex = tex);
}

function makeCloudGeo() {
  // Multi-card layered cumulus billboards (soft painterly volumetric silhouette from any camera angle)
  const cards = [
    [0, 0.18, 0, 2.75, 1.45, 0],
    [-0.15, 0.22, 0.18, 2.55, 1.38, 0.62],
    [0.18, 0.14, -0.16, 2.50, 1.32, -0.62],
    [0, 0.36, 0, 2.10, 1.15, 1.25],
    [0, -0.10, 0, 2.65, 1.85, Math.PI * 0.5, true],
  ];
  const parts = cards.map(([px, py, pz, w, h, ry, horiz]) => {
    const p = new PlaneGeometry(w, h);
    if (horiz) p.rotateX(-Math.PI / 2);
    else p.rotateY(ry);
    p.translate(px, py, pz);
    const pos = p.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const t = Math.max(0, Math.min(1, (pos.getY(i) + 0.55) / 1.55));
      col[i * 3] = 0.80 + 0.20 * t;
      col[i * 3 + 1] = 0.85 + 0.15 * t;
      col[i * 3 + 2] = 0.93 + 0.07 * t;
    }
    p.setAttribute("color", new BufferAttribute(col, 3));
    return p;
  });
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  merged.computeVertexNormals();
  return merged;
}

const LANTERN_PAL = [
  [0.95, 0.24, 0.18], // crimson silk
  [0.98, 0.62, 0.16], // warm amber
  [0.98, 0.82, 0.28], // saffron gold
  [0.90, 0.30, 0.50], // lotus rose
  [0.28, 0.72, 0.42], // jade silk
];

const SMOKE_VERT = `uniform float uTime;
uniform float uWindStrength;
uniform vec2 uWindDir;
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
    sin(uTime * 0.9 + aSeed.w * 12.0 + ph * 4.0) * 0.32 + drift * 0.7 * uWindDir.x,
    rise,
    cos(uTime * 0.75 + aSeed.w * 9.0 + ph * 3.5) * 0.28 + drift * 0.7 * uWindDir.y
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
uniform vec2 uWindDir;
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
  // it streams from its pole the way the wind blows (every tree's and garment's wind) and hangs down in a calm
  float th = 1.3 * (1.0 - smoothstep(0.03, 0.65, uWindStrength));
  vec3 d = vec3(uWindDir.x * cos(th), -sin(th), uWindDir.y * cos(th));
  vec3 wp = (modelMatrix * instanceMatrix * vec4(0.0, p.y, 0.0, 1.0)).xyz + d * p.x + vec3(-uWindDir.y, 0.0, uWindDir.x) * wave * u * (0.25 + 0.85 * uWindStrength);
  wp.y -= (1.0 - cos(u * 0.55)) * 0.08 * u;
  vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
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
  vec2 ba = vec2(0.587785252, 0.809016994) * 0.381966 - vec2(0.0, 1.0);
  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}
void main() {
  vec3 c;
  if (vKind < 0.5) {
    vec2 sp = (vUv - vec2(0.5, 0.5)) * vec2(1.5, 1.0);
    float s = smoothstep(0.02, -0.015, star5(sp, 0.3));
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

/** Flags on poles: rows {x, y, kind (0 the national flag, 1 the five-colour festival flag), h (pole, m), yaw}, surf(x, y) the
 *  ground → {im (the cloth, waving with WIND), poles, geos, mats}. The caller adds and disposes them. */
export function flagCloth(flagList, surf) {
  const geo = new PlaneGeometry(1.05, 0.66, 8, 2);
  geo.translate(0.525, 0, 0);
  const aFlag = new Float32Array(flagList.length * 4), M4 = new Matrix4(), P3 = new Vector3(), Q4 = new Quaternion(), S3 = new Vector3();
  const mat = preserveGm(new ShaderMaterial({
    userData: { gm: { kind: "vfx_flag", uWindTime: WIND.uWindTime, uWindStrength: WIND.uWindStrength } },
    uniforms: UniformsUtils.merge([UniformsLib.fog, { uWindTime: { value: 0 }, uWindStrength: { value: 1 }, uWindDir: { value: null } }]),
    vertexShader: FLAG_VERT,
    fragmentShader: FLAG_FRAG,
    side: DoubleSide,
    fog: true,
  }));
  Object.assign(mat.uniforms, { uWindTime: WIND.uWindTime, uWindStrength: WIND.uWindStrength, uWindDir: WIND.uWindDir });
  const im = new InstancedMesh(geo, mat, flagList.length);
  im.frustumCulled = false;

  const pGeo = new CylinderGeometry(0.032, 0.042, 1, 6);
  pGeo.translate(0, 0.5, 0);
  const pMat = seeThrough(new MeshBasicMaterial({ color: "#b6b1a6" }));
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
  return { im, poles, geos: [geo, pGeo], mats: [mat, pMat] };
}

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

  const waterPts = [];
  for (const r of C.rivers || []) {
    if (r[0] <= 0) continue;
    for (let i = 1; i + 1 < r.length && waterPts.length < 240; i += 4) waterPts.push([r[i], r[i + 1]]);
  }
  for (const wp of C.water || []) {
    if (wp.length >= 2 && waterPts.length < 320) waterPts.push([wp[0], wp[1]]);
  }
  const isRiverside = (x, y) => {
    for (let i = 0; i < waterPts.length; i++) {
      if (Math.hypot(x - waterPts[i][0], y - waterPts[i][1]) < 95) return true;
    }
    return false;
  };
  const isFeaturedCity = FEATURED_CITY_RE.test(C?.id || "");

  const MAX_LANTERNS = 360, ANCHOR_RESERVE = 64;
  const addFrontLanterns = () => {
    const genCap = C?.map || hoianAnchors.length ? MAX_LANTERNS - ANCHOR_RESERVE : MAX_LANTERNS;
    for (let i = 0; i < kitFronts.length && lanternList.length < MAX_LANTERNS; i++) {
      const f = kitFronts[i], mx = (f.ax + f.bx) * 0.5, my = (f.ay + f.by) * 0.5;
      const nearHoian = hoianAnchors.some(([hx, hy]) => Math.hypot(mx - hx, my - hy) < 220);
      const isOldHouse = HOIAN_HOUSE_RE.test(f.asset || f.model || f.style || "");
      const riverside = isFeaturedCity && isRiverside(mx, my);
      const oldQuarter = isFeaturedCity && ((C?.id === "hn" || C?.id === "hue" || C?.id === "hoi-an") ? i % 5 === 0 : i % 8 === 0);
      if (isFest && i % 6 === 0 && flagList.length < 160 && !lanternList.length) {
        const yaw = Math.atan2(f.by - f.ay, f.bx - f.ax);
        flagList.push({ x: mx, y: my, kind: isTet && i % 12 === 0 ? 1 : 0, h: 4.4, yaw });
      }
      const cap = nearHoian || isOldHouse ? MAX_LANTERNS : genCap;
      if ((nearHoian || isOldHouse || riverside || oldQuarter || (isFest && i % 4 === 0)) && lanternList.length < cap) {
        const dx = f.bx - f.ax, dy = f.by - f.ay, L = Math.hypot(dx, dy) || 1;
        const n = (nearHoian || isOldHouse) ? Math.min(5, Math.max(3, Math.round(L / 1.4))) : Math.min(3, Math.max(2, Math.round(L / 2.2)));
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

  if (isFest || hoianAnchors.length || isFeaturedCity || kitFronts.some((f) => HOIAN_HOUSE_RE.test(f.asset || f.model || f.style || ""))) {
    addFrontLanterns();
  }
  if (hoianAnchors.length) addAnchorFallbackLanterns(0);

  const ownedGeo = [], ownedMat = [], ownedMesh = [], ownedTex = [];
  const M4 = new Matrix4(), Q4 = new Quaternion(), P3 = new Vector3(), S3 = new Vector3();

  // 1. Temple incense smoke (1 draw call)
  if (smokePts.length) {
    const WISP_PER = 6, total = smokePts.length * WISP_PER;
    const geo = new PlaneGeometry(1, 1);
    const seed = new Float32Array(total * 4);
    const mat = preserveGm(new ShaderMaterial({
      userData: { gm: { kind: "vfx_smoke", uTime: WIND.uWindTime, uWindStrength: WIND.uWindStrength } },
      uniforms: UniformsUtils.merge([UniformsLib.fog, { uTime: { value: 0 }, uWindStrength: { value: 1 }, uWindDir: { value: null } }]),
      vertexShader: SMOKE_VERT,
      fragmentShader: SMOKE_FRAG,
      transparent: true,
      depthWrite: false,
      fog: true,
    }));
    Object.assign(mat.uniforms, { uTime: WIND.uWindTime, uWindStrength: WIND.uWindStrength, uWindDir: WIND.uWindDir });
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
    const { im, poles, geos, mats } = flagCloth(flagList, surf);
    scene.add(im, poles);
    ownedGeo.push(...geos); ownedMat.push(...mats); ownedMesh.push(im, poles);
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
    w.markRefl?.(lanternIm);
    scene.add(lanternIm);
    ownedGeo.push(geo); ownedMat.push(mat); ownedMesh.push(lanternIm);
  };
  syncLanternMesh();

  // 4. Instanced emissive Vietnamese shopfront signboards mapped onto bgeo.kit shopfronts
  let signMat = null, signIm = null;
  if (kitFronts.length && !C?.occupier_built) {
    const picked = [];
    const MAX_SIGNS = 640;
    for (let i = 0; i < kitFronts.length && picked.length < MAX_SIGNS; i++) {
      const f = kitFronts[i];
      const L = Math.hypot(f.bx - f.ax, f.by - f.ay);
      if (L < 2.6 || L > 12) continue;
      if (((f.k || i) % 10) >= 6) continue;
      picked.push([f, L, (i * 7 + (f.k || 0)) % SHOP_SIGNS.length]);
    }
    if (picked.length) {
      const atlas = makeSignAtlas();
      ownedTex.push(atlas);
      const geo = makeSignGeo();
      const rect = new InstancedBufferAttribute(new Float32Array(picked.length * 4), 4);
      geo.setAttribute("sgR", rect);
      signMat = track(preserveGm(new MeshLambertMaterial({
        map: atlas,
        emissiveMap: atlas,
        emissive: new Color("#ffffff"),
        emissiveIntensity: lastLit > 0.05 ? lastLit * 1.25 : 0,
        vertexColors: true,
      })));
      signMat.onBeforeCompile = (s) => {
        s.vertexShader = s.vertexShader
          .replace("#include <common>", "#include <common>\nattribute vec4 sgR;\nattribute float aFace;\nvarying float vSignFace;")
          .replace("#include <uv_vertex>", "#include <uv_vertex>\nvSignFace = aFace;\n#ifdef USE_MAP\nvMapUv = uv * sgR.zw + sgR.xy;\n#endif\n#ifdef USE_EMISSIVEMAP\nvEmissiveMapUv = uv * sgR.zw + sgR.xy;\n#endif");
        s.fragmentShader = s.fragmentShader
          .replace("#include <common>", "#include <common>\nvarying float vSignFace;")
          .replace("#include <map_fragment>", "#ifdef USE_MAP\nvec4 sampledDiffuseColor = texture2D( map, vMapUv );\ndiffuseColor *= mix( vec4( 1.0 ), sampledDiffuseColor, step( 0.5, vSignFace ) );\n#endif")
          .replace("#include <emissivemap_fragment>", "#ifdef USE_EMISSIVEMAP\nvec4 emissiveColor = texture2D( emissiveMap, vEmissiveMapUv );\ntotalEmissiveRadiance *= emissiveColor.rgb * step( 0.5, vSignFace );\n#endif");
      };
      signMat.customProgramCacheKey = () => "sign3d";
      signMat.userData.gm = { sign: true };
      signIm = new InstancedMesh(geo, signMat, picked.length);
      signIm.name = "vfxShopSigns";
      signIm.castShadow = false;
      signIm.receiveShadow = false;
      const UP_V = new Vector3(0, 1, 0);
      for (let i = 0; i < picked.length; i++) {
        const [f, L, cell] = picked[i];
        const mx = (f.ax + f.bx) * 0.5, my = (f.ay + f.by) * 0.5;
        const yaw = f.yaw ?? Math.atan2(f.by - f.ay, f.bx - f.ax);
        const fx = Math.sin(yaw), fz = Math.cos(yaw);
        const sy = Math.max(surf(mx, my), f.g ?? 0) + Math.min(3.55, Math.max(2.65, (f.h || 4) * 0.66));
        const sw = Math.min(2.6, Math.max(1.3, L * 0.44));
        P3.set(mx + fx * 0.22, sy, -my + fz * 0.22);
        Q4.setFromAxisAngle(UP_V, yaw);
        S3.set(sw, 1.25, 1);
        M4.compose(P3, Q4, S3);
        signIm.setMatrixAt(i, M4);
        const col = cell % 4, row = Math.floor(cell / 4);
        rect.setXYZW(i, col / 4, 1 - (row + 1) / 4, 0.25, 0.25);
      }
      rect.needsUpdate = true;
      signIm.instanceMatrix.needsUpdate = true;
      signIm.computeBoundingSphere();
      if (w.gpu) { w.gpu.fixGeo?.(geo, signIm); signIm.material = w.gpu.nodeOf?.(signMat, signIm) || signMat; }
      w.markRefl?.(signIm);
      scene.add(signIm);
      ownedGeo.push(geo); ownedMat.push(signMat); ownedMesh.push(signIm);
    }
  }

  // 5. 3D multi-layer drifting soft painterly cumulus cloud clusters (y = 320m, 480m, 640m)
  const CLOUD_LAYERS = [320, 480, 640];
  const CLOUDS_PER_LAYER = 28;
  const CLOUD_N = CLOUD_LAYERS.length * CLOUDS_PER_LAYER;
  const CLOUD_SPAN = 4400;
  const cloudTex = makeCloudTexture();
  const cloudGeo = makeCloudGeo();
  const cloudMat = new MeshLambertMaterial({
    map: cloudTex,
    color: 0xffffff,
    emissive: new Color(0x000000),
    emissiveIntensity: 1,
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
    alphaTest: 0.02,
    depthWrite: false,
    side: DoubleSide,
    fog: true,
  });
  const cloudIm = new InstancedMesh(cloudGeo, cloudMat, CLOUD_N);
  cloudIm.name = "vfxClouds";
  cloudIm.castShadow = false;
  cloudIm.receiveShadow = false;
  cloudIm.frustumCulled = false;
  const cloudData = new Float32Array(CLOUD_N * 9); // x0, y, z0, sx, sy, sz, yaw, layer, thresh
  const cloudWrap = (v, center) => center + (((v - center + CLOUD_SPAN * 0.5) % CLOUD_SPAN) + CLOUD_SPAN) % CLOUD_SPAN - CLOUD_SPAN * 0.5;
  const h01 = (n) => {
    const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  for (let i = 0; i < CLOUD_N; i++) {
    const li = i % CLOUD_LAYERS.length;
    const alt = CLOUD_LAYERS[li] + (h01(i * 3 + 1) - 0.5) * 28;
    const x0 = (h01(i * 5 + 2) - 0.5) * CLOUD_SPAN;
    const z0 = (h01(i * 7 + 3) - 0.5) * CLOUD_SPAN;
    const sx = 28 + h01(i * 11 + 4) * 34 + li * 8;
    const sy = 11 + h01(i * 13 + 5) * 10;
    const sz = 22 + h01(i * 17 + 6) * 26 + li * 6;
    const yaw = h01(i * 19 + 7) * Math.PI * 2;
    const thresh = (i + 0.5) / CLOUD_N;
    const off = i * 9;
    cloudData[off] = x0; cloudData[off + 1] = alt; cloudData[off + 2] = z0;
    cloudData[off + 3] = sx; cloudData[off + 4] = sy; cloudData[off + 5] = sz;
    cloudData[off + 6] = yaw; cloudData[off + 7] = li; cloudData[off + 8] = thresh;
  }
  const UP_C = new Vector3(0, 1, 0), CLOUD_DAY = new Color(0xffffff), CLOUD_RAIN = new Color(0x5d6673), CLOUD_DUSK = new Color(0xffbe8a), CLOUD_NIGHT = new Color(0x1e2840), CLOUD_EM_DUSK = new Color(0xff8a48), CLOUD_EM_NIGHT = new Color(0x1c253d);
  let lastCloudT = 0, lastDusk = 0, lastNight = 0;
  const updateClouds = (t, px, py) => {
    lastCloudT = t;
    const cov = Math.max(0.1, Math.min(1, w.cloudLevel ?? 0.35));
    const maxTh = 0.25 + 0.78 * cov;
    const ws = 0.5 + 0.5 * (WIND.uWindStrength?.value ?? 1);
    const cx = px || 0, cz = -(py || 0);
    for (let i = 0; i < CLOUD_N; i++) {
      const off = i * 9;
      const li = cloudData[off + 7], th = cloudData[off + 8];
      const vis = Math.max(0, Math.min(1, (maxTh - th + 0.12) / 0.16));
      if (vis <= 0.005) {
        S3.set(0, 0, 0);
        M4.makeScale(0, 0, 0);
        cloudIm.setMatrixAt(i, M4);
        continue;
      }
      const sp = (2.0 + li * 1.15) * ws;
      const wx = cloudWrap(cloudData[off] + t * sp * 0.85, cx);
      const wz = cloudWrap(cloudData[off + 2] + t * sp * 0.52, cz);
      P3.set(wx, cloudData[off + 1], wz);
      Q4.setFromAxisAngle(UP_C, cloudData[off + 6]);
      S3.set(cloudData[off + 3] * vis, cloudData[off + 4] * vis, cloudData[off + 5] * vis);
      M4.compose(P3, Q4, S3);
      cloudIm.setMatrixAt(i, M4);
    }
    cloudIm.instanceMatrix.needsUpdate = true;
    const rain = Math.max(0, Math.min(1, w.rainLevel ?? 0));
    cloudMat.color.copy(CLOUD_DAY).lerp(CLOUD_DUSK, lastDusk * 0.72).lerp(CLOUD_RAIN, rain * 0.76).lerp(CLOUD_NIGHT, lastNight * 0.85);
    const emDusk = lastDusk * 0.36 * (1 - rain * 0.65), emNight = lastNight * 0.14;
    cloudMat.emissive.setRGB(
      CLOUD_EM_DUSK.r * emDusk + CLOUD_EM_NIGHT.r * emNight,
      CLOUD_EM_DUSK.g * emDusk + CLOUD_EM_NIGHT.g * emNight,
      CLOUD_EM_DUSK.b * emDusk + CLOUD_EM_NIGHT.b * emNight,
    );
    cloudMat.opacity = Math.max(0.28, Math.min(0.88, 0.52 + cov * 0.28 + rain * 0.14 - lastNight * 0.14));
  };
  updateClouds(0, 0, 0);
  scene.add(w.markRefl?.(cloudIm) || cloudIm);
  ownedGeo.push(cloudGeo); ownedMat.push(cloudMat); ownedMesh.push(cloudIm);

  // 5. Pooled wheel water spray & braking skid decals (zero per-frame heap allocations)
  const SPRAY_CAP = 128, SKID_CAP = 192;
  const sprayPool = Array.from({ length: SPRAY_CAP }, () => ({ active: false, life: 0, maxLife: 0.45, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s0: 0.4 }));
  let sprayCursor = 0, lastUpdT = null;
  const sprayMat = new MeshBasicMaterial({ color: "#e6f0f8", transparent: true, opacity: 0.44, depthWrite: false, side: DoubleSide });
  const sprayGeo = mergeGeometries([new PlaneGeometry(1, 1), new PlaneGeometry(1, 1).rotateY(Math.PI / 2)]);
  const sprayIm = new InstancedMesh(sprayGeo, sprayMat, SPRAY_CAP);
  sprayIm.name = "vfxWheelSpray";
  sprayIm.frustumCulled = false; sprayIm.count = 0; sprayIm.visible = false;
  scene.add(sprayIm);
  ownedGeo.push(sprayGeo); ownedMat.push(sprayMat); ownedMesh.push(sprayIm);

  const skidPool = Array.from({ length: SKID_CAP }, () => ({ active: false, born: 0, x: 0, y: 0, z: 0, yaw: 0, scale: 1 }));
  let skidCursor = 0, skidCurT = 0;
  const skidGeo = new PlaneGeometry(0.24, 0.92);
  skidGeo.rotateX(-Math.PI / 2);
  const skidMat = new MeshBasicMaterial({ color: "#1a1b1f", transparent: true, opacity: 0.44, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -12 });
  const skidIm = new InstancedMesh(skidGeo, skidMat, SKID_CAP);
  skidIm.name = "vfxSkidMarks";
  skidIm.frustumCulled = false; skidIm.count = 0; skidIm.visible = false;
  scene.add(skidIm);
  ownedGeo.push(skidGeo); ownedMat.push(skidMat); ownedMesh.push(skidIm);

  const vfxStats = { sprayActive: 0, skidActive: 0, spraySpawned: 0, skidSpawned: 0 };
  const spawnSpray = (x, y, z, vx = 0, vy = 1.4, vz = 0, scale = 0.42) => {
    const p = sprayPool[sprayCursor++ % SPRAY_CAP];
    p.active = true; p.life = 0; p.maxLife = 0.38 + (sprayCursor % 5) * 0.04;
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.s0 = scale;
    vfxStats.spraySpawned++;
  };
  const spawnSplash = (x, y, z, strength = 1.0) => {
    const n = strength > 1.0 ? 10 : strength > 0.6 ? 6 : 3;
    for (let i = 0; i < n; i++) {
      const a = ((i / n) * Math.PI * 2) + (sprayCursor % 7) * 0.17;
      const spd = (0.7 + (i % 3) * 0.45) * (0.65 + strength * 0.5);
      spawnSpray(x + Math.cos(a) * 0.18, y + 0.08, z + Math.sin(a) * 0.18, Math.cos(a) * spd, 1.15 + strength * 1.35 + (i % 2) * 0.3, Math.sin(a) * spd, 0.24 + strength * 0.12);
    }
  };
  const spawnSkid = (x, y, z, yaw = 0, scale = 1) => {
    const k = skidPool[skidCursor++ % SKID_CAP];
    k.active = true; k.born = skidCurT;
    k.x = x; k.y = y + 0.028; k.z = z; k.yaw = yaw; k.scale = scale;
    vfxStats.skidSpawned++;
  };
  const syncSprayAndSkids = (t) => {
    const dt = lastUpdT == null ? 0.016 : Math.max(0, Math.min(0.1, t - lastUpdT));
    lastUpdT = t;
    skidCurT = t;
    let sn = 0;
    Q4.identity();
    for (let i = 0; i < SPRAY_CAP; i++) {
      const p = sprayPool[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) { p.active = false; continue; }
      const u = p.life / p.maxLife;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.vy -= 4.8 * dt;
      const sc = p.s0 * (0.65 + u * 1.35) * (1 - u * 0.45);
      P3.set(p.x, p.y, p.z);
      S3.set(sc, sc, sc);
      M4.compose(P3, Q4, S3);
      sprayIm.setMatrixAt(sn++, M4);
    }
    sprayIm.count = sn;
    sprayIm.visible = sn > 0;
    if (sn > 0) sprayIm.instanceMatrix.needsUpdate = true;
    vfxStats.sprayActive = sn;

    let kn = 0;
    for (let i = 0; i < SKID_CAP; i++) {
      const k = skidPool[i];
      if (!k.active) continue;
      const age = t - k.born;
      if (age > 18 || age < -1) { k.active = false; continue; }
      const fade = age > 14 ? Math.max(0.05, 1 - (age - 14) / 4) : 1;
      P3.set(k.x, k.y, k.z);
      Q4.setFromAxisAngle(UP_AXIS, k.yaw);
      S3.set(k.scale * fade, 1, k.scale);
      M4.compose(P3, Q4, S3);
      skidIm.setMatrixAt(kn++, M4);
    }
    skidIm.count = kn;
    skidIm.visible = kn > 0;
    if (kn > 0) skidIm.instanceMatrix.needsUpdate = true;
    vfxStats.skidActive = kn;
  };
  const UP_AXIS = new Vector3(0, 1, 0);
  w.vfx = { spawnSpray, spawnSplash, spawnSkid, stats: vfxStats };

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
      updateClouds(t, lastPx, lastPy);
      syncSprayAndSkids(t);
    },
    setDay(d) {
      lastLit = d?.lit ?? NIGHT.uLamps.value;
      lastDusk = d?.dusk ?? 0;
      lastNight = d?.night ?? 0;
      if (lanternIm) lanternIm.visible = lastLit > 0.02 || hoianAnchors.length > 0;
      if (signMat) signMat.emissiveIntensity = lastLit > 0.05 ? lastLit * 1.25 : 0;
      updateClouds(lastCloudT, lastPx, lastPy);
    },
    dispose() {
      disposed = true;
      for (const m of ownedMesh) scene.remove(m);
      for (const g of ownedGeo) g.dispose();
      for (const m of ownedMat) m.dispose();
      for (const tx of ownedTex) tx.dispose();
      ownedMesh.length = 0; ownedGeo.length = 0; ownedMat.length = 0; ownedTex.length = 0;
      lanternIm = null; signIm = null; signMat = null;
    },
  };
} });
