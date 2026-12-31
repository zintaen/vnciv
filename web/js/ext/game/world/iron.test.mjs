import test from "node:test";
import assert from "node:assert/strict";
import { corners, ironSpots, modelAt, mouthAt } from "./iron.js";
import { segGrid } from "../../../core/space.js";

/** A street 200 m long along x, one across it at x = 200, both 10 m wide. */
function street(over = {}) {
  const mk = (id, a, b, p) => ({ id, a, b, pts: p, cum: [0, Math.hypot(p[2] - p[0], p[3] - p[1])], len: Math.hypot(p[2] - p[0], p[3] - p[1]), cls: 3, flags: 0, name: `s${id > 0 ? 1 : 0}`, ...over });
  const edges = [mk(0, 0, 1, [0, 0, 200, 0]), mk(1, 1, 2, [200, 0, 200, 90]), mk(2, 1, 3, [200, 0, 200, -90])];
  const rows = edges.map((e) => Object.assign([e.cls, ...e.pts], { w: 10, ...(over.soft && { soft: true }) }));
  return { edges, nodes: [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 90 }, { x: 200, y: -90 }], road: segGrid(rows, (r) => r.w / 2) };
}
const inlets = (L) => L.filter((q) => q.k === "inlet"), covers = (L) => L.filter((q) => q.k !== "inlet");

