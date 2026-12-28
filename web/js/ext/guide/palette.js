// The index behind the one search box's non-place groups (app/search.js setGroups): every theme, layer and preset and
// the whole-country view, with the search box's
// tone-insensitive matching (app/search.js norm). Places are the search box's own first group. (Until round 16 this was
// a separate Ctrl K dialog; the owner asked for one search: Ctrl K / ⌘K and "/" now both focus the top-bar box.)
import { t } from "../../i18n.js";
import { norm } from "../../app/search.js";
import { PRESETS } from "../../app/api.js";

// the groups after "Places", in this order, and the item categories each holds (ties within a group rank by category)
const GROUPS = [
  ["themes", "Themes", ["Theme"]],
  ["layers", "Map layers", ["Layer"]],
  ["tools", "Tools & actions", ["Action", "Preset"]],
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
    // Map panel, the season calendar, advisors…): each has one visible opener and search does not repeat it
    // (owner, 2026-11-30). Search finds places and data: themes, layers, presets.
    add("Action", "home", t("Whole country view"), () => app.home?.(), { kw: "home zoom out toan quoc", icon: "⌂" });
    // themes (the lens picker's), the terrain base map first
    add("Theme", "terrain", t("Terrain"), () => app.setLens(null), { icon: "⛰" });
    for (const l of app.data.lenses?.lenses || []) add("Theme", l.id, t(l.name), () => app.setLens(l.id), { kw: l.description ? t(l.description) : "", icon: l.emoji || "" });
    // data overlays offered as themes (app/mapitems.js THEMES_ON_MAP: commune density, the detailed grid …)
    for (const o of app.lensDock?.overlays?.() || []) add("Theme", o.id, t(o.name), () => app.lensDock.pickOverlay(o.id), { kw: t(o.res), icon: o.emoji });
    // layers: one row per item of "Show on the map" (not its member switches), saying what picking it does
    for (const x of (app.ui.mapItems?.() || []).filter((x) => x.tier !== "analysis" && x.tier !== "live")) { // (live feeds: the Lúc này chip only)
      add("Layer", x.id, x.label, () => app.ui.setMapItem(x.id, !x.on), { sub: x.on ? t("on · pick to turn off") : t("off · pick to turn on"), kw: "layer lop" });
    }
    for (const p of PRESETS) add("Preset", p.id, t(p.label), () => applyPreset(p.id), { sub: t("a set of map layers"), kw: "preset bo lop" });
    return out;
  }
  // a preset: the panel's own button when app.ui.applyPreset is not there (same handler, so the panel shows it pressed)
  function applyPreset(id) {
    if (app.ui.applyPreset) return void app.ui.applyPreset(id);
    app.lensDock?.openPicker?.();
    document.querySelector(`#lens-picker [data-preset="${CSS.escape(id)}"]`)?.click();
  }

  /** raw → [{key, label, items}] for app/search.js. */
  function groups(raw) {
    const q = norm(raw);
    if (!q) return [];
    const hits = [];
    for (const x of build()) { const s = score(x, q); if (s >= 0) hits.push([s, x]); }
    hits.sort((a, b) => a[0] - b[0] || CATS.indexOf(a[1].cat) - CATS.indexOf(b[1].cat));
    // exact: some row is named exactly what was typed ("lúa" → the Rice theme): app/search.js puts that group first
    const out = GROUPS.map(([key, label, cats]) => {
      const hs = hits.filter((h) => cats.includes(h[1].cat));
      return { key, label: t(label), items: hs.map((h) => h[1]), exact: hs.some((h) => h[1].n === q) };
    }).filter((g) => g.items.length);
    return out;
  }
  app.search?.setGroups?.(groups);
  return { groups };
}
