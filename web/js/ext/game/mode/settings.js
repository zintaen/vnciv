// Role-play session, settings (split from mode.js by concern): the one ⚙️ panel (owner 2026-12-06: the top bar's buttons
// fold behind it), its tabs and the mode's own key bindings. Mixed into the Session class by mode.js (Object.assign).
//
// Tabs are entries of the "tab" registry (registry.js): register("tab", {id, order, label, render(S, el)}) from any module
// (features/*.js); label a function → text, or a string; render fills the tab's element each time it
// is shown. Built in: Controls 10 (every "key" entry, keys.js), Display 30, Online 40.
// The foot's pills (mode.js: Character, Sign in, Main menu, Reset keys on the key tabs, Resume) are the reference's.
import { t } from "../../../i18n.js";
import { esc, int } from "../../../format.js";
import { register, registered } from "../registry.js";
import * as levels from "../features/build_level.js";
import { addKey, keyOf, keyName, rebind, resetKeys } from "../keys.js";

const txt = (v) => (typeof v === "function" ? v() : v);
const get = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode: this session only */ } };

// --- the mode's own keys (mode.js onKey: an entry with run is one press; the others are held: MOVE) --------------------
// (owner 2026-12-08: the reference's groups and default keys; a key the player chose stays theirs, keys.js)
const G = { move: () => t("Move"), vehicle: () => t("Bike"), camera: () => t("Camera"), world: () => t("World") };
/** Held actions → mode.js's input codes. */
export const MOVE = { forward: "f", back: "b", left: "l", right: "r", run: "run" };
for (const [order, action, k, group, label, run] of [
  [1, "forward", "w", G.move, () => t("Forward")], [2, "back", "s", G.move, () => t("Backward")],
  [3, "left", "a", G.move, () => t("Left")], [4, "right", "d", G.move, () => t("Right")],
  [5, "run", "shift", G.move, () => t("Sprint")],
  [20, "use", "e", G.vehicle, () => t("Get on / off"), (S) => S.use()],
  [33, "view", "f", G.camera, () => t("Next view"), (S) => S.nextView()],
  [34, "shoulder", "q", G.camera, () => t("Swap shoulder"), (S) => S.swapShoulder()],
  [35, "first", "v", G.camera, () => t("First person"), (S) => S.firstPerson()],
  [48, "fps", "`", G.world, () => t("Show FPS"), (S) => S.showFps(!S.fpsT)],
]) addKey({ order, action, default: k, group, label, ...(run ? { run } : {}) });

// --- view presets (the Display tab): vertical field of view (°) and the camera's distance behind the player (m) ----------
export const VIEWS = { explore: [55, 5], cinema: [30, 9], poster: [13, 25], wide: [74, 5.7] };
const VIEW_NAME = { explore: () => t("Explore"), cinema: () => t("Cinematic"), poster: () => t("Postcard"), wide: () => t("Wide screen") };

register("tab", { id: "controls", order: 10, label: () => t("Controls"), render(S, el) {
  const groups = new Map();
  for (const e of registered("key")) { const g = txt(e.group) || ""; (groups.get(g) || groups.set(g, []).get(g)).push(e); }
  el.innerHTML = [...groups].map(([g, l]) => `<h4>${esc(g)}</h4>${l.map((e) => `<div class="gm-krow"><span>${esc(txt(e.label))}</span><button type="button" class="gm-btn gm-kcap" data-rebind="${esc(e.action)}" aria-label="${esc(t("Change the key for {a}", { a: txt(e.label) }))}">${esc(keyOf(e.action) == null ? t("No key") : keyName(keyOf(e.action)))}</button></div>`).join("")}`).join("")
    ;
  el.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b?.dataset.rebind) return;
    b.textContent = t("Press a key…"); b.classList.add("gm-wait");
    S.capture = (ev) => { // (mode.js onKey hands the next key down here)
      S.capture = null;
      const k = ev.key.toLowerCase();
      if (k !== "escape") rebind(b.dataset.rebind, k);
      ev.preventDefault();
      S.renderTab();
    };
  };
} });

