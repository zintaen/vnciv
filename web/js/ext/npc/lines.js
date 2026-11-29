// NPC guide dialogue, generated from the map's data (no AI, nothing typed in): every sentence is a template filled
// with one province's figures from web/data, and carries the source it came from. Pure (no DOM): npc.test.mjs builds
// every topic for all 34 provinces in node, in Vietnamese and English, and checks no placeholder is left unfilled.
//
// D = {states (states.json), raw (world.json), grid, relics, geo, seasons, living, disasters, history, chapters
//      ([{id, title, steps: [{fit, hl}]}] from app.story, optional), sources (sources.json)}
// A line: {text, src: {label, url}} | {text, story: chapter id} (names a Story chapter; text only, 🎬 opens journeys).
import { t, lang } from "../../i18n.js";
import { int, fixed, pct, money, dollars } from "../../format.js";
import { solarOf } from "../../core/clock.js";

export const TOPICS = [
  { id: "highlights", q: "What stands out here?" },
  { id: "economy", q: "How is the economy?" },
  { id: "season", q: "Where to go this season?" },
  { id: "history", q: "What about history?" },
];
// Generic, common Vietnamese given names: an illustrative fictional guide per province (index modulo the list).
const NAMES = ["Lan", "Minh", "Hoa", "Nam", "Mai", "Hùng", "Linh", "Tuấn", "Thảo", "Dũng", "Hà", "Quân", "Hương", "Khoa"];
const MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const fmtDay = (iso) => { const [y, m, d] = iso.split("-").map(Number); return lang === "vi" ? `${d}/${m}/${y}` : `${d} ${MON[m - 1].slice(0, 3)} ${y}`; };
const fmtWhen = (e) => (e.year < 0 ? (lang === "vi" ? `${1 - e.year} TCN` : `${1 - e.year} BCE`) : String(e.year));
const monthName = (m) => (lang === "vi" ? `tháng ${m}` : MON[m - 1]);

/** The guide of province idx: {name, title} ("Hướng dẫn viên Lan (Đà Nẵng)"). */
export function guideOf(D, idx) {
  const st = D.states[idx], name = NAMES[idx % NAMES.length];
  return { name, title: t("Guide {name} ({province})", { name, province: st.name }) };
}

const srcOf = (D, id, fallback) => {
  const s = (D.sources || []).find((x) => x.id === id);
  return { label: s ? t(s.title) : fallback, url: s?.homepage || null };
};
const NSO = (D, year) => ({ ...srcOf(D, "nso_yearbook", "NSO"), label: t("NSO Statistical Yearbook, {y}", { y: year }) });
const yearOf = (st, k) => String(st.years?.[k] ?? "").replace(/-\d\d-\d\d$/, "");

