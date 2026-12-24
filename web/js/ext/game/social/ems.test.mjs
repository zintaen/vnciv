import assert from "node:assert/strict";
import test from "node:test";
import { createEmsState, dispatchAmbulance, stepEms, takeAmbulance, getEmsVehicles, getEmsSirenState } from "./ems.js";

test("115 EMS dispatches max 1 ambulance, treats KO'd NPC for 4.5 s, revives, and departs cleanly", () => {
  const ems = createEmsState();
  const koNpc = {
    id: "npc_ko",
    x: 10,
    y: 12,
    profile: { isOfficer: false },
    vitals: { hp: 0, maxHp: 100, state: "ko", stateMs: 5000, dizzyMs: 0 },
  };
  const world = { ems };

  let now = 1000;
  const ev0 = stepEms(ems, { hospitalPos: { x: 80, y: 12 }, npcs: [koNpc], playerPos: { x: 8, y: 10 }, dt: 0.016, now });
  assert.equal(ev0.some((e) => e.type === "ems_dispatched"), true);
  assert.ok(ems.unit);
  assert.equal(ems.unit.phase, "en_route");
  assert.equal(getEmsVehicles(world, now).length, 1);
  assert.equal(getEmsSirenState(world).active, true);

  // Attempting a second dispatch while already active returns the existing unit
  const second = dispatchAmbulance(ems, { targetId: "other", x: 50, y: 50, now });
  assert.equal(second.id, ems.unit.id);

  // Advance simulation until ambulance reaches treating phase
  let treated = false, revived = false, departed = false, gap = 0;
  for (let i = 0; i < 600; i++) {
    now += 50;
    const evs = stepEms(ems, { hospitalPos: { x: 80, y: 12 }, npcs: [koNpc], playerPos: { x: 8, y: 10 }, dt: 0.05, now });
    for (const e of evs) {
      if (e.type === "ems_treating") { treated = true; gap = Math.hypot(e.x - koNpc.x, e.y - koNpc.y); }
      if (e.type === "ems_revived") revived = true;
      if (e.type === "ems_departed") departed = true;
    }
    if (departed) break;
  }
  assert.ok(gap > 4 && gap < 6.5, `it stops short of the patient (its middle ${gap.toFixed(1)} m away, half its length 3 m)`);
  assert.equal(treated, true, "ambulance should reach treating phase");
  assert.equal(revived, true, "ambulance should revive KO'd NPC after 4.5s");
  assert.equal(koNpc.vitals.state, "ok");
  assert.ok(koNpc.vitals.hp >= 60);
  assert.equal(departed, true, "ambulance should depart and despawn");
  assert.equal(ems.unit, null);
  assert.equal(getEmsVehicles(world, now).length, 0);
  assert.equal(getEmsSirenState(world).active, false);
});

test("the player takes the ambulance: the patient is still treated, by its crew on foot, and the next one can come", () => {
  for (const at of ["en_route", "treating", "departing"]) {
    const npc = { id: "n1", x: 0, y: 0, profile: {}, vitals: { hp: 0, maxHp: 100, state: "ko" } }, ems = createEmsState(), world = { ems };
    let now = 0;
    const run = (until) => { for (let i = 0; i < 1500 && !until(); i++) stepEms(ems, { hospitalPos: { x: 80, y: 0 }, npcs: [npc], playerPos: { x: 5, y: 5 }, dt: 0.05, now: (now += 50) }); return until(); };
    assert.ok(run(() => ems.unit?.phase === at), at);
    assert.ok(takeAmbulance(ems, now));
    assert.equal(getEmsVehicles(world, now).length, 0, "no longer the responder's");
    assert.equal(takeAmbulance(createEmsState(), now), null);
    if (at !== "departing") { stepEms(ems, { npcs: [npc], dt: 0.05, now: (now += 50) }); assert.equal(getEmsSirenState(world).active, false, "its siren went with it"); }
    assert.ok(run(() => npc.vitals.state === "ok"), `${at}: treated`);
    assert.ok(run(() => !ems.unit), "done");
    npc.vitals.state = "ko";
    assert.ok(run(() => ems.unit && !ems.unit.taken && getEmsVehicles(world, now).length === 1), "a new one for the next patient");
  }
});
