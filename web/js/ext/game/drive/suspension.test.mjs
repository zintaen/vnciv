import assert from "node:assert/strict";
import test from "node:test";
import { createVehicle, stepLivingVehicle, stepSuspension } from "./vehicle.js";

test("vehicle suspension squats under acceleration, dives under braking, and settles via damper", () => {
  const car = createVehicle("sedan", 0, 0, 0);
  // Hard throttle acceleration up to cruising speed
  for (let i = 0; i < 60; i++) stepLivingVehicle(car, { throttle: 1, brake: 0, steer: 0 }, 1 / 60, {});
  assert.ok(car.suspPitch > 0, `expected squat > 0 on throttle, got ${car.suspPitch}`);
  assert.ok(Math.abs(car.suspPitch) <= 0.14);
  assert.equal(car.braking, false);

  // Hard braking -> dive nose down + braking flag
  for (let i = 0; i < 14; i++) stepLivingVehicle(car, { throttle: 0, brake: 1, steer: 0 }, 1 / 60, {});
  assert.ok(car.suspPitch < 0, `expected dive < 0 on brake, got ${car.suspPitch}`);
  assert.equal(car.braking, true);

  // Coasting/stationary -> critically damped settle back toward 0
  const peak = Math.abs(car.suspPitch);
  car.v = 0;
  car._prevV = 0;
  for (let i = 0; i < 120; i++) stepSuspension(car, 1 / 60, 0, car.h, {});
  assert.ok(Math.abs(car.suspPitch) < peak * 0.25 && Math.abs(car.suspPitch) < 0.01);
});

test("vehicle cornering induces bounded outward roll on cars and zero roll fight on bikes", () => {
  const car = createVehicle("suv", 0, 0, 0);
  car.v = 14;
  car.steer = -0.35; // left steer
  for (let i = 0; i < 12; i++) {
    const prevH = car.h;
    car.h += 0.8 * (1 / 60);
    stepSuspension(car, 1 / 60, car.v, prevH, { steer: -1 });
  }
  assert.ok(Math.abs(car.suspRoll) > 0.01 && Math.abs(car.suspRoll) <= 0.16);
  assert.equal(car.turnSignal, 1);

  const bike = createVehicle("scooter", 0, 0, 0);
  bike.v = 14;
  stepSuspension(bike, 1 / 60, bike.v, -0.05, { steer: -1 });
  assert.equal(bike.suspRoll, 0);
});
