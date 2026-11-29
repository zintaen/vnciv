// When and how much the tiny people do, pure (no DOM; people.test.mjs checks it in node against web/data).
// Every hour window here is ILLUSTRATIVE (a typical day, not a survey): the Map panel switches say so. The dates and
// places come from data: festivals from seasons.json (lunar days → solar dates by Hồ Ngọc Đức's calendar), rice work
// from living.json's crop calendar (riceStage), sunsets from daynight/sun.js.

// 0 … 1 trapezoid over the clock hour h: rises a→b, full b→c, falls c→d
export function trap(h, a, b, c, d) {
  if (h <= a || h >= d) return 0;
  if (h < b) return (h - a) / (b - a);
  if (h <= c) return 1;
  return (d - h) / (d - c);
}

/** Crowd at an ordinary market: busiest in the early morning (chợ sáng), a small afternoon market, shut at night. */
export const marketLevel = (h) => Math.max(trap(h, 4.5, 5.5, 8.5, 11), 0.3 * trap(h, 10.5, 11, 15.5, 16.5), 0.55 * trap(h, 15.5, 16.5, 18, 19.5));
/** Floating markets trade at dawn and early morning only. */
export const floatingLevel = (h) => trap(h, 4.5, 5.25, 8, 10);
/** People at work in the fields: morning and afternoon, a midday break. */
export const fieldLevel = (h) => Math.max(trap(h, 5.5, 6.5, 10.5, 11.5), trap(h, 13.5, 14.5, 17, 18));
/** Rush hour (school and work): {level, dir}: dir +1 heading into town (around 6:30), −1 heading home (around 16:30). */
export function rush(h) {
  const am = trap(h, 5.75, 6.5, 7.25, 8.25), pm = trap(h, 15.75, 16.5, 17.75, 19);
  return am >= pm ? { level: am, dir: 1 } : { level: pm, dir: -1 };
}

/** The rice work a stage brings (living/calendar.js riceStage): who is in the paddy. */
export const WORK = { plant: "planting", grow: "tending", ripe: "tending", harvest: "harvest", fallow: "fallow" };

/** Vietnam calendar date (UTC+7) of ms as "YYYY-MM-DD". */
export const vnDate = (ms) => new Date(ms + 7 * 36e5).toISOString().slice(0, 10);

/** The festivals (seasons.json festivals) held on the Vietnam date of ms. */
export function festivalsOn(list, ms) {
  const d = vnDate(ms); // (solar is keyed by the LUNAR year: a month-11/12 festival of 2025 falls in January 2026)
  return (list || []).filter((f) => Object.values(f.solar || {}).includes(d));
}

/** The vehicles of an era (illustrative): bicycles before 2000, motorbikes after, cars joining from 2020. year null = now. */
export function eraOf(year) {
  const y = year ?? new Date().getFullYear();
  return y < 2000 ? "bicycle" : y < 2020 ? "motorbike" : "car";
}

/** A stable 0..1 hash of two integers. */
export function hash(a, b) {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}
