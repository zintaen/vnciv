// node web/js/ext/game/social/weight.test.mjs
import assert from "node:assert/strict";
import { beastKg, downMs, kgOf, stepOf } from "./weight.js";
import { applyDamage, createVitals, stepVitals } from "./combat.js";
assert.deepEqual([1.7, 1.2].map((h) => Math.round(kgOf(h))), [64, 23]);
assert.deepEqual([0.1, 0.35, 1, 3, 5].map((v) => stepOf(v, 1.7)), [0, 1, 2, 3, 4]); assert.deepEqual([0.35, 1.3].map((v) => stepOf(v, 1.2)), [2, 3], "a child falls a little sooner"); assert.equal(stepOf(1.2, 1.7), 2); assert.equal(stepOf(1.2, 1.7, true), 3);
const v = createVitals({ maxHp: 100 }); applyDamage(v, { dmg: 20, dv: 8 }, 0); assert.equal(v.state, "knockdown"); assert.equal(v.stateMs, downMs(4, 8)); let t = 0; while (v.state !== "ok") { stepVitals(v, 0.05); t += 0.05; } assert.ok(t > 5 && t < 8 && v.limpMs > 9000, `up after ${t.toFixed(1)} s, limping`);
const w = createVitals({ maxHp: 100 }); applyDamage(w, { dmg: 0, dv: 1 }, 0); assert.equal(w.state, "stagger"); assert.ok(!w.limpMs); assert.ok(beastKg("animal_buffalo") === 450 && beastKg("dog_yellow") === 15);
console.log("weight ok");
