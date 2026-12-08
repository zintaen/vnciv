// Free-text chat (owner 2026-12-06; the rules: worker/chat.js). Its one opener is the chat pill (mode.js); its keys
// (keys.js, the Controls tab's Online group, as the reference's): Enter the chat, / a nearby line (a bubble over the
// head for those within 30 m). The panel is ../chat.js, a lazy chunk fetched at the first open or the first line.
import { t } from "../../../i18n.js";
import { register } from "../registry.js";
import { addKey } from "../keys.js";
import { ICON } from "../mode.js";

export const NEAR_PREFIX = "/";
const load = (S) => (S.chatP ||= import("../chat.js").then((m) => (S.chat = m.attach(S))).catch((err) => { console.warn("game: chat.js", err); S.chatP = null; }));
const open = (S, pre) => { load(S).then(() => S.chat?.open(pre)); return true; };
// a new account on the socket (signed in or out): the room again, so the server learns it from the cookie
const relink = (S) => { if (S.room) { S.room.close(); S.room = null; S.connect(); } };
const online = () => t("Online");
addKey({ action: "bubble", default: "/", order: 60, group: online, label: () => t("Chat bubble"), run: (S) => open(S, NEAR_PREFIX) });
addKey({ action: "chat", default: "enter", order: 62, group: online, label: () => t("Chat"), run: (S) => { if (!document.activeElement?.closest?.("button, a, summary")) open(S); } });

register("feature", {
  id: "chat", order: 75,
  open: (S) => { // a touch screen's /: the round chat-bubble button (a line to those within 30 m; the reference's)
    if (!S.el.classList.contains("gm-touch")) return;
    const b = document.createElement("button");
    b.type = "button"; b.className = "gm-btn gm-bubblebtn"; b.title = b.ariaLabel = t("Chat bubble");
    b.innerHTML = ICON("M4.5 5.5h15v10h-9l-4.5 3.5v-3.5h-1.5z");
    b.addEventListener("click", () => open(S, NEAR_PREFIX));
    S.el.appendChild(b);
  },
  act: (S, a) => (a === "chat" ? open(S) : undefined),
  back: (S) => (S.chat?.close() ? true : undefined),
  welcome: (S, m) => { S.chatOn = m.chat; S.chat?.welcome(); },
  chatLine: (S, m) => { load(S).then(() => S.chat?.line(m)); },
  chatState: (S, m) => { load(S).then(() => S.chat?.state(m)); },
  signedIn: relink,
  signedOut: relink,
  exit: (S) => S.chat?.close(),
});
