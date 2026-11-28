// Analysis (charts, rankings, scatter, downloads): the data side, no DOM, so node can test it (analysis.test.mjs).
// Every value comes straight from timeline.json `series` (NSO units as published) or, for a province lens with no
// yearly series, from the lens's own per-province figure (cities.json for the 63 former provinces, the lens values
// for the 34). Nothing is interpolated, summed across the 2025 merger or converted.
import { t, lang } from "../../i18n.js";
import { pct, money } from "../../format.js";

// Series labels and groups (timeline.json series ids; the unit comes from the data).
export const GROUPS = [["people", "People"], ["labour", "Work"], ["economy", "Economy"], ["business", "Businesses"],
  ["farm", "Farming, forestry and fishing"], ["living", "Living standards"], ["trade", "Trade and transport"], ["lens", "Map themes without a yearly series"],
  ["hex", "Map themes by 5 km hex (each province's mean)"]];
export const SERIES = {
  population: ["Population", "people"], urban_population: ["Urban population", "people"], population_growth_rate: ["Population growth rate", "people"],
  crude_birth_rate: ["Crude birth rate", "people"], crude_death_rate: ["Crude death rate", "people"], total_fertility_rate: ["Total fertility rate", "people"],
  infant_mortality: ["Infant mortality", "people"], life_expectancy: ["Life expectancy", "people"], sex_ratio: ["Sex ratio", "people"],
  in_migration_rate: ["In-migration rate", "people"], out_migration_rate: ["Out-migration rate", "people"], net_migration_rate: ["Net migration rate", "people"],
  mean_age_first_marriage: ["Mean age at first marriage", "people"], divorces: ["Divorces", "people"], literacy_rate_15plus: ["Literacy (15+)", "people"],
  labour_force: ["Labour force", "labour"], employed_workers: ["Employed workers", "labour"], trained_labour_share: ["Trained workers", "labour"],
  unemployment_rate: ["Unemployment", "labour"], underemployment_rate: ["Underemployment", "labour"], informal_employment_rate: ["Informal employment", "labour"],
  income_per_employee_monthly: ["Monthly income per employed worker", "labour"], labour_productivity: ["Labour productivity", "labour"],
  social_insurance_coverage: ["Social insurance coverage", "labour"], unemployment_insurance_coverage: ["Unemployment insurance coverage", "labour"],
  grdp_per_capita: ["GRDP per person", "economy"], grdp_growth: ["GRDP growth index", "economy"], industrial_production_index: ["Industrial production index", "economy"],
  fdi_projects: ["New FDI projects", "economy"], fdi_registered_capital: ["FDI capital registered in the year", "economy"], pci: ["Provincial Competitiveness Index (PCI)", "economy"],
  retail_sales: ["Retail sales of goods and services", "economy"], tourism_travel_turnover: ["Travel agency turnover", "economy"],
  active_enterprises: ["Active enterprises", "business"], new_enterprises: ["Newly registered enterprises", "business"], enterprises_per_1000: ["Enterprises per 1,000 people", "business"],
  enterprises_with_results: ["Enterprises with business results", "business"], enterprise_employees: ["Enterprise employees", "business"],
  enterprise_monthly_wage: ["Monthly income of enterprise workers", "business"], enterprise_net_turnover: ["Enterprises' net turnover", "business"],
  enterprise_profit: ["Enterprises' pre-tax profit", "business"], cooperatives: ["Active cooperatives", "business"],
  household_businesses: ["Household businesses (non-farm)", "business"], household_business_workers: ["Workers in household businesses", "business"],
  paddy_area: ["Paddy area planted", "farm"], paddy_production: ["Paddy output", "farm"], cereal_production: ["Cereal output", "farm"], maize_production: ["Maize output", "farm"],
  sugarcane_production: ["Sugarcane output", "farm"], tea_production: ["Tea output", "farm"], orange_production: ["Orange output", "farm"], farms: ["Farms", "farm"],
  buffalo: ["Buffaloes", "farm"], cattle: ["Cattle", "farm"], pigs: ["Pigs", "farm"], poultry: ["Poultry", "farm"], pork_production: ["Pork output (live weight)", "farm"],
  fishery_production: ["Fishery output", "farm"], capture_fishery: ["Capture fisheries output", "farm"], aquaculture_production: ["Aquaculture output", "farm"],
  shrimp_aquaculture: ["Farmed shrimp output", "farm"], wood_production: ["Wood output", "farm"],
  income_per_capita_monthly: ["Monthly income per person", "living"], income_quintile_ratio: ["Income gap, richest to poorest fifth", "living"], gini: ["Gini", "living"],
  poverty_rate_multidimensional: ["Multidimensional poverty rate", "living"], poverty_rate_income: ["Income poverty rate (2011–2015 line)", "living"],
  hdi: ["Human development (HDI)", "living"], health_insurance_coverage: ["Health insurance coverage", "living"],
  hygienic_water_share: ["People using hygienic water", "living"], hygienic_latrine_share: ["People using hygienic latrines", "living"],
  electricity_households: ["Households using electricity", "living"], computer_households: ["Households with a computer", "living"],
  internet_households: ["Households with internet", "living"], internet_users: ["Internet users", "living"], mobile_phone_users: ["Mobile phone users", "living"],
  social_network_users: ["Social network users", "living"], it_skills_share: ["People with IT skills", "living"], housing_floor_area_built: ["Housing floor area completed", "living"],
  freight_carried: ["Freight carried", "trade"], passengers_carried: ["Passengers carried", "trade"], markets: ["Markets", "trade"],
  supermarkets: ["Supermarkets", "trade"], shopping_centres: ["Shopping centres", "trade"],
  exports_customs: ["Merchandise exports (customs)", "economy"], budget_revenue_estimate: ["State budget revenue (estimate)", "economy"],
};
export const ATTRIBUTION = "atlasvn.online / CyberSkill";
// A series whose national figure is above 1.2× the largest province's (in every frame and year it has) is a total
// (tonnes, workers): the national line is off its scale, so rankings mark the provinces' mean instead. Rates sit at or
// under the largest province (measured: ≤ 1.0 for every rate series, ≥ 1.44 for every total).
const TOTAL_RATIO = 1.2;

