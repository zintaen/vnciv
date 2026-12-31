// Help ("?"): "Getting started" (replay "3 things to try", turn the tips back on, what is where), then the keyboard and
// mouse controls. Phase J: "What is where" follows the top bar (Journeys, Data, ⋯); Data's
// "Sources" tab (the Almanac's pages, ui/pedia.js) is the reference for numbers and sources.
import { icon } from "../ui/icon.js";
import { esc } from "../format.js";
import { touchOnly } from "../core/touch.js";
import { t } from "../i18n.js";
import { REPO_URL, GITHUB_SVG } from "./brand.js";
import { RELEASE } from "./version.js";

const ROWS = [
  ["Move", [
    [["Drag", "←↑→↓", "WASD"], "Pan the map"],
    [["Scroll", "+", "–"], "Zoom in and out"],
    [["Double-click"], "Zoom in on a spot"],
    [["Two fingers"], "Pinch to zoom, drag to pan (touch)"],
    [["Minimap"], "Click or drag to jump"],
  ]],
  ["Explore", [
    [["Click land"], "Select that province: its panel opens"],
    [["Click again"], "Inside the open province: the card for that spot (photos, commune)"],
    [["Click city"], "Open the city's panel (City view from there)"],
    [["/", "Ctrl K"], "Search: places, themes, layers"],
    [["L", "Shift L"], "Next / previous lens"],
    [["Legend"], "Hover or drag the scale to show only that range"],
    [["R"], "Show or hide power plants"],
  ]],
  ["Panels", [
    [["?"], "This help"],
    [["U"], "Report a fault: a picture of what you see and your words"],
    [["Esc"], "Close what is on top, one layer per press"],
  ]],
];
// "What is where": one line per place in the layout; the selector is that feature's one opener (the line hides without
// it). Text only: each feature has one visible place that opens it (owner, 2026-11-30), so Help names the place, no button.
const FEATURES = [
  ["🔍", "Search", "places, themes, layers (/ or Ctrl K)", "#search-input"],
  ["🗺", "Map", "colour the country by a theme; switch layers and display settings", "#btn-lenses"],
  ["🎮", "Down to the street", touchOnly() ? "The 3D mode is for computers: it needs a keyboard and a mouse. The map works here as before." : "zoom in once more at the closest zoom (or press +) and walk there in 3D; Esc comes back", "#map"],
  ["🎬", "Journeys", "short films over the map: flights, places, seasons and festivals", "#btn-journeys"],
  ["📊", "Data", "national figures, province charts, compare, rankings, downloads, sources", "#btn-data"],
  ["🔗", "Share & download", "a link, an image, a 15-second video, an embed", "#btn-share"],
];

export function initHelp() {
  const modal = document.getElementById("help");
  if (!modal) return { open() {}, close() {}, get isOpen() { return false; } };
  const card = modal.querySelector(".help-card");
  let restore = null;
  const ctlHtml = `<div class="help-cols">${ROWS.map(([title, rows]) => `
      <section><h3>${t(title)}</h3>${rows.map(([keys, what]) => `
        <div class="help-row"><span class="keys">${keys.map((k) => `<kbd>${t(k)}</kbd>`).join("")}</span><span>${t(what)}</span></div>`).join("")}
      </section>`).join("")}</div>`;
  const target = (sel) => sel.split(", ").map((x) => document.querySelector(x)).find(Boolean);
  // (re)drawn on each open: the "More" menu's items exist only once the extensions have installed
  function render() {
    const feats = FEATURES.filter((f) => target(f[3]));
    card.innerHTML = `
    <button class="icon-btn help-close" data-close aria-label="${esc(t("Close help"))}">${icon("close", "✕", { size: 13 })}</button>
    <h2 id="help-title">${icon("help", "?", { size: 22 })}<span>${esc(t("Help"))}</span></h2>
    <section class="help-start"><h3>${esc(t("Getting started"))}</h3>
      <div class="help-acts">${window.__app?.guide ? `<button type="button" class="btn" data-act="try">${esc(t("Show “3 things to try” again"))}</button>
        <button type="button" class="btn" data-act="tips">${esc(t("Turn the tips back on"))}</button>` : ""}</div>
      <ul class="help-feats">${feats.map(([ic, name, what]) => `<li><span aria-hidden="true">${ic}</span><span><b>${esc(t(name))}</b>: ${esc(t(what))}</span></li>`).join("")}</ul></section>
    <h3 class="help-ctl-h">${esc(t("Controls"))}</h3>
    ${ctlHtml}
    <p class="help-foot">${t("Every number traces back to public data: see <b>Data › Sources</b>. The link in the address bar always reopens this exact view.")}
      ${t("Source code: {github} (MIT; run it with uv, see its README). The map engine is {usaciv} by Andrej Karpathy (MIT), fed with Vietnam's data.", {
        github: `<a class="help-gh" href="${REPO_URL}" target="_blank" rel="noopener">${GITHUB_SVG}${t("Source on GitHub")}</a>`,
        usaciv: `<a href="https://karpathy.ai/usaciv/" target="_blank" rel="noopener">usaciv</a>` })}
      <span class="app-version">${esc(t("Version {v}", { v: RELEASE }))}</span></p>`;
  }
  render();

  const close = () => {
    if (modal.hidden) return;
    modal.hidden = true;
    // (back where it was, or to the Help button when that has gone meanwhile: a Share item, the popup closed under Help)
    (restore?.isConnected && restore.getClientRects().length ? restore : document.getElementById("btn-help"))?.focus();
    restore = null;
  };
  modal.addEventListener("click", (e) => {
    if (e.target === modal || e.target.closest("[data-close]")) return close();
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) return;
    restore = null; // the next thing opens: focus goes there, not back to "?"
    close();
    const G = window.__app?.guide;
    if (act === "try") G?.checklist();
    else if (act === "tips") { G?.resetTips(); window.__app?.ui?.toast?.(t("Tips are back on: each shows once, the first time you open its feature.")); }
  });
  modal.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return; // keep Tab inside the dialog, cycling first <-> last (as ui/pedia.js)
    const f = [...card.querySelectorAll("button, a[href], [tabindex]:not([tabindex='-1'])")].filter((x) => x.offsetParent);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    else if (!f.includes(document.activeElement)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); } // focus outside, or on the card itself (a click on its text)
  });

  return {
    open() {
      if (!modal.hidden) return;
      render();
      restore = document.activeElement;
      modal.hidden = false;
      card.querySelector("[data-close]").focus();
    },
    close,
    toggle() { modal.hidden ? this.open() : close(); },
    get isOpen() { return !modal.hidden; },
  };
}
