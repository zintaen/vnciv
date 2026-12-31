// "Nhập vai / Role-play" mode (phase G0), loaded on first open by ./index.js. A full-screen game layer over the atlas:
// character creation (kept in this browser), a three.js diorama of TP. Hồ Chí Minh, Hà Nội or Đà Nẵng
// (web/data/game/<id>.json), third-person walking and online presence (other players; signed-in players chat:
// features/chat.js) where the Worker API exists. Owner 2026-12-08: the mode matches the reference sim in UI and
// behaviour; what it lacks was cut (tag archive/game3d-extras-2026-12: passport, travel, quests, party, journal, …).
// The loop draws at most 30 frames a second and none while the window is not focused; Esc leaves at the same place.
// G1: the first visit creates the character first (with a live preview) and opens the home city (or asks which city);
// where there is a city view (flight.js; owner 2026-12-24) /travel opens above the city, and the place chosen there, or the spot
// he was on, is where the player starts; from then on only walking and riding move him (no teleport). Else he resumes where he stood; buildings block the way; the camera keeps the player in sight (it moves in when it
// would sit inside a building, and buildings between it and the player turn see-through); the link carries game=<city>.
// the mode's own dictionaries first (i18n.js addDict), merged before any module below runs t()
import { createProgress } from "./progress.js";
import { report } from "../loadsign.js";
import "../../i18n/vi-look3d.js";
import "../../i18n/vi-game.js";
import "../../i18n/vi-game5b.js";
import "../../i18n/vi-game5d.js";
import "../../i18n/vi-social.js";
import "../../i18n/vi-pillars.js";
import { t, lang } from "../../i18n.js";
import { esc } from "../../format.js";
import * as L from "./logic.js";
import { lying } from "./physics/lying.js";
import { crownRay } from "./logic/flightpath.js";
import { cutScene, loadMeasured } from "./measured/frame.js";
import { withMemorials } from "./world/memorials.js";
import * as GS from "../../core/gamestate.js";
import * as net from "./net.js";
import { errText } from "./net.js";
import { ONLINE } from "./online.js";
import { createGamepadPoller } from "./gamepad.js";
import * as K from "./cities.js";
import { EMBED } from "../../app/embed.js";
import { reducedMotion } from "../../app/motion.js";
import { RELEASE } from "../../app/version.js";
import { AGE_CLASS, ageText, healthText } from "./age.js";
import { hold, show } from "./shown.js";
import { registerPoolPruner } from "./vehicles_catalog.js";
import { createLive, lookChar, paceOf, SWIM } from "./live.js";
import { touchInput, toYaw, KINDS as VKINDS } from "./drive/vehicle.js";
import { loadRoads } from "../../core/roads.js";
import { CLEAR } from "../../core/space.js";
import { worldAt, loadClockDocs, vnHour, rainLevel, freshWeather, STAGE_COLOR, now as clockNow, VN_MS } from "../../core/clock.js";
import { mapToLonLat } from "../../core/util.js";
import { settings, MOVE } from "./mode/settings.js";
import { entryOf, keyOf, keyName } from "./keys.js";
import { injectCss } from "./mode/css.js";
import { setWind } from "./world/cloth.js";
import { fault, registered } from "./registry.js";
import { askAgain } from "../../app/refetch.js";
import { due, isSoftwareGpu, rendererName } from "./look/tier.js";
import { mapillaryCreditHtml } from "./world/mapillary.js";
import { creditLines } from "./credits.js";
import { createDrs } from "./drs.js";
import { quayAhead, wade } from "./social/swim.js";
import "./features/index.js"; // the mode's features (features/*.js): their hooks run at the call sites below (Session hooks / answer)
/** A restored context answers every delete of what went with the lost one with an error, and geometries that outlive a world
 *  (the kit's, the people's) ask for it long after: from here on only what was made since is deleted. */
function onlyNew(gl) {
  const made = new WeakSet(), own = gl && Object.getPrototypeOf(gl);
  if (gl) for (const k of ["Buffer", "Framebuffer", "Program", "Query", "Renderbuffer", "Sampler", "Shader", "Texture", "VertexArray"]) {
    gl[`create${k}`] = (...a) => { const o = own[`create${k}`].apply(gl, a); if (o) made.add(o); return o; };
    gl[`delete${k}`] = (o) => { if (made.has(o)) own[`delete${k}`].call(gl, o); };
  }
}
const LOST_AGAIN = 120000; // ms: a second lost picture this soon after the first is not brought back unasked
const EYE = 1.6, SHOULDER = 0.7; // first person's eye height and the over-the-shoulder offset (m)
const DRONE_VERT = { " ": "du", e: "du", shift: "dd", q: "dd" }; // Photo Mode drone altitude keys
const DRONE_ACT = { jump: "du", use: "du", shoulder: "dd", run: "dd" };
const VEHICLE_PROMPT = {
  bicycle: "Get on the bicycle",
  xichlo: "Get on the cyclo",
  bagac: "Get on the cargo trike",
  xuong: "Board the sampan",
  boat_motor: "Board the motorboat",
  scooter: "Get on the motorbike",
  underbone: "Get on the motorbike",
  sedan: "Get in the car",
  suv: "Get in the car",
  ambulance: "Get in the ambulance",
  bus: "Board the bus",
};
// swimming (the reference's, measured on its own player state): the feet 1.25 m under the water's surface; the body eases
// in and out with this time constant (s); the stroke's speed follows the keys with this one (s: the water's drag, its ~1 s
// from a standstill to 1.5 m/s)
const SWIM_D = L.SWIM_D, SWIM_EASE = 0.2, SWIM_TAU = 0.35, SWIM_CAM = 0.86; // (SWIM_CAM: the boom in the water, as the reference's 4.8 m to the head against 5.6 on land)
const LABEL_A = 0.72, LABEL_FADE = 0.15; // the places' labels: their opacity, and the fade (s) while one lies on a HUD box (clearTop)
const HUD_BOXES = ".gm-mini, .gm-place, .gm-clock, .gm-gear, .gm-bug, .gm-chatbtn, .gm-chat, .gm-set, .gm-prompt, .gm-toast > div, .gm-note";
const TOP = 1.55, GAP_M = 0.2; // the procedural avatar's head top (m; a rigged figure has its own: userData.top) and the gap over it to a name plate or bubble
/** A turn of the event loop in idle time (≤ 250 ms away): between build stages V8 gets to collect the last
 *  stage's garbage. */
// The shader programs outlive a scene: the next scene's materials ask for the same few dozen (three compiles a program
// again once its last material is disposed: ~20 MB of shader strings per switch)
// (not those of raw shaders: their key starts with a number that three gives anew to the same text once its last material is gone,
// so a kept one is never asked for again: 14 dead ones a city)
// ponytail: kept for the session (the keys are shared by every scene); a cap if scenes start bringing many keys of their own
const keptPrograms = new WeakSet();
export const keepPrograms = (r) => { for (const p of r?.info?.programs || []) if (!keptPrograms.has(p) && !/^\d/.test(p.cacheKey)) { keptPrograms.add(p); p.usedTimes++; } };
// under the map (Session below): the build gives way to the map's next frame once a slice has taken SLICE ms
const SLICE = 8;
let sliceT = 0, mapBusy = null, mapStill = null; // (mapStill(): nobody moves the map: slices follow each other, a frame comes in between; else one a frame)
// (mapBusy(): the map still builds the picture the way down starts from: it goes first)
const underTurn = () => (performance.now() - sliceT < SLICE ? null : new Promise((ok) => { if (mapStill?.() && !mapBusy?.() && globalThis.scheduler?.postTask) { scheduler.postTask(() => { sliceT = performance.now(); ok(); }, { priority: "user-visible" }); return; } const go = () => { clearTimeout(late); setTimeout(() => { if (mapBusy?.()) return setTimeout(go, 50); sliceT = performance.now(); ok(); }, 0); }, late = setTimeout(go, 100); requestAnimationFrame(go); }));
const idleTurn = () => new Promise((ok) => (globalThis.requestIdleCallback ? requestIdleCallback(() => ok(), { timeout: 250 }) : setTimeout(ok, 0)));
// behind the loading screen: such a turn once a slice has taken 40 ms (one after each of the build's 170 small steps was 6 s of waiting)
const screenTurn = () => (performance.now() - sliceT < 40 ? null : idleTurn().then(() => { sliceT = performance.now(); }));

const FPS = "vnciv-game-fps"; // this browser's frame cap: "30", "60", or none (auto)
const fpsGet = () => { try { const v = +localStorage.getItem(FPS); return v === 30 || v === 60 ? v : null; } catch { return null; } };
const IDLE_MS = 3000; // auto (no choice saved): 60 fps while the player gives input, 30 once idle this long (owner 2026-12-06)
const NEAR_MS = 45000; // the longest the loading screen waits for the squares round the player: then in with what there is
const WARM_MS = 15000; // the longest the first frames are drawn behind the loading screen (first visit; a repeat one needs a few)
const M_UNIT = 200; // metres per atlas map unit
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** A player's figure is final: the rigged character at LOD0 (not the procedural avatar, not LOD1 while LOD0 streams in). */
const finalFigure = (o) => !!o?.userData.char && !o.userData.char.lod && !o.userData.char.wait;
const GFX = "vnciv-game-gfx"; // this browser's graphics choice: "auto" (the default), "real" or "clean" (look/tier.js readPref; old "fx"/"plain" map onto it)
const gfxRaw = () => { try { return localStorage.getItem(GFX); } catch { return null; } };
const gfxGet = () => gfxRaw() || "auto";
const store = () => { try { return localStorage; } catch { return null; } };
const PRIVACY = () => [
  t("If you create an account we keep: your email (only to send a PIN reset code), a salted hash of your PIN, your display name, home province and avatar look. The PIN itself never leaves your device: the page sends only a slow, salted derivation of it, which the server hashes again with its own secret."),
  t("Your generation, former home province and anything else you pick stay in this browser and are never sent. We never ask for or store age or gender."),
  t("While you play online, other players see your display name, home province and avatar."),
  t("Chat (signed-in players only): your lines go to the signed-in players in your area, or with / only to those within 30 m. They are relayed, not stored."),
  t("Why: to let you keep your character across devices. Legal basis: your consent (Law on Personal Data Protection, 91/2025/QH15), which you can withdraw at any time."),
  t("Known limit: a 6-digit PIN has only a million values. Someone who held both our database and the server's secret could try them all and open your account. Use a PIN you use nowhere else."),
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
  if (S && (!S.below || opts.under)) return S.focus();
  S?.exit(); // (built unseen under the map for the zoom: it makes way for whoever opens the game some other way)
  const probe = document.createElement("canvas");
  const gl = probe.getContext("webgl2"); // (three.js takes no less)
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  if (!gl) { if (opts.standalone) throw Object.assign(new Error("no WebGL 2"), { why: "webgl" }); alertBox(t("Role-play needs WebGL, which this browser does not offer.")); return; }
  S = new Session(app, opts);
  try { await S.start(); } catch (err) {
    console.error("game:", err);
    if (opts.standalone) { opts.standalone = false; S?.exit(); throw err; } // (/travel: the page stays and says it, app/fresh.js; it went to the map without a word)
    S?.exit(); alertBox(t("The role-play mode could not load. Check the connection and try again."));
  }
}
/** A HUD button's line icon (24-unit box, drawn in the text colour): our own drawings, in place of emoji (owner 2026-12-08). */
export const ICON = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
function alertBox(msg) { const d = document.createElement("div"); d.className = "gm-alert"; d.setAttribute("role", "alert"); d.textContent = msg; document.body.appendChild(d); setTimeout(() => d.remove(), 5000); }

class Session {
  swimD() { return SWIM_D * (this.me?.userData.char?.spec?.scale || 1); }
  constructor(app, opts) {
    this.app = app; this.opts = opts; this.t0 = performance.now(); this.firstMs = null;
    this.gs = GS.store(store()); // the GameState (core/gamestate.js): read through this.save, changed only by this.gs.dispatch
    this.keys = new Set(); this.input = [0, 0];
    this.gp = createGamepadPoller(); this._gpPrev = { block: false };
    this.yaw = 0; this.pitch = L.CAM.pitch; this.dist = L.CAM.dist; this.fov = L.CAM.fov; this.vel = [0, 0]; // close behind the player, a little above (logic.js CAM); wheel or pinch to move out
    this.px = 0; this.py = 0; this.ph = 0;
    this.peers = new Map(); this.bubbles = [];
    this.raf = 0; this._kickT = 0; this.held = false; this.last = 0; this.frames = 0; this.cost = 0; this.costU = 0; this.costN = 0; this.looked = true;
    this.online = null; this.player = null; this.room = null; this.inRoom = 0;
    this.lastSent = 0; this.lastPos = ""; this.near = null; this.nearT = 0; this._stepDt = null;
    this.hitStopMs = 0; this.shakeT = 0; this.shakeDur = 0; this.shakeMag = 0; this.shakePhase = 0;
    this.stats = {}; this.cellOff = [0, 0];
    window.__game = this;
  }

  /** Every crown near (x, y): the square's, the street tiles' and the measured streets' → [[x, z, y, r, half its height]]: an egg on
   *  its trunk (a wide tree's crown is no ball: the lowest third of a tree is stem, one walks under it). */
  crowns(x, y, R) {
    const cut = (l) => l.map((q) => [...q.slice(0, 4), CLEAR]);
    return [...cut(this.world.crowns(x, y, R)), ...cut(this.stream.detail?.crowns(x, y, R) || []), ...(this.C.measured?.streets || []).flatMap(({ doc, f }) => (doc.trees || []).map((q) => { const [u, v] = f.at(q.a, q.o), r = q.r || 3; return [u, this.world.ground(u, v) + (q.h || 9) - r, v, r]; }).filter((q) => Math.hypot(q[0] - x, q[2] - y) < R))]
      .map(([u, z, v, r, stem = 0]) => { const g = this.world.surface(u, v), top = z + r, low = Math.max(z - r, g + (stem ? Math.min(stem, 0.55 * (top - g)) : 0.35 * (top - g))); /* (assets.js clearStem; a measured tree as it is) */ return [u, (top + low) / 2, v, r, (top - low) / 2]; });
  }
  /** The GameState (read-only: changes go through this.gs.dispatch). */
  get save() { return this.gs.get(); }

