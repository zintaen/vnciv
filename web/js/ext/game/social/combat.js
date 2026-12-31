// Player & NPC vitals, lighthearted 3-hit melee combat, helmet fall mitigation, spinning stars,
// comedic ragdoll ground slide, street stall healing, and "115" hospital revival. Pure JS.

import { downMs, LIMP_MS, stepOf } from "./weight.js";
import { flightFacing } from "../drive/crash.js";

export const MELEE_MOVES = Object.freeze([
  { step: 0, name: "jab", dmg: 12, range: 1.9, cooldownMs: 380, staminaCost: 8, knockback: 2.2, dizzyMs: 0, forceKnockdown: false },
  { step: 1, name: "hook", dmg: 16, range: 2.0, cooldownMs: 440, staminaCost: 12, knockback: 3.4, dizzyMs: 900, forceKnockdown: false },
  { step: 2, name: "shove_kick", dmg: 22, range: 2.2, cooldownMs: 560, staminaCost: 18, knockback: 6.8, dizzyMs: 2400, forceKnockdown: true },
]);

export const BATON_MOVE = Object.freeze({
  step: 3, name: "baton_swing", dmg: 12, range: 2.1, cooldownMs: 520, staminaCost: 0, knockback: 2.8, dizzyMs: 600, forceKnockdown: false,
});

export const REVIVE_SAFE_MS = 5000;
export const HOSPITAL_DELAY_MS = 3000;
export const GETUP_MS = 1150, DUST_MS = 2600; // (dust: how long they brush their clothes once up)
/** How far into getting up, 0.01–0.99, or 0; and whether they brush themselves now. */
export const getupOf = (v) => (v.state === "getup" ? clamp(1 - (v.stateMs || 0) / (v.getupMs || GETUP_MS), 0.001, 0.99) : 0), dusts = (v) => v.state === "ok" && v.dustMs > 0 && v.dustMs < (v.dustAll || DUST_MS) - 400, dustOf = (v) => clamp(1 - (v.dustMs || 0) / (v.dustAll || DUST_MS), 0, 1);
export const COMBO_WINDOW_MS = 1250;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Create initial vitals & status state for a human actor. */
export function createVitals({ maxHp = 100, maxStamina = 100, helmet = false } = {}) {
  return {
    hp: maxHp,
    maxHp,
    stamina: maxStamina,
    maxStamina,
    helmet: !!helmet,
    state: "ok", // ok | stagger | knockdown | getup | ko
    dizzyMs: 0,
    stateMs: 0,
    safeUntil: 0,
    sootMs: 0,
    lastHitAt: -Infinity,
    hitDir: "front",
    hatOff: false,
    hatOffMs: 0,
    comboStep: 0,
    lastAttackAt: -Infinity,
    attackReadyAt: 0,
    blockActive: false,
    hospitalMs: 0,
  };
}

/** Whether actor can initiate a melee strike right now. */
export function canMelee(vitals, now = 0) {
  if (!vitals || vitals.state === "ko" || vitals.state === "knockdown" || vitals.state === "getup") return false;
  if (now < vitals.attackReadyAt) return false;
  const nextStep = (now - vitals.lastAttackAt <= COMBO_WINDOW_MS) ? (vitals.comboStep + 1) % MELEE_MOVES.length : 0;
  return vitals.stamina >= MELEE_MOVES[nextStep].staminaCost;
}

/** Consume stamina, advance 3-hit combo, and return the executed move (or null if blocked by cooldown/stamina). */
export function startMelee(vitals, now = 0) {
  if (!canMelee(vitals, now)) return null;
  const step = (now - vitals.lastAttackAt <= COMBO_WINDOW_MS) ? (vitals.comboStep + 1) % MELEE_MOVES.length : 0;
  const move = MELEE_MOVES[step];
  vitals.stamina = clamp(vitals.stamina - move.staminaCost, 0, vitals.maxStamina);
  vitals.comboStep = step;
  vitals.lastAttackAt = now;
  vitals.attackReadyAt = now + move.cooldownMs;
  return { ...move };
}

/** on: the superhero is about, so nobody loses health, whatever hits them: him, what he threw, a blast, a fall (features/superhero.js). */
export const peace = { on: false };

/**
 * Apply lighthearted cartoon-realistic damage with 5s revival shield, block mitigation,
 * 50% helmet bonus against bike falls, spinning stars, and a hat that flies off.
 */
