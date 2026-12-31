import assert from "node:assert/strict";
import test from "node:test";
import {
  GETUP_MS, createVitals, applyDamage, stepVitals, reviveAtHospital, createRagdollBody, stepRagdollSlide, peace,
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

test("vitals.hatOff initializes hatOffMs, clears cleanly after getup -> ok, on timer expiry, and on reviveAtHospital", () => {
  const v = createVitals({ maxHp: 100 });
  applyDamage(v, { dmg: 18, knockback: 6.4, forceKnockdown: true }, 1000);
  assert.equal(v.hatOff, true);
  assert.ok(v.hatOffMs >= 2800);

  // Advance knockdown -> getup -> ok; hat recovers cleanly as actor finishes standing
  for (let i = 0; i < 60 && v.state !== "ok"; i++) stepVitals(v, 0.05, { ragdollActive: false });
  assert.equal(v.state, "ok");
  assert.equal(v.hatOff, false);
  assert.equal(v.hatOffMs, 0);

  // Standalone hat knock-off during stagger recovers when hatOffMs timer expires in ok
  applyDamage(v, { dmg: 6, knockback: 2.2, hatOff: true }, 2000);
  assert.equal(v.state, "stagger");
  assert.equal(v.hatOff, true);
  for (let i = 0; i < 65; i++) stepVitals(v, 0.05);
  assert.equal(v.state, "ok");
  assert.equal(v.hatOff, false);

  // KO -> hospital revive immediately restores hat & clears hatOffMs
  applyDamage(v, { dmg: 200, knockback: 7.0, hatOff: true }, 5000);
  assert.equal(v.state, "ko");
  assert.equal(v.hatOff, true);
  reviveAtHospital(v, { x: 10, y: 20 }, 6000);
  assert.equal(v.state, "ok");
  assert.equal(v.hatOff, false);
  assert.equal(v.hatOffMs, 0);
});

test("while the superhero is about nobody loses health: a blast, a fall, a blow; they go down all the same", () => {
  peace.on = true;
  for (const hit of [{ dmg: 200, fromBlast: true, forceKnockdown: true }, { dmg: 70, fromFall: true, forceKnockdown: true }, { dmg: 85, dv: 8 }]) {
    const v = createVitals(); applyDamage(v, hit, 0); assert.deepEqual([v.hp, v.state], [100, "knockdown"]);
  }
  peace.on = false;
  for (const [hit, left] of [[{ dmg: 40, fromBlast: true }, 60], [{ dmg: 14, fromFall: true }, 86], [{ dmg: 20, dv: 8 }, 80]]) { // (without him all of it hurts as before)
    const v = createVitals(); applyDamage(v, hit, 0); assert.equal(v.hp, left);
  }
});

test("their own time on the ground begins when the body has stopped, but nobody rises before it is still", () => {
  const down = () => { const v = createVitals(); applyDamage(v, { dmg: 5, knockdown: true }, 0); v.state = "knockdown"; v.stateMs = v.restMs = 1000; return v; }, run = (v, n, o) => { for (let i = 0; i < n; i++) stepVitals(v, 0.05, o); };
  const slides = down(); run(slides, 60, { ragdollActive: true }); assert.equal(slides.stateMs, 1000);
  const sinks = down(); run(sinks, 60, { ragdollActive: true, stopped: true }); assert.equal(sinks.state, "knockdown"); assert.equal(sinks.stateMs, 0);
  run(sinks, 1, { ragdollActive: false }); assert.equal(sinks.state, "getup");
});
