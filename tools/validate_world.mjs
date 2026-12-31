// node tools/validate_world.mjs [--scenes a,b] [--no-country | --only-country] [--no-streets | --only-streets [--all-streets | --streets-blocks N]] [--no-sim] [--legacy] [--json OUT] — the role-play's realism
// validator over every scene of the local archive (web/dev/game/*.pmtiles) and the country layer
// (web/dev/country/*.pmtiles). Counts, per scene, what must never happen (target 0 everywhere):
//   bRoad   buildings whose footprint reaches more than TOL into a drawn carriageway (the width the 3D draws)
//   bRail   … into a track bed;   bWater  … into water (lakes, rivers, the sea of an island scene);
//   bB      pairs of buildings overlapping by more than TOL;
//   props   street trees, poles, lamps, park trees, shop-front things, market stalls on a carriageway / in a building
//           / in water (world/place.js, the code the 3D runs);
//   spawn   sim vehicles in a building or water, walkers / animals on a carriageway, in a building or in water,
//           parked vehicles in a building or in the traffic lanes, boats out of the water;
//   house   country-layer houses on a road / rail line of their tile or on a ride's way (travel.json rail/road legs);
//   life    the country layer's regional life (countrylife.js) and the sea's vessels (planSea) through core/rules.js
//           (offCarriageway, offBuildings, landOnLand, vesselOnWater, inSeason: the one rule set of both views);
//   streets C14 street tiles (detail/tiles.js): the same building, prop and sim-vehicle checks over blocks of 3 × 3 tiles.
// --legacy: the placement before world/streets.js + place.js (the before numbers). tests/test_validate_world.py runs
// it and checks the thresholds.
import { readFileSync, existsSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { configure, listCities, loadCity, loadRelief } from "../web/js/ext/game/cities.js";
import * as K from "../web/js/ext/game/country.js";
import { createSpace, segGrid, segDist, segPoly, inRing, ringDist, polyGrid, levelRoads, widthOf, ROAD_W, SIDEWALK } from "../web/js/core/space.js";
import { decodeRoads } from "../web/js/core/roads.js";
import { buildGraph } from "../web/js/core/graph.js";
import { rng } from "../web/js/core/util.js";
import { buildings as geomBuildings, roadIndex } from "../web/js/ext/game/geom.js";
import { furniture, frontProps, stalls, hk, FRONT_R, frontDiscs, frontOrder, bodyDiscs, TRUNK_R, POST_R } from "../web/js/ext/game/world/place.js";
import { fitScene } from "../web/js/ext/game/world/streets.js";
import { simChecks, spawnChecks, feetChecker, SIZE, parkedPlan, graphOf } from "./validate_sim.mjs";
import { heightAt as terrainAt, terrainOf } from "../web/js/ext/game/logic.js";
import { fitStreets, streetHeights } from "../web/js/ext/game/world/heights.js";
import { noBuildingOverlap, pointChecks, check as checkRules, thingProbe, noOverlap } from "../web/js/core/rules.js";

const WEB = fileURLToPath(new URL("../web/", import.meta.url));
const BASE = "http://127.0.0.1:8765/";
const args = process.argv.slice(2), opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const TOL = 0.3; // m: what counts as an overlap (footprints are simplified to 1 m)
const fakeFetch = async (u, o = {}) => {
  const p = new URL(u).pathname.slice(1);
  if (!existsSync(WEB + p)) return new Response("no", { status: 404 });
  const body = readFileSync(WEB + p), m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || "");
  return m ? new Response(body.subarray(+m[1], +m[2] + 1), { status: 206 }) : new Response(body);
};

const bbox = (r, from) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = from; i + 1 < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); y0 = Math.min(y0, r[i + 1]); y1 = Math.max(y1, r[i + 1]); } return [x0, y0, x1, y1]; };

// buildings on a railway that belong there (a bridge's piers, a shed the track runs into): counted apart, each with its reason
const OVER_RAIL = JSON.parse(readFileSync(new URL("../data/over-rail.json", import.meta.url))).rows;
/** Polygons (rings from `from`) reaching more than TOL into a buffered segment grid → {n, worst: [{depth, x, y}]}. */
function polysInto(rings, from, grid, most = 5) {
  let n = 0;
  const worst = [];
  for (const r of rings) {
    const [x0, y0, x1, y1] = bbox(r, from), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rad = Math.hypot(x1 - x0, y1 - y0) / 2;
    let depth = 0;
    grid.visit(cx, cy, rad, (s) => { const d = s[4] - segPoly(s, r, from); if (d > depth) depth = d; });
    if (depth > TOL) { n++; worst.push({ depth: +depth.toFixed(2), x: Math.round(cx), y: Math.round(cy) }); }
  }
  return { n, worst: worst.sort((a, b) => b.depth - a.depth).slice(0, most) };
}
/** Pairs of buildings overlapping by more than TOL (a vertex of one that deep inside the other). */
const overlapPairs = (rings) => noBuildingOverlap(rings, TOL); // (core/rules.js)
/** Buildings reaching into water: a vertex more than TOL inside a water polygon (not on an island) or a river. */
const LEAST_M2 = 2; // (shore_houses.py LEAST: under it a house is neither put on posts nor counted; printed beside)
function intoWater(rings, C, sp) {
  const water = polyGrid(C.water || []), land = polyGrid(C.land || []), sea = C.base === "sea";
  let n = 0, under = 0;
  const worst = [];
  // square metres of the ring over water, counted as the builder does (pipeline/build/shore_houses.py over_water): up to `most`
  const wetM2 = (r, most) => {
    const R = r.slice(2), xs = R.filter((_, i) => !(i % 2)), ys = R.filter((_, i) => i % 2), one = polyGrid([R]);
    let a = 0;
    for (let y = Math.floor(Math.min(...ys)) + 0.5; y < Math.max(...ys) && a < most; y++) {
      for (let x = Math.floor(Math.min(...xs)) + 0.5; x < Math.max(...xs) && a < most; x++) {
        if (one.inside(x, y) >= 0 && land.inside(x, y) < 0 && (sea || water.inside(x, y) >= 0 || sp.rivers.clear(x, y, 1) < 0)) a++;
      }
    }
    return a;
  };
  for (const r of rings) {
    if (r.posts) continue; // (seen there by OpenStreetMap or Google's raster: it stands over the water on posts, geom.js massing)
    let depth = 0;
    for (let i = 2; i + 1 < r.length; i += 2) {
      const x = r[i], y = r[i + 1];
      const onLand = land.inside(x, y);
      if (sea && onLand < 0) { depth = Math.max(depth, 99); continue; }
      const w = water.inside(x, y);
      if (w >= 0 && onLand < 0) depth = Math.max(depth, ringDist(C.water[w], x, y));
      const rv = -sp.rivers.clear(x, y, 1);
      if (rv > 0 && onLand < 0) depth = Math.max(depth, rv);
    }
    if (depth <= TOL) continue;
    if (wetM2(r, LEAST_M2) < LEAST_M2) { under++; continue; }
    n++; worst.push({ depth: +Math.min(depth, 99).toFixed(2), x: Math.round(r[2]), y: Math.round(r[3]) });
  }
  return { n, under, worst: worst.sort((a, b) => b.depth - a.depth).slice(0, 5) };
}

