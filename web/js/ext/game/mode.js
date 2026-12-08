// "Nhập vai / Role-play" mode (phase G0), loaded on first open by ./index.js. A full-screen game layer over the atlas:
// character creation (kept in this browser), a three.js diorama of TP. Hồ Chí Minh, Hà Nội or Đà Nẵng
// (web/data/game/<id>.json), third-person walking, cards with facts from the atlas's data, passport stamps, travel
// between the three cities on the real rail line / air routes (a short flight of the atlas camera), and online presence
// (other players as translucent avatars; signed-in players chat: features/chat.js) where the Worker API exists.
// The loop draws at most 30 frames a second and none while the window is not focused; Esc leaves at the same place.
// G1: the first visit creates the character first (with a live preview) and opens the home city (or asks which city);
// no teleport (G1.5, Anh): only walking and travel legs move the player, who resumes where they stood; buildings block the way; the camera keeps the player in sight (it moves in when it
// would sit inside a building, and buildings between it and the player turn see-through); the link carries game=<city>.
// the mode's own dictionaries first (i18n.js addDict), merged before any module below runs t()
import "../../i18n/vi-look3d.js";
import "../../i18n/vi-game.js";
import "../../i18n/vi-game3.js";
import "../../i18n/vi-game4.js";
import "../../i18n/vi-game5b.js";
import "../../i18n/vi-game5d.js";
import "../../i18n/vi-fun.js";
import "../../i18n/vi-chat.js";
import "../../i18n/vi-playlife.js";
import "../../i18n/vi-gamesave.js";
import { t, lang } from "../../i18n.js";
import { esc, int } from "../../format.js";
import * as L from "./logic.js";
import * as GS from "../../core/gamestate.js";
import * as net from "./net.js";
import * as K from "./cities.js";
import { EMBED } from "../../app/embed.js";
import { createLive, lookChar, paceOf, SWIM } from "./live.js";
import { touchInput, toYaw, KINDS as VKINDS } from "./drive/vehicle.js";
import { loadRoads } from "../../core/roads.js";
import { worldAt, loadClockDocs, vnHour, rainLevel, freshWeather, STAGE_COLOR, vnParts, now as clockNow, VN_MS } from "../../core/clock.js";
import { travel } from "./mode/travel.js";
import { settings, MOVE } from "./mode/settings.js";
import { entryOf, keyOf, keyName } from "./keys.js";
import { injectCss } from "./mode/css.js";
import { registered } from "./registry.js";
import "./features/index.js"; // the mode's features (features/*.js): their hooks run at the call sites below (Session hooks / answer)
const EYE = 1.6, SHOULDER = 0.7; // first person's eye height and the over-the-shoulder offset (m)
// swimming (the reference's, measured on its own player state): the feet 1.25 m under the water's surface; the body eases
// in and out with this time constant (s); the stroke's speed follows the keys with this one (s: the water's drag, its ~1 s
// from a standstill to 1.5 m/s)
const SWIM_D = 1.25, SWIM_EASE = 0.2, SWIM_TAU = 0.35, SWIM_CAM = 0.86; // (SWIM_CAM: the boom in the water, as the reference's 4.8 m to the head against 5.6 on land)
const TOP = 1.55, GAP_M = 0.2; // the procedural avatar's head top (m; a rigged figure has its own: userData.top) and the gap over it to a name plate or bubble
/** A turn of the event loop in idle time (≤ 250 ms away): between a phone's build stages V8 gets to collect the last
 *  stage's garbage (a setTimeout(0) turn left it no idle time). */
// The shader programs outlive a scene: the next scene's materials ask for the same few dozen (three compiles a program
// again once its last material is disposed: ~20 MB of shader strings per switch, the phone's heap peak, and a slower switch)
// ponytail: kept for the session (the keys are shared by every scene); a cap if scenes start bringing many keys of their own
const keptPrograms = new WeakSet();
const keepPrograms = (r) => { for (const p of r?.info?.programs || []) if (!keptPrograms.has(p)) { keptPrograms.add(p); p.usedTimes++; } };
const idleTurn = () => new Promise((ok) => (globalThis.requestIdleCallback ? requestIdleCallback(() => ok(), { timeout: 250 }) : setTimeout(ok, 0)));

const KIND = { attraction: "Tourist attraction", museum: "Museum", monument: "Monument", memorial: "Memorial", place_of_worship: "Place of worship", landmark: "Landmark", university: "University" };
const RULE = { world_heritage: "World Heritage site", national_park: "National park", research_university: "National or regional university", landmark: "Landmark", special_national_relic: "Special national relic" };
const FPS = "vnciv-game-fps"; // this browser's frame cap on a desktop: "30", "60", or none (auto); phones always draw 30 (live.js WALK / RUN: the gait follows the speed, feet planted)
const fpsGet = () => { try { const v = +localStorage.getItem(FPS); return v === 30 || v === 60 ? v : null; } catch { return null; } };
const IDLE_MS = 3000; // auto (desktop, no choice saved): 60 fps while the player gives input, 30 once idle this long (owner 2026-12-06)
const M_UNIT = 200; // metres per atlas map unit
// the motorbike ban on expressways: Law 36/2024/QH15 on road traffic order and safety, Article 25(3) (in force 2025-01-01)
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** A player's figure is final: the rigged character at LOD0 (not the procedural avatar, not LOD1 while LOD0 streams in). */
const finalFigure = (o) => !!o?.userData.char && !o.userData.char.lod;
const GFX = "vnciv-game-gfx"; // this browser's graphics choice: "auto" (the default), "real" or "clean" (look/tier.js readPref; old "fx"/"plain" map onto it)
const volSaved = () => { try { return Math.min(1, Math.max(0, +(localStorage.getItem("vnciv-game-volume") ?? 0.6))); } catch { return 0.6; } };
const gfxGet = () => { try { return localStorage.getItem(GFX) || "auto"; } catch { return "auto"; } };
const store = () => { try { return localStorage; } catch { return null; } };
/** Whether the kit is built from its LOD1 models (assets.js setLite; phones then never download a pack's LOD0): the ⚙️
 * choice, else a phone, else this device's stored tier verdict (look/tier.js) being the clean one. */
const liteStart = (phone) => { const p = gfxGet(); if (p === "clean" || p === "plain") return true; if (p === "real") return false; if (phone) return true; try { return JSON.parse(localStorage.getItem("vnciv-game-tier") || "null")?.tier === "clean"; } catch { return false; } };
const PRIVACY = () => [
  t("If you create an account we keep: your email (only to send a PIN reset code), a salted hash of your PIN, your display name, home province and avatar look. The PIN itself never leaves your device: the page sends only a slow, salted derivation of it, which the server hashes again with its own secret."),
  t("Your generation, former home province and anything else you pick stay in this browser and are never sent. We never ask for or store age or gender."),
  t("While you play online, other players see your display name, home province and avatar."),
  t("Chat (signed-in players only): your lines go to the signed-in players in your area, or with / only to those within 30 m. They are relayed, not stored. If someone reports a line, that line, its sender and the reporter are kept 72 hours for review, then deleted. Deleting your account deletes those too."),
  t("Why: to let you keep your character and stamps across devices. Legal basis: your consent (Decree 13/2023/NĐ-CP on personal data protection), which you can withdraw at any time."),
  t("Cloud save (a box when you sign in): your game (character, passport, quests, the locals you met) is encrypted on your device with a key made from your PIN before it is sent; the server keeps only that encrypted copy and cannot read it. If you forget the PIN, it cannot be opened."),
  t("Known limit: a 6-digit PIN has only a million values. Someone who held both our database and the server's secret could try them all and open your account and your cloud save. Use a PIN you use nowhere else."),
  t("To delete everything: Account → Delete my account. Your row is removed at once. Without an account nothing about you is stored on the server."),
];

/** Does the segment a → b pass through sphere k ([x, y, z, r])? */
function rayHits(a, b, [x, y, z, r]) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, L = Math.hypot(dx, dy, dz), t = ((x - a.x) * dx + (y - a.y) * dy + (z - a.z) * dz) / L;
  return t > 0 && t < L && (x - a.x) ** 2 + (y - a.y) ** 2 + (z - a.z) ** 2 - t * t < r * r;
}

let S = null; // the open session

export const isOpen = () => !!S;
/** Is this session still the open one? (for the split-out method groups, mode/*.js) */
export const current = (s) => S === s;
export async function open(app, opts = {}) {
  if (S) return S.focus();
  const probe = document.createElement("canvas");
  if (!(probe.getContext("webgl2") || probe.getContext("webgl"))) { alertBox(t("Role-play needs WebGL, which this browser does not offer.")); return; }
  S = new Session(app, opts);
  try { await S.start(); } catch (err) { console.error("game:", err); S?.exit(); alertBox(t("The role-play mode could not load. Check the connection and try again.")); }
}
/** A HUD button's line icon (24-unit box, drawn in the text colour): our own drawings, in place of emoji (owner 2026-12-08). */
export const ICON = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
function alertBox(msg) { const d = document.createElement("div"); d.className = "gm-alert"; d.setAttribute("role", "alert"); d.textContent = msg; document.body.appendChild(d); setTimeout(() => d.remove(), 5000); }

class Session {
  constructor(app, opts) {
    this.app = app; this.opts = opts; this.t0 = performance.now(); this.firstMs = null;
    this.gs = GS.store(store()); // the GameState (core/gamestate.js): read through this.save, changed only by this.gs.dispatch
    this.keys = new Set(); this.input = [0, 0]; this.stickIn = [0, 0];
    this.yaw = 0; this.pitch = L.CAM.pitch; this.dist = L.CAM.dist; this.fov = L.CAM.fov; this.vel = [0, 0]; // close behind the player, a little above (logic.js CAM); wheel or pinch to move out
    this.px = 0; this.py = 0; this.ph = 0;
    this.peers = new Map(); this.bubbles = [];
    this.raf = 0; this.last = 0; this.frames = 0; this.cost = 0; this.costU = 0; this.costN = 0; this.looked = true;
    this.online = null; this.player = null; this.room = null; this.inRoom = 0;
    this.lastSent = 0; this.lastPos = ""; this.near = null; this.nearT = 0;
    this.stats = {}; this.cellOff = [0, 0];
    window.__game = this;
  }

  /** The GameState (read-only: changes go through this.gs.dispatch). */
  get save() { return this.gs.get(); }

