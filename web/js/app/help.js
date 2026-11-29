// Help ("?"): "Getting started" (replay "3 things to try", turn the tips back on, what is where), then the keyboard and
// mouse controls. Round 16 coherence audit: the Almanac (ui/pedia.js) is the reference for numbers and sources; the
// camera tour has its top-bar button and the welcome card, so Help no longer advertises it.
import { icon } from "../ui/icon.js";
import { esc } from "../format.js";
import { t } from "../i18n.js";
import { REPO_URL, GITHUB_SVG } from "./brand.js";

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
    [["/", "Ctrl K"], "Search: places, themes, layers, stories, history, tools"],
    [["L", "Shift L"], "Next / previous lens"],
    [["[", "]"], "Previous / next year on the timeline"],
    [["Legend"], "Hover or drag the scale to show only that range"],
    [["R"], "Show or hide power plants"],
  ]],
  ["Panels", [
    [["?"], "This help"],
    [["Esc"], "Close what is on top, one layer per press"],
  ]],
];
// "What is where": one line per place in the new layout; `open` is the control it presses (the line hides without it)
const FEATURES = [
  ["🔍", "Search", "places, themes, layers, stories, tools (/ or Ctrl K)", "#search-input"],
  ["🗺", "Map", "colour the country by a theme; switch layers and display settings", "#btn-lenses"],
  ["🎞", "Stories", "guided chapters; route stories end with a fly-along", "#btn-story"],
  ["📅", "Year bar", "step the map through the years; History lists the events", "#turn .tl-play"],
  ["📊", "Data & compare", "rankings, tables, charts, two provinces, split screen", "#btn-data, #btn-analysis"],
  ["📐", "Measure & range", "a path, a radius, or travel time from one point", "#btn-measure"],
  ["⌗", "Historical boundaries", "the provinces from 1965 to 2026", "#btn-borders"],
  ["🔗", "Share & download", "a link, an image, a 15-second video, an embed", "#btn-share"],
  ["📖", "Almanac", "what every number means and where it comes from", "#btn-pedia"],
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
      <ul class="help-feats">${feats.map(([ic, name, what], k) => `<li><span aria-hidden="true">${ic}</span><span><b>${esc(t(name))}</b>: ${esc(t(what))}</span>
        <button type="button" class="tl-link help-open" data-open="${k}" aria-label="${esc(`${t("Open")}: ${t(name)}`)}">${esc(t("Open"))} ›</button></li>`).join("")}</ul></section>
    <h3 class="help-ctl-h">${esc(t("Controls"))}</h3>
    ${ctlHtml}
    <p class="help-foot">${t("Every number traces back to public data: open the <b>Almanac</b> for sources. The link in the address bar always reopens this exact view.")}
      ${t("Source code: {github} (MIT; run it with uv, see its README). The map engine is {usaciv} by Andrej Karpathy (MIT), fed with Vietnam's data.", {
        github: `<a class="help-gh" href="${REPO_URL}" target="_blank" rel="noopener">${GITHUB_SVG}${t("Source on GitHub")}</a>`,
        usaciv: `<a href="https://karpathy.ai/usaciv/" target="_blank" rel="noopener">usaciv</a>` })}</p>`;
    card.querySelectorAll("[data-open]").forEach((b) => { b._go = feats[+b.dataset.open][3]; });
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
    const act = e.target.closest("[data-act]")?.dataset.act, go = e.target.closest("[data-open]")?._go;
    if (!act && !go) return;
    restore = null; // the next thing opens: focus goes there, not back to "?"
    close();
    const G = window.__app?.guide;
    if (act === "try") G?.checklist();
    else if (act === "tips") { G?.resetTips(); window.__app?.ui?.toast?.(t("Tips are back on: each shows once, the first time you open its feature.")); }
    else if (go) {
      const el = target(go);
      if (el?.matches("input")) el.focus();
      else el?.click();
    }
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
