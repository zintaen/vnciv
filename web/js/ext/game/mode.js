// "Nhập vai / Role-play" mode (phase G0), loaded on first open by ./index.js. A full-screen game layer over the atlas:
// character creation (kept in this browser), a three.js diorama of TP. Hồ Chí Minh, Hà Nội or Đà Nẵng
// (web/data/game/<id>.json), third-person walking, cards with facts from the atlas's data, passport stamps, travel
// between the three cities on the real rail line / air routes (a short flight of the atlas camera), and online presence
// (other players as translucent avatars; emotes and preset greetings only, no free text) where the Worker API exists.
// The loop draws at most 30 frames a second and none while the window is not focused; Esc leaves at the same place.
// G1: the first visit creates the character first (with a live preview) and opens the home city (or asks which city);
// no teleport (G1.5, Anh): only walking and travel legs move the player, who resumes where they stood; buildings block the way; the camera keeps the player in sight (it moves in when it
// would sit inside a building, and buildings between it and the player turn see-through); the link carries game=<city>.
import { t, lang } from "../../i18n.js";
import { esc, int } from "../../format.js";
import * as L from "./logic.js";
import * as net from "./net.js";
import * as K from "./cities.js";
import { EMBED } from "../../app/embed.js";
import { WALK, RUN, createLive } from "./live.js";
import { touchInput, toYaw, KINDS as VKINDS } from "./drive/vehicle.js";
import { isExpressway, orient, createCruise } from "./drive/cruise.js";

const EMOTES = ["👋", "😀", "❤️", "👍", "🎉", "😮", "🙏", "📸"];
const GREETS = ["Hello!", "Nice to meet you!", "Where are you from?", "Beautiful, isn't it?", "Shall we walk together?", "Thank you!", "See you later!", "Have fun!"];
const KIND = { attraction: "Tourist attraction", museum: "Museum", monument: "Monument", memorial: "Memorial", place_of_worship: "Place of worship", landmark: "Landmark", university: "University" };
const ICON = { rail: "🚆", air: "✈️", road: "🚌", ferry: "⛴️" };
const RULE = { world_heritage: "World Heritage site", national_park: "National park", research_university: "National or regional university", landmark: "Landmark", special_national_relic: "Special national relic" };
const GENS = [1950, 1960, 1970, 1980, 1990, 2000, 2010];
const FRAME_MS = 1000 / 30; // (G5d: WALK 1.4 / RUN 3.8 m/s, live.js: the chibi gait's range, feet planted)
const M_UNIT = 200; // metres per atlas map unit
// the motorbike ban on expressways: Law 36/2024/QH15 on road traffic order and safety, Article 25(3) (in force 2025-01-01)
const LAW36 = "https://thuvienphapluat.vn/van-ban/Giao-thong-Van-tai/Luat-Trat-tu-an-toan-giao-thong-duong-bo-2024-so-36-2024-QH15-444251.aspx";
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const GFX = "vnciv-game-gfx"; // this browser's graphics choice: "auto" (the default), "real" or "clean" (look/tier.js readPref; old "fx"/"plain" map onto it)
const soundSaved = () => { try { return localStorage.getItem("vnciv-game-sound") === "on"; } catch { return false; } };
const gfxGet = () => { try { return localStorage.getItem(GFX) || "auto"; } catch { return "auto"; } };
const store = () => { try { return localStorage; } catch { return null; } };
/** The tier this scene starts in (the ⚙️ choice, else this device's stored verdict, look/tier.js): the clean one
 * builds the kit from its LOD1 models (assets.js setLite). */
const liteStart = () => { const p = gfxGet(); if (p === "clean" || p === "plain") return true; if (p === "real") return false; try { return JSON.parse(localStorage.getItem("vnciv-game-tier") || "null")?.tier === "clean"; } catch { return false; } };
const PRIVACY = () => [
  t("If you create an account we keep: your email (only to send a PIN reset code), a salted hash of your PIN (never the PIN itself), your display name, home province and avatar look."),
  t("Your generation, former home province and anything else you pick stay in this browser and are never sent. We never ask for or store age or gender."),
  t("While you play online, other players see your display name, home province and avatar. There is no chat; only emotes and preset greetings."),
  t("Why: to let you keep your character and stamps across devices. Legal basis: your consent (Decree 13/2023/NĐ-CP on personal data protection), which you can withdraw at any time."),
  t("To delete everything: Account → Delete my account. Your row is removed at once. Without an account nothing about you is stored on the server."),
];

let S = null; // the open session

export const isOpen = () => !!S;
export async function open(app, opts = {}) {
  if (S) return S.focus();
  const probe = document.createElement("canvas");
  if (!(probe.getContext("webgl2") || probe.getContext("webgl"))) { alertBox(t("Role-play needs WebGL, which this browser does not offer.")); return; }
  S = new Session(app, opts);
  try { await S.start(); } catch (err) { console.error("game:", err); S?.exit(); alertBox(t("The role-play mode could not load. Check the connection and try again.")); }
}
function alertBox(msg) { const d = document.createElement("div"); d.className = "gm-alert"; d.setAttribute("role", "alert"); d.textContent = msg; document.body.appendChild(d); setTimeout(() => d.remove(), 5000); }

class Session {
  constructor(app, opts) {
    this.app = app; this.opts = opts; this.t0 = performance.now(); this.firstMs = null;
    this.save = L.loadSave(globalThis.localStorage);
    this.keys = new Set(); this.input = [0, 0]; this.stickIn = [0, 0];
    this.yaw = 0; this.pitch = 0.34; this.dist = 16; // a diorama view over the player's shoulder, above the shop signs; wheel or pinch to come closer
    this.px = 0; this.py = 0; this.ph = 0;
    this.peers = new Map(); this.bubbles = [];
    this.raf = 0; this.last = 0; this.frames = 0; this.cost = 0; this.costU = 0; this.costN = 0; this.looked = true;
    this.online = null; this.player = null; this.room = null; this.inRoom = 0;
    this.lastSent = 0; this.lastPos = ""; this.near = null; this.nearT = 0;
    this.stats = {}; this.cellOff = [0, 0];
    window.__game = this;
  }

