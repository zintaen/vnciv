// Authentic 34-province Vietnamese license plates (Thông tư 24/2023/TT-BCA, 79/2024/TT-BCA, 51/2025/TT-BCA)
// Pure spec generators + LRU CanvasTexture plate renderer + 3D GLB anchor / Box3 mount builder.
import {
  Box3, BoxGeometry, CanvasTexture, DataTexture, Euler, Group,
  LinearFilter, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry,
  Quaternion, RGBAFormat, SRGBColorSpace, Vector3,
} from "../../../vendor/three/three.module.js";
import { wear } from "../look/shade.js";

/** Official plate prefixes for all 34 provinces/cities in web/data/states.json. */
export const PROVINCE_PLATES = Object.freeze({
  AGI: Object.freeze(["67", "68"]),
  BNI: Object.freeze(["99", "98"]),
  CMA: Object.freeze(["69", "94"]),
  CTH: Object.freeze(["65", "83", "95"]),
  CBA: Object.freeze(["11"]),
  DNA: Object.freeze(["43", "92"]),
  DLA: Object.freeze(["47", "78"]),
  DBI: Object.freeze(["27"]),
  DNI: Object.freeze(["60", "39", "93"]),
  DTH: Object.freeze(["66", "63"]),
  GLA: Object.freeze(["81", "77"]),
  HN:  Object.freeze(["29", "30", "31", "32", "33", "40"]),
  HTI: Object.freeze(["38"]),
  HPH: Object.freeze(["15", "16", "34"]),
  HUE: Object.freeze(["75"]),
  HYE: Object.freeze(["89", "17"]),
  KHO: Object.freeze(["79", "85"]),
  LCH: Object.freeze(["25"]),
  LDO: Object.freeze(["49", "48", "86"]),
  LSO: Object.freeze(["12"]),
  LCA: Object.freeze(["24", "21"]),
  NAN: Object.freeze(["37"]),
  NBI: Object.freeze(["35", "18", "90"]),
  PTH: Object.freeze(["19", "28", "88"]),
  QNG: Object.freeze(["76", "82"]),
  QNI: Object.freeze(["14"]),
  QTR: Object.freeze(["74", "73"]),
  SLA: Object.freeze(["26"]),
  TNI: Object.freeze(["70", "62"]),
  TNG: Object.freeze(["20", "97"]),
  THO: Object.freeze(["36"]),
  HCM: Object.freeze(["51", "50", "59", "41", "52", "53", "54", "55", "56", "57", "58", "61", "72"]),
  TQU: Object.freeze(["22", "23"]),
  VLO: Object.freeze(["64", "71", "84"]),
});

/** Legacy 63-province abbreviations mapped onto the 34 current provinces. */
const LEGACY_STATE_ALIAS = {
  AGG: "AGI", KGG: "AGI",
  BGD: "BNI", BNH: "BNI",
  BLI: "CMA", CMU: "CMA",
  STO: "CTH", HGI: "CTH", CTO: "CTH",
  CBG: "CBA",
  DAD: "DNA", DNG: "DNA", QNA: "DNA", QNM: "DNA",
  DLK: "DLA", PYI: "DLA",
  DBN: "DBI",
  BPH: "DNI",
  TGI: "DTH", DTP: "DTH",
  GLI: "GLA", BDH: "GLA",
  HNI: "HN",
  HPG: "HPH", HDG: "HPH",
  TTH: "HUE",
  HYN: "HYE", TBH: "HYE",
  KHA: "KHO", NTH: "KHO",
  LCU: "LCH",
  LDG: "LDO", DKN: "LDO", BTH: "LDO",
  LSN: "LSO",
  LCI: "LCA", YBI: "LCA",
  NBH: "NBI", NDH: "NBI", HNM: "NBI",
  PHO: "PTH", HBI: "PTH", VPC: "PTH",
  QNI_N: "QNG", KTU: "QNG", QNG_N: "QNG",
  QNH: "QNI",
  QBI: "QTR", QTI: "QTR",
  LAN: "TNI", TNH: "TNI",
  TNN: "TNG", BKN: "TNG",
  THA: "THO",
  SGN: "HCM", BDZ: "HCM", BDG: "HCM", BRV: "HCM",
  HGA: "TQU", TQG: "TQU",
  VLG: "VLO", BTE: "VLO", TVH: "VLO",
};

