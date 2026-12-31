// The card of "Hôm nay ở quê bạn" (P1; ext/home/index.js loads it on first need): the ask, today in the home province,
// the two actions. createCard(app, {mem, save, home}) → {mount(host, opts)}.
import { t, lang } from "../../i18n.js";
import { opensIn } from "../../core/gamestate.js";
import { esc, fixed, int, viOrder } from "../../format.js";
import { rainLevel, vnTimeText, vnTimeLabel, loadClockDocs } from "../../core/clock.js";
import { answer } from "../npc/lines.js";
import { today } from "./today.js";

const STAGE = { plant: "being planted", grow: "growing", ripe: "ripening", harvest: "being harvested", fallow: "fields resting" };

export function createCard(app, { mem, save, home }) {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);

  let docs = null;
  const data = () => (docs ||= Promise.all([
    loadClockDocs({ base: new URL("data/", document.baseURI).href }),
    app.loadData("regions").catch(() => null), app.loadData("home").catch(() => null),
    fetch(new URL("data/game/manifest.json", document.baseURI)).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]).then(([c, regions, homeD, man]) => ({ ...c, regions, home: homeD, man })));

  const states = () => app.data.states || [];
  const ownerAt = (x, y) => { const c = app.w.grid.cellAt(x, y); return c >= 0 ? app.w.raw.owner[c] : -1; };
  const name = (o) => (lang === "en" && o.en) || o.vi;
  const link = (url, text) => (/^https?:\/\//.test(url || "") ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text));
  // a sources.json entry as a link (short: the label shown instead of its long title)
  const srcLink = (id, short) => { const s = (app.data.sources || []).find((x) => x.id === id); return s ? link(s.homepage, short || t(s.title)) : esc(short || ""); };
  const when = (n) => (n === 0 ? t("today") : n === 1 ? t("tomorrow") : t("in {n} days", { n }));

  function askHtml(cur) {
    mem.asked = 1;
    save();
    const opts = states().map((s) => s.name).sort(viOrder).map((n) => {
      const s = states().find((x) => x.name === n);
      return `<option value="${esc(s.abbr)}"${s.abbr === cur ? " selected" : ""}>${esc(n)}</option>`;
    }).join("");
    return `<label class="hm-ask">${esc(t("Which province is home? See what today is like there."))}
        <select class="hm-pick"><option value="">${esc(t("Choose a province…"))}</option>${opts}</select></label>
      <p class="hm-note">${esc(t("Kept on this device only."))} <button type="button" class="hm-link hm-skip">${esc(t(cur ? "Cancel" : "Skip"))}</button></p>`;
  }

  async function bodyHtml(abbr, compact) {
    const idx = states().findIndex((s) => s.abbr === abbr), st = states()[idx];
    if (!st) return null;
    const D = await data(), now = Date.now();
    const centre = (D.man?.cities || []).find((c) => c.kind === "centre" && c.state_abbr === abbr);
    const T = today(now, { p: idx, abbr, lon: centre?.lon, lat: centre?.lat, paddy: st.paddy }, D, ownerAt);
    const date = new Date(now).toLocaleDateString(lang === "vi" ? "vi-VN" : "en-GB", { timeZone: "Asia/Ho_Chi_Minh", weekday: "long", day: "numeric", month: "numeric", year: "numeric" });
    const li = [];
    li.push(["🌕", `${esc(t("Rằm (15th)"))}: ${esc(when(T.moon.ram))} · ${esc(t("Mùng 1"))}: ${esc(when(T.moon.mung1))}`]);
    const w = T.weather;
    li.push([w ? (rainLevel(w.mm) > 0 ? "🌧" : w.cloud >= 70 ? "☁️" : "🌤") : "🌤", w ? `${esc(t("{t} °C, cloud {c} %", { t: fixed(w.t), c: int(w.cloud) }))}${rainLevel(w.mm) > 0 ? `, ${esc(t("rain {mm} mm/h", { mm: fixed(w.mm, 1) }))}` : ""}`
      + ` <span class="hm-src">— ${srcLink("noaa_gfs", "GFS (NOAA)")}, ${esc(vnTimeText(w.validAt, lang))}</span>` : `<span class="muted">${esc(t("No fresh weather reading right now."))}</span>`]);
    if (T.rice) li.push(["🌾", `${esc(t("Rice: {stage} ({region} calendar)", { stage: t(STAGE[T.rice.stage]), region: t(D.living.crop_calendar.regions[T.rice.region].name) }))} <span class="hm-src">— ${srcLink("usda_ipad_cropcal", "USDA FAS")}</span>`]);
    if (T.season.length) li.push(["🌸", `${esc(t("In season"))}: ${T.season.slice(0, compact ? 1 : 3).map((s) => link(s.url, name(s))).join(", ")}`]);
    if (T.events.length) li.push(["🏮", `${esc(t("Today"))}: ${T.events.map((e) => (e.src ? `${esc(name(e))} <span class="hm-src">(${srcLink(e.src)})</span>` : link(e.url, name(e)))).join(", ")}`]);
    if (!compact) {
      // the guide's ranked lines (ext/npc lines.js; never its "in the middle on everything" filler), a different one each day
      const G = { states: states(), sources: app.data.sources, raw: app.w.raw, grid: app.w.grid };
      const mid = t("{province} is in the middle of the 34 provinces on every indicator I track.", { province: st.name });
      const facts = [...answer(G, idx, "highlights"), ...answer(G, idx, "economy")].filter((l) => l.src && l.text !== mid);
      const f = facts[Math.floor((now + 7 * 3600e3) / 864e5) % (facts.length || 1)];
      if (f) li.push(["💡", `${esc(f.text)} <span class="hm-src">— ${link(f.src.url, f.src.label)}</span>`]);
    }
    const lunar = `${t("day {d} of lunar month {m}", { d: T.lunar.day, m: T.lunar.month })}${T.lunar.leap ? ` (${t("leap")})` : ""}`;
    return { st, centre, html: `<p class="hm-date">${esc(date)}, ${esc(vnTimeLabel(lang))} · ${esc(lunar)}</p>
      <ul class="hm-list">${li.map(([i, h]) => `<li><span aria-hidden="true">${i}</span><span>${h}</span></li>`).join("")}</ul>
      <div class="hm-act"><button type="button" class="btn hm-fly">📍 ${esc(t("Show on the map"))}</button>
        ${centre && opensIn(centre.id) ? `<button type="button" class="btn hm-game" title="${esc(t("Role-play opens in {place}.", { place: (lang === "en" && centre.name_en) || centre.name }))}">🎮 ${esc(t("See it in Role-play"))}</button>` : ""}</div>` };
  }

  async function gameApi() {
    if (!app.game) {
      try { (await import("../index.js")).hurryLate(); } catch { /* the loader is always there */ }
      await new Promise((res) => { const tm = setTimeout(res, 10000); const off = app.on?.("extensions", () => { if (app.game) { clearTimeout(tm); off?.(); res(); } }); });
    }
    return app.game || null;
  }

  /** Fill host with the section: the ask, or today in the home province. opts {compact, onClose (✕; compact only), done
   *  (before flying / opening the role-play: the welcome card closes)}. */
  function mount(host, opts = {}) {
    let changing = false, centre = null;
    const head = (prov) => `<div class="hm-head"><h2 class="hm-title" id="hm-title-${opts.compact ? "c" : "w"}">${esc(t("Today back home"))}${prov ? ` <span class="hm-prov">· ${esc(prov)}</span>` : ""}</h2>`
      + (prov ? `<button type="button" class="hm-link hm-change">${esc(t("Change"))}</button>` : "")
      + (opts.onClose ? `<button type="button" class="icon-btn hm-x" aria-label="${esc(t("Hide until tomorrow"))}" title="${esc(t("Hide until tomorrow"))}">✕</button>` : "") + `</div>`;
    async function render() {
      const abbr = home();
      if (!abbr || changing) { host.innerHTML = head(null) + askHtml(abbr); return; }
      host.setAttribute("aria-busy", "true");
      const b = await bodyHtml(abbr, opts.compact).catch((err) => { console.warn("home: today", err); return null; });
      host.removeAttribute("aria-busy");
      if (!b) { host.innerHTML = head(null) + askHtml(null); return; }
      centre = b.centre;
      host.innerHTML = head(b.st.name) + b.html;
      app.layout?.schedule?.();
    }
    host.classList.add("hm");
    host.addEventListener("change", (e) => {
      if (!e.target.closest(".hm-pick") || !e.target.value) return;
      mem.p = e.target.value; changing = false; save();
      render().then(() => host.querySelector(".hm-fly")?.focus({ preventScroll: true }));
    });
    host.addEventListener("click", async (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.classList.contains("hm-x")) return opts.onClose?.();
      if (b.classList.contains("hm-change")) { changing = true; await render(); host.querySelector(".hm-pick")?.focus(); return; }
      if (b.classList.contains("hm-skip")) {
        if (changing) { changing = false; return render(); }
        if (opts.onClose) return opts.onClose(); // (asked is already kept: the card does not come back to ask)
        host.remove(); return;
      }
      if (b.classList.contains("hm-fly")) { opts.done?.(); app.selectState?.(home(), { fly: true }); return; }
      if (b.classList.contains("hm-game")) {
        b.disabled = true;
        const g = await gameApi();
        b.disabled = false;
        if (!g) { b.title = t("The role-play mode is not available right now."); return; }
        opts.done?.();
        g.open(centre ? { city: centre.id, start: centre.id } : {});
      }
    });
    return render();
  }
  return { mount };
}