export function applyDamage(vitals, hit = {}, now = 0) {
  if (!vitals || vitals.state === "ko") return { applied: false, reason: "already_ko" };
  if (now < (vitals.safeUntil || 0)) return { applied: false, reason: "safe_shield" };

  const dmgIn = peace.on ? 0 : Math.max(0, hit.dmg || 0);
  const knockback = Math.max(0, hit.knockback || 0), step = hit.dv != null ? stepOf(hit.dv, hit.height, hit.old) : 0; // (dv: how much the blow changed their own speed: weight.js)
  const fromFall = !!hit.fromFall;
  const isBlast = !!hit.fromBlast;

  let mult = 1.0;
  if (fromFall && vitals.helmet) mult *= 0.5;
  if (vitals.blockActive && !fromFall && !isBlast) mult *= 0.4;

  const finalDmg = Math.max(0, Math.round(dmgIn * mult));
  vitals.hp = clamp(vitals.hp - finalDmg, 0, vitals.maxHp);
  if (finalDmg > 0 || knockback >= 1.5) {
    vitals.lastHitAt = now;
    vitals.hitDir = hit.dir || "front"; vitals.across = null;
  }

  if (hit.sootMs > 0) vitals.sootMs = Math.max(vitals.sootMs, hit.sootMs);
  if (!vitals.helmet && (hit.hatOff || step > 3 || knockback >= 6.0 || hit.forceKnockdown)) { // (a helmet is strapped on)
    vitals.hatOff = true;
    vitals.hatOffMs = Math.max(vitals.hatOffMs || 0, 2800);
  }

  let dizzyMs = hit.dizzyMs || 0;
  if (vitals.hp <= 0) {
    vitals.state = "ko";
    vitals.stateMs = HOSPITAL_DELAY_MS;
    vitals.hospitalMs = HOSPITAL_DELAY_MS;
    vitals.dizzyMs = HOSPITAL_DELAY_MS;
  } else if ((step > 2 || hit.dv == null && (hit.forceKnockdown || knockback >= 5.0)) && !(vitals.blockActive && !fromFall && !isBlast)) {
    vitals.state = "knockdown"; vitals.hard = clamp(Math.max(step / 5, dmgIn / 60), 0.2, 1);
    vitals.stateMs = step > 2 ? downMs(step, hit.dv) : 1300; vitals.fresh = true; // (who it is and how old says how long: bubble.js stepRise)
    if (step > 3) { vitals.limpMs = LIMP_MS; dizzyMs = Math.max(dizzyMs, vitals.stateMs); }
    dizzyMs = Math.max(dizzyMs, 2200);
    vitals.dizzyMs = Math.max(vitals.dizzyMs, dizzyMs);
  } else if (step > 0 || hit.dv == null && (finalDmg > 0 || knockback >= 2.0)) {
    if (vitals.state !== "knockdown") {
      vitals.state = "stagger";
      vitals.stateMs = step === 1 ? 200 : 450;
    }
    if (dizzyMs > 0) vitals.dizzyMs = Math.max(vitals.dizzyMs, dizzyMs);
  }

  return {
    applied: true,
    finalDmg,
    hp: vitals.hp,
    state: vitals.state,
    stars: vitals.dizzyMs > 0,
    hatOff: vitals.hatOff,
    sootMs: vitals.sootMs,
  };
}

/** Restore full health at the nearest hospital/clinic with a 5-second anti-spawn-camp shield. */
export function reviveAtHospital(vitals, hospitalPos = { x: 0, y: 0 }, now = 0) {
  vitals.hp = vitals.maxHp;
  vitals.stamina = vitals.maxStamina;
  vitals.state = "ok";
  vitals.stateMs = 0;
  vitals.dizzyMs = 0;
  vitals.hospitalMs = 0;
  vitals.sootMs = 0;
  vitals.hatOff = false;
  vitals.hatOffMs = 0;
  vitals.safeUntil = now + REVIVE_SAFE_MS;
  return {
    x: hospitalPos.x,
    y: hospitalPos.y,
    safeUntil: vitals.safeUntil,
    banner: "ĐI CẤP CỨU 115!",
  };
}

