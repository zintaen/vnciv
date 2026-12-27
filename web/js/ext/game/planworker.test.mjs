// The street outlines' workers: the batches are shared out among them, each answer goes to its asker, and one that fails leaves the work to the page.
import assert from "node:assert/strict";
import { setPlanWorker, shapesJob } from "./planworker.js";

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
