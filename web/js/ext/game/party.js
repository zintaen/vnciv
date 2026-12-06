// Co-op parties in the role-play mode (phase G4b), loaded by mode.js (its "G4b hook" lines). Up to 4 players share a
// 6-character code shown here; members see each other's scene on a mini map (the 65 scenes as dots), send preset
// emotes (no free text) and, when the leader starts a trip, the others in that scene get a "join the trip" prompt and
// ride the same travel leg (no teleport). The party lives in a Durable Object (worker/party.js); in a scene the
// presence room is asked for a party member's shard first (net.presence query), so a party stays together.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import * as net from "./net.js";
import * as K from "./cities.js";
import * as L from "./logic.js";

const EMOTES = ["👋", "😀", "❤️", "👍", "🎉", "😮", "🙏", "📸"]; // (the indexes the server checks: worker/presence.js N_EMOTES)
const COLORS = ["#f0c040", "#7fe0d0", "#ff8a7a", "#b7a0ff"];
const ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const cleanCode = (s) => { const c = String(s || "").toUpperCase().replace(/[\s-]/g, ""); return new RegExp(`^[${ABC}]{6}$`).test(c) ? c : null; };

/** Called by mode.js once the session has its shell. Returns the hooks it calls: query, welcome, trip, detach. */
export function attach(s) { const p = new Party(s); p.init(); return p; }

class Party {
  constructor(s) { this.s = s; this.ws = null; this.state = null; this.shard = 0; this.tries = 0; }
  init() {
    const s = this.s;
    injectCss();
    const btn = (this.btn = document.createElement("button"));
    btn.type = "button"; btn.className = "gm-btn gm-pbtn"; btn.dataset.opens = "game-party"; btn.title = t("Party: play with up to 3 friends");
    btn.innerHTML = `👥 <span>${esc(t("Party"))}</span>`;
    btn.addEventListener("click", () => this.dialog());
    s.$(".gm-actions")?.prepend(btn);
    const map = (this.map = document.createElement("div")); // display only: 👥 Party is the dialog's one opener
    map.className = "gm-pmap"; map.hidden = true; map.setAttribute("aria-hidden", "true");
    map.innerHTML = `<canvas width="240" height="320"></canvas>`;
    s.el.insertBefore(map, s.$(".gm-card")); // under the card and dialogs (phones: they overlap)
    const ask = (this.ask = document.createElement("div"));
    ask.className = "gm-pask"; ask.setAttribute("role", "alertdialog"); ask.hidden = true;
    s.el.appendChild(ask);
  }
  detach() { this.dead = true; this.leave(true); this.map?.remove(); this.ask?.remove(); this.mark(null); }

  // --- hooks from mode.js ---------------------------------------------------------------------------------------
  /** "&pref=<shard>" when another member is in this scene (the room puts us in their shard if it has room). */
  query(scene) {
    const m = this.state?.members.find((x) => x.id !== this.state.you && x.scene === scene);
    return m ? `&pref=${m.shard | 0}` : "";
  }
  /** The scene's room said welcome (its shard): tell the party where we are. */
  welcome(m) { this.shard = m.shard | 0; this.where(); }
  /** C13 guide mode: the leader looked at a landmark (E): it becomes the group's next stop. */
  pick(it) {
    const st = this.state, s = this.s;
    if (!this.guide || !st || st.lead !== st.you || it?.kind !== "landmark") return;
    const i = s.C?.landmarks?.indexOf(it.data) ?? -1;
    if (i < 0) return;
    this.send({ t: "stop", i });
    s.toast(`👥 ${t("Next stop for the group: {place}", { place: it.data.name })}`);
  }
  /** A stop from the leader: a marker over it (same scene) and a note. */
  onStop(m) {
    const s = this.s, who = this.member(m.by), l = m.scene === s.cityId ? s.C?.landmarks?.[m.i] : null;
    if (!who || m.i < 0) { this.mark(null); return; }
    if (!l) { s.toast(`👥 ${t("{name} (guide) set the next stop in {city}.", { name: who.name, city: s.cityName(m.scene) })}`); return; }
    s.toast(`👥 ${t("{name} (guide): next stop {place}. Follow the golden beam.", { name: who.name, place: l.name })}`);
    this.mark(l);
  }
  /** The beam over the group's stop (null: none); it goes when you reach it or the scene changes. */
  async mark(l) {
    const s = this.s;
    clearInterval(this.markT);
    if (this.beam) { this.beam.removeFromParent(); this.beam.geometry.dispose(); this.beam.material.dispose(); this.beam = null; }
    if (!l || !s.world) return;
    const T = await import("../../vendor/three/three.module.js"), w = s.world;
    if (this.dead || s.world !== w) return;
    const b = (this.beam = new T.Mesh(new T.CylinderGeometry(1.2, 1.2, 80, 12, 1, true), new T.MeshBasicMaterial({ color: "#f0c040", transparent: true, opacity: 0.35, depthWrite: false })));
    b.position.set(l.x, w.ground(l.x, l.y) + 40, -l.y); w.scene.add(b);
    this.markT = setInterval(() => { if (s.world !== w || Math.hypot(s.px - l.x, s.py - l.y) < 30) { if (s.world === w) s.toast(`👥 ${t("You reached the group's stop: {place}", { place: l.name })}`); this.mark(null); } }, 1000);
  }
  /** The player starts a trip: as the leader, the others in this scene get the prompt. */
  trip(o) { if (this.state && this.state.lead === this.state.you && o?.leg?.id) this.send({ t: "trip", leg: o.leg.id }); }

