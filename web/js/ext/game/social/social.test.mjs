import test from "node:test";
import assert from "node:assert/strict";
import { FIELDS, makePersona } from "../npc/persona.js";
import { ROLES, JOB_ROLE_MAP, deriveSocialProfile, desiredSchedule } from "./traits.js";
import { createStimulusBus, STIMULI } from "./stimulus.js";
import { createBlow } from "../physics/blow.js";
import { CHATTER, fitting, pickChatter, roleChatterKey } from "./chatter.js";
import {
  MELEE_MOVES, BATON_MOVE, GETUP_MS, createVitals, canMelee, startMelee, applyDamage, reviveAtHospital, healAtStall,
  stepVitals, createRagdollBody, stepRagdollSlide,
} from "./combat.js";
import { breach } from "./reminders.js";
import { createReputationState, recordSocialAction, reputationTier } from "./reputation.js";
import { evaluateNpcDecision, detectAiTrafficFenderBenders } from "./brain.js";
import {
  PROMOTE_R, DEMOTE_R, MAX_ACTIVE_NPCS, createSocialWorld, syncBubble, triggerPlayerMelee, stepSocialWorld, registerEjectedDriver, DIALOGUE_POOLS, pickDialogue } from "./bubble.js";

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
  assert.equal(ko.hatOff, false, "a strapped helmet stays on");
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

