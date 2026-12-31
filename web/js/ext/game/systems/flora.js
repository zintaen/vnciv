// The trees: in parks (illustrative placement inside the mapped parks) and along streets, kept off buildings; the
// kit's trees (bàng, sao, dầu, or the catalog's regional species) crossfaded across LOD0 (near), LOD1 (mid) and the
// lighter procedural lowTrees() beyond, with procedural trees standing in until the kit lands.
import { BufferGeometry, Color, InstancedBufferAttribute, InstancedMesh, MeshLambertMaterial } from "../../../vendor/three/three.module.js";
import { archetypesOf, slotOf, visualOf } from "../../../core/entities.js";
import { register } from "../registry.js";
import { getAsset, needLevel, dress, kitInfo, lodFull, shapeName, slimBy, tallerBy, varied } from "../assets.js";
import { lodBands } from "../look/lod.js";
import { wear } from "../look/shade.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, holed } from "../world/materials.js";
import { hex3 } from "../geom.js";
import { farCrown, lowTrees } from "../world/meshes.js";
import { createTreeNumbers, trunkRadius } from "../world/tree_numbers.js";
import { TRUNK_R, onWire } from "../world/place.js";
import { crownAt, cutCode, ownShape, SLOPE, treeForm } from "../world/treeform.js";
import { vnParts, now as clockNow } from "../../../core/clock.js";
import { free } from "../../../core/util.js";
import { byMain } from "../../../core/space.js";