  // --- the socket -------------------------------------------------------------------------------------------------
  open(code) {
    const s = this.s, c = s.save.char;
    if (!s.online || !c) return;
    this.leave(true);
    this.dead = false; this.joined = false;
    const ws = (this.ws = new WebSocket(net.apiUrl(code ? `party?code=${code}` : "party?new=1").replace(/^http/, "ws")));
    ws.onopen = () => { ws.send(JSON.stringify({ t: "hello", name: c.name, home: c.home, look: c.look })); this.where(); };
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === "party") this.onState(m);
      else if (m.t === "trip") this.onTrip(m);
      else if (m.t === "stop") this.onStop(m);
      else if (m.t === "emote") { const who = this.member(m.id); if (who && EMOTES[m.e]) s.toast(`👥 ${who.name}: ${EMOTES[m.e]}`); }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      const was = this.state?.code, joined = this.joined;
      if (!joined) { s.toast(t("Could not join: check the code (the party may be full or over), or try again in a few minutes.")); this.render(); return; }
      // dropped: rejoin the same code a few times (the party lives while someone is in it)
      if (was && !this.dead && this.tries++ < 3) setTimeout(() => { if (!this.dead && !this.ws) this.open(was); }, 1500 * this.tries);
      else { this.state = null; this.render(); }
    };
  }
  leave(quiet) {
    const ws = this.ws;
    this.ws = null; this.state = null;
    try { ws?.close(1000); } catch { /* gone */ }
    if (!quiet) this.s.toast(t("You left the party."));
    this.render();
  }
  send(o) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(o)); }
  where() { if (this.s.cityId) this.send({ t: "where", scene: this.s.cityId, shard: this.shard }); }
  member(id) { return this.state?.members.find((x) => x.id === id) || null; }
  onState(m) {
    const first = !this.joined;
    this.joined = true; this.tries = 0;
    if (!Array.isArray(m.members) || typeof m.code !== "string") return;
    this.state = { code: m.code, you: m.you, lead: m.lead, members: m.members.slice(0, 4) };
    if (first) this.s.toast(t("Party {code}: share the code with up to 3 friends.", { code: m.code }));
    // a member already in this scene sits in another shard: move over to theirs (the room is asked for it, ?pref=)
    const s = this.s, mate = first && this.state.members.find((x) => x.id !== m.you && x.scene === s.cityId);
    if (mate && (mate.shard | 0) !== this.shard && s.room) {
      for (const id of [...s.peers.keys()]) s.dropPeer(id);
      s.room.close(); s.room = null; s.connect();
    }
    this.render();
  }
  onTrip(m) {
    const s = this.s, who = this.member(m.by);
    if (!who || s.busy() || !s.world) return;
    if (m.from !== s.cityId) { s.toast(t("{name} is travelling from {from} to {to}. You are in {here}.", { name: who.name, from: s.cityName(m.from), to: s.cityName(m.to), here: s.cityName() })); return; }
    const a = this.ask;
    a.innerHTML = `<p>${esc(t("{name} is leaving for {to}. Join the trip?", { name: who.name, to: s.cityName(m.to) }))}</p>
      <div class="gm-row"><button type="button" class="gm-btn gm-primary" data-p="go">${esc(t("Join the trip"))}</button><button type="button" class="gm-btn" data-p="no">${esc(t("Stay here"))}</button></div>`;
    a.hidden = false;
    clearTimeout(this.askT);
    this.askT = setTimeout(() => { a.hidden = true; }, 30e3);
    a.querySelector("[data-p=no]").addEventListener("click", () => { a.hidden = true; });
    a.querySelector("[data-p=go]").addEventListener("click", async () => {
      a.hidden = true;
      let tr = null;
      try { tr = await K.loadTravel(); } catch { /* offline */ }
      const o = L.legsFrom(tr?.legs, s.cityId, s.man?.cities).find((x) => x.leg.id === m.leg);
      if (o && s.cityId === m.from && !s.busy()) s.trip(o); else s.toast(t("This trip could not start. Try Travel."));
    });
    a.querySelector("[data-p=go]").focus({ preventScroll: true });
  }

  // --- the dialog -----------------------------------------------------------------------------------------------------
  dialog() {
    const s = this.s, st = this.state, close = `<button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button>`;
    if (!s.online) return s.dialog(`<h2>👥 ${esc(t("Party"))}</h2><p>${esc(t("Parties are only on atlasvn.online, where online play runs."))}</p><div class="gm-row">${close}</div>`);
    if (!st) {
      const d = s.dialog(`<h2>👥 ${esc(t("Party"))}</h2>
        <p class="gm-muted">${esc(t("Play together with up to 3 friends: you see each other's city on a mini map, send emotes and take trips together. No chat. The party ends when everyone leaves."))}</p>
        <div class="gm-row"><button type="button" class="gm-btn gm-primary" data-p="new">${esc(t("Create a party"))}</button></div>
        <form class="gm-form gm-pjoin" novalidate><label>${esc(t("Or join with a code"))}<input name="code" maxlength="7" autocomplete="off" autocapitalize="characters" spellcheck="false" inputmode="text" placeholder="ABC234" pattern="[A-Za-z2-9 -]{6,7}"></label>
        <p class="gm-err" role="alert"></p><div class="gm-row"><button type="submit" class="gm-btn">${esc(t("Join"))}</button>${close}</div></form>`, "[data-p=new]");
      d.querySelector("[data-p=new]").addEventListener("click", () => { this.open(null); s.closeDialog(); });
      const f = d.querySelector("form");
      f.addEventListener("submit", (e) => {
        e.preventDefault();
        const c = cleanCode(f.code.value);
        if (!c) { f.querySelector(".gm-err").textContent = t("A party code is 6 letters and digits, like ABC234."); return; }
        this.open(c); s.closeDialog();
      });
      return;
    }
    const lead = st.lead === st.you;
    const d = s.dialog(`<h2>👥 ${esc(t("Party"))}</h2>
      <p>${esc(t("Code"))}: <b class="gm-pcode">${esc(st.code)}</b> <button type="button" class="gm-btn" data-p="copy">${esc(t("Copy"))}</button></p>
      <p class="gm-muted">${esc(lead ? t("You lead: when you start a trip, members in the same city are asked to join it.") : t("When the leader starts a trip from your city, you are asked to join it."))}</p>
      ${lead ? `<label class="gm-check"><input type="checkbox" data-p="guide"${this.guide ? " checked" : ""}> ${esc(t("Guide the group: each landmark you look at (E) becomes the next stop, shown to the others as a golden beam."))}</label>` : ""}
      <ul class="gm-pmem">${st.members.map((m, i) => `<li><span class="gm-pdot" style="background:${COLORS[i % 4]}"></span><b>${esc(m.name)}</b>${m.id === st.you ? ` (${esc(t("you"))})` : ""}${m.id === st.lead ? ` ⭐ ${esc(t("leader"))}` : ""} · ${esc(s.provinceName(m.home))}<br><span class="gm-muted">${m.scene ? esc(t("in {city}", { city: s.cityName(m.scene) })) : "…"}${m.shard ? ` · ${esc(t("room {n}", { n: m.shard + 1 }))}` : ""}</span></li>`).join("")}</ul>
      <div class="gm-emotes" role="group" aria-label="${esc(t("Emotes to the party"))}">${EMOTES.map((e, i) => `<button type="button" class="gm-btn gm-emo" data-pe="${i}">${e}</button>`).join("")}</div>
      <div class="gm-row"><button type="button" class="gm-btn gm-warn" data-p="leave">${esc(t("Leave the party"))}</button>${close}</div>`, "[data-p=copy]");
    d.querySelector("[data-p=copy]").addEventListener("click", () => navigator.clipboard?.writeText(st.code).then(() => s.toast(t("Copied."))).catch(() => {}));
    d.querySelector("[data-p=guide]")?.addEventListener("change", (e) => { this.guide = e.target.checked; if (!this.guide) this.send({ t: "stop", i: -1 }); });
    d.querySelector("[data-p=leave]").addEventListener("click", () => { this.dead = true; this.leave(false); s.closeDialog(); });
    d.querySelectorAll("[data-pe]").forEach((b) => b.addEventListener("click", () => { this.send({ t: "emote", e: +b.dataset.pe }); s.toast(`👥 ${EMOTES[+b.dataset.pe]}`); }));
  }

  // --- the mini map: the 65 scenes as dots, the party on them (drawn on change only) --------------------------------
  render() {
    const s = this.s, st = this.state, map = this.map;
    if (!map) return;
    this.btn.classList.toggle("gm-on", !!st);
    map.hidden = !st || !s.man;
    if (map.hidden) return;
    const cv = map.querySelector("canvas"), c = cv.getContext("2d"), W = cv.width, H = cv.height, pad = 22;
    const cities = s.man.cities, xs = cities.map((x) => x.map.x), ys = cities.map((x) => x.map.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const k = Math.min((W - 2 * pad) / (x1 - x0), (H - 2 * pad) / (y1 - y0)), ox = (W - (x1 - x0) * k) / 2, oy = (H - (y1 - y0) * k) / 2;
    const P = (id) => { const e = s.entry(id); return e ? [ox + (e.map.x - x0) * k, oy + (e.map.y - y0) * k] : null; };
    c.clearRect(0, 0, W, H);
    c.fillStyle = "#101923e6"; c.fillRect(0, 0, W, H);
    c.fillStyle = "#c9a45c66";
    for (const e of cities) { const [x, y] = P(e.id); c.beginPath(); c.arc(x, y, 3, 0, 7); c.fill(); }
    const here = P(s.cityId);
    if (here) { c.strokeStyle = "#ffffff"; c.lineWidth = 2; c.beginPath(); c.arc(here[0], here[1], 9, 0, 7); c.stroke(); }
    const at = new Map();
    st.members.forEach((m, i) => {
      const p = m.scene && P(m.scene);
      if (!p) return;
      const n = at.get(m.scene) || 0; at.set(m.scene, n + 1);
      const x = p[0] + n * 9, y = p[1] - n * 4;
      c.fillStyle = COLORS[i % 4]; c.beginPath(); c.arc(x, y, 8, 0, 7); c.fill();
      c.fillStyle = "#1a1408"; c.font = "bold 11px system-ui"; c.textAlign = "center"; c.textBaseline = "middle";
      c.fillText([...m.name][0].toUpperCase(), x, y + 0.5);
    });
    const label = st.members.map((m) => `${m.name}: ${m.scene ? s.cityName(m.scene) : "…"}`).join("; ");
    map.setAttribute("aria-label", `${t("Party {code}", { code: st.code })}. ${label}`);
    map.title = label;
  }
}

