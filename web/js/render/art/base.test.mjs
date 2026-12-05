// node web/js/render/art/base.test.mjs: the seamless base map (base.js) and the surf crests (water.js surfArcs).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prepareWorld } from "../../world.js";

globalThis.Path2D ??= class { moveTo() {} lineTo() {} closePath() {} rect() {} }; // shoreGeom builds paths; node has none
const { fieldPixels, regionLoops } = await import("./base.js");
const { surfArcs, fillGaps, smoothLine, COAST } = await import("./water.js");
const { decodeAdmin, ringPoints, classifyArcs, lensLevel } = await import("./admin.js");

const read = (f) => JSON.parse(readFileSync(new URL(`../../../data/${f}`, import.meta.url)));
const w = prepareWorld(read("world.json"), read("cities.json"));
const { grid, water } = w;

// 1. field: every land hex centre is opaque and close to its own colour's neighbourhood; open sea stays empty
const t0 = performance.now();
const F = fieldPixels(w);
const ms = performance.now() - t0;
let land = 0, opaque = 0, sea = 0, seaEmpty = 0;
for (let i = 0; i < grid.size; i++) {
  const x = Math.floor(grid.cx(i) * F.k), y = Math.floor(grid.cy(i) * F.k), p = 4 * (y * F.W + x);
  if (!water[i]) { land++; if (F.px[p + 3] === 255) opaque++; } else {
    let far = true; // water two rings from any land
    for (let d = 0; d < 6 && far; d++) { const j = grid.neighbour(i, d); if (j >= 0 && !water[j]) far = false; for (let e = 0; e < 6 && far && j >= 0; e++) { const q = grid.neighbour(j, e); if (q >= 0 && !water[q]) far = false; } }
    if (far) { sea++; if (F.px[p + 3] === 0) seaEmpty++; }
  }
}
assert.equal(opaque, land, "every land hex centre is painted");
assert.equal(seaEmpty, sea, "open sea is left to the water art");
console.log(`field ${F.W}×${F.H} in ${ms.toFixed(0)} ms; ${land} land hexes, ${sea} open-sea hexes`);

// 2. regionLoops: one closed loop round a single hex, two groups on a pair of neighbours
const one = regionLoops(grid, (i) => (i === 30000 ? "a" : null));
assert.equal(one.get("a").length, 1);
const pair = regionLoops(grid, (i) => (i === 30000 ? "a" : i === 30001 ? "b" : null));
assert.ok(pair.get("a").length === 1 && pair.get("b").length === 1);
const L = one.get("a")[0];
for (let q = 0; q < L.x.length; q++) assert.ok(Math.hypot(L.x[q] - grid.cx(30000), L.y[q] - grid.cy(30000)) < grid.R, "inside the hex's circumcircle");

