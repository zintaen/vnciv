// NPC Utility AI brain, universal GTA-style vehicle hijacking, and NPC-NPC traffic/peer interactions.
// Pure JS (no DOM / three.js).
import { STIMULI } from "./stimulus.js";
import { desiredSchedule } from "./traits.js";
import { pickChatter } from "./chatter.js";

const COMMIT_MIN_MS = 1600;

function awayPos(npc, sx, sy, dist = 18) {
  const dx = npc.x - sx, dy = npc.y - sy, d = Math.hypot(dx, dy);
  const ux = d > 1e-3 ? dx / d : 1, uy = d > 1e-3 ? dy / d : 0;
  return { x: npc.x + ux * dist, y: npc.y + uy * dist };
}

/**
 * Evaluate Utility AI scores for one promoted NPC and choose a stable, personality-driven action.
 * Respects commitment hysteresis so urgent threats (FIRE_WARNING, EXPLOSION) preempt smoothly without jittering.
 */
export function evaluateNpcDecision(npc, ctx = {}) {
  const now = ctx.now ?? 0;
  const traits = npc.profile?.traits || { bravery: 0.5, temper: 0.5, curiosity: 0.5, lawfulness: 0.5, friendliness: 0.5 };
  const hpRatio = (npc.vitals?.hp ?? 100) / Math.max(1, npc.vitals?.maxHp ?? 100);
  const vitalsState = npc.vitals?.state || "ok";

  if (vitalsState === "ko" || vitalsState === "knockdown") {
    npc.intent = { action: vitalsState, targetId: null, targetPos: null, score: 10, urgent: true };
    return npc.intent;
  }

  const stimuli = ctx.stimuli || [];
  const nearNpcs = ctx.nearbyNpcs || [];
  const stalls = ctx.nearbyStalls || [];
  const sched = desiredSchedule(npc.profile || {}, ctx.hour ?? 10, ctx.weather || {});

  const scores = [];
  const push = (action, score, targetId = null, targetPos = null, chatterKind = null, urgent = false) => {
    if (score > 0) scores.push({ action, score, targetId, targetPos, chatterKind, urgent });
  };

  // Baseline daily schedule or rain reaction
  if (sched.seekShelter) {
    push("shelter_rain", 0.52, null, ctx.nearestAwning || null, "rain_shelter", false);
  } else if (sched.activity === "morning_exercise") {
    push("morning_exercise", 0.48, null, null, "morning_exercise", false);
  } else {
    push("routine", 0.35, null, null, null, false);
  }

  // Active police / patrol responders pursue wanted players even before nearby combat stimuli refresh
  if (npc.profile?.isOfficer && (ctx.wantedStars || 0) > 0 && (ctx.wantedPos || ctx.player)) {
    const tgt = ctx.wantedPos || { x: ctx.player.x, y: ctx.player.y };
    push("fight_back", 2.15, ctx.player?.id || null, { x: tgt.x, y: tgt.y }, "police_shout", true);
  }

  // Analyze perceived world stimuli
  for (const s of stimuli) {
    const isVictim = s.targetId === npc.id;
    const isActor = s.actorId === npc.id;
    if (isActor) continue;

    if (s.type === STIMULI.FIRE_WARNING || s.type === STIMULI.EXPLOSION) {
      // Everyone clears away from imminent blast or fire
      const ck = s.type === STIMULI.FIRE_WARNING ? "fire_panic" : "explosion_shock";
      push("flee", 2.4 + s.strength, s.actorId, awayPos(npc, s.x, s.y), ck, true);
      continue;
    }

    if (s.type === STIMULI.PUNCH || s.type === STIMULI.VEHICLE_IMPACT) {
      if (isVictim) {
        if (traits.bravery + traits.temper >= 1.05 && hpRatio >= 0.35) {
          push("fight_back", 1.7 + traits.temper * 0.6, s.actorId, { x: s.x, y: s.y }, "hit_angry", true);
        } else {
          push("flee", 1.65 + (1 - traits.bravery) * 0.6, s.actorId, awayPos(npc, s.x, s.y), "flee_scared", true);
        }
      } else if (npc.profile?.isOfficer || npc.profile?.isSecurity) {
        push("fight_back", 1.85, s.actorId, { x: s.x, y: s.y }, "police_shout", true);
      } else {
        // Bystander reaction: flee if timid, call police if lawful, gawk & film if curious (classic VN street scene!)
        if (traits.bravery < 0.4 && s.dist < 10) {
          push("flee", 1.25 + (0.45 - traits.bravery), s.actorId, awayPos(npc, s.x, s.y), "flee_scared", true);
        }
        if (traits.lawfulness >= 0.6 && s.severity >= 0.55) {
          push("call_police", 1.05 + traits.lawfulness * 0.45, s.actorId, { x: s.x, y: s.y }, "police_shout", false);
        }
        if (traits.curiosity >= 0.52 && traits.bravery >= 0.32 && s.dist >= 3.5 && s.dist <= 16) {
          // Stand 6-7m away facing the commotion and gawk
          const ang = Math.atan2(npc.y - s.y, npc.x - s.x);
          push("gawk_crowd", 0.95 + traits.curiosity * 0.5, s.actorId, {
            x: s.x + Math.cos(ang) * 6.5,
            y: s.y + Math.sin(ang) * 6.5,
            lookAt: { x: s.x, y: s.y },
          }, "gawk_curious", false);
        }
      }
    }

    if (s.type === STIMULI.CARJACK) {
      if (isVictim) {
        if (traits.bravery >= 0.45 && traits.temper >= 0.55) {
          push("chase_carjacker", 1.9, s.actorId, { x: s.x, y: s.y }, "carjack_angry", true);
        } else {
          push("flee", 1.75, s.actorId, awayPos(npc, s.x, s.y), "carjack_scared", true);
        }
      } else if (npc.profile?.isOfficer) {
        push("fight_back", 1.95, s.actorId, { x: s.x, y: s.y }, "police_shout", true);
      } else if (traits.lawfulness >= 0.6) {
        push("call_police", 1.15, s.actorId, { x: s.x, y: s.y }, "carjack_scared", false);
      } else if (traits.curiosity >= 0.5) {
        push("gawk_crowd", 1.0, s.actorId, { x: s.x, y: s.y, lookAt: { x: s.x, y: s.y } }, "gawk_curious", false);
      }
    }

    if (s.type === STIMULI.TRAFFIC_JAM) {
      push("argue_traffic", 0.85, s.actorId, { x: s.x, y: s.y }, "traffic_jam_honk", false);
    }

    if (s.type === STIMULI.HORN && s.dist <= 10.5 && !npc.profile?.isOfficer) {
      push("dodge_horn", 1.35, s.actorId, awayPos(npc, s.x, s.y, 4.5), "horn_startle", true);
    }
  }

  // Peaceful NPC-NPC interactions when calm
  const hadUrgent = scores.some((x) => x.urgent);
  if (!hadUrgent) {
    for (const o of nearNpcs) {
      if (!o || o.id === npc.id) continue;
      const d = Math.hypot(o.x - npc.x, o.y - npc.y);
      if (d <= 3.2 && traits.friendliness >= 0.58) {
        push("chat_peer", 0.58 + traits.friendliness * 0.25, o.id, { x: o.x, y: o.y }, "greet_friendly", false);
        break;
      }
    }
    for (const st of stalls) {
      const d = Math.hypot(st.x - npc.x, st.y - npc.y);
      if (d <= 5.5 && (sched.activity === "evening_hangout" || sched.activity === "breakfast_coffee")) {
        push("buy_street_food", 0.68, st.id, { x: st.x, y: st.y }, "vendor_invite", false);
        break;
      }
    }
  }

  scores.sort((a, b) => b.score - a.score);
  const best = scores[0] || { action: "routine", score: 0.35, urgent: false };

  // Hysteresis check: stay committed for at least COMMIT_MIN_MS unless urgent or significantly better
  const cur = npc.intent;
  if (cur && now < (npc.commitUntil || 0) && !best.urgent && best.score < (cur.score || 0) + 0.35) {
    return cur;
  }

  const changed = !cur || cur.action !== best.action;
  npc.intent = { ...best, activity: sched.activity, umbrella: sched.umbrella, raincoat: sched.raincoat, speedScale: sched.speedScale };
  npc.commitUntil = now + (best.urgent ? 800 : COMMIT_MIN_MS);
  if (changed && best.chatterKind) {
    npc.pendingChatter = pickChatter(best.chatterKind, npc.profile, Math.floor(now) + (npc.seed || 0));
  }
  return npc.intent;
}