/** Restore HP and stamina when resting by a Vietnamese street food/drink stall (tra_da, pho, banh_mi). */
export function healAtStall(vitals, stallKind = "tra_da", dt = 1.0) {
  if (!vitals || vitals.state === "ko") return { hpAdded: 0, staminaAdded: 0 };
  const rates = stallKind === "pho"
    ? { hp: 45, stamina: 35 }
    : stallKind === "banh_mi"
      ? { hp: 40, stamina: 40 }
      : { hp: 25, stamina: 45 };
  const prevHp = vitals.hp;
  const prevStam = vitals.stamina;
  vitals.hp = clamp(vitals.hp + rates.hp * dt, 0, vitals.maxHp);
  vitals.stamina = clamp(vitals.stamina + rates.stamina * dt, 0, vitals.maxStamina);
  return { hpAdded: vitals.hp - prevHp, staminaAdded: vitals.stamina - prevStam };
}

/** Step status timers, natural stamina regen, and emit hospital revival ready signal when KO countdown finishes. */
export function stepVitals(vitals, dt = 0.016, opts = {}) {
  const ms = dt * 1000;
  vitals.dizzyMs = Math.max(0, vitals.dizzyMs - ms);
  vitals.sootMs = Math.max(0, vitals.sootMs - ms);
  if (vitals.state === "ok" && vitals.limpMs > 0) vitals.limpMs -= ms; // (once up again)
  if (vitals.dustMs > 0) vitals.dustMs -= ms;
  if ((vitals.hatOffMs || 0) > 0) vitals.hatOffMs = Math.max(0, vitals.hatOffMs - ms);

  if (vitals.state === "stagger" || vitals.state === "getup") {
    vitals.stateMs = Math.max(0, vitals.stateMs - ms);
    if (vitals.stateMs <= 0) {
      if (vitals.state === "getup") {
        vitals.hatOff = false;
        vitals.hatOffMs = 0;
        if (vitals.rise) { vitals.rise = null; vitals.dustMs = vitals.dustAll = DUST_MS * (vitals.dustK || 1); }
      }
      vitals.state = "ok";
    }
  } else if (vitals.state === "knockdown") {
    if (opts?.ragdollActive) {
      // Hold knockdown while sliding/tumbling; their own time on the ground begins once the body has stopped, while an arm or a leg still sinks (they waited 1.2 s for it and lay their own time after that)
      vitals.stateMs = Math.max(opts.stopped ? 0 : vitals.restMs || 950, vitals.stateMs - ms);
    } else {
      vitals.stateMs = Math.max(0, vitals.stateMs - ms);
      if (vitals.stateMs <= 0) {
        const way = opts.rise?.() || null; if (way?.over > 0.06 && (way.busy ? (vitals.lieAll || 0) < 25000 : (vitals.lieMs || 0) < way.wait)) { vitals.stateMs = 300; vitals.lieAll = (vitals.lieAll || 0) + 300; if (!way.busy) vitals.lieMs = (vitals.lieMs || 0) + 300; return { needsHospitalRevive: false }; } // (the way out leads over somebody who lies there: they let them get clear first; when nobody is on the way up, one of them begins)
        vitals.state = "getup"; vitals.lieMs = vitals.lieAll = 0; vitals.over = null;
        vitals.rise = way; vitals.stateMs = vitals.getupMs = vitals.rise?.ms || GETUP_MS; // (as long as the way they get up takes: rise.js)
      }
    }
  } else if (vitals.state === "ko") {
    vitals.hospitalMs = Math.max(0, vitals.hospitalMs - ms);
    if (vitals.hospitalMs <= 0) return { needsHospitalRevive: true };
  } else {
    vitals.stamina = clamp(vitals.stamina + 12.0 * dt, 0, vitals.maxStamina);
    if (vitals.hatOff && (vitals.hatOffMs || 0) <= 0) {
      vitals.hatOff = false;
    }
  }
  return { needsHospitalRevive: false };
}

/** Set a body flying: the actor {vitals} goes down along the flight (crash.js flightFacing) → the ragdoll and h, the
 *  heading it faces. */
