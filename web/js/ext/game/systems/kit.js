// The kit relay (G1.6): the kit near the player, relaid every ~40 m into per-asset instance buffers
// (kput) and rebucketed by distance band and view wedge as the camera moves (kbucket); farSet / farFill keep a static
// mesh's instances within FAR_R of the player; pool: an instanced mesh refilled every frame (vehicles, people,
// animals). The kit houses and blocks are the houses system's (systems/houses.js kitHouse, kitBlock).
import { BatchedMesh, BufferAttribute, BufferGeometry, DynamicDrawUsage, InstancedBufferAttribute, MeshStandardMaterial, Sphere, Vector3 } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { kitPosts } from "../measured/rooted.js";
import { lodBands, lodFade } from "../look/lod.js";
import { track, wear } from "../look/shade.js";
import { KIT_NIGHT, batchTexture, getAsset, lodEntry, lodFull, needLevel, packed, seedAt, varied } from "../assets.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, instanced, FACADE_KIT, KITU, holed, seeThrough, tallProp } from "../world/materials.js";
import { kitHouse, kitBlock, blockCost, hk, kitDy, FRONT_P } from "./houses.js";
import { frontProps, frontKey, frontOrder, FRONT_BODY } from "../world/place.js";
import { POST, THINGS } from "../world/knock.js";
import { ball, byView } from "../world/viewcull.js";
import { byMember } from "../world/cascades.js";
import { free } from "../../../core/util.js";

const batchGeos = new WeakMap(), tmpB = new Sphere();
let rmSlab = new Uint8Array(0), uvSlab = new Float32Array(0), tanSlab = new Int8Array(0), lampSlab = new Float32Array(0);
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
function defaultLamp(n) {
  if (lampSlab.length < n) lampSlab = new Float32Array(Math.max(n, 2048));
  return new BufferAttribute(lampSlab.subarray(0, n), 1);
}
function sliceGeo(src, gr, textured) {
  const totalV = src.attributes.position.count;
  if (!gr && !textured) {
    const a = src.attributes;
    if (a.rm && a.lamp && !a.uv && !a.tangent && !a.wind && !a.surf) return src;
    const g = new BufferGeometry();
    for (const k of ["position", "normal", "color", "tint"]) g.setAttribute(k, a[k]);
    g.setAttribute("rm", a.rm || defaultRm(totalV));
    g.setAttribute("lamp", a.lamp || defaultLamp(totalV));
    g.setIndex(src.index);
    g.boundingBox = src.boundingBox; g.boundingSphere = src.boundingSphere;
    return g;
  }
  let min = 0, max = totalV - 1;
  if (gr && src.index) {
    const arr = src.index.array;
    min = Infinity; max = -1;
    for (let i = gr.start, end = gr.start + gr.count; i < end; i++) { const v = arr[i]; if (v < min) min = v; if (v > max) max = v; }
    if (min > max) { min = 0; max = 0; }
  }
  const n = max - min + 1, g = new BufferGeometry();
  const sub = (a) => (min === 0 && max === totalV - 1 ? a : new BufferAttribute(a.array.subarray(min * a.itemSize, (max + 1) * a.itemSize), a.itemSize, a.normalized));
  for (const k of ["position", "normal", "color", "tint"]) g.setAttribute(k, sub(src.attributes[k]));
  g.setAttribute("rm", src.attributes.rm ? sub(src.attributes.rm) : defaultRm(n));
  g.setAttribute("lamp", src.attributes.lamp ? sub(src.attributes.lamp) : defaultLamp(n));
  if (textured) {
    g.setAttribute("uv", src.attributes.uv ? sub(src.attributes.uv) : defaultUv(n));
    g.setAttribute("tangent", src.attributes.tangent ? sub(src.attributes.tangent) : defaultTan(n));
  }
  if (gr && src.index) {
    if (min === 0) {
      g.setIndex(new BufferAttribute(src.index.array.subarray(gr.start, gr.start + gr.count), 1));
    } else {
      const srcArr = src.index.array, out = n <= 65536 ? new Uint16Array(gr.count) : new Uint32Array(gr.count);
      for (let i = 0; i < gr.count; i++) out[i] = srcArr[gr.start + i] - min;
      g.setIndex(new BufferAttribute(out, 1));
    }
  } else {
    g.setIndex(src.index);
  }
  g.boundingBox = src.boundingBox; g.boundingSphere = src.boundingSphere;
  return g;
}
function matSig(m) {
  if (!m || (!m.map && !m.normalMap && !m.roughnessMap && !m.metalnessMap && !m.aoMap && !m.alphaTest && !m.side)) return "kit";
  return `${m.map?.userData?.uri || m.map?.uuid || ""}|${m.normalMap?.userData?.uri || m.normalMap?.uuid || ""}|${m.roughnessMap?.userData?.uri || m.roughnessMap?.uuid || ""}|${m.alphaTest || 0}|${m.side || 0}`;
}
function batchParts(key0, src) {
  const cacheKey = src.attributes.position;
  let parts = batchGeos.get(cacheKey);
  if (parts) return parts;
  const gs = src.groups, ms = src.userData?._mats;
  if (gs?.length && ms?.length) {
    parts = gs.map((gr, gi) => {
      const gm = ms[gr.materialIndex], mKey = matSig(gm);
      return { partKey: `${key0}#${gi}`, mKey, gm: mKey === "kit" ? null : gm, geo: sliceGeo(src, gr, mKey !== "kit") };
    });
  } else {
    parts = [{ partKey: key0, mKey: "kit", gm: null, geo: sliceGeo(src, null, false) }];
  }
  batchGeos.set(cacheKey, parts);
  return parts;
}
function freeBatch(mesh, bd) {
  if (mesh) {
    const g = mesh.geometry;
    if (g) { free(g.index?.array); for (const k in g.attributes) free(g.attributes[k]?.array); }
    free(mesh._matricesTexture?.image?.data, mesh._indirectTexture?.image?.data, mesh._colorsTexture?.image?.data);
  }
  if (bd?.data) free(bd.data);
}

