// Explore (phase D, Anh 2026-11-28): four tools in one extension.
//   photos.js   real photos (Wikimedia Commons, free licences only) in ext/hexlife's place card, also after a search
//               pick or a click on a site (everyday places, geography, wonders)
//   measure.js  the "Đường đo / Path" and "Vòng bán kính / Radius" tabs of "Đo & phạm vi / Measure & range"
//   fly.js      "Bay dọc tuyến / Fly along the route" on real lines: the North–South railway, down the Mekong, down the
//               Red River; each is the last step of its story (ext/story), and fly=<id> links still start one
//   seasons.js  "Lịch mùa Việt Nam / Season calendar": a month-by-month panel (seasons.json + living.json); its month
//               drives the Rice seasons layer (ext/living)
// "Đo & phạm vi" (round 16 coherence audit, one tool for one "from here" job): three tabs, Path · Radius · Travel time
// (ext/travel), in the right dock (a bottom sheet on phones). Each tab is its own app mode (measure, radius, travel;
// hash keys measure=… and travel=… unchanged); the radius centre and the travel origin carry over between tabs.
// Entry: the "More" menu's "Đo & phạm vi" (the last tab used), search.
// API: app.explore = {fly(id), journeys, measure(), radius(p), photos, seasons, toolHead(tab)}.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { installPhotos, PHOTO_CSS } from "./photos.js";
import { installMeasure, MEASURE_CSS } from "./measure.js";
import { installFly, FLY_CSS, JOURNEYS } from "./fly.js";
import { installSeasons, SEASONS_CSS } from "./seasons.js";

export const TABS = [["measure", "📏", "Path"], ["radius", "◎", "Radius"], ["travel", "🚗", "Travel time"]];

export function install(app) {
  const st = document.createElement("style");
  st.id = "xp-style";
  st.textContent = PHOTO_CSS + MEASURE_CSS + FLY_CSS + SEASONS_CSS + RANGE_CSS;
  document.head.appendChild(st);

  // --- "Đo & phạm vi": the shared head and tabs, the right dock ------------------------------------------------------
  const tabs = () => TABS.filter(([id]) => app.hasMode?.(id) ?? true);
  let last = "measure";
  /** The tool's head (title, ✕) and tab strip, for the panel of the tab `cur` (measure.js and ext/travel render it). */
  function toolHead(cur) {
    last = cur;
    return `<div class="xp-head"><b>📐 ${esc(t("Measure & range"))}</b>
        <button type="button" class="icon-btn xp-rclose" aria-label="${esc(t("Close (Esc)"))}" title="${esc(t("Close (Esc)"))}">✕</button></div>
      <div class="xp-tabs" role="tablist" aria-label="${esc(t("Measure & range"))}">${tabs().map(([id, ic, name]) => `<button type="button" role="tab" class="xp-tabb" data-tab="${id}"
        aria-selected="${id === cur}" tabindex="${id === cur ? 0 : -1}"><span aria-hidden="true">${ic}</span> ${esc(t(name))}</button>`).join("")}</div>`;
  }
  // the point the radius and the travel tabs share (map units), read from the tab being left
  function here() {
    if (app.mode === "radius" && measure.circle.c) return measure.circle.c;
    const s = app.travel?.state;
    if (app.mode === "travel" && s?.start != null) return [app.w.grid.cx(s.start), app.w.grid.cy(s.start)];
    return null;
  }
  function openTab(id) {
    if (id === app.mode) return;
    const p = here();
    if (id === "travel") app.travel?.open(...(p || []));
    else if (id === "radius") measure.open("radius", p ? { centre: p } : undefined);
    else measure.open("measure");
    document.querySelector(`.xp-tabb[data-tab="${id}"]`)?.focus({ preventScroll: true });
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.(".xp-tabb, .xp-rclose");
    if (!b) return;
    if (b.classList.contains("xp-rclose")) app.setMode(null);
    else openTab(b.dataset.tab);
  });
  document.addEventListener("keydown", (e) => { // ← → Home End between the tabs (WAI-ARIA tabs, automatic activation)
    const b = e.target.closest?.(".xp-tabb");
    if (!b) return;
    const all = [...b.parentElement.querySelectorAll(".xp-tabb")], k = all.indexOf(b);
    const to = { ArrowRight: k + 1, ArrowLeft: k - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    openTab(all[(to + all.length) % all.length].dataset.tab);
  });
  const MODES = TABS.map((x) => x[0]);
  /** Puts a tab's panel in the right dock (enter); exit() takes it out unless the next mode is another tab. */
  function docked(panel, label) {
    return {
      enter() {
        const d = app.ui.dock("right", { width: 340, label });
        d.classList.add("xp-dock");
        d.replaceChildren(panel);
      },
      exit() {
        queueMicrotask(() => { // (setMode runs the next mode's enter() right after this exit())
          const d = panel.parentElement;
          if (!d?.classList.contains("xp-dock") || MODES.includes(app.mode)) return;
          d.classList.remove("xp-dock");
          app.ui.undock("right");
        });
      },
    };
  }

  const photos = installPhotos(app);
  const measure = installMeasure(app, { docked, head: toolHead });
  const flyer = installFly(app);
  const seasons = installSeasons(app);

  // one menu item for the three tabs: the last one used
  app.ui.addTopButton({ id: "btn-measure", icon: "📐", label: t("Measure & range"), section: "map", menu: true,
    title: t("Measure a path, draw a radius, or see how far you get in a given time"),
    onClick: () => (MODES.includes(app.mode) ? app.setMode(null) : last === "measure" || last === "radius" ? measure.open(last) : app.travel ? app.travel.open() : measure.open("measure")) });

  app.explore = { fly: (id) => flyer.fly(id), stopFly: () => flyer.stop(), journeys: JOURNEYS.map((j) => ({ id: j.id, title: t(j.title), sub: t(j.sub), icon: j.icon })),
    flyer, measure: () => measure.open("measure"), radius: (p) => measure.open("radius", p), tools: measure, photos, seasons, toolHead, dock: docked };
}

const RANGE_CSS = `
.xp-dock .xp-tool, .xp-dock .tv-panel { position: static; width: auto; max-height: none; overflow: visible; background: none; border: 0; box-shadow: none; padding: 10px 14px 14px; }
.xp-dock .xp-tool[hidden], .xp-dock .tv-panel[hidden] { display: none; }
.xp-head .xp-rclose { flex: none; }
.xp-tabs { display: flex; gap: 4px; margin: 8px 0 8px; border-bottom: 1px solid var(--line); }
.xp-tabb { flex: 1; background: none; border: 1px solid transparent; border-bottom: 0; border-radius: 5px 5px 0 0; color: var(--ink-dim); cursor: pointer;
  min-height: 32px; padding: 0 6px; font: inherit; font-size: 12.5px; white-space: nowrap; margin-bottom: -1px; }
.xp-tabb[aria-selected=true] { color: var(--gold-bright); border-color: var(--line); background: rgba(201,164,92,.12); }
.xp-tabb:hover, .xp-tabb:focus-visible { color: var(--gold-bright); }`;
