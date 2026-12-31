// core/clock: the one clock of the world, for both views (2D atlas and 3D role-play). Pure (no DOM); tested by
// clock.test.mjs and ext/living/living.test.mjs.
//   vnParts(ms)            Vietnam wall-clock parts (UTC+7, no daylight saving): {y, m (1-12), d, wd (0 = Sunday), h}
//   lunarDay(ms)           day of the Vietnamese lunar month (core/moon.js: Hồ Ngọc Đức's calendar)
//   rice stage of a month  from a region's seasons (living.json crop_calendar: USDA FAS IPAD), riceAt(ms, lat, L)
//   lunarDate(ms)          the full lunar date, computed (core/moon.js: Hồ Ngọc Đức's algorithm, UTC+7, 1900–2100)
//   Tết eve / next Tết     computed (tetDate); the old per-year table argument is ignored (kept for callers)
//   festivalsOn(ms, S)     seasons.json festivals whose lunar day (computed) is that Vietnam day
//   weatherAt(doc, lon, lat)  the live GFS weather (ext/atmos now.json) at a place
//   loadFeed(name) / feedState  the other live files (quakes, storms, aq, fires, aq_months) with their staleness
//   worldAt(ms, place, docs)  all of it at once: what both views ask
import { lunarDay, lunarDate, lunarToSolar, solarToLunar, tetDate } from "./moon.js";
export { lunarDay, lunarDate, lunarToSolar, solarToLunar, tetDate };
const T = (y) => (y >= 1900 && y <= 2100 ? tetDate(y) : null); // mùng 1 Tết of lunar year y (computed)

const VN_OFFSET_MS = 7 * 3600e3;

// --- the time machine (a pinned moment: the role-play and tests; the atlas runs on the real clock) ---------------------------------------------------------
// One override for the whole world: while set, now() runs on from the picked moment at real speed (the map keeps moving)
// and every view that asks now() (2D living layers, seasons, festivals, markets, the role-play) shows that moment.
let pin = null; // {at: picked ms, from: Date.now() when picked}
/** The world's current time: the time machine's moment when one is set, else the real clock. */
export const now = (real = Date.now()) => (pin ? pin.at + (real - pin.from) : real);
/** Set the time machine to ms (UTC), or null for the real clock again. */
export function setNow(ms, real = Date.now()) { pin = ms == null || !Number.isFinite(+ms) ? null : { at: +ms, from: real }; }
/** Is the time machine set (the world shows a simulated moment)? */
export const simulated = () => pin != null;

/** Vietnam wall-clock parts of a UTC time. */
export function vnParts(ms) {
  const d = new Date(ms + VN_OFFSET_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay(), h: d.getUTCHours() + d.getUTCMinutes() / 60 };
}
export const VN_MS = VN_OFFSET_MS;
// Every time shown anywhere is Vietnam time, whatever the reader's own time zone, and says so through this one helper.
const VN_LABEL = { vi: ["giờ Việt Nam", "giờ VN"], en: ["Vietnam time", "VN time"] };
/** The label of Vietnam time in a language ("vi" | "en"); short = the chip form ("giờ VN"). With UTC+7 when long. */
export const vnTimeLabel = (lang = "vi", short = false) => {
  const L = VN_LABEL[lang] || VN_LABEL.en;
  return short ? L[1] : `${L[0]} (UTC+7)`;
};
/** "HH:MM giờ VN" (or "HH:MM VN time") of time ms in Vietnam, whatever the device's time zone. */
export function vnTimeText(ms, lang = "vi") {
  const p = vnParts(ms), h = Math.floor(p.h), m = Math.floor((p.h - h) * 60 + 1e-6);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")} ${vnTimeLabel(lang, true)}`;
}
/** Vietnam clock hour (fractional, 0 … 24). */
export const vnHour = (ms) => (((ms / 3.6e6 + 7) % 24) + 24) % 24;
/** "YYYY-MM-DD" of vnParts. */
export const isoDate = (c) => `${c.y}-${String(c.m).padStart(2, "0")}-${String(c.d).padStart(2, "0")}`;
// ?hour=22 or ?hour=6:30: the whole world (the map, the 2.5D view and the role-play, a link straight into it too) starts at that hour of today in Vietnam
const AT = /^([01]?\d|2[0-3])(?::([0-5]\d))?$/.exec((globalThis.document && new URLSearchParams(globalThis.location?.search).get("hour")) || "");
if (AT) setNow(Date.parse(`${isoDate(vnParts(Date.now()))}T${AT[1].padStart(2, "0")}:${AT[2] || "00"}:00+07:00`));

