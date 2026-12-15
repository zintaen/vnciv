// Standard Gamepad API poller & zero-allocation state mapper (W3C standard mapping).
// Pure JS (no DOM required for readGamepadState); navigator.getGamepads?.() polled once per frame.

export const DEFAULT_DEADZONE = 0.15;
const TRIGGER_DEADZONE = 0.05;

const clamp = (v, lo = -1, hi = 1) => {
  const n = Number.isFinite(v) ? v : 0;
  return Math.max(lo, Math.min(hi, n));
};

/** Rescale a single signed axis value outside `deadzone` to [-1, 1]. */
export function applyDeadzone(value, deadzone = DEFAULT_DEADZONE) {
  const dz = clamp(deadzone, 0, 0.95);
  const v = clamp(value, -1, 1);
  const av = Math.abs(v);
  if (av <= dz) return 0;
  return Math.sign(v) * Math.min(1, (av - dz) / (1 - dz));
}

/** Apply radial deadzone to a 2D stick pair, writing directly into `out` (or returning a new [x, y] if omitted). */
export function applyStickDeadzone(x, y, deadzone = DEFAULT_DEADZONE, out = [0, 0]) {
  const dz = clamp(deadzone, 0, 0.95);
  const ax = clamp(x, -1, 1);
  const ay = clamp(y, -1, 1);
  const r = Math.hypot(ax, ay);
  if (r <= dz || r === 0) {
    out[0] = 0;
    out[1] = 0;
    return out;
  }
  const scale = Math.min(1, (r - dz) / (1 - dz)) / r;
  out[0] = ax * scale;
  out[1] = ay * scale;
  return out;
}

function btnPressed(buttons, idx) {
  const b = buttons?.[idx];
  if (!b) return false;
  return !!(b.pressed || (Number.isFinite(b.value) && b.value > 0.5));
}

function btnTrigger(buttons, idx, dz = TRIGGER_DEADZONE) {
  const b = buttons?.[idx];
  if (!b) return 0;
  const raw = Number.isFinite(b.value) ? b.value : (b.pressed ? 1 : 0);
  const v = clamp(raw, 0, 1);
  if (v <= dz) return b.pressed && !Number.isFinite(b.value) ? 1 : 0;
  return Math.min(1, (v - dz) / (1 - dz));
}

/** Pre-allocate a flat mutable gamepad state object for zero-allocation per-frame reuse. */
export function createGamepadState() {
  return {
    connected: false,
    active: false,
    id: "",
    index: -1,
    // Left stick: walk / steer (moveY: +1 forward/up, -1 backward/down)
    moveX: 0,
    moveY: 0,
    // Right stick: camera yaw / pitch
    camX: 0,
    camY: 0,
    // Triggers: RT (7) throttle, LT (6) brake / reverse
    throttle: 0,
    brake: 0,
    // Held buttons
    jump: false,       // A (0): jump / handbrake
    handbrake: false,  // A (0) alias
    block: false,      // B (1): block / dismount
    dismount: false,   // B (1) alias
    action: false,     // X (2): punch / interact (E)
    bikeOrHonk: false, // Y (3): toggle bike / honk
    lb: false,         // LB (4): shoulder
    rb: false,         // RB (5): camera view
    // Rising-edge triggers (true only on false -> true transition)
    jumpPressed: false,
    blockPressed: false,
    actionPressed: false,
    bikeOrHonkPressed: false,
    lbPressed: false,
    rbPressed: false,
  };
}

function resetState(out) {
  out.connected = false;
  out.active = false;
  out.id = "";
  out.index = -1;
  out.moveX = 0;
  out.moveY = 0;
  out.camX = 0;
  out.camY = 0;
  out.throttle = 0;
  out.brake = 0;
  out.jump = false;
  out.handbrake = false;
  out.block = false;
  out.dismount = false;
  out.action = false;
  out.bikeOrHonk = false;
  out.lb = false;
  out.rb = false;
  out.jumpPressed = false;
  out.blockPressed = false;
  out.actionPressed = false;
  out.bikeOrHonkPressed = false;
  out.lbPressed = false;
  out.rbPressed = false;
  return out;
}

