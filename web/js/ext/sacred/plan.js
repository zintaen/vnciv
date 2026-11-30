// Landscapes & sacred places (stream N4): the pure rules the 2D atlas and role-play wiring will use (no DOM, no app;
// sacred.test.mjs). Data: sacred.json (worship types, lunar months, lights, waterfalls, cemeteries, tombs, islands,
// ranges, ridges, ferries), sacred_rivers.json (waterway network: rivers + names; canal and stream
// lines in sacred_rivers_canal.json / sacred_rivers_stream.json, loaded by riverLoader when first drawn), sacred_quotes.json (crowd calendar, cloud / snow /
// beach seasons, each quoted or marked illustrative), sacred_relics.json (national relics). Times are Vietnam local
// (UTC+7).

const VN_MS = 7 * 3600e3;
const DAY = 86400e3;

// --- paths -----------------------------------------------------------------------------------------------------------

/** Decode a delta path ([x0, y0, dx1, dy1, …] in 1/q map units, from index `from`) into a Float32Array of map units. */
export function decodePath(a, from = 0, q = 2) {
  const n = (a.length - from) >> 1, out = new Float32Array(n * 2);
  let x = 0, y = 0;
  for (let i = 0; i < n; i++) {
    x += a[from + 2 * i]; y += a[from + 2 * i + 1];
    out[2 * i] = x / q; out[2 * i + 1] = y / q;
  }
  return out;
}

/** Bounding box [minX, minY, maxX, maxY] of a decoded path (for viewport culling). */
export function bbox(p) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i < p.length; i += 2) {
    if (p[i] < a) a = p[i]; if (p[i] > c) c = p[i];
    if (p[i + 1] < b) b = p[i + 1]; if (p[i + 1] > d) d = p[i + 1];
  }
  return [a, b, c, d];
}

/** Waterway classes drawn at this zoom (hex radius on screen, px): sacred_rivers.json rpx = {river: 4, canal: 10, stream: 18}. */
export const riverClasses = (rpx, Rpx) => Object.keys(rpx).filter((c) => Rpx >= rpx[c]);

/** Lazy waterway lines: sacred_rivers.json holds the river lines and names; canal and stream lines live in R.parts
 *  files. The returned function gives {cls: lines} for the classes drawn at this zoom that are loaded, and starts
 *  fetching a part (fetchJson(file) → Promise) the first time its class is needed; onLoad(cls) fires when it lands
 *  (redraw then). A failed fetch is retried on the next call. */
export function riverLoader(R, fetchJson, onLoad = () => {}) {
  const lines = { ...R.lines }, pending = {};
  return (Rpx) => {
    const out = {};
    for (const c of riverClasses(R.rpx, Rpx)) {
      if (lines[c]) out[c] = lines[c];
      else if (R.parts?.[c] && !pending[c]) {
        pending[c] = fetchJson(R.parts[c]).then((p) => { lines[c] = p.lines; onLoad(c); }, () => { delete pending[c]; });
      }
    }
    return out;
  };
}

/** Line width (px) of a waterway class at a zoom: rivers widest; never under a hairline. */
export function riverWidth(cls, Rpx) {
  const base = { river: 0.06, canal: 0.035, stream: 0.025 }[cls] ?? 0.03;
  return Math.max(0.6, Math.min(cls === "river" ? 4 : 2.5, base * Rpx));
}

/** Flow: a point `s` (0..1, wrapping) moving downstream along the line at `speed` lengths per minute — lines run
 *  downstream in the data, so phase only grows. Used for a few slow chevrons when the map is still (not a loop). */
export const flowPhase = (ms, speed = 0.05) => ((ms / 60e3) * speed) % 1;

// --- calendar ----------------------------------------------------------------------------------------------------------

/** Vietnam-local {y, m, d, wd (0 = Sunday), h} of a UTC instant. */
export function vnDate(ms) {
  const t = new Date(ms + VN_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), wd: t.getUTCDay(),
    h: t.getUTCHours() + t.getUTCMinutes() / 60 };
}

