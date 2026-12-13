// Central living-world feature plugin: connects 40m NPC social bubble, GTA-style vehicle hijacking,
// 10-vehicle physics & fire/explosion damage, comedic melee combat, "115" hospital revival, 1-4 star patrol,
// 3D FX (speech bubbles, dizzy stars, flung hats/sandals, blast fireballs), Web Audio cues, and Multiplayer sync.
import { t } from "../../../i18n.js";
import { register } from "../registry.js";
import { addKey, keyOf } from "../keys.js";
import { decodeLook } from "../logic.js";
import { vnHour, freshWeather, rainLevel, now as clockNow } from "../../../core/clock.js";
import { VEHICLE_SPECS, isHumanPowered } from "../drive/specs.js";
import { DMG_STAGE } from "../drive/damage.js";
import { createSocialWorld, syncBubble, triggerPlayerMelee, stepSocialWorld } from "../social/bubble.js";
import { evaluateNpcDecision, attemptVehicleHijack } from "../social/brain.js";
import { STIMULI } from "../social/stimulus.js";
import { addOffense } from "../social/wanted.js";
import { applyDamage, startMelee, createVitals, reviveAtHospital, createRagdollBody, stepRagdollSlide } from "../social/combat.js";
import { createLivingFx3d } from "../social/fx3d.js";
import { pickChatter } from "../social/chatter.js";
import * as net from "../net.js";

const G_ACT = () => t("Actions");
addKey({ action: "punch", default: "z", order: 70, group: G_ACT, label: () => t("Punch / Kick (LMB)"), run: (S) => doPunch(S) });
addKey({ action: "block", default: "1", order: 71, group: G_ACT, label: () => t("Block attack (Hold RMB)") });
addKey({ action: "horn", default: "2", order: 72, group: G_ACT, label: () => t("Vehicle horn"), run: (S) => doHorn(S) });

const VEH_LABELS = {
  bicycle: () => t("Bicycle"),
  xichlo: () => t("Cyclo"),
  underbone: () => t("Underbone"),
  scooter: () => t("Scooter"),
  bagac: () => t("Three-wheeler"),
  sedan: () => t("Sedan"),
  suv: () => t("SUV"),
  bus: () => t("Bus"),
  xuong: () => t("Sampan"),
  boat_motor: () => t("Motorboat"),
};

const REGION_BY_STATE = {
  // South & Mekong
  HCM: "south", BDU: "south", DNA: "south", TNI: "south", VLO: "south",
  CTH: "south", AGI: "south", DTH: "south", CMA: "south",
  // Central & Highlands
  HUE: "central", QTR: "central", QNG: "central", KHO: "central", GLA: "central", DLA: "central", LDO: "central",
};

function regionOf(abbr) {
  return REGION_BY_STATE[abbr] || "north";
}

function findStalls(world) {
  const out = [];
  for (const it of world?.items || []) {
    if (!it || it.kind === "occupied") continue;
    const lbl = String(it.name || it.label || "").toLowerCase();
    if (/phở|bún|cơm|bánh mì|trà|cà phê|chợ|quán/.test(lbl)) {
      const kind = /phở|bún|cơm/.test(lbl) ? "pho" : /bánh/.test(lbl) ? "banh_mi" : "tra_da";
      out.push({ id: `stall_${out.length}`, kind, x: it.x, y: it.y });
    }
  }
  const kh = world?.kitHouses;
  if (kh?.length) {
    const kinds = ["tra_da", "pho", "banh_mi"];
    for (let i = 0; i < kh.length && out.length < 40; i += 12) {
      const h = kh[i];
      if (h && Number.isFinite(h.ax) && Number.isFinite(h.bx)) {
        out.push({ id: `shop_${i}`, kind: kinds[i % 3], x: (h.ax + h.bx) * 0.5, y: (h.ay + h.by) * 0.5 });
      }
    }
  }
  return out;
}

function pickSafeHub(S, fallbackX, fallbackY) {
  const hit = S.world?.block?.hit;
  if (!hit || !hit(fallbackX, fallbackY, 1.5)) return { x: fallbackX, y: fallbackY };
  for (let r = 8; r <= 60; r += 8) {
    for (let a = 0; a < 8; a++) {
      const ang = (a * Math.PI) / 4;
      const x = fallbackX + Math.cos(ang) * r, y = fallbackY + Math.sin(ang) * r;
      if (!hit(x, y, 1.5)) return { x, y };
    }
  }
  return { x: S.px || 0, y: S.py || 0 };
}

function vehSurfaceY(S, st) {
  return VEHICLE_SPECS[st.kind]?.watercraft
    ? (S.world.water?.(st.x, st.y) ?? S.world.surface(st.x, st.y))
    : S.world.surface(st.x, st.y);
}

function doHorn(S) {
  const d = S.livingData;
  if (!d || !S.world) return;
  const now = Date.now();
  d.world.bus.emit({ type: STIMULI.HORN, x: S.px, y: S.py, actorId: S.myId || "me", severity: 0.7 }, now);
  if (S.live?.car?.st?.kind === "bicycle" || S.live?.car?.st?.kind === "xichlo") {
    S.sound?.cue?.("bike_bell");
  } else {
    S.sound?.cue?.("horn");
  }
}

