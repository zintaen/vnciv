// "Nature now" (phase N2): the pure look-and-timing rules for fires, coral reefs and seagrass, monthly PM2.5, earthquakes
// in history and satellite night lights (no DOM, no install(); nature.test.mjs). Data: web/data/nature_*.json (built by
// pipeline/build/ext_nature.py; nature_fires.json by tools/live_nature.py). The wiring stream draws them; LAYERS below
// says how each one should look, when it shows and which 2D sprites / 3D kit assets it needs (marked new when missing).
// Nothing here animates continuously: changes happen on time-of-day / month steps or on user action (STREAM_RULES).

const VN_MS = 7 * 3600e3;
const HOUR = 3600e3;

/** Vietnam-local month (1-12) and decimal hour of a UTC time in ms. */
export function clock(ms) {
  const d = new Date(ms + VN_MS);
  return { m: d.getUTCMonth() + 1, h: d.getUTCHours() + d.getUTCMinutes() / 60 };
}

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => Math.max(0, Math.min(1, t));
function mix(c0, c1, t) {
  const p = (c, i) => parseInt(c.slice(1 + 2 * i, 3 + 2 * i), 16);
  return "#" + [0, 1, 2].map((i) => Math.round(lerp(p(c0, i), p(c1, i), t)).toString(16).padStart(2, "0")).join("");
}
/** Colour at t (0-1) along a list of hex stops. */
export function ramp(stops, t) {
  t = clamp01(t) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(t));
  return mix(stops[i], stops[i + 1], t - i);
}

// --- fires (nature_fires.json: fields lat, lon, time, sat, frp, conf, night) ------------------------------------------
export const FIRE_AGES = [[6, "#ff4d1a", "last 6 hours"], [24, "#ff9a3c", "last 24 hours"], [72, "#d9822b", "last 3 days"],
  [Infinity, "#9c6b3f", "older (up to 7 days)"]];

/** Hours since a fire row's overpass time ("YYYY-MM-DDTHH:MMZ"). */
export const fireAgeH = (row, now) => (now - Date.parse(row[2])) / HOUR;

/** Dot style of one detection: colour by age band, radius by fire radiative power (log, 2-7 px), opacity fading over the
 *  week, a flame sprite only while fresh (< 24 h) and the camera is near. */
export function fireStyle(row, now, near = false) {
  const age = Math.max(0, fireAgeH(row, now));
  const band = FIRE_AGES.find((b) => age <= b[0]);
  const frp = Math.max(0.1, row[4] ?? 1);
  return { color: band[1], r: Math.min(7, 2 + 1.25 * Math.log10(1 + frp * 10)), alpha: lerp(1, 0.35, clamp01(age / 168)),
    sprite: near && age < 24 ? "fire" : null, smoke: near && age < 24 && frp >= 10 };
}

/** Country zoom: detections counted per hex (cellOf(lat, lon) → hex index or -1); returns Map(hex → {n, frp, newest}). */
export function fireCells(rows, cellOf) {
  const out = new Map();
  for (const r of rows) {
    const c = cellOf(r[0], r[1]);
    if (c < 0) continue;
    const e = out.get(c) || { n: 0, frp: 0, newest: "" };
    e.n++; e.frp += r[4] || 0;
    if (r[2] > e.newest) e.newest = r[2];
    out.set(c, e);
  }
  return out;
}

// --- night lights (nature_lights.json: v2014 / v2024 per hex, nW/cm²/sr) ---------------------------------------------
export const LIGHT_RAMP = ["#0b1026", "#3a2f5b", "#a0522d", "#f2a541", "#ffe08a", "#fffbe6"];
/** 0-1 brightness on a log scale between 0.5 nW (dark) and the domain's top. */
export function lightLevel(v, top) {
  if (v == null || v <= 0.5) return 0;
  return clamp01(Math.log(v / 0.5) / Math.log(top / 0.5));
}
/** How strongly the night-light layer shows at a Vietnam-local hour: full from 19:00 to 05:00, faded in over dusk 17-19
 *  and out over dawn 5-7, 0 by day (the map's daynight layer can override with its own sun state). */
export function nightWeight(h) {
  if (h >= 19 || h < 5) return 1;
  if (h >= 17) return (h - 17) / 2;
  if (h < 7) return (7 - h) / 2;
  return 0;
}
/** Change 2014 → 2024 as a label key: "new" (dark then, lit now), "brighter", "dimmer", "same", or null (no data). */
export function lightChange(a, b) {
  if (a == null || b == null) return null;
  if (a < 0.5 && b >= 2) return "new";
  if (b >= Math.max(2, a * 1.5)) return "brighter";
  if (a >= Math.max(2, b * 1.5)) return "dimmer";
  return "same";
}

// --- air (nature_air.json: cells [lon, lat, m1..m12], provinces {abbr: [12]}, national [12]) --------------------------
// The US EPA PM2.5 bands of ext/now (2024 breakpoints, for 24-hour means; here monthly means: indicative only)
export const PM_BANDS = [[9.0, "#4caf50", "Good"], [35.4, "#e8d33f", "Moderate"], [55.4, "#f08c2e", "Unhealthy for sensitive groups"],
  [125.4, "#d93a3a", "Unhealthy"], [225.4, "#8e44ad", "Very unhealthy"], [Infinity, "#7e1f2e", "Hazardous"]];
