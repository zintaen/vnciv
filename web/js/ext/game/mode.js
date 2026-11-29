// "Nhập vai / Role-play" mode (phase G0), loaded on first open by ./index.js. A full-screen game layer over the atlas:
// character creation (kept in this browser), a three.js diorama of TP. Hồ Chí Minh, Hà Nội or Đà Nẵng
// (web/data/game/<id>.json), third-person walking, cards with facts from the atlas's data, passport stamps, travel
// between the three cities on the real rail line / air routes (a short flight of the atlas camera), and online presence
// (other players as translucent avatars; emotes and preset greetings only, no free text) where the Worker API exists.
// The loop draws at most 30 frames a second and none while the window is not focused; Esc leaves at the same place.
import { t, lang } from "../../i18n.js";
import { esc, int } from "../../format.js";
import * as L from "./logic.js";
import * as net from "./net.js";
import { EMBED } from "../../app/embed.js";

const CITY_NAME = { hcm: "TP. Hồ Chí Minh", hn: "Hà Nội", dn: "Đà Nẵng" };
const EMOTES = ["👋", "😀", "❤️", "👍", "🎉", "😮", "🙏", "📸"];
const GREETS = ["Hello!", "Nice to meet you!", "Where are you from?", "Beautiful, isn't it?", "Shall we walk together?", "Thank you!", "See you later!", "Have fun!"];
const KIND = { attraction: "Tourist attraction", museum: "Museum", monument: "Monument", memorial: "Memorial", place_of_worship: "Place of worship", landmark: "Landmark", university: "University" };
const GENS = [1950, 1960, 1970, 1980, 1990, 2000, 2010];
const WALK = 6, RUN = 14, FRAME_MS = 1000 / 30;
const PRIVACY = () => [
  t("If you create an account we keep: your email (only to send a PIN reset code), a salted hash of your PIN (never the PIN itself), your display name, home province and avatar look."),
  t("Your generation, former home province and anything else you pick stay in this browser and are never sent. We never ask for or store age or gender."),
  t("While you play online, other players see your display name, home province and avatar. There is no chat; only emotes and preset greetings."),
  t("Why: to let you keep your character and stamps across devices. Legal basis: your consent (Decree 13/2023/NĐ-CP on personal data protection), which you can withdraw at any time."),
  t("To delete everything: Account → Delete my account. Your row is removed at once. Without an account nothing about you is stored on the server."),
];

