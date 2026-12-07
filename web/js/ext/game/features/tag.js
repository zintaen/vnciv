// Tag (owner 2026-12-06; the server's rules: worker/presence.js Room.tag). "🏃 Tag" in the chat panel (its one
// opener) challenges the nearest signed-in player within 30 m; they accept or decline on a small card (Y / N). The
// challenger is "it" first; touching the other (within 2.5 m here, 3 m at the server) passes "it" on. After 90 s whoever
// is not "it" wins.
import { register } from "../registry.js";
import { t } from "../../../i18n.js";
import { esc } from "../../../format.js";

// (top: under the top bar and its chips, --gm-top, as the card: a phone wraps them onto three rows)
export const TAG_KEY = null; // (no key of its own yet: B is planned for calling your bike, BRIEF item 6; 🏃 in the chat panel opens it)
const ASK_M = 30, HIT_M = 2.5, ASK_MS = 20e3;
const SAY = {
  guest: () => t("Sign in to play tag."),
  gone: () => t("That player can't play tag right now."),
  far: () => t("Too far: get within 30 m to challenge."),
  busy: () => t("One of you is already playing tag."),
  slow: () => t("Wait a few seconds before the next challenge."),
  left: () => t("The other player left: the game is over."),
};
const box = (S, cls, html) => {
  let el = S.el.querySelector(`.${cls}`);
  if (!el) {
    el = document.createElement("div"); el.className = cls; el.setAttribute("role", "status");
    el.style.cssText = "position:absolute;left:50%;top:max(64px, calc(var(--gm-top, 60px) + 4px));transform:translateX(-50%);z-index:5;padding:8px 12px;border-radius:10px;background:var(--panel,#101923f2);border:1px solid var(--line,#c9a45c88);font-size:14px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:center;max-width:calc(100% - 16px)";
    S.el.appendChild(el);
  }
  el.innerHTML = html; el.hidden = !html;
  return el;
};
const near = (S, id) => S.peers.get(id);
const dist = (S, p) => Math.hypot(p.x - S.px, p.y - S.py); // (its last reported spot, the one the server checks)

/** The chat panel's 🏃 button: challenge the nearest signed-in player in sight. */
export function ask(S) {
  if (!S.player || !S.room || S.netState !== "on") { S.toast(SAY.guest()); return true; }
  if (S.tag) { S.toast(SAY.busy()); return true; }
  let best = null, bd = ASK_M;
  for (const p of S.peers.values()) if (p.k && p.g?.visible && dist(S, p) < bd) { best = p; bd = dist(S, p); }
  if (!best) { S.toast(t("No signed-in player within 30 m to challenge.")); return true; }
  S.room.send({ t: "tag", a: "ask", to: best.id });
  S.toast(t("You challenged {name} to tag.", { name: best.name }));
  return true;
}
function answer(S, yes) {
  const q = S.tagAsk;
  if (!q) return;
  S.tagAsk = null; clearTimeout(q.timer); box(S, "gm-chaseask", "");
  S.room?.send({ t: "tag", a: yes ? "yes" : "no", to: q.from });
}
function end(S, msg) {
  if (!S.tag) return;
  clearInterval(S.tag.timer); S.tag = null; box(S, "gm-chase", "");
  if (msg) S.toast(msg);
}
function tick(S) {
  const g = S.tag, left = g.end - Date.now();
  if (left <= 0) return end(S, g.it ? t("Time! You were \"it\": {name} wins.", { name: g.name }) : t("Time! You got away: you win."));
  const s = Math.ceil(left / 1000), clock = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  box(S, "gm-chase", `🏃 ${esc(g.it ? t("You are \"it\": catch {name}!", { name: g.name }) : t("Run! {name} is \"it\".", { name: g.name }))} <b>${clock}</b>`);
  const p = near(S, g.w);
  if (g.it && Date.now() > g.safe && p && dist(S, p) <= HIT_M && Date.now() - (g.sent || 0) > 500) { g.sent = Date.now(); S.room?.send({ t: "tag", a: "hit" }); }
}
function onTag(S, m) {
  if (m.a === "x") S.toast((SAY[m.s] || SAY.gone)());
  else if (m.a === "no") S.toast(t("{name} declined.", { name: m.name }));
  else if (m.a === "ask") {
    if (S.tagAsk || S.tag) return S.room?.send({ t: "tag", a: "no", to: m.from });
    S.tagAsk = { from: m.from, timer: setTimeout(() => answer(S, false), ASK_MS) };
    const el = box(S, "gm-chaseask", `🏃 ${esc(t("{name} challenges you to tag.", { name: m.name }))}
      <button type="button" class="gm-btn gm-primary" data-tag="yes">${esc(t("Play (Y)"))}</button>
      <button type="button" class="gm-btn" data-tag="no">${esc(t("No thanks (N)"))}</button>`);
    el.onclick = (e) => { const b = e.target.closest("[data-tag]"); if (b) answer(S, b.dataset.tag === "yes"); };
    S.kick();
  } else if (m.a === "go" || m.a === "it") {
    const now = Date.now();
    if (m.a === "go") { end(S); S.tag = { w: m.w, name: m.name, timer: setInterval(() => S.tag && tick(S), 250) }; }
    if (!S.tag) return;
    Object.assign(S.tag, { it: m.it, end: now + m.left, safe: now + 3000 });
    if (m.a === "it") S.toast(m.it ? t("Tagged! Now you are \"it\".") : t("Got them! Now run."));
    tick(S);
  } else if (m.a === "end") end(S, m.s === "left" ? SAY.left() : t("Tag stopped."));
}

register("feature", {
  id: "tag", order: 76,
  key: (S, k) => {
    if (S.tagAsk && (k === "y" || k === "n")) { answer(S, k === "y"); return true; }
    return k === TAG_KEY ? ask(S) : undefined;
  },
  tag: onTag,
  welcome: (S) => { end(S); answer(S, false); }, // (a new socket: the old one's game ended at the server)
  exit: (S) => { end(S); if (S.tagAsk) { clearTimeout(S.tagAsk.timer); S.tagAsk = null; } },
});
