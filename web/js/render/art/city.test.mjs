// node web/js/render/art/city.test.mjs: the city art's street-zoom lattice and block variety (render/art/city.js), and
// that the map draws city art at full opacity at rest (render/map.js cityTileSteps). Run by tests/test_cityart.py.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prepareWorld } from "../../world.js";

globalThis.Path2D ??= class { moveTo() {} lineTo() {} closePath() {} rect() {} ellipse() {} arc() {} };
const C = await import("./city.js");
const M = await import("../map.js");

const read = (f) => JSON.parse(readFileSync(new URL(`../../../data/${f}`, import.meta.url)));
const w = prepareWorld(read("world.json"), read("cities.json"));
const { grid } = w;
const R = grid.R, r = R * C.CITY_SUB;
const cellOf = (name) => [...w.cityByCell].find(([, c]) => c.name === name)[0];
const BIG = ["TP. Hồ Chí Minh", "Hà Nội", "Đà Nẵng", "Cần Thơ", "Hải Phòng"].map(cellOf);

// 1. The lattice tiles' lots: every lot of the shared grid belongs to exactly one tile (no block drawn twice, none
//    missing: overlapping tiles drew one tile's ground over the next one's towers, which read as ghosted towers).
{
  const k = r * 0.72, L = k / 4, dx = Math.sqrt(3) * k, dy = 1.5 * k;
  const iso = (u, v) => [(u - v) * 0.866, (u + v) * 0.5];
  let lots = 0;
  for (let u = -12; u <= 12; u++) for (let v = -12; v <= 12; v++) {
    const [x, y] = iso(u * L, v * L);
    let owners = 0;
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) if (C.latticeOwns(x - dx * (i + j / 2), y - dy * j, r)) owners++;
    assert.equal(owners, 1, `lot ${u},${v}: ${owners} tiles`);
    lots++;
  }
  console.log(`lattice: ${lots} lots, each in one tile`);
}

// 2. No city art left at partial alpha at rest (a cross-fade band drew both arts at half alpha for good): the city
//    steps at every zoom from region to street set no globalAlpha below 1, over each big city.
function mockCtx(log) {
  const ctx = {
    canvas: { width: 1600, height: 900 },
    getTransform: () => ({ a: 1, b: 0.001, c: 0, d: 1, e: 0, f: 0 }), // (not flat: painted directly, no sprite canvas)
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    set globalAlpha(v) { if (v < 1) log.alpha.push(v); },
    get globalAlpha() { return 1; },
    set fillStyle(v) { log.fill.push(String(v)); },
  };
  for (const f of ["save", "restore", "translate", "setTransform", "beginPath", "moveTo", "lineTo", "closePath", "fill", "stroke", "clip", "rect", "arc", "ellipse", "fillRect", "quadraticCurveTo", "setLineDash", "drawImage"]) ctx[f] ??= () => {};
  return ctx;
}
for (const s of [6, 10, 12, 14, 25, 40]) {
  const log = { alpha: [], fill: [] };
  for (const cell of BIG) {
    const cx = grid.cx(cell), cy = grid.cy(cell), h = 900 / s / 2, wd = 1600 / s / 2;
    M.warmSprites(mockCtx(log), { x0: cx - wd, y0: cy - h, x1: cx + wd, y1: cy + h, s, dpr: 1 }, w, { lens: {} });
  }
  assert.equal(log.alpha.length, 0, `scale ${s}: city art drawn at alpha ${log.alpha.slice(0, 3)}`);
  assert.ok(log.fill.length > 0, `scale ${s}: something drawn`);
}
console.log("alpha: city art at full opacity at scales 6–40");

// 3. A tile's ground and buildings split cleanly (the lattice draws all ground, then all buildings): together the same
//    paint as the whole tile, the ground part with no cast shadow, the building part with no asphalt.
{
  const city = w.cityByCell.get(BIG[0]), whole = { alpha: [], fill: [] }, ground = { alpha: [], fill: [] }, build = { alpha: [], fill: [] };
  const o = { Rpx: 90, s: 14, lod: "close", stateColor: [200, 60, 60], seed: 5, lay: { lat: true, c0: 0.75 } };
  C.drawCityTile(mockCtx(whole), city, 0, 0, r, o);
  C.drawCityTile(mockCtx(ground), city, 0, 0, r, { ...o, part: "ground" });
  C.drawCityTile(mockCtx(build), city, 0, 0, r, { ...o, part: "build" });
  assert.deepEqual([...ground.fill, ...build.fill].sort(), [...whole.fill].sort(), "ground + build = the whole tile");
  assert.ok(!ground.fill.includes("rgba(22,18,12,.3)"), "no shadow in the ground part");
  assert.ok(!build.fill.some((f) => f === "rgb(74,72,70)" || f.startsWith("rgb(74,72,70")), "no asphalt in the building part");
}

