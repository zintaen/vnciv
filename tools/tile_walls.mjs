#!/usr/bin/env node
// tools/tile_walls.mjs: where a vehicle in its lane reaches into a house, over the whole country. Every street tile's plan as the game makes it (detail/tiles.js plan), its drive
// graph as the traffic does (core/simworker.js graphFor), every lane walked metre by metre with the widest vehicle let in there; more than TOL m into a house is a fault. Goal 0.
//   node tools/tile_walls.mjs <streets archive.pmtiles> [--part i/n] [--only x/y,…] [--list] [--shut]      (all 71,000 tiles: about an hour of one core)
//   … --some N         N of them, spread evenly over the country, always the same ones (with --only: those too)
//   … --drive MIN      instead: the traffic itself runs MIN minutes on each of those tiles, and every vehicle's whole body is looked at every second (turns at junctions too)
//   … --drive MIN --law MIN      with it: those standing in water off a bridge, and MIN minutes of the count against the law (law_count.mjs) on each tile; --drive 0: the law alone
//   node tools/tile_walls.mjs --squares [--list]      (the scene squares: their road files and their own houses)
// --list: [tile, x, y (metres from its middle), OSM way, class, m deep, vehicle, m of lane]; --shut: the streets no vehicle may use because a house is on them (the map's to mend).
// Not looked at: bridges and ways under something, the way through a junction from one lane to the next.
import { closeSync, openSync, readFileSync, readSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { decodeRoads, DRIVEN } from "../web/js/core/roads.js";
import { laneOff, lanesOf, pointAt } from "../web/js/core/graph.js";
import { polyGrid, segPoly } from "../web/js/core/space.js";
import { lonLatToMap } from "../web/js/core/util.js";
import { graphFor } from "../web/js/core/simworker.js";
import { may, sideOff } from "../web/js/core/traffic.js";
import { parseDirectory, parseHeader, zxyToTileId } from "../web/js/ext/h3/pmtiles.js";
import { configure as configureCities, listCities, loadCity } from "../web/js/ext/game/cities.js";
import { fitScene } from "../web/js/ext/game/world/streets.js";
import { configure, getTile, loadRules, plan, M_PER_UNIT } from "../web/js/ext/game/detail/tiles.js";
import { VEH } from "../web/js/ext/street/mix.js";
import { createWorldSim } from "../web/js/core/sim.js";
import { measuredIn } from "./measured_in.mjs";
import { countScene } from "./law_count.mjs";
import { createSpace } from "../web/js/core/space.js";

const A = process.argv.slice(2), arg = (k) => (A.includes(k) ? A[A.indexOf(k) + 1] : null), WEB = fileURLToPath(new URL("../web/", import.meta.url)), TOL = 0.05, squares = A.includes("--squares");
const fd = squares ? null : openSync(A[0]), bytes = (o, n) => { const b = Buffer.alloc(n); readSync(fd, b, 0, n, o); return b; };
const env = { base: "http://127.0.0.1/", host: "127.0.0.1", search: "", fetch: async (u, o = {}) => {
  const p = new URL(u).pathname, m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || "");
  if (fd !== null && p.endsWith(".pmtiles")) return new Response(bytes(+m[1], +m[2] - +m[1] + 1), { status: 206 });
  try { const b = readFileSync(WEB + p.slice(1)); return m ? new Response(b.subarray(+m[1], +m[2] + 1), { status: 206 }) : new Response(b); } catch { return new Response("no", { status: 404 }); }
} };
configure(env); configureCities(env);
const cities = (await listCities()).cities, T0 = performance.now();
const sum = { places: 0, km: 0, streets: 0, bad: 0, m: 0, worst: 0, shut: 0, shutKm: 0, noCar: 0, noCarKm: 0, planMs: 0 }, list = [], shut = [], wetL = [], lawL = [], law = {}, LAW = +(arg("--law") || 0); let nLaw = 0, onBridge = 0; // (onBridge: over water on a bridge: that the check sees the water at all)

