// The street outlines' workers: the batches are shared out among them, each answer goes to its asker, and one that fails leaves the work to the page.
import assert from "node:assert/strict";
import { planShapes, shapesJob } from "./planworker.js";
import { setPlanWorker } from "./detail/spawn.js";

const crew = []; setPlanWorker(() => { const w = { got: [], postMessage(m) { this.got.push(m.plan.id); } }; crew.push(w); return w; });
const jobs = Array.from({ length: 8 }, () => shapesJob([], []));
assert.ok(crew.length >= 1 && crew.length <= 4, `${crew.length} workers`);
assert.equal(new Set(crew.flatMap((w) => w.got)).size, 8, "each batch once");
assert.ok(Math.max(...crew.map((w) => w.got.length)) < 8 || crew.length === 1, "shared out");
assert.ok(jobs.every((j) => !j.done()));
for (const w of [...crew].reverse()) for (const id of w.got.splice(0)) if (id !== 8) w.onmessage({ data: { id, out: id } }); // (in any order)
jobs.slice(0, 7).forEach((j, k) => { assert.ok(j.done()); assert.equal(j.take(), k + 1); });
assert.ok(!jobs[7].done()); const warn = console.warn; console.warn = () => {}; crew[0].onerror({ message: "test" }); console.warn = warn;
assert.ok(jobs[7].done()); assert.ok("road" in jobs[7].take(), "worked out by the page");
assert.ok(shapesJob([], []).done(), "no worker any more: the page does it");
console.log(`street outlines: ${crew.length} workers share 8 batches`);

