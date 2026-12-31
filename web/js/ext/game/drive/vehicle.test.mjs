import assert from "node:assert/strict";
import test from "node:test";
import { createVehicle, stepLivingVehicle, attachLivingState } from "./vehicle.js";
import { VEHICLE_SPECS, resolveVehicleModel } from "./specs.js";

test("head-on collisions conserve momentum by mass ratio (bus vs sedan vs bicycle)", () => {
  // 12t bus hitting stationary 1.32t sedan loses only ~10-15% of closing delta-v
  const bus = createVehicle("bus", 0, 0, 0);
  bus.v = 12;
  stepLivingVehicle(bus, { throttle: 0 }, 0.05, {
    others: [{ id: "car", kind: "sedan", x: 3.5, y: 0, r: 2.2, mass: VEHICLE_SPECS.sedan.mass }],
  });
  assert.ok(bus.v > 9.5 && bus.v < 12, `12t bus keeps momentum hitting sedan (v=${bus.v.toFixed(2)})`);

  // 1.32t sedan hitting stationary 12t bus loses most of its forward speed and rebounds
  const sedan = createVehicle("sedan", 0, 0, 0);
  sedan.v = 12;
  stepLivingVehicle(sedan, { throttle: 0 }, 0.05, {
    others: [{ id: "bus", kind: "bus", x: 3.5, y: 0, r: 4.5, mass: VEHICLE_SPECS.bus.mass }],
  });
  assert.ok(sedan.v < 0, `sedan rebounds off 12t bus (v=${sedan.v.toFixed(2)})`);
});

test("oblique vehicle impact deflects velocity vector, induces yaw kick, and jolts suspension", () => {
  const car = createVehicle("sedan", 0, 0, Math.PI / 4); // moving at 45 deg
  car.v = 14;
  const ev = stepLivingVehicle(car, { throttle: 0 }, 0.05, {
    now: 1000,
    others: [{ id: "parked_1", kind: "suv", x: 2.2, y: 0.2, r: 2.3, mass: VEHICLE_SPECS.suv.mass }],
  });
  assert.ok(ev.some((e) => e.type === "bump" && e.with === "parked_1"));
  assert.ok(Math.abs(car.vy) > 3, `oblique hit preserves tangential deflection (vy=${car.vy.toFixed(2)})`);
  assert.ok(Math.abs(car.yawRate) > 0.05, `oblique impact induces yaw kick (${car.yawRate.toFixed(3)})`);
  assert.ok(Math.abs(car.suspPitchV) > 0.05 || Math.abs(car.suspRollV) > 0.05, "crash induces suspension jolt");
});

test("oblique wall impact in stepLivingVehicle slides along wall rather than dead-reversing", () => {
  const car = createVehicle("sedan", 0, 0, Math.PI / 3);
  car.v = 12;
  const ev = stepLivingVehicle(car, { throttle: 0 }, 0.05, { hit: (x) => x > 0.1 });
  assert.ok(ev.some((e) => e.type === "bump" && e.with === "building"));
  assert.ok(car.vx < 0 && car.vy > 6, `deflected along Y wall (vx=${car.vx.toFixed(2)}, vy=${car.vy.toFixed(2)})`);
  assert.ok(car.y > 0.3, "moves forward along unobstructed wall tangent");
});

test("stepLivingVehicle enforces modelSpec performance caps and keeps plate/model metadata intact", () => {
  const vf = attachLivingState(createVehicle("scooter", 0, 0, 0));
  vf.modelSpec = resolveVehicleModel({ kind: "scooter", variant: "escooter", seed: 1 });
  vf.dyn.modelSpec = vf.modelSpec;
  vf.plate = "29B1-583.42";
  for (let i = 0; i < 160; i++) stepLivingVehicle(vf, { throttle: 1 }, 0.05, { now: i * 50 });
  assert.equal(vf.plate, "29B1-583.42");
  assert.ok(vf.v <= vf.modelSpec.vmax + 0.05, `escooter caps at trim speed (${vf.v.toFixed(2)} <= ${vf.modelSpec.vmax})`);
});

test("nothing jumps over a wall 5 cm thick, whatever the speed and the frame (core/rules/solid.js)", () => {
  for (const kind of ["bicycle", "scooter", "sedan", "bus"]) for (const v of [10, 25, 45]) for (const dt of [1 / 60, 1 / 30, 0.1]) {
    const st = createVehicle(kind, 0, 0, 0); let far = 0; Object.assign(st, { v, vx: v, vy: 0 });
    for (let t = 0; t < 2; t += dt) { stepLivingVehicle(st, { throttle: 1 }, dt, { hit: (x, y, r) => x + r > 10 && x - r < 10.05, others: [] }); far = Math.max(far, st.x); }
    assert.ok(far < 10, `${kind} at ${v} m/s, ${dt.toFixed(3)} s a frame, went through a thin wall (${far.toFixed(1)})`);
  }
});