function doPunch(S) {
  const d = S.livingData;
  if (!d || !S.world || S.live?.car || S.air) return;
  if (d.vitals.state === "knockdown" || d.vitals.state === "ko") {
    S.toast(t("You are already dizzy!"));
    return;
  }
  const now = Date.now();
  const camYaw = S.yaw ?? S.ph;
  const cfx = Math.sin(camYaw), cfy = Math.cos(camYaw);
  const curDiff = Math.abs(Math.atan2(Math.sin(camYaw - S.ph), Math.cos(camYaw - S.ph)));
  let aimNpc = null, bestD = 2.7;
  for (const npc of d.world.npcs.values()) {
    if (npc.vitals.state === "ko") continue;
    const dx = npc.x - S.px, dy = npc.y - S.py, dist = Math.hypot(dx, dy);
    if (dist <= bestD && (dist < 0.25 || (dx / dist) * cfx + (dy / dist) * cfy > 0.15)) {
      bestD = dist;
      aimNpc = npc;
    }
  }
  if (aimNpc) {
    S.ph = S.face = Math.atan2(aimNpc.x - S.px, aimNpc.y - S.py);
  } else if (!S.keys?.size && curDiff < 1.35) {
    S.ph = S.face = camYaw;
  }

  const player = { id: S.myId || "me", x: S.px, y: S.py, yaw: S.ph, speed: 0, vitals: d.vitals };
  const res = triggerPlayerMelee(d.world, player, now);
  if (!res.struck) return;

  d.punchUntil = now + res.move.cooldownMs;
  d.punchDuration = res.move.cooldownMs;
  d.punchElapsed = 0;
  d.punchActive = true;
  d.punchStep = res.move.step;

  if (res.hits.length) {
    S.sound?.cue?.(res.move.step === 2 ? "kick" : "punch");
    for (const h of res.hits) {
      const npc = d.world.npcs.get(h.id);
      if (npc && h.hatOff) d.fx?.spawnFling("hat", npc.x, S.world.surface(npc.x, npc.y), -npc.y, Math.sin(S.ph) * 2.2, 4.4, -Math.cos(S.ph) * 2.2);
      if (npc && h.sandalOff) d.fx?.spawnFling("sandal", npc.x, S.world.surface(npc.x, npc.y), -npc.y, Math.cos(S.ph) * 2.8, 3.6, Math.sin(S.ph) * 2.8);
    }
  } else {
    S.sound?.cue?.(res.move.step === 2 ? "kick" : "punch");
  }

  // PvP hit check against online room peers within 3.0m
  if (S.room && S.peers) {
    const fx = Math.sin(S.ph), fy = Math.cos(S.ph);
    for (const p of S.peers.values()) {
      if (!p.g?.visible) continue;
      const dx = p.x - S.px, dy = p.y - S.py, dist = Math.hypot(dx, dy);
      if (dist <= 2.9 && (dist < 0.2 || (dx / dist) * fx + (dy / dist) * fy > -0.25)) {
        d.world.bus.emit({ type: STIMULI.PUNCH, x: p.x, y: p.y, actorId: S.myId || "me", targetId: p.id, severity: 0.9 }, now);
        S.room.send(net.netHit(p.id, res.move.step, fx, fy));
        break;
      }
    }
  }
}

function doBailOut(S, bailOut, causeMsg) {
  const d = S.livingData;
  if (!d || !S.live?.car) return;
  const ej = S.live.eject(S.me);
  if (!ej) return;
  if (ej.parkedEntry && ej.st?.health) {
    d.lingeringVehs.set(ej.parkedEntry.id, { st: ej.st, entry: ej.parkedEntry });
  }
  const res = applyDamage(d.vitals, {
    dmg: bailOut?.riderDamage ?? 14,
    knockback: 6.5,
    dizzyMs: 2200,
    forceKnockdown: true,
    fromFall: true,
    hatOff: bailOut?.hatOff !== false,
    sandalOff: !!bailOut?.sandalOff,
  }, Date.now());

  const g = S.world.surface(S.px, S.py);
  if (res.hatOff) d.fx?.spawnFling("hat", S.px, g, -S.py, (bailOut?.vx || 3) * 0.5, 4.5, -(bailOut?.vy || 0) * 0.5);
  if (res.sandalOff) d.fx?.spawnFling("sandal", S.px, g, -S.py, -(bailOut?.vy || 2) * 0.4, 3.8, (bailOut?.vx || 2) * 0.4);

  d.playerRagdoll = createRagdollBody({
    x: S.px, y: S.py, z: 0.7,
    vx: bailOut?.vx ?? Math.sin(S.ph) * 6,
    vy: bailOut?.vy ?? Math.cos(S.ph) * 6,
    vz: bailOut?.vz ?? 3.4,
    yaw: S.ph,
    spinRate: bailOut?.spinRate ?? 5.5,
  });

  if (bailOut?.helmetReduced) S.toast(t("Helmet absorbed 50% of the fall!"));
  else if (causeMsg) S.toast(causeMsg);
}

