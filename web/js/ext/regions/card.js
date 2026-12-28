// The culture card of ext/regions: a click on a regional item opens what the data says about it (season, market day,
// hours, meal), the quoted source sentence, the sources with their licences and a button "Đến đây trong Nhập vai" that
// opens the role-play mode with the nearest scene open (app.game.open({city}): the game starts where the
// player is, never a teleport). One card at a time; app.layout places it (slot tl, a user card), Esc closes it.
import { opensIn } from "../../core/gamestate.js";
import { t, lang } from "../../i18n.js";
import { addPhoto } from "../../app/photo.js";
import { esc } from "../../format.js";
import { monthRuns, DEFAULT_HOURS } from "./plan.js";

const CSS = `
.rg-card { position: fixed; z-index: 30; top: 120px; left: 12px; width: 300px; max-width: calc(100vw - 24px); max-height: 70vh; overflow: auto;
  padding: 10px 32px 10px 12px; font-size: 12.5px; line-height: 1.4; }
.rg-card .rg-x { position: absolute; top: 6px; right: 6px; border: 0; background: none; color: inherit; font-size: 15px; cursor: pointer; padding: 4px 6px; }
.rg-card .rg-h { display: flex; gap: 8px; align-items: flex-start; margin-bottom: 6px; }
.rg-card .rg-ic { font-size: 22px; line-height: 1; }
.rg-card .rg-h b { font-size: 14px; display: block; }
.rg-card dl { display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; margin: 6px 0; }
.rg-card dt { opacity: .75; } .rg-card dd { margin: 0; }
.rg-card blockquote { margin: 6px 0; padding: 4px 8px; border-left: 3px solid #c9a24a; font-style: italic; }
.rg-card .rg-src { font-size: 11.5px; opacity: .85; overflow-wrap: anywhere; }
.rg-card .rg-src a { color: inherit; }
.rg-card .rg-note { font-size: 11.5px; opacity: .7; margin-top: 4px; }
.rg-card .rg-act { margin-top: 8px; display: flex; flex-direction: column; gap: 3px; }
.rg-card .rg-act small { opacity: .75; }
`;

export const ICON = { landscape: "🏞", architecture: "🏛", market: "🧺", activity: "🛶", food: "🍜" };

// kind → label (t() keys: English; vi-regions.js translates)
export const KIND_LABEL = {
  terrace: "Terraced rice fields", buckwheat: "Buckwheat flowers", karst: "Karst landscape", dunes: "Sand dunes", lagoon: "Lagoon",
  salt: "Salt fields", basalt: "Red basalt plateau", coffee: "Coffee", floating_season: "Flood season (mùa nước nổi)",
  orchard: "Fruit orchards", mangrove: "Mangrove forest", canal: "Canal life",
  stilt: "Stilt houses (nhà sàn)", rong: "Communal house (nhà rông)", ruong: "Wooden house (nhà rường)", oldtown: "Old town (phố cổ)",
  khmer: "Khmer pagoda", cham: "Cham tower",
  highland: "Highland market", floating: "Floating market",
  thung: "Basket boats (thuyền thúng)", xichlo: "Cyclos (xích lô)", horse: "Horses of the highlands", ghe: "Boats of the delta (ghe, xuồng)",
  coffee_pick: "Coffee picking", dish: "Regional dish",
};
const NOTE = {
  landscape: "The months come from the quoted source; the patch, its colours and motion on the map are illustrative.",
  architecture: "A real place of this architecture (see the sources); the icon, smoke and lights on the map are illustrative.",
  market: "The market day comes from the quoted source; hours without a quote are typical. The boats, stalls and people are illustrative.",
  activity: "The place comes from the quoted source; the figures, their number and motion are illustrative.",
  food: "The dish and its home come from the quoted source; the steam at meal hours is illustrative.",
};

