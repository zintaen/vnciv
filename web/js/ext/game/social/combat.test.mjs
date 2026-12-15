import assert from "node:assert/strict";
import test from "node:test";
import {
  GETUP_MS, createVitals, applyDamage, stepVitals, createRagdollBody, stepRagdollSlide,
} from "./combat.js";

test("GETUP_MS is ~1150ms and knockdown holds while ragdoll slides plus >= 900ms dizzy rest", () => {
  assert.equal(GETUP_MS, 1150);
  const v = createVitals({ maxHp: 100 });
  applyDamage(v, { dmg: 20, knockback: 6.5, forceKnockdown: true }, 1000);
  assert.equal(v.state, "knockdown");

  // While ragdoll is active for 2.0s, knockdown NEVER prematurely jumps to getup
  for (let i = 0; i < 40; i++) stepVitals(v, 0.05, { ragdollActive: true });
  assert.equal(v.state, "knockdown", "knockdown holds during active ragdoll slide");

  // After ragdoll finishes, actor rests dizzy on ground for >= 900ms before getup starts
  for (let i = 0; i < 16; i++) stepVitals(v, 0.05, { ragdollActive: false }); // 800ms < 900ms
  assert.equal(v.state, "knockdown", "dizzy ground rest holds >= 900ms after slide settles");

  // Crossing >= 950ms enters multi-stage getup (~1150ms)
  for (let i = 0; i < 4; i++) stepVitals(v, 0.05, { ragdollActive: false }); // +200ms -> 1000ms
  assert.equal(v.state, "getup");
  assert.ok(v.stateMs > 900 && v.stateMs <= GETUP_MS);

  // Getup completes smoothly to ok after ~1150ms
  for (let i = 0; i < 24; i++) stepVitals(v, 0.05, { ragdollActive: false });
  assert.equal(v.state, "ok");
});

test("stepRagdollSlide preserves spin momentum and settles smoothly onto supine/prone resting angle (0 or PI mod 2PI)", () => {
  const b = createRagdollBody({ x: 0, y: 0, z: 0.7, vx: 9, vy: 2, vz: 3.2, spinRate: 5.5 });
  const rolls = [];
  for (let i = 0; i < 120 && b.active; i++) {
    stepRagdollSlide(b, 0.04, (x) => x > 4.5);
    rolls.push(b.roll);
  }
  assert.equal(b.active, false, "ragdoll settles cleanly within 4.8s");
  assert.ok(b.x <= 4.55, "ragdoll respects wall boundary and slides along free Y");
  assert.ok(b.y > 0.3, "wall slide preserves tangential Y motion");
  const modPi = Math.abs((b.roll % Math.PI + Math.PI) % Math.PI);
  const distToRest = Math.min(modPi, Math.abs(Math.PI - modPi));
  assert.ok(distToRest < 0.08, `ragdoll settles onto supine/prone rest (roll=${b.roll.toFixed(3)})`);
  const lastStepDelta = Math.abs(rolls.at(-1) - rolls.at(-2));
  assert.ok(lastStepDelta < 0.05, `no sudden 1-frame roll snap at stop (delta=${lastStepDelta.toFixed(4)})`);
});
