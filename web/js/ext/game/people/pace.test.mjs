// node pace.test.mjs: people move by their age, and no two on one clock (owner, 30 Dec 2026).
import assert from "node:assert/strict";
import { ageOf, own, paceFor, PACE, restMs, riseMs } from "./pace.js";

for (const [n, g] of [[{ char: "child" }, "child"], [{ char: "school_boy", age: 16 }, "child"], [{ char: "elder_f" }, "old"], [{ char: "univ_student" }, "young"], [{ char: "man" }, "adult"], [{ char: "man", age: 24 }, "young"], [{ char: "man", profile: { age: 71 } }, "old"], [{}, "adult"], [null, "adult"]]) assert.equal(ageOf(n), g, JSON.stringify(n));
assert.ok(PACE.old.walk < PACE.child.walk && PACE.child.walk < PACE.adult.walk); assert.equal(paceFor({ char: "elder" }), PACE.old);
const mean = (f, char, hard) => { let s = 0; for (let i = 0; i < 200; i++) s += f({ id: `t_${i}`, char }, hard); return s / 200; };
for (const h of [0.3, 0.6, 1]) assert.ok(mean(riseMs, "child", h) < mean(riseMs, "univ_student", h) && mean(riseMs, "univ_student", h) < mean(riseMs, "man", h) && mean(riseMs, "man", h) < mean(riseMs, "elder", h) && mean(restMs, "man", h) < mean(restMs, "elder", h));
for (const [h, lo, hi] of [[0.3, 400, 1700], [0.6, 700, 2800], [1, 1500, 4600]]) for (let i = 0; i < 200; i++) { const r = restMs({ id: `n${i}`, char: "man" }, h, i % 3); assert.ok(r >= lo && r <= hi, `${h}: ${r} ms`); }
let near = 0; for (let i = 0; i < 400; i += 2) if (Math.abs(restMs({ id: `ai_${i}` }, 0.6) - restMs({ id: `ai_${i + 1}` }, 0.6)) < 100) near++; assert.ok(near < 40, `${near} of 200 pairs begin within a tenth of a second`); // (two of one crash)
assert.equal(own("a", 1), own("a", 1)); console.log("pace: ok");