// point things on a carriageway / in a building / in water: core/rules.js pointChecks

const P3 = (a) => a.map(() => [1, 1, 1]);
const PAL = { POTC: P3([0, 0, 0, 0, 0, 0]), SIGNC: P3([0, 0, 0, 0, 0, 0, 0, 0]), STOOLC: P3([0, 0, 0, 0]), MOTOC: P3([0, 0, 0]) }; // (MOTOC: the shops' bikes too)

// the placement rules before this stream (world.js along2 and the kit house fronts: the distance to the nearest centre
// line only), kept to report the before numbers (--legacy)
import { pathOf, along } from "../web/js/ext/game/logic.js";
function legacyFurniture(C, rows, sp, roadD) {
  const r = rng(7), half = C.half_m, trees = [], poles = [], lamps = [], o3 = [0, 0, 0];
  const { scatter } = GEOM;
  for (const [x, y] of scatter(C.parks || [], 180, 1400, r)) trees.push([x, y]);
  const along2 = (cls, every, side, cap, fn, dry = true) => {
    let n = 0;
    for (const row of rows) {
      if (!cls.includes(row[0])) continue;
      const p = pathOf(row, 1), w = ROAD_W[row[0]] / 2;
      for (let s = every / 2; s < p.len && n < cap; s += every) {
        along(p, s, o3);
        for (const sd of side) {
          const x = o3[0] + Math.sin(o3[2]) * (w + 1.6) * sd, y = o3[1] - Math.cos(o3[2]) * (w + 1.6) * sd;
          if (Math.abs(x) > half - 4 || Math.abs(y) > half - 4 || sp.hit(x, y, 1.2) || roadD(x, y) < w - 0.5 || (dry && sp.wet(x, y))) continue;
          fn(x, y); n++;
        }
      }
    }
  };
  along2([1, 2, 3, 4], 16, [1, -1], 2400, (x, y) => trees.push([x, y]));
  along2([2, 3, 4], 32, [1], 1600, (x, y) => poles.push([x, y]));
  along2([0, 1, 2], 38, [-1], 900, (x, y) => lamps.push([x, y]), false);
  return { trees, poles, lamps };
}
function legacyFront(o, sp, roadD) {
  const res = [], Lf = Math.hypot(o.bx - o.ax, o.by - o.ay), fx = Math.sin(o.yaw), fz = Math.cos(o.yaw);
  const mx = (o.ax + o.bx) / 2, my = (o.ay + o.by) / 2, ux = (o.bx - o.ax) / Lf, uy = (o.by - o.ay) / Lf, nx = fx, ny = -fz;
  const put = (name, a, out) => { const x = mx + ux * a + nx * out, y = my + uy * a + ny * out; if (roadD(x, y) > 3.4 && !sp.hit(x, y, 0.25) && !sp.wet(x, y)) res.push([name, x, y]); };
  const side = hk(o.k, 114) % 2 ? 1 : -1, edge = Lf / 2 - 0.45, v = hk(o.k, 110) % 100;
  if (v < 50) put(v < 34 ? "pot_plant" : "pot_tall", side * edge, 0.55);
  if (hk(o.k, 115) % 100 < 30) put("pot_plant", -side * edge, 0.5);
  if (hk(o.k, 111) % 100 < 32) put("sign_frame_v", -side * (edge - 0.1), 0.42);
  const st = hk(o.k, 112) % 100;
  if (st < 11) { put("stall_cart", side * 0.4, 1.7); put("stools_set", -side * 1.3, 1.9); }
  else if (st < 24) for (let s = 0; s < 3; s++) put("stool_plastic", -side * (0.3 + s * 0.55), 1.0 + (s % 2) * 0.35);
  return res;
}
import * as GEOM from "../web/js/ext/game/geom.js";
import { measuredIn } from "./measured_in.mjs";

