// C14 street detail in 3D (a lazy chunk: stream.js loads it when the player nears the scene square's edge): the street
// tiles around the player outside the square, planned off the main thread (worker.js: tiles.js planTile) and drawn in
// idle slices of ≤ SLICE_MS with the scenes' own shapes and rules (geom.js buildings with the look's facade and roof
// rules, world.js's street ribbons, the things of the tile as their catalog archetypes' stand-ins: OSM trees, lamps, poles,
// wires, stops, shop signs … and the illustrative fill (tiles.js plan things)), faded in over FADE like the country layer's tiles;
// each near tile's own shared sim (core/simclient.js on its core road graph: the same agents for the same tile and time
// on every screen), its buildings in the player's collision and its roads in the driving graph. Once a tile is in, the
// country layer's house boxes, trees and road strips step aside there (mask.js). Tiles live in the country layer's
// frame (map metres from the scene's map point) under its root, which turns them into the scene's frame (logic.js
// frameOf); the player's coordinates (hit, nearRoad, agents) are scene metres. Ranges are map units (×200 m).
import {
  BufferAttribute, BufferGeometry, CylinderGeometry, Group, IcosahedronGeometry, InstancedMesh, Mesh, MeshLambertMaterial, MeshStandardMaterial, Color, DoubleSide, BoxGeometry, ConeGeometry,
  LineSegments,
} from "../../../vendor/three/three.module.js";
import { geo, freeGeoScratch, ROAD, WALK, KERB, WATER, cachedFacade, holed, seeThrough, merge, M, tmpM, tmpQ, tmpS, tmpP, UP, wireMat } from "../world/materials.js";
import { buildings as geomBuildings, ribbons, markings, zebraBands, polygons, MAT, roadIndex } from "../geom.js";
import { pathOf, along, lookTags, blocker } from "../logic.js";
import * as D from "./tiles.js";
import { DET, MAXR, setMaskFrame } from "./mask.js";
import { dress, kitPatch, relevel, dropPainted, rmBind, RMU, LODU, BATCHU } from "../assets.js";
import { track } from "../look/shade.js";
import { SURF, surfaced } from "../lmdraw.js";
import { occupancy, SIG_R } from "../world/place.js";
import { headState, zebraHead } from "../world/heads.js";
import { signSpots } from "../world/spots.js";
import { ensureMapillaryForTile, loadMapillarySigns, mapillaryTileSpots } from "../world/mapillary.js";
import { thingRadius } from "../../../core/rules/contact.js";
import { detailWorker } from "./spawn.js";
import { buildBuildings } from "./worker.js";
import { decodeRoads, DRIVEN } from "../../../core/roads.js";
import { buildGraph } from "../../../core/graph.js";
import { polyGrid, segGrid, surfaceOf, rowEdges, PAVE, SIDEWALK } from "../../../core/space.js";
import { createSharedSim } from "../../../core/simclient.js";
import { free, hashStr } from "../../../core/util.js";
import { densify } from "../landmarks.js";
import { detectOsmBridges, bridgeStructures, BRIDGE_SIDEWALK } from "../world/bridges.js";

/** Draw / simulate ranges (map units): tiles within `r` are drawn (dropped past 1.3 × r), sims within `sim`. */
export const RANGE = { r: 6, sim: 2.5 };
export const LIFT = 0.35; // m: the street layer over the country terrain (its 100 m triangles under 10 m pieces)
export const LIFT_RAMP = 40; // m: none at the scene square's edge (the square's own fine ground on both sides, its streets at the same height: no step), full this far out
export const FADE = 0.7, SLICE_MS = 8, STEP_MS = 2; // (s; ms of main-thread work per idle slot, and per step within it)
function gone() { free(this.array); this.array = null; } // (an array once uploaded: core/util.js free)
const SMALL_R = 1.2; // map units (240 m): benches, bins, hydrants, signs, shop signs … are drawn only this near
const ROWS_PER_SLICE = 100; // buildings in the first geom.js call (a step; then ~STEP_MS of rows)

/**
 * createDetail({root (the country layer's Group), ground(X, Y) → [height m less base, level] | null (stream.js
 * groundAt, map metres), clsAt(mx, my) → Promise<land-use class | null>, frame() → {x, y} map units, frameF() → the
 * scene's frameOf, half() → the scene square's half (m), ends() → its road ends on the edge [[x, y, cls]], look() →
 * the world's facade materials or null}) → {update(mx, my, how), hit(x, y, r), nearRoad(x, y, d), agents(px, py, t,
 * budget, obstacles, out, r), dispose(), stats, count}.
 */
