// The small waterways of a street tile (streams.js): a bed under both banks, shut under a street with a culvert's mouth on each side, the same height on both sides of a tile's edge.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cutOf } from "../../../core/space.js";
import { cutBanks } from "../geom.js";
import { asRivers, brooks, depthOf, DUG, layStreams } from "./streams.js";
const H = 400, row = (state, ...p) => [2, 40, state, 1, ...p], east = row(1, -4400, 0, 8800, 0), hill = (x, y) => 10 - x / 50 + y / 20, street = (x, y, r) => (Math.abs(x - 100) < 4 + r ? "street" : null);
test("a bed as deep as its width asks, under the lower bank, falling with the land", () => {
  const { segs, runs, mouths } = layStreams([east], hill, H, () => null); assert.equal(runs.length, 1); assert.equal(mouths.length, 0);
  for (const s of segs) { assert.equal(s.r, DUG); assert.ok(s.a.c <= hill(s.a.x, -3) - depthOf(4) + 1e-6 && s.a.c > hill(s.a.x, -3) - depthOf(4) - 1.2, String(s.a.c)); }
  const [b] = brooks(runs); assert.ok(b.z[0] > runs[0].z[0] && b.z[0] < hill(-440, -3)); assert.equal(brooks(layStreams([row(2, -4400, 0, 8800, 0), row(0, -4400, 0, 8800, 0)], hill, H, () => null).runs).length, 0, "water only where the map says so");
});
test("under a street it is shut, a culvert's mouth on each side", () => {
  const { segs, mouths } = layStreams([east], hill, H, street); assert.equal(mouths.length, 2); for (const s of segs) for (const p of [s.a, s.b]) assert.ok(Math.abs(p.x - 100) > 4 + 2 * 0.6, String(p.x));
  assert.ok(mouths[0].x < 100 && mouths[0].ux === -1 && mouths[1].x > 100 && mouths[1].ux === 1);
});
test("both tiles have the same height at their common side", () => {
  const bumpy = (x) => 5 + Math.sin(x / 9), a = layStreams([east], (x) => bumpy(x), H, () => null).runs[0], b = layStreams([east], (x) => bumpy(x + 800), H, () => null).runs[0], at = (r, x) => { for (let i = 1; i + 3 < r.row.length; i += 2) if (r.row[i] <= x && r.row[i + 2] >= x) return r.z[(i - 1) / 2] + ((r.z[(i + 1) / 2] - r.z[(i - 1) / 2]) * (x - r.row[i])) / (r.row[i + 2] - r.row[i]); };
  assert.ok(Math.abs(at(a, 400) - at(b, -400)) < 0.02, `${at(a, 400)} ${at(b, -400)}`);
});
test("the ground is dug there, and the strip between it and a street stays", () => {
  const { segs } = layStreams([row(1, -4400, -100, 8800, 0)], () => 5, H, () => null), road = Object.assign([0, -400, 5, 400, 5], { a: { x: -400, y: 5, c: 5, up: 0 }, b: { x: 400, y: 5, c: 5, up: 0 }, hw: 3, wk: 0, r: 0 });
  const it = cutOf([road, ...segs], () => 5, H, () => 99, () => false, null, 2, 0.5); let q = it.next(); while (!q.done) q = it.next(); const at = q.value.at; assert.ok(at(0, -10) < 5 - 0.8, String(at(0, -10))); assert.ok(at(0, -2) > 4.95, `the strip: ${at(0, -2)}`);
});
test("planted things keep out", () => { const [r] = asRivers([east]); assert.deepEqual(r, [4 + 1 + (2 * depthOf(4)) / 1.5, -440, 0, 440, 0]); });
test("a street in a cutting: the bed ends behind the cutting's edge and does not go down into it; under a level one it makes room for the culvert", () => {
  const at = (z0) => layStreams([east], () => 10, H, street, (x) => (Math.abs(x - 100) < 4 ? z0 : 10)), deep = at(7), flat = at(10);
  for (const m of deep.mouths) assert.ok(Math.abs(m.x - 100) > 4 + 3 / 1.5, `${m.x}`); for (const r of deep.runs) for (const z of r.z) assert.ok(z >= 10 - depthOf(4) - 1e-9, String(z));
  assert.equal(deep.mouths.length, 2); assert.ok(flat.mouths.every((m) => m.z <= 10 - 1.1 + 0.3 && m.z >= 10 - 1.2), JSON.stringify(flat.mouths));
});
test("a culvert's mouth stands as near to its street as its bank lets it, and the bed's rim covers a whole cell of the cut", () => {
  const { mouths, segs } = layStreams([east], () => 5, H, street), gap = depthOf(4) / 1.5 + 0.3; for (const m of mouths) { const d = Math.abs(m.x - 100) - 4; assert.ok(d >= gap - 0.01 && d < gap + 0.4, `${d} m from the street, ${gap} asked`); }
  const it = cutOf(segs, () => 5, H, () => 99, () => false, null, 2, 0.5); let q = it.next(); while (!q.done) q = it.next(); q.value.banks.fill = []; const g = cutBanks(q.value.banks, () => 5); let out = 0; for (let i = 0; i < g.position.length; i += 3) if (Math.abs(g.position[i]) < 50) out = Math.max(out, Math.abs(g.position[i + 2])); assert.ok(out > 2 + 0.6 + 2.83, String(out));
});