// --- numbers ------------------------------------------------------------------------------------------------------
const NF = new Map();
const nf = (d) => NF.get(d) || NF.set(d, new Intl.NumberFormat(lang === "vi" ? "vi-VN" : "en-US", { maximumFractionDigits: d })).get(d);
/** A value as published, with sensible decimals for its size (vi: 1.234,5; en: 1,234.5). */
export const num = (v) => (v == null || !Number.isFinite(v) ? "–" : (v < 0 ? "−" : "") + nf(Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : Math.abs(v) >= 1 ? 2 : 3).format(Math.abs(v)));
/** A theme's value for display: series values in their NSO unit; a lens-only theme in its lens format. */
export function fmt(th, v) {
  if (v == null || !Number.isFinite(v)) return "–";
  if (th.kind === "lens") return th.format === "pct" ? pct(v, 1) : th.format === "usd" ? money(v) : num(v);
  return num(v);
}
export const unitText = (th) => t(th.unit || "");

// --- geography: the 34 provinces and the 63 former ones ------------------------------------------------------------
/** From world.json: names, each former province's 2025 province (by hexes) and each province's former members. */
export function makeGeo(raw) {
  // no prototype: a link's p=constructor / 63-__proto__ must find nothing, not Object's own members
  const [name34, name63, parent, members] = [0, 0, 0, 0].map(() => Object.create(null));
  raw.states.forEach((s) => { name34[s.abbr] = s.name; members[s.abbr] = []; });
  (raw.counties || []).forEach((c) => { name63[c.geoid] = c.name; });
  const votes = (raw.counties || []).map(() => new Map());
  for (let i = 0; i < raw.owner.length; i++) {
    const o = raw.owner[i], c = raw.county[i];
    if (o < 0 || c == null || c < 0) continue;
    votes[c].set(o, (votes[c].get(o) || 0) + 1);
  }
  votes.forEach((m, k) => {
    const best = [...m].sort((a, b) => b[1] - a[1])[0];
    if (!best) return;
    const g = raw.counties[k].geoid, a = raw.states[best[0]].abbr;
    parent[g] = a;
    members[a].push(g);
  });
  return { name34, name63, parent, members };
}
export const codeName = (geo, lvl, code) => (lvl === "34" ? geo.name34[code] : geo.name63[code]) || code;

// --- themes -------------------------------------------------------------------------------------------------------
/** Every timeline series, plus the province lenses that have no yearly series. Lens-only themes get `levels` from
 *  fillLens() once their values are loaded. */
