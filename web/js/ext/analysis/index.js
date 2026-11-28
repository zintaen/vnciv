// Analysis ("Biểu đồ & xếp hạng"): a left dock with three views over timeline.json's yearly series (and the province
// lenses that have none):
//  * chart   every series of one province 2010–2025 as small multiples, Vietnam's NSO figure dashed beside it
//  * rank    one theme, one year: the provinces as a ranked bar list, Vietnam's figure (or the provinces' mean) marked
//  * scatter two themes, one year: provinces as points, Pearson r and n, "correlation is not causation"
// and CSV / JSON downloads (built in the browser, core.js). Hash keys: an=chart&p=<abbr | 63-<iso>>,
// an=rank (+ the map's lens= and the timeline's year=; s=<series> for a series with no map lens), an=scatter&x=&y=
// (+ year=); lv=63|34 when the frame was picked by hand. Opening pushes one history entry; changes inside replace it.
// Entry points: the More menu, a button in the province / former-province panel, a link under the lens legend.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import * as C from "./core.js";

const MODE = "analysis";
const VIEWS = ["chart", "rank", "scatter"];
const DEF = { theme: "grdp_per_capita", x: "grdp_per_capita", y: "trained_labour_share" };
const svgId = (() => { let k = 0; return () => `an${++k}`; })();

