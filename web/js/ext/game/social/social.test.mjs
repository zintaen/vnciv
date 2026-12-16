import test from "node:test";
import assert from "node:assert/strict";
import { FIELDS, makePersona } from "../npc/persona.js";
import { ROLES, JOB_ROLE_MAP, deriveSocialProfile, desiredSchedule } from "./traits.js";
import { createStimulusBus, STIMULI } from "./stimulus.js";
import { CHATTER, pickChatter, roleChatterKey } from "./chatter.js";
import {
  MELEE_MOVES, BATON_MOVE, GETUP_MS, createVitals, canMelee, startMelee, applyDamage, reviveAtHospital, healAtStall,
  stepVitals, createRagdollBody, stepRagdollSlide,
} from "./combat.js";
import { createWantedState, addOffense, stepWanted, desiredResponderPlan } from "./wanted.js";
import { createReputationState, recordSocialAction, reputationTier } from "./reputation.js";
import { evaluateNpcDecision, attemptVehicleHijack, detectAiTrafficFenderBenders } from "./brain.js";
import {
  PROMOTE_R, DEMOTE_R, MAX_ACTIVE_NPCS, createSocialWorld, syncBubble, triggerPlayerMelee, stepSocialWorld, registerEjectedDriver,
} from "./bubble.js";

