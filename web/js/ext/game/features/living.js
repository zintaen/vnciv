// Central living-world feature plugin: connects 40m NPC social bubble, borrowing parked vehicles,
// 10-vehicle physics & fire/explosion damage, comedic melee combat, "115" hospital revival, reminders of the traffic law,
// 3D FX (speech bubbles, blast fireballs), Web Audio cues, and Multiplayer sync.
import { VEH } from "../../street/mix.js";
import { Vector3 } from "../../../vendor/three/three.module.js";
import { t } from "../../../i18n.js";
import { register } from "../registry.js";
import { regionOf } from "./sound.js"; // (one table of the provinces' regions: here Đà Nẵng was the South and Đồng Nai the North)
import { addKey, keyOf, keyName } from "../keys.js";
import { decodeLook, encodeLook, toLocal } from "../logic.js";
import { WALK_V } from "../../../core/util.js";
import { vnHour, freshWeather, rainLevel, now as clockNow } from "../../../core/clock.js";
import { VEHICLE_SPECS, isHumanPowered, resolveVehicleModel } from "../drive/specs.js";
import { DMG_STAGE, flamesOf, stepVehicleHealth } from "../drive/damage.js";
import { hornOf } from "../drive/dents.js";
import { handling } from "../drive/blow.js";
import { BODY, hullOf, TWO_WHEELS } from "../drive/crash.js";
import { bodyDiscs } from "../world/place.js";
import { isTwoWheeler } from "../jobs.js";
import { ageOf, PACE, paceFor } from "../people/pace.js";
import { BOARD_V, boardPath, modelSteer } from "../drive/vehicle.js";
import { applyDamage, startMelee, createVitals, createRagdollBody, reviveAtHospital, throwBody, getupOf, dusts, dustOf } from "../social/combat.js";
import { charScale, charSpec } from "../chars.js";
import { placeAt } from "../climb.js";
import { Ladders } from "../social/quay_ladders.js";
import { climbAhead, drip, level, upFrom } from "../social/swim.js";
import { createLivingFx3d } from "../social/fx3d.js";
import { fetching, hatSpot, loseHat, stepHat, strapped } from "../social/hats.js";
import { UMBRELLA, dropLoad, heldBy, letGo, liftLoad, pushAside, spotOf, poleHeading } from "../social/load.js";
import { vehiclesBy } from "../social/traffic.js";
import { createSocialWorld, syncBubble, triggerPlayerMelee, stepSocialWorld, stepThrown, registerEjectedDriver, downDiscs } from "../social/bubble.js";
import { nearestRoadPoint } from "../social/pursuit.js";
import { lyingBike, stuckFor } from "../drive/crash.js";
import { resolveCityHubs, createCityHubs3d } from "../social/hubs3d.js";
import { openFoodShopDialog, openRepairShopDialog, openTailorShopDialog } from "../economy.js";
import { recordSocialAction } from "../social/reputation.js";
import { meet, talkItOver } from "../social/aftermath.js";
import { evaluateNpcDecision } from "../social/brain.js";
import { STIMULI } from "../social/stimulus.js";
import { breach, holdsUp, playerBreaches, walkerBreaches } from "../social/reminders.js";
import { fitting, pickChatter } from "../social/chatter.js";
import { computeSeat2World } from "../seat2.js";
import * as net from "../net.js";

const _at = new Vector3();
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

const UMBRELLA_COLORS = ["#2b6f9e", "#c84b31", "#3a8c5c", "#d49b2a", "#7b4e8d", "#334e68"];

