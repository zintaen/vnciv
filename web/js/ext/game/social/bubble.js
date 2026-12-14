// 40m Living Simulation Bubble (Promote / Demote orchestrator) tying together traits, stimulus bus,
// comedic melee combat, inertial bike falls, vehicle explosions, street food healing, and Vietnam 1-4 star wanted loop.
// Pure JS facade ready for 3D mode.js wiring in Phase 2.
import { createDriveState, specOf } from "../drive/specs.js";
import { createVehicleHealth, resolveVehicleImpact, stepVehicleHealth, computeBlastEffects, DMG_STAGE } from "../drive/damage.js";
import { deriveSocialProfile } from "./traits.js";
import { createStimulusBus, STIMULI } from "./stimulus.js";
import { pickChatter } from "./chatter.js";
import { createVitals, applyDamage, startMelee, stepVitals, stepRagdollSlide, healAtStall, reviveAtHospital, createRagdollBody, MELEE_MOVES, BATON_MOVE } from "./combat.js";
import { createWantedState, addOffense, stepWanted } from "./wanted.js";
import { evaluateNpcDecision } from "./brain.js";
import { createReputationState, recordSocialAction } from "./reputation.js";

export const PROMOTE_R = 40;
export const DEMOTE_R = 55;
export const MID_R = 90;
export const MAX_ACTIVE_NPCS = 36;
export const MAX_ACTIVE_VEHICLES = 18;

/** Create the top-level living world container. */
export function createSocialWorld({ region = "north", hospitalPos = { x: 120, y: 120 }, stationPos = { x: -120, y: -120 } } = {}) {
  return {
    region,
    hospitalPos,
    stationPos,
    npcs: new Map(),
    vehicles: new Map(),
    officers: new Map(),
    stalls: [], // [{ id, kind: "tra_da"|"pho"|"banh_mi", x, y }]
    bus: createStimulusBus(),
    wanted: createWantedState(),
    reputation: createReputationState(),
    ragdolls: new Map(),
    pendingEvents: [],
    lastCleanupAt: 0,
    lastWitnessReportAt: -Infinity,
  };
}

