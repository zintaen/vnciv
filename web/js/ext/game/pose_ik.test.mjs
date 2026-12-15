import assert from "node:assert/strict";
import test from "node:test";
import { computeLookAtAngles, footSlopeOffset, solveTwoBoneLegIK } from "./pose.js";

test("footSlopeOffset is a strict zero-op on flat ground (< 1.5 cm height delta)", () => {
  const flat = footSlopeOffset(2.004, 1.996, 2.0, 1);
  assert.equal(flat.active, false);
  assert.equal(flat.hipDrop, 0);
  assert.equal(flat.ikL, null);
  assert.equal(flat.ikR, null);
});

test("solveTwoBoneLegIK and footSlopeOffset bend uphill knee on kerb/slope", () => {
  const straight = solveTwoBoneLegIK(0.84, 0.01, 0.42, 0.42);
  const bent = solveTwoBoneLegIK(0.84, 0.25, 0.42, 0.42);
  assert.ok(bent.kneeBend > straight.kneeBend + 0.5, `expected stronger knee bend on step, got ${bent.kneeBend} vs ${straight.kneeBend}`);
  assert.ok(Math.abs(bent.clampedDist - 0.59) < 1e-6);

  const kerb = footSlopeOffset(0.18, 0.0, 0.0, 1, 0.42, 0.42);
  assert.equal(kerb.active, true);
  assert.ok(kerb.ikL.kneeBend > kerb.ikR.kneeBend, "uphill foot L must bend knee more than downhill foot R");
});

test("computeLookAtAngles clamps yaw/pitch cleanly and ignores behind-the-back targets", () => {
  const frontRight = computeLookAtAngles(4, 1.2, 4, 0);
  assert.ok(frontRight.yaw > 0 && frontRight.yaw <= 0.62);
  assert.ok(frontRight.pitch < 0 && frontRight.pitch >= -0.32);

  const extreme = computeLookAtAngles(10, 10, 0.5, 0);
  assert.ok(Math.abs(extreme.yaw - 0.62) < 1e-6);
  assert.ok(Math.abs(extreme.pitch + 0.32) < 1e-6);

  const behind = computeLookAtAngles(0, 0, -5, 0);
  assert.deepEqual(behind, { yaw: 0, pitch: 0 });
});
