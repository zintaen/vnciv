// The chat panel (owner 2026-12-06; opened by features/chat.js: 💬 or Enter; the server's rules: worker/chat.js).
// Bottom left: the recent lines and an input; the first open shows who reads the lines and how they are kept. A line
// starting with "/" (or with 📍 on) reaches only players within 30 m. Mute and block are per account (its chat key) and
// kept on this device; a block also asks the server to stop lines both ways. A report names a line by its id.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { NEAR_PREFIX, BLOCK_KEY, MUTE_KEY } from "./features/chat.js";
import { ask as tagAsk } from "./features/tag.js";

const MAX = 160, KEEP = 50, BUBBLE = 32, LIST = 30, SEEN = "vnciv-chat-seen";
const get = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: this session only */ } };
const SAY = {
  guest: () => t("Sign in to chat."),
  slow: () => t("Slow down: one line every 1.5 seconds, 20 a minute."),
  link: () => t("Links and web addresses are not allowed in chat."),
  contact: () => t("Phone numbers, Zalo, Facebook and other contact handles are not allowed in chat."),
  long: () => t("Too long: 160 characters at most."),
  reported: () => t("Reported. The line is kept 72 hours for review, then deleted."),
};

const CSS = `
.gm-chat { position: absolute; left: 8px; bottom: 30px; width: min(380px, calc(100% - 16px)); max-height: 50%; display: flex; flex-direction: column; gap: 6px; background: var(--panel, #101923f2); border: 1px solid var(--line, #c9a45c88); border-radius: 10px; padding: 8px 10px; z-index: 4; }
.gm-chat[hidden], .gm-chat [hidden] { display: none; }
.gm-chat h3 { margin: 0 24px 0 0; font: 600 14px var(--serif, Georgia); color: var(--gold-bright, #ecd08e); }
.gm-chat-notice { font-size: 12px; overflow: auto; } .gm-chat-notice p { margin: 4px 0; }
.gm-chat-log { list-style: none; margin: 0; padding: 0; overflow: auto; min-height: 0; flex: 1; font-size: 13px; }
.gm-chat-log li { padding: 2px 4px; border-radius: 4px; overflow-wrap: anywhere; cursor: pointer; }
.gm-chat-log li:hover, .gm-chat-log li:focus-visible, .gm-chat-log li[aria-selected=true] { background: #ecd08e22; outline: none; }
.gm-chat-log li.gm-me { cursor: default; } .gm-chat-log b { color: var(--gold-bright, #ecd08e); }
.gm-chat-acts { display: flex; gap: 4px; flex-wrap: wrap; align-items: center; font-size: 12px; }
.gm-chat-acts .gm-btn, .gm-chat-foot .gm-btn { min-height: 28px; padding: 3px 8px; font-size: 12px; }
.gm-chat-st { margin: 0; font-size: 12px; color: #ffd9a0; } .gm-chat-st:empty { display: none; }
.gm-chat-form { display: flex; gap: 6px; } .gm-chat-form input { flex: 1; min-width: 0; font: 14px var(--sans, system-ui); padding: 6px 8px; border-radius: 6px; border: 1px solid #c9a45c88; background: #0b1118; color: var(--ink, #efe4c6); min-height: 36px; }
.gm-chat-form.gm-near input, .gm-chat-near[aria-pressed=true] { border-color: #7fd3a0; }
.gm-chat-gate { margin: 0; font-size: 13px; }
.gm-chat-foot { margin: 0; display: flex; gap: 6px; flex-wrap: wrap; }
@media (max-width: 700px) { .gm-chat { bottom: calc(34px + env(safe-area-inset-bottom, 0px)); max-height: 45%; } }
`;

