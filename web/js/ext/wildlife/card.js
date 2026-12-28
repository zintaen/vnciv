// The species / migration card of ext/wildlife: a click on an animal (or a flock on its route) opens what wildlife.json
// says: names (vi, en, scientific), the IUCN category, the months it is there, where to watch it (each place flies the
// map there), its behaviour, the quoted sentences with their sources and licences, the GBIF records behind it, and
// "Xem cận cảnh trong Nhập vai", which opens the role-play mode with the nearest scene open
// (app.game.open({city}): the game starts where the player is, never a teleport; game files are not touched).
// One card at a time; app.layout places it (slot tl, a user card); Esc closes it.
import { opensIn } from "../../core/gamestate.js";
import { t, lang } from "../../i18n.js";
import { esc, int } from "../../format.js";
import { monthRuns } from "./plan.js";
import { addPhoto } from "../../app/photo.js";

const CSS = `
.wl-card { position: fixed; z-index: 30; top: 120px; left: 12px; width: 320px; max-width: calc(100vw - 24px); max-height: 72vh; overflow: auto;
  padding: 10px 32px 10px 12px; font-size: 12.5px; line-height: 1.4; box-sizing: border-box; }
.wl-card[hidden] { display: none; }
.wl-card .wl-x { position: absolute; top: 6px; right: 6px; border: 0; background: none; color: inherit; font-size: 15px; cursor: pointer; padding: 4px 6px; }
.wl-card .wl-h { display: flex; gap: 8px; align-items: flex-start; margin-bottom: 4px; }
.wl-card .wl-ic { font-size: 22px; line-height: 1; }
.wl-card .wl-h b { font-size: 14px; display: block; }
.wl-card .wl-sci { font-style: italic; opacity: .8; }
.wl-card .wl-st { display: inline-block; padding: 1px 7px; border-radius: 9px; font-size: 11.5px; font-weight: 600; color: #fff; margin: 2px 0 4px; }
.wl-card .wl-m { display: grid; grid-template-columns: repeat(12, 1fr); gap: 2px; margin: 4px 0 2px; }
.wl-card .wl-m span { text-align: center; font-size: 10px; padding: 2px 0; border-radius: 3px; background: rgba(127,127,127,.15); }
.wl-card .wl-m span.on { background: #4f8a5a; color: #fff; }
.wl-card .wl-m span.pk { background: #2f6b3a; color: #fff; font-weight: 700; }
.wl-card .wl-m span.now { outline: 2px solid #c9a24a; outline-offset: -1px; }
.wl-card h4 { margin: 8px 0 2px; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; opacity: .75; }
.wl-card ul { margin: 2px 0; padding-left: 16px; }
.wl-card li { margin: 2px 0; }
.wl-card .wl-fly { background: none; border: 0; padding: 0; color: inherit; text-decoration: underline; cursor: pointer; font: inherit; text-align: left; }
.wl-card blockquote { margin: 4px 0; padding: 3px 8px; border-left: 3px solid #c9a24a; font-style: italic; }
.wl-card .wl-src { font-size: 11.5px; opacity: .85; overflow-wrap: anywhere; }
.wl-card .wl-src a { color: inherit; }
.wl-card .wl-note { font-size: 11.5px; opacity: .72; margin-top: 4px; }
.wl-card .wl-act { margin-top: 8px; display: flex; flex-direction: column; gap: 3px; }
.wl-card .wl-act small { opacity: .75; }
`;

export const GROUP_ICON = { bird: "🐦", mammal: "🐘", reptile: "🐢", fish: "🐟" };
const STATUS_COL = { CR: "#b3261e", EN: "#d0602a", VU: "#c79a1c", NT: "#7a8f3a", LC: "#3d7a4a", DD: "#777777", NE: "#777777" };

