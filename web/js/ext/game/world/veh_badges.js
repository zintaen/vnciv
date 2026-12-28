// Per-brand metallic 3D emblems (Honda, Yamaha, VinFast, Toyota, Thaco, Samco, Thống Nhất),
// crisp VN livery door/roof CanvasTexture decals, and dynamic Raycaster+Box3 body surface probing.
import {
  Box3, BufferAttribute, BufferGeometry, CanvasTexture, DataTexture, Group, LinearFilter,
  Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry,
  RGBAFormat, SRGBColorSpace, Vector3,
} from "../../../vendor/three/three.module.js";
import { wear } from "../look/shade.js";

export const BADGE_CACHE_CAP = 24;
export const DECAL_CACHE_CAP = 24;

const badgeCache = new Map();
const decalCache = new Map();
let fallbackTex = null;
let planeGeo = null;

function getFallbackTexture() {
  if (fallbackTex) return fallbackTex;
  fallbackTex = new DataTexture(new Uint8Array([220, 224, 232, 255]), 1, 1, RGBAFormat);
  fallbackTex.needsUpdate = true;
  fallbackTex.userData = { shared: true, badgeFallback: true };
  return fallbackTex;
}

function getSharedGeos() {
  if (!planeGeo) planeGeo = new PlaneGeometry(1, 1);
  return { plane: planeGeo };
}

/** Resolve canonical lowercase brand key from modelSpec, variant, livery, or vehicle id. */
export function resolveBrandKey({ id = "", modelSpec = null, variant = "", livery = "" } = {}) {
  const mId = String(modelSpec?.modelId || "").toLowerCase();
  const rawBrand = String(modelSpec?.brand || "").toLowerCase();
  const livKey = String(typeof livery === "string" ? livery : livery?.key || modelSpec?.livery || "").toLowerCase();

  if (mId.startsWith("honda_") || mId === "wave_alpha_110" || rawBrand === "honda") return "honda";
  if (mId.startsWith("yamaha_") || rawBrand === "yamaha") return "yamaha";
  if (mId.startsWith("vinfast_") || rawBrand === "vinfast" || livKey === "ev_cyan") return "vinfast";
  if (mId.startsWith("toyota_") || rawBrand === "toyota" || livKey === "classic_taxi" || livKey === "emerald_taxi") return "toyota";
  if (mId.startsWith("thaco_") || rawBrand === "thaco") return "thaco";
  if (mId.startsWith("samco_") || rawBrand === "samco" || livKey === "city_bus_blue") return "samco";
  if (mId === "thong_nhat" || rawBrand.includes("thống nhất") || rawBrand.includes("thong nhat")) return "thong_nhat";

  const k = String(id || "").toLowerCase();
  const v = String(variant || "").toLowerCase();
  if (v === "escooter" || v === "hatch") return "vinfast";
  if (k === "bicycle") return "thong_nhat";
  if (k === "underbone" || k === "scooter") return "honda";
  if (k === "sedan" || k === "suv") return "toyota";
  if (k === "bus") return "thaco";
  return null;
}

function makeChromeGrad(ctx, w, h, dark = false) {
  const g = ctx.createLinearGradient(0, 0, w, h);
  if (dark) {
    g.addColorStop(0, "#1d222b");
    g.addColorStop(0.5, "#101319");
    g.addColorStop(1, "#272d38");
  } else {
    g.addColorStop(0, "#ffffff");
    g.addColorStop(0.45, "#cfd6e0");
    g.addColorStop(0.7, "#9ba4b2");
    g.addColorStop(1, "#eef2f8");
  }
  return g;
}

function roundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawBrandBadgeCanvas(canvas, brand, role) {
  const w = canvas.width, h = canvas.height;
  const ctx = canvas.getContext?.("2d");
  if (!ctx || typeof ctx.fillRect !== "function") return false;
  ctx.clearRect(0, 0, w, h);

  const cx = w * 0.5, cy = h * 0.5;
  const chrome = makeChromeGrad(ctx, w, h, false);
  const darkBg = makeChromeGrad(ctx, w, h, true);

  if (brand === "honda") {
    const isMoto = role === "moto";
    roundRect(ctx, 8, 8, w - 16, h - 16, isMoto ? 18 : 22);
    ctx.fillStyle = isMoto ? "#b41c24" : darkBg;
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = chrome;
    ctx.stroke();

    ctx.fillStyle = chrome;
    ctx.beginPath();
    if (isMoto) {
      // Stylized Honda wing silhouette
      ctx.moveTo(w * 0.18, h * 0.68);
      ctx.lineTo(w * 0.34, h * 0.24);
      ctx.lineTo(w * 0.82, h * 0.34);
      ctx.lineTo(w * 0.56, h * 0.44);
      ctx.lineTo(w * 0.78, h * 0.50);
      ctx.lineTo(w * 0.50, h * 0.58);
      ctx.lineTo(w * 0.72, h * 0.66);
      ctx.lineTo(w * 0.18, h * 0.68);
    } else {
      // Iconic trapezoidal Honda H
      ctx.moveTo(w * 0.27, h * 0.22);
      ctx.lineTo(w * 0.40, h * 0.22);
      ctx.lineTo(w * 0.42, h * 0.47);
      ctx.lineTo(w * 0.58, h * 0.47);
      ctx.lineTo(w * 0.60, h * 0.22);
      ctx.lineTo(w * 0.73, h * 0.22);
      ctx.lineTo(w * 0.69, h * 0.78);
      ctx.lineTo(w * 0.57, h * 0.78);
      ctx.lineTo(w * 0.56, h * 0.58);
      ctx.lineTo(w * 0.44, h * 0.58);
      ctx.lineTo(w * 0.43, h * 0.78);
      ctx.lineTo(w * 0.31, h * 0.78);
    }
    ctx.closePath();
    ctx.fill();
  } else if (brand === "yamaha") {
    const r = Math.min(w, h) * 0.42;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = "#161d2e";
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = chrome;
    ctx.stroke();

    ctx.strokeStyle = chrome;
    ctx.lineCap = "round";
    for (let k = 0; k < 3; k++) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((k * Math.PI * 2) / 3);
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(0, r * 0.76);
      ctx.lineTo(0, -r * 0.72);
      ctx.moveTo(-r * 0.18, -r * 0.32);
      ctx.lineTo(-r * 0.18, -r * 0.72);
      ctx.moveTo(r * 0.18, -r * 0.32);
      ctx.lineTo(r * 0.18, -r * 0.72);
      ctx.stroke();
      ctx.restore();
    }
  } else if (brand === "vinfast") {
    roundRect(ctx, 8, 8, w - 16, h - 16, 20);
    ctx.fillStyle = "#141a24";
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#54637a";
    ctx.stroke();

    // Signature double-arm chrome V-wing emblem
    ctx.fillStyle = chrome;
    ctx.beginPath();
    ctx.moveTo(w * 0.14, h * 0.24);
    ctx.lineTo(w * 0.32, h * 0.24);
    ctx.lineTo(w * 0.50, h * 0.64);
    ctx.lineTo(w * 0.68, h * 0.24);
    ctx.lineTo(w * 0.86, h * 0.24);
    ctx.lineTo(w * 0.54, h * 0.82);
    ctx.lineTo(w * 0.46, h * 0.82);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "#88c8df";
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(w * 0.28, h * 0.28);
    ctx.lineTo(w * 0.50, h * 0.72);
    ctx.lineTo(w * 0.72, h * 0.28);
    ctx.stroke();
  } else if (brand === "toyota") {
    ctx.fillStyle = darkBg;
    ctx.beginPath();
    ctx.ellipse(cx, cy, w * 0.44, h * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = chrome;
    ctx.lineWidth = 6;
    ctx.stroke();

    // Inner horizontal & vertical interlocking ovals
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(cx, cy - h * 0.08, w * 0.30, h * 0.14, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(cx, cy, w * 0.12, h * 0.31, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (brand === "thaco" || brand === "samco") {
    const isSamco = brand === "samco";
    roundRect(ctx, 6, 14, w - 12, h - 28, 16);
    ctx.fillStyle = isSamco ? "#8c1d24" : "#154684";
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = chrome;
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = `900 ${Math.round(h * 0.30)}px "Helvetica Neue", Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(isSamco ? "SAMCO" : "THACO", cx, cy + 1, w - 26);
  } else if (brand === "thong_nhat") {
    roundRect(ctx, 18, 6, w - 36, h - 12, 18);
    ctx.fillStyle = "#9e1c22";
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#f2c64d";
    ctx.stroke();
    // Classic golden star crest
    ctx.fillStyle = "#ffd85a";
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? Math.min(w, h) * 0.24 : Math.min(w, h) * 0.10;
      const sx = cx + Math.cos(ang) * rad, sy = cy - h * 0.05 + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fill();
    ctx.font = `800 ${Math.round(h * 0.14)}px Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("TN", cx, h * 0.78);
  } else {
    return false;
  }
  return true;
}

function lruSet(map, cap, key, entry) {
  if (map.size >= cap) {
    const oldest = map.keys().next().value;
    map.delete(oldest);
  }
  map.set(key, entry);
  return entry;
}

/** Cached brand badge `{ texture, material }` (bounded <= BADGE_CACHE_CAP = 24). */
export function getBrandBadgeAssets(brand, role = "car") {
  const b = String(brand || "").toLowerCase();
  const r = role === "moto" || role === "bus" || role === "bike" ? role : "car";
  const key = `${b}|${r}`;
  const hit = badgeCache.get(key);
  if (hit) {
    badgeCache.delete(key);
    badgeCache.set(key, hit);
    return hit;
  }

  let texture = null;
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    c.width = r === "bus" ? 192 : 128;
    c.height = 128;
    if (drawBrandBadgeCanvas(c, b, r)) {
      texture = new CanvasTexture(c);
      texture.colorSpace = SRGBColorSpace;
      texture.minFilter = LinearFilter;
      texture.magFilter = LinearFilter;
      texture.userData = { shared: true, brand: b, role: r };
    }
  }
  if (!texture) texture = getFallbackTexture();

  const material = new MeshStandardMaterial({
    map: texture,
    transparent: true,
    alphaTest: 0.25,
    roughness: 0.24,
    metalness: 0.65,
    name: `_veh_badge_mat_${b}_${r}`,
  });
  return lruSet(badgeCache, BADGE_CACHE_CAP, key, { texture, material });
}

function drawLiveryDecalCanvas(canvas, key) {
  const w = canvas.width, h = canvas.height;
  const ctx = canvas.getContext?.("2d");
  if (!ctx || typeof ctx.fillRect !== "function") return false;
  ctx.clearRect(0, 0, w, h);

  if (key === "taxi_ev_door") {
    ctx.fillStyle = "#f4f1e8";
    ctx.fillRect(0, 0, w, Math.round(h * 0.24));
    ctx.fillStyle = "#0a4c4b";
    ctx.fillRect(0, Math.round(h * 0.78), w, Math.round(h * 0.22));
    ctx.fillStyle = "#00a89c";
    ctx.fillRect(0, Math.round(h * 0.24), w, Math.round(h * 0.54));
    ctx.fillStyle = "#ffffff";
    ctx.font = `900 ${Math.round(h * 0.36)}px "Helvetica Neue", Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("XANH SM", w * 0.45, h * 0.51, w * 0.64);
    ctx.fillStyle = "#72f2e4";
    ctx.font = `800 ${Math.round(h * 0.24)}px Arial, sans-serif`;
    ctx.fillText("EV", w * 0.86, h * 0.51);
  } else if (key === "taxi_ev_roof") {
    ctx.fillStyle = "#00a89c";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#72f2e4";
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = "#ffffff";
    ctx.font = `900 ${Math.round(h * 0.44)}px Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("XANH SM", w * 0.5, h * 0.52, w - 24);
  } else if (key === "taxi_classic_door") {
    ctx.fillStyle = "#1d7f46";
    ctx.fillRect(0, 0, w, Math.round(h * 0.56));
    ctx.fillStyle = "#b92b27";
    ctx.fillRect(0, Math.round(h * 0.58), w, Math.round(h * 0.42));
    ctx.fillStyle = "#ffffff";
    ctx.font = `900 ${Math.round(h * 0.34)}px Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("VINASUN", w * 0.36, h * 0.30, w * 0.56);
    ctx.fillStyle = "#fff4d0";
    ctx.font = `700 ${Math.round(h * 0.24)}px Arial, sans-serif`;
    ctx.fillText("38.27.27.27", w * 0.78, h * 0.80, w * 0.38);
  } else if (key === "taxi_emerald_door") {
    ctx.fillStyle = "#f4f1e8";
    ctx.fillRect(0, 0, w, Math.round(h * 0.62));
    ctx.fillStyle = "#ffd85a";
    ctx.fillRect(0, Math.round(h * 0.64), w, Math.round(h * 0.36));
    ctx.fillStyle = "#156838";
    ctx.font = `900 ${Math.round(h * 0.36)}px Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("MAI LINH", w * 0.38, h * 0.34, w * 0.56);
    ctx.fillStyle = "#181a18";
    ctx.font = `800 ${Math.round(h * 0.26)}px Arial, sans-serif`;
    ctx.fillText("1055", w * 0.82, h * 0.82);
  } else if (key === "taxi_classic_roof" || key === "taxi_emerald_roof") {
    ctx.fillStyle = "#ffd85a";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#1d7f46";
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = "#144f2c";
    ctx.font = `900 ${Math.round(h * 0.42)}px Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(key === "taxi_emerald_roof" ? "MAI LINH" : "VINASUN", w * 0.5, h * 0.52, w - 24);
  } else if (key.startsWith("bus_door_")) {
    const accent = key === "bus_door_blue" ? "#7ec4e8" : "#ffd85a";
    const tint = key === "bus_door_red" ? "#b92b27" : key === "bus_door_blue" ? "#1b4f8a" : "#2f7f8f";
    ctx.fillStyle = "#f5f4ef";
    ctx.fillRect(0, 0, w, Math.round(h * 0.64));
    ctx.fillStyle = accent;
    ctx.fillRect(0, Math.round(h * 0.66), w, Math.round(h * 0.34));
    ctx.fillStyle = tint;
    ctx.font = `900 ${Math.round(h * 0.42)}px Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("XE BUÝT ĐÔ THỊ", w * 0.5, h * 0.34, w * 0.86);
  } else if (key === "bus_route_board") {
    ctx.fillStyle = "#11161d";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#39424e";
    ctx.lineWidth = 5;
    ctx.strokeRect(3, 3, w - 6, h - 6);
    ctx.fillStyle = "#ffb627";
    ctx.font = `900 ${Math.round(h * 0.48)}px ui-monospace, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("01  XE BUÝT", w * 0.5, h * 0.52, w - 20);
  } else if (key === "police_door") {
    ctx.fillStyle = "#164294";
    ctx.fillRect(0, 0, w, Math.round(h * 0.72));
    ctx.fillStyle = "#d62e2e";
    ctx.fillRect(0, Math.round(h * 0.74), w, Math.round(h * 0.26));
    ctx.fillStyle = "#ffffff";
    ctx.font = `900 ${Math.round(h * 0.36)}px Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("CẢNH SÁT · CSGT", w * 0.5, h * 0.38, w * 0.88);
  } else if (key === "procuracy_door" || key === "rescue_door") {
    ctx.fillStyle = key === "rescue_door" ? "#f4f1e8" : "#164294";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = key === "rescue_door" ? "#a51f1c" : "#ffffff";
    ctx.font = `900 ${Math.round(h * 0.5)}px Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(key === "rescue_door" ? "CỨU NẠN CỨU HỘ" : "KIỂM SÁT", w * 0.5, h * 0.52, w * 0.88);
  } else if (key === "funeral_door") {
    ctx.fillStyle = "#ecebe6";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#26282a";
    ctx.font = `700 ${Math.round(h * 0.6)}px Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("XE TANG LỄ", w * 0.5, h * 0.54, w * 0.88);
  } else if (key === "fire_door") {
    ctx.fillStyle = "#cf3126"; ctx.fillRect(0, 0, w, h); // (the body's red)
    ctx.fillStyle = "#ffffff";
    ctx.font = `900 ${Math.round(h * 0.74)}px Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("CHỮA CHÁY · 114", w * 0.5, h * 0.54, w * 0.94);
  } else if (key === "ambulance_door") {
    ctx.fillStyle = "#d92626";
    ctx.fillRect(0, 0, w, Math.round(h * 0.70));
    ctx.fillStyle = "#1d4f9c";
    ctx.fillRect(0, Math.round(h * 0.74), w, Math.round(h * 0.26));
    ctx.fillStyle = "#ffffff";
    ctx.font = `900 ${Math.round(h * 0.40)}px Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("+ 115 CẤP CỨU", w * 0.5, h * 0.38, w * 0.88);
  } else if (key === "delivery_green_box" || key === "delivery_orange_box") {
    ctx.fillStyle = key === "delivery_orange_box" ? "#d4691c" : "#26994b";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#f4f1e8";
    ctx.fillRect(0, Math.round(h * 0.72), w, Math.round(h * 0.14));
    ctx.fillStyle = "#ffffff";
    ctx.font = `900 ${Math.round(h * 0.26)}px Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("GIAO HÀNG", w * 0.5, h * 0.40, w * 0.84);
  } else {
    return false;
  }
  return true;
}

/** Cached livery door/roof/header CanvasTexture Material (bounded <= DECAL_CACHE_CAP = 24). */
export function getLiveryDecalMaterial(key, { emissive = null, emissiveIntensity = 0 } = {}) {
  const k = `${key}|${emissive || ""}`;
  const hit = decalCache.get(k);
  if (hit) {
    decalCache.delete(k);
    decalCache.set(k, hit);
    return wear(hit.material);
  }

  let texture = null;
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    const isSq = key.startsWith("delivery_");
    const isRoof = key.endsWith("_roof") || key === "bus_route_board";
    c.width = isSq ? 192 : isRoof ? 256 : 512;
    c.height = isSq ? 128 : 96;
    if (drawLiveryDecalCanvas(c, key)) {
      texture = new CanvasTexture(c);
      texture.colorSpace = SRGBColorSpace;
      texture.minFilter = LinearFilter;
      texture.magFilter = LinearFilter;
      texture.userData = { shared: true, decalKey: key };
    }
  }
  if (!texture) texture = getFallbackTexture();

  const matOpts = {
    map: texture,
    roughness: 0.36,
    metalness: 0.14,
    name: `_var_decal_${key}`,
  };
  if (emissive) {
    matOpts.emissive = emissive;
    matOpts.emissiveIntensity = emissiveIntensity || 0.35;
  }
  const material = new MeshStandardMaterial(matOpts);
  lruSet(decalCache, DECAL_CACHE_CAP, k, { texture, material });
  return wear(material);
}

export function badgeCacheSize() {
  return badgeCache.size;
}

export function decalCacheSize() {
  return decalCache.size;
}

export function clearBadgeCache() {
  for (const e of badgeCache.values()) {
    if (e.texture && e.texture !== fallbackTex) e.texture.dispose?.();
    e.material?.dispose?.();
  }
  badgeCache.clear();
  for (const e of decalCache.values()) {
    if (e.texture && e.texture !== fallbackTex) e.texture.dispose?.();
    e.material?.dispose?.();
  }
  decalCache.clear();
  bodyLayoutCache.clear();
  for (const g of boardCache.values()) g?.dispose();
  boardCache.clear();
  if (fallbackTex) { fallbackTex.dispose?.(); fallbackTex = null; }
}

// ---------- Dynamic Local Raycaster + Box3 Body Surface Probing ----------

const bodyLayoutCache = new Map();

const _invWorld = new Matrix4();
const _meshBox = new Box3();
const _hitLocal = new Vector3();

function collectBodyMeshes(object) {
  object.updateMatrixWorld(true);
  _invWorld.copy(object.matrixWorld).invert();
  const body = new Box3();
  const meshes = [];
  object.traverse((n) => {
    if (!n.isMesh || !n.geometry) return;
    if (/^(_var_|_veh_)/.test(n.name) || /^(_var_|_veh_)/.test(n.parent?.name || "")) return;
    if (/wheel|tire|tyre|glass|mirror|crank|pedal/i.test(n.name)) return;
    if (!n.geometry.boundingBox) n.geometry.computeBoundingBox();
    if (!n.geometry.boundingBox) return;
    _meshBox.copy(n.geometry.boundingBox).applyMatrix4(n.matrixWorld).applyMatrix4(_invWorld);
    body.union(_meshBox);
    meshes.push(n);
  });
  if (body.isEmpty()) {
    object.traverse((n) => {
      if (!n.isMesh || !n.geometry) return;
      if (/^(_var_|_veh_)/.test(n.name) || /^(_var_|_veh_)/.test(n.parent?.name || "")) return;
      if (!n.geometry.boundingBox) n.geometry.computeBoundingBox();
      if (!n.geometry.boundingBox) return;
      _meshBox.copy(n.geometry.boundingBox).applyMatrix4(n.matrixWorld).applyMatrix4(_invWorld);
      body.union(_meshBox);
      meshes.push(n);
    });
  }
  return { body, meshes };
}

const soups = new WeakMap(); // the meshes of a body → their triangles in the object's frame [9 numbers each], and which side of them is seen
function soup(object, meshes) {
  let s = soups.get(meshes); if (s) return s;
  _invWorld.copy(object.matrixWorld).invert(); soups.set(meshes, (s = []));
  for (const m of meshes) {
    if (!m.geometry?.attributes.position) continue; // (an empty part)
    const g = m.geometry, a = g.attributes.position, ix = g.index, r = g.drawRange, n0 = r.start, n1 = Math.min(ix ? ix.count : a.count, r.start + r.count), n = Math.max(0, n1 - n0), M = new Matrix4().multiplyMatrices(_invWorld, m.matrixWorld);
    const V = new Float32Array(a.count * 3), out = new Float32Array(n * 3); for (let i = 0; i < a.count; i++) _hitLocal.fromBufferAttribute(a, i).applyMatrix4(M).toArray(V, i * 3);
    for (let i = n0; i < n1; i++) { const j = (ix ? ix.getX(i) : i) * 3, k = (i - n0) * 3; out[k] = V[j]; out[k + 1] = V[j + 1]; out[k + 2] = V[j + 2]; }
    s.push({ P: out, side: (Array.isArray(m.material) ? m.material[0] : m.material)?.side ?? 0, flip: M.determinant() < 0 ? -1 : 1 });
  }
  return s;
}
/** The first point of the body a ray along one axis of the object meets → {point, normal} | null. (Its own loop over plain
 *  numbers: three's Raycaster took 60 ms for the dozen rays of one new vehicle, a pause the player saw.) */
function rayHitLocal(object, meshes, ox, oy, oz, dx, dy, dz) {
  if (!meshes.length) return null;
  const o = [ox, oy, oz], d = [dx, dy, dz], A = dx ? 0 : dy ? 1 : 2, B = (A + 1) % 3, C = (A + 2) % 3, oa = o[A], ob = o[B], oc = o[C], da = d[A]; let best = Infinity, bp = null, bi = 0, bf = 1;
  for (const { P, side, flip } of soup(object, meshes)) for (let i = 0; i + 8 < P.length; i += 9) {
    const b0 = P[i + B] - ob, b1 = P[i + 3 + B] - ob, b2 = P[i + 6 + B] - ob; if ((b0 > 0 && b1 > 0 && b2 > 0) || (b0 < 0 && b1 < 0 && b2 < 0)) continue;
    const c0 = P[i + C] - oc, c1 = P[i + 3 + C] - oc, c2 = P[i + 6 + C] - oc; if ((c0 > 0 && c1 > 0 && c2 > 0) || (c0 < 0 && c1 < 0 && c2 < 0)) continue;
    const u = b1 * c2 - b2 * c1, v = b2 * c0 - b0 * c2, w = b0 * c1 - b1 * c0, n = u + v + w; // (n: twice its area seen along the axis, + where it faces +A)
    if (!n || (n > 0 ? u < 0 || v < 0 || w < 0 : u > 0 || v > 0 || w > 0)) continue;
    if (side !== 2 && (n * da * flip < 0) !== (side === 0)) continue;
    const t = ((u * P[i + A] + v * P[i + 3 + A] + w * P[i + 6 + A]) / n - oa) * da; if (t >= 0 && t < best) { best = t; bp = P; bi = i; bf = flip; }
  }
  if (!bp) return null;
  const at = (k) => new Vector3().fromArray(bp, bi + k * 3), a = at(0), normal = at(1).sub(a).cross(at(2).sub(a)).normalize().multiplyScalar(bf);
  return { point: new Vector3(ox, oy, oz).addScaledVector(new Vector3(dx, dy, dz), best), normal };
}

function pickVerticalFaceHit(object, meshes, yFracs, zStart, dz, minY, height, wantNZSign) {
  let best = null;
  let bestScore = -Infinity;
  for (const yf of yFracs) {
    const ty = minY + height * yf;
    const hit = rayHitLocal(object, meshes, 0, ty, zStart, 0, 0, dz);
    if (!hit) continue;
    const nDot = hit.normal ? hit.normal.z * wantNZSign : 1;
    const score = (nDot >= 0.4 ? 10 : nDot) - Math.abs(yf - yFracs[0]) * 2;
    if (score > bestScore) {
      bestScore = score;
      best = hit.point;
    }
    if (nDot >= 0.55) break;
  }
  return best;
}

/**
 * Dynamically probe local body geometry (Box3 + Raycaster ignoring wheels/mirrors/glass)
 * to recover exact flush door half-width, roof crown Y, and front/rear centerline Z.
 */
export function probeVehicleBodyLayout(object, id = "sedan") {
  const { body, meshes } = collectBodyMeshes(object);
  if (body.isEmpty()) {
    return {
      min: new Vector3(-0.85, 0, -2.0),
      max: new Vector3(0.85, 1.45, 2.0),
      doorHalfW: 0.85,
      doorY: 0.68,
      roofY: 1.45,
      frontZ: 2.0,
      rearZ: -2.0,
    };
  }
  const min = body.min.clone(), max = body.max.clone();
  const h = Math.max(0.2, max.y - min.y);
  const k = String(id || "sedan").toLowerCase();
  const bKey = `${k}|${Math.round(min.x * 100)},${Math.round(min.y * 100)},${Math.round(min.z * 100)}|${Math.round(max.x * 100)},${Math.round(max.y * 100)},${Math.round(max.z * 100)}|${meshes.length}`;
  const cached = bodyLayoutCache.get(bKey);
  if (cached) {
    return { ...cached, min: cached.min.clone(), max: cached.max.clone(), meshes };
  }

  // Probe door panel half-width across cabin waist band (ignoring mirrors/wheels)
  const doorYFrac = k === "bus" ? 0.34 : 0.44;
  const doorY = min.y + h * doorYFrac;
  let doorHalfW = 0;
  for (const zProbe of [-0.35, 0, 0.35]) {
    const hr = rayHitLocal(object, meshes, max.x + 0.5, doorY, zProbe, -1, 0, 0)?.point;
    if (hr && hr.x > 0.15) doorHalfW = Math.max(doorHalfW, hr.x);
    const hl = rayHitLocal(object, meshes, min.x - 0.5, doorY, zProbe, 1, 0, 0)?.point;
    if (hl && -hl.x > 0.15) doorHalfW = Math.max(doorHalfW, -hl.x);
  }
  if (doorHalfW <= 0.15) doorHalfW = Math.max(Math.abs(max.x), Math.abs(min.x)) * 0.92;

  // Probe roof crown Y
  const roofHit = rayHitLocal(object, meshes, 0, max.y + 0.4, 0.12, 0, -1, 0)?.point;
  const roofY = roofHit && roofHit.y > min.y + h * 0.55 ? roofHit.y : max.y;

  const fFracs = k === "bus"
    ? [0.25, 0.22]
    : k === "bicycle"
      ? [0.64, 0.58, 0.68]
      : (k === "scooter" || k === "underbone")
        ? [0.54, 0.48, 0.58]
        : [0.305, 0.285, 0.335];
  const rFracs = k === "bus"
    ? [0.27, 0.24]
    : (k === "scooter" || k === "underbone")
      ? [0.46, 0.42]
      : [0.445, 0.435, 0.46];

  const fHit = pickVerticalFaceHit(object, meshes, fFracs, max.z + 0.5, -1, min.y, h, 1);
  const rHit = pickVerticalFaceHit(object, meshes, rFracs, min.z - 0.5, 1, min.y, h, -1);
  const headerHit = k === "bus" ? rayHitLocal(object, meshes, 0, min.y + h * 0.875, max.z + 0.5, 0, 0, -1)?.point : null;

  const entry = {
    min,
    max,
    height: h,
    doorHalfW,
    doorY,
    roofY,
    frontZ: fHit ? fHit.z : max.z,
    frontY: fHit ? fHit.y : (min.y + h * fFracs[0]),
    rearZ: rHit ? rHit.z : min.z,
    rearY: rHit ? rHit.y : (min.y + h * rFracs[0]),
    headerZ: Math.max(headerHit ? headerHit.z : -Infinity, max.z * 0.992, fHit ? fHit.z : -Infinity),
    headerY: headerHit ? headerHit.y : (min.y + h * 0.875),
  };
  if (bodyLayoutCache.size >= 64) bodyLayoutCache.delete(bodyLayoutCache.keys().next().value);
  bodyLayoutCache.set(bKey, entry);

  return {
    ...entry,
    min: entry.min.clone(),
    max: entry.max.clone(),
    meshes,
  };
}

const boardCache = new Map(); // model and board → its geometry, or null: it does not fit there
/** A board of w × h m laid on the body's side (side +1 left, −1 right) about (y, z), following its panels: every vehicle
 *  model bulges its own way, and a flat board sinks into one and stands off another. → geometry in the model's frame, or
 *  null where there is no closed panel for it (windows, wheel arches, a step deeper than 7 cm). layout: probeVehicleBodyLayout */
export function fitBoard(object, id, layout, side, { w, h, y, z }) {
  const key = `${id}|${side}|${w}|${h}|${y.toFixed(3)}|${z}`;
  if (boardCache.has(key)) return boardCache.get(key);
  const U = 10, V = 5, P = [], T = [], I = [], x0 = side * (Math.max(layout.max.x, -layout.min.x) + 0.5);
  let lo = Infinity, hi = -Infinity;
  for (let j = 0; j <= V; j++) for (let i = 0; i <= U; i++) {
    const py = y + h * (j / V - 0.5), pz = z - side * w * (i / U - 0.5), q = rayHitLocal(object, layout.meshes || [], x0, py, pz, -side, 0, 0); // (read from outside: the text runs to the rear on the left)
    if (!q) { boardCache.set(key, null); return null; }
    const x = q.point.x * side; lo = Math.min(lo, x); hi = Math.max(hi, x);
    P.push(side * (x + 0.009), py, pz); T.push(i / U, j / V);
    if (i < U && j < V) { const a = j * (U + 1) + i, b = a + U + 1; I.push(a, a + 1, b + 1, a, b + 1, b); }
  }
  if (hi - lo > 0.07) { boardCache.set(key, null); return null; }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(P), 3)); g.setAttribute("uv", new BufferAttribute(new Float32Array(T), 2)); g.setIndex(I); g.computeVertexNormals();
  boardCache.set(key, g); return g;
}
/** How far ahead (z) the body's front is at (x, y), or null: nothing there. */
export const frontAt = (object, layout, x, y) => rayHitLocal(object, layout.meshes || [], x, y, layout.max.z + 0.5, 0, 0, -1)?.point.z ?? null;
/** How high (y) the body is at (x, z), seen from above, or null. */
export const roofAt = (object, layout, x, z) => rayHitLocal(object, layout.meshes || [], x, layout.max.y + 0.5, z, 0, -1, 0)?.point.y ?? null;

const BADGE_SIZE = {
  sedan:     { F: [0.115, 0.082], R: [0.105, 0.075], role: "car" },
  suv:       { F: [0.130, 0.092], R: [0.115, 0.082], role: "car" },
  bus:       { F: [0.300, 0.115], R: [0.260, 0.100], role: "bus" },
  scooter:   { F: [0.068, 0.050], R: [0.072, 0.050], role: "moto" },
  underbone: { F: [0.064, 0.048], R: [0.070, 0.048], role: "moto" },
  bicycle:   { F: [0.046, 0.064], R: null, role: "bike" },
};

/**
 * Mount crisp metallic 3D brand logo badges (`_veh_badge_F`, `_veh_badge_R`) onto front
 * grille/apron/head-tube and rear trunk/fender using cached materials & dynamic Raycaster+Box3 probing.
 */
export function attachVehicleBadges(object, id, { modelSpec = null, variant = "", livery = "" } = {}) {
  if (!object) return null;
  const prev = object.getObjectByName("_veh_badges");
  if (prev) prev.removeFromParent();

  const k = String(id || "sedan").toLowerCase();
  const cfg = BADGE_SIZE[k];
  const brand = resolveBrandKey({ id: k, modelSpec, variant, livery });
  if (!brand || (!cfg && !modelSpec?.brand)) return null;

  const sizeCfg = cfg || { F: [0.11, 0.08], R: [0.10, 0.072], role: "car" };
  const layout = probeVehicleBodyLayout(object, k);
  const { material } = getBrandBadgeAssets(brand, sizeCfg.role);
  const { plane } = getSharedGeos();

  const group = new Group();
  group.name = "_veh_badges";
  group.userData = { brand, role: sizeCfg.role };
  const mounts = [];

  for (const [side, sz, py, pz, ry] of [
    ["F", sizeCfg.F, layout.frontY, layout.frontZ + 0.004, 0],
    ["R", sizeCfg.R, layout.rearY, layout.rearZ - 0.004, Math.PI],
  ]) {
    if (!sz || !Number.isFinite(pz) || !Number.isFinite(py)) continue;
    const [w, h] = sz;
    const holder = new Group();
    holder.name = `_veh_badge_${side}_wrap`;
    holder.position.set(0, py, pz);
    holder.rotation.y = ry;

    const face = new Mesh(plane, wear(material));
    face.name = `_veh_badge_${side}`;
    face.scale.set(w, h, 1);
    face.position.set(0, 0, 0.003);
    holder.add(face);

    group.add(holder);
    mounts.push({ side, name: face.name, mesh: face });
  }

  if (!mounts.length) return null;
  object.add(group);
  return { group, brand, mounts };
}
