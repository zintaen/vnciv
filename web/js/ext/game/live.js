// G5d: the living street around the player, wired from the finished streams.
//   * locals (G5a + G5b): the scene's walkers (world.js plans them as f(time, seed)) are drawn as rigged characters
//     (chars.js Crowd: the nearest few skinned and animated with planted feet, the rest baked poses, all scaled in at
//     the edge of the ring, and world.js's figures scaled out there: no pop). Each walker slot is a persona
//     (npc/persona.js makePersona(N, province, scene:slot)) whose job and age pick the figure (no talking since the cut
//     to the reference, owner 2026-12-08).
//   * traffic (world core): the scene's shared sim (core/sim.js on the core/roads OSM graph; the same agents as the 2D
//     map at this time) with the player's vehicle as an obstacle; world.js draws those within DRAW_R (alpha → scale
//     in/out) and keeps its own planned vehicles only beyond that ring.
//   * vehicles (G5c + G5a): parked motorbikes and cars at the kerb (drive/vehicle.js planParked), drawn near the player
//     as chars.js drivable models; E beside one gets on (the character mounts and plays ride / drive), E again (stopped)
//     gets off and leaves it parked.
// Nothing here owns the loop: mode.js calls frame() inside its 30 fps update.
import { newPlayer as isNewPlayer } from "./people/switch.js";
import { loadChars, loadChar, character, vehicle, vehicleIds, mount, dismount, Crowd, hasClip, loadPart, rig, charQuality, setCharQuality, peopleFile, hasChar, charSpec, hasProp, looseProp, isCharsLoaded, prunePaintedCache, paintedCount, catalogSpec, catalogStats, isCatalogVehicleReady, loadCatalogManifest, loadCatalogVehicle, registerPoolPruner, trimCatalogLru } from "./chars.js";
import { BufferGeometry, Color, Euler, Float32BufferAttribute, Matrix4, Mesh, MeshLambertMaterial, Quaternion, Vector3 } from "../../vendor/three/three.module.js";
import { acquireCatalogVehicle } from "./vehicles_catalog.js";
import { vnHour, now as clockNow } from "../../core/clock.js";
import { vehRegionAt } from "../../core/life.js";
import { lightAt } from "../../core/graph.js";
import { laneWalls } from "./drive/lanewalls.js";
import { told } from "../../core/police.js";
import { pedSignals, bodyDiscs, standsKey as rootedKey } from "./world/place.js";
import * as heads from "./world/heads.js";
import { loadRoads, decodeRoads, DRIVEN } from "../../core/roads.js";
import { deepWays, mouthFade } from "../../core/space.js";
import { graphFor } from "../../core/simworker.js";
import { lawRows, settleSigns, soundRows } from "../../core/law.js";
import { signDoc } from "../../core/signs.js";
import { DT as SIM_DT } from "../../core/sim.js";
import { createSharedSim } from "../../core/simclient.js";
import { addHit, hurtWheel, layDown, mirrorUnder, wallContact } from "./drive/dents.js";
import { loadHurt, loadPhysics } from "./cities.js";
import { askAgain } from "../../app/refetch.js";
import { t } from "../../i18n.js";
import { kerbBetween, kerbBlow, lostEnergy, setHurt, shareBlow, spent, wheelsAt, wreckStays } from "./drive/blow.js";
import { createVehicleHealth, applyVehicleDamage, wearOf, resolveVehicleImpact, DMG_STAGE } from "./drive/damage.js";
import { createDebris } from "./world/debris.js";
import { setClay, THINGS, throwThing } from "./world/knock.js";
import { doorFor, leaf as leafAt, onFolk, spot } from "./drive/doors.js";
import { Board } from "./people/board.js";
import { Aisle, Crawl } from "./people/crawl.js";
import { createVehicle, clearOf, stepLivingVehicle, attachLivingState, planParked, nearestParked, enter as enterParked, exit as exitParked, KINDS, toYaw, modelSteer } from "./drive/vehicle.js";
import { angDiff, hashStr as hash, reflectance as hex3, WALK_V } from "../../core/util.js";
import { kitInfo } from "./assets.js";
import { depth, slideRoom } from "../../core/rules/solid.js";
import { VEH, VI, agentPaint, agentLivery, mixFor } from "../street/mix.js";
import { SERVICE_FLEET, addsOf, bodyHex, modelFor, modelSize, parkedAs } from "../street/fleet.js";
import { VEHICLE_SPECS, resolveVehicleModel } from "./drive/specs.js";
import { asides, shoved } from "./world/beast.js";
import { Drag, Mount, inWay, joins, lows, offRoad, places as placesOn, restOf, rim, sole } from "./people/mount.js";
import { leave, sitBehind } from "./people/pillion.js";
import { maskFor, pupilOf, RIDERS, riderFor, twoUp, wearFor, withChild } from "./drive/riders.js";
import { BODY, hullOf, TRAFFIC_KG, RIDER_KG, PED_KG, PUSH_V, TWO_WHEELS, boxDist, boxContact, collide, setLoose, stepLoose, riderThrow, pedThrow } from "./drive/crash.js";
import { clearPlateTextureCache, makePlateSpec, stateAbbrFromCityId } from "./world/plates.js";
import { clearBadgeCache } from "./world/veh_badges.js";
import { makePersona } from "./npc/persona.js";
import { BY_DOOR, LIES, NO_WAY_ON_ROOF } from "./people/ways.js";
import { ageOf, own, paceFor } from "./people/pace.js";
import { decodeLook, frameOf, LOOK, setDown, stepDown } from "./logic.js";
import { apart, closePairs, groundOf, lieUp, liftersOf, lyingBike, pull } from "./drive/crash.js";
import { holdBack } from "./drive/hold.js";
import { playerLayer, npcLayer } from "./pose.js";
import { EMS_SPEC } from "./social/ems.js";
import { PURSUIT_SPECS } from "./social/pursuit.js";
import { SERVICES } from "../../core/priority.js";
import { NIGHT, RAINU, fading } from "./world/materials.js";
let BAY = null; // (the bays' paint)
const LIFE3D = () => import("./life3d.js"); // (life at places: a lazy chunk with core/life and core/entities, fetched with the scene's data)

// m/s, the player on foot (owner 2026-12-23: true to life; before it the reference's 4.7 / 9.3): the walk key, the run
// key, and the sprint a run held on builds up to (logic.js footPace: reached gradually); the figure keeps its feet planted
// at any speed (chars.js gaitClip: the clip and its timeScale follow the speed given)
export const WALK = WALK_V, RUN = 5, SPRINT = 7;
/** m/s: swimming, the walk key and the run key. */
export const SWIM = [1.5, 2.3];
/** The player's air clips' speed (people-air's jump and fall: their loop at full speed read busier than the reference's). */
export const AIR_TS = { jump: 0.5, fall: 0.5 };
/** s: the player's cross-fade into, between and out of the air clips (most of a jump's frames are in a fade: at 0.15 s
 *  the arms swung 16° a frame from the jump's to the fall's; the reference's air moves 9–11° a frame at the 95th percentile). */
export const AIR_FADE = 0.3;
/** s: the cross-fade into the landing roll (chars.py "roll"): done before its spin starts (0.07 s in); a longer fade blended
 *  the upturned hips with the gait's and the head flipped 53° in a frame. */
export const ROLL_FADE = 0.06;
/** The player's stop (figure stopTau): the body comes to rest at the next of these phases of the shared gait cycle (every
 *  half cycle; measured per stride: a walk's [0] below `fast` m/s, a run's [1]), the deceleration's time constant range
 *  (s; logic.js TAU 0.083 the start's) and the share of the time to that phase. The stance foot's slide at a stop, the
 *  mean of six stops at different phases (regress 258): walk 31.8 → 21.9 cm, 9.3 m/s 31.8 → 27.8, 12 m/s 39.9 → 31.5.
 *  tau ≤ 0.09 s keeps the body's way (v × tau) at the reference's: from the key's release to rest it goes 0.36–0.60 m
 *  walking, 0.71 m at 9.5 m/s, 1.49 m at 12 (its recordings, desktop-ref-walk / walk_nofun / run9 / run); ours ≤ 0.42 /
 *  0.84 / 1.08 m (a 0.2 s cap went 1.4 m from 9.3 m/s: regress 250 holds it under 1 m).
 *  At the paces since 2026-12-23 (1.4 / 5 / 7 m/s): slide 12 / 17 / 13 cm, way 0.11 / 0.40 / 0.57 m. */
export const STOP = { phase: [0.125, 0], fast: 7, tau: [0.06, 0.09], k: 1 };
/** [walk, run, sprint] m/s for a character: the elder's stooped walk_old clip (0.7 m/s) reads plausibly only up to
 *  ~1.6 m/s and has no run, so an elder figure walks slower, hurries at 1.6 and never runs; everyone else WALK / RUN /
 *  SPRINT. */
export const paceOf = (id) => (id === "elder" || id === "elder_f" ? [1.1, 1.6] : [WALK, RUN, SPRINT]);
const PARKED_PAINTS = ["#f5f4ef", "#c4cbd3", "#1d2026", "#4c5159", "#8e1f24", "#284b7a", "#2f7f8f", "#1d7f46", "#d4a238", "#9a2e22"];
const BODY_L = 1.7; // m: the ridden bicycle's length (the catalog's xe đạp), nose to tail
const TROU = ["#2f3a4f", "#3b4f74", "#24242a", "#f5f0e6", "#6b5a45", "#2a2622"];

/** Those with a siren and beacons of their own (doHorn toggles them). */
const SIRENS = new Set(Object.keys(SERVICES).filter((k) => SERVICES[k].lamps));
const CHAR_FALLBACK = {
  csgt: "police",
  firefighter: "worker",
  soldier: "police",
  militia: "guard",
  nurse: "doctor",
  pharmacist: "doctor",
  teacher_f: "office_f",
  teacher_m: "office",
  univ_student: "man",
  businessman: "office",
  engineer: "worker",
  tech_dev: "office",
  bank_staff: "office_f",
  shipper: "xeom_driver",
  taxi_driver: "man",
  cyclo_driver: "rider",
  chef: "worker",
  barista_waiter: "woman",
  barber_salon: "woman",
  tour_guide: "man",
  mechanic: "worker",
  electrician: "worker",
  sanitation: "worker",
  factory_worker: "woman",
  artist_photographer: "man",
  athlete_jogger: "woman",
};
const ALL_CHARS = new Set([
  "man", "woman", "aodai", "farmer", "vendor", "office", "worker", "elder", "farmer_f", "office_f",
  "rider", "child", "pyjama_f", "sunjacket_f", "shorts_m", "elder_m", "winter_m", "hmong_f", "thai_f", "dao_f",
  "ede_f", "vendor_ganh", "artisan", "monk", "monk_khmer", "tay_f", "cham_f", "elder_f", "student_aodai", "school_boy",
  "xeom_driver", "hmong_m", "dao_m", "fisherman", "guard", "porter", "police", "doctor",
  ...Object.keys(CHAR_FALLBACK),
]);
const DIRECT_EXPLICIT_CHARS = new Set([...ALL_CHARS].filter((id) => !["farmer", "office", "worker", "doctor"].includes(id)));

const resolveChar = (id, fb = "man") => {
  if (!isCharsLoaded()) return id;
  if (hasChar(id)) return id;
  const f1 = CHAR_FALLBACK[id];
  if (f1 && hasChar(f1)) return f1;
  if (fb && hasChar(fb)) return fb;
  return hasChar("man") ? "man" : id;
};
const resolveProp = (id, fb = null) => (!id ? null : (!isCharsLoaded() || hasProp(id)) ? id : fb);

const NORTH_HIGHLAND = new Set(["CBA", "DBI", "LCH", "LSO", "LCA", "SLA", "TQU", "TNG"]);
const CENTRAL_HIGHLAND = new Set(["GLA", "DLA", "LDO"]);
const CHAM_PROVINCES = new Set(["KHO", "LDO", "AGI"]);
const MEKONG_KHMER = new Set(["CTH", "AGI", "VLO", "CMA", "DTH"]);
const NORTH_WINTER = new Set(["HN", "HPH", "BNI", "HYE", "NBI", "QNI", "THO", "NAN", "HTI", "PTH", "CBA", "DBI", "LCH", "LSO", "LCA", "SLA", "TQU", "TNG", "LDO"]);
const COASTAL_PROVINCES = new Set(["HPH", "QNI", "DNA", "HUE", "QNG", "KHO", "HCM", "CMA", "AGI", "VLO", "THO", "NAN", "HTI", "QTR"]);
const TOURIST_SCENES = new Set(["hn", "hcm", "hue", "dn", "hoi-an", "da-lat", "nha-trang", "sa-pa", "ha-long", "phu-quoc", "ninh-binh", "vung-tau", "quy-nhon", "phan-thiet"]);