export const pmBand = (v) => (v == null ? null : PM_BANDS.find((b) => v <= b[0]));
/** The month's value of a cell or province row (cells carry lon, lat first). */
export const pmAt = (row, m, isCell = true) => row[(isCell ? 1 : -1) + m] ?? null;
/** Haze for the 3D scene and the 2D tint: 0 at ≤ 9 µg/m³, 1 at ≥ 55.4 (log), so the dry-season months read hazier. */
export const haze = (v) => (v == null ? 0 : clamp01(Math.log(Math.max(v, 9) / 9) / Math.log(55.4 / 9)));
/** Months of a 12-value row sorted worst first (for "worst month" in a card). */
export const worstMonths = (vals) => vals.map((v, i) => [v, i + 1]).filter((x) => x[0] != null).sort((a, b) => b[0] - a[0]).map((x) => x[1]);

// --- earthquakes in history (nature_quakes.json: date, lat, lon, depth, mag, mag_type, place, id, province, place_vi)
/** Ring radius in px for a magnitude (area ~ energy is too steep for a map; this is a readable square-root-ish scale). */
export const quakeR = (mag) => Math.round(3 + 3.2 * Math.max(0, mag - 4.5) ** 1.3);
export const quakeColor = (mag) => ramp(["#f6d365", "#f08c2e", "#c0392b", "#6d1a36"], (mag - 4.5) / 3);
/** On the time-line ("history" view): an event shows for years ≥ its year; the ring is drawn once (no pulsing). */
export const quakeShown = (ev, year) => Number(ev[0].slice(0, 4)) <= year;

// --- coral reefs and seagrass (nature_reefs.json: cells [lon, lat, coral_km2, seagrass_km2], 0.05°) ------------------
export const REEF_COLORS = { coral: "#ff7f6e", seagrass: "#3aa76d" };
/** The dominant class of a cell and its dot radius (px, sqrt of area, 1.5-6). */
export function reefDot(cell) {
  const [, , coral, grass] = cell;
  const k = coral >= grass ? "coral" : "seagrass";
  return { kind: k, color: REEF_COLORS[k], r: Math.min(6, 1.5 + 3 * Math.sqrt(coral + grass)) };
}

// --- how each layer should look (for the wiring stream) ---------------------------------------------------------------
// zoom gates use the map's "pixels per hex radius" (rpx) like ext/wildlife: country < 6, region 6-20, near ≥ 20.
export const LAYERS = [
  { id: "nature-fires", file: "nature_fires.json", live: "fires.json (weather workflow every 3 h): core/clock loadFeed(\"fires.json\", { fallback: \"data/nature_fires.json\" }) → {value, fetchedAt, stale}; stale → label the file's time", default: false, group: "now",
    country: "one hex-sized glow per hex with fires (fireCells), opacity by count", region: "dots (fireStyle)",
    near: "dots + a flame sprite on detections < 24 h; a smoke wisp when frp ≥ 10 MW (static frame, no loop)",
    time: "age bands FIRE_AGES from the file's own times; the badge shows 'generated' and the FIRMS credit",
    sprites2d: ["fire (new: small flame, 3 frames picked by hash, not animated)", "smoke (new: grey wisp)"],
    kit3d: ["fx_smoke_column (new: tall billboard seen from far in role-play when a detection < 24 h is within 15 km of the scene)"] },
  { id: "nature-lights", file: "nature_lights.json", default: false, group: "nature", lens: true,
    country: "per-hex fill LIGHT_RAMP(lightLevel(v2024, domain[1])) × nightWeight(hour)", region: "same + a 2014/2024 toggle; card shows lightChange",
    near: "hidden (the city's own street lamps take over)",
    time: "follows the map clock: shows at night (nightWeight), or always when picked as a lens",
    sprites2d: [], kit3d: ["sky glow on the horizon in role-play at night: strength = lightLevel of the hexes within 30 km (no new asset)"] },
  { id: "nature-air", file: "nature_air.json", default: false, group: "nature",
    live: "station dots: aq_months.json (monthly, with the OpenAQ key) via core/clock loadFeed(\"aq_months.json\"): pm25[month - 1] per station",
    country: "0.25° cells tinted by pmBand(pmAt(cell, month)); month = the map's month, a 12-step slider", region: "same; province card: 12-bar chart, worst months",
    near: "hidden", time: "month steps only",
    sprites2d: [], kit3d: ["role-play fog density from haze(province value of the current month) (no new asset)"] },
  { id: "nature-quakes", file: "nature_quakes.json", default: false, group: "nature",
    country: "rings quakeR / quakeColor at epicentres; province ones get a card (date, M, depth, USGS link)", region: "same + labels for M ≥ 6",
    near: "same", time: "with the time-line year (quakeShown); the live 30-day layer stays in ext/now",
    sprites2d: [], kit3d: [] },
  { id: "nature-reefs", file: "nature_reefs.json", default: false, group: "nature",
    country: "hidden (cells too small)", region: "dots reefDot per 0.05° cell over the sea", near: "dots + coral / seagrass sprites scattered in the cell (hash-placed)",
    time: "static",
    sprites2d: ["coral (new: coral head seen from above)", "seagrass (new: tuft)", "turtle, dugong, fishes (exist in sprites-w)"],
    kit3d: ["reef_coral_patch (new)", "seagrass_tuft (new)", "boat_thung, boat_sampan (exist) for reef-side villages"] },
];
