// Guide (phase F, Anh 2026-11-28): help a newcomer do the 5 core tasks (find a place, switch theme, watch a story,
// compare, change the year) without being told.
//   * "3 things to try": a small checklist card after the welcome card (app/welcome.js emits "welcome:done"; it waits
//     while an intro (app.intro.active, ext/intro) or the camera tour runs). Each line has "Try it" and ticks when done; ✕ hides it
//     (Help → Getting started shows it again: app.guide.checklist()).
//     It comes back on later plain visits until closed or finished; never in embed mode, on a link with state
//     (a hash) or under navigator.webdriver.
//   * First-use tips: one line near the control the first time the Map panel, a story, the History list, Measure /
//     Radius, the boundaries mode or the commune layer opens. Once per feature (localStorage, errors = in memory),
//     one at a time, never over a modal dialog; Esc, ✕ or 12 s close it. Not in embed mode nor under webdriver.
//     Help → Getting started turns them all back on (app.guide.resetTips()).
//   * The search box's groups after "Places" (palette.js: themes, layers, stories, history, tools and actions, a year);
//     Ctrl K / ⌘K and "/" focus the box (main.js).
// API: app.guide = {tip(id), checklist(), resetTips(), hideTip}. Storage: localStorage "vnciv-guide" = {seen: [tip ids], try: {done: [], closed}}.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { EMBED } from "../../app/embed.js";
import { installSearchGroups } from "./palette.js";

const KEY = "vnciv-guide";
const auto = () => !EMBED && !navigator.webdriver;

function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY) || "{}"); return { seen: Array.isArray(s.seen) ? s.seen : [], try: { done: s.try?.done || [], closed: !!s.try?.closed, shown: !!s.try?.shown } }; }
  catch { return { seen: [], try: { done: [], closed: false, shown: false } }; }
}
const mem = load();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch { /* storage blocked: memory only */ } };

// The tips: where to point (a selector, first visible wins) and the line itself.
const TIPS = {
  map: { at: "#lens-picker .ml-presets, #lens-picker", text: "Left: colour the country by one theme. Right: turn layers on, or pick Clean / Lively / Everything." },
  story: { at: ".story-dock .story-ctl, .story-dock", text: "Step through with Next or the ← → keys; the map follows each step. Esc closes the story." },
  history: { at: ".tl-hist-q, .tl-card", text: "Filter by kind or type a word; click an event to read it with its source and fly to the place." },
  measure: { at: ".xp-tool, .xp-help", text: "Click points on the map; double-click or Enter finishes the path." },
  radius: { at: ".xp-tool, .xp-help", text: "Click the map to set the centre, then slide the radius: people, area and places inside are counted." },
  borders: { at: ".bd-step, .bd-dock", text: "Slide through the years or step with ◀ ▶: the provinces that changed light up." },
  communes: { at: '#lens-picker [data-toggle="communes"]', text: "Commune and ward borders appear when you zoom in; their names when you zoom in close." },
};

