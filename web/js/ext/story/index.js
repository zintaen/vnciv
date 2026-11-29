// "Kể chuyện" (story): step-by-step chapters that drive the camera, lens, year, layers and replays (chapters.js).
// Entry: a top-bar button (a chapter picker dialog). Everything runs as the app mode "story" in the right dock (a
// bottom sheet on phones). A route story ends with "Bay dọc tuyến" (ext/explore's fly-along, FLY below), the rice story
// with "Lịch mùa" (the Season calendar). The split screen (split.js) and two-province compare (pair.js) live in the data hub
// (ext/analysis, "Dữ liệu & so sánh"); old links story=split / story=pair open them there.
// Hash: story=<chapter id>&step=n.
// A link is applied synchronously in the hash key's set() (all data is loaded before the key registers), so opening
// one corrects its own history entry instead of pushing another; each step the user takes pushes one (Back = the
// previous step). Esc / ✕ close and put back the lens, year and layers the chapter changed, and focus returns.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { stateIndex } from "../../world.js";
import { buildChapters, fmtDate } from "./chapters.js";
import { evTitle } from "./more.js";

const MODE = "story";
const THEMES = [["occasion", "Occasions"], ["history", "History and heritage"], ["growth", "Economy and cities"], ["nature", "Nature and hazards"], ["people", "People"]];
const HL = "#f2d27a";
// chapter → the fly-along that ends it (ext/explore/fly.js JOURNEYS): the railway, the Mekong, the Red River at Thăng Long
const FLY = { railway: "rail_ns", mekong: "mekong", thanglong: "red" };

