// "Hành trình thế hệ" (generation journey) in the role-play mode (phase G4b), loaded by mode.js (its "G4b hook" lines).
// The player picks a generation (decade of birth: kept in this browser only, never sent); the route then goes through
// the decades from that one to now, one stop per decade in a real scene (web/data/game/journey.json, built by
// pipeline/build/game_journey.py, rules in the file). Between stops the player rides the travel legs (shortest route
// over travel.json, one leg per press; no teleport); arriving at a stop opens its card: the decade's History list
// events, expressways opened, the province's population and income where NSO has them, each with its source.
import { t, lang } from "../../i18n.js";
import { esc, int } from "../../format.js";
import * as K from "./cities.js";
import * as L from "./logic.js";

export const STORE = "vnciv-game-journey"; // {v: 1, gen, i (the stop being travelled to), done: [decades]}
const GENS = [1950, 1960, 1970, 1980, 1990, 2000, 2010]; // mode.js GENS
const ICON = { rail: "🚆", air: "✈️", road: "🚌", ferry: "⛴️" };

let JP = null;
const loadJ = () => (JP ||= fetch(new URL("data/game/journey.json", document.baseURI)).then((r) => {
  if (!r.ok) throw new Error(`journey.json: HTTP ${r.status}`);
  return r.json();
}).catch((e) => { JP = null; throw e; }));

/** The stops from a generation's decade on (gen = 1950…2010; anything else → none). */
export const stopsFor = (J, gen) => (GENS.includes(+gen) ? J.stops.filter((s) => s.decade >= +gen) : []);

/**
 * Shortest route (km) from scene `from` to scene `to` over travel legs between scenes in `ids` (a Set). legs: travel.json
 * legs [{id, a, b, km}]. → [leg ids] ([] when from = to), or null when no route.
 */
export function route(legs, from, to, ids) {
  if (from === to) return [];
  const adj = new Map();
  for (const l of legs || []) {
    if (!ids.has(l.a) || !ids.has(l.b)) continue;
    for (const [p, q] of [[l.a, l.b], [l.b, l.a]]) { if (!adj.has(p)) adj.set(p, []); adj.get(p).push([q, l]); }
  }
  const dist = new Map([[from, 0]]), prev = new Map(), done = new Set();
  for (;;) { // ponytail: O(n²) Dijkstra over 65 scenes; a heap if the graph grows to thousands of nodes
    let u = null, du = Infinity;
    for (const [n, d] of dist) if (!done.has(n) && d < du) { u = n; du = d; }
    if (u == null) return null;
    if (u === to) break;
    done.add(u);
    for (const [v, l] of adj.get(u) || []) if (du + l.km < (dist.get(v) ?? Infinity)) { dist.set(v, du + l.km); prev.set(v, [u, l.id]); }
  }
  const out = [];
  for (let n = to; n !== from; n = prev.get(n)[0]) out.unshift(prev.get(n)[1]);
  return out;
}

export function loadState(storage) {
  try { const v = JSON.parse(storage?.getItem(STORE) || "null"); if (v?.v === 1 && GENS.includes(v.gen)) return { v: 1, gen: v.gen, i: Math.max(0, v.i | 0), done: Array.isArray(v.done) ? v.done.filter(Number.isInteger) : [] }; } catch { /* private mode */ }
  return null;
}
export function saveState(storage, st) { try { if (st) storage.setItem(STORE, JSON.stringify(st)); else storage.removeItem(STORE); } catch { /* private mode */ } }

/** Called by mode.js once the session has its shell. Returns the hooks it calls: entered, detach. */
export function attach(s) { const j = new Journey(s); j.init(); return j; }

class Journey {
  constructor(s) { this.s = s; this.J = null; this.st = loadState(globalThis.localStorage); }
  async init() {
    const s = this.s;
    injectCss();
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "gm-btn gm-jbtn"; btn.dataset.opens = "game-journey"; btn.title = t("Generation journey: through the decades since you were born");
    btn.innerHTML = `🧭 <span>${esc(t("Journey"))}</span>`;
    btn.addEventListener("click", () => this.dialog());
    s.$(".gm-actions")?.prepend(btn);
    this.banner = document.createElement("button");
    this.banner.type = "button"; this.banner.className = "gm-btn gm-jr"; this.banner.hidden = true;
    this.banner.addEventListener("click", () => this.next());
    s.$(".gm-online")?.after(this.banner);
    if (this.st) { try { this.J = await loadJ(); } catch { return; } this.renderBanner(); }
  }
  detach() { this.dead = true; }
  stops() { return this.J && this.st ? stopsFor(this.J, this.st.gen) : []; }
  stop() { return this.stops()[this.st?.i] || null; }

