// Free-text chat (owner 2026-12-06; the rules: worker/chat.js). Its one opener is the 💬 button (mode.js), Enter its
// key; the panel is ../chat.js, a lazy chunk fetched at the first open or the first line that arrives.
import { register } from "../registry.js";

// (one place for the key and the nearby prefix, for the key-binding registry to take over later)
export const CHAT_KEY = "Enter", NEAR_PREFIX = "/";
const load = (S) => (S.chatP ||= import("../chat.js").then((m) => (S.chat = m.attach(S))).catch((err) => { console.warn("game: chat.js", err); S.chatP = null; }));
export const BLOCK_KEY = "vnciv-chat-block", MUTE_KEY = "vnciv-chat-mute"; // (this device's lists of chat keys, ../chat.js)
const blocks = () => { try { return JSON.parse(localStorage.getItem(BLOCK_KEY) || "[]").length > 0; } catch { return false; } };
const open = (S) => { load(S).then(() => S.chat?.open()); return true; };
// a new account on the socket (signed in or out): the room again, so the server learns it from the cookie
const relink = (S) => { if (S.room) { S.room.close(); S.room = null; S.connect(); } };

register("feature", {
  id: "chat", order: 75,
  act: (S, a) => (a === "chat" ? open(S) : undefined),
  key: (S, k) => (k === CHAT_KEY.toLowerCase() && !document.activeElement?.closest?.("button, a, summary") ? open(S) : undefined),
  back: (S) => (S.chat?.close() ? true : undefined),
  // (a socket that blocked accounts on this device tells the server again, before any line can arrive)
  welcome: (S, m) => { S.chatOn = m.chat; if (S.chat || blocks()) load(S).then(() => S.chat?.welcome()); },
  chatLine: (S, m) => { load(S).then(() => S.chat?.line(m)); },
  chatState: (S, m) => { load(S).then(() => S.chat?.state(m)); },
  signedIn: relink,
  signedOut: relink,
  exit: (S) => S.chat?.close(),
});
