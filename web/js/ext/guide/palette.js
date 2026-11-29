// The index behind the one search box's non-place groups (app/search.js setGroups): every theme, layer, preset and
// history event, the whole-country view and a year, with the search box's
// tone-insensitive matching (app/search.js norm). Places are the search box's own first group. (Until round 16 this was
// a separate Ctrl K dialog; Anh asked for one search: Ctrl K / ⌘K and "/" now both focus the top-bar box.)
import { t, lang } from "../../i18n.js";
import { norm } from "../../app/search.js";
import { PRESETS } from "../../app/api.js";

// the groups after "Places", in this order, and the item categories each holds (ties within a group rank by category)
const GROUPS = [
  ["themes", "Themes", ["Theme"]],
  ["layers", "Map layers", ["Layer"]],
  ["history", "History", ["History event"]],
  ["tools", "Tools & actions", ["Action", "Preset"]],
  ["year", "Year", ["Year"]],
];
const CATS = GROUPS.flatMap((g) => g[2]);

/** Score of an item for a normalised query (lower is better), -1 = no match. Exported for the unit test. Descriptions
 * and keywords count only from 4 letters on ("tải" found two themes by a word inside their descriptions). */
export function score(item, q) {
  if (!q) return 0;
  const n = item.n ??= norm(item.label);
  if (n.startsWith(q)) return 0;
  if ((" " + n).includes(" " + q)) return 1;
  const hay = q.replace(/ /g, "").length >= 4 ? item.h ??= norm(`${item.label} ${item.kw || ""} ${t(item.cat)} ${item.cat}`) : item.c ??= norm(`${item.label} ${t(item.cat)} ${item.cat}`);
  const words = q.split(" ");
  if (words.every((w) => (" " + hay).includes(" " + w))) return 2;
  if (hay.includes(q)) return 3;
  return -1;
}

export function installSearchGroups(app) {
  // --- the items ---------------------------------------------------------------------------------------------------
  function build() {
    const out = [];
    const add = (cat, key, label, run, { kw = "", sub = "", icon = "" } = {}) => {
      if (!label) return;
      out.push({ cat, key: `${cat}:${key}`, label, run, kw, sub, icon });
    };
    // No rows that open a feature (Role-play, Journeys and their stories, Data and its tabs, Help, Share, Language, the
    // Map panel, the season calendar, History, advisors…): each has one visible opener and search does not repeat it
    // (Anh, 2026-11-30). Search finds places and data: themes, layers, presets, history events, a year.
    add("Action", "home", t("Whole country view"), () => app.home?.(), { kw: "home zoom out toan quoc", icon: "⌂" });
    // themes (the lens picker's), the terrain base map first
    add("Theme", "terrain", t("Terrain"), () => app.setLens(null), { icon: "⛰" });
    for (const l of app.data.lenses?.lenses || []) add("Theme", l.id, t(l.name), () => app.setLens(l.id), { kw: l.description ? t(l.description) : "", icon: l.emoji || "" });
    // layers: one item per switch, saying what picking it does
    for (const x of app.ui.mapToggles?.() || []) {
      if (x.id === "seasoncal") continue; // (a button that opens the Season calendar, not a layer)
      add("Layer", x.id, x.label, () => app.ui.setMapToggle(x.id, !x.on), { sub: x.on ? t("on · pick to turn off") : t("off · pick to turn on"), kw: "layer lop" });
    }
    for (const p of PRESETS) add("Preset", p.id, t(p.label), () => applyPreset(p.id), { sub: t("a set of map layers"), kw: "preset bo lop" });
    // history events: the place and the year (History, the year bar's list, is opened from the bar)
    for (const e of app.data.history?.events || []) {
      const title = lang === "vi" ? e.title_vi || e.title : e.title;
      add("History event", e.id, title, () => jumpEvent(e, title), { sub: e.year < 0 ? `${1 - e.year} ${lang === "vi" ? "TCN" : "BCE"}` : String(e.year), kw: `${e.place || ""} ${e.year}` });
    }
    return out;
  }
  // a preset: the panel's own button when app.ui.applyPreset is not there (same handler, so the panel shows it pressed)
  function applyPreset(id) {
    if (app.ui.applyPreset) return void app.ui.applyPreset(id);
    app.lensDock?.openPicker?.();
    document.querySelector(`#lens-picker [data-preset="${CSS.escape(id)}"]`)?.click();
  }
  function jumpEvent(e, title) {
    if (Number.isFinite(e.x)) {
      app.flyTo(e.x, e.y, Math.max(app.cam?.scale || 0, 1.2));
      app.highlight?.({ x: e.x, y: e.y, label: title });
    }
  }

  /** raw → [{key, label, items}] for app/search.js. */
  function groups(raw) {
    const q = norm(raw);
    if (!q) return [];
    const hits = [];
    for (const x of build()) { const s = score(x, q); if (s >= 0) hits.push([s, x]); }
    const y = raw.trim();
    // only a year the bar can show for this lens: "1968" was offered and quietly landed on 2010 (its events, the 1968
    // borders, still list below)
    const yr = app.timeline?.range?.();
    if (/^\d{4}$/.test(y) && yr && +y >= yr[0] && +y <= yr[1]) hits.push([0, { cat: "Year", label: t("Show the year {y}", { y }), icon: "📅", run: () => app.timeline.setYear(+y) }]);
    hits.sort((a, b) => a[0] - b[0] || CATS.indexOf(a[1].cat) - CATS.indexOf(b[1].cat));
    // exact: some row is named exactly what was typed ("lúa" → the Rice theme): app/search.js puts that group first
    const out = GROUPS.map(([key, label, cats]) => {
      const hs = hits.filter((h) => cats.includes(h[1].cat));
      return { key, label: t(label), items: hs.map((h) => h[1]), exact: key === "year" || hs.some((h) => h[1].n === q) };
    }).filter((g) => g.items.length);
    // a bare year ("2015") is a request for that year: its row comes first (Enter picks it), the events of that year after
    return out.sort((a, b) => (b.key === "year") - (a.key === "year"));
  }
  app.search?.setGroups?.(groups);
  return { groups };
}
