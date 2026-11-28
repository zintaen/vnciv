// Accessibility: colour-blind-safe palettes, high contrast, and "Xem dạng bảng" (a table of the current theme).
//  * Palette (color.js applyPalette): "Mặc định", "An toàn cho người mù màu" (cvd) or "Tương phản cao" (hc = the
//    cvd ramps plus thick black-and-white province outlines and stronger panel text). Two switches in the Map panel's
//    Display group; the choice is kept in localStorage ("vnciv.palette"); with nothing stored, prefers-contrast: more
//    starts in hc. The ramps are edited in place, so the legend, share image, split view and story use them too.
//  * Table view: a native <dialog> (focus trap, Esc) with the shown lens (a timeline year's too) by province: 34
//    provinces, or the 63 former ones for a lens published at that level; a per-hex lens shows each province's mean
//    of its hexes (stated in the caption). Sortable headers (aria-sort), a filter box, copy as tab-separated text.
//    Opened from the legend ("Xem dạng bảng") and from the Map panel.
import { t, lang } from "../../i18n.js";
import { esc, viOrder } from "../../format.js";
import { applyPalette } from "../../color.js";
import { strokeSegs } from "../../render/art/water.js";
import { norm } from "../../app/search.js";

const KEY = "vnciv.palette";
const MODES = ["default", "cvd", "hc"];
// 3 significant figures, never fewer than the integer part (1.234.567; 2.795; 45,6; 0,412)
const NUM = [0, 1, 2, 3].map((d) => new Intl.NumberFormat(lang === "vi" ? "vi-VN" : "en-US", { maximumFractionDigits: d }));
const num = (x) => NUM[Math.abs(x) >= 100 ? 0 : Math.abs(x) >= 10 ? 1 : Math.abs(x) >= 1 ? 2 : 3].format(x);

const CSS = `
html.pal-hc { --ink: #ffffff; --ink-dim: #e8dfc8; --line: #ecd08e; }
html.pal-hc .panel { border-width: 2px; }
.tv-open { margin-left: auto; background: none; border: 1px solid var(--line); border-radius: 4px; color: var(--gold-bright); font-size: 12px; padding: 2px 7px; min-height: 24px; cursor: pointer; }
.tv-open:hover { background: rgba(201,164,92,.15); }
dialog.tv { width: min(720px, calc(100vw - 32px)); max-height: calc(100dvh - 32px); padding: 0; color: var(--ink); display: none; flex-direction: column; }
dialog.tv[open] { display: flex; }
dialog.tv::backdrop { background: rgba(4,8,14,.55); }
.tv-head { display: flex; align-items: center; gap: 8px; padding: 12px 14px 6px; }
.tv-head h2 { margin: 0; font: 600 16px/1.3 var(--serif); color: var(--gold-bright); flex: 1; }
.tv-tools { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 14px 8px; align-items: center; }
.tv-tools input { flex: 1; min-width: 160px; background: rgba(0,0,0,.3); border: 1px solid var(--line); border-radius: 4px; color: var(--ink); padding: 5px 8px; font: inherit; font-size: 13px; }
.tv-scroll { overflow: auto; padding: 0 14px; flex: 1; min-height: 0; }
.tv table { width: 100%; border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums; }
.tv caption { text-align: left; color: var(--ink-dim); font-size: 12px; padding: 0 0 6px; }
.tv th { position: sticky; top: 0; background: #1c2938; text-align: left; padding: 0; border-bottom: 1px solid var(--line); }
.tv th button { all: unset; box-sizing: border-box; display: block; width: 100%; padding: 6px; cursor: pointer; font-weight: 600; color: var(--gold-bright); }
.tv th button:focus-visible { outline: 2px solid var(--gold-bright); outline-offset: -2px; }
.tv th .ar { opacity: .85; margin-left: 4px; }
.tv tbody th { position: static; background: none; font-weight: normal; padding: 4px 6px; border-bottom: 1px solid rgba(201,164,92,.18); }
.tv-th { display: block; padding: 6px; }
.tv td { padding: 4px 6px; border-bottom: 1px solid rgba(201,164,92,.18); }
.tv td.n, .tv th.n button { text-align: right; }
.tv td.nd { color: var(--ink-dim); font-style: italic; }
.tv-foot { padding: 8px 14px 12px; font-size: 12px; color: var(--ink-dim); }
.tv-foot p { margin: 2px 0; }
.tv-empty { padding: 18px 0; color: var(--ink-dim); }
`;

