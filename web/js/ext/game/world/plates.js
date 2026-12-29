// Vietnamese number plates: every kind of Thông tư 79/2024/TT-BCA and the army's 69/2024/TT-BQP (list and sources: data/law/plates.json)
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
  "B2", "C2", "D2", "E2", "F2", "G2", "H2", "K2", "P2", "S2", "T2", "AA", "AB", "AC", "AD", "AE", "AF", "AH", "AK", "AL", "AM", "AN", "BA", "BB", "CA", // (two letters: given since 2025)
];
const MOTO_BLUE_SERIES = ["A1", "B1", "C1", "D1", "E1", "F1", "G1", "H1", "M1"];

/** The kinds that are asked for by name, or drawn for a few cars in a thousand (RARE). */
const SPECIAL = { army: "red", kt: "white", ng: "white", qt: "white", cv: "white", nn: "white", rm: "white", cd: "white", hc: "white", temp: "paper", event: "blue" };
/** How many of 10,000 private cars wear each; embassies and organisations sit in Hà Nội first, consulates in TP.HCM.
 *  ponytail: our own estimate, the state publishes no such shares; change the numbers here when it does. */
const RARE = { "": { gov: 120, army: 40, kt: 20, temp: 20, nn: 5 }, HN: { ng: 30, qt: 15, cv: 10, nn: 40 }, HCM: { ng: 10, qt: 5, cv: 5, nn: 40 } };
const AUCTION = 50; // of 10,000 private cars: also our estimate
/** Catalog vehicles without an engine that burns: they carry the round green sticker. */
const CLEAN = /vinfast_(vf|ec_van|limo_green|minio_green|klara|feliz|evo|theon|eb\d)|ioniq|kia_ev|taycan|etron|bmw_i\d|bmw_ix|byd_|tuktuk_ev/;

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
  if (v === "police" || v === "police_moto" || v === "ambulance" || v === "procuracy" || v === "rescue" || v === "fire" || v === "gov" || v === "blue") return "blue";
  if (
    classifyFormat(k, v) === "car" && // (yellow is for cars alone; 79/2024/TT-BCA, 37.5đ: "Biển số xe ô tô
    // nền màu vàng, chữ và số màu đen cấp cho xe hoạt động kinh doanh vận tải bằng ô tô". A motorbike for hire falls under 37.5d, white)
    (v === "taxi" || v === "bus" || v === "coach" || v === "commercial" || v === "truck" || v === "container" || k === "bus")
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
  plate = "",
  catalogId = "",
} = {}) {
  const k = String(kind || "sedan").toLowerCase();
  const v = String(variant || "").toLowerCase();
  if (NO_PLATE_KINDS.has(k) && v !== "police" && v !== "ambulance") return null;

  const localAbbr = resolveStateAbbr(stateAbbr, cityId);
  let scheme = classifyScheme(k, v);
  const format = classifyFormat(k, v);
  const cid = String(cityId || "").trim().toLowerCase();
  const key = `${localAbbr}|${cid}|${k}|${v}|${seed ?? ""}|${id ?? ""}`;

  let h = fnv1a(key), special = plate in SPECIAL ? plate : v === "army" ? "army" : "";
  if (!plate && scheme === "white" && format === "car" && !localOnly) {
    let r = stepPrng(h ^ 0x51ed27) % 10000;
    for (const [q, n] of Object.entries({ ...RARE[""], ...RARE[localAbbr] })) if ((r -= n) < 0) { special = q; break; }
    if (special === "gov") { special = ""; scheme = "blue"; }
  }
  if (special) scheme = SPECIAL[special];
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
    ? (scheme === "blue" ? MOTO_BLUE_SERIES : MOTO_PRIVATE_SERIES)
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
  let head = `${provinceCode}${series}`, text = `${head}-${numStr}`, linesShort = [head, numStr], bar = false;
  const red = special === "ng" || special === "qt" ? special.toUpperCase() : "";
  if (special === "army") { // a unit's letters: AB is the circular's own sample, no unit has it
    const a = String(1 + (n3 % 99)).padStart(2, "0"), b = String(n2).padStart(2, "0"), m = String(n3).padStart(3, "0");
    provinceCode = ""; text = format === "moto" ? `AB-${m}` : `AB-${a}-${b}`; linesShort = format === "moto" ? ["AB", m] : ["AB", `${a}-${b}`];
  } else if (["ng", "qt", "cv", "nn"].includes(special)) { // the country's three digits: 950 to 979 belong to nobody in appendix 03
    if (special !== "nn") provinceCode = "80";
    const c = 950 + (n3 % 30), s = special.toUpperCase(), q = format === "moto" ? String(n3).padStart(3, "0") : String(n2).padStart(2, "0");
    linesShort = [`${provinceCode}-${c}`, `${s}-${q}`]; text = linesShort.join("-"); bar = !!red && n2 === 1;
  } else if (special) {
    head = special === "temp" ? `T${provinceCode}` : special === "event" ? provinceCode : `${provinceCode}${special.toUpperCase()}`;
    linesShort = [head, numStr]; text = `${head}-${numStr}`;
  }
  const lines = format === "moto" ? linesShort : [text];
  const sticker = CLEAN.test(catalogId) ? "green" : !special && scheme === "white" && format === "car" && !localOnly && h % 10000 < AUCTION ? "auction" : "";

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
    ...(special && { special }), ...(red && { red }), ...(bar && { bar }), ...(sticker && { sticker }),
    // (the tractor's own plate is in front; the one behind belongs to the trailer)
    ...(/container/.test(`${v} ${catalogId}`) && !plate && { rear: makePlateSpec({ stateAbbr, cityId, kind, seed, id, localOnly: true, plate: "rm" }) }),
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
  red: { top: "#c4161c", bot: "#a00f15", border: "#f6f1ee", rim: "#a58b8b", ink: "#ffffff", bolt: "#d8c6c6", shadow: "rgba(0,0,0,0.35)" },
  paper: { top: "#fdfdfb", bot: "#f7f6f1", border: "#2a2d33", rim: "#efeee9", ink: "#101216", bolt: "", shadow: "rgba(0,0,0,0)" },
};
const RED = "#c4161c";
/** One line of a plate, squeezed into `max`; the red letters of a diplomat's plate over the black ones, the head's bar through them. */
function drawLine(ctx, spec, line, x, y, max) {
  ctx.fillText(line, x, y, max);
  const at = spec.red ? line.indexOf(spec.red) : -1; if (at < 0 && !spec.bar) return;
  const W = ctx.measureText(line).width, k = Math.min(1, max / W), px = parseInt(ctx.font.replace(/^\d+ /, ""), 10); ctx.save(); ctx.translate(x, y); ctx.scale(k, 1); ctx.fillStyle = RED;
  if (at >= 0) { ctx.textAlign = "left"; ctx.fillText(spec.red, ctx.measureText(line.slice(0, at)).width - W / 2, 0); }
  if (spec.bar) ctx.fillRect(-W / 2, -px * 0.05, W, px * 0.1);
  ctx.restore();
}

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