export function createDetail(o) {
  const R = RANGE, root = new Group();
  root.name = "street detail"; o.root.add(root);
  let manP = null, dead = false, busy = false, last = null, frameKey = "", pumping = false, mlyLayer = null;
  const tiles = new Map(); // "x/y" → {key, x, y, ox, oy, H, d, plan, g, fa, gen, born, died, shown, sim, drive, grid}
  const stats = { tiles: 0, buildings: 0, km: 0, builds: 0, buildMs: 0, sliceMax: 0, stepMax: 0, step: null, sims: 0, agents: 0, stitched: 0, stitchMax: 0, worker: false, mapillary: 0, steps: {} };
  loadMapillarySigns().then((layer) => {
    if (dead || !layer || (!layer.features.length && !layer.shards?.length)) return;
    mlyLayer = layer;
    for (const e of tiles.values()) {
      if (e.plan?.signs) { e.plan.signs = null; if (e.L) delete e.L.signs; }
    }
  }).catch(() => {});
  // shared textures and one shared static material set across all street tiles (no fragment discard so SwiftShader keeps Early-Z)
  const px = o.lodTier?.() === "clean" ? 64 : 128;
  const kinds = [["shop", 11], ["plain", 12], ["house", 13], ["apt", 14], ["glass", 15]].map(([k, s]) => cachedFacade(o.renderer, k, px, s));
  let pbrIdx = 0, rulesCache = null;
  D.loadRules().then((r) => { rulesCache = r; }).catch(() => {});
  const tileFade = (m) => m;
  let lastTex = null;
  const mats = (() => {
    const fac = [];
    const prep = (m, fn) => { m.userData.look = false; holed(m); fn?.(m); return tileFade(m); };
    [MAT.SHOP, MAT.PLAIN, MAT.HOUSE, MAT.APT, MAT.GLASS].forEach((k, i) => {
      fac[k] = prep(k === MAT.GLASS
        ? new MeshStandardMaterial({ vertexColors: true, map: kinds[i].map, emissiveMap: kinds[i].lit, emissive: new Color("#ffffff"), emissiveIntensity: 0, roughness: 0.22, metalness: 0.45, envMap: null, envMapIntensity: 0.9, roughnessMap: null })
        : new MeshLambertMaterial({ vertexColors: true, map: kinds[i].map, emissiveMap: kinds[i].lit, emissive: new Color("#ffffff"), emissiveIntensity: 0 }),
      k !== MAT.GLASS ? (m) => surfaced(m, SURF.plaster, "wall") : null);
    });
    fac[MAT.ROOF] = prep(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), (m) => surfaced(m, SURF.plaster)); // (the scene's surfaces: houses.js, systems/ground.js)
    fac[MAT.PITCH] = prep(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), (m) => surfaced(m, SURF.rooftile, "roof"));
    fac[MAT.DETAIL] = fac[MAT.ROOF];
    for (const [k, p] of [[MAT.SHOP, 0.82], [MAT.PLAIN, 0.9], [MAT.HOUSE, 0.86], [MAT.APT, 0.8], [MAT.ROOF, 0.93], [MAT.PITCH, 0.72]]) fac[k].userData.pbr = { roughness: p };
    const flat = (u, f = -1) => { const m = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: u }); m.userData.look = false; return m; };
    const layer = { water: tileFade(flat(2, 0)), walk: tileFade(surfaced(flat(-2), SURF.paving)), kerb: tileFade(surfaced(flat(-3), SURF.slab)), road: tileFade(surfaced(flat(-4), SURF.asphalt)), mark: tileFade(flat(-6)) };
    const thing = tileFade(seeThrough(new MeshLambertMaterial({ vertexColors: true })));
    const bridgeMat = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
    bridgeMat.userData.look = false; bridgeMat.userData.pbr = { roughness: 0.86 };
    const bridge = tileFade(surfaced(bridgeMat, SURF.slab));
    const wire = tileFade(wireMat({ vertexColors: true })), fence = tileFade(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
    const kit = rmBind(new MeshLambertMaterial({ vertexColors: true })); kit.onBeforeCompile = kitPatch; kit.customProgramCacheKey = () => "kit"; kit.userData.gm = { ...kit.userData.gm, kit: {}, rm: RMU, lod: LODU, batch: BATCHU }; tileFade(kit);
    const kitTree = seeThrough(kit);
    const all = [...new Set(fac.filter(Boolean)), ...Object.values(layer), thing, bridge, wire, fence, kit, kitTree];
    for (const m of all) { delete m.userData.look; track(m); }
    return { fac, layer, thing, bridge, wire, fence, kit, kitTree, all };
  })();
  const clearStreetTex = () => {
    lastTex = null;
    for (const k of ["walk", "road"]) {
      const m = mats.layer[k];
      if (m.map || m.normalMap) { m.map = null; m.normalMap = null; m.needsUpdate = true; }
    }
  };
  const syncGlass = () => {
    const lookMats = o.look?.(), wl = lookMats?.[MAT.SHOP]?.emissiveIntensity;
    if (wl != null) for (const k2 of [MAT.SHOP, MAT.PLAIN, MAT.HOUSE, MAT.APT, MAT.GLASS]) mats.fac[k2].emissiveIntensity = wl;
    const gm = lookMats?.[MAT.GLASS], mg = mats.fac[MAT.GLASS];
    if (gm) {
      const nextEnv = gm.envMap || null, nextRough = gm.roughnessMap || null;
      if (mg.envMap !== nextEnv || mg.roughnessMap !== nextRough) { mg.envMap = nextEnv; mg.roughnessMap = nextRough; mg.needsUpdate = true; }
      mg.envMapIntensity = gm.envMapIntensity;
    } else if (mg.envMap) {
      mg.envMap = null; mg.needsUpdate = true;
    }
    const pm = lookMats?.[MAT.PITCH], mp = mats.fac[MAT.PITCH];
    if (pm && mp) {
      const nextMap = pm.map || null;
      if (mp.map !== nextMap) { mp.map = nextMap; mp.needsUpdate = true; }
    }
  };
  // the things' stand-in shapes (SHAPES below: the scenes' tree shapes, poles and lamps, and the rest of osm_map.json stand_in)
  const things = SHAPES();
  const M_ = D.M_PER_UNIT, F = () => o.frameF(), now = () => performance.now() / 1000;
  const centre = (x, y, H) => { const s = (H * 2) / M_, f = o.frame(); return [((x + 0.5) * s - f.x) * M_, (f.y - (y + 0.5) * s) * M_]; };

  /** The scene square seen from tile e (tiles.js holeOf's input) or null (not near): tile metres → scene metres. */
  function holeMsg(ox, oy, H) {
    const h = o.half(); if (!h) return null;
    const f = F(), [e0, f0] = f.toL(ox, oy), [ax, ay] = f.toL(ox + 1, oy), [bx, by] = f.toL(ox, oy + 1);
    const m = [ax - e0, bx - e0, ay - f0, by - f0, e0, f0], r = H * Math.SQRT2 + 1;
    if (Math.abs(e0) - r > h || Math.abs(f0) - r > h) return null;
    return { h, m, ends: o.ends().filter(([x, y]) => Math.abs(x - e0) < H * 1.5 + 10 && Math.abs(y - f0) < H * 1.5 + 10) };
  }
  const inside = (ox, oy, H) => { const h = o.half(); if (!h) return false; const f = F(); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, b]) => { const [x, y] = f.toL(ox + a * H, oy + b * H); return Math.abs(x) <= h && Math.abs(y) <= h; }); };

  // --- planning & building geometry: the worker (or this thread when there is none) ------------------------------
  let W, seq = 0;
  const pending = new Map();
  function worker() {
    if (W === undefined) {
      W = typeof Worker !== "undefined" ? detailWorker() : null;
      if (W) {
        W.onmessage = (ev) => { const r = pending.get(ev.data.id); pending.delete(ev.data.id); r?.(ev.data); };
        W.onerror = () => { W.terminate?.(); W = null; for (const r of pending.values()) r({ error: "worker" }); pending.clear(); };
        W.postMessage({ type: "config", base: document.baseURI, search: location.search, host: location.hostname });
        stats.worker = true;
      }
    }
    return W;
  }
  function requestPlan(msg) {
    const w = worker();
    if (!w) return D.planTile(msg).then((plan) => ({ plan }), (e) => ({ error: String(e) }));
    return new Promise((res) => { const id = ++seq; pending.set(id, res); w.postMessage({ ...msg, id }); });
  }
  function requestBuildings(msg, xfer = []) {
    const w = worker();
    if (!w) return Promise.resolve({ geom: buildBuildings(msg) });
    return new Promise((res) => { const id = ++seq; pending.set(id, res); w.postMessage({ ...msg, type: "buildings", id }, xfer); });
  }
  async function plan(e) {
    const H = e.H, s = (H * 2) / M_, cx = (e.x + 0.5) * s, cy = (e.y + 0.5) * s, N = (2 * H) / 100, cls = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) cls.push(await o.clsAt(cx + (-H + i * 100 + 50) / M_, cy - (H - j * 100 - 50) / M_));
    if (dead || tiles.get(e.key) !== e) return;
    const r = await requestPlan({ x: e.x, y: e.y, hole: holeMsg(e.ox, e.oy, H), cls });
    if (dead || tiles.get(e.key) !== e) return;
    if (r.error) { console.warn("game: street tile", e.key, r.error); e.none = true; return; }
    if (!r.plan) { e.none = true; return; }
    e.plan = D.unpackPlan(r.plan);
    stats.stitched += e.plan.stitch.n; stats.stitchMax = Math.max(stats.stitchMax, e.plan.stitch.max);
    pump();
  }

  // --- drawing, in slices ----------------------------------------------------------------------------------------
  function* steps(e) {
    const p = e.plan, H = e.H, ox = e.ox, oy = e.oy, f = F(), hb = o.half() ? o.half() + 560 : 0;
    // the ground (world-relative metres): the country layer's 100 m grid vertices under the tile, interpolated on its
    // triangles as stream.js heightAt does (z12 tiles align with the z9 grid); the diorama's own ground by its square
    const N = (2 * H) / 100, P1 = N + 1, hv = new Float64Array(P1 * P1);
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) hv[j * P1 + i] = o.ground(ox - H + i * 100, oy + H - j * 100)?.[0] ?? 0;
    const gr = (x, y) => {
      if (hb) { const [lx, ly] = f.toL(x + ox, y + oy); if (Math.abs(lx) < hb && Math.abs(ly) < hb) return o.ground(x + ox, y + oy)?.[0] ?? 0; }
      const fi = Math.min(Math.max((x + H) / 100, 0), N - 1e-9), fj = Math.min(Math.max((H - y) / 100, 0), N - 1e-9), i = Math.floor(fi), j = Math.floor(fj), u = fi - i, w = fj - j, k = j * P1 + i;
      return u + w <= 1 ? hv[k] + u * (hv[k + 1] - hv[k]) + w * (hv[k + P1] - hv[k]) : hv[k + P1 + 1] + (1 - u) * (hv[k + P1] - hv[k + P1 + 1]) + (1 - w) * (hv[k + 1] - hv[k + P1 + 1]);
    };
    const hl = o.half(), ramp = !hl ? () => LIFT : (x, y) => { const [lx, ly] = f.toL(x + ox, y + oy); return LIFT * Math.max(0, Math.min(1, (Math.max(Math.abs(lx), Math.abs(ly)) - hl) / LIFT_RAMP)); };
    const baseLift = (x, y) => gr(x, y) + ramp(x, y), g = new Group();
    let bridgeLift = null, tileBridges = null, br = null;
    if (p.core?.ways?.some((w) => (w[2] & 8) !== 0)) {
      try {
        const tileCore = decodeRoads(p.core);
        const tileEdges = rowEdges(p.roads, tileCore.edges);
        e.wet ??= [polyGrid(p.water || []), segGrid((p.rivers || []).filter((r) => r[0] > 0), (r) => Math.min(r[0], 400) / 2)];
        const tileLand = p.land?.length ? polyGrid(p.land) : null;
        const tileSp = { wet: (x, y) => (e.wet[0].inside(x, y) >= 0 && !(tileLand && tileLand.inside(x, y) >= 0)) || e.wet[1].clear(x, y, 1) < 0 };
        br = detectOsmBridges({ roads: p.roads, edges: tileEdges, coreRoads: tileCore }, baseLift, null, tileSp);
        if (br.hasBridges) {
          bridgeLift = br.lift;
          tileBridges = br.bridges;
          p.roads = densify(p.roads, bridgeLift, 8, (r) => br.liftFor(r));
          e.rg = null; e.FR = null; e.surf = null;
        }
      } catch { /* older or malformed tile core */ }
    }
    const rgCache = new Map();
    const rowGround = (row) => {
      const rl = br?.hasBridges ? br.liftFor(row) : null;
      if (!rl) return baseLift;
      let fn = rgCache.get(rl);
      if (!fn) { fn = (x, y) => baseLift(x, y) + rl(x, y); rgCache.set(rl, fn); }
      return fn;
    };
    const lift = bridgeLift ? (x, y) => baseLift(x, y) + bridgeLift(x, y) : baseLift;
    g.visible = false;
    e.ramp = ramp;
    e.brLift = bridgeLift;
    g.position.set(ox, 0, -oy);
    e.g = g; e.fa = 0; e.lift = lift;
    const sf = (x, y) => (e.surf ??= surfaceOf(p.roads, baseLift, {
      width: D.widthOf,
      groundFor: rowGround,
      walkOf: (c, row) => (br?.isBridgeRow?.(row) ? BRIDGE_SIDEWALK(c) : SIDEWALK(c)),
      bridgeLift: br?.hasBridges ? (row) => br.liftFor(row) : null,
      off: (u, v) => -ramp(u, v),
    }))(x, y); // (poles, lamps and street trees stand on the sidewalk as drawn)
    yield "ground";
    // streets: sidewalk band, kerb, carriageway, markings (the scenes' widths and colours)
    // (o.roadK: the atlas's 2.5D world draws its streets wider than true, as the 2D map's roads; the role-play true)
    const K = o.roadK || 1, wOf = (row) => K * D.widthOf(row);
    const st = (c, row) => ({ ...(ROAD[Math.min(c, 5)] || ROAD[4]), ...(c === 6 ? { c: ROAD[4].c } : {}), w: wOf(row) });
    const add = (b, m) => { if (b.index.length) { const x = new Mesh(geo(b), m); x.receiveShadow = true; g.add(x); } else free(b.position, b.color, b.uv, b.index); };
    // the water: the tile's OSM water areas and its waterways at their real width (the country layer's 100 m cells and
    // river strokes step aside under the tile: mask.js)
    if (p.water?.length) add(polygons(p.water, WATER, 0.08, gr), mats.layer.water);
    const rv = (p.rivers || []).filter((r) => r[0] > 0);
    if (rv.length) add(ribbons(rv.map((r) => [Math.min(r[0], 400), ...r.slice(1)]), (w) => ({ w, c: WATER, lift: 0.07 }), gr), mats.layer.water);
    yield "water";
    if (tileBridges?.length) {
      const sb = bridgeStructures(tileBridges, baseLift, p.roads);
      if (sb.index.length) {
        const bm = new Mesh(geo(sb, false), mats.bridge);
        bm.castShadow = true;
        bm.receiveShadow = true;
        g.add(bm);
      } else {
        free(sb.position, sb.color, sb.index);
      }
      yield "bridges";
    }
    const brRowLift = (row) => br?.liftFor?.(row) || null;
    const isBrRow = (row) => !!br?.isBridgeRow?.(row);
    const RS = 400; // (road rows a slice)
    for (let i = 0; i < p.roads.length; i += RS) {
      const rs = p.roads.slice(i, i + RS);
      add(ribbons(rs, (c, row) => { const w = wOf(row); return c >= 5 ? null : { w: w + (isBrRow(row) ? BRIDGE_SIDEWALK(c) : SIDEWALK(c)), wBase: w, c: WALK, lift: PAVE.walk, ground: rowGround(row), bridgeLift: brRowLift(row) }; }, baseLift), mats.layer.walk); yield "walk";
      add(ribbons(rs, (c, row) => { const w = wOf(row); return c >= 5 ? null : { w: w + 0.7, wBase: w, c: KERB, lift: PAVE.kerb, sides: { w: w + SIDEWALK(c), lift: PAVE.walk, d: 0.5, c: "#b9b1a2" }, ground: rowGround(row), bridgeLift: brRowLift(row) }; }, baseLift), mats.layer.kerb); yield "kerb";
      add(ribbons(rs, (c, row) => { const s = st(c, row); return { ...s, wBase: s.w, lift: PAVE.road(c), ground: rowGround(row), bridgeLift: brRowLift(row) }; }, baseLift), mats.layer.road); yield "road";
    }
    yield "dashes";
    add(markings(p.roads, (row) => row.ln || [1, 1], baseLift, rowGround), mats.layer.mark); yield "marks";
    if (p.zebras?.length) {
      const gZebras = bridgeLift ? p.zebras.filter((z) => !(bridgeLift(z.x, z.y) > 0.4)) : p.zebras;
      if (gZebras.length) add(zebraBands(gZebras, baseLift), mats.layer.mark); // (tiles.js plan: mapped crossings, inferred at signals)
    }
    yield "zebras";
    // buildings: OSM footprints, then the ML ones the fit kept (heights: OSM, Microsoft, the GHSL cell, else the
    // style's guess), a slice of rows at a time, merged into one mesh
    let rows = p.buildings.concat(p.ms);
    const kh = o.kitHouses?.(); // (divworld: the region's houses in rural and peri-urban tiles, the same catalog choice as the country layer's)
    if (kh) {
      const hs = kh(rows, o.frame(), gr, p.half);
      rows = hs.rest;
      if (hs.mat) { hs.mat.dispose(); for (const q of hs.groups) { const im = new InstancedMesh(q.geo, mats.kit, q.list.length); q.list.forEach(([x, y, z, yaw, s], i) => im.setMatrixAt(i, tmpM.compose(tmpP.set(x, z, -y), tmpQ.setFromAxisAngle(UP, yaw), tmpS.setScalar(s)))); kitIm(e, im, q.geo); g.add(im); } }
      yield "houses";
    }
    // buildings: OSM footprints, then the ML ones the fit kept (heights: OSM, Microsoft, the GHSL cell, else the
    // style's guess), built off-thread in worker.js (with synchronous sliced main-thread fallback when Worker is absent)
    if (rows.length) {
      if (o.lodTier?.() !== "clean") while (pbrIdx < kinds.length) { kinds[pbrIdx++].map.userData.facadePbrInit?.(); yield "pbr"; }
      const w = worker();
      let useSync = !w;
      if (w) {
        const validRows = rows.filter((row) => ((row.length - 2) >> 1) >= 3);
        const msg = { rows: validRows, roads: p.roads, look: p.look, roofs: p.roofs }, xfer = [];
        const [e0, f0] = hb ? f.toL(ox, oy) : [0, 0], rBox = H * Math.SQRT2 + 1;
        if (hb && Math.abs(e0) - rBox < hb && Math.abs(f0) - rBox < hb) {
          const rg = new Float32Array(validRows.length);
          for (let ri = 0; ri < validRows.length; ri++) {
            const row = validRows[ri], m = (row.length - 2) >> 1;
            let cx = 0, cy = 0;
            for (let j = 2; j + 1 < row.length; j += 2) { cx += row[j]; cy += row[j + 1]; }
            rg[ri] = gr(cx / m, cy / m);
          }
          msg.rowGround = rg;
          xfer.push(rg.buffer);
        } else {
          msg.hv = hv; msg.H = H; msg.N = N;
        }
        e.bldgWait = true; e.bldgGeom = null; e.bldgErr = false;
        requestBuildings(msg, xfer).then((res) => {
          if (dead || tiles.get(e.key) !== e || e.died != null) {
            if (res?.geom) free(res.geom.position, res.geom.color, res.geom.normal, res.geom.uv, res.geom.index);
            return;
          }
          e.bldgWait = false;
          if (res?.error) { e.bldgErr = true; console.warn("game: street buildings", e.key, res.error); }
          else e.bldgGeom = res?.geom || null;
          pump();
        });
        yield "buildings_wait";
        if (e.bldgErr) { useSync = true; }
        else if (e.bldgGeom?.index?.length) {
          const b = e.bldgGeom; e.bldgGeom = null;
          const bg = geo(b, false);
          freeGeoScratch();
          for (const q of b.groups) bg.addGroup(q.start, q.count, q.mat);
          bg.computeBoundingSphere();
          syncGlass();
          const m = new Mesh(bg, mats.fac); m.castShadow = true; m.receiveShadow = true; g.add(m);
          yield "buildings";
        }
      }
      if (useSync) {
        const parts = [], bopt = { tags: lookTags(p.look), roadD: roadIndex(p.roads), detail: true, blocks: false, roofs: p.roofs };
        let step = ROWS_PER_SLICE;
        for (let i = 0; i < rows.length; i += step) {
          const t0 = performance.now(), n = step;
          const b = geomBuildings(rows.slice(i, i + n), gr, bopt), t = new BufferGeometry(); // (normals here, a slice each)
          t.setAttribute("position", new BufferAttribute(b.position, 3)); t.setIndex(new BufferAttribute(b.index, 1)); t.computeVertexNormals();
          b.normal = t.attributes.normal.array; parts.push(b);
          step = Math.max(20, Math.min(n * 2, Math.round((n * STEP_MS) / Math.max(0.1, performance.now() - t0)))); // (the next slice's rows: ~STEP_MS of work, dense old quarters take fewer)
          yield "buildings";
        }
        if (parts.length) {
          const mg = mergeParts(parts);
          let b; while (!(b = mg.next()).done) yield "merge";
          b = b.value;
          const bg = geo(b, false);
          freeGeoScratch();
          for (const q of b.groups) bg.addGroup(q.start, q.count, q.mat);
          bg.computeBoundingSphere();
          syncGlass();
          const m = new Mesh(bg, mats.fac); m.castShadow = true; m.receiveShadow = true; g.add(m);
          yield "merge";
        }
      }
    }
    const inst = (geo0, list, fn, into = g) => {
      if (!list.length) return;
      const im = new InstancedMesh(geo0, mats.thing, list.length);
      list.forEach((a, i) => { fn(a); im.setMatrixAt(i, tmpM); });
      im.computeBoundingSphere(); im.castShadow = true; into.add(im);
    };
    // every thing (measured, modelled, illustrative: tiles.js plan things) as its catalog archetype: trees through the
    // region's kit models (countrydraw.js streetTrees: a mapped species' own, else the country layer's rule), the rest
    // (and a tree whose model is not in yet) as the archetype's stand-in, one InstancedMesh per shape and tile; the small
    // props in their own group, drawn only within SMALL_R of the camera
    const { trees: TREE, small: SMALL } = rulesCache?.groups || D.standInGroups(rulesCache?.map);
    const treeAt = ([, x, y]) => tmpM.compose(tmpP.set(x, sf(x, y), -y), tmpQ.setFromAxisAngle(UP, x * 7.1 + y), tmpS.setScalar(0.85 + ((x * 13 + y * 7) % 1 + 1) % 1 * 0.3));
    let pts = p.things.pts;
    const kt = o.kitTrees?.();
    if (kt) {
      const tr = [], other = [];
      for (const t of pts) (TREE.has(t[0]) ? tr : other).push(t);
      const st = kt(tr.map((t) => [t[1], t[2], t[5], t]), o.frame());
      if (st.mat) { st.mat.dispose(); for (const q of st.groups) { const im = new InstancedMesh(q.geo, mats.kitTree, q.list.length); q.list.forEach(([x, y], i) => { treeAt([0, x, y]); im.setMatrixAt(i, tmpM); }); kitIm(e, im, q.geo); g.add(im); } }
      pts = other.concat(st.rest.map((r) => r[3]));
      yield "trees";
    }
    const kl = o.kitLife?.(); // (divworld: crops, forest stands, ponds, herds and farmers of the region on the tile's clear spots)
    if (kl && p.life?.length) {
      const sl = kl(p.life, o.frame());
      if (sl.mat) { sl.mat.dispose(); for (const q of sl.groups) { const im = new InstancedMesh(q.geo, mats.kit, q.list.length); q.list.forEach(([x, y, yaw, s], i) => im.setMatrixAt(i, tmpM.compose(tmpP.set(x, sf(x, y), -y), tmpQ.setFromAxisAngle(UP, yaw), tmpS.setScalar(s)))); kitIm(e, im, q.geo); g.add(im); } }
      yield "life";
    }
    p.life = null; // (drawn)
    const by = new Map(), small = new Group();
    small.name = "small props"; g.add(small); e.small = small;
    for (const t of pts) { if (!things[t[0]]) continue; (by.get(t[0]) || by.set(t[0], []).get(t[0])).push(t); }
    for (const [shape, list] of by) {
      const wall = shape === "shopfront" || shape === "shrine" || shape === "kiosk";
      inst(things[shape], list, TREE.has(shape) ? treeAt : ([, x, y, yaw]) => tmpM.compose(tmpP.set(x, wall ? lift(x, y) : sf(x, y), -y), tmpQ.setFromAxisAngle(UP, yaw), tmpS.setScalar(1)), SMALL.has(shape) ? small : g);
      yield "things";
    }
    // lines: power wires (three conductors, a sag between vertices), walls, fences, hedges (OSM barriers)
    const wv = [], wc = [], qb = { position: [], color: [], index: [] };
    let nl = 0;
    for (const [shape, h, xy] of p.things.lines) {
      if (++nl % 250 === 0) yield "lines"; // (a slice of lines at a time: a walled town has thousands)
      if (shape === "wire") {
        for (let i = 0; i + 3 < xy.length; i += 2) {
          const ax = xy[i], ay = xy[i + 1], bx = xy[i + 2], by2 = xy[i + 3], L = Math.hypot(bx - ax, by2 - ay), n = Math.max(2, Math.min(8, Math.round(L / 12)));
          if (L < 1) continue;
          const nx = -(by2 - ay) / L, ny = (bx - ax) / L, sag = Math.min(2.5, L * 0.02);
          for (const o of h > 10 ? [-3, 0, 3] : [-0.5, 0.5]) for (let k = 0; k < n; k++) for (const u of [k / n, (k + 1) / n]) {
            const x = ax + (bx - ax) * u + nx * o, y = ay + (by2 - ay) * u + ny * o;
            wv.push(x, lift(x, y) + h - sag * 4 * u * (1 - u), -y); wc.push(0.16, 0.16, 0.17);
          }
        }
        continue;
      }
      const col = shape === "wall" ? [0.78, 0.76, 0.72] : shape === "hedge" ? [0.33, 0.5, 0.26] : [0.45, 0.42, 0.38];
      for (let i = 0; i + 3 < xy.length; i += 2) {
        const ax = xy[i], ay = xy[i + 1], bx = xy[i + 2], by2 = xy[i + 3], g0 = lift(ax, ay), g1 = lift(bx, by2), b0 = qb.position.length / 3;
        qb.position.push(ax, g0, -ay, bx, g1, -by2, bx, g1 + h, -by2, ax, g0 + h, -ay);
        for (let k = 0; k < 4; k++) qb.color.push(...(k < 2 ? col.map((c) => c * 0.8) : col));
        qb.index.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
      }
    }
    if (wv.length) { const lg = new BufferGeometry(); lg.setAttribute("position", new BufferAttribute(new Float32Array(wv), 3)); lg.setAttribute("color", new BufferAttribute(new Float32Array(wc), 3)); lg.userData.own = true; g.add(new LineSegments(lg, mats.wire)); }
    if (qb.index.length) { const bg = new BufferGeometry(); bg.setAttribute("position", new BufferAttribute(new Float32Array(qb.position), 3)); bg.setAttribute("color", new BufferAttribute(new Float32Array(qb.color), 3)); bg.setIndex(qb.index); bg.computeVertexNormals(); bg.userData.own = true; const m = new Mesh(bg, mats.fence); m.castShadow = true; g.add(m); }
    yield "lines";
    g.traverse((n) => { // (placed and painted once: those arrays live on the GPU; the kit's shared buffers stay)
      if (!n.isInstancedMesh) return;
      n.instanceMatrix.onUpload(gone);
      for (const k of ["paintA", "paintB"]) n.geometry.attributes[k]?.onUpload(gone);
    });
    track(g);
    root.add(g);
    e.born = now();
    p.buildings = p.ms = null; // (drawn: the collision keeps p.all)
  }
  /** A kit model's instances in tile e (regional houses, trees, life): its level follows the camera (relevel). */
  function kitIm(e, im, g0) { dress(im); im.userData.model = g0.name; im.computeBoundingSphere(); (e.kit ||= []).push(im); e.lv = -1; }
  /** geom.js buildings() outputs → one, the index grouped by material again (a generator: one part a step). */
  function* mergeParts(parts) {
    if (parts.length === 1) { delete parts[0].kitc; return parts[0]; }
    let nv = 0, ni = 0;
    const per = new Array(8).fill(0);
    for (const b of parts) { nv += b.position.length / 3; ni += b.index.length; for (const gq of b.groups) per[gq.mat] += gq.count; }
    const position = new Float32Array(nv * 3), color = new Float32Array(nv * 3), normal = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), index = nv <= 65536 ? new Uint16Array(ni) : new Uint32Array(ni), groups = [];
    const at = []; // each material's next index slot
    for (let mat = 0, q = 0; mat < 8; mat++) { at[mat] = q; if (per[mat]) groups.push({ start: q, count: per[mat], mat }); q += per[mat]; }
    let v = 0;
    for (const b of parts) {
      position.set(b.position, v * 3); color.set(b.color, v * 3); normal.set(b.normal, v * 3); if (b.uv) uv.set(b.uv, v * 2);
      for (const gq of b.groups) { let q = at[gq.mat]; for (let i = gq.start; i < gq.start + gq.count; i++) index[q++] = b.index[i] + v; at[gq.mat] = q; }
      v += b.position.length / 3;
      free(b.position, b.color, b.uv, b.index, b.kitc, b.normal);
      yield;
    }
    return { position, color, normal, uv, index, groups };
  }
  const idle = globalThis.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 600 }) : (f) => setTimeout(f, 16);
  const groundIn = (e) => [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].every(([a, b]) => (o.ground(e.ox + a * e.H * 0.99, e.oy + b * e.H * 0.99)?.[1] ?? 0) >= 9);
  function pump() {
    if (pumping || dead) return;
    pumping = true;
    idle(() => {
      pumping = false;
      if (dead) return;
      // nearest first, one tile at a time, only where the ground under it is in (the finest country tile, or the diorama)
      const ready = [...tiles.values()].filter((e) => e.plan && !e.born && e.died == null && !e.bldgWait && (e.gen || groundIn(e))).sort((a, b) => a.d - b.d);
      const e = ready[0];
      if (e) {
        const t0 = performance.now();
        e.gen ??= steps(e);
        try {
          for (let t1 = t0, r; !(r = e.gen.next()).done; t1 = performance.now()) {
            const dt = performance.now() - t1; if (dt > stats.stepMax) { stats.stepMax = dt; stats.step = r.value; } stats.steps[r.value] = Math.max(stats.steps[r.value] || 0, Math.round(dt * 10) / 10);
            if (e.bldgWait || performance.now() - t0 + Math.max(dt, SLICE_MS - STEP_MS) > SLICE_MS) break; // (the next step would likely end past the slice, or waiting on worker)
          }
        } catch (err) { console.warn("game: street tile", e.key, err); e.none = true; e.plan = null; }
        const ms = performance.now() - t0;
        stats.buildMs += ms; stats.sliceMax = Math.max(stats.sliceMax, ms);
        if (e.born) { stats.builds++; e.gen = null; }
      }
      if ([...tiles.values()].some((x) => x.plan && !x.born && x.died == null)) (e ? pump() : setTimeout(pump, 500));
    });
  }
  function drop(e) {
    if (e.g) {
      e.g.traverse((n) => {
        if (!n.isMesh && !n.isLine) return;
        n.onBeforeRender = null;
        if (n.isInstancedMesh) free(n.instanceMatrix.array);
        if (n.geometry.userData.painted) dropPainted(n.geometry);
        else if (n.geometry.userData.own) {
          free(n.geometry.index?.array);
          for (const k in n.geometry.attributes) free(n.geometry.attributes[k].array);
          n.geometry.dispose();
        }
      });
      e.g.removeFromParent(); e.g = null;
    }
    e.brLift = null;
  }
  /** Out of range or a new scene: off the mask at once, faded out (dropped at once when not drawn yet). */
  function retire(e, at = now()) {
    e.sim?.close(); e.sim = null; e.drive = null; e.L = e.rg = e.FR = null; e.grid = null; e.block = null; e.shown = false;
    if (e.born && e.g) e.died = at; else { drop(e); tiles.delete(e.key); }
    rects();
  }
  /** The tiles fully faded in: the mask's boxes (the country layer's frame: x east, z south). */
  function rects() {
    let n = 0;
    for (const e of tiles.values()) if (e.shown && n < MAXR) DET.uDet.value[n++].set(e.ox - e.H, -e.oy - e.H, e.ox + e.H, -e.oy + e.H);
    DET.uDetN.value = n;
    stats.tiles = n; stats.buildings = 0; stats.km = 0;
    for (const e of tiles.values()) if (e.plan && e.died == null) { stats.buildings += e.plan.stats.buildings + e.plan.stats.ms; stats.km += e.plan.stats.km; }
  }
  const clearFrame = () => {
    clearStreetTex();
    for (const e of [...tiles.values()]) { drop(e); e.sim?.close(); tiles.delete(e.key); }
    pending.clear();
    last = null;
    frameKey = "";
    rects();
  };

  async function select(mx, my) {
    busy = true;
    try {
      manP ??= D.loadManifest();
      if (!rulesCache) rulesCache = await D.loadRules().catch(() => null);
      const m = await manP, z = m.tiling.z, H = m.tiling.half_m, s = (2 * H) / M_;
      stats.sources = m.sources || [];
      const sel = D.select(mx, my, R.r, z);
      const away = (e) => Math.hypot(Math.max(e.x * s - mx, 0, mx - (e.x + 1) * s), Math.max(e.y * s - my, 0, my - (e.y + 1) * s));
      for (const e of [...tiles.values()]) if (e.died == null && away(e) > R.r * 1.3) retire(e);
      for (const { x, y, d } of sel) {
        const key = `${x}/${y}`, have = tiles.get(key);
        if (have) { have.d = d; continue; }
        const [ox, oy] = centre(x, y, H);
        if (inside(ox, oy, H)) continue; // (wholly in the scene square: the diorama's)
        const e = { key, x, y, ox, oy, H, d, born: 0, died: null };
        tiles.set(key, e);
        plan(e);
      }
      rects();
    } catch (e) { if (!String(e).includes("streets.json")) console.warn("game: street detail", e); }
    busy = false;
  }
  /** Each frame (stream.update): fades; a new selection after moving 1 map unit (walking / driving, not at speed). */
  function update(mx, my, how) {
    if (dead) return;
    const fr = o.frame(), k = `${fr.x},${fr.y},${o.half()}`, tn = now();
    if (k !== frameKey) { clearFrame(); frameKey = k; setMaskFrame(F()); } // (a new scene: its square and frame)
    let moved = false;
    for (const e of [...tiles.values()]) {
      if (!e.born) continue;
      const fa = Math.max(0, Math.min(1, (tn - e.born) / FADE) * (e.died == null ? 1 : 1 - Math.min(1, (tn - e.died) / FADE)));
      e.fa = fa;
      e.g.visible = fa > 0;
      if (e.died == null && fa >= 1 && !e.shown) { e.shown = true; moved = true; }
      if (e.died != null && tn - e.died > FADE) { drop(e); tiles.delete(e.key); }
    }
    if (moved) rects();
    for (const e of tiles.values()) if (e.small) { // the small props only near the camera (SMALL_R map units of the tile)
      const sd = (2 * e.H) / M_, d = Math.hypot(Math.max(e.x * sd - mx, 0, mx - (e.x + 1) * sd), Math.max(e.y * sd - my, 0, my - (e.y + 1) * sd));
      e.small.visible = d < SMALL_R;
    }
    for (const e of tiles.values()) if (e.kit && e.died == null) { const sd = (2 * e.H) / M_; relevel(e, Math.hypot(Math.max(e.x * sd - mx, 0, mx - (e.x + 1) * sd), Math.max(e.y * sd - my, 0, my - (e.y + 1) * sd))); }
    if (how === "walk" && !busy && (!last || Math.hypot(mx - last[0], my - last[1]) > 1)) { last = [mx, my]; select(mx, my); }
    const tx = o.streetTex?.() || null; // the square's paving and asphalt on the tiles' sidewalks and carriageways (no seam at its edge)
    if (tx !== lastTex) {
      lastTex = tx;
      for (const [k, t] of [["walk", tx?.walk], ["road", tx?.road]]) {
        const m = mats.layer[k], next = t?.map || null, nextN = t?.normalMap || null;
        if (m.map !== next) { m.map = next; m.needsUpdate = true; }
        if (m.normalMap !== nextN) { m.normalMap = nextN; if (nextN) m.normalScale.set(0.8, 0.8); m.needsUpdate = true; }
      }
    }
    stats.drawn = 0;
    for (const e of tiles.values()) if (e.born && e.died == null) stats.drawn++;
    stats.tex = lastTex ? stats.drawn : 0;
    syncGlass();
  }
  const at = (X, Y, r = 0) => { const out = []; for (const e of tiles.values()) if (e.plan && e.died == null && Math.abs(X - e.ox) <= e.H + r && Math.abs(Y - e.oy) <= e.H + r) out.push(e); return out; };
  /** The height a foot or a wheel stands on at scene point (x, y) on a drawn street tile (core/space.js surfaceOf over
   *  its ribbons, as steps() draws them: LIFT over the terrain, none at the square's edge; off them the terrain), else null (no tile drawn there). */
  function surface(x, y) {
    const [X, Y] = F().toM(x, y);
    for (const e of at(X, Y)) {
      if (!e.lift) continue;
      e.surf ??= surfaceOf(e.plan.roads, e.lift, { width: D.widthOf, off: (u, v) => -e.ramp(u, v) - (e.brLift ? e.brLift(u, v) : 0) });
      return e.surf(X - e.ox, Y - e.oy);
    }
    return null;
  }
  /** A street tile's building (mapped, ML kept, or a neighbour's) within r of scene point (x, y). */
  function hit(x, y, r = 0.4) {
    const [X, Y] = F().toM(x, y);
    for (const e of at(X, Y, r)) { e.grid ??= polyGrid(e.plan.all, 2); if (e.grid.touch(X - e.ox, Y - e.oy, r)) return true; }
    return false;
  }
  /** The height of a street tile's water surface at scene point (x, y) (its OSM water areas and waterways as drawn
   *  above: 0.12 m over the tile's ground), or null on dry ground: the player swims there (world.js water). */
  function wet(x, y) {
    const [X, Y] = F().toM(x, y);
    for (const e of at(X, Y)) {
      if (!e.lift) continue;
      e.wet ??= [polyGrid(e.plan.water || []), segGrid((e.plan.rivers || []).filter((r) => r[0] > 0), (r) => Math.min(r[0], 400) / 2)];
      const u = X - e.ox, v = Y - e.oy;
      if (e.wet[0].inside(u, v) >= 0 || e.wet[1].clear(u, v, 1) < 0) return e.lift(u, v) - e.ramp(u, v) + 0.12;
    }
    return null;
  }
  /** A street tile's thing (a trunk, a post, a stall: its plan's things, world/place.js occupancy discs) within r of scene
   *  point (x, y): the player's way off the square (world.js solid). */
  function solid(x, y, r = 0.4) {
    const [X, Y] = F().toM(x, y);
    for (const e of at(X, Y, r)) {
      if (!e.occ) { e.occ = occupancy(); e.occ.set("things", e.plan.things.pts.map(([shape, tx, ty]) => [tx, ty, thingRadius(shape)]).filter((d) => d[2])); }
      if (e.occ.hit(X - e.ox, Y - e.oy, r)) return true;
    }
    return false;
  }
  /** The camera arm against the street tiles' building volumes (logic.js blocker ray; z above the ground, scene metres):
   *  the share of the segment (ax, ay, az) → (bx, by, bz) before it enters a building, 1 when clear. */
  function ray(ax, ay, az, bx, by, bz, ...how) {
    const f = F(), [AX, AY] = f.toM(ax, ay), [BX, BY] = f.toM(bx, by);
    let best = 1;
    for (const e of at((AX + BX) / 2, (AY + BY) / 2, Math.hypot(BX - AX, BY - AY) / 2 + 1)) {
      e.block ??= blocker(e.plan.all, e.H + 60);
      best = Math.min(best, e.block.ray(AX - e.ox, AY - e.oy, az, BX - e.ox, BY - e.oy, bz, ...how));
    }
    return best;
  }
  /** Fun mode: the highest street-tile roof within r of scene point (x, y) (0: none), and the nearest wall (logic.js blocker). */
  function top(x, y, r = 0.4) {
    const [X, Y] = F().toM(x, y);
    let h = 0;
    for (const e of at(X, Y, r)) { e.block ??= blocker(e.plan.all, e.H + 60); h = Math.max(h, e.block.top(X - e.ox, Y - e.oy, r)); }
    return h;
  }
  function wall(x, y, r = 1) {
    const [X, Y] = F().toM(x, y);
    let best = null;
    for (const e of at(X, Y, r)) { e.block ??= blocker(e.plan.all, e.H + 60); const w = e.block.wall(X - e.ox, Y - e.oy, r); if (w && (!best || w.d < best.d)) best = w; }
    return best;
  }
  /** The nearest drivable street (classes 0–4) within d m of scene point (x, y): a graph hit as core/graph near() gives
   *  it, in scene metres (the tile's graph taken into the scene's frame). */
  function nearRoad(x, y, d = 9) {
    const f = F(), [X, Y] = f.toM(x, y);
    let best = null;
    for (const e of at(X, Y, d)) {
      if (!e.plan.core) continue;
      e.drive ??= buildGraph([], { core: decodeRoads(D.shiftDoc(e.plan.core, (a, b) => f.toL(a + e.ox, b + e.oy)), DRIVEN) });
      const n = e.drive.near(x, y, d);
      if (n && (!best || n.d < best.d)) best = n;
    }
    return best;
  }
  /** A drawn tile's plan list in scene metres (positions through the frame, headings and yaws turned by its angle). */
  const toScene = (e, list, f) => list.map((q) => {
    const [x, y] = f.toL(q.x + e.ox, q.y + e.oy), o = { ...q, x, y };
    if (q.sx != null) [o.sx, o.sy] = f.toL(q.sx + e.ox, q.sy + e.oy);
    if (q.h != null) o.h = q.h - f.angle;
    if (q.yaw != null) o.yaw = q.yaw - f.angle;
    if (q.ux != null) { const c = Math.cos(f.angle), sn = Math.sin(f.angle); o.ux = q.ux * c + q.uy * sn; o.uy = -q.ux * sn + q.uy * c; }
    return o;
  });
  /** A drawn tile's plan list k (heads, signs, zebras) within r of scene point (x, y), in scene metres (cached per tile). */
  function near(k, x, y, r) {
    const f = F(), [X, Y] = f.toM(x, y), out = [];
    for (const e of at(X, Y, r)) {
      if (k === "signs" && e.born) e.plan.signs ??= tileSigns(e, f);
      if (!e.born || !e.plan[k]?.length) continue;
      const L = (e.L ??= {})[k] ??= toScene(e, e.plan[k], f);
      if (k === "signs" && o.onMapillary && L.some((q) => q.mapillary)) o.onMapillary(mlyLayer);
      for (const q of L) if (Math.abs(q.x - x) < r && Math.abs(q.y - y) < r) out.push(q);
    }
    return out;
  }
  /** A drawn tile's QCVN 41 signs and street-name plates (world/spots.js, as the squares': its core doc's, at the kerbs
   *  of its drawn carriageways, off its buildings and water), tile metres, in its square and outside the scene's. Here on
   *  the main thread, not in tiles.js's worker: world/spots.js is in the page already (world/signs.js), the worker would
   *  carry a second copy. */
  function tileSigns(e, f) {
    let core = null;
    if (e.plan.core?.ways) try { core = decodeRoads(e.plan.core); } catch { /* an older tile */ }
    if (!core) return [];
    const road = segGrid(e.plan.roads, (r) => (r[0] <= 4 || r[0] === 6 ? D.widthOf(r) / 2 : 0)), hl = o.half() || 0;
    e.grid ??= polyGrid(e.plan.all, 2);
    e.wet ??= [polyGrid(e.plan.water || []), segGrid((e.plan.rivers || []).filter((r) => r[0] > 0), (r) => Math.min(r[0], 400) / 2)];
    const sp = { road, clear: (x, y, l) => road.clear(x, y, l), hit: (x, y, r) => e.grid.touch(x, y, r), wet: (x, y) => e.wet[0].inside(x, y) >= 0 || e.wet[1].clear(x, y, 1) < 0 };
    const base = signSpots(core, sp).filter((q) => {
      if (Math.abs(q.x) > e.H || Math.abs(q.y) > e.H) return false;
      const [sx, sy] = f.toL(q.x + e.ox, q.y + e.oy);
      return Math.max(Math.abs(sx), Math.abs(sy)) > hl;
    });
    if (!mlyLayer) return base;
    if (mlyLayer.shards?.length) {
      ensureMapillaryForTile(mlyLayer, e).then((added) => {
        if (!dead && added > 0 && tiles.get(e.key) === e) {
          e.plan.signs = null;
          if (e.L) delete e.L.signs;
        }
      }).catch(() => {});
    }
    if (!mlyLayer.features.length) return base;
    const { spots: ms, dropIndices } = mapillaryTileSpots(mlyLayer, e, sp, base, f, hl);
    if (!ms.length) return base;
    stats.mapillary += ms.length - (e.mlyN || 0);
    e.mlyN = ms.length;
    o.onMapillary?.(mlyLayer);
    return base.filter((_, i) => !dropIndices.has(i)).concat(ms);
  }
  /** The traffic lights (tiles.js plan heads, world/heads.js: their phase is the tile sim's own, headState), the
   *  street-name plates and QCVN 41 signs (world/spots.js: world/signs.js draws them with the square's own) and the
   *  zebras (world/heads.js crossingSpots) of the drawn tiles within r of scene point (x, y), in scene metres. */
  const heads = (x, y, r) => near("heads", x, y, r), signs = (x, y, r) => near("signs", x, y, r), zebras = (x, y, r) => near("zebras", x, y, r);
  /** Where the sidewalk walkers go off the square (systems/walkers.js relife, world/place.js sidewalkWalkers and
   *  crossingWalkers), within R of scene point (x, y): {rows (the tiles' street pieces of classes 0–4, scene metres),
   *  zebras (each with sig(t): true on the walkers' phase — its road's head red —, null where no head stands), sp
   *  (clear: m to the nearest drawn carriageway's edge; hit: a building; wet: water)}. */
  function foot(x, y, R) {
    const f = F(), [X, Y] = f.toM(x, y), rows = [];
    for (const e of at(X, Y, R)) {
      if (!e.born) continue;
      e.FR ??= e.plan.roads.filter((r) => r[0] <= 4).map((r) => { const o = [r[0]]; for (let i = 1; i < r.length; i += 2) o.push(...f.toL(r[i] + e.ox, r[i + 1] + e.oy)); if (r.w != null) o.w = r.w; if (r.room != null) o.room = r.room; return o; });
      rows.push(...e.FR);
    }
    const hs = heads(x, y, R + SIG_R);
    const zebras = near("zebras", x, y, R).map((z) => {
      const hd = zebraHead(z, hs, SIG_R);
      return { ...z, sig: (t) => (hd ? headState(hd, t) === "red" : null) };
    });
    const sp = { clear: (u, v) => { const p = piece(u, v, 30); return p ? p.d - p.hw : 30; }, hit: (u, v, r) => hit(u, v, r) || solid(u, v, r), wet: (u, v) => wet(u, v) != null };
    return { rows, zebras, sp };
  }
  /** The drawn carriageway piece of a street tile nearest scene point (x, y) within d m: {cls, hw (m, its drawn half
   *  width), d (m from its centre line)} or null (the seam check: the square's road goes on at its width). */
  function piece(x, y, d = 8) {
    const [X, Y] = F().toM(x, y);
    let best = null;
    for (const e of at(X, Y, d)) {
      if (!e.born) continue;
      e.rg ??= segGrid(e.plan.roads.filter((r) => r[0] <= 4), (r) => D.widthOf(r) / 2);
      const n = e.rg.nearest(X - e.ox, Y - e.oy, d);
      if (n && n.d <= d && (!best || n.d < best.d)) best = { cls: n.row[0], hw: n.hw, d: n.d };
    }
    return best;
  }
  /** The tiles' traffic near scene point (px, py) at time t: each tile's shared sim (opened within R.sim, closed past
   *  1.3 ×), its agents inside the tile and outside the square (faded over 20 m at the tile's edges), in scene metres,
   *  within r of the player, appended to out. */
  const pool = [];
  function agents(px, py, t, budget, obstacles, out, r = Infinity) {
    let ns = 0, na = 0;
    const f = F(), [PX, PY] = f.toM(px, py), h = o.half();
    for (const e of tiles.values()) {
      if (!e.plan?.core || e.died != null) continue;
      const H = e.H, d = Math.max(Math.abs(PX - e.ox) - H, Math.abs(PY - e.oy) - H, 0);
      if (!e.sim && d < R.sim * M_) e.sim = createSharedSim({ scene: `st:${e.key}`, doc: e.plan.core, half: H, at: [(e.plan.T.map?.x || 0) * M_, -(e.plan.T.map?.y || 0) * M_] }); // (at: as tiles.js plan's graph, its lights' phases)
      else if (e.sim && d > R.sim * M_ * 1.3) { e.sim.close(); e.sim = null; }
      if (!e.sim) continue;
      ns++;
      if (!e.sim.advance(t, budget, obstacles.map((b) => { const [X, Y] = f.toM(b.x, b.y); return { ...b, x: X - e.ox, y: Y - e.oy }; }))) continue;
      const base = (hashStr(e.key) % 997) * 1e7;
      for (const a of e.sim.agents) {
        const edge = H - Math.max(Math.abs(a.x), Math.abs(a.y));
        if (edge <= 0) continue;
        const [x, y] = f.toL(a.x + e.ox, a.y + e.oy);
        if ((h && Math.abs(x) < h && Math.abs(y) < h) || Math.abs(x - px) > r || Math.abs(y - py) > r) continue;
        const b = pool[na] || (pool[na] = {}); // (reused objects: no garbage per frame)
        b.id = base + a.id; b.kind = a.kind; b.group = a.group; b.x = x; b.y = y; b.h = a.h - f.angle; b.v = a.v; b.len = a.len; b.alpha = a.alpha * Math.min(1, edge / 20);
        out.push(b); na++;
      }
    }
    stats.sims = ns; stats.agents = na;
  }
  function dispose() {
    dead = true;
    for (const e of [...tiles.values()]) { drop(e); e.sim?.close(); }
    tiles.clear(); DET.uDetN.value = 0;
    W?.terminate?.(); pending.clear();
    mats.all.forEach((m) => m.dispose());
    for (const k of kinds) { if (!k.map.userData?.shared) k.map.dispose(); if (!k.lit.userData?.shared) k.lit.dispose(); }
    Object.values(things).forEach((t) => t.dispose());
    root.removeFromParent();
  }
  return { update, hit, solid, wet, ray, top, wall, nearRoad, agents, heads, signs, zebras, piece, foot, surface, clearStreetTex, clearFrame, dispose, stats, root, get count() { return tiles.size; } };
}