export const nameOf = (o) => (lang === "en" ? o.en || o.vi : o.vi || o.en) || "";
const otherName = (o) => (lang === "en" ? o.vi : o.en) || "";
const safeUrl = (u) => (/^https:\/\//.test(u || "") ? u : null);
const link = (u, text) => (safeUrl(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text));

let monthFmt = null;
export function monthsText(list) {
  const runs = monthRuns(list);
  if (!runs.length) return t("all year");
  if (lang === "en") {
    monthFmt ||= new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" });
    const M = (m) => monthFmt.format(new Date(Date.UTC(2026, m - 1, 15)));
    return runs.map(([a, b]) => (a === b ? M(a) : `${M(a)}–${M(b)}`)).join(", ");
  }
  return t("month {list}", { list: runs.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(", ") });
}
function strip(months, peak, now) {
  let h = "";
  for (let m = 1; m <= 12; m++) {
    const on = !months?.length || months.includes(m), pk = peak?.includes(m);
    h += `<span class="${pk ? "pk" : on ? "on" : ""}${m === now ? " now" : ""}">${m}</span>`;
  }
  return `<div class="wl-m" aria-hidden="true">${h}</div>`;
}
function quote(c) {
  if (!c) return "";
  return `<blockquote lang="${esc(c.lang || "vi")}">“${esc(c.q)}”</blockquote>`
    + `<div class="wl-src">${esc(t("Source"))}: ${link(c.url, c.title)} (${esc(c.license || "")})</div>`;
}

export function createCard(app, D, month) {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);
  const card = document.createElement("div");
  card.className = "panel wl-card";
  card.hidden = true;
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", t("Species card"));
  document.body.appendChild(card);
  let cur = null, manifest = null;
  const close = () => { card.hidden = true; cur = null; app.requestDraw?.(); };
  app.ui?.esc?.register({ id: "wildlife-card", el: card, isOpen: () => !card.hidden, close });
  app.layout?.add({ id: "wildlife-card", el: card, slot: "tl", order: 1, kind: "user", minW: 220, minH: 140, close });
  app.on?.("mode", close);

  const site = (id) => D().sites.find((s) => s.id === id);
  const region = (id) => D().regions.find((r) => r.id === id);
  const anchor = (l) => (l.site ? site(l.site) : region(l.region));

  async function scene(x, y) {
    try { manifest ||= await fetch(new URL("data/game/manifest.json", document.baseURI)).then((r) => (r.ok ? r.json() : null)); } catch { manifest = null; }
    let best = null, bd = Infinity;
    for (const c of manifest?.cities || []) {
      if (!c.map) continue;
      const d = (c.map.x - x) ** 2 + (c.map.y - y) ** 2;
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

  function speciesHtml(sp, at) {
    const d = D(), links = d.links.filter((l) => l.sp === sp.id), now = month();
    const here = links.find((l) => (l.site || l.region) === at) || links[0];
    const st = sp.iucn || { code: "NE" };
    const rows = links.map((l, k) => {
      const a = anchor(l);
      if (!a) return "";
      const gen = l.region ? ` <small>(${esc(t("generalised: sensitive species"))})</small>` : "";
      return `<li><button type="button" class="wl-fly" data-k="${k}">${esc(nameOf(a))}</button> · ${esc(monthsText(l.months))}${gen}</li>`;
    }).join("");
    const mig = d.migrations.filter((m) => m.species.includes(sp.id));
    const beh = sp.behaviour ? `<h4>${esc(t("Behaviour"))}</h4><div>${esc(lang === "en" ? sp.behaviour.en : sp.behaviour.vi)}</div>${quote(sp.behaviour.cite)}` : "";
    const srcs = links.map((l) => {
      const a = anchor(l);
      let h = `<div><b>${esc(nameOf(a || {}))}</b></div>`;
      if (l.how === "gbif") h += `<div class="wl-src">${esc(t("GBIF: {n} occurrence records (CC0 / CC BY) within this place", { n: int(l.gbif) }))}</div>`;
      else h += quote(l.cite);
      if (l.season_cite) h += quote(l.season_cite);
      if (l.note) h += `<div class="wl-note">${esc(lang === "en" ? l.note.en : l.note.vi)}</div>`;
      if (l.gbif > 0 && l.how !== "gbif") h += `<div class="wl-src">${esc(t("GBIF: {n} occurrence records (CC0 / CC BY) within this place", { n: int(l.gbif) }))}</div>`;
      return h;
    }).join("");
    return `<button type="button" class="wl-x" aria-label="${esc(t("Close"))}">✕</button>`
      + `<div class="wl-h"><span class="wl-ic" aria-hidden="true">${GROUP_ICON[sp.group] || "🐾"}</span><div><b>${esc(nameOf(sp))}</b>`
      + `<span>${esc(otherName(sp))}</span> · <span class="wl-sci">${esc(sp.sci)}</span></div></div>`
      + `<span class="wl-st" style="background:${STATUS_COL[st.code] || "#777777"}">IUCN ${esc(st.code)} · ${esc(lang === "en" ? st.en : st.vi)}</span>`
      + `<h4>${esc(t("Season"))}${here?.months ? ` · ${esc(nameOf(anchor(here) || {}))}` : ""}</h4>${strip(here?.months, here?.peak, now)}`
      + `<div>${esc(monthsText(here?.months))}${here?.peak ? ` · ${esc(t("peak"))} ${esc(monthsText(here.peak))}` : ""}</div>`
      + `<h4>${esc(t("Where to watch"))}</h4><ul>${rows}</ul>`
      + (mig.length ? `<div class="wl-note">${esc(t("Migration"))}: ${mig.map((m) => esc(nameOf(m))).join("; ")}</div>` : "")
      + (sp.sensitive ? `<div class="wl-note">${esc(sp.generalise === "region"
        ? t("A sensitive species: shown only at the level of the provinces its source names, never a precise place.")
        : t("A sensitive species: shown only at the protected area its source names, never a precise point."))}</div>` : "")
      + beh
      + `<h4>${esc(t("Sources"))}</h4>${srcs}`
      + `<div class="wl-note">${esc(lang === "en" ? d.notes.en : d.notes.vi)}</div>`
      + `<div class="wl-act"><button type="button" class="btn wl-game"><span aria-hidden="true">🎮</span> ${esc(t("See it up close in Role-play"))}</button><small class="wl-sub" aria-live="polite"></small></div>`;
  }

  function migrationHtml(m, phaseText) {
    const now = month(), d = D();
    const stops = (m.stops || []).map((s, k) => {
      const a = site(s.site);
      const how = s.how === "gbif" ? t("months from GBIF records") : s.how === "neighbour" ? t("months of the neighbouring Xuân Thủy (same river mouth)")
        : s.how === "flyway" ? t("the flyway's season (the source gives no months here)") : t("months from the quoted source");
      return `<li><button type="button" class="wl-fly" data-s="${k}">${esc(nameOf(a || {}))}</button> · ${esc(monthsText(s.months))} <small>(${esc(how)})</small></li>`;
    }).join("");
    const sps = m.species.map((id) => d.species.find((s) => s.id === id)).filter(Boolean).map((s) => esc(nameOf(s))).join(", ");
    const cites = [m.cite, ...(m.stops || []).map((s) => s.cite), ...(m.stops || []).map((s) => s.season_cite)].filter(Boolean);
    const seen = new Set(), uniq = cites.filter((c) => (seen.has(c.q) ? false : seen.add(c.q)));
    return `<button type="button" class="wl-x" aria-label="${esc(t("Close"))}">✕</button>`
      + `<div class="wl-h"><span class="wl-ic" aria-hidden="true">🧭</span><div><b>${esc(nameOf(m))}</b><span>${sps}</span></div></div>`
      + `<h4>${esc(t("Season"))}</h4>${strip(m.months, m.peak, now)}<div>${esc(monthsText(m.months))}${phaseText ? ` · <b>${esc(phaseText)}</b>` : ""}</div>`
      + (m.level ? `<div class="wl-note">${esc(t("Flood level by month from the living map's Mekong flood season; more fish as the water rises."))}</div>` : "")
      + (stops ? `<h4>${esc(t("Stopovers"))}</h4><ul>${stops}</ul>` : "")
      + `<h4>${esc(t("Sources"))}</h4>${uniq.map(quote).join("")}`
      + `<div class="wl-note">${esc(t(m.paths?.length && m.id === "ca_linh" ? "The shoals follow the Mekong and Bassac channels of the base map; their number and pace are illustrative." : "The route is an illustrative line through the real places in order: the sources give the places and months, not the tracks."))}</div>`
      + `<div class="wl-act"><button type="button" class="btn wl-game"><span aria-hidden="true">🎮</span> ${esc(t("See it up close in Role-play"))}</button><small class="wl-sub" aria-live="polite"></small></div>`;
  }

  const where = () => {
    if (!cur) return null;
    if (cur.kind === "species") {
      const l = D().links.find((x) => x.sp === cur.sp.id && (x.site || x.region) === cur.at) || D().links.find((x) => x.sp === cur.sp.id);
      return l ? anchor(l) : null;
    }
    const s = cur.m.stops?.[0];
    return s ? site(s.site) : null;
  };
  const flyTo = (a) => {
    if (!a) return;
    const r = Math.max(4, a.r_km || 20) * 5 * 2.2; // km → map units, with room around
    app.fitBounds?.(a.x - r, a.y - r, a.x + r, a.y + r, { maxScale: 4 });
  };

  card.addEventListener("click", async (ev) => {
    if (ev.target.closest(".wl-x")) return close();
    const fly = ev.target.closest(".wl-fly");
    if (fly && cur) {
      if (cur.kind === "species") flyTo(anchor(D().links.filter((l) => l.sp === cur.sp.id)[+fly.dataset.k]));
      else flyTo(site(cur.m.stops[+fly.dataset.s].site));
      return;
    }
    const go = ev.target.closest(".wl-game");
    if (!go || !cur) return;
    go.disabled = true;
    const a = where(), sc = a ? await scene(a.x, a.y) : null, g = await gameApi();
    go.disabled = false;
    if (!g) { card.querySelector(".wl-sub").textContent = t("The role-play mode is not available right now."); return; }
    close();
    g.open(sc ? { city: sc.id, start: sc.id } : {});
  });

  function show(html) {
    card.innerHTML = html;
    card.hidden = false;
    app.layout?.schedule?.();
    card.querySelector(".wl-game")?.focus({ preventScroll: true });
    const a = where(), mine = cur;
    if (a) scene(a.x, a.y).then((sc) => {
      const sub = cur === mine && card.querySelector(".wl-sub");
      if (!sub) return;
        if (sc && opensIn(sc.id)) { sub.textContent = t("Role-play opens in {place}.", { place: sc.name }); return; }
        const b = card.querySelector(".wl-game"), had = b === document.activeElement; b.hidden = true; if (had) card.querySelector(".wl-x")?.focus({ preventScroll: true }); // (it would open elsewhere: a kept place is never left for a link)
    });
  }
  return {
    openSpecies(sp, at) {
      cur = { kind: "species", sp, at };
      show(speciesHtml(sp, at));
      addPhoto(card, `species:${sp.id}`, { name: nameOf(sp), put: (f) => card.querySelector(".wl-h")?.after(f) }).then(() => app.layout?.schedule?.());
    },
    openMigration(m, phaseText) { cur = { kind: "migration", m }; show(migrationHtml(m, phaseText)); },
    close,
    get item() { return cur; },
    el: card,
  };
}
