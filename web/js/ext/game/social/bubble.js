// 40m Living Simulation Bubble (Promote / Demote orchestrator) tying together traits, stimulus bus,
// comedic melee combat, inertial bike falls, vehicle explosions, street food healing, and the traffic police's reminders.
// Pure JS facade ready for 3D mode.js wiring in Phase 2.
import { createDriveState, specOf } from "../drive/specs.js";
import { createVehicleHealth, resolveVehicleImpact, computeBlastEffects, DMG_STAGE } from "../drive/damage.js";
import { BODY, RIDER_KG, PUSH_V, boxDist, pedThrow } from "../drive/crash.js";
import { goneAt, lying, partAt, planRise, riseAt } from "../rise.js";
import { ageOf, own, paceFor, PACE, restMs, riseMs } from "../people/pace.js";
import { heightOf, kgOf, stepOf } from "./weight.js";
import { deriveSocialProfile, isChild } from "./traits.js";
import { createStimulusBus, STIMULI } from "./stimulus.js";
import { fitting, inWeather, pickChatter, roleChatterKey } from "./chatter.js";
import { meetsWater, stepSwim } from "./swim.js";
import { createVitals, applyDamage, startMelee, stepVitals, getupOf, stepRagdollSlide, throwBody, healAtStall, reviveAtHospital, createRagdollBody, MELEE_MOVES } from "./combat.js";
import { breach, clearReminders, createReminders, stepReminders } from "./reminders.js";
import { evaluateNpcDecision } from "./brain.js";
import { createReputationState, recordSocialAction } from "./reputation.js";
import {
  createPursuitState, stepPursuit, nearestRoadPoint, computeSirenState, computeBeaconState, buildDismountPositions,
} from "./pursuit.js";
import { createEmsState, stepEms, getEmsSirenState } from "./ems.js";
import { footSearch, planner } from "./foot.js";
import { fetching, missing } from "./hats.js";
export { getEmsSirenState };

export const PROMOTE_R = 40;
export const DEMOTE_R = 55;
export const MID_R = 90;
export const MAX_ACTIVE_NPCS = 36;
export const MAX_ACTIVE_VEHICLES = 18;
export const PLAYER_SPAWN_MIN_M = 1.25;
export const PLAYER_STAND_MIN_M = 0.85;
export const RIDER_FEAR_M = 15; // (one of three distances of fear of fire, three on purpose: each reacts to where they stand. The owner of the vehicle stays in sight of it: 15 m; who stands round it runs from 18 m, drive/damage.js FIRE_PANIC_RADIUS_M; who may still notice the smoke: 22 m, social/stimulus.js. owner's ladder, 2026-12-28: so far from their vehicle whoever was knocked off it backs away from a bang or a fire, and no farther)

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

/** Pick a contextual Vietnamese dialogue string from DIALOGUE_POOLS by pool key, profile region, and seed. wet: it rains. */
export function pickDialogue(kind, profile = {}, seed = 0, wet = false) {
  const bucket = DIALOGUE_POOLS[kind];
  if (!bucket) return "";
  const reg = profile?.region && bucket[profile.region] ? profile.region : "north";
  const lines = inWeather(bucket[reg], wet);
  return lines[Math.abs(seed | 0) % lines.length] || "";
}

const SMOKES = 1, BURNS = 3; // (damage.js DMG_STAGE)
/** What is wrong in the street now (chatter.js TROUBLE): who is down, hurt or getting up, what burns, smokes, lies about (more: what the caller knows of) or was just hit, and whom the police have stopped. */
export function troublesOf(world, player, now, more = []) {
  const out = [...more], hurt = (n) => n.vitals && (n.vitals.state !== "ok" || n.vitals.dustMs > 0 || n.vitals.dizzyMs > 0 || n.vitals.limpMs > 0), add = (kind, o, id = null) => out.push({ kind, x: o.x, y: o.y, id });
  for (const n of [player, ...world.npcs.values()]) { if (hurt(n) || n.crewOf) add("hurt", n, n.id); else if (n.rides) add("damage", n); if (n.dispatchedOfficer) add("police", n); } // (crewOf: the ambulance's, at work; rides: on the way back to the vehicle they fell off)
  for (const v of world.vehicles.values()) { const s = v.health?.exploded ? BURNS : v.health?.stage || 0; if (s >= SMOKES) add(s >= BURNS ? "fire" : "damage", v); }
  for (const e of world.bus.all(now)) { const k = /EXPLOSION|FIRE_WARNING/.test(e.type) ? "fire" : /VEHICLE_IMPACT|PUNCH/.test(e.type) ? "damage" : null; if (k) add(k, e); }
  return out;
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
    reminders: createReminders(),
    reputation: createReputationState(),
    ragdolls: new Map(),
    pendingEvents: [],
    lastCleanupAt: 0,
    lastWitnessReportAt: -Infinity,
  };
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

