// Ctrl K / ⌘K command palette: one box that finds every theme, layer, preset, story chapter, history event, boundary
// frame, explore tool, advisor, place and top-bar action, with the search box's tone-insensitive matching (app/search.js
// norm). WAI-ARIA combobox + listbox in a modal dialog; keyboard: ↑ ↓ Home End PageUp PageDown move, Enter runs, Esc closes
// (focus goes back where it was). The last 5 picks are kept (localStorage, any error ignored) and shown for an empty box.
// "/" keeps focusing the search box (main.js); Ctrl K inside the search box carries its text into the palette.
import { t, lang } from "../../i18n.js";
import { esc } from "../../format.js";
import { norm } from "../../app/search.js";
import { PRESETS } from "../../app/api.js";

const RECENT = "vnciv-palette-recent";
const MAX = 40;
// categories, in the order they rank when the scores tie (labels translated at render time)
const CATS = ["Recent", "Action", "Theme", "Layer", "Preset", "Story", "Tool", "Advisor", "Location", "Year", "History event", "Boundaries"];

const store = {
  get() { try { return JSON.parse(localStorage.getItem(RECENT) || "[]").filter((x) => typeof x === "string").slice(0, 5); } catch { return []; } },
  put(list) { try { localStorage.setItem(RECENT, JSON.stringify(list.slice(0, 5))); } catch { /* storage blocked */ } },
};

/** Score of an item for a normalised query (lower is better), -1 = no match. Exported for the unit test. */
export function score(item, q) {
  if (!q) return 0;
  const n = item.n ??= norm(item.label), hay = item.h ??= norm(`${item.label} ${item.kw || ""} ${t(item.cat)} ${item.cat}`);
  if (n.startsWith(q)) return 0;
  if ((" " + n).includes(" " + q)) return 1;
  const words = q.split(" ");
  if (words.every((w) => (" " + hay).includes(" " + w))) return 2;
  if (hay.includes(q)) return 3;
  return -1;
}

