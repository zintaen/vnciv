// The landmarks: the shapes drawn from primitives where the data names them (original silhouettes, not copies of
// photographs), the tier-A models (vnkit_lm.py, packs lma-<scene>) with their LOD levels streamed in after the first
// frame (lmLod), the other landmarks.json places shaped from their OSM parts; their accent lights at night.
import { BatchedMesh, BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, CatmullRomCurve3, DataTexture, FloatType, Group, Matrix4, Mesh, MeshLambertMaterial, MeshStandardMaterial, NearestFilter, RGBAFormat, SphereGeometry, TubeGeometry, Vector3 } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { lodBands, lodFade, lodLevel } from "../look/lod.js";
import { wear } from "../look/shade.js";
import { deckLift, footprint, placeRow, standIn, LM_PREFETCH } from "../landmarks.js";
import { nightSpec } from "../landmarks.js";
import { LM_NIGHT, NIGHT_LM, lmMaterial, lmTrimMaterial, modelMesh, modelExtras, shapeMesh, dropMesh, fadeBlock, lightTick } from "../lmdraw.js";
import { getAsset, assetInfo, kitPlaces, lodEntry, lodFull, packOf, loadPack, needLevel, levelDone, levelsOf, kitInfo, dress, waiting } from "../assets.js";
import { M, merge } from "../world/materials.js";
import { box } from "../world/meshes.js";
import { topOf } from "../geom.js";
import { memorialParts } from "../world/memorials.js";
import { railWall } from "../world/bridges.js";
import { piece } from "../world/shaped.js";
import { free } from "../../../core/util.js";
import { segGrid } from "../../../core/space.js";

const lmGeos = new WeakMap();
let rmSlab = new Uint8Array(0), uvSlab = new Float32Array(0), tanSlab = new Int8Array(0);
function defaultRm(n) {
  const need = n * 2;
  if (rmSlab.length < need) { rmSlab = new Uint8Array(Math.max(need, 4096)); rmSlab.fill(204); for (let i = 1; i < rmSlab.length; i += 2) rmSlab[i] = 0; }
  return new BufferAttribute(rmSlab.subarray(0, need), 2, true);
}
function defaultUv(n) {
  const need = n * 2;
  if (uvSlab.length < need) uvSlab = new Float32Array(Math.max(need, 4096));
  return new BufferAttribute(uvSlab.subarray(0, need), 2);
}
function defaultTan(n) {
  const need = n * 4;
  if (tanSlab.length < need) { tanSlab = new Int8Array(Math.max(need, 8192)); for (let i = 0; i < tanSlab.length; i += 4) { tanSlab[i] = 127; tanSlab[i + 3] = 127; } }
  return new BufferAttribute(tanSlab.subarray(0, need), 4, true);
}
function lmBatchTexture(cap = 128) {
  const h = Math.max(1, Math.ceil(cap / 512));
  const data = new Float32Array(4096 * h * 4);
  const tex = new DataTexture(data, 4096, h, RGBAFormat, FloatType);
  tex.magFilter = tex.minFilter = NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  return { tex, data, cap: h * 512 };
}
function lmMatSig(m) {
  if (!m || (!m.map && !m.normalMap && !m.roughnessMap && !m.metalnessMap && !m.aoMap && !m.alphaTest && !m.side)) return "surf";
  return `${m.map?.userData?.uri || m.map?.uuid || ""}|${m.normalMap?.userData?.uri || m.normalMap?.uuid || ""}|${m.roughnessMap?.userData?.uri || m.roughnessMap?.uuid || ""}|${m.alphaTest || 0}|${m.side || 0}`;
}
function spanRange(src, gr) {
  const totalV = src.attributes.position.count;
  if (!gr || !src.index) return [0, totalV - 1];
  const arr = src.index.array;
  let min = Infinity, max = -1;
  for (let i = gr.start, end = gr.start + gr.count; i < end; i++) { const v = arr[i]; if (v < min) min = v; if (v > max) max = v; }
  return min > max ? [0, 0] : [min, max];
}
function sliceSubAttr(a, min, max, totalV) {
  return min === 0 && max === totalV - 1 ? a : new BufferAttribute(a.array.subarray(min * a.itemSize, (max + 1) * a.itemSize), a.itemSize, a.normalized);
}
function sliceSubIdx(src, gr, min, max) {
  if (!gr || !src.index) return src.index;
  if (min === 0) return new BufferAttribute(src.index.array.subarray(gr.start, gr.start + gr.count), 1);
  const srcArr = src.index.array, out = (max - min + 1) <= 65536 ? new Uint16Array(gr.count) : new Uint32Array(gr.count);
  for (let i = 0; i < gr.count; i++) out[i] = srcArr[gr.start + i] - min;
  return new BufferAttribute(out, 1);
}
function sliceLmSurf(src, gr) {
  const a = src.attributes;
  if (!gr && a.surf && !a.uv && !a.tangent && !a.tint && !a.rm) return src;
  const totalV = a.position.count, [min, max] = spanRange(src, gr), g = new BufferGeometry();
  for (const k of ["position", "normal", "color", "surf"]) if (a[k]) g.setAttribute(k, sliceSubAttr(a[k], min, max, totalV));
  g.setIndex(sliceSubIdx(src, gr, min, max));
  g.boundingBox = src.boundingBox; g.boundingSphere = src.boundingSphere;
  return g;
}
function sliceLmTrim(src, gr) {
  const a = src.attributes, totalV = a.position.count, [min, max] = spanRange(src, gr), n = max - min + 1, g = new BufferGeometry();
  for (const k of ["position", "normal", "color", "tint"]) if (a[k]) g.setAttribute(k, sliceSubAttr(a[k], min, max, totalV));
  g.setAttribute("rm", a.rm ? sliceSubAttr(a.rm, min, max, totalV) : defaultRm(n));
  g.setAttribute("uv", a.uv ? sliceSubAttr(a.uv, min, max, totalV) : defaultUv(n));
  g.setAttribute("tangent", a.tangent ? sliceSubAttr(a.tangent, min, max, totalV) : defaultTan(n));
  g.setIndex(sliceSubIdx(src, gr, min, max));
  g.boundingBox = src.boundingBox; g.boundingSphere = src.boundingSphere;
  return g;
}
function lmBatchParts(src) {
  const key = src.attributes.position;
  let parts = lmGeos.get(key);
  if (parts) return parts;
  const gs = src.groups, ms = src.userData?._mats;
  if (gs?.length && ms?.length) {
    parts = gs.map((gr, gi) => {
      const gm = ms[gr.materialIndex], sig = lmMatSig(gm);
      return { gi, sig, gm: sig === "surf" ? null : gm, geo: sig === "surf" ? sliceLmSurf(src, gr) : sliceLmTrim(src, gr) };
    });
  } else {
    parts = [{ gi: -1, sig: "surf", gm: null, geo: sliceLmSurf(src, null) }];
  }
  lmGeos.set(key, parts);
  return parts;
}
/** What of a model at {x, y, g} one can step on to from the ground: its faces that look up, no smaller than half a sheet of a pavement and at most STEP_UP over its foot or the ground(x, y) there, or over
 *  its deck's height where it is a bridge (lift: landmarks.js deckLift): the paving round a market, the first steps, the walk along the middle of Cầu Rồng. → geom.js topOf's {position, index}. */
