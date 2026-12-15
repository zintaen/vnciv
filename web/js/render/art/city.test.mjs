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

// The lots of every city hex (its own and its metro spills) as the map draws them at hex radius Rpx (css px): whole-hex
// tiles (hexLay) below LATTICE_RPX, the street-zoom lattice above, in map units: [{x, y, type, city}].
const W = await import("./water.js");
function lotsAt(Rpx, only = null) {
  const H = C.cityHexes(w, Rpx), s = Rpx / R, out = [];
  for (const cell of H.built) {
    const city = H.all.get(cell), real = city.of || city;
    if (only && !only.includes(real.id)) continue;
    const tiles = Rpx <= C.LATTICE_RPX ? [{ x: grid.cx(cell), y: grid.cy(cell), city, seed: cell, lay: C.hexLay(w, cell, city, s), R, Rpx }]
      : C.latticeSlots(city, cell, grid.cx(cell), grid.cy(cell), R, grid, H.built, w, s).map((q) => ({ ...q, R: r, Rpx: Rpx * C.CITY_SUB }));
    for (const t of tiles) {
      const L = C.cityLayout(t.city, t.seed, t.R, t.Rpx, t.lay), e = [[0, 0], [0, -L.bh], [0, L.bh], [-1.732 * L.bh, 0], [1.732 * L.bh, 0]]; // (the block's middle and corners)
      const kw = Math.max(0.9 / s, L.L * 0.05), h = L.half;
      const e9 = [[0, 0], [0, -h], [0, h], [-h * 1.732, 0], [h * 1.732, 0], [-0.866 * h, -0.5 * h], [0.866 * h, -0.5 * h], [-0.866 * h, 0.5 * h], [0.866 * h, 0.5 * h]];
      for (const l of L.lots) out.push({
        x: t.x + l.x, y: t.y + l.y, type: l.type, city: real, pad: h + kw,
        pts: e.map(([a, b]) => [t.x + l.x + a, t.y + l.y + b]),
        kerbPts: e9.map(([a, b]) => [t.x + l.x + a, t.y + l.y + b]),
      });
    }
  }
  return out;
}

// 6. Towers stand in a city's real core and thin out to tube houses toward its edge (owner: TP.HCM and Cần Thơ read as
//    hexagons of towers): over every city, at hex and street zoom, the share of tower blocks by the distance from the
//    city's core (coreK, in its class's reach) falls ring by ring, and the outer ring holds almost none.
{
  const rows = [];
  for (const Rpx of [150, 250, 350, 625, 1000]) {
    const ring = [[0, 0], [0, 0], [0, 0]]; // [towers, blocks] at < 0.25, < 0.5, ≥ 0.5 of the reach
    for (const l of lotsAt(Rpx)) {
      if (!["core", "mid", "res", "old"].includes(l.type)) continue;
      const k = C.coreK(l.city, l.x, l.y, R), b = k > 0.5625 ? 0 : k > 0.25 ? 1 : 2; // ((1 - d)² at d 0.25, 0.5)
      ring[b][1]++;
      if (l.type === "core") ring[b][0]++;
    }
    const share = ring.map(([t, n]) => t / Math.max(1, n));
    rows.push(`Rpx ${Rpx}: ${share.map((v, k) => `${(100 * v).toFixed(1)}% of ${ring[k][1]}`).join(" → ")}`);
    assert.ok(share[0] > 1.5 * share[1] && share[1] > 2 * share[2] && share[2] <= 0.03, `towers do not thin out at Rpx ${Rpx}: ${share}`);
  }
  console.log(`towers by distance from the core (inner → middle → outer ring):\n  ${rows.join("\n  ")}`);
}