function doHijackOrBail(S) {
  const d = S.livingData;
  if (!d || !S.world) return;
  const now = Date.now();

  // If currently riding as online passenger, dismount cleanly
  if (d.ridingPeerId) {
    d.ridingPeerId = null;
    S.room?.send(net.netRideLeave());
    S.toast(t("You left the ride."));
    return;
  }

  // If currently driving: stop/dismount or bail out at speed!
  if (S.live.car) {
    const v = Math.abs(S.live.car.st.v || 0);
    if (v <= 1.2) {
      const out = S.live.getOff(S.me);
      if (out) {
        if (out.parkedEntry && out.st?.health && out.st.health.stage >= DMG_STAGE.WHITE_SMOKE) {
          d.lingeringVehs.set(out.parkedEntry.id, { st: out.st, entry: out.parkedEntry });
        }
        S.px = out.x; S.py = out.y; S.ph = S.face = out.yaw; S.near = null; S.checkNear(0);
      }
    } else {
      doBailOut(S, {
        vx: Math.cos(S.live.car.st.h) * v * 0.85,
        vy: Math.sin(S.live.car.st.h) * v * 0.85,
        vz: 2.8,
        riderDamage: Math.round(Math.min(35, v * 1.4)),
        hatOff: true,
      }, t("You got bumped off the bike!"));
      S.sound?.cue?.("kick");
    }
    return;
  }

  const cand = S.live.nearAnyVehicle(S.px, S.py, 4.5);
  if (!cand) return;

  if (cand.kind === "parked") {
    if (cand.item.health?.exploded || cand.item.health?.stage === DMG_STAGE.WRECK) {
      S.toast(t("This vehicle is wrecked!"));
      return;
    }
    if (S.live.getOn(cand.item, S.me, { living: true })) {
      d.switchedVehicle = true;
      S.near = null;
      S.checkNear(0);
    }
    return;
  }

  // AI traffic hijack
  const agent = cand.item;
  const simVeh = {
    id: `ai_${agent.id}`,
    kind: cand.vehKind,
    x: agent.x,
    y: agent.y,
    h: agent.h,
    controller: "ai",
    drive: { v: agent.v || 0, h: agent.h },
    health: { stage: 0 },
  };
  const driverNpc = {
    id: `drv_${agent.id}`,
    x: agent.x,
    y: agent.y,
    profile: { region: d.region, traits: { bravery: ((agent.id * 37) % 100) / 100, temper: ((agent.id * 53) % 100) / 100 } },
  };
  const hRes = attemptVehicleHijack({ id: S.myId || "me", x: S.px, y: S.py }, simVeh, driverNpc, d.world.bus, now);
  if (!hRes.ok) {
    if (hRes.reason === "too_fast") S.toast(t("That vehicle is moving too fast!"));
    else if (hRes.reason === "fled_gas") { S.toast(t("The driver panicked and sped away!")); S.sound?.cue?.("screech"); }
    return;
  }

  const res = S.live.hijackTraffic(agent, S.me);
  if (res) {
    d.switchedVehicle = true;
    addOffense(d.world.wanted, "CARJACK", now, { x: S.px, y: S.py });
    S.sound?.cue?.("horn");
    d.fx?.spawnChatter(`drv_${agent.id}`, agent.x, S.world.surface(agent.x, agent.y), -agent.y, hRes.chatter, 2.8);
  }
}

function doRideJoin(S) {
  const d = S.livingData;
  if (!d || !S.room || !S.peers) return;
  if (d.ridingPeerId) {
    d.ridingPeerId = null;
    S.room.send(net.netRideLeave());
    S.toast(t("You left the ride."));
    return;
  }
  if (S.live.car) return;
  let best = null, bd = 4.0;
  for (const p of S.peers.values()) {
    if (!p.g?.visible || !p.veh) continue;
    const dist = Math.hypot(p.x - S.px, p.y - S.py);
    if (dist < bd) { bd = dist; best = p; }
  }
  if (!best) return;
  d.ridingPeerId = best.id;
  S.room.send(net.netRideJoin(best.id, 1));
  S.toast(t("Joined {name}'s ride.", { name: best.name }));
}

function attachListeners(S) {
  const d = S.livingData;
  d.onUp = (e) => {
    const k = e.key?.toLowerCase();
    if (k === keyOf("block")) d.blockHeld = false;
    if (k === (keyOf("jump") || " ")) d.handbrakeHeld = false;
    if (k === keyOf("forward") || k === "arrowup") d.lastPedalUpAt = Date.now();
  };
  d.onBlur = () => { d.blockHeld = false; d.mouseBlockHeld = false; d.handbrakeHeld = false; d.pedalTapPulse = false; };
  addEventListener("keyup", d.onUp, true);
  addEventListener("blur", d.onBlur);
}

function onEntered(S) {
    if (S.livingData) onExit(S);
    const C = S.C || {};
    const region = regionOf(C.state_abbr);
    const hospitalPos = pickSafeHub(S, 140, 140);
    const stationPos = pickSafeHub(S, -140, -140);
    const world = createSocialWorld({ region, hospitalPos, stationPos });
    world.stalls = findStalls(S.world);

    const look = decodeLook(S.lookCode());
    const vitals = createVitals({ maxHp: 100, maxStamina: 100, helmet: look.hat === 2 });
    const fx = S.world?.scene ? createLivingFx3d(S.world.scene) : null;

    S.livingData = {
      region,
      world,
      vitals,
      fx,
      blockHeld: false,
      mouseBlockHeld: false,
      handbrakeHeld: false,
      pedalTapPulse: false,
      lastPedalUpAt: 0,
      punchUntil: 0,
      punchDuration: 380,
      punchElapsed: 0,
      punchActive: false,
      punchStep: 0,
      playerRagdoll: null,
      ridingPeerId: null,
      activeCarId: null,
      switchedVehicle: false,
      burnSent: new Set(),
      explodeSent: new Set(),
      remoteBurns: new Map(),
      lingeringVehs: new Map(),
      npcOverrides: new Map(),
      npcAttackTimes: new Map(),
      lastGear: 1,
      lastStars: 0,
      lastSirenAt: 0,
      lastFireAt: 0,
      lastWheelAt: 0,
      lastFoodToastAt: -Infinity,
      lastChatterAt: new Map(),
    };
    S.live?.setNpcOverrides?.(S.livingData.npcOverrides);
    attachListeners(S);
}

