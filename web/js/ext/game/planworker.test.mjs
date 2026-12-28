// The street outlines' workers: the batches are shared out among them, each answer goes to its asker, and one that fails leaves the work to the page.
import assert from "node:assert/strict";
import { shapesJob } from "./planworker.js";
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
import { streetPlan } from "../../core/streetplan.js";
import { planMesh } from "./geom.js";
const run = (g) => { for (;;) { const q = g.next(); if (q.done) return q.value; } }, bend = Object.assign([0], { w: 9, soft: true }), R = 14; for (let x = -60; x < 0; x += 10) bend.push(x, -R); for (let a = -90; a <= 90; a += 20) bend.push(R * Math.cos((a * Math.PI) / 180), R * Math.sin((a * Math.PI) / 180)); for (let x = -10; x >= -60; x -= 10) bend.push(x, R);
const plan = run(streetPlan([bend], { walk: () => 1.6, soft: () => true, bend: 30 })); plan.ground = () => 0; const V = run(planMesh(plan, { road: () => "#000000", walk: "#000000", kerb: "#000000", sides: { lift: 0, d: 0.5, c: "#000000" }, verge: { lift: 0.12, d: 0.5, c: "#000000" } })).verge;
const covers = (x, y) => { const P = V.position, I = V.index; for (let t = 0; t < I.length; t += 3) { const s = [0, 1, 2].map((k) => { const a = I[t + k] * 3, b = I[t + ((k + 1) % 3)] * 3; return (P[b] - P[a]) * (y + P[a + 2]) + (P[b + 2] - P[a + 2]) * (x - P[a]); }), area = Math.abs((P[I[t + 1] * 3] - P[I[t] * 3]) * (P[I[t + 2] * 3 + 2] - P[I[t] * 3 + 2]) - (P[I[t + 1] * 3 + 2] - P[I[t] * 3 + 2]) * (P[I[t + 2] * 3] - P[I[t] * 3])); if (area > 1e-9 && (s.every((v) => v >= -1e-9) || s.every((v) => v <= 1e-9))) return true; } return false; };
let holes = 0, asked = 0; for (let a = -80; a <= 80; a += 1) for (const r of [R + 4.5 + 0.35, R - 4.5 - 0.5]) { const x = r * Math.cos((a * Math.PI) / 180), y = r * Math.sin((a * Math.PI) / 180); if (!plan.shared(x, y)) continue; asked++; if (!covers(x, y)) holes++; }
assert.ok(asked > 100, `${asked} points in the plan's squares`); assert.ok(holes <= asked * 0.02, `${holes} holes at ${asked} places of the verge`); console.log(`verge round a bend: ${holes} holes at ${asked} places`);
