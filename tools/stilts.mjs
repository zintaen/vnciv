#!/usr/bin/env node
// tools/stilts.mjs: the houses the street archive marks as standing on posts (pipeline/build/shore_houses.py: 2 m² of it over mapped water are enough), and how much of their walls the drawn water reaches
// (world/stilts.js): "land" none of it, "part" some walls on land, "water" all of it over water. Before stilts.js every one of them stood on posts all round.
//   node tools/stilts.mjs <streets archive.pmtiles> [--part i/n] [--list]      --list: each house of "land" and "part"
import { createSpace } from "../web/js/core/space.js";
import { shoreOf } from "../web/js/ext/game/world/stilts.js";
import { openStreets } from "./street_tiles.mjs";
const A = process.argv.slice(2), { tiles, getTile } = openStreets(A[0]), [pi, pn] = (A.includes("--part") ? A[A.indexOf("--part") + 1] : "0/1").split("/").map(Number), sum = { tiles: 0, houses: 0, posts: 0, land: 0, part: 0, water: 0, wall_m: 0, on_land_m: 0 };
for (const [x, y] of tiles.slice(Math.floor((tiles.length * pi) / pn), Math.floor((tiles.length * (pi + 1)) / pn))) {
  const T = await getTile(x, y); if (!T) continue; sum.tiles++; sum.houses += (T.buildings?.length || 0) + (T.buildings_ms?.length || 0); if (!T.posts?.length && !T.posts_ms?.length) continue;
  const sp = createSpace({ half_m: 400, roads: [], buildings: [], buildings_ms: [], water: T.water || [], land: T.land || [], rivers: T.rivers || [], rail: [], holes: true });
  for (const [L, at] of [[T.buildings, T.posts], [T.buildings_ms, T.posts_ms]]) for (const j of at || []) { const r = L[j]; if (!r) continue;
    const s = shoreOf(r, sp.wet), dry = s.dry.reduce((q, [a, b, c, d]) => q + Math.hypot(c - a, d - b), 0), k = !s.wet ? "land" : s.dry.length ? "part" : "water"; sum.posts++; sum[k]++; sum.wall_m += s.wet + dry; sum.on_land_m += dry;
    if (A.includes("--list") && k !== "water") console.log(`${x}/${y}`, k, r[2].toFixed(0), r[3].toFixed(0), "wall over water", s.wet.toFixed(0), "on land", dry.toFixed(0)); }
}
for (const k of ["wall_m", "on_land_m"]) sum[k] = Math.round(sum[k]);
console.log(JSON.stringify(sum));