test("the same street gives the same places, all inside the carriageway, inlets at the kerb", () => {
  const L = ironSpots(street()); assert.deepEqual(L, ironSpots(street()));
  assert.ok(covers(L).length >= 6 && inlets(L).length >= 12);
  const { road } = street(); for (const q of L) { const n = road.nearest(q.x, q.y, 9); assert.ok(n.hw - n.d > 0.2, `${q.k} at ${q.x}, ${q.y}`); if (q.k === "inlet") assert.ok(n.hw - n.d < 0.3); assert.equal(q.src, 1); }
});
test("inlets on a side are at most 30 m apart (TCVN 13592:2022, 16.5.3)", () => {
  for (const level of [() => 0, (x) => -0.01 * x, (x) => 0.01 * Math.abs(x - 110)]) for (const side of [1, -1]) {
    const X = inlets(ironSpots({ ...street(), level })).filter((q) => Math.abs(q.y) < 5 && q.x < 194 && q.y * side > 0).map((q) => q.x).sort((a, b) => a - b);
    assert.ok(X.length > 5); for (let i = 1; i < X.length; i++) assert.ok(X[i] - X[i - 1] < 30.01, `${X[i - 1]} to ${X[i]}`);
  }
});
test("an inlet stands before the junction where the water arrives, and in a sag", () => {
  const near = (L, x) => inlets(L).some((q) => Math.abs(q.x - x) < 2 && Math.abs(q.y) < 5);
  assert.ok(near(ironSpots({ ...street(), level: (x) => -0.01 * x }), 191));
  assert.ok(near(ironSpots({ ...street(), level: (x) => 0.01 * Math.abs(x - 100) }), 100));
});
test("none on earth, a bridge, in a tunnel or without a kerb", () => { for (const o of [{ flags: 32 }, { flags: 8 }, { flags: 16 }, { soft: true }]) assert.equal(ironSpots(street(o)).length, 0); });
test("nothing on a deck or the climb to it, whatever OSM calls the piece; the street under it keeps its own", () => {
  const S = street(), up = S.edges[0].pts, high = (row, x) => (row[1] === up[0] && row[2] === up[1] && x > 60 && x < 150 ? 4 : 0), real = [[0, 100, 2], [1, 100, 5.8], [0, 30, 2]];
  const L = ironSpots({ ...S, real, lift: high }), on = L.filter((q) => Math.abs(q.y) < 5 && q.x > 60 && q.x < 150); assert.deepEqual(on, []);
  assert.ok(L.some((q) => q.src === 0 && Math.round(q.x) === 30)); assert.ok(L.filter((q) => q.x < 60).length > 3);
  // a photo's cover and a side street's are brought to the nearest carriageway: on a piece marked as a bridge there is none either
  const B = street(); B.edges[0].flags = 8; assert.deepEqual(ironSpots({ ...B, real }).filter((q) => Math.abs(q.y) < 5 && q.x < 194), []);
  assert.deepEqual(ironSpots({ ...S, real, wet: (x, y) => x > 60 && x < 150 }).filter((q) => q.x > 60 && q.x < 150), []); // (over a stream without a bridge on the map)
  // a street under a flyover is asked by its own row, not by what lies over it
  const main = (L) => L.filter((q) => Math.abs(q.y) < 5 && q.x < 180), all = main(ironSpots(S)), under = ironSpots({ ...S, lift: (row) => (row[1] === 200 ? 9 : 0) }); assert.deepEqual(main(under), all); assert.ok(!under.some((q) => Math.abs(q.y) > 10));
});
test("no guess within 12 m of a real one of its kind; a real one is brought to the road or left out", () => {
  const L = ironSpots({ ...street(), real: [[0, 100, 2], [1, 60, 5.8], [0, 100, 30]] }), real = L.filter((q) => q.src === 0);
  assert.deepEqual(real.map((q) => [q.k === "inlet", Math.round(q.x)]), [[false, 100], [true, 60]]);
  for (const r of real) for (const q of L) if (q.src && (q.k === "inlet") === (r.k === "inlet")) assert.ok(Math.hypot(q.x - r.x, q.y - r.y) >= 12);
});
test("an inlet never lies half on the kerb, be the pavement drawn higher than the road or lower", () => {
  for (const h of [0.15, -0.08]) for (const s of [1, -1]) {
    const P = corners({ k: "inlet", x: 0, y: s * 4.76, h: 0, s }, (x, y) => (s * y > 5 - 0.2 * (x + 0.45) ? h : 0)); assert.deepEqual([P[1], P[4], P[7], P[10]], [0, 0, 0, 0]); assert.ok(P[0] > P[6]);
  }
});
test("iron lies over the paint, and no asphalt comes through it where the road bends", async () => {
  const { PAVE } = await import("../../../core/space.js"), { readFileSync } = await import("node:fs"), LIFT = +/LIFT = ([\d.]+)/.exec(readFileSync(new URL("../systems/iron.js", import.meta.url), "utf8"))[1];
  for (const c of [0, 1, 2, 3]) assert.ok(PAVE.road(c) + LIFT > PAVE.mark, `class ${c}`);
  const hump = (x) => 0.05 - Math.abs(x) * 0.1, P = corners({ k: "inlet", x: 0, y: 0, h: 0, s: 1 }, hump, 0.02); assert.ok(P[1] >= hump(0) + 0.019);
});
test("no tree and no power pole on or under a deck; a lamp stays (world/place.js)", async () => {
  const { furniture, offDecks } = await import("./place.js"), { createSpace } = await import("../../../core/space.js"), row = Object.assign([2, -190, 0, 190, 0], { w: 10, walk: 3 }), up = (x) => (Math.abs(x) < 60 ? 5 : 0);
  const make = (deck) => furniture({ half_m: 200 }, [row], Object.assign(createSpace({ roads: [row] }), { deck }), () => 0.5), F = make((x) => up(x) > 0.5), on = (L) => L.filter(([x]) => up(x) > 0.5).length;
  assert.ok(on(make().trees) > 3 && on(make().poles) > 1); assert.deepEqual([on(F.trees), on(F.poles)], [0, 0]); assert.ok(on(F.lamps) > 2 && F.trees.length > 5);
  assert.deepEqual(offDecks([["oak", 0, 0], ["oak", 80, 0], ["pole", 1, 0], ["lamp", 2, 0]], up, (s) => s === "oak").map((t) => t[1]), [80, 2]);
});
test("a lane's channel runs along one side, inside it, and not over a side street's mouth; its models follow each other", () => {
  const S = street({ cls: 4 }), D = Array.from({ length: 9 }, (_, i) => { for (const e of S.edges) e.name = `lane ${i}`; return ironSpots(S).filter((q) => q.k === "ditch" && Math.abs(q.y) < 5 && q.x < 190); }).filter((l) => l.length);
  assert.ok(D.length > 0 && D.length < 9); const l = D[0].sort((a, b) => a.x - b.x); assert.ok(l.length > 150); assert.equal(new Set(l.map((q) => Math.sign(q.y))).size, 1);
  for (let i = 1; i < l.length; i++) assert.ok(Math.abs(l[i].x - l[i - 1].x - 1) < 0.01); for (const q of l) assert.ok(5 - Math.abs(q.y) > 0.35 && Math.abs(q.y) > 4.4);
  const q = { ...l[0], h: 0 }, sg = Math.sign(q.y), kerb = (x, y) => (sg * y > 5 ? 2.14 : 2); q.at = corners(q, kerb); const o = modelAt(q); assert.ok(Math.abs(Math.abs(o.m[12] - q.x) - 0.5) < 1e-9 && Math.abs(o.m[13] - 2) < 1e-9 && o.m[5] > 0.999);
  assert.equal(modelAt({ ...q, at: corners(q, () => 2) }), null, "no kerb beside it: it ends");
});
test("no cover lies on a lane's channel", () => {
  let n = 0; for (let i = 0; i < 9; i++) { const S = street({ cls: 4 }); for (const e of S.edges) e.name = `lane ${i}`; S.real = [60, 90, 130].flatMap((x) => [[0, x, 4.5], [0, x, -4.5]]); const L = ironSpots(S), D = L.filter((q) => q.k === "ditch"); if (!D.length) continue; n++;
    for (const c of L) if (c.k !== "ditch") for (const d of D) assert.ok(Math.abs(c.x - d.x) > 0.8 || Math.abs(c.y - d.y) > 0.7, `${c.k} ${c.x} ${c.y}`); }
  assert.ok(n);
});
test("a grating's model looks to its kerb, a tilted road tilts it", () => {
  for (const s of [1, -1]) { const q = { k: "inlet", x: 0, y: s * 4.76, h: 0, s }; q.at = corners(q, (x) => 0.1 * x); const { n, m } = modelAt(q); assert.equal(n, "mh_inlet"); assert.ok(-m[10] * s > 0.99); assert.ok(m[5] > 0.99 && Math.abs(m[4] + 0.0995) < 1e-3); }
});
test("a gully's mouth stands where the kerb is drawn, and nowhere without one", () => {
  for (const s of [1, -1]) { const top = (x, y) => 0.14 * Math.min(1, Math.max(0, (s * y - 5) / 0.25)), q = { k: "inlet", x: 0, y: s * 4.76, h: 0, s }; q.at = corners(q, top); const g = mouthAt(modelAt(q), top); assert.equal(g.n, "mh_mouth"); assert.ok(Math.abs(-g.m[14] * s - 5) < 0.025, `${g.m[14]}`); assert.equal(mouthAt(modelAt(q), () => 0), null); }
});
