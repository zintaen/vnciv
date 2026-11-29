import { t, lang } from "./i18n.js";

// Numbers follow the page language: English 9,543,600 / 1.5M; Vietnamese 9.543.600 / 1,5M (thousands ".", decimal ",").
const VI = lang === "vi";
const LOCALE = VI ? "vi-VN" : "en-US";
/** Vietnamese alphabetical order (a ă â b c d đ …, tones second) for place names, in either page language. */
let coll = null; // (made on first use: building a collator is a few ms of the page's start)
export const viOrder = (a, b) => (coll ??= new Intl.Collator("vi").compare)(a, b);
/** A plain number string ("1.5", "-0.04") with the language's decimal mark. */
export const dec = (x) => (VI ? String(x).replace(".", ",") : String(x));
/** x to d decimals, halves away from zero (4.05 → "4.1": toFixed gives "4.0", as 4.05 is stored as 4.0499…), with the
 *  language's decimal mark. */
export const fixed = (x, d = 0) => {
  const k = 10 ** d, r = Math.sign(x) * Math.round(Math.abs(x) * k * (1 + Number.EPSILON)) / k;
  return dec((Number.isFinite(r) ? r : x).toFixed(d));
};

const UNITS = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]];
// A value that rounds up to 1000 of a unit reads as 1 of the next one ("1.0M", not "1000K"; e.g. 999,600 people).
function rollover(n, fmt) {
  const s = fmt(n);
  const m = /^-?1000(?:\.0+)?([KMB])$/.exec(s);
  if (!m) return s;
  const i = UNITS.findIndex(([, u]) => u === m[1]);
  return fmt(Math.sign(n) * UNITS[i - 1][0]);
}

function compactEn(n) {
  const a = Math.abs(n);
  if (a >= 1e12) return (n / 1e12).toFixed(a >= 1e13 ? 1 : 2) + "T";
  if (a >= 1e9) return (n / 1e9).toFixed(a >= 1e11 ? 0 : 1) + "B";
  if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e8 ? 0 : 1) + "M";
  if (a >= 1e3) return (n / 1e3).toFixed(a >= 1e5 ? 0 : 1).replace(/\.0$/, "") + "K";
  return String(Math.round(n));
}
// Vietnamese reads million/billion as words: 1,5 tr (triệu), 529 tỷ; non-breaking spaces keep a figure on one line; input parsing still takes K/M/B.
const VI_UNIT = { K: "K", M: "\u00a0tr", B: "\u00a0tỷ", T: "\u00a0nghìn\u00a0tỷ" }; // K stays: "50K" is everyday Vietnamese
export const viUnits = (s) => (VI ? s.replace(/([KMBT])$/, (u) => VI_UNIT[u]) : s);
export function compact(n) {
  if (n == null || Number.isNaN(n)) return "–";
  return viUnits(dec(rollover(n, compactEn)));
}

const neg = (n, f) => (n < 0 ? "−" + f(-n) : f(n)); // "−$2", not "$-2"
export const money = (n) => (n == null || Number.isNaN(n) ? "–" : neg(n, (v) => "$" + compact(v)));
let nf = null; // one formatter (toLocaleString builds one per call: thousands of calls while the map starts)
export const int = (n) => (n == null || Number.isNaN(n) ? "–" : (nf ??= new Intl.NumberFormat(LOCALE)).format(Math.round(n)));
export const dollars = (n) => (n == null || Number.isNaN(n) ? "–" : neg(Math.round(n), (v) => "$" + int(v)));
// A non-zero share too small for d decimals reads "<0.1%" (or ">−0.1%"), never "0.0%" / "-0.0%" (a $8.5M FDI share).
export function pct(x, d = 1) {
  if (x == null || Number.isNaN(x)) return "–";
  const v = x * 100, step = 10 ** -d;
  if (v !== 0 && Math.abs(v) < step / 2) return `${v < 0 ? ">−" : "<"}${fixed(step, d)}%`;
  return fixed(v, d) + "%";
}

export function yieldValue(y, v) {
  return y.unit === "usd" ? money(v) : y.unit === "tonnes" ? (v == null ? "–" : compact(v) + (VI ? "\u00a0tấn" : " t")) : compact(v);
}

function popShortEn(n) {
  if (n >= 1e7) return Math.round(n / 1e6) + "M";
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  return Math.round(n / 1e3) + "K";
}
export const popShort = (n) => viUnits(dec(rollover(n, popShortEn)));

/** A resource site's second line: operator, opening year, farm count (data fields, words via t()). Plain text;
 *  siteDetailHtml marks the operator (a proper name) translate="no". */
export function siteDetailHtml(it) {
  const rest = siteDetail({ ...it, detail: null });
  const op = it.detail ? `<span translate="no">${esc(it.detail)}</span>` : "";
  return [op, esc(rest)].filter(Boolean).join(", ");
}

export function siteDetail(it) {
  const parts = [];
  if (it.detail) parts.push(it.detail);
  if (it.since) parts.push(t("since {y}", { y: it.since }));
  if (it.farms) parts.push(t(it.farms === 1 ? "1 farm" : "{n} farms", { n: it.farms }));
  return parts.join(", ");
}

/** An airport name through the translated patterns: "Noi Bai International Airport" → "Sân bay quốc tế Noi Bai" (vi).
 *  "A / B" names are split; anything else is shown as it is. */
// Official Vietnamese names (infrastructure.json name_vi, from Wikidata / Wikipedia tiếng Việt) by the English name;
// filled by main.js when infrastructure.json loads.
const AIRPORT_VI = new Map();
export function setAirportNames(airports) {
  for (const a of airports || []) if (a?.name && a.name_vi) AIRPORT_VI.set(a.name, a.name_vi);
}
export const airportName = (s) => (VI && AIRPORT_VI.get(s)) || String(s ?? "").split(" / ").map((p) => {
  const m = /^(.+?) (International Airport|Air Base|Airport)$/.exec(p);
  return m ? t(`{name} ${m[2]}`, { name: m[1] }) : p;
}).join(" / ");

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// The nine centrally-run cities (thành phố trực thuộc trung ương): the six of July 2025, plus Đồng Nai (30 Apr 2026),
// Quảng Ninh (1 Sep 2026, Resolution 36/2026/QH16) and Bắc Ninh (20 Sep 2026, Resolution 39/2026/QH16).
const CENTRAL = new Set(["HN", "HCM", "HPH", "DNA", "CTH", "HUE", "DNI", "QNI", "BNI"]);
/** What one province is called: "Tỉnh" / "Thành phố" (vi), "Province" / "Municipality" (en). Takes a state or abbr. */
export function kindOf(s) {
  const city = CENTRAL.has(typeof s === "string" ? s : s?.abbr);
  return VI ? (city ? "Thành phố" : "Tỉnh") : city ? "Municipality" : "Province";
}
