// "📔 Sổ tay của tôi" (loaded on first open by ./index.js). One personal feature with six tabs: 📍 places (P2 memory
// map), 🧭 journey trail (A2, from the role-play's journal and passport), 💌 postcards (P3, from in-game photos),
// 🖼 my photos (P5, EXIF read on the device), 🗓 plan (B5 itinerary over the game's real travel legs) and 🍜 food passport.
// In the atlas it is a left dock (mode "notebook"); in the role-play the game's 📔 shows the same panel in its dialog.
// Its marks on the map show only while it is open, or everywhere once "Show my places" is ticked inside it.
// A postcard link (#pc=…) opens a read-only card at that spot; it never touches the reader's own game or notebook.
import { t, lang } from "../../i18n.js";
import { esc, int, fixed } from "../../format.js";
import { lonLatToMap } from "../../core/util.js";
import { lunarDate, vnParts } from "../../core/clock.js";
import * as S from "./store.js";
import { readExif } from "./exif.js";
import { memIndex, roadsSince, popTrend, geoidOf } from "./mem.js";
import { plan as planRoute } from "./plan.js";
import { loadJ, counts, drawJournal, KINDS as JKINDS } from "../game/journal.js";
import { loadSave } from "../game/logic.js";

const MODE = "notebook";
const TABS = [["places", "📍", "My places"], ["trail", "🧭", "Trail"], ["cards", "💌", "Postcards"], ["photos", "🖼️", "My photos"], ["plan", "🗓️", "Itinerary"], ["food", "🍜", "Dishes"]];
const PLACE_KIND = { born: ["🏠", "Born here"], lived: ["🏡", "Lived here"], visited: ["🧳", "Visited"] };
const INTERESTS = [["food", "🍜", "Dishes"], ["crafts", "🧺", "Craft villages"], ["festivals", "🏮", "Festivals"], ["views", "🏞️", "Landscapes"], ["heritage", "🏛️", "Heritage stamps"]];
const MODE_ICON = { rail: "🚆", air: "✈️", road: "🚌", ferry: "⛴️" };
const CAN = ["Giáp", "Ất", "Bính", "Đinh", "Mậu", "Kỷ", "Canh", "Tân", "Nhâm", "Quý"], CHI = ["Tý", "Sửu", "Dần", "Mão", "Thìn", "Tỵ", "Ngọ", "Mùi", "Thân", "Dậu", "Tuất", "Hợi"];
/** The can–chi name of a lunar year (Giáp Tý = 1984). */
export const canChi = (y) => `${CAN[(((y + 6) % 10) + 10) % 10]} ${CHI[(((y + 8) % 12) + 12) % 12]}`;
const HAND = '"Segoe Print", "Bradley Hand", "Comic Sans MS", "Chalkboard SE", cursive'; // system handwriting faces (no download)

const cache = new Map();
const gj = (p) => { if (!cache.has(p)) cache.set(p, fetch(new URL(`data/${p}`, document.baseURI)).then((r) => (r.ok ? r.json() : null)).catch(() => { cache.delete(p); return null; })); return cache.get(p); };
const date = (ms) => (ms ? new Date(ms).toLocaleDateString(lang === "en" ? "en-GB" : "vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "");
const nameOf = (c) => (lang === "en" && c?.name_en) || c?.name || "";

let A = null, nb = S.load(), V = null; // the app, the notebook state, the open view {root, game, tab, link}
const pins = { places: [], photos: [], trail: [], plan: [], link: null };
let registered = false, overlayOn = false;

// --- the map marks ---------------------------------------------------------------------------------------------------
function overlay(app) {
  if (overlayOn) return;
  overlayOn = true;
  app.registerOverlay({ id: "notebook-pins", z: 125, space: "screen", draw(ctx, cam) {
    if (!(V?.dock || nb.show)) return;
    const v = cam.view(), on = ([x, y]) => x > v.x0 && x < v.x1 && y > v.y0 && y < v.y1;
    const line = (pts, color, dash) => {
      if (pts.length < 2) return;
      ctx.beginPath(); pts.forEach(([x, y], i) => { const [sx, sy] = cam.toScreen(x, y); if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy); });
      ctx.setLineDash(dash); ctx.lineWidth = 4; ctx.strokeStyle = "rgba(16,25,35,.55)"; ctx.stroke(); ctx.lineWidth = 2.2; ctx.strokeStyle = color; ctx.stroke(); ctx.setLineDash([]);
    };
    ctx.lineJoin = ctx.lineCap = "round";
    line(pins.trail, "#ecd08e", [7, 6]);
    line(pins.plan, "#7fc8ff", [2, 5]);
    const dot = (p, r, fill) => { if (!on(p)) return; const [sx, sy] = cam.toScreen(p[0], p[1]); ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.2832); ctx.fillStyle = fill; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "#1b1408"; ctx.stroke(); };
    for (const p of pins.trail) dot(p, 4, "#ecd08e");
    for (const p of pins.plan) dot(p, 4, "#7fc8ff");
    for (const p of pins.photos) { if (!on(p)) continue; const [sx, sy] = cam.toScreen(p[0], p[1]); ctx.fillStyle = "#fff8e6"; ctx.fillRect(sx - 5, sy - 5, 10, 10); ctx.lineWidth = 2; ctx.strokeStyle = "#1b1408"; ctx.strokeRect(sx - 5, sy - 5, 10, 10); }
    for (const p of pins.places) dot(p, 6.5, p[2] === "born" ? "#e0573f" : p[2] === "lived" ? "#f0a040" : "#5fb88a");
    if (pins.link) dot(pins.link, 8, "#e0573f");
  } });
}
const redraw = () => A?.requestDraw?.();
async function refreshPins() {
  pins.places = nb.places.filter((p) => p.x != null).map((p) => [p.x, p.y, p.kind]);
  pins.photos = (await S.photos()).filter((p) => p.x != null).map((p) => [p.x, p.y]);
  const tr = await trailData();
  pins.trail = tr.cities.map((c) => [c.map.x, c.map.y]);
  redraw();
}
/** "Show my places" was left on: the marks, without the panel. */
export function pinsOnly(app) { A = app; overlay(app); refreshPins(); }

// --- open / close ----------------------------------------------------------------------------------------------------
export function open(app, o = {}) {
  A = app; nb = S.load();
  if (o.game) return mountGame(o.game, o.tab);
  register(app);
  if (app.mode === MODE && !o.link) { if (o.tab) show(o.tab); return; }
  app.setMode(MODE, { tab: o.tab, link: o.link || null });
}
function register(app) {
  if (registered) return;
  registered = true;
  overlay(app);
  app.registerMode(MODE, {
    enter(p) {
      const dock = app.ui.dock("left", { width: Math.min(460, Math.max(380, Math.round(innerWidth * 0.32))), label: t("My notebook") });
      dock.classList.add("nb-dock");
      V = { dock, root: null, game: null, tab: p?.tab || "places", link: p?.link || null, opener: document.activeElement };
      css();
      if (V.link) return linkView(V.link);
      shell(dock);
      refreshPins();
    },
    exit() {
      const v = V; V = null;
      pins.link = null; pins.plan = [];
      app.notebook && (app.notebook.pc = null);
      if (v?.dock) { v.dock.classList.remove("nb-dock"); app.ui.undock("left"); }
      app.hash.update?.();
      redraw();
      if (v?.opener?.isConnected) v.opener.focus?.({ preventScroll: true });
    },
  });
}
function mountGame(game, tab) {
  css();
  const d = game.dialog(`<div class="nb-game"></div>`, ".nb-tabs [aria-selected=true]");
  d.querySelector(".gm-dbox")?.classList.add("nb-dbox");
  V = { dock: null, root: null, game, tab: tab || "trail", link: null };
  shell(d.querySelector(".nb-game"));
  d.querySelector(".nb-tabs [aria-selected=true]")?.focus();
}
function close() { if (V?.game) { V.game.closeDialog(); V = null; } else A.setMode(null); }