export function install(app) {
  const st = document.createElement("style");
  st.id = "guide-style";
  st.textContent = GUIDE_CSS;
  document.head.appendChild(st);

  // --- tips ---------------------------------------------------------------------------------------------------------
  const tipEl = document.createElement("div");
  tipEl.className = "panel gd-tip";
  tipEl.hidden = true;
  tipEl.setAttribute("role", "status");
  document.body.appendChild(tipEl);
  let tipTimer = 0, tipId = null;
  const visible = (el) => el && el.getClientRects().length && !el.closest("[hidden]");
  const modalUp = () => [...document.querySelectorAll("[aria-modal='true']")].some(visible);
  function hideTip() {
    clearTimeout(tipTimer);
    tipEl.hidden = true;
    tipId = null;
  }
  function tip(id, force = false) {
    const d = TIPS[id];
    if (!d || (!force && (!auto() || mem.seen.includes(id) || tipId || modalUp() || app.search?.isOpen))) return false;
    const anchor = d.at.split(", ").map((s) => document.querySelector(s)).find(visible);
    mem.seen.push(id);
    save();
    tipId = id;
    tipEl.innerHTML = `<span class="gd-tip-i" aria-hidden="true">💡</span><span class="gd-tip-t">${esc(t(d.text))}</span>
      <button type="button" class="gd-x" aria-label="${esc(t("Close"))}" title="${esc(t("Close"))}">✕</button>`;
    tipEl.hidden = false;
    // under the control when there is room, else above it; centred on it, kept on screen
    const r = anchor ? anchor.getBoundingClientRect() : { left: innerWidth / 2, right: innerWidth / 2, top: innerHeight / 2, bottom: innerHeight / 2 };
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    const below = r.bottom + 8 + h < innerHeight - 8;
    tipEl.style.left = `${Math.round(Math.max(8, Math.min(innerWidth - w - 8, (r.left + r.right) / 2 - w / 2)))}px`;
    tipEl.style.top = `${Math.round(below ? r.bottom + 8 : Math.max(8, r.top - h - 8))}px`;
    clearTimeout(tipTimer);
    tipTimer = setTimeout(hideTip, 12000);
    return true;
  }
  tipEl.addEventListener("click", (e) => { if (e.target.closest(".gd-x")) hideTip(); });
  // Any key puts the tip away, and the key still does its job: a tip never takes Esc (round 16 coherence #9).
  addEventListener("keydown", () => { if (!tipEl.hidden) hideTip(); }, true);

  // What is open now → which tip (checked after clicks, keys and mode changes; cheap)
  const toggleOn = (id) => !!app.ui.mapToggles?.().find((x) => x.id === id)?.on;
  let communesWas = toggleOn("communes");
  function check() {
    if (!tipEl.hidden && tipId && !document.querySelector(TIPS[tipId].at.split(", ").at(-1))?.getClientRects().length) hideTip(); // its control closed
    if (mem.seen.length < Object.keys(TIPS).length && auto()) {
      const picker = document.getElementById("lens-picker");
      const communes = toggleOn("communes");
      if (communes && !communesWas) tip("communes");
      communesWas = communes;
      if (app.mode === "story" && app.story?.view?.kind === "chapter") tip("story");
      else if (app.mode === "measure" || app.mode === "radius" || app.mode === "borders") tip(app.mode);
      else if (visible(document.querySelector(".tl-hist-q"))) tip("history");
      else if (picker && !picker.hidden) tip("map");
    }
    checkTry();
  }
  const later = () => setTimeout(check, 350); // after the panel / mode has drawn
  document.addEventListener("click", later, true);
  document.addEventListener("keyup", (e) => { if (e.key === "Enter" || e.key === " " || e.key === "Escape") later(); }, true);
  app.on("mode", later);

  // --- the search box's other groups ----------------------------------------------------------------------------------
  if (!EMBED) {
    installSearchGroups(app);
    document.addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") hideTip(); }, true);
  }

  // --- "3 things to try" ----------------------------------------------------------------------------------------------
  const TRY = [
    { id: "hex", text: "Click a tile on the map", go: tryHex },
    { id: "yagi", text: "Watch Typhoon Yagi (story)", go: () => app.story?.open({ kind: "chapter", ch: "yagi", i: 0 }) },
    { id: "everything", text: "Try the Everything view", go: tryEverything },
  ];
  let card = null;
  function tryHex() {
    // the middle of the visible map, or the nearest Vietnamese land hex that is not a city tile (the card opens there)
    const v = app.visibleArea?.() || { x0: 0, y0: 0, x1: innerWidth, y1: innerHeight };
    const g = app.w.grid, own = app.w.raw.owner;
    // (phones: in the top quarter, clear of the province sheet that opens over the lower half and would hide the card)
    const start = app.cellAt((v.x0 + v.x1) / 2, v.y0 + (v.y1 - v.y0) * (app.isMobile?.() ? 0.25 : 0.5));
    const ok = (c) => own[c] >= 0 && !app.w.cityByCell?.has(c);
    let cell = -1;
    if (start >= 0) {
      const q = [start], seen = new Set(q);
      for (let k = 0; k < q.length && k < 6000; k++) {
        if (ok(q[k])) { cell = q[k]; break; }
        for (let d = 0; d < 6; d++) { const j = g.neighbour(q[k], d); if (j >= 0 && !seen.has(j)) { seen.add(j); q.push(j); } }
      }
    }
    if (cell < 0) return;
    if (app.state.selectedState !== own[cell]) app.selectState(own[cell], { fly: false });
    if (app.hexlife?.on) app.hexlife.open(cell);
    done("hex");
  }
  function tryEverything() {
    if (app.ui.applyPreset) app.ui.applyPreset("everything");
    else {
      app.lensDock?.openPicker?.();
      const b = document.querySelector('#lens-picker [data-preset="everything"]');
      b?.click();
      document.querySelector('#lens-picker [data-preset="everything"]')?.focus();
    }
  }
  function done(id) {
    if (mem.try.done.includes(id)) return;
    mem.try.done.push(id);
    save();
    renderCard();
  }
  function checkTry() {
    if (mem.try.closed) return;
    if (app.ui.mapPreset?.() === "everything") done("everything");
    if (app.mode === "story" && app.story?.view?.kind === "chapter") done("yagi");
  }
  app.on("hexcard", () => done("hex"));
  app.on("select", (s) => { if (s) done("hex"); });

  function renderCard() {
    if (!card) return;
    const all = TRY.every((x) => mem.try.done.includes(x.id));
    card.querySelector(".gd-list").innerHTML = TRY.map((x) => {
      const ok = mem.try.done.includes(x.id);
      return `<li class="${ok ? "ok" : ""}"><span class="gd-box" aria-hidden="true">${ok ? "✓" : ""}</span><span class="gd-t">${esc(t(x.text))}<span class="gd-sr">${esc(ok ? t("(done)") : "")}</span></span>
        ${ok ? "" : `<button type="button" class="btn gd-go" data-go="${x.id}" aria-label="${esc(`${t("Try it")}: ${t(x.text)}`)}">${esc(t("Try it"))}</button>`}</li>`;
    }).join("");
    card.querySelector(".gd-done").hidden = !all;
    if (all && !mem.try.closed) { mem.try.closed = true; save(); setTimeout(closeCard, 5000); }
  }
  function closeCard() {
    if (!card) return;
    const had = card.contains(document.activeElement);
    card.remove();
    card = null;
    mem.try.closed = true;
    save();
    if (had) document.getElementById("map")?.focus({ preventScroll: true });
  }
  function showCard(force = false) {
    if (card || (!force && (mem.try.closed || !auto()))) return;
    mem.try.shown = true;
    save();
    card = document.createElement("section");
    card.className = "panel gd-try";
    card.setAttribute("aria-labelledby", "gd-try-h");
    card.innerHTML = `<div class="gd-head"><h2 id="gd-try-h">${esc(t("3 things to try"))}</h2>
      <button type="button" class="icon-btn gd-x" aria-label="${esc(t("Hide the list (Help shows it again)"))}" title="${esc(t("Hide the list (Help shows it again)"))}">✕</button></div>
      <ul class="gd-list"></ul><p class="gd-done" hidden>${esc(t("All done. Ctrl K finds everything else."))}</p>`;
    const map = document.getElementById("map"); // right after the map canvas (where focus is after the welcome card): the next Tab
    if (map) map.after(card); else document.body.appendChild(card);
    card.addEventListener("click", (e) => {
      if (e.target.closest(".gd-x")) return closeCard();
      const b = e.target.closest("[data-go]");
      if (b) TRY.find((x) => x.id === b.dataset.go)?.go();
    });
    renderCard();
  }
  // first visit: after the welcome card (and an intro, if one runs); later plain visits: until closed or finished
  const plain = !location.hash.replace(/^#/, "");
  // (polled, not event-driven: the intro or the tour may still be running when the welcome card closes)
  const ready = () => (app.intro?.active || app.tour?.active ? setTimeout(ready, 1000) : showCard());
  app.on("welcome:done", ready);
  if (plain && mem.try.shown) setTimeout(ready, 0);

  app.ui.esc?.register({ id: "guide-try", isOpen: () => !!card, close: () => closeCard() }); // Esc puts the card away (Help shows it again)
  app.guide = {
    tip: (id) => tip(id, true), hideTip,
    // Help → Getting started: the card again, from the top (its ticks cleared), and every tip once more
    checklist: () => { mem.try.closed = false; mem.try.done = []; save(); if (card) renderCard(); else showCard(true); card?.querySelector(".gd-go")?.focus(); },
    resetTips: () => { mem.seen = []; save(); },
  };
}

const GUIDE_CSS = `
.gd-tip { position: fixed; z-index: 44; display: flex; align-items: flex-start; gap: 6px; max-width: min(340px, calc(100vw - 16px)); padding: 7px 8px 7px 10px;
  font-size: 12.5px; line-height: 1.4; color: var(--ink); box-sizing: border-box; border-color: var(--gold-bright); box-shadow: 0 4px 14px rgba(0,0,0,.5); }
.gd-tip[hidden] { display: none; }
.gd-tip-t { flex: 1; }
.gd-tip .gd-x { background: none; border: 0; color: var(--ink-dim); cursor: pointer; font-size: 13px; padding: 0 2px; min-width: 24px; min-height: 24px; }
.gd-tip .gd-x:hover { color: var(--gold-bright); }
.gd-try { position: fixed; z-index: 26; bottom: 256px; left: calc(12px + var(--dock-left, 0px)); width: min(290px, calc(100vw - 24px));
  padding: 8px 10px 10px; box-sizing: border-box; font-size: 13px; color: var(--ink); }
.gd-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.gd-head h2 { margin: 0; font: normal 12.5px var(--serif); letter-spacing: .14em; text-transform: uppercase; color: var(--gold-bright); }
.gd-list { list-style: none; margin: 6px 0 0; padding: 0; display: flex; flex-direction: column; gap: 5px; }
.gd-list li { display: flex; align-items: center; gap: 7px; min-height: 28px; }
.gd-box { flex: none; width: 16px; height: 16px; border: 1px solid var(--gold); border-radius: 3px; display: grid; place-items: center; font-size: 12px; color: #120d06; }
.gd-list li.ok .gd-box { background: var(--gold-bright); }
.gd-list li.ok .gd-t { color: var(--ink-dim); text-decoration: line-through; }
.gd-t { flex: 1; }
.gd-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.gd-go { flex: none; padding: 2px 8px; font-size: 12px; }
.gd-done { margin: 6px 0 0; color: var(--gold-bright); font-size: 12px; }
/* (it stays above the minimap's place with a dock or a province open too: at 40px it covered the minimap and, at 1024px, the year bar's ‹) */
.no-motion .gd-try, .no-motion .gd-tip { transition: none; }
@media (max-width: 700px), (max-height: 500px) and (max-width: 1000px) { .gd-try { top: auto; bottom: calc(var(--bottom-ui, 56px) + 8px); left: 8px; width: calc(100vw - 16px); }
  body.dock-open .gd-try, body.panel-open .gd-try { display: none; }
  body:has(#legend:not([hidden])) .gd-try { display: none; } /* (it sat on the theme legend, which shares the bottom: back when the legend goes) */ }`;