const dayNo = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY;

/** Lunar date {year, month, day, leap} of a Vietnam-local day, from sacred.json calendar.lunar_months
 *  ({year: [[month, leap, first_day ISO, days], …]}); null outside the table's years. */
export function lunarOf(ms, table) {
  const v = vnDate(ms), n = Date.UTC(v.y, v.m - 1, v.d) / DAY;
  for (const y of [v.y, v.y - 1]) {
    for (const [month, leap, first, days] of table[y] || []) {
      const k = n - dayNo(first);
      if (k >= 0 && k < days) return { year: y, month, day: k + 1, leap: !!leap };
    }
  }
  return null;
}

/** Solar ISO date of lunar day/month (the regular month) of lunar year y, or null. */
export function solarOf(y, month, day, table) {
  const r = (table[y] || []).find(([m, leap]) => m === month && !leap);
  if (!r || day > r[3]) return null;
  return new Date((dayNo(r[2]) + day - 1) * DAY).toISOString().slice(0, 10);
}

/** The lunar-month table lunarOf / ruleOn / crowdLevel / nightTouch read ({lunar year: [[month, leap, first ISO, days]]})
 *  for lunar years y − 1 and y, computed by core/clock (lunarToSolar(day, month, year, leap) → [d, m, y] | null), so
 *  the calendar is the app's one clock and never sacred.json's table. */
export function clockTable(y, lunarToSolar) {
  const T = {}, at = (r) => Date.UTC(r[2], r[1] - 1, r[0]) / DAY;
  for (const ly of [y - 1, y]) {
    const starts = [];
    for (let m = 1; m <= 12; m++) for (const leap of [0, 1]) { const r = lunarToSolar(1, m, ly, !!leap); if (r) starts.push([m, leap, at(r)]); }
    starts.sort((a, b) => a[2] - b[2]).push([0, 0, at(lunarToSolar(1, 1, ly + 1))]);
    T[ly] = starts.slice(0, -1).map((r, i) => [r[0], r[1], new Date(r[2] * DAY).toISOString().slice(0, 10), starts[i + 1][2] - r[2]]);
  }
  return T;
}

const inList = (list, v) => !list?.length || list.includes(v);
/** Hours window [a, b] (decimal hours, may wrap over midnight); null = all day. */
export const inHours = (w, h) => !w || (w[0] <= w[1] ? h >= w[0] && h < w[1] : h >= w[0] || h < w[1]);

/** True when a dated rule applies on this instant. rule: {cal: "lunar" | "solar" | "weekly" | "daily", months?, days?,
 *  weekdays? (0 = Sunday), hours? [a, b]}; lunar rules use the lunar month/day (leap months count as their month). */
export function ruleOn(rule, ms, table) {
  const v = vnDate(ms);
  if (!inHours(rule.hours, v.h)) return false;
  if (rule.cal === "daily") return true;
  if (rule.cal === "weekly") return inList(rule.weekdays, v.wd);
  if (rule.cal === "solar") {
    if (rule.range) { // ["MM-DD", "MM-DD"], inclusive, may wrap over New Year
      const k = String(v.m).padStart(2, "0") + "-" + String(v.d).padStart(2, "0"), [a, b] = rule.range;
      return a <= b ? k >= a && k <= b : k >= a || k <= b;
    }
    return inList(rule.months, v.m) && inList(rule.days, v.d);
  }
  if (rule.cal === "lunar") {
    const l = lunarOf(ms, table);
    return !!l && inList(rule.months, l.month) && inList(rule.days, l.day);
  }
  return false;
}

/** Crowd level 0–3 at a place of worship of `type` (sacred.json worship.types) now: the highest `level` of the crowd
 *  rules (sacred_quotes.json crowd) that name the type and apply; 1 when none does (a quiet day). */
