// real3: ground cover near the camera on the country layer: rice by stage on paddies and northern terraces, grass,
// weeds and reeds, GPU-instanced (one InstancedMesh per model and level). What grows where is data: spawn.json
// country.cover (classes, stage, slope, region → catalog ids, density, radius); the models are the catalog's
// (visualOf → the kit's "cover" pack, foliage material with wind). Deterministic: the plants of a world cell come
// from its hash, so the same ground grows the same plants when you come back. The ground shader's paddies read as
// canopy past `uCover` (ground.js), so the field goes on where the instances stop.
//
//   const cv = createCover(world, stream, {phone});  cv.update(px, py) every frame;  cv.setStage("ripe");  cv.dispose()
import { Group, InstancedMesh, Matrix4, Quaternion, Vector3 } from "../../vendor/three/three.module.js";
import { countryRules, loadCatalog, loadDomain, visualOf } from "../../core/entities.js";
import { getAsset, levelsOf, loadPack, needLevel } from "./assets.js";
import { GROUND } from "./ground.js";

/** Around the player: no plants within `clear` m, heights scaled from `low` at r0 to full at r1 (cover.test.mjs: within
 * 6 m no plant taller than 0.6 × a 1.6 m eye). */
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
export function planCover(rules, probe, px, py, { phone = false, stage = "grow", model = (id) => id } = {}) {
  const out = new Map(), R0 = rules.radius_m?.[phone ? "phone" : "desk"] ?? 30;
  const add = (m, x, y, z, yaw, sy = 1) => { if (!m) return; (out.get(m) || out.set(m, []).get(m)).push([x, y, z, yaw, sy]); };
  for (const k of rules.kinds || []) {
    const R = k.radius_m?.[phone ? "phone" : "desk"] ?? R0, cls = new Set(k.classes || []);
    const fit = (x, y) => {
      if (probe.off?.(x, y) || !cls.has(probe.cls(x, y))) return null;
      const z = probe.h(x, y); if (z == null) return null;
      if (k.slope_min) { const zx = probe.h(x + 3, y), zy = probe.h(x, y + 3); if (zx == null || zy == null || Math.hypot(zx - z, zy - z) / 3 < k.slope_min) return null; }
      if (k.regions && !k.regions.includes(probe.region(x, y))) return null;
      return z;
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
        add(model(pickW(list, h2(Math.floor(x / 24), Math.floor(y / 16), 7))), x, y, z, 0, Math.max(0.3, Math.min(1, (R - r) / (0.3 * R), EYE.low + (1 - EYE.low) * Math.min(1, Math.max(0, (r - EYE.r0) / (EYE.r1 - EYE.r0))))));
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

export function createCover(world, stream, { phone = false, half = () => 0, kick = null } = {}) {
  const root = new Group(); root.name = "cover"; world.scene.add(root);
  let rules = null, stage = "grow", last = null, want = null, dead = false, ready = false, lod1 = 12;
  const meshes = new Map(); // key (model@level) → InstancedMesh
  const R = () => rules?.radius_m?.[phone ? "phone" : "desk"] ?? 30;
  const M = 200, base = new URL("data/catalog/", document.baseURI).href;
  Promise.all([loadCatalog({ base }), loadDomain("flora", { base }), loadPack("cover")]).then(([, , pack]) => {
    if (dead) return;
    rules = countryRules()?.cover || null; ready = !!rules && pack.size > 0; // (no pack: no plants, the paddies stay canopy)
    lod1 = rules?.lod1_m ?? 12;
    if (ready) { GROUND.uCover.value = R(); last = null; if (want) api.update(...want); kick?.(); } // (the player may stand still: no update comes)
  }).catch((e) => console.warn("game: cover", e));
  const toMap = (x, y) => { const [X, Y] = stream.F.toM(x, y), f = stream.frame; return [f.x + X / M, f.y - Y / M]; };
  const probe = {
    cls: (x, y) => stream.classAt(...toMap(x, y)),
    h: (x, y) => stream.heightAt(x, y),
    region: (x, y) => stream.regionAt?.(...toMap(x, y)) ?? null,
    // inside the scene square (the diorama's own ground) or on a street tile's road or building: none (4 m cells, memo)
    off: (x, y) => {
      const hf = half(); if (Math.abs(x) < hf && Math.abs(y) < hf) return true;
      const d = stream.detail; if (!d) return false;
      const k = Math.floor(x / 4) * 65536 + Math.floor(y / 4);
      if (!memo.has(k)) memo.set(k, !!(d.hit(x, y, 2) || d.nearRoad(x, y, 4)));
      return memo.get(k);
    },
  };
  const memo = new Map();
  const tM = new Matrix4(), tQ = new Quaternion(), tS = new Vector3(1, 1, 1), tP = new Vector3(), UP = new Vector3(0, 1, 0);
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
  function rebuild(px, py) {
    memo.clear();
    const plan = planCover(rules, probe, px, py, { phone, stage, model: (id) => (id ? visualOf(id)?.model || null : null) });
    for (const m of meshes.values()) m.count = 0;
    for (const [model, list] of plan) {
      const far = levelsOf(model).includes(1) && needLevel(model, 1) ? list.filter((p) => Math.hypot(p[0] - px, p[1] - py) > lod1) : [];
      const nearL = far.length ? list.filter((p) => Math.hypot(p[0] - px, p[1] - py) <= lod1) : list;
      for (const [name, L] of [[model, nearL], [`${model}@1`, far]]) {
        if (!L.length) continue;
        const m = mesh(name, L.length); if (!m) continue;
        L.forEach(([x, y, z, yaw, sy], i) => { m.setMatrixAt(i, tM.compose(tP.set(x, z, -y), tQ.setFromAxisAngle(UP, yaw), tS.set(1, sy, 1))); });
        m.count = L.length; m.instanceMatrix.needsUpdate = true;
      }
    }
  }
  const api = {
    root,
    /** Every frame with the player's scene metres: re-plans after 3 m (or a stage change). */
    update(px, py) {
      want = [px, py];
      if (!ready || dead) return;
      if (last && Math.hypot(px - last[0], py - last[1]) < 3 && last[2] === stage) return;
      last = [px, py, stage];
      rebuild(px, py); // ponytail: a whole re-plan (~2–4k cells) per 3 m; per-chunk caching if it shows in the frame
    },
    /** A finer ground tile came in (stream.js build): plan again where the player stands (an idle game sends no update). */
    again() { if (want && ready && !dead) { last = null; api.update(...want); kick?.(); } },
    /** A new scene (another frame): re-plan on the next update. */
    reset() { last = null; },
    setStage(s) { if (s && s !== stage) { stage = s; last = null; } },
    stats: () => ({ meshes: meshes.size, instances: [...meshes.values()].reduce((s, m) => s + m.count, 0) }),
    dispose() { dead = true; GROUND.uCover.value = 0; for (const m of meshes.values()) m.dispose(); root.removeFromParent(); meshes.clear(); },
  };
  return api;
}