const STEP_UP = 0.6;
export function lowTops(g, { x, y, g: z }, lift = null, ground = null) {
  const p = g.attributes.position, I = g.index, n = I ? I.count : p.count, position = [], at = (i, k) => (k === 0 ? p.getX(i) : k === 1 ? p.getY(i) : p.getZ(i));
  for (let t = 0; t + 2 < n; t += 3) {
    const q = [0, 1, 2].map((k) => { const i = I ? I.getX(t + k) : t + k; return [at(i, 0), at(i, 1), at(i, 2)]; }), [a, b, c] = q;
    const h = lift ? lift((a[0] + b[0] + c[0]) / 3 + x, y - (a[2] + b[2] + c[2]) / 3) : 0; if (h ? Math.abs((a[1] + b[1] + c[1]) / 3 - h - 0.15) > 0.45 : q.some((v) => v[1] < -0.3) || Math.max(a[1], b[1], c[1]) > STEP_UP + rise(q, ground, x, y, z)) continue; const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]); // (twice its area seen from above)
    if (up > 0.25 && up > 0.8 * Math.hypot(up, (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))) for (const v of q) position.push(v[0] + x, v[1] + z, v[2] - y);
  }
  return { position, index: position.length ? Array.from({ length: position.length / 3 }, (_, i) => i) : [] };
}
/** How far the ground comes up over the foot z of a model at (x, y) along the triangle q (its own frame), at most: the model stands on the lowest ground under it. */
const rise = ([a, b, c], ground, x, y, z) => { if (!ground || Math.max(a[1], b[1], c[1]) <= STEP_UP || Math.min(a[1], b[1], c[1]) > 3) return 0; let h = 0; for (const [i, j, k] of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [1 / 3, 1 / 3, 1 / 3]]) h = Math.max(h, ground(x + a[0] * i + b[0] * j + c[0] * k, y - a[2] * i - b[2] * j - c[2] * k) - z); return h; };
/** What of a model at {x, y, g} stands in a walker's way at the foot of its walls, too high to be stepped on (lowTops): a podium, a pillar, a stair's side, up to HEAD m over the ground surface(x, y)
 *  there. near(x, y): only there (beside walls that are solid already: a court inside a gate stays open). → [[0, x0, y0, x1, y1]…], seen from above. */
const HEAD = 1.7;
export function lowEdges(g, { x, y, g: z }, surface, near = () => true, ground = surface) {
  const p = g.attributes.position, I = g.index, n = I ? I.count : p.count, out = [], known = new Set();
  const cut = (P, h, up) => { const q = []; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], da = (a[1] - h) * up, db = (b[1] - h) * up; if (da >= 0) q.push(a); if (da >= 0 !== db >= 0) { const t = da / (da - db); q.push([a[0] + (b[0] - a[0]) * t, h, a[2] + (b[2] - a[2]) * t]); } } return q; };
  for (let t = 0; t + 2 < n; t += 3) {
    const q = [0, 1, 2].map((k) => { const i = I ? I.getX(t + k) : t + k; return [p.getX(i) + x, p.getY(i) + z, p.getZ(i) - y]; }), [a, b, c] = q, top = Math.max(a[1], b[1], c[1]); if (top <= z + STEP_UP) continue;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], ny = u[2] * v[0] - u[0] * v[2]; if (Math.abs(ny) > 0.7 * Math.hypot(u[1] * v[2] - u[2] * v[1], ny, u[0] * v[1] - u[1] * v[0])) continue; // (a floor, a ceiling)
    const mx = (a[0] + b[0] + c[0]) / 3, my = -(a[2] + b[2] + c[2]) / 3, s = surface(mx, my); if (top <= ground(mx, my) + STEP_UP || top < s + 0.1 || Math.min(a[1], b[1], c[1]) > s + HEAD || !near(mx, my)) continue;
    const P = cut(cut(q, s + 0.1, 1), s + HEAD, -1); let L = 0, e = null; for (let i = 0; i < P.length; i++) for (let j = 0; j < i; j++) { const d = Math.hypot(P[i][0] - P[j][0], P[i][2] - P[j][2]); if (d > L) { L = d; e = [P[i], P[j]]; } } if (L < 0.05) continue;
    const m = Math.ceil(L / 15), [A, B] = e; for (let i = 0; i < m; i++) { const f = i / m, h = (i + 1) / m, r = [0, A[0] + (B[0] - A[0]) * f, -(A[2] + (B[2] - A[2]) * f), A[0] + (B[0] - A[0]) * h, -(A[2] + (B[2] - A[2]) * h)], k = r.map((w) => Math.round(w * 20)).join(); if (!known.has(k)) { known.add(k); out.push(r); } }
  }
  return out;
}
/** The walls of a bridge's model that stand in the way of who walks on its deck: its parapets, pylons and trusses. surface(x, y): what one stands on there. → world/bridges.js railWall's rows [x0, y0, z, x1, y1, z] (z: the
 *  height they are solid at: who walks under the bridge goes on). A parapet stands on the deck's very edge, where the surface may be the river's bed already: the highest within 1.5 m counts. */
export function bridgeEdges(g, at, surface) {
  const M = new Map(), cell = (i, j) => { const k = i * 100003 + j; let z = M.get(k); if (z === undefined) M.set(k, (z = surface(i * 1.5, j * 1.5))); return z; };
  const up = (x, y) => { const i = Math.round(x / 1.5), j = Math.round(y / 1.5); return Math.max(cell(i, j), cell(i - 1, j), cell(i + 1, j), cell(i, j - 1), cell(i, j + 1)); };
  return lowEdges(g, at, up).map(([, x0, y0, x1, y1]) => [x0, y0, up(x0, y0), x1, y1, up(x1, y1)]);
}
function freeBatch(mesh, bd) {
  if (mesh) {
    const g = mesh.geometry;
    if (g) { free(g.index?.array); for (const k in g.attributes) free(g.attributes[k]?.array); }
    free(mesh._matricesTexture?.image?.data, mesh._indirectTexture?.image?.data, mesh._colorsTexture?.image?.data);
  }
  if (bd?.data) free(bd.data);
}