export function crowdLevel(type, ms, rules, table) {
  let lv = 1;
  for (const r of rules) if (r.types?.includes(type) && ruleOn(r, ms, table)) lv = Math.max(lv, r.level ?? 2);
  return lv;
}

/** Month in a season list (null / empty = all year). */
export const inSeason = (months, m) => !months?.length || months.includes(m);

/** Snow at a sacred_quotes.json snow place: only in the quoted season AND on a live cold day (tempC ≤ max_temp_c);
 *  never from the month alone (snow is rare). Unknown temperature = no snow. */
export const snowShown = (season, m, tempC) =>
  tempC != null && Number.isFinite(+tempC) && +tempC <= (season.max_temp_c ?? 0) && inSeason(season.months, m);

// --- lights ------------------------------------------------------------------------------------------------------------

const FLASH = 0.5, LONG = 2, GAP = 1; // seconds: IALA-typical flash, long flash and in-group eclipse (illustrative)

/** A light's cycle as [[on (bool), seconds], …] summing to its period. From its OSM sequence ("0.5+(1.5),0.5+(5.5)":
 *  plain = light, (bracketed) = dark) when given — exact; else built from character, group and period with typical
 *  flash lengths (the character, group and period are the light's own; the in-period timing is illustrative). */
export function lightCycle(l) {
  const { char, group, period, sequence } = l;
  if (sequence) {
    const out = [];
    for (const m of String(sequence).matchAll(/(\()?\s*(\d+(?:\.\d+)?)\s*\)?/g)) out.push([!m[1], +m[2]]);
    if (out.length) return out;
  }
  const c = String(char || "").replace(/^Al\./, "");
  if (!c || c === "F") return [[true, 1]];
  if (c === "Q" || c === "VQ") {
    const p = c === "Q" ? 1 : 0.5;
    return [[true, p * 0.3], [false, p * 0.7]];
  }
  const P = +period || 0;
  if (c === "Iso") return [[true, (P || 4) / 2], [false, (P || 4) / 2]];
  const groups = String(group || "1").split("+").map((g) => Math.max(1, parseInt(g, 10) || 1));
  const on = c === "LFl" ? LONG : FLASH, occ = c === "Oc";
  const cyc = [];
  groups.forEach((n, gi) => {
    for (let k = 0; k < n; k++) {
      cyc.push([!occ, on]);
      if (k < n - 1) cyc.push([occ, GAP]);
    }
    if (gi < groups.length - 1) cyc.push([occ, GAP * 2]);
  });
  const used = cyc.reduce((s, [, d]) => s + d, 0);
  cyc.push([occ, Math.max(GAP, P ? P - used : GAP * 2)]);
  return cyc;
}

/** Is the light shining at t seconds (any clock)? */
export function lightOn(cycle, t) {
  const P = cycle.reduce((s, [, d]) => s + d, 0);
  let x = ((t % P) + P) % P;
  for (const [on, d] of cycle) { if (x < d) return on; x -= d; }
  return cycle[cycle.length - 1][0];
}

/** Beam colour (hex) from OSM seamark colour names. */
export const LIGHT_COLOURS = { white: "#fff6d8", red: "#ff5a4a", green: "#4cff8a", yellow: "#ffd23f" };
export const lightColour = (name) => LIGHT_COLOURS[String(name || "white").split(";")[0]] || LIGHT_COLOURS.white;

/** Beam reach on the map (map units) from the nominal range in nautical miles (1 nm = 1.852 km, 1 unit = 0.2 km),
 *  capped so a 25 nm light does not flood the map: a drawn glow, not a chart. */
export const beamUnits = (rangeNm) => Math.min(60, Math.max(4, (+rangeNm || 5) * 1.852 / 0.2 * 0.25));

// --- what to draw (2D sprites) and build (3D kit) --------------------------------------------------------------------