function injectCss() {
  if (document.getElementById("gm4p-css")) return;
  const st = document.createElement("style");
  st.id = "gm4p-css";
  st.textContent = `
.gm-pmap { position: absolute; right: 8px; top: max(48px, var(--gm-top, 56px)); width: 120px; height: 160px; padding: 0; border: 1px solid #c9a45c88; border-radius: 8px; overflow: hidden; background: none; pointer-events: none; }
.gm-pmap canvas { width: 100%; height: 100%; display: block; }
.gm-pmap[hidden], .gm-pask[hidden] { display: none; }
.gm-pbtn.gm-on { border-color: #f0c040; background: #3a2c10; }
.gm-pask { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(340px, calc(100% - 32px)); background: var(--panel, #101923f8); border: 1px solid #f0c040; border-radius: 10px; padding: 10px 14px; }
.gm-pask p { margin: 0 0 6px; font-size: 14px; }
.gm-pcode { font: 700 22px ui-monospace, monospace; letter-spacing: 3px; color: #f0c040; }
.gm-pmem { list-style: none; padding: 0; } .gm-pmem li { margin: 6px 0; }
.gm-pdot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 6px; }
.gm-pjoin input { text-transform: uppercase; letter-spacing: 2px; }
@media (max-width: 700px) { .gm-pbtn span { display: none; } .gm-pmap { width: 84px; height: 112px; top: auto; bottom: 214px; } } /* above the emotes, clear of the card's ✕ */
@media (max-height: 500px) and (orientation: landscape) { .gm-pbtn span { display: none; } .gm-pmap { width: 72px; height: 96px; } }
`;
  document.head.appendChild(st);
}
