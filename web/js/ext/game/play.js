// Role-play Quests, Passport Stamps & Achievements modal (`play.js`), connected back to 3D via `.gm-dialog`.
// Opened by `"j"` keybind (`features/play.js` in M6). Zero top-bar buttons (`.gm-ev` / `.gm-qbtn`) and zero Settings tabs.
import { keyName, keyOf } from "./keys.js";
import { t, lang } from "../../i18n.js";
import { esc, int } from "../../format.js";
import * as QS from "./quests.js";
import { activeEvents, STORMS_URL } from "./events.js";
import { now as clockNow, simulated } from "../../core/clock.js";
import { loadPassport } from "./cities.js";
import { earnVnd, formatVnd, walletOf } from "./economy.js";
import { landmarkStamps, loadJ } from "./journal.js";
import * as net from "./net.js";

const TICK_MS = 1500;
const ICON = { market: "🧺", fish: "🎣", harvest: "🌾", festival: "🏮", landmark: "🏛️", trips: "🚆", provinces: "🗺️", home: "🧧", jobs: "🛵" };
const EV_ICON = { tet: "🧧", trungthu: "🏮", storm: "🌀" };
const JMA = { label: "Japan Meteorological Agency (RSMC Tokyo)", url: "https://www.jma.go.jp/bosai/map.html#contents=typhoon" };
const TZ = "Asia/Ho_Chi_Minh";
const LOC = () => (lang === "en" ? "en-GB" : "vi-VN");
const hm = (ms) => new Date(ms).toLocaleTimeString(LOC(), { hour: "2-digit", minute: "2-digit", timeZone: TZ });
const dmy = (ms) => new Date(ms).toLocaleDateString(LOC(), { day: "numeric", month: "long", year: "numeric", timeZone: TZ });
const months = (list) => list.map((m) => new Date(Date.UTC(2026, m - 1, 15)).toLocaleDateString(LOC(), { month: "long", timeZone: "UTC" })).join(", ");

