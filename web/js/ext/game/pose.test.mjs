import assert from "node:assert/strict";
import test from "node:test";
import { Euler, Group, Quaternion, Vector3 } from "../../vendor/three/three.module.js";
import { playerLayer, npcLayer, meleeCurve } from "./pose.js";

function makeRig() {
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
    const sx = sd === "L" ? 0.1 : -0.1;
    const t = mk("thigh_" + sd, hips, -0.05, sx);
    const s = mk("shin_" + sd, t, -0.37);
    mk("foot_" + sd, s, -0.37);
    const ua = mk("upperarm_" + sd, spine, 0.28, sx * 1.4);
    const fa = mk("forearm_" + sd, ua, -0.23);
    mk("hand_" + sd, fa, -0.22);
  }
  const rig = { hip: 0.85, ankle: 0.065, leg: [0.37, 0.37] };
  const ch = {};
  const undo = () => {
    if (!ch.undo) return;
    for (const [b, q, y] of ch.undo) {
      b.quaternion.copy(q);
      if (y !== null) b.position.y = y;
    }
    ch.undo = null;
  };
  return { root, rig, ch, undo };
}

test("4-phase knockdown -> settled rest -> multi-stage getup -> smooth stand blend has zero 1-frame snap", () => {
  const { root, rig, ch, undo } = makeRig();
  const layer = playerLayer({ object: root }, rig);
  const hips = root.getObjectByName("hips");
  const thR = root.getObjectByName("thigh_R");
  const uaL = root.getObjectByName("upperarm_L");

  // Phase 1: Stagger / tumble eases smoothly over ~240-320ms (never 1-frame flat slam)
  layer.st.living = { knockdown: true, hitDir: "front", ragdollRoll: 0.2 };
  layer(ch, 1 / 30);
  const frame1Y = hips.position.y;
  assert.ok(frame1Y > 0.50, `frame 1 does not slam flat instantaneously (hipY=${frame1Y.toFixed(3)})`);
  undo();

  const backRig = makeRig();
  const backLayer = playerLayer({ object: backRig.root }, backRig.rig);
  backLayer.st.living = { knockdown: true, hitDir: "back", ragdollRoll: 0 };
  backLayer(backRig.ch, 1 / 30);
  assert.ok(backRig.root.getObjectByName("hips").quaternion.x > 0, "hit from back pitches torso forward (+X)");
  backRig.undo();

  // Settle into Phase 2 grounded rest with settled supine/prone roll (even if ragdollRoll stops updating)
  for (let i = 0; i < 14; i++) {
    layer.st.living = { knockdown: true, ragdollRoll: Math.PI, dizzy: true };
    layer(ch, 1 / 30);
    if (i < 13) undo();
  }
  const settledRoll = layer.s.fallRoll;
  const restHipY = hips.position.y;
  assert.ok(Math.abs(Math.abs(settledRoll) - Math.PI) < 0.25, `preserves prone roll (${settledRoll.toFixed(2)})`);
  undo();

  // Phase 3: Multi-stage getup starts seamlessly from restHipY -> roll onto hip -> plant hand -> half-kneel -> stand
  const samples = [];
  for (const u of [0.02, 0.20, 0.42, 0.65, 0.90, 0.98]) {
    layer.st.living = { getupT: u };
    layer(ch, 1 / 30);
    samples.push({ u, y: hips.position.y, thRx: thR.quaternion.x, uaLx: uaL.quaternion.x });
    undo();
  }
  assert.ok(Math.abs(samples[0].y - restHipY) < 0.015, "getup start matches resting knockdown height");
  assert.ok(samples[2].y > samples[1].y && samples[3].y > samples[2].y && samples[4].y > samples[3].y, "hips rise monotonically across stages");
  assert.ok(Math.abs(samples[3].thRx) > 0.25, "half-kneel stage flexes push thigh");

  // Phase 4: Exiting getup -> state = ok blends out smoothly instead of instant snap
  layer.st.living = {};
  layer(ch, 1 / 30);
  const blendHipY = hips.position.y;
  assert.ok(layer.s.getupW > 0.5 && blendHipY <= 0.85, `post-getup blend decays smoothly (${layer.s.getupW.toFixed(3)})`);
  undo();
});

