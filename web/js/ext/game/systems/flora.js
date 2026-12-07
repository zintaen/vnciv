// The trees: in parks (illustrative placement inside the mapped parks) and along streets, kept off buildings; the
// kit's trees (bàng, sao, dầu) in the tiles near the player, the lighter procedural ones farther, crossfaded.
import { Color, InstancedBufferAttribute, InstancedMesh, MeshLambertMaterial } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { getAsset, needLevel, dress, kitInfo } from "../assets.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, holed } from "../world/materials.js";
import { lowTrees } from "../world/meshes.js";
import { vnParts, now as clockNow } from "../../../core/clock.js";

register("scene", { id: "flora", order: 410, at: { draw: 150, view: 700, kitLife: 955 }, build(w) {
  const { phone, ground, scene, camera, disposables, tile, treeR: r, tgs, treeAt } = w;
  const month = vnParts(clockNow()).m, redBang = month === 12 || month <= 2; // bàng leaves turn red in the cool months
  const leaf = ["#ffffff", "#e8f2d8", "#f4f8e0", "#dcebc8", "#fff3d8", "#eef6e4"];
  const tmat = holed(new MeshLambertMaterial({ vertexColors: true }), "", true), lowTG = lowTrees();
  // the kit's trees (bàng, sao, dầu) in the tiles near the player, the lighter procedural ones farther (view() swaps them)
  const treeTiles = [], TREEK = ["tree_bang", "tree_sao", "tree_dau"];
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
      const tt = tileOf.get(`${Math.floor(cx / tile)},${Math.floor(cy / tile)}|${k}`), [h, r] = w.lifeKinds ? crown(tt?.model || TREEK[k], k) : [6.7, 6]; // (no catalog yet: any kind may come, so a crown at the camera's height)
      out.push([cx, ground(cx, cy) + h, cy, r, k]);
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
        const s = 0.82 + r() * 0.36, ry = r() * 6.28, sy = s * (0.9 + r() * 0.25), c = new Color(k === 0 && redBang && r() < 0.35 ? "#f0a070" : leaf[(i * 7 + k) % leaf.length]);
        tmpM.compose(tmpP.set(x, ground(x, y), -y), tmpQ.setFromAxisAngle(UP, ry), tmpS.set(s, sy, s)); // (both drawn at real sizes)
        for (const m of ms) { m.setMatrixAt(i, tmpM); m.setColorAt(i, c); }
      });
      for (const m of ms) { m.computeBoundingSphere(); disposables.push(m); } // (data only, not in the scene: treePools draw them)
      const [i0, j0] = key.split(",").map(Number);
      treeTiles.push({ x: (i0 + 0.5) * tile, y: (j0 + 0.5) * tile, far: ms[0], near: null, nearOn: false, k });
      tileOf.set(`${key}|${k}`, treeTiles[treeTiles.length - 1]);
      treeTiles[treeTiles.length - 1].model = w.lifeKinds?.tree?.(k, (i0 + 0.5) * tile, (j0 + 0.5) * tile) || null; // (the catalog's street tree, when entry had it: drawn so from the first frame)
    }
  });
  // the procedural trees outside the near kit tiles, per kind: "mid" (the full shapes) within TREE_D of the camera,
  // "low" (lowTrees) beyond, up to the haze; rebucketed per instance every KB_STEP m (tbucket), crossfaded
  const treePools = [0, 1, 2].map((k) => {
    const n = Math.max(1, treeTiles.filter((t) => t.k === k).reduce((a, t) => a + t.far.count, 0));
    const mk = (g, cast) => {
      const m = new InstancedMesh(g.clone(), tmat, n);
      m.instanceColor = new InstancedBufferAttribute(new Float32Array(n * 3), 3);
      m.geometry.setAttribute("lodF", new InstancedBufferAttribute(new Float32Array(n * 4), 4));
      m.count = 0; m.castShadow = cast; scene.add(m);
      return m;
    };
    return { mid: mk(tgs[k], false), mids: mk(tgs[k], true), low: mk(lowTG[k], false) }; // (mids: inside the shadow box, casting)
  });
  /** The distance (camera → tree) where the procedural trees give way to the far ones. */
  const TREE_D = () => (phone || w.lodTier === "clean" ? 80 : 220); // (desktop 220, owner 2026-12-06: the full shapes farther; the same instance buffers, no GPU memory)
  const tbAt = [Infinity, Infinity, 0];
  function tbucket() {
    const { turned, wedgeNow, inWedge, inShadow, FAR_R } = w;
    const cx = camera.position.x, cz = camera.position.z;
    if (Math.hypot(cx - tbAt[0], cz - tbAt[1]) < 6 && !turned(tbAt)) return;
    tbAt[0] = cx; tbAt[1] = cz; tbAt[2] = wedgeNow();
    const TD = TREE_D(), FT = FAR_R * 1.6, fm = [0, 0, TD * 0.9, TD * 1.1], fl = [TD * 0.9, TD * 1.1, 0, 0];
    const cnt = treePools.map(() => [0, 0, 0]);
    for (const tt of treeTiles) {
      if (tt.nearOn) continue;
      const P = treePools[tt.k], X = tt.far.instanceMatrix.array, Cc = tt.far.instanceColor.array, c = cnt[tt.k];
      for (let i = 0; i < tt.far.count; i++) {
        const dx = X[i * 16 + 12] - cx, dz = X[i * 16 + 14] - cz, d = Math.hypot(dx, dz);
        if (!inWedge(dx, dz, d)) continue;
        if (d < TD * 1.1 + 6) { const s = inShadow(X[i * 16 + 12], X[i * 16 + 14]) ? 2 : 0, M = s ? P.mids : P.mid, j = c[s]++; M.instanceMatrix.array.set(X.subarray(i * 16, i * 16 + 16), j * 16); M.instanceColor.array.set(Cc.subarray(i * 3, i * 3 + 3), j * 3); M.geometry.attributes.lodF.array.set(fm, j * 4); }
        if (d > TD * 0.9 - 6 && d < FT) { const j = c[1]++; P.low.instanceMatrix.array.set(X.subarray(i * 16, i * 16 + 16), j * 16); P.low.instanceColor.array.set(Cc.subarray(i * 3, i * 3 + 3), j * 3); P.low.geometry.attributes.lodF.array.set(fl, j * 4); }
      }
    }
    treePools.forEach((P, k) => { for (const [m, n] of [[P.mid, cnt[k][0]], [P.low, cnt[k][1]], [P.mids, cnt[k][2]]]) { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = m.geometry.attributes.lodF.needsUpdate = true; if (n) m.computeBoundingSphere(); } });
  }
  return {
    draw: tbucket,
    view(x, y) {
      for (const tt of treeTiles) {
        const n = !!tt.near && Math.hypot(tt.x - x, tt.y - y) < tile * (phone ? 0.95 : 1.45); // (desktop: the kit trees a tile farther; their meshes exist already)
        if (tt.near) tt.near.visible = n;
        if (n !== tt.nearOn) { tt.nearOn = n; tbAt[0] = Infinity; }
      }
    },
    kitLife() {
      for (const tt of treeTiles) {
        const tn = tt.model || TREEK[tt.k]; // (divlife: a regional tree of the catalog for this tile, setLifeKinds)
        const a = !tt.near && needLevel(tn, 1) && (getAsset(`${tn}@1`) || getAsset(tn)); // (LOD1: these tiles reach ~240 m, past LOD0's band; fetched for them, kitLife runs again when it lands)
        if (!a) continue;
        const f = tt.far, m = new InstancedMesh(a.geometry, tmat, f.count); dress(m); // (a kit plant: wind, leaf cards and their shadows on tmat)
        m.instanceMatrix.array.set(f.instanceMatrix.array);
        if (f.instanceColor) m.instanceColor = f.instanceColor.clone();
        m.castShadow = true; m.computeBoundingSphere(); m.visible = false; tt.near = m; tt.nearModel = tn; scene.add(m);
      }
      tbAt[0] = Infinity;
    },
    lifeKinds(k) {
      for (const tt of treeTiles) {
        tt.model = k.tree?.(tt.k, tt.x, tt.y) || null;
        if (tt.near && tt.nearModel !== (tt.model || TREEK[tt.k])) { tt.near.removeFromParent(); tt.near.dispose(); tt.near = null; tt.nearOn = false; }
      }
    },
    levels: () => treeTiles.some((t) => !t.near),
  };
} });