// a country road's earth verge, 0.8 m wide, is whole round a bend (read every metre it came out as a row of teeth)
import { readPlan, streetPlan } from "../../core/streetplan.js";
import { planMesh } from "./geom.js";
const run = (g) => { for (;;) { const q = g.next(); if (q.done) return q.value; } }, bend = Object.assign([0], { w: 9, soft: true }), R = 14; for (let x = -60; x < 0; x += 10) bend.push(x, -R); for (let a = -90; a <= 90; a += 20) bend.push(R * Math.cos((a * Math.PI) / 180), R * Math.sin((a * Math.PI) / 180)); for (let x = -10; x >= -60; x -= 10) bend.push(x, R);
const plan = run(streetPlan([bend], { walk: () => 1.6, soft: () => true, bend: 30 })); plan.ground = () => 0; const V = run(planMesh(plan, { road: () => "#000000", walk: "#000000", kerb: "#000000", sides: { lift: 0, d: 0.5, c: "#000000" }, verge: { lift: 0.12, d: 0.5, c: "#000000" } })).verge;
const covers = (x, y) => { const P = V.position, I = V.index; for (let t = 0; t < I.length; t += 3) { const s = [0, 1, 2].map((k) => { const a = I[t + k] * 3, b = I[t + ((k + 1) % 3)] * 3; return (P[b] - P[a]) * (y + P[a + 2]) + (P[b + 2] - P[a + 2]) * (x - P[a]); }), area = Math.abs((P[I[t + 1] * 3] - P[I[t] * 3]) * (P[I[t + 2] * 3 + 2] - P[I[t] * 3 + 2]) - (P[I[t + 1] * 3 + 2] - P[I[t] * 3 + 2]) * (P[I[t + 2] * 3] - P[I[t] * 3])); if (area > 1e-9 && (s.every((v) => v >= -1e-9) || s.every((v) => v <= 1e-9))) return true; } return false; };
let holes = 0, asked = 0; for (let a = -80; a <= 80; a += 1) for (const r of [R + 4.5 + 0.35, R - 4.5 - 0.5]) { const x = r * Math.cos((a * Math.PI) / 180), y = r * Math.sin((a * Math.PI) / 180); if (!plan.shared(x, y)) continue; asked++; if (!covers(x, y)) holes++; }
assert.ok(asked > 100, `${asked} points in the plan's squares`); assert.ok(holes <= asked * 0.02, `${holes} holes at ${asked} places of the verge`); console.log(`verge round a bend: ${holes} holes at ${asked} places`);
{ // a lane of another surface ends on the edge of the road it joins: no colour between the two, the road's own on all of its carriageway
  const rows = [Object.assign([2, -40, 0, 0, 0, 40, 0], { w: 11 }), Object.assign([6, 0, 0, 25, 30], { w: 5 })], p2 = run(streetPlan(rows, { walk: () => 1.6, soft: () => true, bend: 30 })); p2.ground = () => 0;
  const R = run(planMesh(p2, { road: (r) => (r[0] === 2 ? "#ffffff" : "#000000"), walk: "#000000", kerb: "#000000", sides: { lift: 0, d: 0.5, c: "#000000" }, verge: { lift: 0.12, d: 0.5, c: "#000000" } })).road; let area = 0, lane = 0;
  for (let i = 0; i < R.index.length; i += 3) { const [a, b, c] = R.index.subarray(i, i + 3), C = [a, b, c].map((v) => R.color[3 * v]), P = [a, b, c].map((v) => [R.position[3 * v], -R.position[3 * v + 2]]), y = (P[0][1] + P[1][1] + P[2][1]) / 3, s = ((P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[2][0] - P[0][0]) * (P[1][1] - P[0][1])) / 2;
    assert.ok(s > -1e-6); assert.ok(C[0] === C[1] && C[1] === C[2]); if (s > 1e-4) assert.equal(C[0] > 0.5, Math.abs(y) < 5.5 || C[0] > 0.5, `${P}`); if (C[0] > 0.5) assert.ok(y < 5.53, `${y}`); area += s; if (C[0] < 0.5) lane += s; }
  assert.ok(area > 100 && lane > 5, `${area} ${lane}`);
}
{ // a roundabout mapped in pieces of 3 m is its own round kerb: its island keeps its size, no corner is cut at every point of the ring
  const run = (g) => { for (;;) { const q = g.next(); if (q.done) return q.value; } }, ring = []; for (let k = 0; k <= 22; k++) ring.push(11 * Math.cos((k / 11) * Math.PI), 11 * Math.sin((k / 11) * Math.PI));
  const P = run(streetPlan([Object.assign([2, ...ring], { w: 6 }), Object.assign([3, 11, 0, 60, 0], { w: 6 })], { walk: () => 4 })), o = [0, 0, 0, 0, 0, 0]; let off = 0;
  for (let a = 0; a < 6.28; a += 0.02) for (let r = 7.7; r > 6; r -= 0.02) { const x = r * Math.cos(a), y = r * Math.sin(a), t = P.shared(x, y); if (t && readPlan(t, x, y, o)[0] < 0) off = Math.max(off, 8 - r); }
  console.log(`a roundabout's island: ${off.toFixed(2)} m less than its size`); assert(off < 0.4, `${off}`);
}
{ // a round corner is the same whether its street is told in one piece or in one every half metre, and its kerb runs along it without a saw
  const run = (g) => { for (;;) { const q = g.next(); if (q.done) return q.value; } }, cut = (a, b) => { const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2), out = []; for (let i = 0; i <= n; i++) out.push(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n); return out; };
  const N = [3.3, 4.1], ends = [[-60, 11], [50, 30], [9, -58]], wide = [8, 12, 7], plan = (split) => run(streetPlan(ends.map((e, k) => Object.assign([2, ...(split ? cut(N, e) : [...N, ...e])], { w: wide[k] })), { walk: () => 6 }));
  const A = plan(false), B = plan(true), o = [0, 0, 0, 0, 0, 0]; let worst = 0, n = 0;
  for (let x = -25; x < 30; x += 0.37) for (let y = -25; y < 30; y += 0.41) { const a = A.shared(x, y), b = B.shared(x, y); if (!a || !b) continue; const c = readPlan(a, x, y, o)[0]; if (Math.abs(c) > 0.5) continue; n++; worst = Math.max(worst, Math.abs(c - readPlan(b, x, y, o)[0])); }
  assert(n > 300 && worst < 0.03, `the corner told in pieces lies ${worst.toFixed(3)} m off (${n} places)`);
  let saw = 0; for (const t of B.tiles.values()) if (t.shared) { const K = planShapes([{ t, parts: [[0, 0, 16]], z: new Float32Array(4) }], [2, 2, 2]).kerb; for (let i = 0; i < (K?.l.length || 0); i++) { const c = readPlan(t, K.p[2 * i], K.p[2 * i + 1], o); if (o[1] < -0.3) saw = Math.max(saw, Math.min(Math.abs(c[0]), Math.abs(c[0] - 0.25))); } }
  assert(saw < 0.06, `a kerb's edge lies ${saw.toFixed(3)} m beside its line`); console.log(`corner in pieces: ${worst.toFixed(3)} m, kerb's edge: ${saw.toFixed(3)} m`);
}
