import test from "node:test";
import assert from "node:assert/strict";
import { Group, Vector3 } from "../../../vendor/three/three.module.js";
import { buildGraph } from "../../../core/graph.js";
import {
  SIREN_RANGE_M,
  createPursuitState,
  computeBeaconState,
  computeSirenState,
  stepPursuit,
} from "./pursuit.js";
import { breach } from "./reminders.js";
import { createSocialWorld, syncBubble, stepSocialWorld, registerEjectedDriver, getPursuitSirenState } from "./bubble.js";
import { createVitals } from "./combat.js";
import { playerLayer, npcLayer } from "../pose.js";

function makeGridRoadGraph() {
  // 240m x 240m connected urban street grid with shared intersection vertices (DRIVEN classes <= 4)
  const roads = [
    [2, -120, -80, -80, -80, 0, -80, 80, -80, 120, -80],
    [2, -120, 0, -80, 0, 0, 0, 80, 0, 120, 0],
    [2, -120, 80, -80, 80, 0, 80, 80, 80, 120, 80],
    [2, -80, -120, -80, -80, -80, 0, -80, 80, -80, 120],
    [2, 0, -120, 0, -80, 0, 0, 0, 80, 0, 120],
    [2, 80, -120, 80, -80, 80, 0, 80, 80, 80, 120],
  ];
  return buildGraph(roads);
}

function makeRigCharacter() {
  const root = new Group();
  const mk = (name, parent, y = 0, x = 0) => {
    const g = new Group();
    g.name = name;
    g.position.set(x, y, 0);
    parent.add(g);
    return g;
  };
  const hips = mk("hips", root, 0.85);
  const spine = mk("spine", hips, 0.25);
  mk("head", spine, 0.45);
  for (const sd of ["L", "R"]) {
    const sx = sd === "L" ? 0.10 : -0.10;
    const t = mk("thigh_" + sd, hips, -0.05, sx);
    const s = mk("shin_" + sd, t, -0.37);
    mk("foot_" + sd, s, -0.37);
    const ua = mk("upperarm_" + sd, spine, 0.28, sx * 1.5);
    const fa = mk("forearm_" + sd, ua, -0.23);
    mk("hand_" + sd, fa, -0.22);
  }
  const ch = {};
  const layer = playerLayer({ object: root }, { hip: 0.85, ankle: 0.065, leg: [0.37, 0.37] });
  const npcLay = npcLayer({ object: root }, { hip: 0.85, ankle: 0.065, leg: [0.37, 0.37] });
  const undo = () => {
    if (ch.undo) {
      for (const [b, q, y] of ch.undo) {
        b.quaternion.copy(q);
        if (y !== null) b.position.y = y;
      }
      ch.undo = null;
    }
  };
  return { root, ch, layer, npcLay, undo };
}

/** The traffic's side of a call, on a script: 5 s after it is asked it stands at the kerb 6 m from there. */
function script() {
  const S = { t: 0, open: new Map(), asked: 0, homes: [] };
  return Object.assign(S, { call: (c) => { S.asked++; S.open.set(c.id, { ...c, from: S.t }); }, home: (id) => { S.homes.push(id); S.open.delete(id); }, calls: () => [...S.open.values()].map((c) => { const k = Math.max(0, 5 - (S.t - c.from)); return { id: c.id, at: k ? "way" : "there", a: 9, x: c.x - 6 - k * 12, y: c.y, h: 0, v: k ? 12 : 0 }; }) });
}