export async function install(app) {
  const raw = app.w.raw;
  const geo = C.makeGeo(raw);
  let T = null, themes = null, themesKey = -1;
  const S = { view: "rank", p: null, theme: null, x: DEF.x, y: DEF.y, lv: null, log: {}, q: "" };
  let dock = null, opener = null, localYear = null;

  async function ready() {
    T ??= await app.loadData("timeline");
    if (!T?.series) return false;
    const L = app.data.lenses?.lenses || [];
    if (themesKey !== L.length) { themes = C.buildThemes({ T, N: app.data.nation, lenses: L }); themesKey = L.length; }
    return true;
  }
  async function ensure(th) {
    if (th?.kind === "lens" && !th.levels) C.fillLens(th, { values: th.level === "34" ? await app.lensValues(th.id) : null, raw, cities: app.data.cities });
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
    dock = app.ui.dock("left", { width: wide, label: t("Charts and rankings") });
    dock.classList.add("an-dock");
    dock.innerHTML = `<div class="sheet-grip" aria-hidden="true"></div><div class="an-root">
      <div class="an-head"><h2 id="an-h">${esc(t("Charts and rankings"))}</h2>
        <button type="button" class="icon-btn an-close" aria-label="${esc(t("Close"))}" title="${esc(t("Close (Esc)"))}">✕</button></div>
      <div class="an-tabs" role="group" aria-label="${esc(t("View"))}">${VIEWS.map((v) => `<button type="button" data-view="${v}">${esc(t(TAB[v]))}</button>`).join("")}</div>
      <div class="an-body" aria-live="off"></div></div>`;
    q(".an-close").onclick = () => app.setMode(null);
    q(".an-tabs").onclick = (e) => { const b = e.target.closest("[data-view]"); if (b && b.dataset.view !== S.view) go(b.dataset.view); };
    // (app.ui.dock hands back the same element on every open: named handlers, so a second open adds none)
    dock.addEventListener("change", onControl);
    dock.addEventListener("input", onInput);
    dock.addEventListener("click", onClick);
    dock.addEventListener("toggle", onToggle, true);
  }
  function onInput(e) { if (e.target.matches(".an-q")) { S.q = e.target.value; filterCards(); } }
  function onToggle(e) { if (e.target.matches?.("details[data-tab]") && e.target.open) fillTable(e.target); }
  const TAB = { chart: "Province charts", rank: "Rankings", scatter: "Two themes" };

  function onControl(e) {
    const el = e.target, k = el.dataset.k;
    if (!k) return;
    if (k === "year") return setYear(el.value);
    if (k === "p") { S.p = el.value; return changed(); }
    if (k === "theme") return pickTheme(el.value);
    if (k === "x" || k === "y") { S[k] = el.value; return changed(); }
    if (k === "logx" || k === "logy") { S.log[k.slice(3)] = el.checked; return render(); }
  }
  function onClick(e) {
    const b = e.target.closest("button[data-act], button[data-lv]");
    if (!b) return;
    if (b.dataset.lv) { S.lv = b.dataset.lv; return changed(); }
    const a = b.dataset.act;
    if (a === "chart") { S.p = b.dataset.p; go("chart"); }
    else if (a === "rank") { pickTheme(b.dataset.id, "rank"); }
    else if (a === "dl") download(b.dataset.what, b.dataset.fmt);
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
    if (view === "chart" && !S.p) S.p = selectedPlace() || "HN";
    if (view === "rank" && !S.theme) S.theme = (themeOfLens(app.state.lens?.id) || themes.get(DEF.theme)).id;
    changed();
  }

  let renderSeq = 0;
  async function render() {
    if (!dock) return;
    const seq = ++renderSeq;
    q(".an-tabs").querySelectorAll("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === S.view)));
    const ths = S.view === "rank" ? [themes.get(S.theme)] : S.view === "scatter" ? [themes.get(S.x), themes.get(S.y)] : [];
    await Promise.all(ths.filter(Boolean).map(ensure));
    if (seq !== renderSeq || !dock) return;
    const body = q(".an-body");
    const keep = document.activeElement && dock.contains(document.activeElement) ? document.activeElement : null;
    const focusSel = keep?.dataset.k ? `[data-k="${keep.dataset.k}"]` : keep?.dataset.lv ? `[data-lv="${keep.dataset.lv}"]` : null;
    body.innerHTML = S.view === "chart" ? chartView() : S.view === "rank" ? rankView() : scatterView();
    if (S.view === "chart") filterCards();
    if (focusSel) body.querySelector(focusSel)?.focus({ preventScroll: true });
  }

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
    return `${themeSelect("theme", th.id, t("Theme"))}
      <div class="an-row">${yearSelect(C.themeYears(th), missing ? null : asked, C.yearFor(th, null))}${frameToggle(frames, lvl)}</div>
      ${missing && asked != null ? `<p class="an-warn">${esc(t("No figure for {year}; showing the latest year, {latest}.", { year: asked, latest: y }))}</p>` : ""}
      <p class="an-cap"><b>${esc(t(th.label))}</b>, ${esc(y)}${st ? ` (${esc(t(st))})` : ""} · ${esc(C.unitText(th))}${lvl ? ` · ${esc(frameName(lvl))}` : ""}</p>
      ${noteHtml(th)}
      ${R.mark ? `<p class="an-mkkey"><b class="an-mk-k" aria-hidden="true"></b>${esc(markLabel)}: <b>${esc(C.fmt(th, R.mark.v))}</b></p>` : ""}
      ${R.rows.length ? `<div class="adv-bars an-bars${div ? " div" : ""}" role="list" aria-label="${esc(t("{name}, provinces ranked, {year}", { name: t(th.label), year: y }))}">${bars}</div>`
        : `<p class="an-muted">${esc(t("No data."))}</p>`}
      ${dl("rank", t("This year"))}${lvl ? dl("series", t("Every year")) : ""}
      ${sourceLine(th, [y], lvl)}
      ${th.kind === "lens" ? `<p class="an-muted">${esc(t("A map theme without a yearly series: one date only."))}</p>` : ""}`;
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
      const P = place(S.p);
      tab = C.provinceTable(charts.filter((c) => Object.keys(c.values).length), P.name, src);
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
      btn?.setAttribute("aria-pressed", "false");
      if (hadFocus) (opener?.isConnected ? opener : btn)?.focus?.({ preventScroll: true });
    },
  });
  app.on("mode", ({ name }) => btn?.setAttribute("aria-pressed", String(name === MODE)));

  /** Open a view (from a button: one history entry for the opening, replaced by later changes). */
  async function open(view, opts = {}) {
    if (!(await ready())) return false;
    Object.assign(S, opts, { view });
    if (view === "chart") S.p = place(S.p) ? S.p : selectedPlace() || "HN";
    if (view === "rank") {
      const th = themes.get(S.theme) || themeOfLens(app.state.lens?.id) || themes.get(DEF.theme);
      S.theme = th.id;
      if (!opts.fromHash && th.lens && app.state.lens?.id !== th.lens) app.setLens(th.lens);
    }
    if (!themes.has(S.x)) S.x = DEF.x;
    if (!themes.has(S.y)) S.y = DEF.y;
    if (app.mode !== MODE) {
      if (!opts.fromHash) opener = document.activeElement;
      app.setMode(MODE);
    } else if (opts.fromHash) render();
    else changed();
    if (!opts.fromHash) setTimeout(() => q(".an-tabs [aria-pressed=true]")?.focus({ preventScroll: true }), 0);
    return true;
  }
  const btn = app.ui.addTopButton?.({ id: "btn-analysis", menu: true, icon: "📊", label: t("Charts and rankings"),
    title: t("Charts of every yearly series per province, rankings, two themes compared, and downloads (CSV, JSON)"),
    onClick: () => (app.mode === MODE ? app.setMode(null) : open(selectedPlace() ? "chart" : "rank", { p: selectedPlace(), theme: null })) });

  // The hash: an= opens a view; its other keys are read from the link the page was opened or navigated with.
  const linkParam = (k) => new URLSearchParams(location.hash.slice(1)).get(k);
  app.hash.register("an", {
    get: () => (app.mode === MODE ? S.view : null),
    set(v) {
      if (!VIEWS.includes(v)) { if (app.mode === MODE) app.setMode(null); return; }
      const o = { fromHash: true, lv: linkParam("lv") };
      if (v === "chart") o.p = linkParam("p");
      if (v === "rank") o.theme = linkParam("s") || null;
      if (v === "scatter") { o.x = linkParam("x") || DEF.x; o.y = linkParam("y") || DEF.y; }
      open(v, o);
    },
  });
  const inView = (v) => app.mode === MODE && S.view === v;
  app.hash.register("p", { get: () => (inView("chart") ? S.p : null), set() {} });
  app.hash.register("s", { get: () => (inView("rank") && themes?.get(S.theme)?.lens !== app.state.lens?.id ? S.theme : null), set() {} });
  app.hash.register("x", { get: () => (inView("scatter") ? S.x : null), set() {} });
  app.hash.register("y", { get: () => (inView("scatter") ? S.y : null), set() {} });
  app.hash.register("lv", { get: () => ((inView("rank") || inView("scatter")) && S.lv ? S.lv : null), set() {} });

  // the map's lens and the timeline's year drive the open view
  app.on("lens", (lens) => {
    if (!inView("rank") || !themes) return;
    const th = themeOfLens(lens?.id);
    if (th && th.id !== S.theme) { S.theme = th.id; S.lv = null; }
    render();
  });
  app.on("year", () => { if (app.mode === MODE) render(); });

  // Province panel: "Charts 2010–2025" under the name (a 2025 province, or a former one from its seat's panel).
  const panel = document.getElementById("city-panel");
  const addPanelButton = () => {
    const head = panel?.querySelector(".cp-head");
    if (!head || head.querySelector(".an-open")) return;
    const p = panel.dataset.kind === "state" ? (app.state.selectedState != null ? raw.states[app.state.selectedState]?.abbr : null)
      : app.state.selectedCity?.counties?.[0] ? `63-${app.state.selectedCity.counties[0]}` : null;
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
    b.textContent = `${t("Rank the provinces")} ›`;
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
  app.analysis = { open, download: downloadLens, get view() { return app.mode === MODE ? S.view : null; }, themes: () => themes };
}

function injectStyle() {
  const css = `
.an-dock { padding: 0; }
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
.an-lg { display: block; margin: 6px 0 0 auto; background: none; border: 0; color: var(--gold-bright); font: inherit; font-size: 12px; cursor: pointer; text-decoration: underline; padding: 2px 0; }
@media (max-width: 700px), (max-height: 500px) and (max-width: 1000px) { .an-root { padding: 14px 12px 16px; } .an-grid { grid-template-columns: 1fr 1fr; } .an-ctl { flex-basis: 140px; } }
@media (max-width: 420px) { .an-grid { grid-template-columns: 1fr; } }`;
  const el = document.createElement("style");
  el.id = "analysis-style";
  el.textContent = css;
  document.head.appendChild(el);
}