/**
 * Universal GTA-style enter / hijack attempt on any active vehicle in the bubble.
 * - empty unlocked/locked vehicles: instant enter (locked cars sound brief alarm horn)
 * - AI-driven vehicles: rejects if too fast; driver may panic & floor the gas if already spooked;
 *   otherwise ejects driver onto the curb and returns driver reaction ("chase_carjacker" or "flee").
 */
export function attemptVehicleHijack(player, vehicle, driverNpc, bus, now = 0) {
  if (!player || !vehicle) return { ok: false, reason: "missing" };
  if (vehicle.health?.stage === 4 || vehicle.health?.exploded) {
    return { ok: false, reason: "wrecked" };
  }

  const speed = Math.abs(vehicle.drive?.v ?? vehicle.v ?? 0);
  if (vehicle.controller === "empty" || !driverNpc) {
    vehicle.controller = "player";
    vehicle.driverId = player.id;
    const locked = !!vehicle.locked;
    vehicle.locked = false;
    if (locked && bus) {
      bus.emit({ type: STIMULI.HORN, x: vehicle.x, y: vehicle.y, actorId: player.id, severity: 0.6 }, now);
    }
    return {
      ok: true,
      hijacked: false,
      unlockMs: locked ? 800 : 0,
      driverEjected: false,
      alarm: locked,
    };
  }

  if (speed > 4.5) {
    return { ok: false, reason: "too_fast", speed };
  }

  const traits = driverNpc.profile?.traits || { bravery: 0.5, temper: 0.5 };
  const recentDanger = bus ? bus.queryNear(vehicle.x, vehicle.y, 18, now).some(
    (s) => s.type === STIMULI.EXPLOSION || s.type === STIMULI.FIRE_WARNING || s.type === STIMULI.PUNCH,
  ) : false;

  // Already terrified timid driver hits the gas and speeds away before you open the door!
  if (recentDanger && traits.bravery < 0.4) {
    driverNpc.intent = { action: "flee_drive", targetId: player.id, score: 2.5, urgent: true };
    if (vehicle.drive) vehicle.drive.v = Math.max(vehicle.drive.v, 6.5);
    return { ok: false, reason: "fled_gas", npcReaction: "flee_drive" };
  }

  // Successful carjack: pull driver out beside the vehicle
  const h = vehicle.drive?.h ?? vehicle.h ?? 0;
  const ejectX = vehicle.x + Math.sin(h) * 1.4;
  const ejectY = vehicle.y - Math.cos(h) * 1.4;
  driverNpc.x = ejectX;
  driverNpc.y = ejectY;
  driverNpc.inVehicleId = null;

  vehicle.controller = "player";
  vehicle.driverId = player.id;

  const angryChaser = traits.temper >= 0.55 && traits.bravery >= 0.45;
  const npcReaction = angryChaser ? "chase_carjacker" : "flee";
  const chatter = pickChatter(angryChaser ? "carjack_angry" : "carjack_scared", driverNpc.profile, Math.floor(now));
  driverNpc.pendingChatter = chatter;
  driverNpc.intent = {
    action: npcReaction,
    targetId: player.id,
    targetPos: { x: vehicle.x, y: vehicle.y },
    score: 2.0,
    urgent: true,
  };
  driverNpc.commitUntil = now + 4000;

  if (bus) {
    bus.emit({
      type: STIMULI.CARJACK,
      x: vehicle.x,
      y: vehicle.y,
      actorId: player.id,
      targetId: driverNpc.id,
      severity: 0.85,
    }, now);
  }

  return {
    ok: true,
    hijacked: true,
    driverEjected: true,
    ejectPos: { x: ejectX, y: ejectY },
    npcReaction,
    chatter,
  };
}

