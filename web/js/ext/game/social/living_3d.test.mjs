import { COURIERS } from "../drive/riders.js";
import test from "node:test";
import assert from "node:assert/strict";
import { Group, Vector3 } from "../../../vendor/three/three.module.js";
import { playerLayer, npcLayer, meleeCurve } from "../pose.js";
import { readFileSync } from "node:fs";
import { createSpace } from "../../../core/space.js";
import { inFirstView, resolveCityHubs, wallDiscs } from "./hubs3d.js";
import { createLive, charFor, lookOptsFor, paintsFor } from "../live.js";
import { FACE_SETS } from "../chars.js";
import { JOBS } from "../npc/persona.js";
import { VEH } from "../../street/mix.js";
import { createSound } from "../sound.js";
import { KINDS, createVehicle, exit as exitParked, stepLivingVehicle } from "../drive/vehicle.js";
import { canPlayerMountVehicle, doBorrowOrBail } from "../features/living.js";
import { registered } from "../registry.js";
import { createSocialWorld } from "./bubble.js";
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
    "whiff", "bonk", "dizzy", "crash", 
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

  // none stands in the first view of whoever enters, though the street runs through it
  { const C = { half_m: 500, roads: [[3, -400, 0, 400, 0]] }, start = { x: 0, y: -5, yaw: Math.PI / 2 }, no = () => false, H = Object.values(resolveCityHubs({ C: { ...C, start }, world: { start, block: { hit: no }, space: {} } }));
    assert.ok(H.length === 6 && !H.some((h) => inFirstView(start, h.x, h.y))); assert.ok(inFirstView(start, 40, 0) && !inFirstView(start, -40, 0) && !inFirstView(start, 80, 0) && !inFirstView(null, 1, 1)); }
  // 2. resolveCityHubs returns roadside hospital + station separated cleanly
  const hubs = resolveCityHubs({
    px: 0, py: 0,
    C: { half_m: 220, start: { x: 0, y: 0 }, roads: [[2, -100, 10, 100, 10], [2, -80, -70, 80, -70]], landmarks: [] },
    world: { block: { hit: () => false }, space: { wet: () => false } },
  });
  assert.ok(hubs.hospital && Number.isFinite(hubs.hospital.x) && Number.isFinite(hubs.hospital.y));
  assert.ok(hubs.station && Number.isFinite(hubs.station.x) && Number.isFinite(hubs.station.y));
  assert.ok(Math.hypot(hubs.hospital.x - hubs.station.x, hubs.hospital.y - hubs.station.y) >= 40);

  // (on a real map: each beside a real site, its whole plot free, fronting a street; the ambulance's bay inside the plot)
  for (const id of ["hn", "hcm", "dn"]) {
    const read = (f) => JSON.parse(readFileSync(new URL(`../../../../data/game/${f}.json`, import.meta.url), "utf8"));
    const C = Object.assign(read(id), { services: read("services").scenes[id] }), space = createSpace(C);
    const h = resolveCityHubs({ px: 0, py: 0, C, world: { block: { hit: space.hit }, space } }), a = h.hospital.ambulance;
    for (const [k, p] of Object.entries(h)) assert.ok(Math.hypot(p.x, p.y) >= 18, `${id}: ${k} leaves the start spot free`);
    for (const [p, reach] of [[h.hospital, 6], [h.station, 4.5], [h.phoShop, 2.5]]) {
      assert.ok(p.near, `${id}: beside a real site`);
      assert.ok(!space.hit(p.x, p.y, reach) && space.clear(p.x, p.y) > 2 && space.clear(p.x, p.y) < 14, `${id}: free ground by a street`);
    }
    assert.ok(Number.isFinite(a.h) && !space.hit(a.x, a.y, 1.2) && space.clear(a.x, a.y) > 0, `${id}: the ambulance's bay is off the road`);
    assert.ok(Math.abs(Math.hypot(a.x - h.hospital.x, a.y - h.hospital.y) - Math.hypot(4.5, 4.75)) < 0.01);
  }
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

test("living feature syncs player setHatVisible(!vitals.hatOff) on knockdown, getup recovery, and revive, and smoothly aligns mountSeq", () => {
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

  // Heavy crash launches hat (hatOff=true) -> worn hat hides cleanly without duplicate hat
  S.livingData.vitals.state = "knockdown";
  S.livingData.vitals.hatOff = true;
  S.livingData.vitals.hatOffMs = 2800;
  livingFeat.livingMove(S, 0.05);
  assert.equal(charHatVisible, false, "player worn hat hides immediately while vitals.hatOff is active");

  // Revive / recovery clears hatOff and restores worn hat visibility
  S.livingData.vitals.hatOff = false;
  S.livingData.vitals.hatOffMs = 0;
  S.livingData.vitals.state = "ok";
  livingFeat.livingMove(S, 0.05);
  assert.equal(charHatVisible, true, "player worn hat restores once hatOff clears");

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