async function scene(C0, core, measured = null) {
  const C = args.includes("--legacy") ? C0 : { ...C0, ...fitScene({ ...C0, coreRoads: core, measured }) }, rows = C.roads, sp = createSpace(C, { roads: rows }); // (the 3D's widths: the world core's lanes and width tags)
  const allB = (C.buildings || []).concat(C.buildings_ms || []);
  const out = { id: C.id, buildings: allB.length, roads: rows.length };
  out.bRoad = polysInto(allB, 2, sp.road);
  out.bRail = polysInto(allB, 2, sp.railGrid);
  out.bWater = intoWater(allB, C, sp);
  out.bB = overlapPairs(allB);
  // props (the 3D's placement code)
  const roadD = roadIndex(rows);
  const f = args.includes("--legacy") ? legacyFurniture(C, rows, sp, roadD) : furniture(C, rows, sp, rng(7));
  const kit = [];
  const half = C.half_m, tile = Math.max(500, (half * 2) / 6), tiles = new Map();
  for (const row of allB) { const k = `${Math.floor(row[2] / tile)},${Math.floor(row[3] / tile)}`; (tiles.get(k) || tiles.set(k, []).get(k)).push(row); }
  for (const t of tiles.values()) for (const o of geomBuildings(t, () => 0, { roadD, detail: false, blocks: false }).kit) kit.push(o);
  kit.sort(frontOrder); // (each shop's things keep off the earlier shops': the 3D's order, systems/kit.js fill)
  const fronts = args.includes("--legacy") ? kit.map((o) => legacyFront(o, sp, roadD)) : kit.map((o) => frontProps(o, sp, hk, PAL));
  const front = fronts.flat().map(([name, x, y]) => [x, y, FRONT_R[name] || 0.3, name]);
  out.props = pointChecks([...f.trees.map(([x, y]) => [x, y, 0.3, "tree"]), ...f.poles.map(([x, y]) => [x, y, 0.2, "pole"]), ...f.lamps.map(([x, y]) => [x, y, 0.15, "lamp"]),
    ...front, ...(args.includes("--legacy") ? (C.markets || []).flatMap((m) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [m.x + Math.cos((i / 8) * 6.283) * 8, m.y + Math.sin((i / 8) * 6.283) * 8])) : stalls(C, sp)).map(([x, y]) => [x, y, 0.9, "stall"])], sp, {});
  out.props.water -= f.lamps.filter(([x, y]) => sp.wet(x, y)).length; // (lamps light bridges)
  // feet: every placed agent on the streets the 3D draws, on the ground it draws them on: the town's true heights fitted to its streets, and the streets level across them (as world.js)
  // ponytail: no bridge decks here (junctions.test.mjs asks those, foot against deck); an agent on one is asked on the street under it
  const run = (g) => { for (;;) { const q = g.next(); if (q.done) return q.value; } }, T = terrainOf(C, run(fitStreets(await loadRelief(C0.id), C0.roads))), g0 = T.hasRelief ? (x, y) => terrainAt(T.ter, half, x, y) - T.base : () => 0;
  const own = T.hasRelief ? streetHeights(C0.roads, T.ter.doc) : null, V = T.hasRelief ? run(levelRoads(rows, g0, (r) => (widthOf(r) + SIDEWALK(r[0])) / 2, () => false, own && ((x, y) => { const h = own(x, y); return h == null ? null : h - T.base; }))) : { rows, ground: g0 };
  const fk = feetChecker(V.rows, { ground: V.ground, drawn: (c) => c <= 6, polys: [[C.parks, 0.05], [C.land, 0.16]], half });
  // one piece of ground, one thing: trunks, posts, the shops' front things, market stalls and parked vehicles (catalog
  // bodies) never reach into each other (world/place.js occupancy is what the placement asks; this counts independently)
  const bodies = [...f.trees.map(([x, y], i) => [x, y, TRUNK_R, `t${i}`, "trunk"]), ...f.poles.map(([x, y], i) => [x, y, POST_R, `p${i}`, "pole"]), ...f.lamps.map(([x, y], i) => [x, y, POST_R, `l${i}`, "lamp"]),
    ...(args.includes("--legacy") ? [] : fronts.flatMap((a, k) => a.flatMap((t) => frontDiscs(t).map((d) => [...d, `f${k}`, t[0]])))), ...(args.includes("--legacy") ? [] : stalls(C, sp)).map(([x, y], i) => [x, y, 0.9, `s${i}`, "stall"])];
  if (!args.includes("--legacy")) for (const p of parkedPlan(graphOf(C, core), sp)) for (const d of bodyDiscs(p.x, p.y, p.h, ...(SIZE(p.kind) || [0.7, 2]))) bodies.push([...d, p.id, `parked ${p.kind}`]);
  out.occupied = noOverlap(bodies);
  if (!args.includes("--no-sim")) { Object.assign(out, await spawnChecks(C, core, rows, sp, kit, fk.add), simChecks(C, core, rows, sp, args));
    out.feet = fk.result();
  }
  return out;
}

/** Country layer: houses on their tile's road / rail lines, or on a ride's way. */
async function country(man) {
  const cm = JSON.parse(readFileSync(WEB + "data/game/country.json"));
  const arc = WEB + cm.archive.dev_url;
  if (!existsSync(arc)) return null;
  const body = readFileSync(arc);
  K.configure({ base: BASE, host: "127.0.0.1", search: "", fetch: async (u, o = {}) => {
    const p = new URL(u).pathname.slice(1);
    if (p.endsWith(".json")) return new Response(readFileSync(WEB + p)); // (country.json, travel.json: the ride ways)
    const m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || "");
    return new Response(body.subarray(+m[1], +m[2] + 1), { status: 206 });
  } });
  await K.loadManifest();
  const M = K.M_PER_UNIT, s9 = K.side(9);
  // rides: the travel legs drawn as a way (rail bed 5 m, road strip 9 m), in metres (X = mx·200, Y = −my·200)
  const travel = JSON.parse(readFileSync(WEB + "data/game/travel.json"));
  const legs = travel.legs.filter((l) => l.mode === "rail" || l.mode === "road").map((l) => [l.mode === "rail" ? 0 : 1, ...l.path.flatMap((v, i) => [i % 2 ? -v * M : v * M])]);
  const rides = segGrid(legs, (r) => (r[0] ? 4.5 : 2.5), 200);
  const squares = man.cities.map((c) => [c.map.x * M, -c.map.y * M, c.half_m]);
  const z9 = cm.tiling.levels.find((l) => l.z === 9);
  const o = { tiles: 0, houses: 0, road: 0, rail: 0, ride: 0, edge: 0, worst: [] };
  // the drawn road / rail lines of a z9 tile in metres (cached: each tile is also its 8 neighbours' neighbour)
  const lineMemo = new Map();
  const linesOf = async (x, y) => {
    const k = `${x}/${y}`;
    if (!lineMemo.has(k)) {
      const t = await K.getTile(9, x, y);
      lineMemo.set(k, !t ? [] : K.buildTile(t, { x: 0, y: 0 }, { trees: false }).lines.filter((l) => (l.kind === 1 || l.kind === 2) && !(l.flags & 2)).map((l) => { const r = [l.kind === 1 ? [14, 10, 8][l.attr] || 8 : 4.5]; for (let i = 0; i < l.pts.length; i += 3) r.push(l.pts[i], l.pts[i + 1]); r.kind = l.kind; return r; }));
      if (lineMemo.size > 4000) lineMemo.delete(lineMemo.keys().next().value);
    }
    return lineMemo.get(k);
  };
  // every z9 tile of the archive: the ones with houses (the manifest does not list them: walk the tile set by the legs
  // and the scenes' surroundings would miss most; the pmtiles directory gives all)
  const { listTiles } = await import("./pmtiles_list.mjs"), tilesWithHouses = [];
  for (const [z, x, y] of await listTiles(body)) {
    if (z !== 9) continue;
    const t = await K.getTile(9, x, y);
    if (!t || !t.houses.x.length) continue;
    tilesWithHouses.push([x, y]);
    const b = K.buildTile(t, { x: 0, y: 0 }, { trees: false });
    o.tiles++;
    const lines = [];
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (const r of await linesOf(x + i, y + j)) { r.own = !i && !j; lines.push(r); } // (and the 8 neighbours' lines: a house by a tile edge)
    const lg = segGrid(lines, (r) => r[0] / 2);
    for (let i = 0; i < b.houses.length; i += 5) {
      const X = b.houses[i], Y = b.houses[i + 1], sz = b.houses[i + 3], a = b.houses[i + 4];
      if (squares.some(([sx, sy, h]) => Math.abs(X - sx) < h && Math.abs(Y - sy) < h)) continue; // (the diorama's own buildings there)
      o.houses++;
      const c = Math.cos(a), sn = Math.sin(a), hs = sz / 2, ring = [];
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) ring.push(X + (u * c + v * sn) * hs, Y + (-u * sn + v * c) * hs);
      for (const [g, what] of [[lg, null], [rides, "ride"]]) {
        let depth = 0, kind = 0, own = true;
        g.visit(X, Y, hs * 1.5, (s) => { const d = s[4] - segPoly(s, ring, 0); if (d > depth) { depth = d; kind = g === lg ? lines[s[5]].kind : 0; own = g !== lg || lines[s[5]].own; } });
        if (depth > TOL) {
          const k = what || (kind === 2 ? "rail" : "road");
          o[k]++;
          if (!own) o.edge++; // (of those: a neighbour tile's line)
          o.worst.push({ what: k, depth: +depth.toFixed(2), tile: `9/${x}/${y}`, X: Math.round(X), Y: Math.round(Y) });
        }
      }
    }
  }
  o.worst = o.worst.sort((a, b) => b.depth - a.depth).slice(0, 8);
  if (!args.includes("--no-life")) o.life = await countryLife(tilesWithHouses, linesOf, legs, squares);
  return o;
}