const hashMix = (seed, salt = 0) => {
  let x = ((seed | 0) ^ (salt | 0)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
};
const pickWeighted = (r, pairs) => {
  let tot = 0;
  for (let i = 0; i < pairs.length; i++) tot += pairs[i][1];
  if (tot <= 0) return pairs[0][0];
  let x = (r % 10000) / 10000 * tot;
  for (let i = 0; i < pairs.length; i++) {
    x -= pairs[i][1];
    if (x < 0) return pairs[i][0];
  }
  return pairs[pairs.length - 1][0];
};

/** The rigged figure for a persona across all 64 VN professions (backward-compatible single-arg `charFor(p)` or `charFor(p, ctx)`). */
export function charFor(p, ctx = {}) {
  if (!p) return resolveChar("man");
  const rawJob = p.job;
  if (rawJob && DIRECT_EXPLICIT_CHARS.has(rawJob)) return resolveChar(rawJob);

  const hasSeed = p.look != null && Number.isFinite(p.look);
  const prov = ctx?.province || p.province || "";
  const scene = String(ctx?.scene || "").toLowerCase();
  const hour = Number.isFinite(ctx?.hour) ? ((ctx.hour % 24) + 24) % 24 : 10;
  const early = hour >= 5 && hour < 7.5;
  const workDay = hour >= 7.5 && hour < 17.5;
  const evening = hour >= 17.5 || hour < 5;

  if (p.group === "child" || (Number.isFinite(p.age) && p.age < 15)) {
    if (!hasSeed) return resolveChar("child");
    const h = hashMix(p.look, 101);
    const pool = [["child", 86]]; // (in the school uniform, at a child's own height: school_boy is as tall as a man)
    if (!Number.isFinite(p.age) || p.age >= 12) pool.push(["student_aodai", 14]);
    return resolveChar(pickWeighted(h, pool), "child");
  }
  if (p.group === "elderly" || (Number.isFinite(p.age) && p.age >= 65)) {
    if (!hasSeed) return resolveChar("elder");
    const h = hashMix(p.look, 203);
    const pool = [
      ["elder", early ? 32 : 28],
      ["elder_m", early ? 34 : 30],
      ["elder_f", early ? 28 : 26],
      ["artisan", 7],
      ["monk", MEKONG_KHMER.has(prov) ? 4 : 7],
    ];
    if (MEKONG_KHMER.has(prov)) pool.push(["monk_khmer", 6]);
    else pool.push(["monk_khmer", 2]);
    return resolveChar(pickWeighted(h, pool), "elder");
  }

  if (!hasSeed) {
    const def = {
      pupil: "child",
      student: "univ_student",
      homemaker: "woman",
      retired: "elder",
      factory: "factory_worker",
      office: "office",
      trader: "vendor",
      teacher: "teacher_f",
      doctor: "doctor",
      fisher: "fisherman",
      farmer: "farmer",
      worker: "worker",
    }[rawJob];
    return resolveChar(def || "man");
  }

  const h = hashMix(p.look, 307);
  const f = (h & 1) === 1;
  const tourist = TOURIST_SCENES.has(scene) ? 1.8 : 1.0;

  if (rawJob === "pupil") {
    return resolveChar(pickWeighted(h, p.age >= 15 ? [["school_boy", 60], ["student_aodai", 40]] : [["child", 1]]), "child");
  }
  if (rawJob === "student") {
    return resolveChar(pickWeighted(h, [
      ["univ_student", 28],
      ["student_aodai", workDay ? 22 : 12],
      ["school_boy", workDay ? 12 : 6],
      ["tech_dev", 10],
      ["barista_waiter", evening ? 14 : 8],
      ["shipper", 8],
      ["athlete_jogger", early || evening ? 16 : 6],
      ["artist_photographer", 6],
    ]), "office");
  }
  if (rawJob === "office") {
    return resolveChar(pickWeighted(h, [
      ["office", 20],
      ["office_f", 20],
      ["businessman", 13],
      ["bank_staff", 12],
      ["tech_dev", 14],
      ["artist_photographer", 6],
      ["aodai", 5],
      ["athlete_jogger", early || evening ? 12 : 4],
      ["csgt", workDay ? 4 : 2],
      ["police", 3],
    ]), f ? "office_f" : "office");
  }
  if (rawJob === "teacher") {
    return resolveChar(pickWeighted(h, [
      ["teacher_f", 42],
      ["teacher_m", 32],
      ["office_f", 10],
      ["office", 8],
      ["aodai", 8],
    ]), f ? "office_f" : "office");
  }
  if (rawJob === "doctor") {
    return resolveChar(pickWeighted(h, [
      ["doctor", 36],
      ["nurse", 42],
      ["pharmacist", 22],
    ]), "doctor");
  }
  if (rawJob === "factory") {
    return resolveChar(pickWeighted(h, [
      ["factory_worker", 34],
      ["worker", 20],
      ["mechanic", 12],
      ["electrician", 10],
      ["porter", 10],
      ["guard", 6],
      ["sanitation", early ? 10 : 4],
      ["shipper", 6],
      ["militia", 3],
    ]), "worker");
  }
  if (rawJob === "worker") {
    return resolveChar(pickWeighted(h, [
      ["worker", 12],
      ["engineer", workDay ? 10 : 5],
      ["electrician", workDay ? 8 : 4],
      ["mechanic", 8],
      ["porter", 7],
      ["xeom_driver", 11],
      ["shipper", 10],
      ["taxi_driver", 7],
      ["cyclo_driver", Math.round(5 * tourist)],
      ["sanitation", early ? 14 : evening ? 8 : 5],
      ["guard", 6],
      ["police", 5],
      ["csgt", workDay ? 6 : 3],
      ["firefighter", 6],
      ["soldier", 6],
      ["militia", 6],
      ["rider", 6],
      ["shorts_m", evening ? 6 : 3],
    ]), "worker");
  }
  if (rawJob === "trader") {
    return resolveChar(pickWeighted(h, [
      ["vendor", early ? 20 : 15],
      ["vendor_ganh", early ? 18 : 13],
      ["barista_waiter", early || evening ? 16 : 11],
      ["chef", 11],
      ["barber_salon", 9],
      ["tour_guide", Math.round(9 * tourist)],
      ["artisan", 7],
      ["sunjacket_f", 9],
      ["woman", 8],
      ["man", 6],
      ["aodai", 4],
    ]), f ? "vendor_ganh" : "vendor");
  }
  if (rawJob === "homemaker") {
    return resolveChar(pickWeighted(h, [
      ["woman", 18],
      ["man", 14],
      ["pyjama_f", early || evening ? 14 : 9],
      ["sunjacket_f", workDay ? 14 : 8],
      ["shorts_m", evening || early ? 12 : 7],
      ["winter_m", NORTH_WINTER.has(prov) ? 10 : 4],
      ["aodai", 8],
      ["athlete_jogger", early ? 18 : evening ? 12 : 5],
      ["barista_waiter", 7],
      ["chef", 6],
      ["barber_salon", 6],
      ["rider", 7],
    ]), f ? "woman" : "man");
  }
  if (rawJob === "farmer") {
    const highN = NORTH_HIGHLAND.has(prov);
    const highC = CENTRAL_HIGHLAND.has(prov);
    const cham = CHAM_PROVINCES.has(prov);
    return resolveChar(pickWeighted(h, [
      ["farmer", highN || highC ? 22 : 34],
      ["farmer_f", highN || highC ? 22 : 34],
      ["artisan", 9],
      ["sunjacket_f", 9],
      ["hmong_f", highN ? 9 : 2],
      ["hmong_m", highN ? 7 : 2],
      ["dao_f", highN ? 7 : 1],
      ["dao_m", highN ? 6 : 1],
      ["tay_f", highN ? 8 : 2],
      ["thai_f", highN ? 7 : 2],
      ["ede_f", highC ? 16 : 2],
      ["cham_f", cham ? 14 : 2],
    ]), f ? "farmer_f" : "farmer");
  }
  if (rawJob === "fisher") {
    const c = COASTAL_PROVINCES.has(prov) ? 1.4 : 1.0;
    return resolveChar(pickWeighted(h, [
      ["fisherman", Math.round(44 * c)],
      ["farmer_f", 22],
      ["farmer", 14],
      ["porter", 12],
      ["chef", 8],
    ]), "fisherman");
  }
  if (rawJob === "retired") {
    return resolveChar(pickWeighted(h, [
      ["elder", 28],
      ["elder_m", 30],
      ["elder_f", 26],
      ["monk", 8],
      ["monk_khmer", MEKONG_KHMER.has(prov) ? 6 : 2],
      ["artisan", 6],
    ]), "elder");
  }

  return resolveChar(pickWeighted(h, [
    ["man", 16], ["woman", 16], ["office", 8], ["office_f", 8], ["rider", 8],
    ["aodai", 6], ["student_aodai", 4], ["univ_student", 6], ["barista_waiter", 6],
    ["shipper", 6], ["xeom_driver", 6], ["tour_guide", 4], ["athlete_jogger", 6],
  ]), f ? "woman" : "man");
}

const ICONIC_UNIFORMS = new Set([
  "police", "csgt", "firefighter", "soldier", "militia", "guard",
  "nurse", "pharmacist", "electrician", "sanitation", "xeom_driver",
  "shipper", "taxi_driver", "chef", "student_aodai", "school_boy",
  "monk", "monk_khmer", "hmong_f", "hmong_m", "thai_f", "dao_f",
  "dao_m", "ede_f", "tay_f", "cham_f",
]);
const AODAI_PAIRS = [
  ["#c23b4e", "#f7f3ea"],
  ["#6cb8b0", "#f7f3ea"],
  ["#f5f0e6", "#f3ede2"],
  ["#d97c93", "#f7f3ea"],
  ["#2d6b8e", "#f3ede2"],
];
const OFFICE_PAIRS = [
  ["#f3f1ec", "#24242a"],
  ["#d7e4ef", "#2f3a4f"],
  ["#e3eaf2", "#343942"],
  ["#262d38", "#24242a"],
];
const CASUAL_PAIRS = [
  ["#f2efe6", "#24242a"], ["#26282d", "#3b4f74"], ["#3e434c", "#2f3a4f"], ["#2a3650", "#8b8069"], ["#a9aaa6", "#24242a"], ["#5a6b5c", "#24242a"], ["#d8cfc0", "#2f3a4f"],
  ["#a3b7c9", "#2b3648"], ["#77797c", "#24242a"], ["#5d7391", "#24242a"], ["#c49298", "#2f3a4f"], ["#7d2b33", "#24242a"], ["#b98f2e", "#24242a"],
];
const WORK_PAIRS = [
  ["#4a4038", "#2a2622"],
  ["#3b5a7a", "#2f3a4f"],
  ["#5f7a58", "#6b5a45"],
  ["#556e82", "#24242a"],
];
const ELDER_PAIRS = [
  ["#4a3b4f", "#2e2a28"],
  ["#5a5248", "#3a3631"],
  ["#e8e3d8", "#262322"],
];
const SPORT_PAIRS = [
  ["#26282d", "#24242a"], ["#f2efe6", "#24242a"], ["#2a3650", "#2a2d34"], ["#77797c", "#24242a"], ["#b5493c", "#24242a"], ["#2f6db5", "#24242a"],
];
const DEFAULT_PAIRS = [
  // (as often as seen, by eye, like the riders' street/mix.js SHIRTS: white, black, greys and navy most, a strong colour seldom)
  ["#f2efe6", "#24242a"], ["#f5f0e6", "#3b4f74"], ["#26282d", "#3b4f74"], ["#26282d", "#8b8069"], ["#2a3650", "#24242a"], ["#2a3650", "#6b5a45"], ["#77797c", "#24242a"], ["#a9aaa6", "#2f3a4f"], ["#d8cfc0", "#2a2622"],
  ["#5d7391", "#24242a"], ["#a3b7c9", "#2f3a4f"], ["#b9a688", "#2a2622"], ["#6b5140", "#24242a"], ["#c49298", "#2f3a4f"], ["#6d8f6a", "#2a2622"], ["#3f5746", "#24242a"], ["#7d2b33", "#24242a"], ["#2f6db5", "#24242a"], ["#c0392b", "#2f3a4f"],
];

export const paintsFor = (p, ch = null) => {
  if (ch === "doctor") return ["#f4f6f8", "#2d5a7b"];
  if (ICONIC_UNIFORMS.has(ch)) return undefined;
  const iA = hashMix(p?.look ?? 0, 509) >>> 3;
  if (ch === "aodai" || ch === "teacher_f") {
    return AODAI_PAIRS[iA % AODAI_PAIRS.length];
  }
  if (ch === "office" || ch === "office_f" || ch === "teacher_m" || ch === "businessman" || ch === "bank_staff") {
    return OFFICE_PAIRS[iA % OFFICE_PAIRS.length];
  }
  if (ch === "tech_dev" || ch === "artist_photographer" || ch === "univ_student" || ch === "barista_waiter" || ch === "barber_salon" || ch === "tour_guide") {
    return CASUAL_PAIRS[iA % CASUAL_PAIRS.length];
  }
  if (ch === "farmer" || ch === "farmer_f" || ch === "vendor" || ch === "vendor_ganh" || ch === "fisherman" || ch === "porter" || ch === "worker" || ch === "mechanic" || ch === "factory_worker" || ch === "engineer" || ch === "cyclo_driver" || ch === "artisan") {
    return WORK_PAIRS[iA % WORK_PAIRS.length];
  }
  if (ch === "elder" || ch === "elder_m" || ch === "elder_f") {
    return ELDER_PAIRS[iA % ELDER_PAIRS.length];
  }
  if (ch === "athlete_jogger") {
    return SPORT_PAIRS[iA % SPORT_PAIRS.length];
  }
  return DEFAULT_PAIRS[iA % DEFAULT_PAIRS.length];
};
const NPC_SKINS = [...LOOK.skin]; // 4 canonical Vietnamese skin tones keep paintedCache bounded without duplicate allocations
/** A local's skin tone: one of the warm/olive/tan tones by its look seed (no ethnic or regional rule). */
export const skinFor = (p) => (p ? NPC_SKINS[(p.look >>> 11) % NPC_SKINS.length] : null);
const HATS = [null, "hat_nonla", "hat_helmet", "hat_cap"]; // LOOK.hat → chars.js hat props
const HAIRS = [
  "short", "long", "bun", "curly", "shaved",
  "bob", "ponytail", "twin_braids", "topknot", "undercut",
  "side_part", "layered_long", "pixie", "slick_back", "bangs_long", "wavy_mid",
]; // LOOK.hair → chars.js hair styles
const FEM_HAIR = new Set([1, 2, 5, 6, 7, 11, 12, 14, 15]);
const FEMALE_CHARS = new Set([
  "woman", "aodai", "farmer_f", "office_f", "vendor", "vendor_ganh", "pyjama_f", "sunjacket_f",
  "hmong_f", "thai_f", "dao_f", "ede_f", "tay_f", "cham_f", "student_aodai",
  "nurse", "pharmacist", "teacher_f", "bank_staff", "barista_waiter", "sanitation", "factory_worker", "athlete_jogger",
]);
const ELDER_F_CHARS = new Set(["elder", "elder_f"]);
const ELDER_M_CHARS = new Set(["elder_m"]);
const CHILD_CHARS = new Set(["child", "school_boy"]);
const MALE_HAIR_OPTS = ["short", "undercut", "side_part", "slick_back", "curly"];
const FEMALE_HAIR_OPTS = ["long", "bun", "bob", "ponytail", "twin_braids", "layered_long", "pixie", "bangs_long", "wavy_mid"];

/**
 * Deterministic look diversity options `{ faceId, faceSet, glasses, hair, skin, hairColor, build }`
 * matched by gender and age for `(p, charId)`.
 */
export function lookOptsFor(p, charId = "man") {
  const seed = p?.look != null && Number.isFinite(p.look) ? p.look : 0;
  const h1 = hashMix(seed, 719);
  const h2 = hashMix(seed, 991);
  const sp = isCharsLoaded() ? charSpec(charId) : null;
  const body = sp?.body || "";
  const specGlasses = (sp?.props || []).find((x) => /^prop_(glasses|sunglasses)/i.test(x)) || null;
  const age = Number.isFinite(p?.age) ? p.age : null;

  const isChild = CHILD_CHARS.has(charId) || body === "ch" || p?.group === "child";
  const isElderF = ELDER_F_CHARS.has(charId) || body === "el";
  const isElderM = ELDER_M_CHARS.has(charId) || body === "el_m";
  const isFem = !isChild && !isElderM && (isElderF || FEMALE_CHARS.has(charId) || body.startsWith("f"));

  let faceId, faceSet, hair = null, hairColor = null, glasses = null;
  const build = isChild ? 1 : (p ? (h2 >>> 4) % 3 : 1);

  if (isChild) {
    faceId = "face_ch";
    faceSet = "child";
    hair = charId === "school_boy" ? "short" : ["short", "bob", "twin_braids", "side_part"][h1 % 4];
    if (p && (h2 % 14) === 0) glasses = "prop_glasses_round";
  } else if (isElderF) {
    faceId = "face_el";
    faceSet = (h1 % 4) === 0 ? "mid_f_warm" : "elder_f";
    hair = ["bun", "bob", "short"][h1 % 3];
    hairColor = null; // native baked silver-grey avoids extra hairTint clones
    if (p && (h2 % 5) === 0) glasses = "prop_glasses_round";
  } else if (isElderM) {
    faceId = "face_el_m";
    faceSet = (h1 % 3) === 0 ? "mid_m_mustache" : "elder_m";
    hair = ["short", "side_part", "shaved"][h1 % 3];
    hairColor = null; // native baked silver-grey avoids extra hairTint clones
    if (p && (h2 % 5) === 0) glasses = "prop_glasses_rect";
  } else if (isFem) {
    const midAge = (age != null && age >= 38) || ["vendor", "vendor_ganh", "sanitation", "farmer_f", "pyjama_f"].includes(charId);
    const faces = midAge ? ["face_f2", "face_f6", "face_f1", "face_f5"] : ["face_f1", "face_f3", "face_f4", "face_f5", "face_f7"];
    faceId = faces[h1 % faces.length];
    if (charId === "student_aodai") {
      faceSet = "young_f_soft";
    } else if (midAge) {
      faceSet = (h2 % 3) === 0 ? "young_f_soft" : "mid_f_warm";
    } else if (["bank_staff", "office_f", "aodai", "pharmacist", "athlete_jogger"].includes(charId)) {
      faceSet = (h2 % 2) === 0 ? "young_f_makeup" : "young_f_soft";
    } else {
      faceSet = ["young_f_soft", "young_f_makeup", "mid_f_warm"][h2 % 3];
    }
    hair = FEMALE_HAIR_OPTS[h1 % FEMALE_HAIR_OPTS.length];
    if (p && (!body || body === "f1") && (h2 % 7) === 0) {
      hairColor = "#3b2a1e";
    }
    if (charId === "teacher_f") glasses = (h2 % 4) === 0 ? "prop_glasses_rect" : "prop_glasses_round";
    else if (charId === "pharmacist") glasses = "prop_glasses_rect";
    else if (p && ["office_f", "bank_staff", "aodai", "woman", "sunjacket_f"].includes(charId) && (h2 % 5) === 0) {
      glasses = ["prop_glasses_rect", "prop_glasses_round", "prop_sunglasses"][h1 % 3];
    } else if (p && (h2 % 13) === 0) {
      glasses = (h1 % 2) === 0 ? "prop_glasses_round" : "prop_glasses_rect";
    }
  } else {
    const isMonk = charId === "monk" || charId === "monk_khmer";
    const midAge = (age != null && age >= 36) || [
      "farmer", "fisherman", "worker", "engineer", "mechanic", "electrician",
      "guard", "porter", "taxi_driver", "cyclo_driver", "chef", "firefighter",
      "artisan", "businessman", "doctor", "teacher_m", "shorts_m", "winter_m",
    ].includes(charId);
    const faces = midAge ? ["face_m2", "face_m5", "face_m6", "face_m8", "face_m3"] : ["face_m1", "face_m3", "face_m4", "face_m7"];
    faceId = isMonk ? ["face_m1", "face_m2", "face_m4", "face_m7"][h1 % 4] : faces[h1 % faces.length];
    if (isMonk) {
      faceSet = (h2 % 2) === 0 ? "young_m_clean" : "mid_m_weathered";
    } else if (midAge) {
      faceSet = ["mid_m_weathered", "mid_m_mustache", "young_m_sharp"][h2 % 3];
    } else {
      faceSet = (h2 % 2) === 0 ? "young_m_clean" : "young_m_sharp";
    }
    hair = isMonk ? "shaved" : MALE_HAIR_OPTS[h1 % MALE_HAIR_OPTS.length];
    if (p && !isMonk && (!body || body === "m1") && (h2 % 7) === 0) {
      hairColor = "#3b2a1e";
    }
    if (charId === "teacher_m" || charId === "tech_dev") glasses = "prop_glasses_rect";
    else if (charId === "tour_guide") glasses = "prop_sunglasses";
    else if (p && ["office", "businessman", "doctor", "artist_photographer", "univ_student"].includes(charId) && (h2 % 4) === 0) {
      glasses = (h1 % 2) === 0 ? "prop_glasses_rect" : "prop_glasses_round";
    } else if (p && ["police", "csgt", "rider", "xeom_driver", "taxi_driver", "cyclo_driver", "man"].includes(charId) && (h2 % 8) === 0) {
      glasses = charId === "police" || charId === "csgt" ? "prop_sunglasses" : (h1 % 2) === 0 ? "prop_sunglasses" : "prop_glasses_rect";
    }
  }

  return {
    faceId,
    faceSet,
    glasses: resolveProp(glasses || specGlasses, null),
    hair,
    skin: skinFor(p),
    hairColor,
    build,
  };
}

/** The player's figure from the look code: outfit (and hair for the plain ones) → character; colour → paint A; hair,
 * hat, skin tone and build → the character's options. */
export function lookChar(code, neu = false) { // neu: the older figure under the new body (people/player.js), always the plain man or woman
  const L = decodeLook(code);
  const f = FEM_HAIR.has(L.hair); // long / feminine styles: the f1 body
  const id = neu ? (f ? "woman" : "man") : [
    "aodai",
    f ? "farmer_f" : "farmer",
    f ? "woman" : "man",
    f ? "student_aodai" : "school_boy",
    "xeom_driver",
    "doctor",
    "police",
  ][L.outfit] || "man";
  const iconic = L.outfit >= 3;
  const defaultHat = L.outfit === 6 ? "hat_police" : L.outfit === 4 ? "hat_helmet" : null;
  const faceId = f
    ? ["face_f1", "face_f3", "face_f5", "face_f7"][(L.hair + L.skin) % 4]
    : ["face_m1", "face_m3", "face_m4", "face_m7"][(L.hair + L.skin) % 4];
  const faceSet = f
    ? (L.outfit === 0 || L.outfit === 2 ? "young_f_makeup" : "young_f_soft")
    : (L.outfit >= 4 ? "young_m_sharp" : "young_m_clean");
  return {
    id,
    paints: iconic ? undefined : [LOOK.colour[L.colour], L.bottom ? LOOK.bottom[L.bottom] : id === "aodai" ? "#f7f3ea" : TROU[L.build % TROU.length]],
    hair: HAIRS[L.hair],
    hat: HATS[L.hat] ?? defaultHat,
    skin: LOOK.skin[L.skin],
    build: L.build,
    hairColor: L.hairc ? LOOK.hairc[L.hairc] : null,
    faceId,
    faceSet,
  };
}

export function createLive(S) {
  let life = null, vehmix = null, schools = null, places = null;
  let ready = null, P = null, N = null, crowd = null, sim = null, graph = null, tubes = null, deep = null, parked = [], docked = [], parkedAt = null, wasAt = null, parkN = 0, mine = null, members = new Map(), dynamicMembers = new Map();
  let honked = 0; // (when a horn close by may sound again)
  const SIGHT = 160; // (m: so far off the drivers' mistakes are worth making, core/rules/driver.js)
  const FAR = 150, DRAW_R = 450, nearAgents = [];
  const shown = new Map(); // parked id → {obj, kind}
  const pools = new Map(); // poolKey → [vehicle objects]
  const heroTraffic = new Map(); // agent id → { id, kind, variant, paint, vehObj, rider, ... }
  const heroVehPool = new Map(); // `${kind}|${variant}|${paint}` → [vehObj]
  const heroRiderPool = new Map(); // `${char}|${hat}` → [Character]
  const poolSize = (m) => { let n = 0; for (const a of m.values()) n += a.length; return n; };
  const putPool = (m, k, item, maxCap) => {
    item.setDamage?.(null); // (whole again for the next one)
    if (poolSize(m) >= maxCap) { item.dispose?.(); return true; }
    (m.get(k) || m.set(k, []).get(k)).push(item);
    return false;
  };
  const liveTrafficIds = new Set();
  let debris = null, lastAt = null; // (world/debris.js; where the player on foot was a frame ago)
  let car = null, carStill = 0, ambulance = null, jobPassenger = null, world = null, C = null, gen = 0, npcOverrides = null, extraObstaclesFn = null;
  const hiddenAgents = new Map(); // stolen AI traffic ids -> expiry timestamp ms
  const marked = new Map(); // agent id → the health of one that was lifted and drives on with its damage
  const offs = new Map(); // (agent id → at which dz nobody sits any more: staysBehind)
  const catalogPending = new Set();

  registerPoolPruner(() => {
    let freed = 0;
    for (const [k, list] of heroVehPool) {
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i]?.isCatalog) { list[i].dispose?.(); list.splice(i, 1); freed++; }
      }
      if (!list.length) heroVehPool.delete(k);
    }
    for (const [k, list] of pools) {
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i]?.isCatalog) { list[i].dispose?.(); list.splice(i, 1); freed++; }
      }
      if (!list.length) pools.delete(k);
    }
    return freed;
  });

  function isCleanMode() {
    return world?.lodTier === "clean" || charQuality() === "clean";
  }

  /** The rigged base model a kind is drawn with where the catalogue has none for it. */
  const baseModel = (kind) => (vehicleIds().includes(kind) ? kind : kind === "ambulance" ? "suv" : KINDS[kind]?.bike ? "bicycle" : "sedan");
  /** The catalogue's model a vehicle is, for good (street/fleet.js), or null: the light look draws the plain ones near by. road: the traffic's own kind of it, n: its number, kind: its class of body. */
  const modelAs = (road, n, variant, kind) => (isCleanMode() ? null : modelFor(road, n, SERVICE_FLEET[variant] ? variant : null, kind));
  let shares = null;
  /** … of one that stands somewhere: what it was when it came there, else by the road's own shares. */
  function parkedModel(p) {
    const base = vehicleIds(), was = p.asRidden || p.visualId; if (was && (p.asRidden || !base.includes(was))) return base.includes(was) ? null : was;
    if (KINDS[p.kind]?.watercraft) return null;
    const n = hash(String(p.id)); return modelAs(VI[p.variant] != null ? p.variant : parkedAs(p.kind, n, (shares ||= mixFor(null))), n, p.variant, p.kind);
  }
  /** [length, width, height] of a vehicle's own model (drive/crash.js hullOf; a two-wheeler keeps its kind's height: how it lies on its side goes by it), null: it goes by its kind's, undefined: not known yet. */
  function dimsOf(p, model = parkedModel(p)) {
    if (!model || vehicleIds().includes(model)) return null;
    const s = modelSize(model), d = s ? [...s, kitInfo(`st_${model}`)?.size[1] ?? BODY[p.kind]?.[2]] : catalogSpec(model)?.dims_m; return d && BODY[p.kind] && Object.assign([d[0], d[1], KINDS[p.kind].bike ? BODY[p.kind][2] : d[2]], { lights: catalogSpec(model)?.lights }); /* (lights: where its lamps and its horn sit: drive/dents.js) */
  }
  const failed = new Map(); // what could not be read, or found no room → when (asked again after a while)
  function queueCatalogModel(id, light = true) {
    const key = light ? `${id}~` : id;
    if (isCatalogVehicleReady(id, light) || catalogPending.has(key) || catalogPending.size >= 4 || performance.now() - (failed.get(key) ?? -1e9) < 8000) return;
    catalogPending.add(key);
    loadCatalogVehicle(id, light).then((s) => { if (s) failed.delete(key); else failed.set(key, performance.now()); }).finally(() => catalogPending.delete(key));
  }
  /** The body a vehicle is drawn with near by, {visualId, catalogId}: its own model, asked for here; null while that is not in: what stands for it from afar (systems/traffic.js) stands there till then,
   *  never another model. Without a model: the plain one of its kind. */
  function bodyOf(model, kind) {
    if (!model) return { visualId: kind, catalogId: null };
    if (isCatalogVehicleReady(model)) return { visualId: model, catalogId: model };
    queueCatalogModel(model); return null;
  }
  /** The catalogue's list, once the street is drawn: from then on what is near asks for its models. */
  const prefetchVehicles = async ({ isStopped = null } = {}) => { if (world && !isCleanMode() && !isStopped?.()) await loadCatalogManifest(); };

  function sceneProvince() {
    const sc = C || S?.C;
    return S?.province || sc?.state_abbr || stateAbbrFromCityId(sc?.id) || "HN";
  }
  function resolveVehIdentity({ id = "", kind = "scooter", variant = null, paint = null, livery = null, seed = 0, existingPlateSpec = null, catalogId = null } = {}) {
    const v = variant || "";
    const livKey = typeof livery === "string" ? livery : livery?.key || null;
    const sc = C || S?.C;
    const plateSpec = existingPlateSpec && existingPlateSpec.text
      ? existingPlateSpec
      : makePlateSpec({
          stateAbbr: sceneProvince(),
          cityId: sc?.id || "",
          kind,
          variant: v,
          seed,
          id: String(id || seed || kind),
          catalogId: catalogId || "",
        });
    let modelSpec = resolveVehicleModel({ kind, variant: v, paint: paint || "", livery: livKey, seed, id: String(id || "") });
    const cs = catalogId ? catalogSpec(catalogId) : null;
    if (cs) {
      const hasBrandPrefix = cs.brand && cs.name && cs.name.toLowerCase().startsWith(cs.brand.toLowerCase());
      const label = cs.name ? (hasBrandPrefix || !cs.brand ? cs.name : `${cs.brand} ${cs.name}`) : modelSpec.hudLabel;
      modelSpec = {
        ...modelSpec,
        catalogId,
        modelId: catalogId,
        brand: cs.brand || modelSpec.brand,
        displayName: cs.name || modelSpec.displayName,
        shortName: cs.name || modelSpec.shortName,
        hudLabel: label,
      };
    }
    return {
      plateSpec,
      plate: plateSpec?.text || null,
      modelSpec,
      modelLabel: modelSpec.hudLabel,
      livery: modelSpec.livery,
    };
  }
  function stampCarMeta(targetCar, st, meta, variant) {
    if (meta) {
      targetCar.plateSpec = meta.plateSpec || null;
      targetCar.plate = meta.plate || null;
      targetCar.livery = meta.livery || null;
      targetCar.modelSpec = meta.modelSpec || null;
      targetCar.modelLabel = meta.modelLabel || null;
    }
    if (st) {
      st.id = targetCar.id;
      st.variant = variant ?? targetCar.variant ?? null;
      st.paint = targetCar.paint;
      if (meta) {
        st.plateSpec = meta.plateSpec || null;
        st.plate = meta.plate || null;
        st.livery = meta.livery || null;
        st.modelSpec = meta.modelSpec || null;
        st.modelLabel = meta.modelLabel || null;
        if (st.dyn) st.dyn.modelSpec = meta.modelSpec || null;
      }
    }
  }

  /** The crowd library (chars.js loadChars) and npc.json; with a look code also that figure's LOD0 (loadChar), so
   * figure(code) can make it. → true when ready. */
  async function init(code, again = false) {
    const joined = !!ready;
    loadHurt().then(setHurt, () => {}); // (without it blows still dent, no part comes loose)
    loadPhysics().then(setClay, () => {}); // (without it a pot only falls over)
    ready ??= Promise.all([loadChars(), fetch(new URL("data/game/npc.json", document.baseURI)).then((r) => (r.ok ? r.json() : null)).catch(() => null)])
      .then(([lib, n]) => { N = n; if (!lib) ready = null; return !!lib; }); // (a failed load is tried again on the next call)
    if (code != null && isNewPlayer()) import("./people/player.js").then((p) => p.fetchLook(code, peopleFile)).catch(() => {}); // (beside the library: asked for again below, where a failure is told)
    const ok = await ready;
    // a call that joined a load which then failed (asked while it was still pending, e.g. once the network is back)
    // tries once on its own instead of returning that load's false
    if (!ok && joined && !again) return init(code, true);
    if (!ok || code == null) return ok;
    if (!isNewPlayer()) return loadChar(lookChar(code).id);
    P ??= await import("./people/player.js"); const got = await Promise.all([loadChar(lookChar(code, true).id), P.fetchLook(code, peopleFile).catch((e) => { console.warn("people/player:", e.message); return false; })]); return got.every(Boolean);
  }
  /** The player's figure ch in the hero's costume or in its own clothes again (people/player.js), once their files are here, the GPU can draw it and `still()` wants it: until then the one it has stays, then body, hat and flag change in one picture (ch.worn). */
  async function costume(ch, code, on, still) {
    if (!P || !ch.follow) return; if (on) await P.fetchLook(code, peopleFile, true);
    const want = () => ch.follow && still() && !!ch.worn !== on, fig = want() && P.newFigure(ch, code, on); if (!fig) return;
    const F = P.fitting(ch, fig, world.scene), t0 = performance.now(); while (want() && world.stage.known && !fig.meshes.every(world.stage.known) && performance.now() - t0 < 10000) await new Promise((ok) => setTimeout(ok, 16));
    if (!want()) return F.off(); F.on(); ch.worn = on;
  }
  /** Until the GPU has drawn all of the new player o once as nothing (people/player.js fitting), or `still()` no longer wants it → whether it does. draw: a picture, where none are being made. */
  async function tryOn(o, still, draw) {
    const c = o.userData.char, fig = c?.follow?.fig, known = world?.stage?.known; if (!fig || !known) return still();
    c.follow.dispose(); c.follow = null; const F = P.fitting(c, fig, world.scene), t0 = performance.now(); while (still() && !fig.meshes.every(known) && performance.now() - t0 < 10000) { draw(); await new Promise((ok) => setTimeout(ok, 16)); }
    if (!still()) { F.off(); return false; } F.on(); return true;
  }
  /** A new scene: crowd, road graph (idle), traffic, parked vehicles. */
  /** The traffic keeps its body off trunks, posts and parked vehicles beside its lane (a lorry's corner in a bend, core/rules/solid.js):
   *  a little to the other side, eased, in its drawing here; the shared sim goes on as for everyone. */
  const inside = new Map(); // a struck vehicle's id → who still sits in it: {p: its row, c: their figure (null: never drawn), v3: the model they sit in, still: s it has not moved}
  const enters = new Map(); // agent id → {x, y, h}: who got on again, on the way into the lane (people/mount.js joins)
  const aside = new Map();
  function sidestep(dt) {
    for (const [id, q] of aside) if (!q.seen) aside.delete(id); else q.seen = false;
    /** The other vehicles round a, as drawn (who comes later in the list is not moved yet), each with the ground it covers in the next half second. */
    const beside = (a, i, R) => { const out = []; nearAgents.forEach((b, j) => { if (j === i || Math.abs(b.x - a.x) > R || Math.abs(b.y - a.y) > R || (b.alpha ?? 1) < 0.5) return; const K = VEH[b.kind], o = j > i ? aside.get(b.id)?.o || 0 : 0, c = Math.cos(b.h), s = Math.sin(b.h), D = (b.v || 0) * 0.5; out.push({ x: b.x - s * o + (c * D) / 2, y: b.y + c * o + (s * D) / 2, h: b.h, L: (b.len || K.lenM) + D, W: (b.w || K.wM) + 0.1 }); });
      for (const p of car ? [...parked, car.st] : parked) { const B = hullOf(p); if (B && !p.pose && Math.abs(p.x - a.x) < R && Math.abs(p.y - a.y) < R) out.push({ x: p.x, y: p.y, h: p.h, L: B[0], W: B[1] }); } return out; };
    const herd = (world.beasts?.(S.px, S.py, 100) || []).filter((b) => b.L > 1.2 && (b.z0 || 0) < 0.3); // (a buffalo that stands beside the lane, no part of it on the carriageway: the sim is not told of it, and a scooter went 0.3 m into its rump)
    for (const [i, a] of nearAgents.entries()) {
      if (Math.abs(a.x - S.px) > 90 || Math.abs(a.y - S.py) > 90) continue; const V = VEH[a.kind], L = (a.len || V.lenM) / 2, w = (a.w || V.wM) / 2, c = Math.cos(a.h), s = Math.sin(a.h), far = 3 + (a.v || 0) * 0.8; let to = 0; // (far: seen early enough to be beside it in time)
      const D = [...(world.space?.occ?.near(a.x, a.y, L + 2 + far, rootedKey) || []), ...world.posts(a.x, a.y, L + 2 + far, true)]; for (const p of parked) if (!p.loose && BODY[p.kind] && Math.abs(p.x - a.x) < L + 3 + far && Math.abs(p.y - a.y) < L + 3 + far) D.push(...(p.pose && TWO_WHEELS.has(p.kind) && asLies(p).fall ? lyingBike(asLies(p)) : bodyDiscs(p.x, p.y, p.h, hullOf(p)[1], hullOf(p)[0]))); for (const b of herd) if (Math.abs(b.x - a.x) < L + 3 + far && Math.abs(b.y - a.y) < L + 3 + far) D.push(...bodyDiscs(b.x, b.y, b.h, b.W, b.L, true));
      for (const [x, y, r] of D) { const f = (x - a.x) * c + (y - a.y) * s, l = -(x - a.x) * s + (y - a.y) * c, need = w + r + 0.1 - Math.abs(l); if (f < -L - r || f > L + r + far || need <= 0) continue; const k = -Math.sign(l || 1) * need; if (Math.abs(k) > Math.abs(to)) to = k; }
      const inWall = (o) => bodyDiscs(a.x - s * o, a.y + c * o, a.h, w * 2, L * 2, true).some(([x, y, r]) => world.block.built(x, y, r)); let q = aside.get(a.id);
      if (!q) { if (!to) continue; aside.set(a.id, (q = { o: 0 })); } q.seen = !!to || Math.abs(q.o) > 0.01; to = Math.max(-1.2, Math.min(1.2, to)); if (to && inWall(to) && !inWall(0)) to = 0; if (to) to = slideRoom({ x: a.x, y: a.y, h: a.h, L: L * 2, W: w * 2 }, to, beside(a, i, L + 14)); /* (nor into the one beside it: a car that stood slid 0.24 m into a scooter; and back again in time for one that comes past) */ const o = q.o + Math.max(-1.5 * dt, Math.min(1.5 * dt, to - q.o)), him = (o) => (car || S.air || (S.feetZ || 0) > 1.5 ? 0 : depth({ x: S.px, y: S.py, r: 0.25 }, { x: a.x - s * o, y: a.y + c * o, h: a.h, L: L * 2, W: w * 2 })); if (!(him(o) > Math.max(0.02, him(q.o)))) q.o = o; /* (not into who stands beside it: it slid 0.08 to 0.35 m into the player) */ a.x -= s * q.o; a.y += c * q.o;
    }
  }
  /** Both have moved since the player's vehicle met them (drive/vehicle.js): what came into it this frame is set back to its skin
   *  (4 cm in, so that the next step still finds the blow; 5 are too many: rules/solid.js). */
  /** The traffic's a is on the player's own street, not on the bridge over it or under it. */
  const onLevel = (a) => world?.stage?.here?.(a.x, a.y, a.way ?? null) ?? true;
  const held = new Map(); // (those of the traffic the player on foot stopped: id → how far each is set back, drive/hold.js)
  const MOST = 600, APART_R = 130; // vehicles set apart, the nearest: whatever becomes of the list, a picture stays payable; m: farther off nobody sees 0.1 m of one in another
  function apartFromCar(dt = 0) {
    // (two of the traffic side by side come onto a narrower stretch: their lanes close in a few frames, 0.12 m into one another in Cà Mau; each gives half; in a knot of waiting motorbikes the one that gives way comes into the next: some rounds, till none is in another)
    // (the pairs that can touch, sought once along x and gone through as they stand in the list; and the level of each once: a rush hour's hundreds were compared each with each, in every round)
    const N = nearAgents.filter((a) => (a.alpha ?? 1) >= 0.5 && Math.abs(a.x - S.px) < APART_R && Math.abs(a.y - S.py) < APART_R), far = (a) => Math.hypot(a.x - S.px, a.y - S.py), level = new Map(), on = (a) => level.get(a) ?? (level.set(a, onLevel(a)), level.get(a)), P = closePairs(N.length > MOST ? N.sort((a, b) => far(a) - far(b)).slice(0, MOST) : N, (a) => a.len || VEH[a.kind].lenM), went = new Map(); let look = 0; // (went: when one was last moved here; a pair is looked at again only when one of the two was since)
    for (let n = 0, more = true; more && n < 6; n++) { more = false; for (const pair of P) {
      const [i, k, was = -1] = pair; look++; if (was >= 0 && !(went.get(i) > was) && !(went.get(k) > was)) continue; pair[2] = look; const a = N[i], b = N[k]; if (Math.abs(a.x - b.x) > 14 || Math.abs(a.y - b.y) > 14) continue;
      const V = VEH[a.kind], U = VEH[b.kind], L = a.len || V.lenM, M = b.len || U.lenM; if (Math.hypot(a.x - b.x, a.y - b.y) > (L + M) / 2 + 1) continue;
      const c = boxContact({ x: a.x, y: a.y, h: a.h, L, W: a.w || V.wM }, { x: b.x, y: b.y, h: b.h, L: M, W: b.w || U.wM }); if (!(c?.depth > 0.04) || (a.way !== b.way || !a.way) && on(a) !== on(b)) continue; // (the level last: it asks for the ground's height, and nearly no pair touches; on one way they are on one level)
      const q = Math.min(0.5, c.depth - 0.04), free = (o, l, w, k) => !bodyDiscs(o.x + c.nx * k, o.y + c.ny * k, o.h, w, l, true).some(([x, y, r]) => world.block.built(x, y, r)), A = free(a, L, a.w || V.wM, q), B = free(b, M, b.w || U.wM, -q); if (!A && !B) continue; /* (beside a house wall the other one gives all of it: a scooter was pressed into the wall, Tôn Thất Thiệp) */ const s = A && B ? 0.5 : +A;
      a.x += c.nx * q * s; a.y += c.ny * q * s; b.x -= c.nx * q * (1 - s); b.y -= c.ny * q * (1 - s); more = true; if (s) went.set(i, look + 0.5); if (s < 1) went.set(k, look + 0.5);
    } }
    if (!car && !S.livingData?.playerRagdoll) for (const o of parked) { const B = o.loose && !o.pose && hullOf(o); if (!B || Math.abs(o.x - S.px) > 5 || Math.abs(o.y - S.py) > 5 || (S.feetZ || 0) > 1) continue; const d = depth({ x: S.px, y: S.py, r: 0.25 }, { x: o.x, y: o.y, h: o.h, L: B[0], W: B[1] }); if (d > 0.05) { const u = o.x - S.px, v = o.y - S.py, n = Math.hypot(u, v) || 1, x = o.x + (u / n) * d, y = o.y + (v / n) * d, me = { x, y, h: o.h, L: B[0], W: B[1] }; if (parked.some((p) => p !== o && BODY[p.kind] && !p.pose && Math.abs(p.x - x) < 9 && Math.abs(p.y - y) < 9 && boxContact(me, { x: p.x, y: p.y, h: p.h, L: hullOf(p)[0], W: hullOf(p)[1] })?.depth > 0.05)) continue; o.x = x; o.y = y; } } // (never into another one; a thrown body pushes nothing away as a walker does)
    if (!car && !S.air) for (const a of nearAgents) { // (on foot: the one that hits the player stops at the skin; social/bubble.js strikes)
      if (Math.abs(a.x - S.px) > 12 || Math.abs(a.y - S.py) > 12 || (a.alpha ?? 1) < 0.5 || !onLevel(a)) { held.delete(a.id); continue; } const V = VEH[a.kind], L = a.len || V.lenM, c = Math.cos(a.h), s = Math.sin(a.h), f = (S.px - a.x) * c + (S.py - a.y) * s, l = (S.py - a.y) * c - (S.px - a.x) * s;
      const q = held.get(a.id) || {}, back = holdBack(q, f, l, L / 2 + 0.25, (a.w || V.wM) / 2 + 0.25, a.v || 0, dt); if (back) { held.set(a.id, q); a.x -= c * back; a.y -= s * back; continue; } held.delete(a.id); const d = depth({ x: S.px, y: S.py, r: 0.25 }, { x: a.x, y: a.y, h: a.h, L: a.len || V.lenM, W: a.w || V.wM });
      if (d > 0.02) { const k = Math.min(Math.abs(f), Math.max(0, L / 2 + 0.2 - Math.abs(f))) * -Math.sign(f || 1); a.x += c * k; a.y += s * k; }
    }
    const st = car?.st, B = st && hullOf(st); if (!B || KINDS[st.kind].watercraft) return; if (ride.x !== st.x || ride.y !== st.y || ride.h !== st.h) { place(); S.px = st.x; S.py = st.y; } /* (the physics moved it since) */ const me = { x: st.x, y: st.y, h: st.h, L: B[0], W: B[1] };
    for (const [L, own] of [[nearAgents, 0], [parked, 1]]) for (const o of L) {
      if (Math.abs(o.x - st.x) > 14 || Math.abs(o.y - st.y) > 14 || (own ? o.body || o.pose || !BODY[o.kind] || KINDS[o.kind]?.watercraft : (o.alpha ?? 1) < 0.5 || !onLevel(o))) continue;
      const [l, w] = own ? hullOf(o) : [o.len || VEH[o.kind].lenM, o.w || VEH[o.kind].wM], c = boxContact(me, { x: o.x, y: o.y, h: o.h, L: l, W: w }); if (c?.depth > 0.04) { o.x -= c.nx * (c.depth - 0.04); o.y -= c.ny * (c.depth - 0.04); }
    }
  }
  async function onWorld(w, scene) {
    drop();
    const my = ++gen; // (after drop(): it bumps gen too)
    world = w; C = scene;
    // (each parked vehicle as its box; loose: a body for the physics near the player, that a push moves: no wall to them)
    w.stage?.bodies?.push((put) => { for (const p of parked) { const B = hullOf(p); if (B && !p.pose && !p.loose && !KINDS[p.kind]?.watercraft) put({ cls: "parked", id: p.id, ...(p.fall && TWO_WHEELS.has(p.kind) ? groundOf(p) /* (bars and all) */ : { x: p.x, y: p.y, h: p.h, L: B[0], W: KINDS[p.kind]?.bike ? Math.min(0.5, B[1]) : B[1] }), z0: 0, z1: p.fall ? 0.5 : B[2], loose: !!p.body, mine: !!(p.asRidden || p.mine || p.agent && p.fall) /* (it was not there when the things round it went out: one the player left, or one that lies and waits for its rider; what goes home passes over it or waits: physics/street.js) */ }); } });
    debris = createDebris(w.scene, { ground: (x, z) => w.surface(x, -z), solid: (x, z, r) => w.block?.hit(x, -z, r) || w.solidStill?.(x, -z, r) });
    if (C.occupier_built) return; // Hoàng Sa: no locals, traffic or parked vehicles among the structures built under the occupation
    docked = (w.space?.dockedBoats || []).map((b) => ({ ...b, rideable: true }));
    if (docked.length) parked = [...docked];
    for (let n = 0; !(await init()); n++) { if (my !== gen) return; await new Promise((ok) => askAgain(ok, n + 1)); } // (one of its files did not come: else a town without people and vehicles until the next one)
    if (my !== gen) return;
    if (docked.length) drawParked();
    const isClean = w.lodTier === "clean" || charQuality() === "clean";
    const far = isClean ? 105 : FAR;
    crowd = new Crowd(w.scene, { near: isClean ? 12 : 36, nearR: isClean ? 30 : 48, farR: far, frames: isClean ? 4 : 8, lod2R: isClean ? 42 : 70, shadows: !isClean,
      impostors: !isClean, renderer: w.renderer?.isWebGLRenderer ? w.renderer : null, cell: [48, 96] }); // (impostors beyond lod2R on real; clean/WebGPU: LOD2 meshes)
    if (crowd.street) crowd.street.known = w.stage?.known; // (w itself has none)
    crowd.sees = (h) => h.dEye < 1.5 || (_seen.set(h.x, h.y, h.z).project(w.camera).z < 1 && Math.abs(_seen.x) < 1.5); // (a shoulder at the edge counts)
    w.cutCrowd(far);
    const get = (f) => fetch(new URL(`data/${f}`, document.baseURI)).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    let L3;
    [vehmix, schools, places, L3] = await Promise.all([vehmix ?? get("vehmix.json"), schools ?? get("schools.json"), places ?? get("life_places.json"), LIFE3D().catch((e) => console.warn("life3d: not loaded", e))]);
    if (my !== gen) return;
    life = L3?.createLife({ world: w, C, crowd, vehmix, schools, places, ms: S.hourMs?.() ?? null }); // (core/life: groups at the parks, lakes, markets, pagodas and shop fronts)
    w.setPeopleSolid?.(life ? (x, y, r, fx, fy) => life.strollerAt(x, y, r, fx, fy) : null, life ? () => life.figures() : null); // (the groups' strollers: solid to the player)
    const idle = globalThis.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 1500 }) : (f) => setTimeout(f, 50);
    // the world core's OSM road graph (one-way streets, turn restrictions, mapped lights, maxspeed) for the roads the
    // scene draws (classes 0–4); the scene's own rows when the file is missing
    const core = C.coreRoads ? decodeRoads(C.coreRoads.doc, DRIVEN) : C.open ? null : await loadRoads(C.id, { base: new URL("data/core/roads/", document.baseURI).href, keep: DRIVEN }); // (the scene's file, fetched once by mode.js)
    if (my !== gen) return;
    idle(() => {
      if (my !== gen) return;
      const t0 = performance.now();
      graph = graphFor({ core, roads: C.roads || [], half: C.half_m }); // (the 2D map's sim builds the same: core/simworker.js)
      tubes = new Set(graph.edges.filter((e) => e.flags & 16).map((e) => e.osm)); deep = deepWays(graph.edges, C.roads || []); // (core/roads.js F.tunnel: lamps on by day too)
      if (S.livingData?.world) S.livingData.world.roadGraph = graph;
      S.stats.graphMs = Math.round(performance.now() - t0);
      w.setSignals?.(pedSignals(graph, (g, n, e, t) => told(sim?.posts?.(), n, e) ?? lightAt(g, n, e, t))); // (zebra crossers walk on the pedestrian phase: the same graph the sim drives, worker or not)
      w.setLightGraph?.(graph, heads); // (the traffic lights drawn on the same graph: systems/signals.js)
      // the world core's shared sim (core/sim.js): the scene's whole traffic, the same as the 2D map shows at this time;
      // drawn here within DRAW_R of the player (the old illustrative background vehicles beyond)
      sim = createSharedSim({ scene: C.id, tourist: C.id === "hn", region: C.map ? vehRegionAt(vehmix, C.map.x, C.map.y) : null, doc: core?.doc, roads: C.roads || [], half: C.half_m, graph, frame: C.map && frameOf(C) }); // (a Web Worker when it can: core/simclient.js)
      w.setTraffic(nearAgents, DRAW_R);
      // the standing signs, the photographed ones too, speak to the traffic, the dashboard and the parked vehicles alike (core/law.js)
      const stage = w.stage || {}; // (the world as its systems build it: systems/signs.js, street_measured.js)
      let lawSig = "";
      stage.onSigns = () => {
        if (my !== gen || !stage.signs || !signDoc()) return;
        const L = stage.signs.spots, sig = () => `${L.length}|${L.at(-1)?.x}|${stage.measured?.law.length || 0}`; if (sig() === lawSig) return; // (laid anew without a change: nothing to read)
        const S0 = S.stats.law, R = soundRows(graph, lawRows([...L, ...(stage.measured?.law || [])], signDoc()));
        settleSigns(L, R); lawSig = sig(); // (no sign stands that the traffic could not obey)
        S.stats.law = { rows: R.rows, bound: R.bound, turned: [...(S0?.turned || []), ...R.turned], doubt: [...(S0?.doubt || []), ...R.doubt] }; sim.signs(R.rows);
      };
      stage.onSigns();
      const warm = () => { if (my === gen && sim && !sim.advance(Date.now() / 1000, 30)) idle(warm); }; // catch up in idle slices
      warm();
    });
  }
  function clearHeroTraffic() {
    for (const e of heroTraffic.values()) {
      e.rider?.dispose?.(); for (const p of e.back) p.c.dispose();
      e.vehObj?.dispose?.();
    }
    heroTraffic.clear();
    for (const list of heroVehPool.values()) for (const v of list) v.dispose?.();
    for (const list of heroRiderPool.values()) for (const r of list) r.dispose?.();
    heroVehPool.clear();
    heroRiderPool.clear();
    liveTrafficIds.clear();
    world?.setLiveTrafficIds?.(null);
  }
  function clearJobPassenger() {
    if (!jobPassenger) return;
    jobPassenger.charObj?.dispose?.();
    jobPassenger = null;
  }
  function drop() {
    gen++;
    clearHeroTraffic();
    clearJobPassenger();
    life?.dispose(); life = null;
    debris?.dispose(); debris = null;
    crowd?.dispose(); crowd = null; members.clear(); dynamicMembers.clear(); directing.clear();
    for (const s of shown.values()) s.obj.dispose();
    for (const list of pools.values()) for (const o of list) o.dispose();
    shown.clear(); pools.clear();
    if (car) { car.v.dispose(); car = null; }
    clearPlateTextureCache();
    clearBadgeCache();
    prunePaintedCache();
    catalogPending.clear();
    layBays([]); sim?.close(); sim = null; graph = null; walls = []; wallsAt = null; parked = []; docked = []; parkedAt = wasAt = null; mine = null; hiddenAgents.clear(); enters.clear(); for (const q of inside.values()) q.c?.dispose(); inside.clear(); marked.clear(); extraObstaclesFn = null; ambulance = null;
    world?.setTraffic?.(null); world?.setRide?.(null);
    who.clear(); behind.clear(); world = null; C = null; // (the released scene is not kept alive by these closures: mode.release)
  }

  // --- the player's figure --------------------------------------------------------------------------------------------
  /** A rigged figure with the avatar() interface (userData.anim(dt, 0..1, run), dispose), or null until init(code)
   * resolved. While its LOD0 streams in, the same character's LOD1 (the crowd's, already loaded): one person, one
   * design, never the procedural chibi among the rigged crowd (the mode swaps LOD0 in when it lands). own: the player's
   * figure (close-range face), else another player's (a local's). */
  function figure(code, own = true) {
    const neu = own && isNewPlayer(), { id, ...opt } = lookChar(code, neu), c = character(id, opt) || character(id, { ...opt, lod: 1 });
    if (!c) return null;
    if (own) c.face(true); // (the player's own figure and the dialog preview: close-range face, real quality only; LOD1 has none)
    const o = c.object;
    o.userData.char = c; o.userData.top = c.top;
    if (neu && (c.lod || !P?.newPlayer(c, code))) { c.wait = true; for (const x of [c.mesh, c.hairMesh, c.cards, c.faceMesh]) if (x) x.visible = false; } // (nothing is seen until its pieces are read: init(code))
    const pace = paceOf(id);
    // f (the player's own figure, mode.js): {v: its true speed (m/s), pose: a clip in place of the gait (in the air:
    // air.js poseOf; swimming), rate: that clip's speed (m/s) to keep its stroke with the ground}; a pose clip
    // not yet loaded keeps the gait: people-air (jump, fall, swim; 7 kB) is fetched with the figure, not at the first pose (he walked in deep water). Others: k 0..1 of their walk or run pace.
    // The air clips (jump, fall) play at AIR_TS: their arms' loop at full speed read busy, more than the reference's.
    let asked = false, lay = null;
    o.userData.anim = (dt, k, run, f = null) => {
      if (!asked && f) { asked = true; loadPart("people-air"); }
      if (!o.userData.seated) {
        if (f?.pose && hasClip(f.pose)) { const a = c.play(f.pose, AIR_FADE); a.timeScale = f.rate ? Math.max(0.5, f.v / f.rate) : AIR_TS[f.pose] ?? 1; }
        else c.move(f ? f.v : k * pace[run ? 1 : 0], f ? AIR_FADE : 0.25);
      }
      if (f && own) { c.layer = lay ??= playerLayer(c, rig()); Object.assign(lay.st, { v: f.v || 0, pose: o.userData.seated ? "seat" : f.pose && hasClip(f.pose) ? f.pose : null, living: f.living || null, footGround: f.footGround || null, lookTarget: f.lookTarget || null, dt }); }
      c.update(dt);
      c.follow?.frame(dt, f ? f.v || 0 : 0, !o.userData.seated && !!c.mix && !(f?.living?.hitT > 0), f?.footGround || null); // (the new body on it: people/follow.js, a switch)
      if (c.follow?.first) { c.follow.first = false; o.updateMatrixWorld(true); c.follow.pose(); } // (just put on: the hat goes on its head before the picture; drawn before the body, it was gone for one)
    };
    // the stop's time constant (mode.js glide on release): the body's remaining way, v × tau, ends as the gait reaches its
    // next feet-under-the-body phase (STOP.phase, every half cycle), within STOP.tau; no gait playing: the default
    o.userData.stopTau = (v) => {
      const a = c.mix && [...c.mix].find((x) => x.isRunning() && x.timeScale > 0 && x.weight > 0.3 && x.getClip().duration > 0.3 && /walk|run|sprint/.test(x.getClip().name));
      if (!a) return null;
      const d = a.getClip().duration, ph = (a.time / d) % 1, hz = a.timeScale / d, left = (((STOP.phase[v < STOP.fast ? 0 : 1] - ph) % 0.5) + 0.5) % 0.5;
      return Math.max(STOP.tau[0], Math.min(STOP.tau[1], (left / hz) * STOP.k));
    };
    o.userData.dispose = () => c.dispose();
    return o;
  }

  // --- each frame -------------------------------------------------------------------------------------------------------
  const ws = [];
  const _crowdAnchor = { x: 0, z: 0 }; let since = null, sinceT = 0; // (sim's first picture)
  function frame(dt, clock, eye) {
    if (!world || !crowd) return;
    const c0 = performance.now();
    if (sim) {
      // (the ridden body grown by how far it moves in one of the sim's fixed steps: the sim sees it only at its steps, and a
      // bicycle backing off a bump drove into a motorbike's path between two of them)
      const baseObst = car ? { x: car.st.x, y: car.st.y, v: car.st.v, r: Math.max(KINDS[car.st.kind].r, BODY_L / 2) + Math.abs(car.st.v) * SIM_DT } : { x: S.px, y: S.py, v: 0, r: 0.6, ...((S.livingData?.vitals?.state ?? "ok") !== "ok" && { pass: true, hurt: true }) };
      { const { x, y } = baseObst, z = world.surface(x, y), deck = z - world.surfaceOn(x, y, "low") > 2 || (world.surfaceOn(x, y) - z > 2 ? false : undefined); if (deck !== undefined) baseObst.deck = deck; } // (who drives under the bridge does not brake for him on it, nor the other way round)
      carStill = car && Math.abs(car.st.v) < 0.1 ? carStill + dt : 0; // (the player's vehicle standing in the road over 4 s: gone round like one left there)
      const own = carStill > 4 && baseObst.deck === undefined /* ponytail: a vehicle left on a bridge is waited for, not gone round: pass.js knows no levels */ && BODY[car.st.kind] ? bodyDiscs(car.st.x, car.st.y, car.st.h, hullOf(car.st)[1], hullOf(car.st)[0], true).map(([x, y, r]) => ({ x, y, v: 0, r, pass: true })) : [baseObst];
      const extraObst = extraObstaclesFn ? extraObstaclesFn() : [];
      const obst = [...own, ...(world.crossers?.() || []), ...(Array.isArray(extraObst) ? extraObst : []), ...strays(), ...(world.onRoad?.() || []), ...inLanes()];
      { const wet = world.stage?.rainLevel > 0.05; for (const o of obst) o.wet = wet; } // (the drivers near the player brake as a wet road lets them)
      const hour = vnHour(S.hourMs?.() ?? clockNow());
      world.stage?.carsStand?.(false); { const d = S.stream?.detail; if (since !== sim) { since = sim; sinceT = c0; } else if (sinceT && ((d && !d.waiting) || c0 - sinceT > 60000)) sinceT = 0; } const wait = sinceT > 0; /* (the rush hour's crowd drives in once the squares round the player stand, a minute at most: both at once took a third of the pictures of the first half minute) */ sim.advance(Date.now() / 1000, 6, obst, { x: S.px, y: S.py, hour, human: { x: S.px, y: S.py, r: SIGHT, wait }, r: DRAW_R * 1.5 /* (drawn in a square round the player: its corners) */ }); // (a joining view catches up in slices of a few ms)
      nearAgents.length = 0;
      const nowMs = Date.now(), met = sim.crashes?.() || [];
      for (const [aid, exp] of hiddenAgents) { // (one that left the sim comes back when its vehicle here is gone: never two of it)
        if (nowMs < exp || car?.id === `ai_${aid}`) continue;
        const i = parked.findIndex((p) => p.id === `ai_${aid}`);
        if (i >= 0) { if (Math.hypot(parked[i].x - S.px, parked[i].y - S.py) < 60) continue; parked.splice(i, 1); holdParked(); } // (towed away once the player is far off)
        hiddenAgents.delete(aid);
      }
      for (const a of sim.agents) if (Math.abs(a.x - S.px) < DRAW_R && Math.abs(a.y - S.py) < DRAW_R) { const m = deep?.get(a.way), f = m ? mouthFade(m, a.x, a.y) : 1; if (f) nearAgents.push(f < 1 ? { ...a, alpha: (a.alpha ?? 1) * f } : a); } // (into a tunnel that is not drawn: gone past its mouth)
      met.push(...(S.stream?.detail?.agents(S.px, S.py, Date.now() / 1000, 4, obst, nearAgents, DRAW_R, hour, SIGHT, wait) || [])); // C14: the street tiles' own sims off the square
      for (const c of met) ranInto(c);
      for (const p of parked) if (p.dims === undefined) p.dims = dimsOf(p);
      for (const p of parked) if (p.agent && nowMs - p.agent.at > 20000 && !(nowMs - p.agent.asked < 1000) && fit(p) && (!inView(at3(p)) || Math.hypot(p.x - S.px, p.y - S.py) > 120)) call(p, nowMs); // (whoever it was is not back yet: nobody sees them get on)
      for (const p of parked.filter((p) => p.agent?.asked)) { const a = nearAgents.find((a) => a.id === p.agent.id && Math.hypot(a.x - p.x, a.y - p.y) < 13); if (!a) continue; // (it drives on, from where it stands)
        parked.splice(parked.indexOf(p), 1); hiddenAgents.delete(a.id); if (sim.worker !== false) enters.set(a.id, { x: p.x, y: p.y, h: p.h }); if (p.health) marked.set(a.id, p.health); /* (as damaged as it is: whole again when it comes by the next time) */ holdParked();
        const L = S.livingData?.world?.npcs; for (const n of L?.values() || []) if (n.rides === p.id || `${n.id}_`.startsWith(`drv_${a.id}_`) && !inView(at3(n)) /* (he had given up, and it was called behind his back: he stood there, and rode it too) */) { L.delete(n.id); removeDynamicNpc(n.id); } // (its riders are the vehicle's own from this picture on)
      }
      if (hiddenAgents.size) for (let i = nearAgents.length - 1; i >= 0; i--) if (hiddenAgents.has(nearAgents[i].id)) nearAgents.splice(i, 1); // (the tiles' too)
      if (enters.size) { for (const [id, q] of enters) if (nearAgents.some((a) => a.id === id)) q.gone = 0; else if ((q.gone = (q.gone || 0) + dt) > 2) enters.delete(id); /* (not told of for a frame or two, it comes back where it was, not a lane's width aside in what stands there) */ for (const a of nearAgents) { const q = enters.get(a.id); if (q?.turns > 3 && [q, a].every((p) => !inView(at3(p)) || Math.hypot(p.x - S.px, p.y - S.py) > 120) && !standsIn(a)) { enters.delete(a.id); continue; } /* (hemmed in for good, and nobody sees them there nor where the traffic has them: they are in the lane) */ let who = null; for (const n of (q && S.livingData?.world?.npcs.values()) || []) if (inWay(q, n.x, n.y)) { who = n; break; } const by = q && !who && (world.bodies?.(q.x, q.y, 2.5) || []).some((b) => b.cls === "person" && inWay(q, b.x, b.y)); /* (the street's strollers walk on by themselves) */ if (who) S.phys?.returns.asked.set(q, { x: who.x, y: who.y, r: 0.2, fx: q.x, fy: q.y, till: S.phys.now + 0.5 }); /* (they wait until that one has stepped aside) */ if (q && !joins(q, a, dt, !!who || by, shutFor(a, q)) && (q.t = (q.t || 0) + dt) > 1) enters.delete(a.id); } }
      if (sim.worker !== false) sidestep(dt);
      stepLooseVehicles(dt);
      mineSpent(nowMs);
      apartFromCar(dt); world.stage?.carsStand?.(true); // (from here on nobody moves them this picture: systems/traffic.js carsAt)
      if (!car && debris && dt > 0) { // a runner bumps into what is light
        const vx = lastAt ? (S.px - lastAt[0]) / dt : 0, vy = lastAt ? (S.py - lastAt[1]) / dt : 0, v = Math.hypot(vx, vy);
        lastAt = [S.px, S.py];
        if (v > 3.2 && v < 12) bowl({ x: S.px + (vx / v) * 0.35, y: S.py + (vy / v) * 0.35, h: Math.atan2(vy, vx), L: 0.9, W: 0.6 }, vx * 0.6, vy * 0.6, RIDER_KG);
      } else lastAt = null;
      debris?.update(dt, S.px, -S.py, inView);
      S.stats.simMs = (S.stats.simMs || 0) * 0.95 + (performance.now() - c0) * 0.05; // (main-thread traffic ms per frame)
      const theirs = parked.filter((p) => p.agent && p !== mine); // (kept when the parked ones are laid out anew: who was knocked off comes back to it; towed away above once the player is far)
      const parkClean = world.lodTier === "clean" || charQuality() === "clean";
      const parkStep = parkClean ? 40 : 150, parkR = parkClean ? 110 : 260;
      if (wasAt && setDown(0, Math.hypot(S.px - wasAt[0], S.py - wasAt[1]))) parkedAt = null; wasAt = [S.px, S.py]; // (set down 150 to 260 m on he kept the rows round him, and those ahead had never been laid)
      if (!parkedAt || (Math.hypot(S.px - parkedAt[0], S.py - parkedAt[1]) > parkStep && !S.livingData?.mountSeq && !parked.some((p) => (p.pose || p.loose || S.phys?.loose?.has(p)) && Math.hypot(p.x - S.px, p.y - S.py) < 150))) { // (not under someone getting on one, nor while one that was thrown is still to come home: it would be gone)
        const far = (p) => Math.hypot(p.x - S.px, p.y - S.py), went = parkedAt ? Math.hypot(S.px - parkedAt[0], S.py - parkedAt[1]) : Infinity, NEAR = went < parkR ? parkR - parkStep : 6; // (who walked or drove here has the rows round him already; set down elsewhere: only not where he stands)
        const kept = parked.filter((p) => /^p\d/.test(p.id) && p !== mine && !p.agent && !docked.includes(p) && far(p) <= NEAR); // (what stands near him stays as it is: all laid out anew, a cargo tricycle stood in his bicycle, Cà Mau and Cần Thơ)
        parkedAt = [S.px, S.py];
        const fresh = planParked(graph, hash(C.id) + Math.round(S.px / 300) * 31 + Math.round(S.py / 300), { near: { x: S.px, y: S.py }, radius: parkR, cap: (parkClean ? 48 : 120) - kept.length, ok: (x, y) => far({ x, y }) > NEAR && !kept.some((p) => Math.hypot(p.x - x, p.y - y) < 6) && (Math.max(Math.abs(x), Math.abs(y)) < C.half_m - 2 || world.stage?.far?.land?.(x, y) != null) /* (past the square's edge only once its street tile is in: its houses were not known yet, and one stood in a wall, Quảng Ngãi) */ && !world.block.hit(x, y, 1.2) && !world.fences?.(x, y, 1.1).length, space: world.space, size: (kind, i) => { const d = dimsOf({ id: `p${parkN + i}`, kind }); return d ? [d[1], d[0]] : life?.trueSize?.(`vehicle.${KINDS[kind].bike ? "motorbike" : "car"}.${kind}`); } });
        for (const p of fresh) p.id = `p${parkN++}`; // (never the id of one that stays)
        const two = fresh.filter((p) => KINDS[p.kind]?.bike);
        for (const kind of ["xichlo", "bagac"]) { if (kept.some((q) => q.kind === kind)) continue;
          const [L, W] = dimsOf({ id: "", kind }) || BODY[kind], out = (W - 0.7) / 2, at = (p) => ({ x: p.x + Math.sin(p.h) * out, y: p.y - Math.cos(p.h) * out }); // (wider than the scooter the place was measured for: as far from the kerb as that one, not over it, where the scooters filter past)
          const i = two.findIndex((p) => { const q = at(p); return bodyDiscs(q.x, q.y, p.h, W, L).every(([x, y, r]) => !world.solidStill(x, y, r)) && !fresh.some((o) => o !== p && Math.hypot(o.x - q.x, o.y - q.y) < 4); }); if (i < 0) continue;
          const [p] = two.splice(i, 1); Object.assign(p, at(p), { kind, rideable: true }); }
        parked = [...kept, ...fresh]; layBays(parked);
        parked.push(...docked, ...theirs);
        if (mine) parked.push(mine);
        holdParked();
      } // (the player's own bike stays where it was left) // (sized by the catalog, on the ground no trunk, post, shop row or life group holds)
      parkAmbulance();
      drawParked();
      syncHeroTraffic(dt);
    }
    syncJobPassenger(dt);
    // locals: positions from world.js, figures by persona
    const list = world.walkers(clock);
    ws.length = 0;
    for (const w of list) {
      if (w.x > 9e4) continue;
      let m = members.get(w.i);
      if (!m) {
        const hour = typeof S?.hour === "number" ? S.hour : vnHour(S?.hourMs?.() ?? clockNow());
        const p = N && S.C?.state_abbr ? makePersona(N, S.C.state_abbr, `${C.id}:${w.i}`) : null;
        const ch = charFor(p, { scene: C?.id, province: S.C?.state_abbr, hour });
        const lo = lookOptsFor(p, ch);
        m = crowd.add({
          char: ch,
          paints: paintsFor(p, ch),
          skin: lo.skin,
          faceId: lo.faceId,
          faceSet: lo.faceSet,
          glasses: lo.glasses,
          hair: lo.hair,
          hairColor: lo.hairColor,
          build: lo.build,
          mask: RIDERS.some(([c]) => c === ch) ? maskFor(p?.look ?? w.i, 0.13) : null, // (not in costume, not in uniform, no child)
        });
        m.persona = p; members.set(w.i, m);
        { const n = { char: ch, age: p?.age }; world.pace?.(w.i, paceFor(n).walk * (0.8 + 0.3 * own(`${C.id}:${w.i}`)), ageOf(n) === "old" ? 2.6 : 3.8); } // (they stroll as fast as people of their age do, a little under it in a street; how fast they turn round: by eye)
      }
      const ov = npcOverrides?.get(`npc_${w.i}`) || npcOverrides?.get(w.i); w.held = !!ov?.held;
      if (ov) {
        m.x = ov.x; m.y = world.surface(ov.x, ov.y) + (ov.z || 0); m.z = -ov.y;
        m.yaw = ov.yaw ?? (w.h + Math.PI / 2); m.speed = ov.speed ?? 0; m.clip = ov.clip ?? null;
        m.living = ov.living || null; m.priority = !!ov.priority; m.baton = !!ov.baton; m.pose = ov.pose || null;
        m._px = ov.x; m._py = ov.y;
      } else {
        let spd = w.v;
        if (dt > 0.004 && m._px != null) {
          const dispSpd = Math.hypot(w.x - m._px, w.y - m._py) / dt;
          if (dispSpd < 0.25 && spd > 0.4) spd = dispSpd;
        }
        m._px = w.x; m._py = w.y;
        m.x = w.x; m.y = world.stage?.footOf?.(w.i, w.x, w.y) ?? world.surfaceOn(w.x, w.y, w.way); m.z = -w.y; m.yaw = w.h + Math.PI / 2; m.speed = spd; m.clip = w.clip || null;
        m.living = null; m.priority = false; m.baton = false; m.pose = null;
      }
      ws.push(w);
    }
    { // the police who direct a jammed junction (core/police.js): both arms out, those to his left and right go; one arm up, all wait
      const at = new Set(); for (const p of sim?.posts?.() || []) if (Math.hypot(p.x - S.px, p.y - S.py) < 200) {
        const id = `post_${p.id}`; at.add(id); directing.add(id);
        upsertDynamicNpc(id, { char: "csgt", hat: "hat_csgt", paints: ["#d6b868", "#d6b868"], x: p.x, y: p.y, yaw: p.h + Math.PI, baton: true, living: { npcAction: p.sig === "go" ? "traffic_go" : p.sig === "watch" ? "idle" : p.sig === "fine" ? "npc_chat" : p.sig === "wave" ? "police_halt" : "traffic_stop" } });
      }
      for (const id of directing) if (!at.has(id)) { removeDynamicNpc(id); directing.delete(id); }
    }
    life?.update(S.px, S.py, S);
    _crowdAnchor.x = S.px;
    _crowdAnchor.z = -S.py;
    S.phys?.people?.(crowd.members, dt); // (they get out of the way of what comes at them)
    world.stage?.settle?.(ws.map((w) => [w.i, members.get(w.i)]), (m) => !!m.pose || !!m.c?.doll || m.living?.knockdown || m.living?.ko || m.living?.getupT > 0 /* (who lies still or gets up: led off his own place he lay 3 m away from it, and stood 1.7 m away for one picture once he was up) */ || !!(m.living?.id && S.livingData?.world?.ragdolls.get(m.living.id))); // (apart as drawn too: nobody in another, a vehicle or a post)
    crowd.update(dt, eye, _crowdAnchor);
    if (inside.size) sitters(dt);
    S.costLive = (S.costLive || 0) * 0.95 + (performance.now() - c0) * 0.05;
  }
  const poolKey = (visualId, variant, paint, light) => `${visualId}|${variant || ""}|${paint || ""}${light && !vehicleIds().includes(visualId) ? "~" : ""}`; // (what is alike, for another to wear again; ~: its light level)
  function releaseHeroEntry(e, maxPool = 16) {
    let pruned = false;
    for (const p of e.back) { leave(p.c); p.c.object.removeFromParent(); if (putPool(heroRiderPool, p.key, p.c, maxPool)) pruned = true; }
    e.back = [];
    if (e.rider) {
      e.rider.layer = null;
      if (e.rider.undo) { for (const [o, q, y, p] of e.rider.undo) { o.quaternion.copy(q); if (y != null) o.position.y = y; if (p) o.position.copy(p); } e.rider.undo = null; }
      e.rider.object.removeFromParent();
      const rk = `${e.riderChar}|${e.riderHat || ""}`;
      if (putPool(heroRiderPool, rk, e.rider, maxPool)) pruned = true;
    }
    if (e.vehObj) {
      e.vehObj.object.scale.setScalar(1);
      e.vehObj.object.removeFromParent();
      const vk = poolKey(e.visualId || e.kind, e.variant, e.paint, e.vehObj.light);
      if (putPool(heroVehPool, vk, e.vehObj, maxPool)) pruned = true;
    }
    return pruned;
  }
  /** Who rides on two or three wheels, for the crowd to give the nearest their whole figure (chars.js SEATS); in a car nobody sees it through the panes. */
  const rides = (e, c, o) => { const clip = c.name; if (!crowd?.riders || !/^(ride|pillion)/.test(clip || "")) return; const h = (e.rides ??= { phase: Math.random() }); h.c = c; h.char = c.id; h.clip = clip; h.paints = c.pa; h.mask = e.mask || null; h.x = o.x; h.y = o.y + 1; h.z = o.z; crowd.riders.push(h); };
  let posing = 0; // (pictures: whose turn it is to sit anew, below)
  function syncHeroTraffic(dt) {
    if (!world || !vehicleIds().length) return;
    const isClean = world.lodTier === "clean" || charQuality() === "clean";
    const rEnter = isClean ? 22 : 34, rExit = isClean ? 26 : 38, cap = isClean ? 4 : 14, maxPool = isClean ? 4 : 10;
    const at = new Set((sim?.calls() || []).filter((c) => c.at === "there").map((c) => c.a)), lit = (a) => !!a.svc && (!!a.urgent || at.has(a.id)), bare = new Set([...(S.livingData?.world?.pursuit?.units.values() || [])].filter((u) => u.dismounted).map((u) => u.agent)); // (called ones that stand with their lamps on; those whose rider has got off)
    const cands = []; posing++;
    for (const a of nearAgents) {
      if (hiddenAgents.has(a.id) || (a.alpha ?? 1) <= 0.02 || !Number.isFinite(a.x) || !Number.isFinite(a.y)) continue;
      const d = Math.hypot(a.x - S.px, a.y - S.py);
      const keep = lit(a) ? d <= 250 : enters.has(a.id) || heroTraffic.get(a.id)?.again ? d <= 60 : heroTraffic.has(a.id) ? d <= rExit : d <= rEnter; // (one with its lamps on is known from afar; who was seen to fall and got on again stays the same person as far as people are drawn: 30 m off a man with a child behind him became a woman alone)
      if (!keep) continue;
      const info = mapTrafficVehicle(a);
      if (!info.heroOk || !vehicleIds().includes(baseModel(info.kind)) || !(heroTraffic.has(a.id) || bodyOf(info.catalogId, info.kind))) continue;
      cands.push({ a, d: enters.has(a.id) || heroTraffic.get(a.id)?.again ? d - 100 : lit(a) ? 0 : d, info }); // (who just got on again stays the very person seen: before all others)
    }
    cands.sort((x, y) => x.d - y.d);
    let people = 0; const full = cands.findIndex((c) => (people += 1 + (c.info.back?.length || 0)) > cap); // (who sits behind counts too: two on a motorbike cost no more figures than one)
    if (full >= 0) cands.length = full;
    const want = new Set(cands.map((c) => c.a.id));
    let pruned = false;
    for (const [id, e] of heroTraffic) {
      if (!want.has(id)) {
        if (releaseHeroEntry(e, maxPool)) pruned = true;
        heroTraffic.delete(id);
      }
    }
    liveTrafficIds.clear();
    const safeDt = Math.max(dt || 0.016, 1e-3);
    for (const c of cands) {
      const { a } = c; if (RIDDEN.has(VEH[a.kind || 0]?.id) && !a.svc && !who.has(a.id)) { const near = new Set([...heroTraffic.keys()].flatMap((k) => [who.get(k), behind.get(k)])); who.set(a.id, riderFor(a.id, VEH[a.kind || 0].id === "delivery", near)); if (twoUp(a.id)) behind.set(a.id, riderFor(a.id + 5e5, false, near.add(who.get(a.id)))); c.info = mapTrafficVehicle(a); }
      const { info } = c;
      let e = heroTraffic.get(a.id);
      if (!e || e.kind !== info.kind || e.variant !== info.variant || e.paint !== info.paint) {
        if (e) {
          if (releaseHeroEntry(e, maxPool)) pruned = true;
          heroTraffic.delete(a.id);
        }
        const body = bodyOf(info.catalogId, info.kind); if (!body) continue;
        const vk = poolKey(body.visualId, info.variant, info.paint, true);
        const vehIdObj = resolveVehIdentity({
          id: `ai_${a.id}`, kind: info.kind, variant: info.variant, paint: info.paint,
          livery: info.livery, seed: a.id, existingPlateSpec: info.plateSpec, catalogId: body.catalogId,
        });
        const pooledVeh = (enters.has(a.id) && pools.get(vk)?.pop()) || heroVehPool.get(vk)?.pop() || null; // (who got on again: the one they lifted)
        const vehObj = pooledVeh || vehicle(body.visualId, {
          light: true, fallbackKind: baseModel(info.kind), beacon: !!a.svc,
          paint: info.paint, variant: info.variant, livery: vehIdObj.livery, plateSpec: vehIdObj.plateSpec, modelSpec: vehIdObj.modelSpec,
        });
        if (!vehObj) continue;
        if (!pooledVeh && world.admits) vehObj.object.userData.waits = true;
        vehObj.setKickstand?.(false, true);
        if (pooledVeh) {
          vehObj.setLivery?.(info.variant, vehIdObj.livery, info.paint, vehIdObj.modelSpec);
          vehObj.setPlate?.(vehIdObj.plateSpec);
        }
        let rider = null;
        if (info.riderChar) {
          const rk = `${info.riderChar}|${info.riderHat || ""}`, legs = info.riderLegs || "#2f3a4f";
          rider = heroRiderPool.get(rk)?.pop() || character(info.riderChar, { lod: 1, rode: true, paints: [info.riderShirt, legs], hat: info.riderHat });
          if (rider) {
            rider.hatCol = info.riderHatCol || null; rider.paints(info.riderShirt, legs);
            mount(rider, vehObj);
          }
        }
        const back = [];
        if (rider && vehObj.seats.seat2) for (const p of info.back || []) {
          const c = heroRiderPool.get(`${p.char}|${p.hat || ""}`)?.pop() || character(p.char, { lod: 1, rode: true, paints: p.paints, hat: p.hat });
          if (c) { c.hatCol = p.hatCol; c.paints(...p.paints); mount(c, vehObj, "seat2"); c.object.position.z = p.dz; back.push({ c, key: `${p.char}|${p.hat || ""}`, mask: p.mask, dz: p.dz }); }
        }
        back.forEach((p, i) => sitBehind(p.c, vehObj, back[i + 1]?.c || rider, { id: a.id * 4 + i, dz: p.dz })); // (the last of them sits right behind the rider)
        vehObj.object.rotation.order = "YXZ";
        vehObj.object.scale.setScalar(1);
        world.scene.add(vehObj.object);
        e = {
          id: a.id, kind: info.kind, visualId: vehObj.catalogId || info.kind, catalogId: body.catalogId, variant: info.variant, paint: info.paint,
          livery: vehIdObj.livery, plateSpec: vehIdObj.plateSpec, plate: vehIdObj.plate,
          modelSpec: vehIdObj.modelSpec, modelLabel: vehIdObj.modelLabel,
          riderChar: info.riderChar, riderHat: info.riderHat, riderShirt: info.riderShirt, mask: info.mask, back,
          vehObj, rider, sat: enters.has(a.id), again: enters.has(a.id), prevH: a.h, prevV: a.v || 0, steer: 0, idleLean: 0, pedalPhase: 0,
        };
        heroTraffic.set(a.id, e);
        if (marked.has(a.id)) { e.health = marked.get(a.id); marked.delete(a.id); shed(vehObj, e.health, {}); }
      }
      if (!e.vehObj.object.parent) world.scene.add(e.vehObj.object);
      const gp = vehGround(a.x, a.y, a.h, e.kind, (x, y) => world.surfaceOn(x, y, a.way), e.visualId);
      e.vehObj.object.position.set(a.x, gp.y, -a.y);
      e.vehObj.object.scale.setScalar(1);
      const dh = angDiff(e.prevH, a.h);
      e.prevH = a.h;
      const tgtSteer = Math.max(-0.45, Math.min(0.45, (dh / safeDt) * 0.35));
      e.steer += (tgtSteer - e.steer) * Math.min(1, dt * 10);
      const spd = a.v || 0;
      if (spd !== e.prevV) { e.rate = (spd - e.prevV) / SIM_DT; e.rateT = 0; if (e.rate < -3.5 && e.kind !== "bicycle" && !(honked > performance.now()) && Math.hypot(a.x - S.px, a.y - S.py) < 25) { honked = performance.now() + 2500; S.sound?.cue?.("horn_jam"); } } else if ((e.rateT += dt) > SIM_DT * 1.2) e.rate = 0; // (its speed comes anew each step of the traffic: by the picture it was all in one, and the brake lamp lit for one picture; who has to brake hard close by sounds the horn)
      const decel = e.rate || 0;
      e.prevV = spd;
      const isTwo = e.kind === "scooter" || e.kind === "underbone" || e.kind === "bicycle";
      const tgtLean = isTwo ? Math.max(-0.5, Math.min(0.5, Math.atan((-spd * (dh / safeDt)) / 9.81))) : 0; // (+ leans right: into the turn)
      e.lean = (e.lean || 0) + (tgtLean - (e.lean || 0)) * Math.min(1, dt * 5);
      const stopped = isTwo && Math.abs(spd) < 0.45;
      e.idleLean += ((stopped ? -0.105 : 0) - e.idleLean) * Math.min(1, dt * 8);
      e.vehObj.object.rotation.set(-gp.pitch, a.h + Math.PI / 2, e.idleLean + e.lean + gp.roll);
      if (a.svc) e.vehObj.setBeacon?.(lit(a), Date.now() / 1000);
      e.vehObj.setLights?.({ headlights: NIGHT.uDrive.value > 0.05 || !!tubes?.has(a.way), brake: decel < -0.9 || (spd < 0.25 && dh === 0), turn: Math.abs(e.steer) > 0.14 ? Math.sign(e.steer) : 0, hazard: at.has(a.id), t: Date.now() / 1000, run: true });
      const pedalingBike = e.kind === "bicycle" && !stopped && spd > 0.4;
      if (pedalingBike) e.pedalPhase = ((e.pedalPhase || 0) + (spd / 0.62) * dt) % (Math.PI * 2);
      e.vehObj.update(dt, spd, e.steer, e.kind === "bicycle" ? (pedalingBike ? e.pedalPhase : null) : undefined);
      const off = Math.hypot(a.x - S.px, a.y - S.py), far = off > 16; // (a maker's badge of 8 cm and a plate's rim of 6 mm are under five points there: three draws a vehicle)
      if (e.far !== far) { e.far = far; e.vehObj.object.traverse((o) => { if (o.name === "_veh_badges" || o.name.endsWith("_rim")) o.visible = !far; }); }
      if (e.rider) e.rider.object.visible = !bare.has(a.id);
      if (e.bare !== bare.has(a.id)) { e.bare = bare.has(a.id); e.vehObj.setKickstand?.(e.bare); }
      const owed = (e.owed = (e.owed || 0) + dt), sits = !e.posed || e.sat || !((posing + a.id) % (pedalingBike || off < 20 ? 1 : off < 28 ? 2 : 3)); if (sits) { e.owed = 0; e.posed = true; } // (whoever rides over 20 m off takes a new seat every second picture, over 28 m every third, but who pedals: in the rush hour their hands and feet took 3.5 ms of each. The vehicle goes on in every one, and they with it)
      if (e.rider && !e.bare) {
        if (sits) {
        e.rider.layer ??= npcLayer(e.rider, rig());
        Object.assign(e.rider.layer.st, { pose: "seat", dt: owed, living: { footDown: stopped, pedalPhase: pedalingBike ? e.pedalPhase : null, vehKind: e.kind, vehSteer: e.steer, vehSpeed: spd } });
        if (e.sat) { e.sat = false; e.rider.layer.st.dt = 0.05; for (let i = 0; i < 20; i++) e.rider.update(0.05); e.rider.layer.st.dt = owed; for (const p of e.back) { if (p.c.layer) p.c.layer.st.dt = 0.05; for (let i = 0; i < 20; i++) p.c.update(0.05); } } // (whoever got on again sits there already, a foot on the ground)
        e.rider.update(owed); }
        rides(e, e.rider, e.vehObj.object.position);
      }
      for (const p of [...e.back].reverse()) { if (sits) { Object.assign(p.c.layer.st, { dt: owed, bank: e.lean + e.idleLean, brake: decel / 4 }); p.c.update(owed); } rides(p, p.c, e.vehObj.object.position); } // (from the front: each holds on to the one before as he sits now)
      if (e.vehObj.object.userData.waits !== true) liveTrafficIds.add(a.id); // (its far form stays until all of it can be drawn: admit.js)
    }
    if (pruned || paintedCount() > (isClean ? 96 : 220)) prunePaintedCache();
    world.setLiveTrafficIds?.(liveTrafficIds.size ? liveTrafficIds : null);
  }
  function pursuitCrewFor(u) {
    if (u.role === "police_moto") {
      return hasChar("csgt")
        ? { char: "csgt", paints: ["#d6b868", "#d6b868"], hat: "hat_helmet" } // (on the motorbike a helmet, Law 36/2024 Article 33; the cap once off it: bubble.js)
        : { char: "police", paints: ["#6b7c4f", "#4f5e3a"], hat: "hat_helmet" };
    }
    if (u.role === "police_truck") return { char: "police", paints: ["#6b7c4f", "#4f5e3a"], hat: null };
    if (u.variant === "ambulance") return { char: hasChar("nurse") ? "nurse" : "doctor", paints: hasChar("nurse") ? ["#f6f8fa", "#7eaee0"] : ["#f4f6f8", "#2d6a8e"], hat: null };
    return null;
  }
  function syncJobPassenger(dt) {
    const job = S.jobs?.getState?.() || null;
    const p = job?.phase === "active" && job?.passenger ? job.passenger : null;
    const vehOk = p && car?.v?.seats?.seat2 && (!job.requireVehicle?.length || job.requireVehicle.includes(car.st.kind));
    if (!vehOk) { clearJobPassenger(); return; }
    const key = `${p.char || "woman"}|${p.hat || ""}|${(p.paints || []).join(",")}`;
    if (!jobPassenger || jobPassenger.key !== key || jobPassenger.mountedCar !== car.v) {
      clearJobPassenger();
      const ch = character(p.char || "woman", { lod: 1, rode: true, paints: p.paints, hat: KINDS[car.st.kind]?.bike ? "hat_helmet" : p.hat });
      if (!ch) return;
      mount(ch, car.v, "seat2");
      jobPassenger = { key, charObj: ch, mountedCar: car.v, who: { char: p.char || "woman", paints: p.paints, hat: KINDS[car.st.kind]?.bike ? "hat_helmet" : p.hat } };
    }
    const me = KINDS[car.st.kind]?.bike ? car.riderObj?.userData?.char : null, J = jobPassenger, v = car.st.v || 0;
    if (me && J.front !== me) { sitBehind(J.charObj, car.v, me, { id: hash(key), fare: true }); J.front = me; } // (or the player looks another way now: another body to sit behind)
    if (me) { Object.assign(J.charObj.layer.st, { dt, bank: (car.st.lean || 0) + (car.st._idleLean || 0), brake: Math.max(0, Math.abs(J.v ?? v) - Math.abs(v)) / Math.max(dt, 1e-3) / 4 }); J.v = v; }
    J.charObj.update(dt); rides(J, jobPassenger.charObj, car.v.object.position);
  }
  function repaintCar(color) {
    if (!car || !world || !color) return false;
    car.paint = color;
    const reqVid = car.visualId || car.st.kind;
    const idObj = resolveVehIdentity({
      id: car.id, kind: car.st.kind, variant: car.variant, paint: color,
      livery: car.livery, seed: hash(String(car.id || "")), existingPlateSpec: car.plateSpec,
      catalogId: reqVid !== car.st.kind ? reqVid : null,
    });
    const obj = vehicle(reqVid, { light: car.v.light, fallbackKind: car.st.kind, paint: color, exactPaint: true, variant: car.variant, livery: idObj.livery, plateSpec: idObj.plateSpec, modelSpec: idObj.modelSpec });
    if (!obj) return false;
    obj.setKickstand?.(false, true);
    obj.object.rotation.order = "YXZ";
    world.scene.add(obj.object);
    if (car.riderObj?.userData?.char) mount(car.riderObj.userData.char, obj);
    if (jobPassenger?.charObj && obj.seats?.seat2) {
      mount(jobPassenger.charObj, obj, "seat2");
      jobPassenger.mountedCar = obj; jobPassenger.front = null;
    }
    car.v.dispose();
    car.v = obj;
    car.visualId = obj.catalogId || car.st.kind;
    stampCarMeta(car, car.st, idObj, car.variant);
    place();
    return true;
  }
  const directing = new Set();
  function upsertDynamicNpc(id, spec) {
    if (!crowd || !world) return null;
    const rawChar = spec.char || "man";
    const resolvedChar = resolveChar(rawChar);
    const fellBack = resolvedChar !== rawChar;
    const resolvedHat = fellBack && rawChar === "csgt" ? "hat_police" : resolveProp(spec.hat, spec.hat && /^hat_/.test(spec.hat) ? "hat_cap" : null);
    const resolvedPaints = fellBack && rawChar === "csgt" ? ["#6b7c4f", "#4f5e3a"] : (spec.paints || null);
    const lo = spec.asRode ? {} : lookOptsFor({ look: hash(String(id)) }, resolvedChar); // (asRode: knocked off a vehicle, the very person who rode it: syncHeroTraffic)
    let m = dynamicMembers.get(id);
    if (!m) {
      m = crowd.add({
        char: resolvedChar,
        paints: resolvedPaints,
        skin: spec.skin || lo.skin,
        hat: resolvedHat, hatCol: spec.hatCol || null, mask: spec.mask || null,
        glasses: spec.glasses !== undefined ? spec.glasses : lo.glasses,
        faceId: spec.faceId || lo.faceId,
        faceSet: spec.faceSet || lo.faceSet,
        hair: spec.hair || lo.hair,
        hairColor: spec.hairColor !== undefined ? spec.hairColor : lo.hairColor,
        build: spec.build ?? lo.build,
        priority: true, rode: !!spec.asRode,
        baton: !!spec.baton,
        living: spec.living || null,
        pose: spec.pose || null,
        x: spec.x || 0,
        y: world.surface(spec.x || 0, spec.y || 0) + (spec.z || 0),
        z: -(spec.y || 0),
        yaw: spec.yaw ?? 0,
        speed: spec.speed ?? 0,
        clip: spec.clip ?? null,
      });
      if (spec.face) m.face = spec.face; // (people/other.js: the one they had as they rode)
      dynamicMembers.set(id, m);
    } else {
      m.x = spec.x; m.y = world.surface(spec.x, spec.y) + (spec.z || 0); m.z = -spec.y;
      m.yaw = spec.yaw ?? m.yaw; m.speed = spec.speed ?? 0; m.clip = spec.clip ?? null;
      m.living = spec.living || null; m.priority = true; m.baton = !!spec.baton; m.pose = spec.pose || null;
      if (spec.hat !== undefined) m.hat = resolvedHat;
    }
    return m;
  }
  function removeDynamicNpc(id) {
    const m = dynamicMembers.get(id);
    if (!m) return;
    crowd?.remove(m);
    dynamicMembers.delete(id);
  }
  /** The white bays the parked vehicles stand in, painted on the footway (Law 36/2024/QH15 art. 18: only where a bay or a sign allows it). */
  let bays = null;
  function layBays(list) {
    if (bays) { bays.removeFromParent(); bays.geometry.dispose(); bays = null; }
    const P = [], I = [], up = [];
    for (const q of list) {
      const p = q.bay ??= { x: q.x, y: q.y, h: q.h, body: q.body }; // (the paint stays when the vehicle was pushed)
      const [W, L] = p.body || [0.7, 2], w = W / 2 + 0.12, l = L / 2 + 0.12, c = Math.cos(p.h), s = Math.sin(p.h), T = 0.08;
      for (const [a0, a1, b0, b1] of [[-l, l, -w, T - w], [-l, l, w - T, w], [-l, T - l, -w, w], [l - T, l, -w, w]]) {
        const k = P.length / 3; for (const [a, b] of [[a0, b0], [a1, b0], [a1, b1], [a0, b1]]) { const x = p.x + a * c - b * s, y = p.y + a * s + b * c; P.push(x, world.surface(x, y) + 0.012, -y); up.push(0, 1, 0); }
        I.push(k, k + 1, k + 2, k, k + 2, k + 3);
      }
    }
    if (!I.length) return;
    const g = new BufferGeometry(); g.setAttribute("position", new Float32BufferAttribute(P, 3)); g.setAttribute("normal", new Float32BufferAttribute(up, 3)); g.setIndex(I);
    bays = new Mesh(g, (BAY ||= new MeshLambertMaterial({ color: "#dcdcd4", polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))); bays.receiveShadow = true; world.scene.add(bays);
  }
  const paintOf = (p) => (p.paint ||= p.kind === "bus" ? "#2f7f8f" : p.variant === "taxi" ? "#00a89c" : PARKED_PAINTS[hash(String(p.id)) % PARKED_PAINTS.length]);
  /** What stands for a parked vehicle that is not drawn near by: its model as it is seen from afar (systems/traffic.js stills), laid once where it stands; null: it has none (a boat, the light look). */
  function stillOf(p) {
    const q = p.still; if (q && q.x === p.x && q.y === p.y && q.h === p.h && q.pose === p.pose && q.fall === p.fall && !p.loose) return q;
    const model = parkedModel(p), name = `${KINDS[p.kind]?.bike ? "pk" : "st"}_${model}`, row = model && kitInfo(name); if (!row) return null;
    const g = vehGround(p.x, p.y, p.h, p.kind, world.surface, model), hex = bodyHex(row.colours, { variant: p.variant, livery: p.livery, paint: paintOf(p) }), m = new Matrix4();
    if (p.pose) m.makeRotationFromQuaternion(p.pose.quaternion).setPosition(p.pose.position);
    else m.makeRotationFromEuler(new Euler(-g.pitch, p.h + Math.PI / 2, (p.fall || 0) + g.roll, "YXZ")).setPosition(p.x, g.y + (p.fall ? lieUp(p.kind, p.fall) : 0), -p.y);
    return (p.still = { x: p.x, y: p.y, h: p.h, pose: p.pose, fall: p.fall, model, hex, name, m, pa: [hex ? hex3(hex) : WHITE, WHITE], adds: addsOf(p.variant, hash(String(p.id)), kitInfo(`st_${model}`)) });
  }
  const WHITE = [1, 1, 1], WHOLE = 2; // (so many of them have their whole model at once: it takes the memory of ten light ones)
  /** Is the camera beside it, for a second already? From 2 m off a motorbike and 3.5 m off a car on its light model looks the same (a point of the picture is 2 to 4 mm there); away from it, back 2 m farther. */
  function besides(p, s) {
    const c = world.camera.position, d = Math.hypot(p.x - c.x, p.y + c.z) - (hullOf(p) || BODY.sedan)[0] / 2, now = performance.now();
    if (d > (KINDS[p.kind]?.bike ? 2 : 3.5) + (s && !s.obj.light ? 2 : 0)) { p.beside = 0; return false; }
    p.beside ||= now; return now - p.beside > 1000;
  }
  function drawParked() {
    const isClean = world.lodTier === "clean" || charQuality() === "clean";
    const cap = isClean ? 6 : 14, maxPool = isClean ? 4 : 10, near = parked.map((p) => [Math.hypot(p.x - S.px, p.y - S.py) - (p.health ? 20 : 0), p]).filter((a) => a[0] < 90).sort((a, b) => a[0] - b[0]).slice(0, cap); // (health: a damaged one before the others, only its model shows it)
    const keep = new Set(near.map((a) => a[1].id));
    let pruned = false;
    for (const [id, s] of shown) {
      if (!keep.has(id)) {
        s.obj.object.removeFromParent(); s.next?.object.removeFromParent();
        if (putPool(pools, poolKey(s.visualId || s.kind, s.variant, s.paint, s.obj.light), s.obj, maxPool)) pruned = true;
        shown.delete(id);
      }
    }
    let whole = 0;
    for (const [, p] of near) {
      const ph = hash(String(p.id)), variant = p.variant || null, paint = paintOf(p), body = bodyOf(parkedModel(p), p.asRidden || p.kind); if (!body) continue; // (its far copy stands there till its model is in)
      let s = shown.get(p.id);
      const light = !(whole < WHOLE && (besides(p, s) || inside.has(p.id) || p.left) && ++whole), swap = !!s && body.catalogId && s.obj.light !== light && catalogSpec(body.catalogId).st && !((p.health || p.pose) && !inside.has(p.id) || p.hand || p.loose || p.fall || p.gone); // (who sits in it gets out by its door: only the whole model has one that opens)
      if (swap) queueCatalogModel(body.catalogId, light);
      if (!p.plateSpec || !p.modelLabel || (body.catalogId && p.modelSpec?.catalogId !== body.catalogId)) {
        Object.assign(p, resolveVehIdentity({ id: p.id, kind: p.kind, variant, paint, livery: p.livery, seed: ph, existingPlateSpec: p.plateSpec, catalogId: body.catalogId }));
      }
      let next = null, stays = false; // (its driver sits in it: it is seen as it is until all of the other model can be drawn, and he with it)
      if (s && swap && inside.has(p.id) && isCatalogVehicleReady(body.catalogId, light)) {
        if (!s.next) { const old = pools.get(poolKey(body.visualId, variant, paint, light))?.pop(), o = old || vehicle(body.visualId, { light, fallbackKind: baseModel(p.kind), paint, variant, livery: p.livery, plateSpec: p.plateSpec, modelSpec: p.modelSpec }); if (o) { s.next = o; if (!old && world.admits) o.object.userData.waits = true; o.object.rotation.order = "YXZ"; world.scene.add(o.object); } }
        if (s.next) { const o = s.next.object; o.position.copy(s.obj.object.position); o.quaternion.copy(s.obj.object.quaternion); if (o.userData.waits === true) stays = true; else next = s.next; }
      } else if (s?.next) { s.next.object.removeFromParent(); s.next = null; }
      if (s && !stays && (s.paint !== paint || s.kind !== p.kind || s.variant !== variant || (swap && isCatalogVehicleReady(body.catalogId, light)))) {
        s.obj.object.removeFromParent();
        if (putPool(pools, poolKey(s.visualId || s.kind, s.variant, s.paint, s.obj.light), s.obj, maxPool)) pruned = true;
        shown.delete(p.id);
        s = null;
      }
      if (!s) {
        const e = p.agent && heroTraffic.get(p.agent.id); if (e) { releaseHeroEntry(e); heroTraffic.delete(p.agent.id); } // (the very one that was ridden goes on: a new one was a blue stand-in for some pictures after the blow)
        const pooled = next || (e?.vehObj && heroVehPool.get(poolKey(e.visualId || e.kind, e.variant, e.paint, e.vehObj.light))?.pop()) || pools.get(poolKey(body.visualId, variant, paint, light))?.pop() || null;
        const obj = pooled || vehicle(body.visualId, { light, fallbackKind: KINDS[p.kind]?.watercraft ? p.kind : baseModel(p.kind), paint, variant, livery: p.livery, plateSpec: p.plateSpec, modelSpec: p.modelSpec });
        if (!obj) continue;
        if (pooled) {
          obj.setLivery?.(variant, p.livery, paint, p.modelSpec);
          obj.setPlate?.(p.plateSpec);
        }
        obj.object.rotation.order = "YXZ";
        const actualVid = obj.catalogId || p.kind; if (!pooled && p.agent && world.admits) obj.object.userData.waits = true;
        s = { obj, kind: p.kind, visualId: actualVid, paint, variant }; shown.set(p.id, s); world.scene.add(obj.object);
      }
      p.visualId = s.visualId;
      shed(s.obj, p.health, p);
      if (p.hazard) s.obj.setLights?.({ hazard: true, t: performance.now() / 1000 }); // (struck in the traffic: it stands with its lights blinking)
      const gp = vehGround(p.x, p.y, p.h, p.kind, world.surface, s.visualId);
      if (p.up) gp.y += p.up; // (time runs back and somebody stands under it: physics/returns.js)
      const m = p.hand, fall = m ? -m.bike.a * m.side : p.fall; if (m) { s.obj.setKickstand?.(m.bike.stand); s.obj.update(m.dt, 0, m.bike.steer * m.side); s.held = true; } else if (s.held) { s.obj.update(0, 0, 0); s.held = false; } // (in somebody's hands: people/mount.js)
      if (!fall) p.rest = null; else { const k = p.rest ? restOf(p.rest, fall) : 0, up = k && p.rest.pitch * k; gp.y += (TWO_WHEELS.has(p.kind) ? sole(lows(s.obj), fall, up) : lieUp(p.kind, fall)) + (k && p.rest.y * k); gp.pitch += up; } // (lying on its lowest part, not in the ground)
      const kickLean = m ? fall : p.fall || p.pose && p.felled ? (s.obj.setKickstand?.(false, true), p.fall) : (p.kind === "scooter" || p.kind === "underbone" || p.kind === "bicycle")
        ? (s.obj.setKickstand?.(true, true) ?? 0)
        : 0;
      s.obj.object.rotation.order = "YXZ";
      s.obj.object.scale.setScalar(1);
      if (p.pose) { s.obj.object.position.copy(p.pose.position); s.obj.object.quaternion.copy(p.pose.quaternion); if (TWO_WHEELS.has(p.kind)) mirrorUnder((p.health ||= createVehicleHealth(p.kind)), p.pose.quaternion); continue; } // (a body that was pushed: physics/street.js)
      s.obj.object.position.set(p.x, gp.y, -p.y); s.obj.object.rotation.set(-gp.pitch, p.h + Math.PI / 2, kickLean + gp.roll);
    }
    if (world.stage?.stills) { world.stage.stills.length = 0; for (const p of parked) { const o = shown.get(p.id)?.obj.object, q = o && o.userData.waits !== true ? null : stillOf(p); /* (one just struck out of the traffic, its model waits for its shaders: seen as from afar until then, admit.js; it was not there at all, its rider sat on nothing) */ if (q) world.stage.stills.push(q); } }
    if (pruned || paintedCount() > (isClean ? 96 : 220)) prunePaintedCache();
  }

  // --- vehicles ---------------------------------------------------------------------------------------------------------
  const rideables = () => parked.filter((p) => !inside.has(p.id) && (p.rideable || p === mine) && (!p.pose || upright(p) || TWO_WHEELS.has(p.kind))); // (pose: pushed over, it stands again in a moment; one that was only nudged is ridden from where it is)
  const upright = (p) => { const q = p.pose.quaternion; return 1 - 2 * (q.x * q.x + q.z * q.z) > 0.96 && Math.hypot(p.pose.position.x - p.x, -p.pose.position.z - p.y) < 0.6; };
  const nearVehicle = (x, y) => (car ? null : nearestParked(rideables(), x, y, 4.5));
  /** Exact visual + drivable mapping from shared traffic sim agent (preserving paint, variant & rider appearance). */
  const SERVICE_BODY = { police: PURSUIT_SPECS.police_truck, police_moto: PURSUIT_SPECS.police_moto, ambulance: EMS_SPEC,
    procuracy: { kind: "suv", variant: "procuracy", paint: "#f2f3ee", crew: "office" }, army: { kind: "suv", variant: "army", paint: "#4b5637", crew: "soldier" }, rescue: { kind: "suv", variant: "rescue", paint: SERVICES.rescue.paint, crew: "firefighter" }, fire: { kind: "bus", variant: "fire", paint: "#b3261e", crew: "firefighter", own: 1 }, funeral: { kind: "bus", variant: "funeral", paint: "#5b6163", crew: "office", own: 1 } }; // (core/priority.js SERVICES)
  const RIDDEN = new Set(["scooter", "escooter", "underbone", "sport", "cargo", "delivery", "bicycle"]), who = new Map(), behind = new Map(); // agent → its rider's figure, and who sits behind, once near: nobody else near is the same person
  /** Who sits behind the rider: [{char, …, dz: m from the seat behind, + forward}]. */
  function passengers(id) {
    const k = id + 5e5, char = resolveChar(behind.get(id) || riderFor(k)), W = wearFor(k), top = agentPaint(VEH.findIndex((v) => v.id === "scooter"), k)[1];
    const kid = withChild(id) && hasChar("child"), K = wearFor(k + 1), pupil = (dz) => ({ char: "child", dz, paints: ["#f5f4ee", "#24304f"], hat: resolveProp("hat_helmet"), hatCol: K.hatCol, mask: null });
    return pupilOf(id) && hasChar("child") ? [pupil(0)] : [{ char, dz: kid ? -0.1 : 0, paints: [top, char === "pyjama_f" ? top : char === "aodai" ? "#f3f1ec" : W.legs], hat: resolveProp(W.hat, "hat_helmet"), hatCol: W.hatCol, mask: maskFor(k) }, ...(kid ? [pupil(0.18)] : [])];
  }
  function mapTrafficVehicle(agent) {
    const agKind = agent?.kind || 0;
    const agId = agent?.id || 0;
    const id = VEH[agKind]?.id || "scooter";
    const [defPaint, defShirt] = agentPaint(agKind, agId);
    const liv = agentLivery(agKind, agId);
    const carDriverPool = ["office", "office_f", "businessman", "bank_staff", "tech_dev", "engineer", "doctor", "teacher_f", "man", "woman"];
    const carDriver = resolveChar(carDriverPool[Math.abs(agId) % carDriverPool.length]);
    const W = wearFor(agId, liv?.helmet), bikeRider = resolveChar(who.get(agId) || riderFor(agId, id === "delivery")), wear = { riderChar: bikeRider, riderShirt: liv?.shirt || defShirt, riderLegs: bikeRider === "pyjama_f" ? defShirt : bikeRider === "aodai" ? "#f3f1ec" : W.legs, riderHat: resolveProp(W.hat, "hat_helmet"), riderHatCol: W.hatCol, mask: maskFor(agId), heroOk: true, back: twoUp(agId) && /^(scooter|underbone|sport)$/.test(id) ? passengers(agId).filter((q) => !offs.get(agId)?.has(q.dz)) : [] }; // (drive/riders.js)
    const model = isCleanMode() ? null : modelFor(id, agId, agent?.svc); // (as from afar: systems/traffic.js lookOf)
    const meta = (kind, variant, paint = defPaint, livery = liv?.key || null) => {
      const modelSpec = resolveVehicleModel({ kind, variant, paint, livery, seed: agId, id: `ai_${agId}` });
      return { kind, variant, paint, livery: modelSpec.livery, modelLabel: modelSpec.hudLabel, modelSpec, catalogId: model };
    };
    const SV = SERVICE_BODY[agent?.svc]; // (the services' vehicles, core/priority.js: the bodies and crews of the called ones)
    if (SV) { const c = SV.crew ? { char: resolveChar(SV.crew), paints: [defShirt] } : pursuitCrewFor(SV); const m = meta(SV.kind, SV.variant, SV.paint, null); return { ...m, riderChar: c?.char || carDriver, riderShirt: c?.paints[0] || defShirt, riderHat: c?.hat || null, heroOk: !SV.own || !!model /* (no stand-in for a body of its own) */ }; }
    if (id === "taxi") return { ...meta("sedan", "taxi", defPaint), riderChar: resolveChar("taxi_driver", carDriver), riderShirt: defShirt, riderHat: null, heroOk: true };
    if (id === "delivery") return { ...meta("underbone", "delivery", defPaint), ...wear };
    if (id === "scooter" || id === "escooter") return { ...meta("scooter", id, defPaint, null), ...wear };
    if (id === "underbone" || id === "sport" || id === "cargo") return { ...meta("underbone", id, defPaint, null), ...wear };
    if (id === "bicycle") return { ...meta("bicycle", id, defPaint, null), ...wear, riderHat: ["hat_nonla", "hat_cap", null][agId % 3] };
    if (id === "xichlo") return { ...meta("xichlo", id, defPaint, null), riderChar: resolveChar("cyclo_driver", "rider"), riderShirt: defShirt, riderHat: resolveProp("hat_sunhat", "hat_nonla"), heroOk: true };
    if (id === "sedan" || id === "hatch") return { ...meta("sedan", id, defPaint, null), riderChar: carDriver, riderShirt: defShirt, riderHat: null, heroOk: true };
    if (id === "suv" || id === "mpv" || id === "pickup") return { ...meta("suv", id, defPaint, null), riderChar: carDriver, riderShirt: defShirt, riderHat: null, heroOk: true };
    if (id === "bus" || id === "coach") return { ...meta("bus", id, defPaint), riderChar: resolveChar("taxi_driver", "man"), riderShirt: "#2b5282", riderHat: null, heroOk: true };
    if (id === "boxtruck" || id === "container") {
      return { ...meta("suv", "truck", defPaint, null), riderChar: carDriver, riderShirt: defShirt, riderHat: null, heroOk: !!model };
    }
    return { ...meta("suv", id, defPaint, null), riderChar: carDriver, riderShirt: defShirt, riderHat: null, heroOk: false };
  }
  /** The parked vehicle nearest (x, y), which one may borrow; one with somebody in it is never taken. */
  function nearAnyVehicle(x, y, maxD = 4.5, facingYaw = null) {
    if (car) return null;
    const scoreOf = (cx, cy, d) => {
      if (facingYaw == null || d <= 0.4) return d;
      const b = Math.atan2(cx - x, cy - y);
      return d + (1 - Math.cos(b - facingYaw)) * 0.35;
    };
    let best = null, bs = Infinity;
    for (const p of parked) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < maxD && (!p.pose || TWO_WHEELS.has(p.kind)) && !p.hand) {
        const sc = scoreOf(p.x, p.y, d);
        if (sc < bs) { bs = sc; best = { kind: "parked", item: p, vehKind: p.kind, x: p.x, y: p.y }; }
      }
    }
    return best;
  }
  /** Get on the parked vehicle / moored boat p (E beside it): → true. me = the player's rigged figure. */
  function getOn(p, me, opts = {}) {
    const c = me?.userData.char;
    if (!c || !p) return false;
    if (p.pose) { const q = p.pose.quaternion; p.x = p.pose.position.x; p.y = -p.pose.position.z; p.h = Math.atan2(2 * (q.x * q.x + q.y * q.y) - 1, 2 * (q.x * q.z + q.w * q.y)); p.from = null; }
    const st = enterParked(parked, p);
    if (!st) return false; p.hand = null; p.fall = 0;
    if (p.health) st.health = p.health;
    attachLivingState(st);
    const wasMine = p === mine;
    if (wasMine) mine = null; // (ridden: it moves with the player)
    const di = docked.indexOf(p);
    if (di >= 0) docked.splice(di, 1);
    const s = shown.get(p.id);
    const variant = p.variant ?? s?.variant ?? null;
    const paint = p.paint || s?.paint || (p.kind === "bus" ? "#2f7f8f" : PARKED_PAINTS[hash(String(p.id)) % PARKED_PAINTS.length]);
    const isBoat = !!KINDS[p.kind]?.watercraft;
    const model = s?.obj ? s.obj.catalogId : parkedModel(p), catalogId = model && isCatalogVehicleReady(model) ? model : null;
    const idObj = resolveVehIdentity({
      id: p.id, kind: p.kind, variant, paint, livery: p.livery,
      seed: hash(String(p.id || "")), existingPlateSpec: p.plateSpec, catalogId,
    });
    const hasModel = (k) => vehicleIds().includes(k);
    const visualKind = isBoat && !hasModel(p.kind) ? null : baseModel(p.kind);
    const reqVid = catalogId || visualKind;
    const obj = s?.obj || (reqVid ? vehicle(reqVid, { fallbackKind: visualKind, paint, variant, livery: idObj.livery, plateSpec: idObj.plateSpec, modelSpec: idObj.modelSpec }) : null);
    if (!obj) {
      parked.push(p);
      if (di >= 0) docked.push(p);
      if (wasMine) mine = p;
      return false;
    }
    const tail = opts.tail || null; if (tail) st._idleLean = -tail.bike.a * tail.side; else obj.setKickstand?.(false, false); // (tail: he sits, the rest of getting on goes with it: drive)
    shed(obj, st.health, st);
    if (s && !obj.plate && idObj.plateSpec) obj.setPlate?.(idObj.plateSpec);
    if (s && !obj.badge && idObj.modelSpec) obj.setBadges?.({ modelSpec: idObj.modelSpec, variant, livery: idObj.livery });
    if (s) shown.delete(p.id);
    if (!s) world.scene.add(obj.object);
    holdParked();
    obj.object.rotation.order = "YXZ";
    obj.object.scale.setScalar(1);
    mount(c, obj, "seat", 0); /* (at once: out of a standing pose he stood on the seat for a moment, head and shoulders through the roof) */ me.userData.seated = true;
    car = { st, v: obj, tail, visualId: obj.catalogId || visualKind, riderObj: me, mine: p.mine, rideable: !!p.rideable, docked: di >= 0, living: true, id: p.id || `p_${Date.now()}`, paint, variant };
    stampCarMeta(car, st, idObj, variant); st.dims = dimsOf(st, car.visualId);
    place();
    return true;
  }
  const hasSiren = () => !!car && SIRENS.has(car.variant);
  /** Siren and beacons of the driven ambulance or police vehicle on or off → on?, or null (it has none). */
  function toggleSiren() {
    if (!hasSiren()) return null;
    car.siren = !car.siren;
    car.v.setBeacon?.(car.siren);
    return car.siren;
  }
  /** The clinic's ambulance on its spot (social/hubs3d.js hubs.hospital.ambulance {x, y, h}; without one, the free place
   *  beside the clinic), once the player is near: a parked vehicle like the others, which the player can take. */
  function parkAmbulance() {
    const H = S.livingData?.hubs?.hospital;
    if (ambulance || !H || Math.hypot(H.x - S.px, H.y - S.py) > 150) return;
    const c = Math.cos(H.yaw || 0), s = Math.sin(H.yaw || 0), [L, W] = BODY.ambulance;
    const free = (p) => bodyDiscs(p.x, p.y, p.h, W, L).every(([x, y, r]) => !world.solidStill(x, y, r + 0.1) && !world.space?.wet?.(x, y));
    const at = H.ambulance || [[7.4, 0], [-6.4, 0], [7.4, 5], [-6.4, 5], [0, 7], [10, 0], [-9, 0]].map(([a, b]) => ({ x: H.x + a * c + b * s, y: H.y + a * s - b * c, h: Math.atan2(-c, s) })).find(free);
    ambulance = at ? { id: "hub_ambulance", kind: "ambulance", variant: "ambulance", paint: "#f7f8fa", x: at.x, y: at.y, h: at.h, rideable: true } : {};
    if (!at) return;
    if (H.ambulance) { H.ambulance.parked = true; world.space?.occ?.set?.("hub-bay", []); } // (its own body holds the ground now; the bay it leaves is free)
    docked.push(ambulance); // (docked: kept through the kerb rows' renewals, and where the player leaves it)
    parked.push(ambulance);
    holdParked();
  }
  /** What takes the ground someone gets off onto: a building, water, a thing, another vehicle, a person. */
  const footHit = (dry) => (x, y, r) => world.block.hit(x, y, r) || !!world.solid?.(x, y, r) || (dry && !!world.space?.wet?.(x, y));
  /** Eject or bail out from the current vehicle at ANY speed (keeps damaged vehicle parked on the street). */
  /** The vehicle under the player as a parked one's entry, or null. */
  function ridden() {
    if (!car) return null;
    const { st } = car;
    return {
      id: car.mine ? "mine" : car.id, kind: st.kind, visualId: car.visualId || st.kind, asRidden: car.visualId || null, x: st.x, y: st.y, h: st.h, dims: st.dims,
      mine: car.mine, rideable: car.rideable, docked: car.docked, health: st.health,
      paint: car.paint, variant: car.variant, livery: car.livery,
      plate: car.plate, plateSpec: car.plateSpec, modelLabel: car.modelLabel, modelSpec: car.modelSpec,
    };
  }
  /** Back on the vehicle pk (ridden()) in a scene built anew (mode.js rebuild). → is he on it? */
  function rideAgain(pk, me) {
    parked = parked.filter((p) => p.id !== pk.id); docked = docked.filter((p) => p.id !== pk.id); // (a moored boat is laid out again with the scene)
    parked.push(pk); if (pk.mine) mine = pk; if (pk.docked) docked.push(pk);
    return getOn(pk, me);
  }
  function eject(me) {
    if (!car) return null;
    const st = car.st, wasMine = car.mine;
    const isBoat = !!KINDS[st.kind]?.watercraft;
    const two = TWO_WHEELS.has(st.kind), w = isBoat ? (KINDS[st.kind]?.r || 1) * 0.6 + 0.9 : (hullOf(st)?.[1] || 1.8) / 2 + 0.5, back = (hullOf(st)?.[0] || 4) / 2 + (two ? 0.35 : 0.6); // (off two wheels he starts just clear of them: 1.6 m behind in one frame, he and the view jumped; out of a car just clear of its door: 2.2 m from its middle in one frame, Cần Thơ)
    let ex = st.x, ey = st.y;
    out: for (const hitFn of isBoat ? [footHit(true), footHit(false)] : [footHit(false)]) for (const [ox, oy] of [[0.5, w], [0.5, -w], [-back, 0]]) { // (off a boat: ashore, else in the water beside it, not in its hull)
      const cx = st.x + Math.cos(st.h) * ox - Math.sin(st.h) * oy;
      const cy = st.y + Math.sin(st.h) * ox + Math.cos(st.h) * oy;
      if (!hitFn(cx, cy, 0.4)) { ex = cx; ey = cy; break out; }
    }
    const pk = ridden();
    const left = Math.hypot(st.vx || 0, st.vy || 0); if (TWO_WHEELS.has(st.kind)) pk.fall = st.lean || 0;
    if (!isBoat && (left > 0.8 || TWO_WHEELS.has(st.kind))) setLoose(pk, st.vx || 0, st.vy || 0, st.yawRate || 0, Math.max(left, 2)); // (it goes on without its rider; a bike goes down, even one stopped dead by what it hit)
    parked.push(pk);
    if (wasMine) mine = pk;
    if (car.docked) docked.push(pk);
    holdParked();
    if (me?.userData.char) {
      dismount(me.userData.char, world.scene);
      me.userData.seated = false;
      me.position.set(ex, world.surface(ex, ey), -ey);
      me.rotation.y = Math.PI - toYaw(st.h);
      me.updateMatrixWorld?.(true);
    }
    S.px = ex; S.py = ey; // (the player is where his figure is: thrown from the saddle's place he jumped 1.6 m the frame after, and the view with him)
    clearJobPassenger();
    car.v.dispose();
    car = null; world?.signLamps?.(0, 0, 0, 0, 0);
    world.setRide?.(null);
    drawParked();
    return { x: ex, y: ey, yaw: toYaw(st.h), st, parkedEntry: pk };
  }
  /** B (owner 2026-12-06): the player's own bicycle, parked beside them at (x, y) facing yaw (the walking code's), on
   *  ground nothing holds (beside, else the other side, else ahead); a second call brings it again. → the parked
   *  entry, or null (on a vehicle, or no free ground near). */
  function callBike(x, y, yaw) {
    if (car) return null;
    const old = mine, keep = old && !spent(old.health, old.kind) ? { health: old.health, asRidden: old.asRidden, visualId: old.visualId } : null; // (it keeps its damage from call to call as long as it can be ridden)
    if (old) dropMine(!keep);
    const rx = Math.cos(yaw), ry = -Math.sin(yaw), fx = Math.sin(yaw), fy = Math.cos(yaw);
    for (const [a, b] of [[1.3, 0], [-1.3, 0], [0, 2], [1.3, 1.5], [-1.3, 1.5]]) {
      const px = x + rx * a + fx * b, py = y + ry * a + fy * b;
      if (world.block.hit(px, py, 0.7) || world.solid?.(px, py, 0.6)) continue;
      mine = { id: "mine", kind: "bicycle", x: px, y: py, h: Math.PI / 2 - yaw, mine: true, ...keep };
      parked.push(mine);
      holdParked();
      drawParked();
      return mine;
    }
    if (keep) { parked.push((mine = old)); holdParked(); drawParked(); } // (no room here: it stays where it was, as it was)
    return null;
  }
  /** The player's own bicycle is taken out of the world; all: and what came off it. */
  function dropMine(all) {
    const p = mine, s = shown.get(p.id), uid = p.health?.uid; mine = null; parked.splice(parked.indexOf(p), 1);
    if (s) {
      s.next?.object.removeFromParent(); s.obj.object.removeFromParent(); if (p.gone) s.obj.object.traverse((o) => { if (o.userData.whole) { for (const m of [o.material].flat()) m.dispose(); o.material = o.userData.whole; delete o.userData.whole; } });
      putPool(pools, poolKey(s.visualId || s.kind, s.variant, s.paint, s.obj.light), s.obj, 10);
      shown.delete(p.id);
    }
    if (all && uid != null && debris) { for (const o of [...debris.list]) if (o.of === uid) debris.gone(o); for (const q of debris.splinters) if (q.t > 0 && q.of === uid) debris.whole(q); }
    holdParked();
  }
  /** Past riding (owner 2026-12-28): nobody repairs it and nobody lifts it. The wreck lies as the physics left it and is taken away, its pieces
   *  with it, once the player does not look at it or is far from it, after 30 s at the latest, fading within a second (the dither of the props
   *  between the camera and the player: world/materials.js fading); never while it slides or they are being thrown off it. B does it at once (callBike). */
  function mineSpent(now) {
    const p = mine; if (!p || !spent(p.health, p.kind)) return;
    const moving = !!(p.loose || p.hand || S.livingData?.playerRagdoll?.active); if (moving || p.spentAt == null) p.spentAt = now;
    const k = wreckStays({ moving, seen: inView(at3(p)), far: Math.hypot(p.x - S.px, p.y - S.py), s: (now - p.spentAt) / 1000 }, S.phys?.data?.rewind?.ride?.v);
    if (k <= 0) return dropMine(true); if (k >= 1) return;
    if (!p.gone) { p.gone = { value: 0 }; shown.get(p.id)?.obj.object.traverse((o) => { if (o.isMesh && o.material && !o.userData.whole) { o.userData.whole = o.material; o.material = Array.isArray(o.material) ? o.material.map((m) => fading(m, p.gone)) : fading(o.material, p.gone); } }); }
    p.gone.value = 1 - k;
  }
  /** The player's own bicycle where it stands (null: none called, or being ridden). */
  const myBike = () => mine;
  /** Get off (E, only when nearly stopped): → {x, y, yaw} or null (still moving). */
  function getOff(me) {
    if (!car) return null;
    const st = car.st, isBoat = !!KINDS[st.kind].watercraft;
    const out = exitParked(parked, st, ...(isBoat ? [footHit(true)] : []), footHit(false)); // (never into a tree, another vehicle or a passer-by)
    if (!out) return null;
    const parkedEntry = parked[parked.length - 1];
    Object.assign(parkedEntry, {
      visualId: car.visualId || st.kind, asRidden: car.visualId || null, dims: st.dims,
      paint: car.paint, variant: car.variant, livery: car.livery,
      plate: car.plate, plateSpec: car.plateSpec, modelLabel: car.modelLabel, modelSpec: car.modelSpec,
    });
    if (car.mine) { mine = parkedEntry; Object.assign(mine, { id: "mine", mine: true }); } // (left where the player got off)
    else if (car.rideable) { parkedEntry.rideable = true; if (car.docked) docked.push(parkedEntry); }
    holdParked();
    if (me?.userData.char) {
      dismount(me.userData.char, world.scene);
      me.userData.seated = false;
      me.position.set(out.x, world.surface(out.x, out.y), -out.y);
      me.rotation.y = Math.PI - out.yaw;
      me.updateMatrixWorld?.(true);
    }
    clearJobPassenger();
    car.v.dispose();
    car = null; world?.signLamps?.(0, 0, 0, 0, 0);
    world.setRide?.(null);
    return { ...out, st, parkedEntry };
  }
  /** A new figure for the player while on the vehicle (a look change): it takes the seat. */
  function remount(me) {
    if (!car || !me?.userData.char) return false;
    mount(me.userData.char, car.v); me.userData.seated = true;
    return true;
  }
  const ride = { x: 0, y: 0, h: 0, len: BODY_L, w: 0.6, alpha: 1 }; // (the ridden body the walkers step out of: world.js setRide)
  /** A vehicle's height, pitch and roll on the ground under its wheels. It rests on them: over a crest its middle comes near the road and only
   *  the underside can hold it up; standing on the middle height left the wheels hanging. */
  function vehGround(x, y, h, kind, groundFn, visualId = null) {
    const K = KINDS[kind];
    if (K?.watercraft) return { y: world.water?.(x, y) ?? groundFn(x, y), pitch: 0, roll: 0 };
    const cs = visualId && visualId !== kind ? catalogSpec(visualId) : null;
    const defHl = kind === "bicycle" ? 0.59 : K?.bike ? 0.58 : kind === "bus" ? 3.25 : (kind === "xichlo" || kind === "bagac") ? 0.82 : kind === "suv" ? 1.47 : 1.38;
    const defHw = K?.bike ? 0.12 : kind === "bus" ? 0.96 : (kind === "xichlo" || kind === "bagac") ? 0.48 : kind === "suv" ? 0.78 : 0.73;
    const hl = cs?.wheelbase ? Math.max(0.48, Math.min(3.3, cs.wheelbase * 0.5)) : defHl;
    const hw = K?.bike ? 0.12 : (cs?.dims_m?.[1] ? Math.max(0.35, Math.min(1.05, cs.dims_m[1] * 0.39)) : defHw);
    const ch = Math.cos(h), sh = Math.sin(h);
    const yc = groundFn(x, y), belly = K?.bike ? 0.12 : kind === "bus" ? 0.2 : 0.17; // (the underside's height over the wheels' feet: the lowest of the models)
    const clampS = (v) => Math.max(yc - 0.18, Math.min(yc + 0.30, v));
    if (K?.bike) {
      const yf = clampS(groundFn(x + ch * hl, y + sh * hl));
      const yr = clampS(groundFn(x - ch * hl, y - sh * hl));
      const pitch = Math.max(-0.32, Math.min(0.32, Math.atan2(yf - yr, 2 * hl)));
      return { y: Math.max(yc - belly, (yf + yr) * 0.5), pitch, roll: 0 };
    }
    const yfl = clampS(groundFn(x + ch * hl - sh * hw, y + sh * hl + ch * hw));
    const yfr = clampS(groundFn(x + ch * hl + sh * hw, y + sh * hl - ch * hw));
    const yrl = clampS(groundFn(x - ch * hl - sh * hw, y - sh * hl + ch * hw));
    const yrr = clampS(groundFn(x - ch * hl + sh * hw, y - sh * hl - ch * hw));
    const pitch = Math.max(-0.32, Math.min(0.32, Math.atan2((yfl + yfr - yrl - yrr) * 0.5, 2 * hl)));
    const roll = Math.max(-0.24, Math.min(0.24, Math.atan2((yfl + yrl - yfr - yrr) * 0.5, 2 * hw)));
    return { y: Math.max(yc - belly, (yfl + yfr + yrl + yrr) * 0.25), pitch, roll };
  }
  /** How far the driven vehicle is still over the ground under it: off a ledge it comes down as a body falls, not at once (Cần Thơ: 2.4 m of
   *  embankment in one frame, and the view with it). ponytail: it still answers the wheel and the brake in the air. */
  const offGround = () => (car?.fall ? Math.max(0, car.fall.z - world.surface(car.st.x, car.st.y)) : 0);
  function place(gy) {
    const st = car.st, o = car.v.object, K = KINDS[st.kind], dyn = st.dyn;
    ride.x = st.x; ride.y = st.y; ride.h = st.h; { const B = hullOf(st); ride.len = (B?.[0] || BODY_L) + Math.abs(st.v || 0) / 15; ride.w = B?.[1] || 0.6; } // (as it is, and as far as it gets in a frame or two)
    world.setRide?.(ride);
    const gp = gy == null ? vehGround(st.x, st.y, st.h, st.kind, ground, car.visualId) : null;
    const baseY = gy ?? gp.y + offGround();
    const idleBikeLean = K.bike ? ((st._idleLean ??= 0) + (((Math.abs(st.v || 0) < 0.45 ? -0.105 : 0) - (st._idleLean || 0)) * 0.18)) : 0;
    if (K.bike) st._idleLean = idleBikeLean;
    const pitchTerm = st.suspPitch ?? dyn?.pitch ?? 0;
    const tip = Math.sin(Math.abs(dyn?.tipRoll || 0)) * (hullOf(st)?.[1] || 0) / 2; // (it turns over its outer wheel, not through the road)
    o.position.set(st.x, baseY + (st.bob || 0) + (st.suspHeave || 0) + tip, -st.y);
    o.rotation.set(-(pitchTerm + (gp?.pitch || 0)), st.h + Math.PI / 2, (K.bike ? st.lean + idleBikeLean : 0) + (dyn?.tipRoll || 0) + (st.roll || 0) + (st.suspRoll || 0) + (gp?.roll || 0));
    if (car.riderObj?.userData?.seated) {
      if (car.riderObj.position.lengthSq() > 1e-6) car.riderObj.position.set(0, 0, 0);
      car.riderObj.quaternion.identity();
    }
  }
  const massOf = (kind, traffic = null) => TRAFFIC_KG[traffic] || VEHICLE_SPECS[kind]?.mass || 1200;
  const MIRRORED = new Set(["underbone", "scooter"]);
  /** Each parked vehicle holds the ground under it (the player on foot and the walkers go round it), moved or not. */
  function holdParked() {
    const on = (f) => parked.filter((p) => !p.loose && !p.pose && BODY[p.kind] && !KINDS[p.kind]?.watercraft && f(p)).flatMap((p) => { const c = Math.cos(p.h), s = Math.sin(p.h); return [...bodyDiscs(p.x, p.y, p.h, hullOf(p)[1], hullOf(p)[0], true).map(([x, y, r]) => (p.fall ? [x, y, r, , p] : [x, y, r])), ...(MIRRORED.has(p.kind) ? [0.36, -0.36].map((u) => [p.x + c * 0.25 - s * u, p.y + s * 0.25 + c * u, 0.1]) : [])]; }), occ = world?.space?.occ; // (their corners and sides too: a hen stood 0.2 m in one; and the mirrors, wider than the body)
    occ?.set("parked", on((p) => !p.body)); occ?.set("parked-bodies", on((p) => p.body)); // (the second: those that give way to a push, physics/around.js)
  }
  /** The walls that stand in a lane near the player (drive/lanewalls.js), looked for again every 3 s and 30 m on (the houses come in pieces). */
  let walls = [], wallsAt = null; const inLanes = () => { const t = performance.now(); if (graph && (!wallsAt || t - wallsAt[2] > 3000 || Math.hypot(S.px - wallsAt[0], S.py - wallsAt[1]) > 30)) { wallsAt = [S.px, S.py, t]; walls = laneWalls(graph, S.px, S.py, 110, world.block.built); } return walls; };
  /** Can p, knocked out of the traffic, be driven on: it stands where it was, whole again? */
  const fit = (p) => !p.fall && whole(p), whole = (p) => !p.loose && !p.up && !p.pose && !p.health?.exploded && (p.health?.stage || 0) < DMG_STAGE.FIRE /* (it smokes and still runs: they ride on with it as it is) */ && ![...S.phys?.loose?.values?.() || []].some((c) => c.o === p);
  const call = (p, now) => { p.agent.asked = now; sim?.back?.({ id: p.agent.id, kind: p.agent.kind }, p.x, p.y, p.h); };
  const lying = (p) => Math.abs(p.fall || 0) > 0.3 && !p.hand;
  const _up = new Vector3(), _fw = new Vector3();
  /** The two-wheeler p as it lies, also where the physics has it: {kind, x, y, h, fall, z: how high, turn: rad it leans} */
  function asLies(p) {
    if (!p.pose || !TWO_WHEELS.has(p.kind)) return p; const q = p.pose.quaternion, u = _up.set(0, 1, 0).applyQuaternion(q), f = _fw.set(0, 0, 1).applyQuaternion(q), w = Math.atan2(f.x * u.z - f.z * u.x, u.y);
    return { kind: p.kind, x: p.pose.position.x, y: -p.pose.position.z, h: Math.atan2(-f.z, f.x), fall: u.y > 0.9 ? 0 : Math.sign(w) * 1.4, z: p.pose.position.y - world.surface(p.pose.position.x, -p.pose.position.z), turn: w, steep: Math.abs(f.y) };
  }
  /** Is p, which the physics had, free to be lifted: at rest and clear of the others? What lies on another is pulled off it first, the uppermost first, by the hands that hold it (m: people/mount.js Drag); then it is where it lies, in nobody's body. → true; null: it is hooked, p.hook [x, y] the way off */
  function freed(p, m = null) {
    if (!p.pose) return true; p.hook = null; const P = S.phys, a = asLies(p), A = groundOf(a); let x = 0, y = 0;
    for (const o of parked) if (o !== p && BODY[o.kind] && !KINDS[o.kind]?.watercraft && Math.abs(o.x - p.x) < 12) { const b = asLies(o), c = boxContact(A, groundOf(b)); if (!(c?.depth > 0.02)) continue; if (o.pose && b.z > a.z + 0.03 && a.z < 0.12) { P?.tug(p, null); return false; } /* (that one lies on it: first that one) */ x += c.nx; y += c.ny; }
    const l = Math.hypot(x, y); if (l > 1e-3) { p.hook = [x / l, y / l]; if (m?.phase === "drag") P?.tug(p, m.u, p.hook); return null; } if (P && !P.tug(p, null)) return false;
    if (a.fall && (a.steep > 0.5 || Math.abs(a.turn) < 0.9)) return false; let fall = a.fall, rest = null;
    if (fall && Math.abs(a.turn) < 1.9) { asLies(p); const g = vehGround(a.x, a.y, a.h, p.kind, world.surface, p.visualId); const v = shown.get(p.id)?.obj, pitch = Math.asin(_fw.y) - g.pitch; fall = a.turn - g.roll; rest = { a: Math.abs(fall), y: p.pose.position.y - g.y - (v ? sole(lows(v, true), fall, pitch) : lieUp(p.kind, fall)), pitch }; /* (_fw: asLies has just set it) */ } // (it stays as it lies, on its bars or a wheel: laid flat on its side it jumped, a wheel 20 cm in the air)
    Object.assign(p, { x: a.x, y: a.y, h: a.h, pose: null, fall, rest, apart: 0 }); return true;
  }
  /** Somebody takes hold of the two-wheeler p as it is now, to lift it if it lies and to get on (people/mount.js; o: from {x, y, yaw}, k, rate, rider, dz) → the Mount, null: not now (it slides, time runs back for it, it is not drawn). */
  function handsOn(p, o = {}) {
    const v = shown.get(p.id)?.obj; if (!v || !TWO_WHEELS.has(p.kind) || p.loose || p.up || S.phys?.loose?.get(p)?.heap) return null; if (!freed(p)) return null; const down = lying(p);
    const gp = vehGround(p.x, p.y, p.h, p.kind, world.surface, v.catalogId || p.kind), c = Math.cos(p.h), s = Math.sin(p.h), left = o.from ? (o.from.y - p.y) * c - (o.from.x - p.x) * s : 1, own = left >= 0 ? 1 : -1;
    const side = o.rider?.side || o.side || (down && !(o.quick && standsFree(p, p.x - s * own * 0.35, p.y + c * own * 0.35, 0.2)) ? -Math.sign(p.fall) : own); // (the player lifts it from the side he stands on, where that is free; the others from where it lies towards them)
    const m = new Mount({ B: placesOn(v), lows: lows(v), p, side, kg: VEHICLE_SPECS[p.kind]?.curbKg, W: hullOf(p)[1], lean: down ? -p.fall * side : 0, ground: world.surface, tilt: [gp.pitch, -gp.roll], rest: down ? p.rest : null, ...o }); return m;
  }
  /** The bike p as the hands of m have it now, dt s on; without m they let go: what does not stand on its own falls back. */
  function handled(p, m, dt = 0) {
    if (m) { p.hand = m; m.dt = dt; p.fall = m.bike.down ? -m.bike.a * m.side : 0; return; } if (!(m = p.hand)) return; p.hand = null; if (p.loose) return;
    if (m.bike.down || !m.bike.stand) Object.assign(p, { loose: true, fall: -m.bike.a * m.side, fallTo: (m.bike.down && m.bike.a < 0 ? 1 : -1) * m.side * 1.4, fallV: 0, vx: 0, vy: 0, w: 0 });
  }
  /** Does somebody lift the bike next to p, or sit on it and has not left yet? No room for two: these wait (30 s at most, then the other is only an obstacle). */
  const roomFor = (p) => { const a = asLies(p), [L, W] = hullOf(p); return [groundOf(a), { x: p.x, y: p.y, h: p.h, L, W }, liftersOf(a)]; }; // (as it lies, as it will stand, and who lifts it)
  const beside = (p) => { if (!TWO_WHEELS.has(p.kind)) return false; let R = null; return parked.some((q) => q !== p && q.hand && q.hand.el < 30 && Math.hypot(q.x - p.x, q.y - p.y) < 4 && (R ||= roomFor(p)).some((A) => roomFor(q).some((B) => boxContact(A, B)?.depth > 0.08))); };
  /** The side from which n takes the two-wheeler p that stands there: the one they came to first, or the other when that was shut (blocked). Asked anew at each step it changed as they crossed its middle line behind the wheel, and they stepped to and fro there for minutes. → a point on that side */
  const takenFrom = (p, n) => { const left = (n.y - p.y) * Math.cos(p.h) - (n.x - p.x) * Math.sin(p.h) >= 0 ? 1 : -1; p.takes ??= left; return left * p.takes * (p.over ? -1 : 1) > 0 ? { x: n.x, y: n.y } : { x: 2 * p.x - n.x, y: 2 * p.y - n.y }; };
  /** Whoever was knocked off vehicle id: where they get on again {x, y, wait: it cannot be driven yet, they stand off from it}, null while it slides, true once it drives on, false when it is theirs no more; p: the vehicle; x, y: where they lift it or get on. there: they sit on it now; sits {seat, dz (m forward of it), i: 0 the rider}: whose place → h, and on {x, y, z over the ground, clip}. */
  function rideOn(id, there, sits = null, n = null) {
    const p = parked.find((q) => q.id === id); if (!p?.agent) return !p && car?.id !== id && !hiddenAgents.has(+id.slice(3));
    if (p.hand || lying(p)) p.takes = null;
    if (p.loose) return null; if (p.pose && n?.vitals?.state === "ok" && !(n.vitals.dustMs > 0)) freed(p); // (clear of the others it is where it lies; hooked it waits for hands: dragged)
    const wait = !whole(p) || !p.hand && beside(p), now = Date.now(), at = asLies(p); if (!wait && !p.fall && there && !(now - p.agent.asked < 1000)) call(p, now);
    const w = (hullOf(p)?.[1] || 0.7) / 2 + (wait ? 1.6 : 0.4), c = Math.cos(at.h), s = Math.sin(at.h), u = sits?.i ? -0.1 - 0.6 * sits.i : sits ? 0.3 : 0, v = shown.get(id)?.obj, o = v?.seats?.[sits?.seat || "seat"]; // (two: one at the handlebar, one at the rear wheel)
    const q = o?.getWorldPosition(_seen), dz = sits?.dz || 0, on = q ? { x: q.x + c * dz, y: -q.z + s * dz, z: q.y - world.surface(p.x, p.y), clip: v.spec.seats[sits?.seat || "seat"] } : null;
    const m = !wait && !p.hand && TWO_WHEELS.has(p.kind) ? handsOn(p, n && !p.fall ? { from: takenFrom(p, n) } : {}) : null, b = m && sits?.i ? handsOn(p, { rider: m, dz }) : m, f = b?.at(b.start); if (f) return { x: f.x, y: -f.z, wait, h: p.h, on, p };
    const side = p.hand?.side || (lying(p) ? -Math.sign(p.fall) : p.over ? -1 : 1); /* (the side it is taken from: who sits behind was sent to the left of it always, and stood across the bike from the one who held it) */ return { x: at.x - s * w * side + c * u, y: at.y + c * w * side + s * u, wait, h: at.h, on, p };
  }
  /** Who sat at dz behind the rider of the agent-made vehicle `id` stays behind: it is drawn without them from now on. */
  const staysBehind = (id, dz) => { const a = +id.slice(3); offs.set(a, (offs.get(a) || new Set()).add(dz)); };
  /** n cannot get to their place `at` by their two-wheeler p for s seconds now: one that stands they take from its other side (one that lies they pull clear first: dragFrom). → true: they begin from where they are (nobody waits for ever) */
  function blocked(p, n, at, s) {
    if (s < 3) return false; if (!lying(p) && !p.over && s > 5) { p.over = true; n.short = null; return false; }
    return s > 10 && Math.hypot(n.x - at.x, n.y - at.y) < 1.3;
  }
  /** May somebody stand at (x, y): nothing there, no vehicle, none that lies? */
  const standsFree = (p, x, y, r = 0.25) => !(world.solidFolk || world.solid)?.(x, y, r) && !round(p).some((o) => boxDist(o.L ? o : groundOf(o), x, y) < r);
  /** One step of the pull on one that lies, the way u, never up or down a kerb (it kept the height it had lain at: 16 cm in the footway). → true: it moved */
  function pulls(p, [ux, uy], d, w = p) {
    const G = groundOf(p), c = Math.cos(p.h), s = Math.sin(p.h), g = (x, y) => world.surface(x, y), at = [-1, 0, 1].flatMap((f) => [-1, 1].map((l) => [G.x + (c * f * G.L - s * l * G.W) / 2, G.y + (s * f * G.L + c * l * G.W) / 2]));
    return !at.some(([x, y]) => Math.abs(g(x + ux * d, y + uy * d) - g(x, y)) > 0.03) && pull(w, ux * d, uy * d, round(p), (x, y, r) => world.solidStill(x, y, r));
  }
  /** From which end, and which way, can n pull their two-wheeler p clear: where they can stand and step back, and it can come. tried: the ones that did not do → {x, y: where they stand, key, w, u} | null */
  function dragFrom(p, n, tried) {
    const v = shown.get(p.id)?.obj, a = asLies(p); if (!v?.wheels?.length || p.loose || p.up) return null; const L = [];
    for (const [i, w] of v.wheels.entries()) { w.node.getWorldPosition(_seen); const f = Math.sign((_seen.x - a.x) * Math.cos(a.h) + (-_seen.z - a.y) * Math.sin(a.h)) || 1; for (const k of f < 0 ? [0] : [0, 0.5, -0.5]) {
      const key = `${i}${k}`, h = a.h + (f < 0 ? Math.PI : 0) + k, u = [Math.cos(h), Math.sin(h)]; if (tried.has(key)) continue; const e = rim(v, w, u), x = e.x + u[0] * 0.62, y = e.y + u[1] * 0.62;
      if (!standsFree(p, x, y) || !standsFree(p, x + u[0] * 0.45, y + u[1] * 0.45) || !p.pose && !pulls(p, u, 0.1, { ...p }) || inPull(p, n, u)) continue; L.push({ x, y, key, w, u, cost: Math.hypot(x - n.x, y - n.y) - (p.pose && p.hook ? 3 * (u[0] * p.hook[0] + u[1] * p.hook[1]) : 0) }); } }
    return L.sort((q, r) => q.cost - r.cost)[0] || null;
  }
  /** Hands on it: → people/mount.js Drag */
  const dragBy = (p, d, n, k = 1) => shown.get(p.id)?.obj && new Drag({ v3: shown.get(p.id).obj, w: d.w, u: d.u, k, ground: world.surface, from: { x: n.x, y: n.y, yaw: n.yaw } });
  /** Who stands where p would be pulled to, the way u? (Not who pulls, by: themselves, or their hands on it. The bike went through the legs of the man who waited beside it.) */
  function inPull(p, by, [ux, uy]) {
    const a = asLies(p), G = groundOf(a), to = { ...G, x: G.x + ux * 0.15, y: G.y + uy * 0.15 }, hit = (o) => { const d = boxDist(to, o.x, o.y); return d < 0.22 && d <= boxDist(G, o.x, o.y); };
    for (const o of S.livingData?.world?.npcs.values() || []) if (o !== by && (!o.drag?.m || o.drag.m !== by) && !o.inVehicleId && Math.abs(o.x - a.x) < 4 && hit(o)) return o; return (world.bodies?.(a.x, a.y, 3) || []).find((b) => b.cls === "person" && hit(b)) || null;
  }
  /** Does somebody besides crew stand where p stands once it is lifted? They are asked to step aside, and it is lifted then. (It rose into who waited there for the bike beside it.) */
  function inStand(p, crew) {
    const [len, wid] = hullOf(p) || [2, 0.7], G = { x: p.x, y: p.y, h: p.h, L: len, W: wid }; for (const o of S.livingData?.world?.npcs.values() || []) if (!crew.includes(o) && !o.inVehicleId && Math.abs(o.x - p.x) < 3 && Math.abs(o.y - p.y) < 3 && boxDist(G, o.x, o.y) < 0.2) { S.phys?.returns?.asked?.set(p, { x: o.x, y: o.y, r: 0.3, fx: p.x, fy: p.y, till: S.phys.now + 0.5 }); return true; } return false;
  }
  /** Whoever holds it (m) pulls, dt s, until they can get to `at` to lift it. → true: go on, false: it does not come, null: it is clear */
  function dragged(p, m, at, dt) {
    if (shown.get(p.id)?.obj !== m.v3 || p.loose || p.up) return false; const back = m.at(m.P.hips, _seen), [ux, uy] = m.u; if (!standsFree(p, back.x + ux * 0.3, -back.z + uy * 0.3, 0.2)) return false;
    const o = inPull(p, m, m.u); if (o) { S.phys?.returns?.asked?.set(m, { x: o.x, y: o.y, r: 0.3, fx: p.x, fy: p.y, till: S.phys.now + 0.5 }); return (m.waits = (m.waits || 0) + dt) < 5; } /* (they hold on until that one has stepped aside) */
    if (p.pose) { if (boxDist(groundOf(asLies(p)), back.x, -back.z) < 0.12) return false; /* (it has swung round against them: another way) */ const f = freed(p, m); return f === null ? m.t < 5 : f ? null : false; }
    if (at?.x != null && (m.far || 0) > 0.3 && standsFree(p, at.x, at.y, 0.3)) return null; const ok = pulls(p, m.u, 0.4 * dt); if (ok) { m.far = (m.far || 0) + 0.4 * dt; holdParked(); } return ok;
  }
  /** Does one that is parked, or lies, stand where the traffic has a? */
  const standsIn = (a) => { const A = { x: a.x, y: a.y, h: a.h, L: a.len || VEH[a.kind].lenM, W: a.w || VEH[a.kind].wM }; return parked.some((p) => BODY[p.kind] && Math.abs(p.x - a.x) < 9 && Math.abs(p.y - a.y) < 9 && boxContact(A, groundOf(asLies(p)))?.depth > 0.05); };
  /** What whoever drives on again must not ride into: (x, y, h) → how deep (m) a would stand there in a vehicle, also one that lies, or in a thing of the street. */
  function shutFor(a, q) {
    const L = a.len || VEH[a.kind].lenM, W = a.w || VEH[a.kind].wM, O = round(q, a).flatMap((o) => (o.L ? [o] : TWO_WHEELS.has(o.kind) && o.fall ? [groundOf(o), { x: o.x, y: o.y, h: o.h, L: hullOf(o)[0], W: 0.6 }] /* (where it lies, and where it will stand: one waited right there, and it was lifted into his) */ : [groundOf(o)])), P = [...(world.bodies?.(q.x, q.y, 6) || []).filter((b) => b.cls === "person"), ...[...(S.livingData?.world?.npcs.values() || [])].filter((n) => !n.inVehicleId && Math.abs(n.x - q.x) < 6 && Math.abs(n.y - q.y) < 6)] /* (the street's strollers, and who fell or stops there: one waited for his bike, and the other rode through him) */, clear = (x, y) => world.space?.clear?.(x, y) ?? -1, kerb = clear(a.x, a.y) < -0.1;
    const shut = (x, y, h) => { const B = { x, y, h, L, W: W < 1 ? 0.6 : W }; let d = 0; shut.run = false; const m = (v, run = false) => { if (v > d) { d = v; shut.run = run; } }; for (const o of O) m(boxContact(B, o)?.depth || 0, o.run || false); const N = W < 1 ? { ...B, W: 0.4 } : B, far = L / 2 + 3; // (its true length: three points along it let the wheel 0.2 m into a parked car)
      for (const b of P) m(0.2 - boxDist(N, b.x, b.y)); for (const q of world.space?.occ?.near(x, y, far, (k, q) => !/^parked/.test(k) && !/^life:/.test(k) && !world.stage?.loose?.gone?.(q)) || []) m(q[2] - boxDist(N, q[0], q[1]));
      return d + offRoad(x, y, h, L, B.W, world.block.hit, kerb && (q.turns > 1 ? (x, y) => clear(x, y) - 0.4 * (q.turns - 1) : clear)); }; return shut; // (turns: twice back and forth got them nowhere, now they walk it out astride, a wheel over the kerb if need be, and further after each vain try (a pole at the kerb): between a parked car and the kerb one turned for minutes; run: by the traffic that runs, 2 while it moves, 1 while it stands: it goes on by itself; how deep, not just that it is: who got on right beside a parked car was in its spot already, and rode off through its corner)
  }
  /** What stands in the traffic's way: the vehicles knocked over or left in the road (the kerb's own rows, planParked's
   *  p<n>, stand clear of the lanes) → the sim's obstacles [{x, y, v, r, pass}]: at rest the traffic goes round them where
   *  there is room (core/pass.js). */
  /** The baskets that stand in the street until who fell takes them up (social/load.js): [x, y, r]. */
  const loads = () => (debris?.list || []).filter((b) => b.kind === "load" && b.on != null && !b.from).map((b) => [b.p.x, -b.p.z, Math.min(b.h[0], b.h[2]) + 0.02]);
  const strays = () => [...(S.phys?.lies || []), ...loads().map((q) => [...q, true])].map(([x, y, r, still]) => ({ x, y, v: 0, r, pass: still })).concat((world.stage?.beasts?.(S.px, S.py, DRAW_R) || []).filter((a) => a.z0 < 1 && a.slot !== "duck").map((a) => ({ x: a.x, y: a.y, v: 0, r: Math.max(a.L, a.W) / 2, pass: true })) /* (an animal on the road: they brake, or go round it) */).concat(nearAgents.filter((a) => enters.get(a.id)?.on > 2).flatMap((a) => bodyDiscs(enters.get(a.id).x, enters.get(a.id).y, enters.get(a.id).h, a.w || VEH[a.kind].wM, a.len || VEH[a.kind].lenM, true).map(([x, y, r]) => ({ x, y, v: 0, r, pass: true }))) /* (who follows into the lane, far behind their place in it: one stopped at the lights in the very spot where they rode) */).concat(parked.filter((p) => !p.pose && (p.vx != null || !/^p\d/.test(p.id)) && BODY[p.kind] && !KINDS[p.kind]?.watercraft && Math.abs(p.x - S.px) < DRAW_R && Math.abs(p.y - S.py) < DRAW_R)
    .flatMap((p) => { const k = p.loose ? Math.hypot(p.vx || 0, p.vy || 0) / 10.8 : 0; return (k > 0.1 ? [0, k] : [0]).flatMap((k) => bodyDiscs(p.x + (p.vx || 0) * k, p.y + (p.vy || 0) * k, p.h, hullOf(p)[1], hullOf(p)[0], true)).map(([x, y, r]) => ({ x, y, v: 0, r, pass: !p.loose, of: p.id })); })); // (one that slides is seen to end up v²/2µg on (crash.js DOWN_MU): they stop short of that place)
  /** The vehicles knocked away or left moving (crash.js stepLoose) slide on until they rest, stopped by the walls and by
   *  the other vehicles. */
  const _seen = new Vector3();
  const at3 = (p) => ({ x: p.x, y: world.surface(p.x, p.y) + 0.6, z: -p.y }), inView = (p) => { _seen.copy(p).project(world.camera); return _seen.z < 1 && Math.abs(_seen.x) < 1.1 && Math.abs(_seen.y) < 1.1; };
  function stepLooseVehicles(dt) {
    let settled = false;
    for (const p of parked) {
      if (!p.loose) continue;
      if (Math.hypot(p.vx, p.vy) > 1.5 && BODY[p.kind]) { const k = bowl({ x: p.x, y: p.y, h: p.h, L: hullOf(p)[0] + 0.2, W: hullOf(p)[1] + 0.2 }, p.vx, p.vy, massOf(p.kind)); p.vx *= k; p.vy *= k; }
      stepLoose(p, dt, (x, y, r) => world.solidStill(x, y, r) || vehicleAt(x, y, r, 0, p.x, p.y, p.id)); apart(p, round(p), dt, (x, y, r) => world.solidStill(x, y, r));
      if (!p.loose) settled = true;
    }
    if (settled) holdParked();
  }
  /** The vehicles round p (crash.js apart). */
  const round = (p, me = p) => [...parked.filter((q) => q !== me && BODY[q.kind] && !KINDS[q.kind]?.watercraft && Math.abs(q.x - p.x) < 9 && Math.abs(q.y - p.y) < 9).map(asLies), ...nearAgents.filter((a) => enters.has(a.id) || Math.abs(a.x - p.x) < 9 && Math.abs(a.y - p.y) < 9).map((a) => (a !== me && enters.has(a.id) ? { ...a, ...enters.get(a.id) } : a)).filter((a) => a !== me && (a.alpha ?? 1) > 0.5 && Math.abs(a.x - p.x) < 9 && Math.abs(a.y - p.y) < 9).map((a) => ({ x: a.x, y: a.y, h: a.h, L: a.len || VEH[a.kind].lenM, W: a.w || VEH[a.kind].wM, run: !enters.has(a.id) && ((a.v || 0) > 0.3 ? 2 : Math.cos(a.h - (p.h ?? a.h)) > -0.5 && 1) })) /* (one that stands nose to nose with them waits for them, it is no queue: two waited for each other for minutes, and the street behind both) */, ...(car && BODY[car.st.kind] ? [car.st] : [])];
  /** A vehicle standing or driving at (x, y) for a body of radius r at height z that a step from (fx, fy) brings closer
   *  (one inside it already is let out): its id, or null. skip: an id not looked at. */
  function vehicleAt(x, y, r, z = 0, fx = x, fy = y, skip = null) {
    const over = (b, H) => z < H && boxDist(b, x, y) < r && boxDist(b, x, y) < boxDist(b, fx, fy) - 1e-6;
    for (const p of parked) {
      const B = hullOf(p);
      if (p.id === skip || !B || Math.abs(p.x - x) > 9 || Math.abs(p.y - y) > 9) continue;
      if (over({ x: p.x, y: p.y, h: p.h, L: B[0], W: B[1] }, p.fall ? 0.5 : B[2])) return p.id;
    }
    for (const a of nearAgents) {
      if (Math.abs(a.x - x) > 9 || Math.abs(a.y - y) > 9 || (a.alpha ?? 1) < 0.5) continue;
      const V = VEH[a.kind];
      if (over({ x: a.x, y: a.y, h: a.h, L: a.len || V.lenM, W: a.w || V.wM }, V.cls === "bike" ? 1 : V.cls === "car" ? 1.4 : 3)) return `ai_${a.id}`;
    }
    if (car && car.id !== skip) {
      const B = hullOf(car.st);
      if (B && over({ x: car.st.x, y: car.st.y, h: car.st.h, L: B[0], W: B[1] }, B[2])) return car.id;
    }
    return null;
  }
  /** What stops a person thrown through the air (feet z m up) at (x, y) coming from (fx, fy): walls, trunks, vehicles; off: not the one they came off. */
  function bodySolid(x, y, r = 0.35, z = 0, fx = x, fy = y, off = null) {
    const own = world.space?.occ?.hit(fx, fy, r) ?? null;
    return world.solidStill(x, y, r, own, z, true) || !!vehicleAt(x, y, r, z, fx, fy, off) || z < 0.3 && loads().some(([X, Y, R]) => { const d = Math.hypot(X - x, Y - y); return d < R + r && (fx === x && fy === y || d < Math.hypot(X - fx, Y - fy)); });
  }
  /** The vehicle a "struck" event names takes its share of the blow: a parked one slides (and falls), a traffic one
   *  leaves the sim and becomes such a body, its rider thrown or its driver getting out (event {type: "knocked", …}). */
  function knock(e, ev) {
    const o = e.other;
    if (o.p) {
      if (e.dv < 0.15) { o.p.x = o.x; o.p.y = o.y; return; }
      Object.assign(o.p, { x: o.x, y: o.y });
      setLoose(o.p, e.vx, e.vy, e.w, e.dv);
      dentOther(o.p, e, ev);
      return;
    }
    const a = o.a, info = o.info, v0x = Math.cos(a.h) * (a.v || 0), v0y = Math.sin(a.h) * (a.v || 0), near_ = heroTraffic.get(a.id);
    if (e.its < 5 && !e.stays && near_ && VEH[a.kind].cls !== "bike") { // a light one: it keeps the mark and drives on (docs/DAMAGE.md; harder struck it stands there with its lights blinking)
      const h = (near_.health ||= createVehicleHealth(info.kind)), w = { kind: info.kind, x: a.x, y: a.y, h: a.h, dims: dimsOf({ kind: info.kind }, near_.visualId || null) }, { px, py, nx, ny } = e.at;
      if (addHit(h, w, { px, py, nx: -nx, ny: -ny, v: e.its })) splinter(px, py, 0.6, v0x, v0y, h);
      shed(near_.vehObj, h, { x: a.x, y: a.y, vx: v0x, vy: v0y }); return;
    }
    hiddenAgents.set(a.id, Date.now() + 90000);
    const i = nearAgents.indexOf(a);
    if (i >= 0) nearAgents.splice(i, 1);
    let sat = [], face = []; const hero = heroTraffic.get(a.id), id = `ai_${a.id}`, isBike = VEH[a.kind].cls === "bike";
    const pk = { id, ...(hero?.health && { health: hero.health }), kind: info.kind, x: o.x, y: o.y, h: a.h, rideable: true, paint: info.paint, variant: info.variant, livery: hero?.livery ?? info.livery, plateSpec: hero?.plateSpec, modelSpec: hero?.modelSpec, modelLabel: hero?.modelLabel, visualId: hero?.visualId || info.catalogId || info.kind };
    if (hero) { // (the very model that drove there: no swap)
      heroTraffic.delete(a.id); liveTrafficIds.delete(a.id);
      world.setLiveTrafficIds?.(liveTrafficIds.size ? liveTrafficIds : null);
      face = [hero, ...hero.back].map((p) => p.rides?.face); if (isBike) { sat = [hero.rider, ...hero.back.map((p) => p.c)].map((c) => c && { p: c.object.getWorldPosition(new Vector3()), clip: c.name }); hero.rider?.dispose?.(); for (const p of hero.back) p.c.dispose(); } else if (hero.rider) inside.set(id, { p: pk, c: hero.rider, v3: hero.vehObj, still: 0 }); /* (in a cab they sit through it: letsOut) */
      shown.set(id, { obj: hero.vehObj, kind: pk.kind, visualId: hero.visualId, paint: pk.paint, variant: pk.variant });
    }
    else if (isBike) sat = ["ride", ...(info.back || []).map(() => "pillion")].map((clip, i) => { const f = -0.26 - 0.36 * i, x = pk.x + f * Math.cos(a.h), y = pk.y + f * Math.sin(a.h); return { p: new Vector3(x, world.surface(x, y) + (info.kind === "bicycle" ? 0.88 : 0.75), -y), clip }; }); // (no figures of their own on it yet, ones of the crowd: where a model's seats are, or for a picture they stood on the saddle)
    if (RIDDEN.has(VEH[a.kind].id) && !a.svc && !who.has(a.id)) who.set(a.id, info.riderChar); // (struck before he was ever drawn near: he stays the person he falls as, else he got on again as somebody nobody near looks like)
    pk.agent = { id: a.id, kind: a.kind, at: Date.now() }; pk.dims = dimsOf(pk);
    setLoose(pk, e.vx, e.vy, e.w, e.dv);
    parked.push(pk);
    dentOther(pk, e, ev); pk.hazard = !isBike;
    if (hero?.bare) return; // (its officer has got off: nobody is thrown)
    const [rx, ry] = riderThrow(v0x, v0y, e.vx - v0x, e.vy - v0y);
    ev.push({ type: "knocked", id, agentId: a.id, kind: info.kind, isBike, x: pk.x, y: pk.y, h: pk.h, vx: rx, vy: ry, speed: e.speed, char: info.riderChar || "man", paints: [info.riderShirt, info.riderLegs || "#2f3a4f"], hat: info.riderHat, hatCol: info.riderHatCol, mask: info.mask, face: face[0], inside: inside.has(id), sat: sat[0], sits: { seat: "seat", dz: 0, i: 0 } });
    if (isBike && info.back?.length) info.back.forEach((p, i) => { const q = 0.5 - p.dz; ev.push({ ...ev.at(-1), ...p, face: face[i + 1], sat: sat[i + 1], sits: { seat: "seat2", dz: p.dz, i: i + 1 }, agentId: `${a.id}_${i + 2}`, pillion: true, x: pk.x - q * Math.cos(a.h), y: pk.y - q * Math.sin(a.h), vx: rx * (0.85 + 0.1 * i), vy: ry * (0.85 + 0.1 * i) }); }); // (who sat behind lands a little short of the rider; also when they were not drawn yet)
  }
  const OUT = { door: true, side: true, roof: true }; // the switches: how whoever sits in a struck car gets out of one on its wheels, on its side, on its roof; false: he keeps his seat, stunned, until it stands again, and drives on if it runs (a burning one on its wheels he still leaves)
  /** How whoever sits in the struck vehicle `id` gets out, once it has come to rest → a motion (people/mount.js) from the very pose they sit in: by the door of one that stands on its wheels, by the windscreen of one that lies; null: not yet; false: nobody was drawn in there. k: how tall. */
  function letsOut(id, k, rate) {
    const q = inside.get(id); if (!q?.c) return false; if (q.still < 0.6) return null;
    const { p, c, v3 } = q, o = v3.object; o.updateMatrixWorld(true); const up = _fw.set(0, 1, 0).applyQuaternion(o.quaternion).y, bones = {}; let hips = null;
    c.object.traverse((b) => { if (b.isBone) { bones[b.name] = b.getWorldQuaternion(new Quaternion()); if (b.name === "hips") hips = b.getWorldPosition(new Vector3()); } }); if (!hips) return false;
    const from = { hips, q: bones }, S1 = o.worldToLocal(hips.clone());
    if (up > 0.8) {
      const w = OUT.door && BY_DOOR.has(shown.get(id)?.visualId) && ((d) => d?.key === "door_fl" && d.share === 1 && d)(doorWay(p, true)) /* (measured only by his own door, wide open) */, D = w && v3.leaves.find((d) => d.key === w.key); if (!D && (p.health?.stage || 0) < DMG_STAGE.FIRE) return q.still > 6 ? 0 : null; // (its whole model is on its way, something stands before the doors, or no way by the door that keeps clear of its leaf: he keeps his seat and drives on)
      if (!D) { const [L, W] = hullOf(p), big = L > 6; return new Aisle({ p: { x: p.x, y: p.y, h: p.h }, D: { key: null, x: big ? -W / 2 : Math.sign(S1.x) * W / 2, z: big ? L / 2 - 0.8 : S1.z + 0.45, len: 0.9 }, S: S1.toArray(), from, k, ground: world.surface, rate }); } // (it burns: out, where the door is, though no leaf of it opens)
      if (D.slide || /^door_[fm]$/.test(D.key)) return new Aisle({ p: { x: p.x, y: p.y, h: p.h }, D, S: S1.toArray(), from, k, ground: world.surface, rate });
      const m = new Board({ p: { x: p.x, y: p.y, h: p.h }, D, S: S1.toArray(), share: w.share, out: true, car: shown.get(id)?.visualId, k, ground: world.surface, rate }); m.M = o.matrixWorld.clone(); Object.assign(m, { from, left: 0, key: w.key }); return m;
    }
    if (!OUT[up < -0.5 ? "roof" : "side"]) return null; // (he stays in until it is put on its wheels)
    const roof = up < -0.5, at = (x, y, z) => { const d = _fw.set(x, y, z).applyQuaternion(o.quaternion), n = Math.hypot(d.x, d.z); return n > 0.3 ? Math.atan2(-d.z / n, d.x / n) : null; }, [L, , H] = hullOf(p), big = L > 6, nose = L / 2 - S1.z, car = shown.get(id)?.visualId, up_ = ((LIES[car] ?? 55) * Math.PI) / 180; if (roof ? NO_WAY_ON_ROOF.has(car) : !big && !up_) return null; // (he stays in: no way but through the metal)
    // By the windscreen, the one opening that lets a body through (rays through every model: door/wayray.mjs of the lane; the side windows of a car on its roof are 0.26 m high): on its side up through the middle of it, on its roof flat under the bonnet until past the nose
    const ways = [roof || big ? { h: at(big ? 0 : -0.1 * Math.sign(S1.x), 0, 1), out: nose + 0.65, sill: roof ? 0.08 : 0.17, edge: big ? nose : 0.9 } : { h: at(0, Math.sin(up_), Math.cos(up_)), out: 1.5, sill: 0.17, edge: 0.95 }].filter((e) => e.h != null);
    for (const e of ways) { const c1 = Math.cos(e.h), s1 = Math.sin(e.h), free = (d) => { const x = hips.x + c1 * d, y = -hips.z + s1 * d; return !world.solidStill(x, y, 0.3) && !round(p).some((b) => boxDist(b.L ? b : groundOf(b), x, y) < 0.3); }; if (![0.3, 0.8].every((d) => free(e.out + d))) continue;
      const g = ((p.health ||= createVehicleHealth(p.kind)).dents ||= { rev: 0, hits: [], lamps: {}, glass: {}, lost: {}, parts: {} }); if (!(g.glass.F >= 2)) { g.glass.F = 2; g.rev++; } // (the pane is out: nobody crawls through glass)
      const m = new Crawl({ p: { x: hips.x, y: -hips.z, h: e.h }, out: e.out, sill: e.sill, edge: e.edge, from, k, ground: world.surface, rate }); return m; }
    return null;
  }
  /** Its driver n gets into the parked p again by its door (people/board.js): the motion, or null: no door opens there. */
  function getsIn(p, n, k = 1, rate = 1) {
    const v = shown.get(p.id)?.obj, w = v && !/^bus/.test(p.kind) && doorWay(p, true), D = w && v.leaves.find((d) => d.key === w.key), o = v?.object, s = v?.seats?.seat; if (!D?.a || !s) return null;
    o.updateMatrixWorld(true); const S1 = o.worldToLocal(s.getWorldPosition(new Vector3())), m = new Board({ p: { x: p.x, y: p.y, h: p.h }, D, S: S1.toArray(), share: w.share, car: shown.get(p.id)?.visualId, from: { x: n.x, y: n.y, yaw: n.yaw }, k, ground: world.surface, rate }); m.M = o.matrixWorld.clone(); m.key = w.key; return m;
  }
  /** The figure in the seat goes. */
  function isOut(id) { const q = inside.get(id); if (q) { q.p.left = true; /* (its whole model until it drives on: they get in again by that door) */ q.c?.dispose(); inside.delete(id); } }
  /** Has what they sit in come to rest? And whose vehicle is gone, or drawn anew, does not keep a figure. */
  function sitters(dt) {
    for (const [id, q] of inside) {
      if (q.who && dynamicMembers.get(q.who)?.c) { isOut(id); continue; } // (in the picture in which they are drawn getting out)
      const s = parked.includes(q.p) && shown.get(id)?.obj; if (!s) { isOut(id); continue; } if (s !== q.v3) { q.v3 = s; if (q.c && s.seats.seat) mount(q.c, s); }
      const o = s.object, now = [...o.position.toArray(), ...o.quaternion.toArray()], d = q.was ? now.reduce((m, v, i) => Math.max(m, Math.abs(v - q.was[i])), 0) : 1; q.was = now; q.still = d < 0.002 && !q.p.loose ? q.still + dt : 0;
    }
  }
  /** The leaf `key` of the parked vehicle id stands open by s of what it opens (share); and until it is shut nobody walks through where it swings: discs [x, y, r]. */
  const ajar = new Map();
  function leaf(id, key, s, share = 1) {
    const p = parked.find((q) => q.id === id), v = shown.get(id)?.obj, d = v?.leaves?.find((q) => q.key === key); v?.setDoorOpen(key, s, true);
    if (!p || !d || !(s > 0)) ajar.delete(id); else ajar.set(id, [0.4, 0.7, 1].map((q) => [...spot(p, ...leafAt(d, share, q)), 0.12]));
  }
  /** The door somebody takes to get into the parked p, or out of the car being driven, how far it opens there and where one stands (drive/doors.js); null: none that opens. */
  function doorWay(p = null, folk = false) { // folk: nor onto a passer-by (the player's own door does not wait for them)
    const at = p || car?.st, doors = (p ? shown.get(p.id)?.obj : car?.v)?.leaves; if (!at || !doors?.length) return null;
    const i = parked.indexOf(p), hit = footHit(false); if (i >= 0) { parked.splice(i, 1); holdParked(); } // (its own body is not in its way)
    const others = [...nearAgents.filter((a) => (a.alpha ?? 1) > 0.5).map((a) => [a, BODY[a.kind] || BODY.scooter, 0.15]), ...parked.filter((a) => !a.pose && hullOf(a)).map((a) => [a, hullOf(a), 0])].filter(([a]) => Math.hypot(a.x - at.x, a.y - at.y) < 25); // (the parked ones too: who gives way to a push is not in world.solid)
    const by = onFolk(folk ? (world.bodies?.(at.x, at.y, 6) || []).filter((b) => b.cls === "person" && /^walker/.test(b.id)) : []);
    const r = doorFor(at, doors, (x, y, q) => hit(x, y, q) || by(x, y, q) || others.some(([a, [l, w], more]) => (a.v ? [0, 0.5, 1, 1.5] : [0]).some((t) => { const c = Math.cos(a.h), s = Math.sin(a.h), dx = x - a.x - c * (a.v || 0) * t, dy = y - a.y - s * (a.v || 0) * t; return Math.abs(dx * c + dy * s) < l / 2 + q && Math.abs(dy * c - dx * s) < w / 2 + more + q; }))); // (nor do they open it before what is about to pass)
    if (i >= 0) { parked.splice(i, 0, p); holdParked(); }
    return r;
  }
  /** Two of the traffic ran into each other (core/traffic.js crashes: they have left it): the blow by their masses, each a loose vehicle from here on as if the player's had struck it, their riders thrown
   *  or getting out. At most LOOSE vehicles lie about at once: beyond that they are simply gone from the traffic (they come in again at its edge). */
  const LOOSE = 6, accidents = [];
  function ranInto({ a, b, fault, cause }) {
    if (parked.filter((p) => p.agent).length > LOOSE - 2 || Math.hypot(a.x - S.px, a.y - S.py) > SIGHT * 1.5) return;
    const of = (q) => { const o = { alpha: 1, ...q }, info = mapTrafficVehicle(o), V = VEH[q.kind]; return { o, info, x: q.x, y: q.y, h: q.h, vx: Math.cos(q.h) * q.v, vy: Math.sin(q.h) * q.v, w: 0, m: massOf(info.kind, V.id), L: q.len || V.lenM, W: q.w || V.wM }; }, A = of(a), B = of(b);
    if (!A.info.heroOk || !B.info.heroOk) return;
    const c = boxContact({ ...A, L: A.L + 0.6, W: A.W + 0.4 }, { ...B, L: B.L + 0.6, W: B.W + 0.4 }); if (!c) return; const v0 = [A, B].map((q) => [q.vx, q.vy]), closing = collide(A, B, c); if (!(closing > 0)) return;
    const [own, its] = shareBlow(lostEnergy(c.mu, closing), { kind: A.info.kind, m: A.m }, { kind: B.info.kind, m: B.m }), ev = [];
    for (const [i, q, blow, n] of [[0, A, own, -1], [1, B, its, 1]]) knock({ other: { a: q.o, info: q.info, x: q.x, y: q.y }, vx: q.vx, vy: q.vy, w: q.w, dv: Math.hypot(q.vx - v0[i][0], q.vy - v0[i][1]), speed: closing, at: { ...c, nx: c.nx * n, ny: c.ny * n }, its: blow, stays: true }, ev);
    for (const e of ev) if (e.type === "knocked") e.crash = { fault: `drv_${fault}`, with: `drv_${String(e.agentId).split("_")[0] === String(a.id) ? b.id : a.id}` };
    accidents.push(...ev); S.stats.crashes = (S.stats.crashes || 0) + 1; S.stats.crash = { cause, x: a.x, y: a.y, t: Date.now() };
  }
  /** The vehicles within r of (x, y) for a blow that comes from no vehicle (physics/blow.js): → [{id (t_…: in the traffic), x, y, h, vx, vy, L, W, H, hit(J, n: unit, p: where it struck, ev, stays: it cannot drive on, what struck it lies on it) → its own speed}]. */
  function struckBy(x, y, r) {
    const near = (q) => Math.hypot(q.x - x, q.y - y) < r + 6, one = (o, kg, B) => ({ id: o.id, x: o.x, y: o.y, h: o.h, vx: o.vx || 0, vy: o.vy || 0, L: B[0], W: B[1], H: B[2], hit(J, n, p, ev, stays = false) {
      const its = Math.sqrt(J / kg), v = Math.min(14, its), c = Math.cos(o.h), s = Math.sin(o.h), f = Math.max(-B[0] / 2, Math.min(B[0] / 2, (p[0] - o.x) * c + (p[1] - o.y) * s)), l = Math.max(-B[1] / 2, Math.min(B[1] / 2, -(p[0] - o.x) * s + (p[1] - o.y) * c)); // (half of the energy each: ½·m·v² = J / 2)
      const at = { px: o.x + f * c - l * s, py: o.y + f * s + l * c, nx: -n[0], ny: -n[1] }, w = ((at.px - o.x) * n[1] - (at.py - o.y) * n[0]) * v * 6 / (B[0] ** 2 + B[1] ** 2);
      knock({ other: o.o, vx: (o.vx || 0) + n[0] * v, vy: (o.vy || 0) + n[1] * v, w, dv: v, speed: v, at, its, stays }, ev); return its;
    } });
    return [
      ...parked.filter((p) => near(p) && !KINDS[p.kind]?.watercraft && BODY[p.kind]).map((p) => one({ id: p.id, x: p.x, y: p.y, h: p.h, vx: p.vx, vy: p.vy, o: { p, x: p.x, y: p.y } }, massOf(p.kind), hullOf(p))),
      ...nearAgents.filter((a) => near(a) && (a.alpha ?? 1) >= 0.5 && onLevel(a)).map((a) => [a, mapTrafficVehicle(a)]).filter(([, info]) => info.heroOk).map(([a, info]) => { const V = VEH[a.kind]; return one({ id: `t_${a.id}`, x: a.x, y: a.y, h: a.h, vx: Math.cos(a.h) * (a.v || 0), vy: Math.sin(a.h) * (a.v || 0), o: { a, info, x: a.x, y: a.y } }, massOf(info.kind, V.id), [a.len || V.lenM, a.w || V.wM, (BODY[info.kind] || BODY.sedan)[2]]); }),
    ];
  }
  /** The blow of a "struck" event on the vehicle it names (pk: parked, or just out of the traffic). */
  function dentOther(pk, e, ev = null) {
    if (!e.at || !BODY[pk.kind] || KINDS[pk.kind]?.watercraft) return;
    const h = (pk.health ||= createVehicleHealth(pk.kind)), { px, py, nx, ny } = e.at, burnt = h.stage;
    if (addHit(h, pk, { px, py, nx: -nx, ny: -ny, v: e.its })) splinter(px, py, 0.6, pk.vx, pk.vy, h);
    applyVehicleDamage(h, wearOf(h, e.its), Date.now());
    if (h.stage > burnt && h.stage >= DMG_STAGE.WHITE_SMOKE) ev?.push({ type: "smoking", entry: pk }); // (nobody sits in it: features/living.js looks after its smoke and fire)
    if (pk.fallTo && !h.dents?.laid) { layDown(h, pk); (h.dents ||= { rev: 0, hits: [], lamps: {}, glass: {}, lost: {} }).laid = true; }
  }
  /** Its wheels met a kerb since `was`: too fast across it a tyre bursts, square on it a two-wheeler's rim bends. */
  function kerbs(was, L, W) {
    const st = car.st, v = Math.hypot(st.vx || 0, st.vy || 0); if (v < 3 || !st.health) return;
    const from = wheelsAt(was, [L, W]), level = (x, y) => world.surface(x, y);
    wheelsAt(st, [L, W]).forEach(([n, x, y], i) => {
      if (Math.hypot(x - from[i][1], y - from[i][2]) > 2) return; // (set down elsewhere)
      const k = kerbBetween(level, from[i][1], from[i][2], x, y); if (!k) return;
      const over = st.vx * k.nx + st.vy * k.ny, how = kerbBlow(st.kind, k.h, over, over > v * 0.8);
      if (over > 2) S.sound?.cue?.("kick");
      if (how && hurtWheel(st.health, n, how)) { S.sound?.cue?.("crash"); world.vfx?.spawnSpray?.(x, level(x, y) + 0.1, -y, 0, 0.8, 0, 0.3); if (how > 1) S.toast?.(t("A tyre burst on the kerb.")); }
    });
  }
  /** A bonnet knocked loose is lifted by the wind from 30 km/h and torn off over 60. */
  function loosened(st) {
    const d = st.health?.dents, v = Math.abs(st.v || 0); if (d?.parts?.bonnet !== 2) return;
    if (st.v > 16.7) { d.parts.bonnet = 3; d.rev++; S.sound?.cue?.("kick"); } else if (st.v > 8.3 && !d.open) { d.open = true; d.rev++; }
  }
  /** What the ridden vehicle's own blows of this step leave on it. */
  function dentOwn(ev, still) {
    const st = car.st, h = st.health;
    if (!h || KINDS[st.kind].watercraft) return;
    for (const e of ev) {
      let hit = null;
      if (e.type === "impact" && e.at) hit = { ...e.at, v: e.own };
      else if (e.type === "bump" && e.with === "building" && (e.wnx || e.wny)) {
        const c = wallContact(st, e.wnx, e.wny), open = (k) => !still(c.px - e.wnx * 0.5 - e.wny * k, c.py - e.wny * 0.5 + e.wnx * k, 0.15);
        hit = { ...c, v: Math.max(e.own ?? e.normalSpeed, Math.min(1.4, (e.tangentialSpeed || 0) * 0.3)), narrow: e.narrow ?? (open(0.9) && open(-0.9)) };
      }
      if (hit && addHit(h, st, hit)) splinter(hit.px, hit.py, 0.6, st.vx, st.vy, h);
    }
    shed(car.v, h, st);
  }
  /** One number for a vehicle's damage wherever it goes (parked, ridden): what broke off belongs to it. */
  let uids = 0; const uidOf = (h) => (h.uid ||= ++uids);
  /** Splinters where glass or a lamp has just gone. */
  function splinter(x, y, z, vx = 0, vy = 0, h) {
    const d = h.dents, n = Object.values(d.glass).filter((q) => q === 2).length * 3 + Object.entries(d.lamps).filter(([k, on]) => on && k !== "horn").length;
    if (n > (d.shed || 0)) debris?.burst(x, world.surface(x, y) + z + (n - (d.shed || 0) > 2 ? 0.4 : 0), -y, vx, -vy, Math.min(60, (n - (d.shed || 0)) * 14), undefined, undefined, undefined, uidOf(h));
    d.shed = Math.max(n, d.shed || 0);
  }
  /** Street things in the way of a body b {x, y, h, L, W} of M kg moving at (vx, vy): over they go. → the share of its speed it keeps. */
  function bowl(b, vx, vy, M, own = null) {
    const v = Math.hypot(vx, vy); let k = 1;
    for (const a of v < PUSH_V ? [] : world.beasts?.(b.x, b.y, b.L / 2 + 1) || []) { // an animal in the way takes its share of the push, the vehicle the rest
      const ux = vx / v, uy = vy / v, d = depth({ ...b, z0: 0, z1: 1.5 }, a), rel = v - (a.vx * ux + a.vy * uy), small = a.L < 1.2, aside = () => small && asides(b, a).some((q) => a.push(...q)); if (!(d > 0)) continue; if (rel < 0.05 || (a.x - b.x) * ux + (a.y - b.y) * uy < 0) { aside(); continue; } // (beside it, not before it: out to the side it is on)
      const s = shoved(vx * k, vy * k, M, a.kg, Math.sign((a.y - b.y) * ux - (a.x - b.x) * uy) || 1, a.vx, a.vy);
      a.hit(s.vx, s.vy, s.vz); { // (its box reaches b.ahead m further than it is: it goes that way first, up to the animal, and the animal gives way by what is left)
        const go = own && b.ahead ? Math.max(0, Math.min(v * b.dt, b.ahead - d - 0.02)) : 0, m = own && b.ahead ? Math.max(0.03, d - b.ahead + go + v * s.k * b.dt + 0.03) : d + 0.03; if (own) { own.x += ux * go; own.y += uy * go; } if (!a.push(ux * m, uy * m) && !aside() && own) { const back = go + Math.max(0, d - (b.ahead || 0)) + 0.02; own.x -= ux * back; own.y -= uy * back; k = 0; } // (no room before it, against a wall, a post, another animal: aside; none there either, a dog between a bicycle and a wall: the vehicle stands at it)
      } k *= s.k;
      if (rel > 1.5) S.sound?.cue?.("kick");
      if (rel > 1.5 && own?.health && a.kg > 10) { // (as a vehicle met: its marks, its rider thrown off, by the same event: drive/vehicle.js)
        const [mine] = shareBlow(lostEnergy((M * a.kg) / (M + a.kg), rel), { kind: own.kind, m: M }, { m: a.kg, k: 4e5 }), at = { px: b.x + ux * b.L / 2, py: b.y + uy * b.L / 2, nx: -ux, ny: -uy }, imp = resolveVehicleImpact({ selfKind: own.kind, selfHealth: own.health, selfSpeed: rel, selfHeading: own.h, otherMass: a.kg, own: mine, otherSpeed: 0, riderSeated: true, now: Date.now(), thrown: riderThrow(vx, vy, vx * (s.k - 1), vy * (s.k - 1)) });
        (own.met ||= []).push({ type: "impact", with: a.id, speed: rel, at, own: mine, m: M, mo: a.kg, ...imp }, ...imp.healthEvents);
      }
    }
    for (const t of debris ? world.loosen?.(b, v) || [] : []) {
      const T = THINGS[t.name], x = t.x, y = -t.z, [mine, its] = shareBlow(lostEnergy((M * T.kg) / (M + T.kg), v), { kind: own?.kind || "sedan", m: M }, { kind: T.bike, m: T.kg, k: 2e5 });
      if (T.bike) { // (a shop's parked motorbike: from now on a vehicle of its own, on its side)
        const h = Math.PI / -2 + t.yaw, p = { id: `row_${Math.round(x * 20)}_${Math.round(y * 20)}`, kind: T.bike, x, y, h, rideable: true, paint: `#${new Color(...t.pa).getHexString()}` };
        const n = Math.hypot(x - b.x, y - b.y) || 1, e = (1.15 * M) / (M + T.kg), nx = (x - b.x) / n, ny = (y - b.y) / n;
        parked.push(setLoose(p, vx * e + nx * 0.6, vy * e + ny * 0.6, 1.5 * Math.sign(Math.sin(h) * vx - Math.cos(h) * vy || 1), Math.max(1.2, v)));
        dentOther(p, { at: { px: x - nx * 0.35, py: y - ny * 0.35, nx: -nx, ny: -ny }, speed: v, its });
      } else throwThing(debris, t, vx, vy);
      k *= M / (M + T.kg);
      if (own?.health && T.kg > 20) { const sp = v || 1; applyVehicleDamage(own.health, wearOf(own.health, mine), Date.now()); if (addHit(own.health, own, { px: x - (vx / sp) * 0.1, py: y - (vy / sp) * 0.1, nx: -vx / sp, ny: -vy / sp, v: mine, narrow: !!T.post })) splinter(x, y, 0.6, vx, vy, own.health); }
      S.sound?.cue?.(T.kg > 20 && v > 5 ? "crash" : "kick");
    }
    return k;
  }
  /** A hat or helmet that came off a head at (x, y, z m up) flying at (vx, vy); whose: who will pick it up ("me": the player), without: it goes back with time; worn: the hat as it was drawn on them, in its own colours. → its piece, false when it is no hat the game has. */
  function dropHat(id, x, y, z, vx, vy, whose = null, col = null, worn = null) {
    const mesh = debris && id && looseProp(id, col);
    if (!mesh) return false; if (worn) mesh.geometry = worn.geometry;
    if (whose) { const k = Math.sin((x + y) * 97) > 0 ? 0.75 : -0.75; [vx, vy] = [vx * 0.6 - vy * k, vy * 0.6 + vx * k]; } // (off to one side: on the line its owner falls along it slid through them)
    mesh.name = "_loose_hat"; mesh.position.set(x, world.surface(x, y) + z, -y); mesh.visible = true;
    return debris.add({ mesh, own: false, kind: /helmet/.test(id) ? "helmet" : "hat", whose, mu: 0.35, v: new Vector3(vx * 0.8, 2.6, -vy * 0.8), w: new Vector3(-vy * 1.5, 2, -vx * 1.5) });
  }
  /** Draw a vehicle's damage; what came off it goes on its way beside it. body: {vx, vy, x, y}. */
  function shed(v, h, body) {
    for (const q of v.setDamage?.(h) || []) {
      const mesh = q.object, { x, z } = mesh.position, out = Math.sign(x || 1);
      if (!debris) { if (q.own) mesh.geometry.dispose(); continue; }
      const hold = q.own && v.catalogId ? acquireCatalogVehicle(v.catalogId, v.light) : null; // (its picture stays while the piece lies there)
      mesh.name = `_loose_${q.part}`; const mount = [mesh.position.toArray(), mesh.quaternion.toArray()]; v.object.localToWorld(mesh.position); mesh.quaternion.premultiply(v.object.quaternion);
      const s = Math.sin(v.object.rotation.y), c = Math.cos(v.object.rotation.y), side = q.part === "mirror" ? 1.6 * out : 0.4 * out, on = q.part === "mirror" ? 0 : Math.sign(z) * 0.8; // (model +x, +z in the scene: (c, −s), (s, c))
      debris.add({ mesh, own: q.own, of: uidOf(h), mount, release: () => hold?.release(), kind: q.part, v: new Vector3((body.vx || 0) * 0.7 + c * side + s * on, 1.4, -(body.vy || 0) * 0.7 - s * side + c * on), w: new Vector3(4 * out * c, 2 * out, 3 * s + 1) });
    }
  }
  /** The strollers of the life groups the ridden vehicle runs into (the walkers': social/bubble.js). */
  function strikePeople(ev, dt, st) {
    const [L, W] = hullOf(st) || BODY.sedan, f = st.v * dt, box = { x: st.x + (Math.cos(st.h) * f) / 2, y: st.y + (Math.sin(st.h) * f) / 2, h: st.h, L: L + Math.abs(f), W }; // (as far as it gets in a frame: they are met at its front, not in it)
    for (const q of life.strike((x, y, still) => Math.abs(x - st.x) < 9 && Math.abs(y - st.y) < 9 && boxDist(box, x, y) < (still ? 0.15 : 0.25))) {
      const d = Math.hypot(q.x - st.x, q.y - st.y) || 1, t = pedThrow(st.vx, st.vy, massOf(st.kind), (q.x - st.x) / d, (q.y - st.y) / d);
      ev.push({ type: "knocked", id: `life_${++struckN}`, agentId: `life_${struckN}`, kind: null, isBike: true, person: true, h: q.yaw - Math.PI / 2, speed: Math.abs(st.v), hat: null, ...q, ...t });
      hitPerson();
    }
  }
  /** The ridden vehicle gives a person it hits their share of its momentum. */
  function hitPerson() {
    const st = car?.st;
    if (!st) return;
    const M = massOf(st.kind) + (KINDS[st.kind].bike ? RIDER_KG : 0), k = 1 - PED_KG / (M + PED_KG);
    st.vx *= k; st.vy *= k; st.v *= k; st._syncV = st.v;
  }
  let struckN = 0;
  const WADE = 0.4; // m of water a vehicle still drives through (owner's decision, 2026-12-28)
  let ground = (x, y) => world.surface(x, y); // (world.js surface: on the carriageway, the kerb or the sidewalk as drawn)
  /** One driving step (input from vehicle.keyInput / touchInput) → events. */
  function drive(dt, input, opts = {}) {
    if (!car) return [];
    if (opts.ground) ground = opts.ground;
    const isBoat = !!KINDS[car.st.kind].watercraft;
    const off = graph && S.stream?.detail && (Math.abs(car.st.x) > C.half_m || Math.abs(car.st.y) > C.half_m); // C14: off the square, the street tiles' roads too
    const own = world.occupant?.(car.st.x, car.st.y, KINDS[car.st.kind].r * 0.6); // (never into a thing; out of one it is in)
    const st0 = car.st, [bodyL, bodyW] = hullOf(st0) || BODY.sedan, E = Math.max(0, (bodyL - bodyW) / 2), c = Math.cos(st0.h) * E, s = Math.sin(st0.h) * E, W2 = bodyW / 2;
    const big = (b) => b.cls !== "parked" && (b.cls !== "animal" || b.L > 1.2), still = (x, y, r) => world.solidStill(x, y, r, own, 0, isBoat) || !!world.moverAt?.(x, y, r, st0.x, st0.y, 0, big);
    // no part of its box reaches deeper into a thing or a wall than it does already (a corner too: round its middle and ends alone it stood 0.35 m in a post)
    const in_ = { v: st0.v || 0, vx: st0.vx || 0, vy: st0.vy || 0 }, x0 = st0.x, y0 = st0.y, h0 = st0.h, box = (x, y, h) => ({ x, y, h, L: bodyL, W: bodyW }), things = isBoat ? [] : world.things(x0, y0, bodyL / 2 + 2.5 + Math.abs(st0.v || 0) * dt).map(([x, y, r]) => ({ x, y, r })); if (!isBoat && Math.abs(st0.v || 0) < PUSH_V) for (const f of life?.figures?.() || []) if (f.still && Math.hypot(f.x - x0, f.y - y0) < bodyL / 2 + 2) things.push({ x: f.x, y: f.y, r: f.r }); // (creeping, it stops at who sits or stands there; faster, it hits them)
    if (!isBoat) for (const p of parked) { const B = hullOf(p); if (B && KINDS[p.kind]?.watercraft && !p.pose && Math.hypot(p.x - x0, p.y - y0) < (bodyL + B[0]) / 2 + 2) things.push({ x: p.x, y: p.y, h: p.h, L: B[0], W: B[1] }); } // (a boat drawn up on the bank)
    const built = world.block.built || world.wall; // (the water is no wall: it falls in, WADE below)
    const in0 = things.map((d) => Math.max(0.02, depth(box(x0, y0, h0), d)) + 1e-6), round = (x, y, h) => bodyDiscs(x, y, h, bodyW, bodyL, true), wall = ([x, y, r]) => (!built(x, y, r) ? 0 : !built(x, y, r / 2) ? 1 : !built(x, y, 0.03) ? 2 : 3), wall0 = isBoat ? [] : round(x0, y0, h0).map(wall);
    const lvl = world.surface?.(x0, y0), bigs = isBoat ? [] : (world.bodies?.(x0, y0, bodyL / 2 + 14) || []).filter((b) => b.cls !== "person" && b.cls !== "vehicle" && big(b)), in1 = bigs.map((b) => Math.max(0.02, depth({ ...box(x0, y0, h0), z0: 0, z1: 1.5, lvl }, b)) + 1e-6); // (animals as big as a man, trains, hulls: box against box, corners too)
    const deep = (x, y, h) => !isBoat && (bigs.some((b, i) => depth({ ...box(x, y, h), z0: 0, z1: 1.5, lvl }, b) > in1[i]) || things.some((d, i) => depth(box(x, y, h), d) > in0[i]) || round(x, y, h).some((d, i) => wall(d) > wall0[i]));
    car.deep = deep; // (the same test for what the shove below and the physics do to it: physics/street.js)
    const big_ = (x, y, r, fx = st0.x, fy = st0.y) => !!world.moverAt?.(x, y, r, fx, fy, 0, big);
    const slow = Math.abs(st0.v || 0) < PUSH_V, folk = (x, y, r, fx, fy) => slow && !isBoat && !!world.bodyAt?.(x, y, r, fx, fy); // (creeping, it stops at people; faster, it hits them: strikePeople, social/bubble.js)
    const ends = (x, y) => E > 0.2 && (big_(x + c, y + s, W2, st0.x + c, st0.y + s) || big_(x - c, y - s, W2, st0.x - c, st0.y - s) || folk(x + c, y + s, W2, st0.x + c, st0.y + s) || folk(x - c, y - s, W2, st0.x - c, st0.y - s));
    const near = (q, r) => Math.abs(q.x - st0.x) < r && Math.abs(q.y - st0.y) < r;
    const others = isBoat
      ? parked.filter((p) => KINDS[p.kind]?.watercraft).slice(0, 60).map((p) => ({ id: p.id, kind: p.kind, x: p.x, y: p.y, r: KINDS[p.kind]?.r || 1, mass: VEHICLE_SPECS[p.kind]?.mass || 350, v: 0 }))
      : [
          ...parked.filter((p) => !KINDS[p.kind]?.watercraft && !p.pose && near(p, 25)).map((p) => ({ id: p.id, kind: p.kind, x: p.x, y: p.y, h: p.h, L: hullOf(p)?.[0], W: hullOf(p)?.[1], mass: massOf(p.kind), vx: p.vx || 0, vy: p.vy || 0, w: p.w || 0, movable: true, down: !!p.fall, p })),
          ...nearAgents.filter((a) => near(a, 25) && (a.alpha ?? 1) >= 0.5 && onLevel(a)).map((a) => {
            const V = VEH[a.kind], info = mapTrafficVehicle(a);
            return { id: `t_${a.id}`, kind: info.kind, x: a.x, y: a.y, h: a.h, L: a.len || V.lenM, W: a.w || V.wM, mass: massOf(info.kind, V.id), v: a.v || 0, movable: info.heroOk, minHit: V.cls === "bike" ? 0.8 : 2.5, a, info };
          }),
        ];
    const water = opts.water ?? (isBoat ? ((x, y) => (world.space?.wet?.(x, y) ?? (world.water?.(x, y) != null))) : null);
    if (car.living && !isBoat && Math.abs(car.st.v) > 1) { // (before the step: what gives way is no wall)
      const q = car.st, [bl, bw] = hullOf(q), ahead = Math.abs(q.v) * dt + 0.25, c = Math.cos(q.h), s = Math.sin(q.h), f = Math.sign(q.v) * ahead / 2;
      const k = bowl({ x: q.x + c * f, y: q.y + s * f, h: q.h, L: bl + ahead, W: Math.max(bw, KINDS[q.kind].r * 1.2) + 0.1, ahead, dt }, q.vx || c * q.v, q.vy || s * q.v, massOf(q.kind) + (KINDS[q.kind].bike ? RIDER_KG : 0), q);
      if (k < 1) { q.v *= k; q.vx *= k; q.vy *= k; q._syncV = q.v; }
    }
    if (!isBoat) for (const b of world.beasts?.(x0, y0, bodyL / 2 + 1.5) || []) if (b.L <= 1.2) { bigs.push(b); in1.push(Math.max(0.02, depth({ ...box(x0, y0, h0), z0: 0, z1: 1.5 }, b)) + 1e-6); } // (a small animal that could not be sent out of the way, thrown down between the wheels and a wall, say)
    const ev = stepLivingVehicle(car.st, input, dt, {
      graph: isBoat || opts.free ? null : off ? { near: (x, y, d) => graph.near(x, y, d) || S.stream.detail.nearRoad(x, y, d) } : graph,
      water, mu: S.phys?.mu,
      hit: opts.hit ?? ((x, y, r) => (isBoat ? still(x, y, Math.min(r, W2)) : deep(x, y, car.st.h) || big_(x, y, Math.min(r, W2))) || folk(x, y, W2, st0.x, st0.y) || ends(x, y)),
      others, give: (st, e) => S.phys?.give?.(st, e),
      now: opts.now || Date.now(),
    });
    if (car.st.met) { ev.push(...car.st.met); car.st.met = null; }
    if (deep(car.st.x, car.st.y, car.st.h)) { // (its turn, or a blow of another vehicle, brought it in: a hand's breadth aside, else as it stood)
      const q = car.st, u = -Math.sin(q.h), v = Math.cos(q.h), side = [0.05, -0.05, 0.12, -0.12, 0.25, -0.25].find((k) => !deep(q.x + u * k, q.y + v * k, q.h));
      if (side) { q.x += u * side; q.y += v * side; } else if (!deep(q.x, q.y, h0)) { q.h = h0; q.yawRate = 0; } else { q.x = x0; q.y = y0; q.h = h0; q.v = q.vx = q.vy = q.yawRate = 0; q._syncV = 0; }
    }
    for (const o of others) if (o.p && (o.x !== o.p.x || o.y !== o.p.y)) { o.p.x = o.x; o.p.y = o.y; } // (a parked one leant on, without a blow, gives way too)
    for (const e of ev.filter((q) => q.type === "struck")) knock(e, ev);
    if (car.living) { dentOwn(ev, still); if (!isBoat) kerbs({ kind: st0.kind, x: x0, y: y0, h: h0 }, bodyL, bodyW); loosened(car.st); }
    if (Math.abs(car.st.v) > 1.5 && BODY[car.st.kind]) debris?.kick({ x: car.st.x, y: car.st.y, h: car.st.h, L: hullOf(car.st)[0], W: hullOf(car.st)[1], v: car.st.v });
    { const q = car.st, to = world.shove?.({ x: q.x, y: q.y, h: q.h, L: bodyL, W: bodyW, z0: 0, z1: 1.5 }, (x, y) => (isBoat ? !world.solidStill(x, y, W2, own, 0, true) : !deep(x, y, q.h)), big); if (to && !deep(q.x + to[0], q.y + to[1], q.h)) { q.x += to[0]; q.y += to[1]; const n = Math.hypot(...to) || 1, k = (q.vx * to[0] + q.vy * to[1]) / n; if (k < 0) { q.vx -= (k * to[0]) / n; q.vy -= (k * to[1]) / n; q.v = q.vx * Math.cos(q.h) + q.vy * Math.sin(q.h); q._syncV = q.v; } } }
    if (!isBoat) { const P = others.filter((o) => o.p); clearOf(car.st, P, bodyL, bodyW); for (const o of P) if (o.x !== o.p.x || o.y !== o.p.y) { o.p.x = o.x; o.p.y = o.y; } } // (the shove off a wall pressed it into one it had just pushed aside: a cyclo, 7 cm, in Đà Nẵng)
    if (!isBoat && Math.abs(car.st.v) >= PUSH_V && life?.strike) strikePeople(ev, dt, car.st); else if (!isBoat && Math.abs(in_.v) >= PUSH_V && life?.strike) strikePeople(ev, dt, { ...car.st, ...in_ }); // (stopped in this very step by a table or a wall beside them: it met them at the speed it came with)
    if (!isBoat) { // (shallow water slows it; past WADE its middle is off the bank or the quay: into the river, features/living.js intoWater)
      const q = car.st, wl = world.water?.(q.x, q.y) ?? null, deep_ = wl == null ? 0 : wl - world.surface(q.x, q.y); // (null too on a deck or a pier over the water)
      if (!(deep_ > 0)) car.dry = { x: q.x, y: q.y, h: q.h };
      else if (deep_ > WADE) ev.push({ type: "river", x: x0, y: y0, dry: car.dry || { x: x0, y: y0, h: h0 } });
      else { const k = Math.exp(-6 * deep_ * dt); q.v *= k; q.vx *= k; q.vy *= k; q._syncV = q.v; }
      car.fall = stepDown(car.fall, q.x, q.y, world.surface(q.x, q.y), dt);
    }
    place(); if (car.tail) { const m = car.tail, left = m.rolls(dt, car.v.object, car.st.v, modelSteer(car.st)); if (m.roll.up) car.v.setKickstand?.(false, false); if (!left && (m.after = (m.after || 0) + dt) > 0.25) car.tail = null; } // (after: the ride's own pose comes in, the last one goes along: pose.js poseMount)
    const st = car.st, tNow = performance.now() / 1000;
    const isBrake = !!(st.braking || (input && (input.brake > 0.1 || input.handbrake)));
    const turnSig = st.turnSignal ?? (Math.abs(st.steer) > 0.12 ? -Math.sign(st.steer) : 0); // (+ left)
    car.v.setLights?.({ headlights: NIGHT.uDrive.value > 0.05, brake: isBrake, turn: turnSig, t: tNow, isPlayer: true, run: true, reverse: st.v < -0.2 });
    if (!isBoat) world.signLamps?.(st.x + Math.cos(st.h) * E, st.y + Math.sin(st.h) * E, world.surface(st.x, st.y) + 0.8, st.h, NIGHT.uLamps.value); // (the signs' sheeting sends the light back to its driver)
    if (!isBoat && world.vfx) {
      const spd = Math.abs(st.v || 0), isTwo = !!KINDS[st.kind]?.bike;
      const gx = st.x, gy = st.y, gz = world.surface(gx, gy);
      const ch = Math.cos(st.h), sh = Math.sin(st.h);
      if (RAINU.uWet.value > 0.15 && spd > 4.5 && tNow - (car._lastSpray || 0) >= 0.045) {
        car._lastSpray = tNow;
        const rx = gx - ch * 0.65, ry = gy - sh * 0.65;
        world.vfx.spawnSpray(rx, gz + 0.18, -ry, -ch * spd * 0.25, 0.6 + spd * 0.05, sh * spd * 0.25, isTwo ? 0.32 : 0.48);
      }
      if ((input?.handbrake || (isBrake && spd > 5.5)) && tNow - (car._lastSkid || 0) >= 0.055) {
        car._lastSkid = tNow;
        const yaw = st.h + Math.PI / 2;
        if (isTwo || st.kind === "xichlo") {
          world.vfx.spawnSkid(gx - ch * 0.5, gz, -(gy - sh * 0.5), yaw, 0.85);
        } else {
          const hw = 0.72;
          world.vfx.spawnSkid(gx - ch * 0.85 - sh * hw, gz, -(gy - sh * 0.85 + ch * hw), yaw, 1);
          world.vfx.spawnSkid(gx - ch * 0.85 + sh * hw, gz, -(gy - sh * 0.85 - ch * hw), yaw, 1);
        }
      }
    }
    const pedPh = car.st.dyn && VEHICLE_SPECS[car.st.kind]?.propulsion === "pedal" ? (car.st.dyn.coasting ? null : car.st.dyn.pedalPhase) : undefined;
    car.v.update(dt, car.st.v, modelSteer(car.st), pedPh);
    if ((car.st.kind === "xuong" || car.st.kind === "boat_motor") && Math.abs(car.st.v) > 0.6) {
      car._boatRip = (car._boatRip || 0) + dt;
      if (car._boatRip >= 0.38) {
        car._boatRip = 0;
        world.splash?.(car.st.x, car.st.y, Math.min(1.1, 0.4 + Math.abs(car.st.v) * 0.08));
      }
    }
    return ev;
  }
  function setQuality(q) {
    setCharQuality(q); for (const p of parked) delete p.dims;
    if (!crowd?.o) return;
    crowd.o.near = q === "clean" ? 12 : 36;
    crowd.o.nearR = q === "clean" ? 30 : 48;
    crowd.o.farR = q === "clean" ? 105 : FAR;
    crowd.o.frames = q === "clean" ? 4 : 8;
    crowd.o.lod2R = q === "clean" ? 42 : 70;
    crowd.o.impostors = q !== "clean";
    if (q === "clean" && crowd.imp) { crowd.imp.dispose(); crowd.imp = null; }
    world?.cutCrowd?.(crowd.o.farR);
    crowd.setShadows?.(q !== "clean");
  }
  return {
    init, onWorld, drop, prefetchVehicles, figure, frame, nearVehicle, nearAnyVehicle, mapTrafficVehicle, getOn,
    hasSiren, toggleSiren,
    costume, tryOn, /** Whom he carries for a job, while they sit there: {char, paints, hat} */ fare: () => jobPassenger?.who || null, eject, ridden, rideAgain, rideOn, staysBehind, blocked, inStand, dragFrom, dragBy, dragged, handsOn, handled, beside, /** How tall somebody of the living is drawn. */ tall: (n) => dynamicMembers.get(n.id)?.c?.object.scale.y || charSpec(resolveChar(n.char || "man"))?.scale || 1, bodySolid, struckBy, hitPerson, letsOut, getsIn, isOut, inside, outOf: OUT, /** Its door as far open as their hand has it. */ leaf, ajar: () => [...ajar].flatMap(([id, L]) => (parked.some((p) => p.id === id) ? L : [])), callBike, myBike, getOff, remount, repaintCar, drive, offGround, /** … and how fast it comes down, m/s */ falls: () => car?.fall?.v || 0, /** Drawn where it stands, without a step (mode.js: held). */ set: () => { if (car) place(); }, setQuality,
    upsertDynamicNpc, removeDynamicNpc, catalogStats, posts: () => sim?.posts?.() || [],
    setNpcOverrides(m) { npcOverrides = m; },
    setExtraObstacles(fn) { extraObstaclesFn = fn; },
    get car() { return car; }, /** What came of the crashes of the traffic among itself since the last call: drive events ("knocked" with crash {fault, with}, "smoking"). */ accidents: () => accidents.splice(0), /** One such crash, as core/traffic.js crashes tells it (the checks make one). */ ranInto, get parked() { return parked; }, asLies, /** Who sets off again and is not in the lane yet: id → {x, y, h, turns} (people/mount.js joins). */ enters, /** The traffic's vehicles that may be called (core/simclient.js call); one the player has taken is lost to it. */ service: { call: (c) => sim?.call(c), home: (id, to) => sim?.home(id, to), calls: () => (sim?.calls() || []).map((c) => (hiddenAgents.has(c.a) ? { ...c, at: "lost" } : c)) }, drawn: (p) => shown.get(p.id)?.obj.object || null, get nearAgents() { return nearAgents; }, onLevel, get heroes() { return heroTraffic; }, /** Draws one of them with the damage it has now. */ redress: (e) => shed(e.vehObj, e.health, {}),
    get members() { return members; }, dynamicFigure: (id) => dynamicMembers.get(id) || null, get sim() { return sim; }, get graph() { return graph; }, get crowd() { return crowd; },
    /** What the vehicles are drawn with: [{id, vid, hex, x, y, near: a body of its own, else the simple shape}] (check 303). */
    bodies: () => [...parked.flatMap((p) => { const s = shown.get(p.id), q = s ? null : p.still; return s || q ? [{ id: p.id, vid: s ? s.visualId : q.model, hex: s ? s.obj.hex : q.hex, x: p.x, y: p.y, near: !!s }] : []; }), ...nearAgents.map((a) => { const e = heroTraffic.get(a.id), l = world.stage.lookOf(a); return { id: `ai_${a.id}`, vid: e ? e.visualId : l.model, hex: e ? e.vehObj.hex : l.hex, x: a.x, y: a.y, near: !!e }; })],
    dropHat, loads, holdParked, uidOf, get life() { return life; }, get debris() { return debris; }, stats: () => ({ agents: sim?.agents.length || 0, parked: parked.length, members: members.size, skinned: crowd?.live || 0 }),
  };
}

export { createVehicle };