test("npcLayer shares continuous 4-phase getup and bike footDown IK cleanly", () => {
  const { root, rig, ch, undo } = makeRig();
  const npcL = npcLayer({ object: root }, rig);
  const hips = root.getObjectByName("hips");
  for (let i = 0; i < 10; i++) {
    npcL.st.living = { knockdown: true, ragdollRoll: 0.3 };
    npcL(ch, 1 / 30);
    if (i < 9) undo();
  }
  const downY = hips.position.y;
  undo();
  npcL.st.living = { getupT: 0.02 };
  npcL(ch, 1 / 30);
  assert.ok(Math.abs(hips.position.y - downY) < 0.02, "NPC getup preserves knockdown continuity");
  undo();

  // FootDown IK drops foot_L cleanly on stopped 2-wheeler
  const thL = root.getObjectByName("thigh_L");
  thL.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), -1.1);
  root.updateMatrixWorld(true);
  const yBefore = root.getObjectByName("foot_L").getWorldPosition(new Vector3()).y;
  for (let i = 0; i < 10; i++) {
    npcL.st.pose = "seat";
    npcL.st.living = { footDown: true, vehKind: "underbone" };
    npcL(ch, 1 / 20);
    if (i < 9) undo();
  }
  root.updateMatrixWorld(true);
  const yAfter = root.getObjectByName("foot_L").getWorldPosition(new Vector3()).y;
  assert.ok(yAfter < yBefore - 0.1, `NPC footDown plants foot lower (${yAfter.toFixed(3)} < ${yBefore.toFixed(3)})`);
  undo();
});

test("arbitrary ragdollRoll across +-PI transitions smoothly into getup (<20 deg per 50ms frame)", () => {
  for (const roll of [9.425, -9.425, Math.PI, -Math.PI + 0.01, Math.PI - 0.01, 2.5, -2.5]) {
    const { root, rig, ch, undo } = makeRig();
    const layer = playerLayer({ object: root }, rig);
    const hips = root.getObjectByName("hips");
    let prevQ = null, maxDeg = 0;

    for (let i = 0; i < 25; i++) {
      layer.st.living = { knockdown: true, ragdollRoll: roll };
      layer(ch, 0.05);
      const q = hips.quaternion.clone();
      if (prevQ && i > 6) {
        const d = 2 * Math.acos(Math.min(1, Math.abs(prevQ.dot(q)))) * 180 / Math.PI;
        if (d > maxDeg) maxDeg = d;
      }
      prevQ = q;
      undo();
    }
    for (let ms = 0; ms <= 1250; ms += 50) {
      const u = Math.max(0.01, Math.min(0.99, ms / 1150));
      layer.st.living = ms <= 1150 ? { getupT: u, ragdollRoll: roll } : {};
      layer(ch, 0.05);
      const q = hips.quaternion.clone();
      if (prevQ) {
        const d = 2 * Math.acos(Math.min(1, Math.abs(prevQ.dot(q)))) * 180 / Math.PI;
        if (d > maxDeg) maxDeg = d;
      }
      prevQ = q;
      undo();
    }
    assert.ok(maxDeg < 20, `ragdollRoll=${roll} max 50ms hips jump ${maxDeg.toFixed(1)} deg must be < 20 deg`);
  }
});