/** divworld: the country layer's regional life (countrylife.js planTile, what the 3D draws near the player) on a hash
 *  sample of the z9 tiles with houses (--life-tiles N, default 400), each planned around its centre: what stands on
 *  the land (crops, trees, houses, people, animals, stalls) must not reach a carriageway / track bed (its tile's and the
 *  8 neighbours' lines), water (a water land-use cell, a river or canal strip) or a house (the layer's houses and the
 *  regional ones); vehicles are on the land, not in a house or water; vessels only on water; water birds and flocks
 *  anywhere but a carriageway or a house. And the sea (planSea) at the same centres: every vessel on the sea or water.
 *  Exact geometry (segment distances, TOL), not the planner's grid. */
async function countryLife(list, linesOf, legs, squares) {
  const CL = await import("../web/js/ext/game/countrylife.js"), { hashStr } = await import("../web/js/core/util.js");
  const kit = JSON.parse(readFileSync(WEB + "assets/game/kit.json"));
  const env = await CL.loadEnv({ base: BASE + "data/", fetch: fakeFetch, kit });
  const M = K.M_PER_UNIT, s9 = K.side(9), ms = Date.parse(opt("--life-time") || "2026-12-15T02:00:00Z");
  const RL = await import("../web/js/core/rules.js"), mon = new Date(ms + 7 * 3.6e6).getUTCMonth() + 1;
  const o = { tiles: 0, items: 0, kinds: 0, land: 0, sea: 0, ...Object.fromEntries(RL.RULES.map((r) => [r.name, 0])), byDomain: {}, worst: [] };
  const kinds = new Set();
  const pickN = +(opt("--life-tiles") || 400);
  const sample = list.sort((a, b) => hashStr(a.join()) - hashStr(b.join())).slice(0, pickN);
  const clsAt = async (mx, my) => { for (const z of [9, 7, 5]) { const s = K.side(z), t = await K.getTile(z, Math.floor(mx / s), Math.floor(my / s)); if (t) { const c = t.G / s; return t.cls[Math.min(t.G - 1, Math.floor((my - t.y * s) * c)) * t.G + Math.min(t.G - 1, Math.floor((mx - t.x * s) * c))]; } } return 0; };
  const bad = (k, it, X, Y, d) => { o[k] = (o[k] || 0) + 1; if (o.worst.length < 400) o.worst.push({ what: k, id: it.id, depth: +d.toFixed(2), X: Math.round(X), Y: Math.round(Y) }); };
  // and the coast: each seaport and fishing harbour (flows.json) as a centre of the sea check only
  const flows = JSON.parse(readFileSync(WEB + "data/flows.json")), coast = [...flows.ports, ...flows.fishing].map((p) => [p.x, p.y]);
  for (const [x, y, isCoast] of [...sample, ...coast.map(([cx, cy]) => [cx, cy, true])]) {
    const t = isCoast ? null : await K.getTile(9, x, y);
    if (!t && !isCoast) continue;
    const x0 = isCoast ? 0 : x * s9, y0 = isCoast ? 0 : y * s9, cx = isCoast ? x : x0 + s9 / 2, cy = isCoast ? y : y0 + s9 / 2;
    if (!isCoast) {
    const plan = CL.planTile(t, env, { ms, near: [cx, cy] });
    o.tiles++;
    // the tile's and its neighbours' roads / rails (validator metres: X = mx·M, Y = −my·M), its rivers and canals, its houses
    const lines = [];
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (const r of await linesOf(x + i, y + j)) lines.push(r);
    const lg = segGrid(lines, (r) => r[0] / 2), q = (s9 / 65535) * M, wl = [];
    for (const l of t.lines) if ((l.kind === 3 || l.kind === 4) && !(l.flags & 2)) { const r = [l.kind === 3 ? l.attr || 20 : 6]; for (let i = 0; i < l.xy.length; i += 2) r.push(x0 * M + l.xy[i] * q, -(y0 * M + l.xy[i + 1] * q)); wl.push(r); }
    const wg = segGrid(wl, (r) => r[0] / 2);
    const hsx = [];
    for (let k = 0; k < t.houses.x.length; k++) hsx.push([x0 * M + t.houses.x[k] * q, -(y0 * M + t.houses.y[k] * q), t.houses.size[k] * Math.SQRT1_2, k]);
    const depthIn = (g, X, Y, r) => { let d = 0; g.visit(X, Y, r + 2, (s) => { const v = s[4] + r - segDist(X, Y, s[0], s[1], s[2], s[3]); if (v > d) d = v; }); return d; };
    for (const it of plan.items) {
      const X = x0 * M + it.x, Y = -(y0 * M + it.y);
      if (squares.some(([sx, sy, h]) => Math.abs(X - sx) < h && Math.abs(Y - sy) < h)) continue; // (the diorama's own world there)
      o.items++; kinds.add(it.id);
      const dom = it.id.split(".")[0]; o.byDomain[dom] = (o.byDomain[dom] || 0) + 1;
      const r = it.cat === "road" ? 0.8 : it.r, mx = X / M, my = -Y / M;
      const road = depthIn(lg, X, Y, r), river = depthIn(wg, X, Y, r), wetCls = [0, 1].includes(await clsAt(mx, my));
      let house = 0;
      if (it.house == null) for (const [hx, hy, hr, k] of hsx) if ( Math.abs(hx - X) < hr + r + 1 && Math.abs(hy - Y) < hr + r + 1) house = Math.max(house, hr + r - Math.hypot(hx - X, hy - Y));
      if (it.cat === "land") o.land++;
      // ground contact: its base against the drawn terrain under it (the mesh's own triangles, computed here apart
      // from the planner): flora, structures and houses against the lowest ground under what stands on it (a tree's trunk and roots, else
      // its whole footprint), a stand of many stems (it.lean: its rise per metre) along its slope; the rest the centre's
      const tri = (x, y) => { const G = t.G, c = G / (s9 * M), fx = Math.min(Math.max(x * c, 0), G - 1e-6), fy = Math.min(Math.max(y * c, 0), G - 1e-6), i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, P = G + 1, h = t.h;
        const A = h[j * P + i], B = h[j * P + i + 1], C = h[(j + 1) * P + i], D = h[(j + 1) * P + i + 1]; return (u + v <= 1 ? A + u * (B - A) + v * (C - A) : D + (1 - u) * (C - D) + (1 - v) * (B - D)) / 10; };
      const [gx, gy] = it.lean || [0, 0], F = it.r * CL.footOf(it.id) /* (the trunks as the models have them, not the crown: countrylife.js FEET) */, plate = it.id === "flora.tree.mangrove_clump" ? 0.04 * it.r : 0; // (its plate of mud lies under the ground)
      // the lowest place: on ground of flat triangles it is a corner of them, a point of the rim on one of their edges, or the rim's lowest point in one of them
      let foot = tri(it.x, it.y); if (/^(flora|structure|building|animal\.land|person)\./.test(it.id)) {
        const c = (s9 * M) / t.G, look = (u, v) => { const l = Math.hypot(u, v); if (l > F + 1e-9) return; foot = Math.min(foot, tri(it.x + u, it.y + v) - gx * u - gy * v); }, rim = (nx, ny, d) => { const w = F * F - d * d; if (w < 0) return; const s = Math.sqrt(w); for (const q of [s, -s]) look((nx * d - ny * q) * (1 - 1e-9), (ny * d + nx * q) * (1 - 1e-9)); };
        const i0 = Math.floor((it.x - F) / c), i1 = Math.floor((it.x + F) / c), j0 = Math.floor((it.y - F) / c), j1 = Math.floor((it.y + F) / c);
        for (let i = i0; i <= i1 + 1; i++) for (let j = j0; j <= j1 + 1; j++) look(i * c - it.x, j * c - it.y);
        for (let i = i0; i <= i1 + 1; i++) rim(1, 0, i * c - it.x); for (let j = j0; j <= j1 + 1; j++) rim(0, 1, j * c - it.y); for (let k = i0 + j0; k <= i1 + j1 + 2; k++) rim(Math.SQRT1_2, Math.SQRT1_2, (k * c - it.x - it.y) * Math.SQRT1_2);
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const f of [0.25, 0.75]) { const x = (i + f) * c, y = (j + f) * c, a = tri(x + 1, y) - tri(x, y) - gx, b = tri(x, y + 1) - tri(x, y) - gy, l = Math.hypot(a, b); if (l > 1e-9) look((-a / l) * F, (-b / l) * F); }
      }
      const ground = it.cat === "road" ? null : it.z + plate - Math.max(foot, it.cat === "water" ? 0 : -Infinity);
      for (const v of RL.check({ id: it.id, cat: it.cat, road, water: river, wet: wetCls || river > TOL, house, month: mon, ground, fly: it.fly })) bad(v.rule, it, X, Y, v.depth);
    }
    }
    // the sea around: the finest archive tile's land use (as the 3D's built tiles), then every hull's points checked on a
    // 4 m finer ring as well (a hull reaching land between the planner's five points)
    const R = 20, tl = [];
    for (const z of [9, 7, 5]) { const s = K.side(z); for (let j = Math.floor((cy - R - 2) / s); j <= Math.floor((cy + R + 2) / s); j++) for (let i = Math.floor((cx - R - 2) / s); i <= Math.floor((cx + R + 2) / s); i++) { const tt = await K.getTile(z, i, j); if (tt) tl.push(tt); } }
    const waterAt = (mx, my) => { let b = null; for (const tt of tl) if ((!b || tt.z > b.z) && mx >= tt.x * tt.side && my >= tt.y * tt.side && mx < (tt.x + 1) * tt.side && my < (tt.y + 1) * tt.side) b = tt; if (!b) return true; const c = b.G / b.side; return [0, 1].includes(b.cls[Math.min(b.G - 1, Math.floor((my - b.y * b.side) * c)) * b.G + Math.min(b.G - 1, Math.floor((mx - b.x * b.side) * c))]); };
    for (const v of CL.planSea(env, cx, cy, ms, { waterAt, range: R })) {
      o.sea++; kinds.add(v.id);
      const sz = kit.assets[v.model]?.size || [2, 2, 2], s = Math.sin(v.yaw), c = Math.cos(v.yaw);
      const hull = [];
      for (let u = -1; u <= 1; u += 0.25) for (const w of [-1, 0, 1]) { const l = (u * sz[2]) / 2 / M, b2 = (w * sz[0]) / 2 / M; hull.push(waterAt(v.mx + s * l + c * b2, v.my + c * l - s * b2)); }
      for (const x of RL.check({ id: v.id, cat: "water", wet: waterAt(v.mx, v.my), hull, month: mon })) bad(x.rule, { id: v.id }, v.mx * M, -v.my * M, x.depth);
    }
  }
  o.kinds = kinds.size;
  o.worst = o.worst.sort((a, b) => (b.depth || 0) - (a.depth || 0)).slice(0, 12);
  return o;
}

