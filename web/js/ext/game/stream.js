// G5d seamless world: the country layer (country.js tiles) streamed around a moving point, everywhere and on every
// device, in distance rings, plus the sea under it. One frame of reference per session step: the current scene's map
// point (`frame`, atlas map units) is local (0, 0); every tile is built around its own corner (small float32 numbers)
// and placed at its offset, so a train 1,700 km from the frame still draws without jitter (three.js composes the
// matrices in float64). Rings (LOD; the scene's diorama is LOD 0–1 inside its square, world.js):
//   LOD 2: z9 tiles (6.4 km, 100 m grid) with houses and trees within ~3 km, lines (roads, rail, rivers);
//   LOD 3: z7 (25.6 km, 400 m) then z5 (102.4 km, 1.6 km) to the haze. Fast travel (a ride, a fast-forward cruise over a
//   factor of 20) keeps only the nearest z9; z9 again as it slows.
// A new tile fades in over FADE s (its material's opacity), and the tiles it replaces fade out after it, so nothing pops.
// Builds run in idle time (requestIdleCallback, one tile per slot) so the frame's JS stays inside the budget.
// Landmarks outside the scene squares (landmarks.json rows with `map`, landmarks.js sites) stand on this layer within
// SITE_RANGE: each of its kit models at its own anchor (landmarks.json models; its pack, lma-vn-<site>, loaded on
// approach), else the parametric form of its OSM parts at its OSM centroid; unturned, on the lowest ground under its
// footprint (again when a finer tile comes in), fading in like a tile; the layer's houses and trees inside are left out.
// Each tile's parts are the tile systems (systems/tile-*.js, registry "tile": ground, lines, life, trees, houses), run
// by order in build(); a new part is a new file there (tools/registry.py lists it), no edit here.
import {
  BufferAttribute, BufferGeometry, Mesh, MeshLambertMaterial, PlaneGeometry, Group,
} from "../../vendor/three/three.module.js";
import * as K from "./country.js";
import * as SH from "./shore.js";
import { askAgain, refused } from "../../app/refetch.js";
import { free } from "../../core/util.js";
import { sites as lmSites, siteXY, footprint, standIn, cutter } from "./landmarks.js";
import { modelMesh, shapeGeometry, shapeMesh, dropMesh, fadeBlock } from "./lmdraw.js";
import { loadPack, manifest as kitManifest, relevel, nearest, setKitHide, dropPainted, unspread } from "./assets.js";
import { VN_MS } from "../../core/clock.js";
import { setStage as groundStage, loadGroundDoc, weightsOf, regionOf as regionOfG, GROUND, landPalette, pondAt as pondIn } from "./ground.js";
import { COVERED, DET, hideCovered, outsideSquare, setMaskFrame } from "./detail/mask.js";
import { cutAt, cutBy } from "./detail/tilecut.js";
import { MAKE } from "./detail/spawn.js";
import { frameOf, edgeEnds as roadEnds } from "./logic.js";
import { fault, registered } from "./registry.js";
import { mirror } from "./look/sky.js";
import { track } from "./look/shade.js";
import "./systems/index.js";

export const FADE = 0.7; // s
const M = K.M_PER_UNIT;
/** Ring settings (map units; country.select: far, split5, split7; trees/houses on z9 within treeRange/houseRange;
 *  real3: the finer heights (country.fineHeights, GLO-30) on z9 within fine, at 25 m (fineCells a side)); fine reaches past the
 *  street tiles (detail/draw.js RANGE + RESELECT): they are laid on that ground and never on the coarse one it replaces. */
export const RINGS = {
  desk: { far: 100, split5: 25, split7: 9, treeRange: 30, houseRange: 14, fine: 10, fineCells: 256 },
  fast: { far: 60, split5: 40, split7: 6, treeRange: 4, houseRange: 4 }, // (the nearest z9 still, trees and villages along the road)
  air: { far: 140, split5: 30, split7: 0, treeRange: 0, houseRange: 0 },
};
/** Which ring set: desk while walking or driving, fast/air while travelling. */
export const ringFor = (how) => (how === "air" ? RINGS.air : how === "fast" ? RINGS.fast : RINGS.desk);
/** Landmark sites are drawn within this many map units (5 km) and dropped past 1.2 × that. */
export const SITE_RANGE = 25;
/** Re-select the cover after moving this far (map units) or this long (s). */
export const RESELECT = { units: 4, s: 2.5 };
/** Should the cover be selected again? (pure; tests) */
export const needSelect = (last, mx, my, now, how) => !last || last.how !== how || Math.hypot(mx - last.x, my - last.y) > (how === "air" ? 12 : RESELECT.units) || (how !== "walk" && now - last.at > RESELECT.s);
/** Fade weight 0..1 of a tile shown at `born` (s), retired at `died` (s or null), at time now. */
export const fadeAt = (born, died, now) => Math.max(0, Math.min(1, (now - born) / FADE) * (died == null ? 1 : 1 - Math.min(1, (now - died) / FADE)));
/** Apply fade weight `f` (0..1) to a single Material or Material[] (streamed landmarks may carry material arrays). */
export function fadeMaterials(material, f) {
  for (const m of Array.isArray(material) ? material : [material]) {
    if (!m) continue;
    m.opacity = f;
    m.transparent = f < 1 || !!m.userData?.fadeAlpha;
    m.depthWrite = f > 0.5 && !m.userData?.fadeAlpha;
  }
}

/** A tile built again (trees, life, fine heights): every live copy of `key` (the first under `key`, rebuilds under
 *  `key#n`) starts fading out; → the map key for the new one. */
export function twinKey(tiles, key, at, n) {
  let twin = false;
  for (const v of tiles.values()) if (v.key === key) { v.died ??= at; twin = true; }
  return twin ? `${key}#${n}` : key;
}
function gone() { free(this.array); this.array = null; } // (an attribute's array once uploaded: core/util.js free)
/** Strips of width w along point lists [P, w, lift] → one geometry; P: [[x, y, z]…] or a flat x, y, z… array (three
 *  space). Sized up front, typed: no number arrays. */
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
/** Is grid cell k half under a scene's square (some of its corners pushed down in P, not all; own: the land's own heights)? Its height is then the land's own:
 *  with the pushed corners a trench up to 100 m wide and 64 m deep lay round every hill town without fine heights, and the streets on it stood on dams (Da Lat, 2026-12-27). */
export const rimCell = (P, own, k, G1) => { const n = +(own[k] > P[3 * k + 1]) + +(own[k + 1] > P[3 * k + 4]) + +(own[k + G1] > P[3 * (k + G1) + 1]) + +(own[k + G1 + 1] > P[3 * (k + G1) + 4]); return n > 0 && n < 4; };

/** A tile's meshes off the GPU and their arrays let go at once (the shared tree / house shapes stay). */
export function letGo(g, keep) {
  g.traverse((n) => {
    COVERED.delete(n); unspread(n);
    if (!n.isMesh) return;
    if (n.isInstancedMesh) { free(n.instanceMatrix.array); n.dispose(); } // (dispose: three.js keeps its vertex array, and with it its buffers, as long as the shape lives, and a shared shape lives on)
    if (n.geometry.userData.painted) { dropPainted(n.geometry); return; } // (divworld: its paints only are its own)
    if (keep.has(n.geometry) || n.geometry.userData.shared) return;
    n.geometry.dispose(); free(n.geometry.index?.array); for (const a of Object.values(n.geometry.attributes)) free(a.array);
  });
}

