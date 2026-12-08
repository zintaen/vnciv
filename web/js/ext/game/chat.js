// The chat panel (owner 2026-12-06; opened by features/chat.js: the chat pill, Enter, or / for a nearby line; the
// server's rules: worker/chat.js). Owner 2026-12-08: as the reference's: a title with its key, Close, one input (a
// guest's "Sign in to chat") and the line of hints; the recent lines above it. A line starting with "/" reaches only
// players within 30 m. The server still checks every line (rate, length, links, contact details); its refusals show
// on the status line. Lines are escaped (esc) before they are drawn.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { keyName, keyOf } from "./keys.js";
import { NEAR_PREFIX } from "./features/chat.js";

const MAX = 160, KEEP = 50, BUBBLE = 32;
const SAY = {
  guest: () => t("Sign in to chat."),
  slow: () => t("Slow down: one line every 1.5 seconds, 20 a minute."),
  link: () => t("Links and web addresses are not allowed in chat."),
  contact: () => t("Phone numbers, Zalo, Facebook and other contact handles are not allowed in chat."),
  long: () => t("Too long: 160 characters at most."),
};

const CSS = `
.gm-chat { position: absolute; left: 18px; bottom: 18px; width: min(342px, calc(100% - 36px)); max-height: 50%; display: flex; flex-direction: column; gap: 8px; z-index: 4; padding: 12px 14px; border-radius: 14px;
  background: var(--glass); border: 1px solid var(--glass-line); color: var(--hud-ink); -webkit-backdrop-filter: blur(18px) saturate(1.15); backdrop-filter: blur(18px) saturate(1.15); font-weight: 300;
  transition: opacity .2s, transform .25s cubic-bezier(.2,.8,.2,1), display .25s allow-discrete; }
@starting-style { .gm-chat { opacity: 0; transform: translateY(6px); } }
.gm-chat[hidden], .gm-chat [hidden] { display: none; }
.gm-chat-head { display: flex; align-items: center; gap: 8px; }
.gm-chat-head h3 { margin: 0; flex: 1; font: 400 11px var(--sans, system-ui); letter-spacing: .22em; text-transform: uppercase; }
.gm-chat-head kbd { margin-left: 8px; font: 400 10px var(--sans, system-ui); letter-spacing: 0; text-transform: none; padding: 1px 5px; border: 1px solid rgba(246,238,242,.45); border-radius: 4px; }
.gm-chat-x { background: none; border: 0; color: inherit; font: 400 10px var(--sans, system-ui); letter-spacing: .22em; text-transform: uppercase; opacity: .7; cursor: pointer; padding: 4px 0; }
.gm-chat-log { list-style: none; margin: 0; padding: 0; overflow: auto; min-height: 0; flex: 1; font-size: 13px; }
.gm-chat-log:empty { display: none; }
.gm-chat-log li { padding: 2px 0; overflow-wrap: anywhere; }
.gm-chat-st { margin: 0; font-size: 12px; } .gm-chat-st:empty { display: none; }
.gm-chat-form { display: flex; } .gm-chat-form input, .gm-chat-signin { flex: 1; min-width: 0; min-height: 38px; text-align: left; font: inherit; font-size: 13px; color: inherit; background: rgba(246,238,242,.06); border: 1px solid rgba(246,238,242,.18); border-radius: 10px; padding: 0 12px; }
.gm-chat-hint { margin: 0; font-size: 11px; opacity: .62; }
.gm-touch .gm-chat { left: auto; right: 12px; bottom: auto; top: 104px; width: min(342px, calc(100% - 24px)); max-height: 40%; } /* (a phone: under its pill, which stays in view) */
.gm-touch .gm-chat-head kbd { display: none; }
html.no-motion .gm-chat { transition: none; }
`;

