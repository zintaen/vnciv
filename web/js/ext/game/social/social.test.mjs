import test from "node:test";
import assert from "node:assert/strict";
import { FIELDS, makePersona } from "../npc/persona.js";
import { ROLES, deriveSocialProfile, desiredSchedule } from "./traits.js";
import { createStimulusBus, STIMULI } from "./stimulus.js";
import { pickChatter } from "./chatter.js";
import {
  MELEE_MOVES, createVitals, startMelee, applyDamage, reviveAtHospital, healAtStall,
  stepVitals, createRagdollBody, stepRagdollSlide,
} from "./combat.js";
import { createWantedState, addOffense, stepWanted, desiredResponderPlan } from "./wanted.js";
import { evaluateNpcDecision, attemptVehicleHijack, detectAiTrafficFenderBenders } from "./brain.js";
import {
  PROMOTE_R, DEMOTE_R, MAX_ACTIVE_NPCS, createSocialWorld, syncBubble, triggerPlayerMelee, stepSocialWorld,
} from "./bubble.js";

test("persona.js FIELDS remain untouched while traits derive deterministic profiles and schedules", () => {
  assert.deepEqual(FIELDS, ["id", "key", "province", "name", "short", "age", "group", "job", "hometown", "temperament", "speech", "look"]);
  const dummy = { id: "HN:npc1", job: "trader", temperament: "witty", speech: "playful" };
  const p1 = deriveSocialProfile(dummy, { region: "north" });
  const p2 = deriveSocialProfile(dummy, { region: "north" });
  assert.deepEqual(p1, p2);
  assert.ok(ROLES.includes(p1.role));
  for (const v of Object.values(p1.traits)) assert.ok(v >= 0 && v <= 1);

  const night = desiredSchedule(p1, 1.0, { rain: 0 });
  const rush = desiredSchedule(p1, 17.5, { rain: 0 });
  const storm = desiredSchedule({ ...p1, hasUmbrella: false, hasRaincoat: false, isOfficer: false }, 10, { rain: 0.9, storm: true });
  assert.equal(night.activity, "head_home");
  assert.equal(rush.activity, "rush_hour");
  assert.equal(storm.activity, "shelter_rain");
});

test("3-hit comedic melee, 115 hospital revival + 5s shield, ragdoll slide, and street food heal", () => {
  const v = createVitals({ maxHp: 100, maxStamina: 100, helmet: true });
  const m0 = startMelee(v, 1000);
  const m1 = startMelee(v, 1400);
  const m2 = startMelee(v, 1950);
  assert.equal(m0.step, 0);
  assert.equal(m1.step, 1);
  assert.equal(m2.step, 2);
  assert.equal(MELEE_MOVES[2].forceKnockdown, true);

  // Heavy hit drops to KO and schedules 3s hospital revival
  const ko = applyDamage(v, { dmg: 120, knockback: 7, forceKnockdown: true }, 2000);
  assert.equal(ko.state, "ko");
  assert.equal(ko.hatOff, true);
  assert.equal(ko.sandalOff, true);

  let revSignal = false;
  for (let i = 0; i < 32; i++) {
    if (stepVitals(v, 0.1).needsHospitalRevive) revSignal = true;
  }
  assert.equal(revSignal, true);
  const rev = reviveAtHospital(v, { x: 200, y: 300 }, 5200);
  assert.equal(rev.banner, "ĐI CẤP CỨU 115!");
  assert.equal(v.hp, 100);

  // Safe shield blocks spawn-camp hits for 5s
  const blocked = applyDamage(v, { dmg: 30 }, 7000);
  assert.equal(blocked.applied, false);
  const afterShield = applyDamage(v, { dmg: 40 }, 10500);
  assert.equal(afterShield.applied, true);
  assert.equal(v.hp, 60);

  // Ragdoll slides and settles cleanly
  const body = createRagdollBody({ x: 0, y: 0, z: 0.5, vx: 8, vy: 2, vz: 3 });
  for (let i = 0; i < 80; i++) stepRagdollSlide(body, 0.05);
  assert.equal(body.active, false);
  assert.ok(body.x > 2);

  // Pho stall heals HP & stamina
  const healed = healAtStall(v, "pho", 0.5);
  assert.ok(healed.hpAdded > 10 && v.hp > 60);
});

