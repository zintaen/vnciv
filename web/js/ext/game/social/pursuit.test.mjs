import test from "node:test";
import assert from "node:assert/strict";
import { Group, Vector3 } from "../../../vendor/three/three.module.js";
import { buildGraph } from "../../../core/graph.js";
import { decodeRoads, DRIVEN } from "../../../core/roads.js";
import { desiredResponderPlan, pursuitVehicleCounts, addOffense, createWantedState } from "./wanted.js";
import {
  PURSUIT_SPECS,
  INTERCEPT_MIN_M,
  INTERCEPT_MAX_M,
  SIREN_RANGE_M,
  createPursuitState,
  findPursuitRoute,
  nearestRoadPoint,
  computeBeaconState,
  computeSirenState,
  stepPursuit,
  getPursuitRenderList,
} from "./pursuit.js";
import { createSocialWorld, syncBubble, stepSocialWorld, registerEjectedDriver, getPursuitVehicles, getPursuitSirenState } from "./bubble.js";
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

test("wanted.js pursuitVehicleCounts matches desiredResponderPlan at 3-4 stars", () => {
  assert.deepEqual(pursuitVehicleCounts(0), { police_moto: 0, police_truck: 0, total: 0 });
  assert.deepEqual(pursuitVehicleCounts(1), { police_moto: 0, police_truck: 0, total: 0 });
  assert.deepEqual(pursuitVehicleCounts(2), { police_moto: 0, police_truck: 0, total: 0 });

  const p3 = desiredResponderPlan(3);
  assert.equal(p3.moto, 2);
  assert.equal(p3.patrol_car, 2);
  assert.deepEqual(pursuitVehicleCounts(3), { police_moto: 2, police_truck: 2, total: 4 });

  const p4 = desiredResponderPlan(4);
  assert.equal(p4.moto, 3);
  assert.equal(p4.patrol_car, 3);
  assert.deepEqual(pursuitVehicleCounts(4), { police_moto: 3, police_truck: 3, total: 6 });
});

test("pursuit.js road-graph pathfinding respects DRIVEN topology, oneway edges, and turn restrictions", () => {
  // Core roads document with one-way edge 0->1->2 and alternate two-way edge 0->3->2
  const doc = {
    strings: ["Lê Lợi", "Nguyễn Huệ"],
    nodes: [0, 0, 50, 0, 100, 0, 50, 50],
    ways: [
      [1, 2, 1, 1, 1, 0, 50, 50, 0, 0, 0, 0, -1, -1], // oneway a->b (flags=1)
      [2, 2, 0, 2, 1, 1, 50, 50, 50, 0, 0, 1, -1, -1], // two-way (flags=0)
    ],
    edges: [
      [0, 1, 0], // edge 0: 0->1 oneway
      [1, 2, 0], // edge 1: 1->2 oneway
      [0, 3, 1], // edge 2: 0<->3
      [3, 2, 1], // edge 3: 3<->2
    ],
    ctrl: [],
    restrictions: [],
    signs: [],
    plates: [],
  };
  const core = decodeRoads(doc, DRIVEN);
  const g = buildGraph([], { core });

  // From node 2 back to node 0 cannot go backwards on oneway edges 1, 0 -> must route 2 -> 3 -> 0
  const backRoute = findPursuitRoute(g, 2, 0, { group: "car" });
  assert.ok(Array.isArray(backRoute) && backRoute.length === 2);
  assert.equal(backRoute[0].e.id, 3);
  assert.equal(backRoute[0].dir, -1);
  assert.equal(backRoute[1].e.id, 2);
  assert.equal(backRoute[1].dir, -1);

  // Forward 0 -> 2 uses legal oneway path
  const fwdRoute = findPursuitRoute(g, 0, 2, { group: "bike" });
  assert.ok(fwdRoute && fwdRoute.length === 2);
  assert.equal(fwdRoute[0].e.id, 0);
  assert.equal(fwdRoute[1].e.id, 1);

  const np = nearestRoadPoint(g, 50, 4, 20);
  assert.ok(np && np.e.id <= 1 && np.d <= 5);
});