const RULE = {
  world_heritage: "World Heritage site",
  national_park: "National park",
  research_university: "National or regional university",
  landmark: "Landmark",
  special_national_relic: "Special national relic",
};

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
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function api(action, body) {
  try {
    const res = await fetch(net.apiUrl(`game/${action}`), body === undefined ? { credentials: "same-origin" }
      : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = (res.headers.get("Content-Type") || "").includes("application/json") ? await res.json() : null;
    return { ok: res.ok && !!data?.ok, status: res.status, body: data };
  } catch {
    return { ok: false, status: 0, body: null };
  }
}

/** Attach Daily/Weekly Quests & Passport controller to Session `S` (no top-bar buttons, strictly `.gm-dialog`). */
export function attach(S) {
  const p = new Play(S);
  p.ready = p.init();
  return p;
}

class Play {
  constructor(s) {
    this.s = s;
    this.Q = null;
    this.pass = s.pass || null;
    this.here = { city: null, at: 0 };
    this.srvEvents = null;
    this.localEvents = [];
    this.feed = null;
    this.key = null;
    this.seq = 0;
    this.total = null;
    this.chain = Promise.resolve();
    this.syncing = false;
    this.retry = {};
    this.trackedId = null;
    this.sent = new Set(Object.keys(s.save?.stamps || {}).filter((k) => k.startsWith("ps:")));
  }

  get play() { return this.s.save; }

  async init() {
    const s = this.s;
    try {
      const [q, pass] = await Promise.all([loadQ(), this.pass ? Promise.resolve(this.pass) : loadPassport().catch(() => null)]);
      this.Q = q;
      this.pass = pass;
    } catch (err) {
      console.warn("game: quests", err);
      return;
    }
    if (this.dead) return;
    if (s.cityId && !this.here.city) this.here = { city: s.cityId, at: Date.now() };
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.localEvents = activeEvents(this.Q, clockNow(), null);
    if (!net.apiHost()) this.loadFeed();
    this.tick();
  }

  async loadFeed() {
    try {
      const r = await fetch(STORMS_URL, { credentials: "omit", referrerPolicy: "no-referrer" });
      this.feed = r.ok ? await r.json() : null;
    } catch { this.feed = null; }
    if (this.dead || !this.Q) return;
    this.localEvents = activeEvents(this.Q, clockNow(), simulated() ? null : this.feed);
  }

  detach() { this.dead = true; clearInterval(this.timer); }
  dispose() { this.detach(); }

  entered(id, via) {
    const now = Date.now();
    this.here = { city: id, at: now };
    const leg = via && this.Q?.legs.find((l) => l[0] === via);
    if (leg) this.s.gs.dispatch({ t: "trip", mode: leg[1], to: id, state: this.Q.scenes[id]?.state ?? null }, now);
    if (this.key && !this.s.away) this.send("arrive", id, via || "");
  }

  events(m) {
    if (Array.isArray(m?.list)) this.srvEvents = m.list.slice(0, 8);
  }

  currentCtx(now = Date.now()) {
    const s = this.s;
    const counts = QS.weekCounts(this.play, now, s.save?.char?.home);
    const nearMarket = !!s.nearCtx?.market || s.near?.kind === "market";
    const nearLandmark = s.nearCtx?.landmark || s.near?.data?.stamp?.stamp || null;
    const near = nearMarket ? "market" : nearLandmark;
    return {
      now,
      city: s.cityId,
      arrived: this.here.city === s.cityId ? this.here.at : null,
      home: s.save?.char?.home,
      jobs: s.save?.questProgress,
      near,
      nearMarket,
      nearLandmark,
      ...counts,
    };
  }

  /** What can be done here in this build (quests.js TRAVEL). */
  sets(now) { return QS.questsFor(this.Q, now, this.s.cityId); }
  quests(now) { const s = this.sets(now); return [...s.daily, ...s.weekly]; }
  achs() {
    const s = this.s, lm = new Set([...(s.world?.items || []).filter((i) => i?.kind === "landmark").map((i) => i.data), ...(s.C?.landmarks || []), ...(s.C?.lmRows || [])].map((x) => x?.name).filter(Boolean));
    return QS.possible(QS.achievements(this.Q, s.save, this.play, this.pass || s.pass), this.Q, s.cityId, lm.size);
  }

  tick() {
    const s = this.s, Q = this.Q;
    if (this.dead || !Q || !s.world) return;
    if (s.looking) { this.here.at = Date.now(); return; } // (a view of the city so far, or under the map: nobody has arrived, no quest is done)
    if (s.player && s.online && !this.key && !this.syncing) this.sync();
    if (!s.player && this.key) { this.key = null; this.total = null; }
    const now = Date.now();
    const ctx = this.currentCtx(now);
    const before = this.achDone();
    if (s.away) this.here.at = now; // (the scene only lends its world: nobody has arrived in its city: at Côn Đảo two harvests of Cần Thơ were done and paid)
    else for (const q of this.quests(now)) {
      if (!this.play.done[q.id] && QS.questMet(Q, q, ctx)) this.complete(q);
    }
    for (const k of Object.keys(s.save?.stamps || {})) {
      if (!k.startsWith("ps:") || this.sent.has(k)) continue;
      this.sent.add(k);
      if (Q.stamps.some((x) => x[0] === k.slice(3))) this.send("stamp", k.slice(3));
    }
    const after = this.achDone(), A = ACH();
    for (const id of after) if (!before.has(id)) s.toast?.(`🏅 ${t("Achievement: {name}", { name: A[id]?.[0] || id })}`);
  }

  achDone() {
    return new Set(QS.achievements(this.Q, this.s.save, this.play, this.pass || this.s.pass).filter((a) => a.done).map((a) => a.id));
  }

  complete(q) {
    if (!q || this.play.done[q.id]) return false;
    const now = Date.now();
    const changed = this.s.gs.dispatch({ t: "quest", id: q.id }, now);
    if (!changed) return false;
    const vnd = QS.questVndReward(q);
    earnVnd(this.s.gs, vnd, `quest:${q.id}`, now);
    this.s.toast?.(`🎯 ${t("Quest done: {name} (+{pts} pts · +{vnd})", { name: this.text(q).title, pts: int(q.pts), vnd: formatVnd(vnd) })}`);
    this.send("quest", q.id);
    if (this.trackedId === q.id) this.trackedId = null;
    return true;
  }

  track(id) {
    this.trackedId = this.trackedId === id ? null : id;
    return this.trackedId;
  }

  claim(q) {
    if (!this.Q || !q || this.play.done[q.id]) return false;
    const ctx = this.currentCtx(Date.now());
    if (this.s.away || this.s.looking || !QS.questMet(this.Q, q, ctx)) {
      this.s.toast?.(t("Quest requirements are not met yet."));
      return false;
    }
    return this.complete(q);
  }

  async sync() {
    this.syncing = true;
    const r = await api("start", {});
    this.syncing = false;
    if (!r.ok || this.dead) return;
    this.key = r.body.key;
    this.seq = r.body.seq;
    this.total = r.body.pts;
    this.skew = (r.body.now || Date.now()) - Date.now();
    if (this.s.cityId) {
      this.here = { city: this.s.cityId, at: Date.now() };
      if (!this.s.away) this.send("arrive", this.s.cityId, "");
    }
    for (const q of this.quests(Date.now())) if (this.play.done[q.id]) this.send("quest", q.id);
  }

  send(kind, arg, via = "") {
    if (!this.s.player || !this.s.online) return;
    this.chain = this.chain.then(() => this.post(kind, arg, via, true)).catch(() => {});
  }

  async post(kind, arg, via, retry) {
    if (!this.key || this.dead) return;
    const e = { seq: ++this.seq, at: Math.round(Date.now() + (this.skew || 0)), kind, arg, via };
    e.sig = await hmacHex(this.key, `${e.seq}|${e.at}|${e.kind}|${e.arg}|${e.via}`);
    const r = await api("event", e);
    if (retry && (r.status === 401 || r.status === 409)) {
      const st = await api("start", {});
      if (!st.ok) { this.key = null; return; }
      this.key = st.body.key; this.seq = st.body.seq;
      return this.post(kind, arg, via, false);
    }
    if (!r.ok) return;
    this.total = r.body.total;
    if (kind === "quest" && r.body.reason === "not_met" && (this.retry[arg] = (this.retry[arg] || 0) + 1) <= 5) {
      setTimeout(() => this.send("quest", arg), 20e3);
    }
    if (r.body.pts > 0) this.s.toast?.(`🏆 ${t("+{n} points for {province}", { n: int(r.body.pts), province: this.s.provinceName(this.s.save?.char?.home) })}`);
    else if (kind === "arrive" && r.body.reason === "too_fast") this.s.toast?.(t("That trip was too quick to count for the leaderboard."));
  }

  src(id) {
    const i = this.Q?.source_info?.[id];
    return i ? { label: i.publisher.length < 60 ? i.publisher : i.title, url: i.url } : null;
  }

  text(q) {
    const s = this.s, Q = this.Q, city = q.scene ? s.cityName(q.scene) : "", sc = Q.scenes[q.scene] || {};
    const prov = s.provinceName(sc.state || q.state);
    const region = q.region === "north" ? t("the North") : q.region === "central" ? t("Central Vietnam") : t("the South");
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
      const st = (this.pass || s.pass)?.stamps?.find((x) => x.stamp === q.stamp);
      const name = st ? (lang === "en" && st.name_en) || st.short || st.name : q.stamp;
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
      const home = s.save?.char?.home;
      title = t("Home for Tết");
      task = t("Visit your home province, {province}, before Tết.", { province: home ? s.provinceName(home) : "…" });
      facts.push({ text: t("Mùng 1 Tết {year} falls on {date}.", { year: q.year, date: dmy(q.tet) }), src: this.src("hnd_amlich") });
    } else if (q.kind === "jobs") {
      title = t("Busy in the street");
      const o = { n: q.n, k: Math.min(this.s.save?.questProgress?.[q.id] | 0, q.n), key: keyName(keyOf("minijob")) };
      task = q.set === "weekly" ? t("Finish {n} street jobs this week ({k} of {n}). Press {key} to take one.", o) : t("Finish {n} street job today ({k} of {n}). Press {key} to take one.", o);
    } else title = q.kind;
    return { title, task, facts };
  }

  open(tab = "today") { return this.dialog(tab); }

  /** Open the Quests, Passport Stamps & Achievements `.gm-dialog` modal. */
  dialog(tab = "today") {
    const s = this.s;
    if (!this.Q) { // (pressed before the quests are in: it opens as soon as they are; failed before: asked for again)
      const first = !this.waiting; this.waiting = tab;
      if (first) this.ready.then(() => this.Q || (this.ready = this.init())).then(() => {
        const at = this.waiting; this.waiting = null;
        if (this.dead) return;
        if (this.Q) this.dialog(at); else s.toast?.(t("Quests could not load. Check the connection and try again."));
      });
      return;
    }
    const now = Date.now();
    const ctx = this.currentCtx(now);
    const stamps = s.save?.stamps || {};
    const lmStamps = landmarkStamps(stamps);
    const psCount = Object.keys(stamps).filter((k) => k.startsWith("ps:")).length;
    const cityCount = Object.keys(stamps).filter((k) => k.startsWith("city:")).length;
    const totalLm = lmStamps.length + psCount;

    const tabs = [
      ["today", t("Today")],
      ["week", t("This week")],
      ["stamps", t("Passport Stamps")],
      ["ach", t("Achievements")],
      ["events", t("Events")],
    ];
    if (s.online) tabs.push(["board", t("Leaderboard")]);

    const summary = `<p class="gm-muted">${esc(t("Wallet"))}: <b>${esc(formatVnd(walletOf(s.save)))}</b> · ${esc(t("Passport stamps"))}: <b>${int(totalLm)}</b>${cityCount ? ` (${esc(t("{n} cities", { n: int(cityCount) }))})` : ""}</p>`;
    const head = `<h2>🎯 ${esc(t("Quests & Passport"))}</h2>${summary}<div class="gm-tabs" role="tablist">${tabs.map(([v, l]) => `<button type="button" role="tab" class="gm-btn" aria-selected="${v === tab}" data-qtab="${v}">${esc(l)}</button>`).join("")}</div>`;

    let body = "";
    const list = (qs) => !qs.length ? `<p class="gm-muted">${esc(t("Nothing to do here in this list right now. Street jobs are open every day: press {k}.", { k: keyName(keyOf("minijob")) }))}</p>` : `<ul class="gm-qs">${qs.map((q) => {
      const x = this.text(q);
      const done = !!this.play.done[q.id];
      const open = now >= q.from && now < q.to;
      const prog = QS.questProgressOf(this.Q, q, ctx, s.save);
      const vnd = QS.questVndReward(q);
      const met = !done && QS.questMet(this.Q, q, ctx);
      const tracked = this.trackedId === q.id;
      const when = done
        ? `✔ ${esc(t("Done"))}`
        : open
          ? esc(t("Open until {time}", { time: q.set === "weekly" ? dmy(q.to - 1) : hm(q.to) }))
          : now < q.from
            ? esc(t("Opens at {time}", { time: hm(q.from) }))
            : esc(t("Closed"));
      return `<li class="${done ? "gm-qdone" : ""}${tracked ? " gm-qtrack" : ""}">
        <div class="gm-qh">
          <span aria-hidden="true">${ICON[q.kind] || "🎯"}</span>
          <b>${esc(x.title)}</b>
          <span class="gm-qpts">+${int(q.pts)} · +${esc(formatVnd(vnd))}</span>
        </div>
        <div>${esc(x.task)}</div>
        <div class="gm-qbar-row">
          <div class="gm-qbar"><i style="width:${prog.pct}%"></i></div>
          <small>${int(prog.n)}/${int(prog.of)}</small>
        </div>
        <div class="gm-row" style="justify-content:space-between;align-items:center">
          <span class="gm-muted">${when}</span>
          ${done ? "" : `<span class="gm-row">
            ${met ? `<button type="button" class="gm-btn gm-primary" data-qclaim="${esc(q.id)}">${esc(t("Claim"))}</button>` : ""}
            <button type="button" class="gm-btn" data-qtrack="${esc(q.id)}">${esc(tracked ? t("Tracked") : t("Track"))}</button>
          </span>`}
        </div>
        <ul class="gm-facts">${x.facts.map((f) => `<li>${esc(f.text)}${f.src ? ` <span class="gm-src">— ${/^https?:\/\//.test(f.src.url || "") ? `<a href="${esc(f.src.url)}" target="_blank" rel="noopener">${esc(f.src.label)}</a>` : esc(f.src.label)}</span>` : ""}</li>`).join("")}</ul>
      </li>`;
    }).join("")}</ul>`;

    if (tab === "today") {
      body = `<p class="gm-muted">${esc(t("Up to three quests a day where you are, made from the atlas's data and today's date. Times are Vietnam time."))}</p>${list(this.sets(now).daily)}`;
    } else if (tab === "week") {
      body = `<p class="gm-muted">${esc(t("This week's quests ({from} to {to}).", { from: dmy(QS.weekStart(now)), to: dmy(QS.weekStart(now) + QS.WEEK - 1) }))}</p>${list(this.sets(now).weekly)}`;
    } else if (tab === "stamps") {
      const j = loadJ(globalThis.localStorage);
      body = `<p class="gm-muted">${esc(t("Landmark passport stamps, collected in Photo Mode ({k}).", { k: keyName(keyOf("photomode")) }))}</p>
        ${psCount + cityCount === 0 ? "" : `<p>${esc(t("{lm} photo landmark stamps · {ps} heritage stamps · {cities} cities · {photos} album photos", {
          lm: int(lmStamps.length), ps: int(psCount), cities: int(cityCount), photos: int(j.photos.length),
        }))}</p>`}
        ${lmStamps.length
          ? `<ul class="gm-ach">${lmStamps.map((st) => `<li class="gm-got">🔖 <b>${esc(st.name)}</b> <span class="gm-muted">(${esc(s.cityName(st.city) || st.city)} · ${esc(dmy(st.at))})</span></li>`).join("")}</ul>`
          : `<p class="gm-muted">${esc(t("Near a landmark, press {k} for Photo Mode and take a picture to earn its passport stamp.", { k: keyName(keyOf("photomode")) }))}</p>`}`;
    } else if (tab === "ach") {
      const A = ACH(), a = this.achs();
      body = `<p class="gm-muted">${esc(t("{n} of {m} achievements. Kept in this browser.", { n: int(a.filter((x) => x.done).length), m: int(a.length) }))}</p>
        <ul class="gm-ach">${a.map((x) => `<li class="${x.done ? "gm-got" : ""}"><span class="gm-stamp" aria-hidden="true">${x.done ? "🏅" : "·"}</span><b>${esc(A[x.id]?.[0] || x.id)}</b> <span class="gm-muted">${esc(A[x.id]?.[1] || "")} (${int(x.n)}/${int(x.of)})</span></li>`).join("")}</ul>`;
    } else if (tab === "events") {
      const evs = this.srvEvents || this.localEvents || [];
      body = evs.length
        ? `<ul class="gm-qs">${evs.map((e) => {
            const ic = EV_ICON[e.kind] || "📅";
            const msg = e.kind === "tet"
              ? t("Tết {year} falls on {date}.", { year: e.year, date: dmy(e.at) })
              : e.kind === "trungthu"
                ? t("Tết Trung thu is day 15 of lunar month 8: {date} this year.", { date: dmy(e.at) })
                : t("The Japan Meteorological Agency is tracking {name} at {lat}°N {lon}°E ({time} UTC). The atlas shows it for awareness; follow the official warnings.", { name: e.name || e.number, lat: e.lat, lon: e.lon, time: (e.time || "").slice(0, 16).replace("T", " ") });
            return `<li><div class="gm-qh">${ic} <b>${esc({ tet: "Tết", trungthu: t("Mid-Autumn Festival"), storm: t("Storm warning") }[e.kind] || e.kind)}</b></div><div>${esc(msg)}</div>${e.kind === "storm" ? `<div class="gm-muted"><a href="${esc(JMA.url)}" target="_blank" rel="noopener">${esc(JMA.label)}</a></div>` : ""}</li>`;
          }).join("")}</ul>`
        : `<p class="gm-muted">${esc(t("No special seasonal events right now."))}</p>`;
    } else {
      body = `<div class="gm-board">${esc(t("Loading…"))}</div>`;
    }

    const d = s.dialog(`${head}${body}<div class="gm-row"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>`, `[data-qtab="${tab}"]`);
    d.querySelectorAll("[data-qtab]").forEach((b) => b.addEventListener("click", () => this.dialog(b.dataset.qtab)));
    d.querySelectorAll("[data-qtrack]").forEach((b) => b.addEventListener("click", () => {
      this.track(b.dataset.qtrack);
      this.dialog(tab);
    }));
    d.querySelectorAll("[data-qclaim]").forEach((b) => b.addEventListener("click", () => {
      const q = this.quests(Date.now()).find((x) => x.id === b.dataset.qclaim);
      if (q) this.claim(q);
      this.dialog(tab);
    }));
    if (tab === "board") this.board(d.querySelector(".gm-board"));
  }

  async board(el) {
    const s = this.s, home = s.save?.char?.home;
    if (!s.online) {
      el.innerHTML = `<p>${esc(t("The province leaderboard is only on atlasvn.online. Your quests and achievements still count here, in this browser."))}</p>`;
      return;
    }
    const r = await api("board");
    if (!el.isConnected) return;
    if (!r.ok) {
      el.innerHTML = `<p>${esc(t("No connection to the server. Try again."))}</p>`;
      return;
    }
    const teams = r.body.teams || [], top = r.body.top || [];
    const me = s.player
      ? `<p>${esc(t("Your points this week: {n}, for {province}.", { n: int(this.total ?? 0), province: s.provinceName(s.player.home) }))}</p>`
      : `<p>${esc(t("Guests play in this browser only. Sign in to earn points for your home province ({province}).", { province: home ? s.provinceName(home) : "…" }))}</p>`;
    el.innerHTML = `<p class="gm-muted">${esc(t("Week {week}: teams are home provinces. Points come from trips along the travel network, landmark stamps and quests, each checked on the server (travel time, walking time, hours). Only display names and home provinces are shown.", { week: r.body.week }))}</p>${me}
      <h3 class="gm-kind">${esc(t("Province teams"))}</h3>${teams.length ? `<ol class="gm-rank">${teams.map((x) => `<li class="${x.home === home ? "gm-me" : ""}"><b>${esc(s.provinceName(x.home))}</b> · ${esc(t("{n} points", { n: int(x.pts) }))} · ${esc(t("{n} players", { n: int(x.players) }))}</li>`).join("")}</ol>` : `<p class="gm-muted">${esc(t("No points yet this week."))}</p>`}
      <h3 class="gm-kind">${esc(t("Explorers"))}</h3>${top.length ? `<ol class="gm-rank">${top.map((x) => `<li><b>${esc(x.name)}</b> (${esc(s.provinceName(x.home))}) · ${esc(t("{n} points", { n: int(x.pts) }))}</li>`).join("")}</ol>` : ""}`;
  }
}

export const CSS = `
.gm-qs { list-style: none; padding: 0; margin: 4px 0; display: flex; flex-direction: column; gap: 8px; }
.gm-qs > li { border: 1px solid #c9a45c55; border-radius: 8px; padding: 8px 10px; }
.gm-qs > li.gm-qdone { border-color: #6fbf73; background: #12301a66; }
.gm-qs > li.gm-qtrack { border-color: #ecd08e; box-shadow: 0 0 0 1px #ecd08e55; }
.gm-qh { font-size: 14px; margin-bottom: 2px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.gm-qpts { color: #f0c040; font-weight: 600; margin-left: auto; font-size: 12px; }
.gm-qbar-row { display: flex; align-items: center; gap: 8px; margin: 6px 0; }
.gm-qbar { flex: 1; height: 6px; border-radius: 99px; background: rgba(255,255,255,.14); overflow: hidden; }
.gm-qbar > i { display: block; height: 100%; border-radius: 99px; background: linear-gradient(90deg, #c9a45c, #ecd08e); }
.gm-facts { margin: 4px 0 0; padding-left: 16px; font-size: 12px; color: var(--ink-dim, #b9ab88); }
.gm-tabs:has([data-qtab]) { flex-wrap: wrap; }
.gm-ach { list-style: none; padding: 0; }
.gm-ach li { margin: 6px 0; }
.gm-rank { padding-left: 22px; }
.gm-rank li { margin: 3px 0; }
.gm-rank .gm-me { color: #f0c040; }
`;