function shell(host) {
  host.innerHTML = `${V.game ? "" : '<div class="sheet-grip" aria-hidden="true"></div>'}<div class="nb-root">
    <div class="nb-head"><h2><span aria-hidden="true">📔</span> ${esc(t("My notebook"))}</h2>
      <button type="button" class="icon-btn nb-close" data-a="close" aria-label="${esc(t("Close"))}" title="${esc(t("Close (Esc)"))}">✕</button></div>
    <div class="nb-tabs" role="tablist" aria-label="${esc(t("My notebook"))}">${TABS.map(([id, ic, l]) => `<button type="button" role="tab" id="nb-t-${id}" data-tab="${id}" aria-controls="nb-body" aria-selected="false" tabindex="-1"><span aria-hidden="true">${ic}</span> ${esc(t(l))}</button>`).join("")}</div>
    <div class="nb-body" id="nb-body" role="tabpanel"></div>
    <div class="nb-foot">
      ${V.game ? "" : `<label class="nb-show"><input type="checkbox" data-a="show"${nb.show ? " checked" : ""}> ${esc(t("Show my places on the map when the notebook is closed"))}</label>`}
      <div class="nb-row"><button type="button" class="nb-btn" data-a="export">⬇️ ${esc(t("Export"))}</button><label class="nb-btn">⬆️ ${esc(t("Import"))}<input type="file" accept="application/json,.json" data-a="import" hidden></label><button type="button" class="nb-btn nb-danger" data-a="wipe">🗑️ ${esc(t("Delete all"))}</button></div>
      <p class="nb-muted">${esc(t("Everything here stays on this device (this browser's storage); nothing is uploaded. Your own photos' positions are read on the device and never sent."))}</p>
    </div></div>`;
  V.root = host.querySelector(".nb-root");
  V.root.addEventListener("click", onClick);
  V.root.addEventListener("change", onChange);
  V.root.addEventListener("input", onInput);
  V.root.querySelector(".nb-tabs").addEventListener("keydown", (e) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const tabs = [...V.root.querySelectorAll(".nb-tabs [role=tab]")]; let i = tabs.indexOf(document.activeElement);
    i = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    e.preventDefault(); show(tabs[i].dataset.tab); tabs[i].focus();
  });
  show(V.tab);
}
function show(tab) {
  if (!V?.root) return;
  V.tab = TABS.some((x) => x[0] === tab) ? tab : "places";
  for (const b of V.root.querySelectorAll(".nb-tabs [role=tab]")) { const on = b.dataset.tab === V.tab; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; }
  const body = V.root.querySelector(".nb-body"), sw = V.root.querySelector("[data-a=show]");
  if (sw) sw.checked = nb.show; // (after Delete all or an import)
  body.setAttribute("aria-labelledby", `nb-t-${V.tab}`);
  body.innerHTML = `<p class="nb-muted">${esc(t("Loading…"))}</p>`;
  const tok = (V.tok = {});
  ({ places, trail, cards, photos: myPhotos, plan, food })[V.tab](body).catch((e) => { console.warn("notebook:", e); if (V?.tok === tok) body.innerHTML = `<p class="nb-muted">${esc(t("This part could not load. Check the connection and try again."))}</p>`; });
}
const live = (body) => { const tok = V?.tok; return () => V?.tok === tok && body.isConnected; };
const fly = (x, y, scale = 18) => { if (V?.game || x == null) return; A.flyTo(x, y, Math.max(A.cam.scale, scale)); };

