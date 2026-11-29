// core/clock: the one clock of the world, for both views (2D atlas and 3D role-play). Pure (no DOM); tested by
// clock.test.mjs and ext/living/living.test.mjs.
//   vnParts(ms)            Vietnam wall-clock parts (UTC+7, no daylight saving): {y, m (1-12), d, wd (0 = Sunday), h}
//   lunarDay(ms)           day of the Vietnamese lunar month (core/moon.js: Hồ Ngọc Đức's calendar)
//   rice stage of a month  from a region's seasons (living.json crop_calendar: USDA FAS IPAD), riceAt(ms, lat, L)
//   Tết eve / next Tết     from living.json tet (Gregorian date of mùng 1 Tết per year, Vietnam's calendar)
//   festivalsOn(ms, S)     seasons.json festivals whose solar date (lunar → solar, Hồ Ngọc Đức) is that Vietnam day
//   weatherAt(doc, lon, lat)  the live GFS weather (ext/atmos now.json) at a place
//   worldAt(ms, place, docs)  all of it at once: what both views ask
import { lunarDay } from "./moon.js";

const VN_OFFSET_MS = 7 * 3600e3;

/** Vietnam wall-clock parts of a UTC time. */
export function vnParts(ms) {
  const d = new Date(ms + VN_OFFSET_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay(), h: d.getUTCHours() + d.getUTCMinutes() / 60 };
}
export const VN_MS = VN_OFFSET_MS;
/** Vietnam clock hour (fractional, 0 … 24). */
export const vnHour = (ms) => (((ms / 3.6e6 + 7) % 24) + 24) % 24;
/** "YYYY-MM-DD" of vnParts. */
export const isoDate = (c) => `${c.y}-${String(c.m).padStart(2, "0")}-${String(c.d).padStart(2, "0")}`;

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
  if (tet?.[p.y] === dayNext && p.h >= 21) return p.y;
  if (tet?.[p.y] === day && p.h < 1) return p.y;
  return 0;
}

/** The next Tết on or after the Vietnam date of ms: {year, date} or null. */
export function nextTet(ms, tet) {
  const p = vnParts(ms);
  const today = `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
  for (const y of [p.y, p.y + 1]) if (tet?.[y] && tet[y] >= today) return { year: y, date: tet[y] };
  return null;
}

/** UTC ms of 23:59:30 Vietnam time on Tết eve of a year (the debug preview lands just before midnight). */
export function tetEveMs(year, tet) {
  const d = tet?.[year];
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
/** seasons.json festivals on the Vietnam date of ms: [{n, x, y, p, month, day, date}] (only years the file lists). */
export function festivalsOn(ms, S) {
  const c = vnParts(ms), day = isoDate(c), out = [];
  for (const f of S?.festivals || []) if (f.solar?.[c.y] === day || f.solar?.[c.y - 1] === day) out.push({ ...f, date: day });
  return out;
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
/** The live GFS weather at lon / lat from now.json (pipeline/live/gfs.py): {t °C, mm (rain, mm/h), cloud %, rh %, ws km/h,
 *  wd (from, °), valid, source} or null without a file / outside its grid. */
export function weatherAt(doc, lon, lat) {
  const t = gridAt(doc, doc?.t, lon, lat);
  if (t == null) return null;
  const u = gridAt(doc, doc.u, lon, lat) ?? 0, v = gridAt(doc, doc.v, lon, lat) ?? 0;
  return { t, mm: Math.max(0, gridAt(doc, doc.rain, lon, lat) ?? 0), cloud: gridAt(doc, doc.cloud, lon, lat) ?? 0,
    rh: gridAt(doc, doc.rh, lon, lat), ws: Math.hypot(u, v) * 3.6, wd: ((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360,
    valid: doc.valid ?? null, source: doc.source ?? null };
}
/** The live weather file both views read (pipeline/live/gfs.py, refreshed by the weather workflow). */
export const WEATHER_URL = "https://lvnzcwjxreamelewdwql.supabase.co/storage/v1/object/public/vnciv-weather/now.json";
const DOCS_TTL = 30 * 60e3;
let docs = null, docsAt = 0;
/** {living, seasons, weather} for worldAt, fetched once and the weather again after 30 min; a missing file = null. */
export function loadClockDocs({ base = "data/", fetch: f = globalThis.fetch, now = Date.now() } = {}) {
  const get = (u, o) => f(u, o).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!docs || now - docsAt > DOCS_TTL) {
    const prev = docs;
    docsAt = now;
    docs = Promise.all([prev ? prev.then((d) => d.living) : get(`${base}living.json`), prev ? prev.then((d) => d.seasons) : get(`${base}seasons.json`),
      get(WEATHER_URL, { credentials: "omit", referrerPolicy: "no-referrer" })]).then(([living, seasons, weather]) => ({ living, seasons, weather }));
  }
  return docs;
}
/** Rain intensity 0 … 1 from mm/h (an illustrative ramp: 0.2 mm/h drizzle starts it, 8 mm/h is a downpour). */
export const rainLevel = (mm) => Math.max(0, Math.min(1, ((mm ?? 0) - 0.2) / 7.8));

// --- all at once -------------------------------------------------------------------------------------------------------
/** What both views read for a place {lon, lat} at time ms. docs: {living (living.json), seasons (seasons.json),
 *  weather (now.json)}, each optional. */
export function worldAt(ms, { lon, lat }, { living = null, seasons = null, weather = null } = {}) {
  const c = vnParts(ms), tet = living?.tet?.dates;
  const next = tet ? nextTet(ms, tet) : null;
  return { ms, ...c, lunarDay: lunarDay(ms), tetEve: tet ? tetEve(ms, tet) : 0,
    tetIn: next ? Math.round((Date.parse(`${next.date}T00:00:00+07:00`) - ms) / 864e5) : null,
    rice: riceAt(ms, lat, living), festivals: festivalsOn(ms, seasons), weather: weatherAt(weather, lon, lat) };
}
