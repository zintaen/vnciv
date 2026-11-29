// Timeline ("dòng thời gian"): a year control at the bottom of the map (#turn, beside the Map button) that steps the map through the years.
//  * lenses with a series in timeline.json (series[*].lens) are recoloured with that year's values (app.setLensView);
//    a province without a value that year is no-data grey, never interpolated; the domain is fixed over all years
//  * the typhoon lens ("disasters") shows only that season's storms (1980–) and lists them in a card
//  * forest_loss.json (if present) gives the "forest_loss" lens a per-year view
//  * city banners show that year's population (63 former provinces) and the top bar's population is that year's sum;
//    the other top-bar values stay the latest, labelled so
//  * before the 1 July 2025 merger the borders and names are the 63 former provinces (world.js adminBorders)
//  * events (timeline.json + history.json) as slider markers (inside the range) and a History list
// Hash key year= (absent = "now": the latest data, the lenses as published). [ and ] step; ▶ plays one year / 1.2 s.
// Replays (replay.js): a storm along its track (▶ in the storms card), the 2025 merger (crossing into 2025 or the merger
// card's button) and the forest loss accumulating 2001→2025 (the forest lens's ▶ button).
import { t, lang } from "../../i18n.js";
import { esc, compact, int } from "../../format.js";
import { adminBorders } from "../../world.js";
import { createReplay } from "./replay.js";
import { reducedMotion } from "../../app/motion.js";

const PLAY_MS = 1200;
const STORM_LENS = "disasters";
const FOREST_LENS = "forest_loss";
const STATUS = { final: "final", prel: "preliminary", est: "estimate" };
// history.json categories (its `categories` gives the same names) and the eras the History list is grouped by
const CATS = { dynasty: "Founding and dynasties", modern: "Modern and contemporary", admin: "Provinces and administration", infra: "Infrastructure",
  disaster: "Disasters", culture: "Culture and heritage", economy: "Economy and integration", science: "Science and sport" };
const ERAS = [[-1e4, 938, "To 938: legend and the northern rule"], [938, 1858, "938–1857: the dynasties"], [1858, 1945, "1858–1944: the French period"],
  [1945, 1976, "1945–1975: independence and war"], [1976, 1986, "1976–1985: reunification"], [1986, 1e4, "1986 to today: Đổi Mới"]];
const reduced = () => reducedMotion.matches; // the Effects switch (the system setting is its default)