// --- 📍 places (P2) --------------------------------------------------------------------------------------------------
let mem = null;
const memData = () => (mem ||= Promise.all([A.loadData("former"), A.loadData("communes")]).then(([f, c]) => (f && c ? memIndex(f, c) : null)).finally(() => { if (!mem) mem = null; }));
const stateName = (abbr) => A.data.states?.find((s) => s.abbr === abbr)?.name || abbr || "";
async function places(body) {
  const ok = live(body);
  const years = (p) => [p.from, p.to].filter(Boolean).join("–");
  body.innerHTML = `<p class="nb-muted">${esc(t("Where you were born, lived or travelled, with the years. Communes merged on 1 July 2025: the notebook says which new commune or ward an old one is in now, where the resolution makes that certain."))}</p>
    <ul class="nb-list nb-places">${nb.places.map((p) => `<li data-id="${esc(p.id)}">
      <div class="nb-pl"><button type="button" class="nb-link" data-a="go" data-x="${p.x ?? ""}" data-y="${p.y ?? ""}">${PLACE_KIND[p.kind][0]} <b>${esc(p.label)}</b></button> <span class="nb-muted">${esc(t(PLACE_KIND[p.kind][1]))}${years(p) ? ` · ${esc(years(p))}` : ""}</span>
        <button type="button" class="icon-btn nb-del" data-a="delplace" aria-label="${esc(t("Remove {name}", { name: p.label }))}">✕</button></div>
      ${p.sub ? `<div class="nb-muted">${esc(p.sub)}</div>` : ""}<div class="nb-now"></div>
      <details class="nb-since"><summary>${esc(t("What changed since"))}${p.to || p.from ? ` ${esc(String(p.to || p.from))}` : ""}</summary><div class="nb-since-b"></div></details></li>`).join("")}</ul>
    ${nb.places.length ? "" : `<p class="nb-empty">${esc(t("No places yet. Add the commune you were born in to start your memory map."))}</p>`}
    <form class="nb-add" autocomplete="off"><h3>${esc(t("Add a place"))}</h3>
      <div class="nb-row"><label>${esc(t("Kind"))} <select name="kind">${Object.entries(PLACE_KIND).map(([k, [ic, l]]) => `<option value="${k}">${ic} ${esc(t(l))}</option>`).join("")}</select></label>
        <label>${esc(t("From"))} <input name="from" type="number" min="1900" max="2100" inputmode="numeric" placeholder="1990"></label>
        <label>${esc(t("To"))} <input name="to" type="number" min="1900" max="2100" inputmode="numeric" placeholder="2005"></label></div>
      <label class="nb-wide">${esc(t("Commune or ward (old or new name)"))} <input name="q" type="search" placeholder="${esc(t("e.g. Phúc Xá"))}" data-a="q"></label>
      <div class="nb-res" role="listbox" aria-label="${esc(t("Matches"))}"></div><div class="nb-pick"></div></form>`;
  for (const p of nb.places) nowLine(body.querySelector(`li[data-id="${CSS.escape(p.id)}"] .nb-now`), p);
  body.querySelectorAll(".nb-since").forEach((d) => d.addEventListener("toggle", () => { if (d.open) since(d.querySelector(".nb-since-b"), nb.places.find((p) => p.id === d.closest("li").dataset.id)); }));
  if (!ok()) return;
}
function nowLine(el, p) {
  if (!el) return;
  memData().then((m) => {
    if (!m || !el.isConnected) return;
    if (p.unit) { const u = m.unit(p.unit); if (u && p.old) el.textContent = t("Since the 2025 merger this is in {unit}, {province}.", { unit: m.newName(u), province: stateName(u.p) }); else if (u && !p.old) el.textContent = stateName(u.p); }
    else if (p.parts.length) el.textContent = t("Split in 2025 between {list}; which one depends on the address.", { list: p.parts.map((c) => m.unit(c)).filter(Boolean).map((u) => m.newName(u)).join(", ") });
  });
}
async function since(el, p) {
  if (!p || el.dataset.done) return;
  el.dataset.done = "1";
  el.innerHTML = `<p class="nb-muted">${esc(t("Loading…"))}</p>`;
  const y = p.to || p.from || 2010, m = await memData();
  const [lr, infra, tl, counties] = await Promise.all([A.loadData("living_roads"), A.loadData("infrastructure"), A.loadData("timeline"), A.loadCounties()]);
  const rows = [];
  if (p.x != null && lr && infra && A.w?.grid) {
    const g = A.w.grid, r = roadsSince(lr, infra, (i) => [g.cx(i), g.cy(i)], p.x, p.y, y);
    rows.push(r.length ? `🛣️ ${esc(t("Expressways opened within 25 km since {y}:", { y }))} ${r.slice(0, 6).map((x) => `${esc(x.name || t("unnamed section"))} (${x.year})`).join(", ")}` : `🛣️ ${esc(t("No expressway opened within 25 km since {y} (OpenStreetMap, opening years from OSM, Wikidata and Wikipedia).", { y }))}`);
  }
  const prov = p.old ? m?.resolve(p.old)?.old.province : p.unit ? m?.formerProvinceOf(p.unit) : null, gid = prov && geoidOf(counties, prov), tr = gid && popTrend(tl, gid, y);
  if (tr) { const d = (tr.to[1] - tr.from[1]) / tr.from[1]; rows.push(`👥 ${esc(t("Population of {province}: {a} in {y0}, {b} in {y1} ({d})", { province: prov.replace(/^(Tỉnh|Thành phố) /, ""), a: int(tr.from[1]), y0: tr.from[0], b: int(tr.to[1]), y1: tr.to[0], d: `${d >= 0 ? "+" : ""}${fixed(d * 100, 1)}%` }))} <span class="nb-muted">(${esc(t("NSO, former province; published from 2010"))})</span>`); }
  const u = p.unit && m?.unit(p.unit);
  if (u?.population) rows.push(`🏘️ ${esc(t("{unit} today: {n} people on {a} km² (2025)", { unit: m.newName(u), n: int(u.population), a: int(u.area_km2) }))}`);
  el.innerHTML = rows.length ? `<ul class="nb-list">${rows.map((r) => `<li>${r}</li>`).join("")}</ul>` : `<p class="nb-muted">${esc(t("Nothing in the atlas's data for this place and year."))}</p>`;
}
let qTimer = 0;
function searchPlaces(form) {
  clearTimeout(qTimer);
  qTimer = setTimeout(async () => {
    const q = form.q.value, res = form.querySelector(".nb-res");
    if (q.trim().length < 2) { res.innerHTML = ""; return; }
    const m = await memData();
    if (!m || !res.isConnected) return;
    const hits = m.search(q);
    res.innerHTML = hits.length ? hits.map((h) => `<button type="button" role="option" class="nb-hit" data-a="hit" data-type="${h.type}" data-code="${esc(h.code)}">${esc(h.label)} <span class="nb-muted">· ${esc(h.type === "new" ? `${stateName(h.sub)} · ${t("since 2025")}` : `${h.sub} · ${t("before 2025")}`)}</span></button>`).join("") : `<p class="nb-muted">${esc(t("No commune or ward of that name."))}</p>`;
  }, 180);
}
async function pick(form, type, code) {
  const m = await memData(), el = form.querySelector(".nb-pick");
  form.querySelector(".nb-res").innerHTML = "";
  const base = { kind: form.kind.value, from: parseInt(form.from.value, 10) || null, to: parseInt(form.to.value, 10) || null };
  const keep = (p) => `<button type="button" class="nb-btn nb-primary" data-a="save" data-p="${esc(JSON.stringify(p))}">＋ ${esc(t("Add to my places"))}</button>`;
  if (type === "new") {
    const u = m.unit(code);
    el.innerHTML = `<p>${esc(m.newName(u))}, ${esc(stateName(u.p))}</p>${keep({ ...base, label: m.newName(u), sub: stateName(u.p), unit: u.id, x: u.x, y: u.y })}`;
    return;
  }
  const r = m.resolve(code), o = r.old, label = o.name, sub = [o.district, o.province].filter(Boolean).join(", ");
  if (r.sole) {
    el.innerHTML = `<p class="nb-ok">${esc(t("{old} is now part of {unit}, {province} (since 1 July 2025).", { old: o.name, unit: m.newName(r.sole), province: stateName(r.sole.p) }))}</p>${keep({ ...base, label, sub, old: o.code, unit: r.sole.id, x: r.sole.x, y: r.sole.y })}`;
  } else if (r.parts.length > 1) {
    el.innerHTML = `<p>${esc(t("{old} was split between {n} new units in 2025. Which one your home is in depends on the address: pick the one that holds your village, hamlet or street (your commune's office or the resolution's text says which).", { old: o.name, n: r.parts.length }))}</p>
      <label class="nb-wide">${esc(t("Your address (kept only here, optional)"))} <input name="addr" maxlength="120"></label>
      <div class="nb-col">${r.parts.map((u) => `<button type="button" class="nb-btn" data-a="savepart" data-p="${esc(JSON.stringify({ ...base, label, sub, old: o.code, unit: u.id, x: u.x, y: u.y }))}">${esc(m.newName(u))}, ${esc(stateName(u.p))}</button>`).join("")}
      <button type="button" class="nb-btn" data-a="savepart" data-p="${esc(JSON.stringify({ ...base, label, sub, old: o.code, parts: r.parts.map((u) => u.id), x: r.parts.reduce((s, u) => s + u.x, 0) / r.parts.length, y: r.parts.reduce((s, u) => s + u.y, 0) / r.parts.length }))}">${esc(t("I don't know yet"))}</button></div>`;
  } else {
    el.innerHTML = `<p>${esc(t("The 2025 resolution's text for {old} could not be matched to a new unit, so the notebook does not say where it is now.", { old: o.name }))}</p>${keep({ ...base, label, sub, old: o.code })}`;
  }
}
function savePlace(p, addr = "") {
  const c = S.cleanPlace({ ...p, addr });
  if (!c) return;
  nb.places.push(c); S.save(nb);
  refreshPins(); show("places");
  fly(c.x, c.y);
}