test("a bed that meets a mapped river comes down to its water", () => {
  const wet = (x) => x > 100, { runs } = layStreams([east], () => 10, H, (x) => (wet(x) ? "water" : null), undefined, (x) => (wet(x) ? 7 : -1e9)), r = runs[0], [q] = brooks(runs);
  assert.ok(r.row.at(-2) > 100 - 4 && r.row.at(-2) <= 100); assert.ok(q.z.at(-1) < 8.1 && q.z.at(-1) >= 7, String(q.z.at(-1))); assert.ok(r.z[0] > 9);
});

test("under a bridge of the map the bed goes through, narrower where the road onto it is near", () => {
  const ends = (x, y, r) => (Math.abs(x - 100) < 4 && Math.abs(y) > 2.5 - r ? "street" : null); // (a road over it, open 5 m wide in its middle)
  const a = layStreams([east], hill, H, ends), b = layStreams([east], hill, H, ends, hill, null, (x) => Math.abs(x - 100) < 20);
  assert.equal(a.runs.length, 2); assert.equal(b.runs.length, 1); assert.equal(b.mouths.length, 0); assert.ok(b.segs.some((s) => s.hw < 2) && b.segs.some((s) => s.hw === 2));
});

test("the ground ends at the bank's top and at a culvert's wall, not metres out over the bed", () => {
  for (const off of [0, 0.4, 0.9, 1.3, 1.7]) { // (however the points of the raster lie to the bed)
    const L = layStreams([row(1, -4400, off * 10, 8800, 0)], () => 10, H, street, undefined, null, undefined, () => ({ h: Math.PI / 2 })), it = cutOf(L.segs, () => 10, H, () => 99, () => false, null, 2, 0.5); let r; while (!(r = it.next()).done); const c = r.value;
    const edge = (at) => { let t = 0; while (t < 12 && at(t) < 10) t += 0.05; return t; }, top = 2 + 1.35 + 0.1; // (half the bed, and the bank's quarter metres)
    for (const g of [1, -1]) { const e = edge((t) => c.at(-50.7, off + g * t)); assert.ok(e > top - 0.7 && e < top + 1.6, `bank ${off} ${e}`); }
    const m = L.mouths[0], w = edge((t) => c.at(m.x - 3 + t, off)) - 3; assert.ok(w > -0.4 && w < 1, `wall ${off} ${w}`);
  }
  assert.equal(layStreams([east], hill, H, street, hill, null, undefined, () => ({ h: 0.3 })).mouths.length, 0, "no head where it runs along the road");
});

test("a line that ends on the beach runs on into the sea, one that ends far from any water does not", () => {
  const sea = (from) => (x) => (x > from ? "water" : null), ends = (from) => layStreams([row(1, -4400, 0, 5000, 0)], () => 10, H, sea(from)).runs[0].row.at(-2); // (its end: x = 60)
  assert.ok(ends(85) > 80 && ends(85) <= 85, String(ends(85))); assert.equal(ends(120), 60);
});

test("at the beach the sea stands in the bed's mouth, out over the end of the cut", () => {
  const land = (x) => Math.max(0, (100 - x) / 25), sea = (x) => x > 100, { runs } = layStreams([east], land, H, (x) => (sea(x) ? "water" : null), undefined, (x) => (sea(x) ? 0 : -1e9)), q = brooks(runs); assert.equal(q.length, 3);
  const xs = (s) => s.row.slice(1).filter((_, i) => i % 2 === 0); assert.ok(Math.max(...xs(q[2])) > 102.5 && Math.min(...xs(q[1])) > 60 && Math.min(...xs(q[2])) < Math.max(...xs(q[1]))); assert.ok(q[1].z.concat(q[2].z).every((z) => z === -0.02) && q[2].w === 8 && q[1].w > 4 && q[1].w < 4 + (2 * depthOf(4)) / 1.5 + 0.3, String(q[1].w));
});