export function install(app) {
  if (!document.getElementById("tv-style")) {
    const st = document.createElement("style");
    st.id = "tv-style";
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  // --- palette ----------------------------------------------------------------------------------------------------
  let mode = "default";
  try { mode = localStorage.getItem(KEY) || ""; } catch { /* storage blocked */ }
  if (!MODES.includes(mode)) mode = matchMedia("(prefers-contrast: more)").matches ? "hc" : "default";
  const lenses = () => app.data.lenses?.lenses || [];
  function setMode(m, save = true) {
    mode = MODES.includes(m) ? m : "default";
    if (save) try { localStorage.setItem(KEY, mode); } catch { /* fine */ }
    applyPalette(lenses(), mode);
    document.documentElement.classList.toggle("pal-cvd", mode !== "default");
    document.documentElement.classList.toggle("pal-hc", mode === "hc");
    if (app.state.lens) app.refreshLens(); else app.invalidate();
    app.emit("data", { name: "palette", data: mode }); // the split view re-renders its right side on "data"
  }
  setMode(mode, false);
  app.palette = { get: () => mode, set: setMode };

  // thick outlines in high contrast (above rivers and borders, under cities)
  app.registerStaticLayer({
    id: "a11y-outlines", z: 52, snapshot: true,
    visible: () => mode === "hc",
    draw(ctx, vp, w, o) {
      ctx.lineJoin = ctx.lineCap = "round";
      strokeSegs(ctx, w.stateLines, "#000000", 4 / o.s);
      strokeSegs(ctx, w.stateLines, "#ffffff", 1.6 / o.s);
      strokeSegs(ctx, w.nationLines, "#000000", 6 / o.s);
      strokeSegs(ctx, w.nationLines, "#ffe7a3", 2.6 / o.s);
    },
  });

  // The Map panel's switches (preferences: never in the URL, and the Clean / Lively / Everything presets leave them)
  app.ui.addMapToggle({
    id: "palette_cvd", group: "display", hash: false, preset: false, icon: "👁",
    label: t("Colour-blind-safe colours"), title: t("Colours that stay distinct for every kind of colour blindness (viridis, cividis, inferno)"),
    get: () => mode !== "default", set: (on) => setMode(on ? "cvd" : "default"),
  });
  app.ui.addMapToggle({
    id: "contrast_hi", group: "display", hash: false, preset: false, icon: "◐",
    label: t("High contrast"), title: t("Thick province outlines, stronger text and colour-blind-safe colours"),
    get: () => mode === "hc", set: (on) => setMode(on ? "hc" : mode === "hc" ? "cvd" : mode),
  });

  // --- table view -------------------------------------------------------------------------------------------------
  const dlg = document.createElement("dialog");
  dlg.className = "panel tv";
  dlg.setAttribute("aria-labelledby", "tv-title");
  dlg.innerHTML = `<div class="tv-head"><h2 id="tv-title"></h2>
      <button type="button" class="icon-btn tv-close" aria-label="${esc(t("Close the table"))}">✕</button></div>
    <div class="tv-tools">
      <input type="search" class="tv-q" aria-label="${esc(t("Filter provinces"))}" placeholder="${esc(t("Filter provinces"))}" autocomplete="off" spellcheck="false">
      <button type="button" class="btn tv-copy">${esc(t("Copy table"))}</button>
      <button type="button" class="btn tv-dl" hidden>${esc(t("Download data"))}</button>
    </div>
    <div class="tv-scroll"></div>
    <div class="tv-foot"></div>
    <p class="sr-only tv-status" role="status" aria-live="polite"></p>`;
  document.body.appendChild(dlg);
  const $ = (s) => dlg.querySelector(s);
  let sort = { key: "value", dir: -1 }, rows = [], cur = null;

  const unitOf = (l) => (l.format === "pct" ? "%" : l.format === "usd" ? "USD" : l.format === "category" ? "" : l.unit ? t(l.unit) : "");
  const showValue = (l, v) => (v == null ? t("no data") : l.format === "category" ? t(l.categories?.[Math.round(v)]?.name ?? "") || t("no data")
    : num(l.format === "pct" ? v * 100 : v));

  /** Rows of the lens as drawn: [{name, v}] by province (34, the 63 former ones, or the mean of a per-hex lens). */
  function tableOf(l) {
    const raw = app.w.raw, n = app.w.grid.size;
    const lvl = String(l.level || "");
    const by63 = lvl === "63" && raw.counties?.length;
    const units = by63 ? raw.counties : raw.states, of = by63 ? raw.county : raw.owner;
    const perHex = lvl !== "63" && lvl !== "34";
    const acc = units.map(() => ({ s: 0, k: 0, hex: 0, cats: new Map() }));
    for (let i = 0; i < n; i++) {
      if (raw.owner[i] < 0) continue;
      const a = acc[of[i]];
      if (!a) continue;
      a.hex++;
      const v = l.values?.[i];
      if (v == null || !Number.isFinite(v)) continue;
      if (perHex && l.format !== "category") { a.s += v; a.k++; } else a.cats.set(v, (a.cats.get(v) || 0) + 1);
    }
    const out = units.map((u, k) => {
      const a = acc[k];
      if (!a.hex) return null;
      // a province's figure is its most common hex value (hexes along a border blend with the neighbour's); a
      // per-hex lens averages its hexes; a category takes the most common one
      const v = a.k ? a.s / a.k : a.cats.size ? [...a.cats].sort((x, y) => y[1] - x[1])[0][0] : null;
      return { name: u.name, v };
    }).filter(Boolean);
    if (l.format !== "category") { // rank 1 = the highest value; ties share a rank
      const vals = out.filter((r) => r.v != null).map((r) => r.v).sort((a, b) => b - a);
      for (const r of out) r.rank = r.v == null ? null : vals.indexOf(r.v) + 1;
    }
    return { rows: out, by63, perHex };
  }

  function render() {
    const base = app.state.lens, l = app.shownLens?.() || base;
    cur = l;
    const scroll = $(".tv-scroll"), foot = $(".tv-foot");
    if (!l || !l.values) {
      $("#tv-title").textContent = t("Table view");
      scroll.innerHTML = `<p class="tv-empty">${esc(t("Pick a theme in the Map panel to see it as a table."))}</p>`;
      foot.innerHTML = "";
      rows = [];
      return;
    }
    const tb = tableOf(l);
    rows = tb.rows;
    const year = l.year ?? base?.year ?? "";
    const none = rows.every((r) => r.v == null);
    $("#tv-title").textContent = t("{name}: table", { name: t(l.name) });
    const q = norm($(".tv-q").value);
    const shown = rows.filter((r) => !q || norm(r.name).includes(q));
    const cmp = { rank: (a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9), name: (a, b) => viOrder(a.name, b.name),
      value: (a, b) => (a.v == null) - (b.v == null) || (a.v ?? 0) - (b.v ?? 0) }[sort.key] || (() => 0);
    // no-data rows stay last whichever way the column is sorted
    shown.sort((a, b) => (sort.key !== "name" && (a.v == null) !== (b.v == null) ? (a.v == null ? 1 : -1) : sort.dir * cmp(a, b) || viOrder(a.name, b.name)));
    const cat = l.format === "category";
    const cols = [["rank", t("Rank"), true], ["name", tb.by63 ? t("Former province (63)") : t("Province (34)"), false],
      ["value", t("Value"), !cat], ["unit", t("Unit"), false], ["year", t("Year"), false]];
    const th = ([k, label, num]) => {
      const sortable = !["unit", "year"].includes(k) && !(k === "rank" && cat);
      const as = sort.key === k ? (sort.dir > 0 ? "ascending" : "descending") : null;
      return `<th scope="col"${as ? ` aria-sort="${as}"` : ""}${num ? ' class="n"' : ""}>${sortable
        ? `<button type="button" data-sort="${k}">${esc(label)}<span class="ar" aria-hidden="true">${as ? (sort.dir > 0 ? "▲" : "▼") : "↕"}</span></button>`
        : `<span class="tv-th">${esc(label)}</span>`}</th>`;
    };
    const unit = unitOf(l);
    const how = tb.perHex ? t("each province's mean of its 5 km hexes") : tb.by63 ? t("63 former provinces (before the 2025 merger)") : t("34 provinces (2025 borders)");
    const caption = [t(l.name), year && t("Year {year}", { year }), how, none && t("no figure for this year")].filter(Boolean).join(" · ");
    scroll.innerHTML = `<table><caption>${esc(caption)}</caption><thead><tr>${cols.map(th).join("")}</tr></thead><tbody>${shown.map((r) =>
      `<tr><td class="n">${r.rank ?? "–"}</td><th scope="row">${esc(r.name)}</th>`
      + `<td class="n${r.v == null ? " nd" : ""}">${esc(showValue(l, r.v))}</td><td>${esc(unit)}</td><td>${esc(String(year || "–"))}</td></tr>`).join("")}</tbody></table>`
      + (shown.length ? "" : `<p class="tv-empty">${esc(t("No province matches"))}</p>`);
    const src = (app.data.sources || []).find((s) => s.id === l.source);
    foot.innerHTML = `<p>${esc(t("Source"))}: ${esc(src ? [t(src.title), src.publisher && t(src.publisher), src.vintage && t(src.vintage)].filter(Boolean).join(" · ") : l.source || "–")}</p>`
      + (l.note ? `<p>${esc(t(l.note))}</p>` : "")
      + (l.higher_is === "good" ? `<p>${esc(t("Higher is better"))}</p>` : l.higher_is === "bad" ? `<p>${esc(t("Higher is worse"))}</p>` : "");
    const dl = app.analysis?.download; // the analysis stream's per-theme download, when it is installed
    $(".tv-dl").hidden = typeof dl !== "function";
    $(".tv-status").textContent = t("{n} rows", { n: shown.length });
  }

  function open() {
    render();
    if (!dlg.open) dlg.showModal();
    app.ui.setMapToggle?.("tableview", true);
  }
  dlg.addEventListener("close", () => app.ui.setMapToggle?.("tableview", false));
  $(".tv-close").onclick = () => dlg.close();
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) return dlg.close(); // the backdrop
    const b = e.target.closest("[data-sort]");
    if (!b) return;
    const k = b.dataset.sort;
    sort = sort.key === k ? { key: k, dir: -sort.dir } : { key: k, dir: k === "value" ? -1 : 1 };
    render();
    $(`[data-sort="${k}"]`)?.focus();
  });
  $(".tv-q").addEventListener("input", render);
  $(".tv-dl").onclick = () => app.analysis?.download?.(app.state.lens?.id);
  $(".tv-copy").onclick = async () => {
    const tr = [...dlg.querySelectorAll("table tr")].map((r) => [...r.cells].map((c) => c.textContent.replace(/[▲▼↕]/g, "").trim()).join("\t"));
    const text = [$("caption")?.textContent, ...tr, $(".tv-foot").innerText].filter(Boolean).join("\n");
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch { /* no permission: say so */ }
    $(".tv-status").textContent = ok ? t("Copied {n} rows", { n: tr.length - 1 }) : t("Could not copy: select the table and copy it instead");
  };
  for (const ev of ["lens", "year"]) app.on(ev, () => { if (dlg.open) render(); });
  app.tableView = { open, close: () => dlg.close(), rows: () => rows.slice(), lens: () => cur };

  app.ui.addMapToggle({
    id: "tableview", group: "display", hash: false, preset: false, icon: "▦",
    label: t("Table view"), title: t("The current theme as a sortable table of provinces"),
    get: () => dlg.open, set: (on) => (on ? open() : dlg.close()),
  });

  // The legend is re-drawn on every lens / band change: put the button back each time.
  const legend = document.getElementById("legend");
  if (legend) {
    const addBtn = () => {
      const meta = legend.querySelector(".lg-meta");
      if (!meta || meta.querySelector(".tv-open")) return;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tv-open";
      b.textContent = t("Table view");
      b.title = t("The current theme as a sortable table of provinces");
      b.onclick = open;
      meta.appendChild(b);
    };
    new MutationObserver(addBtn).observe(legend, { childList: true });
    addBtn();
  }
}
