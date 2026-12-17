// The trees: in parks (illustrative placement inside the mapped parks) and along streets, kept off buildings; the
// kit's trees (bàng, sao, dầu, or the catalog's regional species) crossfaded across LOD0 (near), LOD1 (mid) and the
// lighter procedural lowTrees() beyond, with procedural trees standing in until the kit lands.
import { Color, InstancedBufferAttribute, InstancedMesh, MeshLambertMaterial } from "../../../vendor/three/three.module.js";
import { archetypesOf, slotOf, visualOf } from "../../../core/entities.js";
import { register } from "../registry.js";
import { getAsset, needLevel, dress, kitInfo, lodFull } from "../assets.js";
import { lodBands } from "../look/lod.js";
import { wear } from "../look/shade.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, holed } from "../world/materials.js";
import { hex3 } from "../geom.js";
import { lowTrees } from "../world/meshes.js";
import { createTreeNumbers } from "../world/tree_numbers.js";
import { vnParts, now as clockNow } from "../../../core/clock.js";
import { free } from "../../../core/util.js";

register("scene", { id: "flora", order: 410, at: { draw: 150, view: 700, kitLife: 955 }, build(w) {
  const { ground, baseGround, scene, camera, renderer, disposables, tile, treeR: r, tgs, treeAt } = w;
  const gnd = baseGround || ground;
  const month = vnParts(clockNow()).m, redBang = month === 12 || month <= 2; // bàng leaves turn red in the cool months
  const leaf = ["#ffffff", "#e8f2d8", "#f4f8e0", "#dcebc8", "#fff3d8", "#eef6e4"];
  const GREEN_FOL = ["#5fa342", "#4b8b38", "#6bb34a", "#427d32"].map(hex3);
  const WHITE3 = [1, 1, 1], DIP_BROWN = hex3("#a4642e"), DIP_OLIVE = hex3("#7a8a3a"), DIP_GREEN = hex3("#5f8a3a"), SU_FALLBACK = hex3("#f2a6c0");
  const BLOOM_MONTHS = { tree_phuong: [5, 6, 7], tree_bang_lang: [4, 5, 6], tree_gao: [3, 4], tree_ban: [2, 3, 4] };
  const modelPaints = new Map();
  for (const a of archetypesOf("flora")) {
    const m = visualOf(a.id)?.model, ps = visualOf(a.id)?.paints;
    if (m && ps?.length && !modelPaints.has(m)) modelPaints.set(m, ps.map((p) => hex3(Array.isArray(p) ? p[0] : p)));
  }
  const treePaint = (baseName, seedIdx) => {
    if (!kitInfo(baseName)?.tint?.includes(1)) return WHITE3;
    const idx = Math.abs(Math.round(seedIdx));
    const ps = modelPaints.get(baseName);
    if (baseName === "tree_su") return ps?.length ? ps[idx % ps.length] : SU_FALLBACK;
    if (baseName === "tree_dipterocarp") {
      if ((month === 12 || month <= 3) && (idx % 4) === 0) return DIP_BROWN;
      return idx % 2 ? DIP_OLIVE : DIP_GREEN;
    }
    const bm = BLOOM_MONTHS[baseName];
    if (bm && bm.includes(month) && ps?.length && (idx % 10) < 6) return ps[0];
    return GREEN_FOL[idx % GREEN_FOL.length];
  };
  const tmat = holed(new MeshLambertMaterial({ vertexColors: true }), "", true), kitTmat = holed(new MeshLambertMaterial({ vertexColors: true }), "kit", true), lowTG = lowTrees();
  disposables.push(tmat, kitTmat);
  // the kit's trees (bàng, sao, dầu, or regional species) in LOD0 (near) and LOD1 (mid), and lowTrees() beyond;
  // procedural tgs[k] stands in for the near/mid bands until the kit packs arrive
  const treeTiles = [];
  let catTrees = null;
  const catalogTrees = () => {
    if (catTrees?.length) return catTrees;
    const fromKinds = w.lifeKinds?.treeList?.();
    if (fromKinds?.length) return (catTrees = fromKinds);
    const sl = slotOf("flora", "street_tree"), pref = sl?.prefixes;
    const rank = (id) => {
      if (!pref) return 0;
      const i = pref.findIndex((p) => id === p || id.startsWith(`${p}.`));
      return i < 0 ? 1e9 : i;
    };
    const list = archetypesOf("flora")
      .filter((a) => a.class === "tree" && (!pref || rank(a.id) < 1e9) && visualOf(a.id)?.model)
      .sort((a, b) => rank(a.id) - rank(b.id))
      .map((a) => visualOf(a.id).model);
    if (list.length) catTrees = [...new Set(list)];
    return catTrees || [];
  };
  const modelOf = (tt) => {
    if (tt.model) return tt.model;
    const fromK = w.lifeKinds?.tree?.(tt.k, tt.x, tt.y);
    if (fromK) return (tt.model = fromK);
    const list = catalogTrees();
    return list.length ? list[tt.k % list.length] : null;
  };
  // the crowns near a point: the one query of where the crowns are (systems/start.js's first view, mode.js's label pass,
  // regress 210's measure). Each street and park tree as the crown of the model its tile draws near (the catalog's pick,
  // setLifeKinds, else the kind's kit tree; kit.json size: as round as its width, its top at its height; the procedural
  // shape's bounds where the kit has none), on 24 m cells. → [[x, z (height), y, r, kind]] within R of (x, y), scene m.
  const crownOf = new Map(), crown = (model, k) => {
    if (!crownOf.has(model)) {
      const sz = kitInfo(model)?.size, b = sz ? null : (tgs[k].computeBoundingBox(), tgs[k].boundingBox), r = sz ? Math.max(sz[0], sz[2]) / 2 : Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
      crownOf.set(model, [(sz ? sz[1] : b.max.y) - r, r]);
    }
    return crownOf.get(model);
  };
  const crownG = new Map(), ck = (i, j) => i * 65536 + j, tileOf = new Map();
  treeAt.forEach((all, k) => { for (const [x, y] of all) { const q = ck(Math.floor(x / 24), Math.floor(y / 24)); (crownG.get(q) || crownG.set(q, []).get(q)).push([x, y, k]); } });
  w.crowns = (x, y, R) => {
    const out = [], n = Math.ceil(R / 24), i0 = Math.floor(x / 24), j0 = Math.floor(y / 24);
    for (let i = i0 - n; i <= i0 + n; i++) for (let j = j0 - n; j <= j0 + n; j++) for (const [cx, cy, k] of crownG.get(ck(i, j)) || []) {
      if (Math.hypot(cx - x, cy - y) >= R) continue;
      const tt = tileOf.get(`${Math.floor(cx / tile)},${Math.floor(cy / tile)}|${k}`);
      const list = catalogTrees(), tn = tt ? modelOf(tt) : (list.length ? list[k % list.length] : null);
      const [h, r] = tn ? crown(tn, k) : [6.7, 6]; // (no catalog yet: any kind may come, so a crown at the camera's height)
      out.push([cx, gnd(cx, cy) + h, cy, r, k]);
    }
    return out;
  };
  treeAt.forEach((all, k) => {
    const byTile = new Map();
    for (const p of all) { const key = `${Math.floor(p[0] / tile)},${Math.floor(p[1] / tile)}`; (byTile.get(key) || byTile.set(key, []).get(key)).push(p); }
    for (const [key, list] of byTile) {
      const ms = [new InstancedMesh(tgs[k], tmat, list.length)];
      ms[0].castShadow = true;
      list.forEach(([x, y], i) => {
        const s = 0.84 + r() * 0.30, ry = r() * 6.28, sy = s * (0.92 + r() * 0.18), c = new Color(k === 0 && redBang && r() < 0.35 ? "#f0a070" : leaf[(i * 7 + k) % leaf.length]);
        tmpM.compose(tmpP.set(x, gnd(x, y), -y), tmpQ.setFromAxisAngle(UP, ry), tmpS.set(s, sy, s)); // (both drawn at real sizes)
        for (const m of ms) { m.setMatrixAt(i, tmpM); m.setColorAt(i, c); }
      });
      for (const m of ms) { m.computeBoundingSphere(); disposables.push(m); } // (data only, not in the scene: treePools draw them)
      const [i0, j0] = key.split(",").map(Number);
      treeTiles.push({ x: (i0 + 0.5) * tile, y: (j0 + 0.5) * tile, far: ms[0], k, has0: false, has1: false });
      tileOf.set(`${key}|${k}`, treeTiles[treeTiles.length - 1]);
      treeTiles[treeTiles.length - 1].model = w.lifeKinds?.tree?.(k, (i0 + 0.5) * tile, (j0 + 0.5) * tile) || null; // (the catalog's street tree, when entry had it: drawn so from the first frame)
    }
  });
  w.treeTiles = treeTiles;
  w.treeNumbers ??= createTreeNumbers(w, treeTiles);
  w.onTreeTilesReady?.(treeTiles, w);
  // trees per kind and distance band: procedural "mid"/"mids" until the kit arrives, kit LOD0 near (< ~50 m / lodBands),
  // kit LOD1 in the mid band up to TREE_D, and "low" (lowTrees) beyond up to the haze; rebucketed every 6 m / 8 deg,
  // crossfaded via lodF with zero popping
  const treePools = [0, 1, 2].map((k) => {
    const n = Math.max(1, treeTiles.filter((t) => t.k === k).reduce((a, t) => a + t.far.count, 0));
    const mk = (g, cast) => {
      const m = new InstancedMesh(g.clone(), tmat, n);
      m.instanceColor = new InstancedBufferAttribute(new Float32Array(n * 3), 3);
      m.geometry.setAttribute("lodF", new InstancedBufferAttribute(new Float32Array(n * 4), 4));
      m.count = 0; m.castShadow = cast; w.markRefl?.(m); scene.add(m);
      return m;
    };
    return { mid: mk(tgs[k], false), mids: mk(tgs[k], true), low: mk(lowTG[k], false) }; // (mids: inside the shadow box, casting)
  });
  const kitPools = new Map(); // `${modelKey}|${cast}` → { m, cap, idx, fade, modelKey, cast }
  const dropKitGeo = (g) => { for (const k of Object.keys(g.attributes)) if (k !== "lodF" && k !== "paintA" && k !== "paintB") g.deleteAttribute(k); g.setIndex(null); g.dispose(); };
  /** The distance (camera → tree) where the mid-band trees give way to lowTrees(). */
  const TREE_D = () => (w.lodTier === "clean" ? 80 : 220); // (220, owner 2026-12-06: the full shapes farther; the same instance buffers, no GPU memory)
  const TREE_KEEP_R = 75, TREE_ORBIT_PAD = 16;
  const tbAt = [Infinity, Infinity, 0];
  let tbTier = "";
  const putKit = (modelKey, cast, fade, ttIdx, i) => {
    const k = `${modelKey}|${cast}`;
    let p = kitPools.get(k);
    if (!p) kitPools.set(k, (p = { m: null, cap: 0, idx: [], fades: [], modelKey, cast }));
    p.idx.push(ttIdx, i);
    p.fades.push(fade);
  };
  function tbucket() {
    const { turned, wedgeNow, inWedge, inShadow, FAR_R } = w;
    const cx = camera.position.x, cz = camera.position.z;
    const hasPl = Array.isArray(w.pl) && Number.isFinite(w.pl[0]) && Number.isFinite(w.pl[1]);
    const usePl = hasPl && Math.hypot(cx - w.pl[0], cz + w.pl[1]) <= 18;
    const ax = usePl ? w.pl[0] : cx, az = usePl ? -w.pl[1] : cz;
    if (Math.hypot(ax - tbAt[0], az - tbAt[1]) < 6 && !turned(tbAt) && tbTier === w.lodTier) {
      w.treeNumbers?.update?.(ax, -az);
      return;
    }
    tbAt[0] = ax; tbAt[1] = az; tbAt[2] = wedgeNow(); tbTier = w.lodTier;
    w.treeNumbers?.update?.(ax, -az);
    const TD = TREE_D(), FT = FAR_R * 1.6, fm = [0, 0, TD * 0.9, TD * 1.1], fl = [TD * 0.9, TD * 1.1, 0, 0];
    const keepR = w.lodTier === "clean" ? 36 : TREE_KEEP_R, orbitPad = w.lodTier === "clean" ? 8 : TREE_ORBIT_PAD;
    const fovY = (camera.fov * Math.PI) / 180, viewH = renderer?.domElement?.clientHeight || renderer?.domElement?.height || 900;
    const cnt = treePools.map(() => [0, 0, 0]);
    for (const p of kitPools.values()) { p.idx.length = 0; p.fades.length = 0; }
    for (let ttIdx = 0; ttIdx < treeTiles.length; ttIdx++) {
      const tt = treeTiles[ttIdx], tn = modelOf(tt);
      const a0 = tn ? getAsset(tn) : null, a1 = tn ? getAsset(`${tn}@1`) : null;
      const hasKit = !!(a0 || a1);
      let use0 = false, use1 = false, D0 = 0, f0 = fm, f1 = fm;
      if (hasKit) {
        if (w.lodTier === "clean") {
          if (a1) { D0 = 0; use1 = true; } else { D0 = TD; use0 = true; }
        } else if (a0 && a1) {
          const F = lodFull(tn), bands = F ? lodBands(F, { fovY, viewH, tier: w.lodTier, minD: 30 }) : null, b0 = bands?.[0];
          D0 = b0 && b0.level === 0 && isFinite(b0.to) ? Math.min(b0.to, TD * 0.85) : (!F ? Math.min(50, TD * 0.85) : TD);
          use0 = D0 > 0; use1 = D0 < TD;
          if (use0 && use1) { f0 = [0, 0, D0 * 0.9, D0 * 1.1]; f1 = [D0 * 0.9, D0 * 1.1, TD * 0.9, TD * 1.1]; }
        } else if (a0) { D0 = TD; use0 = true; }
        else { D0 = 0; use1 = true; }
      }
      const P = treePools[tt.k], X = tt.far.instanceMatrix.array, Cc = tt.far.instanceColor.array, c = cnt[tt.k];
      for (let i = 0; i < tt.far.count; i++) {
        const px = X[i * 16 + 12], pz = X[i * 16 + 14], dx = px - ax, dz = pz - az, d = Math.hypot(dx, dz);
        if (d >= keepR && !inWedge(dx, dz, d)) continue;
        if (!hasKit) {
          if (d < TD * 1.1 + orbitPad) { const s = inShadow(px, pz) ? 2 : 0, M = s ? P.mids : P.mid, j = c[s]++; M.instanceMatrix.array.set(X.subarray(i * 16, i * 16 + 16), j * 16); M.instanceColor.array.set(Cc.subarray(i * 3, i * 3 + 3), j * 3); M.geometry.attributes.lodF.array.set(fm, j * 4); }
        } else {
          const sh = inShadow(px, pz) ? 1 : 0;
          if (use0 && d < (use1 ? D0 : TD) * 1.1 + orbitPad) putKit(tn, sh, f0, ttIdx, i);
          if (use1 && (!use0 || d > Math.max(0, D0 * 0.9 - orbitPad)) && d < TD * 1.1 + orbitPad) putKit(`${tn}@1`, sh, f1, ttIdx, i);
        }
        if (d > Math.max(0, TD * 0.9 - orbitPad) && d < FT) { const j = c[1]++; P.low.instanceMatrix.array.set(X.subarray(i * 16, i * 16 + 16), j * 16); P.low.instanceColor.array.set(Cc.subarray(i * 3, i * 3 + 3), j * 3); P.low.geometry.attributes.lodF.array.set(fl, j * 4); }
      }
    }
    treePools.forEach((P, k) => { for (const [m, n] of [[P.mid, cnt[k][0]], [P.low, cnt[k][1]], [P.mids, cnt[k][2]]]) { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = m.geometry.attributes.lodF.needsUpdate = true; if (n) m.computeBoundingSphere(); } });
    for (const p of kitPools.values()) {
      const n = p.idx.length >> 1;
      if (!n) { if (p.m) { p.m.count = 0; p.m.visible = false; } continue; }
      const baseName = p.modelKey.split("@")[0], tinted = !!kitInfo(baseName)?.tint?.includes(1);
      if (n > p.cap) {
        if (p.m) {
          scene.remove(p.m);
          free(p.m.instanceMatrix.array, p.m.instanceColor?.array, p.m.geometry.attributes.lodF?.array, p.m.geometry.attributes.paintA?.array, p.m.geometry.attributes.paintB?.array);
          dropKitGeo(p.m.geometry); p.m.dispose();
        }
        p.cap = Math.ceil(n * 1.4) + 16;
        const m = new InstancedMesh(getAsset(p.modelKey).geometry, tinted ? kitTmat : tmat, p.cap);
        dress(m);
        m.material = wear(m.material);
        m.instanceColor = new InstancedBufferAttribute(new Float32Array(p.cap * 3), 3);
        m.geometry.setAttribute("lodF", new InstancedBufferAttribute(new Float32Array(p.cap * 4), 4));
        if (tinted) {
          m.geometry.setAttribute("paintA", new InstancedBufferAttribute(new Float32Array(p.cap * 3), 3));
          m.geometry.setAttribute("paintB", new InstancedBufferAttribute(new Float32Array(p.cap * 3), 3));
        }
        m.castShadow = !!p.cast;
        m.count = 0; m.visible = false; w.markRefl?.(m); scene.add(m);
        p.m = m;
      }
      const m = p.m, IM = m.instanceMatrix.array, IC = m.instanceColor.array, LF = m.geometry.attributes.lodF.array;
      const PA = tinted ? m.geometry.attributes.paintA?.array : null, PB = tinted ? m.geometry.attributes.paintB?.array : null;
      const fades = p.fades, idx = p.idx;
      const bm = dress(m);
      m.material = wear(bm);
      if (bm?.map && m.material.map !== bm.map) { m.material.map = bm.map; m.material.needsUpdate = true; }
      for (let j = 0; j < n; j++) {
        const tt = treeTiles[idx[j * 2]], i = idx[j * 2 + 1];
        IM.set(tt.far.instanceMatrix.array.subarray(i * 16, i * 16 + 16), j * 16);
        IC.set(tt.far.instanceColor.array.subarray(i * 3, i * 3 + 3), j * 3);
        LF.set(fades[j], j * 4);
        if (PA && PB) {
          const pa = treePaint(baseName, tt.x * 13 + tt.y * 7 + i);
          PA[j * 3] = pa[0]; PA[j * 3 + 1] = pa[1]; PA[j * 3 + 2] = pa[2];
          PB[j * 3] = 1; PB[j * 3 + 1] = 1; PB[j * 3 + 2] = 1;
        }
      }
      m.castShadow = !!p.cast; m.count = n; m.visible = true;
      m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = m.geometry.attributes.lodF.needsUpdate = true;
      if (PA && PB) m.geometry.attributes.paintA.needsUpdate = m.geometry.attributes.paintB.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }
  const req0 = new Set(), req1 = new Set();
  function kitLife() {
    let changed = false;
    for (const tt of treeTiles) {
      const tn = modelOf(tt); // (divlife: a regional tree of the catalog for this tile, setLifeKinds)
      if (!tn) continue;
      if (!tt.has0) {
        if (getAsset(tn)) { tt.has0 = true; changed = true; }
        else if (!req0.has(tn)) { req0.add(tn); if (needLevel(tn, 0) && getAsset(tn)) { tt.has0 = true; changed = true; } }
      }
      if (w.levelsOn && !tt.has1) {
        if (getAsset(`${tn}@1`)) { tt.has1 = true; changed = true; }
        else if (!req1.has(tn)) { req1.add(tn); if (needLevel(tn, 1) && getAsset(`${tn}@1`)) { tt.has1 = true; changed = true; } }
      }
    }
    if (changed) tbAt[0] = Infinity;
  }
  return {
    draw: tbucket,
    kitLife,
    levelsOn: kitLife,
    lodTier() { tbAt[0] = Infinity; },
    lifeKinds(k) {
      catTrees = k?.treeList?.() || null;
      for (const tt of treeTiles) {
        const next = k?.tree?.(tt.k, tt.x, tt.y) || null;
        if (tt.model !== next) { tt.model = next; tt.has0 = tt.has1 = false; }
      }
      tbAt[0] = Infinity;
    },
    levels: () => treeTiles.some((tt) => {
      const tn = modelOf(tt);
      return tn && ((!tt.has0 && !!getAsset(tn)) || (w.levelsOn && !tt.has1 && !!getAsset(`${tn}@1`)));
    }),
    dispose() { w.treeNumbers?.dispose?.(); },
  };
} });
