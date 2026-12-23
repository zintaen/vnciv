// Numbered Vietnamese urban street trees: weathered whitewashed lime collars ("quét vôi trắng gốc cây",
// ~0.02..0.90 m above ground) and stamped numeric ID plates (`001`..`256`) at ~1.45 m facing the street/sidewalk.
// Uses two GPU InstancedMeshes (collars + plaques with CanvasTexture 16x16 grid atlas via sgR/aFace) throttled
// to trees within ~72 m of the player (independent of camera yaw so camera rotation never pops trees).
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  Quaternion,
  RGBAFormat,
  SRGBColorSpace,
  Vector3,
} from "../../../vendor/three/three.module.js";
import { getAsset, windPatch, WIND } from "../assets.js";
import { holed } from "./materials.js";
import { preserveGm } from "../detail/mask.js";
import { free } from "../../../core/util.js";

export const TREE_NUM_RANGE = 72;
export const TREE_NUM_CAP = 320;
const ATLAS_COLS = 16, ATLAS_ROWS = 16, ATLAS_COUNT = ATLAS_COLS * ATLAS_ROWS;
const CELL_M = 32;

// [collarBaseR, collarTopR, tagTrunkR] in metres at scale 1 (measured against KHR_mesh_quantization GLB slices & 20-gon chord clearance)
const KIT_TRUNK = {
  tree_bang: [0.54, 0.35, 0.34],
  tree_sao: [0.62, 0.40, 0.39],
  tree_dau: [1.59, 1.02, 0.68],
  tree_phuong: [0.61, 0.39, 0.37],
  tree_sau: [0.71, 0.45, 0.44],
  tree_me: [1.12, 0.71, 0.73],
  tree_bang_lang: [0.57, 0.37, 0.36],
  tree_ban: [0.53, 0.34, 0.32],
  tree_dipterocarp: [0.74, 0.47, 0.49],
  tree_gao: [2.50, 1.58, 1.19],
  tree_su: [0.44, 0.28, 0.25],
  tree_keo: [0.30, 0.19, 0.20],
  tree_bach_dan: [0.56, 0.36, 0.36],
  tree_thong: [0.92, 0.59, 0.57],
  tree_tram: [0.30, 0.19, 0.20],
  palm_coconut: [0.41, 0.26, 0.27],
  palm_royal: [0.55, 0.35, 0.36],
  palm_areca: [0.16, 0.10, 0.11],
};
const PROC_TRUNK = [
  [0.28, 0.23, 0.21], // k=0 bàng
  [0.32, 0.28, 0.26], // k=1 sao
  [0.30, 0.25, 0.23], // k=2 round/dầu
];