register("scene", { id: "flora", order: 410, at: { draw: 150, view: 700, kitLife: 955 }, build(w) {
  const { ground, baseGround, scene, camera, renderer, disposables, tile, treeR: r, tgs, treeAt } = w;
  const gnd0 = baseGround || ground, gnd = (x, y) => { const g = gnd0(x, y), s = w.surface?.(x, y) ?? g; return s - g > 0.3 && s - g < 2.5 ? s - 0.1 : g; }; // (on the paving where that lies over the hill: trees of a square in Đà Lạt stood 1.2 m deep in it. More than 2.5 m up is a deck over the tree)
  const month = vnParts(clockNow()).m, cool = (w.C?.origin?.lat ?? 21) > 16.2, redBang = cool && (month === 12 || month <= 2); // bàng leaves turn red in the cool months, north of the Hải Vân pass (the south has no autumn: its crowns stay green)
  const leaf = ["#ffffff", "#e8f2d8", "#f4f8e0", "#dcebc8", "#fff3d8", "#eef6e4"];
  const GREEN_FOL = ["#5c9443", "#4b813a", "#669e4a", "#427434"].map(hex3);
  const WHITE3 = [1, 1, 1], DIP_BROWN = hex3("#a4642e"), DIP_OLIVE = hex3("#7a8a3a"), DIP_GREEN = hex3("#5f8a3a"), SU_FALLBACK = hex3("#f2a6c0");
  const BLOOM_MONTHS = { tree_phuong: [5, 6, 7], tree_bang_lang: [4, 5, 6], tree_gao: [3, 4], tree_ban: [2, 3, 4] };
  const modelPaints = new Map();
  for (const a of archetypesOf("flora")) {
    const m = visualOf(a.id)?.model, ps = visualOf(a.id)?.paints;
    if (m && ps?.length && !modelPaints.has(m)) modelPaints.set(m, ps.map((p) => hex3(Array.isArray(p) ? p[0] : p)));
  }
  const treePaint = (baseName, seedIdx) => {
    baseName = baseName.replace(/_s\d$/, "");
    if (!kitInfo(baseName)?.tint?.includes(1)) return WHITE3;
    const idx = Math.abs(Math.round(seedIdx));
    const ps = modelPaints.get(baseName);
    if (baseName === "tree_su") return ps?.length ? ps[idx % ps.length] : SU_FALLBACK;
    if (baseName === "tree_dipterocarp") {
      if (cool && (month === 12 || month <= 3) && (idx % 4) === 0) return DIP_BROWN;
      return idx % 2 ? DIP_OLIVE : DIP_GREEN;
    }
    const bm = BLOOM_MONTHS[baseName];
    if (bm && bm.includes(month) && ps?.length && (idx % 10) < 6) return ps[0];
    return GREEN_FOL[idx % GREEN_FOL.length];
  };
  const tmat = holed(new MeshLambertMaterial({ vertexColors: true }), "", true), kitTmat = holed(new MeshLambertMaterial({ vertexColors: true }), "kit", true), lowTG = lowTrees(); lowTG.push(lowTG[0]);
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
  // under the power lines (kind 3) stands the tile's own species unless it grows far above them, else the crape myrtle: grown trees, pruned (prune)
  const LOW = "tree_bang_lang", LOW_M = 18;
  const catalogTree = (k, x, y) => { const m = w.lifeKinds?.tree?.(k, x, y) || null; return k !== 3 || !kitInfo(LOW) || (m && kitInfo(m)?.size[1] <= LOW_M) ? m : LOW; };
  const modelOf = (tt) => {
    if (tt.model) return tt.model;
    const fromK = catalogTree(tt.k, tt.x, tt.y);
    if (fromK) return (tt.model = fromK);
    const list = catalogTrees();
    return list.length ? list[tt.k % list.length] : null;
  };
  /** The model of tree i of a tile: its species' shape there. */
  const treeOf = (tt, i) => { const m = modelOf(tt), A = tt.far.instanceMatrix.array; return m && shapeName(m, A[i * 16 + 12], A[i * 16 + 14]); };
  /** The trunk's radius in m where one walks into it. */
  const trunkOf = (tt, i) => { const A = tt.far.instanceMatrix.array, o = i * 16; return trunkRadius(treeOf(tt, i), tt.k, true) * Math.hypot(A[o], A[o + 2]) * treeForm(A[o + 12], A[o + 14]).girth; };
  /** Each trunk of a tile takes the ground it really covers (placed as TRUNK_R, before its species was known). */
  const footing = (tt) => { const occ = w.sp?.occ, A = tt.far.instanceMatrix.array, own = (k) => k === "street"; if (occ) for (let i = 0; i < tt.far.count; i++) { const x = A[i * 16 + 12], y = -A[i * 16 + 14]; for (const d of occ.take(x, y, 0.05, own)) occ.add("street", [[d[0], d[1], trunkOf(tt, i)]]); } };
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
  const crownG = new Map(), crownOfTree = new Map(), ck = (i, j) => i * 65536 + j;
  treeAt.forEach((all, k) => { for (const p of all) { const [x, y] = p, e = [x, y, k, null, 0], q = ck(Math.floor(x / 24), Math.floor(y / 24)); (crownG.get(q) || crownG.set(q, []).get(q)).push(e); crownOfTree.set(p, e); } });
  w.crowns = (x, y, R) => {
    const out = [], n = Math.ceil(R / 24), i0 = Math.floor(x / 24), j0 = Math.floor(y / 24);
    for (let i = i0 - n; i <= i0 + n; i++) for (let j = j0 - n; j <= j0 + n; j++) for (const [cx, cy, k, tt, ti] of crownG.get(ck(i, j)) || []) {
      if (Math.hypot(cx - x, cy - y) >= R) continue;
      const list = catalogTrees(), tn = tt ? modelOf(tt) : (list.length ? list[k % list.length] : null);
      const [h, r] = tn ? crown(tn, k) : [6.7, 6]; // (no catalog yet: any kind may come, so a crown at the camera's height)
      const q = tt?.full ? tt.far.instanceMatrix.array[ti * 16 + 5] / tt.full[ti * 16 + 5] || 1 : 1, top = tt?.top?.[ti] || Infinity; // (pruned round a wire: prune)
      out.push([cx, gnd(cx, cy) + Math.min(h * q, Math.max(0.5 * top, top - r * q)), cy, r * q, k]);
    }
    return out;
  };
  // no wire goes through a crown, and no crown is made small for it: a grown tree is pruned round the wires (treeform.js cutCode), AWAY m from them and POST m from
  // a pole's middle. YOUNG: the share of the trees under a line that were planted there since, half grown (our own estimate: no count of them was found).
  const hash = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };
  const AWAY = 0.35, POST = 0.45, YOUNG = 0.15, spans = w.spans || [], lines = new Map(), lk = (x, y) => ck(Math.floor(x / 30), Math.floor(y / 30));
  for (const s of spans) { const q = lk((s.A[0] + s.B[0]) / 2, -(s.A[2] + s.B[2]) / 2); (lines.get(q) || lines.set(q, []).get(q)).push(s); }
  /** The box a crown stands in, for the copy at A (its instance matrix at o): [its height m, reach(dx, dz): m from the stem that way]. */
  const room = (tt, i, A, o) => {
    const kit = kitInfo(treeOf(tt, i)); if (!kit) return null;
    const f = treeForm(A[o + 12], A[o + 14]), s = Math.hypot(A[o], A[o + 2]), c = A[o] / s, n = A[o + 8] / s;
    return [kit.size[1] * f.tall * A[o + 5], (dx, dz) => s * crownAt(f, kit, Math.atan2(dx * n + dz * c, dx * c - dz * n))];
  };
  function prune(tt) {
    const A = tt.far.instanceMatrix.array, n = tt.far.count; tt.full ||= A.slice();
    A.set(tt.full); tt.cut = tt.top = tt.low = null; tt.main ||= Array.from({ length: n }, (_, i) => byMain(w.sp?.road, A[i * 16 + 12], -A[i * 16 + 14]));
    for (let i = 0; i < n; i++) if (tt.main[i] != null) A[i * 16 + 5] *= tallerBy(treeOf(tt, i), A[i * 16 + 5]); // (its boughs over a main road)
    if (lines.size) underLines(tt, A, n);
    for (let i = 0; i < n; i++) if (tt.main[i]) { // (its boughs hang too low to arch over the road, a young tree under the wires say: it is sawn off over the kerb, as wide as it grew elsewhere; narrower where the one cut there is was made for a pole)
      const o = i * 16, [e, rx, ry] = tt.main[i], S = Math.hypot(A[o], A[o + 2]), q = slimBy(treeOf(tt, i), treeForm(A[o + 12], A[o + 14]), S, A[o + 5], e), c = tt.cut?.subarray(3 * i, 3 * i + 3); if (q >= 1) continue;
      if (c?.[0] > 1.5 && c[1] > 0) { /* (a tree nothing cut has 1, 1, 1) */ for (const k of [0, 2, 8, 10]) A[o + k] *= q; continue; }
      const p = cutCode(60, { wire: [20, 0], pole: [(e + 0.2) / S, Math.atan2((rx * A[o + 8] - ry * A[o]) / S, (rx * A[o] + ry * A[o + 8]) / S)] }); if (c?.[0] > 1.5) c[1] = p[1]; else (tt.cut ||= new Float32Array(3 * n).fill(1)).set(p, 3 * i);
    }
    tt.far.instanceMatrix.needsUpdate = true;
  }
  function underLines(tt, A, n) {
    for (let i = 0; i < n; i++) {
      const o = i * 16, x = A[o + 12], z = A[o + 14], g = A[o + 13], pts = []; let R = room(tt, i, A, o), post = null, m = null, along = null; if (!R) return;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const s of lines.get(lk(x + 30 * a, -z + 30 * b)) || []) {
        const ex = s.B[0] - s.A[0], ez = s.B[2] - s.A[2], E = Math.hypot(ex, ez) || 1, f = Math.min(1, Math.max(0, ((x - s.A[0]) * ex + (z - s.A[2]) * ez) / (E * E))); if (Math.hypot(s.A[0] + ex * f - x, s.A[2] + ez * f - z) > 11) continue; // (no crown reaches that far)
        const N = Math.ceil(2 * E); for (let k = 0; k <= N; k++) { const q = onWire(s, k / N), p = [q[0] - x, q[1] - g, q[2] - z, Math.hypot(q[0] - x, q[2] - z)]; if (p[3] < 16) { pts.push(p); if (!m || p[3] < m[3]) { m = p; along = [ex / E, ez / E]; } } }
        for (const [px, , pz] of [s.A, s.B]) { const d = Math.hypot(px - x, pz - z); if (!post || d < post[0]) post = [d, px - x, pz - z]; }
      }
      if (!m) continue;
      if (tt.k === 3 && hash(x, z) < YOUNG) { const q = 0.45 + 0.2 * hash(z, x); for (let k = 0; k < 11; k++) A[o + k] *= q; R = room(tt, i, A, o); }
      const near = (p) => p[1] - AWAY < R[0] && p[3] < R[1](p[0], p[2]) + AWAY; let over = pts.filter(near); const hit = post[0] - POST < R[1](post[1], post[2]); if (!over.length && !hit) continue;
      const S = Math.hypot(A[o], A[o + 2]), c = A[o] / S, sn = A[o + 8] / S, up = (SLOPE * A[o + 5]) / S, at = (dx, dz) => Math.atan2(dx * sn + dz * c, dx * c - dz * sn);
      let T = 60, wire = [20, 0];
      if (over.length) {
        // the wires' room begins e m from the trunk across the line, under the lowest of them, and its side rises steeply (SLOPE) towards the trunk, clear of every wire. The
        // stem itself is never cut through (its limbs would be left in the air), and what is turned away from the line stays as it grew
        let nx = -along[1], nz = along[0]; if (m[0] * nx + m[2] * nz < 0) { nx = -nx; nz = -nz; }
        const edge = () => { T = Math.min(...over.map((p) => p[1])) - AWAY; return Math.min(...over.map((p) => p[0] * nx + p[2] * nz + (p[1] - AWAY - T) / up)) - 0.4; };
        let e = edge(); { const q = (T + up * e - 0.1) / R[0]; if (q < 1 && q * R[0] > T + 1.1) { for (let k = 0; k < 11; k++) A[o + k] *= q; R = room(tt, i, A, o); over = pts.filter(near); if (over.length) e = edge(); } } // (a tall one close to the line: only as much lower as lets its stem end under the cut's side)
        if (!over.length) T = 60; else if (T + up * e > R[0]) wire = [e / Math.hypot(A[o], A[o + 2]), at(nx, nz)];
        else { // right under the line (or at a corner, between two) no grown crown has room: a young tree stands there, and ends under the wires
          const q = Math.min(1, (T + 0.3 + 0.8 * hash(x + z, x - z)) / R[0]), F = tt.full, wide = Math.min(1 / q, (A[o + 5] / F[o + 5]) * (Math.hypot(F[o], F[o + 2]) / Math.hypot(A[o], A[o + 2]))); /* (made taller for a main road, it is no narrower than the wires ask) */ for (let k = 0; k < 11; k++) A[o + k] *= k === 5 ? q : q * wide; R = room(tt, i, A, o); over = pts.filter(near); if (over.length) { edge(); wire = [-30, 0]; } else T = 60;
        }
      }
      // (on the line's side all goes from the lowest limbs up, 5.27 m in the models: limbs.test.mjs, or a drooping end of a bough that was cut would hang in the air)
      const pole = hit ? [Math.max(0.5, post[0] - POST) / Math.hypot(A[o], A[o + 2]), at(post[1], post[2])] : null;
      (tt.cut ||= new Float32Array(3 * n).fill(1)).set(cutCode(wire[0] > 0 ? Math.min(T / A[o + 5], 5.2) : T / A[o + 5], { wire, pole }), 3 * i);
      if (over.length) { (tt.top ||= new Float32Array(n))[i] = T; (tt.low ||= new Float32Array(n).fill(1))[i] = Math.min(1, (1.15 * T) / R[0]); }
    }
  }
  const woods = new Map(), canopies = []; // (400 m cell → its woods' trees)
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
        if (list[i][2]) { const q = `${Math.floor(x / 400)},${Math.floor(y / 400)}`; (woods.get(q) || woods.set(q, []).get(q)).push([tmpM.clone(), new Color(c).multiplyScalar(0.8 + 0.4 * r())]); }
      });
      for (const m of ms) { m.computeBoundingSphere(); disposables.push(m); } // (data only, not in the scene: treePools draw them)
      const [i0, j0] = key.split(",").map(Number);
      treeTiles.push({ x: (i0 + 0.5) * tile, y: (j0 + 0.5) * tile, far: ms[0], k, wood: list.map((p) => p[2]), has0: false, has1: false });
      list.forEach((p, i) => { const e = crownOfTree.get(p); e[3] = treeTiles[treeTiles.length - 1]; e[4] = i; });
      treeTiles[treeTiles.length - 1].model = catalogTree(k, (i0 + 0.5) * tile, (j0 + 0.5) * tile);
      prune(treeTiles[treeTiles.length - 1]); // (the catalog's street tree, when entry had it: drawn so from the first frame)
    }
  });
  w.treeTiles = treeTiles;
  // the woods beyond TREE_D, to the horizon: laid once, each tree fading in by its own distance. The other far trees end at the haze's edge, and a wooded hill stood bare from there on
  if (woods.size) {
    const g0 = farCrown(); disposables.push(g0);
    for (const list of woods.values()) {
      const g = g0.clone(), m = new InstancedMesh(g, tmat, list.length); g.setAttribute("lodF", new InstancedBufferAttribute(new Float32Array(list.length * 4), 4)); m.name = "woods";
      list.forEach(([M4, c], i) => { m.setMatrixAt(i, M4); m.setColorAt(i, c); }); m.computeBoundingSphere(); w.markRefl?.(m); disposables.push(m, g); canopies.push(m); scene.add(m);
    }
  }
  { // is (x, y), h up, in a street or park tree's crown (systems/lamps.js: where a cable to a house hangs)
    const near = new Map(); for (const tt of treeTiles) for (let i = 0; i < tt.far.count; i++) { const A = tt.far.instanceMatrix.array, q = ck(Math.floor(A[i * 16 + 12] / 24), Math.floor(-A[i * 16 + 14] / 24)); (near.get(q) || near.set(q, []).get(q)).push([tt, i]); }
    w.inCrown = (x, y, h) => {
      const i0 = Math.floor(x / 24), j0 = Math.floor(y / 24); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const e of near.get(ck(i0 + a, j0 + b)) || []) {
        const [tt, i] = e, A = tt.far.instanceMatrix.array, o = i * 16, dx = x - A[o + 12], dz = -y - A[o + 14], d = Math.hypot(dx, dz); if (d > 14) continue;
        const R = (e[2] ||= room(tt, i, A, o)); if (R && h < A[o + 13] + R[0] + AWAY && d < R[1](dx, dz) + AWAY) return true;
      } return false;
    };
  }
  /** The square's trees within R of (x, y) as what a hard blow fells (physics/around.js, as detail/draw.js fixtures). */
  w.fixtures = (x, y, R) => {
    const out = []; for (const tt of treeTiles) { if (Math.abs(tt.x - x) > R + tile / 2 + 1 || Math.abs(tt.y - y) > R + tile / 2 + 1) continue; const X = tt.far.instanceMatrix.array; for (let i = 0; i < tt.far.count; i++) { const a = X[i * 16 + 12], b = -X[i * 16 + 14]; if (Math.abs(a - x) < R && Math.abs(b - y) < R) out.push({ key: `tree|${Math.round(a * 10)}|${Math.round(b * 10)}`, cls: "trunk", name: modelOf(tt) || "tree", x: a, y: b, r: tt.has0 ? trunkOf(tt, i) : TRUNK_R, tt, i, make: treeFixture }); } } return out;
  };
  function treeFixture(o) {
    const { tt, i } = o, A = tt.far.instanceMatrix.array, own = A.slice(i * 16, i * 16 + 16), occ = w.sp?.occ; let mesh = null, disc = [];
    const pool = () => { const tn = treeOf(tt, i), P = treePools[tt.k]; return (tn && [...kitPools.values()].find((p) => p.m && p.modelKey.split("@")[0] === tn)?.m) || P.mid; }, src = () => { const tn = treeOf(tt, i); return (tn && (getAsset(tn) || getAsset(`${tn}@1`))?.geometry) || tgs[tt.k]; };
    const show = (on) => { A.set(own, i * 16); if (!on) for (const k of [0, 1, 2, 4, 5, 6, 8, 9, 10]) A[i * 16 + k] = 0; tbAt[0] = Infinity; };
    return Object.assign(o, {
      alive: () => !w.disposed, hold() {}, size: () => { const g = src(); if (!g.boundingBox) g.computeBoundingBox(); return g.boundingBox; },
      stands: () => { const p = tmpP.clone(), q = tmpQ.clone(), s = tmpS.clone(); tmpM.fromArray(own).decompose(p, q, s); return [p, q, s]; },
      fell: () => { disc = occ?.take(o.x, o.y, 0.2, (k) => k === "street") || []; o.down = true; }, rise: () => { if (o.down) { o.down = false; if (disc.length) occ.add("street", disc); } },
      lift: () => {
        const m = pool(), g = new BufferGeometry(), S = src(); for (const k in S.attributes) if (!S.attributes[k].isInstancedBufferAttribute) g.setAttribute(k, S.attributes[k]); g.setIndex(S.index); g.boundingSphere = S.boundingSphere; if (getAsset(treeOf(tt, i))) ownShape(g, own[12], own[14], tt.cut?.subarray(3 * i, 3 * i + 3));
        const at = (n, v) => g.setAttribute(n, new InstancedBufferAttribute(new Float32Array(v), v.length)), pa = treePaint((modelOf(tt) || "").split("@")[0], tt.x * 13 + tt.y * 7 + i); at("lodF", [tt.lime?.[i] ? -1e-3 : 0, 0, 1e5, 1e6]); /* (its whitewash: assets.js LIME) */ if (m.geometry.attributes.paintA) { at("paintA", pa); at("paintB", [1, 1, 1]); }
        mesh = new InstancedMesh(g, m.material, 1); mesh.setMatrixAt(0, tmpM.makeScale(own[5] ? Math.hypot(own[0], own[1], own[2]) : 1, own[5], Math.hypot(own[8], own[9], own[10]))); mesh.instanceColor = new InstancedBufferAttribute(tt.far.instanceColor.array.slice(i * 3, i * 3 + 3), 3); mesh.castShadow = true; mesh.frustumCulled = false; show(false); return mesh;
      },
      back: () => { if (!mesh) return; show(true); dropKitGeo(mesh.geometry); mesh.dispose(); mesh = null; },
    });
  }
  w.treeNumbers ??= createTreeNumbers(w, treeTiles);
  w.onTreeTilesReady?.(treeTiles, w);
  // trees per kind and distance band: procedural "mid"/"mids" until the kit arrives, kit LOD0 near (< ~50 m / lodBands),
  // kit LOD1 in the mid band up to TREE_D, and "low" (lowTrees) beyond up to the haze; rebucketed every 6 m / 8 deg,
  // crossfaded via lodF with zero popping
  /** A pruned tree's stand-in (one of another shape, or from afar) is as low as its crown under the wires. */
  const lower = (m, j, tt, i) => { if (tt.low) for (let q = 4; q < 7; q++) m.instanceMatrix.array[j * 16 + q] *= tt.low[i]; };
  const treePools = treeAt.map((_, k) => {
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
  const kitPools = new Map(); // `${modelKey}|${cast}|${seen}` → { m, cap, idx, fade, modelKey, cast, seen }
  const dropKitGeo = (g) => { for (const k of Object.keys(g.attributes)) if (k !== "lodF" && k !== "paintA" && k !== "paintB") g.deleteAttribute(k); g.setIndex(null); g.dispose(); };
  /** The distance (camera → tree) where the mid-band trees give way to lowTrees(). */
  const TREE_D = () => (w.lodTier === "clean" ? 80 : 220); // (220, owner 2026-12-06: the full shapes farther; the same instance buffers, no GPU memory)
  const TREE_KEEP_R = 75, TREE_ORBIT_PAD = 16;
  const tbAt = [Infinity, Infinity, 0];
  let tbTier = "";
  // (seen: a tree beside or behind the camera stands in a pool only the shadow pictures draw: a third to a half of what the trees cost)
  const putKit = (modelKey, cast, fade, ttIdx, i, seen) => {
    if (!seen && !cast) return; const k = `${modelKey}|${cast}|${seen}`;
    let p = kitPools.get(k);
    if (!p) kitPools.set(k, (p = { m: null, cap: 0, idx: [], fades: [], modelKey, cast, seen }));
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
    if (canopies.length && canopies.td !== TREE_D()) { const t = (canopies.td = TREE_D()); for (const m of canopies) { const L = m.geometry.attributes.lodF; for (let i = 0; i < L.array.length; i += 4) L.array.set([t * 0.9, t * 1.1, 0, 0], i); L.needsUpdate = true; } }
    tbAt[0] = ax; tbAt[1] = az; tbAt[2] = wedgeNow(); tbTier = w.lodTier;
    w.treeNumbers?.update?.(ax, -az, true);
    const TD = TREE_D(), FT = FAR_R * 1.6, fm = [0, 0, TD * 0.9, TD * 1.1], fl = [TD * 0.9, TD * 1.1, 0, 0];
    const keepR = w.lodTier === "clean" ? 36 : TREE_KEEP_R, orbitPad = w.lodTier === "clean" ? 8 : TREE_ORBIT_PAD;
    const fovY = (camera.fov * Math.PI) / 180, viewH = w.viewH || renderer?.domElement?.clientHeight || renderer?.domElement?.height || 900;
    const { fx, fz, half } = w.wedge, vs = Math.sin(half + 0.08), vc = Math.cos(half + 0.08); // (laid anew at every 4 degrees and 6 m; a crown reaches 14 m)
    const inView = (x, z) => { const u = x - cx, v = z - cz; return Math.abs(u * fz - v * fx) * vc - (u * fx + v * fz) * vs < 20; };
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
          if (use0 && use1) { f0 = [0, 0, D0 * 0.97, D0 * 1.03]; f1 = [D0 * 0.97, D0 * 1.03, TD * 0.9, TD * 1.1]; } // (±3 %, as look/lod.js lodFade: at ±10 % a ring 6 m wide of crowns stood half dissolved round whoever walks)
        } else if (a0) { D0 = TD; use0 = true; }
        else { D0 = 0; use1 = true; }
      }
      const P = treePools[tt.k], X = tt.far.instanceMatrix.array, Cc = tt.far.instanceColor.array, c = cnt[tt.k];
      for (let i = 0; i < tt.far.count; i++) {
        const px = X[i * 16 + 12], pz = X[i * 16 + 14], dx = px - ax, dz = pz - az, d = Math.hypot(dx, dz);
        if (d >= keepR && !inWedge(dx, dz, d)) continue;
        if (!hasKit) {
          if (d < TD * 1.1 + orbitPad) { const s = inShadow(px, pz) ? 2 : 0, M = s ? P.mids : P.mid, j = c[s]++; M.instanceMatrix.array.set(X.subarray(i * 16, i * 16 + 16), j * 16); lower(M, j, tt, i); M.instanceColor.array.set(Cc.subarray(i * 3, i * 3 + 3), j * 3); M.geometry.attributes.lodF.array.set(fm, j * 4); }
        } else {
          const sh = inShadow(px, pz) ? 1 : 0;
          const own = shapeName(tn, px, pz), seen = !!w.gpu || inView(px, pz);
          // (few draws: one pool per shape and level, and where both levels are in, the lighter one casts for both: a near tree stands in it unseen, its fade at nought)
          if (use0 && d < (use1 ? D0 * 1.03 : TD * 1.1) + orbitPad) putKit(own, use1 ? 0 : 1, f0, ttIdx, i, seen);
          if (use1 && (!use0 || sh || d > Math.max(0, D0 * 0.97 - orbitPad)) && d < TD * 1.1 + orbitPad) putKit(getAsset(`${own}@1`) ? `${own}@1` : `${tn}@1`, 1, f1, ttIdx, i, seen);
        }
        if (!tt.wood[i] && d > Math.max(0, TD * 0.9 - orbitPad) && d < FT) { const j = c[1]++; P.low.instanceMatrix.array.set(X.subarray(i * 16, i * 16 + 16), j * 16); lower(P.low, j, tt, i); P.low.instanceColor.array.set(Cc.subarray(i * 3, i * 3 + 3), j * 3); P.low.geometry.attributes.lodF.array.set(fl, j * 4); }
      }
    }
    treePools.forEach((P, k) => { for (const [m, n] of [[P.mid, cnt[k][0]], [P.low, cnt[k][1]], [P.mids, cnt[k][2]]]) { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = m.geometry.attributes.lodF.needsUpdate = true; if (n) m.computeBoundingSphere(); } });
    for (const p of kitPools.values()) {
      const n = p.idx.length >> 1;
      if (!n) { if (p.m) { p.m.count = 0; p.m.visible = false; } continue; }
      const baseName = p.modelKey.split("@")[0], kind = baseName.replace(/_s\d$/, ""), tinted = !!kitInfo(baseName)?.tint?.includes(1);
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
        }
        m.geometry.setAttribute("paintB", new InstancedBufferAttribute(new Float32Array(p.cap * 3), 3)); // (a tree's cut: treeform.js cutCode)
        m.castShadow = !!p.cast; if (!p.seen) m.intersectsFrustum = (f) => !!f.cascade && f.intersectsObject(m);
        m.count = 0; m.visible = false; w.markRefl?.(m); scene.add(m);
        p.m = m;
      }
      const m = p.m, IM = m.instanceMatrix.array, IC = m.instanceColor.array, LF = m.geometry.attributes.lodF.array;
      const PA = tinted ? m.geometry.attributes.paintA?.array : null, PB = m.geometry.attributes.paintB.array;
      const X = (j) => treeTiles[p.idx[2 * j]].far.instanceMatrix.array, off = (j) => { const A = X(j), o = 16 * p.idx[2 * j + 1]; return (A[o + 12] - ax) ** 2 + (A[o + 14] - az) ** 2; };
      const by = Float64Array.from({ length: n }, (_, j) => off(j)), ord = [...by.keys()].sort((a, b) => by[a] - by[b]), fades = ord.map((j) => p.fades[j]), idx = ord.flatMap((j) => [p.idx[2 * j], p.idx[2 * j + 1]]); // (nearest first: world/cascades.js trim)
      const bm = dress(m);
      m.material = wear(bm);
      if (bm?.map && m.material.map !== bm.map) { m.material.map = bm.map; m.material.needsUpdate = true; }
      for (let j = 0; j < n; j++) {
        const tt = treeTiles[idx[j * 2]], i = idx[j * 2 + 1];
        IM.set(tt.far.instanceMatrix.array.subarray(i * 16, i * 16 + 16), j * 16);
        IC.set(tt.far.instanceColor.array.subarray(i * 3, i * 3 + 3), j * 3);
        const vc = varied(kind, tt.x * 13 + tt.y * 7 + i); // (copies set to differ)
        if (vc) for (let q = 0; q < 3; q++) IC[j * 3 + q] *= vc[q];
        LF.set(fades[j], j * 4);
        if (tt.lime?.[i]) LF[j * 4] = -(LF[j * 4] || 1e-3); // (whitewashed foot: assets.js LIME)
        if (tt.cut) PB.set(tt.cut.subarray(3 * i, 3 * i + 3), 3 * j); else PB.fill(1, 3 * j, 3 * j + 3);
        if (PA) {
          const pa = treePaint(kind, tt.x * 13 + tt.y * 7 + i);
          PA[j * 3] = pa[0]; PA[j * 3 + 1] = pa[1]; PA[j * 3 + 2] = pa[2];
        }
      }
      m.castShadow = !!p.cast; m.count = n; m.visible = true;
      m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = m.geometry.attributes.lodF.needsUpdate = true;
      m.geometry.attributes.paintB.needsUpdate = true; if (PA) m.geometry.attributes.paintA.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }
  const req0 = new Set(), req1 = new Set();
  function kitLife() {
    let changed = false;
    for (const tt of treeTiles) {
      const tn = modelOf(tt); // (divlife: a regional tree of the catalog for this tile, setLifeKinds)
      if (!tn) continue;
      if (tt.kind !== tn) { tt.kind = tn; const C = tt.far.instanceColor.array; if (tn !== "tree_bang") for (let i = 0; i < C.length; i += 3) if (C[i + 2] < 0.4) { C.fill(1, i, i + 3); changed = true; } } // (the red of the cool months, given before the kind was known, is a bàng's)
      if (!tt.has0) {
        if (getAsset(tn)) { tt.has0 = true; changed = true; footing(tt); }
        else if (!req0.has(tn)) { req0.add(tn); if (needLevel(tn, 0, 4) && getAsset(tn)) { tt.has0 = true; changed = true; footing(tt); } } // (4: the trees round him before the vehicles and people still in the queue; behind them they came minutes later on a slow machine)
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
        const next = catalogTree(tt.k, tt.x, tt.y);
        if (tt.model !== next) { tt.model = next; tt.has0 = tt.has1 = false; prune(tt); }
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