function onKey(S, k) {
    const d = S.livingData;
    if (!d) return;
    if (k === keyOf("block") && !S.live?.car && !S.air) { d.blockHeld = true; S.sound?.cue?.("block"); return true; }
    if (k === (keyOf("jump") || " ") && S.live?.car) { d.handbrakeHeld = true; return true; }
    // Record rapid pedaling taps on W/Up without hijacking forward key
    if ((k === keyOf("forward") || k === "arrowup") && S.live?.car && isHumanPowered(S.live.car.st.kind)) {
      if (Date.now() - d.lastPedalUpAt < 380) d.pedalTapPulse = true;
    }
}

function onMouseClick(S, btn) {
  if (btn === 0) doPunch(S);
}

function onMouseBtn(S, btn, down) {
  const d = S.livingData;
  if (!d || btn !== 2) return;
  if (down && !S.dialogOpen() && !S.panelOpen() && !S.live?.car && !S.air) {
    d.mouseBlockHeld = true;
    S.sound?.cue?.("block");
  } else if (!down) {
    d.mouseBlockHeld = false;
  }
}

function onDriveInput(S) {
    const d = S.livingData;
    if (!d) return;
    const pedalTap = !!d.pedalTapPulse;
    d.pedalTapPulse = false;
    return {
      pedalTap,
      handbrake: d.handbrakeHeld,
      helmet: d.vitals.helmet,
      riderSeated: true,
    };
}

function onDrive(S, driveEv) {
    const d = S.livingData, car = S.live?.car;
    if (!d || !car || !Array.isArray(driveEv)) return;
    const now = Date.now(), st = car.st, vh = st.health;

    for (const ev of driveEv) {
      if (ev.type === "gear_shift" && ev.gear !== d.lastGear) {
        d.lastGear = ev.gear;
        S.sound?.cue?.("gear_shift");
      } else if (ev.type === "wheel_lift" && now - d.lastWheelAt > 1200) {
        d.lastWheelAt = now;
        d.fx?.spawnChatter(S.myId || "me", S.px, S.world.surface(S.px, S.py), -S.py, "Ối nghiêng xe rồi!!", 1.6);
      } else if (ev.type === "stage_changed") {
        if (ev.to === DMG_STAGE.WHITE_SMOKE) S.toast(t("Engine is smoking!"));
        else if (ev.to === DMG_STAGE.BLACK_SMOKE) S.toast(t("Engine trouble — black smoke!"));
      } else if (ev.type === "fire_start") {
        S.toast(t("Vehicle on fire! Jump out now!"));
        d.world.bus.emit({ type: STIMULI.FIRE_WARNING, x: st.x, y: st.y, actorId: S.myId || "me", severity: 1.0 }, now);
        if (S.room && !d.burnSent.has(car.id)) {
          d.burnSent.add(car.id);
          S.room.send(net.netVehBurn(car.id, st.x + (S.cellOff?.[0] || 0), st.y + (S.cellOff?.[1] || 0), st.kind));
        }
      } else if (ev.type === "impact") {
        if (ev.bailOut) {
          S.sound?.cue?.("screech");
          doBailOut(S, ev.bailOut, t("You got bumped off the bike!"));
          return;
        } else if (ev.vehDmg > 12) {
          S.sound?.cue?.("kick");
        }
        // Online vehicle ram sync
        if (S.room && S.peers && ev.speed >= 2.5) {
          const rx = Math.cos(st.h), ry = Math.sin(st.h);
          for (const p of S.peers.values()) {
            if (!p.g?.visible) continue;
            if (Math.hypot(p.x - st.x, p.y - st.y) <= (VEHICLE_SPECS[st.kind]?.r || 1.2) + 1.4) {
              S.room.send(net.netRam(p.id, st.kind, ev.speed, rx, ry));
              break;
            }
          }
        }
      } else if (ev.type === "explode") {
        d.fx?.spawnExplosion(st.x, vehSurfaceY(S, st), -st.y);
        S.sound?.cue?.("explode");
        if (S.room && !d.explodeSent.has(car.id)) {
          d.explodeSent.add(car.id);
          S.room.send(net.netVehExplode(car.id));
        }
        doBailOut(S, { vx: 4, vy: 4, vz: 5.5, riderDamage: 55, hatOff: true, sandalOff: true }, null);
      }
    }

    if (vh?.stage === DMG_STAGE.FIRE && now - d.lastFireAt > 700) {
      d.lastFireAt = now;
      S.sound?.cue?.("fire");
    }
    if (st.kind === "xuong" && Math.abs(st.v) > 1.0 && Math.random() < 0.04) S.sound?.cue?.("paddle");
    else if (st.dyn?.coasting && Math.random() < 0.03) S.sound?.cue?.("freewheel");
}

