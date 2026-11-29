// The moon, pure functions (no DOM; tested by moon.test.mjs in node).
//
// New moons: Meeus, "Astronomical Algorithms" ch. 49 (truncated), the NewMoon(k) of Hồ Ngọc Đức's Vietnamese lunar
// calendar (k counted from the new moon of 1900-01-01). The lunar day of a date is counted the way that calendar does
// it: the month starts on the Vietnam (UTC+7) date of the new moon, so day = date − that date + 1.
// Phase and position: the Astronomical Almanac's low-precision moon (~0.3° in longitude) and sun (~0.01°), with the
// illuminated fraction from the elongation, and altitude / azimuth for an observer (no refraction or parallax).
const RAD = Math.PI / 180;
const TZ = 7; // Vietnam, hours east of UTC

/** Julian day (UT, approximately: TT − ΔT as in Hồ Ngọc Đức's code) of new moon number k (k = 0: 1900-01-01). */
export function newMoon(k) {
  const T = k / 1236.85, T2 = T * T, T3 = T2 * T;
  let jd = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
  jd += 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * RAD);
  const M = (359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3) * RAD; // sun's mean anomaly
  const Mp = (306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3) * RAD; // moon's mean anomaly
  const F = (21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3) * RAD; // moon's argument of latitude
  let c = (0.1734 - 0.000393 * T) * Math.sin(M) + 0.0021 * Math.sin(2 * M);
  c += -0.4068 * Math.sin(Mp) + 0.0161 * Math.sin(2 * Mp) - 0.0004 * Math.sin(3 * Mp);
  c += 0.0104 * Math.sin(2 * F) - 0.0051 * Math.sin(M + Mp) - 0.0074 * Math.sin(M - Mp);
  c += 0.0004 * Math.sin(2 * F + M) - 0.0004 * Math.sin(2 * F - M) - 0.0006 * Math.sin(2 * F + Mp);
  c += 0.001 * Math.sin(2 * F - Mp) + 0.0005 * Math.sin(2 * Mp + M);
  const dT = T < -11 ? 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3
    : -0.000278 + 0.000265 * T + 0.000262 * T2;
  return jd + c - dT;
}

/** The Julian day number of the Vietnam calendar date at time ms. */
export const vnDayNumber = (ms) => Math.floor((ms + TZ * 36e5) / 864e5) + 2440588;
const newMoonDay = (k) => Math.floor(newMoon(k) + 0.5 + TZ / 24);

/** Day of the Vietnamese lunar month (1 … 30) at time ms. */
export function lunarDay(ms) {
  const d = vnDayNumber(ms);
  const k = Math.floor((d - 2415021.076998695) / 29.530588853);
  let start = newMoonDay(k + 1);
  if (start > d) start = newMoonDay(k);
  if (start > d) start = newMoonDay(k - 1);
  return d - start + 1;
}

// Low-precision moon (ecliptic longitude / latitude, degrees) and sun longitude, T in Julian centuries from J2000.
const sd = (x) => Math.sin(x * RAD), cd = (x) => Math.cos(x * RAD);
function moonEcl(T) {
  const lam = 218.32 + 481267.881 * T + 6.29 * sd(135.0 + 477198.87 * T) - 1.27 * sd(259.3 - 413335.36 * T)
    + 0.66 * sd(235.7 + 890534.22 * T) + 0.21 * sd(269.9 + 954397.74 * T) - 0.19 * sd(357.5 + 35999.05 * T)
    - 0.11 * sd(186.5 + 966404.03 * T);
  const bet = 5.13 * sd(93.3 + 483202.02 * T) + 0.28 * sd(228.2 + 960400.89 * T) - 0.28 * sd(318.3 + 6003.15 * T)
    - 0.17 * sd(217.6 - 407332.21 * T);
  return [lam, bet];
}
function sunLon(n) { // n: days from J2000
  const g = 357.528 + 0.9856003 * n;
  return 280.46 + 0.9856474 * n + 1.915 * sd(g) + 0.02 * sd(2 * g);
}

/** {fraction (0 … 1 lit), waxing, alt, az (degrees; az from north through east)} for time ms and an observer at
 *  lat / lon (degrees). `out` is filled and returned (no allocation per call). */
export function moonState(ms, lat, lon, out = {}) {
  const jd = ms / 864e5 + 2440587.5, n = jd - 2451545, T = n / 36525;
  const [lam, bet] = moonEcl(T);
  const dl = ((lam - sunLon(n)) % 360 + 360) % 360; // moon east of the sun: 0 … 180 waxing
  const cosE = cd(bet) * cd(dl); // cos elongation
  out.fraction = (1 - cosE) / 2;
  out.waxing = dl < 180;
  const eps = 23.439 - 0.0000004 * n;
  const ra = Math.atan2(sd(lam) * cd(eps) - Math.tan(bet * RAD) * sd(eps), cd(lam));
  const dec = Math.asin(sd(bet) * cd(eps) + cd(bet) * sd(eps) * sd(lam));
  const gmst = (280.46061837 + 360.98564736629 * n) * RAD;
  const H = gmst + lon * RAD - ra, p = lat * RAD;
  out.alt = Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(H)) / RAD;
  out.az = ((Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(p) - Math.sin(p) * Math.cos(H)) / RAD) % 360 + 360) % 360;
  return out;
}