const CSS = `
.hm-card { position: fixed; z-index: 26; bottom: 256px; left: calc(12px + var(--dock-left, 0px)); width: 336px; max-width: calc(100vw - 24px); overflow-y: auto;
  padding: 8px 10px 10px; box-sizing: border-box; font-size: 13px; color: var(--ink); }
.hm-head { display: flex; align-items: center; gap: 8px; }
.hm .hm-title { flex: 1; display: block; margin: 0; font: normal 12.5px/1.4 var(--serif); letter-spacing: .12em; text-transform: uppercase; color: var(--gold-bright); }
.hm-prov { letter-spacing: .04em; text-transform: none; color: var(--ink); }
.hm-link { background: none; border: 0; padding: 2px 4px; min-height: 24px; color: var(--ink-dim); text-decoration: underline; cursor: pointer; font: inherit; font-size: 12px; }
.hm-link:hover, .hm-link:focus-visible { color: var(--gold-bright); }
.hm .hm-x { background: none; border: 0; color: var(--ink-dim); cursor: pointer; font-size: 13px; min-width: 24px; min-height: 24px; }
.hm-date { margin: 4px 0 6px !important; font-size: 12.5px !important; color: var(--ink-dim) !important; }
.hm-list { list-style: none; margin: 0 0 8px; padding: 0; display: grid; gap: 4px; font-size: 13px; line-height: 1.4; }
.hm-list li { display: grid; grid-template-columns: 22px 1fr; align-items: start; }
.hm-list a { color: var(--ink); }
.hm-src { font-size: 11.5px; color: var(--ink-dim); }
.hm-src a { color: var(--ink-dim); }
.hm-act { display: flex; flex-wrap: wrap; gap: 6px; }
.hm-act .btn { font-size: 12.5px; padding: 4px 8px; }
.hm-ask { display: grid; gap: 6px; margin: 6px 0 4px; font-size: 13px; }
.hm-ask select { font: inherit; padding: 4px 6px; min-height: 30px; }
.hm-note { margin: 0 !important; font-size: 12px !important; color: var(--ink-dim) !important; }
.welcome-card .hm { margin: 0 0 14px; padding: 10px 12px; border: 1px solid var(--gold); border-radius: 6px; }`;
