// Regional life (phase R): the pure clock and LOD rules of ext/regions (no DOM, tested by regions.test.mjs).
// Times are Vietnam local (UTC+7). The places, months, weekdays and quoted hours come from regions.json; the default
// hours below (a market morning, breakfast) are typical and illustrative, and the map's notes say so.

export const VN_MS = 7 * 3600e3;

/** Vietnam-local calendar parts: y, m (1–12), d, wd (0 = Sunday), h (decimal hours). */
export function clock(ms) {
  const d = new Date(ms + VN_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay(), h: d.getUTCHours() + d.getUTCMinutes() / 60 };
}

/** 0 outside [a, d], ramps up over [a, b], 1 over [b, c], down over [c, d]. */
export function trap(h, a, b, c, d) {
  if (h <= a || h >= d) return 0;
  if (h < b) return (h - a) / (b - a);
  if (h <= c) return 1;
  return (d - h) / (d - c);
}
export const smooth = (a, b, x) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };

/** In season: months null = all year. */
export const inSeason = (it, m) => !it.months || it.months.includes(m);

// typical hours where the source gives none (illustrative): highland market mornings, floating markets at dawn
export const DEFAULT_HOURS = { highland: [6, 13], floating: [5, 9] };
/** How busy a market is now, 0…1: its weekday (a weekly market; 0 = Sunday) or its lunar date (once a year), then its
 *  hours (quoted, else typical) with a 45-minute ramp at each end. A lunar-dated market has its solar dates per year
 *  (it.solar, from the build's lunar calendar); a year without one: not shown. */
export const isoDate = (c) => `${c.y}-${String(c.m).padStart(2, "0")}-${String(c.d).padStart(2, "0")}`;
export function marketLevel(it, c) {
  if (it.weekday != null && c.wd !== it.weekday) return 0;
  if (it.lunar && it.solar?.[c.y] !== isoDate(c)) return 0;
  if (!inSeason(it, c.m)) return 0;
  const [a, b] = it.hours || DEFAULT_HOURS[it.kind] || [6, 12];
  return trap(c.h, a - 0.75, a, b, b + 0.75);
}

/** Steam over a dish's place: breakfast dishes (the source says so) 5:30–9:30, the others at lunch and dinner; a breakfast
 *  glow for every dish in the morning so each region's food shows at the national view. Typical hours, illustrative. */
export function steamLevel(it, h) {
  const bf = trap(h, 5.25, 6, 8.75, 9.75);
  if (it.meal === "breakfast") return bf;
  return Math.max(0.55 * bf, trap(h, 10.25, 11, 12.75, 13.5), trap(h, 16.75, 17.5, 19.5, 20.5));
}

/** Daylight work (boats, cyclos, horses, pickers): 0…1 from the sun's elevation in degrees at the place. */
export const dayLevel = (elev) => smooth(-4, 6, elev);
/** Coffee picking: in the item's months, working hours 6:30–16:30 (typical). */
export const pickLevel = (it, c) => (inSeason(it, c.m) ? trap(c.h, 6, 6.75, 16, 16.75) : 0);

/** A season's colour stage for a landscape this month: the item's stage (st: the data's, kept apart from the per-minute
 *  it.stage) when in season, null out of season. Year-round kinds return their kind. */
export function stageOf(it, m) {
  if (!inSeason(it, m)) return null;
  return it.st || it.stage || it.kind;
}

/** Contiguous month runs, wrapping over the new year: [11, 12, 1] → [[11, 1]]; [2, 3, 9, 10] → [[2, 3], [9, 10]]. */
export function monthRuns(months) {
  if (!months?.length) return [];
  const set = new Set(months);
  if (set.size === 12) return [[1, 12]];
  let start = 1;
  while (set.has(start) && set.has(((start + 10) % 12) + 1)) start++; // a month whose previous month is not in the set
  const runs = [];
  for (let k = 0; k < 12; k++) {
    const m = ((start - 1 + k) % 12) + 1;
    if (!set.has(m)) continue;
    const prev = ((m + 10) % 12) + 1;
    if (runs.length && runs[runs.length - 1][1] === prev) runs[runs.length - 1][1] = m;
    else runs.push([m, m]);
  }
  return runs;
}

/** Icon size in css px for hex radius Rpx: readable at the national view, growing with the zoom, capped. */
export const iconPx = (Rpx) => Math.max(17, Math.min(44, 12 + Rpx * 1.3));
/** LOD tiers by hex radius (css px): far (national: glyphs and pulses), mid (region: sprites, a few figures), near. */
export const MID_RPX = 7, NEAR_RPX = 18;

/** Deterministic 0…1 hash of an integer (and a salt). */
export function hash01(k, salt = 0) {
  let x = (k * 374761393 + salt * 668265263) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** Screen-space declutter: a coarse grid of cells, each taken by the first icon placed in it (callers place the most
 *  important first). Reused between frames (no allocation once sized). */
export function declutter() {
  let bins = new Uint8Array(0), bw = 0, bh = 0, B = 24;
  return {
    reset(w, h, cell) {
      B = cell; bw = Math.ceil(w / B) + 2; bh = Math.ceil(h / B) + 2;
      if (bins.length < bw * bh) bins = new Uint8Array(bw * bh); else bins.fill(0, 0, bw * bh);
    },
    take(sx, sy) {
      const i = Math.floor(sx / B) + 1, j = Math.floor(sy / B) + 1;
      if (i < 0 || j < 0 || i >= bw || j >= bh) return false;
      const k = j * bw + i;
      if (bins[k]) return false;
      bins[k] = 1;
      return true;
    },
  };
}
