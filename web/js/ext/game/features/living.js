// Central living-world feature plugin: connects 40m NPC social bubble, borrowing parked vehicles,
// 10-vehicle physics & fire/explosion damage, comedic melee combat, "115" hospital revival, reminders of the traffic law,
// 3D FX (speech bubbles, dizzy stars, flung hats/sandals, blast fireballs), Web Audio cues, and Multiplayer sync.
import { t } from "../../../i18n.js";
import { register } from "../registry.js";
import { addKey, keyOf, keyName } from "../keys.js";
import { decodeLook, encodeLook, toLocal } from "../logic.js";
import { vnHour, freshWeather, rainLevel, now as clockNow } from "../../../core/clock.js";
import { VEHICLE_SPECS, isHumanPowered, resolveVehicleModel } from "../drive/specs.js";
import { DMG_STAGE, flamesOf, stepVehicleHealth } from "../drive/damage.js";
import { handling } from "../drive/blow.js";
import { BODY } from "../drive/crash.js";
import { isTwoWheeler } from "../jobs.js";
import { BOARD_V, boardPath, modelSteer } from "../drive/vehicle.js";
import { applyDamage, startMelee, createVitals, createRagdollBody, reviveAtHospital, throwBody, GETUP_MS } from "../social/combat.js";
import { createLivingFx3d } from "../social/fx3d.js";
import { createSocialWorld, syncBubble, triggerPlayerMelee, stepSocialWorld, stepThrown, registerEjectedDriver } from "../social/bubble.js";
import { nearestRoadPoint } from "../social/pursuit.js";
import { resolveCityHubs, createCityHubs3d } from "../social/hubs3d.js";
import { openFoodShopDialog, openRepairShopDialog, openTailorShopDialog } from "../economy.js";
import { recordSocialAction } from "../social/reputation.js";
import { evaluateNpcDecision } from "../social/brain.js";
import { STIMULI } from "../social/stimulus.js";
import { breach, holdsUp, playerBreaches, walkerBreaches } from "../social/reminders.js";
import { pickChatter } from "../social/chatter.js";
import { computeSeat2World } from "../seat2.js";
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
  ambulance: () => t("Ambulance"),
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
const UMBRELLA_COLORS = ["#2b6f9e", "#c84b31", "#3a8c5c", "#d49b2a", "#7b4e8d", "#334e68"];

function buildShelters(hubs, world) {
  const out = [];
  if (hubs?.hospital) out.push({ x: hubs.hospital.x, y: hubs.hospital.y, r: 3.2 });
  if (hubs?.station) out.push({ x: hubs.station.x, y: hubs.station.y, r: 3.0 });
  if (hubs?.phoShop) out.push({ x: hubs.phoShop.x, y: hubs.phoShop.y, r: 3.2 });
  if (hubs?.repairShop) out.push({ x: hubs.repairShop.x, y: hubs.repairShop.y, r: 3.2 });
  if (hubs?.tailorShop) out.push({ x: hubs.tailorShop.x, y: hubs.tailorShop.y, r: 3.0 });
  const kh = world?.kitHouses;
  if (kh?.length) {
    const stride = Math.max(1, Math.floor(kh.length / 36));
    for (let i = 0; i < kh.length && out.length < 40; i += stride) {
      const h = kh[i];
      if (!h || !Number.isFinite(h.ax) || !Number.isFinite(h.bx)) continue;
      const mx = (h.ax + h.bx) * 0.5, my = (h.ay + h.by) * 0.5;
      const nx = -(h.by - h.ay), ny = h.bx - h.ax, l = Math.hypot(nx, ny) || 1;
      const ax = mx + (nx / l) * 1.4, ay = my + (ny / l) * 1.4;
      if (!world.block?.hit?.(ax, ay, 0.5)) out.push({ x: ax, y: ay, r: 2.2 });
    }
  }
  return out;
}

function doEatPho(S, stallPos = null, isHub = false) {
  const d = S.livingData;
  if (!d || S.live?.car) return;
  const finishMeal = (res = null) => {
    const now = Date.now();
    d.eatLeftMs = isHub ? 2800 : 1200;
    d.eatUntil = now + d.eatLeftMs;
    d.eatStool = !!isHub;
    d.eatGesture = res?.item?.id === "ca_phe_sua" || res?.item?.id === "tra_da" ? "sip_tea" : "eat_meal";
    if (isHub && d.hubs?.phoShop?.stool) {
      const st = d.hubs.phoShop.stool;
      S.px = st.x; S.py = st.y;
      S.ph = S.face = st.yaw;
    }
    recordSocialAction(d.world.reputation, "eat_stall", now);
    S.sound?.cue?.("eat");
    const tx = stallPos?.x ?? d.hubs?.phoShop?.x ?? S.px;
    const ty = stallPos?.y ?? d.hubs?.phoShop?.y ?? S.py;
    const line = pickChatter("eat_stall", { region: d.region }, now);
    if (line && d.fx) d.fx.spawnChatter("pho_vendor", tx, S.world.surface(tx, ty) + 0.4, -ty, line, 2.8);
  };
  if (isHub) {
    openFoodShopDialog(S, { vitals: d.vitals, onBought: (res) => finishMeal(res) });
    return;
  }
  const now = Date.now();
  d.vitals.hp = Math.min(d.vitals.maxHp, d.vitals.hp + 45);
  d.vitals.stamina = Math.min(d.vitals.maxStamina, d.vitals.stamina + 60);
  finishMeal();
  S.toast(t("Hot phở & iced tea: energy restored!"));
}

function syncPlayerHat(S, d) {
  const c = S.me?.userData?.char, st = S.live?.car?.st, bike = !!st && isTwoWheeler(st.kind); // (on a motorbike everyone wears a helmet: Law 36/2024 Article 33.2)
  if (c?.setHat && bike !== !!c.helmetOver) { if (bike) { c.helmetOver = [c.hat]; c.setHat("hat_helmet"); } else { c.setHat(c.helmetOver[0]); c.helmetOver = null; } }
  c?.setHatVisible?.(bike || (!(c.follow ? c.worn : S.superhero) && !d?.vitals?.hatOff && !S.phys?.hatOff)); // (physics: it lies in the street until it comes back)
}

/** What the traffic law says to the player (data/law/traffic.json, in a driver's words). */
const RULES = {
  speed: () => t("You are over the speed limit here."), one_way: () => t("This is a one-way street: you are going against it."),
  keep_right: () => t("Keep to the right-hand side of the road."), pavement: () => t("Ride on the road, not on the footway."),
  expressway: () => t("Motorbikes, bicycles and people on foot may not use the expressway."), no_entry: () => t("A sign bars this street to your vehicle."),
  turn_ban: () => t("That turn is not allowed here."), signal: () => t("Red light: stop before the line."),
  prio_yield: () => t("A priority vehicle on an urgent task is behind you: keep right and stop to let it pass."),
  ped_yield: () => t("Give way to people on foot."), ped_side: () => t("Walk on the footway, and cross where there is a crossing."),
};
const ruleSays = (id) => RULES[id]?.() || "";
/** The player broke rule id: said now, or not (social/reminders.js). */
function brokeRule(S, id, now) { if (breach(S.livingData.world.reminders, id, now)) S.toast(ruleSays(id)); }

const wrapYaw = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function doClinicHeal(S) {
  const d = S.livingData;
  if (!d || S.live?.car) return;
  const now = Date.now();
  d.vitals.hp = d.vitals.maxHp;
  d.vitals.stamina = d.vitals.maxStamina;
  d.vitals.dizzyMs = 0;
  d.vitals.sootMs = 0;
  d.vitals.hatOff = false;
  d.vitals.hatOffMs = 0;
  d.vitals.sandalOff = false;
  syncPlayerHat(S, d);
  recordSocialAction(d.world.reputation, "clinic_heal", now);
  S.sound?.cue?.("eat");
  const h = d.hubs?.hospital;
  const line = pickChatter("clinic_heal", { region: d.region }, now);
  if (h && line && d.fx) d.fx.spawnChatter("clinic_nurse", h.x, S.world.surface(h.x, h.y) + 0.4, -h.y, line, 2.8);
  S.toast(t("Clinic 115: health restored!"));
}