/** All 65 scene city IDs (web/data/game/manifest.json) -> current state_abbr. */
export const CITY_TO_STATE = Object.freeze({
  "rach-gia": "AGI", "long-xuyen": "AGI",
  "bac-giang": "BNI", "bac-ninh": "BNI",
  "ca-mau": "CMA", "bac-lieu": "CMA",
  "can-tho": "CTH", "soc-trang": "CTH", "vi-thanh": "CTH",
  "cao-bang": "CBA",
  dn: "DNA", "tam-ky": "DNA", "hoang-sa": "DNA",
  "buon-ma-thuot": "DLA", "tuy-hoa": "DLA",
  "dien-bien-phu": "DBI",
  "bien-hoa": "DNI", "dong-xoai": "DNI",
  "cao-lanh": "DTH", "my-tho": "DTH",
  pleiku: "GLA", "quy-nhon": "GLA",
  hn: "HN",
  "ha-tinh": "HTI",
  "hai-phong": "HPH", "hai-duong": "HPH",
  hue: "HUE",
  "hung-yen": "HYE", "thai-binh": "HYE",
  "nha-trang": "KHO", "phan-rang-thap-cham": "KHO", "truong-sa": "KHO",
  "lai-chau": "LCH",
  "da-lat": "LDO", "gia-nghia": "LDO", "phan-thiet": "LDO",
  "lang-son": "LSO",
  "lao-cai": "LCA", "yen-bai": "LCA",
  vinh: "NAN",
  "ninh-binh": "NBI", "nam-dinh": "NBI", "phu-ly": "NBI",
  "viet-tri": "PTH", "hoa-binh": "PTH", "vinh-yen": "PTH",
  "quang-ngai": "QNG", "kon-tum": "QNG",
  "ha-long": "QNI",
  "dong-ha": "QTR", "dong-hoi": "QTR",
  "son-la": "SLA",
  "tan-an": "TNI", "tay-ninh": "TNI",
  "thai-nguyen": "TNG", "bac-kan": "TNG",
  "thanh-hoa": "THO",
  hcm: "HCM", "ba-ria": "HCM", "thu-dau-mot": "HCM",
  "tuyen-quang": "TQU", "ha-giang": "TQU",
  "vinh-long": "VLO", "ben-tre": "VLO", "tra-vinh": "VLO",
});

/** City-first weighting inside merged provinces so each city primarily spawns its historical local code(s). */
const CITY_PREFERRED_CODES = {
  "rach-gia": ["68", "68", "67"],
  "long-xuyen": ["67", "67", "68"],
  "bac-giang": ["98", "98", "99"],
  "bac-ninh": ["99", "99", "98"],
  "bac-lieu": ["94", "94", "69"],
  "ca-mau": ["69", "69", "94"],
  "can-tho": ["65", "65", "83", "95"],
  "soc-trang": ["83", "83", "65"],
  "vi-thanh": ["95", "95", "65"],
  dn: ["43", "43", "43", "92"],
  "tam-ky": ["92", "92", "43"],
  "hoang-sa": ["43"],
  "buon-ma-thuot": ["47", "47", "78"],
  "tuy-hoa": ["78", "78", "47"],
  "bien-hoa": ["60", "60", "39", "93"],
  "dong-xoai": ["93", "93", "60"],
  "cao-lanh": ["66", "66", "63"],
  "my-tho": ["63", "63", "66"],
  pleiku: ["81", "81", "77"],
  "quy-nhon": ["77", "77", "81"],
  "hai-phong": ["15", "16", "15", "34"],
  "hai-duong": ["34", "34", "15"],
  "thai-binh": ["17", "17", "89"],
  "hung-yen": ["89", "89", "17"],
  "nha-trang": ["79", "79", "85"],
  "phan-rang-thap-cham": ["85", "85", "79"],
  "truong-sa": ["79"],
  "da-lat": ["49", "49", "48", "86"],
  "gia-nghia": ["48", "48", "49"],
  "phan-thiet": ["86", "86", "49"],
  "lao-cai": ["24", "24", "21"],
  "yen-bai": ["21", "21", "24"],
  "ninh-binh": ["35", "35", "18", "90"],
  "nam-dinh": ["18", "18", "35"],
  "phu-ly": ["90", "90", "35"],
  "viet-tri": ["19", "19", "28", "88"],
  "hoa-binh": ["28", "28", "19"],
  "vinh-yen": ["88", "88", "19"],
  "quang-ngai": ["76", "76", "82"],
  "kon-tum": ["82", "82", "76"],
  "dong-ha": ["74", "74", "73"],
  "dong-hoi": ["73", "73", "74"],
  "tan-an": ["62", "62", "70"],
  "tay-ninh": ["70", "70", "62"],
  "thai-nguyen": ["20", "20", "97"],
  "bac-kan": ["97", "97", "20"],
  hcm: ["51", "50", "59", "51", "50", "41", "52", "53", "54", "55", "56", "57", "58", "61", "72"],
  "ba-ria": ["72", "72", "51", "50"],
  "thu-dau-mot": ["61", "61", "51", "50"],
  "tuyen-quang": ["22", "22", "23"],
  "ha-giang": ["23", "23", "22"],
  "vinh-long": ["64", "64", "71", "84"],
  "ben-tre": ["71", "71", "64"],
  "tra-vinh": ["84", "84", "64"],
};