  // --- hooks --------------------------------------------------------------------------------------------------------------
  entered(id) {
    if (this.dead) return;
    const st = this.stop();
    if (st && st.scene === id) this.arrive(st);
    this.renderBanner();
  }

  arrive(st) {
    if (!this.st.done.includes(st.decade)) this.st.done.push(st.decade);
    this.st.i = Math.min(this.stops().length, this.st.i + 1);
    saveState(globalThis.localStorage, this.st);
    this.card(st);
    this.renderBanner();
  }
  /** The stop's card: the decade's facts, each with its source. */
  card(st) {
    const s = this.s, vi = lang !== "en", rows = [];
    const sx = st.stats || {};
    if (sx.population) rows.push({ text: t("Population of {area} in {y}: {n}.", { area: sx.population.area, y: sx.population.year, n: int(sx.population.value) }), src: { label: sx.population.label, url: sx.population.url } });
    if (sx.income) rows.push({ text: t("Monthly income per head in {area} in {y}: {n} thousand đồng.", { area: sx.income.area, y: sx.income.year, n: int(sx.income.value) }), src: { label: t("NSO Statistical Yearbook"), url: sx.income.url } });
    if (!sx.population && !sx.income) rows.push({ text: t("The atlas's province figures start in 2010, so this decade has none."), src: null });
    for (const e of st.events) rows.push({ text: `${e.date} · ${vi ? e.title_vi || e.title : e.title}. ${vi ? e.text_vi || e.text : e.text}${e.here ? "" : ` (${t("across the country")})`}`, src: { label: "Wikipedia", url: e.cite } });
    if (st.roads_total) {
      rows.push({ text: t("Expressways opened in the {d}s: {n}.", { d: st.decade, n: int(st.roads_total) }), src: null });
      for (const r of st.roads.slice(0, 4)) rows.push({ text: `${r.name} (${r.year})`, src: r.source ? { label: "Wikipedia", url: r.source } : null });
    } else if (st.decade >= 2000) rows.push({ text: t("No expressway with an opening year in the atlas opened in the {d}s.", { d: st.decade }), src: null });
    const nx = this.stop();
    rows.push({ text: nx ? t("Next stop: the {d}s in {city}. Press 🧭 at the top to ride there.", { d: nx.decade, city: s.cityName(nx.scene) }) : t("That was the last stop: the journey has reached today."), src: null });
    s.card(t("The {d}s: {city}", { d: st.decade, city: s.cityName(st.scene) }), t("Generation journey, stop {n} of {m}", { n: this.stops().indexOf(st) + 1, m: this.stops().length }), rows);
  }

  /** The banner: the next stop and the next leg; a press rides that leg (or shows the stop's card when already there). */
  async next() {
    const s = this.s, st = this.stop();
    if (!st) return this.dialog();
    if (s.riding || s.el.classList.contains("gm-away") || !s.world) return;
    if (st.scene === s.cityId) return this.arrive(st);
    const o = await this.leg(st);
    if (!o) { s.toast(t("No route from here to {city}. Try Travel.", { city: s.cityName(st.scene) })); return; }
    s.trip(o);
  }
  async leg(st) {
    const s = this.s;
    let tr = null;
    try { tr = await K.loadTravel(); } catch { return null; }
    const ids = new Set(s.man.cities.map((c) => c.id)), r = route(tr.legs, s.cityId, st.scene, ids);
    if (!r?.length) return null;
    const o = L.legsFrom(tr.legs, s.cityId, s.man.cities).find((x) => x.leg.id === r[0]);
    if (o) o.left = r.length;
    return o;
  }
  async renderBanner() {
    const b = this.banner, st = this.stop();
    if (!b || this.dead) return;
    b.hidden = !st;
    if (!st) return;
    const s = this.s, here = st.scene === s.cityId;
    b.textContent = here ? `🧭 ${t("{d}s: you are here, open the stop", { d: st.decade })}` : `🧭 ${t("{d}s → {city}", { d: st.decade, city: s.cityName(st.scene) })}`;
    b.title = t("Generation journey: the next stop. Press to ride the next leg.");
    if (here || !s.cityId) return;
    const o = await this.leg(st);
    if (o && this.stop() === st && !this.dead) b.textContent += ` · ${ICON[o.leg.mode] || "🚆"} ${s.cityName(o.to)}${o.left > 1 ? ` (${t("{n} legs", { n: o.left })})` : ""}`;
  }

