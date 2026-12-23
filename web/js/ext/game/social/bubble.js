// 40m Living Simulation Bubble (Promote / Demote orchestrator) tying together traits, stimulus bus,
// comedic melee combat, inertial bike falls, vehicle explosions, street food healing, and Vietnam 1-4 star wanted loop.
// Pure JS facade ready for 3D mode.js wiring in Phase 2.
import { createDriveState, specOf } from "../drive/specs.js";
import { createVehicleHealth, resolveVehicleImpact, stepVehicleHealth, computeBlastEffects, DMG_STAGE } from "../drive/damage.js";
import { BODY, RIDER_KG, PUSH_V, boxDist, pedThrow } from "../drive/crash.js";
import { deriveSocialProfile } from "./traits.js";
import { createStimulusBus, STIMULI } from "./stimulus.js";
import { pickChatter, roleChatterKey } from "./chatter.js";
import { createVitals, applyDamage, startMelee, stepVitals, stepRagdollSlide, throwBody, healAtStall, reviveAtHospital, createRagdollBody, MELEE_MOVES, BATON_MOVE } from "./combat.js";
import { createWantedState, clearWanted, addOffense, stepWanted, desiredResponderPlan } from "./wanted.js";
import { evaluateNpcDecision } from "./brain.js";
import { createReputationState, recordSocialAction } from "./reputation.js";
import {
  createPursuitState, stepPursuit, getPursuitRenderList, nearestRoadPoint, computeSirenState, computeBeaconState,
} from "./pursuit.js";
import { createEmsState, stepEms, takeAmbulance, getEmsVehicles, getEmsSirenState } from "./ems.js";
export { getEmsVehicles, getEmsSirenState };

export const PROMOTE_R = 40;
export const DEMOTE_R = 55;
export const MID_R = 90;
export const MAX_ACTIVE_NPCS = 36;
export const MAX_ACTIVE_VEHICLES = 18;
export const PLAYER_SPAWN_MIN_M = 1.25;
export const PLAYER_STAND_MIN_M = 0.85;

/** Clean contextual Vietnamese dialogue pools for sidewalk huddles, market bargaining, stool dining, and ride hailing. */
export const DIALOGUE_POOLS = Object.freeze({
  market_bargain: {
    north: ["Bớt chút đi chị ơi, em lấy hai cân!", "Tươi ngon thế này mở hàng cho em giá đẹp nhé!", "Cân đủ cho bác đấy, không đâu rẻ bằng đâu!"],
    central: ["Bớt chút đỉnh đi o ơi, mua quen mà!", "Mớ rau ni tươi rói, lấy giùm tui hai bó nghe!", "Giá ni sát gốc rồi mô, bớt thêm lỗ vốn mất!"],
    south: ["Bớt chút đi cô hai ơi, mua ủng hộ nè!", "Hàng mới về tươi roi rói, trả giá chi tội nghiệp!", "Tính tròn hai chục ngàn cho gọn ha chị!"],
  },
  tra_da_chat: {
    north: ["Làm cốc trà đá mát ruột rồi đi tiếp bác!", "Dạo này phố xá đông vui hẳn lên nhỉ!", "Ngồi làm ngụm trà nghe chuyện xóm mình tí!"],
    central: ["Ngồi nhâm nhi ly trà đá cho đỡ nắng nghe!", "Bữa ni trời mát, ngồi hóng gió xíu đã!", "Chuyện khu mình dạo ni rộn ràng ghê ta!"],
    south: ["Làm ly trà đá giải nhiệt đã bạn ơi!", "Chuyện xóm mình dạo này xôm tụ ghê ha!", "Ngồi ghế cóc uống trà tám chuyện xíu nè!"],
  },
  pho_patron: {
    north: ["Bát phở nóng hổi, thêm quẩy giòn là hết ý!", "Cho thêm ít chanh ớt nữa bác chủ quán ơi!", "Làm ngụm trà đá sau bữa sáng tỉnh cả người!"],
    central: ["Tô bún nóng nghi ngút ngon bá cháy!", "Ngồi ghế nhựa ăn sáng vỉa hè mới đúng điệu!", "Cho thêm chén nước mắm ớt nghe cô ơi!"],
    south: ["Tô phở tái nạm thơm phức luôn nè!", "Ngồi quán cóc ăn sáng uống trà đá quá đã!", "Cho thêm đĩa giá trụng nữa nha anh chủ!"],
  },
  hail_ride: {
    north: ["Xe ôm ơi, cho em ra đầu phố với!", "Bác tài ơi đợi cháu một chút!", "Taxi ơi, đi hướng hồ đây ạ!"],
    central: ["Xe ôm ơi, chở giùm tui ra chợ chút nghe!", "Anh tài ơi, dừng lại cho quá giang với!", "Đón xe ra bến chút mô!"],
    south: ["Xe ôm ơi, chở con ra ngã tư với!", "Anh tài xế ơi ghé vô đây nè!", "Bắt chiếc xe chạy qua chợ cái đã!"],
  },
});

/** Pick a contextual Vietnamese dialogue string from DIALOGUE_POOLS by pool key, profile region, and seed. */
export function pickDialogue(kind, profile = {}, seed = 0) {
  const bucket = DIALOGUE_POOLS[kind];
  if (!bucket) return "";
  const reg = profile?.region && bucket[profile.region] ? profile.region : "north";
  const lines = bucket[reg];
  return lines[Math.abs(seed | 0) % lines.length];
}

/** Create the top-level living world container. */
export function createSocialWorld({ region = "north", hospitalPos = { x: 120, y: 120 }, stationPos = { x: -120, y: -120 }, graph = null } = {}) {
  const pursuit = createPursuitState();
  const ems = createEmsState();
  return {
    region,
    hospitalPos,
    stationPos,
    roadGraph: graph,
    pursuit,
    pursuitSiren: pursuit.siren,
    ems,
    emsSiren: ems.siren,
    npcs: new Map(),
    vehicles: new Map(),
    officers: new Map(),
    stalls: [], // [{ id, kind: "tra_da"|"pho"|"banh_mi"|"market", x, y }]
    bus: createStimulusBus(),
    wanted: createWantedState(),
    reputation: createReputationState(),
    ragdolls: new Map(),
    pendingEvents: [],
    lastCleanupAt: 0,
    lastWitnessReportAt: -Infinity,
  };
}

/** Return active 3-4 star police pursuit vehicle descriptors for 3D rendering. */
export function getPursuitVehicles(world, nowMs = 0) {
  return getPursuitRenderList(world?.pursuit, nowMs);
}

/** The player takes responder u (getPursuitVehicles, getEmsVehicles): it is no longer the police's or the ambulance's. */
export function takeResponder(world, u, now = 0) {
  if (u.role === "ambulance") takeAmbulance(world.ems, now);
  else world.pursuit?.units?.delete(u.id);
}

/** Return current spatial siren state (`active`, `audible`, `closestDist`, `gain`, `emitters`) for M4 audio. */
export function getPursuitSirenState(world) {
  return world?.pursuit?.siren || { active: false, audible: false, closestDist: Infinity, gain: 0, emitters: [] };
}

function isObstHit(obst, x, y, r = 0.4) {
  if (!obst) return false;
  if (typeof obst === "function") return !!obst(x, y, r);
  if (Array.isArray(obst)) {
    for (const o of obst) {
      if (!o) continue;
      const ox = o.x ?? o[0], oy = o.y ?? o[1], or = o.r ?? o[2] ?? 0.4;
      if (Number.isFinite(ox) && Number.isFinite(oy) && Math.hypot(x - ox, y - oy) < or + r) return true;
    }
  }
  return false;
}

