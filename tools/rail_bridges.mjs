#!/usr/bin/env node
// tools/rail_bridges.mjs: the streets' bridges over railways on every street tile of the country, as the game raises them there (world/bridges.js with web/data/game/rail_decks.json) over level ground: the air
// under the slab, over the rail; how steep; and the step where the same street goes on in the next tile.
//   node tools/rail_bridges.mjs <streets archive.pmtiles> [--part i/n] [--only x/y,…] [--old] [--list | --all]      --old: without rail_decks.json, each tile by itself; --list: what is wrong; --all: every bridge
import { readFileSync } from "node:fs";
import { decodeRoads } from "../web/js/core/roads.js";
import { sideBridges, tileRowEdges } from "../web/js/core/space.js";
import { detectOsmBridges, GRADE } from "../web/js/ext/game/world/bridges.js";
import { crossingsOf, openStreets } from "./street_tiles.mjs";

const A = process.argv.slice(2), arg = (k) => (A.includes(k) ? A[A.indexOf(k) + 1] : null), H = 400, SLAB = 0.65, RAILTOP = 0.3, { tiles, getTile } = openStreets(A[0]);
const D = A.includes("--old") ? {} : JSON.parse(readFileSync(new URL("../web/data/game/rail_decks.json", import.meta.url))).tiles;
const memo = new Map();
const side = new Map(), sides = async (x, y) => { const k = `${x}/${y}`; if (side.has(k)) return side.get(k); if (side.size > 400) side.delete(side.keys().next().value); const T = await getTile(x, y), v = T?.core?.ways?.some((w) => w[2] & 8) ? sideBridges(decodeRoads(T.core).edges, H) : []; side.set(k, v); return v; };
const raised = async (x, y) => {
  const k = `${x}/${y}`; if (memo.has(k)) return memo.get(k); if (memo.size > 60) memo.delete(memo.keys().next().value);
  const T = await getTile(x, y); let v = null;
  const over = []; if (T?.roads && T.core) for (let k = 0; k < 9; k++) { const dx = (k % 3) - 1, dy = 1 - Math.floor(k / 3); if (dx || dy) for (const b of await sides(x + dx, y - dy)) over.push({ ...b, pts: b.pts.map((v, i) => v + 2 * H * (i % 2 ? dy : dx)) }); } // (as detail/tiles.js seamRound)
  if (T?.roads && T.core && (D[k] || over.length || T.core.ways.some((w) => w[2] & 8))) { const core = decodeRoads(T.core); v = { T, br: detectOsmBridges({ roads: T.roads, edges: tileRowEdges(T.roads, core.edges, over), coreRoads: core, decks: D[k] }, () => 0, null, null) }; }
  memo.set(k, v); return v;
};
const [pi, pn] = (arg("--part") || "0/1").split("/").map(Number), a0 = Math.floor((tiles.length * pi) / pn), a1 = Math.floor((tiles.length * (pi + 1)) / pn); // (runs of neighbours: each is read once)
const sum = { tiles: 0, bridges: 0, under5_3: 0, trainHits: 0, over10: 0, overClass: 0, steepest: 0, seams: 0, steps: 0, worst: 0, failed: 0 };
const only = arg("--only")?.split(",").map((s) => s.split("/").map(Number));
for (const [x, y] of only || tiles.slice(a0, a1)) {
  const T = await getTile(x, y); if (!T?.rail?.some((r) => r[0] === 0) || !T.core?.ways?.some((w) => w[2] & 8)) continue;
  let v; try { v = await raised(x, y); } catch (e) { sum.failed++; if (A.includes("--list")) console.log(x, y, String(e)); continue; }
  const { br } = v, seen = []; sum.tiles++; let over = false;
  for (const row of T.roads) if ((row[0] <= 4 || row[0] === 6) && br.isBridgeRow(row)) for (const [X, Y, ux, uy] of crossingsOf(row, T.rail, H)) {
    if (seen.some((s) => Math.hypot(s[0] - X, s[1] - Y) < 0.5)) continue; seen.push([X, Y]); over = true;
    const f = br.liftFor(row), room = f(X, Y) - SLAB - RAILTOP; sum.bridges++;
    let up = 0; for (let i = 1; i + 3 < row.length; i += 2) { const L = Math.hypot(row[i + 2] - row[i], row[i + 3] - row[i + 1]); for (let m = 0; m + 8 <= L; m += 4) { const z = (d) => f(row[i] + ((row[i + 2] - row[i]) * d) / L, row[i + 1] + ((row[i + 3] - row[i + 1]) * d) / L); const u = row[i] + ((row[i + 2] - row[i]) * m) / L, v = row[i + 1] + ((row[i + 3] - row[i + 1]) * m) / L; if (Math.max(Math.abs(u), Math.abs(v)) < H - 8 && Math.hypot(u - X, v - Y) < 250) up = Math.max(up, Math.abs(z(m + 8) - z(m)) / 8); } }
    sum.steepest = Math.max(sum.steepest, up); if (up > 0.1) sum.over10++; if (up > GRADE[Math.min(4, row[0])] + 0.005) sum.overClass++; if (room < 5.27) sum.under5_3++; if (room < 3.55) sum.trainHits++; // (a train's roof is 3.55 m over the rail)
    if (A.includes("--all") || A.includes("--list") && (room < 5.27 || up > GRADE[Math.min(4, row[0])] + 0.005)) console.log(`${x}/${y}`, X.toFixed(0), Y.toFixed(0), "class", row[0], "clear", room.toFixed(2), `${(up * 100).toFixed(1)} %`);
  }
  if (!over) continue;
  for (const row of T.roads) if (row[0] <= 4 || row[0] === 6) for (let i = 1; i + 3 < row.length; i += 2) for (const [ax, dx, dy] of [[0, 1, 0], [0, -1, 0], [1, 0, 1], [1, 0, -1]]) { // (where a street leaves the tile)
    const e = (ax ? dy : dx) * H, p = row[i + ax], q = row[i + 2 + ax]; if ((p - e) * (q - e) >= 0) continue;
    const t = (e - p) / (q - p), X = row[i] + (row[i + 2] - row[i]) * t, Y = row[i + 1] + (row[i + 3] - row[i + 1]) * t; if (Math.abs(ax ? X : Y) > H) continue;
    const n = await raised(x + dx, y - dy).catch(() => null), step = Math.abs(br.lift(X, Y) - (n ? n.br.lift(X - 2 * H * dx, Y - 2 * H * dy) : 0)); sum.seams++;
    if (step > 0.1) { sum.steps++; sum.worst = Math.max(sum.worst, step); if (A.includes("--list")) console.log(`${x}/${y}`, "seam", X.toFixed(0), Y.toFixed(0), "class", row[0], br.isBridgeRow(row) ? "bridge" : "street", "step", step.toFixed(2)); }
  }
}
console.log(JSON.stringify(sum));