/** Of [place, radius, east, north] from the eye, looking along (vx, vy): the three at most that stand largest in view, and what is in already (here(s, d)), at least about 3 degrees across. */
export const largest = (list, vx, vy, here = () => false, n = 0) => list.map(([s, r, x, y]) => [s, r, Math.hypot(x, y), x * vx + y * vy]).filter(([, r, d, on]) => r > 0.03 * d && on > 0.6 * d * Math.hypot(vx, vy) - r)
  .sort((a, b) => a[2] / a[1] - b[2] / b[1]).filter(([s, , d]) => here(s, d) || n++ < 3); // (six took 2 s more to open Hà Nội)
register("scene", { id: "landmarks", order: 300, pause: true, build(w) {
  const { C, ground, baseGround, ground0, scene, camera, renderer } = w;
  const gnd = baseGround || ground;
  const lmRows = C.lmRows || [];
  const lodObjs = []; // (kit models with LOD levels: none placed here since the tier-A landmarks, lmdraw.js)
  const lms = []; // tier-A models (lmLod): {name, x, y, g, r (row | null), grp, parts: Map(level → part), key, want, seen}
  const lmFades = [], LM_FADE = 0.6, LM_WAIT = 3;
  let lmBusy = 0;
  const lmGeo = landmarkModels(C, gnd);
  w.statueDiscs = (C.statues || []).map((r) => [r.x, r.y, 2.6]); // (systems/placement.js: the plinths hold their ground; a memorial's foot is a house's, solid to its own height)
  if (lmGeo) { const lm = new Mesh(lmGeo, new MeshLambertMaterial({ vertexColors: true })); lm.castShadow = lm.receiveShadow = true; w.markRefl?.(lm); scene.add(lm); }
  // Consolidated BatchedMeshes for all tier-A surf landmarks sharing lmMaterial + arch_trim primitives
  let lmBatch = null;
  const trimBatches = new Map(), lmM = new Matrix4();
  function ensureLmBatch(geo) {
    const vCnt = geo.attributes.position.count, iCnt = geo.index ? geo.index.count : vCnt;
    if (!lmBatch) {
      const maxInst = 32, maxV = Math.max(24576, vCnt + 4096), maxI = Math.max(49152, iCnt + 8192);
      const lmBd = lmBatchTexture(maxInst);
      const mat0 = lmMaterial({ flood: [1, 1, 1], windows: true }, 20, {}, true);
      mat0.userData.lmBatch = lmBd.tex;
      mat0.userData.uLmBatch = lmBd.tex;
      const mat = w.levelsOn ? wear(mat0, w.lodTier !== "clean") : mat0;
      const mesh = new BatchedMesh(maxInst, maxV, maxI, mat);
      mesh.sortObjects = false; mesh.perObjectFrustumCulled = true; mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true; mesh.name = "lmBatch";
      mesh.userData.lmBatch = lmBd.tex;
      mesh.userData.uLmBatch = lmBd.tex; mesh.userData.soon = 1;
      w.markRefl?.(mesh);
      scene.add(mesh);
      lmBatch = { mesh, mat0, lmBd, cap: maxInst, n: 0, geoIds: new Map() };
      mesh.userData.geoIds = lmBatch.geoIds;
      return lmBatch;
    }
    if (lmBatch.mesh.unusedVertexCount < vCnt || lmBatch.mesh.unusedIndexCount < iCnt) {
      const curV = lmBatch.mesh._maxVertexCount - lmBatch.mesh.unusedVertexCount;
      const curI = lmBatch.mesh._maxIndexCount - lmBatch.mesh.unusedIndexCount;
      lmBatch.mesh.setGeometrySize(Math.max(lmBatch.mesh._maxVertexCount, Math.ceil((curV + vCnt) * 1.3)), Math.max(lmBatch.mesh._maxIndexCount, Math.ceil((curI + iCnt) * 1.3)));
    }
    if (lmBatch.n >= lmBatch.cap) {
      const nextCap = lmBatch.cap * 2;
      lmBatch.mesh.setInstanceCount(nextCap);
      const nextLmBd = lmBatchTexture(nextCap);
      nextLmBd.data.set(lmBatch.lmBd.data.subarray(0, Math.min(lmBatch.lmBd.data.length, nextLmBd.data.length)));
      lmBatch.lmBd.tex.dispose();
      free(lmBatch.lmBd.data);
      lmBatch.lmBd = nextLmBd;
      lmBatch.mesh.userData.lmBatch = nextLmBd.tex;
      lmBatch.mesh.userData.uLmBatch = nextLmBd.tex;
      lmBatch.mat0.userData.lmBatch = nextLmBd.tex;
      lmBatch.mat0.userData.uLmBatch = nextLmBd.tex;
      lmBatch.cap = nextCap;
    }
    return lmBatch;
  }
  function ensureTrimBatch(sig, gm, geo) {
    const vCnt = geo.attributes.position.count, iCnt = geo.index ? geo.index.count : vCnt;
    let tb = trimBatches.get(sig);
    if (!tb) {
      const maxInst = 32, maxV = Math.max(4096, vCnt + 1024), maxI = Math.max(12288, iCnt + 3072);
      const lmBd = lmBatchTexture(maxInst);
      const mat0 = lmTrimMaterial(gm, { flood: [1, 1, 1], windows: true }, 20, {});
      mat0.userData.lmBatch = lmBd.tex;
      mat0.userData.uLmBatch = lmBd.tex;
      const mat = w.levelsOn ? wear(mat0, w.lodTier !== "clean") : mat0;
      const mesh = new BatchedMesh(maxInst, maxV, maxI, mat);
      mesh.sortObjects = false; mesh.perObjectFrustumCulled = true; mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true; mesh.name = "lmTrimBatch";
      mesh.userData.lmBatch = lmBd.tex;
      mesh.userData.uLmBatch = lmBd.tex; mesh.userData.soon = 1;
      w.markRefl?.(mesh);
      scene.add(mesh);
      tb = { mesh, mat0, lmBd, cap: maxInst, n: 0, geoIds: new Map(), dirty: false };
      mesh.userData.geoIds = tb.geoIds;
      trimBatches.set(sig, tb);
      return tb;
    }
    if (tb.mesh.unusedVertexCount < vCnt || tb.mesh.unusedIndexCount < iCnt) {
      const curV = tb.mesh._maxVertexCount - tb.mesh.unusedVertexCount;
      const curI = tb.mesh._maxIndexCount - tb.mesh.unusedIndexCount;
      tb.mesh.setGeometrySize(Math.max(tb.mesh._maxVertexCount, Math.ceil((curV + vCnt) * 1.3)), Math.max(tb.mesh._maxIndexCount, Math.ceil((curI + iCnt) * 1.3)));
    }
    if (tb.n >= tb.cap) {
      const nextCap = tb.cap * 2;
      tb.mesh.setInstanceCount(nextCap);
      const nextLmBd = lmBatchTexture(nextCap);
      nextLmBd.data.set(tb.lmBd.data.subarray(0, Math.min(tb.lmBd.data.length, nextLmBd.data.length)));
      tb.lmBd.tex.dispose();
      free(tb.lmBd.data);
      tb.lmBd = nextLmBd;
      tb.mesh.userData.lmBatch = nextLmBd.tex;
      tb.mesh.userData.uLmBatch = nextLmBd.tex;
      tb.mat0.userData.lmBatch = nextLmBd.tex;
      tb.mat0.userData.uLmBatch = nextLmBd.tex;
      tb.cap = nextCap;
    }
    return tb;
  }
  w.nearModels = () => { let n = 0; for (const s of lms) if (s.d < 600 && !s.parts.size && !s.shape) n++; return n; }; // (for the loading sign)
  if (lmRows.length) { // tier A models (vnkit_lm.py, packs lma-<scene>) at the place's x, y unturned, on the lowest
    // ground under their footprint, lit at night by their kit.json `night` (lmdraw.js); the others shaped from their
    // OSM parts with a type template (flat-shaded, both sides)
    const modelled = new Set();
    // (each a Group of the accents/trees; its LOD geometry sits in lmBatch)
    const lmAt = (name, x, y, g, r) => { const grp = new Group(); grp.name = name; grp.position.set(x, g, -y); modelExtras(grp, name); w.markRefl?.(grp); scene.add(grp); const s = { name, x, y, g, r, grp, parts: new Map(), key: "", want: new Set(), seen: false }; lms.push(s); if (getAsset(name)) lmPart(s, 0);
      const row = !s.parts.size && r && standIn(r, kitInfo(name)); if (row && (s.stand = shapeMesh([row], gnd, undefined, { alphaHash: true }))) { s.stand.name = "landmark block"; w.markRefl?.(s.stand); scene.add(s.stand); s.roof = w.shapes.add(piece(s.stand.geometry)); } }; // (a plain block till its file is in, as solid as the rows under it are; alphaHash: it goes without a second shader)
    for (const r of lmRows) {
      if (!r.asset || !kitInfo(r.asset)) continue;
      lmAt(r.asset, r.x, r.y, Math.min(...footprint(r, kitInfo(r.asset)).map(([x, y]) => ground0(x, y))), r); // (the unlifted ground: a bridge stands on the river bed)
      modelled.add(r.id);
    }
    for (const [n, a] of kitPlaces(C.id)) lmAt(n, a.place.x, a.place.y, ground0(a.place.x, a.place.y), placeRow(n, a)); // tier-A models of places with no registry row (kit.json "place": Hồ Con Rùa)
    // (a bridge without a model whose streets have their deck and parapets already, world/bridges.js: its plain girders stood 1.2 m high, 5 m beside its line, on the lanes of Ba Son, Chương Dương and Trần Thị Lý)
    for (const r of lmRows) if (!modelled.has(r.id) && r.lines && !r.parts?.length && r.lines.some((l) => l.some((_, i) => i % 2 === 0 && i + 3 < l.length && [0, 0.25, 0.5, 0.75].some((t) => w.osmBridges.lift(l[i] + (l[i + 2] - l[i]) * t, l[i + 1] + (l[i + 3] - l[i + 1]) * t) > 0.5)))) modelled.add(r.id);
    const lm = shapeMesh(lmRows, gnd, modelled);
    if (lm) { w.markRefl?.(lm); scene.add(lm); w.shapes.add(piece(lm.geometry)); }
  }
  // tier-A models with their LOD levels (lod.json, the look/lod.js bands and dithered crossfade, as the kit): a level is
  // fetched when the place falls in its band, or while the camera closes in, within LM_PREFETCH of it (nearest place
  // first, two files at a time; the scene's first frame has only those the build read, assets.js scenePlan); until it
  // lands the nearest loaded level draws that band (finer first); a place's first level fades in over LM_FADE s
  const lmV = new Vector3();
  /** Fetches level l of the place s; settles when it stands (or could not come). */
  function lmGet(s, l, prio = 0) {
    s.want.add(l);
    if (needLevel(s.name, l, prio)) return lmPart(s, l);
    lmBusy++;
    const done = () => {
      lmBusy--;
      if (w.disposed) return;
      lmPart(s, l);
      if (!l && !getAsset(s.name) && !s.parts.size && s.r && !s.shape && !s.stand) { s.shape = shapeMesh([s.r], gnd); if (s.shape) { w.markRefl?.(s.shape); scene.add(s.shape); w.shapes.add(piece(s.shape.geometry)); } } // (no model after all: its parametric form)
    };
    return (l ? levelDone(s.name, l) : loadPack(packOf(s.name), prio ? { priority: prio } : undefined)).then(done, done);
  }
  /** Behind the loading screen: the few that stand largest in view come before the first picture (Tháp Rùa came seconds after the plain houses round its lake). */
  const firstLevel = (s, d) => { const l = lodLevel(lodFull(s.name), { ...cfgNow(), dist: d }).level; return d > 120 && waiting() && levelsOf(s.name).includes(1) ? l || 1 : l; };
  w.nearFirst = () => Promise.all(largest(lms.filter((s) => !s.parts.size && !s.want.size).map((s) => [s, lodFull(s.name)?.radius || 0, s.x - camera.position.x, s.y + camera.position.z]), camera.getWorldDirection(lmV).x, -lmV.z, (s, d) => { const l = firstLevel(s, d); return !!getAsset(l ? `${s.name}@${l}` : s.name); }).map(([s, , d]) => lmGet(s, firstLevel(s, d), 4))); // (before every other file that waits)
  function lmLod(cfg) {
    const cp = camera.position;
    const now = performance.now();
    for (const s of lms) {
      s.d = s.grp.getWorldPosition(lmV).distanceTo(cp);
      if (!(now - s.tRef < 500)) { s.near = s.d < s.dRef - 0.3; s.dRef = s.d; s.tRef = now; } // (closing in: prefetch the finer level)
    }
    if (w.levelsOn) for (const s of [...lms].sort((a, b) => a.d - b.d)) {
      if (lmBusy >= 2) break;
      const F = lodFull(s.name) || { radius: 1, lods: [{ level: 0 }] }, lv = (d) => lodLevel(F, { ...cfg, dist: d }).level;
      // (on the way down out of the map the finest level only for what stands by the landing: the next one meanwhile)
      const lazy = s.d > 120 && waiting() && levelsOf(s.name).includes(1);
      for (const l of new Set([lv(s.d), lv(s.near ? s.d / LM_PREFETCH : s.d)].map((q) => (lazy ? q || 1 : q)))) {
        if (s.parts.has(l) || s.want.has(l) || lmBusy >= 2) continue;
        lmGet(s, l, s.d < 300 ? 4 : 0); // (near by: before the late packs. Two far down that queue held both places here, and in software the market in front of the player stayed away for minutes)
      }
    }
    let lmDirty = false;
    for (const s of lms) {
      if (!s.parts.size) continue;
      // (a level whose pieces sit in a batch the GPU has not let in yet, admit.js, takes no band: the level drawn till then went, and a street wall was gone for 73 frames)
      const known = [...s.parts.values()].filter((p) => (!p.instIds?.length || w.known(lmBatch.mesh)) && (p.trims || []).every(([tb]) => w.known(tb.mesh))).map((p) => p.level), have = known.length ? known : [...s.parts.keys()];
      const key = `${cfg.key}|${have}`;
      if (s.key !== key) { // which loaded level draws each band, and its crossfade
        s.key = key;
        have.sort((a, b) => a - b); const F = lodFull(s.name), bands = F ? lodBands(F, cfg) : [{ level: 0, from: 0, to: Infinity }], use = new Map();
        for (const b of bands) {
          const l = have.includes(b.level) ? b.level : have.filter((x) => x < b.level).pop() ?? have[0], u = use.get(l);
          if (u) u.to = b.to; else use.set(l, { level: l, from: b.from, to: b.to });
        }
        for (const [, p] of s.parts) {
          const b = (p.band = use.get(p.level) || null);
          if (!b) continue;
          const f = lodFade(b);
          if (p.instIds || p.trims) {
            if (p.instIds && lmBatch) {
              for (const instId of p.instIds) {
                const o = instId * 32;
                lmBatch.lmBd.data[o + 12] = f[0]; lmBatch.lmBd.data[o + 13] = f[1]; lmBatch.lmBd.data[o + 14] = f[2]; lmBatch.lmBd.data[o + 15] = f[3];
              }
              lmDirty = true;
            }
            if (p.trims) {
              for (const [tb, instId] of p.trims) {
                const o = instId * 32;
                tb.lmBd.data[o + 12] = f[0]; tb.lmBd.data[o + 13] = f[1]; tb.lmBd.data[o + 14] = f[2]; tb.lmBd.data[o + 15] = f[3];
                tb.dirty = true;
              }
            }
          } else if (p.mesh) {
            const n = p.mesh.geometry.attributes.position.count;
            let attr = p.mesh.geometry.attributes.lodF;
            if (!attr || attr.count !== n) { attr = new BufferAttribute(new Float32Array(n * 4), 4); p.mesh.geometry.setAttribute("lodF", attr); }
            for (let i = 0; i < n; i++) attr.array.set(f, i * 4);
            attr.needsUpdate = true;
          }
        }
      }
      for (const p of s.parts.values()) {
        const b = p.band, vis = !!b && s.d >= b.from * 0.9 - 1 && s.d < b.to * 1.1 + 1;
        if (p.instIds || p.trims) {
          if (p.vis !== vis) {
            p.vis = vis;
            if (p.instIds && lmBatch) for (const instId of p.instIds) lmBatch.mesh.setVisibleAt(instId, vis);
            if (p.trims) for (const [tb, instId] of p.trims) tb.mesh.setVisibleAt(instId, vis);
          }
        } else if (p.mesh) {
          p.mesh.visible = vis;
        }
      }
    }
    for (let i = lmFades.length - 1; i >= 0; i--) {
      const it = lmFades[i];
      it.born ??= it.t0;
      if (it.part && performance.now() / 1000 - it.born < LM_WAIT && !((!it.part.instIds?.length || w.known(lmBatch.mesh)) && (it.part.trims || []).every(([tb]) => w.known(tb.mesh)))) it.t0 = performance.now() / 1000; // (its shader is not in yet, admit.js: it fades in once it is drawn, else it popped; not for ever: on a busy computer Tháp Rùa was not to be seen for 35 s)
      const f = Math.min(1, (performance.now() / 1000 - it.t0) / LM_FADE);
      if (it.part) {
        it.part.fade = f;
        if (lmBatch && it.part.instIds) { for (const instId of it.part.instIds) lmBatch.lmBd.data[instId * 32 + 16] = f; lmDirty = true; }
        if (it.part.trims) { for (const [tb, instId] of it.part.trims) { tb.lmBd.data[instId * 32 + 16] = f; tb.dirty = true; } }
      } else if (it.mats) {
        for (const mt of it.mats) mt.opacity = f;
      } else if (it.mat) {
        it.mat.opacity = f;
      }
      if (it.s?.stand) { fadeBlock(it.s.stand, 1 - f); if (f >= 1) unstand(it.s); }
      if (f >= 1) lmFades.splice(i, 1);
    }
    if (lmDirty && lmBatch) lmBatch.lmBd.tex.needsUpdate = true;
    for (const tb of trimBatches.values()) if (tb.dirty) { tb.lmBd.tex.needsUpdate = true; tb.dirty = false; }
  }
  function unstand(s) { if (s.stand) { dropMesh(s.stand); s.stand = null; } }
  /** A loaded level of a tier-A place joins lmBatch + trimBatches (or its group on WebGPU). */
  async function lmPart(s, l) {
    const assetName = l ? `${s.name}@${l}` : s.name;
    const a = getAsset(assetName);
    if (s.parts.has(l) || !a) return;
    const first = !s.seen;
    if (!(s.fine <= l)) { s.fine = l; w.shapes.drop(s.roof); s.roof = w.shapes.add(piece(a.geometry, s)); } // (what stands on its roofs: the finest level that is in)
    if (!s.low) { // (its own paving, steps and deck: feet stand on them, world.js surface; a deck also where a street runs over it)
      const lift = deckLift([{ asset: s.name, x: s.x, y: s.y }], kitInfo), own = w.lawn, ground = lift || !w.surface ? null : (x, y) => { const now = w.lawn; w.lawn = own; const h = w.surface(x, y); w.lawn = now; return h; } /* (without what this model brings) */, low = (s.low = topOf([lowTops(a.geometry, s, lift, ground)], 4)), key = lift ? "deck" : "lawn", was = w[key]; w[key] = (x, y) => Math.max(low(x, y), was ? was(x, y) : -Infinity);
      if (s.r?.template === "bridge") { // (worked out when the player comes near, from the finest level that is in by then)
        const [x0, x1, y0, y1] = footprint(s.r, kitInfo(s.name)).reduce((b, [x, y]) => [Math.min(b[0], x), Math.max(b[1], x), Math.min(b[2], y), Math.max(b[3], y)], [Infinity, -Infinity, Infinity, -Infinity]), had = w.rail; let R = null;
        w.rail = (x, y, r, me) => !!had?.(x, y, r, me) || (x > x0 - 9 && x < x1 + 9 && y > y0 - 9 && y < y1 + 9 && !!w.surface && (R ??= railWall(bridgeEdges((getAsset(s.fine ? `${s.name}@${s.fine}` : s.name) || a).geometry, s, w.surface)))(x, y, r, me));
      } else if (!lift && w.surface) { const E = lowEdges(a.geometry, s, w.surface, (x, y) => w.block.hit(x, y, 2.5), ground), G = segGrid(E, () => 0.01), had = w.edges; if (E.length) w.edges = (x, y, r) => G.clear(x, y, r) < r || !!had?.(x, y, r); }
    }
    if (!w.gpu && a.geometry.attributes.surf) {
      const parts = lmBatchParts(a.geometry), info = assetInfo(assetName) || {}, spec = nightSpec(info.night);
      const fl = spec.flood || [0, 0, 0], top = Math.max(1, info.size?.[1] || 20), fade = first && w.levelsOn ? 0 : 1;
      const instIds = [], trims = [];
      lmM.makeTranslation(s.x, s.g, -s.y);
      for (const pt of parts) {
        const partKey = pt.gi >= 0 ? `${assetName}#${pt.gi}` : assetName;
        if (pt.sig === "surf") {
          const B = ensureLmBatch(pt.geo);
          let gid = B.geoIds.get(partKey);
          if (gid === undefined) { gid = B.mesh.addGeometry(pt.geo); B.geoIds.set(partKey, gid); }
          const instId = B.n++;
          B.mesh.addInstance(gid);
          B.mesh.setMatrixAt(instId, lmM);
          B.mesh.setVisibleAt(instId, false);
          const o = instId * 32, d = B.lmBd.data;
          d[o] = fl[0] * NIGHT_LM.flood; d[o + 1] = fl[1] * NIGHT_LM.flood; d[o + 2] = fl[2] * NIGHT_LM.flood; d[o + 3] = 0;
          d[o + 4] = top; d[o + 5] = 0; d[o + 6] = 0; d[o + 7] = 0;
          d[o + 8] = +spec.windows; d[o + 9] = 0; d[o + 10] = 0; d[o + 11] = 0;
          d[o + 12] = 0; d[o + 13] = 0; d[o + 14] = 0; d[o + 15] = 0;
          d[o + 16] = fade; d[o + 17] = 0; d[o + 18] = 0; d[o + 19] = 0;
          B.lmBd.tex.needsUpdate = true;
          instIds.push(instId);
        } else {
          const tb = ensureTrimBatch(pt.sig, pt.gm, pt.geo);
          let gid = tb.geoIds.get(partKey);
          if (gid === undefined) { gid = tb.mesh.addGeometry(pt.geo); tb.geoIds.set(partKey, gid); }
          const instId = tb.n++;
          tb.mesh.addInstance(gid);
          tb.mesh.setMatrixAt(instId, lmM);
          tb.mesh.setVisibleAt(instId, false);
          const o = instId * 32, td = tb.lmBd.data;
          td[o] = fl[0] * NIGHT_LM.flood; td[o + 1] = fl[1] * NIGHT_LM.flood; td[o + 2] = fl[2] * NIGHT_LM.flood; td[o + 3] = 0;
          td[o + 4] = top; td[o + 5] = 0; td[o + 6] = 0; td[o + 7] = 0;
          td[o + 8] = +spec.windows; td[o + 9] = 0; td[o + 10] = 0; td[o + 11] = 0;
          td[o + 12] = 0; td[o + 13] = 0; td[o + 14] = 0; td[o + 15] = 0;
          td[o + 16] = fade; td[o + 17] = 0; td[o + 18] = 0; td[o + 19] = 0;
          tb.lmBd.tex.needsUpdate = true;
          trims.push([tb, instId]);
        }
      }
      const part = { level: l, instIds, trims, vis: false, fade, band: null };
      s.parts.set(l, part); s.seen = true; s.key = "";
      if (first && w.levelsOn) lmFades.push({ part, s, t0: performance.now() / 1000 }); else unstand(s);
      return;
    }
    const m = modelMesh(assetName, { lod: true, bare: true, ...(first ? { transparent: true, opacity: 0 } : {}) }), mat = m.material;
    const mats = Array.isArray(mat) ? mat : [mat];
    m.userData.level = l; m.visible = false;
    const part = { level: l, mesh: m, band: null };
    s.parts.set(l, part); s.seen = true; s.key = "";
    if (w.levelsOn) {
      m.material = Array.isArray(mat) ? mat.map((x) => wear(x, w.lodTier !== "clean")) : wear(mat, w.lodTier !== "clean");
      try { s.grp.add(m); if (renderer.extensions?.has("KHR_parallel_shader_compile")) await renderer.compileAsync(m, camera, scene); } catch { /* compiled on first draw instead */ }
    }
    if (w.disposed) return;
    w.markRefl?.(m);
    s.grp.add(m);
    if (first) { if (w.levelsOn) lmFades.push({ mats, s, t0: performance.now() / 1000 }); else unstand(s); if (!w.levelsOn) for (const mt of mats) { mt.opacity = 1; mt.transparent = false; } }
  }
  const lodCfg = { fovY: 0, viewH: 0, tier: "", key: "" };
  function cfgNow() {
    const fovY = (camera.fov * Math.PI) / 180, viewH = w.viewH || renderer.domElement.clientHeight || 900;
    if (lodCfg.fovY !== fovY || lodCfg.viewH !== viewH || lodCfg.tier !== w.lodTier) Object.assign(lodCfg, { fovY, viewH, tier: w.lodTier, minD: 30, key: `${fovY}|${viewH}|${w.lodTier}` });
    return lodCfg;
  }
  return {
    update() { lightTick(scene, camera.position, !!w.chain); }, // landmark accent lights at night (none in the clean look)
    draw() {
      if (lodObjs.length || lms.length) {
        cfgNow();
        for (const o of lodObjs) lodUpdate(o, camera, lodCfg);
        if (lms.length) lmLod(lodCfg);
      }
    },
    setDay({ lit }) { LM_NIGHT.value = lit; }, // (floodlights with the lamps: systems/sky.js lit)
    levels() { for (const s of lms) s.key = ""; },
    lodTier() {
      if (lmBatch) lmBatch.mesh.material = wear(lmBatch.mat0, w.lodTier !== "clean");
      for (const tb of trimBatches.values()) tb.mesh.material = wear(tb.mat0, w.lodTier !== "clean");
    },
    dispose() {
      if (lmBatch) { scene.remove(lmBatch.mesh); lmBatch.mesh.dispose(); lmBatch.lmBd.tex.dispose(); freeBatch(lmBatch.mesh, lmBatch.lmBd); lmBatch.mat0.dispose(); lmBatch = null; }
      for (const tb of trimBatches.values()) { scene.remove(tb.mesh); tb.mesh.dispose(); tb.lmBd.tex.dispose(); freeBatch(tb.mesh, tb.lmBd); tb.mat0.dispose(); }
      trimBatches.clear();
    },
  };
} });