function isEnvBlocked(x, y, r, env = {}, player = null, minPlayerDist = 0) {
  if (env.hit && env.hit(x, y, r)) return true;
  if (env.solid && env.solid(x, y, r)) return true;
  if (env.obst && isObstHit(env.obst, x, y, r)) return true;
  if (player && minPlayerDist > 0 && Math.hypot(x - player.x, y - player.y) < minPlayerDist) return true;
  return false;
}

function findClearSpotNear(x, y, r, env = {}, player = null, minPlayerDist = PLAYER_SPAWN_MIN_M, seed = 0, maxR = 3.0) {
  if (!isEnvBlocked(x, y, r, env, player, minPlayerDist)) return { x, y };
  const baseAng = player && Math.hypot(x - player.x, y - player.y) > 1e-4
    ? Math.atan2(y - player.y, x - player.x)
    : ((Math.abs(seed | 0) * 2.399963) % (Math.PI * 2));
  for (const rad of [0.6, 1.1, 1.6, 2.2, 3.0]) {
    if (rad > maxR) break;
    for (let k = 0; k < 12; k++) {
      const ang = baseAng + (k % 2 === 0 ? k : -k) * (Math.PI / 6);
      const cx = x + Math.cos(ang) * rad;
      const cy = y + Math.sin(ang) * rad;
      if (!isEnvBlocked(cx, cy, r, env, player, minPlayerDist)) return { x: cx, y: cy };
    }
  }
  if (player && minPlayerDist > 0) {
    const px = player.x + Math.cos(baseAng) * minPlayerDist;
    const py = player.y + Math.sin(baseAng) * minPlayerDist;
    if (Math.hypot(px - x, py - y) <= maxR && !isEnvBlocked(px, py, r, env, null, 0)) return { x: px, y: py };
  }
  return null;
}

function moveNpcAvoidingWalls(npc, dx, dy, speed, dt, hitOrEnv) {
  const dist = Math.hypot(dx, dy);
  if (dist <= 1e-4) return false;
  const step = Math.min(dist, speed * dt);
  const ux = dx / dist, uy = dy / dist;
  const env = typeof hitOrEnv === "function" ? { hit: hitOrEnv } : (hitOrEnv || {});
  const can = (x, y) => !isEnvBlocked(x, y, 0.35, env);
  if (can(npc.x + ux * step, npc.y + uy * step)) {
    npc.x += ux * step;
    npc.y += uy * step;
    npc.yaw = Math.atan2(uy, ux) + Math.PI / 2;
    return true;
  }
  if (Math.abs(ux) > 0.15 && can(npc.x + ux * step, npc.y)) {
    npc.x += ux * step;
    npc.yaw = Math.atan2(0, ux) + Math.PI / 2;
    return true;
  }
  if (Math.abs(uy) > 0.15 && can(npc.x, npc.y + uy * step)) {
    npc.y += uy * step;
    npc.yaw = Math.atan2(uy, 0) + Math.PI / 2;
    return true;
  }
  const baseAng = Math.atan2(uy, ux);
  for (const off of [Math.PI / 3, -Math.PI / 3, (2 * Math.PI) / 3, (-2 * Math.PI) / 3]) {
    const vx = Math.cos(baseAng + off), vy = Math.sin(baseAng + off);
    if (can(npc.x + vx * step, npc.y + vy * step)) {
      npc.x += vx * step;
      npc.y += vy * step;
      npc.yaw = Math.atan2(vy, vx) + Math.PI / 2;
      return true;
    }
  }
  return false;
}

function isProtectedFromDemote(npc, now) {
  if (!npc) return false;
  if (npc.vitals?.state !== "ok" || (npc.vitals?.dizzyMs || 0) > 0 || (npc.vitals?.sootMs || 0) > 0) return true;
  if (npc.intent?.urgent || npc.commitUntil > now) return true;
  if (npc.profile?.isOfficer && (npc.chasing || npc.dispatchedOfficer)) return true;
  return false;
}

/** A thrown body meets the people in its way: it gives the one it strikes half of its speed (equal masses), and a hard
 *  blow knocks them down too. */
function bodyMeetsPeople(world, body, selfId, now) {
  const v = Math.hypot(body.vx, body.vy);
  if (v < 1.5 || body.z > 1.5) return;
  for (const n of world.npcs.values()) {
    if (n.id === selfId || n.vitals.state !== "ok" || n.inVehicleId || world.ragdolls.has(n.id)) continue;
    const dx = n.x - body.x, dy = n.y - body.y, d = Math.hypot(dx, dy) || 1, along = (body.vx * dx + body.vy * dy) / d;
    if (d > 0.6 || along <= 0.5) continue;
    const px = (dx / d) * along * 0.5, py = (dy / d) * along * 0.5;
    body.vx -= px; body.vy -= py;
    const hard = along > 3, f = throwBody({ x: n.x, y: n.y, z: 0.05, vx: px, vy: py, vz: 0.8, h: n.yaw - Math.PI / 2 });
    applyDamage(n.vitals, { dmg: Math.round(along), knockback: hard ? 5.5 : 2.2, forceKnockdown: hard, dir: f.dir }, now);
    if (hard) { n.yaw = f.h + Math.PI / 2; world.ragdolls.set(n.id, f.body); }
  }
}
/** One step of the thrown body of selfId (the player's own: features/living.js): the ground, the solids hit() knows
 *  (stepRagdollSlide) and the people in its way. → true while it moves. */
export function stepThrown(world, body, selfId, dt, hit, now) {
  bodyMeetsPeople(world, body, selfId, now);
  return stepRagdollSlide(body, dt, hit);
}

/** Register a pulled-out traffic driver directly into world.npcs & ragdolls so they visibly tumble, get up, and react. */
export function registerEjectedDriver(world, {
  id, x, y, yaw = 0, char = "rider", paints = ["#3b5a7a", "#2f3a4f"], hat = null,
  profile = null, reaction = "chase_carjacker", pushX = 2.5, pushY = 0, now = 0,
  playerPos = null, hit = null, solid = null, obst = null, thrown = null,
} = {}) {
  if (!world || !id) return null;
  const seed = Math.abs([...String(id)].reduce((h, c) => ((h * 31 + c.charCodeAt(0)) | 0), 7));
  const pPos = playerPos || world.lastPlayerPos || null;
  const clear = thrown ? { x, y } : findClearSpotNear(x, y, 0.4, { hit, solid, obst }, pPos, PLAYER_SPAWN_MIN_M, seed, 3.0);
  const sx = clear ? clear.x : x;
  const sy = clear ? clear.y : y;
  const prof = profile || deriveSocialProfile(id, { region: world.region || "south" });
  const vitals = createVitals({ maxHp: 90, helmet: hat === "hat_helmet" });
  const npc = {
    id,
    seed,
    dynamic: true,
    char,
    paints,
    hat,
    x: sx,
    y: sy,
    yaw,
    vx: 0,
    vy: 0,
    actualSpeed: 0,
    profile: prof,
    vitals,
    intent: {
      action: reaction || "chase_carjacker",
      targetId: "me",
      targetPos: { x: sx, y: sy },
      score: 2.1,
      urgent: true,
    },
    commitUntil: now + 5000,
    inVehicleId: null,
    lastAttackAt: -Infinity,
    attack: null,
    attackCount: 0,
    pendingChatter: null,
  };
  world.npcs.set(id, npc);
  if (thrown) { // knocked off (or over) by a crash {vx, vy, vz, z, dmg}; {} : unhurt, just getting out of the car
    if (thrown.vx == null) return npc;
    const f = throwBody({ x, y, h: yaw - Math.PI / 2, ...thrown });
    npc.yaw = f.h + Math.PI / 2;
    applyDamage(vitals, { dmg: thrown.dmg ?? 12, knockback: 5.5, dizzyMs: 1800, forceKnockdown: true, dir: f.dir, fromFall: true }, now);
    world.ragdolls.set(id, f.body);
    return npc;
  }
  applyDamage(vitals, { dmg: 8, knockback: 5.5, dizzyMs: 1800, forceKnockdown: true }, now);
  world.ragdolls.set(id, createRagdollBody({
    x: sx, y: sy, z: 0.25, vx: pushX, vy: pushY, vz: 2.2, yaw, spinRate: 4.5,
  }));
  return npc;
}

