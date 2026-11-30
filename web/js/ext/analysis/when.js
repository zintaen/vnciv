// "Mùa nào đi đâu / Where to go when": the 📊 Số liệu tab (an=when) that lists, month by month, what the atlas's sourced
// data says is on where: sights with quoted months (regions.json, seasons.json, flora.json), festivals (game/culture.json,
// lunar dates computed by core/clock for the year shown), markets (livelihood.json: weekly ones every month, the annual
// one on its lunar date) and wildlife seasons (wildlife.json links with quoted months). Every item cites its source.
// Loaded by ext/analysis the first time the tab opens; data files load then too. A row's button opens the place's
// card (the search pick's: fly, mark, ext/explore photos card); a row without a point opens its province.
import { t, lang } from "../../i18n.js";
import { esc } from "../../format.js";
import { now, vnParts, lunarDateIn } from "../../core/clock.js";
import { mapToLonLat } from "../../core/util.js";
import { slug } from "../../core/places.js";

export const REGIONS = [["bac", "North"], ["trung", "Centre"], ["tn", "Central Highlands"], ["nam", "South"]];
export const INTERESTS = [["festival", "Festivals"], ["nature", "Flowers & landscapes"], ["market", "Markets"], ["wildlife", "Wildlife"], ["work", "Farm life"]];
const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const WD = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]; // ISO 1–7

/** The region of a point: a stated latitude / longitude rule (not the official regions). */
// ponytail: a lat/lon box rule; the NSO regions by province (culture.json provinces) if a border case matters
export function regionOf(lon, lat) {
  if (!Number.isFinite(lat)) return null;
  if (lat > 20) return "bac";
  if (lat >= 11.3 && lat <= 15.3 && lon < 108.6) return "tn";
  return lat < 11.3 ? "nam" : "trung";
}
const osmUrl = (o) => (o ? `https://www.openstreetmap.org/${o}` : null);

/** docs {regions, seasons, flora, livelihood, wildlife, culture} (each optional), year (Vietnam) →
 *  [{id, months, kind, interest, name, name_en, region, x, y, wd, state, note, approx, cite: {url, title}}]. */
export function monthItems(docs, year) {
  const out = [], seen = new Set();
  const add = (it) => {
    const k = slug(it.name);
    if (!it.cite?.url || !it.months?.length || seen.has(it.id) || seen.has(k)) return;
    if (!Number.isFinite(it.x) && !it.state) return; // nowhere to open (Chợ tình Sa Pa: no point in the data)
    seen.add(it.id); seen.add(k);
    const ll = Number.isFinite(it.lat) ? [it.lon, it.lat] : Number.isFinite(it.x) ? mapToLonLat(it.x, it.y) : [NaN, NaN];
    out.push({ region: regionOf(ll[0], ll[1]), ...it });
  };
  // sights with quoted months (the same sight in several files is listed once)
  const NATURE = new Set(["landscape"]);
  for (const s of docs.regions?.items || []) {
    if (!s.months?.length) continue;
    add({ id: `r:${s.id}`, months: s.months, kind: s.kind, interest: NATURE.has(s.cat) ? "nature" : "work", name: s.vi, name_en: s.en,
      x: s.x, y: s.y, lon: s.lon, lat: s.lat, cite: { url: s.source, title: s.source_title }, quote: s.quote });
  }
  for (const s of [...(docs.seasons?.sights || []), ...(docs.flora?.sights || [])]) {
    add({ id: `s:${s.id}`, months: s.months, kind: s.kind, interest: "nature", name: s.vi, name_en: s.en,
      x: s.x, y: s.y, lon: s.lon, lat: s.lat, cite: { url: s.source, title: s.source_title }, quote: s.quote });
  }
  // festivals: the solar month of their lunar date in this year's lunar year
  const provRegion = (abbr) => { const f = docs.culture?.provinces?.[abbr]?.formers?.[0]; return f ? f[3] || "tn" : null; };
  for (const f of docs.culture?.festivals || []) {
    if ((f.cal ?? "lunar") !== "lunar" || !f.month || !f.day) continue;
    const d = lunarDateIn(year, f.month, f.day);
    if (!d) continue;
    const at = f.at || {};
    add({ id: `f:${f.id}`, months: [+d.slice(5, 7)], date: d, lunar: [f.day, f.month], kind: "festival", interest: "festival", name: f.vi, name_en: f.en || null,
      x: at.x, y: at.y, lon: at.lon, lat: at.lat, state: at.state || f.states?.[0] || null, approx: !!f.approx,
      cite: { url: f.wiki || f.url, title: f.wiki ? decodeURIComponent(f.wiki.split("/wiki/")[1] || "").replace(/_/g, " ") : "Lễ hội Việt Nam" } });
    const last = out.at(-1);
    if (last?.id === `f:${f.id}` && !last.region) last.region = provRegion(last.state);
  }
  // markets: weekly every month (with their day), an annual one on its lunar date
  for (const m of docs.livelihood?.markets || []) {
    const at = m.at || {}, cite = { url: m.wiki || osmUrl(m.osm), title: m.wiki ? m.vi : "OpenStreetMap" };
    let months = ALL, extra = {};
    if (m.kind === "annual") {
      const d = m.lunar && lunarDateIn(year, m.lunar.month, m.lunar.day);
      if (!d) continue;
      months = [+d.slice(5, 7)]; extra = { date: d, lunar: [m.lunar.day, m.lunar.month] };
    }
    add({ id: `m:${m.id}`, months, kind: m.kind, interest: "market", name: m.vi, name_en: m.en, days: m.days || null, ...extra,
      x: at.x, y: at.y, lon: at.lon, lat: at.lat, wd: m.wd, state: at.state || null, cite });
  }
  // wildlife: a species at a site in the quoted months (species the data generalises to a region are left out here)
  const W = docs.wildlife, sp = new Map((W?.species || []).map((s) => [s.id, s])), site = new Map((W?.sites || []).map((s) => [s.id, s]));
  for (const l of W?.links || []) {
    const s = sp.get(l.sp), p = site.get(l.site);
    if (!l.months?.length || !s || !p || s.generalise === "region") continue;
    const c = l.season_cite || l.cite;
    add({ id: `w:${l.sp}@${l.site}`, months: l.months, kind: s.group, interest: "wildlife", name: `${s.vi} · ${p.vi}`, name_en: `${s.en} · ${p.en}`,
      x: p.x, y: p.y, wd: p.wd, cite: { url: c?.url, title: c?.title }, quote: c?.q });
  }
  return out;
}

