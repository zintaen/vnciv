// "🎬 Hành trình / Journeys" (phase J, Anh 2026-11-29): Fly over Vietnam, the Stories and the Historical boundaries in
// one place. A library (a dialog: cards with a preview drawn once from the map at the journey's key frame, title,
// length, category; search and category filter) and a cinematic player: each shot flies the camera low and eased to
// its place (camera.js zoomPath), sets the step's theme, year, layers and replay on the living map (people, traffic,
// weather stay on; the day–night shading is set to an illustrative hour, said on the card), and shows a floating fact
// card with the step's sources. Pause / scrub / previous / next, a chapter list, an optional soundtrack (synthesised,
// ext/timelapse/sound.js; off until the reader turns it on). The end offers "Chơi tiếp trong Nhập vai" (the game opens
// where the player is, with the trip to the journey's place suggested: app.game.open({city}) never teleports) and
// "Tải video 15 giây" (ext/video films the journey).
//
// Timing (reel.js): 60–90 s a journey. The clock runs at most 30 frames a second (a timer, then one animation frame in
// which the camera is placed before the map draws) and stops while the window is not focused (zero frames), carrying on
// when it is. With Effects off (or reduced motion) it is a slideshow: the camera jumps, Next steps.
// The card is placed by the layout manager (app.layout, slot bc). Mode "story" (the name the rest of the app knows).
// Hash: journey=<id>&js=<shot>; the old story=<id>&step=n, tour=1 and borders=<frame | year> open the same place.
import { t, lang } from "../../i18n.js";
import { esc } from "../../format.js";
import { stateIndex } from "../../world.js";
import { zoomPath } from "../../camera.js";
import { renderToCanvas } from "../../render/snapshot.js";
import { buildStops } from "../tour/stops.js";
import { createTrack } from "../timelapse/sound.js";
import { fmtDate } from "./chapters.js";
import { buildJourneys, CATS, timing, locate, flyMs, clock, filter, hourOf } from "./reel.js";

const MODE = "story";
const GAP = 1000 / 30; // the 30 fps cap
const PREVIEW_W = 320, PREVIEW_H = 180, PREVIEW_V = 2;
// chapter → the fly-along that ends it (ext/explore/fly.js), as the old story ending did
const FLY = { railway: "rail_ns", mekong: "mekong", thanglong: "red" };
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const smooth = (k) => k * k * (3 - 2 * k);
const ICON = { fly: "✈", history: "🏯", hazard: "🌀", occasion: "🏮", economy: "📈", borders: "🗺" };