function isVehicleProtected(v) {
  if (!v) return false;
  if (v.controller === "player") return true;
  if (v.health && v.health.stage >= DMG_STAGE.FIRE) return true;
  return false;
}

/**
 * Promote nearby rail NPCs/vehicles within PROMOTE_R (capped cleanly for 60 FPS on desktop)
 * and demote calm distant entities past DEMOTE_R.
 */
export function syncBubble(world, player, railNpcs = [], railVehicles = [], now = 0, env = {}) {
  const promotedNpcs = [];
  const promotedVehs = [];
  world.lastPlayerPos = { x: player.x, y: player.y };

  // Continuously keep calm rail-bound NPCs synced with their visual rail positions (respecting player & trunk clearance)
  for (const n of railNpcs) {
    const npc = world.npcs.get(n.id);
    if (npc && !npc.dynamic && npc.vitals.state === "ok" && (!npc.intent || npc.intent.action === "routine") && !world.ragdolls.has(n.id) && !npc.dispatchedOfficer) {
      let nx = n.x, ny = n.y;
      if (isEnvBlocked(nx, ny, 0.4, env, player, PLAYER_STAND_MIN_M)) {
        const clear = findClearSpotNear(nx, ny, 0.4, env, player, PLAYER_STAND_MIN_M, npc.seed, 2.2);
        if (clear) { nx = clear.x; ny = clear.y; }
      }
      npc.x = nx;
      npc.y = ny;
      if (n.yaw != null) npc.yaw = n.yaw;
    }
  }

  // Promote nearest NPCs within 40m
  const npcCandidates = railNpcs
    .map((n) => ({ n, d: Math.hypot((n.x || 0) - player.x, (n.y || 0) - player.y) }))
    .filter((o) => o.d <= PROMOTE_R && !world.npcs.has(o.n.id))
    .sort((a, b) => a.d - b.d);

  for (const { n } of npcCandidates) {
    if (world.npcs.size >= MAX_ACTIVE_NPCS) break;
    const profile = deriveSocialProfile(n.persona || n.id, { region: world.region, roleOverride: n.role });
    let nx = n.x, ny = n.y;
    if ((env.solid || env.obst || env.avoidPlayerOverlap) && isEnvBlocked(nx, ny, 0.4, env, player, PLAYER_SPAWN_MIN_M)) {
      const clear = findClearSpotNear(nx, ny, 0.4, env, player, PLAYER_SPAWN_MIN_M, n.seed ?? 0, 2.5);
      if (clear) { nx = clear.x; ny = clear.y; }
    }
    const npc = {
      id: n.id,
      seed: n.seed ?? 0,
      x: nx,
      y: ny,
      yaw: n.yaw ?? 0,
      vx: 0,
      vy: 0,
      profile,
      vitals: createVitals({ maxHp: 100, helmet: profile.hasHelmet }),
      intent: { action: "routine", score: 0.35 },
      commitUntil: 0,
      inVehicleId: n.inVehicleId || null,
      lastAttackAt: -Infinity,
      attack: null,
      attackCount: 0,
      actualSpeed: 0,
      dynamic: false,
      npcAction: null,
      stoolGesture: null,
      chatPhase: ((n.seed ?? 0) % 7) * 0.85,
      lastAmbientChatterAt: -Infinity,
      pendingChatter: null,
    };
    world.npcs.set(npc.id, npc);
    promotedNpcs.push(npc.id);
  }

  // Continuously keep un-hijacked AI traffic vehicles synced with sim positions & types
  for (const v of railVehicles) {
    const veh = world.vehicles.get(v.id);
    if (veh && (veh.controller === "ai" || v.moved)) {
      veh.x = v.x;
      veh.y = v.y;
      veh.h = v.h ?? veh.h;
      if (v.kind && v.kind !== veh.kind) {
        veh.kind = v.kind;
        veh.r = specOf(v.kind).r;
      }
      veh.drive.v = v.v ?? 0;
      veh.drive.h = v.h ?? veh.h;
      veh.drive.mh = v.mh ?? null; // (the way it slides, when knocked away)
    }
  }

  // Promote nearest vehicles within 40m
  const vehCandidates = railVehicles
    .map((v) => ({ v, d: Math.hypot((v.x || 0) - player.x, (v.y || 0) - player.y) }))
    .filter((o) => o.d <= PROMOTE_R && !world.vehicles.has(o.v.id))
    .sort((a, b) => a.d - b.d);

  for (const { v } of vehCandidates) {
    if (world.vehicles.size >= MAX_ACTIVE_VEHICLES) break;
    const kind = v.kind || "scooter";
    const drive = createDriveState(kind, { x: v.x, y: v.y, h: v.h ?? 0 });
    drive.v = v.v ?? 0;
    const veh = {
      id: v.id,
      kind,
      x: v.x,
      y: v.y,
      h: v.h ?? 0,
      r: specOf(kind).r,
      controller: v.controller || (v.driverId ? "ai" : "empty"),
      driverId: v.driverId || null,
      locked: !!v.locked,
      drive,
      health: createVehicleHealth(kind),
      arguingUntil: 0,
    };
    world.vehicles.set(veh.id, veh);
    promotedVehs.push(veh.id);
  }

  // Demote calm entities past DEMOTE_R (55m hysteresis avoids thrashing)
  const demotedNpcs = [];
  for (const [id, npc] of world.npcs) {
    const d = Math.hypot(npc.x - player.x, npc.y - player.y);
    if (npc.dispatchedOfficer && (world.wanted?.stars || 0) > 0 && d <= DEMOTE_R + 25) continue;
    if (d > DEMOTE_R && !isProtectedFromDemote(npc, now)) {
      world.npcs.delete(id);
      demotedNpcs.push(id);
    }
  }
  const demotedVehs = [];
  for (const [id, veh] of world.vehicles) {
    const d = Math.hypot(veh.x - player.x, veh.y - player.y);
    if (d > DEMOTE_R && !isVehicleProtected(veh)) {
      world.vehicles.delete(id);
      demotedVehs.push(id);
    }
  }

  return { promotedNpcs, promotedVehs, demotedNpcs, demotedVehs };
}