const inMonths = (m, list) => list.includes(m);

/** Stage of the rice in month m (1-12) for a region: "plant" (flooded, transplanting / sowing), "grow" (green),
 *  "ripe" (the month before harvest starts), "harvest" (gold) or "fallow". When the region's seasons overlap the
 *  later stage wins (a staggered delta is harvesting somewhere while it plants elsewhere: gold reads best).
 *  seasons: [{plant: [months], harvest: [months]}]. */
const ORDER = ["fallow", "plant", "grow", "ripe", "harvest"];
export function riceStage(seasons, m) {
  let best = 0;
  for (const s of seasons || []) {
    const P = s.plant || [], H = s.harvest || [];
    if (!P.length || !H.length) continue;
    let st = 0;
    if (inMonths(m, H)) st = 4;
    else if (inMonths(m, P)) st = 1;
    else {
      // between the last planting month and the first harvest month (wrapping over the new year)
      const p1 = P[P.length - 1], h0 = H[0];
      const span = (h0 - p1 + 12) % 12, off = (m - p1 + 12) % 12;
      if (off > 0 && off < span) st = off === span - 1 ? 3 : 2;
    }
    if (st > best) best = st;
  }
  return ORDER[best];
}

/** Is the Vietnam clock on Tết eve (giao thừa): from 21:00 on the last day of the lunar year to 01:00 on mùng 1?
 *  tet: {year: "YYYY-MM-DD"}. Returns the Tết year or 0. */
export function tetEve(ms, tet) {
  const p = vnParts(ms);
  const day = `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
  const next = vnParts(ms + 864e5);
  const dayNext = `${next.y}-${String(next.m).padStart(2, "0")}-${String(next.d).padStart(2, "0")}`;
  if (T(p.y) === dayNext && p.h >= 21) return p.y;
  if (T(p.y) === day && p.h < 1) return p.y;
  return 0;
}

/** The next Tết on or after the Vietnam date of ms: {year, date} or null. */
export function nextTet(ms, tet) {
  const p = vnParts(ms);
  const today = `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
  for (const y of [p.y, p.y + 1]) if (T(y) && T(y) >= today) return { year: y, date: T(y) };
  return null;
}

/** UTC ms of 23:59:30 Vietnam time on Tết eve of a year (the debug preview lands just before midnight). */
export function tetEveMs(year, tet) {
  const d = T(year);
  if (!d) return null;
  return Date.parse(`${d}T00:00:00Z`) - VN_OFFSET_MS - 30e3;
}

// --- seasons ---------------------------------------------------------------------------------------------------------
/** The colour of each rice stage on both views' paddies (an original palette). */
export const STAGE_COLOR = { plant: "#86c2b4", grow: "#47a838", ripe: "#b9c23a", harvest: "#e7b532", fallow: "#a4855a" };
/** The crop-calendar region of a latitude: living.json's rule, north of 16.2°N (the Hải Vân Pass) = North. */
export const riceRegion = (lat) => (lat > 16.2 ? "north" : "south");
/** {region, stage} of the rice at a latitude at time ms; L = living.json (null without it). */
export function riceAt(ms, lat, L) {
  const regions = L?.crop_calendar?.regions, region = riceRegion(lat);
  if (!regions?.[region]) return null;
  return { region, stage: riceStage(regions[region].seasons, vnParts(ms).m) };
}