export function installJourneys(app, S) {
  const M = app.motion, cam = app.cam;
  let list = [], byId = new Map();
  let stops = [];
  const refresh = () => {
    list = buildJourneys({ chapters: S.chapters(), stops, frames: app.borders?.data?.frames || null });
    byId = new Map(list.map((j) => [j.id, j]));
  };
  // the tour stops: once from what has loaded (titles for the library), again with the lens values when "fly" plays
  const loadStops = () => { const D = app.data; stops = buildStops({ cities: D.cities, wonders: D.wonders, places: D.places, world: app.w.raw, lenses: D.lenses, grid: app.w.grid }); };
  loadStops();
  refresh();
  S.onRebuild(refresh);

  /** Load what a journey's shots read, rebuild, and return it (null if it has nothing to show). */
  async function prepare(id) {
    if (id === "fly") {
      await Promise.all([app.loadData("wonders"), app.loadData("places"), ...["temperature", "crop_rice"].map((l) => app.lensValues?.(l))].map((p) => Promise.resolve(p).catch(() => null)));
      loadStops();
    } else if (id === "borders") {
      // ext/borders installs after this one: a link that opens the borders journey on load waits for it
      for (let i = 0; !app.borders && i < 200; i++) await new Promise((r) => setTimeout(r, 50));
      await app.borders?.load?.();
    }
    else if (byId.has(id)) {
      await S.ensure(id);
      refresh();
      // the steps' themes load now, not mid-film (each would put up a "loading…" toast over the map)
      const steps = (byId.get(id)?.shots || []).map((s) => s.step || {});
      const lenses = new Set(steps.map((s) => s.lens).filter(Boolean));
      const files = new Set(steps.map((s) => (s.replay === "storm" ? "storm_tracks" : s.replay === "merger" ? "merger" : null)).filter(Boolean));
      await Promise.all([...[...lenses].map((l) => app.lensValues?.(l)), ...[...files].map((f) => app.loadData(f))].map((p) => Promise.resolve(p).catch(() => null)));
    }
    refresh();
    const j = byId.get(id);
    return j?.shots.length ? j : null;
  }

  // --- the library (a modal dialog) -------------------------------------------------------------------------------
  const lib = document.createElement("div");
  lib.className = "jr-lib-bg";
  lib.hidden = true;
  lib.innerHTML = `<div class="panel jr-lib" role="dialog" aria-modal="true" aria-labelledby="jr-lib-h" tabindex="-1">
    <div class="jr-lib-head"><h2 id="jr-lib-h"><span aria-hidden="true">🎬</span> ${esc(t("Journeys"))}</h2>
      <button type="button" class="icon-btn jr-lib-x" aria-label="${esc(t("Close"))}" title="${esc(t("Close (Esc)"))}">✕</button></div>
    <div class="jr-lib-tools"><input type="search" class="jr-q" placeholder="${esc(t("Search journeys"))}" aria-label="${esc(t("Search journeys"))}" autocomplete="off">
      <div class="jr-cats" role="group" aria-label="${esc(t("Category"))}"><button type="button" class="jr-cat" data-cat="" aria-pressed="true">${esc(t("All"))}</button>${CATS.map(([id, l]) => `<button type="button" class="jr-cat" data-cat="${id}" aria-pressed="false"><span aria-hidden="true">${ICON[id]}</span> ${esc(t(l))}</button>`).join("")}</div></div>
    <div class="jr-grid"></div>
    <p class="jr-foot">${esc(t("Every figure comes from this map's data or the source named on its card. Each journey lasts about a minute; you can pause, scrub or skip."))}</p></div>`;
  document.body.appendChild(lib);
  const libBox = lib.querySelector(".jr-lib"), grid = lib.querySelector(".jr-grid"), qIn = lib.querySelector(".jr-q");
  let cat = "", libOpener = null;
  const catName = (id) => t(CATS.find((c) => c[0] === id)?.[1] || id);
  const byNext = (a, b) => (b.soon - a.soon) || String(a.next || "9").localeCompare(String(b.next || "9"));
  function cardHtml(j) {
    const tm = j.shots.length ? timing(j.shots) : null;
    const when = j.next ? `<em class="jr-when${j.soon ? " is-soon" : ""}">${esc(t(j.soon ? "Coming up: {date}" : "Next: {date}", { date: fmtDate(j.next) }))}</em>` : "";
    const img = previews.get(j.id);
    return `<button type="button" class="jr-card-btn${j.soon ? " is-soon" : ""}" data-j="${esc(j.id)}">
      <span class="jr-thumb" data-j="${esc(j.id)}">${img ? `<img src="${img}" alt="" width="${PREVIEW_W}" height="${PREVIEW_H}">` : `<span class="jr-ph" aria-hidden="true">${ICON[j.cat]}</span>`}
        ${tm ? `<span class="jr-dur">${esc(clock(tm.total))}</span>` : ""}</span>
      <span class="jr-meta"><span class="jr-tag">${ICON[j.cat]} ${esc(catName(j.cat))}</span>${when}</span>
      <b>${esc(j.title)}</b><span class="jr-blurb">${esc(j.blurb)}</span></button>`;
  }
  function renderGrid() {
    const q = qIn.value.trim();
    const got = filter(list, q, cat);
    if (!got.length) { grid.innerHTML = `<p class="jr-none">${esc(t("No journey matches."))}</p>`; return; }
    if (q || cat) grid.innerHTML = `<div class="jr-cards">${got.map(cardHtml).join("")}</div>`;
    else grid.innerHTML = CATS.map(([id]) => {
      const js = got.filter((j) => j.cat === id);
      if (id === "occasion") js.sort(byNext);
      return js.length ? `<h3>${ICON[id]} ${esc(catName(id))}</h3><div class="jr-cards">${js.map(cardHtml).join("")}</div>` : "";
    }).join("");
    watchThumbs();
  }
  function openLibrary() {
    if (!lib.hidden) return;
    refresh();
    libOpener = document.activeElement;
    lib.hidden = false;
    renderGrid();
    (grid.querySelector(".jr-card-btn") || qIn).focus({ preventScroll: true });
    // the borders' shots (and so its length and preview) once its file is in
    if (!app.borders?.data) app.borders?.load?.().then((d) => { if (d && !lib.hidden) { refresh(); const f = document.activeElement?.dataset?.j; renderGrid(); if (f) grid.querySelector(`.jr-card-btn[data-j="${CSS.escape(f)}"]`)?.focus({ preventScroll: true }); } });
  }
  function closeLibrary(back = true) {
    if (lib.hidden) return;
    lib.hidden = true;
    io?.disconnect();
    queue.length = 0;
    if (back && libOpener?.isConnected) libOpener.focus();
  }
  lib.addEventListener("click", (e) => {
    if (e.target === lib || e.target.closest(".jr-lib-x")) return closeLibrary();
    const c = e.target.closest(".jr-cat");
    if (c) { cat = c.dataset.cat; lib.querySelectorAll(".jr-cat").forEach((b) => b.setAttribute("aria-pressed", String(b === c))); return renderGrid(); }
    const b = e.target.closest(".jr-card-btn");
    if (!b) return;
    closeLibrary(false);
    if (app.mode !== MODE && libOpener?.isConnected && libOpener !== document.body) opener = libOpener;
    open(b.dataset.j);
  });
  qIn.addEventListener("input", renderGrid);
  const focusables = (root) => [...root.querySelectorAll("button, input, a[href], [tabindex]:not([tabindex='-1'])")].filter((e) => !e.disabled && !e.hidden && e.getClientRects().length);
  lib.addEventListener("keydown", (e) => {
    e.stopPropagation(); // no map shortcuts behind the dialog
    if (e.key === "Escape") { e.preventDefault(); closeLibrary(); return; }
    if (e.key !== "Tab") return;
    const f = focusables(libBox), first = f[0], last = f.at(-1);
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  // --- previews: drawn once from the map at the journey's key frame (terrain, the borders of the day), cached ---------
  const previews = new Map();
  const pkey = (j) => `vnciv-jprev:${PREVIEW_V}:${lang}:${j.id}:${j.shots.length}`;
  const queue = [];
  let io = null, busy = false;
  function watchThumbs() {
    io?.disconnect();
    io = typeof IntersectionObserver === "function" ? new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) { io.unobserve(e.target); want(e.target.dataset.j); }
    }, { root: grid, rootMargin: "120px" }) : null;
    grid.querySelectorAll(".jr-thumb").forEach((el) => (io ? io.observe(el) : want(el.dataset.j)));
  }
  function want(id) {
    const j = byId.get(id);
    if (!j?.shots.length || previews.has(id)) return;
    try { const v = localStorage.getItem(pkey(j)); if (v) { previews.set(id, v); return setThumb(id, v); } } catch { /* storage blocked */ }
    if (!queue.includes(id)) queue.push(id);
    pump1();
  }
  function pump1() {
    if (busy || !queue.length || lib.hidden) return;
    busy = true;
    (window.requestIdleCallback || ((f) => setTimeout(f, 40)))(() => {
      busy = false;
      const id = queue.shift(), j = byId.get(id);
      if (j && !previews.has(id)) {
        try {
          const url = drawPreview(j);
          previews.set(id, url);
          try { localStorage.setItem(pkey(j), url); } catch { /* full or blocked: kept for this visit */ }
          setThumb(id, url);
        } catch (err) { console.warn("journey preview", err); }
      }
      pump1();
    });
  }
  function setThumb(id, url) {
    const el = grid.querySelector(`.jr-thumb[data-j="${CSS.escape(id)}"]`);
    if (!el) return;
    el.querySelector(".jr-ph")?.replaceWith(Object.assign(new Image(PREVIEW_W, PREVIEW_H), { src: url, alt: "" }));
  }
  function drawPreview(j) {
    // the key frame: Hạ Long for the flight, the whole country for the borders, else the middle shot
    const k = j.id === "fly" ? Math.min(2, j.shots.length - 1) : j.kind === "borders" ? 0 : Math.floor(j.shots.length / 2);
    const key = keyFor(j, k, { x0: 0, y0: 0, x1: PREVIEW_W, y1: PREVIEW_H }, PREVIEW_W / cam.w);
    const cv = document.createElement("canvas");
    cv.width = PREVIEW_W * 1.5; cv.height = PREVIEW_H * 1.5; // (~25 kB a JPEG: the 23 fit in localStorage beside the rest)
    const st = { ...app.state, lens: null, highlight: null, selectedCity: null, selectedState: null, showResources: false };
    renderToCanvas(cv, cam, app.w, st, app.data.nation, { dpr: 1.5, scale: key.s, x: key.x, y: key.y, app, banners: true,
      staticLayers: app.staticLayers().filter((l) => l.snapshot !== false) });
    return cv.toDataURL("image/jpeg", 0.72);
  }

  // --- camera keys: {x, y, s} framing a shot in the map area left above the card ---------------------------------------
  function area() {
    const a = app.visibleArea?.() || { x0: 0, y0: 50, x1: cam.w, y1: cam.h };
    let y1 = a.y1;
    const r = !card.hidden && card.getBoundingClientRect();
    if (r && r.height) y1 = Math.min(y1, r.top - 8);
    if (y1 - a.y0 < 120) y1 = a.y0 + 120;
    return { x0: a.x0, y0: a.y0, x1: a.x1, y1 };
  }
  const homeBox = () => app.highlightBounds({ states: new Set(app.data.states.map((_, i) => i)) });
  /** The key that frames shot k of j in area A (screen px); ks: the target's width over the screen's (a preview). */
  function keyFor(j, k, A, ks = 1) {
    const s0 = j.shots[k], aw = A.x1 - A.x0, ah = A.y1 - A.y0, fs = (cam.fitScale || cam.scale) * ks;
    const fit = (b, pad = 0.12, maxZ = 3.4) => {
      const bw = Math.max(b.x1 - b.x0, 1), bh = Math.max(b.y1 - b.y0, 1);
      const s = Math.min(aw / (bw * (1 + 2 * pad)), ah / (bh * (1 + 2 * pad)), fs * 2 ** maxZ);
      return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, s };
    };
    if (s0.frame != null) {
      const hb = homeBox();
      const b = s0.frame > 0 ? app.borders?.diffBox?.(s0.frame - 1, s0.frame) : null;
      if (!b) return fit(hb, 0.04);
      // at least a third of the land's height around the change (Côn Đảo alone would fill the screen)
      const m = Math.max(0, ((hb.y1 - hb.y0) / 3 - (b.y1 - b.y0)) / 2), mx = Math.max(0, ((hb.y1 - hb.y0) / 3 - (b.x1 - b.x0)) / 2);
      return fit({ x0: b.x0 - mx, y0: b.y0 - m, x1: b.x1 + mx, y1: b.y1 + m }, 0.1, 2.5);
    }
    const ids = (s0.fit || []).map((a) => stateIndex(app.w, a)).filter((i) => i >= 0);
    const bb = ids.length ? app.highlightBounds({ states: new Set(ids) }) : null;
    if (bb) return fit(bb);
    if (s0.cam?.x != null) {
      // z: log2 of the zoom over the home view (the fit scale of the screen); a preview scales it to its own width
      return { x: s0.cam.x, y: s0.cam.y, s: Math.min(fs * 2 ** s0.cam.z, (cam.maxScale || Infinity) * ks) };
    }
    return fit(homeBox(), 0.04);
  }
  function place(k) {
    const A = area(), vx = (A.x0 + A.x1) / 2, vy = (A.y0 + A.y1) / 2;
    cam.stop?.();
    cam.scale = k.s;
    cam.x = k.x - (vx - cam.w / 2) / k.s;
    cam.y = k.y - (vy - cam.h / 2) / k.s;
  }
  function here() {
    const A = area(), vx = (A.x0 + A.x1) / 2, vy = (A.y0 + A.y1) / 2, s = cam.scale;
    return { x: cam.x + (vx - cam.w / 2) / s, y: cam.y + (vy - cam.h / 2) / s, s };
  }

  // --- the player card ------------------------------------------------------------------------------------------------
  const card = document.createElement("div");
  card.className = "panel jr-card";
  card.hidden = true;
  card.tabIndex = -1;
  card.setAttribute("role", "region");
  card.setAttribute("aria-label", t("Journeys"));
  card.innerHTML = `<input type="range" class="jr-scrub" min="0" max="1000" step="1" value="0" aria-label="${esc(t("Position in the journey"))}">
    <div class="jr-head"><span class="jr-kick"></span><span class="jr-time" aria-hidden="true"></span>
      <button type="button" class="icon-btn jr-x" aria-label="${esc(t("Close the journey (Esc)"))}" title="${esc(t("Close (Esc)"))}">✕</button></div>
    <div class="jr-body" aria-live="polite" aria-atomic="true"></div>
    <ol class="jr-list" hidden></ol>
    <div class="jr-ctl"><button type="button" class="tl-btn jr-prev" aria-label="${esc(t("Previous (←)"))}" title="${esc(t("Previous (←)"))}">⏮</button>
      <button type="button" class="tl-btn jr-play"></button>
      <button type="button" class="tl-btn jr-next" aria-label="${esc(t("Next (→)"))}" title="${esc(t("Next (→)"))}">⏭</button>
      <button type="button" class="tl-btn jr-chap" aria-expanded="false"><span aria-hidden="true">☰</span> <span class="lbl">${esc(t("Chapters"))}</span></button>
      <button type="button" class="tl-btn jr-snd" aria-pressed="false" aria-label="${esc(t("Soundtrack"))}" title="${esc(t("Soundtrack (off by default)"))}">🔈</button>
      <span class="jr-hour"></span></div>`;
  document.body.appendChild(card);
  const q = (s) => card.querySelector(s);
  const scrub = q(".jr-scrub"), kickEl = q(".jr-kick"), timeEl = q(".jr-time"), bodyEl = q(".jr-body"), listEl = q(".jr-list"),
    prevBtn = q(".jr-prev"), playBtn = q(".jr-play"), nextBtn = q(".jr-next"), chapBtn = q(".jr-chap"), sndBtn = q(".jr-snd"), hourEl = q(".jr-hour");
  app.layout?.add?.({ id: "journey", el: card, slot: "bc", order: 0, kind: "fixed", minW: 260 });

  // --- player state ---------------------------------------------------------------------------------------------------
  // P = {j, tm, k (shot applied), t (ms), playing, slides, ended, shown (card revealed for k), keys: Map, start, path}
  let P = null, saved = null, opener = null, monthSet = false;
  let timer = 0, raf = 0, last = 0;
  const track = createTrack();
  let sound = false;

  // what each shot shows on the map, on this clock (stage.js): the subject, the event, the caption
  // (a lazy chunk: ~7 kB gzip loaded with the first journey opened, not at startup; a no-op stage until then)
  let stage = { shot() {}, time: () => 0, clear() {} }, stageP = null;
  const loadStage = () => (stageP ||= import("./stage.js").then((m) => { stage = m.createStage(app, { area }); }, (err) => { stageP = null; console.warn("journeys: stage", err); }));
  // the card's facts follow the beats: the first with the focus, the second with the consequence
  const syncFacts = (beat) => { if (bodyEl.dataset.beat !== String(beat)) bodyEl.dataset.beat = String(beat); };

  const toggleIds = () => new Set(S.chapters().flatMap((c) => c.steps.flatMap((s) => s.layers)));
  function remember() {
    const on = new Map(app.ui.mapToggles?.().map((x) => [x.id, x.on]) || []);
    saved = { lens: app.state.lens?.id || null, year: app.timeline?.year ?? null, layers: [...toggleIds()].map((id) => [id, !!on.get(id)]) };
  }
  function restore() {
    const s = saved;
    saved = null;
    app.timeline?.replay?.close?.();
    app.borders?.clear?.();
    if (monthSet) { app.explore?.seasons?.thisMonth(); monthSet = false; }
    app.daynight?.preview?.(null);
    if (!s) return;
    for (const [id, v] of s.layers) app.ui.setMapToggle?.(id, v);
    app.setLens(s.lens);
    app.timeline?.setYear(s.year);
    app.setHighlight(null);
  }
  function storyTime(j) {
    const h = hourOf(j), d = /^\d{4}-\d\d-\d\d$/.test(j.next || "") ? j.next : new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
    const [y, m, dd] = d.split("-").map(Number);
    return Date.UTC(y, m - 1, dd, 0, Math.round(h * 60) - 7 * 60);
  }
  const hhmm = (h) => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;

  /** Open journey id (at shot `at`, or at a borders frame id / year); still: paused, as a slide (video frames). */
  async function open(id, { at = 0, frame = null, fromHash = false, still = false } = {}) {
    if (id === "split" || id === "pair") return app.analysis?.legacy?.(id);
    if (!byId.has(id)) return false;
    closeLibrary(false);
    const [j] = await Promise.all([prepare(id), loadStage()]);
    if (!j) return false;
    if (frame != null && id === "borders") at = Math.max(0, app.borders.resolve(frame));
    const k0 = Math.max(0, Math.min(j.shots.length - 1, at | 0));
    if (P?.j.id === id) { if (still) { P.playing = false; P.slides = true; } goShot(k0); return true; }
    if (!saved) remember();
    if (app.mode !== MODE) {
      if (!fromHash && !opener) opener = document.activeElement !== document.body ? document.activeElement : null;
      app.setMode(MODE, { journey: id });
    } else stopClock();
    // a different journey replaces this one: put back what the last one changed, keep the first "saved"
    if (P) { app.borders?.clear?.(); app.timeline?.replay?.close?.(); }
    P = { j, tm: timing(j.shots), k: -1, t: 0, playing: false, slides: still || !M.enabled, ended: false, shown: false, keys: new Map(), start: here(), path: null };
    if (j.kind !== "chapter") app.setLens(null); // the flight and the borders read on the terrain
    if (app.daynight?.on) app.daynight.preview(storyTime(j));
    hourEl.textContent = app.daynight?.on ? t("{time}, illustrative hour", { time: hhmm(hourOf(j)) }) : "";
    document.body.classList.add("jr-on");
    document.body.classList.toggle("jr-plain", j.kind !== "chapter");
    card.hidden = false;
    listEl.hidden = true; chapBtn.setAttribute("aria-expanded", "false");
    listEl.innerHTML = j.shots.map((s, i) => `<li><button type="button" class="jr-li" data-k="${i}">${esc(s.title)}</button></li>`).join("");
    app.emit?.("tour"); // the timeline closes its card and a replay
    app.hash.flush?.();
    app.layout?.schedule?.();
    P.start = here(); // (after the card took its place: the area above it)
    if (P.slides) goShot(k0);
    else { P.t = P.tm.starts[k0]; P.playing = true; frameAt(P.t); kick(); }
    renderCtl();
    if (!fromHash || !document.activeElement || document.activeElement === document.body) card.focus({ preventScroll: true });
    app.hash.update?.(true);
    return true;
  }
  function close() { if (app.mode === MODE) app.setMode(null); }

  // Esc: the chapter list first, then the journey (ext/tour registered the same way; the mode's own Esc did not fire
  // with the focus on the card)
  app.ui.esc?.register?.({ id: "journey", el: card, isOpen: () => !!P, close: () => (listEl.hidden ? close() : toggleList(false)) });
  app.registerMode(MODE, {
    enter() {},
    exit() {
      const hadFocus = card.contains(document.activeElement);
      stopClock();
      if (sound) track.stop();
      P = null;
      stage.clear();
      restore();
      card.hidden = true;
      document.body.classList.remove("jr-on", "jr-plain");
      const lost = !document.activeElement || document.activeElement === document.body || card.contains(document.activeElement);
      if (hadFocus || lost) (opener?.isConnected && opener.getClientRects().length ? opener : btn)?.focus?.({ preventScroll: true });
      opener = null;
      app.hash.update?.();
      app.requestDraw();
    },
    onEscape() {
      if (!listEl.hidden) { toggleList(false); return true; }
      return false; // the mode ends (exit puts everything back)
    },
  });

  // --- a shot: the map state (theme, year, layers, replay, borders frame), the card ------------------------------------
  function applyShot(k) {
    const j = P.j, s = j.shots[k], prev = P.k;
    P.k = k; P.shown = false; P.path = null; heldReplay = false;
    if (j.kind === "chapter") applyStep(s.step);
    else if (j.kind === "borders") app.borders.apply(s.frame, { animate: prev === s.frame - 1 });
    stage.shot(j, k);
    if (sound) track.step(k);
    kickEl.textContent = `${j.title} · ${t("{n} of {m}", { n: k + 1, m: j.shots.length })}`;
    listEl.querySelectorAll(".jr-li").forEach((b, i) => b.toggleAttribute("aria-current", i === k));
    bodyEl.classList.add("dim");
    renderShot(s);
    renderCtl();
  }
  function applyStep(s) {
    app.timeline?.replay?.close();
    const on = new Set(s.layers);
    for (const id of toggleIds()) app.ui.setMapToggle?.(id, on.has(id));
    app.setLens(s.lens);
    // the storm and the merger play on this clock (stage.js), not as the timeline's own replays
    app.timeline?.setYear(s.year, { noReplay: true });
    app.setHighlight(null); // the subject's glow and the dimming are the stage's
    if (s.replay === "growth" || s.replay === "forest") clickWhenThere(s.replay === "growth" ? ".lv-card .lv-play" : "#turn .tl-fplay:not([hidden])");
    if (s.month && app.explore?.seasons) { app.explore.seasons.setMonth(null, s.month); monthSet = true; }
  }
  // ext/living's growth ▶ and ext/timeline's forest ▶ (their own buttons, shown once their data has loaded): a few tries,
  // only while the shot that asked is still on
  function clickWhenThere(sel, n = 20, k = P?.k, j = P?.j) {
    if (!P || P.k !== k || P.j !== j) return;
    const b = document.querySelector(sel);
    if (b && !/Stop|Dừng/.test(b.textContent)) return void b.click();
    if (!b && n > 0) setTimeout(() => clickWhenThere(sel, n - 1, k, j), 150);
  }
  function renderShot(s) {
    const cite = (s.cite || []).map((c) => (c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.label)}</a>` : esc(c.label))).join(" · ");
    bodyEl.innerHTML = `<h3 class="jr-title">${esc(s.title)}</h3>${s.slogan ? `<p class="jr-slogan">${esc(s.slogan)}</p>` : ""}
      <ul class="jr-facts">${s.facts.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>
      ${cite ? `<p class="jr-cite">${esc(t("Source"))}: ${cite}</p>` : ""}`;
  }
  function reveal() {
    if (!P || P.shown) return;
    P.shown = true;
    bodyEl.classList.remove("dim");
  }

  // --- the clock -----------------------------------------------------------------------------------------------------
  function keyOf(k) {
    if (!P.keys.has(k)) P.keys.set(k, keyFor(P.j, k, area()));
    return P.keys.get(k);
  }
  function frameAt(ms) {
    const { k, local } = locate(P.tm, ms);
    if (k !== P.k) applyShot(k);
    const b = keyOf(k), dur = P.tm.durs[k];
    if (!P.path) {
      const a = k > 0 ? keyOf(k - 1) : P.start;
      const path = zoomPath(a.x, a.y, cam.w / a.s, b.x, b.y, cam.w / b.s);
      P.path = { path, fly: flyMs(path.S, dur) };
    }
    const { path, fly } = P.path;
    if (local < fly) { const [x, y, vw] = path(easeInOut(local / fly)); place({ x, y, s: cam.w / vw }); }
    else place({ x: b.x, y: b.y, s: b.s * (1 + 0.06 * smooth(Math.min(1, (local - fly) / Math.max(1, dur - fly)))) });
    if (local > fly * 0.7) reveal();
    syncFacts(stage.time(local, dur, fly));
    progress(ms);
  }
  function progress(ms) {
    if (document.activeElement !== scrub) scrub.value = String(Math.round((1000 * ms) / P.tm.total));
    timeEl.textContent = `${clock(ms)} / ${clock(P.tm.total)}`;
  }
  const running = () => !!P?.playing && !P.slides && M.enabled && !M.idle && !document.hidden;
  // A storm or merger replay (ext/timeline) has its own clock: it holds while the journey does (its bar's ❚❚ / ▶,
  // the bar itself hidden under the card), so an unfocused window draws nothing.
  let heldReplay = false;
  function holdReplay(on) {
    const b = document.querySelector(".rp-bar .rp-pause");
    if (on === heldReplay || !b || b.hidden && on) { if (!on) heldReplay = false; return; }
    const isPaused = b.textContent.trim() === "▶";
    if (on && !isPaused) { b.click(); heldReplay = true; } else if (!on) { if (isPaused) b.click(); heldReplay = false; }
  }
  function kick() { if (!timer && !raf && running()) { last = 0; holdReplay(false); pump(); } }
  function pump() {
    timer = 0;
    if (!running()) { last = 0; holdReplay(true); return; }
    raf = requestAnimationFrame(tick); // queued before the map's own frame: the camera is placed before it draws
    app.requestDraw();
  }
  function tick(now) {
    raf = 0;
    if (!running()) { last = 0; holdReplay(true); return; }
    P.t += last ? Math.min(100, now - last) : 0;
    last = now;
    if (P.t >= P.tm.total) { frameAt(P.tm.total); return end(); }
    frameAt(P.t);
    app.requestDraw();
    timer = setTimeout(pump, Math.max(0, GAP - 12 - (performance.now() - now)));
  }
  function stopClock() { clearTimeout(timer); timer = 0; if (raf) cancelAnimationFrame(raf); raf = 0; last = 0; if (P?.playing === false) holdReplay(true); }
  addEventListener("focus", kick);
  document.addEventListener("visibilitychange", kick);
  addEventListener("pointerdown", () => setTimeout(kick, 0), true);
  M.on?.("change", (on) => {
    if (!P) return;
    if (!on && !document.hidden) { stopClock(); P.slides = true; P.playing = false; if (!P.ended) goShot(Math.max(0, P.k)); renderCtl(); }
    else kick();
  });
  // the card moved or changed height (a layout pass): the map area above it changed, so do the keys
  let lastTop = -1;
  app.on?.("layout", () => {
    if (!P || card.hidden) return;
    const top = Math.round(card.getBoundingClientRect().top);
    if (top === lastTop) return;
    lastTop = top;
    P.keys.clear(); P.path = null;
    if (!P.ended && !running()) { if (P.slides) goShot(Math.max(0, P.k)); else seek(P.t); }
  });
  addEventListener("resize", () => {
    if (!P) return;
    P.keys.clear(); P.path = null;
    if (!P.ended && !running()) { if (P.slides) goShot(Math.max(0, P.k)); else seek(P.t); }
  });

  function play() {
    if (!P || !M.enabled) return;
    // a slide (a link opened still, after a video) plays on from here, past its flight
    if (P.slides) { P.slides = false; P.path = null; if (!P.ended && P.k >= 0) P.t = P.tm.starts[P.k] + P.tm.durs[P.k] * 0.45; }
    if (P.ended) { P.ended = false; P.t = 0; P.k = -1; }
    P.playing = true;
    if (sound) track.start();
    renderCtl(); kick();
  }
  function pause() {
    if (!P) return;
    P.playing = false;
    stopClock();
    if (sound) track.stop();
    renderCtl();
  }
  function goShot(k) {
    if (!P) return;
    k = Math.max(0, Math.min(P.j.shots.length - 1, k));
    P.ended = false;
    if (P.slides) {
      stopClock();
      if (k !== P.k) applyShot(k); else renderShot(P.j.shots[k]);
      P.t = P.tm.starts[k];
      place(keyOf(k));
      reveal();
      syncFacts(stage.time(0, 1, 0, true));
      progress(P.tm.starts[k] + P.tm.durs[k]);
      renderCtl();
      app.requestDraw();
      app.hash.update?.(true);
      return;
    }
    seek(P.tm.starts[k]);
    if (!P.playing) play();
  }
  function seek(ms) {
    if (!P) return;
    P.ended = false;
    P.t = Math.max(0, Math.min(P.tm.total - 1, ms));
    frameAt(P.t);
    renderCtl();
    app.requestDraw();
  }
  const next = () => { if (!P) return; if (P.k >= P.j.shots.length - 1) return P.slides || !P.playing ? end() : seek(P.tm.total - 1); goShot(P.k + 1); };
  const prev = () => { if (!P) return; if (P.ended) return goShot(P.j.shots.length - 1); goShot(P.k - (!P.slides && P.t - P.tm.starts[P.k] > 2500 ? 0 : 1)); };

  function renderCtl() {
    if (!P) return;
    const f = document.activeElement;
    playBtn.hidden = P.slides && !M.enabled;
    const l = P.ended ? t("Play again") : P.playing ? t("Pause") : t("Play");
    playBtn.textContent = P.ended ? "↺" : P.playing ? "❚❚" : "▶";
    playBtn.title = `${l} (Space)`; playBtn.setAttribute("aria-label", l);
    prevBtn.disabled = P.k <= 0 && !P.ended && (P.slides || P.t - (P.tm.starts[0] || 0) < 2500);
    nextBtn.disabled = P.ended;
    scrub.disabled = P.slides && !M.enabled;
    if ([prevBtn, playBtn, nextBtn].includes(f) && (f.disabled || f.hidden)) (P.ended ? card.querySelector(".jr-end button") || playBtn : nextBtn.disabled ? prevBtn : nextBtn).focus();
  }

  // --- the end: play on in the game, a 15-second video, again, other journeys ----------------------------------------
  let manifest = null;
  async function scene(j) {
    // the journey's place: its last shot that frames somewhere (not the whole country) → the nearest role-play scene
    let at = null;
    for (let k = j.shots.length - 1; k >= 0 && !at; k--) {
      const s = j.shots[k];
      if (s.cam?.x != null || s.fit?.length) { const key = keyFor(j, k, area()); at = key; }
    }
    if (!at || !app.game) return null;
    try { manifest ||= await fetch(new URL("data/game/manifest.json", document.baseURI)).then((r) => (r.ok ? r.json() : null)); } catch { manifest = null; }
    let best = null, bd = Infinity;
    for (const c of manifest?.cities || []) {
      if (!c.map) continue;
      const d = (c.map.x - at.x) ** 2 + (c.map.y - at.y) ** 2;
      if (d < bd) { bd = d; best = c; }
    }
    return best ? { id: best.id, name: (lang === "en" && best.name_en) || best.name } : null;
  }
  function end() {
    stopClock();
    if (!P) return;
    P.playing = false; P.ended = true;
    if (sound) track.stop();
    stage.clear();
    const j = P.j;
    progress(P.tm.total);
    bodyEl.classList.remove("dim");
    bodyEl.innerHTML = `<h3 class="jr-title">${esc(t("End of the journey"))}</h3>
      <div class="jr-end">${app.game ? `<button type="button" class="btn jr-go jr-game" data-act="game"><span><span aria-hidden="true">🎮</span> ${esc(t("Play on in Role-play"))}</span><small class="jr-sub"></small></button>` : ""}
        ${extraHtml(j)}
        <button type="button" class="btn" data-act="again">↺ ${esc(t("Watch again"))}</button>
        <button type="button" class="btn" data-act="library">☰ ${esc(t("Other journeys"))}</button></div>`;
    renderCtl();
    (bodyEl.querySelector(".jr-game") || bodyEl.querySelector(".jr-end button"))?.focus({ preventScroll: true });
    if (app.game) scene(j).then((sc) => {
      const sub = P?.j === j && bodyEl.querySelector(".jr-game .jr-sub");
      if (sub) sub.textContent = sc ? t("from where you are, a trip to {place} suggested", { place: sc.name }) : t("from where you are");
    });
    app.hash.update?.(true);
  }
  // the old chapter endings: the route's fly-along, the 1976 borders (no Season calendar or video button: the Map
  // panel and Share & download are their one openers; the video dialog picks the journey on screen)
  function extraHtml(j) {
    if (FLY[j.id]) return `<button type="button" class="btn" data-act="fly"><span aria-hidden="true">✈</span> ${esc(t("Fly along the route"))}</button>`;
    if (j.id === "thongnhat") return `<button type="button" class="btn" data-act="borders"><span aria-hidden="true">🗺</span> ${esc(t("See the 1976 boundaries"))}</button>`;
    return "";
  }
  async function act(a, el) {
    const j = P?.j;
    if (!j) return;
    if (a === "game") {
      el.disabled = true;
      const sc = await scene(j);
      close();
      app.game?.open(sc ? { city: sc.id } : {});
    } else if (a === "again") { if (P.slides) goShot(0); else { P.ended = false; P.t = 0; P.k = -1; play(); } }
    else if (a === "library") { close(); openLibrary(); }
    else if (a === "fly") { close(); app.explore?.fly(FLY[j.id]); }
    else if (a === "borders") open("borders", { frame: "1976" });
  }

  // --- controls -------------------------------------------------------------------------------------------------------
  function toggleList(v = listEl.hidden) {
    listEl.hidden = !v;
    chapBtn.setAttribute("aria-expanded", String(v));
    if (v) listEl.querySelector("[aria-current]")?.focus({ preventScroll: true }) || listEl.querySelector(".jr-li")?.focus({ preventScroll: true });
    app.layout?.schedule?.();
  }
  card.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || !P) return;
    if (b.classList.contains("jr-x")) close();
    else if (b === playBtn) (P.ended ? act("again") : P.playing ? pause() : play());
    else if (b === nextBtn) next();
    else if (b === prevBtn) prev();
    else if (b === chapBtn) toggleList();
    else if (b === sndBtn) {
      sound = !sound;
      sndBtn.setAttribute("aria-pressed", String(sound));
      sndBtn.textContent = sound ? "🔊" : "🔈";
      if (sound && (P.playing || P.slides)) { track.start(); track.step(Math.max(0, P.k)); } else track.stop();
    } else if (b.classList.contains("jr-li")) { toggleList(false); goShot(+b.dataset.k); card.focus({ preventScroll: true }); }
    else if (b.dataset.act) act(b.dataset.act, b);
  });
  let wasPlaying = false;
  scrub.addEventListener("pointerdown", () => { wasPlaying = !!P?.playing; if (wasPlaying) pause(); });
  scrub.addEventListener("input", () => { if (!P) return; if (P.playing) { wasPlaying = true; pause(); } seek((+scrub.value / 1000) * P.tm.total); });
  scrub.addEventListener("change", () => { if (wasPlaying) { wasPlaying = false; play(); } });
  // Space plays / pauses, ← → step (capture: before main.js pans the map with the arrows)
  addEventListener("keydown", (e) => {
    if (!P || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || !lib.hidden) return;
    const a = document.activeElement;
    if (!(a === document.body || a == null || card.contains(a)) || /^(INPUT|SELECT|TEXTAREA)$/.test(a?.tagName || "")) return;
    if (e.key === " " && a?.tagName !== "BUTTON") { e.preventDefault(); P.ended ? act("again") : P.playing ? pause() : play(); }
    else if (e.key === "ArrowRight") { e.preventDefault(); next(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); prev(); }
  }, true);
  // grabbing the map pauses (the camera is the reader's), ▶ resumes
  document.getElementById("map")?.addEventListener("pointerdown", () => { if (P?.playing) pause(); });

  // --- entry --------------------------------------------------------------------------------------------------------
  const btn = app.ui.addTopButton({ id: "btn-journeys", icon: "🎬", label: t("Journeys"), title: t("Journeys: one-minute films of the map, its history and its data"),
    onClick: () => (app.mode === MODE ? close() : openLibrary()) });
  btn?.setAttribute("aria-haspopup", "dialog");
  app.on("mode", ({ name }) => btn?.setAttribute("aria-pressed", String(name === MODE)));

  // --- hash: journey=<id>&js=<shot>; the old keys open the same place -------------------------------------------------
  const shotOf = (key) => { const n = parseInt(app.hash.value(key) || "1", 10); return Number.isFinite(n) ? n - 1 : 0; };
  app.hash.register("journey", {
    get: () => P?.j.id || null,
    set(v) { if (!v) { if (app.mode === MODE) close(); return; } open(v, { at: shotOf("js"), fromHash: true }); },
  });
  app.hash.register("js", { get: () => (P && P.k > 0 ? String(P.k + 1) : null), set() {} });
  app.hash.register("story", { get: () => null, set(v) { if (v) open(v, { at: shotOf("step"), fromHash: true }); } });
  app.hash.register("step", { get: () => null, set() {} });
  app.hash.register("tour", { get: () => null, set(v) { if (v === "1") open("fly", { fromHash: true }); } });
  app.hash.register("borders", { get: () => null, set(v) { if (v) open("borders", { frame: v, fromHash: true }); } });

  injectStyle();
  // the handles the rest of the app uses (command palette, timeline cards, NPC lines, telemetry, video)
  app.journeys = {
    get list() { return list; }, byId: (id) => byId.get(id), open, close, openLibrary, prepare, next, prev, play, pause, seek,
    get current() { return P ? P.j : null; }, get shot() { return P ? P.k : -1; }, get playing() { return !!P?.playing; }, get ended() { return !!P?.ended; },
    get t() { return P ? P.t : 0; }, get total() { return P ? P.tm.total : 0; },
  };
  app.story = {
    get chapters() { return S.chapters(); },
    open: (v) => (v?.kind === "chapter" ? open(v.ch, { at: v.i | 0 }) : openLibrary()),
    close, openPicker: openLibrary,
    get view() { return P?.j.kind === "chapter" ? { kind: "chapter", ch: S.chapters().find((c) => c.id === P.j.id) || { id: P.j.id }, i: P.k } : null; },
  };
}

function injectStyle() {
  if (document.getElementById("jr-style")) return;
  const el = document.createElement("style");
  el.id = "jr-style";
  el.textContent = `
.jr-lib-bg { position: fixed; inset: 0; z-index: 40; background: rgba(4,8,14,.6); display: grid; place-items: center; padding: 16px; }
.jr-lib-bg[hidden], .jr-card[hidden], .jr-card [hidden] { display: none !important; }
.jr-lib { width: min(980px, 100%); max-height: calc(100vh - 32px); max-height: calc(100dvh - 32px); display: flex; flex-direction: column; padding: 12px 14px; box-sizing: border-box; color: var(--ink); font-size: 13px; }
.jr-lib:focus { outline: none; }
.jr-lib-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.jr-lib-head h2 { margin: 0; font: 600 20px var(--serif); color: var(--gold-bright); }
.jr-lib-tools { display: grid; gap: 8px; margin: 10px 0 6px; }
.jr-q { min-height: 34px; padding: 0 10px; border-radius: 6px; border: 1px solid var(--line); background: rgba(0,0,0,.3); color: var(--ink); font: inherit; }
.jr-cats { display: flex; flex-wrap: wrap; gap: 6px; }
.jr-cat { min-height: 30px; padding: 0 10px; border-radius: 15px; border: 1px solid rgba(201,164,92,.45); background: rgba(0,0,0,.2); color: var(--ink); font: inherit; cursor: pointer; }
.jr-cat[aria-pressed=true] { background: rgba(201,164,92,.28); border-color: var(--gold-bright); color: #fff3cf; }
.jr-grid { overflow: auto; min-height: 0; flex: 1; padding: 2px; }
.jr-grid h3 { margin: 12px 0 6px; font: 600 14px var(--serif); color: var(--gold-bright); }
.jr-cards { display: grid; gap: 10px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 210px), 1fr)); }
.jr-card-btn { display: grid; gap: 3px; align-content: start; width: 100%; padding: 0 0 8px; text-align: left; cursor: pointer; font: inherit; color: var(--ink);
  background: rgba(0,0,0,.25); border: 1px solid rgba(201,164,92,.35); border-radius: 8px; overflow: hidden; }