// 7. No city block on drawn water (render/art/water.js waterDrawnAt: Sông Hồng through Hà Nội and Sông Sài Gòn went
//    under the blocks): at every zoom band, every lot of every city hex stays off the drawn rivers, the sea and the
//    lakes, and along every river ribbon through a city hex the city art answers 0 (no block, no street).
{
  w.riverWidths = read("water2d.json").rivers; // (the measured widths, as the page has them after its first frame)
  let lots = 0, wet = 0, pts = 0, onArt = 0;
  const at = [];
  for (const Rpx of [30, 60, 150, 250, 350, 625, 1000]) {
    const s = Rpx / R;
    for (const l of lotsAt(Rpx)) {
      lots++;
      if (l.pts.some(([x, y]) => W.waterDrawnAt(w, x, y, s)) || l.kerbPts.some(([x, y]) => W.waterDrawnAt(w, x, y, s, l.pad))) {
        wet++; at.push([Rpx, l.city.id, +l.x.toFixed(1), +l.y.toFixed(1)]);
      }
    }
    const H = C.cityHexes(w, Rpx);
    for (const rv of w.raw.rivers) {
      const p = rv.pts;
      for (let k = 0; k + 3 < p.length; k += 2) for (let t = 0; t < 1; t += 0.1) {
        const x = p[k] + (p[k + 2] - p[k]) * t, y = p[k + 1] + (p[k + 3] - p[k + 1]) * t;
        if (!H.built.has(grid.cellAt(x, y)) || !(W.riverHalfWidthAt(w, x, y, s) > 0)) continue;
        pts++;
        if (C.cityGroundAt(w, x, y, Rpx) !== 0) { onArt++; at.push([Rpx, "ribbon", +x.toFixed(1), +y.toFixed(1)]); }
      }
    }
  }
  for (const [cx, cy, scales] of [[4131, 1511, [25, 40]], [4626, 7232, [14, 25]]]) {
    for (const s of scales) {
      const Rpx = s * R;
      for (const l of lotsAt(Rpx, ["HN", "SG"])) {
        if (Math.hypot(l.x - cx, l.y - cy) > 40) continue;
        if (l.kerbPts.some(([x, y]) => W.waterDrawnAt(w, x, y, s, l.pad))) { wet++; at.push([s, "kerb", +l.x.toFixed(1), +l.y.toFixed(1)]); }
      }
    }
  }
  console.log(`water: ${lots} lots, ${wet} on drawn water; ${pts} river points in city hexes, ${onArt} under city art ${JSON.stringify(at.slice(0, 4))}`);
  assert.ok(lots > 10000 && pts > 300, `too few samples: ${lots} lots, ${pts} river points`);
  assert.equal(wet + onArt, 0, `city art on drawn water: ${JSON.stringify(at.slice(0, 6))}`);
  delete w.riverWidths;
}
// 9. Map sites stand at their true point and the city art yields (ext/layers/model.js, w.siteAt; loop 2D: sites were
//    pushed off city hexes, Chùa Một Cột drawn across Sông Hồng in Long Biên ~5 km away, 488 of 489 sites > 300 m off):
//    every wonder, fort, port and airport is drawn within 300 m of its true x, y (0.2 km a map unit), and no built block
//    stands under a site's point at the zooms it shows, over every built city hex.
{
  const { createModel } = await import("../../ext/layers/model.js");
  const m = createModel(w);
  for (const n of ["infrastructure", "military", "wonders"]) m.setData(n, read(`${n}.json`));
  const all = [...m.wonders, ...m.installations, ...m.ports, ...m.airports];
  const off = all.filter((it) => Math.hypot(it.x - it.data.x, it.y - it.data.y) * 0.2 > 0.3).map((it) => it.data.name);
  assert.ok(all.length > 400, `too few sites: ${all.length}`);
  assert.deepEqual(off, [], `sites drawn > 300 m from their true point: ${off.slice(0, 6)}`);
  let n = 0;
  const under = [];
  for (const Rpx of [30, 60, 150, 250, 350, 625, 1000]) {
    const H = C.cityHexes(w, Rpx);
    for (const it of all) {
      if (Rpx < it.minRpx || !H.built.has(grid.cellAt(it.x, it.y))) continue;
      n++;
      if (C.cityGroundAt(w, it.x, it.y, Rpx) === 2) under.push([Rpx, it.data.name]);
    }
  }
  console.log(`sites: ${all.length} at their true point; ${n} on city art, ${under.length} under a block ${JSON.stringify(under.slice(0, 4))}`);
  assert.ok(n > 100, `too few sites on city art: ${n}`);
  assert.equal(under.length, 0, `a block over a site: ${JSON.stringify(under.slice(0, 6))}`);
}
// 10. A real landmark is drawn once, at its true point (loop 2D: the city art drew Hà Nội's Ba Đình square and hall at
//     the hex centre, 1.9 km from Lăng Chủ tịch Hồ Chí Minh, which the site layer draws at its true point: the mausoleum
//     twice at s 25-40). The city art draws no signature piece of its own, so none can stand off its real point: every
//     lot of every city tile, at hex and street zoom, is a generic block type, and a city's layout is its anonymous twin's
//     (same population and id, no name, not the capital). A named place belongs to the map sites (ext/layers/model.js),
//     each within 300 m of its true point (section 9), and no name is drawn twice within 1 km.
{
  const GENERIC = new Set(["old", "park", "market", "civic", "core", "mid", "res"]);
  const odd = [], diff = [];
  for (const Rpx of [30, 60, 150, 250, 350, 625, 1000]) {
    const H = C.cityHexes(w, Rpx), s = Rpx / R;
    for (const cell of H.built) {
      const city = H.all.get(cell);
      const tiles = Rpx <= C.LATTICE_RPX ? [{ city, seed: cell, lay: C.hexLay(w, cell, city, s), R, Rpx }]
        : C.latticeSlots(city, cell, grid.cx(cell), grid.cy(cell), R, grid, H.built, w, s).map((q) => ({ ...q, R: r, Rpx: Rpx * C.CITY_SUB }));
      for (const t of tiles) {
        const L = C.cityLayout(t.city, t.seed, t.R, t.Rpx, t.lay);
        for (const l of L.lots) if (!GENERIC.has(l.type)) odd.push([Rpx, t.city.name, l.type]);
        const twin = C.cityLayout({ id: t.city.id, population: t.city.population, capital: false }, t.seed, t.R, t.Rpx, t.lay);
        if (JSON.stringify(twin.lots) !== JSON.stringify(L.lots)) diff.push([Rpx, t.city.name]);
      }
    }
  }
  assert.deepEqual(odd.slice(0, 6), [], "a city-art lot that is not a generic block: a named landmark belongs to the map sites, at its true point");
  assert.deepEqual(diff.slice(0, 6), [], "a city's layout differs from its anonymous twin's: the city art keys a piece to one city (draw it as a map site)");
  const { createModel } = await import("../../ext/layers/model.js");
  const m = createModel(w);
  for (const n of ["infrastructure", "military", "wonders"]) m.setData(n, read(`${n}.json`));
  const all = [...m.wonders, ...m.installations, ...m.ports, ...m.airports], twice = [];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j];
    if (a.data.name && a.data.name === b.data.name && Math.hypot(a.x - b.x, a.y - b.y) * 0.2 < 1) twice.push(a.data.name);
  }
  assert.deepEqual(twice, [], `a named site drawn twice: ${twice.slice(0, 6)}`);
  console.log(`landmarks: 0 city-art signature pieces; ${all.length} named sites, none drawn twice`);
}
// 11. The old quarter stands where the real one is (loop 2D: OLD_QUARTER styled a seed-chosen quadrant of each Hà Nội
//     and Huế tile, wherever that fell): its points come from the data (Hà Nội: regions.json's Khu phố cổ Hà Nội in
//     Hoàn Kiếm; Huế: Ngọ Môn, Cố đô Huế's model in landmarks.json, inside the Kinh thành), and at every zoom every
//     "old" lot lies within OLD_R (or the lot holding the point) of its city's point, and each city shows some.
{
  const { lonLatToMap } = await import("../../core/util.js");
  const hn = read("regions.json").items.find((i) => i.id === "ha_noi_old"), hue = read("game/landmarks.json").landmarks.flatMap((l) => l.models || []).find((m) => m.asset === "lma_ngomon");
  const want = { HN: lonLatToMap(hn.lon, hn.lat), "26": hue.map };
  for (const [id, p] of Object.entries(want)) assert.ok(Math.hypot(C.OLD_QUARTER[id][0] - p[0], C.OLD_QUARTER[id][1] - p[1]) < 0.05, `OLD_QUARTER ${id} ${C.OLD_QUARTER[id]} is not the data's ${p}`);
  assert.deepEqual(Object.keys(C.OLD_QUARTER).sort(), Object.keys(want).sort());
  const far = [], seen = {};
  for (const Rpx of [30, 60, 150, 250, 350, 625, 1000]) {
    for (const l of lotsAt(Rpx)) {
      if (l.type !== "old") continue;
      const p = C.OLD_QUARTER[l.city.id], d = p ? Math.hypot(l.x - p[0], l.y - p[1]) : Infinity;
      seen[`${l.city.id}@${Rpx}`] = (seen[`${l.city.id}@${Rpx}`] || 0) + 1;
      if (!(d < C.OLD_R + (Rpx > C.LATTICE_RPX ? 0.6 : 2.5))) far.push([Rpx, l.city.name, +d.toFixed(1)]); // (its block reaches the 1 km disc: half a lot, ~2.3 map units on a whole-hex tile)
    }
  }
  assert.deepEqual(far.slice(0, 6), [], "an old-quarter block away from the real old quarter");
  for (const id of Object.keys(want)) assert.ok([150, 350, 1000].every((Rpx) => seen[`${id}@${Rpx}`] > 0), `${id}: no old-quarter block at its point ${JSON.stringify(seen)}`);
  console.log(`old quarter: at its real point ${JSON.stringify(seen)}`);
}