/** → (x, y, side) → the country's 8 × 8 land classes under a street square, rows from the north (null: no country archive here). */
async function countryCells() {
  const arc = WEB + JSON.parse(readFileSync(WEB + "data/game/country.json")).archive.dev_url;
  if (!existsSync(arc)) return null;
  const body = readFileSync(arc);
  K.configure({ base: BASE, host: "127.0.0.1", search: "", fetch: async (u, o = {}) => {
    const p = new URL(u).pathname.slice(1), m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || "");
    return p.endsWith(".json") ? new Response(readFileSync(WEB + p)) : new Response(body.subarray(+m[1], +m[2] + 1), { status: 206 });
  } });
  await K.loadManifest();
  const s = K.side(9), at = async (mx, my) => { const t = await K.getTile(9, Math.floor(mx / s), Math.floor(my / s)); if (!t) return null; const c = t.G / s; return t.cls[Math.min(t.G - 1, Math.floor((my - t.y * s) * c)) * t.G + Math.min(t.G - 1, Math.floor((mx - t.x * s) * c))]; };
  return (x, y, S) => Promise.all(Array.from({ length: 64 }, (_, i) => at((x + ((i % 8) + 0.5) / 8) * S, (y + (Math.floor(i / 8) + 0.5) / 8) * S)));
}