const loc = () => (lang === "en" ? "en" : "vi");
let monthFmt = null, dayFmt = null;
function months(list) {
  const runs = monthRuns(list);
  if (lang === "en") {
    monthFmt ||= new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" });
    const M = (m) => monthFmt.format(new Date(Date.UTC(2026, m - 1, 15)));
    return runs.map(([a, b]) => (a === b ? M(a) : `${M(a)}–${M(b)}`)).join(", ");
  }
  return t("month {list}", { list: runs.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(", ") });
}
function weekday(d) {
  dayFmt ||= new Intl.DateTimeFormat(loc(), { weekday: "long", timeZone: "UTC" });
  return dayFmt.format(new Date(Date.UTC(2026, 10, 29 + d))); // 29 Nov 2026 is a Sunday
}
const hm = (h) => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
const safeUrl = (u) => (/^https:\/\//.test(u || "") ? u : null);
const link = (u, text) => (safeUrl(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text));

export function itemName(it) { return (lang === "en" && it.en) || it.vi || it.en || ""; }
export function kindLabel(it) { return t(KIND_LABEL[it.kind] || it.kind); }

export function createCard(app) {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);
  const card = document.createElement("div");
  card.className = "panel rg-card";
  card.hidden = true;
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", t("Culture card"));
  document.body.appendChild(card);
  let cur = null, manifest = null;
  const close = () => { card.hidden = true; cur = null; app.requestDraw?.(); };
  app.ui?.esc?.register({ id: "regions-card", el: card, isOpen: () => !card.hidden, close });
  app.layout?.add({ id: "regions-card", el: card, slot: "tl", order: 1, kind: "user", minW: 220, minH: 140, close });
  app.on?.("mode", close);

  async function scene(it) {
    try { manifest ||= await fetch(new URL("data/game/manifest.json", document.baseURI)).then((r) => (r.ok ? r.json() : null)); } catch { manifest = null; }
    let best = null, bd = Infinity;
    for (const c of manifest?.cities || []) {
      if (!c.map) continue;
      const d = (c.map.x - it.x) ** 2 + (c.map.y - it.y) ** 2;
      if (d < bd) { bd = d; best = c; }
    }
    return best ? { id: best.id, name: (lang === "en" && best.name_en) || best.name } : null;
  }
  async function gameApi() {
    if (app.game) return app.game;
    try { (await import("../index.js")).hurryLate(); } catch { /* the loader is always there */ }
    return new Promise((res) => {
      const done = () => { clearTimeout(tm); off?.(); res(app.game || null); };
      const tm = setTimeout(done, 10000);
      const off = app.on?.("extensions", () => { if (app.game) done(); });
    });
  }

  function html(it) {
    const rows = [];
    const st = app.data.states?.[it.p];
    if (st) rows.push([t("Province"), st.name]);
    if (it.months?.length) rows.push([t("Season"), months(it.months)]);
    if (it.weekday != null) rows.push([t("Market day"), t("every {day}", { day: weekday(it.weekday) })]);
    if (it.lunar) rows.push([t("Lunar date"), t("day {d} of lunar month {m}", { d: it.lunar[1], m: it.lunar[0] })]);
    const hrs = it.hours || (it.cat === "market" ? DEFAULT_HOURS[it.kind] : null);
    if (hrs) rows.push([t("Hours"), `${hm(hrs[0])}–${hm(hrs[1])}${it.hours ? "" : ` (${t("typical")})`}`]);
    if (it.meal === "breakfast") rows.push([t("Meal"), t("breakfast")]);
    return `<button type="button" class="rg-x" aria-label="${esc(t("Close"))}">✕</button>`
      + `<div class="rg-h"><span class="rg-ic" aria-hidden="true">${ICON[it.cat] || "📍"}</span><div><b>${esc(itemName(it))}</b><span class="muted">${esc(kindLabel(it))}</span></div></div>`
      + (rows.length ? `<dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : "")
      + (it.quote ? `<blockquote lang="${/[ăâđêôơư]/i.test(it.quote) ? "vi" : "en"}">“${esc(it.quote)}”</blockquote>` : "")
      + `<div class="rg-src">${esc(t("Source"))}: ${link(it.source, it.source_title || it.source)}${it.license ? ` (${esc(it.license)})` : ""}`
      + (it.place_source && it.place_source !== it.source ? ` · ${esc(t("Location"))}: ${link(it.place_source, it.place_source.replace(/^https:\/\/(www\.)?/, ""))}` : "") + `</div>`
      + `<div class="rg-note">${esc(t(NOTE[it.cat] || NOTE.activity))}</div>`
      + `<div class="rg-act"><button type="button" class="btn rg-game"><span aria-hidden="true">🎮</span> ${esc(t("Go here in Role-play"))}</button><small class="rg-sub" aria-live="polite"></small></div>`;
  }

  card.addEventListener("click", async (ev) => {
    if (ev.target.closest(".rg-x")) return close();
    const go = ev.target.closest(".rg-game");
    if (!go || !cur) return;
    go.disabled = true;
    const it = cur, sc = await scene(it), g = await gameApi();
    go.disabled = false;
    if (!g) { card.querySelector(".rg-sub").textContent = t("The role-play mode is not available right now."); return; }
    close();
    g.open(sc ? { city: sc.id, start: sc.id } : {});
  });

  return {
    open(it) {
      cur = it;
      card.innerHTML = html(it);
      card.hidden = false;
      addPhoto(card, `regions:${it.id}`, { name: itemName(it), put: (f) => card.querySelector(".rg-h")?.after(f) }).then(() => app.layout?.schedule?.());
      app.layout?.schedule?.();
      card.querySelector(".rg-game")?.focus({ preventScroll: true });
      scene(it).then((sc) => {
        const sub = cur === it && card.querySelector(".rg-sub");
        if (!sub) return;
        if (sc && opensIn(sc.id)) { sub.textContent = t("Role-play opens in {place}.", { place: sc.name }); return; }
        const b = card.querySelector(".rg-game"), had = b === document.activeElement; b.hidden = true; if (had) card.querySelector(".rg-x")?.focus({ preventScroll: true }); // (it would open elsewhere: a kept place is never left for a link)
      });
    },
    close,
    get item() { return cur; },
    el: card,
  };
}