// 4. Block variety (owner: one stamp repeated on a grid): over the street-zoom lattice of each big city and its spills,
//    neighbouring tiles rarely draw the same sprite, towers are not on every tile, and a ring tile's towers are not in
//    its middle (their lots' centrality does not fall with the distance from the tile's centre).
{
  const H = C.cityHexes(w, 350);
  const key = (q) => `${q.seed}|${q.city.population}|${q.lay.c0}`;
  let pairs = 0, same = 0, tiles = 0, towered = 0, near = 0, nearCore = 0, far = 0, farCore = 0;
  for (const cell of BIG) {
    const hexes = [cell, ...[0, 1, 2, 3, 4, 5].map((d) => grid.neighbour(cell, d)).filter((j) => H.all.get(j)?.of)];
    const all = new Map();
    for (const hc of hexes) for (const q of C.latticeSlots(H.all.get(hc), hc, grid.cx(hc), grid.cy(hc), R, grid, H.built)) all.set(`${q.i},${q.j}`, q);
    for (const q of all.values()) {
      for (const [di, dj] of [[1, 0], [0, 1], [-1, 1]]) {
        const n = all.get(`${q.i + di},${q.j + dj}`);
        if (n) { pairs++; if (key(n) === key(q)) same++; }
      }
      if (q.lay.c0 == null) continue; // (the city's own tile keeps its downtown)
      const lots = C.cityLayout(q.city, q.seed, r, 87.5, q.lay).lots;
      tiles++;
      if (lots.some((l) => l.type === "core")) towered++;
      for (const l of lots) {
        const d = Math.hypot(l.x, l.y) / r;
        if (d < 0.25) { near++; if (l.type === "core") nearCore++; } else { far++; if (l.type === "core") farCore++; }
      }
    }
  }
  const sameShare = same / pairs, toweredShare = towered / tiles, ratio = nearCore / near / Math.max(1e-9, farCore / far);
  console.log(`variety: ${pairs} neighbour pairs, ${(100 * sameShare).toFixed(1)}% the same sprite; ${towered}/${tiles} ring tiles with towers; tower share in a tile's middle ÷ elsewhere ${ratio.toFixed(2)}`);
  assert.ok(sameShare <= 0.2, `neighbouring lattice tiles repeat: ${sameShare}`);
  assert.ok(toweredShare > 0.1 && toweredShare < 0.9, `towers on ${toweredShare} of the ring tiles`);
  assert.ok(ratio < 1.6, `ring tiles peak in the middle: ${ratio}`);
}

// 5. cityGroundAt (people stand on streets, never on a drawn block): 0 off city art, 1 and 2 both found over a city at
//    hex and street zoom, and every built block's middle answers 2, every park's 1.
{
  const [x0, y0] = [grid.cx(BIG[0]), grid.cy(BIG[0])];
  assert.equal(C.cityGroundAt(w, 10, 10, 350), 0);
  for (const Rpx of [120, 350]) {
    const seen = [0, 0, 0];
    for (let k = 0; k < 4000; k++) seen[C.cityGroundAt(w, x0 + ((k % 63) / 63 - 0.5) * R * 1.4, y0 + (Math.floor(k / 63) / 63 - 0.5) * R * 1.4, Rpx)]++;
    assert.ok(seen[1] > 200 && seen[2] > 200, `Rpx ${Rpx}: ${seen}`);
    console.log(`cityGroundAt Rpx ${Rpx}: open ${seen[0]}, walkable ${seen[1]}, built ${seen[2]}`);
  }
  const H = C.cityHexes(w, 350);
  let checked = 0;
  for (const q of C.latticeSlots(H.all.get(BIG[0]), BIG[0], x0, y0, R, grid, H.built)) {
    for (const l of C.cityLayout(q.city, q.seed, r, 87.5, q.lay).lots) {
      const g = C.cityGroundAt(w, q.x + l.x, q.y + l.y, 350);
      if (["res", "mid", "core", "market", "old"].includes(l.type)) { assert.equal(g, 2, `${l.type} block ${q.i},${q.j} lot ${l.u},${l.v} c0 ${q.lay.c0}`); checked++; }
      if (l.type === "park") { assert.equal(g, 1, "park"); checked++; }
    }
  }
  console.log(`cityGroundAt: ${checked} block middles agree with the layout`);
}
console.log("city.test ok");