test("NPC Utility AI splits reactions by personality: timid flees, curious gawks, hot-headed fights, lawful calls police", () => {
  const bus = createStimulusBus();
  const baseNpc = (id, traits, role = "thanh_nien") => ({
    id, seed: 1, x: 10, y: 0,
    profile: { id, role, region: "south", speech: "playful", isOfficer: false, isSecurity: false, traits },
    vitals: createVitals(),
    commitUntil: 0,
  });

  const timidVictim = baseNpc("n_timid", { bravery: 0.1, temper: 0.1, curiosity: 0.2, lawfulness: 0.3, friendliness: 0.5 });
  const fierceVictim = baseNpc("n_fierce", { bravery: 0.9, temper: 0.9, curiosity: 0.2, lawfulness: 0.2, friendliness: 0.4 });
  const curiousBystander = baseNpc("n_gawk", { bravery: 0.55, temper: 0.2, curiosity: 0.95, lawfulness: 0.3, friendliness: 0.6 });
  const lawfulBystander = baseNpc("n_law", { bravery: 0.5, temper: 0.2, curiosity: 0.2, lawfulness: 0.95, friendliness: 0.5 });

  bus.emit({ type: STIMULI.PUNCH, x: 2, y: 0, actorId: "player", targetId: "n_timid", severity: 0.9 }, 1000);
  assert.equal(evaluateNpcDecision(timidVictim, { stimuli: bus.queryNear(10, 0, 30, 1000), now: 1000 }).action, "flee");

  bus.emit({ type: STIMULI.PUNCH, x: 9, y: 0, actorId: "player", targetId: "n_fierce", severity: 0.9 }, 1000);
  assert.equal(evaluateNpcDecision(fierceVictim, { stimuli: bus.queryNear(10, 0, 30, 1000), now: 1000 }).action, "fight_back");

  assert.equal(evaluateNpcDecision(curiousBystander, { stimuli: bus.queryNear(10, 0, 30, 1000), now: 1000 }).action, "gawk_crowd");
  assert.equal(evaluateNpcDecision(lawfulBystander, { stimuli: bus.queryNear(10, 0, 30, 1000), now: 1000 }).action, "call_police");

  // Explosion overrides gawking with urgent flee
  bus.emit({ type: STIMULI.EXPLOSION, x: 12, y: 0, actorId: "player", severity: 1.0 }, 1200);
  assert.equal(evaluateNpcDecision(curiousBystander, { stimuli: bus.queryNear(10, 0, 55, 1200), now: 1200 }).action, "flee");
});

test("universal vehicle hijacking covers empty, too-fast, terrified-flee, angry-chaser, and AI traffic fender-benders", () => {
  const bus = createStimulusBus();
  const player = { id: "p1", x: 0, y: 0 };

  const parkedCar = { id: "v0", x: 1, y: 0, controller: "empty", locked: true, drive: { v: 0, h: 0 }, health: { stage: 0 } };
  const rEmpty = attemptVehicleHijack(player, parkedCar, null, bus, 100);
  assert.equal(rEmpty.ok, true);
  assert.equal(rEmpty.alarm, true);
  assert.equal(parkedCar.controller, "player");

  const fastBike = { id: "v1", x: 2, y: 0, controller: "ai", drive: { v: 9.0, h: 0 }, health: { stage: 0 } };
  const driver1 = { id: "d1", x: 2, y: 0, profile: { region: "north", traits: { bravery: 0.2, temper: 0.2 } } };
  assert.equal(attemptVehicleHijack(player, fastBike, driver1, bus, 200).reason, "too_fast");

  const slowBike = { id: "v2", x: 2, y: 0, controller: "ai", drive: { v: 1.5, h: 0 }, health: { stage: 0 } };
  const angryDriver = { id: "d2", x: 2, y: 0, profile: { region: "south", traits: { bravery: 0.85, temper: 0.9 } } };
  const rJack = attemptVehicleHijack(player, slowBike, angryDriver, bus, 300);
  assert.equal(rJack.ok, true);
  assert.equal(rJack.hijacked, true);
  assert.equal(rJack.npcReaction, "chase_carjacker");
  assert.ok(rJack.chatter.length > 0);

  // Spooked timid driver floors gas before hijack succeeds
  const spookedCar = { id: "v3", x: 4, y: 0, controller: "ai", drive: { v: 1.0, h: 0 }, health: { stage: 0 } };
  const timidDriver = { id: "d3", x: 4, y: 0, profile: { region: "central", traits: { bravery: 0.15, temper: 0.2 } } };
  bus.emit({ type: STIMULI.FIRE_WARNING, x: 6, y: 0, actorId: "p1", severity: 1 }, 350);
  const rFlee = attemptVehicleHijack(player, spookedCar, timidDriver, bus, 360);
  assert.equal(rFlee.reason, "fled_gas");
  assert.ok(spookedCar.drive.v >= 6.5);

  // AI-AI fender bender
  const va = { id: "a", x: 10, y: 0, r: 1.5, controller: "ai", driverId: "d1", drive: { v: 6 }, arguingUntil: 0 };
  const vb = { id: "b", x: 11, y: 0, r: 1.5, controller: "ai", driverId: "d2", drive: { v: 0 }, arguingUntil: 0 };
  const nmap = new Map([["d1", driver1], ["d2", angryDriver]]);
  const benders = detectAiTrafficFenderBenders([va, vb], nmap, bus, 500);
  assert.equal(benders.length, 1);
  assert.equal(va.drive.v, 0);
});