// --- 🧭 journey trail (A2) -------------------------------------------------------------------------------------------
async function trailData() {
  const save = loadSave(globalThis.localStorage), j = loadJ(globalThis.localStorage);
  const man = Object.keys(save.stamps).length || j.photos.length ? await gj("game/manifest.json") : null;
  const byId = new Map((man?.cities || []).map((c) => [c.id, c]));
  const visits = Object.entries(save.stamps).filter(([k]) => k.startsWith("city:")).map(([k, at]) => ({ c: byId.get(k.slice(5)), at })).filter((v) => v.c).sort((a, b) => a.at - b.at);
  return { save, j, byId, visits, cities: visits.map((v) => v.c) };
}
async function trail(body) {
  const ok = live(body), d = await trailData(), { save, j, byId } = d;
  const pass = Object.keys(save.stamps).some((k) => !k.startsWith("city:")) ? await gj("game/passport.json") : null;
  if (!ok()) return;
  const stampName = new Map((pass?.stamps || []).map((s) => [s.stamp, lang === "en" && s.name_en ? s.name_en : s.short || s.name]));
  const n = counts(j, save.stamps), city = (id) => nameOf(byId.get(id)) || id;
  const ev = [
    ...d.visits.map((v) => ({ at: v.at, html: `🛂 ${esc(t("Arrived in {city}", { city: nameOf(v.c) }))}` })),
    ...Object.entries(save.stamps).filter(([k]) => !k.startsWith("city:")).map(([k, at]) => ({ at, html: `🏛️ ${esc(t("Stamp: {name}", { name: stampName.get(k) || k }))}` })),
    ...Object.values(j.items).map((x) => ({ at: x.at, html: `${JKINDS[x.kind] || "•"} ${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.name)}</a>` : esc(x.name)} <span class="nb-muted">· ${esc(city(x.city))}</span>` })),
    ...Object.values(j.people).map((p) => ({ at: p.at, html: `🧑 ${esc(t("Met {name}", { name: p.name }))} <span class="nb-muted">· ${esc(stateName(p.province))}</span>` })),
    ...j.photos.map((p) => ({ at: p.at, html: `<img class="nb-thumb" src="${esc(p.src)}" alt="" loading="lazy"> 📸 ${esc(p.place)}` })),
  ].sort((a, b) => b.at - a.at);
  const days = [];
  for (const e of ev) { const k = date(e.at); if (days.at(-1)?.k !== k) days.push({ k, list: [] }); days.at(-1).list.push(e); }
  body.innerHTML = `<p><b>${esc(t("{c} cities, {s} stamps, {d} dishes, {p} people met, {f} photos", { c: int(n.cities), s: int(n.stamps), d: int(n.dishes), p: int(n.people), f: int(n.photos) }))}</b></p>
    <p class="nb-muted">${esc(t("Your trip in the role-play: cities reached, passport stamps, what locals told you about and you noted, the people you met (fictional locals) and your photos. The line on the map joins the cities in the order you reached them."))}</p>
    ${days.length ? days.map((g) => `<h3 class="nb-day">${esc(g.k)}</h3><ul class="nb-list nb-trail">${g.list.map((e) => `<li>${e.html}</li>`).join("")}</ul>`).join("") : `<p class="nb-empty">${esc(t("Nothing yet: start a trip in 🎮 Role-play. Talk to locals, take photos with 📸 and collect stamps; they show up here."))}</p>`}
    ${ev.length ? `<h3>📤 ${esc(t("Share"))}</h3><canvas class="nb-card" role="img" aria-label="${esc(t("Preview of the card"))}"></canvas>
    <div class="nb-row"><button type="button" class="nb-btn nb-primary" data-a="sharecard">📤 ${esc(t("Share"))}</button><button type="button" class="nb-btn" data-a="savecard">💾 ${esc(t("Save PNG"))}</button></div><p class="nb-err" role="status"></p>` : ""}`;
  pins.trail = d.cities.map((c) => [c.map.x, c.map.y]); redraw();
  const cv = body.querySelector(".nb-card");
  if (!cv) return;
  const ims = j.photos.slice(-6).map((p) => { const im = new Image(); im.src = p.src; return im; }), c = save.char;
  const data = { title: t("My travel journal"), sub: c ? `${c.name} · ${stateName(c.home)}` : "", footer: "atlasvn.online · " + t("Role-play (game)"),
    lines: [t("{n} cities reached", { n: int(n.cities) }), t("{n} landmark stamps", { n: int(n.stamps) }), t("{n} dishes tried", { n: int(n.dishes) }), t("{n} people met", { n: int(n.people) })] };
  const draw = () => drawJournal(cv, { ...data, photos: ims.filter((im) => im.complete && im.naturalWidth) });
  draw(); ims.forEach((im) => (im.onload = draw));
  V.card = { cv, title: data.title, file: "atlasvn-journal.png" };
}

// --- 💌 postcards (P3) -----------------------------------------------------------------------------------------------
const b64u = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0)));
/** A postcard's link data (no photo: that travels as the shared picture) → the #pc= value. */
export const encodeCard = (c) => b64u(JSON.stringify({ v: 1, p: c.place, c: c.city, x: c.x, y: c.y, t: c.at, w: c.wx ? [c.wx.t, c.wx.mm, c.wx.cloud] : null, n: c.note || "" }));
/** The #pc= value → the card's fields, or null for anything that is not one (the link is untrusted). */
export function decodeCard(v) {
  try {
    const o = JSON.parse(unb64u(String(v).slice(0, 2000)));
    if (o?.v !== 1 || !Number.isFinite(o.t) || !Number.isFinite(o.x) || !Number.isFinite(o.y) || Math.abs(o.x) > 1e5 || Math.abs(o.y) > 1e5) return null;
    const w = Array.isArray(o.w) && o.w.every(Number.isFinite) ? { t: o.w[0], mm: o.w[1], cloud: o.w[2] } : null;
    return { place: String(o.p || "").slice(0, 80), city: String(o.c || "").slice(0, 40), x: o.x, y: o.y, at: o.t, wx: w, note: String(o.n || "").slice(0, S.NOTE_MAX) };
  } catch { return null; }
}
const linkOf = (c) => { const u = new URL(location.href); u.hash = `pc=${encodeCard(c)}`; return u.href; };
function wxText(w) {
  if (!w) return t("Weather: not recorded");
  const sky = w.mm >= 0.5 ? "🌧️" : w.cloud >= 60 ? "☁️" : w.cloud >= 25 ? "⛅" : "☀️";
  return `${sky} ${Math.round(w.t)}°C${w.mm >= 0.1 ? ` · ${t("rain {mm} mm/h", { mm: fixed(w.mm, 1) })}` : ""} · ${t("live GFS model then")}`;
}
/** The postcard: photo (or the place's name when it is a link's card), stamp, solar + lunar postmark, weather, note. */
export function drawCard(cv, c, im) {
  const W = 1200, H = 800, g = cv.getContext("2d");
  cv.width = W; cv.height = H;
  g.fillStyle = "#f6ecd4"; g.fillRect(0, 0, W, H);
  g.strokeStyle = "#c9a45c"; g.lineWidth = 6; g.strokeRect(14, 14, W - 28, H - 28);
  // the picture side
  g.save(); g.translate(330, 400); g.rotate(-0.025);
  g.fillStyle = "#fff"; g.fillRect(-270, -330, 540, 640);
  if (im?.naturalWidth) { const r = Math.max(510 / im.naturalWidth, 560 / im.naturalHeight), w = im.naturalWidth * r, h = im.naturalHeight * r; g.beginPath(); g.rect(-255, -315, 510, 560); g.clip(); g.drawImage(im, -w / 2, -35 - h / 2, w, h); }
  else { g.fillStyle = "#d9cba8"; g.fillRect(-255, -315, 510, 560); g.fillStyle = "#5b4a33"; g.font = "600 40px Georgia, serif"; g.textAlign = "center"; g.fillText(c.place || "", 0, -40, 480); g.font = "26px system-ui, sans-serif"; g.fillText("📷", 0, 20); }
  g.restore();
  g.fillStyle = "#3a2f22"; g.font = "600 28px Georgia, serif"; g.fillText(c.place || "", 70, 760, 520);
  // divider and the stamp
  g.strokeStyle = "#b9ab88"; g.lineWidth = 2; g.beginPath(); g.moveTo(640, 90); g.lineTo(640, 720); g.stroke();
  const sx = 990, sy = 60, sw = 150, sh = 180;
  g.fillStyle = "#fff"; g.fillRect(sx, sy, sw, sh);
  g.fillStyle = "#f6ecd4"; for (let k = 0; k <= sw; k += 15) { g.beginPath(); g.arc(sx + k, sy, 5, 0, 6.3); g.arc(sx + k, sy + sh, 5, 0, 6.3); g.fill(); } for (let k = 0; k <= sh; k += 15) { g.beginPath(); g.arc(sx, sy + k, 5, 0, 6.3); g.arc(sx + sw, sy + k, 5, 0, 6.3); g.fill(); }
  g.fillStyle = "#da251d"; g.fillRect(sx + 12, sy + 12, sw - 24, sh - 24);
  g.fillStyle = "#ffff00"; g.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, r = k % 2 ? 12 : 30; g.lineTo(sx + sw / 2 + r * Math.cos(a), sy + 70 + r * Math.sin(a)); } g.fill();
  g.fillStyle = "#fff8e6"; g.textAlign = "center"; g.font = "600 17px system-ui, sans-serif"; g.fillText("VIỆT NAM", sx + sw / 2, sy + 130, sw - 30); g.font = "15px system-ui, sans-serif"; g.fillText((c.place || "").slice(0, 22), sx + sw / 2, sy + 152, sw - 30);
  // the postmark: solar date round the rim, lunar date in the middle
  const p = vnParts(c.at), l = lunarDate(c.at), mx = 850, my = 200;
  g.save(); g.globalAlpha = 0.72; g.strokeStyle = "#2c3e6b"; g.fillStyle = "#2c3e6b"; g.lineWidth = 3;
  g.beginPath(); g.arc(mx, my, 78, 0, 6.3); g.stroke(); g.beginPath(); g.arc(mx, my, 56, 0, 6.3); g.stroke();
  g.font = "600 20px system-ui, sans-serif"; g.fillText(`${String(p.d).padStart(2, "0")}.${String(p.m).padStart(2, "0")}.${p.y}`, mx, my - 6);
  g.font = "15px system-ui, sans-serif"; g.fillText(lang === "en" ? `lunar ${l.day}/${l.month}${l.leap ? "+" : ""}` : `${l.day}/${l.month}${l.leap ? " nhuận" : ""} âm lịch`, mx, my + 16); g.fillText(canChi(l.year), mx, my + 34);
  g.font = "600 12px system-ui, sans-serif"; g.fillText("ATLASVN.ONLINE", mx, my - 62);
  for (let k = 0; k < 4; k++) { g.beginPath(); for (let x = 0; x <= 180; x += 6) g.lineTo(mx + 85 + x, my - 30 + k * 18 + Math.sin(x / 14) * 5); g.stroke(); }
  g.restore();
  // weather, the note, the address lines
  g.textAlign = "left"; g.fillStyle = "#6b5a45"; g.font = "22px system-ui, sans-serif";
  g.fillText(`${String(p.h | 0).padStart(2, "0")}:${String(Math.round((p.h % 1) * 60) % 60).padStart(2, "0")} ${lang === "en" ? "VN time" : "giờ VN"} · ${wxText(c.wx)}`, 680, 360, 480);
  g.fillStyle = "#1f3a66"; g.font = `34px ${HAND}`;
  const words = (c.note || "").split(/\s+/).filter(Boolean); let line = "", y = 430;
  for (const w of words) { const s = line ? `${line} ${w}` : w; if (g.measureText(s).width > 470 && line) { g.fillText(line, 680, y); line = w; y += 48; if (y > 640) break; } else line = s; }
  if (line && y <= 640) g.fillText(line, 680, y);
  g.strokeStyle = "#c9b994"; g.lineWidth = 1.5; for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(680, 445 + k * 48); g.lineTo(1150, 445 + k * 48); g.stroke(); }
  g.fillStyle = "#b8322a"; g.font = "600 20px system-ui, sans-serif"; g.fillText(`atlasvn.online · ${t("Role-play (game)")}`, 680, 750, 470);
  return cv;
}
async function cards(body) {
  const j = loadJ(globalThis.localStorage);
  body.innerHTML = `<p class="nb-muted">${esc(t("Turn a photo you took in the role-play into a postcard: stamp, solar and lunar postmark, the weather then, and a note in your hand. Its link opens a read-only card at that spot for whoever you send it to; it never moves their own player."))}</p>
    ${j.photos.length ? `<div class="nb-grid">${j.photos.slice().reverse().map((p) => `<button type="button" class="nb-ph" data-a="card" data-at="${p.at}"><img src="${esc(p.src)}" alt="${esc(p.place)}" loading="lazy"><span>${esc(p.place)} · ${esc(date(p.at))}${nb.cards[p.at] ? " · 💌" : ""}</span></button>`).join("")}</div>`
    : `<p class="nb-empty">${esc(t("No photos yet: in 🎮 Role-play press 📸 (or C) to frame a view."))}</p>`}
    <div class="nb-ed"></div>`;
}
function cardEditor(at) {
  const p = loadJ(globalThis.localStorage).photos.find((x) => x.at === at), el = V.root.querySelector(".nb-ed");
  if (!p || !el) return;
  const c = { ...p, note: nb.cards[at] || "" };
  el.innerHTML = `<h3>💌 ${esc(p.place)}</h3><canvas class="nb-card" role="img" aria-label="${esc(t("Postcard from {place}", { place: p.place }))}"></canvas>
    <label class="nb-wide">${esc(t("Your note"))} <textarea data-a="note" maxlength="${S.NOTE_MAX}" rows="2" placeholder="${esc(t("Greetings from…"))}">${esc(c.note)}</textarea></label>
    ${p.x == null ? `<p class="nb-muted">${esc(t("This photo was taken before postcards kept the spot: its link opens the city instead."))}</p>` : ""}
    <div class="nb-row"><button type="button" class="nb-btn nb-primary" data-a="sharepc">📤 ${esc(t("Share"))}</button><button type="button" class="nb-btn" data-a="copypc">🔗 ${esc(t("Copy link"))}</button><button type="button" class="nb-btn" data-a="savepc">💾 ${esc(t("Save PNG"))}</button></div><p class="nb-err" role="status"></p>`;
  const cv = el.querySelector("canvas"), im = new Image();
  const draw = () => drawCard(cv, c, im);
  im.onload = draw; im.src = p.src; draw();
  V.pc = { c, cv, draw };
  el.scrollIntoView?.({ block: "nearest" });
}
async function cardCoords(c) {
  if (c.x != null) return c;
  const city = (await gj("game/manifest.json"))?.cities.find((m) => m.id === c.city);
  return city ? { ...c, x: city.map.x, y: city.map.y } : null;
}
/** #pc= opened: the read-only card at that spot (the reader's own notebook and game are not touched). */
function linkView(c) {
  const dock = V.dock;
  dock.innerHTML = `<div class="sheet-grip" aria-hidden="true"></div><div class="nb-root"><div class="nb-head"><h2><span aria-hidden="true">💌</span> ${esc(t("A postcard"))}</h2>
    <button type="button" class="icon-btn nb-close" data-a="close" aria-label="${esc(t("Close"))}" title="${esc(t("Close (Esc)"))}">✕</button></div>
    <canvas class="nb-card" role="img" aria-label="${esc(t("Postcard from {place}", { place: c.place }))}"></canvas>
    <p>${esc(c.note)}</p><p class="nb-muted">${esc(t("Sent from atlasvn.online's role-play. The map shows where it was taken; the photo comes with the message it was shared in. This is a view only: nothing in your own notebook or game changes."))}</p></div>`;
  V.root = dock.querySelector(".nb-root");
  V.root.addEventListener("click", onClick);
  drawCard(V.root.querySelector("canvas"), c, null);
  pins.link = [c.x, c.y]; redraw();
  A.flyTo(c.x, c.y, Math.max(A.cam.scale, 24));
  A.notebook.pc = encodeCard(c);
  A.hash.update?.();
  V.root.querySelector(".nb-close").focus({ preventScroll: true });
}
export function postcardLink(app, v) {
  A = app;
  const c = decodeCard(v);
  if (!c) return;
  if (V?.link && app.mode === MODE) app.setMode(null);
  register(app);
  app.setMode(MODE, { link: c });
}

// --- 🖼 my photos (P5) ------------------------------------------------------------------------------------------------
const urls = [];
async function myPhotos(body) {
  const ok = live(body), list = await S.photos();
  if (!ok()) return;
  urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
  body.innerHTML = `<p class="nb-muted">${esc(t("Add photos from your phone or camera. Where and when each was taken is read from the file on this device; the photo is never uploaded. A smaller copy without the file's metadata is kept in this browser. Photos taken inside a role-play city stand there as framed pictures, on this device only."))}</p>
    <label class="nb-btn nb-primary">＋ ${esc(t("Add photos"))}<input type="file" accept="image/jpeg" multiple data-a="addph" hidden></label> <span class="nb-muted nb-phst" role="status"></span>
    ${list.length ? `<div class="nb-grid">${list.slice().reverse().map((p) => { const u = URL.createObjectURL(p.blob); urls.push(u); return `<figure class="nb-ph"><button type="button" class="nb-link" data-a="go" data-x="${p.x ?? ""}" data-y="${p.y ?? ""}"${p.x == null ? " disabled" : ""}><img src="${u}" alt="${esc(p.name)}"></button>
      <figcaption>${p.taken ? esc(date(p.taken)) : ""}${p.x == null ? ` · ${esc(t("no position in the file"))}` : " · 📍"}<button type="button" class="icon-btn nb-del" data-a="delph" data-id="${esc(p.id)}" aria-label="${esc(t("Remove {name}", { name: p.name }))}">✕</button></figcaption></figure>`; }).join("")}</div>` : `<p class="nb-empty">${esc(t("No photos yet."))}</p>`}`;
}
async function addPhotos(files, status) {
  let n = 0, pinned = 0;
  for (const f of [...files].slice(0, 30)) {
    if (!/^image\/jpeg$/.test(f.type)) continue;
    status.textContent = t("Reading {name}…", { name: f.name });
    try {
      const ex = readExif(await f.arrayBuffer());
      const bmp = await createImageBitmap(f), k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height)), cv = document.createElement("canvas");
      cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k); cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height); bmp.close?.();
      const blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", 0.82)); // (re-encoded: the copy carries no EXIF)
      const [x, y] = ex.lat != null ? lonLatToMap(ex.lon, ex.lat) : [null, null];
      await S.putPhoto({ id: `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: f.name.slice(0, 80), taken: ex.taken ?? (f.lastModified || null), lat: ex.lat, lon: ex.lon, x, y, w: cv.width, h: cv.height, added: Date.now(), blob });
      n++; if (x != null) pinned++;
    } catch (e) { console.warn("notebook: photo", e); }
  }
  A.ui?.toast?.(t("{n} photos added, {p} with a position", { n, p: pinned }));
  refreshPins(); show("photos");
}