export function drawPlateToCanvas(canvas, spec, layout) {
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
  if (st.bolt) { drawBolt(ctx, bx, by, br, st.bolt); if (!spec.sticker) drawBolt(ctx, w - bx, by, br, st.bolt); }
  if (layout !== "long" && st.bolt) {
    drawBolt(ctx, bx, h - by, br, st.bolt);
    drawBolt(ctx, w - bx, h - by, br, st.bolt);
  }

  // VN Stencil Typography
  const lines = layout === "long" ? [spec.text] : (spec.linesShort || spec.lines);
  const logo = spec.special === "event" ? w * (layout === "long" ? 0.2 : 0.34) : 0;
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
    drawLine(ctx, spec, lines[0], w * 0.5 + logo / 2, h * 0.525, w - padIn * 3.4 - logo);
  } else {
    const pxTop = Math.round(h * 0.34);
    const pxBot = Math.round(h * 0.36);
    ctx.font = `800 ${pxTop}px ${fontStack}`;
    drawLine(ctx, spec, lines[0], w * 0.5 + logo / 2, h * 0.325, w - padIn * 3.0 - logo);
    ctx.font = `800 ${pxBot}px ${fontStack}`;
    drawLine(ctx, spec, lines[1], w * 0.5, h * 0.695, w - padIn * 2.6);
  }
  ctx.shadowColor = "rgba(0,0,0,0)";
  if (logo) { ctx.strokeStyle = st.ink; ctx.lineWidth = 2; ctx.strokeRect(padIn * 1.8, h * (layout === "long" ? 0.27 : 0.17), logo, h * (layout === "long" ? 0.5 : 0.3)); } // (the event's own emblem: none is drawn)
  if (spec.sticker) { // 30 mm across, at the upper right
    const r = (15 / (layout === "long" ? 110 : layout === "short" ? 165 : 140)) * h, x = w - padIn - r * 1.15, y = padIn + r * 1.15;
    for (const [q, c] of spec.sticker === "green" ? [[1, "#1f9a45"], [0.55, "#d9f2dc"]] : [[1, RED], [0.72, "#ffd21f"], [0.34, "#1152b8"]]) { ctx.beginPath(); ctx.arc(x, y, r * q, 0, Math.PI * 2); ctx.fillStyle = c; ctx.fill(); }
  }
  return true;
}

