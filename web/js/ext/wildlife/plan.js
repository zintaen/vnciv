// Wildlife & migration (phase W): the pure clock, season, path and LOD rules of ext/wildlife (no DOM; wildlife.test.mjs).
// Times are Vietnam local (UTC+7). Months, places and hours come from wildlife.json; motion, flock sizes and the icon
// scale are illustrative (the map's notes say so).

const VN_MS = 7 * 3600e3;

/** Vietnam-local month (1–12) and decimal hour. */
export function clock(ms) {
  const d = new Date(ms + VN_MS);
  return { m: d.getUTCMonth() + 1, h: d.getUTCHours() + d.getUTCMinutes() / 60 };
}

/** In season: months null / empty = all year. */
export const inSeason = (months, m) => !months?.length || months.includes(m);

/** Contiguous month runs, wrapping over the new year: [10, 11, 12, 1, 2] → [[10, 2]]; [4, 5, 9] → [[4, 5], [9, 9]]. */
export function monthRuns(months) {
  if (!months?.length) return [];
  const set = new Set(months), out = [];
  if (set.size === 12) return [[1, 12]];
  let start = 1; // begin after a gap so a run over the new year stays whole
  for (let m = 1; m <= 12; m++) if (!set.has(m)) { start = m % 12 + 1; break; }
  let run = null;
  for (let k = 0; k < 12; k++) {
    const m = (start - 1 + k) % 12 + 1;
    if (set.has(m)) { if (run) run[1] = m; else run = [m, m]; } else if (run) { out.push(run); run = null; }
  }
  if (run) out.push(run);
  return out;
}

/** A stopover season's phase this month: "south" in its first two months (arriving from the north), "north" in its last
 *  two (leaving), "stay" between, null outside. months in season order (e.g. [10, 11, 12, 1, 2, 3, 4]). */
export function flywayPhase(months, m) {
  const i = months?.indexOf(m) ?? -1;
  if (i < 0) return null;
  if (months.length <= 3) return i === 0 ? "south" : i === months.length - 1 ? "north" : "stay";
  if (i < 2) return "south";
  if (i >= months.length - 2) return "north";
  return "stay";
}

/** Arrive / leave for a single-place visit (the sarus cranes): first month arrive, last month leave, else stay. */
export function visitPhase(months, m) {
  const i = months?.indexOf(m) ?? -1;
  if (i < 0) return null;
  return i === 0 ? "arrive" : i === months.length - 1 ? "leave" : "stay";
}

/** In the hours window [a, b] (decimal hours, may wrap over midnight). */
export function inHours(win, h) {
  if (!win) return true;
  const [a, b] = win;
  return a <= b ? h >= a && h <= b : h >= a || h <= b;
}

/** Centripetal-ish Catmull–Rom through flat [x0, y0, x1, y1, …] → a denser flat polyline (k steps per span). */
export function smoothPath(p, k = 12) {
  const n = p.length / 2;
  if (n < 3) return Float32Array.from(p);
  const out = [];
  const P = (i) => { const j = Math.max(0, Math.min(n - 1, i)); return [p[2 * j], p[2 * j + 1]]; };
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = P(i - 1), [x1, y1] = P(i), [x2, y2] = P(i + 1), [x3, y3] = P(i + 2);
    for (let s = 0; s < k; s++) {
      const t = s / k, t2 = t * t, t3 = t2 * t;
      out.push(0.5 * (2 * x1 + (-x0 + x2) * t + (2 * x0 - 5 * x1 + 4 * x2 - x3) * t2 + (-x0 + 3 * x1 - 3 * x2 + x3) * t3),
        0.5 * (2 * y1 + (-y0 + y2) * t + (2 * y0 - 5 * y1 + 4 * y2 - y3) * t2 + (-y0 + 3 * y1 - 3 * y2 + y3) * t3));
    }
  }
  out.push(p[2 * n - 2], p[2 * n - 1]);
  return Float32Array.from(out);
}

/** A polyline with its cumulative lengths: {pts, cum, len}. */
export function measure(pts) {
  const n = pts.length / 2, cum = new Float32Array(n);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
  return { pts, cum, len: cum[n - 1] || 0 };
}

/** The point at distance d along a measured polyline (clamped) and the direction there → writes [x, y, dx, dy] into out. */
export function pointAt(L, d, out) {
  const { pts, cum, len } = L, n = cum.length;
  d = Math.max(0, Math.min(len, d));
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= d) lo = mid; else hi = mid; }
  const seg = cum[hi] - cum[lo] || 1, t = (d - cum[lo]) / seg;
  const dx = pts[2 * hi] - pts[2 * lo], dy = pts[2 * hi + 1] - pts[2 * lo + 1];
  out[0] = pts[2 * lo] + dx * t; out[1] = pts[2 * lo + 1] + dy * t; out[2] = dx; out[3] = dy;
  return out;
}

// LOD in hex radius css px (R = 25 map units = 5 km): far = the national view, mid = region view, near = close
export const MID_RPX = 6, NEAR_RPX = 30;
/** Icon size (css px) of a species figure: exaggerated (symbolic), growing with zoom, capped so the new closest zoom
 *  (40 css px per map unit) keeps them legible but not page-sized. */
export function iconPx(Rpx) {
  if (Rpx < MID_RPX) return 18;
  if (Rpx < NEAR_RPX) return 28 + (Rpx - MID_RPX) * 0.5;
  return Math.min(64, 40 + (Rpx - NEAR_RPX) * 0.12);
}
/** How many of a species to draw at one place: 1 far, 2 in the region view, 3 close (flocks are one sprite of seven). */
export const crowd = (Rpx) => (Rpx < MID_RPX ? 1 : Rpx < NEAR_RPX ? 2 : 3);

/** Deterministic 0…1 from two ints. */
export function hash01(a, b = 0) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
