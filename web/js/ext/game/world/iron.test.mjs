import test from "node:test";
import assert from "node:assert/strict";
import { corners, ironSpots } from "./iron.js";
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