/** C14 street tiles (detail/tiles.js plans, what the 3D draws): blocks of 3 × 3 neighbouring tiles put together in one
 *  frame, so a clash across a tile edge counts: drawn buildings into drawn carriageways / track beds / water, building
 *  pairs overlapping, street furniture and land-use trees on a carriageway / in a building / in water, and each centre
 *  tile's shared sim vehicles (at T0) in a building or in water. --streets-blocks N (default 120, hash-sampled, plus the
 *  block at each scene square's east edge) or --all-streets. */
async function streets(man) {
  const D = await import("../web/js/ext/game/detail/tiles.js");
  const sm = JSON.parse(readFileSync(WEB + "data/game/streets.json")), arc = WEB + sm.archive.dev_url;
  if (!existsSync(arc)) return null;
  const body = readFileSync(arc), { listTiles } = await import("./pmtiles_list.mjs");
  D.configure({ base: BASE, host: "127.0.0.1", search: "", fetch: async (u, o = {}) => {
    const p = new URL(u).pathname.slice(1);
    if (p.endsWith(".json")) return new Response(readFileSync(WEB + p));
    const m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || "");
    return new Response(body.subarray(+m[1], +m[2] + 1), { status: 206 });
  } });
  const box = opt("--streets-box")?.split(",").map(Number) || [0, 1e9, 0, 1e9]; // (x0,x1,y0,y1: one province's squares)
  const have = new Set((await listTiles(body)).filter(([, x, y]) => x >= box[0] && x < box[1] && y >= box[2] && y < box[3]).map(([, x, y]) => `${x}/${y}`)), S = sm.tiling.side, H = sm.tiling.half_m;
  const { hashStr } = await import("../web/js/core/util.js"), { createWorldSim } = await import("../web/js/core/sim.js"), { T0 } = await import("./validate_sim.mjs");
  let centres = [...have].map((k) => k.split("/").map(Number)).filter(([x, y]) => x % 3 === 1 && y % 3 === 1);
  const fixed = man.cities.map((c) => [3 * Math.floor((c.map.x + (c.half_m + H) / 200) / S / 3) + 1, 3 * Math.floor(c.map.y / S / 3) + 1]).filter(([x, y]) => have.has(`${x}/${y}`));
  if (!args.includes("--all-streets")) centres = [...fixed, ...centres.sort((a, b) => hashStr(`${a}`) - hashStr(`${b}`)).slice(0, +(opt("--streets-blocks") || 120))];
  const rules = await D.loadRules(), { drawnFeet } = await import("./drawn_feet.mjs"), land = await countryCells(), drawn = land ? { tiles: 0, n: 0, dryOnWater: 0, wetOnLand: 0, worst: [] } : null;
  const o = { rules: {}, ruleWorst: {}, nature: {}, things: 0, blocks: 0, tiles: 0, buildings: 0, km: 0, props: 0, agents: 0, bRoad: 0, bRail: 0, bRailNamed: 0, bWater: 0, bWaterUnder: 0, bPosts: 0, bB: 0, pRoad: 0, pBuilding: 0, pWater: 0, vInBuilding: 0, vInWater: 0, ms: 0, worst: [] };
  const seen = new Set();
  for (const [cx, cy] of centres) {
    if (seen.has(`${cx}/${cy}`)) continue;
    seen.add(`${cx}/${cy}`); if (seen.size % 10 === 0) console.error(`${seen.size} of ${centres.length} blocks: ${o.agents} vehicles, ${o.vInBuilding} in a house, ${o.vInWater} in water`);
    const B = { half_m: 3 * H, buildings: [], buildings_ms: [], water: [], land: [], holes: true, rivers: [], rail: [] }, roads = [], pts = [], things = [];
    const sh = (r, from, dx, dy) => { const q = r.slice(); for (let i = from; i + 1 < q.length; i += 2) { q[i] += dx; q[i + 1] += dy; } if (r.w != null) q.w = r.w; if (r.posts) q.posts = true; return q; };
    let centre = null;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const T = await D.getTile(cx + i, cy + j);
      if (!T) continue;
      const p = D.plan(T, { clsAt: () => 4, rules }), dx = i * 2 * H, dy = -j * 2 * H;
      if (land) { // (what is drawn against what the feet feel, with the country's true cells and the sea islands' outlines, as the 3D opens the square)
        const cls = await D.shoreCells(await land(cx + i, cy + j, S), cx + i, cy + j, H, 0), f = drawnFeet({ ...p, T, half: H, rivers: T.rivers || [], all: p.all || p.buildings.concat(p.ms), coast: cls.some((c) => !(c > 0)) ? await D.coastIn(cx + i, cy + j, H) : [] }, cls, H);
        drawn.tiles++; for (const k of ["n", "dryOnWater", "wetOnLand"]) drawn[k] += f[k];
        if (f.at.length) drawn.worst.push({ tile: `${cx + i}/${cy + j}`, dryOnWater: f.dryOnWater, wetOnLand: f.wetOnLand, at: f.at[0] });
      }
      for (const t of p.things?.pts || []) things.push([t[0], t[1] + dx, t[2] + dy, t[3], t[4], t[5]]);
      for (const k in p.stats.nature || {}) o.nature[k] = (o.nature[k] || 0) + p.stats.nature[k];
      o.tiles++; o.buildings += p.buildings.length + p.ms.length; o.ms += p.ms.length; o.km += p.stats.km;
      for (const r of p.buildings.concat(p.ms)) B.buildings.push(sh(r, 2, dx, dy));
      for (const r of p.roads) roads.push(sh(r, 1, dx, dy));
      for (const r of p.water || []) B.water.push(sh(r, 0, dx, dy)); // (each tile's own square: detail/tiles.js ownRings, as the 3D draws and plants)
      for (const r of p.land || []) B.land.push(sh(r, 0, dx, dy));
      for (const r of T.rivers || []) B.rivers.push(sh(r, 1, dx, dy));
      for (const r of T.rail || []) B.rail.push(sh(r, 1, dx, dy));
      for (const [x, y] of p.furniture.trees) pts.push([x + dx, y + dy, 0.3, "tree"]);
      for (const [x, y] of p.furniture.poles) pts.push([x + dx, y + dy, 0.2, "pole"]);
      for (const [x, y] of p.furniture.lamps) pts.push([x + dx, y + dy, 0.15, "lamp"]);
      for (const [x, y] of p.trees) pts.push([x + dx, y + dy, 1.0, "land tree"]);
      for (let q = 0; q + 4 < (p.life?.length || 0); q += 5) pts.push([p.life[q] + dx, p.life[q + 1] + dy, p.life[q + 4], "life slot"]); // (divworld: a crop plot, stand, pond or herd of radius r)
      if (!i && !j) centre = { T, p };
    }
    o.blocks++;
    const sp = createSpace(B, { roads }), rings = B.buildings, n0 = o.worst.length;
    const add = (k, r, why) => { o[k] += r.n; for (const w of r.worst) o.worst.push({ why, tile: `${cx}/${cy}`, ...w }); };
    add("bRoad", polysInto(rings, 2, sp.road), "building/road"); const rl = polysInto(rings, 2, sp.railGrid, Infinity), there = OVER_RAIL.filter((e) => e.block === `${cx}/${cy}`);
    const apart = rl.worst.filter((w) => there.some((e) => Math.hypot(e.x - w.x, e.y - w.y) <= 2));
    o.bRailNamed += apart.length; add("bRail", { n: rl.n - apart.length, worst: rl.worst.filter((w) => !apart.includes(w)).slice(0, 5) }, "building/rail");
    const wetOnes = intoWater(rings.filter((r) => !r.posts), B, sp);
    add("bWater", wetOnes, "building/water"); o.bWaterUnder += wetOnes.under; o.bPosts += intoWater(rings.filter((r) => r.posts), B, sp).n; // (on posts: counted, no cap)
    add("bB", overlapPairs(rings), "building/building");
    for (const t of things) for (const v of checkRules(thingProbe(t, sp))) { // (core/rules.js: the same list as every view)
      o.rules[v.rule] = (o.rules[v.rule] || 0) + 1;
      if ((o.ruleWorst[v.rule] = (o.ruleWorst[v.rule] || 0) + 1) <= 3) o.worst.push({ rule: v.rule, what: t[0], tile: `${cx}/${cy}`, x: Math.round(t[1]), y: Math.round(t[2]), depth: v.depth });
    }
    o.things += things.length;
    const pc = pointChecks(pts, sp, {});
    pc.water -= pts.filter(([x, y, , w]) => w === "lamp" && sp.wet(x, y)).length; // (lamps light bridges, as in the scenes)
    o.props += pts.length; o.pRoad += pc.road; o.pBuilding += pc.building; o.pWater += pc.water;
    for (const [x, y, , w] of pts) if (w !== "lamp" && sp.wet(x, y)) (o.pWaterBy ||= {})[w] = (o.pWaterBy[w] || 0) + 1;
    for (const w of pc.worst) o.worst.push({ tile: `${cx}/${cy}`, ...w });
    const fk = feetChecker(roads, { ground: () => 0.35, width: D.widthOf, base: -0.35, half: H }); // (detail/draw.js: the street layer LIFT over flat terrain here)
    for (const [x, y, , w] of pts) if (w !== "land tree") fk.add(w, x, y);
    if (centre?.p.core && !args.includes("--no-sim")) { // the centre tile's shared sim, as the 3D opens it
      const g = buildGraph([], { half: H, core: decodeRoads(centre.p.core, (c) => c <= 4) }), ws = createWorldSim(g, { scene: `st:${cx}/${cy}` });
      ws.advance(T0);
      const over = new Set(decodeRoads(centre.p.core).edges.filter((e) => e.flags & 24).map((e) => e.osm));
      for (const a of ws.agents) {
        if (Math.max(Math.abs(a.x), Math.abs(a.y)) > H) continue; // (drawn only inside its tile)
        o.agents++; fk.add("vehicle", a.x, a.y);
        const e = ws.sim?.agents?.find((q) => q.id === a.id)?.e;
        if (sp.hit(a.x, a.y, a.group === "bike" ? 0.35 : 0.9)) { o.vInBuilding++; o.worst.push({ what: "vehicle", why: "building", tile: `${cx}/${cy}`, x: Math.round(a.x), y: Math.round(a.y) }); }
        if (!e?.layer && !over.has(e?.osm) && sp.wet(a.x, a.y)) { o.vInWater++; o.worst.push({ what: "vehicle", why: "water", tile: `${cx}/${cy}`, x: Math.round(a.x), y: Math.round(a.y) }); }
      }
    }
    const fr = fk.result(); o.feet = (o.feet || 0) + fr.n; o.feetLow = (o.feetLow || 0) + fr.low; o.feetHigh = (o.feetHigh || 0) + fr.high;
    for (const w of fr.worst.slice(0, 2)) o.worst.push({ why: "feet", tile: `${cx}/${cy}`, ...w });
    if (o.worst.length > n0 + 20) o.worst.length = n0 + 20;
  }
  if (drawn) { drawn.worst = drawn.worst.sort((a, b) => b.dryOnWater + b.wetOnLand - a.dryOnWater - a.wetOnLand).slice(0, 6); o.drawn = drawn; }
  o.km = Math.round(o.km);
  o.seams = await seams(man, D, sm);
  const by = {};
  for (const w of o.worst) (by[w.why] ||= []).push(w);
  o.worst = Object.values(by).flatMap((l) => l.sort((a, b) => (b.depth || 0) - (a.depth || 0)).slice(0, 4));
  return o;
}