register("scene", { id: "kit", order: 600, at: { draw: 100 }, build(w) {
  const { gpu, scene, camera, renderer, sun, SH, bgeo, poles, surface } = w;
  // --- G1.6: the kit near the player, relaid every ~40 m: the modular nhà ống (shop front, upper floors
  // by a hash: plain, balcony or window cage; the roof by geom.js's roof rule with water tanks and antennas), the things
  // in front of the shops (pot plants, a vertical sign, a food cart with stools, plastic stools) and the kit poles. The
  // houses are the nearest KIT_CAP within KIT_R; their box fronts and roofs are dropped by the shader within kitR.
  // (the look's clean tier uses shorter ranges)
  let KIT_R, KIT_CAP, POLE_R, POLE_CAP, BLOCK_R, BLOCK_COST;
  const ranges = () => {
    const lite = w.lodTier === "clean";
    [KIT_R, KIT_CAP, POLE_R, POLE_CAP, BLOCK_R, BLOCK_COST] = lite ? [110, 120, 70, 14, 100, 1600] : [170, 380, 140, 40, 150, 3600]; // (real: the kit's facade modules to ~170 m (blocks 150 m), the textured boxes beyond)
    w.FAR_R = lite ? 380 : 650; // small things (tanks, poles, lamp posts) beyond it are not drawn
  };
  ranges();
  // G1.7: the big-city blocks (geom.js `blocks`: shophouse blocks, glass towers, colonial-era facades) within BLOCK_R,
  // nearest first, up to BLOCK_COST facade modules
  const hasMid = !!getAsset("mr_shop"), kitHouses = !getAsset("no_shop") ? [] : bgeo.kit, kitBlocks = hasMid ? bgeo.blocks : [];
  const kmat0 = holed(new MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.0 }), "kit"), kmat = gpu ? gpu.nodeOf(kmat0) : kmat0; // (WebGPU: its node version, gpu.js)
  const kits = new Map(); // asset → {name, buf}
  const kms = new Map(); // asset@level → {m, cap} (WebGPU fallback)
  const batches = new Map(), trimMats = new Map(); // `${s}|${mKey}` → BatchedMesh consolidator
  function batchMat(mKey, gm) {
    if (mKey === "kit") return kmat0;
    let m = trimMats.get(mKey);
    if (m) return m;
    m = new MeshStandardMaterial({
      name: gm.name, vertexColors: true, map: gm.map || null, normalMap: gm.normalMap || null,
      roughnessMap: gm.roughnessMap || null, metalnessMap: gm.metalnessMap || null,
      aoMap: gm.aoMap || null, aoMapIntensity: gm.aoMapIntensity ?? 1,
      alphaTest: gm.alphaTest || 0, side: gm.side || 0,
      roughness: gm.roughness ?? 0.8, metalness: gm.metalness ?? 0.0,
    });
    if (gm.color) m.color.copy(gm.color);
    if (gm.normalScale) m.normalScale.copy(gm.normalScale);
    m.userData.pbr = { roughness: m.roughness, metalness: m.metalness };
    holed(m, "kit");
    trimMats.set(mKey, m);
    return m;
  }
  const altars = []; // (the drawn ones at the shops' doors: world/clutter.js)
  const down = new Set(), spot = (name, x, z) => `${name}|${Math.round(x * 20)}|${Math.round(z * 20)}`; // (things knocked over: not in the street till they are put back)
  const kput = (name, x, y, z, yaw, sx, sy, sz, a, b) => {
    if (down.size && down.has(spot(name, x, z))) return;
    let o = kits.get(name);
    if (!o) { if (!getAsset(name)) return; kits.set(name, (o = { name, buf: [] })); }
    o.see ??= FACADE_KIT.test(name) || !tallProp(getAsset(name).geometry) ? false : /^sign(_|\|)/.test(name) ? 2 : 1; // (fades between the camera and the player: world/materials.js)
    o.buf.push(x, y, z, yaw, sx, sy, sz, a || null, b || null);
  };
  const WHITE = [1, 1, 1], NOFADE = [0, 0, 0, 0];
  // LOD (look/lod.js over lod.json): each asset's instances go to the level of their distance band from the camera,
  // rebucketed every KB_STEP m the camera moves; within the step (+ 10 %) of a band's edge an instance is in both
  // levels, which the shader crossfades by the camera's own distance (no popping)
  const LOD_MIN_D = 30; // (m: the first LOD edge is never nearer: a dithered crossfade a few metres away shows)
  const KB_STEP = 6, ORBIT_PAD = 16, kbAt = [Infinity, Infinity, 0];
  // the view's wedge on the ground (the camera's heading ± half the horizontal field + 45°): instances inside 70 m
  // are always kept across full 360° camera orbits; a turn of more than 4° rebuckets outer geometry
  const wedge = w.wedge = { fx: 0, fz: -1, cos: -1, half: Math.PI }, fwd = new Vector3();
  function wedgeNow() {
    camera.getWorldDirection(fwd); const L = Math.hypot(fwd.x, fwd.z) || 1;
    wedge.fx = fwd.x / L; wedge.fz = fwd.z / L;
    wedge.half = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect); // (of the view itself)
    const padDeg = w.lodTier === "clean" ? 28 : 45;
    const hh = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) + (padDeg * Math.PI) / 180;
    wedge.cos = hh >= Math.PI ? -1 : Math.cos(hh);
    return Math.atan2(wedge.fx, wedge.fz);
  }
  // the shadow camera's box around the player (view()), as a circle on the ground with room for the sun's slant
  const inShadow = (x, z) => Math.hypot(x - sun.target.position.x, z - sun.target.position.z) < SH * 1.6 + 10;
  const inWedge = (dx, dz, d) => d < (w.lodTier === "clean" ? 34 : 70) || (dx * wedge.fx + dz * wedge.fz) / d >= wedge.cos;
  const turned = (at) => { const y = wedgeNow(); return Math.abs(Math.atan2(Math.sin(y - at[2]), Math.cos(y - at[2]))) > (4 * Math.PI) / 180; };
  /** relay() → per asset: its instance matrices and paints (the buffers kput filled), then kbucket(). */
  function kflush() {
    for (const o of kits.values()) {
      const n = o.buf.length / 9, f = o.buf;
      if (!o.mx || o.mx.length < n * 16) { o.mx = new Float32Array(n * 16 + 64); o.pa = new Float32Array(n * 3 + 12); o.pb = new Float32Array(n * 3 + 12); }
      for (let i = 0; i < n; i++) {
        const q = i * 9;
        tmpM.compose(tmpP.set(f[q], f[q + 1], f[q + 2]), tmpQ.setFromAxisAngle(UP, f[q + 3]), tmpS.set(f[q + 4], f[q + 5], f[q + 6]));
        tmpM.toArray(o.mx, i * 16); o.pa.set(f[q + 7] || WHITE, i * 3); o.pb.set(f[q + 8] || WHITE, i * 3);
      }
      o.vary = varied(o.name, 0) && Float32Array.from({ length: n }, (_, i) => packed(varied(o.name, seedAt(f[i * 9], f[i * 9 + 2])))); // (copies set to differ)
      o.n = n; o.buf.length = 0;
    }
    kbAt[0] = Infinity; kbucket();
  }
  const bPick = new Map(); // `${s}|${mKey}` → { s, mKey, gm, list: [], need: Map<partKey, geo> }
  function ensureBatch(bKey, s, mKey, gm, needInst, neededParts) {
    let b = batches.get(bKey);
    let addV = 0, addI = 0;
    for (const [partKey, g] of neededParts) {
      if (b && b.geoIds.has(partKey)) continue;
      addV += g.attributes.position.count;
      addI += g.index ? g.index.count : g.attributes.position.count;
    }
    if (!b) {
      const mat0 = batchMat(mKey, gm), mat = wear(mat0, w.lodTier !== "clean");
      const maxInst = Math.max(mKey === "kit" ? 256 : 64, Math.ceil(needInst * 1.3) + 16);
      const baseV = mKey === "kit" ? 16384 : (gm?.alphaTest ? 2048 : 6144);
      const baseI = mKey === "kit" ? 65536 : (gm?.alphaTest ? 6144 : 18432);
      const maxV = Math.max(baseV, Math.ceil(addV * 1.3) + 2048);
      const maxI = Math.max(baseI, Math.ceil(addI * 1.3) + 6144);
      const mesh = new BatchedMesh(maxInst, maxV, maxI, mat);
      // perObjectFrustumCulled stays false: each picture picks its own members, world/viewcull.js
      mesh.sortObjects = false; mesh.perObjectFrustumCulled = false; mesh.frustumCulled = false;
      mesh.receiveShadow = true; mesh.userData.cast0 = !!s; mesh.castShadow = !!s && w.casts; if (!gpu) byView(mesh);
      const bd = batchTexture(maxInst);
      mesh.userData.batchData = bd.tex; mesh.userData.uBatchData = bd.tex;
      w.markRefl?.(mesh);
      scene.add(mesh);
      b = { mesh, mat0, s, mKey, bd, cap: maxInst, instCount: 0, used: 0, geoIds: new Map() };
      mesh.userData.geoIds = b.geoIds;
      batches.set(bKey, b);
    } else {
      if (b.mesh.unusedVertexCount < addV || b.mesh.unusedIndexCount < addI) {
        const curV = b.mesh._maxVertexCount - b.mesh.unusedVertexCount;
        const curI = b.mesh._maxIndexCount - b.mesh.unusedIndexCount;
        b.mesh.setGeometrySize(Math.max(b.mesh._maxVertexCount, Math.ceil((curV + addV) * 1.3)), Math.max(b.mesh._maxIndexCount, Math.ceil((curI + addI) * 1.3)));
      }
      if (needInst > b.cap) {
        const nextCap = Math.ceil(needInst * 1.3) + 16;
        b.mesh.setInstanceCount(nextCap);
        const nextBd = batchTexture(nextCap);
        nextBd.data.set(b.bd.data.subarray(0, Math.min(b.bd.data.length, nextBd.data.length)));
        b.bd.tex.dispose();
        free(b.bd.data);
        b.bd = nextBd;
        b.mesh.userData.batchData = nextBd.tex; b.mesh.userData.uBatchData = nextBd.tex;
        b.cap = nextCap;
      }
    }
    for (const [partKey, g] of neededParts) {
      if (!b.geoIds.has(partKey)) b.geoIds.set(partKey, b.mesh.addGeometry(g));
    }
    return b;
  }
  function kbucket() {
    const cx = camera.position.x, cz = camera.position.z;
    const hasPl = Array.isArray(w.pl) && Number.isFinite(w.pl[0]) && Number.isFinite(w.pl[1]);
    const usePl = hasPl && Math.hypot(cx - w.pl[0], cz + w.pl[1]) <= 18;
    const ax = usePl ? w.pl[0] : cx, az = usePl ? -w.pl[1] : cz;
    if (Math.hypot(ax - kbAt[0], az - kbAt[1]) < KB_STEP && !turned(kbAt)) return;
    kbAt[0] = ax; kbAt[1] = az; kbAt[2] = wedgeNow();
    const used = gpu ? new Set() : null, fovY = (camera.fov * Math.PI) / 180, viewH = w.viewH || renderer.domElement.clientHeight || renderer.domElement.height || 900;
    if (!gpu) for (const bucket of bPick.values()) { bucket.list.length = 0; bucket.need.clear(); }
    for (const o of kits.values()) {
      const n = o.n || 0, X = o.mx, e = lodEntry(o.name), cfg = { fovY, viewH, tier: w.lodTier, minD: LOD_MIN_D };
      const bands = e ? lodBands(e, cfg) : [{ level: 0, from: 0, to: Infinity }];
      // a coarser level that some instance here falls in but is not loaded: fetch its file (after the first frame;
      // until it lands the finer level covers its band: more triangles for a moment, never less detail)
      const F = w.levelsOn && lodFull(o.name);
      if (F && F.lods.length > (e?.lods.length || 1)) for (const b of lodBands(F, cfg)) {
        if (!b.level || e?.lods.some((l) => l.level === b.level)) continue;
        const orbitPad = w.lodTier === "clean" ? 8 : ORBIT_PAD, lo = Math.max(0, b.from * 0.88 - orbitPad), hi = b.to * 1.12 + orbitPad;
        for (let i = 0; i < n; i++) {
          const dx = X[i * 16 + 12] - ax, dz = X[i * 16 + 14] - az, d = Math.hypot(dx, dz);
          if (d >= lo && d < hi && inWedge(dx, dz, d)) { needLevel(o.name, b.level); break; }
        }
      }
      const cast = !FACADE_KIT.test(o.name); // (facades and roofs: the box casts the shadow)
      for (const b of bands) {
        const key0 = b.level ? `${o.name}@${b.level}` : o.name, fade = e ? lodFade(b) : NOFADE;
        const orbitPad = w.lodTier === "clean" ? 8 : ORBIT_PAD, lo = Math.max(0, b.from * 0.88 - orbitPad), hi = b.to * 1.12 + orbitPad;
        if (!gpu) {
          const parts = batchParts(key0, getAsset(key0).geometry);
          for (let i = 0; i < n; i++) {
            const dx = X[i * 16 + 12] - ax, dz = X[i * 16 + 14] - az, d = Math.hypot(dx, dz);
            if (d >= lo && d < hi && inWedge(dx, dz, d)) {
              const s = cast && inShadow(X[i * 16 + 12], X[i * 16 + 14]) ? 1 : 0;
              for (let pi = 0; pi < parts.length; pi++) {
                const pt = parts[pi], bKey = `${s}|${pt.mKey}`;
                let bucket = bPick.get(bKey);
                if (!bucket) bPick.set(bKey, (bucket = { s, mKey: pt.mKey, gm: pt.gm, list: [], need: new Map() }));
                bucket.list.push(pt.partKey, o, i, fade);
                if (!bucket.need.has(pt.partKey)) bucket.need.set(pt.partKey, pt.geo);
              }
            }
          }
          continue;
        }
        // WebGPU fallback: two InstancedMeshes per level
        const pick = [[], []];
        for (let i = 0; i < n; i++) {
          const dx = X[i * 16 + 12] - ax, dz = X[i * 16 + 14] - az, d = Math.hypot(dx, dz);
          if (d >= lo && d < hi && inWedge(dx, dz, d)) pick[cast && inShadow(X[i * 16 + 12], X[i * 16 + 14]) ? 1 : 0].push(i);
        }
        for (const s of [0, 1]) {
          const key = s ? `${key0}|s` : key0, list = pick[s];
          let k = kms.get(key);
          if (!k) kms.set(key, (k = { m: null, cap: 0 }));
          if (list.length > k.cap) {
            if (k.m) { scene.remove(k.m); k.m.geometry.dispose(); k.m.dispose(); }
            k.cap = Math.ceil(list.length * 1.4) + 8;
            const asset = getAsset(key0);
            const mat = asset.geometry.userData?._mats?.length ? (o.see ? seeThrough(asset.material, o.see > 1) : asset.material) : kmat;
            k.m = instanced(asset.geometry, mat, k.cap, !!s); k.m.userData.see = o.see;
            if (Array.isArray(k.m.material)) k.m.material = k.m.material.map((m) => gpu.nodeOf(m, k.m));
            else k.m.material = gpu.nodeOf(k.m.material, k.m);
            k.m.geometry.setAttribute("lodF", new InstancedBufferAttribute(new Float32Array(k.cap * 4), 4));
            gpu.fixGeo(k.m.geometry, k.m);
            k.m.receiveShadow = true; k.m.userData.cast0 = k.m.castShadow; k.m.castShadow &&= w.casts;
            if (FACADE_KIT.test(o.name)) w.markRefl?.(k.m);
            scene.add(k.m);
          }
          if (!k.m) continue;
          const m = k.m, IM = m.instanceMatrix.array, A = m.geometry.attributes.paintA, B = m.geometry.attributes.paintB, F = m.geometry.attributes.lodF;
          list.forEach((i, j) => { IM.set(X.subarray(i * 16, i * 16 + 16), j * 16); A.array.set(o.pa.subarray(i * 3, i * 3 + 3), j * 3); B.array.set(o.pb.subarray(i * 3, i * 3 + 3), j * 3); F.array.set(fade, j * 4); });
          m.count = list.length; m.visible = list.length > 0; used.add(key);
          m.instanceMatrix.needsUpdate = A.needsUpdate = B.needsUpdate = F.needsUpdate = true;
          if (list.length) m.computeBoundingSphere();
        }
      }
    }
    if (gpu) {
      for (const [key, k] of kms) if (!used.has(key) && k.m) { k.m.count = 0; k.m.visible = false; }
      return;
    }
    for (const [bKey, bucket] of bPick) {
      const list = bucket.list, count = list.length / 4;
      if (!count) {
        const b = batches.get(bKey);
        if (b) { for (let j = 0; j < b.used; j++) b.mesh.setVisibleAt(j, false); b.used = 0; b.mesh.visible = false; }
        continue;
      }
      const b = ensureBatch(bKey, bucket.s, bucket.mKey, bucket.gm, count, [...bucket.need.entries()]);
      const m = b.mesh, mData = m._matricesTexture.image.data, dArr = b.bd.data; if (!(m.userData.balls?.length >= 4 * count)) m.userData.balls = new Float32Array(4 * b.cap); m.userData.n = count;
      while (b.instCount < count) { m.addInstance(0); b.instCount++; }
      for (let j = 0; j < count; j++) {
        const q = j * 4, partKey = list[q], o = list[q + 1], i = list[q + 2], fade = list[q + 3], gid = b.geoIds.get(partKey);
        m.setGeometryIdAt(j, gid);
        m.setVisibleAt(j, true);
        mData.set(o.mx.subarray(i * 16, i * 16 + 16), j * 16); ball(m.getBoundingSphereAt(gid, tmpB), o.mx, i * 16, m.userData.balls, q);
        const bo = j * 16;
        dArr[bo] = o.pa[i * 3]; dArr[bo + 1] = o.pa[i * 3 + 1]; dArr[bo + 2] = o.pa[i * 3 + 2]; dArr[bo + 3] = +o.see;
        dArr[bo + 4] = o.pb[i * 3]; dArr[bo + 5] = o.pb[i * 3 + 1]; dArr[bo + 6] = o.pb[i * 3 + 2]; dArr[bo + 7] = o.vary ? o.vary[i] : 1;
        dArr[bo + 8] = fade[0]; dArr[bo + 9] = fade[1]; dArr[bo + 10] = fade[2]; dArr[bo + 11] = fade[3];
      }
      for (let j = count; j < b.used; j++) m.setVisibleAt(j, false);
      b.used = count;
      if (!m.boundingSphere) m.boundingSphere = new Sphere();
      m.boundingSphere.center.set(ax, 0, az);
      m.boundingSphere.radius = 260;
      m.visible = true;
      m._matricesTexture.needsUpdate = true;
      b.bd.tex.needsUpdate = true;
    }
    for (const [bKey, b] of batches) if (!bPick.has(bKey)) {
      for (let j = 0; j < b.used; j++) b.mesh.setVisibleAt(j, false);
      b.used = 0; b.mesh.visible = false;
    }
  }
  /** Instances of a static mesh within FAR_R of the player only (refilled by relay()): keeps its full set aside. */
  const farSets = [];
  function farSet(m, k = 1) {
    if (!m) return;
    const g = m.geometry, attrs = Object.entries(g.attributes).filter(([, a]) => a.isInstancedBufferAttribute).map(([k, a]) => [a, a.array.slice(0, m.count * a.itemSize)]);
    farSets.push({ m, k, n: m.count, mx: m.instanceMatrix.array.slice(0, m.count * 16), col: m.instanceColor?.array.slice(0, m.count * 3), attrs });
  }
  const farAt = [0, 0]; /** Laid out anew where they are: m.userData.gone (a Set of rows) has changed. */ w.farAgain = () => farFill(...farAt);
  function farFill(x, y) {
    farAt[0] = x; farAt[1] = y; for (const f of farSets) {
      const { m, mx } = f;
      let j = 0;
      for (let i = 0; i < f.n; i++) {
        if (Math.hypot(mx[i * 16 + 12] - x, mx[i * 16 + 14] + y) > w.FAR_R * f.k || m.userData.gone?.has(i)) continue;
        m.instanceMatrix.array.set(mx.subarray(i * 16, i * 16 + 16), j * 16);
        if (f.col) m.instanceColor.array.set(f.col.subarray(i * 3, i * 3 + 3), j * 3);
        for (const [a, src] of f.attrs) a.array.set(src.subarray(i * a.itemSize, (i + 1) * a.itemSize), j * a.itemSize);
        j++;
      }
      m.count = j; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
      for (const [a] of f.attrs) a.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }
  const kitStats = { houses: 0, blocks: 0, modules: 0, r: 0, poles: 0 };
  const hBuf = { d2: new Float64Array(0), ord: new Int32Array(0) };
  const bBuf = { d2: new Float64Array(0), ord: new Int32Array(0) };
  const poleSet = new Set();
  let poleTopI = new Int32Array(64), poleTopD = new Float64Array(64);
  function fillNear(buf, list, R, x, y) {
    if (buf.d2.length < list.length) { buf.d2 = new Float64Array(list.length); buf.ord = new Int32Array(list.length); }
    const d2Arr = buf.d2, ord = buf.ord, r2 = (R + 30) ** 2;
    let count = 0;
    for (let i = 0; i < list.length; i++) {
      const o = list[i], d2 = (o.x - x) ** 2 + (o.y - y) ** 2;
      if (d2 < r2) { d2Arr[i] = d2; ord[count++] = i; }
    }
    ord.subarray(0, count).sort((a, b) => d2Arr[a] - d2Arr[b]);
    return count;
  }
  const cutDist = (buf, len, n, R) => (n < len ? (n ? (Math.sqrt(buf.d2[buf.ord[n - 1]]) + Math.sqrt(buf.d2[buf.ord[n]])) / 2 : Math.sqrt(buf.d2[buf.ord[0]]) - 0.01) : R + 30);
  function houseClutter(w, o) {
    const { clutter, hasMid, sp, surface } = w;
    if (!clutter?.tarp) return;
    const Lf = Math.hypot(o.bx - o.ax, o.by - o.ay), nm = Lf > 6.5 ? 2 : 1;
    const tall = o.h >= 15 && hasMid, g0 = tall ? 4.2 : 3.6;
    const nf = Math.max(0, Math.round((o.h - g0) / 3.3)), sy = o.h / (g0 + 3.3 * nf);
    const fx = Math.sin(o.yaw), fz = Math.cos(o.yaw), ax = (o.bx - o.ax) / Lf, az = -(o.by - o.ay) / Lf;
    const side = hk(o.k, 114) % 2 ? 1 : -1;
    for (let j = 0; j < nm; j++) {
      const f = (j + 0.5) / nm, X = o.ax + (o.bx - o.ax) * f + fx * 0.02, Z = -(o.ay + (o.by - o.ay) * f) + fz * 0.02, wBay = Lf / nm;
      const h = hk(o.k, 175 + j);
      if (!tall && h % 100 < 52) clutter.gate(X + fx * 0.05, o.g, Z + fz * 0.05, o.yaw, Math.min(wBay * 0.82, 3.6), g0 * sy * 0.80, h);
      const tx = X + fx * 1.35, ty = -(Z + fz * 1.35);
      if (!tall && (h >>> 3) % 100 < 34 && sp.clear(tx, ty) >= 0.45 && !sp.wet(tx, ty)) {
        clutter.tarp(X + fx * 0.06, o.g + g0 * sy * 0.78, Z + fz * 0.06, o.yaw, wBay * 0.84, 1.35 + ((h >>> 7) % 3) * 0.18, h >>> 5);
      }
      if (j === 0 && !tall && !getAsset("ban_tho_ong_dia") && (h >>> 6) % 100 < 38) {
        const alx = X + ax * side * (wBay * 0.34) + fx * 0.24, alz = Z + az * side * (wBay * 0.34) + fz * 0.24;
        if (sp.clear(alx, -alz) >= 0.3 && !sp.hit(alx, -alz, 0.25)) clutter.altar(alx, surface(alx, -alz), alz, o.yaw), altars.push([alx, -alz]);
      }
      if (nf > 0 && (h >>> 9) % 100 < 28) {
        const bx = X + ax * -side * (wBay * 0.26) + fx * 0.14, bz = Z + az * -side * (wBay * 0.26) + fz * 0.14;
        clutter.bougainvillea(bx, o.g + (g0 + 1.55) * sy, bz, o.yaw, Math.min(wBay * 0.46, 1.9), 2.5 * sy, h >>> 4);
      } else if (nf === 0 && (h >>> 9) % 100 < 24) {
        const bx = X + ax * -side * (wBay * 0.28) + fx * 0.12, bz = Z + az * -side * (wBay * 0.28) + fz * 0.12;
        clutter.bougainvillea(bx, o.g + g0 * sy * 0.65, bz, o.yaw, Math.min(wBay * 0.42, 1.7), 1.9 * sy, h >>> 4);
      }
    }
    const st = hk(o.k, 112) % 100;
    if (st < 24 && !getAsset("o_du_via_he")) { // ô dù (parasol) fallback when kit asset not loaded
      const ux = (o.ax + o.bx) / 2 + ax * -side * Math.min(1.2, Lf * 0.28) + fx * 1.55;
      const uy = (o.ay + o.by) / 2 - az * -side * Math.min(1.2, Lf * 0.28) - fz * 1.55;
      if (sp.clear(ux, uy) >= 1.25 && !sp.hit(ux, uy, 0.35) && !sp.wet(ux, uy)) {
        clutter.umbrella(ux, surface(ux, uy), -uy, o.yaw + (hk(o.k, 188) % 6), hk(o.k, 189));
      }
    }
  }
  function relay(x, y) {
    const { clutter, fillTanks, poleFar, poleBox, FAR_R } = w;
    if (w.kitAt && Math.hypot(x - w.kitAt[0], y - w.kitAt[1]) < 40) return;
    w.kitAt = [x, y];
    const hc = fillNear(hBuf, kitHouses, KIT_R, x, y), bc = fillNear(bBuf, kitBlocks, BLOCK_R, x, y);
    let n = 0, nb = 0, cost = 0;
    const kr2 = KIT_R * KIT_R, br2 = BLOCK_R * BLOCK_R;
    while (n < hc && n < KIT_CAP && hBuf.d2[hBuf.ord[n]] < kr2) n++;
    while (nb < bc && bBuf.d2[bBuf.ord[nb]] < br2 && cost + blockCost(kitBlocks[bBuf.ord[nb]]) <= BLOCK_COST) cost += blockCost(kitBlocks[bBuf.ord[nb++]]);
    const r = !getAsset("no_shop") && bgeo.kit.length ? 0 : Math.max(0, Math.min(cutDist(hBuf, hc, n, KIT_R), cutDist(bBuf, bc, nb, BLOCK_R))), r2 = r * r; // (one drop radius: every kit house and block inside it is drawn)
    let nh = 0, nbk = 0;
    clutter?.reset(); altars.length = 0;
    for (let q = 0; q < n && hBuf.d2[hBuf.ord[q]] < r2; q++, nh++) { const ho = kitHouses[hBuf.ord[q]]; kitHouse(w, ho); houseClutter(w, ho); }
    for (let q = 0; q < nb && bBuf.d2[bBuf.ord[q]] < r2; q++, nbk++) kitBlock(w, kitBlocks[bBuf.ord[q]]);
    KITU.uKit.value.set(x, y, r);
    fillTanks(x, y, r, FAR_R * 0.45);
    // poles: the kit's model for the nearest ones, the light one for the rest
    let np = 0, nTx = 0, topLen = 0;
    poleSet.clear();
    if (getAsset("pole_transformer") && getAsset("pole_power") && POLE_CAP > 0) {
      if (poleTopI.length < POLE_CAP) { poleTopI = new Int32Array(POLE_CAP); poleTopD = new Float64Array(POLE_CAP); }
      const pr2 = POLE_R * POLE_R;
      for (let i = 0; i < poles.length; i++) {
        const p = poles[i], d2 = (p[0] - x) ** 2 + (p[1] - y) ** 2;
        if (d2 >= pr2) continue;
        if (topLen < POLE_CAP || d2 < poleTopD[topLen - 1]) {
          let pos = topLen < POLE_CAP ? topLen++ : POLE_CAP - 1;
          while (pos > 0 && d2 < poleTopD[pos - 1]) {
            poleTopD[pos] = poleTopD[pos - 1];
            poleTopI[pos] = poleTopI[pos - 1];
            pos--;
          }
          poleTopD[pos] = d2;
          poleTopI[pos] = i;
        }
      }
      for (let k = 0; k < topLen; k++) poleSet.add(poleTopI[k]);
    }
    for (let i = 0; i < poles.length; i++) {
      const p = poles[i], px = p[0], py = p[1], hd = p[2], name = p[3] ? "pole_transformer" : "pole_power"; if (w.isDown(name, px, py)) continue;
      if (poleSet.has(i)) { kput(name, px, surface(px, py), -py, hd - Math.PI / 2, 1, 1, 1); continue; }
      if (Math.hypot(px - x, py - y) > FAR_R) continue;
      tmpM.compose(tmpP.set(px, surface(px, py), -py), tmpQ.setFromAxisAngle(UP, hd - Math.PI / 2), tmpS.set(1, 1, 1)); poleFar.setMatrixAt(np++, tmpM); if (p[3]) poleBox.setMatrixAt(nTx++, tmpM);
    }
    farFill(x, y);
    w.signs?.relay(x, y, kput, w.isDown);
    for (const [name, px, py, h, yaw, k, paint] of w.measured?.props || []) if (Math.hypot(px - x, py - y) < FAR_R) kput(name, px, h + kitDy(name), -py, yaw, k, k, k, paint);
    if (poleFar) for (const [m, n] of [[poleFar, np], [poleBox, nTx]]) { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); }
    let mods = 0;
    for (const o of kits.values()) mods += o.buf.length / 9;
    kflush(); clutter?.flush();
    Object.assign(kitStats, { houses: nh, blocks: nbk, modules: mods, r: Math.round(r), poles: poleSet.size });
  }
  /** Instance i of kit thing `name` out of the street (post: it stands in the ground; its ground r m round it): what throwThing() needs of it, or null. */
  function pull(name, o, i, post, r) {
    const q = i * 16, x = o.mx[q + 12], z = o.mx[q + 14], a = getAsset(name); if (!a) return null;
    const key = spot(name, x, z), held = w.sp?.occ?.take(x, -z, r, (k) => (post ? k === "signs" || k === "street" : k.startsWith("front:"))) || [], pa = [...o.pa.subarray(i * 3, i * 3 + 3)], pb = [...o.pb.subarray(i * 3, i * 3 + 3)];
    down.add(key);
    const e = { name, x, y: o.mx[q + 13], z, yaw: Math.atan2(o.mx[q + 8], o.mx[q]), pa, pb, g: a.geometry, faces: post ? w.signs?.takeFaces?.(x, -z) : null,
      mesh: (g) => { const m = instanced(g, a.material, 1); m.setMatrixAt(0, tmpM.identity()); if (g.attributes.paintA) { g.attributes.paintA.setXYZ(0, ...pa); g.attributes.paintB.setXYZ(0, ...pb); } if (gpu) { m.material = Array.isArray(a.material) ? a.material.map((q2) => gpu.nodeOf(q2, m)) : gpu.nodeOf(a.material, m); gpu.fixGeo(g, m); } else track(m); return m; },
      back: () => { down.delete(key); for (const d of held) w.sp.occ.add(d[3], [d]); w.kitAt = null; } };
    o.mx[q] = o.mx[q + 5] = o.mx[q + 10] = o.mx[q + 2] = o.mx[q + 8] = 0; o.mx[q + 13] = -500; kbAt[0] = Infinity; // (gone now; the next relay leaves it out)
    return e;
  }
  /** Does a thing of the kit whose name fits stand within r m of (x, y)? */
  w.kitNear = (x, y, r, names) => { for (const [k, o] of kits) if (names.test(k)) for (let i = 0; i + 15 < (o.mx?.length || 0); i += 16) if (o.mx[i + 13] > -400 && Math.hypot(o.mx[i + 12] - x, -o.mx[i + 14] - y) < r) return true; return altars.some(([a, b]) => Math.hypot(a - x, b - y) < r); };
  /** The road signs and the near power poles, which a hard blow bends or fells (world.js fixtures). */
  w.kitPosts = kitPosts(w, { list: () => [...kits].filter(([k]) => /^(sign[_|]|pole_)/.test(k) && k !== "sign_frame_v"), pull, isDown: (n, x, z) => down.has(spot(n, x, z)) });
  /** The knockable things (world/knock.js) a body {x, y, h, L, W} moving at v m/s runs into, taken out of the street:
   *  what throwThing() needs of each (look: only where they are, nothing is taken). */
  function loosen(b, v, look = false) {
    const out = [], c = Math.cos(b.h), s = Math.sin(b.h);
    for (const name in THINGS) {
      const o = kits.get(name), T = THINGS[name]; if (!o?.n || v < T.v) continue;
      const [fw, fl] = FRONT_BODY[name] || [POST * 2, POST * 2], r = Math.min(fw, fl) / 2 + Math.abs(fl - fw) * 0.25;
      for (let i = 0; i < o.n; i++) {
        const q = i * 16, x = o.mx[q + 12], z = o.mx[q + 14], dx = x - b.x, dy = -z - b.y;
        if (Math.abs(dx) > b.L / 2 + 9 || Math.abs(dy) > b.L / 2 + 9 || down.has(spot(name, x, z))) continue;
        if (Math.abs(dx * c + dy * s) > b.L / 2 + r || Math.abs(-dx * s + dy * c) > b.W / 2 + r) continue;
        if (look) { out.push({ name, x, y: -z, z: o.mx[q + 13], yaw: Math.atan2(o.mx[q + 8], o.mx[q]), see: o.see }); continue; }
        const e = pull(name, o, i, !!T.post, T.post ? 0.3 : Math.max(fw, fl) / 2); if (e) out.push(e);
      }
    }
    return out;
  }
  w.isDown = (name, x, y) => down.size > 0 && down.has(spot(name, x, -y));
  function pool(g, mat, cap, blob = true) { // (blob: a soft contact shadow under each instance, systems/blobs.js)
    const m = instanced(g, mat, cap);
    m.userData.blob = blob;
    if (!gpu) track(m);
    if (!w.casts) { m.userData.cast0 = m.castShadow; m.castShadow = false; }
    m.instanceMatrix.setUsage(DynamicDrawUsage); byMember(m); scene.add(m);
    const A = m.geometry.attributes.paintA, B = m.geometry.attributes.paintB;
    let n = 0;
    return {
      m, ok: () => n < cap, at: () => n, reset() { n = 0; },
      put(mx, pa) { // (none beyond 0.6 × FAR_R of the camera or outside the view wedge: people and vehicles are dots there)
        const dx = mx.elements[12] - camera.position.x, dz = mx.elements[14] - camera.position.z, d = Math.hypot(dx, dz);
        if (d > w.FAR_R * 0.6 || !inWedge(dx, dz, d)) return;
        m.setMatrixAt(n, mx); if (A && pa) { A.setXYZ(n, pa[0][0], pa[0][1], pa[0][2]); B.setXYZ(n, pa[1][0], pa[1][1], pa[1][2]); } n++; },
      done() { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; if (A) A.needsUpdate = B.needsUpdate = true; },
    };
  }
  /** pool() for many shapes on one sheet (the streets' vehicles from afar): one draw for them all. room: {verts, index} of all the shapes there are. */
  const mixes = [];
  function mixPool(cap, room) {
    if (gpu) { // (the WebGPU trial: a pool a shape)
      const P = new Map(), all = (f) => { for (const p of P.values()) p[f](); };
      return { reset: () => all("reset"), done: () => all("done"), put(a, mx, pa) { let p = P.get(a); if (!p) P.set(a, (p = pool(a.geometry, a.material, 40))); if (p.ok()) p.put(mx, pa); } };
    }
    let m = null, D = null, n = 0, held = 0; const ids = new Map();
    const make = (mat) => {
      m = new BatchedMesh(cap, room.verts, room.index, mat); D = batchTexture(cap); mixes.push([m, D]);
      m.sortObjects = false; m.perObjectFrustumCulled = false; m.frustumCulled = false; byView(m);
      Object.assign(m.userData, { blob: true, batchData: D.tex, uBatchData: D.tex, balls: new Float32Array(4 * cap), n: 0, cast0: true }); m.castShadow = w.casts; m.receiveShadow = true;
      track(m); scene.add(m);
    };
    return {
      get mesh() { return m; }, reset() { n = 0; },
      /** Asset a (getAsset) at the matrix mx, its paints pa [body, rider] (linear r, g, b); none that is out of sight. */
      put(a, mx, pa) {
        const e = mx.elements, dx = e[12] - camera.position.x, dz = e[14] - camera.position.z, d = Math.hypot(dx, dz);
        if (n >= cap || d > w.FAR_R * 0.65 || !inWedge(dx, dz, d)) return;
        if (!m) make(a.material);
        let g = ids.get(a); if (g === undefined) ids.set(a, (g = m.addGeometry(a.geometry)));
        if (n >= held) { m.addInstance(g); held++; }
        m.setGeometryIdAt(n, g); m.setVisibleAt(n, true); m._matricesTexture.image.data.set(e, n * 16); ball(m.getBoundingSphereAt(g, tmpB), e, 0, m.userData.balls, n * 4);
        D.data.set(pa[0], n * 16); D.data.set(pa[1], n * 16 + 4); D.data[n * 16 + 7] = 1; n++;
      },
      done() { if (!m) return; for (let i = n; i < held; i++) m.setVisibleAt(i, false); m.userData.n = n; m.visible = n > 0; m._matricesTexture.needsUpdate = D.tex.needsUpdate = true; },
    };
  }
  // the shops' front things take their ground (world/place.js occupancy) when something asks near them, drawn or not:
  // a parked vehicle or a life group never stands in a row of the shop's bikes beyond the relay's reach
  const fronts = new Map(), FC = 16;
  for (const o of kitHouses) { const k = Math.floor(o.x / FC) * 100003 + Math.floor(o.y / FC); (fronts.get(k) || fronts.set(k, []).get(k)).push(o); }
  const near = (x, y, R, f) => { for (let i = Math.floor((x - R) / FC); i <= Math.floor((x + R) / FC); i++) for (let j = Math.floor((y - R) / FC); j <= Math.floor((y + R) / FC); j++) for (const o of fronts.get(i * 100003 + j) || []) f(o); };
  /** House o's front things on the ground, its earlier neighbours' first (world/place.js frontProps keeps off those). */
  const fill = (o) => { if (w.sp.occ.has(frontKey(o))) return; near(o.x, o.y, 30, (q) => { if (frontOrder(q, o) < 0 && Math.hypot(q.x - o.x, q.y - o.y) < 30) fill(q); }); frontProps(o, w.sp, hk, FRONT_P); };
  if (w.sp?.occ) { w.sp.occ.need = (x, y, R) => near(x, y, R + 14, fill); w.fillFront = fill; }
  Object.assign(w, { loosen, hasMid, kitHouses, kitBlocks, kput, wedgeNow, inShadow, inWedge, turned, farSet, pool, mixPool, kitStats });
  return {
    draw: kbucket,
    view: (x, y) => relay(x, y),
    follow: (x, y) => relay(x, y), // (off the square: the street tiles' signs and plates, world/signs.js more)
    setDay({ lit }) { KIT_NIGHT.uLamps.value = lit; },
    levels() { kbAt[0] = Infinity; },
    levelsOn() { kbAt[0] = Infinity; },
    lodTier() {
      ranges();
      kbAt[0] = Infinity;
      for (const b of batches.values()) {
        b.mesh.castShadow = !!b.s && w.casts;
        if (!gpu) b.mesh.material = wear(b.mat0, w.lodTier !== "clean");
      }
    },
    dispose() {
      for (const b of batches.values()) { scene.remove(b.mesh); b.mesh.dispose(); b.bd.tex.dispose(); freeBatch(b.mesh, b.bd); }
      batches.clear();
      for (const [m, D] of mixes) { scene.remove(m); m.dispose(); D.tex.dispose(); freeBatch(m, D); }
      kmat0.dispose();
      for (const m of trimMats.values()) m.dispose();
      trimMats.clear();
    },
  };
} });