export function buildThemes({ T, N, lenses }) {
  const out = new Map();
  const lensById = new Map((lenses || []).map((l) => [l.id, l]));
  for (const [id, s] of Object.entries(T.series || {})) {
    const [label, group] = SERIES[id] || [lensById.get(s.lens)?.name || id, "economy"];
    const lens = s.lens ? lensById.get(s.lens) : null;
    const nat = N?.series?.[id];
    const national = nat && nat.unit === s.unit ? nat.values : null; // population: national row in other units
    const th = { id, kind: "series", label, group, unit: s.unit, lens: s.lens || null, scale: lens?.scale === "log" ? "log" : "linear",
      note: s.note || null, levels: s.levels || {}, status: s.status_levels || {}, national, natStatus: nat?.status || {}, sourceText: s.source || "",
      tables: s.tables?.length ? s.tables : null, tableOf: s.table_of || null };
    th.total = !!national && Object.entries(national).some(([y, v]) => {
      const max = Math.max(...Object.values(th.levels).flatMap((lv) => Object.values(lv).map((p) => p[y]).filter(Number.isFinite)));
      return Number.isFinite(v) && max > 0 && v > TOTAL_RATIO * max;
    });
    out.set(id, th);
  }
  const withSeries = new Set([...out.values()].map((s) => s.lens).filter(Boolean));
  for (const l of lenses || []) {
    // crop_*: per-hex shares of a series already listed; a category lens has no order to rank
    if (withSeries.has(l.id) || l.id.startsWith("crop_") || l.format === "category") continue;
    // a per-hex lens (no level) ranks each province by the mean of its hexes (the table view's rule, said in the UI)
    const level = l.level ? String(l.level) : "hex";
    out.set(l.id, { id: l.id, kind: "lens", label: l.name, group: level === "hex" ? "hex" : "lens", unit: l.unit, lens: l.id, scale: l.scale === "log" ? "log" : "linear",
      note: l.note || null, how: level === "hex" ? "each province's mean of its 5 km hexes" : null, levels: null, level, year: String(l.year || ""), status: {}, national: null, natStatus: {},
      format: l.format, sourceIds: [l.source].filter(Boolean), sourceText: "" });
  }
  return out;
}
/** A lens-only theme's per-province values: the 63 from cities.json (the figure each hex averages), the 34 from the
 *  lens values (every hex of a province holds its figure). */
export function fillLens(th, { values, raw, cities }) {
  if (th.kind !== "lens" || th.levels) return th;
  const byCode = {};
  if (th.level === "63") {
    for (const c of cities || []) {
      const v = c[th.id], g = c.counties?.[0];
      if (g && Number.isFinite(v)) byCode[g] = { [th.year]: v };
    }
  } else if (values && th.level === "hex") {
    const sum = new Map();
    for (let i = 0; i < raw.owner.length; i++) {
      const o = raw.owner[i], v = values[i];
      if (o < 0 || !Number.isFinite(v)) continue;
      const a = sum.get(o) || sum.set(o, [0, 0]).get(o);
      a[0] += v; a[1]++;
    }
    for (const [o, [s, k]] of sum) byCode[raw.states[o].abbr] = { [th.year]: s / k };
  } else if (values) {
    for (let i = 0; i < raw.owner.length; i++) {
      const o = raw.owner[i], v = values[i];
      if (o >= 0 && Number.isFinite(v)) byCode[raw.states[o].abbr] ??= { [th.year]: v };
    }
  }
  th.levels = { [th.level === "hex" ? "34" : th.level]: byCode };
  return th;
}

const yearsOf = (lv) => [...new Set(Object.values(lv || {}).flatMap((p) => Object.keys(p)))].sort();
/** The years a theme has (any frame), oldest first; a lens-only theme has its one date label. */
export const themeYears = (th) => (th.kind === "lens" ? [th.year] : [...new Set(Object.values(th.levels).flatMap(yearsOf))].sort());
/** The year shown for an asked year (null = the latest): a lens-only theme always shows its own date. */
export function yearFor(th, asked) {
  const ys = themeYears(th);
  if (th.kind === "lens") return ys[0];
  return asked != null && ys.includes(String(asked)) ? String(asked) : asked == null ? ys.at(-1) : null;
}
/** Frames ("34", "63") that have a value in `year`, the 34 provinces first. */
export const framesAt = (th, year) => ["34", "63"].filter((l) => Object.values(th.levels?.[l] || {}).some((p) => p[year] != null));
/** {code: value} for one frame and year. */
export function valuesAt(th, lvl, year) {
  const out = {};
  for (const [code, p] of Object.entries(th.levels?.[lvl] || {})) if (Number.isFinite(p[year])) out[code] = p[year];
  return out;
}
const STATUS = { final: "final", prel: "preliminary", est: "estimate" };
export const statusOf = (th, lvl, year) => STATUS[th.status?.[lvl]?.[year]] || "";