test("pursuit.js: one called motorbike comes, its officer gets off; it follows a player who goes on, and is sent on its way when the call is over", () => {
  const S = script(), ps = createPursuitState(), P = { x: 0, y: 0 }, npcs = [], step = (t, calling = true) => { S.t = t; return stepPursuit(ps, { service: S, calling, playerPos: P, npcs, now: t * 1000 }); };
  assert.equal(step(0).filter((e) => e.type === "pursuit_spawn").length, 1); step(1); assert.equal(ps.units.size, 1); assert.equal(ps.siren.active, true); assert.equal(ps.beacon.active, true);
  P.x = 40; step(3); assert.equal(S.asked, 2, "told where the player is now"); assert.equal(ps.units.size, 1);
  assert.ok(!step(7).length); const off = step(8.5).find((e) => e.type === "pursuit_dismount"); assert.ok(off && Math.hypot(off.x - 40, off.y) < 7); assert.equal(ps.siren.active, false, "quiet while it stands");
  const o = { id: "o", x: 36, y: 0, pursuitUnitId: off.unitId, dispatchedOfficer: true, door: { x: 34, y: -1 }, profile: { isOfficer: true }, vitals: { state: "ok" } }; npcs.push(o);
  step(9); assert.ok(o.dispatchedOfficer); step(10, false); step(10.1, false); assert.ok(!o.dispatchedOfficer && o.crewOf === off.unitId && o.crewTo === o.door, "back to the motorbike"); assert.equal(ps.units.size, 1, "it stands there till then");
  o.x = 34; o.y = -1; assert.equal(step(11, false)[0].type, "pursuit_aboard"); npcs.length = 0; step(11.1, false); assert.equal(ps.units.size, 0); assert.deepEqual(S.homes, [off.unitId]);
  assert.equal(stepPursuit(ps, { service: null, calling: true, now: 2e4 }).length, 0, "no traffic: nobody comes");
});

test("pursuit.js beacon alternates red/blue and spatial siren obeys active && closestDist < 85", () => {
  const b0 = computeBeaconState(0, true, 0);
  const b1 = computeBeaconState(220, true, 0);
  assert.equal(b0.redOn, true);
  assert.equal(b0.blueOn, false);
  assert.equal(b0.value, 1);
  assert.equal(b1.redOn, false);
  assert.equal(b1.blueOn, true);
  assert.equal(b1.value, -1);
  assert.equal(computeBeaconState(0, false).active, false);

  const unitsNear = [{ id: "u1", role: "police_moto", kind: "underbone", x: 30, y: 40, v: 12 }];
  const sNear = computeSirenState(unitsNear, { x: 0, y: 0 });
  assert.equal(sNear.active, true);
  assert.equal(sNear.closestDist, 50);
  assert.equal(sNear.audible, true);
  assert.ok(sNear.gain > 0 && sNear.emitters.length === 1);

  const unitsFar = [{ id: "u2", role: "police_truck", kind: "suv", x: SIREN_RANGE_M + 10, y: 0, v: 14 }];
  const sFar = computeSirenState(unitsFar, { x: 0, y: 0 });
  assert.equal(sFar.active, true);
  assert.equal(sFar.audible, false);
  assert.equal(sFar.gain, 0);

  assert.equal(computeSirenState([], { x: 0, y: 0 }).active, false);
});