export function installPalette(app, { onRun } = {}) {
  const bg = document.createElement("div");
  bg.className = "cp-bg";
  bg.hidden = true;
  bg.innerHTML = `<div class="panel cp" role="dialog" aria-modal="true" aria-labelledby="cp-h">
    <h2 id="cp-h" class="cp-h">${esc(t("Find anything"))} <kbd>${esc(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘K" : "Ctrl K")}</kbd></h2>
    <input id="cp-q" class="cp-q" type="text" role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="cp-list"
      autocomplete="off" spellcheck="false" placeholder="${esc(t("A theme, layer, story, event, tool or place…"))}" aria-label="${esc(t("Find a theme, layer, story, event, tool or place"))}">
    <ul id="cp-list" class="cp-list" role="listbox" aria-label="${esc(t("Results"))}"></ul>
    <p class="cp-foot" aria-hidden="true">${esc(t("↑ ↓ choose · Enter open · Esc close"))}</p>
    <p class="cp-sr" role="status" aria-live="polite"></p></div>`;
  document.body.appendChild(bg);
  const input = bg.querySelector(".cp-q"), list = bg.querySelector(".cp-list"), status = bg.querySelector(".cp-sr");
  let items = [], shown = [], sel = 0, opener = null, frames = null;

  // --- the items ---------------------------------------------------------------------------------------------------
  const click = (el) => { if (el) { el.click(); return true; } return false; };
  function build() {
    const out = [];
    const add = (cat, key, label, run, { kw = "", sub = "", icon = "" } = {}) => label && out.push({ cat, key: `${cat}:${key}`, label, run, kw, sub, icon });
    // actions: what the top bar and its "More" menu hold (Share, Embed, video, 3D, …), then Help, Almanac, language
    const seen = new Set();
    const btns = [...document.querySelectorAll("#tb-menu-list [role^='menuitem'], #topbar .tb-more .btn-ext")];
    for (const b of btns) {
      if (b.hidden || b.id === "btn-palette" || !b.id) continue;
      const label = (b.querySelector(".lbl")?.textContent || b.getAttribute("aria-label") || b.textContent || "").trim();
      if (!label || seen.has(label)) continue;
      seen.add(label);
      add("Action", b.id, label, () => document.getElementById(b.id)?.click(), { kw: b.title || "", icon: b.querySelector(".emoji")?.textContent || "" });
    }
    add("Action", "help", t("Help: keys and mouse"), () => click(document.getElementById("btn-help")), { icon: "?" });
    add("Action", "pedia", t("Almanac: what every number means"), () => click(document.getElementById("btn-pedia")), { icon: "📖" });
    add("Action", "lang", lang === "vi" ? "English version" : "Tiếng Việt", () => click(document.getElementById("btn-lang")), { kw: "language ngon ngu tieng anh tieng viet english vietnamese", icon: "🌐" });
    add("Action", "home", t("Whole country view"), () => app.home?.(), { kw: "home zoom out toan quoc", icon: "⌂" });
    add("Action", "map", t("Open the Map panel"), () => app.lensDock?.openPicker?.(), { kw: "layers lop theme chu de", icon: "🗺" });
    // themes (the lens picker's), the terrain base map first
    add("Theme", "terrain", t("Terrain"), () => app.setLens(null), { icon: "⛰" });
    for (const l of app.data.lenses?.lenses || []) add("Theme", l.id, t(l.name), () => app.setLens(l.id), { kw: l.description ? t(l.description) : "", icon: l.emoji || "" });
    // layers: one item per switch, saying what picking it does
    for (const x of app.ui.mapToggles?.() || []) {
      add("Layer", x.id, x.label, () => app.ui.setMapToggle(x.id, !x.on), { sub: x.on ? t("on · pick to turn off") : t("off · pick to turn on"), kw: "layer lop" });
    }
    for (const p of PRESETS) add("Preset", p.id, t(p.label), () => applyPreset(p.id), { sub: t("a set of map layers"), kw: "preset bo lop" });
    // stories, the two compare tools, fly-alongs
    for (const c of app.story?.chapters || []) add("Story", c.id, c.title, () => app.story.open({ kind: "chapter", ch: c.id, i: 0 }), { kw: c.blurb, icon: "🎞" });
    if (app.story) {
      add("Story", "split", t("Compare: split screen"), () => storyPick('[data-go="split"]'), { kw: t("Two lenses or two years side by side, with a divider"), icon: "⇆" });
      add("Story", "pair", t("Compare: two provinces"), () => storyPick('[data-go="pair"]'), { kw: t("Key figures of two provinces side by side"), icon: "⇆" });
    }
    for (const j of app.explore?.journeys || []) add("Tool", `fly-${j.id}`, `${t("Fly along")}: ${j.title}`, () => app.explore.fly(j.id), { kw: j.sub, icon: j.icon });
    if (app.explore) {
      add("Tool", "measure", t("Measure a distance"), () => app.explore.measure(), { kw: "ruler do khoang cach km", icon: "📏" });
      add("Tool", "radius", t("What is inside a circle (radius)"), () => app.explore.radius(), { kw: "vong ban kinh circle", icon: "◎" });
      add("Tool", "seasoncal", t("Season calendar"), () => app.ui.setMapToggle("seasoncal", true), { kw: "lich mua month thang", icon: "🗓" });
    }
    if (app.borders) add("Tool", "borders", t("Historical boundaries (1976–2026)"), () => app.borders.show(null), { kw: "ranh gioi tinh merger sap nhap", icon: "📜" });
    if (app.timeline) {
      add("Tool", "history", t("History list"), () => openHistory(""), { kw: "su kien events lich su", icon: "📜" });
      add("Tool", "play", t("Play the years"), () => click(document.querySelector("#turn .tl-play")), { kw: "nam year timeline", icon: "▶" });
    }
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
  function storyPick(sel) {
    app.story.openPicker();
    document.querySelector(`.story-ch${sel}`)?.click();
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
  // places: the search box's own results, picked through its list (main marks the place, explore opens its card)
  function placeItems(raw) {
    const res = app.search?.query?.(raw) || [];
    return res.slice(0, 6).map((e, i) => ({ cat: "Location", key: `Place:${e.name}`, label: e.label || e.name, sub: e.sub || "", icon: "📍", s: 0.5 + i / 100,
      run: () => pickPlace(raw, i) }));
  }
  function pickPlace(raw, i) {
    const si = document.getElementById("search-input");
    if (!si) return;
    si.value = raw;
    si.dispatchEvent(new Event("input"));
    document.querySelector(`#search-results .sr-item[data-i="${i}"]`)?.click();
  }

  // --- render ------------------------------------------------------------------------------------------------------
  function query(raw) {
    const q = norm(raw);
    if (!q) {
      const byKey = new Map(items.map((x) => [x.key, x]));
      const recent = store.get().map((k) => byKey.get(k) || (k.startsWith("Place:") ? placeItems(k.slice(6))[0] : null)).filter(Boolean)
        .map((x) => ({ ...x, recent: true }));
      const keys = new Set(recent.map((x) => x.key));
      return [...recent, ...items.filter((x) => (x.cat === "Action" || x.cat === "Tool" || x.cat === "Preset") && !keys.has(x.key))];
    }
    const year = /^\d{4}$/.test(raw.trim()) && app.timeline ? [{ cat: "Year", key: `Year:${raw.trim()}`, label: t("Show the year {y}", { y: raw.trim() }), icon: "📅", s: 0.2,
      run: () => app.timeline.setYear(+raw.trim()) }] : [];
    const hits = [];
    for (const x of items) { const s = score(x, q); if (s >= 0) hits.push([s, x]); }
    for (const p of placeItems(raw)) hits.push([p.s, p]);
    for (const y of year) hits.push([y.s, y]);
    hits.sort((a, b) => a[0] - b[0] || CATS.indexOf(a[1].cat) - CATS.indexOf(b[1].cat));
    return hits.slice(0, MAX).map((h) => h[1]);
  }
  function render() {
    shown = query(input.value);
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    list.innerHTML = shown.length ? shown.map((x, i) => `<li role="option" id="cp-o${i}" class="cp-o${i === sel ? " sel" : ""}" aria-selected="${i === sel}" data-i="${i}">
        <span class="cp-ic" aria-hidden="true">${esc(x.icon || "•")}</span><span class="cp-l"><b>${esc(x.label)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ""}</span>
        <span class="cp-cat">${esc(t(x.recent ? "Recent" : x.cat))}</span></li>`).join("")
      : `<li class="cp-none" role="presentation">${esc(t("Nothing matches “{q}”", { q: input.value.trim() }))}</li>`;
    move(0);
    status.textContent = input.value.trim() ? t("{n} results", { n: shown.length }) : "";
  }
  function move(d) {
    if (!shown.length) { input.removeAttribute("aria-activedescendant"); return; }
    sel = Math.max(0, Math.min(shown.length - 1, sel + d));
    list.querySelectorAll(".cp-o").forEach((o, i) => { o.classList.toggle("sel", i === sel); o.setAttribute("aria-selected", String(i === sel)); });
    input.setAttribute("aria-activedescendant", `cp-o${sel}`);
    list.querySelector(".cp-o.sel")?.scrollIntoView({ block: "nearest" });
  }
  function run(i) {
    const x = shown[i];
    if (!x) return;
    store.put([x.key, ...store.get().filter((k) => k !== x.key)]);
    close(false);
    try { x.run(); } catch (err) { console.error("palette: action failed", err); }
    onRun?.(x);
  }

  // --- open / close ------------------------------------------------------------------------------------------------
  function open(text = "") {
    if (!bg.hidden) return;
    opener = document.activeElement;
    items = build();
    bg.hidden = false;
    input.value = text;
    sel = 0;
    render();
    input.focus();
    // boundary frames: borders_history.json loads the first time the palette opens (cached by ext/borders)
    if (!frames && app.borders?.frames) app.borders.frames().then((f) => { frames = f; if (!bg.hidden) { items = build(); render(); } }, () => {});
  }
  function close(back = true) {
    if (bg.hidden) return;
    bg.hidden = true;
    if (back && opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
    else if (back) document.getElementById("map")?.focus({ preventScroll: true });
  }
  input.addEventListener("input", () => { sel = 0; render(); });
  bg.addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (step) { e.preventDefault(); move(step); }
    else if ((e.key === "Home" || e.key === "End") && e.ctrlKey) { e.preventDefault(); move(e.key === "Home" ? -1e9 : 1e9); }
    else if (e.key === "Enter") { e.preventDefault(); run(sel); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "Tab") { e.preventDefault(); input.focus(); } // the input is the only stop in the dialog
  });
  list.addEventListener("pointerdown", (e) => e.preventDefault()); // keep focus in the input
  list.addEventListener("click", (e) => { const o = e.target.closest(".cp-o"); if (o) run(+o.dataset.i); });
  bg.addEventListener("click", (e) => { if (e.target === bg) close(); });

  // Ctrl K / ⌘K anywhere (before main.js, whose Ctrl K focused the search box): the search box's text comes along.
  addEventListener("keydown", (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "k") return;
    if (document.querySelector(".welcome, .modal:not([hidden]) [aria-modal='true']") && bg.hidden) return; // another dialog is up
    e.preventDefault();
    if (!bg.hidden) return close();
    const si = document.getElementById("search-input");
    const carry = document.activeElement === si ? si.value : "";
    if (carry) { si.value = ""; si.dispatchEvent(new Event("input")); }
    app.search?.close?.();
    open(carry);
  }, true);

  return { open, close, get isOpen() { return !bg.hidden; }, query: (s) => { items = build(); return query(s); } };
}

