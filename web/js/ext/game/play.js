// Gameplay loops in the role-play mode (phase G3), loaded by mode.js after it opens (its "G3 hook" lines):
// - Quests (🎯, Q): today's 3 and this week's set (./quests.js, the same for everyone), each with a fact and its source;
//   checked every 1.5 s against where the player is (no frames asked); achievements; all kept in this browser.
// - Province teams: a signed-in player's arrivals, stamps and quests go to the Worker as signed events
//   (worker/progress.js re-checks them and scores); the weekly leaderboard by home province. Guests play locally.
// - Shared events (Tết countdown, Trung thu, a storm in the East Sea): pushed by the presence room to everyone online
//   at once; computed here from the same data where there is no Worker.
// - A shareable card (PNG drawn on a canvas, ./cards.js): passport count, quests, achievements.
import { t, lang } from "../../i18n.js";
import { esc, int } from "../../format.js";
import * as QS from "./quests.js";
import { activeEvents, STORMS_URL } from "./events.js";
import { now as clockNow, simulated } from "../../core/clock.js";
import { drawCard, cardBlob, SIZES } from "./cards.js";
import * as net from "./net.js";

const TICK_MS = 1500;
const ICON = { market: "🧺", fish: "🎣", harvest: "🌾", festival: "🏮", landmark: "🏛️", trips: "🚆", provinces: "🗺️", home: "🧧" };
const EV_ICON = { tet: "🧧", trungthu: "🏮", storm: "🌀" };
const JMA = { label: "Japan Meteorological Agency (RSMC Tokyo)", url: "https://www.jma.go.jp/bosai/map.html#contents=typhoon" };
const TZ = "Asia/Ho_Chi_Minh", LOC = () => (lang === "en" ? "en-GB" : "vi-VN");
const hm = (ms) => new Date(ms).toLocaleTimeString(LOC(), { hour: "2-digit", minute: "2-digit", timeZone: TZ });
const dmy = (ms) => new Date(ms).toLocaleDateString(LOC(), { day: "numeric", month: "long", year: "numeric", timeZone: TZ });
const months = (list) => list.map((m) => new Date(Date.UTC(2026, m - 1, 15)).toLocaleDateString(LOC(), { month: "long", timeZone: "UTC" })).join(", ");
const ACH = () => ({
  first_city: [t("First stamp"), t("Reach your first city.")],
  provinces_5: [t("Five provinces"), t("Stamp a city in 5 provinces.")],
  provinces_17: [t("Half the country"), t("Stamp a city in 17 provinces.")],
  provinces_all: [t("Every province"), t("Stamp a city in every province.")],
  landmarks_3: [t("Landmark hunter"), t("Collect 3 landmark stamps.")],
  landmarks_all: [t("Every landmark in the cities"), t("Collect every landmark stamp that lies inside a city scene.")],
  islands: [t("Hoàng Sa and Trường Sa"), t("Reach both archipelago scenes.")],
  trips_10: [t("Traveller"), t("Make 10 trips.")],
  modes_4: [t("Train, coach, plane and ferry"), t("Travel by all four.")],
  quests_10: [t("Ten quests"), t("Finish 10 quests.")],
  quests_50: [t("Fifty quests"), t("Finish 50 quests.")],
  streak_7: [t("A week in a row"), t("Finish a daily quest 7 days running.")],
  festival: [t("Festival goer"), t("Finish a festival quest.")],
  dusk: [t("Dusk at the harbour"), t("Finish a fishing-at-dusk quest.")],
});

let QP = null;
const loadQ = () => (QP ||= fetch(new URL("data/game/quests.json", document.baseURI)).then((r) => {
  if (!r.ok) throw new Error(`quests.json: HTTP ${r.status}`);
  return r.json();
}).catch((e) => { QP = null; throw e; }));