const VISITOR_POOL = [
  "HCM", "HCM", "HN", "HN", "DNA", "HPH", "CTH", "DNI", "BNI", "KHO", "QNI", "LDO",
  "THO", "NAN", "HUE", "GIA", "AGI", "DTH", "VLO", "HYE", "PTH", "NBI", "TNI", "TNG",
  "DLA", "QTR", "QNG", "HTI", "CMA", "LCA", "SLA", "LSO", "TQU", "CBA", "DBI", "LCH",
].map((abbr) => (abbr === "GIA" ? "GLA" : abbr));

const CAR_PRIVATE_SERIES = ["A", "C", "D", "F", "G", "H", "K", "L", "M", "V", "X", "Y", "Z"];
const CAR_COMMERCIAL_SERIES = ["B", "E", "F", "G", "H"];
const CAR_BLUE_SERIES = ["A", "B", "C", "D", "E", "F", "G", "H", "K", "L", "M"];

const MOTO_PRIVATE_SERIES = [
  "B1", "C1", "D1", "E1", "F1", "G1", "H1", "K1", "L1", "M1", "N1", "P1", "S1", "T1", "V1", "X1", "Y1", "Z1",
  "B2", "C2", "D2", "E2", "F2", "G2", "H2", "K2", "P2", "S2", "T2", "AA", "AB", "MD",
];
const MOTO_COMMERCIAL_SERIES = ["H1", "K1", "L1", "M1", "N1", "P1", "T1", "E1", "F1"];
const MOTO_BLUE_SERIES = ["A1", "B1", "C1", "D1", "E1", "F1", "G1", "H1", "M1"];

export const NO_PLATE_KINDS = new Set(["bicycle", "xuong", "boat_motor"]);
export const PLATE_CACHE_CAP = 96;

