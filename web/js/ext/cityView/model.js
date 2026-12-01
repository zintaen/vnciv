// City View data model: everything the city screen and its map layer show, derived from cities.json,
// nation.json, lenses.json, world.json and resources.json. Pure functions over app.data / app.w (no DOM).

import { t } from "../../i18n.js";
import { fixed } from "../../format.js";
import { LAND_GROUPS, provinceLand, unitLand } from "../communes/land.js";
import { unitCity } from "./unit.js";

// Industry → short label, district colour (the medallion behind its icon) and icon id (icons.js i-<key>).
export const INDUSTRY = {
  agriculture: { short: "Agriculture", color: "#4f7a2a" },
  mining: { short: "Mining", color: "#6a5038" },
  construction: { short: "Construction", color: "#8a5426" },
  manufacturing: { short: "Manufacturing", color: "#9a5a22" },
  wholesale: { short: "Wholesale", color: "#7a6420" },
  retail: { short: "Retail", color: "#8a6a1e" },
  transportation: { short: "Logistics", color: "#3d5f73" },
  utilities: { short: "Utilities", color: "#2a5f86" },
  information: { short: "Information", color: "#25557e" },
  finance: { short: "Finance", color: "#7a6420" },
  real_estate: { short: "Real estate", color: "#6b4a2f" },
  professional: { short: "Professional", color: "#2b4f8a" },
  management: { short: "Management", color: "#4a4a7a" },
  admin: { short: "Admin services", color: "#4b5a68" },
  education: { short: "Education", color: "#2a3f7a" },
  health: { short: "Health care", color: "#7a2f2f" },
  arts: { short: "Arts", color: "#5b3a7e" },
  accommodation: { short: "Hospitality", color: "#6e3a5e" },
  other: { short: "Other services", color: "#4b4b4b" },
  public_admin: { short: "Government", color: "#3a5a4a" },
  government: { short: "Government", color: "#3a5a4a" },
};
export const industryIcon = (k) => `i-${k === "government" ? "public_admin" : k}`;

// Land-use groups of a unit's badge (communes_land.json "groups", ext/communes/land.js), in the screen's legend order.
export const LAND = ["built", "farm", "forest", "open"].map((key) => ({ key, ...LAND_GROUPS[key] }));

const sum = (o) => Object.values(o || {}).reduce((a, v) => a + (Number.isFinite(v) ? v : 0), 0);

/** Industries by jobs (city.jobs, where residents work) with location quotients vs the nation; [] without jobs. */
export function jobIndustries(city, nation) {
  const n = nation.nation;
  const total = city.employed || sum(city.jobs) || 1;
  const nTotal = n.employed || sum(n.jobs) || 1;
  return Object.entries(city.jobs || {})
    .filter(([, v]) => Number.isFinite(v) && v > 0)
    .map(([key, jobs]) => {
      const share = jobs / total;
      const natShare = (n.jobs?.[key] || 0) / nTotal;
      return {
        key, jobs, share, natShare, lq: natShare > 0 ? share / natShare : null,
        label: t(nation.industries?.[key] || key), short: t(INDUSTRY[key]?.short || key),
        color: INDUSTRY[key]?.color || "#3a4a5e", icon: industryIcon(key),
      };
    })
    .sort((a, b) => b.jobs - a.jobs);
}

/** GDP by industry (city.gdp_by_industry) with shares and location quotients vs national shares; [] without. */
export function gdpIndustries(city, nation) {
  const g = city.gdp_by_industry;
  const ng = nation.nation.gdp_by_industry || {};
  if (!g) return [];
  // Shares of the metro's whole GDP (not of the disclosed industries only), so a withheld sector cannot inflate
  // the others.
  const total = Number.isFinite(city.gdp) && city.gdp > 0 ? city.gdp : sum(g) || 1;
  const nTotal = Number.isFinite(nation.nation.gdp) && nation.nation.gdp > 0 ? nation.nation.gdp : sum(ng) || 1;
  const est = new Set(city.gdp_estimated || []);
  const rows = Object.entries(g)
    .filter(([, v]) => Number.isFinite(v) && v > 0)
    .map(([key, value]) => {
      const share = value / total, natShare = (ng[key] || 0) / nTotal;
      return {
        key, value, share, natShare, lq: natShare > 0 ? share / natShare : null, estimated: est.has(key),
        label: t(key === "government" ? "Government" : nation.industries?.[key] || key),
        short: t(INDUSTRY[key]?.short || key), color: INDUSTRY[key]?.color || "#3a4a5e", icon: industryIcon(key),
      };
    })
    .sort((a, b) => b.value - a.value);
  // What the source withholds, as its own grey row.
  const und = Number.isFinite(city.gdp_undisclosed) ? city.gdp_undisclosed
    : Object.values(g).some((v) => v == null) && Number.isFinite(city.gdp) ? Math.max(0, city.gdp - sum(g)) : 0;
  if (und > 0) {
    const missing = Object.entries(g).filter(([, v]) => v == null).map(([k]) => k);
    rows.push({
      key: "undisclosed", value: und, share: und / total, natShare: 0, lq: null, undisclosed: true, missing,
      label: t("Undisclosed"), short: t("Undisclosed"), color: "#4a5260", icon: "lock",
    });
  }
  return rows;
}

