// How far the place is built (core/build_level.js, one source with the asset manager): the level's short name beside the
// street's name, a line about the stand-in block in front of the player, and the switch "Xem mức độ dựng" (mode/settings.js,
// Display; off by default) that draws the level's line along the foot of the
// walls (look/level_line.js, fetched when first turned on).
import { t } from "../../../i18n.js";
import { SHOWN, STATES, levelAtMap, loadLevels, nameOf, shortOf, swatch } from "../../../core/build_level.js";
import { register } from "../registry.js";
import { toMap } from "../logic.js";
import { waitsAt } from "../measured/frame.js";

const KEY = "vnciv-game-levels", LOOK = 14, BIG = 30; // m: how far ahead a block is looked at; a landmark's surroundings keep still
let T = null, on = false, last = 0;
try { on = localStorage.getItem(KEY) === "on"; } catch { /* private mode: off */ }

export const shown = () => on;
export function show(S, v) {
  on = v; last = 0;
  try { localStorage.setItem(KEY, v ? "on" : "off"); } catch { /* this session only */ }
  if (!v) T?.off();
  if (S.el) { if (v) legend(S); S.el.querySelector(".gm-levels")?.toggleAttribute("hidden", !v); }
  S.kick?.();
}
/** The stand-in block the player stands before: its height in m, or 0. What is measured or has a model of its own is none. */
export function blockAhead(S) {
  const { C, world: W } = S, x = Math.sin(S.yaw), y = Math.cos(S.yaw), top = W?.block?.top;
  if (!top || S.funZ > 2) return 0;
  for (let d = 1; d <= LOOK; d += 1) {
    const u = S.px + x * d, v = S.py + y * d, h = top(u, v, 0.2);
    if (!(h > 0)) continue;
    if (levelAtMap(...toMap(C, u, v)).street?.drawn || [...(C.lmRows || []), ...(C.landmarks || [])].some((l) => Math.hypot(l.x - u, l.y - v) < BIG)) return 0;
    return h;
  }
  return 0;
}
/** Does the player stand before a place that has changed since its photos (measured/frame.js)? */
export function changedAhead(S) {
  const x = Math.sin(S.yaw), y = Math.cos(S.yaw), L = S.C.measured?.streets || [];
  if (S.funZ > 2) return false;
  for (let d = 1; d <= LOOK; d += 1) for (const st of L) { const u = S.px + x * d, v = S.py + y * d, b = st.f.box; if (u > b[0] - 30 && v > b[1] - 30 && u < b[2] + 30 && v < b[3] + 30 && waitsAt(st, ...st.f.inv(u, v))) return true; }
  return false;
}
function boxes(S) {
  const place = S.el.querySelector(".gm-place");
  if (!place) return null;
  let e = place.querySelector(".gm-lvl");
  if (!e) {
    e = document.createElement("span"); e.className = "gm-lvl"; e.style.cssText = "display:flex;align-items:center;gap:5px;font:500 10.5px/15px var(--sans, system-ui);margin-top:1px";
    e.innerHTML = `<i style="width:10px;height:10px;border-radius:3px;flex:none"></i><b style="font-weight:600"></b>`;
    const w = document.createElement("small"); w.className = "gm-block"; w.style.cssText = "display:block;font:400 10.5px/14px var(--sans, system-ui);opacity:.85;text-wrap:balance";
    place.append(e, w);
    if (on) legend(S);
  }
  return [e, place.querySelector(".gm-block")];
}
/** What the levels' colours say; made when first shown: its pictures took 0.7 s of every loading on a slow machine. */
function legend(S) {
  if (S.el.querySelector(".gm-levels")) return;
  const k = document.createElement("div"); k.className = "gm-levels"; k.setAttribute("role", "note");
  k.style.cssText = "position:absolute;right:8px;top:60px;padding:7px 10px;border-radius:12px;background:rgba(12,18,28,.62);color:#fff;font:500 11px/17px var(--sans, system-ui);pointer-events:none;max-width:290px";
  k.innerHTML = `<b>${t("How far it is built")}</b>${SHOWN.map((l) => `<div style="display:flex;gap:6px;align-items:center"><i style="width:14px;height:14px;border-radius:3px;flex:none;background:url(${swatch(l).toDataURL()})"></i>${STATES[l].id} · ${nameOf(l)}</div>`).join("")}`;
  S.el.append(k);
}
function look(S) {
  const a = levelAtMap(...toMap(S.C, S.px, S.py)), B = a && boxes(S);
  if (!B) return;
  const [e, w] = B, wait = changedAhead(S), h = wait ? 0 : blockAhead(S), text = wait ? t("Changed, waiting for photos") : h ? t("Stand-in block · true place · about {n} m high", { n: Math.round(h) }) : "";
  if (e.dataset.l !== `${a.state}`) { e.dataset.l = a.state; e.firstChild.style.background = `url(${swatch(a.state).toDataURL()})`; e.lastChild.textContent = shortOf(a.state); e.title = nameOf(a.state); }
  if (w.textContent !== text) w.textContent = text;
  if (on) { if (T) T.line(S); else import("../look/level_line.js").then((m) => { T = m; last = 0; }).catch((x) => console.warn("game: levels", x)); }
}
register("feature", {
  id: "build_level", order: 6,
  live: () => { loadLevels().catch((e) => console.warn("game: level.json", e)); },
  frame: (S) => { const now = performance.now(); if (now - last < 600 || !S.C || !S.world) return; last = now; look(S); },
  exit: () => T?.drop(),
});
