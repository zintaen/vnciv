// C14 street detail in 3D: the street tiles (detail/tiles.js plans) around the player outside the scene square, drawn
// with the scenes' own shapes and rules (geom.js buildings with the look's facade and roof rules, world.js's street
// ribbons, low-poly trees, poles and lamps), each tile's own shared sim (core/simclient.js on its core road graph: the same
// agents for the same tile and time on every screen), its buildings in the player's collision and its roads in the
// driving graph. Where a tile is drawn, the country layer's house boxes, trees and road strips step aside (masked():
// a shader test against the tiles' boxes), so nothing stands twice. Ranges are map units (×200 m). Owned by stream.js.
import {
  CylinderGeometry, Group, IcosahedronGeometry, InstancedMesh, Mesh, MeshLambertMaterial, Color, DoubleSide, Vector4, BoxGeometry,
} from "../../../vendor/three/three.module.js";
import { geo, ROAD, WALK, KERB, facade, roofTex, holed, merge, M, tmpM, tmpQ, tmpS, tmpP, UP } from "../world/materials.js";
import { buildings as geomBuildings, ribbons, MAT, roadIndex } from "../geom.js";
import { pathOf, along, lookTags } from "../logic.js";
import * as D from "./tiles.js";
import { decodeRoads } from "../../../core/roads.js";
import { buildGraph } from "../../../core/graph.js";
import { createSharedSim } from "../../../core/simclient.js";
import { free, hashStr } from "../../../core/util.js";

/** Draw / simulate ranges (map units): tiles within `r` are drawn (dropped past 1.3 × r), sims within `sim`. */
export const RANGE = { desk: { r: 6, sim: 2.5 }, phone: { r: 3, sim: 1.5 } };
export const LIFT = 0.35; // m: the street layer over the country terrain (its 100 m triangles under 10 m pieces)
const MAXR = 24; // boxes the shader tests

// --- the country layer steps aside where a street tile is drawn ----------------------------------------------------
export const DET = { uDet: { value: Array.from({ length: MAXR }, () => new Vector4(0, 0, 0, 0)) }, uDetN: { value: 0 } };
const DET_GLSL = `uniform vec4 uDet[${MAXR}];\nuniform int uDetN;\nbool inDet(vec2 p) { for (int i = 0; i < ${MAXR}; i++) { if (i >= uDetN) break; vec4 r = uDet[i]; if (p.x > r.x && p.x < r.z && p.y > r.y && p.y < r.w) return true; } return false; }`;
/** Patch a country material: "inst" drops a whole instance whose origin is in a drawn tile (houses, trees), "frag"
 *  drops the fragments there (road strips). */
export function masked(m, how) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, DET);
    if (how === "inst") {
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n" + DET_GLSL)
        .replace("#include <project_vertex>", "#include <project_vertex>\n#ifdef USE_INSTANCING\n{ vec4 o_ = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); if (inDet(o_.xz)) gl_Position = vec4(0.0, 0.0, 2.0, 1.0); }\n#endif");
    } else {
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vDetP;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nvDetP = (modelMatrix * vec4(transformed, 1.0)).xz;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vDetP;\n" + DET_GLSL)
        .replace("void main() {", "void main() {\nif (inDet(vDetP)) discard;");
    }
  };
  m.customProgramCacheKey = () => `det-${how}`;
  return m;
}

/**
 * createDetail({root (Group), phone, ground(X, Y) → [height m less base, level] | null (stream.js groundAt: the
 * diorama's ground by its square, else the finest country tile), clsAt(mx, my) → Promise<land-use class | null>,
 * frame() → {x, y} map units, half() → the scene square's half (m), look() → the world's facade materials or null})
 * → {update(mx, my, how), setFrame(), hit(X, Y, r), nearRoad(X, Y, d), agents(px, py, t, budget, obstacles, out),
 *   dispose(), stats}. X, Y: frame metres (the scene's local frame), as the player.
 */