  // --- the dialog: pick the generation, see the stops ------------------------------------------------------------------------
  async dialog() {
    const s = this.s;
    try { this.J ||= await loadJ(); } catch { s.toast(t("The journey could not load. Check the connection and try again.")); return; }
    if (this.dead) return;
    const gen = this.st?.gen ?? (GENS.includes(+s.save.char?.gen) ? +s.save.char.gen : 1990);
    const list = stopsFor(this.J, gen), cur = this.st?.gen === gen ? this.st.i : -1;
    const d = s.dialog(`<h2>🧭 ${esc(t("Generation journey"))}</h2>
      <p class="gm-muted">${esc(t("A route through the decades since you were born, one stop per decade in a real city, with that decade's events, roads and figures from the atlas, each with its source. You ride the trains, coaches, planes and ferries between stops. Your generation stays in this browser."))}</p>
      <form class="gm-form" novalidate><label>${esc(t("Born in"))}<select name="gen">${GENS.map((g) => `<option value="${g}"${g === gen ? " selected" : ""}>${esc(t("the {d}s", { d: g }))}</option>`).join("")}</select></label></form>
      <ol class="gm-jstops">${list.map((x, i) => `<li class="${this.st?.gen === gen && this.st.done.includes(x.decade) ? "gm-got" : ""}${i === cur ? " gm-jcur" : ""}"><b>${esc(t("the {d}s", { d: x.decade }))}</b> · ${esc(s.cityName(x.scene))} <span class="gm-muted">(${esc(s.provinceName(x.state))})</span>${x.events[0] ? `<br><span class="gm-muted">${esc(lang !== "en" ? x.events[0].title_vi || x.events[0].title : x.events[0].title)}</span>` : ""}</li>`).join("")}</ol>
      <p class="gm-muted">${esc(t("How each stop is chosen: {rule}", { rule: t("the city with the most of that decade's placed History events, never the same city twice in a row.") }))}</p>
      <div class="gm-row"><button type="button" class="gm-btn gm-primary" data-j="go">${esc(cur > 0 && cur < list.length ? t("Continue the journey") : t("Start the journey"))}</button>${this.st ? `<button type="button" class="gm-btn" data-j="stop">${esc(t("End the journey"))}</button>` : ""}<button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>`, "[data-j=go]");
    d.querySelector("select").addEventListener("change", (e) => { this.st = { v: 1, gen: +e.target.value, i: 0, done: [] }; saveState(globalThis.localStorage, this.st); this.dialog(); });
    d.querySelector("[data-j=go]").addEventListener("click", () => {
      if (!this.st || this.st.gen !== gen || this.st.i >= list.length) this.st = { v: 1, gen, i: 0, done: [] };
      saveState(globalThis.localStorage, this.st);
      s.closeDialog();
      this.renderBanner();
      const st = this.stop();
      if (st?.scene === s.cityId) this.arrive(st); else if (st) s.toast(t("First stop: the {d}s in {city}. Press 🧭 at the top to ride there.", { d: st.decade, city: s.cityName(st.scene) }));
    });
    d.querySelector("[data-j=stop]")?.addEventListener("click", () => { this.st = null; saveState(globalThis.localStorage, null); this.renderBanner(); s.closeDialog(); });
  }
}

function injectCss() {
  if (document.getElementById("gm4j-css")) return;
  const st = document.createElement("style");
  st.id = "gm4j-css";
  st.textContent = `
.gm-jr { background: #14324ae6; border-color: #9fd3ff; font-size: 12px; padding: 5px 9px; min-height: 30px; max-width: 46vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gm-jr[hidden] { display: none; }
.gm-jstops { padding-left: 22px; } .gm-jstops li { margin: 6px 0; } .gm-jstops .gm-got b::after { content: " ✔"; color: #6fbf73; }
.gm-jstops .gm-jcur { border-left: 3px solid #9fd3ff; padding-left: 6px; margin-left: -9px; }
@media (max-width: 700px) { .gm-jbtn span { display: none; } .gm-jr { max-width: calc(100vw - 32px); order: 10; }
  .gm .gm-card { top: max(150px, var(--gm-top, 150px)); } } /* the banners wrap under the top bar on phones: the card starts below them */
@media (max-height: 500px) and (orientation: landscape) { .gm-jbtn span { display: none; } }
`;
  document.head.appendChild(st);
}