/** The tab's state and HTML: createWhen(app) → {html(), click(button) → true when it changed}. */
export async function createWhen(app) {
  const get = (n) => app.loadData(n).catch(() => null);
  const [regions, seasons, flora, livelihood, wildlife, culture] = await Promise.all([get("regions"), get("seasons"), get("flora"), get("livelihood"), get("wildlife"),
    fetch(new URL("data/game/culture.json", document.baseURI)).then((r) => (r.ok ? r.json() : null)).catch(() => null)]);
  if (!document.getElementById("wn-style")) document.head.appendChild(Object.assign(document.createElement("style"), { id: "wn-style", textContent: WHEN_CSS }));
  const docs = { regions, seasons, flora, livelihood, wildlife, culture };
  const S = { m: vnParts(now()).m, region: null, interest: null };
  let year = null, items = [];
  const list = () => {
    const y = vnParts(now()).y; // follows the time machine (core/clock now)
    if (y !== year) { year = y; items = monthItems(docs, y); }
    return items;
  };
  const monthName = (m) => (lang === "vi" ? `Tháng ${m}` : new Date(Date.UTC(2000, m - 1, 1)).toLocaleString("en-GB", { month: "long", timeZone: "UTC" }));
  const dmy = (iso) => { const [, m, d] = iso.split("-").map(Number); return lang === "vi" ? `${d}/${m}` : `${d} ${monthName(m).slice(0, 3)}`; };
  const subOf = (it) => {
    const bits = [];
    if (it.date) bits.push(`${dmy(it.date)}${it.lunar ? ` (${t("lunar {d}/{m}", { d: it.lunar[0], m: it.lunar[1] })})` : ""}`);
    else if (it.days) bits.push(t("every {days}", { days: it.days.map((d) => t(WD[d - 1])).join(", ") }));
    else if (it.months.length < 12) bits.push(it.months.length === 1 ? monthName(it.months[0]) : `${monthName(it.months[0])} – ${monthName(it.months.at(-1))}`);
    const r = REGIONS.find(([k]) => k === it.region);
    if (r) bits.push(t(r[1]));
    if (it.approx) bits.push(t("place approximate"));
    return bits.join(" · ");
  };
  function html() {
    const all = list(), m = S.m;
    const inM = all.filter((it) => it.months.includes(m) && (!S.region || it.region === S.region) && (!S.interest || it.interest === S.interest));
    // seasonal things first, then the every-month markets; by name within
    inM.sort((a, b) => (a.months.length === 12) - (b.months.length === 12) || INTERESTS.findIndex(([k]) => k === a.interest) - INTERESTS.findIndex(([k]) => k === b.interest) || a.name.localeCompare(b.name, "vi"));
    const chip = (act, v, label, on) => `<button type="button" data-act="${act}" data-v="${esc(v)}" aria-pressed="${on}">${esc(label)}</button>`;
    const months = ALL.map((k) => chip("w-m", k, lang === "vi" ? `T${k}` : monthName(k).slice(0, 3), k === m)).join("");
    const regs = [chip("w-r", "", t("All regions"), !S.region), ...REGIONS.map(([k, l]) => chip("w-r", k, t(l), S.region === k))].join("");
    const ints = [chip("w-i", "", t("All interests"), !S.interest), ...INTERESTS.map(([k, l]) => chip("w-i", k, t(l), S.interest === k))].join("");
    const ICON = { festival: "🏮", nature: "🌸", market: "🧺", wildlife: "🦢", work: "🌾" };
    const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
    const rows = inM.map((it) => {
      const name = lang !== "vi" && it.name_en ? it.name_en : it.name, k = all.indexOf(it);
      return `<li class="wn-row"><button type="button" class="wn-go" data-act="w-go" data-v="${k}" title="${esc(t("Open on the map"))}"><span aria-hidden="true">${ICON[it.interest] || "•"}</span>
        <span><b>${esc(name)}</b><small>${esc(subOf(it))}</small></span></button>
        <a class="wn-src" href="${esc(it.cite.url)}" target="_blank" rel="noopener noreferrer" title="${esc(it.quote || it.cite.title || "")}">${esc(t("Source"))}: ${esc(host(it.cite.url))}</a></li>`;
    }).join("");
    return `<p class="an-muted">${esc(t("What is on where, month by month: sights, festivals, markets and wildlife whose months a cited source gives."))}</p>
      <div class="an-seg wn-months" role="group" aria-label="${esc(t("Month"))}">${months}</div>
      <div class="an-seg" role="group" aria-label="${esc(t("Region"))}">${regs}</div>
      <div class="an-seg" role="group" aria-label="${esc(t("Interest"))}">${ints}</div>
      <h3 class="an-h3">${esc(monthName(m))} · ${esc(t("{n} places", { n: inM.length }))}</h3>
      ${rows ? `<ul class="wn-list">${rows}</ul>` : `<p class="an-muted">${esc(t("Nothing listed for this month with these filters."))}</p>`}
      <p class="an-muted wn-foot">${esc(t("Festival dates are computed from the lunar calendar for {year}; a festival marked “place approximate” is placed at its temple or town. Regions by a latitude rule (North above 20°N; Central Highlands 11.3–15.3°N west of 108.6°E). Weekly markets are listed every month. The Map panel's Season calendar shows a month on the map.", { year }))}</p>`;
  }
  function open(it) {
    if (Number.isFinite(it.x) && Number.isFinite(it.y)) {
      const label = lang !== "vi" && it.name_en ? it.name_en : it.name;
      app.flyTo(it.x, it.y, Math.max(app.cam?.scale || 0, 3));
      app.highlight?.({ x: it.x, y: it.y, label });
      app.explore?.photos?.showPlace?.({ x: it.x, y: it.y, name: it.name, wd: it.wd });
    } else if (it.state) app.selectState(it.state);
  }
  function click(b) {
    const a = b.dataset.act, v = b.dataset.v;
    if (a === "w-m") S.m = +v;
    else if (a === "w-r") S.region = v || null;
    else if (a === "w-i") S.interest = v || null;
    else if (a === "w-go") { const it = items[+v]; if (it) open(it); return false; }
    else return false;
    return true;
  }
  return { html, click, get state() { return S; } };
}

export const WHEN_CSS = `
.wn-list { list-style: none; margin: 4px 0; padding: 0; }
.wn-row { display: flex; align-items: center; gap: 8px; padding: 4px 0; border-bottom: 1px solid rgba(201,164,92,.18); }
.wn-go { flex: 1; display: flex; gap: 8px; align-items: flex-start; text-align: left; background: none; border: 0; color: var(--ink); cursor: pointer; font: inherit; padding: 2px 0; min-height: 24px; }
.wn-go:hover b, .wn-go:focus-visible b { color: var(--gold-bright); text-decoration: underline; }
.wn-go small { display: block; color: var(--ink-dim); font-size: 11.5px; }
.wn-src { flex: none; font-size: 11px; color: var(--ink-dim); }
.wn-src:hover { color: var(--gold-bright); }
.wn-months button { min-width: 34px; }
.wn-foot { margin-top: 10px; font-size: 11px; }`;