export async function install(app) {
  const [T, history, merger, disasters, sealevel] = await Promise.all(["timeline", "history", "merger", "disasters", "sealevel"].map((n) => app.loadData(n)));
  const D = app.data;
  // Files only some chapters need load when one of them opens (NEEDS); the chapters are rebuilt then.
  const extra = {};
  const NEEDS = { expressway: { roads: "living_roads" }, hcmc: { built: "living_built" }, bacninh: { geo: "geo" }, forest: { forest: "forest_loss" },
    highlands: { ethnic: "ethnic" }, rice: { living: "living" }, unesco: { wonders: "wonders" }, thanglong: { wonders: "wonders" }, sea: { places: "places" },
    // "lens:<id>": a lens's per-hex values (they load on demand; chapters.js reads them from D.lenses)
    mekong: { lensLow: "lens:low_lying" }, ageing: { lensAgeing: "lens:ageing_index" }, floods: { lensDD: "lens:disaster_deaths" },
    tet: { living: "living", geo: "geo", lensMig: "lens:net_migration_rate" }, quockhanh: { wonders: "wonders" }, thongnhat: { borders: "borders_history" } };
  const ready = (id) => Object.keys(NEEDS[id] || {}).every((k) => extra[k] !== undefined);
  let chapters = [], byId = new Map();
  const rebuild = () => {
    const all = buildChapters({ T, N: D.nation, states: D.states, raw: app.w.raw, grid: app.w.grid, lenses: D.lenses, cities: D.cities, history, merger,
      disasters, sealevel, sources: D.sources, ...extra }, { keepShort: true });
    chapters = all.filter((c) => c.steps.length >= 4 || !ready(c.id));
    byId = new Map(chapters.map((c) => [c.id, c]));
  };
  rebuild();
  // the Tết dates order the Occasions group (ext/living loads the same file at start)
  app.loadData("living").then((d) => { if (extra.living === undefined) { extra.living = d; rebuild(); } }, () => {});
  async function ensure(id) {
    const want = Object.entries(NEEDS[id] || {}).filter(([k]) => extra[k] === undefined);
    if (!want.length) return;
    const got = await Promise.all(want.map(([, f]) => (f.startsWith("lens:") ? Promise.resolve(app.lensValues?.(f.slice(5))) : app.loadData(f)).catch(() => null)));
    want.forEach(([k], j) => { if (got[j] !== null || navigator.onLine) extra[k] = got[j]; }); // (offline: asked again next time)
    rebuild();
  }
  let view = null; // {kind: "chapter", ch, i}
  let saved = null; // the lens / year / layers before a chapter, put back when it is closed
  let opener = null;
  let dock = null;

  // --- the picker (modal) -----------------------------------------------------------------------------------------
  const pick = document.createElement("div");
  pick.className = "story-pick-bg";
  pick.hidden = true;
  pick.innerHTML = `<div class="panel story-pick" role="dialog" aria-modal="true" aria-labelledby="story-pick-h" tabindex="-1">
    <div class="story-head"><h2 id="story-pick-h">${esc(t("Stories"))}</h2>
      <button type="button" class="icon-btn story-x" aria-label="${esc(t("Close"))}" title="${esc(t("Close (Esc)"))}">✕</button></div>
    <div class="story-themes"></div>
    <p class="story-foot">${esc(t("Figures come from this map's data and the sources each step names."))}</p></div>`;
  document.body.appendChild(pick);
  const pickBox = pick.querySelector(".story-pick");
  const focusables = (root) => [...root.querySelectorAll("button, select, input, a[href], [tabindex]:not([tabindex='-1'])")].filter((e) => !e.disabled && e.getClientRects().length);
  // chapters grouped by theme (rebuilt on each open: a chapter's step count is known once its data has loaded)
  // Occasions: the one whose window holds today (occasions.js `soon`) first, then by the next date
  const byNext = (a, b) => (b.soon - a.soon) || String(a.next || "9").localeCompare(String(b.next || "9"));
  const when = (c) => (c.next ? `<em class="story-when${c.soon ? " story-soon" : ""}">${esc(t(c.soon ? "Coming up: {date}" : "Next: {date}", { date: fmtDate(c.next) }))}</em>` : "");
  const themesHtml = () => THEMES.map(([id, name]) => {
    const cs = chapters.filter((c) => c.theme === id);
    if (id === "occasion") cs.sort(byNext);
    return cs.length ? `<h3>${esc(t(name))}</h3><ul class="story-list story-grid">${cs.map((c) => `<li><button type="button" class="story-ch${c.soon ? " is-soon" : ""}" data-ch="${esc(c.id)}"><b>${esc(c.title)}</b>
      ${when(c)}<span>${esc(c.blurb)}${ready(c.id) ? ` · ${esc(t("{n} steps", { n: c.steps.length }))}` : ""}</span></button></li>`).join("")}</ul>` : "";
  }).join("");
  function openPicker() {
    if (!pick.hidden) return;
    pickBox.querySelector(".story-themes").innerHTML = themesHtml();
    opener = document.activeElement;
    pick.hidden = false;
    pickBox.querySelector(".story-ch")?.focus();
  }
  function closePicker(back = true) {
    if (pick.hidden) return;
    pick.hidden = true;
    if (back && opener?.isConnected) opener.focus();
  }
  pick.addEventListener("click", (e) => {
    if (e.target === pick || e.target.closest(".story-x")) return closePicker();
    const b = e.target.closest(".story-ch");
    if (!b) return;
    closePicker(false);
    if (b.dataset.ch) open({ kind: "chapter", ch: b.dataset.ch, i: 0 });
  });
  pick.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePicker(); return; }
    if (e.key !== "Tab") return;
    const f = focusables(pickBox), first = f[0], last = f.at(-1);
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  const btn = app.ui.addTopButton({ id: "btn-story", icon: "🎞", label: t("Stories"), title: t("Stories: guided chapters, step by step"),
    onClick: () => (app.mode === MODE ? close() : openPicker()) });
  btn?.setAttribute("aria-haspopup", "dialog");
  app.on("mode", ({ name }) => btn?.setAttribute("aria-pressed", String(name === MODE)));

  // --- open / close -----------------------------------------------------------------------------------------------
  const toggleIds = () => new Set(chapters.flatMap((c) => c.steps.flatMap((s) => s.layers)));
  function remember() {
    const on = new Map(app.ui.mapToggles?.().map((x) => [x.id, x.on]) || []);
    saved = { lens: app.state.lens?.id || null, year: app.timeline?.year ?? null, layers: [...toggleIds()].map((id) => [id, !!on.get(id)]) };
  }
  function restore() {
    const s = saved;
    saved = null;
    if (!s) return;
    if (monthSet) { app.explore?.seasons?.thisMonth(); monthSet = false; }
    for (const [id, v] of s.layers) app.ui.setMapToggle?.(id, v);
    app.setLens(s.lens);
    app.timeline?.setYear(s.year);
    app.setHighlight(null);
  }
  /** v = {kind, ...}; fromHash: a link / Back / Forward (no push, no replay of a merger it did not cross). */
  function open(v, { fromHash = false } = {}) {
    if (v.kind === "chapter" && !ready(v.ch)) return void ensure(v.ch).then(() => { if (ready(v.ch)) open(v, { fromHash }); });
    if (v.kind === "chapter" && !byId.has(v.ch)) return;
    if (!fromHash && !saved && v.kind === "chapter") remember();
    if (app.mode !== MODE) {
      if (!fromHash) opener = opener?.isConnected && opener !== document.body ? opener : btn;
      app.setMode(MODE, { story: true });
    }
    show(v, { fromHash });
    if (!fromHash) {
      app.hash.update();
      const r = root();
      if (r && !r.contains(document.activeElement)) r.querySelector("select, .story-next, button")?.focus({ preventScroll: true });
    }
  }
  function close({ put = true } = {}) {
    if (put && view?.kind === "chapter") restore();
    saved = null;
    if (app.mode === MODE) app.setMode(null);
  }

  app.registerMode(MODE, {
    enter() {
      dock = app.ui.dock("right", { width: 340, label: t("Stories") });
      dock.classList.add("story-dock");
      dock.innerHTML = `<div class="sheet-grip" aria-hidden="true"></div><div class="story-root"></div>`;
    },
    exit() {
      const hadFocus = !!dock?.contains(document.activeElement);
      view = null;
      const d = dock;
      dock = null;
      if (d) { d.classList.remove("story-dock"); d.innerHTML = ""; app.ui.undock("right"); }
      if (hadFocus) (opener?.isConnected && opener.getClientRects().length ? opener : btn)?.focus();
    },
    onEscape() {
      if (view?.kind === "chapter") restore();
      saved = null;
      return false; // the mode ends
    },
  });
  const root = () => dock?.querySelector(".story-root");

  // --- views ------------------------------------------------------------------------------------------------------
  function show(v, { fromHash = false } = {}) {
    const prev = view;
    const ch = byId.get(v.ch);
    const i = Math.max(0, Math.min(ch.steps.length - 1, v.i | 0));
    const same = prev?.kind === "chapter" && prev.ch === ch && prev.i === i;
    view = { kind: "chapter", ch, i };
    renderChapter(same);
    if (!same) applyStep(ch.steps[i], { fromHash });
  }

  // A chapter step: layers, lens, year (and the replays it starts), outline, camera. Synchronous.
  function applyStep(s, { fromHash }) {
    // a replay is for the step that started it: the storm of step 2 ran on over step 1 after ‹ Back (same year, so the
    // timeline kept it); this step starts its own below
    app.timeline?.replay?.close();
    const on = new Set(s.layers);
    for (const id of toggleIds()) app.ui.setMapToggle?.(id, on.has(id));
    app.setLens(s.lens);
    const tl = app.timeline;
    if (tl) {
      // the merger replay plays when the year crosses into 2025 (ext/timeline): start the step from 2024
      if (s.replay === "merger" && !fromHash && (tl.year == null || tl.year >= s.year)) tl.setYear(s.year - 1);
      // a step from a pre-2025 year (an earlier step, the fast-forward) to 2025/now crosses the merger too: only a
      // merger step plays it (else its bar sat over the story, e.g. Tết after a fast-forward)
      tl.setYear(s.year, { noReplay: s.replay !== "merger" });
    }
    const idx = (s.hl || []).map((a) => stateIndex(app.w, a)).filter((i) => i >= 0);
    app.setHighlight(idx.length ? { states: new Set(idx), color: HL } : null);
    const fit = (s.fit || []).map((a) => stateIndex(app.w, a)).filter((i) => i >= 0);
    const bb = fit.length ? app.highlightBounds({ states: new Set(fit) }) : null;
    if (bb) app.fitBounds(bb.x0, bb.y0, bb.x1, bb.y1, { ms: 900 });
    else if (s.cam?.x == null) app.home(900);
    else app.flyTo(s.cam.x, s.cam.y, (app.cam.fitScale || app.cam.scale) * 2 ** s.cam.z, 900);
    if (s.replay === "storm" && s.storm >= 0) replayStorm(s.storm, s.year);
    if (s.replay === "growth" || s.replay === "forest") clickWhenThere(s.replay === "growth" ? ".lv-card .lv-play" : "#turn .tl-fplay:not([hidden])");
    if (s.month) setMonth(s.month);
  }
  // the month of the rice and flood layers: the Season calendar's (ext/explore/seasons.js drives ext/living); put back on close
  let monthSet = false;
  function setMonth(m) {
    if (!app.explore?.seasons) return;
    app.explore.seasons.setMonth(null, m);
    monthSet = true;
  }
  // ext/living's growth ▶ and ext/timeline's forest ▶ (their own buttons, shown once their data has loaded): a few tries
  // (only while the step that asked is still shown: a retry that fired after Next started the forest replay on step 4)
  function clickWhenThere(sel, n = 20, v = view) {
    if (view !== v) return;
    const b = document.querySelector(sel);
    if (b && !/Stop|Dừng/.test(b.textContent)) return void b.click();
    if (!b && n > 0) setTimeout(() => clickWhenThere(sel, n - 1, v), 150);
  }
  // ext/timeline's storm replay: its API if the timeline exposes it, else the ▶ of the storms card it shows for a
  // typhoon-lens year (the same handler).
  function replayStorm(k, year) {
    const rp = app.timeline?.replay;
    if (rp?.storms) return void rp.storms([k], year);
    document.querySelector(`.tl-card .rp-go[data-i="${k}"]`)?.click();
  }

  function renderChapter(keepFocus) {
    const { ch, i } = view, s = ch.steps[i], n = ch.steps.length, r = root();
    if (!r) return;
    const had = r.contains(document.activeElement) ? document.activeElement.dataset.act : null;
    r.innerHTML = `<div class="story-head"><span class="story-kick">${esc(t("Stories"))} · ${esc(t("{n} of {m}", { n: i + 1, m: n }))}</span>
        <button type="button" class="icon-btn story-x" data-act="close" aria-label="${esc(t("Close the story (Esc)"))}" title="${esc(t("Close (Esc)"))}">✕</button></div>
      <h2 class="story-ch-title">${esc(ch.title)}</h2>
      <div class="story-prog" aria-hidden="true"><i style="width:${((100 * (i + 1)) / n).toFixed(1)}%"></i></div>
      <div class="story-body" aria-live="polite" aria-atomic="true"><h3 class="story-title" tabindex="-1">${esc(s.title)}</h3>
        <ul class="story-facts">${s.facts.map((f) => `<li>${esc(f)}</li>`).join("")}</ul></div>
      ${relatedHtml(ch)}
      <p class="story-cite">${esc(t("Source"))}: ${s.cite.map((c) => `<a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(t(c.label))}</a>`).join(" · ")}</p>
      <div class="story-ctl"><button type="button" class="btn" data-act="prev" ${i === 0 ? "disabled" : ""} aria-label="${esc(t("Previous step (←)"))}">‹ ${esc(t("Back"))}</button>
        ${i < n - 1 ? `<button type="button" class="btn story-next" data-act="next" aria-label="${esc(t("Next step (→)"))}">${esc(t("Next"))} ›</button>`
          : `${endHtml(ch)}<button type="button" class="btn story-next" data-act="chapters">${esc(t("Other stories"))}</button>`}</div>
      <p class="story-keys">${esc(t("Keys: ← → step, Esc closes"))}</p>`;
    const target = had && r.querySelector(`[data-act="${had}"]:not(:disabled)`);
    if (target) target.focus();
    else if (had || !keepFocus) (r.querySelector(".story-next") || r.querySelector(".story-title")).focus({ preventScroll: true });
  }

  // the last step's extra: the route's fly-along, or the rice story's Season calendar
  function endHtml(ch) {
    // (drawn even before ext/explore has installed: a link straight to the last step renders first)
    if (FLY[ch.id]) {
      const j = app.explore?.journeys?.find((x) => x.id === FLY[ch.id]);
      return `<button type="button" class="btn story-fly" data-act="fly"${j ? ` title="${esc(j.title)}"` : ""}><span aria-hidden="true">✈</span> ${esc(t("Fly along the route"))}</button>`;
    }
    if (ch.id === "rice") return `<button type="button" class="btn story-fly" data-act="cal"><span aria-hidden="true">🗓</span> ${esc(t("Open the Season calendar"))}</button>`;
    if (ch.id === "tet") return `<button type="button" class="btn story-fly" data-act="travel"><span aria-hidden="true">🚗</span> ${esc(t("Travel time from TP. Hồ Chí Minh (estimate)"))}</button>`;
    if (ch.id === "thongnhat") return `<button type="button" class="btn story-fly" data-act="borders"><span aria-hidden="true">🗺</span> ${esc(t("See the 1976 boundaries"))}</button>`;
    return "";
  }

  // the History events that belong to the chapter (history.json `story`), on the last step
  function relatedHtml(ch) {
    if (view.i !== ch.steps.length - 1) return "";
    const extraIds = new Set(ch.events || []);
    const evs = (history?.events || []).filter((e) => (e.story || []).includes(ch.id) || extraIds.has(e.id));
    if (!evs.length) return "";
    return `<details class="story-rel"><summary>${esc(t("Related events ({n})", { n: evs.length }))}</summary><ul>${evs.map((e) => `<li>
      <span class="story-yr">${esc(fmtDate(e.date))}</span> ${e.x != null ? `<button type="button" class="tl-link story-ev" data-act="ev" data-x="${e.x}" data-y="${e.y}">${esc(evTitle(e))}</button>` : esc(evTitle(e))}</li>`).join("")}</ul></details>`;
  }

  // --- events ----------------------------------------------------------------------------------------------------
  document.addEventListener("click", (e) => {
    const r = root();
    const b = r && e.target.closest?.("[data-act]");
    if (!b || !r.contains(b)) return;
    const act = b.dataset.act;
    if (act === "close") close();
    else if (act === "prev" || act === "next") step(act === "next" ? 1 : -1);
    else if (act === "chapters") { opener = btn; close(); openPicker(); }
    else if (act === "fly") { const id = FLY[view.ch.id]; opener = btn; close(); app.explore?.fly(id); }
    else if (act === "cal") { opener = btn; close(); app.explore?.seasons?.open(); }
    else if (act === "travel") { const c = (D.cities || []).find((x) => x.id === "SG"); opener = btn; close(); app.travel?.open(c?.x, c?.y); }
    else if (act === "borders") { opener = btn; close(); app.borders?.show("1976"); }
    else if (act === "ev") app.flyTo(+b.dataset.x, +b.dataset.y, Math.max(app.cam.scale, (app.cam.fitScale || app.cam.scale) * 4), 900);
  });
  function step(d) {
    if (view?.kind !== "chapter") return;
    const i = view.i + d;
    if (i < 0 || i >= view.ch.steps.length) return;
    open({ kind: "chapter", ch: view.ch.id, i });
  }
  // ← → step through a chapter (while focus is in the story dock or on the page itself); capture phase, before
  // main.js pans the map with the arrows.
  addEventListener("keydown", (e) => {
    if (view?.kind !== "chapter" || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const a = document.activeElement;
    if (!(a === document.body || a == null || dock?.contains(a)) || /^(INPUT|SELECT|TEXTAREA)$/.test(a?.tagName || "")) return;
    e.preventDefault();
    step(e.key === "ArrowRight" ? 1 : -1);
  }, true);

  // --- hash ------------------------------------------------------------------------------------------------------
  app.hash.register("story", {
    get: () => (view?.kind === "chapter" ? view.ch.id : null),
    set(v) {
      if (!v) { if (app.mode === MODE) close({ put: false }); return; }
      if (byId.has(v)) {
        const n = parseInt(app.hash.value("step") || "1", 10);
        open({ kind: "chapter", ch: v, i: Number.isFinite(n) ? n - 1 : 0 }, { fromHash: true });
      } else if (v === "split" || v === "pair") {
        // moved to the data hub (ext/analysis): an old link opens the same view there (on load, ext/analysis does it
        // itself once installed)
        if (app.mode === MODE) close({ put: false });
        app.analysis?.legacy?.(v);
      } else if (app.mode === MODE) close({ put: false });
    },
  });
  app.hash.register("step", { get: () => (view?.kind === "chapter" ? String(view.i + 1) : null), set() {} });

  injectStyle();
  app.story = { get chapters() { return chapters; }, open, close, openPicker, get view() { return view; } };
}