// --- landmarks drawn from primitives where the data names them (original silhouettes, not copies of photographs) --
/** A kit model with its LOD levels (look/lod.js; a plain Mesh when it has one level): a Group of one mesh per level,
 * lodUpdate() shows the level(s) of the camera's distance and sets their crossfade. */
function lodObject(name) {
  const e = lodEntry(name), a = getAsset(name);
  if (!e) return new Mesh(a.geometry, a.material);
  const g = new Group();
  const parts = e.lods.map((l) => { const x = l.level ? getAsset(`${name}@${l.level}`) : a, m = new Mesh(x.geometry, x.material); dress(m); m.castShadow = m.receiveShadow = true; m.userData.level = l.level; g.add(m); return m; });
  g.userData.lod = { e, parts, key: "" };
  return g;
}
const lodV = new Vector3();
/** cfg = {fovY, viewH, tier, key}: the bands are recomputed when the key changes. */
function lodUpdate(o, camera, cfg) {
  const L = o.userData.lod;
  if (L.key !== cfg.key) {
    L.key = cfg.key;
    const bands = lodBands(L.e, cfg);
    for (const m of L.parts) {
      const b = (m.userData.band = bands.find((x) => x.level === m.userData.level) || null), n = m.geometry.attributes.position.count;
      if (!b) continue;
      const f = lodFade(b);
      let attr = m.geometry.attributes.lodF;
      if (!attr || attr.count !== n) { attr = new BufferAttribute(new Float32Array(n * 4), 4); m.geometry.setAttribute("lodF", attr); }
      for (let i = 0; i < n; i++) attr.array.set(f, i * 4);
      attr.needsUpdate = true;
    }
  }
  const d = camera.position.distanceTo(o.getWorldPosition(lodV));
  for (const m of L.parts) { const b = m.userData.band; m.visible = !!b && d >= b.from * 0.9 - 1 && d < b.to * 1.1 + 1; }
}

