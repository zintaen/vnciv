// Dedicated "Phương tiện giao thông" review & articulation studio module for web/dev/assets.html.
// Loads web/assets/game/vehicles/manifest.json + cached .glb.gz packs, applies PBR/glass/tint/lamp/finish shaders,
// classifies by Vietnam Road Traffic Law 2024 (Luật 36/2024/QH15), displays OEM paint codes + finishes,
// auto-discovers articulated pivots (doors, trunks, kickstands, cranks, steering, truck equipment),
// mounts rigged characters from chars.js into seat anchors, and edits what is fitted on each body (assets_edit.js).
import * as THREE from "../js/vendor/three/three.module.js";
import { GLTFLoader } from "../js/vendor/three/addons/loaders/GLTFLoader.js";
import * as C from "../js/ext/game/chars.js";
import { npcLayer } from "../js/ext/game/pose.js";
import { attachVehiclePlates, makePlateSpec } from "../js/ext/game/world/plates.js";
import { resolveCatalogClass } from "../js/ext/game/vehicles_catalog.js";
import { getDoc, editPanel, reviewCard, markPill, markBadge, markMatches, markOptions, markSummary } from "./assets_edit.js";
import {
  ICONS,
  badge,
  esc,
  fmtBytes,
  fmtInt,
  tierBadgeHtml,
  refSheetsStore,
  renderRefToggleHtml,
  renderRefComparePaneHtml,
  openRefZoomModal,
  wireRefCompareControls,
} from "./assets_ui.js";

const CHAR_ROSTER = ["man", "woman", "office", "student_aodai", "xeom_driver", "shipper", "taxi_driver", "csgt"];
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

const LAW_OPTIONS = [
  ["", "Mọi nhóm Luật GT 2024"],
  ["xe_tho_so", "Xe thô sơ"],
  ["xe_gan_may_moto", "Xe gắn máy & Mô tô"],
  ["oto_con", "Ô tô con (≤ 8 chỗ)"],
  ["oto_cho_nguoi", "Ô tô chở người (Khách & Buýt)"],
  ["oto_tai", "Ô tô tải & Đầu kéo"],
  ["xe_chuyen_dung", "Xe chuyên dùng & Ưu tiên"],
];

const LAW_LABELS = {
  xe_tho_so: "Xe thô sơ",
  xe_gan_may_moto: "Xe gắn máy & Mô tô",
  oto_con: "Ô tô con (≤ 8 chỗ)",
  oto_cho_nguoi: "Ô tô chở người",
  oto_tai: "Ô tô tải & Đầu kéo",
  xe_chuyen_dung: "Xe chuyên dùng & Ưu tiên",
};

const LAW_TONE = {
  xe_tho_so: "teal",
  xe_gan_may_moto: "amber",
  oto_con: "blue",
  oto_cho_nguoi: "magenta",
  oto_tai: "violet",
  xe_chuyen_dung: "danger",
};

const FINISH_META = {
  metallic: { label: "Ánh kim", rough: 0.22, metal: 0.65 },
  pearl: { label: "Ngọc trai", rough: 0.16, metal: 0.28 },
  matte: { label: "Sơn mờ", rough: 0.68, metal: 0.08 },
  solid: { label: "Sơn trơn", rough: 0.30, metal: 0.06 },
};

const CAT_OPTIONS = [
  ["", "Mọi phân loại"],
  ["bicycle", "Xe đạp"],
  ["ebike", "Xe đạp điện"],
  ["moto", "Xe máy"],
  ["trike", "Xe 3 bánh"],
  ["car", "Ô tô"],
  ["bus", "Xe buýt"],
  ["truck", "Xe tải & Chuyên dụng"],
];

const CAT_LABELS = {
  bicycle: "Xe đạp",
  ebike: "Xe đạp điện",
  moto: "Xe máy",
  trike: "Xe 3 bánh",
  car: "Ô tô",
  bus: "Xe buýt",
  truck: "Xe tải & Chuyên dụng",
};

const CAT_TONE = {
  bicycle: "teal",
  ebike: "teal",
  moto: "amber",
  trike: "violet",
  car: "blue",
  bus: "magenta",
  truck: "amber",
};

const JOINT_LABELS = {
  door_fl: "Cửa trước trái",
  door_fr: "Cửa trước phải",
  door_rl: "Cửa sau trái",
  door_rr: "Cửa sau phải",
  door_f: "Cửa trước",
  door_m: "Cửa giữa",
  trunk: "Cốp / Cửa hậu",
  trunk_l: "Cửa hậu trái",
  trunk_r: "Cửa hậu phải",
  dump_bed: "Nâng ben",
  mixer_drum: "Xoay bồn trộn",
  compactor: "Nâng ép rác",
  crane_turret: "Quay cần cẩu",
  crane_boom: "Nâng cần cẩu",
};

const rgbFloats = (hx) => {
  if (typeof hx !== "string" || !/^#[0-9a-fA-F]{6}$/.test(hx)) return [1, 1, 1];
  return [1, 3, 5].map((o) => parseInt(hx.slice(o, o + 2), 16) / 255);
};

function categoryKey(v) {
  if (!v) return "car";
  if (v.category === "ebike" || String(v.id || "").startsWith("ebike_") || String(v.pdf_section || "").includes("1.2")) {
    return "ebike";
  }
  if (CAT_LABELS[v.category]) return v.category;
  return "car";
}

function lawClassOf(v) {
  if (v?.vn_law_class && LAW_LABELS[v.vn_law_class]) return v.vn_law_class;
  const id = String(v?.id || "").toLowerCase();
  const sec = String(v?.pdf_section || "").toLowerCase();
  const cat = categoryKey(v);
  if (cat === "bicycle" || cat === "ebike") return "xe_tho_so";
  if (cat === "trike") {
    if (id === "trike_xichlo" || id === "trike_triporteur_peugeot") return "xe_tho_so";
    return "xe_gan_may_moto";
  }
  if (cat === "moto") return "xe_gan_may_moto";
  if (cat === "bus") return "oto_cho_nguoi";
  if (cat === "truck") {
    if (/mixer|garbage|crane|ambulance|fire|police|csgt/.test(id)) return "xe_chuyen_dung";
    return "oto_tai";
  }
  if (/vinaxuki|canter|super_carry/.test(id) || id.startsWith("truck_")) return "oto_tai";
  if (/transit|hiace|solati/.test(id)) return "oto_cho_nguoi";
  return "oto_con";
}

function lawSubOf(v) {
  if (v?.vn_law_sub) return v.vn_law_sub;
  const lc = lawClassOf(v);
  const id = String(v?.id || "").toLowerCase();
  const cat = categoryKey(v);
  if (lc === "xe_tho_so") {
    if (cat === "ebike") return "Xe đạp điện";
    if (cat === "trike") return "Xích lô / Xe 3 bánh thô sơ";
    return "Xe đạp";
  }
  if (lc === "xe_gan_may_moto") {
    if (cat === "trike") return "Mô tô 3 bánh / Xe gắn máy";
    if (/mobylette|velosolex|moped|cub|50|ev|klara|feliz|evo|theon|vento/.test(id)) return "Xe gắn máy / Xe máy điện";
    return "Mô tô 2 bánh";
  }
  if (lc === "oto_cho_nguoi") return cat === "bus" ? "Xe buýt / Xe khách" : "Ô tô chở người (> 8 chỗ)";
  if (lc === "xe_chuyen_dung") return "Xe chuyên dùng";
  if (lc === "oto_tai") return id.includes("container") ? "Xe đầu kéo & Sơ-mi rơ-móc" : "Ô tô tải";
  if (/ranger|hilux|triton|navara|colorado|dmax|bt50|tunland/.test(id)) return "Ô tô bán tải";
  return "Ô tô con";
}

function finishMeta(finish) {
  const k = String(finish || "solid").toLowerCase();
  return FINISH_META[k] || FINISH_META.solid;
}

function paintsOf(v) {
  if (Array.isArray(v?.paints) && v.paints.length) {
    return v.paints.map((p, idx) => ({
      name: p?.name || `Màu ${idx + 1}`,
      code: p?.code || `OEM-${idx + 1}`,
      hex: /^#[0-9a-fA-F]{6}$/.test(p?.hex || "") ? p.hex : "#d8dde2",
      finish: FINISH_META[String(p?.finish || "").toLowerCase()] ? String(p.finish).toLowerCase() : "solid",
    }));
  }
  const cols = Array.isArray(v?.colors) && v.colors.length ? v.colors : ["#d8dde2"];
  const cat = categoryKey(v);
  const defaultFinish = (cat === "car" || cat === "moto") ? "metallic" : "solid";
  return cols.map((hx, idx) => ({
    name: idx === 0 ? "Màu tiêu chuẩn" : `Màu tùy chọn #${idx + 1}`,
    code: `${String(v?.brand || "VN").slice(0, 3).toUpperCase()}-0${idx + 1}`,
    hex: /^#[0-9a-fA-F]{6}$/.test(hx || "") ? hx : "#d8dde2",
    finish: idx === 0 ? defaultFinish : (idx === 1 ? "pearl" : "solid"),
  }));
}

function jointAxisVec(axis) {
  if (axis === "x" || axis === "X") return AXIS_X;
  if (axis === "z" || axis === "Z") return AXIS_Z;
  return AXIS_Y;
}

function jointLabel(key, ud) {
  if (ud?.label) return ud.label;
  if (key === "seat_lid") return "Mở yên";
  if (ud?.doorKind === "slide") return key === "door_rl" ? "Cửa trượt trái" : key === "door_rr" ? "Cửa trượt phải" : `Cửa trượt (${key})`;
  if (ud?.doorKind === "coach") return key === "door_rl" ? "Cửa mở ngược trái" : key === "door_rr" ? "Cửa mở ngược phải" : `Cửa mở ngược (${key})`;
  if (ud?.doorKind === "scissor") return key === "door_fl" ? "Cửa cắt kéo trái" : key === "door_fr" ? "Cửa cắt kéo phải" : `Cửa cắt kéo (${key})`;
  if (ud?.trunkKind === "tailgate") return "Bửng sau";
  if (ud?.trunkKind === "side_swing") return "Cửa hậu mở ngang";
  return JOINT_LABELS[key] || key;
}

function prepVehGeo(geom) {
  if (!geom || geom.userData._vehPrepped) return;
  const pos = geom.attributes.position;
  const count = pos ? pos.count : 0;
  const c = geom.attributes.color;
  const srgbToLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const col = new Float32Array(count * 3);
  const tint = new Float32Array(count);
  let hasTint1 = false;
  let hasTint2 = false;

  if (c) {
    if (c.array instanceof Uint8Array && c.normalized && c.itemSize === 4 && !c.isInterleavedBufferAttribute) {
      const ca = c.array;
      for (let i = 0; i < count; i++) {
        col[i * 3] = srgbToLin(ca[i * 4] / 255);
        col[i * 3 + 1] = srgbToLin(ca[i * 4 + 1] / 255);
        col[i * 3 + 2] = srgbToLin(ca[i * 4 + 2] / 255);
        const t = Math.round((ca[i * 4 + 3] / 255) * 2);
        tint[i] = t;
        if (t === 1) hasTint1 = true;
        else if (t === 2) hasTint2 = true;
      }
    } else {
      for (let i = 0; i < count; i++) {
        col[i * 3] = srgbToLin(Math.max(0, Math.min(1, c.getComponent(i, 0))));
        col[i * 3 + 1] = srgbToLin(Math.max(0, Math.min(1, c.getComponent(i, 1))));
        col[i * 3 + 2] = srgbToLin(Math.max(0, Math.min(1, c.getComponent(i, 2))));
        const t = c.itemSize >= 4 ? Math.round(c.getComponent(i, 3) * 2) : 0;
        tint[i] = t;
        if (t === 1) hasTint1 = true;
        else if (t === 2) hasTint2 = true;
      }
    }
  } else {
    col.fill(1);
  }
  geom.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geom.setAttribute("tint", new THREE.BufferAttribute(tint, 1));

  const srcRm = geom.attributes._rm || geom.attributes._RM;
  const rm = new Float32Array(count * 2);
  if (srcRm) {
    for (let i = 0; i < count; i++) {
      rm[i * 2] = srcRm.getComponent(i, 0);
      rm[i * 2 + 1] = srcRm.getComponent(i, 1);
    }
  } else {
    for (let i = 0; i < count; i++) {
      rm[i * 2] = 0.45;
      rm[i * 2 + 1] = 0.0;
    }
  }
  geom.setAttribute("rm", new THREE.BufferAttribute(rm, 2));

  const srcLamp = geom.attributes._lamp || geom.attributes._LAMP;
  const lamp = new Float32Array(count);
  if (srcLamp) {
    for (let i = 0; i < count; i++) lamp[i] = Math.round(srcLamp.getComponent(i, 0) * 4);
  }
  geom.setAttribute("lamp", new THREE.BufferAttribute(lamp, 1));
  geom.userData._vehPrepped = true;
  geom.userData._hasTint1 = hasTint1;
  geom.userData._hasTint2 = hasTint2;
}

function makeTextTag(text, color = "#f8fafc", bg = "rgba(15, 23, 42, 0.86)", border = "rgba(244, 186, 23, 0.65)") {
  const cv = document.createElement("canvas");
  const ctx = cv.getContext("2d");
  const fontPx = 22;
  ctx.font = `600 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const w = Math.ceil(ctx.measureText(text).width);
  cv.width = Math.max(48, w + 20);
  cv.height = fontPx + 14;
  ctx.font = `600 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(1, 1, cv.width - 2, cv.height - 2, 8);
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, cv.width * 0.5, cv.height * 0.5 + 1);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  const h = 0.058;
  sp.scale.set(h * (cv.width / cv.height), h, 1);
  sp.renderOrder = 12;
  sp.layers.set(1);
  return sp;
}

