import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_DEADZONE,
  applyDeadzone,
  applyStickDeadzone,
  createGamepadState,
  readGamepadState,
  createGamepadPoller,
} from "./gamepad.js";

function makeButtons(overrides = {}) {
  const btns = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  for (const [k, v] of Object.entries(overrides)) {
    btns[+k] = typeof v === "number" ? { pressed: v > 0.5, value: v } : { pressed: !!v.pressed, value: v.value ?? (v.pressed ? 1 : 0) };
  }
  return btns;
}

test("applyDeadzone & applyStickDeadzone enforce configurable deadzone and smooth rescaling", () => {
  assert.equal(DEFAULT_DEADZONE, 0.15);
  assert.equal(applyDeadzone(0.1), 0);
  assert.equal(applyDeadzone(-0.15), 0);
  assert.ok(Math.abs(applyDeadzone(1.0) - 1.0) < 1e-9);
  assert.ok(Math.abs(applyDeadzone(-1.0) + 1.0) < 1e-9);
  assert.ok(Math.abs(applyDeadzone(0.575, 0.15) - 0.5) < 1e-9);
  assert.equal(applyDeadzone(0.25, 0.3), 0);

  const vec = [0, 0];
  assert.equal(applyStickDeadzone(0.1, 0.1, 0.15, vec), vec);
  assert.deepEqual(vec, [0, 0]);
  applyStickDeadzone(1, 1, 0.15, vec);
  assert.ok(Math.hypot(vec[0], vec[1]) <= 1 + 1e-9);
});

test("readGamepadState maps standard axes, triggers, and buttons with Y-up inversion", () => {
  const out = createGamepadState();
  const pad = {
    connected: true,
    id: "Xbox Wireless Controller",
    index: 0,
    mapping: "standard",
    axes: [0.575, -1.0, -0.575, 0.575],
    buttons: makeButtons({
      0: { pressed: true, value: 1 },   // A: jump / handbrake
      1: { pressed: false, value: 0 },  // B: block / dismount
      2: { pressed: true, value: 1 },   // X: punch / interact
      3: { pressed: false, value: 0 },  // Y: toggle bike / honk
      4: { pressed: true, value: 1 },   // LB: shoulder
      5: { pressed: false, value: 0 },  // RB: camera view
      6: { pressed: false, value: 0.5 },// LT: brake
      7: { pressed: true, value: 1 },   // RT: throttle
    }),
  };

  const res = readGamepadState(pad, out);
  assert.equal(res, out, "mutates and returns provided out object");
  assert.equal(out.connected, true);
  assert.equal(out.active, true);
  assert.equal(out.id, "Xbox Wireless Controller");
  assert.ok(out.moveX > 0.3 && out.moveX < 0.6);
  assert.ok(out.moveY > 0.85, "raw axes[1] = -1 (up) maps to positive moveY (+1 forward)");
  assert.ok(out.camX < -0.3 && out.camY > 0.3);
  assert.equal(out.throttle, 1);
  assert.ok(out.brake > 0.4 && out.brake < 0.55);
  assert.equal(out.jump, true);
  assert.equal(out.handbrake, true);
  assert.equal(out.block, false);
  assert.equal(out.dismount, false);
  assert.equal(out.action, true);
  assert.equal(out.bikeOrHonk, false);
  assert.equal(out.lb, true);
  assert.equal(out.rb, false);

  // Rising-edge detection on frame 1 vs held on frame 2
  assert.equal(out.jumpPressed, true);
  assert.equal(out.actionPressed, true);
  assert.equal(out.lbPressed, true);

  // Frame 2: same held state -> *Pressed become false
  readGamepadState(pad, out);
  assert.equal(out.jump, true);
  assert.equal(out.jumpPressed, false);
  assert.equal(out.actionPressed, false);
  assert.equal(out.lbPressed, false);

  // Frame 3: press B, Y, RB
  pad.buttons = makeButtons({ 1: 1, 3: 1, 5: 1 });
  readGamepadState(pad, out);
  assert.equal(out.block, true);
  assert.equal(out.dismount, true);
  assert.equal(out.blockPressed, true);
  assert.equal(out.bikeOrHonk, true);
  assert.equal(out.bikeOrHonkPressed, true);
  assert.equal(out.rb, true);
  assert.equal(out.rbPressed, true);
  assert.equal(out.jump, false);
  assert.equal(out.jumpPressed, false);
});

test("readGamepadState handles null/disconnected/NaN safely and resets state", () => {
  const out = createGamepadState();
  readGamepadState({
    connected: true,
    axes: [NaN, Infinity, -Infinity, 0.05],
    buttons: [{ pressed: false, value: NaN }],
  }, out);
  assert.equal(out.connected, true);
  assert.equal(out.moveX, 0);
  assert.equal(out.moveY, 0);
  assert.equal(out.camX, 0);
  assert.equal(out.camY, 0);
  assert.equal(out.throttle, 0);
  assert.equal(out.active, false);

  readGamepadState({ connected: true, axes: [1, 0, 0, 0], buttons: makeButtons({ 0: 1 }) }, out);
  assert.equal(out.jump, true);
  readGamepadState(null, out);
  assert.equal(out.connected, false);
  assert.equal(out.active, false);
  assert.equal(out.moveX, 0);
  assert.equal(out.jump, false);
  assert.equal(out.jumpPressed, false);
});

test("createGamepadPoller prefers standard mapping, supports configurable deadzone, and reuses state object", () => {
  const pads = [
    { connected: true, mapping: "", index: 0, axes: [1, 0, 0, 0], buttons: makeButtons() },
    { connected: true, mapping: "standard", index: 1, axes: [0, -0.8, 0, 0], buttons: makeButtons({ 7: 0.7 }) },
  ];
  const poller = createGamepadPoller({
    deadzone: 0.2,
    nav: { getGamepads: () => pads },
  });
  const s1 = poller.poll();
  assert.equal(s1.index, 1);
  assert.ok(s1.moveY > 0.7);
  assert.ok(s1.throttle > 0.6);

  poller.setDeadzone(0.85);
  const s2 = poller.poll();
  assert.equal(s1, s2, "reuses identical state object reference across frames");
  assert.equal(s2.moveY, 0, "updated deadzone filters 0.8 stick tilt");
});