test("bubble.js integrates pursuit.js vehicles, dismounted uniformed officers, and ambient sit_stool / npc_chat / hail_ride", () => {
  const g = makeGridRoadGraph();
  const world = createSocialWorld({ region: "south", graph: g });
  const player = { id: "me", x: 0, y: 0, yaw: 0, speed: 0, vitals: createVitals() };

  // Add a sidewalk stall + nearby standing cluster + roadside NPC
  world.stalls = [{ id: "st_pho", kind: "pho", x: 4, y: 12 }];
  const railNpcs = [
    { id: "patron_1", seed: 2, x: 4.5, y: 13.0, yaw: 0 },
    { id: "chat_a", seed: 3, x: -12, y: 12, yaw: 0, role: "tra_da" },
    { id: "chat_b", seed: 4, x: -10.5, y: 12, yaw: 0, role: "hang_rong" },
    { id: "hailer", seed: 5, x: 22, y: 3.5, yaw: 0 },
  ];
  syncBubble(world, player, railNpcs, [], 1000);
  world.npcs.get("hailer").hailingRide = true;

  const evAmbient = stepSocialWorld(world, player, 0.05, 1100, { graph: g });
  assert.equal(world.npcs.get("patron_1").npcAction, "sit_stool");
  assert.equal(world.npcs.get("patron_1").stoolGesture, "eat_meal");
  assert.equal(world.npcs.get("chat_a").npcAction, "npc_chat");
  assert.equal(world.npcs.get("chat_b").npcAction, "npc_chat");
  assert.equal(world.npcs.get("hailer").npcAction, "hail_ride");
  { // nobody hails or chats who still has something of theirs in the road, nor hails with a load on; once it is left for good they do again
    const h = world.npcs.get("hailer"), a = world.npcs.get("chat_a"), act = (n, o, key) => { const was = { load: n.load, bare: n.bare, hatPiece: n.hatPiece, holds: n.holds, rides: n.rides }; Object.assign(n, o); stepSocialWorld(world, player, 0, 1100, { graph: g }); assert.equal(n.npcAction, key, JSON.stringify(o)); Object.assign(n, was); };
    act(h, { load: { bare: true, hatPiece: {} } }, null); act(h, { bare: true, hatPiece: {} }, null); act(h, { load: { fetch: { k: null } } }, null); act(h, { holds: "prop_ganh" }, null); act(h, { rides: "ai_1" }, null); act(h, { bare: true, hatPiece: {}, hatLeft: true }, "hail_ride"); h.hatLeft = false;
    act(a, { load: { bare: true, hatPiece: {} } }, null); act(a, { holds: "prop_ganh" }, "npc_chat"); act(h, {}, "hail_ride");
  }
  assert.ok(evAmbient.some((e) => e.type === "chatter" && e.npcId === "chat_a"), "standing cluster emits contextual Vietnamese bubble");

  // Three breaches: the motorbike comes, its officer gets off, walks up and reminds the halted player; then they go
  for (const r of ["speed", "signal", "one_way"]) breach(world.reminders, r, 1200);
  assert.equal(world.reminders.calling, true);

  let gotDismount = false; const service = script();
  for (let i = 1; i <= 350; i++) {
    service.t = (1300 + i * 50) / 1000; const ev = stepSocialWorld(world, player, 0.05, 1300 + i * 50, { graph: g, service }); if (i === 60) { assert.equal(getPursuitSirenState(world).active, true); assert.equal(getPursuitSirenState(world).audible, true); }
    if (ev.some((e) => e.type === "pursuit_dismount")) {
      gotDismount = true;
      break;
    }
  }
  assert.equal(gotDismount, true, "bubble.js stepSocialWorld dismounted pursuit officers at intercept");
  const dismountedCops = [...world.npcs.values()].filter((n) => n.pursuitUnitId && n.char === "csgt" && n.profile?.isOfficer);
  assert.ok(dismountedCops.length >= 1, "dismounted officers added to world.npcs as uniformed police");
  let told = null, off = null, struck = false;
  for (let i = 0, now = 20000; i < 1200 && !told; i++, now += 50) {
    service.t = now / 1000; const ev = stepSocialWorld(world, player, 0.05, now, { graph: g, service });
    off = [...world.npcs.values()].find((n) => n.dispatchedOfficer) || off;
    struck ||= ev.some((e) => e.type === "npc_strike_player" || e.type === "npc_attack_start");
    told = ev.find((e) => e.type === "reminded") && { d: Math.hypot(off.x - player.x, off.y - player.y) };
  }
  assert.ok(told && told.d < 4 && told.d > 0.6, `reminded by an officer standing there (${told?.d})`);
  assert.equal(struck, false, "nobody is hit"); assert.equal(player.vitals.hp, 100); assert.deepEqual([player.x, player.y], [0, 0], "nor moved");
  assert.equal(world.pursuit.units.size, 1); assert.ok(world.npcs.has(off.id), "they do not vanish");
  for (let now = 90000; now < 105000; now += 50) stepSocialWorld(world, player, 0.05, now, { graph: g, service });
  assert.equal(world.pursuit.units.size, 0); assert.ok(!world.npcs.has(off.id), "on the motorbike again, and away"); assert.equal(service.homes.length, 1);
});