/** The two-wheeler p as it lies, also while it is a body of the physics (then it has no `fall` of its own): live.js. */
const asIs = (S, p) => S.live?.asLies?.(p) || p;
/** What lies about (x, y), as discs: whoever gets up there gets clear of it first (rise.js). A two-wheeler on its side: crash.js lyingBike. */
export const fallenAbout = (S, x, y) => [...(S.phys?.lies || []), ...(S.live?.loads?.() || []), ...(S.live?.parked || []).map((p) => asIs(S, p)).filter((p) => Math.abs(p.fall || 0) > 0.7 && BODY[p.kind] && Math.hypot(p.x - x, p.y - y) < 4).flatMap(lyingBike)];
/** The same of every two-wheeler that lies there now, with whose it is: who walks goes round it, only its own people know their way about it (roundIt). The street holds a parked one as if it stood, half a metre beside where it lies. → [[x, y, r, 0, id], …] (social/bubble.js downDiscs) */
const bikesDown = (S) => (S.live?.parked || []).map((p) => [asIs(S, p), p.id]).filter(([p]) => Math.abs(p.fall || 0) > 0.7 && BODY[p.kind]).flatMap(([p, id]) => lyingBike(p).map((d) => [...d, 0, id, true]));
/** Is npc somewhere the street's own walkers would not be: does the traffic have to be told of them? Also after they are up again: while one brushed her clothes the car that had struck her drove off and into her once more. on: they stand on the carriageway (whoever was thrown off there and has given up their vehicle, or lost it, stays there with nothing to do: one of the traffic drove 30 cm into him). */
export const offWay = (n, on = false) => (on && !!n.dynamic) || n.vitals.state !== "ok" || n.vitals.dustMs > 0 || !!(n.homing || n.rides || n.crewOf || (n.intent?.urgent && n.intent.action !== "flee"));
/** The traffic, the player and the player's vehicle about those who go back to their two-wheeler, their hat or their load, the ambulance's crew and the police on foot, as ground they do not step on to: one ran through a scooter that had braked for her, and through the two on it. → [[x, y, r], …] */
export const trafficBy = (S, npcs) => { const go = [...npcs].filter((n) => (n.rides || n.fetch || n.homing || n.crewOf || n.dispatchedOfficer) && !n.inVehicleId), car = S.live?.car?.st; return !go.length ? [] : [...(car ? [] : [[S.px, S.py, 0.12]]), ...[...(S.live?.nearAgents || []), ...(car ? [car] : [])].filter((a) => go.some((n) => Math.hypot(a.x - n.x, a.y - n.y) < 15) && (S.live.onLevel?.(a) ?? true) /* (the level last: it asks for the ground's height, and nearly none is this close) */).flatMap((a) => { const [l, w] = BODY[a.kind] || [a.len || VEH[a.kind].lenM, a.w || VEH[a.kind].wM]; return bodyDiscs(a.x, a.y, a.h, w, l); })]; };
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
    const line = fitting("eat_stall", d.world.troubles, tx, ty) === "eat_stall" && pickChatter("eat_stall", { region: d.region }, now);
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
  const c = S.me?.userData?.char, st = S.live?.car?.st, rides = isTwoWheeler(st ? st.kind : d?.mountSeq?.hand?.sat && d.mountSeq.item.kind), thrown = c?.helmetOver && !rides && (c.helmetStays ||= d?.vitals?.state !== "ok" || !!d.playerRagdoll?.active || d.vitals.dustMs > 0 || S.air || S.swim), bike = rides || !!thrown; if (rides && c) c.helmetStays = false; // (on a motorbike everyone wears a helmet, from when they sit: Law 36/2024 Article 33.2; it is strapped on: whoever was thrown off keeps it on until they have ridden again and got off as one does, where their own hat is with the bike; it changed by itself seconds after they were up)
  if (d?.vitals?.hatOff && c && c.hatVisible !== false && S.live?.dropHat) { const b = d.playerRagdoll; if (loseHat(d, c.hat, () => S.live.dropHat(c.hat, S.px, S.py, 1.5, b?.vx || 1, b?.vy || 0, "me", null, c.propObjs?.get(c.hat)))) d.hatGo = true; }
  if (d && st && !d.hatPiece) d.bare = false; // (what was left far behind is not missed for ever)
  if (c?.setHat && bike !== !!c.helmetOver) { if (bike) { c.helmetOver = [c.hat]; c.setHat("hat_helmet"); } else { c.setHat(c.helmetOver[0]); c.helmetOver = null; } }
  c?.setHatVisible?.(bike || (!(c.follow ? c.worn : S.superhero) && !d?.bare)); // (it lies in the street until it is picked up: social/hats.js)
}
/** Where a figure's hand and the hat on its head are now ([x, y, z], scene); null: it is not drawn by itself. */
const room = (S) => (x, y, r) => !S.world.block?.hit?.(x, y, r) && !S.world.space?.occ?.hit?.(x, y, r);
const handOf = (c) => { const b = c?.object?.getObjectByName("hand_R"); return b ? b.localToWorld(_at.set(0, -0.09, 0.07)).toArray() : null; };
const headOf = (c) => { const h = c?.propObjs?.get(c.hat); if (!h) return null; const g = h.geometry; if (!g.boundingBox) g.computeBoundingBox(); return h.localToWorld(g.boundingBox.getCenter(_at)).toArray(); };
const onRoad = (S, x, y) => (S.world?.space?.clear(x, y) ?? 1) < -0.1;
/** Before anyone steps on to the road for what lies there: null: (x, y) is no road; true: nothing comes; else the vehicle that will pass there within LOOK_S. */
const LOOK_S = 6;
function comes(S, x, y) {
  if (!onRoad(S, x, y)) return null; const L = S.live, car = L.car?.st, all = car ? [...L.nearAgents, { x: car.x, y: car.y, h: car.h, v: Math.hypot(car.vx || 0, car.vy || 0), kind: car.kind }] : L.nearAgents;
  for (const a of all) { if (!(Math.abs(a.v) > 0.5)) continue; const V = VEH[a.kind], [l, w] = V ? [a.len || V.lenM, a.w || V.wM] : hullOf(a) || [2, 1], c = Math.cos(a.h), s = Math.sin(a.h), on = ((x - a.x) * c + (y - a.y) * s) * Math.sign(a.v), off = Math.abs(-(x - a.x) * s + (y - a.y) * c); if (on > -l / 2 && on < Math.abs(a.v) * LOOK_S + l / 2 && off < w / 2 + 1.6) return a; }
  return true;
}
/** What the fallen lie on now, limb by limb: [x, y, r]. */
const limbsDown = (S) => [...(S.phys?.dolls?.values() || [])].flatMap((o) => Object.values(o.doll?.L || {}).filter((h) => h.p[1] - S.world.surface(h.p[0], -h.p[2]) < 0.5).map((h) => [h.p[0], -h.p[2], 0.11]));
/** Who else stands within 2 m of n: [[x, y], …]. */
const peopleBy = (S, n) => { const o = [...(S.livingData?.world?.npcs.values() || [])].filter((q) => q !== n && !q.inVehicleId).map((q) => [q.x, q.y]); if (n !== S.livingData && !S.live?.car) o.push([S.px, S.py]); return o.filter(([x, y]) => Math.hypot(x - n.x, y - n.y) < 2); };
/** What was carried: it drops when they fall, lies beside them, and is taken up again after the hat (social/load.js). */
function load(S, d, n, c, dt, free, go) {
  const L = S.live, deb = L.debris, down = /knockdown|ko/.test(n.vitals.state), b = d.world.ragdolls.get(n.id); let q = n.load;
  if (down && c && !q?.bare) { const um = d.umbrellaIds.has(n.id) && d.fx?.umbrellaOf(n.id), id = um ? UMBRELLA : heldBy(c); if (id) q = dropLoad(n, id, um || c.propObjs.get(id), b?.vx || 0, b?.vy || 0, deb.add, peopleBy(S, n), (x, y, r) => S.world.solid(x, y, r)); }
  if (!q || !q.bare && !q.fetch) return null; const all = deb.list, o = q.id === UMBRELLA ? d.fx?.umbrellaAt(n.x, S.world.surface(n.x, n.y), -n.y, n.yaw) : c?.propObjs.get(q.id) || null, ground = (x, z) => S.world.surface(x, -z), had = q.fetch?.k != null; if (q.bare && q.parts.some((p) => !all.includes(p))) { q.hatPiece = null; for (const p of q.parts) if (all.includes(p)) deb.gone(p); } // (a part of it is gone: so is the rest)
  if (!q.fetch?.k) pushAside(q.parts, limbsDown(S), dt, (x, y) => !S.world.block?.hit?.(x, y, 0.1));
  const r = stepHat(q, n.x, n.y, dt, { ...go, free: free && !(n.fetch || n.bare && n.hatPiece && !n.hatLeft), spot: q.bare && q.hatPiece ? spotOf(q, n.x, n.y, room(S)) || hatSpot(q, n.x, n.y, room(S)) : null, lift: (k) => liftLoad(q, k, o, ground, handOf(c)), done: () => { for (const p of [...q.parts]) deb.gone(p); } }); if (had && q.bare && !q.fetch) letGo(q); return r;
}
/** The hats of the living world and what it carries: a blow takes them off, and up again their owner goes for them. */
function hats(S, d, dt) {
  const L = S.live, list = L?.debris?.list; if (!list) return; const done = (b) => L.debris.gone(b);
  for (const n of d.world.npcs.values()) {
    const m = n.dynamic ? L.dynamicFigure(n.id) : L.members.get(+n.id.slice(4)), c = m?.c; if (c) { n.vitals.helmet = strapped(c.hat); n.holds = heldBy(c) || (d.umbrellaIds.has(n.id) ? UMBRELLA : null); } // (what is on the head, not what their profile rides with)
    if (n.vitals.hatOff && !n.bare) { const id = c ? c.hat : n.hat ?? m?.hat ?? charSpec(m?.char)?.hat, b = d.world.ragdolls.get(n.id); loseHat(n, id, () => L.dropHat(id, n.x, n.y, 1.5, b?.vx || 1, b?.vy || 0, n.id, n.hatCol, c?.propObjs?.get(id))); }
    const free = n.vitals.state === "ok" && !n.vitals.hatOff && !(n.vitals.dustMs > 0) && !n.inVehicleId && !n.aside && !n.attack && !d.world.ragdolls.has(n.id) && (!!fetching(n) || !/flee|fight/.test(n.intent?.action || "")); n.looks = null;
    const go = { list, turned: c && ((dir) => { const r = c.object.rotation.y; return Math.sin(r) * dir[0] - Math.cos(r) * dir[1] > 0.95; }), look: (x, y) => { const a = comes(S, x, y); if (a?.v) n.looks = { x: a.x, y: a.y }; return a?.v ? false : a; } };
    const r = (n.bare || n.fetch) && stepHat(n, n.x, n.y, dt, { ...go, free, done, spot: hatSpot(n, n.x, n.y, room(S)), hand: () => handOf(c), head: () => headOf(c) }) || load(S, d, n, c, dt, free, go);
    if (r?.see) n.looks = { x: n.x + r.see[0] * 9, y: n.y + r.see[1] * 9 };
    if (r?.k == null) { if (r) n.homing = r; } else { n.homing = { x: n.x, y: n.y }; n.yaw = Math.atan2(r.dir[1], r.dir[0]) + Math.PI / 2; }
  }
  for (const b of [...list]) if (b.whose && b.whose !== "me" && !d.world.npcs.has(b.whose)) done(b); // (its owner is far off, or rides on with a hat on)
}
/** Another hat for the player (bought; from the hospital): the one that lay in the street is gone. */
function newHat(S, d) { const b = d.hatPiece; if (b && S.live?.debris?.list.includes(b)) S.live.debris.gone(b); Object.assign(d, { bare: false, hatPiece: null, fetch: null, hatGo: false }); }
/** The player's own: → how they stand or walk while they go for it, or null. By themselves only once, after the fall, and any key takes them elsewhere; later where they stop beside it. */
function playerHat(S, d, dt) {
  const L = S.live, c = S.me?.userData?.char, list = L?.debris?.list, v = d.vitals; if (!list || !d.bare && !d.fetch) return null; if (S.keys?.size) d.hatGo = d.hatLeft = false;
  const was = d.fetch, free = v.state === "ok" && !v.hatOff && !(v.dustMs > 0) && !S.keys?.size && !L.car && !S.air && !S.swim && !S.superhero && !d.mountSeq && !d.punchActive && !d.playerRagdoll?.active && !(d.eatLeftMs > 0);
  const r = stepHat(d, S.px, S.py, dt, { free, list, done: (b) => L.debris.gone(b), hand: () => handOf(c), head: () => headOf(c), reach: d.hatGo ? 8 : 1.2, spot: d.hatPiece && Math.hypot(d.hatPiece.p.x - S.px, d.hatPiece.p.z + S.py) < 0.42 ? hatSpot(d, S.px, S.py, room(S)) : null /* (they stand in it: a step back) */, look: (x, y) => { const a = comes(S, x, y); return a?.v ? false : a; } }); if (was && !d.fetch) d.hatGo = false; if (!r) return null;
  if (r.wait) return { x: S.px, y: S.py, yaw: S.ph, speed: 0 };
  if (r.k != null) return { x: S.px, y: S.py, yaw: Math.atan2(...r.dir), speed: 0 };
  const D = Math.hypot(r.x - S.px, r.y - S.py), k = Math.min(1, (WALK_V * dt) / D), x = S.px + (r.x - S.px) * k, y = S.py + (r.y - S.py) * k;
  if (L.bodySolid?.(x, y, 0.2) || fallenAbout(S, x, y).some(([a, e, q]) => Math.hypot(a - x, e - y) < Math.min(q + 0.15, Math.hypot(a - S.px, e - S.py)))) { d.hatGo = false; d.fetch = null; return null; } // (something is in the way: it stays there, theirs to walk round to)
  return { x, y, yaw: Math.atan2(r.x - S.px, r.y - S.py), speed: WALK_V };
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
          newHat(S, S.livingData);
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
    const line = fitting("friendly_ride", d.world.troubles, bx, by) === "friendly_ride" && pickChatter("friendly_ride", npc?.profile || { region: d.region }, now);
    if (line && d.fx) d.fx.spawnChatter(npc?.id || "xe_om", bx, S.world.surface(bx, by), -by, line, 2.8);
    S.toast(t("Friendly xe ôm ride! Press {k} to hop off.", { k: keyName(keyOf("use")) }));
  }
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
  const now = Date.now(), worn = hornOf(S.live?.car?.st?.health); if (worn > 1) return; // (broken in a crash: nobody hears it)
  d.world.bus.emit({ type: STIMULI.HORN, x: S.px, y: S.py, actorId: S.myId || "me", severity: 0.7 }, now);
  if (S.live?.car?.st?.kind === "bicycle" || S.live?.car?.st?.kind === "xichlo") {
    S.sound?.cue?.("bike_bell");
  } else {
    S.sound?.cue?.("horn", { hoarse: worn === 1 });
  }
}