/** Return (or render + LRU cache up to PLATE_CACHE_CAP, those on vehicles beyond it) a shared { texture, material } for a plate spec + layout. */
export function getPlateAssets(spec, layout = "long") {
  const lines = layout === "long" ? [spec.text] : (spec.linesShort || spec.lines);
  const cacheKey = `${spec.scheme}|${layout}|${lines.join("/")}|${spec.sticker || ""}`;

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

  for (const [k, old] of plateCache) { // the oldest that no vehicle wears; a worn one stays, over the cap too (let go while drawn, it would be uploaded again for good)
    if (plateCache.size < PLATE_CACHE_CAP) break;
    if (old.worn) continue;
    if (old.texture !== fallbackTex) old.texture.dispose?.();
    old.material.dispose?.();
    plateCache.delete(k);
  }
  const entry = { texture, material, worn: 0 };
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

/** `back` (m): how far the dark holder behind the plate reaches, to the body it stands off from. */
function buildPlateMeshPair(name, spec, w, h, layout, back = 0) {
  const { plane, rim } = getPlateGeos();
  const entry = getPlateAssets(spec, layout), { material } = entry; entry.worn++;
  if (spec.scheme === "red" && layout !== "moto") w = Math.min(w, h * (layout === "long" ? 400 / 110 : 280 / 200)); // (the army's boards are shorter)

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
  backing.scale.set(w + 0.012, h + 0.012, 0.006 + back);
  backing.position.set(0, 0, 0.0005 - back / 2);
  backing.castShadow = false;
  holder.add(backing);

  return { holder, face, entry };
}

/** The strut from the plate to the tail: a to b are [y, outward z] in the vehicle's frame. */
function plateArm(name, side, [a, b]) {
  const arm = new Mesh(getPlateGeos().rim, wear(getPlateRimMaterial())), s = side === "F" ? 1 : -1;
  const dy = b[0] - a[0], dz = (b[1] - a[1]) * s;
  arm.name = `${name}_arm`;
  arm.position.set(0, (a[0] + b[0]) / 2, ((a[1] + b[1]) / 2) * s);
  arm.rotation.x = Math.atan2(dz, dy);
  arm.scale.set(0.07, Math.hypot(dy, dz), 0.012);
  arm.castShadow = false;
  return arm;
}

/** The vehicle wears this group (attachVehiclePlates) no longer: its plates may be let go. */
export function dropVehiclePlates(group) {
  group.removeFromParent(); for (const e of group.userData.worn || []) e.worn--; group.userData.worn = null;
}

/**
 * Mount crisp 3D front & rear VN license plate meshes (`_veh_plate_F`, `_veh_plate_R`)
 * onto `<id>_plate_F` / `<id>_plate_R` GLB anchors when available, or accurate Box3 +
 * body-surface probed fallback coordinates by vehicle class. `opts.fit` (a catalog vehicle's `plates` in the manifest, found on
 * the body that ships by tools/blender/vehicles/fit.py) goes before both: the anchors in the files are the older body's.
 * Re-entrant safe: calling again replaces any prior `_veh_plates` group.
 */
export function attachVehiclePlates(object, id, spec, opts = {}) {
  if (!object) return null;
  const prev = object.getObjectByName("_veh_plates");
  if (prev) dropVehiclePlates(prev);

  const k = String(id || "sedan").toLowerCase(), of = (side) => (side === "R" && spec.rear) || spec;
  if (!spec || !spec.text || NO_PLATE_KINDS.has(k) || opts.scheme === "none") return null;
  if (opts.scheme) spec = { ...spec, scheme: opts.scheme }; // (this model's own colour, set by hand: vehicles/edits.json)

  object.updateMatrixWorld(true);
  _invWorld.copy(object.matrixWorld).invert();
  object.matrixWorld.decompose(_worldPos, _worldQuat, _worldScale);
  _parentQuatInv.copy(_worldQuat).invert();

  const group = new Group();
  group.name = "_veh_plates";
  const mounts = [];

  if (opts.fit) {
    for (const side of ["F", "R"]) {
      const f = opts.fit[`plate_${side}`];
      if (!f) continue;
      const meshName = `_veh_plate_${side}`, [w, h] = f.size;
      const layout = spec.format === "moto" ? "moto" : (w / h < 2.8 ? "short" : "long");
      const { holder, face, entry } = buildPlateMeshPair(meshName, of(side), w, h, layout, f.back || 0);
      holder.rotation.set(f.rot[0], f.rot[1], 0, "YXZ");
      holder.position.set(...f.pos).add(_fwdCheck.set(0, 0, 0.004).applyQuaternion(holder.quaternion));
      group.add(holder);
      if (f.arm) group.add(plateArm(meshName, side, f.arm));
      mounts.push({ side, name: meshName, mesh: face, entry, layout, fromAnchor: true });
    }
    if (!mounts.length) return null;
    group.userData.worn = mounts.map((m) => m.entry); object.add(group);
    return { group, mounts, spec };
  }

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

      const { holder, face, entry } = buildPlateMeshPair(meshName, of(side), pw, ph, layout);
      holder.position.copy(posLocal);
      holder.quaternion.copy(qLocal);
      group.add(holder);
      mounts.push({ side, name: meshName, mesh: face, entry, layout, fromAnchor: true });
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
      const { holder, face, entry } = buildPlateMeshPair(cm.meshName, spec, cm.w, cm.h, cm.layout);
      holder.position.set(0, cm.ty, cm.pz);
      _euler.set(cm.tiltX, cm.isFront ? 0 : Math.PI, 0, "YXZ");
      holder.quaternion.setFromEuler(_euler);
      group.add(holder);
      mounts.push({ side: cm.side, name: cm.meshName, mesh: face, entry, layout: cm.layout, fromAnchor: false });
    }
  }

  if (!mounts.length) return null;
  group.userData.worn = mounts.map((m) => m.entry); object.add(group);
  return { group, mounts, spec };
}