function writeRadial(ax, ay, dz, out, kx, ky, invertY) {
  const rx = clamp(ax, -1, 1);
  const ry = clamp(ay, -1, 1);
  const r = Math.hypot(rx, ry);
  if (r <= dz || r === 0) {
    out[kx] = 0;
    out[ky] = 0;
    return;
  }
  const s = Math.min(1, (r - dz) / (1 - dz)) / r;
  out[kx] = rx * s;
  out[ky] = (invertY ? -ry : ry) * s;
}

/**
 * Map a W3C standard Gamepad snapshot into `out` with zero allocations.
 * Negates axes[1] so pushing Left Stick forward/up produces moveY > 0.
 */
export function readGamepadState(pad, out = createGamepadState(), deadzone = DEFAULT_DEADZONE) {
  if (!pad || pad.connected === false) return resetState(out);

  const dz = clamp(deadzone, 0, 0.95);
  const axes = pad.axes;
  const buttons = pad.buttons;

  const prevJump = !!out.jump;
  const prevBlock = !!out.block;
  const prevAction = !!out.action;
  const prevBike = !!out.bikeOrHonk;
  const prevLb = !!out.lb;
  const prevRb = !!out.rb;

  out.connected = true;
  out.id = pad.id || "";
  out.index = Number.isFinite(pad.index) ? pad.index : 0;

  writeRadial(axes?.[0] ?? 0, axes?.[1] ?? 0, dz, out, "moveX", "moveY", true);
  writeRadial(axes?.[2] ?? 0, axes?.[3] ?? 0, dz, out, "camX", "camY", false);

  out.throttle = btnTrigger(buttons, 7);
  out.brake = btnTrigger(buttons, 6);

  const jump = btnPressed(buttons, 0);
  const block = btnPressed(buttons, 1);
  const action = btnPressed(buttons, 2);
  const bikeOrHonk = btnPressed(buttons, 3);
  const lb = btnPressed(buttons, 4);
  const rb = btnPressed(buttons, 5);

  out.jump = jump;
  out.handbrake = jump;
  out.block = block;
  out.dismount = block;
  out.action = action;
  out.bikeOrHonk = bikeOrHonk;
  out.lb = lb;
  out.rb = rb;

  out.jumpPressed = jump && !prevJump;
  out.blockPressed = block && !prevBlock;
  out.actionPressed = action && !prevAction;
  out.bikeOrHonkPressed = bikeOrHonk && !prevBike;
  out.lbPressed = lb && !prevLb;
  out.rbPressed = rb && !prevRb;

  out.active = out.moveX !== 0 || out.moveY !== 0 || out.camX !== 0 || out.camY !== 0
    || out.throttle > 0 || out.brake > 0
    || jump || block || action || bikeOrHonk || lb || rb;

  return out;
}

/**
 * Create a per-frame zero-allocation Gamepad poller.
 * Call `poll()` once per animation frame; reads `navigator.getGamepads?.()` into a single reused state object.
 */
export function createGamepadPoller({ deadzone = DEFAULT_DEADZONE, nav = globalThis.navigator } = {}) {
  let dz = clamp(deadzone, 0, 0.95);
  const state = createGamepadState();

  function pickPad() {
    const pads = nav?.getGamepads?.();
    if (!pads || !pads.length) return null;
    let first = null;
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (!p || p.connected === false) continue;
      if (p.mapping === "standard") return p;
      if (!first) first = p;
    }
    return first;
  }

  return {
    get state() { return state; },
    get deadzone() { return dz; },
    setDeadzone(next) { dz = clamp(next, 0, 0.95); },
    poll() {
      return readGamepadState(pickPad(), state, dz);
    },
  };
}