function injectStyle() {
  const css = `
.story-pick-bg { position: fixed; inset: 0; z-index: 40; background: rgba(4,8,14,.55); display: grid; place-items: center; padding: 16px; }
.story-pick-bg[hidden] { display: none; }
.story-pick:focus { outline: none; } /* tabindex=-1: a tap on its blank space keeps focus (and Esc) in the dialog */
.story-pick { width: min(680px, 100%); max-height: calc(100vh - 32px); max-height: calc(100dvh - 32px); overflow: auto; padding: 12px 14px; box-sizing: border-box; color: var(--ink); font-size: 13px; }
.story-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.story-head h2, .story-pick h2 { margin: 0; font: 600 18px var(--serif); color: var(--gold-bright); }
.story-pick h3 { margin: 12px 0 6px; font: 600 14px var(--serif); color: var(--gold-bright); }
.story-list { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 6px; }
.story-ch { display: grid; gap: 2px; width: 100%; text-align: left; padding: 8px 10px; cursor: pointer; font: inherit; color: var(--ink);
  background: rgba(0,0,0,.25); border: 1px solid rgba(201,164,92,.4); border-radius: 5px; }
.story-ch b { font: 600 14px var(--serif); color: var(--gold-bright); }
.story-ch span { color: var(--ink-dim); font-size: 12px; }
.story-when { font-style: normal; font-size: 11.5px; color: var(--ink-dim); }
.story-when.story-soon { color: #f2d27a; font-weight: 600; }
.story-ch.is-soon { border-color: var(--gold-bright); background: rgba(201,164,92,.14); }
.story-ch:hover, .story-ch:focus-visible { background: rgba(201,164,92,.16); outline: 2px solid var(--gold-bright); outline-offset: 1px; }
.story-grid { grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); }
.story-rel { margin: 8px 0 0; font-size: 12px; }
.story-rel summary { cursor: pointer; color: var(--gold-bright); }
.story-rel ul { list-style: none; margin: 4px 0 0; padding: 0; display: grid; gap: 3px; max-height: 180px; overflow: auto; }
.story-rel .tl-link { background: none; border: 0; padding: 0; color: var(--ink); text-align: left; cursor: pointer; font: inherit; text-decoration: underline dotted; }
.story-foot { margin: 10px 0 0; color: var(--ink-dim); font-size: 11px; }
.story-dock .story-root { padding: 10px 14px 14px; font-size: 13px; color: var(--ink); }
.story-kick { color: var(--ink-dim); font-size: 11px; letter-spacing: .04em; text-transform: uppercase; }
.story-ch-title { margin: 4px 0 6px; font: 600 17px var(--serif); color: var(--gold-bright); }
.story-prog { height: 3px; background: rgba(201,164,92,.18); margin-bottom: 8px; }
.story-prog i { display: block; height: 100%; background: var(--gold-bright); }
.story-title { margin: 0 0 6px; font: 600 16px var(--serif); color: #f2d27a; }
.story-title:focus { outline: none; }
.story-facts { margin: 0; padding-left: 18px; line-height: 1.45; }
.story-facts li + li { margin-top: 4px; }
.story-cite { margin: 8px 0 0; color: var(--ink-dim); font-size: 11px; line-height: 1.4; }
.story-cite a { color: var(--gold-bright); }
.story-ctl { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.story-ctl .btn:disabled { opacity: .4; cursor: default; }
.story-fly { border-color: var(--gold-bright); color: #fff3cf; background: linear-gradient(180deg, #8a6c2c, #5a4a24); }
.story-keys, .story-note, .story-small { margin: 8px 0 0; color: var(--ink-dim); font-size: 11px; line-height: 1.35; }
.story-yr { color: var(--ink-dim); font-size: 10.5px; }
@media (max-width: 700px), (max-height: 500px) and (max-width: 1000px) { .story-dock .story-root { padding: 14px 12px 12px; } .story-keys { display: none; } }
/* a landscape phone's half sheet (~195 px) put Back / Next below the fold on 71 of 101 steps: they stay pinned at its foot */
@media (max-height: 500px) and (max-width: 1000px) { .story-dock .story-ctl { position: sticky; bottom: 0; z-index: 1; margin-top: 6px; padding: 6px 0 10px; background: rgb(16, 25, 35); } /* opaque: --panel's 2 % let the scrolled text ghost through */ }`;
  const el = document.createElement("style");
  el.id = "story-style";
  el.textContent = css;
  document.head.appendChild(el);
}