function fnv1a(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function stepPrng(h) {
  let x = (h + 0x6d2b79f5) >>> 0;
  x = Math.imul(x ^ (x >>> 15), x | 1) >>> 0;
  x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
  return (x ^ (x >>> 14)) >>> 0;
}

/** Resolve canonical 34-province state_abbr from an abbr, legacy abbr, or cityId. */
export function resolveStateAbbr(stateAbbr, cityId = "") {
  const raw = String(stateAbbr || "").trim().toUpperCase();
  if (raw && PROVINCE_PLATES[raw]) return raw;
  if (raw && LEGACY_STATE_ALIAS[raw]) return LEGACY_STATE_ALIAS[raw];
  const cid = String(cityId || "").trim().toLowerCase();
  if (cid && CITY_TO_STATE[cid]) return CITY_TO_STATE[cid];
  return "HN";
}

/** Map any manifest cityId (e.g. "hcm", "hn", "quy-nhon") to its state_abbr. */
export function stateAbbrFromCityId(cityId) {
  return CITY_TO_STATE[String(cityId || "").trim().toLowerCase()] || null;
}

/** Return the official plate prefix array for a province/city abbreviation (all 34 states.json entries). */
export function provincePlateCodes(abbr) {
  const key = resolveStateAbbr(abbr);
  return [...(PROVINCE_PLATES[key] || ["29"])];
}

function classifyScheme(kind, variant) {
  const v = String(variant || "").toLowerCase();
  const k = String(kind || "").toLowerCase();
  if (v === "police" || v === "police_moto" || v === "ambulance" || v === "gov" || v === "blue") return "blue";
  if (
    v === "taxi" || v === "bus" || v === "coach" || v === "delivery" ||
    v === "ridehail" || v === "commercial" || v === "truck" || v === "container" ||
    k === "bus" || k === "bagac"
  ) return "yellow";
  return "white";
}

function classifyFormat(kind, variant) {
  const v = String(variant || "").toLowerCase();
  const k = String(kind || "").toLowerCase();
  if (
    v === "police_moto" || v === "delivery" || v === "ridehail" ||
    k === "scooter" || k === "underbone" || k === "bagac" || k === "xichlo"
  ) return "moto";
  return "car";
}

/**
 * Pure deterministic generator for an authentic Vietnamese license plate spec.
 * Returns null for non-plated classes (`bicycle`, `xuong`, `boat_motor`).
 */
export function makePlateSpec({
  stateAbbr = "",
  cityId = "",
  kind = "sedan",
  variant = "",
  seed = 0,
  id = "",
  localOnly = false,
} = {}) {
  const k = String(kind || "sedan").toLowerCase();
  const v = String(variant || "").toLowerCase();
  if (NO_PLATE_KINDS.has(k) && v !== "police" && v !== "ambulance") return null;

  const localAbbr = resolveStateAbbr(stateAbbr, cityId);
  const scheme = classifyScheme(k, v);
  const format = classifyFormat(k, v);
  const cid = String(cityId || "").trim().toLowerCase();
  const key = `${localAbbr}|${cid}|${k}|${v}|${seed ?? ""}|${id ?? ""}`;

  let h = fnv1a(key);
  const visitorRoll = h % 100;
  h = stepPrng(h);

  let plateAbbr = localAbbr;
  let provinceCode = "";
  let isVisitor = false;

  if (scheme === "blue") {
    // Official police/ambulance: ~72% local province blue plate, ~28% central 80A/80B
    if (!localOnly && (h % 100) < 28) {
      provinceCode = "80";
      plateAbbr = "CENTRAL";
    } else {
      const codes = (!isVisitor && CITY_PREFERRED_CODES[cid]) || provincePlateCodes(localAbbr);
      provinceCode = codes[h % codes.length];
    }
  } else {
    const visitorChance = localOnly ? 0 : (k === "bus" && v !== "coach") ? 4 : (v === "coach") ? 35 : 15;
    if (visitorRoll < visitorChance) {
      isVisitor = true;
      for (let tries = 0; tries < 6; tries++) {
        const cand = VISITOR_POOL[(h + tries * 7) % VISITOR_POOL.length];
        if (cand !== localAbbr) { plateAbbr = cand; break; }
      }
    }
    const codes = (!isVisitor && CITY_PREFERRED_CODES[cid]) || provincePlateCodes(plateAbbr);
    provinceCode = codes[h % codes.length];
  }

  h = stepPrng(h);
  const seriesTable = format === "moto"
    ? (scheme === "blue" ? MOTO_BLUE_SERIES : scheme === "yellow" ? MOTO_COMMERCIAL_SERIES : MOTO_PRIVATE_SERIES)
    : (scheme === "blue" ? CAR_BLUE_SERIES : scheme === "yellow" ? CAR_COMMERCIAL_SERIES : CAR_PRIVATE_SERIES);
  let series = seriesTable[h % seriesTable.length];
  if (k === "xichlo" && scheme === "white") series = "XL";

  h = stepPrng(h);
  let n3 = 1 + (h % 999);
  h = stepPrng(h);
  let n2 = 1 + (h % 99);
  if (v === "ambulance") n2 = 15;
  if (v === "police" || v === "police_moto") n3 = Math.max(1, n3 % 400);

  const numStr = `${String(n3).padStart(3, "0")}.${String(n2).padStart(2, "0")}`;
  const head = `${provinceCode}${series}`;
  const text = `${head}-${numStr}`;
  const linesShort = [head, numStr];
  const lines = format === "moto" ? linesShort : [text];

  return {
    text,
    lines,
    linesShort,
    scheme,
    format,
    provinceCode,
    stateAbbr: plateAbbr,
    localStateAbbr: localAbbr,
    isVisitor,
  };
}

// ---------- LRU Shared Texture + Material Cache (<= PLATE_CACHE_CAP) ----------

const plateCache = new Map();
const plateMountCache = new Map();
let fallbackTex = null;
let plateRimMat = null;

const SCHEME_STYLE = {
  white: {
    top: "#faf8f2",
    bot: "#e3dfd4",
    border: "#15181e",
    rim: "#aeb4bd",
    ink: "#101216",
    bolt: "#8c939c",
    shadow: "rgba(0,0,0,0.22)",
  },
  yellow: {
    top: "#ffcb1f",
    bot: "#df9f08",
    border: "#18150c",
    rim: "#bba45f",
    ink: "#101114",
    bolt: "#7a6f45",
    shadow: "rgba(0,0,0,0.24)",
  },
  blue: {
    top: "#1152b8",
    bot: "#0a3782",
    border: "#f0f4fa",
    rim: "#8998ae",
    ink: "#ffffff",
    bolt: "#c8d2de",
    shadow: "rgba(0,0,0,0.35)",
  },
};

function getFallbackTexture() {
  if (fallbackTex) return fallbackTex;
  fallbackTex = new DataTexture(new Uint8Array([244, 241, 232, 255]), 1, 1, RGBAFormat);
  fallbackTex.needsUpdate = true;
  fallbackTex.userData = { shared: true, plateFallback: true };
  return fallbackTex;
}

function getPlateRimMaterial() {
  if (!plateRimMat) {
    plateRimMat = new MeshStandardMaterial({
      color: "#22262e",
      roughness: 0.42,
      metalness: 0.58,
      name: "_veh_plate_rim_mat",
    });
  }
  return plateRimMat;
}

function roundRectPath(ctx, x, y, w, h, r) {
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

function drawBolt(ctx, cx, cy, r, fill) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = Math.max(1, r * 0.28);
  ctx.strokeStyle = "rgba(0,0,0,0.45)";
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx - r * 0.25, cy - r * 0.25, r * 0.32, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  ctx.fill();
  ctx.restore();
}

function drawPlateToCanvas(canvas, spec, layout) {
  const w = canvas.width, h = canvas.height;
  const ctx = canvas.getContext?.("2d");
  if (!ctx || typeof ctx.fillRect !== "function") return false;

  const st = SCHEME_STYLE[spec.scheme] || SCHEME_STYLE.white;
  ctx.clearRect(0, 0, w, h);

  // Outer brushed aluminum rim
  ctx.fillStyle = st.rim;
  ctx.fillRect(0, 0, w, h);

  // Plate face gradient
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, st.top);
  grad.addColorStop(1, st.bot);
  const padOut = Math.max(4, Math.round(h * 0.045));
  roundRectPath(ctx, padOut, padOut, w - padOut * 2, h - padOut * 2, Math.max(6, h * 0.08));
  ctx.fillStyle = grad;
  ctx.fill();

  // Inner stamped embossed border
  const padIn = Math.max(8, Math.round(h * 0.095));
  roundRectPath(ctx, padIn, padIn, w - padIn * 2, h - padIn * 2, Math.max(5, h * 0.065));
  ctx.lineWidth = Math.max(3, Math.round(h * 0.036));
  ctx.strokeStyle = st.border;
  ctx.stroke();

  // Corner mounting bolts
  const br = Math.max(3, Math.round(h * 0.026));
  const bx = padIn + br * 2.2;
  const by = padIn + br * 2.1;
  drawBolt(ctx, bx, by, br, st.bolt);
  drawBolt(ctx, w - bx, by, br, st.bolt);
  if (layout !== "long") {
    drawBolt(ctx, bx, h - by, br, st.bolt);
    drawBolt(ctx, w - bx, h - by, br, st.bolt);
  }

  // VN Stencil Typography
  const lines = layout === "long" ? [spec.text] : (spec.linesShort || spec.lines);
  ctx.fillStyle = st.ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = st.shadow;
  ctx.shadowOffsetY = Math.max(1, Math.round(h * 0.015));
  ctx.shadowBlur = 1;

  const fontStack = `"DIN Condensed", "Helvetica Neue", "Arial Narrow", Arial, sans-serif`;
  if (lines.length === 1) {
    const px = Math.round(h * 0.56);
    ctx.font = `800 ${px}px ${fontStack}`;
    ctx.fillText(lines[0], w * 0.5, h * 0.525, w - padIn * 3.4);
  } else {
    const pxTop = Math.round(h * 0.34);
    const pxBot = Math.round(h * 0.36);
    ctx.font = `800 ${pxTop}px ${fontStack}`;
    ctx.fillText(lines[0], w * 0.5, h * 0.325, w - padIn * 3.0);
    ctx.font = `800 ${pxBot}px ${fontStack}`;
    ctx.fillText(lines[1], w * 0.5, h * 0.695, w - padIn * 2.6);
  }
  return true;
}

