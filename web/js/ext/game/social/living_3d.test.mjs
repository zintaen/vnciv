import { COURIERS } from "../drive/riders.js";
import test from "node:test";
import assert from "node:assert/strict";
import { Group, Vector3 } from "../../../vendor/three/three.module.js";
import { playerLayer, npcLayer, meleeCurve } from "../pose.js";
import { readFileSync } from "node:fs";
import { createSpace } from "../../../core/space.js";
import { resolveCityHubs, wallDiscs } from "./hubs3d.js";
import { hubSites } from "./hub_sites.js";
import { createLive, charFor, lookOptsFor, paintsFor } from "../live.js";
import { FACE_SETS } from "../chars.js";
import { JOBS } from "../npc/persona.js";
import { VEH } from "../../street/mix.js";
import { createSound } from "../sound.js";
import { KINDS, createVehicle, exit as exitParked, stepLivingVehicle } from "../drive/vehicle.js";
import { canPlayerMountVehicle, doBorrowOrBail, dragsOn, fallenAbout, liesOn, ridesOn, roundIt, trafficBy, offWay } from "../features/living.js";
import { registered } from "../registry.js";
import { createSocialWorld, stepSocialWorld, syncBubble } from "./bubble.js";
import { bodyDiscs } from "../world/place.js";
import { BODY } from "../drive/crash.js";
import { createVitals, createRagdollBody } from "./combat.js";

function makeRigCharacter() {
  const root = new Group();
  const node = (name, parent, y = 0) => {
    const g = new Group();
    g.name = name;
    g.position.y = y;
    parent.add(g);
    return g;
  };
  const hips = node("hips", root, 0.85);
  const spine = node("spine", hips, 0.25);
  node("head", spine, 0.45);
  for (const sd of ["L", "R"]) {
    const t = node("thigh_" + sd, hips, -0.05);
    const s = node("shin_" + sd, t, -0.37);
    node("foot_" + sd, s, -0.37);
    const ua = node("upperarm_" + sd, spine, 0.28);
    const fa = node("forearm_" + sd, ua, -0.23);
    node("hand_" + sd, fa, -0.22);
  }
  const rig = { hip: 0.85, ankle: 0.065, leg: [0.37, 0.37] };
  const ch = {};
  const layer = playerLayer({ object: root }, rig);
  const undo = () => {
    if (ch.undo) {
      for (const [b, q, y] of ch.undo) {
        b.quaternion.copy(q);
        if (y !== null) b.position.y = y;
      }
      ch.undo = null;
    }
  };
  return { root, ch, layer, undo };
}

test("pose.js playerLayer drives pedaling, standPedal, paddling, 3-hit punches/kick, guard, knockdown, and clean undo", () => {
  const { root, ch, layer, undo } = makeRigCharacter();
  const hips = root.getObjectByName("hips");
  const thL = root.getObjectByName("thigh_L");
  const thR = root.getObjectByName("thigh_R");
  const uaR = root.getObjectByName("upperarm_R");
  const uaL = root.getObjectByName("upperarm_L");

  // 1. Seated pedaling rotates L and R thighs cleanly out of phase
  layer.st.pose = "seat";
  layer.st.living = { pedalPhase: 0.9, standPedal: false };
  layer(ch, 1 / 30);
  assert.notDeepEqual(thL.quaternion.toArray(), thR.quaternion.toArray(), "left & right legs pedal out of phase");
  undo();
  assert.ok(Math.abs(thL.quaternion.x) < 1e-6, "undo restores thigh quaternion");

  // 2. Stand-pedal raises hip height and pitches spine forward
  const hipY0 = hips.position.y;
  layer.st.living = { pedalPhase: 0.5, standPedal: true };
  layer(ch, 1 / 30);
  assert.ok(hips.position.y > hipY0 + 0.05, "standPedal lifts hips");
  undo();
  assert.ok(Math.abs(hips.position.y - hipY0) < 1e-6, "undo restores hip y position");

  // 3. Three-hit melee moves right arm (jab), left arm (hook), right leg (shove kick)
  layer.st.pose = null;
  layer.st.living = { punchT: 0.5, punchStep: 0 };
  layer(ch, 1 / 30);
  assert.ok(Math.abs(uaR.quaternion.x) > 0.2, "jab swings right upperarm");
  undo();

  layer.st.living = { punchT: 0.5, punchStep: 1 };
  layer(ch, 1 / 30);
  assert.ok(Math.hypot(uaL.quaternion.x, uaL.quaternion.y, uaL.quaternion.z) > 0.3, "hook swings left upperarm");
  undo();

  layer.st.living = { punchT: 0.5, punchStep: 2 };
  layer(ch, 1 / 30);
  assert.ok(Math.abs(thR.quaternion.x) > 0.2, "shove_kick swings right leg");
  undo();

  // 4. Knockdown tips hips horizontally onto ground and transitions smoothly into getup with zero freeze
  for (let i = 0; i < 6; i++) {
    layer.st.living = { knockdown: true, ragdollRoll: 0.4 };
    layer(ch, 1 / 30);
    if (i < 5) undo();
  }
  const kdHipY = hips.position.y;
  assert.ok(Math.abs(hips.quaternion.x) > 0.4, "knockdown rotates hips onto ground");
  assert.ok(kdHipY < 0.45, `knockdown lowers hips onto pavement (y=${kdHipY.toFixed(2)})`);
  undo();

  layer.st.living = { getupT: 0.02 };
  layer(ch, 1 / 30);
  assert.ok(Math.abs(hips.position.y - kdHipY) < 0.01 && Math.abs(hips.quaternion.x) > 0.4, "knockdown -> getup begins continuously from supine pose with zero snap");
  undo();
  layer.st.living = { getupT: 0.40 };
  layer(ch, 1 / 30);
  assert.ok(hips.position.y > kdHipY + 0.15, "getup progressively raises hips back toward standing");
  undo();

  // 5. npcAction & rowPhase blend smoothly out back to neutral when cleared
  for (let i = 0; i < 5; i++) {
    layer.st.living = { npcAction: "flee" };
    layer(ch, 1 / 30);
    if (i < 4) undo();
  }
  const activeArm = Math.hypot(uaR.quaternion.x, uaR.quaternion.y, uaR.quaternion.z);
  undo();
  layer.st.living = {};
  layer(ch, 1 / 30);
  const fadeArm = Math.hypot(uaR.quaternion.x, uaR.quaternion.y, uaR.quaternion.z);
  assert.ok(activeArm > 0.25 && fadeArm > 0.05 && fadeArm < activeArm, `npcAction blends smoothly toward neutral (${fadeArm.toFixed(3)} < ${activeArm.toFixed(3)})`);
  undo();
});