/**
 * Everything the City View shows for one city. The map part is the city's 2025 province (the 34; owner, 2026-12-01:
 * real units, one boundary system): its outline is the selected-province outline (admin_geo.json, world.js
 * stateOutline) and its communes and wards (communes.json) carry the badges, filled in by attachUnits() once
 * communes.json and communes_land.json are in. No hexes are drawn; the grid only answers "is this click inside".
 */
export function buildModel(app, seat) {
  const { w } = app;
  const { nation, cities, resources } = app.data;
  const grid = w.grid;
  const N = cities.length;
  const owner = w.raw.owner;
  const stateIdx = seat.cell != null ? owner[seat.cell] : -1;
  // The view's "city" is the province itself (unit.js): its figures, its name, the seat's place on the map.
  const city = unitCity(app, seat, stateIdx);
  const memberIds = new Set(city.members || [seat.id]);
  const stateRGB = w.stateColor[stateIdx] || [201, 164, 92];
  const unit = { index: stateIdx, abbr: w.raw.states[stateIdx]?.abbr || null, name: app.data.states?.[stateIdx]?.name || w.raw.states[stateIdx]?.name || "" };

  // The province's hexes: for hit-testing only (a click inside stays in the view; banners inside step back).
  const remote = new Set(w.raw.remote || []);
  const mask = new Set();
  for (let i = 0; i < owner.length; i++) if (owner[i] === stateIdx) mask.add(i);

  // Resource sites of the former province (resources.json items tagged with this city's id), biggest first per type.
  const items = resources?.items || [];
  const typeById = new Map((resources?.types || []).map((t) => [t.id, t]));
  const sites = [];
  items.forEach((it, index) => {
    if (memberIds.has(it.cbsa)) sites.push({ item: it, index, type: typeById.get(it.type) || null });
  });
  const catRank = { energy: 0, mineral: 1, agri: 2 };
  sites.sort((a, b) => (catRank[a.type?.category] ?? 3) - (catRank[b.type?.category] ?? 3)
    || (b.item.value ?? 0) - (a.item.value ?? 0));
  const siteCells = new Map(); // cell -> [site]
  for (const s of sites) {
    if (s.item.cell == null) continue;
    if (!siteCells.has(s.item.cell)) siteCells.set(s.item.cell, []);
    siteCells.get(s.item.cell).push(s);
  }

  const inds = jobIndustries(city, nation);
  const gdpInds = gdpIndustries(city, nation);

  // The frame: the province outline's mainland loop (far islands such as Côn Đảo stay outside the framing), else
  // its hexes before admin_geo.json is in.
  let bbox = null;
  const o = w.stateOutlines?.get(stateIdx);
  if (o?.loops?.length) {
    const pts = o.loops.reduce((m, l) => (l.length > m.length ? l : m), []);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < pts.length; k += 2) {
      x0 = Math.min(x0, pts[k]); x1 = Math.max(x1, pts[k]); y0 = Math.min(y0, pts[k + 1]); y1 = Math.max(y1, pts[k + 1]);
    }
    bbox = { x0, y0, x1, y1 };
  } else {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const c of mask) {
      if (remote.has(c)) continue;
      const x = grid.cx(c), y = grid.cy(c);
      x0 = Math.min(x0, x - grid.R); x1 = Math.max(x1, x + grid.R);
      y0 = Math.min(y0, y - grid.R); y1 = Math.max(y1, y + grid.R);
    }
    if (Number.isFinite(x0)) bbox = { x0, y0, x1, y1 };
  }

  // Peers and ranks among the 34 (each peer opened from its seat city).
  const peers = (city.peers || []).map((id) => app.cityById.get(id)).filter(Boolean)
    .map((c) => unitCity(app, c, owner[c.cell]));
  const states = (city.states || []).map((abbr) => {
    const i = w.raw.states.findIndex((s) => s.abbr === abbr);
    return { abbr, index: i, name: i >= 0 ? (app.data.states?.[i]?.name || w.raw.states[i].name) : abbr };
  });

  // The city's 2025 province: figures NSO publishes for the 34 provinces only (HDI and FDI 2025, doctors, …).
  const province = states[0]?.index >= 0 ? app.data.states?.[states[0].index] || null : null;

  return {
    city, seat, N: app.data.states?.length || N, nation, stateIdx, unit, province, stateList: app.data.states || [], stateRGB, states, mask,
    units: [], unitLand: null, sites, siteCells, inds, gdpInds, free: [], districtList: null, districts: [], placed: [], inCity: [],
    bbox, peers,
  };
}

