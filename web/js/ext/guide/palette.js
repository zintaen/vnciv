// The index behind the one search box's non-place groups (app/search.js setGroups): every theme, layer, preset, story
// chapter, history event, boundary frame, explore tool, advisor and top-bar action, with the search box's
// tone-insensitive matching (app/search.js norm). Places are the search box's own first group. (Until round 16 this was
// a separate Ctrl K dialog; Anh asked for one search: Ctrl K / ⌘K and "/" now both focus the top-bar box.)
import { t, lang } from "../../i18n.js";
import { norm } from "../../app/search.js";
import { PRESETS } from "../../app/api.js";

// the groups after "Places", in this order, and the item categories each holds (ties within a group rank by category)
const GROUPS = [
  ["themes", "Themes", ["Theme"]],
  ["layers", "Map layers", ["Layer"]],
  ["stories", "Stories", ["Story"]],
  ["history", "History", ["History event", "Boundaries"]],
  ["tools", "Tools & actions", ["Action", "Preset", "Tool", "Advisor"]],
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
  let frames = null, loading = false;
  // --- the items ---------------------------------------------------------------------------------------------------
  const click = (el) => { if (el) { el.click(); return true; } return false; };
  function build() {
    const out = [];
    const add = (cat, key, label, run, { kw = "", sub = "", icon = "", btn = "" } = {}) => {
      if (!label) return;
      out.push({ cat, key: `${cat}:${key}`, label, run, kw, sub, icon });
      if (btn) covered.add(btn);
    };
    const covered = new Set(); // top-bar / More-menu button ids an explicit entry below stands for (no second row for them)
    // explicit tools first (each names the button it stands for), then the top bar and its "More" menu for the rest
    // the top bar's three slots (phase J), then what the extensions behind them offer
    add("Action", "game", t("Role-play"), () => click(document.getElementById("btn-game")), { kw: "nhap vai game tro choi choi 3d", icon: "🎮", btn: "btn-game" });
    add("Action", "journeys", t("Journeys"), () => click(document.getElementById("btn-journeys")), { kw: "hanh trinh phim cinematic", icon: "🎬", btn: "btn-journeys" });
    add("Action", "data", t("Data"), () => click(document.getElementById("btn-data")), { kw: "so lieu du lieu thong ke statistics", icon: "📊", btn: "btn-data" });
    if (app.tour?.start) add("Action", "tour", t("Fly over Vietnam"), () => app.tour.start(), { kw: t("a 2-minute camera tour, Lũng Cú to Cà Mau"), icon: "▶" });
    if (app.explore) add("Tool", "seasoncal", t("Season calendar"), () => app.explore.seasons.open(), { kw: "lich mua month thang lua rice", icon: "🗓" });
    if (app.borders) add("Tool", "borders", t("Historical boundaries (1965–2026)"), () => app.borders.show(null), { kw: "ranh gioi tinh merger sap nhap", icon: "⌗" });
    if (app.timeline) {
      add("Tool", "history", t("History list"), () => openHistory(""), { kw: "su kien events lich su", icon: "📜" });
      add("Tool", "play", t("Play the years"), () => click(document.querySelector("#turn .tl-play")), { kw: "nam year timeline", icon: "▶" });
    }
    add("Action", "help", t("Help: getting started, keys and mouse"), () => click(document.getElementById("btn-help")), { icon: "?", btn: "btn-help" });
    add("Action", "sources", `${t("Data")}: ${t("Sources")}`, () => app.pedia?.open(), { kw: `${t("Almanac: what every number means")} almanac nien giam nguon sources`, icon: "📖" });
    const seen = new Set(out.map((x) => x.label)); // (the phone menu repeats some top-bar buttons under other ids)
    for (const b of document.querySelectorAll("#tb-menu-list [role^='menuitem']")) {
      if (b.hidden || !b.id || covered.has(b.id)) continue;
      const label = (b.querySelector(".lbl")?.textContent || b.getAttribute("aria-label") || b.textContent || "").trim();
      if (!label || seen.has(label)) continue;
      seen.add(label);
      add("Action", b.id, label, () => document.getElementById(b.id)?.click(), { kw: b.title || "", icon: b.querySelector(".emoji")?.textContent || "" });
    }
    add("Action", "lang", lang === "vi" ? "English version" : "Tiếng Việt", () => click(document.getElementById("btn-lang")), { kw: "language ngon ngu tieng anh tieng viet english vietnamese", icon: "🌐", btn: "btn-lang" });
    add("Action", "home", t("Whole country view"), () => app.home?.(), { kw: "home zoom out toan quoc", icon: "⌂" });
    add("Action", "map", t("Open the Map panel"), () => app.lensDock?.openPicker?.(), { kw: "layers lop theme chu de", icon: "🗺" });
    // themes (the lens picker's), the terrain base map first
    add("Theme", "terrain", t("Terrain"), () => app.setLens(null), { icon: "⛰" });
    for (const l of app.data.lenses?.lenses || []) add("Theme", l.id, t(l.name), () => app.setLens(l.id), { kw: l.description ? t(l.description) : "", icon: l.emoji || "" });
    // layers: one item per switch, saying what picking it does
    for (const x of app.ui.mapToggles?.() || []) {
      if (x.id === "seasoncal") continue; // (a button that opens the Season calendar: its Tool row above)
      add("Layer", x.id, x.label, () => app.ui.setMapToggle(x.id, !x.on), { sub: x.on ? t("on · pick to turn off") : t("off · pick to turn on"), kw: "layer lop" });
    }
    for (const p of PRESETS) add("Preset", p.id, t(p.label), () => applyPreset(p.id), { sub: t("a set of map layers"), kw: "preset bo lop" });
    // stories (a fly-along is the last step of its story, ext/story, and also has its own row below)
    for (const c of app.story?.chapters || []) add("Story", c.id, c.title, () => app.story.open({ kind: "chapter", ch: c.id, i: 0 }), { kw: c.blurb, icon: "🎞" });
    // the data hub's tabs (ext/analysis "📊 Số liệu"): national figures, the compare tools, rankings / table, charts, downloads
    if (app.analysis) {
      add("Tool", "an-nation", `${t("Data")}: ${t("National")}`, () => app.analysis.open("nation"), { kw: "toan quoc national report bao cao dan so gdp", icon: "📊" });
      add("Tool", "an-download", `${t("Data")}: ${t("Download")}`, () => app.analysis.open("download"), { kw: "tai ve download csv json", icon: "⤓" });
      add("Story", "pair", t("Compare: two provinces"), () => app.analysis.open("pair"), { kw: t("Key figures of two provinces side by side"), icon: "⇆" });
      add("Story", "split", t("Compare: split screen"), () => app.analysis.open("split"), { kw: t("Two lenses or two years side by side, with a divider"), icon: "⇆" });
      add("Tool", "an-rank", t("Rankings / table"), () => app.analysis.open("rank"), { kw: "xep hang bang rank table csv json", icon: "📊" });
      add("Tool", "an-chart", t("Province charts"), () => app.analysis.open("chart"), { kw: "bieu do chart 2010", icon: "📈" });
      add("Tool", "an-scatter", t("Two themes"), () => app.analysis.open("scatter"), { kw: "scatter tuong quan correlation", icon: "📊" });
    }
    for (const j of app.explore?.journeys || []) add("Story", `fly-${j.id}`, `${t("Fly along the route")}: ${j.title}`, () => app.explore.fly(j.id), { kw: j.sub, icon: j.icon });
    for (const a of app.advisors?.list || []) add("Advisor", a.id, `${a.name} · ${a.role}`, () => app.advisors.open(a.id), { kw: a.blurb, icon: "👤" });
    // history events and boundary frames
    for (const e of app.data.history?.events || []) {
      const title = lang === "vi" ? e.title_vi || e.title : e.title;
      add("History event", e.id, title, () => jumpEvent(e, title), { sub: e.year < 0 ? `${1 - e.year} ${lang === "vi" ? "TCN" : "BCE"}` : String(e.year), kw: `${e.place || ""} ${e.year}` });
    }
    for (const f of frames || []) add("Boundaries", f.id, `${t("Boundaries")} ${f.id}`, () => app.borders.show(f.id), { sub: t("{n} province-level units", { n: f.count }), kw: "ranh gioi borders" });
    return out;
  }
  // a preset: the panel's own button when app.ui.applyPreset is not there (same handler, so the panel shows it pressed)
  function applyPreset(id) {
    if (app.ui.applyPreset) return void app.ui.applyPreset(id);
    app.lensDock?.openPicker?.();
    document.querySelector(`#lens-picker [data-preset="${CSS.escape(id)}"]`)?.click();
  }
  // the timeline's History list, filtered to a title (its own search box), the first match expanded
  function openHistory(q) {
    const btn = document.querySelector("#turn .tl-hist-btn");
    if (!btn) return;
    if (!document.querySelector(".tl-hist-q")) btn.click();
    const box = document.querySelector(".tl-hist-q");
    if (!box) return;
    box.value = q;
    box.dispatchEvent(new Event("input", { bubbles: true }));
    if (q) document.querySelector(".tl-hist-item")?.click();
    else box.focus();
  }
  function jumpEvent(e, title) {
    openHistory(title);
    if (Number.isFinite(e.x)) {
      app.flyTo(e.x, e.y, Math.max(app.cam?.scale || 0, 1.2));
      app.highlight?.({ x: e.x, y: e.y, label: title });
    }
  }

  /** raw → [{key, label, items}] for app/search.js. */
  function groups(raw) {
    const q = norm(raw);
    if (!q) return [];
    // boundary frames: borders_history.json loads the first time something is searched (cached by ext/borders)
    if (!frames && !loading && app.borders?.frames) { loading = true; app.borders.frames().then((f) => { frames = f; }, () => {}); }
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