register("tab", { id: "display", order: 30, label: () => t("Display"), render(S, el) {
  const p = S.gfxPref(), now = S.look?.state(), view = get("vnciv-game-view", "explore");
  const opt = (v, cur, label) => `<option value="${v}"${v === cur ? " selected" : ""}>${esc(label)}</option>`;
  const lookNote = (n) => `${t("Realistic: lifelike materials, soft shadows, sky light and reflections. Light: the same city, simpler lighting, for slower devices.")}${n ? ` ${t("Now: {look}", { look: n.tier === "real" ? t("Realistic") : t("Light") })}` : ""}`;
  el.innerHTML = `<h4>${esc(t("Camera & graphics"))}</h4>
    <label class="gm-srow"><span>${esc(t("View"))}</span><select name="view">${Object.keys(VIEWS).map((v) => opt(v, view, `${txt(VIEW_NAME[v])} · ${VIEWS[v][0]}° · ${VIEWS[v][1]} m`)).join("")}</select></label>
    <label class="gm-srow"><span>${esc(t("Graphics"))}</span><select name="gfx">${opt("auto", p, t("Automatic (by this device)"))}${opt("real", p, t("Realistic"))}${opt("clean", p, t("Light"))}</select></label>
    <p class="gm-muted gm-look">${esc(lookNote(now))}</p>
    <h4>${esc(t("Performance & HUD"))}</h4>
    <label class="gm-srow"><span>${esc(t("Frame cap"))}</span><select name="fps">${opt("auto", String(S.fps || "auto"), t("Automatic: 60 fps while you move, 30 when idle"))}${opt("30", String(S.fps), t("30 fps"))}${opt("60", String(S.fps), t("60 fps (smoother, uses more power)"))}</select></label>
    <label class="gm-check"><input type="checkbox" name="showfps"${S.fpsT ? " checked" : ""}><span>${esc(t("Show FPS"))}</span></label>
    ${S.minimap ? `<label class="gm-check"><input type="checkbox" name="northup"${S.minimap.north ? " checked" : ""}><span>${esc(t("Minimap north-up"))}</span></label>` : ""}
    <label class="gm-check"><input type="checkbox" name="law"${get("vnciv-game-law", "on") !== "off" ? " checked" : ""}><span>${esc(t("Remind me of the traffic law"))}</span></label>
    <label class="gm-check"><input type="checkbox" name="levels"${levels.shown() ? " checked" : ""}><span>${esc(t("Show how far each place is built"))}</span></label>
`;
  el.querySelector("[name=view]").onchange = (e) => { set("vnciv-game-view", e.target.value); S.applyView(e.target.value); };
  el.querySelector("[name=gfx]").onchange = (e) => { S.setGfx(e.target.value); el.querySelector(".gm-look").textContent = lookNote(S.look?.state()); };
  const f = el.querySelector("[name=fps]");
  if (f) f.onchange = (e) => { const v = e.target.value === "auto" ? 0 : +e.target.value; S.frameMs = v && 1000 / v; if (v) set("vnciv-game-fps", v); else try { localStorage.removeItem("vnciv-game-fps"); } catch { /* private mode */ } };
  el.querySelector("[name=showfps]").onchange = (e) => S.showFps(e.target.checked);
  el.querySelector("[name=law]").onchange = (e) => { set("vnciv-game-law", e.target.checked ? "on" : "off"); if (S.livingData) S.livingData.world.reminders.on = e.target.checked; };
  el.querySelector("[name=levels]").onchange = (e) => levels.show(S, e.target.checked);
  const nu = el.querySelector("[name=northup]");
  if (nu) nu.onchange = (e) => S.minimap?.northUp(e.target.checked);
} });

register("tab", { id: "audio", order: 35, label: () => t("Audio"), render(S, el) {
  const on = S.sound ? S.sound.on : get("vnciv-game-sound", "on") !== "off";
  const rawVol = +get("vnciv-game-volume", "0.6");
  const vol = S.sound ? S.sound.volume : Math.min(1, Math.max(0, Number.isFinite(rawVol) ? rawVol : 0.6));
  const pct = Math.round(vol * 100);
  el.innerHTML = `<label class="gm-check"><input type="checkbox" name="sound"${on ? " checked" : ""}><span>${esc(t("Spatial audio"))}</span></label>
    <label class="gm-srow"><span>${esc(t("Master volume"))}</span><input type="range" name="volume" min="0" max="100" value="${pct}"></label>
    <p class="gm-muted">${esc(t("Procedural spatial audio synthesised in your browser (traffic, weather, streets and landmarks). Press {k} to mute.", { k: keyName(keyOf("sound")) }))}</p>`;
  el.querySelector("[name=sound]").onchange = (e) => {
    const v = e.target.checked;
    set("vnciv-game-sound", v ? "on" : "off");
    if (S.sound) S.sound.set(v); else S.loadSound?.();
    S.toast?.(v ? t("Sound on") : t("Sound off"));
  };
  el.querySelector("[name=volume]").oninput = (e) => {
    const v = Math.min(1, Math.max(0, +e.target.value / 100));
    set("vnciv-game-volume", String(v));
    if (S.sound) S.sound.setVolume(v); else S.loadSound?.();
  };
} });