test("pose.js differentiates 2-wheeler vs 4-wheeler entry/exit and supports sit_stool, hail_ride, and npc_chat", () => {
  const wp = (root, name) => {
    root.updateMatrixWorld(true);
    return root.getObjectByName(name).getWorldPosition(new Vector3());
  };

  // 1. mount_bike / dismount_bike vs enter_car / exit_car / pull_car are anatomically distinct
  {
    const { root, ch, layer, undo } = makeRigCharacter();
    layer.st.pose = null;
    layer.st.living = { hijackPhase: "mount_bike", hijackT: 0.5 };
    layer(ch, 1 / 30);
    const bikeThighZ = root.getObjectByName("thigh_R").quaternion.z;
    const bikeHipY = root.getObjectByName("hips").position.y;
    undo();

    layer.st.living = { hijackPhase: "dismount_bike", hijackT: 0.45 };
    layer(ch, 1 / 30);
    assert.ok(Math.abs(root.getObjectByName("thigh_R").quaternion.z) > 0.25, "dismount_bike swings leg over saddle");
    undo();

    // enter_car phase 1 (0.20): reaches to door handle (~0.95m), distinct from bike leg swing
    layer.st.living = { hijackPhase: "enter_car", hijackT: 0.20 };
    layer(ch, 1 / 30);
    const carP1UaL = root.getObjectByName("upperarm_L").quaternion.x;
    const carP1ThighZ = root.getObjectByName("thigh_R").quaternion.z;
    assert.ok(Math.abs(carP1UaL) > 0.2, "enter_car early phase reaches for door handle");
    assert.ok(Math.abs(bikeThighZ) > Math.abs(carP1ThighZ) + 0.15, "mount_bike leg swing is distinct from enter_car door reach");
    undo();

    // enter_car phase 3 (0.80): torso ducks and hips drop into cabin
    layer.st.living = { hijackPhase: "enter_car", hijackT: 0.80 };
    layer(ch, 1 / 30);
    const carDuckHipY = root.getObjectByName("hips").position.y;
    assert.ok(carDuckHipY < bikeHipY - 0.18, `enter_car ducks hips lower than mount_bike (${carDuckHipY.toFixed(2)} < ${bikeHipY.toFixed(2)})`);
    undo();

    layer.st.living = { hijackPhase: "exit_car", hijackT: 0.25 };
    layer(ch, 1 / 30);
    assert.ok(root.getObjectByName("hips").position.y < 0.72, "exit_car starts low inside cabin before rising");
    undo();

    layer.st.living = { hijackPhase: "pull_car", hijackT: 0.2 };
    layer(ch, 1 / 30);
    assert.ok(Math.abs(root.getObjectByName("upperarm_L").quaternion.x) > 0.2, "pull_car opens door before yanking driver");
    undo();
  }

  // 2. sit_stool: ~95 deg knee flexion at 0.30m stool height + forward lean + chopsticks/cup gesture
  {
    const { root, ch, npcLay, undo } = makeRigCharacter();
    for (let i = 0; i < 8; i++) {
      npcLay.st.pose = null;
      npcLay.st.living = { npcAction: "sit_stool", stoolGesture: "sip_tea" };
      npcLay(ch, 1 / 20);
      if (i < 7) undo();
    }
    const hipY = root.getObjectByName("hips").position.y;
    const shX = root.getObjectByName("shin_L").quaternion.x;
    const thX = root.getObjectByName("thigh_L").quaternion.x;
    assert.ok(hipY > 0.25 && hipY < 0.50, `sit_stool places hips near 0.30m stool height (y=${hipY.toFixed(2)})`);
    assert.ok(thX < -0.45 && shX > 0.50, `sit_stool bends thighs and shins into ~95 deg seated knees (thX=${thX.toFixed(2)}, shX=${shX.toFixed(2)})`);
    assert.ok(root.getObjectByName("spine").quaternion.x > 0.05, "sit_stool leans torso slightly forward");
    undo();
  }

  // 3. hail_ride: raised right arm wave (~1.9m reach)
  {
    const { root, ch, npcLay, undo } = makeRigCharacter();
    for (let i = 0; i < 10; i++) {
      npcLay.st.pose = null;
      npcLay.st.living = { npcAction: "hail_ride" };
      npcLay(ch, 1 / 20);
      if (i < 9) undo();
    }
    const handR = wp(root, "hand_R");
    const head = wp(root, "head");
    assert.ok(handR.y > head.y + 0.10, `hail_ride raises hand_R well above head (~1.8-1.9m) (handR.y=${handR.y.toFixed(2)}, head.y=${head.y.toFixed(2)})`);
    undo();
  }

  // 4. npc_chat: upper-body yaw + alternating hand gestures
  {
    const { root, ch, npcLay, undo } = makeRigCharacter();
    for (let i = 0; i < 8; i++) {
      npcLay.st.pose = null;
      npcLay.st.living = { npcAction: "npc_chat", chatPhase: 1.0 };
      npcLay(ch, 1 / 20);
      if (i < 7) undo();
    }
    const spY = Math.abs(root.getObjectByName("spine").quaternion.y);
    const faR = Math.abs(root.getObjectByName("forearm_R").quaternion.x);
    const faL = Math.abs(root.getObjectByName("forearm_L").quaternion.x);
    assert.ok(spY > 0.01 && (faR > 0.15 || faL > 0.15), "npc_chat animates conversational torso yaw and hand gestures");
    undo();
  }
});

