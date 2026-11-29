// "📊 Số liệu / Data" (phase J: the former "Dữ liệu & so sánh", the national reports under the top-bar stats and the
// Almanac in one place), a left dock with six tabs:
//  * nation   Toàn quốc: a national stat (population, the yields, unemployment) with its definition, breakdown and
//             leaderboards (ui/yieldReport.js createReports, app.reports), then the advisors' national overviews
//  * chart    Tỉnh: every series of one province 2010–2025 as small multiples, Vietnam's NSO figure dashed beside it
//  * compare  So sánh: three views under one tab: scatter (two themes, one year: Pearson r and n, "correlation is not
//             causation"), pair (two provinces' key figures side by side, both outlined on the map) and split (the
//             split screen, story/split.js: the live map left, another lens / year right)
//  * rank     Xếp hạng: one theme, one year, the provinces as a ranked bar list or a sortable table (aria-sort, filter, copy)
//  * download Tải về: every CSV / JSON download in one list (a ranking, every year of a theme, one place's series, two
//             themes), built in the browser (core.js)
//  * sources  Nguồn: the Almanac's pages (ui/pedia.js pediaPages, app.pedia.pages)
// Hash keys: an=nation&st=<stat>, an=chart&p=<abbr | 63-<iso>>, an=rank (+ the map's lens= and the timeline's year=;
// s=<series> for a series with no map lens; tb=1 the table), an=scatter&x=&y= (+ year=), an=pair&pp=A,B,
// an=split&cmp=<lens|terrain>~<year|now>, an=download, an=sources&pg=<page>; lv=63|34 when the frame was picked by hand.
// Old links: an=overview opens nation; story=split / story=pair the same views; almanac=<page> / pedia=<page> the
// sources tab. Opening pushes one history entry; changes inside replace it. Entry points: the top bar's 📊 slot
// (#btn-data), the yields row (its stat, main.js), app.pedia.open(page) (the panels' "Sources ›" links), the province
// panel's "Biểu đồ" and "So sánh với…" tabs, the former-province panel's charts button, one "Xếp hạng / bảng ›" link
// under the lens legend, the Share popover's data item, app.tableView.open().
import { t } from "../../i18n.js";
import { esc, viOrder } from "../../format.js";
import { norm } from "../../app/search.js";
import { copyText } from "../../app/share.js";
import { formatLensValue } from "../../ui/lenses.js";
import { addStateTab } from "../../ui/statePanel.js";
import { stateIndex } from "../../world.js";
import { createSplit } from "../story/split.js";
import { pairRows } from "../story/pair.js";
import * as C from "./core.js";
import { classesOf, licenceHtml, licenceOf } from "../../app/provenance.js";

const MODE = "analysis";
const VIEWS = ["nation", "chart", "rank", "scatter", "pair", "split", "download", "sources"];
const COMPARE = ["scatter", "pair", "split"];
// the dock's tabs (id → English label); "compare" stands for the last of its three views
const TABS = [["nation", "National"], ["chart", "Province"], ["compare", "Compare"], ["rank", "Rankings"], ["download", "Download"], ["sources", "Sources"]];
const tabOf = (v) => (COMPARE.includes(v) ? "compare" : v);
const HL = "#f2d27a"; // the pair's outline (as the stories')
const DEF = { theme: "grdp_per_capita", x: "grdp_per_capita", y: "trained_labour_share" };
const svgId = (() => { let k = 0; return () => `an${++k}`; })();

