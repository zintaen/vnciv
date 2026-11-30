// Analysis (profile, rankings, scatter, downloads): the data side, no DOM, so node can test it (analysis.test.mjs).
// Every value comes straight from indicators.json (pipeline/build/indicators.py): each indicator's latest published
// figure on the 34 provinces (NSO units as published; "aggregated" when the pipeline combined the 63 former
// provinces by its pipeline/agg.json rule), or on the 63 former provinces when it cannot be combined. A map theme
// without a series carries the values the map shows. Nothing is interpolated or converted here.
import { t, lang } from "../../i18n.js";
import { pct, money } from "../../format.js";

// Series labels and groups (indicators.json series ids; the unit comes from the data).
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
/** Every indicator of indicators.json (I), as a theme. A map theme without a series is listed only when its lens is
 *  (lenses: the page's lens list, from which stale themes are already gone); keep(entry) drops the others (the
 *  freshness rule: app/provenance.js stale). */
export function buildThemes({ I, lenses, keep = () => true }) {
  const out = new Map();
  const lensById = new Map((lenses || []).map((l) => [l.id, l]));
  for (const [id, e] of Object.entries(I?.indicators || {})) {
    if (!keep(e)) continue;
    const lens = e.lens ? lensById.get(e.lens) : null;
    if (e.kind === "lens" && !lens) continue;
    const [label, group] = e.kind === "lens" ? [lens.name, e.how === "hex_mean" ? "hex" : "lens"] : SERIES[id] || [lens?.name || id, "economy"];
    out.set(id, {
      id, kind: e.kind, label, group, unit: e.unit, lens: e.lens || null, scale: lens?.scale === "log" ? "log" : "linear",
      note: e.note || (e.kind === "lens" ? lens.note : null) || null, how: e.how === "hex_mean" ? "each province's mean of its 5 km hexes" : null,
      year: e.year, status: e.status || "", frame: e.frame, agg: e.agg || null, aggregated: e.aggregated || null,
      values: e.values || {}, nation: Number.isFinite(e.nation) ? e.nation : null, regions: e.regions || {}, regionWeight: e.region_weight || null,
      total: e.kind === "series" && e.agg === "sum", format: e.kind === "lens" ? lens.format : null,
      sourceIds: e.kind === "lens" ? [e.source].filter(Boolean) : null, sourceText: e.kind === "lens" ? "" : e.source || "", tables: e.tables || [],
    });
  }
  return out;
}

const STATUS = { final: "final", prel: "preliminary", est: "estimate", preliminary: "preliminary" };
export const statusOf = (th) => STATUS[th.status] || "";
/** "2025 (preliminary)" */
export const yearText = (th) => [th.year, statusOf(th) && statusOf(th) !== "final" ? `(${t(statusOf(th))})` : ""].filter(Boolean).join(" ");
/** What the frame of a theme says beside its year: published for the 63 former provinces, or aggregated from them. */
export function frameNote(th) {
  if (th.frame === "63") return t("published for the 63 former provinces ({year})", { year: th.year });
  return th.aggregated ? t("aggregated from the 63 former provinces") : "";
}

/** Ranked provinces: [{code, name, v}] largest first, plus the mark to compare with. */
export function ranking(th, geo) {
  const rows = Object.entries(th.values).filter(([, v]) => Number.isFinite(v)).map(([code, v]) => ({ code, name: codeName(geo, th.frame, code), v }))
    .sort((a, b) => b.v - a.v || a.name.localeCompare(b.name, "vi"));
  let mark = null;
  if (Number.isFinite(th.nation) && !th.total) mark = { v: th.nation, kind: "national" };
  else if (rows.length) mark = { v: rows.reduce((s, r) => s + r.v, 0) / rows.length, kind: "mean" };
  return { rows, mark, lvl: th.frame };
}

/** The regions (indicators.json `regions`) a code belongs to in a frame: {id, name, members} or null. */
export function regionOf(regions, frame, code) {
  for (const [id, r] of Object.entries(regions || {})) if ((r[`members${frame}`] || []).includes(code)) return { id, name: r.name, members: r[`members${frame}`] };
  return null;
}