// --- the Vietnamese lunar calendar, computed (Hồ Ngọc Đức's algorithm, "Âm lịch Việt Nam": new moons as above, the
// sun's longitude for the major solar terms, month 11 = the month holding the winter solstice, the leap month = the
// first month without a major term; Vietnam time UTC+7). Valid 1900–2100 (tested against the Tết and festival dates of
// living.json / seasons.json and the day count above). Replaces the per-year tables for every consumer (core/clock.js).
/** Julian day number of a Gregorian date. */
export function jdFromDate(d, m, y) {
  const a = Math.floor((14 - m) / 12), yy = y + 4800 - a, mm = m + 12 * a - 3;
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
}
/** Gregorian [d, m, y] of a Julian day number. */
export function jdToDate(jd) {
  const t = new Date((jd - 2440588) * 864e5);
  return [t.getUTCDate(), t.getUTCMonth() + 1, t.getUTCFullYear()];
}
function sunLongitude(jdn) { // radians, 0 … 2π (low precision)
  const T = (jdn - 2451545.0) / 36525, T2 = T * T;
  const M = 357.5291 + 35999.0503 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
  const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
  const DL = (1.9146 - 0.004817 * T - 0.000014 * T2) * Math.sin(RAD * M) + (0.019993 - 0.000101 * T) * Math.sin(RAD * 2 * M) + 0.00029 * Math.sin(RAD * 3 * M);
  const L = (L0 + DL) * RAD;
  return L - 2 * Math.PI * Math.floor(L / (2 * Math.PI));
}
const sunTerm = (day) => Math.floor((sunLongitude(day - 0.5 - TZ / 24) / Math.PI) * 6); // 0 … 11
function month11(y) {
  const k = Math.floor((jdFromDate(31, 12, y) - 2415021) / 29.530588853);
  const nm = newMoonDay(k);
  return sunTerm(nm) >= 9 ? newMoonDay(k - 1) : nm;
}
function leapOffset(a11) {
  const k = Math.floor((a11 - 2415021.076998695) / 29.530588853 + 0.5);
  let i = 1, arc = sunTerm(newMoonDay(k + i)), last;
  do { last = arc; i++; arc = sunTerm(newMoonDay(k + i)); } while (arc !== last && i < 14);
  return i - 1;
}
/** Gregorian date (Vietnam) → {day, month, year, leap} of the Vietnamese lunar calendar. */
export function solarToLunar(d, m, y) {
  const dn = jdFromDate(d, m, y), k = Math.floor((dn - 2415021.076998695) / 29.530588853);
  let start = newMoonDay(k + 1);
  if (start > dn) start = newMoonDay(k);
  let a11 = month11(y), b11 = a11, year;
  if (a11 >= start) { year = y; a11 = month11(y - 1); } else { year = y + 1; b11 = month11(y + 1); }
  const day = dn - start + 1, diff = Math.floor((start - a11) / 29);
  let leap = false, month = diff + 11;
  if (b11 - a11 > 365) {
    const lo = leapOffset(a11);
    if (diff >= lo) { month = diff + 10; if (diff === lo) leap = true; }
  }
  if (month > 12) month -= 12;
  if (month >= 11 && diff < 4) year -= 1;
  return { day, month, year, leap };
}
/** Lunar date → Gregorian [d, m, y], or null when that leap month does not exist. */
export function lunarToSolar(day, month, year, leap = false) {
  let a11, b11;
  if (month < 11) { a11 = month11(year - 1); b11 = month11(year); } else { a11 = month11(year); b11 = month11(year + 1); }
  const k = Math.floor(0.5 + (a11 - 2415021.076998695) / 29.530588853);
  let off = month - 11;
  if (off < 0) off += 12;
  if (b11 - a11 > 365) {
    const lo = leapOffset(a11);
    let lm = lo - 2;
    if (lm < 0) lm += 12;
    if (leap && month !== lm) return null;
    if (leap || off >= lo) off += 1;
  } else if (leap) return null;
  return jdToDate(newMoonDay(k + off) + day - 1);
}
/** The lunar date at time ms (Vietnam time). */
export function lunarDate(ms) {
  const t = new Date(ms + TZ * 36e5);
  return solarToLunar(t.getUTCDate(), t.getUTCMonth() + 1, t.getUTCFullYear());
}
/** "YYYY-MM-DD" of mùng 1 Tết of lunar year y. */
export function tetDate(y) {
  const [d, m, yy] = lunarToSolar(1, 1, y);
  return `${yy}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