async function hmacHex(key, msg) {
  const enc = new TextEncoder(), k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function api(action, body) {
  try {
    const res = await fetch(net.apiUrl(`game/${action}`), body === undefined ? { credentials: "same-origin" }
      : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = (res.headers.get("Content-Type") || "").includes("application/json") ? await res.json() : null;
    return { ok: res.ok && !!data?.ok, status: res.status, body: data };
  } catch { return { ok: false, status: 0, body: null }; }
}

/** Called by mode.js once the session has its shell. Returns the hooks it calls: entered, events, detach. */
export function attach(s) { const p = new Play(s); p.init(); return p; }

class Play {
  constructor(s) {
    this.s = s; this.Q = null; this.play = QS.loadPlay(globalThis.localStorage);
    this.here = { city: null, at: 0 }; this.srvEvents = null; this.localEvents = []; this.feed = null;
    this.key = null; this.seq = 0; this.total = null; this.chain = Promise.resolve(); this.syncing = false; this.retry = {};
    this.sent = new Set(Object.keys(s.save.stamps).filter((k) => k.startsWith("ps:"))); // stamps from before: not re-sent
  }
  async init() {
    const s = this.s;
    injectCss();
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "gm-btn gm-qbtn"; btn.dataset.opens = "game-quests"; btn.title = t("Quests, achievements and the province leaderboard (Q)");
    btn.innerHTML = `🎯 <span>${esc(t("Quests"))}</span>`;
    btn.addEventListener("click", () => this.dialog("today"));
    s.$(".gm-actions")?.prepend(btn);
    this.banner = document.createElement("button");
    this.banner.type = "button"; this.banner.className = "gm-btn gm-ev"; this.banner.hidden = true;
    this.banner.addEventListener("click", () => this.eventCard());
    s.$(".gm-online")?.after(this.banner);
    this.onKey = (e) => {
      if (e.type !== "keydown" || e.key.toLowerCase() !== "q" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target.closest?.("input, select, textarea") || s.dialogOpen() || s.el.classList.contains("gm-away") || !s.world) return;
      this.dialog("today");
    };
    addEventListener("keydown", this.onKey, true);
    try { this.Q = await loadQ(); } catch (err) { console.warn("game: quests", err); return; }
    if (this.dead) return;
    if (s.cityId && !this.here.city) this.here = { city: s.cityId, at: Date.now() };
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.localEvents = activeEvents(this.Q, clockNow(), null); // (the year bar's time machine when set)
    this.renderBanner();
    if (!net.apiHost()) this.loadFeed(); // the rooms push storms where the Worker runs
    this.tick();
  }
  async loadFeed() {
    try {
      const r = await fetch(STORMS_URL, { credentials: "omit", referrerPolicy: "no-referrer" });
      this.feed = r.ok ? await r.json() : null;
    } catch { this.feed = null; }
    if (this.dead || !this.Q) return;
    this.localEvents = activeEvents(this.Q, clockNow(), simulated() ? null : this.feed); // (live storms only at the real time)
    this.renderBanner();
  }
  detach() { this.dead = true; clearInterval(this.timer); removeEventListener("keydown", this.onKey, true); }

  // --- hooks from mode.js ----------------------------------------------------------------------------------------
  /** The player is now in scene id (via = the travel.json leg of a trip, or null for a switch). */
  entered(id, via) {
    const now = Date.now();
    this.here = { city: id, at: now };
    const leg = via && this.Q?.legs.find((l) => l[0] === via);
    if (leg) { this.play.trips.push({ at: now, mode: leg[1], to: id, state: this.Q.scenes[id]?.state }); QS.savePlay(globalThis.localStorage, this.play); }
    if (this.key) this.send("arrive", id, via || "");
  }
  /** A presence room's {t: "events", list}. */
  events(m) { if (Array.isArray(m?.list)) { this.srvEvents = m.list.slice(0, 8); this.renderBanner(); } }

  // --- the check loop (timers only; no frames) -----------------------------------------------------------------------
  tick() {
    const s = this.s, Q = this.Q;
    if (this.dead || !Q || !s.world) return;
    if (s.player && s.online && !this.key && !this.syncing) this.sync();
    if (!s.player && this.key) { this.key = null; this.total = null; } // signed out
    const now = Date.now(), counts = QS.weekCounts(this.play, now);
    const near = s.near?.kind === "market" ? "market" : s.near?.data?.stamp?.stamp || null; // a market, or the stamp key of a landmark
    const ctx = { now, city: s.cityId, arrived: this.here.city === s.cityId ? this.here.at : null, home: s.save.char?.home, near, ...counts };
    const before = this.achDone();
    for (const q of QS.questsAt(Q, now)) if (!this.play.done[q.id] && QS.questMet(Q, q, ctx)) this.complete(q);
    for (const k of Object.keys(s.save.stamps)) {
      if (!k.startsWith("ps:") || this.sent.has(k)) continue;
      this.sent.add(k);
      if (Q.stamps.some((x) => x[0] === k.slice(3))) this.send("stamp", k.slice(3));
    }
    const after = this.achDone(), A = ACH();
    for (const id of after) if (!before.has(id)) s.toast(`🏅 ${t("Achievement: {name}", { name: A[id]?.[0] || id })}`);
    if (!this.lastBanner || now - this.lastBanner > 20e3) this.renderBanner();
  }
  achDone() { return new Set(QS.achievements(this.Q, this.s.save, this.play, this.s.pass).filter((a) => a.done).map((a) => a.id)); }
  complete(q) {
    this.play.done[q.id] = Date.now();
    QS.savePlay(globalThis.localStorage, this.play);
    this.s.toast(`🎯 ${t("Quest done: {name} (+{n})", { name: this.text(q).title, n: int(q.pts) })}`);
    this.send("quest", q.id);
  }

  // --- the Worker: signed events (signed-in players only) ---------------------------------------------------------------
  async sync() {
    this.syncing = true;
    const r = await api("start", {});
    this.syncing = false;
    if (!r.ok || this.dead) return;
    this.key = r.body.key; this.seq = r.body.seq; this.total = r.body.pts; this.skew = (r.body.now || Date.now()) - Date.now();
    if (this.s.cityId) { // tell the server where we are (a switch: no points); time here counts from now, as on the server
      this.here = { city: this.s.cityId, at: Date.now() };
      this.send("arrive", this.s.cityId, "");
    }
    // quests of the current sets finished before signing in (or on another device's session): claim them now; the
    // server re-checks each against what it saw (a not_met is retried a few times while the minute there runs)
    for (const q of QS.questsAt(this.Q, Date.now())) if (this.play.done[q.id]) this.send("quest", q.id);
  }
  send(kind, arg, via = "") {
    if (!this.s.player || !this.s.online) return;
    this.chain = this.chain.then(() => this.post(kind, arg, via, true)).catch(() => {});
  }
  async post(kind, arg, via, retry) {
    if (!this.key || this.dead) return;
    const e = { seq: ++this.seq, at: Math.round(Date.now() + (this.skew || 0)), kind, arg, via }; // the server's clock
    e.sig = await hmacHex(this.key, `${e.seq}|${e.at}|${e.kind}|${e.arg}|${e.via}`);
    const r = await api("event", e);
    if (retry && (r.status === 401 || r.status === 409)) { // a new session or a stale number: fetch the key again, once
      const st = await api("start", {});
      if (!st.ok) { this.key = null; return; }
      this.key = st.body.key; this.seq = st.body.seq;
      return this.post(kind, arg, via, false);
    }
    if (!r.ok) return;
    this.total = r.body.total;
    if (kind === "quest" && r.body.reason === "not_met" && (this.retry[arg] = (this.retry[arg] || 0) + 1) <= 5) setTimeout(() => this.send("quest", arg), 20e3); // the server's minute there may end a little later
    if (r.body.pts > 0) this.s.toast(`🏆 ${t("+{n} points for {province}", { n: int(r.body.pts), province: this.s.provinceName(this.s.save.char?.home) })}`);
    else if (kind === "arrive" && r.body.reason === "too_fast") this.s.toast(t("That trip was too quick to count for the leaderboard."));
  }

  // --- texts: each quest's title, task and fact (with its source) -----------------------------------------------------
  src(id) { const i = this.Q.source_info[id]; return i ? { label: i.publisher.length < 60 ? i.publisher : i.title, url: i.url } : null; }
  text(q) {
    const s = this.s, Q = this.Q, city = q.scene ? s.cityName(q.scene) : "", sc = Q.scenes[q.scene] || {};
    const prov = s.provinceName(sc.state || q.state), region = q.region === "north" ? t("the North") : t("the South");
    const facts = [];
    let title, task;
    if (q.kind === "market") {
      title = t("Morning market in {city}", { city });
      task = t("Be in {city} between {a} and {b} and walk up to a market.", { city, a: hm(q.from), b: hm(q.to) });
      facts.push({ text: t("OpenStreetMap maps {n} marketplaces in {province}, {m} of them in this city's square. Markets are busiest early in the morning (typical hours, illustrative).", { n: int(q.prov), province: prov, m: int(q.n) }), src: this.src("osm_poi") });
    } else if (q.kind === "fish") {
      title = t("Fishing boats at dusk: {city}", { city });
      task = t("Be in {city} around sunset, between {a} and {b}.", { city, a: hm(q.from), b: hm(q.to) });
      facts.push({ text: t("{harbour} is a fishing harbour on OpenStreetMap, {km} km from the city centre. Sunset there today: {time}. In the atlas the boats go out at sunset and come back at dawn (illustrative).", { harbour: q.harbour.name, km: q.harbour.km.toLocaleString(LOC()), time: hm(q.sunset) }), src: { label: "OpenStreetMap", url: `https://www.openstreetmap.org/${q.harbour.osm}` } });
    } else if (q.kind === "harvest") {
      title = t("Rice harvest: {city}", { city });
      task = q.set === "weekly" ? t("Visit {city} this week and stay a minute.", { city }) : t("Visit {city} today and stay a minute.", { city });
      facts.push({ text: t("In {region}, the {season} rice crop is planted in {plant} and harvested in {harvest}.", { region, season: t(q.season), plant: months(q.plant), harvest: months(q.harvest) }), src: this.src("usda_ipad_cropcal") });
    } else if (q.kind === "festival") {
      title = q.festival;
      task = q.set === "weekly" ? t("Be in {city} this week ({province}).", { city, province: prov }) : t("Be in {city} today, the festival day ({province}).", { city, province: prov });
      facts.push({ text: t("{festival} is held on day {d} of lunar month {m}; this year that is {date}.", { festival: q.festival, d: q.lunar[0], m: q.lunar[1], date: dmy(QS.at0(q.date)) }), src: this.src("wikipedia_vi_festivals") });
      facts.push({ text: t("Lunar dates converted with Hồ Ngọc Đức's Vietnamese lunar calendar (UTC+7)."), src: this.src("hnd_amlich") });
    } else if (q.kind === "landmark") {
      const st = s.pass?.stamps.find((x) => x.stamp === q.stamp), name = st ? (lang === "en" && st.name_en) || st.short || st.name : q.stamp;
      title = t("Visit {name}", { name });
      task = t("Walk up to {name} in {city} today.", { name, city });
      if (st) facts.push({ text: st.year ? t("{name}: {rule}, {year}.", { name: st.name, rule: t(RULE[st.rule] || "Landmark"), year: st.year }) : t("{name}: {rule}.", { name: st.name, rule: t(RULE[st.rule] || "Landmark") }), src: this.src(q.src?.[0]) });
    } else if (q.kind === "trips") {
      const n = QS.weekCounts(this.play, Date.now()).trips;
      title = t("On the move");
      task = t("Make {n} trips by train, coach, plane or ferry this week ({k} of {n}).", { n: q.n, k: Math.min(n, q.n) });
      const L = Q.travel.legs;
      facts.push({ text: t("The game's travel network has {rail} rail, {road} road, {air} air and {ferry} ferry legs; by rail Hà Nội → TP. Hồ Chí Minh is about {km} km along OpenStreetMap track.", { rail: L.rail, road: L.road, air: L.air, ferry: L.ferry, km: int(Q.travel.hn_hcm_rail_km) }), src: this.src("h3_osm_vietnam") });
    } else if (q.kind === "provinces") {
      const n = QS.weekCounts(this.play, Date.now()).provinces;
      title = t("Province hopping");
      task = t("Travel into {n} different provinces this week ({k} of {n}).", { n: q.n, k: Math.min(n, q.n) });
      facts.push({ text: t("Since the 2025 merger Vietnam has {n} provinces and centrally run cities.", { n: Q.travel.provinces }), src: this.src("sapnhap_bando_official") });
    } else if (q.kind === "home") {
      const home = s.save.char?.home;
      title = t("Home for Tết");
      task = t("Visit your home province, {province}, before Tết.", { province: home ? s.provinceName(home) : "…" });
      facts.push({ text: t("Mùng 1 Tết {year} falls on {date}.", { year: q.year, date: dmy(q.tet) }), src: this.src("hnd_amlich") });
    } else title = q.kind;
    return { title, task, facts };
  }

  // --- the dialog: today, this week, achievements, leaderboard, share --------------------------------------------------
  dialog(tab) {
    const s = this.s;
    if (!this.Q) { s.toast(t("Quests could not load. Check the connection and try again.")); return; }
    const now = Date.now(), tabs = [["today", t("Today")], ["week", t("This week")], ["ach", t("Achievements")], ["board", t("Leaderboard")], ["share", t("Share")]];
    const head = `<h2>🎯 ${esc(t("Quests"))}</h2><div class="gm-tabs" role="tablist">${tabs.map(([v, l]) => `<button type="button" role="tab" class="gm-btn" aria-selected="${v === tab}" data-qtab="${v}">${esc(l)}</button>`).join("")}</div>`;
    let body = "";
    const list = (qs) => `<ul class="gm-qs">${qs.map((q) => {
      const x = this.text(q), done = this.play.done[q.id], open = now >= q.from && now < q.to;
      const when = done ? `✔ ${esc(t("Done"))}` : open ? esc(t("Open until {time}", { time: q.set === "weekly" ? dmy(q.to - 1) : hm(q.to) })) : now < q.from ? esc(t("Opens at {time}", { time: hm(q.from) })) : esc(t("Closed"));
      return `<li class="${done ? "gm-qdone" : ""}"><div class="gm-qh"><span aria-hidden="true">${ICON[q.kind] || "🎯"}</span> <b>${esc(x.title)}</b> <span class="gm-qpts">+${int(q.pts)}</span></div>
        <div>${esc(x.task)}</div><div class="gm-muted">${when}</div>
        <ul class="gm-facts">${x.facts.map((f) => `<li>${esc(f.text)}${f.src ? ` <span class="gm-src">— ${/^https?:\/\//.test(f.src.url || "") ? `<a href="${esc(f.src.url)}" target="_blank" rel="noopener">${esc(f.src.label)}</a>` : esc(f.src.label)}</span>` : ""}</li>`).join("")}</ul></li>`;
    }).join("")}</ul>`;
    if (tab === "today") body = `<p class="gm-muted">${esc(t("Three quests a day, the same for everyone, made from the atlas's data and today's date. Times are Vietnam time."))}</p>${list(QS.daily(this.Q, now))}`;
    else if (tab === "week") body = `<p class="gm-muted">${esc(t("This week's quests ({from} to {to}).", { from: dmy(QS.weekStart(now)), to: dmy(QS.weekStart(now) + QS.WEEK - 1) }))}</p>${list(QS.weekly(this.Q, now))}`;
    else if (tab === "ach") {
      const A = ACH(), a = QS.achievements(this.Q, s.save, this.play, s.pass);
      body = `<p class="gm-muted">${esc(t("{n} of {m} achievements. Kept in this browser.", { n: int(a.filter((x) => x.done).length), m: int(a.length) }))}</p><ul class="gm-ach">${a.map((x) => `<li class="${x.done ? "gm-got" : ""}"><span class="gm-stamp" aria-hidden="true">${x.done ? "🏅" : "·"}</span><b>${esc(A[x.id]?.[0] || x.id)}</b> <span class="gm-muted">${esc(A[x.id]?.[1] || "")} (${int(x.n)}/${int(x.of)})</span></li>`).join("")}</ul>`;
    } else if (tab === "board") body = `<div class="gm-board">${esc(t("Loading…"))}</div>`;
    else body = this.shareHtml();
    const d = s.dialog(`${head}${body}<div class="gm-row"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>`, `[data-qtab="${tab}"]`);
    d.querySelectorAll("[data-qtab]").forEach((b) => b.addEventListener("click", () => this.dialog(b.dataset.qtab)));
    if (tab === "board") this.board(d.querySelector(".gm-board"));
    if (tab === "share") this.shareBind(d);
  }
  async board(el) {
    const s = this.s, home = s.save.char?.home;
    if (!s.online) { el.innerHTML = `<p>${esc(t("The province leaderboard is only on atlasvn.online. Your quests and achievements still count here, in this browser."))}</p>`; return; }
    const r = await api("board");
    if (!el.isConnected) return;
    if (!r.ok) { el.innerHTML = `<p>${esc(t("No connection to the server. Try again."))}</p>`; return; }
    const teams = r.body.teams || [], top = r.body.top || [];
    const me = s.player ? `<p>${esc(t("Your points this week: {n}, for {province}.", { n: int(this.total ?? 0), province: s.provinceName(s.player.home) }))}</p>`
      : `<p>${esc(t("Guests play in this browser only. Sign in to earn points for your home province ({province}).", { province: home ? s.provinceName(home) : "…" }))}</p>`; // (sign in: 🔑 Account in the top row, its one opener)
    el.innerHTML = `<p class="gm-muted">${esc(t("Week {week}: teams are home provinces. Points come from trips along the travel network, landmark stamps and quests, each checked on the server (travel time, walking time, hours). Only display names and home provinces are shown.", { week: r.body.week }))}</p>${me}
      <h3 class="gm-kind">${esc(t("Province teams"))}</h3>${teams.length ? `<ol class="gm-rank">${teams.map((x) => `<li class="${x.home === home ? "gm-me" : ""}"><b>${esc(s.provinceName(x.home))}</b> · ${esc(t("{n} points", { n: int(x.pts) }))} · ${esc(t("{n} players", { n: int(x.players) }))}</li>`).join("")}</ol>` : `<p class="gm-muted">${esc(t("No points yet this week."))}</p>`}
      <h3 class="gm-kind">${esc(t("Explorers"))}</h3>${top.length ? `<ol class="gm-rank">${top.map((x) => `<li><b>${esc(x.name)}</b> (${esc(s.provinceName(x.home))}) · ${esc(t("{n} points", { n: int(x.pts) }))}</li>`).join("")}</ol>` : ""}`;
  }

  // --- the share card -----------------------------------------------------------------------------------------------------
  cardData() {
    const s = this.s, Q = this.Q, st = s.save.stamps, c = s.save.char;
    const provs = new Set(Object.keys(st).filter((k) => k.startsWith("city:")).map((k) => Q.scenes[k.slice(5)]?.state).filter(Boolean));
    const nP = s.pass?.provinces?.length || Q.travel.provinces, lms = Object.keys(st).filter((k) => k.startsWith("ps:")).length;
    const ach = QS.achievements(Q, s.save, this.play, s.pass).filter((a) => a.done).length;
    const title = c ? t("I'm from {province} and I've been to {n} of {m} provinces", { province: s.provinceName(c.home), n: provs.size, m: nP }) : t("I've been to {n} of {m} provinces", { n: provs.size, m: nP });
    const lines = [t("{n} landmark stamps", { n: int(lms) }), t("{n} quests done", { n: int(Object.keys(this.play.done).length) }), t("{n} achievements", { n: int(ach) })];
    if (s.player && this.total != null) lines.push(t("{n} points this week for {province}", { n: int(this.total), province: s.provinceName(s.player.home) }));
    const dots = Object.entries(Q.scenes).map(([, v]) => ({ x: v.map[0], y: v.map[1], on: provs.has(v.state) }));
    return { title, lines, badge: `${provs.size}/${nP}`, dots, footer: `atlasvn.online · ${t("Role-play")} · ${dmy(Date.now())}${c?.name ? ` · ${c.name}` : ""}` };
  }
  shareHtml() {
    return `<p class="gm-muted">${esc(t("A picture of your passport to share. Made in this browser; nothing is uploaded."))}</p>
      <div class="gm-tabs" role="radiogroup" aria-label="${esc(t("Card size"))}">${Object.entries(SIZES).map(([k, [w, h]], i) => `<button type="button" role="radio" class="gm-btn" aria-checked="${i === 0}" data-size="${k}">${esc(k === "wide" ? t("Wide (Facebook, Zalo)") : t("Square (Zalo, Instagram)"))} ${w}×${h}</button>`).join("")}</div>
      <canvas class="gm-card-pv" role="img" aria-label="${esc(t("Preview of the card"))}"></canvas>
      <div class="gm-row"><button type="button" class="gm-btn gm-primary" data-x="share">📤 ${esc(t("Share"))}</button><button type="button" class="gm-btn" data-x="save">💾 ${esc(t("Save PNG"))}</button></div><p class="gm-err" role="status"></p>`;
  }
  shareBind(d) {
    let size = "wide";
    const cv = d.querySelector(".gm-card-pv"), data = this.cardData(), msg = (m) => { d.querySelector(".gm-err").textContent = m; };
    const draw = () => drawCard(cv, data, size);
    draw();
    d.querySelectorAll("[data-size]").forEach((b) => b.addEventListener("click", () => { size = b.dataset.size; d.querySelectorAll("[data-size]").forEach((x) => x.setAttribute("aria-checked", String(x === b))); draw(); }));
    const file = async () => new File([await cardBlob(data, size)], `atlasvn-${size}.png`, { type: "image/png" });
    d.querySelector("[data-x=save]").addEventListener("click", async () => {
      const f = await file(), a = document.createElement("a");
      a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    });
    d.querySelector("[data-x=share]").addEventListener("click", async () => {
      const f = await file();
      if (navigator.canShare?.({ files: [f] })) {
        try { await navigator.share({ files: [f], title: data.title, text: `${data.title} · atlasvn.online` }); } catch { /* cancelled */ }
      } else msg(t("This browser cannot share a picture directly. Use Save PNG, then post it."));
    });
  }

  // --- shared events --------------------------------------------------------------------------------------------------
  list() { return simulated() ? this.localEvents : this.srvEvents ?? this.localEvents; } // (the rooms push the real time's events)
  label(e, now = Date.now()) {
    if (e.kind === "tet") {
      if (now >= e.at) return t("Happy Tết {year}!", { year: e.year });
      const left = e.at - now, d = Math.floor(left / 864e5), h = Math.floor((left % 864e5) / 36e5), m = Math.floor((left % 36e5) / 6e4);
      return d >= 1 ? t("Tết {year}: {d} days {h} h to go", { year: e.year, d, h }) : t("Tết {year}: {h} h {m} min to go", { year: e.year, h, m });
    }
    if (e.kind === "trungthu") return now >= e.at ? t("Trung thu tonight") : t("Trung thu on {date}", { date: dmy(e.at) });
    if (e.kind === "storm") return e.inside ? t("Storm {name} over the East Sea", { name: e.name || e.number }) : t("Storm {name} heading for the East Sea", { name: e.name || e.number });
    return "";
  }
  renderBanner() {
    this.lastBanner = Date.now();
    const l = this.list(), b = this.banner;
    if (!b) return;
    const e = l.find((x) => x.kind === "storm") || l[0];
    b.hidden = !e;
    if (e) { b.textContent = `${EV_ICON[e.kind] || "📣"} ${this.label(e)}`; b.title = t("Shared event: everyone online sees it. Click for details."); }
  }
  eventCard() {
    const rows = this.list().map((e) => {
      if (e.kind === "tet") return { text: `${this.label(e)}. ${t("Mùng 1 Tết {year} falls on {date}.", { year: e.year, date: dmy(e.at) })}`, src: this.src("hnd_amlich") };
      if (e.kind === "trungthu") return { text: t("Tết Trung thu is day 15 of lunar month 8: {date} this year.", { date: dmy(e.at) }), src: this.src("hnd_amlich") };
      if (e.kind === "storm") return { text: t("The Japan Meteorological Agency is tracking {name} at {lat}°N {lon}°E ({time} UTC). The atlas shows it for awareness; follow the official warnings.", { name: e.name || e.number, lat: e.lat, lon: e.lon, time: (e.time || "").slice(0, 16).replace("T", " ") }), src: JMA };
      return null;
    }).filter(Boolean);
    this.s.card(t("Shared events"), t("Everyone online sees these at the same moment."), rows);
  }
}
const RULE = { world_heritage: "World Heritage site", national_park: "National park", research_university: "National or regional university", landmark: "Landmark", special_national_relic: "Special national relic" };

function injectCss() {
  if (document.getElementById("gm3-css")) return;
  const st = document.createElement("style");
  st.id = "gm3-css";
  st.textContent = `
.gm-ev { background: #5a1f14e6; border-color: #f0c040; font-size: 12px; padding: 5px 9px; min-height: 30px; max-width: 46vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gm-ev[hidden] { display: none; }
.gm-qs { list-style: none; padding: 0; margin: 4px 0; display: flex; flex-direction: column; gap: 8px; }
.gm-qs > li { border: 1px solid #c9a45c55; border-radius: 8px; padding: 8px 10px; }
.gm-qs > li.gm-qdone { border-color: #6fbf73; background: #12301a66; }
.gm-qh { font-size: 14px; margin-bottom: 2px; } .gm-qpts { color: #f0c040; font-weight: 600; margin-left: 4px; }
.gm-facts { margin: 4px 0 0; padding-left: 16px; font-size: 12px; color: var(--ink-dim, #b9ab88); }
.gm-tabs:has([data-qtab]), .gm-tabs:has([data-size]) { flex-wrap: wrap; }
.gm-ach { list-style: none; padding: 0; } .gm-ach li { margin: 6px 0; }
.gm-rank { padding-left: 22px; } .gm-rank li { margin: 3px 0; } .gm-rank .gm-me { color: #f0c040; }
.gm-card-pv { width: 100%; height: auto; display: block; border-radius: 8px; margin: 6px 0; background: #f6ecd4; }
.gm-dbox:has(.gm-card-pv) { width: min(640px, 100%); }
@media (max-width: 700px) { .gm-qbtn span { display: none; } .gm-ev { max-width: calc(100vw - 32px); order: 9; } }
@media (max-height: 500px) and (orientation: landscape) { .gm-qbtn span { display: none; } }
`;
  document.head.appendChild(st);
}