/** The panel for session S → {open, close, line, state, welcome}. */
export function attach(S) {
  const el = document.createElement("section");
  el.className = "gm-chat"; el.hidden = true;
  el.setAttribute("role", "region"); el.setAttribute("aria-label", t("Chat"));
  el.innerHTML = `<style>${CSS}</style>
    <div class="gm-chat-head"><h3>${esc(t("Chat"))} <kbd>Enter</kbd></h3><button type="button" class="gm-chat-x" data-c="close">${esc(t("Close"))}</button></div>
    <ol class="gm-chat-log" aria-live="polite"></ol>
    <p class="gm-chat-st" role="status"></p>
    <form class="gm-chat-form">
      <input name="m" maxlength="${MAX + NEAR_PREFIX.length}" autocomplete="off" enterkeyhint="send" aria-label="${esc(t("Your message"))}" placeholder="${esc(t("Say something"))}">
      <button type="button" class="gm-btn gm-chat-signin" data-c="signin" hidden>${esc(t("Sign in to chat"))}</button>
    </form>
    <p class="gm-chat-hint"></p>`;
  S.el.appendChild(el);
  const $ = (s) => el.querySelector(s), log = $(".gm-chat-log"), form = $(".gm-chat-form"), input = form.m, btn = S.$(".gm-chatbtn");
  const say = (msg) => { $(".gm-chat-st").textContent = msg; if (el.hidden) S.toast(msg); };

  function gate() { // a guest (or offline): the one button in the input's place
    const can = !!(S.online && S.player);
    input.hidden = !can; $("[data-c=signin]").hidden = can;
    $(".gm-chat-hint").textContent = t("/ talk nearby · {k} challenge someone to tag", { k: keyName(keyOf("tag")) });
  }
  function send() {
    let text = input.value.trim(), near = false;
    if (text.startsWith(NEAR_PREFIX)) { near = true; text = text.slice(NEAR_PREFIX.length).trim(); }
    if (!text) return api.close(); // (Enter on an empty line: back to the game)
    if ([...text].length > MAX) return say(SAY.long());
    if (!S.room || S.netState !== "on") return say(t("Not connected to the room. Try again in a moment."));
    S.room.send({ t: "chat", text, near });
    input.value = ""; $(".gm-chat-st").textContent = "";
  }

  form.addEventListener("submit", (e) => { e.preventDefault(); send(); });
  el.addEventListener("click", (e) => {
    const c = e.target.closest("[data-c]")?.dataset.c;
    if (c === "close") api.close();
    else if (c === "signin") { api.close(); S.accountDialog("login"); }
  });

  const api = {
    /** pre: text to start the line with (the / key: a nearby line). */
    open(pre = "") {
      gate();
      el.hidden = false; btn?.classList.remove("gm-new"); btn?.setAttribute("aria-expanded", "true");
      if (!input.hidden) { if (pre && !input.value) input.value = pre; input.focus(); } else $("[data-c=signin]").focus();
    },
    /** → true when it was open (Esc closes it first). */
    close() {
      if (el.hidden) return false;
      el.hidden = true; btn?.setAttribute("aria-expanded", "false"); S.canvas.focus({ preventScroll: true });
      return true;
    },
    line(m) {
      if (!m?.text) return;
      const me = m.from === S.myId, li = document.createElement("li");
      li.innerHTML = `<b>${esc(m.name || "")}</b>: ${esc(m.text)}`;
      log.appendChild(li);
      while (log.children.length > KEEP) log.firstChild.remove();
      log.scrollTop = log.scrollHeight;
      if (el.hidden && !me) btn?.classList.add("gm-new");
      // a speech bubble over the sender, when in sight (a room-wide line can come from kilometres away)
      if (me || S.peers.get(m.from)?.g?.visible) { S.bubble(me ? "me" : m.from, [...m.text].length > BUBBLE ? `${[...m.text].slice(0, BUBBLE - 1).join("")}…` : m.text, 6000); S.kick(); } // (6 s: time to read; kick: an idle loop draws it)
    },
    state(m) {
      if (m.s === "on" || m.s === "age") { S.chatOn = m.s; gate(); }
      else if (m.s === "ban") { S.chatOn = "ban"; say(m.until ? t("You can't chat until {time}.", { time: new Date(m.until).toLocaleString() }) : t("You can't chat right now.")); }
      else if (SAY[m.s]) say(SAY[m.s]());
    },
    welcome() { if (!el.hidden) gate(); },
  };
  return api;
}