function doPunch(S) {
  const d = S.livingData;
  if (!d || !S.world || S.live?.car || S.air || S.superhero) return; // (the hero's own blows: features/superhero.js)
  if (d.vitals.state === "knockdown" || d.vitals.state === "ko") {
    S.toast(t("You fell: getting up…"));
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
    const hardHit = res.hits.some((h) => h.knockdown || h.ko || h.hatOff);
    S.sound?.cue?.(hardHit ? "bonk" : res.move.step === 2 ? "kick" : "punch");
    S.hitStop?.(res.move.step >= 2 ? 55 : 38);
    S.shake?.(res.move.step >= 2 ? 0.20 : 0.10, res.move.step >= 2 ? 240 : 160);
    for (const h of res.hits) {
      const npc = d.world.npcs.get(h.id);
      if (npc) {
        const ng = S.world.surface(npc.x, npc.y);
        d.fx?.spawnHitSpark?.(npc.x, ng, -npc.y, res.move.step >= 2);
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
  if (!bailOut?.lean && !TWO_WHEELS.has(ej.st.kind)) { S.px = ej.x; S.py = ej.y; } else { const c = Math.cos(ej.st.h), s = Math.sin(ej.st.h), k = Math.sign(bailOut?.lean || 0) * 0.2; S.px = ej.st.x - s * k - c * 0.35; S.py = ej.st.y + c * k - s * 0.35; S.me?.position.set(S.px, S.world.surface(S.px, S.py), -S.py); } // (off a saddle he flies from where he sat, a little behind the middle: thrown off against a wall he stood 1.6 m behind the bicycle in one frame, Hải Phong)
  const fly = throwPlayer(S, bailOut?.vx ?? Math.sin(S.ph) * 6, bailOut?.vy ?? Math.cos(S.ph) * 6, bailOut?.vz ?? 2.6, 0.75);
  fly.body.lean = bailOut?.lean || 0; fly.body.seat = true; fly.body.off = ej.parkedEntry?.id; // (he falls as he sat; on foot as he stood)
  applyDamage(d.vitals, {
    dir: fly.dir,
    dmg: bailOut?.riderDamage ?? 14,
    knockback: bailOut?.lean ? 5 : 6.5,
    dizzyMs: 2200,
    forceKnockdown: true,
    fromFall: true,
    hatOff: bailOut?.hatOff !== false,
  }, Date.now());

  syncPlayerHat(S, d);

  if (bailOut?.helmetReduced) S.toast(t("Helmet absorbed 50% of the fall!"));
  else if (causeMsg) S.toast(causeMsg);
}

const FARE = "fare"; // (the passenger of a job who fell into the river with the player, until he drives again and they sit behind him)
/** Ridden off a quay or a bank into deep water (live.js drive): the vehicle goes on as a body and sinks, its rider beside it through the air (jump.js) into the water, unhurt, and swims. e {x, y: where its middle was a frame ago, dry {x, y, h}: where it last stood dry, time puts it back there}. */
function intoWater(S, { x, y, dry }) {
  const d = S.livingData, st = S.live.car.st, W = S.world, c = Math.cos(st.h), s = Math.sin(st.h), at = W.surface(x, y), bike = isTwoWheeler(st.kind), vx = st.vx ?? c * st.v, vy = st.vy ?? s * st.v, turn = st.yawRate || 0;
  cancelPendingSequences(S, d);
  { const [L, w] = BODY[st.kind] || [4, 1.8], v = Math.hypot(vx, vy) || 1, stands = (q) => [-1, 0, 1].every((i) => [-1, 1].every((j) => W.water(q.x + c * i * L / 2 - s * j * w / 2, q.y + s * i * L / 2 + c * j * w / 2) == null)); let q = dry; for (let m = 0; m < 5 && !stands(q); m += 0.25) q = { ...dry, x: dry.x - (vx / v) * m, y: dry.y - (vy / v) * m }; if (stands(q)) dry = q; } // (time puts it back with all its wheels on the quay: its middle was dry last with the front wheel out over the water)
  Object.assign(st, dry, { v: 0, vx: 0, vy: 0, yawRate: 0 }); const fare = S.live.fare?.(), ej = S.live.eject(S.me); if (!ej) return;
  S.phys?.launch?.(ej.parkedEntry, { v: [vx, 0, -vy], spin: [0, turn, 0], z: at - W.surface(dry.x, dry.y), at: [x, y] }); // (no physics, no body: it stops at the edge, and only who rode it goes in)
  const w = bike ? 0 : (BODY[st.kind]?.[1] || 1.8) / 2 + 0.45 /* (just clear of its door: 2.2 m from its middle in one frame was a jump) */, k = [1, -1].find((q) => !W.block.built(x - s * w * q, y + c * w * q, 0.4)) || 1, back = bike ? 0.35 : 0;
  const px = x - s * w * k - c * back, py = y + c * w * k - s * back, on = bike ? 0.6 : 1, off = bike ? 2.3 : 1.5; /* m/s aside: his arms are 0.8 m clear of the scooter when they meet the water */ // (off a saddle he comes away behind and to a side, out of a car beside it)
  S.px = px; S.py = py; S.ph = S.face = ej.yaw; S.near = null; S.checkNear?.(0);
  S.leap = { t: 0, peak: 0, press: false, b: { x: px, y: py, z: Math.max(0, at - W.surface(px, py) + (bike ? 0.3 : 0)), vx: vx * on - s * k * off, vy: vy * on + c * k * off, vz: bike ? 3.5 : 1, air: true } };
  S.me?.position.set(px, W.surface(px, py) + S.leap.b.z, -py);
  if (fare) { // (whom he carried falls in on the other side, or behind him, and swims ashore: social/swim.js)
    const o = bike ? 0 : w, fx = x + s * o * k - c * (bike ? 1 : 0), fy = y - c * o * k - s * (bike ? 1 : 0);
    registerEjectedDriver(d.world, { id: FARE, x: fx, y: fy, yaw: ej.yaw, char: fare.char, paints: fare.paints, hat: fare.hat, now: Date.now(), reaction: "routine", thrown: { vx: vx * on + s * k * off, vy: vy * on - c * k * off, vz: bike ? 3 : 1, z: Math.max(0.3, at - W.surface(fx, fy)), dmg: 0, off: ej.parkedEntry?.id } });
  }
  d.world.bus.emit({ type: STIMULI.VEHICLE_IMPACT, x, y, actorId: S.myId || "me", severity: 0.9 }, Date.now());
}

export function canPlayerMountVehicle(d) {
  if (!d || !d.vitals) return false;
  const st = d.vitals.state;
  if (st === "knockdown" || st === "ko" || st === "getup") return false;
  if (d.playerRagdoll?.active) return false;
  return true;
}

function cancelPendingSequences(S, d) {
  if (d.mountSeq?.hand) S.live.handled(d.mountSeq.item, null);
  d.mountSeq = null;
  d.activeHijack = null;
}

/** The way they take to it, and getting on it, is broken off (E again, or backward): not at once after E, and not once the leg goes over (then they sit, and E gets them off). */
const breaksOff = (S, d) => { const h = d.mountSeq.hand; if (!(h && !h.bike.down && h.phase === "board" && h.t > 1.1)) cancelPendingSequences(S, d); };

export function doBorrowOrBail(S, explicitCand = null) {
  const d = S.livingData;
  if (!d || !S.world) return;
  if (!canPlayerMountVehicle(d)) return;
  if (d.mountSeq) { if (Date.now() - d.mountSeq.startedAt > 250) breaksOff(S, d); /* (not by the same press) */ return; }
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
    const hand = S.live.handsOn?.(cand.item, { from: { x: S.px, y: S.py }, quick: true, k: S.me?.userData.char?.object?.scale.y || 1 }), to = hand?.at(hand.start); if (hand) { // (two wheels: lifted if it lies, then the leg over)
      const way = boardPath(S.px, S.py, to.x, -to.z, { ...cand.item, kind: cand.vehKind, h: vh + (hand.side < 0 ? Math.PI : 0) }); // (from its right it is as from its left, the other way round)
      const v = Math.min(4, Math.max(2.6, 1.6 + 0.7 * way.len)); /* m/s: a step beside it, or run there */ d.mountSeq = { path: way, appMs: (way.len / v) * 1000, till: Math.max(0, way.len - 0.45) / v * 1000 /* (the last step is the first of getting on) */, side: hand.side, item: cand.item, vehKind: cand.vehKind, isBike, sx: to.x, sy: -to.z, x: cand.x, y: cand.y, x0: S.px, y0: S.py, startedAt: now, durMs: 3e4, by: hand.k, back: true }; return;
    }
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
      back: true,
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
    const region = regionOf(C);
    const hubs = resolveCityHubs(S);
    const hospitalPos = hubs.hospital || S.world?.start; // (a scene without one: back to where one enters)
    const stationPos = hubs.station || S.world?.start;
    const world = createSocialWorld({ region, hospitalPos, stationPos, graph: S.live?.graph || null });
    try { world.reminders.on = localStorage.getItem("vnciv-game-law") !== "off"; } catch { /* private mode: on */ }
    world.stalls = findStalls(S.world);
    if (hubs.phoShop) world.stalls.unshift({ id: "hub_pho", kind: "pho", x: hubs.phoShop.x, y: hubs.phoShop.y });

    const look = decodeLook(S.lookCode());
    const vitals = createVitals({ maxHp: 100, maxStamina: 100, helmet: look.hat === 2 });
    const fx = S.world?.scene ? createLivingFx3d(S.world.scene, S.world.shut) : null;
    const ladders = S.world?.scene ? (S.world.ladders = new Ladders(S.world.scene)) : null; // (on quays too high to climb out at: social/quay_ladders.js)
    const hubs3d = S.world?.scene ? createCityHubs3d(S.world.scene, S.world, hubs, () => (S.below && S.opts.under?.at ? toLocal(S.C, ...S.opts.under.at) : [S.px, S.py])) : null;

    S.livingData = {
      get region() { return regionOf(S.province ? { state_abbr: S.province } : C); }, // (the province one is in, not the scene's that lends the world)
      hubs,
      ladders, hubs3d,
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
        if (offWay(npc, onRoad(S, npc.x, npc.y))) {
          out.push({ x: npc.x, y: npc.y, v: 0, r: 0.75, ...((npc.vitals.state !== "ok" || !((npc.actualSpeed || 0) > 0.3)) && { pass: true }), ...((npc.vitals.state !== "ok" || npc.vitals.dustMs > 0) && { hurt: true, by: +String(npc.struckBy).slice(2) }) }); // (by: who struck them, "t_" and its number in the traffic: that one stays until they are off the road) // (who lies or stands there is gone round, like the vehicles beside them: a whole street waited behind two who picked up their bikes; for one who walks they stop)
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
  const d = S.livingData, v = Math.hypot(ev.vx, ev.vy), side = VEHICLE_SPECS[ev.kind]?.r ? 1.5 : 0, me = ev.crash?.with || S.myId || "me"; // (crash: the traffic did it among itself, live.js ranInto: nobody blames the player)
  const sat = ev.isBike && ev.sat, at = sat ? { x: sat.p.x, y: -sat.p.z } : ev.isBike ? ev : { x: ev.x - Math.sin(ev.h) * side, y: ev.y + Math.cos(ev.h) * side };
  const who = registerEjectedDriver(d.world, {
    id: `drv_${ev.agentId}`, x: at.x, y: at.y, yaw: ev.h + Math.PI / 2, char: ev.char, paints: ev.paints, hat: ev.hat, now,
    reaction: ev.isBike ? "call_police" : "gawk_crowd",
    thrown: ev.isBike ? { vx: ev.vx, vy: ev.vy, vz: ev.vz ?? Math.min(2.8, 0.6 + v * 0.2), z: ev.person ? 0.3 : 0.7, over: ev.over, dmg: Math.min(70, Math.round(ev.speed * 3.5)), off: ev.id } : {},
  });
  if (who) { who.hatCol = ev.hatCol; who.mask = ev.mask; who.face = ev.face; } // (all they wore)
  if (who && sat) who.sat = { yaw: ev.h + Math.PI / 2, z: sat.p.y - S.world.surface(at.x, at.y), clip: sat.clip, left: 0.25 }; // (as he sat, until his fall begins from there: physics/doll.js; s of the game's own time: by the clock one slow picture used it up and he stood on the saddle)
  if (who && ev.inside) { who.within = who.inVehicleId = ev.id; who.x = ev.x; who.y = ev.y; } // (getsOut)
  if (who && !ev.person) { who.rides = ev.id; who.sits = ev.sits; } // (they go back to it once it stands whole again: ridesOn)
  d.world.bus.emit({ type: STIMULI.VEHICLE_IMPACT, x: ev.x, y: ev.y, actorId: me, targetId: `drv_${ev.agentId}`, severity: ev.crash ? 0.5 : 0.9, ...(ev.crash && { mild: true }) }, now);
  if (ev.isBike && !ev.pillion && !S.superhero && !ev.crash) { // (one fault for the two on one motorbike)
    brokeRule(S, "ped_yield", now);
    recordSocialAction(d.world.reputation, "assault", now);
  }
  if (!ev.crash) S.sound?.cue?.("kick");
}
/** Those of the traffic who ran into each other: on the street now, and the two drivers have something to say to each other (social/aftermath.js). */
function onAccidents(S, now) {
  const evs = S.live?.accidents?.() || [], N = S.livingData.world; onBlown(S, evs);
  for (const ev of evs) if (ev.crash && ev.crash.fault === `drv_${ev.agentId}`) { S.sound?.cue?.("kick"); meet(N, N.npcs.get(ev.crash.fault), N.npcs.get(ev.crash.with), now); }
}

/** Who comes to a lying bike from its other side goes round its nearer end, not over it. n {x, y}, at: rideOn's place → the corner to walk to first, null: the way is free. */
export function roundIt(n, { x, y, p }) {
  if (!p || Math.abs(p.fall || 0) < 0.3) return null; const c = Math.cos(p.h), s = Math.sin(p.h), on = (q) => [(q.x - p.x) * c + (q.y - p.y) * s, (q.y - p.y) * c - (q.x - p.x) * s], [u, w] = on(n), [, to] = on({ x, y }), side = Math.sign(to) || 1;
  if (w * side > 0.4) return null; const U = (u < 0 ? -1 : 1) * 1.7, V = Math.abs(u) < 1.4 ? w : side * 0.9; return { x: p.x + U * c - V * s, y: p.y + U * s + V * c };
}

/** Whether somebody still lies on, in or under the bike p that lies there (limbs: limbsDown): nobody pulls it up with them. */
export const liesOn = (limbs, p) => limbs.length > 0 && Math.abs(p.fall || 0) > 0.7 && !!BODY[p.kind] && lyingBike(p).some(([x, y, r]) => limbs.some(([a, b, q]) => Math.hypot(a - x, b - y) < r + q));
/** Whoever cannot lift their two-wheeler p as it lies (it is hooked in another, or something stands where they would) goes to one end of it, bends down, takes the tyre in both hands and pulls it clear (live.js dragFrom, people/mount.js Drag). → true: they are at it */
export function dragsOn(S, n, id, p, now) {
  const L = S.live, D = n.drag, m = D?.m;
  if (m) {
    const dt = Math.min(0.1, (now - m.now) / 1000), up = n.vitals.state === "ok"; m.now = now; if (m.phase === "drag") { const r = p && up ? L.dragged(p, m, n.to, dt) : false; if (!r) { m.let(); if (r === false) D.tried.add(D.to.key); else D.clear = true; } }
    m.step(dt); const h = m.at(m.P.hips); n.x = h.x; n.y = -h.z; n.yaw = m.th + m.P.yaw; if (!m.done && up) return true;
    n.board = n.inVehicleId = n.short = D.m = D.to = null; if (D.clear) n.drag = null; return up;
  }
  if (!p || n.board || !L.dragFrom) return false; const lies = p.pose ? !!p.hook && Math.hypot(n.to.x - n.x, n.to.y - n.y) < 4 : Math.abs(p.fall || 0) > 0.3 && !n.to.wait && (D || stuckFor(n, n.to, now) >= 3); if (!lies) { n.drag = null; return false; }
  const d = (n.drag ||= { tried: new Set(), to: null, at: 0 }); if (d.none > now || liesOn(limbsDown(S), asIs(S, p))) return false;
  if (d.to && now - d.at > 5000) { d.tried.add(d.to.key); d.to = null; }
  if (!d.to) { d.to = L.dragFrom(p, n, d.tried); d.at = now; if (!d.to) { d.tried.clear(); d.spent = (d.looks = (d.looks || 0) + 1) > 2; d.none = now + 4000; return false; /* (three looks, 4 s apart: the others in the way ride off meanwhile; it was given over to time after the first, with its two riders beside it) */ } n.shuts = 0; n.way = null; }
  n.homing = { x: d.to.x, y: d.to.y }; if (Math.hypot(d.to.x - n.x, d.to.y - n.y) > 0.3) return true;
  const by = L.dragBy(p, d.to, n, L.tall?.(n) || 1); if (!by) { n.drag = null; return false; } /* (it went out of the drawing while they walked to it: no wheel to take) */ d.m = n.board = by; by.now = now; n.inVehicleId = id; return true;
}
/** Who of those who rode together (list, the rider first, the vehicle stands ready) finds no way to their seat for LATE ms: it goes on without them, they walk (a bike stood in the road for minutes). A child is never left alone: an adult who does not sit yet stays with it; is there none, all wait. → who stays */
const LATE = 15000;
export function leftBehind(list, now) {
  const free = list.slice(1).filter((n) => !n.board), late = free.filter((n) => now - (n.lateAt ||= now) > LATE), kid = (n) => ageOf(n) === "child"; for (const n of list) if (n.board) n.lateAt = 0;
  if (late.some(kid)) { const o = free.find((n) => !kid(n)); if (!o) return late.filter((n) => !kid(n)); if (!late.includes(o)) late.push(o); } return late;
}
/** Whoever was knocked off a vehicle of the traffic walks back to it once it stands whole again, gets on and drives on. */
const LIFTERS = 16; // (everybody rights their own at once: owner, 30 Dec 2026; it was 4, the others stood by theirs. Each is a whole body's worth of arms and legs to solve: this many only in a heap)
/** Whoever sat in a cab when it was struck sits through it and gets out once it has come to rest: by its door, or through a window when it lies (live.js letsOut). dt: s */
export function getsOut(S, world, dt) {
  const L = S.live;
  for (const n of world.npcs.values()) if (n.within) {
    const id = n.within, p = L.parked.find((q) => q.id === id); let m = n.board;
    if (!p && !m) { world.npcs.delete(n.id); L.isOut(id); continue; } // (gone with the vehicle: towed off, or it drove on with him in it)
    if (!m) { n.x = p.x; n.y = p.y; m = L.letsOut(id, L.tall?.(n) || 1, paceFor(n).walk / PACE.adult.walk); if (m) { n.board = m; L.inside.get(id).who = n.id; } else if (m === false) { L.isOut(id); n.within = n.inVehicleId = null; n.x -= Math.sin(p.h) * 1.5; n.y += Math.cos(p.h) * 1.5; } else if (m === 0) L.rideOn(id, true); /* (no door opens for him: he stays in, and drives on if it runs) */ if (!m) continue; }
    if (!L.inside.has(id)) m.step(dt); if (m.key) { m.left = Math.min(1, m.el / 0.5); L.leaf(id, m.key, m.done ? 0 : m.s, m.share); } // (the first picture: just as they sat, the two figures change places in it)
    const h = m.at(m.P.hips); n.x = h.x; n.y = -h.z; n.yaw = m.th + m.P.yaw * m.side; if (m.done) { n.board = n.within = n.inVehicleId = null; }
  }
}
export function ridesOn(S, world, now) {
  const crews = new Map(), L = S.live; let lifting = 0; for (const n of world.npcs.values()) { if (n.within) continue; if (n.rides) crews.set(n.rides, [...(crews.get(n.rides) || []), n]); if (n.board && !n.board.done) lifting++; }
  for (const n of world.npcs.values()) if (n.left) { for (const q of crews.get(n.left) || []) if (!q.board) q.rides = q.homing = q.to = null; if (!crews.get(n.left)?.some((q) => q.board)) crews.delete(n.left); n.left = null; } // (who came together lets it go together: one rode off alone, and beside the one who stayed there he sat on it again)
  for (const [id, list] of crews) { // (two rode it: they lift it and get on together, the rider first, and drive on when both sit)
    list.sort((a, b) => (a.sits?.i || 0) - (b.sits?.i || 0)); for (const n of list) n.to = L.rideOn?.(id, false, n.sits, list[0]) ?? null; const [lead] = list, p = lead.to?.p, up_ = lead.board && !/reach|lift|hold/.test(lead.board.phase);
    if (up_ && lead.met && !lead.board.bike?.stand && !lead.met.till) lead.met = null; /* (nothing to stand it on: they ride on without a word) */ for (const n of list) n.rights = !!p && isTwoWheeler(p.kind) && p.kind !== "bicycle" && (!!lead.board && !up_ || !!p.pose || Math.abs(p.fall || 0) > 0.3); // (a motorbike that lies is set up first; then they talk, then they get on)
    if ((lead.drag?.m || p && lead.vitals.state === "ok" && !(lead.vitals.dustMs > 0) && !lead.fetch) && dragsOn(S, lead, id, p, now)) { for (const n of list.slice(1)) n.homing = { x: n.x, y: n.y }; continue; }
    const can = list.every((n) => n.to && n.to !== true && !n.to.wait && !n.swims && (!n.met || n.rights) /* (first they have it out) */ && n.vitals.state === "ok" && !(n.vitals.dustMs > 0) && !n.fetch /* (first the hat) */), hold = (n, o) => L.handsOn(p, { from: { x: n.x, y: n.y, yaw: n.yaw }, k: L.tall?.(n) || 1, rate: paceFor(n).hands, ...o }) || !isTwoWheeler(p.kind) && L.getsIn?.(p, n, L.tall?.(n) || 1, paceFor(n).walk / PACE.adult.walk) || null, there = (n) => Math.hypot(n.to.x - n.x, n.to.y - n.y) < 0.5 || L.blocked?.(p, n, n.to, stuckFor(n, n.to, now)), near = can && there(lead) && (Math.abs(p.fall || 0) > 0.3 || list.every(there)); /* (the rider lifts one that lies alone, if the other cannot get to their side of it yet: both waited there for time to do it) */
    if (!can) { for (const n of list) n.lateAt = 0; const b = list.find((n) => n.board)?.board; if (b) { L.handled(b.p, null); /* (also when a blow has just sent it sliding out of their hands) */ for (const n of list) n.board = n.inVehicleId = null; } }
    else if (!lead.board && near && !liesOn(limbsDown(S), asIs(S, p)) && !(Math.abs(p.fall || 0) > 0.3 && L.inStand?.(p, list)) && (!lead.to.on ? (p.fall = 0) : (!lifting || lifting + list.length <= LIFTERS) && ((lead.board = hold(lead)) || !isTwoWheeler(p.kind) && (lead.shut ||= now))) && lead.board) { lifting += list.length; lead.board.now = now; lead.board.waits = list.length > 1; lead.inVehicleId = id; if (list[1] && lead.board.bike.down && there(list[1])) list[1].inVehicleId = (list[1].board = hold(list[1], { rider: lead.board, dz: list[1].sits?.dz })) && id; } // (only who has hold of it: marked all together, one still on the way here never took another step, and it stood in the road for minutes)
    if (lead.board) { // (a third waits until the second sits, or has stepped back for it)
      const m = lead.board, dt = Math.min(0.1, (now - m.now) / 1000); m.now = now; for (const [i, n] of list.entries()) { const inFront = (q) => q !== lead && (q.sits?.dz || 0) > (n.sits?.dz || 0) && !q.board?.done; if (i && !n.board && !m.bike.down && there(n) && (i === 1 || list[i - 1].board?.done || list[i - 1].board?.away === 1)) n.inVehicleId = (n.board = hold(n, { rider: m, dz: n.sits?.dz })) && id; const b = n.board; if (!b) continue; if (i) b.lets = list.some(inFront); /* (a child sits between the two: it gets on first) */ b.step(dt); if ((b.sat || b.done) && isTwoWheeler(p.kind) && !/helmet/.test(n.hat || "")) { n.hat = "hat_helmet"; n.bare = false; } /* (as the player: syncPlayerHat) */ const h = b.done && n.to.on /* (none: the vehicle is not drawn now) */ ? { x: n.to.on.x, z: -n.to.on.y } : b.at(b.P.hips); n.x = h.x; n.y = -h.z; n.yaw = b.th + (b.done ? 0 : b.P.yaw * b.side); }
      m.waits = !list.every((n, i) => !i || n.board?.done); if (m.key) L.leaf(id, m.key, m.done ? 0 : m.s, m.share); else L.handled(p, m, dt);
    }
    if (can && list[1] && (lead.board || there(lead)) && !(Math.abs(p.fall || 0) > 0.3)) { const off = leftBehind(list, now); for (const n of off) { L.staysBehind?.(id, n.sits?.dz); n.rides = n.homing = n.to = n.inVehicleId = null; list.splice(list.indexOf(n), 1); } }
    if (list.some((n) => n.to === true) || ((lead.board ? list.every((n) => n.board?.done) : near && (!lead.to.on || lead.shut && now - lead.shut > 8000 /* (no door opens for them: they are in it all the same, as before) */)) && L.rideOn(id, true) === true)) { for (const n of list) world.npcs.delete(n.id); continue; }
    for (const n of list) { const at = n.to; n.homing = at || null; if (at === false) n.rides = null; else if (at && !at.wait && !n.board && Math.hypot(at.x - n.x, at.y - n.y) < 0.4) { n.homing = { x: n.x, y: n.y }; n.yaw = at.h + Math.PI / 2; } else if (at && !n.board) n.homing = roundIt(n, { ...at, p: asIs(S, at.p) }) || at; } // (beside it they stand and wait for the other)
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

/** What is wrong in the street besides its people (social/bubble.js troublesOf): what smokes or burns where it was left, what was knocked away and lies there or goes back in time. */
const aside = (S, d) => [...[...d.lingeringVehs.values()].map(({ st }) => ({ kind: st.health?.stage >= DMG_STAGE.FIRE ? "fire" : "damage", x: st.x, y: st.y })), ...[...(S.phys?.returns?.events || [])].flatMap((e) => [...e.list]).filter((b) => b.size && b.size !== "small").map((b) => { const p = b.at()[0]; return { kind: "damage", x: p[0], y: b.v ? p[2] : -p[2] }; })];
/** The smoke and the flames of a hurt vehicle, from its engine (a car's is ahead, a two-wheeler's under the seat). */
function smoke(S, id, st, dt) {
  const f = VEHICLE_SPECS[st.kind]?.openCabin ? 0 : (hullOf(st)?.[0] || 4) * 0.36;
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
    const now = Date.now(), st = car.st, vh = st.health, wet = driveEv.find((e) => e.type === "river"); if (wet) return intoWater(S, wet);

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
        doBailOut(S, { vx: -Math.sin(st.h) * 5, vy: Math.cos(st.h) * 5, vz: 4.5, riderDamage: 55, hatOff: true }, null);
      }
    }

    if (vh?.stage === DMG_STAGE.FIRE && now - d.lastFireAt > 700) {
      d.lastFireAt = now;
      S.sound?.cue?.("fire");
    }
    if (st.kind === "xuong" && Math.abs(st.v) > 1.0 && Math.random() < 0.04) S.sound?.cue?.("paddle");
    else if (st.dyn?.coasting && Math.random() < 0.03) S.sound?.cue?.("freewheel");
}

const swimEnv = (S) => ({ water: S.world.water, solid: (x, y, r) => !!S.world.solid(x, y, r, null, null, x, y, true), splash: S.world.splash, ladders: (x, y, r) => S.world.ladders?.near(x, y, r) || [] });
function onLivingMove(S, dt) {
    const d = S.livingData;
    if (!d) return undefined;
    syncPlayerHat(S, d); const hat = playerHat(S, d, dt);
    const now = Date.now();
    if (!canPlayerMountVehicle(d)) cancelPendingSequences(S, d);
    if (d.playerRagdoll?.active && Math.hypot(d.playerRagdoll.x - S.px, d.playerRagdoll.y - S.py) > 3) d.playerRagdoll = null; // (set down elsewhere meanwhile, by the map: they do not go back to where they lay)
    if (d.playerRagdoll?.active) {
      const b = d.playerRagdoll, W = S.world, g0 = W?.surface?.(b.x, b.y) ?? 0;
      let alive = stepThrown(d.world, b, S.myId || "me", dt, S.live?.bodySolid || S.world?.block?.hit || null, now);
      const g1 = W?.surface?.(b.x, b.y) ?? 0, wl = W?.water?.(b.x, b.y) ?? null; const doll = b.low != null; if (!doll && g0 - g1 > 0.3) { b.z = (b.z || 0) + g0 - g1; alive = b.active = true; } // (off a quay or a kerb: down as a body falls, not with the ground)
      const low = doll ? b.low : g1 + (b.z || 0); if (wl != null && low <= wl && d.vitals.state !== "ko") { // (thrown into the water: it takes the blow, he swims at once: mode.js)
        d.playerRagdoll = null; d.vitals.state = "ok"; d.vitals.stateMs = d.vitals.dustMs = 0; d.settledRagdollRoll = 0; S.px = b.x; S.py = b.y; S.vel[0] = b.vx; S.vel[1] = b.vy; S.leap = null;
        S.fall = { x: b.x, y: b.y, z: low, v: Math.max(0, -b.vz) }; return undefined;
      }
      d.settledRagdollRoll = b.roll;
      const rx = b.x, ry = b.y, rz = b.z || 0;
      if (!alive) d.playerRagdoll = null;
      return { x: rx, y: ry, z: rz, yaw: S.ph, speed: 0 };
    }
    // out of the water over a quay's edge, as the people of the street do it (social/swim.js), once he swims up to it
    if (S.world?.water && !S.flying) S.world.ladders?.step(S.px, S.py, { ground: S.world.surface, swim: swimEnv(S) }, dt);
    if (!d.climb && S.swim && !S.live?.car && !S.flying && d.vitals.state === "ok" && S.world?.water && Math.hypot(...S.vel) > 0.3) { const plan = climbAhead(S.px, S.py, ...S.vel, S.me.position.y, { ground: S.world.surface, swim: swimEnv(S) }, S.me.userData.char?.spec?.scale || 1); if (plan?.up) plan.up.on = { swims: d, vitals: d.vitals }; if (plan) d.climb = { plan, t: 0, x: S.px, y: S.py, ph: S.ph }; }
    if (d.climb) { level(d.climb, S.world.surface); const { plan, x, y, ph } = d.climb, was = placeAt(plan, d.climb.t), near = (q) => { const k = Math.min(1, d.climb.t / 0.4); return [x + (q.x - x) * k, y + (q.y - y) * k]; }, at = near(was); if (d.vitals.state !== "ok" || S.live?.car || S.flying || Math.hypot(at[0] - S.px, at[1] - S.py) > 0.6) d.climb = null; // (struck, or taken elsewhere)
      else { d.climb.t += dt; drip(d.climb, dt, S.world.splash); const q = placeAt(plan, d.climb.t), [px, py] = near(q), k = Math.min(1, d.climb.t / 0.4); if (d.climb.t >= plan.T) { d.climb = null; S.swim = S._wasSwim = false; S.sink = 0; S.world.setSwimmer?.(null); upFrom(d.vitals, plan); d.settledRagdollRoll = 0; } return { x: px, y: py, z: q.f - S.world.surface(px, py), yaw: ph + wrapYaw(Math.PI - plan.yaw - ph) * k, speed: 0 }; } }
    if (/knockdown|getup/.test(d.vitals.state) && !S.live?.car && (S.world?.water?.(S.px, S.py) ?? -Infinity) - S.world.surface(S.px, S.py) >= 0.4) { // (come to rest over a quay's edge, or moved over it as he gets up: he falls in; he stood on the river's bed in one frame, Cần Thơ)
      d.vitals.state = "ok"; d.vitals.stateMs = d.vitals.dustMs = 0; d.settledRagdollRoll = 0; S.leap = null; S.fall = { x: S.px, y: S.py, z: S.me.position.y, v: 0 }; return undefined;
    }
    if (d.vitals.state === "knockdown" || d.vitals.state === "ko" || d.vitals.state === "getup") {
      return { x: S.px, y: S.py, z: 0, yaw: S.ph, speed: 0 };
    }
    if (d.mountSeq) {
      const m = d.mountSeq, el = now - m.startedAt, back = (S.input?.[1] || 0) < -0.3 || !!S.keys?.has?.("b");
      m.back &&= back; if (back && !m.back) { m.back = true; breaksOff(S, d); if (!d.mountSeq) return undefined; } // (backward breaks it off, if it was not down from the way there; forward and the sides mean: go, as soon as they sit)
      if (m.by) {
        if (!S.live.parked.includes(m.item)) { cancelPendingSequences(S, d); return undefined; }
        if (el >= m.till && !m.hand && !(m.hand = S.live.handsOn(m.item, { from: { x: S.px, y: S.py, yaw: Math.PI - S.ph }, k: m.by, side: m.side, rate: 2.4, quick: true }))) { d.mountSeq = null; return undefined; }
        if (m.hand && !m.hand.rides) { const h = m.hand; h.step(dt); S.live.handled(m.item, h, dt); const p = h.at(h.P.hips); return { x: p.x, y: -p.z, yaw: Math.PI - h.th - h.P.yaw * h.side, speed: 0 }; }
      }
      if (el < m.durMs && !m.hand) {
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
      S.live.getOn(m.item, S.me, { living: true, tail: m.hand });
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
    if (hat) return hat;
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
    d.vitals.helmet = /helmet/.test(S.me?.userData?.char?.hat || "");

    // 1. Gather walkers + nearby vehicles into 40m living bubble
    const list = S.live?.crowd ? S.world.walkers((now / 1000) % 86400) : [];
    const railNpcs = [];
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      if (!w || w.x > 9e4) continue;
      const m = S.live.members?.get(w.i); if (S.live.members && !m) continue; // (no body yet: from the next picture on, and who they are is known then)
      railNpcs.push({ id: `npc_${w.i}`, char: m?.char, slotIdx: w.i, seed: w.i, x: w.x, y: w.y, yaw: w.h + Math.PI / 2, crossing: w.state === "WAIT_CROSS" || w.state === "CROSSING" });
    }
    const railVehs = vehiclesBy(S);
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
    onAccidents(S, now); getsOut(S, d.world, dt); ridesOn(S, d.world, now); talkItOver(d.world, now); hats(S, d, dt);
    const bikes = bikesDown(S);
    const simEv = stepSocialWorld(d.world, {
      id: S.myId || "me", x: S.px, y: S.py, yaw: S.ph, speed, vitals: d.vitals, scale: S.me?.userData.char?.spec?.scale, lies: { yaw: Math.PI - S.ph, roll: d.settledRagdollRoll || 0, to(p) { S.px = p.x; S.py = p.y; S.ph = S.face = Math.PI - p.yaw; } },
      ragdollActive: !!(d.playerRagdoll?.active),
      vehicleId: car?.id || null,
      vehicleKind: car?.st?.kind || null,
      vehicleEnclosed: !!(car && (car.st.kind === "sedan" || car.st.kind === "suv" || car.st.kind === "ambulance" || car.st.kind === "bus")),
      vehicleYaw: car?.st?.h ?? S.ph,
    }, dt, now, { hour: vnHour(clockNow()), weather: { rain }, shelters: d.shelters, switchedVehicle: d.switchedVehicle, playerAttacking, scaleOf: charScale, ground: S.world?.surface, hit: S.world?.block?.hit, parapet: S.world?.parapet, swim: S.world?.water && swimEnv(S), body: S.live?.bodySolid, solid: S.world?.solidFolk, troubles: aside(S, d), service: S.live?.graph?.edges.length ? S.live.service : null, lies: (x, y) => fallenAbout(S, x, y), bikes: [...bikes, ...trafficBy(S, d.world.npcs.values())], roadNear, road: (x, y) => (S.world?.space?.clear(x, y) ?? 1) < -0.1 });
    S.world?.setLying?.([...downDiscs(d.world, { x: S.px, y: S.py, yaw: S.ph, vitals: d.vitals, lies: { yaw: Math.PI - S.ph } }), ...bikes, ...(S.live?.ajar?.() || [])]); // (and round a door that stands open; the walkers on their way go round whoever and whatever lies there; after the step: who has just got up was led off his own place for a picture, as if he still lay on it)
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
        if (ev.byPlayer) S.live?.hitPerson?.();
        if (ev.speed >= 4.5) S.sound?.cue?.("kick");
      } else if (ev.type === "player_hurt") {
        cancelPendingSequences(S, d);
        const rode = !!S.live?.car; if (rode) S.live.eject(S.me);
        if ((ev.kx || ev.ky || ev.kz) && ev.applied) {
          d.vitals.hitDir = throwPlayer(S, ev.kx || 0, ev.ky || 0, ev.kz || 2.5, 0.3).dir; if (rode && d.playerRagdoll) d.playerRagdoll.seat = true;
        }
        syncPlayerHat(S, d);
        S.hitStop?.(48);
        S.shake?.(0.24, 280);
        S.sound?.cue?.("bonk");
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
          const at = [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9].map((k) => [(out?.st?.x ?? S.px) + lx * 1.45 + ly * k, (out?.st?.y ?? S.py) + ly * 1.45 - lx * k]).find(([x, y]) => !S.world.block.hit?.(x, y, 0.35) && !S.world.bodyAt?.(x, y, 0.3) && Math.hypot(x - ev.x, y - ev.y) > 0.6); // (beside who pulls, not in them)
          if (at) { S.px = at[0]; S.py = at[1]; }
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
        newHat(S, d);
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
    if (S.live?.fare?.()) d.world.npcs.delete(FARE);
    d.npcOverrides.clear();
    const seenDyn = new Set();
    const seenUmb = new Set();
    for (const npc of d.world.npcs.values()) {
      if (npc.within && !npc.board) continue; // (still drawn in the seat: live.js inside)
      const surfY = S.world.surface(npc.x, npc.y);
      const isDown = npc.vitals.state === "knockdown" || npc.vitals.state === "ko";
      const isGetup = npc.vitals.state === "getup";
      const getupT = getupOf(npc.vitals);
      const hitDt = now - (npc.vitals.lastHitAt || -Infinity);
      const hitT = !isDown && !isGetup && hitDt >= 0 && hitDt < 450 ? hitDt / 450 : 0;
      const punchT = npc.attack ? Math.max(0.01, Math.min(0.99, (now - npc.attack.startedAt) / Math.max(1, npc.attack.durationMs))) : 0;
      const punchStep = npc.attack?.step ?? 0;
      const spd = npc.actualSpeed ?? 0;
      const act = npc.intent?.action;
      let npcAction = null; const pick = fetching(npc)?.k != null ? fetching(npc) : null;
      if (pick) npcAction = "pick";
      else if (act === "flee" || act === "dodge_horn") npcAction = "flee";
      else if (act === "call_police" && spd < 0.2) npcAction = "call_police";
      else if (act === "gawk_crowd" && spd < 0.2) npcAction = "gawk_crowd";
      else if (act === "morning_exercise" && spd < 0.25) npcAction = "morning_exercise";
      else if (npc.dispatchedOfficer && !punchT && !isDown) npcAction = spd < 0.8 ? "police_halt" : null;
      else if (npc.npcAction) npcAction = npc.npcAction;
      else if (spd < 0.2 && dusts(npc.vitals)) npcAction = "dust";

      const wantUmb = !!((npc.intent?.umbrella || npc.load?.fetch && npc.load.id === UMBRELLA) /* (while they take it up they mean to hold it) */ && rain >= 0.2 && !isDown && !npc.profile?.isOfficer && !(npc.load?.bare && npc.load.id === UMBRELLA));
      const lookPeer = npc.looks ? { ...npc.looks, z: 0.8 } /* (what comes along the road they want to step on to) */ : (act === "chat_peer" || act === "gawk_crowd") ? npc.intent?.targetPos : (npc.rides && npc.to?.x != null && !npc.board && spd < 0.2 && npc.vitals.state === "ok") ? { x: npc.to.x, y: npc.to.y, z: 0.5 } /* (they look at the bike they wait for, which lies there) */ : (Math.hypot(S.px - npc.x, S.py - npc.y) < 6 && !isDown ? { x: S.px, y: S.py } : null);
      const lookTarget = lookPeer ? { x: lookPeer.x, y: S.world.surface(lookPeer.x, lookPeer.y) + (lookPeer.z ?? 1.45), z: -lookPeer.y } : null;
      const living = {
        punchT,
        punchStep,
        hitT,
        hitDir: npc.vitals.hitDir || "front",
        knockdown: npc.vitals.state === "knockdown",
        ko: npc.vitals.state === "ko",
        getupT, rise: npc.vitals.rise, dustT: dustOf(npc.vitals),
        ragdollRoll: d.world.ragdolls.get(npc.id)?.roll ?? npc.ragdollRoll ?? 0,
        dizzy: (npc.vitals.dizzyMs || 0) > 0, limp: npc.vitals.limpMs > 0,
        id: npc.id,
        hatOff: !!npc.bare, loadOff: npc.load?.bare ? npc.load.id : null, pickT: pick ? pick.k : null, pickAs: pick && pick !== npc.fetch ? (npc.load.parts.length > 1 ? "pole" : "hand") : null,
        umbrella: wantUmb,
        lookTarget,
        npcAction,
        stoolGesture: npc.stoolGesture || null,
        chatPhase: npc.chatPhase || 0,
        speed: spd,
      };
      const m = npc.board, on = m?.done ? npc.to?.on : null, sat = npc.sat && (npc.sat.left -= dt) > 0 && !S.phys?.dolls?.has(d.world.ragdolls.get(npc.id)) ? npc.sat : null;
      if (m && !m.done) living.mount = m; if (sat) living.knockdown = false;
      if (npc.swims?.climb) living.climb = npc.swims.climb;
      const clip = npc.swims && !npc.swims.climb && npc.swims.f < npc.swims.wl - 0.6 ? "swim" : sat ? sat.clip : on ? on.clip : m || isDown || isGetup ? "idle" : (act === "chat_peer" && spd < 0.15) ? "talk" : null;
      const baton = !!(npc.dispatchedOfficer);
      const ragZ = npc.swims ? npc.swims.f - surfY : d.world.ragdolls.get(npc.id)?.z || 0;

      let yaw = npc.yaw; if (npc.load?.bare) npc.poleYaw = yaw; else if (/ganh/.test(npc.char || S.live?.members.get(+npc.id.slice(4))?.char || "")) { // (a pole on the shoulder reaches 1 m before them and behind them: they talk standing side-on, and turn round so that it goes through nobody and no trunk)
        const near = [], from = npc.poleYaw ?? yaw, off = Math.atan2(Math.sin(yaw - from), Math.cos(yaw - from)); if (spd >= 0.2 || npc.vitals.state !== "ok" || npc.fetch) npc.poleYaw = from + Math.max(-8 * dt, Math.min(8 * dt, off));
        else { for (const o of d.world.npcs.values()) if (o !== npc && !o.inVehicleId && Math.hypot(o.x - npc.x, o.y - npc.y) < 1.4) near.push([o.x, o.y]); if (!car && Math.hypot(S.px - npc.x, S.py - npc.y) < 1.4) near.push([S.px, S.py]); npc.poleYaw = near.length || Math.abs(off) > 0.01 ? poleHeading(npc.x, npc.y, from, yaw, near, (x, y) => S.world.solid(x, y, 0.2), 2 * dt) : yaw; }
        npc.poleTurn = Math.abs(Math.sin((npc.poleYaw - yaw) / 2)) > 0.005; yaw = npc.poleYaw;
      }
      if (npc.dynamic) {
        seenDyn.add(npc.id);
        d.activeDynIds.add(npc.id);
        S.live?.upsertDynamicNpc?.(npc.id, { asRode: !!npc.sits,
          char: npc.char || "man",
          paints: npc.paints,
          hat: npc.hat, hatCol: npc.hatCol, mask: npc.mask, face: npc.face,
          x: npc.x,
          y: npc.y,
          z: sat ? sat.z : on ? on.z : ragZ,
          yaw: sat ? sat.yaw : yaw,
          speed: m ? 0 : spd,
          clip,
          baton,
          living,
        });
      } else {
        const activeOverride = npc.swims || npc.vitals.state !== "ok" || npc.vitals.dustMs > 0 || !!npc.homing || npc.vitals.limpMs > 0 || !!npc.bare || !!npc.load?.bare || (act && act !== "routine") || !!npc.npcAction || npc.attack || hitT > 0 || getupT > 0 || wantUmb || npc.poleTurn;
        if (activeOverride) {
          d.npcOverrides.set(npc.id, {
            x: npc.x, y: npc.y, z: ragZ, yaw, speed: spd, clip, priority: true, baton, living,
            held: !!npc.swims || npc.vitals.state !== "ok" || npc.vitals.dustMs > 0 || !!npc.homing || !!npc.attack || !!(act && act !== "routine"), // (not where they are drawn along their way: an umbrella, a limp)
          });
        }
      }
      if (wantUmb) {
        const uCol = UMBRELLA_COLORS[Math.abs(npc.seed | 0) % UMBRELLA_COLORS.length];
        d.fx?.setUmbrella(npc.id, npc.x, surfY, -npc.y, npc.yaw, uCol, true);
        seenUmb.add(npc.id);
        d.umbrellaIds.add(npc.id);
      }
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

    // 6. hubs3d beacon update, vehicle smoke/fire FX & pose overlay for pose.js
    const pg = S.world.surface(S.px, S.py);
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
    const pGetupT = getupOf(d.vitals);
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
      mount: d.mountSeq?.hand || (car?.tail && !car.tail.after ? car.tail : null),
      climb: d.climb || null,
      hijackPhase: d.activeHijack?.phase || null,
      hijackT: d.activeHijack?.t || 0,
      punchT,
      punchStep: d.punchStep,
      block: d.vitals.blockActive,
      hitT: pHitT,
      hitDir: d.vitals.hitDir || "front",
      knockdown: d.vitals.state === "knockdown",
      ko: d.vitals.state === "ko",
      getupT: pGetupT, rise: d.vitals.rise, dustT: dustOf(d.vitals),
      ragdollRoll: pRagRoll,
      dizzy: (d.vitals.dizzyMs || 0) > 0, limp: d.vitals.limpMs > 0,
      npcAction: (!car && (d.eatLeftMs > 0 || d.eatUntil > now)) ? (d.eatStool ? "sit_stool" : "eat_meal") : !car && !punchT && !S.keys?.size && dusts(d.vitals) ? "dust" : d.fetch?.k != null ? "pick" : null, pickT: d.fetch?.k ?? null,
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
      down: d.vitals.state === "ko" ? t("You are hurt: help is on the way") : d.vitals.state === "knockdown" || d.vitals.state === "getup" ? t("You fell: getting up…") : "",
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
    if (d.mountSeq) return { kind: "borrow", p: d.mountSeq.item, key: "use", prompt: t("Let go of it"), use: () => doBorrowOrBail(S) };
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
      const res = applyDamage(d.vitals, {
        dmg: m.dmg, knockback: Math.hypot(m.kx || 0, m.ky || 0),
        forceKnockdown: m.state === "knockdown" || m.state === "ko",
        fromBlast: !!m.blast, sootMs: m.soot ? 10000 : 0, hatOff: !!m.hatOff,
      }, Date.now());
      d.vitals.hp = m.hp;
      if (m.state === "ko") d.vitals.state = "ko";
      if ((m.kx || m.ky) && res.applied) {
        const seat = !!(S.live?.car && (m.blast || m.ram)); if (seat) S.live.eject(S.me);
        d.playerRagdoll = Object.assign(createRagdollBody({ x: S.px, y: S.py, z: 0.4, vx: m.kx || 0, vy: m.ky || 0, vz: m.blast ? 4.5 : 2.5, over: m.over }), { seat });
      }
      if (!canPlayerMountVehicle(d)) cancelPendingSequences(S, d);
      syncPlayerHat(S, d);
      S.sound?.cue?.(m.blast ? "explode" : "kick");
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
  d.ladders?.dispose();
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
  exit: onExit,
});
