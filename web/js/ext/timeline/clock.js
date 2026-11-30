// The time machine (A3) of the year bar: the bar's caption ("NĂM ▾") picks the scale its ‹ › and slider move:
// year (the data years, ext/timeline as before) or the world clock's month, day or hour (core/clock setNow). While a
// moment is picked the map's living layers, seasons, festivals, markets and the role-play show it, the caption and the
// clock chip say "simulated", and ⟲ goes back to now. Pure helpers here (node-tested in clock.test.mjs); the bar
// itself is ext/timeline/index.js.
import { vnParts, VN_MS } from "../../core/clock.js";

export const UNITS = ["year", "month", "day", "hour"];
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
// UTC ms of a Vietnam wall-clock moment (month may run past 12 / under 1: Date.UTC carries it)
const vnMs = (y, m, d, h) => Date.UTC(y, m - 1, d, 0, 0, 0) + h * 3.6e6 - VN_MS;

/** The slider of a unit at time ms: {min, max, value} (Vietnam time; minutes kept). */
export function span(unit, ms) {
  const c = vnParts(ms);
  if (unit === "month") return { min: 1, max: 12, value: c.m };
  if (unit === "day") return { min: 1, max: daysIn(c.y, c.m), value: c.d };
  return { min: 0, max: 23, value: Math.floor(c.h) };
}
/** ms with the unit's field set to v (the day clamped to the month's length). */
export function setField(unit, ms, v) {
  const c = vnParts(ms), y = c.y;
  let m = c.m, d = c.d, h = c.h;
  if (unit === "month") { m = v; d = Math.min(d, daysIn(y, m)); }
  else if (unit === "day") d = Math.min(v, daysIn(y, m));
  else h = v + (h - Math.floor(h));
  return vnMs(y, m, d, h);
}
/** ms moved by k units (a month keeps the day where it can: 31 Jan + 1 month = 28/29 Feb). */
export function stepBy(unit, ms, k) {
  if (unit === "hour") return ms + k * 3.6e6;
  if (unit === "day") return ms + k * 864e5;
  const c = vnParts(ms), m0 = c.m - 1 + k, y = c.y + Math.floor(m0 / 12), m = ((m0 % 12) + 12) % 12 + 1;
  return vnMs(y, m, Math.min(c.d, daysIn(y, m)), c.h);
}
const pad = (n) => String(n).padStart(2, "0");
/** The bar's big label for a unit: "Th 3" / "Mar", "15/3", "14:00". */
export function label(unit, ms, lang = "vi") {
  const c = vnParts(ms);
  if (unit === "month") return lang === "vi" ? `Th ${c.m}` : new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" }).format(Date.UTC(2000, c.m - 1, 1));
  if (unit === "day") return lang === "vi" ? `${c.d}/${c.m}` : `${c.d} ${new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" }).format(Date.UTC(2000, c.m - 1, 1))}`;
  return `${pad(Math.floor(c.h))}:${pad(Math.floor((c.h % 1) * 60 + 1e-6))}`;
}
/** The full moment: "14:00 15/3/2026" (Vietnam time). */
export const full = (ms) => { const c = vnParts(ms); return `${label("hour", ms)} ${c.d}/${c.m}/${c.y}`; };