test("scooter and underbone seated + footDown poses keep right foot on deck and left foot on road", () => {
  for (const vehKind of ["scooter", "underbone"]) {
    const { root, rig, ch, undo } = makeRig();
    root.getObjectByName("hips").position.y = 0.09; // seated "ride" clip hip height above seat anchor
    const vehObj = new Group();
    const seat = new Group();
    seat.position.set(0, 0.779, -0.177);
    vehObj.add(seat);
    seat.add(root);
    vehObj.updateMatrixWorld(true);

    const npcL = npcLayer({ object: root }, rig);
    const deckMinY = vehKind === "scooter" ? 0.45 : 0.44;

    // Moving riding pose keeps both feet on top of footboard / footpeg
    npcL.st.pose = "seat";
    npcL.st.living = { vehKind, footDown: false };
    npcL(ch, 1 / 20);
    vehObj.updateMatrixWorld(true);
    const moveLy = root.getObjectByName("foot_L").getWorldPosition(new Vector3()).y;
    const moveRy = root.getObjectByName("foot_R").getWorldPosition(new Vector3()).y;
    assert.ok(moveLy >= deckMinY && moveRy >= deckMinY, `${vehKind} riding feet sit on deck (L=${moveLy.toFixed(3)}, R=${moveRy.toFixed(3)})`);
    undo();

    // Stopped footDown drops left foot outside deck at road height while keeping right foot on deck
    vehObj.rotation.set(0, 0, -0.105);
    vehObj.updateMatrixWorld(true);
    for (let i = 0; i < 12; i++) {
      npcL.st.pose = "seat";
      npcL.st.living = { vehKind, footDown: true };
      npcL(ch, 1 / 20);
      if (i < 11) undo();
    }
    vehObj.updateMatrixWorld(true);
    const fL = root.getObjectByName("foot_L").getWorldPosition(new Vector3());
    const fR = root.getObjectByName("foot_R").getWorldPosition(new Vector3());
    assert.ok(fL.x >= 0.25 && fL.y >= 0.06 && fL.y < 0.14, `${vehKind} footDown plants left foot beside deck on road (x=${fL.x.toFixed(3)}, y=${fL.y.toFixed(3)})`);
    assert.ok(fR.y >= deckMinY, `${vehKind} footDown keeps right foot on deck (y=${fR.y.toFixed(3)})`);
    undo();
  }
});

test("bicycle pedal IK tracks crank pedals cleanly without ankle twist, and footDown keeps foot_R on pedal_R", () => {
  const { root, rig, ch, undo } = makeRig();
  root.getObjectByName("hips").position.y = 0.08;
  const vehObj = new Group();
  const seat = new Group();
  seat.position.set(0, 0.78, -0.18);
  vehObj.add(seat);
  seat.add(root);
  const pL = new Group(), pR = new Group();
  vehObj.add(pL, pR);
  vehObj.userData.pedals = { L: pL, R: pR };
  const pl = playerLayer({ object: root }, rig);

  for (let ph = 0; ph < 8; ph++) {
    const a = (ph / 8) * Math.PI * 2;
    pL.position.set(0.18, 0.31 + Math.sin(a) * 0.16, 0.16 + Math.cos(a) * 0.16);
    pR.position.set(-0.18, 0.31 - Math.sin(a) * 0.16, 0.16 - Math.cos(a) * 0.16);
    vehObj.updateMatrixWorld(true);
    for (let k = 0; k < 6; k++) {
      pl.st.pose = "seat";
      pl.st.living = { vehKind: "bicycle", footDown: false, pedalPhase: a };
      pl(ch, 0.05);
      if (k < 5) undo();
    }
    vehObj.updateMatrixWorld(true);
    const fLw = root.getObjectByName("foot_L").getWorldPosition(new Vector3());
    const pLw = pL.getWorldPosition(new Vector3());
    const ftLe = new Euler().setFromQuaternion(root.getObjectByName("foot_L").quaternion, "YXZ");
    assert.ok(Math.hypot(fLw.x - pLw.x, fLw.z - pLw.z) < 0.03, `pedal phase ${ph}: foot_L tracks pedal_L XZ`);
    assert.ok(fLw.y > pLw.y && (fLw.y - pLw.y) < 0.12, `pedal phase ${ph}: foot_L ankle sits cleanly above pedal`);
    assert.ok(Math.abs(ftLe.y) < 0.05, `pedal phase ${ph}: zero local foot yaw twist (${ftLe.y.toFixed(3)})`);
    undo();
  }

  // Stopped bicycle footDown plants foot_L on road and foot_R on pedal_R
  pR.position.set(-0.18, 0.25, 0.16);
  vehObj.updateMatrixWorld(true);
  for (let k = 0; k < 12; k++) {
    pl.st.pose = "seat";
    pl.st.living = { vehKind: "bicycle", footDown: true };
    pl(ch, 0.05);
    if (k < 11) undo();
  }
  vehObj.updateMatrixWorld(true);
  const fL = root.getObjectByName("foot_L").getWorldPosition(new Vector3());
  const fR = root.getObjectByName("foot_R").getWorldPosition(new Vector3());
  assert.ok(fL.x >= 0.25 && fL.y < 0.14, `stopped bicycle plants foot_L on road (${fL.x.toFixed(3)}, ${fL.y.toFixed(3)})`);
  assert.ok(Math.hypot(fR.x - (-0.18), fR.z - 0.16) < 0.03 && fR.y > 0.25, `stopped bicycle rests foot_R on pedal_R`);
  undo();
});