  // --- shell ---------------------------------------------------------------------------------------------------------
  async start() {
    injectCss();
    const el = (this.el = document.createElement("div"));
    el.className = "gm";
    el.setAttribute("role", "application");
    el.setAttribute("aria-label", t("Role-play (game)"));
    el.innerHTML = `<canvas class="gm-c" tabindex="0" aria-label="${esc(t("The city in 3D: arrow keys or WASD to walk, drag to look around"))}"></canvas>
      <div class="gm-top">
        <button type="button" class="gm-btn gm-exit" data-act="exit" title="${esc(t("Back to the atlas (Esc)"))}">← ${esc(t("Atlas"))}</button>
        <div class="gm-title"><span class="gm-tag">${esc(t("Game"))}</span> <b>${esc(t("Role-play"))}</b> · <span class="gm-city"></span></div>
        <span class="gm-online" aria-live="polite"></span>
        <div class="gm-actions">
          <button type="button" class="gm-btn" data-act="passport" title="${esc(t("Passport (P)"))}">🛂 <span>${esc(t("Passport"))}</span></button>
          <button type="button" class="gm-btn" data-act="travel" title="${esc(t("Travel to another city (T)"))}">🚆 <span>${esc(t("Travel"))}</span></button>
          <button type="button" class="gm-btn" data-act="journal" title="${esc(t("Travel journal (J)"))}">📔 <span>${esc(t("Journal"))}</span></button>
          <button type="button" class="gm-btn" data-act="photo" title="${esc(t("Take a photo (C)"))}" aria-label="${esc(t("Take a photo"))}">📸</button>
          <button type="button" class="gm-btn" data-act="char" title="${esc(t("Your character"))}">🧑 <span>${esc(t("Character"))}</span></button>
          <button type="button" class="gm-btn" data-act="account" title="${esc(t("Account (optional)"))}">🔑 <span>${esc(t("Account"))}</span></button>
          <button type="button" class="gm-btn" data-act="sound" title="${esc(t("Ambient sound (off by default)"))}" aria-label="${esc(t("Ambient sound"))}" aria-pressed="false">🔇</button>
          <button type="button" class="gm-btn" data-act="settings" title="${esc(t("Settings: graphics"))}" aria-label="${esc(t("Settings"))}">⚙️</button>
        </div>
      </div>
      <button type="button" class="gm-btn gm-prompt" data-act="use" hidden></button>
      <button type="button" class="gm-btn gm-speed" data-act="ff" title="${esc(t("F: fast-forward on / off"))}" hidden></button>
      <div class="gm-card" role="dialog" aria-modal="false" hidden></div>
      <div class="gm-social" role="group" aria-label="${esc(t("Emotes and greetings"))}">
        <div class="gm-emotes">${EMOTES.map((e, i) => `<button type="button" class="gm-btn gm-emo" data-emote="${i}" title="${esc(t("Emote"))} ${i + 1}">${e}</button>`).join("")}</div>
        <button type="button" class="gm-btn" data-act="greets" aria-expanded="false">💬 ${esc(t("Greet"))}</button>
        <div class="gm-greets" hidden>${GREETS.map((g, i) => `<button type="button" class="gm-btn" data-greet="${i}">${esc(t(g))}</button>`).join("")}</div>
      </div>
      <div class="gm-stick" aria-hidden="true"><div class="gm-knob"></div></div>
      <div class="gm-toast" role="status" aria-live="polite"></div>
      <p class="gm-note"></p>
      <div class="gm-dialog" role="dialog" aria-modal="true" hidden></div>
      <div class="gm-loading" role="status">${esc(t("Building the city…"))}</div>`;
    document.body.appendChild(el);
    // the atlas under the layer: out of reach (Tab, a screen reader, a click during a trip's flight) until exit()
    this.inert = [...document.body.children].filter((n) => n !== el && !n.inert);
    for (const n of this.inert) n.inert = true;
    this.$ = (s) => el.querySelector(s);
    this.canvas = this.$(".gm-c");
    this.phone = !!(this.app.isMobile?.() || matchMedia("(pointer: coarse)").matches);
    el.classList.toggle("gm-touch", matchMedia("(pointer: coarse)").matches);
    if (this.phone) this.dist = 15;
    this.bind();
    // --- G3 hook: quests, achievements, province teams, shared events, share cards (./play.js) ---
    import("./play.js").then((m) => { if (S === this) this.play = m.attach(this); }).catch((err) => console.warn("game: play.js", err));
    // --- G4b hook: co-op parties + mini map (./party.js), "Hành trình thế hệ" (./journey.js); "Hỏi thêm" in use() ---
    import("./party.js").then((m) => { if (S === this) this.party = m.attach(this); }).catch((err) => console.warn("game: party.js", err));
    import("./journey.js").then((m) => { if (S === this) this.journey = m.attach(this); }).catch((err) => console.warn("game: journey.js", err));
    // --- G5d: locals, traffic and vehicles (./live.js), culture topics (G5e), the travel journal (./journal.js) ---
    this.live = createLive(this);
    if (soundSaved()) this.loadSound(); // (it was on last time: it still waits for a first gesture before any sound)
    this.live.init().then((ok) => { if (ok && S === this && this.world && !this.me?.userData.char) this.setLook(this.lookCode()); });
    import("./npc/culture-topics.js").then((m) => { if (S === this) this.uninstallCulture = m.installCultureTopics(m.loadCulture()); }).catch((err) => console.warn("game: culture", err));
    import("./journal.js").then((m) => { if (S !== this) return; this.journal = m.attach(this); const st = document.createElement("style"); st.textContent = m.CSS; this.el.appendChild(st); }).catch((err) => console.warn("game: journal.js", err));
    this.app.motion?.pause?.(true, "game");
    this.esc = this.app.ui?.esc?.register?.({ id: "game", isOpen: () => !!S, close: () => this.back(), el });
    this.esc?.opened?.();
    // a phone's Back (or the browser's) acts as Esc instead of leaving the atlas: an entry of our own (same URL)
    // The entry carries game=<city> (a link to it opens the mode there); a link that came with game= is first put back
    // without it, so Back from the game lands on the atlas the link showed.
    const link = this.opts.city || L.hashCity(location.hash);
    if (!EMBED) try {
      if (L.hashCity(location.hash)) history.replaceState(history.state, "", this.url(null));
      history.pushState({ gm: 1 }, "", this.url(link));
      this.guard = true;
      this.onPop = () => { this.popped = true; this.back(); if (S === this) { this.popped = false; history.pushState({ gm: 1 }, "", this.url(this.cityId)); } };
      addEventListener("popstate", this.onPop);
    } catch { /* a sandbox without history writes: Back keeps its usual meaning */ }
    [this.W, this.man, this.pass, this.SM, this.LK] = await Promise.all([import("./world.js"), K.listCities(), K.loadPassport().catch(() => null), import("./stream.js"), import("./look/shade.js")]);
    this.importMs = Math.round(performance.now() - this.t0);
    if (S !== this) return;
    // no teleport (Anh, 2026-11-29): a returning player resumes their own scene and spot, a new one starts in the home
    // province's centre after creating the character; a game= link never moves anyone (it only says how to get there)
    this.link = L.cityId(link);
    const city = L.startCity({ save: this.save, cities: this.man.cities });
    if (city && await this.enter(city)) {
      if (S !== this) return; // left while the city loaded
      this.linkNote();
    } else if (S === this && !this.world) {
      this.$(".gm-loading").hidden = true;
      this.el.classList.add("gm-intro");
      if (!this.save.char) this.charDialog(true); else this.failed();
    }
    (net.apiHost() ? net.available() : Promise.resolve(null)).then((r) => {
      this.online = !!r;
      if (r?.body?.player) this.signedIn(r.body.player, false);
      this.connect();
      this.hud();
    });
  }
  /** The first scene could not open: say so; the top bar's ← Atlas stays. */
  failed() { const l = this.$(".gm-loading"); l.textContent = t("This city could not load. Check the connection and try again."); l.hidden = false; }
  /** A link named another scene than the player's: where they are, and the trip that leads there (travel.json). */
  async linkNote() {
    const to = this.link;
    if (!to || to === this.cityId || !this.entry(to)) return;
    let tr = null;
    try { tr = await K.loadTravel(); } catch { /* offline */ }
    if (S !== this) return;
    const leg = L.legsFrom(tr?.legs, this.cityId, this.man.cities).find((o) => o.to === to);
    const how = leg ? { rail: t("by train"), air: t("by plane"), road: t("by road"), ferry: t("by ferry") }[leg.leg.mode] : null;
    this.toast(t("You are in {here} — go to {there} with Travel", { here: this.cityName(), there: this.cityName(to) }) + (how ? ` (${how})` : ` (${t("several legs")})`));
  }
  /** Keep the player's spot (resumed next time; no teleport). */
  keepPos() {
    if (!this.world || !this.cityId || this.ride || this.cruise) return; // (a trip under way: the last spot stands)
    const [mx, my] = L.toMap(this.C, this.px, this.py); // G5d: the world point too (atlas map units), the scene for the resume
    this.save.pos = { city: this.cityId, x: Math.round(this.px * 10) / 10, y: Math.round(this.py * 10) / 10, yaw: Math.round(this.yaw * 100) / 100, map: [Math.round(mx * 1e4) / 1e4, Math.round(my * 1e4) / 1e4] };
    L.saveSave(globalThis.localStorage, this.save);
  }
  /** This page's URL with game=<id> in the hash (or without it). */
  url(id) { return location.pathname + location.search + L.withGame(location.hash, id); }
  /** The manifest's entry for a scene id. */
  entry(id) { return this.man?.cities.find((c) => c.id === id) || null; }
  /** Open scene id (G2's archive or the JSON served with the site, cities.js). → true when it is shown. */
  async enter(id, how = {}) { // how (G5d): {arrive: {x, y (map units), yaw}} the end of a trip; {car: kind} still riding
    this.$(".gm-loading").hidden = !!this.world; // (G5d: only the first entry has a loading screen; later ones cross-fade)
    if (this.world) this.el.classList.add("gm-xfade");
    const t0 = performance.now();
    let C;
    // the asset kit (assets.js: GLB models; core packs + the scene's landmarks) loads alongside; it never fails the scene.
    // G1.6: only the packs the first view is built from (houses, props, landmarks) before it; the rest (assets.js LATE)
    // and the detail textures and country layer after the first frame
    const kitA = import("./assets.js").then((A) => { A.setLite?.(liteStart()); return A; });
    let late = [];
    const kit = kitA.then((A) => A.packsFor(id).then((all) => { late = all.filter((p) => A.LATE.includes(p)); return A.loadKit(all.filter((p) => !A.LATE.includes(p))); })).catch((e) => console.warn("game: no asset kit", e));
    let look = null;
    try { [C, , look] = await Promise.all([K.loadCity(id, { prefer: this.entry(id)?.fallback ? "json" : "archive" }), kit, K.loadLook(id)]); C = { ...C, look }; } catch (err) { // the site's own copy first: one request, no archive round trips
      console.warn("game: scene", id, err);
      if (S !== this) return false;
      this.toast(t("This city could not load. Check the connection and try again."));
      this.$(".gm-loading").hidden = !!this.world;
      this.el.classList.remove("gm-xfade");
      return false;
    }
    // ?gpu=webgpu: the experimental WebGPU renderer (gpu.js; falls back to its WebGL 2 backend), measured, not the default
    const gpu = /[?&]gpu=webgpu\b/.test(location.search) ? await import("./gpu.js").catch((e) => { console.warn("game: no WebGPU path", e); return null; }) : null;
    if (S !== this) return false;
    if (S !== this) return false; // left while it loaded (Esc during a trip or the first load): no world, no socket
    this.addStamps(C);
    // G5d: the country stream, the locals and the renderer outlive the scene (nothing re-created, nothing pops)
    this.live.drop(); this.stream?.root.removeFromParent(); this.me?.removeFromParent();
    this.look?.dispose();
    this.world?.dispose(!!this.renderer && this.world.renderer === this.renderer);
    for (const id of [...this.peers.keys()]) this.dropPeer(id);
    this.bubbles = [];
    this.el.classList.remove("gm-intro");
    this.C = C; this.cityId = id;
    this.world = this.W.buildWorld(C, { phone: this.phone, canvas: this.canvas, post: gfxGet() !== "plain" && gfxGet() !== "clean", gpu, stream: true, renderer: this.renderer });
    // the look (look/shade.js): "real" or "clean" by the ⚙️ choice, the device's tier and the adaptive ladder
    this.look = this.LK.attachLook(this.world, { phone: this.phone, pref: gfxGet(), store: store(), prev: this.look });
    if (!gpu) this.renderer = this.world.renderer;
    if (!this.stream) this.stream = this.SM.createStream(this.world, { frame: C.map, base: this.world.base, half: C.half_m, phone: this.phone });
    else { this.stream.setFrame(C.map, this.world.base, C.half_m); this.stream.attach(this.world); }
    if (gpu) { await this.world.inited; await this.world.ready; if (S !== this) return false; }
    this.world.renderer.setClearColor(this.world.scene.background);
    this.me = this.figure(this.lookCode());
    this.world.scene.add(this.me);
    // where a trip ended (G5d), else where they stood last time in this scene, else (G1.5) a dry sidewalk facing an open view
    let ar = how.arrive && L.toLocal(C, how.arrive.x, how.arrive.y);
    if (ar && Math.max(Math.abs(ar[0]), Math.abs(ar[1])) > C.half_m - 60) { // the leg ends outside the square: its nearest station, else the start
      const s = (C.stations || []).filter((x) => x.kind !== "metro" && Math.max(Math.abs(x.x), Math.abs(x.y)) < C.half_m - 60).sort((a, b) => Math.hypot(a.x - ar[0], a.y - ar[1]) - Math.hypot(b.x - ar[0], b.y - ar[1]))[0];
      ar = s ? [s.x, s.y] : [this.world.start.x, this.world.start.y];
    }
    const st = ar ? { x: ar[0], y: ar[1], yaw: how.arrive.yaw ?? 0 } : this.save.pos?.city === id ? this.save.pos : this.world.start;
    [this.px, this.py] = L.freeSpot(st.x, st.y, this.world.block.hit); this.camD = this.dist;
    this.yaw = st.yaw; this.ph = this.yaw;
    this.live.onWorld(this.world, C);
    if (how.car) this.live.mountNew(how.car, this.me, this.px, this.py, Math.PI / 2 - this.yaw);
    if (this.guard && history.state?.gm) try { history.replaceState(history.state, "", this.url(id)); } catch { /* sandboxed */ }
    this.stateIdx = this.app.data.states.findIndex((s) => s.abbr === C.state_abbr);
    this.save.city = id; this.save.pos = null; this.keepPos();
    if (L.stamp(this.save, `city:${id}`)) this.toast(`🛂 ${t("Stamped: {place}", { place: this.cityName() })}`);
    this.play?.entered(id, this.via); // G3 hook (via: the travel leg of a trip, else a switch)
    L.saveSave(globalThis.localStorage, this.save);
    this.$(".gm-city").textContent = this.cityName();
    this.$(".gm-note").innerHTML = esc(t("Buildings: OpenStreetMap footprints, heights from OSM or the GHSL 100 m average (pale = no height known). People, vehicles, boats and trains move for illustration, not real traffic.")) + ` © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> (ODbL) · GHSL (CC BY 4.0)${C.buildings_ms?.length ? " · Microsoft Building Footprints (ODbL)" : ""}`;
    this.stream.attribution.then((attr) => { if (attr && this.C === C) this.$(".gm-note").insertAdjacentText("beforeend", ` · ${t("Terrain around the city")}: ${attr.slice(Math.max(0, attr.indexOf("produced using")))}`); });
    this.setDay();
    this.resize();
    this.update(0, performance.now() / 1000); // place the camera, then compile the shaders off the main thread where the browser can
    if (this.world.renderer.extensions?.has("KHR_parallel_shader_compile")) try { await this.world.renderer.compileAsync(this.world.scene, this.world.camera); } catch { /* compiled on first draw instead */ }
    if (S !== this || this.C !== C) return false;
    this.loadMs = Math.round(performance.now() - t0);
    this.$(".gm-loading").hidden = true;
    requestAnimationFrame(() => this.el.classList.remove("gm-xfade"));
    this.cityCard();
    this.journey?.entered(id); // G4b hook (a journey stop's card replaces the welcome card)
    this.room?.close(); this.room = null;
    this.connect();
    this.kick();
    const w = this.world; // after the first frame: the late packs, textures, the country layer
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (this.world !== w) return;
      w.late();
      kitA.then((A) => A.loadKit(late)).then(() => { if (this.world === w) { w.kitLife(); this.kick(); } }).catch((e) => console.warn("game: late kit", e));
    }));
    return true;
  }
  /** Passport stamps (passport.json) inside this scene become landmarks to walk up to, unless the scene names one there. */
  addStamps(C) {
    C.landmarks ||= [];
    for (const s of this.pass?.stamps || []) {
      if (s.scene !== C.id) continue;
      const [x, y] = L.toLocal(C, s.x, s.y);
      const at = C.landmarks.find((l) => Math.hypot(l.x - x, l.y - y) < 80);
      if (at) at.stamp ||= s;
      else C.landmarks.push({ name: s.short || s.name, name_en: s.name_en, kind: "landmark", x: Math.round(x), y: Math.round(y), from: "passport", stamp: s });
    }
  }
  cityName(id = this.cityId) {
    const c = id === this.cityId && this.C ? this.C : this.entry(id);
    return (lang === "en" && c?.name_en) || c?.name || id;
  }
  lookCode() { return this.save.char?.look || "021050"; }
  /** The player's figure: the rigged character (chars.js, G5a) once loaded, else the procedural avatar. */
  figure(code) { return this.live?.figure(code) || this.W.avatar(code); }
  provinceName(abbr) { return this.app.data.states.find((s) => s.abbr === abbr)?.name || abbr; }

  bind() {
    const el = this.el;
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.emote) return this.emote(+b.dataset.emote);
      if (b.dataset.greet) { this.greet(+b.dataset.greet); this.toggleGreets(false); return; }
      const a = b.dataset.act;
      if (a === "exit") this.exit();
      else if (a === "passport") this.passport();
      else if (a === "travel") this.travelDialog();
      else if (a === "journal") this.journal?.dialog();
      else if (a === "photo") this.journal?.photoMode();
      else if (a === "ff" && this.cruise) { this.cruise.c.ff = !this.cruise.c.ff; this.toast(this.cruise.c.ff ? t("Fast-forward on") : t("Fast-forward off: real speed")); }
      else if (a === "char") this.charDialog(false);
      else if (a === "account") this.accountDialog();
      else if (a === "sound") this.toggleSound();
      else if (a === "settings") this.settingsDialog();
      else if (a === "use") this.use();
      else if (a === "greets") this.toggleGreets();
      else if (a === "close-card") this.closeCard();
      else if (a === "close-dialog") this.closeDialog();
    });
    this.onKey = (e) => {
      if (S !== this) return;
      // (a capture listener: the atlas's own shortcuts, "/", "?", WASD panning, L, never see a key; Esc goes on to its stack)
      if (e.key !== "Escape") e.stopPropagation();
      if (this.el.classList.contains("gm-away") || this.riding) return; // (a trip under way: no second trip, no dialogs)
      const typing = e.target.closest?.("input, select, textarea");
      if (e.type === "keydown" && !typing && !this.dialogOpen()) {
        const k = e.key.toLowerCase();
        if (k === "e" || (k === "enter" && e.target === this.canvas)) { this.use(); e.preventDefault(); return; }
        if (k === "p") { this.passport(); return; }
        if (k === "t") { this.travelDialog(); return; }
        if (k === "j") { this.journal?.dialog(); return; }
        if (k === "c") { this.journal?.photoMode(); return; }
        if (k === "f" && this.cruise) { this.cruise.c.ff = !this.cruise.c.ff; this.toast(this.cruise.c.ff ? t("Fast-forward on") : t("Fast-forward off: real speed")); return; }
        if (/^[1-8]$/.test(k)) { this.emote(+k - 1); return; }
      }
      if (typing) return;
      const code = { arrowup: "f", w: "f", arrowdown: "b", s: "b", arrowleft: "l", a: "l", arrowright: "r", d: "r", shift: "run", h: "honk" }[e.key.toLowerCase()];
      if (!code) return;
      if (code !== "run" && e.target.closest?.("button") && e.target !== this.canvas) return;
      if (e.type === "keydown") this.keys.add(code); else this.keys.delete(code);
      if (code !== "run") e.preventDefault();
      this.kick();
    };
    addEventListener("keydown", this.onKey, true);
    addEventListener("keyup", this.onKey, true);
    this.onBlur = () => { this.looked = false; this.keys.clear(); this.stop(); };
    this.onFocus = () => { this.looked = true; this.kick(); };
    this.onVis = () => { if (document.hidden) { this.stop(); this.keepPos(); } else this.kick(); }; // (a closed tab resumes where it stood)
    this.onResize = () => { this.resize(); this.render(); };
    addEventListener("blur", this.onBlur);
    addEventListener("focus", this.onFocus);
    document.addEventListener("visibilitychange", this.onVis);
    addEventListener("resize", this.onResize);
    // look around: drag on the canvas (mouse or a finger off the joystick); wheel / pinch to zoom
    const ptrs = new Map();
    let pinch = 0;
    this.canvas.addEventListener("pointerdown", (e) => { this.canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); this.canvas.focus({ preventScroll: true }); });
    this.canvas.addEventListener("pointermove", (e) => {
      const p = ptrs.get(e.pointerId);
      if (!p) return;
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()], d0 = Math.hypot(a[0] - b[0], a[1] - b[1]);
        ptrs.set(e.pointerId, [e.clientX, e.clientY]);
        const [c, d] = [...ptrs.values()], d1 = Math.hypot(c[0] - d[0], c[1] - d[1]);
        if (pinch) this.dist = Math.max(4, Math.min(80, this.dist * (d0 / Math.max(1, d1))));
        pinch = 1;
      } else {
        this.yaw += (e.clientX - p[0]) * 0.006;
        this.pitch = Math.max(0.08, Math.min(1.35, this.pitch + (e.clientY - p[1]) * 0.004));
        ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      }
      this.kick();
    });
    const up = (e) => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = 0; };
    this.canvas.addEventListener("pointerup", up);
    this.canvas.addEventListener("pointercancel", up);
    this.canvas.addEventListener("wheel", (e) => { e.preventDefault(); this.dist = Math.max(4, Math.min(80, this.dist * Math.exp(e.deltaY * 0.001))); this.kick(); }, { passive: false });
    // joystick (touch screens)
    const st = this.$(".gm-stick"), knob = this.$(".gm-knob");
    let sid = null;
    const move = (e) => {
      const r = st.getBoundingClientRect(), R = r.width / 2;
      const dx = e.clientX - (r.left + R), dy = e.clientY - (r.top + R);
      this.stickIn = L.stick(dx, dy, R);
      const m = Math.min(1, Math.hypot(dx, dy) / R) * R, a = Math.atan2(dy, dx);
      knob.style.transform = `translate(${Math.cos(a) * m * 0.6}px, ${Math.sin(a) * m * 0.6}px)`;
      this.kick();
    };
    st.addEventListener("pointerdown", (e) => { sid = e.pointerId; st.setPointerCapture(sid); move(e); });
    st.addEventListener("pointermove", (e) => { if (e.pointerId === sid) move(e); });
    const end = (e) => { if (e.pointerId !== sid) return; sid = null; this.stickIn = [0, 0]; knob.style.transform = ""; };
    st.addEventListener("pointerup", end);
    st.addEventListener("pointercancel", end);
  }

  // --- the loop: ≤ 30 fps, nothing while unfocused or hidden -------------------------------------------------------------
  kick() {
    if (S !== this || this.raf || !(this.world || this.pv) || document.hidden || !this.looked) return;
    this.raf = requestAnimationFrame((ts) => this.frame(ts));
  }
  stop() { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; }
  frame(ts) {
    this.raf = 0;
    if (S !== this || !(this.world || this.pv)) return;
    if (ts - this.last >= FRAME_MS - 2) {
      const dt = Math.min(0.1, (ts - (this.last || ts)) / 1000);
      this.last = ts;
      const c0 = performance.now();
      if (this.ride) this.rideStep(dt);
      else if (this.world && !this.el.classList.contains("gm-away")) { this.update(dt, ts / 1000); this.costU += performance.now() - c0; this.render(); }
      this.pv?.render(ts / 1000, dt);
      this.cost += performance.now() - c0; this.costN++;
      if (this.world && this.firstMs == null) this.firstMs = Math.round(performance.now() - this.t0);
      this.frames++;
    }
    this.kick(); // the city is alive (traffic, walkers): frames continue while the window is focused
  }
  update(dt, ts) {
    const k = this.keys;
    const ix = (k.has("r") ? 1 : 0) - (k.has("l") ? 1 : 0) + this.stickIn[0], iy = (k.has("f") ? 1 : 0) - (k.has("b") ? 1 : 0) + this.stickIn[1];
    const run = k.has("run") || Math.hypot(...this.stickIn) > 0.95;
    const car = this.live.car;
    let s = null, g;
    if (this.cruise) g = this.cruiseStep(dt);
    else if (car) { // G5d: driving (drive/vehicle.js): forward / back = gas / brake then reverse, left / right = steer
      if (!this.arriving) for (const e of this.live.drive(dt, touchInput({ stickX: ix, gas: Math.max(0, iy), brake: Math.max(0, -iy), honk: k.has("honk") }))) if (e.type === "honk") this.bubble("me", "📯");
      this.px = car.st.x; this.py = car.st.y; this.ph = toYaw(car.st.h);
      if (Math.abs(car.st.v) > 2) this.yaw += wrapA(this.ph - this.yaw) * Math.min(1, dt * 1.5); // the camera swings in behind
      g = this.world.ground(this.px, this.py);
      this.speedHud(car.st);
    } else {
      if (!this.arriving) s = L.step(this.px, this.py, [ix, iy], this.yaw, run ? RUN : WALK, dt, this.C.half_m);
      if (s) { // buildings block the way: slide along a wall, or stop (and still turn)
        [this.px, this.py] = L.slide(this.px, this.py, s[0], s[1], this.world.block.hit);
        this.ph = s[2];
      }
      g = this.world.ground(this.px, this.py);
      this.me.position.set(this.px, g, -this.py);
      this.me.rotation.y = Math.PI - this.ph;
      this.speedHud(null);
    }
    this.me.userData.anim?.(dt, s ? Math.min(1, Math.hypot(ix, iy)) : 0, run);
    const clock = (Date.now() / 1000) % 86400; // shared clock: every screen shows the same traffic
    this.world.tick(clock);
    this.live.frame(dt, clock, this.world.camera.position);
    const [mx, my] = L.toMap(this.C, this.px, this.py); // G5d: the country layer streams around the player, everywhere
    this.stream.update(mx, my, this.cruise?.c.state.factor > 20 ? "fast" : "walk");
    // peers: ease toward their last position
    for (const p of this.peers.values()) {
      if (!p.g) continue;
      p.cx += (p.x - p.cx) * Math.min(1, dt * 6); p.cy += (p.y - p.cy) * Math.min(1, dt * 6);
      const pg = this.world.ground(p.cx, p.cy);
      p.g.position.set(p.cx, pg, -p.cy); p.g.rotation.y = Math.PI - p.r;
      p.g.userData.anim?.(dt, Math.hypot(p.x - p.cx, p.y - p.cy) > 0.3 ? 1 : 0, Math.hypot(p.x - p.cx, p.y - p.cy) > 3);
      p.lab.position.set(p.cx, pg + 2.6, -p.cy);
      p.g.visible = p.lab.visible = Date.now() - p.seen < 20000 && Math.hypot(p.cx - this.px, p.cy - this.py) < 450;
    }
    this.bubbles = this.bubbles.filter((b) => {
      if (Date.now() > b.until) { this.world.scene.remove(b.s); b.s.material.map.dispose(); b.s.material.dispose(); return false; }
      const who = b.id === "me" ? { cx: this.px, cy: this.py } : this.peers.get(b.id);
      if (who) b.s.position.set(who.cx, this.world.ground(who.cx, who.cy) + 3.4, -who.cy);
      return true;
    });
    // camera: third person behind the player; moves in when it would sit inside a building (buildings in between
    // turn see-through in the shader instead of pulling the camera to and fro)
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), tx = this.px, ty = g + 1.4, tz = -this.py;
    const at = (d) => [tx - Math.sin(this.yaw) * d * cp, ty + d * sp, tz + Math.cos(this.yaw) * d * cp];
    let want = car ? Math.max(this.dist, VKINDS[car.st.kind].bike ? 7 : 10) : this.dist;
    const [wx, wy, wz] = at(want), B = this.world.block;
    if (B.ray(wx, -wz, wy - g, wx, -wz, wy - g) === 0) want = Math.max(2.5, want * B.ray(tx, this.py, ty - g, wx, -wz, wy - g) - 0.6);
    this.camD = want < (this.camD ?? want) ? want : (this.camD ?? want) + (want - this.camD) * Math.min(1, dt * 4);
    this.world.camera.position.set(...at(this.camD));
    this.world.camera.lookAt(tx, ty + 2.1, tz); // aim over the head: the skyline stays in view, below the top bar
    const hs = this.C.half_m;
    if (Math.abs(this.px) < hs && Math.abs(this.py) < hs) this.world.view(this.px, this.py, g); else this.world.follow(this.px, this.py, g); // (out on the road: no re-planning)
    // what is near: a prompt; landmarks within reach stamp the passport
    if (!this.cruise && ts - this.nearT > 0.25) { this.nearT = ts; this.checkNear(clock); }
    if (!this.cruise) this.sendPos();
  }
  render() { if (this.world) { this.clearTop(); this.world.draw(this.camD ?? this.dist); } }
  resize() {
    if (!this.world) return;
    this.world.resize(innerWidth, innerHeight);
    if (!this.topRO) { // the top bar's height changes with its chips and on phones (wrapped rows): follow it
      const bar = this.$(".gm-top"), set = () => { this.topPx = bar.getBoundingClientRect().bottom + 4; this.el.style.setProperty("--gm-top", `${Math.round(this.topPx)}px`); }; // (G4b hook: --gm-top, the card stays under the banners)
      this.topRO = new ResizeObserver(set); this.topRO.observe(bar); set();
    }
  }
  /** Labels never sit under the top bar (phones): one whose top would be under it hangs lower from its point. */
  clearTop() {
    const cam = this.world.camera, H = innerHeight, v = this.tmpV ||= cam.position.clone();
    for (const it of this.world.items) {
      const s = it.lab;
      if (!s?.visible) continue;
      v.copy(s.position).project(cam);
      const y = (1 - v.y) / 2 * H, h = s.scale.y * cam.projectionMatrix.elements[5] * H / 2; // label height in px (sizeAttenuation off)
      s.center.y = Math.min(3, Math.max(0.5, 1 - (y - this.topPx) / h)); // anchor nearer its top: the label hangs below the point
    }
  }
  /** C12 ambient sound (sound.js, loaded on first use; CC0 recordings with a synthesised fallback, off by default, starts only after a gesture). */
  async loadSound() {
    if (this.snd) return this.snd;
    const m = await import("./sound.js");
    if (S !== this) return null;
    this.snd = m.createSound({ state: () => this.soundState() });
    this.soundBtn();
    return this.snd;
  }
  soundState() {
    if (!this.C) return null;
    const car = this.live?.car, r = this.ride;
    const vehicle = r ? (r.mode === "road" ? "car" : r.mode) : car ? (VKINDS[car.st.kind].bike ? "bike" : "car") : "walk";
    const d = new Date(), hour = this.hour ?? (d.getUTCHours() + 7 + d.getUTCMinutes() / 60) % 24;
    return { C: this.C, x: this.px, y: this.py, hour, vehicle, speed: car ? Math.abs(car.st.v) : r ? 25 : 0 };
  }
  soundBtn() { const b = this.$("[data-act=sound]"), on = !!this.snd?.on; if (b) { b.textContent = on ? "🔊" : "🔇"; b.setAttribute("aria-pressed", String(on)); } }
  async toggleSound() {
    const s = await this.loadSound();
    if (!s) return;
    s.set(!s.on); this.soundBtn();
    this.toast(s.on ? t("Ambient sound on") : t("Ambient sound off"));
  }
  /** Graphics: Tự động / Chân thực / Nhẹ (look/shade.js), kept in this browser; ambient sound volume. */
  settingsDialog() {
    const p = gfxGet() === "plain" ? "clean" : gfxGet() === "fx" ? "auto" : gfxGet(), now = this.look?.state();
    const opt = (v, label) => `<label class="gm-check"><input type="radio" name="gfx" value="${v}"${p === v ? " checked" : ""} style="padding:0;margin:2px 0 0"> ${esc(label)}</label>`;
    const d = this.dialog(`<h2>⚙️ ${esc(t("Settings"))}</h2>
      <form class="gm-form" novalidate>
        <fieldset class="gm-fs" style="border:0;margin:0;padding:0;display:grid;grid-template-columns:1fr;gap:4px"><legend style="padding:0;margin-bottom:2px">${esc(t("Graphics"))}</legend>
        ${opt("auto", t("Automatic (by this device)"))}${opt("real", t("Realistic"))}${opt("clean", t("Light"))}</fieldset>
        <p class="gm-muted gm-look">${esc(t("Realistic: lifelike materials, soft shadows, sky light and reflections. Light: the same city, simpler lighting, for slower devices."))}${now ? ` ${esc(t("Now: {look}", { look: now.tier === "real" ? t("Realistic") : t("Light") }))}` : ""}</p>
        <label class="gm-check">${esc(t("Ambient sound volume"))} <input type="range" name="vol" min="0" max="1" step="0.05" value="${this.snd?.volume ?? 0.6}"></label>
        <p class="gm-muted">${esc(t("Ambient sound: CC0 recordings from Freesound, made in your browser where none fits. Off by default; use the speaker button."))}</p>
        <div class="gm-row"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>
      </form>`, "input[name=gfx]:checked");
    d.querySelector("input[name=vol]").addEventListener("input", async (e) => (await this.loadSound())?.setVolume(e.target.value));
    for (const r of d.querySelectorAll("input[name=gfx]")) r.addEventListener("change", (e) => {
      try { localStorage.setItem(GFX, e.target.value); } catch { /* private mode: this session only */ }
      if (this.look) this.look.set(e.target.value); else this.world?.setPost(e.target.value !== "clean");
      this.resize(); this.render();
      const n = this.look?.state(), el = d.querySelector(".gm-look");
      if (n && el) el.textContent = `${t("Realistic: lifelike materials, soft shadows, sky light and reflections. Light: the same city, simpler lighting, for slower devices.")} ${t("Now: {look}", { look: n.tier === "real" ? t("Realistic") : t("Light") })}`;
    });
  }
  /** Fix the hour (0–24, Vietnam time) instead of the clock; null = the clock again. */
  setHour(h) { this.hour = h == null ? null : +h; if (this.world) this.setDay(); }
  setDay() {
    const d = new Date(), hour = this.hour ?? (d.getUTCHours() + 7 + d.getUTCMinutes() / 60) % 24; // Vietnam time
    this.world.setDay(hour);
    this.world.renderer.setClearColor(this.world.scene.background);
    clearTimeout(this.dayT);
    this.dayT = setTimeout(() => S && this.setDay(), 60e3);
  }

  // --- interacting ------------------------------------------------------------------------------------------------------
  checkNear(now) {
    let best = null, bd = Infinity;
    for (const it of this.world.items) {
      const d = Math.hypot(it.x - this.px, it.y - this.py);
      if (it.lab) it.lab.visible = d < (it.kind === "landmark" ? 260 : 160); // only what is near: no wall of names on the skyline
      if (d < it.r && d < bd) { best = it; bd = d; }
      if (it.kind === "landmark" && d < it.r && it.data.stamp && L.stamp(this.save, `ps:${it.data.stamp.stamp}`)) {
        L.saveSave(globalThis.localStorage, this.save);
        this.toast(`🛂 ${t("Stamped: {place}", { place: it.data.stamp.short || it.data.stamp.name })}`);
      } else if (it.kind === "landmark" && d < it.r && !it.data.stamp && L.stamp(this.save, `lm:${this.cityId}:${it.data.name}`)) {
        L.saveSave(globalThis.localStorage, this.save);
        this.toast(`🛂 ${t("Stamped: {place}", { place: it.data.name })}`);
      }
    }
    // G5d: on a vehicle E gets off; on foot a parked motorbike or car within 3 m can be ridden
    if (this.live.car) best = { kind: "getoff" };
    else if (!best) { const p = this.live.nearVehicle(this.px, this.py); if (p) best = { kind: "vehicle", p, x: p.x, y: p.y }; }
    if (!best) best = L.nearest(this.world.walkers(now), this.px, this.py, 4);
    if (best !== this.near && !(best && this.near && best.kind === this.near.kind && (best.kind === "local" || best.kind === "getoff" || best.p === this.near.p))) {
      this.near = best;
      const pr = this.$(".gm-prompt");
      pr.hidden = !best;
      if (best) {
        const what = best.kind === "landmark" ? t("Look: {name}", { name: best.data.name }) : best.kind === "market" ? t("Visit the market") : best.kind === "station" ? t("Station: {name}", { name: best.data.name })
          : best.kind === "vehicle" ? (VKINDS[best.p.kind].bike ? t("Ride the motorbike") : t("Drive the car")) : best.kind === "getoff" ? t("Get off (stop first)") : t("Talk to a local");
        pr.innerHTML = `<kbd>E</kbd> ${esc(what)}`;
      }
    } else if (best) this.near = best;
  }
  async lines(who) {
    const npc = await import("../npc/lines.js");
    const D = { states: this.app.data.states, raw: this.app.w.raw, grid: this.app.w.grid, sources: this.app.data.sources };
    const now = new Date();
    return this.stateIdx >= 0 ? npc.personLines(D, this.stateIdx, who, now.getMonth() + 1, now.getFullYear()) : [];
  }
  async use() {
    const it = this.near;
    if (!it || this.cruise || this.arriving) return;
    if (it.kind === "getoff") { // G5d: only when (nearly) stopped; the vehicle stays parked there
      const out = this.live.getOff(this.me);
      if (!out) { this.toast(t("Stop first (S or ↓), then press E to get off.")); return; }
      this.px = out.x; this.py = out.y; this.ph = out.yaw; this.near = null; this.checkNear(0); return;
    }
    if (it.kind === "vehicle") {
      if (this.live.getOn(it.p, this.me)) { this.near = null; this.checkNear(0); this.toast(this.el.classList.contains("gm-touch") ? t("Joystick up to go, down to brake, sideways to steer; E to get off.") : t("W or ↑ to go, S or ↓ to brake, A / D to steer, H to honk; E to get off.")); }
      else this.toast(t("The vehicles could not load. Check the connection and try again."));
      return;
    }
    if (it.kind === "local" && this.live.talking?.i !== it.i) { // G5b: the local's persona and dialogue (G5e culture topics), the local stops and talks
      const D = { states: this.app.data.states, raw: this.app.w.raw, grid: this.app.w.grid, sources: this.app.data.sources };
      const p = await this.live.talkTo(it, { D, onAction: (a) => this.npcAction(a) }).catch((e) => { console.warn("game: talk", e); return null; });
      if (p) { this.closeCard(); this.journal?.met(p); return; }
    }
    const C = this.C;
    const osm = { label: "OpenStreetMap", url: "https://www.openstreetmap.org/copyright" };
    let title, sub, rows = [];
    if (it.kind === "landmark") {
      const l = it.data;
      title = l.name; sub = lang === "en" && l.name_en && l.name_en !== l.name ? l.name_en : null;
      const w = (this.app.data.wonders?.wonders || []).find((x) => x.name === l.name);
      if (w?.metrics?.inscribed) rows.push({ text: t("A UNESCO World Heritage site since {y}.", { y: w.metrics.inscribed }), src: { label: "UNESCO", url: `https://whc.unesco.org/en/list/${encodeURIComponent(w.metrics.whc_ref)}` } });
      if (w?.metrics?.founded) rows.push({ text: t("Founded in {y}.", { y: w.metrics.founded }), src: { label: "Wikidata", url: /^Q\d+$/.test(l.wiki || "") ? `https://www.wikidata.org/wiki/${l.wiki}` : null } });
      if (l.stamp) rows.push({ text: t("A passport stamp of {province}: {rule}.", { province: this.provinceName(l.stamp.state_abbr), rule: t(RULE[l.stamp.rule] || "Landmark") }), src: null });
      if (l.from === "passport") { /* the stamp says it */ } else if (l.from === "wonders") rows.push({ text: t("One of the atlas's wonders (Kỳ quan) for {province}.", { province: this.provinceName(C.state_abbr) }), src: null });
      else rows.push({ text: t("Mapped on OpenStreetMap as: {kind}.", { kind: t(KIND[l.kind] || "Landmark") }), src: /^Q\d+$/.test(l.wiki || "") ? { label: "Wikidata", url: `https://www.wikidata.org/wiki/${l.wiki}` } : osm });
    } else if (it.kind === "market") {
      title = it.data.name;
      rows.push({ text: t("{name} is one of {n} named marketplaces OpenStreetMap maps in this {km} km square of {city}.", { name: it.data.name, n: int(C.markets.length), km: int((C.half_m * 2) / 1000), city: this.cityName() }), src: osm });
      rows.push(...(await this.lines({ kind: "trader" })));
    } else if (it.kind === "station") {
      title = it.data.name;
      rows.push({ text: it.data.kind === "metro" ? t("A metro station on OpenStreetMap ({n} metro stations in this square).", { n: int(C.stations.filter((s) => s.kind === "metro").length) }) : t("A railway station on OpenStreetMap."), src: osm });
      rows.push(...(await this.lines({ kind: "commuter" })));
    } else {
      title = t("A local (illustrative)");
      rows.push(...(await this.lines({ kind: "commuter" })));
    }
    this.card(title, sub, rows);
    if (it.kind === "local") import("./ask.js").then((m) => m.offer(this)).catch(() => {}); // G4b hook: "Hỏi thêm" (off until enabled)
  }
  /** A dialogue follow-up: note it in the travel journal (G5e), or open the quests (G5b). */
  npcAction(a) {
    if (a?.type === "journal") this.journal?.add(a.entry);
    else if (a?.type === "quests") this.play?.dialog("today");
  }
  /** The speed chip while driving: km/h and the road's limit (Circular 38/2024/TT-BGTVT, drive/roads.js). */
  speedHud(st) {
    const el = this.$(".gm-speed");
    if (!st) { if (!el.hidden) el.hidden = true; return; }
    const v = Math.round(Math.abs(st.v) * 3.6), lim = st.limit ? Math.round(st.limit * 3.6) : null;
    const txt = `${v} km/h${lim ? ` · ${t("limit {n}", { n: lim })}` : ""}`;
    if (el.textContent !== txt) { el.textContent = txt; el.classList.toggle("gm-over", !!lim && v > lim); }
    el.hidden = false;
  }
  cityCard() {
    const st = this.app.data.states[this.stateIdx];
    if (!st) return;
    const y = String(st.years?.population ?? "").slice(0, 4);
    this.card(t("Welcome to {city}", { city: this.cityName() }), t("Province: {p}", { p: st.name }), [
      { text: t("{p}: population {n} ({y}), {d} people per km².", { p: st.name, n: int(st.population), y, d: int(st.density) }), src: { label: t("NSO Statistical Yearbook, {y}", { y }), url: "https://www.nso.gov.vn/" } },
      { text: t("This square: {b} buildings, {r} road pieces, {m} markets and {l} landmarks from OpenStreetMap.", { b: int(this.C.buildings.length), r: int(this.C.roads.length), m: int(this.C.markets.length), l: int(this.C.landmarks.filter((l) => l.from !== "passport").length) }), src: { label: "OpenStreetMap", url: "https://www.openstreetmap.org/copyright" } },
      ...(this.C.buildings_ms?.length ? [{ text: t("Plus {n} building footprints from Microsoft where OpenStreetMap has none.", { n: int(this.C.buildings_ms.length) }), src: { label: "Microsoft Building Footprints (ODbL)", url: "https://github.com/microsoft/GlobalMLBuildingFootprints" } }] : []),
      { text: t("Facades, roofs, signs, trees, poles and lamps are drawn in one style from footprint and height, not mapped one by one."), src: null },
      { text: this.el.classList.contains("gm-touch") ? t("Walk with the round joystick (push it to the edge to run), drag to look, pinch to zoom, tap the button that appears near a place to interact, ← Atlas or Back to go back.")
        : t("Walk with WASD or the arrow keys (Shift runs), drag to look, E to interact, Esc to go back to the atlas."), src: null },
    ]);
  }
  card(title, sub, rows) {
    const c = this.$(".gm-card");
    c.innerHTML = `<button type="button" class="gm-x" data-act="close-card" aria-label="${esc(t("Close"))}">✕</button><h3>${esc(title)}</h3>${sub ? `<p class="gm-sub">${esc(sub)}</p>` : ""}<ul>${rows.map((r) => `<li>${esc(r.text)}${r.src ? ` <span class="gm-src">— ${/^https?:\/\//.test(r.src.url || "") ? `<a href="${esc(r.src.url)}" target="_blank" rel="noopener">${esc(r.src.label)}</a>` : esc(r.src.label)}</span>` : ""}</li>`).join("")}</ul>`;
    c.hidden = false;
  }
  closeCard() { this.$(".gm-card").hidden = true; this.canvas.focus({ preventScroll: true }); }
  toast(msg) {
    const el = this.$(".gm-toast");
    const d = document.createElement("div"); d.textContent = msg; el.appendChild(d);
    setTimeout(() => d.remove(), 3500);
  }

  // --- dialogs -------------------------------------------------------------------------------------------------------------
  dialogOpen() { return !this.$(".gm-dialog").hidden; }
  canClose() { return !this.mustCreate && !!this.world; }
  dialog(html, focusSel) {
    this.dropPreview();
    const d = this.$(".gm-dialog");
    d.innerHTML = `<div class="gm-dbox">${html}</div>`;
    d.hidden = false;
    for (const n of this.el.children) n.inert = n !== d; // modal: Tab stays in it (no "Character" behind a first creation)
    (d.querySelector(focusSel || "input, select, button") || d).focus?.();
    return d;
  }
  closeDialog() {
    if (!this.canClose()) return;
    this.dropPreview();
    this.$(".gm-dialog").hidden = true;
    for (const n of this.el.children) n.inert = false;
    this.canvas.focus({ preventScroll: true });
  }
  charDialog(first) {
    const c = this.save.char || { name: "", home: this.app.data.states[this.stateIdx]?.abbr || "HCM", former: "", gen: "", look: "021050" };
    const leave = first ? `<button type="button" class="gm-btn" data-act="exit">← ${esc(t("Atlas"))}</button>` : "";
    const look = L.decodeLook(c.look);
    this.mustCreate = first;
    const states = [...this.app.data.states].sort((a, b) => a.name.localeCompare(b.name, "vi"));
    const sel = (k, opts) => `<label>${esc(t({ hair: "Hair", outfit: "Outfit", hat: "Hat", skin: "Skin tone", colour: "Clothes colour", build: "Build" }[k]))}<select data-look="${k}">${opts.map((o, i) => `<option value="${i}"${look[k] === i ? " selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`;
    const d = this.dialog(`<h2>${esc(first ? t("Create your character") : t("Your character"))}</h2>
      <p class="gm-muted">${esc(t("Kept in this browser. Online, others see only the name, home province and look."))}</p>
      <div class="gm-char"><figure class="gm-prev"><canvas class="gm-pv" role="img" aria-label="${esc(t("Preview of your character, turning"))}"></canvas><figcaption class="gm-muted">${esc(t("Your character (live preview)"))}</figcaption></figure>
      <form class="gm-form" novalidate>
        <label>${esc(t("Display name"))}<input name="name" required maxlength="20" autocomplete="nickname" value="${esc(c.name)}" placeholder="${esc(t("2–20 letters or digits"))}"></label>
        <label>${esc(t("Home province"))}<select name="home">${states.map((s) => `<option value="${s.abbr}"${s.abbr === c.home ? " selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
        <label class="gm-former">${esc(t("Former home province (quê cũ, optional)"))}<select name="former"></select></label>
        <label>${esc(t("Generation (optional)"))}<select name="gen"><option value="">${esc(t("Prefer not to say"))}</option>${GENS.map((g) => `<option value="${g}"${String(c.gen) === String(g) ? " selected" : ""}>${esc(t("Born in the {d}s", { d: g }))}</option>`).join("")}</select></label>
        <fieldset><legend>${esc(t("Look"))}</legend>
          ${sel("hair", L.LOOK.hair.map((x) => t(x)))}${sel("outfit", L.LOOK.outfit.map((x) => t(x)))}${sel("hat", L.LOOK.hat.map((x) => t(x)))}
          ${sel("skin", L.LOOK.skin.map((_, i) => t("Tone {n}", { n: i + 1 })))}${sel("colour", L.LOOK.colour.map((_, i) => t("Colour {n}", { n: i + 1 })))}${sel("build", L.LOOK.build.map((x) => t(x)))}
        </fieldset>
        <p class="gm-err" role="alert"></p>
        <div class="gm-row"><button type="submit" class="gm-btn gm-primary">${esc(first ? t("Start exploring") : t("Save"))}</button>${first ? leave : `<button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Cancel"))}</button>`}</div>
      </form></div>`, "input[name=name]");
    try { this.pv = this.W.preview(d.querySelector(".gm-pv")); } catch (err) { console.warn("game: no preview", err); this.pv = null; d.querySelector(".gm-prev").hidden = true; }
    const f = d.querySelector("form");
    const fillFormer = () => {
      const st = this.app.data.states.find((s) => s.abbr === f.home.value), list = st?.former || [];
      f.former.innerHTML = `<option value="">${esc(t("Prefer not to say"))}</option>` + list.map((n) => `<option${n === c.former ? " selected" : ""}>${esc(n)}</option>`).join("");
      f.querySelector(".gm-former").hidden = list.length < 2;
    };
    fillFormer();
    f.home.addEventListener("change", fillFormer);
    const lookNow = () => L.encodeLook(Object.fromEntries([...f.querySelectorAll("[data-look]")].map((s) => [s.dataset.look, +s.value])));
    this.pv?.set(lookNow());
    this.kick();
    f.addEventListener("change", (e) => { if (e.target.dataset.look) { this.setLook(lookNow()); this.pv?.set(lookNow()); } });
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!L.nameOk(f.name.value)) { d.querySelector(".gm-err").textContent = t("Check the display name (2–20 letters or digits)."); f.name.focus(); return; }
      this.save.char = { name: f.name.value.normalize("NFC").replace(/\s+/g, " ").trim(), home: f.home.value, former: f.former.value, gen: f.gen.value, look: lookNow() };
      L.saveSave(globalThis.localStorage, this.save);
      this.mustCreate = false;
      this.setLook(this.save.char.look);
      if (!this.world) { // a first visit: the home province's centre (every one of the 34 has a scene)
        const home = L.homeCity(this.man.cities, this.save.char.home);
        this.dropPreview(); this.$(".gm-dialog").hidden = true; for (const n of this.el.children) n.inert = false;
        if (home) this.enter(home).then((ok) => { if (S !== this) return; if (ok) this.linkNote(); else if (!this.world) this.failed(); }); else this.failed();
        return;
      }
      this.closeDialog();
      this.room ? this.room.rehello() : this.connect();
      if (this.player) net.auth("profile", { name: this.save.char.name, home: this.save.char.home, look: this.save.char.look });
    });
  }
  dropPreview() { if (this.pv) { this.pv.dispose(); this.pv = null; } }
  setLook(code) {
    if (!this.world) return;
    this.world.scene.remove(this.me);
    this.me.userData.dispose?.();
    this.me = this.W.avatar(code);
    this.world.scene.add(this.me);
    this.render();
  }
  /** The passport (passport.json): the 34 provinces, the scenes reached in each and the landmark stamps collected. */
  passport() {
    const s = this.save.stamps, c = this.save.char, P = this.pass;
    const date = (v) => new Date(v).toLocaleDateString(lang === "en" ? "en-GB" : "vi-VN");
    const provs = (P?.provinces || []).map((p) => {
      const seen = p.scenes.filter((id) => s[`city:${id}`]), got = p.stamps.filter((k) => s[`ps:${k}`]);
      const names = got.map((k) => P.stamps.find((x) => x.stamp === k)).filter(Boolean).map((x) => x.short || x.name);
      return { p, seen, got, names };
    }).sort((a, b) => (b.seen.length + b.got.length > 0) - (a.seen.length + a.got.length > 0) || a.p.name.localeCompare(b.p.name, "vi"));
    const visited = provs.filter((x) => x.seen.length).length, stamps = provs.reduce((n, x) => n + x.got.length, 0);
    const old = Object.keys(s).filter((k) => k.startsWith("lm:")).map((k) => k.split(":").slice(2).join(":"));
    this.dialog(`<h2>🛂 ${esc(t("Passport"))}</h2>
      ${c ? `<p><b>${esc(c.name)}</b> · ${esc(this.provinceName(c.home))}${c.former ? ` (${esc(t("former home"))}: ${esc(c.former)})` : ""}${c.gen ? ` · ${esc(t("Born in the {d}s", { d: c.gen }))}` : ""}</p>` : ""}
      <p><b>${esc(t("{n} of {m} provinces visited", { n: int(visited), m: int(provs.length || 34) }))}</b> · ${esc(t("{n} landmark stamps", { n: int(stamps) }))}</p>
      <p class="gm-muted">${esc(t("A stamp for each city you reach and each listed landmark you walk up to (World Heritage sites, national parks, special national relics, universities, landmarks). Kept in this browser."))}</p>
      <ul class="gm-pass">${provs.map(({ p, seen, got, names }) => `<li class="${seen.length ? "gm-got" : ""}"><span class="gm-stamp" aria-hidden="true">${seen.length ? "✔" : "?"}</span><b>${esc(p.name)}</b> · ${seen.length ? esc(seen.map((id) => `${this.cityName(id)} (${date(s[`city:${id}`])})`).join(", ")) : esc(t("not visited yet"))} · ${esc(t("stamps {n}/{m}", { n: int(got.length), m: int(p.stamps.length) }))}${names.length ? `<div class="gm-lms">${names.map((n) => `<span>${esc(n)}</span>`).join("")}</div>` : ""}</li>`).join("")}</ul>
      ${old.length ? `<p class="gm-muted">${esc(t("Other places you walked up to"))}</p><div class="gm-lms">${old.map((n) => `<span>${esc(n)}</span>`).join("")}</div>` : ""}
      <div class="gm-row"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>`);
  }

  // --- travel: the legs of travel.json (rail along OSM track, domestic air routes, roads, ferries; distances estimated) --
  async travelDialog() {
    let tr = null;
    try { tr = await K.loadTravel(); } catch { /* offline */ }
    if (S !== this || !this.world) return;
    const opts = L.legsFrom(tr?.legs, this.cityId, this.man.cities);
    this.trips = opts;
    // G5d: on a vehicle, road legs are driven in the world (drive/cruise.js) instead of taken by coach
    const car = this.live.car, bike = car && VKINDS[car.st.kind].bike;
    const drive = (o) => (car && o.leg.mode === "road" ? `<br><button type="button" class="gm-btn gm-trip gm-drive" data-drive="${opts.indexOf(o)}"${bike && isExpressway(o.leg) ? " disabled" : ""}>${bike ? "🛵" : "🚗"} ${esc(bike && isExpressway(o.leg) ? t("Motorbikes may not use expressways") : t("Drive there yourself"))}</button>` : "");
    const how = (m, km) => ({ rail: t("by train, about {km} km", { km }), air: t("by plane, about {km} km", { km }), road: t("by road, about {km} km", { km }), ferry: t("by ferry, about {km} km", { km }) }[m] || `${km} km`);
    this.dialog(`<h2>🚆 ${esc(t("Travel"))}</h2>
      <p class="gm-muted">${esc(t("Routes to the neighbouring cities: railways along OpenStreetMap track, the domestic air routes listed in Wikipedia's airport articles, main roads and ferries from OpenStreetMap. Distances are estimates. You ride the whole way in the world, time compressed to about a minute. Walking, vehicles and these trips are the only ways to move (no teleport)."))}</p>
      ${car ? `<p class="gm-muted">${esc(t("Riding or driving: on a road route you can drive there yourself, with ⏩ fast-forward (F) on the long stretches. Motorbikes may not use expressways (Law 36/2024/QH15 on road traffic order and safety, Article 25(3))."))} <a href="${LAW36}" target="_blank" rel="noopener">${esc(t("Source"))}</a></p>` : ""}
      <ul class="gm-trips">${opts.map((o, i) => `<li><button type="button" class="gm-btn gm-trip" data-trip="${i}">${ICON[o.leg.mode] || "🚆"} <b>${esc(this.cityName(o.to))}</b> · ${esc(how(o.leg.mode, int(o.leg.km)))}${o.leg.via?.length ? ` · ${esc(o.leg.via.slice(0, 2).join(", "))}` : ""}</button>${drive(o)}</li>`).join("") || `<li>${esc(t("No route found in the data."))}</li>`}</ul>
      <div class="gm-row"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>`, ".gm-trip");
    this.$(".gm-dialog").querySelectorAll(".gm-trip").forEach((b) => b.addEventListener("click", () => (b.dataset.drive ? this.driveTrip(this.trips[+b.dataset.drive]) : this.trip(this.trips[+b.dataset.trip]))));
  }
  async trip(o) {
    if (!o?.path?.length || this.riding || this.cruise) return;
    this.party?.trip(o); // G4b hook: the leader's party is asked to join
    this.closeDialog(); this.closeCard(); this.live.talking?.close();
    const app = this.app, mode = o.leg.mode;
    this.keys.clear(); // (no keyup arrives while away)
    // G5d: every mode is ridden in the world (ride.js): the train, coach, ferry or plane runs the whole leg on the
    // streamed country layer under a chase camera, and the next scene is built where it stops (no cut, no teleport).
    // The atlas fly-over below is left only for when the ride cannot be built.
    if (this.world) {
      if (this.live.car) { this.live.car.st.v = 0; this.live.getOff(this.me); } // (the vehicle stays parked at the station)
      this.riding = true; this.el.classList.add("gm-ride");
      const note = (this.rideNote = document.createElement("div")); note.className = "gm-trip-note"; note.setAttribute("role", "status");
      note.textContent = `${ICON[mode] || "🚆"} ${this.cityName()} → ${this.cityName(o.to)}`; document.body.appendChild(note);
      let end = null;
      try {
        const R = await import("./ride.js");
        const r = await R.createRide({ world: this.world, stream: this.stream, C: this.C, leg: o.leg, path: o.path.flat(), still: !app.motion?.enabled });
        if (S !== this) { r.dispose(); return; }
        this.me.visible = false;
        r.mode = mode; r.label = note.textContent;
        end = await new Promise((res) => { this.ride = r; this.rideDone = res; this.kick(); });
        this.ride = null; this.rideDone = null; r.dispose();
      } catch (e) { console.warn("game: ride", e); this.ride = null; }
      note.remove(); this.riding = false; this.el.classList.remove("gm-ride");
      if (S !== this) return;
      if (end) { this.via = o.leg.id; await this.enter(o.to, { arrive: { x: end.x, y: end.y, yaw: toYaw(end.h) } }); this.via = null; return; } // G3 hook: play.js scores trips along a leg
      this.me.visible = true;
    }
    this.stop();
    this.el.classList.add("gm-away"); // the atlas shows through: the camera flies the route
    app.motion?.pause?.(false, "game");
    const xs = o.path.map((p) => p[0]), ys = o.path.map((p) => p[1]);
    app.fitBounds?.(Math.min(...xs) - 30, Math.min(...ys) - 30, Math.max(...xs) + 30, Math.max(...ys) + 30, { ms: 600 });
    const still = !app.motion?.enabled;
    const ms = still ? 1500 : 4200, t0 = performance.now() + 600;
    let p = 0;
    const off = app.motion?.register?.({
      id: "game-trip", z: 150, ambient: false, active: () => p < 1,
      draw(ctx, cam, _a, f) {
        p = still ? 1 : Math.max(0, Math.min(1, (performance.now() - t0) / ms));
        ctx.save(); ctx.setTransform(f.dpr, 0, 0, f.dpr, 0, 0);
        const sp = o.path.map(([x, y]) => cam.toScreen(x, y));
        ctx.lineWidth = 3; ctx.strokeStyle = { rail: "#f0c040", air: "#9fd3ff", road: "#ffb070", ferry: "#7fe0d0" }[mode] || "#f0c040"; ctx.setLineDash(mode === "air" || mode === "ferry" ? [8, 6] : []);
        ctx.beginPath(); sp.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); ctx.setLineDash([]);
        const P = L.pathOf(sp.flat()), at = L.along(P, P.len * p);
        ctx.font = "26px system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(ICON[mode] || "🚆", at[0], at[1]);
        ctx.restore();
      },
    });
    app.requestDraw?.();
    const toast = document.createElement("div"); toast.className = "gm-trip-note"; toast.setAttribute("role", "status");
    toast.textContent = `${ICON[mode] || "🚆"} ${this.cityName()} → ${this.cityName(o.to)}`; document.body.appendChild(toast);
    await new Promise((r) => setTimeout(r, ms + 700));
    off?.(); toast.remove();
    if (S !== this) return; // left during the trip: exit() already gave the atlas back
    app.motion?.pause?.(true, "game");
    this.el.classList.remove("gm-away");
    this.via = o.leg.id; // G3 hook: play.js scores trips along a leg
    await this.enter(o.to);
    this.via = null;
  }

  /** One step of a ride (ride.js) in the loop: the streamed country under it, the chase camera; done → trip() goes on. */
  rideStep(dt) {
    const r = this.ride, st = r.step(dt);
    this.stream.update(st.x, st.y, r.mode === "air" ? "air" : "fast");
    this.world.tick((Date.now() / 1000) % 86400);
    this.world.draw(80);
    const txt = `${r.label} · ${int(st.km)} km`;
    if (this.rideNote && this.rideNote.textContent !== txt) this.rideNote.textContent = txt;
    if (st.done) this.rideDone?.(st);
  }
  /** G5d: drive a road leg in the world on the current vehicle: the cruise (drive/cruise.js) runs the leg's road at its
   * speed limit, with fast-forward on the long stretches (F); the scene at the end is built where the road arrives. */
  async driveTrip(o) {
    const car = this.live.car;
    if (!car || !o?.path?.length || this.cruise || this.riding) return;
    if (VKINDS[car.st.kind].bike && isExpressway(o.leg)) { this.toast(t("Motorbikes may not use expressways")); return; }
    this.party?.trip(o);
    this.closeDialog(); this.closeCard(); this.live.talking?.close(); this.keys.clear();
    const leg = orient(o.leg, this.cityId, o.to), C = this.C;
    // the road itself, draped on the terrain (as ride.js draws a coach's), and the heights the vehicle rides on
    const CO = await import("./country.js");
    const xyz = await Promise.race([CO.drapePath(Array.from(leg.path), { mode: "road", origin: C.map }).catch(() => null), new Promise((r) => setTimeout(() => r(null), 6000))]);
    if (S !== this || this.C !== C || !this.live.car) return;
    const road = xyz && this.SM.roadMesh(xyz, this.world.base);
    if (road) this.world.scene.add(road);
    this.cruise = { o, c: createCruise({ legs: [leg], km: o.leg.km }, { group: VKINDS[car.st.kind].group, ff: true }), km: o.leg.km, xyz, k: 0, road, base: this.world.base };
    this.toast(`${VKINDS[car.st.kind].bike ? "🛵" : "🚗"} ${this.cityName()} → ${this.cityName(o.to)} · ${t("F: fast-forward on / off")}`);
    this.kick();
  }
  /** One cruise step: the vehicle on the leg (local metres of this scene's frame) → the ground height under it. */
  cruiseStep(dt) {
    const cr = this.cruise, st = cr.c.step(dt), [X, Y] = L.toLocal(this.C, st.x, st.y), h = this.C.half_m;
    let g = Math.abs(X) < h && Math.abs(Y) < h ? this.world.ground(X, Y) : null;
    if (g == null && cr.xyz) { // on the draped road: the nearest of its points ahead (a pointer that only moves on)
      const P = cr.xyz, d = (k) => (P[3 * k] - X) ** 2 + (P[3 * k + 1] - Y) ** 2;
      while (3 * cr.k + 5 < P.length && d(cr.k + 1) <= d(cr.k)) cr.k++;
      g = P[3 * cr.k + 2] - cr.base + 0.45;
    }
    g ??= this.stream.heightAt(X, Y) ?? 0;
    this.px = X; this.py = Y; this.ph = toYaw(st.h);
    this.live.setCar(X, Y, st.h, st.done ? 0 : st.v, dt, g);
    this.yaw += wrapA(this.ph - this.yaw) * Math.min(1, dt * 2);
    const el = this.$(".gm-speed"), txt = `${int(st.km)} / ${int(cr.km)} km · ${Math.round(st.v * 3.6)} km/h${st.factor > 1.5 ? ` · ⏩ ×${Math.round(st.factor)}` : ""}`;
    if (el.textContent !== txt) el.textContent = txt;
    el.hidden = false; el.classList.remove("gm-over"); this.el.classList.toggle("gm-cruise", !st.done);
    if (st.done) { // the road arrives: the next scene where it ends, still riding (no swap, no jump)
      this.cruise = null; this.arriving = true; this.via = cr.o.leg.id; this.el.classList.remove("gm-cruise");
      if (cr.road) { cr.road.removeFromParent(); cr.road.geometry.dispose(); cr.road.material.dispose(); }
      this.enter(cr.o.to, { arrive: { x: st.x, y: st.y, yaw: this.ph }, car: this.live.car?.st.kind }).finally(() => { this.via = null; this.arriving = false; });
    }
    return g;
  }

  // --- accounts (optional) -------------------------------------------------------------------------------------------------
  accountDialog(view) {
    if (this.online === false) return this.dialog(`<h2>🔑 ${esc(t("Account"))}</h2><p>${esc(t("Accounts and online play are only on atlasvn.online. Here you can still explore on your own; your character and stamps stay in this browser."))}</p><div class="gm-row"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>`);
    const privacy = `<details class="gm-privacy"><summary>${esc(t("Privacy: what is kept and how to delete it"))}</summary>${PRIVACY().map((p) => `<p>${esc(p)}</p>`).join("")}</details>`;
    const pin = (name, ac, lab = t("PIN (6 digits)")) => `<label>${esc(lab)}<input name="${name}" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" minlength="6" autocomplete="${ac}" required></label>`;
    const email = `<label>${esc(t("Email"))}<input name="email" type="email" autocomplete="email" maxlength="254" required></label>`;
    const close = `<button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button>`;
    if (this.player) {
      const d = this.dialog(`<h2>🔑 ${esc(t("Account"))}</h2>
        <p>${esc(t("Signed in as {name} ({email}).", { name: this.player.name, email: this.player.email }))}</p>
        <div class="gm-row"><button type="button" class="gm-btn" data-x="logout">${esc(t("Sign out"))}</button>${close}</div>
        <form class="gm-form gm-danger" novalidate><h3>${esc(t("Delete my account"))}</h3><p class="gm-muted">${esc(t("Removes your email, PIN hash, name, home province and look from the server at once. Your character stays in this browser."))}</p>
        ${pin("pin", "current-password", t("Your PIN, to confirm"))}<p class="gm-err" role="alert"></p><button type="submit" class="gm-btn gm-warn">${esc(t("Delete my account"))}</button></form>${privacy}`);
      d.querySelector("[data-x=logout]").addEventListener("click", async () => { await net.auth("logout", {}); this.player = null; this.toast(t("Signed out.")); this.closeDialog(); });
      const f = d.querySelector("form");
      f.addEventListener("submit", async (e) => {
        e.preventDefault();
        const r = await net.auth("delete", { pin: f.pin.value });
        if (!r.ok) { f.querySelector(".gm-err").textContent = errText(r); return; }
        this.player = null; this.closeDialog(); this.toast(t("Your account was deleted."));
      });
      return;
    }
    view ||= "login";
    const tabs = `<div class="gm-tabs" role="tablist">${[["login", t("Sign in")], ["signup", t("Create account")], ["reset", t("Forgot PIN")]].map(([v, l]) => `<button type="button" role="tab" class="gm-btn" aria-selected="${v === view}" data-view="${v}">${esc(l)}</button>`).join("")}</div>`;
    const intro = `<p class="gm-muted">${esc(t("Optional: an account keeps your character on any device. Guests can play without one."))}</p>`;
    let body;
    if (view === "login") body = `<form class="gm-form" novalidate>${email}${pin("pin", "current-password")}<p class="gm-err" role="alert"></p><div class="gm-row"><button type="submit" class="gm-btn gm-primary">${esc(t("Sign in"))}</button>${close}</div></form>`;
    else if (view === "signup") body = `<form class="gm-form" novalidate>${email}${pin("pin", "new-password", t("Choose a PIN (6 digits)"))}${pin("pin2", "new-password", t("The PIN again"))}
      <label class="gm-check"><input type="checkbox" name="consent"> <span>${esc(t("I agree that atlasvn keeps my email, a hash of my PIN, my display name, home province and look, as the privacy note below says."))}</span></label>
      <p class="gm-err" role="alert"></p><div class="gm-row"><button type="submit" class="gm-btn gm-primary">${esc(t("Create account"))}</button>${close}</div></form>`;
    else body = `<form class="gm-form" novalidate>${email}<div class="gm-row"><button type="button" class="gm-btn" data-x="code">${esc(t("Email me a code"))}</button></div>
      <label>${esc(t("Code from the email"))}<input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"></label>${pin("pin", "new-password", t("New PIN (6 digits)"))}
      <p class="gm-err" role="alert"></p><div class="gm-row"><button type="submit" class="gm-btn gm-primary">${esc(t("Set the new PIN"))}</button>${close}</div></form>`;
    const d = this.dialog(`<h2>🔑 ${esc(t("Account"))}</h2>${intro}${tabs}${body}${privacy}`, "input[name=email]");
    d.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => this.accountDialog(b.dataset.view)));
    const f = d.querySelector("form"), err = (m) => { f.querySelector(".gm-err").textContent = m; };
    d.querySelector("[data-x=code]")?.addEventListener("click", async () => {
      const r = await net.auth("reset-request", { email: f.email.value, lang });
      err(r.ok ? t("If an account uses this email, a 6-digit code is on its way. It works for 10 minutes.") : errText(r));
    });
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!/^\d{6}$/.test(f.pin.value)) return err(t("Check the email (name@example.com) and the PIN (6 digits)."));
      let r;
      if (view === "login") r = await net.auth("login", { email: f.email.value, pin: f.pin.value });
      else if (view === "signup") {
        if (f.pin.value !== f.pin2.value) return err(t("The two PINs differ."));
        if (!f.consent.checked) return err(t("Tick the box to agree to how your details are kept."));
        const c = this.save.char;
        if (!c) return err(t("Create your character first."));
        r = await net.auth("signup", { email: f.email.value, pin: f.pin.value, consent: true, name: c.name, home: c.home, look: c.look });
      } else r = await net.auth("reset-confirm", { email: f.email.value, code: f.code.value, pin: f.pin.value });
      if (!r.ok) return err(errText(r));
      this.signedIn(r.body.player, true);
      this.closeDialog();
    });
  }
  signedIn(p, say) {
    this.player = p;
    // the account's name, home and look win; generation and former home stay local
    const c = this.save.char || {};
    this.save.char = { ...c, name: p.name, home: p.home, look: p.look, former: p.home === c.home ? c.former : "", gen: c.gen || "" };
    L.saveSave(globalThis.localStorage, this.save);
    this.setLook(p.look);
    if (this.mustCreate) { this.mustCreate = false; this.closeDialog(); }
    this.room?.rehello();
    if (say) this.toast(t("Signed in as {name}.", { name: p.name }));
  }

  // --- presence ------------------------------------------------------------------------------------------------------------
  connect() {
    if (S !== this || !this.online || this.room || !this.save.char || !this.cityId) return this.hud();
    const id = this.cityId, C = this.C;
    const c = () => this.save.char;
    // G5d: the room is the scene's 25.6 km region cell (net.cellOf); positions travel as metres from the cell's centre
    const [cx, cy] = net.cellCentre(C.map.x, C.map.y);
    this.cellOff = [(C.map.x - cx) * M_UNIT, (cy - C.map.y) * M_UNIT];
    this.room = net.presence(net.cellOf(C.map.x, C.map.y), () => ({ name: c().name, home: c().home, look: c().look }), { // (G4b hook: the 4th argument, a party's shard)
      state: (s) => { this.netState = s; this.hud(); },
      welcome: (m) => { this.myId = m.id; this.inRoom = m.n; m.peers.forEach((p) => this.addPeer(p)); this.hud(); this.lastPos = ""; this.party?.welcome(m); }, // G4b hook
      join: (m) => { this.inRoom = m.n; this.addPeer(m.p); this.hud(); },
      leave: (m) => { this.inRoom = m.n; this.dropPeer(m.id); this.hud(); },
      pos: (m) => { const p = this.peers.get(m.id); if (p) { Object.assign(p, { x: m.x - this.cellOff[0], y: m.y - this.cellOff[1], r: m.r, seen: Date.now() }); if (!p.placed) { p.cx = p.x; p.cy = p.y; p.placed = true; } } },
      emote: (m) => this.bubble(m.id, EMOTES[m.e]),
      events: (m) => this.play?.events(m), // G3 hook: the room's shared events
      greet: (m) => { const p = this.peers.get(m.id); this.bubble(m.id, t(GREETS[m.g])); if (p) this.toast(`${p.name} (${this.provinceName(p.home)}): ${t(GREETS[m.g])}`); },
    }, () => this.party?.query(id)); // G4b hook
  }
  addPeer(p) {
    if (!this.world || p.id === this.myId) return;
    this.dropPeer(p.id);
    if (p.x || p.y) p = { ...p, x: p.x - this.cellOff[0], y: p.y - this.cellOff[1] };
    const g = this.W.avatar(p.look, true), lab = this.W.label(p.name, this.provinceName(p.home), { scale: 0.85 });
    g.visible = lab.visible = false;
    this.world.scene.add(g, lab);
    this.peers.set(p.id, { ...p, g, lab, cx: p.x, cy: p.y, seen: p.x || p.y ? Date.now() : 0, placed: !!(p.x || p.y) });
  }
  dropPeer(id) {
    const p = this.peers.get(id);
    if (!p) return;
    this.world?.scene.remove(p.g, p.lab);
    p.g.userData.dispose?.();
    p.lab.material.map.dispose(); p.lab.material.dispose();
    this.peers.delete(id);
  }
  sendPos() {
    if (!this.room) return;
    const now = Date.now(), key = `${Math.round(this.px)},${Math.round(this.py)},${this.ph.toFixed(1)}`;
    if ((key !== this.lastPos && now - this.lastSent > 250) || now - this.lastSent > 5000) {
      this.room.send({ t: "pos", x: Math.round((this.px + this.cellOff[0]) * 10) / 10, y: Math.round((this.py + this.cellOff[1]) * 10) / 10, r: Math.round(this.ph * 10) / 10 });
      this.lastPos = key; this.lastSent = now;
    }
  }
  emote(i) { this.bubble("me", EMOTES[i]); this.room?.send({ t: "emote", e: i }); this.kick(); }
  greet(i) { this.bubble("me", t(GREETS[i])); this.room?.send({ t: "greet", g: i }); this.kick(); }
  toggleGreets(on) {
    const g = this.$(".gm-greets"), b = this.$("[data-act=greets]");
    g.hidden = on === undefined ? !g.hidden : !on;
    b.setAttribute("aria-expanded", String(!g.hidden));
  }
  bubble(id, text) {
    if (!this.world || !text) return;
    const s = this.W.label(text, null, { bg: "rgba(255,250,235,0.92)", color: "#2a2216" });
    this.world.scene.add(s);
    this.bubbles.push({ id, s, until: Date.now() + 3500 });
  }
  hud() {
    const el = this.$(".gm-online");
    if (!el) return;
    el.textContent = this.online === false ? t("Online play: only on atlasvn.online") : this.online == null ? "" : this.netState === "on" ? `👥 ${t("{n} nearby", { n: int(this.inRoom) })}` : t("Offline");
  }

  // --- leaving -----------------------------------------------------------------------------------------------------------
  back() { // Esc: the topmost thing first
    if (this.journal?.photoOn) return this.journal.photoMode(false);
    if (!this.$(".gm-greets").hidden) return this.toggleGreets(false);
    if (this.dialogOpen() && this.canClose()) return this.closeDialog();
    if (!this.$(".gm-card").hidden) return this.closeCard();
    this.exit();
  }
  focus() { this.canvas?.focus({ preventScroll: true }); }
  exit() {
    if (S !== this) return;
    S = null;
    this.stop();
    this.dropPreview();
    clearTimeout(this.dayT);
    this.snd?.dispose(); this.snd = null;
    this.room?.close();
    this.topRO?.disconnect();
    removeEventListener("keydown", this.onKey, true); removeEventListener("keyup", this.onKey, true);
    removeEventListener("blur", this.onBlur); removeEventListener("focus", this.onFocus);
    document.removeEventListener("visibilitychange", this.onVis); removeEventListener("resize", this.onResize);
    if (this.save.char) this.keepPos();
    const app = this.app;
    const place = () => { // back to the atlas over the spot where the player stood
      if (!this.C) return;
      const [x, y] = L.toMap(this.C, this.px, this.py);
      app.fitBounds?.(x - 8, y - 8, x + 8, y + 8, { ms: 0 });
      app.markMoved?.();
    };
    removeEventListener("popstate", this.onPop);
    // left by the button or Esc: drop our history entry first (its popstate re-applies the link's older view, then we place)
    if (this.guard && !this.popped) { addEventListener("popstate", place, { once: true }); history.back(); } else place();
    this.rideDone?.(null); // (a ride under way ends without arriving)
    this.live?.drop(); this.uninstallCulture?.();
    this.stream?.dispose(); this.stream = null;
    const rr = this.world?.renderer;
    this.look?.dispose(); this.world?.dispose(true); rr?.dispose(); // (the renderer is the session's, G5d)
    this.el.remove();
    for (const n of this.inert || []) n.inert = false;
    this.play?.detach(); // G3 hook
    this.party?.detach(); this.journey?.detach(); // G4b hook
    this.esc?.remove?.();
    app.motion?.pause?.(false, "game");
    app.requestDraw?.();
    document.getElementById("btn-game")?.focus?.();
    if (window.__game === this) window.__game = null;
  }
}