test("bubble.js enforces >=1.25m player separation, pushes <0.85m standing NPCs away, and avoids env.solid / env.obst tree trunks", () => {
  const g = makeGridRoadGraph();
  const world = createSocialWorld({ region: "south", graph: g });
  const player = { id: "me", x: 10, y: 5, yaw: 0, speed: 0, vitals: createVitals() };
  const trunk = { x: 20, y: 5, r: 0.65 };
  const solid = (x, y, r = 0.4) => Math.hypot(x - trunk.x, y - trunk.y) < trunk.r + r;

  // 1. Dynamic ejected driver spawned right on player -> nudged >= 1.25m away
  const ej = registerEjectedDriver(world, {
    id: "ej_close", x: 10.2, y: 5.1, yaw: 0, playerPos: player, solid, now: 1000,
  });
  assert.ok(Math.hypot(ej.x - player.x, ej.y - player.y) >= 1.24, "dynamic driver respects >=1.25m player separation");

  // 2. Standing NPC within 0.85m of player -> gently pushed away over steps
  //    NPC placed on tree trunk -> nudged clear of env.solid & env.obst
  syncBubble(world, player, [
    { id: "too_close", seed: 1, x: 10.25, y: 5.0, yaw: 0 },
    { id: "on_trunk", seed: 2, x: 20.0, y: 5.0, yaw: 0 },
    { id: "huddle_a", seed: 3, x: 10.6, y: 5.2, yaw: 0, role: "tra_da" },
    { id: "huddle_b", seed: 4, x: 12.2, y: 5.2, yaw: 0, role: "hang_rong" },
  ], [], 1100);
  world.npcs.get("on_trunk").hailingRide = true;

  for (let i = 0; i < 4; i++) {
    stepSocialWorld(world, player, 0.05, 1150 + i * 50, { graph: g, solid, obst: [trunk] });
  }
  const nClose = world.npcs.get("too_close");
  assert.ok(Math.hypot(nClose.x - player.x, nClose.y - player.y) >= 0.84, `standing NPC pushed out of <0.85m (${Math.hypot(nClose.x - player.x, nClose.y - player.y).toFixed(2)}m)`);
  const nTrunk = world.npcs.get("on_trunk");
  assert.ok(!solid(nTrunk.x, nTrunk.y, 0.35), "hailed/standing NPC avoids env.solid/env.obst tree trunk");
  const nHuddle = world.npcs.get("huddle_a");
  if (nHuddle.npcAction === "npc_chat") {
    assert.ok(Math.hypot(nHuddle.x - player.x, nHuddle.y - player.y) >= 1.24, "huddled npc_chat maintains >=1.25m separation from player");
  }
});
