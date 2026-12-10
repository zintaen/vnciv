// real3: ground cover near the camera on the country layer: rice by stage on paddies and northern terraces, grass,
// weeds and reeds, GPU-instanced (one InstancedMesh per model and level). What grows where is data: spawn.json
// country.cover (classes, stage, slope, region → catalog ids, density, radius); the models are the catalog's
// (visualOf → the kit's "cover" pack, foliage material with wind). Deterministic: the plants of a world cell come
// from its hash, so the same ground grows the same plants when you come back. The ground shader's paddies read as
// canopy past `uCover` (ground.js), so the field goes on where the instances stop.
//
//   const cv = createCover(world, stream);  cv.update(px, py) every frame;  cv.setStage("ripe");  cv.dispose()
import { BufferAttribute, BufferGeometry, Color, Group, InstancedMesh, Mesh, MeshLambertMaterial } from "../../vendor/three/three.module.js";
import { countryRules, loadCatalog, loadDomain, visualOf } from "../../core/entities.js";
import { getAsset, levelsOf, loadPack, needLevel } from "./assets.js";
import { GROUND, groundAttrs, groundMaterial } from "./ground.js";

/** Around the player: no plants within `clear` m, heights scaled from `low` at r0 to full at r1 (cover.test.mjs: within
 * 6 m no plant taller than 0.6 × a 1.6 m eye). */
