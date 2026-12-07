// real3: ground cover near the camera on the country layer: rice by stage on paddies and northern terraces, grass,
// weeds and reeds, GPU-instanced (one InstancedMesh per model and level). What grows where is data: spawn.json
// country.cover (classes, stage, slope, region → catalog ids, density, radius); the models are the catalog's
// (visualOf → the kit's "cover" pack, foliage material with wind). Deterministic: the plants of a world cell come
// from its hash, so the same ground grows the same plants when you come back. The ground shader's paddies read as
// canopy past `uCover` (ground.js), so the field goes on where the instances stop.
//
//   const cv = createCover(world, stream, {phone});  cv.update(px, py) every frame;  cv.setStage("ripe");  cv.dispose()
import { BufferAttribute, BufferGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, Quaternion, Vector3 } from "../../vendor/three/three.module.js";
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
export function planCover(rules, probe, px, py, { phone = false, stage = "grow", model = (id) => id } = {}) {
  const out = new Map(), R0 = rules.radius_m?.[phone ? "phone" : "desk"] ?? 30, h0 = probe.h(px, py), zp = h0 == null ? null : h0 + (probe.dz ? probe.dz(px, py) : 0);
  const add = (m, x, y, z, yaw, sy = 1) => { if (!m) return; (out.get(m) || out.set(m, []).get(m)).push([x, y, z, yaw, sy]); };
  for (const k of rules.kinds || []) {
    const R = k.radius_m?.[phone ? "phone" : "desk"] ?? R0, cls = new Set(k.classes || []);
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
  // scene metres → map units (stream.F.toM inlined, one coordinate each: no array per probe, thousands a re-plan)
  const mX = (x, y) => { const f = stream.F; return stream.frame.x + (f.a * x + f.b * y + f.tx) / M; };
  const mY = (x, y) => { const f = stream.F; return stream.frame.y - (f.c * x + f.d * y + f.ty) / M; };
  // inside the scene square on a desktop: a city park's lawn grows the grass kind (PARK_CLS) on the diorama's ground
  const inSq = (x, y) => { const hf = half(); return Math.abs(x) < hf && Math.abs(y) < hf; }, park = !phone && stream.inPark;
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
  // real3: the terraced ground near the player (terraceDz), a mesh of grid_m cells within radius_m, rebuilt after a
  // quarter of the radius; only the cells that step are drawn (the tiles' ground elsewhere)
  let terr = null, tAt = null;
  const tk = () => rules?.kinds?.find((k) => k.steps) || null, tR = () => tk()?.steps.radius_m[phone ? "phone" : "desk"] ?? 0;
  function terraces(px, py) {
    const k = tk(), R = tR();
    if (!k || !R) return;
    if (tAt && Math.hypot(px - tAt[0], py - tAt[1]) < R / 4 && tAt[2] === stage) return;
    const g = k.steps.grid_m[phone ? "phone" : "desk"], N = Math.ceil((2 * R) / g), P = N + 1, cx = Math.round(px / g) * g, cy = Math.round(py / g) * g;
    const paint = stream.groundPaint?.(mX(cx, cy), mY(cx, cy));
    if (!paint) return;
    tAt = [cx, cy, stage];
    const pos = new Float32Array(3 * P * P), col = new Float32Array(3 * P * P), cls = new Uint8Array(N * N), up = new Uint8Array(P * P);
    const c3 = new Color(), pal = new Float32Array(3 * 256); // (the classes' colours once, not a colour string parsed per vertex)
    for (let c = 0; c < 256; c++) { c3.set(paint.color(c)); pal[3 * c] = c3.r; pal[3 * c + 1] = c3.g; pal[3 * c + 2] = c3.b; }
    for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) {
      const x = cx - R + i * g, y = cy - R + j * g, v = j * P + i, z = stream.heightRaw(x, y) ?? 0, dz = terraceDz(k, probe, x, y, Math.hypot(x - cx, y - cy), R);
      pos[3 * v] = x; pos[3 * v + 1] = z + dz + 0.05; pos[3 * v + 2] = -y; up[v] = dz > 0.01 ? 1 : 0;
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) cls[j * N + i] = probe.cls(cx - R + (i + 0.5) * g, cy - R + (j + 0.5) * g) ?? 15;
    for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) { // (vertex colour: its cell's class, as the tiles')
      const c = 3 * cls[Math.min(N - 1, j) * N + Math.min(N - 1, i)], v = 3 * (j * P + i);
      col[v] = pal[c]; col[v + 1] = pal[c + 1]; col[v + 2] = pal[c + 2];
    }
    const idx = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = j * P + i, b = a + 1, c = a + P, d = c + 1;
      if (up[a] | up[b] | up[c] | up[d]) idx.push(a, b, c, b, d, c);
    }
    if (terr) { root.remove(terr); terr.geometry.dispose(); }
    if (!idx.length) { terr = null; return; } // (no terraced slope here; a finer tile coming in asks again: again())
    const geo = new BufferGeometry(), at = groundAttrs(cls, N, 0, paint.W, paint.water);
    geo.setAttribute("position", new BufferAttribute(pos, 3)); geo.setAttribute("color", new BufferAttribute(col, 3));
    geo.setAttribute("lu", new BufferAttribute(at.lu, 4, true)); geo.setAttribute("gw0", new BufferAttribute(at.w0, 4, true)); geo.setAttribute("gw1", new BufferAttribute(at.w1, 4, true));
    geo.setIndex(idx); geo.computeVertexNormals();
    tmat ??= groundMaterial(new MeshLambertMaterial({ vertexColors: true }), paint.W.rows, true);
    terr = new Mesh(geo, tmat); terr.receiveShadow = !phone; terr.name = "terraces"; root.add(terr);
  }
  let tmat = null;
  const api = {
    root,
    /** The terraces' rise at scene metres (x, y) near the player (0 elsewhere): stream.heightAt adds it. */
    dz(x, y) { return tAt ? terraceDz(tk(), probe, x, y, Math.hypot(x - tAt[0], y - tAt[1]), tR()) : 0; },
    /** Every frame with the player's scene metres: re-plans after 3 m (or a stage change). */
    update(px, py) {
      want = [px, py];
      if (!ready || dead) return;
      if (last && Math.hypot(px - last[0], py - last[1]) < 3 && last[2] === stage) return;
      last = [px, py, stage];
      terraces(px, py);
      rebuild(px, py); // ponytail: a whole re-plan (~2–4k cells) per 3 m; per-chunk caching if it shows in the frame
    },
    /** A finer ground tile came in (stream.js build; map units x0, y0, side): plan again where the player stands (an
     *  idle game sends no update), only when it lies under the plants' or the terraces' ring (a scene switch builds dozens). */
    again(x0, y0, side) {
      if (!want || !ready || dead) return;
      if (side != null) {
        const px = mX(want[0], want[1]), py = mY(want[0], want[1]), r = (Math.max(R(), tR()) + 50) / M;
        if (px < x0 - r || px > x0 + side + r || py < y0 - r || py > y0 + side + r) return;
      }
      last = null; tAt = null; api.update(...want); kick?.(); // (and the terraces on the new ground)
    },
    /** A new scene (another frame): re-plan on the next update. */
    reset() { last = null; tAt = null; },
    setStage(s) { if (s && s !== stage) { stage = s; last = null; } },
    stats: () => ({ meshes: meshes.size, instances: [...meshes.values()].reduce((s, m) => s + m.count, 0) }),
    dispose() { dead = true; GROUND.uCover.value = 0; if (terr) terr.geometry.dispose(); tmat?.dispose(); for (const m of meshes.values()) m.dispose(); root.removeFromParent(); meshes.clear(); },
  };
  return api;
}