test("persona.js FIELDS remain untouched while traits derive deterministic profiles and schedules", () => {
  assert.deepEqual(FIELDS, ["id", "key", "province", "name", "short", "age", "group", "job", "hometown", "temperament", "speech", "look"]);
  const dummy = { id: "HN:npc1", job: "trader", temperament: "witty", speech: "playful" };
  const p1 = deriveSocialProfile(dummy, { region: "north" });
  const p2 = deriveSocialProfile(dummy, { region: "north" });
  assert.deepEqual(p1, p2);
  assert.ok(ROLES.includes(p1.role));
  for (const v of Object.values(p1.traits)) assert.ok(v >= 0 && v <= 1);
  for (let i = 0; i < 50; i++) {
    assert.equal(deriveSocialProfile(`civ_seed_${i}`, { region: "south" }).isOfficer, false);
  }
  assert.equal(deriveSocialProfile("cop_override", { region: "south", roleOverride: "cong_an" }).isOfficer, true);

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

test("audit fixes: empty-air whiff triggers 0 stars, witness cooldown caps heat, vehicle bumps peds, wall collision & police dispatch work", () => {
  const world = createSocialWorld({ region: "south" });
  const player = { id: "me", x: 0, y: 0, yaw: 0, speed: 0, vitals: createVitals() };
  const rail = Array.from({ length: 10 }, (_, i) => ({
    id: `w_${i}`, seed: i + 10, x: 5 + i * 0.5, y: 6, role: "bystander",
  }));
  syncBubble(world, player, rail, [], 1000);
  for (const n of world.npcs.values()) {
    n.profile.isOfficer = false;
    n.profile.traits.lawfulness = 0.95;
  }

  // 1. Whiffed punch in empty air -> 0 crime stimuli, 0 wanted stars
  const whiff = triggerPlayerMelee(world, player, 1200);
  assert.equal(whiff.struck, true);
  assert.equal(whiff.hits.length, 0);
  assert.equal(world.bus.queryNear(0, 0, 50, 1200).length, 0, "empty-air punch emits no crime stimulus");
  stepSocialWorld(world, player, 0.05, 1250);
  assert.equal(world.wanted.stars, 0, "empty-air punch causes 0 wanted stars");

  // 2. Real hit witnessed by 10 lawful NPCs -> only 1 witness heat bump (+15) -> stays 1 star (40 heat < 60)
  const victim = world.npcs.get("w_0");
  victim.x = 0.1;
  victim.y = 1.2;
  const hit = triggerPlayerMelee(world, player, 2000);
  assert.equal(hit.hits.length, 1);
  stepSocialWorld(world, player, 0.05, 2050);
  assert.equal(world.wanted.stars, 1, "witness report cooldown prevents multi-star escalation from one hit");

  // 3. Dispatched officers replace missing cops & knocked-down officer cannot bust player
  const officerCount = [...world.npcs.values()].filter((n) => n.profile.isOfficer).length;
  assert.ok(officerCount >= 2, `dynamic responder dispatch assigned ${officerCount} officers`);
  const off = [...world.npcs.values()].find((n) => n.profile.isOfficer);
  off.x = 0.5;
  off.y = 0.5;
  off.vitals.state = "knockdown";
  const evKoOff = stepWanted(world.wanted, { playerPos: player, playerSpeed: 0, officers: [off], dt: 3.0, now: 2500 });
  assert.equal(evKoOff.some((e) => e.type === "busted"), false, "knocked-down officer cannot bust player");

  // 4. Calm routine NPC & AI vehicle positions continuously sync in syncBubble
  const w9 = world.npcs.get("w_9");
  w9.vitals.state = "ok";
  w9.intent = { action: "routine", score: 0.35 };
  w9.dispatchedOfficer = false;
  syncBubble(world, player, [{ id: "w_9", x: 12.5, y: 14.5, yaw: 1.1 }], [{ id: "ai_1", kind: "underbone", x: 3, y: 4, h: 0.5, v: 5, controller: "ai" }], 2600);
  assert.equal(w9.x, 12.5);
  assert.equal(world.vehicles.get("ai_1").kind, "underbone");
  syncBubble(world, player, [], [{ id: "ai_1", kind: "underbone", x: 8, y: 9, h: 0.5, v: 6, controller: "ai" }], 2700);
  assert.equal(world.vehicles.get("ai_1").x, 8);

  // 5. Player-driven vehicle strikes pedestrian once per 900ms cooldown
  const ped = world.npcs.get("w_1");
  ped.vitals.state = "ok";
  ped.x = 20;
  ped.y = 20;
  world.vehicles.set("drv", {
    id: "drv", kind: "sedan", x: 20, y: 20, h: 0, r: 1.5,
    controller: "player", driverId: "me", drive: { v: 10, h: 0 }, health: { stage: 0 },
  });
  const evCar1 = stepSocialWorld(world, player, 0.05, 3000);
  const evCar2 = stepSocialWorld(world, player, 0.05, 3100);
  assert.equal(evCar1.filter((e) => e.type === "ped_struck" && e.npcId === "w_1").length, 1);
  assert.equal(evCar2.filter((e) => e.type === "ped_struck" && e.npcId === "w_1").length, 0, "900ms vehicle impact cooldown");

  // 6. NPC fleeing / chasing obeys wall hit(x,y) and sets Three.js m.yaw orientation (atan2(dy,dx)+PI/2)
  const w6 = createSocialWorld({ region: "north" });
  syncBubble(w6, { id: "p", x: 0, y: 0, yaw: 0, vitals: createVitals() }, [{ id: "runner", seed: 1, x: 0, y: 0 }], [], 100);
  const runner = w6.npcs.get("runner");
  runner.intent = { action: "flee", urgent: true, score: 9, targetPos: { x: 20, y: 0 } };
  runner.commitUntil = 99999;
  const hitWall = (x) => x > 0.1; // wall immediately ahead in +x
  stepSocialWorld(w6, { id: "p", x: -30, y: -30, yaw: 0, speed: 0, vitals: createVitals() }, 0.1, 200, { hit: hitWall });
  assert.ok(runner.x <= 0.1, `NPC respects wall boundary (x=${runner.x})`);
  runner.x = 0;
  runner.y = 0;
  runner.intent = { action: "flee", urgent: true, score: 9, targetPos: { x: 20, y: 0 } };
  runner.commitUntil = 99999;
  stepSocialWorld(w6, { id: "p", x: -30, y: -30, yaw: 0, speed: 0, vitals: createVitals() }, 0.1, 300); // free east (+x) move
  assert.ok(Math.abs(runner.yaw - Math.PI / 2) < 0.05, `moving east sets Three.js yaw ~PI/2 (got ${runner.yaw})`);
});

test("PR 0 behavior & combat upgrades: getup phase, windup telegraph/cancel, uniformed police dispatch, ejected driver, horn dodge, arrest pause", () => {
  // 1. knockdown -> getup (GETUP_MS=850) -> ok, canMelee false until ok
  const v = createVitals({ maxHp: 120, maxStamina: 100 });
  applyDamage(v, { dmg: 20, knockback: 6.5, forceKnockdown: true }, 100);
  assert.equal(v.state, "knockdown");
  assert.equal(canMelee(v, 200), false);
  for (let i = 0; i < 15; i++) stepVitals(v, 0.1); // 1500ms > 1400ms knockdown
  assert.equal(v.state, "getup");
  assert.ok(v.stateMs > 0 && v.stateMs <= GETUP_MS);
  assert.equal(canMelee(v, 1700), false, "cannot attack while getting up");
  for (let i = 0; i < 10; i++) stepVitals(v, 0.1);
  assert.equal(v.state, "ok");
  assert.equal(canMelee(v, 3000), true);

  // 2. Telegraphed NPC melee: npc_attack_start fires before hitAtMs; stagger cancels windup; hit turns victim toward player
  const w = createSocialWorld({ region: "south" });
  const player = { id: "me", x: 0, y: 0, yaw: 0, speed: 0, vitals: createVitals({ maxHp: 100 }) };
  syncBubble(w, player, [{ id: "f_0", seed: 5, x: 0.2, y: 1.4, yaw: 0, char: "man" }], [], 1000);
  const f = w.npcs.get("f_0");
  f.profile.isOfficer = false;
  f.profile.traits = { bravery: 0.95, temper: 0.95, curiosity: 0.1, lawfulness: 0.1, friendliness: 0.1 };
  f.vitals.hp = 100;
  f.intent = { action: "fight_back", urgent: true, score: 5, targetId: "me", targetPos: { x: 0, y: 0 } };
  f.commitUntil = 9000;
  const evWindup = stepSocialWorld(w, player, 0.05, 1100);
  assert.ok(evWindup.some((e) => e.type === "npc_attack_start" && e.npcId === "f_0"), "NPC emits windup telegraph first");
  assert.equal(evWindup.some((e) => e.type === "npc_strike_player"), false, "no instant damage on telegraph frame");
  assert.equal(player.vitals.hp, 100);
  // Interrupt NPC during windup via player melee -> cancels attack & turns NPC toward player
  f.yaw = Math.PI;
  const interrupt = triggerPlayerMelee(w, player, 1180);
  assert.equal(interrupt.hits.length, 1);
  assert.equal(f.attack, null, "staggering an NPC during windup cancels its strike");
  assert.ok(Math.abs(f.yaw) < 0.4, `struck NPC turns toward player (yaw=${f.yaw.toFixed(2)})`);
  const evAfterCancel = stepSocialWorld(w, player, 0.25, 1450);
  assert.equal(evAfterCancel.some((e) => e.type === "npc_strike_player"), false);

  // Allow fresh windup to complete past hitAtMs (205ms) -> strike lands
  f.vitals.state = "ok"; f.vitals.stateMs = 0;
  f.x = 0.2; f.y = 1.2;
  f.lastAttackAt = 0;
  f.intent = { action: "fight_back", urgent: true, score: 5, targetId: "me", targetPos: { x: 0, y: 0 } };
  const evW2 = stepSocialWorld(w, player, 0.05, 3000);
  assert.ok(evW2.some((e) => e.type === "npc_attack_start"));
  const evHit = stepSocialWorld(w, player, 0.25, 3250);
  assert.ok(evHit.some((e) => e.type === "npc_strike_player" && e.npcId === "f_0"));
  assert.ok(player.vitals.hp < 100);
  assert.equal(BATON_MOVE.step, 3);

  // 3. Uniformed dynamic police dispatch leaves civilian workers untouched
  const wCop = createSocialWorld({ region: "south" });
  const p2 = { id: "me", x: 0, y: 0, yaw: 0, speed: 0, vitals: createVitals() };
  syncBubble(wCop, p2, [{ id: "civ_0", seed: 2, x: 0.1, y: 1.2, char: "worker", role: "worker" }], [], 1000);
  const civ = wCop.npcs.get("civ_0");
  civ.char = "worker";
  civ.profile.isOfficer = false;
  addOffense(wCop.wanted, "ASSAULT_PED", 1100, { x: 0, y: 0 });
  stepSocialWorld(wCop, p2, 0.05, 1150);
  assert.equal(civ.char, "worker", "civilian worker char is never mutated into a cop");
  assert.equal(civ.profile.isOfficer, false);
  const cops = [...wCop.npcs.values()].filter((n) => n.dispatchedOfficer);
  assert.ok(cops.length >= 2, "dispatches dedicated dynamic officers");
  for (const c of cops) {
    assert.equal(c.dynamic, true);
    assert.ok(c.char === "police" || c.char === "guard" || c.char === "csgt", `expected uniformed char, got ${c.char}`);
  }

  // 4. registerEjectedDriver spawns dynamic knocked-down NPC
  const ej = registerEjectedDriver(wCop, { id: "ej_1", x: 4, y: 5, yaw: 0.3, char: "rider", hat: "hat_helmet", now: 1200 });
  assert.ok(ej && ej.dynamic === true && ej.vitals.state === "knockdown" && wCop.npcs.get("ej_1") === ej);

  // 5. STIMULI.HORN within 10.5m triggers dodge_horn
  const bus = createStimulusBus();
  bus.emit({ type: STIMULI.HORN, x: 5, y: 0, actorId: "me", severity: 0.6 }, 5000);
  const civDec = evaluateNpcDecision({
    id: "ped_h", seed: 1, x: 10, y: 0,
    profile: { id: "ped_h", role: "vendor", region: "south", speech: "playful", isOfficer: false, traits: { bravery: 0.4, temper: 0.2, curiosity: 0.2, lawfulness: 0.5, friendliness: 0.5 } },
    vitals: createVitals(), commitUntil: 0,
  }, { stimuli: bus.queryNear(10, 0, 20, 5000), now: 5000 });
  assert.equal(civDec.action, "dodge_horn");

  // 6. stepWanted with playerAttacking pauses arrestHoldS and emits arrest_warning at 0.6s
  const ws = createWantedState();
  addOffense(ws, "ASSAULT_PED", 100, { x: 0, y: 0 });
  const nearOff = [{ x: 1.0, y: 0, vitals: { state: "ok" } }];
  stepWanted(ws, { playerPos: { x: 0, y: 0 }, playerSpeed: 0, playerAttacking: true, officers: nearOff, dt: 1.0, now: 200 });
  assert.equal(ws.arrestHoldS, 0, "arrest hold does not advance while actively punching");
  const evWarn = stepWanted(ws, { playerPos: { x: 0, y: 0 }, playerSpeed: 0, playerAttacking: false, officers: nearOff, dt: 0.7, now: 900 });
  assert.ok(evWarn.some((e) => e.type === "arrest_warning"), "emits arrest_warning at 0.6s hold");
});

test("Wave 2: reputation tiers, morning exercise, rain shelter steering, and friendly chatter", () => {
  const rep = createReputationState();
  assert.equal(reputationTier(rep.score), "normal");
  for (let i = 0; i < 4; i++) recordSocialAction(rep, "eat_stall", 100 + i);
  assert.equal(reputationTier(rep.score), "friendly");
  assert.equal(rep.goodActions, 4);
  for (let i = 0; i < 3; i++) recordSocialAction(rep, "carjack", 200 + i);
  assert.equal(reputationTier(rep.score), "troublemaker");

  // Morning exercise at 6:30 for calm seniors/friendly NPCs
  const sen = {
    id: "senior_1", seed: 1, x: 0, y: 0,
    profile: { id: "senior_1", role: "cu_gia", region: "north", speech: "warm", isOfficer: false, hasUmbrella: false, hasRaincoat: false, traits: { bravery: 0.4, temper: 0.2, curiosity: 0.4, lawfulness: 0.8, friendliness: 0.8 } },
    vitals: createVitals(), commitUntil: 0,
  };
  const mDec = evaluateNpcDecision(sen, { hour: 6.5, weather: { rain: 0 }, now: 1000 });
  assert.equal(mDec.action, "morning_exercise");
  assert.ok(pickChatter("morning_exercise", sen.profile, 1).length > 5);

  // Heavy rain shelters toward nearest awning inside stepSocialWorld
  const wRain = createSocialWorld({ region: "south" });
  const player = { id: "me", x: 0, y: 0, yaw: 0, speed: 0, vitals: createVitals() };
  syncBubble(wRain, player, [{ id: "rain_ped", seed: 4, x: 2, y: 0, yaw: 0 }], [], 1000);
  const np = wRain.npcs.get("rain_ped");
  np.profile.hasUmbrella = false;
  np.profile.hasRaincoat = false;
  np.profile.isOfficer = false;
  stepSocialWorld(wRain, player, 0.25, 2000, { hour: 14, weather: { rain: 0.9 }, shelters: [{ x: 10, y: 0, r: 2.5 }] });
  assert.equal(np.intent.action, "shelter_rain");
  assert.ok(np.x > 2.2, "pedestrian moves toward shelter awning in heavy rain");
  for (const k of ["eat_stall", "rain_shelter", "friendly_ride", "clinic_heal", "station_apology", "morning_exercise"]) {
    assert.ok(pickChatter(k, { region: "central" }, 2).length > 5, `chatter key ${k} present`);
  }
});

test("B5 hospital revival clears wanted stars & pursuit; enclosed car blocks direct punches and triggers door-yank first", () => {
  // 1. B5: HP -> 0 hospital revival clears wanted stars, heat, pursuit units, and dispatched officers
  const w = createSocialWorld({ region: "south", hospitalPos: { x: 120, y: -40 } });
  const player = { id: "me", x: 0, y: 0, yaw: 0, speed: 0, vitals: createVitals({ maxHp: 100 }) };
  addOffense(w.wanted, "VEHICLE_EXPLOSION", 1000, { x: 0, y: 0 });
  assert.ok(w.wanted.stars >= 2);
  stepSocialWorld(w, player, 0.05, 1100);
  assert.ok([...w.npcs.values()].some((n) => n.dispatchedOfficer), "officers dispatched while wanted");
  w.pursuit.units.set("unit_1", { id: "unit_1", x: 5, y: 5 });

  applyDamage(player.vitals, { dmg: 200, forceKnockdown: true }, 1200);
  assert.equal(player.vitals.state, "ko");
  let revived = false;
  let ts = 1200;
  for (let i = 0; i < 40; i++) {
    ts += 100;
    const ev = stepSocialWorld(w, player, 0.1, ts);
    if (ev.some((e) => e.type === "revive" && e.wantedCleared)) revived = true;
  }
  assert.equal(revived, true, "player revived at hospital");
  assert.equal(w.wanted.stars, 0, "wanted stars cleared upon hospital revival");
  assert.equal(w.wanted.heat, 0, "wanted heat cleared upon hospital revival");
  assert.equal(w.pursuit.units.size, 0, "pursuit vehicles cleared upon hospital revival");
  assert.equal([...w.npcs.values()].some((n) => n.dispatchedOfficer), false, "dispatched officers removed on revival");

  // 2. Enclosed car (sedan) blocks direct NPC punches and triggers GTA door-yank first
  const wCar = createSocialWorld({ region: "south" });
  const pCar = {
    id: "me", x: 0, y: 0, yaw: 0, speed: 0.5,
    vehicleId: "veh_1", vehicleKind: "sedan", vehicleEnclosed: true,
    vitals: createVitals({ maxHp: 100 }),
  };
  syncBubble(wCar, pCar, [{ id: "f_car", seed: 7, x: 0.3, y: 1.5, yaw: 0 }], [], 2000);
  const npc = wCar.npcs.get("f_car");
  npc.profile.traits = { bravery: 0.99, temper: 0.99, curiosity: 0.1, lawfulness: 0.1, friendliness: 0.1 };
  wCar.bus.emit({ type: STIMULI.PUNCH, x: 0, y: 0, actorId: "me", targetId: "f_car", severity: 1 }, 2010);

  const evStart = stepSocialWorld(wCar, pCar, 0.05, 2050);
  assert.equal(evStart.some((e) => e.type === "npc_strike_player"), false, "no direct punch damage inside enclosed sedan");
  assert.ok(evStart.some((e) => e.type === "npc_pull_car_start" && e.npcId === "f_car"), "starts door-yank animation inside enclosed car");
  assert.equal(pCar.vitals.hp, 100, "player stays at 100 HP while still inside sedan");

  // Speeding away > 3.6 m/s cancels the door yank cleanly
  pCar.speed = 6.0;
  const evAbort = stepSocialWorld(wCar, pCar, 0.2, 2300);
  assert.equal(npc.pullingPlayer, null, "fast car aborts door yank");
  assert.equal(evAbort.some((e) => e.type === "player_yanked_from_car"), false);

  // Stopping lets hostile NPC complete door yank after 720ms
  pCar.speed = 0.2;
  npc.lastPullAt = 0;
  const evRetry = stepSocialWorld(wCar, pCar, 0.05, 3000);
  assert.ok(evRetry.some((e) => e.type === "npc_pull_car_start"));
  const evYank = stepSocialWorld(wCar, pCar, 0.1, 3800);
  assert.ok(evYank.some((e) => e.type === "player_yanked_from_car" && e.npcId === "f_car"), "completes door yank after 720ms");
});

test("Round 3-v2: expanded Vietnamese societal ROLES, JOB_ROLE_MAP, schedules, and 3-region profession chatter", () => {
  assert.ok(ROLES.length >= 28, `expanded ROLES count (${ROLES.length})`);
  for (const job of ["pupil", "student", "homemaker", "retired", "factory", "office", "trader", "teacher", "doctor", "fisher", "farmer", "worker"]) {
    assert.ok(Array.isArray(JOB_ROLE_MAP[job]) && JOB_ROLE_MAP[job].length >= 1, `JOB_ROLE_MAP covers NSO job ${job}`);
  }
  assert.equal(deriveSocialProfile("t_csgt", { region: "north", roleOverride: "csgt" }).isOfficer, true);

  // Morning & daytime profession schedules
  assert.equal(desiredSchedule({ role: "van_dong_vien", traits: { friendliness: 0.5 } }, 6.2, {}).activity, "morning_exercise");
  assert.equal(desiredSchedule({ role: "lao_cong", traits: { friendliness: 0.5 } }, 6.0, {}).activity, "morning_sweep");
  assert.equal(desiredSchedule({ role: "pha_che", traits: { friendliness: 0.5 } }, 6.5, {}).activity, "vend_stall");
  assert.equal(desiredSchedule({ role: "giao_vien", traits: { friendliness: 0.5 } }, 9.0, {}).activity, "school");
  assert.equal(desiredSchedule({ role: "sinh_vien", traits: { friendliness: 0.5 } }, 9.5, {}).activity, "school");
  assert.equal(desiredSchedule({ role: "ky_su", traits: { friendliness: 0.5 } }, 10.0, {}).activity, "work_commute");
  assert.equal(desiredSchedule({ role: "cong_nghe", traits: { friendliness: 0.5 } }, 10.0, {}).activity, "work_commute");
  assert.equal(desiredSchedule({ role: "csgt", isOfficer: true, traits: { friendliness: 0.5 } }, 10.0, {}).activity, "patrol");
  assert.equal(desiredSchedule({ role: "linh_cuu_hoa", traits: { friendliness: 0.5 } }, 10.0, {}).activity, "patrol");
  assert.equal(desiredSchedule({ role: "y_te", traits: { friendliness: 0.5 } }, 10.0, {}).activity, "clinic_duty");
  assert.equal(desiredSchedule({ role: "huong_dan_vien", traits: { friendliness: 0.5 } }, 10.0, {}).activity, "sightseeing");
  assert.equal(desiredSchedule({ role: "shipper", traits: { friendliness: 0.5 } }, 10.0, {}).activity, "deliver_orders");

  // 3-region chatter coverage for all new roles
  const expectedRoles = ["van_dong_vien", "lao_cong", "pha_che", "van_phong", "ky_su", "cong_nghe", "sinh_vien", "giao_vien", "csgt", "linh_cuu_hoa", "y_te", "dau_bep", "huong_dan_vien", "shipper"];
  for (const role of expectedRoles) {
    const k = roleChatterKey(role);
    assert.ok(CHATTER[k], `chatter bucket ${k} exists for ${role}`);
    for (const region of ["north", "central", "south"]) {
      const line = pickChatter("ambient_role", { role, region }, 1);
      assert.ok(line.length > 8, `${role}/${region} chatter non-empty`);
    }
  }
});