// 2D atlas: sprite kind per worship type and landmark kind. have = drawn in an existing sheet (sprites-r.json "cham",
// "khmer"); need = a new sprite the art stream must draw (one small isometric icon each, day + lit-night variant).
export const SPRITES = {
  chua: { need: "pagoda" }, chua_khmer: { have: "sprites-r:khmer" }, thap_cham: { have: "sprites-r:cham" },
  dinh: { need: "dinh" }, den: { need: "temple" }, mieu: { need: "shrine" }, phu: { need: "temple" },
  nha_tho_ho: { need: "family_hall" }, van_mieu: { need: "temple" }, chinese: { need: "assembly_hall" },
  nha_tho: { need: "church" }, tin_lanh: { need: "church_small" }, cao_dai: { need: "caodai" },
  hoa_hao: { need: "pagoda_small" }, masjid: { need: "mosque" }, hindu: { need: "hindu_temple" },
  folk: { need: "shrine" }, other: { need: "shrine" },
  lighthouse: { need: "lighthouse" }, waterfall: { need: "waterfall" }, cemetery: { need: "martyrs_cemetery" },
  tomb: { need: "royal_tomb" }, flag_tower: { need: "flag_tower" }, old_house: { need: "old_house" },
  well: { need: "well" }, ferry_pha: { have: "sprites-v:pha" }, ferry_tau: { have: "sprites-v:fast_ferry" },
  ferry_do: { have: "sprites:sampan" }, ferry: { have: "sprites:ghe" },
};

// Role-play: 3D kit asset per architecture type. have = in web/assets/game/kit.json; need = a new Blender model.
export const KIT = {
  chua: { need: "pagoda_gate_hall (tam quan + tiled curved roof)" }, chua_khmer: { need: "khmer_vihara (stacked naga roof)" },
  thap_cham: { need: "cham_tower (brick kalan)" }, dinh: { need: "dinh_hall (low wide roof, curled ridge)" },
  den: { need: "temple_hall" }, mieu: { need: "shrine_small" }, phu: { need: "temple_hall" },
  nha_tho_ho: { need: "family_hall" }, van_mieu: { need: "temple_hall" }, chinese: { need: "assembly_hall" },
  nha_tho: { have: "lm_ducba (cathedrals)", need: "church_parish (gable + bell tower)" },
  tin_lanh: { need: "church_small" }, cao_dai: { need: "caodai_temple (twin towers, divine eye)" },
  hoa_hao: { need: "pagoda_small" }, masjid: { need: "mosque_small" }, hindu: { need: "hindu_gopuram" },
  folk: { need: "shrine_small" }, other: { need: "shrine_small" },
  lighthouse: { need: "lighthouse (tower + lantern, beam light)" }, waterfall: { need: "waterfall (water sheet + mist)" },
  cemetery: { need: "martyrs_cemetery (gate, obelisk, grave rows)" }, tomb: { need: "royal_tomb (stele pavilion, mandarin statues)" },
  flag_tower: { need: "flag_tower" }, ferry_pha: { have: "boat_pha" }, ferry_tau: { have: "boat_fastferry" },
  ferry_do: { have: "boat_sampan" }, ferry: { have: "boat_ghe" },
};

/** Icon kind for a worship row of poi.json (by sacred.json worship.type[i] and its types list). */
export const worshipKind = (types, typeIdx) => types[typeIdx] ?? "other";

// Night touches (illustrative, not data): Christmas lights at churches 20–26 December evenings; lanterns at pagodas on
// rằm and mùng 1 evenings and around Phật Đản. The wiring applies them as a light tint, never as continuous animation.
export function nightTouch(type, ms, table) {
  const v = vnDate(ms);
  if (v.h < 17.5 && v.h >= 5) return null;
  if ((type === "nha_tho" || type === "tin_lanh") && v.m === 12 && v.d >= 20 && v.d <= 26) return "christmas";
  const l = lunarOf(ms, table);
  if (["chua", "chua_khmer", "hoa_hao"].includes(type) && l && (l.day === 1 || l.day === 15 || (l.month === 4 && l.day >= 8 && l.day <= 15))) return "lanterns";
  return null;
}