/** Return (or render + LRU cache up to PLATE_CACHE_CAP) a shared { texture, material } for a plate spec + layout. */
export function getPlateAssets(spec, layout = "long") {
  const lines = layout === "long" ? [spec.text] : (spec.linesShort || spec.lines);
  const cacheKey = `${spec.scheme}|${layout}|${lines.join("/")}`;

  const hit = plateCache.get(cacheKey);
  if (hit) {
    plateCache.delete(cacheKey);
    plateCache.set(cacheKey, hit);
    return hit;
  }

  let texture = null;
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    if (layout === "long") { c.width = 256; c.height = 64; }
    else if (layout === "short") { c.width = 192; c.height = 96; }
    else { c.width = 160; c.height = 120; }
    if (drawPlateToCanvas(c, spec, layout)) {
      texture = new CanvasTexture(c);
      texture.colorSpace = SRGBColorSpace;
      texture.minFilter = LinearFilter;
      texture.magFilter = LinearFilter;
      texture.userData = { shared: true, plateText: spec.text, scheme: spec.scheme, layout };
    }
  }
  if (!texture) texture = getFallbackTexture();

  const material = new MeshStandardMaterial({
    map: texture,
    roughness: 0.38,
    metalness: 0.24,
    name: `_veh_plate_${spec.scheme}_${layout}`,
  });

  if (plateCache.size >= PLATE_CACHE_CAP) {
    const oldestKey = plateCache.keys().next().value;
    const oldest = plateCache.get(oldestKey);
    if (oldest) {
      if (oldest.texture && oldest.texture !== fallbackTex) oldest.texture.dispose?.();
      oldest.material?.dispose?.();
    }
    plateCache.delete(oldestKey);
  }
  const entry = { texture, material };
  plateCache.set(cacheKey, entry);
  return entry;
}