function landmarkModels(C, ground) {
  const parts = [], by = (re) => (C.landmarks || []).find((l) => re.test(l.name));
  const at = (l, list) => { const g = ground(l.x, l.y); for (const [geom, c, m] of list) parts.push([geom, c, new Matrix4().makeTranslation(l.x, g, -l.y).multiply(m || new Matrix4())]); };
  const tower = (stone, roof) => [ // a small three-tier tower on a round islet
    [new CylinderGeometry(7, 8, 0.8, 18), "#7f8f62", M(0, 0.3, 0)],
    [box(4.4, 3.2, 4.4), stone, M(0, 2.3, 0)], [box(3.6, 2.6, 3.6), stone, M(0, 5.2, 0)], [box(2.6, 2.2, 2.6), stone, M(0, 7.6, 0)],
    [new ConeGeometry(2.4, 1.4, 4), roof, M(0, 9.4, 0, 0, Math.PI / 4)], [box(1.2, 1.6, 4.5), "#3c3a34", M(0, 1.6, 0)], [box(4.5, 1.6, 1.2), "#3c3a34", M(0, 1.6, 0)],
  ];
  // (only where landmarks.json has no row for the place: a row is drawn by its tier-A model or landmarks.js shapes)
  const shaped = (l) => l && C.lmRows?.some((r) => r.wd && r.wd === l.wiki);
  const tr = by(/^Tháp Rùa$/);
  if (tr && !shaped(tr)) at(tr, tower("#d9cfb4", "#8e8a78"));
  const bt = by(/^Chợ Bến Thành$/);
  if (bt && !shaped(bt)) at(bt, [ // the market's clock tower
    [box(6, 14, 6), "#efe2bc", M(0, 7, 0)], [box(7, 1, 7), "#d9c690", M(0, 14.4, 0)], [box(4.6, 4.5, 4.6), "#efe2bc", M(0, 17, 0)],
    ...[0, 1, 2, 3].map((k) => [new CylinderGeometry(1.4, 1.4, 0.2, 18).rotateX(Math.PI / 2), "#fbfbf2", M(Math.sin((k * Math.PI) / 2) * 2.35, 17, Math.cos((k * Math.PI) / 2) * 2.35, 0, (k * Math.PI) / 2)]),
    [new ConeGeometry(3.6, 2.4, 4), "#a8462a", M(0, 20.4, 0, 0, Math.PI / 4)],
  ]);
  for (const re of [/^Nhà thờ Đức Bà/, /^Nhà thờ Lớn$/]) { // twin bell towers of the cathedrals
    const c = by(re);
    if (c && !shaped(c)) at(c, [-1, 1].flatMap((s) => [[box(6, 30, 6), re.source.includes("Đức") ? "#b8644a" : "#9a958a", M(s * 9, 15, 0)], [new ConeGeometry(4.3, 13, 4), "#4f5a62", M(s * 9, 36.5, 0, 0, Math.PI / 4)]]).concat([[box(12, 18, 7), re.source.includes("Đức") ? "#b8644a" : "#9a958a", M(0, 9, 0)]]));
  }
  // Cầu Rồng: a golden dragon arching from the data's "Dragon's Tail" point to its "Dragon's Head" point
  const head = by(/^Dragon's Head$/), tail = by(/^Dragon's Tail$/);
  if (head && tail && !C.lmRows?.some((r) => r.wd === "Q5305270")) {
    const pts = [];
    for (let k = 0; k <= 60; k++) {
      const f = k / 60, x = tail.x + (head.x - tail.x) * f, y = tail.y + (head.y - tail.y) * f;
      pts.push(new Vector3(x, ground(x, y) + 9 + Math.abs(Math.sin(f * Math.PI * 4.5)) * 16 * Math.sin(f * Math.PI * 0.95 + 0.1), -y));
    }
    parts.push([new TubeGeometry(new CatmullRomCurve3(pts), 160, 1.6, 8), "#d9a521"]);
    const hd = new Vector3(head.x, ground(head.x, head.y) + 14, -head.y), dir = Math.atan2(head.x - tail.x, -(head.y - tail.y));
    parts.push([new SphereGeometry(3.2, 12, 10), "#d9a521", M(hd.x, hd.y, hd.z, 0, dir, 0, 1, 0.8, 1.5)], [new ConeGeometry(0.8, 3, 6), "#b3801a", M(hd.x, hd.y + 3, hd.z, -0.5, dir)]);
  }
  for (const r of C.memorials || []) at(r, memorialParts(r));
  for (const r of C.statues || []) at(r, statue(r)); // (owner 2026-12-06: Lý Thái Tổ, Trần Hưng Đạo, … on their plinths)
  return parts.length ? merge(parts) : null;
}

