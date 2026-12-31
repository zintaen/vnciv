// node web/js/ext/game/detail/waterline.test.mjs: a river lies at the height the ground has in its middle, on both sides of a tile's edge alike; its bank falls from the outline; a street over it is left.
import assert from "node:assert/strict";
import { digWaters, fitBank, meetTown, seaLine, waterLevels } from "./waterline.js";
import { shoreRaster } from "./tilecut.js";
import { cutFloor, floorSeen, paintedOnce, polygons, topOf } from "../geom.js"; import { segGrid } from "../../../core/space.js";
const H = 400, run = (g) => { let q; do q = g.next(); while (!q.done); return q.value; };
// (a river of 120 m from west to east, 4 m under its banks in the data, whose own slope is 60 m wide; it falls 1 m a tile)
const hill = (X, y) => 10 - X / 800 - 4 * Math.min(1, Math.max(0, (60 - Math.abs(y)) / 40)), row = [-H, -60, H, -60, H, 60, -H, 60];
const tile = (o) => waterLevels([row], null, (x, y) => hill(x + o, y), H), A = tile(0), B = tile(800);
for (const y of [-60, 60]) { assert.equal(A(0, H, y), B(0, -H, y)); assert.ok(Math.abs(A(0, H, y) - (hill(400, 0) + 0.15)) < 0.8, `${A(0, H, y)}`); }
assert.ok(A(0, -H, 60) > A(0, H, 60));
const S = seaLine((x) => x > 300, H), M = waterLevels([row], null, (x, y) => hill(x, y), H, S, 1); assert.equal(M(0, 310, 60), 1); assert.equal(M(0, 0, 60), A(0, 0, 60)); assert.equal(seaLine(() => false, H), null);
const T = meetTown(A, [row], [[-300, 0, 2], [-300, 60, 2]], H); assert.equal(T(0, -300, 60), 2); assert.equal(T(0, 0, 60), A(0, 0, 60)); assert.equal(meetTown(() => 7, [[0, 0, 60, 0, 60, 40]], [[90, 0, 2]], H)(0, 60, 0), 7);
{ const f = (k, x) => 3 - 2 * Math.max(0, Math.min(1, (x - 160) / 160)), q = polygons([row], "#000000", 0, null, f, null, 80), t = topOf([q]); assert.ok(Math.abs(t(350, 0) - 1) < 0.05 && Math.abs(t(150, 20) - 3) < 0.05 && Math.abs(t(-200, 0) - 3) < 0.05); let a = 0; for (let i = 0; i < q.index.length; i += 3) { const [A, B, C] = [0, 1, 2].map((j) => q.index[i + j] * 3), P = q.position; a += ((P[B] - P[A]) * (P[A + 2] - P[C + 2]) - (P[C] - P[A]) * (P[A + 2] - P[B + 2])) / 2; } assert.ok(Math.abs(a - 800 * 120) < 1, `${a}`); assert.ok(q.index.length < 200, `${q.index.length}`); }
const pond = [0, 0, 60, 0, 60, 40, 0, 40], P = waterLevels([pond], null, (x) => 5 + x / 60, H); assert.equal(P(0, 60, 0), P(0, 60, 40)); assert.ok(P(0, 60, 0) < 5.6 && P(0, 0, 0) <= 5);
const s = () => 6, sheet = (x, y) => (Math.abs(y) <= 60 ? s() : -1e9), K = run(digWaters(null, [row], null, (x, y) => hill(0, y), sheet, H, (x) => Math.abs(x) < 10));
{ const L = run(digWaters(null, [row], null, (x, y) => hill(0, y), sheet, H, () => false, undefined, () => true)), O = run(digWaters(null, [row], null, (x, y) => hill(0, y), sheet, H, () => false)); let near = 0, mid = 0; for (let k = 0; k < L.z.length; k++) { const y = Math.floor(k / L.n) * 2 - H; if (O.z[k] < 9e3 && Math.abs(y) > 56) { near++; assert.ok(L.z[k] > 9e3, `beside the open water nothing is dug: ${y}`); } if (O.z[k] < 9e3 && Math.abs(y) < 50) { mid++; assert.equal(L.z[k], O.z[k]); } } assert.ok(near && mid); }
{ // the next tile to the east has no water: a bank there, as on the outline; to the west the river goes on, dug up to the side
  const own = (x, y) => (Math.abs(x) <= H ? sheet(x, y) : -1e9), E = run(digWaters(null, [row], null, (x, y) => hill(0, y) + 3, own, H, () => false, undefined, null, [true, false, true, true])), W = run(digWaters(null, [row], null, (x, y) => hill(0, y) + 3, own, H, () => false));
  assert.ok(W.at(H, 0) < 6 && E.at(-H, 0) < 6 && E.at(H, 0) > 9e3 && E.at(H - 2, 0) > 7 && E.at(H - 40, 0) < 6, `${W.at(H, 0)} ${E.at(-H, 0)} ${E.at(H, 0)} ${E.at(H - 2, 0)} ${E.at(H - 40, 0)}`);
}
assert.equal(K.at(100, 70), 1e4); assert.ok(K.at(100, 58) > 8 && K.at(100, 50) < 6 && K.at(100, 50) >= 5.4 - 1e-4); assert.equal(K.at(0, 50), 1e4);
assert.equal(run(digWaters(null, [row], null, () => 3, sheet, H, () => false)), null); { // the bank begins on the outline, not at the raster's next point: no saw teeth along a river; every cell once, seen from above
  const run = (g) => { let r; while (!(r = g.next()).done); return r.value; }, H = 40, w = [-40, -40, 40, -40, 40, 11.3, -40, -7.1], hill = () => 3;
  const inside = (x, y) => y < -7.1 + (x + 40) * 18.4 / 80 ? 1 : -1e9, cut = run(digWaters(null, [w], () => [], hill, inside, H, () => false)), F = run(cutFloor(cut, hill, "#7d6c4a"));
  const P = F.position, I = F.index; let bad = 0, area = 0; for (let i = 0; i < I.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => I[i + k] * 3), s = ((P[b] - P[a]) * (-P[c + 2] + P[a + 2]) - (P[c] - P[a]) * (-P[b + 2] + P[a + 2])) / 2; area += s; if (s < -1e-6) bad++; const ys = [a, b, c].map((k) => P[k + 1]); if (Math.min(...ys) < 2.6) for (const k of [a, b, c]) { const d = -P[k + 2] - (-7.1 + (P[k] + 40) * 0.23); if (d > 0.35) bad++; } }
  assert.equal(bad, 0); assert.ok(Math.abs(area - 80 * 42.1) < 200, `${area} m²`);
}
{ // two waters that share a side: dug through, no wall between them
  const run = (g) => { let r; while (!(r = g.next()).done); return r.value; }, a = [-40, -40, 0, -40, 0, 0, -40, 0], b = [0, -40, 40, -40, 40, 0, 0, 0], c = run(digWaters(null, [a, b], () => [], () => 3, (x, y) => (y <= 0 ? 1 : -1e9), 40, () => false));
  assert.ok(c.at(0, -20) < 1, `${c.at(0, -20)}`); assert.ok(c.at(-20, -1) > 2);
}
{ // the picture's raster runs through the hill's own height on the bank: land stays to within a hand of it, water is left out
  const run = (g) => { let r; while (!(r = g.next()).done); return r.value; }, w = [-40, -40, 40, -40, 40, 9.3, -40, -7.1], hill = (x, y) => 3 + 0.2 * y, c = run(digWaters(null, [w], () => [], hill, (x, y) => (y < -7.1 + ((x + 40) * 16.4) / 80 ? -9 : -1e9), 40, () => false)), o = shoreRaster(c, hill);
  let seen = 0; for (let x = -30; x < 30; x += 0.7) for (const d of [-0.4, 0.4]) { const y = -7.1 + ((x + 40) * 16.4) / 80 + d, i = Math.floor((x + 40) / 2), j = Math.floor((y + 40) / 2), K = [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]].map(([p, q]) => o[q * c.n + p]); if (!K.some((v) => v > 5e4)) continue; const f = (x + 40) / 2 - i, g = (y + 40) / 2 - j, [a, b, e, h] = K.map((v) => (v > 5e4 ? v - 1e5 : v)); seen++; assert.equal(hill(x, y) > (a * (1 - f) + b * f) * (1 - g) + (e * (1 - f) + h * f) * g, d < 0, `${x} ${d}`); }
  assert.ok(seen > 100, `${seen}`);
}
// a bank that dips between two corners: the water lies on it all along, on either turn of the outline and round an island (a triangle from corner to corner stood there as a wall of water)
{ const g = (x, y) => (Math.abs(x) < 25 && Math.abs(y) < 41 ? 0 : 5), at = (x, y) => g(x, y);
  for (const turn of [1, -1]) for (const hole of [false, true]) {
    const own = (r) => (turn > 0 ? r : r.reduce((o, _, i) => (i & 1 ? o : [r[i], r[i + 1], ...o]), [])), big = own(hole ? [-300, -300, 300, -300, 300, 300, -300, 300] : [-40, -40, 40, -40, 40, 40, -40, 40]), isle = own([-40, -40, 40, -40, 40, 40, -40, 40]);
    const rows = [hole ? big : fitBank(big, at, g, 400)], q = polygons(rows, "#000000", 0, null, (k, x, y) => at(x, y), hole ? () => [fitBank(isle, at, g, 400, true)] : null, 80), z = topOf([q], 50); assert.ok(rows[0].length > 8 || hole);
    for (const s of [-1, 1]) for (let x = -8; x <= 8; x += 0.5) for (const d of [0.001, 0.005, 0.012, 0.03]) { const h = z(x, s * (40 + (hole ? d : -d))); assert.ok(h < 0.3, `${turn} ${hole} ${x} ${s} ${d}: ${h}`); }
  } }
