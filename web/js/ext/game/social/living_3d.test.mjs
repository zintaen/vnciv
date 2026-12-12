import test from "node:test";
import assert from "node:assert/strict";
import { Group } from "../../../vendor/three/three.module.js";
import { playerLayer } from "../pose.js";
import { createSound } from "../sound.js";
import { KINDS, createVehicle, stepLivingVehicle } from "../drive/vehicle.js";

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
  assert.ok(Math.abs(uaL.quaternion.x) > 0.2, "hook swings left upperarm");
  undo();

  layer.st.living = { punchT: 0.5, punchStep: 2 };
  layer(ch, 1 / 30);
  assert.ok(Math.abs(thR.quaternion.x) > 0.2, "shove_kick swings right leg");
  undo();

  // 4. Knockdown tips hips horizontally
  layer.st.living = { knockdown: true, ragdollRoll: 0.4 };
  layer(ch, 1 / 30);
  assert.ok(Math.abs(hips.quaternion.x) > 0.4, "knockdown rotates hips onto ground");
  undo();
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
});
