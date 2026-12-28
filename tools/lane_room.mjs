#!/usr/bin/env node
// tools/lane_room.mjs: how much room the houses leave each street of a scene square, written into its road file (web/data/core/roads/<scene>.json
// `room`: {edge index: decimetres}, only where it is less than the road's own width). core/graph.js cuts the traffic's lanes from it, the same in 2D and 3D.
// `near`: {node: decimetres to the nearest house}, where turns have to keep off the corner. `lines`: {edge index: [dm before its b, before its a]}, the painted stop lines.
//   node tools/lane_room.mjs [scene …] [--check (writes nothing; exit 1 when a file is out of date)]
// The width at a place is the one the role-play draws there (world/streets.js fitRoads, fitScene: twice the distance to the nearest house less 0.4 m).
// A street gets its narrowest place. Where the axis itself runs in or along a house (under 1 m) the data is wrong: not used, listed at the end (--faults);
// where nothing is left between the houses, not beside the axis either, the street is closed to vehicles (`room` 1) and listed (--closed). So is an underpass the scene
// does not draw (the ground has no cutting for it: pipeline/build/game_city.py deep), until its OSM way is in the scene's `underpasses`: then it opens at the next run.
// And `people`: how many live in the square (web/data/game/pop.json, WorldPop 2025), from which core/sim.js sets how many vehicles are out.
// Run again after pipeline/build/core_roads.py (which writes the file without it) or new scene buildings.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { decodeRoads, DRIVEN } from "../web/js/core/roads.js";
import { buildGraph, pointAt, roomsBy } from "../web/js/core/graph.js";
import { createSpace, edgeWidth, lanesOn, polyGrid, rowEdges, segPoly, SIDEWALK, widthOf } from "../web/js/core/space.js";
import { measuredIn } from "./measured_in.mjs";
import { configure, listCities, loadCity, loadRelief } from "../web/js/ext/game/cities.js";
import { crossingSpots, linesBy, onlyBy, roadAt } from "../web/js/ext/game/world/heads.js";
import { terrainOf } from "../web/js/ext/game/logic.js";
import { offJunctions } from "../web/js/ext/game/world/mouths.js";
import { streetPlan } from "../web/js/core/streetplan.js";
import { seenMarks } from "../web/js/ext/game/world/lane_marks.js";
import { seenRound } from "../web/js/ext/game/world/road_surface.js";
import { configure as configureTiles } from "../web/js/ext/game/detail/archive.js";
import { fitRoads, fitScene, MIN_W, snapBuildings } from "../web/js/ext/game/world/streets.js";

const WEB = fileURLToPath(new URL("../web/", import.meta.url)), DIR = `${WEB}data/core/roads/`, A = process.argv.slice(2), check = A.includes("--check"), only = A.filter((a) => a[0] !== "-");
const env = { base: "http://127.0.0.1/", host: "127.0.0.1", search: "", fetch: async (u, o = {}) => {
  let body; try { body = readFileSync(WEB + new URL(u).pathname.slice(1)); } catch { return new Response("no", { status: 404 }); }
  const m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || ""); return m ? new Response(body.subarray(+m[1], +m[2] + 1), { status: 206 }) : new Response(body);
} };
configure(env); configureTiles(env);

/** Where nothing passes on edge e between the houses, looked across every metre as far as R m to each side: the widest way through is under MIN_W,
 *  over more than 1 m of the street. → [m of it, x, y (where, scene metres), [x, y] the middle of the
 *  house there] or null. */
function closedAt(e, R, walls, H) {
  let n = 0, at = null, k = -1;
  for (let s = 0.5; s < e.len; s++) {
    const [x, y, h] = pointAt(e, s, 1, 0); let free = 0, best = 0;
    for (let o = -R; o <= R; o += 0.25) { free = walls.inside(x + Math.sin(h) * o, y - Math.cos(h) * o) < 0 ? free + 0.25 : 0; best = Math.max(best, free); }
    if (best < MIN_W) { n++; at ||= [Math.round(x), Math.round(y)]; if (k < 0) k = walls.inside(x, y); }
  }
  if (n < 2) return null;
  const r = k < 0 ? [] : H[k], mid = (f) => { let a = 0, m = 0; for (let q = f; q < r.length; q += 2) { a += r[q]; m++; } return Math.round(a / m); };
  return [n, ...at, r.length ? [mid(2), mid(3)] : null];
}
/** The width the role-play leaves edge e: its own pieces along the line (they are cut by the scene's ways, not by the edges: one width for a whole way), and twice the
 *  way to the nearest house it keeps, which may stand 0.3 m into the street. fit: world/streets.js fitScene. → m, Infinity where neither says anything. */