function onLivingMove(S, dt) {
    const d = S.livingData;
    if (!d) return undefined;
    if (d.ridingPeerId) {
      const peer = S.peers?.get(d.ridingPeerId);
      if (!peer || !peer.g?.visible) {
        d.ridingPeerId = null;
        return undefined;
      }
      return { x: peer.cx - Math.sin(peer.r) * 0.55, y: peer.cy + Math.cos(peer.r) * 0.55, yaw: peer.r, speed: 0 };
    }
    if (d.playerRagdoll?.active) {
      const b = d.playerRagdoll;
      const alive = stepRagdollSlide(b, dt, S.world?.block?.hit || null);
      const rx = b.x, ry = b.y, rz = b.z || 0;
      if (!alive) d.playerRagdoll = null;
      return { x: rx, y: ry, z: rz, yaw: S.ph, speed: 0 };
    }
    if (d.vitals.state === "knockdown" || d.vitals.state === "ko") {
      return { x: S.px, y: S.py, z: 0, yaw: S.ph, speed: 0 };
    }
    return undefined;
}

function onFrame(S, dt) {
    const d = S.livingData;
    if (!d || !S.world) return;
    const now = Date.now();
    d.vitals.blockActive = (d.blockHeld || d.mouseBlockHeld) && !S.live?.car && d.vitals.state !== "knockdown" && d.vitals.state !== "ko";
    d.vitals.helmet = decodeLook(S.lookCode()).hat === 2;

    // 1. Gather walkers + nearby vehicles into 40m living bubble
    const list = S.live?.crowd ? S.world.walkers((now / 1000) % 86400) : [];
    const railNpcs = [];
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      if (!w || w.x > 9e4) continue;
      railNpcs.push({ id: `npc_${w.i}`, slotIdx: w.i, seed: w.i, x: w.x, y: w.y, yaw: w.h + Math.PI / 2 });
    }
    const railVehs = [
      ...(S.live?.parked || []).slice(0, 60).map((p) => ({ id: p.id, kind: p.kind, x: p.x, y: p.y, h: p.h, controller: "empty" })),
      ...(S.live?.nearAgents || []).slice(0, 40).map((a) => ({
        id: `ai_${a.id}`, kind: S.live?.mapTrafficKind ? S.live.mapTrafficKind(a.kind) : "scooter",
        x: a.x, y: a.y, h: a.h, v: a.v, controller: "ai",
      })),
    ];
    syncBubble(d.world, { id: S.myId || "me", x: S.px, y: S.py }, railNpcs, railVehs, now);

    // Sync player's actively driven vehicle into social bubble so pedestrian collisions & blasts see it
    const car = S.live?.car;
    if (car && car.living) {
      const prev = d.world.vehicles.get(car.id);
      const specR = VEHICLE_SPECS[car.st.kind]?.r || 1.1;
      d.world.vehicles.set(car.id, {
        ...(prev || {}),
        id: car.id,
        kind: car.st.kind,
        x: car.st.x,
        y: car.st.y,
        h: car.st.h,
        r: specR,
        controller: "player",
        driverId: S.myId || "me",
        drive: { ...(prev?.drive || {}), v: car.st.v || 0, h: car.st.h },
        health: car.st.health,
      });
      d.activeCarId = car.id;
    } else if (d.activeCarId) {
      const old = d.world.vehicles.get(d.activeCarId);
      if (old) {
        old.controller = "empty";
        old.driverId = null;
        if (old.drive) old.drive.v = 0;
      }
      d.activeCarId = null;
    }

    // 2. Step lingering burning vehicles parked on the street after player bailed out!
    for (const [id, lv] of d.lingeringVehs) {
      const st = lv.st;
      if (!st?.health) { d.lingeringVehs.delete(id); continue; }
      d.fx?.updateVehicleFx(id, st.x, vehSurfaceY(S, st), -st.y, st.health.stage, dt);
      const events = d.world.vehicles.has(id) ? [] : null;
      if (st.health.stage === DMG_STAGE.FIRE) {
        st.health.burnTimer = Math.max(0, st.health.burnTimer - dt);
        if (st.health.burnTimer <= 0 && !st.health.exploded) {
          st.health.exploded = true;
          st.health.stage = DMG_STAGE.WRECK;
          d.fx?.spawnExplosion(st.x, vehSurfaceY(S, st), -st.y);
          S.sound?.cue?.("explode");
          d.world.bus.emit({ type: STIMULI.EXPLOSION, x: st.x, y: st.y, actorId: S.myId || "me", severity: 1.0 }, now);
          if (S.room && !d.explodeSent.has(id)) {
            d.explodeSent.add(id);
            S.room.send(net.netVehExplode(id));
          }
          d.lingeringVehs.delete(id);
        }
      } else if (st.health.exploded || st.health.stage === DMG_STAGE.WRECK) {
        d.lingeringVehs.delete(id);
      }
      void events;
    }

    // 3. Step social bubble + handle revival / busted / healing / chatter events
    const fw = freshWeather(S.clock?.weather);
    const rain = S.world.weather?.()?.rain ?? (fw ? rainLevel(fw.mm) : 0);
    const speed = car ? Math.abs(car.st.v || 0) : Math.hypot(S.vel?.[0] || 0, S.vel?.[1] || 0);
    const simEv = stepSocialWorld(d.world, {
      id: S.myId || "me", x: S.px, y: S.py, yaw: S.ph, speed, vitals: d.vitals,
    }, dt, now, { hour: vnHour(clockNow()), weather: { rain }, switchedVehicle: d.switchedVehicle, hit: S.world?.block?.hit });
    d.switchedVehicle = false;

    for (const ev of simEv) {
      if (ev.type === "chatter") {
        const lastT = d.lastChatterAt.get(ev.npcId) || 0;
        if (now - lastT > 4000) {
          d.lastChatterAt.set(ev.npcId, now);
          d.fx?.spawnChatter(ev.npcId, ev.x, S.world.surface(ev.x, ev.y), -ev.y, ev.text);
        }
      } else if (ev.type === "ped_struck") {
        if (ev.hatOff) d.fx?.spawnFling("hat", ev.x, S.world.surface(ev.x, ev.y), -ev.y, (ev.vx || 1) * 0.6, 4.4, -(ev.vy || 0) * 0.6);
        if (ev.sandalOff) d.fx?.spawnFling("sandal", ev.x, S.world.surface(ev.x, ev.y), -ev.y, (ev.vx || 1) * 0.4, 3.8, -(ev.vy || 0) * 0.4);
        if (ev.speed >= 4.5) S.sound?.cue?.("kick");
      } else if (ev.type === "player_hurt") {
        if (S.live?.car) S.live.eject(S.me);
        if ((ev.kx || ev.ky || ev.kz) && ev.applied) {
          d.playerRagdoll = createRagdollBody({ x: S.px, y: S.py, z: 0.4, vx: ev.kx || 0, vy: ev.ky || 0, vz: ev.kz || 4.0, yaw: S.ph });
        }
        const pg0 = S.world.surface(S.px, S.py);
        if (ev.hatOff) d.fx?.spawnFling("hat", S.px, pg0, -S.py, (ev.kx || 2) * 0.4, 4.2, -(ev.ky || 0) * 0.4);
        if (ev.sandalOff) d.fx?.spawnFling("sandal", S.px, pg0, -S.py, -(ev.ky || 2) * 0.4, 3.5, (ev.kx || 2) * 0.4);
        S.sound?.cue?.("kick");
      } else if (ev.type === "npc_strike_player") {
        d.npcAttackTimes.set(ev.npcId, now);
        S.sound?.cue?.(d.vitals.blockActive ? "block" : "punch");
      } else if (ev.type === "revive") {
        S.px = ev.x; S.py = ev.y;
        d.playerRagdoll = null;
        S.minimap?.banner(ev.banner, "med", 3200);
        S.sound?.cue?.("ambulance");
        if (S.room) S.room.send(net.netRevive(ev.x + (S.cellOff?.[0] || 0), ev.y + (S.cellOff?.[1] || 0)));
      } else if (ev.type === "busted") {
        if (car) S.live.eject(S.me);
        S.px = ev.x; S.py = ev.y;
        d.playerRagdoll = null;
        S.minimap?.banner(ev.text, "police", 3400);
        S.sound?.cue?.("whistle");
      } else if (ev.type === "escaped") {
        S.toast(t("Evaded the patrol!"));
      } else if (ev.type === "food_heal") {
        S.sound?.cue?.("eat");
        if (now - d.lastFoodToastAt > 6000) {
          d.lastFoodToastAt = now;
          S.toast(t("Street snack: HP restored!"));
        }
      } else if (ev.type === "explode") {
        d.fx?.spawnExplosion(ev.x, S.world.surface(ev.x, ev.y), -ev.y);
        S.sound?.cue?.("explode");
      }
    }

    // 4. Police chase siren cadence & HUD star alert
    if (d.world.wanted.stars > d.lastStars) {
      S.sound?.cue?.("whistle");
    }
    d.lastStars = d.world.wanted.stars;
    if (d.world.wanted.stars >= 2 && now - d.lastSirenAt > 4200) {
      d.lastSirenAt = now;
      S.sound?.cue?.("siren");
    }

    // 5. Sync promoted NPCs to Crowd overrides + dizzy stars / police beacons / speech positions
    d.npcOverrides.clear();
    for (const npc of d.world.npcs.values()) {
      const surfY = S.world.surface(npc.x, npc.y);
      const activeOverride = npc.vitals.state !== "ok" || (npc.intent?.action && npc.intent.action !== "routine") || npc.dispatchedOfficer;
      if (activeOverride) {
        const isDown = npc.vitals.state === "knockdown" || npc.vitals.state === "ko";
        const moveSpd = isDown ? 0 : npc.intent.action === "flee" ? 4.4 : npc.intent.action === "fight_back" || npc.intent.action === "chase_carjacker" ? (npc.profile?.isOfficer ? 4.6 : 3.8) : 0;
        const clip = isDown ? "idle" : moveSpd === 0 && (npc.intent.action === "gawk_crowd" || npc.intent.action === "call_police" || npc.intent.action === "chat_peer") ? "talk" : null;
        const atkAt = d.npcAttackTimes.get(npc.id) || 0;
        const atkDt = now - atkAt;
        const attackT = atkDt >= 0 && atkDt < 360 ? atkDt / 360 : 0;
        d.npcOverrides.set(npc.id, { x: npc.x, y: npc.y, yaw: npc.yaw, speed: moveSpd, clip, down: isDown, attackT });
      }
      d.fx?.setStars(npc.id, npc.x, surfY, -npc.y, (npc.vitals.dizzyMs || 0) > 0);
      d.fx?.setOfficerBeacon(npc.id, npc.x, surfY, -npc.y, !!(npc.profile?.isOfficer && d.world.wanted.stars > 0));
      d.fx?.trackActor(npc.id, npc.x, surfY, -npc.y);
    }

    // 6. Player stars, vehicle smoke/fire FX & pose overlay for pose.js
    const pg = S.world.surface(S.px, S.py);
    d.fx?.setStars(S.myId || "me", S.px, pg, -S.py, (d.vitals.dizzyMs || 0) > 0);
    d.fx?.trackActor(S.myId || "me", S.px, pg, -S.py);
    if (car?.st?.health) {
      d.fx?.updateVehicleFx(car.id, car.st.x, vehSurfaceY(S, car.st), -car.st.y, car.st.health.stage, dt);
    }
    for (const [vid, rb] of d.remoteBurns) {
      if (now > rb.explodeAt + 1500) { d.remoteBurns.delete(vid); continue; }
      d.fx?.updateVehicleFx(vid, rb.x, S.world.surface(rb.x, rb.y), -rb.y, DMG_STAGE.FIRE, dt);
    }
    d.fx?.update(dt, now);

    // 7. Build pose.js livingPose overlay (frame-time delta ensures animations play smoothly even under low FPS)
    let punchT = 0;
    if (d.punchActive) {
      d.punchElapsed += Math.max(0, dt * 1000);
      if (d.punchElapsed >= d.punchDuration) {
        d.punchActive = false;
      } else {
        punchT = d.punchElapsed / Math.max(1, d.punchDuration);
      }
    }
    const dyn = car?.st?.dyn;
    S.livingPose = {
      pedalPhase: car && VEHICLE_SPECS[car.st.kind]?.propulsion === "pedal" && !dyn?.coasting ? (dyn?.pedalPhase ?? 0) : null,
      standPedal: !!dyn?.standPedal,
      rowPhase: car && VEHICLE_SPECS[car.st.kind]?.propulsion === "paddle" ? (dyn?.rowPhase ?? 0) : null,
      punchT,
      punchStep: d.punchStep,
      block: d.vitals.blockActive,
      knockdown: d.vitals.state === "knockdown",
      ko: d.vitals.state === "ko",
      ragdollRoll: d.playerRagdoll?.roll || 0,
      dizzy: (d.vitals.dizzyMs || 0) > 0,
    };

    // 8. Push state to HUD bars
    let vehHud = null;
    if (car) {
      const k = car.st.kind, spec = VEHICLE_SPECS[k], vh = car.st.health;
      let mode = "";
      if (spec?.propulsion === "pedal") mode = dyn?.exhausted ? t("Tired") : dyn?.standPedal ? t("Sprint pedal") : dyn?.coasting ? t("Coasting") : t("Pedal");
      else if (spec?.propulsion === "paddle") mode = t("Paddle");
      else if (spec?.propulsion === "geared") mode = t("Gear {n}", { n: dyn?.gear || 1 });
      vehHud = {
        label: (VEH_LABELS[k] ? VEH_LABELS[k]() : k),
        kmh: Math.abs(car.st.v || 0) * 3.6,
        mode,
        hpPct: vh ? (vh.hp / Math.max(1, vh.maxHp)) * 100 : 100,
        fire: vh?.stage === DMG_STAGE.FIRE,
      };
    }
    const stam = car && isHumanPowered(car.st.kind) && dyn ? dyn.stamina : d.vitals.stamina;
    S.minimap?.living({
      hp: d.vitals.hp,
      stamina: stam,
      shield: now < (d.vitals.safeUntil || 0),
      stars: d.world.wanted.stars,
      veh: vehHud,
    });
}