function errText(r) {
  if (r.status === 0 || !r.body) return t("No connection to the server. Try again.");
  return t(r.body.error || "Something went wrong. Try again later.");
}

function injectCss() {
  if (document.getElementById("gm-css")) return;
  const s = document.createElement("style");
  s.id = "gm-css";
  s.textContent = CSS;
  document.head.appendChild(s);
}
const CSS = `
.gm { position: fixed; inset: 0; z-index: 2000; background: #10161d; color: var(--ink, #efe4c6); font: 13px var(--sans, system-ui); overflow: hidden; touch-action: none; }
.gm.gm-away { opacity: 0; pointer-events: none; transition: opacity .4s; }
.gm.gm-ride > :not(.gm-c) { visibility: hidden; } .gm.gm-ride { pointer-events: none; }
.gm-c { transition: opacity .35s; } .gm.gm-xfade .gm-c { opacity: 0; transition: opacity .15s; } html.no-motion .gm-c { transition: none; }
.gm-speed { position: absolute; right: 12px; bottom: 120px; background: rgba(16,25,35,.86); color: #efe4c6; border: 1px solid #ecd08e88; border-radius: 8px; padding: 6px 10px; font: 600 14px system-ui; font-variant-numeric: tabular-nums; pointer-events: none; }
.gm-cruise .gm-speed { pointer-events: auto; cursor: pointer; }
.gm-speed.gm-over { border-color: #e74c3c; color: #ffb3a8; } .gm-speed[hidden] { display: none; }
.gm-drive { margin-top: 4px; font-size: 13px; } .gm-drive[disabled] { opacity: .6; cursor: not-allowed; }
.gm-c { position: absolute; inset: 0; width: 100%; height: 100%; display: block; outline: none; }
.gm-btn { font: inherit; color: inherit; background: rgba(16,25,35,.86); border: 1px solid var(--line, #c9a45c88); border-radius: 8px; padding: 7px 10px; cursor: pointer; min-height: 36px; }
.gm-btn:hover, .gm-btn:focus-visible { border-color: var(--gold-bright, #ecd08e); outline: none; box-shadow: 0 0 0 2px #ecd08e55; }
.gm-primary { background: #6b4f16; border-color: #ecd08e; }
.gm-warn { background: #6e2318; }
.gm-top { position: absolute; top: 8px; left: 8px; right: 8px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; pointer-events: none; }
.gm-top > * { pointer-events: auto; }
.gm-title { background: rgba(16,25,35,.8); border-radius: 8px; padding: 7px 10px; white-space: nowrap; }
.gm-tag { background: #ecd08e; color: #1a1408; border-radius: 4px; padding: 1px 5px; font-size: 11px; font-weight: 600; text-transform: uppercase; }
.gm-online { background: rgba(16,25,35,.7); border-radius: 8px; padding: 5px 8px; font-size: 12px; }
.gm-online:empty { display: none; }
.gm-actions { margin-left: auto; display: flex; gap: 6px; }
.gm-prompt { position: absolute; left: 50%; bottom: 120px; transform: translateX(-50%); font-weight: 600; max-width: calc(100% - 32px); }
.gm-prompt kbd { background: #ecd08e; color: #1a1408; border-radius: 4px; padding: 0 5px; margin-right: 4px; }
.gm-card { position: absolute; top: 60px; left: 8px; width: min(360px, calc(100% - 16px)); max-height: calc(100% - 200px); overflow: auto; background: var(--panel, #101923f5); border: 1px solid var(--line, #c9a45c88); border-radius: 10px; padding: 10px 12px; }
.gm-card h3 { margin: 0 24px 4px 0; font: 600 16px var(--serif, Georgia); color: var(--gold-bright, #ecd08e); }
.gm-card ul { margin: 6px 0 0; padding-left: 16px; } .gm-card li { margin: 4px 0; line-height: 1.4; }
.gm-sub, .gm-muted { color: var(--ink-dim, #b9ab88); margin: 2px 0 6px; }
.gm-src { color: var(--ink-dim, #b9ab88); font-size: 11px; } .gm a { color: #9fd3ff; }
.gm-x { position: absolute; top: 6px; right: 6px; background: none; border: 0; color: inherit; font-size: 16px; cursor: pointer; padding: 6px; }
.gm-card { position: absolute; }
.gm-social { position: absolute; right: 8px; bottom: 34px; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; max-width: calc(100% - 16px); }
.gm-emotes { display: flex; gap: 4px; flex-wrap: wrap; justify-content: flex-end; }
.gm-emo { padding: 4px 7px; font-size: 16px; }
.gm-greets { display: flex; flex-direction: column; gap: 4px; align-items: stretch; }
.gm-stick { display: none; position: absolute; left: 20px; bottom: 50px; width: 120px; height: 120px; border-radius: 50%; background: rgba(16,25,35,.45); border: 2px solid #ecd08e66; touch-action: none; }
.gm-touch .gm-stick { display: block; }
.gm-knob { position: absolute; left: 35px; top: 35px; width: 50px; height: 50px; border-radius: 50%; background: #ecd08ecc; }
.gm-toast { position: absolute; top: 56px; left: 50%; transform: translateX(-50%); display: flex; flex-direction: column; gap: 4px; align-items: center; pointer-events: none; }
.gm-toast > div { background: rgba(16,25,35,.92); border: 1px solid #ecd08e; border-radius: 8px; padding: 6px 10px; }
.gm-note { position: absolute; left: 8px; right: 8px; bottom: 4px; margin: 0; font-size: 10.5px; color: #f3ead2; text-shadow: 0 1px 2px #000; pointer-events: none; }
.gm-note a { pointer-events: auto; }
.gm-dialog { position: absolute; inset: 0; background: rgba(8,12,16,.55); display: flex; align-items: center; justify-content: center; padding: 12px; }
.gm-dialog[hidden], .gm-card[hidden], .gm-prompt[hidden], .gm-greets[hidden], .gm-loading[hidden], .gm-former[hidden] { display: none; }
.gm-dbox { background: var(--panel, #101923f8); border: 1px solid var(--line, #c9a45c88); border-radius: 12px; padding: 14px 16px; width: min(460px, 100%); max-height: 100%; overflow: auto; }
.gm-intro { background: radial-gradient(ellipse at 50% 35%, #f4e2b8 0%, #d9b98a 38%, #5c4a36 100%); }
.gm-dbox:has(.gm-char) { width: min(700px, 100%); }
.gm-char { display: grid; grid-template-columns: 220px 1fr; gap: 14px; align-items: start; }
.gm-prev { margin: 0; position: sticky; top: 0; text-align: center; }
.gm-prev[hidden] { display: none; }
.gm-pv { width: 100%; height: 280px; display: block; border-radius: 12px; background: radial-gradient(ellipse at 50% 30%, #fbf1d8, #e4cfa3 70%, #b99a6c); }
.gm-prev figcaption { font-size: 11px; margin-top: 4px; }
.gm-kind { margin: 10px 0 4px; font-size: 13px; color: var(--gold-bright, #ecd08e); }
.gm-find { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--ink-dim, #b9ab88); margin-bottom: 6px; }
.gm-find input { font: 14px var(--sans, system-ui); padding: 7px 8px; border-radius: 6px; border: 1px solid #c9a45c88; background: #0b1118; color: var(--ink, #efe4c6); min-height: 36px; }
.gm-trips li[hidden] { display: none; }
.gm-trip[aria-current=true] { border-color: #ecd08e; background: #3a2c10; }
.gm-dbox h2 { margin: 0 0 6px; font: 600 18px var(--serif, Georgia); color: var(--gold-bright, #ecd08e); }
.gm-form { display: flex; flex-direction: column; gap: 8px; }
.gm-form label { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--ink-dim, #b9ab88); }
.gm-form input, .gm-form select { font: 14px var(--sans, system-ui); padding: 7px 8px; border-radius: 6px; border: 1px solid #c9a45c88; background: #0b1118; color: var(--ink, #efe4c6); min-height: 36px; }
.gm-form fieldset { border: 1px solid #c9a45c55; border-radius: 8px; display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 6px; padding: 6px 8px 8px; }
.gm-check { flex-direction: row !important; align-items: flex-start; gap: 8px !important; color: var(--ink, #efe4c6) !important; }
.gm-check input { min-height: 0; margin-top: 2px; }
.gm-err { color: #ffb4a0; min-height: 1em; margin: 0; }
.gm-row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 4px; }
.gm-form > .gm-row:last-child { position: sticky; bottom: -14px; z-index: 1; margin: 4px -16px -14px; padding: 8px 16px 12px; background: var(--panel, #101923f8); border-top: 1px solid var(--line, #c9a45c44); } /* the form's buttons stay in view when the dialog scrolls (phone landscape) */
.gm-tabs { display: flex; gap: 4px; margin: 6px 0 10px; } .gm-tabs [aria-selected=true] { border-color: #ecd08e; background: #3a2c10; }
.gm-danger { margin-top: 14px; border-top: 1px solid #c9a45c55; padding-top: 8px; } .gm-danger h3 { margin: 0; font-size: 14px; }
.gm-privacy { margin-top: 12px; font-size: 12px; color: var(--ink-dim, #b9ab88); } .gm-privacy summary { cursor: pointer; color: var(--ink, #efe4c6); }
.gm-pass { list-style: none; padding: 0; } .gm-pass li { margin: 8px 0; } .gm-stamp { display: inline-grid; place-items: center; width: 26px; height: 26px; border: 2px dashed #8a7a58; border-radius: 50%; margin-right: 8px; color: #8a7a58; }
.gm-got .gm-stamp { border: 2px solid #c0392b; color: #c0392b; background: #f5e9cf; transform: rotate(-12deg); }
.gm-lms { display: flex; flex-wrap: wrap; gap: 4px; margin: 4px 0 0 34px; } .gm-lms span { border: 1px solid #c0392b88; color: #f0b3a6; border-radius: 10px; padding: 1px 7px; font-size: 11px; }
.gm-trips { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 6px; } .gm-trip { width: 100%; text-align: left; }
.gm-loading { position: absolute; inset: 0; display: grid; place-items: center; font: 600 16px var(--serif, Georgia); background: #10161d; }
.gm-trip-note, .gm-alert { position: fixed; top: 60px; left: 50%; transform: translateX(-50%); z-index: 2100; background: rgba(16,25,35,.95); color: #efe4c6; border: 1px solid #ecd08e; border-radius: 8px; padding: 8px 14px; font: 600 14px system-ui; }
@media (max-width: 700px) {
  .gm-actions .gm-btn span { display: none; }
  .gm-actions { flex-wrap: wrap; justify-content: flex-end; gap: 4px; } /* (G5d: 📔 and 📸 joined the row) */
  .gm-speed { bottom: auto; top: calc(var(--gm-top, 140px) + 4px); right: 8px; font-size: 13px; }
  .gm-char { grid-template-columns: 1fr; gap: 6px; }
  .gm-prev { position: static; }
  .gm-pv { height: 170px; }
  .gm-title { font-size: 12px; } .gm-title b { display: none; }
  .gm-card { top: 150px; max-height: calc(100% - 420px); min-height: 120px; font-size: 12px; }
  .gm-card h3 { font-size: 15px; }
  .gm-prompt { bottom: 200px; }
  .gm-social { bottom: 64px; }
  .gm-stick { bottom: 64px; width: 110px; height: 110px; } .gm-knob { left: 30px; top: 30px; }
  .gm-emo { padding: 3px 5px; font-size: 14px; }
  .gm-emotes { max-width: 170px; }
  .gm-note { font-size: 9.5px; }
}
/* a phone on its side: one top row (icon-only actions), the card under it ends above the joystick (≤ 174 px from
   the bottom), the prompt sits low between the joystick and the emotes */
@media (max-height: 500px) and (orientation: landscape) {
  .gm-actions .gm-btn span { display: none; }
  .gm-card { top: 52px; max-height: calc(100% - 236px); min-height: 0; }
  .gm-prompt { bottom: 60px; }
}
.gm-touch .gm-prompt kbd { display: none; }
html.no-motion .gm.gm-away { transition: none; }
`;