test("pursuit.js spawns 3-star (2+2) and 4-star (3+3) vehicles with correct variants, intercepts in 8-12m, and dismounts police", () => {
  const g = makeGridRoadGraph();
  const ps = createPursuitState();
  const player = { x: 0, y: 0 };

  // 3 stars -> 2 police_moto (underbone/police_moto) + 2 police_truck (suv/police)
  const ev3 = stepPursuit(ps, { graph: g, stars: 3, playerPos: player, dt: 0.05, now: 1000 });
  assert.equal(ps.units.size, 4);
  const list3 = getPursuitRenderList(ps, 1000);
  assert.equal(list3.filter((u) => u.kind === "underbone" && u.variant === "police_moto").length, 2);
  assert.equal(list3.filter((u) => u.kind === "suv" && u.variant === "police").length, 2);
  assert.equal(ev3.filter((e) => e.type === "pursuit_spawn").length, 4);

  // Escalate to 4 stars -> 3 police_moto + 3 police_truck
  stepPursuit(ps, { graph: g, stars: 4, playerPos: player, dt: 0.05, now: 1200 });
  assert.equal(ps.units.size, 6);
  const list4 = getPursuitRenderList(ps, 1200);
  assert.equal(list4.filter((u) => u.role === "police_moto").length, 3);
  assert.equal(list4.filter((u) => u.role === "police_truck").length, 3);

  // Simulate pursuit until at least one unit enters intercept radius (8-12m), stops at kerb, and dismounts officers
  let dismountedEv = null;
  for (let i = 1; i <= 400; i++) {
    const ev = stepPursuit(ps, { graph: g, stars: 4, playerPos: player, dt: 0.05, now: 1200 + i * 50 });
    const dEv = ev.find((e) => e.type === "pursuit_dismount");
    if (dEv) {
      dismountedEv = dEv;
      break;
    }
  }
  assert.ok(dismountedEv, "a pursuit vehicle navigated road graph into intercept radius and dismounted");
  const uIntercepted = ps.units.get(dismountedEv.unitId);
  assert.equal(uIntercepted.state, "intercepted");
  assert.equal(uIntercepted.v, 0);
  const distToPlayer = Math.hypot(uIntercepted.x - player.x, uIntercepted.y - player.y);
  assert.ok(
    distToPlayer <= PURSUIT_SPECS[uIntercepted.role].interceptRadius + 2.0 && distToPlayer >= PURSUIT_SPECS[uIntercepted.role].stopRadius - 0.5,
    `intercepted at safe kerb distance ${distToPlayer.toFixed(2)}m (intercept range ${INTERCEPT_MIN_M}-${INTERCEPT_MAX_M}m)`,
  );
  assert.equal(dismountedEv.officers.length, PURSUIT_SPECS[uIntercepted.role].crewCount);
  assert.equal(dismountedEv.officers[0].char, "police");
  assert.equal(dismountedEv.officers[0].hat, "hat_police");

  // De-escalate to 2 stars -> pursuit vehicles despawn cleanly
  const evClear = stepPursuit(ps, { graph: g, stars: 2, playerPos: player, dt: 0.05, now: 30000 });
  assert.equal(ps.units.size, 0);
  assert.equal(evClear.filter((e) => e.type === "pursuit_despawn").length, 6);
  assert.equal(ps.siren.active, false);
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
  const sNear = computeSirenState(unitsNear, { x: 0, y: 0 }, 3);
  assert.equal(sNear.active, true);
  assert.equal(sNear.closestDist, 50);
  assert.equal(sNear.audible, true);
  assert.ok(sNear.gain > 0 && sNear.emitters.length === 1);

  const unitsFar = [{ id: "u2", role: "police_truck", kind: "suv", x: SIREN_RANGE_M + 10, y: 0, v: 14 }];
  const sFar = computeSirenState(unitsFar, { x: 0, y: 0 }, 4);
  assert.equal(sFar.active, true);
  assert.equal(sFar.audible, false);
  assert.equal(sFar.gain, 0);

  const sLowStar = computeSirenState(unitsNear, { x: 0, y: 0 }, 2);
  assert.equal(sLowStar.active, false);
  assert.equal(sLowStar.audible, false);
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
  assert.ok(evAmbient.some((e) => e.type === "chatter" && e.npcId === "chat_a"), "standing cluster emits contextual Vietnamese bubble");

  // Raise wanted to 3 stars -> pursuit vehicles spawn and dismount officers into world.npcs
  const w3 = createWantedState();
  addOffense(w3, "VEHICLE_EXPLOSION", 1200, player);
  addOffense(w3, "HIT_OFFICER", 1200, player);
  world.wanted = w3;
  assert.ok(world.wanted.stars >= 3);

  let gotDismount = false;
  for (let i = 1; i <= 350; i++) {
    const ev = stepSocialWorld(world, player, 0.05, 1300 + i * 50, { graph: g });
    if (ev.some((e) => e.type === "pursuit_dismount")) {
      gotDismount = true;
      break;
    }
  }
  assert.equal(gotDismount, true, "bubble.js stepSocialWorld dismounted pursuit officers at intercept");
  assert.ok(getPursuitVehicles(world, 5000).length >= 4);
  assert.equal(getPursuitSirenState(world).active, true);
  assert.equal(getPursuitSirenState(world).audible, true);
  const dismountedCops = [...world.npcs.values()].filter((n) => n.pursuitUnitId && n.char === "police" && n.profile?.isOfficer);
  assert.ok(dismountedCops.length >= 1, "dismounted officers added to world.npcs as uniformed police");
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