export async function install(app) {
  const T = await app.loadData("timeline");
  if (!T || !Array.isArray(T.years)) return;
  const w = app.w, raw = w.raw, n = w.grid.size;
  const countyIso = (raw.counties || []).map((c) => c.geoid);
  const stateAbbr = raw.states.map((s) => s.abbr);
  const mergerYear = +String(T.merger?.date || "2025").slice(0, 4);
  const seasons = T.storms.map((s) => s.season);
  const stormRange = [Math.min(...seasons), Math.max(...seasons, ...T.years)];
  const seriesByLens = new Map(Object.values(T.series).filter((s) => s.lens).map((s) => [s.lens, s]));
  const pop63 = T.series.population?.levels?.["63"] || {};
  let history = null, forest = null;
  app.loadData("history").then((h) => { history = h; renderMarks(); if (card?.kind === "history") showHistory(); });

  // before the card: Esc closes a replay first. On phones the card (storms, History, an event) steps aside while a
  // replay plays and comes back after it: above a sheet the bar rises into the card (the 2025 merger of a story step
  // ran over an open History card).
  let cardAside = false;
  const replay = createReplay(app, T, {
    onOpen: () => { if (app.isMobile?.() && !cardEl.hidden) { cardAside = true; cardEl.hidden = true; } },
    onClose: () => { if (cardAside) { cardAside = false; cardEl.hidden = !card || (card.kind === "storms" && cramped()); } },
  });

  let year = null; // null = now
  let asked = null; // the year last asked for (hash, slider, keys) before clamping: a lens with a wider range gets it back
  let playing = 0;

  // --- ranges ---------------------------------------------------------------------------------------------------
  const lensId = () => app.state.lens?.id || null;
  function range() {
    if (lensId() === STORM_LENS) return stormRange;
    if (lensId() === FOREST_LENS && forest?.years?.length) return [forest.years[0], forest.years.at(-1)];
    return [T.years[0], T.years.at(-1)];
  }
  const clamp = (y) => {
    if (y == null) return null;
    const [a, b] = range();
    return Math.max(a, Math.min(b, y));
  };

  // --- lens views -----------------------------------------------------------------------------------------------
  // Fixed domains, computed once per lens over every year (and both levels) so colours compare across years.
  const domains = new Map();
  function seriesDomain(lens, s) {
    if (domains.has(lens.id)) return domains.get(lens.id);
    let lo = Infinity, hi = -Infinity;
    for (const lv of Object.values(s.lens_values || {})) for (const byYear of Object.values(lv)) for (const v of Object.values(byYear)) {
      if (!Number.isFinite(v) || (lens.scale === "log" && v <= 0)) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const d = Number.isFinite(lo) && hi > lo ? [lo, hi] : lens.domain;
    domains.set(lens.id, d);
    return d;
  }
  const hasYear = (lv, y) => !!lv && Object.values(lv).some((v) => v[y] != null);
  const statusText = (s, y) => (s.status?.[y] ? t(STATUS[s.status[y]] || s.status[y]) : "");
  // (a series note ends with its own full stop: no ".." before the lens note)
  const noteOf = (parts, lens) => [parts.filter(Boolean).join(" · ").replace(/\.$/, ""), lens.note ? t(lens.note) : ""].filter(Boolean).join(". ");

  function seriesView(lens, s, y) {
    const pref = String(lens.level || "63"), other = pref === "63" ? "34" : "63";
    const lvl = [pref, other].find((l) => hasYear(s.lens_values?.[l], String(y)));
    const values = new Array(n).fill(null);
    if (lvl) {
      const lv = s.lens_values[lvl], ys = String(y);
      const unit = lvl === "63" ? raw.county : raw.owner, keys = lvl === "63" ? countyIso : stateAbbr;
      for (let i = 0; i < n; i++) {
        if (raw.owner[i] < 0) continue;
        const v = lv[keys[unit[i]]]?.[ys];
        if (v != null) values[i] = v;
      }
    }
    const lvlText = lvl === "63" ? t("63 former provinces") : lvl === "34" ? t("34 provinces (2025 borders)") : t("no data for this year");
    // the lens description speaks of its latest year; a past year gets its own
    const description = lvl ? t("{name} in {year}, from NSO's yearly series ({level}).", { name: t(lens.name), year: y, level: lvlText })
      : t("{name}: NSO's yearly series has no figure for {year}.", { name: t(lens.name), year: y });
    // a dollar lens converts each year at that year's World Bank rate (timeline.py fx_used); the lens's own source names
    // the 2025/2024 yearbooks, which a year before 2024 does not come from
    const fxYear = lens.format === "usd" && lvl ? T.fx_used?.[String(y)] : null;
    const fxText = fxYear ? t("dollars at the World Bank {year} rate ({fx} ₫ per $)", { year: fxYear, fx: int(T.fx[String(fxYear)]) }) : "";
    const source = lens.source === "nso_yearbook" && y < 2024 ? (y <= 2018 ? "nso_yearbooks_2010_2018" : "nso_yearbooks_2019_2024") : lens.source;
    return { ...lens, id: `${lens.id}@${y}`, values, domain: seriesDomain(lens, s), year: y, level: lvl || lens.level, description, source,
      note: noteOf([t("Year {year}", { year: y }), lvl && statusText(s, String(y)), lvlText, fxText, s.note ? t(s.note) : ""], lens) };
  }

  let stormMax = 0;
  function stormCounts(y) {
    const c = new Uint8Array(n);
    for (const s of T.storms) if (s.season === y) for (const i of s.cells) c[i]++;
    return c;
  }
  function stormView(lens, y) {
    if (!stormMax) {
      for (let a = stormRange[0]; a <= stormRange[1]; a++) { const c = stormCounts(a); for (let i = 0; i < n; i++) if (c[i] > stormMax) stormMax = c[i]; }
    }
    const c = stormCounts(y);
    const values = new Array(n).fill(null);
    for (let i = 0; i < n; i++) if (raw.owner[i] >= 0) values[i] = c[i];
    const all = stormsOf(y), k = all.filter((s) => !offshoreOnly(s)).length, m = all.length - k;
    // ponytail: the top colour is "4 or more" (stormMax is 5, in a handful of hexes); a 0–5 ramp left 1-storm hexes nearly black
    return { ...lens, id: `${lens.id}@${y}`, values, domain: [0, Math.max(1, Math.min(4, stormMax))], unit: "storms that year", year: y,
      note: noteOf([t("Year {year}", { year: y }), t("{n} storms touched Vietnam", { n: k }), m ? t("{n} more only near Hoàng Sa or Trường Sa", { n: m }) : "", y < 2008 ? t("borders shown are the 63 provinces of 2008–2025") : ""], lens) };
  }

  let forestDomain = null;
  function forestView(lens, y) {
    const k = forest.years.indexOf(y);
    const values = new Array(n).fill(null);
    if (k >= 0) {
      const loss = forest.loss_ha[k];
      forest.cells.forEach((c, j) => { values[c] = forest.forest2000_ha[j] > 0 ? loss[j] / forest.forest2000_ha[j] : null; });
    }
    if (!forestDomain) {
      // ponytail: max over every year; a p99 clip if a few hexes wash the ramp out
      let hi = 0;
      for (const loss of forest.loss_ha) loss.forEach((v, j) => { const f = forest.forest2000_ha[j]; if (f > 0 && v / f > hi) hi = v / f; });
      forestDomain = [0, hi || 1];
    }
    // the lens's own name and description are the 2001–2025 total: a year's view says it is that year alone
    return { ...lens, id: `${lens.id}@${y}`, values, domain: forestDomain, scale: "linear", format: "pct", year: y,
      name: t("Forest loss in {year}", { year: y }),
      description: t("Share of the hex's year-2000 forest (tree canopy ≥ 30%) with stand-replacing loss in {year} alone (Hansen Global Forest Change v1.13, Landsat). Sensors and method changed over the years, so a step from one year to the next can be an artefact.", { year: y }),
      unit: "share of the 2000 forest lost that year",
      note: noteOf([t("Year {year}", { year: y }), k < 0 ? t("no data for this year") : ""], lens) };
  }

  let memo = { key: "", lens: null };
  function view(lens) {
    if (year == null || !lens) return null;
    const key = `${lens.id}|${year}`;
    if (memo.key === key) return memo.lens;
    let v = null;
    if (lens.id === STORM_LENS) v = stormView(lens, year);
    else if (lens.id === FOREST_LENS && forest) v = forestView(lens, year);
    else if (seriesByLens.has(lens.id)) v = seriesView(lens, seriesByLens.get(lens.id), year);
    else {
      v = { ...lens, id: `${lens.id}@static`,
        note: noteOf([t("No yearly series: this lens shows {when}", { when: lens.year ? String(lens.year) : t("its latest data") })], lens) };
    }
    memo = { key, lens: v };
    return v;
  }

  // --- banners + top bar ----------------------------------------------------------------------------------------
  const popSum = (y) => {
    const vals = Object.values(pop63).map((s) => s[String(y)]);
    return vals.length && vals.every(Number.isFinite) ? vals.reduce((a, b) => a + b, 0) : null;
  };
  function bannerPop(city) {
    if (year == null) return null;
    const v = pop63[city.counties?.[0]]?.[String(year)];
    return Number.isFinite(v) ? v : null;
  }

  function updateTopbar() {
    const bar = document.getElementById("yields");
    if (!bar) return;
    bar.querySelectorAll(".tl-chip").forEach((c) => c.remove());
    const sum = year == null ? null : popSum(year);
    let firstLatest = null;
    for (const b of bar.querySelectorAll(".yield")) {
      const val = b.children[1];
      if (!val) continue;
      if (val.dataset.latest == null) val.dataset.latest = val.textContent;
      const yearly = b.dataset.report === "population" && sum != null;
      // app.motion.countTo counts the number to its new value (ui/topbar.js seeds data-motion-num with the latest).
      const text = yearly ? compact(sum) : val.dataset.latest, num = yearly ? sum : parseFloat(val.dataset.latestNum ?? val.dataset.motionNum);
      if (val.dataset.latestNum == null && val.dataset.motionNum != null) val.dataset.latestNum = val.dataset.motionNum;
      if (app.motion && Number.isFinite(num)) app.motion.countTo(val, num, (v) => (v === num ? text : compact(v)));
      else val.textContent = text;
      b.classList.toggle("tl-latest", year != null && !yearly);
      b.classList.toggle("tl-yearly", yearly);
      if (b.dataset.title == null) b.dataset.title = b.title;
      // (no year chip: the bar has no room for it at 1280 px; the dotted underline + tooltip mark the year value)
      b.title = yearly ? `${t("Average population in {year} (NSO), sum of the 63 former provinces", { year })}. ${b.dataset.title}` : b.dataset.title;
      if (!yearly && year != null && !firstLatest) firstLatest = b;
    }
    if (firstLatest) firstLatest.insertAdjacentHTML("beforebegin", `<span class="tl-chip" title="${esc(t("These values are the latest published, not {year}", { year }))}">${esc(t("latest"))}</span>`);
  }

  // --- 63 / 34 borders ------------------------------------------------------------------------------------------
  let shown63 = false;
  function setBorders(want63, animate) {
    if (want63 === shown63) return false;
    // into the 34 the merger replay shows the change; back to the 63 the old map fades out
    if (animate && want63 && !reduced() && app.motion?.enabled !== false) fade();
    const b = adminBorders(w, want63 ? "63" : "34");
    w.bands = b.bands; w.stateLines = b.stateLines; w.bandColor = b.bandColor; w.stateLabels = b.stateLabels;
    shown63 = want63;
    return true;
  }
  function fade() {
    const src = document.getElementById("map");
    const c = document.createElement("canvas");
    c.width = src.width; c.height = src.height;
    c.className = "tl-fade";
    c.getContext("2d").drawImage(src, 0, 0);
    src.after(c);
    requestAnimationFrame(() => requestAnimationFrame(() => c.classList.add("out")));
    setTimeout(() => c.remove(), 900);
  }

  // --- events ---------------------------------------------------------------------------------------------------
  const wonderAt = (id) => app.data.wonders?.wonders?.find((x) => x.id === id) || null;
  const evYear = (e) => (Number.isFinite(e.year) ? e.year : parseInt(String(e.date), 10));
  function allEvents() {
    // a UNESCO inscription that history.json also holds (same `wonder`, with its citation) is listed once
    const hw = new Set((history?.events || []).map((e) => e.wonder).filter(Boolean));
    const out = T.events.filter((e) => !(e.wonder && hw.has(e.wonder))).map((e) => {
      const wd = e.wonder ? wonderAt(e.wonder) : null;
      return { ...e, year: evYear(e), x: wd?.x ?? null, y: wd?.y ?? null, cite: e.cite || null, place: wd ? wd.name : null, fromT: true,
        category: e.wonder ? "culture" : "admin" };
    });
    for (const e of history?.events || []) {
      if (e.id === "provinces_34") continue; // the same event as timeline.json's merger_2025 (whose cite it lends)
      out.push({ ...e, year: evYear(e) });
    }
    const m = out.find((e) => e.id === "merger_2025");
    const h34 = history?.events?.find((e) => e.id === "provinces_34");
    if (m && h34) m.cite = h34.cite;
    return out.sort((a, b) => a.year - b.year || String(a.date).localeCompare(String(b.date)));
  }
  function fmtDate(e) {
    const s = String(e.date || e.year);
    if (e.year <= 0) return t("{n} BCE", { n: 1 - e.year });
    const [Y, M, D] = s.split("-").map(Number);
    if (!M) return String(Y);
    const d = new Date(Date.UTC(2000, M - 1, D || 1));
    d.setUTCFullYear(Y); // Date.UTC reads years 0–99 as 1900–1999 (March 40 showed as March 1940)
    return new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-GB", { timeZone: "UTC", year: "numeric", month: D ? "numeric" : "long", ...(D ? { day: "numeric" } : {}) }).format(d);
  }
  // A list row names the site: nine rows of a bare "UNESCO World Heritage" told the sites apart only when opened
  const evTitle = (e) => (lang === "vi" && e.title_vi ? e.title_vi : t(e.title));
  const evText = (e) => (lang === "vi" && e.text_vi ? e.text_vi : t(e.text || ""));
  const titleOf = (e) => (e.fromT && e.place ? `${t(e.title)}: ${e.place}` : evTitle(e));
  const safeUrl = (u) => (typeof u === "string" && /^https?:\/\//.test(u) ? u : null);
  function eventHtml(e) {
    const cite = safeUrl(e.cite);
    const host = cite ? new URL(cite).hostname.replace(/^www\./, "") : "";
    // a Wikipedia citation links the revision its sentence was checked against
    const rev = (c, id) => (id && /wikipedia\.org\/wiki\//.test(c) ? `${c.split("/wiki/")[0]}/w/index.php?oldid=${encodeURIComponent(id)}` : c);
    const chap = (e.story || []).find((id) => app.story?.chapters?.some((c) => c.id === id));
    const by = parseInt(String(e.date || e.year || ""), 10); // admin events from 1976 open the historical-borders mode
    const sk = e.storm ? T.storms.findIndex((x) => x.name === e.storm.name && x.season === e.storm.season) : -1;
    return `<div class="tl-ev-date">${esc(fmtDate(e))}${e.category && CATS[e.category] ? ` · ${esc(t(CATS[e.category]))}` : ""}</div><div class="tl-ev-title">${esc(evTitle(e))}</div>
      <div class="tl-ev-text">${esc(evText(e))}</div>
      ${e.place && !e.fromT ? `<div class="tl-ev-place" title="${esc(lang === "vi" && e.placed_vi ? e.placed_vi : e.placed || "")}">📍 ${esc(lang === "vi" && e.place_vi ? e.place_vi : e.place)}</div>` : ""}
      ${cite ? `<a class="tl-ev-cite" href="${esc(rev(cite, e.revid))}" target="_blank" rel="noopener noreferrer">${esc(t("Source"))}: ${esc(host)}</a>` : ""}
      ${(e.also || []).map((a) => safeUrl(a.cite) ? ` · <a class="tl-ev-cite" href="${esc(rev(a.cite, a.revid))}" target="_blank" rel="noopener noreferrer">${esc(new URL(a.cite).hostname.replace(/^www\./, ""))}</a>` : "").join("")}
      ${chap ? `<button type="button" class="tl-link tl-story" data-story="${esc(chap)}">▶ ${esc(t("Watch the story"))}</button>` : ""}
      ${by >= 1976 && e.category === "admin" && app.borders ? `<button type="button" class="tl-link tl-borders" data-year="${by}">📜 ${esc(t("See the borders of that year"))}</button>` : ""}
      ${sk >= 0 ? `<button type="button" class="tl-link tl-storm" data-i="${sk}" data-season="${e.storm.season}">▶ ${esc(t("Replay the track"))}</button>` : ""}
      ${e.id === "merger_2025" ? `<button type="button" class="tl-link rp-merge">▶ ${esc(t("Watch the merger"))}</button>` : ""}
      ${e.x != null ? `<button type="button" class="tl-link tl-fly" data-x="${esc(e.x)}" data-y="${esc(e.y)}">${esc(t("Show on the map"))}</button>` : ""}`;
  }

  // --- card (storms of the year, an event, the history list) ----------------------------------------------------
  const cardEl = document.createElement("div");
  cardEl.className = "panel tl-card";
  cardEl.hidden = true;
  cardEl.setAttribute("role", "region");
  document.body.appendChild(cardEl);
  let card = null; // {kind: "event"|"storms"|"history", event?}
  let stormsDismissed = false;
  const stormsOf = (y) => T.storms.filter((s) => s.season === y);
  // A storm whose 100 km reach covers only Hoàng Sa / Trường Sa hexes: the national counts (disasters.json) leave it out
  const remote = new Set(raw.remote || []);
  const offshoreOnly = (s) => s.cells.length > 0 && s.cells.every((i) => remote.has(i));
  // The storms card steps aside while there is no room for it, and comes back with the room: in a story on a phone (it
  // covered all the map between the top bar and the story sheet; the story's storm steps replay through replay.storms),
  // and on desktop beside a dock when less than 570 px of map is left of the docks and an open province panel (the
  // 300 px card, the 230 px docked legend and their margins: a 768 px tablet's story, the data hub at 150 % zoom).
  // (--dock-right is what CSS leaves: 0 where the panel covers the right dock.)
  const cramped = () => {
    if (app.isMobile?.()) return app.mode === "story";
    const b = document.body, cs = getComputedStyle(b), px = (k) => parseFloat(cs.getPropertyValue(k)) || 0;
    return b.classList.contains("dock-open") && innerWidth - px("--dock-left") - px("--dock-right") - (b.classList.contains("panel-open") ? 382 : 0) < 570;
  };
  const fitCard = () => { if (card?.kind === "storms" && !cardAside) cardEl.hidden = cramped(); };
  for (const ev of ["resize", "select", "mode"]) app.on(ev, () => requestAnimationFrame(fitCard));
  function renderCard() {
    if (!card && year != null && lensId() === STORM_LENS && !stormsDismissed) card = { kind: "storms" };
    if (card?.kind === "storms" && (year == null || lensId() !== STORM_LENS)) card = null;
    if (!card) { cardEl.hidden = true; return; }
    let head = "", body = "";
    if (card.kind === "event") {
      head = t("Event");
      body = eventHtml(card.event);
    } else if (card.kind === "storms") {
      const list = stormsOf(year);
      head = t("Storms of {year}", { year });
      const go = (s) => `<button type="button" class="tl-link rp-go" data-i="${T.storms.indexOf(s)}" aria-label="${esc(t("Replay {name}", { name: s.name && s.name !== "Unnamed" ? s.name : t("Unnamed") }))}" title="${esc(t("Replay the track"))}">▶</button>`;
      body = list.length ? `${list.length > 1 ? `<button type="button" class="tl-link rp-all">▶ ${esc(t("all storms of {year}", { year }))}</button>` : ""}<ul class="tl-storms">${list.map((s) => `<li class="rp-row">${go(s)}<b>${esc(s.name && s.name !== "Unnamed" ? s.name : t("Unnamed"))}</b>
          <span>${esc(fmtDate({ date: s.date, year: s.season }))}</span><span>${offshoreOnly(s) ? esc(t("only near Hoàng Sa or Trường Sa")) : s.max_kt ? esc(t("{kt} kt max", { kt: int(s.max_kt) })) : esc(t("wind not recorded"))}</span></li>`).join("")}</ul>`
        : `<div class="tl-ev-text">${esc(t("No storm touched Vietnam this year."))}</div>`;
      body += `<div class="tl-foot">${esc(t("IBTrACS tracks passing within 100 km of a hex; max wind while within 100 km of the mainland (JMA 10-minute wind; JTWC 1-minute only for a storm JMA did not track)."))}${(T.provisional_seasons || []).includes(year) ? ` <b>${esc(t("{year} tracks are provisional and may still change.", { year }))}</b>` : ""}</div>`;
    } else {
      head = t("History");
      const evs = allEvents();
      card.events = evs;
      const n = (c) => evs.filter((e) => c === "all" || e.category === c).length;
      const chips = ["all", ...Object.keys(CATS).filter((c) => n(c))].map((c) => `<button type="button" class="tl-chip" data-cat="${c}" aria-pressed="${(card.cat || "all") === c}">${esc(c === "all" ? t("All") : t(CATS[c]))} <span>${n(c)}</span></button>`).join("");
      body = `<div class="tl-hist-ctl"><input type="search" class="tl-hist-q" placeholder="${esc(t("Search the history"))}" aria-label="${esc(t("Search the history"))}" value="${esc(card.q || "")}">
          <div class="tl-chips" role="group" aria-label="${esc(t("Categories"))}">${chips}</div></div>
        <div class="tl-hist-list">${histList()}</div>
        ${history?.rules?.legend ? `<div class="tl-foot">${esc(t(history.rules.legend))}</div>` : ""}`;
    }
    cardEl.setAttribute("aria-label", head);
    cardEl.innerHTML = `<div class="tl-card-head"><span>${esc(head)}</span><button type="button" class="icon-btn tl-card-close" aria-label="${esc(t("Close"))}">✕</button></div><div class="tl-card-body">${body}</div>`;
    cardEl.hidden = cardAside || (card.kind === "storms" && cramped());
  }
  // The History list: filtered by category chip and search text, grouped by era; each era is its own <ol> that the
  // browser skips rendering while off-screen (content-visibility).
  const fold = (x) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
  function histList() {
    const evs = card.events, q = fold(card.q).trim(), cat = card.cat || "all";
    const hit = (e) => (cat === "all" || e.category === cat) && (!q || fold(`${e.title} ${e.title_vi || ""} ${e.text || ""} ${e.text_vi || ""} ${e.place || ""} ${e.place_vi || ""} ${titleOf(e)}`).includes(q));
    const groups = ERAS.map(([a, b, name]) => [name, evs.map((e, k) => [e, k]).filter(([e]) => e.year >= a && e.year < b && hit(e))]).filter(([, l]) => l.length);
    if (!groups.length) return `<p class="tl-ev-text">${esc(t("No event matches."))}</p>`;
    return groups.map(([name, l]) => `<h4 class="tl-era">${esc(t(name))} <span>${l.length}</span></h4><ol class="tl-hist">${l.map(([e, k]) => `<li><button type="button" class="tl-link tl-hist-item" data-k="${k}" aria-expanded="${card.open === k}">
          <span class="tl-ev-date">${esc(fmtDate(e))}</span> ${esc(titleOf(e))}</button>${card.open === k ? `<div class="tl-hist-body">${eventHtml(e)}</div>` : ""}</li>`).join("")}</ol>`).join("");
  }
  const refreshList = () => { const l = cardEl.querySelector(".tl-hist-list"); if (l) l.innerHTML = histList(); };
  cardEl.addEventListener("input", (ev) => {
    if (!ev.target.classList.contains("tl-hist-q") || card?.kind !== "history") return;
    card.q = ev.target.value;
    card.open = -1;
    refreshList();
  });
  function showEvent(e) { card = { kind: "event", event: e }; renderCard(); }
  function showHistory(open = card?.kind === "history" ? card.open : -1) {
    const was = card?.kind === "history" ? card : {};
    // opening at an event clears the filters that would hide it
    card = { kind: "history", open, cat: open >= 0 ? "all" : was.cat, q: open >= 0 ? "" : was.q };
    renderCard();
  }
  function closeCard() {
    if (card?.kind === "storms") stormsDismissed = true;
    const hadFocus = cardEl.contains(document.activeElement);
    card = null;
    renderCard();
    if (hadFocus) $(".tl-hist-btn")?.focus();
  }
  // The tour takes the screen and the camera (ext/tour emits "tour"): a card or a replay would cover it and take its Esc.
  app.on("tour", () => { replay.close(); if (!cardEl.hidden) closeCard(); });
  // Esc closes the card like its ✕ when it is the topmost layer (app.ui.esc).
  app.ui.esc.register({ id: "timeline-card", el: cardEl, isOpen: () => !cardEl.hidden, close: () => closeCard() });
  // a category chip reached by Tab, half past the end of its scrolling row: Chrome scrolls only a hidden one into view
  cardEl.addEventListener("focusin", (ev) => { if (ev.target.matches(".tl-chip")) ev.target.scrollIntoView({ block: "nearest", inline: "nearest" }); });
  cardEl.addEventListener("click", (ev) => {
    if (ev.target.closest(".tl-card-close")) return closeCard();
    const go = ev.target.closest(".rp-go");
    if (go) return void replay.storms([+go.dataset.i], year);
    if (ev.target.closest(".rp-all")) return void replay.storms(stormsOf(year).map((s) => T.storms.indexOf(s)), year);
    if (ev.target.closest(".rp-merge")) {
      play(false);
      if (shown63) setYear(mergerYear); // crossing into 2025 plays it
      else replay.merger({ home: true });
      return;
    }
    const chip = ev.target.closest(".tl-chip");
    if (chip && card?.kind === "history") {
      card.cat = chip.dataset.cat;
      card.open = -1;
      cardEl.querySelectorAll(".tl-chip").forEach((c) => c.setAttribute("aria-pressed", String(c === chip)));
      return refreshList();
    }
    const sto = ev.target.closest(".tl-story");
    if (sto && app.story) { closeCard(); return void app.story.open({ kind: "chapter", ch: sto.dataset.story, i: 0 }); }
    const bo = ev.target.closest(".tl-borders");
    if (bo && app.borders) { closeCard(); return void app.borders.show(+bo.dataset.year); }
    const sr = ev.target.closest(".tl-storm");
    if (sr) {
      play(false);
      app.setLens(STORM_LENS);
      setYear(+sr.dataset.season);
      return void replay.storms([+sr.dataset.i], +sr.dataset.season);
    }
    const fly = ev.target.closest(".tl-fly");
    if (fly) app.flyTo(+fly.dataset.x, +fly.dataset.y, Math.max(app.cam.scale, 1.2));
    const item = ev.target.closest(".tl-hist-item");
    if (item) {
      const k = +item.dataset.k;
      card.open = card.open === k ? -1 : k; // keeps the filters
      refreshList();
      cardEl.querySelector(`.tl-hist-item[data-k="${k}"]`)?.focus();
    }
  });

  // --- the control ----------------------------------------------------------------------------------------------
  const turn = document.getElementById("turn");
  turn.classList.add("tl");
  turn.title = t(app.data.nation?.vintage || "");
  turn.innerHTML = `<button type="button" class="tl-btn tl-prev" aria-label="${esc(t("Previous year ([)"))}" title="${esc(t("Previous year ([)"))}">‹</button>
    <span class="tl-yr"><span class="tl-cap" aria-hidden="true">${esc(t("Year"))}</span><b class="tl-label" aria-live="polite"></b></span>
    <button type="button" class="tl-btn tl-next" aria-label="${esc(t("Next year (])"))}" title="${esc(t("Next year (])"))}">›</button>
    <span class="tl-track"><input type="range" class="tl-range" step="1" aria-label="${esc(t("Year"))}"><span class="tl-marks"></span></span>
    <button type="button" class="tl-btn tl-play" aria-pressed="false"></button>
    <button type="button" class="tl-btn tl-fplay" hidden></button>
    <button type="button" class="tl-btn tl-hist-btn" aria-label="${esc(t("History"))}" title="${esc(t("History: dated events with sources"))}">📜</button>`;
  const $ = (s) => turn.querySelector(s);
  const rangeEl = $(".tl-range"), label = $(".tl-label"), playBtn = $(".tl-play"), marks = $(".tl-marks");

  function renderControl() {
    const [a, b] = range();
    rangeEl.min = a;
    rangeEl.max = b + 1; // the last stop is "now"
    rangeEl.value = year == null ? b + 1 : year;
    const txt = year == null ? t("Now") : String(year);
    label.textContent = txt;
    rangeEl.setAttribute("aria-valuetext", txt);
    const prev = $(".tl-prev"), next = $(".tl-next"), had = document.activeElement;
    prev.disabled = year != null && year <= a;
    next.disabled = year == null;
    // A focused button that just became disabled would drop keyboard focus to <body>: hand it to its twin.
    if (had === prev && prev.disabled) next.focus();
    else if (had === next && next.disabled) prev.focus();
    const fb = $(".tl-fplay");
    fb.hidden = !(lensId() === FOREST_LENS && forest?.years?.length);
    if (!fb.hidden) {
      fb.textContent = `▶ ${forest.years[0]}→${forest.years.at(-1)}`;
      const l = t("Play the forest loss adding up year by year, {a}→{b}", { a: forest.years[0], b: forest.years.at(-1) });
      fb.title = l; fb.setAttribute("aria-label", l);
    }
    playBtn.textContent = playing ? "❚❚" : "▶";
    playBtn.setAttribute("aria-pressed", String(!!playing));
    const pl = playing ? t("Pause") : t("Play the years");
    playBtn.setAttribute("aria-label", pl);
    playBtn.title = pl;
  }
  let marksSig = "";
  const MARK_PX = 24;
  function renderMarks() {
    const [a, b] = range();
    const evs = allEvents().filter((e) => e.year >= a && e.year <= b);
    const W = Math.round(marks.getBoundingClientRect().width);
    const sig = `${a}-${b}-${evs.length}-${W}`;
    if (sig === marksSig) return;
    marksSig = sig;
    const span = b + 1 - a || 1;
    // Each mark is a 24 × 24 px target (WCAG 2.5.8) and marks never overlap: a year closer than 24 px to the previous
    // mark joins it, so one mark can stand for several years; a mark with several events opens the History list (the
    // 📜 button lists every event) at its first one.
    const had = marks.contains(document.activeElement) ? document.activeElement.dataset.id : null; // (L: a new range)
    const years = [...new Set(evs.map((e) => e.year))].sort((p, q) => p - q), groups = [];
    for (const y of years) {
      const x = ((y - a) / span) * W, g = groups.at(-1);
      if (g && x - g.x < MARK_PX) g.years.push(y); else groups.push({ x, years: [y] });
    }
    marks.innerHTML = W > 0 ? groups.map((g) => {
      const of = evs.filter((e) => g.years.includes(e.year));
      const label = of.map((e) => `${fmtDate(e)}: ${titleOf(e)}`);
      // the tooltip lists every event; the spoken name of a several-event mark stays short (it opens the list)
      const yrs = g.years.length > 1 ? `${g.years[0]}–${g.years.at(-1)}` : String(g.years[0]);
      const name = of.length > 1 ? t("{years}: {n} events, opens the History list", { years: yrs, n: of.length }) : label[0];
      return `<button type="button" class="tl-mark" data-id="${esc(of[0].id)}" data-n="${of.length}" style="left:${((g.x / W) * 100).toFixed(2)}%" title="${esc(label.join("\n"))}" aria-label="${esc(name)}"></button>`;
    }).join("") : "";
    // a keyboard user on a mark keeps focus: on the same event's mark, else the slider (focus fell to <body>)
    if (had != null) [marks.querySelector(`.tl-mark[data-id="${CSS.escape(had)}"]`), rangeEl, playBtn].find((e) => e?.getClientRects().length)?.focus({ preventScroll: true });
  }
  if (typeof ResizeObserver === "function") new ResizeObserver(() => renderMarks()).observe(marks); // (the track's width sets how many marks fit)
  marks.addEventListener("click", (ev) => {
    const m = ev.target.closest(".tl-mark");
    if (!m) return;
    const all = allEvents(), k = all.findIndex((x) => x.id === m.dataset.id), e = all[k];
    if (!e) return;
    setYear(e.year);
    if (+m.dataset.n > 1) {
      showHistory(k);
      return void cardEl.querySelector(`.tl-hist-item[data-k="${k}"]`)?.parentElement.scrollIntoView({ block: "nearest" });
    }
    showEvent(e);
    if (e.x != null) app.flyTo(e.x, e.y, Math.max(app.cam.scale, 1.2));
  });

  // --- year changes ---------------------------------------------------------------------------------------------
  function setYear(y, { fromHash = false, reclamp = false, internal = false, replace = false, noReplay = false } = {}) {
    if (!reclamp) asked = y;
    y = clamp(y);
    const changed = y !== year;
    if (changed && replay.kind && !internal) replay.close(); // a replay is for the year it started in
    year = y;
    if (year != null && year < mergerYear) replay.prefetch(); // merger.json, so the replay starts on the crossing frame
    const want63 = year != null && year < mergerYear;
    const crossed = setBorders(want63, !fromHash);
    if (changed && (card?.kind === "storms" || card?.kind === "event")) card = null; // an event card is for the step that opened it
    stormsDismissed = changed ? false : stormsDismissed;
    const t0 = performance.now();
    if (changed || crossed) app.refreshLens(); // also invalidates the static cache (borders, labels)
    app.perf.timelineStep = performance.now() - t0;
    // (not in a story: its step says what the year shows, and the card would sit over the story sheet on phones)
    if (crossed && !fromHash && lensId() !== STORM_LENS && app.mode !== "story") card = { kind: "event", event: allEvents().find((e) => e.id === "merger_2025") || null };
    // 63 → 34: the merger plays (not under reduced motion / Effects off). noReplay: a caller that crosses for another
    // reason (a story step, the fast-forward); replay.merger() starts after an await, so closing it afterwards misses it
    if (crossed && !fromHash && !want63 && !noReplay) replay.merger();
    if (card?.kind === "event" && !card.event) card = null;
    updateTopbar();
    renderControl();
    renderCard();
    app.requestDraw();
    if (changed) app.emit("year", { year }); // the advisors label their (latest) figures against it
    if (!fromHash) app.hash.update(replace);
  }
  const step = (d, replace = false) => {
    const [a, b] = range();
    if (d > 0) setYear(year == null ? null : year >= b ? null : year + 1, { replace });
    else setYear(year == null ? b : Math.max(a, year - 1));
  };

  function play(on) {
    clearInterval(playing);
    playing = 0;
    if (on) {
      // One history entry for the whole play: its first year pushes, the later ones replace it.
      let pushed = year == null;
      if (pushed) setYear(range()[0]);
      playing = setInterval(() => {
        if (replay.kind === "merger") return; // the year play waits for the merger replay
        step(1, pushed);
        pushed = true;
        if (year == null) play(false);
      }, PLAY_MS);
    }
    renderControl();
  }

  $(".tl-prev").onclick = () => { play(false); step(-1); };
  $(".tl-next").onclick = () => { play(false); step(1); };
  playBtn.onclick = () => play(!playing);
  $(".tl-fplay").onclick = () => {
    play(false);
    if (!forest) return;
    setYear(null, { internal: true }); // the accumulation plays over the lens as published (its last year)
    replay.forest(forest, app.state.lens);
  };
  $(".tl-hist-btn").onclick = () => {
    // phones: History asked for during a replay ends it (the bar would sit over the card); a History card that stepped
    // aside for it comes back
    if (app.isMobile?.() && replay.kind) { const back = cardAside; replay.close(); if (back && card?.kind === "history") return; }
    if (card?.kind === "history") { card = null; renderCard(); } else showHistory(-1);
  };
  rangeEl.addEventListener("input", () => {
    const v = +rangeEl.value, [, b] = range(); // before play(false): its renderControl writes the old year back
    play(false);
    setYear(v > b ? null : v);
  });
  // Any other interaction pauses the play.
  const pause = (e) => { if (playing && !playBtn.contains(e.target)) play(false); };
  addEventListener("pointerdown", pause, true);
  addEventListener("wheel", pause, { capture: true, passive: true });
  addEventListener("keydown", (e) => {
    const tg = e.target;
    const typing = tg && (tg.tagName === "TEXTAREA" || tg.isContentEditable || (tg.tagName === "INPUT" && tg !== rangeEl) || tg.tagName === "SELECT");
    if ((e.key === "[" || e.key === "]") && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      play(false);
      step(e.key === "]" ? 1 : -1);
    } else if (playing && !(tg === playBtn && (e.key === " " || e.key === "Enter"))) play(false);
  }, true);

  function onLens() {
    if (replay.kind === "storms" || replay.kind === "forest") replay.close();
    if (lensId() === FOREST_LENS && !forest) {
      app.loadData("forest_loss").then((d) => {
        if (!d || !Array.isArray(d.years) || forest) return;
        forest = d;
        memo.key = "";
        if (lensId() === FOREST_LENS) { marksSig = ""; renderMarks(); setYear(asked, { reclamp: true }); app.refreshLens(); }
      });
    }
    marksSig = "";
    renderMarks();
    const y = clamp(asked);
    if (y !== year) setYear(y, { reclamp: true });
    else { renderControl(); renderCard(); }
  }
  app.on("lens", onLens);

  app.setLensView(view);
  app.bannerPopulation = bannerPop;
  injectStyle();
  renderMarks();
  renderControl();
  app.hash.register("year", {
    get: () => (year == null ? null : String(year)),
    set: (v) => {
      const y = v == null || !/^-?\d{1,4}$/.test(v) ? null : +v;
      setYear(y, { fromHash: true });
    },
  });
  onLens(); // a lens picked before this extension installed (#lens=forest_loss) still gets its year range and data
  app.timeline = { get year() { return year; }, setYear, play, data: T, replay, range };
}

function injectStyle() {
  const css = `
#turn.tl { display: flex !important; align-items: center; gap: 4px; font-family: var(--serif); }
/* flex: none: the label keeps its own width ("Hiện tại", "Now"); a bare min-width let a narrow bar squeeze it under the › button */
#turn.tl .tl-yr { display: flex; flex: none; flex-direction: column; align-items: center; min-width: 58px; line-height: 1; padding: 0 2px; }
#turn.tl .tl-cap { font: 600 9.5px var(--sans); letter-spacing: .16em; text-transform: uppercase; color: var(--ink-dim); margin-bottom: 2px; }
#turn.tl .tl-label { text-align: center; color: var(--gold-bright); font-size: 21px; font-variant-numeric: tabular-nums; white-space: nowrap; text-shadow: 0 1px 2px rgba(0,0,0,.6); }
#turn.tl .tl-btn { background: none; border: 1px solid var(--line); border-radius: 4px; color: var(--gold-bright); cursor: pointer;
  min-width: 28px; height: 28px; padding: 0 6px; line-height: 24px; font-size: 14px; }
#turn.tl .tl-btn:hover:not(:disabled) { background: rgba(201,164,92,.15); }
#turn.tl .tl-btn:disabled { opacity: .35; cursor: default; }
#turn.tl .tl-track { position: relative; display: inline-block; width: 120px; height: 24px; margin-top: 14px; }
#turn.tl .tl-range { width: 100%; margin: 0; height: 24px; accent-color: #c9a45c; cursor: pointer; }
/* The marks sit in a strip above the slider (never over it); each is a 24 × 24 px target around a 7 px dot, at least
   24 px from the next (renderMarks joins closer years into one mark). */
#turn.tl .tl-marks { position: absolute; left: 7px; right: 7px; top: -14px; height: 14px; pointer-events: none; }
#turn.tl .tl-mark { position: absolute; top: -10px; width: 24px; height: 24px; margin-left: -12px; padding: 0; border: 0;
  background: none; cursor: pointer; pointer-events: auto; }
#turn.tl .tl-mark::before { content: ""; position: absolute; left: 8.5px; bottom: 2px; width: 7px; height: 7px; border-radius: 50%;
  border: 1px solid #17110a; background: #ecd08e; box-sizing: border-box; }
/* A narrow map between a left dock (the data hub, an advisor) and the province panel (1024–1180 px: ~190–280 px of
   #lens-area, the container): the slider goes first, then the bar takes two lines, so ›, ▶ and 📜 stay on the map
   instead of running under the panel. */
@container (max-width: 330px) { #turn.tl .tl-track { display: none; } }
@container (max-width: 270px) { #turn.tl { flex-wrap: wrap; justify-content: center; row-gap: 4px; } }
@media (min-width: 701px) and (min-height: 501px), (min-width: 1001px) {
  body.panel-open .tl-card { --tl-r: 382px; }
  /* the History card and the docked legend (top left, top right) need 300 + 230 px and margins: in less (#lens-area
     under 546 px, the storms card's cramped() 570 px of map) the legend steps aside while the card is open */
  @container (max-width: 545px) { body.dock-open:has(.tl-card:not([hidden])) #legend { display: none; } } }
#yields .tl-chip { flex: none; align-self: center; font: 600 10px var(--sans); margin-right: -5px;
  color: var(--ink-dim); border: 1px solid var(--line); border-radius: 3px; padding: 0 3px; line-height: 14px; }
#yields .yield.tl-yearly > span:nth-child(2) { text-decoration: underline dotted var(--gold-bright); text-underline-offset: 3px; }
#yields .yield.tl-latest { opacity: .62; }
.tl-fade { position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; opacity: 1; transition: opacity .7s ease; }
.tl-fade.out { opacity: 0; }
/* --minimap-h (main.js): the card ends above the minimap in the same corner */
/* --tl-r: an open province panel; the card stays inside the map left between the docks and the panel (1024 px, the
   data hub + a province: ~190 px), instead of running over the panel's title */
.tl-card { position: fixed; top: calc(var(--topbar-h) + 10px); left: calc(12px + var(--dock-left, 0px));
  width: min(300px, calc(100vw - 24px - var(--dock-left, 0px) - var(--dock-right, 0px) - var(--tl-r, 0px)));
  max-height: min(60vh, 460px, calc(100vh - var(--topbar-h) - 34px - var(--minimap-h, 0px))); overflow: auto;
  z-index: 20; padding: 8px 10px 10px; font-size: 13px; color: var(--ink); }
.tl-card-head { display: flex; justify-content: space-between; align-items: center; font-family: var(--serif); color: var(--gold-bright);
  font-size: 14px; margin-bottom: 6px; }
.tl-ev-date { color: var(--ink-dim); font-size: 12px; }
.tl-ev-title { font-family: var(--serif); font-size: 15px; color: var(--gold-bright); margin: 2px 0 4px; }
.tl-ev-text { line-height: 1.4; }
.tl-ev-cite { display: inline-block; margin-top: 6px; color: var(--gold-bright); font-size: 12px; }
.tl-link { background: none; border: 0; padding: 0; color: var(--gold-bright); cursor: pointer; text-align: left; font: inherit; }
.tl-fly { display: block; margin-top: 6px; font-size: 12px; text-decoration: underline; }
.tl-storms, .tl-hist { list-style: none; margin: 0; padding: 0; }
.tl-storms li { display: grid; grid-template-columns: 1fr auto auto; gap: 8px; padding: 3px 0; border-bottom: 1px solid rgba(201,164,92,.18); }
.tl-storms li span { color: var(--ink-dim); font-size: 12px; }
.tl-hist li { padding: 4px 0; border-bottom: 1px solid rgba(201,164,92,.18); }
.tl-hist .tl-hist-item { color: var(--ink); }
.tl-hist-body { padding: 4px 0 2px 8px; }
/* the search box and the chips stay on top of the scrolling list: opaque (its parent .tl-card-body has no background of
   its own, so "inherit" was transparent and the rows showed through), the chips one row that scrolls sideways */
.tl-hist-ctl { position: sticky; top: -1px; z-index: 1; background: var(--panel-2); padding-bottom: 6px; box-shadow: 0 4px 6px -4px rgba(0,0,0,.6); }
.tl-hist-q { width: 100%; box-sizing: border-box; font: inherit; font-size: 13px; color: var(--ink); background: #18232f; border: 1px solid rgba(201,164,92,.45); border-radius: 4px; padding: 4px 6px; }
.tl-chips { display: flex; flex-wrap: nowrap; gap: 4px; margin-top: 6px; overflow-x: auto; scrollbar-width: thin; padding-bottom: 2px; }
.tl-chip { flex: none; white-space: nowrap; font: inherit; font-size: 11.5px; color: var(--ink); background: rgba(0,0,0,.25); border: 1px solid rgba(201,164,92,.4); border-radius: 999px; padding: 2px 8px; cursor: pointer; }
.tl-chip span { color: var(--ink-dim); }
.tl-chip[aria-pressed="true"] { background: rgba(201,164,92,.28); border-color: var(--gold-bright); }
.tl-era { margin: 8px 0 2px; font: 600 12.5px var(--serif); color: var(--gold-bright); }
.tl-era span { color: var(--ink-dim); font-weight: 400; }
.tl-hist-list .tl-hist { content-visibility: auto; contain-intrinsic-size: auto 400px; }
.tl-ev-place { margin-top: 4px; color: var(--ink-dim); font-size: 12px; }
.tl-story, .tl-storm, .tl-borders { display: block; margin-top: 6px; font-size: 12px; text-decoration: underline; }
.tl-foot { margin-top: 8px; color: var(--ink-dim); font-size: 11px; line-height: 1.35; }
/* Placement: the bottom row of the lens area (index.html #dock-row, css/style.css), centred beside the Map button. */
@media (max-width: 700px), (max-height: 500px) and (max-width: 1000px) {
  #turn.tl { gap: 3px; }
  #turn.tl .tl-track { flex: 1; width: auto; min-width: 60px; }
  #turn.tl .tl-label { font-size: 18px; }
  .tl-card { top: calc(var(--topbar-h) + 8px); left: 8px; right: 8px; width: auto; max-height: 40vh; }
  /* below the year bar, which moves up there, and above the sheet (main.js --sheet-top) */
  body:is(.panel-open, .dock-open) .tl-card { top: calc(var(--topbar-h) + 56px); max-height: min(40vh, calc(var(--sheet-top, 100vh) - var(--topbar-h) - 64px)); }
  body:has(.tl-card:not([hidden])) .attrib-mini { display: none; } /* (the card covers the map; the credit would sit on it) */
}`;
  const el = document.createElement("style");
  el.id = "tl-style";
  el.textContent = css;
  document.head.appendChild(el);
}