/** Execute player's melee swing inside the living bubble, applying hits, stimuli, and wanted heat. */
export function triggerPlayerMelee(world, player, now = 0) {
  const move = startMelee(player.vitals, now);
  if (!move) return { struck: false, reason: "cooldown_or_stamina" };

  const hits = [];
  const fx = Math.sin(player.yaw || 0);
  const fy = Math.cos(player.yaw || 0);

  for (const npc of world.npcs.values()) {
    if (npc.vitals.state === "ko") continue;
    const dx = npc.x - player.x;
    const dy = npc.y - player.y;
    const d = Math.hypot(dx, dy);
    if (d > move.range) continue;

    // Gentle forward arc check (cone ~140 deg)
    const dot = d > 0.05 ? (dx / d) * fx + (dy / d) * fy : 1;
    if (dot < -0.25) continue;

    const res = applyDamage(npc.vitals, {
      dmg: move.dmg,
      knockback: move.knockback,
      dizzyMs: move.dizzyMs,
      forceKnockdown: move.forceKnockdown,
      hatOff: move.forceKnockdown,
    }, now);

    if (res.applied) {
      const nx = d > 0.05 ? dx / d : fx;
      const ny = d > 0.05 ? dy / d : fy;
      // Turn the struck NPC immediately toward attacker and cancel mid-swing windup on hit
      npc.yaw = Math.atan2(player.y - npc.y, player.x - npc.x) + Math.PI / 2;
      if (res.state === "stagger" || res.state === "knockdown" || res.state === "ko") {
        npc.attack = null;
      }
      if (move.knockback >= 3.0) {
        world.ragdolls.set(npc.id, createRagdollBody({
          x: npc.x, y: npc.y, z: 0.1,
          vx: nx * move.knockback * 0.9, vy: ny * move.knockback * 0.9, vz: 2.0, yaw: npc.yaw,
        }));
      }
      world.bus.emit({
        type: STIMULI.PUNCH,
        x: npc.x, y: npc.y, actorId: player.id, targetId: npc.id, severity: 0.9,
      }, now);
      addOffense(world.wanted, npc.profile?.isOfficer ? "HIT_OFFICER" : "ASSAULT_PED", now, { x: player.x, y: player.y });
      recordSocialAction(world.reputation, npc.profile?.isOfficer ? "hit_officer" : "assault", now);
      hits.push({ id: npc.id, ...res });
    }
  }

  return { struck: true, move, hits };
}

/**
 * Step the living simulation bubble:
 * - Vehicle health & explosion blast waves (affecting both player, NPCs & nearby vehicles!)
 * - Active ragdoll sliding physics
 * - Street stall healing when player lingers beside tra_da / pho / banh_mi
 * - NPC Utility AI decisions & basic pursuit/flee movement + comedic chatter emission
 * - Player wanted pursuit & "115" hospital revival
 */