let S = null; // the open session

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
    this.app = app; this.opts = opts;
    this.save = L.loadSave(globalThis.localStorage);
    this.keys = new Set(); this.input = [0, 0]; this.stickIn = [0, 0];
    this.yaw = 0; this.pitch = 0.8; this.dist = 34; // a high establishing view (fewer buildings between camera and player); wheel or pinch to come closer
    this.px = 0; this.py = 0; this.ph = 0;
    this.peers = new Map(); this.bubbles = [];
    this.raf = 0; this.last = 0; this.frames = 0; this.cost = 0; this.costN = 0; this.looked = true;
    this.online = null; this.player = null; this.room = null; this.inRoom = 0;
    this.lastSent = 0; this.lastPos = ""; this.near = null; this.nearT = 0;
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
          <button type="button" class="gm-btn" data-act="char" title="${esc(t("Your character"))}">🧑 <span>${esc(t("Character"))}</span></button>
          <button type="button" class="gm-btn" data-act="account" title="${esc(t("Account (optional)"))}">🔑 <span>${esc(t("Account"))}</span></button>
        </div>
      </div>
      <button type="button" class="gm-btn gm-prompt" data-act="use" hidden></button>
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
    if (this.phone) this.dist = 24;
    this.bind();
    this.app.motion?.pause?.(true, "game");
    this.esc = this.app.ui?.esc?.register?.({ id: "game", isOpen: () => !!S, close: () => this.back(), el });
    this.esc?.opened?.();
    // a phone's Back (or the browser's) acts as Esc instead of leaving the atlas: an entry of our own (same URL)
    if (!EMBED) try {
      history.pushState({ gm: 1 }, "");
      this.guard = true;
      this.onPop = () => { this.popped = true; this.back(); if (S === this) { this.popped = false; history.pushState({ gm: 1 }, ""); } };
      addEventListener("popstate", this.onPop);
    } catch { /* a sandbox without history writes: Back keeps its usual meaning */ }
    this.W = await import("./world.js");
    const city = this.opts.city || this.save.city || this.nearestCity();
    await this.enter(city);
    if (S !== this) return; // left while the city loaded
    if (!this.save.char) this.charDialog(true);
    (net.apiHost() ? net.available() : Promise.resolve(null)).then((r) => {
      this.online = !!r;
      if (r?.body?.player) this.signedIn(r.body.player, false);
      this.connect();
      this.hud();
    });
  }
  nearestCity() {
    const v = this.app.cam?.view?.();
    if (!v) return "hcm";
    const cx = (v.x0 + v.x1) / 2, cy = (v.y0 + v.y1) / 2;
    const at = { hcm: [4588, 7227], hn: [4122, 1507], dn: [5402, 4235] }; // the diorama origins' map units (data/game/*.json map)
    return Object.entries(at).sort((a, b) => Math.hypot(a[1][0] - cx, a[1][1] - cy) - Math.hypot(b[1][0] - cx, b[1][1] - cy))[0][0];
  }
  async loadCity(id) {
    const res = await fetch(new URL(`data/game/${id}.json`, document.baseURI));
    if (!res.ok) throw new Error(`data/game/${id}.json: ${res.status}`);
    return res.json();
  }
  async enter(id) {
    this.$(".gm-loading").hidden = false;
    const t0 = performance.now();
    const C = await this.loadCity(id);
    if (S !== this) return; // left while it loaded (Esc during a trip or the first load): no world, no socket
    this.world?.dispose();
    this.peers.clear(); this.bubbles = [];
    this.C = C; this.cityId = id;
    this.world = this.W.buildWorld(C, { phone: this.phone, canvas: this.canvas });
    this.world.renderer.setClearColor(this.world.scene.background);
    this.me = this.W.avatar(this.lookCode());
    this.world.scene.add(this.me);
    [this.px, this.py] = L.startAt(C); this.ph = 0; this.yaw = 0;
    this.stateIdx = this.app.data.states.findIndex((s) => s.abbr === C.state_abbr);
    this.save.city = id;
    if (L.stamp(this.save, `city:${id}`)) this.toast(`🛂 ${t("Stamped: {place}", { place: this.cityName() })}`);
    L.saveSave(globalThis.localStorage, this.save);
    this.$(".gm-city").textContent = this.cityName();
    this.$(".gm-note").innerHTML = esc(t("Buildings: OpenStreetMap footprints, heights from OSM or the GHSL 100 m average (pale = no height known). People, vehicles, boats and trains move for illustration, not real traffic.")) + ` © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> (ODbL) · GHSL (CC BY 4.0)`;
    this.setDay();
    this.resize();
    this.loadMs = Math.round(performance.now() - t0);
    this.$(".gm-loading").hidden = true;
    this.cityCard();
    this.room?.close(); this.room = null;
    this.connect();
    this.kick();
  }
  cityName() { return lang === "en" ? (this.C?.name_en || CITY_NAME[this.cityId]) : (this.C?.name || CITY_NAME[this.cityId]); }
  lookCode() { return this.save.char?.look || "021050"; }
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
      else if (a === "char") this.charDialog(false);
      else if (a === "account") this.accountDialog();
      else if (a === "use") this.use();
      else if (a === "greets") this.toggleGreets();
      else if (a === "close-card") this.closeCard();
      else if (a === "close-dialog") this.closeDialog();
    });
    this.onKey = (e) => {
      if (S !== this) return;
      // (a capture listener: the atlas's own shortcuts, "/", "?", WASD panning, L, never see a key; Esc goes on to its stack)
      if (e.key !== "Escape") e.stopPropagation();
      if (this.el.classList.contains("gm-away")) return; // (a trip under way: no second trip, no dialogs)
      const typing = e.target.closest?.("input, select, textarea");
      if (e.type === "keydown" && !typing && !this.dialogOpen()) {
        const k = e.key.toLowerCase();
        if (k === "e" || (k === "enter" && e.target === this.canvas)) { this.use(); e.preventDefault(); return; }
        if (k === "p") { this.passport(); return; }
        if (k === "t") { this.travelDialog(); return; }
        if (/^[1-8]$/.test(k)) { this.emote(+k - 1); return; }
      }
      if (typing) return;
      const code = { arrowup: "f", w: "f", arrowdown: "b", s: "b", arrowleft: "l", a: "l", arrowright: "r", d: "r", shift: "run" }[e.key.toLowerCase()];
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
    this.onVis = () => (document.hidden ? this.stop() : this.kick());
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
    if (S !== this || this.raf || !this.world || document.hidden || !this.looked) return;
    this.raf = requestAnimationFrame((ts) => this.frame(ts));
  }
  stop() { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; }
  frame(ts) {
    this.raf = 0;
    if (S !== this || !this.world) return;
    if (ts - this.last >= FRAME_MS - 2) {
      const dt = Math.min(0.1, (ts - (this.last || ts)) / 1000);
      this.last = ts;
      const c0 = performance.now();
      this.update(dt, ts / 1000);
      this.render();
      this.cost += performance.now() - c0; this.costN++;
      this.frames++;
    }
    this.kick(); // the city is alive (traffic, walkers): frames continue while the window is focused
  }
  update(dt, ts) {
    const k = this.keys;
    const ix = (k.has("r") ? 1 : 0) - (k.has("l") ? 1 : 0) + this.stickIn[0], iy = (k.has("f") ? 1 : 0) - (k.has("b") ? 1 : 0) + this.stickIn[1];
    const run = k.has("run") || Math.hypot(...this.stickIn) > 0.95;
    const s = L.step(this.px, this.py, [ix, iy], this.yaw, run ? RUN : WALK, dt, this.C.half_m);
    if (s) {
      [this.px, this.py, this.ph] = s;
      this.walkT = (this.walkT || 0) + dt * (run ? 14 : 9);
    }
    const g = this.world.ground(this.px, this.py);
    this.me.position.set(this.px, g + (s ? Math.abs(Math.sin(this.walkT)) * 0.06 : 0), -this.py);
    this.me.rotation.y = Math.PI - this.ph;
    const clock = (Date.now() / 1000) % 86400; // shared clock: every screen shows the same traffic
    this.world.tick(clock);
    // peers: ease toward their last position
    for (const p of this.peers.values()) {
      if (!p.g) continue;
      p.cx += (p.x - p.cx) * Math.min(1, dt * 6); p.cy += (p.y - p.cy) * Math.min(1, dt * 6);
      const pg = this.world.ground(p.cx, p.cy);
      p.g.position.set(p.cx, pg, -p.cy); p.g.rotation.y = Math.PI - p.r;
      p.lab.position.set(p.cx, pg + 2.6, -p.cy);
      p.g.visible = p.lab.visible = Date.now() - p.seen < 20000 && Math.hypot(p.cx - this.px, p.cy - this.py) < 450;
    }
    this.bubbles = this.bubbles.filter((b) => {
      if (Date.now() > b.until) { this.world.scene.remove(b.s); b.s.material.map.dispose(); b.s.material.dispose(); return false; }
      const who = b.id === "me" ? { cx: this.px, cy: this.py } : this.peers.get(b.id);
      if (who) b.s.position.set(who.cx, this.world.ground(who.cx, who.cy) + 3.4, -who.cy);
      return true;
    });
    // camera: third person behind the player
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), tx = this.px, ty = g + 1.6, tz = -this.py;
    this.world.camera.position.set(tx - Math.sin(this.yaw) * this.dist * cp, ty + this.dist * sp, tz + Math.cos(this.yaw) * this.dist * cp);
    this.world.camera.lookAt(tx, ty, tz);
    // what is near: a prompt; landmarks within reach stamp the passport
    if (ts - this.nearT > 0.25) { this.nearT = ts; this.checkNear(clock); }
    this.sendPos();
  }
  render() { if (this.world) this.world.renderer.render(this.world.scene, this.world.camera); }
  resize() {
    if (!this.world) return;
    const w = innerWidth, h = innerHeight;
    this.world.renderer.setSize(w, h, false);
    this.world.camera.aspect = w / h; this.world.camera.updateProjectionMatrix();
  }
  setDay() {
    const d = new Date(), hour = (d.getUTCHours() + 7 + d.getUTCMinutes() / 60) % 24; // Vietnam time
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
      if (it.lab) it.lab.visible = d < 700;
      if (d < it.r && d < bd) { best = it; bd = d; }
      if (it.kind === "landmark" && d < it.r && L.stamp(this.save, `lm:${this.cityId}:${it.data.name}`)) {
        L.saveSave(globalThis.localStorage, this.save);
        this.toast(`🛂 ${t("Stamped: {place}", { place: it.data.name })}`);
      }
    }
    if (!best) best = L.nearest(this.world.walkers(now), this.px, this.py, 4);
    if (best !== this.near && !(best && this.near && best.kind === "local" && this.near.kind === "local")) {
      this.near = best;
      const pr = this.$(".gm-prompt");
      pr.hidden = !best;
      if (best) {
        const what = best.kind === "landmark" ? t("Look: {name}", { name: best.data.name }) : best.kind === "market" ? t("Visit the market") : best.kind === "station" ? t("Station: {name}", { name: best.data.name }) : t("Talk to a local");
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
    if (!it) return;
    const C = this.C;
    const osm = { label: "OpenStreetMap", url: "https://www.openstreetmap.org/copyright" };
    let title, sub, rows = [];
    if (it.kind === "landmark") {
      const l = it.data;
      title = l.name; sub = lang === "en" && l.name_en && l.name_en !== l.name ? l.name_en : null;
      const w = (this.app.data.wonders?.wonders || []).find((x) => x.name === l.name);
      if (w?.metrics?.inscribed) rows.push({ text: t("A UNESCO World Heritage site since {y}.", { y: w.metrics.inscribed }), src: { label: "UNESCO", url: `https://whc.unesco.org/en/list/${encodeURIComponent(w.metrics.whc_ref)}` } });
      if (w?.metrics?.founded) rows.push({ text: t("Founded in {y}.", { y: w.metrics.founded }), src: { label: "Wikidata", url: /^Q\d+$/.test(l.wiki || "") ? `https://www.wikidata.org/wiki/${l.wiki}` : null } });
      if (l.from === "wonders") rows.push({ text: t("One of the atlas's wonders (Kỳ quan) for {province}.", { province: this.provinceName(C.state_abbr) }), src: null });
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
  }
  cityCard() {
    const st = this.app.data.states[this.stateIdx];
    if (!st) return;
    const y = String(st.years?.population ?? "").slice(0, 4);
    this.card(t("Welcome to {city}", { city: this.cityName() }), t("Province: {p}", { p: st.name }), [
      { text: t("{p}: population {n} ({y}), {d} people per km².", { p: st.name, n: int(st.population), y, d: int(st.density) }), src: { label: t("NSO Statistical Yearbook, {y}", { y }), url: "https://www.nso.gov.vn/" } },
      { text: t("This square: {b} buildings, {r} road pieces, {m} markets and {l} landmarks from OpenStreetMap.", { b: int(this.world.stats.buildings), r: int(this.C.roads.length), m: int(this.C.markets.length), l: int(this.C.landmarks.length) }), src: { label: "OpenStreetMap", url: "https://www.openstreetmap.org/copyright" } },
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
  dialog(html, focusSel) {
    const d = this.$(".gm-dialog");
    d.innerHTML = `<div class="gm-dbox">${html}</div>`;
    d.hidden = false;
    for (const n of this.el.children) n.inert = n !== d; // modal: Tab stays in it (no "Character" behind a first creation)
    (d.querySelector(focusSel || "input, select, button") || d).focus?.();
    return d;
  }
  closeDialog() {
    if (this.mustCreate) return;
    this.$(".gm-dialog").hidden = true;
    for (const n of this.el.children) n.inert = false;
    this.canvas.focus({ preventScroll: true });
  }
  charDialog(first) {
    const c = this.save.char || { name: "", home: this.app.data.states[this.stateIdx]?.abbr || "HCM", former: "", gen: "", look: "021050" };
    const look = L.decodeLook(c.look);
    this.mustCreate = first;
    const states = [...this.app.data.states].sort((a, b) => a.name.localeCompare(b.name, "vi"));
    const sel = (k, opts) => `<label>${esc(t({ hair: "Hair", outfit: "Outfit", hat: "Hat", skin: "Skin tone", colour: "Clothes colour", build: "Build" }[k]))}<select data-look="${k}">${opts.map((o, i) => `<option value="${i}"${look[k] === i ? " selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`;
    const d = this.dialog(`<h2>${esc(first ? t("Create your character") : t("Your character"))}</h2>
      <p class="gm-muted">${esc(t("Kept in this browser. Online, others see only the name, home province and look."))}</p>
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
        <div class="gm-row"><button type="submit" class="gm-btn gm-primary">${esc(first ? t("Start exploring") : t("Save"))}</button>${first ? "" : `<button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Cancel"))}</button>`}</div>
      </form>`, "input[name=name]");
    const f = d.querySelector("form");
    const fillFormer = () => {
      const st = this.app.data.states.find((s) => s.abbr === f.home.value), list = st?.former || [];
      f.former.innerHTML = `<option value="">${esc(t("Prefer not to say"))}</option>` + list.map((n) => `<option${n === c.former ? " selected" : ""}>${esc(n)}</option>`).join("");
      f.querySelector(".gm-former").hidden = list.length < 2;
    };
    fillFormer();
    f.home.addEventListener("change", fillFormer);
    const lookNow = () => L.encodeLook(Object.fromEntries([...f.querySelectorAll("[data-look]")].map((s) => [s.dataset.look, +s.value])));
    f.addEventListener("change", (e) => { if (e.target.dataset.look) this.setLook(lookNow()); });
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!L.nameOk(f.name.value)) { d.querySelector(".gm-err").textContent = t("Check the display name (2–20 letters or digits)."); f.name.focus(); return; }
      this.save.char = { name: f.name.value.normalize("NFC").replace(/\s+/g, " ").trim(), home: f.home.value, former: f.former.value, gen: f.gen.value, look: lookNow() };
      L.saveSave(globalThis.localStorage, this.save);
      this.mustCreate = false;
      this.setLook(this.save.char.look);
      this.closeDialog();
      this.room ? this.room.rehello() : this.connect();
      if (this.player) net.auth("profile", { name: this.save.char.name, home: this.save.char.home, look: this.save.char.look });
    });
  }
  setLook(code) {
    if (!this.world) return;
    this.world.scene.remove(this.me);
    this.me = this.W.avatar(code);
    this.world.scene.add(this.me);
    this.render();
  }
  passport() {
    const s = this.save.stamps, c = this.save.char;
    const cities = L.CITIES.map((id) => {
      const lm = Object.keys(s).filter((k) => k.startsWith(`lm:${id}:`)).map((k) => k.split(":").slice(2).join(":"));
      return `<li class="${s[`city:${id}`] ? "gm-got" : ""}"><span class="gm-stamp" aria-hidden="true">${s[`city:${id}`] ? "✔" : "?"}</span><b>${esc(CITY_NAME[id])}</b>${s[`city:${id}`] ? ` · ${esc(new Date(s[`city:${id}`]).toLocaleDateString(lang === "en" ? "en-GB" : "vi-VN"))}` : ` · ${esc(t("not visited yet"))}`}${lm.length ? `<div class="gm-lms">${lm.map((n) => `<span>${esc(n)}</span>`).join("")}</div>` : ""}</li>`;
    }).join("");
    this.dialog(`<h2>🛂 ${esc(t("Passport"))}</h2>
      ${c ? `<p><b>${esc(c.name)}</b> · ${esc(this.provinceName(c.home))}${c.former ? ` (${esc(t("former home"))}: ${esc(c.former)})` : ""}${c.gen ? ` · ${esc(t("Born in the {d}s", { d: c.gen }))}` : ""}</p>` : ""}
      <p class="gm-muted">${esc(t("A stamp for each city you reach and each landmark you walk up to. Kept in this browser."))}</p>
      <ul class="gm-pass">${cities}</ul>
      <div class="gm-row"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>`);
  }

  // --- travel: the real rail line (infrastructure.json) or a listed domestic air route (air_routes.json) -------------------
  async travelDialog() {
    const [infra, air] = await Promise.all([this.app.loadData("infrastructure"), this.app.loadData("air_routes")]);
    const others = L.CITIES.filter((c) => c !== this.cityId);
    const km = this.app.w.raw.km_per_unit || 0.2;
    const opts = [];
    const ORIG = { hcm: [4588, 7227], hn: [4122, 1507], dn: [5402, 4235] };
    for (const to of others) {
      const a = ORIG[this.cityId], b = ORIG[to];
      const path = infra?.rail ? L.railPath(infra.rail, (c) => this.app.w.grid.cx(c), (c) => this.app.w.grid.cy(c), a, b) : null;
      if (path) opts.push({ to, how: "train", path, km: L.polyLen(L.simplify(path, this.app.w.grid.R)) * km }); // an estimate from the hex path
      if (L.hasFlight(air, L.AIRPORT[this.cityId], L.AIRPORT[to])) {
        const ap = (id) => infra?.airports?.find((x) => x.id === id);
        const A = ap(L.AIRPORT[this.cityId]), B = ap(L.AIRPORT[to]);
        if (A && B) opts.push({ to, how: "plane", path: [[A.x, A.y], [B.x, B.y]], km: Math.hypot(A.x - B.x, A.y - B.y) * km });
      }
    }
    this.trips = opts;
    this.dialog(`<h2>🚆 ${esc(t("Travel"))}</h2>
      <p class="gm-muted">${esc(t("Routes from the atlas: the railway as mapped on its hexes (OpenStreetMap) and the domestic air routes listed in Wikipedia's airport articles. The trip is compressed to a few seconds."))}</p>
      <ul class="gm-trips">${opts.map((o, i) => `<li><button type="button" class="gm-btn gm-trip" data-trip="${i}">${o.how === "train" ? "🚆" : "✈️"} ${esc(CITY_NAME[o.to])} · ${esc(o.how === "train" ? t("by train along the map's railway, about {km} km (estimated from its hexes)", { km: int(Math.round(o.km / 10) * 10) }) : t("by plane, about {km} km ({a}–{b})", { km: int(o.km), a: L.AIRPORT[this.cityId], b: L.AIRPORT[o.to] }))}</button></li>`).join("") || `<li>${esc(t("No route found in the data."))}</li>`}</ul>
      <div class="gm-row"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>`, ".gm-trip");
    this.$(".gm-dialog").querySelectorAll(".gm-trip").forEach((b) => b.addEventListener("click", () => this.trip(this.trips[+b.dataset.trip])));
  }
  async trip(o) {
    this.closeDialog(); this.closeCard();
    const app = this.app;
    this.stop(); this.keys.clear(); // (no keyup arrives while away)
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
        ctx.lineWidth = 3; ctx.strokeStyle = o.how === "train" ? "#f0c040" : "#9fd3ff"; ctx.setLineDash(o.how === "train" ? [] : [8, 6]);
        ctx.beginPath(); sp.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); ctx.setLineDash([]);
        const P = L.pathOf(sp.flat()), at = L.along(P, P.len * p);
        ctx.font = "26px system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(o.how === "train" ? "🚆" : "✈️", at[0], at[1]);
        ctx.restore();
      },
    });
    app.requestDraw?.();
    const toast = document.createElement("div"); toast.className = "gm-trip-note"; toast.setAttribute("role", "status");
    toast.textContent = `${o.how === "train" ? "🚆" : "✈️"} ${CITY_NAME[this.cityId]} → ${CITY_NAME[o.to]}`; document.body.appendChild(toast);
    await new Promise((r) => setTimeout(r, ms + 700));
    off?.(); toast.remove();
    if (S !== this) return; // left during the trip: exit() already gave the atlas back
    app.motion?.pause?.(true, "game");
    this.el.classList.remove("gm-away");
    await this.enter(o.to);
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
    const id = this.cityId;
    const c = () => this.save.char;
    this.room = net.presence(id, () => ({ name: c().name, home: c().home, look: c().look }), {
      state: (s) => { this.netState = s; this.hud(); },
      welcome: (m) => { this.myId = m.id; this.inRoom = m.n; m.peers.forEach((p) => this.addPeer(p)); this.hud(); this.lastPos = ""; },
      join: (m) => { this.inRoom = m.n; this.addPeer(m.p); this.hud(); },
      leave: (m) => { this.inRoom = m.n; this.dropPeer(m.id); this.hud(); },
      pos: (m) => { const p = this.peers.get(m.id); if (p) { Object.assign(p, { x: m.x, y: m.y, r: m.r, seen: Date.now() }); if (!p.placed) { p.cx = m.x; p.cy = m.y; p.placed = true; } } },
      emote: (m) => this.bubble(m.id, EMOTES[m.e]),
      greet: (m) => { const p = this.peers.get(m.id); this.bubble(m.id, t(GREETS[m.g])); if (p) this.toast(`${p.name} (${this.provinceName(p.home)}): ${t(GREETS[m.g])}`); },
    });
  }
  addPeer(p) {
    if (!this.world || p.id === this.myId) return;
    this.dropPeer(p.id);
    const g = this.W.avatar(p.look, true), lab = this.W.label(p.name, this.provinceName(p.home), { scale: 0.85 });
    g.visible = lab.visible = false;
    this.world.scene.add(g, lab);
    this.peers.set(p.id, { ...p, g, lab, cx: p.x, cy: p.y, seen: p.x || p.y ? Date.now() : 0, placed: !!(p.x || p.y) });
  }
  dropPeer(id) {
    const p = this.peers.get(id);
    if (!p) return;
    this.world?.scene.remove(p.g, p.lab);
    p.lab.material.map.dispose(); p.lab.material.dispose();
    this.peers.delete(id);
  }
  sendPos() {
    if (!this.room) return;
    const now = Date.now(), key = `${Math.round(this.px)},${Math.round(this.py)},${this.ph.toFixed(1)}`;
    if ((key !== this.lastPos && now - this.lastSent > 250) || now - this.lastSent > 5000) {
      this.room.send({ t: "pos", x: Math.round(this.px * 10) / 10, y: Math.round(this.py * 10) / 10, r: Math.round(this.ph * 10) / 10 });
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
    el.textContent = this.online === false ? t("Online play: only on atlasvn.online") : this.online == null ? "" : this.netState === "on" ? `👥 ${t("{n} in this city", { n: int(this.inRoom) })}` : t("Offline");
  }

  // --- leaving -----------------------------------------------------------------------------------------------------------
  back() { // Esc: the topmost thing first
    if (!this.$(".gm-greets").hidden) return this.toggleGreets(false);
    if (this.dialogOpen() && !this.mustCreate) return this.closeDialog();
    if (!this.$(".gm-card").hidden) return this.closeCard();
    this.exit();
  }
  focus() { this.canvas?.focus({ preventScroll: true }); }
  exit() {
    if (S !== this) return;
    S = null;
    this.stop();
    clearTimeout(this.dayT);
    this.room?.close();
    removeEventListener("keydown", this.onKey, true); removeEventListener("keyup", this.onKey, true);
    removeEventListener("blur", this.onBlur); removeEventListener("focus", this.onFocus);
    document.removeEventListener("visibilitychange", this.onVis); removeEventListener("resize", this.onResize);
    if (this.save.char) L.saveSave(globalThis.localStorage, this.save);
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
    this.world?.dispose();
    this.el.remove();
    for (const n of this.inert || []) n.inert = false;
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
.gm-dbox h2 { margin: 0 0 6px; font: 600 18px var(--serif, Georgia); color: var(--gold-bright, #ecd08e); }
.gm-form { display: flex; flex-direction: column; gap: 8px; }
.gm-form label { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--ink-dim, #b9ab88); }
.gm-form input, .gm-form select { font: 14px var(--sans, system-ui); padding: 7px 8px; border-radius: 6px; border: 1px solid #c9a45c88; background: #0b1118; color: var(--ink, #efe4c6); min-height: 36px; }
.gm-form fieldset { border: 1px solid #c9a45c55; border-radius: 8px; display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 6px; padding: 6px 8px 8px; }
.gm-check { flex-direction: row !important; align-items: flex-start; gap: 8px !important; color: var(--ink, #efe4c6) !important; }
.gm-check input { min-height: 0; margin-top: 2px; }
.gm-err { color: #ffb4a0; min-height: 1em; margin: 0; }
.gm-row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 4px; }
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