  // --- shell ---------------------------------------------------------------------------------------------------------
  async start() {
    injectCss();
    const el = (this.el = document.createElement("div"));
    el.className = "gm";
    el.setAttribute("role", "application");
    el.setAttribute("aria-label", t("Role-play (game)"));
    el.innerHTML = `<canvas class="gm-c" tabindex="0" aria-label="${esc(t("The city in 3D: arrow keys or WASD to walk, drag to look around"))}"></canvas>
      <div class="gm-top">
        <div class="gm-title"><span class="gm-tag">${esc(t("Game"))}</span> <b>${esc(t("Role-play"))}</b> · <span class="gm-city"></span></div>
        <button type="button" class="gm-btn gm-gear" data-act="settings" data-opens="game-settings" aria-expanded="false" aria-controls="gm-set" title="${esc(t("Menu and settings (Esc closes)"))}" aria-label="${esc(t("Menu and settings"))}">${ICON("M12 3v2.6M12 18.4V21M3 12h2.6M18.4 12H21M5.6 5.6l1.9 1.9M16.5 16.5l1.9 1.9M5.6 18.4l1.9-1.9M16.5 7.5l1.9-1.9M12 6.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 1 0 0-11M12 9.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 1 0 0-4.8")}</button>
      </div>
      <div class="gm-set" id="gm-set" role="dialog" aria-modal="false" aria-label="${esc(t("Menu and settings"))}" hidden>
        <span class="gm-online" aria-live="polite"></span>
        <div class="gm-actions">${[ // the mode's buttons by order (owner 2026-12-06: folded behind the one ⚙️); a feature's own (features/*.js button) sits at its order among them
          [10, `<button type="button" class="gm-btn" data-act="passport" data-opens="game-passport" title="${esc(t("Passport (P)"))}">🛂 <span>${esc(t("Passport"))}</span></button>`],
          [20, `<button type="button" class="gm-btn" data-act="travel" data-opens="game-travel" title="${esc(t("Travel to another city (T)"))}">🚆 <span>${esc(t("Travel"))}</span></button>`],
          [30, `<button type="button" class="gm-btn" data-act="journal" data-opens="notebook" title="${esc(t("My notebook (J)"))}">📔 <span>${esc(t("Notebook"))}</span></button>`],
          [50, `<button type="button" class="gm-btn" data-act="char" data-opens="game-char" title="${esc(t("Your character"))}">🧑 <span>${esc(t("Character"))}</span></button>`],
          [60, `<button type="button" class="gm-btn" data-act="account" data-opens="game-account" title="${esc(t("Account (optional)"))}">🔑 <span>${esc(t("Account"))}</span></button>`],
          [70, `<button type="button" class="gm-btn" data-act="sound" data-sound-switch title="${esc(t("Ambient sound (off by default)"))}" aria-label="${esc(t("Ambient sound"))}" aria-pressed="false">🔇</button>`],
          ...registered("feature").filter((f) => f.button).map((f) => [f.order, f.button(this)]),
        ].sort((a, b) => a[0] - b[0]).map((b) => `\n          ${b[1]}`).join("")}
        </div>
        <div class="gm-tabs" role="tablist"></div>
        <div class="gm-tabbody" role="tabpanel"></div>
        <div class="gm-setfoot"><!-- (owner 2026-12-08: the way back and the sources live here, as the reference's menu pills, not on the view) -->
          <button type="button" class="gm-btn gm-exit" data-act="exit" data-opens="game-exit" title="${esc(t("Back to the atlas (Esc)"))}">← ${esc(t("Atlas"))}</button>
          <button type="button" class="gm-btn gm-srcbtn" data-act="sources" aria-expanded="false" aria-controls="gm-note">© OpenStreetMap · ${esc(t("Sources"))} ▾</button>
        </div>
        <p class="gm-note" id="gm-note"></p>
      </div>
      <button type="button" class="gm-btn gm-prompt" data-act="use" hidden></button>
      <button type="button" class="gm-btn gm-speed" data-act="ff" title="${esc(t("F: fast-forward on / off"))}" hidden></button>
      <div class="gm-card" role="dialog" aria-modal="false" hidden></div>
      <button type="button" class="gm-btn gm-chatbtn" data-act="chat" data-opens="game-chat" title="${esc(t("Chat (Enter)"))}" aria-label="${esc(t("Chat"))}">${ICON("M4.5 5.5h15v10h-9l-4.5 3.5v-3.5h-1.5z")}</button>
      <button type="button" class="gm-btn gm-fpbtn" data-act="fp" aria-pressed="false" title="${esc(t("First person"))}" aria-label="${esc(t("First person"))}">${ICON("M2.5 12s3.5-5.5 9.5-5.5 9.5 5.5 9.5 5.5-3.5 5.5-9.5 5.5S2.5 12 2.5 12zM12 9.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 1 0 0-5.2")}</button>
      <div class="gm-stick" aria-hidden="true"><div class="gm-knob"></div></div>
      <div class="gm-toast" role="status" aria-live="polite"></div>
      <button type="button" class="gm-credit" data-act="credits" aria-controls="gm-note" title="${esc(t("Sources"))}">© OpenStreetMap</button>
      <div class="gm-dialog" role="dialog" aria-modal="true" hidden></div>
      <div class="gm-loading" role="status">${esc(t("Building the city…"))}</div>`;
    document.body.appendChild(el);
    // the atlas under the layer: out of reach (Tab, a screen reader, a click during a trip's flight) until exit()
    this.inert = [...document.body.children].filter((n) => n !== el && !n.inert);
    for (const n of this.inert) n.inert = true;
    this.$ = (s) => el.querySelector(s);
    this.canvas = this.$(".gm-c");
    // a lost WebGL context, restored: the scene is built again (its own geometry keeps no CPU copy once uploaded,
    // world/materials.js geo); during a trip the page reloads (the save resumes in the scene)
    this.canvas.addEventListener("webglcontextrestored", () => {
      if (S !== this || !this.cityId || !this.world) return;
      if (this.busy()) location.reload(); else this.enter(this.cityId);
    });
    this.phone = !!(this.app.isMobile?.() || matchMedia("(pointer: coarse)").matches);
    el.classList.toggle("gm-touch", matchMedia("(pointer: coarse)").matches);
    this.fps = this.phone ? 30 : fpsGet(); this.inputT = -Infinity; // (fps: 30 | 60 | null = auto; frameMs below)
    this.applyView(store()?.getItem("vnciv-game-view") || "explore"); this.hidePeers = store()?.getItem("vnciv-game-peers") === "off"; // (the Display and Online tabs' choices: mode/settings.js)
    if (store()?.getItem("vnciv-game-showfps") === "1") this.showFps(true);
    this.bind();
    this.hooks("open"); // (features: G3 quests and events, features/play.js; G4b parties, features/party.js)
    // --- G5d: locals, traffic and vehicles (./live.js), culture topics (G5e), the travel journal (./journal.js) ---
    this.live = createLive(this);
    this.loadSound(); // (16 kB, so the speaker's click finds it ready and starts audio inside that click: iOS; a saved "on" still waits for a press)
    this.live.init(this.lookCode()); // (enter() swaps in the rigged figure once it has loaded; the player's own LOD0 first)
    this.hooks("live"); // (features: culture topics, the travel journal, playlife: features/culture.js, journal.js, life.js)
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
    await this.app.motion?.settled?.(); // (from a close map: what the cover let go is collected before the world's first big allocation)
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
      if (r?.body?.player) { this.signedIn(r.body.player, false); this.hooks("player"); } // (features/cloud.js: sync)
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
  /** Let the shown scene go (G5d: the country stream, the locals and the renderer outlive it: nothing re-created). */
  release() {
    this.live.drop(); this.stream?.root.removeFromParent(); this.stream?.attach(null); this.me?.removeFromParent(); this.me?.userData.dispose?.();
    if (this.look) { const st = this.look.state(); this.look.dispose(); this.lastLook = { state: () => st }; this.look = null; } // (its tier and probe carry over: attachLook prev; only the state, not the old scene)
    if (this.renderer && this.world?.renderer === this.renderer) keepPrograms(this.renderer);
    this.world?.dispose(!!this.renderer && this.world.renderer === this.renderer);
    for (const id of [...this.peers.keys()]) this.dropPeer(id);
    this.bubbles = []; this.world = null; this.C = null; this.near = null;
  }
  /** Keep the player's spot (resumed next time; no teleport). */
  keepPos() {
    if (!this.world || !this.cityId || this.ride || this.cruise) return; // (a trip under way: the last spot stands)
    // (local metres of the saved scene, also off the square: enter() resumes exactly there, logic.js posOk)
    if (this.save.city === this.cityId) this.gs.dispatch({ t: "pos", x: Math.round(this.px * 10) / 10, y: Math.round(this.py * 10) / 10, yaw: Math.round(this.yaw * 100) / 100 });
  }
  /** This page's URL with game=<id> in the hash (or without it). */
  url(id) { return location.pathname + location.search + L.withGame(location.hash, id); }
  /** The manifest's entry for a scene id. */
  entry(id) { return this.man?.cities.find((c) => c.id === id) || null; }
  /** Open scene id (G2's archive or the JSON served with the site, cities.js). → true when it is shown. */
  async enter(id, how = {}) { // how (G5d): {arrive: {x, y (map units), yaw}} the end of a trip; {car: kind} still riding
    this.hooks("entering", id); // (features/life.js: out of a building first)
    this.$(".gm-loading").hidden = !!this.world; // (G5d: only the first entry has a loading screen; later ones cross-fade)
    if (this.world) this.el.classList.add("gm-xfade");
    // phone (and the plain graphics tier): the old scene is let go before the new one loads and is built (never two
    // scenes in memory at once: the phone memory budget, tools/perf_heap.py), behind the faded-out canvas; a desktop keeps it to the cross-fade
    if ((this.phone || gfxGet() === "plain" || gfxGet() === "clean") && this.world) {
      this.release();
      await idleTurn(); // (idle time: V8 collects there)
      if (S !== this) return false;
    }
    const t0 = performance.now();
    let C;
    // the asset kit (assets.js: GLB models; core packs + the scene's landmarks) loads alongside; it never fails the scene.
    // G1.6: only the packs the first view is built from (houses, props, the tier-A models the build reads: assets.js
    // scenePlan) before it; the rest (assets.js LATE), the other tier-A models (world.js streams them nearest first),
    // the coarser LOD levels in view, the detail textures and the country layer after the first frame
    const kitA = import("./assets.js").then((A) => { A.setLite?.(liteStart(this.phone)); return A; });
    // the catalog's kinds (street trees, boats, animals, the sidewalk crowd) with the scene's data, so the build draws the
    // street trees as they stay (no swap after the first frame) and the start sees their crowns (one start, whatever the network: 8 s at most past the data)
    const life3d = import("./life3d.js"), kindsP = life3d.then((L) => L.prefetch()).catch(() => null);
    const lmReg = K.loadLandmarks().catch((e) => { console.warn("game: no landmarks", e); return null; });
    let late = [];
    const kit = Promise.all([kitA, lmReg, import("./landmarks.js")]).then(([A, reg, LM]) => A.scenePlan(id, LM.buildModels(reg?.landmarks.filter((r) => r.scene === id && r.tier !== "C") || [])))
      .then(async (p) => { late = p.late; return (await kitA).loadKit(p.first); }).catch((e) => console.warn("game: no asset kit", e));
    let look = null, sched = [null, null]; // (sched: the timetables: trains and ferries on them; offline = none)
    let coreRoads = null; // (the world core's OSM roads: lanes and widths for the drawn streets, plates and signs; none = class widths)
    try { [C, , look, sched, coreRoads] = await Promise.all([K.loadCity(id, { prefer: this.entry(id)?.fallback ? "json" : "archive" }), kit, K.loadLook(id), Promise.all([K.loadTransit().catch(() => null), K.loadTravel().catch(() => null)]), loadRoads(id, { base: new URL("data/core/roads/", document.baseURI).href })]); C = { ...C, look, coreRoads, lmRows: (await lmReg)?.landmarks.filter((r) => r.scene === id && r.tier !== "C") || [], statues: (await lmReg)?.landmarks.filter((r) => r.scene === id && r.tier === "C" && /^Tượng/i.test(r.name) && !/Bồ Câu|Bông lúa/i.test(r.name) && Number.isFinite(r.x)) /* (a figure: not the dove, not the rice ear) */ || [] }; } catch (err) { // the site's own copy first: one request, no archive round trips
      console.warn("game: scene", id, err);
      if (S !== this) return false;
      this.toast(t("This city could not load. Check the connection and try again."));
      this.$(".gm-loading").hidden = !!this.world;
      if (!this.world) this.failed(); // (a phone let the old scene go: the message stays, ← Atlas leaves)
      this.el.classList.remove("gm-xfade");
      return false;
    }
    // ?gpu=webgpu: the experimental WebGPU renderer (gpu.js; falls back to its WebGL 2 backend), measured, not the default
    const gpu = /[?&]gpu=webgpu\b/.test(location.search) ? await import("./gpu.js").catch((e) => { console.warn("game: no WebGPU path", e); return null; }) : null;
    if (S !== this) return false;
    if (S !== this) return false; // left while it loaded (Esc during a trip or the first load): no world, no socket
    this.addStamps(C);
    // G5d: the country stream, the locals and the renderer outlive the scene (nothing re-created, nothing pops)
    this.release();
    this.el.classList.remove("gm-intro");
    this.C = C; this.cityId = id;
    const lean = this.phone || gfxGet() === "plain" || gfxGet() === "clean", kinds = await Promise.race([Promise.all([life3d, kindsP]).then(([L, vm]) => L.kindsFor(C, vm, this.hourMs() ?? Date.now())).catch(() => null), new Promise((ok) => setTimeout(ok, 8000, null))]), built = await this.W.buildWorld(C, { lifeKinds: kinds, phone: this.phone, canvas: this.canvas, post: gfxGet() !== "plain" && gfxGet() !== "clean", gpu, stream: true, renderer: this.renderer, transit: sched[0], travel: sched[1], pause: lean ? idleTurn : null });
    if (S !== this) { built.dispose(!!this.renderer && built.renderer === this.renderer); return false; } // (left while it was built)
    this.world = built;
    // the look (look/shade.js): "real" or "clean" by the ⚙️ choice, the device's tier and the adaptive ladder
    this.look = this.LK.attachLook(this.world, { phone: this.phone, pref: gfxGet(), store: store(), prev: this.lastLook, onTier: (q) => import("./chars.js").then((c) => c.setCharQuality(q)).catch(() => {}) }); // (the people follow the tier)
    if (!gpu) this.renderer = this.world.renderer;
    if (!this.stream) this.stream = this.SM.createStream(this.world, { frame: C.map, scene: C, base: this.world.base, half: C.half_m, phone: this.phone, landmarks: K.loadLandmarks().catch(() => null), hour: this.fixedHour.bind(this), kick: this.kick.bind(this) }); // (bound methods: an arrow here would keep this scene's world alive in the stream's options)
    else { this.stream.setFrame(C.map, this.world.base, C.half_m, C); this.stream.attach(this.world); }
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
    [this.px, this.py] = L.freeSpot(st.x, st.y, this.world.block.hit, 1.5); this.camD = this.dist; this.camT = null; this.vel = [0, 0]; this.fresh = true; // (a spawn: 1.5 m clear of every wall, kept so until the first step)
    this.yaw = st.yaw; this.ph = this.face = this.yaw;
    this.live.onWorld(this.world, C);
    // the rigged figure as soon as the characters load (a failed load is tried again on the next scene, live.js init)
    this.live.init(this.lookCode()).then((ok) => { if (ok && S === this && this.C === C) { if (!finalFigure(this.me)) this.setLook(this.lookCode()); } });
    if (how.car) this.live.mountNew(how.car, this.me, this.px, this.py, Math.PI / 2 - this.yaw);
    if (this.guard && history.state?.gm) try { history.replaceState(history.state, "", this.url(id)); } catch { /* sandboxed */ }
    this.stateIdx = this.app.data.states.findIndex((s) => s.abbr === C.state_abbr);
    this.gs.dispatch({ t: "city", id }); this.keepPos();
    if (this.gs.dispatch({ t: "stamp", k: `city:${id}` })) this.toast(`🛂 ${t("Stamped: {place}", { place: this.cityName() })}`);
    this.hooks("entered", id); // (features/play.js: the travel leg of a trip, else a switch)
    this.$(".gm-city").textContent = this.cityName();
    this._occ = undefined; // the note line is rewritten: occupiedHere() adds the country layer's note again if needed
    this.$(".gm-note").innerHTML = (C.occupied_since ? `<b>${esc(this.occupiedNote())}</b> · ` : "") + esc(C.occupier_built ? t("Buildings: OpenStreetMap footprints, heights from OSM or the GHSL 100 m average, drawn as plain shapes.") : t("Buildings: OpenStreetMap footprints, heights from OSM or the GHSL 100 m average (pale = no height known). People, vehicles, boats and trains move for illustration, not real traffic.")) + ` © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> (ODbL) · GHSL (CC BY 4.0)${C.buildings_ms?.length || this.stream?.detail ? " · Microsoft Building Footprints (ODbL)" : ""}${C.buildings_ms?.length || this.stream?.detail ? ` · Google Open Buildings (ODbL) · ${esc(t("Street trees, lamps, poles and shop signs: OpenStreetMap where mapped, elsewhere placed by rule for illustration."))}` : ""}${this.stream?.detail?.stats?.sources?.includes("mapillary_points") ? ' · <a href="https://www.mapillary.com" target="_blank" rel="noopener">Mapillary</a> (CC BY-SA 4.0)' : ""}`; // (C14: the street tiles draw them off the square; osmfull: their gap fill and things)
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
    this.hooks("shown", C); // (features/myphotos.js)
    this.room?.close(); this.room = null;
    this.connect();
    this.kick();
    const w = this.world; // after the first frame: the late packs, textures, the country layer
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (this.world !== w) return;
      if (this.phone || gfxGet() === "plain" || gfxGet() === "clean") w.uploadAll?.(); // (then the scene's CPU arrays go)
      w.late(); // (boats only where the scene has rivers: world.js puts them on C.rivers, nowhere else)
      kitA.then((A) => A.loadKit(late.filter((p) => p !== "boats" || C.rivers?.length))).then(() => { if (this.world === w) { w.kitLife(); this.kick(); } }).catch((e) => console.warn("game: late kit", e));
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
      const a = b.dataset.act;
      if (a && a !== "settings" && b.closest(".gm-actions")) this.panel(false); // (a folded button: the panel makes way for what it opens)
      if (a === "exit") this.exit();
      else if (a === "passport") this.passport();
      else if (a === "travel") this.travelDialog();
      else if (a === "journal") this.notebook();
      else if (a === "ff" && this.cruise) { this.cruise.c.ff = !this.cruise.c.ff; this.toast(this.cruise.c.ff ? t("Fast-forward on") : t("Fast-forward off: real speed")); }
      else if (a === "char") this.charDialog(false);
      else if (a === "account") this.accountDialog();
      else if (a === "sound") this.toggleSound();
      else if (a === "settings") this.panel();
      else if (a === "use") this.use();
      else if (a === "fp") this.firstPerson();
      else if (a === "credits") { this.panel(true); this.$(".gm-note").classList.add("gm-open"); this.$(".gm-srcbtn").setAttribute("aria-expanded", "true"); this.$(".gm-note").scrollIntoView({ block: "nearest" }); } // (the view's corner credit: the full sources in ⚙️)
      else if (a === "sources") { const n = this.$(".gm-note"), on = n.classList.toggle("gm-open"); this.$(".gm-srcbtn").setAttribute("aria-expanded", String(on)); } // (a phone: the sources one tap away, not over the joystick)
      else if (a === "close-card") this.closeCard();
      else if (a === "close-dialog") this.closeDialog();
      else this.answer("act", a); // (a feature's button: features/*.js act)
    });
    this.onKey = (e) => {
      if (S !== this) return;
      // (a capture listener: the atlas's own shortcuts, "/", "?", WASD panning, L, never see a key; Esc goes on to its stack)
      if (e.key !== "Escape") e.stopPropagation();
      if (this.el.classList.contains("gm-away") || this.riding || this.arriving) return; // (a trip under way or arriving: no second trip, no dialogs)
      if (this.capture && e.type === "keydown") return this.capture(e); // (the Controls tab waits for a new key: mode/settings.js)
      const typing = e.target.closest?.("input, select, textarea"), k = e.key.toLowerCase(), en = entryOf(k); // (keys.js: the player's bindings)
      if (e.type === "keydown" && !typing && !this.dialogOpen()) {
        this.inputT = performance.now(); // (any game key is input: a fun toy's key claimed below too, not only the walk's)
        // (Enter opens the chat: features/chat.js; use is E, keys.js)
        // a feature's own key hook first (features/*.js key): it claims a key only while it needs it, e.g. tag's Y / N on its
        // challenge card, which a bound key's action (the HUD's Y, north-up) would otherwise take (#116's tag regress)
        if (this.answer("key", k)) return;
        if (en?.run) { if (!e.repeat) en.run(this); e.preventDefault(); return; }
      }
      if (typing) return;
      const code = MOVE[en?.action] || { arrowup: "f", arrowdown: "b", arrowleft: "l", arrowright: "r" }[k];
      if (!code) return;
      if (code !== "run" && e.target.closest?.("button") && e.target !== this.canvas) return;
      this.inputT = performance.now();
      if (e.type === "keydown") this.keys.add(code); else this.keys.delete(code);
      if (code !== "run") e.preventDefault();
      this.kick();
    };
    addEventListener("keydown", this.onKey, true);
    addEventListener("keyup", this.onKey, true);
    this.onBlur = () => { this.looked = false; this.keys.clear(); this.stop(); };
    this.onFocus = () => { this.looked = true; this.kick(); };
    this.onVis = () => { if (document.hidden) { this.stop(); this.keepPos(); this.hooks("hidden"); } else this.kick(); }; // (a closed tab resumes where it stood)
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
      this.inputT = performance.now();
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()], d0 = Math.hypot(a[0] - b[0], a[1] - b[1]);
        ptrs.set(e.pointerId, [e.clientX, e.clientY]);
        const [c, d] = [...ptrs.values()], d1 = Math.hypot(c[0] - d[0], c[1] - d[1]);
        if (pinch) this.dist = Math.max(2.5, Math.min(80, this.dist * (d0 / Math.max(1, d1))));
        pinch = 1;
      } else {
        this.yaw += (e.clientX - p[0]) * 0.006;
        this.pitch = Math.max(this.fp ? -1.1 : 0.02, Math.min(1.45, this.pitch + (e.clientY - p[1]) * 0.004)); // (first person: up to 73° up)
        this.orbitT = performance.now() / 1000; // (the view stays where it was turned: no swing back while dragging or soon after)
        ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      }
      this.kick();
    });
    const up = (e) => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = 0; };
    this.canvas.addEventListener("pointerup", up);
    this.canvas.addEventListener("pointercancel", up);
    this.canvas.addEventListener("wheel", (e) => { e.preventDefault(); this.inputT = performance.now(); this.dist = Math.max(2.5, Math.min(80, this.dist * Math.exp(e.deltaY * 0.001))); this.kick(); }, { passive: false });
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
  /** The frame gap: the saved choice (30 / 60), phones 30; else 60 while the player gives input (a key held, the stick,
   *  a drag, the wheel or any game key in the last IDLE_MS), rides / drives or is off the ground (fun mode: S.air), and always
   *  while fun mode is on (as a phone: acceptance 2026-12-08, the reference draws 60 at rest too); 30 once idle. The settings' choice sets it. */
  get frameMs() {
    if (this.fps) return 1000 / this.fps;
    const busy = this.fun?.s.on || this.keys?.size || this.stickIn?.[0] || this.stickIn?.[1] || this.ride || this.cruise || this.air || Math.abs(this.live?.car?.st.v || 0) > 0.5
      || performance.now() - this.inputT < IDLE_MS;
    return busy ? 1000 / 60 : 1000 / 30;
  }
  set frameMs(ms) { this.fps = ms ? Math.round(1000 / ms) : null; }
  frame(ts) {
    this.raf = 0;
    if (S !== this || !(this.world || this.pv)) return;
    if (ts - this.last >= this.frameMs - 2) {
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
    if (this.inside) return this.inside.update(dt); // (playlife: inside a building, its room replaces the city)
    const k = this.keys;
    const ix = (k.has("r") ? 1 : 0) - (k.has("l") ? 1 : 0) + this.stickIn[0], iy = (k.has("f") ? 1 : 0) - (k.has("b") ? 1 : 0) + this.stickIn[1];
    const run = k.has("run") || Math.hypot(...this.stickIn) > 0.95;
    const orb = (k.has("or") ? 1 : 0) - (k.has("ol") ? 1 : 0); // (the turn keys, Z / G by default: orbit the view round the player, as a drag does)
    if (orb) { this.yaw += orb * dt * 1.8; this.orbitT = ts; }
    const follow = !(ts - (this.orbitT ?? -Infinity) < 4); // (the camera comes round behind on its own only 4 s after the last look-around)
    const car = this.live.car;
    let s = null, g, moved = 0;
    const F = this.fun, pace = this.swim ? SWIM : F?.s.on && F.s.toys.charge && F.held.has("charge") && !F.b?.air ? F.m.CHARGE_PACE : paceOf(lookChar(this.lookCode()).id, !!F?.s.on), fx0 = this.px, fy0 = this.py; // (fun mode: the 12 m/s run; in the water: the swim)
    if (this.cruise || car) this.vel[0] = this.vel[1] = 0;
    if (this.cruise) g = this.cruiseStep(dt);
    else if (car) { // G5d: driving (drive/vehicle.js): forward / back = gas / brake then reverse, left / right = steer
      if (!this.arriving) for (const e of this.live.drive(dt, touchInput({ stickX: ix, gas: Math.max(0, iy), brake: Math.max(0, -iy), honk: k.has("honk"), boost: k.has("run") }))) if (e.type === "honk") this.bubble("me", "📯");
      this.px = car.st.x; this.py = car.st.y; this.ph = this.face = toYaw(car.st.h);
      if (follow && Math.abs(car.st.v) > 2) this.yaw += wrapA(this.ph - this.yaw) * Math.min(1, dt * 3); // the camera swings in behind (~0.3 s), unless the player is looking around
      g = this.world.surface(this.px, this.py);
      this.speedHud(car.st);
    } else {
      let sp = pace[run ? 1 : 0];
      const cy = this.carry; // (fun mode: a landing faster than the walk carries its speed on while the walk is held; features/fun.js, fun.js carried)
      if (cy) { cy.t += dt; const v = (ix || iy) && !this.swim ? this.fun?.m.carried(cy, sp) ?? 0 : 0; if (v > sp) sp = v; else this.carry = null; }
      // a stop (no key, still moving): the deceleration ends in step with the feet (live.js stopTau: the body comes to rest
      // as the gait reaches its next feet-under-the-body phase), not mid-stride with a foot to slide back under it
      const v0 = Math.hypot(this.vel[0], this.vel[1]);
      if (ix || iy || v0 < 0.3 || this.swim) this.stopTau = null; else this.stopTau ??= this.me.userData.stopTau?.(v0) ?? null;
      if (!this.arriving) s = L.glide(this.px, this.py, this.vel, [ix, iy], this.yaw, sp, dt, this.stream?.detail ? Infinity : this.C.half_m, this.swim ? SWIM_TAU : this.stopTau ?? undefined); // (C14: on past the square, on the street tiles and the country layer's ground; inertia: logic.js glide; the water's drag: slower)
      if (follow && s && iy > 0 && ix) this.yaw += wrapA(s[2] - this.yaw) * Math.min(1, dt * 2); // forward + a side: the view turns with the walk (keys alone can steer), unless the player is looking around
      const fg = this.answer("move", dt, s); // (fun mode, features/fun.js: a jump, a roof; it moved the player)
      if (fg !== undefined) g = fg;
      else if (s) { // buildings block the way: slide along a wall, or stop (and still turn)
        const W = this.world, own = W.occupant?.(this.px, this.py, 0.4); // (never through a thing; out of one it stands in)
        const fx = this.px, fy = this.py;
        [this.px, this.py] = L.slide(this.px, this.py, s[0], s[1], W.solid ? (x, y, r) => W.solid(x, y, r, own, null, fx, fy, true) : W.block.hit); // (water is no wall: the player swims)
        this.ph = s[2]; this.fresh = false;
      } else if ((this.inT = (this.inT || 0) + dt) > 0.5) { // standing still: inside a footprint, or a spawn the street tiles drew walls around? out to the nearest free spot
        this.inT = 0;
        const r = this.fresh ? 1.5 : 0.3;
        const hit = this.fresh ? this.world.block.hit : this.world.block.built; // (a spawn clear of the water too; later the water is swum, never a wall to be pushed out of)
        if (hit(this.px, this.py, r)) [this.px, this.py] = L.freeSpot(this.px, this.py, hit, r);
      }
      if (fg === undefined) g = this.world.surface(this.px, this.py);
      // swimming (the reference's: the feet SWIM_D under the surface, the head just above it): the body eases down into
      // the water and up out of it at the shore (SWIM_EASE), never a jump; fun mode's air ends on the water as on the ground
      const wl = fg === undefined ? this.world.water?.(this.px, this.py) ?? null : null;
      if (wl != null) this.wl = wl;
      this.swim = wl != null;
      this.sink = (this.sink || 0) + ((this.swim ? 1 : 0) - (this.sink || 0)) * (1 - Math.exp(-dt / SWIM_EASE));
      if (this.sink < 1e-3) this.sink = 0; else g += (this.wl - SWIM_D - g) * this.sink;
      moved = dt > 0 ? Math.hypot(this.px - fx0, this.py - fy0) / dt : 0; // (against a wall: the feet stop with the body)
      this.me.position.set(this.px, g, -this.py);
      this.face = L.turnFace(this.face ?? this.ph, this.ph, pace[run ? 1 : 0], dt); // (the figure turns toward the heading at a capped rate)
      this.me.rotation.y = Math.PI - this.face;
      this.speedHud(null);
    }
    const wc = this.welcome; // the welcome card goes once the player is off: a toy in the air or 15 m walked (the reference's play starts with no card)
    if (wc && (this.air || Math.hypot(this.px - wc.x, this.py - wc.y) > 15)) { this.welcome = null; const c = this.$(".gm-card"); if (!c.hidden && c.innerHTML === wc.html && !c.matches(":hover, :focus-within")) c.hidden = true; }
    const pose = car || this.cruise ? null : this.sink > 0.5 ? "swim" : this.pose || null; // (fun mode's air poses: features/fun.js; the swim)
    // (the gait strides at the speed along the figure's facing, backwards while it still faces away in a 180° turn: the
    // stance foot stays planted; striding on at the body's speed slid it 1.85 m over a walking 180°)
    this.me.userData.anim?.(dt, Math.min(1, moved / pace[run ? 1 : 0]), run, { v: car || this.cruise ? 0 : moved * Math.cos((this.face ?? this.ph) - this.ph), pose, rate: pose === "swim" ? SWIM[0] : 0, crouch: pose ? 0 : this.crouch || 0, wall: this.wallSide || 0 });
    this.hooks("frame", dt); // (features/hud.js: the minimap)
    const clock = (Date.now() / 1000) % 86400; // shared clock: every screen shows the same traffic
    this.world.tick(clock);
    this.live.frame(dt, clock, this.world.camera.position);
    const [mx, my] = L.toMap(this.C, this.px, this.py); // G5d: the country layer streams around the player, everywhere
    this.stream.update(mx, my, this.cruise?.c.state.factor > 20 ? "fast" : "walk");
    this.occupiedHere(mx, my);
    // peers: ease toward their last position
    for (const p of this.peers.values()) {
      if (!p.g) continue;
      p.cx += (p.x - p.cx) * Math.min(1, dt * 6); p.cy += (p.y - p.cy) * Math.min(1, dt * 6);
      const pg = this.world.surface(p.cx, p.cy);
      p.g.position.set(p.cx, pg, -p.cy); p.g.rotation.y = Math.PI - p.r;
      p.g.userData.anim?.(dt, Math.hypot(p.x - p.cx, p.y - p.cy) > 0.3 ? 1 : 0, Math.hypot(p.x - p.cx, p.y - p.cy) > 3);
      p.lab.position.set(p.cx, pg + (p.g.userData.top ?? TOP) + GAP_M, -p.cy);
      p.g.visible = p.lab.visible = !this.hidePeers && Date.now() - p.seen < 20000 && Math.hypot(p.cx - this.px, p.cy - this.py) < 450;
    }
    this.bubbles = this.bubbles.filter((b) => {
      if (Date.now() > b.until) { this.world.scene.remove(b.s); b.s.material.map.dispose(); b.s.material.dispose(); return false; }
      const who = b.id === "me" ? { cx: this.px, cy: this.py } : this.peers.get(b.id);
      if (who) b.s.position.set(who.cx, this.world.ground(who.cx, who.cy) + ((b.id === "me" ? this.me : who.g)?.userData.top ?? TOP) + GAP_M, -who.cy);
      return true;
    });
    // camera: third person behind the player; the arm stops short of the first building volume on it (scene blocks
    // and the street tiles' buildings), so the camera is never inside or behind a wall (no persistent dither: the
    // see-through hole is off, world/materials.js HOLE)
    const fp = this.fp && !car && !this.cruise; // first person (I, mode/settings.js firstPerson): on foot only
    this.me.visible = !fp;
    if (fp) { // the eye at the head, looking along the view's heading; a drag up or down tilts it (pitch, from the arm's rest)
      const e = g + EYE, d = Math.max(-1.3, Math.min(1.3, this.pitch - L.CAM.pitch)), sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
      this.camT = null; this.camF = 1; this.camD = 8; // (the post chain's focus: the street a few steps ahead sharp)
      this.world.camera.position.set(this.px, e, -this.py);
      this.world.camera.lookAt(this.px + sy * Math.cos(d), e - Math.sin(d), -(this.py + cy * Math.cos(d)));
    } else {
      const B = this.world.block, sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), ty = g + L.CAM.aim;
      // over a shoulder (O, mode/settings.js swapShoulder): the rig moves SHOULDER m to the player's right or left, short of a wall
      const so = (this.shoulder || 0) * SHOULDER, sh = so ? B.ray(this.px, this.py, L.CAM.aim + (this.funZ || 0), this.px + cy * so, this.py - sy * so, L.CAM.aim + (this.funZ || 0)) : 0;
      const tx = this.px + cy * so * sh, py = this.py - sy * so * sh, tz = -py;
      // trailing follow (logic.js CAM_LAG): the boom hangs from a pivot that eases after the player, so a run pulls the view
      // out a little and a turn swings it round; a jump (a spawn, a trip, getting on a vehicle far off) snaps it
      const P = (this.camT ||= [tx, py, ty]);
      if (!(dt > 0) || Math.hypot(P[0] - tx, P[1] - py, P[2] - ty) > 25) P.splice(0, 3, tx, py, ty);
      else { const k = 1 - Math.exp(-dt / L.CAM_LAG); P[0] += (tx - P[0]) * k; P[1] += (py - P[1]) * k; P[2] += (ty - P[2]) * k; }
      const lx = P[0] - tx, ly = P[1] - py, lz = P[2] - ty;
      let want = car ? Math.max(this.dist, VKINDS[car.st.kind].bike ? 6 : 9) : this.dist * (1 - (1 - SWIM_CAM) * (this.sink || 0)), pit = this.pitch, arm = 1, len = want;
      let ex = 0, ey = 0, ez = 0;
      const hz = this.funZ || 0; // (fun mode: on a roof or in the air, the arm starts at the head)
      const cast = (p) => {
        const c = Math.cos(p) * want;
        ex = lx - sy * c; ey = ly - cy * c; ez = lz + Math.sin(p) * want; len = Math.hypot(ex, ey, ez);
        arm = B.ray(tx, py, L.CAM.aim + hz, tx + ex, py + ey, L.CAM.aim + hz + ez);
        return arm * len >= Math.min(len, 6);
      };
      // a wall right behind: the arm rises over the roofs (a steeper look) before it shortens: the least rise that clears
      // (0.05 rad steps, then halved 4 times: a rise that follows the wall's edge smoothly, not in 0.7 m steps); it rises at
      // once and settles back gently (~0.25 s), so an edge at the arm's tip no longer flips it each frame
      while (!cast(pit) && pit < 1.35) pit = Math.min(1.35, pit + 0.05);
      if (pit > this.pitch && pit < 1.35) {
        let lo = Math.max(this.pitch, pit - 0.05);
        for (let i = 0; i < 4; i++) { const m = (lo + pit) / 2; if (cast(m)) pit = m; else lo = m; }
        cast(pit);
      }
      const up = pit - this.pitch, u0 = this.camUp ?? up; // (the rise over the player's own pitch: a drag still turns at once)
      this.camUp = up >= u0 || !(dt > 0) ? up : u0 + (up - u0) * Math.min(1, dt * 4);
      if (this.camUp !== up) cast(this.pitch + this.camUp);
      const f = arm < 1 ? Math.max(1.2, len * arm - 0.6) / len : 1; // (the share of the arm left clear of the walls)
      const f0 = this.camF ?? f; this.camF = f < f0 ? f : f0 + (f - f0) * Math.min(1, dt * 4); // (in at once, out gently)
      this.camD = len * this.camF;
      this.world.camera.position.set(tx + ex * this.camF, ty + ez * this.camF, tz - ey * this.camF);
      this.world.camera.lookAt(tx, ty, tz);
    }
    // the field of view widens a little with speed: +2° running, up to +8° at a vehicle's speed
    const sp = car ? Math.abs(car.st.v) : moved, fovT = this.fov + (car ? 8 * Math.min(1, sp / 12) : sp > pace[0] + 0.5 ? 2 : 0);
    const cam = this.world.camera, fv = cam.fov + (fovT - cam.fov) * (dt > 0 ? 1 - Math.exp(-dt / 0.3) : 1);
    if (Math.abs(fv - cam.fov) > 0.01) { cam.fov = fv; cam.updateProjectionMatrix(); }
    const hs = this.C.half_m;
    if (Math.abs(this.px) < hs && Math.abs(this.py) < hs) this.world.view(this.px, this.py, g); else this.world.follow(this.px, this.py, g); // (out on the road: no re-planning)
    // what is near: a prompt; landmarks within reach stamp the passport
    if (!this.cruise && ts - this.nearT > 0.25) { this.nearT = ts; this.checkNear(clock); }
    if (!this.cruise) this.sendPos();
  }
  render() { if (this.inside) return this.inside.draw(); if (this.world) { this.clearTop(); this.world.draw(this.camD ?? this.dist); } }
  resize() {
    if (!this.world) return;
    this.world.resize(innerWidth, innerHeight);
    if (!this.topRO) { // the top bar's height changes with its chips and on phones (wrapped rows): follow it
      const bar = this.$(".gm-top"), set = () => { this.topPx = bar.getBoundingClientRect().bottom + 4; this.el.style.setProperty("--gm-top", `${Math.round(this.topPx)}px`); }; // (G4b hook: --gm-top, the card stays under the banners)
      this.topRO = new ResizeObserver(set); this.topRO.observe(bar); set();
    }
  }
  /** Labels never sit under the top bar (phones): one whose top would be under it hangs lower from its point (the
   * places' labels, other players' name plates and the chat bubbles). */
  clearTop() {
    const cam = this.world.camera, H = innerHeight, v = this.tmpV ||= cam.position.clone(), c = cam.position, now = performance.now();
    const px = cam.projectionMatrix.elements[5] * H / 2; // a sprite's px per unit of scale (sizeAttenuation off)
    const box = (s) => { const x = (v.x + 1) / 2 * innerWidth, y = (1 - v.y) / 2 * H, w = s.scale.x * px / 2, h = s.scale.y * px; return [x - w, y - (1 - s.center.y) * h, x + w, y + s.center.y * h, y, h]; };
    const hang = (s, c0) => { // c0: its own anchor (sprite center.y) when there is room → its box on screen
      v.copy(s.position).project(cam);
      const y = (1 - v.y) / 2 * H, h = s.scale.y * px;
      s.center.y = Math.min(3, Math.max(c0, 1 - (y - this.topPx) / h)); // anchor nearer its top: the label hangs below the point
      return box(s);
    };
    // other players' plates, then the chat bubbles: a bubble on a plate or an earlier bubble moves above it (below it
    // when above would be under the top bar)
    const put = [];
    for (const p of this.peers.values()) if (p.lab.visible) put.push(hang(p.lab, 0));
    for (const b of this.bubbles) {
      let r = hang(b.s, b.c0);
      for (let i = 0, o; i < 4 && (o = put.find((q) => Math.min(q[2], r[2]) - Math.max(q[0], r[0]) > 0 && Math.min(q[3], r[3]) - Math.max(q[1], r[1]) > 0)); i++) {
        const [y, h] = [r[4], r[5]], up = (o[1] - 4 - y) / h;
        b.s.center.y = y - (1 - up) * h >= this.topPx ? up : 1 - (y - o[3] - 4) / h;
        r = box(b.s);
      }
      put.push(r);
    }
    if (!(now - this.crownT < 500)) { this.crownT = now; this.crowns = this.world.crowns(c.x, -c.z, 40).filter((k) => Math.hypot(k[0] - c.x, k[1] - c.y, k[2] + c.z) < 15 + k[3]).map(([x, y, n, r]) => [x, y, -n, r]); } // (flora.js's crowns within 15 m of the camera, in three's axes)
    for (const it of this.world.items) {
      const s = it.lab;
      if (!s?.visible) continue;
      s.material.opacity = this.crowns.some((k) => rayHits(c, s.position, k)) ? 0 : 1; // (a near crown in front: the label goes, as regress 210 measures crowns)
      hang(s, 0.5);
    }
  }
  /** C12 ambient sound (sound.js, loaded as the mode opens; CC0 recordings with a synthesised fallback, off by default, starts only after a gesture). */
  loadSound() { // (one promise: a click before the module arrived must not make a second, never-disposed mixer)
    return this.sndP ||= import("./sound.js").then((m) => {
      if (S !== this) return null;
      this.snd = m.createSound({ state: () => this.soundState(), onChange: () => this.soundBtn() });
      this.soundBtn();
      return this.snd;
    }).catch((err) => { console.warn("game: sound.js", err); return null; });
  }
  soundState() {
    if (!this.C) return null;
    const car = this.live?.car, r = this.ride;
    const vehicle = r ? (r.mode === "road" ? "car" : r.mode) : car ? (VKINDS[car.st.kind].bike ? "bike" : "car") : "walk";
    const hour = this.hour ?? vnHour(clockNow());
    return { C: this.C, x: this.px, y: this.py, hour, vehicle, speed: car ? Math.abs(car.st.v) : r ? 25 : 0 };
  }
  soundBtn() { const b = this.$("[data-act=sound]"), on = !!this.snd?.live; if (b) { b.textContent = on ? "🔊" : "🔇"; b.setAttribute("aria-pressed", String(on)); } }
  toggleSound() {
    const go = (s) => s && this.toast(s.toggle() ? t("Ambient sound on") : t("Ambient sound off"));
    return this.snd ? go(this.snd) : this.loadSound().then(go); // (synchronous once loaded: the click is the gesture)
  }
  /** The graphics choice (look/shade.js): "auto", "real" or "clean" (old "plain" / "fx" mapped onto it). */
  gfxPref() { const g = gfxGet(); return g === "plain" ? "clean" : g === "fx" ? "auto" : g; }
  /** Set the graphics choice, kept in this browser (the Display tab, mode/settings.js). */
  setGfx(v) {
    try { localStorage.setItem(GFX, v); } catch { /* private mode: this session only */ }
    if (this.look) this.look.set(v); else this.world?.setPost(v !== "clean");
    this.resize(); this.render();
  }
  volSaved() { return volSaved(); }
  /** The world clock at this scene (core/clock.js worldAt, the same as the 2D atlas): the live GFS rain and cloud on
   *  the sky, the month's rice stage on the country's paddies (living.json crop calendar). */
  async applyClock(now) {
    const docs = await loadClockDocs({ base: new URL("data/", document.baseURI).href }), C = this.C;
    if (S !== this || !this.world || !C?.origin) return;
    const w = worldAt(now, C.origin, docs);
    this.clock = w;
    const wx = freshWeather(w.weather); // missing or stale (core/clock.js): the neutral sky, no rain
    this.world.setWeather({ rain: this.rainFix ?? (wx ? rainLevel(wx.mm) : 0), cloud: wx?.cloud ?? 0 });
    if (w.rice) { this.stream?.setColors?.({ 2: STAGE_COLOR[w.rice.stage] }); this.stream?.setStage?.(w.rice.stage); }
    this.world.renderer.setClearColor(this.world.scene.background);
  }
  /** The fixed hour, or null (the clock). */
  fixedHour() { return this.hour; }
  /** Fix the hour (0–24, Vietnam time) instead of the clock; null = the clock again. */
  setHour(h) { this.hour = h == null ? null : +h; if (this.world) { this.setDay(); this.live?.life?.rekind?.(this.hourMs()); } }
  /** The time the scene's life follows: now, or today at the fixed hour (Vietnam time). */
  hourMs() { const now = Date.now(); return this.hour == null ? null : now - ((now + VN_MS) % 864e5) + this.hour * 3.6e6; }
  setDay() {
    if (!this.world) return; // (between two scenes on a phone)
    const now = clockNow(), hour = this.hour ?? vnHour(now); // Vietnam time (core/clock.js)
    this.world.setDay(hour);
    this.applyClock(now);
    this.world.renderer.setClearColor(this.world.scene.background);
    clearTimeout(this.dayT);
    this.dayT = setTimeout(() => S && this.setDay(), 60e3);
  }

  // --- interacting ------------------------------------------------------------------------------------------------------
  checkNear(now) {
    if (!this.world) return;
    let best = null, bd = Infinity;
    for (const it of this.world.items) {
      const d = Math.hypot(it.x - this.px, it.y - this.py);
      if (it.lab) it.lab.visible = d < (it.kind === "landmark" ? 260 : 160); // only what is near: no wall of names on the skyline
      if (d < it.r && d < bd) { best = it; bd = d; }
      if (it.kind === "landmark" && d < it.r && it.data.stamp && this.gs.dispatch({ t: "stamp", k: `ps:${it.data.stamp.stamp}` })) {
        this.toast(`🛂 ${t("Stamped: {place}", { place: it.data.stamp.short || it.data.stamp.name })}`);
      } else if (it.kind === "landmark" && d < it.r && !it.data.stamp && this.gs.dispatch({ t: "stamp", k: `lm:${this.cityId}:${it.data.name}` })) {
        this.toast(`🛂 ${t("Stamped: {place}", { place: it.data.name })}`);
      }
    }
    // G5d: on a vehicle E gets off; on foot a parked motorbike or car within 3 m can be ridden
    for (const f of registered("feature")) if (f.near) best = f.near(this, best); // (features/life.js: a door, else a seasonal activity)
    if (this.live.car) best = { kind: "getoff" };
    else if (!best) { const p = this.live.nearVehicle(this.px, this.py); if (p) best = { kind: "vehicle", p, x: p.x, y: p.y }; }
    if (!best) best = L.nearest(this.world.walkers(now), this.px, this.py, 4);
    if (!best) best = this.answer("offer") || null; // (nothing near: a feature's standing offer, features/bike.js B)
    if (this.air) best = null; // (fun mode's jump, glider, swing or wall run: no prompt, and E does nothing, until the feet are down)
    if (best !== this.near && !(best && this.near && best.kind === this.near.kind && (best.kind === "local" || best.kind === "getoff" || best.kind === "callbike" || best.p === this.near.p))) {
      this.near = best;
      const pr = this.$(".gm-prompt");
      pr.hidden = !best;
      if (best) {
        const what = best.prompt ? best.prompt : best.kind === "occupied" ? this.occupiedNote(best.data.since) : best.kind === "landmark" ? t("Look: {name}", { name: best.data.name }) : best.kind === "market" ? t("Visit the market") : best.kind === "station" ? t("Station: {name}", { name: best.data.name })
          : best.kind === "vehicle" ? (best.p.kind === "bicycle" ? t("Get on the bicycle") : VKINDS[best.p.kind].bike ? t("Ride the motorbike") : t("Drive the car")) : best.kind === "getoff" ? t("Get off (stop first)") : t("Talk to a local");
        pr.innerHTML = best.kind === "occupied" ? esc(what) : `<kbd>${esc(keyName(keyOf(best.key || "use")))}</kbd> ${esc(what)}`; // (the note: nothing to do)
      }
    } else if (best) this.near = best;
  }
  async lines(who) {
    const npc = await import("../npc/lines.js");
    const D = { states: this.app.data.states, raw: this.app.w.raw, grid: this.app.w.grid, sources: this.app.data.sources };
    const c = vnParts(clockNow());
    return this.stateIdx >= 0 ? npc.personLines(D, this.stateIdx, who, c.m, c.y) : [];
  }
  async use() {
    const it = this.near;
    if (!it || this.busy() || this.air) return;
    if (it.use) return it.use(); // (playlife items)
    if (it.kind === "occupied") { this.toast(this.occupiedNote(it.data.since)); return; }
    if (it.kind === "getoff") { // G5d: only when (nearly) stopped; the vehicle stays parked there
      const out = this.live.getOff(this.me);
      if (!out) { this.toast(t("Stop first (S or ↓), then press E to get off.")); return; }
      this.px = out.x; this.py = out.y; this.ph = this.face = out.yaw; this.near = null; this.checkNear(0); return;
    }
    if (it.kind === "vehicle") {
      if (this.live.getOn(it.p, this.me)) { this.near = null; this.checkNear(0); this.toast(this.el.classList.contains("gm-touch") ? t("Joystick up to go, down to brake, sideways to steer; E to get off.") : t("W or ↑ to go, S or ↓ to brake, A / D to steer, H to honk; E to get off.")); }
      else this.toast(t("The vehicles could not load. Check the connection and try again."));
      return;
    }
    if (it.kind === "local" && this.live.talking?.i !== it.i) { // G5b: the local's persona and dialogue (G5e culture topics), the local stops and talks
      const D = { states: this.app.data.states, raw: this.app.w.raw, grid: this.app.w.grid, sources: this.app.data.sources };
      const p = await this.live.talkTo(it, { D, onAction: (a) => this.npcAction(a) }).catch((e) => { console.warn("game: talk", e); return null; });
      if (p) { this.closeCard(); this.hooks("met", p); return; }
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
    this.hooks("used", it); // (features: party.js the guide's next stop, ask.js "Hỏi thêm")
  }
  /** A dialogue follow-up: note it in the travel journal (G5e). */
  npcAction(a) {
    this.hooks("npcAction", a); // (features/journal.js)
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
      ...(this.C.occupied_since ? [{ text: this.occupiedNote(), src: null }] : []),
      { text: t("{p}: population {n} ({y}), {d} people per km².", { p: st.name, n: int(st.population), y, d: int(st.density) }), src: { label: t("NSO Statistical Yearbook, {y}", { y }), url: "https://www.nso.gov.vn/" } },
      { text: t("This square: {b} buildings, {r} road pieces, {m} markets and {l} landmarks from OpenStreetMap.", { b: int(this.C.buildings.length), r: int(this.C.roads.length), m: int(this.C.markets.length), l: int(this.C.landmarks.filter((l) => l.from !== "passport").length) }), src: { label: "OpenStreetMap", url: "https://www.openstreetmap.org/copyright" } },
      ...((this.world?.stats.msKept ?? this.C.buildings_ms?.length) ? [{ text: t("Plus {n} building footprints from Microsoft where OpenStreetMap has none.", { n: int(this.world?.stats.msKept ?? this.C.buildings_ms.length) }), src: { label: "Microsoft Building Footprints (ODbL)", url: "https://github.com/microsoft/GlobalMLBuildingFootprints" } }] : []),
      // (occupier_built, Hoàng Sa: plain shapes only, no facades, signs, poles or lamps)
      { text: this.C.occupier_built ? t("The buildings are drawn as plain shapes from footprint and height, not mapped one by one.") : t("Facades, roofs, signs, trees, poles and lamps are drawn in one style from footprint and height, not mapped one by one."), src: null },
      { text: this.el.classList.contains("gm-touch") ? t("Walk with the round joystick (push it to the edge to run), drag to look, pinch to zoom, tap the button that appears near a place to interact, ← Atlas or Back to go back.")
        : t("Walk with WASD or the arrow keys (Shift runs), drag or {l} / {r} to look around, {v} to look ahead again, {e} to interact, Esc to go back to the atlas.", Object.fromEntries([["l", "orbitL"], ["r", "orbitR"], ["v", "behind"], ["e", "use"]].map(([n, a]) => [n, keyName(keyOf(a))]))), src: null },
    ], this.phone || this.el.classList.contains("gm-touch")); // (on a phone: compact, one tap to read)
    // the welcome goes by itself after 12 s (owner 2026-12-06), unless the player is reading it (pointer or focus on it)
    const c = this.$(".gm-card"), html = c.innerHTML;
    this.welcome = { x: this.px, y: this.py, html }; // (and once the player is off: in the air or 15 m on; update())
    clearTimeout(this.cardT);
    const gone = () => { if (c.hidden || c.innerHTML !== html) return; if (c.matches(":hover, :focus-within")) this.cardT = setTimeout(gone, 4000); else c.hidden = true; };
    this.cardT = setTimeout(gone, 12000);
  }
  /** Hoàng Sa (scene occupied_since + occupier_built, game_city.py OCCUPIED): its structures, built by a foreign force during the occupation, are drawn plain; this note sits on the note line and in the prompt near each of them. */
  /** On the streamed country layer: the same sovereignty note while over an occupied area's tiles (Hoàng Sa). */
  occupiedHere(mx, my) {
    const occ = this.C?.occupied_since ? null : this.stream.occupiedAt?.(mx, my) || null;
    if (occ === this._occ) return;
    this._occ = occ;
    this.$(".gm-occ")?.remove();
    if (occ) this.$(".gm-note")?.insertAdjacentHTML("afterbegin", `<b class="gm-occ">${esc(this.occupiedNote(occ))} · </b>`);
  }
  occupiedNote(year = this.C.occupied_since) { return t("Vietnam's sovereignty. The structures on the island were built by a foreign force during the occupation (since {year}).", { year }); }
  /** compact: the title and subtitle only, the rows one tap away (a native disclosure; the phone's first view stays the
   *  city's, main's review 2026-12-02). */
  card(title, sub, rows, compact = false) {
    const c = this.$(".gm-card");
    c.classList.toggle("gm-compact", compact);
    const head = `<h3>${esc(title)}</h3>${sub ? `<p class="gm-sub">${esc(sub)}</p>` : ""}`;
    c.innerHTML = `<button type="button" class="gm-x" data-act="close-card" aria-label="${esc(t("Close"))}">✕</button>${compact ? `<details><summary>${head}</summary>` : head}<ul>${rows.map((r) => `<li>${esc(r.text)}${r.src ? ` <span class="gm-src">— ${/^https?:\/\//.test(r.src.url || "") ? `<a href="${esc(r.src.url)}" target="_blank" rel="noopener">${esc(r.src.label)}</a>` : esc(r.src.label)}</span>` : ""}</li>`).join("")}</ul>${compact ? "</details>" : ""}`;
    c.hidden = false;
  }
  closeCard() { this.$(".gm-card").hidden = true; this.canvas.focus({ preventScroll: true }); }
  toast(msg) {
    const el = this.$(".gm-toast");
    const d = document.createElement("div"); d.textContent = msg; el.appendChild(d);
    // 3.5 s from when it is on screen: a toast made just before a long first frame (shader linking on a slow GPU)
    // is not gone before it was ever drawn
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => d.remove(), 3500)));
  }

  // --- dialogs -------------------------------------------------------------------------------------------------------------
  /** 📔 "Sổ tay của tôi" (ext/notebook): the same feature as the atlas's ⋯ entry, shown in this layer's dialog. */
  notebook() { return this.app.notebook?.open({ game: this }); }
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
    if (this.restoring) { this.restoring = false; if (this.mustCreate) return this.charDialog(true); } // (Close on the sign-in opened from the creation: back to it)
    if (!this.canClose()) return;
    this.dropPreview();
    this.$(".gm-dialog").hidden = true;
    for (const n of this.el.children) n.inert = false;
    this.canvas.focus({ preventScroll: true });
  }
  charDialog(first) {
    const c = this.save.char || { name: "", home: this.app.data.states[this.stateIdx]?.abbr || "HCM", former: "", look: "021050" };
    const leave = first ? `<button type="button" class="gm-btn" data-act="exit">← ${esc(t("Atlas"))}</button>` : "";
    const look = L.decodeLook(c.look);
    this.mustCreate = first;
    const states = [...this.app.data.states].sort((a, b) => a.name.localeCompare(b.name, "vi"));
    const sel = (k, opts) => `<label>${esc(t({ hair: "Hair", outfit: "Outfit", hat: "Hat", skin: "Skin tone", colour: "Clothes colour", build: "Build", bottom: "Trousers or skirt", hairc: "Hair colour" }[k]))}<select data-look="${k}">${opts.map((o, i) => `<option value="${i}"${look[k] === i ? " selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`;
    const d = this.dialog(`<h2>${esc(first ? t("Create your character") : t("Your character"))}</h2>
      <p class="gm-muted">${esc(t("Kept in this browser. Online, others see only the name, home province and look."))}</p>
      ${first && net.apiHost() ? `<p><button type="button" class="gm-btn gm-restore" data-x="restore">🔑 ${esc(t("Sign in to restore your character"))}</button></p>` : ""}
      <div class="gm-char"><figure class="gm-prev"><canvas class="gm-pv" role="img" aria-label="${esc(t("Preview of your character, turning"))}"></canvas><figcaption class="gm-muted">${esc(t("Your character (live preview)"))}</figcaption></figure>
      <form class="gm-form" novalidate>
        <label>${esc(t("Display name"))}<input name="name" required maxlength="20" autocomplete="nickname" value="${esc(c.name)}" placeholder="${esc(t("2–20 letters or digits"))}"></label>
        <label>${esc(t("Home province"))}<select name="home">${states.map((s) => `<option value="${s.abbr}"${s.abbr === c.home ? " selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
        <label class="gm-former">${esc(t("Former home province (quê cũ, optional)"))}<select name="former"></select></label>
        <fieldset><legend>${esc(t("Look"))}</legend>
          ${sel("hair", L.LOOK.hair.map((x) => t(x)))}${sel("outfit", L.LOOK.outfit.map((x) => t(x)))}${sel("hat", L.LOOK.hat.map((x) => t(x)))}
          ${sel("skin", L.LOOK.skin.map((_, i) => t("Tone {n}", { n: i + 1 })))}${sel("colour", L.LOOK.colour.map((_, i) => t("Colour {n}", { n: i + 1 })))}${sel("build", L.LOOK.build.map((x) => t(x)))}
          ${sel("bottom", L.LOOK.bottom.map((x, i) => (i ? t("Colour {n}", { n: i }) : t(x))))}${sel("hairc", L.LOOK.hairc.map((x, i) => t(["Natural", "Dark brown", "Brown", "Grey"][i])))}
        </fieldset>
        <p class="gm-err" role="alert"></p>
        <div class="gm-row"><button type="submit" class="gm-btn gm-primary">${esc(first ? t("Start exploring") : t("Save"))}</button>${first ? leave : `<button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Cancel"))}</button>`}</div>
      </form></div>`, "input[name=name]");
    try { this.pv = this.W.preview(d.querySelector(".gm-pv"), (code) => this.figure(code)); } catch (err) { console.warn("game: no preview", err); this.pv = null; d.querySelector(".gm-prev").hidden = true; }
    d.querySelector("[data-x=restore]")?.addEventListener("click", () => { this.restoring = true; this.accountDialog("login"); }); // (the one account dialog; signedIn closes the creation)
    const f = d.querySelector("form");
    const fillFormer = () => {
      const st = this.app.data.states.find((s) => s.abbr === f.home.value), list = st?.former || [];
      f.former.innerHTML = `<option value="">${esc(t("Prefer not to say"))}</option>` + list.map((n) => `<option${n === c.former ? " selected" : ""}>${esc(n)}</option>`).join("");
      f.querySelector(".gm-former").hidden = list.length < 2;
    };
    fillFormer();
    f.home.addEventListener("change", fillFormer);
    const lookNow = () => L.encodeLook(Object.fromEntries([...f.querySelectorAll("[data-look]")].map((s) => [s.dataset.look, +s.value])));
    const pvSet = () => { const code = lookNow(); this.pv?.set(code); this.live.init(code).then((ok) => { if (ok && this.pv && lookNow() === code) this.pv.set(code); }); }; // (again once that figure's LOD0 is in)
    pvSet();
    this.kick();
    f.addEventListener("change", (e) => { if (e.target.dataset.look) { this.setLook(lookNow()); pvSet(); } });
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!L.nameOk(f.name.value)) { d.querySelector(".gm-err").textContent = t("Check the display name (2–20 letters or digits)."); f.name.focus(); return; }
      this.gs.dispatch({ t: "char", char: { name: f.name.value.normalize("NFC").replace(/\s+/g, " ").trim(), home: f.home.value, former: f.former.value, look: lookNow() } });
      this.mustCreate = false;
      this.setLook(this.save.char.look);
      if (!this.world) return this.firstEnter();
      this.closeDialog();
      this.room ? this.room.rehello() : this.connect();
      if (this.player) net.auth("profile", { name: this.save.char.name, home: this.save.char.home, look: this.save.char.look });
    });
  }
  dropPreview() { if (this.pv) { this.pv.dispose(); this.pv = null; } }
  /** A first visit (no scene yet): the forced dialog closes and the home province's centre opens (all 34 have a scene). */
  firstEnter() {
    const home = L.startCity({ save: this.save, cities: this.man.cities }); // (the home province's, or a cloud save's scene)
    this.mustCreate = false;
    this.dropPreview(); this.$(".gm-dialog").hidden = true; for (const n of this.el.children) n.inert = false;
    if (home) this.enter(home).then((ok) => { if (S !== this) return; if (ok) this.linkNote(); else if (!this.world) this.failed(); }); else this.failed();
  }
  setLook(code) {
    this.lookWant = code;
    if (!this.world) return;
    const me = this.figure(code), car = this.live.car; // the rigged character when loaded (as enter() builds it)
    if (!finalFigure(me)) this.live.init(code).then((ok) => { if (ok && S === this && this.lookWant === code && !finalFigure(this.me)) this.setLook(code); }); // (its LOD0 streams in: swapped in when it lands)
    if (car && !me.userData.char) return; // (only a rigged figure can sit on the vehicle: the old one stays)
    me.visible = this.me.visible; me.position.copy(this.me.position); me.rotation.copy(this.me.rotation);
    this.me.removeFromParent(); this.me.userData.dispose?.();
    this.me = me;
    if (car) this.live.remount(me); else this.world.scene.add(me);
    this.render();
  }
  /** A trip (ride, cruise) is under way or its scene is still being entered: no second trip, no Travel, no E. */
  busy() { return !!(this.riding || this.cruise || this.arriving); }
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
      ${c ? `<p><b>${esc(c.name)}</b> · ${esc(this.provinceName(c.home))}${c.former ? ` (${esc(t("former home"))}: ${esc(c.former)})` : ""}</p>` : ""}
      <p><b>${esc(t("{n} of {m} provinces visited", { n: int(visited), m: int(provs.length || 34) }))}</b> · ${esc(t("{n} landmark stamps", { n: int(stamps) }))}</p>
      <p class="gm-muted">${esc(t("A stamp for each city you reach and each listed landmark you walk up to (World Heritage sites, national parks, special national relics, universities, landmarks). Kept in this browser."))}</p>
      <ul class="gm-pass">${provs.map(({ p, seen, got, names }) => `<li class="${seen.length ? "gm-got" : ""}"><span class="gm-stamp" aria-hidden="true">${seen.length ? "✔" : "?"}</span><b>${esc(p.name)}</b> · ${seen.length ? esc(seen.map((id) => `${this.cityName(id)} (${date(s[`city:${id}`])})`).join(", ")) : esc(t("not visited yet"))} · ${esc(t("stamps {n}/{m}", { n: int(got.length), m: int(p.stamps.length) }))}${names.length ? `<div class="gm-lms">${names.map((n) => `<span>${esc(n)}</span>`).join("")}</div>` : ""}</li>`).join("")}</ul>
      ${old.length ? `<p class="gm-muted">${esc(t("Other places you walked up to"))}</p><div class="gm-lms">${old.map((n) => `<span>${esc(n)}</span>`).join("")}</div>` : ""}
      <div class="gm-row"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>`);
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
        ${this.answer("accountHtml") ?? ""}<form class="gm-form gm-danger" novalidate><h3>${esc(t("Delete my account"))}</h3><p class="gm-muted">${esc(t("Removes your email, PIN hash, name, home province, look and cloud save from the server at once. Your character stays in this browser."))}</p>
        ${email}${pin("pin", "current-password", t("Your PIN, to confirm"))}<p class="gm-err" role="alert"></p><button type="submit" class="gm-btn gm-warn">${esc(t("Delete my account"))}</button></form>${privacy}`);
      d.querySelector("[data-x=logout]").addEventListener("click", async () => { await this.cloud?.push(); await net.auth("logout", {}); this.player = null; this.hooks("signedOut"); this.toast(t("Signed out.")); this.closeDialog(); });
      this.hooks("account", d); // (features/cloud.js: its section's buttons)
      const f = d.querySelector("form");
      f.addEventListener("submit", async (e) => {
        e.preventDefault();
        const r = await net.auth("delete", { key: await net.pinKey(f.email.value, f.pin.value) });
        if (!r.ok) { f.querySelector(".gm-err").textContent = errText(r); return; }
        this.player = null; this.hooks("signedOut"); this.closeDialog(); this.toast(t("Your account was deleted."));
      });
      return;
    }
    view ||= "login";
    const tabs = `<div class="gm-tabs" role="tablist">${[["login", t("Sign in")], ["signup", t("Create account")], ["reset", t("Forgot PIN")]].map(([v, l]) => `<button type="button" role="tab" class="gm-btn" aria-selected="${v === view}" data-view="${v}">${esc(l)}</button>`).join("")}</div>`;
    const intro = `<p class="gm-muted">${esc(t("Optional: an account keeps your character on any device. Guests can play without one."))}</p>`;
    // features/cloud.js: the end-to-end encrypted cloud save is turned on here, where the server has just checked the PIN
    const keep = net.apiHost() ? `<label class="gm-check"><input type="checkbox" name="cloud"> <span>☁️ ${esc(t("Keep an encrypted copy of my game on the server, so I can go on from another device (only my PIN opens it)."))}</span></label>` : "";
    let body;
    if (view === "login") body = `<form class="gm-form" novalidate>${email}${pin("pin", "current-password")}${keep}<p class="gm-err" role="alert"></p><div class="gm-row"><button type="submit" class="gm-btn gm-primary">${esc(t("Sign in"))}</button>${close}</div></form>`;
    else if (view === "signup") body = `<form class="gm-form" novalidate>${email}${pin("pin", "new-password", t("Choose a PIN (6 digits)"))}${pin("pin2", "new-password", t("The PIN again"))}
      <label class="gm-check"><input type="checkbox" name="consent"> <span>${esc(t("I agree that atlasvn keeps my email, a hash of my PIN, my display name, home province and look, as the privacy note below says."))}</span></label>${keep}
      <p class="gm-err" role="alert"></p><div class="gm-row"><button type="submit" class="gm-btn gm-primary">${esc(t("Create account"))}</button>${close}</div></form>`;
    else body = `<form class="gm-form" novalidate>${email}<div class="gm-row"><button type="button" class="gm-btn" data-x="code">${esc(t("Email me a code"))}</button></div>
      <label>${esc(t("Code from the email"))}<input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"></label>${pin("pin", "new-password", t("New PIN (6 digits)"))}${keep}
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
      if (view !== "login" && net.weakPin(f.pin.value)) return err(t("Pick a PIN that is not a run or a repeat (like 123456 or 111111)."));
      let r;
      const key = await net.pinKey(f.email.value, f.pin.value); // (the raw PIN never leaves this device)
      if (view === "login") r = await net.auth("login", { email: f.email.value, key });
      else if (view === "signup") {
        if (f.pin.value !== f.pin2.value) return err(t("The two PINs differ."));
        if (!f.consent.checked) return err(t("Tick the box to agree to how your details are kept."));
        const c = this.save.char;
        if (!c) return err(t("Create your character first."));
        r = await net.auth("signup", { email: f.email.value, key, consent: true, name: c.name, home: c.home, look: c.look });
      } else r = await net.auth("reset-confirm", { email: f.email.value, code: f.code.value, key });
      if (!r.ok) return err(errText(r));
      if (f.cloud?.checked) await this.answer("unlock", f.pin.value); // (before signedIn: a new device takes the cloud copy first)
      this.signedIn(r.body.player, true);
      this.closeDialog();
    });
  }
  signedIn(p, say) {
    this.player = p;
    this.restoring = false;
    // the account's name, home and look win; generation and former home stay local
    const c = this.save.char || {};
    this.gs.dispatch({ t: "char", char: { ...c, name: p.name, home: p.home, look: p.look, former: p.home === c.home ? c.former : "" } });
    this.setLook(p.look);
    if (this.mustCreate) { if (this.world) { this.mustCreate = false; this.closeDialog(); } else this.firstEnter(); } // (a new device: the account's character, no second creation)
    this.room?.rehello();
    this.hooks("signedIn", p); // (features/chat.js: the room's socket again, now with the account)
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
      welcome: (m) => { this.myId = m.id; this.inRoom = m.n; m.peers.forEach((p) => this.addPeer(p)); this.hud(); this.lastPos = ""; this.hooks("welcome", m); }, // G4b hook (features/party.js)
      join: (m) => { this.inRoom = m.n; this.addPeer(m.p); this.hud(); },
      leave: (m) => { this.inRoom = m.n; this.dropPeer(m.id); this.hud(); },
      pos: (m) => { const p = this.peers.get(m.id); if (p) { Object.assign(p, { x: m.x - this.cellOff[0], y: m.y - this.cellOff[1], r: m.r, seen: Date.now() }); if (!p.placed) { p.cx = p.x; p.cy = p.y; p.placed = true; } } },
      events: (m) => this.hooks("events", m), // G3 hook: the room's shared events (features/play.js)
      chat: (m) => this.hooks("chatLine", m), chatx: (m) => this.hooks("chatState", m), // (features/chat.js: a line; a refusal or a report's thanks)
      tag: (m) => this.hooks("tag", m), // (features/tag.js: a challenge, its game, a refusal)
    }, () => this.answer("query", id)); // G4b hook (features/party.js)
  }
  addPeer(p) {
    if (!this.world || p.id === this.myId) return;
    this.dropPeer(p.id);
    if (p.x || p.y) p = { ...p, x: p.x - this.cellOff[0], y: p.y - this.cellOff[1] };
    // another player is drawn as a local is (live.js figure: the same character and rig, coloured by their look), with
    // the name plate; the translucent procedural avatar only until the characters have loaded
    const g = this.live?.figure(p.look, false) || this.W.avatar(p.look, true), lab = this.W.label(p.name, this.provinceName(p.home), { scale: 0.85 });
    g.visible = lab.visible = false; lab.center.set(0.5, 0); lab.renderOrder = 11; // (its bottom edge on the head: frame(), clearTop; drawn over a neighbour's chat bubble, so the name stays readable)
    this.world.scene.add(g, lab);
    this.peers.set(p.id, { ...p, g, lab, cx: p.x, cy: p.y, seen: p.x || p.y ? Date.now() : 0, placed: !!(p.x || p.y) });
    if (!finalFigure(g)) this.live?.init(p.look).then((ok) => { // (the chibi, or LOD1 while LOD0 streams in: LOD0 when it lands)
      const q = this.peers.get(p.id), n = ok && q?.g === g && this.live.figure(p.look, false);
      if (!finalFigure(n)) return;
      n.visible = g.visible; this.world.scene.remove(g); g.userData.dispose?.(); this.world.scene.add(n); q.g = n;
    });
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
  bubble(id, text, ms = 3500) {
    if (!this.world || !text) return;
    // at most two lines, ≤ 60 % of the screen wide (a label's px: 0.0016 of its canvas px × the projection's [5] × half the view's height)
    const s = this.W.label(text, null, { bg: "rgba(255,250,235,0.92)", color: "#2a2216", maxW: 0.6 * innerWidth / (0.0016 * this.world.camera.projectionMatrix.elements[5] * innerHeight / 2) });
    const lab = this.peers.get(id)?.lab, c0 = lab ? -(lab.scale.y + 4 * 0.0016) / s.scale.y : 0; // (on the head; another player's over their name plate, 4 px apart; clearTop)
    this.world.scene.add(s);
    s.center.y = c0; this.bubbles.push({ id, s, c0, until: Date.now() + ms });
  }
  hud() {
    const el = this.$(".gm-online");
    if (!el) return;
    el.textContent = this.online === false ? t("Online play: only on atlasvn.online") : this.online == null || !this.save.char ? "" : this.netState === "on" ? `👥 ${t("{n} nearby", { n: int(this.inRoom) })}` : t("Offline");
  }

  // --- leaving -----------------------------------------------------------------------------------------------------------
  back() { // Esc: the topmost thing first
    if (this.answer("back")) return; // (features/journal.js: photo mode; features/chat.js: the chat panel)
    if (this.panelOpen()) return this.panel(false);
    if (this.dialogOpen() && (this.canClose() || this.restoring)) return this.closeDialog();
    if (!this.$(".gm-card").hidden) return this.closeCard();
    if (this.inside) return this.inside.leave();
    this.exit();
  }
  focus() { this.canvas?.focus({ preventScroll: true }); }

  // --- features (features/*.js register("feature", {id, order, …hooks}); each hook gets this session first) ---------------
  // open (start, before the locals) · live (start, after them) · entering(id) · entered(id) · shown(C) (the scene's first
  // frame is ready) · frame(dt) (each drawn frame) · near(best) → best · offer() → an item when nothing is near · met(persona) · used(item) (after its card) · npcAction(a) · welcome(m) ·
  // events(m) · chatLine(m) · chatState(m) · tag(m) · signedIn(p) · signedOut · query(id) → a room's shard · trip(o) · button() → html at its order (passport 10, travel 20, notebook 30,
  // character 50, account 60, sound 70, settings 80) · act(a) / key(k) / back() → true when handled · exit (before the
  // world goes) · exited (after the layer is gone)
  /** Run every feature's hook `name`, by order. */
  hooks(name, ...a) { for (const f of registered("feature")) f[name]?.(this, ...a); }
  /** The first feature's answer to hook `name` that is not undefined (a key, a button or Esc handled → true; a value). */
  answer(name, ...a) { for (const f of registered("feature")) { const r = f[name]?.(this, ...a); if (r !== undefined) return r; } }
  exit() {
    if (S !== this) return;
    S = null;
    this.stop();
    this.dropPreview();
    clearTimeout(this.dayT); clearInterval(this.fpsT); clearTimeout(this.cardT); // (the session's timers go with it; the minute's setDay leaves the FPS meter and the card's own timer alone)
    this.snd?.dispose(); this.snd = this.sndP = null;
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
    this.live?.drop(); this.hooks("exit"); // (features: culture.js, life.js)
    this.stream?.dispose(); this.stream = null;
    const rr = this.world?.renderer;
    this.look?.dispose(); this.world?.dispose(true); rr?.dispose(); // (the renderer is the session's, G5d)
    this.el.remove();
    for (const n of this.inert || []) n.inert = false;
    this.hooks("exited"); // G3, G4b hooks (features/play.js, party.js)
    this.esc?.remove?.();
    app.motion?.pause?.(false, "game");
    app.requestDraw?.();
    document.getElementById("btn-game")?.focus?.();
    if (window.__game === this) window.__game = null;
  }
}

Object.assign(Session.prototype, travel, settings);

function errText(r) {
  if (r.status === 0 || !r.body) return t("No connection to the server. Try again.");
  return t(r.body.error || "Something went wrong. Try again later.");
}

