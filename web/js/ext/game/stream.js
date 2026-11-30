// G5d seamless world: the country layer (country.js tiles) streamed around a moving point, everywhere and on every
// device, in distance rings, plus the sea under it. One frame of reference per session step: the current scene's map
// point (`frame`, atlas map units) is local (0, 0); every tile is built around its own corner (small float32 numbers)
// and placed at its offset, so a train 1,700 km from the frame still draws without jitter (three.js composes the
// matrices in float64). Rings (LOD; the scene's diorama is LOD 0–1 inside its square, world.js):
//   LOD 2: z9 tiles (6.4 km, 100 m grid) with houses and trees within ~3 km (phones ~1 km), lines (roads, rail, rivers);
//   LOD 3: z7 (25.6 km, 400 m) then z5 (102.4 km, 1.6 km) to the haze. Fast travel (a ride, a fast-forward cruise over a
//   factor of 20) keeps only z7/z5 on phones (G5c's rule) and the nearest z9 on desktops; z9 again as it slows.
// A new tile fades in over FADE s (its material's opacity), and the tiles it replaces fade out after it, so nothing pops.
// Builds run in idle time (requestIdleCallback, one tile per slot) so the frame's JS stays inside the budget.
// Landmarks outside the scene squares (landmarks.json rows with `map`, landmarks.js sites) stand on this layer within
// SITE_RANGE: each of its kit models at its own anchor (landmarks.json models; its pack, lma-vn-<site>, loaded on
// approach), else the parametric form of its OSM parts at its OSM centroid; unturned, on the lowest ground under its
// footprint (again when a finer tile comes in), fading in like a tile; the layer's houses and trees inside are left out.
import {
  BufferAttribute, BufferGeometry, ConeGeometry, BoxGeometry, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial,
  PlaneGeometry, Quaternion, Vector3, Group, OctahedronGeometry,
} from "../../vendor/three/three.module.js";
import * as K from "./country.js";
import { merge } from "./world.js";
import { free } from "../../core/util.js";
import { sites as lmSites, siteXY, footprint, cutter } from "./landmarks.js";
import { modelMesh, shapeGeometry, shapeMesh, dropMesh } from "./lmdraw.js";
import { loadPack, manifest as kitManifest } from "./assets.js";
import { VN_MS } from "../../core/clock.js";
import { groundAttrs, groundMaterial, setStage as groundStage, loadGroundDoc, loadGroundTextures, weightsAt, regionOf as regionOfG, GROUND } from "./ground.js";
import { masked, setMaskFrame } from "./detail/mask.js";
import { frameOf } from "./logic.js";

export const FADE = 0.7; // s
const M = K.M_PER_UNIT;
/** Ring settings (map units; country.select: far, split5, split7; trees/houses on z9 within treeRange/houseRange;
 *  real3: the finer heights (country.fineHeights, GLO-30) on z9 within fine, at fineCells a side: 25 m desk, 50 m phone). */
export const RINGS = {
  desk: { far: 100, split5: 25, split7: 9, treeRange: 30, houseRange: 14, fine: 6, fineCells: 256 },
  phone: { far: 16, split5: 10, split7: 5, treeRange: 5, houseRange: 6, fine: 0.3, fineCells: 128 },
  fast: { far: 60, split5: 40, split7: 6, treeRange: 4, houseRange: 4 }, // (desktop: the nearest z9 still, trees and villages along the road)
  fastPhone: { far: 40, split5: 25, split7: 0, treeRange: 0, houseRange: 0 },
  air: { far: 140, split5: 30, split7: 0, treeRange: 0, houseRange: 0 },
};
/** Which ring set: phone/desk while walking or driving, fast/air while travelling. */
export const ringFor = (phone, how) => (how === "air" ? RINGS.air : how === "fast" ? (phone ? RINGS.fastPhone : RINGS.fast) : phone ? RINGS.phone : RINGS.desk);
/** Landmark sites are drawn within this many map units (desk 5 km, phone 2 km) and dropped past 1.2 × that. */
export const SITE_RANGE = { desk: 25, phone: 10 };
/** Re-select the cover after moving this far (map units) or this long (s). */
export const RESELECT = { units: 4, s: 2.5 };
/** Should the cover be selected again? (pure; tests) */
export const needSelect = (last, mx, my, now, how) => !last || last.how !== how || Math.hypot(mx - last.x, my - last.y) > (how === "air" ? 12 : RESELECT.units) || (how !== "walk" && now - last.at > RESELECT.s);
/** Fade weight 0..1 of a tile shown at `born` (s), retired at `died` (s or null), at time now. */
export const fadeAt = (born, died, now) => Math.max(0, Math.min(1, (now - born) / FADE) * (died == null ? 1 : 1 - Math.min(1, (now - died) / FADE)));

function gone() { free(this.array); this.array = null; } // (an attribute's array once uploaded: core/util.js free)
const LINE = { 1: ["#4a4c50", (a) => [14, 10, 8][a] || 8, 0.6], 2: ["#8a7f74", () => 4.5, 0.6], 3: ["#3f8ea6", (a) => a || 20, 0.3], 4: ["#4f97ad", () => 6, 0.3] };
/** Strips of width w along point lists [P, w, lift] → one geometry; P: [[x, y, z]…] or a flat x, y, z… array (three
 *  space). Sized up front, typed: no number arrays (tiles stream while moving: the phone's heap). */