/** Ranked provinces: [{code, name, v}] largest first, plus the mark to compare with. */
export function ranking(th, geo, year, lvl) {
  const vals = valuesAt(th, lvl, year);
  const rows = Object.entries(vals).map(([code, v]) => ({ code, name: codeName(geo, lvl, code), v })).sort((a, b) => b.v - a.v || a.name.localeCompare(b.name, "vi"));
  const nat = th.national?.[year];
  let mark = null;
  if (Number.isFinite(nat) && !th.total) mark = { v: nat, kind: "national" };
  else if (rows.length) mark = { v: rows.reduce((s, r) => s + r.v, 0) / rows.length, kind: "mean" };
  return { rows, mark, year, lvl };
}

/** Pearson's r of paired values (null below 3 pairs or with no spread). */
export function pearson(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
  mx /= n; my /= n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx, dy = ys[i] - my;
    sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

/** Years where two themes can be paired (both have a value in a common frame); lens-only themes fit any year. */
export function pairYears(tx, ty) {
  const ys = [...new Set([...themeYears(tx), ...themeYears(ty)].filter((y) => /^\d{4}$/.test(y)))].sort();
  return ys.filter((y) => commonFrame(tx, ty, y));
}
export function commonFrame(tx, ty, year, prefer = null) {
  const fx = framesAt(tx, yearFor(tx, year) ?? year), fy = framesAt(ty, yearFor(ty, year) ?? year);
  const both = ["34", "63"].filter((l) => fx.includes(l) && fy.includes(l));
  return both.includes(prefer) ? prefer : both[0] || null;
}
/** Provinces with both values: {lvl, yearX, yearY, pts: [{code, name, x, y}], r, n}. log: {x, y} = use log10 values
 *  for r (and drop values ≤ 0, which a log axis cannot place). */
export function scatter(tx, ty, geo, year, prefer = null, log = {}) {
  const lvl = commonFrame(tx, ty, year, prefer);
  const yearX = yearFor(tx, year), yearY = yearFor(ty, year);
  if (!lvl) return { lvl: null, yearX, yearY, pts: [], r: null, n: 0 };
  const vx = valuesAt(tx, lvl, yearX), vy = valuesAt(ty, lvl, yearY);
  const pts = Object.keys(vx).filter((c) => c in vy && (!log.x || vx[c] > 0) && (!log.y || vy[c] > 0))
    .map((code) => ({ code, name: codeName(geo, lvl, code), x: vx[code], y: vy[code] }))
    .sort((a, b) => a.name.localeCompare(b.name, "vi"));
  const f = (on) => (v) => (on ? Math.log10(v) : v);
  const r = pearson(pts.map((p) => f(log.x)(p.x)), pts.map((p) => f(log.y)(p.y)));
  return { lvl, yearX, yearY, pts, r, n: pts.length };
}

// --- sources -----------------------------------------------------------------------------------------------------
/** sources.json ids a series draws on: VCCI's PCI; the NSO editions covering its years (as the timeline cites them:
 *  the 2010–2018 and 2019–2024 yearbooks, and the 2025 yearbook with the PX-Web database); otherwise the sources whose
 *  files include the series' cited table. */
export function sourceIds(th, years, sources = []) {
  if (th.kind === "lens") return th.sourceIds;
  if (/pcivietnam/.test(th.sourceText)) return ["pci"];
  if (/nso\.gov\.vn|^NSO /.test(th.sourceText)) {
    const ys = years.map(Number);
    return [ys.some((y) => y <= 2018) && "nso_yearbooks_2010_2018", ys.some((y) => y >= 2019 && y <= 2024) && "nso_yearbooks_2019_2024", "nso_yearbook"].filter(Boolean);
  }
  const url = th.sourceText.split(" (")[0];
  return sources.filter((s) => (s.files || []).some((f) => f.url === url)).map((s) => s.id);
}
export const sourceList = (ids, sources) => ids.map((id) => sources.find((s) => s.id === id)).filter(Boolean)
  .map((s) => ({ id: s.id, title: s.title, publisher: s.publisher || "", license: s.license || "", homepage: s.homepage || "" }));

// --- tables (CSV / JSON) -----------------------------------------------------------------------------------------
const lvlName = (lvl) => (lvl === "34" ? t("34 provinces (2025 borders)") : t("63 former provinces"));
/** The source table(s) of these years in frame lvl (every frame when lvl is null), as timeline.json records them per
 *  year; a series without that record (population) falls back to its one `source`. */
export function tableText(th, years, lvl = null) {
  if (!th.tables || !th.tableOf) return th.sourceText || null;
  const ix = new Set(years.flatMap((y) => (lvl ? [lvl] : Object.keys(th.tableOf)).flatMap((l) => th.tableOf[l]?.[y] || [])));
  return [...ix].sort((a, b) => a - b).map((i) => th.tables[i]).join(" | ") || th.sourceText || null;
}
function meta(title, th, years, sources, lvl, extra = {}) {
  return { attribution: ATTRIBUTION, title, sources: sourceList(sourceIds(th, years, sources), sources),
    table: tableText(th, years, lvl), note: [th.note, th.how].filter(Boolean).map((n) => t(n)).join(" ") || null, ...extra };
}
/** One theme, one year, one frame: every province ranked. */
export function rankTable(th, geo, year, lvl, sources) {
  const { rows, mark } = ranking(th, geo, year, lvl);
  const u = unitText(th);
  return {
    meta: meta(`${t(th.label)}, ${year}`, th, [year], sources, lvl, { year, frame: lvlName(lvl), status: statusOf(th, lvl, year) ? t(statusOf(th, lvl, year)) : null,
      mark: mark ? { label: mark.kind === "national" ? t("Vietnam (NSO)") : t("Mean of the provinces (unweighted)"), value: mark.v } : null }),
    columns: [{ key: "rank", label: t("Rank") }, { key: "code", label: t("Code") }, { key: "province", label: t("Province") }, { key: "value", label: `${t("Value")} (${u})`, unit: u }],
    rows: rows.map((r, i) => ({ rank: i + 1, code: r.code, province: r.name, value: r.v })),
  };
}
/** One theme, one frame, every year: a wide table. */
export function seriesTable(th, geo, lvl, sources) {
  const ys = yearsOf(th.levels?.[lvl]);
  const u = unitText(th);
  return {
    meta: meta(t(th.label), th, ys, sources, lvl, { frame: lvlName(lvl), unit: u, years: ys.map((y) => ({ year: y, status: statusOf(th, lvl, y) ? t(statusOf(th, lvl, y)) : null })) }),
    columns: [{ key: "code", label: t("Code") }, { key: "province", label: t("Province") }, ...ys.map((y) => ({ key: y, label: `${y} (${u})`, unit: u }))],
    rows: Object.entries(th.levels?.[lvl] || {}).map(([code, p]) => ({ code, province: codeName(geo, lvl, code), ...Object.fromEntries(ys.map((y) => [y, p[y] ?? null])) }))
      .sort((a, b) => a.province.localeCompare(b.province, "vi")),
  };
}
/** Every series of one province (in the frame each chart shows), long format, with Vietnam's figure beside it. */
export function provinceTable(charts, place, sources) {
  const rows = [];
  for (const c of charts) for (const y of Object.keys(c.values).sort()) {
    rows.push({ series: c.th.id, label: t(c.th.label), unit: unitText(c.th), frame: lvlName(c.lvl), code: c.code, province: c.name, year: y,
      value: c.values[y], status: statusOf(c.th, c.lvl, y) ? t(statusOf(c.th, c.lvl, y)) : "", vietnam: c.th.national?.[y] ?? null });
  }
  const ids = [...new Set(charts.flatMap((c) => sourceIds(c.th, Object.keys(c.values), sources)))];
  return {
    meta: { attribution: ATTRIBUTION, title: place, sources: sourceList(ids, sources), table: null, note: t("Each series in its own unit, as NSO publishes it; Vietnam = NSO's national figure for the same year, in the same unit (for counts and output it is the national total).") },
    columns: ["series", "label", "unit", "frame", "code", "province", "year", "value", "status", "vietnam"].map((key) => ({ key, label: t(COL[key]) })),
    rows,
  };
}
const COL = { series: "Series id", label: "Series", unit: "Unit", frame: "Frame", code: "Code", province: "Province", year: "Year", value: "Value", status: "Status", vietnam: "Vietnam" };
/** The scatter's points. */
export function scatterTable(tx, ty, geo, sc, sources) {
  const ux = unitText(tx), uy = unitText(ty);
  const ids = [...new Set([...sourceIds(tx, [sc.yearX], sources), ...sourceIds(ty, [sc.yearY], sources)])];
  return {
    meta: { attribution: ATTRIBUTION, title: `${t(tx.label)} × ${t(ty.label)}`, sources: sourceList(ids, sources), table: [tableText(tx, [sc.yearX], sc.lvl), tableText(ty, [sc.yearY], sc.lvl)].filter(Boolean).join(" | ") || null,
      note: [tx.note, ty.note].filter(Boolean).map((n) => t(n)).join(" ") || null, frame: sc.lvl ? lvlName(sc.lvl) : null,
      year: sc.yearX === sc.yearY ? sc.yearX : `${sc.yearX} / ${sc.yearY}`, pearson_r: sc.r, n: sc.n, caution: t("Correlation is not causation.") },
    columns: [{ key: "code", label: t("Code") }, { key: "province", label: t("Province") }, { key: "x", label: `${t(tx.label)} ${sc.yearX} (${ux})`, unit: ux },
      { key: "y", label: `${t(ty.label)} ${sc.yearY} (${uy})`, unit: uy }],
    rows: sc.pts.map((p) => ({ code: p.code, province: p.name, x: p.x, y: p.y })),
  };
}

const cell = (v) => {
  // A text cell starting with = + - @ (or a tab / CR) is a formula to Excel and LibreOffice: prefixed with ' (OWASP
  // CSV injection). Numbers are written as they are, so -3.2 stays a number.
  const s = v == null ? "" : typeof v === "number" ? String(v) : String(v).replace(/^[=+\-@\t\r]/, "'$&");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
// (the "# " lines are not quoted: a comma there starts a new cell, so one never starts with a formula character)
const oneLine = (s) => String(s ?? "").replace(/\s+/g, " ").trim().replace(/,(?=[=+\-@])/g, ", ");
/** CSV text: a UTF-8 BOM (Excel then reads Vietnamese), "# " comment lines (attribution, sources and licences, year,
 *  notes), the header, then the rows. Numbers are written as published (a "." decimal point, no grouping). */
export function toCsv(tab) {
  const m = tab.meta;
  const lines = [`# ${ATTRIBUTION} · ${oneLine(m.title)}`];
  for (const s of m.sources) lines.push(`# ${t("Source")}: ${s.id} · ${oneLine(t(s.title))} · ${oneLine(s.publisher)} · ${t("Licence")}: ${oneLine(t(s.license))}${s.homepage ? ` · ${s.homepage}` : ""}`);
  if (m.table) lines.push(`# ${t("Table")}: ${oneLine(m.table)}`);
  if (m.year) lines.push(`# ${t("Year")}: ${m.year}${m.status ? ` (${m.status})` : ""}`);
  if (m.frame) lines.push(`# ${t("Frame")}: ${m.frame}`);
  if (m.mark) lines.push(`# ${t("Compare with")}: ${oneLine(m.mark.label)} = ${m.mark.value}`);
  if (m.pearson_r !== undefined) lines.push(`# Pearson r = ${m.pearson_r == null ? "–" : m.pearson_r}; n = ${m.n}. ${oneLine(m.caution)}`);
  if (m.note) lines.push(`# ${t("Note")}: ${oneLine(m.note)}`);
  lines.push(tab.columns.map((c) => cell(c.label)).join(","));
  for (const r of tab.rows) lines.push(tab.columns.map((c) => cell(r[c.key])).join(","));
  return "﻿" + lines.join("\r\n") + "\r\n";
}
export const toJson = (tab) => JSON.stringify({ ...tab.meta, columns: tab.columns, rows: tab.rows }, null, 1);

// --- axes --------------------------------------------------------------------------------------------------------
/** ~n round tick values covering [lo, hi]. */
export function niceTicks(lo, hi, n = 4) {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= raw);
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toPrecision(12));
  return out;
}
/** Log-axis ticks: the powers of ten (with 2× and 5× when the range spans little more than a decade). */
export function logTicks(lo, hi) {
  const out = [];
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) {
    for (const k of hi / lo < 30 ? [1, 2, 5] : [1]) { const v = k * 10 ** e; if (v >= lo && v <= hi) out.push(+v.toPrecision(12)); }
  }
  return out.length >= 2 ? out : [lo, hi];
}
