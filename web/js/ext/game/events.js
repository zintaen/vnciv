// Shared real-time events of the role-play mode (phase G3), pure: no DOM, no i18n. The presence rooms
// (worker/presence.js) compute them and push them to every player online, at the moment one starts or ends (an
// alarm), so everyone sees the same thing at once (kept for the Worker since the 3D cut, owner 2026-12-08; the page's
// play.js is in tag archive/game3d-extras-2026-12); the page (./play.js) computed the same list itself where the
// Worker is not there. Rules (stated in the event cards):
// - Tết: from TET_DAYS days before mùng 1 Tết to the end of mùng 3 (quests.json tet: Hồ Ngọc Đức, UTC+7): a countdown.
// - Trung thu: day 15 of lunar month 8 (computed, core/clock.js), from 3 days before to the end of the day.
// - Storm: a tropical cyclone that the Japan Meteorological Agency is tracking (the atlas's live storms.json) whose
//   analysed or forecast centre lies in the box 5–24°N, 102–118°E (Vietnam and the East Sea).
import { at0, nextTet, DAY, TET_DAYS } from "./quests.js";
import { lunarTable, tetTable } from "../../core/clock.js"; // (Tết and Trung thu computed: no per-year tables)

export const STORM_BOX = { s: 5, n: 24, w: 102, e: 118 };
export const MOON_BEFORE = 3;
export const STORMS_URL = "https://lvnzcwjxreamelewdwql.supabase.co/storage/v1/object/public/vnciv-weather/storms.json";
const inBox = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon) && p.lat >= STORM_BOX.s && p.lat <= STORM_BOX.n && p.lon >= STORM_BOX.w && p.lon <= STORM_BOX.e;

function trungThu(Q, ms) {
  return Object.entries(lunarTable(8, 15, null, null, ms)).map(([y, d]) => ({ year: +y, at: at0(d) })).sort((a, b) => a.at - b.at).find((x) => ms < x.at + DAY) || null;
}

/** The events under way at ms. feed = storms.json ({storms, source, url}) or null. Each event is small (≤ ~300 bytes). */
export function activeEvents(Q, ms, feed) {
  const out = [];
  const tet = nextTet(Q, ms);
  if (tet && ms >= tet.at - TET_DAYS * DAY) out.push({ id: `tet-${tet.year}`, kind: "tet", at: tet.at, until: tet.at + 3 * DAY, year: tet.year, src: "hnd_amlich" });
  const moon = trungThu(Q, ms);
  if (moon && ms >= moon.at - MOON_BEFORE * DAY) out.push({ id: `trungthu-${moon.year}`, kind: "trungthu", at: moon.at, until: moon.at + DAY, year: moon.year, src: "hnd_amlich" });
  for (const s of (Array.isArray(feed?.storms) ? feed.storms : []).slice(0, 4)) {
    if (!(inBox(s) || (Array.isArray(s.forecast) && s.forecast.some(inBox)))) continue;
    const name = typeof s.name === "string" ? s.name.slice(0, 24).replace(/[^\p{L}\p{N} -]/gu, "") : "";
    const id = typeof s.id === "string" && /^TC\d{1,6}$/.test(s.id) ? s.id : "TC";
    out.push({ id: `storm-${id}`, kind: "storm", name, number: String(s.number || "").slice(0, 8).replace(/\D/g, ""), lat: +(+s.lat).toFixed(1), lon: +(+s.lon).toFixed(1),
      time: typeof s.time === "string" ? s.time.slice(0, 20) : null, inside: inBox(s), src: "jma" });
  }
  return out;
}

/** The next moment after ms when a date-based event starts or ends (for the rooms' alarm), or null. */
export function nextChange(Q, ms) {
  const marks = [];
  for (const d of Object.values(tetTable(null, null, ms))) { const t = at0(d); marks.push(t - TET_DAYS * DAY, t, t + 3 * DAY); }
  for (const d of Object.values(lunarTable(8, 15, null, null, ms))) { const t = at0(d); marks.push(t - MOON_BEFORE * DAY, t, t + DAY); }
  const next = marks.filter((t) => t > ms).sort((a, b) => a - b)[0];
  return next ?? null;
}
