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
import { loadChars, loadChar, character, vehicle, vehicleIds, mount, dismount, Crowd, hasClip, loadPart, DASH_LO, rig, charQuality, setCharQuality, hasChar, charSpec, hasProp, looseProp, isCharsLoaded, prunePaintedCache, paintedCount, catalogManifest, catalogSpec, catalogStats, isCatalogVehicleReady, loadCatalogManifest, loadCatalogVehicle, prefetchCatalogVehicles, registerPoolPruner, trimCatalogLru } from "./chars.js";
import { Color, Vector3 } from "../../vendor/three/three.module.js";
import { acquireCatalogVehicle } from "./vehicles_catalog.js";
import { vnHour, now as clockNow } from "../../core/clock.js";
import { lightAt } from "../../core/graph.js";
import { pedSignals, bodyDiscs } from "./world/place.js";
import * as heads from "./world/heads.js";
import { loadRoads, decodeRoads, DRIVEN } from "../../core/roads.js";
import { graphFor } from "../../core/simworker.js";
import { DT as SIM_DT } from "../../core/sim.js";
import { createSharedSim } from "../../core/simclient.js";
import { addHit, layDown, ownSpeed, wallContact } from "./drive/dents.js";
import { createVehicleHealth, applyVehicleDamage } from "./drive/damage.js";
import { createDebris } from "./world/debris.js";
import { THINGS, throwThing } from "./world/knock.js";
import { createVehicle, stepVehicle, stepLivingVehicle, attachLivingState, planParked, nearestParked, enter as enterParked, exit as exitParked, KINDS, toYaw, modelSteer } from "./drive/vehicle.js";
import { angDiff, hashStr as hash } from "../../core/util.js";
import { VEH, agentPaint, agentLivery } from "../street/mix.js";
import { VEHICLE_SPECS, resolveVehicleModel } from "./drive/specs.js";
import { BODY, TRAFFIC_KG, RIDER_KG, PED_KG, PUSH_V, TWO_WHEELS, boxDist, setLoose, stepLoose, riderThrow, pedThrow } from "./drive/crash.js";
import { clearPlateTextureCache, makePlateSpec, stateAbbrFromCityId } from "./world/plates.js";
import { clearBadgeCache } from "./world/veh_badges.js";
import { makePersona } from "./npc/persona.js";
import { decodeLook, LOOK } from "./logic.js";
import { playerLayer, npcLayer } from "./pose.js";
import { getPursuitVehicles, getEmsVehicles } from "./social/bubble.js";
import { NIGHT, RAINU } from "./world/materials.js";
const LIFE3D = () => import("./life3d.js"); // (life at places: a lazy chunk with core/life and core/entities, fetched with the scene's data)

// m/s, the player on foot (owner 2026-12-23: true to life; before it the reference's 4.7 / 9.3): the walk key, the run
// key, and the sprint a run held on builds up to (logic.js footPace: reached gradually); the figure keeps its feet planted
// at any speed (chars.js gaitClip: the clip and its timeScale follow the speed given)
export const WALK = 1.4, RUN = 5, SPRINT = 7;
/** m/s: fun mode's toys keep the reference's paces [the walk key, the run key]; swimming the same two keys. */
export const PACE_FUN = [4.7, 12], SWIM = [1.5, 2.3];
/** The player's air clips' speed (people-fun's jump and fall: their loop at full speed read busier than the reference's). */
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
 *  SPRINT (PACE_FUN with fun mode on: no sprint). */