/** The low-poly stand-ins of the catalog archetypes in the street tiles (osm_map.json stand_in: id prefix → shape),
 *  each facing +z, its foot at the origin. The catalog's own models replace them (one per archetype) once the kit has them. */
export function SHAPES() {
  const T_ = (h, r) => new CylinderGeometry(r * 0.6, r, h, 5, 1, true), C_ = (r, sy) => new IcosahedronGeometry(r, 0).scale(1, sy, 1), cyl = (r, h, n = 5) => new CylinderGeometry(r, r, h, n, 1);
  const box = (w, h, d) => new BoxGeometry(w, h, d), bark = "#6b4f35", leaf = "#5f9a45";
  const palmCrown = [0, 1, 2, 3, 4].map((k) => [new ConeGeometry(0.35, 3.2, 3).rotateZ(Math.PI / 2.4), "#5f8f3a", M(Math.cos(k * 1.257) * 1.3, 8.1, Math.sin(k * 1.257) * 1.3, 0, -k * 1.257, 0)]);
  return {
    broad: merge([[T_(3.4, 0.2), bark, M(0, 1.7, 0)], [C_(2.9, 0.62), leaf, M(0, 4.2, 0)]]),
    tall: merge([[T_(10, 0.24), "#7a6450", M(0, 5, 0)], [C_(2.1, 1.25), "#588f3e", M(0, 11.2, 0)]]),
    round: merge([[T_(2.8, 0.22), bark, M(0, 1.4, 0)], [C_(2.6, 0.9), "#6aa64c", M(0, 4.4, 0)]]),
    flame: merge([[T_(4, 0.26), bark, M(0, 2, 0)], [C_(4.2, 0.38), "#5c9440", M(0, 5.2, 0)]]),
    bloom: merge([[T_(4.2, 0.2), bark, M(0, 2.1, 0)], [C_(2.5, 1.1), "#6c9c4c", M(0, 5.6, 0)]]),
    palm: merge([[cyl(0.16, 8.2), "#8a7660", M(0, 4.1, 0)], ...palmCrown]),
    bamboo: merge([-0.5, 0, 0.5].flatMap((o, k) => [[cyl(0.06, 7 - k), "#7d9a4a", M(o, (7 - k) / 2, k * 0.3 - 0.3, 0.06 * (k - 1), 0, 0.08 * (k - 1))], [C_(1.1, 1.6), "#6f9a45", M(o * 1.6, 6.4 - k, k * 0.3 - 0.3)]])),
    pole: merge([[new CylinderGeometry(0.1, 0.14, 8, 5, 1, true), "#8d8a83", M(0, 4, 0)], [box(1.4, 0.08, 0.08), "#5a5650", M(0, 7.3, 0)]]),
    pole_tx: merge([[new CylinderGeometry(0.1, 0.14, 8.5, 5, 1, true), "#8d8a83", M(0, 4.25, 0)], [box(1.4, 0.08, 0.08), "#5a5650", M(0, 7.8, 0)], [box(0.9, 1.1, 0.7), "#9a9c98", M(0, 5.6, 0.45)]]),
    lamp: merge([[new CylinderGeometry(0.07, 0.11, 7, 5, 1, true), "#5d6166", M(0, 3.5, 0)], [box(0.08, 0.08, 1.6), "#5d6166", M(0, 6.95, 0.8)], [box(0.3, 0.12, 0.5), "#f3e7c4", M(0, 6.88, 1.5)]]),
    tower: merge([...[-1, 1].flatMap((a) => [-1, 1].map((b) => [box(0.25, 26, 0.25), "#9aa0a4", M(a * 1.6, 13, b * 1.6, b * 0.06, 0, -a * 0.06)])), [box(9, 0.4, 0.5), "#9aa0a4", M(0, 22, 0)], [box(6, 0.4, 0.5), "#9aa0a4", M(0, 18, 0)], [box(1.5, 3, 1.5), "#9aa0a4", M(0, 25, 0)]]),
    signal: merge([[cyl(0.08, 3.6), "#4a4d52", M(0, 1.8, 0)], [box(0.36, 1.0, 0.3), "#2e3135", M(0, 3.6, 0.1)], [box(0.2, 0.2, 0.05), "#c8402f", M(0, 3.9, 0.27)], [box(0.2, 0.2, 0.05), "#d9a531", M(0, 3.6, 0.27)], [box(0.2, 0.2, 0.05), "#3f9b4a", M(0, 3.3, 0.27)]]),
    stop: merge([[cyl(0.05, 2.6), "#6c7076", M(0, 1.3, 0)], [box(0.6, 0.6, 0.04), "#2f62b0", M(0, 2.45, 0)]]),
    shelter: merge([[box(3.4, 0.08, 1.6), "#4d6b8a", M(0, 2.5, 0)], ...[-1, 1].map((a) => [box(0.08, 2.5, 0.08), "#6c7076", M(a * 1.6, 1.25, -0.7)]), [box(3.2, 1.8, 0.05), "#9fb7c4", M(0, 1.4, -0.75)], [box(2.6, 0.08, 0.45), "#7a5a3c", M(0, 0.45, -0.45)]]),
    bench: merge([[box(1.6, 0.06, 0.45), "#7a5a3c", M(0, 0.45, 0)], [box(1.6, 0.4, 0.05), "#7a5a3c", M(0, 0.7, -0.2)], ...[-1, 1].map((a) => [box(0.06, 0.45, 0.4), "#4a4d52", M(a * 0.7, 0.22, 0)])]),
    bin: merge([[cyl(0.25, 0.9, 6), "#3f7a4a", M(0, 0.45, 0)]]),
    hydrant: merge([[cyl(0.12, 0.75, 6), "#c0392b", M(0, 0.37, 0)], [box(0.42, 0.1, 0.1), "#c0392b", M(0, 0.5, 0)]]),
    sign: merge([[cyl(0.04, 2.3), "#7d8186", M(0, 1.15, 0)], [box(0.6, 0.6, 0.03), "#e7e2d8", M(0, 2.15, 0.03)]]),
    shopfront: merge([[box(2.4, 0.75, 0.08), "#c43d32", M(0, 3.1, 0.06)], [box(2.3, 0.6, 0.02), "#f2d36b", M(0, 3.1, 0.11)]]),
    kiosk: merge([[box(0.9, 1.9, 0.6), "#4a6f9a", M(0, 0.95, 0.3)], [box(0.7, 0.4, 0.02), "#dfe6ee", M(0, 1.4, 0.61)]]),
    shrine: merge([[box(0.8, 1.1, 0.6), "#b8432f", M(0, 0.55, 0.35)], [new ConeGeometry(0.7, 0.45, 4).rotateY(Math.PI / 4), "#7a2f22", M(0, 1.3, 0.35)]]),
    gate: merge([...[-1, 1].map((a) => [box(0.3, 2.2, 0.3), "#8d8a83", M(a * 1.8, 1.1, 0)]), [box(3.6, 0.12, 0.08), "#5d6166", M(0, 1.9, 0)]]),
    bollard: merge([[cyl(0.1, 0.9, 6), "#6c7076", M(0, 0.45, 0)]]),
    box_grey: merge([[box(2.2, 1.8, 1.4), "#9a9c98", M(0, 0.9, 0)]]),
    tank: merge([[cyl(0.7, 1.4, 8), "#d8d4cb", M(0, 0.7, 0)]]),
    mast: merge([[new CylinderGeometry(0.15, 0.4, 24, 5, 1, true), "#b9bcbf", M(0, 12, 0)]]),
  };
}