/** The country class a city park's lawn counts as (country.json classes: 6 grass; spawn.json cover: the grass kind). */
export const PARK_CLS = 6;
export const EYE = { clear: 1.5, low: 0.4, r0: 3, r1: 10 };
/** A stable draw 0..1 of an integer cell and a salt. */
export const h2 = (i, j, s = 0) => {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(j + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(s + 0x165667b1, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
};
/** A weighted pick from [[id, w]…] by u in 0..1 (null = none). */
export const pickW = (list, u) => {
  let s = 0; for (const [, w] of list || []) s += w;
  let t = u * s; for (const [id, w] of list || []) { if ((t -= w) < 0) return id; }
  return null;
};

/**
 * Plan the cover around (px, py) (scene metres, x east, y north). probe: {cls(x, y) → class id | null, h(x, y) →
 * ground m | null, region(x, y) → vehmix region | null}. → Map(model → [[x, y, z, yaw, height scale]…]). Pure; node-tested.
 */
export function planCover(rules, probe, px, py, { stage = "grow", model = (id) => id } = {}) {
  const out = new Map(), R0 = rules.radius_m?.desk ?? 30, h0 = probe.h(px, py), zp = h0 == null ? null : h0 + (probe.dz ? probe.dz(px, py) : 0);
  const add = (m, x, y, z, yaw, sy = 1) => { if (!m) return; (out.get(m) || out.set(m, []).get(m)).push([x, y, z, yaw, sy]); };
  for (const k of rules.kinds || []) {
    const R = k.radius_m?.desk ?? R0, cls = new Set(k.classes || []);
    const fit = (x, y) => {
      if (probe.off?.(x, y) || !cls.has(probe.cls(x, y))) return null;
      const z = probe.h(x, y); if (z == null) return null;
      if (k.slope_min) { const zx = probe.h(x + 3, y), zy = probe.h(x, y + 3); if (zx == null || zy == null || Math.hypot(zx - z, zy - z) / 3 < k.slope_min) return null; }
      if (k.regions && !k.regions.includes(probe.region(x, y))) return null;
      return z + (probe.dz ? probe.dz(x, y) : 0); // (real3: on a terrace's tread)
    };
    if (k.layout === "grid") {
      const g = k.grid_m || 2, list = k.by_stage?.[stage] || [];
      if (!list.length) continue;
      for (let j = Math.floor((py - R) / g); j <= Math.ceil((py + R) / g); j++) for (let i = Math.floor((px - R) / g); i <= Math.ceil((px + R) / g); i++) {
        const x = (i + 0.5) * g, y = (j + 0.5) * g;
        if ((x - px) ** 2 + (y - py) ** 2 > R * R) continue;
        const z = fit(x, y); if (z == null) continue;
        // a plot of ~24 × 16 m shares one pick (a cut plot next to a standing one, as in a harvest)
        // (shorter towards the ring's edge: the field runs on into the ground's painted canopy, no wall of plants)
        // and lower around the player (EYE: never a wall of blades in front of the eye; none within 1.5 m: a bund)
        const r = Math.hypot(x - px, y - py);
        if (r < EYE.clear) continue;
        const up = r < EYE.r1 && zp != null ? Math.min(1, Math.max(0.25, 1 - (z - zp) / 1.6)) : 1; // (a tread above the feet, uphill: lower still, its blades are nearer the eye)
        add(model(pickW(list, h2(Math.floor(x / 24), Math.floor(y / 16), 7))), x, y, z, 0, up * Math.max(0.3, Math.min(1, (R - r) / (0.3 * R), EYE.low + (1 - EYE.low) * Math.min(1, Math.max(0, (r - EYE.r0) / (EYE.r1 - EYE.r0))))));
      }
    } else {
      const c = k.cell_m || 1.5, d = k.density ?? 0.5;
      for (let j = Math.floor((py - R) / c); j <= Math.ceil((py + R) / c); j++) for (let i = Math.floor((px - R) / c); i <= Math.ceil((px + R) / c); i++) {
        const x = (i + h2(i, j, 1)) * c, y = (j + h2(i, j, 2)) * c, r = Math.hypot(x - px, y - py);
        if (r > R || h2(i, j, 3) > d * (1 - (r / R) ** 2)) continue; // (thinning out towards the edge: no hard ring)
        const z = fit(x, y); if (z == null) continue;
        add(model(pickW(k.pick, h2(i, j, 4))), x, y, z, h2(i, j, 5) * 6.283);
      }
    }
  }
  return out;
}

/**
 * real3: the terraces as ground (the cover kind with `steps`: its classes, regions and slope_min say where): the ground
 * rises to the next step_m contour, a level tread then a riser, never below the tiles' ground (dz 0..step_m), faded out
 * towards radius (r0, r1: no ledge at the edge). probe as planCover's (h: the tiles' ground). → m. Pure; node-tested.
 */
export function terraceDz(k, probe, x, y, r = 0, R = Infinity) {
  if (!k?.steps || r >= R) return 0;
  const z = probe.h(x, y); if (z == null || probe.off?.(x, y) || !k.classes.includes(probe.cls(x, y))) return 0;
  const zx = probe.h(x + 3, y), zy = probe.h(x, y + 3);
  if (zx == null || zy == null || Math.hypot(zx - z, zy - z) / 3 < k.slope_min) return 0;
  if (k.regions && !k.regions.includes(probe.region(x, y))) return 0;
  const s = k.steps.step_m, f = R === Infinity ? 1 : 1 - Math.min(1, Math.max(0, (r - 0.75 * R) / (0.25 * R)));
  return (Math.ceil(z / s) * s - z) * f;
}

export function createCover(world, stream, { half = () => 0, kick = null, budgetMs = 2.5 } = {}) {
  const root = new Group(); root.name = "cover"; world.scene.add(root);
  let rules = null, stage = "grow", want = null, dead = false, ready = false, lod1 = 12;
  let lastEmit = null, emitDirty = false;
  const CHUNK_M = 12, TERR_CHUNK_M = 24;
  const meshes = new Map(); // key (model@level) → InstancedMesh
  const coverChunks = new Map(); // "ci,cj" → { ci, cj, dirty, stage, count, mIdx, data }
  const terrChunks = new Map(); // "ti,tj" → { ti, tj, dirty, mesh }
  const R = () => rules?.radius_m?.desk ?? 30;
  const Rmax = () => { let m = R(); for (const k of rules?.kinds || []) m = Math.max(m, k.radius_m?.desk ?? R()); return m; };
  const M = 200, base = new URL("data/catalog/", document.baseURI).href;
  let kindCls = [], kindR = [], kindDens = [];
  const models = [], modelMap = new Map(); // model string → index in models
  const modelIdx = (id) => {
    const name = id ? visualOf(id)?.model || null : null;
    if (!name) return -1;
    let i = modelMap.get(name);
    if (i === undefined) {
      i = models.length;
      models.push({ name, name1: `${name}@1`, hasLod1: levelsOf(name).includes(1) });
      modelMap.set(name, i);
    }
    return i;
  };
  Promise.all([loadCatalog({ base }), loadDomain("flora", { base }), loadPack("cover")]).then(([, , pack]) => {
    if (dead) return;
    rules = countryRules()?.cover || null; ready = !!rules && pack.size > 0; // (no pack: no plants, the paddies stay canopy)
    lod1 = rules?.lod1_m ?? 12;
    if (ready) {
      kindCls = (rules.kinds || []).map((k) => new Set(k.classes || []));
      kindR = (rules.kinds || []).map((k) => k.radius_m?.desk ?? R());
      kindDens = (rules.kinds || []).map((k) => k.density ?? 0.5);
      GROUND.uCover.value = R(); lastEmit = null; emitDirty = true;
      if (want) api.update(...want);
      kick?.(); // (the player may stand still: no update comes)
    }
  }).catch((e) => console.warn("game: cover", e));
  // scene metres → map units (stream.F.toM inlined, one coordinate each: no array per probe, thousands a re-plan)
  const mX = (x, y) => { const f = stream.F; return stream.frame.x + (f.a * x + f.b * y + f.tx) / M; };
  const mY = (x, y) => { const f = stream.F; return stream.frame.y - (f.c * x + f.d * y + f.ty) / M; };
  // inside the scene square: a city park's lawn grows the grass kind (PARK_CLS) on the diorama's ground
  const inSq = (x, y) => { const hf = half(); return Math.abs(x) < hf && Math.abs(y) < hf; }, park = stream.inPark;
  const memo = new Map();
  const probe = {
    cls: (x, y) => (inSq(x, y) ? (park && park(x, y) != null ? PARK_CLS : null) : stream.classAt(mX(x, y), mY(x, y))),
    h: (x, y) => (inSq(x, y) ? (park ? park(x, y) : null) : (stream.heightRaw || stream.heightAt)(x, y)), // (the tiles' ground: the terraces' steps are added where planted)
    region: (x, y) => stream.regionAt?.(mX(x, y), mY(x, y)) ?? null,
    // inside the scene square (the diorama's own ground) or on a street tile's road or building: none (4 m cells, memo)
    off: (x, y) => {
      if (inSq(x, y)) return !park; // (a desktop's parks: cls and h above)
      const d = stream.detail; if (!d) return false;
      const k = Math.floor(x / 4) * 65536 + Math.floor(y / 4);
      if (!memo.has(k)) memo.set(k, !!(d.hit(x, y, 2) || d.nearRoad(x, y, 4)));
      return memo.get(k);
    },
  };
  probe.dz = (x, y) => api.dz(x, y);
  function mesh(name, n) {
    let m = meshes.get(name);
    if (m && m.instanceMatrix.count >= n) return m;
    const a = getAsset(name);
    if (!a) return null;
    if (m) { root.remove(m); m.dispose(); }
    m = new InstancedMesh(a.geometry, a.material, Math.max(64, Math.ceil(n * 1.3)));
    if (a.depth) m.customDepthMaterial = a.depth;
    m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; m.count = 0; m.name = name;
    meshes.set(name, m); root.add(m);
    return m;
  }

  // --- spatially chunked cover cells (incremental dirty ring with per-frame budget) ------------------------------
  const scratchM = [], scratchD = [];
  function buildCoverChunk(ch) {
    scratchM.length = 0; scratchD.length = 0;
    const xMin = ch.ci * CHUNK_M, xMax = xMin + CHUNK_M, yMin = ch.cj * CHUNK_M, yMax = yMin + CHUNK_M;
    const kinds = rules.kinds || [];
    for (let ki = 0; ki < kinds.length; ki++) {
      const k = kinds[ki], cls = kindCls[ki];
      const fit = (x, y) => {
        if (probe.off?.(x, y) || !cls.has(probe.cls(x, y))) return null;
        const z = probe.h(x, y); if (z == null) return null;
        if (k.slope_min) { const zx = probe.h(x + 3, y), zy = probe.h(x, y + 3); if (zx == null || zy == null || Math.hypot(zx - z, zy - z) / 3 < k.slope_min) return null; }
        if (k.regions && !k.regions.includes(probe.region(x, y))) return null;
        return z + (probe.dz ? probe.dz(x, y) : 0);
      };
      if (k.layout === "grid") {
        const g = k.grid_m || 2, list = k.by_stage?.[stage] || [];
        if (!list.length) continue;
        const i0 = Math.floor(xMin / g - 0.5), i1 = Math.ceil(xMax / g - 0.5);
        const j0 = Math.floor(yMin / g - 0.5), j1 = Math.ceil(yMax / g - 0.5);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const x = (i + 0.5) * g, y = (j + 0.5) * g;
          if (x < xMin || x >= xMax || y < yMin || y >= yMax) continue;
          const z = fit(x, y); if (z == null) continue;
          const mi = modelIdx(pickW(list, h2(Math.floor(x / 24), Math.floor(y / 16), 7)));
          if (mi < 0) continue;
          scratchM.push(mi);
          scratchD.push(x, y, z, 0, -1, ki);
        }
      } else {
        const c = k.cell_m || 1.5, d = kindDens[ki];
        const i0 = Math.floor(xMin / c), i1 = Math.floor((xMax - 1e-9) / c);
        const j0 = Math.floor(yMin / c), j1 = Math.floor((yMax - 1e-9) / c);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const x = (i + h2(i, j, 1)) * c, y = (j + h2(i, j, 2)) * c;
          if (x < xMin || x >= xMax || y < yMin || y >= yMax) continue;
          const u3 = h2(i, j, 3);
          if (u3 > d) continue;
          const z = fit(x, y); if (z == null) continue;
          const mi = modelIdx(pickW(k.pick, h2(i, j, 4)));
          if (mi < 0) continue;
          scratchM.push(mi);
          scratchD.push(x, y, z, h2(i, j, 5) * 6.283, u3, ki);
        }
      }
    }
    ch.count = scratchM.length;
    ch.mIdx = ch.count ? new Int16Array(scratchM) : null;
    ch.data = ch.count ? new Float64Array(scratchD) : null;
    ch.stage = stage;
    ch.dirty = false;
  }

  function stepCover(px, py, deadline, allowOne = true) {
    const Rm = Rmax(), evictR = Rm + CHUNK_M * 1.5;
    const ci0 = Math.floor((px - Rm) / CHUNK_M), ci1 = Math.floor((px + Rm) / CHUNK_M);
    const cj0 = Math.floor((py - Rm) / CHUNK_M), cj1 = Math.floor((py + Rm) / CHUNK_M);
    for (const [key, ch] of coverChunks) {
      const x0 = ch.ci * CHUNK_M, y0 = ch.cj * CHUNK_M;
      const dx = Math.max(x0 - px, 0, px - (x0 + CHUNK_M)), dy = Math.max(y0 - py, 0, py - (y0 + CHUNK_M));
      if (Math.abs((ch.ci + 0.5) * CHUNK_M - px) > evictR || Math.abs((ch.cj + 0.5) * CHUNK_M - py) > evictR || (ch.dirty && dx * dx + dy * dy > Rm * Rm)) {
        coverChunks.delete(key);
      }
    }
    const dirty = [];
    for (let cj = cj0; cj <= cj1; cj++) for (let ci = ci0; ci <= ci1; ci++) {
      const x0 = ci * CHUNK_M, y0 = cj * CHUNK_M;
      const dx = Math.max(x0 - px, 0, px - (x0 + CHUNK_M)), dy = Math.max(y0 - py, 0, py - (y0 + CHUNK_M));
      if (dx * dx + dy * dy > Rm * Rm) continue;
      const key = `${ci},${cj}`;
      let ch = coverChunks.get(key);
      if (!ch) { ch = { ci, cj, dirty: true, stage: null, count: 0, mIdx: null, data: null }; coverChunks.set(key, ch); }
      else if (ch.stage !== stage) ch.dirty = true;
      if (ch.dirty) dirty.push({ ch, d2: dx * dx + dy * dy });
    }
    if (!dirty.length) return { built: 0, remaining: 0 };
    dirty.sort((a, b) => a.d2 - b.d2);
    memo.clear();
    let built = 0;
    for (let i = 0; i < dirty.length; i++) {
      if (i > 0 && performance.now() >= deadline) break;
      if (i === 0 && !allowOne && performance.now() >= deadline) break;
      buildCoverChunk(dirty[i].ch);
      built++;
    }
    return { built, remaining: dirty.length - built };
  }

  // Reusable per-model-name typed buffers (5 floats per instance: x, z, -y, yaw, sy)
  const buckets = new Map();
  const bucket = (name) => {
    let b = buckets.get(name);
    if (!b) { b = { arr: new Float32Array(256 * 5), len: 0 }; buckets.set(name, b); }
    return b;
  };
  function emitInstances(px, py) {
    const Rm = Rmax();
    const h0 = probe.h(px, py), zp = h0 == null ? null : h0 + (probe.dz ? probe.dz(px, py) : 0);
    for (const b of buckets.values()) b.len = 0;
    const needLod1 = models.map((m) => m.hasLod1 && needLevel(m.name, 1));
    const ci0 = Math.floor((px - Rm) / CHUNK_M), ci1 = Math.floor((px + Rm) / CHUNK_M);
    const cj0 = Math.floor((py - Rm) / CHUNK_M), cj1 = Math.floor((py + Rm) / CHUNK_M);
    for (let cj = cj0; cj <= cj1; cj++) for (let ci = ci0; ci <= ci1; ci++) {
      const ch = coverChunks.get(`${ci},${cj}`);
      if (!ch || ch.dirty || !ch.count) continue;
      const x0 = ci * CHUNK_M, y0 = cj * CHUNK_M;
      const dxC = Math.max(x0 - px, 0, px - (x0 + CHUNK_M)), dyC = Math.max(y0 - py, 0, py - (y0 + CHUNK_M));
      if (dxC * dxC + dyC * dyC > Rm * Rm) continue;
      const d = ch.data, mIdx = ch.mIdx, n = ch.count;
      for (let q = 0, o = 0; q < n; q++, o += 6) {
        const x = d[o], y = d[o + 1], z = d[o + 2], yaw = d[o + 3], u3 = d[o + 4], ki = d[o + 5];
        const Rk = kindR[ki], Rk2 = Rk * Rk, dx = x - px, dy = y - py, r2 = dx * dx + dy * dy;
        if (r2 > Rk2) continue;
        const r = Math.sqrt(r2);
        let sy;
        if (u3 < 0) {
          if (r < EYE.clear) continue;
          const up = r < EYE.r1 && zp != null ? Math.min(1, Math.max(0.25, 1 - (z - zp) / 1.6)) : 1;
          sy = up * Math.max(0.3, Math.min(1, (Rk - r) / (0.3 * Rk), EYE.low + (1 - EYE.low) * Math.min(1, Math.max(0, (r - EYE.r0) / (EYE.r1 - EYE.r0)))));
        } else {
          if (u3 > kindDens[ki] * (1 - r2 / Rk2)) continue;
          sy = 1;
        }
        const mi = mIdx[q], mod = models[mi];
        const name = needLod1[mi] && r > lod1 ? mod.name1 : mod.name;
        const b = bucket(name), idx = b.len * 5;
        if (idx + 5 > b.arr.length) {
          const next = new Float32Array(b.arr.length * 2);
          next.set(b.arr);
          b.arr = next;
        }
        b.arr[idx] = x; b.arr[idx + 1] = z; b.arr[idx + 2] = -y; b.arr[idx + 3] = yaw; b.arr[idx + 4] = sy;
        b.len++;
      }
    }
    for (const m of meshes.values()) m.count = 0;
    for (const [name, b] of buckets) {
      if (!b.len) continue;
      const m = mesh(name, b.len); if (!m) continue;
      const arr = m.instanceMatrix.array, src = b.arr;
      for (let i = 0, s = 0, o = 0; i < b.len; i++, s += 5, o += 16) {
        const yaw = src[s + 3], c = Math.cos(yaw), sn = Math.sin(yaw);
        arr[o] = c; arr[o + 1] = 0; arr[o + 2] = -sn; arr[o + 3] = 0;
        arr[o + 4] = 0; arr[o + 5] = src[s + 4]; arr[o + 6] = 0; arr[o + 7] = 0;
        arr[o + 8] = sn; arr[o + 9] = 0; arr[o + 10] = c; arr[o + 11] = 0;
        arr[o + 12] = src[s]; arr[o + 13] = src[s + 1]; arr[o + 14] = src[s + 2]; arr[o + 15] = 1;
      }
      m.count = b.len;
      m.instanceMatrix.needsUpdate = true;
    }
  }

  // real3: the terraced ground near the player (terraceDz), spatially chunked within radius_m (rebuilt incrementally)
  let tAt = null, tmat = null, pal = null;
  const tk = () => rules?.kinds?.find((k) => k.steps) || null, tR = () => tk()?.steps.radius_m.desk ?? 0;
  function buildTerraceChunk(ch, k, R, g, N, TC, paint) {
    const x0 = ch.ti * TC, y0 = ch.tj * TC, P = N + 1, A = N + 2, PA = A + 1;
    const zA = new Float32Array(PA * PA), upA = new Uint8Array(PA * PA);
    for (let vj = 0; vj < PA; vj++) for (let vi = 0; vi < PA; vi++) {
      const x = x0 + (vi - 1) * g, y = y0 + (vj - 1) * g, v = vj * PA + vi;
      const z = stream.heightRaw(x, y) ?? 0, dz = terraceDz(k, probe, x, y, Math.hypot(x - tAt[0], y - tAt[1]), R);
      zA[v] = z + dz + 0.05;
      upA[v] = dz > 0.01 ? 1 : 0;
    }
    const idx = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const aA = (j + 1) * PA + (i + 1), bA = aA + 1, cA = aA + PA, dA = cA + 1;
      if (upA[aA] | upA[bA] | upA[cA] | upA[dA]) {
        const a = j * P + i, b = a + 1, c = a + P, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
    if (ch.mesh) { root.remove(ch.mesh); ch.mesh.geometry.dispose(); ch.mesh = null; }
    ch.dirty = false;
    if (!idx.length) return;
    const clsA = new Uint8Array(A * A);
    for (let cj = 0; cj < A; cj++) for (let ci = 0; ci < A; ci++) {
      clsA[cj * A + ci] = probe.cls(x0 + (ci - 0.5) * g, y0 + (cj - 0.5) * g) ?? 15;
    }
    const at = groundAttrs(clsA, A, 0, paint.W, paint.water);
    // Compute vertex normals over the A×A apron cells so chunk boundaries match the full mesh seamlessly
    const normA = new Float32Array(3 * PA * PA);
    const triN = (a, b, c) => {
      const ax = (a % PA) * g, ay = zA[a], az = -Math.floor(a / PA) * g;
      const bx = (b % PA) * g, by = zA[b], bz = -Math.floor(b / PA) * g;
      const cx = (c % PA) * g, cy = zA[c], cz = -Math.floor(c / PA) * g;
      const cbx = cx - bx, cby = cy - by, cbz = cz - bz;
      const abx = ax - bx, aby = ay - by, abz = az - bz;
      const nx = cby * abz - cbz * aby, ny = cbz * abx - cbx * abz, nz = cbx * aby - cby * abx;
      normA[3 * a] += nx; normA[3 * a + 1] += ny; normA[3 * a + 2] += nz;
      normA[3 * b] += nx; normA[3 * b + 1] += ny; normA[3 * b + 2] += nz;
      normA[3 * c] += nx; normA[3 * c + 1] += ny; normA[3 * c + 2] += nz;
    };
    for (let cj = 0; cj < A; cj++) for (let ci = 0; ci < A; ci++) {
      const a = cj * PA + ci, b = a + 1, c = a + PA, d = c + 1;
      if (upA[a] | upA[b] | upA[c] | upA[d]) { triN(a, b, c); triN(b, d, c); }
    }
    const pos = new Float32Array(3 * P * P), col = new Float32Array(3 * P * P), norm = new Float32Array(3 * P * P);
    const lu = new Uint8Array(4 * P * P), gw0 = new Uint8Array(4 * P * P), gw1 = new Uint8Array(4 * P * P);
    for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) {
      const v = j * P + i, v3 = 3 * v, v4 = 4 * v;
      const vA = (j + 1) * PA + (i + 1), vA3 = 3 * vA, vA4 = 4 * vA;
      pos[v3] = x0 + i * g; pos[v3 + 1] = zA[vA]; pos[v3 + 2] = -(y0 + j * g);
      const c3 = 3 * clsA[(j + 1) * A + (i + 1)];
      col[v3] = pal[c3]; col[v3 + 1] = pal[c3 + 1]; col[v3 + 2] = pal[c3 + 2];
      const nx = normA[vA3], ny = normA[vA3 + 1], nz = normA[vA3 + 2], nl = Math.hypot(nx, ny, nz);
      if (nl > 0) { norm[v3] = nx / nl; norm[v3 + 1] = ny / nl; norm[v3 + 2] = nz / nl; } else norm[v3 + 1] = 1;
      for (let q = 0; q < 4; q++) { lu[v4 + q] = at.lu[vA4 + q]; gw0[v4 + q] = at.w0[vA4 + q]; gw1[v4 + q] = at.w1[vA4 + q]; }
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(pos, 3));
    geo.setAttribute("color", new BufferAttribute(col, 3));
    geo.setAttribute("normal", new BufferAttribute(norm, 3));
    geo.setAttribute("lu", new BufferAttribute(lu, 4, true));
    geo.setAttribute("gw0", new BufferAttribute(gw0, 4, true));
    geo.setAttribute("gw1", new BufferAttribute(gw1, 4, true));
    geo.setIndex(idx);
    tmat ??= groundMaterial(new MeshLambertMaterial({ vertexColors: true }), paint.W.rows, true);
    const m = new Mesh(geo, tmat); m.receiveShadow = true; m.name = "terraces"; root.add(m);
    ch.mesh = m;
  }

  function stepTerraces(px, py, deadline) {
    const k = tk(), R = tR();
    if (!k || !R) return { built: 0, remaining: 0 };
    const g = k.steps.grid_m.desk, N = Math.max(1, Math.round(TERR_CHUNK_M / g)), TC = N * g;
    const cx = Math.round(px / g) * g, cy = Math.round(py / g) * g;
    const paint = stream.groundPaint?.(mX(cx, cy), mY(cx, cy));
    if (!paint) return { built: 0, remaining: 0 };
    if (!pal) {
      const c3 = new Color();
      pal = new Float32Array(3 * 256);
      for (let c = 0; c < 256; c++) { c3.set(paint.color(c)); pal[3 * c] = c3.r; pal[3 * c + 1] = c3.g; pal[3 * c + 2] = c3.b; }
    }
    if (!tAt || Math.hypot(px - tAt[0], py - tAt[1]) >= R / 4 || tAt[2] !== stage) {
      const wasNull = !tAt;
      tAt = [cx, cy, stage];
      if (wasNull) { for (const ch of coverChunks.values()) ch.dirty = true; emitDirty = true; }
      for (const ch of terrChunks.values()) {
        const x0 = ch.ti * TC, y0 = ch.tj * TC;
        const fx = Math.max(Math.abs(x0 - cx), Math.abs(x0 + TC - cx)), fy = Math.max(Math.abs(y0 - cy), Math.abs(y0 + TC - cy));
        if (Math.hypot(fx, fy) > 0.75 * R) ch.dirty = true;
      }
    }
    for (const [key, ch] of terrChunks) {
      const x0 = ch.ti * TC, y0 = ch.tj * TC;
      const dx = Math.max(x0 - tAt[0], 0, tAt[0] - (x0 + TC)), dy = Math.max(y0 - tAt[1], 0, tAt[1] - (y0 + TC));
      if (dx * dx + dy * dy >= R * R) {
        if (ch.mesh) { root.remove(ch.mesh); ch.mesh.geometry.dispose(); }
        terrChunks.delete(key);
      }
    }
    const ti0 = Math.floor((tAt[0] - R) / TC), ti1 = Math.floor((tAt[0] + R) / TC);
    const tj0 = Math.floor((tAt[1] - R) / TC), tj1 = Math.floor((tAt[1] + R) / TC);
    const dirty = [];
    for (let tj = tj0; tj <= tj1; tj++) for (let ti = ti0; ti <= ti1; ti++) {
      const x0 = ti * TC, y0 = tj * TC;
      const dxT = Math.max(x0 - tAt[0], 0, tAt[0] - (x0 + TC)), dyT = Math.max(y0 - tAt[1], 0, tAt[1] - (y0 + TC));
      if (dxT * dxT + dyT * dyT >= R * R) continue;
      const key = `${ti},${tj}`;
      let ch = terrChunks.get(key);
      if (!ch) { ch = { ti, tj, dirty: true, mesh: null }; terrChunks.set(key, ch); }
      if (ch.dirty) {
        const dx = Math.max(x0 - px, 0, px - (x0 + TC)), dy = Math.max(y0 - py, 0, py - (y0 + TC));
        dirty.push({ ch, d2: dx * dx + dy * dy });
      }
    }
    if (!dirty.length) return { built: 0, remaining: 0 };
    dirty.sort((a, b) => a.d2 - b.d2);
    let built = 0;
    for (let i = 0; i < dirty.length; i++) {
      if (i > 0 && performance.now() >= deadline) break;
      buildTerraceChunk(dirty[i].ch, k, R, g, N, TC, paint);
      built++;
    }
    return { built, remaining: dirty.length - built };
  }

  const api = {
    root,
    /** The terraces' rise at scene metres (x, y) near the player (0 elsewhere): stream.heightAt adds it. */
    dz(x, y) { return tAt ? terraceDz(tk(), probe, x, y, Math.hypot(x - tAt[0], y - tAt[1]), tR()) : 0; },
    /** Every frame with the player's scene metres: incrementally updates dirty chunks within per-frame budget. */
    update(px, py) {
      want = [px, py];
      if (!ready || dead) return;
      const deadline = performance.now() + budgetMs;
      const terr = stepTerraces(px, py, deadline);
      const cov = stepCover(px, py, deadline, terr.built === 0);
      if (cov.built > 0 || !lastEmit || Math.hypot(px - lastEmit[0], py - lastEmit[1]) >= 3 || emitDirty) {
        emitInstances(px, py);
        lastEmit = [px, py];
        emitDirty = false;
      }
    },
    /** A finer ground tile came in (stream.js build; map units x0, y0, side): mark overlapping chunks dirty where the
     *  player stands (an idle game sends no update), only when it lies under the plants' or the terraces' ring. */
    again(x0, y0, side) {
      if (!want || !ready || dead) return;
      if (side != null) {
        const px = mX(want[0], want[1]), py = mY(want[0], want[1]), r = (Math.max(R(), tR()) + 50) / M;
        if (px < x0 - r || px > x0 + side + r || py < y0 - r || py > y0 + side + r) return;
      }
      memo.clear();
      tAt = null;
      const Rm = Rmax(), pxW = want[0], pyW = want[1];
      for (const [key, ch] of coverChunks) {
        if (side == null) {
          const x0 = ch.ci * CHUNK_M, y0 = ch.cj * CHUNK_M;
          const dx = Math.max(x0 - pxW, 0, pxW - (x0 + CHUNK_M)), dy = Math.max(y0 - pyW, 0, pyW - (y0 + CHUNK_M));
          if (dx * dx + dy * dy <= Rm * Rm) ch.dirty = true;
          else coverChunks.delete(key);
          continue;
        }
        const cx = mX((ch.ci + 0.5) * CHUNK_M, (ch.cj + 0.5) * CHUNK_M);
        const cy = mY((ch.ci + 0.5) * CHUNK_M, (ch.cj + 0.5) * CHUNK_M);
        const pad = CHUNK_M / M;
        if (cx >= x0 - pad && cx <= x0 + side + pad && cy >= y0 - pad && cy <= y0 + side + pad) {
          const x1 = ch.ci * CHUNK_M, y1 = ch.cj * CHUNK_M;
          const dx = Math.max(x1 - pxW, 0, pxW - (x1 + CHUNK_M)), dy = Math.max(y1 - pyW, 0, pyW - (y1 + CHUNK_M));
          if (dx * dx + dy * dy <= Rm * Rm) ch.dirty = true;
          else coverChunks.delete(key);
        }
      }
      for (const ch of terrChunks.values()) {
        if (side == null) { ch.dirty = true; continue; }
        const cx = mX((ch.ti + 0.5) * TERR_CHUNK_M, (ch.tj + 0.5) * TERR_CHUNK_M);
        const cy = mY((ch.ti + 0.5) * TERR_CHUNK_M, (ch.tj + 0.5) * TERR_CHUNK_M);
        const pad = TERR_CHUNK_M / M;
        if (cx >= x0 - pad && cx <= x0 + side + pad && cy >= y0 - pad && cy <= y0 + side + pad) ch.dirty = true;
      }
      emitDirty = true;
      api.update(...want);
      kick?.();
    },
    /** A new scene (another frame): clear cached chunks and re-plan incrementally on the next update. */
    reset() {
      memo.clear(); lastEmit = null; tAt = null; emitDirty = true;
      coverChunks.clear();
      for (const ch of terrChunks.values()) { if (ch.mesh) { root.remove(ch.mesh); ch.mesh.geometry.dispose(); } }
      terrChunks.clear();
      for (const m of meshes.values()) m.count = 0;
    },
    setStage(s) {
      if (s && s !== stage) {
        stage = s;
        const Rm = want ? Rmax() : -1;
        for (const [key, ch] of coverChunks) {
          if (!want) { coverChunks.delete(key); continue; }
          const x0 = ch.ci * CHUNK_M, y0 = ch.cj * CHUNK_M;
          const dx = Math.max(x0 - want[0], 0, want[0] - (x0 + CHUNK_M)), dy = Math.max(y0 - want[1], 0, want[1] - (y0 + CHUNK_M));
          if (dx * dx + dy * dy <= Rm * Rm) ch.dirty = true;
          else coverChunks.delete(key);
        }
        emitDirty = true;
      }
    },
    stats: () => {
      let dirty = 0;
      for (const ch of coverChunks.values()) if (ch.dirty) dirty++;
      for (const ch of terrChunks.values()) if (ch.dirty) dirty++;
      return { meshes: meshes.size, instances: [...meshes.values()].reduce((s, m) => s + m.count, 0), chunks: coverChunks.size, terraceChunks: terrChunks.size, dirty };
    },
    dispose() {
      dead = true; GROUND.uCover.value = 0;
      for (const ch of terrChunks.values()) ch.mesh?.geometry.dispose();
      terrChunks.clear(); coverChunks.clear(); buckets.clear();
      tmat?.dispose();
      for (const m of meshes.values()) m.dispose();
      root.removeFromParent(); meshes.clear();
    },
  };
  return api;
}