export function throwBody({ x, y, z = 0.6, vx = 0, vy = 0, vz = 2.5, h = 0, spinRate = null, over }) {
  const f = flightFacing(vx, vy, h), v = Math.hypot(vx, vy);
  return { h: f.h, dir: f.dir, body: createRagdollBody({ x, y, z, vx, vy, vz, over, spinRate: spinRate ?? Math.min(5, v * 0.55) }) };
}
/** Create an airborne/sliding ragdoll body for inertial bike bail-outs or heavy knockdowns. */
export function createRagdollBody({ x = 0, y = 0, z = 0.6, vx = 0, vy = 0, vz = 2.5, yaw = 0, spinRate = 5, over } = {}) { // (over: how fast they go over, rad/s, + forwards: physics/doll.js; not said: by their speed)
  return { over, x, y, z, vx, vy, vz, yaw, roll: 0, targetRoll: null, spinRate, active: true, groundTimer: 0 };
}

/**
 * Lightweight inertial ragdoll slide simulation: gravity arc, ground friction, wall slide/bounce,
 * and smooth roll settling onto a resting supine/prone orientation before deactivation. hitFn(x, y, r, z, fx, fy): the
 * solids at the feet's height z for a step from (fx, fy).
 */
export function stepRagdollSlide(body, dt = 0.016, hitFn = null) {
  if (!body || !body.active) return false;
  dt = Math.min(dt, 0.1);
  const n = Math.max(1, Math.ceil(dt / 0.05), Math.min(8, Math.ceil((Math.hypot(body.vx, body.vy) * dt) / 0.25))); // (no thin post skipped in one frame)
  for (let i = 1; i < n && body.active; i++) slideOnce(body, dt / n, hitFn);
  return body.active && slideOnce(body, dt / n, hitFn);
}
const BODY_BOUNCE = 0.1, BODY_SCRUB = 0.7; // (a body crumples on what it hits: hardly any rebound, and it drags along it)
function slideOnce(body, dt, hitFn) {
  body.vz -= 9.81 * dt;
  const nx = body.x + body.vx * dt;
  const ny = body.y + body.vy * dt;

  if (hitFn && hitFn(nx, ny, 0.4, body.z, body.x, body.y)) {
    const hx = hitFn(nx, body.y, 0.4, body.z, body.x, body.y), hy = hitFn(body.x, ny, 0.4, body.z, body.x, body.y);
    if (!hx && hy) {
      body.x = nx;
      body.vy *= -BODY_BOUNCE;
      body.vx *= BODY_SCRUB;
    } else if (hx && !hy) {
      body.y = ny;
      body.vx *= -BODY_BOUNCE;
      body.vy *= BODY_SCRUB;
    } else {
      body.vx *= -BODY_BOUNCE;
      body.vy *= -BODY_BOUNCE;
    }
  } else {
    body.x = nx;
    body.y = ny;
  }

  body.z += body.vz * dt;
  if (body.z <= 0) {
    body.z = 0;
    if (Math.abs(body.vz) > 1.8) body.vz = -body.vz * 0.28;
    else body.vz = 0;

    // Ground sliding friction slows the tumble smoothly
    const friction = Math.exp(-5.2 * dt);
    body.vx *= friction;
    body.vy *= friction;
    body.spinRate *= friction;
    body.groundTimer += dt;
  } else {
    // Light air drag
    body.vx *= 1 - 0.15 * dt;
    body.vy *= 1 - 0.15 * dt;
  }

  const speed = Math.hypot(body.vx, body.vy);
  if (body.z === 0 && speed < 1.8) {
    if (body.targetRoll == null) {
      const bias = Math.abs(body.spinRate) > 0.6 ? Math.sign(body.spinRate) * 0.35 : 0;
      body.targetRoll = Math.round((body.roll + bias) / Math.PI) * Math.PI;
    }
    const maxRollStep = 0.30 * (dt / 0.05);
    const dRoll = (body.targetRoll - body.roll) * Math.min(1, 7.5 * dt);
    body.roll += Math.max(-maxRollStep, Math.min(maxRollStep, dRoll));
    body.spinRate *= Math.exp(-8 * dt);
  } else {
    body.targetRoll = null;
    body.roll += body.spinRate * dt;
  }

  const rollDone = body.targetRoll == null || Math.abs(body.targetRoll - body.roll) < 0.02;
  if (body.z === 0 && speed < 0.25 && body.groundTimer > 0.35 && rollDone) {
    body.vx = 0;
    body.vy = 0;
    body.spinRate = 0;
    if (body.targetRoll != null) body.roll = body.targetRoll;
    body.active = false;
  }
  return body.active;
}