export function plateTextureCacheSize() {
  return plateCache.size;
}

export function clearPlateTextureCache() {
  for (const entry of plateCache.values()) {
    if (entry.texture && entry.texture !== fallbackTex) entry.texture.dispose?.();
    entry.material?.dispose?.();
  }
  plateCache.clear();
  plateMountCache.clear();
  if (fallbackTex) { fallbackTex.dispose?.(); fallbackTex = null; }
  if (plateRimMat) { plateRimMat.dispose?.(); plateRimMat = null; }
}

// ---------- 3D Mount Discovery (GLB Anchors OR Box3 + Surface Probe Fallback) ----------

const _probeV = new Vector3();
const _meshBox = new Box3();
const _invWorld = new Matrix4();
const _localBox = new Box3();
const _worldPos = new Vector3();
const _worldQuat = new Quaternion();
const _worldScale = new Vector3();
const _parentQuatInv = new Quaternion();
const _euler = new Euler();
const _rotY180 = new Quaternion().setFromEuler(new Euler(0, Math.PI, 0));
const _fwdCheck = new Vector3();

const FALLBACK_MOUNTS = {
  sedan: {
    F: { w: 0.50, h: 0.11, layout: "long",  yFrac: 0.255, tolX: 0.24, tolY: 0.08, tiltX: 0 },
    R: { w: 0.33, h: 0.16, layout: "short", yFrac: 0.315, tolX: 0.22, tolY: 0.09, tiltX: -0.04 },
  },
  suv: {
    F: { w: 0.50, h: 0.11, layout: "long",  yFrac: 0.245, tolX: 0.24, tolY: 0.09, tiltX: 0 },
    R: { w: 0.33, h: 0.165, layout: "short", yFrac: 0.30, tolX: 0.22, tolY: 0.10, tiltX: -0.04 },
  },
  bus: {
    F: { w: 0.52, h: 0.115, layout: "long", yFrac: 0.16, tolX: 0.32, tolY: 0.10, tiltX: 0 },
    R: { w: 0.46, h: 0.115, layout: "long", yFrac: 0.175, tolX: 0.30, tolY: 0.10, tiltX: 0 },
  },
  scooter: {
    F: { w: 0.115, h: 0.082, layout: "moto", yFrac: 0.425, tolX: 0.08, tolY: 0.06, tiltX: -0.22, badge: true },
    R: { w: 0.19,  h: 0.14,  layout: "moto", yFrac: 0.33,  tolX: 0.09, tolY: 0.07, tiltX: -0.24 },
  },
  underbone: {
    F: { w: 0.11, h: 0.078, layout: "moto", yFrac: 0.495, tolX: 0.07, tolY: 0.06, tiltX: -0.22, badge: true },
    R: { w: 0.19, h: 0.14,  layout: "moto", yFrac: 0.365, tolX: 0.08, tolY: 0.07, tiltX: -0.26 },
  },
  bagac: {
    R: { w: 0.20, h: 0.145, layout: "moto", yFrac: 0.36, tolX: 0.14, tolY: 0.08, tiltX: -0.06 },
  },
  xichlo: {
    R: { w: 0.19, h: 0.135, layout: "moto", yFrac: 0.42, tolX: 0.14, tolY: 0.08, tiltX: -0.05 },
  },
};

function computeLocalBodyBox(object) {
  object.updateMatrixWorld(true);
  _invWorld.copy(object.matrixWorld).invert();
  const body = new Box3();
  const full = new Box3();
  object.traverse((n) => {
    if (!n.isMesh || !n.geometry) return;
    if (/^(_var_|_veh_)/.test(n.name) || /^(_var_|_veh_)/.test(n.parent?.name || "")) return;
    if (!n.geometry.boundingBox) n.geometry.computeBoundingBox();
    if (!n.geometry.boundingBox) return;
    _meshBox.copy(n.geometry.boundingBox).applyMatrix4(n.matrixWorld).applyMatrix4(_invWorld);
    full.union(_meshBox);
    if (!/wheel|tire|tyre|mirror|glass/i.test(n.name)) body.union(_meshBox);
  });
  return body.isEmpty() ? full : body;
}