export function stripGeo(list) {
  const len = (P) => (typeof P[0] === "number" ? P.length / 3 : P.length);
  let nv = 0, ni = 0, top = 0;
  for (const [P] of list) { const n = len(P); if (n > 1) { ni += 6 * (n - 1); top = nv + 2 * n - 1; } nv += 2 * n; }
  const pos = new Float32Array(3 * nv), idx = new (top >= 65535 ? Uint32Array : Uint16Array)(ni); // (three's setIndex rule)
  let v = 0, q = 0;
  for (const [P, w, lift] of list) {
    const n = len(P), o = v / 3, f = typeof P[0] === "number", X = f ? (i, k) => P[3 * i + k] : (i, k) => P[i][k];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = X(b, 0) - X(a, 0), dz = X(b, 2) - X(a, 2), L = Math.hypot(dx, dz) || 1;
      const nx = (-dz / L) * w / 2, nz = (dx / L) * w / 2, x = X(i, 0), y = X(i, 1) + lift, z = X(i, 2);
      pos[v++] = x + nx; pos[v++] = y; pos[v++] = z + nz; pos[v++] = x - nx; pos[v++] = y; pos[v++] = z - nz;
      if (i) { idx[q++] = o + 2 * i - 2; idx[q++] = o + 2 * i; idx[q++] = o + 2 * i - 1; idx[q++] = o + 2 * i - 1; idx[q++] = o + 2 * i; idx[q++] = o + 2 * i + 1; } // (counter-clockwise from above: facing up)
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3)); g.setIndex(new BufferAttribute(idx, 1)); g.computeVertexNormals();
  return g;
}

/** G5d: the road of a cruise (a draped leg, country.drapePath: [x, y, z] frame metres, z above sea level) as a strip
 * w m wide, `base` the scene's terrain base; dispose() with the mesh. */