/** The same place with its traffic running (17:15 on a working day): bodies in houses, each vehicle once. */
function drive(where, core, half, H, mine, wet = null) {
  if (LAW) { const c = countScene(graphFor({ core, half }), `st:${where}`, LAW, 1798193700, null, 1); nLaw += c.vehicles; for (const [k, v] of Object.entries(c.out)) for (const q of v) { law[k] = (law[k] || 0) + 1; lawL.push([where, k, q]); } }
  if (LAW && !+arg("--drive")) { sum.places++; return; }
  const inWet = new Map();
  const sim = createWorldSim(graphFor({ core, half }), { scene: `st:${where}` }), W = polyGrid(H, 2), seen = new Map(), all = new Set(), t0 = 1798193700; sum.places++;
  for (let t = 0; t <= 60 * +arg("--drive"); t++) {
    sim.advance(t0 + t);
    for (const a of sim.agents) {
      if (!mine(a.x, a.y)) continue; const w = wet?.(a.x, a.y) && [0, 1.57, 3.14, 4.71].every((k) => wet(a.x + Math.cos(k), a.y + Math.sin(k))); /* (1 m or more past the shore: a road along the bank is drawn to about half a metre, and it stands on its own ground) */ if (a.e?.layer || a.e?.flags & 24) { if (w) onBridge++; if (a.e.layer || a.e.flags & 8) continue; } else if (w && !inWet.has(a.id)) inWet.set(a.id, [where, Math.round(a.x), Math.round(a.y), a.e?.osm, a.e?.cls, VEH[a.kind].id, t]);
      all.add(a.id);
      const R = a.w / 2, l = Math.max(0, a.len / 2 - R), c = Math.cos(a.h), n = Math.sin(a.h), q = [a.x - l * c, a.y - l * n, a.x + l * c, a.y + l * n]; let near = R, at = -1;
      W.each(Math.min(q[0], q[2]) - R, Math.min(q[1], q[3]) - R, Math.max(q[0], q[2]) + R, Math.max(q[1], q[3]) + R, (k) => { const d = segPoly(q, H[k], 2); if (d < near) { near = d; at = k; } });
      if (R - near > TOL && !(seen.get(a.id)?.[5] >= R - near)) seen.set(a.id, [where, Math.round(a.x), Math.round(a.y), a.e?.osm, a.e?.cls, +(R - near).toFixed(2), VEH[a.kind].id, t, Math.round(sim.sim.agents.find((q) => q.id === a.id)?.s ?? -1), Math.round(a.e?.len), a.e?.room]);
    }
  }
  wetL.push(...inWet.values()); sum.streets += all.size; sum.bad += seen.size; for (const v of seen.values()) { sum.worst = Math.max(sum.worst, v[5]); list.push(v); }
}
/** One place: core: its road file, H: its houses, mine(x, y): is it this place's to count. */
function walk(where, core, half, H, mine) {
  const g = graphFor({ core, half }), W = polyGrid(H, 2), at = [0, 0, 0]; sum.places++;
  for (const e of g.edges) {
    pointAt(e, e.len / 2, 1, 0, at); if (!mine(at[0], at[1])) continue;
    sum.streets++; sum.km += e.len / 1000; if (e.flags & 8 || e.layer) continue;
    const mid = [Math.round(at[0]), Math.round(at[1])]; let bad = 0, worst = 0, spot = null, who = null, any = false, car = false;
    for (const d of [1, -1]) {
      if (e.oneway && e.oneway !== d) continue;
      const K = VEH.filter((k) => may(e, d, k.id)), lines = new Map(); if (K.length) any = true; if (K.some((k) => k.cls !== "bike")) car = true;
      for (let l = 0, n = lanesOf(e, d); l < n; l++) for (const k of K) { const o = e.shared ? sideOff(e, k) : laneOff(e, d, l), q = o.toFixed(2); if (!(lines.get(q)?.[1] >= k.wM)) lines.set(q, [o, k.wM, k.id]); }
      for (const [o, w, id] of lines.values()) for (let s = 0.5; s < e.len; s++) {
        const [x, y] = pointAt(e, s, d, o, at), R = w / 2; if (!mine(x, y)) continue; let near = R;
        if (W.inside(x, y) >= 0) near = 0; else W.each(x - R, y - R, x + R, y + R, (k) => { near = Math.min(near, segPoly([x, y, x, y], H[k], 2)); });
        if (R - near > TOL) { bad++; if (R - near > worst) { worst = R - near; spot = [Math.round(x), Math.round(y)]; who = id; } }
      }
    }
    if (!any) { sum.shut++; sum.shutKm += e.len / 1000; shut.push([where, ...mid, e.osm, e.cls, Math.round(e.len)]); } else if (!car) { sum.noCar++; sum.noCarKm += e.len / 1000; }
    if (bad) { sum.bad++; sum.m += bad; sum.worst = Math.max(sum.worst, worst); list.push([where, ...spot, e.osm, e.cls, +worst.toFixed(2), who, bad]); }
  }
}
if (squares) for (const c of cities) {
  const doc = JSON.parse(readFileSync(`${WEB}data/core/roads/${c.id}.json`, "utf8")), C = await loadCity(c.id, { prefer: "archive" }), H = doc.half_m, core = decodeRoads(doc, DRIVEN), fit = fitScene({ ...C, coreRoads: core, measured: measuredIn(c) });
  (arg("--drive") ? drive : walk)(c.id, core, H, fit.buildings.concat(fit.buildings_ms).filter((r) => !r.posts), (x, y) => Math.abs(x) <= H && Math.abs(y) <= H);
} else {
  const Q = cities.map((c) => [...lonLatToMap(c.lon, c.lat), c.half_m / M_PER_UNIT]), h = parseHeader(new Uint8Array(bytes(0, 127)).buffer), ids = new Set(), tiles = []; // (in a square its own streets are driven)
  const dir = (o, n) => parseDirectory(gunzipSync(bytes(o, n)));
  for (const r of dir(h.rootOffset, h.rootLength)) for (const q of r.runLength ? [r] : dir(h.leafOffset + r.offset, r.length)) for (let i = 0; i < q.runLength; i++) ids.add(q.tileId + i);
  for (let x = 0; x < 4096; x++) for (let y = 0; y < 4096; y++) if (ids.has(zxyToTileId(12, x, y))) tiles.push([x, y]);
  const [pi, pn] = (arg("--part") || "0/1").split("/").map(Number), only = arg("--only")?.split(",").map((s) => s.split("/").map(Number)), rules = await loadRules();
  const some = +(arg("--some") || 0), every = tiles.length / some, pick = [...(only || []), ...(some ? Array.from({ length: some }, (_, i) => tiles[Math.floor((i + 0.37) * every)]) : [])];
  for (const [x, y] of (pick.length ? pick : tiles).filter((_, i) => i % pn === pi)) {
    const T = await getTile(x, y); if (!T?.core?.ways) continue;
    const c0 = performance.now(), p = plan(T, { rules }), { x: mx, y: my } = T.map; sum.planMs += performance.now() - c0;
    (arg("--drive") ? drive : walk)(`${x}/${y}`, decodeRoads(p.core, DRIVEN), p.half, p.all.filter((r) => !r.posts), (u, v) => Math.abs(u) <= p.half && Math.abs(v) <= p.half && !Q.some(([a, b, r]) => Math.abs(mx + u / M_PER_UNIT - a) < r && Math.abs(my - v / M_PER_UNIT - b) < r), LAW ? createSpace({ half_m: p.half, buildings: [], buildings_ms: [], water: p.water || [], land: p.land || [], holes: true, rivers: T.rivers || [], rail: [] }, { roads: p.roads }).wet : null);
  }
  closeSync(fd);
}
console.log(JSON.stringify({ ...(LAW ? { law, nLaw, water: wetL.length, onBridge } : {}), ...sum, s: Math.round((performance.now() - T0) / 1000) }));
if (A.includes("--list")) for (const r of list.sort((a, b) => b[5] - a[5])) console.log(JSON.stringify(r));
if (A.includes("--list")) { for (const w of wetL) console.log(JSON.stringify(["water", ...w])); for (const w of lawL) console.log(JSON.stringify(["law", ...w])); }
if (A.includes("--shut")) for (const r of shut) console.log(JSON.stringify(["shut", ...r]));
if (list.length) process.exitCode = 1;