/** Road continuity across each scene square's edge: the scene's road ends on its edge against the street tiles' road
 *  ends there (detail/tiles.js plan with the hole and the ends, as draw.js asks; the scene's frame: logic.js frameOf).
 *  → {ends, matched (a street road of the class within STITCH m, met), paired (its nearest street road met another
 *  scene end: two scene ways end there), unmatched, max (gap of the matched after stitching, m), raw: {max,
 *  p95} (before stitching: the frames alone), worst}. */
async function seams(man, D, sm) {
  const { frameOf, edgeEnds } = await import("../web/js/ext/game/logic.js");
  const H = sm.tiling.half_m, S = sm.tiling.side, o = { scenes: 0, ends: 0, matched: 0, paired: 0, unmatched: 0, max: 0, raw: { max: 0, p95: 0 }, worst: [], kerbs: { n: 0, max: 0, unmatched: [], noWidth: [], over: [] } }, raws = [];
  for (const c of man.cities) {
    const C = await loadCity(c.id, { prefer: "archive" }), f = frameOf(C), h = C.half_m;
    if (C.occupier_built) continue;
    const ends = [], rp = WEB + `data/core/roads/${c.id}.json`; // (in true metres each end with its drawn width: the kerbs meet too)
    const drawn = C.origin.m_deg && existsSync(rp) ? fitScene({ ...C, coreRoads: decodeRoads(JSON.parse(readFileSync(rp))) }).roads : C.roads || [];
    for (const [r, i] of edgeEnds(drawn, h)) ends.push([r[i], r[i + 1], r[0], r.w]);
    for (const e of ends) for (const o of ends) if (o[2] === e[2] && o[3] > e[3] && Math.hypot(o[0] - e[0], o[1] - e[1]) < 0.01) e[3] = o[3]; // (roads that part at the edge itself: the widest one's kerbs are seen there)
    if (!ends.length) continue;
    o.scenes++;
    const got = { st: [], raw: [] }, m0 = h / 200 + S; // (map units)
    for (let x = Math.floor((C.map.x - m0) / S); x <= Math.floor((C.map.x + m0) / S); x++) for (let y = Math.floor((C.map.y - m0) / S); y <= Math.floor((C.map.y + m0) / S); y++) {
      const T = await D.getTile(x, y);
      if (!T) continue;
      const ox = ((x + 0.5) * S - C.map.x) * 200, oy = (C.map.y - (y + 0.5) * S) * 200;
      const [e0, f0] = f.toL(ox, oy), [ax, ay] = f.toL(ox + 1, oy), [bx, by] = f.toL(ox, oy + 1), m = [ax - e0, bx - e0, ay - f0, by - f0, e0, f0];
      for (const [k, list] of [["st", ends], ["raw", []]]) {
        const p = D.plan({ ...T }, { hole: { h, m, ends: list } }), Hh = D.holeOf({ h, m });
        for (const r of p.roads) for (const i of [1, r.length - 2]) { const [X, Y] = Hh.f(r[i], r[i + 1]); if (Math.abs(Math.max(Math.abs(X), Math.abs(Y)) - h) < 0.01) got[k].push([X, Y, r[0], r.w]); }
      }
    }
    for (const [x, y, cls, w] of ends) {
      o.ends++;
      const near = (list) => { let b = Infinity; for (const [X, Y, c2] of list) if (c2 === cls) b = Math.min(b, Math.hypot(X - x, Y - y)); return b; };
      const d = near(got.st), d0 = near(got.raw);
      if (d0 > D.STITCH && d > D.STITCH) { o.unmatched++; if (C.origin.m_deg) o.kerbs.unmatched.push([Math.round(x), Math.round(y), cls]); continue; }
      raws.push(d0);
      if (d > 0.5) { o.paired++; o.worst.push({ scene: c.id, x: Math.round(x), y: Math.round(y), gap: +d.toFixed(2) }); continue; } // (its street road met another scene end nearer: two scene ways end there)
      o.matched++; o.max = Math.max(o.max, d);
      if (!C.origin.m_deg) continue; // (true metres: the kerbs meet too, the step at the farther one ≤ 0.3 m)
      const at = got.st.filter(([X, Y, c2]) => c2 === cls && Math.hypot(X - x, Y - y) < d + 0.01).map((q) => q[3]);
      // an end without a width on either side is named, not left to make the figure empty: with none on both, the two are drawn alike
      if (w == null || at.some((v) => v == null)) o.kerbs.noWidth.push([c.id, Math.round(x), Math.round(y), cls, w == null && at.every((v) => v == null) ? "both" : "one side"]);
      const kerb = d + (w == null ? 0 : Math.min(...at.map((v) => (v == null ? 0 : Math.abs(v - w) / 2))));
      o.kerbs.n++; o.kerbs.max = Math.max(o.kerbs.max, +kerb.toFixed(2));
      if (kerb > 0.3) o.kerbs.over.push([c.id, Math.round(x), Math.round(y), cls, +kerb.toFixed(2)]);
    }
  }
  raws.sort((a, b) => a - b);
  o.raw = { max: +(raws.at(-1) || 0).toFixed(2), p95: +(raws[Math.floor(raws.length * 0.95)] || 0).toFixed(2) };
  o.max = +o.max.toFixed(3); o.worst = o.worst.slice(0, 8);
  return o;
}

