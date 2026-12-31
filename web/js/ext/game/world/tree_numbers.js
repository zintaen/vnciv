// Vietnamese urban street trees: which of them have the foot of the trunk whitewashed ("quét vôi trắng gốc cây": paint in
// the tree's own bark, assets.js windPatch LIME, flagged per tree in tile.lime) and their stamped numeric ID plates
// (`001`..`256`) at ~1.45 m facing the street/sidewalk: one GPU InstancedMesh (CanvasTexture 16x16 grid atlas via
// sgR/aFace) throttled to trees within ~72 m of the player (independent of camera yaw so rotation never pops them).
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DataTexture,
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
import { getAsset, shapeName, windPatch, WIND } from "../assets.js";
import { shapeOf, stemAt, treeForm } from "./treeform.js";
import { holed } from "./materials.js";
import { preserveGm } from "../detail/mask.js";
import { free } from "../../../core/util.js";

export const TREE_NUM_RANGE = 72;
export const TREE_NUM_CAP = 320;
const ATLAS_COLS = 16, ATLAS_ROWS = 16, ATLAS_COUNT = ATLAS_COLS * ATLAS_ROWS;
const CELL_M = 32;

// the trunk's radius (m at scale 1) where the plate hangs
const KIT_TRUNK = {
  tree_bang: 0.22, tree_bang_s2: 0.33, tree_bang_s3: 0.11,
  tree_sao: 0.32, tree_sao_s2: 0.43, tree_sao_s3: 0.22,
  tree_dau: 0.41,
  tree_dau_s2: 0.48,
  tree_dau_s3: 0.30,
  tree_phuong: 0.25, tree_phuong_s2: 0.30, tree_phuong_s3: 0.16,
  tree_sau: 0.29, tree_sau_s2: 0.41, tree_sau_s3: 0.19,
  tree_me: 0.15, tree_me_s2: 0.25, tree_me_s3: 0.10,
  tree_bang_lang: 0.17, tree_bang_lang_s2: 0.23, tree_bang_lang_s3: 0.10,
  tree_ban: 0.32,
  tree_evergreen_tall: 0.91,
  tree_dipterocarp: 0.22, tree_dipterocarp_s2: 0.30, tree_dipterocarp_s3: 0.13,
  tree_gao: 1.19,
  tree_su: 0.19,
  tree_keo: 0.20,
  tree_bach_dan: 0.36,
  tree_thong: 0.24, tree_thong_s2: 0.32, tree_thong_s3: 0.15,
  tree_tram: 0.15, tree_tram_s2: 0.21, tree_tram_s3: 0.10,
  palm_coconut: 0.18, palm_coconut_s2: 0.18, palm_coconut_s3: 0.18,
  palm_royal: 0.36,
  palm_areca: 0.07, palm_areca_s2: 0.07, palm_areca_s3: 0.07,
};
const PROC_TRUNK = [
  0.21, // k=0 bàng
  0.26, // k=1 sao
  0.23, // k=2 round/dầu
];

/** Deterministic 0..255 tree tag index from scene coordinates (x, y). */
export function treePlateId(x, y) {
  const ix = Math.round(x * 2), iy = Math.round(y * 2);
  let h = Math.imul(ix ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(iy + 0x7f4a7c15, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 13;
  return (h >>> 0) % ATLAS_COUNT;
}

/** The trunk's radius at the plate, by whether the tree's kit asset is loaded. */
export function trunkRadius(model, k = 0, kitReady = false) {
  if (kitReady && model && KIT_TRUNK[model]) return KIT_TRUNK[model];
  if (kitReady && !model) {
    const def = k === 1 ? "tree_sao" : k === 2 ? "tree_dau" : "tree_bang";
    if (KIT_TRUNK[def]) return KIT_TRUNK[def];
  }
  return PROC_TRUNK[k % 3] || PROC_TRUNK[0];
}

/** Street-side trees of flora `treeTiles` (`k === 0` or road-adjacent via `w.sp.road`), each marked in its tile's `lime`. */
export function extractStreetTrees(w, treeTiles) {
  const out = [];
  const road = w?.sp?.road;
  const hasRoads = !!(road && (road.segs?.length ?? 1) > 0);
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
      (tt.lime ||= new Uint8Array(far.count))[i] = 1;
      const idIdx = treePlateId(x, y);
      out.push({
        x,
        y,
        z: -y,
        gTree,
        k,
        tile: tt,
        i,
        yawFace,
        idIdx,
        leanR: !tt.model && k === 0 ? 0.05 : 0,
      });
    }
  }
  return out;
}