/**
 * Detect close NPC-NPC vehicle fender-benders so AI drivers stop briefly to argue and cause honking traffic jams.
 */
export function detectAiTrafficFenderBenders(vehicles, npcMap, bus, now = 0) {
  const incidents = [];
  for (let i = 0; i < vehicles.length; i++) {
    const a = vehicles[i];
    if (a.controller !== "ai" || a.arguingUntil > now) continue;
    for (let j = i + 1; j < vehicles.length; j++) {
      const b = vehicles[j];
      if (b.controller !== "ai" || b.arguingUntil > now) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const minD = (a.r || 1.2) + (b.r || 1.2);
      const speedDiff = Math.abs((a.drive?.v ?? 0) - (b.drive?.v ?? 0));
      if (d < minD && speedDiff > 1.5) {
        a.arguingUntil = now + 4500;
        b.arguingUntil = now + 4500;
        if (a.drive) a.drive.v = 0;
        if (b.drive) b.drive.v = 0;
        const da = npcMap?.get(a.driverId);
        if (da) da.pendingChatter = pickChatter("traffic_jam_honk", da.profile, Math.floor(now));
        if (bus) {
          bus.emit({ type: STIMULI.TRAFFIC_JAM, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, actorId: a.id, severity: 0.6 }, now);
          bus.emit({ type: STIMULI.HORN, x: b.x, y: b.y, actorId: b.id, severity: 0.5 }, now);
        }
        incidents.push({ a: a.id, b: b.id, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      }
    }
  }
  return incidents;
}