.jr-card-btn:hover, .jr-card-btn:focus-visible { border-color: var(--gold-bright); outline: 2px solid var(--gold-bright); outline-offset: 1px; }
.jr-card-btn.is-soon { border-color: var(--gold-bright); }
.jr-card-btn > b, .jr-card-btn > .jr-blurb, .jr-meta { padding: 0 9px; }
.jr-card-btn > b { font: 600 14px var(--serif); color: var(--gold-bright); }
.jr-blurb { color: var(--ink-dim); font-size: 12px; line-height: 1.35; }
.jr-thumb { position: relative; display: grid; place-items: center; aspect-ratio: 16 / 9; background: #0e2236; }
.jr-thumb img { display: block; width: 100%; height: 100%; object-fit: cover; }
.jr-ph { font-size: 30px; opacity: .6; }
.jr-dur { position: absolute; right: 6px; bottom: 6px; padding: 1px 6px; border-radius: 4px; background: rgba(4,8,14,.75); color: #fff; font-size: 11px; font-variant-numeric: tabular-nums; }
.jr-meta { display: flex; flex-wrap: wrap; gap: 2px 8px; margin-top: 6px; font-size: 11px; color: var(--ink-dim); }
.jr-when { font-style: normal; }
.jr-when.is-soon { color: #f2d27a; font-weight: 600; }
.jr-none, .jr-foot { color: var(--ink-dim); font-size: 12px; }
.jr-foot { margin: 8px 0 0; font-size: 11px; }
.jr-card { position: fixed; left: 50%; transform: translateX(-50%); bottom: 18px; z-index: 22; width: min(600px, calc(100vw - 16px)); max-height: 46vh;
  overflow: auto; padding: 0 12px 9px; box-sizing: border-box; font-size: 13px; color: var(--ink); }
.jr-card:focus { outline: none; }
.jr-scrub { display: block; width: calc(100% + 24px); margin: 0 -12px 6px; height: 14px; accent-color: #c9a45c; cursor: pointer; }
.jr-head { display: flex; align-items: center; gap: 8px; }
.jr-kick { flex: 1; min-width: 0; color: var(--ink-dim); font-size: 11px; letter-spacing: .04em; text-transform: uppercase; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.jr-time { color: var(--ink-dim); font-size: 11px; font-variant-numeric: tabular-nums; }
.jr-body { transition: opacity .45s ease, transform .45s ease; min-height: 64px; }
.jr-body.dim { opacity: 0; transform: translateY(4px); }
.jr-title { margin: 2px 0 4px; font: 600 19px var(--serif); color: var(--gold-bright); }
.jr-slogan { margin: 0 0 4px; font: 600 16px var(--serif); color: #f2d27a; }
.jr-facts { margin: 0; padding-left: 18px; line-height: 1.45; }
.jr-facts li + li { margin-top: 3px; }
.jr-facts li { transition: opacity .4s ease; }
.jr-body[data-beat="0"] .jr-facts li, .jr-body[data-beat="1"] .jr-facts li + li, .jr-body[data-beat="2"] .jr-facts li + li { opacity: .18; }
.jr-cite { margin: 6px 0 0; color: var(--ink-dim); font-size: 11px; line-height: 1.4; }
.jr-cite a { color: var(--gold-bright); }
.jr-list { margin: 6px 0 0; padding: 0 0 0 22px; max-height: 180px; overflow: auto; font-size: 12px; }
.jr-li { background: none; border: 0; padding: 3px 0; color: var(--ink); text-align: left; cursor: pointer; font: inherit; }
.jr-li[aria-current] { color: var(--gold-bright); font-weight: 600; }
.jr-ctl { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-top: 7px; }
.jr-card .tl-btn { background: none; border: 1px solid var(--line); border-radius: 4px; color: var(--gold-bright); cursor: pointer; min-width: 34px; height: 30px; padding: 0 8px; font: inherit; }
.jr-card .tl-btn:hover:not(:disabled) { background: rgba(201,164,92,.15); }
.jr-card .tl-btn:disabled { opacity: .35; cursor: default; }
.jr-hour { margin-left: auto; color: var(--ink-dim); font-size: 10.5px; }
.jr-end { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; }
.jr-end .btn { min-height: 34px; }
.jr-go { border-color: var(--gold-bright); color: #fff3cf; background: linear-gradient(180deg, #8a6c2c, #5a4a24); }
.jr-game { display: inline-grid; justify-items: start; text-align: left; }
.jr-sub { display: block; font-size: 11px; opacity: .85; }
.jr-sub:empty { display: none; }
body.jr-on #minimap-wrap, body.jr-on #btn-minimap, body.jr-on .rp-bar, body.jr-plain #lens-area { display: none !important; }
.no-motion .jr-body, .no-motion .jr-facts li { transition: none; }
@media (max-width: 700px), (max-height: 500px) and (max-width: 1000px) {
  .jr-lib-bg { padding: 0; }
  .jr-lib { width: 100%; max-height: 100vh; max-height: 100dvh; height: 100%; border-radius: 0; }
  .jr-cards { grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
  .jr-blurb { display: none; }
  .jr-card { bottom: 8px; padding: 0 10px 7px; max-height: 42vh; }
  .jr-title { font-size: 16px; }
  .jr-body { min-height: 0; }
  .jr-chap .lbl, .jr-hour { display: none; }
  /* a phone has room for the map and the card only: the legend and the timeline's card wait until the journey ends */
  body.jr-on #legend, body.jr-on .tl-card { display: none !important; }
}`;
  document.head.appendChild(el);
}
