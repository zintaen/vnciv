import test from "node:test";
import assert from "node:assert/strict";
import {
  VEHICLE_SPECS, VEHICLE_KINDS, specOf, isHumanPowered, createDriveState, stepDriveDynamics,
} from "./specs.js";
import { createVehicle, stepLivingVehicle } from "./vehicle.js";
import {
  DMG_STAGE, FIRE_COUNTDOWN_S, BLAST_RADIUS_M, BLAST_SOOT_MS, createVehicleHealth,
  stageOf, speedScaleOf, applyVehicleDamage, resolveVehicleImpact, stepVehicleHealth, computeBlastEffects,
} from "./damage.js";

test("all 10 drivable Vietnamese vehicles exist with distinct mass and propulsion profiles", () => {
  const expected = ["bicycle", "xichlo", "underbone", "scooter", "bagac", "sedan", "suv", "ambulance", "bus", "xuong", "boat_motor"];
  assert.deepEqual([...VEHICLE_KINDS].sort(), expected.sort());
  assert.ok(specOf("bicycle").accel < specOf("scooter").accel, "bicycle accelerates slower than scooter");
  assert.ok(specOf("underbone").accel > specOf("bus").accel, "underbone accelerates faster than 12t bus");
  assert.equal(specOf("bus").mass, 12000);
  assert.equal(isHumanPowered("bicycle"), true);
  assert.equal(isHumanPowered("xichlo"), true);
  assert.equal(isHumanPowered("xuong"), true);
  assert.equal(isHumanPowered("sedan"), false);
});

test("bicycle authentic pedaling: cadence, standing sprint stamina drain, exhaustion, and downhill coasting", () => {
  const bike = createDriveState("bicycle", { stamina: 100 });
  const phase0 = bike.pedalPhase;

  // Regular seated pedaling advances pedalPhase & slowly drains stamina (4 seconds -> brisk cycling speed)
  for (let i = 0; i < 80; i++) {
    stepDriveDynamics(bike, { throttle: 1 }, 0.05);
  }
  assert.ok(bike.v > 5 && bike.v <= 9.6, `regular pedal speed ${bike.v}`);
  assert.ok(bike.pedalPhase !== phase0, "pedal phase advances when pedaling");
  assert.equal(bike.standPedal, false);
  assert.ok(bike.stamina < 100 && bike.stamina > 85);

  // Standing sprint (boost/Shift) drains stamina noticeably and boosts past normal pace
  for (let i = 0; i < 160; i++) {
    stepDriveDynamics(bike, { throttle: 1, boost: true }, 0.05);
  }
  assert.equal(bike.exhausted, true, "sustained sprinting exhausts rider");
  assert.ok(bike.v < 8.0, "exhaustion slows pedaling");

  // Downhill coasting: throttle = 0 still accelerates on negative slope without spinning pedals!
  bike.v = 3.0;
  const coastPhaseStart = bike.pedalPhase;
  stepDriveDynamics(bike, { throttle: 0, slope: -0.25 }, 0.05);
  assert.ok(bike.v > 3.0, "gravity accelerates downhill coast");
  assert.equal(bike.coasting, true);
  assert.equal(bike.pedalPhase, coastPhaseStart, "pedals stop spinning while coasting downhill");
});

test("xuong rhythmic paddling, underbone 4-gear shifting, and bagac inner-wheel lift in hard turns", () => {
  const boat = createDriveState("xuong");
  const r0 = boat.rowPhase;
  for (let i = 0; i < 20; i++) stepDriveDynamics(boat, { throttle: 1 }, 0.05);
  assert.ok(boat.rowPhase !== r0 && boat.wake > 0 && boat.v > 1.5);

  const wave = createDriveState("underbone");
  const gears = new Set();
  for (let i = 0; i < 140; i++) {
    stepDriveDynamics(wave, { throttle: 1, boost: true }, 0.05);
    gears.add(wave.gear);
  }
  assert.ok(gears.size >= 3, `underbone shifts across gears: ${[...gears]}`);

  const bagac = createDriveState("bagac");
  bagac.v = 14;
  let lifted = false;
  for (let i = 0; i < 30; i++) {
    const ev = stepDriveDynamics(bagac, { throttle: 1, steer: 1 }, 0.05);
    if (ev.some((e) => e.type === "wheel_lift")) lifted = true;
  }
  assert.ok(lifted && Math.abs(bagac.tipRoll) > 0.1, "bagac tilts & lifts inner wheel on fast turn");
});