/** How far from its middle a scene has houses, m; null: to its corners. (A dense square's file keeps the nearest ones
 *  only: Đà Nẵng's 5 km square ends 1.5 km out, and past that the tiles' own houses stand.) */
export function builtTo(C) {
  let r = 0; for (const b of [C?.buildings, C?.buildings_ms]) if (Array.isArray(b)) for (const w of b) r = Math.max(r, Math.hypot(w[2], w[3]));
  return r && r < C.half_m * 1.38 ? r : null;
}
/**
 * createStream(world, {frame: {x, y} map units, base (m, the scene's terrain base), half (m, the scene square: the
 * diorama draws its own ground there), landmarks (Promise of landmarks.json, optional)}) → {update(mx, my,
 * how), heightAt(X, Y), setFrame(frame, base, half), setColors({class id: colour}), dispose(), stats,
 * attribution: Promise<string|null>}. how: "walk" | "fast" | "air". hour: () => the fixed hour or null (the clock:
 * the regional life's time, countrylife.js); kick: () => draw frames again (an idle mode draws none).
 * life / cover / detail: false leaves that part out; rings: one fixed ring set instead of ringFor (ext/atlas25d, the
 * map's 2.5D view: its 2D layers decide the life). flat: the street tiles and the landmarks alone on level ground, no
 * country tiles (ext/atlas25d: the 2D map is the ground). water: false: without the street tiles' water (the 2D map's own shows); windows: (kind) => the share of its windows lit. reach: () => the street tiles' extent (detail/draw.js), else a walker's.
 */