function onNear(S, best) {
    const d = S.livingData;
    if (!d || S.air || best?.kind === "occupied") return best;
    if (d.ridingPeerId) {
      return { kind: "rideleave", key: "use", prompt: t("Leave the ride"), use: () => doRideJoin(S) };
    }
    if (S.live?.car) {
      const fast = Math.abs(S.live.car.st.v || 0) > 1.2;
      const isBoat = !!VEHICLE_SPECS[S.live.car.st.kind]?.watercraft;
      return {
        kind: "getoff",
        key: "use",
        prompt: fast ? t("Bail out of vehicle") : t(isBoat ? "Step ashore (stop first)" : "Get off vehicle"),
        use: () => doHijackOrBail(S),
      };
    }
    if (S.room && S.peers) {
      for (const p of S.peers.values()) {
        if (p.g?.visible && p.veh && Math.hypot(p.x - S.px, p.y - S.py) <= 4.0) {
          return { kind: "ridejoin", key: "use", prompt: t("Ride along with {name}", { name: p.name }), use: () => doRideJoin(S) };
        }
      }
      if (!S.tag && !S.tagAsk && S.player && S.netState === "on") {
        for (const p of S.peers.values()) {
          if (p.k && p.g?.visible && !p.veh && Math.hypot(p.x - S.px, p.y - S.py) <= 5.0) return best;
        }
      }
    }
    const cand = S.live?.nearAnyVehicle?.(S.px, S.py, 4.5);
    if (cand) {
      if (cand.item?.id === "mine") {
        return { kind: "vehicle", p: cand.item, key: "use", prompt: t("Get on the bicycle"), use: () => doHijackOrBail(S) };
      }
      const label = VEH_LABELS[cand.vehKind] ? VEH_LABELS[cand.vehKind]() : cand.vehKind;
      return {
        kind: "hijack",
        p: cand.item,
        key: "use",
        prompt: cand.kind === "traffic" ? t("Hijack {veh}", { veh: label }) : t("Get on {veh}", { veh: label }),
        use: () => doHijackOrBail(S),
      };
    }
    return best;
}