export function drawnRoom(fit) {
  const pg = polyGrid(fit.roads, 1), H = [...fit.buildings, ...fit.buildings_ms], hg = polyGrid(H, 2);
  return (e) => {
    let w = Infinity; const R = edgeWidth(e) / 2;
    for (let s = Math.min(1, e.len / 2); s < e.len; s++) {
      const [x, y, h] = pointAt(e, s, 1, 0), ux = Math.cos(h), uy = Math.sin(h); let here = 0;
      pg.each(x - 0.5, y - 0.5, x + 0.5, y + 0.5, (k) => { const r = fit.roads[k]; if (r[0] > 4 || r.w == null) return;
        for (let i = 1; i + 3 < r.length; i += 2) { const dx = r[i + 2] - r[i], dy = r[i + 3] - r[i + 1], L = Math.hypot(dx, dy) || 1, t = ((x - r[i]) * dx + (y - r[i + 1]) * dy) / L; if (t > -0.5 && t < L + 0.5 && Math.abs((x - r[i]) * dy - (y - r[i + 1]) * dx) / L < 0.5 && Math.abs(ux * dx + uy * dy) / L > 0.9) here = Math.max(here, r.w); } });
      if (!here) continue; w = Math.min(w, here); // (not drawn here: the data's fault, or a tunnel)
      let d = R; hg.each(x - R, y - R, x + R, y + R, (k) => { d = Math.min(d, segPoly([x, y, x, y], H[k], 2)); }); if (d < R) w = Math.min(w, Math.max(MIN_W, 2 * d));
    }
    return w;
  };
}

/** {room: {edge index of the file: dm; 1: closed, no vehicle fits}, closed: [[OSM way, why, m of it with no room, x, y, the house]], faults: [[OSM way, metres of it with its axis in or at a house]]} */
export function roomOf(core, buildings, ms = [], open = [], flags = {}, drawnW = () => Infinity) {
  if (core.edges.some((e) => !Number.isInteger(e.row))) throw new Error("an edge without its place in the file (row): web/js/core/roads.js is older than this tool; nothing written");
  const rows = core.edges.map((e) => [Math.min(e.cls, 4), ...e.pts]), widths = new Map(rows.map((r, i) => [r, edgeWidth(core.edges[i])])), at = new Map(rows.map((r, i) => [r, i]));
  const least = new Map(), drawn = new Float64Array(rows.length), room = {}, faults = [], closed = [], H = snapBuildings(buildings), walls = polyGrid(H, 2);
  for (const p of fitRoads(rows, H, widths, ms).roads) { const i = at.get(p.src); least.set(i, Math.min(least.get(i) ?? Infinity, p.w)); for (let k = 1; k + 3 < p.length; k += 2) drawn[i] += Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]); }
  core.edges.forEach((e, i) => {
    const own = least.get(i), full = widths.get(rows[i]), w = Math.min(own ?? Infinity, e.flags & 8 || e.layer > 0 ? Infinity : drawnW(e)); // (a bridge is over the houses)
    if (w < full - 0.01) room[e.row] = Math.floor(w * 10 + 0.01);
    if (e.len - drawn[i] <= 1) return;
    faults.push([e.osm, +(e.len - drawn[i]).toFixed(1), e.row]);
    if (e.flags & 8 || e.layer > 0 || open.includes(e.osm)) return; // (a bridge is over the house; `open`: the scene draws the way under it)
    const c = closedAt(e, full / 2 + 1, walls, H); if (c) { room[e.row] = 1; /* (flags: the file's own names for its bits; one without `covered` says "no room") */ closed.push([e.osm, e.flags & (flags.tunnel | flags.covered) || e.layer < 0 ? "underpass not drawn" : "no room", ...c]); }
  });
  return { room, faults, closed };
}

