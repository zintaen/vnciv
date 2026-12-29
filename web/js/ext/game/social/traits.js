// Social traits, Vietnamese street archetypes, and 24h/weather activity schedules.
// Complements (never modifies) npc/persona.js. Pure JS (no DOM / three.js).
import { rngStr } from "../../../core/util.js";

export const ROLES = Object.freeze([
  "xe_om", "tra_da", "bao_ve", "thanh_nien", "hoc_sinh", "cong_nhan",
  "du_khach", "cong_an", "dan_phong", "cu_gia", "hang_rong", "van_phong",
  "csgt", "linh_cuu_hoa", "y_te", "giao_vien", "sinh_vien", "ky_su",
  "cong_nghe", "tai_chinh", "shipper", "tai_xe", "dau_bep", "pha_che",
  "huong_dan_vien", "lao_cong", "tho_dien", "van_dong_vien", "nong_ngu", "nghe_si",
]);
const OFFICER_ROLES = new Set(["cong_an", "dan_phong", "csgt"]);
const CIVILIAN_ROLES = ROLES.filter((r) => !OFFICER_ROLES.has(r));

export const JOB_ROLE_MAP = Object.freeze({
  // NSO JOBS (npc/persona.js)
  pupil: ["hoc_sinh"],
  student: ["sinh_vien", "thanh_nien", "hoc_sinh", "pha_che", "van_dong_vien"],
  retired: ["cu_gia", "nong_ngu"],
  factory: ["cong_nhan", "tho_dien", "lao_cong", "bao_ve"],
  office: ["van_phong", "cong_nghe", "tai_chinh", "ky_su"],
  trader: ["hang_rong", "tra_da", "pha_che", "dau_bep", "huong_dan_vien"],
  teacher: ["giao_vien", "van_phong"],
  doctor: ["y_te"],
  farmer: ["nong_ngu", "hang_rong"],
  fisher: ["nong_ngu", "dau_bep"],
  homemaker: ["tra_da", "van_dong_vien", "hang_rong", "du_khach", "pha_che"],
  worker: ["xe_om", "shipper", "tai_xe", "ky_su", "tho_dien", "lao_cong", "bao_ve", "linh_cuu_hoa"],
  // Direct character profession aliases
  csgt: ["csgt"],
  police: ["cong_an"],
  firefighter: ["linh_cuu_hoa"],
  soldier: ["bao_ve"],
  militia: ["dan_phong"],
  guard: ["bao_ve"],
  nurse: ["y_te"],
  pharmacist: ["y_te"],
  teacher_f: ["giao_vien"],
  teacher_m: ["giao_vien"],
  school_boy: ["hoc_sinh"],
  student_aodai: ["hoc_sinh"],
  univ_student: ["sinh_vien"],
  businessman: ["tai_chinh"],
  bank_staff: ["tai_chinh"],
  engineer: ["ky_su"],
  tech_dev: ["cong_nghe"],
  electrician: ["tho_dien"],
  mechanic: ["tho_dien"],
  factory_worker: ["cong_nhan"],
  sanitation: ["lao_cong"],
  porter: ["cong_nhan"],
  xeom_driver: ["xe_om"],
  shipper: ["shipper"],
  taxi_driver: ["tai_xe"],
  cyclo_driver: ["tai_xe"],
  chef: ["dau_bep"],
  barista_waiter: ["pha_che"],
  barber_salon: ["nghe_si"],
  tour_guide: ["huong_dan_vien"],
  vendor: ["hang_rong"],
  vendor_ganh: ["hang_rong"],
  farmer_f: ["nong_ngu"],
  fisherman: ["nong_ngu"],
  artisan: ["nghe_si"],
  artist_photographer: ["nghe_si"],
  athlete_jogger: ["van_dong_vien"],
  elder: ["cu_gia"],
  elder_m: ["cu_gia"],
  elder_f: ["cu_gia"],
});