export function createStream(world, o) {
  let W = world; // (attach: the world whose diorama ground is used near its square)
  const scene = world.scene, root = new Group();
  root.name = "country"; scene.add(root);
  let frame = o.frame, base = o.base || 0, half = o.half || 0, built = builtTo(o.scene), dead = false, last = null, busy = false, palette = null;
  // C14: the layer is laid in map metres from the scene's map point; the root takes them into the scene's own frame
  // (logic.js frameOf: the grid convergence and scale), so roads outside meet the scene's at its edge. F.toM / F.toL:
  // scene metres ↔ map metres.
  let F = frameOf(o.scene || { map: frame });
  root.matrixAutoUpdate = false;
  const placeRoot = () => {
    const { a, b, c, d, tx, ty } = F, det = a * d - b * c, ia = d / det, ib = -b / det, ic = -c / det, id = a / det;
    root.matrix.set(ia, 0, -ib, -(ia * tx + ib * ty), 0, 1, 0, 0, -ic, 0, id, ic * tx + id * ty, 0, 0, 0, 1);
    root.matrixWorldNeedsUpdate = true; // (the mask's frame: with the street tiles', detail/draw.js)
  };
  placeRoot();
  const tiles = new Map(); // key → {key, z, x0, y0, side, mesh (Group), born, died, pos (Float32Array grid), G, trees, houses}
  const queue = []; // [{key, t (raw tile), opts}]
  const cInflightKeys = new Set(), finer = new Set(); // finer: asked for with fine heights while on the way without
  const now = () => performance.now() / 1000;
  // the tile systems' state for this stream (systems/tile-*.js: init here, build(tile, st) per tile, dispose(st) with
  // the stream; keep: their shared shapes, which a tile's drop leaves alone)
  const st = { keep: new Set(), stripGeo, uploadOnce, gone, kick: () => o.kick?.(),
    get LD() { return LD; }, get gdoc() { return gdoc; }, get gtex() { return gtex; }, set gtex(v) { gtex = v; } };
  for (const sys of registered("tile")) sys.init?.(st);
  // the sea (and any missing tile) at 0 m under everything, following the eye
  const seaR = 30000;
  const seaHole = { value: 0 }, sea = new Mesh(new PlaneGeometry(seaR * 2, seaR * 2, 16, 16).rotateX(-Math.PI / 2), outsideSquare(mirror(new MeshLambertMaterial({ color: "#3f7fa6" })), seaHole)); // (the same water as the lakes and rivers: it was a plain blue sheet; none under a town's square: a river's bed there lies as low as this near its mouth, and half a moat of Đồng Hới showed the one, half the other)
  sea.position.y = -base - 0.6; sea.renderOrder = -2; sea.userData.part = "sea"; sea.layers.enable(2); root.add(sea); // (part: ext/atlas25d leaves it out: the 2D map shows where no tile is)
  let colors = {}; // class colours of the moment (setColors: the season's rice stage, core/clock.js) over the manifest's
  const readDoc = () => K.loadManifest().then((m) => { palette = { ...Object.fromEntries(m.classes.map((c) => [c.id, c.color])), ...colors }; return m.attribution || null; }), attribution = readDoc().catch(() => null);
  const stats = { tiles: 0, loads: 0, builds: 0, workerBuilds: 0, buildMs: 0, get queued() { return queue.length + cInflightKeys.size; }, sites: 0, life: 0, vessels: 0 };
  // divworld: regional life near the player (countrylife.js + countrydraw.js, a lazy chunk with the catalog): regional
  // houses, stands of the land use's crops and forests, herds, farmers, birds, yard animals, stalls, traffic on the
  // country roads, wildlife at its places, river boats; and the vessels on the sea
  const nowMs = () => { const now = Date.now(), h = o.hour?.(); return h == null ? now : now - ((now + VN_MS) % 864e5) + h * 3.6e6; };
  let LD = null, clP = null, lifeMisses = 0, walks = false;
  const eye = () => (o.flat || !walks ? null : W?.camera || null), low = () => W?.scene?.userData.sun?.dir.y ?? 1; // (world/behind.js)
  const loadLife = () => (clP ??= Promise.all([import("./countrylife.js"), import("./countrydraw.js"), kitManifest()]).then(async ([CL, CD, kit]) => {
    const env = await CL.loadEnv({ base: new URL("data/", document.baseURI).href, kit });
    if (dead) return;
    LD = CD.createLifeDraw({ eye, low, root, env, nowMs, frame: () => frame, base: () => base, M, stats, waterAt,
      elevAt: (mx, my) => { const h = heightM((mx - frame.x) * M, (frame.y - my) * M); return h == null ? 0 : h + base; } });
    again(); // (the tiles near are built again with their life)
  }).catch((e) => { console.warn("game: country life", e); if (!refused(e)) askAgain(() => { clP = null; again(); }, ++lifeMisses); })); // (at once, it was asked for as fast as it failed)
  const lifeR = () => (LD ? LD.lifeR : 0);
  let redo = false, misses = 0, stopAsk = null;
  const again = () => { if (dead || !last) return; if (busy) redo = true; else select(last.x, last.y, last.how); }; // (now, not on the next frame: an idle game draws none)
  const lostRead = (e) => { stopAsk?.(); stopAsk = refused(e) ? null : askAgain(again, ++misses); }; // (else who stands still has no ground there until he has walked 800 m)
  const waterAt = (mx, my) => { // the finest built tile's land use there is sea or water (none built: not known, no vessel)
    if (half && W?.space?.wet) { const [x, y] = F.toL((mx - frame.x) * M, (frame.y - my) * M); if (Math.abs(x) < half && Math.abs(y) < half) return !!W.space.wet(x, y); } // (real3: inside the scene's square, the scene's own water: no boat on its sand)
    let b = null;
    for (const v of tiles.values()) if (v.died == null && v.cls && (!b || v.z > b.z) && mx >= v.x0 && my >= v.y0 && mx < v.x0 + v.side && my < v.y0 + v.side) b = v;
    if (!b) return false;
    const c = b.G / b.side, k = b.cls[Math.min(b.G - 1, Math.floor((my - b.y0) * c)) * b.G + Math.min(b.G - 1, Math.floor((mx - b.x0) * c))];
    return (k === 0 || k === 1) && !detail?.isle(mx, my);
  };
  // C14: the street tiles around the player outside the scene square (detail/draw.js, a lazy chunk: loaded once the
  // player comes within its range of the square's edge), on the ground of this layer
  const clsAt = async (mx, my) => { /* no tile in the archive: open sea; no answer: not known */ const s9 = K.side(9), t = await K.getTile(9, Math.floor(mx / s9), Math.floor(my / s9)).catch(() => undefined); if (!t) return t === null ? 0 : null; if (t.shore === undefined && t.cls.includes(0)) await SH.load(t).catch(() => {}); /* (an island's own classes: shore.js) */ const c = t.G / s9; return t.cls[Math.min(t.G - 1, Math.floor((my - t.y * s9) * c)) * t.G + Math.min(t.G - 1, Math.floor((mx - t.x * s9) * c))]; };
  let detail = null, detailP = null, ends = [];
  /** The land nearest to a point of the map in the sea (rivers too: water) within 3 km; null: it lies on land, or none is near. */
  async function ashore(mx, my, water = false) {
    const wet = (c) => c === 0 || (water && c === 1);
    if (!wet(await clsAt(mx, my))) return null;
    for (let r = 50; r <= 3000; r += 50) for (let k = 0, n = Math.max(8, Math.ceil(r / 8)); k < n; k++) {
      const x = mx + (r / M) * Math.cos((k / n) * 2 * Math.PI), y = my + (r / M) * Math.sin((k / n) * 2 * Math.PI), c = await clsAt(x, y);
      if (c != null && !wet(c)) { const q = 1 + 60 / r, u = mx + (x - mx) * q, v = my + (y - my) * q, d = await clsAt(u, v); return d != null && !wet(d) ? [u, v] : [x, y]; } // (60 m on, clear of the water's edge)
    }
    return null;
  }
  const loadDetail = () => {
    detailP ??= import("./detail/draw.js").then((Dm) => {
      if (dead) return;
      detail = Dm.createDetail({ wood: (x, y) => (o.cover === false ? null : groundAt2((x + 0.5) * K.side(12), (y + 0.5) * K.side(12))?.color(4)), seaAt, bankAt, shore: o.paint ? null : shoreOfSquare, eye, low, root, renderer: W?.renderer, roadK: o.roadK, paint: o.paint, level: () => (half && W?.floorAt) || null, reach: o.reach, water: o.water, windows: o.windows, streets: !o.flat && !o.paint, world: () => W, ground: (X, Y) => groundAt(X, Y), base: () => base, clsAt, regionAt: (x, y) => regionAt(x, y), frame: () => frame, frameF: () => F, half: () => half, built: () => built, ends: () => endsW(), look: () => W?.look?.facadeMats, lodTier: () => W?.lodTier, streetTex: () => W?.streetTex?.(), kitTrees: () => LD && LD.streetTrees, kitLife: () => LD && LD.streetLife, onMapillary: o.onMapillary, hurry: o.hurry });
      farHooks();
    }).catch((e) => console.warn("game: street detail", e));
  };
  const DETAIL_R = 1200; // m (detail/draw.js RANGE)
  const farHooks = () => W?.setFar?.({ ground: (X, Y) => heightAt(X, Y), pond: pondAt, hit: detail ? detail.hit : null, solid: detail ? detail.solid : null, rail: detail ? detail.rail : null, posts: detail ? detail.posts : null, fences: detail ? detail.fences : null, fixtures: detail ? detail.fixtures : null, house: detail ? detail.house : null, kept: detail ? detail.kept : null, cover: detail ? detail.ground : null, wet: detail ? detail.wet : null, mini: detail ? detail.mini : null, ray: detail ? detail.ray : null, roof: detail ? detail.roof : null, wall: detail ? detail.wall : null, surface: detail ? detail.surface : null, painted: detail ? detail.painted : null, land: detail ? detail.land : null, heads: detail ? detail.heads : null, lights: detail ? detail.lights : null, signs: detail ? detail.signs : null, iron: detail ? detail.iron : null, foot: detail ? detail.foot : null, vessels: () => (LD?.afloat || []).map((v) => { const [x, y] = F.toL(v.X, v.Y); return { ...v, x, y }; }) }); // (the world's ground and collision off its square)
  /** The ends with their drawn width (the world's fitted carriageway there, once it is built): the tiles' pieces take it. */
  const endsW = () => { const sp = W?.space; if (sp) for (const e of ends) if (e[3] == null) { const n = sp.road.nearest(e[0], e[1], 2); e[3] = n && n.d < 1 ? 2 * n.hw : 0; } return ends; };
  /** The scene's road ends on its square's edge (scene metres + class): the street tiles' roads meet them exactly. */
  const edgeEnds = (C) => {
    return roadEnds(C?.roads || [], C?.half_m).map(([r, i]) => [r[i], r[i + 1], r[0]]);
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
      return { r, asset, pack: info?.pack, foot: footprint(r, info), obj: null, stand: null, z: 0, born: 0, died: null };
    });
    cut = cutter(list, M, (n) => kit?.assets?.[n]);
  }).catch((e) => console.warn("game: landmark sites", e));

  let cWorker = null, cWorkerFailed = false, cNextId = 1, epoch = 0;
  const cPending = new Map();
  function ensureCountryWorker() {
    if (cWorker || cWorkerFailed || !MAKE.country || dead) return cWorker;
    try {
      const w = MAKE.country();
      if (!w) { cWorkerFailed = true; return null; }
      w.onmessage = (e) => {
        const msg = e.data;
        if (!msg) return;
        const job = cPending.get(msg.id);
        if (!job) return;
        cPending.delete(msg.id);
        if (msg.ok) job.resolve(msg.built);
        else job.reject(new Error(msg.error || "countryworker error"));
      };
      w.onerror = () => {
        cWorkerFailed = true;
        for (const job of cPending.values()) job.reject(new Error("countryworker failed"));
        cPending.clear();
        cWorker = null;
      };
      cWorker = w;
    } catch {
      cWorkerFailed = true;
      cWorker = null;
    }
    return cWorker;
  }
  const buildViaWorker = (t, origin, opts) => {
    const w = ensureCountryWorker();
    if (!w) return Promise.resolve({ built: K.buildTile(t, origin, opts), fromWorker: false });
    return new Promise((resolve, reject) => {
      const id = cNextId++;
      cPending.set(id, { resolve: (built) => resolve({ built, fromWorker: true }), reject });
      w.postMessage({ id, cmd: "build", tile: t, origin, opts });
    }).catch(() => ({ built: K.buildTile(t, origin, opts), fromWorker: false }));
  };

  /** Turns of 5 ms between pictures. Where a picture takes the machine longer than 100 ms anyway (no graphics chip), a quarter of what it took: at 5 ms there a town's ground needed ten minutes. */
  const slices = () => { let t0 = performance.now(), most = 5; return { full: () => performance.now() - t0 > most, async rest() { const a = performance.now(); await new Promise((ok) => setTimeout(ok)); t0 = performance.now(); most = t0 - a > 100 ? (t0 - a) / 4 : 5; } }; };
  const offset = (x0, y0) => [(x0 - frame.x) * M, (frame.y - y0) * M]; // a tile corner in frame metres (X east, Y north)
  /** → false: let go meanwhile (gone(): the world has moved on). In slices where it comes from the worker: a wooded square's slopes took 100 ms in one go. */
  async function finishBuild(key, t, opts, b, x0, y0, s, c0, fromWorker, stale = null) {
    const [ox, oy] = offset(x0, y0), g = new Group(); g.userData.tileRoot = true;
    g.position.set(ox, -base, -oy);
    const edge = half ? half + 560 : 0, { a: fa, b: fb, c: fc, d: fd, tx: ftx, ty: fty } = F, fdet = fa * fd - fb * fc;
    const sq = (X, Y) => { const u = X - ftx, v = Y - fty; return Math.abs((fd * u - fb * v) / fdet) < edge && Math.abs((fa * v - fc * u) / fdet) < edge; }; // (the scene's square, in its frame: F.toL inlined, no array per point)
    const out = (X, Y) => !edge || !sq(X + ox, Y + oy);
    const open = (X, Y) => out(X, Y) && !cut(x0 + X / M, y0 - Y / M); // (not inside a landmark site)
    // the tile's parts (systems/tile-*.js by order: ground, lines, life, trees, houses), each adding its meshes to g
    // and their materials to mats (faded with the tile)
    const regs = cornersAt(x0, y0, s), wild = o.cover !== false && t.z >= 7 ? palOf(regs[0])?.[4] : null, woods = regs.some((r) => r !== regs[0]) ? regs.map((r) => (wild ? palOf(r)[4] : null)) : null; // (the role-play's wooded slopes: their colour; woods: at the four corners, where their regions differ)
    const dry = (X, Y, r = 0) => { const m = t.bank ? SH.bankAt(t.bank, X / (s * M), -Y / (s * M)) : null; if (m != null && m < Math.max(10, r)) return false; if (m == null && r && [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([a, b]) => { const n = Math.sqrt(t.cls.length), i = Math.floor(((X + a) / (s * M)) * n), j = Math.floor((-(Y + b) / (s * M)) * n); return i >= 0 && j >= 0 && i < n && j < n && t.cls[j * n + i] === 1; })) return false; /* (a water without a shore line, HQ 269: its cells) */ /* (a tree moves up to 4 m from its place, the brush under it reaches 6.5) */ if (!t.shore) return true; const q = SH.shoreAt(t.shore, X / (s * M), -Y / (s * M)); return !q.river && q.d > Math.max(r, q.sand > 0.5 ? 22 : 4 + 8 * q.rock); }; // (no tree stands in the sea, nor on the open sand or the bare rocks before it)
    const tile = { key, t, opts, wild, woods, regs, b, g, x0, y0, side: s, ox, oy, base, edge, sq, out, open, dry, mats: [], life: null };
    const slice = slices();
    for (const sys of registered("tile")) try { for (const it = sys.build(tile, st), more = it?.next ? () => !it.next().done : () => false; ;) { // (one part's error is its own: the ground stays)
      const on = more();
      if (stale && slice.full()) {
        await slice.rest();
        if (stale()) { drop({ g, cells: tile.life?.cells }); tile.mats.forEach((m) => m.dispose()); return false; }
      }
      if (!on) break;
    } } catch (e) { fault(`tile ${sys.id}`, e); }
    const { mats, life } = tile, movers = life?.movers || [], pos = b.mesh.positions;
    free(b.trees, b.houses); for (const l of b.lines) free(l.pts); // (read: the instances and strips hold what is drawn)
    root.add(track(g)); // (dressed for the look's level on arrival: a tile that came after the last sweep of the whole scene stayed plain, and the same place was a sixth darker on one page load than on the next)
    const v = { key, z: t.z, x0, y0, side: s, g, mats, born: now(), died: null, pos, own: tile.own || null, G: K.hgrid(t)[1], fine: !!opts.fine, ox, oy, trees: opts.trees, occ: t.meta?.occupied_since || null, cls: t.cls && K.vertexCls(t).slice(), cG: t.cls ? K.hgrid(t)[1] : 0, pd: tile.pd || null, /* (as the ground is drawn: its edges bend) */ shore: t.shore || null, bank: t.bank || null, rocks: t.rocks?.length ? t.rocks : null, t: movers.length || life?.late.length ? t : null, near: opts.near || null, movers, cells: life?.cells || null, out: [] }; tiles.set(twinKey(tiles, key, now(), stats.builds), v); if (life) grow(v, life); // (divworld: the decoded tile only where traffic reads its lines)
    if (t.z === 9) hideCovered();
    stats.tiles = tiles.size;
    stats.builds++;
    if (fromWorker) stats.workerBuilds++;
    stats.buildMs += performance.now() - c0;
    if (t.z === 9) cover?.again(x0, y0, s); // (real3: the plants on the ground that just came in, when it is under them)
  }
  /** What a square's late packs bring is drawn into it as each comes, and what stood for it till then fades out: never the whole square a second time. */
  function grow(v, life) {
    let left = life.late.length; const gone = () => dead || v.died != null, leave = (q) => { for (const m of q.mats) m.userData.end = now(); v.out.push({ ...q, at: now() }); };
    for (const q of life.late) LD.come(q).then(async () => {
      const mats = [], it = LD.lay(v.g, q.items, v, v.x0, v.y0, mats), slice = slices();
      while (!gone() && !it.next().done) if (slice.full()) await slice.rest();
      if (gone()) return mats.forEach((m) => m.dispose());
      for (const m of mats) m.userData.at = now(); v.mats.push(...mats); track(v.g); leave(q); if (!--left) leave(life.trees); o.kick?.();
    }).catch((e) => fault("country life", e));
  }
  function build(key, t, opts) {
    const c0 = performance.now(), s = K.side(t.z), x0 = t.x * s, y0 = t.y * s;
    const regs = cornersAt(x0, y0, s), bOpts = { palette: palOf(regs[0]), corners: regs.some((r) => r !== regs[0]) ? regs.map(palOf) : null, trees: opts.trees, houses: opts.houses, treeDensity: 2 }; // (real3: twice the clumps, systems/tile-trees.js treeG: the slopes' canopy)
    const w = ensureCountryWorker();
    if (!w) {
      finishBuild(key, t, opts, K.buildTile(t, { x: x0, y: y0 }, bOpts), x0, y0, s, c0, false);
      return;
    }
    const buildEpoch = epoch;
    cInflightKeys.add(key);
    buildViaWorker(t, { x: x0, y: y0 }, bOpts).then(async ({ built, fromWorker }) => {
      const stale = () => dead || buildEpoch !== epoch;
      if (stale() || (await finishBuild(key, t, opts, built, x0, y0, s, performance.now(), fromWorker, stale)) === false) {
        cInflightKeys.delete(key);
        free(built?.mesh?.positions, built?.mesh?.normals, built?.mesh?.colors, built?.mesh?.indices, built?.trees, built?.houses);
        if (built?.lines) for (const l of built.lines) free(l.pts);
        if (!dead) o.kick?.();
        return;
      }
      cInflightKeys.delete(key);
      if (finer.delete(key) && !opts.fine) again();
      o.kick?.();
    }).catch((e) => { cInflightKeys.delete(key); fault("country tile", e); }); // (left there, no tile would ever come in its place)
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
  let pumping = false, heldAt = 0;
  // Without a graphics chip the squares and the people's files share one processor with the picture: read sooner, the squares kept the player without a figure
  // for a minute more. Oneself and the people first, land a kilometre away then; after four minutes in any case (people who never come).
  const heldBack = () => W?.lodTier === "clean" && !!o.first?.() && now() - (heldAt ||= now()) < 240;
  function pump() {
    if (pumping || dead) return;
    pumping = true;
    if (queue.length && heldBack()) return void setTimeout(() => { pumping = false; pump(); }, 250);
    idle((dl) => {
      pumping = false;
      if (dead) return;
      // nearest first; up to two tiles per idle slot (one on clean to pace GC pauses between allocations)
      const lim = W?.lodTier === "clean" ? 1 : 2;
      for (let k = 0; k < lim && queue.length; k++) { const q = queue.shift(); build(q.key, q.t, q.opts); if (!dl || dl.timeRemaining() < 12) break; }
      o.kick?.(); // (the new tiles fade in: frames, even when the player stands still)
      if (queue.length) pump();
    });
  }
  async function select(mx, my, how) {
    busy = true; let missed = null;
    try {
      await attribution; if (!palette) await readDoc(); /* (lost at the start: asked again, or the land had no colours for the whole visit) */ gdoc ??= await loadGroundDoc();
      const [plx, ply] = F.toL((mx - frame.x) * M, (frame.y - my) * M), deep = half && Math.max(Math.abs(plx), Math.abs(ply)) < half + 560 - (LD ? LD.lifeR : 3000); // (divworld: the life zone wholly under the diorama: none planned)
      if (how === "walk" && o.life !== false && !clP && !deep) loadLife();
      const R = o.rings || ringFor(how), sel = K.select(mx, my, R), want = new Set(sel.map(({ z, x, y }) => `${z}/${x}/${y}`));
      // queued tiles no longer selected (the player moved on, a scene switch) are not built: their decoded data goes
      for (let i = queue.length - 1; i >= 0; i--) if (!want.has(queue[i].key)) queue.splice(i, 1);
      let miss = null; // (one square that did not come leaves the others standing, and is asked for again though the player stands still)
      await Promise.all(sel.map(async ({ z, x, y, d }) => {
        const key = `${z}/${x}/${y}`, trees = z === 9 && d < R.treeRange, houses = z === 9 && d < R.houseRange, have = [...tiles.values()].find((v) => v.key === key && v.died == null && !v.stale), fine = z === 9 && (d < (R.fine || 0) || !!have?.fine);
        const lr = lifeR() / M, life = houses && lr > 0 && d < lr && !deep; // (divworld: the tile holds the player's life zone)
        const moved = life && (!have?.near || Math.hypot(mx - have.near[0], my - have.near[1]) > lr / 2);
        if (have && (have.trees || !trees) && !moved && have.fine === fine) return; // (fine once, fine for good: streets stand on it)
        const qd = queue.find((q) => q.key === key);
        if (qd && fine && !qd.opts.fine) queue.splice(queue.indexOf(qd), 1); // (it would come coarse: asked for again, finer)
        else if (qd) { if (life) qd.opts.near = [mx, my]; return; } // (still waiting: built with the life zone of now)
        if (cInflightKeys.has(key)) { if (fine) finer.add(key); return; }
        let t = await K.getTile(z, x, y).catch((e) => { missed = e; return null; }); stats.loads++;
        if (!t || dead) return;
        let rough = false; const f = fine && await K.fineHeights(x, y).catch((e) => { if (!refused(e)) { missed = e; rough = true; } return null; });
        if (f) t = K.withFine(t, f, Math.min(f.F, R.fineCells));
        await SH.load(t); if (dead) return;
        if (fine && t.cls && !t.hf) { t = K.withFine(t, { F: R.fineCells }); await SH.load(t); } // (every near tile on one grid: a coarse one beside a fine one drew its edge as a ruled line; and from the sea's line the ground went up over a whole cell of 100 m: plates of sand stood out in the water)
        queue.push({ key, t, opts: { trees, houses, fine: fine && !rough /* (built again once its fine heights come) */, near: life ? [mx, my] : null }, d });
      }));
      queue.sort((a, b) => a.d - b.d);
      // retire what is no longer selected once its area is covered by what replaced it (or at once if open sea;
      // with one of them lost on the way: not yet, nothing covers it)
      if (!missed) for (const v of tiles.values()) if (v.died == null) { if (!want.has(v.key)) v.retire = true; else if (!v.stale) v.retire = false; } // (wanted again before it went: it stays, or the land there is gone till the next selection)
      if (missed) { console.warn("game: country tile", missed); lostRead(missed); } else misses = 0;
      pump();
    } catch (e) { console.warn("game: country stream", e); lostRead(e); }
    busy = false;
    if (redo && !dead) { redo = false; select(mx, my, how); } // (life came in meanwhile)
  }
  function update(mx, my, how = "walk") {
    if (dead) return;
    const tn = now(); walks = how === "walk";
    if (!o.flat && !busy && needSelect(last, mx, my, tn, how)) { last = { x: mx, y: my, at: tn, how }; select(mx, my, how); }
    if (!detail && !detailP && o.detail !== false && how === "walk") { const [x, y] = F.toL((mx - frame.x) * M, (frame.y - my) * M); if (Math.max(Math.abs(x), Math.abs(y)) > half - DETAIL_R || W?.floorAt) loadDetail(); } // (a flat square: its painted ground too)
    setKitHide(W?.scene?.fog ? W.scene.fog.far / M + 1 : Infinity); // (assets.js relevel: none drawn past the opaque haze)
    detail?.update(mx, my, how);
    // retire selected-out tiles only when nothing is waiting to be built (their replacements are in), or at once past
    // LIVE_MAX: retire stale tiles once the build queue empties or tiles accumulate past cap
    if ((!queue.length && !cInflightKeys.size) || tiles.size > 160) for (const v of tiles.values()) if (v.retire && v.died == null) v.died = tn;
    for (const v of tiles.values()) if (v.cells && v.died == null) for (const c of v.cells.values()) relevel(c, Math.hypot(Math.max(c.x0 - mx, 0, mx - c.x0 - c.side), Math.max(c.y0 - my, 0, my - c.y0 - c.side)), c.road && DET.uDetN.value ? 3 : 0); // (traffic near the eye is the street squares' own: this one is far; the regional life's kit models cell by cell, as the street tiles')
    if (W?.camera && !o.flat) nearest(W.camera.position, W.lodTier);
    for (const [k, v] of tiles) {
      const f = fadeAt(v.born, v.died, tn);
      for (const m of v.mats) fadeMaterials(m, f * fadeAt(m.userData.at ?? -1, m.userData.end ?? null, tn)); // (at, end: grow)
      while (v.out.length && tn - v.out[0].at > FADE) { const q = v.out.shift(); q.g.removeFromParent(); letGo(q.g, st.keep); for (const m of q.mats) { m.dispose(); v.mats.splice(v.mats.indexOf(m), 1); } }
      v.g.visible = f > 0;
      if (v.died != null && tn - v.died > FADE) { root.remove(v.g); drop(v); v.mats.forEach((m) => m.dispose()); tiles.delete(k); }
    }
    const [sx, sy] = [(mx - frame.x) * M, (frame.y - my) * M];
    sea.position.set(sx, -base - 0.6, -sy); seaHole.value = half;
    if (how === "walk" && o.cover !== false && !coverP && !dead) coverP = import("./cover.js").then((Cm) => { if (!dead) { cover = Cm.createCover(W, api, { half: () => half, kick: () => o.kick?.() }); cover.setStage(stageNow); cover.update(...F.toL((mx - frame.x) * M, (frame.y - my) * M)); } }).catch((e) => console.warn("game: cover", e));
    if (cover) { if (how === "walk") cover.update(...F.toL((mx - frame.x) * M, (frame.y - my) * M)); cover.root.visible = how === "walk"; }
    const dt = Math.min(0.1, tn - (lastTn ?? tn)); lastTn = tn; GROUND.uTime.value = tn % 600; // (ground.js: the water's ripples)
    air(mx, my, how, dt);
    if (LD) { for (const v of tiles.values()) if (v.movers.length && v.died == null && v.g.visible) LD.move(v, dt); LD.sea(mx, my, tn, how); }
    stats.tiles = tiles.size;
    if (tn - siteT > 0.5) { siteT = tn; sitesTick(mx, my, tn); }
    for (const s of S) {
      if (!s.obj) continue;
      const f = fadeAt(s.born, s.died, tn);
      fadeMaterials(s.obj.material, f);
      s.obj.visible = f > 0; if (s.stand) { fadeBlock(s.stand, 1 - f); if (f >= 1) unstand(s); }
      if (s.died != null && tn - s.died > FADE) { dropMesh(s.obj); s.obj = null; s.died = null; s.z = 0; }
    }
  }
  // real3: the country's air. Out on the country layer (past the scene square, walking) the haze thins and the view
  // reaches the far ranges (the z7/z5 rings: mountain silhouettes); back in a city, the city's haze. Eased, no pop.
  // AIR = [fog near, fog far] m; the camera's far plane follows the fog's far.
  const AIR = [600, 20000], FAST = [350, 8000]; // (the ranges 10–20 km off read as blue-grey silhouettes, RINGS.desk.far 20 km)
  let air0 = null, airW = null, townT = 0;
  /** How much of the land within 400 m is built up (0 … 1): a city's night is lighter than the country's (systems/sky.js). */
  function town(mx, my, dt) {
    if ((townT -= dt) > 0) return;
    townT = 2;
    let n = 0, all = 0;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const c = classAt(mx + i, my + j); if (c != null) { all++; if (c === 7 || c === 8) n++; } }
    if (all) W.relight?.(Math.min(1, (1.4 * n) / all));
  }
  function air(mx, my, how, dt) {
    const sc = W?.scene, cam = W?.camera;
    if (!sc?.fog || !cam) return;
    town(mx, my, dt);
    if (airW !== W) { airW = W; air0 = { near: sc.fog.near, far: sc.fog.far, cfar: cam.far }; }
    const [x, y] = F.toL((mx - frame.x) * M, (frame.y - my) * M), out = Math.max(Math.abs(x), Math.abs(y)) > half + 300;
    const baseTarget = how === "air" ? AIR : how === "fast" ? (out ? AIR : FAST) : out ? AIR : (sc.userData.haze || [air0.near, air0.far]);
    let [n1, f1] = sc.userData.fogTarget || baseTarget;
    if (!sc.userData.fogTarget) {
      const gy = W.ground ? W.ground(cam.position.x, -cam.position.z) : 0;
      const camY = Math.max(0, cam.position.y - gy);
      if (camY > 25) {
        const u = Math.max(0, Math.min(1, (camY - 25) / 135)), alt = u * u * (3 - 2 * u);
        const fAlt = Math.min(AIR[1], Math.max(f1, 6000 + camY * 40)), nAlt = Math.max(n1, Math.min(AIR[0], 150 + camY * 2.5));
        n1 += (nAlt - n1) * alt; f1 += (fAlt - f1) * alt;
      }
    }
    const k = Math.min(1, dt * 0.8); // (back in the city: the hour's haze, systems/sky.js, not the one the scene was entered with)
    if (Math.abs(sc.fog.far - f1) >= 1 || Math.abs(sc.fog.near - n1) >= 1) {
      sc.fog.near += (n1 - sc.fog.near) * k; sc.fog.far += (f1 - sc.fog.far) * k;
    }
    const cf = Math.max(air0.cfar, sc.fog.far + 150);
    if (Math.abs(cam.far - cf) > 20 || cam.far < sc.fog.far + 149) { cam.far = cf; cam.updateProjectionMatrix(); }
  }
  let lastTn = null, gdoc = null, gtex = null, cover = null, coverP = null, stageNow = null;
  /** The vehmix region at map units (mx, my) (ground.js: the soils'; cover.js: the northern terraces). */
  const regionAt = (mx, my) => (gdoc ? regionOfG(gdoc, mx, my) : null);
  /** Ground (m, less base) and the tile level it came from at frame metres: the diorama's own ground near its square
   * (the layer is pushed under it there), else the finest built tile; null = none yet. */
  function groundAt(X, Y) {
    if (o.flat) return [0, 9];
    if (half && W) { const [x, y] = F.toL(X, Y); if (Math.abs(x) < half + 560 && Math.abs(y) < half + 560) return [(W.groundAll ?? W.ground)(x, y), 9]; } // (not as the player stands: a tile laid while he was under a bridge took the bed for the deck, and its own lay 3.4 m too high)
    let z = 0, fine = false;
    for (const v of tiles.values()) if (v.died == null && v.z > z) { const lx = X - v.ox, ly = v.oy - Y, S2 = v.side * M; if (lx >= 0 && ly >= 0 && lx < S2 && ly < S2) { z = v.z; fine = v.fine; } }
    const h = z ? heightM(X, Y) : null;
    return h == null ? null : [h, z === 9 && !fine ? 8 : z]; // (coarse heights that the finer ones will replace: not yet a ground to build a street on)
  }
  function unstand(s) { if (s.stand) { dropMesh(s.stand); s.stand = null; } }
  /** Place, refine or drop the landmark sites around (mx, my). */
  function sitesTick(mx, my, tn) {
    const R = SITE_RANGE;
    let n = 0;
    for (const s of S) {
      const d = Math.hypot(s.r.map[0] - mx, s.r.map[1] - my);
      if (d > R) { if (!s.obj && d > R * 1.2) unstand(s); if (s.obj && s.died == null && d > R * 1.2) s.died = tn; continue; }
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
      if (!obj) { // the model's pack is still loading: a plain block at its place meanwhile, on the finest ground so far
        const row = s.asset && !(s.stand?.z >= z) && standIn(s.r, s.info); if (row) { unstand(s); s.stand = shapeMesh([row], rel, undefined, { alphaHash: true }); if (s.stand) { s.stand.z = z; s.stand.position.set(X, g, -Y); s.stand.name = `${s.r.id} block`; root.add(s.stand); } }
        continue;
      }
      obj.position.set(X, g, -Y); obj.name = s.r.id;
      root.add(track(obj));
      Object.assign(s, { obj, z, born: tn, died: null });
    }
    stats.sites = n;
  }
  /** Ground height (m, less base) at scene metres (x east, y north) from the finest built tile there; null = none. */
  function heightAt(x, y) { const h = heightRaw(x, y); return h == null || !cover?.dz ? h : h + cover.dz(x, y); } // (real3: + the terraces' steps near the player, cover.js)
  /** The tiles' ground alone (no terrace steps). */
  function heightRaw(x, y) { if (o.flat) return 0; const f = F, X = f.a * x + f.b * y + f.tx, Y = f.c * x + f.d * y + f.ty, h = heightM(X, Y); return h == null ? h : Math.min(h, cutAt(X, Y)); } // (F.toM inlined: cover.js asks it per plant)
  /** real3: the ground paint of map point (mx, my): {W (ground.js classWeights of its region), water (class ids), color(c) → [r, g, b]}; null before ground.json. */
  /** The classes' colours at a map point: in the role-play the region's own this month (ground.js landPalette), on the 2.5D map (cover: false) the 2D map's. */
  const pals = new Map();
  function palOf(reg) {
    if (o.cover === false || !gdoc || !palette) return palette;
    const mo = new Date(Date.now() + 25.2e6).getUTCMonth() + 1, k = `${reg}|${mo}|${colors[2]}|${stageNow}`;
    if (!pals.has(k)) pals.set(k, { ...palette, ...landPalette(gdoc.doc, reg, mo), ...colors, ...(stageNow === "plant" && { 2: "#828b60" }) }); // (young rice in muddy water: the map's mint lay on the ground as pale plates)
    return pals.get(k);
  }
  /** The regions at a tile's corners (NW, NE, SW, SE), which its neighbours share: the colours and the soil go from one to the other in between (country.js cornered). */
  const cornersAt = (x0, y0, s) => [0, 1, 2, 3].map((q) => regionAt(x0 + (q & 1) * s, y0 + (q >> 1) * s));
  function groundAt2(mx, my) {
    if (!gdoc || !palette) return null; const s = K.side(9), x = Math.floor(mx / s), y = Math.floor(my / s), regs = cornersAt(x * s, y * s, s), u = mx / s - x, v = my / s - y, w = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v], Ws = regs.map((r) => weightsOf(gdoc, r || undefined)), P = regs.map(palOf), mix = (of) => w.reduce((a, k, q) => a + k * of(q), 0);
    const W = regs.every((r) => r === regs[0]) ? Ws[0] : Object.assign(Ws[0].map((_, i) => mix((q) => Ws[q][i])), { canopy: Ws[0].canopy.map((_, i) => mix((q) => Ws[q].canopy[i])), rows: Ws[w.indexOf(Math.max(...w))].rows });
    return { W, water: gdoc.doc.water_classes, color: (c) => (W === Ws[0] ? P[0][c] || "#b0a98f" : `#${[1, 3, 5].map((i) => Math.round(mix((q) => parseInt((P[q][c] || "#b0a98f").slice(i, i + 2), 16))).toString(16).padStart(2, "0")).join("")}`) };
  }
  /** The same at map metres (the layer's own frame). */
  function heightM(X, Y) {
    let best = null, bz = -1;
    for (const v of tiles.values()) {
      if (v.died != null || v.z <= bz) continue;
      const lx = X - v.ox, ly = Y - v.oy, st = v.side * M / v.G, fi = lx / st, fj = -ly / st;
      if (!(fi >= 0 && fj >= 0 && fi < v.G && fj < v.G)) continue;
      const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, w = fj - j, P = v.pos, G1 = v.G + 1, k = j * G1 + i, H = v.own && rimCell(P, v.own, k, G1) ? v.own : null, h = (a, c) => (H ? H[k + c * G1 + a] : P[3 * (k + c * G1 + a) + 1]);
      best = (u + w <= 1 ? h(0, 0) + u * (h(1, 0) - h(0, 0)) + w * (h(0, 1) - h(0, 0)) : h(1, 1) + (1 - u) * (h(0, 1) - h(1, 1)) + (1 - w) * (h(1, 0) - h(1, 1))) - base;
      bz = v.z;
      if (v.rocks) for (const { b, S } of v.rocks) if (lx > b[0] - 14 && lx < b[2] + 14 && -ly > b[1] - 14 && -ly < b[3] + 14) best = Math.max(best, SH.stoneTop(S, lx, -ly) - base); // (on a rock in the sea)
    }
    return best == null ? null : Math.max(best, -base);
  }
  /** How deep the ponds painted on the ground are at scene metres (x, y) (ground.js pondAt), m; 0: none. */
  function pondAt(x, y) {
    if (half && Math.abs(x) < half && Math.abs(y) < half) return 0; // (the scene's own ground)
    const f = F, X = f.a * x + f.b * y + f.tx, Y = f.c * x + f.d * y + f.ty;
    for (const v of tiles.values()) {
      if (v.died != null || !v.pd) continue;
      const st = (v.side * M) / v.G, fi = (X - v.ox) / st, fj = (v.oy - Y) / st; if (!(fi >= 0 && fj >= 0 && fi < v.G && fj < v.G)) continue;
      const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, w = fj - j, h = (a, c) => v.pd[2 * ((j + c) * (v.G + 1) + i + a)];
      const d = pondIn(x, -y, (u + w <= 1 ? h(0, 0) + u * (h(1, 0) - h(0, 0)) + w * (h(0, 1) - h(0, 0)) : h(1, 1) + (1 - u) * (h(0, 1) - h(1, 1)) + (1 - w) * (h(1, 0) - h(1, 1))) / 255); return d && !detail?.dry(x, y) ? d : 0;
    }
    return 0;
  }
  /** Year of foreign occupation (tile JSON occupied_since: Hoàng Sa, game_country.py) at map units mx, my; null = none. */
  function occupiedAt(mx, my) {
    for (const v of tiles.values()) if (v.died == null && v.occ && mx >= v.x0 && mx < v.x0 + v.side && my >= v.y0 && my < v.y0 + v.side) return v.occ;
    return null;
  }
  /** Land class (country.json classes: 0 sea, 1 water, 2 rice …) at map units mx, my from the finest tile there; null = none. */
  function classAt(mx, my) {
    const b = bankAt(mx, my); if (b != null && b < 0.5) return 1; // (in the lake as it is drawn: by the cells of 100 m a meadow grew in the water)
    let best = null, bz = -1;
    for (const v of tiles.values()) {
      if (v.died != null || v.z <= bz || !v.cG || !(mx >= v.x0 && mx < v.x0 + v.side && my >= v.y0 && my < v.y0 + v.side)) continue;
      const i = Math.min(v.cG - 1, Math.floor(((mx - v.x0) / v.side) * v.cG)), j = Math.min(v.cG - 1, Math.floor(((my - v.y0) / v.side) * v.cG));
      best = v.cls[j * v.cG + i]; bz = v.z;
    }
    return best;
  }
  /** Street square x, y (z12): → (u, v: m from its middle, east and north) → is it the sea, by the country's own shore line and as its ground draws it (what stands 0.8 m out of it is a rock or a bluff's foot); null: none near, or a river's (any: that counts too). null: no sea there. */
  async function shoreOfSquare(x, y, side) {
    const t = await K.getTile(9, x >> 3, y >> 3).catch(() => null); if (!t?.cls) return null; await SH.load(t); if (!t.shore) return null;
    const [h, G] = K.hgrid(t), P = G + 1;
    return (u, v, any = false) => { const fx = ((x & 7) + 0.5 + u / side) / 8, fy = ((y & 7) + 0.5 - v / side) / 8, s = SH.shoreAt(t.shore, fx, fy); if (s.river) return any || null; if (s.d > 64) return null; if (s.d > 0) return false;
      if (s.d > -SH.CLIFF) return true; const i = Math.min(G - 1, Math.max(0, Math.floor(fx * G))), j = Math.min(G - 1, Math.max(0, Math.floor(fy * G))), a = fx * G - i, b = fy * G - j, k = j * P + i; return ((h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + P] * (1 - a) + h[k + P + 1] * a) * b) < 8; };
  }
  /** The shore of the sea at map units mx, my (shore.js shoreAt: d m from its line, < 0 in the sea; sand; up m over the sea, if asked), from the near tile there; null: none within 127 m, or not known. */
  function seaAt(mx, my, up = false) {
    for (const v of tiles.values()) if (v.died == null && v.shore && mx >= v.x0 && mx < v.x0 + v.side && my >= v.y0 && my < v.y0 + v.side) { const s = SH.shoreAt(v.shore, (mx - v.x0) / v.side, (my - v.y0) / v.side); if (up) s.up = (heightM((mx - frame.x) * M, (frame.y - my) * M) ?? -base) + base; return s.river ? null : s; }
    return null;
  }
  /** When the finest tile at map units mx, my was built (cover.js: what grows there is asked anew). */
  function bornAt(mx, my) { let b = null, z = -1; for (const v of tiles.values()) if (v.died == null && v.z > z && mx >= v.x0 && mx < v.x0 + v.side && my >= v.y0 && my < v.y0 + v.side) { z = v.z; b = v.born; } return b; }
  /** The bank of a lake or a wide river at map units mx, my (shore.js bankAt: m, < 0 in the water); null: none near. */
  function bankAt(mx, my) {
    for (const v of tiles.values()) if (v.died == null && v.bank && mx >= v.x0 && mx < v.x0 + v.side && my >= v.y0 && my < v.y0 + v.side) return SH.bankAt(v.bank, (mx - v.x0) / v.side, (my - v.y0) / v.side);
    return null;
  }
  /** A new frame (the scene changed): every tile moves by the difference; nothing is rebuilt. */
  function setFrame(f, b2 = base, h2 = half, C2 = null) {
    epoch++;
    cInflightKeys.clear();
    detail?.clearFrame?.();
    const e0 = half ? half + 560 : 0;
    for (const v of tiles.values()) { // tiles cut around the old square are built again without the cut
      const S = v.side * M;
      if (e0 && v.ox < e0 && v.ox + S > -e0 && v.oy > -e0 && v.oy - S < e0) { v.stale = true; v.retire = true; }
    }
    frame = f; base = b2; half = h2; built = builtTo(C2); F = frameOf(C2 || { map: f }); ends = edgeEnds(C2); placeRoot();
    for (const v of tiles.values()) { [v.ox, v.oy] = offset(v.x0, v.y0); v.g.position.set(v.ox, -base, -v.oy); }
    for (const s of S) unstand(s); for (const s of S) if (s.obj) { dropMesh(s.obj); s.obj = null; s.died = null; s.z = 0; } // (placed again on the new ground)
    last = null;
  }
  const drop = (v) => { v.cells?.forEach((c) => c.behind?.drop()); letGo(v.g, st.keep); }; // (behind.js holds a cell, and through it this world, until it is told)
  function dispose() {
    dead = true; epoch++; queue.length = 0; cInflightKeys.clear();
    cPending.clear();
    if (cWorker) { cWorker.terminate?.(); cWorker = null; }
    for (const v of tiles.values()) drop(v);
    for (const s of S) { unstand(s); if (s.obj) dropMesh(s.obj); }
    S = [];
    detail?.dispose(); cover?.dispose();
    root.traverse((n) => {
      if (!n.isMesh) return;
      n.geometry.dispose();
      for (const m of Array.isArray(n.material) ? n.material : [n.material]) m?.dispose?.();
    });
    for (const v of tiles.values()) v.mats.forEach((m) => m.dispose());
    for (const sys of registered("tile")) sys.dispose?.(st);
    LD?.dispose();
    root.removeFromParent(); tiles.clear();
  }
  /** Move into another world's scene (a new scene was built with the same renderer). */
  function attach(w) { if (!w) detail?.clearStreetTex?.(); W = w; airW = null; w?.scene.add(root); // (airW: air()'s last world, let go with it)
    if (cover) { cover.root.removeFromParent(); w?.scene.add(cover.root); cover.reset(w); } farHooks(); } // (null: let the released scene go, mode.release; the cover leaves it too, or the old world's dispose frees its instance buffers while the cover keeps them)
  /** Class colours over the manifest's ({2: "#e7b532"}: the paddies at harvest); tiles built from now on use them. */
  function setColors(c) { colors = { ...c }; if (palette) palette = { ...palette, ...colors }; }
  const setStage = (st) => { stageNow = st; groundStage(st); cover?.setStage(st); };
  /** Inside the scene square (desktop, owner 2026-12-06): a park's lawn height at scene metres (x, y), off its paths,
   *  buildings and the things standing on it, else null (cover.js: grass blades in the city's parks). */
  const inPark = (x, y) => { const h = W?.park?.(x, y) ?? -Infinity; return h > -Infinity && (W.space?.clear?.(x, y) ?? 9) > 1 && !W.block.hit(x, y, 0.8) && !W.space?.occ?.hit(x, y, 0.4) ? h : null; };
  /** Do the ground and, where there are any, the streets and houses within r map units of map point (x, y) stand? */
  const stands = (x, y, r) => [...tiles.values()].some((e) => e.z === 9 && e.died == null && x >= e.x0 && x < e.x0 + e.side && y >= e.y0 && y < e.y0 + e.side) && (!detail || detail.whole(x - r, y - r, x + r, y + r));
  const api = { ashore, clsAt, stands, inPark, setStage, update, heightAt, heightRaw, pondAt, bankAt, bornAt, cutBy: (x, y) => cutBy(...F.toM(x, y)), groundPaint: groundAt2, occupiedAt, classAt, seaAt, setFrame, attach, setColors, dispose, stats, attribution, root, get detail() { return detail; }, get frame() { return frame; }, get F() { return F; }, get built() { return built; }, regionAt, get cover() { return cover; } };
  return api;
}