function doRepairShop(S) {
  const d = S.livingData;
  if (!d) return;
  let target = S.live?.car || null;
  if (!target) {
    const near = S.live?.nearAnyVehicle?.(S.px, S.py, 7.0, S.ph);
    if (near?.kind === "parked") target = near.item;
  }
  openRepairShopDialog(S, {
    car: target,
    onRepaired: () => { S.sound?.cue?.("bike_bell"); },
    onRepainted: (res) => {
      if (S.live?.car === target) S.live.repaintCar?.(res.color);
      S.sound?.cue?.("ui");
    },
  });
}

function doTailorShop(S) {
  openTailorShopDialog(S, {
    onEquip: (item) => {
      if (!item || !S.save?.char) return;
      const lk = decodeLook(S.lookCode());
      if (item.kind === "outfit" && item.lookOutfit != null) lk.outfit = item.lookOutfit;
      if (item.kind === "hat" && item.lookHat != null) {
        lk.hat = item.lookHat;
        if (S.livingData?.vitals) {
          S.livingData.vitals.hatOff = false;
          S.livingData.vitals.hatOffMs = 0;
        }
      }
      const nextCode = encodeLook(lk);
      S.gs.dispatch({ t: "char", char: { ...S.save.char, look: nextCode } });
      S.setLook(nextCode);
      syncPlayerHat(S, S.livingData);
      S.room?.rehello?.();
      if (S.player) net.auth("profile", { name: S.save.char.name, home: S.save.char.home, look: nextCode });
      S.sound?.cue?.("ui");
    },
  });
}

function doHailXeOm(S, npc) {
  const d = S.livingData;
  if (!d || S.live?.car || !S.live?.parked || !canPlayerMountVehicle(d)) return;
  const now = Date.now();
  d.lastHailAt = now;
  const h = Math.PI / 2 - S.ph;
  const bx = S.px + Math.sin(S.ph) * 0.9, by = S.py + Math.cos(S.ph) * 0.9;
  const item = {
    id: `hail_${npc?.id || "xeom"}_${now}`,
    kind: "scooter",
    variant: "ridehail",
    x: bx,
    y: by,
    h,
    paint: "#2a8b55",
    rideable: true,
  };
  S.live.parked.push(item);
  if (S.live.getOn(item, S.me, { living: true })) {
    d.switchedVehicle = true;
    S.near = null;
    S.checkNear?.(0);
    recordSocialAction(d.world.reputation, "friendly_ride", now);
    S.sound?.cue?.("horn");
    const line = pickChatter("friendly_ride", npc?.profile || { region: d.region }, now);
    if (line && d.fx) d.fx.spawnChatter(npc?.id || "xe_om", bx, S.world.surface(bx, by), -by, line, 2.8);
    S.toast(t("Friendly xe ôm ride! Press {k} to hop off.", { k: keyName(keyOf("use")) }));
  }
}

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

const sirenHint = (S) => { if (S.live?.hasSiren?.()) S.toast(t("Press {key} for the siren.", { key: keyName(keyOf("horn")) })); };

function doHorn(S) {
  const d = S.livingData;
  if (!d || !S.world) return;
  if (S.live?.toggleSiren?.() != null) { d.lastOwnSirenAt = 0; return; } // (an ambulance or a police vehicle: this key is its siren)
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
  if (!d || !S.world || S.live?.car || S.air || S.superhero) return; // (the hero's own blows: features/superhero.js)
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

  let hitAny = res.hits.length > 0;
  if (res.hits.length) {
    const hardHit = res.hits.some((h) => h.knockdown || h.ko || h.hatOff || h.sandalOff);
    S.sound?.cue?.(hardHit ? "bonk" : res.move.step === 2 ? "kick" : "punch");
    S.hitStop?.(res.move.step >= 2 ? 55 : 38);
    S.shake?.(res.move.step >= 2 ? 0.20 : 0.10, res.move.step >= 2 ? 240 : 160);
    for (const h of res.hits) {
      const npc = d.world.npcs.get(h.id);
      if (npc) {
        const ng = S.world.surface(npc.x, npc.y);
        d.fx?.spawnHitSpark?.(npc.x, ng, -npc.y, res.move.step >= 2);
        if (h.hatOff) d.fx?.spawnFling("hat", npc.x, ng, -npc.y, Math.sin(S.ph) * 2.2, 4.4, -Math.cos(S.ph) * 2.2);
        if (h.sandalOff) d.fx?.spawnFling("sandal", npc.x, ng, -npc.y, Math.cos(S.ph) * 2.8, 3.6, Math.sin(S.ph) * 2.8);
      }
    }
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
        if (!hitAny) {
          S.sound?.cue?.(res.move.step === 2 ? "kick" : "punch");
          S.hitStop?.(40);
          S.shake?.(0.14, 180);
          hitAny = true;
        }
        break;
      }
    }
  }
  if (!hitAny) S.sound?.cue?.("whiff");
}

/** The player flies off at (vx, vy, vz) from z m up, lying along the flight. → {dir} (combat.js throwBody) */
function throwPlayer(S, vx, vy, vz, z) {
  const d = S.livingData, f = throwBody({ x: S.px, y: S.py, z, vx, vy, vz, h: Math.PI / 2 - S.ph });
  S.ph = S.face = Math.PI / 2 - f.h;
  d.playerRagdoll = f.body;
  d.settledRagdollRoll = 0;
  return f;
}

function doBailOut(S, bailOut, causeMsg) {
  const d = S.livingData;
  if (!d || !S.live?.car) return;
  cancelPendingSequences(S, d);
  const ej = S.live.eject(S.me);
  if (!ej) return;
  S.near = null;
  S.checkNear?.(0);
  if (ej.parkedEntry && ej.st?.health) {
    d.lingeringVehs.set(ej.parkedEntry.id, { st: ej.st, entry: ej.parkedEntry });
  }
  { const s = S.me?.userData?.char?.layer?.s; if (s) { s.fallW = 0.6; s.fallPitchDir = -1; } } // (off the seat he is on his way down already, never upright on it)
  if (bailOut?.lean) { const c = Math.cos(ej.st.h), s = Math.sin(ej.st.h), k = Math.sign(bailOut.lean) * 0.2; S.px = ej.st.x - s * k - c * 0.35; S.py = ej.st.y + c * k - s * 0.35; S.me?.position.set(S.px, S.world.surface(S.px, S.py), -S.py); } // (it goes from under him: he is a little behind, not beside it)
  const fly = throwPlayer(S, bailOut?.vx ?? Math.sin(S.ph) * 6, bailOut?.vy ?? Math.cos(S.ph) * 6, bailOut?.vz ?? 2.6, 0.75);
  fly.body.lean = bailOut?.lean || 0;
  const res = applyDamage(d.vitals, {
    dir: fly.dir,
    dmg: bailOut?.riderDamage ?? 14,
    knockback: bailOut?.lean ? 5 : 6.5, // (a slide leaves the sandals on)
    dizzyMs: 2200,
    forceKnockdown: true,
    fromFall: true,
    hatOff: bailOut?.hatOff !== false,
    sandalOff: !!bailOut?.sandalOff,
  }, Date.now());

  const g = S.world.surface(S.px, S.py);
  if (res.hatOff && !S.live.dropHat?.(S.me?.userData.char?.hat, S.px, S.py, 1.5, bailOut?.vx || 3, bailOut?.vy || 0, true)) d.fx?.spawnFling("hat", S.px, g, -S.py, (bailOut?.vx || 3) * 0.5, 4.5, -(bailOut?.vy || 0) * 0.5);
  if (res.sandalOff) d.fx?.spawnFling("sandal", S.px, g, -S.py, -(bailOut?.vy || 2) * 0.4, 3.8, (bailOut?.vx || 2) * 0.4);
  syncPlayerHat(S, d);

  if (bailOut?.helmetReduced) S.toast(t("Helmet absorbed 50% of the fall!"));
  else if (causeMsg) S.toast(causeMsg);
}