// Indicators ranked among the 34 provinces: key, label, formatter, which end is "good" (null = neither), source id.
const RANKED = [
  { k: "population", label: "population", f: int, hi: null, y: "population" },
  { k: "gdp", label: "GRDP (economic output)", f: money, hi: null, y: "gdp" },
  { k: "gdp_pc", label: "GRDP per person", f: dollars, hi: true, y: "gdp", get: (s) => (s.gdp && s.population ? s.gdp / s.population : null) },
  { k: "grdp_growth", label: "GRDP growth rate", f: (x) => pct(x), hi: true, y: "grdp_growth" },
  { k: "hdi", label: "human development index (HDI)", f: (x) => fixed(x, 3), hi: true, y: "hdi" },
  { k: "income_worker", label: "income per worker", f: dollars, hi: true, y: "income_worker" },
  { k: "poverty", label: "multidimensional poverty rate", f: (x) => pct(x, 2), hi: false, y: "poverty" },
  { k: "urban", label: "share of people in towns", f: (x) => pct(x), hi: null, y: "urban" },
  { k: "density", label: "population density", f: (x) => `${int(x)} ${t("people per km²")}`, hi: null, y: "population" },
  { k: "internet", label: "internet users", f: (x) => pct(x), hi: true, y: "internet" },
  { k: "forest_cover", label: "forest cover", f: (x) => pct(x), hi: true, y: "forest_cover" },
  { k: "road_deaths", label: "road deaths per 100,000 people", f: (x) => fixed(x, 1), hi: false, y: "road_deaths" },
  { k: "doctors_pk", label: "doctors per 10,000 people", f: (x) => fixed(x, 1), hi: true, y: "doctors_pk" },
  { k: "enterprises_pk", label: "active enterprises per 1,000 people", f: (x) => fixed(x, 1), hi: true, y: "enterprises_pk" },
  { k: "paddy", label: "rice (paddy) harvest", f: (x) => `${int(x)} ${t("tonnes")}`, hi: null, y: "paddy" },
  { k: "tourism", label: "travel-agency turnover", f: money, hi: null, y: "tourism" },
  { k: "fdi", label: "newly registered foreign investment", f: money, hi: null, y: "fdi" },
  { k: "pci_2025", label: "provincial competitiveness (PCI, score computed by the atlas)", f: (x) => fixed(x, 2), hi: true, y: "pci_2025", src: "pci" },
];
const val = (r, s) => (r.get ? r.get(s) : s[r.k]);
function rank(D, r, idx) {
  // best first where one end is better (lowest poverty = 1), else largest first
  const vs = D.states.map((s, i) => [i, val(r, s)]).filter(([, v]) => Number.isFinite(v)).sort((a, b) => (r.hi === false ? a[1] - b[1] : b[1] - a[1]));
  const at = vs.findIndex(([i]) => i === idx);
  return at < 0 ? null : { r: at + 1, n: vs.length, v: vs[at][1] };
}
function rankLine(D, idx, r, x) {
  const st = D.states[idx], y = yearOf(st, r.y), what = r.hi === false ? t("{what} (lowest first)", { what: t(r.label) }) : t(r.label);
  // the rank, not the figure: the province panel's "Số liệu" tab already shows the value
  const text = x.r <= x.n / 2
    ? t("{province} ranks {r} of {n} provinces for {what} ({y}).", { province: st.name, r: x.r, n: x.n, what, y })
    : t("{province} ranks {r} of {n} provinces for {what} ({y}), {k} from the bottom.", { province: st.name, r: x.r, n: x.n, what, y, k: x.n - x.r + 1 });
  return { text, src: r.src ? srcOf(D, r.src, "PCI") : NSO(D, y) };
}

