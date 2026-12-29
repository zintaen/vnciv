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
import { loadChars, loadChar, character, vehicle, bodyHex, vehicleIds, mount, dismount, Crowd, hasClip, loadPart, rig, charQuality, setCharQuality, peopleFile, hasChar, charSpec, hasProp, looseProp, isCharsLoaded, prunePaintedCache, paintedCount, catalogManifest, catalogSpec, catalogStats, isCatalogVehicleReady, loadCatalogManifest, loadCatalogVehicle, prefetchCatalogVehicles, registerPoolPruner, trimCatalogLru } from "./chars.js";
import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshLambertMaterial, Vector3 } from "../../vendor/three/three.module.js";
import { acquireCatalogVehicle } from "./vehicles_catalog.js";
import { vnHour, now as clockNow } from "../../core/clock.js";
import { lightAt } from "../../core/graph.js";
import { laneWalls } from "./drive/lanewalls.js";
import { told } from "../../core/police.js";
import { pedSignals, bodyDiscs, standsKey as rootedKey } from "./world/place.js";
import * as heads from "./world/heads.js";
import { loadRoads, decodeRoads, DRIVEN } from "../../core/roads.js";
import { graphFor } from "../../core/simworker.js";
import { lawRows, settleSigns, soundRows } from "../../core/law.js";
import { signDoc } from "../../core/signs.js";
import { DT as SIM_DT } from "../../core/sim.js";
import { createSharedSim } from "../../core/simclient.js";
import { addHit, hurtWheel, layDown, wallContact } from "./drive/dents.js";
import { loadHurt } from "./cities.js";
import { askAgain } from "../../app/refetch.js";
import { t } from "../../i18n.js";
import { kerbBetween, kerbBlow, lostEnergy, setHurt, shareBlow, spent, wheelsAt, wreckStays } from "./drive/blow.js";
import { createVehicleHealth, applyVehicleDamage, wearOf, resolveVehicleImpact, DMG_STAGE } from "./drive/damage.js";
import { createDebris } from "./world/debris.js";
import { THINGS, throwThing } from "./world/knock.js";
import { createVehicle, stepVehicle, stepLivingVehicle, attachLivingState, planParked, nearestParked, enter as enterParked, exit as exitParked, KINDS, toYaw, modelSteer } from "./drive/vehicle.js";
import { angDiff, hashStr as hash } from "../../core/util.js";
import { depth, slideRoom } from "../../core/rules/solid.js";
import { VEH, agentPaint, agentLivery } from "../street/mix.js";
import { VEHICLE_SPECS, resolveVehicleModel } from "./drive/specs.js";
import { asides, shoved } from "./world/beast.js";
import { Mount, joins, places as placesOn } from "./people/mount.js";
import { leave, sitBehind } from "./people/pillion.js";
import { maskFor, pupilOf, RIDERS, riderFor, twoUp, wearFor, withChild } from "./drive/riders.js";
import { BODY, TRAFFIC_KG, RIDER_KG, PED_KG, PUSH_V, TWO_WHEELS, boxDist, boxContact, setLoose, stepLoose, riderThrow, pedThrow } from "./drive/crash.js";
import { clearPlateTextureCache, makePlateSpec, stateAbbrFromCityId } from "./world/plates.js";
import { clearBadgeCache } from "./world/veh_badges.js";
import { makePersona } from "./npc/persona.js";
import { decodeLook, frameOf, LOOK, setDown } from "./logic.js";
import { apart, lieUp, pull } from "./drive/crash.js";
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
export const WALK = 1.4, RUN = 5, SPRINT = 7;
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

/** Balanced 8-model fast core warmed gently after frame 1 across common VN street classes (leaves >= 4 LRU headroom). */
const VN_CATALOG_CORE = [
  "honda_vision",
  "honda_wave_alpha",
  "car_toyota_vios",
  "car_vinfast_vf8",
  "car_vinfast_vfe34",
  "car_mazda_3",
  "bike_thong_nhat_new",
  "bus_vinfast_eb10",
];