test("steering IK moves hands asymmetrically in sync with sedan wheel and scooter fork", () => {
  for (const [kind, useWheel] of [["sedan", true], ["scooter", false]]) {
    const { root, rig, ch, undo } = makeRig();
    rig.grip = 0.075;
    const vehObj = new Group();
    const seat = new Group();
    seat.position.set(0, 0.50, 0);
    vehObj.add(seat);
    seat.add(root);
    const piv = new Group();
    piv.position.set(0.25, 0.72, 0.45);
    vehObj.add(piv);
    const restQ = new Quaternion();
    vehObj.userData.controls = useWheel
      ? { steer: null, steering: piv, steerRestQ: null, steeringRestQ: restQ }
      : { steer: piv, steering: null, steerRestQ: restQ, steeringRestQ: null };
    const pl = playerLayer({ object: root }, rig);
    const uaL = root.getObjectByName("upperarm_L"), uaR = root.getObjectByName("upperarm_R");

    const sampleAt = (sa) => {
      uaL.quaternion.setFromEuler(new Euler(-0.7, 0.1, 0.2, "YXZ"));
      uaR.quaternion.setFromEuler(new Euler(-0.7, -0.1, -0.2, "YXZ"));
      if (useWheel) piv.rotation.set(0, 0, -sa * 3);
      else piv.rotation.set(0, sa, 0);
      vehObj.updateMatrixWorld(true);
      for (let k = 0; k < 8; k++) {
        pl.st.pose = "seat";
        pl.st.living = { vehKind: kind, vehSteer: sa };
        pl(ch, 0.05);
        if (k < 7) undo();
      }
      vehObj.updateMatrixWorld(true);
      const out = {
        L: root.getObjectByName("hand_L").getWorldPosition(new Vector3()),
        R: root.getObjectByName("hand_R").getWorldPosition(new Vector3()),
      };
      undo();
      return out;
    };

    const leftTurn = sampleAt(0.45);
    const rightTurn = sampleAt(-0.45);
    assert.ok(leftTurn.L.distanceTo(rightTurn.L) > 0.05, `${kind}: left hand tracks steer reversal`);
    assert.ok(leftTurn.R.distanceTo(rightTurn.R) > 0.05, `${kind}: right hand tracks steer reversal`);
  }
});

test("locomotion fluidity adds counter-rotation and turn bank without mutating hips.y, and is off in air poses", () => {
  const { root, rig, ch, undo } = makeRig();
  const pl = playerLayer({ object: root }, rig);
  const hips = root.getObjectByName("hips");
  const spine = root.getObjectByName("spine");

  for (let i = 0; i < 20; i++) {
    pl.st.v = 2.0;
    pl.st.pose = null;
    pl.st.wall = 0;
    pl.st.dt = 1 / 30;
    root.rotation.y += 0.12;
    const hBefore = hips.position.y;
    pl(ch, 1 / 30);
    assert.ok(Math.abs(hips.position.y - hBefore) < 0.02, "hips.position.y preserves walk/stand height");
    if (i === 19) {
      assert.ok(Math.abs(spine.quaternion.y) > 0.02 || Math.abs(spine.quaternion.z) > 0.02, "spine engages yaw/bank counter-rotation");
    }
    undo();
  }

  // Disabled cleanly in posed states (e.g. dive)
  pl.st.pose = "dive";
  pl.st.v = 4.0;
  pl(ch, 1 / 30);
  const spAfterDive = spine.quaternion.clone();
  undo();
  assert.ok(Math.abs(spAfterDive.y) < 0.02, "counter-rotation does not override air pose");

  // Snappy meleeCurve check
  const w = meleeCurve(0.10), hit = meleeCurve(0.28);
  assert.ok(w.windup > 0.7 && hit.impact > 0.9, `meleeCurve snappy windup (${w.windup.toFixed(2)}) & full impact (${hit.impact.toFixed(2)})`);
});