configure({ fetch: fakeFetch, base: BASE, host: "127.0.0.1", search: "" });
const man = await listCities();
const only = opt("--scenes")?.split(",");
const res = { scenes: [], country: null };
for (const c of man.cities) {
  if ((only && !only.includes(c.id)) || args.includes("--only-country") || args.includes("--only-streets")) continue;
  const C = await loadCity(c.id, { prefer: "archive" });
  const rp = WEB + `data/core/roads/${c.id}.json`;
  const core = existsSync(rp) ? decodeRoads(JSON.parse(readFileSync(rp))) : null;
  const t0 = performance.now();
  const r = await scene(C, core, measuredIn(c));
  r.ms = Math.round(performance.now() - t0);
  res.scenes.push(r);
  console.error(`${c.id}: bRoad ${r.bRoad.n} bRail ${r.bRail.n} bWater ${r.bWater.n} bB ${r.bB.n} props ${r.props.road}/${r.props.building}/${r.props.water} occupied ${r.occupied.n}` +
    (r.spawn ? ` spawn ${JSON.stringify(r.spawn.counts)}` : "") + (r.feet ? ` feet ${r.feet.n}/${r.feet.low}/${r.feet.high}` : "") + (r.sim ? ` sim ${JSON.stringify(r.sim.counts)}` : "") + ` (${r.ms} ms)`);
}
if (!args.includes("--no-country") && !only && !args.includes("--only-streets")) res.country = await country(man);
if (res.country) console.error(`country: ${JSON.stringify({ ...res.country, worst: undefined })}`);
if (!args.includes("--no-streets") && !only && !args.includes("--only-country") && existsSync(WEB + "data/game/streets.json")) res.streets = await streets(man);
if (res.streets) console.error(`streets: ${JSON.stringify({ ...res.streets, worst: undefined })}`);
const outp = opt("--json");
if (outp) writeFileSync(outp, JSON.stringify(res, null, 1));
else console.log(JSON.stringify(res));