function onNetState(S) {
    const d = S.livingData;
    if (!d) return undefined;
    const car = S.live?.car;
    const vd = car?.st?.health?.stage ?? 0;
    return {
      hp: d.vitals.hp,
      act: d.vitals.state === "ko" ? 4 : d.vitals.state === "knockdown" ? 3 : d.punchActive || d.punchUntil > Date.now() ? 2 : car ? 1 : 0,
      veh: car?.st?.kind || null,
      vd: Math.min(3, vd),
      w: d.world.wanted.stars,
    };
}

function onHurt(S, m) {
    const d = S.livingData;
    if (!d || !S.world) return;
    if (m.to === S.myId) {
      const res = applyDamage(d.vitals, {
        dmg: m.dmg, knockback: Math.hypot(m.kx || 0, m.ky || 0),
        forceKnockdown: m.state === "knockdown" || m.state === "ko",
        fromBlast: !!m.blast, sootMs: m.soot ? 10000 : 0, hatOff: !!m.hatOff,
      }, Date.now());
      d.vitals.hp = m.hp;
      if (m.state === "ko") d.vitals.state = "ko";
      if ((m.kx || m.ky) && res.applied) {
        if (S.live?.car && (m.blast || m.ram)) S.live.eject(S.me);
        d.playerRagdoll = createRagdollBody({ x: S.px, y: S.py, z: 0.4, vx: m.kx || 0, vy: m.ky || 0, vz: m.blast ? 4.5 : 2.5 });
      }
      S.sound?.cue?.(m.blast ? "explode" : "kick");
    } else {
      const peer = S.peers?.get(m.to);
      if (peer) {
        const g = S.world.surface(peer.cx, peer.cy);
        if (m.hatOff) d.fx?.spawnFling("hat", peer.cx, g, -peer.cy, (m.kx || 1) * 0.4, 4.0, -(m.ky || 0) * 0.4);
        d.fx?.setStars(peer.id, peer.cx, g, -peer.cy, m.state === "knockdown" || m.state === "ko");
      }
    }
}