export function createDetail(o) {
  const phone = !!o.phone, R = phone ? RANGE.phone : RANGE.desk, root = new Group();
  root.name = "street detail"; o.root.add(root);
  let manP = null, dead = false, busy = false, last = null, frameKey = "";
  const tiles = new Map(); // "x/y" → {key, x, y, ox, oy, plan, g (Group), sim, drive, d}
  const queue = [], stats = { tiles: 0, buildings: 0, km: 0, builds: 0, buildMs: 0, maxMs: 0, sims: 0, agents: 0 };
  // materials, shared by every tile (the facades as the scenes draw them; lit at night like the scene's own)
  const px = phone ? 32 : 64, kinds = [["shop", 11], ["plain", 12], ["house", 13], ["apt", 14], ["glass", 15]].map(([k, s]) => facade(k, px, s));
  const mats = [];
  [MAT.SHOP, MAT.PLAIN, MAT.HOUSE, MAT.APT, MAT.GLASS].forEach((k, i) => { mats[k] = holed(new MeshLambertMaterial({ vertexColors: true, map: kinds[i].map, emissiveMap: kinds[i].lit, emissive: new Color("#ffffff"), emissiveIntensity: 0 })); });
  const rtex = roofTex();
  mats[MAT.ROOF] = holed(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
  mats[MAT.PITCH] = holed(new MeshLambertMaterial({ vertexColors: true, map: rtex, side: DoubleSide }));
  mats[MAT.DETAIL] = mats[MAT.ROOF];
  const flat = (u) => new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: u });
  const layer = { walk: flat(-2), kerb: flat(-3), road: flat(-4), mark: flat(-6) };
  // trees: the scenes' far shapes with rounder crowns (20 faces: near enough to be seen, light enough for hundreds a tile)
  const T_ = (h, r) => new CylinderGeometry(r * 0.6, r, h, 5, 1, true), C_ = (r, sy) => new IcosahedronGeometry(r, 0).scale(1, sy, 1);
  const things = { mat: new MeshLambertMaterial({ vertexColors: true }), trees: [merge([[T_(3.4, 0.2), "#6b4f35", M(0, 1.7, 0)], [C_(2.9, 0.62), "#5f9a45", M(0, 4.2, 0)]]),
    merge([[T_(10, 0.24), "#7a6450", M(0, 5, 0)], [C_(2.1, 1.25), "#588f3e", M(0, 11.2, 0)]]), merge([[T_(2.8, 0.22), "#6b4f35", M(0, 1.4, 0)], [C_(2.6, 0.9), "#6aa64c", M(0, 4.4, 0)]])],
    pole: merge([[new CylinderGeometry(0.1, 0.14, 8, 5, 1, true), "#8d8a83", M(0, 4, 0)], [new BoxGeometry(1.4, 0.08, 0.08), "#5a5650", M(0, 7.3, 0)]]),
    lamp: merge([[new CylinderGeometry(0.07, 0.11, 7, 5, 1, true), "#5d6166", M(0, 3.5, 0)], [new BoxGeometry(0.08, 0.08, 1.6), "#5d6166", M(0, 6.95, 0.8)], [new BoxGeometry(0.3, 0.12, 0.5), "#f3e7c4", M(0, 6.88, 1.5)]]) };
  const ownMats = [...new Set(mats.filter(Boolean)), ...Object.values(layer), things.mat];
  const frame = () => o.frame(), M_ = D.M_PER_UNIT;
  const centre = (x, y, H) => { const s = (H * 2) / M_, f = frame(); return [((x + 0.5) * s - f.x) * M_, (f.y - (y + 0.5) * s) * M_]; };

  /** The scene square (frame metres) as a box in a tile's local metres, or null (not near). */
  const holeOf = (ox, oy, H) => { const h = o.half(); if (!h) return null; const b = [-h - ox, -h - oy, h - ox, h - oy]; return b[2] < -H || b[0] > H || b[3] < -H || b[1] > H ? null : b; };

  async function build(e) {
    const t0 = performance.now(), T = e.T, H = T.half_m, [ox, oy] = [e.ox, e.oy];
    // land use under the tile (trees by class, as the country layer plants them)
    const s = (H * 2) / M_, cx = (T.x + 0.5) * s, cy = (T.y + 0.5) * s, cls = new Map();
    for (let j = 0; j < (2 * H) / 100; j++) for (let i = 0; i < (2 * H) / 100; i++) cls.set(j * 64 + i, await o.clsAt(cx + (-H + i * 100 + 50) / M_, cy - (H - j * 100 - 50) / M_));
    if (dead || !tiles.has(e.key)) return;
    const p = D.plan(T, { hole: holeOf(ox, oy, H), phone, clsAt: (x, y) => cls.get(Math.floor((H - y) / 100) * 64 + Math.floor((x + H) / 100)) ?? null });
    // the ground (world-relative metres): the country layer's 100 m grid vertices under the tile, interpolated on its
    // triangles as stream.js heightAt does (z12 tiles align with the z9 grid); the diorama's own ground by its square
    const N = (2 * H) / 100, P1 = N + 1, hv = new Float64Array(P1 * P1), hb = o.half() ? o.half() + 560 : 0;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) hv[j * P1 + i] = o.ground(ox - H + i * 100, oy + H - j * 100)?.[0] ?? 0;
    const gr = (x, y) => {
      if (hb && Math.abs(x + ox) < hb && Math.abs(y + oy) < hb) return o.ground(x + ox, y + oy)?.[0] ?? 0;
      const fi = Math.min(Math.max((x + H) / 100, 0), N - 1e-9), fj = Math.min(Math.max((H - y) / 100, 0), N - 1e-9), i = Math.floor(fi), j = Math.floor(fj), u = fi - i, w = fj - j, k = j * P1 + i;
      return u + w <= 1 ? hv[k] + u * (hv[k + 1] - hv[k]) + w * (hv[k + P1] - hv[k]) : hv[k + P1 + 1] + (1 - u) * (hv[k + P1] - hv[k + P1 + 1]) + (1 - w) * (hv[k + 1] - hv[k + P1 + 1]);
    };
    const lift = (x, y) => gr(x, y) + LIFT, g = new Group();
    g.position.set(ox, 0, -oy);
    // streets: sidewalk band, kerb, carriageway, markings (the scenes' widths and colours)
    const st = (c, row) => ({ ...(ROAD[Math.min(c, 5)] || ROAD[4]), ...(c === 6 ? { c: ROAD[4].c } : {}), w: D.widthOf(row) });
    const add = (b, m) => { if (b.index.length) { const x = new Mesh(geo(b), m); x.receiveShadow = !phone; g.add(x); } };
    add(ribbons(p.roads, (c, row) => (c >= 5 ? null : { w: D.widthOf(row) + (c <= 1 ? 7 : 4.5), c: WALK, lift: 0.14 }), lift), layer.walk);
    add(ribbons(p.roads, (c, row) => (c >= 5 ? null : { w: D.widthOf(row) + 0.7, c: KERB, lift: 0.16 }), lift), layer.kerb);
    add(ribbons(p.roads, (c, row) => ({ ...st(c, row), lift: 0.2 + (6 - c) * 0.004 }), lift), layer.road);
    const dash = [];
    for (const row of p.roads) {
      if (row[0] > 3) continue;
      const P = pathOf(row, 1), solid = row[0] <= 1;
      for (let d = 2; d + 3 < P.len; d += solid ? 3 : 7) { const a = along(P, d, [0, 0, 0]), b = along(P, d + 3, [0, 0, 0]); dash.push([row[0], a[0], a[1], b[0], b[1]]); }
    }
    add(ribbons(dash, (c) => (c <= 1 ? { w: 0.25, c: "#f3d36b", lift: 0.24 } : { w: 0.18, c: "#f1efe6", lift: 0.24 }), lift), layer.mark);
    // buildings: OSM footprints, then the ML ones the fit kept (heights: OSM, Microsoft, else the style's guess)
    const rows = p.buildings.concat(p.ms);
    if (rows.length) {
      const b = geomBuildings(rows, gr, { tags: lookTags(p.look), roadD: roadIndex(p.roads), detail: !phone, blocks: false });
      delete b.kitc;
      const bg = geo(b, false);
      for (const q of b.groups) bg.addGroup(q.start, q.count, q.mat);
      bg.computeBoundingSphere();
      const m = new Mesh(bg, mats); m.castShadow = !phone; m.receiveShadow = !phone; g.add(m);
    }
    // trees (the furniture's street trees and the land use's), poles, lamps
    const inst = (geo0, list, f) => {
      if (!list.length) return;
      const im = new InstancedMesh(geo0, things.mat, list.length);
      list.forEach((a, i) => { f(a); im.setMatrixAt(i, tmpM); });
      im.computeBoundingSphere(); im.castShadow = !phone; g.add(im);
    };
    const trees = [[], [], []];
    for (const [x, y, k] of p.furniture.trees) trees[k % 3].push([x, y]);
    for (const [x, y, k] of p.trees) trees[k].push([x, y]);
    trees.forEach((list, k) => inst(things.trees[k], list, ([x, y]) => tmpM.compose(tmpP.set(x, gr(x, y), -y), tmpQ.setFromAxisAngle(UP, x * 7.1 + y), tmpS.setScalar(0.85 + ((x * 13 + y * 7) % 1 + 1) % 1 * 0.3))));
    inst(things.pole, p.furniture.poles, ([x, y, hd]) => tmpM.compose(tmpP.set(x, gr(x, y), -y), tmpQ.setFromAxisAngle(UP, hd - Math.PI / 2), tmpS.set(1, 1, 1)));
    inst(things.lamp, p.furniture.lamps, ([x, y, hd, sd]) => tmpM.compose(tmpP.set(x, gr(x, y), -y), tmpQ.setFromAxisAngle(UP, Math.atan2(-Math.sin(hd) * sd, -Math.cos(hd) * sd)), tmpS.set(1, 1, 1)));
    if (dead || !tiles.has(e.key)) { drop(g); return; }
    root.add(g);
    Object.assign(e, { g, plan: p, built: true });
    T.buildings = T.buildings_ms = T.roads = null; // (the plan holds what is used: the tile's JSON goes)
    const ms = performance.now() - t0;
    stats.builds++; stats.buildMs += ms; stats.maxMs = Math.max(stats.maxMs, ms);
    rects();
  }
  function drop(g) {
    g.traverse((n) => { if (!n.isMesh) return; if (n.isInstancedMesh) free(n.instanceMatrix.array); if (n.geometry.userData.own) n.geometry.dispose(); });
    g.removeFromParent();
  }
  function retire(e) {
    tiles.delete(e.key);
    if (e.g) drop(e.g);
    e.sim?.close(); e.sim = null; e.drive = null; e.plan = null;
  }
  /** The drawn tiles' boxes for the country layer's mask (three space: x east, z south). */
  function rects() {
    let n = 0;
    for (const e of tiles.values()) {
      if (!e.built || n >= MAXR) continue;
      const H = e.T.half_m;
      DET.uDet.value[n++].set(e.ox - H, -e.oy - H, e.ox + H, -e.oy + H);
    }
    DET.uDetN.value = n;
    stats.tiles = n; stats.buildings = 0; stats.km = 0;
    for (const e of tiles.values()) if (e.plan) { stats.buildings += e.plan.stats.buildings + e.plan.stats.ms; stats.km += e.plan.stats.km; }
  }

  const idle = globalThis.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 600 }) : (f) => setTimeout(f, 16);
  let pumping = false;
  function pump() {
    if (pumping || dead || !queue.length) return;
    pumping = true;
    idle(async () => {
      pumping = false;
      if (dead) return;
      // nearest first, one tile a slot, only where the ground under it is in (the finest country tile, or the diorama)
      queue.sort((a, b) => a.d - b.d);
      const i = queue.findIndex((e) => [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].every(([a, b]) => (o.ground(e.ox + a * e.T.half_m * 0.99, e.oy + b * e.T.half_m * 0.99)?.[1] ?? 0) >= 9));
      if (i >= 0) { const [e] = queue.splice(i, 1); try { await build(e); } catch (err) { console.warn("game: street tile", e.key, err); } }
      if (queue.length) (i >= 0 ? pump() : setTimeout(pump, 500));
    });
  }
  async function select(mx, my) {
    busy = true;
    try {
      manP ??= D.loadManifest();
      const m = await manP, z = m.tiling.z, H = m.tiling.half_m;
      const sel = D.select(mx, my, R.r, z), want = new Set(sel.map((s) => `${s.x}/${s.y}`));
      const s = (2 * H) / M_, away = (e) => Math.hypot(Math.max(e.x * s - mx, 0, mx - (e.x + 1) * s), Math.max(e.y * s - my, 0, my - (e.y + 1) * s));
      for (const e of [...tiles.values()]) if (!want.has(e.key) && away(e) > R.r * 1.3) retire(e);
      for (let i = queue.length - 1; i >= 0; i--) if (!tiles.has(queue[i].key)) queue.splice(i, 1);
      const h = o.half();
      await Promise.all(sel.map(async ({ x, y, d }) => {
        const key = `${x}/${y}`;
        if (tiles.has(key)) { tiles.get(key).d = d; return; }
        const [ox, oy] = centre(x, y, H);
        if (h && Math.abs(ox) + H <= h && Math.abs(oy) + H <= h) return; // (wholly inside the scene square)
        const T = await D.getTile(x, y).catch(() => null);
        if (!T || dead || tiles.has(key)) return;
        const e = { key, x, y, ox, oy, T, d, built: false };
        tiles.set(key, e); queue.push(e);
      }));
      rects(); pump();
    } catch (e) { if (!String(e).includes("streets.json")) console.warn("game: street detail", e); }
    busy = false;
  }
  /** Each frame (stream.update): select again after moving 1 map unit (walking / driving only: not at speed). */
  function update(mx, my, how) {
    if (dead) return;
    const f = frame(), k = `${f.x},${f.y}`;
    if (k !== frameKey) { frameKey = k; for (const e of [...tiles.values()]) retire(e); queue.length = 0; last = null; rects(); } // (a new scene: its square and base)
    if (how !== "walk") return;
    if (!busy && (!last || Math.hypot(mx - last[0], my - last[1]) > 1)) { last = [mx, my]; select(mx, my); }
    const wl = o.look?.()?.[MAT.SHOP]?.emissiveIntensity; // the scene's night lights
    if (wl != null) for (const k2 of [MAT.SHOP, MAT.PLAIN, MAT.HOUSE, MAT.APT, MAT.GLASS]) mats[k2].emissiveIntensity = wl;
  }
  const at = (X, Y, r = 0) => { const out = []; for (const e of tiles.values()) if (e.plan && Math.abs(X - e.ox) <= e.T.half_m + r && Math.abs(Y - e.oy) <= e.T.half_m + r) out.push(e); return out; };
  /** A street tile's building (mapped, ML kept, or a neighbour's) within r of frame point (X, Y). */
  function hit(X, Y, r = 0.4) { for (const e of at(X, Y, r)) if (e.plan.space.hit(X - e.ox, Y - e.oy, r)) return true; return false; }
  /** The nearest drivable street (classes 0–4) within d m: a graph hit as core/graph near() gives it, in frame metres. */
  function nearRoad(X, Y, d = 9) {
    let best = null;
    for (const e of at(X, Y, d)) {
      if (!e.plan.core) continue;
      e.drive ??= buildGraph([], { core: decodeRoads(D.shiftDoc(e.plan.core, e.ox, e.oy), (c) => c <= 4) });
      const n = e.drive.near(X, Y, d);
      if (n && (!best || n.d < best.d)) best = n;
    }
    return best;
  }
  /** The tiles' traffic near (px, py) (frame metres) at time t: each tile's shared sim (opened within R.sim, closed past
   *  1.3 ×), its agents inside the tile (faded over 20 m at its edges) moved into the frame, appended to out. */
  const pool = [];
  function agents(px, py, t, budget, obstacles, out, r = Infinity) {
    let ns = 0, na = 0;
    for (const e of tiles.values()) {
      if (!e.plan?.core) continue;
      const H = e.T.half_m, d = Math.max(Math.abs(px - e.ox) - H, Math.abs(py - e.oy) - H, 0);
      if (!e.sim && d < R.sim * M_) e.sim = createSharedSim({ scene: `st:${e.key}`, doc: e.plan.core, half: H });
      else if (e.sim && d > R.sim * M_ * 1.3) { e.sim.close(); e.sim = null; }
      if (!e.sim) continue;
      ns++;
      if (!e.sim.advance(t, budget, obstacles.map((b) => ({ ...b, x: b.x - e.ox, y: b.y - e.oy })))) continue;
      const hole = holeOf(e.ox, e.oy, H), base = (hashStr(e.key) % 997) * 1e7;
      for (const a of e.sim.agents) {
        const edge = H - Math.max(Math.abs(a.x), Math.abs(a.y));
        if (edge <= 0 || (hole && a.x > hole[0] && a.x < hole[2] && a.y > hole[1] && a.y < hole[3]) || Math.abs(a.x + e.ox - px) > r || Math.abs(a.y + e.oy - py) > r) continue;
        const b = pool[na] || (pool[na] = {}); // (reused objects: no garbage per frame)
        b.id = base + a.id; b.kind = a.kind; b.group = a.group; b.x = a.x + e.ox; b.y = a.y + e.oy; b.h = a.h; b.v = a.v; b.len = a.len; b.alpha = a.alpha * Math.min(1, edge / 20);
        out.push(b); na++;
      }
    }
    stats.sims = ns; stats.agents = na;
  }
  function dispose() {
    dead = true; queue.length = 0;
    for (const e of [...tiles.values()]) retire(e);
    DET.uDetN.value = 0;
    for (const m of ownMats) m.dispose();
    for (const k of kinds) { k.map.dispose(); k.lit.dispose(); }
    rtex.dispose(); things.pole.dispose(); things.lamp.dispose(); things.trees.forEach((t) => t.dispose());
    root.removeFromParent();
  }
  return { update, hit, nearRoad, agents, dispose, stats, root, get count() { return tiles.size; } };
}