/** The panel for session S → {open, close, line, state, welcome}. */
export function attach(S) {
  const el = document.createElement("section");
  el.className = "gm-chat"; el.hidden = true;
  el.setAttribute("role", "region"); el.setAttribute("aria-label", t("Chat"));
  el.innerHTML = `<style>${CSS}</style>
    <button type="button" class="gm-x" data-c="close" aria-label="${esc(t("Close"))}">✕</button>
    <h3>💬 ${esc(t("Chat"))}</h3>
    <div class="gm-chat-notice" hidden>
      <p>${esc(t("Only signed-in players can chat and read chat. A plain line reaches every signed-in player in this area (the same 25 km region); start it with / (or turn on 📍) and it reaches only those within 30 m."))}</p>
      <p>${esc(t("Lines are relayed, not stored. If someone reports a line, that line, its sender and the reporter are kept 72 hours for review, then deleted."))}</p>
      <p>${esc(t("No links, phone numbers or contact handles. Rude words are masked. Click or tap a line to mute, block or report its sender: mute hides them on this device; block also stops your lines reaching each other."))}</p>
      <p>${esc(t("Don't share personal information (phone number, address, school)."))}</p>
      <button type="button" class="gm-btn gm-primary" data-c="seen">${esc(t("Got it"))}</button>
    </div>
    <ol class="gm-chat-log" aria-live="polite"></ol>
    <div class="gm-chat-acts" hidden><span></span>
      <button type="button" class="gm-btn" data-c="mute">${esc(t("Mute"))}</button>
      <button type="button" class="gm-btn" data-c="block">${esc(t("Block"))}</button>
      <button type="button" class="gm-btn gm-warn" data-c="report">${esc(t("Report"))}</button></div>
    <p class="gm-chat-st" role="status"></p>
    <p class="gm-chat-gate" hidden></p>
    <form class="gm-chat-form">
      <button type="button" class="gm-btn gm-chat-near" data-c="near" aria-pressed="false" title="${esc(t("Only people within 30 m (or start the line with /)"))}" aria-label="${esc(t("Only people nearby"))}">📍</button>
      <input name="m" maxlength="${MAX + NEAR_PREFIX.length}" autocomplete="off" enterkeyhint="send" aria-label="${esc(t("Your message"))}" placeholder="${esc(t("Message the area (/ for people nearby)"))}">
      <button type="submit" class="gm-btn">${esc(t("Send"))}</button>
    </form>
    <p class="gm-chat-foot"><button type="button" class="gm-btn" data-c="tag" title="${esc(t("Challenge the nearest player to tag"))}">🏃 ${esc(t("Tag"))}</button>
      <button type="button" class="gm-btn" data-c="info">${esc(t("About chat"))}</button>
      <button type="button" class="gm-btn" data-c="clear" hidden></button></p>`;
  S.el.appendChild(el);
  const $ = (s) => el.querySelector(s), log = $(".gm-chat-log"), form = $(".gm-chat-form"), input = form.m, btn = S.$(".gm-chatbtn");
  let sel = null;
  const say = (msg) => { $(".gm-chat-st").textContent = msg; if (el.hidden) S.toast(msg); };
  const lists = () => ({ mute: get(MUTE_KEY, []), block: get(BLOCK_KEY, []) });
  const hide = (k) => { for (const li of log.querySelectorAll("li")) if (li.dataset.k === k) li.remove(); };
  const sendBlocks = () => S.room?.send({ t: "block", k: lists().block });

  function gate() { // who may write here: offline, a guest, a ban, or the form
    const g = $(".gm-chat-gate"), { mute, block } = lists(), n = new Set([...mute, ...block]).size;
    let html = "";
    if (!S.online) html = esc(t("Chat works when you play online at atlasvn.online."));
    else if (!S.player) html = `${esc(t("Sign in to chat. Guests see who is around but cannot chat."))} <button type="button" class="gm-btn" data-c="signin">🔑 ${esc(t("Sign in"))}</button>`;
    else if (S.chatOn === "ban") html = esc(t("You can't chat right now."));
    else if (S.chatOn === "age") html = `<label class="gm-check"><input type="checkbox" data-c="age13"> ${esc(t("I am 13 or older."))}</label> <button type="button" class="gm-btn gm-primary" data-c="age" disabled>${esc(t("Start chatting"))}</button><br><span class="gm-muted">${esc(t("Chat is for players aged 13 and over. Asked once for your account."))}</span>`;
    g.innerHTML = html;
    g.hidden = !html; form.hidden = !!html;
    const c = $("[data-c=clear]");
    c.hidden = !n; c.textContent = t("Unmute and unblock everyone ({n})", { n });
  }
  function pick(li) {
    for (const x of log.querySelectorAll("[aria-selected]")) x.removeAttribute("aria-selected");
    sel = li && !li.classList.contains("gm-me") ? li.dataset : null;
    if (sel) li.setAttribute("aria-selected", "true");
    $(".gm-chat-acts").hidden = !sel;
    if (sel) $(".gm-chat-acts span").textContent = `${sel.n}:`;
  }
  function send() {
    let text = input.value.trim(), near = $("[data-c=near]").getAttribute("aria-pressed") === "true";
    if (text.startsWith(NEAR_PREFIX)) { near = true; text = text.slice(NEAR_PREFIX.length).trim(); }
    if (!text) return api.close(); // (Enter on an empty line: back to the game)
    if ([...text].length > MAX) return say(SAY.long());
    if (!S.room || S.netState !== "on") return say(t("Not connected to the room. Try again in a moment."));
    S.room.send({ t: "chat", text, near });
    input.value = ""; form.classList.remove("gm-near"); $(".gm-chat-st").textContent = "";
  }

  form.addEventListener("submit", (e) => { e.preventDefault(); send(); });
  input.addEventListener("input", () => form.classList.toggle("gm-near", input.value.startsWith(NEAR_PREFIX)));
  log.addEventListener("click", (e) => pick(e.target.closest("li")));
  log.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { pick(e.target.closest("li")); e.preventDefault(); } });
  el.addEventListener("click", (e) => {
    const c = e.target.closest("[data-c]")?.dataset.c;
    if (!c) return;
    const l = lists();
    if (c === "close") api.close();
    else if (c === "age13") $("[data-c=age]").disabled = !e.target.checked;
    else if (c === "age") S.room?.send({ t: "age", ok: true });
    else if (c === "seen") { put(SEEN, 1); $(".gm-chat-notice").hidden = true; input.focus(); }
    else if (c === "info") $(".gm-chat-notice").hidden = false;
    else if (c === "near") { const b = $("[data-c=near]"); b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true")); input.focus(); }
    else if (c === "signin") S.accountDialog("login");
    else if (c === "tag") { api.close(); tagAsk(S); }
    else if (c === "clear") { put(MUTE_KEY, []); put(BLOCK_KEY, []); sendBlocks(); gate(); }
    else if (sel && c === "report") { S.room?.send({ t: "report", m: sel.m }); pick(null); }
    else if (sel && (c === "mute" || c === "block")) {
      const key = c === "mute" ? MUTE_KEY : BLOCK_KEY, k = sel.k, n = sel.n;
      put(key, [...new Set([...l[c], k])].slice(-LIST));
      if (c === "block") sendBlocks();
      hide(k); pick(null); gate();
      say(c === "mute" ? t("{name} is muted on this device.", { name: n }) : t("{name} is blocked: you no longer see each other's lines.", { name: n }));
    }
  });

  const api = {
    open() {
      gate();
      el.hidden = false; btn?.classList.remove("gm-new");
      $(".gm-chat-notice").hidden = !!get(SEEN, 0);
      (!$(".gm-chat-notice").hidden ? $("[data-c=seen]") : form.hidden ? el.querySelector(".gm-chat-gate input, .gm-chat-gate button, [data-c=close]") : input).focus();
    },
    /** → true when it was open (Esc closes it first). */
    close() {
      if (el.hidden) return false;
      el.hidden = true; pick(null); S.canvas.focus({ preventScroll: true });
      return true;
    },
    line(m) {
      const { mute, block } = lists();
      if (!m?.text || mute.includes(m.k) || block.includes(m.k)) return;
      const me = m.from === S.myId, li = document.createElement("li");
      if (me) li.className = "gm-me"; else li.tabIndex = 0;
      Object.assign(li.dataset, { m: m.id, k: m.k || "", n: m.name || "" });
      li.innerHTML = `<b>${esc(m.name || "")}</b>${m.near ? " 📍" : ""}: ${esc(m.text)}`;
      log.appendChild(li);
      while (log.children.length > KEEP) log.firstChild.remove();
      log.scrollTop = log.scrollHeight;
      if (el.hidden && !me) btn?.classList.add("gm-new");
      // a speech bubble over the sender, when in sight (a room-wide line can come from kilometres away)
      if (me || S.peers.get(m.from)?.g?.visible) { S.bubble(me ? "me" : m.from, [...m.text].length > BUBBLE ? `${[...m.text].slice(0, BUBBLE - 1).join("")}…` : m.text, 6000); S.kick(); } // (6 s: time to read; kick: an idle loop draws it)
    },
    state(m) {
      if (m.s === "on" || m.s === "age") { S.chatOn = m.s; gate(); if (m.s === "on" && !el.hidden) input.focus(); }
      else if (m.s === "ban") { S.chatOn = "ban"; gate(); say(m.until ? t("You can't chat until {time}.", { time: new Date(m.until).toLocaleString() }) : t("You can't chat right now.")); }
      else if (SAY[m.s]) say(SAY[m.s]());
    },
    welcome() { if (lists().block.length) sendBlocks(); if (!el.hidden) gate(); },
  };
  api.welcome();
  return api;
}