export function roadMesh(xyz, base, w = 9) {
  const P = [];
  for (let i = 0; i + 2 < xyz.length; i += 3) P.push([xyz[i], xyz[i + 2] - base, -xyz[i + 1]]);
  return new Mesh(stripGeo([[P, w, 0.45]]), new MeshLambertMaterial({ color: "#45474a", polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
}

/**
 * createStream(world, {frame: {x, y} map units, base (m, the scene's terrain base), half (m, the scene square: the
 * diorama draws its own ground there), phone, landmarks (Promise of landmarks.json, optional)}) → {update(mx, my,
 * how), heightAt(X, Y), setFrame(frame, base, half), setColors({class id: colour}), dispose(), stats,
 * attribution: Promise<string|null>}. how: "walk" | "fast" | "air". hour: () => the fixed hour or null (the clock:
 * the regional life's time, countrylife.js); kick: () => draw frames again (an idle mode draws none).
 */
export function createStream(world, o) {
  let W = world; // (attach: the world whose diorama ground is used near its square)
  const scene = world.scene, root = new Group();
  root.name = "country"; scene.add(root);
  let frame = o.frame, base = o.base || 0, half = o.half || 0, dead = false, last = null, busy = false, palette = null;
  // C14: the layer is laid in map metres from the scene's map point; the root takes them into the scene's own frame
  // (logic.js frameOf: the grid convergence and scale), so roads outside meet the scene's at its edge. F.toM / F.toL:
  // scene metres ↔ map metres.
  let F = frameOf(o.scene || { map: frame });
  root.matrixAutoUpdate = false;
  const placeRoot = () => {
    const { a, b, c, d, tx, ty } = F, det = a * d - b * c, ia = d / det, ib = -b / det, ic = -c / det, id = a / det;
    root.matrix.set(ia, 0, -ib, -(ia * tx + ib * ty), 0, 1, 0, 0, -ic, 0, id, ic * tx + id * ty, 0, 0, 0, 1);
    root.matrixWorldNeedsUpdate = true; setMaskFrame(F);
  };
  placeRoot();
  const tiles = new Map(); // key → {key, z, x0, y0, side, mesh (Group), born, died, pos (Float32Array grid), G, trees, houses}
  const queue = []; // [{key, t (raw tile), opts}]
  const phone = !!o.phone;
  const now = () => performance.now() / 1000;
  // real3: past the life zone a tree is a clump of three crowns (~14 m across, 24 triangles): with TREES_PER_CELL's
  // forest density the slopes read as a continuous canopy of bumps over the ground's canopy paint, not lone cones
  const crown = (x, y, z, r, h, c) => [new OctahedronGeometry(1, 0), c, new Matrix4().makeScale(r, h, r).setPosition(x, y, z)];
  const treeG = merge([crown(0, 9.5, 0, 4.6, 3.2, "#3b6834"), crown(4.6, 7.8, 2.2, 4, 2.8, "#456f3a"), crown(-3.4, 8.4, -3.6, 4.2, 3, "#33602f")]);
  const houseG = merge([[new BoxGeometry(1, 1, 1), "#efe3cc", new Matrix4().makeTranslation(0, 0.5, 0)], [new ConeGeometry(0.78, 0.45, 4), "#b4502e", new Matrix4().makeTranslation(0, 1.2, 0, 0)]]);
  // the sea (and any missing tile) at 0 m under everything, following the eye
  const seaR = phone ? 9000 : 30000;
  const sea = new Mesh(new PlaneGeometry(seaR * 2, seaR * 2).rotateX(-Math.PI / 2), new MeshLambertMaterial({ color: "#3f7fa6" }));
  sea.position.y = -base - 0.6; sea.renderOrder = -2; root.add(sea);
  let colors = {}; // class colours of the moment (setColors: the season's rice stage, core/clock.js) over the manifest's
  const attribution = K.loadManifest().then((m) => { palette = { ...Object.fromEntries(m.classes.map((c) => [c.id, c.color])), ...colors }; return m.attribution || null; }).catch(() => null);
  const stats = { tiles: 0, loads: 0, builds: 0, buildMs: 0, queued: 0, sites: 0, life: 0, vessels: 0 };
  // divworld: regional life near the player (countrylife.js + countrydraw.js, a lazy chunk with the catalog): regional
  // houses, stands of the land use's crops and forests, herds, farmers, birds, yard animals, stalls, traffic on the
  // country roads, wildlife at its places, river boats; and the vessels on the sea
  const nowMs = () => { const now = Date.now(), h = o.hour?.(); return h == null ? now : now - ((now + VN_MS) % 864e5) + h * 3.6e6; };
  let LD = null, clP = null;
  const loadLife = () => (clP ??= Promise.all([import("./countrylife.js"), import("./countrydraw.js"), kitManifest()]).then(async ([CL, CD, kit]) => {
    const env = await CL.loadEnv({ base: new URL("data/", document.baseURI).href, kit });
    if (dead) return;
    LD = CD.createLifeDraw({ root, phone, env, nowMs, frame: () => frame, base: () => base, M, stats, waterAt,
      elevAt: (mx, my) => { const h = heightM((mx - frame.x) * M, (frame.y - my) * M); return h == null ? 0 : h + base; },
      onPack: (key) => { for (const v of tiles.values()) if (v.key === key) v.stale = true; again(); } });
  }).catch((e) => { clP = null; console.warn("game: country life", e); }));
  const lifeR = () => (LD ? LD.lifeR : 0);
  let redo = false;
  const again = () => { if (dead || !last) return; if (busy) redo = true; else select(last.x, last.y, last.how); }; // (now, not on the next frame: an idle game draws none)
  const waterAt = (mx, my) => { // the finest built tile's land use there is sea or water (none built: not known, no vessel)
    if (half && W?.space?.wet) { const [x, y] = F.toL((mx - frame.x) * M, (frame.y - my) * M); if (Math.abs(x) < half && Math.abs(y) < half) return !!W.space.wet(x, y); } // (real3: inside the scene's square, the scene's own water: no boat on its sand)
    let b = null;
    for (const v of tiles.values()) if (v.died == null && v.cls && (!b || v.z > b.z) && mx >= v.x0 && my >= v.y0 && mx < v.x0 + v.side && my < v.y0 + v.side) b = v;
    if (!b) return false;
    const c = b.G / b.side, k = b.cls[Math.min(b.G - 1, Math.floor((my - b.y0) * c)) * b.G + Math.min(b.G - 1, Math.floor((mx - b.x0) * c))];
    return k === 0 || k === 1;
  };
  // C14: the street tiles around the player outside the scene square (detail/draw.js, a lazy chunk: loaded once the
  // player comes within its range of the square's edge), on the ground of this layer
  const clsAt = async (mx, my) => { const s9 = K.side(9), t = await K.getTile(9, Math.floor(mx / s9), Math.floor(my / s9)).catch(() => null); if (!t) return null; const c = t.G / s9; return t.cls[Math.min(t.G - 1, Math.floor((my - t.y * s9) * c)) * t.G + Math.min(t.G - 1, Math.floor((mx - t.x * s9) * c))]; };
  let detail = null, detailP = null, ends = [];
  const loadDetail = () => {
    detailP ??= import("./detail/draw.js").then((Dm) => {
      if (dead) return;
      detail = Dm.createDetail({ root, phone, ground: (X, Y) => groundAt(X, Y), clsAt, frame: () => frame, frameF: () => F, half: () => half, ends: () => ends, look: () => W?.look?.facadeMats, kitTrees: () => LD && LD.streetTrees, kitLife: () => LD && LD.streetLife, kitHouses: () => LD && LD.streetHouses });
      farHooks();
    }).catch((e) => console.warn("game: street detail", e));
  };
  const DETAIL_R = phone ? 600 : 1200; // m (detail/draw.js RANGE)
  const farHooks = () => W?.setFar?.({ ground: (X, Y) => heightAt(X, Y), hit: detail ? detail.hit : null, ray: detail ? detail.ray : null, surface: detail ? detail.surface : null }); // (the world's ground and collision off its square)
  /** The scene's road ends on its square's edge (scene metres + class): the street tiles' roads meet them exactly. */
  const edgeEnds = (C) => {
    const h = C?.half_m, out = [];
    if (h) for (const r of C.roads || []) for (const i of [1, r.length - 2]) if (Math.max(Math.abs(r[i]), Math.abs(r[i + 1])) >= h - 0.5) out.push([r[i], r[i + 1], r[0]]);
    return out;
  };
  ends = edgeEnds(o.scene);
  o.scene = null; // (read: the first scene's data would stay alive all session through this closure; setFrame brings each next one)
  farHooks();
  // landmark sites: [{r (row), asset, pack, info, foot, obj, z, born, died}]
  let S = [], cut = () => false, siteT = 0;
  Promise.all([o.landmarks || null, kitManifest()]).then(([reg, kit]) => {
    const byId = new Map(Object.entries(kit?.assets || {}).filter(([, a]) => a.landmark?.id).map(([n, a]) => [a.landmark.id, n]));
    const list = lmSites(reg);
    S = list.map((r) => {
      const asset = r.asset || byId.get(r.id) || null, info = asset ? kit.assets[asset] : null;
      return { r, asset, pack: info?.pack, foot: footprint(r, info), obj: null, z: 0, born: 0, died: null };
    });
    cut = cutter(list, M, (n) => kit?.assets?.[n]);
  }).catch((e) => console.warn("game: landmark sites", e));
  const tM = new Matrix4(), tQ = new Quaternion(), tS = new Vector3(), tP = new Vector3(), UP = new Vector3(0, 1, 0);

  const offset = (x0, y0) => [(x0 - frame.x) * M, (frame.y - y0) * M]; // a tile corner in frame metres (X east, Y north)
  function build(key, t, opts) {
    const c0 = performance.now(), s = K.side(t.z), x0 = t.x * s, y0 = t.y * s;
    const b = K.buildTile(t, { x: x0, y: y0 }, { palette, trees: opts.trees, houses: opts.houses, treeDensity: phone ? 1 : 2 }); // (real3: desk twice the clumps, stream.js treeG: the slopes' canopy; the phone's heap as it was)
    const [ox, oy] = offset(x0, y0), g = new Group();
    g.position.set(ox, -base, -oy);
    // terrain (inside the scene square pushed under the diorama's own ground)
    // (in place: the tile's own arrays become three's, no copies)
    const pos = b.mesh.positions, n = pos.length / 3, nor = b.mesh.normals;
    const edge = half ? half + 560 : 0, { a: fa, b: fb, c: fc, d: fd, tx: ftx, ty: fty } = F, fdet = fa * fd - fb * fc;
    const sq = (X, Y) => { const u = X - ftx, v = Y - fty; return Math.abs((fd * u - fb * v) / fdet) < edge && Math.abs((fa * v - fc * u) / fdet) < edge; }; // (the scene's square, in its frame: F.toL inlined, no array per point)
    for (let i = 0; i < n; i++) {
      const X = pos[3 * i], Y = pos[3 * i + 1], Z = pos[3 * i + 2], inSq = edge && sq(X + ox, Y + oy);
      pos[3 * i + 1] = inSq ? Math.min(Z, base - 4) : Z; pos[3 * i + 2] = -Y;
      const ny = nor[3 * i + 1]; nor[3 * i + 1] = nor[3 * i + 2]; nor[3 * i + 2] = -ny;
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(pos, 3)); geo.setAttribute("normal", new BufferAttribute(nor, 3)); geo.setAttribute("color", new BufferAttribute(b.mesh.colors, 3));
    geo.setIndex(new BufferAttribute(b.mesh.indices, 1));
    let rows = null;
    if (t.cls && gdoc) { // (divworld + real3: the ground painted by its land use and the region's soil, ground.js)
      const VG = K.hgrid(t)[1], W = weightsAt(gdoc, x0 + s / 2, y0 + s / 2), a = groundAttrs(K.vertexCls(t), VG, n - (VG + 1) ** 2, W, gdoc.doc.water_classes); rows = W.rows;
      geo.setAttribute("lu", new BufferAttribute(a.lu, 4, true)); geo.setAttribute("gw0", new BufferAttribute(a.w0, 4, true)); geo.setAttribute("gw1", new BufferAttribute(a.w1, 4, true));
      if (t.z === 9 && !gtex) gtex = loadGroundTextures(gdoc, phone).then(() => o.kick?.()); // (the PBR layers: once a near tile is in)
    }
    const mat = groundMaterial(new MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0 }), rows);
    const terr = new Mesh(geo, mat); terr.receiveShadow = !phone; g.add(terr); uploadOnce(geo, pos);
    const out = (X, Y) => !edge || !sq(X + ox, Y + oy);
    // lines: roads, rail, rivers, canals (tunnels hidden)
    const byKind = {};
    for (const l of b.lines) {
      if (!LINE[l.kind] || l.flags & 2 || l.pts.length < 6 || (t.z < 9 && l.kind !== 1)) continue;
      const p = l.pts; let a = 0, e; // the first run of points outside the square, as flat x, y, z (three space)
      while (a + 2 < p.length && !out(p[a], p[a + 1])) a += 3;
      for (e = a; e + 2 < p.length && out(p[e], p[e + 1]); e += 3);
      if (e - a < 6) continue;
      const Q = new Float32Array(e - a); for (let i = a; i < e; i += 3) { Q[i - a] = p[i]; Q[i - a + 1] = p[i + 2]; Q[i - a + 2] = -p[i + 1]; }
      (byKind[l.kind] ||= []).push([Q, LINE[l.kind][1](l.attr), LINE[l.kind][2]]);
    }
    const mats = [mat];
    for (const [k, list] of Object.entries(byKind)) {
      const m = new MeshLambertMaterial({ color: LINE[k][0], transparent: true, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
      if (+k === 1) masked(m, "frag"); // (C14: the street tiles draw the roads where they are)
      mats.push(m); g.add(new Mesh(uploadOnce(stripGeo(list)), m));
    }
    // trees and houses (z9 near): cheap shapes; the kit's are for the diorama
    // (up to `cap` outside the square and the landmark sites, every n-th over the whole tile, picked in place: no copies, tiles stream while moving)
    const open = (X, Y) => out(X, Y) && !cut(x0 + X / M, y0 - Y / M); // (not inside a landmark site)
    // divworld: the regional life of a near z9 tile (its kit models; the plain shapes step aside for them)
    const life = opts.near && t.z === 9 && LD ? LD.tile(g, t, key, opts.near, x0, y0, open) : null, skipHouse = life?.skipHouse, zone = life?.zone, movers = life?.movers || [];
    if (life) mats.push(...life.mats);
    const cap = phone ? 2500 : 9000, pick = (src, house = false) => { const at = [], st = 5 * Math.max(1, Math.ceil(src.length / 5 / cap)); for (let i = 0; i + 4 < src.length && at.length < cap; i += st) if (open(src[i], src[i + 1]) && !(house && skipHouse?.has(i / 5)) && !(zone && !house && Math.hypot(src[i] - zone[0], -src[i + 1] - zone[1]) < zone[2])) at.push(i); return at; };
    const put = (geo0, src, at, f, grey = false) => {
      const cnt = at.length; if (!cnt) return;
      const m = masked(new MeshLambertMaterial(grey ? { color: "#a3a19c", transparent: true, opacity: 0 } : { vertexColors: true, transparent: true, opacity: 0 }), "inst"); mats.push(m); // (C14: none under a street tile)
      // (in 1.6 km cells, each its own mesh: the camera's frustum and far plane cull them; one mesh per 6.4 km tile was
      // drawn whole, past the haze too: ~1 M triangles of a desktop frame)
      const cells = new Map();
      for (const j of at) { const c = `${Math.floor(src[j] / 1600)},${Math.floor(src[j + 1] / 1600)}`; (cells.get(c) || cells.set(c, []).get(c)).push(j); }
      for (const list of cells.values()) {
        const im = new InstancedMesh(geo0, m, list.length);
        for (let i = 0; i < list.length; i++) { f(src, list[i]); im.setMatrixAt(i, tM); }
        im.computeBoundingSphere(); im.instanceMatrix.onUpload(gone); g.add(im); // (placed once: the matrices live on the GPU)
      }
    };
    put(treeG, b.trees, pick(b.trees), (a, j) => tM.compose(tP.set(a[j], a[j + 2], -a[j + 1]), tQ.setFromAxisAngle(UP, j), tS.setScalar(a[j + 3])));
    put(houseG, b.houses, pick(b.houses, true), (a, j) => tM.compose(tP.set(a[j], a[j + 2], -a[j + 1]), tQ.setFromAxisAngle(UP, -a[j + 4]), tS.set(Math.min(a[j + 3], 14), 4 + (j % 3) * 2, Math.min(a[j + 3], 14) * 0.8)), !!t.meta?.occupier_built); // (Hoàng Sa: built under the occupation, plain grey)
    free(b.trees, b.houses); for (const l of b.lines) free(l.pts); // (read: the instances and strips hold what is drawn)
    root.add(g);
    const old = tiles.get(key); if (old) old.died ??= now();
    tiles.set(key + (old ? "#" + stats.builds : ""), { key, z: t.z, x0, y0, side: s, g, mats, born: now(), died: null, pos, G: K.hgrid(t)[1], fine: !!opts.fine, ox, oy, trees: opts.trees, occ: t.meta?.occupied_since || null, cls: t.cls?.slice(), cG: Math.round(Math.sqrt(t.cls?.length || 0)), t: movers.length ? t : null, near: opts.near || null, movers }); // (divworld: the decoded tile only where traffic reads its lines: its line objects are the phone's heap)
    stats.builds++; stats.buildMs += performance.now() - c0;
    if (t.z === 9) cover?.again(x0, y0, s); // (real3: the plants on the ground that just came in, when it is under them)
  }
  /** A tile's own arrays let go once they are on the GPU (drawn, never read again: the bounds are computed first);
   *  `keep` (the terrain's positions: heightAt reads them) stays. A lost WebGL context rebuilds the scene (mode.js). */
  function uploadOnce(geo, keep = null) {
    geo.computeBoundingSphere();
    for (const k in geo.attributes) if (geo.attributes[k].array !== keep) geo.attributes[k].onUpload(gone);
    geo.index?.onUpload(gone);
    return geo;
  }
  const idle = globalThis.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 400 }) : (f) => setTimeout(f, 16);
  let pumping = false;
  function pump() {
    if (pumping || dead) return;
    pumping = true;
    idle((dl) => {
      pumping = false;
      if (dead) return;
      // nearest first; one tile per idle slot (two when the slot is long)
      for (let k = 0; k < 2 && queue.length; k++) { const q = queue.shift(); build(q.key, q.t, q.opts); if (!dl || dl.timeRemaining() < 12) break; }
      stats.queued = queue.length;
      o.kick?.(); // (the new tiles fade in: frames, even when the player stands still)
      if (queue.length) pump();
    });
  }
  async function select(mx, my, how) {
    busy = true;
    try {
      await attribution; gdoc ??= await loadGroundDoc();
      const [plx, ply] = F.toL((mx - frame.x) * M, (frame.y - my) * M), deep = half && Math.max(Math.abs(plx), Math.abs(ply)) < half + 560 - (LD ? LD.lifeR : phone ? 900 : 3000); // (divworld: the life zone wholly under the diorama: none planned)
      if (how === "walk" && !clP && !deep) loadLife().then(again); // (the tiles near are built again with their life once it is in)
      const R = ringFor(phone, how), sel = K.select(mx, my, R), want = new Set(sel.map(({ z, x, y }) => `${z}/${x}/${y}`));
      // queued tiles no longer selected (the player moved on, a scene switch) are not built: their decoded data goes
      for (let i = queue.length - 1; i >= 0; i--) if (!want.has(queue[i].key)) queue.splice(i, 1);
      await Promise.all(sel.map(async ({ z, x, y, d }) => {
        const key = `${z}/${x}/${y}`, trees = z === 9 && d < R.treeRange, houses = z === 9 && d < R.houseRange, fine = z === 9 && d < (R.fine || 0);
        const have = [...tiles.values()].find((v) => v.key === key && v.died == null && !v.stale);
        const lr = lifeR() / M, life = houses && lr > 0 && d < lr && !deep; // (divworld: the tile holds the player's life zone)
        const moved = life && (!have?.near || Math.hypot(mx - have.near[0], my - have.near[1]) > lr / 2);
        if (have && (have.trees || !trees) && !moved && have.fine === fine) return;
        const qd = queue.find((q) => q.key === key);
        if (qd) { if (life) qd.opts.near = [mx, my]; return; } // (still waiting: built with the life zone of now)
        let t = await K.getTile(z, x, y); stats.loads++;
        if (!t || dead) return;
        const f = fine && await K.fineHeights(x, y).catch(() => null);
        if (f) t = K.withFine(t, f, Math.min(f.F, R.fineCells));
        queue.push({ key, t, opts: { trees, houses, fine, near: life ? [mx, my] : null }, d });
      }));
      queue.sort((a, b) => a.d - b.d);
      // retire what is no longer selected once its area is covered by what replaced it (or at once if open sea)
      for (const v of tiles.values()) if (!want.has(v.key) && v.died == null) v.retire = true;
      pump();
    } catch (e) { console.warn("game: country stream", e); }
    busy = false;
    if (redo && !dead) { redo = false; select(mx, my, how); } // (life or a pack came in meanwhile)
  }
  function update(mx, my, how = "walk") {
    if (dead) return;
    const tn = now();
    if (!busy && needSelect(last, mx, my, tn, how)) { last = { x: mx, y: my, at: tn, how }; select(mx, my, how); }
    if (!detail && !detailP && o.detail !== false && how === "walk") { const [x, y] = F.toL((mx - frame.x) * M, (frame.y - my) * M); if (Math.max(Math.abs(x), Math.abs(y)) > half - DETAIL_R) loadDetail(); }
    detail?.update(mx, my, how);
    // retire selected-out tiles only when nothing is waiting to be built (their replacements are in), or at once past
    // LIVE_MAX (a slow phone's queue is seldom empty: old scenes' tiles piled up to 130+, ~30 MB, tools/perf_heap.py)
    if (!queue.length || tiles.size > (phone ? 64 : 160)) for (const v of tiles.values()) if (v.retire && v.died == null) v.died = tn;
    for (const [k, v] of tiles) {
      const f = fadeAt(v.born, v.died, tn);
      for (const m of v.mats) { m.opacity = f; m.transparent = f < 1; m.depthWrite = f > 0.5; }
      v.g.visible = f > 0;
      if (v.died != null && tn - v.died > FADE) { root.remove(v.g); drop(v.g); v.mats.forEach((m) => m.dispose()); tiles.delete(k); }
    }
    const [sx, sy] = [(mx - frame.x) * M, (frame.y - my) * M];
    sea.position.set(sx, -base - 0.6, -sy);
    if (how === "walk" && !coverP && !dead) coverP = import("./cover.js").then((Cm) => { if (!dead) { cover = Cm.createCover(W, api, { phone, half: () => half, kick: () => o.kick?.() }); cover.setStage(stageNow); cover.update(...F.toL((mx - frame.x) * M, (frame.y - my) * M)); } }).catch((e) => console.warn("game: cover", e));
    if (cover) { if (how === "walk") cover.update(...F.toL((mx - frame.x) * M, (frame.y - my) * M)); cover.root.visible = how === "walk"; }
    const dt = Math.min(0.1, tn - (lastTn ?? tn)); lastTn = tn; GROUND.uTime.value = tn % 600; // (ground.js: the water's ripples)
    air(mx, my, how, dt);
    if (LD) { for (const v of tiles.values()) if (v.movers.length && v.died == null && v.g.visible) LD.move(v, dt); LD.sea(mx, my, tn, how); }
    stats.tiles = tiles.size;
    if (tn - siteT > 0.5) { siteT = tn; sitesTick(mx, my, tn); }
    for (const s of S) {
      if (!s.obj) continue;
      const f = fadeAt(s.born, s.died, tn), m = s.obj.material;
      m.opacity = f; m.transparent = f < 1; m.depthWrite = f > 0.5; s.obj.visible = f > 0;
      if (s.died != null && tn - s.died > FADE) { dropMesh(s.obj); s.obj = null; s.died = null; s.z = 0; }
    }
  }
  // real3: the country's air. Out on the country layer (past the scene square, walking) the haze thins and the view
  // reaches the far ranges (the z7/z5 rings: mountain silhouettes); back in a city, the city's haze. Eased, no pop.
  // AIR[desk|phone] = [fog near, fog far] m; the camera's far plane follows the fog's far.
  const AIR = { desk: [600, 20000], phone: [160, 2200] }; // (desk: the ranges 10–20 km off read as blue-grey silhouettes, RINGS.desk.far 20 km)
  let air0 = null, airW = null;
  function air(mx, my, how, dt) {
    const sc = W?.scene, cam = W?.camera;
    if (!sc?.fog || !cam) return;
    if (airW !== W) { airW = W; air0 = { near: sc.fog.near, far: sc.fog.far, cfar: cam.far }; }
    const [x, y] = F.toL((mx - frame.x) * M, (frame.y - my) * M), out = how === "walk" && Math.max(Math.abs(x), Math.abs(y)) > half + 300;
    const [n1, f1] = out ? AIR[phone ? "phone" : "desk"] : [air0.near, air0.far], k = Math.min(1, dt * 0.8);
    if (Math.abs(sc.fog.far - f1) < 1 && Math.abs(sc.fog.near - n1) < 1) return;
    sc.fog.near += (n1 - sc.fog.near) * k; sc.fog.far += (f1 - sc.fog.far) * k;
    const cf = Math.max(air0.cfar, sc.fog.far + 150);
    if (Math.abs(cam.far - cf) > 20) { cam.far = cf; cam.updateProjectionMatrix(); }
  }
  let lastTn = null, gdoc = null, gtex = null, cover = null, coverP = null, stageNow = null;
  /** The vehmix region at map units (mx, my) (ground.js: the soils'; cover.js: the northern terraces). */
  const regionAt = (mx, my) => (gdoc ? regionOfG(gdoc, mx, my) : null);
  /** Ground (m, less base) and the tile level it came from at frame metres: the diorama's own ground near its square
   * (the layer is pushed under it there), else the finest built tile; null = none yet. */
  function groundAt(X, Y) {
    if (half && W) { const [x, y] = F.toL(X, Y); if (Math.abs(x) < half + 560 && Math.abs(y) < half + 560) return [W.ground(x, y), 9]; }
    let z = 0;
    for (const v of tiles.values()) if (v.died == null && v.z > z) { const lx = X - v.ox, ly = v.oy - Y, S2 = v.side * M; if (lx >= 0 && ly >= 0 && lx < S2 && ly < S2) z = v.z; }
    const h = z ? heightM(X, Y) : null;
    return h == null ? null : [h, z];
  }
  /** Place, refine or drop the landmark sites around (mx, my). */
  function sitesTick(mx, my, tn) {
    const R = phone ? SITE_RANGE.phone : SITE_RANGE.desk;
    let n = 0;
    for (const s of S) {
      const d = Math.hypot(s.r.map[0] - mx, s.r.map[1] - my);
      if (d > R) { if (s.obj && s.died == null && d > R * 1.2) s.died = tn; continue; }
      if (s.died != null) continue; // (fading out: placed again once gone)
      n++;
      if (s.obj && s.z >= 9) continue; // (on the finest ground there is)
      if (s.pack && !s.packP) s.packP = loadPack(s.pack).then((m) => { if (!m.has(s.asset)) s.asset = null; }); // (no model after all: its parametric form)
      const [X, Y] = siteXY(s.r, frame, M);
      let g = Infinity, z = 9;
      for (const [x, y] of s.foot) { const q = groundAt(X + x, Y + y); if (!q) { g = null; break; } g = Math.min(g, q[0]); z = Math.min(z, q[1]); }
      if (g == null || (s.obj && z <= s.z)) continue; // no ground yet, or nothing finer than what it stands on
      const rel = (x, y) => (groundAt(X + x, Y + y)?.[0] ?? g) - g;
      if (s.obj) { // a finer tile came in: stand on it
        s.obj.position.set(X, g, -Y);
        if (!s.asset) { const geo = shapeGeometry([s.r], rel); if (geo) { s.obj.geometry.dispose(); s.obj.geometry = geo; } }
        s.z = z;
        continue;
      }
      const obj = s.asset ? modelMesh(s.asset, { transparent: true, opacity: 0 }) : shapeMesh([s.r], rel, undefined, { transparent: true, opacity: 0 });
      if (!obj) continue; // (the model's pack is still loading)
      obj.position.set(X, g, -Y); obj.name = s.r.id;
      root.add(obj);
      Object.assign(s, { obj, z, born: tn, died: null });
    }
    stats.sites = n;
  }
  /** Ground height (m, less base) at scene metres (x east, y north) from the finest built tile there; null = none. */
  function heightAt(x, y) { const h = heightRaw(x, y); return h == null || !cover?.dz ? h : h + cover.dz(x, y); } // (real3: + the terraces' steps near the player, cover.js)
  /** The tiles' ground alone (no terrace steps). */
  function heightRaw(x, y) { const f = F; return heightM(f.a * x + f.b * y + f.tx, f.c * x + f.d * y + f.ty); } // (F.toM inlined: cover.js asks it per plant)
  /** real3: the ground paint of map point (mx, my): {W (ground.js classWeights of its region), water (class ids), color(c) → [r, g, b]}; null before ground.json. */
  function groundAt2(mx, my) { return gdoc && palette ? { W: weightsAt(gdoc, mx, my), water: gdoc.doc.water_classes, color: (c) => palette[c] || "#b0a98f" } : null; }
  /** The same at map metres (the layer's own frame). */
  function heightM(X, Y) {
    let best = null, bz = -1;
    for (const v of tiles.values()) {
      if (v.died != null || v.z <= bz) continue;
      const lx = X - v.ox, ly = Y - v.oy, st = v.side * M / v.G, fi = lx / st, fj = -ly / st;
      if (!(fi >= 0 && fj >= 0 && fi < v.G && fj < v.G)) continue;
      const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, w = fj - j, P = v.pos, G1 = v.G + 1, h = (a, c) => P[3 * ((j + c) * G1 + i + a) + 1];
      best = (u + w <= 1 ? h(0, 0) + u * (h(1, 0) - h(0, 0)) + w * (h(0, 1) - h(0, 0)) : h(1, 1) + (1 - u) * (h(0, 1) - h(1, 1)) + (1 - w) * (h(1, 0) - h(1, 1))) - base;
      bz = v.z;
    }
    return best == null ? null : Math.max(best, -base);
  }
  /** Year of foreign occupation (tile JSON occupied_since: Hoàng Sa, game_country.py) at map units mx, my; null = none. */
  function occupiedAt(mx, my) {
    for (const v of tiles.values()) if (v.died == null && v.occ && mx >= v.x0 && mx < v.x0 + v.side && my >= v.y0 && my < v.y0 + v.side) return v.occ;
    return null;
  }
  /** Land class (country.json classes: 0 sea, 1 water, 2 rice …) at map units mx, my from the finest tile there; null = none. */
  function classAt(mx, my) {
    let best = null, bz = -1;
    for (const v of tiles.values()) {
      if (v.died != null || v.z <= bz || !v.cG || !(mx >= v.x0 && mx < v.x0 + v.side && my >= v.y0 && my < v.y0 + v.side)) continue;
      const i = Math.min(v.cG - 1, Math.floor(((mx - v.x0) / v.side) * v.cG)), j = Math.min(v.cG - 1, Math.floor(((my - v.y0) / v.side) * v.cG));
      best = v.cls[j * v.cG + i]; bz = v.z;
    }
    return best;
  }
  /** A new frame (the scene changed): every tile moves by the difference; nothing is rebuilt. */
  function setFrame(f, b2 = base, h2 = half, C2 = null) {
    const e0 = half ? half + 560 : 0;
    for (const v of tiles.values()) { // tiles cut around the old square are built again without the cut
      const S = v.side * M;
      if (e0 && v.ox < e0 && v.ox + S > -e0 && v.oy > -e0 && v.oy - S < e0) { v.stale = true; v.retire = true; }
    }
    frame = f; base = b2; half = h2; F = frameOf(C2 || { map: f }); ends = edgeEnds(C2); placeRoot();
    for (const v of tiles.values()) { [v.ox, v.oy] = offset(v.x0, v.y0); v.g.position.set(v.ox, -base, -v.oy); }
    for (const s of S) if (s.obj) { dropMesh(s.obj); s.obj = null; s.died = null; s.z = 0; } // (placed again on the new ground)
    last = null;
  }
  /** A tile's meshes off the GPU and their arrays let go at once (the shared tree / house shapes stay). */
  function drop(g) {
    g.traverse((n) => {
      if (!n.isMesh) return;
      if (n.isInstancedMesh) free(n.instanceMatrix.array);
      if (n.geometry.userData.painted) { n.geometry.dispose(); return; } // (divworld: its paints only are its own)
      if (n.geometry === treeG || n.geometry === houseG || n.geometry.userData.shared) return;
      n.geometry.dispose(); free(n.geometry.index?.array); for (const a of Object.values(n.geometry.attributes)) free(a.array);
    });
  }
  function dispose() {
    dead = true; queue.length = 0;
    for (const v of tiles.values()) drop(v.g);
    for (const s of S) if (s.obj) dropMesh(s.obj);
    S = [];
    detail?.dispose(); cover?.dispose();
    root.traverse((n) => { if (n.isMesh) { n.geometry.dispose(); n.material.dispose?.(); } });
    for (const v of tiles.values()) v.mats.forEach((m) => m.dispose());
    treeG.dispose(); houseG.dispose(); LD?.dispose();
    root.removeFromParent(); tiles.clear();
  }
  /** Move into another world's scene (a new scene was built with the same renderer). */
  function attach(w) { W = w; airW = null; w?.scene.add(root); // (airW: air()'s last world, let go with it)
    if (cover) { w?.scene.add(cover.root); cover.reset(); } farHooks(); } // (null: let the released scene go, mode.release)
  /** Class colours over the manifest's ({2: "#e7b532"}: the paddies at harvest); tiles built from now on use them. */
  function setColors(c) { colors = { ...c }; if (palette) palette = { ...palette, ...colors }; }
  const setStage = (st) => { stageNow = st; groundStage(st); cover?.setStage(st); };
  const api = { setStage, update, heightAt, heightRaw, groundPaint: groundAt2, occupiedAt, classAt, setFrame, attach, setColors, dispose, stats, attribution, root, get detail() { return detail; }, get frame() { return frame; }, get F() { return F; }, regionAt, get cover() { return cover; } };
  return api;
}