/** A statue (landmarks.json "Tượng …" rows, tier C: no model, no OSM outline) on a granite plinth: a robed standing
 *  figure from primitives (our own silhouette, not a likeness), bronze, or white stone for a sacred one (Phật, Quan Âm,
 *  Đức Mẹ, Bồ Tát, Thánh); turned by its id (OSM gives no facing). (mode.js C.statues: not the dove, not the rice ear.) */
export function statue(r) {
  // (bronze with its green patina, lit parts a shade lighter so the form reads at a distance; white stone for a sacred one)
  const sacred = /Phật|Quan Âm|Đức Mẹ|Đức Bà|Bồ Tát|Thánh/i.test(r.name);
  const [c, hi, lo] = sacred ? ["#e6e2d6", "#f4f1ea", "#c9c4b6"] : ["#4f5a44", "#6f7d5f", "#363d2e"], g = "#8d8a84", s = 1.9, y = 4.65;
  let h = 0; for (const ch of String(r.id || r.name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  // a "Tượng đài" (a monument: Lý Thái Tổ's figure is 4.6 m on its plinth) at full size; any other "Tượng" (a churchyard's
  // Đức Mẹ, a memorial figure) at half (OSM gives no height: never drawn larger than such a statue is)
  const k = /^Tượng đài/i.test(r.name) ? 1 : 0.5;
  const yaw = (h % 360) * (Math.PI / 180), R = new Matrix4().makeRotationY(yaw).scale(new Vector3(k, k, k)), P = (m) => R.clone().multiply(m);
  const cyl = (r0, r1, l, n = 12) => new CylinderGeometry(r0 * s, r1 * s, l * s, n), ball = (r0) => new SphereGeometry(r0 * s, 12, 9);
  // a limb from (x, y, z) (figure units) leaning a radians forward from upright, l long: its middle, and its far end
  const limb = (x, yy, z, a, l) => [[x, yy + Math.cos(a) * l / 2, z + Math.sin(a) * l / 2], [x, yy + Math.cos(a) * l, z + Math.sin(a) * l]];
  const at = (p, rx = 0, rz = 0) => P(M(p[0] * s, y + p[1] * s, p[2] * s, rx, 0, rz));
  const [ua, el] = limb(0.3, 1.95, 0.02, 0.75, 0.52), [fa, hand] = limb(el[0], el[1], el[2], 0.35, 0.46); // the right arm raised ahead
  return [
    // the plinth: a step, the block with a darker plaque on its face, a cornice
    [box(5, 0.5, 5), g, P(M(0, 0.25, 0))], [box(3.4, 3.8, 3.4), "#9a958c", P(M(0, 2.4, 0))], [box(1.7, 1.0, 0.06), "#6d6962", P(M(0, 2.8, 1.72))],
    [box(3.9, 0.35, 3.9), g, P(M(0, 4.47, 0))],
    // the figure (our own robed silhouette, not a likeness), about 2.6 × s tall, facing +z
    [cyl(0.29, 0.46, 1.4, 16), c, at([0, 0.7, 0])], // robe
    [cyl(0.31, 0.31, 0.09, 16), lo, at([0, 1.42, 0])], // sash
    [cyl(0.26, 0.3, 0.52, 14), c, at([0, 1.72, 0])], // torso
    [ball(0.15), hi, at([-0.28, 1.94, 0])], [ball(0.15), hi, at([0.28, 1.94, 0])], // shoulders
    [cyl(0.08, 0.09, 0.12, 8), c, at([0, 2.04, 0])], [ball(0.15), hi, P(M(0, y + 2.22 * s, 0, 0, 0, 0, 1, 1.15, 1))], // neck, head
    ...(sacred ? [] : [[cyl(0.11, 0.15, 0.15, 12), lo, at([0, 2.43, 0])]]), // a hat
    [cyl(0.07, 0.085, 0.55, 8), c, at([-0.33, 1.68, 0], 0, 0.1)], [cyl(0.06, 0.075, 0.5, 8), c, at([-0.36, 1.2, 0.07], -0.2)], [ball(0.07), hi, at([-0.37, 0.93, 0.12])], // the left arm down
    [cyl(0.07, 0.085, 0.52, 8), hi, at(ua, 0.75)], [cyl(0.06, 0.075, 0.46, 8), hi, at(fa, 0.35)], [ball(0.07), hi, at(hand)], // the right arm raised ahead
  ];
}
