// C14 street detail in 3D (a lazy chunk: stream.js loads it when the player nears the scene square's edge): the street
// tiles around the player outside the square, planned off the main thread (worker.js: tiles.js planTile) and drawn in
// idle slices of ≤ SLICE_MS with the scenes' own shapes and rules (geom.js buildings with the look's facade and roof
// rules, world.js's street ribbons, low-poly trees, poles and lamps), faded in over FADE like the country layer's tiles;
// each near tile's own shared sim (core/simclient.js on its core road graph: the same agents for the same tile and time
// on every screen), its buildings in the player's collision and its roads in the driving graph. Once a tile is in, the
// country layer's house boxes, trees and road strips step aside there (mask.js). Tiles live in the country layer's
// frame (map metres from the scene's map point) under its root, which turns them into the scene's frame (logic.js
// frameOf); the player's coordinates (hit, nearRoad, agents) are scene metres. Ranges are map units (×200 m).
import {
  BufferAttribute, BufferGeometry, CylinderGeometry, Group, IcosahedronGeometry, InstancedMesh, Mesh, MeshLambertMaterial, Color, DoubleSide, BoxGeometry,
} from "../../../vendor/three/three.module.js";
import { geo, ROAD, WALK, KERB, facade, roofTex, holed, merge, M, tmpM, tmpQ, tmpS, tmpP, UP } from "../world/materials.js";
import { buildings as geomBuildings, ribbons, markings, MAT, roadIndex } from "../geom.js";
import { pathOf, along, lookTags } from "../logic.js";
import * as D from "./tiles.js";
import { DET, MAXR, setMaskFrame } from "./mask.js";
import { dress } from "../assets.js";
import { detailWorker } from "./spawn.js";
import { decodeRoads } from "../../../core/roads.js";
import { buildGraph } from "../../../core/graph.js";
import { polyGrid, surfaceOf, PAVE, SIDEWALK } from "../../../core/space.js";
import { createSharedSim } from "../../../core/simclient.js";
import { free, hashStr } from "../../../core/util.js";

/** Draw / simulate ranges (map units): tiles within `r` are drawn (dropped past 1.3 × r), sims within `sim`. */
export const RANGE = { desk: { r: 6, sim: 2.5 }, phone: { r: 3, sim: 1.5 } };
export const LIFT = 0.35; // m: the street layer over the country terrain (its 100 m triangles under 10 m pieces)
export const FADE = 0.7, SLICE_MS = 8; // s (stream.js's), ms of main-thread work per idle slot
function gone() { free(this.array); this.array = null; } // (an array once uploaded: core/util.js free)
const ROWS_PER_SLICE = { desk: 250, phone: 80 }; // buildings per geom.js call (a slice)

/**
 * createDetail({root (the country layer's Group), phone, ground(X, Y) → [height m less base, level] | null (stream.js
 * groundAt, map metres), clsAt(mx, my) → Promise<land-use class | null>, frame() → {x, y} map units, frameF() → the
 * scene's frameOf, half() → the scene square's half (m), ends() → its road ends on the edge [[x, y, cls]], look() →
 * the world's facade materials or null}) → {update(mx, my, how), hit(x, y, r), nearRoad(x, y, d), agents(px, py, t,
 * budget, obstacles, out, r), dispose(), stats, count}.
 */