function moveNpcAvoidingWalls(npc, dx, dy, speed, dt, hit) {
  const dist = Math.hypot(dx, dy);
  if (dist <= 1e-4) return false;
  const step = Math.min(dist, speed * dt);
  const ux = dx / dist, uy = dy / dist;
  const can = (x, y) => !hit || !hit(x, y, 0.35);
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

/** Register a pulled-out traffic driver directly into world.npcs & ragdolls so they visibly tumble, get up, and react. */
export function registerEjectedDriver(world, {
  id, x, y, yaw = 0, char = "rider", paints = ["#3b5a7a", "#2f3a4f"], hat = null,
  profile = null, reaction = "chase_carjacker", pushX = 2.5, pushY = 0, now = 0,
} = {}) {
  if (!world || !id) return null;
  const prof = profile || deriveSocialProfile(id, { region: world.region || "south" });
  const vitals = createVitals({ maxHp: 90, helmet: hat === "hat_helmet" });
  const npc = {
    id,
    seed: Math.abs([...String(id)].reduce((h, c) => ((h * 31 + c.charCodeAt(0)) | 0), 7)),
    dynamic: true,
    char,
    paints,
    hat,
    x,
    y,
    yaw,
    vx: 0,
    vy: 0,
    actualSpeed: 0,
    profile: prof,
    vitals,
    intent: {
      action: reaction || "chase_carjacker",
      targetId: "me",
      targetPos: { x, y },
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
  applyDamage(vitals, { dmg: 8, knockback: 5.5, dizzyMs: 1800, forceKnockdown: true }, now);
  world.npcs.set(id, npc);
  world.ragdolls.set(id, createRagdollBody({
    x, y, z: 0.25, vx: pushX, vy: pushY, vz: 2.2, yaw, spinRate: 4.5,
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
export function syncBubble(world, player, railNpcs = [], railVehicles = [], now = 0) {
  const promotedNpcs = [];
  const promotedVehs = [];

  // Continuously keep calm rail-bound NPCs synced with their visual rail positions
  for (const n of railNpcs) {
    const npc = world.npcs.get(n.id);
    if (npc && !npc.dynamic && npc.vitals.state === "ok" && (!npc.intent || npc.intent.action === "routine") && !world.ragdolls.has(n.id) && !npc.dispatchedOfficer) {
      npc.x = n.x;
      npc.y = n.y;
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
    const npc = {
      id: n.id,
      seed: n.seed ?? 0,
      x: n.x,
      y: n.y,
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
      pendingChatter: null,
    };
    world.npcs.set(npc.id, npc);
    promotedNpcs.push(npc.id);
  }

  // Continuously keep un-hijacked AI traffic vehicles synced with sim positions & types
  for (const v of railVehicles) {
    const veh = world.vehicles.get(v.id);
    if (veh && veh.controller === "ai") {
      veh.x = v.x;
      veh.y = v.y;
      veh.h = v.h ?? veh.h;
      if (v.kind && v.kind !== veh.kind) {
        veh.kind = v.kind;
        veh.r = specOf(v.kind).r;
      }
      veh.drive.v = v.v ?? 0;
      veh.drive.h = v.h ?? veh.h;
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
            world.ragdolls.set(player.id, createRagdollBody({ x: player.x, y: player.y, vx: bh.kx, vy: bh.ky, vz: bh.kz }));
            events.push({ type: "player_hurt", ...pr, soot: true, kx: bh.kx, ky: bh.ky, kz: bh.kz });
          } else if (world.npcs.has(bh.id)) {
            const npc = world.npcs.get(bh.id);
            applyDamage(npc.vitals, {
              dmg: bh.dmg, knockback: bh.knockback, dizzyMs: bh.dizzyMs, fromBlast: true, sootMs: bh.sootMs, hatOff: true,
            }, now);
            world.ragdolls.set(npc.id, createRagdollBody({ x: npc.x, y: npc.y, vx: bh.kx, vy: bh.ky, vz: bh.kz }));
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

  // 2. Step vehicle-pedestrian collisions inside the bubble
  for (const veh of allVehs) {
    const vSpeed = Math.abs(veh.drive?.v ?? 0);
    if (vSpeed < 2.2) continue;
    const vhHeading = veh.drive?.h ?? veh.h ?? 0;
    for (const npc of allNpcs) {
      if (npc.inVehicleId === veh.id || npc.vitals.state === "ko") continue;
      if (now - (npc.lastVehHitAt || -Infinity) < 900) continue;
      const d = Math.hypot(npc.x - veh.x, npc.y - veh.y);
      if (d <= (veh.r || 1.1) + 0.55) {
        npc.lastVehHitAt = now;
        const res = resolveVehicleImpact({
          selfKind: veh.kind, selfHealth: veh.health, selfSpeed: vSpeed, selfHeading: vhHeading,
          otherMass: 70, riderSeated: false, now,
        });
        const hatOff = vSpeed >= 4.0, sandalOff = vSpeed >= 8.0;
        applyDamage(npc.vitals, {
          dmg: Math.min(85, Math.round(vSpeed * 4.2)),
          knockback: res.otherImpulse.speed,
          forceKnockdown: vSpeed >= 5.0,
          dizzyMs: 2500,
          hatOff,
          sandalOff,
        }, now);
        world.ragdolls.set(npc.id, createRagdollBody({
          x: npc.x, y: npc.y, vx: res.otherImpulse.vx, vy: res.otherImpulse.vy, vz: Math.min(5.0, vSpeed * 0.35),
        }));
        world.bus.emit({
          type: STIMULI.VEHICLE_IMPACT, x: npc.x, y: npc.y, actorId: veh.driverId || veh.id, targetId: npc.id, severity: 0.9,
        }, now);
        if (veh.driverId === player.id) {
          addOffense(world.wanted, npc.profile.isOfficer ? "HIT_OFFICER" : "BUMP_PED", now, { x: veh.x, y: veh.y });
          recordSocialAction(world.reputation, npc.profile.isOfficer ? "hit_officer" : "assault", now);
        }
        events.push({
          type: "ped_struck", npcId: npc.id, x: npc.x, y: npc.y,
          vx: res.otherImpulse.vx, vy: res.otherImpulse.vy, speed: vSpeed, hatOff, sandalOff,
        });
      }
    }
  }

  // 3. Step inertial ragdolls (player bail-outs & knocked NPCs)
  for (const [id, body] of world.ragdolls) {
    const alive = stepRagdollSlide(body, dt, env.hit || null);
    if (id === player.id) {
      player.x = body.x;
      player.y = body.y;
    } else if (world.npcs.has(id)) {
      const n = world.npcs.get(id);
      n.x = body.x;
      n.y = body.y;
    }
    if (!alive) world.ragdolls.delete(id);
  }

  // 4. Player vitals & "ĐI CẤP CỨU 115!" hospital revival + street stall healing
  const pv = stepVitals(player.vitals, dt);
  if (pv.needsHospitalRevive) {
    const rev = reviveAtHospital(player.vitals, world.hospitalPos, now);
    player.x = rev.x;
    player.y = rev.y;
    events.push({ type: "revive", ...rev });
  } else if (player.vitals.state === "ok" && (player.speed || 0) < 0.8) {
    for (const stall of world.stalls) {
      if (Math.hypot(stall.x - player.x, stall.y - player.y) <= 2.6 && (player.vitals.hp < player.vitals.maxHp || player.vitals.stamina < player.vitals.maxStamina)) {
        const healed = healAtStall(player.vitals, stall.kind, dt);
        if (healed.hpAdded > 0) events.push({ type: "food_heal", stallKind: stall.kind, ...healed });
        break;
      }
    }
  }

  // 5. Uniformed dynamic police responder dispatch (dedicated police/guard units, never mutating civilians)
  if (world.wanted.stars >= 1) {
    const need = Math.min(4, world.wanted.stars + 1);
    let healthyOff = 0;
    for (const n of world.npcs.values()) if (n.profile?.isOfficer && n.vitals.state === "ok" && Math.hypot(n.x - player.x, n.y - player.y) <= DEMOTE_R + 25) healthyOff++;
    for (let idx = 0; idx < need && healthyOff < need; idx++) {
      const offId = `off_${idx}`;
      if (world.npcs.has(offId)) continue;
      const isGuardFirst = world.wanted.stars === 1 && idx === 0;
      const spawnDist = 22 + (idx % 3) * 3.5;
      let ox = player.x + Math.cos(idx * 1.9 + 0.4) * spawnDist;
      let oy = player.y + Math.sin(idx * 1.9 + 0.4) * spawnDist;
      if (env.hit) {
        let found = false;
        for (let a = 0; a < 12; a++) {
          const ang = idx * 1.9 + a * (Math.PI / 6);
          const cx = player.x + Math.cos(ang) * spawnDist, cy = player.y + Math.sin(ang) * spawnDist;
          if (!env.hit(cx, cy, 0.5)) { ox = cx; oy = cy; found = true; break; }
        }
        if (!found) continue;
      }
      const offChar = isGuardFirst ? "guard" : "police";
      const offPaints = isGuardFirst ? ["#6e849c", "#263244"] : ["#6b7c4f", "#4f5e3a"];
      const offHat = isGuardFirst ? "hat_cap" : "hat_police";
      const profile = deriveSocialProfile(offId, { region: world.region, roleOverride: "cong_an" });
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
    stepVitals(npc.vitals, dt);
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
      npc.actualSpeed = 0;
      continue;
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
      const speed = intent.action === "flee"
        ? 4.4
        : intent.action === "dodge_horn"
          ? 3.4
          : intent.action === "shelter_rain"
            ? 3.2
            : combatPlayer
              ? (npc.profile?.isOfficer ? 4.5 : 3.8)
              : 1.5;

      if (combatPlayer && distPlayer <= 1.85 && now - npc.lastAttackAt >= (npc.profile?.isOfficer ? 1050 : 1250)) {
        npc.yaw = Math.atan2(player.y - npc.y, player.x - npc.x) + Math.PI / 2;
        npc.attackCount = (npc.attackCount || 0) + 1;
        const step = npc.profile?.isOfficer
          ? (npc.attackCount % 3 === 0 ? 1 : 3)
          : (npc.attackCount % 3);
        npc.attack = { step, startedAt: now, durationMs: 460, hitAtMs: 205, hitApplied: false };
        npc.lastAttackAt = now;
        events.push({ type: "npc_attack_start", npcId: npc.id, step, x: npc.x, y: npc.y });
      } else if (d > (combatPlayer ? 0.35 : intent.action === "shelter_rain" ? 1.4 : 1.3) && (!combatPlayer || distPlayer > 1.20)) {
        moveNpcAvoidingWalls(npc, dx, dy, speed, dt, env.hit || null);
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
        if (!env.hit || !env.hit(ax, ay, 0.35)) { a.x = ax; a.y = ay; }
        if (!env.hit || !env.hit(bx, by, 0.35)) { b.x = bx; b.y = by; }
      }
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
  }

  // 6. Wanted pursuit step
  const officers = activeNpcs.filter((n) => n.profile?.isOfficer);
  const wEv = stepWanted(world.wanted, {
    playerPos: player,
    playerSpeed: player.speed || 0,
    playerKo: player.vitals.state === "ko",
    playerAttacking: !!env.playerAttacking,
    inAlley: !!env.inAlley,
    switchedVehicle: !!env.switchedVehicle,
    officers,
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

  return events;
}