test("mass-ratio impact, helmet 50% fall reduction, hard-brake ejection, and 4-stage burn-to-explosion", () => {
  // Bicycle hits Bus vs Bus hits Bicycle
  const bikeH = createVehicleHealth("bicycle");
  const busH = createVehicleHealth("bus");
  const bikeVsBus = resolveVehicleImpact({
    selfKind: "bicycle", selfHealth: bikeH, selfSpeed: 12, selfHeading: 0,
    otherMass: VEHICLE_SPECS.bus.mass, riderHelmet: false, riderSeated: true,
  });
  const busVsBike = resolveVehicleImpact({
    selfKind: "bus", selfHealth: busH, selfSpeed: 12, selfHeading: 0,
    otherMass: VEHICLE_SPECS.bicycle.mass, riderSeated: true,
  });
  assert.ok(bikeVsBus.massFactor > 0.98 && busVsBike.massFactor < 0.02);
  assert.ok(bikeVsBus.vehDmg > busVsBike.vehDmg * 20);
  assert.equal(bikeVsBus.bailOut?.ejected, true, "cyclist flies off hitting a bus at 12 m/s");
  assert.equal(busVsBike.bailOut, null, "bus driver does not fly out hitting a bicycle");

  // Hard braking inertial flip & helmet 50% mitigation
  const noHelmet = resolveVehicleImpact({
    selfKind: "underbone", selfHealth: createVehicleHealth("underbone"), selfSpeed: 16, selfHeading: 0,
    otherMass: Infinity, hardBrakeDecel: 18, riderHelmet: false, riderSeated: true,
  });
  const withHelmet = resolveVehicleImpact({
    selfKind: "underbone", selfHealth: createVehicleHealth("underbone"), selfSpeed: 16, selfHeading: 0,
    otherMass: Infinity, hardBrakeDecel: 18, riderHelmet: true, riderSeated: true,
  });
  assert.equal(noHelmet.bailOut?.cause, "hard_brake");
  assert.equal(withHelmet.bailOut?.riderDamage, Math.round(noHelmet.bailOut.riderDamage * 0.5));

  // 4-stage vehicle durability: OK -> WHITE_SMOKE -> BLACK_SMOKE -> FIRE (4s countdown) -> WRECK + Blast
  const sedanH = createVehicleHealth("sedan", 100);
  assert.equal(stageOf(sedanH), DMG_STAGE.OK);
  applyVehicleDamage(sedanH, 50, 1000, { frontHit: true, rng: () => 0.1 });
  assert.equal(stageOf(sedanH), DMG_STAGE.WHITE_SMOKE);
  assert.equal(speedScaleOf(sedanH), 0.8);

  applyVehicleDamage(sedanH, 25, 2000);
  assert.equal(stageOf(sedanH), DMG_STAGE.BLACK_SMOKE);
  assert.equal(speedScaleOf(sedanH), 0.55);

  const fireEv = applyVehicleDamage(sedanH, 18, 3000);
  assert.equal(stageOf(sedanH), DMG_STAGE.FIRE);
  assert.equal(sedanH.burnTimer, FIRE_COUNTDOWN_S);
  assert.ok(fireEv.some((e) => e.type === "fire_start"));

  const expEv = stepVehicleHealth(sedanH, FIRE_COUNTDOWN_S + 0.1, 7100);
  assert.equal(stageOf(sedanH), DMG_STAGE.WRECK);
  assert.equal(sedanH.exploded, true);
  assert.ok(expEv.some((e) => e.type === "explode" && e.radius === BLAST_RADIUS_M));

  const blast = computeBlastEffects({ x: 0, y: 0 }, [
    { id: "p1", x: 3, y: 0, mass: 75, helmet: false },
    { id: "p2", x: 25, y: 0, mass: 75, helmet: false },
  ]);
  assert.equal(blast.length, 1);
  assert.equal(blast[0].id, "p1");
  assert.equal(blast[0].sootMs, BLAST_SOOT_MS);

  const clearEv = stepVehicleHealth(sedanH, 0.1, 7100 + 46000);
  assert.ok(clearEv.some((e) => e.type === "wreck_clear"));
});

test("stepLivingVehicle distinguishes grazing side-brushes from head-on impacts", () => {
  const graze = createVehicle("bicycle", 0, 0, 0);
  graze.v = 10;
  const grazeEv = stepLivingVehicle(graze, { throttle: 1 }, 0.05, {
    now: 1000,
    others: [{ id: "side", kind: "sedan", x: 0, y: 1.1, r: 2.2, mass: 1450 }],
  });
  assert.ok(grazeEv.some((e) => e.type === "bump" && e.with === "side"), "grazing emits bump");
  assert.ok(!grazeEv.some((e) => e.type === "impact"), "grazing beside another vehicle does not emit impact or eject");

  const headOn = createVehicle("bicycle", 0, 0, 0);
  headOn.v = 11;
  const hitEv = stepLivingVehicle(headOn, { throttle: 1 }, 0.05, {
    now: 2000,
    others: [{ id: "ahead", kind: "bus", x: 2.0, y: 0, r: 4.5, mass: 12000 }],
  });
  const impact = hitEv.find((e) => e.type === "impact" && e.with === "ahead");
  assert.equal(impact?.bailOut?.ejected, true, "head-on collision with heavy vehicle triggers bail-out");
});

test("bicycle sustains 6s pace followed by 6s boosted sprint without premature exhaustion", () => {
  const bike = createDriveState("bicycle", { stamina: 100 });
  for (let i = 0; i < 180; i++) stepDriveDynamics(bike, { throttle: 1 }, 1 / 30);
  assert.ok(bike.v > 9.3 && bike.v <= 9.51, `6s seated pace reaches ${bike.v}`);
  for (let i = 0; i < 180; i++) stepDriveDynamics(bike, { throttle: 1, boost: true }, 1 / 30);
  assert.equal(bike.exhausted, false, "6s pace + 6s boost stays unexhausted");
  assert.ok(bike.v > 12.4 && bike.v <= 12.71, `6s boost holds ${bike.v}`);
});
