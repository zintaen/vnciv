// Unified search (B7): more of the atlas's places in the one search box (app/search.js), loaded at its first focus:
//   entries  special national relics, wildlife sites and species, the regions' landscapes / markets / food, craft
//            villages, UNESCO intangible heritage, dishes, landscapes and floating markets (game/culture.json), market
//            days (livelihood.json), Cham towers, old houses, flag towers, waterfalls, lighthouses, valleys and ranges
//            (sacred.json), flowering sights (flora.json) and the communes' names before the 1 July 2025 merger
//            (former.json): accent-insensitive like every search row. A place already in the box (wonders, geography,
//            towns) is not listed twice (core/places same(): the same Wikidata id, or the same name within 2 km).
//   intents  "ăn gì ở Huế", "làng nghề ở Bắc Ninh", "lễ hội tháng này" / "lễ hội tháng 3" / "lễ hội ở Hà Nội" (and
//            English) answer with a group of rows (find.js); "this month" is the world clock's (the year bar's time
//            machine when set). An empty box suggests three of them.
// Picking a row opens the place's existing card: a point is marked and its place card opens (ext/explore photos);
// a row without a point (a dish, an unplaced craft village) opens its province; a former commune its 2025 commune.
// No new button: 🔍 is the only opener.
import { t, lang } from "../../i18n.js";
import { lonLatToMap } from "../../core/util.js";
import { same } from "../../core/places.js";
import { now as clockNow } from "../../core/clock.js";
import { parseIntent, provinceFinder, festivalsIn, nextDate, monthOf, norm } from "./find.js";

const SACRED = [["cham_towers", "Cham tower", "🛕"], ["old_houses", "Old house", "🏠"], ["flag_towers", "Flag tower", "🚩"],
  ["waterfalls", "Waterfall", "💧"], ["lights", "Lighthouse", "🗼"], ["valleys", "Valley", "⛰"], ["ranges", "Mountain range", "🏔"]];
const REGION_CAT = { landscape: "Landscape", architecture: "Architecture", food: "Local food", market: "Market", activity: "Local activity" };