// 3. surf crests follow the shore: land just inland of the crest, water just seaward, for nearly every point
const A = surfArcs(w);
let n = 0, ok = 0;
for (let p = 0; p < A.x.length; p++) {
  const a = grid.cellAt(A.x[p] - A.nx[p] * grid.R * 0.45, A.y[p] - A.ny[p] * grid.R * 0.45);
  const b = grid.cellAt(A.x[p] + A.nx[p] * grid.R * 0.45, A.y[p] + A.ny[p] * grid.R * 0.45);
  n++;
  if (a >= 0 && b >= 0 && !water[a] && water[b]) ok++;
}
assert.ok(A.n > 500, `crests: ${A.n}`);
assert.ok(ok / n > 0.9, `crest points with land inland and sea seaward: ${ok}/${n}`);
for (let k = 0; k < A.n; k++) assert.ok(A.len[k] >= 3 && A.len[k] <= 28);
// a stretch's runs overlap (no gaps in the wash) and the next run never shares the phase group
let joined = 0;
for (let k = 1; k < A.n; k++) {
  const e = A.start[k - 1] + A.len[k - 1] - 1, b = A.start[k];
  if (Math.hypot(A.x[e - 2] - A.x[b], A.y[e - 2] - A.y[b]) < 1e-3) { joined++; assert.notEqual(A.group[k], A.group[k - 1]); }
}
assert.ok(joined > A.n * 0.4, `overlapping runs: ${joined}/${A.n}`);
console.log(`surf: ${A.n} runs, ${A.x.length} points, ${joined} joined, ${(100 * ok / n).toFixed(1)}% land-in / sea-out`);
// calm shores (mangrove, mud) get no surf; the cache follows the coast kinds
w.coastKind = new Uint8Array(grid.size).fill(COAST.MANGROVE);
assert.equal(surfArcs(w).n, 0);
w.coastKind = null;
assert.equal(surfArcs(w).n, A.n);
// river widths: short gaps between measured vertices are filled, long ones and the ends are left
assert.deepEqual([...fillGaps(Float32Array.from([-1, 100, -1, -1, 400, -1, -1, -1, 200, -1]), 2)], [-1, 100, 200, 300, 400, -1, -1, -1, 200, -1]);
// river lines are drawn round, not as straight runs with sharp corners (owner: the Sài Gòn's Thủ Thiêm loop drawn as an
// angular outline at TP.HCM s 14-25; world.json's vertices are ~900 m apart): smoothLine keeps the ends, rounds a bend
// in pieces of a small turn close to the line, leaves a straight run alone, and carries the widths along
const turns = (p) => {
  const q = [p[0], p[1]], r = [];
  for (let k = 2; k < p.length; k += 2) if (Math.hypot(p[k] - q[q.length - 2], p[k + 1] - q[q.length - 1]) > 0.05) q.push(p[k], p[k + 1]); // (no zero pieces)
  for (let k = 2; k + 3 < q.length; k += 2) {
    let d = Math.abs(Math.atan2(q[k + 3] - q[k + 1], q[k + 2] - q[k]) - Math.atan2(q[k + 1] - q[k - 1], q[k] - q[k - 2]));
    r.push(((d > Math.PI ? 2 * Math.PI - d : d) * 180) / Math.PI);
  }
  return r;
};
{
  const corner = [0, 0, 4.5, 0, 9, 0, 9, 4.5, 9, 9], [q, v] = smoothLine(corner, [100, 0, 300, 300, 300]);
  assert.deepEqual([q[0], q[1], q.at(-2), q.at(-1)], [0, 0, 9, 9]);
  assert.ok(Math.max(...turns(q)) <= 15, `corner: ${Math.max(...turns(q)).toFixed(0)}° a piece`);
  assert.ok(q.every((x, j) => j % 2 || Math.min(Math.abs(q[j + 1]), Math.abs(x - 9)) <= 0.8), "the bend stays within 0.8 (160 m) of the line");
  assert.equal(v.length, q.length / 2);
  assert.ok(v.every((x) => x === 100 || x >= 300 || x === 0), "an unmeasured end takes the nearer value, not a blend"); // (0 = unmeasured)
  assert.equal(smoothLine([0, 0, 1, 0, 2, 0, 3, 0])[0].length, 8, "a straight run stays as it is");
  let before = 0, after = 0;
  for (const rv of w.raw.rivers) { before += turns(rv.pts).filter((d) => d > 30).length; after += turns(smoothLine(rv.pts)[0]).filter((d) => d > 30).length; }
  assert.ok(after * 20 <= before, `world rivers: ${before} turns over 30° → ${after}`);
  const sg = w.raw.rivers.filter((rv) => rv.name === "Sông Sài Gòn" || rv.name === "Sông Hậu");
  assert.ok(Math.max(...sg.flatMap((rv) => turns(smoothLine(rv.pts)[0]))) <= 25, "the Sài Gòn and the Hậu: no sharp corner");
  console.log(`rivers: ${before} turns over 30° → ${after} smoothed`);
}

// 4. admin_geo.json: 34 provinces and 63 former provinces, closed rings, every unit index once; the land border is a
// small part of the single (outer) arcs, the coast the rest; a lens of one value per province is told apart
const D = decodeAdmin(read("admin_geo.json"));
for (const [level, n] of [["34", 34], ["63", 63]]) {
  const L = D[level], ids = new Set(L.units.map((u) => u.i));
  assert.equal(ids.size, n, `${level}: ${ids.size} units`);
  for (const u of L.units) for (const r of u.rings) {
    const p = ringPoints(L, r);
    assert.ok(Math.hypot(p[0] - p[p.length - 2], p[1] - p[p.length - 1]) < 0.6, `${level} unit ${u.i}: ring closes`);
  }
  const { used, land } = classifyArcs(w, L);
  const single = used.reduce((a, v) => a + (v === 1), 0), lb = land.reduce((a, v) => a + v, 0);
  assert.ok(lb > 0 && lb < single, `${level}: land-border arcs ${lb} of ${single} outer arcs`);
  console.log(`admin ${level}: ${L.units.length} units, ${L.arcs.length} arcs (${lb} land border)`);
}
const perProvince = { values: Array.from(w.raw.owner, (o) => (o >= 0 ? o * 10 : null)) };
const perCell = { values: Array.from(w.raw.owner, (o, i) => (o >= 0 ? i : null)) };
assert.equal(lensLevel(w, perProvince), "34");
assert.equal(lensLevel(w, perCell), "cell");
console.log("base.test ok");