test("two of the traffic's vehicles that touch stop and argue", () => {
  const bus = createStimulusBus();
  const driver1 = { id: "d1", x: 2, y: 0, profile: { region: "north", traits: { bravery: 0.2, temper: 0.2 } } };
  const angryDriver = { id: "d2", x: 2, y: 0, profile: { region: "south", traits: { bravery: 0.85, temper: 0.9 } } };
  // AI-AI fender bender
  const va = { id: "a", x: 10, y: 0, r: 1.5, controller: "ai", driverId: "d1", drive: { v: 6 }, arguingUntil: 0 };
  const vb = { id: "b", x: 11, y: 0, r: 1.5, controller: "ai", driverId: "d2", drive: { v: 0 }, arguingUntil: 0 };
  const nmap = new Map([["d1", driver1], ["d2", angryDriver]]);
  const benders = detectAiTrafficFenderBenders([va, vb], nmap, bus, 500);
  assert.equal(benders.length, 1);
  assert.equal(va.drive.v, 0);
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
  assert.equal(world.reminders.calling, false, "a quarrel is no matter of the traffic law");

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

test("audit fixes: an empty-air whiff is no crime, a vehicle bumps people once and is reminded, walls stop runners", () => {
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

  // 1. A whiffed punch in empty air: no crime stimulus
  const whiff = triggerPlayerMelee(world, player, 1200);
  assert.equal(whiff.struck, true);
  assert.equal(whiff.hits.length, 0);
  assert.equal(world.bus.queryNear(0, 0, 50, 1200).length, 0, "empty-air punch emits no crime stimulus");
  stepSocialWorld(world, player, 0.05, 1250);

  // 2. A real hit
  const victim = world.npcs.get("w_0");
  victim.x = 0.1;
  victim.y = 1.2;
  const hit = triggerPlayerMelee(world, player, 2000);
  assert.equal(hit.hits.length, 1);
  stepSocialWorld(world, player, 0.05, 2050);

  // 4. Calm routine NPC & AI vehicle positions continuously sync in syncBubble
  const w9 = world.npcs.get("w_9");
  w9.vitals.state = "ok";
  w9.intent = { action: "routine", score: 0.35 };
  w9.dispatchedOfficer = false;
  w9.x = 12.2; w9.y = 14.5;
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
  assert.equal(evCar1.filter((e) => e.type === "breach" && e.rule === "ped_yield").length, 1, "the driver is reminded");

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
  for (let i = 0; i < 3; i++) breach(wCop.reminders, ["speed", "signal", "one_way"][i], 1100 + i);
  stepSocialWorld(wCop, p2, 0.05, 1150);
  assert.equal(civ.char, "worker", "civilian worker char is never mutated into a cop");
  assert.equal(civ.profile.isOfficer, false);
  const cops = [...wCop.npcs.values()].filter((n) => n.dispatchedOfficer);
  assert.equal(cops.length, 0, "no officer appears out of nothing: they come on their motorbike (pursuit.test.mjs)");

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

});

test("Wave 2: reputation tiers, morning exercise, rain shelter steering, and friendly chatter", () => {
  const rep = createReputationState();
  assert.equal(reputationTier(rep.score), "normal");
  for (let i = 0; i < 4; i++) recordSocialAction(rep, "eat_stall", 100 + i);
  assert.equal(reputationTier(rep.score), "friendly");
  assert.equal(rep.goodActions, 4);
  for (let i = 0; i < 5; i++) recordSocialAction(rep, "assault", 200 + i);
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
  for (const k of ["eat_stall", "rain_shelter", "friendly_ride", "clinic_heal", "police_stop", "police_remind", "morning_exercise"]) {
    assert.ok(pickChatter(k, { region: "central" }, 2).length > 5, `chatter key ${k} present`);
  }
});

test("B5 hospital revival clears the reminders and their officers; enclosed car blocks direct punches and triggers door-yank first", () => {
  // 1. HP -> 0: revived at the hospital, the police called off
  const w = createSocialWorld({ region: "south", hospitalPos: { x: 120, y: -40 } });
  const player = { id: "me", x: 0, y: 0, yaw: 0, speed: 0, vitals: createVitals({ maxHp: 100 }) };
  w.reminders.calling = true; w.reminders.since = 1000;
  registerEjectedDriver(w, { id: "off_1", x: 4, y: 5, now: 1000 }); Object.assign(w.npcs.get("off_1"), { dispatchedOfficer: true });

  applyDamage(player.vitals, { dmg: 200, forceKnockdown: true }, 1200);
  assert.equal(player.vitals.state, "ko");
  let revived = false;
  let ts = 1200;
  for (let i = 0; i < 40; i++) {
    ts += 100;
    const ev = stepSocialWorld(w, player, 0.1, ts);
    if (ev.some((e) => e.type === "revive")) revived = true;
  }
  assert.equal(revived, true, "player revived at hospital");
  assert.equal(w.reminders.calling, false, "called off");
  assert.equal(w.pursuit.units.size, 0, "pursuit vehicles cleared upon hospital revival");
  assert.equal([...w.npcs.values()].some((n) => n.dispatchedOfficer), false, "dispatched officers removed on revival");

  // 2. Enclosed car (sedan) blocks direct NPC punches and triggers GTA door-yank first
  const wCar = createSocialWorld({ region: "south" });
  const pCar = {
    id: "me", x: 0, y: 0, yaw: 0, speed: 0.5,
    vehicleId: "veh_1", vehicleKind: "sedan", vehicleEnclosed: true,
    vitals: createVitals({ maxHp: 100 }),
  };
  syncBubble(wCar, pCar, [{ id: "f_car", role: "thanh_nien", seed: 7, x: 0.3, y: 1.5, yaw: 0 }], [], 2000);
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

  // Whoever has no quarrel with the driver goes on living: warned of the car, they step aside
  const wBy = createSocialWorld({ region: "south" }), pBy = { ...pCar, speed: 6, vitals: createVitals({ maxHp: 100 }) };
  syncBubble(wBy, pBy, [{ id: "f_by", seed: 7, x: 5, y: 1, yaw: 0 }], [], 2000);
  const by = wBy.npcs.get("f_by"), at = by.y; wBy.bus.emit({ type: STIMULI.HORN, x: 5, y: 0, targetId: "f_by", severity: 0.5 }, 2010);
  for (let i = 0; i < 10; i++) stepSocialWorld(wBy, pBy, 0.05, 2050 + i * 50);
  assert.ok(by.y - at > 1, `steps out of the car's path (${by.y - at} m)`);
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

test("whoever was knocked off their motorbike steps onto the road to it, a stroller does not", () => {
  for (const rides of [null, "ai_1"]) {
    const world = createSocialWorld({ region: "south" }), player = { id: "me", x: 0, y: 30, yaw: 0, speed: 0, vitals: createVitals() };
    syncBubble(world, player, [{ id: "w_1", seed: 3, x: 6, y: 14, yaw: 1 }], [], 1000); const n = world.npcs.get("w_1"); n.rides = rides;
    for (let i = 0; i < 100; i++) { n.homing = { x: 12, y: 14 }; n.intent = { action: "routine", score: 1 }; n.commitUntil = 1e9; stepSocialWorld(world, player, 0.05, 1000 + i * 50, { hit: () => false, road: (x) => x > 8 }); }
    assert.ok(rides ? Math.abs(n.x - 12) < 0.1 : n.x < 8.01, `${rides}: at ${n.x}`);
  }
});
test("a parked vehicle that time made whole warns nobody of its fire any more", () => {
  const world = createSocialWorld({ region: "south" }), player = { id: "me", x: 0, y: 0, yaw: 0, speed: 0, vitals: createVitals() }, v = { id: "p_1", kind: "scooter", x: 8, y: 0, h: 0, controller: "empty", moved: true, health: null };
  syncBubble(world, player, [], [v], 1000); const fire = { ...world.vehicles.get("p_1").health, stage: 3, burnTimer: 20 };
  syncBubble(world, player, [], [{ ...v, health: fire }], 1100); stepSocialWorld(world, player, 0.05, 1150, {}); assert.ok(world.bus.queryNear(8, 0, 20, 1150).some((e) => e.type === "FIRE_WARNING"), "it burns: a warning");
  syncBubble(world, player, [], [v], 1200); assert.equal(world.vehicles.get("p_1").health.stage, 0, "whole again"); stepSocialWorld(world, player, 0.05, 9000, {}); assert.equal(world.bus.queryNear(8, 0, 20, 9000).length, 0, "and no warning");
});
test("knocked off their motorbike, they back off from a bang 15 m from it at most, look on, and walk back when it is over", () => {
  const world = createSocialWorld({ region: "south" }), player = { id: "me", x: 0, y: 30, yaw: 0, speed: 0, vitals: createVitals() }, bike = { x: 12, y: 14 };
  syncBubble(world, player, [{ id: "w_1", seed: 3, x: 9, y: 14, yaw: 1 }], [], 1000); const n = world.npcs.get("w_1"); n.rides = "ai_1"; world.bus.emit({ type: "EXPLOSION", x: 13, y: 14, severity: 1 }, 1000);
  let far = 0; const run = (from, s) => { for (let i = 0; i < s * 20; i++) { n.homing = { ...bike }; stepSocialWorld(world, player, 0.05, from + i * 50, { hit: () => false }); far = Math.max(far, Math.hypot(n.x - bike.x, n.y - bike.y)); } };
  run(1000, 8); const d = Math.hypot(n.x - bike.x, n.y - bike.y); assert.ok(d > 12 && far <= 15.01 && n.intent.action === "flee", `they stand off: ${d}, at most ${far}`);
  run(9000, 12); assert.ok(Math.hypot(n.x - bike.x, n.y - bike.y) < 0.2 && far <= 15.01 && n.intent.action === "routine", `and are back: ${n.x} ${n.y}`);
});
test("a passer-by thrown off the route walks back to it, no jump", () => {
  const world = createSocialWorld({ region: "south" }), player = { id: "me", x: 0, y: 30, yaw: 0, speed: 0, vitals: createVitals() }, rail = [{ id: "w_1", seed: 3, x: 12, y: 14, yaw: 1 }];
  syncBubble(world, player, rail, [], 1000); const n = world.npcs.get("w_1"); n.x = 6; let x = 6, i = 0;
  do { n.intent = { action: "routine", score: 1 }; n.commitUntil = 1e9; stepSocialWorld(world, player, 0.05, 1000 + i * 50); n.intent = { action: "routine", score: 1 }; syncBubble(world, player, rail, [], 1000 + i * 50); assert.ok(Math.abs(n.x - x) < 0.31, `a jump of ${(n.x - x).toFixed(2)} m`); x = n.x; } while (n.homing && ++i < 400);
  assert.ok(i > 20 && Math.abs(n.x - 12) < 0.01, `home after ${i} steps`);
});
test("knocked off behind a house, they walk round it to their motorbike; shut in, they let it go", () => {
  const box = (x, y, r, [x0, y0, x1, y1]) => x > x0 - r && x < x1 + r && y > y0 - r && y < y1 + r;
  for (const [name, walls] of [["court", [[0, 9, 20, 10], [0, 0, 1, 10], [19, 2, 20, 10]]], ["shut", [[8, 9, 16, 10], [8, 1, 16, 2], [8, 1, 9, 10], [15, 1, 16, 10]]]]) {
    const world = createSocialWorld({ region: "south" }), player = { id: "me", x: 0, y: 30, yaw: 0, speed: 0, vitals: createVitals() }, bike = { x: 12, y: 14 }, hit = (x, y, r) => walls.some((w) => box(x, y, r, w));
    syncBubble(world, player, [{ id: "w_1", seed: 3, x: 12, y: 6, yaw: 1 }], [], 1000); const n = world.npcs.get("w_1"); n.rides = "ai_1"; let t = 0, worst = 0;
    for (; t < 60 && n.rides && Math.hypot(n.x - bike.x, n.y - bike.y) > 0.4; t += 0.05) { n.homing = { ...bike }; const a = performance.now(); stepSocialWorld(world, player, 0.05, 1000 + t * 1000, { hit }); worst = Math.max(worst, performance.now() - a); assert.ok(!hit(n.x, n.y, 0.3), "never in the wall"); }
    if (process.env.WHY) console.log(name, "s", t.toFixed(1), "worst step ms", worst.toFixed(1)); assert.ok(name === "court" ? n.rides && t < 25 : !n.rides && t < 15, `${name}: ${t} s, rides ${n.rides}, at ${n.x} ${n.y}`);
  }
});
test("200 yards of walls and posts at random: every knocked-off rider comes home or lets it go, nobody walks on the spot", () => {
  let seed = 5; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647, r = (a, b) => a + R() * (b - a), out = { home: 0, gave: 0, stuck: 0, longest: 0 };
  for (let k = 0; k < 200; k++) {
    const from = { x: 12, y: 3 }, bike = { x: 12, y: 18 }, posts = Array.from({ length: 12 }, () => [r(4, 20), r(4, 17), r(0.05, 0.3)]), walls = Array.from({ length: 4 }, () => { const x = r(2, 18), y = r(4, 16); return R() < 0.5 ? [x, y, x + r(2, 9), y + 0.2] : [x, y, x + 0.2, y + r(2, 9)]; });
    const hit = (x, y, q) => posts.some(([a, b, c]) => Math.hypot(x - a, y - b) < c + q) || walls.some(([a, b, c, d]) => Math.hypot(Math.max(a - x, 0, x - c), Math.max(b - y, 0, y - d)) < q); if (hit(from.x, from.y, 0.36) || hit(bike.x, bike.y, 0.6)) continue;
    const world = createSocialWorld({ region: "south" }), player = { id: "me", x: 0, y: 30, yaw: 0, speed: 0, vitals: createVitals() }; syncBubble(world, player, [{ id: "w_1", seed: 3, ...from, yaw: 1 }], [], 1000); const n = world.npcs.get("w_1"); n.rides = "ai_1"; let t = 0;
    for (; t < 90 && n.rides && Math.hypot(n.x - bike.x, n.y - bike.y) > 0.4; t += 1 / 30) { n.homing = { ...bike }; stepSocialWorld(world, player, 1 / 30, 1000 + t * 1000, { hit }); }
    out[!n.rides ? "gave" : t < 90 ? "home" : "stuck"]++; if (n.rides) out.longest = Math.max(out.longest, t); }
  if (process.env.WHY) console.log("worst", out); assert.ok(!out.stuck && out.home > 20 * out.gave, JSON.stringify(out));
});

// a talk ends, and nobody starts one at a crossing (groups at the kerb only grew, and nobody crossed)
{
  const near = [{ id: "b", x: 1, y: 0 }], who = (o = {}) => ({ id: "a", seed: 3, x: 0, y: 0, vitals: { state: "ok", hp: 100, maxHp: 100 }, profile: { traits: { bravery: 0.5, temper: 0.2, curiosity: 0.2, lawfulness: 0.8, friendliness: 0.9 } }, ...o });
  const run = (n, ms) => { let talked = 0; for (let t = 1000; t < ms; t += 200) if (evaluateNpcDecision(n, { now: t, nearbyNpcs: near }).action === "chat_peer") talked += 200; return talked; };
  const t = run(who(), 60000); if (!(t > 5000 && t < 22000)) throw new Error(`a talk of ${t} ms`);
  if (run(who({ crossing: true }), 60000)) throw new Error("talks at a crossing");
}

test("only lines that fit are said while somebody lies there, something burns, or the police have stopped somebody", () => {
  const quiet = ["greet_friendly", "vendor_invite", "tech_engineer", "traffic_police", "tra_da_chat", "market_bargain", "hail_ride", "a_new_kind"], at = (kind, d = 5, id = "v") => [{ kind, x: d, y: 0, id }];
  for (const k of quiet) {
    assert.equal(fitting(k, [], 0, 0), k);
    assert.equal(fitting(k, at("hurt"), 0, 0), "care"); assert.equal(fitting(k, at("hurt", 15), 0, 0), null); assert.equal(fitting(k, at("hurt", 25), 0, 0), k);
    assert.equal(fitting(k, at("hurt", 0, "me"), 0, 0, "me"), null, "who is hurt asks nobody how they are");
    for (const q of ["fire", "damage", "police"]) assert.equal(fitting(k, at(q), 0, 0), null, q);
  }
  assert.equal(fitting("traffic_jam_honk", at("hurt"), 0, 0), "warn"); assert.equal(fitting("hit_angry", at("hurt"), 0, 0, "x"), "care"); assert.equal(fitting("fire_panic", [...at("hurt"), ...at("fire")], 0, 0), "fire_panic"); assert.equal(fitting("rain_shelter", at("police"), 0, 0), "rain_shelter");
  for (const pool of [CHATTER, DIALOGUE_POOLS]) for (const [k, b] of Object.entries(pool)) for (const region of Object.keys(b)) for (let i = 0; i < 6; i++) assert.doesNotMatch((pool === CHATTER ? pickChatter : pickDialogue)(k, { region }, i, true), /nắng|trời đẹp/i);

  // two who stand together talk; once one near them has fallen they ask after them, and talk again when all is well
  const w = createSocialWorld({ region: "south" }), mk = (id, x) => w.npcs.set(id, { id, seed: 3, x, y: 0, yaw: 0, vx: 0, vy: 0, profile: { region: "south", role: "ky_su", traits: { bravery: 0.5, temper: 0.5, curiosity: 0.5, lawfulness: 0.5, friendliness: 0.9 } }, vitals: createVitals({ maxHp: 100 }), intent: null, commitUntil: 0, lastAttackAt: -Infinity });
  mk("a", 0); mk("b", 1.6); mk("c", 5); w.npcs.get("c").vitals.dustMs = 1e9; const me = { id: "me", x: 60, y: 0, vitals: createVitals({ maxHp: 100 }) }, hear = (t0, t1) => { const out = []; for (let t = t0; t < t1; t += 100) for (const e of stepSocialWorld(w, me, 0.1, t, {})) if (e.type === "chatter" && e.npcId !== "c") out.push(e.text); return out; };
  const asks = new Set(Object.values(CHATTER.care).flat()), bad = hear(1e6, 1e6 + 40000); assert.ok(bad.length > 1 && bad.every((l) => asks.has(l)), bad.join(" | "));
  w.npcs.get("c").vitals.dustMs = 0; const good = hear(1e6 + 40000, 1e6 + 90000); assert.ok(good.length > 1 && good.every((l) => !asks.has(l)), good.join(" | "));
});

test("who is on the way back to their vehicle goes round what stands there, or stands and waits: no treading on the spot", () => {
  const run = (hit, seconds = 12) => {
    const world = createSocialWorld({ region: "south" }), player = { id: "me", x: 0, y: 40, yaw: 0, speed: 0, vitals: createVitals() }; syncBubble(world, player, [{ id: "w_1", seed: 3, x: 6, y: 14, yaw: 1 }], [], 1000);
    const n = world.npcs.get("w_1"); n.rides = "ai_1"; let went = 0, trod = 0, turned = 0; const P = [];
    for (let i = 0; i < seconds * 20; i++) { n.homing = { x: 12, y: 14 }; const { x, y, yaw } = n; stepSocialWorld(world, player, 0.05, 1000 + i * 50, { hit: (u, v, r = 0) => hit(u, v, i / 20, r) }); assert.ok(!hit(n.x, n.y, i / 20) || Math.hypot(n.x - x, n.y - y) < 1e-9, "walks into it"); went += Math.hypot(n.x - x, n.y - y); turned += Math.abs(Math.atan2(Math.sin(n.yaw - yaw), Math.cos(n.yaw - yaw))); P.push([n.x, n.y]); const o = P[P.length - 21]; if (o) trod = Math.max(trod, went - (o.w || 0) - Math.hypot(n.x - o[0], n.y - o[1])); P[P.length - 1].w = went; }
    return { n, went, trod, turned };
  }, bike = (x, y, t, r = 0) => Math.hypot(Math.max(0, Math.abs(x - 9) - 0.3), Math.max(0, Math.abs(y - 14) - 0.95)) < 0.05 + r, ring = (x, y, t, r = 0) => Math.abs(Math.hypot(x - 12, y - 14) - 1.6) < 0.2 + r;
  const round = run(bike), shut = run(ring), opens = run((x, y, t, r) => t < 6 && ring(x, y, t, r));
  assert.ok(Math.hypot(round.n.x - 12, round.n.y - 14) < 0.1 && round.went < 9, `round a bike: at ${round.n.x} ${round.n.y} after ${round.went} m`);
  assert.ok(shut.trod < 0.3 && shut.turned < 4 && shut.went < 9, `no way: they stand, ${shut.trod} m in a second for nothing, turned ${shut.turned}, ${shut.went} m`);
  assert.ok(Math.hypot(opens.n.x - 12, opens.n.y - 14) < 0.1, "the way is free again: on they go");
});

test("no child fights, watches from close by or takes a blow, and nobody's temper comes from their trade (owner's rule)", () => {
  const JOBS = Object.keys(JOB_ROLE_MAP), at = (type, targetId, dist = 0) => [{ type, targetId, actorId: "me", x: dist, y: 0, dist, severity: 0.9, strength: 0.9 }];
  const does = (profile, char, stimuli) => evaluateNpcDecision({ id: "n", char, seed: 1, x: 0, y: 0, profile, vitals: createVitals() }, { stimuli, now: 1000 }).action;
  const fights = {}, mean = {};
  for (const job of JOBS) for (let i = 0; i < 1000; i++) {
    const age = job === "pupil" ? 6 + (i % 9) : 18 + (i % 47), group = /^(pupil|school_boy|student_aodai)$/.test(job) ? "child" : /^(retired|elder.*)$/.test(job) ? "elderly" : "working", key = `${job}:${i}`;
    // a child is known by its age, its group, going to school, or its body alone, whatever trade the seed drew
    for (const kid of [deriveSocialProfile({ id: key, job, age: 6 + (i % 12) }), deriveSocialProfile({ id: key, job, group: "child" }), ...["child", "school_boy", "student_aodai"].map((char) => deriveSocialProfile(key, { char }))]) {
      assert.ok(kid.child && kid.role === "hoc_sinh" && !kid.isSecurity, key);
      for (const type of [STIMULI.PUNCH, STIMULI.VEHICLE_IMPACT]) { assert.equal(does(kid, null, at(type, "n")), "flee", key); assert.equal(does(kid, null, at(type, "x", 9)), "flee", key); }
    }
    const p = deriveSocialProfile({ id: key, job, age, group }), act = does(p, null, at(STIMULI.PUNCH, "n"));
    if (p.isSecurity) { assert.equal(act, "part"); assert.equal(does(p, null, at(STIMULI.PUNCH, "x", 5)), "part", "a guard parts them"); }
    if (group === "working") { mean[job] = (mean[job] || 0) + p.traits.temper / 1000; if (!p.isSecurity) (fights[job] ||= []).push(act === "fight_back" ? 1 : 0); }
  }
  for (let i = 0; i < 200; i++) assert.ok(!deriveSocialProfile(`npc_${i}`, { char: "man" }).child, "a man's body is a man, whatever the seed drew");
  const M = Object.values(mean), F = Object.values(fights).map((a) => a.reduce((s, x) => s + x, 0) / a.length), wide = (a) => Math.max(...a) - Math.min(...a);
  assert.ok(M.length > 30 && wide(M) < 0.05, `temper by job: ${JSON.stringify(mean)}`); assert.ok(Math.min(...F) > 0.2, "grown-ups still do"); assert.ok(wide(F) < 0.12, `who fights back, by job: ${F}`);

  // the player's blow: the man goes down, the child beside him does not feel it
  const w = createSocialWorld({ region: "south" }), me = { id: "me", x: 0, y: 0, yaw: 0, speed: 0, vitals: createVitals() };
  syncBubble(w, me, [{ id: "npc_1", seed: 1, char: "child", x: 0.4, y: 1.3 }, { id: "npc_2", seed: 2, char: "man", x: -0.4, y: 1.3 }], [], 0);
  for (let t = 1000; t < 4000; t += 600) triggerPlayerMelee(w, me, t);
  const [kid, man] = ["npc_1", "npc_2"].map((id) => w.npcs.get(id)); assert.ok(man.vitals.hp < 100); assert.equal(kid.vitals.hp, 100); assert.equal(kid.vitals.state, "ok"); assert.ok(!w.ragdolls.has("npc_1"));
  // the superhero's blow, and what is no blow of his: a tank's
  const struck = (by) => { const S = { myId: "me", livingData: { world: w }, live: {} }, W = { surface: () => 0 }; w.ragdolls.clear(); for (const n of [kid, man]) n.vitals = createVitals();
    return createBlow(S, W, {}, { bikes: new Map(), near: () => [], meetPost() {}, touch() {}, now: () => 9000 })({ p: [0, 0, 1], J: 4000, r: 3, by }).map((o) => o.id); };
  assert.deepEqual(struck("hero"), ["npc_2"]); assert.deepEqual(struck("tank"), ["npc_1", "npc_2"]);
});
