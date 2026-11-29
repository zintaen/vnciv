// node web/js/app/perf.test.mjs (tests/test_ops.py runs it): the client's buckets are exactly the Worker's lists
// (worker/perf.js FIELDS), and readings land in the right bucket.
import assert from "node:assert/strict";
globalThis.location = { hostname: "atlasvn.online", search: "", pathname: "/" };
const { buckets } = await import("./perf.js");
const { FIELDS, check } = await import("../../../worker/perf.js");

const b = (o) => buckets({ mem: 4, cpu: 8, vp: "phone", page: "atlas", fps: 60, longTasks: 0, heapMB: 120, firstMs: null, ...o });
assert.deepEqual(Object.keys(b({})).sort(), Object.keys(FIELDS).sort());
assert.deepEqual(b({}), { mem: "4", cpu: "le8", vp: "phone", page: "atlas", fps: "ge50", lt: "0", heap: "100-250", rp: "-" });
const cases = { mem: [[0.5, "le2"], [2, "le2"], [4, "4"], [8, "ge8"], [undefined, "?"]], cpu: [[2, "le2"], [4, "le4"], [6, "le8"], [12, "gt8"], [undefined, "?"]],
  fps: [[9, "lt15"], [15, "15-30"], [29.9, "15-30"], [45, "30-50"], [50, "ge50"]], longTasks: [[null, "?"], [5, "1-5"], [6, "6-20"], [21, "gt20"]],
  heapMB: [[0, "?"], [99, "lt100"], [346, "250-500"], [600, "ge500"]], firstMs: [[2999, "lt3"], [3000, "3-6"], [7000, "6-12"], [20000, "ge12"]] };
const out = { mem: "mem", cpu: "cpu", fps: "fps", longTasks: "lt", heapMB: "heap", firstMs: "rp" };
for (const [k, list] of Object.entries(cases)) for (const [v, want] of list) {
  const got = b({ [k]: v });
  assert.equal(got[out[k]], want, `${k}=${v}`);
  assert.ok(check(got), `the Worker accepts ${JSON.stringify(got)}`);
}
for (const vp of FIELDS.vp) for (const page of FIELDS.page) assert.ok(check(b({ vp, page })));
console.log("perf ok");