/**
 * The province's communes and wards with their badges (cm: ext/communes' decoded model, L: communes_land.json
 * indexed): m.units = [{c, x, y (pole of inaccessibility), cell, pop, est (a WorldPop estimate, no official figure),
 * land: {key, share} | null, wet}], biggest population first; m.unitLand = the province's own figures. Also the hexes
 * free for district plaques (nearest the city first), and the districts placed again on them.
 */
export function attachUnits(app, m, cm, L) {
  const grid = app.w.grid;
  m.units = cm.communes.filter((c) => c.p === m.unit.abbr).map((c) => {
    const u = unitLand(L, c.id);
    const x = u?.px ?? c.x, y = u?.py ?? c.y;
    const est = c.population == null && u?.wp != null;
    return { c, x, y, cell: grid.cellAt(x, y), pop: c.population ?? u?.wp ?? null, est, land: u?.land?.[0] || null, wet: u?.wet ?? 0 };
  }).sort((a, b) => (b.pop ?? -1) - (a.pop ?? -1));
  m.unitLand = provinceLand(L, m.unit.abbr);
  m.cm = cm;
  // District plaques stand on communes near the city, one per hex, not on the city's own hex, a site or another city.
  const cx = grid.cx(m.city.cell), cy = grid.cy(m.city.cell), R = grid.R;
  const cost = (u) => {
    const dx = u.x - cx, dy = u.y - cy;
    return Math.hypot(dx, dy) + (dy < -0.5 * R && dy > -3.2 * R && Math.abs(dx) < 3 * R ? 3 * R : 0); // (the banner's hexes)
  };
  const seen = new Set();
  m.free = m.units.filter((u) => u.cell >= 0 && u.cell !== m.city.cell && !m.siteCells.has(u.cell) && !app.w.cityByCell.has(u.cell))
    .sort((a, b) => cost(a) - cost(b))
    .filter((u) => !seen.has(u.cell) && seen.add(u.cell))
    .map((u) => ({ cell: u.cell, x: u.x, y: u.y }));
  if (m.districtList) placeDistricts(m, m.districtList);
}

/**
 * Put the metro's districts on the map (schematic positions): the first ones on the free communes nearest the city
 * (one per hex), the rest in a row under the city. list = [{id, short, mapLq, color, icon, …}] (districts.js
 * cityDistricts). Sets m.districts, m.placed and m.inCity; the map layer reads them on its next frame.
 */
export function placeDistricts(m, list) {
  m.districtList = list;
  const ds = (list || []).map((d) => ({ ...d, lq: d.mapLq ?? null }));
  m.districts = ds;
  m.placed = [];
  m.inCity = [];
  ds.forEach((d, k) => {
    if (k < m.free.length) m.placed.push({ ...d, ...m.free[k] });
    else m.inCity.push(d);
  });
}

/** Population series [{year, value}] from pop_series (null years dropped). */
export function popSeries(city) {
  const s = city.pop_series;
  if (!s || typeof s !== "object") return [];
  return Object.entries(s)
    .filter(([, v]) => Number.isFinite(v))
    .map(([y, v]) => ({ year: +y, value: v }))
    .sort((a, b) => a.year - b.year);
}

/** How many cities have a non-null rank for this key (the "of N"). */
export function rankCount(cities, key) {
  let n = 0;
  for (const c of cities) if (c.ranks?.[key] != null) n++;
  return n;
}

/** A resource value with its unit, short ("3.9 GW", "878 jobs"). */
export function resourceValue(item, type, compact) {
  const v = item.value;
  if (!Number.isFinite(v)) return "";
  const u = type?.unit || "";
  if (u === "MW") return v >= 1000 ? `${fixed(v / 1000, v >= 10000 ? 0 : 1)} GW` : `${Math.round(v)} MW`;
  if (u === "employees") return t("{n} workers", { n: compact(v) });
  if (/tons/.test(u)) return t("{n} t/yr", { n: compact(v) });
  if (/km²/.test(u)) return t("{n} km² play", { n: compact(v) });
  return `${compact(v)} ${u ? t(u) : ""}`.trim();
}