/** One province's profile (abbr of the 34): for every theme its latest value, rank among the provinces, its region's
 *  mean and Vietnam's figure (NSO's for a rate; the provinces' mean for a total). A theme on the 63 former provinces
 *  lists the former provinces the province is made of. */
export function profile(themes, geo, regions, abbr) {
  const rows = [];
  for (const th of themes.values()) {
    const R = ranking(th, geo);
    const nat = R.mark;
    if (th.frame === "34") {
      const v = th.values[abbr];
      const k = Number.isFinite(v) ? R.rows.findIndex((r) => r.code === abbr) : -1;
      const reg = regionOf(regions, "34", abbr);
      rows.push({ th, v: Number.isFinite(v) ? v : null, rank: k >= 0 ? k + 1 : null, n: R.rows.length,
        region: reg ? { id: reg.id, name: reg.name, v: th.regions?.[reg.id] ?? null } : null, nation: nat });
    } else {
      const parts = (geo.members[abbr] || []).map((g) => {
        const v = th.values[g], k = Number.isFinite(v) ? R.rows.findIndex((r) => r.code === g) : -1;
        const reg = regionOf(regions, "63", g);
        return { code: g, name: geo.name63[g] || g, v: Number.isFinite(v) ? v : null, rank: k >= 0 ? k + 1 : null,
          region: reg ? { id: reg.id, name: reg.name, v: th.regions?.[reg.id] ?? null } : null };
      });
      rows.push({ th, parts, n: R.rows.length, nation: nat });
    }
  }
  return rows;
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

/** Provinces with both latest values in one frame: {lvl, pts: [{code, name, x, y}], r, n}. log: {x, y} = use log10
 *  values for r (and drop values ≤ 0, which a log axis cannot place). Two themes on different frames do not pair. */
export function scatter(tx, ty, geo, log = {}) {
  const lvl = tx.frame === ty.frame ? tx.frame : null;
  if (!lvl) return { lvl: null, pts: [], r: null, n: 0 };
  const vx = tx.values, vy = ty.values;
  const pts = Object.keys(vx).filter((c) => Number.isFinite(vx[c]) && Number.isFinite(vy[c]) && (!log.x || vx[c] > 0) && (!log.y || vy[c] > 0))
    .map((code) => ({ code, name: codeName(geo, lvl, code), x: vx[code], y: vy[code] }))
    .sort((a, b) => a.name.localeCompare(b.name, "vi"));
  const f = (on) => (v) => (on ? Math.log10(v) : v);
  const r = pearson(pts.map((p) => f(log.x)(p.x)), pts.map((p) => f(log.y)(p.y)));
  return { lvl, pts, r, n: pts.length };
}

// --- sources -----------------------------------------------------------------------------------------------------
/** sources.json ids a theme draws on: VCCI's PCI; the NSO edition of its year (the 2010–2018 and 2019–2024 yearbooks,
 *  else the 2025 yearbook with the PX-Web database); otherwise the sources whose files include its cited table. */
export function sourceIds(th, sources = []) {
  if (th.kind === "lens") return th.sourceIds;
  if (/pcivietnam/.test(th.sourceText)) return ["pci"];
  if (/nso\.gov\.vn|^NSO /.test(th.sourceText)) {
    const y = +String(th.year).slice(0, 4);
    return [y <= 2018 && "nso_yearbooks_2010_2018", y >= 2019 && y <= 2024 && "nso_yearbooks_2019_2024", "nso_yearbook"].filter(Boolean);
  }
  const url = th.sourceText.split(" (")[0];
  return sources.filter((s) => (s.files || []).some((f) => f.url === url)).map((s) => s.id);
}
export const sourceList = (ids, sources) => ids.map((id) => sources.find((s) => s.id === id)).filter(Boolean)
  .map((s) => ({ id: s.id, title: s.title, publisher: s.publisher || "", license: s.license || "", homepage: s.homepage || "" }));

// --- tables (CSV / JSON) -----------------------------------------------------------------------------------------
export const lvlName = (lvl) => (lvl === "34" ? t("34 provinces (2025 borders)") : t("63 former provinces"));
/** The source table(s) of the year shown (indicators.json `tables`), else the series' one `source`. */
export const tableText = (th) => th.tables?.join(" | ") || th.sourceText || null;
function meta(title, th, sources, extra = {}) {
  return { attribution: ATTRIBUTION, title, sources: sourceList(sourceIds(th, sources), sources), table: tableText(th),
    note: [th.note, th.how, frameNote(th)].filter(Boolean).map((n) => t(n)).join(" ") || null, ...extra };
}
/** One theme, its latest year: every province ranked. */
export function rankTable(th, geo, sources) {
  const { rows, mark } = ranking(th, geo);
  const u = unitText(th);
  return {
    meta: meta(`${t(th.label)}, ${th.year}`, th, sources, { year: th.year, frame: lvlName(th.frame), status: statusOf(th) ? t(statusOf(th)) : null,
      mark: mark ? { label: mark.kind === "national" ? t("Vietnam (NSO)") : t("Mean of the provinces (unweighted)"), value: mark.v } : null }),
    columns: [{ key: "rank", label: t("Rank") }, { key: "code", label: t("Code") }, { key: "province", label: t("Province") }, { key: "value", label: `${t("Value")} (${u})`, unit: u }],
    rows: rows.map((r, i) => ({ rank: i + 1, code: r.code, province: r.name, value: r.v })),
  };
}
/** One province's profile (profile()), long format: each theme's latest value, rank, region mean and Vietnam. */
export function profileTable(rows, place, sources) {
  const out = [];
  const line = (r, p) => ({ series: r.th.id, label: t(r.th.label), unit: unitText(r.th), year: r.th.year, status: statusOf(r.th) ? t(statusOf(r.th)) : "",
    frame: lvlName(r.th.frame), aggregated: r.th.aggregated ? r.th.aggregated.rule : "", code: p.code, province: p.name, value: p.v,
    rank: p.rank, of: r.n, region: p.region ? t(p.region.name) : "", region_mean: p.region?.v ?? null,
    vietnam: r.nation?.v ?? null, vietnam_is: r.nation ? (r.nation.kind === "national" ? t("Vietnam (NSO)") : t("Mean of the provinces (unweighted)")) : "" });
  for (const r of rows) {
    if (r.parts) for (const p of r.parts) out.push(line(r, p));
    else out.push(line(r, { code: place.code, name: place.name, v: r.v, rank: r.rank, region: r.region }));
  }
  const ids = [...new Set(rows.flatMap((r) => sourceIds(r.th, sources)))];
  return {
    meta: { attribution: ATTRIBUTION, title: place.name, sources: sourceList(ids, sources), table: null,
      note: t("Each indicator's latest year, in its own unit as NSO publishes it. Region = the region's mean, population-weighted for rates and per-person figures (the weight in region_weight; plain mean for counts and totals); Vietnam = NSO's national figure (for counts and output, the provinces' mean).") },
    columns: Object.keys(COL).map((key) => ({ key, label: t(COL[key]) })),
    rows: out,
  };
}
const COL = { series: "Series id", label: "Series", unit: "Unit", year: "Year", status: "Status", frame: "Frame", aggregated: "Aggregated (rule)", code: "Code",
  province: "Province", value: "Value", rank: "Rank", of: "Of", region: "Region", region_mean: "Region mean", vietnam: "Vietnam", vietnam_is: "Vietnam is" };
/** The scatter's points. */
export function scatterTable(tx, ty, geo, sc, sources) {
  const ux = unitText(tx), uy = unitText(ty);
  const ids = [...new Set([...sourceIds(tx, sources), ...sourceIds(ty, sources)])];
  return {
    meta: { attribution: ATTRIBUTION, title: `${t(tx.label)} × ${t(ty.label)}`, sources: sourceList(ids, sources), table: [tableText(tx), tableText(ty)].filter(Boolean).join(" | ") || null,
      note: [tx.note, ty.note].filter(Boolean).map((n) => t(n)).join(" ") || null, frame: sc.lvl ? lvlName(sc.lvl) : null,
      year: tx.year === ty.year ? tx.year : `${tx.year} / ${ty.year}`, pearson_r: sc.r, n: sc.n, caution: t("Correlation is not causation.") },
    columns: [{ key: "code", label: t("Code") }, { key: "province", label: t("Province") }, { key: "x", label: `${t(tx.label)} ${tx.year} (${ux})`, unit: ux },
      { key: "y", label: `${t(ty.label)} ${ty.year} (${uy})`, unit: uy }],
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