const MAX_GLB_LRU = 24;

export function initVehiclesStudio({ viewer, getOverview, refreshOverview, }) {
  const host = () => document.getElementById("view-vehicles");
  const glbCache = new Map(); // LRU cache (max 24 GLBs: standalone veh-<id>.glb.gz or fallback pack .glb.gz)

  const S = {
    active: false,
    manifest: null,
    loadingManifest: false,
    manifestError: "",
    vehicles: [],
    filtered: [],
    filters: { q: "", lawClass: "", category: "", section: "", brand: "", review: "" },
    selectedId: null,
    activeGlbKey: null,
    loadingVehicle: false,
    vehicleError: "",
    activeColorIdx: 0,
    activePaintB: "#263242",
    headlampOn: false,
    showMarkers: false,
    seatMode: "none", // none | driver | all
    driverChar: "man",
    loadingChars: false,
    seatedInfo: [],
    seatedFigs: [],
    refViewMode: "3d",
    refSource: "auto",
    rig: null,
    stageGroup: null,
    markerGroup: null,
    markerBindings: [],
    vehRoot: null,
    vehBox: null,
    beaconTime: 0,
    selectSeq: 0,
    edits: null,
    editOpen: new Set(),
    bodyMeshes: [],
  };

  const vehUniforms = {
    uPaintA: { value: new THREE.Vector3(1, 1, 1) },
    uPaintB: { value: new THREE.Vector3(0.2, 0.24, 0.3) },
    uLamps: { value: 0.0 },
    uPoliceBeacon: { value: 0.0 },
    uFinishRough: { value: -1.0 },
    uFinishMetal: { value: -1.0 },
    uEmbedPaintShift: { value: 0.0 },
    uEmbedBaseColor: { value: new THREE.Vector3(1, 1, 1) },
    uEmbedTargetColor: { value: new THREE.Vector3(1, 1, 1) },
  };

  let vehBodyMat = null;
  let vehGlassMat = null;
  let embeddedMatCache = new WeakMap();
  const embeddedMats = new Set();

  const hasEmbeddedPbr = (m) => !!m && (Array.isArray(m)
    ? m.some(hasEmbeddedPbr)
    : !!(m.map || m.normalMap || m.roughnessMap || m.metalnessMap));

  function upgradeEmbeddedMat(origMat, nodeName, hasVertexColor, envMap) {
    if (!origMat) return vehBodyMat;
    if (Array.isArray(origMat)) return origMat.map((item) => upgradeEmbeddedMat(item, nodeName, hasVertexColor, envMap));
    const bucketKey = /wheel|tire|seat|interior|rubber|handlebar|pedal|rack/i.test(nodeName || "") ? "matte" : "body";
    let byBucket = embeddedMatCache.get(origMat);
    if (!byBucket) {
      byBucket = {};
      embeddedMatCache.set(origMat, byBucket);
    }
    if (byBucket[bucketKey]) return byBucket[bucketKey];
    if (origMat.map) origMat.map.colorSpace = THREE.SRGBColorSpace;
    if (origMat.emissiveMap) origMat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
    const isTrim = bucketKey === "matte";
    const mat = new THREE.MeshPhysicalMaterial({
      name: origMat.name || "",
      color: origMat.color ? origMat.color.clone() : new THREE.Color(0xffffff),
      map: origMat.map || null,
      normalMap: origMat.normalMap || null,
      normalScale: origMat.normalScale ? origMat.normalScale.clone() : new THREE.Vector2(1, 1),
      roughnessMap: origMat.roughnessMap || null,
      metalnessMap: origMat.metalnessMap || null,
      aoMap: origMat.aoMap || null,
      aoMapIntensity: origMat.aoMapIntensity ?? 1.0,
      emissiveMap: origMat.emissiveMap || null,
      emissive: origMat.emissive ? origMat.emissive.clone() : new THREE.Color(0x000000),
      emissiveIntensity: origMat.emissiveIntensity ?? 1.0,
      alphaMap: origMat.alphaMap || null,
      alphaTest: origMat.alphaTest ?? 0,
      transparent: !!origMat.transparent,
      opacity: origMat.opacity ?? 1,
      side: origMat.side ?? THREE.FrontSide,
      roughness: origMat.roughness ?? (isTrim ? 0.62 : 0.32),
      metalness: origMat.metalness ?? (isTrim ? 0.05 : 0.25),
      vertexColors: !origMat.map && hasVertexColor,
      envMap: envMap || null,
      envMapIntensity: isTrim ? 0.85 : 1.45,
      ior: 1.52,
      clearcoat: isTrim ? 0.0 : 1.0,
      clearcoatRoughness: isTrim ? 0.5 : 0.035,
    });
    if (!isTrim) {
      mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, vehUniforms);
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", `#include <common>
uniform float uEmbedPaintShift;
uniform vec3 uEmbedBaseColor;
uniform vec3 uEmbedTargetColor;`)
          .replace("#include <map_fragment>", `#include <map_fragment>
if (uEmbedPaintShift > 0.5) {
  float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float mx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
  float mn = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
  float sat = (mx - mn) / max(mx, 0.001);
  float baseLum = max(dot(uEmbedBaseColor, vec3(0.2126, 0.7152, 0.0722)), 0.05);
  float bMx = max(uEmbedBaseColor.r, max(uEmbedBaseColor.g, uEmbedBaseColor.b));
  float bMn = min(uEmbedBaseColor.r, min(uEmbedBaseColor.g, uEmbedBaseColor.b));
  float bSat = (bMx - bMn) / max(bMx, 0.001);
  vec3 dirSrc = diffuseColor.rgb / max(length(diffuseColor.rgb), 0.005);
  vec3 dirBase = uEmbedBaseColor / max(length(uEmbedBaseColor), 0.005);
  float hueAlign = dot(dirSrc, dirBase);
  float paintMask = bSat > 0.14
    ? smoothstep(0.14, 0.30, sat) * smoothstep(0.72, 0.90, hueAlign)
    : smoothstep(0.22, 0.08, sat) * smoothstep(0.08, 0.25, lum);
  vec3 recolored = uEmbedTargetColor * clamp(lum / baseLum, 0.18, 2.25);
  diffuseColor.rgb = mix(diffuseColor.rgb, recolored, clamp(paintMask, 0.0, 1.0));
}`)
          .replace("#include <clearcoat_roughness_fragment>", `#include <clearcoat_roughness_fragment>
clearcoatFactor *= smoothstep(0.62, 0.30, roughnessFactor);`);
      };
      mat.customProgramCacheKey = () => "veh-embed-body-pbr-v2";
    }
    byBucket[bucketKey] = mat;
    embeddedMats.add(mat);
    return mat;
  }

  function disposeSceneResources(scene) {
    if (!scene) return;
    scene.traverse?.((n) => {
      n.geometry?.dispose?.();
      for (const m of Array.isArray(n.material) ? n.material : [n.material]) {
        if (!m) continue;
        const upgraded = embeddedMatCache.get(m);
        if (upgraded) {
          for (const um of Object.values(upgraded)) {
            if (!um) continue;
            embeddedMats.delete(um);
            um.dispose?.();
          }
          embeddedMatCache.delete(m);
        }
        for (const k of ["map", "normalMap", "roughnessMap", "metalnessMap", "aoMap", "emissiveMap", "alphaMap"]) {
          m[k]?.dispose?.();
        }
        m.dispose?.();
      }
    });
  }

  function evictGlbLruIfNeeded(protectedKey = null) {
    while (glbCache.size >= MAX_GLB_LRU) {
      let victimKey = null;
      for (const k of glbCache.keys()) {
        if (k !== protectedKey && k !== S.activeGlbKey) {
          victimKey = k;
          break;
        }
      }
      if (!victimKey) break;
      const victimPromise = glbCache.get(victimKey);
      glbCache.delete(victimKey);
      Promise.resolve(victimPromise).then((entry) => disposeSceneResources(entry?.scene)).catch(() => {});
    }
  }

  function clearEmbeddedMats() {
    for (const m of embeddedMats) m.dispose();
    embeddedMats.clear();
    embeddedMatCache = new WeakMap();
    for (const p of glbCache.values()) {
      Promise.resolve(p).then((entry) => disposeSceneResources(entry?.scene)).catch(() => {});
    }
    glbCache.clear();
    S.activeGlbKey = null;
  }

  function ensureMaterials() {
    if (vehBodyMat && vehGlassMat) return;
    const envMap = viewer.getStudioEnv?.() || null;

    vehBodyMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.0,
      ior: 1.52,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMap,
      envMapIntensity: 1.38,
    });
    vehBodyMat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, vehUniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>
attribute float tint;
attribute vec2 rm;
attribute float lamp;
varying vec2 vRm;
varying float vTint;
varying float vLamp;
varying float vLampSide;
uniform vec3 uPaintA;
uniform vec3 uPaintB;`)
        .replace("#include <color_vertex>", `#include <color_vertex>
vRm = rm;
vTint = tint;
vLamp = lamp;
vLampSide = position.x;
#ifdef USE_COLOR
  vColor.rgb *= tint < 0.5 ? vec3(1.0) : tint < 1.5 ? uPaintA : uPaintB;
#endif`);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>
varying vec2 vRm;
varying float vTint;
varying float vLamp;
varying float vLampSide;
uniform float uLamps;
uniform float uPoliceBeacon;
uniform float uFinishRough;
uniform float uFinishMetal;`)
        .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>
#ifdef STANDARD
  float rOut = clamp(vRm.x, 0.14, 1.0);
  float mOut = clamp(vRm.y, 0.0, 1.0);
  if (vTint > 0.5 && vTint < 1.5 && uFinishRough >= 0.0) {
    rOut = clamp(uFinishRough, 0.14, 1.0);
    mOut = clamp(uFinishMetal, 0.0, 1.0);
  }
  roughnessFactor = rOut;
  metalnessFactor = mOut;
#endif`)
        .replace("#include <clearcoat_roughness_fragment>", `#include <clearcoat_roughness_fragment>
  clearcoatFactor *= smoothstep(0.60, 0.30, rOut);`)
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
if (vLamp > 0.5 && uLamps > 0.01) {
  vec3 kLc = vLamp < 1.5 ? vec3(3.0, 2.6, 1.8) * uLamps
    : vLamp < 2.5 ? vec3(2.2, 0.15, 0.10) * uLamps
    : vLamp < 3.5 ? vec3(2.4, 1.30, 0.12) * uLamps
    : (vLampSide < 0.0
      ? vec3(3.2, 0.12, 0.10) * max(0.0, uPoliceBeacon)
      : vec3(0.12, 0.45, 3.4) * max(0.0, -uPoliceBeacon));
  totalEmissiveRadiance += kLc;
}`);
    };
    vehBodyMat.customProgramCacheKey = () => "studio-veh-pbr-v3";

    vehGlassMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0x0d1520),
      transparent: true,
      opacity: 0.44,
      roughness: 0.025,
      metalness: 0.12,
      ior: 1.5,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMap,
      envMapIntensity: 1.9,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }

  function updateBadge(total) {
    const el = document.getElementById("nav-vehicles-count");
    if (!el) return;
    el.textContent = total > 0 ? String(total) : "-";
  }

  function setBadgeFromOverview(ov) {
    if (S.manifest) {
      updateBadge(S.manifest.total_vehicles ?? S.vehicles.length);
      return;
    }
    updateBadge(ov?.vehicles_manifest ? (ov.vehicles_total || 0) : 0);
  }

  async function loadVehicleGlbEntry(v) {
    const standaloneFile = v.file || null;
    const packFile = S.manifest?.packs?.[v.pack]?.file || null;
    const relFile = standaloneFile || packFile;
    if (!relFile) throw new Error(`Thiếu tệp GLB cho ${v.id} (gói ${v.pack || "?"})`);
    const isStandalone = !!standaloneFile;
    const byteHint = isStandalone ? (v.bytes || 0) : (S.manifest?.packs?.[v.pack]?.bytes || 0);
    const key = `${isStandalone ? "veh" : "pack"}:${relFile}|${byteHint}`;

    if (glbCache.has(key)) {
      const hit = glbCache.get(key);
      glbCache.delete(key);
      glbCache.set(key, hit);
      return { key, ...(await hit) };
    }

    evictGlbLruIfNeeded(key);
    const pending = (async () => {
      const res = await fetch(`../assets/game/vehicles/${relFile}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`Không tải được ${relFile} (HTTP ${res.status})`);
      let buf = await res.arrayBuffer();
      const u8 = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
      if (relFile.toLowerCase().endsWith(".gz") || (u8[0] === 0x1f && u8[1] === 0x8b)) {
        buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
      }
      const gltf = await new GLTFLoader().parseAsync(buf, "");
      gltf.scene.traverse((n) => {
        if (n.isMesh) prepVehGeo(n.geometry);
      });
      return { scene: gltf.scene, isStandalone, relFile };
    })().catch((err) => {
      glbCache.delete(key);
      throw err;
    });

    glbCache.set(key, pending);
    return { key, ...(await pending) };
  }

  async function loadManifest(force = false) {
    S.loadingManifest = true;
    S.manifestError = "";
    try {
      let ov = force ? await refreshOverview?.() : getOverview?.();
      if (ov && ov.vehicles_manifest === false) {
        S.manifest = null;
        S.vehicles = [];
        S.filtered = [];
        updateBadge(0);
        return null;
      }
      const [man, edits] = await Promise.all([getDoc("vehicles"), getDoc("vehicle-edits")]);
      S.edits = edits;
      S.manifest = man;
      await refSheetsStore.load({ ov, vehiclesManifest: man });
      const orderIdx = new Map((man.pack_order || []).map((p, i) => [p, i]));
      const list = Object.values(man.vehicles || {}).map((v) => ({
        ...v,
        _cat: categoryKey(v),
        _law: lawClassOf(v),
        _lawSub: lawSubOf(v),
      }));
      list.sort((a, b) => {
        const pa = orderIdx.get(a.pack) ?? 999;
        const pb = orderIdx.get(b.pack) ?? 999;
        if (pa !== pb) return pa - pb;
        return String(a.name || a.id).localeCompare(String(b.name || b.id), "vi");
      });
      S.vehicles = list;
      updateBadge(man.total_vehicles ?? list.length);
      return man;
    } catch (e) {
      S.manifest = null;
      S.vehicles = [];
      S.filtered = [];
      S.manifestError = e.message || "Không đọc được manifest.json";
      return null;
    } finally {
      S.loadingManifest = false;
    }
  }

  function resolveVehicleRefInfo(v) {
    const isDonorTarget = v.tier !== "ai_mv" && !v.ref_exact;
    return refSheetsStore.lookup("vehicle", [v.id], {
      studioUrl: v.has_6view ? `/dev-api/ref-sheet?domain=vehicle&id=${encodeURIComponent(v.id)}&source=studio` : "",
      targetUrl: (v.ref_sheet || v.tier === "ai_mv") ? `/dev-api/vehicle-ref?id=${encodeURIComponent(v.id)}` : "",
      realUrl: v.ref_sheet ? `/dev-api/vehicle-ref?id=${encodeURIComponent(v.id)}` : "",
      isDonorTarget,
      preferRealSecond: isDonorTarget,
    });
  }

  function primaryVehicleRefUrl(refInfo) {
    if (!refInfo) return "";
    return refInfo.studioUrl
      || (refInfo.preferRealSecond ? refInfo.realUrl : refInfo.targetUrl)
      || refInfo.targetUrl
      || refInfo.realUrl
      || "";
  }

  function clearSeatedChars() {
    for (const fig of S.seatedFigs) {
      try {
        fig.dispose();
      } catch {}
    }
    S.seatedFigs = [];
    S.seatedInfo = [];
  }

  function clearMarkers() {
    if (!S.markerGroup) return;
    while (S.markerGroup.children.length) {
      const ch = S.markerGroup.children.pop();
      S.markerGroup.remove(ch);
      ch.traverse?.((n) => {
        n.geometry?.dispose?.();
        for (const m of Array.isArray(n.material) ? n.material : [n.material]) {
          m?.map?.dispose?.();
          m?.dispose?.();
        }
      });
    }
    S.markerBindings = [];
  }

  function buildMarkers() {
    clearMarkers();
    if (!S.vehRoot || !S.markerGroup) return;
    S.vehRoot.updateMatrixWorld(true);
    const items = [];
    S.vehRoot.traverse((n) => {
      const ud = n.userData || {};
      if (ud.anchor) {
        const isSeat = String(ud.anchor).startsWith("seat");
        items.push({
          node: n,
          label: ud.anchor,
          color: isSeat ? "#f4ba17" : "#38bdf8",
          radius: isSeat ? 0.026 : 0.018,
        });
      } else if (ud.joint && ud.joint !== "wheel") {
        items.push({
          node: n,
          label: ud.joint === "door" || ud.joint === "trunk" || ud.joint === "special" ? n.name.replace(`${S.selectedId}_`, "") : ud.joint,
          color: "#ec4899",
          radius: 0.020,
        });
      } else if (ud.plate) {
        items.push({
          node: n,
          label: `plate_${ud.plate}`,
          color: "#22c55e",
          radius: 0.016,
        });
      }
    });

    for (const it of items) {
      const grp = new THREE.Group();
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(it.radius, 12, 8),
        new THREE.MeshBasicMaterial({ color: it.color, depthTest: true, transparent: true, opacity: 0.92 }),
      );
      sphere.renderOrder = 11;
      sphere.layers.set(1);
      const ax = new THREE.AxesHelper(0.11);
      ax.renderOrder = 11;
      ax.layers.set(1);
      const tag = makeTextTag(it.label, "#f8fafc", "rgba(15, 23, 42, 0.88)", it.color);
      tag.position.set(0, it.radius + 0.055, 0);
      grp.add(sphere, ax, tag);
      S.markerGroup.add(grp);
      S.markerBindings.push({ node: it.node, marker: grp });
    }
    syncMarkers();
  }

  function syncMarkers() {
    if (!S.markerGroup || !S.markerGroup.visible || !S.vehRoot) return;
    S.vehRoot.updateMatrixWorld(true);
    const wp = new THREE.Vector3();
    const wq = new THREE.Quaternion();
    for (const b of S.markerBindings) {
      b.node.getWorldPosition(wp);
      b.node.getWorldQuaternion(wq);
      b.marker.position.copy(wp);
      b.marker.quaternion.copy(wq);
    }
  }

  function extractRig(vehRoot, v) {
    const vid = v.id;
    const rig = {
      vid,
      category: v._cat,
      hasTint1: false,
      hasTint2: false,
      steer: null,
      steering: null,
      kickstand: null,
      crank: null,
      pedalL: null,
      pedalR: null,
      wheels: [],
      doors: [],
      trunks: [],
      specials: [],
      seats: {},
      wheelsSpinning: false,
      crankSpin: 0,
      steerTarget: 0,
      steerCurrent: 0,
      kickTarget: 0,
      kickCurrent: 0,
    };

    let steerNode = null;
    vehRoot.traverse((n) => {
      if (n.isMesh && n.geometry) {
        if (n.geometry.userData._hasTint1) rig.hasTint1 = true;
        if (n.geometry.userData._hasTint2) rig.hasTint2 = true;
      }
      const ud = n.userData || {};
      const shortName = n.name.startsWith(`${vid}_`) ? n.name.slice(vid.length + 1) : n.name;

      if (ud.joint === "steer") {
        steerNode = n;
        rig.steer = { node: n, restQ: n.quaternion.clone(), rake: ud.rake || 0 };
      } else if (ud.joint === "steering") {
        rig.steering = { node: n, restQ: n.quaternion.clone() };
      } else if (ud.joint === "kickstand") {
        let depQ = null;
        if (Array.isArray(ud.deployedQuat) && ud.deployedQuat.length === 4) {
          depQ = new THREE.Quaternion(ud.deployedQuat[0], ud.deployedQuat[1], ud.deployedQuat[2], ud.deployedQuat[3]).normalize();
        } else if (Array.isArray(ud.deployedRot) && ud.deployedRot.length === 3) {
          depQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(ud.deployedRot[0], ud.deployedRot[1], ud.deployedRot[2], "XYZ"));
        } else {
          depQ = new THREE.Quaternion().setFromAxisAngle(AXIS_Z, 0.72);
        }
        rig.kickstand = {
          node: n,
          restQ: n.quaternion.clone(),
          deployedQ: n.quaternion.clone().multiply(depQ),
          leanRz: typeof ud.leanRz === "number" ? ud.leanRz : -0.145,
        };
      } else if (ud.joint === "crank") {
        rig.crank = { node: n, r: ud.r || 0.165 };
      } else if (ud.joint === "pedal_L" || shortName === "pedal_L") {
        rig.pedalL = n;
      } else if (ud.joint === "pedal_R" || shortName === "pedal_R") {
        rig.pedalR = n;
      } else if (ud.joint === "door") {
        rig.doors.push({
          key: shortName,
          label: jointLabel(shortName, ud),
          node: n,
          restPos: n.position.clone(),
          restQ: n.quaternion.clone(),
          kind: ud.doorKind || "hinged",
          openAxis: ud.openAxis || "y",
          openAngle: typeof ud.openAngle === "number" ? ud.openAngle : 1.05,
          slideDir: Array.isArray(ud.slideDir) ? ud.slideDir : null,
          target: 0,
          current: 0,
        });
      } else if (ud.joint === "trunk") {
        rig.trunks.push({
          key: shortName,
          label: jointLabel(shortName, ud),
          node: n,
          restPos: n.position.clone(),
          restQ: n.quaternion.clone(),
          kind: ud.trunkKind || "decklid",
          openAxis: ud.openAxis || "x",
          openAngle: typeof ud.openAngle === "number" ? ud.openAngle : -1.05,
          target: 0,
          current: 0,
        });
      } else if (ud.joint === "special") {
        const ang = typeof ud.openAngle === "number" ? ud.openAngle : 0.65;
        const cont = shortName.includes("mixer_drum") || Math.abs(ang) >= 6.2;
        rig.specials.push({
          key: shortName,
          label: jointLabel(shortName, ud),
          node: n,
          restPos: n.position.clone(),
          restQ: n.quaternion.clone(),
          openAxis: ud.openAxis || "x",
          openAngle: ang,
          continuous: cont,
          target: 0,
          current: 0,
          spin: 0,
        });
      } else if (ud.anchor && String(ud.anchor).startsWith("seat")) {
        rig.seats[ud.anchor] = n;
      }
    });

    // Second pass for wheels so steerNode reference is known
    vehRoot.traverse((n) => {
      if (n.userData?.joint === "wheel") {
        n.rotation.order = "YXZ";
        rig.wheels.push({
          node: n,
          r: n.userData.r || 0.32,
          steer: !!n.userData.steer && n.parent !== steerNode,
          spin: 0,
        });
      }
    });

    // Fallback seat lookup by node name if extras.anchor omitted
    for (const sk of ["seat", "seat2", "seat3", "seat4"]) {
      if (!rig.seats[sk]) {
        const hit = vehRoot.getObjectByName(`${vid}_${sk}`);
        if (hit) rig.seats[sk] = hit;
      }
    }
    return rig;
  }

  function applyPaintColors(v) {
    const s2l = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const paints = paintsOf(v);
    const idx = Math.max(0, Math.min(paints.length - 1, S.activeColorIdx));
    const at = [1, 2, 3, 4, 5, 6].filter((i) => { const p = paintRow(v, i); return p && !p.off; })[idx];
    const paintA = { ...paints[idx], ...S.paintDraft?.[`paint_${at}`] };
    const hexA = paintA.hex;
    const hexB = S.activePaintB || paints[(idx + 1) % paints.length]?.hex || hexA;
    const [ar, ag, ab] = rgbFloats(hexA);
    const [br, bg, bb] = rgbFloats(hexB);
    const own = v.base?.paint_1?.hex || paints[0]?.hex || hexA; // (the colour in the body's own texture)
    const [r0, g0, b0] = rgbFloats(own);
    const fm = finishMeta(paintA.finish);
    vehUniforms.uPaintA.value.set(s2l(ar), s2l(ag), s2l(ab));
    vehUniforms.uPaintB.value.set(s2l(br), s2l(bg), s2l(bb));
    vehUniforms.uFinishRough.value = fm.rough;
    vehUniforms.uFinishMetal.value = fm.metal;
    vehUniforms.uEmbedPaintShift.value = hexA.toLowerCase() !== own.toLowerCase() ? 1.0 : 0.0;
    vehUniforms.uEmbedBaseColor.value.set(s2l(r0), s2l(g0), s2l(b0));
    vehUniforms.uEmbedTargetColor.value.set(s2l(ar), s2l(ag), s2l(ab));
  }

  function syncHeadlampUniform() {
    vehUniforms.uLamps.value = S.headlampOn ? 1.0 : 0.0;
    if (!S.headlampOn) vehUniforms.uPoliceBeacon.value = 0;
  }

  const _qTmp = new THREE.Quaternion();
  function onRenderTick(dt, animDt) {
    const rig = S.rig;
    if (!rig || !S.vehRoot) return;
    const alpha = 1 - Math.exp(-Math.max(0.001, dt) * 10.0);

    // Kickstand + vehicle Z lean
    if (rig.kickstand) {
      rig.kickCurrent += (rig.kickTarget - rig.kickCurrent) * alpha;
      rig.kickstand.node.quaternion.slerpQuaternions(rig.kickstand.restQ, rig.kickstand.deployedQ, rig.kickCurrent);
      S.vehRoot.rotation.z = rig.kickstand.leanRz * rig.kickCurrent;
    }

    // Steering & wheels & crank/pedals
    rig.steerCurrent += (rig.steerTarget - rig.steerCurrent) * alpha;
    if (rig.steer) {
      rig.steer.node.quaternion.copy(rig.steer.restQ).multiply(_qTmp.setFromAxisAngle(AXIS_Y, rig.steerCurrent));
    }
    if (rig.steering) {
      rig.steering.node.quaternion.copy(rig.steering.restQ).multiply(_qTmp.setFromAxisAngle(AXIS_Z, -rig.steerCurrent * 3.0));
    }

    const speed = rig.wheelsSpinning ? (rig.crank ? 2.6 : 4.5) : 0;
    for (const w of rig.wheels) {
      if (speed) w.spin = (w.spin + (speed * animDt) / Math.max(0.08, w.r)) % (Math.PI * 2);
      w.node.rotation.y = w.steer ? rig.steerCurrent : 0;
      w.node.rotation.x = w.spin;
    }
    if (rig.crank) {
      if (rig.wheelsSpinning) rig.crankSpin = (rig.crankSpin + (2.6 * animDt) / 0.62) % (Math.PI * 2);
      rig.crank.node.rotation.x = rig.crankSpin;
      if (rig.pedalL) rig.pedalL.rotation.x = -rig.crankSpin;
      if (rig.pedalR) rig.pedalR.rotation.x = -rig.crankSpin;
    }

    // Hinged / sliding doors, trunks, specialty equipment
    for (const list of [rig.doors, rig.trunks, rig.specials]) {
      for (const j of list) {
        if (j.continuous) {
          j.current += ((j.target > 0 ? 1 : 0) - j.current) * alpha;
          if (j.current > 0.002) {
            j.spin = (j.spin + animDt * 1.8 * j.current) % (Math.PI * 2);
          }
          j.node.quaternion.copy(j.restQ).multiply(_qTmp.setFromAxisAngle(jointAxisVec(j.openAxis), j.spin));
        } else {
          j.current += (j.target - j.current) * alpha;
          if (j.kind === "slide" && j.slideDir) {
            const [sx, sy, sz] = j.slideDir;
            const twoPhase = Math.abs(sx) > 0.01 && Math.abs(sz) > 0.05;
            const px = twoPhase ? Math.min(1, j.current * 3.5) : j.current;
            const pz = twoPhase ? Math.max(0, (j.current - 0.15) / 0.85) : j.current;
            j.node.position.set(j.restPos.x + sx * px, j.restPos.y + sy * j.current, j.restPos.z + sz * pz);
          } else {
            j.node.quaternion.copy(j.restQ).multiply(_qTmp.setFromAxisAngle(jointAxisVec(j.openAxis), j.openAngle * j.current));
          }
        }
      }
    }

    // Police beacon oscillation when lights ON
    if (S.headlampOn) {
      S.beaconTime += animDt;
      vehUniforms.uPoliceBeacon.value = Math.sin(S.beaconTime * 14.0) >= 0 ? 1 : -1;
    }

    // Update seated character mixers & living pedaling/steering layers
    const vehKindForLayer = rig.category === "bicycle" || rig.category === "ebike"
      ? "bicycle"
      : rig.category === "moto"
        ? "underbone"
        : "car";
    for (const item of S.seatedInfo) {
      const fig = item.fig;
      if (fig.layer) {
        fig.layer.st.pose = "seat";
        fig.layer.st.dt = animDt;
        fig.layer.st.living = {
          vehKind: vehKindForLayer,
          footDown: item.isDriver && !!rig.kickstand && rig.kickCurrent > 0.45,
          pedalPhase: item.isDriver && rig.crank && rig.wheelsSpinning ? rig.crankSpin : null,
          vehSteer: item.isDriver ? rig.steerCurrent : 0,
        };
      }
      fig.update(animDt);
    }

    if (S.showMarkers) syncMarkers();
  }

  async function applySeatedCharacters() {
    clearSeatedChars();
    const v = currentVehicle();
    if (!v || !S.rig || S.seatMode === "none") {
      renderSeatSummary();
      return;
    }

    const seatKeys = S.seatMode === "driver"
      ? (S.rig.seats.seat ? ["seat"] : Object.keys(S.rig.seats).slice(0, 1))
      : ["seat", "seat2", "seat3", "seat4"].filter((k) => !!S.rig.seats[k]);

    if (!seatKeys.length) {
      renderSeatSummary("Mẫu này chưa có neo ghế (_seat).");
      return;
    }

    const seq = S.selectSeq;
    S.loadingChars = true;
    renderSeatSummary("Đang tải nhân vật rigged (chars.js)…");
    try {
      const lb = await C.loadChars();
      if (!lb) throw new Error("Không tải được thư viện nhân vật (chars.json)");
      const availableIds = CHAR_ROSTER.filter((id) => lb.m?.characters?.[id]);
      const fallbackId = availableIds[0] || C.charIds()[0];
      if (!fallbackId) throw new Error("Danh sách nhân vật trống");

      const picks = seatKeys.map((sk, idx) => {
        if (sk === "seat") return lb.m?.characters?.[S.driverChar] ? S.driverChar : fallbackId;
        const pool = availableIds.filter((id) => id !== S.driverChar);
        const src = pool.length ? pool : availableIds;
        return src[(idx - 1) % src.length] || fallbackId;
      });
      await Promise.all([...new Set(picks)].map((id) => C.loadChar(id)));
      if (seq !== S.selectSeq || !S.active || S.seatMode === "none") return;

      const cRig = C.rig();
      for (let i = 0; i < seatKeys.length; i++) {
        const sk = seatKeys[i];
        const anchor = S.rig.seats[sk];
        const charId = picks[i];
        const rawClip = v.seats?.[sk] || (sk === "seat" ? "drive" : "passenger");
        const baseClip = rawClip === "pedal" ? "ride" : (C.hasClip(rawClip) ? rawClip : "sit");
        const fig = C.character(charId, {});
        if (!fig) continue;

        anchor.add(fig.object);
        fig.object.position.set(0, 0, 0);
        fig.object.quaternion.identity();
        fig.play(baseClip, 0);
        if (sk === "seat" && cRig) {
          fig.layer = npcLayer(fig, cRig);
        }
        fig.update(0);
        S.seatedFigs.push(fig);
        S.seatedInfo.push({
          seatKey: sk,
          charId,
          rawClip,
          baseClip,
          isDriver: sk === "seat",
          fig,
        });
      }
      viewer.refreshMaterials?.();
      renderSeatSummary();
    } catch (e) {
      renderSeatSummary(`Lỗi tải nhân vật: ${e.message}`);
    } finally {
      S.loadingChars = false;
    }
  }

  function renderSeatSummary(overrideText = "") {
    const el = document.getElementById("veh-seat-summary");
    if (!el) return;
    if (overrideText) {
      el.textContent = overrideText;
      return;
    }
    if (!S.seatedInfo.length) {
      const seatCount = Object.keys(S.rig?.seats || {}).length;
      el.textContent = seatCount ? `Sẵn sàng ${seatCount} vị trí neo ghế (${Object.keys(S.rig.seats).join(", ")}).` : "Không có neo ghế.";
      return;
    }
    el.textContent = S.seatedInfo
      .map((it) => `${it.seatKey}: ${it.charId} (${it.rawClip === "pedal" ? "ride + pedal IK" : it.baseClip})`)
      .join(" · ");
  }

  function setCameraPreset(preset) {
    if (!S.vehRoot) return;
    S.vehRoot.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(S.vehRoot);
    if (b.isEmpty()) return;
    const c = b.getCenter(new THREE.Vector3());
    const sz = b.getSize(new THREE.Vector3());
    const span = Math.max(sz.x, sz.y, sz.z, 0.45);

    let eye = new THREE.Vector3(c.x + span * 1.28, c.y + span * 0.60, c.z + span * 1.62);
    let target = c.clone();

    if (preset === "front") {
      eye.set(c.x, c.y + sz.y * 0.12, c.z + span * 2.05);
    } else if (preset === "rear") {
      eye.set(c.x, c.y + sz.y * 0.12, c.z - span * 2.05);
    } else if (preset === "left") {
      eye.set(c.x + span * 2.05, c.y + sz.y * 0.1, c.z);
    } else if (preset === "right") {
      eye.set(c.x - span * 2.05, c.y + sz.y * 0.1, c.z);
    } else if (preset === "top") {
      eye.set(c.x, c.y + span * 2.25, c.z + 0.01);
    } else if (preset === "under") {
      eye.set(c.x + span * 0.48, -span * 1.08, c.z + span * 0.68);
      target.set(c.x, Math.min(c.y, 0.35), c.z);
    } else if (preset === "interior") {
      const seatNode = S.rig?.seats?.seat;
      const steeringNode = S.rig?.steering?.node || S.rig?.steer?.node;
      if (seatNode && S.rig?.steering) {
        const sp = seatNode.getWorldPosition(new THREE.Vector3());
        const stp = steeringNode.getWorldPosition(new THREE.Vector3());
        const flOpen = S.rig.doors.some((d) => (d.key === "door_fl" || d.key === "door_f") && d.target > 0.4);
        const sideOff = flOpen ? 1.05 : 0.78;
        eye.set(sp.x + sideOff, sp.y + 0.74, sp.z - 0.28);
        target.set(stp.x * 0.25, stp.y - 0.04, stp.z + 0.08);
      } else if (seatNode && steeringNode) {
        const sp = seatNode.getWorldPosition(new THREE.Vector3());
        const stp = steeringNode.getWorldPosition(new THREE.Vector3());
        eye.set(sp.x + 0.56, sp.y + 0.68, sp.z - 0.34);
        target.set(0, stp.y + 0.06, stp.z * 0.55);
      } else {
        eye.set(c.x + sz.x * 0.55, c.y + sz.y * 0.38, c.z - sz.z * 0.15);
        target.set(c.x, c.y + sz.y * 0.25, c.z + sz.z * 0.2);
      }
    }

    viewer.setCameraPose(eye, target);
  }

  function currentVehicle() {
    return S.vehicles.find((v) => v.id === S.selectedId) || null;
  }

  function applyFilters() {
    const q = S.filters.q.trim().toLowerCase();
    const law = S.filters.lawClass;
    const cat = S.filters.category;
    const sec = S.filters.section;
    const br = S.filters.brand;
    const rev = S.filters.review;

    S.filtered = S.vehicles.filter((v) => {
      if (law && v._law !== law) return false;
      if (cat && v._cat !== cat) return false;
      if (sec && v.pdf_section !== sec) return false;
      if (br && v.brand !== br) return false;
      if (rev) {
        if (!markMatches(`veh=${v.id}`, rev)) return false;
      }
      if (q) {
        const hay = `${v.name || ""} ${v.brand || ""} ${v.id || ""} ${v._lawSub || ""} ${v.pdf_section || ""} ${v.pack || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return S.filtered;
  }

  function jointChipsHtml(v) {
    const tags = [];
    const jList = v.joints || [];
    const doors = jList.filter((j) => j.joint === "door").length;
    const trunks = jList.filter((j) => j.joint === "trunk").length;
    const specials = jList.filter((j) => j.joint === "special").length;
    if (doors) tags.push(`<span class="studio-veh-jtag" title="${doors} cửa mở được">${doors}C</span>`);
    if (trunks) tags.push(`<span class="studio-veh-jtag" title="Có cốp / cửa hậu">Cốp</span>`);
    if (v.kickstand) tags.push(`<span class="studio-veh-jtag" title="Chân chống">Chống</span>`);
    if (v.crank) tags.push(`<span class="studio-veh-jtag" title="Đạp pedal">Pedal</span>`);
    if (specials) tags.push(`<span class="studio-veh-jtag" title="Cơ cấu chuyên dụng">CK</span>`);
    if (v.glass) tags.push(`<span class="studio-veh-jtag" title="Kính trong suốt">Kính</span>`);
    return tags.join("");
  }

  function renderRailList() {
    const rows = applyFilters();
    const listEl = document.getElementById("veh-list");
    const countEl = document.getElementById("veh-count");
    const resetBtn = document.getElementById("veh-btn-reset");
    const statsEl = document.getElementById("veh-review-summary");
    if (!listEl) return;

    const hasFilter = !!(S.filters.q || S.filters.lawClass || S.filters.category || S.filters.section || S.filters.brand || S.filters.review);
    if (resetBtn) resetBtn.hidden = !hasFilter;
    if (countEl) countEl.textContent = `${rows.length} / ${S.vehicles.length} xe`;

    if (statsEl) {
      statsEl.textContent = markSummary(S.vehicles.map((v) => `veh=${v.id}`));
    }

    listEl.innerHTML = rows.length
      ? rows.map((v) => {
          const on = v.id === S.selectedId ? " on" : "";
          const dims = v.dims_m || [0, 0, 0];
          return `<div class="row studio-veh-row${on}" role="option" aria-selected="${on ? "true" : "false"}" data-vid="${esc(v.id)}">
            <div class="t">
              <b>${esc(v.name || v.id)}</b>
              <small>${esc(v.brand || "-")} · ${esc(v.id)}</small>
              <div class="studio-veh-row-meta">
                <span class="studio-mono">${Number(dims[0] || 0).toFixed(2)}×${Number(dims[1] || 0).toFixed(2)}×${Number(dims[2] || 0).toFixed(2)}m</span>
                <span class="studio-veh-jtags">${jointChipsHtml(v)}</span>
              </div>
            </div>
            ${markPill(`veh=${v.id}`)}
          </div>`;
        }).join("")
      : `<div class="cs-empty-state" data-size="sm" style="margin:var(--space-4)"><h3 class="cs-empty-state-title">Không có phương tiện khớp bộ lọc</h3></div>`;

    listEl.querySelectorAll("[data-vid]").forEach((row) => {
      row.onclick = () => selectVehicle(row.dataset.vid);
    });
  }

  function renderWorkspace() {
    const ws = document.getElementById("veh-workspace");
    if (!ws) return;
    const v = currentVehicle();
    if (!v) {
      ws.innerHTML = `<div class="cs-empty-state">
        <div class="cs-empty-state-icon">${ICONS.cube}</div>
        <h3 class="cs-empty-state-title">Chọn một phương tiện giao thông ở cột bên trái</h3>
        <p class="cs-empty-state-description">Kiểm tra phân loại Luật GT 2024, bảng màu sơn OEM, khớp động học, vị trí ngồi của nhân vật 3D và đối chiếu ảnh tham chiếu 6 góc.</p>
      </div>`;
      return;
    }

    const rig = S.rig;
    const dimsSpec = v.dims_m || [0, 0, 0];
    const actSize = v.actual_size || [0, 0, 0]; // [sx, sy, sz]
    const actLWH = [actSize[2] || 0, actSize[0] || 0, actSize[1] || 0];
    const minY = v.bbox_min ? v.bbox_min[1] : 0;
    const minYOk = Math.abs(minY) <= 0.015;
    const paints = paintsOf(v);
    const hasArticulation = !!(rig && (rig.kickstand || rig.steer || rig.steering || rig.wheels.length || rig.crank || rig.doors.length || rig.trunks.length || rig.specials.length));
    const hasOpenables = !!(rig && (rig.doors.length || rig.trunks.length || rig.specials.some((s) => !s.continuous)));
    const seatsCount = Object.keys(rig?.seats || {}).length;
    const refInfo = resolveVehicleRefInfo(v);
    const refUrl = primaryVehicleRefUrl(refInfo);
    const glbFileName = v.file || S.manifest?.packs?.[v.pack]?.file || "-";
    const glbFileBytes = v.bytes || S.manifest?.packs?.[v.pack]?.bytes || 0;

    ws.innerHTML = `
      <div class="studio-detail-stack">
        <div class="studio-detail-header">
          <div class="studio-form-stack" style="gap:var(--space-2)">
            <div class="studio-inline-row">
              <span class="cs-caption">${esc(v._lawSub || "-")}</span>
              <span class="cs-caption">·</span>
              <span class="cs-caption">${esc(v.pdf_section || "-")}</span>
              <span class="cs-caption">·</span>
              <span class="cs-caption studio-mono">${esc(v.id)}</span>
            </div>
            <div class="studio-inline-row">
              <h2 class="cs-h2">${esc(v.name || v.id)}</h2>
              <span class="cs-caption">${esc(v.brand || "")} ${v.country ? `(${esc(v.country)})` : ""} ${v.era ? `· ${esc(v.era)}` : ""}</span>
            </div>
            <div class="studio-inline-row" id="veh-header-badges">
              ${badge(LAW_LABELS[v._law] || v._law, { tone: LAW_TONE[v._law] || "blue" })}
              ${badge(CAT_LABELS[v._cat] || v._cat, { tone: CAT_TONE[v._cat] || "blue" })}
              ${tierBadgeHtml(v.tier)}
              ${v.pbr !== false ? badge("PBR", { tone: "success", icon: ICONS.check }) : badge("Non-PBR", { tone: "warning", icon: ICONS.warn })}
              ${refInfo.hasAny ? badge(refInfo.hasStudio ? "6 góc Studio" : "Có ảnh 6 góc", { tone: "info" }) : ""}
              ${badge(`${fmtInt(v.tris || 0)} tris · ${fmtInt(v.verts || 0)} verts`, { tone: "primary" })}
              ${badge(v.file ? `${v.file}` : `Gói: ${v.pack || "-"}`, { tone: "primary" })}
              ${v.glass ? badge("Kính trong suốt", { tone: "info" }) : ""}
              <span id="veh-status-badge">${markBadge(`veh=${v.id}`)}</span>
            </div>
          </div>
          <div class="studio-inline-row">
            <button type="button" class="cs-button" data-variant="secondary" data-size="sm" id="veh-btn-reload-manifest">Tải lại manifest</button>
            <div class="cs-button-group">
              <button type="button" class="cs-button" data-variant="secondary" data-size="sm" id="veh-btn-prev" title="Xe trước ([)">← Trước</button>
              <button type="button" class="cs-button" data-variant="secondary" data-size="sm" id="veh-btn-next" title="Xe kế tiếp (])">Sau →</button>
            </div>
          </div>
        </div>

        <div class="studio-veh-stage-grid studio-stage-wide" data-stage-mode="${esc(S.refViewMode)}">
          <div class="cs-card studio-viewport-card">
            <div class="studio-viewport-toolbar">
              <div class="studio-inline-row">
                ${renderRefToggleHtml(S.refViewMode)}
                <div class="cs-segmented-control" data-size="sm" role="group" aria-label="Góc camera">
                  ${[
                    ["3/4", "3/4"],
                    ["front", "Trước"],
                    ["rear", "Sau"],
                    ["left", "Trái"],
                    ["right", "Phải"],
                    ["top", "Trên"],
                    ["under", "Dưới"],
                    ["interior", "Nội thất"],
                  ].map(([k, lb]) => `<button type="button" class="cs-segmented-control-item" data-cam-preset="${k}"><span class="cs-segmented-control-label">${lb}</span></button>`).join("")}
                </div>
              </div>
              <div class="studio-inline-row">
                <div class="cs-segmented-control" data-size="sm" role="group" aria-label="Ánh sáng">
                  ${[["studio", "Studio"], ["day", "Ban ngày"], ["sunset", "Hoàng hôn"], ["night", "Ban đêm"]].map(([k, lb]) => `<button type="button" class="cs-segmented-control-item" data-veh-light="${k}" ${viewer.state.light === k ? "data-pressed" : ""}><span class="cs-segmented-control-label">${lb}</span></button>`).join("")}
                </div>
                <button type="button" class="cs-button" data-variant="${S.headlampOn ? "primary" : "quiet"}" data-size="sm" id="veh-btn-lamps">Đèn xe: ${S.headlampOn ? "Bật" : "Tắt"}</button>
                <button type="button" class="cs-button" data-variant="${viewer.state.showRuler ? "primary" : "quiet"}" data-size="sm" data-veh-vopt="showRuler">Thước 1.66 m</button>
                <button type="button" class="cs-button" data-variant="${viewer.state.showGrid ? "primary" : "quiet"}" data-size="sm" data-veh-vopt="showGrid">Lưới</button>
                <button type="button" class="cs-button" data-variant="${viewer.state.showBounds ? "primary" : "quiet"}" data-size="sm" data-veh-vopt="showBounds">Khung BBox</button>
                <button type="button" class="cs-button" data-variant="${viewer.state.wireframe ? "primary" : "quiet"}" data-size="sm" data-veh-vopt="wireframe">Wireframe</button>
                <button type="button" class="cs-button" data-variant="${viewer.state.autoRotate ? "primary" : "quiet"}" data-size="sm" data-veh-vopt="autoRotate">Tự xoay</button>
                <button type="button" class="cs-button" data-variant="${S.showMarkers ? "primary" : "quiet"}" data-size="sm" id="veh-btn-markers">Marker khớp &amp; ghế</button>
              </div>
            </div>

            <div class="studio-compare-stage" data-compare-view="${esc(S.refViewMode)}">
              <div class="studio-compare-3d">
                <div class="studio-viewport-overlay">
                  <span class="cs-badge" data-variant="soft" data-tone="primary" data-size="sm">
                    <span class="cs-badge-label">${S.loadingVehicle ? "Đang nạp mô hình 3D…" : S.vehicleError ? `Lỗi: ${esc(S.vehicleError)}` : "Kéo trái: xoay · Shift/Phải: dịch · Cuộn: phóng"}</span>
                  </span>
                </div>
                <div id="veh-v3-host"></div>
              </div>
              <div id="veh-ref-host" class="studio-compare-ref-host" ${S.refViewMode === "3d" ? "hidden" : ""}>${renderRefComparePaneHtml({
                viewMode: S.refViewMode,
                sourceMode: S.refSource,
                refInfo,
                title: `6 góc · ${v.name || v.id}`,
                subtitle: v.id,
              })}</div>
            </div>

            ${hasArticulation ? `
              <div class="studio-veh-controls">
                <div class="studio-veh-ctrl-group">
                  <div class="studio-section-head">
                    <span class="cs-caption" style="font-weight:700;text-transform:uppercase;letter-spacing:0.04em">Điều khiển khớp &amp; chuyển động</span>
                    ${hasOpenables ? `
                      <div class="studio-inline-row">
                        <button type="button" class="cs-button" data-variant="secondary" data-size="sm" id="veh-open-all">Mở tất cả</button>
                        <button type="button" class="cs-button" data-variant="ghost" data-size="sm" id="veh-close-all">Đóng tất cả</button>
                      </div>
                    ` : ""}
                  </div>
                  <div class="studio-veh-btn-grid">
                    ${rig.kickstand ? `<button type="button" class="cs-button" data-variant="${rig.kickTarget > 0.5 ? "primary" : "secondary"}" data-size="sm" id="veh-btn-kickstand">Chống chân chống</button>` : ""}
                    ${rig.wheels.length || rig.crank ? `<button type="button" class="cs-button" data-variant="${rig.wheelsSpinning ? "primary" : "secondary"}" data-size="sm" id="veh-btn-spin">${rig.crank ? "Quay bánh &amp; Đạp pedal" : "Quay bánh xe"}</button>` : ""}
                    ${rig.doors.map((d, i) => `<button type="button" class="cs-button" data-variant="${d.target > 0.5 ? "primary" : "secondary"}" data-size="sm" data-joint-door="${i}">${esc(d.label)}</button>`).join("")}
                    ${rig.trunks.map((t, i) => `<button type="button" class="cs-button" data-variant="${t.target > 0.5 ? "primary" : "secondary"}" data-size="sm" data-joint-trunk="${i}">${esc(t.label)}</button>`).join("")}
                    ${rig.specials.map((sp, i) => `<button type="button" class="cs-button" data-variant="${sp.target > 0.5 ? "primary" : "secondary"}" data-size="sm" data-joint-special="${i}">${esc(sp.label)}</button>`).join("")}
                  </div>
                  ${rig.steer || rig.steering || rig.wheels.some((w) => w.steer) ? `
                    <div class="studio-veh-slider-row">
                      <label class="cs-caption" for="veh-steer-slider">${rig.category === "bicycle" || rig.category === "ebike" || rig.category === "moto" ? "Bẻ lái (-35°..+35°)" : "Đánh lái bánh &amp; Vô-lăng (-35°..+35°)"}: <b class="studio-mono" id="veh-steer-val">0°</b></label>
                      <input type="range" id="veh-steer-slider" min="-35" max="35" step="1" value="${Math.round((rig.steerTarget * 180) / Math.PI)}">
                      <button type="button" class="cs-button" data-variant="ghost" data-size="sm" id="veh-steer-zero">Thẳng</button>
                    </div>
                  ` : ""}
                  ${rig.specials.filter((s) => !s.continuous).map((sp) => {
                    const idx = rig.specials.indexOf(sp);
                    return `<div class="studio-veh-slider-row">
                      <label class="cs-caption" for="veh-sp-${idx}">${esc(sp.label)}: <b class="studio-mono" id="veh-sp-val-${idx}">${Math.round(sp.target * 100)}%</b></label>
                      <input type="range" id="veh-sp-${idx}" data-special-slider="${idx}" min="0" max="100" step="1" value="${Math.round(sp.target * 100)}">
                    </div>`;
                  }).join("")}
                </div>
              </div>
            ` : ""}

            <div class="studio-anim-bar">
              <span class="cs-caption" style="font-weight:700">Ngồi thử vào ghế (${seatsCount}):</span>
              <div class="cs-segmented-control" data-size="sm" role="group" aria-label="Ngồi thử vào ghế">
                <button type="button" class="cs-segmented-control-item" data-seat-mode="none" ${S.seatMode === "none" ? "data-pressed" : ""}><span class="cs-segmented-control-label">Không</span></button>
                <button type="button" class="cs-segmented-control-item" data-seat-mode="driver" ${S.seatMode === "driver" ? "data-pressed" : ""} ${seatsCount ? "" : "disabled"}><span class="cs-segmented-control-label">Tài xế</span></button>
                <button type="button" class="cs-segmented-control-item" data-seat-mode="all" ${S.seatMode === "all" ? "data-pressed" : ""} ${seatsCount ? "" : "disabled"}><span class="cs-segmented-control-label">Đủ mọi ghế</span></button>
              </div>
              <select id="veh-driver-char" class="cs-input studio-select" data-size="sm" aria-label="Nhân vật tài xế" style="width:190px">
                ${CHAR_ROSTER.map((cid) => `<option value="${esc(cid)}" ${S.driverChar === cid ? "selected" : ""}>Tài xế: ${esc(cid)}</option>`).join("")}
              </select>
              <span class="cs-caption" id="veh-seat-summary"></span>
            </div>
          </div>

          <div class="studio-2d-col">
            <div class="cs-card studio-2d-card">
              <div class="cs-card-header"><h3 class="cs-card-title">Màu sơn chính hãng OEM</h3></div>
              <div class="studio-veh-swatches">
                ${paints.map((p, idx) => {
                  const fm = finishMeta(p.finish);
                  return `<button type="button" class="studio-veh-swatch${idx === S.activeColorIdx ? " on" : ""}" data-swatch-idx="${idx}" title="${esc(`${p.name} (${p.code}) · ${p.hex} · ${fm.label}`)}" aria-label="Màu ${esc(p.name)} ${esc(p.code)} ${esc(p.hex)}">
                    <span class="studio-veh-swatch-dot" style="background:${esc(p.hex)}"></span>
                    <span class="studio-veh-swatch-info">
                      <span class="studio-veh-swatch-name">${esc(p.name)}</span>
                      <span class="studio-veh-swatch-code">${esc(p.code)} · ${esc(p.hex)}</span>
                    </span>
                    <span class="studio-veh-finish" data-finish="${esc(p.finish)}">${esc(fm.label)}</span>
                  </button>`;
                }).join("")}
              </div>
              ${rig?.hasTint2 ? `
                <label class="cs-caption studio-inline-row" style="margin-top:var(--space-1)">
                  <span>Màu phụ (tint 2):</span>
                  <input type="color" id="veh-paint-b" value="${esc(S.activePaintB)}">
                </label>
              ` : ""}
            </div>

            <div class="cs-card studio-2d-card" id="veh-edit"></div>

            <div class="cs-card studio-2d-card studio-side-ref-card" id="veh-side-ref-card">
              <div class="cs-card-header">
                <h3 class="cs-card-title">Ảnh 6 góc tham chiếu</h3>
                ${refInfo.isDonorTarget ? badge("Mẫu phân khúc", { tone: "warning" }) : refInfo.hasTarget ? badge("Target riêng", { tone: "accent" }) : ""}
              </div>
              ${refUrl ? `
                <button type="button" class="studio-veh-ref-thumb" id="veh-btn-open-ref" title="Nhấn để phóng to ảnh 6 góc">
                  <img src="${esc(refUrl)}" alt="Ảnh tham chiếu 6 góc ${esc(v.name || v.id)}" loading="lazy">
                </button>
                <div class="studio-inline-row">
                  <button type="button" class="cs-button" data-variant="secondary" data-size="sm" id="veh-btn-split-ref">Chia đôi 3D ↔ 6 góc</button>
                </div>
                ${refInfo.isDonorTarget ? `<p class="cs-caption">${refInfo.preferRealSecond ? "Ưu tiên ảnh Wikimedia khi đối chiếu (6 góc mẫu dùng chung phân khúc)." : "6 góc mẫu tham khảo phân khúc (chưa có sheet riêng)."}</p>` : ""}
              ` : `<p class="cs-caption">Mẫu này dùng chung khung hình hoặc chưa gán ảnh tham chiếu riêng.</p>`}
            </div>

            <div class="cs-card studio-2d-card" id="veh-review"></div>
          </div>
        </div>

        <div class="cs-card">
          <div class="cs-card-header">
            <h3 class="cs-card-title">Thông số kỹ thuật &amp; Khớp GLB</h3>
          </div>
          <div class="cs-table-scroll">
            <table class="cs-table">
              <tbody class="cs-table-body">
                <tr class="cs-table-row"><th class="cs-table-head">Luật GTĐB 2024</th><td class="cs-table-cell">${esc(LAW_LABELS[v._law] || v._law)} (${esc(v._lawSub || "-")})</td><th class="cs-table-head">Phân loại danh mục</th><td class="cs-table-cell">${esc(CAT_LABELS[v._cat] || v._cat)} · ${esc(v.pdf_section || "-")}</td></tr>
                <tr class="cs-table-row"><th class="cs-table-head">Kích thước Spec (D × R × C)</th><td class="cs-table-cell studio-mono">${dimsSpec.map((x) => Number(x).toFixed(3)).join(" × ")} m</td><th class="cs-table-head">Đo từ GLB (D × R × C)</th><td class="cs-table-cell studio-mono">${actLWH.map((x) => Number(x).toFixed(3)).join(" × ")} m</td></tr>
                <tr class="cs-table-row"><th class="cs-table-head">Chiều dài cơ sở</th><td class="cs-table-cell studio-mono">${Number(v.wheelbase || 0).toFixed(3)} m</td><th class="cs-table-head">Đáy minY (chạm đất)</th><td class="cs-table-cell studio-mono">${minYOk ? badge(`${minY.toFixed(4)} m`, { tone: "success" }) : badge(`${minY.toFixed(4)} m`, { tone: "warning" })}</td></tr>
                <tr class="cs-table-row"><th class="cs-table-head">Bánh xe (${(v.wheels || []).length})</th><td class="cs-table-cell studio-mono">${(v.wheels || []).map((w) => `${w.node}(r=${w.r}${w.steer ? ",lái" : ""})`).join(", ") || "-"}</td><th class="cs-table-head">Biển số</th><td class="cs-table-cell studio-mono">${Object.keys(v.plates || {}).join(", ") || "-"}</td></tr>
                <tr class="cs-table-row"><th class="cs-table-head">Neo ghế</th><td class="cs-table-cell studio-mono">${Object.entries(v.seats || {}).map(([k, cl]) => `${k}:${cl}`).join(", ") || "-"}</td><th class="cs-table-head">Khớp GLB</th><td class="cs-table-cell studio-mono">${(v.joints || []).map((j) => j.name).join(", ") || "-"}</td></tr>
                <tr class="cs-table-row"><th class="cs-table-head">Tệp GLB (${v.file ? "Độc lập" : "Gói"})</th><td class="cs-table-cell studio-mono">${esc(glbFileName)} (${glbFileBytes ? fmtBytes(glbFileBytes) : "-"})</td><th class="cs-table-head">Tier &amp; LRU Cache</th><td class="cs-table-cell studio-mono">${esc(v.tier || "hard_surface")} · cache ${glbCache.size}/${MAX_GLB_LRU}</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    const v3Host = document.getElementById("veh-v3-host");
    if (v3Host) viewer.mount(v3Host);

    wireWorkspaceEvents(v, refInfo);
    renderSeatSummary();
  }

  function wireWorkspaceEvents(v, refInfo) {
    const ws = document.getElementById("veh-workspace");
    if (!ws) return;

    const mountVehRefControls = () => {
      const refHost = document.getElementById("veh-ref-host");
      if (!refHost) return;
      wireRefCompareControls(ws, {
        getState: () => S,
        title: `Ảnh tham chiếu 6 góc · ${v.name || v.id}`,
        subtitle: v.id,
        onRerenderPane: async (mode) => {
          if (mode !== "3d" && !refSheetsStore.loaded && !refSheetsStore.missing) {
            await refSheetsStore.load({ ov: getOverview?.(), vehiclesManifest: S.manifest, force: true });
          }
          const latestRef = resolveVehicleRefInfo(v);
          refHost.hidden = mode === "3d";
          refHost.innerHTML = renderRefComparePaneHtml({
            viewMode: S.refViewMode,
            sourceMode: S.refSource,
            refInfo: latestRef,
            title: `6 góc · ${v.name || v.id}`,
            subtitle: v.id,
          });
          mountVehRefControls();
        },
      });
    };
    mountVehRefControls();

    const btnPrev = document.getElementById("veh-btn-prev");
    const btnNext = document.getElementById("veh-btn-next");
    if (btnPrev) btnPrev.onclick = () => step(-1);
    if (btnNext) btnNext.onclick = () => step(1);

    const btnReload = document.getElementById("veh-btn-reload-manifest");
    if (btnReload) btnReload.onclick = () => reloadAll();

    ws.querySelectorAll("[data-cam-preset]").forEach((b) => {
      b.onclick = () => {
        ws.querySelectorAll("[data-cam-preset]").forEach((x) => {
          if (x === b) x.setAttribute("data-pressed", "");
          else x.removeAttribute("data-pressed");
        });
        setCameraPreset(b.dataset.camPreset);
      };
    });

    ws.querySelectorAll("[data-veh-light]").forEach((b) => {
      b.onclick = () => {
        const mode = b.dataset.vehLight;
        viewer.setOption("light", mode);
        S.headlampOn = mode === "sunset" || mode === "night";
        syncHeadlampUniform();
        const lampBtn = document.getElementById("veh-btn-lamps");
        if (lampBtn) {
          lampBtn.dataset.variant = S.headlampOn ? "primary" : "quiet";
          lampBtn.textContent = `Đèn xe: ${S.headlampOn ? "Bật" : "Tắt"}`;
        }
        ws.querySelectorAll("[data-veh-light]").forEach((x) => {
          if (x.dataset.vehLight === mode) x.setAttribute("data-pressed", "");
          else x.removeAttribute("data-pressed");
        });
      };
    });

    const lampBtn = document.getElementById("veh-btn-lamps");
    if (lampBtn) {
      lampBtn.onclick = () => {
        S.headlampOn = !S.headlampOn;
        syncHeadlampUniform();
        lampBtn.dataset.variant = S.headlampOn ? "primary" : "quiet";
        lampBtn.textContent = `Đèn xe: ${S.headlampOn ? "Bật" : "Tắt"}`;
      };
    }

    ws.querySelectorAll("[data-veh-vopt]").forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.vehVopt;
        const next = !viewer.state[k];
        viewer.setOption(k, next);
        b.dataset.variant = next ? "primary" : "quiet";
      };
    });

    const markerBtn = document.getElementById("veh-btn-markers");
    if (markerBtn) {
      markerBtn.onclick = () => {
        S.showMarkers = !S.showMarkers;
        markerBtn.dataset.variant = S.showMarkers ? "primary" : "quiet";
        if (S.markerGroup) {
          S.markerGroup.visible = S.showMarkers;
          if (S.showMarkers && !S.markerBindings.length) buildMarkers();
          if (S.showMarkers) syncMarkers();
        }
      };
    }

    // Articulation buttons
    const rig = S.rig;
    const kickBtn = document.getElementById("veh-btn-kickstand");
    if (kickBtn && rig?.kickstand) {
      kickBtn.onclick = () => {
        rig.kickTarget = rig.kickTarget > 0.5 ? 0 : 1;
        kickBtn.dataset.variant = rig.kickTarget > 0.5 ? "primary" : "secondary";
      };
    }

    const spinBtn = document.getElementById("veh-btn-spin");
    if (spinBtn && rig) {
      spinBtn.onclick = () => {
        rig.wheelsSpinning = !rig.wheelsSpinning;
        spinBtn.dataset.variant = rig.wheelsSpinning ? "primary" : "secondary";
      };
    }

    const steerSlider = document.getElementById("veh-steer-slider");
    const steerVal = document.getElementById("veh-steer-val");
    const steerZero = document.getElementById("veh-steer-zero");
    if (steerSlider && rig) {
      const syncSteerUi = (deg) => {
        rig.steerTarget = (deg * Math.PI) / 180;
        if (steerVal) steerVal.textContent = `${deg}°`;
      };
      steerSlider.oninput = () => syncSteerUi(Number(steerSlider.value) || 0);
      if (steerZero) {
        steerZero.onclick = () => {
          steerSlider.value = "0";
          syncSteerUi(0);
        };
      }
    }

    ws.querySelectorAll("[data-joint-door]").forEach((b) => {
      b.onclick = () => {
        const d = rig?.doors?.[+b.dataset.jointDoor];
        if (!d) return;
        d.target = d.target > 0.5 ? 0 : 1;
        b.dataset.variant = d.target > 0.5 ? "primary" : "secondary";
      };
    });

    ws.querySelectorAll("[data-joint-trunk]").forEach((b) => {
      b.onclick = () => {
        const t = rig?.trunks?.[+b.dataset.jointTrunk];
        if (!t) return;
        t.target = t.target > 0.5 ? 0 : 1;
        b.dataset.variant = t.target > 0.5 ? "primary" : "secondary";
      };
    });

    ws.querySelectorAll("[data-joint-special]").forEach((b) => {
      b.onclick = () => {
        const idx = +b.dataset.jointSpecial;
        const sp = rig?.specials?.[idx];
        if (!sp) return;
        sp.target = sp.target > 0.5 ? 0 : 1;
        b.dataset.variant = sp.target > 0.5 ? "primary" : "secondary";
        const sl = document.getElementById(`veh-sp-${idx}`);
        const lb = document.getElementById(`veh-sp-val-${idx}`);
        if (sl) sl.value = String(Math.round(sp.target * 100));
        if (lb) lb.textContent = `${Math.round(sp.target * 100)}%`;
      };
    });

    ws.querySelectorAll("[data-special-slider]").forEach((sl) => {
      sl.oninput = () => {
        const idx = +sl.dataset.specialSlider;
        const sp = rig?.specials?.[idx];
        if (!sp) return;
        sp.target = Math.max(0, Math.min(1, Number(sl.value) / 100));
        const lb = document.getElementById(`veh-sp-val-${idx}`);
        if (lb) lb.textContent = `${Math.round(sp.target * 100)}%`;
        const bt = ws.querySelector(`[data-joint-special="${idx}"]`);
        if (bt) bt.dataset.variant = sp.target > 0.5 ? "primary" : "secondary";
      };
    });

    const setAllOpen = (val) => {
      if (!rig) return;
      rig.doors.forEach((d, i) => {
        d.target = val;
        const b = ws.querySelector(`[data-joint-door="${i}"]`);
        if (b) b.dataset.variant = val > 0.5 ? "primary" : "secondary";
      });
      rig.trunks.forEach((t, i) => {
        t.target = val;
        const b = ws.querySelector(`[data-joint-trunk="${i}"]`);
        if (b) b.dataset.variant = val > 0.5 ? "primary" : "secondary";
      });
      rig.specials.forEach((s, i) => {
        if (s.continuous) return;
        s.target = val;
        const b = ws.querySelector(`[data-joint-special="${i}"]`);
        if (b) b.dataset.variant = val > 0.5 ? "primary" : "secondary";
        const sl = document.getElementById(`veh-sp-${i}`);
        const lb = document.getElementById(`veh-sp-val-${i}`);
        if (sl) sl.value = String(Math.round(val * 100));
        if (lb) lb.textContent = `${Math.round(val * 100)}%`;
      });
    };
    const openAllBtn = document.getElementById("veh-open-all");
    const closeAllBtn = document.getElementById("veh-close-all");
    if (openAllBtn) openAllBtn.onclick = () => setAllOpen(1);
    if (closeAllBtn) closeAllBtn.onclick = () => setAllOpen(0);

    // Seated chars
    ws.querySelectorAll("[data-seat-mode]").forEach((b) => {
      b.onclick = () => {
        S.seatMode = b.dataset.seatMode;
        ws.querySelectorAll("[data-seat-mode]").forEach((x) => {
          if (x === b) x.setAttribute("data-pressed", "");
          else x.removeAttribute("data-pressed");
        });
        applySeatedCharacters();
      };
    });
    const drvSel = document.getElementById("veh-driver-char");
    if (drvSel) {
      drvSel.onchange = () => {
        S.driverChar = drvSel.value;
        if (S.seatMode !== "none") applySeatedCharacters();
      };
    }

    // Paint swatches
    ws.querySelectorAll("[data-swatch-idx]").forEach((b) => {
      b.onclick = () => {
        S.activeColorIdx = +b.dataset.swatchIdx;
        ws.querySelectorAll("[data-swatch-idx]").forEach((x) => x.classList.toggle("on", x === b));
        applyPaintColors(v);
      };
    });
    const paintBEl = document.getElementById("veh-paint-b");
    if (paintBEl) {
      paintBEl.oninput = () => {
        S.activePaintB = paintBEl.value;
        applyPaintColors(v);
      };
    }

    // Ref sheet zoom modal & split jump
    const refUrl = primaryVehicleRefUrl(refInfo);
    const refBtn = document.getElementById("veh-btn-open-ref");
    if (refBtn && refUrl) {
      refBtn.onclick = () => openRefZoomModal({
        title: `Ảnh tham chiếu 6 góc · ${v.name || v.id}`,
        subtitle: v.id,
        url: refUrl,
      });
    }
    const splitBtn = document.getElementById("veh-btn-split-ref");
    if (splitBtn) {
      splitBtn.onclick = () => {
        ws.querySelector('[data-ref-view="split"]')?.click();
      };
    }

    reviewCard(document.getElementById("veh-review"), `veh=${v.id}`, () => {
      const el = document.getElementById("veh-status-badge");
      if (el) el.innerHTML = markBadge(`veh=${v.id}`);
      renderRailList();
    });
    mountEditPanel(v);
  }

  // --- hand edits (web/assets/game/vehicles/edits.json) ----------------------------------------------------------------
  const SIZES = { long: [0.52, 0.11], short: [0.33, 0.165], moto: [0.19, 0.14] };
  const FIT_WHERE = "Hiện khi vào nhập vai 3D. Bản đồ 2D và 2.5D vẽ xe bằng hình chung của từng loại nên không đổi.";
  /** A part's value as the manifest has it (fit.py `measured`). */
  function current(v, part, f) {
    const paint = /^paint_(\d)$/.exec(part);
    if (paint) return paintRow(v, +paint[1])?.[f];
    if (/^plate_/.test(part)) {
      const p = v.plates?.[part];
      return p && { x: p.pos[0], y: p.pos[1], tilt: Math.round(-p.rot[0] * 1800 / Math.PI) / 10, size: Object.keys(SIZES).find((k) => Math.abs(SIZES[k][0] - p.size[0]) < 0.01) }[f];
    }
    const i = (part === "head" || part === "tail" ? ["x", "y", "", "w", "h"] : ["x", "y", "z"]).indexOf(f);
    return i < 0 ? v[part]?.[f] : (part === "head" || part === "tail" ? v.lamps?.[part] : v.anchors?.[part])?.[i];
  }
  /** Paint choice i (1..6) of a vehicle as it is now: the list in the manifest leaves out the ones taken away. */
  function paintRow(v, i) {
    let k = 0;
    const edit = v.edit || {}, base = v.base || {}, off = (j) => edit[`paint_${j}`]?.off;
    const offs = [1, 2, 3, 4, 5, 6].filter(off).length, added = [1, 2, 3, 4, 5, 6].filter((j) => edit[`paint_${j}`] && !base[`paint_${j}`] && !off(j)).length;
    const own = v.paints.length + offs - added; // (how many catalog.py gives)
    for (let j = 1; j <= 6; j++) {
      const is = off(j) ? base[`paint_${j}`] : j <= own || edit[`paint_${j}`] ? v.paints[k++] : null;
      if (j === i) return is && { ...is, off: off(j) };
    }
    return null;
  }
  /** The value of a part with the edits `own` over those of its kind, over what fit.py measured. */
  function effective(v, part, f, own, kind) {
    const mine = own[part]?.[f] ?? kind[part]?.[f], d = kind[part]?.[`d${f}`];
    if (mine !== undefined) return mine;
    const was = v.base?.[part]?.[f] ?? (v.edit?.[part]?.[f] !== undefined ? undefined : current(v, part, f));
    return d === undefined || was === undefined ? was : was + d;
  }
  const kindEdit = (v) => S.edits.kinds?.[v.chassis] || {};
  const ownEdit = (v) => S.edits.vehicles?.[v.id] || {};

  function mountEditPanel(v) {
    const el = document.getElementById("veh-edit");
    if (!el || !S.rig || !S.edits) return;
    const cls = resolveCatalogClass(v.id, v), kin = S.vehicles.filter((x) => x.chassis === v.chassis);
    const on = [...Object.keys(v.plates || {}), ...(Object.keys(v.plates || {}).length ? ["number", "head", "tail"] : []),
      ...["seat", "seat2", "seat3", "seat4", "grip_l", "grip_r", "foot_l", "foot_r"].filter((k) => v.anchors?.[k]),
      ...(cls === "sedan" || cls === "suv" ? ["taxi", "bar"] : cls === "underbone" || cls === "scooter" ? ["box", "bar"] : [])];
    const paints = [1, 2, 3, 4, 5, 6].map((i) => `paint_${i}`).filter((p) => paintRow(v, +p.slice(6)));
    const PAINT = "Màu xem ở đây là phỏng chừng. Danh sách màu để chọn khi xem mẫu này. Trong trò chơi thân xe vẫn mang màu có sẵn trên ảnh vỏ xe.";
    S.panel = editPanel(el, {
      doc: S.edits, title: v.name, open: [...S.editOpen],
      where: { ...Object.fromEntries(on.map((k) => [k, FIT_WHERE])), ...Object.fromEntries(["paint_1", "paint_2", "paint_3", "paint_4", "paint_5", "paint_6"].map((k) => [k, PAINT])),
        taxi: `${FIT_WHERE} Chỉ có khi xe chạy taxi.`, box: `${FIT_WHERE} Chỉ có khi xe đi giao hàng.`, bar: `${FIT_WHERE} Chỉ có khi công an dùng xe.` },
      scopes: [
        { section: "vehicles", id: v.id, label: "Chỉ xe này", parts: [...on, ...paints], slow: "Đang lưu và đặt lại lên thân xe…",
          add: paints.length < 6 && { label: "Thêm màu sơn", at: (l) => l.length, make: (draft) => {
            const p = [1, 2, 3, 4, 5, 6].map((i) => `paint_${i}`).find((k) => !paintRow(v, +k.slice(6)) && !draft[k]);
            if (p) draft[p] = { hex: "#888888", name: "Màu mới", finish: "solid" };
            return p;
          } } },
        { section: "kinds", id: v.chassis, label: `Mọi xe cùng loại (${kin.length})`, parts: on, slow: `Đang đặt lại trên ${kin.length} xe, ${kin.length > 20 ? "có thể mất đến 1 phút" : "vài giây"}, đừng đóng trang…`,
          note: `Chỉnh chung cho ${kin.length} xe cùng khung với xe này. Vị trí chung là độ dịch so với chỗ máy đo trên từng xe; xe nào có giá trị riêng thì giữ giá trị riêng.` },
      ],
      value: (part, f, sc) => (sc.section === "kinds" ? undefined : effective(v, part, f, ownEdit(v), kindEdit(v))),
      base: (part, f, sc) => (sc.section === "kinds" ? (/^d[xyz]$/.test(f) ? 0 : undefined) : effective(v, part, f, {}, kindEdit(v))),
      onDraft: (draft, sc) => previewEdit(v, sc.section === "kinds" ? ownEdit(v) : draft, sc.section === "kinds" ? draft : kindEdit(v)),
      onOpen: (l) => { S.editOpen = new Set(l); previewEdit(v, S.shown?.own || ownEdit(v), S.shown?.kind || kindEdit(v)); },
      onSaved: async (res) => {
        const bad = res.faults?.[v.id] || [];
        await loadManifest();
        renderRailList();
        await selectVehicle(v.id, { updateHash: false, keepView: true });
        const others = Object.keys(res.faults || {}).filter((k) => k !== v.id), say = document.querySelector("#veh-edit .studio-status");
        const words = [...bad.map((x) => x.replace(/^(\w+):/, (m, k) => `${S.edits.names[k] || k}:`)), ...(others.length ? [`${others.length} xe khác cùng loại cần xem lại: ${others.slice(0, 6).join(", ")}`] : [])];
        if (say) { say.textContent = words.length ? `Đã lưu. Máy đo thấy: ${words.join("; ")}` : "Đã lưu, máy đo không thấy lỗi."; say.className = `studio-status ${words.length ? "err" : "ok"}`; }
      },
    });
  }

  const _ray = new THREE.Raycaster();
  /** The body's outermost point at (x, y), seen from the front (side 1) or the rear (-1), in the vehicle's frame. */
  function bodyAt(x, y, side) {
    S.vehRoot.updateMatrixWorld(true);
    const at = S.vehRoot.localToWorld(new THREE.Vector3(x, y, side * 12)), to = S.vehRoot.localToWorld(new THREE.Vector3(x, y, 0)).sub(at).normalize();
    _ray.set(at, to);
    const hit = _ray.intersectObjects(S.bodyMeshes, false)[0];
    return hit ? S.vehRoot.worldToLocal(hit.point).z : null;
  }
  /** What the edits look like on the model before they are saved (fit.py finds the exact depth when they are). */
  function previewEdit(v, own, kind) {
    if (!S.vehRoot || !S.rig) return;
    S.shown = { own, kind };
    const val = (part, f) => effective(v, part, f, own, kind), cls = resolveCatalogClass(v.id, v), plates = {};
    for (const [part, p] of Object.entries(v.plates || {})) {
      const side = part === "plate_F" ? 1 : -1, x = val(part, "x"), y = val(part, "y"), tilt = val(part, "tilt"), size = SIZES[val(part, "size")] || p.size;
      const moved = Math.abs(x - p.pos[0]) > 1e-4 || Math.abs(y - p.pos[1]) > 1e-4;
      const z = moved ? bodyAt(x, y, side) : null;
      plates[part] = { ...p, size, rot: [Math.abs(tilt - current(v, part, "tilt")) < 0.06 ? p.rot[0] : (-tilt * Math.PI) / 180, p.rot[1], p.rot[2]], pos: [x, y, z === null ? p.pos[2] : z + side * 0.012], ...(moved ? { arm: undefined, back: 0 } : {}) };
    }
    const spec = makePlateSpec({ stateAbbr: "HCM", kind: cls, id: v.id, seed: 7 });
    if (spec && Object.keys(plates).length) attachVehiclePlates(S.vehRoot, cls, spec, { fit: plates, scheme: val("number", "scheme") });

    for (const [sk, node] of Object.entries(S.rig.seats)) {
      if (!v.anchors?.[sk]) continue;
      S.vehRoot.updateMatrixWorld(true);
      node.position.copy(node.parent.worldToLocal(S.vehRoot.localToWorld(new THREE.Vector3(...["x", "y", "z"].map((f) => val(sk, f))))));
    }
    const extra = ["taxi", "bar", "box"].find((k) => S.editOpen.has(k)), extras = Object.fromEntries(["taxi", "bar", "box"].map((k) => [k, { ...kind[k], ...own[k] }]));
    C.attachVehicleVariant(S.vehRoot, v.id, extra ? { taxi: "taxi", box: "delivery", bar: cls === "sedan" || cls === "suv" ? "police" : "police_moto" }[extra] : null, { baseClass: cls === "bus" ? "" : cls, catalog: true, extras });

    S.editGroup?.removeFromParent();
    S.editGroup = new THREE.Group();
    const mark = (geo, x, y, z) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: "#f4ba17", transparent: true, opacity: 0.75, depthTest: false }));
      m.position.set(x, y, z); m.renderOrder = 11; m.layers.set(1); S.editGroup.add(m);
    };
    for (const part of S.editOpen) {
      if (part === "head" || part === "tail") {
        const [x, y, w, h] = ["x", "y", "w", "h"].map((f) => val(part, f)), side = part === "head" ? 1 : -1;
        if ([x, y].some((n) => n === undefined)) continue;
        for (const sx of x > 0.01 ? [1, -1] : [1]) mark(new THREE.PlaneGeometry(w || 0.1, h || 0.08), sx * x, y, (bodyAt(sx * x, y, side) ?? side) + side * 0.01);
      } else if (v.anchors?.[part]) mark(new THREE.SphereGeometry(0.025, 12, 8), ...["x", "y", "z"].map((f) => val(part, f)));
    }
    S.vehRoot.add(S.editGroup);
    S.paintDraft = own;
    applyPaintColors(v);
  }

  async function selectVehicle(vid, { updateHash = true, keepView = false } = {}) {
    const v = S.vehicles.find((x) => x.id === vid);
    if (!v) return;
    const seq = ++S.selectSeq;
    S.selectedId = vid;
    S.shown = S.paintDraft = null;
    if (!keepView) S.activeColorIdx = 0;
    const paints = paintsOf(v);
    S.activePaintB = paints.length > 1 ? paints[1].hex : (paints[0]?.hex || "#263242");
    S.loadingVehicle = true;
    S.vehicleError = "";
    clearSeatedChars();

    if (updateHash) {
      const wantHash = `#veh=${encodeURIComponent(vid)}`;
      if (location.hash !== wantHash) history.replaceState(null, "", `${location.pathname}${location.search}${wantHash}`);
    }

    const scroll = keepView && document.getElementById("veh-workspace")?.scrollTop;
    renderRailList();
    const selRow = document.querySelector(`#veh-list [data-vid="${CSS.escape(vid)}"]`);
    selRow?.scrollIntoView?.({ block: "nearest" });
    renderWorkspace();

    try {
      ensureMaterials();
      const { key, scene: loadedScene, isStandalone } = await loadVehicleGlbEntry(v);
      if (seq !== S.selectSeq || !S.active) return;
      S.activeGlbKey = key;

      let srcNode = loadedScene.getObjectByName(vid);
      if (!srcNode && isStandalone) {
        srcNode = loadedScene.children.length === 1 ? loadedScene.children[0] : loadedScene;
      }
      if (!srcNode) throw new Error(`Không thấy nút '${vid}' trong ${v.file || v.pack}`);

      const vehRoot = srcNode.clone(true);
      vehRoot.position.set(0, 0, 0);
      vehRoot.rotation.set(0, 0, 0);
      const envMap = viewer.getStudioEnv?.() || null;
      vehRoot.traverse((n) => {
        if (!n.isMesh) return;
        const isGlass = /_glass$/i.test(n.name) || n.userData?.part === "glass" || /_glass$/i.test(n.userData?.part || "");
        const origMat = n.material;
        if (isGlass) {
          n.material = vehGlassMat;
        } else if (hasEmbeddedPbr(origMat)) {
          n.material = upgradeEmbeddedMat(origMat, n.name, !!n.geometry?.attributes?.color, envMap);
        } else {
          n.material = vehBodyMat;
        }
        n.castShadow = !isGlass;
        n.receiveShadow = !isGlass;
        if (isGlass) n.renderOrder = 2;
      });

      const stageGroup = new THREE.Group();
      const markerGroup = new THREE.Group();
      markerGroup.layers.set(1);
      markerGroup.visible = S.showMarkers;
      stageGroup.add(vehRoot, markerGroup);

      S.vehRoot = vehRoot;
      S.stageGroup = stageGroup;
      S.markerGroup = markerGroup;
      S.markerBindings = [];
      S.rig = extractRig(vehRoot, v);
      S.bodyMeshes = [];
      vehRoot.traverse((n) => { if (n.isMesh) S.bodyMeshes.push(n); });
      previewEdit(v, ownEdit(v), kindEdit(v)); // (plates, seats and paints as the game puts them)
      syncHeadlampUniform();

      S.loadingVehicle = false;
      renderWorkspace();
      if (scroll) document.getElementById("veh-workspace").scrollTop = scroll;

      S.vehBox = viewer.showExternalObject(stageGroup, { preserveOrbit: keepView, boundsTarget: vehRoot });
      if (!keepView) setCameraPreset("3/4");
      viewer.setRenderTick(onRenderTick);

      if (S.showMarkers) buildMarkers();
      if (S.seatMode !== "none") await applySeatedCharacters();
    } catch (e) {
      if (seq !== S.selectSeq) return;
      S.loadingVehicle = false;
      S.vehicleError = e.message || "Không tải được mô hình xe";
      S.rig = null;
      S.vehRoot = null;
      viewer.setRenderTick(null);
      renderWorkspace();
    }
  }

  function step(delta) {
    if (!S.filtered.length) return;
    const idx = S.selectedId ? S.filtered.findIndex((x) => x.id === S.selectedId) : -1;
    const next = S.filtered[(idx + delta + S.filtered.length) % S.filtered.length];
    if (next) selectVehicle(next.id);
  }

  function renderShell() {
    const root = host();
    if (!root) return;

    if (!S.manifest) {
      root.className = "studio-view";
      root.innerHTML = `
        <div class="cs-card" style="max-width:720px">
          <div class="cs-empty-state">
            <div class="cs-empty-state-icon">${ICONS.cube}</div>
            <h2 class="cs-empty-state-title">${S.loadingManifest ? "Đang kiểm tra manifest phương tiện giao thông…" : "Blender đang dựng các gói phương tiện giao thông"}</h2>
            <p class="cs-empty-state-description">
              Chưa tìm thấy tệp <code class="studio-code-inline">web/assets/game/vehicles/manifest.json</code>.
              ${S.manifestError ? `<br>Chi tiết: ${esc(S.manifestError)}` : "Khi xuất xong các gói .glb.gz, nhấn nút bên dưới để nạp toàn bộ danh mục và kiểm duyệt tương tác."}
            </p>
            <div class="studio-inline-row" style="margin-top:var(--space-2)">
              <button type="button" class="cs-button" data-variant="primary" id="veh-btn-retry-manifest">Tải lại manifest</button>
            </div>
          </div>
        </div>
      `;
      const retryBtn = document.getElementById("veh-btn-retry-manifest");
      if (retryBtn) retryBtn.onclick = () => reloadAll();
      return;
    }

    root.className = "studio-view studio-entities";
    const sections = [...new Set(S.vehicles.map((v) => v.pdf_section).filter(Boolean))].sort((a, b) => a.localeCompare(b, "vi"));
    const brands = [...new Set(S.vehicles.map((v) => v.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b, "vi"));
    const lawCounts = {};
    for (const v of S.vehicles) lawCounts[v._law] = (lawCounts[v._law] || 0) + 1;

    root.innerHTML = `
      <div class="studio-entity-rail">
        <div class="studio-rail-filters">
          <div class="cs-field">
            <label class="cs-field-label cs-caption" for="veh-q">Tìm phương tiện giao thông</label>
            <input id="veh-q" class="cs-input" data-size="sm" type="search" placeholder="Tên xe, hãng, mã sơn, id…" value="${esc(S.filters.q)}">
          </div>
          <select id="veh-law" class="cs-input studio-select" data-size="sm" aria-label="Lọc theo Luật GTĐB 2024">
            ${LAW_OPTIONS.map(([k, lb]) => {
              const cnt = k ? (lawCounts[k] || 0) : S.vehicles.length;
              return `<option value="${esc(k)}" ${S.filters.lawClass === k ? "selected" : ""}>${esc(lb)} (${cnt})</option>`;
            }).join("")}
          </select>
          <div class="studio-filter-row">
            <select id="veh-cat" class="cs-input studio-select" data-size="sm" aria-label="Lọc theo phân loại">
              ${CAT_OPTIONS.map(([k, lb]) => `<option value="${esc(k)}" ${S.filters.category === k ? "selected" : ""}>${esc(lb)}</option>`).join("")}
            </select>
            <select id="veh-rev" class="cs-input studio-select" data-size="sm" aria-label="Lọc theo trạng thái duyệt">
              ${markOptions(S.filters.review)}
            </select>
          </div>
          <select id="veh-sec" class="cs-input studio-select" data-size="sm" aria-label="Lọc theo phân mục">
            <option value="">Mọi phân mục (${sections.length})</option>
            ${sections.map((s) => `<option value="${esc(s)}" ${S.filters.section === s ? "selected" : ""}>${esc(s)}</option>`).join("")}
          </select>
          <select id="veh-brand" class="cs-input studio-select" data-size="sm" aria-label="Lọc theo hãng">
            <option value="">Mọi hãng (${brands.length})</option>
            ${brands.map((b) => `<option value="${esc(b)}" ${S.filters.brand === b ? "selected" : ""}>${esc(b)}</option>`).join("")}
          </select>
          <div class="studio-rail-meta">
            <span id="veh-count" class="cs-caption">0 / 0 xe</span>
            <span id="veh-review-summary" class="cs-caption"></span>
            <button type="button" id="veh-btn-reset" class="cs-button" data-variant="ghost" data-size="sm" hidden>Xóa lọc</button>
          </div>
        </div>
        <div id="veh-list" class="studio-entity-list" role="listbox" aria-label="Danh sách phương tiện giao thông"></div>
      </div>

      <div class="studio-workspace" id="veh-workspace"></div>
    `;

    const qEl = document.getElementById("veh-q");
    const lawEl = document.getElementById("veh-law");
    const catEl = document.getElementById("veh-cat");
    const secEl = document.getElementById("veh-sec");
    const brEl = document.getElementById("veh-brand");
    const revEl = document.getElementById("veh-rev");
    const resetEl = document.getElementById("veh-btn-reset");

    qEl.oninput = () => { S.filters.q = qEl.value; renderRailList(); };
    lawEl.onchange = () => { S.filters.lawClass = lawEl.value; renderRailList(); };
    catEl.onchange = () => { S.filters.category = catEl.value; renderRailList(); };
    secEl.onchange = () => { S.filters.section = secEl.value; renderRailList(); };
    brEl.onchange = () => { S.filters.brand = brEl.value; renderRailList(); };
    revEl.onchange = () => { S.filters.review = revEl.value; renderRailList(); };
    resetEl.onclick = () => {
      S.filters = { q: "", lawClass: "", category: "", section: "", brand: "", review: "" };
      qEl.value = "";
      lawEl.value = "";
      catEl.value = "";
      secEl.value = "";
      brEl.value = "";
      revEl.value = "";
      renderRailList();
    };

    renderRailList();
    renderWorkspace();
  }

  async function reloadAll(desiredId = null) {
    clearEmbeddedMats();
    await loadManifest(true);
    if (!S.active) return;
    renderShell();
    const targetId = (desiredId && S.vehicles.some((v) => v.id === desiredId))
      ? desiredId
      : (S.selectedId && S.vehicles.some((v) => v.id === S.selectedId))
        ? S.selectedId
        : S.filtered[0]?.id || S.vehicles[0]?.id || null;
    if (targetId) await selectVehicle(targetId, { updateHash: !desiredId });
  }

  async function render(desiredId = null) {
    S.active = true;
    S.headlampOn = viewer.state.light === "sunset" || viewer.state.light === "night";
    const h = host();
    if (h && !h.innerHTML.trim()) renderShell();
    if (!S.manifest) await loadManifest(false);
    if (!S.active) return;
    renderShell();
    const targetId = (desiredId && S.vehicles.some((v) => v.id === desiredId))
      ? desiredId
      : (S.selectedId && S.vehicles.some((v) => v.id === S.selectedId))
        ? S.selectedId
        : S.filtered[0]?.id || S.vehicles[0]?.id || null;
    if (targetId) await selectVehicle(targetId, { updateHash: false });
  }

  function leave() {
    S.active = false;
    S.selectSeq++;
    viewer.setRenderTick(null);
    clearSeatedChars();
    clearMarkers();
    clearEmbeddedMats();
    S.rig = null;
    S.vehRoot = null;
    S.stageGroup = null;
  }

  return {
    render,
    leave,
    step,
    setBadgeFromOverview,
    openById: async (vid) => {
      if (!S.active) await render(vid);
      else await selectVehicle(vid);
    },
    reloadManifest: () => reloadAll(),
    getManifest: () => S.manifest,
    filterMark: (m) => { S.filters.review = m; if (S.active && S.manifest) renderShell(); },
    /** What can be tried on the vehicle that is shown: [{id, label, on, set(on)}]. */
    tryouts: () => {
      const r = S.rig, out = [];
      if (!r) return out;
      const flip = (id, label, list) => list.length && out.push({ id, label, on: list.every((j) => j.target > 0.5), set: (v) => { for (const j of list) j.target = v ? 1 : 0; } });
      flip("door", "Mở cửa", r.doors);
      flip("trunk", "Mở cốp", r.trunks);
      for (const j of r.specials) flip(j.key, j.label, [j]);
      if (r.kickstand) out.push({ id: "stand", label: "Dựng chân chống", on: r.kickTarget > 0.5, set: (v) => { r.kickTarget = v ? 1 : 0; } });
      if (r.wheels.length) out.push({ id: "spin", label: "Quay bánh", on: r.wheelsSpinning, set: (v) => { r.wheelsSpinning = v; } });
      if (r.steer || r.steering) out.push({ id: "steer", label: "Bẻ lái", on: !!r.steerTarget, set: (v) => { r.steerTarget = v ? 0.5 : 0; } });
      if (Object.keys(r.seats).length) out.push({ id: "seat", label: "Có người ngồi", on: S.seatMode !== "none", set: (v) => { S.seatMode = v ? "driver" : "none"; return applySeatedCharacters(); } });
      if (S.vehRoot?.userData.pieces) out.push({ id: "strike", label: "Đâm cho vỡ", once: true, set: async (v) => {
        if (!v) return;
        const seq = S.selectSeq, { scene } = await loadVehicleGlbEntry({ id: S.selectedId, file: `../${S.vehRoot.userData.pieces}` });
        if (seq !== S.selectSeq) return;
        scene.traverse((n) => { if (n.isMesh) n.material = vehBodyMat; });
        viewer.strikeInto(scene);
      } });
      return out;
    },
    getState: () => ({ selectedId: S.selectedId, count: S.vehicles.length, filtered: S.filtered.length }),
  };
}