/** Deterministic 0..255 tree tag index from scene coordinates (x, y). */
export function treePlateId(x, y) {
  const ix = Math.round(x * 2), iy = Math.round(y * 2);
  let h = Math.imul(ix ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(iy + 0x7f4a7c15, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 13;
  return (h >>> 0) % ATLAS_COUNT;
}

/** Resolve collar & tag trunk radii for a tree record based on whether its kit asset is loaded. */
export function trunkMetrics(model, k = 0, kitReady = false) {
  if (kitReady && model && KIT_TRUNK[model]) return KIT_TRUNK[model];
  if (kitReady && !model) {
    const def = k === 1 ? "tree_sao" : k === 2 ? "tree_dau" : "tree_bang";
    if (KIT_TRUNK[def]) return KIT_TRUNK[def];
  }
  return PROC_TRUNK[k % 3] || PROC_TRUNK[0];
}

/** Extract street-side tree positions from flora `treeTiles` (`k === 0` or road-adjacent via `w.sp.road`). */
export function extractStreetTrees(w, treeTiles) {
  const out = [];
  const road = w?.sp?.road;
  const hasRoads = !!(road && (road.segs?.length ?? 1) > 0);
  const surf = w?.surface;
  for (let tIdx = 0; tIdx < (treeTiles?.length || 0); tIdx++) {
    const tt = treeTiles[tIdx];
    const far = tt?.far;
    if (!far?.instanceMatrix?.array || !far.count) continue;
    const X = far.instanceMatrix.array;
    const k = tt.k | 0;
    for (let i = 0; i < far.count; i++) {
      const o = i * 16;
      const x = X[o + 12];
      const gTree = X[o + 13];
      const y = -X[o + 14];
      const s = Math.hypot(X[o], X[o + 2]) || 1;
      const sy = X[o + 5] || s;
      let roadAdj = false;
      let yawFace = ((treePlateId(x, y) % 8) / 8) * Math.PI * 2;
      if (hasRoads) {
        const n = road.nearest(x, y, 8);
        if (n && n.d - n.hw <= 4.5) {
          roadAdj = true;
          const r = n.row;
          const fx = r[n.i] + (r[n.i + 2] - r[n.i]) * n.t;
          const fy = r[n.i + 1] + (r[n.i + 3] - r[n.i + 1]) * n.t;
          const vx = fx - x, vy = fy - y;
          const L = Math.hypot(vx, vy);
          if (L > 0.05) yawFace = Math.atan2(vx / L, -(vy / L));
        }
      }
      if (!roadAdj && k !== 0) continue;
      // Keep collar anchored on ground/sidewalk height without floating
      const gSurf = surf ? surf(x, y) : gTree;
      const g = Number.isFinite(gSurf) && gSurf > gTree ? Math.min(gSurf - 0.02, gTree + 0.18) : gTree;
      const idIdx = treePlateId(x, y);
      out.push({
        x,
        y,
        z: -y,
        g,
        gTree,
        s,
        sy,
        k,
        tile: tt,
        yawFace,
        idIdx,
        leanR: !tt.model && k === 0 ? 0.05 : 0,
      });
    }
  }
  return out;
}

function makeFallbackTex() {
  const t = new DataTexture(new Uint8Array([240, 240, 234, 255]), 1, 1, RGBAFormat);
  t.needsUpdate = true;
  return t;
}

function makeLimeCollarTex() {
  if (!globalThis.document?.createElement) return makeFallbackTex();
  const c = document.createElement("canvas");
  c.width = 128; c.height = 128;
  const ctx = c?.getContext?.("2d");
  if (!ctx || typeof ctx.createLinearGradient !== "function") return makeFallbackTex();
  // Chalky Vietnamese whitewash ("vôi trắng") with weathered earth splash at base and hand-brushed upper rim
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, "#f5f3ea");
  grad.addColorStop(0.75, "#eceae0");
  grad.addColorStop(0.92, "#cfc9b8");
  grad.addColorStop(1.0, "#a9a18e");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  // Subtle vertical bark texture & brush streaks
  for (let i = 0; i < 64; i++) {
    const x = (i * 2) % 128;
    const h = Math.sin(i * 1.73) * 0.5 + 0.5;
    ctx.fillStyle = h > 0.5 ? "rgba(255,255,252,0.18)" : "rgba(120,110,95,0.12)";
    ctx.fillRect(x, 12, 2, 108);
  }
  // Organic hand-brushed alpha fade across top 16% (transparent above brush strokes -> alphaTest: 0.45)
  ctx.globalCompositeOperation = "destination-out";
  for (let x = 0; x < 128; x += 2) {
    const wave = 8 + Math.sin(x * 0.24) * 4 + Math.cos(x * 0.57) * 3;
    ctx.fillStyle = "rgba(0,0,0,1)";
    ctx.fillRect(x, 0, 2, Math.max(2, wave));
  }
  ctx.globalCompositeOperation = "source-over";
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makePlateAtlasTex() {
  if (!globalThis.document?.createElement) return makeFallbackTex();
  const W = 512, H = 256, cw = W / ATLAS_COLS, ch = H / ATLAS_ROWS;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c?.getContext?.("2d");
  if (!ctx || typeof ctx.fillText !== "function") return makeFallbackTex();
  ctx.fillStyle = "#eef2ee";
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let idx = 0; idx < ATLAS_COUNT; idx++) {
    const col = idx % ATLAS_COLS, row = Math.floor(idx / ATLAS_COLS);
    const x0 = col * cw, y0 = row * ch;
    // Aluminum/enamel tree management tag: light mint-white enamel, dark green municipal frame, small corner rivets
    ctx.fillStyle = "#f2f5f1";
    ctx.fillRect(x0 + 1, y0 + 1, cw - 2, ch - 2);
    ctx.strokeStyle = "#1b5a38";
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 1.5, y0 + 1.5, cw - 3, ch - 3);
    ctx.fillStyle = "#8a948c";
    ctx.fillRect(x0 + 2.5, y0 + ch / 2 - 1, 1.5, 2);
    ctx.fillRect(x0 + cw - 4, y0 + ch / 2 - 1, 1.5, 2);
    const label = String(idx + 1).padStart(3, "0");
    ctx.fillStyle = "#14261c";
    ctx.font = '700 10px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
    ctx.fillText(label, x0 + cw / 2, y0 + ch / 2 + 0.5);
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeCollarGeo() {
  // 20-segment multi-ring flared sleeve spanning y = -0.04..0.88m (under the ground's line it draws in, so it does not break
  // through a pavement's side face; concave root flare hugs GLB buttresses cleanly; zero z-fighting)
  const seg = 20;
  const rings = [
    [-0.04, 0.95, 0.0],
    [0.05, 1.38, 0.18],
    [0.16, 1.32, 0.27],
    [0.46, 1.10, 0.57],
    [0.88, 1.00, 1.0],
  ];
  const pos = [], nrm = [], col = [], uvs = [], wind = [], idx = [];
  for (let r = 0; r < rings.length; r++) {
    const [y, rad, v] = rings[r];
    for (let s = 0; s <= seg; s++) {
      const a = (s / seg) * Math.PI * 2;
      const cx = Math.cos(a), sz = Math.sin(a);
      pos.push(cx * rad, y, sz * rad);
      nrm.push(cx, 0.15, sz);
      col.push(1, 1, 1);
      uvs.push(s / seg, v);
      wind.push(0, 0);
    }
  }
  const stride = seg + 1;
  for (let r = 0; r < rings.length - 1; r++) {
    for (let s = 0; s < seg; s++) {
      const a = r * stride + s, b = a + 1, c = a + stride, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nrm), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(col), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
  g.setAttribute("wind", new BufferAttribute(new Float32Array(wind), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function makePlaqueGeo() {
  // Brushed aluminum backing plate (aFace=0) + front enameled ID face (aFace=1) facing +z at local z = +0.010
  const hw = 0.09, hh = 0.048, d = 0.014;
  const pos = [], nrm = [], col = [], uvs = [], face = [], idx = [];
  const pushQuad = (a, b, c, dPt, n, rgb, uvPts, fVal) => {
    const base = pos.length / 3;
    const pts = [a, b, c, dPt];
    for (let i = 0; i < 4; i++) {
      pos.push(pts[i][0], pts[i][1], pts[i][2]);
      nrm.push(n[0], n[1], n[2]);
      col.push(rgb[0], rgb[1], rgb[2]);
      uvs.push(uvPts[i][0], uvPts[i][1]);
      face.push(fVal);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const alu = [0.74, 0.77, 0.80], aluDark = [0.56, 0.59, 0.62];
  const zeroUv = [[0, 0], [0, 0], [0, 0], [0, 0]];
  // Back / sides (slightly recessed behind z = +0.008 so bark contacts back cleanly)
  pushQuad([-hw, -hh, -d], [hw, -hh, -d], [hw, hh, -d], [-hw, hh, -d], [0, 0, -1], aluDark, zeroUv, 0);
  pushQuad([-hw, hh, -d], [hw, hh, -d], [hw, hh, 0.007], [-hw, hh, 0.007], [0, 1, 0], alu, zeroUv, 0);
  pushQuad([-hw, -hh, 0.007], [hw, -hh, 0.007], [hw, -hh, -d], [-hw, -hh, -d], [0, -1, 0], aluDark, zeroUv, 0);
  pushQuad([-hw, -hh, -d], [-hw, -hh, 0.007], [-hw, hh, 0.007], [-hw, hh, -d], [-1, 0, 0], alu, zeroUv, 0);
  pushQuad([hw, -hh, 0.007], [hw, -hh, -d], [hw, hh, -d], [hw, hh, 0.007], [1, 0, 0], alu, zeroUv, 0);
  // Front printed face (+z)
  pushQuad([-hw, -hh, 0.008], [hw, -hh, 0.008], [hw, hh, 0.008], [-hw, hh, 0.008], [0, 0, 1], [1, 1, 1], [[0, 0], [1, 0], [1, 1], [0, 1]], 1);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nrm), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(col), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
  g.setAttribute("aFace", new BufferAttribute(new Float32Array(face), 1));
  g.setAttribute("wind", new BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

function makePlaqueMat(atlasTex) {
  const m = holed(new MeshLambertMaterial({
    map: atlasTex,
    emissive: new Color("#000000"),
    emissiveIntensity: 0,
    vertexColors: true,
  }), "", true, { hole: true, lod: false });
  const holeCompile = m.onBeforeCompile;
  const holeKey = m.customProgramCacheKey;
  m.onBeforeCompile = (s, r) => {
    holeCompile?.call(m, s, r);
    windPatch(s);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 sgR;\nattribute float aFace;\nvarying float vSignFace;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvSignFace = aFace;\n#ifdef USE_MAP\nvMapUv = uv * sgR.zw + sgR.xy;\n#endif");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vSignFace;")
      .replace("#include <map_fragment>", "#ifdef USE_MAP\nvec4 sampledDiffuseColor = texture2D( map, vMapUv );\ndiffuseColor *= mix( vec4( 1.0 ), sampledDiffuseColor, step( 0.5, vSignFace ) );\n#endif");
  };
  m.customProgramCacheKey = () => `${holeKey?.call(m) || "holed"}|tree_num_plate|wind`;
  m.userData.gm = { ...m.userData.gm, wind: WIND, sign: true };
  return preserveGm(m);
}

/**
 * Create GPU-instanced whitewashed base collars and numeric trunk ID plates for street-side trees.
 * @param {object} w - world context (`{ scene, ground, disposables, sp?, surface? }`)
 * @param {Array<{ far: InstancedMesh, k: number, model?: string }>} treeTiles
 */
export function createTreeNumbers(w, treeTiles) {
  const entries = extractStreetTrees(w, treeTiles);
  const stats = { total: entries.length, active: 0 };
  if (!entries.length) {
    return { update() {}, dispose() {}, stats, count: 0 };
  }

  // Build 32 m 2D spatial grid so update(px, py) visits only nearby trees
  const grid = new Map();
  const gk = (i, j) => i * 65536 + j;
  for (let idx = 0; idx < entries.length; idx++) {
    const e = entries[idx];
    const key = gk(Math.floor(e.x / CELL_M), Math.floor(e.y / CELL_M));
    let list = grid.get(key);
    if (!list) grid.set(key, (list = []));
    list.push(idx);
  }

  const cap = Math.min(w.lodTier === "clean" ? 96 : TREE_NUM_CAP, entries.length);
  const collarTex = makeLimeCollarTex();
  const collarGeo = makeCollarGeo();
  collarGeo.userData.own = true;
  const collarMat0 = holed(new MeshLambertMaterial({
    map: collarTex,
    alphaTest: 0.45,
    side: DoubleSide,
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  }), "", true, { hole: true, lod: false });
  const holeCompile = collarMat0.onBeforeCompile;
  const holeKey = collarMat0.customProgramCacheKey;
  collarMat0.onBeforeCompile = (s, r) => {
    holeCompile?.call(collarMat0, s, r);
    windPatch(s);
  };
  collarMat0.customProgramCacheKey = () => `${holeKey?.call(collarMat0) || "holed"}|tree_collar|wind`;
  collarMat0.userData.gm = { ...collarMat0.userData.gm, wind: WIND };
  const collarMat = preserveGm(collarMat0);
  const collarMesh = new InstancedMesh(collarGeo, collarMat, cap);
  collarMesh.name = "tree_lime_collars";
  collarMesh.castShadow = false;
  collarMesh.receiveShadow = true;
  collarMesh.count = 0;
  collarMesh.visible = false;

  const atlasTex = makePlateAtlasTex();
  const plaqueGeo = makePlaqueGeo();
  plaqueGeo.userData.own = true;
  const sgR = new InstancedBufferAttribute(new Float32Array(cap * 4), 4);
  sgR.setUsage(DynamicDrawUsage);
  plaqueGeo.setAttribute("sgR", sgR);
  const plaqueMat = makePlaqueMat(atlasTex);
  const plaqueMesh = new InstancedMesh(plaqueGeo, plaqueMat, cap);
  plaqueMesh.name = "tree_id_plaques";
  plaqueMesh.castShadow = false;
  plaqueMesh.receiveShadow = true;
  plaqueMesh.count = 0;
  plaqueMesh.visible = false;

  w.scene?.add?.(collarMesh);
  w.scene?.add?.(plaqueMesh);
  if (Array.isArray(w.disposables)) {
    w.disposables.push(collarTex, collarGeo, collarMat, collarMesh, atlasTex, plaqueGeo, plaqueMat, plaqueMesh);
  }

  const m4 = new Matrix4();
  const p3 = new Vector3();
  const q4 = new Quaternion();
  const s3 = new Vector3();
  const UP = new Vector3(0, 1, 0);
  const epsU = 0.75 / 512, epsV = 0.75 / 256;
  const du = 1 / ATLAS_COLS - 2 * epsU, dv = 1 / ATLAS_ROWS - 2 * epsV;

  let lastX = Infinity, lastY = Infinity, lastKitSig = -1;
  const nearIdx = [];
  const range2 = TREE_NUM_RANGE * TREE_NUM_RANGE;

  const kitSig = () => {
    let sig = 0;
    if (getAsset("tree_bang")) sig |= 1;
    if (getAsset("tree_sao")) sig |= 2;
    if (getAsset("tree_dau")) sig |= 4;
    if (getAsset("tree_phuong")) sig |= 8;
    if (getAsset("tree_sau")) sig |= 16;
    if (getAsset("tree_me")) sig |= 32;
    if (getAsset("tree_bang_lang")) sig |= 64;
    return sig;
  };

  function update(px, py) {
    const ks = kitSig();
    if (ks === lastKitSig && Math.hypot(px - lastX, py - lastY) < 4) return;
    lastX = px;
    lastY = py;
    lastKitSig = ks;

    nearIdx.length = 0;
    const i0 = Math.floor((px - TREE_NUM_RANGE) / CELL_M);
    const i1 = Math.floor((px + TREE_NUM_RANGE) / CELL_M);
    const j0 = Math.floor((py - TREE_NUM_RANGE) / CELL_M);
    const j1 = Math.floor((py + TREE_NUM_RANGE) / CELL_M);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const list = grid.get(gk(i, j));
        if (!list) continue;
        for (let m = 0; m < list.length; m++) {
          const idx = list[m];
          const e = entries[idx];
          const dx = e.x - px, dy = e.y - py;
          const d2 = dx * dx + dy * dy;
          if (d2 <= range2) nearIdx.push([d2, idx]);
        }
      }
    }
    if (nearIdx.length > cap) {
      nearIdx.sort((a, b) => a[0] - b[0]);
      nearIdx.length = cap;
    }

    const n = nearIdx.length;
    const sgArr = sgR.array;
    for (let j = 0; j < n; j++) {
      const e = entries[nearIdx[j][1]];
      const model = e.tile?.model || null;
      const kitLoaded = !!(e.tile?.has0 || (model ? getAsset(model) : getAsset(e.k === 1 ? "tree_sao" : e.k === 2 ? "tree_dau" : "tree_bang")));
      const [, rTop, rTag] = trunkMetrics(model, e.k, kitLoaded);
      const rCollar = rTop * e.s;
      const hScale = Math.min(1.12, Math.max(0.84, e.sy));

      // Whitewashed base collar (`g - 0.04 .. g + 0.88 m`)
      const collarY = Math.abs(e.g - e.gTree) < 0.25 ? Math.min(e.g, e.gTree) : e.g;
      m4.compose(
        p3.set(e.x, collarY, e.z),
        q4.setFromAxisAngle(UP, (e.idIdx % 16) * 0.39),
        s3.set(rCollar, hScale, rCollar),
      );
      collarMesh.setMatrixAt(j, m4);

      // Numeric ID plate at ~1.45 m facing the street/sidewalk, offset by `r + 0.02` (zero z-fighting)
      const rOff = rTag * e.s + 0.02 + (kitLoaded ? 0 : e.leanR);
      const nx = Math.sin(e.yawFace), nz = Math.cos(e.yawFace);
      const tagY = e.gTree + 1.45 * Math.min(1.08, Math.max(0.88, e.sy));
      m4.compose(
        p3.set(e.x + nx * rOff, tagY, e.z + nz * rOff),
        q4.setFromAxisAngle(UP, e.yawFace),
        s3.set(1, 1, 1),
      );
      plaqueMesh.setMatrixAt(j, m4);

      const col = e.idIdx % ATLAS_COLS, row = Math.floor(e.idIdx / ATLAS_COLS);
      const o4 = j * 4;
      sgArr[o4] = col / ATLAS_COLS + epsU;
      sgArr[o4 + 1] = 1 - (row + 1) / ATLAS_ROWS + epsV;
      sgArr[o4 + 2] = du;
      sgArr[o4 + 3] = dv;
    }

    collarMesh.count = n;
    collarMesh.visible = n > 0;
    collarMesh.instanceMatrix.needsUpdate = true;
    if (n > 0) collarMesh.computeBoundingSphere();

    plaqueMesh.count = n;
    plaqueMesh.visible = n > 0;
    plaqueMesh.instanceMatrix.needsUpdate = true;
    sgR.needsUpdate = true;
    if (n > 0) plaqueMesh.computeBoundingSphere();
    stats.active = n;
  }

  function dispose() {
    collarMesh.removeFromParent();
    plaqueMesh.removeFromParent();
    free(sgR.array, collarMesh.instanceMatrix?.array, plaqueMesh.instanceMatrix?.array);
    for (const g of [collarGeo, plaqueGeo]) {
      free(g.index?.array);
      for (const k in g.attributes) free(g.attributes[k].array);
      g.dispose();
    }
    collarMat.dispose();
    collarTex.dispose();
    plaqueMat.dispose();
    atlasTex.dispose();
  }

  return { update, dispose, stats, count: entries.length };
}
