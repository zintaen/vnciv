import assert from "node:assert/strict";
import test from "node:test";
import {
  VEHICLE_SPECS, VN_VEHICLE_MODELS, VN_COMPANY_LIVERIES, createDriveState, stepDriveDynamics, resolveWallImpact, resolveVehicleModel,
} from "./specs.js";

test("longitudinal momentum & low rolling drag scale realistically by mass", () => {
  const sedan = createDriveState("sedan", { x: 0, y: 0, h: 0 });
  const bus = createDriveState("bus", { x: 0, y: 0, h: 0 });
  const scooter = createDriveState("scooter", { x: 0, y: 0, h: 0 });
  sedan.v = 15;
  bus.v = 15;
  scooter.v = 15;

  // Coast off throttle for 3 seconds (90 steps at 30 Hz)
  for (let i = 0; i < 90; i++) {
    stepDriveDynamics(sedan, { throttle: 0 }, 1 / 30);
    stepDriveDynamics(bus, { throttle: 0 }, 1 / 30);
    stepDriveDynamics(scooter, { throttle: 0 }, 1 / 30);
  }
  // Genuine rolling inertia: sedan & bus retain most of their speed instead of screeching to a halt
  assert.ok(sedan.v > 12.5, `sedan coasts smoothly (${sedan.v.toFixed(2)} m/s)`);
  assert.ok(bus.v > 13.2, `12t bus retains more momentum than lighter vehicles (${bus.v.toFixed(2)} m/s)`);
  assert.ok(bus.v > scooter.v, `12t bus (${bus.v.toFixed(2)}) out-coasts 115kg scooter (${scooter.v.toFixed(2)})`);
  assert.ok(Math.abs(sedan.vx - sedan.v) < 1e-6 && Math.abs(sedan.vy) < 1e-6);
});

test("mass-dependent yaw inertia and lateral drift / recovery during turns", () => {
  const bike = createDriveState("bicycle", { x: 0, y: 0, h: 0 });
  const bus = createDriveState("bus", { x: 0, y: 0, h: 0 });
  bike.v = 10;
  bus.v = 10;

  for (let i = 0; i < 6; i++) {
    stepDriveDynamics(bike, { throttle: 1, steer: 1 }, 1 / 30);
    stepDriveDynamics(bus, { throttle: 1, steer: 1 }, 1 / 30);
  }
  // Light bicycle changes heading faster than heavy 12t bus
  assert.ok(Math.abs(bike.h) > Math.abs(bus.h) * 2, `bicycle yaw ${bike.h.toFixed(3)} > bus yaw ${bus.h.toFixed(3)}`);

  // Handbrake drift at speed induces transient velocity-vector slip angle (mh lags nose h)
  const car = createDriveState("sedan", { x: 0, y: 0, h: 0 });
  car.v = 22;
  for (let i = 0; i < 12; i++) stepDriveDynamics(car, { throttle: 0, steer: 1, handbrake: true }, 1 / 30);
  const slip = Math.abs(Math.atan2(Math.sin(car.h - car.mh), Math.cos(car.h - car.mh)));
  assert.ok(slip > 0.03, `handbrake cornering produces measurable slip angle (${slip.toFixed(3)} rad)`);
  assert.ok(Math.hypot(car.vx, car.vy) > 5, "car preserves forward-tangent momentum during drift");
});

test("resolveWallImpact deflects oblique hits along wall tangent instead of naive full reverse", () => {
  const car = createDriveState("sedan", { x: 0, y: 0, h: Math.PI / 3 });
  car.v = 12; // moving northeast (vx=6, vy=10.39)
  const wallHit = (x) => x > 0.15; // vertical wall along x = 0.15
  const impact = resolveWallImpact(car, wallHit, 1.3, 0.05, { restitution: 0.25, scrub: 0.18 });
  assert.ok(impact && impact.normalSpeed > 4);
  assert.ok(car.vx < 0, `normal component rebounds off wall (vx=${car.vx.toFixed(2)})`);
  assert.ok(car.vy > 6, `tangential velocity slides along wall instead of stopping (vy=${car.vy.toFixed(2)})`);
  assert.ok(car.y > 0.3, `car advances along free Y wall tangent (y=${car.y.toFixed(2)})`);
  assert.ok(VEHICLE_SPECS.bus.mass > VEHICLE_SPECS.suv.mass && VEHICLE_SPECS.suv.mass > VEHICLE_SPECS.sedan.mass);
});

test("real-world VN specs, vehicle model trims, and company liveries calibrate speed/weight cleanly", () => {
  assert.equal(VEHICLE_SPECS.underbone.mass, 100);
  assert.ok(VEHICLE_SPECS.underbone.vmax * 3.6 >= 108 && VEHICLE_SPECS.underbone.vmax * 3.6 <= 112);
  assert.ok(VEHICLE_SPECS.sedan.vmax * 3.6 >= 172 && VEHICLE_SPECS.sedan.vmax * 3.6 <= 178);
  assert.equal(VEHICLE_SPECS.suv.mass, 2100);
  assert.ok(VEHICLE_SPECS.suv.vmax * 3.6 >= 182 && VEHICLE_SPECS.suv.vmax * 3.6 <= 188);
  assert.ok(VEHICLE_SPECS.bus.vmax * 3.6 >= 88 && VEHICLE_SPECS.bus.vmax * 3.6 <= 92);
  assert.equal(VEHICLE_SPECS.bicycle.curbKg, 15);

  assert.ok(VN_VEHICLE_MODELS.underbone.some((m) => m.displayName.includes("Wave Alpha")));
  assert.ok(VN_VEHICLE_MODELS.scooter.some((m) => m.displayName.includes("Vision")));
  assert.ok(VN_VEHICLE_MODELS.scooter.some((m) => m.displayName.includes("SH 160i")));
  assert.ok(VN_VEHICLE_MODELS.scooter.some((m) => m.displayName.includes("Klara")));
  assert.ok(VN_VEHICLE_MODELS.bus.some((m) => m.brand === "Thaco"));
  assert.ok(VN_VEHICLE_MODELS.bus.some((m) => m.brand === "Samco"));

  const xanhSm = resolveVehicleModel({ kind: "sedan", variant: "taxi", paint: VN_COMPANY_LIVERIES.ev_cyan.paint, seed: 3 });
  assert.equal(xanhSm.hudLabel, "VINFAST VF E34 · XANH SM");
  const maiLinh = resolveVehicleModel({ kind: "sedan", variant: "taxi", paint: VN_COMPANY_LIVERIES.emerald_taxi.paint, seed: 3 });
  assert.equal(maiLinh.hudLabel, "TOYOTA VIOS · MAI LINH");
  const vinasun = resolveVehicleModel({ kind: "sedan", variant: "taxi", paint: VN_COMPANY_LIVERIES.classic_taxi.paint, seed: 3 });
  assert.equal(vinasun.hudLabel, "TOYOTA VIOS · VINASUN");
  const klara = resolveVehicleModel({ kind: "scooter", variant: "escooter", seed: 1 });
  assert.equal(klara.displayName, "VinFast Klara S");

  const stKlara = createDriveState("scooter", { modelSpec: klara });
  for (let i = 0; i < 200; i++) stepDriveDynamics(stKlara, { throttle: 1 }, 0.05);
  assert.ok(stKlara.v <= klara.vmax + 0.05 && stKlara.v > klara.vmax * 0.9, `Klara respects trim vmax ${stKlara.v.toFixed(2)}`);
});
