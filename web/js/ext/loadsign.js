// The one sign that something is still loading (owner 2026-12-26): a small ring at the right edge, on the map, in the seamless zoom and
// in the street alike. It counts what a player notices (squares of streets and houses, near buildings), never single files.
//   report("street", { squares: 3, models: 1, place: "Phường …" });   report("street", null);
import { t } from "../i18n.js";
import "../i18n/vi-loadsign.js";

const AFTER = 1000, LEAST = 1500, STALL = 12000; // ms: loading that long before it shows; shown at least that long; nothing new for that long: held up
/** When it shows and what it says of one piece of loading (pure) → feed(now, left, share?, online) → {show, share, stalled}. share:
 *  known better elsewhere; else of the most that was ever left, and never back. */
export function createCount() {
  let from = null, most = 0, best = 0, last = -1, movedT = 0, shownT = null;
  return function feed(now, left, share = null, online = true) {
    if (left > 0) {
      if (from == null) { from = now; most = best = 0; last = -1; movedT = now; }
      most = Math.max(most, left);
      const was = best; best = Math.max(best, Math.min(1, share ?? 1 - left / most));
      if (left !== last || best > was) movedT = now;
      last = left;
      if (shownT == null && now - from >= AFTER) shownT = now;
    } else { from = null; if (shownT != null) { best = 1; if (now - shownT >= LEAST) shownT = null; } }
    return { show: shownT != null, share: best, stalled: left > 0 && (!online || now - movedT > STALL) };
  };
}

const CSS = `
.load-sign { position: fixed; z-index: 3; right: 14px; top: 62px; width: 32px; height: 32px; border-radius: 50%; opacity: 0; visibility: hidden; transition: opacity .4s, visibility 0s .4s; background: #0f1620d9; box-shadow: 0 1px 6px #0007; color: #ecd08e; }
.load-sign.on { opacity: 1; visibility: visible; transition: opacity .4s; }
.load-sign svg { position: absolute; inset: 5px; transform: rotate(-90deg); overflow: visible; }
.load-sign circle { fill: none; stroke: currentColor; stroke-width: 3; } .load-sign circle:first-child { opacity: .25; }
.load-sign circle + circle { stroke-linecap: round; transition: stroke-dashoffset .3s; }
.load-sign.on:not(.held) svg { animation: load-turn 2.4s linear infinite; }
.load-sign.held { color: #ff9f6b; } .load-sign.held circle + circle { stroke-dasharray: 5 5 !important; stroke-dashoffset: 0 !important; }
.load-sign > span { position: absolute; right: 40px; top: 50%; transform: translateY(-50%); width: max-content; max-width: min(300px, 70vw); padding: 7px 11px; border-radius: 8px; background: #0f1620f2; color: #f6eee0; font: 500 13px/1.35 var(--sans, system-ui); opacity: 0; visibility: hidden; pointer-events: none; }
.load-sign:is(:hover, :focus-visible) > span { opacity: 1; visibility: visible; }
.load-sign:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
@keyframes load-turn { to { transform: rotate(270deg); } }
@media (prefers-reduced-motion: reduce) { .load-sign svg { animation: none !important; } .load-sign, .load-sign circle + circle { transition: none; } }
html.no-motion .load-sign svg { animation: none !important; }`;
const R = 9.5, ROUND = 2 * Math.PI * R;
const said = new Map(); // who loads → what
let el = null, timer = 0, count = null;
/** What is left, in words. */
export function words({ place = "", squares = 0, models = 0, share = null, stalled = false, online = true }) {
  const left = [squares && t(squares === 1 ? "1 block of streets and houses" : "{n} blocks of streets and houses", { n: squares }), models && t(models === 1 ? "1 near model" : "{n} near models", { n: models })].filter(Boolean).join(", ");
  if (stalled) return `${t(online ? "The network is slow." : "No connection.")} ${t("Go on in what is loaded; the rest comes later.")}`;
  return `${place ? t("Loading {place}", { place }) : t("Loading")}: ${left ? t("{left} left", { left }) : `${Math.floor((share ?? 0) * 100)}%`}`;
}
function make() {
  const st = document.createElement("style"); st.textContent = CSS; document.head.append(st);
  el = document.createElement("div"); el.className = "load-sign"; el.tabIndex = -1; el.setAttribute("role", "progressbar"); // (a progress bar is read when one comes to it, not at each change)
  el.setAttribute("aria-valuemin", 0); el.setAttribute("aria-valuemax", 100); el.setAttribute("aria-label", t("Loading"));
  el.innerHTML = `<svg viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="${R}"/><circle cx="11" cy="11" r="${R}" stroke-dasharray="${ROUND}"/></svg><span></span>`;
  count = createCount();
}
function tick() {
  const all = [...said.values()], sum = (k) => all.reduce((n, q) => n + (q[k] || 0), 0), top = all[all.length - 1] || {};
  const squares = sum("squares"), models = sum("models"), share = all.find((q) => q.share != null)?.share ?? null, online = navigator.onLine !== false;
  const s = count(performance.now(), all.length ? squares + models || 1 : 0, share, online), host = [...document.querySelectorAll(".gm:not(.gm-under)")].pop() || document.body;
  if (el.parentNode !== host) host.append(el); // (the street's layer is over the map, and the map out of reach under it)
  el.classList.toggle("on", s.show); el.classList.toggle("held", s.stalled); el.tabIndex = s.show ? 0 : -1;
  if (s.show && all.length) {
    const say = words({ place: top.place, squares, models, share, stalled: s.stalled, online }), span = el.lastChild;
    if (span.textContent !== say) { span.textContent = say; el.setAttribute("aria-valuetext", say); }
  }
  el.setAttribute("aria-valuenow", Math.round(s.share * 100)); el.querySelector("circle + circle").style.strokeDashoffset = ROUND * (1 - Math.max(0.06, s.share));
  if (!all.length && !s.show) { clearInterval(timer); timer = 0; }
}
/** who: a name for one loader; what: {squares, models, share, place}, or null once it is done. */
export function report(who, what) {
  if (what && (what.squares || what.models || what.share != null)) said.set(who, what); else if (!said.delete(who)) return;
  if (!el) make();
  timer ||= setInterval(tick, 200);
}