export function stepSocialWorld(world, player, dt = 0.016, now = 0, env = {}) {
  const events = [];
  world.lastPlayerPos = { x: player.x, y: player.y };
  const allNpcs = [...world.npcs.values()];
  const allVehs = [...world.vehicles.values()];

  // 1. Step vehicle burn timers, stalls & explosions
  for (const veh of allVehs) {
    const hEv = stepVehicleHealth(veh.health, dt, now);
    for (const e of hEv) {
      if (e.type === "explode") {
        world.bus.emit({ type: STIMULI.EXPLOSION, x: veh.x, y: veh.y, actorId: veh.driverId, severity: 1.0 }, now);
        if (veh.driverId === player.id) {
          addOffense(world.wanted, "VEHICLE_EXPLOSION", now, { x: veh.x, y: veh.y });
          recordSocialAction(world.reputation, "explosion", now);
        }
        const targets = [
          { id: player.id, x: player.x, y: player.y, mass: 75, helmet: player.vitals.helmet },
          ...allNpcs.map((n) => ({ id: n.id, x: n.x, y: n.y, mass: 70, helmet: n.profile.hasHelmet })),
          ...allVehs.filter((ov) => ov.id !== veh.id).map((ov) => ({ id: ov.id, x: ov.x, y: ov.y, mass: specOf(ov.kind).mass, kind: ov.kind })),
        ];
        const blastHits = computeBlastEffects({ x: veh.x, y: veh.y }, targets);
        for (const bh of blastHits) {
          if (bh.id === player.id) {
            const pr = applyDamage(player.vitals, {
              dmg: bh.dmg, knockback: bh.knockback, dizzyMs: bh.dizzyMs, fromBlast: true, sootMs: bh.sootMs, hatOff: true,
            }, now);
            events.push({ type: "player_hurt", ...pr, soot: true, kx: bh.kx, ky: bh.ky, kz: bh.kz });
          } else if (world.npcs.has(bh.id)) {
            const npc = world.npcs.get(bh.id), f = throwBody({ x: npc.x, y: npc.y, vx: bh.kx, vy: bh.ky, vz: bh.kz, h: npc.yaw - Math.PI / 2 });
            applyDamage(npc.vitals, {
              dmg: bh.dmg, knockback: bh.knockback, dizzyMs: bh.dizzyMs, fromBlast: true, sootMs: bh.sootMs, hatOff: true, dir: f.dir,
            }, now);
            npc.yaw = f.h + Math.PI / 2;
            world.ragdolls.set(npc.id, f.body);
            npc.pendingChatter = pickChatter("explosion_shock", npc.profile, Math.floor(now) + npc.seed);
          }
        }
        events.push({ type: "explode", vehicleId: veh.id, x: veh.x, y: veh.y, hits: blastHits.length });
      } else if (e.type === "wreck_clear") {
        world.vehicles.delete(veh.id);
        events.push({ type: "wreck_clear", vehicleId: veh.id });
      }
    }
    if (veh.health.stage === DMG_STAGE.FIRE) {
      world.bus.emit({ type: STIMULI.FIRE_WARNING, x: veh.x, y: veh.y, actorId: veh.driverId, severity: 0.9 }, now);
    }
  }

  // 2. Vehicles against people: the vehicle's body (its box, not a circle round it), its true velocity (reversing too)
  for (const veh of allVehs) {
    const v = veh.drive?.v ?? 0, vSpeed = Math.abs(v), [L, W] = BODY[veh.kind] || BODY.sedan, mine = veh.driverId === player.id;
    if (vSpeed < PUSH_V) continue;
    const vh = veh.drive?.mh ?? (veh.drive?.h ?? veh.h ?? 0) + (v < 0 ? Math.PI : 0), vx = Math.cos(vh) * vSpeed, vy = Math.sin(vh) * vSpeed;
    const box = { x: veh.x, y: veh.y, h: veh.h ?? 0, L, W }, M = specOf(veh.kind).mass + (veh.controller === "empty" ? 0 : RIDER_KG);
    const strikes = (p) => {
      if (boxDist(box, p.x, p.y) > (mine ? 0.32 : 0.2)) return null; // (the walkers step 0.3 m clear of the traffic: systems/traffic.js clearOfCars)
      const d = Math.hypot(p.x - veh.x, p.y - veh.y), nx = d > 0.05 ? (p.x - veh.x) / d : Math.cos(vh), ny = d > 0.05 ? (p.y - veh.y) / d : Math.sin(vh);
      return nx * vx + ny * vy < 0 ? null : pedThrow(vx, vy, M, nx, ny); // (behind it: it drives away from them)
    };
    const hurt = { dmg: Math.min(85, Math.round(vSpeed * 4.2)), forceKnockdown: vSpeed >= 3.5, dizzyMs: 2500, hatOff: vSpeed >= 4.0, sandalOff: vSpeed >= 8.0 };
    for (const npc of allNpcs) {
      if (npc.inVehicleId === veh.id || npc.vitals.state === "ko") continue;
      if (now - (npc.lastVehHitAt || -Infinity) < 900) continue;
      const t = strikes(npc);
      if (!t) continue;
      npc.lastVehHitAt = now;
      const f = throwBody({ x: npc.x, y: npc.y, z: 0.3, ...t, h: npc.yaw - Math.PI / 2 });
      applyDamage(npc.vitals, { ...hurt, knockback: Math.hypot(t.vx, t.vy), dir: f.dir }, now);
      npc.yaw = f.h + Math.PI / 2;
      world.ragdolls.set(npc.id, f.body);
      world.bus.emit({
        type: STIMULI.VEHICLE_IMPACT, x: npc.x, y: npc.y, actorId: veh.driverId || veh.id, targetId: npc.id, severity: 0.9,
      }, now);
      if (mine) {
        addOffense(world.wanted, npc.profile.isOfficer ? "HIT_OFFICER" : "BUMP_PED", now, { x: veh.x, y: veh.y });
        recordSocialAction(world.reputation, npc.profile.isOfficer ? "hit_officer" : "assault", now);
      }
      events.push({
        type: "ped_struck", npcId: npc.id, x: npc.x, y: npc.y, byPlayer: mine,
        vx: t.vx, vy: t.vy, speed: vSpeed, hatOff: hurt.hatOff, sandalOff: hurt.sandalOff,
      });
    }
    // the player on foot in its way
    if (!mine && !player.vehicleId && !player.ragdollActive && player.vitals.state === "ok" && now - (world.playerVehHitAt || -Infinity) >= 1500) {
      const t = strikes(player);
      if (t) {
        world.playerVehHitAt = now;
        const fx = Math.sin(player.yaw || 0), fy = Math.cos(player.yaw || 0), dir = t.vx * fx + t.vy * fy >= 0 ? "back" : "front";
        const pr = applyDamage(player.vitals, { ...hurt, knockback: Math.hypot(t.vx, t.vy), dir }, now);
        if (pr.applied) events.push({ type: "player_hurt", ...pr, kx: t.vx, ky: t.vy, kz: t.vz });
      }
    }
  }

  // 3. Step inertial ragdolls (player bail-outs & knocked NPCs)
  for (const [id, body] of world.ragdolls) {
    const alive = stepThrown(world, body, id, dt, env.body || env.hit || null, now);
    if (id === player.id) {
      player.x = body.x;
      player.y = body.y;
      player.ragdollRoll = body.roll;
    } else if (world.npcs.has(id)) {
      const n = world.npcs.get(id);
      n.x = body.x;
      n.y = body.y;
      n.ragdollRoll = body.roll;
    }
    if (!alive) world.ragdolls.delete(id);
  }

  // 4. Player vitals & "ĐI CẤP CỨU 115!" hospital revival + street stall healing
  const pv = stepVitals(player.vitals, dt, { ragdollActive: !!(player.ragdollActive || world.ragdolls.has(player.id)) });
  if (pv.needsHospitalRevive) {
    const rev = reviveAtHospital(player.vitals, world.hospitalPos, now);
    player.x = rev.x;
    player.y = rev.y;
    clearWanted(world.wanted);
    if (world.pursuit) {
      world.pursuit.units?.clear?.();
      world.pursuit.siren = computeSirenState([], player, 0);
      world.pursuit.beacon = computeBeaconState(now, false);
      world.pursuitSiren = world.pursuit.siren;
    }
    for (const [id, n] of world.npcs) {
      if (n.dispatchedOfficer || n.pursuitUnitId) {
        world.npcs.delete(id);
        continue;
      }
      n.attack = null;
      n.pullingPlayer = null;
      if (n.npcAction === "pull_door") n.npcAction = null;
      if (n.intent && (n.intent.action === "fight_back" || n.intent.action === "chase_carjacker")) {
        n.intent = null;
      }
    }
    events.push({ type: "revive", ...rev, wantedCleared: true });
  } else if (player.vitals.state === "ok" && (player.speed || 0) < 0.8) {
    for (const stall of world.stalls) {
      if (Math.hypot(stall.x - player.x, stall.y - player.y) <= 2.6 && (player.vitals.hp < player.vitals.maxHp || player.vitals.stamina < player.vitals.maxStamina)) {
        const healed = healAtStall(player.vitals, stall.kind, dt);
        if (healed.hpAdded > 0) events.push({ type: "food_heal", stallKind: stall.kind, ...healed });
        break;
      }
    }
  }

  // 5. 3-4 Star Police Vehicle Pursuit (pursuit.js) + Uniformed dynamic foot responder dispatch
  if (env.graph) world.roadGraph = env.graph;
  if (world.pursuit) {
    const pEv = stepPursuit(world.pursuit, {
      graph: world.roadGraph,
      stars: world.wanted.stars,
      playerPos: player,
      lastSeenPos: world.wanted.lastSeenPos || player,
      vehicles: allVehs,
      obstacles: env.obstacles || [],
      hit: env.hit || null,
      dt,
      now,
    });
    world.pursuitSiren = world.pursuit.siren;
    for (const pe of pEv) {
      events.push(pe);
      if (pe.type === "pursuit_dismount") {
        for (const off of pe.officers) {
          if (world.npcs.has(off.id)) continue;
          const clear = findClearSpotNear(off.x, off.y, 0.4, env, player, PLAYER_SPAWN_MIN_M, world.npcs.size, 3.0);
          const ox = clear ? clear.x : off.x;
          const oy = clear ? clear.y : off.y;
          const isTruckSecond = pe.role === "police_truck" && pe.officers.indexOf(off) === 1;
          const offChar = off.char && off.char !== "police"
            ? off.char
            : (isTruckSecond ? "csgt" : "police");
          const isCsgt = offChar === "csgt";
          const offPaints = off.paints && !isCsgt ? off.paints : (isCsgt ? ["#d6b868", "#d6b868"] : ["#6b7c4f", "#4f5e3a"]);
          const offHat = off.hat && !isCsgt ? off.hat : (isCsgt ? "hat_csgt" : "hat_police");
          const profile = deriveSocialProfile(off.id, { region: world.region, roleOverride: isCsgt ? "csgt" : "cong_an" });
          profile.isOfficer = true;
          world.npcs.set(off.id, {
            id: off.id,
            seed: 950 + (world.npcs.size % 50),
            dynamic: true,
            dispatchedOfficer: true,
            pursuitUnitId: pe.unitId,
            char: offChar,
            paints: offPaints,
            hat: offHat,
            x: ox,
            y: oy,
            yaw: off.yaw ?? (Math.atan2(player.y - oy, player.x - ox) + Math.PI / 2),
            vx: 0,
            vy: 0,
            actualSpeed: 0,
            npcAction: null,
            stoolGesture: null,
            chatPhase: 0,
            lastAmbientChatterAt: -Infinity,
            profile,
            vitals: createVitals({ maxHp: 115, helmet: false }),
            intent: { action: "fight_back", targetId: player.id, targetPos: { x: player.x, y: player.y }, score: 2.3, urgent: true },
            commitUntil: now + 3500,
            inVehicleId: null,
            lastAttackAt: -Infinity,
            attack: null,
            attackCount: 0,
            pendingChatter: pickChatter("police_shout", profile, Math.floor(now)),
          });
        }
      }
    }
  }

  if (world.wanted.stars >= 1) {
    const hasRoadPursuit = !!(world.roadGraph?.edges?.length && world.wanted.stars >= 3 && world.pursuit?.units?.size > 0);
    const planFoot = desiredResponderPlan(world.wanted.stars).foot;
    const need = hasRoadPursuit ? Math.max(1, planFoot) : Math.min(4, world.wanted.stars + 1);
    let healthyOff = 0;
    for (const n of world.npcs.values()) if (n.profile?.isOfficer && n.vitals.state === "ok" && Math.hypot(n.x - player.x, n.y - player.y) <= DEMOTE_R + 25) healthyOff++;
    for (let idx = 0; idx < need && healthyOff < need; idx++) {
      const offId = `off_${idx}`;
      if (world.npcs.has(offId)) continue;
      const isGuardFirst = world.wanted.stars === 1 && idx === 0;
      const isCsgt = !isGuardFirst && (idx % 2 === 1);
      const spawnDist = 22 + (idx % 3) * 3.5;
      let ox = player.x + Math.cos(idx * 1.9 + 0.4) * spawnDist;
      let oy = player.y + Math.sin(idx * 1.9 + 0.4) * spawnDist;
      if (env.hit || env.solid || env.obst) {
        let found = false;
        for (let a = 0; a < 12; a++) {
          const ang = idx * 1.9 + a * (Math.PI / 6);
          const cx = player.x + Math.cos(ang) * spawnDist, cy = player.y + Math.sin(ang) * spawnDist;
          if (!isEnvBlocked(cx, cy, 0.5, env, player, PLAYER_SPAWN_MIN_M)) { ox = cx; oy = cy; found = true; break; }
        }
        if (!found) continue;
      }
      const offChar = isGuardFirst ? "guard" : (isCsgt ? "csgt" : "police");
      const offPaints = isGuardFirst ? ["#6e849c", "#263244"] : (isCsgt ? ["#d6b868", "#d6b868"] : ["#6b7c4f", "#4f5e3a"]);
      const offHat = isGuardFirst ? "hat_cap" : (isCsgt ? "hat_csgt" : "hat_police");
      const profile = deriveSocialProfile(offId, { region: world.region, roleOverride: isCsgt ? "csgt" : "cong_an" });
      profile.isOfficer = true;
      world.npcs.set(offId, {
        id: offId,
        seed: 900 + idx,
        dynamic: true,
        dispatchedOfficer: true,
        char: offChar,
        paints: offPaints,
        hat: offHat,
        x: ox,
        y: oy,
        yaw: Math.atan2(player.y - oy, player.x - ox) + Math.PI / 2,
        vx: 0,
        vy: 0,
        actualSpeed: 0,
        profile,
        vitals: createVitals({ maxHp: 110, helmet: false }),
        intent: { action: "fight_back", targetId: player.id, targetPos: { x: player.x, y: player.y }, score: 2.2, urgent: true },
        commitUntil: now + 3000,
        inVehicleId: null,
        lastAttackAt: -Infinity,
        attack: null,
        attackCount: 0,
        pendingChatter: idx === 0 ? pickChatter("police_shout", profile, Math.floor(now)) : null,
      });
      healthyOff++;
    }
  } else {
    for (const [id, n] of world.npcs) {
      if (n.dispatchedOfficer) {
        n.profile.isOfficer = false;
        n.dispatchedOfficer = false;
        if (n.dynamic) {
          const d = Math.hypot(n.x - player.x, n.y - player.y);
          if (d > 24 || now - (n.lastAttackAt || 0) > 8000) world.npcs.delete(id);
        }
      }
    }
  }

  const activeNpcs = [...world.npcs.values()];
  const ringOrder = new Map();
  let ringIdx = 0;
  for (const n of activeNpcs) {
    if (n.vitals.state === "ok" && (n.intent?.action === "fight_back" || n.intent?.action === "chase_carjacker" || n.profile?.isOfficer)) {
      ringOrder.set(n.id, ringIdx++);
    }
  }
  const totalRing = Math.max(1, ringIdx);

  for (const npc of activeNpcs) {
    const x0 = npc.x, y0 = npc.y;
    stepVitals(npc.vitals, dt, { ragdollActive: world.ragdolls.has(npc.id) });
    if (npc.vitals.state === "ok" && npc.ragdollRoll) npc.ragdollRoll = 0;
    if (npc.inVehicleId) { npc.actualSpeed = 0; continue; }
    const stimuli = world.bus.queryNear(npc.x, npc.y, 45, now);
    let nearestAwning = env.nearestAwning || null;
    if (!nearestAwning && env.shelters?.length && (env.weather?.rain || 0) >= 0.25) {
      let bestD = 28;
      for (const sh of env.shelters) {
        const ds = Math.hypot(sh.x - npc.x, sh.y - npc.y);
        if (ds < bestD) { bestD = ds; nearestAwning = sh; }
      }
    }
    const intent = evaluateNpcDecision(npc, {
      player,
      stimuli,
      nearbyNpcs: activeNpcs,
      nearbyStalls: world.stalls,
      wantedStars: world.wanted.stars,
      wantedPos: { x: player.x, y: player.y },
      hour: env.hour ?? 10,
      weather: env.weather || {},
      nearestAwning,
      now,
    });

    if (npc.pendingChatter) {
      events.push({ type: "chatter", npcId: npc.id, x: npc.x, y: npc.y, text: npc.pendingChatter });
      npc.pendingChatter = null;
    }

    if (intent.action === "call_police" && now - (npc.reportedCrimeAt || -Infinity) >= 15000) {
      npc.reportedCrimeAt = now;
      if (now - (world.lastWitnessReportAt || -Infinity) >= 8000) {
        world.lastWitnessReportAt = now;
        addOffense(world.wanted, 15, now, intent.targetPos || { x: player.x, y: player.y });
        events.push({ type: "police_called", npcId: npc.id });
      }
    }

    const canAct = npc.vitals.state === "ok" && !world.ragdolls.has(npc.id);
    if (!canAct) {
      npc.attack = null;
      npc.pullingPlayer = null;
      if (npc.npcAction === "pull_door") npc.npcAction = null;
      npc.actualSpeed = 0;
      continue;
    }

    const inEnclosedCar = !!(player.vehicleEnclosed || player.vehicleKind === "sedan" || player.vehicleKind === "suv" || player.vehicleKind === "ambulance" || player.vehicleKind === "bus");
    if (inEnclosedCar) {
      npc.attack = null;
      const distP = Math.hypot(player.x - npc.x, player.y - npc.y);
      const combatPlayer = (intent.action === "fight_back" || intent.action === "chase_carjacker") && intent.targetId === player.id;
      if (npc.pullingPlayer) {
        if (distP > 3.6 || Math.abs(player.speed || 0) > 3.6 || !combatPlayer) {
          npc.pullingPlayer = null;
          if (npc.npcAction === "pull_door") npc.npcAction = null;
        } else {
          npc.yaw = Math.atan2(player.y - npc.y, player.x - npc.x) + Math.PI / 2;
          npc.npcAction = "pull_door";
          npc.actualSpeed = 0;
          if (now - npc.pullingPlayer.startedAt >= npc.pullingPlayer.durationMs) {
            npc.pullingPlayer = null;
            npc.npcAction = null;
            npc.lastAttackAt = now;
            events.push({
              type: "player_yanked_from_car",
              npcId: npc.id,
              isOfficer: !!npc.profile?.isOfficer,
              vehId: player.vehicleId || null,
              x: npc.x,
              y: npc.y,
            });
          }
        }
      } else if (combatPlayer) {
        const anotherPulling = activeNpcs.some((o) => o !== npc && o.pullingPlayer);
        if (!anotherPulling && distP <= 2.95 && Math.abs(player.speed || 0) <= 3.2 && now - (npc.lastPullAt || -Infinity) >= 1600) {
          npc.yaw = Math.atan2(player.y - npc.y, player.x - npc.x) + Math.PI / 2;
          npc.pullingPlayer = { startedAt: now, durationMs: 720 };
          npc.lastPullAt = now;
          npc.npcAction = "pull_door";
          npc.actualSpeed = 0;
          events.push({
            type: "npc_pull_car_start",
            npcId: npc.id,
            isOfficer: !!npc.profile?.isOfficer,
            vehId: player.vehicleId || null,
            x: npc.x,
            y: npc.y,
          });
          events.push({
            type: "chatter",
            npcId: npc.id,
            x: npc.x,
            y: npc.y,
            text: npc.profile?.isOfficer ? "Xuống xe ngay!" : "Mở cửa ra!",
          });
        } else if (distP > 1.85) {
          const speed = npc.profile?.isOfficer ? 4.5 : 3.8;
          moveNpcAvoidingWalls(npc, player.x - npc.x, player.y - npc.y, speed, dt, env);
        } else {
          npc.yaw = Math.atan2(player.y - npc.y, player.x - npc.x) + Math.PI / 2;
          npc.actualSpeed = 0;
        }
      }
      npc._x0 = x0; npc._y0 = y0;
      continue;
    } else if (npc.pullingPlayer) {
      npc.pullingPlayer = null;
      if (npc.npcAction === "pull_door") npc.npcAction = null;
    }

    // Telegraphed GTA melee attack state machine (windup -> timed hit -> recover)
    if (npc.attack) {
      const distP = Math.hypot(player.x - npc.x, player.y - npc.y);
      const elapsed = now - npc.attack.startedAt;
      if (distP > 2.45) {
        npc.attack = null;
      } else {
        npc.yaw = Math.atan2(player.y - npc.y, player.x - npc.x) + Math.PI / 2;
        if (elapsed >= npc.attack.hitAtMs && !npc.attack.hitApplied) {
          npc.attack.hitApplied = true;
          if (distP <= 2.25) {
            const move = npc.attack.step === 3 ? BATON_MOVE : MELEE_MOVES[npc.attack.step] || MELEE_MOVES[0];
            const pRes = applyDamage(player.vitals, {
              dmg: move.dmg,
              knockback: move.knockback,
              dizzyMs: move.dizzyMs,
              dir: "front",
            }, now);
            events.push({
              type: "npc_strike_player",
              npcId: npc.id,
              step: npc.attack.step,
              x: npc.x,
              y: npc.y,
              ...pRes,
            });
          }
        }
        if (elapsed >= npc.attack.durationMs) npc.attack = null;
      }
    } else if (intent.targetPos) {
      const combatPlayer = (intent.action === "fight_back" || intent.action === "chase_carjacker") && intent.targetId === player.id;
      let targetPos = combatPlayer ? { x: player.x, y: player.y } : intent.targetPos;
      if (combatPlayer && totalRing > 1) {
        const slot = ringOrder.get(npc.id) || 0;
        const baseA = Math.atan2(npc.y - player.y, npc.x - player.x);
        const spreadA = baseA + (slot - (totalRing - 1) * 0.5) * 0.52;
        targetPos = { x: player.x + Math.cos(spreadA) * 1.42, y: player.y + Math.sin(spreadA) * 1.42 };
      }
      const dx = targetPos.x - npc.x;
      const dy = targetPos.y - npc.y;
      const d = Math.hypot(dx, dy);
      const distPlayer = Math.hypot(player.x - npc.x, player.y - npc.y);
      const speed = (intent.action === "flee"
        ? 4.4
        : intent.action === "dodge_horn"
          ? 3.4
          : intent.action === "shelter_rain"
            ? 3.2
            : combatPlayer
              ? (npc.profile?.isOfficer ? 4.5 : 3.8)
              : 1.5) * (intent.action === "routine" ? (intent.speedScale || 1) : 1);
      if ((env.weather?.rain || 0) >= 0.25 && !npc.profile?.isOfficer && now - (npc._rainChatterAt || -Infinity) > 26000) {
        npc._rainChatterAt = now;
        const line = pickChatter("rain_react", npc.profile, Math.floor(now) + (npc.seed || 0));
        if (line) events.push({ type: "chatter", npcId: npc.id, x: npc.x, y: npc.y, text: line });
      }

      const stopDist = combatPlayer
        ? 0.35
        : intent.action === "shelter_rain"
          ? 1.4
          : intent.action === "chat_peer"
            ? 1.75
            : intent.action === "buy_street_food"
              ? 2.0
              : 1.3;
      if (combatPlayer && distPlayer <= 1.85 && now - npc.lastAttackAt >= (npc.profile?.isOfficer ? 1050 : 1250)) {
        npc.yaw = Math.atan2(player.y - npc.y, player.x - npc.x) + Math.PI / 2;
        npc.attackCount = (npc.attackCount || 0) + 1;
        const step = npc.profile?.isOfficer
          ? (npc.attackCount % 3 === 0 ? 1 : 3)
          : (npc.attackCount % 3);
        npc.attack = { step, startedAt: now, durationMs: 460, hitAtMs: 205, hitApplied: false };
        npc.lastAttackAt = now;
        events.push({ type: "npc_attack_start", npcId: npc.id, step, x: npc.x, y: npc.y });
      } else if (d > stopDist && (!combatPlayer || distPlayer > 1.20)) {
        moveNpcAvoidingWalls(npc, dx, dy, speed, dt, env);
      } else {
        const look = combatPlayer ? player : (targetPos.lookAt || targetPos);
        if (look) npc.yaw = Math.atan2(look.y - npc.y, look.x - npc.x) + Math.PI / 2;
      }
    }
    npc._x0 = x0; npc._y0 = y0;
  }

  // Personal-space separation between active moving/fighting NPCs (>= 0.85m apart)
  for (let i = 0; i < activeNpcs.length; i++) {
    const a = activeNpcs[i];
    if (a.vitals.state !== "ok" || !a.intent || a.intent.action === "routine") continue;
    for (let j = i + 1; j < activeNpcs.length; j++) {
      const b = activeNpcs[j];
      if (b.vitals.state !== "ok" || !b.intent || b.intent.action === "routine") continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d > 1e-4 && d < 0.85) {
        const push = (0.85 - d) * 0.45, ux = dx / d, uy = dy / d;
        const ax = a.x - ux * push, ay = a.y - uy * push;
        const bx = b.x + ux * push, by = b.y + uy * push;
        if (!isEnvBlocked(ax, ay, 0.35, env)) { a.x = ax; a.y = ay; }
        if (!isEnvBlocked(bx, by, 0.35, env)) { b.x = bx; b.y = by; }
      }
    }
  }

  // Gentle separation between non-fighting, non-vehicle standing NPCs and player (< 0.85m) + solid obstacle clearance
  for (const npc of activeNpcs) {
    if (npc.vitals.state !== "ok" || world.ragdolls.has(npc.id) || npc.attack || npc.inVehicleId) continue;
    const act = npc.intent?.action || "routine";
    if (act === "fight_back" || act === "chase_carjacker") continue;
    const dx = npc.x - player.x, dy = npc.y - player.y, d = Math.hypot(dx, dy);
    if (d < PLAYER_STAND_MIN_M) {
      const ang = d > 1e-4 ? Math.atan2(dy, dx) : (((Math.abs(npc.seed | 0) + 1) * 2.399963) % (Math.PI * 2));
      const want = PLAYER_STAND_MIN_M + 0.05;
      const push = Math.min(want - d, Math.max(0.18, (want - d) * 0.65));
      let pushed = false;
      for (const off of [0, Math.PI / 3, -Math.PI / 3, (2 * Math.PI) / 3, (-2 * Math.PI) / 3]) {
        const nx = npc.x + Math.cos(ang + off) * push;
        const ny = npc.y + Math.sin(ang + off) * push;
        if (!isEnvBlocked(nx, ny, 0.35, env)) {
          npc.x = nx;
          npc.y = ny;
          pushed = true;
          break;
        }
      }
      if (!pushed) {
        const clear = findClearSpotNear(npc.x, npc.y, 0.35, env, player, PLAYER_STAND_MIN_M, npc.seed, 2.0);
        if (clear) { npc.x = clear.x; npc.y = clear.y; }
      }
    } else if ((env.solid || env.obst) && isEnvBlocked(npc.x, npc.y, 0.35, env)) {
      const clear = findClearSpotNear(npc.x, npc.y, 0.35, env, player, PLAYER_STAND_MIN_M, npc.seed, 2.0);
      if (clear) { npc.x = clear.x; npc.y = clear.y; }
    }
  }
  const safeDt = Math.max(dt, 1e-3);
  for (const npc of activeNpcs) {
    if (npc._x0 !== undefined) {
      npc.actualSpeed = (npc.vitals.state !== "ok" || world.ragdolls.has(npc.id) || npc.attack)
        ? 0
        : Math.hypot(npc.x - npc._x0, npc.y - npc._y0) / safeDt;
      delete npc._x0; delete npc._y0;
    }
    npc.npcAction = null;
    npc.stoolGesture = null;
  }

  // 5b. Granular ambient NPC social behaviors: sit_stool (café/phở patrons), npc_chat (trà đá/market huddles), hail_ride
  const roadLookup = env.roadNear || (world.roadGraph ? (x, y, maxD) => nearestRoadPoint(world.roadGraph, x, y, maxD) : null);
  const calmOk = (n) => n && n.vitals.state === "ok" && !world.ragdolls.has(n.id) && !n.attack && !n.profile?.isOfficer && !n.inVehicleId;
  const calmIntent = (n) => {
    const a = n.intent?.action || "routine";
    return a === "routine" || a === "chat_peer" || a === "buy_street_food";
  };

  for (const npc of activeNpcs) {
    if (!calmOk(npc) || !calmIntent(npc) || (npc.actualSpeed || 0) > 0.25) continue;
    const act = npc.intent?.action || "routine";

    // Seated café / phở / trà đá patrons on 0.30m plastic stool
    let nearStall = null;
    let bestStallD = 3.8;
    for (const st of world.stalls || []) {
      const ds = Math.hypot(st.x - npc.x, st.y - npc.y);
      if (ds < bestStallD) { bestStallD = ds; nearStall = st; }
    }
    if (nearStall && (act === "buy_street_food" || npc.seatedAtStall || nearStall.kind === "pho" || (nearStall.kind === "tra_da" && bestStallD <= 2.4))) {
      if (isEnvBlocked(npc.x, npc.y, 0.4, env, player, PLAYER_SPAWN_MIN_M)) {
        const clear = findClearSpotNear(npc.x, npc.y, 0.4, env, player, PLAYER_SPAWN_MIN_M, npc.seed, 2.0);
        if (!clear) continue;
        npc.x = clear.x;
        npc.y = clear.y;
      }
      npc.yaw = Math.atan2(nearStall.y - npc.y, nearStall.x - npc.x) + Math.PI / 2;
      npc.npcAction = "sit_stool";
      npc.stoolGesture = nearStall.kind === "pho" ? "eat_meal" : ((npc.seed || 0) % 2 === 0 ? "eat_meal" : "sip_tea");
      npc.actualSpeed = 0;
      if (now - (npc.lastAmbientChatterAt || -Infinity) > 16000) {
        npc.lastAmbientChatterAt = now;
        const line = pickDialogue(nearStall.kind === "pho" ? "pho_patron" : "tra_da_chat", npc.profile, Math.floor(now / 1000) + (npc.seed || 0));
        if (line) events.push({ type: "chatter", npcId: npc.id, x: npc.x, y: npc.y, text: line });
      }
      continue;
    }

    // Standing proximity conversations: face each other + npc_chat + contextual market bargaining / trà đá chatter
    let peer = null;
    let peerD = 3.2;
    for (const o of activeNpcs) {
      if (o.id === npc.id || !calmOk(o) || !calmIntent(o) || (o.actualSpeed || 0) > 0.25) continue;
      const d = Math.hypot(o.x - npc.x, o.y - npc.y);
      if (d <= peerD) { peerD = d; peer = o; }
    }
    if (peer) {
      if (isEnvBlocked(npc.x, npc.y, 0.4, env, player, PLAYER_SPAWN_MIN_M)) {
        const clear = findClearSpotNear(npc.x, npc.y, 0.4, env, player, PLAYER_SPAWN_MIN_M, npc.seed, 2.2);
        if (!clear) continue;
        npc.x = clear.x;
        npc.y = clear.y;
      }
      npc.yaw = Math.atan2(peer.y - npc.y, peer.x - npc.x) + Math.PI / 2;
      npc.npcAction = "npc_chat";
      npc.chatPhase = ((npc.seed || 0) % 7) * 0.85;
      if (now - (npc.lastAmbientChatterAt || -Infinity) > 14000) {
        npc.lastAmbientChatterAt = now;
        const isMarket = nearStall?.kind === "market" || nearStall?.kind === "banh_mi"
          || npc.profile?.role === "hang_rong" || peer.profile?.role === "hang_rong";
        const seed = Math.floor(now / 1000) + (npc.seed || 0);
        const roleKey = roleChatterKey(npc.profile?.role);
        const line = isMarket
          ? pickDialogue("market_bargain", npc.profile, seed)
          : (roleKey !== "greet_friendly" && (seed % 2 === 0))
            ? pickChatter(roleKey, npc.profile, seed)
            : pickDialogue("tra_da_chat", npc.profile, seed);
        if (line) events.push({ type: "chatter", npcId: npc.id, x: npc.x, y: npc.y, text: line });
      }
      continue;
    }

    // Occasional roadside NPCs hailing a taxi / xe ôm facing nearest carriageway
    if (roadLookup && (npc.hailingRide || env.forceHail || ((Math.abs(npc.seed | 0) + Math.floor(now / 12000)) % 13 === 0))) {
      const rd = roadLookup(npc.x, npc.y, 10);
      if (rd && rd.d >= 1.8 && rd.d <= 8.5) {
        if (isEnvBlocked(npc.x, npc.y, 0.4, env, player, PLAYER_SPAWN_MIN_M)) {
          const clear = findClearSpotNear(npc.x, npc.y, 0.4, env, player, PLAYER_SPAWN_MIN_M, npc.seed, 2.2);
          if (!clear) continue;
          npc.x = clear.x;
          npc.y = clear.y;
        }
        npc.yaw = Math.atan2(rd.y - npc.y, rd.x - npc.x) + Math.PI / 2;
        npc.npcAction = "hail_ride";
        if (now - (npc.lastAmbientChatterAt || -Infinity) > 14000) {
          npc.lastAmbientChatterAt = now;
          const line = pickDialogue("hail_ride", npc.profile, Math.floor(now / 1000) + (npc.seed || 0));
          if (line) events.push({ type: "chatter", npcId: npc.id, x: npc.x, y: npc.y, text: line });
        }
      }
    }
  }

  // 6. Wanted pursuit step
  const officers = activeNpcs.filter((n) => n.profile?.isOfficer);
  const spotters = world.pursuit?.units?.size
    ? [...officers, ...[...world.pursuit.units.values()].map((u) => ({ x: u.x, y: u.y, sightRadius: 36, state: "ok" }))]
    : officers;
  const wEv = stepWanted(world.wanted, {
    playerPos: player,
    playerSpeed: player.speed || 0,
    playerKo: player.vitals.state === "ko",
    playerAttacking: !!env.playerAttacking,
    inAlley: !!env.inAlley,
    switchedVehicle: !!env.switchedVehicle,
    officers: spotters,
    stationPos: world.stationPos,
    dt,
    now,
  });
  for (const we of wEv) {
    if (we.type === "busted") {
      player.x = we.x;
      player.y = we.y;
    }
    events.push(we);
  }

  // 7. 115 Ambulance Responder state machine for KO'd civilian NPCs
  if (world.ems) {
    const eEv = stepEms(world.ems, {
      graph: world.roadGraph,
      hospitalPos: world.hospitalPos,
      npcs: activeNpcs,
      playerPos: player,
      dt,
      now,
    });
    world.emsSiren = world.ems.siren;
    for (const ee of eEv) events.push(ee);
  }

  return events;
}