function onVeh(S, m) {
    const d = S.livingData;
    if (!d || !S.world || m.id === S.myId) return;
    const x = m.x - (S.cellOff?.[0] || 0), y = m.y - (S.cellOff?.[1] || 0);
    if (m.a === "burn") {
      d.remoteBurns.set(m.vid, { x, y, explodeAt: m.explodeAt });
      d.world.bus.emit({ type: STIMULI.FIRE_WARNING, x, y, actorId: m.id, severity: 0.9 }, Date.now());
    } else if (m.a === "explode") {
      d.remoteBurns.delete(m.vid);
      d.fx?.spawnExplosion(x, S.world.surface(x, y), -y);
      S.sound?.cue?.("explode");
      d.world.bus.emit({ type: STIMULI.EXPLOSION, x, y, actorId: m.id, severity: 1.0 }, Date.now());
    }
}

function onRide(S, m) {
    const d = S.livingData;
    if (!d) return;
    if (m.id === S.myId && m.a === "leave") d.ridingPeerId = null;
}

function onRevive(S, m) {
    const d = S.livingData;
    if (!d || m.id === S.myId) return;
    const peer = S.peers?.get(m.id);
    if (peer) d.fx?.setStars(peer.id, peer.cx, S.world.surface(peer.cx, peer.cy), -peer.cy, false);
}

function onExit(S) {
  const d = S.livingData;
  if (!d) return;
  d.blockHeld = false;
  d.mouseBlockHeld = false;
  d.handbrakeHeld = false;
  if (d.onUp) removeEventListener("keyup", d.onUp, true);
  if (d.onBlur) removeEventListener("blur", d.onBlur);
  d.fx?.dispose();
  S.live?.setNpcOverrides?.(null);
  S.livingData = null;
  S.livingPose = null;
}

register("feature", {
  id: "living",
  order: 80,
  entered: onEntered,
  key: onKey,
  mouseClick: onMouseClick,
  mouseBtn: onMouseBtn,
  driveInput: onDriveInput,
  drive: onDrive,
  livingMove: onLivingMove,
  frame: onFrame,
  near: onNear,
  netState: onNetState,
  hurt: onHurt,
  veh: onVeh,
  ride: onRide,
  revive: onRevive,
  exit: onExit,
});