export function install(app) {
  if (!app.search?.addEntries) return;
  const grid = app.w.grid, raw = app.w.raw;
  const provName = (abbr) => raw.states.find((s) => s.abbr === abbr)?.name || abbr || "";
  const provAt = (x, y) => { const i = grid.cellAt(x, y), o = i >= 0 ? raw.owner[i] : -1; return o >= 0 ? raw.states[o]?.abbr || "" : ""; };
  const subOf = (kind, abbr, extra = "") => [t(kind), extra, provName(abbr)].filter(Boolean).join(" · ");
  const findProv = provinceFinder(raw.states.map((s, i) => ({ abbr: s.abbr, name: app.data.states?.[i]?.name || s.name, former: app.data.states?.[i]?.former })));
  const json = (f) => app.loadData(f).catch(() => null);
  const culture = () => (cultureP ??= fetch(new URL("data/game/culture.json", document.baseURI)).then((r) => (r.ok ? r.json() : null)).catch(() => { cultureP = null; return null; }));
  let cultureP = null, C = null;

  // --- opening a row: the place's existing card -------------------------------------------------------------------
  function openPoint(x, y, label, layer) {
    if (layer && app.ui.mapToggles?.().some((m) => m.id === layer && !m.on)) app.ui.setMapToggle(layer, true);
    app.flyTo(x, y, Math.max(app.cam?.scale || 0, 3));
    app.highlight?.({ x, y, label }); // (ext/explore/photos: a search pick's marker opens the place card)
  }
  const openProvince = (abbr, label) => { if (abbr) { app.selectState(abbr, { fly: true }); app.highlight?.({ state: abbr, label }); } };

  // --- entries --------------------------------------------------------------------------------------------------
  let added = false;
  async function addAll() {
    if (added) return;
    added = true;
    const [relics, wl, regions, sacred, live, flora, cul, wonders, geo] = await Promise.all([json("relics"), json("wildlife"), json("regions"),
      json("sacred"), json("livelihood"), json("flora"), culture(), app.places?.all("wonder").catch(() => []), app.places?.all("geo").catch(() => [])]);
    C = cul;
    const known = [...(wonders || []), ...(geo || [])].filter((e) => e.x != null), out = [];
    const add = (e) => {
      if (!e.name) return;
      if (e.x != null && Number.isFinite(e.x)) {
        const me = { name: e.name, x: e.x, y: e.y, wd: e.wd || null };
        if (known.some((k) => same(me, k))) return; // already a row of the box
        known.push(me);
        out.push({ kind: e.kind, name: e.name, label: e.name, emoji: e.emoji, pop: 0, sub: e.sub, at: { x: e.x, y: e.y }, pick: () => openPoint(e.x, e.y, e.name, e.layer) });
      } else if (e.abbr && !out.some((o) => norm(o.name) === norm(e.name))) out.push({ kind: e.kind, name: e.name, label: e.name, emoji: e.emoji, pop: 0, sub: e.sub, pick: () => openProvince(e.abbr, e.name) });
    };
    for (const r of (relics?.relics || []).map((row) => Object.fromEntries(relics.cols.map((k, i) => [k, row[i]]))))
      add({ kind: "relic", name: r.name, x: r.x, y: r.y, emoji: "🏯", sub: subOf("Special national relic", provAt(r.x, r.y)) });
    if (wl) {
      const site = new Map([...(wl.sites || []), ...(wl.regions || [])].map((s) => [s.id, s]));
      for (const s of [...(wl.sites || []), ...(wl.regions || [])]) add({ kind: "wildlife", name: lang === "vi" ? s.vi : s.en || s.vi, x: s.x, y: s.y, emoji: "🦜", sub: subOf("Wildlife site", provAt(s.x, s.y)), layer: "wildlife" });
      for (const sp of wl.species || []) {
        const l = (wl.links || []).find((k) => k.sp === sp.id), s = l && site.get(l.site || l.region); // (a sensitive species: its site or region only)
        if (s) add({ kind: "species", name: lang === "vi" ? sp.vi : sp.en || sp.vi, x: s.x, y: s.y, emoji: "🐾", sub: subOf("Species", "", lang === "vi" ? s.vi : s.en || s.vi), layer: "wildlife" });
      }
    }
    for (const it of regions?.items || []) add({ kind: `region-${it.cat}`, name: lang === "vi" ? it.vi : it.en || it.vi, x: it.x, y: it.y, emoji: "📍", sub: subOf(REGION_CAT[it.cat] || "Place", provAt(it.x, it.y)) });
    for (const [key, kind, emoji] of SACRED) {
      const cols = sacred?.cols?.[key];
      if (!cols) continue;
      const si = cols.indexOf("state");
      for (const row of sacred[key] || []) add({ kind: `sacred-${key}`, name: row[2], x: row[0], y: row[1], emoji, sub: subOf(kind, sacred.states?.[row[si]] || provAt(row[0], row[1])) });
    }
    for (const m of live?.markets || []) if (m.at) add({ kind: "market", name: lang === "vi" ? m.vi : m.en || m.vi, x: m.at.x, y: m.at.y, emoji: "🧺", sub: subOf("Market day", m.at.state) });
    for (const s of flora?.sights || []) { const [x, y] = s.x != null ? [s.x, s.y] : lonLatToMap(s.lon, s.lat); add({ kind: "sight", name: lang === "vi" ? s.vi : s.en || s.vi, x, y, emoji: "🌸", sub: subOf("Seasonal sight", provAt(x, y)) }); }
    if (cul) {
      const G = [["landscapes", "Landscape", "🏞"], ["markets", "Floating market", "🛶"], ["crafts", "Craft village", "🧵"], ["ich", "UNESCO intangible heritage", "🎭"], ["dishes", "Dish", "🍜"], ["architecture", "Architecture", "🏛"]];
      for (const [g, kind, emoji] of G) for (const c of cul[g] || []) {
        const abbr = c.at?.state || c.states?.[0], name = lang === "vi" ? c.vi : c.en || c.vi;
        const where = (c.states || []).length > 1 ? (c.states || []).map(provName).join(", ") : provName(abbr);
        add({ kind: `culture-${g}`, name, x: c.at?.x, y: c.at?.y, wd: c.wd, abbr, emoji, sub: [t(kind), where].filter(Boolean).join(" · ") });
      }
    }
    app.search.addEntries(out);
    app.timeseek.entries = out.length;
    former(); // (the largest file last)
  }
  // the communes' names before the 1 July 2025 merger (former.json): a name now gone finds the commune it is part of
  async function former() {
    const [F, model] = await Promise.all([json("former"), app.communes?.load?.()]);
    if (!F?.former || !model?.communes) return;
    const byId = new Map(model.communes.map((c) => [c.id, c]));
    const out = [];
    for (const [, name, , , , sole] of F.former) {
      const c = sole && byId.get(sole);
      if (!c || norm(c.full) === norm(name) || norm(c.n) === norm(name)) continue; // (a kept name is the commune itself)
      out.push({ kind: "former", name, label: name, emoji: "🕰", pop: 0, sub: `${t("Before 7/2025")} → ${c.full}, ${provName(c.p)}`,
        pick: () => (app.communes.pick ? app.communes.pick(c) : app.fitBounds(c.x0, c.y0, c.x1, c.y1)) });
    }
    app.search.addEntries(out);
    app.timeseek.former = out.length;
  }
  const input = document.getElementById("search-input");
  input?.addEventListener("focus", () => { addAll().catch((e) => console.warn("timeseek: search entries", e)); }, { once: true });

  // --- intents --------------------------------------------------------------------------------------------------
  const selAbbr = () => (app.state.selectedState != null ? raw.states[app.state.selectedState]?.abbr : null);
  function suggestions() {
    const p = provName(selAbbr()) || "";
    const fill = (label) => ({ label, fill: label, icon: "✨" });
    return [{ key: "try", label: t("Try"), items: [
      fill(lang === "vi" ? `Ăn gì ở ${p || "Huế"}` : `What to eat in ${p || "Huế"}`),
      fill(t("Festivals this month")),
      fill(lang === "vi" ? `Làng nghề ở ${p || "Hà Nội"}` : `Craft villages in ${p || "Hà Nội"}`),
    ] }];
  }
  const fmtDate = (iso) => { const [y, m, d] = iso.split("-").map(Number); return lang === "vi" ? `${d}/${m}/${y}` : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(Date.UTC(y, m - 1, d)); };
  const row = (c, emoji, sub, abbr) => ({ label: lang === "vi" ? c.vi : c.en || c.vi, icon: emoji, sub,
    run: () => (c.at?.x != null ? openPoint(c.at.x, c.at.y, c.vi) : openProvince(abbr || c.states?.[0], c.vi)) });
  function groups(raw) {
    if (!norm(raw)) return suggestions();
    const it = parseIntent(raw);
    if (!it) return [];
    if (!C) { culture().then((d) => { C = d; app.search.refresh?.(); }); return []; }
    const P = it.where ? findProv(it.where) : selAbbr() ? { abbr: selAbbr() } : null;
    if (it.where && !P) return [];
    const inP = (c) => !P || (c.states || []).includes(P.abbr) || c.at?.state === P.abbr;
    if (it.kind === "food") {
      if (!P) return [];
      const items = (C.dishes || []).filter(inP).map((c) => row(c, "🍜", [t("Dish"), c.national ? t("found across Vietnam") : ""].filter(Boolean).join(" · "), P.abbr));
      return [{ key: "intent", label: t("What to eat in {place}", { place: provName(P.abbr) }), exact: true, items }];
    }
    if (it.kind === "craft") {
      if (!P) return [];
      const items = (C.crafts || []).filter(inP).map((c) => row(c, "🧵", [t("Craft village"), c.kind || ""].filter(Boolean).join(" · "), P.abbr));
      return [{ key: "intent", label: t("Craft villages in {place}", { place: provName(P.abbr) }), exact: true, items }];
    }
    const ms = clockNow(), { y, m } = monthOf(it, ms), byPlace = it.month == null && P;
    const fests = byPlace ? (C.festivals || []).filter(inP).map((f) => ({ f, date: nextDate(f, ms) })).filter((x) => x.date).sort((a, b) => a.date.localeCompare(b.date))
      : festivalsIn(C.festivals, y, m);
    const items = fests.map(({ f, date }) => row(f, "🏮", [fmtDate(date), f.approx ? t("place approximate") : "", provName(f.at?.state || f.states?.[0])].filter(Boolean).join(" · ")));
    const label = !byPlace ? t("Festivals in {month}/{year}", { month: m, year: y }) : t("Festivals in {place}", { place: provName(P.abbr) });
    return [{ key: "intent", label, exact: true, items }];
  }
  app.search.addGroups?.(groups);
  app.timeseek = { entries: 0, former: 0, addAll, groups };
}
