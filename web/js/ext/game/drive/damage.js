// Vehicle durability, 4-stage comedic breakdown (smoke -> black smoke -> fire -> explosion),
// mass-ratio collision resolution, and inertial bail-outs (brake flips & ejections).
// Pure JS (no DOM / three.js).
import { specOf } from "./specs.js";

export const DMG_STAGE = Object.freeze({
  OK: 0,
  WHITE_SMOKE: 1,
  BLACK_SMOKE: 2,
  FIRE: 3,
  WRECK: 4,
});

export const FIRE_COUNTDOWN_S = 4.0;
export const WRECK_CLEANUP_S = 45.0;
export const BLAST_RADIUS_M = 11.0;
export const BLAST_SOOT_MS = 10000;
export const FIRE_PANIC_RADIUS_M = 18.0;

export const MAX_HP_BY_KIND = Object.freeze({
  bicycle: 70,
  xichlo: 85,
  underbone: 100,
  scooter: 100,
  bagac: 140,
  sedan: 180,
  suv: 240,
  ambulance: 300,
  bus: 420,
  xuong: 90,
  boat_motor: 130,
});

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function detRng(seed) {
  let s = ((seed | 0) ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Create initial vehicle durability state for `kind`. */
export function createVehicleHealth(kind = "scooter", maxHp = MAX_HP_BY_KIND[kind] ?? 120) {
  specOf(kind);
  return {
    kind,
    hp: maxHp,
    maxHp,
    stage: DMG_STAGE.OK,
    brokenLightL: false,
    brokenLightR: false,
    steerBias: 0,
    burnTimer: 0,
    exploded: false,
    explodedAt: null,
    wreckCleanupAt: null,
  };
}

/** Map current hp ratio to DMG_STAGE 0..4. */
export function stageOf(vh) {
  if (vh.exploded || vh.hp <= 0) return vh.exploded ? DMG_STAGE.WRECK : DMG_STAGE.FIRE;
  const pct = (vh.hp / Math.max(1, vh.maxHp)) * 100;
  if (pct <= 10) return DMG_STAGE.FIRE;
  if (pct <= 30) return DMG_STAGE.BLACK_SMOKE;
  if (pct <= 60) return DMG_STAGE.WHITE_SMOKE;
  return DMG_STAGE.OK;
}

/** Speed multiplier caused by engine damage stage. */
export function speedScaleOf(vh) {
  switch (stageOf(vh)) {
    case DMG_STAGE.OK: return 1.0;
    case DMG_STAGE.WHITE_SMOKE: return 0.8;
    case DMG_STAGE.BLACK_SMOKE: return 0.55;
    case DMG_STAGE.FIRE: return 0.4;
    default: return 0;
  }
}

/**
 * Apply structural damage to a vehicle and return state transition events.
 * Triggers lights breakage, slight steering pull on heavy impacts, and starts the 4s burn countdown at FIRE.
 */
export function applyVehicleDamage(vh, amount, now = 0, { frontHit = false, overturned = false, rng = null } = {}) {
  const rand = rng || detRng((now | 0) ^ Math.round((vh.hp || 0) * 13));
  const ev = [];
  if (vh.stage === DMG_STAGE.WRECK || vh.exploded) return ev;

  const prevStage = vh.stage;
  if (amount > 0) vh.hp = clamp(vh.hp - amount, 0, vh.maxHp);

  if (frontHit && amount >= 10) {
    if (!vh.brokenLightL && rand() < 0.65) vh.brokenLightL = true;
    else if (!vh.brokenLightR && rand() < 0.65) vh.brokenLightR = true;
  }
  if (amount >= 18) {
    vh.steerBias = clamp(vh.steerBias + (rand() - 0.5) * 0.14, -0.18, 0.18);
  }

  let next = stageOf(vh);
  if (overturned && next < DMG_STAGE.FIRE) {
    vh.hp = Math.min(vh.hp, Math.max(1, vh.maxHp * 0.08));
    next = DMG_STAGE.FIRE;
  }

  vh.stage = next;
  if (next !== prevStage) {
    ev.push({ type: "stage_changed", from: prevStage, to: next, hp: vh.hp, at: now });
  }
  if (next === DMG_STAGE.FIRE && prevStage < DMG_STAGE.FIRE) {
    vh.burnTimer = FIRE_COUNTDOWN_S;
    ev.push({ type: "fire_start", burnTimer: vh.burnTimer, panicRadius: FIRE_PANIC_RADIUS_M, at: now });
  }
  return ev;
}

/**
 * Resolve collision or extreme hard braking for a vehicle and its rider.
 * - Uses true mass ratio so bicycle-hits-bus slams the bicycle rider while barely scratching the bus.
 * - Ejects open-cabin riders forward along their velocity vector on violent braking or high-speed collision.
 * - Wearing a helmet cuts rider inertial damage cleanly by 50%.
 */
export function resolveVehicleImpact({
  selfKind,
  selfHealth,
  selfSpeed = 0,
  selfHeading = 0,
  otherMass = Infinity,
  otherSpeed = 0,
  isWall = false,
  riderHelmet = false,
  riderSeated = true,
  hardBrakeDecel = 0,
  voluntaryJump = false,
  now = 0,
  thrown = null, // [vx, vy] the rider leaves with (crash.js riderThrow), else along the heading
} = {}) {
  const K = specOf(selfKind);
  const absV = Math.abs(selfSpeed);
  const relSpeed = absV + Math.abs(otherSpeed) * 0.5;
  const massFactor = otherMass === Infinity ? 1.0 : otherMass / (K.mass + otherMass);

  // Structural vehicle damage (ignore minor scrapes < 2.5 m/s)
  let vehDmg = 0;
  let healthEvents = [];
  if (relSpeed >= 2.5 && (isWall || otherMass > 0)) {
    const raw = (relSpeed - 1.8) * 3.1 * massFactor * (isWall ? 1.1 : 1.0);
    vehDmg = Math.max(0, Math.round(raw * 10) / 10);
    if (selfHealth && vehDmg > 0) {
      healthEvents = applyVehicleDamage(selfHealth, vehDmg, now, { frontHit: selfSpeed >= 0 });
    }
  }

  // Inertial bail-out (emergency hard braking over handlebars on bikes at speed, violent collisions, or jumping off moving rides)
  const brakeBail = riderSeated && K.openCabin && hardBrakeDecel > 12.5 && absV > 10.5;
  const crashBail = riderSeated && relSpeed > K.bailSpeed / Math.max(0.25, massFactor) && (isWall || otherMass >= K.mass * 0.35);
  const jumpBail = riderSeated && voluntaryJump && absV > 4.5;

  let bailOut = null;
  if (brakeBail || crashBail || jumpBail) {
    const ejectSpeed = Math.max(2.5, thrown ? Math.hypot(thrown[0], thrown[1]) : absV * 0.85);
    const dir = thrown && Math.hypot(thrown[0], thrown[1]) > 0.1 ? Math.atan2(thrown[1], thrown[0]) : selfSpeed >= 0 ? selfHeading : selfHeading + Math.PI;
    const baseDmg = brakeBail
      ? (absV - 6.0) * 2.4
      : jumpBail
        ? (absV - 3.5) * 1.4
        : (relSpeed - K.bailSpeed * 0.65) * 2.8 * massFactor;
    const clampedBase = clamp(Math.round(baseDmg), 6, 65);
    const riderDamage = riderHelmet ? Math.round(clampedBase * 0.5) : clampedBase;

    bailOut = {
      ejected: true,
      cause: brakeBail ? "hard_brake" : jumpBail ? "jump" : "crash",
      vx: Math.cos(dir) * ejectSpeed,
      vy: Math.sin(dir) * ejectSpeed,
      vz: clamp(1.2 + ejectSpeed * 0.2, 1.6, 4.5),
      spinRate: (brakeBail ? 6.5 : 4.8),
      riderDamage,
      helmetReduced: !!riderHelmet,
      hatOff: !riderHelmet || relSpeed > 12,
      sandalOff: relSpeed > 10 || hardBrakeDecel > 17,
    };
  }

  // Outward impulse delivered to the struck target (pedestrian or lighter vehicle)
  const impactMomentum = K.mass * relSpeed;
  const otherImpulseSpeed = otherMass === Infinity
    ? 0
    : clamp(impactMomentum / Math.max(70, K.mass + otherMass) * 1.35, 0, 22);

  return {
    massFactor,
    vehDmg,
    healthEvents,
    bailOut,
    otherImpulse: {
      speed: otherImpulseSpeed,
      vx: Math.cos(selfHeading) * otherImpulseSpeed,
      vy: Math.sin(selfHeading) * otherImpulseSpeed,
    },
  };
}

/**
 * Step ongoing damage timers (sputtering stalls at black smoke, 4s burn countdown -> explosion, wreck cleanup at 45s).
 */
export function stepVehicleHealth(vh, dt, now = 0, rng = null) {
  const rand = rng || detRng((now | 0) ^ Math.round((vh.hp || 0) * 31));
  const ev = [];
  if (vh.stage === DMG_STAGE.BLACK_SMOKE && rand() < 0.14 * dt) {
    ev.push({ type: "stall", durationS: 0.6 });
  } else if (vh.stage === DMG_STAGE.FIRE && !vh.exploded) {
    vh.burnTimer = Math.max(0, vh.burnTimer - dt);
    if (vh.burnTimer <= 0) {
      vh.hp = 0;
      vh.stage = DMG_STAGE.WRECK;
      vh.exploded = true;
      vh.explodedAt = now;
      vh.wreckCleanupAt = now + WRECK_CLEANUP_S * 1000;
      ev.push({ type: "explode", radius: BLAST_RADIUS_M, sootMs: BLAST_SOOT_MS, at: now });
    }
  } else if (vh.stage === DMG_STAGE.WRECK && vh.wreckCleanupAt != null && now >= vh.wreckCleanupAt) {
    ev.push({ type: "wreck_clear", at: now });
  }
  return ev;
}

/**
 * Compute radial blast shockwave, comical soot duration, and knockback for nearby entities.
 */
export function computeBlastEffects(origin, entities, radius = BLAST_RADIUS_M) {
  const out = [];
  for (const e of entities || []) {
    const dx = e.x - origin.x;
    const dy = e.y - origin.y;
    const dist = Math.hypot(dx, dy);
    if (dist > radius) continue;

    const falloff = clamp(1 - dist / radius, 0.12, 1.0);
    const nx = dist > 0.05 ? dx / dist : 1;
    const ny = dist > 0.05 ? dy / dist : 0;
    const isVeh = !!e.kind && !!MAX_HP_BY_KIND[e.kind];
    const baseDmg = isVeh ? 95 : 58;
    const rawDmg = Math.round(baseDmg * falloff);
    const dmg = !isVeh && e.helmet ? Math.round(rawDmg * 0.75) : rawDmg;
    const massScale = clamp(140 / Math.max(70, e.mass || 70), 0.2, 1.35);
    const knockback = clamp(12.5 * falloff * massScale, 1.5, 16);

    out.push({
      id: e.id,
      dist: Math.round(dist * 10) / 10,
      dmg,
      kx: nx * knockback,
      ky: ny * knockback,
      kz: clamp(4.8 * falloff * massScale, 1.0, 7.0),
      knockback,
      sootMs: BLAST_SOOT_MS,
      hatOff: true,
      dizzyMs: isVeh ? 0 : Math.round(2800 * falloff),
    });
  }
  return out;
}