console.log("waterline ok");
{ // a cutting's floor is drawn once, and not under a street; every bit of it that can be seen is there
  const n = 41, st = 2, h = 40, P = new Float32Array(n * n * 3), I = []; for (let k = 0; k < n * n; k++) P.set([(k % n) * st - h, 0, h - Math.floor(k / n) * st], 3 * k); for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const k = j * n + i; I.push(k, k + 1, k + n + 1, k, k + n + 1, k + n); }
  const F = { position: P, index: new Uint32Array(I) }, streets = segGrid([[2, -30, 5, 0, 5, 20, 15]], () => 6), seen = floorSeen(F, streets), wet = (x0, x1) => x1 > 30, S = { position: P, index: seen }, { paint, earth } = paintedOnce(S, (a) => P[3 * a + 2] > -38, wet);
  const has = (L, x, y) => { let m = 0; for (let i = 0; i < L.length; i += 3) { const q = [0, 1, 2].map((k) => [P[3 * L[i + k]], -P[3 * L[i + k] + 2]]), c = (a, b) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]); if (c(q[0], q[1]) > 0 && c(q[1], q[2]) > 0 && c(q[2], q[0]) > 0) m++; } return m; };
  const road = (x, y) => (x > -30 && x < 0 && Math.abs(y - 5) < 6) || (x >= 0 && x < 20 && Math.abs((y - 5 - x / 2) / Math.hypot(1, 0.5)) < 6);
  assert.ok(seen.length < I.length * 0.95, `${seen.length} of ${I.length}`); assert.equal(has(seen, -15.3, 5.2), 0);
  for (let x = -39.31; x < 40; x += 1.7) for (let y = -39.07; y < 40; y += 1.7) { const m = has(seen, x, y), a = has(paint, x, y), b = has(earth, x, y); assert.ok(m === 1 || (m === 0 && road(x, y)), `${x},${y}: ${m}`); assert.ok(a + b >= m && (a + b === m || x > 27), `${x},${y}: drawn ${a + b} times`); }
}