// --- 🗓 plan (B5) -----------------------------------------------------------------------------------------------------
async function planData() {
  const [man, tr, cul, pass, seasons] = await Promise.all([gj("game/manifest.json"), gj("game/travel.json"), gj("game/culture.json"), gj("game/passport.json"), A.loadData("seasons")]);
  if (!man || !tr) throw new Error("plan data");
  return { man, tr, cul, pass, seasons };
}
async function plan(body) {
  const ok = live(body), D = await planData();
  if (!ok()) return;
  const save = loadSave(globalThis.localStorage), now = vnParts(Date.now());
  const homeCity = save.city || D.pass?.provinces.find((p) => p.abbr === save.char?.home)?.centre || "hn";
  const P = nb.plan || { start: homeCity, days: 4, month: now.m, interests: ["food", "views", "heritage"] };
  const cities = D.man.cities.filter((c) => c.kind !== "island").sort((a, b) => nameOf(a).localeCompare(nameOf(b), "vi"));
  body.innerHTML = `<p class="nb-muted">${esc(t("Pick what you like, how many days and the month: the notebook suggests a route over the real travel legs the role-play rides (rail, coach, ferry, domestic flights), one city a day, with what is in season."))}</p>
    <form class="nb-plan"><div class="nb-row"><label>${esc(t("Start"))} <select name="start">${cities.map((c) => `<option value="${esc(c.id)}"${c.id === P.start ? " selected" : ""}>${esc(nameOf(c))}</option>`).join("")}</select></label>
      <label>${esc(t("Days"))} <input name="days" type="number" min="1" max="14" value="${P.days}"></label>
      <label>${esc(t("Month"))} <select name="month">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}"${i + 1 === P.month ? " selected" : ""}>${esc(t("Month {m}", { m: i + 1 }))}</option>`).join("")}</select></label></div>
      <fieldset class="nb-row"><legend>${esc(t("Interests"))}</legend>${INTERESTS.map(([id, ic, l]) => `<label class="nb-chk"><input type="checkbox" name="i" value="${id}"${P.interests.includes(id) ? " checked" : ""}> ${ic} ${esc(t(l))}</label>`).join("")}</fieldset>
      <button type="button" class="nb-btn nb-primary" data-a="plan">🗺️ ${esc(t("Suggest a route"))}</button></form><div class="nb-out"></div>`;
  if (nb.plan) runPlan(body.querySelector("form"), D);
}
export function scorer(D, P) {
  const prov = new Map(Object.entries(D.cul?.provinces || {})), y = (() => { const n = vnParts(Date.now()); return P.month >= n.m ? n.y : n.y + 1; })();
  const dish = new Map((D.cul?.dishes || []).map((x) => [x.id, x])), craft = new Map((D.cul?.crafts || []).map((x) => [x.id, x])), land = new Map((D.cul?.landscapes || []).map((x) => [x.id, x]));
  const nm = (x) => (lang === "en" && x?.en) || x?.vi || "";
  const fests = (abbr) => (D.cul?.festivals || []).filter((f) => f.states?.includes(abbr) && f.solar?.[y] && +f.solar[y].slice(5, 7) === P.month);
  const sights = (c) => (D.seasons?.sights || []).filter((s) => s.months?.includes(P.month) && Math.hypot(s.x - c.map.x, s.y - c.map.y) < 150 * 5);
  const storm = D.seasons?.storms?.months?.[P.month];
  return (c) => {
    const p = prov.get(c.state_abbr) || {}, why = [], has = (k) => P.interests.includes(k);
    let gain = 0;
    if (has("food") && p.dishes?.length) { gain += Math.min(1, p.dishes.length / 15); why.push(`🍜 ${p.dishes.slice(0, 3).map((id) => nm(dish.get(id))).filter(Boolean).join(", ")}`); }
    if (has("crafts") && p.crafts?.length) { gain += Math.min(1, p.crafts.length / 20); why.push(`🧺 ${p.crafts.slice(0, 2).map((id) => craft.get(id)?.vi).filter(Boolean).join(", ")}`); }
    if (has("festivals")) for (const f of fests(c.state_abbr).slice(0, 2)) { gain += 1; why.push(`🏮 ${f.vi} (${date(Date.parse(`${f.solar[y]}T12:00:00+07:00`))})`); }
    if (has("views")) { const s = sights(c); gain += Math.min(1, (p.landscapes?.length || 0) / 5) + s.length; if (p.landscapes?.length) why.push(`🏞️ ${p.landscapes.slice(0, 2).map((id) => nm(land.get(id))).filter(Boolean).join(", ")}`); for (const x of s.slice(0, 2)) why.push(`🌾 ${lang === "en" ? x.en : x.vi}`); }
    if (has("heritage")) { const st = D.pass?.provinces.find((q) => q.abbr === c.state_abbr)?.stamps || []; gain += Math.min(1, st.length / 5); }
    if (storm?.top?.some(([a]) => a === c.state_abbr)) why.push(`⚠️ ${t("Storm season: storms reached this province in this month {n} times since 1980 (IBTrACS)", { n: storm.top.find(([a]) => a === c.state_abbr)[1] })}`);
    return { gain, why };
  };
}
function runPlan(form, D) {
  const P = { start: form.start.value, days: Math.max(1, Math.min(14, +form.days.value || 3)), month: +form.month.value, interests: [...form.querySelectorAll("[name=i]:checked")].map((i) => i.value) };
  nb.plan = P; S.save(nb);
  const cities = D.man.cities.filter((c) => c.kind !== "island"), byId = new Map(D.man.cities.map((c) => [c.id, c]));
  const stops = planRoute({ cities, legs: D.tr.legs, start: P.start, days: P.days, score: scorer(D, P) });
  const out = form.parentNode.querySelector(".nb-out");
  out.innerHTML = `<ol class="nb-list nb-stops">${stops.map((s) => `<li><b>${esc(t("Day {d}", { d: s.day }))}: ${esc(nameOf(byId.get(s.city)))}</b>
      ${s.legs.length ? `<div class="nb-muted">${s.legs.map((l) => `${MODE_ICON[l.leg.mode] || "•"} ${esc(nameOf(byId.get(l.from)))} → ${esc(nameOf(byId.get(l.to)))} · ${int(l.leg.km)} km${l.leg.estimated ? "*" : ""}`).join("<br>")}</div>` : ""}
      ${s.why.length ? `<ul class="nb-why">${s.why.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}</li>`).join("")}</ol>
    ${stops.length < P.days ? `<p class="nb-muted">${esc(t("Fewer stops than days: no further city with your interests within reach of the travel legs."))}</p>` : ""}
    <p class="nb-muted">* ${esc(t("Distances along OpenStreetMap track and roads, estimated; air routes from Wikipedia's airport articles. Festivals: dates computed from the lunar calendar; seasons: quoted from Vietnamese Wikipedia."))}</p>
    ${stops.length > 1 ? `<button type="button" class="nb-btn nb-primary" data-a="playit" data-city="${esc(stops[1].city)}">🎮 ${esc(t("Play it in Role-play"))}</button> <span class="nb-muted">${esc(t("The trip starts where your player is now: walk to the station and ride the legs (no teleport)."))}</span>` : ""}`;
  pins.plan = [stops[0].city, ...stops.flatMap((s) => s.legs.map((l) => l.to))].map((id) => [byId.get(id).map.x, byId.get(id).map.y]); redraw();
  if (pins.plan.length && !V.game) { const xs = pins.plan.map((p) => p[0]), ys = pins.plan.map((p) => p[1]); A.fitBounds?.(Math.min(...xs) - 60, Math.min(...ys) - 60, Math.max(...xs) + 60, Math.max(...ys) + 60); }
}

// --- 🍜 food passport -------------------------------------------------------------------------------------------------
async function food(body) {
  const ok = live(body), cul = await gj("game/culture.json");
  if (!ok()) return;
  const j = loadJ(globalThis.localStorage), inGame = new Set(Object.entries(j.items).filter(([, x]) => x.kind === "dish").map(([k]) => k));
  const dishes = cul?.dishes || [], tried = (id) => inGame.has(id) || !!nb.food[id];
  const groups = new Map();
  for (const d of dishes) { const g = d.national ? t("Across the country") : d.regions?.[0] || t("Other"); (groups.get(g) || groups.set(g, []).get(g)).push(d); }
  body.innerHTML = `<p><b>${esc(t("{n} of {m} dishes tried", { n: int(dishes.filter((d) => tried(d.id)).length), m: int(dishes.length) }))}</b></p>
    <p class="nb-muted">${esc(t("Dishes from Vietnamese Wikipedia's list of Vietnamese dishes. 🎮 = noted in the role-play; tick the others you have tried yourself."))}</p>
    <label class="nb-wide">${esc(t("Find a dish"))} <input type="search" data-a="fq"></label>
    ${[...groups].map(([g, list]) => `<details class="nb-fg" open><summary>${esc(g)} <span class="nb-muted">${int(list.filter((d) => tried(d.id)).length)}/${int(list.length)}</span></summary><ul class="nb-food">${list.map((d) => `<li data-n="${esc((d.vi + " " + (d.en || "")).toLowerCase())}"><label><input type="checkbox" data-a="dish" value="${esc(d.id)}"${tried(d.id) ? " checked" : ""}${inGame.has(d.id) ? " disabled" : ""}> ${esc(lang === "en" && d.en ? d.en : d.vi)}${inGame.has(d.id) ? " 🎮" : ""}</label> <a href="${esc(d.wiki || d.url)}" target="_blank" rel="noopener" class="nb-muted" aria-label="${esc(t("About {name}", { name: d.vi }))}">↗</a></li>`).join("")}</ul></details>`).join("")}`;
}

// --- events -----------------------------------------------------------------------------------------------------------
async function share(cv, title, file, link, err) {
  const blob = await new Promise((r) => cv.toBlob(r, "image/png")), f = new File([blob], file, { type: "image/png" });
  const data = { files: [f], title, text: link ? `${title} · ${link}` : `${title} · atlasvn.online` };
  if (navigator.canShare?.(data)) { try { await navigator.share(data); } catch { /* cancelled */ } }
  else if (err) err.textContent = t("This browser cannot share a picture directly. Use Save PNG, then post it.");
}
function savePng(cv, file) {
  cv.toBlob((b) => { const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = file; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, "image/png");
}
async function onClick(e) {
  const b = e.target.closest("[data-a], [data-tab]");
  if (!b || !V) return;
  if (b.dataset.tab) return show(b.dataset.tab);
  const a = b.dataset.a, err = V.root.querySelector(".nb-err");
  if (a === "close") close();
  else if (a === "go") fly(b.dataset.x === "" ? null : +b.dataset.x, +b.dataset.y);
  else if (a === "hit") pick(b.closest("form"), b.dataset.type, b.dataset.code);
  else if (a === "save") savePlace(JSON.parse(b.dataset.p));
  else if (a === "savepart") savePlace(JSON.parse(b.dataset.p), b.closest("form").addr?.value || "");
  else if (a === "delplace") { nb.places = nb.places.filter((p) => p.id !== b.closest("li").dataset.id); S.save(nb); refreshPins(); show("places"); }
  else if (a === "delph") { await S.delPhoto(b.dataset.id); refreshPins(); show("photos"); }
  else if (a === "sharecard") share(V.card.cv, V.card.title, V.card.file, null, err);
  else if (a === "savecard") savePng(V.card.cv, V.card.file);
  else if (a === "card") cardEditor(+b.dataset.at);
  else if (["sharepc", "copypc", "savepc"].includes(a) && V.pc) {
    const c = await cardCoords(V.pc.c), link = c && linkOf(c);
    if (a === "savepc") savePng(V.pc.cv, "atlasvn-postcard.png");
    else if (a === "sharepc") share(V.pc.cv, t("Postcard from {place}", { place: V.pc.c.place }), "atlasvn-postcard.png", link, err);
    else if (link) { try { await navigator.clipboard.writeText(link); if (err) err.textContent = t("Link copied."); } catch { if (err) err.textContent = link; } }
  } else if (a === "plan") runPlan(b.closest("form"), await planData());
  else if (a === "playit") { if (V.game) { const g = V.game; g.closeDialog(); g.travelDialog?.(); } else { const city = b.dataset.city; close(); A.game?.open({ city }); } }
  else if (a === "export") {
    const blob = new Blob([JSON.stringify(await S.exportAll())], { type: "application/json" }), u = document.createElement("a");
    u.href = URL.createObjectURL(blob); u.download = `atlasvn-notebook-${new Date().toISOString().slice(0, 10)}.json`; document.body.appendChild(u); u.click(); u.remove(); setTimeout(() => URL.revokeObjectURL(u.href), 4000);
  } else if (a === "wipe") {
    if (!confirm(t("Delete everything in your notebook on this device: places, food ticks, postcard notes, your own photos and the role-play journal? Your character and passport stamps stay (🎮 › Account). This cannot be undone."))) return;
    await S.deleteAll(); nb = S.load(); V.pc = null;
    refreshPins(); show(V.tab);
  }
}
async function onChange(e) {
  const el = e.target, a = el.dataset.a;
  if (a === "show") { nb.show = el.checked; S.save(nb); redraw(); }
  else if (a === "dish") { if (el.checked) nb.food[el.value] = Date.now(); else delete nb.food[el.value]; S.save(nb); }
  else if (a === "addph" && el.files?.length) addPhotos(el.files, V.root.querySelector(".nb-phst"));
  else if (a === "import" && el.files?.[0]) {
    try {
      const r = await S.importAll(JSON.parse(await el.files[0].text()));
      nb = S.load(); refreshPins(); show(V.tab);
      A.ui?.toast?.(t("Imported: {p} places, {f} photos, {i} journal notes", { p: r.places, f: r.photos, i: r.items }));
    } catch { A.ui?.toast?.(t("That file is not a notebook export.")); }
    el.value = "";
  }
}
function onInput(e) {
  const el = e.target, a = el.dataset.a;
  if (a === "q") searchPlaces(el.closest("form"));
  else if (a === "note" && V.pc) { V.pc.c.note = el.value.slice(0, S.NOTE_MAX); nb.cards[V.pc.c.at] = V.pc.c.note; S.save(nb); V.pc.draw(); }
  else if (a === "fq") { const q = el.value.trim().toLowerCase(); for (const li of V.root.querySelectorAll(".nb-food li")) li.hidden = !!q && !li.dataset.n.includes(q); }
}

// --- style -------------------------------------------------------------------------------------------------------------
let styled = false;
function css() {
  if (styled) return;
  styled = true;
  const st = document.createElement("style");
  st.textContent = `
.nb-root { padding: 10px 14px 16px; font-size: 13px; color: var(--ink, #efe4c6); }
.nb-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.nb-head h2 { margin: 0; font: 600 18px var(--serif, Georgia); color: var(--gold-bright, #ecd08e); }
.nb-tabs { display: flex; flex-wrap: wrap; gap: 4px; margin: 8px 0; padding-bottom: 8px; border-bottom: 1px solid var(--line, #c9a45c55); }
.nb-tabs button, .nb-btn { font: inherit; font-size: 12.5px; color: var(--ink, #efe4c6); background: rgba(0,0,0,.25); border: 1px solid rgba(201,164,92,.45); border-radius: 999px; padding: 4px 10px; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; }
.nb-tabs button[aria-selected="true"], .nb-primary { background: rgba(201,164,92,.3); border-color: var(--gold-bright, #ecd08e); color: var(--gold-bright, #ecd08e); }
.nb-tabs button:hover, .nb-btn:hover { border-color: var(--gold-bright, #ecd08e); }
.nb-danger { border-color: #c0504088; } .nb-danger:hover { border-color: #e0573f; color: #ffb4a6; }
.nb-muted { color: var(--ink-dim, #b9ab88); font-size: 12px; } .nb-empty { color: var(--ink-dim, #b9ab88); font-style: italic; }
.nb-root h3 { margin: 12px 0 4px; font: 600 14px var(--serif, Georgia); color: var(--gold-bright, #ecd08e); }
.nb-list { list-style: none; padding: 0; margin: 6px 0; } .nb-list > li { padding: 6px 0; border-bottom: 1px solid rgba(201,164,92,.18); }
.nb-pl { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; } .nb-pl .nb-del { margin-left: auto; }
.nb-link { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; text-align: left; } .nb-link:hover b { text-decoration: underline; }
.nb-del { width: 22px; height: 22px; font-size: 10px; flex: none; }
.nb-now { color: #a8d8b4; font-size: 12px; } .nb-ok { color: #a8d8b4; }
.nb-since summary { cursor: pointer; color: var(--ink-dim, #b9ab88); font-size: 12px; margin-top: 2px; } .nb-since-b .nb-list li { border: 0; padding: 2px 0; }
.nb-row { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; margin: 6px 0; border: 0; padding: 0; } .nb-row legend { padding: 0; margin-bottom: 4px; color: var(--ink-dim, #b9ab88); }
.nb-col { display: flex; flex-direction: column; gap: 4px; align-items: flex-start; }
.nb-root label { display: inline-flex; flex-direction: column; gap: 2px; color: var(--ink-dim, #b9ab88); font-size: 12px; } .nb-root label.nb-btn, .nb-root label.nb-chk, .nb-root .nb-show, .nb-root .nb-food label { flex-direction: row; align-items: center; gap: 6px; }
.nb-wide { display: flex !important; margin: 6px 0; }
.nb-root input:not([type=checkbox]), .nb-root select, .nb-root textarea { font: inherit; font-size: 13px; color: var(--ink, #efe4c6); background: rgba(0,0,0,.3); border: 1px solid rgba(201,164,92,.45); border-radius: 6px; padding: 4px 6px; }
.nb-root input[type=number] { width: 76px; } .nb-root textarea { width: 100%; box-sizing: border-box; font-family: ${HAND}; font-size: 15px; resize: vertical; }
.nb-res { display: flex; flex-direction: column; gap: 2px; max-height: 220px; overflow: auto; }
.nb-hit { font: inherit; text-align: left; color: var(--ink, #efe4c6); background: rgba(0,0,0,.2); border: 1px solid transparent; border-radius: 6px; padding: 4px 6px; cursor: pointer; } .nb-hit:hover, .nb-hit:focus-visible { border-color: var(--gold, #c9a45c); }
.nb-add, .nb-plan, .nb-ed { margin-top: 10px; padding-top: 6px; border-top: 1px solid rgba(201,164,92,.25); }
.nb-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 8px; margin: 8px 0; }
.nb-ph { margin: 0; padding: 0; font: inherit; color: inherit; background: none; border: 0; text-align: left; cursor: pointer; display: flex; flex-direction: column; gap: 2px; }
.nb-ph img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 6px; display: block; } .nb-ph span, .nb-ph figcaption { font-size: 11px; color: var(--ink-dim, #b9ab88); display: flex; align-items: center; gap: 4px; } .nb-ph figcaption .nb-del { margin-left: auto; }
.nb-thumb { width: 44px; height: 33px; object-fit: cover; border-radius: 4px; vertical-align: middle; }
.nb-day { font-size: 12.5px !important; color: var(--ink-dim, #b9ab88) !important; }
.nb-card { width: 100%; height: auto; border-radius: 8px; margin: 6px 0; display: block; }
.nb-why { margin: 2px 0 0; padding-left: 16px; font-size: 12px; } .nb-stops > li { padding: 8px 0; }
.nb-food { list-style: none; padding: 0; margin: 4px 0; columns: 2; column-gap: 10px; } .nb-food li { break-inside: avoid; display: flex; align-items: center; gap: 4px; font-size: 12.5px; } .nb-food li[hidden] { display: none; }
.nb-fg summary { cursor: pointer; margin-top: 6px; color: var(--gold-bright, #ecd08e); }
.nb-foot { margin-top: 14px; padding-top: 8px; border-top: 1px solid rgba(201,164,92,.25); }
.nb-err { color: #ffb4a6; font-size: 12px; min-height: 1em; margin: 4px 0; }
.gm-dbox.nb-dbox { width: min(620px, 100%); }
@media (max-width: 700px), (max-height: 500px) and (max-width: 1000px) { .nb-root { padding: 14px 12px 16px; } .nb-food { columns: 1; } }
`;
  document.head.appendChild(st);
}
