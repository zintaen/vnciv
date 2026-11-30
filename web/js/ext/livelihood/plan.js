// Livelihoods (phase N3): the pure clock, market-day, fishing-season and craft-work rules for the wiring stream (no DOM,
// no install(); livelihood.test.mjs). Times are Vietnam local (UTC+7). Days and places come from
// livelihood.json, fishing hours from livelihood_fishing.json (CC BY-NC); work hours, crowd sizes and motion are illustrative display conventions (the layer's notes say so).

const VN_MS = 7 * 3600e3;

/** Vietnam-local month (1–12), ISO weekday (1 = Monday … 7 = Sunday), decimal hour and YYYY-MM-DD date. */
export function clock(ms) {
  const d = new Date(ms + VN_MS);
  return { m: d.getUTCMonth() + 1, dow: d.getUTCDay() || 7, h: d.getUTCHours() + d.getUTCMinutes() / 60,
    date: d.toISOString().slice(0, 10) };
}

// --- markets -------------------------------------------------------------------------------------------------------
/** Shown when a market has no OpenStreetMap hours (illustrative: the sources say "from early morning to past noon"). */
export const MARKET_HOURS = [5, 13];
/** The evening before a market day people walk in with goods and animals (the Sa Pa quote: they set out the day before). */
export const EVE_FROM = 15;

const prevDow = (d) => (d === 1 ? 7 : d - 1);
const nextDate = (date) => new Date(Date.parse(date + "T00:00:00Z") + 864e5).toISOString().slice(0, 10);

/** A market's state at a Vietnam-local clock c: "open" (meeting now), "eve" (afternoon/evening before), "day" (its day
 *  but outside the hours), or null. Weekly markets use days (∪ osm_days); annual ones their solar dates. */
export function marketState(mk, c) {
  const [a, b] = mk.hours || MARKET_HOURS;
  let today, tomorrow;
  if (mk.kind === "annual") {
    const dates = Object.values(mk.solar || {});
    today = dates.includes(c.date);
    tomorrow = dates.includes(nextDate(c.date));
  } else {
    const days = new Set([...(mk.days || []), ...(mk.osm_days || [])]);
    today = days.has(c.dow);
    tomorrow = [...days].some((d) => prevDow(d) === c.dow);
  }
  if (today && c.h >= a && c.h < b) return "open";
  if (tomorrow && c.h >= EVE_FROM && mk.kind !== "weekly_night") return "eve";
  return today ? "day" : null;
}

/** People to draw at a market: none far away, a stall cluster in the region view, a crowd close in. */
export function marketCrowd(state, Rpx) {
  if (!state || state === "day" || Rpx < MID_RPX) return 0;
  const base = Rpx < NEAR_RPX ? 4 : 12;
  return state === "open" ? base : Math.ceil(base / 4); // eve: a few walkers on the paths in
}

/** Weekday names for the card (ISO 1–7). */
export const DOW_VI = ["", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ nhật"];
export const DOW_EN = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

// --- fishing --------------------------------------------------------------------------------------------------------
/** The month's weight against the year's mean (1 = an average month), from fishing.months (12 totals). */
export function monthWeight(months, m) {
  const mean = months.reduce((s, v) => s + v, 0) / 12 || 1;
  return months[m - 1] / mean;
}

/** Five classes of yearly hours on a log scale from the file's floor (5 h) to its maximum → 0…4. */
export function heatClass(h, max, floor = 5) {
  if (h <= floor) return 0;
  const t = Math.log(h / floor) / Math.log(Math.max(max, floor * 2) / floor);
  return Math.min(4, Math.floor(t * 5));
}
export const HEAT_RAMP = ["#0b2a4a", "#1d5a8c", "#3c8fc4", "#f2c14e", "#f5774a"];

/** Boat lights at night, hulls by day: 18:00–05:00 Vietnam time counts as night (illustrative). */
export const isNight = (h) => h >= 18 || h < 5;

/** Boats to draw for a coarse cell this month: proportional to its hours, capped; none far out of zoom. */
export function boatsIn(cellMonths, m, Rpx, perBoat = 400) {
  if (Rpx < MID_RPX) return 0;
  return Math.min(Rpx < NEAR_RPX ? 3 : 8, Math.round((cellMonths[m - 1] || 0) / perBoat));
}

// --- crafts ---------------------------------------------------------------------------------------------------------
/** Craft work hours (a display convention, not data): mornings and afternoons, a noon break, Sunday quieter. */
export const WORK = [[7, 11], [13, 17]];
/** A craft village's state: "work", "glow" (kilns and forges after dark until 20:00), "dry" (outdoor drying racks out
 *  in daylight when it is not raining), or "rest". */
export function craftState(act, c, raining = false) {
  const working = WORK.some(([a, b]) => c.h >= a && c.h < b) && !(c.dow === 7 && c.h >= 13);
  if (working && act.out && raining) return "rest";
  if (working) return "work";
  if ((act.fx === "glow" || act.fx === "smoke") && c.h >= 17 && c.h < 20) return "glow";
  if (act.fx === "drying" && !raining && c.h >= 6 && c.h < 18) return "dry";
  return "rest";
}

/** The 2D sprite kinds and 3D kit assets the data asks for, split into existing and new (for the sprite/kit streams). */
export function neededAssets(D, existingSprites, existingKit) {
  const sp = new Set(), kit = new Set();
  for (const a of Object.values(D.crafts.acts)) { sp.add(a.sprite); kit.add(a.kit); }
  ["vendor", "stall", "packhorse", "buffalo", "carry", "trawler", "thung", "sampan"].forEach((k) => sp.add(k)); // markets, boats
  const split = (s, have) => ({ have: [...s].filter((k) => have.has(k)).sort(), make: [...s].filter((k) => !have.has(k)).sort() });
  return { sprites: split(sp, existingSprites), kit: split(kit, existingKit) };
}

// LOD in hex radius css px (R = 25 map units = 5 km), as the wildlife layer
export const MID_RPX = 6;
import { NEAR_RPX } from "./index.js"; // (the switch's own module holds it: plan.js loads with the layer)
export { NEAR_RPX };