/** The bodies of children and pupils (chars.js, people/faces.js: 10 and 16 years old). */
export const CHILD_BODY = /^(child|school_boy|student_aodai)$/;
/** Not grown up, by any sign there is: the body, the group, the age, else that they go to school. Nobody strikes one, and they never fight (owner's rule). */
const childOf = (p, char, role) => CHILD_BODY.test(char || "") || p?.group === "child" || (Number.isFinite(p?.age) ? p.age < 18 : p?.job === "pupil" || !char && role === "hoc_sinh");
export const isChild = (n) => !!n?.profile?.child || CHILD_BODY.test(n?.char || "");

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/**
 * Derive a deterministic Vietnamese social profile from an existing persona (or seed string).
 * Holds 5 personality axes (0..1): bravery, temper, curiosity, lawfulness, friendliness.
 */
export function deriveSocialProfile(personaOrSeed, { region = "north", roleOverride = null, char = null } = {}) {
  const isObj = personaOrSeed && typeof personaOrSeed === "object";
  const key = isObj ? (personaOrSeed.id || personaOrSeed.key || "anon") : String(personaOrSeed || "anon");
  const r = rngStr(`social:${key}`);

  let role = roleOverride && ROLES.includes(roleOverride) ? roleOverride : null;
  if (!role && isObj && personaOrSeed.job && JOB_ROLE_MAP[personaOrSeed.job]) {
    const mapped = JOB_ROLE_MAP[personaOrSeed.job].filter((x) => !OFFICER_ROLES.has(x));
    const pickMapped = mapped.length ? mapped[Math.floor(r() * mapped.length)] : null;
    role = pickMapped && r() < 0.78 ? pickMapped : CIVILIAN_ROLES[Math.floor(r() * CIVILIAN_ROLES.length)];
  }
  if (!role) role = CIVILIAN_ROLES[Math.floor(r() * CIVILIAN_ROLES.length)];

  const child = childOf(isObj ? personaOrSeed : null, char, role);
  if (child) role = "hoc_sinh"; // (a child at no trade, whatever the seed drew)

  let bravery = 0.2 + r() * 0.65;
  let temper = 0.15 + r() * 0.7;
  let curiosity = 0.25 + r() * 0.7;
  let lawfulness = 0.25 + r() * 0.65;
  let friendliness = 0.3 + r() * 0.6;

  // Bias traits by persona temperament and street role; who is hot-headed or bold is never a matter of the trade (owner's rule)
  if (OFFICER_ROLES.has(role) || role === "bao_ve" || role === "linh_cuu_hoa") {
    if (role !== "linh_cuu_hoa") bravery = clamp01(bravery + 0.35); // (they step in: brain.js)
    lawfulness = clamp01(lawfulness + 0.4);
  } else if (role === "cu_gia") {
    temper = clamp01(temper - 0.18);
    curiosity = clamp01(curiosity + 0.22);
    lawfulness = clamp01(lawfulness + 0.18);
  } else if (role === "hoc_sinh" || role === "sinh_vien") {
    curiosity = clamp01(curiosity + 0.25);
  } else if (role === "tra_da" || role === "hang_rong" || role === "pha_che" || role === "huong_dan_vien" || role === "dau_bep") {
    curiosity = clamp01(curiosity + 0.2);
    friendliness = clamp01(friendliness + 0.24);
  } else if (role === "y_te" || role === "giao_vien") {
    lawfulness = clamp01(lawfulness + 0.22);
    friendliness = clamp01(friendliness + 0.18);
  } else if (role === "ky_su" || role === "cong_nghe" || role === "tai_chinh" || role === "lao_cong" || role === "tho_dien") {
    lawfulness = clamp01(lawfulness + 0.14);
  }

  if (isObj) {
    if (personaOrSeed.temperament === "calm") temper = clamp01(temper - 0.2);
    else if (personaOrSeed.temperament === "talkative" || personaOrSeed.temperament === "witty") {
      friendliness = clamp01(friendliness + 0.15);
      curiosity = clamp01(curiosity + 0.1);
    }
  }

  const resolvedRegion = region === "central" || region === "south" ? region : "north";
  const speech = isObj && personaOrSeed.speech
    ? personaOrSeed.speech
    : ["warm", "brief", "formal", "playful"][Math.floor(r() * 4)];

  return {
    id: key,
    role,
    region: resolvedRegion,
    speech,
    child,
    isOfficer: OFFICER_ROLES.has(role),
    isSecurity: role === "bao_ve",
    traits: {
      bravery: Math.round(bravery * 100) / 100,
      temper: Math.round(temper * 100) / 100,
      curiosity: Math.round(curiosity * 100) / 100,
      lawfulness: Math.round(lawfulness * 100) / 100,
      friendliness: Math.round(friendliness * 100) / 100,
    },
    hasUmbrella: r() < 0.55,
    hasRaincoat: r() < 0.35,
    hasHelmet: role === "xe_om" || role === "shipper" || role === "cong_an" || role === "csgt" || r() < 0.45,
  };
}