function probeLocalSurfaceZ(object, ty, tolX, tolY, wantMax, fallbackZ) {
  let tightBest = wantMax ? -Infinity : Infinity, tightFound = false;
  let wideBest = wantMax ? -Infinity : Infinity, wideFound = false;
  const wideX = Math.max(tolX * 2.2, 0.22), wideY = Math.max(tolY * 2.0, 0.14);
  object.traverse((n) => {
    if (!n.isMesh || !n.geometry?.attributes?.position) return;
    if (/^(_var_|_veh_)/.test(n.name) || /^(_var_|_veh_)/.test(n.parent?.name || "")) return;
    if (/wheel|tire|tyre|glass/i.test(n.name)) return;
    const pos = n.geometry.attributes.position;
    const m = n.matrixWorld;
    for (let i = 0; i < pos.count; i++) {
      _probeV.fromBufferAttribute(pos, i).applyMatrix4(m).applyMatrix4(_invWorld);
      const ax = Math.abs(_probeV.x), dy = Math.abs(_probeV.y - ty);
      if (ax <= tolX && dy <= tolY) {
        if (wantMax ? _probeV.z > tightBest : _probeV.z < tightBest) { tightBest = _probeV.z; tightFound = true; }
      } else if (ax <= wideX && dy <= wideY) {
        if (wantMax ? _probeV.z > wideBest : _probeV.z < wideBest) { wideBest = _probeV.z; wideFound = true; }
      }
    }
  });
  return tightFound ? tightBest : wideFound ? wideBest : fallbackZ;
}

function findGlbPlateAnchors(object, id) {
  let anchorF = null, anchorR = null;
  const wantF = `${id}_plate_f`, wantR = `${id}_plate_r`;
  object.traverse((n) => {
    if (n.name?.startsWith("_veh_")) return;
    const nm = (n.name || "").toLowerCase();
    const tag = String(n.userData?.anchor || "").toLowerCase();
    if (!anchorF && (nm === wantF || nm === "plate_f" || tag === "plate_f")) anchorF = n;
    else if (!anchorR && (nm === wantR || nm === "plate_r" || tag === "plate_r")) anchorR = n;
  });
  return { anchorF, anchorR };
}

let platePlaneGeo = null;
let plateRimGeo = null;
function getPlateGeos() {
  if (!platePlaneGeo) platePlaneGeo = new PlaneGeometry(1, 1);
  if (!plateRimGeo) plateRimGeo = new BoxGeometry(1, 1, 1);
  return { plane: platePlaneGeo, rim: plateRimGeo };
}

function buildPlateMeshPair(name, spec, w, h, layout) {
  const { plane, rim } = getPlateGeos();
  const { material } = getPlateAssets(spec, layout);

  const holder = new Group();
  holder.name = `${name}_wrap`;

  const face = new Mesh(plane, wear(material));
  face.name = name;
  face.scale.set(w, h, 1);
  face.position.set(0, 0, 0.004);
  face.castShadow = false;
  face.receiveShadow = false;
  holder.add(face);

  const backing = new Mesh(rim, wear(getPlateRimMaterial()));
  backing.name = `${name}_rim`;
  backing.scale.set(w + 0.012, h + 0.012, 0.006);
  backing.position.set(0, 0, 0.0005);
  backing.castShadow = false;
  holder.add(backing);

  return { holder, face };
}

/**
 * Mount crisp 3D front & rear VN license plate meshes (`_veh_plate_F`, `_veh_plate_R`)
 * onto `<id>_plate_F` / `<id>_plate_R` GLB anchors when available, or accurate Box3 +
 * body-surface probed fallback coordinates by vehicle class.
 * Re-entrant safe: calling again replaces any prior `_veh_plates` group.
 */