export function createDetail(o) {
  const phone = !!o.phone, R = phone ? RANGE.phone : RANGE.desk, root = new Group();
  root.name = "street detail"; o.root.add(root);
  let manP = null, dead = false, busy = false, last = null, frameKey = "", pumping = false;
  const tiles = new Map(); // "x/y" → {key, x, y, ox, oy, H, d, plan, g, mats, gen, born, died, shown, sim, drive, grid}
  const stats = { tiles: 0, buildings: 0, km: 0, builds: 0, buildMs: 0, sliceMax: 0, stepMax: 0, step: null, sims: 0, agents: 0, stitched: 0, stitchMax: 0, worker: false };
  // shared textures (the facades as the scenes draw them); materials per tile (each fades on its own)
  const px = phone ? 32 : 64, kinds = [["shop", 11], ["plain", 12], ["house", 13], ["apt", 14], ["glass", 15]].map(([k, s]) => facade(k, px, s)), rtex = roofTex();
  const fadeOpt = { transparent: true, opacity: 0 };
  const tileMats = () => {
    const fac = [];
    [MAT.SHOP, MAT.PLAIN, MAT.HOUSE, MAT.APT, MAT.GLASS].forEach((k, i) => { fac[k] = holed(new MeshLambertMaterial({ vertexColors: true, map: kinds[i].map, emissiveMap: kinds[i].lit, emissive: new Color("#ffffff"), emissiveIntensity: 0, ...fadeOpt })); });
    fac[MAT.ROOF] = holed(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, ...fadeOpt }));
    fac[MAT.PITCH] = holed(new MeshLambertMaterial({ vertexColors: true, map: rtex, side: DoubleSide, ...fadeOpt }));
    fac[MAT.DETAIL] = fac[MAT.ROOF];
    const flat = (u) => new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: u, ...fadeOpt });
    const layer = { walk: flat(-2), kerb: flat(-3), road: flat(-4), mark: flat(-6) }, thing = new MeshLambertMaterial({ vertexColors: true, ...fadeOpt });
    return { fac, layer, thing, all: [...new Set(fac.filter(Boolean)), ...Object.values(layer), thing] };
  };
  // trees: the scenes' far shapes with rounder crowns (20 faces: near enough to be seen, light enough for hundreds a tile)
  const T_ = (h, r) => new CylinderGeometry(r * 0.6, r, h, 5, 1, true), C_ = (r, sy) => new IcosahedronGeometry(r, 0).scale(1, sy, 1);
  const things = { trees: [merge([[T_(3.4, 0.2), "#6b4f35", M(0, 1.7, 0)], [C_(2.9, 0.62), "#5f9a45", M(0, 4.2, 0)]]),
    merge([[T_(10, 0.24), "#7a6450", M(0, 5, 0)], [C_(2.1, 1.25), "#588f3e", M(0, 11.2, 0)]]), merge([[T_(2.8, 0.22), "#6b4f35", M(0, 1.4, 0)], [C_(2.6, 0.9), "#6aa64c", M(0, 4.4, 0)]])],
    pole: merge([[new CylinderGeometry(0.1, 0.14, 8, 5, 1, true), "#8d8a83", M(0, 4, 0)], [new BoxGeometry(1.4, 0.08, 0.08), "#5a5650", M(0, 7.3, 0)]]),
    lamp: merge([[new CylinderGeometry(0.07, 0.11, 7, 5, 1, true), "#5d6166", M(0, 3.5, 0)], [new BoxGeometry(0.08, 0.08, 1.6), "#5d6166", M(0, 6.95, 0.8)], [new BoxGeometry(0.3, 0.12, 0.5), "#f3e7c4", M(0, 6.88, 1.5)]]) };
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

  // --- planning: the worker (or this thread when there is none) ---------------------------------------------------
  let W, seq = 0;
  const pending = new Map();
  function requestPlan(msg) {
    if (W === undefined) {
      W = detailWorker();
      if (W) {
        W.onmessage = (ev) => { const r = pending.get(ev.data.id); pending.delete(ev.data.id); r?.(ev.data); };
        W.onerror = () => { W.terminate?.(); W = null; for (const r of pending.values()) r({ error: "worker" }); pending.clear(); };
        W.postMessage({ type: "config", base: document.baseURI, search: location.search, host: location.hostname });
        stats.worker = true;
      }
    }
    if (!W) return D.planTile(msg).then((plan) => ({ plan }), (e) => ({ error: String(e) }));
    return new Promise((res) => { const id = ++seq; pending.set(id, res); W.postMessage({ ...msg, id }); });
  }
  async function plan(e) {
    const H = e.H, s = (H * 2) / M_, cx = (e.x + 0.5) * s, cy = (e.y + 0.5) * s, N = (2 * H) / 100, cls = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) cls.push(await o.clsAt(cx + (-H + i * 100 + 50) / M_, cy - (H - j * 100 - 50) / M_));
    if (dead || tiles.get(e.key) !== e) return;
    const r = await requestPlan({ x: e.x, y: e.y, hole: holeMsg(e.ox, e.oy, H), cls, phone });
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
    const lift = (x, y) => gr(x, y) + LIFT, g = new Group(), mats = tileMats();
    g.position.set(ox, 0, -oy);
    e.g = g; e.mats = mats; e.lift = lift;
    const sf = (x, y) => (e.surf ??= surfaceOf(p.roads, lift, { width: D.widthOf, off: () => -LIFT }))(x, y); // (poles, lamps and street trees stand on the sidewalk as drawn)
    yield "ground";
    // streets: sidewalk band, kerb, carriageway, markings (the scenes' widths and colours)
    const st = (c, row) => ({ ...(ROAD[Math.min(c, 5)] || ROAD[4]), ...(c === 6 ? { c: ROAD[4].c } : {}), w: D.widthOf(row) });
    const add = (b, m) => { if (b.index.length) { const x = new Mesh(geo(b), m); x.receiveShadow = !phone; g.add(x); } };
    const RS = phone ? 150 : 400; // (road rows a slice)
    for (let i = 0; i < p.roads.length; i += RS) {
      const rs = p.roads.slice(i, i + RS);
      add(ribbons(rs, (c, row) => (c >= 5 ? null : { w: D.widthOf(row) + SIDEWALK(c), c: WALK, lift: PAVE.walk }), lift), mats.layer.walk); yield "walk";
      add(ribbons(rs, (c, row) => (c >= 5 ? null : { w: D.widthOf(row) + 0.7, c: KERB, lift: PAVE.kerb }), lift), mats.layer.kerb); yield "kerb";
      add(ribbons(rs, (c, row) => ({ ...st(c, row), lift: PAVE.road(c) }), lift), mats.layer.road); yield "road";
    }
    yield "dashes";
    add(markings(p.roads, (row) => row.ln || [1, 1], lift), mats.layer.mark); yield "marks";
    // buildings: OSM footprints, then the ML ones the fit kept (heights: OSM, Microsoft, the GHSL cell, else the
    // style's guess), a slice of rows at a time, merged into one mesh
    let rows = p.buildings.concat(p.ms);
    const kh = o.kitHouses?.(); // (divworld: the region's houses in rural and peri-urban tiles, the same catalog choice as the country layer's)
    if (kh) {
      const hs = kh(rows, o.frame(), gr, p.half);
      rows = hs.rest;
      if (hs.mat) { mats.all.push(hs.mat); for (const q of hs.groups) { const im = new InstancedMesh(q.geo, hs.mat, q.list.length), fm = dress(im); if (!mats.all.includes(fm)) mats.all.push(fm); q.list.forEach(([x, y, z, yaw, s], i) => im.setMatrixAt(i, tmpM.compose(tmpP.set(x, z, -y), tmpQ.setFromAxisAngle(UP, yaw), tmpS.setScalar(s)))); im.computeBoundingSphere(); im.castShadow = !phone; g.add(im); } }
    }
    const parts = [], bopt = { tags: lookTags(p.look), roadD: roadIndex(p.roads), detail: !phone, blocks: false };
    const step = phone ? ROWS_PER_SLICE.phone : ROWS_PER_SLICE.desk;
    for (let i = 0; i < rows.length; i += step) {
      const b = geomBuildings(rows.slice(i, i + step), gr, bopt), t = new BufferGeometry(); // (normals here, a slice each)
      t.setAttribute("position", new BufferAttribute(b.position, 3)); t.setIndex(new BufferAttribute(b.index, 1)); t.computeVertexNormals();
      b.normal = t.attributes.normal.array; parts.push(b); yield "buildings";
    }
    if (parts.length) {
      const b = mergeParts(parts), bg = geo(b, false);
      for (const q of b.groups) bg.addGroup(q.start, q.count, q.mat);
      bg.computeBoundingSphere();
      const m = new Mesh(bg, mats.fac); m.castShadow = !phone; m.receiveShadow = !phone; g.add(m);
      yield "merge";
    }
    // trees (the furniture's street trees and the land use's), poles, lamps
    const inst = (geo0, list, fn) => {
      if (!list.length) return;
      const im = new InstancedMesh(geo0, mats.thing, list.length);
      list.forEach((a, i) => { fn(a); im.setMatrixAt(i, tmpM); });
      im.computeBoundingSphere(); im.castShadow = !phone; g.add(im);
    };
    const trees = [[], [], []];
    for (const [x, y, k] of p.furniture.trees) trees[k % 3].push([x, y]);
    for (const [x, y, k] of p.trees) trees[k].push([x, y]);
    const treeAt = ([x, y]) => tmpM.compose(tmpP.set(x, sf(x, y), -y), tmpQ.setFromAxisAngle(UP, x * 7.1 + y), tmpS.setScalar(0.85 + ((x * 13 + y * 7) % 1 + 1) % 1 * 0.3));
    const kt = o.kitTrees?.(); // (divworld: the region's catalog trees once the country life is in; the plain shapes until then)
    if (kt) {
      const st = kt(trees.flat(), o.frame());
      if (st.mat) { mats.all.push(st.mat); for (const q of st.groups) { const im = new InstancedMesh(q.geo, st.mat, q.list.length), fm = dress(im); if (!mats.all.includes(fm)) mats.all.push(fm); q.list.forEach((a, i) => { treeAt(a); im.setMatrixAt(i, tmpM); }); im.computeBoundingSphere(); im.castShadow = !phone; g.add(im); } }
      inst(things.trees[0], st.rest, treeAt); yield "trees";
    } else for (const list of trees) { inst(things.trees[trees.indexOf(list)], list, treeAt); yield "trees"; }
    const kl = o.kitLife?.(); // (divworld: crops, forest stands, ponds, herds and farmers of the region on the tile's clear spots)
    if (kl && p.life?.length) {
      const sl = kl(p.life, o.frame());
      if (sl.mat) { mats.all.push(sl.mat); for (const q of sl.groups) { const im = new InstancedMesh(q.geo, sl.mat, q.list.length), fm = dress(im); if (!mats.all.includes(fm)) mats.all.push(fm); q.list.forEach(([x, y, yaw, s], i) => im.setMatrixAt(i, tmpM.compose(tmpP.set(x, sf(x, y), -y), tmpQ.setFromAxisAngle(UP, yaw), tmpS.setScalar(s)))); im.computeBoundingSphere(); im.castShadow = !phone; g.add(im); } }
      yield "life";
    }
    p.life = null; // (drawn)
    inst(things.pole, p.furniture.poles, ([x, y, hd]) => tmpM.compose(tmpP.set(x, sf(x, y), -y), tmpQ.setFromAxisAngle(UP, hd - Math.PI / 2), tmpS.set(1, 1, 1)));
    inst(things.lamp, p.furniture.lamps, ([x, y, hd, sd]) => tmpM.compose(tmpP.set(x, sf(x, y), -y), tmpQ.setFromAxisAngle(UP, Math.atan2(-Math.sin(hd) * sd, -Math.cos(hd) * sd)), tmpS.set(1, 1, 1)));
    g.traverse((n) => { // (placed and painted once: those arrays live on the GPU; the kit's shared buffers stay)
      if (!n.isInstancedMesh) return;
      n.instanceMatrix.onUpload(gone);
      for (const k of ["paintA", "paintB"]) n.geometry.attributes[k]?.onUpload(gone);
    });
    root.add(g);
    e.born = now();
    p.buildings = p.ms = null; // (drawn: the collision keeps p.all)
  }
  /** geom.js buildings() outputs → one, the index grouped by material again. */
  function mergeParts(parts) {
    if (parts.length === 1) { delete parts[0].kitc; return parts[0]; }
    let nv = 0, ni = 0;
    for (const b of parts) { nv += b.position.length / 3; ni += b.index.length; }
    const position = new Float32Array(nv * 3), color = new Float32Array(nv * 3), normal = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), index = new Uint32Array(ni), groups = [];
    let v = 0;
    const base = parts.map((b) => { const o0 = v; position.set(b.position, v * 3); color.set(b.color, v * 3); normal.set(b.normal, v * 3); if (b.uv) uv.set(b.uv, v * 2); v += b.position.length / 3; return o0; });
    let q = 0;
    for (let mat = 0; mat < 8; mat++) {
      const s0 = q;
      parts.forEach((b, k) => { for (const gq of b.groups) if (gq.mat === mat) for (let i = gq.start; i < gq.start + gq.count; i++) index[q++] = b.index[i] + base[k]; });
      if (q > s0) groups.push({ start: s0, count: q - s0, mat });
    }
    for (const b of parts) free(b.position, b.color, b.uv, b.index, b.kitc, b.normal);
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
      const ready = [...tiles.values()].filter((e) => e.plan && !e.born && e.died == null && (e.gen || groundIn(e))).sort((a, b) => a.d - b.d);
      const e = ready[0];
      if (e) {
        const t0 = performance.now();
        e.gen ??= steps(e);
        try {
          for (let t1 = t0, r; !(r = e.gen.next()).done; t1 = performance.now()) {
            const dt = performance.now() - t1; if (dt > stats.stepMax) { stats.stepMax = dt; stats.step = r.value; }
            if (performance.now() - t0 + dt > SLICE_MS) break; // (the next step would likely end past the slice)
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
      e.g.traverse((n) => { if (!n.isMesh) return; if (n.isInstancedMesh) free(n.instanceMatrix.array); if (n.geometry.userData.own) n.geometry.dispose(); });
      e.g.removeFromParent(); e.g = null;
    }
    e.mats?.all.forEach((m) => m.dispose()); e.mats = null;
  }
  /** Out of range or a new scene: off the mask at once, faded out (dropped at once when not drawn yet). */
  function retire(e, at = now()) {
    e.sim?.close(); e.sim = null; e.drive = null; e.grid = null; e.shown = false;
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

  async function select(mx, my) {
    busy = true;
    try {
      manP ??= D.loadManifest();
      const m = await manP, z = m.tiling.z, H = m.tiling.half_m, s = (2 * H) / M_;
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
    if (k !== frameKey) { frameKey = k; for (const e of [...tiles.values()]) { drop(e); e.sim?.close(); tiles.delete(e.key); } last = null; rects(); setMaskFrame(F()); } // (a new scene: its square and frame)
    let moved = false;
    for (const e of [...tiles.values()]) {
      if (!e.born) continue;
      const fa = Math.max(0, Math.min(1, (tn - e.born) / FADE) * (e.died == null ? 1 : 1 - Math.min(1, (tn - e.died) / FADE)));
      for (const m of e.mats.all) { m.opacity = fa; m.transparent = fa < 1; m.depthWrite = fa > 0.5; }
      e.g.visible = fa > 0;
      if (e.died == null && fa >= 1 && !e.shown) { e.shown = true; moved = true; }
      if (e.died != null && tn - e.died > FADE) { drop(e); tiles.delete(e.key); }
    }
    if (moved) rects();
    if (how === "walk" && !busy && (!last || Math.hypot(mx - last[0], my - last[1]) > 1)) { last = [mx, my]; select(mx, my); }
    const wl = o.look?.()?.[MAT.SHOP]?.emissiveIntensity; // the scene's night lights
    if (wl != null) for (const e of tiles.values()) if (e.mats) for (const k2 of [MAT.SHOP, MAT.PLAIN, MAT.HOUSE, MAT.APT, MAT.GLASS]) e.mats.fac[k2].emissiveIntensity = wl;
  }
  const at = (X, Y, r = 0) => { const out = []; for (const e of tiles.values()) if (e.plan && e.died == null && Math.abs(X - e.ox) <= e.H + r && Math.abs(Y - e.oy) <= e.H + r) out.push(e); return out; };
  /** The height a foot or a wheel stands on at scene point (x, y) on a drawn street tile (core/space.js surfaceOf over
   *  its ribbons, as steps() draws them: LIFT over the terrain; off them the terrain), else null (no tile drawn there). */
  function surface(x, y) {
    const [X, Y] = F().toM(x, y);
    for (const e of at(X, Y)) {
      if (!e.lift) continue;
      e.surf ??= surfaceOf(e.plan.roads, e.lift, { width: D.widthOf, off: () => -LIFT });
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
  /** The nearest drivable street (classes 0–4) within d m of scene point (x, y): a graph hit as core/graph near() gives
   *  it, in scene metres (the tile's graph taken into the scene's frame). */
  function nearRoad(x, y, d = 9) {
    const f = F(), [X, Y] = f.toM(x, y);
    let best = null;
    for (const e of at(X, Y, d)) {
      if (!e.plan.core) continue;
      e.drive ??= buildGraph([], { core: decodeRoads(D.shiftDoc(e.plan.core, (a, b) => f.toL(a + e.ox, b + e.oy)), (c) => c <= 4) });
      const n = e.drive.near(x, y, d);
      if (n && (!best || n.d < best.d)) best = n;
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
      if (!e.sim && d < R.sim * M_) e.sim = createSharedSim({ scene: `st:${e.key}`, doc: e.plan.core, half: H });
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
    for (const k of kinds) { k.map.dispose(); k.lit.dispose(); }
    rtex.dispose(); things.pole.dispose(); things.lamp.dispose(); things.trees.forEach((t) => t.dispose());
    root.removeFromParent();
  }
  return { update, hit, nearRoad, agents, surface, dispose, stats, root, get count() { return tiles.size; } };
}