test("wanted 1-4 star progression, alley evasion, and comedic 'uống nước chè' bust", () => {
  const w = createWantedState();
  addOffense(w, "ASSAULT_PED", 1000, { x: 0, y: 0 });
  assert.equal(w.stars, 1);
  assert.equal(desiredResponderPlan(w.stars).foot, 2);

  addOffense(w, "CARJACK", 2000, { x: 0, y: 0 });
  assert.equal(w.stars, 2);
  addOffense(w, "VEHICLE_EXPLOSION", 3000, { x: 0, y: 0 });
  assert.ok(w.stars >= 3);

  // Cornered near officer -> busted with humorous message
  const officer = { id: "off1", x: 1.0, y: 0, state: "ok" };
  let busted = null;
  for (let i = 0; i < 25; i++) {
    const ev = stepWanted(w, { playerPos: { x: 0, y: 0 }, playerSpeed: 0, officers: [officer], stationPos: { x: 50, y: 50 }, dt: 0.1, now: 3100 + i * 100 });
    if (ev.find((e) => e.type === "busted")) busted = ev[0];
  }
  assert.equal(busted?.type, "busted");
  assert.match(busted.text, /nước chè/);
  assert.equal(w.stars, 0);

  // Escaping in alley fades 1-star heat cleanly
  addOffense(w, "ASSAULT_PED", 10000, { x: 0, y: 0 });
  let escaped = false;
  for (let i = 0; i < 40; i++) {
    const ev = stepWanted(w, { playerPos: { x: 0, y: 0 }, inAlley: true, officers: [], dt: 0.5, now: 10500 + i * 500 });
    if (ev.some((e) => e.type === "escaped")) escaped = true;
  }
  assert.equal(escaped, true);
  assert.equal(w.stars, 0);
});

test("40m living bubble promotes capped NPCs, protects fighters from demotion, and runs end-to-end simulation step", () => {
  const world = createSocialWorld({ region: "central", hospitalPos: { x: 300, y: 300 } });
  const player = { id: "player", x: 0, y: 0, yaw: 0, speed: 0, vitals: createVitals({ helmet: false }) };

  const railNpcs = Array.from({ length: 50 }, (_, i) => ({
    id: `npc_${i}`,
    x: i < 45 ? 1.5 + (i % 5) * 2 : 70,
    y: i < 45 ? 0 : 0,
    role: i === 0 ? "thanh_nien" : undefined,
  }));
  const railVehs = [
    { id: "v_near", kind: "underbone", x: 5, y: 0, controller: "empty" },
    { id: "v_far", kind: "sedan", x: 80, y: 0, controller: "empty" },
  ];

  const sync1 = syncBubble(world, player, railNpcs, railVehs, 1000);
  assert.equal(world.npcs.size, MAX_ACTIVE_NPCS, "respects 36 active NPC cap inside 40m");
  assert.equal(world.vehicles.size, 1);
  assert.ok(sync1.promotedNpcs.length === MAX_ACTIVE_NPCS);

  // Trigger melee near NPC 0
  const n0 = world.npcs.get("npc_0");
  n0.x = 0.2;
  n0.y = 1.2; // right in front of yaw=0 (+y in sin/cos facing)
  const meleeRes = triggerPlayerMelee(world, player, 1500);
  assert.equal(meleeRes.struck, true);
  assert.ok(meleeRes.hits.length >= 1);
  assert.ok(world.wanted.stars >= 1);

  // Verify hurt NPC is protected from demotion even past DEMOTE_R
  player.x = DEMOTE_R + 20;
  const sync2 = syncBubble(world, player, [], [], 1700);
  assert.ok(sync2.demotedNpcs.length > 0, "calm distant NPCs demoted past 55m");
  assert.ok(world.npcs.has("npc_0"), "injured NPC stays active and protected from demotion");

  // Chatter picker returns non-empty strings
  assert.ok(pickChatter("hospital_revive", { region: "central" }, 0).includes("115"));
  const ev = stepSocialWorld(world, player, 0.05, 1800);
  assert.ok(Array.isArray(ev));
});
