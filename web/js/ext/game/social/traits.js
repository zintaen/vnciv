// Social traits, Vietnamese street archetypes, and 24h/weather activity schedules.
// Complements (never modifies) npc/persona.js. Pure JS (no DOM / three.js).
import { rngStr } from "../../../core/util.js";

export const ROLES = Object.freeze([
  "xe_om", "tra_da", "bao_ve", "thanh_nien", "hoc_sinh", "cong_nhan",
  "du_khach", "cong_an", "dan_phong", "cu_gia", "hang_rong", "van_phong",
]);
const CIVILIAN_ROLES = ROLES.filter((r) => r !== "cong_an" && r !== "dan_phong");

const JOB_ROLE_MAP = {
  pupil: "hoc_sinh",
  student: "thanh_nien",
  retired: "cu_gia",
  factory: "cong_nhan",
  office: "van_phong",
  trader: "hang_rong",
  worker: "xe_om",
};

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/**
 * Derive a deterministic Vietnamese social profile from an existing persona (or seed string).
 * Holds 5 personality axes (0..1): bravery, temper, curiosity, lawfulness, friendliness.
 */
export function deriveSocialProfile(personaOrSeed, { region = "north", roleOverride = null } = {}) {
  const isObj = personaOrSeed && typeof personaOrSeed === "object";
  const key = isObj ? (personaOrSeed.id || personaOrSeed.key || "anon") : String(personaOrSeed || "anon");
  const r = rngStr(`social:${key}`);

  let role = roleOverride && ROLES.includes(roleOverride) ? roleOverride : null;
  if (!role && isObj && personaOrSeed.job && JOB_ROLE_MAP[personaOrSeed.job]) {
    role = r() < 0.72 ? JOB_ROLE_MAP[personaOrSeed.job] : CIVILIAN_ROLES[Math.floor(r() * CIVILIAN_ROLES.length)];
  }
  if (!role) role = CIVILIAN_ROLES[Math.floor(r() * CIVILIAN_ROLES.length)];

  let bravery = 0.2 + r() * 0.65;
  let temper = 0.15 + r() * 0.7;
  let curiosity = 0.25 + r() * 0.7;
  let lawfulness = 0.25 + r() * 0.65;
  let friendliness = 0.3 + r() * 0.6;

  // Bias traits naturally by persona temperament and street role
  if (role === "cong_an" || role === "dan_phong" || role === "bao_ve") {
    bravery = clamp01(bravery + 0.35);
    lawfulness = clamp01(lawfulness + 0.4);
  } else if (role === "thanh_nien" || role === "xe_om") {
    temper = clamp01(temper + 0.18);
    bravery = clamp01(bravery + 0.15);
  } else if (role === "cu_gia") {
    temper = clamp01(temper - 0.18);
    curiosity = clamp01(curiosity + 0.22);
    lawfulness = clamp01(lawfulness + 0.18);
  } else if (role === "hoc_sinh") {
    bravery = clamp01(bravery - 0.2);
    curiosity = clamp01(curiosity + 0.25);
  } else if (role === "tra_da" || role === "hang_rong") {
    curiosity = clamp01(curiosity + 0.2);
    friendliness = clamp01(friendliness + 0.22);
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
    isOfficer: role === "cong_an" || role === "dan_phong",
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
    hasHelmet: role === "xe_om" || role === "cong_an" || r() < 0.45,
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

  if (h >= 5.5 && h < 7.5) {
    activity = profile.role === "cu_gia" || profile.traits.friendliness > 0.65
      ? "morning_exercise"
      : "breakfast_coffee";
    speedScale *= 0.95;
  } else if (h >= 7.5 && h < 17.0) {
    if (profile.isOfficer || profile.isSecurity) activity = "patrol";
    else if (profile.role === "tra_da" || profile.role === "hang_rong") activity = "vend_stall";
    else if (profile.role === "hoc_sinh") activity = "school";
    else activity = "work_commute";
    impatience = 0.45;
  } else if (h >= 17.0 && h < 19.0) {
    activity = "rush_hour";
    speedScale *= 1.15;
    impatience = 0.8;
  } else if (h >= 19.0 && h < 22.5) {
    activity = "evening_hangout";
    speedScale *= 0.85;
    impatience = 0.2;
  } else {
    activity = "head_home";
    speedScale *= 1.1;
    impatience = 0.35;
  }

  return { activity, speedScale, umbrella, raincoat, seekShelter: false, impatience };
}
