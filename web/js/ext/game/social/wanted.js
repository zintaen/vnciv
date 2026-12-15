// Lighthearted 1-4 star Vietnamese street wanted & police pursuit logic. Pure JS.

export const OFFENSES = Object.freeze({
  BUMP_PED: 15,
  ASSAULT_PED: 25,
  CARJACK: 45,
  HIT_OFFICER: 60,
  VEHICLE_EXPLOSION: 90,
  RESIST_ARREST: 40,
});

export const STAR_THRESHOLDS = Object.freeze([0, 20, 60, 130, 230]);
export const COOLDOWN_MS = Object.freeze([0, 18000, 28000, 42000, 60000]);
export const ARREST_RADIUS_M = 2.2;
export const ARREST_HOLD_S = 2.0;

/** Compute wanted star level (0..4) from numeric heat. */
export function starsForHeat(heat) {
  for (let s = 4; s >= 1; s--) {
    if (heat >= STAR_THRESHOLDS[s]) return s;
  }
  return 0;
}

/** Create initial wanted tracking state. */
export function createWantedState() {
  return {
    heat: 0,
    stars: 0,
    lastSeenAt: 0,
    lastSeenPos: null,
    evadeMsLeft: 0,
    arrestHoldS: 0,
    bustedCount: 0,
    evading: false,
  };
}

/** Clear active wanted stars, heat, evasion and arrest timers (e.g. upon 115 hospital revival). */
export function clearWanted(w) {
  if (!w) return w;
  w.heat = 0;
  w.stars = 0;
  w.lastSeenAt = 0;
  w.lastSeenPos = null;
  w.evadeMsLeft = 0;
  w.arrestHoldS = 0;
  w.evading = false;
  return w;
}

/** Add an offense (key from OFFENSES or numeric heat), updating stars and resetting evasion cooldown. */
export function addOffense(w, offense, now = 0, pos = null) {
  const delta = typeof offense === "number" ? offense : (OFFENSES[offense] ?? 0);
  if (delta <= 0) return { stars: w.stars, elevated: false };

  const prevStars = w.stars;
  w.heat = Math.min(400, w.heat + delta);
  w.stars = starsForHeat(w.heat);
  w.lastSeenAt = now;
  if (pos) w.lastSeenPos = { x: pos.x, y: pos.y };
  w.evadeMsLeft = COOLDOWN_MS[w.stars] || 0;
  w.evading = false;
  w.arrestHoldS = 0;

  return { stars: w.stars, elevated: w.stars > prevStars, prevStars };
}

/**
 * Step wanted evasion, line-of-sight detection (narrow alleys & switched vehicles help lose heat faster),
 * and comedic arrest ("Mời về phường uống nước chè!") when cornered while stationary/KO.
 */
export function stepWanted(w, {
  playerPos = { x: 0, y: 0 },
  playerSpeed = 0,
  playerKo = false,
  playerAttacking = false,
  inAlley = false,
  switchedVehicle = false,
  officers = [],
  stationPos = { x: 0, y: 0 },
  dt = 0.016,
  now = 0,
} = {}) {
  if (w.stars <= 0) return [];
  const ev = [];

  const sightScale = (inAlley ? 0.55 : 1.0) * (switchedVehicle ? 0.72 : 1.0);
  const losRadius = (26 + w.stars * 8) * sightScale;

  let spotted = false;
  let closestOfficerDist = Infinity;
  for (const off of officers) {
    const st = off?.state ?? off?.vitals?.state;
    if (st === "ko" || st === "knockdown") continue;
    const d = Math.hypot((off.x || 0) - playerPos.x, (off.y || 0) - playerPos.y);
    if (d < closestOfficerDist) closestOfficerDist = d;
    const r = (off.sightRadius ?? losRadius) * sightScale;
    if (d <= r) spotted = true;
  }

  // Check arrest when cornered and slow/KO (paused while actively throwing punches/kicks in defense)
  if (closestOfficerDist <= ARREST_RADIUS_M && (playerKo || (Math.abs(playerSpeed) < 1.0 && !playerAttacking))) {
    const prevHold = w.arrestHoldS;
    w.arrestHoldS += dt;
    if (prevHold < 0.6 && w.arrestHoldS >= 0.6 && !playerKo) {
      ev.push({ type: "arrest_warning", at: now });
    }
    if (w.arrestHoldS >= ARREST_HOLD_S || playerKo) {
      w.heat = 0;
      w.stars = 0;
      w.evadeMsLeft = 0;
      w.arrestHoldS = 0;
      w.evading = false;
      w.bustedCount += 1;
      ev.push({
        type: "busted",
        x: stationPos.x,
        y: stationPos.y,
        text: "Mời về phường uống nước chè!",
        at: now,
      });
      return ev;
    }
  } else {
    w.arrestHoldS = Math.max(0, w.arrestHoldS - dt * 1.5);
  }

  if (spotted) {
    w.lastSeenAt = now;
    w.lastSeenPos = { x: playerPos.x, y: playerPos.y };
    w.evadeMsLeft = COOLDOWN_MS[w.stars];
    w.evading = false;
  } else {
    w.evading = true;
    const decayRate = inAlley ? 1.45 : 1.0;
    w.evadeMsLeft = Math.max(0, w.evadeMsLeft - dt * 1000 * decayRate);
    if (w.evadeMsLeft <= 0) {
      w.heat = 0;
      w.stars = 0;
      w.evading = false;
      w.arrestHoldS = 0;
      ev.push({ type: "escaped", at: now });
    }
  }

  return ev;
}

export const VEHICLE_PURSUIT_MIN_STARS = 3;

/** Return desired Vietnamese law-enforcement units per star level. */
export function desiredResponderPlan(stars) {
  switch (stars | 0) {
    case 1: return { foot: 2, moto: 0, patrol_car: 0, label: "Bảo vệ / Dân phòng" };
    case 2: return { foot: 1, moto: 2, patrol_car: 0, label: "CSGT / Công an tuần tra xe máy" };
    case 3: return { foot: 1, moto: 2, patrol_car: 2, label: "Xe tuần tra lập chốt ngã tư" };
    case 4: return { foot: 2, moto: 3, patrol_car: 3, label: "Nhiều tổ tuần tra phối hợp" };
    default: return { foot: 0, moto: 0, patrol_car: 0, label: "" };
  }
}

/** Return active 3-4 star pursuit vehicle counts mapped to vehicle variant roles (`police_moto`, `police_truck`). */
export function pursuitVehicleCounts(stars) {
  const s = Math.min(4, Math.max(0, stars | 0));
  if (s < VEHICLE_PURSUIT_MIN_STARS) {
    return { police_moto: 0, police_truck: 0, total: 0 };
  }
  const plan = desiredResponderPlan(s);
  return {
    police_moto: plan.moto,
    police_truck: plan.patrol_car,
    total: plan.moto + plan.patrol_car,
  };
}