/**
 * Compute desired daily activity and weather response from Vietnam wall-clock hour (0..24) and rain intensity (0..1).
 */
export function desiredSchedule(profile, hour = 9, weather = {}) {
  const h = ((hour % 24) + 24) % 24;
  const rain = Math.max(0, Math.min(1, weather.rain || 0));
  const storm = !!weather.storm;
  const heavyRain = storm || rain >= 0.6;
  const lightRain = rain >= 0.25 && !heavyRain;

  const umbrella = (lightRain || heavyRain) && !!profile.hasUmbrella;
  const raincoat = (lightRain || heavyRain) && !umbrella && !!profile.hasRaincoat;
  const seekShelter = (lightRain || heavyRain) && !umbrella && !raincoat && !profile.isOfficer;

  if (seekShelter) {
    return {
      activity: "shelter_rain",
      speedScale: heavyRain ? 1.45 : 1.35,
      umbrella: false,
      raincoat: false,
      seekShelter: true,
      impatience: 0.4,
    };
  }

  let activity = "stroll";
  let speedScale = lightRain || heavyRain ? 1.35 : 1.0;
  let impatience = 0.25;
  const role = profile?.role || "";
  const friendliness = profile?.traits?.friendliness ?? 0.5;

  if (h >= 5.5 && h < 7.5) {
    if (role === "lao_cong") {
      activity = "morning_sweep";
      speedScale *= 0.9;
    } else if (role === "tra_da" || role === "hang_rong" || role === "pha_che" || role === "dau_bep") {
      activity = "vend_stall";
      speedScale *= 0.92;
    } else if (profile.isOfficer || profile.isSecurity || role === "linh_cuu_hoa" || role === "y_te") {
      activity = "patrol";
      speedScale *= 0.98;
    } else if (role === "cu_gia" || role === "van_dong_vien" || friendliness > 0.65) {
      activity = "morning_exercise";
      speedScale *= role === "van_dong_vien" ? 1.2 : 0.95;
    } else {
      activity = "breakfast_coffee";
      speedScale *= 0.95;
    }
  } else if (h >= 7.5 && h < 17.0) {
    if (profile.isOfficer || profile.isSecurity || role === "linh_cuu_hoa") activity = "patrol";
    else if (role === "tra_da" || role === "hang_rong" || role === "pha_che" || role === "dau_bep") activity = "vend_stall";
    else if (role === "hoc_sinh" || role === "sinh_vien" || role === "giao_vien") activity = "school";
    else if (role === "du_khach" || role === "huong_dan_vien") { activity = "sightseeing"; speedScale *= 0.9; }
    else if (role === "shipper" || role === "xe_om" || role === "tai_xe") { activity = "deliver_orders"; speedScale *= 1.1; }
    else if (role === "y_te") activity = "clinic_duty";
    else activity = "work_commute";
    impatience = 0.45;
  } else if (h >= 17.0 && h < 19.0) {
    activity = "rush_hour";
    speedScale *= 1.15;
    impatience = 0.8;
  } else if (h >= 19.0 && h < 22.5) {
    activity = "evening_hangout";
    speedScale *= role === "van_dong_vien" ? 1.1 : 0.85;
    impatience = 0.2;
  } else {
    activity = "head_home";
    speedScale *= 1.1;
    impatience = 0.35;
  }

  return { activity, speedScale, umbrella, raincoat, seekShelter: false, impatience };
}