test("stooping for the hat: both feet stay where they stand, the hand reaches the ground before them and then the hat's rim at the head", () => {
  const { root, rig, ch, undo } = makeRig(), layer = playerLayer({ object: root }, rig), at = (n, y = 0, z = 0) => { root.updateMatrixWorld(true); return root.getObjectByName(n).localToWorld(new Vector3(0, y, z)); }, f0 = ["foot_L", "foot_R"].map((n) => at(n)); let last = null, high = 0;
  for (let i = 0; i <= 92; i++) { // (2.8 s: social/hats.js PICK_S)
    const T = i / 84; layer.st.living = T < 1 ? { npcAction: "pick", pickT: T } : {}; layer(ch, 1 / 30); const h = at("hand_R", -0.09, 0.07);
    ["foot_L", "foot_R"].forEach((n, k) => assert.ok(at(n).distanceTo(f0[k]) < 0.06, `${n} at ${T.toFixed(2)}: ${at(n).distanceTo(f0[k])}`)); if (last) assert.ok(h.distanceTo(last) < 0.16, `the hand jumps ${h.distanceTo(last)} at ${T.toFixed(2)}`); last = h;
    if (process.env.SHOW && i % 6 === 0) console.log(T.toFixed(2), h.toArray().map((x) => x.toFixed(2)).join(" "), "hips", at("hips").y.toFixed(2), "head", at("head", 0.14).toArray().map((x) => x.toFixed(2)).join(" "), "elbow", at("forearm_R").toArray().map((x) => x.toFixed(2)).join(" "));
    if (i === 32) assert.ok(h.y < 0.2 && h.z > 0.3, `down at the hat: ${h.toArray()}`); if (i === 61) high = h.y; if (i === 68) assert.ok(high - h.y > 0.12, `up over the head with it, then down: ${high} ${h.y}`); if (i === 66) { const p = root.getObjectByName("head").worldToLocal(h.clone()); assert.ok(Math.hypot(p.x, p.z) > 0.12 && Math.hypot(p.x, p.z) < 0.3 && p.y > 0 && p.y < 0.24, `at the hat's rim, beside the head and not over it: ${p.toArray()}`); } undo();
  }
});

test("stooping for a shoulder pole: the hand goes to the ground by the right foot and straight up from there to the shoulder", () => {
  const { root, rig, ch, undo } = makeRig(), layer = playerLayer({ object: root }, rig); let last = null;
  for (let i = 0; i <= 67; i++) { const T = i / 84; layer.st.living = { npcAction: "pick", pickT: T, pickAs: "pole" }; layer(ch, 1 / 30); root.updateMatrixWorld(true); const h = root.getObjectByName("hand_R").localToWorld(new Vector3(0, -0.09, 0.07)); if (last) assert.ok(h.distanceTo(last) < 0.16, `the hand jumps at ${T}`); last = h; if (i === 35) assert.ok(h.y < 0.15 && h.x < -0.22 && h.x > -0.36, `at the pole: ${h.toArray()}`); if (i > 35) assert.ok(h.x < -0.15, `beside the body at ${T}: ${h.toArray()}`); if (i === 60) assert.ok(h.y > 1.35, `at the shoulder: ${h.toArray()}`); undo(); }
});