/** How far out of its stem's middle, along (nx, nz), the wood of a tree drawn from `g` stands behind a plate whose middle is `up` m over the foot: [m, middle x, middle z] in the world's axes (X, o: its instance matrix), or null without wood there. */
export function barkAt(g, f, X, o, up, nx, nz, hw = 0.09, hh = 0.048) {
  const P = g?.attributes?.position, W = g?.attributes?.wind, ix = g?.index?.array; if (!P?.array?.length || !ix?.length) return null;
  const c = stemAt(f, up / X[o + 5] / f.tall), mx = X[o] * c[0] + X[o + 8] * c[1], mz = X[o + 2] * c[0] + X[o + 10] * c[1]; let out = -Infinity;
  for (const h of [up - hh, up, up + hh]) {
    const y = h / X[o + 5] / f.tall;
    for (let t = 0; t + 2 < ix.length; t += 3) {
      const ya = P.getY(ix[t]), yb = P.getY(ix[t + 1]), yc = P.getY(ix[t + 2]); if ((ya < y && yb < y && yc < y) || (ya >= y && yb >= y && yc >= y) || (W && W.getY(ix[t]) > 0.01)) continue;
      const q = []; for (const [i, j, a, b] of [[ix[t], ix[t + 1], ya, yb], [ix[t + 1], ix[t + 2], yb, yc], [ix[t + 2], ix[t], yc, ya]]) {
        if ((a < y) === (b < y)) continue;
        const k = (y - a) / (b - a), v = shapeOf(f, [P.getX(i) + (P.getX(j) - P.getX(i)) * k, y, P.getZ(i) + (P.getZ(j) - P.getZ(i)) * k]), x = X[o] * v[0] + X[o + 8] * v[2] - mx, z = X[o + 2] * v[0] + X[o + 10] * v[2] - mz;
        q.push([x * nz - z * nx, x * nx + z * nz]); // (across the plate, out through it)
      }
      const [a, b] = q[0][0] < q[1][0] ? q : [q[1], q[0]]; if (b[0] < -hw || a[0] > hw || Math.min(a[1], b[1]) > 1.2) continue;
      const at = (u) => (b[0] - a[0] < 1e-6 ? Math.max(a[1], b[1]) : a[1] + ((b[1] - a[1]) * (u - a[0])) / (b[0] - a[0]));
      out = Math.max(out, at(Math.max(-hw, a[0])), at(Math.min(hw, b[0])));
    }
  }
  return out > -Infinity ? [out, mx, mz] : null;
}

function makeFallbackTex() {
  const t = new DataTexture(new Uint8Array([240, 240, 234, 255]), 1, 1, RGBAFormat);
  t.needsUpdate = true;
  return t;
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
 * Mark the street-side trees (their whitewash) and create their GPU-instanced numeric trunk ID plates.
 * @param {object} w - world context (`{ scene, disposables, sp? }`)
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

  w.scene?.add?.(plaqueMesh);
  if (Array.isArray(w.disposables)) {
    w.disposables.push(atlasTex, plaqueGeo, plaqueMat, plaqueMesh);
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

  /** `redraw`: the trees may have changed their model or size where they stand. */
  function update(px, py, redraw = false) {
    const ks = kitSig();
    if (!redraw && ks === lastKitSig && Math.hypot(px - lastX, py - lastY) < 4) return;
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
      const X = e.tile.far.instanceMatrix.array, o = e.i * 16, sc = Math.hypot(X[o], X[o + 2]) || 1, sy = X[o + 5] || sc; // (as it stands now: a tree under a wire is made small after entry, systems/flora.js fit)
      const own = kitLoaded && model ? shapeName(model, e.x, -e.y) : model, up = 1.45 * Math.min(1.08, Math.max(0.88, sy)), nx = Math.sin(e.yawFace), nz = Math.cos(e.yawFace);
      // Numeric ID plate at ~1.45 m facing the street/sidewalk, its back on the wood of this copy as it is drawn
      const geo = kitLoaded ? getAsset(own)?.geometry : null, key = `${own}|${sy}|${geo?.id}`;
      if (e.key !== key) {
        const form = kitLoaded ? treeForm(e.x, -e.y) : null, [ax, az] = form ? stemAt(form, up / sy / form.tall) : [0, 0];
        const [out, mx, mz] = (geo && barkAt(geo, form, X, o, up, nx, nz)) || [trunkRadius(own, e.k, kitLoaded) * (form?.girth ?? 1) * sc + (kitLoaded ? 0 : e.leanR), X[o] * ax + X[o + 8] * az, X[o + 2] * ax + X[o + 10] * az];
        e.key = key; e.at = [mx + nx * (out + 0.02), mz + nz * (out + 0.02)];
      }
      m4.compose(
        p3.set(e.x + e.at[0], e.gTree + up, e.z + e.at[1]),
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

    plaqueMesh.count = n;
    plaqueMesh.visible = n > 0;
    plaqueMesh.instanceMatrix.needsUpdate = true;
    sgR.needsUpdate = true;
    if (n > 0) plaqueMesh.computeBoundingSphere();
    stats.active = n;
  }

  function dispose() {
    plaqueMesh.removeFromParent();
    free(sgR.array, plaqueMesh.instanceMatrix?.array);
    free(plaqueGeo.index?.array);
    for (const k in plaqueGeo.attributes) free(plaqueGeo.attributes[k].array);
    plaqueGeo.dispose();
    plaqueMat.dispose();
    atlasTex.dispose();
  }

  return { update, dispose, stats, count: entries.length };
}