register("tab", { id: "online", order: 40, online: true, label: () => t("Online"), render(S, el) {
  const n = S.netState === "on" ? t("{n} players nearby", { n: int(S.inRoom) }) : ""; // (as the reference: the count under the switch, nothing more)
  el.innerHTML = `<label class="gm-check"><input type="checkbox" name="peers"${S.hidePeers ? "" : " checked"}><span>${esc(t("Show other players"))}</span></label>${n ? `<p class="gm-muted">${esc(n)}</p>` : ""}`;
  el.querySelector("[name=peers]").onchange = (e) => { S.hidePeers = !e.target.checked; set("vnciv-game-peers", S.hidePeers ? "off" : "on"); };
} });

export const settings = {
  /** Open or close the ⚙️ panel (on = undefined: toggle). */
  panel(on) {
    const p = this.$(".gm-set"), b = this.$(".gm-gear");
    p.hidden = on === undefined ? !p.hidden : !on;
    b.setAttribute("aria-expanded", String(!p.hidden));
    this.capture = null;
    if (!p.hidden) this.renderTab(); else this.canvas.focus({ preventScroll: true });
  },
  panelOpen() { return !this.$(".gm-set").hidden; },
  /** Draw the tab strip and the current tab (this.tab: its id; the first by order at first). */
  renderTab(id = this.tab) {
    const tabs = registered("tab");
    if (!tabs.some((x) => x.id === id)) id = tabs[0]?.id;
    this.tab = id;
    const strip = this.$(".gm-tabs"), body = this.$(".gm-tabbody");
    strip.innerHTML = tabs.map((x) => `<button type="button" role="tab" class="gm-tab" data-tab="${esc(x.id)}" aria-selected="${x.id === id}">${esc(txt(x.label))}</button>`).join("");
    strip.onclick = (e) => { const b = e.target.closest("[data-tab]"); if (b) this.renderTab(b.dataset.tab); };
    body.onclick = body.oninput = body.onchange = null;
    tabs.find((x) => x.id === id)?.render(this, body);
    const rk = this.$(".gm-resetkeys"); // (the reference's RESET KEYS pill: on the tabs that list keys)
    if (rk) { rk.hidden = id !== "controls"; rk.onclick = () => { resetKeys(); this.renderTab(); }; }
  },
  /** A view preset (VIEWS): the field of view and the camera's distance. */
  applyView(id) {
    const v = VIEWS[id] || VIEWS.explore;
    this.fov = v[0]; this.dist = v[1] / Math.cos(this.pitch);
  },
  /** F: the next view preset (the Display tab's choice, kept); from first person, back to the current one. */
  nextView() {
    const ids = Object.keys(VIEWS), cur = get("vnciv-game-view", "explore");
    const id = this.fp ? cur : ids[(ids.indexOf(cur) + 1) % ids.length];
    if (this.fp) this.firstPerson(false, true);
    set("vnciv-game-view", id); this.applyView(id); this.kick();
    this.toast(`🎥 ${txt(VIEW_NAME[id] || VIEW_NAME.explore)} · ${VIEWS[id][0]}° · ${VIEWS[id][1]} m`);
  },
  /** Q: the camera over the right shoulder, the left, then centred again (mode.js frame: SHOULDER m to the side). */
  swapShoulder() {
    this.shoulder = this.shoulder > 0 ? -1 : this.shoulder < 0 ? 0 : 1;
    this.kick();
    this.toast(`🎥 ${this.shoulder > 0 ? t("Over the right shoulder") : this.shoulder < 0 ? t("Over the left shoulder") : t("Centred behind")}`);
  },
  /** V: the view from the player's eyes, or back behind them. On foot only (mode.js frame). */
  firstPerson(on = !this.fp, quiet = false) {
    if (on && !this.fp) this.pitch0 = this.pitch;
    else if (!on && this.fp) this.pitch = this.pitch0 ?? Math.max(0.02, this.pitch); // (back to the arm's own tilt: first person looks up, below the arm's range)
    this.fp = on;
    this.kick();
    if (!quiet) this.toast(`🎥 ${on ? t("First person") : txt(VIEW_NAME[get("vnciv-game-view", "explore")] || VIEW_NAME.explore)}`);
  },
  /** The on-screen frame counter (the role-play's own drawn frames a second; app/perfhud.js is the ?perf=1 meter). */
  showFps(on) {
    clearInterval(this.fpsT); this.fpsT = 0;
    this.$(".gm-fps")?.remove();
    set("vnciv-game-showfps", on ? "1" : "0");
    if (!on) return;
    const el = document.createElement("div"); el.className = "gm-fps"; el.setAttribute("aria-hidden", "true"); this.el.appendChild(el);
    let n0 = this.frames;
    this.fpsT = setInterval(() => { el.textContent = `${this.frames - n0} fps`; n0 = this.frames; }, 1000);
  },
};