export function canPlayerMountVehicle(d) {
  if (!d || !d.vitals) return false;
  const st = d.vitals.state;
  if (st === "knockdown" || st === "ko" || st === "getup") return false;
  if (d.playerRagdoll?.active) return false;
  return true;
}

function cancelPendingSequences(S, d) {
  d.mountSeq = null;
  d.activeHijack = null;
}

export function doBorrowOrBail(S, explicitCand = null) {
  const d = S.livingData;
  if (!d || !S.world) return;
  if (!canPlayerMountVehicle(d)) return;
  if (d.mountSeq) return;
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

  const cand = explicitCand || S.live.nearAnyVehicle(S.px, S.py, 4.5, S.ph);
  if (!cand) return;

  if (cand.kind === "parked") {
    if (cand.item.health?.exploded || cand.item.health?.stage === DMG_STAGE.WRECK) {
      S.toast(t("This vehicle is wrecked!"));
      return;
    }
    if (handling(cand.item.health, cand.item.kind).stuck) { S.toast(t("Too bent to drive: it can only be pushed. {k} brings your bicycle.", { k: keyName(keyOf("bike")) })); return; }
    const isBike = ["bicycle", "scooter", "underbone", "xichlo", "bagac"].includes(cand.vehKind);
    const isBoat = !!VEHICLE_SPECS[cand.vehKind]?.watercraft;
    if (isBoat) {
      if (S.live.getOn(cand.item, S.me, { living: true })) {
        d.switchedVehicle = true;
        S.near = null;
        S.checkNear(0);
      }
      return;
    }
    const vh = cand.item?.h ?? 0;
    const sideDist = isBike ? 0.58 : 0.95;
    const path = boardPath(S.px, S.py, cand.x - Math.sin(vh) * sideDist, cand.y + Math.cos(vh) * sideDist, { ...cand.item, kind: cand.vehKind });
    const appMs = Math.max(210, (path.len / BOARD_V) * 1000); // (no quicker than a run)
    d.mountSeq = {
      path,
      appMs,
      item: cand.item,
      vehKind: cand.vehKind,
      isBike,
      x0: S.px,
      y0: S.py,
      sx: cand.x - Math.sin(vh) * sideDist,
      sy: cand.y + Math.cos(vh) * sideDist,
      x: cand.x,
      y: cand.y,
      targetYaw: Math.PI / 2 - vh,
      startedAt: now,
      durMs: appMs + (isBike ? 350 : 500),
    };
    return;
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
  if (!canPlayerMountVehicle(d)) return;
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
    const hubs = resolveCityHubs(S);
    const hospitalPos = hubs.hospital;
    const stationPos = hubs.station;
    const world = createSocialWorld({ region, hospitalPos, stationPos, graph: S.live?.graph || null });
    try { world.reminders.on = localStorage.getItem("vnciv-game-law") !== "off"; } catch { /* private mode: on */ }
    world.stalls = findStalls(S.world);
    if (hubs.phoShop) world.stalls.unshift({ id: "hub_pho", kind: "pho", x: hubs.phoShop.x, y: hubs.phoShop.y });

    const look = decodeLook(S.lookCode());
    const vitals = createVitals({ maxHp: 100, maxStamina: 100, helmet: look.hat === 2 });
    const fx = S.world?.scene ? createLivingFx3d(S.world.scene) : null;
    const hubs3d = S.world?.scene ? createCityHubs3d(S.world.scene, S.world, hubs, () => (S.below && S.opts.under?.at ? toLocal(S.C, ...S.opts.under.at) : [S.px, S.py])) : null;

    S.livingData = {
      region,
      hubs,
      hubs3d,
      shelters: buildShelters(hubs, S.world),
      world,
      vitals,
      fx,
      blockHeld: false,
      mouseBlockHeld: false,
      handbrakeHeld: false,
      pedalTapPulse: false,
      lastPedalUpAt: 0,
      eatUntil: 0,
      eatLeftMs: 0,
      eatStool: false,
      eatGesture: "eat_meal",
      pursuitVehs: [],
      pursuitSiren: world.pursuit.siren,
      emsSiren: world.ems?.siren || null,
      punchUntil: 0,
      punchDuration: 380,
      punchElapsed: 0,
      punchActive: false,
      punchStep: 0,
      playerRagdoll: null,
      settledRagdollRoll: 0,
      mountSeq: null,
      activeHijack: null,
      ridingPeerId: null,
      activeCarId: null,
      switchedVehicle: false,
      burnSent: new Set(),
      explodeSent: new Set(),
      remoteBurns: new Map(),
      lingeringVehs: new Map(),
      npcOverrides: new Map(),
      activeDynIds: new Set(),
      umbrellaIds: new Set(),
      lastGear: 1,
      lastFireAt: 0,
      lastWheelAt: 0,
      lastFoodToastAt: -Infinity,
      lastClinicToastAt: -Infinity,
      lastHailAt: -Infinity,
      lastChatterAt: new Map(),
    };
    S.live?.setNpcOverrides?.(S.livingData.npcOverrides);
    S.live?.setExtraObstacles?.(() => {
      const ld = S.livingData;
      if (!ld) return [];
      const out = [];
      for (const npc of ld.world.npcs.values()) {
        if (npc.vitals.state !== "ok" || (npc.intent?.urgent && npc.intent.action !== "flee")) {
          out.push({ x: npc.x, y: npc.y, v: 0, r: 0.75, ...(npc.vitals.state === "ko" && { pass: true }) }); // (one lying there is gone round)
        }
      }
      return out;
    });
    attachListeners(S);
    syncPlayerHat(S, S.livingData);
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
  if (!d || btn !== 2 || S.superhero) return;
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

/** Someone the player's vehicle knocked off theirs (or over, on foot), or the driver of a car it ran into: a person of
 *  the street from now on, thrown the way the blow went, or getting out on the left. */
function onKnocked(S, ev, now) {
  const d = S.livingData, v = Math.hypot(ev.vx, ev.vy), side = VEHICLE_SPECS[ev.kind]?.r ? 1.5 : 0, me = S.myId || "me";
  const at = ev.isBike ? ev : { x: ev.x - Math.sin(ev.h) * side, y: ev.y + Math.cos(ev.h) * side };
  const bare = ev.isBike && ev.speed > 6 && S.live.dropHat?.(ev.hat, ev.x, ev.y, ev.person ? 1.6 : 1.4, ev.vx, ev.vy, false, ev.hatCol); // (hard enough to lose it)
  const who = registerEjectedDriver(d.world, {
    id: `drv_${ev.agentId}`, x: at.x, y: at.y, yaw: ev.h + Math.PI / 2, char: ev.char, paints: ev.paints, hat: bare ? null : ev.hat, now,
    reaction: ev.isBike ? "call_police" : "gawk_crowd",
    thrown: ev.isBike ? { vx: ev.vx, vy: ev.vy, vz: ev.vz ?? Math.min(2.8, 0.6 + v * 0.2), z: ev.person ? 0.3 : 0.7, dmg: Math.min(70, Math.round(ev.speed * 3.5)) } : {},
  });
  if (who) { who.hatCol = ev.hatCol; who.mask = ev.mask; } // (all they wore)
  if (who && !ev.person) who.rides = ev.id; // (they go back to it once it stands whole again: ridesOn)
  d.world.bus.emit({ type: STIMULI.VEHICLE_IMPACT, x: ev.x, y: ev.y, actorId: me, targetId: `drv_${ev.agentId}`, severity: 0.9 }, now);
  if (ev.isBike && !S.superhero) {
    brokeRule(S, "ped_yield", now);
    recordSocialAction(d.world.reputation, "assault", now);
  }
  S.sound?.cue?.("kick");
}

/** Whoever was knocked off a vehicle of the traffic walks back to it once it stands whole again, gets on and drives on. */
function ridesOn(S, world) {
  for (const n of world.npcs.values()) if (n.rides) {
    const at = S.live.rideOn?.(n.rides, !!n.homing && !n.homing.wait && n.vitals.state === "ok" && Math.hypot(n.homing.x - n.x, n.homing.y - n.y) < 0.9);
    if (at === true) world.npcs.delete(n.id); else { n.homing = at || null; if (at === false) n.rides = null; }
  }
  // what goes back to its place asks whoever stands in its way to step aside, off the line it comes along (physics/returns.js; the strollers: physics/street.js people)
  const A = S.phys ? [...S.phys.returns.asked.values()].filter((a) => a.till > S.phys.now) : [];
  for (const n of A.length ? world.npcs.values() : []) for (const a of A) {
    if (n.vitals.state !== "ok" || n.inVehicleId || Math.hypot(n.x - a.x, n.y - a.y) > a.r + 0.8) continue;
    const L = Math.hypot(a.x - a.fx, a.y - a.fy) || 1, ux = -(a.y - a.fy) / L, uy = (a.x - a.fx) / L, side = (n.x - a.x) * ux + (n.y - a.y) * uy >= 0 ? 1 : -1;
    n.aside = S.phys.now + 1.5; n.homing = { x: a.x + ux * side * (a.r + 1.4), y: a.y + uy * side * (a.r + 1.4), wait: true }; break;
  }
  for (const n of world.npcs.values()) if (n.aside && S.phys && n.aside > S.phys.now) n.homing ||= { x: n.x, y: n.y, wait: true }; else if (n.aside) { n.aside = 0; if (!n.rides) n.homing = null; }
}

/** The smoke and the flames of a hurt vehicle, from its engine (a car's is ahead, a two-wheeler's under the seat). */
function smoke(S, id, st, dt) {
  const f = VEHICLE_SPECS[st.kind]?.openCabin ? 0 : (BODY[st.kind]?.[0] || 4) * 0.36;
  S.livingData.fx?.updateVehicleFx(id, st.x + Math.cos(st.h) * f, vehSurfaceY(S, st), -(st.y + Math.sin(st.h) * f), st.health.stage, dt, flamesOf(st.health));
}

const TANK = { J: 3e5, r: 9, by: "blast" }; // (a litre or two of petrol vapour: ours, to be tuned)
/** What a blow of the hero's (or a tank's) did beyond the things themselves: who fell off, whose vehicle smokes now (physics/blow.js). */
function onBlown(S, evs) {
  const d = S.livingData; if (!d) return;
  for (const ev of evs) if (ev.type === "knocked") onKnocked(S, ev, Date.now()); else if (ev.type === "smoking") d.lingeringVehs.set(ev.entry.id, { st: ev.entry, entry: ev.entry });
}

function onDrive(S, driveEv, dt = 1 / 60) {
    const d = S.livingData, car = S.live?.car;
    if (!d || !car || !Array.isArray(driveEv)) return;
    const now = Date.now(), st = car.st, vh = st.health;

    for (const ev of driveEv) if (ev.type === "knocked") onKnocked(S, ev, now); else if (ev.type === "smoking") d.lingeringVehs.set(ev.entry.id, { st: ev.entry, entry: ev.entry });
    if (!VEHICLE_SPECS[st.kind]?.watercraft) for (const id of playerBreaches(st, (d.lawMem ||= {}), { g: S.live.graph, t: now / 1000, hour: vnHour(clockNow()), dt, posts: S.live.posts?.() })) brokeRule(S, id, now);
    if (holdsUp(st, S.live.nearAgents, d.lawMem ||= {}, dt)) brokeRule(S, "prio_yield", now);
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
          S.hitStop?.(48);
          S.shake?.(0.28, 300);
          doBailOut(S, ev.bailOut, ev.msg || t("You got bumped off the bike!"));
          return;
        } else if (ev.vehDmg > 12) {
          S.sound?.cue?.("crash");
          S.shake?.(Math.min(0.28, 0.08 + ev.vehDmg * 0.008), 240);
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
      } else if (ev.type === "ems_dispatched" || ev.type === "ems_revived") {
        S.sound?.cue?.("ambulance");
      } else if (ev.type === "explode") {
        d.fx?.spawnExplosion(st.x, vehSurfaceY(S, st), -st.y);
        S.sound?.cue?.("explode");
        S.phys?.blow?.({ ...TANK, p: [st.x, st.y, vehSurfaceY(S, st) + 0.5], but: car.id });
        S.hitStop?.(55);
        S.shake?.(0.42, 480);
        if (S.room && !d.explodeSent.has(car.id)) {
          d.explodeSent.add(car.id);
          S.room.send(net.netVehExplode(car.id));
        }
        doBailOut(S, { vx: -Math.sin(st.h) * 5, vy: Math.cos(st.h) * 5, vz: 4.5, riderDamage: 55, hatOff: true, sandalOff: true }, null);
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
    syncPlayerHat(S, d);
    const now = Date.now();
    if (!canPlayerMountVehicle(d)) cancelPendingSequences(S, d);
    if (d.playerRagdoll?.active && Math.hypot(d.playerRagdoll.x - S.px, d.playerRagdoll.y - S.py) > 3) d.playerRagdoll = null; // (set down elsewhere meanwhile, by the map: they do not go back to where they lay)
    if (d.playerRagdoll?.active) {
      const b = d.playerRagdoll;
      const alive = stepThrown(d.world, b, S.myId || "me", dt, S.live?.bodySolid || S.world?.block?.hit || null, now);
      d.settledRagdollRoll = b.roll;
      const rx = b.x, ry = b.y, rz = b.z || 0;
      if (!alive) d.playerRagdoll = null;
      return { x: rx, y: ry, z: rz, yaw: S.ph, speed: 0 };
    }
    if (d.vitals.state === "knockdown" || d.vitals.state === "ko" || d.vitals.state === "getup") {
      return { x: S.px, y: S.py, z: 0, yaw: S.ph, speed: 0 };
    }
    if (d.mountSeq) {
      const m = d.mountSeq, el = now - m.startedAt;
      if (el < m.durMs) {
        const sx = m.sx ?? m.x, sy = m.sy ?? m.y;
        const sideYaw = Math.hypot(m.x - sx, m.y - sy) > 1e-4 ? Math.atan2(m.x - sx, m.y - sy) : Math.atan2(m.x - m.x0, m.y - m.y0);
        const targetYaw = m.targetYaw ?? (m.item?.h != null ? Math.PI / 2 - m.item.h : sideYaw);
        if (el < m.appMs) {
          d.activeHijack = null;
          const [px, py, dx, dy] = m.path.at(el / m.appMs);
          return { x: px, y: py, yaw: m.path.len > 0.1 ? Math.atan2(dx, dy) : sideYaw, speed: m.path.len / (m.appMs / 1000) };
        }
        const p = (el - m.appMs) / (m.durMs - m.appMs);
        d.activeHijack = { phase: m.isBike ? "mount_bike" : "enter_car", t: p };
        const slideT = m.isBike ? Math.max(0, (p - 0.18) / 0.82) : Math.max(0, (p - 0.42) / 0.58);
        const slideSm = slideT * slideT * (3 - 2 * slideT);
        const px = sx + (m.x - sx) * slideSm;
        const py = sy + (m.y - sy) * slideSm;
        const yaw = sideYaw + wrapYaw(targetYaw - sideYaw) * slideSm;
        return { x: px, y: py, yaw, speed: 0 };
      }
      S.live.getOn(m.item, S.me, { living: true, mountFade: m.isBike ? 0.14 : 0.16 });
      sirenHint(S);
      if (S.live.car) {
        S.px = S.live.car.st.x; S.py = S.live.car.st.y;
        S.ph = S.face = Math.PI / 2 - S.live.car.st.h;
      }
      d.switchedVehicle = true;
      S.near = null;
      S.checkNear?.(0);
      d.mountSeq = null;
      d.activeHijack = null;
      return undefined;
    }
    if (d.ridingPeerId) {
      const peer = S.peers?.get(d.ridingPeerId);
      if (!peer || !peer.g?.visible || !peer.veh) {
        d.ridingPeerId = null;
        S.room?.send?.(net.netRideLeave());
        return undefined;
      }
      const dx = Number.isFinite(peer.cx) ? peer.cx : (peer.x || 0);
      const dy = Number.isFinite(peer.cy) ? peer.cy : (peer.y || 0);
      const s2 = computeSeat2World({ x: dx, y: dy, z: Number.isFinite(peer.cz) ? peer.cz : 0, r: peer.r || 0 }, peer.veh);
      const pg = S.world?.surface?.(dx, dy) ?? 0;
      const pg2 = S.world?.surface?.(s2.x, s2.y) ?? pg;
      return { x: s2.x, y: s2.y, z: pg - pg2 + s2.z, yaw: s2.yaw, speed: 0, clip: s2.clip };
    }
    return undefined;
}

function onFrame(S, dt) {
    const d = S.livingData;
    if (!d || !S.world) return;
    const now = Date.now();
    d.vitals.blockActive = (d.blockHeld || d.mouseBlockHeld) && !S.live?.car && d.vitals.state !== "knockdown" && d.vitals.state !== "ko";
    d.vitals.helmet = S.me?.userData?.char?.hat === "hat_helmet";

    // 1. Gather walkers + nearby vehicles into 40m living bubble
    const list = S.live?.crowd ? S.world.walkers((now / 1000) % 86400) : [];
    const railNpcs = [];
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      if (!w || w.x > 9e4) continue;
      railNpcs.push({ id: `npc_${w.i}`, slotIdx: w.i, seed: w.i, x: w.x, y: w.y, yaw: w.h + Math.PI / 2 });
    }
    const near = (l) => (l || []).filter((q) => Math.abs(q.x - S.px) < 60 && Math.abs(q.y - S.py) < 60); // (all of them: the first 40 of the list missed most of the traffic round the player)
    const railVehs = [
      ...near(S.live?.parked).map((p) => ({ id: p.id, kind: p.kind, x: p.x, y: p.y, h: p.h, controller: "empty", v: p.loose ? p.v : 0, mh: p.loose ? p.mh : null, moved: true, health: p.health })),
      ...near(S.live?.nearAgents).filter((a) => S.live.onLevel?.(a) ?? true).map((a) => ({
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
      if (st && lv.entry) { st.x = lv.entry.x; st.y = lv.entry.y; } // (it may still be sliding)
      if (!st?.health || lv.entry && !S.live?.parked.includes(lv.entry)) { d.lingeringVehs.delete(id); continue; } // (somebody rides it again, or it is as it was)
      smoke(S, id, st, dt);
      if (st.health.stage === DMG_STAGE.FIRE) {
        if (now - (lv.warned || 0) > 700) { lv.warned = now; d.world.bus.emit({ type: STIMULI.FIRE_WARNING, x: st.x, y: st.y, actorId: S.myId || "me", severity: 0.9 }, now); } // (who stands there leaves at the first smoke)
        if (stepVehicleHealth(st.health, dt, now).some((e) => e.type === "explode")) {
          d.fx?.spawnExplosion(st.x, vehSurfaceY(S, st), -st.y);
          S.phys?.blow?.({ ...TANK, p: [st.x, st.y, vehSurfaceY(S, st) + 0.5], but: id });
          S.sound?.cue?.("explode");
          const att = Math.max(0, 1 - Math.hypot(st.x - S.px, st.y - S.py) / 35);
          if (att > 0.05) S.shake?.(0.42 * att, 480);
          if (att > 0.45) S.hitStop?.(50);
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
    }

    // 3. Step social bubble + handle revival / busted / healing / chatter events + clinic proximity heal
    if (!d.world.roadGraph && S.live?.graph) d.world.roadGraph = S.live.graph;
    const fw = freshWeather(S.clock?.weather);
    const rain = S.world.weather?.()?.rain ?? (fw ? rainLevel(fw.mm) : 0);
    const speed = car ? Math.abs(car.st.v || 0) : Math.hypot(S.vel?.[0] || 0, S.vel?.[1] || 0);
    if (d.eatLeftMs > 0 || d.eatStool || d.eatUntil > 0) {
      if (car || speed > 0.35) {
        d.eatLeftMs = 0;
        d.eatUntil = 0;
        d.eatStool = false;
      } else if (d.eatLeftMs > 0) {
        d.eatLeftMs = Math.max(0, d.eatLeftMs - dt * 1000);
        if (d.eatLeftMs <= 0) {
          d.eatUntil = 0;
          d.eatStool = false;
        }
      } else if (now >= d.eatUntil) {
        d.eatUntil = 0;
        d.eatStool = false;
      }
    }
    const playerAttacking = !!(d.punchActive || d.punchUntil > now);
    const roadNear = d.world.roadGraph ? (x, y, maxD) => nearestRoadPoint(d.world.roadGraph, x, y, maxD) : null;
    ridesOn(S, d.world);
    const simEv = stepSocialWorld(d.world, {
      id: S.myId || "me", x: S.px, y: S.py, yaw: S.ph, speed, vitals: d.vitals,
      ragdollActive: !!(d.playerRagdoll?.active),
      vehicleId: car?.id || null,
      vehicleKind: car?.st?.kind || null,
      vehicleEnclosed: !!(car && (car.st.kind === "sedan" || car.st.kind === "suv" || car.st.kind === "ambulance" || car.st.kind === "bus")),
      vehicleYaw: car?.st?.h ?? S.ph,
    }, dt, now, { hour: vnHour(clockNow()), weather: { rain }, shelters: d.shelters, switchedVehicle: d.switchedVehicle, playerAttacking, hit: S.world?.block?.hit, body: S.live?.bodySolid, solid: S.world?.solid, roadNear, road: (x, y) => (S.world?.space?.clear(x, y) ?? 1) < -0.1 });
    d.switchedVehicle = false;
    if (!car && !S.air && !S.swim && !S.superhero) for (const id of walkerBreaches(S.px, S.py, (d.lawMem ||= {}), { g: S.live?.graph, dt })) brokeRule(S, id, now);
    if (!canPlayerMountVehicle(d)) {
      cancelPendingSequences(S, d);
      if (S.near && ["borrow", "vehicle", "ridejoin", "hail_ride", "eat_pho", "repair_shop", "tailor_shop", "cyclo_stand", "clinic_heal"].includes(S.near.kind)) {
        S.near = null;
      }
    }
    d.pursuitVehs = d.world.pursuit?.units?.size ? [...d.world.pursuit.units.values()] : [];
    d.pursuitSiren = d.world.pursuit?.siren || d.pursuitSiren;
    d.emsSiren = d.world.ems?.siren || d.emsSiren;

    if (d.vitals.state === "ok" && !car && d.hubs?.hospital) {
      const dHosp = Math.hypot(d.hubs.hospital.x - S.px, d.hubs.hospital.y - S.py);
      if (dHosp <= 4.0 && (d.vitals.hp < d.vitals.maxHp || d.vitals.stamina < d.vitals.maxStamina)) {
        d.vitals.hp = Math.min(d.vitals.maxHp, d.vitals.hp + 28 * dt);
        d.vitals.stamina = Math.min(d.vitals.maxStamina, d.vitals.stamina + 30 * dt);
        if (now - d.lastClinicToastAt > 6000) {
          d.lastClinicToastAt = now;
          S.toast(t("Clinic 115: health restored!"));
        }
      }
    }

    for (const ev of simEv) {
      if (ev.type === "chatter" && S.C?.measured?.inside(ev.x, ev.y, 3)) continue; // (no text floats over a measured street, as the places' labels: mode.js checkNear)
      if (ev.type === "chatter") {
        const lastT = d.lastChatterAt.get(ev.npcId) || 0;
        if (now - lastT > 4000) {
          d.lastChatterAt.set(ev.npcId, now);
          d.fx?.spawnChatter(ev.npcId, ev.x, S.world.surface(ev.x, ev.y), -ev.y, ev.text);
        }
      } else if (ev.type === "ped_struck") {
        const wore = d.world.npcs.get(ev.npcId)?.hat; // (null: bareheaded, or it fell already; undefined: the crowd knows)
        if (ev.hatOff && wore !== null && !S.live?.dropHat?.(wore, ev.x, ev.y, 1.5, ev.vx || 1, ev.vy || 0)) d.fx?.spawnFling("hat", ev.x, S.world.surface(ev.x, ev.y), -ev.y, (ev.vx || 1) * 0.6, 4.4, -(ev.vy || 0) * 0.6);
        if (ev.sandalOff) d.fx?.spawnFling("sandal", ev.x, S.world.surface(ev.x, ev.y), -ev.y, (ev.vx || 1) * 0.4, 3.8, -(ev.vy || 0) * 0.4);
        if (ev.byPlayer) S.live?.hitPerson?.();
        if (ev.speed >= 4.5) S.sound?.cue?.("kick");
      } else if (ev.type === "player_hurt") {
        cancelPendingSequences(S, d);
        if (S.live?.car) S.live.eject(S.me);
        if ((ev.kx || ev.ky || ev.kz) && ev.applied) {
          d.vitals.hitDir = throwPlayer(S, ev.kx || 0, ev.ky || 0, ev.kz || 2.5, 0.3).dir;
        }
        const pg0 = S.world.surface(S.px, S.py);
        if (ev.hatOff) d.fx?.spawnFling("hat", S.px, pg0, -S.py, (ev.kx || 2) * 0.4, 4.2, -(ev.ky || 0) * 0.4);
        if (ev.sandalOff) d.fx?.spawnFling("sandal", S.px, pg0, -S.py, -(ev.ky || 2) * 0.4, 3.5, (ev.kx || 2) * 0.4);
        syncPlayerHat(S, d);
        S.hitStop?.(48);
        S.shake?.(0.24, 280);
        S.sound?.cue?.("bonk");
        if ((d.vitals.dizzyMs || 0) > 0) S.sound?.cue?.("dizzy");
      } else if (ev.type === "npc_attack_start") {
        S.sound?.cue?.((ev.step | 0) >= 2 ? "kick" : "punch");
      } else if (ev.type === "npc_strike_player") {
        if (ev.applied && ev.finalDmg > 0) {
          d.fx?.spawnHitSpark?.(S.px, S.world.surface(S.px, S.py), -S.py, (ev.step | 0) >= 2);
          S.shake?.(d.vitals.blockActive ? 0.07 : 0.16, d.vitals.blockActive ? 110 : 200);
          if (!d.vitals.blockActive && (ev.step | 0) >= 2) S.hitStop?.(40);
        }
        S.sound?.cue?.(d.vitals.blockActive ? "block" : "punch");
      } else if (ev.type === "npc_pull_car_start") {
        S.sound?.cue?.("door");
        S.toast(t("Someone is trying to pull you out!"));
      } else if (ev.type === "player_yanked_from_car") {
        cancelPendingSequences(S, d);
        if (S.live?.car) {
          const out = S.live.eject(S.me);
          const vehH = out?.st?.h ?? S.ph;
          const lx = -Math.sin(vehH), ly = Math.cos(vehH);
          const dx = (out?.st?.x ?? S.px) + lx * 1.45, dy = (out?.st?.y ?? S.py) + ly * 1.45;
          if (!S.world.block.hit?.(dx, dy, 0.35)) { S.px = dx; S.py = dy; }
          else if (out) { S.px = out.x; S.py = out.y; }
          S.ph = S.face = Math.atan2(ev.y - S.py, ev.x - S.px) + Math.PI / 2;
        }
        applyDamage(d.vitals, { dmg: 6, knockback: 2.2, dir: "side" }, now);
        S.shake?.(0.16, 220);
        S.sound?.cue?.("bonk");
        S.toast(t("Dragged out of the car!"));
      } else if (ev.type === "breach") {
        S.toast(ruleSays(ev.rule));
      } else if (ev.type === "pursuit_spawn") {
        S.toast(t("The traffic police are on their way: please stop at the kerb."));
      } else if (ev.type === "reminded" || ev.type === "left") {
        if (ev.type === "reminded") {
          const off = [...d.world.npcs.values()].find((n) => n.dispatchedOfficer), line = off && pickChatter("police_remind", { region: d.region }, now);
          if (line) d.fx?.spawnChatter(off.id, off.x, S.world.surface(off.x, off.y), -off.y, line, 3);
          S.toast(t("The traffic police reminded you. Drive safely!"));
        }
      } else if (ev.type === "revive") {
        cancelPendingSequences(S, d);
        if (S.live?.car) S.live.eject(S.me);
        d.pursuitVehs = [];
        const hyaw = d.hubs?.hospital?.yaw ?? 0;
        S.px = ev.x + Math.sin(hyaw) * 1.5;
        S.py = ev.y - Math.cos(hyaw) * 1.5;
        S.ph = S.face = Math.PI - hyaw; // (to the street: a model turned by yaw faces (sin yaw, -cos yaw), a player (sin, cos))
        S.yaw = S.ph + Math.PI * 0.86;
        S.pitch = 0.04;
        S.orbitT = performance.now() / 1000;
        d.playerRagdoll = null;
        S.near = null;
        S.checkNear?.(0);
        S.minimap?.banner(ev.banner, "med", 3200);
        S.sound?.cue?.("ambulance");
        syncPlayerHat(S, d);
        if (S.room) S.room.send(net.netRevive(S.px + (S.cellOff?.[0] || 0), S.py + (S.cellOff?.[1] || 0)));
      } else if (ev.type === "food_heal") {
        S.sound?.cue?.("eat");
        if (now - d.lastFoodToastAt > 6000) {
          d.lastFoodToastAt = now;
          S.toast(t("Street snack: HP restored!"));
        }
      } else if (ev.type === "ems_dispatched" || ev.type === "ems_revived") {
        S.sound?.cue?.("ambulance");
      } else if (ev.type === "explode") {
        d.fx?.spawnExplosion(ev.x, S.world.surface(ev.x, ev.y), -ev.y);
        S.sound?.cue?.("explode");
        const att = Math.max(0, 1 - Math.hypot(ev.x - S.px, ev.y - S.py) / 35);
        if (att > 0.05) S.shake?.(0.42 * att, 480);
        if (att > 0.45) S.hitStop?.(50);
      }
    }

    // the player's own siren (doHorn): the driven ambulance's or police vehicle's; who hears it looks up as at a horn
    if (car?.siren && now - (d.lastOwnSirenAt || 0) > (car.variant === "ambulance" ? 1250 : 1300)) {
      d.lastOwnSirenAt = now;
      S.sound?.cue?.(car.variant === "ambulance" ? "ambulance" : "siren");
      d.world.bus.emit({ type: STIMULI.HORN, x: S.px, y: S.py, actorId: S.myId || "me", severity: 0.5 }, now);
    }

    // 5. Sync promoted & dynamic NPCs to Crowd (true actualSpeed, full skeletal combat/hit/getup overlays, police uniforms + baton)
    d.npcOverrides.clear();
    const seenDyn = new Set();
    const seenUmb = new Set();
    for (const npc of d.world.npcs.values()) {
      const surfY = S.world.surface(npc.x, npc.y);
      const isDown = npc.vitals.state === "knockdown" || npc.vitals.state === "ko";
      const isGetup = npc.vitals.state === "getup";
      const getupT = isGetup ? Math.max(0.01, Math.min(0.99, 1 - (npc.vitals.stateMs || 0) / GETUP_MS)) : 0;
      const hitDt = now - (npc.vitals.lastHitAt || -Infinity);
      const hitT = !isDown && !isGetup && hitDt >= 0 && hitDt < 450 ? hitDt / 450 : 0;
      const punchT = npc.attack ? Math.max(0.01, Math.min(0.99, (now - npc.attack.startedAt) / Math.max(1, npc.attack.durationMs))) : 0;
      const punchStep = npc.attack?.step ?? 0;
      const spd = npc.actualSpeed ?? 0;
      const act = npc.intent?.action;
      let npcAction = null;
      if (act === "flee" || act === "dodge_horn") npcAction = "flee";
      else if (act === "call_police" && spd < 0.2) npcAction = "call_police";
      else if (act === "gawk_crowd" && spd < 0.2) npcAction = "gawk_crowd";
      else if (act === "morning_exercise" && spd < 0.25) npcAction = "morning_exercise";
      else if (npc.dispatchedOfficer && !punchT && !isDown) npcAction = spd < 0.8 ? "police_halt" : null;
      else if (npc.npcAction) npcAction = npc.npcAction;

      const wantUmb = !!(npc.intent?.umbrella && rain >= 0.2 && !isDown && !npc.profile?.isOfficer);
      const lookPeer = (act === "chat_peer" || act === "gawk_crowd") ? npc.intent?.targetPos : (Math.hypot(S.px - npc.x, S.py - npc.y) < 6 && !isDown ? { x: S.px, y: S.py } : null);
      const lookTarget = lookPeer ? { x: lookPeer.x, y: S.world.surface(lookPeer.x, lookPeer.y) + 1.45, z: -lookPeer.y } : null;
      const living = {
        punchT,
        punchStep,
        hitT,
        hitDir: npc.vitals.hitDir || "front",
        knockdown: npc.vitals.state === "knockdown",
        ko: npc.vitals.state === "ko",
        getupT,
        ragdollRoll: d.world.ragdolls.get(npc.id)?.roll ?? npc.ragdollRoll ?? 0,
        dizzy: (npc.vitals.dizzyMs || 0) > 0, limp: npc.vitals.limpMs > 0,
        id: npc.id,
        hatOff: !!npc.vitals.hatOff,
        umbrella: wantUmb,
        lookTarget,
        npcAction,
        stoolGesture: npc.stoolGesture || null,
        chatPhase: npc.chatPhase || 0,
        speed: spd,
      };
      const clip = (isDown || isGetup) ? "idle" : (act === "chat_peer" && spd < 0.15) ? "talk" : null;
      const baton = !!(npc.dispatchedOfficer);
      const ragZ = d.world.ragdolls.get(npc.id)?.z || 0;

      if (npc.dynamic) {
        seenDyn.add(npc.id);
        d.activeDynIds.add(npc.id);
        S.live?.upsertDynamicNpc?.(npc.id, {
          char: npc.char || "man",
          paints: npc.paints,
          hat: npc.hat, hatCol: npc.hatCol, mask: npc.mask,
          x: npc.x,
          y: npc.y,
          z: ragZ,
          yaw: npc.yaw,
          speed: spd,
          clip,
          baton,
          living,
        });
      } else {
        const activeOverride = npc.vitals.state !== "ok" || !!npc.homing || npc.vitals.limpMs > 0 || !!npc.vitals.hatOff || (act && act !== "routine") || !!npc.npcAction || npc.attack || hitT > 0 || getupT > 0 || wantUmb;
        if (activeOverride) {
          d.npcOverrides.set(npc.id, {
            x: npc.x, y: npc.y, z: ragZ, yaw: npc.yaw, speed: spd, clip, priority: true, baton, living,
          });
        }
      }
      if (wantUmb) {
        const uCol = UMBRELLA_COLORS[Math.abs(npc.seed | 0) % UMBRELLA_COLORS.length];
        d.fx?.setUmbrella(npc.id, npc.x, surfY, -npc.y, npc.yaw, uCol, true);
        seenUmb.add(npc.id);
        d.umbrellaIds.add(npc.id);
      }
      d.fx?.setStars(npc.id, npc.x, surfY, -npc.y, (npc.vitals.dizzyMs || 0) > 0);
      d.fx?.setOfficerBeacon(npc.id, npc.x, surfY, -npc.y, baton);
      d.fx?.trackActor(npc.id, npc.x, surfY, -npc.y);
    }
    for (const uid of [...d.umbrellaIds]) {
      if (!seenUmb.has(uid)) {
        d.fx?.setUmbrella(uid, 0, 0, 0, 0, "#2b6f9e", false);
        d.umbrellaIds.delete(uid);
      }
    }
    for (const did of [...d.activeDynIds]) {
      if (!seenDyn.has(did)) {
        S.live?.removeDynamicNpc?.(did);
        d.activeDynIds.delete(did);
      }
    }

    // 6. Player stars, hubs3d beacon update, vehicle smoke/fire FX & pose overlay for pose.js
    const pg = S.world.surface(S.px, S.py);
    d.fx?.setStars(S.myId || "me", S.px, pg, -S.py, (d.vitals.dizzyMs || 0) > 0);
    d.fx?.trackActor(S.myId || "me", S.px, pg, -S.py);
    if (car?.st?.health) {
      smoke(S, car.id, car.st, dt);
    }
    if (car?.st && !["bicycle", "xichlo", "xuong"].includes(car.st.kind)) {
      d.fx?.emitExhaust?.(car.id, car.st.x, vehSurfaceY(S, car.st), -car.st.y, car.st.h, car.st.v, dt);
    }
    for (const [vid, rb] of d.remoteBurns) {
      if (now > rb.explodeAt + 1500) { d.remoteBurns.delete(vid); continue; }
      d.fx?.updateVehicleFx(vid, rb.x, S.world.surface(rb.x, rb.y), -rb.y, DMG_STAGE.FIRE, dt);
    }
    d.hubs3d?.update(now);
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
    const pHitDt = now - (d.vitals.lastHitAt || -Infinity);
    const pHitT = (d.vitals.state === "ok" || d.vitals.state === "stagger") && pHitDt >= 0 && pHitDt < 450 ? pHitDt / 450 : 0;
    syncPlayerHat(S, d);
    const pGetupT = d.vitals.state === "getup" ? Math.max(0.01, Math.min(0.99, 1 - (d.vitals.stateMs || 0) / GETUP_MS)) : 0;
    const dyn = car?.st?.dyn;
    const vehKind = car?.st?.kind || null;
    const vehSpeed = car?.st?.v || 0;
    const vehSteer = modelSteer(car?.st);
    const footDown = !!(car && ["scooter", "underbone", "bicycle"].includes(vehKind) && Math.abs(vehSpeed) < 0.45);
    const bRag = d.world.ragdolls.get(S.myId || "me");
    if (bRag) d.settledRagdollRoll = bRag.roll;
    if (d.vitals.state === "ok" && !d.playerRagdoll?.active && !bRag) d.settledRagdollRoll = 0;
    const pRagRoll = d.playerRagdoll?.active
      ? d.playerRagdoll.roll
      : (bRag ? bRag.roll : ((d.vitals.state === "knockdown" || d.vitals.state === "ko" || d.vitals.state === "getup") ? (d.settledRagdollRoll || 0) : 0));
    S.livingPose = {
      push: !!S.phys?.hands,
      pedalPhase: (!footDown && car && VEHICLE_SPECS[vehKind]?.propulsion === "pedal") ? (dyn?.pedalPhase ?? 0) : null,
      standPedal: !!dyn?.standPedal,
      rowPhase: car && VEHICLE_SPECS[vehKind]?.propulsion === "paddle" ? (dyn?.rowPhase ?? 0) : null,
      footDown,
      vehKind,
      vehSpeed,
      vehSteer,
      hijackPhase: d.activeHijack?.phase || null,
      hijackT: d.activeHijack?.t || 0,
      punchT,
      punchStep: d.punchStep,
      block: d.vitals.blockActive,
      hitT: pHitT,
      hitDir: d.vitals.hitDir || "front",
      knockdown: d.vitals.state === "knockdown",
      ko: d.vitals.state === "ko",
      getupT: pGetupT,
      ragdollRoll: pRagRoll,
      dizzy: (d.vitals.dizzyMs || 0) > 0, limp: d.vitals.limpMs > 0,
      npcAction: (!car && (d.eatLeftMs > 0 || d.eatUntil > now)) ? (d.eatStool ? "sit_stool" : "eat_meal") : null,
      stoolGesture: (!car && (d.eatLeftMs > 0 || d.eatUntil > now)) ? (d.eatGesture || "eat_meal") : null,
      hold: S.cafe?.hold || null,
    };

    // 8. Push state to HUD bars
    let vehHud = null;
    if (car) {
      const k = car.st.kind, spec = VEHICLE_SPECS[k], vh = car.st.health;
      let mode = "";
      if (spec?.propulsion === "pedal") mode = dyn?.exhausted ? t("Tired") : dyn?.standPedal ? t("Sprint pedal") : dyn?.coasting ? t("Coasting") : t("Pedal");
      else if (spec?.propulsion === "paddle") mode = t("Paddle");
      else if (spec?.propulsion === "geared") mode = t("Gear {n}", { n: dyn?.gear || 1 });
      const modelInfo = car.st?.modelLabel
        ? { hudLabel: car.st.modelLabel }
        : resolveVehicleModel({
            kind: k,
            variant: car.variant ?? car.st?.variant ?? "",
            paint: car.paint ?? car.st?.paint ?? "",
            livery: car.livery ?? car.st?.livery ?? null,
            id: car.id ?? car.st?.id ?? k,
          });
      vehHud = {
        label: modelInfo.hudLabel || (VEH_LABELS[k] ? VEH_LABELS[k]() : k),
        kmh: Math.abs(car.st.v || 0) * 3.6,
        mode,
        hpPct: vh ? (vh.hp / Math.max(1, vh.maxHp)) * 100 : 100,
        fire: vh?.stage === DMG_STAGE.FIRE,
        plate: car.st?.plate ?? car.plate ?? null,
      };
    }
    const stam = car && isHumanPowered(car.st.kind) && dyn ? dyn.stamina : d.vitals.stamina;
    S.minimap?.living({
      hp: d.vitals.hp,
      stamina: stam,
      shield: now < (d.vitals.safeUntil || 0),
      veh: vehHud,
    });
}

function onNear(S, best) {
    const d = S.livingData;
    if (!d || S.air || best?.kind === "occupied") return best;
    if (d.ridingPeerId) {
      return { kind: "rideleave", key: "use", prompt: t("Leave the ride"), use: () => doRideJoin(S) };
    }
    if (!canPlayerMountVehicle(d)) return null;
    if (S.live?.car) {
      const fast = Math.abs(S.live.car.st.v || 0) > 1.2;
      const rs = d.hubs?.repairShop;
      if (!fast && rs && Math.hypot(rs.x - S.px, rs.y - S.py) <= 5.5) {
        return { kind: "repair_shop", key: "use", prompt: t("Sidewalk Repair & Paint Shop"), use: () => doRepairShop(S) };
      }
      const isBoat = !!VEHICLE_SPECS[S.live.car.st.kind]?.watercraft;
      return {
        kind: "getoff",
        key: "use",
        prompt: fast ? t("Bail out of vehicle") : t(isBoat ? "Step ashore (stop first)" : "Get off vehicle"),
        use: () => doBorrowOrBail(S),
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
    const cand = S.live?.nearAnyVehicle?.(S.px, S.py, 4.5, S.ph);
    const ps = d.hubs?.phoShop;
    if (ps && Math.hypot(ps.x - S.px, ps.y - S.py) <= 4.2) {
      return { kind: "eat_pho", key: "use", prompt: t("Phở & Iced Coffee Stall"), use: () => doEatPho(S, ps, true) };
    }
    const rs = d.hubs?.repairShop;
    if (rs && Math.hypot(rs.x - S.px, rs.y - S.py) <= 4.5) {
      return { kind: "repair_shop", key: "use", prompt: t("Sidewalk Repair & Paint Shop"), use: () => doRepairShop(S) };
    }
    const ts = d.hubs?.tailorShop;
    if (ts && Math.hypot(ts.x - S.px, ts.y - S.py) <= 4.5) {
      return { kind: "tailor_shop", key: "use", prompt: t("Tailor & Outfit Shop"), use: () => doTailorShop(S) };
    }
    const cs = d.hubs?.cycloStand;
    if (cs && Math.hypot(cs.x - S.px, cs.y - S.py) <= 4.0 && S.openJobs) {
      return { kind: "cyclo_stand", key: "use", prompt: t("Street Mini-Jobs"), use: () => S.openJobs() };
    }
    for (const st of d.world.stalls || []) {
      if (Math.hypot(st.x - S.px, st.y - S.py) <= 2.6) {
        return { kind: "eat_pho", key: "use", prompt: t("Eat phở & iced tea"), use: () => doEatPho(S, st, false) };
      }
    }
    const hosp = d.hubs?.hospital;
    if (hosp && Math.hypot(hosp.x - S.px, hosp.y - S.py) <= 4.2 && (d.vitals.hp < d.vitals.maxHp || d.vitals.stamina < d.vitals.maxStamina || d.vitals.dizzyMs > 0)) {
      return { kind: "clinic_heal", key: "use", prompt: t("Rest at Clinic 115"), use: () => doClinicHeal(S) };
    }
    if (cand) {
      if (cand.item?.id === "mine") {
        return { kind: "vehicle", p: cand.item, key: "use", prompt: t("Get on the bicycle"), use: () => doBorrowOrBail(S, cand) };
      }
      const modelLbl = cand.item?.modelSpec?.displayName || cand.item?.modelLabel;
      const label = modelLbl || (VEH_LABELS[cand.vehKind] ? VEH_LABELS[cand.vehKind]() : cand.vehKind);
      return {
        kind: "borrow",
        p: cand.item,
        key: "use",
        prompt: t("Borrow {veh}", { veh: label }),
        use: () => doBorrowOrBail(S, cand),
      };
    }
    if (!d.world.reminders.calling) {
      let bestXe = null, bestD = 3.4;
      for (const npc of d.world.npcs.values()) {
        if (npc.vitals?.state !== "ok" || npc.inVehicleId || npc.profile?.role !== "xe_om") continue;
        const dist = Math.hypot(npc.x - S.px, npc.y - S.py);
        if (dist < bestD) { bestD = dist; bestXe = npc; }
      }
      if (bestXe) {
        return { kind: "hail_ride", key: "use", prompt: t("Hail friendly xe ôm"), use: () => doHailXeOm(S, bestXe) };
      }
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
    };
}

function onHurt(S, m) {
    const d = S.livingData;
    if (!d || !S.world) return;
    if (m.to === S.myId) {
      if (S.superhero) return; // (nothing harms the hero)
      const wore = !d.vitals.hatOff, res = applyDamage(d.vitals, {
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
      if (wore && res.hatOff) S.live?.dropHat?.(S.me?.userData.char?.hat, S.px, S.py, 1.5, m.kx || 1, m.ky || 0, true); // (it flies off and lies in the street, as after a fall from the saddle; it was simply gone)
      if (!canPlayerMountVehicle(d)) cancelPendingSequences(S, d);
      syncPlayerHat(S, d);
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
  cancelPendingSequences(S, d);
  d.blockHeld = false;
  d.mouseBlockHeld = false;
  d.handbrakeHeld = false;
  if (d.onUp) removeEventListener("keyup", d.onUp, true);
  if (d.onBlur) removeEventListener("blur", d.onBlur);
  for (const did of d.activeDynIds || []) S.live?.removeDynamicNpc?.(did);
  d.activeDynIds?.clear();
  d.umbrellaIds?.clear();
  d.hubs3d?.dispose();
  d.fx?.dispose();
  S.live?.setNpcOverrides?.(null);
  S.live?.setExtraObstacles?.(null);
  S.me?.userData?.char?.setHatVisible?.(true);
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
  blown: onBlown,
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