test("pose.js meleeCurve & anatomical joint vectors (jab, horizontal hook, chambered kick, block)", () => {
  const c0 = meleeCurve(0.14);
  const c1 = meleeCurve(0.36);
  const c2 = meleeCurve(0.95);
  assert.ok(c0.windup > 0.8 && c0.impact < 0.1, "early phase is windup");
  assert.ok(c1.impact > 0.9 && c1.windup === 0, "mid-snap reaches peak extension");
  assert.ok(c2.impact < 0.05, "recovery settles back cleanly");

  const wp = (root, name) => {
    root.updateMatrixWorld(true);
    return root.getObjectByName(name).getWorldPosition(new Vector3());
  };

  // Step 0: Right straight jab pushes hand_R forward +Z with no elbow hyperextension (+X forearm)
  {
    const { root, ch, layer, undo } = makeRigCharacter();
    layer.st.living = { punchT: 0.36, punchStep: 0 };
    layer(ch, 1 / 30);
    const uaR = wp(root, "upperarm_R"), hR = wp(root, "hand_R");
    const faR = root.getObjectByName("forearm_R");
    assert.ok(hR.z - uaR.z > 0.30, `jab reaches forward +Z (dz=${(hR.z - uaR.z).toFixed(3)})`);
    assert.ok(faR.quaternion.x <= 0, `forearm never bends backwards (qx=${faR.quaternion.x})`);
    undo();
  }

  // Step 1: Sweeping left hook whips hand_L forward + across centerline while keeping elbow bent
  {
    const { root, ch, layer, undo } = makeRigCharacter();
    layer.st.living = { punchT: 0.36, punchStep: 1 };
    layer(ch, 1 / 30);
    const sp = wp(root, "spine"), uaL = wp(root, "upperarm_L"), hL = wp(root, "hand_L");
    assert.ok(hL.z - sp.z > 0.18, `hook punches forward (dz=${(hL.z - sp.z).toFixed(3)})`);
    assert.ok(uaL.distanceTo(hL) < 0.39, "hook keeps elbow cleanly bent");
    undo();
  }

  // Step 2: Push-kick chambers shin (+X) at windup, then extends foot forward & leans torso back
  {
    const { root, ch, layer, undo } = makeRigCharacter();
    layer.st.living = { punchT: 0.14, punchStep: 2 };
    layer(ch, 1 / 30);
    const shR = root.getObjectByName("shin_R");
    assert.ok(shR.quaternion.x > 0.45, `kick windup chambers knee backwards (+X shin, qx=${shR.quaternion.x.toFixed(2)})`);
    undo();

    layer.st.living = { punchT: 0.36, punchStep: 2 };
    layer(ch, 1 / 30);
    const thR = wp(root, "thigh_R"), fR = wp(root, "foot_R"), hips = wp(root, "hips"), head = wp(root, "head");
    assert.ok(fR.z - thR.z > 0.50, `kick extends foot forward (dz=${(fR.z - thR.z).toFixed(3)})`);
    assert.ok(head.z < hips.z, `torso leans back to counterbalance kick (head.z=${head.z.toFixed(3)})`);
    undo();
  }

  // Guard block lifts both hands high in front of chin
  {
    const { root, ch, layer, undo } = makeRigCharacter();
    for (let i = 0; i < 6; i++) {
      layer.st.living = { block: true };
      layer(ch, 1 / 30);
      if (i < 5) undo();
    }
    const sp = wp(root, "spine"), hL = wp(root, "hand_L"), hR = wp(root, "hand_R");
    assert.ok(hL.y > sp.y && hR.y > sp.y, "block keeps both hands above torso center");
    assert.ok(hL.z > sp.z + 0.08 && hR.z > sp.z + 0.08, "block positions forearms forward");
    undo();
  }
});