// --- festivals -------------------------------------------------------------------------------------------------------
/** Festivals (seasons.json: {month, day} of the lunar calendar) on the Vietnam date of ms, any year:
 *  [{…festival, date}]. The lunar date is computed (no per-year table). */
export function festivalsOn(ms, S) {
  const c = vnParts(ms), L = solarToLunar(c.d, c.m, c.y), out = [];
  if (L.leap) return out; // a festival keeps the regular month, never the leap one (seasons.json rule)
  for (const f of S?.festivals || []) if ((f.cal ?? "lunar") === "lunar" && f.month === L.month && f.day === L.day) out.push({ ...f, date: isoDate(c) });
  return out;
}
/** {lunar year: "YYYY-MM-DD"} of a lunar month / day for the lunar years y0 … y1 (default: the Vietnam year of now − 2 …
 *  + 3): the shape the data files' old `solar` tables had, now computed for any year 1900–2100. */
export function lunarTable(month, day, y0 = null, y1 = null, now = Date.now()) {
  const y = vnParts(now).y, out = {};
  for (let k = y0 ?? y - 2; k <= (y1 ?? y + 3); k++) { const d = lunarDateIn(k, month, day); if (d) out[k] = d; }
  return out;
}
/** A festival {month, day} (lunar) → its table of solar dates (lunarTable). */
export const solarOf = (f, y0, y1, now) => (f && f.month && f.day ? lunarTable(f.month, f.day, y0, y1, now) : {});
/** {year: date of mùng 1 Tết} for y0 … y1 (computed). */
export const tetTable = (y0, y1, now) => lunarTable(1, 1, y0, y1, now);
/** "YYYY-MM-DD" of a lunar day / month in the lunar year that starts in Gregorian year y (regular month). */
export function lunarDateIn(y, month, day) {
  const r = lunarToSolar(day, month, y);
  return r && `${r[2]}-${String(r[1]).padStart(2, "0")}-${String(r[0]).padStart(2, "0")}`;
}

// --- weather -----------------------------------------------------------------------------------------------------------
/** A value of a GFS-grid array (now.json / waves.json: row-major from the south-west point, rows going north) at
 *  lon / lat: bilinear over the four points around it, ignoring null / non-finite ones (land points of the wave
 *  grid); if all four are empty, the mean of the ring around them (a coast hex between sea points); else null. */
export function gridAt(doc, arr, lon, lat) {
  const g = doc?.grid;
  if (!g || !arr) return null;
  const fi = (lat - g.lat0) / g.step, fj = (lon - g.lon0) / g.step;
  if (!(fi >= -1 && fj >= -1 && fi <= g.nlat && fj <= g.nlon)) return null;
  const i0 = Math.floor(fi), j0 = Math.floor(fj), a = fi - i0, b = fj - j0;
  const at = (i, j) => (i < 0 || j < 0 || i >= g.nlat || j >= g.nlon ? null : arr[i * g.nlon + j]);
  let s = 0, ws = 0;
  for (const [di, dj, wt] of [[0, 0, (1 - a) * (1 - b)], [0, 1, (1 - a) * b], [1, 0, a * (1 - b)], [1, 1, a * b]]) {
    const v = at(i0 + di, j0 + dj);
    if (v != null && Number.isFinite(v)) { s += v * wt; ws += wt; }
  }
  if (ws > 1e-6) return s / ws;
  let n = 0;
  s = 0;
  for (let di = -1; di <= 2; di++) for (let dj = -1; dj <= 2; dj++) {
    const v = at(i0 + di, j0 + dj);
    if (v != null && Number.isFinite(v)) { s += v; n++; }
  }
  return n ? s / n : null;
}
/** A now.json with an hourly `series` (the doc itself plus doc.series, each entry {valid, t, rain, cloud, u, v, rh}) →
 *  the doc flattened to the entry whose valid time is nearest now, stale only beyond 1 h (maxMs). An old single-hour
 *  file (no series) is returned as it is and keeps the 6 h limit. */