/** How a (who lies there, seen under yaw) gets up; the old take longer. Nobody stands up into a wall, a vehicle or somebody else (what they lie against already they may leave: solid's and body's last two). */
/** The ground covered by the others who lie or get up near a: two who fell off one motorbike lay in each other and got up through each other. */
const othersDown = (a, all, far = 2.5) => all.flatMap((b) => (b === a || !/knockdown|getup|ko/.test(b.vitals?.state) || Math.hypot(b.x - a.x, b.y - a.y) > far ? [] : b.vitals.rise ? [...b.vitals.rise.lain, [b.vitals.rise.x, b.vitals.rise.y, 0.25], ...wayOut(b)] : lying(b.x, b.y, (b.lies?.yaw ?? b.yaw) + (b.vitals.hitDir === "back" ? 0 : Math.PI), b.scale || 1)).map(([x, y, r]) => [x, y, r, b.vitals.rise ? 2 : 1]));
/** The ground covered by everybody who lies or gets up, and by who stands there after a fall (the walkers on their way the world knows itself: walkerAt): who walks goes round them (stepSocialWorld env.down, systems/walkers.js). → [[x, y, r, who (what they ride)], …] */
export const downDiscs = (world, player = null) => { const all = [...world.npcs.values()]; return [...othersDown({ x: 0, y: 0 }, player ? [...all, player] : all, Infinity), ...all.filter((n) => n.dynamic && n.vitals.state === "ok" && !n.inVehicleId && !n.board).map((n) => [n.x, n.y, 0.12, 0, n.rides])]; };
/** Whether a step of n to (x, y) goes on to somebody there; from where they stand already they may leave; two of one vehicle stand close beside it. */
const OWN = 0.15; // m: how near one's own lying two-wheeler one walks (where it is taken up is 0.28 m from it); in it nobody stands
const onto = (n, x, y, r, env) => !!env.down?.some(([X, Y, R, , rides, bike]) => { const d = Math.hypot(X - x, Y - y), own = rides && rides === n.rides; return d < R + (own ? Math.min(r, OWN) : r) && !(own && !bike) && d < Math.hypot(X - n.x, Y - n.y) - 1e-6; });
/** Where one who pushes themselves clear lies now, and all the way to where they get up. */
const wayOut = (b) => { const p = b.vitals.rise; if (!p.out || getupOf(b.vitals) >= p.out[2]) return []; const i0 = partAt(p, getupOf(b.vitals)), n = Math.ceil(Math.hypot(p.out[0], p.out[1], p.out[6]?.[0] || 0, p.out[6]?.[1] || 0) * (1 - i0) / 0.3) || 1; return Array.from({ length: n }, (_, k) => goneAt(p, i0 + ((1 - i0) * k) / n)).flatMap(([x, y]) => p.lain.map(([a, b, r]) => [a - p.out[0] + x, b - p.out[1] + y, r])); };
const riseOf = (a, yaw, roll, env, all = []) => { const p = planRise({ x: a.x, y: a.y, yaw, roll, fore: a.vitals.hitDir === "back", across: a.vitals.across, id: a.id, hard: ageOf(a) === "old" ? 1 : a.vitals.hard, ms: riseMs(a, a.vitals.hard), scale: a.scale || env.scaleOf?.(a.char) || 1, ground: env.ground || null, lies: [...(env.lies?.(a.x, a.y) || []).map(([x, y, r]) => [x, y, r]) /* (things: physics/street.js marks a bike that lies still in the fourth place, where rise.js reads a person: they waited for it to get up) */, ...othersDown(a, all)], wall: (x, y) => !!(env.hit?.(x, y, 0.1) || env.parapet?.(x, y, 0.1)), free: (x, y) => !(env.hit?.(x, y, 0.25) || env.solid?.(x, y, 0.25, null, null, a.x, a.y) || env.body?.(x, y, 0.25, 0, a.x, a.y) || (env.obst && isObstHit(env.obst, x, y, 0.25))) }); if (p) { a.vitals.over = p.over || 0; if (all.some((b) => b !== a && b.vitals?.state === "knockdown" && b.vitals.over != null && b.vitals.over < p.over - 0.01 && Math.hypot(b.x - a.x, b.y - a.y) < 2.5)) p.wait += 1500; } return p; }; // (whoever has the freest way begins)
/** One step of the state of a; while they get up their place goes gently from where they lay to where they will stand. → what stepVitals says */
function stepRise(a, dt, down, rise, to) { const w = a.vitals; if (w.fresh) { w.fresh = false; w.falls = (w.falls || 0) + 1; w.stateMs = w.restMs = restMs(a, w.hard, w.falls, a.lies ? 0 : undefined); w.dustK = 0.5 + 0.5 * own(a.id, 11); } let p0 = a.vitals.rise; if (p0) { const q = riseAt(p0, getupOf(a.vitals)); if (Math.hypot(a.x - q.x, a.y - q.y) > 2) { p0 = a.vitals.rise = null; a.vitals.stateMs = 0; } } /* (taken elsewhere meanwhile, by the map or the clinic: they stand there, and are not drawn back) */ const r = stepVitals(a.vitals, dt, { ragdollActive: !!down, stopped: !!down && Math.hypot(down.vx, down.vy) < 0.6, rise }), p = a.vitals.rise || p0; if (p && !down && /^(getup|ok)$/.test(a.vitals.state)) to({ ...riseAt(p, a.vitals.rise ? getupOf(a.vitals) : 1), yaw: p.yaw }); return r; }
function moveNpcAvoidingWalls(npc, dx, dy, speed, dt, hitOrEnv) {
  const dist = Math.hypot(dx, dy);
  if (dist <= 1e-4) return false;
  // no way on: they stand a while and try again, they do not tread on the spot from one side to the other
  const g = (npc.going ||= { x: npc.x, y: npc.y, t: 0, rest: 0 }); if (g.rest > 0) { g.rest -= dt; return false; } g.t += dt;
  if (Math.hypot(npc.x - g.x, npc.y - g.y) > 0.25) Object.assign(g, { x: npc.x, y: npc.y, t: 0 }); else if (g.t > 0.6 && dist > 0.3) { Object.assign(g, { x: npc.x, y: npc.y, t: 0, rest: 1.2 }); return false; }
  const step = Math.min(dist, speed * dt);
  const ux = dx / dist, uy = dy / dist;
  const env = typeof hitOrEnv === "function" ? { hit: hitOrEnv } : (hitOrEnv || {});
  const room = isEnvBlocked(npc.x, npc.y, 0.35, env) ? 0.1 : 0.35; // (one who stands closer to a thing than that still gets away from it)
  // on the footway they stay on it, whatever they run from or to (Law 36/2024/QH15 art. 30); the police go where their work is
  const kerb = env.road && !npc.rides /* (their vehicle stands on the carriageway) */ && !fetching(npc) /* (their hat lies out there: a few steps, and back) */ && !npc.dispatchedOfficer && !npc.crewOf && !npc.profile?.isOfficer && !env.road(npc.x, npc.y);
  const can = (x, y) => !isEnvBlocked(x, y, room, env) && !onto(npc, x, y, room, env) && !(kerb && env.road(x, y));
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

const SHUTS = 30; // (some 40 s without a way, as ridesOn GIVE_UP: at 13 s the others were still about their own bikes, and it stood there without anybody, after all of live.js blocked() was tried (3 s they pull it, 5 s the other side, 10 s from where they are): a rider lets the vehicle go, time takes it back: physics/others.js)
const plans = planner(); // (one allowance of questions a frame for all who look for their way: on a full street a search that asked the world at once held a picture for 0.7 s)
/** Back to where they belong (T: their vehicle, their way, their hat): straight on where it is free, else round what stands there; where there is no way they stand and wait, and look again after a while. */
function walkTo(npc, T, speed, dt, env, now) {
  const W = npc.way, d = Math.hypot(T.x - npc.x, T.y - npc.y); if (d < 0.02) { npc.way = null; return; }
  const room = isEnvBlocked(npc.x, npc.y, 0.35, env) ? 0.1 : 0.35, kerb = env.road && !npc.rides && !fetching(npc) && !npc.crewOf && !env.road(npc.x, npc.y), no = (x, y, more = 0) => isEnvBlocked(x, y, room + more, env) || onto(npc, x, y, room + more, env) || kerb && env.road(x, y); // (as moveNpcAvoidingWalls)
  if (!W || Math.hypot(W.x - T.x, W.y - T.y) > (W.search ? 2 : 0.3) || W.shut && now - W.asked > 1200) npc.way = { x: T.x, y: T.y, asked: now, shut: false, list: [], wide: W?.shut && W.wide || isEnvBlocked(npc.x, npc.y, room + 0.12, env) ? 0 : 0.12 /* (the way is planned a little wider than they are: footWay looks every 25 cm only, and one planned with nothing to spare grazed a wheel after the first step, for ever; every other time without, for a narrow gap) */, search: footSearch(npc.x, npc.y, T.x, T.y, 900) };
  if (!plans.ask(npc, npc.way, (x, y) => no(x, y, npc.way.wide))) return; // (they stand and think)
  const w = npc.way, L = w.list; if (w.shut) return; while (L.length && Math.hypot(L[0].x - npc.x, L[0].y - npc.y) < 0.02) L.shift();
  const p = L[0], e = p && Math.hypot(p.x - npc.x, p.y - npc.y), k = p && Math.min(1, (speed * dt) / e), x = p && npc.x + (p.x - npc.x) * k, y = p && npc.y + (p.y - npc.y) * k;
  if (!p || no(x, y)) { w.shut = true; w.asked = now; if (npc.rides && !env.down?.some(([X, Y, , who]) => who && Math.hypot(X - T.x, Y - T.y) < 2.5) /* (while somebody lies there or gets up they wait: that ends by itself) */ && (npc.shuts = (npc.shuts || 0) + 1) > SHUTS) { npc.left = npc.rides; npc.rides = npc.homing = null; npc.shuts = 0; } return; } // (something has come into the way since, or this is as near as they get)
  npc.yaw = Math.atan2(p.y - npc.y, p.x - npc.x) + Math.PI / 2; npc.x = x; npc.y = y; npc.shuts = 0;
}

/** Nothing stands on the straight line of the next 8 m from npc to T. */
const straight = (npc, T, env) => { const d = Math.hypot(T.x - npc.x, T.y - npc.y), m = Math.min(d - 1.3, 8); for (let k = 0.4; k < m; k += 0.4) { const x = npc.x + ((T.x - npc.x) * k) / d, y = npc.y + ((T.y - npc.y) * k) / d; if (isEnvBlocked(x, y, 0.35, env) || onto(npc, x, y, 0.35, env)) return false; } return true; };
/** The ambulance's crew: to npc.crewTo by a way round what stands between, asked anew when the goal moves or they get no farther; there they look at whom they came for. */
function stepCrew(npc, dt, env, now, T = npc.crewTo, speed = 2.6) {
  const W = npc.crewWay, d = Math.hypot(T.x - npc.x, T.y - npc.y);
  if (d < 0.35) { npc.crewWay = null; if (T.at) npc.yaw = Math.atan2(T.at.y - npc.y, T.at.x - npc.x) + Math.PI / 2; return; }
  if (!W || Math.hypot(W.x - T.x, W.y - T.y) > (W.search ? 2 : 0.5) || !W.search && now - W.moved > 700 && now - W.asked > 1500) npc.crewWay = { x: T.x, y: T.y, asked: now, moved: now, list: [], search: footSearch(npc.x, npc.y, T.x, T.y) };
  if (npc.crewWay.search) { if (!plans.ask(npc, npc.crewWay, (x, y) => isEnvBlocked(x, y, 0.35, env) || onto(npc, x, y, 0.35, env))) return; npc.crewWay.asked = npc.crewWay.moved = now; }
  const L = npc.crewWay.list; while (L.length > 1 && Math.hypot(L[0].x - npc.x, L[0].y - npc.y) < 0.15) L.shift();
  const p = L[0]; if (p && moveNpcAvoidingWalls(npc, p.x - npc.x, p.y - npc.y, speed, dt, env)) npc.crewWay.moved = now;
}
function isProtectedFromDemote(npc, now) {
  if (!npc) return false;
  if (npc.swims || npc.vitals?.state !== "ok" || (npc.vitals?.dizzyMs || 0) > 0 || (npc.vitals?.sootMs || 0) > 0) return true;
  if (npc.intent?.urgent || npc.commitUntil > now || npc.crewOf) return true;
  if (npc.profile?.isOfficer && (npc.chasing || npc.dispatchedOfficer)) return true;
  return false;
}

/** A thrown body meets the people in its way: each its share of the speed by what they weigh, and a hard blow knocks them
 *  down too. */
function bodyMeetsPeople(world, body, selfId, now) {
  const v = Math.hypot(body.vx, body.vy);
  if (v < 1.5 || body.z > 1.5) return;
  const kg = kgOf(heightOf(world.npcs.get(selfId)));
  for (const n of world.npcs.values()) {
    if (n.id === selfId || n.vitals.state !== "ok" || n.inVehicleId || world.ragdolls.has(n.id)) continue;
    const dx = n.x - body.x, dy = n.y - body.y, d = Math.hypot(dx, dy) || 1, along = (body.vx * dx + body.vy * dy) / d;
    if (d > 0.6 || along <= 0.5) continue;
    const its = kgOf(heightOf(n)), dv = (along * kg) / (kg + its), px = (dx / d) * dv, py = (dy / d) * dv;
    body.vx -= (px * its) / kg; body.vy -= (py * its) / kg;
    const hard = stepOf(dv, heightOf(n), n.profile?.old) > 2, f = throwBody({ x: n.x, y: n.y, z: 0.05, vx: px, vy: py, vz: 0.8, h: n.yaw - Math.PI / 2 });
    applyDamage(n.vitals, { dmg: Math.round(along), dv, height: heightOf(n), old: n.profile?.old, hatOff: hard, dir: f.dir }, now);
    if (hard) { n.yaw = f.h + Math.PI / 2; world.ragdolls.set(n.id, f.body); }
  }
}
/** What a blow costs in health: by how much it changed their own speed (m/s), so by the weight that struck them too; the same for everybody. */
const hurtBy = (dv) => Math.min(85, Math.round(dv * 4.2));
/** A blow sends npc off at t {vx, vy, vz} (m/s, what it changed their speed by): they sway, stagger, fall or fly by that and
 *  their own body (weight.js). actorId: whose blow. → the step 0..4. */
export function strikeNpc(world, npc, t, hurt = {}, actorId = null, now = 0) {
  const dv = Math.hypot(t.vx, t.vy), height = heightOf(npc), step = stepOf(dv, height, npc.profile?.old), f = throwBody({ x: npc.x, y: npc.y, z: 0.3, ...t, h: npc.yaw - Math.PI / 2 });
  applyDamage(npc.vitals, { dmg: hurtBy(dv), ...hurt, dv, height, old: npc.profile?.old, dir: f.dir }, now);
  npc.attack = null;
  if (step > 2) { npc.yaw = f.h + Math.PI / 2; world.ragdolls.set(npc.id, f.body); }
  world.bus.emit({ type: STIMULI.VEHICLE_IMPACT, x: npc.x, y: npc.y, actorId, targetId: npc.id, severity: 0.9 }, now);
  return step;
}
/** One step of the thrown body of selfId (the player's own: features/living.js): the ground, the solids hit() knows
 *  (stepRagdollSlide) and the people in its way. → true while it moves. */
export function stepThrown(world, body, selfId, dt, hit, now) {
  bodyMeetsPeople(world, body, selfId, now);
  return stepRagdollSlide(body, dt, body.off && hit ? (...a) => hit(...a, body.off) : hit); // (off: the vehicle they came off flies on before them and is not in their way: the passenger stopped dead at it over the quay's edge, and never fell into the river)
}

/** Register a pulled-out traffic driver directly into world.npcs & ragdolls so they visibly tumble, get up, and react. */
export function registerEjectedDriver(world, {
  id, x, y, yaw = 0, char = "rider", paints = ["#3b5a7a", "#2f3a4f"], hat = null,
  profile = null, reaction = "gawk_crowd", pushX = 2.5, pushY = 0, now = 0,
  playerPos = null, hit = null, solid = null, obst = null, thrown = null,
} = {}) {
  if (!world || !id) return null;
  const seed = Math.abs([...String(id)].reduce((h, c) => ((h * 31 + c.charCodeAt(0)) | 0), 7));
  const pPos = playerPos || world.lastPlayerPos || null;
  const clear = thrown ? { x, y } : findClearSpotNear(x, y, 0.4, { hit, solid, obst }, pPos, PLAYER_SPAWN_MIN_M, seed, 3.0);
  const sx = clear ? clear.x : x;
  const sy = clear ? clear.y : y;
  const prof = profile || deriveSocialProfile(id, { region: world.region || "south", char });
  const vitals = createVitals({ maxHp: 90, helmet: /helmet/.test(hat || "") });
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
      action: reaction || "gawk_crowd",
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
    const f = throwBody({ x, y, h: yaw - Math.PI / 2, ...thrown }); f.body.off = thrown.off;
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
    const npc = world.npcs.get(n.id); if (npc) npc.crossing = !!n.crossing;
    if (npc && !npc.dynamic && !npc.swims && npc.vitals.state === "ok" && (!npc.intent || npc.intent.action === "routine") && !world.ragdolls.has(n.id) && !npc.dispatchedOfficer) {
      if (npc.vitals.dustMs > 0 || fetching(npc)) { npc.homing = { x: npc.x, y: npc.y }; continue; } // (up again: they brush the dust off and look round before they go on)
      npc.homing = Math.hypot(n.x - npc.x, n.y - npc.y) > (npc.homing ? 0.25 : 0.8) ? { x: n.x, y: n.y } : null; // (thrown or run off its way: it walks back to it, stepSocialWorld)
      if (npc.homing) continue;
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
    const profile = deriveSocialProfile(n.persona || n.id, { region: world.region, roleOverride: n.role, char: n.char });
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

  // Continuously keep the AI traffic vehicles synced with sim positions & types
  for (const v of railVehicles) {
    const veh = world.vehicles.get(v.id);
    if (veh && (veh.controller === "ai" || v.moved)) {
      veh.x = v.x;
      veh.y = v.y;
      veh.h = v.h ?? veh.h;
      veh.L = v.L; veh.W = v.W; veh.kg = v.kg;
      if (v.kind && v.kind !== veh.kind) {
        veh.kind = v.kind;
        veh.r = specOf(v.kind).r;
      }
      if (v.health) { veh.health = v.health; veh.theirs = true; } else if (veh.theirs) { veh.health = createVehicleHealth(veh.kind); veh.theirs = false; } // (its own health is gone again: time made it whole; kept, its fire would warn everybody off for good)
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
      L: v.L, W: v.W, kg: v.kg, // (its own size and weight, when it is known better than by its kind: social/traffic.js)
      r: specOf(kind).r,
      controller: v.controller || (v.driverId ? "ai" : "empty"),
      driverId: v.driverId || null,
      locked: !!v.locked,
      drive,
      health: v.health || createVehicleHealth(kind),
      arguingUntil: 0,
    };
    world.vehicles.set(veh.id, veh);
    promotedVehs.push(veh.id);
  }

  // Demote calm entities past DEMOTE_R (55m hysteresis avoids thrashing)
  const demotedNpcs = [];
  for (const [id, npc] of world.npcs) {
    const d = Math.hypot(npc.x - player.x, npc.y - player.y);
    if (npc.dispatchedOfficer && world.reminders?.calling && d <= DEMOTE_R + 25) continue;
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

/** Execute player's melee swing inside the living bubble, applying hits and stimuli. */
export function triggerPlayerMelee(world, player, now = 0) {
  const move = startMelee(player.vitals, now);
  if (!move) return { struck: false, reason: "cooldown_or_stamina" };

  const hits = [];
  const fx = Math.sin(player.yaw || 0);
  const fy = Math.cos(player.yaw || 0);

  for (const npc of world.npcs.values()) {
    if (npc.vitals.state === "ko" || isChild(npc)) continue; // (no blow lands on a child)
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
      recordSocialAction(world.reputation, "assault", now);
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
 * - The traffic police's reminder & "115" hospital revival
 */
export function stepSocialWorld(world, player, dt = 0.016, now = 0, env = {}) {
  const events = []; plans.begin(); { const down = [...downDiscs(world, player), ...(env.bikes || [])]; if (down.length) env = { ...env, down }; }
  world.lastPlayerPos = { x: player.x, y: player.y };
  const allNpcs = [...world.npcs.values()];
  const allVehs = [...world.vehicles.values()];

  // 1. Step vehicle burn timers, stalls & explosions
  for (const veh of allVehs) {
    const h = veh.health, hEv = h.exploded && !h.blasted ? [{ type: "explode" }] : h.exploded && h.wreckCleanupAt && now >= h.wreckCleanupAt ? [{ type: "wreck_clear" }] : []; // (its fire burns down where it is driven or looked after: drive/vehicle.js, features/living.js; once, or it went twice as fast)
    for (const e of hEv) {
      if (e.type === "explode") h.blasted = true; else h.wreckCleanupAt = null;
      if (e.type === "explode") {
        world.bus.emit({ type: STIMULI.EXPLOSION, x: veh.x, y: veh.y, actorId: veh.driverId, severity: 1.0 }, now);
        if (veh.driverId === player.id) {
          recordSocialAction(world.reputation, "explosion", now);
        }
        const targets = [
          { id: player.id, x: player.x, y: player.y, mass: kgOf(heightOf(player)), helmet: player.vitals.helmet },
          ...allNpcs.map((n) => ({ id: n.id, x: n.x, y: n.y, mass: kgOf(heightOf(n)), helmet: n.profile.hasHelmet })),
          ...allVehs.filter((ov) => ov.id !== veh.id).map((ov) => ({ id: ov.id, x: ov.x, y: ov.y, mass: specOf(ov.kind).mass, kind: ov.kind })),
        ];
        const blastHits = computeBlastEffects({ x: veh.x, y: veh.y }, targets);
        for (const bh of blastHits) {
          if (bh.id === player.id) {
            const pr = applyDamage(player.vitals, {
              dmg: bh.dmg, dv: bh.knockback, dizzyMs: bh.dizzyMs, fromBlast: true, sootMs: bh.sootMs, hatOff: true,
            }, now);
            events.push({ type: "player_hurt", ...pr, soot: true, kx: bh.kx, ky: bh.ky, kz: bh.kz });
          } else if (world.npcs.has(bh.id)) {
            const npc = world.npcs.get(bh.id), f = throwBody({ x: npc.x, y: npc.y, vx: bh.kx, vy: bh.ky, vz: bh.kz, h: npc.yaw - Math.PI / 2 });
            applyDamage(npc.vitals, {
              dmg: bh.dmg, dv: bh.knockback, dizzyMs: bh.dizzyMs, fromBlast: true, sootMs: bh.sootMs, hatOff: true, dir: f.dir,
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
    const v = veh.drive?.v ?? 0, vSpeed = Math.abs(v), B = BODY[veh.kind] || BODY.sedan, L = veh.L || B[0], W = veh.W || B[1], mine = veh.driverId === player.id;
    if (vSpeed < PUSH_V) continue;
    const vh = veh.drive?.mh ?? (veh.drive?.h ?? veh.h ?? 0) + (v < 0 ? Math.PI : 0), vx = Math.cos(vh) * vSpeed, vy = Math.sin(vh) * vSpeed;
    const box = { x: veh.x + (vx * dt) / 2, y: veh.y + (vy * dt) / 2, h: veh.h ?? 0, L: L + vSpeed * dt, W }, M = (veh.kg || specOf(veh.kind).mass) + (veh.controller === "empty" ? 0 : RIDER_KG);
    const strikes = (p) => {
      if (boxDist(box, p.x, p.y) > (mine ? 0.32 : 0.2)) return null; // (the walkers step 0.3 m clear of the traffic: systems/traffic.js clearOfCars)
      const d = Math.hypot(p.x - veh.x, p.y - veh.y), nx = d > 0.05 ? (p.x - veh.x) / d : Math.cos(vh), ny = d > 0.05 ? (p.y - veh.y) / d : Math.sin(vh);
      return nx * vx + ny * vy < 0 ? null : pedThrow(vx, vy, M, nx, ny, kgOf(heightOf(p))); // (behind it: it drives away from them)
    };
    const hurt = { hatOff: vSpeed >= 4.0 };
    for (const npc of allNpcs) {
      if (npc.inVehicleId === veh.id || npc.vitals.state === "ko") continue;
      if (now - (npc.lastVehHitAt || -Infinity) < 900) continue;
      const t = strikes(npc);
      if (!t) continue;
      npc.lastVehHitAt = now; npc.struckBy = veh.id;
      strikeNpc(world, npc, t, hurt, veh.driverId || veh.id, now);
      if (mine) {
        if (breach(world.reminders, "ped_yield", now)) events.push({ type: "breach", rule: "ped_yield" });
        recordSocialAction(world.reputation, "assault", now);
      }
      events.push({
        type: "ped_struck", npcId: npc.id, x: npc.x, y: npc.y, byPlayer: mine,
        vx: t.vx, vy: t.vy, speed: vSpeed, hatOff: hurt.hatOff,
      });
    }
    // the player on foot in its way
    if (!mine && !player.vehicleId && !player.ragdollActive && player.vitals.state === "ok" && now - (world.playerVehHitAt || -Infinity) >= 1500) {
      const t = strikes(player);
      if (t) {
        world.playerVehHitAt = now;
        const fx = Math.sin(player.yaw || 0), fy = Math.cos(player.yaw || 0), dir = t.vx * fx + t.vy * fy >= 0 ? "back" : "front";
        const dv = Math.hypot(t.vx, t.vy), pr = applyDamage(player.vitals, { ...hurt, dmg: hurtBy(dv), dv, dir }, now);
        if (pr.applied) events.push({ type: "player_hurt", ...pr, kx: t.vx, ky: t.vy, kz: t.vz, over: t.over });
      }
    }
  }

  // 3. Step inertial ragdolls (player bail-outs & knocked NPCs)
  for (const [id, body] of world.ragdolls) {
    const g0 = env.ground?.(body.x, body.y) ?? 0; let alive = stepThrown(world, body, id, dt, env.body || env.hit || null, now); { const drop = g0 - (env.ground?.(body.x, body.y) ?? 0); if (body.low == null && drop > 0.3) { body.z = (body.z || 0) + drop; alive = body.active = true; } } // (off a quay or a kerb: down as a body falls, not with the ground)
    if (id === player.id) {
      player.x = body.x;
      player.y = body.y;
      player.ragdollRoll = body.roll;
    } else if (world.npcs.has(id)) {
      const n = world.npcs.get(id);
      n.x = body.x;
      n.y = body.y;
      n.ragdollRoll = body.roll; if (env.swim && meetsWater(n, body, env, !alive)) alive = false;
    }
    if (!alive) world.ragdolls.delete(id);
  }

  // 4. Player vitals & "ĐI CẤP CỨU 115!" hospital revival + street stall healing
  const pv = stepRise(player, dt, world.ragdolls.get(player.id) || !!player.ragdollActive, player.lies && (() => riseOf(player, player.lies.yaw, player.lies.roll, env, [...world.npcs.values()])), (p) => { player.x = p.x; player.y = p.y; player.lies?.to(p); });
  if (pv.needsHospitalRevive) {
    const rev = reviveAtHospital(player.vitals, world.hospitalPos, now);
    player.x = rev.x;
    player.y = rev.y;
    clearReminders(world.reminders);
    if (world.pursuit) {
      for (const u of world.pursuit.units.values()) env.service?.home(u.id); world.pursuit.units.clear();
      world.pursuit.siren = computeSirenState([], player);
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
      if (n.intent && n.intent.action === "fight_back") {
        n.intent = null;
      }
    }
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

  // 5. The traffic police called by repeated breaches (reminders.js): one motorbike along the roads (pursuit.js), its officer gets off
  if (env.graph) world.roadGraph = env.graph;
  if (world.pursuit) {
    const pEv = stepPursuit(world.pursuit, {
      service: env.service || null,
      calling: world.reminders.calling,
      playerPos: player,
      npcs: [...world.npcs.values()],
      now,
    });
    world.pursuitSiren = world.pursuit.siren;
    for (const pe of pEv) {
      events.push(pe);
      if (pe.type === "pursuit_aboard") world.npcs.delete(pe.npcId);
      else if (pe.type === "pursuit_dismount") {
        for (const at of buildDismountPositions(pe, 1, (x, y, r) => isEnvBlocked(x, y, r, env, player, PLAYER_SPAWN_MIN_M))) {
          const { x: ox, y: oy } = findClearSpotNear(at.x, at.y, 0.4, env, player, PLAYER_SPAWN_MIN_M, 7, 3) || at, off = { id: `${pe.unitId}_off`, yaw: at.yaw };
          const offChar = "csgt", offPaints = ["#d6b868", "#d6b868"], offHat = "hat_csgt", profile = deriveSocialProfile(off.id, { region: world.region, roleOverride: "csgt" });
          profile.isOfficer = true;
          world.npcs.set(off.id, {
            id: off.id,
            seed: 950 + (world.npcs.size % 50),
            dynamic: true,
            dispatchedOfficer: true,
            pursuitUnitId: pe.unitId, door: { x: ox, y: oy }, // (door: where they get on again)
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
            intent: { action: "remind", targetId: player.id, targetPos: { x: player.x, y: player.y }, score: 2.3, urgent: true },
            commitUntil: now + 3500,
            inVehicleId: null,
            lastAttackAt: -Infinity,
            attack: null,
            attackCount: 0,
            pendingChatter: pickChatter("police_stop", profile, Math.floor(now)),
          });
        }
      }
    }
  }

  if (!world.reminders.calling) {
    for (const [id, n] of world.npcs) {
      if (n.dispatchedOfficer) {
        n.profile.isOfficer = false;
        n.dispatchedOfficer = false;
        if (n.dynamic) {
          const d = Math.hypot(n.x - player.x, n.y - player.y);
          if (d > 24) world.npcs.delete(id); // (nearer they stay, as anybody else, until the player has gone: syncBubble; they were gone the moment they had spoken)
        }
      }
    }
  }

  const activeNpcs = [...world.npcs.values()], wet = (env.weather?.rain || 0) >= 0.2;
  world.troubles = troublesOf(world, player, now, env.troubles);
  /** Every line of a passer-by is chosen here: of a kind that fits what goes on round them, or "" (it waits). */
  const say = (kind, profile, seed, npc) => { const k = fitting(kind, world.troubles, npc.x, npc.y, npc.id); return !k ? "" : DIALOGUE_POOLS[k] ? pickDialogue(k, profile, seed, wet) : pickChatter(k, profile, seed, wet); };
  const ringOrder = new Map();
  let ringIdx = 0;
  for (const n of activeNpcs) {
    if (n.vitals.state === "ok" && n.intent?.action === "fight_back") {
      ringOrder.set(n.id, ringIdx++);
    }
  }
  const totalRing = Math.max(1, ringIdx);

  for (const npc of activeNpcs) {
    const x0 = npc.x, y0 = npc.y;
    if (npc.swims) { stepSwim(npc, dt, env); npc.actualSpeed = npc.swims?.v || 0; continue; }
    stepRise(npc, dt, world.ragdolls.get(npc.id), () => riseOf(npc, npc.yaw, npc.ragdollRoll || 0, env, [...world.npcs.values(), player]), (p) => Object.assign(npc, p));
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
    // (knocked off their vehicle they walk back to it, but not into a bang or a fire: they back off RIDER_FEAR_M from it at most, stand and look, and come back when it is over; farther and they would leave the game with their vehicle orphaned)
    const bang = npc.rides && npc.homing && stimuli.find((s) => s.type === STIMULI.EXPLOSION || s.type === STIMULI.FIRE_WARNING), bd = bang && (Math.hypot(npc.x - bang.x, npc.y - bang.y) || 1);
    const intent = (npc.crewOf || ((npc.rides || npc.aside || fetching(npc)) && npc.homing)) && npc.vitals.state === "ok" ? (npc.intent = bang ? { action: "flee", targetId: null, targetPos: { x: npc.homing.x + ((npc.x - bang.x) / bd) * RIDER_FEAR_M, y: npc.homing.y + ((npc.y - bang.y) / bd) * RIDER_FEAR_M, lookAt: bang }, score: 1, urgent: true } : { action: "routine", targetId: null, targetPos: null, score: 1, urgent: false }) : evaluateNpcDecision(npc, {
      player,
      stimuli,
      nearbyNpcs: activeNpcs,
      nearbyStalls: world.stalls,
      calling: world.reminders.calling,
      hour: env.hour ?? 10,
      weather: env.weather || {},
      nearestAwning,
      now,
      say,
    });

    if (npc.pendingChatter) {
      events.push({ type: "chatter", npcId: npc.id, x: npc.x, y: npc.y, text: npc.pendingChatter });
      npc.pendingChatter = null;
    }

    if (intent.action === "call_police" && now - (npc.reportedCrimeAt || -Infinity) >= 15000) {
      npc.reportedCrimeAt = now;
      if (now - (world.lastWitnessReportAt || -Infinity) >= 8000) {
        world.lastWitnessReportAt = now;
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
    if (inEnclosedCar) npc.attack = null;
    // (only who is after the player deals with the car; the others go on living, and step out of its way)
    if (inEnclosedCar && (npc.pullingPlayer || (intent.action === "fight_back" && intent.targetId === player.id))) {
      const distP = Math.hypot(player.x - npc.x, player.y - npc.y);
      const combatPlayer = intent.action === "fight_back" && intent.targetId === player.id;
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
            vehId: player.vehicleId || null,
            x: npc.x,
            y: npc.y,
          });
          events.push({
            type: "chatter",
            npcId: npc.id,
            x: npc.x,
            y: npc.y,
            text: "Mở cửa ra!",
          });
        } else if (distP > 1.85) {
          moveNpcAvoidingWalls(npc, player.x - npc.x, player.y - npc.y, 3.8, dt, env);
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
            const move = MELEE_MOVES[npc.attack.step] || MELEE_MOVES[0];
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
    } else if (npc.crewOf) {
      if (npc.crewTo) stepCrew(npc, dt, env, now);
    } else if (intent.action === "routine" && npc.homing) {
      if (!(npc.vitals.dustMs > 0)) walkTo(npc, npc.homing, paceFor(npc).walk * (npc.vitals.limpMs > 0 ? 0.95 : 1.6), dt, env, now); // (briskly, by their age)
    } else if (intent.targetPos) {
      const combatPlayer = intent.action === "fight_back" && intent.targetId === player.id;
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
            : combatPlayer || intent.action === "part"
              ? 3.8
              : intent.action === "remind" || intent.action === "help" ? 2.2 : 1.5) * (npc.vitals.limpMs > 0 ? 0.55 : 1) * (intent.action === "routine" ? (intent.speedScale || 1) : 1) * (paceFor(npc).walk / PACE.adult.walk) * (ageOf(npc) === "old" && /flee|dodge_horn|shelter_rain|fight_back|part/.test(intent.action) ? 0.6 : 1); // (the old hurry, they do not run)
      if ((env.weather?.rain || 0) >= 0.25 && !npc.profile?.isOfficer && now - (npc._rainChatterAt || -Infinity) > 26000) {
        npc._rainChatterAt = now;
        const line = say("rain_react", npc.profile, Math.floor(now) + (npc.seed || 0), npc);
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
      if (combatPlayer && distPlayer <= 1.85 && now - npc.lastAttackAt >= 1250) {
        npc.yaw = Math.atan2(player.y - npc.y, player.x - npc.x) + Math.PI / 2;
        npc.attackCount = (npc.attackCount || 0) + 1;
        const step = npc.attackCount % 3;
        npc.attack = { step, startedAt: now, durationMs: 460, hitAtMs: 205, hitApplied: false };
        npc.lastAttackAt = now;
        events.push({ type: "npc_attack_start", npcId: npc.id, step, x: npc.x, y: npc.y });
      } else if (d > stopDist && (!combatPlayer || distPlayer > 1.20)) {
        if (npc.dispatchedOfficer && !straight(npc, targetPos, env)) stepCrew(npc, dt, env, now, targetPos, speed); /* (round a vehicle that stands across the way: sidestepping alone kept him behind it) */ else moveNpcAvoidingWalls(npc, dx, dy, speed, dt, env);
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
    if (npc.swims || npc.vitals.state !== "ok" || world.ragdolls.has(npc.id) || npc.attack || npc.inVehicleId) continue;
    const act = npc.intent?.action || "routine";
    if (act === "fight_back") continue;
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
      const clear = findClearSpotNear(npc.x, npc.y, 0.35, env, player, PLAYER_STAND_MIN_M, npc.seed, 2.0), bank = env.swim && env.swim.water(npc.x, npc.y) == null && !env.swim.solid(npc.x, npc.y, 0.35); // (bank: dry on its foot, where the map still has water: he walks up it, a wall sets free at once)
      if (clear) { const k = bank ? Math.min(1, (1.4 * dt) / (Math.hypot(clear.x - npc.x, clear.y - npc.y) || 1)) : 1; npc.x += (clear.x - npc.x) * k; npc.y += (clear.y - npc.y) * k; }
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
  const calmOk = (n) => n && n.vitals.state === "ok" && !(n.vitals.dustMs > 0) && !missing(n) /* (first what they dropped: one stood with an arm up for a taxi, her pole and her hat still in the road) */ && !n.crewOf && !world.ragdolls.has(n.id) && !n.attack && !n.profile?.isOfficer && !n.inVehicleId;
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
        const line = say(nearStall.kind === "pho" ? "pho_patron" : "tra_da_chat", npc.profile, Math.floor(now / 1000) + (npc.seed || 0), npc);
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
          ? say("market_bargain", npc.profile, seed, npc)
          : (roleKey !== "greet_friendly" && (seed % 2 === 0))
            ? say(roleKey, npc.profile, seed, npc)
            : say("tra_da_chat", npc.profile, seed, npc);
        if (line) events.push({ type: "chatter", npcId: npc.id, x: npc.x, y: npc.y, text: line });
      }
      continue;
    }

    // Occasional roadside NPCs hailing a taxi / xe ôm facing nearest carriageway
    if (roadLookup && !npc.holds && !npc.rides /* (nor with a pole on the shoulder, a stick or an umbrella in the hand, nor beside their own vehicle that lies there) */ && (npc.hailingRide || env.forceHail || ((Math.abs(npc.seed | 0) + Math.floor(now / 12000)) % 13 === 0))) {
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
          const line = say("hail_ride", npc.profile, Math.floor(now / 1000) + (npc.seed || 0), npc);
          if (line) events.push({ type: "chatter", npcId: npc.id, x: npc.x, y: npc.y, text: line });
        }
      }
    }
  }

  // 6. The officer reminds the player once they have stopped
  const told = stepReminders(world.reminders, { x: player.x, y: player.y, speed: player.speed || 0, officers: activeNpcs.filter((n) => n.dispatchedOfficer && n.vitals.state === "ok"), dt, now });
  if (told) events.push({ type: told });

  // 7. The 115 ambulance for whoever lies knocked out (ems.js)
  if (world.ems) {
    const eEv = stepEms(world.ems, {
      service: env.service || null,
      hospitalPos: world.hospitalPos,
      npcs: activeNpcs,
      playerPos: player,
      dt,
      now,
    });
    world.emsSiren = world.ems.siren;
    for (const ee of eEv) {
      events.push(ee);
      if (ee.type === "ems_aboard") world.npcs.delete(ee.npcId);
      else if (ee.type === "ems_arrived") buildDismountPositions({ role: "ambulance", x: ee.x, y: ee.y, h: ee.h }, 2, (x, y, r) => isEnvBlocked(x, y, r, env, player, PLAYER_SPAWN_MIN_M)).forEach((at, i) => {
        const id = `${ee.id}_${i}`; if (isEnvBlocked(at.x, at.y, 0.35, env, player, PLAYER_SPAWN_MIN_M)) return; // (no room on that side: one gets off alone)
        world.npcs.set(id, { id, seed: 970 + i, dynamic: true, crewOf: ee.id, crewTo: null, door: { x: at.x, y: at.y }, char: i ? "doctor" : "nurse", paints: i ? ["#f4f6f8", "#2d6a8e"] : ["#f6f8fa", "#7eaee0"], hat: null, x: at.x, y: at.y, yaw: at.yaw, vx: 0, vy: 0, actualSpeed: 0, npcAction: null, stoolGesture: null, chatPhase: 0, lastAmbientChatterAt: -Infinity, profile: deriveSocialProfile(id, { region: world.region }), vitals: createVitals({ maxHp: 100 }), intent: null, commitUntil: 0, inVehicleId: null, lastAttackAt: -Infinity, attack: null, attackCount: 0, pendingChatter: null });
      });
    }
  }

  return events;
}
