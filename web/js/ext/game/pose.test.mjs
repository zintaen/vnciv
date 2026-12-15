import assert from "node:assert/strict";
import test from "node:test";
import { Group, Vector3 } from "../../vendor/three/three.module.js";
import { playerLayer, npcLayer } from "./pose.js";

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