export async function install(app) {
  const raw = app.w.raw;
  const geo = C.makeGeo(raw);
  let T = null, themes = null, themesKey = -1;
  const S = { view: "nation", stat: "population", page: null, cmp: "scatter", p: null, theme: null, x: DEF.x, y: DEF.y, lv: null, log: {}, q: "", tbl: false, sort: { key: "rank", dir: 1 }, tq: "",
    pa: null, pb: null, right: null };
  let dock = null, opener = null, localYear = null, split = null, pairKey = "";
  const states = app.data.states || [];

  async function ready() {
    T ??= await app.loadData("timeline");
    if (!T?.series) return false;
    split ??= createSplit(app, T);
    const L = app.data.lenses?.lenses || [];
    if (themesKey !== L.length) { themes = C.buildThemes({ T, N: app.data.nation, lenses: L }); themesKey = L.length; }
    return true;
  }
  async function ensure(th) {
    if (th?.kind === "lens" && !th.levels) C.fillLens(th, { values: th.level === "34" || th.level === "hex" ? await app.lensValues(th.id) : null, raw, cities: app.data.cities });
    return th;
  }
  const themeOfLens = (id) => (id ? [...themes.values()].find((th) => th.lens === id) || null : null);
  const year = () => (app.timeline ? app.timeline.year : localYear);
  function setYear(y) {
    const v = y === "" || y == null ? null : +y;
    if (app.timeline) app.timeline.setYear(v, { fromHash: true }); // no merger replay or event card from here
    else localYear = v;
    changed();
  }
  // a change inside the open view: redraw and replace the current history entry
  function changed() {
    render();
    app.hash.update(true);
  }

  // --- the dock --------------------------------------------------------------------------------------------------
  const q = (s) => dock?.querySelector(s);
  function buildDock() {
    const wide = Math.min(620, Math.max(420, Math.round(innerWidth * 0.42)));
    dock = app.ui.dock("left", { width: wide, label: t("Data") });
    dock.classList.add("an-dock");
    dock.innerHTML = `<div class="sheet-grip" aria-hidden="true"></div><div class="an-root">
      <div class="an-head"><h2 id="an-h"><span aria-hidden="true">📊</span> ${esc(t("Data"))}</h2>
        <button type="button" class="icon-btn an-close" aria-label="${esc(t("Close"))}" title="${esc(t("Close (Esc)"))}">✕</button></div>
      <div class="an-tabs" role="group" aria-label="${esc(t("View"))}">${TABS.map(([v, label]) => `<button type="button" data-view="${v}">${esc(t(label))}</button>`).join("")}</div>
      <div class="an-body" aria-live="off"></div></div>`;
    q(".an-close").onclick = () => app.setMode(null);
    q(".an-tabs").onclick = (e) => { const b = e.target.closest("[data-view]"); if (b && b.dataset.view !== tabOf(S.view)) go(b.dataset.view === "compare" ? S.cmp : b.dataset.view); };
    // (app.ui.dock hands back the same element on every open: named handlers, so a second open adds none)
    dock.addEventListener("change", onControl);
    dock.addEventListener("input", onInput);
    dock.addEventListener("click", onClick);
    dock.addEventListener("keydown", onKey);
    dock.addEventListener("toggle", onToggle, true);
  }
  function onInput(e) {
    if (e.target.matches(".an-q")) { S.q = e.target.value; filterCards(); }
    if (e.target.matches(".an-tq")) { S.tq = e.target.value; filterRows(); }
  }
  function onToggle(e) { if (e.target.matches?.("details[data-tab]") && e.target.open) fillTable(e.target); }
  const TAB = { rank: "Rankings / table", chart: "Province charts", scatter: "Two themes", pair: "Two provinces", split: "Split screen" };
  // the national report (ui/yieldReport.js) handles its own controls; ← → between its leaderboard tabs
  function onKey(e) { const r = e.target.closest?.(".yr-root"); if (r) app.reports?.keydown(e, r); }

  function onControl(e) {
    const el = e.target, k = el.dataset.k;
    if (!k) return;
    if (k === "year") return setYear(el.value);
    if (k === "p") { S.p = el.value; return changed(); }
    if (k === "theme") return pickTheme(el.value);
    if (k === "x" || k === "y") { S[k] = el.value; return changed(); }
    if (k === "logx" || k === "logy") { S.log[k.slice(3)] = el.checked; return render(); }
    if (k === "pa" || k === "pb") { S[k] = el.value; return changed(); }
    const v = el.value === "" ? null : el.value;
    if (k === "l-lens") { app.setLens(v); return changed(); }
    if (k === "l-year") { app.timeline?.setYear(v == null ? null : +v); return changed(); }
    if (k === "r-lens" || k === "r-year") {
      const R = { ...split.right, [k.slice(2)]: k === "r-year" && v != null ? +v : v };
      if (k === "r-lens" && R.year != null && !split.yearsFor(R.lens).includes(R.year)) R.year = null;
      S.right = R;
      split.setRight(R);
      return changed();
    }
  }
  function onClick(e) {
    const root = e.target.closest?.(".yr-root");
    if (root && app.reports?.click(e, root)) return;
    const b = e.target.closest("button[data-act], button[data-lv], button[data-sort]");
    if (!b) return;
    if (b.dataset.lv) { S.lv = b.dataset.lv; return changed(); }
    if (b.dataset.sort) {
      const k = b.dataset.sort;
      S.sort = S.sort.key === k ? { key: k, dir: -S.sort.dir } : { key: k, dir: k === "value" ? -1 : 1 };
      return render();
    }
    const a = b.dataset.act;
    if (a === "chart") { S.p = b.dataset.p; go("chart"); }
    else if (a === "rank") { pickTheme(b.dataset.id, "rank"); }
    else if (a === "dl") download(b.dataset.what, b.dataset.fmt);
    else if (a === "tbl") { S.tbl = b.dataset.v === "1"; changed(); }
    else if (a === "copy") copyTable();
    else if (a === "adv") app.advisors?.open(b.dataset.id || null);
    else if (a === "go") go(b.dataset.view);
    else if (a === "stat") { S.stat = b.dataset.stat; changed(); }
    else if (a === "pg") { S.page = b.dataset.pg; changed(); }
    else if (a === "pswap") { [S.pa, S.pb] = [S.pb, S.pa]; changed(); }
    else if (a === "swap") {
      const L = { lens: app.state.lens?.id || null, year: app.timeline?.year ?? null }, R = split.right;
      app.setLens(R.lens);
      app.timeline?.setYear(R.year);
      S.right = L;
      split.setRight(L);
      changed();
    } else if (a === "divider") split.knob.focus();
  }
  function pickTheme(id, view = null) {
    const th = themes.get(id);
    if (!th) return;
    S.theme = id;
    S.lv = null;
    if (th.lens && app.state.lens?.id !== th.lens) app.setLens(th.lens); // the map shows what is ranked
    if (view) S.view = view;
    changed();
  }
  function go(view) {
    S.view = view;
    if (COMPARE.includes(view)) S.cmp = view;
    defaults();
    changed();
  }
  // what a view needs before it draws: a place, a theme, two provinces, the split's right side
  function defaults(fromHash = false) {
    if (S.view === "chart" || S.view === "download") S.p = place(S.p) ? S.p : selectedPlace() || "HN";
    if (S.view === "nation" && !app.reports?.stats().some((d) => d.key === S.stat)) S.stat = "population";
    if (S.view === "sources") S.page = app.pedia?.pages?.page(S.page) || null;
    if ((S.view === "rank" || S.view === "download") && !themes.has(S.theme)) S.theme = (themeOfLens(app.state.lens?.id) || themes.get(DEF.theme)).id;
    if (S.view === "pair") {
      const ok = (x) => states.some((s) => s.abbr === x);
      if (!ok(S.pa)) S.pa = selectedAbbr() || "HN";
      if (!ok(S.pb) || S.pb === S.pa) S.pb = S.pa === "HCM" ? "HN" : "HCM";
    }
    if (S.view === "split" && !S.right) {
      const d = defaultSplit();
      if (!fromHash && !app.state.lens) app.setLens(d.lens);
      S.right = d.right;
    }
  }
  const selectedAbbr = () => (app.state.selectedState != null ? raw.states[app.state.selectedState]?.abbr || null : null);
  // the split's first right side: the same lens in its own first year with values (a series can start after the
  // timeline does, e.g. poverty from 2016), else now
  function defaultSplit() {
    const L = app.state.lens?.id || "poverty";
    const ser = Object.values(T?.series || {}).find((s) => s.lens === L);
    let y0 = null;
    for (const lv of Object.values(ser?.lens_values || {})) for (const byYear of Object.values(lv || {}))
      for (const k of Object.keys(byYear || {})) if (y0 == null || +k < y0) y0 = +k;
    const y = app.timeline?.year ?? null;
    return { lens: L, right: { lens: L, year: y0 != null ? (y === y0 ? null : y0) : null } };
  }
  // the map follows the view: the split screen only while its tab shows, the pair outlined
  function syncMap() {
    const on = !!dock && S.view === "split";
    const rk = (r) => `${r?.lens}~${r?.year}`;
    if (on && !split.on) split.open(S.right);
    else if (on && rk(split.right) !== rk(S.right)) split.setRight(S.right); // (Back / Forward between two right sides)
    else if (!on && split?.on) split.close();
    const pk = dock && S.view === "pair" ? `${S.pa},${S.pb}` : "";
    if (pk === pairKey) return;
    pairKey = pk;
    if (!pk) return app.setHighlight(null);
    const idx = [S.pa, S.pb].map((a) => stateIndex(app.w, a)).filter((i) => i >= 0);
    const h = idx.length ? { states: new Set(idx), color: HL } : null;
    app.setHighlight(h);
    const bb = h && app.highlightBounds(h);
    if (bb) app.fitBounds(bb.x0, bb.y0, bb.x1, bb.y1, { ms: 700 });
  }

  let renderSeq = 0;
  async function render() {
    if (!dock) return;
    const seq = ++renderSeq;
    q(".an-tabs").querySelectorAll("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === tabOf(S.view))));
    const ths = S.view === "rank" ? [themes.get(S.theme)] : S.view === "scatter" ? [themes.get(S.x), themes.get(S.y)]
      : S.view === "download" ? [themes.get(S.theme), themes.get(S.x), themes.get(S.y)] : [];
    await Promise.all(ths.filter(Boolean).map(ensure));
    if (seq !== renderSeq || !dock) return;
    const body = q(".an-body");
    const keep = document.activeElement && dock.contains(document.activeElement) ? document.activeElement : null;
    const d = keep?.dataset || {};
    const focusSel = d.k ? `[data-k="${d.k}"]` : d.lv ? `[data-lv="${d.lv}"]` : d.sort ? `[data-sort="${d.sort}"]` : d.stat ? `[data-stat="${d.stat}"]`
      : d.pg ? `[data-pg="${d.pg}"]` : d.act === "go" && COMPARE.includes(d.view) ? `.an-sub [data-view="${d.view}"]`
      : d.act ? `[data-act="${d.act}"]${d.v != null ? `[data-v="${d.v}"]` : ""}` : null;
    const V = { nation: nationView, rank: rankView, chart: chartView, scatter: scatterView, pair: pairView, split: splitView, download: downloadView, sources: sourcesView };
    body.innerHTML = (COMPARE.includes(S.view) ? compareSeg() : "") + V[S.view]();
    if (S.view === "sources") body.closest(".app-dock")?.scrollTo?.(0, 0);
    if (S.view === "chart") filterCards();
    if (S.view === "rank" && S.tbl) filterRows();
    if (focusSel) body.querySelector(focusSel)?.focus({ preventScroll: true });
    // a link that switched the view (Province charts ›, a ranked place) is gone: keyboard focus goes to the view's tab
    if (keep && !keep.isConnected && !dock.contains(document.activeElement)) q(".an-tabs [aria-pressed='true']")?.focus();
    syncMap();
    syncYields();
  }
  // the yields row: the stat shown in the National tab is pressed
  function syncYields() {
    for (const b of document.querySelectorAll("#yields [data-report]")) {
      const on = !!dock && S.view === "nation" && b.dataset.report === S.stat;
      b.classList.toggle("open", on);
      b.setAttribute("aria-pressed", String(on));
    }
  }
  const compareSeg = () => `<div class="an-seg an-sub" role="group" aria-label="${esc(t("Compare"))}">${COMPARE.map((v) => `<button type="button" data-act="go" data-view="${v}" aria-pressed="${v === S.view}">${esc(t(TAB[v]))}</button>`).join("")}</div>`;

  // --- shared bits -------------------------------------------------------------------------------------------------
  const opt = (v, label, sel) => `<option value="${esc(v)}"${sel ? " selected" : ""}>${esc(label)}</option>`;
  function themeSelect(k, cur, label, filter = () => true) {
    const groups = C.GROUPS.map(([g, gl]) => {
      const items = [...themes.values()].filter((th) => th.group === g && filter(th)).sort((a, b) => t(a.label).localeCompare(t(b.label), "vi"));
      return items.length ? `<optgroup label="${esc(t(gl))}">${items.map((th) => opt(th.id, t(th.label), th.id === cur)).join("")}</optgroup>` : "";
    }).join("");
    return `<label class="an-ctl"><span>${esc(label)}</span><select data-k="${k}">${groups}</select></label>`;
  }
  function yearSelect(years, cur, latestY) {
    const nums = years.filter((y) => /^\d{4}$/.test(y));
    if (!nums.length) return `<span class="an-ctl"><span>${esc(t("Year"))}</span><b>${esc(years[0] || "–")}</b></span>`;
    return `<label class="an-ctl"><span>${esc(t("Year"))}</span><select data-k="year">${opt("", t("Latest ({year})", { year: latestY }), cur == null)}${
      nums.slice().reverse().map((y) => opt(y, y, String(cur) === y)).join("")}</select></label>`;
  }
  const frameName = (lvl) => (lvl === "34" ? t("34 provinces (2025 borders)") : t("63 former provinces"));
  function frameToggle(frames, cur) {
    if (frames.length < 2) return frames.length ? `<p class="an-muted">${esc(frameName(frames[0]))}</p>` : "";
    return `<div class="an-seg" role="group" aria-label="${esc(t("Frame"))}">${frames.map((l) => `<button type="button" data-lv="${l}" aria-pressed="${l === cur}">${esc(frameName(l))}</button>`).join("")}</div>`;
  }
  const dl = (what, label) => `<div class="an-dl"><span>${esc(label)}</span><button type="button" data-act="dl" data-what="${what}" data-fmt="csv">CSV</button><button type="button" data-act="dl" data-what="${what}" data-fmt="json">JSON</button></div>`;
  const noteHtml = (th) => (th?.note ? `<p class="an-note"><span aria-hidden="true">⚠ </span>${esc(t(th.note))}</p>` : "");
  function sourceLine(th, years, lvl) {
    const list = C.sourceList(C.sourceIds(th, years, app.data.sources || []), app.data.sources || []);
    return `<p class="an-src">${esc(t("Source"))}: ${list.map((s) => `${esc(t(s.title))} (${esc(t(s.license))})`).join("; ")}${C.tableText(th, years, lvl) ? ` · ${esc(t("Table"))}: ${esc(C.tableText(th, years, lvl))}` : ""}</p>`;
  }

  // --- rankings ----------------------------------------------------------------------------------------------------
  function rankState() {
    const th = themes.get(S.theme) || themes.get(DEF.theme);
    const asked = year();
    let y = C.yearFor(th, asked);
    const missing = y == null;
    if (missing) y = C.yearFor(th, null);
    const frames = C.framesAt(th, y);
    const lvl = frames.includes(S.lv) ? S.lv : frames[0] || null;
    return { th, y, lvl, frames, missing, asked };
  }
  function rankView() {
    const { th, y, lvl, frames, missing, asked } = rankState();
    const R = lvl ? C.ranking(th, geo, y, lvl) : { rows: [], mark: null };
    const max = Math.max(1e-12, ...R.rows.map((r) => Math.abs(r.v)), Math.abs(R.mark?.v || 0));
    const div = R.rows.some((r) => r.v < 0);
    const pos = (v) => (div ? 50 + (v / max) * 50 : (Math.max(0, v) / max) * 100);
    const st = lvl ? C.statusOf(th, lvl, y) : "";
    const markLabel = R.mark ? (R.mark.kind === "national" ? t("Vietnam (NSO)") : t("Mean of the provinces (unweighted)")) : "";
    const bars = R.rows.map((r, i) => {
      const w = div ? Math.abs(r.v) / max * 50 : pos(r.v);
      const style = div ? `${r.v < 0 ? "right:50%" : "left:50%"};width:${w.toFixed(2)}%` : `width:${w.toFixed(2)}%`;
      const p = lvl === "34" ? r.code : `63-${r.code}`;
      return `<div class="adv-bar an-bar" role="listitem"><span class="rk">${i + 1}</span>
        <span class="lb"><button type="button" class="an-link" data-act="chart" data-p="${esc(p)}" title="${esc(t("Charts for {name}", { name: r.name }))}">${esc(r.name)}</button></span>
        <span class="vl">${esc(C.fmt(th, r.v))}</span>
        <span class="tr"><i class="${r.v < 0 ? "neg" : ""}" style="${style}"></i>${R.mark ? `<b class="an-mk" style="left:${pos(R.mark.v).toFixed(2)}%"></b>` : ""}</span></div>`;
    }).join("");
    const asTable = `<div class="an-seg" role="group" aria-label="${esc(t("Show as"))}"><button type="button" data-act="tbl" data-v="0" aria-pressed="${!S.tbl}">${esc(t("Bars"))}</button><button type="button" data-act="tbl" data-v="1" aria-pressed="${S.tbl}">${esc(t("Table"))}</button></div>`;
    const list = !R.rows.length ? `<p class="an-muted">${esc(t("No data."))}</p>` : S.tbl ? tableHtml(th, R, y, lvl)
      : `<div class="adv-bars an-bars${div ? " div" : ""}" role="list" aria-label="${esc(t("{name}, provinces ranked, {year}", { name: t(th.label), year: y }))}">${bars}</div>`;
    return `${themeSelect("theme", th.id, t("Theme"))}
      <div class="an-row">${yearSelect(C.themeYears(th), missing ? null : asked, C.yearFor(th, null))}${frameToggle(frames, lvl)}</div>
      ${missing && asked != null ? `<p class="an-warn">${esc(t("No figure for {year}; showing the latest year, {latest}.", { year: asked, latest: y }))}</p>` : ""}
      <p class="an-cap"><b>${esc(t(th.label))}</b>${y ? `, ${esc(y)}` : ""}${st ? ` (${esc(t(st))})` : ""} · ${esc(C.unitText(th))}${lvl ? ` · ${esc(frameName(lvl))}` : ""}</p>
      ${noteHtml(th)}${th.how ? `<p class="an-muted">${esc(t(th.how))}</p>` : ""}
      ${asTable}
      ${R.mark ? `<p class="an-mkkey"><b class="an-mk-k" aria-hidden="true"></b>${esc(markLabel)}: <b>${esc(C.fmt(th, R.mark.v))}</b></p>` : ""}
      ${list}
      ${dl("rank", t("This year"))}${lvl ? dl("series", t("Every year")) : ""}
      ${sourceLine(th, [y], lvl)}
      ${th.kind === "lens" ? `<p class="an-muted">${esc(t("A map theme without a yearly series: one date only."))}</p>` : ""}`;
  }

  // The rank as a table (the former table view): sortable headers with aria-sort, a filter that hides rows, copy.
  function tableHtml(th, R, y, lvl) {
    const rows = R.rows.map((r, i) => ({ ...r, rank: i + 1 }));
    const cmp = { rank: (a, b) => a.rank - b.rank, name: (a, b) => viOrder(a.name, b.name), value: (a, b) => a.v - b.v }[S.sort.key] || (() => 0);
    rows.sort((a, b) => S.sort.dir * cmp(a, b) || viOrder(a.name, b.name));
    const u = C.unitText(th);
    const cols = [["rank", t("Rank"), true], ["name", lvl === "34" ? t("Province (34)") : t("Former province (63)"), false], ["value", u ? `${t("Value")} (${u})` : t("Value"), true]];
    const head = ([k, label, n]) => {
      const as = S.sort.key === k ? (S.sort.dir > 0 ? "ascending" : "descending") : null;
      return `<th scope="col"${as ? ` aria-sort="${as}"` : ""}${n ? ' class="n"' : ""}><button type="button" data-sort="${k}">${esc(label)}<span class="ar" aria-hidden="true">${as ? (S.sort.dir > 0 ? "▲" : "▼") : "↕"}</span></button></th>`;
    };
    const cap = [y ? `${t(th.label)}, ${y}` : t(th.label), u, frameName(lvl)].filter(Boolean).join(" · ");
    return `<div class="an-row"><label class="an-ctl"><span>${esc(t("Filter provinces"))}</span><input type="search" class="an-tq" data-k="tq" value="${esc(S.tq)}" autocomplete="off" spellcheck="false"></label>
        <button type="button" class="an-btn" data-act="copy">${esc(t("Copy table"))}</button></div>
      <div class="an-tscroll"><table class="an-tab an-rt"><caption>${esc(cap)}</caption><thead><tr>${cols.map(head).join("")}</tr></thead>
        <tbody>${rows.map((r) => `<tr data-n="${esc(norm(r.name))}"><td>${r.rank}</td><th scope="row">${esc(r.name)}</th><td>${esc(C.fmt(th, r.v))}</td></tr>`).join("")}</tbody></table></div>
      <p class="an-muted an-tnone" hidden>${esc(t("No province matches"))}</p><p class="sr-only an-status" role="status" aria-live="polite"></p>`;
  }
  function filterRows() {
    const f = norm(S.tq || "");
    let n = 0;
    dock?.querySelectorAll(".an-rt tbody tr").forEach((r) => { const on = !f || r.dataset.n.includes(f); r.hidden = !on; n += on; });
    const none = q(".an-tnone");
    if (none) none.hidden = n > 0;
    const st = q(".an-status");
    if (st && f) st.textContent = t("{n} rows", { n });
  }
  async function copyTable() {
    const tb = q(".an-rt");
    if (!tb) return;
    const tr = [...tb.querySelectorAll("tr")].filter((r) => !r.hidden).map((r) => [...r.cells].map((c) => c.textContent.replace(/[▲▼↕]/g, "").trim()).join("\t"));
    const text = [tb.caption?.textContent, ...tr, q(".an-src")?.textContent].filter(Boolean).join("\n");
    const ok = await copyText(text);
    const st = q(".an-status");
    if (st) st.textContent = ok ? t("Copied {n} rows", { n: tr.length - 1 }) : t("Could not copy: select the table and copy it instead");
  }

  // --- nation: a national report (ui/yieldReport.js) and the advisors' national dashboards (ext/advisors) ---------
  function nationView() {
    const R = app.reports;
    if (!R) return `<p class="an-muted">${esc(t("No data."))}</p>`;
    const stats = R.stats();
    const A = app.advisors?.list || [];
    return `<div class="an-seg an-stats" role="group" aria-label="${esc(t("National figure"))}">${stats.map((d) => `<button type="button" data-act="stat" data-stat="${esc(d.key)}" aria-pressed="${d.key === S.stat}">${esc(d.label)}</button>`).join("")}</div>
      <div class="yr-root" style="--yc:${esc(stats.find((d) => d.key === S.stat)?.color || "var(--gold-bright)")}">${R.html(S.stat)}</div>
      ${A.length ? `<h3 class="an-h3">${esc(t("Overviews by field"))}</h3>
      <p class="an-muted">${esc(t("National overviews, one per field: each opens beside the map. The other tabs rank, chart and compare the provinces."))}</p>
      <div class="an-adv">${A.map((a) => `<button type="button" class="an-advb" data-act="adv" data-id="${esc(a.id)}" style="--adv:${esc(a.color)}">
        <b>${esc(a.name)}</b> <span class="an-role">(${esc(a.role)})</span><span class="an-blurb">${esc(a.blurb)}</span></button>`).join("")}</div>
      <p><button type="button" class="an-link" data-act="adv" data-id="">${esc(t("All advisors, side by side"))} ›</button></p>` : ""}`;
  }

  // --- sources: the Almanac's pages (ui/pedia.js) --------------------------------------------------------------------
  function sourcesView() {
    const P = app.pedia?.pages;
    if (!P) return `<p class="an-muted">${esc(t("No data."))}</p>`;
    const cur = P.page(S.page);
    return `<div class="an-seg an-pg" role="group" aria-label="${esc(t("Almanac pages"))}">${P.keys.map((k) => `<button type="button" data-act="pg" data-pg="${esc(P.slug(k))}" aria-pressed="${k === cur}">${esc(P.label(k))}</button>`).join("")}</div>
      <article class="pd-body">${P.html(cur)}</article>`;
  }

  // --- downloads: every table the hub builds, in one list ----------------------------------------------------------------
  // Licences (web/data/data-licences.json, pipeline/licences.py): a table's from the sources it draws on, a data file's as built.
  let LIC; // undefined: not asked yet; null: missing
  const licFor = (ids) => {
    if (!LIC) return "";
    const pubs = [...new Set(C.sourceList(ids, app.data.sources || []).map((s) => s.publisher).filter(Boolean))];
    return `<p class="an-src">${licenceHtml({ licence: licenceOf(classesOf(ids, LIC), LIC), attribution: pubs.join(" · ") }, LIC)}</p>`;
  };
  const seriesIds = (ths) => [...new Set(ths.flatMap((th) => (th ? C.sourceIds(th, C.themeYears(th), app.data.sources || []) : [])))];
  function filesHtml() {
    if (!LIC?.files) return "";
    const rows = Object.entries(LIC.files).filter(([, e]) => e).map(([f, e]) => `<li>${e.site === false ? `<code>${esc(f)}</code>`
      : `<a href="data/${esc(f)}" download><code>${esc(f)}</code></a>`} ${licenceHtml(e, LIC)}</li>`).join("");
    return `<section class="an-dlsec"><details class="an-files"><summary class="an-h3">${esc(t("The atlas's data files (JSON)"))}</summary>
      <p class="an-muted">${esc(t("Each file's licence follows from its sources: share-alike (ODbL, CC BY-SA) and non-commercial terms carry over. The code is MIT."))}</p>
      <ul class="an-flist">${rows}</ul></details></section>`;
  }
  function downloadView() {
    if (LIC === undefined) { LIC = null; app.loadData("data-licences").then((x) => { LIC = x || null; if (LIC && S.view === "download") render(); }, () => {}); }
    const th = themes.get(S.theme) || themes.get(DEF.theme);
    const { y, lvl } = rankState();
    const P = place(S.p) || place("HN");
    const provSel = `<label class="an-ctl"><span>${esc(t("Province"))}</span><select data-k="p">
      <optgroup label="${esc(t("34 provinces (2025 borders)"))}">${Object.entries(geo.name34).sort((a, b) => a[1].localeCompare(b[1], "vi")).map(([a, n]) => opt(a, n, P.lvl === "34" && P.code === a)).join("")}</optgroup>
      <optgroup label="${esc(t("63 former provinces"))}">${Object.entries(geo.name63).sort((a, b) => a[1].localeCompare(b[1], "vi")).map(([g, n]) => opt(`63-${g}`, n, P.lvl === "63" && P.code === g)).join("")}</optgroup></select></label>`;
    return `<p class="an-muted">${esc(t("Every table is built in your browser from the atlas's own data files, with its sources, licences and attribution in the file."))}</p>
      <section class="an-dlsec"><h3 class="an-h3">${esc(t("One theme"))}</h3>
        ${themeSelect("theme", th.id, t("Theme"))}
        <div class="an-row">${yearSelect(C.themeYears(th), year(), C.yearFor(th, null))}</div>
        ${lvl ? `${dl("rank", t("The provinces ranked, {year}", { year: y }))}${dl("series", t("Every year"))}${licFor(seriesIds([th]))}` : `<p class="an-muted">${esc(t("No data."))}</p>`}</section>
      <section class="an-dlsec"><h3 class="an-h3">${esc(t("One place"))}</h3>
        <div class="an-row">${provSel}</div>${dl("province", t("All series for this place"))}${licFor(seriesIds([...themes.values()].filter((x) => x.kind === "series")))}</section>
      <section class="an-dlsec"><h3 class="an-h3">${esc(t("Two themes"))}</h3>
        <div class="an-row">${themeSelect("x", S.x, t("Across (X)"))}${themeSelect("y", S.y, t("Up (Y)"))}</div>${dl("scatter", t("These points"))}${licFor(seriesIds([themes.get(S.x), themes.get(S.y)]))}</section>
      ${filesHtml()}`;
  }

  // --- two provinces ------------------------------------------------------------------------------------------------
  function pairView() {
    const sorted = [...states].sort((a, b) => viOrder(a.name, b.name));
    const A = states.find((s) => s.abbr === S.pa), B = states.find((s) => s.abbr === S.pb);
    const sel = (k, v, label) => `<label class="an-ctl"><span><i class="an-dot ${k === "pa" ? "a" : "b"}" aria-hidden="true"></i>${esc(label)}</span><select data-k="${k}">${
      sorted.map((s) => opt(s.abbr, s.name, s.abbr === v)).join("")}</select></label>`;
    const rows = A && B ? pairRows(A, B) : [];
    const bar = (side, cls) => `<span class="an-pbar ${cls}" style="width:${(side.w * 100).toFixed(1)}%"></span>`;
    const nso = (app.data.sources || []).find((x) => x.id === "nso_yearbook");
    return `<div class="an-row an-pick">${sel("pa", S.pa, t("First province"))}
        <button type="button" class="icon-btn" data-act="pswap" aria-label="${esc(t("Swap sides"))}" title="${esc(t("Swap sides"))}">⇄</button>${sel("pb", S.pb, t("Second province"))}</div>
      <table class="an-pair"><caption class="sr-only">${esc(t("{a} and {b}: key figures", { a: A?.name || "", b: B?.name || "" }))}</caption>
        <thead><tr><th scope="col">${esc(t("Indicator"))}</th><th scope="col">${esc(A?.name || "")}</th><th scope="col">${esc(B?.name || "")}</th></tr></thead>
        <tbody>${rows.map((x) => `<tr><th scope="row">${esc(x.label)}${x.year ? ` <span class="an-yr">${esc(String(x.year))}</span>` : ""}
            <span class="an-pbars" aria-hidden="true">${bar(x.a, "a")}${bar(x.b, "b")}</span></th>
          <td${x.better === "a" ? ' class="better"' : ""}>${esc(x.a.text)}</td><td${x.better === "b" ? ' class="better"' : ""}>${esc(x.b.text)}</td></tr>`).join("")}</tbody></table>
      <p class="an-src">${esc(t("Source"))}: ${nso ? `<a href="${esc(nso.homepage)}" target="_blank" rel="noopener noreferrer">${esc(t(nso.title))}</a>` : "NSO"}. ${esc(t("Each row shows its year; bold = the better of the two where higher or lower is clearly better."))}</p>
      <p class="an-muted">${esc(t("Both provinces are outlined on the map."))} <button type="button" class="an-link" data-act="go" data-view="chart">${esc(t("Province charts"))} ›</button></p>`;
  }

  // --- split screen (story/split.js draws it) ------------------------------------------------------------------------
  function lensOptions(sel) {
    const L = app.data.lenses?.lenses || [], groups = app.data.lenses?.groups || [];
    return opt("", t("Terrain"), !sel) + groups.map((g) => {
      const ls = L.filter((l) => l.group === g.id);
      return ls.length ? `<optgroup label="${esc(t(g.name))}">${ls.map((l) => opt(l.id, t(l.name), l.id === sel)).join("")}</optgroup>` : "";
    }).join("");
  }
  const yearOptions = (lensId, sel) => opt("", t("Now"), sel == null) + split.yearsFor(lensId).slice().reverse().map((y) => opt(y, y, y === sel)).join("");
  function splitLegend(lensId, y) {
    const { lens, note } = split.viewOf(lensId, y);
    if (!lens) return `<p class="an-muted">${esc(t("Terrain"))}</p>`;
    if (lens.format === "category") return `<p class="an-muted">${esc(t(lens.name))}</p>`;
    return `<div class="an-ramp" style="background:linear-gradient(90deg, ${lens.ramp.join(", ")})"></div><div class="an-ramp-ends"><span>${esc(formatLensValue(lens, lens.domain[0]))}</span><span>${esc(formatLensValue(lens, lens.domain[1]))}</span></div>
      ${note ? `<p class="an-note">${esc(note)}</p>` : ""}`;
  }
  function splitView() {
    const L = app.state.lens?.id || "", Y = app.timeline?.year ?? null, R = split.on ? split.right : S.right || { lens: null, year: null };
    return `<p class="an-muted">${esc(t("Left: the map as it is. Right: another lens or year. Drag the divider, or focus it and use the arrow keys."))}</p>
      <fieldset class="an-fs"><legend>${esc(t("Left side"))}</legend>
        <label class="an-ctl"><span>${esc(t("Lens"))}</span><select data-k="l-lens">${lensOptions(L)}</select></label>
        <label class="an-ctl"><span>${esc(t("Year"))}</span><select data-k="l-year">${yearOptions(L || null, Y)}</select></label></fieldset>
      <fieldset class="an-fs"><legend>${esc(t("Right side"))}</legend>
        <label class="an-ctl"><span>${esc(t("Lens"))}</span><select data-k="r-lens">${lensOptions(R.lens || "")}</select></label>
        <label class="an-ctl"><span>${esc(t("Year"))}</span><select data-k="r-year">${yearOptions(R.lens, R.year)}</select></label>
        ${splitLegend(R.lens, R.year)}</fieldset>
      <div class="an-row"><button type="button" class="an-btn" data-act="swap">⇄ ${esc(t("Swap sides"))}</button>
        <button type="button" class="an-btn" data-act="divider">${esc(t("Move the divider"))}</button></div>
      <p class="an-muted">${esc(t("The legend at the bottom and the hover tips describe the left side."))}</p>`;
  }

  // --- province charts --------------------------------------------------------------------------------------------
  /** p: a 2025 province abbr, or "63-<iso>" for a former province. */
  function place(p) {
    const m = /^63-(.+)$/.exec(p || "");
    if (m && geo.name63[m[1]]) return { lvl: "63", code: m[1], name: geo.name63[m[1]], parent: geo.parent[m[1]] };
    if (geo.name34[p]) return { lvl: "34", code: p, name: geo.name34[p], members: geo.members[p] || [] };
    return null;
  }
  function selectedPlace() {
    const s = app.state.selectedState, c = app.state.selectedCity;
    if (c?.counties?.[0] && geo.name63[c.counties[0]]) return `63-${c.counties[0]}`;
    if (s != null) return raw.states[typeof s === "number" ? s : -1]?.abbr || null;
    return null;
  }
  // The frame each chart draws: the place's own; a 2025 province that kept its borders also has its former
  // province's figures (the same land), and the longer of the two is drawn. A missing frame falls back and says so.
  function chartFor(th, P) {
    const cands = [];
    if (P.lvl === "34") {
      cands.push({ lvl: "34", code: P.code, name: P.name, how: "" });
      if (P.members.length === 1) cands.push({ lvl: "63", code: P.members[0], name: geo.name63[P.members[0]], how: t("former province, same borders") });
    } else {
      cands.push({ lvl: "63", code: P.code, name: P.name, how: "" });
      if (P.parent) cands.push({ lvl: "34", code: P.parent, name: geo.name34[P.parent], how: t("published only for the 34 provinces: {name}, the 2025 province it joined", { name: geo.name34[P.parent] }) });
    }
    const withVals = cands.map((c) => ({ ...c, th, values: th.levels?.[c.lvl]?.[c.code] || {} })).filter((c) => Object.keys(c.values).length);
    if (!withVals.length) return { th, values: {}, lvl: P.lvl, code: P.code, name: P.name, how: "" };
    // the own frame unless another one has more years (only offered for the same land)
    return withVals.slice(1).reduce((b, c) => (Object.keys(c.values).length > Object.keys(b.values).length && P.lvl === "34" ? c : b), withVals[0]);
  }
  let charts = [];
  function chartView() {
    const P = place(S.p) || place("HN");
    S.p = P.lvl === "63" ? `63-${P.code}` : P.code;
    const series = [...themes.values()].filter((th) => th.kind === "series");
    charts = series.map((th) => chartFor(th, P));
    const years = [...new Set(charts.flatMap((c) => Object.keys(c.values)))].sort();
    const y0 = +years[0] || 2010, y1 = +years.at(-1) || 2025;
    const sel = `<label class="an-ctl"><span>${esc(t("Province"))}</span><select data-k="p">
      <optgroup label="${esc(t("34 provinces (2025 borders)"))}">${Object.entries(geo.name34).sort((a, b) => a[1].localeCompare(b[1], "vi")).map(([a, n]) => opt(a, n, P.lvl === "34" && P.code === a)).join("")}</optgroup>
      <optgroup label="${esc(t("63 former provinces"))}">${Object.entries(geo.name63).sort((a, b) => a[1].localeCompare(b[1], "vi")).map(([g, n]) => opt(`63-${g}`, n, P.lvl === "63" && P.code === g)).join("")}</optgroup></select></label>`;
    const rel = P.lvl === "34"
      ? (P.members.length > 1 ? `${esc(t("Merged on 1 July 2025 from:"))} ${P.members.map((g) => `<button type="button" class="an-link" data-act="chart" data-p="63-${esc(g)}">${esc(geo.name63[g])}</button>`).join(", ")}.`
        : esc(t("Kept its borders in the July 2025 merger: each chart draws the longer of its two series (the 2025 province or the former one) and says which.")))
      : `${esc(t("A former province (before 1 July 2025), now part of"))} <button type="button" class="an-link" data-act="chart" data-p="${esc(P.parent)}">${esc(geo.name34[P.parent] || "")}</button>.`;
    const cards = C.GROUPS.filter(([g]) => g !== "lens").map(([g, gl]) => {
      const list = charts.map((c, i) => [c, i]).filter(([c]) => c.th.group === g)
        .sort((a, b) => (Object.keys(b[0].values).length > 0) - (Object.keys(a[0].values).length > 0) || t(a[0].th.label).localeCompare(t(b[0].th.label), "vi"));
      return list.length ? `<section class="an-grp"><h3>${esc(t(gl))}</h3><div class="an-grid">${list.map(([c, i]) => card(c, i, y0, y1)).join("")}</div></section>` : "";
    }).join("");
    return `<div class="an-row">${sel}<label class="an-ctl"><span>${esc(t("Find a series"))}</span><input type="search" class="an-q" value="${esc(S.q)}" autocomplete="off"></label></div>
      <p class="an-muted">${rel}</p>
      <p class="an-key"><i class="k-p" aria-hidden="true"></i>${esc(P.name)} <i class="k-n" aria-hidden="true"></i>${esc(t("Vietnam (NSO)"))} <i class="k-o" aria-hidden="true"></i>${esc(t("preliminary or estimate"))}${year() != null ? ` <i class="k-y" aria-hidden="true"></i>${esc(t("year on the map"))}` : ""}</p>
      <p class="an-muted">${esc(t("Gaps are years NSO does not publish for this place; nothing is filled in. Each chart has its own scale."))}</p>
      ${dl("province", t("All series for this place"))}
      ${cards}
      <p class="an-muted an-none" hidden>${esc(t("No series matches."))}</p>
      <p class="an-src">${esc(t("Source"))}: ${C.sourceList([...new Set(charts.flatMap((c) => C.sourceIds(c.th, Object.keys(c.values), app.data.sources || [])))], app.data.sources || []).map((s) => `${esc(t(s.title))} (${esc(t(s.license))})`).join("; ")}</p>`;
  }
  function card(c, i, y0, y1) {
    const n = Object.keys(c.values).length;
    const where = c.how ? `${c.name}: ${c.how}` : "";
    const showNat = c.th.national && !c.th.total;
    return `<article class="an-card" data-i="${i}" data-name="${esc(`${t(c.th.label)} ${c.th.label} ${c.th.id}`.toLowerCase())}">
      <h4>${esc(t(c.th.label))}</h4>
      <div class="an-unit">${esc(C.unitText(c.th))}${where ? ` · <span class="an-how">${esc(where)}</span>` : ""}</div>
      ${n ? lineSvg(c, y0, y1, showNat) : `<p class="an-muted an-nodata">${esc(c.lvl === "34" && place(S.p)?.members?.length > 1 ? t("Published only for the 63 former provinces: open one above.") : t("No data for this place."))}</p>`}
      ${c.th.total && c.th.national ? `<p class="an-muted">${esc(t("Vietnam's total is not drawn: a sum of all provinces, off this scale."))}</p>` : ""}
      ${noteHtml(c.th)}
      <div class="an-cardft">${n ? `<details data-tab="${i}"><summary>${esc(t("Data table"))}</summary></details>` : ""}
        <button type="button" class="an-link" data-act="rank" data-id="${esc(c.th.id)}">${esc(t("Rank provinces"))} ›</button></div></article>`;
  }
  function lineSvg(c, y0, y1, showNat) {
    const W = 280, H = 118, L = 44, R = 8, Tp = 8, B = 18;
    const nat = showNat ? c.th.national : {};
    const vals = [...Object.values(c.values), ...Object.entries(nat).filter(([y]) => +y >= y0 && +y <= y1).map(([, v]) => v)].filter(Number.isFinite);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (lo === hi) { lo -= Math.abs(lo) * 0.1 || 1; hi += Math.abs(hi) * 0.1 || 1; }
    const ticks = C.niceTicks(lo, hi, 3);
    lo = Math.min(lo, ticks[0]); hi = Math.max(hi, ticks.at(-1));
    const X = (y) => L + ((y - y0) / Math.max(1, y1 - y0)) * (W - L - R), Y = (v) => Tp + (1 - (v - lo) / (hi - lo)) * (H - Tp - B);
    // a line joins two years only when they are next to each other: a missing year is a gap, not a slope
    const path = (obj) => {
      let d = "", prev = null;
      for (let y = y0; y <= y1; y++) {
        const v = obj[String(y)];
        if (!Number.isFinite(v)) { prev = null; continue; }
        d += `${prev == null ? "M" : "L"}${X(y).toFixed(1)},${Y(v).toFixed(1)}`;
        prev = y;
      }
      return d;
    };
    const id = svgId();
    const ys = Object.keys(c.values).sort();
    const desc = t("{place}: {first} in {y0}, {last} in {y1}; {n} years with data.", { place: c.name, first: C.fmt(c.th, c.values[ys[0]]), y0: ys[0], last: C.fmt(c.th, c.values[ys.at(-1)]), y1: ys.at(-1), n: ys.length });
    const my = year();
    const xt = [y0, Math.round((y0 + y1) / 2), y1].filter((v, k, a) => a.indexOf(v) === k);
    return `<svg class="an-svg" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${id}t ${id}d"><title id="${id}t">${esc(`${t(c.th.label)}, ${c.name}`)}</title><desc id="${id}d">${esc(desc)}</desc>
      ${ticks.map((v) => `<line class="g" x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text class="ty" x="${L - 4}" y="${(Y(v) + 3).toFixed(1)}">${esc(C.num(v))}</text>`).join("")}
      ${xt.map((y) => `<text class="tx" x="${X(y).toFixed(1)}" y="${H - 4}">${y}</text>`).join("")}
      ${my != null && my >= y0 && my <= y1 ? `<line class="yr" x1="${X(my).toFixed(1)}" x2="${X(my).toFixed(1)}" y1="${Tp}" y2="${H - B}"/>` : ""}
      ${showNat ? `<path class="ln n" d="${path(nat)}"/>` : ""}<path class="ln p" d="${path(c.values)}"/>
      ${ys.map((y) => { const s = C.statusOf(c.th, c.lvl, y); return `<circle class="pt${s && s !== "final" ? " o" : ""}" cx="${X(+y).toFixed(1)}" cy="${Y(c.values[y]).toFixed(1)}" r="2.4"><title>${esc(`${y}: ${C.fmt(c.th, c.values[y])}${s && s !== "final" ? ` (${t(s)})` : ""}`)}</title></circle>`; }).join("")}</svg>`;
  }
  function fillTable(det) {
    if (det.querySelector("table")) return;
    const c = charts[+det.dataset.tab];
    if (!c) return;
    const ys = [...new Set([...Object.keys(c.values), ...Object.keys(c.th.national || {})])].filter((y) => y in c.values).sort();
    det.insertAdjacentHTML("beforeend", `<table class="an-tab"><caption class="sr-only">${esc(`${t(c.th.label)}, ${c.name} (${C.unitText(c.th)})`)}</caption>
      <thead><tr><th scope="col">${esc(t("Year"))}</th><th scope="col">${esc(c.name)}</th><th scope="col">${esc(t("Vietnam"))}</th></tr></thead>
      <tbody>${ys.map((y) => { const s = C.statusOf(c.th, c.lvl, y); return `<tr><th scope="row">${y}</th><td>${esc(C.fmt(c.th, c.values[y]))}${s && s !== "final" ? ` <small>${esc(t(s))}</small>` : ""}</td><td>${esc(C.fmt(c.th, c.th.national?.[y]))}</td></tr>`; }).join("")}</tbody></table>`);
  }
  function filterCards() {
    const f = S.q.trim().toLowerCase();
    let shown = 0;
    dock?.querySelectorAll(".an-card").forEach((el) => { const on = !f || el.dataset.name.includes(f); el.hidden = !on; shown += on; });
    dock?.querySelectorAll(".an-grp").forEach((g) => { g.hidden = !g.querySelector(".an-card:not([hidden])"); });
    const none = q(".an-none");
    if (none) none.hidden = shown > 0;
  }

  // --- scatter -------------------------------------------------------------------------------------------------
  function scatterState() {
    const tx = themes.get(S.x) || themes.get(DEF.x), ty = themes.get(S.y) || themes.get(DEF.y);
    const ys = C.pairYears(tx, ty), asked = year();
    const yr = asked != null && ys.includes(String(asked)) ? String(asked) : ys.at(-1) ?? null;
    const log = { x: tx.scale === "log" && S.log.x !== false, y: ty.scale === "log" && S.log.y !== false };
    const sc = C.scatter(tx, ty, geo, yr, S.lv, log);
    sc.dropped = log.x || log.y ? C.scatter(tx, ty, geo, yr, S.lv).n - sc.n : 0; // values ≤ 0 have no place on a log axis
    const frames = ["34", "63"].filter((l) => C.commonFrame(tx, ty, yr, l) === l);
    return { tx, ty, ys, asked, yr, log, sc, frames };
  }
  function scatterView() {
    const { tx, ty, ys, asked, yr, log, sc, frames } = scatterState();
    const both = tx.kind === "lens" && ty.kind === "lens";
    const yearCtl = both ? "" : ys.length ? `<label class="an-ctl"><span>${esc(t("Year"))}</span><select data-k="year">${opt("", t("Latest ({year})", { year: ys.at(-1) }), asked == null || !ys.includes(String(asked)))}${ys.slice().reverse().map((y) => opt(y, y, String(asked) === y)).join("")}</select></label>` : "";
    const logs = [["x", tx], ["y", ty]].filter(([, th]) => th.scale === "log").map(([k, th]) => `<label class="an-chk"><input type="checkbox" data-k="log${k}"${log[k] ? " checked" : ""}> ${esc(t("Log scale: {name}", { name: t(th.label) }))}</label>`).join("");
    const rTxt = sc.r == null ? "–" : C.num(Math.round(sc.r * 100) / 100);
    return `<div class="an-row">${themeSelect("x", tx.id, t("Across (X)"))}${themeSelect("y", ty.id, t("Up (Y)"))}</div>
      <div class="an-row">${yearCtl}${frameToggle(frames, sc.lvl)}</div>${logs ? `<div class="an-row">${logs}</div>` : ""}
      ${asked != null && !both && yr !== String(asked) ? `<p class="an-warn">${esc(ys.length ? t("No pair of figures for {year}; showing {shown}.", { year: asked, shown: yr }) : t("These two themes have no year in common."))}</p>` : ""}
      ${sc.yearX !== sc.yearY ? `<p class="an-warn">${esc(t("Different dates: {x} for X, {y} for Y.", { x: sc.yearX, y: sc.yearY }))}</p>` : ""}
      ${sc.n ? scatterSvg(tx, ty, sc, log) : `<p class="an-muted">${esc(t("No province has both figures in one frame."))}</p>`}
      <p class="an-stat"><b>r = ${esc(rTxt)}</b> · n = ${sc.n}${sc.lvl ? ` · ${esc(frameName(sc.lvl))}` : ""}${log.x || log.y ? ` · ${esc(t("r of the logarithms on the log axes"))}` : ""}</p>
      ${sc.dropped ? `<p class="an-warn">${esc(t("{n} provinces with a value of zero or less are left out: a log axis cannot place them.", { n: sc.dropped }))}</p>` : ""}
      <p class="an-caution">${esc(t("Correlation is not causation."))} ${esc(t("Pearson's r measures how closely the points follow a straight line (−1 to 1); a third factor, such as how urban a province is, can drive both."))}</p>
      ${noteHtml(tx)}${ty.note !== tx.note ? noteHtml(ty) : ""}
      ${sc.n ? `<details data-sc><summary>${esc(t("Data table"))}</summary>${scatterTable(tx, ty, sc)}</details>` : ""}
      ${sc.n ? dl("scatter", t("These points")) : ""}
      ${sourceLine(tx, [sc.yearX], sc.lvl)}${sourceLine(ty, [sc.yearY], sc.lvl)}`;
  }
  function scatterSvg(tx, ty, sc, log) {
    const W = 520, H = 360, L = 58, R = 14, Tp = 12, B = 42;
    const axis = (vals, isLog) => {
      let lo = Math.min(...vals), hi = Math.max(...vals);
      if (lo === hi) { lo -= Math.abs(lo) * 0.1 || 1; hi += Math.abs(hi) * 0.1 || 1; }
      if (isLog) return { lo, hi, ticks: C.logTicks(lo, hi), f: Math.log10 };
      const ticks = C.niceTicks(lo, hi, 5);
      return { lo: Math.min(lo, ticks[0]), hi: Math.max(hi, ticks.at(-1)), ticks, f: (v) => v };
    };
    const ax = axis(sc.pts.map((p) => p.x), log.x), ay = axis(sc.pts.map((p) => p.y), log.y);
    const X = (v) => L + ((ax.f(v) - ax.f(ax.lo)) / (ax.f(ax.hi) - ax.f(ax.lo))) * (W - L - R);
    const Y = (v) => Tp + (1 - (ay.f(v) - ay.f(ay.lo)) / (ay.f(ay.hi) - ay.f(ay.lo))) * (H - Tp - B);
    const id = svgId();
    const pts = sc.pts.map((p) => {
      const lbl = `${p.name}: ${t(tx.label)} ${C.fmt(tx, p.x)}, ${t(ty.label)} ${C.fmt(ty, p.y)}`;
      const x = X(p.x), y = Y(p.y), right = x > W * 0.7;
      return `<g class="an-pt" tabindex="0" role="img" aria-label="${esc(lbl)}"><title>${esc(lbl)}</title><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5"/>
        <text x="${(x + (right ? -8 : 8)).toFixed(1)}" y="${(y - 7).toFixed(1)}" text-anchor="${right ? "end" : "start"}">${esc(p.name)}</text></g>`;
    }).join("");
    return `<svg class="an-sc" viewBox="0 0 ${W} ${H}" role="group" aria-labelledby="${id}t"><title id="${id}t">${esc(t("{y} against {x}, {n} provinces", { y: t(ty.label), x: t(tx.label), n: sc.n }))}</title>
      ${ax.ticks.map((v) => `<line class="g" x1="${X(v).toFixed(1)}" x2="${X(v).toFixed(1)}" y1="${Tp}" y2="${H - B}"/><text class="tx" x="${X(v).toFixed(1)}" y="${H - B + 14}">${esc(C.fmt(tx, v))}</text>`).join("")}
      ${ay.ticks.map((v) => `<line class="g" x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text class="ty" x="${L - 5}" y="${(Y(v) + 3).toFixed(1)}">${esc(C.fmt(ty, v))}</text>`).join("")}
      <text class="ax" x="${(L + W - R) / 2}" y="${H - 6}">${esc(`${t(tx.label)} (${C.unitText(tx)}${log.x ? `, ${t("log")}` : ""})`)}</text>
      <text class="ax" transform="translate(12 ${(Tp + H - B) / 2}) rotate(-90)">${esc(`${t(ty.label)} (${C.unitText(ty)}${log.y ? `, ${t("log")}` : ""})`)}</text>
      ${pts}</svg>`;
  }
  function scatterTable(tx, ty, sc) {
    return `<table class="an-tab"><caption class="sr-only">${esc(`${t(tx.label)} × ${t(ty.label)}`)}</caption><thead><tr><th scope="col">${esc(t("Province"))}</th>
      <th scope="col">${esc(`${t(tx.label)} (${C.unitText(tx)})`)}</th><th scope="col">${esc(`${t(ty.label)} (${C.unitText(ty)})`)}</th></tr></thead>
      <tbody>${sc.pts.map((p) => `<tr><th scope="row">${esc(p.name)}</th><td>${esc(C.fmt(tx, p.x))}</td><td>${esc(C.fmt(ty, p.y))}</td></tr>`).join("")}</tbody></table>`;
  }

  // --- downloads ---------------------------------------------------------------------------------------------------
  function download(what, fmtName) {
    const src = app.data.sources || [];
    let tab = null, name = "";
    if (what === "rank" || what === "series") {
      const { th, y, lvl } = rankState();
      if (!lvl) return;
      tab = what === "rank" ? C.rankTable(th, geo, y, lvl, src) : C.seriesTable(th, geo, lvl, src);
      name = what === "rank" ? `${th.id}_${y}_${lvl}` : `${th.id}_${lvl}_all-years`;
    } else if (what === "scatter") {
      const { tx, ty, sc } = scatterState();
      tab = C.scatterTable(tx, ty, geo, sc, src);
      name = `${tx.id}_x_${ty.id}_${sc.yearX}`;
    } else if (what === "province") {
      const P = place(S.p) || place("HN");
      const cs = S.view === "chart" ? charts : [...themes.values()].filter((th) => th.kind === "series").map((th) => chartFor(th, P));
      tab = C.provinceTable(cs.filter((c) => Object.keys(c.values).length), P.name, src);
      name = `province_${S.p}`;
    }
    if (tab) save(tab, name, fmtName);
  }
  function save(tab, name, fmtName) {
    const csv = fmtName === "csv";
    const blob = new Blob([csv ? C.toCsv(tab) : C.toJson(tab)], { type: csv ? "text/csv;charset=utf-8" : "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `atlasvn_${name}.${fmtName}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  // --- mode, hash, entry points ------------------------------------------------------------------------------------
  app.registerMode(MODE, {
    enter() {
      app.timeline?.replay?.close?.();
      buildDock();
      render();
    },
    exit() {
      const hadFocus = !!dock?.contains(document.activeElement);
      if (dock) { dock.classList.remove("an-dock"); dock.innerHTML = ""; dock = null; app.ui.undock("left"); }
      syncMap(); // (no dock: the split closes, the pair's outline goes)
      syncYields();
      btn?.setAttribute("aria-pressed", "false");
      if (hadFocus) (opener?.isConnected ? opener : btn)?.focus?.({ preventScroll: true });
    },
  });
  app.on("mode", ({ name }) => btn?.setAttribute("aria-pressed", String(name === MODE)));

  /** Open a view (from a button: one history entry for the opening, replaced by later changes). */
  async function open(view, opts = {}) {
    if (!(await ready())) return false;
    const { fromHash, ...o } = opts;
    if (view === "overview") view = "nation"; // (an old link)
    Object.assign(S, o, { view });
    if (COMPARE.includes(view)) S.cmp = view;
    defaults(fromHash);
    if (view === "rank") {
      const th = themes.get(S.theme);
      if (!fromHash && th.lens && app.state.lens?.id !== th.lens) app.setLens(th.lens);
    }
    if (!themes.has(S.x)) S.x = DEF.x;
    if (!themes.has(S.y)) S.y = DEF.y;
    if (app.mode !== MODE) {
      if (!opts.fromHash) opener = document.activeElement;
      app.setMode(MODE);
    } else if (opts.fromHash) render();
    else {
      // already open, under a province sheet picked since (phones: its Charts / Compare tabs did nothing visible):
      // back above it, as app.ui.dock() puts a newly opened dock
      document.body.classList.add("dock-front");
      changed();
    }
    if (!opts.fromHash) setTimeout(() => q(".an-tabs [aria-pressed=true]")?.focus({ preventScroll: true }), 0);
    return true;
  }
  // the top bar's 📊 slot (app/api.js SLOTS): the selected place's charts, else the national figures
  const btn = app.ui.addTopButton?.({ id: "btn-data",
    title: t("National figures, province charts, compare, rankings, downloads and sources"),
    onClick: () => (app.mode === MODE ? app.setMode(null) : open(selectedPlace() ? "chart" : "nation", { p: selectedPlace(), theme: null })) });

  // The hash: an= opens a view; its other keys are read from the link the page was opened or navigated with.
  const linkParam = (k) => new URLSearchParams(location.hash.slice(1)).get(k);
  app.hash.register("an", {
    get: () => (app.mode === MODE ? S.view : null),
    set(v) {
      if (v === "overview") v = "nation";
      if (!VIEWS.includes(v)) { if (app.mode === MODE) app.setMode(null); return; }
      const o = { fromHash: true, lv: linkParam("lv") };
      if (v === "nation") o.stat = linkParam("st") || "population";
      if (v === "sources") o.page = linkParam("pg");
      if (v === "chart") o.p = linkParam("p");
      if (v === "rank") o.theme = linkParam("s") || null;
      if (v === "rank") o.tbl = linkParam("tb") === "1";
      if (v === "scatter") { o.x = linkParam("x") || DEF.x; o.y = linkParam("y") || DEF.y; }
      Object.assign(o, linked(v));
      open(v, o).then((ok) => { if (ok) app.hash.update(true); }); // a corrected link (pg=bogus) rewrites its own entry, no new one
    },
  });
  // a link's two provinces (pp=A,B) and split's right side (cmp=<lens|terrain>~<year|now>)
  function linked(v) {
    if (v === "pair") { const [pa, pb] = String(linkParam("pp") || "").split(","); return { pa, pb }; }
    if (v !== "split") return {};
    const [l, y] = String(linkParam("cmp") || "").split("~");
    const lens = l && l !== "terrain" && app.data.lenses?.lenses?.some((x) => x.id === l) ? l : null;
    return { right: { lens, year: /^\d{4}$/.test(y || "") ? +y : null } };
  }
  /** Old links story=split / story=pair (ext/story calls this too, on Back / Forward): the same view here. */
  async function legacy(v) {
    if (v !== "split" && v !== "pair") return false;
    const ok = await open(v, { fromHash: true, ...linked(v) });
    if (ok) app.hash.update(true); // rewrite the entry as an=…
    return ok;
  }
  const inView = (v) => app.mode === MODE && S.view === v;
  app.hash.register("p", { get: () => (inView("chart") ? S.p : null), set() {} });
  app.hash.register("s", { get: () => (inView("rank") && themes?.get(S.theme)?.lens !== app.state.lens?.id ? S.theme : null), set() {} });
  app.hash.register("x", { get: () => (inView("scatter") ? S.x : null), set() {} });
  app.hash.register("y", { get: () => (inView("scatter") ? S.y : null), set() {} });
  app.hash.register("tb", { get: () => (inView("rank") && S.tbl ? "1" : null), set() {} });
  app.hash.register("pp", { get: () => (inView("pair") ? `${S.pa},${S.pb}` : null), set() {} });
  app.hash.register("cmp", { get: () => (inView("split") && split?.on ? `${split.right.lens || "terrain"}~${split.right.year ?? "now"}` : null), set() {} });
  app.hash.register("lv", { get: () => ((inView("rank") || inView("scatter")) && S.lv ? S.lv : null), set() {} });
  app.hash.register("st", { get: () => (inView("nation") ? S.stat : null), set() {} });
  app.hash.register("pg", { get: () => (inView("sources") && app.pedia?.pages ? app.pedia.pages.slug(S.page) : null), set() {} });
  // links of the Almanac when it was a dialog (almanac=<page>, pedia=<page>): its tab here, rewritten as an=sources
  for (const k of ["almanac", "pedia"]) app.hash.register(k, { get: () => null, set: (v) => { if (v) open("sources", { fromHash: true, page: v }).then((ok) => ok && app.hash.update(true)); } });

  // the map's lens and the timeline's year drive the open view
  app.on("lens", (lens) => {
    if (!inView("rank") || !themes) return;
    const th = themeOfLens(lens?.id);
    if (th && th.id !== S.theme) { S.theme = th.id; S.lv = null; }
    render();
  });
  app.on("year", () => { if (app.mode === MODE) render(); });
  app.on("lens", () => { if (inView("split")) render(); }); // the split's left side is the map's own lens

  // Province panel: the "Biểu đồ" and "So sánh với…" tabs (ui/statePanel.js) open the charts and the pair here.
  addStateTab({ id: "chart", order: 20, icon: "📈", label: t("Charts"), title: t("Every yearly series for this place, with Vietnam's figure beside it"),
    run: (idx) => open("chart", { p: raw.states[idx]?.abbr }) });
  addStateTab({ id: "compare", order: 30, icon: "⇆", label: t("Compare with…"), title: t("This province beside another one: key figures side by side"),
    run: (idx) => open("pair", { pa: raw.states[idx]?.abbr, pb: null }) });
  // A former province's seat (the city panel): "Charts 2010–2025" under the name.
  const panel = document.getElementById("city-panel");
  const addPanelButton = () => {
    const head = panel?.querySelector(".cp-head");
    if (!head || head.querySelector(".an-open") || panel.dataset.kind === "state") return;
    const p = app.state.selectedCity?.counties?.[0] ? `63-${app.state.selectedCity.counties[0]}` : null;
    if (!p) return;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "an-open";
    b.innerHTML = `<span aria-hidden="true">📈</span> ${esc(t("Charts 2010–2025"))}<span class="an-go" aria-hidden="true">›</span>`;
    b.title = t("Every yearly series for this place, with Vietnam's figure beside it");
    b.onclick = () => open("chart", { p });
    head.appendChild(b);
  };
  if (panel) { new MutationObserver(addPanelButton).observe(panel, { childList: true }); addPanelButton(); }

  // Lens legend: "Rank the provinces" for a province theme.
  const legend = document.getElementById("legend");
  const addLegendLink = () => {
    if (!legend || legend.hidden || legend.querySelector(".an-lg") || !themes) return;
    const id = app.state.lens?.id, th = themeOfLens(id);
    if (!th) return;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "an-lg";
    b.textContent = `${t("Rankings / table")} ›`;
    b.title = t("Rank the provinces on this theme, as bars or a sortable table");
    b.onclick = () => open("rank", { theme: th.id });
    legend.appendChild(b);
  };
  if (legend) {
    new MutationObserver(addLegendLink).observe(legend, { childList: true });
    ready().then(addLegendLink); // timeline.json is already loading (ext/timeline): the theme list is cheap
  }

  injectStyle();
  /** Download one lens per province (the table view's "Tải dữ liệu"): the year asked, else the timeline's year, else
   *  the latest; the frame with data that year (34 first). Same columns, sources, licence and attribution as the rank
   *  download. Resolves false when the lens has no per-province figures. */
  async function downloadLens(lensId, { year: y = year(), format = "csv" } = {}) {
    if (!(await ready())) return false;
    const th = await ensure(themeOfLens(lensId));
    if (!th) return false;
    const yr = C.yearFor(th, y) ?? C.yearFor(th, null), lvl = C.framesAt(th, yr)[0];
    if (!lvl) return false;
    save(C.rankTable(th, geo, yr, lvl, app.data.sources || []), `${th.id}_${yr}_${lvl}`, format === "json" ? "json" : "csv");
    return true;
  }
  // Share & download: "Download the data" opens the Download tab (the selected place pre-picked) and takes focus to its
  // first CSV button.
  const emb = document.getElementById("share-pop")?.querySelector('[data-act="embed"]');
  if (emb) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "sp-item an-share";
    b.innerHTML = `<span class="emoji" aria-hidden="true">⤓</span><span>${esc(t("Download the data"))} <span class="muted">CSV, JSON</span></span>`;
    b.addEventListener("click", async () => {
      app.share?.close?.(false);
      const p = selectedPlace();
      if (!(await open("download", p ? { p } : {}))) return;
      setTimeout(() => { const d = q(".an-dl button"); d?.scrollIntoView({ block: "center" }); d?.focus({ preventScroll: true }); }, 50);
    });
    emb.after(b);
  }
  // The former table view's API: the current theme as the hub's table (nothing on Terrain or a theme it cannot rank).
  app.tableView = {
    async open() { return (await ready()) && !!themeOfLens(app.state.lens?.id) && open("rank", { theme: null, tbl: true }); },
    close() { if (inView("rank")) app.setMode(null); },
  };
  app.analysis = { open, legacy, download: downloadLens, get view() { return app.mode === MODE ? S.view : null; }, get stat() { return app.mode === MODE && S.view === "nation" ? S.stat : null; },
    themes: () => themes, get split() { return split; } };
  app.emit?.("analysis:ready"); // main.js replays a yields-row or Almanac click made before this
  const sv = app.hash.value("story");
  if (sv === "split" || sv === "pair") legacy(sv);
}

function injectStyle() {
  const css = `
.an-dock { padding: 0; }
/* the width follows the window like buildDock()'s (a zoom from 100 to 150 % kept the 1366 px width, 574 px of a 960 px
   window, and left no map beside an open province panel); advisors.css does the same for its dock */
@media (min-width: 701px) and (min-height: 501px), (min-width: 1001px) { .app-dock.an-dock { width: clamp(420px, 42vw, 620px); } }
.an-root { padding: 10px 14px 16px; font-size: 13px; color: var(--ink); }
.an-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.an-head h2 { margin: 0; font: 600 18px var(--serif); color: var(--gold-bright); }
.an-tabs, .an-seg { display: flex; flex-wrap: wrap; gap: 4px; margin: 8px 0; }
.an-tabs button, .an-seg button, .an-dl button { font: inherit; font-size: 12.5px; color: var(--ink); background: rgba(0,0,0,.25); border: 1px solid rgba(201,164,92,.45);
  border-radius: 999px; padding: 4px 11px; cursor: pointer; min-height: 30px; }
.an-tabs button[aria-pressed="true"], .an-seg button[aria-pressed="true"] { background: rgba(201,164,92,.3); border-color: var(--gold-bright); color: var(--gold-bright); }
.an-tabs button:hover, .an-seg button:hover, .an-dl button:hover { border-color: var(--gold-bright); }
.an-row { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: flex-end; }
.an-ctl { display: flex; flex-direction: column; gap: 2px; font-size: 11.5px; color: var(--ink-dim); margin: 4px 0; min-width: 0; flex: 1 1 180px; }
.an-ctl b { color: var(--ink); font-size: 13px; }
.an-ctl select, .an-ctl input { font: inherit; font-size: 13px; color: var(--ink); background: #18232f; border: 1px solid rgba(201,164,92,.45); border-radius: 4px; padding: 5px 6px; min-height: 32px; max-width: 100%; }
.an-chk { font-size: 12px; color: var(--ink-dim); display: inline-flex; gap: 6px; align-items: center; min-height: 28px; }
.an-cap { margin: 6px 0 2px; }
.an-muted, .an-src { color: var(--ink-dim); font-size: 11.5px; line-height: 1.4; margin: 6px 0; }
.an-src { word-break: break-word; }
.an-note { font-size: 11.5px; line-height: 1.4; color: #f2c98a; margin: 4px 0; }
.an-warn { font-size: 12px; color: #f2c98a; margin: 4px 0; }
.an-caution { font-size: 12.5px; color: var(--ink); border-left: 3px solid var(--gold); padding: 4px 8px; background: rgba(201,164,92,.08); margin: 6px 0; }
.an-stat { font-size: 14px; color: var(--gold-bright); margin: 6px 0 2px; font-variant-numeric: tabular-nums; }
.an-link { background: none; border: 0; padding: 0; color: var(--gold-bright); cursor: pointer; font: inherit; text-align: left; text-decoration: underline; text-underline-offset: 2px; }
.an-bars .lb { overflow: hidden; }
.an-bars .an-link { color: var(--ink); text-decoration: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; display: inline-block; vertical-align: bottom; }
.an-bars .an-link:hover, .an-bars .an-link:focus-visible { color: var(--gold-bright); text-decoration: underline; }
.an-bar { cursor: default; }
.an-mk { position: absolute; top: -3px; bottom: -3px; width: 2px; margin-left: -1px; background: #7fd0ff; border-radius: 1px; }
.an-mkkey { font-size: 12px; margin: 4px 0; display: flex; align-items: center; gap: 6px; }
.an-mk-k { display: inline-block; width: 2px; height: 14px; background: #7fd0ff; }
.an-dl { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: 8px 0 2px; font-size: 12px; color: var(--ink-dim); }
.an-dl span { margin-right: 2px; }
.an-lic a { color: var(--gold-bright); }
.an-lic .lic-sa, .an-lic .lic-nc { font-weight: 600; }
.an-lic .lic-note { display: block; color: #f2c98a; }
.an-files summary { cursor: pointer; min-height: 32px; display: flex; align-items: center; }
.an-flist { list-style: none; padding: 0; margin: 4px 0; }
.an-flist li { font-size: 11.5px; color: var(--ink-dim); line-height: 1.4; padding: 5px 0; border-top: 1px solid rgba(201,164,92,.18); word-break: break-word; }
.an-flist code { color: var(--ink); font-size: 12px; }
.an-key { font-size: 11.5px; color: var(--ink-dim); display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: center; }
.an-key i { display: inline-block; width: 16px; height: 0; border-top: 2px solid #ecd08e; margin-right: -4px; }
.an-key i.k-n { border-top: 2px dashed #7fd0ff; }
.an-key i.k-o { width: 7px; height: 7px; border: 1.5px solid #ecd08e; border-radius: 50%; }
.an-key i.k-y { width: 0; height: 12px; border: 0; border-left: 1px dashed #c9a45c; }
.an-grp h3 { font: 600 14px var(--serif); color: var(--gold-bright); margin: 12px 0 6px; }
.an-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 8px; }
.an-card { border: 1px solid rgba(201,164,92,.25); border-radius: 6px; padding: 6px 8px; background: rgba(0,0,0,.18); }
.an-card h4 { margin: 0; font-size: 12.5px; color: var(--ink); }
.an-unit { font-size: 10.5px; color: var(--ink-dim); margin-bottom: 2px; }
.an-how { color: #f2c98a; }
.an-svg, .an-sc { width: 100%; height: auto; display: block; overflow: visible; }
.an-svg .g, .an-sc .g { stroke: rgba(201,164,92,.16); stroke-width: 1; }
.an-svg text, .an-sc text { fill: #b9ab88; font: 9.5px var(--sans); }
.an-sc text { font-size: 11px; }
.an-svg .ty, .an-sc .ty { text-anchor: end; }
.an-svg .tx, .an-sc .tx, .an-sc .ax { text-anchor: middle; }
.an-sc .ax { fill: var(--ink); font-size: 11.5px; }
.an-svg .ln { fill: none; stroke-width: 1.8; stroke-linejoin: round; }
.an-svg .ln.p { stroke: #ecd08e; }
.an-svg .ln.n { stroke: #7fd0ff; stroke-dasharray: 4 3; stroke-width: 1.4; }
.an-svg .pt { fill: #ecd08e; }
.an-svg .pt.o { fill: #16212d; stroke: #ecd08e; stroke-width: 1.3; }
.an-svg .yr { stroke: #c9a45c; stroke-dasharray: 2 2; }
.an-cardft { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; font-size: 11.5px; margin-top: 2px; }
.an-cardft summary { cursor: pointer; color: var(--ink-dim); }
.an-tab { border-collapse: collapse; font-size: 11.5px; margin: 4px 0; width: 100%; font-variant-numeric: tabular-nums; }
.an-tab th, .an-tab td { padding: 2px 6px; border-bottom: 1px solid rgba(201,164,92,.15); text-align: right; }
.an-tab th[scope="row"], .an-tab thead th:first-child { text-align: left; font-weight: 400; }
.an-tab small { color: var(--ink-dim); }
.an-pt circle { fill: rgba(236,208,142,.75); stroke: #17110a; stroke-width: 1; }
.an-pt text { opacity: 0; fill: var(--ink); paint-order: stroke; stroke: #101820; stroke-width: 3px; pointer-events: none; }
.an-pt:hover circle, .an-pt:focus circle { fill: #7fd0ff; }
.an-pt:hover text, .an-pt:focus text { opacity: 1; }
.an-pt:focus { outline: none; }
.an-pt:focus-visible circle { stroke: #fff; stroke-width: 2; }
.an-open { display: flex; align-items: center; gap: 6px; width: 100%; margin-top: 6px; font: inherit; font-size: 13px; color: var(--gold-bright); background: rgba(201,164,92,.1);
  border: 1px solid rgba(201,164,92,.45); border-radius: 6px; padding: 6px 10px; cursor: pointer; text-align: left; }
.an-open:hover { background: rgba(201,164,92,.2); }
.an-open .an-go { margin-left: auto; }
.an-btn { font: inherit; font-size: 12.5px; color: var(--gold-bright); background: rgba(201,164,92,.1); border: 1px solid rgba(201,164,92,.45); border-radius: 4px; padding: 4px 10px; min-height: 32px; cursor: pointer; }
.an-btn:hover { background: rgba(201,164,92,.22); }
.an-tscroll { max-height: min(60vh, 560px); overflow: auto; margin: 4px 0; }
.an-rt { font-size: 12.5px; }
.an-rt caption { text-align: left; color: var(--ink-dim); font-size: 11.5px; padding: 0 0 4px; }
.an-rt thead th { position: sticky; top: 0; background: #1c2938; padding: 0; }
.an-rt th button { all: unset; box-sizing: border-box; display: block; width: 100%; padding: 4px 6px; cursor: pointer; font-weight: 600; color: var(--gold-bright); }
.an-rt th button:focus-visible { outline: 2px solid var(--gold-bright); outline-offset: -2px; }
.an-rt th.n button { text-align: right; }
.an-rt .ar { opacity: .85; margin-left: 4px; }
.an-rt td:first-child { text-align: left; color: var(--ink-dim); width: 3em; }
.an-adv { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 230px), 1fr)); gap: 6px; margin: 8px 0; }
.an-advb { display: block; text-align: left; font: inherit; color: var(--ink); background: rgba(0,0,0,.22); border: 1px solid rgba(201,164,92,.35); border-left: 4px solid var(--adv, #c9a45c);
  border-radius: 5px; padding: 7px 9px; cursor: pointer; }
.an-advb:hover, .an-advb:focus-visible { background: rgba(201,164,92,.14); }
.an-advb b { font: 600 14px var(--serif); color: var(--gold-bright); }
.an-role { color: var(--ink-dim); font-size: 12px; }
.an-blurb { display: block; color: var(--ink-dim); font-size: 12px; margin-top: 2px; }
.an-go { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 12.5px; margin: 6px 0; }
.an-pick { align-items: flex-end; }
.an-pick .icon-btn { margin-bottom: 4px; }
.an-dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 5px; vertical-align: baseline; }
.an-dot.a, .an-pbar.a { background: #e0b75a; } .an-dot.b, .an-pbar.b { background: #6fc3c9; }
.an-pair { width: 100%; border-collapse: collapse; font-size: 12.5px; margin: 6px 0; }
.an-pair th, .an-pair td { padding: 4px 3px; border-bottom: 1px solid rgba(201,164,92,.18); vertical-align: top; }
.an-pair thead th { color: var(--gold-bright); font: 600 12.5px var(--serif); text-align: right; }
.an-pair thead th:first-child, .an-pair tbody th { text-align: left; font-weight: 400; }
.an-pair td { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.an-pair td.better { font-weight: 700; color: #f2d27a; }
.an-yr { color: var(--ink-dim); font-size: 10.5px; }
.an-pbars { display: grid; gap: 2px; margin-top: 3px; }
.an-pbar { display: block; height: 4px; border-radius: 2px; min-width: 1px; }
.an-fs { border: 1px solid rgba(201,164,92,.35); border-radius: 5px; margin: 8px 0 0; padding: 4px 8px 8px; }
.an-fs legend { color: var(--gold-bright); font: 600 13px var(--serif); padding: 0 4px; }
.an-ramp { height: 10px; border-radius: 3px; margin-top: 6px; }
.an-ramp-ends { display: flex; justify-content: space-between; font-size: 11px; color: var(--ink-dim); }
.an-lg { display: block; margin: 6px 0 0 auto; background: none; border: 0; color: var(--gold-bright); font: inherit; font-size: 12px; cursor: pointer; text-decoration: underline; padding: 2px 0; }
@media (max-width: 700px), (max-height: 500px) and (max-width: 1000px) { .an-root { padding: 14px 12px 16px; } .an-grid { grid-template-columns: 1fr 1fr; } .an-ctl { flex-basis: 140px; } }
@media (max-width: 420px) { .an-grid { grid-template-columns: 1fr; } }
.an-tabs { gap: 3px; border-bottom: 1px solid var(--line); padding-bottom: 8px; }
.an-sub, .an-stats, .an-pg { margin-top: 0; }
.an-sub button, .an-stats button, .an-pg button { font-size: 12px; min-height: 28px; padding: 3px 10px; }
.an-h3 { margin: 16px 0 4px; font: normal 12px var(--serif); letter-spacing: .16em; text-transform: uppercase; color: var(--gold); }
.an-dlsec { border-top: 1px solid var(--line); margin-top: 10px; }
.an-dlsec:first-of-type { border-top: 0; }
.yr-root .yr-head, .yr-root .yr-total, .yr-root .yr-sec, .yr-root .yr-foot { padding-left: 14px; padding-right: 14px; }
.yr-root .yr-def, .yr-root .yr-src { margin-left: 14px; margin-right: 14px; }`;
  const el = document.createElement("style");
  el.id = "analysis-style";
  el.textContent = css;
  document.head.appendChild(el);
}