if (process.argv[1]?.endsWith("lane_room.mjs")) {
  let stale = 0; const all = [], shut = [], pop = JSON.parse(readFileSync(new URL("../web/data/game/pop.json", import.meta.url), "utf8")).cities;
  for (const c of (await listCities()).cities.filter((c) => !only.length || only.includes(c.id))) {
    const f = `${DIR}${c.id}.json`, text = readFileSync(f, "utf8"), doc = JSON.parse(text), core = decodeRoads(doc, DRIVEN), C = await loadCity(c.id, { prefer: "archive" });
    const measured = measuredIn(c);
    const fit = fitScene({ ...C, coreRoads: core, measured }), { room, faults, closed } = roomOf(core, C.buildings || [], (!measured && C.buildings_ms) || [], C.underpasses, doc.flags, drawnRoom(fit));
    const free = roomsBy(core, fit.buildings.concat(fit.buildings_ms), C.underpasses); for (const k in free.room) if (!(room[k] <= free.room[k])) room[k] = free.room[k]; // (as it is driven, its corners cut round)
    // the crossings and stop lines painted there (as world.js has them), where the traffic waits
    const g = buildGraph([], { core }), grid = createSpace({ ...C, ...fit }, { roads: fit.roads }).road, seen = await seenRound(C.origin, C.half_m), off = (z) => !measured?.inside(z.x, z.y, 2), at = (q) => [q[1], q[2]], h = C.half_m;
    const z0 = crossingSpots(g, { keep: (x, y) => Math.abs(x) < h && Math.abs(y) < h, road: roadAt(grid), seen: seen.filter((q) => q[0] === 2).map(at), photos: seen.map(at) }).filter(off);
    const edges = rowEdges(C.roads, decodeRoads(doc).edges), m0 = seenMarks(seen.filter((q) => !measured?.inside(q[1], q[2], 2)), grid, (r) => lanesOn(edges.get(r.src), r[0], widthOf(r)), z0);
    const plan = streetPlan(fit.roads, { walk: (r) => SIDEWALK(r[0]), skip: (r) => edges.get(r.src)?.flags & 8, bend: terrainOf(C, await loadRelief(c.id)).hasRelief ? 30 : 60 }); let q; while (!(q = plan.next()).done); // (ponytail: a bridge by its flag, not by its height as drawn: a crossing on a ramp may be a few metres off)
    const { zebras, laneMarks: { stops, arrows } } = offJunctions(q.value, z0, m0);
    const next = `${text.trimEnd().replace(/(,"people":\d+)?,"room":\{[^}]*\}(,"near":\{[^}]*\})?(,"straight":\[[^\]]*\])?(,"lines":\{[^}]*\})?(,"only":\{[^}]*\})?/, "").slice(0, -1)}${pop[c.id] ? `,"people":${Math.round(pop[c.id].around * (doc.half_m / 500) ** 2)}` : ""},"room":${JSON.stringify(room)},"near":${JSON.stringify(free.near)},"straight":${JSON.stringify(free.straight)},"lines":${JSON.stringify(linesBy(g, core, zebras, stops))},"only":${JSON.stringify(onlyBy(g, core, arrows))}}`;
    if (next !== text) { stale++; if (!check) writeFileSync(f, next); }
    const n = Object.keys(room).length; all.push(...faults.map(([osm, m]) => [c.id, osm, m])); shut.push(...closed.map((q) => [c.id, ...q]));
    console.log(`${c.id}: ${core.edges.length} streets, ${n} narrower than their class (${Object.values(room).filter((w) => w < 22).length} under 2.2 m), closed ${closed.length}, axis in or at a house on ${faults.length} (${faults.reduce((a, q) => a + q[1], 0).toFixed(0)} m)`);
  }
  if (A.includes("--faults")) console.log(JSON.stringify(all));
  if (A.includes("--closed")) console.log(JSON.stringify(shut)); // (for the map data: which streets no vehicle can use, and where)
  if (check && stale) { console.error(`${stale} files out of date: node tools/lane_room.mjs`); process.exit(1); }
}