// 9. water.js riverHalfWidthAt through its grid index answers as a scan of every river would, at every reach (the city
//    art asks with a lot's half width as its pad: that reach once fell back to the scan, 1.5 s of the first frames at Hà
//    Nội s 3, loop 2D)
{
  w.riverWidths = read("water2d.json").rivers;
  const mU = (w.raw.km_per_unit ?? 0.2) * 1000;
  const scan = (x, y, s, pad) => { // (over the rivers as drawn: W.riverLines, the smoothed lines with their widths)
    let best = 0;
    W.riverLines(w).forEach((rv) => {
      const p = rv.pts, wm = rv.wm ? rv.wmax / 2 / mU : 0;
      const hw = wm || Math.max(0.4, (10 - rv.rank) * 0.12 * Math.sqrt(s / 0.25)) / s;
      if (hw <= best) return;
      for (let k = 0; k + 3 < p.length; k += 2) {
        const ax = p[k], ay = p[k + 1], dx = p[k + 2] - ax, dy = p[k + 3] - ay, L = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
        if (Math.hypot(x - ax - u * dx, y - ay - u * dy) <= hw + pad) { best = hw; break; }
      }
    });
    return best;
  };
  let n = 0, hits = 0, seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const rv of w.raw.rivers.filter((_, i) => i % 7 === 0)) {
    const p = rv.pts, k = 2 * Math.floor((rnd() * p.length) / 2);
    for (const s of [0.05, 0.3, 3, 12, 40]) for (const pad of [-0.3, 0, 0.5, 2, 6]) {
      const x = p[k] + (rnd() - 0.5) * 12, y = p[k + 1] + (rnd() - 0.5) * 12, a = W.riverHalfWidthAt(w, x, y, s, pad), b = scan(x, y, s, pad);
      n++; if (b > 0) hits++;
      assert.ok(Math.abs(a - b) < 1e-9, `riverHalfWidthAt(${x}, ${y}, s ${s}, pad ${pad}) = ${a}, a scan of every river ${b}`);
    }
  }
  assert.ok(n > 500 && hits > 100, `too few samples: ${n}, ${hits} on a river`);
  console.log(`river index: ${n} points, ${hits} on a river, as a scan of every river`);
  delete w.riverWidths;
}
// 12. Urban lakes (lakes2d: Hồ Tây, Hồ Trúc Bạch, Hồ Hoàn Kiếm): wetNear detects narrow urban lakes even between
//     sparse 6.25-unit lattice centres so cityGroundAt stays 0 over lake water at s 6–40.
{
  const { gunzipSync } = await import("node:zlib");
  const { lakeIndex } = await import("../../ext/water2d/lakes.js");
  const ld = JSON.parse(gunzipSync(readFileSync(new URL("../../../assets/map/lakes2d.json.gz", import.meta.url))));
  const q = ld.q || 20;
  const lakes = ld.lakes.map((o) => {
    const rings = [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r0 of o.r) {
      const n = r0.length / 2, xs = new Float64Array(n), ys = new Float64Array(n);
      let x = 0, y = 0;
      for (let k = 0; k < n; k++) { x += r0[2 * k]; y += r0[2 * k + 1]; const X = xs[k] = x / q, Y = ys[k] = y / q; x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); }
      rings.push({ xs, ys });
    }
    return { rings, box: [x0, y0, x1, y1] };
  });
  w.lakeAt = lakeIndex(lakes);
  let checked = 0;
  const onLake = [];
  for (const s of [6, 10, 12, 20, 40]) {
    const Rpx = R * s;
    for (let x = 4108; x <= 4135; x += 0.5) for (let y = 1486; y <= 1515; y += 0.5) {
      let deep = w.lakeAt(x, y);
      for (let a = 0; deep && a < 8; a++) deep = w.lakeAt(x + Math.cos(a * 0.785) * 0.5, y + Math.sin(a * 0.785) * 0.5);
      if (!deep) continue;
      checked++;
      if (C.cityGroundAt(w, x, y, Rpx) !== 0) onLake.push([s, +x.toFixed(2), +y.toFixed(2)]);
    }
  }
  assert.ok(checked > 500, `too few HN lake samples: ${checked}`);
  assert.deepEqual(onLake, [], `city art on HN urban lakes: ${JSON.stringify(onLake.slice(0, 6))}`);
  // Also verify whole-hex tiles (s = 6, 10 <= LATTICE_RPX): every wet point inside hexPath(0, 0, R, 0.97) is punched
  // out in cityLayout.holes regardless of wobble, and shore towers do not overhang Hồ Tây [4116.77, 1499.03].
  const pip = (poly, x, y) => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  };
  const isoInv = (x, y) => { const ox = x / 0.866, oy = y / 0.5; return [(ox + oy) / 2, (oy - ox) / 2]; };
  const hexRho = (x, y) => Math.max(Math.abs(x), 0.5 * Math.abs(x) + 0.866 * Math.abs(y)) / (0.866 * R);
  const htPt = [4116.77, 1499.03], htCell = grid.cellAt(...htPt), htCx = grid.cx(htCell), htCy = grid.cy(htCell);
  const htDx = htPt[0] - htCx, htDy = htPt[1] - htCy, htCity = w.cityByCell.get(htCell);
  for (const s of [6, 10]) {
    const Rpx = R * s, lay = C.hexLay(w, htCell, htCity, s), L = C.cityLayout(htCity, htCell, R, Rpx, lay);
    let missed = 0;
    for (let x = -R; x <= R; x += 0.5) for (let y = -R; y <= R; y += 0.5) {
      if (hexRho(x, y) > 0.97 || !w.lakeAt(htCx + x, htCy + y)) continue;
      if (!L.holes.some((hl) => { const [u, v] = isoInv(x - hl.x, y - hl.y); return Math.max(Math.abs(u), Math.abs(v)) <= L.half + 1e-6; })) missed++;
    }
    assert.equal(missed, 0, `s=${s}: ${missed} wet points inside hexPath(0.97) missing from holes`);
    let cur = [], hits = 0;
    const ctx = {
      ...mockCtx({ alpha: [], fill: [] }),
      beginPath: () => { cur = []; },
      moveTo: (x, y) => { cur.push([x, y]); },
      lineTo: (x, y) => { cur.push([x, y]); },
      fill: (arg) => { if (!arg && cur.length >= 3 && pip(cur, htDx, htDy)) hits++; },
      fillRect: (x, y, wd, ht) => { if (htDx >= x && htDx <= x + wd && htDy >= y && htDy <= y + ht) hits++; },
    };
    C.drawCityTile(ctx, htCity, 0, 0, R, { Rpx, s, lod: "near", stateColor: [200, 60, 60], seed: htCell, lay, part: "build" });
    assert.equal(hits, 0, `s=${s}: shore buildings overhang Hồ Tây [4116.77, 1499.03] (${hits} fills)`);
  }
  console.log(`urban lakes: ${checked} HN lake samples at s 6–40, 0 on city art; Hồ Tây whole-hex holes & overhang ok at s 6, 10`);
  delete w.lakeAt;
}
console.log("city.test ok");
