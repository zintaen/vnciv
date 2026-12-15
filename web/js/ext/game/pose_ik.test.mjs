import assert from "node:assert/strict";
import test from "node:test";
import { Group, Quaternion, Vector3 } from "../../vendor/three/three.module.js";
import { computeLookAtAngles, footSlopeOffset, playerLayer, solveTwoBoneLegIK, solveTwoBoneVectors } from "./pose.js";

test("footSlopeOffset is a strict zero-op on flat ground (< 1.5 cm height delta)", () => {
  const flat = footSlopeOffset(2.004, 1.996, 2.0, 1);
  assert.equal(flat.active, false);
  assert.equal(flat.hipDrop, 0);
  assert.equal(flat.ikL, null);
  assert.equal(flat.ikR, null);
});

test("solveTwoBoneLegIK and footSlopeOffset bend uphill knee on kerb/slope", () => {
  const straight = solveTwoBoneLegIK(0.84, 0.01, 0.42, 0.42);
  const bent = solveTwoBoneLegIK(0.84, 0.25, 0.42, 0.42);
  assert.ok(bent.kneeBend > straight.kneeBend + 0.5, `expected stronger knee bend on step, got ${bent.kneeBend} vs ${straight.kneeBend}`);
  assert.ok(Math.abs(bent.clampedDist - 0.59) < 1e-6);

  const kerb = footSlopeOffset(0.18, 0.0, 0.0, 1, 0.42, 0.42);
  assert.equal(kerb.active, true);
  assert.ok(kerb.ikL.kneeBend > kerb.ikR.kneeBend, "uphill foot L must bend knee more than downhill foot R");
});

test("computeLookAtAngles clamps yaw/pitch cleanly and ignores behind-the-back targets", () => {
  const frontRight = computeLookAtAngles(4, 1.2, 4, 0);
  assert.ok(frontRight.yaw > 0 && frontRight.yaw <= 0.62);
  assert.ok(frontRight.pitch < 0 && frontRight.pitch >= -0.32);

  const extreme = computeLookAtAngles(10, 10, 0.5, 0);
  assert.ok(Math.abs(extreme.yaw - 0.62) < 1e-6);
  assert.ok(Math.abs(extreme.pitch + 0.32) < 1e-6);

  const behind = computeLookAtAngles(0, 0, -5, 0);
  assert.deepEqual(behind, { yaw: 0, pitch: 0 });
});

test("solveTwoBoneVectors preserves segment lengths, sagittal pole half-space, and clamped reach", () => {
  const hip = { x: 0.1, y: 0.9, z: 0 };
  const tgt = { x: 0.1, y: 0.36, z: 0.25 };
  const res = solveTwoBoneVectors(hip, tgt, 0.42, 0.42, { x: 0.08, y: 0, z: 1 });
  const dUpper = Math.hypot(res.knee.x - hip.x, res.knee.y - hip.y, res.knee.z - hip.z);
  const dLower = Math.hypot(res.target.x - res.knee.x, res.target.y - res.knee.y, res.target.z - res.knee.z);
  assert.ok(Math.abs(dUpper - 0.42) < 1e-6, `upperLen=${dUpper}`);
  assert.ok(Math.abs(dLower - 0.42) < 1e-6, `lowerLen=${dLower}`);
  const kneeFwd = (res.knee.z - hip.z) * 1 + (res.knee.x - hip.x) * 0.08;
  assert.ok(kneeFwd > 0, "knee bends toward forward sagittal pole");

  const far = solveTwoBoneVectors(hip, { x: 0.1, y: -2.0, z: 0 }, 0.42, 0.42, { x: 0, y: 0, z: 1 });
  assert.ok(far.dist < 0.84 && far.dist > 0.838, `clamped reach=${far.dist}`);
});

test("playerLayer walk IK caps stretch on long steps and releases lock cleanly on hard yaw turn", () => {
  const mk = (name, x, y, z) => { const g = new Group(); g.name = name; g.position.set(x, y, z); return g; };
  const root = new Group(), hips = mk("hips", 0, 0.92, 0), spine = mk("spine", 0, 0.1, 0), head = mk("head", 0, 0.42, 0);
  hips.add(spine); spine.add(head);
  for (const [sd, sx] of [["L", 0.1], ["R", -0.1]]) {
    const th = mk(`thigh_${sd}`, sx, 0, 0), sh = mk(`shin_${sd}`, 0, -0.42, 0), ft = mk(`foot_${sd}`, 0, -0.42, 0);
    th.add(sh); sh.add(ft); hips.add(th);
  }
  root.add(hips);
  const rig = { leg: [0.42, 0.42], arm: [0.3, 0.3], ankle: 0.08, hip: 0.92 };
  const ch = { object: root, undo: null };
  const layer = playerLayer(ch, rig);
  const undo = () => {
    if (!ch.undo) return;
    for (const [b, q, y] of ch.undo) { b.quaternion.copy(q); if (y != null) b.position.y = y; }
    ch.undo = null;
  };

  // Walk across long steps: foot lock holds within 1.5*scale, releases cleanly past stretch, and releases on sharp yaw turn
  for (let i = 0; i < 5; i++) {
    root.position.z += 0.45;
    layer.st.v = 2.0;
    layer.st.pose = null;
    layer(ch, 1 / 30);
    root.updateMatrixWorld(true);
    const hipW = root.getObjectByName("thigh_L").getWorldPosition(new Vector3());
    const ftW = root.getObjectByName("foot_L").getWorldPosition(new Vector3());
    const lag = Math.hypot(ftW.x - hipW.x, ftW.z - hipW.z);
    assert.ok(lag < 1.55, `stretch bounded at step ${i}: ${lag}`);
    if (i === 4) assert.ok(lag < 0.45, `lock released cleanly past 1.5m stretch: ${lag}`);
    undo();
  }
  // Sharp yaw turn releases lock immediately
  root.rotation.y += 1.2;
  layer.st.v = 1.5;
  layer(ch, 1 / 30);
  root.updateMatrixWorld(true);
  const ftTurn = root.getObjectByName("foot_L").getWorldPosition(new Vector3());
  const hipTurn = root.getObjectByName("thigh_L").getWorldPosition(new Vector3());
  assert.ok(Math.hypot(ftTurn.x - hipTurn.x, ftTurn.z - hipTurn.z) < 0.25, "yaw turn releases foot lock cleanly");
  undo();
});