export const paceOf = (id, fun = false) => (id === "elder" || id === "elder_f" ? [1.1, 1.6] : fun ? PACE_FUN : [WALK, RUN, SPRINT]);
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
const SIRENS = new Set(["ambulance", "police", "police_moto"]);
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
    const pool = [["child", 50], ["school_boy", 36]];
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
    return resolveChar(pickWeighted(h, [["child", 45], ["school_boy", 40], ["student_aodai", 15]]), "child");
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
  ["#3e434c", "#2f3a4f"],
  ["#5a6b5c", "#24242a"],
  ["#3f7cc0", "#3b4f74"],
  ["#d9667a", "#2f3a4f"],
  ["#e6b422", "#24242a"],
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
  ["#e66552", "#24242a"],
  ["#2e86c1", "#24242a"],
  ["#1e8449", "#2a2d34"],
  ["#e6b422", "#2f3a4f"],
];
const DEFAULT_PAIRS = [
  ["#c0392b", "#2f3a4f"],
  ["#2e86c1", "#24242a"],
  ["#1e8449", "#6b5a45"],
  ["#f5f0e6", "#3b4f74"],
  ["#e67e22", "#24242a"],
  ["#6d8f6a", "#2a2622"],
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
export function lookChar(code) {
  const L = decodeLook(code);
  const f = FEM_HAIR.has(L.hair); // long / feminine styles: the f1 body
  const id = [
    "aodai",
    f ? "farmer_f" : "farmer",
    f ? "woman" : "man",
    f ? "student_aodai" : "school_boy",
    "xeom_driver",
    "doctor",
    "police",
  ][L.outfit] || "man";
  const iconic = L.outfit >= 3;
  const defaultHat = id === "police" ? "hat_police" : id === "xeom_driver" ? "hat_helmet" : null;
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
  let ready = null, N = null, crowd = null, sim = null, graph = null, parked = [], docked = [], parkedAt = null, mine = null, members = new Map(), dynamicMembers = new Map();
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
  const pursuitEntries = new Map();
  let debris = null, lastAt = null; // (world/debris.js; where the player on foot was a frame ago)
  let car = null, carStill = 0, ambulance = null, jobPassenger = null, world = null, C = null, gen = 0, npcOverrides = null, extraObstaclesFn = null;
  const hiddenAgents = new Map(); // stolen AI traffic ids -> expiry timestamp ms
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
    return { visualId: kind, catalogId: cid };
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
    return sc?.state_abbr || stateAbbrFromCityId(sc?.id) || "HN";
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
    ready ??= Promise.all([loadChars(), fetch(new URL("data/game/npc.json", document.baseURI)).then((r) => (r.ok ? r.json() : null)).catch(() => null)])
      .then(([lib, n]) => { N = n; if (!lib) ready = null; return !!lib; }); // (a failed load is tried again on the next call)
    const ok = await ready;
    // a call that joined a load which then failed (asked while it was still pending, e.g. once the network is back)
    // tries once on its own instead of returning that load's false
    if (!ok && joined && !again) return init(code, true);
    return ok && (code == null || loadChar(lookChar(code).id));
  }
  /** A new scene: crowd, road graph (idle), traffic, parked vehicles. */
  async function onWorld(w, scene) {
    drop();
    const my = ++gen; // (after drop(): it bumps gen too)
    world = w; C = scene;
    debris = createDebris(w.scene, { ground: (x, z) => w.surface(x, -z), solid: (x, z, r) => w.block?.hit(x, -z, r) });
    if (C.occupier_built) return; // Hoàng Sa: no locals, traffic or parked vehicles among the structures built under the occupation
    docked = (w.space?.dockedBoats || []).map((b) => ({ ...b, rideable: true }));
    if (docked.length) parked = [...docked];
    if (!(await init()) || my !== gen) return;
    if (docked.length) drawParked();
    const isClean = w.lodTier === "clean" || charQuality() === "clean";
    const far = isClean ? 105 : FAR;
    crowd = new Crowd(w.scene, { near: isClean ? 12 : 36, nearR: isClean ? 30 : 48, farR: far, frames: isClean ? 4 : 8, lod2R: isClean ? 42 : 70, shadows: !isClean,
      impostors: !isClean, renderer: w.renderer?.isWebGLRenderer ? w.renderer : null, cell: [48, 96] }); // (impostors beyond lod2R on real; clean/WebGPU: LOD2 meshes)
    w.cutCrowd(far);
    const get = (f) => fetch(new URL(`data/${f}`, document.baseURI)).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    let L3;
    [vehmix, schools, places, L3] = await Promise.all([vehmix ?? get("vehmix.json"), schools ?? get("schools.json"), places ?? get("life_places.json"), LIFE3D().catch((e) => console.warn("life3d: not loaded", e))]);
    if (my !== gen) return;
    life = L3?.createLife({ world: w, C, crowd, vehmix, schools, places, ms: S.hourMs?.() ?? null }); // (core/life: groups at the parks, lakes, markets, pagodas and shop fronts)
    w.setPeopleSolid?.(life ? (x, y, r, fx, fy) => life.strollerAt(x, y, r, fx, fy) : null); // (the groups' strollers: solid to the player)
    const idle = globalThis.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 1500 }) : (f) => setTimeout(f, 50);
    // the world core's OSM road graph (one-way streets, turn restrictions, mapped lights, maxspeed) for the roads the
    // scene draws (classes 0–4); the scene's own rows when the file is missing
    const core = C.coreRoads ? decodeRoads(C.coreRoads.doc, DRIVEN) : await loadRoads(C.id, { base: new URL("data/core/roads/", document.baseURI).href, keep: DRIVEN }); // (the scene's file, fetched once by mode.js)
    if (my !== gen) return;
    idle(() => {
      if (my !== gen) return;
      const t0 = performance.now();
      graph = graphFor({ core, roads: C.roads || [], half: C.half_m }); // (the 2D map's sim builds the same: core/simworker.js)
      if (S.livingData?.world) S.livingData.world.roadGraph = graph;
      S.stats.graphMs = Math.round(performance.now() - t0);
      w.setSignals?.(pedSignals(graph, lightAt)); // (zebra crossers walk on the pedestrian phase: the same graph the sim drives, worker or not)
      w.setLightGraph?.(graph, heads); // (the traffic lights drawn on the same graph: systems/signals.js)
      // the world core's shared sim (core/sim.js): the scene's whole traffic, the same as the 2D map shows at this time;
      // drawn here within DRAW_R of the player (the old illustrative background vehicles beyond)
      sim = createSharedSim({ scene: C.id, tourist: C.id === "hn", doc: core?.doc, roads: C.roads || [], half: C.half_m, graph }); // (a Web Worker when it can: core/simclient.js)
      w.setTraffic(nearAgents, DRAW_R);
      const warm = () => { if (my === gen && sim && !sim.advance(Date.now() / 1000, 30)) idle(warm); }; // catch up in idle slices
      warm();
    });
  }
  function clearHeroTraffic() {
    for (const e of heroTraffic.values()) {
      e.rider?.dispose?.();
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
  function clearPursuitVehicles() {
    for (const e of pursuitEntries.values()) {
      e.rider?.dispose?.();
      e.vehObj?.dispose?.();
    }
    pursuitEntries.clear();
  }
  function drop() {
    gen++;
    clearHeroTraffic();
    clearPursuitVehicles();
    clearJobPassenger();
    life?.dispose(); life = null;
    debris?.dispose(); debris = null;
    crowd?.dispose(); crowd = null; members.clear(); dynamicMembers.clear();
    for (const s of shown.values()) s.obj.dispose();
    for (const list of pools.values()) for (const o of list) o.dispose();
    shown.clear(); pools.clear();
    if (car) { car.v.dispose(); car = null; }
    clearPlateTextureCache();
    clearBadgeCache();
    prunePaintedCache();
    catalogPending.clear();
    sim?.close(); sim = null; graph = null; parked = []; docked = []; parkedAt = null; mine = null; hiddenAgents.clear(); extraObstaclesFn = null; ambulance = null;
    world?.setTraffic?.(null); world?.setRide?.(null);
    world = null; C = null; // (the released scene is not kept alive by these closures: mode.release)
  }

  // --- the player's figure --------------------------------------------------------------------------------------------
  /** A rigged figure with the avatar() interface (userData.anim(dt, 0..1, run), dispose), or null until init(code)
   * resolved. While its LOD0 streams in, the same character's LOD1 (the crowd's, already loaded): one person, one
   * design, never the procedural chibi among the rigged crowd (the mode swaps LOD0 in when it lands). own: the player's
   * figure (close-range face), else another player's (a local's). */
  function figure(code, own = true) {
    const { id, ...opt } = lookChar(code), c = character(id, opt) || character(id, { ...opt, lod: 1 });
    if (!c) return null;
    if (own) c.face(true); // (the player's own figure and the dialog preview: close-range face, real quality only; LOD1 has none)
    const o = c.object;
    o.userData.char = c; o.userData.top = c.top;
    const pace = paceOf(id);
    // f (the player's own figure, mode.js): {v: its true speed (m/s), pose: a clip in place of the gait (fun mode's air
    // poses, swimming: fun.js poseOf), rate: that clip's speed (m/s) to keep its stroke with the ground}; a pose clip
    // not yet loaded keeps the gait: people-fun (the poses, the glider, the dash) is fetched at the first pose or the first
    // run past the sprint (fun mode's). Others: k 0..1 of their walk or run pace.
    // f.crouch (0..1, a charge held), f.wall (-1..1, a wall run: the wall's side): the player's runtime layer (pose.js).
    // The air clips (jump, fall) play at AIR_TS: their arms' loop at full speed read busy, more than the reference's.
    let asked = false, lay = null;
    o.userData.anim = (dt, k, run, f = null) => {
      if (!asked && (f?.pose || f?.v > DASH_LO)) { asked = true; loadPart("people-fun"); }
      if (!o.userData.seated) {
        if (f?.pose && hasClip(f.pose)) { const a = c.play(f.pose, f.pose === "roll" ? ROLL_FADE : AIR_FADE); a.timeScale = f.rate ? Math.max(0.5, f.v / f.rate) : AIR_TS[f.pose] ?? 1; }
        else c.move(f ? f.v : k * pace[run ? 1 : 0], f ? AIR_FADE : 0.25);
      }
      if (f && own) { c.layer = lay ??= playerLayer(c, rig()); Object.assign(lay.st, { v: f.v || 0, pose: o.userData.seated ? "seat" : f.pose && hasClip(f.pose) ? f.pose : null, crouch: f.crouch || 0, wall: f.wall || 0, living: f.living || null, footGround: f.footGround || null, lookTarget: f.lookTarget || null, dt }); }
      c.update(dt);
    };
    // the stop's time constant (mode.js glide on release): the body's remaining way, v × tau, ends as the gait reaches its
    // next feet-under-the-body phase (STOP.phase, every half cycle), within STOP.tau; no gait playing: the default
    o.userData.stopTau = (v) => {
      const a = c.mix && [...c.mix].find((x) => x.isRunning() && x.timeScale > 0 && x.weight > 0.3 && x.getClip().duration > 0.3 && /walk|run|sprint|dash/.test(x.getClip().name));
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
      carStill = car && Math.abs(car.st.v) < 0.1 ? carStill + dt : 0; // (the player's vehicle standing in the road over 4 s: gone round like one left there)
      const own = carStill > 4 && BODY[car.st.kind] ? bodyDiscs(car.st.x, car.st.y, car.st.h, BODY[car.st.kind][1], BODY[car.st.kind][0], true).map(([x, y, r]) => ({ x, y, v: 0, r, pass: true })) : [baseObst];
      const extraObst = extraObstaclesFn ? extraObstaclesFn() : [];
      const obst = [...own, ...(world.crossers?.() || []), ...(Array.isArray(extraObst) ? extraObst : []), ...strays()];
      sim.advance(Date.now() / 1000, 6, obst); // (a joining view catches up in slices of a few ms)
      nearAgents.length = 0;
      const nowMs = Date.now();
      for (const [aid, exp] of hiddenAgents) { // (one that left the sim comes back when its vehicle here is gone: never two of it)
        if (nowMs < exp || car?.id === `ai_${aid}`) continue;
        const i = parked.findIndex((p) => p.id === `ai_${aid}`);
        if (i >= 0) { if (Math.hypot(parked[i].x - S.px, parked[i].y - S.py) < 60) continue; parked.splice(i, 1); holdParked(); } // (towed away once the player is far off)
        hiddenAgents.delete(aid);
      }
      for (const a of sim.agents) if (!hiddenAgents.has(a.id) && Math.abs(a.x - S.px) < DRAW_R && Math.abs(a.y - S.py) < DRAW_R) nearAgents.push(a);
      S.stream?.detail?.agents(S.px, S.py, Date.now() / 1000, 4, obst, nearAgents, DRAW_R); // C14: the street tiles' own sims off the square
      if (hiddenAgents.size) for (let i = nearAgents.length - 1; i >= 0; i--) if (hiddenAgents.has(nearAgents[i].id)) nearAgents.splice(i, 1); // (the tiles' too)
      stepLooseVehicles(dt);
      if (!car && debris && dt > 0) { // a runner bumps into what is light
        const vx = lastAt ? (S.px - lastAt[0]) / dt : 0, vy = lastAt ? (S.py - lastAt[1]) / dt : 0, v = Math.hypot(vx, vy);
        lastAt = [S.px, S.py];
        if (v > 3.2 && v < 12) bowl({ x: S.px + (vx / v) * 0.35, y: S.py + (vy / v) * 0.35, h: Math.atan2(vy, vx), L: 0.9, W: 0.6 }, vx * 0.6, vy * 0.6, RIDER_KG);
      } else lastAt = null;
      debris?.update(dt, S.px, -S.py, inView);
      S.stats.simMs = (S.stats.simMs || 0) * 0.95 + (performance.now() - c0) * 0.05; // (main-thread traffic ms per frame)
      const parkClean = world.lodTier === "clean" || charQuality() === "clean";
      const parkStep = parkClean ? 90 : 300;
      if (!parkedAt || (Math.hypot(S.px - parkedAt[0], S.py - parkedAt[1]) > parkStep && !S.livingData?.mountSeq)) { // (not under someone getting on one)
        parkedAt = [S.px, S.py];
        parked = planParked(graph, hash(C.id) + Math.round(S.px / 300) * 31 + Math.round(S.py / 300), { near: { x: S.px, y: S.py }, radius: parkClean ? 110 : 260, cap: parkClean ? 48 : 120, ok: (x, y) => !world.block.hit(x, y, 1.2), space: world.space, size: (k) => life?.trueSize?.(`vehicle.${KINDS[k].bike ? "motorbike" : "car"}.${k}`) });
        const trikes = parked.filter((p) => KINDS[p.kind]?.bike);
        if (trikes[0]) Object.assign(trikes[0], { kind: "xichlo", rideable: true });
        if (trikes[1]) Object.assign(trikes[1], { kind: "bagac", rideable: true });
        parked.push(...docked);
        if (mine) parked.push(mine);
        holdParked();
      } // (the player's own bike stays where it was left) // (sized by the catalog, on the ground no trunk, post, shop row or life group holds)
      parkAmbulance();
      drawParked();
      syncHeroTraffic(dt);
    }
    syncPursuitVehicles(dt);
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
        });
        m.persona = p; members.set(w.i, m);
      }
      const ov = npcOverrides?.get(`npc_${w.i}`) || npcOverrides?.get(w.i);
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
        m.x = w.x; m.y = world.surface(w.x, w.y); m.z = -w.y; m.yaw = w.h + Math.PI / 2; m.speed = spd; m.clip = w.clip || null;
        m.living = null; m.priority = false; m.baton = false; m.pose = null;
      }
      ws.push(w);
    }
    life?.update(S.px, S.py, S);
    _crowdAnchor.x = S.px;
    _crowdAnchor.z = -S.py;
    crowd.update(dt, eye, _crowdAnchor);
    S.costLive = (S.costLive || 0) * 0.95 + (performance.now() - c0) * 0.05;
  }
  function releaseHeroEntry(e, maxPool = 16) {
    let pruned = false;
    if (e.rider) {
      e.rider.layer = null;
      if (e.rider.undo) { for (const [o, q, y] of e.rider.undo) { o.quaternion.copy(q); if (y != null) o.position.y = y; } e.rider.undo = null; }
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
  function syncHeroTraffic(dt) {
    if (!world || !vehicleIds().length) return;
    const isClean = world.lodTier === "clean" || charQuality() === "clean";
    const rEnter = isClean ? 22 : 34, rExit = isClean ? 26 : 38, cap = isClean ? 4 : 14, maxPool = isClean ? 4 : 10;
    const cands = [];
    for (const a of nearAgents) {
      if (hiddenAgents.has(a.id) || (a.alpha ?? 1) <= 0.02 || !Number.isFinite(a.x) || !Number.isFinite(a.y)) continue;
      const d = Math.hypot(a.x - S.px, a.y - S.py);
      const keep = heroTraffic.has(a.id) ? d <= rExit : d <= rEnter;
      if (!keep) continue;
      const info = mapTrafficVehicle(a);
      if (!info.heroOk && info.variant === "truck" && info.catalogId) queueCatalogModel(info.catalogId);
      if (!info.heroOk || !vehicleIds().includes(info.kind)) continue;
      cands.push({ a, d, info });
    }
    cands.sort((x, y) => x.d - y.d);
    if (cands.length > cap) cands.length = cap;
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
    for (const { a, info } of cands) {
      const resolvedVis = resolveVisualFor(info.kind, { variant: info.variant, livery: info.livery, seed: a.id, existingCatalogId: info.catalogId });
      const wantVisualId = resolvedVis.visualId;
      let e = heroTraffic.get(a.id);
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
          fallbackKind: info.kind,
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
          const rk = `${info.riderChar}|${info.riderHat || ""}`;
          rider = heroRiderPool.get(rk)?.pop() || character(info.riderChar, { lod: 1, paints: [info.riderShirt, "#2f3a4f"], hat: info.riderHat });
          if (rider) {
            rider.paints(info.riderShirt, "#2f3a4f");
            mount(rider, vehObj);
          }
        }
        vehObj.object.rotation.order = "YXZ";
        vehObj.object.scale.setScalar(1);
        world.scene.add(vehObj.object);
        e = {
          id: a.id, kind: info.kind, visualId: vehObj.catalogId || info.kind, catalogId: resolvedVis.catalogId, variant: info.variant, paint: info.paint,
          livery: vehIdObj.livery, plateSpec: vehIdObj.plateSpec, plate: vehIdObj.plate,
          modelSpec: vehIdObj.modelSpec, modelLabel: vehIdObj.modelLabel,
          riderChar: info.riderChar, riderHat: info.riderHat, riderShirt: info.riderShirt,
          vehObj, rider, prevH: a.h, prevV: a.v || 0, steer: 0, idleLean: 0, pedalPhase: 0,
        };
        heroTraffic.set(a.id, e);
      }
      if (!e.vehObj.object.parent) world.scene.add(e.vehObj.object);
      const gp = vehGround(a.x, a.y, a.h, e.kind, ground, e.visualId);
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
      e.vehObj.setLights?.({ headlights: NIGHT.uLamps.value > 0.05, brake: decel < -1.8 || (spd < 0.25 && dh === 0), turn: Math.abs(e.steer) > 0.14 ? Math.sign(e.steer) : 0, t: Date.now() / 1000 });
      const pedalingBike = e.kind === "bicycle" && !stopped && spd > 0.4;
      if (pedalingBike) e.pedalPhase = ((e.pedalPhase || 0) + (spd / 0.62) * dt) % (Math.PI * 2);
      e.vehObj.update(dt, spd, e.steer, e.kind === "bicycle" ? (pedalingBike ? e.pedalPhase : null) : undefined);
      if (e.rider) {
        e.rider.layer ??= npcLayer(e.rider, rig());
        Object.assign(e.rider.layer.st, { pose: "seat", dt, living: { footDown: stopped, pedalPhase: pedalingBike ? e.pedalPhase : null, vehKind: e.kind, vehSteer: e.steer, vehSpeed: spd } });
        e.rider.update(dt);
      }
      liveTrafficIds.add(a.id);
    }
    if (pruned || paintedCount() > (isClean ? 96 : 220)) prunePaintedCache();
    world.setLiveTrafficIds?.(liveTrafficIds.size ? liveTrafficIds : null);
  }
  function pursuitCrewFor(u) {
    if (u.role === "police_moto") {
      return hasChar("csgt")
        ? { char: "csgt", paints: ["#d6b868", "#d6b868"], hat: resolveProp("hat_csgt", "hat_police") }
        : { char: "police", paints: ["#6b7c4f", "#4f5e3a"], hat: "hat_police" };
    }
    if (u.role === "police_truck") return { char: "police", paints: ["#6b7c4f", "#4f5e3a"], hat: null };
    if (u.variant === "ambulance") return { char: hasChar("nurse") ? "nurse" : "doctor", paints: hasChar("nurse") ? ["#f6f8fa", "#7eaee0"] : ["#f4f6f8", "#2d6a8e"], hat: null };
    return null;
  }
  /** The police's and the ambulance on their way: drawn here, taken like the traffic's (nearAnyVehicle). */
  function serviceVehicles(nowMs = Date.now()) {
    const sw = S.livingData?.world;
    return sw ? [...getPursuitVehicles(sw, nowMs), ...getEmsVehicles(sw, nowMs)] : [];
  }
  function syncPursuitVehicles(dt) {
    if (!world || !vehicleIds().length) return;
    const nowMs = Date.now();
    const list = serviceVehicles(nowMs);
    const keep = new Set();
    for (const u of list) {
      if (!u || !vehicleIds().includes(baseModel(u.kind))) continue;
      keep.add(u.id);
      const resolvedVis = resolveVisualFor(u.kind, { variant: u.variant, livery: u.livery, seed: u.id, existingCatalogId: u.catalogId });
      let e = pursuitEntries.get(u.id);
      if (!e || e.kind !== u.kind || e.variant !== u.variant || e.visualId !== resolvedVis.visualId) {
        if (e) {
          e.rider?.dispose?.();
          e.vehObj?.dispose?.();
          pursuitEntries.delete(u.id);
        }
        const pid = resolveVehIdentity({ id: u.id, kind: u.kind, variant: u.variant, paint: u.paint, livery: u.livery, seed: u.id, catalogId: resolvedVis.catalogId });
        const vehObj = vehicle(resolvedVis.visualId, { fallbackKind: baseModel(u.kind), paint: u.paint, variant: u.variant, livery: pid.livery, plateSpec: pid.plateSpec, modelSpec: pid.modelSpec, beacon: true });
        if (!vehObj) continue;
        vehObj.setKickstand?.(false, true);
        vehObj.object.rotation.order = "YXZ";
        world.scene.add(vehObj.object);
        let rider = null;
        const pursuitCrew = pursuitCrewFor(u);
        if (!u.dismounted && pursuitCrew) {
          rider = character(pursuitCrew.char, { lod: 1, paints: pursuitCrew.paints, hat: pursuitCrew.hat });
          if (rider) mount(rider, vehObj);
        }
        e = { id: u.id, kind: u.kind, visualId: vehObj.catalogId || u.kind, variant: u.variant, vehObj, rider };
        pursuitEntries.set(u.id, e);
      }
      if (u.dismounted && e.rider) {
        e.rider.dispose?.();
        e.rider = null;
      } else if (!u.dismounted && !e.rider) {
        const pursuitCrew = pursuitCrewFor(u);
        if (pursuitCrew) {
          const rider = character(pursuitCrew.char, { lod: 1, paints: pursuitCrew.paints, hat: pursuitCrew.hat });
          if (rider) { mount(rider, e.vehObj); e.rider = rider; }
        }
      }
      const gp = vehGround(u.x, u.y, u.h, u.kind, ground, e.visualId);
      e.vehObj.object.position.set(u.x, gp.y, -u.y);
      e.vehObj.object.rotation.set(-gp.pitch, u.h + Math.PI / 2, (u.lean || 0) + gp.roll);
      e.vehObj.setBeacon(true, nowMs / 1000 + (u.beacon?.phase || 0) * 0.4);
      e.vehObj.setLights?.({ headlights: NIGHT.uLamps.value > 0.05 || u.variant === "police" || u.variant === "ambulance", brake: (u.v || 0) < 0.3, hazard: u.variant === "ambulance", t: nowMs / 1000 });
      e.vehObj.update(dt, u.v || 0, u.steer || 0);
      if (e.rider) {
        e.rider.layer ??= npcLayer(e.rider, rig());
        const stopped = Math.abs(u.v || 0) < 0.45;
        Object.assign(e.rider.layer.st, { pose: "seat", dt, living: { footDown: stopped, vehKind: u.kind, vehSteer: u.steer || 0, vehSpeed: u.v || 0 } });
        e.rider.update(dt);
      }
    }
    for (const [id, e] of pursuitEntries) {
      if (!keep.has(id)) {
        e.rider?.dispose?.();
        e.vehObj?.dispose?.();
        pursuitEntries.delete(id);
      }
    }
  }
  function syncJobPassenger(dt) {
    const job = S.jobs?.getState?.() || null;
    const p = job?.phase === "active" && job?.passenger ? job.passenger : null;
    const vehOk = p && car?.v?.seats?.seat2 && (!job.requireVehicle?.length || job.requireVehicle.includes(car.st.kind));
    if (!vehOk) { clearJobPassenger(); return; }
    const key = `${p.char || "woman"}|${p.hat || ""}|${(p.paints || []).join(",")}`;
    if (!jobPassenger || jobPassenger.key !== key || jobPassenger.mountedCar !== car.v) {
      clearJobPassenger();
      const ch = character(p.char || "woman", { lod: 1, paints: p.paints, hat: p.hat });
      if (!ch) return;
      mount(ch, car.v, "seat2");
      jobPassenger = { key, charObj: ch, mountedCar: car.v };
    }
    jobPassenger.charObj.update(dt);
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
    const obj = vehicle(reqVid, { fallbackKind: car.st.kind, paint: color, variant: car.variant, livery: idObj.livery, plateSpec: idObj.plateSpec, modelSpec: idObj.modelSpec });
    if (!obj) return false;
    obj.setKickstand?.(false, true);
    obj.object.rotation.order = "YXZ";
    world.scene.add(obj.object);
    if (car.riderObj?.userData?.char) mount(car.riderObj.userData.char, obj);
    if (jobPassenger?.charObj && obj.seats?.seat2) {
      mount(jobPassenger.charObj, obj, "seat2");
      jobPassenger.mountedCar = obj;
    }
    car.v.dispose();
    car.v = obj;
    car.visualId = obj.catalogId || car.st.kind;
    stampCarMeta(car, car.st, idObj, car.variant);
    place();
    return true;
  }
  function upsertDynamicNpc(id, spec) {
    if (!crowd || !world) return null;
    const rawChar = spec.char || "man";
    const resolvedChar = resolveChar(rawChar);
    const fellBack = resolvedChar !== rawChar;
    const resolvedHat = fellBack && rawChar === "csgt" ? "hat_police" : resolveProp(spec.hat, spec.hat && /^hat_/.test(spec.hat) ? "hat_cap" : null);
    const resolvedPaints = fellBack && rawChar === "csgt" ? ["#6b7c4f", "#4f5e3a"] : (spec.paints || null);
    const lo = lookOptsFor({ look: hash(String(id)) }, resolvedChar);
    let m = dynamicMembers.get(id);
    if (!m) {
      m = crowd.add({
        char: resolvedChar,
        paints: resolvedPaints,
        skin: spec.skin || lo.skin,
        hat: resolvedHat,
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
      const resolvedVis = resolveVisualFor(p.kind, { variant, livery: p.livery, seed: ph, existingCatalogId: p.visualId && p.visualId !== p.kind ? p.visualId : null });
      const wantVisualId = resolvedVis.visualId;
      if (!p.plateSpec || !p.modelLabel || (resolvedVis.catalogId && isCatalogVehicleReady(resolvedVis.catalogId) && p.modelSpec?.catalogId !== resolvedVis.catalogId)) {
        const idObj = resolveVehIdentity({
          id: p.id, kind: p.kind, variant, paint, livery: p.livery, seed: ph, existingPlateSpec: p.plateSpec, catalogId: resolvedVis.catalogId,
        });
        Object.assign(p, idObj);
      }
      let s = shown.get(p.id);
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
      const gp = vehGround(p.x, p.y, p.h, p.kind, world.surface, s.visualId);
      if (p.fall) gp.y += Math.abs(Math.sin(p.fall)) * (BODY[p.kind]?.[1] || 0.7) * 0.4; // (lying on its side, not in the ground)
      const kickLean = p.fall ? (s.obj.setKickstand?.(false, true), p.fall) : (p.kind === "scooter" || p.kind === "underbone" || p.kind === "bicycle")
        ? (s.obj.setKickstand?.(true, true) ?? 0)
        : 0;
      s.obj.object.rotation.order = "YXZ";
      s.obj.object.scale.setScalar(1);
      s.obj.object.position.set(p.x, gp.y, -p.y); s.obj.object.rotation.set(-gp.pitch, p.h + Math.PI / 2, kickLean + gp.roll);
    }
    if (pruned || paintedCount() > (isClean ? 96 : 220)) prunePaintedCache();
  }

  // --- vehicles ---------------------------------------------------------------------------------------------------------
  const rideables = () => parked.filter((p) => p.rideable || p === mine);
  const nearVehicle = (x, y) => (car ? null : nearestParked(rideables(), x, y, 4.5));
  /** Exact visual + drivable mapping from shared traffic sim agent (preserving paint, variant & rider appearance). */
  function mapTrafficVehicle(agent) {
    const agKind = agent?.kind || 0;
    const agId = agent?.id || 0;
    const id = VEH[agKind]?.id || "scooter";
    const [defPaint, defShirt] = agentPaint(agKind, agId);
    const liv = agentLivery(agKind, agId);
    const carDriverPool = ["office", "office_f", "businessman", "bank_staff", "tech_dev", "engineer", "doctor", "teacher_f", "man", "woman"];
    const carDriver = resolveChar(carDriverPool[Math.abs(agId) % carDriverPool.length]);
    const bikeRiderPool = ["woman", "rider", "man", "office", "office_f", "univ_student", "barista_waiter", "tech_dev", "teacher_f"];
    const bikeRider = resolveChar(bikeRiderPool[Math.abs(agId) % bikeRiderPool.length]);
    const meta = (kind, variant, paint = defPaint, livery = liv?.key || null) => {
      const catalogId = pickCatalogId({ kind, variant, livery, seed: agId });
      const visualId = catalogId && isCatalogVehicleReady(catalogId) ? catalogId : kind;
      const modelSpec = resolveVehicleModel({ kind, variant, paint, livery, seed: agId, id: `ai_${agId}` });
      return { kind, variant, paint, livery: modelSpec.livery, modelLabel: modelSpec.hudLabel, modelSpec, catalogId, visualId };
    };
    if (id === "taxi") return { ...meta("sedan", "taxi", defPaint), riderChar: resolveChar("taxi_driver", carDriver), riderShirt: defShirt, riderHat: null, heroOk: true };
    if (id === "delivery") {
      const isOrange = liv?.key === "courier_orange";
      return {
        ...meta("underbone", "delivery", defPaint),
        riderChar: isOrange ? resolveChar("shipper", "xeom_driver") : "xeom_driver",
        riderShirt: liv?.shirt || (isOrange ? "#e05522" : "#2f8e4a"),
        riderHat: isOrange ? resolveProp("hat_helmet_34", "hat_helmet") : "hat_helmet",
        heroOk: true,
      };
    }
    if (id === "scooter" || id === "escooter") return { ...meta("scooter", id, defPaint, null), riderChar: bikeRider, riderShirt: defShirt, riderHat: "hat_helmet", heroOk: true };
    if (id === "underbone" || id === "sport" || id === "cargo") return { ...meta("underbone", id, defPaint, null), riderChar: bikeRider, riderShirt: defShirt, riderHat: "hat_helmet", heroOk: true };
    if (id === "bicycle") return { ...meta("bicycle", id, defPaint, null), riderChar: resolveChar(agId % 3 === 0 ? "student_aodai" : agId % 2 ? "woman" : "man"), riderShirt: defShirt, riderHat: "hat_nonla", heroOk: true };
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
  const mapTrafficKind = (idx) => mapTrafficVehicle({ kind: idx, id: 0 }).kind;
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
      if (d < maxD) {
        const sc = scoreOf(p.x, p.y, d);
        if (sc < bs) { bs = sc; best = { kind: "parked", item: p, vehKind: p.kind, x: p.x, y: p.y }; }
      }
    }
    for (const a of nearAgents) {
      if (Math.abs(a.v || 0) > 6.5) continue;
      const d = Math.hypot(a.x - x, a.y - y);
      if (d < maxD) {
        const sc = scoreOf(a.x, a.y, d);
        if (sc < bs) { bs = sc; best = { kind: "traffic", item: a, vehKind: mapTrafficKind(a.kind), x: a.x, y: a.y }; }
      }
    }
    for (const u of serviceVehicles()) {
      const d = Math.hypot(u.x - x, u.y - y);
      if (Math.abs(u.v || 0) > 6.5 || d >= maxD || !pursuitEntries.has(u.id)) continue;
      const sc = scoreOf(u.x, u.y, d);
      if (sc < bs) { bs = sc; best = { kind: "service", item: u, vehKind: u.kind, x: u.x, y: u.y }; }
    }
    return best;
  }
  /** Get on the parked vehicle / moored boat p (E beside it): → true. me = the player's rigged figure. */
  function getOn(p, me, opts = {}) {
    const c = me?.userData.char;
    if (!c || !p) return false;
    const st = enterParked(parked, p);
    if (!st) return false;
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
  /** Phase 1 of GTA carjacking: freeze/detach exact hero traffic vehicle + seated driver without model or paint swap. */
  function beginHijackTraffic(agent) {
    if (!agent || car || !world) return null;
    hiddenAgents.set(agent.id, Date.now() + 60000);
    const info = mapTrafficVehicle(agent);
    const visualKind = baseModel(info.kind);
    const activeHero = heroTraffic.get(agent.id);
    const useCatalogId = activeHero?.vehObj?.catalogId || (info.catalogId && isCatalogVehicleReady(info.catalogId) ? info.catalogId : null);
    const idObj = resolveVehIdentity({
      id: `ai_${agent.id}`, kind: info.kind, variant: info.variant, paint: info.paint,
      livery: activeHero?.livery ?? info.livery, seed: agent.id, existingPlateSpec: activeHero?.plateSpec,
      catalogId: useCatalogId,
    });
    let vehObj = null, driverChar = null;
    if (activeHero && activeHero.vehObj) {
      heroTraffic.delete(agent.id);
      liveTrafficIds.delete(agent.id);
      world.setLiveTrafficIds?.(liveTrafficIds.size ? liveTrafficIds : null);
      vehObj = activeHero.vehObj;
      driverChar = activeHero.rider;
      if (driverChar) {
        driverChar.layer = null;
        if (driverChar.undo) { for (const [o, q, y] of driverChar.undo) { o.quaternion.copy(q); if (y != null) o.position.y = y; } driverChar.undo = null; }
      }
      vehObj.object.scale.setScalar(1);
    } else {
      const reqVid = useCatalogId || visualKind;
      vehObj = vehicle(reqVid, { fallbackKind: visualKind, paint: info.paint, variant: info.variant, livery: idObj.livery, plateSpec: idObj.plateSpec, modelSpec: idObj.modelSpec });
      if (!vehObj) return null;
      vehObj.object.rotation.order = "YXZ";
      const gp = vehGround(agent.x, agent.y, agent.h, visualKind, ground, vehObj.catalogId || visualKind);
      vehObj.object.position.set(agent.x, gp.y, -agent.y);
      vehObj.object.rotation.set(-gp.pitch, agent.h + Math.PI / 2, gp.roll);
      world.scene.add(vehObj.object);
      if (info.riderChar) {
        driverChar = character(info.riderChar, { lod: 1, paints: [info.riderShirt, "#2f3a4f"], hat: info.riderHat });
        if (driverChar) { mount(driverChar, vehObj); driverChar.update(0); }
      }
    }
    if (!KINDS[info.kind]?.bike) vehObj.setDoorOpen?.("driver", 1);
    vehObj.object.rotation.z = 0;
    return {
      id: agent.id,
      agent: { ...agent }, // (the street tiles' agents are reused objects: detail/draw.js)
      vehObj,
      driverChar,
      kind: info.kind,
      visualKind: vehObj.catalogId || visualKind,
      paint: info.paint,
      variant: info.variant,
      livery: idObj.livery,
      plateSpec: idObj.plateSpec,
      plate: idObj.plate,
      modelSpec: idObj.modelSpec,
      modelLabel: idObj.modelLabel,
      riderChar: info.riderChar || "man",
      riderPaints: [info.riderShirt, "#2f3a4f"],
      riderHat: info.riderHat,
      x: agent.x,
      y: agent.y,
      h: agent.h,
      v: agent.v || 0,
      isBike: !!KINDS[info.kind]?.bike,
      canceled: false,
    };
  }
  /** Phase 1 for a police vehicle or the ambulance u (serviceVehicles): the one drawn, with its crew if still aboard. */
  function beginHijackService(u) {
    const e = pursuitEntries.get(u?.id);
    if (!e || car || !world) return null;
    pursuitEntries.delete(u.id);
    const { vehObj, rider } = e, crew = pursuitCrewFor(u), catalogId = vehObj.catalogId;
    const idObj = resolveVehIdentity({ id: u.id, kind: u.kind, variant: u.variant, paint: u.paint, livery: u.livery, seed: u.id, catalogId, existingPlateSpec: vehObj.plate });
    if (rider) { rider.layer = null; if (rider.undo) { for (const [o, q, y] of rider.undo) { o.quaternion.copy(q); if (y != null) o.position.y = y; } rider.undo = null; } }
    const isBike = !!KINDS[u.kind]?.bike;
    if (!isBike) vehObj.setDoorOpen?.("driver", 1);
    vehObj.object.rotation.z = 0;
    return { ...idObj, service: true, id: u.id, agent: { ...u }, vehObj, driverChar: rider, kind: u.kind, visualKind: catalogId || baseModel(u.kind), paint: u.paint, variant: u.variant,
      riderChar: crew?.char || "man", riderPaints: crew?.paints || ["#6b7c4f", "#4f5e3a"], riderHat: crew?.hat || null, x: u.x, y: u.y, h: u.h, v: u.v || 0, isBike, canceled: false };
  }
  /** Phase 2: yank driver out onto the street and hand over their exact appearance for a dynamic Crowd NPC. */
  function ejectStagedDriver(staged) {
    if (!staged) return null;
    if (staged.driverChar) {
      staged.driverChar.dispose?.();
      staged.driverChar = null;
    }
    const sideDist = staged.isBike ? 0.95 : 1.35;
    const ex = staged.x + Math.sin(staged.h) * sideDist;
    const ey = staged.y - Math.cos(staged.h) * sideDist;
    return {
      x: ex,
      y: ey,
      yaw: staged.h + Math.PI / 2,
      char: staged.riderChar,
      paints: staged.riderPaints,
      hat: staged.riderHat,
    };
  }
  /** Phase 3: mount player onto the exact staged vehicle with zero swap or reset. */
  function completeHijackMount(staged, me, opts = {}) {
    if (!staged || staged.canceled || !me?.userData?.char || car) {
      cancelHijack(staged);
      return null;
    }
    if (staged.driverChar) ejectStagedDriver(staged);
    const st = attachLivingState(createVehicle(staged.kind, staged.x, staged.y, staged.h));
    st.v = 0;
    mount(me.userData.char, staged.vehObj, "seat", opts.mountFade ?? 0.2);
    staged.vehObj.setDoorOpen?.("driver", 0);
    staged.vehObj.setKickstand?.(false, false);
    me.userData.seated = true;
    car = {
      st, v: staged.vehObj, visualId: staged.vehObj.catalogId || staged.visualKind, riderObj: me, mine: false, rideable: true, docked: false, living: opts.living !== false,
      id: staged.service ? staged.id : `ai_${staged.id}`, paint: staged.paint, variant: staged.variant, siren: !!staged.service,
    };
    stampCarMeta(car, st, staged, staged.variant);
    place();
    return { car, kind: staged.kind, agent: staged.agent };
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
  function cancelHijack(staged) {
    if (!staged || staged.canceled) return;
    staged.canceled = true;
    staged.driverChar?.dispose?.();
    staged.vehObj?.dispose?.();
    staged.driverChar = null;
  }
  /** Immediate traffic hijack helper wrapping begin + eject + mount (preserves exact paint & variant). */
  function hijackTraffic(agent, me) {
    const staged = beginHijackTraffic(agent);
    if (!staged) return null;
    const drv = ejectStagedDriver(staged);
    const mounted = completeHijackMount(staged, me, { living: true });
    return mounted ? { ...mounted, driver: drv } : null;
  }
  /** What takes the ground someone gets off onto: a building, water, a thing, another vehicle, a person. */
  const footHit = (dry) => (x, y, r) => world.block.hit(x, y, r) || !!world.solid?.(x, y, r) || (dry && !!world.space?.wet?.(x, y));
  /** Eject or bail out from the current vehicle at ANY speed (keeps damaged vehicle parked on the street). */
  function eject(me) {
    if (!car) return null;
    const st = car.st, vid = car.id, wasMine = car.mine;
    const isBoat = !!KINDS[st.kind]?.watercraft;
    const w = (KINDS[st.kind]?.r || 1) * 0.6 + 0.9;
    const hitFn = footHit(isBoat);
    let ex = st.x, ey = st.y;
    for (const [ox, oy] of [[0.5, w], [0.5, -w], [-(BODY[st.kind]?.[0] || 4) / 2 - 0.6, 0], [0, 0]]) {
      const cx = st.x + Math.cos(st.h) * ox - Math.sin(st.h) * oy;
      const cy = st.y + Math.sin(st.h) * ox + Math.cos(st.h) * oy;
      if (!hitFn || !hitFn(cx, cy, 0.4)) { ex = cx; ey = cy; break; }
    }
    const pk = {
      id: wasMine ? "mine" : vid, kind: st.kind, visualId: car.visualId || st.kind, x: st.x, y: st.y, h: st.h,
      mine: wasMine, rideable: car.rideable, docked: car.docked, health: st.health,
      paint: car.paint, variant: car.variant, livery: car.livery,
      plate: car.plate, plateSpec: car.plateSpec, modelLabel: car.modelLabel, modelSpec: car.modelSpec,
    };
    const left = Math.hypot(st.vx || 0, st.vy || 0);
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
    car = null;
    world.setRide?.(null);
    drawParked();
    return { x: ex, y: ey, yaw: toYaw(st.h), st, parkedEntry: pk };
  }
  /** B (owner 2026-12-06): the player's own bicycle, parked beside them at (x, y) facing yaw (the walking code's), on
   *  ground nothing holds (beside, else the other side, else ahead); a second call brings it again. → the parked
   *  entry, or null (on a vehicle, or no free ground near). */
  function callBike(x, y, yaw) {
    if (car) return null;
    if (mine) {
      parked.splice(parked.indexOf(mine), 1);
      const s = shown.get(mine.id);
      if (s) {
        s.obj.object.removeFromParent();
        const pk = `${s.visualId || s.kind}|${s.variant || ""}|${s.paint || ""}`;
        putPool(pools, pk, s.obj, 10);
        shown.delete(mine.id);
      }
      mine = null;
      holdParked();
    }
    const rx = Math.cos(yaw), ry = -Math.sin(yaw), fx = Math.sin(yaw), fy = Math.cos(yaw);
    for (const [a, b] of [[1.3, 0], [-1.3, 0], [0, 2], [1.3, 1.5], [-1.3, 1.5]]) {
      const px = x + rx * a + fx * b, py = y + ry * a + fy * b;
      if (world.block.hit(px, py, 0.7) || world.solid?.(px, py, 0.6)) continue;
      mine = { id: "mine", kind: "bicycle", x: px, y: py, h: Math.PI / 2 - yaw, mine: true };
      parked.push(mine);
      holdParked();
      drawParked();
      return mine;
    }
    return null;
  }
  /** The player's own bicycle where it stands (null: none called, or being ridden). */
  const myBike = () => mine;
  /** Get off (E, only when nearly stopped): → {x, y, yaw} or null (still moving). */
  function getOff(me) {
    if (!car) return null;
    const st = car.st, isBoat = !!KINDS[st.kind].watercraft;
    const out = exitParked(parked, st, footHit(isBoat)); // (never into a tree, another vehicle or a passer-by)
    if (!out) return null;
    const parkedEntry = parked[parked.length - 1];
    Object.assign(parkedEntry, {
      visualId: car.visualId || st.kind,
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
    car = null;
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
  function vehGround(x, y, h, kind, groundFn, visualId = null) {
    const K = KINDS[kind];
    if (K?.watercraft) return { y: world.water?.(x, y) ?? groundFn(x, y), pitch: 0, roll: 0 };
    const cs = visualId && visualId !== kind ? catalogSpec(visualId) : null;
    const defHl = kind === "bicycle" ? 0.59 : K?.bike ? 0.58 : kind === "bus" ? 3.25 : (kind === "xichlo" || kind === "bagac") ? 0.82 : kind === "suv" ? 1.47 : 1.38;
    const defHw = K?.bike ? 0.12 : kind === "bus" ? 0.96 : (kind === "xichlo" || kind === "bagac") ? 0.48 : kind === "suv" ? 0.78 : 0.73;
    const hl = cs?.wheelbase ? Math.max(0.48, Math.min(3.3, cs.wheelbase * 0.5)) : defHl;
    const hw = K?.bike ? 0.12 : (cs?.dims_m?.[1] ? Math.max(0.35, Math.min(1.05, cs.dims_m[1] * 0.39)) : defHw);
    const ch = Math.cos(h), sh = Math.sin(h);
    const yc = groundFn(x, y);
    const clampS = (v) => Math.max(yc - 0.18, Math.min(yc + 0.30, v));
    if (K?.bike) {
      const yf = clampS(groundFn(x + ch * hl, y + sh * hl));
      const yr = clampS(groundFn(x - ch * hl, y - sh * hl));
      const pitch = Math.max(-0.32, Math.min(0.32, Math.atan2(yf - yr, 2 * hl)));
      return { y: Math.max(yc, (yf + yr) * 0.5), pitch, roll: 0 };
    }
    const yfl = clampS(groundFn(x + ch * hl - sh * hw, y + sh * hl + ch * hw));
    const yfr = clampS(groundFn(x + ch * hl + sh * hw, y + sh * hl - ch * hw));
    const yrl = clampS(groundFn(x - ch * hl - sh * hw, y - sh * hl + ch * hw));
    const yrr = clampS(groundFn(x - ch * hl + sh * hw, y - sh * hl - ch * hw));
    const pitch = Math.max(-0.32, Math.min(0.32, Math.atan2((yfl + yfr - yrl - yrr) * 0.5, 2 * hl)));
    const roll = Math.max(-0.24, Math.min(0.24, Math.atan2((yfl + yrl - yfr - yrr) * 0.5, 2 * hw)));
    return { y: Math.max(yc, (yfl + yfr + yrl + yrr) * 0.25), pitch, roll };
  }
  function place(gy) {
    const st = car.st, o = car.v.object, K = KINDS[st.kind], dyn = st.dyn;
    ride.x = st.x; ride.y = st.y; ride.h = st.h; world.setRide?.(ride);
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
  /** Each parked vehicle holds the ground under it (the player on foot and the walkers go round it), moved or not. */
  function holdParked() {
    world?.space?.occ?.set("parked", parked.filter((p) => !p.loose && BODY[p.kind] && !KINDS[p.kind]?.watercraft).flatMap((p) => bodyDiscs(p.x, p.y, p.h, BODY[p.kind][1], BODY[p.kind][0])));
  }
  /** What stands in the traffic's way: the vehicles knocked over or left in the road (the kerb's own rows, planParked's
   *  p<n>, stand clear of the lanes) → the sim's obstacles [{x, y, v, r, pass}]: at rest the traffic goes round them where
   *  there is room (core/pass.js). */
  const strays = () => parked.filter((p) => (p.vx != null || !/^p\d/.test(p.id)) && BODY[p.kind] && !KINDS[p.kind]?.watercraft && Math.abs(p.x - S.px) < DRAW_R && Math.abs(p.y - S.py) < DRAW_R)
    .flatMap((p) => bodyDiscs(p.x, p.y, p.h, BODY[p.kind][1], BODY[p.kind][0], true).map(([x, y, r]) => ({ x, y, v: 0, r, pass: !p.loose })));
  /** The vehicles knocked away or left moving (crash.js stepLoose) slide on until they rest, stopped by the walls and by
   *  the other vehicles. */
  const _seen = new Vector3();
  const inView = (p) => { _seen.copy(p).project(world.camera); return _seen.z < 1 && Math.abs(_seen.x) < 1.1 && Math.abs(_seen.y) < 1.1; };
  function stepLooseVehicles(dt) {
    let settled = false;
    for (const p of parked) {
      if (!p.loose) continue;
      if (Math.hypot(p.vx, p.vy) > 1.5 && BODY[p.kind]) { const k = bowl({ x: p.x, y: p.y, h: p.h, L: BODY[p.kind][0] + 0.2, W: BODY[p.kind][1] + 0.2 }, p.vx, p.vy, massOf(p.kind)); p.vx *= k; p.vy *= k; }
      stepLoose(p, dt, (x, y, r) => world.solidStill(x, y, r) || vehicleAt(x, y, r, 0, p.x, p.y, p.id));
      if (!p.loose) settled = true;
    }
    if (settled) holdParked();
  }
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
    return world.solidStill(x, y, r, own, z, true) || !!vehicleAt(x, y, r, z, fx, fy);
  }
  /** The vehicle a "struck" event names takes its share of the blow: a parked one slides (and falls), a traffic one
   *  leaves the sim and becomes such a body, its rider thrown or its driver getting out (event {type: "knocked", …}). */
  function knock(e, ev) {
    const o = e.other;
    if (o.p) {
      if (e.dv < 0.15) { o.p.x = o.x; o.p.y = o.y; return; }
      Object.assign(o.p, { x: o.x, y: o.y });
      setLoose(o.p, e.vx, e.vy, e.w, e.dv);
      dentOther(o.p, e);
      return;
    }
    const a = o.a, info = o.info, v0x = Math.cos(a.h) * (a.v || 0), v0y = Math.sin(a.h) * (a.v || 0);
    hiddenAgents.set(a.id, Date.now() + 90000);
    const i = nearAgents.indexOf(a);
    if (i >= 0) nearAgents.splice(i, 1);
    const hero = heroTraffic.get(a.id), id = `ai_${a.id}`, isBike = VEH[a.kind].cls === "bike";
    const pk = { id, kind: info.kind, x: o.x, y: o.y, h: a.h, rideable: true, paint: info.paint, variant: info.variant, livery: hero?.livery ?? info.livery, plateSpec: hero?.plateSpec, modelSpec: hero?.modelSpec, modelLabel: hero?.modelLabel, visualId: hero?.visualId || info.visualId };
    if (hero) { // (the very model that drove there: no swap)
      heroTraffic.delete(a.id); liveTrafficIds.delete(a.id);
      world.setLiveTrafficIds?.(liveTrafficIds.size ? liveTrafficIds : null);
      hero.rider?.dispose?.();
      shown.set(id, { obj: hero.vehObj, kind: pk.kind, visualId: hero.visualId, paint: pk.paint, variant: pk.variant });
    }
    setLoose(pk, e.vx, e.vy, e.w, e.dv);
    parked.push(pk);
    dentOther(pk, e);
    const [rx, ry] = riderThrow(v0x, v0y, e.vx - v0x, e.vy - v0y);
    ev.push({ type: "knocked", id, agentId: a.id, kind: info.kind, isBike, x: pk.x, y: pk.y, h: pk.h, vx: rx, vy: ry, speed: e.speed, char: info.riderChar || "man", paints: [info.riderShirt, "#2f3a4f"], hat: info.riderHat });
  }
  /** Durability a vehicle of m kg loses to one of mo kg met at v m/s (as damage.js resolveVehicleImpact), never down to burning. */
  const wearOut = (h, v, m, mo) => applyVehicleDamage(h, Math.min(h.hp - h.maxHp * 0.35, Math.max(0, (v - 1.8) * 3.1 * (mo / (m + mo)))), Date.now());
  /** The blow of a "struck" event on the vehicle it names (pk: parked, or just out of the traffic). */
  function dentOther(pk, e) {
    if (!e.at || !BODY[pk.kind] || KINDS[pk.kind]?.watercraft) return;
    const h = (pk.health ||= createVehicleHealth(pk.kind)), { px, py, nx, ny } = e.at;
    wearOut(h, e.speed, e.mo, e.m); // (it never burns untended: an empty one is no bomb)
    if (addHit(h, pk, { px, py, nx: -nx, ny: -ny, v: ownSpeed(e.speed, e.mo, e.m) })) splinter(px, py, 0.6, pk.vx, pk.vy, h);
    if (pk.fallTo && !h.dents?.laid) { layDown(h, pk); (h.dents ||= { rev: 0, hits: [], lamps: {}, glass: {}, lost: {} }).laid = true; }
  }
  /** What the ridden vehicle's own blows of this step leave on it. */
  function dentOwn(ev, still) {
    const st = car.st, h = st.health;
    if (!h || KINDS[st.kind].watercraft) return;
    for (const e of ev) {
      let hit = null;
      if (e.type === "impact" && e.at) hit = { ...e.at, v: ownSpeed(e.speed, e.m, e.mo) };
      else if (e.type === "bump" && e.with === "building" && (e.wnx || e.wny)) {
        const c = wallContact(st, e.wnx, e.wny), open = (k) => !still(c.px - e.wnx * 0.5 - e.wny * k, c.py - e.wny * 0.5 + e.wnx * k, 0.15);
        hit = { ...c, v: Math.max(e.normalSpeed, Math.min(1.4, (e.tangentialSpeed || 0) * 0.3)), narrow: open(0.9) && open(-0.9) };
      }
      if (hit && addHit(h, st, hit)) splinter(hit.px, hit.py, 0.6, st.vx, st.vy, h);
    }
    shed(car.v, h, st);
  }
  /** Splinters where glass or a lamp has just gone. */
  function splinter(x, y, z, vx = 0, vy = 0, h) {
    const d = h.dents, n = Object.values(d.glass).filter((q) => q === 2).length * 3 + Object.values(d.lamps).filter(Boolean).length;
    if (n > (d.shed || 0)) debris?.burst(x, world.surface(x, y) + z + (n - (d.shed || 0) > 2 ? 0.4 : 0), -y, vx, -vy, Math.min(60, (n - (d.shed || 0)) * 14));
    d.shed = Math.max(n, d.shed || 0);
  }
  /** Street things in the way of a body b {x, y, h, L, W} of M kg moving at (vx, vy): over they go. → the share of its speed it keeps. */
  function bowl(b, vx, vy, M, own = null) {
    const v = Math.hypot(vx, vy); let k = 1;
    for (const t of debris ? world.loosen?.(b, v) || [] : []) {
      const T = THINGS[t.name], x = t.x, y = -t.z;
      if (T.bike) { // (a shop's parked motorbike: from now on a vehicle of its own, on its side)
        const h = Math.PI / -2 + t.yaw, p = { id: `row_${Math.round(x * 20)}_${Math.round(y * 20)}`, kind: T.bike, x, y, h, rideable: true, paint: `#${new Color(...t.pa).getHexString()}` };
        const n = Math.hypot(x - b.x, y - b.y) || 1, e = (1.15 * M) / (M + T.kg), nx = (x - b.x) / n, ny = (y - b.y) / n;
        parked.push(setLoose(p, vx * e + nx * 0.6, vy * e + ny * 0.6, 1.5 * Math.sign(Math.sin(h) * vx - Math.cos(h) * vy || 1), Math.max(1.2, v)));
        dentOther(p, { at: { px: x - nx * 0.35, py: y - ny * 0.35, nx: -nx, ny: -ny }, speed: v, m: M, mo: T.kg });
      } else throwThing(debris, t, vx, vy);
      k *= M / (M + T.kg);
      if (own?.health && T.kg > 20) { const sp = v || 1; wearOut(own.health, v, M, T.kg); if (addHit(own.health, own, { px: x - (vx / sp) * 0.1, py: y - (vy / sp) * 0.1, nx: -vx / sp, ny: -vy / sp, v: ownSpeed(v, M, T.kg), narrow: !!T.post })) splinter(x, y, 0.6, vx, vy, own.health); }
      S.sound?.cue?.(T.kg > 20 && v > 5 ? "crash" : "kick");
    }
    return k;
  }
  /** A hat or helmet that came off a head at (x, y, z m up) flying at (vx, vy): → false when it is no hat the game has. */
  function dropHat(id, x, y, z, vx, vy) {
    const mesh = debris && id && looseProp(id);
    if (!mesh) return false;
    mesh.name = "_loose_hat"; mesh.position.set(x, world.surface(x, y) + z, -y); mesh.visible = true;
    debris.add({ mesh, own: false, kind: /helmet/.test(id) ? "helmet" : "hat", mu: 0.35, v: new Vector3(vx * 0.8, 2.6, -vy * 0.8), w: new Vector3(-vy * 1.5, 2, -vx * 1.5) });
    return true;
  }
  /** Draw a vehicle's damage; what came off it goes on its way beside it. body: {vx, vy, x, y}. */
  function shed(v, h, body) {
    for (const q of v.setDamage?.(h) || []) {
      const mesh = q.object, { x, z } = mesh.position, out = Math.sign(x || 1);
      if (!debris) { if (q.own) mesh.geometry.dispose(); continue; }
      const hold = q.own && v.catalogId ? acquireCatalogVehicle(v.catalogId) : null; // (its picture stays while the piece lies there)
      mesh.name = `_loose_${q.part}`; v.object.localToWorld(mesh.position); mesh.quaternion.premultiply(v.object.quaternion);
      const s = Math.sin(v.object.rotation.y), c = Math.cos(v.object.rotation.y), side = q.part === "mirror" ? 1.6 * out : 0.4 * out, on = q.part === "mirror" ? 0 : Math.sign(z) * 0.8; // (model +x, +z in the scene: (c, −s), (s, c))
      debris.add({ mesh, own: q.own, release: () => hold?.release(), kind: q.part, v: new Vector3((body.vx || 0) * 0.7 + c * side + s * on, 1.4, -(body.vy || 0) * 0.7 - s * side + c * on), w: new Vector3(4 * out * c, 2 * out, 3 * s + 1) });
    }
  }
  /** The strollers of the life groups the ridden vehicle runs into (the walkers': social/bubble.js). */
  function strikePeople(ev) {
    const st = car.st, [L, W] = BODY[st.kind] || BODY.sedan, box = { x: st.x, y: st.y, h: st.h, L, W };
    for (const q of life.strike((x, y) => Math.abs(x - st.x) < 9 && Math.abs(y - st.y) < 9 && boxDist(box, x, y) < 0.25)) {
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
    const still = (x, y, r) => world.solidStill(x, y, r, own, 0, isBoat);
    // its nose and tail reach no wall either (an end already in one, after a turn, does not hold it)
    const f0 = E > 0.2 && still(st0.x + c, st0.y + s, W2), b0 = E > 0.2 && still(st0.x - c, st0.y - s, W2);
    const slow = Math.abs(st0.v || 0) < PUSH_V, folk = (x, y, r, fx, fy) => slow && !isBoat && !!world.bodyAt?.(x, y, r, fx, fy); // (creeping, it stops at people; faster, it hits them: strikePeople, social/bubble.js)
    const ends = (x, y) => E > 0.2 && ((!f0 && still(x + c, y + s, W2)) || (!b0 && still(x - c, y - s, W2)) || folk(x + c, y + s, W2, st0.x + c, st0.y + s) || folk(x - c, y - s, W2, st0.x - c, st0.y - s));
    const near = (q, r) => Math.abs(q.x - st0.x) < r && Math.abs(q.y - st0.y) < r;
    const others = isBoat
      ? parked.filter((p) => KINDS[p.kind]?.watercraft).slice(0, 60).map((p) => ({ id: p.id, kind: p.kind, x: p.x, y: p.y, r: KINDS[p.kind]?.r || 1, mass: VEHICLE_SPECS[p.kind]?.mass || 350, v: 0 }))
      : [
          ...parked.filter((p) => !KINDS[p.kind]?.watercraft && near(p, 25)).map((p) => ({ id: p.id, kind: p.kind, x: p.x, y: p.y, h: p.h, L: BODY[p.kind]?.[0], W: BODY[p.kind]?.[1], mass: massOf(p.kind), vx: p.vx || 0, vy: p.vy || 0, w: p.w || 0, movable: true, down: !!p.fall, p })),
          ...nearAgents.filter((a) => near(a, 25) && (a.alpha ?? 1) >= 0.5).map((a) => {
            const V = VEH[a.kind], info = mapTrafficVehicle(a);
            return { id: `t_${a.id}`, kind: info.kind, x: a.x, y: a.y, h: a.h, L: a.len || V.lenM, W: (a.w || V.wM) * 0.92, mass: massOf(info.kind, V.id), v: a.v || 0, movable: info.heroOk, minHit: V.cls === "bike" ? 0.8 : 2.5, a, info };
          }),
        ];
    const water = opts.water ?? (isBoat ? ((x, y) => (world.space?.wet?.(x, y) ?? (world.water?.(x, y) != null))) : null);
    const stepFn = car.living ? stepLivingVehicle : stepVehicle;
    if (car.living && !isBoat && Math.abs(car.st.v) > 1) { // (before the step: what gives way is no wall)
      const q = car.st, [bl, bw] = BODY[q.kind], ahead = Math.abs(q.v) * dt + 0.25, c = Math.cos(q.h), s = Math.sin(q.h), f = Math.sign(q.v) * ahead / 2;
      const k = bowl({ x: q.x + c * f, y: q.y + s * f, h: q.h, L: bl + ahead, W: Math.max(bw, KINDS[q.kind].r * 1.2) + 0.1 }, q.vx || c * q.v, q.vy || s * q.v, massOf(q.kind) + (KINDS[q.kind].bike ? RIDER_KG : 0), q);
      if (k < 1) { q.v *= k; q.vx *= k; q.vy *= k; q._syncV = q.v; }
    }
    const ev = stepFn(car.st, input, dt, {
      graph: isBoat || opts.free ? null : off ? { near: (x, y, d) => graph.near(x, y, d) || S.stream.detail.nearRoad(x, y, d) } : graph,
      water,
      hit: opts.hit ?? ((x, y, r) => still(x, y, Math.min(r, W2)) || folk(x, y, W2, st0.x, st0.y) || ends(x, y)),
      others,
      now: opts.now || Date.now(),
    });
    for (const e of ev.filter((q) => q.type === "struck")) knock(e, ev);
    if (car.living) dentOwn(ev, still);
    if (Math.abs(car.st.v) > 1.5 && BODY[car.st.kind]) debris?.kick({ x: car.st.x, y: car.st.y, h: car.st.h, L: BODY[car.st.kind][0], W: BODY[car.st.kind][1], v: car.st.v });
    if (!isBoat && Math.abs(car.st.v) >= PUSH_V && life?.strike) strikePeople(ev);
    place();
    const st = car.st, tNow = performance.now() / 1000;
    const isBrake = !!(st.braking || (input && (input.brake > 0.1 || input.handbrake)));
    const turnSig = st.turnSignal ?? (Math.abs(st.steer) > 0.12 ? -Math.sign(st.steer) : 0); // (+ left)
    car.v.setLights?.({ headlights: NIGHT.uLamps.value > 0.05, brake: isBrake, turn: turnSig, t: tNow, isPlayer: true });
    if (!isBoat && world.vfx) {
      const spd = Math.abs(st.v || 0), isTwo = !!KINDS[st.kind]?.bike;
      const gx = st.x, gy = st.y, gz = world.surface(gx, gy);
      const ch = Math.cos(st.h), sh = Math.sin(st.h);
      if (RAINU.uWet.value > 0.15 && spd > 4.5 && tNow - (car._lastSpray || 0) >= 0.045) {
        car._lastSpray = tNow;
        const rx = gx - ch * 0.65, ry = gy - sh * 0.65;
        world.vfx.spawnSpray(rx, gz + 0.18, -ry, -ch * spd * 0.25, 1.3 + spd * 0.08, sh * spd * 0.25, isTwo ? 0.32 : 0.48);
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
    init, onWorld, drop, prefetchVehicles, figure, frame, nearVehicle, nearAnyVehicle, mapTrafficKind, mapTrafficVehicle, getOn,
    beginHijackTraffic, beginHijackService, hasSiren, toggleSiren, ejectStagedDriver, completeHijackMount, cancelHijack, hijackTraffic,
    eject, bodySolid, hitPerson, callBike, myBike, getOff, remount, repaintCar, drive, setQuality,
    upsertDynamicNpc, removeDynamicNpc, catalogStats,
    setNpcOverrides(m) { npcOverrides = m; },
    setExtraObstacles(fn) { extraObstaclesFn = fn; },
    get car() { return car; }, get parked() { return parked; }, get nearAgents() { return nearAgents; },
    get members() { return members; }, get sim() { return sim; }, get graph() { return graph; }, get crowd() { return crowd; },
    dropHat, get life() { return life; }, get debris() { return debris; }, stats: () => ({ agents: sim?.agents.length || 0, parked: parked.length, members: members.size, skinned: crowd?.live || 0 }),
  };
}

export { createVehicle };