// cells of province idx (land only), computed once per D
function cellsOf(D, idx) {
  D._cells ||= (() => {
    const m = new Map(), own = D.raw.owner;
    for (let i = 0; i < own.length; i++) if (own[i] >= 0) (m.get(own[i]) || m.set(own[i], []).get(own[i])).push(i);
    return m;
  })();
  return D._cells.get(idx) || [];
}
const ownerAt = (D, x, y) => { const c = D.grid.cellAt(x, y); return c >= 0 ? D.raw.owner[c] : -1; };
const list = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} ${t("and")} ${xs[xs.length - 1]}`);

// --- topics ------------------------------------------------------------------------------------------------------------

// The greeting: no figures (the panel's "Số liệu" tab has them), just what the guide adds.
export function intro(D, idx) {
  const st = D.states[idx], g = guideOf(D, idx);
  return [{ text: t("Hello! I'm {name}, a fictional guide for {province}. Everything I say comes from this map's data, with its source.", { name: g.name, province: st.name }) },
    { text: t("The numbers are on the Figures tab. I tell the story around them: what stands out, how the economy compares, where to go this season and the history. Pick a question.") }];
}

function highlights(D, idx) {
  const st = D.states[idx], out = [];
  const ext = RANKED.filter((r) => r.k !== "population").map((r) => ({ r, x: rank(D, r, idx) })).filter(({ x }) => x && (x.r <= 3 || x.r > x.n - 3))
    .sort((a, b) => Math.min(a.x.r, a.x.n - a.x.r) - Math.min(b.x.r, b.x.n - b.x.r)).slice(0, 3);
  for (const { r, x } of ext) out.push(rankLine(D, idx, r, x));
  const R = D.relics, ci = Object.fromEntries((R?.cols || []).map((c, i) => [c, i]));
  const rel = (R?.relics || []).filter((r) => R.states[r[ci.state]] === st.abbr).sort((a, b) => a[ci.year] - b[ci.year]);
  if (rel.length) out.push({ text: t("{n} special national relics are on the map here, such as {names}.", { n: rel.length, names: list(rel.slice(0, 2).map((r) => r[ci.name])) }), src: srcOf(D, "wikipedia_vi_relics", "Wikipedia") });
  const fest = (D.geo?.festivals || []).filter((f) => f.p === idx);
  if (fest.length) out.push({ text: t("{name} is held on day {d} of lunar month {m}.", { name: fest[0].n, d: fest[0].day, m: fest[0].month })
    + (fest.length > 1 ? ` ${t("My festival list has {k} more here.", { k: fest.length - 1 })}` : ""), src: srcOf(D, "wikipedia_vi_festivals", "Wikipedia") });
  const peak = (D.geo?.peaks || []).filter((p) => p.p === idx && p.ele).sort((a, b) => b.ele - a.ele)[0];
  if (peak) out.push({ text: t("Its highest mapped peak is {name}, {m} m.", { name: peak.n, m: int(peak.ele) }), src: srcOf(D, "osm_geo", "OpenStreetMap") });
  if (!out.length) out.push({ text: t("{province} is in the middle of the 34 provinces on every indicator I track.", { province: st.name }), src: NSO(D, yearOf(st, "population")) });
  return out;
}

function economy(D, idx) {
  const st = D.states[idx], out = [];
  for (const k of ["gdp", "gdp_pc", "grdp_growth", "income_worker", "fdi", "pci_2025"]) {
    const r = RANKED.find((x) => x.k === k), x = rank(D, r, idx);
    if (x) out.push(rankLine(D, idx, r, x));
  }
  return out;
}

/** The rice stage of `region` (crop_calendar region) in month m, one phrase per season that is not fallow. */
function riceStages(cal, m) {
  const out = [];
  for (const s of cal.seasons) {
    const name = lang === "vi" ? (/\(([^)]+)\)/.exec(s.name)?.[1] ?? s.name) : s.name;
    if (s.harvest.includes(m)) out.push(t("{season} is being harvested", { season: name }));
    else if (s.plant.includes(m)) out.push(t("{season} is being planted", { season: name }));
    else {
      const last = s.plant[s.plant.length - 1], first = s.harvest[0];
      const inGrow = last < first ? m > last && m < first : m > last || m < first;
      if (inGrow) out.push(t("{season} is growing", { season: name }));
    }
  }
  return out;
}

// rice: the province's rice hexes (living.json) and their calendar region → one line, or null (no rice hexes)
function riceLine(D, idx, month) {
  const L = D.living, own = D.raw.owner, mn = monthName(month);
  if (!L?.rice?.cells) return null;
  const regions = Object.keys(L.crop_calendar.regions), cnt = regions.map(() => 0);
  L.rice.cells.forEach((c, k) => { if (own[c] === idx) cnt[L.rice.region[k]]++; });
  const n = cnt.reduce((a, b) => a + b, 0);
  if (!n) return null;
  const reg = regions[cnt.indexOf(Math.max(...cnt))], stages = riceStages(L.crop_calendar.regions[reg], month);
  return { text: stages.length ? t("Rice in {month}: {stages} ({n} rice hexes here, {region} calendar).", { month: mn, stages: list(stages), n, region: t(L.crop_calendar.regions[reg].name) })
    : t("Rice in {month}: the fields rest between seasons ({region} calendar).", { month: mn, region: t(L.crop_calendar.regions[reg].name) }), src: srcOf(D, "usda_ipad_cropcal", "USDA FAS") };
}

// a festival's solar date in Gregorian year `year` (seasons.json keys solar dates by the lunar year: a month-11/12
// festival of lunar 2025 falls in January 2026)
const solarIn = (f, year) => Object.values(solarOf(f, year - 1, year)).find((d) => d.startsWith(`${year}-`));
function season(D, idx, month, year) {
  const st = D.states[idx], out = [], mn = monthName(month);
  const fest = (D.seasons?.festivals || []).filter((f) => f.p === idx && +solarIn(f, year)?.slice(5, 7) === month);
  if (fest.length) out.push({ text: t("In {month} {year}: {names} ({date}).", { month: mn, year, names: list(fest.slice(0, 2).map((f) => f.n)), date: fmtDay(solarIn(fest[0], year)) }), src: srcOf(D, "wikipedia_vi_festivals", "Wikipedia") });
  const sights = (D.seasons?.sights || []).filter((s) => s.months?.includes(month) && ownerAt(D, s.x, s.y) === idx);
  for (const s of sights.slice(0, 2)) out.push({ text: t("Now is the time for {sight}.", { sight: lang === "vi" ? s.vi : s.en }), src: { label: `Wikipedia: ${s.source_title}`, url: s.source } });
  const rice = riceLine(D, idx, month);
  if (rice) out.push(rice);
  const sm = D.seasons?.storms?.months?.[month];
  if (sm) {
    const top = (sm.top || []).some(([a]) => a === st.abbr);
    out.push({ text: sm.count ? t("Storms: {n} passed near Vietnam in {month} over {y} years ({a}–{b}){top}.", { n: sm.count, month: mn, y: D.seasons.storms.years, a: D.seasons.storms.since, b: D.seasons.storms.until, top: top ? t(", and {province} is among the most often hit that month", { province: st.name }) : "" })
      : t("Storms: none passed near Vietnam in {month} over {y} years ({a}–{b}).", { month: mn, y: D.seasons.storms.years, a: D.seasons.storms.since, b: D.seasons.storms.until }), src: srcOf(D, "ibtracs", "IBTrACS") });
  }
  if (!fest.length && !sights.length) out.unshift({ text: t("None of the festivals or seasonal sights in my lists falls in {province} in {month}.", { province: st.name, month: mn }), src: srcOf(D, "wikipedia_vi_festivals", "Wikipedia") });
  return out;
}

function history(D, idx) {
  const st = D.states[idx], out = [];
  const ev = (D.history?.events || []).filter((e) => e.x != null && !/^Nationwide/.test(e.placed || "") && ownerAt(D, e.x, e.y) === idx).sort((a, b) => a.year - b.year);
  const pick = ev.length > 2 ? [ev[0], ev[ev.length - 1]] : ev;
  for (const e of pick) {
    const m = /^https:\/\/\w+\.wikipedia\.org\/wiki\/(.+)$/.exec(e.cite || "");
    out.push({ text: `${fmtWhen(e)}: ${lang === "vi" && e.text_vi ? e.text_vi : e.text}`, src: { label: m ? `Wikipedia: ${decodeURIComponent(m[1]).replace(/_/g, " ")}` : e.cite, url: e.cite } });
  }
  if (ev.length > 2) out.push({ text: t("The History list places {n} events here.", { n: ev.length }), src: srcOf(D, "wikipedia_events", "Wikipedia") });
  const ty = D.disasters?.typhoons, s = ty?.states?.[st.abbr];
  if (s) out.push({ text: t("Since {y}, {n} tropical storms passed within {km} km of {province}", { y: ty.since, n: s.total, km: ty.radius_km, province: st.name })
    + (s.strong ? t("; {k} of them at typhoon strength.", { k: s.strong }) : t(", none at typhoon strength.")), src: srcOf(D, "ibtracs", "IBTrACS") });
  const ch = (D.chapters || []).find((c) => c.steps?.some((x) => (x.fit || []).includes(st.abbr) || (x.hl || []).includes(st.abbr)));
  if (ch) out.push({ text: t("Story: {title}", { title: ch.title }), story: ch.id });
  if (!out.length) out.push({ text: t("The History list has no event placed in {province} yet.", { province: st.name }), src: srcOf(D, "wikipedia_events", "Wikipedia") });
  return out;
}

/** Lines answering topic id for province idx (month 1–12 and year for "season"). */
export function answer(D, idx, id, month, year) {
  if (id === "highlights") return highlights(D, idx);
  if (id === "economy") return economy(D, idx);
  if (id === "season") return season(D, idx, month, year);
  if (id === "history") return history(D, idx);
  return intro(D, idx);
}
// where the guide stands on the map: the province's land hex nearest the median of its hexes (the median ignores
// far islands such as Hoàng Sa and Trường Sa)
export function centreOf(D, idx) {
  const c = cellsOf(D, idx);
  if (!c.length) return null;
  const med = (a) => a.sort((u, v) => u - v)[a.length >> 1];
  const mx = med(c.map((i) => D.grid.cx(i))), my = med(c.map((i) => D.grid.cy(i)));
  let best = c[0], bd = Infinity;
  for (const i of c) { const d = Math.hypot(D.grid.cx(i) - mx, D.grid.cy(i) - my); if (d < bd) { bd = d; best = i; } }
  return [D.grid.cx(best), D.grid.cy(best)];
}

// --- tiny people on the map (ext/people): what one says when tapped ---------------------------------------------------
// who = {kind: "farmer" | "herder" | "trader" | "commuter" | "festival" | "lantern", name? (market), n? (markets mapped in
// the province), fest? (a seasons.json festival)}. The person is illustrative; every line is the province's data.
export const PERSON = { farmer: "A farmer in the paddy", herder: "A herder on the dyke", trader: "A trader at the market",
  commuter: "Someone on the way to school or work", festival: "Someone at the festival", lantern: "A lantern by the river" };
const rankOf = (D, idx, k) => { const r = RANKED.find((x) => x.k === k), x = rank(D, r, idx); return x && rankLine(D, idx, r, x); };
export function personLines(D, idx, who, month, year) {
  const st = D.states[idx], out = [];
  const push = (l) => { if (l) out.push(l); };
  if (who.kind === "farmer" || who.kind === "herder") { push(riceLine(D, idx, month)); push(rankOf(D, idx, "paddy")); }
  else if (who.kind === "trader") {
    if (who.name && who.n) push({ text: t("{name} is one of {n} marketplaces OpenStreetMap maps in {province}.", { name: who.name, n: int(who.n), province: st.name }), src: srcOf(D, "osm_poi", "OpenStreetMap") });
    push(rankOf(D, idx, "income_worker"));
  } else if (who.kind === "commuter") { push(rankOf(D, idx, "urban")); push(rankOf(D, idx, "density")); }
  else if (who.kind === "festival" && who.fest) {
    const f = who.fest, d = solarIn(f, year);
    push({ text: t("{name} is held on day {d} of lunar month {m}.", { name: f.n, d: f.day, m: f.month }) + (d ? ` ${t("This year that is {date}.", { date: fmtDay(d) })}` : ""), src: srcOf(D, "wikipedia_vi_festivals", "Wikipedia") });
  } else if (who.kind === "lantern") push({ text: t("Tonight is the 15th of the lunar month (rằm), by the Vietnamese lunar calendar."), src: srcOf(D, "hnd_amlich", "Hồ Ngọc Đức") });
  if (!out.length) out.push(...intro(D, idx).slice(1));
  return out;
}