  // --- shell ---------------------------------------------------------------------------------------------------------
  async start() {
    if (ONLINE) await import("../../i18n/vi-chat.js"); // (its words, before the first t() that needs them)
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
        <h2 class="gm-settitle">${esc(t("Settings"))} <small class="app-version">${esc(t("Version {v}", { v: RELEASE }))}</small></h2>
        <p class="gm-muted gm-agenote"><b>${AGE_CLASS}</b> ${esc(ageText())}. ${esc(healthText())}.</p>
        <div class="gm-tabs" role="tablist"></div>
        <div class="gm-tabbody" role="tabpanel"></div>
        <div class="gm-setfoot"><!-- (owner 2026-12-08: the reference's pills; MAIN MENU is the way back to the atlas) -->
          <button type="button" class="gm-btn" data-act="char" data-opens="game-char">${esc(t("Character"))}</button>
          ${ONLINE ? `<button type="button" class="gm-btn" data-act="account" data-opens="game-account">${esc(t("Sign in"))}</button>` : ""}
          <button type="button" class="gm-btn gm-exit" data-act="exit" data-opens="game-exit">${esc(t("Main menu"))}</button>
          <button type="button" class="gm-btn gm-resetkeys" data-resetkeys hidden>${esc(t("Reset keys"))}</button>
          <button type="button" class="gm-btn gm-resume" data-act="settings">${esc(t("Resume"))}</button>
        </div>
      </div>
      <button type="button" class="gm-btn gm-prompt" data-act="use" hidden></button>
      ${ONLINE ? `<button type="button" class="gm-btn gm-chatbtn" data-act="chat" data-opens="game-chat" title="${esc(t("Chat (Enter)"))}"><span>${esc(t("Chat"))}</span><kbd>Enter</kbd></button>` : ""}
      <div class="gm-toast" role="status" aria-live="polite"></div>
      <p class="gm-note"></p>
      <div class="gm-srclist" role="dialog" aria-label="${esc(t("Sources"))}" hidden></div>
      <div class="gm-dialog" role="dialog" aria-modal="true" hidden></div>
      <div class="gm-loading" ><p role="status">${esc(t("Building the city…"))}</p><div class="gm-loadbar" role="progressbar" aria-label="${esc(t("Loading"))}" aria-valuemin="0" aria-valuemax="100"><i></i></div><b aria-hidden="true">0%</b>
        <button type="button" class="gm-btn" data-act="retry" hidden>${esc(t("Try again"))}</button></div>`;
    // under (ext/twofive/seam.js, the seamless zoom): the session is built unseen in the map's own 2.5D layer: its canvas and
    // renderer; it draws no frame, takes no key and leaves the page and the saved spot alone until surface()
    const under = this.opts.under;
    this.below = !!under; mapBusy = under?.busy ?? null; mapStill = under?.still ?? null; this.looking = !!under; // (looking: a view so far, nobody's step in the game: keepPos)
    if (under) {
      const c = under.canvas, c0 = el.querySelector(".gm-c");
      c.className = "gm-c"; c.tabIndex = 0; c.setAttribute("aria-label", c0.getAttribute("aria-label")); c0.replaceWith(c);
      el.classList.add("gm-under"); el.inert = true; el.querySelector(".gm-loading").hidden = true;
      this.renderer = under.renderer;
    }
    document.body.appendChild(el);
    // the atlas under the layer (skipped on standalone `/travel`): out of reach until exit()
    const shut = () => (this.inert = this.opts.standalone ? [] : [...document.body.children].filter((n) => n !== el && !n.inert)).forEach((n) => { n.inert = true; });
    if (!under) shut();
    this.$ = (s) => el.querySelector(s);
    this.canvas = this.$(".gm-c");
    this.gone = new AbortController(); // (the canvas may be the map's own and outlive the session: its listeners do not)
    this.canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.lost(); }, { signal: this.gone.signal });
    this.canvas.addEventListener("webglcontextrestored", () => this.found(), { signal: this.gone.signal });
    this.fps = fpsGet(); this.inputT = -Infinity; // (fps: 30 | 60 | null = auto; frameMs below)
    this.applyView(store()?.getItem("vnciv-game-view") || "explore"); this.hidePeers = store()?.getItem("vnciv-game-peers") === "off"; // (the Display and Online tabs' choices: mode/settings.js)
    if (store()?.getItem("vnciv-game-showfps") === "1") this.showFps(true);
    if (!under) this.bind();
    this.hooks("open");
    // --- G5d: locals, traffic and the bicycle (./live.js) ---
    this.live = createLive(this);
    this.hooks("live"); // (features/hud.js, bike.js)
    const cover = () => {
    this.app.motion?.pause?.(true, "game");
    this.app.twofive?.releaseSprites?.();
    this.esc = this.app.ui?.esc?.register?.({ id: "game", isOpen: () => !!S, close: () => this.back(), el });
    this.esc?.opened?.();
    // The browser's Back acts as Esc instead of leaving the atlas on the overlay; standalone `/travel` keeps normal browser Back to `/`.
    const link = this.opts.city || under?.city || L.hashCity(location.hash);
    if (!EMBED && this.opts.standalone) try {
      history.replaceState(history.state, "", this.url(link));
    } catch { /* sandboxed */ }
    else if (!EMBED) try {
      if (L.hashCity(location.hash)) history.replaceState(history.state, "", this.url(null));
      history.pushState({ gm: 1 }, "", this.url(link));
      this.guard = true;
      this.onPop = () => { this.popped = true; this.back(); if (S === this) { this.popped = false; history.pushState({ gm: 1 }, "", this.url(this.cityId)); } };
      addEventListener("popstate", this.onPop);
    } catch { /* a sandbox without history writes: Back keeps its usual meaning */ }
    };
    if (!under) cover();
    /** The session built under the map takes the page over (its canvas now shows the city from the same place). */
    this.surface = () => {
      if (!this.below || S !== this) return;
      this.below = false; under.surface(); el.inert = false; el.classList.remove("gm-under"); el.classList.add("gm-over", "gm-lift", "gm-clear"); // (unseen till lift(): it fades in over the map's last picture)
      shut(); if (!this.onKey) this.bind(); cover();
      this.setDay(); this.resize(); this.kick(); if (!this.flight) this.stands(); // (no way down could be made: he is there)
    };
    this.lift = () => { el.classList.remove("gm-over"); setTimeout(() => el.classList.remove("gm-clear", "gm-lift"), 900); };
    /** Back under the map, built as it is (ext/twofive/seam.js up): the next way down starts from here at once. */
    this.backUnder = () => {
      if (!under || this.below || S !== this || !this.world || !this.flight) return false;
      this.below = this.looking = true; report("street", null); this.rising = false; this.stop(); this.hooks("hidden"); this.keys.clear(); clearInterval(this.fpsT);
      this.photo?.toggleDrone?.(false); this.panel?.(false); this.room?.close(); this.room = null; this.flight.wait();
      el.classList.add("gm-under"); el.inert = true; for (const n of this.inert || []) n.inert = false;
      under.sink(); this.esc?.remove?.(); this.esc = null;
      removeEventListener("popstate", this.onPop);
      if (this.guard && !this.popped) history.back(); this.guard = this.popped = false;
      this.app.motion?.pause?.(false, "game"); this.app.requestDraw?.();
      return true;
    };
    await this.app.motion?.settled?.(); // (from a close map: what the cover let go is collected before the world's first big allocation)
    this.load = createProgress(); if (!this.$(".gm-loading").hidden) this.watchLoad(this.load); // (the code itself may be what hangs: the slow-network words and the button come then too)
    [this.W, this.man, this.SM, this.LK] = await Promise.all([import("./world.js"), K.listCities(), import("./stream.js"), import("./look/shade.js")]);
    this.importMs = Math.round(performance.now() - this.t0);
    if (S !== this) return;
    // a returning player's own scene and spot, a new one's home province centre after creating the character; a game= link
    // never moves anyone (owner, 2026-11-29). Over a scene with a city view the player picks the spot (features/flight.js arrive)
    const city = under ? under.city : L.startCity({ save: this.save, cities: this.man.cities, start: this.opts.start });
    if (city && await this.enter(city)) {
      if (S !== this) return; // left while the city loaded
    } else if (S === this && !this.world) {
      show();
      this.$(".gm-loading").hidden = true;
      this.el.classList.add("gm-intro");
      if (!this.save.char) { this.live.init(this.lookCode()); this.charDialog(true); } else this.failed();
    }
    (net.apiHost() ? net.available() : Promise.resolve(null)).then((r) => {
      this.online = !!r;
      if (r?.body?.player) this.signedIn(r.body.player, false);
      if (!this.looking) this.connect();
      this.hud();
    });
  }
  /** The first scene could not open: say so; ⚙️ › Main menu (or Esc) leaves. */
  failed() { show(); this.loadNote(t("This city could not load. Check the connection and try again."), true); this.$(".gm-loading").hidden = false; }
  /** The loading screen's sentence, with a button to try again when it is stuck. */
  loadNote(text, stuck) {
    const l = this.$(".gm-loading"), p = l.querySelector("p"); if (p.textContent !== text) p.textContent = text;
    l.querySelector("[data-act=retry]").hidden = !stuck; l.classList.toggle("gm-stuck", stuck);
  }
  /** The loading screen follows `P` (progress.js) while it is up: how far, and a word when the network holds it up. */
  watchLoad(P) {
    const l = this.$(".gm-loading"), bar = l.querySelector(".gm-loadbar"), num = l.querySelector("b");
    const paint = () => { const n = Math.floor(P.share * 100); bar.firstChild.style.width = num.textContent = `${n}%`; bar.setAttribute("aria-valuenow", n); };
    P.onStep = paint; paint();
    const T = setInterval(() => {
      if (S !== this || l.hidden || this.load !== P) { clearInterval(T); return; }
      const still = performance.now() - P.movedAt, off = navigator.onLine === false;
      if (still > (off ? 2000 : 12000)) this.loadNote(off ? `${t("No connection.")}` : t("The network is slow: this takes longer than usual."), true);
      else this.loadNote(t("Building the city…"), false);
    }, 500);
  }
  /** Do the ground, the roads and the houses round the player stand? (the scene's own square is built whole; beyond it the country's squares) */
  standsHere(r = 0.35) {
    const [x, y] = L.toMap(this.C, this.px, this.py), h = this.C.half_m / 200 - r;
    return Math.max(Math.abs(x - this.C.map.x), Math.abs(y - this.C.map.y)) < h && Math.hypot(this.px, this.py) < (this.stream?.built ?? Infinity) || !this.stream || this.stream.stands(x, y, r);
  }
  /** Let the shown scene go (G5d: the country stream, the locals and the renderer outlive it: nothing re-created). */
  release() {
    this.photo?.toggleDrone?.(false);
    this.live.drop(); this.stream?.root.removeFromParent(); this.stream?.attach(null); this.me?.removeFromParent(); this.me?.userData.dispose?.();
    if (this.look) { const st = this.look.state(); this.look.dispose(); this.lastLook = { state: () => st }; this.look = null; } // (its tier and probe carry over: attachLook prev; only the state, not the old scene)
    if (this.renderer && this.world?.renderer === this.renderer) keepPrograms(this.renderer);
    this.world?.dispose(!!this.renderer && this.world.renderer === this.renderer);
    for (const id of [...this.peers.keys()]) this.dropPeer(id);
    this.bubbles = []; this.world = null; this.C = null; this.near = null; this.nearCtx = null; this._rekind = null;
  }
  /** Keep the player's spot (resumed next time). */
  keepPos() {
    if (!this.world || !this.cityId || this.flight || this.looking) return; // (the city view: only looking around, or not down yet)
    // (local metres of the saved scene, also off the square: enter() resumes exactly there, logic.js posOk)
    if (this.save.city === this.cityId) this.gs.dispatch({ t: "pos", city: this.cityId, x: Math.round(this.px * 10) / 10, y: Math.round(this.py * 10) / 10, yaw: Math.round(this.yaw * 100) / 100, m: this.C.origin?.m_deg ? 1 : undefined });
  }
  /** He stands in the scene the map's way down led to: his city and his place from now on (a view so far: looking). */
  stands() {
    if (!this.looking || this.below) return;
    this.looking = false;
    if (this.save.city !== this.cityId) this.gs.dispatch({ t: "city", id: this.cityId });
    this.connect();
  }
  /** The place is also kept every 30 s while he goes about (a tab that dies has no last word); in an idle moment: a save as
   *  full as it gets, 260 kB, is 1 to 4 ms of work. */
  keepOften(now) {
    if (now - (this.keptAt ??= now) < 30 || !L.worthKeeping(this)) return;
    this.keptAt = now;
    idleTurn().then(() => { if (S === this && L.worthKeeping(this)) this.keepPos(); });
  }
  /** This page's URL with game=<id> in the hash (or without it). */
  url(id) { return location.pathname + location.search + L.withGame(location.hash, id); }
  /** The manifest's entry for a scene id. */
  entry(id) { return this.man?.cities.find((c) => c.id === id) || (this.man && K.openRow(this.man, id)); }
  /** Open scene id (G2's archive or the JSON served with the site, cities.js). → true when it is shown. */
  enter(id) { return (this.enterP = this.build(id)); }
  // --- a lost WebGL context (a driver reset, the graphics process gone, the computer woken) -----------------------------------
  /** The picture stands still and the game with it, until the browser hands the context back. A second loss within AGAIN
   *  asks first, so that a machine that cannot take the scene is not driven round and round. */
  lost() {
    if (S !== this) return;
    if (this.below) return this.exit(); // (unseen under the map, which takes a new layer itself: ext/twofive/run.js)
    const now = performance.now();
    this.soon = now - (this.lostAt ?? -Infinity) < LOST_AGAIN; this.broken = this.soon ? "ask" : "auto"; this.lostAt = now;
    this.stop(); this.keys.clear(); this.keepPos();
    this.loadNote(t("The picture was lost. Bringing it back…"), false); this.$(".gm-loading").hidden = false;
    clearTimeout(this.lostT); this.lostT = setTimeout(() => { this.broken = "gone"; this.loadNote(t("The graphics chip does not answer. Your place is saved: open the page again."), true); }, 10000);
  }
  found() {
    if (S !== this || !this.broken) return;
    clearTimeout(this.lostT); onlyNew(this.renderer?.getContext()); // (at once: while the player is asked, what was still loading lets go of its things too)
    if (this.broken === "auto" || (this.broken === "gone" && !this.soon)) this.rebuild(); /* (back late, but lost only once) */ else { this.broken = "ask"; this.loadNote(t("The picture was lost again. Your place is kept."), true); }
  }
  /** All that was on the graphics chip goes with its renderer (most of it has no copy in memory: world/materials.js geo) and the
   *  scene is built anew in place: the player, the view, the vehicle he sits on and his strength as they were. */
  async rebuild() {
    this.broken = "building"; const n = (this.lostN = (this.lostN || 0) + 1);
    this.loadNote(t("Building the city…"), false);
    const rr = this.renderer;
    this.photo?.close?.();
    this.hooks("lost"); // (features/flight.js, cafe.js)
    const { yaw, pitch, ph, fp } = this, ride = this.live?.ridden(), was = this.livingData?.vitals && { hp: this.livingData.vitals.hp, stamina: this.livingData.vitals.stamina };
    if (this.world) this.again = { city: this.cityId, x: this.px, y: this.py, yaw, m: this.C.origin?.m_deg ? 1 : undefined };
    const clear = () => { if (this.world) this.release(); };
    clear(); await this.enterP?.catch(() => null); // (one still being built stops at its next step, or ends)
    if (S !== this || n !== this.lostN) return;
    clear();
    this.stream?.dispose(); this.stream = null;
    this.W.disposeFacadeCache?.(rr); this.W.clearKtxRenderer?.(rr); rr?.dispose(); this.renderer = null;
    { const gl = rr?.getContext(); if (gl) for (const k of [gl.UNPACK_FLIP_Y_WEBGL, gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL]) gl.pixelStorei(k, false); } // (the next renderer takes the same context and counts on it fresh: with the last picture's flip left on, its first 3D textures are refused)
    if (this.opts.under) { this.opts.under.done(); this.opts = { ...this.opts, under: null }; this.backUnder = null; } // (the map's layer went with it: from here on as if opened on its own)
    const ok = await this.enter(this.cityId || L.startCity({ save: this.save, cities: this.man.cities })).catch((e) => { console.warn("game: not rebuilt", e); return false; });
    if (S !== this || n !== this.lostN || this.broken !== "building") return; // (lost once more meanwhile)
    this.broken = null; this.again = null;
    if (!ok) return this.failed();
    if (this.flight) return this.kick(); // (kick() did nothing while it was broken)
    Object.assign(this, { yaw, pitch, ph, face: ph, fp });
    if (was && this.livingData) Object.assign(this.livingData.vitals, { hp: Math.max(1, was.hp), stamina: was.stamina });
    if (ride && this.live.rideAgain(ride, this.me)) { this.px = ride.x; this.py = ride.y; }
    this.kick();
  }
  async build(id) {
    hold();
    this.$(".gm-loading").hidden = !!this.world || this.below; // (G5d: only the first entry has a loading screen; later ones cross-fade)
    if (this.world) this.el.classList.add("gm-xfade");
    this.hitStopMs = 0; this.shakeT = 0; this.shakeDur = 0; this.shakeMag = 0; this.shakePhase = 0;
    const t0 = performance.now(), P = this.load = createProgress();
    if (!this.$(".gm-loading").hidden) this.watchLoad(P);
    const gpuParam = /[?&]gpu=(webgpu|auto)\b/.exec(location.search)?.[1] || "";
    const forceGpu = gpuParam === "webgpu", autoGpu = gpuParam === "auto";
    let gpu = null;
    if (forceGpu || autoGpu) {
      const mod = await import("./gpu.js").catch((e) => { console.warn("game: no WebGPU path", e); return null; });
      if (mod) {
        if (forceGpu) gpu = mod;
        else if ((await mod.detectWebGpu?.())?.ok) gpu = mod;
      }
      if (S !== this) return false;
    }
    const wantGpu = !!gpu;
    if (!wantGpu && !this.renderer && this.canvas) this.renderer = this.W.initRenderer(this.canvas);
    else if (this.below) this.W.initRenderer(this.canvas, this.renderer);
    this._rafPrevTs = 0;
    this.drs = createDrs({
      disabled: isSoftwareGpu(rendererName(this.renderer)),
      onScale: (s) => this.world?.chain?.()?.setDrs?.(s),
    });
    const explicitGfx = gfxRaw() != null;
    const initTier = this.renderer && this.LK?.initialTier ? this.LK.initialTier(this.renderer, { pref: gfxGet(), explicit: explicitGfx, store: store(), prev: this.lastLook }) : (gfxGet() === "plain" || gfxGet() === "clean" ? "clean" : "real");
    // clean graphics tier: the old scene is let go before the new one loads and is built (never two
    // scenes in memory at once), behind the faded-out canvas; real keeps it to the cross-fade
    const isSoft = isSoftwareGpu(rendererName(this.renderer));
    this.live?.setQuality?.(initTier);
    if ((gfxGet() === "plain" || gfxGet() === "clean" || initTier === "clean" || this.world?.lodTier === "clean" || isSoft) && this.world) {
      this.release();
      await idleTurn(); // (idle time: V8 collects there)
      if (S !== this) return false;
    }
    const surfaces = !isSoft && this.renderer ? this.W.preloadSurfaces(this.renderer) : null;
    this.live.init(this.lookCode()); // (after motion.settled() and setQuality(initTier), in parallel with city/kit fetch; GC'd before buildWorld)
    let C;
    // the asset kit (assets.js: GLB models; core packs + the scene's landmarks) loads alongside; it never fails the scene.
    // G1.6: only the packs the first view is built from (houses, props, the tier-A models the build reads: assets.js
    // scenePlan) before it; the rest (assets.js LATE), the other tier-A models (world.js streams them nearest first),
    // the coarser LOD levels in view and the country layer after the first frame
    const kitA = import("./assets.js");
    // the catalog's kinds (street trees, boats, animals, the sidewalk crowd) with the scene's data, so the build draws the
    // street trees as they stay (no swap after the first frame) and the start sees their crowns (one start, whatever the network: 8 s at most past the data)
    const life3d = import("./life3d.js"), kindsP = life3d.then((L) => L.prefetch()).catch(() => null);
    const lmReg = K.loadLandmarks().catch((e) => { console.warn("game: no landmarks", e); return null; });
    let late = [];
    const kit = Promise.all([kitA, lmReg, import("./landmarks.js")]).then(([A, reg, LM]) => { A.setAssetTier?.(initTier); const rows = reg?.landmarks.filter((r) => r.scene === id && r.tier !== "C") || [], at = this.opts.under?.at, m = this.entry(id)?.map;
      const far = at && m ? rows.filter((r) => Math.hypot(r.x - (at[0] - m.x) * M_UNIT, r.y - (m.y - at[1]) * M_UNIT) > 120) : []; // (on the way down out of the map: these in their next level, systems/landmarks.js lmLod)
      return A.scenePlan(id, LM.buildModels(rows), LM.buildModels(far)); })
      .then(async (p) => { late = p.late; return (await kitA).loadKit(p.first, (u) => P.set("models", u)); }).finally(() => P.set("models", 1)).catch((e) => console.warn("game: no asset kit", e));
    let look = null, sched = [null, null], relief = null, pop = null; // (sched: the timetables: trains and ferries on them; offline = none)
    const measured = loadMeasured(this.entry(id), new URL("data/game/measured/", document.baseURI).href); // (streets measured from photos: cut into the scene below)
    let coreRoads = null; // (the world core's OSM roads: lanes and widths for the drawn streets, plates and signs; none = class widths)
    try { [C, , look, sched, coreRoads, relief, pop] = await Promise.all(P.each("data", [K.loadCity(id, { prefer: this.entry(id)?.fallback ? "json" : "archive" }), kit, K.loadLook(id), Promise.all([K.loadTransit().catch(() => null), K.loadTravel().catch(() => null)]), this.entry(id)?.open ? null : loadRoads(id, { base: new URL("data/core/roads/", document.baseURI).href }), K.loadRelief?.(id) ?? null, K.loadPop?.(id) ?? null])); C = cutScene({ ...C, coreRoads }, await measured); C = { ...C, ...withMemorials(C, id), look, lmRows: (await lmReg)?.landmarks.filter((r) => r.scene === id && r.tier !== "C") || [], statues: (await lmReg)?.landmarks.filter((r) => r.scene === id && r.tier === "C" && /^Tượng/i.test(r.name) && !/Bồ Câu|Bông lúa/i.test(r.name) && Number.isFinite(r.x)) /* (a figure: not the dove, not the rice ear) */ || [] }; } catch (err) { // the site's own copy first: one request, no archive round trips
      console.warn("game: scene", id, err);
      if (S !== this) return false;
      this.toast(t("This city could not load. Check the connection and try again."));
      this.$(".gm-loading").hidden = !!this.world;
      if (!this.world) this.failed(); // (if the old scene was let go: the message stays, Main menu leaves)
      this.el.classList.remove("gm-xfade");
      return false;
    }
    // ?gpu=webgpu / ?gpu=auto: WebGPU renderer (gpu.js), resolved cleanly above
    if (S !== this) return false;
    if (S !== this) return false; // left while it loaded (Esc during a trip or the first load): no world, no socket
    // G5d: the country stream, the locals and the renderer outlive the scene (nothing re-created, nothing pops)
    this.release();
    this.el.classList.remove("gm-intro");
    await idleTurn();
    if (S !== this) return false;
    this.C = C; this.cityId = id;
    this._mlyCredit = false; this._streamAttr = null;
    let lifeMod = null, lifeVm = null;
    const kinds = await Promise.race([Promise.all([life3d, kindsP]).then(([L, vm]) => { lifeMod = L; lifeVm = vm; return L.kindsFor(C, vm, this.hourMs() ?? Date.now()); }).catch(() => null), new Promise((ok) => setTimeout(ok, 8000, null))]), built = await this.W.buildWorld(C, { onStep: (u) => P.set("build", u), lifeKinds: kinds, canvas: this.canvas, post: initTier !== "clean", gpu, stream: true, renderer: this.renderer, transit: sched[0], travel: sched[1], relief, rim: () => import("./country.js").then((m) => m.rimHeights((x, y) => L.toMap(C, x, y), C.half_m)), land: () => import("./country.js").then((m) => m.landRound((x, y) => L.toMap(C, x, y), C.half_m)), pop, pause: this.below ? underTurn : screenTurn, lodTier: initTier, onMapillary: this.onMapillary.bind(this) });
    if (S !== this) { built.dispose(!!this.renderer && built.renderer === this.renderer); return false; } // (left while it was built)
    this.world = built;
    Promise.all([lmReg, import("./landmarks.js"), K.loadPhysics().catch(() => null)]).then(([reg, LM, D]) => { if (D) LM.setKept(D); built.kept = LM.keeper(reg, id, C.map, C, built.keptFar); });
    const soft = isSoft || (!gpu && isSoftwareGpu(rendererName(this.world.renderer)));
    this._rekind = lifeMod ? (ms) => { if (this.world && this.C) this.world.setLifeKinds?.(lifeMod.kindsFor(this.C, lifeVm, ms ?? Date.now())); } : null;
    // the look (look/shade.js): "real" or "clean" by the ⚙️ choice, the device's tier and the adaptive ladder
    this.look = this.LK.attachLook(this.world, { pref: gfxGet(), explicit: explicitGfx, store: store(), prev: this.lastLook, onTier: (q) => { kitA.then((A) => A.setAssetTier?.(q)).catch(() => {}); this.live?.setQuality?.(q); } }); // (the people follow the tier)
    if (!gpu) this.renderer = this.world.renderer;
    this._syncDrs();
    if (!this.stream) this.stream = this.SM.createStream(this.world, { frame: C.map, scene: C, base: this.world.base, half: C.half_m, landmarks: K.loadLandmarks().catch(() => null), hour: this.fixedHour.bind(this), kick: this.kick.bind(this), onMapillary: this.onMapillary.bind(this), first: this.alone.bind(this) }); // (bound methods: an arrow here would keep this scene's world alive in the stream's options)
    else { this.stream.setFrame(C.map, this.world.base, C.half_m, C); this.stream.attach(this.world); }
    if (this.below && this.opts.under?.at && Math.max(Math.abs(this.opts.under.at[0] - C.map.x), Math.abs(this.opts.under.at[1] - C.map.y)) * 200 < C.half_m) kitA.then((A) => A.holdLate((async () => { while (S === this && this.C === C && (this.below || this.flight)) await new Promise((r) => setTimeout(r, 250)); })()));
    if (gpu) { await this.world.inited; await this.world.ready; if (S !== this) return false; this._syncDrs(); }
    this.world.renderer.setClearColor(this.world.scene.background);
    this.me = this.figure(this.lookCode());
    this.world.scene.add(this.me);
    // where they stood last time in this scene, else (G1.5) a dry sidewalk facing an open view
    const at = this.again || this.save.pos, st = at?.city === id ? L.savedSpot(C, at) : this.world.start;
    [this.px, this.py] = L.freeSpot(st.x, st.y, this.world.block.hit, 1.5); this.camD = this.dist; this.camT = null; this.vel = [0, 0]; this.fresh = true; // (a spawn: 1.5 m clear of every wall, kept so until the first step)
    this.yaw = st.yaw; this.ph = this.face = this.yaw;
    await this.world.arrive?.(this.px, this.py, this.below ? underTurn : screenTurn); if (S !== this || this.C !== C) return false;
    await idleTurn();
    if (S !== this || this.C !== C) return false;
    this.live.onWorld(this.world, C);
    // the rigged figure as soon as the characters load (a failed load: again, app/refetch.js askAgain)
    const figure = (n = 0) => this.live.init(this.lookCode()).then((ok) => {
      if (!ok && S === this && this.C === C) return void askAgain(() => { if (S === this && this.C === C) figure(n + 1); }, n + 1);
      if (ok && S === this && this.C === C) {
        if (!finalFigure(this.me)) this.setLook(this.lookCode());
        const w0 = this.world;
        setTimeout(() => {
          if (S === this && this.C === C && this.world === w0 && !soft && (w0.chain?.() || w0.renderer?.extensions?.has?.("KHR_parallel_shader_compile"))) {
            w0?.compilePending?.(() => new Promise((r) => setTimeout(r, 0)), () => S !== this || this.C !== C, 4);
          }
        }, 60);
      }
    });
    figure();
    if (this.guard && history.state?.gm) try { history.replaceState(history.state, "", this.url(id)); } catch { /* sandboxed */ }
    this.stateIdx = this.app.data.states.findIndex((s) => s.abbr === C.state_abbr);
    if (!this.looking) { this.gs.dispatch({ t: "city", id }); this.keepPos(); }
    this.hooks("entered", id); // (features/hud.js)
    this.$(".gm-city").textContent = this.cityName(id);
    this._occ = undefined; // the note line is rewritten: occupiedHere() adds the country layer's note again if needed
    this._mlyCredit ||= !!(this.world?.stats?.signs?.mapillary);
    this.$(".gm-srclist").hidden = true;
    this.renderCredits(C);
    this.stream.attribution.then((attr) => {
      if (attr && this.C === C) {
        this._streamAttr = attr.slice(Math.max(0, attr.indexOf("produced using")));
        this.renderCredits(C);
      }
    });
    this.setDay();
    this.resize();
    this.entering = true;
    const nextTurn = this.below ? async () => { sliceT = 0; await underTurn(); } : () => new Promise((r) => setTimeout(r, 0));
    try {
      this.update(0, performance.now() / 1000); // place the camera, then pre-warm PBR maps and compile shaders in slices
      const isClean = gfxGet() === "plain" || gfxGet() === "clean" || this.world.lodTier === "clean" || this.look?.state?.().tier === "clean";
      import("./world/ktx2.js").then((k) => k.prewarmKtx2?.()).catch(() => {});
      const big = this.world.nearFirst?.();
      if (!isClean) {
        await this.world.prewarmPbr?.(nextTurn);
        if (S !== this || this.C !== C) return false;
      }
      try {
        const ch = this.world.chain?.() || this.world.look?.chain?.();
        if (ch?.compileAsync) {
          await ch.compileAsync(this.world.renderer, this.world.scene, this.world.camera, nextTurn, () => S !== this || this.C !== C);
        } else if (!gpu && !soft && this.world.renderer.extensions?.has("KHR_parallel_shader_compile")) {
          const { compileSliced } = await import("./post.js");
          await compileSliced(this.world.renderer, this.world.scene, this.world.camera, nextTurn, () => S !== this || this.C !== C, 6);
        } else if (gpu && this.world.renderer.extensions?.has("KHR_parallel_shader_compile")) {
          await this.world.renderer.compileAsync(this.world.scene, this.world.camera);
        }
        // the first frames behind the loading screen, a few new programs and pipelines each (admit.js), WARM_MS at most:
        // what is left then comes in while playing
        P.set("pictures", 0.5);
        const t1 = performance.now();
        if (big) await Promise.race([big, new Promise((r) => setTimeout(r, 2500))]); // (the landmarks around stand in the first picture: 2.5 s at most, a slow line)
        if (S !== this || this.C !== C) return false;
        while (this.below && this.world.feed()) { await nextTurn(); if (S !== this || this.C !== C) return false; }
        for (let most = 1, left = this.world.admits ? 1 : 0; left && performance.now() - t1 < WARM_MS;) {
          await nextTurn();
          if (S !== this || this.C !== C) return false;
          this.clearTop();
          left = this.world.warm(this.camD ?? this.dist);
          most = Math.max(most, left);
          P.set("pictures", 1 - left / most / 2);
        }
        if (soft && !this.world?.admits && S === this && this.C === C && this.world) {
          // On software WebGL (SwiftShader/llvmpipe), warm-draw and flush the GPU queue before
          // hiding .gm-loading so JIT shader compilation finishes inside the load window instead
          // of stalling the first post-load rAF frames.
          await nextTurn();
          if (S === this && this.C === C && this.world) {
            this.clearTop();
            this.world.draw(this.camD ?? this.dist);
            this.world.renderer?.getContext?.()?.finish?.();
          }
        }
      } catch { /* compiled on first draw instead */ }
      if (surfaces) await Promise.race([surfaces, new Promise((r) => setTimeout(r, 4000))]); // (4 s at most past the rest: a slow line)
      P.set("pictures", 1);
      for (const t1 = performance.now(); !this.below && !this.standsHere() && performance.now() - t1 < NEAR_MS;) { // (a player who comes back to a place off the scene's square: its squares first)
        this.stream.update(...L.toMap(C, this.px, this.py), "walk"); await new Promise((r) => setTimeout(r, 50));
        if (S !== this || this.C !== C) return false;
      }
      if (!soft || this.world.admits) await (await kitA).layAll(this.world.camera.position, this.below ? underTurn : screenTurn); // (lamps, rails, signs: they stand in the first picture; without a graphics chip they come in the pictures after it: laying them kept the figure waiting 12 s)
    } finally { this.entering = false; }
    P.set("round", 1);
    if (S !== this || this.C !== C) return false;
    await this.answer("arrive", id); // (features/flight.js: the city view stands ready)
    if (S !== this || this.C !== C) return false;
    this.loadMs = Math.round(performance.now() - t0);
    this.$(".gm-loading").hidden = true; show();
    requestAnimationFrame(() => this.el.classList.remove("gm-xfade"));
    this.room?.close(); this.room = null;
    if (!this.looking) this.connect();
    let stood = null;
    if (soft) {
      // The browser's next turn comes once the picture painted above stands on the screen; asked for at once, the second one kept both back. And a tenth
      // of a second for what waits there (a key, a click): a second picture takes ten seconds and more, and nothing is answered meanwhile.
      this.held = true; stood = new Promise((r) => requestAnimationFrame(() => setTimeout(r, 100))); stood.then(() => { this.held = false; this.kick(); });
    } else {
      this.kick();
    }
    const w = this.world; // after the first frames: the late packs, textures, the country layer — outside rAF turns
    const afterFrame = () => (!this.looked || document.hidden)
      ? new Promise((r) => setTimeout(r, 16))
      : new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    const stop = () => this.world !== w || S !== this;
    (stood || afterFrame()).then(async () => {
      while (!stop() && this.below && !this.near) await new Promise((r) => setTimeout(r, 100)); // (under the map: the way down first, ext/twofive/seam.js)
      if (stop()) return;
      let A = null, packs = [], anP = null;
      try {
        A = await kitA;
        if (stop()) return;
        const order = { animals: 0, vehicles: 1, trees: 2, people: 3, boats: 4 };
        packs = late.filter((p) => p !== "boats" || C.rivers?.length).sort((a, b) => (order[a] ?? 9) - (order[b] ?? 9));
        if (packs[0] === "animals") {
          anP = A.loadPack("animals", { priority: 4 }); // after frame 1 (stays lazy); prio 4 avoids background starvation
          packs = packs.slice(1);
        }
      } catch (e) { console.warn("game: late kit", e); }
      await afterFrame();
      if (stop()) return;
      if (gfxGet() === "plain" || gfxGet() === "clean") w.uploadAll?.(); // (explicit clean pref only; avoids 3+ s SwiftShader stall)
      try {
        if (anP) {
          await anP; // tiny 182 KB (0 images): load and pose before w.late() queues landmarks/LODs
          if (stop()) return;
          w.kitLife();
          w.tick((Date.now() / 1000) % 86400);
        }
      } catch (e) { console.warn("game: late kit", e); }
      if (stop()) return;
      w.late(); // (boats only where the scene has rivers: world.js puts them on C.rivers, nowhere else)
      if (this.live?.prefetchVehicles) {
        const vehTurn = () => new Promise((r) => setTimeout(r, 16));
        Promise.all([A?.waiting(), vehTurn()]).then(() => {
          if (!stop()) return this.live.prefetchVehicles({ yieldFn: vehTurn, isStopped: stop });
        }).catch((e) => console.warn("game: vehicle catalog prefetch", e));
      }
      if (A) {
        try {
          for (const p of packs) {
            await idleTurn();
            if (stop()) return;
            await A.loadPack(p);
            if (stop()) return;
            await nextTurn();
            if (stop()) return;
            w.kitLife();
          }
          if (w.chain?.()) {
            await nextTurn();
            if (stop()) return;
            await w.compilePending?.(nextTurn, stop, 6);
          }
          if (!stop()) this.kick();
        } catch (e) { console.warn("game: late kit", e); }
      }
    });
    return true;
  }
  /** Is the player still without the figure, or the street without people? */
  alone() { return !(this.me?.userData.char && this.live?.crowd); }
  /** What is still loading round the player, on the one sign (ext/loadsign.js). */
  signLoad() {
    const now = performance.now(); if (this.below || now - (this.signT || 0) < 300) return;
    this.signT = now;
    const d = this.stream.detail, squares = (d?.waiting ?? 0) + this.stream.stats.queued, models = this.world.nearModels?.() || 0;
    report("street", squares || models ? { squares, models, place: this.$(".gm-ward")?.textContent || this.cityName() } : null);
  }
  /** Is one so far outside the scene's square that the scene only lends the world (Côn Đảo stands on Cần Thơ's)? Its quests, its arrival and its name are not of where one is then. */
  get away() { return !!this.C && !this.C.open && Math.max(Math.abs(this.px), Math.abs(this.py)) > this.C.half_m + 300; }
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
      if (!b?.classList.contains("gm-notesrc") && !e.target.closest(".gm-srclist")) this.sources(false); // (a tap elsewhere closes the sources)
      if (!b) return;
      if (b.classList.contains("gm-notesrc")) return this.sources();
      const a = b.dataset.act;
      if (a && a !== "settings" && b.closest(".gm-setfoot")) this.panel(false); // (a foot pill: the panel makes way for what it opens)
      if (a === "retry") this.broken === "ask" ? this.rebuild() : location.reload(); // (the address names the place)
      else if (a === "exit") this.leave();
      else if (a === "char") this.charDialog(false);
      else if (a === "account") this.accountDialog();
      else if (a === "settings") this.panel();
      else if (a === "use") this.use();
      else if (a === "close-dialog") { this.draft = null; this.closeDialog(); }
      else this.answer("act", a); // (a feature's button: features/*.js act)
    });
    this.onKey = (e) => {
      if (S !== this || this.below || this.onHold) return;
      // (a capture listener: the atlas's own shortcuts, "/", "?", WASD panning, L, never see a key; Esc goes on to its stack)
      if (e.key !== "Escape") e.stopPropagation();
      if (e.metaKey && e.type === "keydown" && e.key !== "Meta") return; // (⌘P, ⌘F, ⌘M: the browser's; and macOS never tells when such a key is let go)
      if (e.key === "Meta" && e.type === "keyup") this.keys.clear(); // (nor of one let go while ⌘ was down)
      this.el.classList.toggle("gm-tabbed", e.key === "Tab" && e.target === this.canvas); // (the view's ring: only while Tab has just brought the keyboard to it, css.js)
      if (this.capture && e.type === "keydown") return this.capture(e); // (the Controls tab waits for a new key: mode/settings.js)
      const typing = e.target.closest?.("input, select, textarea"), k = e.key.toLowerCase(), en = entryOf(k); // (keys.js: the player's bindings)
      const droneOn = !!this.photo?.isDroneActive?.();
      const dCode = DRONE_VERT[k] || DRONE_ACT[en?.action];
      if (dCode && e.type === "keyup") this.keys.delete(dCode);
      if (dCode && !typing && !this.dialogOpen() && (droneOn || (e.type === "keyup" && this.keys.has(dCode)))) {
        this.inputT = performance.now();
        if (e.type === "keydown") this.keys.add(dCode); else this.keys.delete(dCode);
        e.preventDefault();
        this.kick();
        return;
      }
      if (e.type === "keydown" && !typing && !this.dialogOpen()) {
        this.inputT = performance.now(); // (any game key is input: one a feature claims below too, not only the walk's)
        // (Enter opens the chat: features/chat.js; use is E, keys.js)
        // a feature's own key hook first (features/*.js key): it claims a key only while it needs it, e.g. tag's Y / N on its
        // challenge card, which a bound key's action (the HUD's Y, north-up) would otherwise take (#116's tag regress)
        if (this.answer("key", k)) return;
        if (en?.run) { if (!e.repeat) en.run(this); e.preventDefault(); return; }
      }
      if (k === "escape" && e.type === "keydown" && !e.repeat && !e.isComposing && !this.esc) { e.preventDefault(); return this.back(); } // (/travel has no atlas whose Esc stack would call it)
      const up = e.type === "keyup"; // (a key let go is let go wherever the focus went meanwhile: a box, the gear: else he walks on by himself)
      if (typing && !up) return;
      if (e.isTrusted && !up && !this.imeSaid && /^([^\x00-\x7f]|process)$/.test(k)) { this.imeSaid = true; this.toast(t("A Vietnamese typing tool is on: switch it to English (E) to walk with W A S D, or use the arrow keys.")); }
      const code = MOVE[en?.action] || { arrowup: "f", arrowdown: "b", arrowleft: "l", arrowright: "r" }[k];
      if (!code) return;
      if (!up && code !== "run" && !droneOn && e.target.closest?.("button") && e.target !== this.canvas) return;
      this.inputT = performance.now();
      if (e.type === "keydown") this.keys.add(code); else this.keys.delete(code);
      if (code !== "run" && !typing) e.preventDefault();
      this.kick();
    };
    addEventListener("map-lost", () => { if (S !== this || this.below || performance.now() - (this.lostSaid ?? -1e9) < 3e5) return; this.lostSaid = performance.now(); this.toast(t("Part of the world could not be loaded. Check the connection, then load the page again.")); }, { signal: this.gone.signal }); // (app/refetch.js askAgain has given up)
    addEventListener("keydown", this.onKey, true);
    addEventListener("keyup", this.onKey, true);
    this.onBlur = () => { this.looked = false; this.keys.clear(); if (this.rMouse) { this.rMouse = false; this.hooks("mouseBtn", 2, false); } this.stop(); };
    this.onFocus = () => { this.looked = true; this.kick(); };
    this.onVis = () => { if (document.hidden) { this.stop(); this.keepPos(); this.hooks("hidden"); } else this.kick(); }; // (a closed tab resumes where it stood)
    this.onResize = () => { if (this.below) return; this.resize(); if (!this.entering) this.render(); };
    addEventListener("blur", this.onBlur);
    addEventListener("focus", this.onFocus);
    document.addEventListener("visibilitychange", this.onVis);
    addEventListener("resize", this.onResize);
    // look around: drag on the canvas; wheel / pinch to zoom; LMB quick tap = melee, RMB hold = guard
    const ptrs = new Map();
    let pinch = 0, lDown = null;
    this.rMouse = false;
    const { signal } = this.gone;
    this.canvas.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });
    this.canvas.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button === 2) {
        try { this.canvas.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
        if (!this.photo?.isDroneActive?.()) {
          this.rMouse = true;
          this.inputT = performance.now();
          this.hooks("mouseBtn", 2, true);
        }
        this.canvas.focus({ preventScroll: true });
        this.kick();
        return;
      }
      try { this.canvas.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (e.pointerType === "mouse" && e.button === 0) {
        lDown = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
      }
      this.canvas.focus({ preventScroll: true });
    }, { signal });
    this.canvas.addEventListener("pointermove", (e) => {
      const p = ptrs.get(e.pointerId);
      if (!p) return;
      if (lDown && e.pointerId === lDown.id && Math.hypot(e.clientX - lDown.x, e.clientY - lDown.y) > 6) {
        lDown.moved = true;
      }
      this.inputT = performance.now();
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()], d0 = Math.hypot(a[0] - b[0], a[1] - b[1]);
        ptrs.set(e.pointerId, [e.clientX, e.clientY]);
        const [c, d] = [...ptrs.values()], d1 = Math.hypot(c[0] - d[0], c[1] - d[1]);
        if (pinch) this.dist = Math.max(2.5, Math.min(80, this.dist * (d0 / Math.max(1, d1))));
        pinch = 1;
      } else {
        this.yaw += (e.clientX - p[0]) * 0.006;
        this.pitch = Math.max(this.fp || this.flying || this.photo?.isDroneActive?.() ? -1.1 : 0.02, Math.min(1.45, this.pitch + (e.clientY - p[1]) * 0.004)); // (first person / drone: up to 73° up)
        this.orbitT = performance.now() / 1000; // (the view stays where it was turned: no swing back while dragging or soon after)
        ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      }
      this.kick();
    }, { signal });
    const up = (e) => {
      if (e.pointerType === "mouse" && e.button === 2) {
        if (this.rMouse) { this.rMouse = false; this.hooks("mouseBtn", 2, false); }
        return;
      }
      ptrs.delete(e.pointerId);
      if (ptrs.size < 2) pinch = 0;
      if (lDown && e.pointerId === lDown.id) {
        if (e.type === "pointerup" && !lDown.moved && performance.now() - lDown.t < 260 && !this.dialogOpen() && !this.panelOpen() && !this.photo?.isDroneActive?.()) {
          this.hooks("mouseClick", 0);
        }
        lDown = null;
      }
    };
    this.canvas.addEventListener("pointerup", up, { signal });
    this.canvas.addEventListener("pointercancel", up, { signal });
    this.canvas.addEventListener("wheel", (e) => { e.preventDefault(); if (e.timeStamp - (this.wheelAt ?? -1e9) < 300) { this.wheelAt = e.timeStamp; return; } /* (the tail of the swipe that was turned on the way down: flight.js push) */ this.inputT = performance.now(); const far = this.opts.under ? 30 : 80; /* (over the map the way out leads on up to it: features/flight.js) */ if (e.deltaY > 0 && this.dist >= far) this.hooks("farther", Math.exp(e.deltaY * 0.001)); this.dist = Math.max(2.5, Math.min(far, this.dist * Math.exp(e.deltaY * 0.0015))); this.kick(); }, { passive: false, signal });
  }

  // --- the loop: ≤ 30 fps, nothing while unfocused or hidden -------------------------------------------------------------
  kick() {
    if (this._kickT) { clearTimeout(this._kickT); this._kickT = 0; }
    if (S !== this || this.below || this.onHold || this.held || this.broken || this.raf || !(this.world || this.pv) || document.hidden || !this.looked || (this.entering && this.world && !this.pv)) return;
    this.raf = requestAnimationFrame((ts) => this.frame(ts));
  }
  stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    if (this._kickT) { clearTimeout(this._kickT); this._kickT = 0; }
    this.raf = 0; this._rafPrevTs = 0;
  }
  /** The frame gap: the saved choice (30 / 60); else 60 while the player gives input (a key held,
   *  a drag, the wheel or any game key in the last IDLE_MS), rides / drives or is off the ground (S.air); 30 once idle. The settings' choice sets it. */
  get frameMs() {
    if (this.fps) return 1000 / this.fps;
    const busy = this.keys?.size || this.gp?.state?.active || this.air || Math.abs(this.live?.car?.st.v || 0) > 0.5
      || performance.now() - this.inputT < IDLE_MS;
    return busy ? 1000 / 60 : 1000 / 30;
  }
  set frameMs(ms) { this.fps = ms ? Math.round(1000 / ms) : null; }
  frame(ts) {
    this.raf = 0;
    if (S !== this || !(this.world || this.pv)) return;
    let workMs = 0;
    if (ts - this.last >= due(this.frameMs)) {
      const gap = this._rafPrevTs ? ts - this._rafPrevTs : 0;
      const dt = Math.min(0.1, (ts - (this.last || ts)) / 1000);
      this.last = ts;
      this._rafPrevTs = ts;
      const c0 = performance.now();
      // (an error in a frame is said once and the next frame comes: thrown on, it would end the loop and the picture stand still for good)
      if (this.world) { try { this.update(dt, ts / 1000); } catch (e) { fault("update", e); } this.costU += performance.now() - c0; try { this.render(); } catch (e) { fault("render", e); } try { this.keepOften(ts / 1000); } catch (e) { fault("save", e); } }
      try { this.pv?.render(ts / 1000, dt); } catch (e) { fault("preview", e); }
      workMs = performance.now() - c0;
      this.cost += workMs; this.costN++;
      if (this.drs && this.world && this.frameMs <= 20 && gap > 0) this.drs.sample(gap, this.workMs); // (the gap lies before this frame: with the last one's work)
      this.workMs = workMs;
      if (this.world && this.firstMs == null) this.firstMs = Math.round(performance.now() - this.t0);
      this.frames++;
    }
    if (workMs > 400) {
      if (!this._kickT) this._kickT = setTimeout(() => { this._kickT = 0; this.kick(); }, 0);
    } else {
      this.kick(); // the city is alive (traffic, walkers): frames continue while the window is focused
    }
  }
  hitStop(ms = 48) {
    const v = Math.max(0, Math.min(80, +ms || 0));
    if (v > (this.hitStopMs || 0)) this.hitStopMs = v;
  }
  shake(mag = 0.14, durMs = 260) {
    if (reducedMotion.matches) return; // (the Effects switch; by default the system's setting)
    const m = Math.max(0, Math.min(0.45, +mag || 0));
    const d = Math.max(0.04, Math.min(0.6, (+durMs || 260) / 1000));
    // (blow upon blow would jolt the picture ten times a second for as long as it lasts: one jolt a second at most, a stronger
    // blow meanwhile makes the running one stronger, not longer: WCAG 2.3.1, tools/regress/checks/299_safety.py)
    const now = performance.now(), on = this.shakeT > 0, fresh = now - (this.shakeAt ?? -1e9) >= 1000;
    if (on || fresh) this.shakeMag = Math.max(this.shakeMag || 0, m);
    if (!fresh) return;
    this.shakeAt = now;
    this.shakeDur = Math.max(this.shakeDur || 0, d);
    this.shakeT = Math.max(this.shakeT || 0, d);
  }
  update(dt, ts) { const w = this.world; w?.asks?.(true); try { return this.reckon(dt, ts); } finally { w?.asks?.(false); } } // (world.js surface)
  reckon(dt, ts) {
    if (this.answer("aloft", dt)) return; // (features/flight.js: the city view, before a place is chosen)
    const rawDt = dt;
    if (rawDt > 0) this._stepDt = rawDt;
    if (this.hitStopMs > 0) {
      this.hitStopMs = Math.max(0, this.hitStopMs - rawDt * 1000);
      dt = rawDt * 0.12;
    }
    const k = this.keys;
    const gp = this.gp?.poll();
    const uiOpen = this.dialogOpen() || this.panelOpen();
    const drone = !!this.photo?.isDroneActive?.();
    if (gp?.active) this.inputT = performance.now();
    if (gp && !uiOpen && (gp.camX || gp.camY)) {
      this.yaw += gp.camX * 2.4 * dt;
      this.pitch = Math.max(this.fp || this.flying || drone ? -1.1 : 0.02, Math.min(1.45, this.pitch + gp.camY * 1.6 * dt));
      this.orbitT = ts;
    }
    const ix = drone ? 0 : (((k.has("r") ? 1 : 0) - (k.has("l") ? 1 : 0)) || (!uiOpen && gp ? gp.moveX : 0));
    const iy = drone ? 0 : (((k.has("f") ? 1 : 0) - (k.has("b") ? 1 : 0)) || (!uiOpen && gp ? gp.moveY : 0));
    const run = !drone && (k.has("run") || (!uiOpen && gp ? gp.throttle > 0.45 : false));
    const follow = !(ts - (this.orbitT ?? -Infinity) < 4); // (the camera comes round behind on its own only 4 s after the last look-around)
    const car = this.live.car;
    if (gp && !uiOpen && !drone) {
      if (gp.lbPressed) this.swapShoulder();
      if (gp.rbPressed) this.nextView();
      if (car) {
        if (gp.blockPressed) this.use();
        if (gp.bikeOrHonkPressed) entryOf(keyOf("horn"))?.run?.(this);
      } else {
        if (gp.jumpPressed) this.answer("key", keyOf("jump"));
        if (gp.blockPressed) this.answer("key", keyOf("block"));
        if (this._gpPrev.block && !gp.block && this.livingData) {
          this.livingData.blockHeld = false;
        }
        if (gp.actionPressed) {
          if (this.near && this.near.kind !== "callbike") this.use();
          else entryOf(keyOf("punch"))?.run?.(this);
        }
        if (gp.bikeOrHonkPressed) entryOf(keyOf("bike"))?.run?.(this);
      }
      this._gpPrev.block = gp.block;
    } else if (this._gpPrev) {
      this._gpPrev.block = false;
    }
    let s = null, g, moved = 0;
    const pace = this.swim ? SWIM : paceOf(lookChar(this.lookCode()).id), fx0 = this.px, fy0 = this.py; // (in the water: the swim)
    if (car) this.vel[0] = this.vel[1] = 0;
    const held = !drone && this.phys?.waits?.(dt), lm = drone || held ? null : this.answer("livingMove", dt, ts); // (held: just set down here, the things round them are still being made bodies)
    if (held) {
      this.vel[0] = this.vel[1] = 0; if (car) { this.live.set(); this.px = car.st.x; this.py = car.st.y; }
      g = (car && VKINDS[car.st.kind]?.watercraft ? this.world.water?.(this.px, this.py) : null) ?? this.world.surface(this.px, this.py) + (this.feetZ || 0);
    } else if (drone) {
      this.vel[0] = this.vel[1] = 0;
      g = this.world.surface(this.px, this.py);
      const wl = this.world.water?.(this.px, this.py) ?? null;
      if (wl != null && this.sink) g += Math.max(0, wl - this.swimD() - g) * this.sink;
    } else if (car && !lm) { // G5d: riding any vehicle (drive/vehicle.js): forward / back = pedal / brake, left / right = steer
      const di = this.answer("driveInput") || {};
      const gpGas = !uiOpen && gp ? Math.max(gp.throttle || 0, Math.max(0, gp.moveY || 0)) : 0;
      const gpBrk = !uiOpen && gp ? Math.max(gp.brake || 0, Math.max(0, -(gp.moveY || 0))) : 0;
      const driveEv = this.live.drive(dt, touchInput({
        stickX: ix,
        gas: Math.max(0, iy, gpGas),
        brake: Math.max(0, -iy, gpBrk),
        boost: run,
        ...di,
        handbrake: !!(di.handbrake || (!uiOpen && gp?.handbrake)),
        honk: !!(di.honk || (!uiOpen && gp?.bikeOrHonkPressed)),
      }));
      this.hooks("drive", driveEv, dt);
      if (this.live.car) {
        this.px = car.st.x; this.py = car.st.y; this.ph = this.face = toYaw(car.st.h);
        if (follow && Math.abs(car.st.v) > 2) this.yaw += wrapA(this.ph - this.yaw) * Math.min(1, dt * 3); // the camera swings in behind (~0.3 s), unless the player is looking around
        g = (VKINDS[car.st.kind]?.watercraft ? (this.world.water?.(this.px, this.py) ?? this.world.surface(this.px, this.py)) : this.world.surface(this.px, this.py) + this.live.offGround()) + (car.st.bob || 0);
      } else {
        g = this.world.surface(this.px, this.py) + (this.leap?.b.air ? this.leap.b.z : 0); // (thrown off over a river: the view stays up with him)
      }
    } else if (lm) {
      this.vel[0] = this.vel[1] = 0;
      this.px = lm.x; this.py = lm.y; this.ph = this.face = lm.yaw ?? this.ph;
      this.leap = this.pose = null; this.air = false; this.feetZ = 0; // (hit in the middle of a jump: the jump is over, nobody goes on with it from where it was once they are up)
      g = this.world.surface(this.px, this.py) + (lm.z || 0);
      this.me.position.set(this.px, g, -this.py);
      this.me.rotation.y = Math.PI - this.face;
      moved = lm.speed || 0;
    } else {
      let sp = pace[run ? 1 : 0];
      if (!this.swim) { // the pace builds up (logic.js footPace) from the speed made last frame toward the keys' heading
        const d = L.step(0, 0, [ix, iy], this.yaw, 1, 1, Infinity) || [0, 0], n = Math.hypot(d[0], d[1]), r = this.foot ||= { v: 0, t: 0 };
        sp = n ? L.footPace(r, pace, run, Math.min(this.made || 0, (this.vel[0] * d[0] + this.vel[1] * d[1]) / n), dt) : (r.v = r.t = 0, sp);
      }
      if (this.brace != null) sp = Math.min(sp, this.brace); // (features/superhero.js: winding up a blow, dealing one, down on one knee)
      if (this.wade) sp *= 1 - 0.55 * this.wade;
      // a stop (no key, still moving): the deceleration ends in step with the feet (live.js stopTau: the body comes to rest
      // as the gait reaches its next feet-under-the-body phase), not mid-stride with a foot to slide back under it
      const v0 = Math.hypot(this.vel[0], this.vel[1]);
      if (ix || iy || v0 < 0.3 || this.swim) this.stopTau = null; else this.stopTau ??= this.me.userData.stopTau?.(v0) ?? null;
      s = L.glide(this.px, this.py, this.vel, [ix, iy], this.yaw, sp, dt, this.stream?.detail ? Infinity : this.C.half_m, this.swim ? SWIM_TAU : this.stopTau ?? undefined); // (C14: on past the square, on the street tiles and the country layer's ground; inertia: logic.js glide; the water's drag: slower)
      if (follow && s && iy > 0 && ix) this.yaw += wrapA(s[2] - this.yaw) * Math.min(1, dt * 2); // forward + a side: the view turns with the walk (keys alone can steer), unless the player is looking around
      const fg = this.answer("move", dt, s); // (features/jump.js: a jump, a roof; it moved the player)
      if (fg !== undefined) g = fg;
      else if (s) { // buildings block the way: slide along a wall, or stop (and still turn)
        const W = this.world, own = W.occupant?.(this.px, this.py, 0.4); // (never through a thing; out of one it stands in)
        const fx = this.px, fy = this.py;
        [this.px, this.py] = L.slide(this.px, this.py, s[0], s[1], W.solid ? (x, y, r) => W.solid(x, y, r, own, null, fx, fy, true) || (this.swim && quayAhead(fx, fy, x, y, W.water, W.surface)) : W.block.hit); // (water is no wall: the player swims; a quay too high for him is one)
        this.ph = s[2]; this.fresh = false;
      } else if ((this.inT = (this.inT || 0) + dt) > 0.5) { // standing still: inside a footprint, or a spawn the street tiles drew walls around? out to the nearest free spot
        this.inT = 0;
        const r = this.fresh ? 1.5 : 0.3;
        const hit = this.fresh ? this.world.block.hit : this.world.block.built; // (a spawn clear of the water too; later the water is swum, never a wall to be pushed out of)
        if (hit(this.px, this.py, r)) [this.px, this.py] = L.freeSpot(this.px, this.py, hit, r);
        else if (!this.feetZ && this.world.shutIn?.(this.px, this.py)) [this.px, this.py] = L.freeSpot(this.px, this.py, (x, y, q) => this.world.solid(x, y, q) || this.world.shutIn(x, y), 0.4); // (set down inside a landmark's podium or behind its wall, whose model came later: out of it)
      }
      if (!this.feetZ) { const to = this.world.shove?.({ x: this.px, y: this.py, r: 0.3, z0: 0, z1: 1.7 }, (x, y) => !this.world.solidStill(x, y, 0.3, null, 0, true)); if (to) { this.px += to[0]; this.py += to[1]; } } // (a train, a boat or an animal comes upon the player: aside, never through)
      if (!this.feetZ && !this.swim && !this.cafe) { const q = this.world.beside?.(this.px, this.py, 0.22, true); if (q && !this.world.block.built(this.px + q[0], this.py + q[1], 0.25)) { this.px += q[0]; this.py += q[1]; } } // (thrown off, let down or got off with a shoulder in a post or a low wall: out to its skin)
      if (!this.feetZ && !this.swim && !this.cafe) { const q = this.world.beside?.(this.px, this.py, 0.12, null); if (q) { const n = Math.hypot(...q), k = Math.min(1, (3 * dt) / n), x = this.px + q[0] * k, y = this.py + q[1] * k; if (!this.world.block.built(x, y, 0.2)) { this.px = x; this.py = y; } } } // (come down or got up in a row of motorbikes, in someone who sits there: out of it, at 3 m/s; a push at its skin is none of this)
      if (fg === undefined) g = this.world.surface(this.px, this.py);
      // swimming (the reference's: the feet SWIM_D under the surface, the head just above it): the body eases down into
      // the water and up out of it at the shore (SWIM_EASE), never a jump; a fall ends on the water as on the ground
      const wl = fg === undefined ? this.world.water?.(this.px, this.py) ?? null : null;
      if (wl != null) this.wl = wl;
      this.swim = wl != null;
      this.sink = (this.sink || 0) + ((this.swim ? 1 : 0) - (this.sink || 0)) * (1 - Math.exp(-dt / SWIM_EASE));
      if (this.sink < 1e-3) this.sink = 0; else g = wade(this.me.position.y, g, this.wl, this.swimD(), this.swim, !!this.fall, dt); // (social/swim.js)
      let bed; this.wade = fg === undefined && wl == null && this.stream?.pondAt && g - (bed = this.stream.heightAt(this.px, this.py) ?? g) < 0.4 ? this.stream.pondAt(this.px, this.py) : 0; if (this.wade) g = bed - this.wade; /* (a street square's surface is laid 0.3 m over the country's ground) */ // (a pond or a ditch is waded through on its bed, not walked over; off a road or a bridge over it)
      this.fall = fg === undefined ? L.stepDown(this.fall, this.px, this.py, g, dt) : null; // (off a quay or a kerb: down as a body falls)
      if (this.fall) g = this.fall.z;
      moved = dt > 0 ? Math.hypot(this.px - fx0, this.py - fy0) / dt : 0; // (against a wall: the feet stop with the body)
      this.made = moved;
      moved *= this.phys?.share ?? 1; // (against a thing that gives way only slowly: physics/street.js)
      const under = this.swim && g <= this.wl; // (off a quay he splashes where he meets the water, not at the edge)
      if (under && !this._wasSwim) { this.world?.splash?.(this.px, this.py, 1.35 + Math.max(0, (this.fall?.v || 0) - 2) / 3); this._swimRipT = 0; }
      else if (!this.swim && this._wasSwim) { this.world?.splash?.(this.px, this.py, 0.85); this._swimRipT = 0; }
      this._wasSwim = under;
      this.world.setSwimmer?.(this.sink > 0 ? this.me : null); // (the water shows their body: systems/ground.js)
      if (this.swim) {
        this._swimRipT = (this._swimRipT || 0) + dt;
        if (moved > 0.35 && this._swimRipT >= 0.42) { this.world?.splash?.(this.px, this.py, 0.72); this._swimRipT = 0; }
        else if (this._swimRipT >= 1.15) { this.world?.splash?.(this.px, this.py, 0.35); this._swimRipT = 0; }
      }
      this.face = L.turnFace(this.face ?? this.ph, this.ph, pace[run ? 1 : 0], dt); // (the figure turns toward the heading at a capped rate)
      if (!this.live?.car) { this.me.position.set(this.px, g, -this.py); this.me.rotation.y = Math.PI - this.face; } // (got in just now, in livingMove: he hangs on the seat, a place in the street would be hundreds of metres beside it for one picture)
    }
    const pose = car ? null : lm?.clip || (this.sink > 0.5 && this.me.position.y < this.wl - 0.6 ? "swim" : this.pose || null); // (the air's poses: features/jump.js; the swim; pillion seat)
    // (the gait strides at the speed along the figure's facing, backwards while it still faces away in a 180° turn: the
    // stance foot stays planted; striding on at the body's speed slid it 1.85 m over a walking 180°)
    this.world.stand?.(this.px, this.py, g); // (on a bridge or under it: what the next step stands on)
    const footGround = (!car && !this.swim && this.world?.surface) ? (wx, wz) => (this.feetZ || this.wade ? this.me.position.y : this.world.surface(wx, -wz)) : null; // (on a roof that is his ground: with the street's the figure stood down inside the house; wading, the pond's bed: the feet were planted on the water)
    const nearLook = (!car && this.near?.x != null && Math.hypot(this.near.x - this.px, this.near.y - this.py) < 6)
      ? { x: this.near.x, y: (this.world?.surface?.(this.near.x, this.near.y) ?? g) + 1.15, z: -this.near.y }
      : null;
    this.me.userData.anim?.(dt, Math.min(1, moved / pace[run ? 1 : 0]), run, { v: car ? 0 : moved * Math.cos((this.face ?? this.ph) - this.ph), pose, rate: pose === "swim" ? SWIM[0] : 0, living: this.livingPose || null, footGround, lookTarget: this.livingPose?.lookTarget || nearLook });
    const hx = this.px, hy = this.py; this.hooks("frame", dt); // (features/hud.js: the minimap)
    if (!this.live?.car && !drone && Math.hypot(this.px - hx, this.py - hy) > 1) { this.fall = null; g = this.world.surface(this.px, this.py) + (this.feetZ || 0); this.me.position.set(this.px, g, -this.py); } // (set down elsewhere by a feature, the clinic's door: on the ground of there, the view too)
    const clock = (Date.now() / 1000) % 86400; // shared clock: every screen shows the same traffic
    try { this.live.frame(dt, clock, this.world.camera.position); } catch (e) { fault("live", e); } // (syncs liveTrafficIds before world.tick draws traffic)
    if (this.air && this.feetZ) { const to = this.world.shove?.({ x: this.px, y: this.py, r: 0.3, z0: this.feetZ, z1: this.feetZ + 1.7 }, (x, y) => !this.world.block.built(x, y, 0.3), null); if (to) { this.px += to[0]; this.py += to[1]; } } // (who comes down does so beside what has just driven under him: the jump looked at where it was a frame ago)
    this.world.tick(clock);
    const [mx, my] = L.toMap(this.C, this.px, this.py); // G5d: the country layer streams around the player, everywhere
    if (!this.entering) try { this.stream.update(mx, my, "walk"); } catch (e) { fault("stream", e); }
    this.signLoad();
    this.occupiedHere(mx, my);
    // peers: ease toward their last position
    for (const p of this.peers.values()) {
      if (!p.g) continue;
      p.cx += (p.x - p.cx) * Math.min(1, dt * 6); p.cy += (p.y - p.cy) * Math.min(1, dt * 6);
      if (!p.ridingTo) {
        const pg = this.world.surface(p.cx, p.cy);
        p.g.position.set(p.cx, pg, -p.cy); p.g.rotation.y = Math.PI - p.r;
        p.g.userData.anim?.(dt, Math.hypot(p.x - p.cx, p.y - p.cy) > 0.3 ? 1 : 0, Math.hypot(p.x - p.cx, p.y - p.cy) > 3);
        p.lab.position.set(p.cx, pg + (p.g.userData.top ?? TOP) + GAP_M, -p.cy);
      }
      if (!p.ridingTo || p.ridingTo !== this.myId) {
        p.g.visible = p.lab.visible = !this.hidePeers && Date.now() - p.seen < 20000 && Math.hypot(p.cx - this.px, p.cy - this.py) < 450;
      }
    }
    if (this.bubbles.length) this.bubbles = this.bubbles.filter((b) => {
      if (Date.now() > b.until) { this.world.scene.remove(b.s); b.s.material.map.dispose(); b.s.material.dispose(); return false; }
      const who = b.id === "me" ? { cx: this.px, cy: this.py } : this.peers.get(b.id);
      if (who) b.s.position.set(who.cx, this.world.ground(who.cx, who.cy) + ((b.id === "me" ? this.me : who.g)?.userData.top ?? TOP) + GAP_M, -who.cy);
      return true;
    });
    // camera: third person behind the player; the arm stops short of the first building volume on it (scene blocks
    // and the street tiles' buildings), so the camera is never inside or behind a wall (no persistent dither: the
    // see-through hole is off, world/materials.js HOLE)
    if (drone) {
      const df = ((k.has("f") ? 1 : 0) - (k.has("b") ? 1 : 0)) || (!uiOpen && gp ? gp.moveY : 0);
      const dr = ((k.has("r") ? 1 : 0) - (k.has("l") ? 1 : 0)) || (!uiOpen && gp ? gp.moveX : 0);
      const du = (k.has("du") ? 1 : 0) - (k.has("dd") ? 1 : 0);
      const dSprint = !uiOpen && gp ? gp.throttle > 0.45 : false;
      const W = this.world;
      const dEnv = {
        ground: (x, y) => Math.max(W.ground(x, y), W.water?.(x, y) ?? -Infinity),
        hit: (x, y, r) => (W.block?.built || W.block?.hit)?.(x, y, r) ?? false,
        top: (x, y, r) => W.block?.top?.(x, y, r) ?? 0,
      };
      const d = this.photo.stepDrone(dt, { forward: df, right: dr, up: du, sprint: dSprint, yaw: this.yaw, pitch: this.pitch }, dEnv);
      if (d) {
        this.me.visible = true;
        const dg = W.ground(d.x, d.y);
        const sy = Math.sin(d.yaw), cy = Math.cos(d.yaw);
        if (this.photo.getDroneView?.() === "fpv") {
          const cp = Math.cos(d.pitch), spPitch = Math.sin(d.pitch);
          const gx = d.x + sy * 0.25, gy = d.y + cy * 0.25, gz = d.z - 0.05;
          W.camera.position.set(gx, gz, -gy);
          W.camera.lookAt(gx + sy * cp * 10, gz - spPitch * 10, -(gy + cy * cp * 10));
        } else {
          const pChase = Math.max(-0.85, Math.min(1.35, d.pitch)), cpC = Math.cos(pChase), spC = Math.sin(pChase), chaseD = 4.2;
          const rawX = d.x - sy * cpC * chaseD, rawY = d.y - cy * cpC * chaseD, rawZ = d.z + spC * chaseD + 0.35;
          const cg = dEnv.ground(rawX, rawY), safeZ = Math.max(cg + 0.6, rawZ);
          const rayF = W.block?.ray ? W.block.ray(d.x, d.y, Math.max(0.2, d.z - dg), rawX, rawY, Math.max(0.2, safeZ - cg)) : 1;
          const f = rayF < 1 ? Math.max(0.25, rayF * 0.9) : 1;
          const cx = d.x + (rawX - d.x) * f, cy2 = d.y + (rawY - d.y) * f, cz = d.z + (safeZ - d.z) * f;
          W.camera.position.set(cx, Math.max(dEnv.ground(cx, cy2) + 0.6, cz), -cy2);
          W.camera.lookAt(d.x, d.z + 0.05, -d.y);
        }
        this.camD = Math.max(16, d.alt * 1.5);
        if (Math.abs(this.fov - W.camera.fov) > 0.01) { W.camera.fov = this.fov; W.camera.updateProjectionMatrix(); }
        W.view(d.x, d.y, dg);
      }
    } else {
      const fp = this.fp && !car; // first person (V, mode/settings.js firstPerson): on foot only
      this.me.visible = !fp;
      if (fp) { // the eye at the head, looking along the view's heading; a drag up or down tilts it (pitch, from the arm's rest)
        const e = g + EYE, d = Math.max(-1.3, Math.min(1.3, this.pitch - L.CAM.pitch)), sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
        this.camT = null; this.camF = 1; this.camD = 8; // (the post chain's focus: the street a few steps ahead sharp)
        this.world.camera.position.set(this.px, e, -this.py);
        this.world.camera.lookAt(this.px + sy * Math.cos(d), e - Math.sin(d), -(this.py + cy * Math.cos(d)));
      } else {
        const B = this.world.block, sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), ty = g + L.CAM.aim;
        // over a shoulder (O, mode/settings.js swapShoulder): the rig moves SHOULDER m to the player's right or left, short of a wall
        const so = (this.shoulder || 0) * SHOULDER, q0 = 1 + 0.2 / (Math.abs(so) || 1), sh = so ? B.ray(this.px, this.py, L.CAM.aim + (this.feetZ || 0), this.px + cy * so * q0, this.py - sy * so * q0, L.CAM.aim + (this.feetZ || 0)) : 0; // (looked at 0.2 m past it)
        const sf = Math.max(0, Math.min(1, (sh - 1) * q0 + 1)), tx = this.px + cy * so * sf, py = this.py - sy * so * sf, tz = -py;
        // trailing follow (logic.js CAM_LAG): the boom hangs from a pivot that eases after the player, so a run pulls the view
        // out a little and a turn swings it round; a jump (a spawn, a trip, getting on a vehicle far off) snaps it
        const P = (this.camT ||= [tx, py, ty]);
        if (!(dt > 0) || Math.hypot(P[0] - tx, P[1] - py, P[2] - ty) > 25) { P.splice(0, 3, tx, py, ty); this.camArm = null; }
        else { const k = 1 - Math.exp(-dt / L.CAM_LAG); P[0] += (tx - P[0]) * k; P[1] += (py - P[1]) * k; P[2] += (ty - P[2]) * k; }
        const lx = P[0] - tx, ly = P[1] - py, lz = P[2] - ty;
        const want0 = car ? Math.max(this.dist, VKINDS[car.st.kind].bike ? 6 : 9) : this.flying ? Math.max(this.dist, 7) : this.dist * (1 - (1 - SWIM_CAM) * (this.sink || 0));
        const want = this.camW = !this.camArm || !(dt > 0) || this.camW == null ? want0 : this.camW + (want0 - this.camW) * (1 - Math.exp(-dt * 6)); // (getting on or off: the arm grows or shortens, no cut)
        const mv = dt > 0 && this.camAt && Math.hypot(this.px - this.camAt[0], this.py - this.camAt[1]) < 3 ? [(this.px - this.camAt[0]) / dt, (this.py - this.camAt[1]) / dt] : [0, 0]; this.camAt = [this.px, this.py];
        const sg = this.world.surface(this.px, this.py) - this.world.floor(this.px, this.py), hz = Math.max(sg, g - this.world.floor(this.px, this.py)); // (on a roof or in the air, the arm starts at the head; roofs are measured from the ground, a road lies 0.3 m under it, a bridge's deck far over it)
        const g00 = this.world.floor(this.px, this.py); let ex = 0, ey = 0, ez = 0, len = want;
        if (!this.trees || !(Math.hypot(this.trees.x - tx, this.trees.y - py) < 3) || this.trees.n++ > 60 || this.trees.r < want) this.trees = { x: tx, y: py, r: want, n: 0, at: this.crowns(tx, py, want + 12) }; // (asked again after 3 m or a second)
        const trees = this.trees.at, about = lying(this.phys, tx, py, this.world.surface(tx, py), want + 2); if (this.superhero) for (const b of this.live?.struckBy?.(tx, py, want) || []) if (b.L > 2.5) about.push({ ...b, z0: 0, z1: b.H, wall: true, moves: true }); if (this.superhero) for (const c of this.world.measured?.parked?.list() || []) if (c.kind === "sedan" && Math.hypot(c.x - tx, c.y - py) < want + 3) about.push({ x: c.x, y: c.y, h: c.h, L: 4.5, W: 1.8, z0: 0, z1: 1.5, wall: true, moves: true }); // (the measured street's parked cars are in no other list) // (what was thrown about: the arm goes over it or round it)
        const low = (x, y) => { const s = this.world.surface(x, y), l = this.world.land(x, y); return s > l && s - l < 1.5 ? s : l; }; // (a street graded into a slope lies over the land: the camera sank 0.46 m into one in Lai Châu; more than 1.5 m over it is a deck, the camera may be under that)
        const under = (x, y) => Math.max(low(x, y), this.world.water?.(x, y) ?? -Infinity); // (a hill or a lake's face, no bridge's deck)
        const falls = car ? this.live.falls() : this.leap?.b.air ? -this.leap.b.vz : this.fall?.v || 0; // (m/s down)
        /** The arm at pitch p, swung w round the player → the metres of it clear of the buildings (m metres past its end and round it). */
        const row = []; // (the ground under the arm as it is taken: asked for once, for its narrow and for its wide cone)
        const cast = (p, w, m = 0.3, step = 0.25, s = 0) => { // (s: as the player will be in s seconds)
          const ax = tx + mv[0] * s, ay = py + mv[1] * s; if (s && B.ray(tx, py, L.CAM.aim + hz, ax, ay, L.CAM.aim + hz, 0.05, 0.1, 0.1) < 1) return Infinity; // (a wall is in between: they will not be there)
          const dz = s ? Math.min(0, Math.max(under(ax, ay) - g, -(falls + 4.9 * s) * s)) : 0, z0 = L.CAM.aim + hz + dz + g00 - this.world.floor(ax, ay); // (off a ledge or a quay he will be lower, with its wall behind him)
          const c = Math.cos(p) * want;
          ex = lx - Math.sin(this.yaw + w) * c; ey = ly - Math.cos(this.yaw + w) * c; ez = lz + Math.sin(p) * want; len = Math.hypot(ex, ey, ez);
          const tip = m < 0.3 ? m : 0.8, near = B.wall(ax, ay, tip), m1 = near ? Math.max(0, near.d - 0.03) : tip; // (who stands or rides beside a wall: it is beside the arm, not across it)
          const q = 1 + m / len, r = B.ray(ax, ay, z0, ax + ex * q, ay + ey * q, L.CAM.aim + hz + dz + ez * q + g00 - this.world.floor(ax + ex * q, ay + ey * q), /* (heights are over the ground of the place: on a slope the houses behind stand higher or lower) */ step, Math.min(m, m1), m1); // (a cone, 0.8 m wide of the tip: a corner that comes in from the side is seen before it is there)
          // (nor in a tree beside or behind him: the arm goes past its crown as past a wall's corner)
          const c1 = trees.length && m >= 0.3 ? crownRay(trees, ax, ay, ty + dz, ex, ey, ez, 0.3) : 1; // (at once only for a wall, m 0.1: leaves and a trunk he passes are come in for over a quarter of a second)
          let i = 0; const c2 = L.hillRay(step < 0.1 && !s ? (x, y) => (row[i] !== undefined ? row[i++] : (row[i++] = under(x, y))) : under, ax, ay, L.CAM.aim + hz + dz + g00 - under(ax, ay), ex, ey, ez, m < 0.3 ? 0.1 : 0.6, step < 0.1 ? 20 : 6 /* (the arm as it is taken: every 0.3 m; a step in the ground between two places a metre apart let the camera into it) */, Math.min(1, r < 1 ? Math.max(0, r * (len + m) - m) / len : 1, c1)); // (nor in the hill behind him: going down a slope it hung under the ground and saw the grass from below)
          return Math.min(r < 1 ? Math.max(0, r * (len + m) - m) : Infinity, c1 < 1 ? Math.max(0, c1 * len) : Infinity, c2 < 1 ? Math.max(0, c2 * len) : Infinity);
        };
        /** … and clear of what was thrown about, seen from his head and from his hips: only to choose the way round (the arm is not cut short by it while it moves). */
        const clear = (p, w) => { const c = cast(p, w); return about.length ? Math.min(c, ...[0, 0.8].map((low) => { const q = L.armShare([tx, py, L.CAM.aim - low + hz - sg], [ex, ey, ez + low], 1, about, 0.2); return q < 1 ? q * len : Infinity; })) : c; };
        // a wall behind: a little steeper, swung a little along the wall, a shorter arm: the least of the three together
        // (logic.js fitArm), eased to; the arm shortens to 0.3 m off a wall within ~0.1 s and at once to 0.1 m, so it is never in one
        const cur = this.camArm, snap = !cur || !(dt > 0), to = L.fitArm(clear, this.pitch, Math.min(want, 6), cur);
        // (eased twice, the goal and then the arm: it starts and stops softly, whatever the goal does from frame to frame)
        const ke = snap ? 1 : 1 - Math.exp(-dt * 8), soft = (a, b, k) => a + (b - a) * k;
        const g0 = snap ? to[0] : soft(cur[2], to[0], ke), g1 = snap ? to[1] : soft(cur[3], to[1], ke);
        this.camArm = snap ? [...to, ...to] : [soft(cur[0], g0, ke), soft(cur[1], g1, ke), g0, g1];
        const [au, aw] = this.camArm, had = new Map(), share = (m, s = 0) => { let f = s ? undefined : had.get(m); if (f === undefined) { const c = cast(this.pitch + au, aw, m, 0.05, s); f = c < len ? Math.max(0.05, c) / len : 1; if (!s) had.set(m, f); } return f; }, quick = Math.hypot(...mv) > 4, f = Math.min(share(0.3), quick ? share(0.3, 0.2) : 1, quick ? share(0.3, 0.4) : 1, quick && under(tx + mv[0] * 0.6, py + mv[1] * 0.6) < g - 1 ? share(0.3, 0.6) : 1 /* (a ledge ahead: a car's long arm needs longer) */); // (the share of the arm left clear of the walls)
        const F = snap || this.camF === undefined ? [f, f] : [soft(this.camFg ?? f, f, 1 - Math.exp(-dt * (f < this.camF ? 25 : 5)))]; this.camFg = F[0]; // (in fast, out gently)
        this.camF = F[1] ?? Math.min(share(0.1), Math.max(this.camF - dt * 2.5, soft(this.camF, F[0], 1 - Math.exp(-dt * (F[0] < this.camF ? 25 : 5))))); // (seen 0.4 s ahead: the whole arm comes in over those 0.4 s, not two metres of it in the first frame; a wall that is there, at once)
        // and out of what stands or comes (logic.js armShare): eased within 0.6 m of it, never nearer than 0.12 m
        const B2 = [...(this.world.aloft?.(tx, py, Math.hypot(ex, ey) + 2) || []), ...about.filter((b) => !b.moves)]; // (as far as the arm reaches: it trails)
        { const o = [tx, py, L.CAM.aim + hz - sg], e = [ex, ey, ez], far = share(0.1), at = L.armShare(o, e, this.camF, B2, 0.6, far) - this.camF; const b0 = this.camB || 0, k = (dt * 15) / len; this.camB = snap ? at : Math.max(b0 - k, Math.min(b0 + k, soft(b0, at, 1 - Math.exp(-dt * 14)))); /* (what comes to rest beside the arm, or into its way or out of it, moves it at 15 m/s at most, not over two metres in a frame) */ const to = L.armShare(o, e, Math.min(far, this.camF + this.camB), B2, 0.12, far); this.camS = snap || this.camS === undefined ? to : L.armGlide(this.camS, to, k, o, e, B2, far); }
        this.me.visible = len * this.camS > 0.65; // (closer, the figure would fill the view)
        this.camD = len * this.camS; this.camE = [ex, ey, ez]; // (the arm as wanted, whole: dev/probe3d.js)
        const vx = tx + ex * this.camS, vy = py + ey * this.camS, vz = Math.max(ty + ez * this.camS, low(vx, vy) + 0.3);
        this.world.camera.position.set(vx, vz, -vy); // (over a hillside that rises behind)
        this.world.camera.lookAt(tx, ty, tz);
      }
      if (this.shakeT > 0) {
        this.shakeT = Math.max(0, this.shakeT - rawDt);
        this.shakePhase += rawDt * 18; // (up and down 4.9 times a second, under three times in the longest jolt; at 58 a night's lamps and windows crossed the same spot over and over: 4 flashes in a second over 40 % of the window, 299_safety.py)
        const sk = this.shakeDur > 0 ? (this.shakeT / this.shakeDur) ** 2 : 0;
        const amp = this.shakeMag * sk * 0.24;
        if (amp > 1e-4) {
          this.world.camera.translateX(Math.sin(this.shakePhase * 1.13) * amp);
          this.world.camera.translateY(Math.cos(this.shakePhase * 1.71) * amp * 0.72);
        }
        if (this.shakeT <= 0) { this.shakeMag = 0; this.shakeDur = 0; }
      }
      // the field of view widens a little with speed: +2° running, up to +8° at a vehicle's speed
      const sp = car ? Math.abs(car.st.v) : moved, fovT = this.fov + (car ? 8 * Math.min(1, sp / 12) : this.flying ? 14 * Math.min(1, sp / 60) : sp > pace[0] + 0.5 ? 2 : 0);
      const cam = this.world.camera, fv = cam.fov + (fovT - cam.fov) * (dt > 0 ? 1 - Math.exp(-dt / 0.3) : 1);
      if (Math.abs(fv - cam.fov) > 0.01) { cam.fov = fv; cam.updateProjectionMatrix(); }
      const hs = this.C.half_m;
      if (Math.abs(this.px) < hs && Math.abs(this.py) < hs) this.world.view(this.px, this.py, g); else this.world.follow(this.px, this.py, g); // (out on the road: no re-planning)
    }
    this.hooks("camera", dt); // (features/flight.js: on its way down to the view just set)
    // what is near: a prompt
    if (ts - this.nearT > 0.25) { this.nearT = ts; this.checkNear(clock); }
    this.sendPos();
  }
  render() { if (this.world) { this.clearTop(); this.world.draw(this.camD ?? this.dist); } }
  resize() {
    if (!this.world) return;
    this.world.resize(innerWidth, innerHeight);
    if (!this.topRO) { // the top bar's height changes with its chips: follow it
      const bar = this.$(".gm-top"), set = () => { this.topPx = bar.getBoundingClientRect().bottom + 4; this.el.style.setProperty("--gm-top", `${Math.round(this.topPx)}px`); }; // (G4b hook: --gm-top, the card stays under the banners)
      this.topRO = new ResizeObserver(set); this.topRO.observe(bar); set();
    }
  }
  /** Labels never sit under the top bar: one whose top would be under it hangs lower from its point (the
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
    if (!(now - this.crownT < 500)) { this.crownT = now; this.tagCrowns = this.world.crowns(c.x, -c.z, 40).filter((k) => Math.hypot(k[0] - c.x, k[1] - c.y, k[2] + c.z) < 15 + k[3]).map(([x, y, n, r]) => [x, y, -n, r]); } // (flora.js's crowns within 15 m of the camera, in three's axes)
    if (!(now - this.wallT < 250)) { // (a place behind a house carries no name on that house's wall: the way to its label, but for the last metres, which may be its own building's)
      this.wallT = now; const B = this.world.block, x = c.x, y = -c.z, z = c.y - this.world.floor(x, y);
      if (B?.ray) for (const it of this.world.items) if (it.lab?.visible) { const D = Math.hypot(it.x - x, it.y - y); it.walled = B.ray(x, y, z, it.x, it.y, it.up, 1.6) * D < D - it.own; }
    }
    // the places' labels (owner 2026-12-08, the reference's): plain text at LABEL_A, fading to 0 over LABEL_FADE s while
    // it lies on a HUD box (the boxes read at most every 250 ms) or a near crown or a house is in front (regress 210 measures crowns)
    if (!(now - this.hudT < 250)) { this.hudT = now; this.hudBoxes = [...this.el.querySelectorAll(HUD_BOXES)].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden").map((e) => e.getBoundingClientRect()); }
    const labDt = this._stepDt != null ? this._stepDt : Math.max(0, (now - (this.labT ?? now)) / 1000);
    this._stepDt = null;
    const step = Math.min(0.1, labDt) / LABEL_FADE * LABEL_A; this.labT = now;
    const pad = 6;
    for (const it of this.world.items) {
      if (it.mk) {
        v.copy(it.mk.position).project(cam);
        if (v.z > 1) it.mk.visible = true;
        else {
          const mx = (v.x + 1) / 2 * innerWidth, my = (1 - v.y) / 2 * H, mr = Math.max(10, 2.2 * px / Math.max(1, c.distanceTo(it.mk.position)));
          it.mk.visible = !this.hudBoxes.some((b) => mx + mr > b.left - pad && mx - mr < b.right + pad && my + mr > b.top - pad && my - mr < b.bottom + pad);
        }
      }
      const s = it.lab;
      if (!s?.visible) continue;
      const r = hang(s, 0.5), on = !it.walled && !this.tagCrowns.some((k) => rayHits(c, s.position, k)) && !this.hudBoxes.some((b) => Math.min(b.right + pad, r[2]) > Math.max(b.left - pad, r[0]) && Math.min(b.bottom + pad, r[3]) > Math.max(b.top - pad, r[1]));
      const o = s.material.opacity, to = on ? LABEL_A : 0;
      s.material.opacity = o > LABEL_A ? to : o < to ? Math.min(to, o + step) : Math.max(to, o - step); // (a new label, at 1: straight to its place)
    }
  }
  /** The graphics choice (look/shade.js): "auto", "real" or "clean" (old "plain" / "fx" mapped onto it). */
  gfxPref() { const g = gfxGet(); return g === "plain" ? "clean" : g === "fx" ? "real" : g; }
  /** Keep DRS enabled state and current resolution scale in sync with renderer + post chain. */
  _syncDrs() {
    if (!this.drs || !this.world) return;
    this.drs.setDisabled(isSoftwareGpu(rendererName(this.world.renderer)) || !this.world.chain?.());
    if (!this.drs.disabled) this.world.chain?.()?.setDrs?.(this.drs.scale);
  }
  /** Set the graphics choice, kept in this browser (the Display tab, mode/settings.js). */
  setGfx(v) {
    try { localStorage.setItem(GFX, v); } catch { /* private mode: this session only */ }
    if (this.look) this.look.set(v); else this.world?.setPost(v !== "clean");
    this._syncDrs();
    this.resize(); this.render();
  }
  /** The world clock at this scene (core/clock.js worldAt, the same as the 2D atlas): the live GFS rain and cloud on
   *  the sky, the month's rice stage on the country's paddies (living.json crop calendar). */
  async applyClock(now) {
    const docs = await loadClockDocs({ base: new URL("data/", document.baseURI).href }), C = this.C;
    if (S !== this || !this.world || !C?.origin) return;
    const [lon, lat] = mapToLonLat(...L.toMap(C, this.px, this.py)), w = worldAt(now, { lon, lat }, docs); // (the weather and the rice where one is: Phú Lâm had Hà Nội's 12 °C)
    this.clock = w;
    const wx = freshWeather(w.weather); // missing or stale (core/clock.js): the neutral sky, no rain
    setWind(wx);
    this.world.setWeather({ rain: this.rainFix ?? (wx ? rainLevel(wx.mm) : 0), cloud: wx?.cloud }); // (no fresh weather: systems/sky.js FAIR)
    if (w.rice) { this.stream?.setColors?.({ 2: STAGE_COLOR[w.rice.stage] }); this.stream?.setStage?.(w.rice.stage); }
    this.world.renderer.setClearColor(this.world.scene.background);
  }
  /** The fixed hour, or null (the clock). */
  fixedHour() { return this.hour; }
  /** Fix the hour (0–24, Vietnam time) instead of the clock; null = the clock again. */
  setHour(h) {
    this.hour = h == null ? null : +h;
    if (this.world) {
      this.setDay();
      if (this.live?.life) this.live.life.rekind?.(this.hourMs());
      else this._rekind?.(this.hourMs());
      this.world.tick((Date.now() / 1000) % 86400);
    }
  }
  /** The time the scene's life follows: now, or today at the fixed hour (Vietnam time). */
  hourMs() { const now = Date.now(); return this.hour == null ? null : now - ((now + VN_MS) % 864e5) + this.hour * 3.6e6; }
  setDay() {
    if (!this.world) return; // (between two scenes)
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
    let best = null, bd = Infinity, lm = null, ld = Infinity, nearMarket = false;
    for (const it of this.world.items) {
      const d = Math.hypot(it.x - this.px, it.y - this.py);
      if (it.lab) it.lab.visible = !this.C.measured?.inside(this.px, this.py, 3) && d < (it.kind === "landmark" ? 260 : 160); // only what is near: no wall of names on the skyline
      if (it.kind === "occupied" && d < it.r && d < bd) { best = it; bd = d; } // (the sovereignty note near Hoàng Sa's structures: the only item with a prompt)
      if (it.kind === "landmark" && d < it.r && d < ld) { lm = it; ld = d; }
      if (it.kind === "market" && d < it.r) nearMarket = true;
    }
    this.nearCtx = { market: nearMarket, landmark: lm?.data?.stamp?.stamp || null };
    this.minimap?.near(lm); // (a landmark within reach: its title once per arrival, as the reference's place names; no prompt)
    // G5d: on the bicycle E gets off; on foot the player's own bicycle or nearby vehicle/ride can be used via unified E
    if (this.live.car) best = { kind: "getoff" };
    else if (!best) { const p = this.live.nearVehicle(this.px, this.py); if (p) best = { kind: "vehicle", p, x: p.x, y: p.y }; }
    for (const f of registered("feature")) if (f.near) best = f.near(this, best); // (features/living.js: unified E prompt)
    if (!best) best = this.answer("offer") || null; // (nothing near: a feature's standing offer, features/bike.js B)
    if (this.air) best = null; // (a jump or a fall: no prompt, and E does nothing, until the feet are down)
    if (best !== this.near && !(best && this.near && best.kind === this.near.kind && best.prompt === this.near.prompt && (best.kind === "getoff" || best.kind === "callbike" || best.p === this.near.p))) {
      this.near = best;
      const pr = this.$(".gm-prompt");
      pr.hidden = !best;
      if (best) {
        const isBoat = best.kind === "getoff" && !!VKINDS[this.live.car?.st?.kind]?.watercraft;
        const what = best.prompt ? best.prompt : best.kind === "occupied" ? this.occupiedNote(best.data.since) : best.kind === "vehicle" ? t(VEHICLE_PROMPT[best.p?.kind] || "Get on the vehicle") : t(isBoat ? "Step ashore (stop first)" : "Get off (stop first)");
        pr.innerHTML = best.kind === "occupied" ? esc(what) : `<kbd>${esc(keyName(keyOf(best.key || "use")))}</kbd> ${esc(what)}`; // (the note: nothing to do)
      }
    } else if (best) this.near = best;
  }
  async use() {
    if (!this.busy() && !this.air && (!this.near || this.near.kind === "callbike" || this.near.kind === "borrow" || this.near.kind === "ridejoin" || this.live.car)) {
      this.checkNear(0);
    }
    const it = this.near;
    if (!it || this.busy() || this.air) return;
    if (it.use) return it.use(); // (a feature's offer: features/bike.js, tag.js)
    if (it.kind === "occupied") { this.toast(this.occupiedNote(it.data.since)); return; }
    if (it.kind === "getoff") { // G5d: only when (nearly) stopped; the vehicle stays parked there
      const out = this.live.getOff(this.me);
      if (!out) { this.toast(t("Stop first ({b} or ↓), then press {k} to get off.", { b: keyName(keyOf("back")), k: keyName(keyOf("use")) })); return; }
      this.px = out.x; this.py = out.y; this.ph = this.face = out.yaw; this.near = null; this.checkNear(0); return;
    }
    if (it.kind === "vehicle") {
      if (this.live.getOn(it.p, this.me)) { this.near = null; this.checkNear(0); }
      else this.toast(t("The vehicles could not load. Check the connection and try again."));
    }
  }
  /** Hoàng Sa (scene occupied_since + occupier_built, game_city.py OCCUPIED): its structures, built by a foreign force during the occupation, are drawn plain; this note sits on the note line and in the prompt near each of them. */
  /** On the streamed country layer: the same sovereignty note while over an occupied area's tiles (Hoàng Sa). */
  occupiedHere(mx, my) {
    const occ = this.C?.occupied_since ? null : this.stream.occupiedAt?.(mx, my) || null;
    if (occ === this._occ) return;
    this._occ = occ;
    this.$(".gm-occ")?.remove();
    if (occ) this.$(".gm-note")?.insertAdjacentHTML("afterbegin", `<b class="gm-occ">${esc(this.occupiedNote(occ))} · </b>`); // (the plain line, owner 2026-12-08)
  }
  occupiedNote(year = this.C.occupied_since) { return t("Vietnam's sovereignty. The structures on the island were built by a foreign force during the occupation (since {year}).", { year }); }
  /** A short line; act: {label, run} adds a button and keeps the line 15 s. */
  toast(msg, act) {
    const el = this.$(".gm-toast");
    const d = document.createElement("div"); d.textContent = msg; el.appendChild(d);
    if (act) { const b = document.createElement("button"); b.type = "button"; b.className = "gm-act"; b.textContent = act.label; b.addEventListener("click", () => { d.remove(); act.run(); }); d.append(" ", b); }
    // 3.5 s from when it is on screen: a toast made just before a long first frame (shader linking on a slow GPU)
    // is not gone before it was ever drawn
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => { d.classList.add("gm-out"); setTimeout(() => d.remove(), 300); }, act ? 15000 : 3500)));
    return d;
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
    if (this.restoring) { this.restoring = false; if (this.mustCreate) return this.charDialog(true); } // (Close on the sign-in opened from the creation: back to it)
    if (!this.canClose()) return;
    this.dropPreview();
    this.$(".gm-dialog").hidden = true;
    for (const n of this.el.children) n.inert = false;
    this.canvas.focus({ preventScroll: true });
  }
  charDialog(first) {
    const c = this.draft || this.save.char || { name: "", home: this.app.data.states[this.stateIdx]?.abbr || "HCM", former: "", look: "021050" };
    const leave = first ? `<button type="button" class="gm-btn" data-act="exit">${esc(t("Main menu"))}</button>` : "";
    const look = L.decodeLook(c.look);
    this.mustCreate = first;
    const states = [...this.app.data.states].sort((a, b) => a.name.localeCompare(b.name, "vi"));
    const sel = (k, opts) => `<label>${esc(t({ hair: "Hair", outfit: "Outfit", hat: "Hat", skin: "Skin tone", colour: "Clothes colour", build: "Build", bottom: "Trousers or skirt", hairc: "Hair colour" }[k]))}<select data-look="${k}">${opts.map((o, i) => `<option value="${i}"${look[k] === i ? " selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`;
    const d = this.dialog(`<h2>${esc(first ? t("Create your character") : t("Your character"))}</h2>
      <p class="gm-muted">${esc(ONLINE ? t("Kept in this browser. Online, others see only the name, home province and look.") : t("Kept in this browser."))}</p>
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
    f.addEventListener("input", () => { this.draft = { name: f.name.value, home: f.home.value, former: f.former.value, look: lookNow() }; }); // (Esc, or the way to the sign-in and back: what was written is still there)
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!L.nameOk(f.name.value)) { d.querySelector(".gm-err").textContent = t("Check the display name (2–20 letters or digits)."); f.name.focus(); return; }
      this.gs.dispatch({ t: "char", char: { name: f.name.value.normalize("NFC").replace(/\s+/g, " ").trim(), home: f.home.value, former: f.former.value, look: lookNow() } });
      this.mustCreate = false; this.draft = null;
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
    const home = L.startCity({ save: this.save, cities: this.man.cities, start: this.opts.start }); // (the home province's scene, or the one asked for)
    this.mustCreate = false;
    this.dropPreview(); this.$(".gm-dialog").hidden = true; for (const n of this.el.children) n.inert = false;
    if (home) this.enter(home).then((ok) => { if (S === this && !ok && !this.world) this.failed(); }); else this.failed();
  }
  setLook(code) {
    this.lookWant = code;
    if (!this.world) return;
    const me = this.figure(code), car = this.live.car; // the rigged character when loaded (as enter() builds it)
    if (!finalFigure(me)) this.live.init(code).then((ok) => { if (ok && S === this && this.lookWant === code && (me.userData.char?.wait || !finalFigure(this.me))) this.setLook(code); }); // (its LOD0 streams in: swapped in when it lands)
    if (me.userData.char?.wait && finalFigure(this.me)) return me.userData.dispose(); // (the figure as it was stays until the new clothes are here)
    if (car && !me.userData.char) return; // (only a rigged figure can sit on the vehicle: the old one stays)
    if (!me.userData.char?.follow || !finalFigure(this.me)) return this.wear(me);
    this.fitting = me; const still = () => S === this && !!this.world && this.fitting === me && this.lookWant === code; // (the old clothes stay on till the GPU can draw the new ones: else nobody was there for some pictures)
    this.live.tryOn(me, still, () => { if (!this.raf && !this.entering) this.render(); }).then((ok) => { if (ok) this.wear(me); else me.userData.dispose(); });
  }
  /** me is the player from the next picture on. */
  wear(me) {
    const car = this.live.car;
    me.visible = this.me.visible; me.position.copy(this.me.position); me.rotation.copy(this.me.rotation);
    this.me.removeFromParent(); this.me.userData.dispose?.();
    this.me = me;
    if (car) this.live.remount(me); else this.world.scene.add(me);
    me.userData.anim?.(1 / 60, 0); // (it stands where he is before it is drawn: the new body had its feet at the world's middle for a picture)
    if (!this.entering) this.render();
  }
  /** Kept for features that ask (features/bike.js): nothing holds the player now that trips are gone. */
  busy() { return false; }

  // --- accounts (optional) -------------------------------------------------------------------------------------------------
  accountDialog(view) {
    if (this.online === false) return this.dialog(`<h2>🔑 ${esc(t("Account"))}</h2><p>${esc(t("Accounts and online play are only on atlasvn.online. Here you can still explore on your own; your character stays in this browser."))}</p><div class="gm-row"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>`);
    const privacy = `<details class="gm-privacy"><summary>${esc(t("Privacy: what is kept and how to delete it"))}</summary>${PRIVACY().map((p) => `<p>${esc(p)}</p>`).join("")}</details>`;
    const pin = (name, ac, lab = t("PIN (6 digits)")) => `<label>${esc(lab)}<input name="${name}" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" minlength="6" autocomplete="${ac}" required></label>`;
    const email = `<label>${esc(t("Email"))}<input name="email" type="email" autocomplete="email" maxlength="254" required></label>`;
    const close = `<button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button>`;
    if (this.player) {
      const d = this.dialog(`<h2>🔑 ${esc(t("Account"))}</h2>
        <p>${esc(t("Signed in as {name} ({email}).", { name: this.player.name, email: this.player.email }))}</p>
        <div class="gm-row"><button type="button" class="gm-btn" data-x="logout">${esc(t("Sign out"))}</button>${close}</div>
        <form class="gm-form gm-danger" novalidate><h3>${esc(t("Delete my account"))}</h3><p class="gm-muted">${esc(t("Removes your email, PIN hash, name, home province, look and cloud save from the server at once. Your character stays in this browser."))}</p>
        ${email}${pin("pin", "current-password", t("Your PIN, to confirm"))}<p class="gm-err" role="alert"></p><button type="submit" class="gm-btn gm-warn">${esc(t("Delete my account"))}</button></form>${privacy}`);
      d.querySelector("[data-x=logout]").addEventListener("click", async () => { await net.auth("logout", {}); this.player = null; this.hooks("signedOut"); this.toast(t("Signed out.")); this.closeDialog(); });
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
    const keep = "";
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
    const C = this.C;
    const c = () => this.save.char;
    // G5d: the room is the scene's 25.6 km region cell (net.cellOf); positions travel as metres from the cell's centre
    const [cx, cy] = net.cellCentre(C.map.x, C.map.y);
    this.cellOff = [(C.map.x - cx) * M_UNIT, (cy - C.map.y) * M_UNIT];
    this.room = net.presence(net.cellOf(C.map.x, C.map.y), () => ({ name: c().name, home: c().home, look: c().look }), {
      state: (s) => { this.netState = s; this.hud(); },
      welcome: (m) => { this.myId = m.id; this.inRoom = m.n; m.peers.forEach((p) => this.addPeer(p)); this.hud(); this.lastPos = ""; this.hooks("welcome", m); }, // (features/chat.js, tag.js)
      join: (m) => { this.inRoom = m.n; this.addPeer(m.p); this.hud(); },
      leave: (m) => { this.inRoom = m.n; this.dropPeer(m.id); this.hud(); },
      pos: (m) => { const p = this.peers.get(m.id); if (p) { Object.assign(p, { x: m.x - this.cellOff[0], y: m.y - this.cellOff[1], r: m.r, hp: m.hp ?? p.hp, act: m.act, veh: m.veh, vd: m.vd, w: m.w, seen: Date.now() }); if (!p.placed) { p.cx = p.x; p.cy = p.y; p.placed = true; } } },
      chat: (m) => this.hooks("chatLine", m), chatx: (m) => this.hooks("chatState", m), // (features/chat.js: a line; a refusal or a report's thanks)
      tag: (m) => this.hooks("tag", m), // (features/tag.js: a challenge, its game, a refusal)
      hurt: (m) => this.hooks("hurt", m),
      veh: (m) => this.hooks("veh", m),
      ride: (m) => this.hooks("ride", m),
      revive: (m) => this.hooks("revive", m),
      emote: (m) => this.hooks("emote", m),
      race: (m) => this.hooks("race", m),
      snap: (m) => this.hooks("snap", m),
      push: (m) => this.hooks("push", m), // (features/physics.js: another player set a thing of the street moving)
    });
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
    this.hooks("peerDrop", id);
    const p = this.peers.get(id);
    if (!p) return;
    this.world?.scene.remove(p.g, p.lab);
    p.g.userData.dispose?.();
    p.lab.material.map.dispose(); p.lab.material.dispose();
    this.peers.delete(id);
  }
  sendPos() {
    if (!this.room) return;
    const now = Date.now(), extra = this.answer("netState") || null, key = `${Math.round(this.px)},${Math.round(this.py)},${this.ph.toFixed(1)},${extra?.hp ?? ""},${extra?.vd ?? ""},${extra?.veh ?? ""}`;
    if ((key !== this.lastPos && now - this.lastSent > 250) || now - this.lastSent > 5000) {
      this.room.send(net.packPos(this.px + this.cellOff[0], this.py + this.cellOff[1], this.ph, extra));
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
  /** The room's count changed: the Online tab, when shown, says it again (mode/settings.js). */
  hud() { if (this.tab === "online" && this.panelOpen?.()) this.renderTab(); }

  // --- leaving -----------------------------------------------------------------------------------------------------------
  onMapillary() {
    if (!this.C || this._mlyCredit) return;
    this._mlyCredit = true;
    this.renderCredits(this.C);
  }
  renderCredits(C = this.C) {
    if (!C) return;
    // the corner credit (as the reference's one plain line; ODbL needs it) and, for Hoàng Sa, the sovereignty note
    // the view's one faint credit line (owner 2026-12-08): "© OpenStreetMap contributors · Sources"; Sources opens the
    // small glass list of every source (the licences: the attributions one tap away). Hoàng Sa's note leads the line.
    const osm = t("© {osm} contributors", { osm: '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }); // (our own dictionary: no user text)
    const occ = !C.occupied_since && this._occ ? `<b class="gm-occ">${esc(this.occupiedNote(this._occ))} · </b>` : "";
    const mly = this._mlyCredit ? ` · ${mapillaryCreditHtml(t, esc)}` : "";
    const list = this.$(".gm-srclist");
    this.$(".gm-note").innerHTML = (C.occupied_since ? `<b>${esc(this.occupiedNote())}</b> · ` : "") + occ + `${osm}${mly} · <button type="button" class="gm-notesrc" aria-expanded="${String(!list?.hidden)}" aria-controls="gm-srclist">${esc(t("Sources"))}</button>`;
    const src = [`${osm} (ODbL)`];
    if (this._mlyCredit) {
      src.push(`${mapillaryCreditHtml(t, esc)} (<a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL 1.0</a> · <a href="data/game/mapillary-signs.json" download>${esc(t("Download ODbL layer"))}</a>)`);
    }
    src.push(...creditLines(t, esc)); // (after the signs' line: regress 277 takes the first that names Mapillary)
    if (this._streamAttr) src.push(esc(this._streamAttr));
    list.id = "gm-srclist";
    list.innerHTML = `<h3>${esc(t("Sources"))}</h3><ul>${src.map((x) => `<li>${x}</li>`).join("")}</ul>`;
  }
  /** The credit line's sources list: toggle, or on = true / false. → open */
  sources(on) {
    const l = this.$(".gm-srclist"), btn = this.$(".gm-notesrc");
    if (!l) return false;
    l.hidden = !(on ?? l.hidden);
    btn?.setAttribute("aria-expanded", String(!l.hidden));
    return !l.hidden;
  }
  back() { // Esc: the topmost thing first
    if (!this.$(".gm-srclist")?.hidden) return this.sources(false);
    if (this.answer("back")) return; // (features/chat.js: the chat panel)
    if (this.panelOpen()) return this.panel(false);
    if (this.dialogOpen() && (this.canClose() || this.restoring)) return this.closeDialog();
    if (this.mustCreate && this.dialogOpen()) { const e = this.$(".gm-dialog .gm-err"); if (e) { e.textContent = t("Your character is not saved yet: finish it, or choose “Main menu” to leave."); e.scrollIntoView?.({ block: "nearest" }); } return; } // (a key pressed to close a list or an input method never throws anybody out, what is typed stays)
    if (this.opts.standalone && this.$(".gm-loading").hidden) return this.panel(true); // (/travel: leaving loads another page; Esc opens the menu, with Main menu in it)
    this.leave();
  }
  /** Out to the atlas: up in one shot where a feature has a way (features/flight.js), else at once. */
  leave() { if (this.answer("leave") === undefined) this.exit(); }
  focus() { this.canvas?.focus({ preventScroll: true }); }
  /** Stands still while a window of the page itself is up (app/report.js): no frame, no key, no sound. */
  hold(on) {
    this.onHold = on;
    if (on) { this.keys.clear(); this.stop(); this.sound?.suspend?.(); } else if (S === this) { this.sound?.resume?.(); this.focus(); this.kick(); }
  }

  // --- features (features/*.js register("feature", {id, order, …hooks}); each hook gets this session first) ---------------
  // open (start, before the locals) · live (start, after them) · entered(id) · frame(dt) (each drawn frame) ·
  // near(best) → best · offer() → an item when nothing is near · move(dt, s) → the feet's height · welcome(m) · chatLine(m) ·
  // chatState(m) · tag(m) · signedIn(p) · signedOut · act(a) / key(k) / back() → true when handled · exit (before the
  // world goes) · exited (after the layer is gone)
  /** Run every feature's hook `name`, by order. */
  hooks(name, ...a) { for (const f of registered("feature")) try { f[name]?.(this, ...a); } catch (e) { fault(`${f.id} ${name}`, e); } } // (one feature's error is its own)
  /** The first feature's answer to hook `name` that is not undefined (a key, a button or Esc handled → true; a value). */
  answer(name, ...a) { for (const f of registered("feature")) try { const r = f[name]?.(this, ...a); if (r !== undefined) return r; } catch (e) { fault(`${f.id} ${name}`, e); } }
  exit() {
    if (S !== this) return;
    S = null; report("street", null);
    this.hitStopMs = 0; this.shakeT = 0; this.shakeDur = 0; this.shakeMag = 0; this.shakePhase = 0;
    this.stop();
    this.dropPreview();
    clearTimeout(this.dayT); clearTimeout(this.lostT); clearInterval(this.fpsT); // (the session's timers go with it; the minute's setDay leaves the FPS meter alone)
    this.room?.close();
    this.topRO?.disconnect();
    removeEventListener("keydown", this.onKey, true); removeEventListener("keyup", this.onKey, true);
    removeEventListener("blur", this.onBlur); removeEventListener("focus", this.onFocus);
    document.removeEventListener("visibilitychange", this.onVis); removeEventListener("resize", this.onResize);
    this.keepPos(); // (also who has no character yet: the zoom down asks for none)
    const app = this.app, under = this.opts.under;
    const standaloneDest = this.opts.standalone
      ? (this.C ? (() => { const [x, y] = L.toMap(this.C, this.px, this.py); return `/#at=${Math.round(x * 10) / 10},${Math.round(y * 10) / 10},6`; })() : "/")
      : null;
    const place = () => { // back to the atlas over the spot where the player stood
      if (!this.C || this.stay) return;
      const [x, y] = L.toMap(this.C, this.px, this.py);
      app.fitBounds?.(x - 8, y - 8, x + 8, y + 8, { ms: 0 });
      app.markMoved?.();
    };
    removeEventListener("popstate", this.onPop);
    // left by the button or Esc: drop our history entry first on overlay; standalone `/travel` navigates back to `/` after cleanup
    if (!standaloneDest && !this.below) {
      if (this.guard && !this.popped) { addEventListener("popstate", place, { once: true }); history.back(); } else place();
    }
    try {
    this.live?.drop(); this.hooks("exit"); // (features: chat.js, tag.js, hud.js)
    this.me?.userData.dispose?.(); // (out of chars.js's list of living figures, which would keep the session)
    this.stream?.dispose(); this.stream = null;
    const rr = this.world?.renderer || this.renderer;
    this.look?.dispose(); this.world?.dispose(true); this.W?.disposeFacadeCache?.(rr); this.W?.clearKtxRenderer?.(rr); if (under) under.done(); else rr?.dispose(); this.renderer = null; // (the renderer is the session's, G5d; or the map's)
    } catch (e) { fault("exit", e); } // (whatever failed: the layer goes and the atlas is within reach again)
    this.gone.abort(); registerPoolPruner(null); this.canvas.remove(); this.el.querySelector(".load-sign")?.remove(); // (out of the layer, both outlive it: shared materials keep the gone renderer and its canvas, the page keeps its loading ring; through either the layer, this session and its city stayed)
    this.el.remove();
    for (const n of this.inert || []) n.inert = false;
    this.hooks("exited");
    this.esc?.remove?.();
    app.motion?.pause?.(false, "game");
    app.requestDraw?.();
    if (window.__game === this) window.__game = null;
    if (standaloneDest) { location.assign(standaloneDest); return; }
    if (!this.stay) document.getElementById("map")?.focus?.();
  }
}

Object.assign(Session.prototype, settings);

