// 40m Living Simulation Bubble (Promote / Demote orchestrator) tying together traits, stimulus bus,
// comedic melee combat, inertial bike falls, vehicle explosions, street food healing, and Vietnam 1-4 star wanted loop.
// Pure JS facade ready for 3D mode.js wiring in Phase 2.
import { createDriveState, specOf } from "../drive/specs.js";
import { createVehicleHealth, resolveVehicleImpact, stepVehicleHealth, computeBlastEffects, DMG_STAGE } from "../drive/damage.js";
import { deriveSocialProfile } from "./traits.js";
import { createStimulusBus, STIMULI } from "./stimulus.js";
import { pickChatter } from "./chatter.js";
import { createVitals, applyDamage, startMelee, stepVitals, stepRagdollSlide, healAtStall, reviveAtHospital, createRagdollBody } from "./combat.js";
import { createWantedState, addOffense, stepWanted } from "./wanted.js";
import { evaluateNpcDecision } from "./brain.js";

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
  if (npc.profile?.isOfficer && npc.chasing) return true;
  return false;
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
    if (npc && npc.vitals.state === "ok" && (!npc.intent || npc.intent.action === "routine") && !world.ragdolls.has(n.id) && !npc.dispatchedOfficer) {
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

  // 5. Dynamic police responder dispatch + NPC brains & movement
  if (world.wanted.stars >= 1) {
    const need = Math.min(4, world.wanted.stars + 1);
    let healthyOff = 0;
    for (const n of allNpcs) if (n.profile?.isOfficer && n.vitals.state === "ok") healthyOff++;
    if (healthyOff < need) {
      const cands = allNpcs
        .filter((n) => !n.profile?.isOfficer && n.vitals.state === "ok" && !n.inVehicleId && !world.ragdolls.has(n.id))
        .map((n) => ({ n, d: Math.hypot(n.x - player.x, n.y - player.y) }))
        .sort((a, b) => Math.abs(a.d - 24) - Math.abs(b.d - 24));
      for (let i = 0; i < Math.min(need - healthyOff, cands.length); i++) {
        cands[i].n.profile.isOfficer = true;
        cands[i].n.dispatchedOfficer = true;
      }
    }
  } else {
    for (const n of allNpcs) {
      if (n.dispatchedOfficer) {
        n.profile.isOfficer = false;
        n.dispatchedOfficer = false;
      }
    }
  }

  for (const npc of allNpcs) {
    stepVitals(npc.vitals, dt);
    if (npc.inVehicleId) continue;
    const stimuli = world.bus.queryNear(npc.x, npc.y, 45, now);
    const intent = evaluateNpcDecision(npc, {
      player,
      stimuli,
      nearbyNpcs: allNpcs,
      nearbyStalls: world.stalls,
      wantedStars: world.wanted.stars,
      wantedPos: { x: player.x, y: player.y },
      hour: env.hour ?? 10,
      weather: env.weather || {},
      nearestAwning: env.nearestAwning || null,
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

    if (npc.vitals.state === "ok" && !world.ragdolls.has(npc.id) && intent.targetPos) {
      const targetPos = intent.targetId === player.id && (intent.action === "fight_back" || intent.action === "chase_carjacker")
        ? { x: player.x, y: player.y }
        : intent.targetPos;
      const dx = targetPos.x - npc.x;
      const dy = targetPos.y - npc.y;
      const d = Math.hypot(dx, dy);
      const speed = intent.action === "flee"
        ? 4.4
        : intent.action === "fight_back" || intent.action === "chase_carjacker"
          ? (npc.profile?.isOfficer ? 4.6 : 3.8)
          : 1.5;
      if (d > 1.3) {
        moveNpcAvoidingWalls(npc, dx, dy, speed, dt, env.hit || null);
      } else {
        const look = targetPos.lookAt || targetPos;
        if (look) npc.yaw = Math.atan2(look.y - npc.y, look.x - npc.x) + Math.PI / 2;
        if ((intent.action === "fight_back" || intent.action === "chase_carjacker") && intent.targetId === player.id && now - npc.lastAttackAt >= 1200) {
          npc.lastAttackAt = now;
          const pRes = applyDamage(player.vitals, { dmg: 8, knockback: 2.0 }, now);
          events.push({ type: "npc_strike_player", npcId: npc.id, ...pRes });
        }
      }
    }
  }

  // 6. Wanted pursuit step
  const officers = allNpcs.filter((n) => n.profile?.isOfficer);
  const wEv = stepWanted(world.wanted, {
    playerPos: player,
    playerSpeed: player.speed || 0,
    playerKo: player.vitals.state === "ko",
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