export const PALETTE_CSS = `
.cp-bg { position: fixed; inset: 0; z-index: 46; background: rgba(4,8,14,.5); display: flex; justify-content: center; align-items: flex-start; padding: calc(var(--topbar-h, 40px) + 24px) 12px 12px; }
.cp-bg[hidden] { display: none; }
.cp { width: min(560px, 100%); max-height: min(560px, calc(100dvh - 90px)); display: flex; flex-direction: column; padding: 10px; box-sizing: border-box; }
.cp-h { margin: 0 0 6px; font: normal 12px var(--serif); letter-spacing: .14em; text-transform: uppercase; color: var(--gold-bright); display: flex; justify-content: space-between; }
.cp-h kbd { font: 11px var(--sans); letter-spacing: 0; color: var(--ink-dim); border: 1px solid var(--line); border-radius: 3px; padding: 0 4px; }
.cp-q { font: inherit; font-size: 16px; color: var(--ink); background: #18232f; border: 1px solid var(--gold); border-radius: 4px; padding: 8px 10px; width: 100%; box-sizing: border-box; }
.cp-q:focus { outline: 2px solid var(--gold-bright); outline-offset: 1px; }
.cp-list { list-style: none; margin: 8px 0 0; padding: 0; overflow-y: auto; min-height: 0; }
.cp-o { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 4px; cursor: pointer; color: var(--ink); }
.cp-o.sel { background: rgba(201,164,92,.22); box-shadow: inset 3px 0 0 var(--gold-bright); }
.cp-ic { width: 20px; text-align: center; flex: none; }
.cp-l { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.cp-l b { font-weight: 600; font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cp-l small { color: var(--ink-dim); font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cp-cat { flex: none; font-size: 11px; color: var(--ink-dim); border: 1px solid rgba(201,164,92,.4); border-radius: 10px; padding: 0 7px; }
.cp-none { color: var(--ink-dim); padding: 8px; font-style: italic; }
.cp-foot { margin: 6px 0 0; font-size: 11px; color: var(--ink-dim); }
.cp-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); margin: 0; }
@media (max-width: 700px), (max-height: 500px) and (max-width: 1000px) { .cp-bg { padding-top: calc(var(--topbar-h, 40px) + 8px); } .cp-foot { display: none; } }`;