export function pickHour(doc, now = Date.now()) {
  if (!Array.isArray(doc?.series)) return doc;
  let best = doc, d = Math.abs(now - Date.parse(doc.valid));
  for (const e of doc.series) { const x = Math.abs(now - Date.parse(e.valid)); if (x < d) { best = e; d = x; } }
  return { ...doc, ...best, series: undefined, maxMs: 3600e3 };
}
export const WEATHER_STALE_MS = 6 * 3600e3; // GFS runs every 6 h: a valid time further than this from now is stale
/** The live GFS weather at lon / lat from now.json (pipeline/live/gfs.py) → {value, fetchedAt, validAt, stale}:
 *  value {t °C, mm (rain, mm/h), cloud %, rh %, ws km/h, wd (from, °), source} or null (no file / outside its grid);
 *  stale when there is no value or the model's valid time is more than WEATHER_STALE_MS from now. Anything gated by
 *  the weather (rain, snow, drying) must treat stale as the neutral state (no rain, no snow): never guess from the
 *  month. */
export function weatherAt(doc, lon, lat, now = Date.now()) {
  doc = pickHour(doc, now);
  const validAt = doc?.valid ? Date.parse(doc.valid) : null, fetchedAt = doc?.fetchedAt ?? null;
  const t = gridAt(doc, doc?.t, lon, lat);
  let value = null;
  if (t != null) {
    const u = gridAt(doc, doc.u, lon, lat) ?? 0, v = gridAt(doc, doc.v, lon, lat) ?? 0;
    value = { t, mm: Math.max(0, gridAt(doc, doc.rain, lon, lat) ?? 0), cloud: gridAt(doc, doc.cloud, lon, lat) ?? 0,
      rh: gridAt(doc, doc.rh, lon, lat), ws: Math.hypot(u, v) * 3.6, wd: ((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360, source: doc.source ?? null };
  }
  return { value, fetchedAt, validAt, stale: !value || !(Math.abs(now - validAt) <= (doc?.maxMs ?? WEATHER_STALE_MS)) };
}
/** The weather file to act on: the doc when its valid time is within WEATHER_STALE_MS of now, else null (neutral). */
export const freshDoc = (doc, now = Date.now()) => ((doc = pickHour(doc, now))?.valid && Math.abs(now - Date.parse(doc.valid)) <= (doc.maxMs ?? WEATHER_STALE_MS) ? doc : null);
/** The weather to act on: the value when fresh, else null (= the neutral state: no rain, no snow). */
export const freshWeather = (w) => (w && !w.stale ? w.value : null);
/** The live weather file both views read (pipeline/live/gfs.py, refreshed by the weather workflow). */
export const WEATHER_URL = "https://lvnzcwjxreamelewdwql.supabase.co/storage/v1/object/public/vnciv-weather/now.json";
/** now.json (+ the series file now.json names, fetched only when its hour is more than 1 h from now: the cron runs less often than hourly)
 *  → the doc with `series`, or null. `f` is a fetch; `o` its options. pickHour then uses the nearest hour. */
/** @param {RequestInit} [o] */
export async function fetchWeather(f = globalThis.fetch, o = { credentials: "omit", referrerPolicy: "no-referrer" }, now = Date.now()) {
  const get = (u) => f(u, o).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const d = await get(WEATHER_URL);
  if (!d || typeof d.series !== "string" || !(Math.abs(now - Date.parse(d.valid)) > 3600e3)) return d; // d.series names the file: none named, none asked
  return { ...d, series: (await get(WEATHER_URL.replace(/now\.json$/, d.series.replace(/[^\w.]/g, ""))))?.series };
}
const DOCS_TTL = 30 * 60e3;
let docs = null, docsAt = 0;
/** {living, seasons, weather} for worldAt, fetched once and the weather again after 30 min; a missing file = null. */
export function loadClockDocs({ base = "data/", fetch: f = globalThis.fetch, now = Date.now() } = {}) {
  const get = (u, o) => f(u, o).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!docs || now - docsAt > DOCS_TTL) {
    const prev = docs;
    docsAt = now;
    docs = Promise.all([prev ? prev.then((d) => d.living) : get(`${base}living.json`), prev ? prev.then((d) => d.seasons) : get(`${base}seasons.json`),
      fetchWeather(f, undefined, now).then((d) => (d ? { ...d, fetchedAt: now } : null))]).then(([living, seasons, weather]) => ({ living, seasons, weather }));
  }
  return docs;
}
/** The other live files in the same bucket (weather workflow, every 3 h: pipeline/live/now.py, waves.py,
 *  tools/live_nature.py) and how old each may get before it is stale: a few missed runs; aq_months.json is monthly. */
export const FEED_BASE = WEATHER_URL.replace(/now\.json$/, "");
export const FEED_MAX_AGE = { "aq.json": 12 * 3600e3, "quakes.json": 12 * 3600e3, "storms.json": 12 * 3600e3, "waves.json": 12 * 3600e3,
  "fires.json": 12 * 3600e3, "aq_months.json": 45 * 864e5 };
/** weatherAt-style state of a live file: {value (the doc or null), fetchedAt, generatedAt, stale}; stale when there is no
 *  doc or its `generated` time is older than FEED_MAX_AGE[name] (12 h for an unknown name). A stale storms / fires file
 *  is not "now": act on it as on no file (no alert), or label its time. */
export function feedState(name, doc, fetchedAt = null, now = Date.now()) {
  const generatedAt = doc?.generated ? Date.parse(doc.generated) : null;
  return { value: doc ?? null, fetchedAt, generatedAt, stale: !doc || !(now - generatedAt <= (FEED_MAX_AGE[name] ?? 12 * 3600e3)) };
}
/** Fetch a live file (name in FEED_MAX_AGE) → feedState; never throws (offline, missing, not JSON, schema ≠ 1 → value
 *  null). `fallback`: a same-origin URL tried when the live file is unavailable (fires.json → data/nature_fires.json,
 *  the committed snapshot; it is then usually stale). */
export async function loadFeed(name, { fetch: f = globalThis.fetch, now = Date.now(), fallback = null, timeout = 12000 } = {}) {
  const get = async (url, o) => {
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), timeout);
    try {
      const r = await f(url, { ...o, signal: ctl.signal });
      const d = r.ok ? await r.json() : null;
      return d?.schema === 1 ? d : null;
    } catch { return null; } finally { clearTimeout(to); }
  };
  const doc = (await get(FEED_BASE + name, { credentials: "omit", referrerPolicy: "no-referrer" })) ?? (fallback ? await get(fallback) : null);
  return feedState(name, doc, doc ? now : null, now);
}
/** Wind (km/h, GFS 10 m) from which small boats stay in harbour (Beaufort 6, a strong breeze; both views, core/life). */
export const WINDY_KMH = 39;
/** °C at 2 m: under this people put on warm clothes. */
export const COLD_C = 18;
/** How hard it rains, 0 … 1, from mm/h, on the map and in the game alike (an illustrative ramp: 0.2 mm/h drizzle starts it, 8 mm/h is a downpour). Rain is what is over 0. */
export const rainLevel = (mm) => Math.max(0, Math.min(1, ((mm ?? 0) - 0.2) / 7.8));
/** mm/h from which rainLevel is over 0, for the map's key. */
export const RAIN_MM = 0.2;

// --- all at once -------------------------------------------------------------------------------------------------------
/** What both views read for a place {lon, lat} at time ms. docs: {living (living.json), seasons (seasons.json),
 *  weather (now.json)}, each optional. */
export function worldAt(ms, { lon, lat }, { living = null, seasons = null, weather = null } = {}) {
  const c = vnParts(ms), next = nextTet(ms);
  return { ms, ...c, lunarDay: lunarDay(ms), lunar: lunarDate(ms), tetEve: tetEve(ms),
    tetIn: next ? Math.round((Date.parse(`${next.date}T00:00:00+07:00`) - ms) / 864e5) : null,
    rice: riceAt(ms, lat, living), festivals: festivalsOn(ms, seasons), weather: weatherAt(weather, lon, lat, ms) };
}