/** Curated Vietnam Flagship + Wave-2 catalog roster grouped by legacy gameplay class/variant (validated against manifest.json). */
/** The ambulance's model, and the plain van that stands in for it (the add-on bar and signs: chars.js) until it is in the store. */
const AMBULANCE_MODELS = ["car_ford_transit_ambulance", "car_ford_transit"];
/** Those with a siren and beacons of their own (doHorn toggles them). */
const SIRENS = new Set(Object.keys(SERVICES).filter((k) => SERVICES[k].lamps));
const VN_CATALOG_ROSTER = {
  scooter: ["honda_vision", "honda_sh", "moto_vinfast_klara_s", "moto_vespa_sprint", "honda_lead", "honda_airblade", "yamaha_nvx"],
  escooter: ["moto_vinfast_klara_s", "honda_vision"],
  underbone: ["honda_wave_alpha", "yamaha_sirius", "yamaha_exciter", "moto_cub_81"],
  bicycle: ["bike_thong_nhat_new", "bike_thong_nhat_ld", "bike_peugeot_ca_vang"],
  sedan: ["car_toyota_vios", "car_mazda_3", "car_hyundai_i10", "car_vinfast_vf3", "car_honda_city", "car_toyota_camry", "car_hyundai_accent", "car_kia_morning", "car_vinfast_vf5"],
  hatch: ["car_hyundai_i10", "car_vinfast_vf3", "car_kia_morning", "car_vinfast_vf5"],
  taxi: ["car_vinfast_vfe34", "car_toyota_vios", "car_hyundai_i10"],
  suv: ["car_vinfast_vf8", "car_toyota_fortuner", "car_mitsu_xpander", "car_ford_ranger", "car_vinfast_vfe34"],
  mpv: ["car_mitsu_xpander", "car_vinfast_vfe34", "car_toyota_fortuner"],
  pickup: ["car_ford_ranger", "car_toyota_fortuner"],
  bus: ["bus_vinfast_eb10", "bus_thaco_city"],
  truck: ["truck_hino_300", "truck_hino_500"],
  xichlo: ["trike_xichlo"],
  bagac: ["trike_ba_gac", "trike_xe_lam_lambretta"],
  procuracy: ["car_toyota_fortuner"], army: ["car_uaz_hunter"], rescue: ["car_ford_ranger"], fire: ["truck_hino_fire"], funeral: ["bus_isuzu_samco"],
};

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
  let ready = null, P = null, N = null, crowd = null, sim = null, graph = null, tubes = null, parked = [], docked = [], parkedAt = null, wasAt = null, parkN = 0, mine = null, members = new Map(), dynamicMembers = new Map();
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

  function rosterCandidates({ kind = "scooter", variant = null, livery = null } = {}, man = catalogManifest()) {
    const vehicles = man?.vehicles;
    if (!vehicles) return [];
    const livKey = typeof livery === "string" ? livery : livery?.key || "";
    const v = String(variant || "").toLowerCase();
    let list = null;
    let maxSlots = 1;
    if (v === "taxi") {
      list = livKey === "ev_cyan" ? ["car_vinfast_vfe34"] : VN_CATALOG_ROSTER.taxi;
    } else if (v === "police") {
      list = kind === "suv" ? ["car_toyota_fortuner", "car_vinfast_vf8"] : ["car_toyota_vios"]; // (white; the Mazda is red)
    } else if (v === "police_moto") {
      list = ["honda_wave_alpha", "honda_vision"];
    } else if (v === "ambulance") {
      list = AMBULANCE_MODELS.filter((id) => vehicles[id]).slice(0, 1);
    } else if (v && VN_CATALOG_ROSTER[v]) {
      list = VN_CATALOG_ROSTER[v];
      maxSlots = v === "escooter" ? 1 : 2;
    } else {
      list = VN_CATALOG_ROSTER[kind] || null;
      maxSlots = (kind === "scooter" || kind === "underbone" || kind === "sedan" || kind === "suv") ? 2 : 1;
    }
    if (!list) return [];
    const valid = list.filter((id) => !!vehicles[id]);
    if (valid.length <= maxSlots) return valid;
    const cityShift = Math.abs(hash(String(C?.id || "hn"))) % valid.length;
    const picked = [];
    for (let i = 0; i < maxSlots; i++) picked.push(valid[(cityShift + i) % valid.length]);
    return picked;
  }

  /** The rigged base model a kind is drawn with while its catalog model loads. */
  const baseModel = (kind) => (vehicleIds().includes(kind) ? kind : kind === "ambulance" ? "suv" : KINDS[kind]?.bike ? "bicycle" : "sedan");
  function pickCatalogId({ kind = "scooter", variant = null, livery = null, seed = 0 } = {}) {
    const man = catalogManifest();
    if (!man?.vehicles || isCleanMode()) return null;
    const cands = rosterCandidates({ kind, variant, livery }, man);
    if (!cands.length) return null;
    const idx = Math.abs(typeof seed === "number" ? (seed | 0) : hash(String(seed || 0))) % cands.length;
    return cands[idx];
  }

  function queueCatalogModel(id) {
    if (!id || isCleanMode() || isCatalogVehicleReady(id) || catalogPending.has(id) || catalogPending.size >= 4) return;
    if (!catalogManifest()?.vehicles?.[id]) return;
    const my = gen;
    catalogPending.add(id);
    loadCatalogVehicle(id).finally(() => {
      if (my === gen || catalogPending.has(id)) catalogPending.delete(id);
    });
  }

  function resolveVisualFor(kind, { variant = null, livery = null, seed = 0, existingCatalogId = null } = {}) {
    const cid = existingCatalogId || pickCatalogId({ kind, variant, livery, seed });
    if (cid && isCatalogVehicleReady(cid)) return { visualId: cid, catalogId: cid };
    if (cid) queueCatalogModel(cid);
    const other = !existingCatalogId && cid && rosterCandidates({ kind, variant, livery }).find(isCatalogVehicleReady); // (another of its kind that is in: it is that one for good, not the plain one first)
    return other ? { visualId: other, catalogId: other } : { visualId: kind, catalogId: cid };
  }

  async function prefetchVehicles({ yieldFn = null, isStopped = null, limit = 3 } = {}) {
    if (!world || isCleanMode() || isStopped?.()) return 0;
    const man = await loadCatalogManifest();
    if (!man?.vehicles || isStopped?.()) return 0;
    const cityPool = new Set(VN_CATALOG_CORE.slice(0, 3));
    for (const key of ["scooter", "underbone", "sedan", "suv", "bicycle", "bus", "xichlo", "bagac", "escooter", "taxi"]) {
      for (const id of rosterCandidates({ kind: key, variant: key === "taxi" || key === "escooter" ? key : null }, man)) {
        cityPool.add(id);
      }
    }
    const ordered = [...cityPool].filter((id) => !!man.vehicles[id]);
    return prefetchCatalogVehicles(ordered, { yieldFn, limit, isStopped: () => !world || isCleanMode() || !!isStopped?.() });
  }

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
    ready ??= Promise.all([loadChars(), fetch(new URL("data/game/npc.json", document.baseURI)).then((r) => (r.ok ? r.json() : null)).catch(() => null)])
      .then(([lib, n]) => { N = n; if (!lib) ready = null; return !!lib; }); // (a failed load is tried again on the next call)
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
  const enters = new Map(); // agent id → {x, y, h}: who got on again, on the way into the lane (people/mount.js joins)
  const aside = new Map();
  function sidestep(dt) {
    for (const [id, q] of aside) if (!q.seen) aside.delete(id); else q.seen = false;
    /** The other vehicles round a, as drawn (who comes later in the list is not moved yet), each with the ground it covers in the next half second. */
    const beside = (a, i, R) => { const out = []; nearAgents.forEach((b, j) => { if (j === i || Math.abs(b.x - a.x) > R || Math.abs(b.y - a.y) > R || (b.alpha ?? 1) < 0.5) return; const K = VEH[b.kind], o = j > i ? aside.get(b.id)?.o || 0 : 0, c = Math.cos(b.h), s = Math.sin(b.h), D = (b.v || 0) * 0.5; out.push({ x: b.x - s * o + (c * D) / 2, y: b.y + c * o + (s * D) / 2, h: b.h, L: (b.len || K.lenM) + D, W: (b.w || K.wM) + 0.1 }); });
      for (const p of car ? [...parked, car.st] : parked) { const B = BODY[p.kind]; if (B && !p.pose && Math.abs(p.x - a.x) < R && Math.abs(p.y - a.y) < R) out.push({ x: p.x, y: p.y, h: p.h, L: B[0], W: B[1] }); } return out; };
    const herd = (world.beasts?.(S.px, S.py, 100) || []).filter((b) => b.L > 1.2 && (b.z0 || 0) < 0.3); // (a buffalo that stands beside the lane, no part of it on the carriageway: the sim is not told of it, and a scooter went 0.3 m into its rump)
    for (const [i, a] of nearAgents.entries()) {
      if (Math.abs(a.x - S.px) > 90 || Math.abs(a.y - S.py) > 90) continue; const V = VEH[a.kind], L = (a.len || V.lenM) / 2, w = (a.w || V.wM) / 2, c = Math.cos(a.h), s = Math.sin(a.h), far = 3 + (a.v || 0) * 0.8; let to = 0; // (far: seen early enough to be beside it in time)
      const D = [...(world.space?.occ?.near(a.x, a.y, L + 2 + far, rootedKey) || []), ...world.posts(a.x, a.y, L + 2 + far, true)]; for (const p of parked) if (!p.loose && BODY[p.kind] && Math.abs(p.x - a.x) < L + 3 + far && Math.abs(p.y - a.y) < L + 3 + far) D.push(...bodyDiscs(p.x, p.y, p.h, BODY[p.kind][1], BODY[p.kind][0])); for (const b of herd) if (Math.abs(b.x - a.x) < L + 3 + far && Math.abs(b.y - a.y) < L + 3 + far) D.push(...bodyDiscs(b.x, b.y, b.h, b.W, b.L, true));
      for (const [x, y, r] of D) { const f = (x - a.x) * c + (y - a.y) * s, l = -(x - a.x) * s + (y - a.y) * c, need = w + r + 0.1 - Math.abs(l); if (f < -L - r || f > L + r + far || need <= 0) continue; const k = -Math.sign(l || 1) * need; if (Math.abs(k) > Math.abs(to)) to = k; }
      const inWall = (o) => bodyDiscs(a.x - s * o, a.y + c * o, a.h, w * 2, L * 2, true).some(([x, y, r]) => world.block.built(x, y, r)); let q = aside.get(a.id);
      if (!q) { if (!to) continue; aside.set(a.id, (q = { o: 0 })); } q.seen = !!to || Math.abs(q.o) > 0.01; to = Math.max(-1.2, Math.min(1.2, to)); if (to && inWall(to) && !inWall(0)) to = 0; if (to) to = slideRoom({ x: a.x, y: a.y, h: a.h, L: L * 2, W: w * 2 }, to, beside(a, i, L + 14)); /* (nor into the one beside it: a car that stood slid 0.24 m into a scooter; and back again in time for one that comes past) */ const o = q.o + Math.max(-1.5 * dt, Math.min(1.5 * dt, to - q.o)), him = (o) => (car || S.air || (S.feetZ || 0) > 1.5 ? 0 : depth({ x: S.px, y: S.py, r: 0.25 }, { x: a.x - s * o, y: a.y + c * o, h: a.h, L: L * 2, W: w * 2 })); if (!(him(o) > Math.max(0.02, him(q.o)))) q.o = o; /* (not into who stands beside it: it slid 0.08 to 0.35 m into the player) */ a.x -= s * q.o; a.y += c * q.o;
    }
  }
  /** Both have moved since the player's vehicle met them (drive/vehicle.js): what came into it this frame is set back to its skin
   *  (4 cm in, so that the next step still finds the blow; 5 are too many: rules/solid.js). */
  /** The traffic's a is on the player's own street, not on the bridge over it or under it. */
  const onLevel = (a) => world?.stage?.here?.(a.x, a.y, a.way ?? null) ?? true;
  function apartFromCar() {
    if (!car && !S.livingData?.playerRagdoll) for (const o of parked) { const B = o.loose && !o.pose && BODY[o.kind]; if (!B || Math.abs(o.x - S.px) > 5 || Math.abs(o.y - S.py) > 5 || (S.feetZ || 0) > 1) continue; const d = depth({ x: S.px, y: S.py, r: 0.25 }, { x: o.x, y: o.y, h: o.h, L: B[0], W: B[1] }); if (d > 0.05) { const u = o.x - S.px, v = o.y - S.py, n = Math.hypot(u, v) || 1, x = o.x + (u / n) * d, y = o.y + (v / n) * d, me = { x, y, h: o.h, L: B[0], W: B[1] }; if (parked.some((p) => p !== o && BODY[p.kind] && !p.pose && Math.abs(p.x - x) < 9 && Math.abs(p.y - y) < 9 && boxContact(me, { x: p.x, y: p.y, h: p.h, L: BODY[p.kind][0], W: BODY[p.kind][1] })?.depth > 0.05)) continue; o.x = x; o.y = y; } } // (never into another one; a thrown body pushes nothing away as a walker does)
    if (!car && !S.air) for (const a of nearAgents) { // (on foot: the one that hits the player stops at the skin; social/bubble.js strikes)
      if (Math.abs(a.x - S.px) > 12 || Math.abs(a.y - S.py) > 12 || (a.alpha ?? 1) < 0.5 || !onLevel(a)) continue; const V = VEH[a.kind], d = depth({ x: S.px, y: S.py, r: 0.25 }, { x: a.x, y: a.y, h: a.h, L: a.len || V.lenM, W: a.w || V.wM });
      if (d > 0.04) { const c = Math.cos(a.h), s = Math.sin(a.h), f = (S.px - a.x) * c + (S.py - a.y) * s, k = Math.min(Math.abs(f), Math.max(0, (a.len || V.lenM) / 2 + 0.2 - Math.abs(f))) * -Math.sign(f || 1); a.x += c * k; a.y += s * k; }
    }
    const st = car?.st, B = st && BODY[st.kind]; if (!B || KINDS[st.kind].watercraft) return; if (ride.x !== st.x || ride.y !== st.y || ride.h !== st.h) { place(); S.px = st.x; S.py = st.y; } /* (the physics moved it since) */ const me = { x: st.x, y: st.y, h: st.h, L: B[0], W: B[1] };
    for (const [L, own] of [[nearAgents, 0], [parked, 1]]) for (const o of L) {
      if (Math.abs(o.x - st.x) > 14 || Math.abs(o.y - st.y) > 14 || (own ? o.body || o.pose || !BODY[o.kind] || KINDS[o.kind]?.watercraft : (o.alpha ?? 1) < 0.5 || !onLevel(o))) continue;
      const [l, w] = own ? BODY[o.kind] : [o.len || VEH[o.kind].lenM, o.w || VEH[o.kind].wM], c = boxContact(me, { x: o.x, y: o.y, h: o.h, L: l, W: w }); if (c?.depth > 0.04) { o.x -= c.nx * (c.depth - 0.04); o.y -= c.ny * (c.depth - 0.04); }
    }
  }
  async function onWorld(w, scene) {
    drop();
    const my = ++gen; // (after drop(): it bumps gen too)
    world = w; C = scene;
    // (each parked vehicle as its box; loose: a body for the physics near the player, that a push moves: no wall to them)
    w.stage?.bodies?.push((put) => { for (const p of parked) { const B = BODY[p.kind]; if (B && !p.pose && !p.loose && !KINDS[p.kind]?.watercraft) put({ cls: "parked", id: p.id, x: p.x, y: p.y, h: p.h, L: B[0], W: KINDS[p.kind]?.bike ? Math.min(0.5, B[1]) : B[1], z0: 0, z1: p.fall ? 0.5 : B[2], loose: !!p.body, mine: !!(p.asRidden || p.mine || p.agent && p.fall) /* (it was not there when the things round it went out: one the player left, or one that lies and waits for its rider; what goes home passes over it or waits: physics/street.js) */ }); } });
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
      tubes = new Set(graph.edges.filter((e) => e.flags & 16).map((e) => e.osm)); // (core/roads.js F.tunnel: lamps on by day too)
      if (S.livingData?.world) S.livingData.world.roadGraph = graph;
      S.stats.graphMs = Math.round(performance.now() - t0);
      w.setSignals?.(pedSignals(graph, (g, n, e, t) => told(sim?.posts?.(), n, e) ?? lightAt(g, n, e, t))); // (zebra crossers walk on the pedestrian phase: the same graph the sim drives, worker or not)
      w.setLightGraph?.(graph, heads); // (the traffic lights drawn on the same graph: systems/signals.js)
      // the world core's shared sim (core/sim.js): the scene's whole traffic, the same as the 2D map shows at this time;
      // drawn here within DRAW_R of the player (the old illustrative background vehicles beyond)
      sim = createSharedSim({ scene: C.id, tourist: C.id === "hn", doc: core?.doc, roads: C.roads || [], half: C.half_m, graph, frame: C.map && frameOf(C) }); // (a Web Worker when it can: core/simclient.js)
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
    heroTraffic.clear(); looks.clear();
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
    layBays([]); sim?.close(); sim = null; graph = null; walls = []; wallsAt = null; parked = []; docked = []; parkedAt = wasAt = null; mine = null; hiddenAgents.clear(); enters.clear(); marked.clear(); extraObstaclesFn = null; ambulance = null;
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
  const _crowdAnchor = { x: 0, z: 0 };
  function frame(dt, clock, eye) {
    if (!world || !crowd) return;
    const c0 = performance.now();
    if (sim) {
      // (the ridden body grown by how far it moves in one of the sim's fixed steps: the sim sees it only at its steps, and a
      // bicycle backing off a bump drove into a motorbike's path between two of them)
      const baseObst = car ? { x: car.st.x, y: car.st.y, v: car.st.v, r: Math.max(KINDS[car.st.kind].r, BODY_L / 2) + Math.abs(car.st.v) * SIM_DT } : { x: S.px, y: S.py, v: 0, r: 0.6 };
      { const { x, y } = baseObst, z = world.surface(x, y), deck = z - world.surfaceOn(x, y, "low") > 2 || (world.surfaceOn(x, y) - z > 2 ? false : undefined); if (deck !== undefined) baseObst.deck = deck; } // (who drives under the bridge does not brake for him on it, nor the other way round)
      carStill = car && Math.abs(car.st.v) < 0.1 ? carStill + dt : 0; // (the player's vehicle standing in the road over 4 s: gone round like one left there)
      const own = carStill > 4 && baseObst.deck === undefined /* ponytail: a vehicle left on a bridge is waited for, not gone round: pass.js knows no levels */ && BODY[car.st.kind] ? bodyDiscs(car.st.x, car.st.y, car.st.h, BODY[car.st.kind][1], BODY[car.st.kind][0], true).map(([x, y, r]) => ({ x, y, v: 0, r, pass: true })) : [baseObst];
      const extraObst = extraObstaclesFn ? extraObstaclesFn() : [];
      const obst = [...own, ...(world.crossers?.() || []), ...(Array.isArray(extraObst) ? extraObst : []), ...strays(), ...(world.onRoad?.() || []), ...inLanes()];
      { const wet = world.stage?.rainLevel > 0.05; for (const o of obst) o.wet = wet; } // (the drivers near the player brake as a wet road lets them)
      const hour = vnHour(S.hourMs?.() ?? clockNow());
      sim.advance(Date.now() / 1000, 6, obst, { x: S.px, y: S.py, hour, r: DRAW_R * 1.5 /* (drawn in a square round the player: its corners) */ }); // (a joining view catches up in slices of a few ms)
      nearAgents.length = 0;
      const nowMs = Date.now();
      for (const [aid, exp] of hiddenAgents) { // (one that left the sim comes back when its vehicle here is gone: never two of it)
        if (nowMs < exp || car?.id === `ai_${aid}`) continue;
        const i = parked.findIndex((p) => p.id === `ai_${aid}`);
        if (i >= 0) { if (Math.hypot(parked[i].x - S.px, parked[i].y - S.py) < 60) continue; parked.splice(i, 1); holdParked(); } // (towed away once the player is far off)
        hiddenAgents.delete(aid);
      }
      for (const a of sim.agents) if (Math.abs(a.x - S.px) < DRAW_R && Math.abs(a.y - S.py) < DRAW_R) nearAgents.push(a);
      S.stream?.detail?.agents(S.px, S.py, Date.now() / 1000, 4, obst, nearAgents, DRAW_R, hour); // C14: the street tiles' own sims off the square
      for (const p of parked) if (p.agent && nowMs - p.agent.at > 20000 && !(nowMs - p.agent.asked < 1000) && fit(p) && (!inView(at3(p)) || Math.hypot(p.x - S.px, p.y - S.py) > 120)) call(p, nowMs); // (whoever it was is not back yet: nobody sees them get on)
      for (const p of parked.filter((p) => p.agent?.asked)) { const a = nearAgents.find((a) => a.id === p.agent.id && Math.hypot(a.x - p.x, a.y - p.y) < 13); if (!a) continue; // (it drives on, from where it stands)
        parked.splice(parked.indexOf(p), 1); hiddenAgents.delete(a.id); if (sim.worker !== false) enters.set(a.id, { x: p.x, y: p.y, h: p.h }); if (p.health) marked.set(a.id, p.health); /* (as damaged as it is: whole again when it comes by the next time) */ holdParked();
        const L = S.livingData?.world?.npcs; for (const n of L?.values() || []) if (n.rides === p.id) { L.delete(n.id); removeDynamicNpc(n.id); } // (its riders are the vehicle's own from this picture on)
      }
      if (hiddenAgents.size) for (let i = nearAgents.length - 1; i >= 0; i--) if (hiddenAgents.has(nearAgents[i].id)) nearAgents.splice(i, 1); // (the tiles' too)
      if (enters.size) { for (const id of enters.keys()) if (!nearAgents.some((a) => a.id === id)) enters.delete(id); for (const a of nearAgents) { const q = enters.get(a.id); if (q && !joins(q, a, dt) && (q.t = (q.t || 0) + dt) > 1) enters.delete(a.id); } }
      if (sim.worker !== false) sidestep(dt);
      stepLooseVehicles(dt);
      mineSpent(nowMs);
      apartFromCar();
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
        const fresh = planParked(graph, hash(C.id) + Math.round(S.px / 300) * 31 + Math.round(S.py / 300), { near: { x: S.px, y: S.py }, radius: parkR, cap: (parkClean ? 48 : 120) - kept.length, ok: (x, y) => far({ x, y }) > NEAR && !kept.some((p) => Math.hypot(p.x - x, p.y - y) < 6) && !world.block.hit(x, y, 1.2) && !world.fences?.(x, y, 1.1).length, space: world.space, size: (k) => life?.trueSize?.(`vehicle.${KINDS[k].bike ? "motorbike" : "car"}.${k}`) });
        for (const p of fresh) p.id = `p${parkN++}`; // (never the id of one that stays)
        const two = fresh.filter((p) => KINDS[p.kind]?.bike);
        for (const kind of ["xichlo", "bagac"]) { if (kept.some((q) => q.kind === kind)) continue;
          const [L, W] = BODY[kind], out = (W - 0.7) / 2, at = (p) => ({ x: p.x + Math.sin(p.h) * out, y: p.y - Math.cos(p.h) * out }); // (wider than the scooter the place was measured for: as far from the kerb as that one, not over it, where the scooters filter past)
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
    world.stage?.settle?.(ws.map((w) => [w.i, members.get(w.i)]), (m) => !!m.pose || !!m.c?.doll || !!(m.living?.id && S.livingData?.world?.ragdolls.get(m.living.id))); // (apart as drawn too: nobody in another, a vehicle or a post)
    crowd.update(dt, eye, _crowdAnchor);
    S.costLive = (S.costLive || 0) * 0.95 + (performance.now() - c0) * 0.05;
  }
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
      const vk = `${e.visualId || e.kind}|${e.variant || ""}|${e.paint || ""}`;
      if (putPool(heroVehPool, vk, e.vehObj, maxPool)) pruned = true;
    }
    return pruned;
  }
  /** Who rides on two or three wheels, for the crowd to give the nearest their whole figure (chars.js SEATS); in a car nobody sees it through the panes. */
  const rides = (e, c, o) => { const clip = c.name; if (!crowd?.riders || !/^(ride|pillion)/.test(clip || "")) return; const h = (e.rides ??= { phase: Math.random() }); h.c = c; h.char = c.id; h.clip = clip; h.paints = c.pa; h.mask = e.mask || null; h.x = o.x; h.y = o.y + 1; h.z = o.z; crowd.riders.push(h); };
  /** The body a vehicle of the traffic is drawn with, near and far: chosen when it is first within sight, and kept for as long as a change would be seen. hex: the colour it then shows, for the simple shape it has from afar (systems/traffic.js). */
  const looks = new Map(); let lookN = 0; // agent id → {visualId, catalogId, hex}
  function lookOf(a, info) {
    const l = looks.get(a.id), now = keeps(l, a.x, a.y, resolveVisualFor(info.kind, { variant: info.variant, livery: info.livery, seed: a.id }));
    if (l && l.visualId === now.visualId) return l;
    const q = { ...now, hex: bodyHex(now.visualId, info) }; looks.set(a.id, q); return q;
  }
  function lookAll() {
    if (looks.size > 600) { const near = new Set(nearAgents.map((a) => a.id)); for (const id of looks.keys()) if (!near.has(id)) looks.delete(id); }
    lookN++; for (const a of nearAgents) { if (Math.hypot(a.x - S.px, a.y - S.py) > SPECK) { looks.delete(a.id); continue; } const l = looks.get(a.id); if (!l || (l.visualId !== l.catalogId && (lookN + a.id) % 20 === 0)) lookOf(a, mapTrafficVehicle(a)); }
    if (world.stage) world.stage.bodyHex ||= (a) => looks.get(a.id)?.hex;
  }
  function syncHeroTraffic(dt) {
    if (!world || !vehicleIds().length) return;
    const isClean = world.lodTier === "clean" || charQuality() === "clean";
    const rEnter = isClean ? 22 : 34, rExit = isClean ? 26 : 38, cap = isClean ? 4 : 14, maxPool = isClean ? 4 : 10;
    const at = new Set((sim?.calls() || []).filter((c) => c.at === "there").map((c) => c.a)), lit = (a) => !!a.svc && (!!a.urgent || at.has(a.id)), bare = new Set([...(S.livingData?.world?.pursuit?.units.values() || [])].filter((u) => u.dismounted).map((u) => u.agent)); // (called ones that stand with their lamps on; those whose rider has got off)
    const cands = [];
    for (const a of nearAgents) {
      if (hiddenAgents.has(a.id) || (a.alpha ?? 1) <= 0.02 || !Number.isFinite(a.x) || !Number.isFinite(a.y)) continue;
      const d = Math.hypot(a.x - S.px, a.y - S.py);
      const keep = lit(a) ? d <= 250 : enters.has(a.id) || heroTraffic.get(a.id)?.again ? d <= 60 : heroTraffic.has(a.id) ? d <= rExit : d <= rEnter; // (one with its lamps on is known from afar; who was seen to fall and got on again stays the same person as far as people are drawn: 30 m off a man with a child behind him became a woman alone)
      if (!keep) continue;
      const info = mapTrafficVehicle(a);
      if (!info.heroOk && ["truck", "fire", "funeral"].includes(info.variant) && info.catalogId) queueCatalogModel(info.catalogId);
      if (!info.heroOk || !vehicleIds().includes(baseModel(info.kind))) continue;
      cands.push({ a, d: enters.has(a.id) || heroTraffic.get(a.id)?.again ? d - 100 : lit(a) ? 0 : d, info }); // (who just got on again stays the very person seen: before all others)
    }
    lookAll();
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
    let swapsThisFrame = 0;
    for (const c of cands) {
      const { a } = c; if (RIDDEN.has(VEH[a.kind || 0]?.id) && !a.svc && !who.has(a.id)) { const near = new Set([...heroTraffic.keys()].flatMap((k) => [who.get(k), behind.get(k)])); who.set(a.id, riderFor(a.id, VEH[a.kind || 0].id === "delivery", near)); if (twoUp(a.id)) behind.set(a.id, riderFor(a.id + 5e5, false, near.add(who.get(a.id)))); c.info = mapTrafficVehicle(a); }
      const { info } = c;
      let e = heroTraffic.get(a.id);
      const resolvedVis = lookOf(a, info);
      const wantVisualId = resolvedVis.visualId;
      const needUpgrade = !!e && e.visualId !== wantVisualId && swapsThisFrame < 2;
      if (!e || e.kind !== info.kind || e.variant !== info.variant || e.paint !== info.paint || needUpgrade) {
        if (e) {
          if (e.visualId !== wantVisualId) swapsThisFrame++;
          if (releaseHeroEntry(e, maxPool)) pruned = true;
          heroTraffic.delete(a.id);
        }
        const vk = `${wantVisualId}|${info.variant || ""}|${info.paint || ""}`;
        const vehIdObj = resolveVehIdentity({
          id: `ai_${a.id}`, kind: info.kind, variant: info.variant, paint: info.paint,
          livery: info.livery, seed: a.id, existingPlateSpec: info.plateSpec, catalogId: resolvedVis.catalogId,
        });
        const pooledVeh = heroVehPool.get(vk)?.pop() || null;
        const vehObj = pooledVeh || vehicle(wantVisualId, {
          fallbackKind: baseModel(info.kind), beacon: !!a.svc,
          paint: info.paint, variant: info.variant, livery: vehIdObj.livery, plateSpec: vehIdObj.plateSpec, modelSpec: vehIdObj.modelSpec,
        });
        if (!vehObj) continue;
        vehObj.setKickstand?.(false, true);
        if (pooledVeh) {
          vehObj.setLivery?.(info.variant, vehIdObj.livery, info.paint, vehIdObj.modelSpec);
          vehObj.setPlate?.(vehIdObj.plateSpec);
        }
        let rider = null;
        if (info.riderChar) {
          const rk = `${info.riderChar}|${info.riderHat || ""}`, legs = info.riderLegs || "#2f3a4f";
          rider = heroRiderPool.get(rk)?.pop() || character(info.riderChar, { lod: 1, paints: [info.riderShirt, legs], hat: info.riderHat });
          if (rider) {
            rider.hatCol = info.riderHatCol || null; rider.paints(info.riderShirt, legs);
            mount(rider, vehObj);
          }
        }
        const back = [];
        if (rider && vehObj.seats.seat2) for (const p of info.back || []) {
          const c = heroRiderPool.get(`${p.char}|${p.hat || ""}`)?.pop() || character(p.char, { lod: 1, paints: p.paints, hat: p.hat });
          if (c) { c.hatCol = p.hatCol; c.paints(...p.paints); mount(c, vehObj, "seat2"); c.object.position.z = p.dz; back.push({ c, key: `${p.char}|${p.hat || ""}`, mask: p.mask, dz: p.dz }); }
        }
        back.forEach((p, i) => sitBehind(p.c, vehObj, back[i + 1]?.c || rider, { id: a.id * 4 + i, dz: p.dz })); // (the last of them sits right behind the rider)
        vehObj.object.rotation.order = "YXZ";
        vehObj.object.scale.setScalar(1);
        world.scene.add(vehObj.object);
        e = {
          id: a.id, kind: info.kind, visualId: vehObj.catalogId || info.kind, catalogId: resolvedVis.catalogId, variant: info.variant, paint: info.paint,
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
      const decel = (spd - e.prevV) / safeDt;
      e.prevV = spd;
      const isTwo = e.kind === "scooter" || e.kind === "underbone" || e.kind === "bicycle";
      const tgtLean = isTwo ? Math.max(-0.5, Math.min(0.5, Math.atan((-spd * (dh / safeDt)) / 9.81))) : 0; // (+ leans right: into the turn)
      e.lean = (e.lean || 0) + (tgtLean - (e.lean || 0)) * Math.min(1, dt * 5);
      const stopped = isTwo && Math.abs(spd) < 0.45;
      e.idleLean += ((stopped ? -0.105 : 0) - e.idleLean) * Math.min(1, dt * 8);
      e.vehObj.object.rotation.set(-gp.pitch, a.h + Math.PI / 2, e.idleLean + e.lean + gp.roll);
      if (a.svc) e.vehObj.setBeacon?.(lit(a), Date.now() / 1000);
      e.vehObj.setLights?.({ headlights: NIGHT.uDrive.value > 0.05 || !!tubes?.has(a.way), brake: decel < -1.8 || (spd < 0.25 && dh === 0), turn: Math.abs(e.steer) > 0.14 ? Math.sign(e.steer) : 0, hazard: at.has(a.id), t: Date.now() / 1000 });
      const pedalingBike = e.kind === "bicycle" && !stopped && spd > 0.4;
      if (pedalingBike) e.pedalPhase = ((e.pedalPhase || 0) + (spd / 0.62) * dt) % (Math.PI * 2);
      e.vehObj.update(dt, spd, e.steer, e.kind === "bicycle" ? (pedalingBike ? e.pedalPhase : null) : undefined);
      const far = Math.hypot(a.x - S.px, a.y - S.py) > 16; // (a maker's badge of 8 cm and a plate's rim of 6 mm are under five points there: three draws a vehicle)
      if (e.far !== far) { e.far = far; e.vehObj.object.traverse((o) => { if (o.name === "_veh_badges" || o.name.endsWith("_rim")) o.visible = !far; }); }
      if (e.rider) e.rider.object.visible = !bare.has(a.id);
      if (e.bare !== bare.has(a.id)) { e.bare = bare.has(a.id); e.vehObj.setKickstand?.(e.bare); }
      if (e.rider && !e.bare) {
        e.rider.layer ??= npcLayer(e.rider, rig());
        Object.assign(e.rider.layer.st, { pose: "seat", dt, living: { footDown: stopped, pedalPhase: pedalingBike ? e.pedalPhase : null, vehKind: e.kind, vehSteer: e.steer, vehSpeed: spd } });
        if (e.sat) { e.sat = false; e.rider.layer.st.dt = 0.05; for (let i = 0; i < 20; i++) e.rider.update(0.05); e.rider.layer.st.dt = dt; for (const p of e.back) { if (p.c.layer) p.c.layer.st.dt = 0.05; for (let i = 0; i < 20; i++) p.c.update(0.05); } } // (whoever got on again sits there already, a foot on the ground)
        e.rider.update(dt); rides(e, e.rider, e.vehObj.object.position);
      }
      for (const p of [...e.back].reverse()) { Object.assign(p.c.layer.st, { dt, bank: e.lean + e.idleLean, brake: decel / 4 }); p.c.update(dt); rides(p, p.c, e.vehObj.object.position); } // (from the front: each holds on to the one before as he sits now)
      liveTrafficIds.add(a.id);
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
      const ch = character(p.char || "woman", { lod: 1, paints: p.paints, hat: KINDS[car.st.kind]?.bike ? "hat_helmet" : p.hat });
      if (!ch) return;
      mount(ch, car.v, "seat2");
      jobPassenger = { key, charObj: ch, mountedCar: car.v };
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
    const obj = vehicle(reqVid, { fallbackKind: car.st.kind, paint: color, exactPaint: true, variant: car.variant, livery: idObj.livery, plateSpec: idObj.plateSpec, modelSpec: idObj.modelSpec });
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
        priority: true,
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
  /** Whether a change of the vehicle at (x, y) would be seen: in the picture, or so near that a part of it may be, and not a speck far off. What is seen keeps its model and colour (a parked white scooter turned into a turquoise one). */
  const _eye = new Vector3(), SPECK = 110;
  const watched = (x, y) => { _eye.set(x, world.surface(x, y) + 0.6, -y); const d = _eye.distanceTo(world.camera.position); if (d < 8) return true; if (d > SPECK) return false; _eye.project(world.camera); return _eye.z < 1 && Math.abs(_eye.x) < 1.3 && Math.abs(_eye.y) < 1.3; };
  /** … → {visualId, catalogId} of the body s it is drawn with, or as it would be drawn now (which is queued meanwhile). */
  const keeps = (s, x, y, now) => (s && s.visualId !== now.visualId && (isCatalogVehicleReady(s.visualId) || vehicleIds().includes(s.visualId)) && watched(x, y) ? { visualId: s.visualId, catalogId: isCatalogVehicleReady(s.visualId) ? s.visualId : null } : now);
  function drawParked() {
    const isClean = world.lodTier === "clean" || charQuality() === "clean";
    const cap = isClean ? 6 : 14, maxPool = isClean ? 4 : 10, near = parked.map((p) => [Math.hypot(p.x - S.px, p.y - S.py), p]).filter((a) => a[0] < 90).sort((a, b) => a[0] - b[0]).slice(0, cap);
    const keep = new Set(near.map((a) => a[1].id));
    let pruned = false;
    for (const [id, s] of shown) {
      if (!keep.has(id)) {
        s.obj.object.removeFromParent();
        const pk = `${s.visualId || s.kind}|${s.variant || ""}|${s.paint || ""}`;
        if (putPool(pools, pk, s.obj, maxPool)) pruned = true;
        shown.delete(id);
      }
    }
    let swapsThisFrame = 0;
    for (const [, p] of near) {
      const ph = hash(String(p.id));
      const variant = p.variant || null;
      const paint = p.paint || (p.kind === "bus" ? "#2f7f8f" : variant === "taxi" ? "#00a89c" : PARKED_PAINTS[ph % PARKED_PAINTS.length]);
      p.paint ||= paint;
      let s = shown.get(p.id);
      const resolvedVis = keeps(s, p.x, p.y, resolveVisualFor(p.kind, { variant, livery: p.livery, seed: ph, existingCatalogId: p.visualId && p.visualId !== p.kind ? p.visualId : null }));
      const wantVisualId = p.asRidden || resolvedVis.visualId; // (the very model that was ridden, though a finer one is in by now: it does not change before one's eyes)
      if (!p.plateSpec || !p.modelLabel || (resolvedVis.catalogId && isCatalogVehicleReady(resolvedVis.catalogId) && p.modelSpec?.catalogId !== resolvedVis.catalogId)) {
        const idObj = resolveVehIdentity({
          id: p.id, kind: p.kind, variant, paint, livery: p.livery, seed: ph, existingPlateSpec: p.plateSpec, catalogId: resolvedVis.catalogId,
        });
        Object.assign(p, idObj);
      }
      const needUpgrade = !!s && s.visualId !== wantVisualId && swapsThisFrame < 2;
      if (s && (s.paint !== paint || s.kind !== p.kind || s.variant !== variant || needUpgrade)) {
        if (s.visualId !== wantVisualId) swapsThisFrame++;
        s.obj.object.removeFromParent();
        const oldPk = `${s.visualId || s.kind}|${s.variant || ""}|${s.paint || ""}`;
        if (putPool(pools, oldPk, s.obj, maxPool)) pruned = true;
        shown.delete(p.id);
        s = null;
      }
      if (!s) {
        const pk = `${wantVisualId}|${variant || ""}|${paint}`;
        const pooled = pools.get(pk)?.pop() || null;
        const obj = pooled || vehicle(wantVisualId, { fallbackKind: KINDS[p.kind]?.watercraft ? p.kind : baseModel(p.kind), paint, variant, livery: p.livery, plateSpec: p.plateSpec, modelSpec: p.modelSpec });
        if (!obj) continue;
        if (pooled) {
          obj.setLivery?.(variant, p.livery, paint, p.modelSpec);
          obj.setPlate?.(p.plateSpec);
        }
        obj.object.rotation.order = "YXZ";
        const actualVid = obj.catalogId || p.kind;
        s = { obj, kind: p.kind, visualId: actualVid, paint, variant }; shown.set(p.id, s); world.scene.add(obj.object);
      }
      p.visualId = s.visualId;
      shed(s.obj, p.health, p);
      if (p.hazard) s.obj.setLights?.({ hazard: true, t: performance.now() / 1000 }); // (struck in the traffic: it stands with its lights blinking)
      const gp = vehGround(p.x, p.y, p.h, p.kind, world.surface, s.visualId);
      if (p.up) gp.y += p.up; // (time runs back and somebody stands under it: physics/returns.js)
      const m = p.hand, fall = m ? -m.bike.a * m.side : p.fall; if (m) { s.obj.setKickstand?.(m.bike.stand); s.obj.update(m.dt, 0, m.bike.steer * m.side); s.held = true; } else if (s.held) { s.obj.update(0, 0, 0); s.held = false; } // (in somebody's hands: people/mount.js)
      if (fall) gp.y += lieUp(p.kind, fall); // (lying on its side, not in the ground)
      const kickLean = m ? fall : p.fall ? (s.obj.setKickstand?.(false, true), p.fall) : (p.kind === "scooter" || p.kind === "underbone" || p.kind === "bicycle")
        ? (s.obj.setKickstand?.(true, true) ?? 0)
        : 0;
      s.obj.object.rotation.order = "YXZ";
      s.obj.object.scale.setScalar(1);
      if (p.pose) { s.obj.object.position.copy(p.pose.position); s.obj.object.quaternion.copy(p.pose.quaternion); continue; } // (a body that was pushed: physics/street.js)
      s.obj.object.position.set(p.x, gp.y, -p.y); s.obj.object.rotation.set(-gp.pitch, p.h + Math.PI / 2, kickLean + gp.roll);
    }
    if (pruned || paintedCount() > (isClean ? 96 : 220)) prunePaintedCache();
  }

  // --- vehicles ---------------------------------------------------------------------------------------------------------
  const rideables = () => parked.filter((p) => (p.rideable || p === mine) && (!p.pose || upright(p) || TWO_WHEELS.has(p.kind))); // (pose: pushed over, it stands again in a moment; one that was only nudged is ridden from where it is)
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
    const W = wearFor(agId, liv?.helmet), bikeRider = resolveChar(who.get(agId) || riderFor(agId, id === "delivery")), wear = { riderChar: bikeRider, riderShirt: liv?.shirt || defShirt, riderLegs: bikeRider === "pyjama_f" ? defShirt : bikeRider === "aodai" ? "#f3f1ec" : W.legs, riderHat: resolveProp(W.hat, "hat_helmet"), riderHatCol: W.hatCol, mask: maskFor(agId), heroOk: true, back: twoUp(agId) && /^(scooter|underbone|sport)$/.test(id) ? passengers(agId) : [] }; // (drive/riders.js)
    const meta = (kind, variant, paint = defPaint, livery = liv?.key || null) => {
      const catalogId = pickCatalogId({ kind, variant, livery, seed: agId });
      const visualId = catalogId && isCatalogVehicleReady(catalogId) ? catalogId : kind;
      const modelSpec = resolveVehicleModel({ kind, variant, paint, livery, seed: agId, id: `ai_${agId}` });
      return { kind, variant, paint, livery: modelSpec.livery, modelLabel: modelSpec.hudLabel, modelSpec, catalogId, visualId };
    };
    const SV = SERVICE_BODY[agent?.svc]; // (the services' vehicles, core/priority.js: the bodies and crews of the called ones)
    if (SV) { const c = SV.crew ? { char: resolveChar(SV.crew), paints: [defShirt] } : pursuitCrewFor(SV); const m = meta(SV.kind, SV.variant, SV.paint, null); return { ...m, riderChar: c?.char || carDriver, riderShirt: c?.paints[0] || defShirt, riderHat: c?.hat || null, heroOk: !SV.own || m.visualId === m.catalogId /* (no stand-in for a body of its own) */ }; }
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
      const m = meta("suv", "truck", defPaint, null);
      return { ...m, riderChar: carDriver, riderShirt: defShirt, riderHat: null, heroOk: !!(m.catalogId && isCatalogVehicleReady(m.catalogId)) };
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
    if (p.pose) { const q = p.pose.quaternion; p.x = p.pose.position.x; p.y = -p.pose.position.z; p.h = Math.atan2(2 * (q.x * q.x + q.y * q.y) - 1, 2 * (q.x * q.z + q.w * q.y)); }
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
    const resolvedVis = isBoat ? { visualId: null, catalogId: null } : resolveVisualFor(p.kind, {
      variant, livery: p.livery, seed: hash(String(p.id || "")), existingCatalogId: s?.obj?.catalogId || p.visualId || null,
    });
    const idObj = resolveVehIdentity({
      id: p.id, kind: p.kind, variant, paint, livery: p.livery,
      seed: hash(String(p.id || "")), existingPlateSpec: p.plateSpec, catalogId: s?.obj?.catalogId || resolvedVis.catalogId,
    });
    const hasModel = (k) => vehicleIds().includes(k);
    const visualKind = isBoat && !hasModel(p.kind) ? null : baseModel(p.kind);
    const reqVid = s?.obj ? (s.obj.catalogId || visualKind) : (resolvedVis.catalogId && isCatalogVehicleReady(resolvedVis.catalogId) ? resolvedVis.catalogId : visualKind);
    const obj = s?.obj || (reqVid ? vehicle(reqVid, { fallbackKind: visualKind, paint, variant, livery: idObj.livery, plateSpec: idObj.plateSpec, modelSpec: idObj.modelSpec }) : null);
    if (!obj) {
      parked.push(p);
      if (di >= 0) docked.push(p);
      if (wasMine) mine = p;
      return false;
    }
    obj.setKickstand?.(false, false);
    shed(obj, st.health, st);
    if (s && !obj.plate && idObj.plateSpec) obj.setPlate?.(idObj.plateSpec);
    if (s && !obj.badge && idObj.modelSpec) obj.setBadges?.({ modelSpec: idObj.modelSpec, variant, livery: idObj.livery });
    if (s) shown.delete(p.id);
    if (!s) world.scene.add(obj.object);
    holdParked();
    obj.object.rotation.order = "YXZ";
    obj.object.scale.setScalar(1);
    mount(c, obj, "seat", opts.mountFade ?? 0.2); me.userData.seated = true;
    car = { st, v: obj, visualId: obj.catalogId || visualKind, riderObj: me, mine: p.mine, rideable: !!p.rideable, docked: di >= 0, living: !!opts.living, id: p.id || `p_${Date.now()}`, paint, variant };
    stampCarMeta(car, st, idObj, variant);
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
      id: car.mine ? "mine" : car.id, kind: st.kind, visualId: car.visualId || st.kind, asRidden: car.visualId || null, x: st.x, y: st.y, h: st.h,
      mine: car.mine, rideable: car.rideable, docked: car.docked, health: st.health,
      paint: car.paint, variant: car.variant, livery: car.livery,
      plate: car.plate, plateSpec: car.plateSpec, modelLabel: car.modelLabel, modelSpec: car.modelSpec,
    };
  }
  /** Back on the vehicle pk (ridden()) in a scene built anew (mode.js rebuild). → is he on it? */
  function rideAgain(pk, me) {
    parked = parked.filter((p) => p.id !== pk.id); docked = docked.filter((p) => p.id !== pk.id); // (a moored boat is laid out again with the scene)
    parked.push(pk); if (pk.mine) mine = pk; if (pk.docked) docked.push(pk);
    return getOn(pk, me, { mountFade: 0 });
  }
  function eject(me) {
    if (!car) return null;
    const st = car.st, wasMine = car.mine;
    const isBoat = !!KINDS[st.kind]?.watercraft;
    const w = (KINDS[st.kind]?.r || 1) * 0.6 + 0.9;
    let ex = st.x, ey = st.y;
    out: for (const hitFn of isBoat ? [footHit(true), footHit(false)] : [footHit(false)]) for (const [ox, oy] of [[0.5, w], [0.5, -w], [-(BODY[st.kind]?.[0] || 4) / 2 - 0.6, 0]]) { // (off a boat: ashore, else in the water beside it, not in its hull)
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
      s.obj.object.removeFromParent(); if (p.gone) s.obj.object.traverse((o) => { if (o.userData.whole) { for (const m of [o.material].flat()) m.dispose(); o.material = o.userData.whole; delete o.userData.whole; } });
      const pk = `${s.visualId || s.kind}|${s.variant || ""}|${s.paint || ""}`;
      putPool(pools, pk, s.obj, 10);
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
      visualId: car.visualId || st.kind, asRidden: car.visualId || null,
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
  function place(gy) {
    const st = car.st, o = car.v.object, K = KINDS[st.kind], dyn = st.dyn;
    ride.x = st.x; ride.y = st.y; ride.h = st.h; { const B = BODY[st.kind]; ride.len = (B?.[0] || BODY_L) + Math.abs(st.v || 0) / 15; ride.w = B?.[1] || 0.6; } // (as it is, and as far as it gets in a frame or two)
    world.setRide?.(ride);
    const gp = gy == null ? vehGround(st.x, st.y, st.h, st.kind, ground, car.visualId) : null;
    const baseY = gy ?? gp.y;
    const idleBikeLean = K.bike ? ((st._idleLean ??= 0) + (((Math.abs(st.v || 0) < 0.45 ? -0.105 : 0) - (st._idleLean || 0)) * 0.18)) : 0;
    if (K.bike) st._idleLean = idleBikeLean;
    const pitchTerm = st.suspPitch ?? dyn?.pitch ?? 0;
    const tip = Math.sin(Math.abs(dyn?.tipRoll || 0)) * (BODY[st.kind]?.[1] || 0) / 2; // (it turns over its outer wheel, not through the road)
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
    const on = (f) => parked.filter((p) => !p.loose && !p.pose && BODY[p.kind] && !KINDS[p.kind]?.watercraft && f(p)).flatMap((p) => { const c = Math.cos(p.h), s = Math.sin(p.h); return [...bodyDiscs(p.x, p.y, p.h, BODY[p.kind][1], BODY[p.kind][0], true), ...(MIRRORED.has(p.kind) ? [0.36, -0.36].map((u) => [p.x + c * 0.25 - s * u, p.y + s * 0.25 + c * u, 0.1]) : [])]; }), occ = world?.space?.occ; // (their corners and sides too: a hen stood 0.2 m in one; and the mirrors, wider than the body)
    occ?.set("parked", on((p) => !p.body)); occ?.set("parked-bodies", on((p) => p.body)); // (the second: those that give way to a push, physics/around.js)
  }
  /** The walls that stand in a lane near the player (drive/lanewalls.js), looked for again every 3 s and 30 m on (the houses come in pieces). */
  let walls = [], wallsAt = null; const inLanes = () => { const t = performance.now(); if (graph && (!wallsAt || t - wallsAt[2] > 3000 || Math.hypot(S.px - wallsAt[0], S.py - wallsAt[1]) > 30)) { wallsAt = [S.px, S.py, t]; walls = laneWalls(graph, S.px, S.py, 110, world.block.built); } return walls; };
  /** Can p, knocked out of the traffic, be driven on: it stands where it was, whole again? */
  const fit = (p) => !p.fall && whole(p), whole = (p) => !p.loose && !p.up && !p.pose && !p.health?.exploded && (p.health?.stage || 0) < DMG_STAGE.FIRE /* (it smokes and still runs: they ride on with it as it is) */ && ![...S.phys?.loose?.values?.() || []].some((c) => c.o === p);
  const call = (p, now) => { p.agent.asked = now; sim?.back?.({ id: p.agent.id, kind: p.agent.kind }, p.x, p.y, p.h); };
  const lying = (p) => Math.abs(p.fall || 0) > 0.3 && !p.hand;
  /** Somebody takes hold of the two-wheeler p as it is now, to lift it if it lies and to get on (people/mount.js; o: from {x, y, yaw}, k, rate, rider, dz) → the Mount, null: not now (it slides, time runs back for it, it is not drawn). */
  function handsOn(p, o = {}) {
    const v = shown.get(p.id)?.obj; if (!v || !TWO_WHEELS.has(p.kind) || p.loose || p.up || S.phys?.loose?.get(p)?.heap) return null; let down = lying(p);
    if (p.pose) { const q = p.pose.quaternion, up = new Vector3(0, 1, 0).applyQuaternion(q), f = new Vector3(0, 0, 1).applyQuaternion(q), w = Math.atan2(f.x * up.z - f.z * up.x, up.y); /* (pushed over by somebody: the physics had it) */ if (up.y > 0.9 ? false : Math.abs(f.y) > 0.5 || Math.abs(w) < 0.9) return null; Object.assign(p, { x: p.pose.position.x, y: -p.pose.position.z, h: Math.atan2(-f.z, f.x), pose: null, fall: up.y > 0.9 ? 0 : Math.sign(w) * 1.4 }); down = lying(p); p.apart = 0; if (down && !o.rider) { p.fallTo = p.fall; p.vx = p.vy = p.w = 0; apart(p, round(p), 0); if (p.loose) return null; } /* (laid flat it lies in its neighbour: it slides clear of it first) */ }
    const gp = vehGround(p.x, p.y, p.h, p.kind, world.surface, v.catalogId || p.kind), c = Math.cos(p.h), s = Math.sin(p.h), left = o.from ? (o.from.y - p.y) * c - (o.from.x - p.x) * s : 1;
    const m = new Mount({ B: placesOn(v), p, side: o.rider?.side || (down ? -Math.sign(p.fall) : left >= 0 ? 1 : -1), kg: VEHICLE_SPECS[p.kind]?.curbKg, W: BODY[p.kind][1], lean: down ? Math.abs(p.fall) : 0, ground: world.surface, tilt: [gp.pitch, -gp.roll], ...o }); return m;
  }
  /** The bike p as the hands of m have it now, dt s on; without m they let go: what does not stand on its own falls back. */
  function handled(p, m, dt = 0) {
    if (m) { p.hand = m; m.dt = dt; p.fall = m.bike.down ? -m.bike.a * m.side : 0; return; } if (!(m = p.hand)) return; p.hand = null; if (p.loose) return;
    if (m.bike.down || !m.bike.stand) Object.assign(p, { loose: true, fall: -m.bike.a * m.side, fallTo: -m.side * 1.4, fallV: 0, vx: 0, vy: 0, w: 0 });
  }
  /** Does somebody lift the bike next to p, or sit on it and has not left yet? No room for two: these wait (30 s at most, then the other is only an obstacle). */
  const beside = (p) => TWO_WHEELS.has(p.kind) && parked.some((q) => q !== p && q.hand && q.hand.el < 30 && Math.hypot(q.x - p.x, q.y - p.y) < 1.7);
  /** Whoever was knocked off vehicle id: where they get on again {x, y, wait: it cannot be driven yet, they stand off from it}, null while it slides, true once it drives on, false when it is theirs no more; p: the vehicle; x, y: where they lift it or get on. there: they sit on it now; sits {seat, dz (m forward of it), i: 0 the rider}: whose place → h, and on {x, y, z over the ground, clip}. */
  function rideOn(id, there, sits = null, n = null) {
    const p = parked.find((q) => q.id === id); if (!p?.agent) return !p && car?.id !== id && !hiddenAgents.has(+id.slice(3));
    if (p.loose) return null; const wait = !whole(p) || !p.hand && beside(p), now = Date.now(); if (!wait && !p.fall && there && !(now - p.agent.asked < 1000)) call(p, now);
    const w = (BODY[p.kind]?.[1] || 0.7) / 2 + (wait ? 1.6 : 0.4), c = Math.cos(p.h), s = Math.sin(p.h), u = sits?.i ? -0.1 - 0.6 * sits.i : sits ? 0.3 : 0, v = shown.get(id)?.obj, o = v?.seats?.[sits?.seat || "seat"]; // (two: one at the handlebar, one at the rear wheel)
    const q = o?.getWorldPosition(_seen), dz = sits?.dz || 0, on = q ? { x: q.x + c * dz, y: -q.z + s * dz, z: q.y - world.surface(p.x, p.y), clip: v.spec.seats[sits?.seat || "seat"] } : null;
    const m = !wait && !p.hand && TWO_WHEELS.has(p.kind) ? handsOn(p, n && !p.fall ? { from: p.over ? { x: 2 * p.x - n.x, y: 2 * p.y - n.y } : { x: n.x, y: n.y } } : {}) : null, b = m && sits?.i ? handsOn(p, { rider: m, dz }) : m, f = b?.at(b.start); if (f) return { x: f.x, y: -f.z, wait, h: p.h, on, p };
    return { x: p.x - s * w + c * u, y: p.y + c * w + s * u, wait, h: p.h, on, p };
  }
  /** n cannot get to their place `at` by their two-wheeler p for s seconds now: they pull it towards them if it lies, else they take its other side. → true: they begin from where they are (nobody waits for ever) */
  function blocked(p, n, at, s, dt) {
    if (s < 3) return false; const dx = n.x - at.x, dy = n.y - at.y, d = Math.hypot(dx, dy), k = Math.min(1, (0.5 * dt) / d);
    if (lying(p)) { if (pull(p, dx * k, dy * k, round(p), (x, y, r) => world.solidStill(x, y, r))) { holdParked(); return false; } } else if (!p.over && s > 5) { p.over = true; n.short = null; return false; }
    return s > 10 && d < 1.3;
  }
  /** What stands in the traffic's way: the vehicles knocked over or left in the road (the kerb's own rows, planParked's
   *  p<n>, stand clear of the lanes) → the sim's obstacles [{x, y, v, r, pass}]: at rest the traffic goes round them where
   *  there is room (core/pass.js). */
  /** The baskets that stand in the street until who fell takes them up (social/load.js): [x, y, r]. */
  const loads = () => (debris?.list || []).filter((b) => b.kind === "load" && b.on != null && !b.from).map((b) => [b.p.x, -b.p.z, Math.min(b.h[0], b.h[2]) + 0.02]);
  const strays = () => [...(S.phys?.lies || []), ...loads().map((q) => [...q, true])].map(([x, y, r, still]) => ({ x, y, v: 0, r, pass: still })).concat(parked.filter((p) => !p.pose && (p.vx != null || !/^p\d/.test(p.id)) && BODY[p.kind] && !KINDS[p.kind]?.watercraft && Math.abs(p.x - S.px) < DRAW_R && Math.abs(p.y - S.py) < DRAW_R)
    .flatMap((p) => { const k = p.loose ? Math.hypot(p.vx || 0, p.vy || 0) / 10.8 : 0; return (k > 0.1 ? [0, k] : [0]).flatMap((k) => bodyDiscs(p.x + (p.vx || 0) * k, p.y + (p.vy || 0) * k, p.h, BODY[p.kind][1], BODY[p.kind][0], true)).map(([x, y, r]) => ({ x, y, v: 0, r, pass: !p.loose })); })); // (one that slides is seen to end up v²/2µg on (crash.js DOWN_MU): they stop short of that place)
  /** The vehicles knocked away or left moving (crash.js stepLoose) slide on until they rest, stopped by the walls and by
   *  the other vehicles. */
  const _seen = new Vector3();
  const at3 = (p) => ({ x: p.x, y: world.surface(p.x, p.y) + 0.6, z: -p.y }), inView = (p) => { _seen.copy(p).project(world.camera); return _seen.z < 1 && Math.abs(_seen.x) < 1.1 && Math.abs(_seen.y) < 1.1; };
  function stepLooseVehicles(dt) {
    let settled = false;
    for (const p of parked) {
      if (!p.loose) continue;
      if (Math.hypot(p.vx, p.vy) > 1.5 && BODY[p.kind]) { const k = bowl({ x: p.x, y: p.y, h: p.h, L: BODY[p.kind][0] + 0.2, W: BODY[p.kind][1] + 0.2 }, p.vx, p.vy, massOf(p.kind)); p.vx *= k; p.vy *= k; }
      stepLoose(p, dt, (x, y, r) => world.solidStill(x, y, r) || vehicleAt(x, y, r, 0, p.x, p.y, p.id)); apart(p, round(p), dt, (x, y, r) => world.solidStill(x, y, r));
      if (!p.loose) settled = true;
    }
    if (settled) holdParked();
  }
  /** The vehicles round p (crash.js apart). */
  const round = (p) => [...parked.filter((q) => q !== p && BODY[q.kind] && !KINDS[q.kind]?.watercraft && Math.abs(q.x - p.x) < 9 && Math.abs(q.y - p.y) < 9), ...nearAgents.filter((a) => (a.alpha ?? 1) > 0.5 && Math.abs(a.x - p.x) < 9 && Math.abs(a.y - p.y) < 9).map((a) => ({ x: a.x, y: a.y, h: a.h, L: a.len || VEH[a.kind].lenM, W: a.w || VEH[a.kind].wM })), ...(car && BODY[car.st.kind] ? [car.st] : [])];
  /** A vehicle standing or driving at (x, y) for a body of radius r at height z that a step from (fx, fy) brings closer
   *  (one inside it already is let out): its id, or null. skip: an id not looked at. */
  function vehicleAt(x, y, r, z = 0, fx = x, fy = y, skip = null) {
    const over = (b, H) => z < H && boxDist(b, x, y) < r && boxDist(b, x, y) < boxDist(b, fx, fy) - 1e-6;
    for (const p of parked) {
      const B = BODY[p.kind];
      if (p.id === skip || !B || Math.abs(p.x - x) > 9 || Math.abs(p.y - y) > 9) continue;
      if (over({ x: p.x, y: p.y, h: p.h, L: B[0], W: B[1] }, p.fall ? 0.5 : B[2])) return p.id;
    }
    for (const a of nearAgents) {
      if (Math.abs(a.x - x) > 9 || Math.abs(a.y - y) > 9 || (a.alpha ?? 1) < 0.5) continue;
      const V = VEH[a.kind];
      if (over({ x: a.x, y: a.y, h: a.h, L: a.len || V.lenM, W: a.w || V.wM }, V.cls === "bike" ? 1 : V.cls === "car" ? 1.4 : 3)) return `ai_${a.id}`;
    }
    if (car && car.id !== skip) {
      const B = BODY[car.st.kind];
      if (B && over({ x: car.st.x, y: car.st.y, h: car.st.h, L: B[0], W: B[1] }, B[2])) return car.id;
    }
    return null;
  }
  /** What stops a person thrown through the air (feet z m up) at (x, y) coming from (fx, fy): walls, trunks, vehicles. */
  function bodySolid(x, y, r = 0.35, z = 0, fx = x, fy = y) {
    const own = world.space?.occ?.hit(fx, fy, r) ?? null;
    return world.solidStill(x, y, r, own, z, true) || !!vehicleAt(x, y, r, z, fx, fy) || z < 0.3 && loads().some(([X, Y, R]) => { const d = Math.hypot(X - x, Y - y); return d < R + r && (fx === x && fy === y || d < Math.hypot(X - fx, Y - fy)); });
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
      const h = (near_.health ||= createVehicleHealth(info.kind)), w = { kind: info.kind, x: a.x, y: a.y, h: a.h }, { px, py, nx, ny } = e.at;
      if (addHit(h, w, { px, py, nx: -nx, ny: -ny, v: e.its })) splinter(px, py, 0.6, v0x, v0y, h);
      shed(near_.vehObj, h, { x: a.x, y: a.y, vx: v0x, vy: v0y }); return;
    }
    hiddenAgents.set(a.id, Date.now() + 90000);
    const i = nearAgents.indexOf(a);
    if (i >= 0) nearAgents.splice(i, 1);
    let sat = []; const hero = heroTraffic.get(a.id), id = `ai_${a.id}`, isBike = VEH[a.kind].cls === "bike";
    const pk = { id, ...(hero?.health && { health: hero.health }), kind: info.kind, x: o.x, y: o.y, h: a.h, rideable: true, paint: info.paint, variant: info.variant, livery: hero?.livery ?? info.livery, plateSpec: hero?.plateSpec, modelSpec: hero?.modelSpec, modelLabel: hero?.modelLabel, visualId: hero?.visualId || looks.get(a.id)?.visualId || info.visualId };
    if (hero) { // (the very model that drove there: no swap)
      heroTraffic.delete(a.id); liveTrafficIds.delete(a.id);
      world.setLiveTrafficIds?.(liveTrafficIds.size ? liveTrafficIds : null);
      sat = [hero.rider, ...hero.back.map((p) => p.c)].map((c) => c && { p: c.object.getWorldPosition(new Vector3()), clip: c.name });
      hero.rider?.dispose?.(); for (const p of hero.back) p.c.dispose();
      shown.set(id, { obj: hero.vehObj, kind: pk.kind, visualId: hero.visualId, paint: pk.paint, variant: pk.variant });
    }
    pk.agent = { id: a.id, kind: a.kind, at: Date.now() };
    setLoose(pk, e.vx, e.vy, e.w, e.dv);
    parked.push(pk);
    dentOther(pk, e, ev); pk.hazard = !isBike;
    if (hero?.bare) return; // (its officer has got off: nobody is thrown)
    const [rx, ry] = riderThrow(v0x, v0y, e.vx - v0x, e.vy - v0y);
    ev.push({ type: "knocked", id, agentId: a.id, kind: info.kind, isBike, x: pk.x, y: pk.y, h: pk.h, vx: rx, vy: ry, speed: e.speed, char: info.riderChar || "man", paints: [info.riderShirt, info.riderLegs || "#2f3a4f"], hat: info.riderHat, hatCol: info.riderHatCol, mask: info.mask, sat: sat[0], sits: { seat: "seat", dz: 0, i: 0 } });
    if (isBike && info.back?.length) info.back.forEach((p, i) => { const q = 0.5 - p.dz; ev.push({ ...ev.at(-1), ...p, sat: sat[i + 1], sits: { seat: "seat2", dz: p.dz, i: i + 1 }, agentId: `${a.id}_${i + 2}`, pillion: true, x: pk.x - q * Math.cos(a.h), y: pk.y - q * Math.sin(a.h), vx: rx * (0.85 + 0.1 * i), vy: ry * (0.85 + 0.1 * i) }); }); // (who sat behind lands a little short of the rider; also when they were not drawn yet)
  }
  /** The vehicles within r of (x, y) for a blow that comes from no vehicle (physics/blow.js): → [{id (t_…: in the traffic), x, y, h, vx, vy, L, W, H, hit(J, n: unit, p: where it struck, ev, stays: it cannot drive on, what struck it lies on it) → its own speed}]. */
  function struckBy(x, y, r) {
    const near = (q) => Math.hypot(q.x - x, q.y - y) < r + 6, one = (o, kg, B) => ({ id: o.id, x: o.x, y: o.y, h: o.h, vx: o.vx || 0, vy: o.vy || 0, L: B[0], W: B[1], H: B[2], hit(J, n, p, ev, stays = false) {
      const its = Math.sqrt(J / kg), v = Math.min(14, its), c = Math.cos(o.h), s = Math.sin(o.h), f = Math.max(-B[0] / 2, Math.min(B[0] / 2, (p[0] - o.x) * c + (p[1] - o.y) * s)), l = Math.max(-B[1] / 2, Math.min(B[1] / 2, -(p[0] - o.x) * s + (p[1] - o.y) * c)); // (half of the energy each: ½·m·v² = J / 2)
      const at = { px: o.x + f * c - l * s, py: o.y + f * s + l * c, nx: -n[0], ny: -n[1] }, w = ((at.px - o.x) * n[1] - (at.py - o.y) * n[0]) * v * 6 / (B[0] ** 2 + B[1] ** 2);
      knock({ other: o.o, vx: (o.vx || 0) + n[0] * v, vy: (o.vy || 0) + n[1] * v, w, dv: v, speed: v, at, its, stays }, ev); return its;
    } });
    return [
      ...parked.filter((p) => near(p) && !KINDS[p.kind]?.watercraft && BODY[p.kind]).map((p) => one({ id: p.id, x: p.x, y: p.y, h: p.h, vx: p.vx, vy: p.vy, o: { p, x: p.x, y: p.y } }, massOf(p.kind), BODY[p.kind])),
      ...nearAgents.filter((a) => near(a) && (a.alpha ?? 1) >= 0.5 && onLevel(a)).map((a) => [a, mapTrafficVehicle(a)]).filter(([, info]) => info.heroOk).map(([a, info]) => { const V = VEH[a.kind]; return one({ id: `t_${a.id}`, x: a.x, y: a.y, h: a.h, vx: Math.cos(a.h) * (a.v || 0), vy: Math.sin(a.h) * (a.v || 0), o: { a, info, x: a.x, y: a.y } }, massOf(info.kind, V.id), BODY[info.kind] || BODY.sedan); }),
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
    const d = h.dents, n = Object.values(d.glass).filter((q) => q === 2).length * 3 + Object.values(d.lamps).filter(Boolean).length;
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
        const go = own && b.ahead ? Math.max(0, Math.min(v * b.dt, b.ahead - d - 0.02)) : 0, m = own && b.ahead ? Math.max(0.03, d - b.ahead + go + v * s.k * b.dt + 0.03) : d + 0.03; if (own) { own.x += ux * go; own.y += uy * go; } if (!a.push(ux * m, uy * m)) aside(); // (no room before it, against a wall, a post, another animal: aside; none there either: it is in the way, and the vehicle stops: `bigs` in step)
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
      const hold = q.own && v.catalogId ? acquireCatalogVehicle(v.catalogId) : null; // (its picture stays while the piece lies there)
      mesh.name = `_loose_${q.part}`; const mount = [mesh.position.toArray(), mesh.quaternion.toArray()]; v.object.localToWorld(mesh.position); mesh.quaternion.premultiply(v.object.quaternion);
      const s = Math.sin(v.object.rotation.y), c = Math.cos(v.object.rotation.y), side = q.part === "mirror" ? 1.6 * out : 0.4 * out, on = q.part === "mirror" ? 0 : Math.sign(z) * 0.8; // (model +x, +z in the scene: (c, −s), (s, c))
      debris.add({ mesh, own: q.own, of: uidOf(h), mount, release: () => hold?.release(), kind: q.part, v: new Vector3((body.vx || 0) * 0.7 + c * side + s * on, 1.4, -(body.vy || 0) * 0.7 - s * side + c * on), w: new Vector3(4 * out * c, 2 * out, 3 * s + 1) });
    }
  }
  /** The strollers of the life groups the ridden vehicle runs into (the walkers': social/bubble.js). */
  function strikePeople(ev, dt, st) {
    const [L, W] = BODY[st.kind] || BODY.sedan, f = st.v * dt, box = { x: st.x + (Math.cos(st.h) * f) / 2, y: st.y + (Math.sin(st.h) * f) / 2, h: st.h, L: L + Math.abs(f), W }; // (as far as it gets in a frame: they are met at its front, not in it)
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
  let ground = (x, y) => world.surface(x, y); // (world.js surface: on the carriageway, the kerb or the sidewalk as drawn)
  /** One driving step (input from vehicle.keyInput / touchInput) → events. */
  function drive(dt, input, opts = {}) {
    if (!car) return [];
    if (opts.ground) ground = opts.ground;
    const isBoat = !!KINDS[car.st.kind].watercraft;
    const off = graph && S.stream?.detail && (Math.abs(car.st.x) > C.half_m || Math.abs(car.st.y) > C.half_m); // C14: off the square, the street tiles' roads too
    const own = world.occupant?.(car.st.x, car.st.y, KINDS[car.st.kind].r * 0.6); // (never into a thing; out of one it is in)
    const st0 = car.st, [bodyL, bodyW] = BODY[st0.kind] || BODY.sedan, E = Math.max(0, (bodyL - bodyW) / 2), c = Math.cos(st0.h) * E, s = Math.sin(st0.h) * E, W2 = bodyW / 2;
    const big = (b) => b.cls !== "parked" && (b.cls !== "animal" || b.L > 1.2), still = (x, y, r) => world.solidStill(x, y, r, own, 0, isBoat) || !!world.moverAt?.(x, y, r, st0.x, st0.y, 0, big);
    // no part of its box reaches deeper into a thing or a wall than it does already (a corner too: round its middle and ends alone it stood 0.35 m in a post)
    const in_ = { v: st0.v || 0, vx: st0.vx || 0, vy: st0.vy || 0 }, x0 = st0.x, y0 = st0.y, h0 = st0.h, box = (x, y, h) => ({ x, y, h, L: bodyL, W: bodyW }), things = isBoat ? [] : world.things(x0, y0, bodyL / 2 + 2.5 + Math.abs(st0.v || 0) * dt).map(([x, y, r]) => ({ x, y, r })); if (!isBoat && Math.abs(st0.v || 0) < PUSH_V) for (const f of life?.figures?.() || []) if (f.still && Math.hypot(f.x - x0, f.y - y0) < bodyL / 2 + 2) things.push({ x: f.x, y: f.y, r: f.r }); // (creeping, it stops at who sits or stands there; faster, it hits them)
    if (!isBoat) for (const p of parked) { const B = BODY[p.kind]; if (B && KINDS[p.kind]?.watercraft && !p.pose && Math.hypot(p.x - x0, p.y - y0) < (bodyL + B[0]) / 2 + 2) things.push({ x: p.x, y: p.y, h: p.h, L: B[0], W: B[1] }); } // (a boat drawn up on the bank)
    const in0 = things.map((d) => Math.max(0.02, depth(box(x0, y0, h0), d)) + 1e-6), round = (x, y, h) => bodyDiscs(x, y, h, bodyW, bodyL, true), wall = ([x, y, r]) => (!world.wall(x, y, r) ? 0 : !world.wall(x, y, r / 2) ? 1 : !world.wall(x, y, 0.03) ? 2 : 3), wall0 = isBoat ? [] : round(x0, y0, h0).map(wall);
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
          ...parked.filter((p) => !KINDS[p.kind]?.watercraft && !p.pose && near(p, 25)).map((p) => ({ id: p.id, kind: p.kind, x: p.x, y: p.y, h: p.h, L: BODY[p.kind]?.[0], W: BODY[p.kind]?.[1], mass: massOf(p.kind), vx: p.vx || 0, vy: p.vy || 0, w: p.w || 0, movable: true, down: !!p.fall, p })),
          ...nearAgents.filter((a) => near(a, 25) && (a.alpha ?? 1) >= 0.5 && onLevel(a)).map((a) => {
            const V = VEH[a.kind], info = mapTrafficVehicle(a);
            return { id: `t_${a.id}`, kind: info.kind, x: a.x, y: a.y, h: a.h, L: a.len || V.lenM, W: a.w || V.wM, mass: massOf(info.kind, V.id), v: a.v || 0, movable: info.heroOk, minHit: V.cls === "bike" ? 0.8 : 2.5, a, info };
          }),
        ];
    const water = opts.water ?? (isBoat ? ((x, y) => (world.space?.wet?.(x, y) ?? (world.water?.(x, y) != null))) : null);
    const stepFn = car.living ? stepLivingVehicle : stepVehicle;
    if (car.living && !isBoat && Math.abs(car.st.v) > 1) { // (before the step: what gives way is no wall)
      const q = car.st, [bl, bw] = BODY[q.kind], ahead = Math.abs(q.v) * dt + 0.25, c = Math.cos(q.h), s = Math.sin(q.h), f = Math.sign(q.v) * ahead / 2;
      const k = bowl({ x: q.x + c * f, y: q.y + s * f, h: q.h, L: bl + ahead, W: Math.max(bw, KINDS[q.kind].r * 1.2) + 0.1, ahead, dt }, q.vx || c * q.v, q.vy || s * q.v, massOf(q.kind) + (KINDS[q.kind].bike ? RIDER_KG : 0), q);
      if (k < 1) { q.v *= k; q.vx *= k; q.vy *= k; q._syncV = q.v; }
    }
    if (!isBoat) for (const b of world.beasts?.(x0, y0, bodyL / 2 + 1.5) || []) if (b.L <= 1.2) { bigs.push(b); in1.push(Math.max(0.02, depth({ ...box(x0, y0, h0), z0: 0, z1: 1.5 }, b)) + 1e-6); } // (a small animal that could not be sent out of the way, thrown down between the wheels and a wall, say)
    const ev = stepFn(car.st, input, dt, {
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
    if (Math.abs(car.st.v) > 1.5 && BODY[car.st.kind]) debris?.kick({ x: car.st.x, y: car.st.y, h: car.st.h, L: BODY[car.st.kind][0], W: BODY[car.st.kind][1], v: car.st.v });
    { const q = car.st, to = world.shove?.({ x: q.x, y: q.y, h: q.h, L: bodyL, W: bodyW, z0: 0, z1: 1.5 }, (x, y) => (isBoat ? !world.solidStill(x, y, W2, own, 0, true) : !deep(x, y, q.h)), big); if (to && !deep(q.x + to[0], q.y + to[1], q.h)) { q.x += to[0]; q.y += to[1]; const n = Math.hypot(...to) || 1, k = (q.vx * to[0] + q.vy * to[1]) / n; if (k < 0) { q.vx -= (k * to[0]) / n; q.vy -= (k * to[1]) / n; q.v = q.vx * Math.cos(q.h) + q.vy * Math.sin(q.h); q._syncV = q.v; } } }
    if (!isBoat && Math.abs(car.st.v) >= PUSH_V && life?.strike) strikePeople(ev, dt, car.st); else if (!isBoat && Math.abs(in_.v) >= PUSH_V && life?.strike) strikePeople(ev, dt, { ...car.st, ...in_ }); // (stopped in this very step by a table or a wall beside them: it met them at the speed it came with)
    place();
    const st = car.st, tNow = performance.now() / 1000;
    const isBrake = !!(st.braking || (input && (input.brake > 0.1 || input.handbrake)));
    const turnSig = st.turnSignal ?? (Math.abs(st.steer) > 0.12 ? -Math.sign(st.steer) : 0); // (+ left)
    car.v.setLights?.({ headlights: NIGHT.uDrive.value > 0.05, brake: isBrake, turn: turnSig, t: tNow, isPlayer: true });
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
    setCharQuality(q);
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
    costume, tryOn, eject, ridden, rideAgain, rideOn, blocked, handsOn, handled, /** How tall somebody of the living is drawn. */ tall: (n) => dynamicMembers.get(n.id)?.c?.object.scale.y || charSpec(resolveChar(n.char || "man"))?.scale || 1, bodySolid, struckBy, hitPerson, callBike, myBike, getOff, remount, repaintCar, drive, /** Drawn where it stands, without a step (mode.js: held). */ set: () => { if (car) place(); }, setQuality,
    upsertDynamicNpc, removeDynamicNpc, catalogStats, posts: () => sim?.posts?.() || [],
    setNpcOverrides(m) { npcOverrides = m; },
    setExtraObstacles(fn) { extraObstaclesFn = fn; },
    get car() { return car; }, get parked() { return parked; }, /** The traffic's vehicles that may be called (core/simclient.js call); one the player has taken is lost to it. */ service: { call: (c) => sim?.call(c), home: (id, to) => sim?.home(id, to), calls: () => (sim?.calls() || []).map((c) => (hiddenAgents.has(c.a) ? { ...c, at: "lost" } : c)) }, drawn: (p) => shown.get(p.id)?.obj.object || null, get nearAgents() { return nearAgents; }, onLevel, get heroes() { return heroTraffic; }, /** Draws one of them with the damage it has now. */ redress: (e) => shed(e.vehObj, e.health, {}),
    get members() { return members; }, dynamicFigure: (id) => dynamicMembers.get(id) || null, get sim() { return sim; }, get graph() { return graph; }, get crowd() { return crowd; },
    /** What the vehicles are drawn with: [{id, vid, hex, x, y, near: a body of its own, else the simple shape}] (check 303). */
    bodies: () => [...parked.flatMap((p) => { const s = shown.get(p.id); return s ? [{ id: p.id, vid: s.visualId, hex: s.paint, x: p.x, y: p.y, near: true }] : []; }), ...nearAgents.flatMap((a) => { const e = heroTraffic.get(a.id), l = looks.get(a.id); return e || l ? [{ id: `ai_${a.id}`, vid: (e || l).visualId, hex: l?.hex, x: a.x, y: a.y, near: !!e }] : []; })],
    dropHat, loads, holdParked, uidOf, get life() { return life; }, get debris() { return debris; }, stats: () => ({ agents: sim?.agents.length || 0, parked: parked.length, members: members.size, skinned: crowd?.live || 0 }),
  };
}

export { createVehicle };