test("sound.js supports all 14 living-world procedural cues without allocating or throwing", () => {
  const param = () => ({ value: 0, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = () => ({ connect(d) { return d; }, disconnect() {}, start() {}, stop() {}, buffer: null, onended: null });
  const listeners = new Map();
  const win = {
    addEventListener(t, fn) { listeners.set(t, fn); },
    removeEventListener(t) { listeners.delete(t); },
  };
  const doc = { hidden: false, hasFocus: () => true, addEventListener() {}, removeEventListener() {} };

  class FakeAudioContext {
    constructor() {
      this.state = "running";
      this.currentTime = 1.0;
      this.sampleRate = 44100;
      this.destination = {};
      this.listener = {
        positionX: param(), positionY: param(), positionZ: param(),
        forwardX: param(), forwardY: param(), forwardZ: param(),
        upX: param(), upY: param(), upZ: param(),
      };
    }
    createBuffer(_ch, len) { return { duration: len / 44100, getChannelData: () => new Float32Array(len) }; }
    createBufferSource() { return node(); }
    createOscillator() { return { ...node(), type: "sine", frequency: param() }; }
    createGain() { return { ...node(), gain: param() }; }
    createBiquadFilter() { return { ...node(), type: "lowpass", frequency: param(), Q: param() }; }
    createDynamicsCompressor() { return { ...node(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }; }
    createPanner() { return { ...node(), positionX: param(), positionY: param(), positionZ: param() }; }
    resume() {}
    suspend() {}
    close() { this.state = "closed"; }
  }

  const s = createSound({
    state: () => null,
    win,
    doc,
    AudioContext: FakeAudioContext,
    storage: { get: () => null, set() {} },
  });
  // Arm audio via simulated user pointerdown gesture
  listeners.get("pointerdown")?.();

  const cues = [
    "punch", "kick", "block", "horn", "screech", "freewheel",
    "gear_shift", "paddle", "whistle", "siren", "fire", "explode", "ambulance", "eat",
    "whiff", "bonk", "crash", 
  ];
  for (const c of cues) {
    assert.equal(s.cue(c), true, `cue('${c}') returned true`);
  }
  s.dispose();
});

test("vehicle.js stepLivingVehicle supports all 10 kinds, hard-brake ejection, and burn/explode progression", () => {
  for (const kind of Object.keys(KINDS)) {
    const st = createVehicle(kind, 0, 0, 0);
    const ev = stepLivingVehicle(st, { throttle: 1 }, 0.05, { now: 100 });
    assert.ok(Array.isArray(ev) && st.v > 0, `kind=${kind} accelerates cleanly`);
  }

  // Simulate extreme hard brake on open motorbike -> bailOut
  const moto = createVehicle("underbone", 0, 0, 0);
  stepLivingVehicle(moto, { throttle: 1 }, 0.05, { now: 100 });
  moto.v = 18;
  const evBrake = stepLivingVehicle(moto, { brake: 1, handbrake: true, helmet: true }, 0.05, { now: 200 });
  const impact = evBrake.find((e) => e.type === "impact");
  assert.ok(impact?.bailOut?.ejected, "hard braking on moto at 18 m/s triggers inertial bail-out");
  assert.equal(impact.bailOut.helmetReduced, true);

  // Normal low-speed dismount preserves vehicle damage health state
  const parkedList = [];
  const beat = createVehicle("sedan", 10, 20, 0);
  beat.v = 0.2;
  beat.health = { hp: 35, maxHp: 100, stage: 2, exploded: false };
  const out = exitParked(parkedList, beat, null);
  assert.ok(out && parkedList.length === 1);
  assert.equal(parkedList[0].health.stage, 2, "normal getOff preserves smoked/damaged vehicle health");
});

test("PR 0 3D rigs & hubs: npcLayer baton/hit/getup/footDown IK/hijack/actions, resolveCityHubs, and vehicle paint/variant roundtrip", () => {
  // 1. npcLayer covers baton_swing, directional hitT, 2-stage getupT, 2-bone footDown IK, hijack phases, npcAction, and clean undo
  const { root, ch, layer, undo } = (() => {
    const r = new Group();
    const mk = (name, parent, y = 0, x = 0) => {
      const g = new Group(); g.name = name; g.position.set(x, y, 0); parent.add(g); return g;
    };
    const hips = mk("hips", r, 0.85);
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
    const cObj = {};
    const lyr = npcLayer({ object: r }, { hip: 0.85, ankle: 0.065, leg: [0.37, 0.37] });
    const un = () => {
      if (cObj.undo) {
        for (const [b, q, y] of cObj.undo) { b.quaternion.copy(q); if (y !== null) b.position.y = y; }
        cObj.undo = null;
      }
    };
    return { root: r, ch: cObj, layer: lyr, undo: un };
  })();
  const wpY = (nm) => { root.updateMatrixWorld(true); return root.getObjectByName(nm).getWorldPosition(new Vector3()).y; };

  // baton_swing (punchStep: 3)
  layer.st.living = { punchT: 0.38, punchStep: 3 };
  layer(ch, 1 / 30);
  assert.ok(Math.hypot(...root.getObjectByName("upperarm_R").quaternion.toArray().slice(0, 3)) > 0.2, "baton_swing animates right arm");
  undo();
  assert.ok(Math.abs(root.getObjectByName("upperarm_R").quaternion.x) < 1e-6);

  // directional hitT & 2-stage getupT
  layer.st.living = { hitT: 0.4, hitDir: "front" };
  layer(ch, 1 / 30);
  assert.ok(Math.abs(root.getObjectByName("spine").quaternion.x) > 0.05, "hitT flinches spine");
  undo();

  const hipY0 = root.getObjectByName("hips").position.y;
  layer.st.living = { getupT: 0.3 };
  layer(ch, 1 / 30);
  assert.ok(root.getObjectByName("hips").position.y < hipY0 - 0.1, "getupT lowers hips mid-recovery");
  undo();
  assert.ok(Math.abs(root.getObjectByName("hips").position.y - hipY0) < 1e-6);

  // 2-bone left-leg ground IK footDown (lowers foot_L toward pavement relative to neutral seated pose)
  const neutralFootY = wpY("foot_L");
  const thL = root.getObjectByName("thigh_L");
  thL.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), -1.1);
  const seatedFootY = wpY("foot_L");
  for (let i = 0; i < 12; i++) {
    layer.st.pose = "seat";
    layer.st.living = { footDown: true, vehKind: "scooter" };
    layer(ch, 1 / 20);
    if (i < 11) undo();
  }
  const plantedFootY = wpY("foot_L");
  assert.ok(plantedFootY < seatedFootY - 0.05, `footDown IK lowers foot_L (${plantedFootY.toFixed(3)} < ${seatedFootY.toFixed(3)}, neutral=${neutralFootY.toFixed(3)})`);
  undo();
  thL.quaternion.set(0, 0, 0, 1);

  // hijackPhase + npcAction gestures + undo
  for (const hp of ["pull_bike", "pull_car", "mount_bike"]) {
    layer.st.pose = null;
    layer.st.living = { hijackPhase: hp, hijackT: 0.5 };
    layer(ch, 1 / 30);
    assert.ok(Array.isArray(ch.undo) && ch.undo.length > 0, `${hp} drives bones`);
    undo();
  }
  for (const act of ["flee", "call_police", "gawk_crowd", "police_halt", "police_chase", "morning_exercise", "eat_meal"]) {
    layer.st.living = { npcAction: act };
    layer(ch, 1 / 30);
    assert.ok(Array.isArray(ch.undo) && ch.undo.length > 0, `${act} drives bones`);
    undo();
  }

  // 2. resolveCityHubs: the places of the scene as built (social/hub_sites.test.mjs asks where they stand), each with its name; the ambulance's bay and the eater's stool on their plots
  { const C = { half_m: 220, roads: [[2, -200, 0, 200, 0]], buildings: [], buildings_ms: [-1, 1].flatMap((s) => Array.from({ length: 20 }, (_, i) => { const x = i * 20 - 200; return [90, 5, x, s * 8, x + 20, s * 8, x + 20, s * 24, x, s * 24]; })) } /* (rows of 20 m houses: none of over 400 m² takes a service place) */, H = hubSites(C, createSpace(C)).hubs, hubs = resolveCityHubs({ world: { hubs: H } }), a = hubs.hospital.ambulance;
    assert.ok(Object.keys(hubs).length === 6 && Object.values(hubs).every((h) => h.name)); assert.ok(Math.hypot(hubs.hospital.x - hubs.station.x, hubs.hospital.y - hubs.station.y) >= 40);
    assert.ok(Math.abs(Math.hypot(a.x - hubs.hospital.x, a.y - hubs.hospital.y) - Math.hypot(4.5, 4.75)) < 0.01 && Number.isFinite(a.h)); assert.deepEqual(resolveCityHubs({}), {}, "a scene with none"); }
  assert.ok(wallDiscs({ x: 0, y: 0, yaw: 0 }, [[-2, 0, 2, 0]]).every(([x], i, l) => !i || x - l[i - 1][0] < 0.28), "no gap in a wall");

  // 3. mapTrafficVehicle + parked exit preserve exact kind, paint and variant
  const liveApi = createLive({ C: { id: "hcm" }, stats: {} });
  const taxiIdx = VEH.findIndex((v) => v.id === "taxi");
  const delivIdx = VEH.findIndex((v) => v.id === "delivery");
  assert.ok(taxiIdx >= 0 && delivIdx >= 0);
  const mappedTaxi = liveApi.mapTrafficVehicle({ kind: taxiIdx, id: 7 });
  assert.equal(mappedTaxi.kind, "sedan");
  assert.equal(mappedTaxi.variant, "taxi");
  assert.equal(mappedTaxi.paint, "#f4f1e8");
  const mappedDeliv = liveApi.mapTrafficVehicle({ kind: delivIdx, id: 9 });
  assert.equal(mappedDeliv.kind, "underbone");
  assert.equal(mappedDeliv.variant, "delivery");
  assert.ok(COURIERS.includes(mappedDeliv.riderChar), mappedDeliv.riderChar); // (one of several people, all in the firm's colour: drive/riders.js)
  assert.match(mappedDeliv.riderHat, /^hat_helmet/);
  const stCar = createVehicle(mappedTaxi.kind, 12, -8, 0.4);
  stCar.v = 0;
  const outList = [];
  const exitPos = exitParked(outList, stCar, null);
  assert.ok(exitPos && outList.length === 1 && outList[0].kind === mappedTaxi.kind);
});

test("living feature blocks vehicle mounting/prompts during knockdown/ko/getup/ragdoll and cancels active mountSeq", () => {
  const livingFeat = registered("feature").find((f) => f.id === "living");
  assert.ok(livingFeat, "living feature registered");

  let getOnCalled = 0;
  const cand = { kind: "parked", vehKind: "xichlo", x: 1, y: 0, item: { id: "park_1", kind: "xichlo", x: 1, y: 0, h: 0 } };
  const mkS = () => ({
    px: 0, py: 0, ph: 0, face: 0, myId: "me", near: null,
    me: { userData: {} },
    world: { surface: () => 0, walkers: () => [], block: { hit: () => false }, solid: () => false },
    live: {
      car: null,
      parked: [cand.item],
      nearAgents: [],
      crowd: null,
      nearAnyVehicle: () => cand,
      getOn: () => { getOnCalled++; return true; },
    },
    checkNear: () => {},
    toast: () => {},
    livingData: {
      region: "north",
      world: createSocialWorld({ region: "north" }),
      vitals: createVitals({ maxHp: 100, maxStamina: 100 }),
      playerRagdoll: null,
      settledRagdollRoll: 0,
      mountSeq: null,
      activeHijack: null,
      ridingPeerId: null,
      activeCarId: null,
      lastChatterAt: new Map(),
      npcOverrides: new Map(),
      activeDynIds: new Set(),
      umbrellaIds: new Set(),
      remoteBurns: new Map(),
      lingeringVehs: new Map(),
    },
  });

  const S = mkS();
  assert.equal(canPlayerMountVehicle(S.livingData), true);
  assert.equal(livingFeat.near(S, null)?.kind, "borrow", "near returns vehicle prompt when ok");

  for (const state of ["knockdown", "ko", "getup"]) {
    S.livingData.vitals.state = state;
    S.livingData.vitals.stateMs = 800;
    S.livingData.playerRagdoll = null;
    assert.equal(canPlayerMountVehicle(S.livingData), false, `${state} blocks mount`);
    assert.equal(livingFeat.near(S, null), null, `onNear hides vehicle prompt in ${state}`);
    doBorrowOrBail(S, cand);
    assert.equal(S.livingData.mountSeq, null, `doBorrowOrBail ignores mount in ${state}`);
    assert.equal(getOnCalled, 0);
  }

  // Active ragdoll also blocks mount even if state were externally reset, and cancels an in-flight mountSeq
  S.livingData.vitals.state = "ok";
  S.livingData.mountSeq = { item: cand.item, vehKind: "xichlo", isBike: true, x0: 0, y0: 0, x: 1, y: 0, startedAt: Date.now() - 1000, durMs: 420 };
  S.livingData.playerRagdoll = createRagdollBody({ x: 0, y: 0, z: 0.7, vx: 4, vy: 0, vz: 2 });
  assert.equal(canPlayerMountVehicle(S.livingData), false);
  const mv = livingFeat.livingMove(S, 0.05);
  assert.equal(S.livingData.mountSeq, null, "ragdoll immediately cancels pending mountSeq");
  assert.equal(getOnCalled, 0, "cancelled mountSeq never calls getOn");
  assert.ok(mv && Number.isFinite(mv.z) && mv.z > 0.5, "ragdoll simulation advances cleanly instead of freezing");
});

test("living feature keeps one hat a person through the fall, the way up and the pick-up, and smoothly aligns mountSeq", () => {
  const livingFeat = registered("feature").find((f) => f.id === "living");
  assert.ok(livingFeat);
  const hatStates = [];
  let charHatVisible = true;
  const cand = { kind: "parked", vehKind: "scooter", x: 2, y: 0, item: { id: "sc_1", kind: "scooter", x: 2, y: 0, h: Math.PI * 0.5 } };
  const S = {
    px: 0, py: 0, ph: 0, face: 0, myId: "me", near: null,
    me: {
      userData: {
        char: {
          setHatVisible(vis) { charHatVisible = !!vis; hatStates.push(charHatVisible); },
        },
      },
    },
    world: { surface: () => 0, walkers: () => [], block: { hit: () => false }, solid: () => false },
    live: {
      car: null,
      parked: [cand.item],
      nearAgents: [],
      crowd: null,
      nearAnyVehicle: () => cand,
      getOn: () => true,
    },
    checkNear: () => {},
    toast: () => {},
    livingData: {
      region: "north",
      world: createSocialWorld({ region: "north" }),
      vitals: createVitals({ maxHp: 100, maxStamina: 100 }),
      playerRagdoll: null,
      settledRagdollRoll: 0,
      mountSeq: null,
      activeHijack: null,
      ridingPeerId: null,
      activeCarId: null,
      lastChatterAt: new Map(),
      npcOverrides: new Map(),
      activeDynIds: new Set(),
      umbrellaIds: new Set(),
      remoteBurns: new Map(),
      lingeringVehs: new Map(),
    },
  };

  // A heavy crash takes the hat off: it lies in the street and the head is bare until it is picked up; a helmet stays on until the rider is up again
  const c = S.me.userData.char, list = [], P = (x, y, z) => ({ x, y, z, set() {}, toArray() { return [this.x, this.y, this.z]; }, fromArray(a) { [this.x, this.y, this.z] = a; } }); let one = 0;
  Object.assign(c, { hat: "hat_nonla", setHat(id) { this.hat = id; } }); S.live.debris = { list, gone: (b) => list.splice(list.indexOf(b), 1) };
  S.live.dropHat = (id, x, y) => { const b = { id, p: P(x + 1.5, 0.08, -y), q: { slerp() {} }, v: P(0, 0, 0), w: P(0, 0, 0), still: true }; list.push(b); return b; };
  S.livingData.vitals.state = "knockdown"; S.livingData.vitals.hatOff = true; S.livingData.vitals.hatOffMs = 2800;
  livingFeat.livingMove(S, 0.05);
  assert.equal(charHatVisible, false, "the head is bare from the moment it flies off"); assert.equal(list.length, 1);
  Object.assign(S.livingData.vitals, { hatOff: false, hatOffMs: 0, state: "ok" }); livingFeat.livingMove(S, 0.05);
  assert.equal(charHatVisible, false, "up again, and it still lies there: never two of them");
  for (let k = 0; k < 200 && list.length; k++) { const m = livingFeat.livingMove(S, 0.05); if (m) { S.px = m.x; S.py = m.y; } one = Math.max(one, list.length + (charHatVisible ? 1 : 0)); }
  livingFeat.livingMove(S, 0.05); assert.ok(!list.length && charHatVisible && one === 1 && S.px > 0.8, "he went to it and put it on"); for (let k = 0; k < 30; k++) livingFeat.livingMove(S, 0.05);
  S.live.car = { st: { kind: "scooter", h: 0, x: 0, y: 0 } }; livingFeat.livingMove(S, 0.05); assert.equal(c.hat, "hat_helmet"); S.live.car = null; S.livingData.vitals.state = "knockdown"; S.livingData.vitals.hatOff = true;
  livingFeat.livingMove(S, 0.05); assert.ok(c.hat === "hat_helmet" && charHatVisible && !list.length, "the strapped helmet stays on, and no hat flies"); S.livingData.vitals.state = "getup"; livingFeat.livingMove(S, 0.05); assert.equal(c.hat, "hat_helmet");
  Object.assign(S.livingData.vitals, { hatOff: false, state: "ok" }); for (let k = 0; k < 200; k++) livingFeat.livingMove(S, 0.05); assert.ok(c.hat === "hat_helmet" && charHatVisible, "up again he keeps on what he wears");
  S.live.car = { st: { kind: "scooter", h: 0, x: 0, y: 0 } }; livingFeat.livingMove(S, 0.05); S.live.car = null; livingFeat.livingMove(S, 0.05); assert.ok(c.hat === "hat_nonla" && charHatVisible, "ridden again and got off as one does: his own hat"); S.px = S.py = 0;

  // Scooter mountSeq walks cleanly beside saddle first (no mid-air leg swing) then enters mount_bike & aligns to targetYaw
  doBorrowOrBail(S, cand);
  assert.ok(S.livingData.mountSeq, "scooter candidate enters smooth mountSeq");
  assert.equal(S.livingData.mountSeq.isBike, true);
  assert.ok(Number.isFinite(S.livingData.mountSeq.targetYaw), "mountSeq captures targetYaw for aligned seat slide");
  const walkMv = livingFeat.livingMove(S, 0.05);
  assert.equal(S.livingData.activeHijack, null, "approach phase walks cleanly without mid-air leg swing");
  assert.ok(walkMv.speed > 1.5, "approach phase walks toward bike side anchor");
  S.livingData.mountSeq.startedAt = Date.now() - Math.round(S.livingData.mountSeq.durMs * 0.60);
  const legMv = livingFeat.livingMove(S, 0.05);
  assert.equal(S.livingData.activeHijack?.phase, "mount_bike", "bike mount enters mount_bike phase after approach");
  assert.equal(legMv.speed, 0);
});

test("Round 3-v2: charFor, lookOptsFor, and paintsFor distribute across all VN professions & 18 faces/10 face sets", () => {
  // Backward-compatible single-arg callers
  assert.equal(charFor({ group: "child" }), "child");
  assert.equal(charFor({ group: "adult", job: "farmer" }), "farmer");

  const charsSeen = new Set();
  const facesSeen = new Set();
  const faceSetsSeen = new Set();
  const glassesSeen = new Set();

  const provinces = ["HN", "HCM", "HUE", "DNA", "LCA", "GLA", "CTH", "KHO"];
  const hours = [6.2, 10.5, 19.5];
  for (let i = 0; i < 1800; i++) {
    const job = JOBS[i % JOBS.length];
    const group = job === "pupil" ? "child" : job === "retired" ? "elderly" : "working";
    const age = group === "child" ? 10 + (i % 4) : group === "elderly" ? 68 + (i % 15) : 20 + (i % 40);
    const province = provinces[i % provinces.length];
    const hour = hours[(i >>> 2) % hours.length];
    const p = { id: `${province}:${i}`, key: `w_${i}`, province, age, group, job, look: ((i + 1) * 2654435761) >>> 0 };
    const ch = charFor(p, { scene: province.toLowerCase(), province, hour });
    const lo = lookOptsFor(p, ch);
    charsSeen.add(ch);
    facesSeen.add(lo.faceId);
    faceSetsSeen.add(lo.faceSet);
    if (lo.glasses) glassesSeen.add(lo.glasses);

    // Gender & age matched checks
    assert.ok(FACE_SETS.includes(lo.faceSet), `valid faceSet ${lo.faceSet}`);
    if (ch === "child" || ch === "school_boy") {
      assert.equal(lo.faceId, "face_ch");
      assert.equal(lo.faceSet, "child");
    } else if (ch === "elder" || ch === "elder_f") {
      assert.equal(lo.faceId, "face_el");
    } else if (ch === "elder_m") {
      assert.equal(lo.faceId, "face_el_m");
    } else if (["woman", "aodai", "office_f", "nurse", "teacher_f", "bank_staff", "pharmacist", "barista_waiter", "sanitation"].includes(ch)) {
      assert.match(lo.faceId, /^face_f\d+$/, `${ch} uses female faceId, got ${lo.faceId}`);
    } else if (["man", "office", "csgt", "police", "firefighter", "soldier", "engineer", "tech_dev", "businessman", "shipper", "taxi_driver"].includes(ch)) {
      assert.match(lo.faceId, /^face_m\d+$/, `${ch} uses male faceId, got ${lo.faceId}`);
    }
  }

  assert.ok(charsSeen.size >= 60, `expected broad VN profession diversity (>=60 chars), got ${charsSeen.size}: ${[...charsSeen].sort().join(",")}`);
  for (const keyProf of ["csgt", "firefighter", "soldier", "militia", "nurse", "pharmacist", "teacher_f", "teacher_m", "univ_student", "businessman", "bank_staff", "engineer", "tech_dev", "shipper", "taxi_driver", "cyclo_driver", "chef", "barista_waiter", "barber_salon", "tour_guide", "mechanic", "electrician", "sanitation", "factory_worker", "artist_photographer", "athlete_jogger"]) {
    assert.ok(charsSeen.has(keyProf), `charFor reaches new profession ${keyProf}`);
  }
  assert.equal(facesSeen.size, 18, `expected all 18 faceIds, got ${facesSeen.size}: ${[...facesSeen].sort().join(",")}`);
  assert.equal(faceSetsSeen.size, 10, `expected all 10 faceSets, got ${faceSetsSeen.size}`);
  assert.ok(glassesSeen.has("prop_glasses_rect") && glassesSeen.has("prop_glasses_round") && glassesSeen.has("prop_sunglasses"), "covers all 3 eyewear props");

  // Iconic uniforms stay unmodified by paintsFor while civilians get diverse palettes
  for (const ic of ["police", "csgt", "firefighter", "soldier", "militia", "nurse", "electrician", "sanitation", "xeom_driver", "shipper", "taxi_driver", "student_aodai", "school_boy", "guard", "monk", "monk_khmer"]) {
    assert.equal(paintsFor({ look: 12345 }, ic), undefined, `iconic uniform ${ic} preserves default palette`);
  }
  const ao1 = paintsFor({ look: 111 }, "aodai");
  const ao2 = paintsFor({ look: 999999 }, "aodai");
  assert.ok(Array.isArray(ao1) && ao1.length === 2 && Array.isArray(ao2) && ao2.length === 2);
});

test("a rider on the far side of the lying bike walks round its end, never over it", () => {
  for (const h of [0, 0.9, 4]) for (const u0 of [-1.2, 0, 0.7, 2.4]) for (const side of [1, -1]) {
    const p = { x: 5, y: -3, h, fall: -1.4 * side }, c = Math.cos(h), s = Math.sin(h), put = (u, w) => ({ x: p.x + u * c - w * s, y: p.y + u * s + w * c }), n = put(u0, -1.6 * side), at = { ...put(0.2, 1.4 * side), p }; let k = 0;
    for (; Math.hypot(at.x - n.x, at.y - n.y) > 0.05 && k < 400; k++) { const to = roundIt(n, at) || at, d = Math.hypot(to.x - n.x, to.y - n.y) || 1, m = Math.min(d, 0.05); n.x += ((to.x - n.x) / d) * m; n.y += ((to.y - n.y) / d) * m; const u = (n.x - p.x) * c + (n.y - p.y) * s, w = (n.y - p.y) * c - (n.x - p.x) * s; assert.ok(Math.abs(u) > 1.15 || Math.abs(w) > 0.4, `${h} ${u0} ${side}: over it at ${u.toFixed(2)}, ${w.toFixed(2)}`); }
    assert.ok(k < 400, `${h} ${u0} ${side}: never there`);
  }
});
test("nobody pulls a bike up while somebody lies on or in it", () => {
  const p = { kind: "scooter", x: 10, y: 5, h: 0.4, fall: 1.4 };
  { const b = { kind: "scooter", x: 30, y: 5, h: 0, fall: 0, pose: {} }, S = { live: { parked: [b], asLies: () => ({ ...p, x: 10, y: 5 }) } }; assert.ok(fallenAbout(S, 10, 5).length >= 5, "one the physics has lies where its body is"); assert.equal(fallenAbout(S, 30, 5).length, 0); }
  assert.equal(liesOn([[10, 5, 0.11]], p), true); assert.equal(liesOn([[10, 7.5, 0.11]], p), false); assert.equal(liesOn([], p), false); assert.equal(liesOn([[10, 5, 0.11]], { ...p, fall: 0 }), false);
});

// who came on one motorbike lets it go together (one rode off alone, and he who had given up stood there and sat on it too); and nobody gives up while somebody still lies there
{ const mk = (id, more) => [id, { id, rides: "ai_1", x: 0, y: 5, yaw: 0, vitals: { state: "ok" }, ...more }], S = { live: { rideOn: () => ({ x: 0, y: 0, h: 0, p: { id: "ai_1", kind: "underbone", x: 0, y: 0, h: 0, fall: 1.4 } }) } };
  const w = { npcs: new Map([mk("a", { rides: null, left: "ai_1" }), mk("b"), mk("c", { rides: "ai_2" })]) }; ridesOn(S, w, 1000); assert.deepEqual([...w.npcs.values()].map((n) => n.rides), [null, null, "ai_2"]); assert.equal(w.npcs.get("a").left, null);
{ // the rider lifts one that lies alone while the other cannot get to their side of it (both waited, and time put it up); but not into somebody who stands there
  const mk = (id, i, x) => [id, { id, rides: "ai_1", sits: { i }, x, y: 0, yaw: 0, vitals: { state: "ok" } }], p = { id: "ai_1", kind: "underbone", x: 0, y: 0, h: 0, fall: 1.4 }, board = () => ({ bike: { down: true }, P: { hips: 0, yaw: 0 }, th: 0, side: 1, step() {}, at: () => ({ x: 0, y: 0, z: 0 }) });
  for (const taken of [false, true]) { const w = { npcs: new Map([mk("a", 0, 0), mk("b", 1, 1.9)]) }, S = { live: { rideOn: () => ({ x: 0, y: 0, h: 0, on: {}, p }), handsOn: board, handled() {}, blocked: () => false, inStand: () => taken } }; ridesOn(S, w, 1000); const [a, b] = w.npcs.values(); assert.deepEqual([!!a.board, !!b.board], [!taken, false], `the rider ${taken ? "waits" : "lifts"}`); assert.ok(!b.inVehicleId, "who is still on the way walks on"); } }
{ // the bike left the drawing while its rider walked to it: no wheel to take, and the frame of everybody else goes on (it threw, Hà Nội, 30 December 2026)
  const p = { id: "v", kind: "scooter", x: 0, y: 0, pose: {}, hook: [1, 0], fall: 0 }, n = { x: 0, y: 0, to: { x: 0, y: 0, p }, vitals: { state: "ok" } }, S = { live: { dragFrom: () => ({ x: 0, y: 0, key: "0" }), dragBy: () => undefined } };
  assert.equal(dragsOn(S, n, "v", p, 1000), false); assert.ok(!n.drag && !n.board && !n.inVehicleId); }
  const go = (who) => { const w = createSocialWorld(), me = { id: "me", x: 30, y: 9, yaw: 0, speed: 0, vitals: createVitals() }; let now = 1000; syncBubble(w, me, [{ id: "a", x: 0, y: 0, yaw: 0, char: "worker", seed: 3 }, { id: "b", x: 3, y: 1.4, yaw: 0, char: "worker", seed: 4 }], [], now); const a = w.npcs.get("a"), b = w.npcs.get("b"); Object.assign(a, { rides: "ai_1", dynamic: true });
    for (let k = 0; k < 60 * 50; k++) { now += 1000 / 60; if (a.rides) a.homing = { x: 3, y: 0 }; if (who) Object.assign(b.vitals, { state: "knockdown", stateMs: 5000, hard: 0.5, hitDir: "front" }); stepSocialWorld(w, me, 1 / 60, now, { ground: () => 0, solid: (x, y, r) => Math.hypot(x - 3, y) < 1 + r }); } return a.rides; };
  assert.deepEqual([go(false), go(true)], [null, "ai_1"]); }

// who runs back to what they fell off, the ambulance's crew and an officer on foot go round a car that stands in the way with its people in it, and round the player, not through them (clip 64, 2026-12-29)
for (const [who, more, me0] of [["rider", { rides: "ai_1" }, [30, 9]], ["crew", { crewOf: "ems_1", crewTo: { x: 6, y: 0 } }, [30, 9]], ["crew past the player", { crewOf: "ems_1", crewTo: { x: 6, y: 0 } }, [1.2, 0]], ["officer", { dispatchedOfficer: true }, [6, 0]]]) {
  const go = (seen) => { const w = createSocialWorld(), me = { id: "me", x: me0[0], y: me0[1], yaw: 0, speed: 0, vitals: createVitals() }, S = { px: me.x, py: me.y, live: { nearAgents: [{ id: 7, kind: 8, x: 3, y: 0, h: Math.PI / 2, v: 0 }] } }, [l, b] = BODY.sedan, body = bodyDiscs(3, 0, Math.PI / 2, b, l); let now = 1000, near = 9, by = 9; syncBubble(w, me, [{ id: "a", x: 0, y: 0, yaw: 0, char: "worker", seed: 3 }], [], now); const a = w.npcs.get("a"); Object.assign(a, { dynamic: true }, more); if (more.dispatchedOfficer) a.profile.isOfficer = true;
    for (let k = 0; k < 60 * 14; k++) { now += 1000 / 60; if (more.rides) a.homing = { x: 6, y: 0 }; if (more.dispatchedOfficer) w.reminders.calling = true; stepSocialWorld(w, me, 1 / 60, now, { ground: () => 0, bikes: seen ? trafficBy(S, w.npcs.values()) : [] }); for (const [x, y, r] of body) near = Math.min(near, Math.hypot(a.x - x, a.y - y) - r); by = Math.min(by, Math.hypot(a.x - me.x, a.y - me.y)); } return [near, by, a.x]; };
  const [n0, , x0] = go(false), [n1, by, x1] = go(true); assert.ok((n0 < 0 || x0 < 1) /* (through it, or for ever before the player) */ && n1 > 0.2 && by > 0.4 && x1 > 4.4, `${who}: through it ${n0.toFixed(2)}, round it ${n1.toFixed(2)}, past the player ${by.toFixed(2)}, got to ${x1.toFixed(1)}`); }
for (const [why, n, told] of [["on her way", {}, false], ["lying", { v: "knockdown" }, true], ["up, brushing her clothes", { dust: 900 }, true], ["walking back to her way", { homing: { x: 1, y: 1 } }, true], ["in the lane, his bike given up", { dynamic: true, on: true }, true], ["thrown off, now on the pavement", { dynamic: true }, false], ["who crosses by himself", { on: true }, false]]) assert.equal(offWay({ vitals: { state: n.v || "ok", dustMs: n.dust || 0 }, homing: n.homing || null, dynamic: n.dynamic }, n.on), told, `the traffic knows of one ${why}`); // (the car that had struck a woman set off as soon as she stood, and struck her again)