export function attachVehiclePlates(object, id, spec, opts = {}) {
  if (!object) return null;
  const prev = object.getObjectByName("_veh_plates");
  if (prev) prev.removeFromParent();

  const k = String(id || "sedan").toLowerCase();
  if (!spec || !spec.text || NO_PLATE_KINDS.has(k)) return null;

  object.updateMatrixWorld(true);
  _invWorld.copy(object.matrixWorld).invert();
  object.matrixWorld.decompose(_worldPos, _worldQuat, _worldScale);
  _parentQuatInv.copy(_worldQuat).invert();

  const group = new Group();
  group.name = "_veh_plates";
  const mounts = [];

  const { anchorF, anchorR } = findGlbPlateAnchors(object, k);
  const useAnchors = !!(anchorF || anchorR);

  if (useAnchors) {
    const list = [
      ["F", "_veh_plate_F", anchorF],
      ["R", "_veh_plate_R", anchorR],
    ];
    for (const [side, meshName, anchor] of list) {
      if (!anchor) continue;
      if (side === "F" && opts.frontBadge === false && (k === "scooter" || k === "underbone")) continue;
      const sz = Array.isArray(anchor.userData?.size) && anchor.userData.size.length >= 2
        ? anchor.userData.size
        : (spec.format === "moto" ? (side === "F" ? [0.115, 0.082] : [0.19, 0.14]) : (side === "F" ? [0.52, 0.11] : [0.33, 0.165]));
      const pw = Number(sz[0]) > 0.02 ? Number(sz[0]) : 0.33;
      const ph = Number(sz[1]) > 0.02 ? Number(sz[1]) : 0.16;
      const layout = spec.format === "moto" ? "moto" : (pw / ph < 2.8 ? "short" : "long");

      const posLocal = new Vector3().setFromMatrixPosition(anchor.matrixWorld).applyMatrix4(_invWorld);
      const qAnchorWorld = new Quaternion().setFromRotationMatrix(anchor.matrixWorld);
      const qLocal = _parentQuatInv.clone().multiply(qAnchorWorld);

      // Ensure +Z normal of the mounted plate always points outward (+Z for F, -Z for R)
      _fwdCheck.set(0, 0, 1).applyQuaternion(qLocal);
      if ((side === "F" && _fwdCheck.z < 0) || (side === "R" && _fwdCheck.z > 0)) {
        qLocal.multiply(_rotY180);
        _fwdCheck.set(0, 0, 1).applyQuaternion(qLocal);
      }
      posLocal.addScaledVector(_fwdCheck, 0.005);

      const { holder, face } = buildPlateMeshPair(meshName, spec, pw, ph, layout);
      holder.position.copy(posLocal);
      holder.quaternion.copy(qLocal);
      group.add(holder);
      mounts.push({ side, name: meshName, mesh: face, layout, fromAnchor: true });
    }
  } else {
    const profile = FALLBACK_MOUNTS[k] || FALLBACK_MOUNTS.sedan;
    const body = computeLocalBodyBox(object);
    _localBox.copy(body);
    const height = Math.max(0.2, _localBox.max.y - _localBox.min.y);
    const frontOffset = k === "scooter" || k === "underbone" ? 0.014 : 0.016;
    const rearOffset = k === "scooter" || k === "underbone" ? 0.016 : 0.016;
    const mKey = `${k}|${Math.round(_localBox.min.x * 100)},${Math.round(_localBox.min.y * 100)},${Math.round(_localBox.min.z * 100)}|${Math.round(_localBox.max.x * 100)},${Math.round(_localBox.max.y * 100)},${Math.round(_localBox.max.z * 100)}|${opts.frontBadge === true ? 1 : 0}`;
    let cachedMounts = plateMountCache.get(mKey);
    if (!cachedMounts) {
      cachedMounts = [];
      for (const [side, cfg] of [["F", profile.F], ["R", profile.R]]) {
        if (!cfg) continue;
        if (cfg.badge && opts.frontBadge !== true) continue;
        const isFront = side === "F";
        const ty = _localBox.min.y + height * cfg.yFrac;
        const fallbackZ = isFront ? _localBox.max.z : _localBox.min.z;
        const surfZ = probeLocalSurfaceZ(object, ty, cfg.tolX, cfg.tolY, isFront, fallbackZ);
        const pz = surfZ + (isFront ? frontOffset : -rearOffset);
        const meshName = isFront ? "_veh_plate_F" : "_veh_plate_R";
        cachedMounts.push({ side, meshName, ty, pz, tiltX: cfg.tiltX || 0, isFront, w: cfg.w, h: cfg.h, layout: cfg.layout });
      }
      if (plateMountCache.size >= 64) plateMountCache.delete(plateMountCache.keys().next().value);
      plateMountCache.set(mKey, cachedMounts);
    }

    for (const cm of cachedMounts) {
      const { holder, face } = buildPlateMeshPair(cm.meshName, spec, cm.w, cm.h, cm.layout);
      holder.position.set(0, cm.ty, cm.pz);
      _euler.set(cm.tiltX, cm.isFront ? 0 : Math.PI, 0, "YXZ");
      holder.quaternion.setFromEuler(_euler);
      group.add(holder);
      mounts.push({ side: cm.side, name: cm.meshName, mesh: face, layout: cm.layout, fromAnchor: false });
    }
  }

  if (!mounts.length) return null;
  object.add(group);
  return { group, mounts, spec };
}
